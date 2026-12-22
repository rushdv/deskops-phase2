import { Prisma, SlaBreachStatus, TicketEventType, TicketPriority, TicketStatus } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { clock } from '../lib/clock.js';
import { slaJobScheduler } from '../lib/queues.js';
import {
  SlaCalendarContext,
  WeeklySchedule,
  addBusinessMinutes,
  computeSlaMilestones,
  countBusinessMinutesBetween,
} from './slaCalculator.js';

type PrismaTx = Prisma.TransactionClient | typeof prisma;

const DEFAULT_WEEKLY_SCHEDULE: WeeklySchedule = {
  sun: [],
  mon: [{ start: '09:00', end: '17:00' }],
  tue: [{ start: '09:00', end: '17:00' }],
  wed: [{ start: '09:00', end: '17:00' }],
  thu: [{ start: '09:00', end: '17:00' }],
  fri: [{ start: '09:00', end: '17:00' }],
  sat: [],
};

/**
 * Manages Ticket SLA attachment, ON_HOLD pause/resume, rescheduling on ticket updates,
 * and delayed BullMQ warning/escalation job orchestration (FR-2.01, FR-2.02, FR-2.03, FR-2.08).
 */
export class SlaService {
  /**
   * Resolves the most specific active SLA policy for a ticket within the tenant.
   */
  static async resolvePolicyForTicket(
    tx: PrismaTx,
    organisationId: string,
    propertyId: string,
    category: string,
    priority: TicketPriority
  ) {
    const policies = await tx.slaPolicy.findMany({
      where: {
        organisationId,
        priority,
        isActive: true,
      },
      include: {
        businessCalendar: {
          include: { holidays: true },
        },
      },
    });

    if (policies.length === 0) {
      return null;
    }

    const normalizedCat = category.trim().toLowerCase();

    const scored = policies
      .filter((p) => !p.propertyId || p.propertyId === propertyId)
      .filter((p) => !p.category || p.category.trim().toLowerCase() === normalizedCat)
      .map((p) => ({
        policy: p,
        score: (p.propertyId === propertyId ? 2 : 0) + (p.category ? 1 : 0),
      }))
      .sort((a, b) => b.score - a.score);

    return scored[0]?.policy ?? null;
  }

  /**
   * Loads the effective calendar + holidays + per-warehouse shutdown windows (FR-2.08).
   */
  static async loadPropertyCalendarContext(
    tx: PrismaTx,
    organisationId: string,
    propertyId: string,
    fallbackCalendar?: {
      timezone: string;
      weeklySchedule: Prisma.JsonValue;
      holidays: Array<{ holidayDate: Date; isRecurring: boolean }>;
    }
  ): Promise<SlaCalendarContext> {
    const [property, shutdownWindows] = await Promise.all([
      tx.property.findFirst({
        where: { id: propertyId, organisationId },
        include: {
          businessCalendar: {
            include: { holidays: true },
          },
        },
      }),
      tx.propertyShutdownWindow.findMany({
        where: {
          organisationId,
          propertyId,
          isActive: true,
        },
      }),
    ]);

    const calendar = property?.businessCalendar ?? fallbackCalendar;
    const weeklySchedule = (calendar?.weeklySchedule as WeeklySchedule | undefined) ?? DEFAULT_WEEKLY_SCHEDULE;

    return {
      timezone: calendar?.timezone || 'UTC',
      weeklySchedule,
      holidays: (calendar?.holidays ?? []).map((h) => ({
        holidayDate: h.holidayDate,
        isRecurring: h.isRecurring,
      })),
      shutdownWindows: shutdownWindows.map((w) => ({
        id: w.id,
        name: w.name,
        startTime: w.startTime,
        endTime: w.endTime,
        daysOfWeek: w.daysOfWeek,
        isActive: w.isActive,
      })),
    };
  }

