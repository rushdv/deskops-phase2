import { z } from 'zod';
import { Prisma, TicketEventType, TicketPriority } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { TenantContext } from '../types/auth.js';

type PrismaTx = Prisma.TransactionClient | typeof prisma;

export const ConditionClauseSchema = z.object({
  field: z.enum(['category', 'priority', 'propertyId', 'propertyCode', 'title', 'description']),
  operator: z.enum(['EQUALS', 'NOT_EQUALS', 'IN', 'CONTAINS']),
  value: z.union([z.string().min(1), z.array(z.string().min(1)).min(1)]),
});

export const RoutingConditionsSchema = z.object({
  match: z.enum(['ALL', 'ANY']).default('ALL'),
  clauses: z.array(ConditionClauseSchema).min(1),
});

export const RoutingActionsSchema = z.object({
  assignTeamId: z.string().uuid().optional(),
  assignTeamSlug: z.string().min(1).max(100).optional(),
  assignmentStrategy: z.enum(['ROUND_ROBIN', 'LEAST_LOADED']).optional(),
  setPriority: z.nativeEnum(TicketPriority).optional(),
  autoAssign: z.boolean().default(false),
  stopProcessing: z.boolean().default(true),
});

export type ConditionClause = z.infer<typeof ConditionClauseSchema>;
export type RoutingConditions = z.infer<typeof RoutingConditionsSchema>;
export type RoutingActions = z.infer<typeof RoutingActionsSchema>;

export interface RoutingCandidate {
  propertyId: string;
  propertyCode: string;
  category: string;
  priority: TicketPriority;
  title: string;
  description: string;
}

export interface ClauseEvaluationResult {
  field: ConditionClause['field'];
  operator: ConditionClause['operator'];
  expected: ConditionClause['value'];
  actual: string;
  matched: boolean;
}

export interface RuleEvaluationResult {
  matched: boolean;
  clauseResults: ClauseEvaluationResult[];
}

export interface CreateRoutingRuleDTO {
  name: string;
  description?: string | null;
  priority?: number;
  isActive?: boolean;
  conditionsJson: RoutingConditions;
  actionsJson: RoutingActions;
}

export interface UpdateRoutingRuleDTO {
  name?: string;
  description?: string | null;
  priority?: number;
  isActive?: boolean;
  conditionsJson?: RoutingConditions;
  actionsJson?: RoutingActions;
}

const PRIORITY_RANK: Record<TicketPriority, number> = {
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  URGENT: 4,
};

const evaluateClause = (clause: ConditionClause, candidate: RoutingCandidate): ClauseEvaluationResult => {
  const rawActual = candidate[clause.field] ?? '';
  const actual = String(rawActual);
  const actualLower = actual.trim().toLowerCase();

  let matched = false;
  if (clause.operator === 'EQUALS') {
    const target = Array.isArray(clause.value) ? clause.value[0] : clause.value;
    matched = actualLower === String(target).trim().toLowerCase();
  } else if (clause.operator === 'NOT_EQUALS') {
    const target = Array.isArray(clause.value) ? clause.value[0] : clause.value;
    matched = actualLower !== String(target).trim().toLowerCase();
  } else if (clause.operator === 'IN') {
    const targets = Array.isArray(clause.value) ? clause.value : [clause.value];
    matched = targets.some((t) => actualLower === String(t).trim().toLowerCase());
  } else if (clause.operator === 'CONTAINS') {
    const targets = Array.isArray(clause.value) ? clause.value : [clause.value];
    matched = targets.some((t) => actualLower.includes(String(t).trim().toLowerCase()));
  }

  return {
    field: clause.field,
    operator: clause.operator,
    expected: clause.value,
    actual,
    matched,
  };
};

/**
 * Pure deterministic evaluator for an ordered JSON RoutingRule (FR-2.04, FR-2.05).
 */
export const evaluateRoutingRule = (
  conditionsJson: unknown,
  candidate: RoutingCandidate
): RuleEvaluationResult => {
  const parsed = RoutingConditionsSchema.safeParse(conditionsJson);
  if (!parsed.success) {
    return { matched: false, clauseResults: [] };
  }

  const { match, clauses } = parsed.data;
  const clauseResults = clauses.map((c) => evaluateClause(c, candidate));
  const matched =
    match === 'ANY'
      ? clauseResults.some((r) => r.matched)
      : clauseResults.every((r) => r.matched);

  return { matched, clauseResults };
};

export interface AppliedRoutingOutcome {
  matchedRuleId: string;
  matchedRuleName: string;
  teamId: string | null;
  teamSlug: string | null;
  assignmentStrategy: 'ROUND_ROBIN' | 'LEAST_LOADED' | null;
  autoAssign: boolean;
  finalPriority: TicketPriority;
}

