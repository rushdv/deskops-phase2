import {
  AssignmentStrategy,
  Prisma,
  RoleName,
  TechTradeSkill,
  TicketEventType,
  TicketStatus,
} from '@prisma/client';
import prisma from '../lib/prisma.js';
import { emitTicketEvent } from '../lib/socket.js';
import { TenantContext, UserSessionPayload } from '../types/auth.js';
import { RuleInterceptor } from './ruleInterceptor.js';
import { SlaService } from './sla.service.js';

type PrismaTx = Prisma.TransactionClient | typeof prisma;

const ACTIVE_TICKET_STATUSES: TicketStatus[] = [
  TicketStatus.ASSIGNED,
  TicketStatus.IN_PROGRESS,
  TicketStatus.ON_HOLD,
];

export interface CreateTeamDTO {
  name: string;
  slug: string;
  assignmentStrategy?: AssignmentStrategy;
  onCallTechnicianId?: string | null;
  isActive?: boolean;
}

export interface UpdateTeamDTO {
  name?: string;
  assignmentStrategy?: AssignmentStrategy;
  onCallTechnicianId?: string | null;
  isActive?: boolean;
}

/**
 * Tenant-scoped Technician Teams & concurrency-safe assignment service (FR-2.06, NFR-03).
 */
export class TeamService {
  static async listTeams(tenant: TenantContext) {
    return prisma.technicianTeam.findMany({
      where: { organisationId: tenant.organisationId },
      orderBy: { name: 'asc' },
      include: {
        members: {
          orderBy: [{ joinOrder: 'asc' }, { technicianId: 'asc' }],
          include: {
            technician: {
              include: {
                user: { select: { id: true, name: true, email: true, isActive: true } },
                skills: { select: { skill: true } },
                coverages: { select: { propertyId: true } },
              },
            },
          },
        },
      },
    });
  }

  static async createTeam(tenant: TenantContext, dto: CreateTeamDTO) {
    return prisma.technicianTeam.create({
      data: {
        organisationId: tenant.organisationId,
        name: dto.name,
        slug: dto.slug.toLowerCase(),
        assignmentStrategy: dto.assignmentStrategy ?? AssignmentStrategy.ROUND_ROBIN,
        onCallTechnicianId: dto.onCallTechnicianId ?? null,
        isActive: dto.isActive ?? true,
      },
      include: { members: true },
    });
  }