  /**
   * Attaches a TicketSla record on ticket creation inside the caller's transaction.
   */
  static async attachSlaForTicket(
    tx: PrismaTx,
    organisationId: string,
    ticket: {
      id: string;
      propertyId: string;
      category: string;
      priority: TicketPriority;
    },
    actorId: string
  ) {
    const policy = await this.resolvePolicyForTicket(
      tx,
      organisationId,
      ticket.propertyId,
      ticket.category,
      ticket.priority
    );

    if (!policy) {
      return null;
    }

    const calendarCtx = await this.loadPropertyCalendarContext(
      tx,
      organisationId,
      ticket.propertyId,
      policy.businessCalendar
    );

    const startedAt = clock.now();
    const milestones = computeSlaMilestones({
      startedAt,
      firstResponseTargetMins: policy.firstResponseTargetMinutes,
      resolutionTargetMins: policy.resolutionTargetMinutes,
      warningThresholdPercent: policy.warningThresholdPercent,
      calendar: calendarCtx,
    });

    const ticketSla = await tx.ticketSla.create({
      data: {
        organisationId,
        ticketId: ticket.id,
        policyId: policy.id,
        version: 1,
        firstResponseTargetMins: policy.firstResponseTargetMinutes,
        resolutionTargetMins: policy.resolutionTargetMinutes,
        startedAt: milestones.startedAt,
        effectiveStartedAt: milestones.effectiveStartedAt,
        firstResponseWarningAt: milestones.firstResponseWarningAt,
        firstResponseDueAt: milestones.firstResponseDueAt,
        firstResponseStatus: SlaBreachStatus.ON_TRACK,
        resolutionWarningAt: milestones.resolutionWarningAt,
        resolutionDueAt: milestones.resolutionDueAt,
        resolutionStatus: SlaBreachStatus.ON_TRACK,
      },
    });

    await tx.ticketEvent.create({
      data: {
        organisationId,
        ticketId: ticket.id,
        actorId,
        eventType: TicketEventType.SLA_ATTACHED,
        metadata: {
          policyId: policy.id,
          policyName: policy.name,
          effectiveStartedAt: milestones.effectiveStartedAt.toISOString(),
          firstResponseDueAt: milestones.firstResponseDueAt.toISOString(),
          resolutionDueAt: milestones.resolutionDueAt.toISOString(),
        },
      },
    });

    return ticketSla;
  }

  /**
   * Cancels prior delayed jobs and schedules updated 75% warning + 100% escalation BullMQ jobs.
   */
  static async scheduleTicketSlaJobs(ticketSla: {
    id: string;
    organisationId: string;
    ticketId: string;
    version: number;
    firstResponseStatus: SlaBreachStatus;
    firstResponseWarningAt: Date | null;
    firstResponseDueAt: Date;
    firstRespondedAt: Date | null;
    resolutionStatus: SlaBreachStatus;
    resolutionWarningAt: Date | null;
    resolutionDueAt: Date;
    resolvedAt: Date | null;
    firstResponseWarnJobId: string | null;
    firstResponseBreachJobId: string | null;
    resolutionWarnJobId: string | null;
    resolutionBreachJobId: string | null;
  }): Promise<void> {
    await Promise.all([
      slaJobScheduler.cancel('slaWarningQueue', ticketSla.firstResponseWarnJobId),
      slaJobScheduler.cancel('slaEscalationQueue', ticketSla.firstResponseBreachJobId),
      slaJobScheduler.cancel('slaWarningQueue', ticketSla.resolutionWarnJobId),
      slaJobScheduler.cancel('slaEscalationQueue', ticketSla.resolutionBreachJobId),
    ]);

    const nowMs = clock.now().getTime();
    let firstResponseWarnJobId: string | null = null;
    let firstResponseBreachJobId: string | null = null;
    let resolutionWarnJobId: string | null = null;
    let resolutionBreachJobId: string | null = null;

    if (
      !ticketSla.firstRespondedAt &&
      (ticketSla.firstResponseStatus === SlaBreachStatus.ON_TRACK ||
        ticketSla.firstResponseStatus === SlaBreachStatus.WARNING)
    ) {
      if (ticketSla.firstResponseStatus === SlaBreachStatus.ON_TRACK && ticketSla.firstResponseWarningAt) {
        firstResponseWarnJobId = await slaJobScheduler.scheduleWarning(
          {
            organisationId: ticketSla.organisationId,
            ticketId: ticketSla.ticketId,
            ticketSlaId: ticketSla.id,
            metric: 'FIRST_RESPONSE',
            slaVersion: ticketSla.version,
          },
          ticketSla.firstResponseWarningAt.getTime() - nowMs
        );
      }
      firstResponseBreachJobId = await slaJobScheduler.scheduleEscalation(
        {
          organisationId: ticketSla.organisationId,
          ticketId: ticketSla.ticketId,
          ticketSlaId: ticketSla.id,
          metric: 'FIRST_RESPONSE',
          slaVersion: ticketSla.version,
        },
        ticketSla.firstResponseDueAt.getTime() - nowMs
      );
    }

    if (
      !ticketSla.resolvedAt &&
      (ticketSla.resolutionStatus === SlaBreachStatus.ON_TRACK ||
        ticketSla.resolutionStatus === SlaBreachStatus.WARNING)
    ) {
      if (ticketSla.resolutionStatus === SlaBreachStatus.ON_TRACK && ticketSla.resolutionWarningAt) {
        resolutionWarnJobId = await slaJobScheduler.scheduleWarning(
          {
            organisationId: ticketSla.organisationId,
            ticketId: ticketSla.ticketId,
            ticketSlaId: ticketSla.id,
            metric: 'RESOLUTION',
            slaVersion: ticketSla.version,
          },
          ticketSla.resolutionWarningAt.getTime() - nowMs
        );
      }
      resolutionBreachJobId = await slaJobScheduler.scheduleEscalation(
        {
          organisationId: ticketSla.organisationId,
          ticketId: ticketSla.ticketId,
          ticketSlaId: ticketSla.id,
          metric: 'RESOLUTION',
          slaVersion: ticketSla.version,
        },
        ticketSla.resolutionDueAt.getTime() - nowMs
      );
    }

    await prisma.ticketSla.updateMany({
      where: {
        id: ticketSla.id,
        organisationId: ticketSla.organisationId,
        version: ticketSla.version,
      },
      data: {
        firstResponseWarnJobId,
        firstResponseBreachJobId,
        resolutionWarnJobId,
        resolutionBreachJobId,
      },
    });
  }

