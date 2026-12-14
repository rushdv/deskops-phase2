import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';

describe('FR-2.01, FR-2.08, NFR-01 & NFR-02: Business Calendars, Holidays, Shutdown Windows & SLA Policies', () => {
  let gfAdminToken: string;
  let gfTechToken: string;
  let gfResidentToken: string;
  let swAdminToken: string;

  let gfOrgId: string;
  let gfPropertyId: string;
  let swPropertyId: string;

  const createdCalendarIds: string[] = [];
  const createdPolicyIds: string[] = [];
  const createdWindowIds: string[] = [];

  beforeAll(async () => {
    const [gfAdminRes, gfTechRes, gfResRes, swAdminRes] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email: 'admin@greenfield.com', password: 'Password123!' }),
      request(app).post('/api/v1/auth/login').send({ email: 'tech@greenfield.com', password: 'Password123!' }),
      request(app).post('/api/v1/auth/login').send({ email: 'resident@greenfield.com', password: 'Password123!' }),
      request(app).post('/api/v1/auth/login').send({ email: 'admin@sablewood.com', password: 'Password123!' }),
    ]);

    gfAdminToken = gfAdminRes.body.data.accessToken;
    gfTechToken = gfTechRes.body.data.accessToken;
    gfResidentToken = gfResRes.body.data.accessToken;
    swAdminToken = swAdminRes.body.data.accessToken;

    const gfOrg = await prisma.organisation.findFirstOrThrow({ where: { slug: 'greenfield-facilities' } });
    gfOrgId = gfOrg.id;
    const gfProp = await prisma.property.findFirstOrThrow({ where: { organisationId: gfOrg.id } });
    gfPropertyId = gfProp.id;

    const swOrg = await prisma.organisation.findFirstOrThrow({ where: { slug: 'sablewood-cold-storage' } });
    const swProp = await prisma.property.findFirstOrThrow({ where: { organisationId: swOrg.id, code: 'SW-NORTH' } });
    swPropertyId = swProp.id;
  });

  afterAll(async () => {
    if (createdPolicyIds.length > 0) {
      await prisma.slaPolicy.deleteMany({ where: { id: { in: createdPolicyIds } } });
    }
    if (createdWindowIds.length > 0) {
      await prisma.propertyShutdownWindow.deleteMany({ where: { id: { in: createdWindowIds } } });
    }
    if (createdCalendarIds.length > 0) {
      await prisma.businessCalendar.deleteMany({ where: { id: { in: createdCalendarIds } } });
    }
  });

  it('creates a BusinessCalendar, adds/deletes a BusinessHoliday, and creates an SlaPolicy', async () => {
    const calRes = await request(app)
      .post('/api/v1/calendars')
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({
        name: `Test Shift Calendar ${Date.now()}`,
        timezone: 'UTC',
        isDefault: false,
        weeklySchedule: {
          mon: [{ start: '09:00', end: '17:00' }],
          tue: [{ start: '09:00', end: '17:00' }],
          wed: [{ start: '09:00', end: '17:00' }],
          thu: [{ start: '09:00', end: '17:00' }],
          fri: [{ start: '09:00', end: '17:00' }],
        },
      });

    expect(calRes.status).toBe(201);
    const calendarId = calRes.body.data.id as string;
    createdCalendarIds.push(calendarId);

    const holRes = await request(app)
      .post(`/api/v1/calendars/${calendarId}/holidays`)
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({
        name: 'Winter Maintenance Holiday',
        holidayDate: '2026-12-21',
        isRecurring: false,
      });

    expect(holRes.status).toBe(201);
    const holidayId = holRes.body.data.id as string;

    const getRes = await request(app)
      .get(`/api/v1/calendars/${calendarId}`)
      .set('Authorization', `Bearer ${gfTechToken}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.holidays).toHaveLength(1);

    const polRes = await request(app)
      .post('/api/v1/sla-policies')
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({
        name: `Test Policy ${Date.now()}`,
        propertyId: gfPropertyId,
        category: 'Plumbing',
        priority: 'HIGH',
        businessCalendarId: calendarId,
        firstResponseTargetMinutes: 45,
        resolutionTargetMinutes: 240,
        warningThresholdPercent: 75,
      });

    expect(polRes.status).toBe(201);
    createdPolicyIds.push(polRes.body.data.id as string);

    const delHolRes = await request(app)
      .delete(`/api/v1/calendars/${calendarId}/holidays/${holidayId}`)
      .set('Authorization', `Bearer ${gfAdminToken}`);
    expect(delHolRes.status).toBe(200);
  });

  it('enforces RBAC: denies RESIDENT (403) and restricts TECHNICIAN from writing calendars/policies/shutdowns', async () => {
    const resRead = await request(app)
      .get('/api/v1/calendars')
      .set('Authorization', `Bearer ${gfResidentToken}`);
    expect(resRead.status).toBe(403);

    const techWrite = await request(app)
      .post('/api/v1/calendars')
      .set('Authorization', `Bearer ${gfTechToken}`)
      .send({
        name: 'Denied Tech Calendar',
        timezone: 'UTC',
        weeklySchedule: { mon: [{ start: '09:00', end: '17:00' }] },
      });
    expect(techWrite.status).toBe(403);

    const resShutdown = await request(app)
      .post(`/api/v1/properties/${gfPropertyId}/shutdown-windows`)
      .set('Authorization', `Bearer ${gfResidentToken}`)
      .send({ name: 'Unauthorized', startTime: '12:00', endTime: '13:00' });
    expect(resShutdown.status).toBe(403);
  });

  it('manages per-warehouse shutdown windows and isolates tenants (404 on cross-tenant access)', async () => {
    const createWin = await request(app)
      .post(`/api/v1/properties/${swPropertyId}/shutdown-windows`)
      .set('Authorization', `Bearer ${swAdminToken}`)
      .send({
        name: 'Deep Defrost Test Window',
        startTime: '13:00',
        endTime: '14:30',
        daysOfWeek: [1, 3, 5],
      });
    expect(createWin.status).toBe(201);
    const windowId = createWin.body.data.id as string;
    createdWindowIds.push(windowId);

    // Cross-tenant attempt by Greenfield admin on Sablewood warehouse -> 404 (NFR-01)
    const crossList = await request(app)
      .get(`/api/v1/properties/${swPropertyId}/shutdown-windows`)
      .set('Authorization', `Bearer ${gfAdminToken}`);
    expect(crossList.status).toBe(404);

    const crossDelete = await request(app)
      .delete(`/api/v1/properties/${swPropertyId}/shutdown-windows/${windowId}`)
      .set('Authorization', `Bearer ${gfAdminToken}`);
    expect(crossDelete.status).toBe(404);

    // Cross-tenant attempt on Greenfield calendar by Sablewood admin -> 404
    const gfCal = await prisma.businessCalendar.findFirstOrThrow({ where: { organisationId: gfOrgId } });
    const crossCal = await request(app)
      .get(`/api/v1/calendars/${gfCal.id}`)
      .set('Authorization', `Bearer ${swAdminToken}`);
    expect(crossCal.status).toBe(404);

    // Cleanup by owning Sablewood admin succeeds
    const ownDel = await request(app)
      .delete(`/api/v1/properties/${swPropertyId}/shutdown-windows/${windowId}`)
      .set('Authorization', `Bearer ${swAdminToken}`);
    expect(ownDel.status).toBe(200);
  });
});