  static async updateTeam(tenant: TenantContext, teamId: string, dto: UpdateTeamDTO) {
    const existing = await prisma.technicianTeam.findFirst({
      where: { id: teamId, organisationId: tenant.organisationId },
    });
    if (!existing) {
      return null;
    }

    return prisma.technicianTeam.update({
      where: { id: existing.id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.assignmentStrategy !== undefined ? { assignmentStrategy: dto.assignmentStrategy } : {}),
        ...(dto.onCallTechnicianId !== undefined ? { onCallTechnicianId: dto.onCallTechnicianId } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
      include: { members: true },
    });
  }

  static async addMember(
    tenant: TenantContext,
    teamId: string,
    technicianProfileOrUserId: string,
    joinOrder?: number
  ) {
    const team = await prisma.technicianTeam.findFirst({
      where: { id: teamId, organisationId: tenant.organisationId },
    });
    if (!team) {
      return null;
    }

    const techProfile = await prisma.technicianProfile.findFirst({
      where: {
        organisationId: tenant.organisationId,
        OR: [{ id: technicianProfileOrUserId }, { userId: technicianProfileOrUserId }],
      },
      include: {
        user: { select: { id: true, name: true, email: true } },
      },
    });
    if (!techProfile) {
      throw new Error('NOT_FOUND: Technician profile not found in your organisation.');
    }

    const existingCount = await prisma.technicianTeamMember.count({
      where: { teamId: team.id, organisationId: tenant.organisationId },
    });

    return prisma.technicianTeamMember.upsert({
      where: {
        teamId_technicianId: {
          teamId: team.id,
          technicianId: techProfile.id,
        },
      },
      update: {
        ...(joinOrder !== undefined ? { joinOrder } : {}),
      },
      create: {
        organisationId: tenant.organisationId,
        teamId: team.id,
        technicianId: techProfile.id,
        joinOrder: joinOrder ?? existingCount,
      },
      include: {
        technician: {
          include: { user: { select: { id: true, name: true, email: true } } },
        },
      },
    });
  }

  static async removeMember(tenant: TenantContext, teamId: string, technicianId: string) {
    const deleted = await prisma.technicianTeamMember.deleteMany({
      where: {
        organisationId: tenant.organisationId,
        teamId,
        technician: {
          OR: [{ id: technicianId }, { userId: technicianId }],
        },
      },
    });
    return deleted.count > 0;
  }

  /**
   * Selects the next eligible technician inside a transaction using either:
   * - ROUND_ROBIN (PostgreSQL row-locked cursor via SELECT ... FOR UPDATE)
   * - LEAST_LOADED (lowest count of active tickets inside the transaction)
   */
  static async selectTechnicianFromTeam(
    tx: PrismaTx,
    organisationId: string,
    teamId: string,
    options?: {
      propertyId?: string;
      strategyOverride?: AssignmentStrategy;
      requireHazardSkill?: boolean;
    }
  ): Promise<{ userId: string; name: string; strategy: AssignmentStrategy } | null> {
    const lockedRows = await tx.$queryRaw<
      Array<{ id: string; assignmentStrategy: AssignmentStrategy; roundRobinCursor: number }>
    >`
      SELECT "id", "assignmentStrategy", "roundRobinCursor"
      FROM "technician_teams"
      WHERE "id" = ${teamId}
        AND "organisationId" = ${organisationId}
        AND "isActive" = true
      FOR UPDATE
    `;

    const teamRow = lockedRows[0];
    if (!teamRow) {
      return null;
    }

    const members = await tx.technicianTeamMember.findMany({
      where: {
        organisationId,
        teamId,
        technician: {
          user: {
            isActive: true,
            role: { name: RoleName.TECHNICIAN },
          },
        },
      },
      orderBy: [{ joinOrder: 'asc' }, { technicianId: 'asc' }],
      include: {
        technician: {
          include: {
            user: { select: { id: true, name: true } },
            skills: { select: { skill: true } },
            coverages: { select: { propertyId: true } },
          },
        },
      },
    });

    if (members.length === 0) {
      return null;
    }

    let eligible = options?.requireHazardSkill
      ? members.filter((m) => m.technician.skills.some((s) => s.skill === TechTradeSkill.HAZARD))
      : members;

    if (eligible.length === 0) {
      return null;
    }

    if (options?.propertyId) {
      const propertyMatched = eligible.filter((m) =>
        m.technician.coverages.some((c) => c.propertyId === options.propertyId)
      );
      if (propertyMatched.length > 0) {
        eligible = propertyMatched;
      }
    }

    const strategy = options?.strategyOverride ?? teamRow.assignmentStrategy;

    if (strategy === AssignmentStrategy.ROUND_ROBIN) {
      const idx = teamRow.roundRobinCursor % eligible.length;
      const chosen = eligible[idx];
      await tx.technicianTeam.update({
        where: { id: teamRow.id },
        data: { roundRobinCursor: teamRow.roundRobinCursor + 1 },
      });
      return {
        userId: chosen.technician.user.id,
        name: chosen.technician.user.name,
        strategy,
      };
    }

    // LEAST_LOADED strategy
    const userIds = eligible.map((m) => m.technician.user.id);
    const activeTickets = await tx.ticket.groupBy({
      by: ['assignedTechnicianId'],
      where: {
        organisationId,
        assignedTechnicianId: { in: userIds },
        status: { in: ACTIVE_TICKET_STATUSES },
      },
      _count: { _all: true },
    });

    const loadMap = new Map<string, number>();
    for (const row of activeTickets) {
      if (row.assignedTechnicianId) {
        loadMap.set(row.assignedTechnicianId, row._count._all);
      }
    }

    let best = eligible[0];
    let bestCount = loadMap.get(best.technician.user.id) ?? 0;

    for (let i = 1; i < eligible.length; i += 1) {
      const candidate = eligible[i];
      const count = loadMap.get(candidate.technician.user.id) ?? 0;
      if (count < bestCount) {
        best = candidate;
        bestCount = count;
      }
    }

    return {
      userId: best.technician.user.id,
      name: best.technician.user.name,
      strategy,
    };
  }

  /**
   * Automatically assigns an unassigned ticket (NEW or TRIAGED) to a technician in the target team.
   */
  static async autoAssignTicket(
    tenant: TenantContext,
    user: UserSessionPayload,
    ticketId: string,
    dto: { teamId: string; strategy?: AssignmentStrategy }
  ) {
    const ticket = await prisma.ticket.findFirst({
      where: { id: ticketId, organisationId: tenant.organisationId },
    });
    if (!ticket) {
      return null;
    }

    if (ticket.status !== TicketStatus.NEW && ticket.status !== TicketStatus.TRIAGED) {
      throw new Error(
        `ERR_ILLEGAL_STATE_TRANSITION: Ticket in ${ticket.status} status cannot be auto-assigned.`
      );
    }

    const requireHazard = RuleInterceptor.isHazardTicket({
      title: ticket.title,
      description: ticket.description,
      category: ticket.category,
    });

    // Keep row-locked transaction lean so concurrent ROUND_ROBIN requests do not stall
    await prisma.$transaction(
      async (tx) => {
        const selected = await this.selectTechnicianFromTeam(tx, tenant.organisationId, dto.teamId, {
          propertyId: ticket.propertyId,
          strategyOverride: dto.strategy,
          requireHazardSkill: requireHazard,
        });

        if (!selected) {
          throw new Error('NOT_FOUND: No eligible active technician found in the selected team.');
        }

        const res = await tx.ticket.updateMany({
          where: {
            id: ticket.id,
            organisationId: tenant.organisationId,
            status: { in: [TicketStatus.NEW, TicketStatus.TRIAGED] },
          },
          data: {
            teamId: dto.teamId,
            assignedTechnicianId: selected.userId,
            status: TicketStatus.ASSIGNED,
          },
        });

        if (res.count === 0) {
          throw new Error('ERR_ILLEGAL_STATE_TRANSITION: Ticket was already assigned concurrently.');
        }

        await tx.ticketEvent.create({
          data: {
            organisationId: tenant.organisationId,
            ticketId: ticket.id,
            actorId: user.userId,
            eventType: TicketEventType.ASSIGNMENT,
            fromStatus: ticket.status,
            toStatus: TicketStatus.ASSIGNED,
            metadata: {
              teamId: dto.teamId,
              strategy: selected.strategy,
              assignedTechnicianId: selected.userId,
              assignedTechnicianName: selected.name,
              autoAssigned: true,
            },
          },
        });
      },
      { maxWait: 15000, timeout: 30000 }
    );

    const saved = await prisma.ticket.findUniqueOrThrow({
      where: { id: ticket.id },
      include: { property: true, unit: true, assignedTechnician: true, team: true },
    });

    await SlaService.syncSlaOnTicketChange(tenant.organisationId, saved.id, user.userId, {
      previousStatus: ticket.status,
      newStatus: TicketStatus.ASSIGNED,
      firstResponded: true,
    });

    emitTicketEvent(tenant.organisationId, saved.id, 'ticket:updated', {
      ticketId: saved.id,
      status: saved.status,
      priority: saved.priority,
      assignedTechnicianId: saved.assignedTechnicianId,
      teamId: saved.teamId,
    });

    return saved;
  }
}