  /**
   * Synchronizes TicketSla state (ON_HOLD pause/resume, first response, completion,
   * or priority change) and reschedules delayed BullMQ jobs (FR-2.02, FR-2.03).
   */
  static async syncSlaOnTicketChange(
    organisationId: string,
    ticketId: string,
    actorId: string,
    change: {
      previousStatus?: TicketStatus;
      newStatus?: TicketStatus;
      priorityChanged?: boolean;
      firstResponded?: boolean;
    }
  ) {
    const now = clock.now();

    const updatedSla = await prisma.$transaction(async (tx) => {
      const existing = await tx.ticketSla.findFirst({
        where: { ticketId, organisationId },
        include: {
          ticket: true,
          policy: {
            include: {
              businessCalendar: { include: { holidays: true } },
            },
          },
        },
      });

      if (!existing) {
        return null;
      }

      const calendarCtx = await this.loadPropertyCalendarContext(
        tx,
        organisationId,
        existing.ticket.propertyId,
        existing.policy.businessCalendar
      );

      let firstResponseStatus = existing.firstResponseStatus;
      let resolutionStatus = existing.resolutionStatus;
      let firstRespondedAt = existing.firstRespondedAt;
      let resolvedAt = existing.resolvedAt;
      let pausedAt = existing.pausedAt;
      let totalPausedBusinessMins = existing.totalPausedBusinessMins;
      let firstResponseWarningAt = existing.firstResponseWarningAt;
      let firstResponseDueAt = existing.firstResponseDueAt;
      let resolutionWarningAt = existing.resolutionWarningAt;
      let resolutionDueAt = existing.resolutionDueAt;
      let policyId = existing.policyId;
      let firstResponseTargetMins = existing.firstResponseTargetMins;
      let resolutionTargetMins = existing.resolutionTargetMins;

      // 1. Mark first response if staff interacted
      if (change.firstResponded && !firstRespondedAt) {
        firstRespondedAt = now;
        if (firstResponseStatus !== SlaBreachStatus.BREACHED) {
          firstResponseStatus = SlaBreachStatus.MET;
        }
        await tx.ticket.updateMany({
          where: { id: ticketId, organisationId, firstRespondedAt: null },
          data: { firstRespondedAt: now },
        });
      }

      // 2. Entering ON_HOLD -> pause active SLA clocks
      if (change.newStatus === TicketStatus.ON_HOLD && !pausedAt) {
        pausedAt = now;
        if (
          !firstRespondedAt &&
          (firstResponseStatus === SlaBreachStatus.ON_TRACK || firstResponseStatus === SlaBreachStatus.WARNING)
        ) {
          firstResponseStatus = SlaBreachStatus.PAUSED;
        }
        if (
          !resolvedAt &&
          (resolutionStatus === SlaBreachStatus.ON_TRACK || resolutionStatus === SlaBreachStatus.WARNING)
        ) {
          resolutionStatus = SlaBreachStatus.PAUSED;
        }

        await tx.ticketEvent.create({
          data: {
            organisationId,
            ticketId,
            actorId,
            eventType: TicketEventType.SLA_PAUSED,
            metadata: { pausedAt: now.toISOString() },
          },
        });
      }

      // 3. Leaving ON_HOLD -> resume and shift deadlines forward by paused business minutes
      if (
        change.previousStatus === TicketStatus.ON_HOLD &&
        change.newStatus &&
        change.newStatus !== TicketStatus.ON_HOLD &&
        pausedAt
      ) {
        const pausedDeltaMins = countBusinessMinutesBetween(pausedAt, now, calendarCtx);
        totalPausedBusinessMins += pausedDeltaMins;

        if (!firstRespondedAt && firstResponseStatus === SlaBreachStatus.PAUSED) {
          firstResponseDueAt = addBusinessMinutes(firstResponseDueAt, pausedDeltaMins, calendarCtx);
          if (firstResponseWarningAt) {
            firstResponseWarningAt = addBusinessMinutes(firstResponseWarningAt, pausedDeltaMins, calendarCtx);
          }
          firstResponseStatus =
            firstResponseWarningAt && now >= firstResponseWarningAt
              ? SlaBreachStatus.WARNING
              : SlaBreachStatus.ON_TRACK;
        }

        if (!resolvedAt && resolutionStatus === SlaBreachStatus.PAUSED) {
          resolutionDueAt = addBusinessMinutes(resolutionDueAt, pausedDeltaMins, calendarCtx);
          if (resolutionWarningAt) {
            resolutionWarningAt = addBusinessMinutes(resolutionWarningAt, pausedDeltaMins, calendarCtx);
          }
          resolutionStatus =
            resolutionWarningAt && now >= resolutionWarningAt
              ? SlaBreachStatus.WARNING
              : SlaBreachStatus.ON_TRACK;
        }

        pausedAt = null;

        await tx.ticketEvent.create({
          data: {
            organisationId,
            ticketId,
            actorId,
            eventType: TicketEventType.SLA_RESUMED,
            metadata: {
              resumedAt: now.toISOString(),
              pausedDeltaMins,
              newResolutionDueAt: resolutionDueAt.toISOString(),
            },
          },
        });
      }

      // 4. Priority changed while active -> recalculate from effectiveStartedAt + paused offset
      if (change.priorityChanged && !resolvedAt && change.newStatus !== TicketStatus.ON_HOLD) {
        const nextPolicy = await this.resolvePolicyForTicket(
          tx,
          organisationId,
          existing.ticket.propertyId,
          existing.ticket.category,
          existing.ticket.priority
        );
        if (nextPolicy) {
          policyId = nextPolicy.id;
          firstResponseTargetMins = nextPolicy.firstResponseTargetMinutes;
          resolutionTargetMins = nextPolicy.resolutionTargetMinutes;
          const recalc = computeSlaMilestones({
            startedAt: existing.effectiveStartedAt,
            firstResponseTargetMins: firstResponseTargetMins + totalPausedBusinessMins,
            resolutionTargetMins: resolutionTargetMins + totalPausedBusinessMins,
            warningThresholdPercent: nextPolicy.warningThresholdPercent,
            calendar: calendarCtx,
          });
          if (!firstRespondedAt && firstResponseStatus !== SlaBreachStatus.BREACHED) {
            firstResponseWarningAt = recalc.firstResponseWarningAt;
            firstResponseDueAt = recalc.firstResponseDueAt;
          }
          if (resolutionStatus !== SlaBreachStatus.BREACHED) {
            resolutionWarningAt = recalc.resolutionWarningAt;
            resolutionDueAt = recalc.resolutionDueAt;
          }
        }
      }

      // 5. Terminal completion (RESOLVED or CLOSED) -> stop active timers
      if (change.newStatus === TicketStatus.RESOLVED || change.newStatus === TicketStatus.CLOSED) {
        pausedAt = null;
        if (!firstRespondedAt) {
          firstRespondedAt = now;
          if (firstResponseStatus !== SlaBreachStatus.BREACHED) {
            firstResponseStatus = SlaBreachStatus.MET;
          }
        }
        if (!resolvedAt) {
          resolvedAt = now;
          if (resolutionStatus !== SlaBreachStatus.BREACHED) {
            resolutionStatus = SlaBreachStatus.MET;
          }
        }
      }

      return tx.ticketSla.update({
        where: { id: existing.id },
        data: {
          policyId,
          version: { increment: 1 },
          firstResponseTargetMins,
          resolutionTargetMins,
          firstResponseWarningAt,
          firstResponseDueAt,
          firstRespondedAt,
          firstResponseStatus,
          resolutionWarningAt,
          resolutionDueAt,
          resolvedAt,
          resolutionStatus,
          pausedAt,
          totalPausedBusinessMins,
        },
      });
    });

    if (updatedSla) {
      await this.scheduleTicketSlaJobs(updatedSla);
    }

    return updatedSla;
  }
}
