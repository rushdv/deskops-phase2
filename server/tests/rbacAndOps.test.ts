import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';

describe('NFR-02, NFR-04, NFR-06, NFR-09 & FR-1.07: RBAC, API Standards, Comments & Ops', () => {
  let adminToken: string;
  let techToken: string;
  let residentToken: string;
  let propertyId: string;
  let unitId: string;
  const createdTicketIds: string[] = [];

  beforeAll(async () => {
    const [adminRes, techRes, resRes] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email: 'admin@greenfield.com', password: 'Password123!' }),
      request(app).post('/api/v1/auth/login').send({ email: 'tech@greenfield.com', password: 'Password123!' }),
      request(app).post('/api/v1/auth/login').send({ email: 'resident@greenfield.com', password: 'Password123!' }),
    ]);

    adminToken = adminRes.body.data.accessToken;
    techToken = techRes.body.data.accessToken;
    residentToken = resRes.body.data.accessToken;

    const org = await prisma.organisation.findFirstOrThrow({ where: { slug: 'greenfield-facilities' } });
    const property = await prisma.property.findFirstOrThrow({ where: { organisationId: org.id } });
    const unit = await prisma.unit.findFirstOrThrow({ where: { propertyId: property.id } });
    propertyId = property.id;
    unitId = unit.id;
  });

  afterAll(async () => {
    if (createdTicketIds.length > 0) {
      await prisma.comment.deleteMany({ where: { ticketId: { in: createdTicketIds } } });
      await prisma.ticketEvent.deleteMany({ where: { ticketId: { in: createdTicketIds } } });
      await prisma.ticket.deleteMany({ where: { id: { in: createdTicketIds } } });
    }
  });

  it('NFR-06: GET /health and GET /ready return healthy/ready status', async () => {
    const health = await request(app).get('/health');
    expect(health.status).toBe(200);
    expect(health.body.status).toBe('ok');

    const ready = await request(app).get('/ready');
    expect(ready.status).toBe(200);
    expect(ready.body.checks.database).toBe('up');
    expect(ready.headers['x-request-id']).toBeDefined();
  });

  it('NFR-04: Zod rejects malformed ticket creation payloads with 400 ERR_VALIDATION_FAILED', async () => {
    const res = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${residentToken}`)
      .send({ title: 'x' });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('ERR_VALIDATION_FAILED');
  });

  it('NFR-04: Idempotency-Key prevents duplicate ticket creation on retried POST requests', async () => {
    const key = `idem-test-${Date.now()}`;
    const payload = {
      propertyId,
      unitId,
      title: 'Idempotent hall light flickering',
      description: 'Light bulb in hallway keeps flickering intermittently.',
      category: 'Maintenance',
      priority: 'LOW',
    };

    const first = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${residentToken}`)
      .set('Idempotency-Key', key)
      .send(payload);
    expect(first.status).toBe(201);
    createdTicketIds.push(first.body.data.id);

    const second = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${residentToken}`)
      .set('Idempotency-Key', key)
      .send(payload);
    expect(second.status).toBe(201);
    expect(second.headers['x-idempotent-replayed']).toBe('true');
    expect(second.body.data.id).toBe(first.body.data.id);
  });

  it('NFR-02: Enforces RBAC permission matrix (permitted vs denied roles)', async () => {
    // Resident cannot access admin audit, DLQ, or analytics
    const auditDenied = await request(app)
      .get('/api/v1/admin/audit')
      .set('Authorization', `Bearer ${residentToken}`);
    expect(auditDenied.status).toBe(403);

    const analyticsDenied = await request(app)
      .get('/api/v1/analytics/summary')
      .set('Authorization', `Bearer ${techToken}`);
    expect(analyticsDenied.status).toBe(403);

    // Admin IS permitted on audit, DLQ, and analytics
    const auditAllowed = await request(app)
      .get('/api/v1/admin/audit?limit=10')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(auditAllowed.status).toBe(200);
    expect(Array.isArray(auditAllowed.body.data)).toBe(true);

    const dlqAllowed = await request(app)
      .get('/api/v1/admin/dlq')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(dlqAllowed.status).toBe(200);
    expect(typeof dlqAllowed.body.data.redisAvailable).toBe('boolean');
    expect(Array.isArray(dlqAllowed.body.data.jobs)).toBe(true);

    const analyticsAllowed = await request(app)
      .get('/api/v1/analytics/summary')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(analyticsAllowed.status).toBe(200);
    expect(typeof analyticsAllowed.body.data.totalTickets).toBe('number');
  });

  it('FR-1.07: Filters INTERNAL comments from residents while exposing them to staff', async () => {
    const created = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${residentToken}`)
      .send({
        propertyId,
        unitId,
        title: 'Door closer squeaking loudly',
        description: 'Main corridor door closer needs oil.',
        category: 'Carpentry',
        priority: 'LOW',
      });
    expect(created.status).toBe(201);
    const ticketId = created.body.data.id;
    createdTicketIds.push(ticketId);

    // Admin adds 1 PUBLIC and 1 INTERNAL comment
    await request(app)
      .post(`/api/v1/tickets/${ticketId}/comments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ content: 'We will inspect this tomorrow.', visibility: 'PUBLIC' })
      .expect(201);

    await request(app)
      .post(`/api/v1/tickets/${ticketId}/comments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ content: 'Internal staff note: check warranty.', visibility: 'INTERNAL' })
      .expect(201);

    // Resident cannot post INTERNAL comments
    const residentInternal = await request(app)
      .post(`/api/v1/tickets/${ticketId}/comments`)
      .set('Authorization', `Bearer ${residentToken}`)
      .send({ content: 'Trying internal note', visibility: 'INTERNAL' });
    expect(residentInternal.status).toBe(403);

    // Resident only sees PUBLIC comment
    const residentList = await request(app)
      .get(`/api/v1/tickets/${ticketId}/comments`)
      .set('Authorization', `Bearer ${residentToken}`)
      .expect(200);
    expect(residentList.body.data).toHaveLength(1);
    expect(residentList.body.data[0].visibility).toBe('PUBLIC');

    // Admin sees both PUBLIC and INTERNAL comments
    const adminList = await request(app)
      .get(`/api/v1/tickets/${ticketId}/comments`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(adminList.body.data).toHaveLength(2);
  });

  it('NFR-04: Supports cursor pagination on GET /api/v1/tickets', async () => {
    const page1 = await request(app)
      .get('/api/v1/tickets?limit=2')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(page1.body.data.length).toBeLessThanOrEqual(2);
    expect(page1.body.meta).toBeDefined();
    if (page1.body.meta.nextCursor) {
      const page2 = await request(app)
        .get(`/api/v1/tickets?limit=2&cursor=${page1.body.meta.nextCursor}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
      expect(Array.isArray(page2.body.data)).toBe(true);
    }
  });
});
