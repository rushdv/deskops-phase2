import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import prisma from '../src/lib/prisma.js';
import { RuleInterceptor } from '../src/services/ruleInterceptor.js';
import { TicketPriority, TicketEventType } from '@prisma/client';

describe('FR-1.08 & AC-1.5: Client-Specific Business Rule Interceptor', () => {
  let residentToken: string;
  let propertyId: string;
  let unitId: string;
  let createdTicketId: string;

  beforeAll(async () => {
    // 1. Authenticate Resident
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'resident@greenfield.com', password: 'Password123!' });
    expect(loginRes.status).toBe(200);
    residentToken = loginRes.body.data.accessToken;

    const org = await prisma.organisation.findFirstOrThrow({ where: { slug: 'greenfield-facilities' } });
    const property = await prisma.property.findFirstOrThrow({ where: { organisationId: org.id } });
    const unit = await prisma.unit.findFirstOrThrow({ where: { propertyId: property.id } });

    propertyId = property.id;
    unitId = unit.id;
  });

  afterAll(async () => {
    if (createdTicketId) {
      await prisma.ticketEvent.deleteMany({ where: { ticketId: createdTicketId } });
      await prisma.ticket.deleteMany({ where: { id: createdTicketId } });
    }
  });

  describe('RuleInterceptor Unit Evaluation', () => {
    it('Elevates safety hazards (gas leak, electrical fire, sparking) to URGENT priority', () => {
      const evaluation = RuleInterceptor.applyCreationRules({
        title: 'Apparent gas leak in corridor',
        description: 'Strong gas smell coming from meter box.',
        category: 'Maintenance',
        priority: TicketPriority.LOW,
      });

      expect(evaluation.isEscalated).toBe(true);
      expect(evaluation.modifiedPriority).toBe(TicketPriority.URGENT);
      expect(evaluation.appliedRules[0]).toContain('RULE_SAFETY_HAZARD_ELEVATION');
    });

    it('Preserves original priority when no safety hazard keywords are present', () => {
      const evaluation = RuleInterceptor.applyCreationRules({
        title: 'Loose cupboard door hinge',
        description: 'The kitchen cabinet hinge is wobbly.',
        category: 'Carpentry',
        priority: TicketPriority.LOW,
      });

      expect(evaluation.isEscalated).toBe(false);
      expect(evaluation.modifiedPriority).toBe(TicketPriority.LOW);
      expect(evaluation.appliedRules.length).toBe(0);
    });

    it('Applies water damage floor rule elevating plumbing water leaks to at least HIGH', () => {
      const evaluation = RuleInterceptor.applyCreationRules({
        title: 'Bathroom water leak',
        description: 'Noticeable water leak under the bathroom basin.',
        category: 'Plumbing',
        priority: TicketPriority.LOW,
      });

      expect(evaluation.modifiedPriority).toBe(TicketPriority.HIGH);
      expect(evaluation.appliedRules).toContain('RULE_WATER_DAMAGE_FLOOR: Minimum priority elevated to HIGH');
    });
  });

  describe('Integration with Ticket Creation API (AC-1.5)', () => {
    it('AC-1.5: Submitting a safety hazard ticket automatically elevates priority and logs rule audit metadata', async () => {
      const res = await request(app)
        .post('/api/v1/tickets')
        .set('Authorization', `Bearer ${residentToken}`)
        .send({
          propertyId,
          unitId,
          title: 'Exposed wire sparking near elevator',
          description: 'Dangerous exposed wire sparking when residents walk past.',
          category: 'Electrical',
          priority: TicketPriority.LOW, // Resident sent LOW, but rule should elevate to URGENT
        });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      const ticket = res.body.data;
      createdTicketId = ticket.id;

      // Assert rule intercepted and elevated priority
      expect(ticket.priority).toBe(TicketPriority.URGENT);

      // Verify audit event contains rule evaluation metadata
      const creationEvent = await prisma.ticketEvent.findFirstOrThrow({
        where: {
          ticketId: createdTicketId,
          eventType: TicketEventType.STATUS_CHANGE,
        },
      });

      const metadata = creationEvent.metadata as Record<string, unknown>;
      expect(metadata.initialPriority).toBe(TicketPriority.LOW);
      expect(metadata.evaluatedPriority).toBe(TicketPriority.URGENT);
      expect(Array.isArray(metadata.appliedRules)).toBe(true);
    });

    it('AC-1.5: Blocks IN_PROGRESS on a damp/gas/electrical hazard ticket for a technician without HAZARD skill, and allows a technician with HAZARD skill', async () => {
      const adminLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'admin@greenfield.com', password: 'Password123!' });
      expect(adminLogin.status).toBe(200);
      const adminToken = adminLogin.body.data.accessToken;

      const techHazardLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'tech@greenfield.com', password: 'Password123!' });
      expect(techHazardLogin.status).toBe(200);
      const techHazardToken = techHazardLogin.body.data.accessToken;
      const techHazardId = techHazardLogin.body.data.user.userId;

      const techNonHazardLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: 'tech2@greenfield.com', password: 'Password123!' });
      expect(techNonHazardLogin.status).toBe(200);
      const techNonHazardToken = techNonHazardLogin.body.data.accessToken;
      const techNonHazardId = techNonHazardLogin.body.data.user.userId;

      // 1. Create a damp hazard ticket
      const create1 = await request(app)
        .post('/api/v1/tickets')
        .set('Authorization', `Bearer ${residentToken}`)
        .send({
          propertyId,
          unitId,
          title: 'Severe damp spreading on bedroom wall',
          description: 'Damp patch growing rapidly behind the radiator.',
          category: 'Maintenance',
          priority: TicketPriority.LOW,
        });
      expect(create1.status).toBe(201);
      const blockedTicketId = create1.body.data.id;
      expect(create1.body.data.priority).toBe(TicketPriority.URGENT);

      // Triage & assign to non-hazard technician
      await request(app)
        .patch(`/api/v1/tickets/${blockedTicketId}/triage`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ category: 'Maintenance', priority: TicketPriority.URGENT })
        .expect(200);

      await request(app)
        .patch(`/api/v1/tickets/${blockedTicketId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ assignedTechnicianId: techNonHazardId })
        .expect(200);

      // Attempt IN_PROGRESS as non-hazard technician -> must be rejected with 422 ERR_HAZARD_SKILL_REQUIRED
      const blockedTransition = await request(app)
        .patch(`/api/v1/tickets/${blockedTicketId}/status`)
        .set('Authorization', `Bearer ${techNonHazardToken}`)
        .send({ status: 'IN_PROGRESS', notes: 'Attempting to start hazard work without training' });

      expect(blockedTransition.status).toBe(422);
      expect(blockedTransition.body.success).toBe(false);
      expect(blockedTransition.body.error.code).toBe('ERR_HAZARD_SKILL_REQUIRED');

      // 2. Create another hazard ticket and assign to HAZARD-skilled technician
      const create2 = await request(app)
        .post('/api/v1/tickets')
        .set('Authorization', `Bearer ${residentToken}`)
        .send({
          propertyId,
          unitId,
          title: 'Gas smell in utility closet',
          description: 'Possible gas leak near boiler pipe.',
          category: 'Gas',
          priority: TicketPriority.MEDIUM,
        });
      expect(create2.status).toBe(201);
      const allowedTicketId = create2.body.data.id;
      expect(create2.body.data.priority).toBe(TicketPriority.URGENT);

      await request(app)
        .patch(`/api/v1/tickets/${allowedTicketId}/triage`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ category: 'Gas', priority: TicketPriority.URGENT })
        .expect(200);

      await request(app)
        .patch(`/api/v1/tickets/${allowedTicketId}/assign`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ assignedTechnicianId: techHazardId })
        .expect(200);

      // Attempt IN_PROGRESS as HAZARD-skilled technician -> succeeds
      const allowedTransition = await request(app)
        .patch(`/api/v1/tickets/${allowedTicketId}/status`)
        .set('Authorization', `Bearer ${techHazardToken}`)
        .send({ status: 'IN_PROGRESS', notes: 'Certified hazard technician starting inspection' });

      expect(allowedTransition.status).toBe(200);
      expect(allowedTransition.body.success).toBe(true);
      expect(allowedTransition.body.data.status).toBe('IN_PROGRESS');

      // Cleanup
      await prisma.ticketEvent.deleteMany({ where: { ticketId: { in: [blockedTicketId, allowedTicketId] } } });
      await prisma.ticket.deleteMany({ where: { id: { in: [blockedTicketId, allowedTicketId] } } });
    });
  });
});
