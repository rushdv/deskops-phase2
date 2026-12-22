import { Queue, JobsOptions } from 'bullmq';
import { getRedisClient } from './redis.js';

// Default job options with exponential backoff and DLQ preservation (NFR-06)
export const DEFAULT_JOB_OPTIONS: JobsOptions = {
  attempts: 3,
  backoff: {
    type: 'exponential',
    delay: 1000,
  },
  removeOnComplete: {
    count: 100, // Retain last 100 completed jobs for audit
  },
  removeOnFail: {
    // Preserve failed jobs in Dead-Letter Queue (DLQ) for inspection
    count: 1000,
  },
};

export const SLA_JOB_OPTIONS: JobsOptions = {
  attempts: 5,
  backoff: {
    type: 'exponential',
    delay: 2000,
  },
  removeOnComplete: {
    count: 200,
  },
  removeOnFail: {
    count: 1000,
  },
};

export type SlaMetricType = 'FIRST_RESPONSE' | 'RESOLUTION';

export interface SlaJobPayload {
  organisationId: string;
  ticketId: string;
  ticketSlaId: string;
  metric: SlaMetricType;
  slaVersion: number;
}

// Default Redis key prefix isolating Phase 2 BullMQ queues from Phase 1 (`bull:*`) on shared free-tier Redis
export const BULLMQ_PREFIX = process.env.BULLMQ_PREFIX || 'deskops-p2';

// 1. Thumbnail generation queue (FR-1.04)
export const thumbnailQueue = new Queue('thumbnailQueue', {
  connection: getRedisClient(),
  prefix: BULLMQ_PREFIX,
  defaultJobOptions: DEFAULT_JOB_OPTIONS,
});

// 2. Email notification & inbound parsing queue (FR-1.05)
export const emailQueue = new Queue('emailQueue', {
  connection: getRedisClient(),
  prefix: BULLMQ_PREFIX,
  defaultJobOptions: DEFAULT_JOB_OPTIONS,
});

// 3. Delayed 75% SLA warning queue (FR-2.03)
export const slaWarningQueue = new Queue('slaWarningQueue', {
  connection: getRedisClient(),
  prefix: BULLMQ_PREFIX,
  defaultJobOptions: SLA_JOB_OPTIONS,
});

// 4. Delayed 100% SLA breach & escalation queue (FR-2.03)
export const slaEscalationQueue = new Queue('slaEscalationQueue', {
  connection: getRedisClient(),
  prefix: BULLMQ_PREFIX,
  defaultJobOptions: SLA_JOB_OPTIONS,
});

// 5. SLA recovery sweep queue for crash/restart resilience (AC-2.2)
export const slaRecoverySweepQueue = new Queue('slaRecoverySweepQueue', {
  connection: getRedisClient(),
  prefix: BULLMQ_PREFIX,
  defaultJobOptions: SLA_JOB_OPTIONS,
});

const attachQueueErrorHandler = (queue: Queue, queueLabel: string): void => {
  queue.on('error', (err) => {
    if (process.env.NODE_ENV !== 'test') {
      console.warn(`[Queue:${queueLabel}] Connection warning:`, err.message);
    }
  });
};

attachQueueErrorHandler(thumbnailQueue, 'thumbnailQueue');
attachQueueErrorHandler(emailQueue, 'emailQueue');
attachQueueErrorHandler(slaWarningQueue, 'slaWarningQueue');
attachQueueErrorHandler(slaEscalationQueue, 'slaEscalationQueue');
attachQueueErrorHandler(slaRecoverySweepQueue, 'slaRecoverySweepQueue');

const isTestRedisUnavailable = (): boolean =>
  process.env.NODE_ENV === 'test' && getRedisClient().status !== 'ready';

/**
 * Safely enqueue a thumbnail generation job
 */
