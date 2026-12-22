import { describe, it, expect, beforeAll, afterEach, afterAll } from 'vitest';
import request from 'supertest';
import { SlaBreachStatus, TicketEventType, TicketPriority, TicketStatus } from '@prisma/client';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';
import { clock } from '../src/lib/clock.js';

describe('Week 3 Task 1 — FR-2.02: ON_HOLD SLA Clock Pause & Resume (Fake Clock)', () => {
  let adminToken: string;
  let techToken: string;
  let propertyId: string;
  let unitId: string;
  let techId: string;
  const createdTicketIds: string[] = [];

  beforeAll(async () => {
    const [adminRes, techRes] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email: 'admin@greenfield.com', password: 'Password123!' }),
      request(app).post('/api/v1/auth/login').send({ email: 'tech@greenfield.com', password: 'Password123!' }),
    ]);

    adminToken = adminRes.body.data.accessToken;
    techToken = techRes.body.data.accessToken;

    const org = await prisma.organisation.findFirstOrThrow({ where: { slug: 'greenfield-facilities' } });
    const prop = await prisma.property.findFirstOrThrow({ where: { organisationId: org.id, code: 'GF-HGHTS' } });
    propertyId = prop.id;
    const unit = await prisma.unit.findFirstOrThrow({ where: { propertyId: prop.id } });
    unitId = unit.id;
    const tech = await prisma.user.findFirstOrThrow({
      where: { organisationId: org.id, email: 'tech@greenfield.com' },
    });
    techId = tech.id;
  });

  afterEach(() => {
    clock.reset();
  });

  afterAll(async () => {
    clock.reset();
    if (createdTicketIds.length > 0) {
      await prisma.notification.deleteMany({ where: { ticketId: { in: createdTicketIds } } });
      await prisma.ticket.deleteMany({ where: { id: { in: createdTicketIds } } });
    }
  });

  const createInProgressTicket = async (title: string, priority: TicketPriority = TicketPriority.HIGH) => {
    const createRes = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        propertyId,
        unitId,
        title,
        description: 'Testing ON_HOLD SLA pause and resume behavior.',
        category: 'Carpentry',
        priority,
      });
    expect(createRes.status).toBe(201);
    const ticketId = createRes.body.data.id as string;
    createdTicketIds.push(ticketId);

    const triageRes = await request(app)
      .patch(`/api/v1/tickets/${ticketId}/triage`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ category: 'Carpentry', priority });
    expect(triageRes.status).toBe(200);

    const assignRes = await request(app)
      .patch(`/api/v1/tickets/${ticketId}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ assignedTechnicianId: techId });
    expect(assignRes.status).toBe(200);

    const startRes = await request(app)
      .patch(`/api/v1/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${techToken}`)
      .send({ status: TicketStatus.IN_PROGRESS });
    expect(startRes.status).toBe(200);

    return ticketId;
  };

  it('does not advance or breach the SLA clock while the ticket is ON_HOLD', async () => {
    // Monday 10:00 UTC (Mon-Fri 09:00-17:00 business calendar)
    clock.set('2026-12-21T10:00:00.000Z');
    const ticketId = await createInProgressTicket('Cabinet hinge awaiting replacement', TicketPriority.HIGH);

    const holdRes = await request(app)
      .patch(`/api/v1/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${techToken}`)
      .send({ status: TicketStatus.ON_HOLD, reason: 'Waiting for parts delivery' });
    expect(holdRes.status).toBe(200);

    const slaAtPause = await prisma.ticketSla.findUniqueOrThrow({ where: { ticketId } });
    expect(slaAtPause.resolutionStatus).toBe(SlaBreachStatus.PAUSED);
    expect(slaAtPause.pausedAt?.toISOString()).toBe('2026-12-21T10:00:00.000Z');

    // Advance Fake Clock by 3 business hours while ON_HOLD -> clock must stay frozen
    const advRes = await request(app)
      .post('/api/v1/admin/clock/advance')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ hours: 3 });
    expect(advRes.status).toBe(200);
    expect(advRes.body.data.sweep.warningsTriggered).toBe(0);
    expect(advRes.body.data.sweep.breachesTriggered).toBe(0);

    const slaWhilePaused = await prisma.ticketSla.findUniqueOrThrow({ where: { ticketId } });
    expect(slaWhilePaused.resolutionStatus).toBe(SlaBreachStatus.PAUSED);
    expect(slaWhilePaused.pausedAt?.toISOString()).toBe(slaAtPause.pausedAt?.toISOString());
    expect(slaWhilePaused.resolutionDueAt.toISOString()).toBe(slaAtPause.resolutionDueAt.toISOString());

    const events = await prisma.ticketEvent.findMany({ where: { ticketId } });
    expect(events.some((e) => e.eventType === TicketEventType.SLA_PAUSED)).toBe(true);
  });

  it('resumes the SLA clock after leaving ON_HOLD across a weekend, shifting due time by active business minutes only', async () => {
    // Friday 16:30 UTC (Mon-Fri 09:00-17:00 business calendar)
    clock.set('2026-12-18T16:30:00.000Z');
    const ticketId = await createInProgressTicket('Main lobby door lock awaiting cylinder', TicketPriority.HIGH);

    const holdRes = await request(app)
      .patch(`/api/v1/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${techToken}`)
      .send({ status: TicketStatus.ON_HOLD, reason: 'Part arrives Monday morning' });
    expect(holdRes.status).toBe(200);

    const slaBeforeResume = await prisma.ticketSla.findUniqueOrThrow({ where: { ticketId } });
    expect(slaBeforeResume.resolutionStatus).toBe(SlaBreachStatus.PAUSED);

    // Advance across weekend from Friday 16:30 UTC to Monday 10:30 UTC
    // Active business time paused = 30m (Fri 16:30-17:00) + 90m (Mon 09:00-10:30) = 120m
    clock.set('2026-12-21T10:30:00.000Z');

    const resumeRes = await request(app)
      .patch(`/api/v1/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${techToken}`)
      .send({ status: TicketStatus.IN_PROGRESS, reason: 'Cylinder arrived' });
    expect(resumeRes.status).toBe(200);

    const slaAfterResume = await prisma.ticketSla.findUniqueOrThrow({ where: { ticketId } });
    expect(slaAfterResume.resolutionStatus).toBe(SlaBreachStatus.ON_TRACK);
    expect(slaAfterResume.pausedAt).toBeNull();
    expect(slaAfterResume.totalPausedBusinessMins).toBe(120);
    // Original HIGH resolution = 480m from Fri 16:30 => Mon 16:30; shifted by +120m => Tue 10:30 UTC
    expect(slaAfterResume.resolutionDueAt.toISOString()).toBe('2026-12-22T10:30:00.000Z');

    const events = await prisma.ticketEvent.findMany({ where: { ticketId } });
    expect(events.some((e) => e.eventType === TicketEventType.SLA_RESUMED)).toBe(true);

    // Advance past the shifted due date (Tuesday 11:00 UTC) -> now SLA should breach
    clock.set('2026-12-22T10:00:00.000Z');
    const breachSweep = await request(app)
      .post('/api/v1/admin/clock/advance')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ hours: 1 });
    expect(breachSweep.status).toBe(200);

    const finalSla = await prisma.ticketSla.findUniqueOrThrow({ where: { ticketId } });
    expect(finalSla.resolutionStatus).toBe(SlaBreachStatus.BREACHED);
  });
});
