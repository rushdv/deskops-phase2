import 'dotenv/config';
import { Job, Worker } from 'bullmq';
import { RoleName, SlaBreachStatus, TicketEventType, TicketPriority, TicketStatus } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { getRedisClient } from '../lib/redis.js';
import { emitTicketEvent } from '../lib/socket.js';
import { clock } from '../lib/clock.js';
import { BULLMQ_PREFIX, SlaJobPayload, SlaMetricType, enqueueSlaRecoverySweep } from '../lib/queues.js';
import { registerClockAdvanceSweepHook } from '../controllers/clock.controller.js';

export interface SlaJobResult {
  skipped: boolean;
  reason?: string;
  action?: 'WARNING_RAISED' | 'BREACHED_AND_ESCALATED';
  newPriority?: TicketPriority;
}

const PRIORITY_ESCALATION_MAP: Record<TicketPriority, TicketPriority> = {
  LOW: TicketPriority.MEDIUM,
  MEDIUM: TicketPriority.HIGH,
  HIGH: TicketPriority.URGENT,
  URGENT: TicketPriority.URGENT,
};

const INACTIVE_TICKET_STATUSES = new Set<TicketStatus>([
  TicketStatus.ON_HOLD,
  TicketStatus.RESOLVED,
  TicketStatus.CLOSED,
]);

/**
 * Executes a 75% SLA warning check after re-verifying live DB Ticket & TicketSla state (FR-2.03).
 */
export const executeSlaWarningCheck = async (
  payload: SlaJobPayload
): Promise<SlaJobResult> => {
  const { organisationId, ticketId, ticketSlaId, metric, slaVersion } = payload;

  const outcome = await prisma.$transaction(async (tx) => {
    const sla = await tx.ticketSla.findFirst({
      where: { id: ticketSlaId, ticketId, organisationId },
      include: { ticket: true },
    });

    if (!sla) {
      return { skipped: true, reason: 'SLA_NOT_FOUND' } as SlaJobResult;
    }

    if (sla.version !== slaVersion) {
      return { skipped: true, reason: 'STALE_SLA_VERSION' } as SlaJobResult;
    }

    if (INACTIVE_TICKET_STATUSES.has(sla.ticket.status)) {
      return { skipped: true, reason: `TICKET_${sla.ticket.status}` } as SlaJobResult;
    }

    const isFirstResponse = metric === 'FIRST_RESPONSE';
    if (isFirstResponse) {
      if (sla.firstRespondedAt || sla.firstResponseStatus !== SlaBreachStatus.ON_TRACK) {
        return { skipped: true, reason: 'METRIC_NO_LONGER_ON_TRACK' } as SlaJobResult;
      }
      await tx.ticketSla.update({
        where: { id: sla.id },
        data: { firstResponseStatus: SlaBreachStatus.WARNING },
      });
    } else {
      if (sla.resolvedAt || sla.resolutionStatus !== SlaBreachStatus.ON_TRACK) {
        return { skipped: true, reason: 'METRIC_NO_LONGER_ON_TRACK' } as SlaJobResult;
      }
      await tx.ticketSla.update({
        where: { id: sla.id },
        data: { resolutionStatus: SlaBreachStatus.WARNING },
      });
    }

    await tx.ticketEvent.create({
      data: {
        organisationId,
        ticketId,
        actorId: sla.ticket.createdById,
        eventType: TicketEventType.SLA_WARNING,
        metadata: {
          metric,
          slaVersion,
          triggeredAt: clock.now().toISOString(),
        },
      },
    });

    return { skipped: false, action: 'WARNING_RAISED' } as SlaJobResult;
  });

  if (!outcome.skipped) {
    emitTicketEvent(
      organisationId,
      ticketId,
      'sla:warning',
      { ticketId, metric, triggeredAt: clock.now().toISOString() },
      true
    );
  }

  return outcome;
};

/**
 * Executes a 100% SLA breach & escalation check after re-verifying live DB state (FR-2.03, AC-2.2).
 */