export const enqueueThumbnailJob = async (data: {
  attachmentId: string;
  storageKey: string;
  mimeType: string;
  ticketId: string;
  organisationId: string;
}): Promise<string | null> => {
  if (isTestRedisUnavailable()) {
    return null;
  }

  try {
    const job = await thumbnailQueue.add('generate-thumbnail', data);
    return job.id || null;
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[Queue] Failed to enqueue thumbnail job (broker offline?):', (err as Error).message);
    }
    return null;
  }
};

/**
 * Safely enqueue an email dispatch job
 */
export const enqueueEmailJob = async (data: {
  organisationId: string;
  to: string;
  subject: string;
  template: string;
  context: Record<string, unknown>;
}): Promise<string | null> => {
  if (isTestRedisUnavailable()) {
    return null;
  }

  try {
    const job = await emailQueue.add('send-email', data);
    return job.id || null;
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[Queue] Failed to enqueue email job (broker offline?):', (err as Error).message);
    }
    return null;
  }
};

/**
 * Schedule a delayed 75% SLA warning job with deterministic versioned jobId.
 */
export const scheduleSlaWarningJob = async (
  data: SlaJobPayload,
  delayMs: number
): Promise<string | null> => {
  const jobId = `warn-${data.ticketSlaId}-${data.metric}-v${data.slaVersion}`;
  if (isTestRedisUnavailable()) {
    return jobId;
  }

  try {
    const job = await slaWarningQueue.add('sla-warning-check', data, {
      jobId,
      delay: Math.max(0, Math.round(delayMs)),
    });
    return job.id || jobId;
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[Queue] Failed to schedule SLA warning job:', (err as Error).message);
    }
    return null;
  }
};

/**
 * Schedule a delayed 100% SLA escalation job with deterministic versioned jobId.
 */
export const scheduleSlaEscalationJob = async (
  data: SlaJobPayload,
  delayMs: number
): Promise<string | null> => {
  const jobId = `breach-${data.ticketSlaId}-${data.metric}-v${data.slaVersion}`;
  if (isTestRedisUnavailable()) {
    return jobId;
  }

  try {
    const job = await slaEscalationQueue.add('sla-breach-escalate', data, {
      jobId,
      delay: Math.max(0, Math.round(delayMs)),
    });
    return job.id || jobId;
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[Queue] Failed to schedule SLA escalation job:', (err as Error).message);
    }
    return null;
  }
};

/**
 * Best-effort cancellation of a previously scheduled delayed SLA job.
 */
export const cancelSlaJob = async (
  queueName: 'slaWarningQueue' | 'slaEscalationQueue',
  jobId: string | null | undefined
): Promise<void> => {
  if (!jobId || isTestRedisUnavailable()) {
    return;
  }

  try {
    const queue = queueName === 'slaWarningQueue' ? slaWarningQueue : slaEscalationQueue;
    const job = await queue.getJob(jobId);
    if (job) {
      await job.remove();
    }
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn(`[Queue] Could not remove ${queueName} job ${jobId}:`, (err as Error).message);
    }
  }
};

/**
 * Spyable scheduler adapter used by SlaService so delayed job cancellation and
 * rescheduling on every ticket update can be verified directly in tests (FR-2.03).
 */
export const slaJobScheduler = {
  scheduleWarning: scheduleSlaWarningJob,
  scheduleEscalation: scheduleSlaEscalationJob,
  cancel: cancelSlaJob,
};

/**
 * Trigger an SLA recovery sweep job (startup, interval, or fake-clock advance).
 */
export const enqueueSlaRecoverySweep = async (
  reason: 'STARTUP' | 'INTERVAL' | 'FAKE_CLOCK'
): Promise<string | null> => {
  if (isTestRedisUnavailable()) {
    return null;
  }

  try {
    const job = await slaRecoverySweepQueue.add('sla-recovery-sweep', {
      triggeredAt: new Date().toISOString(),
      reason,
    });
    return job.id || null;
  } catch (err) {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[Queue] Failed to enqueue SLA recovery sweep:', (err as Error).message);
    }
    return null;
  }
};