/**
 * Tenant-scoped declarative JSON Routing Rules service (FR-2.04, FR-2.05).
 */
export class RoutingService {
  static async listRules(tenant: TenantContext) {
    return prisma.routingRule.findMany({
      where: { organisationId: tenant.organisationId },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });
  }

  static async getRuleById(tenant: TenantContext, ruleId: string) {
    return prisma.routingRule.findFirst({
      where: { id: ruleId, organisationId: tenant.organisationId },
    });
  }

  static async createRule(tenant: TenantContext, dto: CreateRoutingRuleDTO) {
    if (dto.actionsJson.assignTeamId) {
      const team = await prisma.technicianTeam.findFirst({
        where: { id: dto.actionsJson.assignTeamId, organisationId: tenant.organisationId },
        select: { id: true },
      });
      if (!team) {
        throw new Error('NOT_FOUND: Target technician team not found in your organisation.');
      }
    }

    return prisma.routingRule.create({
      data: {
        organisationId: tenant.organisationId,
        name: dto.name,
        description: dto.description ?? null,
        priority: dto.priority ?? 100,
        isActive: dto.isActive ?? true,
        conditionsJson: dto.conditionsJson as unknown as Prisma.InputJsonValue,
        actionsJson: dto.actionsJson as unknown as Prisma.InputJsonValue,
      },
    });
  }

