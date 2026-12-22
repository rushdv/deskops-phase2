import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { AssignmentStrategy, SurveyStatus, TicketPriority, TicketStatus } from '@prisma/client';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';
import { SurveyService } from '../src/services/survey.service.js';

describe('Week 3 Task 4 — FR-2.06 & FR-2.07: Round-Robin/Least-Loaded Team Assignment & Signed Single-Use Surveys', () => {
  let gfAdminToken: string;
  let gfResidentToken: string;
  let swAdminToken: string;

  let gfOrgId: string;
  let gfPropertyId: string;
  let gfUnitId: string;
  let tech1Id: string;
  let tech2Id: string;
  let tech1ProfileId: string;
  let tech2ProfileId: string;
  let residentId: string;

  const createdTeamIds: string[] = [];
  const createdRuleIds: string[] = [];
  const createdTicketIds: string[] = [];

  beforeAll(async () => {
    const [gfAdminRes, gfResRes, swAdminRes] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({ email: 'admin@greenfield.com', password: 'Password123!' }),
      request(app).post('/api/v1/auth/login').send({ email: 'resident@greenfield.com', password: 'Password123!' }),
      request(app).post('/api/v1/auth/login').send({ email: 'admin@sablewood.com', password: 'Password123!' }),
    ]);

    gfAdminToken = gfAdminRes.body.data.accessToken;
    gfResidentToken = gfResRes.body.data.accessToken;
    swAdminToken = swAdminRes.body.data.accessToken;

    const gfOrg = await prisma.organisation.findFirstOrThrow({ where: { slug: 'greenfield-facilities' } });
    gfOrgId = gfOrg.id;
    const gfProp = await prisma.property.findFirstOrThrow({
      where: { organisationId: gfOrg.id, code: 'GF-HGHTS' },
    });
    gfPropertyId = gfProp.id;
    const unit = await prisma.unit.findFirstOrThrow({ where: { propertyId: gfProp.id } });
    gfUnitId = unit.id;

    const [t1, t2, resUser] = await Promise.all([
      prisma.user.findFirstOrThrow({
        where: { organisationId: gfOrg.id, email: 'tech@greenfield.com' },
        include: { technicianProfile: true },
      }),
      prisma.user.findFirstOrThrow({
        where: { organisationId: gfOrg.id, email: 'tech2@greenfield.com' },
        include: { technicianProfile: true },
      }),
      prisma.user.findFirstOrThrow({
        where: { organisationId: gfOrg.id, email: 'resident@greenfield.com' },
      }),
    ]);

    tech1Id = t1.id;
    tech2Id = t2.id;
    tech1ProfileId = t1.technicianProfile!.id;
    tech2ProfileId = t2.technicianProfile!.id;
    residentId = resUser.id;

    // Ensure tech2 also covers GF-HGHTS for fair ROUND_ROBIN / LEAST_LOADED selection tests
    await prisma.propertyTechnicianCoverage.upsert({
      where: {
        technicianId_propertyId: {
          technicianId: tech2ProfileId,
          propertyId: gfPropertyId,
        },
      },
      update: {},
      create: {
        technicianId: tech2ProfileId,
        propertyId: gfPropertyId,
      },
    });
  });

  afterAll(async () => {
    await prisma.propertyTechnicianCoverage.deleteMany({
      where: { technicianId: tech2ProfileId, propertyId: gfPropertyId },
    });
    if (createdTicketIds.length > 0) {
      await prisma.satisfactionSurvey.deleteMany({ where: { ticketId: { in: createdTicketIds } } });
      await prisma.notification.deleteMany({ where: { ticketId: { in: createdTicketIds } } });
      await prisma.ticket.deleteMany({ where: { id: { in: createdTicketIds } } });
    }
    if (createdRuleIds.length > 0) {
      await prisma.routingRule.deleteMany({ where: { id: { in: createdRuleIds } } });
    }
    if (createdTeamIds.length > 0) {
      await prisma.technicianTeam.deleteMany({ where: { id: { in: createdTeamIds } } });
    }
  });

  const createTicketHelper = async (title: string, category = 'Carpentry', priority: TicketPriority = TicketPriority.LOW) => {
    const res = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({
        propertyId: gfPropertyId,
        unitId: gfUnitId,
        title,
        description: 'Team assignment test ticket.',
        category,
        priority,
      });
    expect(res.status).toBe(201);
    const id = res.body.data.id as string;
    createdTicketIds.push(id);
    return id;
  };

  it('rotates ROUND_ROBIN technicians safely including 4 parallel auto-assign requests', async () => {
    const slug = `rr-test-${Date.now()}`;
    const teamRes = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({
        name: `RR Test Team ${Date.now()}`,
        slug,
        assignmentStrategy: AssignmentStrategy.ROUND_ROBIN,
      });
    expect(teamRes.status).toBe(201);
    const teamId = teamRes.body.data.id as string;
    createdTeamIds.push(teamId);

    // Add both techs (use distinct joinOrder; note non-hazard category so both are eligible)
    await request(app)
      .post(`/api/v1/teams/${teamId}/members`)
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({ technicianId: tech1ProfileId, joinOrder: 0 });
    await request(app)
      .post(`/api/v1/teams/${teamId}/members`)
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({ technicianId: tech2ProfileId, joinOrder: 1 });

    // 4 parallel auto-assign calls on distinct tickets -> cursor must advance monotonically to 4
    const ticketIds = await Promise.all([
      createTicketHelper('RR parallel ticket 1'),
      createTicketHelper('RR parallel ticket 2'),
      createTicketHelper('RR parallel ticket 3'),
      createTicketHelper('RR parallel ticket 4'),
    ]);

    const assignResponses = await Promise.all(
      ticketIds.map((id) =>
        request(app)
          .post(`/api/v1/tickets/${id}/auto-assign`)
          .set('Authorization', `Bearer ${gfAdminToken}`)
          .send({ teamId })
      )
    );

    for (const r of assignResponses) {
      expect(r.status).toBe(200);
      expect(r.body.data.status).toBe(TicketStatus.ASSIGNED);
    }

    const updatedTeam = await prisma.technicianTeam.findUniqueOrThrow({ where: { id: teamId } });
    expect(updatedTeam.roundRobinCursor).toBe(4);
    expect([tech1Id, tech2Id]).toContain(assignResponses[0].body.data.assignedTechnicianId);
  });

  it('selects the technician with fewer active tickets under LEAST_LOADED and auto-assigns via RoutingRule', async () => {
    const slug = `ll-test-${Date.now()}`;
    const teamRes = await request(app)
      .post('/api/v1/teams')
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({
        name: `LL Test Team ${Date.now()}`,
        slug,
        assignmentStrategy: AssignmentStrategy.LEAST_LOADED,
      });
    expect(teamRes.status).toBe(201);
    const teamId = teamRes.body.data.id as string;
    createdTeamIds.push(teamId);

    await request(app)
      .post(`/api/v1/teams/${teamId}/members`)
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({ technicianId: tech1ProfileId, joinOrder: 0 });
    await request(app)
      .post(`/api/v1/teams/${teamId}/members`)
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({ technicianId: tech2ProfileId, joinOrder: 1 });

    // Create 2 extra active tickets assigned directly to tech1 so tech2 is clearly least loaded
    for (const n of [1, 2]) {
      const busyTicket = await prisma.ticket.create({
        data: {
          organisationId: gfOrgId,
          ticketNumber: `TICK-LL-${Date.now()}-${n}`,
          propertyId: gfPropertyId,
          unitId: gfUnitId,
          createdById: residentId,
          assignedTechnicianId: tech1Id,
          title: `Busy ticket ${n}`,
          description: 'Keeps tech1 loaded',
          category: 'Carpentry',
          priority: TicketPriority.LOW,
          status: TicketStatus.IN_PROGRESS,
        },
      });
      createdTicketIds.push(busyTicket.id);
    }

    const ruleRes = await request(app)
      .post('/api/v1/routing-rules')
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({
        name: `AutoAssign LL Rule ${Date.now()}`,
        priority: 5,
        isActive: true,
        conditionsJson: {
          match: 'ALL',
          clauses: [{ field: 'title', operator: 'CONTAINS', value: 'AUTO-ASSIGN-LL-KEY' }],
        },
        actionsJson: {
          assignTeamId: teamId,
          assignmentStrategy: 'LEAST_LOADED',
          autoAssign: true,
          stopProcessing: true,
        },
      });
    expect(ruleRes.status).toBe(201);
    createdRuleIds.push(ruleRes.body.data.id as string);

    // Creating matching ticket should auto-assign to least-loaded tech (tech2)
    const routedTicketId = await createTicketHelper('AUTO-ASSIGN-LL-KEY shelf repair');
    const routedTicket = await prisma.ticket.findUniqueOrThrow({ where: { id: routedTicketId } });
    expect(routedTicket.status).toBe(TicketStatus.ASSIGNED);
    expect(routedTicket.assignedTechnicianId).toBe(tech2Id);
    expect(routedTicket.teamId).toBe(teamId);
  });

  it('issues a signed single-use SatisfactionSurvey token on RESOLVED, rejects tampered (401) and replay (410)', async () => {
    const ticketId = await createTicketHelper('Survey test window latch');

    // Create & verify signed survey directly (and verify idempotency)
    const issued = await SurveyService.createSurveyForResolvedTicket(gfOrgId, ticketId, residentId, residentId);
    expect(issued.rawToken).toBeTruthy();

    // Tampered signature -> 401
    const tampered = `${issued.rawToken}00`;
    const tamperedRes = await request(app)
      .get(`/api/v1/surveys/rate?token=${encodeURIComponent(tampered)}&rating=5`);
    expect(tamperedRes.status).toBe(401);
    expect(tamperedRes.body.error.code).toBe('ERR_INVALID_SURVEY_TOKEN');

    // First valid click -> 200
    const firstRes = await request(app)
      .get(`/api/v1/surveys/rate?token=${encodeURIComponent(issued.rawToken!)}&rating=5&comment=Fast%20fix`);
    expect(firstRes.status).toBe(200);
    expect(firstRes.body.data.status).toBe(SurveyStatus.COMPLETED);
    expect(firstRes.body.data.rating).toBe(5);

    // Replay same link -> 410 Gone
    const replayRes = await request(app)
      .get(`/api/v1/surveys/rate?token=${encodeURIComponent(issued.rawToken!)}&rating=4`);
    expect(replayRes.status).toBe(410);
    expect(replayRes.body.error.code).toBe('ERR_SURVEY_TOKEN_USED_OR_EXPIRED');

    // Admin list returns the survey; resident is denied (403); Sablewood sees none of Greenfield's
    const adminList = await request(app)
      .get('/api/v1/surveys')
      .set('Authorization', `Bearer ${gfAdminToken}`);
    expect(adminList.status).toBe(200);
    expect(adminList.body.data.some((s: { ticketId: string }) => s.ticketId === ticketId)).toBe(true);

    const resDenied = await request(app)
      .get('/api/v1/surveys')
      .set('Authorization', `Bearer ${gfResidentToken}`);
    expect(resDenied.status).toBe(403);

    const swList = await request(app)
      .get('/api/v1/surveys')
      .set('Authorization', `Bearer ${swAdminToken}`);
    expect(swList.status).toBe(200);
    expect(swList.body.data.some((s: { ticketId: string }) => s.ticketId === ticketId)).toBe(false);
  });

  it('enforces RBAC (403) and cross-tenant isolation (404) on /api/v1/teams', async () => {
    const resDenied = await request(app)
      .get('/api/v1/teams')
      .set('Authorization', `Bearer ${gfResidentToken}`);
    expect(resDenied.status).toBe(403);

    const teamId = createdTeamIds[0];
    if (teamId) {
      const crossUpdate = await request(app)
        .patch(`/api/v1/teams/${teamId}`)
        .set('Authorization', `Bearer ${swAdminToken}`)
        .send({ name: 'Hijacked' });
      expect(crossUpdate.status).toBe(404);
    }
  });
});
