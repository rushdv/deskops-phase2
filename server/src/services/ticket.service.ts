import crypto from 'crypto';
import { TicketStatus, TicketPriority, TicketEventType, RoleName, TechTradeSkill, Prisma } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { emitTicketEvent } from '../lib/socket.js';
import { UserSessionPayload, TenantContext } from '../types/auth.js';
import { TicketStateMachine } from './ticketStateMachine.js';
import { RuleInterceptor } from './ruleInterceptor.js';
import { SlaService } from './sla.service.js';
import { RoutingService } from './routing.service.js';
import { TeamService } from './team.service.js';
import { SurveyService } from './survey.service.js';
import { clock } from '../lib/clock.js';

export interface CreateTicketDTO {
  propertyId: string;
  unitId: string;
  title: string;
  description: string;
  category: string;
  priority?: TicketPriority;
}

export interface TriageTicketDTO {
  category: string;
  priority: TicketPriority;
}

export class TicketService {
  // Generate collision-safe ticket number format e.g. TICK-10026-A4F2
  private static async generateTicketNumber(organisationId: string): Promise<string> {
    const count = await prisma.ticket.count({
      where: { organisationId },
    });
    const suffix = crypto.randomBytes(2).toString('hex').toUpperCase();
    return `TICK-${10000 + count + 1}-${suffix}`;
  }

  static async createTicket(
    tenant: TenantContext,
    user: UserSessionPayload,
    dto: CreateTicketDTO
  ) {
    // If resident, verify unit belongs to them or property is in the organisation
    const unit = await prisma.unit.findFirst({
      where: {
        id: dto.unitId,
        organisationId: tenant.organisationId,
        propertyId: dto.propertyId,
      },
    });

    if (!unit) {
      throw new Error('Selected property or unit not found in your organisation.');
    }

    const ruleResult = RuleInterceptor.applyCreationRules({
      title: dto.title,
      description: dto.description,
      category: dto.category,
      priority: dto.priority,
    });

    const ticketNumber = await this.generateTicketNumber(tenant.organisationId);

    const { ticket, ticketSla } = await prisma.$transaction(async (tx) => {
      const created = await tx.ticket.create({
        data: {
          organisationId: tenant.organisationId,
          ticketNumber,
          propertyId: dto.propertyId,
          unitId: dto.unitId,
          createdById: user.userId,
          title: dto.title,
          description: dto.description,
          category: dto.category,
          priority: ruleResult.modifiedPriority,
          status: TicketStatus.NEW,
        },
        include: {
          property: true,
          unit: true,
          createdBy: { select: { id: true, name: true, email: true } },
        },
      });

      // Audit event
      await tx.ticketEvent.create({
        data: {
          organisationId: tenant.organisationId,
          ticketId: created.id,
          actorId: user.userId,
          eventType: TicketEventType.STATUS_CHANGE,
          fromStatus: null,
          toStatus: TicketStatus.NEW,
          metadata: {
            reason: 'Ticket created',
            initialPriority: dto.priority || TicketPriority.MEDIUM,
            evaluatedPriority: ruleResult.modifiedPriority,
            appliedRules: ruleResult.appliedRules,
          },
        },
      });

      // Evaluate ordered JSON Routing Rules (FR-2.04) before SLA attachment
      const routingOutcome = await RoutingService.applyRoutingOnCreate(
        tx,
        tenant.organisationId,
        created,
        created.property.code,
        user.userId
      );

      if (routingOutcome) {
        created.priority = routingOutcome.finalPriority;
        if (routingOutcome.teamId) {
          created.teamId = routingOutcome.teamId;
        }
        created.matchedRuleId = routingOutcome.matchedRuleId;

        if (routingOutcome.autoAssign && routingOutcome.teamId) {
          const requireHazard = RuleInterceptor.isHazardTicket({
            title: created.title,
            description: created.description,
            category: created.category,
          });
          const selectedTech = await TeamService.selectTechnicianFromTeam(
            tx,
            tenant.organisationId,
            routingOutcome.teamId,
            {
              propertyId: created.propertyId,
              strategyOverride: routingOutcome.assignmentStrategy ?? undefined,
              requireHazardSkill: requireHazard,
            }
          );
          if (selectedTech) {
            await tx.ticket.updateMany({
              where: { id: created.id, organisationId: tenant.organisationId },
              data: {
                assignedTechnicianId: selectedTech.userId,
                status: TicketStatus.ASSIGNED,
              },
            });
            created.assignedTechnicianId = selectedTech.userId;
            created.status = TicketStatus.ASSIGNED;
            await tx.ticketEvent.create({
              data: {
                organisationId: tenant.organisationId,
                ticketId: created.id,
                actorId: user.userId,
                eventType: TicketEventType.ASSIGNMENT,
                fromStatus: TicketStatus.NEW,
                toStatus: TicketStatus.ASSIGNED,
                metadata: {
                  teamId: routingOutcome.teamId,
                  strategy: selectedTech.strategy,
                  assignedTechnicianId: selectedTech.userId,
                  assignedTechnicianName: selectedTech.name,
                  autoAssignedByRule: routingOutcome.matchedRuleId,
                },
              },
            });
          }
        }
      }

      const attachedSla = await SlaService.attachSlaForTicket(
        tx,
        tenant.organisationId,
        created,
        user.userId
      );

      return { ticket: created, ticketSla: attachedSla };
    });

    if (ticketSla) {
      await SlaService.scheduleTicketSlaJobs(ticketSla);
    }

    emitTicketEvent(tenant.organisationId, ticket.id, 'ticket:created', {
      ticketId: ticket.id,
      ticketNumber: ticket.ticketNumber,
      status: ticket.status,
      priority: ticket.priority,
    });

    return ticket;
  }