  static async updateRule(tenant: TenantContext, ruleId: string, dto: UpdateRoutingRuleDTO) {
    const existing = await prisma.routingRule.findFirst({
      where: { id: ruleId, organisationId: tenant.organisationId },
    });
    if (!existing) {
      return null;
    }

    if (dto.actionsJson?.assignTeamId) {
      const team = await prisma.technicianTeam.findFirst({
        where: { id: dto.actionsJson.assignTeamId, organisationId: tenant.organisationId },
        select: { id: true },
      });
      if (!team) {
        throw new Error('NOT_FOUND: Target technician team not found in your organisation.');
      }
    }

    return prisma.routingRule.update({
      where: { id: existing.id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name } : {}),
        ...(dto.description !== undefined ? { description: dto.description } : {}),
        ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        ...(dto.conditionsJson !== undefined
          ? { conditionsJson: dto.conditionsJson as unknown as Prisma.InputJsonValue }
          : {}),
        ...(dto.actionsJson !== undefined
          ? { actionsJson: dto.actionsJson as unknown as Prisma.InputJsonValue }
          : {}),
      },
    });
  }

  static async deleteRule(tenant: TenantContext, ruleId: string) {
    const deleted = await prisma.routingRule.deleteMany({
      where: { id: ruleId, organisationId: tenant.organisationId },
    });
    return deleted.count > 0;
  }

  private static async resolveTargetTeam(
    tx: PrismaTx,
    organisationId: string,
    actions: RoutingActions
  ) {
    if (actions.assignTeamId) {
      return tx.technicianTeam.findFirst({
        where: { id: actions.assignTeamId, organisationId, isActive: true },
        select: { id: true, name: true, slug: true, assignmentStrategy: true },
      });
    }
    if (actions.assignTeamSlug) {
      return tx.technicianTeam.findFirst({
        where: { slug: actions.assignTeamSlug, organisationId, isActive: true },
        select: { id: true, name: true, slug: true, assignmentStrategy: true },
      });
    }
    return null;
  }

  /**
   * Read-only dry-run tester returning rule-by-rule trace and simulated actions (FR-2.05).
   * Guaranteed zero DB mutations.
   */
  static async dryRun(
    tenant: TenantContext,
    input: {
      propertyId?: string;
      propertyCode?: string;
      category: string;
      priority: TicketPriority;
      title: string;
      description: string;
    }
  ) {
    let propertyCode = input.propertyCode ?? '';
    let propertyId = input.propertyId ?? '';

    if (propertyId) {
      const property = await prisma.property.findFirst({
        where: { id: propertyId, organisationId: tenant.organisationId },
        select: { id: true, code: true },
      });
      if (!property) {
        throw new Error('NOT_FOUND: Property not found in your organisation.');
      }
      propertyId = property.id;
      propertyCode = property.code;
    } else if (propertyCode) {
      const property = await prisma.property.findFirst({
        where: { code: propertyCode, organisationId: tenant.organisationId },
        select: { id: true, code: true },
      });
      if (property) {
        propertyId = property.id;
        propertyCode = property.code;
      }
    }

    const candidate: RoutingCandidate = {
      propertyId,
      propertyCode,
      category: input.category,
      priority: input.priority,
      title: input.title,
      description: input.description,
    };

    const rules = await prisma.routingRule.findMany({
      where: { organisationId: tenant.organisationId, isActive: true },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });

    const evaluatedRules: Array<{
      ruleId: string;
      name: string;
      priority: number;
      matched: boolean;
      clauseResults: ClauseEvaluationResult[];
    }> = [];

    let matchedRule: (typeof rules)[number] | null = null;
    let matchedActions: RoutingActions | null = null;

    for (const rule of rules) {
      const evaluation = evaluateRoutingRule(rule.conditionsJson, candidate);
      evaluatedRules.push({
        ruleId: rule.id,
        name: rule.name,
        priority: rule.priority,
        matched: evaluation.matched,
        clauseResults: evaluation.clauseResults,
      });

      if (evaluation.matched && !matchedRule) {
        const parsedActions = RoutingActionsSchema.safeParse(rule.actionsJson);
        if (parsedActions.success) {
          matchedRule = rule;
          matchedActions = parsedActions.data;
          if (parsedActions.data.stopProcessing) {
            break;
          }
        }
      }
    }

    const targetTeam = matchedActions
      ? await this.resolveTargetTeam(prisma, tenant.organisationId, matchedActions)
      : null;

    const finalPriority =
      matchedActions?.setPriority &&
      PRIORITY_RANK[matchedActions.setPriority] >= PRIORITY_RANK[candidate.priority]
        ? matchedActions.setPriority
        : candidate.priority;

    return {
      candidate,
      matchedRule: matchedRule
        ? { id: matchedRule.id, name: matchedRule.name, priority: matchedRule.priority }
        : null,
      evaluatedRules,
      simulatedActions: matchedRule
        ? {
            teamId: targetTeam?.id ?? null,
            teamName: targetTeam?.name ?? null,
            teamSlug: targetTeam?.slug ?? null,
            assignmentStrategy:
              matchedActions?.assignmentStrategy ?? targetTeam?.assignmentStrategy ?? null,
            autoAssign: matchedActions?.autoAssign ?? false,
            finalPriority,
          }
        : null,
    };
  }

  /**
   * Applies ordered active JSON RoutingRules inside the ticket creation transaction.
   * Never downgrades priority already elevated by safety rules (e.g., FR-1.08 HAZARD).
   */
  static async applyRoutingOnCreate(
    tx: PrismaTx,
    organisationId: string,
    ticket: {
      id: string;
      propertyId: string;
      category: string;
      priority: TicketPriority;
      title: string;
      description: string;
    },
    propertyCode: string,
    actorId: string
  ): Promise<AppliedRoutingOutcome | null> {
    const rules = await tx.routingRule.findMany({
      where: { organisationId, isActive: true },
      orderBy: [{ priority: 'asc' }, { createdAt: 'asc' }],
    });

    if (rules.length === 0) {
      return null;
    }

    const candidate: RoutingCandidate = {
      propertyId: ticket.propertyId,
      propertyCode,
      category: ticket.category,
      priority: ticket.priority,
      title: ticket.title,
      description: ticket.description,
    };

    for (const rule of rules) {
      const evaluation = evaluateRoutingRule(rule.conditionsJson, candidate);
      if (!evaluation.matched) continue;

      const parsedActions = RoutingActionsSchema.safeParse(rule.actionsJson);
      if (!parsedActions.success) continue;

      const actions = parsedActions.data;
      const targetTeam = await this.resolveTargetTeam(tx, organisationId, actions);
      const finalPriority =
        actions.setPriority && PRIORITY_RANK[actions.setPriority] > PRIORITY_RANK[ticket.priority]
          ? actions.setPriority
          : ticket.priority;

      await tx.ticket.updateMany({
        where: { id: ticket.id, organisationId },
        data: {
          matchedRuleId: rule.id,
          teamId: targetTeam?.id ?? null,
          priority: finalPriority,
        },
      });

      await tx.ticketEvent.create({
        data: {
          organisationId,
          ticketId: ticket.id,
          actorId,
          eventType: TicketEventType.TICKET_ROUTED,
          metadata: {
            ruleId: rule.id,
            ruleName: rule.name,
            rulePriority: rule.priority,
            teamId: targetTeam?.id ?? null,
            teamSlug: targetTeam?.slug ?? null,
            previousPriority: ticket.priority,
            finalPriority,
            autoAssign: actions.autoAssign,
          },
        },
      });

      return {
        matchedRuleId: rule.id,
        matchedRuleName: rule.name,
        teamId: targetTeam?.id ?? null,
        teamSlug: targetTeam?.slug ?? null,
        assignmentStrategy: actions.assignmentStrategy ?? targetTeam?.assignmentStrategy ?? null,
        autoAssign: actions.autoAssign,
        finalPriority,
      };
    }

    return null;
  }
}