export const executeSlaEscalationCheck = async (
  payload: SlaJobPayload
): Promise<SlaJobResult> => {
  const { organisationId, ticketId, ticketSlaId, metric, slaVersion } = payload;

  const outcome = await prisma.$transaction(async (tx) => {
    const sla = await tx.ticketSla.findFirst({
      where: { id: ticketSlaId, ticketId, organisationId },
      include: { ticket: true },
    });

    if (!sla) {
      return { skipped: true, reason: 'SLA_NOT_FOUND' } as SlaJobResult;
    }

    if (sla.version !== slaVersion) {
      return { skipped: true, reason: 'STALE_SLA_VERSION' } as SlaJobResult;
    }

    if (INACTIVE_TICKET_STATUSES.has(sla.ticket.status)) {
      return { skipped: true, reason: `TICKET_${sla.ticket.status}` } as SlaJobResult;
    }

    const isFirstResponse = metric === 'FIRST_RESPONSE';
    if (isFirstResponse) {
      if (
        sla.firstRespondedAt ||
        (sla.firstResponseStatus !== SlaBreachStatus.ON_TRACK &&
          sla.firstResponseStatus !== SlaBreachStatus.WARNING)
      ) {
        return { skipped: true, reason: 'METRIC_ALREADY_SETTLED' } as SlaJobResult;
      }
      await tx.ticketSla.update({
        where: { id: sla.id },
        data: { firstResponseStatus: SlaBreachStatus.BREACHED },
      });
    } else {
      if (
        sla.resolvedAt ||
        (sla.resolutionStatus !== SlaBreachStatus.ON_TRACK &&
          sla.resolutionStatus !== SlaBreachStatus.WARNING)
      ) {
        return { skipped: true, reason: 'METRIC_ALREADY_SETTLED' } as SlaJobResult;
      }
      await tx.ticketSla.update({
        where: { id: sla.id },
        data: { resolutionStatus: SlaBreachStatus.BREACHED },
      });
    }

    const currentPriority = sla.ticket.priority;
    const escalatedPriority = PRIORITY_ESCALATION_MAP[currentPriority];

    if (escalatedPriority !== currentPriority) {
      await tx.ticket.updateMany({
        where: { id: ticketId, organisationId },
        data: { priority: escalatedPriority },
      });
    }

    const nowIso = clock.now().toISOString();
    await tx.ticketEvent.create({
      data: {
        organisationId,
        ticketId,
        actorId: sla.ticket.createdById,
        eventType: TicketEventType.SLA_BREACHED,
        metadata: {
          metric,
          slaVersion,
          breachedAt: nowIso,
        },
      },
    });

    await tx.ticketEvent.create({
      data: {
        organisationId,
        ticketId,
        actorId: sla.ticket.createdById,
        eventType: TicketEventType.TICKET_ESCALATED,
        metadata: {
          metric,
          previousPriority: currentPriority,
          newPriority: escalatedPriority,
          escalatedAt: nowIso,
        },
      },
    });

    const admins = await tx.user.findMany({
      where: {
        organisationId,
        isActive: true,
        role: { name: RoleName.ORGANISATION_ADMIN },
      },
      select: { id: true },
    });

    if (admins.length > 0) {
      await tx.notification.createMany({
        data: admins.map((admin) => ({
          organisationId,
          recipientId: admin.id,
          ticketId,
          title: `SLA Breached (${metric}) — ${sla.ticket.ticketNumber}`,
          message: `Ticket "${sla.ticket.title}" breached its ${metric.toLowerCase()} SLA and was escalated to ${escalatedPriority}.`,
        })),
      });
    }

    return {
      skipped: false,
      action: 'BREACHED_AND_ESCALATED',
      newPriority: escalatedPriority,
    } as SlaJobResult;
  });

  if (!outcome.skipped) {
    emitTicketEvent(
      organisationId,
      ticketId,
      'sla:breached',
      {
        ticketId,
        metric,
        newPriority: outcome.newPriority,
        breachedAt: clock.now().toISOString(),
      },
      true
    );
  }

  return outcome;
};

export const processSlaWarningJob = async (job: Job<SlaJobPayload>): Promise<SlaJobResult> =>
  executeSlaWarningCheck(job.data);

export const processSlaEscalationJob = async (job: Job<SlaJobPayload>): Promise<SlaJobResult> =>
  executeSlaEscalationCheck(job.data);

/**
 * Idempotent sweep reconciling any due warnings/breaches missed while a worker was offline,
 * or triggered immediately when Fake Clock advances (AC-2.2).
 */
