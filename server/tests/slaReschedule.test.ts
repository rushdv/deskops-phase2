import { describe, it, expect, beforeAll, afterEach, afterAll, vi } from 'vitest';
import request from 'supertest';
import { TicketPriority, TicketStatus } from '@prisma/client';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';
import { clock } from '../src/lib/clock.js';
import { slaJobScheduler } from '../src/lib/queues.js';
import { executeSlaEscalationCheck } from '../src/workers/sla.worker.js';

describe('Week 3 Task 2 — FR-2.03: Delayed BullMQ Job Cancellation & Rescheduling on Every Ticket Update', () => {
  let adminToken: string;
  let techToken: string;
  let orgId: string;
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
    orgId = org.id;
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
    vi.restoreAllMocks();
    clock.reset();
  });

  afterAll(async () => {
    vi.restoreAllMocks();
    clock.reset();
    if (createdTicketIds.length > 0) {
      await prisma.notification.deleteMany({ where: { ticketId: { in: createdTicketIds } } });
      await prisma.ticket.deleteMany({ where: { id: { in: createdTicketIds } } });
    }
  });

  it('cancels stale delayed job IDs and reschedules versioned jobs on create, triage, ON_HOLD, resume, and resolve', async () => {
    clock.set('2026-12-21T09:00:00.000Z'); // Monday 09:00 UTC

    const cancelSpy = vi.spyOn(slaJobScheduler, 'cancel');
    const warnSpy = vi.spyOn(slaJobScheduler, 'scheduleWarning');
    const escSpy = vi.spyOn(slaJobScheduler, 'scheduleEscalation');

    // 1. CREATE -> schedules v1 jobs for FIRST_RESPONSE and RESOLUTION (4 jobs total)
    const createRes = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        propertyId,
        unitId,
        title: 'Delayed job lifecycle verification ticket',
        description: 'Ensures delayed BullMQ jobs cancel and reschedule cleanly.',
        category: 'Carpentry',
        priority: TicketPriority.LOW,
      });

    expect(createRes.status).toBe(201);
    const ticketId = createRes.body.data.id as string;
    createdTicketIds.push(ticketId);

    const slaV1 = await prisma.ticketSla.findUniqueOrThrow({ where: { ticketId } });
    expect(slaV1.version).toBe(1);
    expect(slaV1.firstResponseWarnJobId).toBe(`warn-${slaV1.id}-FIRST_RESPONSE-v1`);
    expect(slaV1.firstResponseBreachJobId).toBe(`breach-${slaV1.id}-FIRST_RESPONSE-v1`);
    expect(slaV1.resolutionWarnJobId).toBe(`warn-${slaV1.id}-RESOLUTION-v1`);
    expect(slaV1.resolutionBreachJobId).toBe(`breach-${slaV1.id}-RESOLUTION-v1`);
    expect(warnSpy).toHaveBeenCalledTimes(2);
    expect(escSpy).toHaveBeenCalledTimes(2);

    // 2. TRIAGE (LOW -> HIGH) -> cancels all v1 job IDs, bumps version to 2, reschedules shorter RESOLUTION v2 jobs only
    cancelSpy.mockClear();
    warnSpy.mockClear();
    escSpy.mockClear();

    const triageRes = await request(app)
      .patch(`/api/v1/tickets/${ticketId}/triage`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ category: 'Carpentry', priority: TicketPriority.HIGH });
    expect(triageRes.status).toBe(200);

    const slaV2 = await prisma.ticketSla.findUniqueOrThrow({ where: { ticketId } });
    expect(slaV2.version).toBe(2);
    expect(cancelSpy).toHaveBeenCalledWith('slaWarningQueue', slaV1.firstResponseWarnJobId);
    expect(cancelSpy).toHaveBeenCalledWith('slaEscalationQueue', slaV1.firstResponseBreachJobId);
    expect(cancelSpy).toHaveBeenCalledWith('slaWarningQueue', slaV1.resolutionWarnJobId);
    expect(cancelSpy).toHaveBeenCalledWith('slaEscalationQueue', slaV1.resolutionBreachJobId);
    expect(slaV2.firstResponseWarnJobId).toBeNull();
    expect(slaV2.firstResponseBreachJobId).toBeNull();
    expect(slaV2.resolutionWarnJobId).toBe(`warn-${slaV2.id}-RESOLUTION-v2`);
    expect(slaV2.resolutionBreachJobId).toBe(`breach-${slaV2.id}-RESOLUTION-v2`);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(escSpy).toHaveBeenCalledTimes(1);

    // Assign & start work so we can pause
    await request(app)
      .patch(`/api/v1/tickets/${ticketId}/assign`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ assignedTechnicianId: techId });
    await request(app)
      .patch(`/api/v1/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${techToken}`)
      .send({ status: TicketStatus.IN_PROGRESS });

    const slaBeforeHold = await prisma.ticketSla.findUniqueOrThrow({ where: { ticketId } });

    // 3. ON_HOLD -> cancels prior resolution jobs and schedules 0 new jobs while paused
    cancelSpy.mockClear();
    warnSpy.mockClear();
    escSpy.mockClear();

    const holdRes = await request(app)
      .patch(`/api/v1/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${techToken}`)
      .send({ status: TicketStatus.ON_HOLD, reason: 'Awaiting supplies' });
    expect(holdRes.status).toBe(200);

    const slaPaused = await prisma.ticketSla.findUniqueOrThrow({ where: { ticketId } });
    expect(cancelSpy).toHaveBeenCalledWith('slaWarningQueue', slaBeforeHold.resolutionWarnJobId);
    expect(cancelSpy).toHaveBeenCalledWith('slaEscalationQueue', slaBeforeHold.resolutionBreachJobId);
    expect(warnSpy).toHaveBeenCalledTimes(0);
    expect(escSpy).toHaveBeenCalledTimes(0);
    expect(slaPaused.resolutionWarnJobId).toBeNull();
    expect(slaPaused.resolutionBreachJobId).toBeNull();

    // 4. RESUME (IN_PROGRESS) -> schedules fresh shifted jobs at new version
    clock.advance({ hours: 1 });
    warnSpy.mockClear();
    escSpy.mockClear();

    const resumeRes = await request(app)
      .patch(`/api/v1/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${techToken}`)
      .send({ status: TicketStatus.IN_PROGRESS, reason: 'Supplies arrived' });
    expect(resumeRes.status).toBe(200);

    const slaResumed = await prisma.ticketSla.findUniqueOrThrow({ where: { ticketId } });
    expect(slaResumed.version).toBe(slaPaused.version + 1);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(escSpy).toHaveBeenCalledTimes(1);
    expect(slaResumed.resolutionWarnJobId).toBe(`warn-${slaResumed.id}-RESOLUTION-v${slaResumed.version}`);
    expect(slaResumed.resolutionBreachJobId).toBe(`breach-${slaResumed.id}-RESOLUTION-v${slaResumed.version}`);

    // 5. RESOLVE -> cancels resumed jobs and schedules 0 new jobs
    cancelSpy.mockClear();
    warnSpy.mockClear();
    escSpy.mockClear();

    const resolveRes = await request(app)
      .patch(`/api/v1/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${techToken}`)
      .send({ status: TicketStatus.RESOLVED, reason: 'Completed work' });
    expect(resolveRes.status).toBe(200);

    expect(cancelSpy).toHaveBeenCalledWith('slaWarningQueue', slaResumed.resolutionWarnJobId);
    expect(cancelSpy).toHaveBeenCalledWith('slaEscalationQueue', slaResumed.resolutionBreachJobId);
    expect(warnSpy).toHaveBeenCalledTimes(0);
    expect(escSpy).toHaveBeenCalledTimes(0);

    // 6. Verify any stale pre-update job returns skipped cleanly
    const staleResult = await executeSlaEscalationCheck({
      organisationId: orgId,
      ticketId,
      ticketSlaId: slaV1.id,
      metric: 'RESOLUTION',
      slaVersion: 1,
    });
    expect(staleResult.skipped).toBe(true);
    expect(staleResult.reason).toBe('STALE_SLA_VERSION');
  });
});
