import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { TicketEventType, TicketPriority } from '@prisma/client';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';
import { evaluateRoutingRule } from '../src/services/routing.service.js';

describe('Week 3 Task 3 — FR-2.04 & FR-2.05: JSON Routing Rules Engine & Dry-Run Tester', () => {
  let gfAdminToken: string;
  let gfTechToken: string;
  let gfResidentToken: string;
  let swAdminToken: string;

  let gfCorpId: string;
  let gfCorpUnitId: string;

  const createdRuleIds: string[] = [];
  const createdTicketIds: string[] = [];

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
    const gfCorp = await prisma.property.findFirstOrThrow({
      where: { organisationId: gfOrg.id, code: 'GF-CORP' },
    });
    gfCorpId = gfCorp.id;
    const unit = await prisma.unit.findFirstOrThrow({ where: { propertyId: gfCorp.id } });
    gfCorpUnitId = unit.id;
  });

  afterAll(async () => {
    if (createdTicketIds.length > 0) {
      await prisma.notification.deleteMany({ where: { ticketId: { in: createdTicketIds } } });
      await prisma.ticket.deleteMany({ where: { id: { in: createdTicketIds } } });
    }
    if (createdRuleIds.length > 0) {
      await prisma.routingRule.deleteMany({ where: { id: { in: createdRuleIds } } });
    }
  });

  it('evaluates ALL/ANY and EQUALS/NOT_EQUALS/IN/CONTAINS operators cleanly', () => {
    const candidate = {
      propertyId: 'prop-1',
      propertyCode: 'TOWER-B',
      category: 'Plumbing',
      priority: TicketPriority.MEDIUM,
      title: 'Burst riser pipe in basement',
      description: 'Major leak near pump room.',
    };

    expect(
      evaluateRoutingRule(
        {
          match: 'ALL',
          clauses: [
            { field: 'category', operator: 'EQUALS', value: 'plumbing' },
            { field: 'propertyCode', operator: 'IN', value: ['TOWER-A', 'TOWER-B'] },
            { field: 'priority', operator: 'NOT_EQUALS', value: 'LOW' },
            { field: 'title', operator: 'CONTAINS', value: 'riser pipe' },
          ],
        },
        candidate
      ).matched
    ).toBe(true);

    expect(
      evaluateRoutingRule(
        {
          match: 'ANY',
          clauses: [
            { field: 'category', operator: 'EQUALS', value: 'HVAC' },
            { field: 'description', operator: 'CONTAINS', value: 'pump room' },
          ],
        },
        candidate
      ).matched
    ).toBe(true);

    expect(
      evaluateRoutingRule(
        {
          match: 'ALL',
          clauses: [
            { field: 'category', operator: 'EQUALS', value: 'Plumbing' },
            { field: 'propertyCode', operator: 'EQUALS', value: 'TOWER-C' },
          ],
        },
        candidate
      ).matched
    ).toBe(false);
  });

  it('enforces priority order (priority 1 wins before priority 50) and dry-run performs zero DB mutations', async () => {
    const highRuleRes = await request(app)
      .post('/api/v1/routing-rules')
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({
        name: `Test High Priority Rule ${Date.now()}`,
        priority: 1,
        isActive: true,
        conditionsJson: {
          match: 'ALL',
          clauses: [{ field: 'title', operator: 'CONTAINS', value: 'ROUTING-UNIQUE-KEY' }],
        },
        actionsJson: {
          assignTeamSlug: 'plumbing-response',
          assignmentStrategy: 'ROUND_ROBIN',
          setPriority: 'HIGH',
          autoAssign: false,
          stopProcessing: true,
        },
      });
    expect(highRuleRes.status).toBe(201);
    const highRuleId = highRuleRes.body.data.id as string;
    createdRuleIds.push(highRuleId);

    const lowRuleRes = await request(app)
      .post('/api/v1/routing-rules')
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({
        name: `Test Lower Priority Rule ${Date.now()}`,
        priority: 50,
        isActive: true,
        conditionsJson: {
          match: 'ALL',
          clauses: [{ field: 'title', operator: 'CONTAINS', value: 'ROUTING-UNIQUE-KEY' }],
        },
        actionsJson: {
          assignTeamSlug: 'general-ops',
          setPriority: 'URGENT',
          autoAssign: false,
          stopProcessing: true,
        },
      });
    expect(lowRuleRes.status).toBe(201);
    createdRuleIds.push(lowRuleRes.body.data.id as string);

    const ticketCountBefore = await prisma.ticket.count();

    // Dry-run tester must match priority 1 rule first and create ZERO tickets
    const dryRunRes = await request(app)
      .post('/api/v1/routing-rules/dry-run')
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({
        propertyId: gfCorpId,
        category: 'Plumbing',
        priority: 'LOW',
        title: 'ROUTING-UNIQUE-KEY sample leak',
        description: 'Testing ordered evaluation',
      });
    expect(dryRunRes.status).toBe(200);
    expect(dryRunRes.body.data.matchedRule.id).toBe(highRuleId);
    expect(dryRunRes.body.data.simulatedActions.finalPriority).toBe('HIGH');
    expect(dryRunRes.body.data.simulatedActions.teamSlug).toBe('plumbing-response');

    const ticketCountAfter = await prisma.ticket.count();
    expect(ticketCountAfter).toBe(ticketCountBefore);

    // Real ticket creation applies the rule and logs TICKET_ROUTED event
    const createRes = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${gfAdminToken}`)
      .send({
        propertyId: gfCorpId,
        unitId: gfCorpUnitId,
        title: 'ROUTING-UNIQUE-KEY real leak',
        description: 'Verifying routing on create.',
        category: 'Plumbing',
        priority: 'LOW',
      });
    expect(createRes.status).toBe(201);
    const ticketId = createRes.body.data.id as string;
    createdTicketIds.push(ticketId);

    const persistedTicket = await prisma.ticket.findUniqueOrThrow({ where: { id: ticketId } });
    expect(persistedTicket.matchedRuleId).toBe(highRuleId);
    expect(persistedTicket.priority).toBe(TicketPriority.HIGH);

    const events = await prisma.ticketEvent.findMany({ where: { ticketId } });
    expect(events.some((e) => e.eventType === TicketEventType.TICKET_ROUTED)).toBe(true);
  });

  it('enforces RBAC (403 for RESIDENT/TECHNICIAN) and cross-tenant isolation (404)', async () => {
    const resDenied = await request(app)
      .get('/api/v1/routing-rules')
      .set('Authorization', `Bearer ${gfResidentToken}`);
    expect(resDenied.status).toBe(403);

    const techDenied = await request(app)
      .post('/api/v1/routing-rules/dry-run')
      .set('Authorization', `Bearer ${gfTechToken}`)
      .send({ category: 'Plumbing', priority: 'MEDIUM', title: 'Test' });
    expect(techDenied.status).toBe(403);

    const ruleId = createdRuleIds[0];
    if (ruleId) {
      const crossUpdate = await request(app)
        .patch(`/api/v1/routing-rules/${ruleId}`)
        .set('Authorization', `Bearer ${swAdminToken}`)
        .send({ isActive: false });
      expect(crossUpdate.status).toBe(404);

      const crossDelete = await request(app)
        .delete(`/api/v1/routing-rules/${ruleId}`)
        .set('Authorization', `Bearer ${swAdminToken}`);
      expect(crossDelete.status).toBe(404);
    }
  });
});