export const runSlaRecoverySweep = async (
  _reason: 'STARTUP' | 'INTERVAL' | 'FAKE_CLOCK' = 'STARTUP'
): Promise<{ warningsTriggered: number; breachesTriggered: number }> => {
  const now = clock.now();
  let warningsTriggered = 0;
  let breachesTriggered = 0;

  const candidateSlas = await prisma.ticketSla.findMany({
    where: {
      pausedAt: null,
      ticket: {
        status: {
          notIn: [TicketStatus.ON_HOLD, TicketStatus.RESOLVED, TicketStatus.CLOSED],
        },
      },
      OR: [
        {
          firstRespondedAt: null,
          firstResponseStatus: { in: [SlaBreachStatus.ON_TRACK, SlaBreachStatus.WARNING] },
          OR: [{ firstResponseWarningAt: { lte: now } }, { firstResponseDueAt: { lte: now } }],
        },
        {
          resolvedAt: null,
          resolutionStatus: { in: [SlaBreachStatus.ON_TRACK, SlaBreachStatus.WARNING] },
          OR: [{ resolutionWarningAt: { lte: now } }, { resolutionDueAt: { lte: now } }],
        },
      ],
    },
  });

  const processMetric = async (
    sla: (typeof candidateSlas)[number],
    metric: SlaMetricType,
    status: SlaBreachStatus,
    settledAt: Date | null,
    warningAt: Date | null,
    dueAt: Date
  ) => {
    if (settledAt) return;
    if (dueAt <= now && (status === SlaBreachStatus.ON_TRACK || status === SlaBreachStatus.WARNING)) {
      const res = await executeSlaEscalationCheck({
        organisationId: sla.organisationId,
        ticketId: sla.ticketId,
        ticketSlaId: sla.id,
        metric,
        slaVersion: sla.version,
      });
      if (!res.skipped) breachesTriggered += 1;
      return;
    }
    if (warningAt && warningAt <= now && status === SlaBreachStatus.ON_TRACK) {
      const res = await executeSlaWarningCheck({
        organisationId: sla.organisationId,
        ticketId: sla.ticketId,
        ticketSlaId: sla.id,
        metric,
        slaVersion: sla.version,
      });
      if (!res.skipped) warningsTriggered += 1;
    }
  };

  for (const sla of candidateSlas) {
    await processMetric(
      sla,
      'FIRST_RESPONSE',
      sla.firstResponseStatus,
      sla.firstRespondedAt,
      sla.firstResponseWarningAt,
      sla.firstResponseDueAt
    );
    await processMetric(
      sla,
      'RESOLUTION',
      sla.resolutionStatus,
      sla.resolvedAt,
      sla.resolutionWarningAt,
      sla.resolutionDueAt
    );
  }

  return { warningsTriggered, breachesTriggered };
};

registerClockAdvanceSweepHook(runSlaRecoverySweep);

export const startSlaWorkers = (): { close: () => Promise<void> } => {
  const connection = getRedisClient();

  const warningWorker = new Worker<SlaJobPayload>('slaWarningQueue', processSlaWarningJob, {
    connection,
    prefix: BULLMQ_PREFIX,
    concurrency: 5,
    lockDuration: 30000,
    stalledInterval: 15000,
  });

  const escalationWorker = new Worker<SlaJobPayload>('slaEscalationQueue', processSlaEscalationJob, {
    connection,
    prefix: BULLMQ_PREFIX,
    concurrency: 5,
    lockDuration: 30000,
    stalledInterval: 15000,
  });

  const sweepWorker = new Worker(
    'slaRecoverySweepQueue',
    async (job) => runSlaRecoverySweep((job.data?.reason as 'STARTUP' | 'INTERVAL' | 'FAKE_CLOCK') ?? 'INTERVAL'),
    { connection, prefix: BULLMQ_PREFIX, concurrency: 1 }
  );

  // Trigger startup recovery sweep + 60s safety-net sweep
  void enqueueSlaRecoverySweep('STARTUP');
  const intervalId = setInterval(() => {
    void enqueueSlaRecoverySweep('INTERVAL');
  }, 60_000);

  const close = async () => {
    clearInterval(intervalId);
    await Promise.all([warningWorker.close(), escalationWorker.close(), sweepWorker.close()]);
  };

  console.log('[SlaWorker] Listening on slaWarningQueue, slaEscalationQueue, slaRecoverySweepQueue');
  return { close };
};

if (process.argv[1]?.includes('sla.worker')) {
  const workers = startSlaWorkers();
  const shutdown = async (signal: string) => {
    console.log(`[SlaWorker] Received ${signal}, closing gracefully...`);
    await workers.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}
