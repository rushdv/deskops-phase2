import { describe, it, expect, beforeAll, afterEach, afterAll } from 'vitest';
import request from 'supertest';
import { SlaBreachStatus, TicketEventType, TicketPriority, TicketStatus } from '@prisma/client';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';
import { clock } from '../src/lib/clock.js';
import {
  executeSlaEscalationCheck,
  executeSlaWarningCheck,
} from '../src/workers/sla.worker.js';

describe('FR-2.02, FR-2.03, FR-2.08 & AC-2.2: Delayed BullMQ SLA Jobs, State Re-Check, Pause/Resume & Recovery Sweep', () => {
  let gfAdminToken: string;
  let gfTechToken: string;
  let swAdminToken: string;

  let gfOrgId: string;
  let gfPropertyId: string;
  let gfUnitId: string;
  let gfTechId: string;

  let swOrgId: string;
  let swNorthId: string;
  let swNorthUnitId: string;

  const createdTicketIds: string[] = [];

  beforeAll(async () => {
    const [gfAdminRes, gfTechRes, swAdminRes] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email: 'admin@greenfield.com', password: 'Password123!' }),
      request(app).post('/api/v1/auth/login').send({ email: 'tech@greenfield.com', password: 'Password123!' }),
      request(app).post('/api/v1/auth/login').send({ email: 'admin@sablewood.com', password: 'Password123!' }),
    ]);

    gfAdminToken = gfAdminRes.body.data.accessToken;
    gfTechToken = gfTechRes.body.data.accessToken;
    swAdminToken = swAdminRes.body.data.accessToken;

    const gfOrg = await prisma.organisation.findFirstOrThrow({ where: { slug: 'greenfield-facilities' } });
    gfOrgId = gfOrg.id;
    const gfProp = await prisma.property.findFirstOrThrow({ where: { organisationId: gfOrg.id } });
    gfPropertyId = gfProp.id;
    const gfUnit = await prisma.unit.findFirstOrThrow({ where: { propertyId: gfProp.id } });
    gfUnitId = gfUnit.id;
    const gfTech = await prisma.user.findFirstOrThrow({
      where: { organisationId: gfOrg.id, email: 'tech@greenfield.com' },
    });
    gfTechId = gfTech.id;

    const swOrg = await prisma.organisation.findFirstOrThrow({ where: { slug: 'sablewood-cold-storage' } });
    swOrgId = swOrg.id;
    const swNorth = await prisma.property.findFirstOrThrow({
      where: { organisationId: swOrg.id, code: 'SW-NORTH' },
    });
    swNorthId = swNorth.id;
    const swUnit = await prisma.unit.findFirstOrThrow({ where: { propertyId: swNorth.id } });
    swNorthUnitId = swUnit.id;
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

  it('attaches TicketSla on creation respecting Sablewood per-warehouse shutdown windows (FR-2.08)', async () => {
    // SW-NORTH has nightly defrost shutdown 22:00-02:00 UTC; HIGH policy = 60m first response, 480m resolution
    clock.set('2026-12-21T23:00:00.000Z'); // During 22:00-02:00 shutdown

    const createRes = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${swAdminToken}`)
      .send({
        propertyId: swNorthId,
        unitId: swNorthUnitId,
        title: 'Evaporator fan alarm in Bay N1',
        description: 'Fan vibration detected during defrost cycle.',
        category: 'Carpentry',
        priority: TicketPriority.HIGH,
      });

    expect(createRes.status).toBe(201);
    const ticketId = createRes.body.data.id as string;
    createdTicketIds.push(ticketId);

    const sla = await prisma.ticketSla.findUniqueOrThrow({ where: { ticketId } });
    // Raised at 23:00 during shutdown -> effective start is 02:00 next day -> +60m = 03:00
    expect(sla.effectiveStartedAt.toISOString()).toBe('2026-12-22T02:00:00.000Z');
    expect(sla.firstResponseDueAt.toISOString()).toBe('2026-12-22T03:00:00.000Z');
    expect(sla.resolutionDueAt.toISOString()).toBe('2026-12-22T10:00:00.000Z');
  });

  it('triggers 75% warning and 100% breach/escalation when ticket remains active', async () => {
    clock.set('2026-12-21T10:00:00.000Z');

    const createRes = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({
        propertyId: gfPropertyId,
        unitId: gfUnitId,
        title: 'Lobby lighting ballast buzzing',
        description: 'Ballast flickers continuously on floor 1.',
        category: 'Carpentry',
        priority: TicketPriority.MEDIUM,
      });

    expect(createRes.status).toBe(201);
    const ticketId = createRes.body.data.id as string;
    createdTicketIds.push(ticketId);

    const sla = await prisma.ticketSla.findUniqueOrThrow({ where: { ticketId } });

    const warnOutcome = await executeSlaWarningCheck({
      organisationId: gfOrgId,
      ticketId,
      ticketSlaId: sla.id,
      metric: 'FIRST_RESPONSE',
      slaVersion: sla.version,
    });
    expect(warnOutcome.skipped).toBe(false);
    expect(warnOutcome.action).toBe('WARNING_RAISED');

    const escOutcome = await executeSlaEscalationCheck({
      organisationId: gfOrgId,
      ticketId,
      ticketSlaId: sla.id,
      metric: 'FIRST_RESPONSE',
      slaVersion: sla.version,
    });
    expect(escOutcome.skipped).toBe(false);
    expect(escOutcome.action).toBe('BREACHED_AND_ESCALATED');
    expect(escOutcome.newPriority).toBe(TicketPriority.HIGH);

    const updatedTicket = await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } });
    expect(updatedTicket.priority).toBe(TicketPriority.HIGH);

    const updatedSla = await prisma.ticketSla.findUniqueOrThrow({ where: { id: sla.id } });
    expect(updatedSla.firstResponseStatus).toBe(SlaBreachStatus.BREACHED);

    const events = await prisma.ticketEvent.findMany({ where: { ticketId } });
    const types = events.map((e) => e.eventType);
    expect(types).toContain(TicketEventType.SLA_ATTACHED);
    expect(types).toContain(TicketEventType.SLA_WARNING);
    expect(types).toContain(TicketEventType.SLA_BREACHED);
    expect(types).toContain(TicketEventType.TICKET_ESCALATED);
  });

  it('skips delayed SLA jobs safely when ticket state or SLA version changed before firing', async () => {
    clock.set('2026-12-21T10:00:00.000Z');

    const createRes = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({
        propertyId: gfPropertyId,
        unitId: gfUnitId,
        title: 'Door closer adjustment needed',
        description: 'Main corridor door slams shut.',
        category: 'Carpentry',
        priority: TicketPriority.LOW,
      });

    const ticketId = createRes.body.data.id as string;
    createdTicketIds.push(ticketId);
    const initialSla = await prisma.ticketSla.findUniqueOrThrow({ where: { ticketId } });
    const initialVersion = initialSla.version;

    // Triage bumps priority & version -> old delayed job version must be skipped
    await request(app)
      .patch(`/api/v1/tickets/${ticketId}/triage`)
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({ category: 'Carpentry', priority: TicketPriority.MEDIUM });

    const staleOutcome = await executeSlaWarningCheck({
      organisationId: gfOrgId,
      ticketId,
      ticketSlaId: initialSla.id,
      metric: 'RESOLUTION',
      slaVersion: initialVersion,
    });
    expect(staleOutcome.skipped).toBe(true);
    expect(staleOutcome.reason).toBe('STALE_SLA_VERSION');

    // Assign and move to IN_PROGRESS, then ON_HOLD
    const assignRes = await request(app)
      .patch(`/api/v1/tickets/${ticketId}/assign`)
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({ assignedTechnicianId: gfTechId });
    expect(assignRes.status).toBe(200);

    const startRes = await request(app)
      .patch(`/api/v1/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${gfTechToken}`)
      .send({ status: TicketStatus.IN_PROGRESS });
    expect(startRes.status).toBe(200);

    const holdRes = await request(app)
      .patch(`/api/v1/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${gfTechToken}`)
      .send({ status: TicketStatus.ON_HOLD, reason: 'Waiting for hardware hinge' });
    expect(holdRes.status).toBe(200);

    const pausedSla = await prisma.ticketSla.findUniqueOrThrow({ where: { ticketId } });
    expect(pausedSla.resolutionStatus).toBe(SlaBreachStatus.PAUSED);

    const onHoldSkip = await executeSlaEscalationCheck({
      organisationId: gfOrgId,
      ticketId,
      ticketSlaId: pausedSla.id,
      metric: 'RESOLUTION',
      slaVersion: pausedSla.version,
    });
    expect(onHoldSkip.skipped).toBe(true);
    expect(onHoldSkip.reason).toBe('TICKET_ON_HOLD');

    // Advance 2 hours on Fake Clock and resume -> resolutionDueAt shifts forward by 120m
    const beforeResumeDueMs = pausedSla.resolutionDueAt.getTime();
    clock.advance({ hours: 2 });

    await request(app)
      .patch(`/api/v1/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${gfTechToken}`)
      .send({ status: TicketStatus.IN_PROGRESS, reason: 'Part arrived' });

    const resumedSla = await prisma.ticketSla.findUniqueOrThrow({ where: { ticketId } });
    expect(resumedSla.totalPausedBusinessMins).toBe(120);
    expect(resumedSla.resolutionStatus).toBe(SlaBreachStatus.ON_TRACK);
    expect(resumedSla.resolutionDueAt.getTime()).toBeGreaterThan(beforeResumeDueMs);

    // Resolve ticket -> remaining resolution jobs are skipped
    await request(app)
      .patch(`/api/v1/tickets/${ticketId}/status`)
      .set('Authorization', `Bearer ${gfTechToken}`)
      .send({ status: TicketStatus.RESOLVED, reason: 'Fixed hinge' });

    const resolvedSla = await prisma.ticketSla.findUniqueOrThrow({ where: { ticketId } });
    expect(resolvedSla.resolutionStatus).toBe(SlaBreachStatus.MET);

    const resolvedSkip = await executeSlaEscalationCheck({
      organisationId: gfOrgId,
      ticketId,
      ticketSlaId: resolvedSla.id,
      metric: 'RESOLUTION',
      slaVersion: resolvedSla.version,
    });
    expect(resolvedSkip.skipped).toBe(true);
    expect(resolvedSkip.reason).toBe('TICKET_RESOLVED');
  });

  it('runs SLA recovery sweep when Fake Clock advances past due target (AC-2.2)', async () => {
    clock.set('2026-12-21T10:00:00.000Z');

    const createRes = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({
        propertyId: gfPropertyId,
        unitId: gfUnitId,
        title: 'Urgent water shutoff valve stuck',
        description: 'Basement riser valve cannot close.',
        category: 'Plumbing',
        priority: TicketPriority.URGENT,
      });

    const ticketId = createRes.body.data.id as string;
    createdTicketIds.push(ticketId);

    // Advance 5 hours via Fake Clock endpoint -> exceeds 30m first response & 240m resolution
    const advRes = await request(app)
      .post('/api/v1/admin/clock/advance')
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({ hours: 5 });

    expect(advRes.status).toBe(200);
    expect(advRes.body.data.sweep.breachesTriggered).toBeGreaterThanOrEqual(2);

    const slaAfterSweep = await prisma.ticketSla.findUniqueOrThrow({ where: { ticketId } });
    expect(slaAfterSweep.firstResponseStatus).toBe(SlaBreachStatus.BREACHED);
    expect(slaAfterSweep.resolutionStatus).toBe(SlaBreachStatus.BREACHED);
  });
});