  static async listTickets(
    tenant: TenantContext,
    user: UserSessionPayload,
    options?: { cursor?: string; limit?: number; status?: TicketStatus }
  ) {
    const where: Prisma.TicketWhereInput = {
      organisationId: tenant.organisationId,
    };

    // Role-based visibility
    if (user.role === RoleName.RESIDENT) {
      where.createdById = user.userId;
    } else if (user.role === RoleName.TECHNICIAN) {
      where.assignedTechnicianId = user.userId;
    }

    if (options?.status) {
      where.status = options.status;
    }

    const take = options?.limit ? Math.min(Math.max(options.limit, 1), 100) : undefined;

    return prisma.ticket.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      ...(take ? { take } : {}),
      ...(options?.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
      include: {
        property: { select: { id: true, name: true, code: true } },
        unit: { select: { id: true, unitNumber: true } },
        createdBy: { select: { id: true, name: true, email: true } },
        assignedTechnician: { select: { id: true, name: true, email: true } },
      },
    });
  }

  static async getTicketById(tenant: TenantContext, user: UserSessionPayload, ticketId: string) {
    const ticket = await prisma.ticket.findFirst({
      where: {
        id: ticketId,
        organisationId: tenant.organisationId,
      },
      include: {
        property: true,
        unit: true,
        createdBy: { select: { id: true, name: true, email: true } },
        assignedTechnician: { select: { id: true, name: true, email: true } },
        sla: true,
        events: {
          orderBy: { createdAt: 'asc' },
          include: {
            actor: { select: { id: true, name: true, email: true } },
          },
        },
      },
    });

    if (!ticket) {
      // Safe Cross-Tenant & Non-existent response: 404
      return null;
    }

    // Role-based check
    if (user.role === RoleName.RESIDENT && ticket.createdById !== user.userId) {
      return null;
    }

    return ticket;
  }

  static async triageTicket(
    tenant: TenantContext,
    user: UserSessionPayload,
    ticketId: string,
    dto: TriageTicketDTO
  ) {
    const ticket = await prisma.ticket.findFirst({
      where: { id: ticketId, organisationId: tenant.organisationId },
      include: { organisation: true },
    });

    if (!ticket) {
      return null;
    }

    TicketStateMachine.validateTransition(
      ticket.status,
      TicketStatus.TRIAGED,
      user.role,
      ticket.resolvedAt,
      ticket.organisation.reopenWindowHours
    );

    return prisma.$transaction(async (tx) => {
      const updated = await tx.ticket.update({
        where: { id: ticketId },
        data: {
          category: dto.category,
          priority: dto.priority,
          status: TicketStatus.TRIAGED,
        },
        include: { property: true, unit: true, assignedTechnician: true },
      });

      await tx.ticketEvent.create({
        data: {
          organisationId: tenant.organisationId,
          ticketId: ticket.id,
          actorId: user.userId,
          eventType: TicketEventType.STATUS_CHANGE,
          fromStatus: ticket.status,
          toStatus: TicketStatus.TRIAGED,
          metadata: {
            assignedCategory: dto.category,
            assignedPriority: dto.priority,
          },
        },
      });

      return updated;
    }).then(async (updated) => {
      await SlaService.syncSlaOnTicketChange(tenant.organisationId, updated.id, user.userId, {
        previousStatus: ticket.status,
        newStatus: TicketStatus.TRIAGED,
        priorityChanged: ticket.priority !== dto.priority,
        firstResponded: true,
      });
      emitTicketEvent(tenant.organisationId, updated.id, 'ticket:updated', {
        ticketId: updated.id,
        status: updated.status,
        priority: updated.priority,
        assignedTechnicianId: updated.assignedTechnicianId,
      });
      return updated;
    });
  }

  static async assignTicket(
    tenant: TenantContext,
    user: UserSessionPayload,
    ticketId: string,
    assignedTechnicianId: string
  ) {
    const ticket = await prisma.ticket.findFirst({
      where: { id: ticketId, organisationId: tenant.organisationId },
      include: { organisation: true },
    });

    if (!ticket) {
      return null;
    }

    TicketStateMachine.validateTransition(
      ticket.status,
      TicketStatus.ASSIGNED,
      user.role,
      ticket.resolvedAt,
      ticket.organisation.reopenWindowHours
    );

    // Verify technician exists and belongs to the organisation
    const technician = await prisma.user.findFirst({
      where: {
        id: assignedTechnicianId,
        organisationId: tenant.organisationId,
        isActive: true,
        role: { name: RoleName.TECHNICIAN },
      },
    });

    if (!technician) {
      throw new Error('Technician not found or does not belong to this organisation.');
    }

    return prisma.$transaction(async (tx) => {
      // Atomic conditional update to prevent race conditions (NFR-03, AC-1.2)
      // Only a ticket currently in TRIAGED status can transition to ASSIGNED
      const updateResult = await tx.ticket.updateMany({
        where: {
          id: ticketId,
          organisationId: tenant.organisationId,
          status: TicketStatus.TRIAGED,
        },
        data: {
          assignedTechnicianId,
          status: TicketStatus.ASSIGNED,
        },
      });

      if (updateResult.count === 0) {
        throw new Error(
          'ERR_ILLEGAL_STATE_TRANSITION: Ticket cannot be assigned. It is either already assigned, closed, or not in TRIAGED status.'
        );
      }

      const updated = await tx.ticket.findUniqueOrThrow({
        where: { id: ticketId },
        include: { property: true, unit: true, assignedTechnician: true },
      });

      await tx.ticketEvent.create({
        data: {
          organisationId: tenant.organisationId,
          ticketId: ticket.id,
          actorId: user.userId,
          eventType: TicketEventType.ASSIGNMENT,
          fromStatus: TicketStatus.TRIAGED,
          toStatus: TicketStatus.ASSIGNED,
          metadata: {
            assignedTechnicianId,
            assignedTechnicianName: technician.name,
          },
        },
      });

      return updated;
    }).then(async (updated) => {
      await SlaService.syncSlaOnTicketChange(tenant.organisationId, updated.id, user.userId, {
        previousStatus: TicketStatus.TRIAGED,
        newStatus: TicketStatus.ASSIGNED,
        firstResponded: true,
      });
      emitTicketEvent(tenant.organisationId, updated.id, 'ticket:updated', {
        ticketId: updated.id,
        status: updated.status,
        priority: updated.priority,
        assignedTechnicianId: updated.assignedTechnicianId,
      });
      return updated;
    });
  }

  static async updateTicketStatus(
    tenant: TenantContext,
    user: UserSessionPayload,
    ticketId: string,
    targetStatus: TicketStatus,
    reasonOrNotes?: string
  ) {
    const ticket = await prisma.ticket.findFirst({
      where: { id: ticketId, organisationId: tenant.organisationId },
      include: { organisation: true },
    });

    if (!ticket) {
      return null;
    }

    // Technician can only update their own assigned tickets
    if (user.role === RoleName.TECHNICIAN && ticket.assignedTechnicianId !== user.userId) {
      throw new Error('Technicians may only update tickets assigned directly to them.');
    }

    TicketStateMachine.validateTransition(
      ticket.status,
      targetStatus,
      user.role,
      ticket.resolvedAt,
      ticket.organisation.reopenWindowHours
    );

    // Client-specific rule (FR-1.08 / AC-1.5 — Harrowfield Homes Trust):
    // Damp, gas, or electrical hazard tickets must be assigned to a technician
    // with the 'HAZARD' skill before moving to IN_PROGRESS.
    if (
      targetStatus === TicketStatus.IN_PROGRESS &&
      RuleInterceptor.isHazardTicket({
        title: ticket.title,
        description: ticket.description,
        category: ticket.category,
      })
    ) {
      if (!ticket.assignedTechnicianId) {
        throw new Error(
          'ERR_HAZARD_SKILL_REQUIRED: Hazard tickets must be assigned to a technician with the HAZARD skill before moving to IN_PROGRESS.'
        );
      }

      const techProfile = await prisma.technicianProfile.findFirst({
        where: {
          userId: ticket.assignedTechnicianId,
          organisationId: tenant.organisationId,
        },
        include: { skills: true },
      });

      const hasHazardSkill = techProfile?.skills.some((s) => s.skill === TechTradeSkill.HAZARD) ?? false;
      if (!hasHazardSkill) {
        throw new Error(
          'ERR_HAZARD_SKILL_REQUIRED: Assigned technician lacks the required HAZARD skill to start work on damp, gas, or electrical hazard tickets.'
        );
      }
    }

    const updateData: Prisma.TicketUpdateInput = {
      status: targetStatus,
    };

    if (targetStatus === TicketStatus.RESOLVED) {
      updateData.resolvedAt = clock.now();
    } else if (targetStatus === TicketStatus.CLOSED) {
      updateData.closedAt = clock.now();
    }

    return prisma.$transaction(async (tx) => {
      const updated = await tx.ticket.update({
        where: { id: ticketId },
        data: updateData,
        include: { property: true, unit: true, assignedTechnician: true },
      });

      await tx.ticketEvent.create({
        data: {
          organisationId: tenant.organisationId,
          ticketId: ticket.id,
          actorId: user.userId,
          eventType: TicketEventType.STATUS_CHANGE,
          fromStatus: ticket.status,
          toStatus: targetStatus,
          metadata: {
            notes: reasonOrNotes || null,
          },
        },
      });

      return updated;
    }).then(async (updated) => {
      await SlaService.syncSlaOnTicketChange(tenant.organisationId, updated.id, user.userId, {
        previousStatus: ticket.status,
        newStatus: targetStatus,
        firstResponded: user.role !== RoleName.RESIDENT,
      });
      if (targetStatus === TicketStatus.RESOLVED) {
        await SurveyService.createSurveyForResolvedTicket(
          tenant.organisationId,
          updated.id,
          ticket.createdById,
          user.userId
        ).catch(() => null);
      }
      emitTicketEvent(tenant.organisationId, updated.id, 'ticket:updated', {
        ticketId: updated.id,
        status: updated.status,
        priority: updated.priority,
        assignedTechnicianId: updated.assignedTechnicianId,
      });
      return updated;
    });
  }

  /**
   * CR-1: Duplicate Ticket Merge (AC-1.4)
   * Merges a duplicate ticket into a primary ticket within the same tenant.
   * Reassociates comments and watchers, closes the duplicate, and records TICKET_MERGED events.
   */
  static async mergeTickets(
    tenant: TenantContext,
    user: UserSessionPayload,
    primaryTicketId: string,
    duplicateTicketId: string,
    reason?: string
  ) {
    if (primaryTicketId === duplicateTicketId) {
      throw new Error('ERR_VALIDATION_FAILED: Cannot merge a ticket into itself.');
    }

    // 1. Fetch both tickets and ensure tenant isolation
    const [primaryTicket, duplicateTicket] = await Promise.all([
      prisma.ticket.findFirst({
        where: { id: primaryTicketId, organisationId: tenant.organisationId },
      }),
      prisma.ticket.findFirst({
        where: { id: duplicateTicketId, organisationId: tenant.organisationId },
      }),
    ]);

    if (!primaryTicket) {
      throw new Error('Primary ticket not found in your organisation.');
    }

    if (!duplicateTicket) {
      throw new Error('Duplicate ticket not found in your organisation.');
    }

    if (duplicateTicket.status === TicketStatus.CLOSED) {
      throw new Error('ERR_ILLEGAL_STATE_TRANSITION: Duplicate ticket is already CLOSED.');
    }

    return prisma.$transaction(async (tx) => {
      // 2. Reassociate all comments from duplicate ticket to primary ticket
      await tx.comment.updateMany({
        where: { ticketId: duplicateTicketId },
        data: { ticketId: primaryTicketId },
      });

      // 3. Reassociate watchers (avoiding unique constraint collision)
      const duplicateWatchers = await tx.watcher.findMany({
        where: { ticketId: duplicateTicketId },
      });
      const primaryWatchers = await tx.watcher.findMany({
        where: { ticketId: primaryTicketId },
      });
      const primaryWatcherUserIds = new Set(primaryWatchers.map((w) => w.userId));

      for (const dw of duplicateWatchers) {
        if (!primaryWatcherUserIds.has(dw.userId)) {
          await tx.watcher.create({
            data: {
              organisationId: tenant.organisationId,
              ticketId: primaryTicketId,
              userId: dw.userId,
            },
          });
        }
      }

      // Remove old watchers from duplicate ticket
      await tx.watcher.deleteMany({
        where: { ticketId: duplicateTicketId },
      });

      // 4. Close duplicate ticket
      const closedDuplicate = await tx.ticket.update({
        where: { id: duplicateTicketId },
        data: {
          status: TicketStatus.CLOSED,
          closedAt: new Date(),
        },
      });

      // 5. Append immutable TICKET_MERGED events on both tickets (AC-1.4)
      await tx.ticketEvent.create({
        data: {
          organisationId: tenant.organisationId,
          ticketId: duplicateTicketId,
          actorId: user.userId,
          eventType: TicketEventType.TICKET_MERGED,
          fromStatus: duplicateTicket.status,
          toStatus: TicketStatus.CLOSED,
          metadata: {
            mergedIntoTicketId: primaryTicket.id,
            mergedIntoTicketNumber: primaryTicket.ticketNumber,
            reason: reason || 'Merged as duplicate',
          },
        },
      });

      await tx.ticketEvent.create({
        data: {
          organisationId: tenant.organisationId,
          ticketId: primaryTicketId,
          actorId: user.userId,
          eventType: TicketEventType.TICKET_MERGED,
          metadata: {
            mergedDuplicateTicketId: duplicateTicket.id,
            mergedDuplicateTicketNumber: duplicateTicket.ticketNumber,
            reason: reason || 'Merged duplicate ticket into this ticket',
          },
        },
      });

      // 6. Return primary ticket with full relations
      const updatedPrimary = await tx.ticket.findUniqueOrThrow({
        where: { id: primaryTicketId },
        include: {
          property: true,
          unit: true,
          assignedTechnician: true,
          comments: { orderBy: { createdAt: 'asc' } },
          events: { orderBy: { createdAt: 'asc' } },
        },
      });

      return {
        primaryTicket: updatedPrimary,
        duplicateTicket: closedDuplicate,
      };
    }).then(async (result) => {
      await SlaService.syncSlaOnTicketChange(
        tenant.organisationId,
        result.duplicateTicket.id,
        user.userId,
        {
          previousStatus: duplicateTicket.status,
          newStatus: TicketStatus.CLOSED,
        }
      );
      emitTicketEvent(tenant.organisationId, result.primaryTicket.id, 'ticket:merged', {
        primaryTicketId: result.primaryTicket.id,
        duplicateTicketId: result.duplicateTicket.id,
      });
      return result;
    });
  }
}


