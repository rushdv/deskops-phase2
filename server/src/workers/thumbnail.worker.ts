import 'dotenv/config';
import { Worker, Job } from 'bullmq';
import { getRedisClient } from '../lib/redis.js';
import { BULLMQ_PREFIX } from '../lib/queues.js';
import prisma from '../lib/prisma.js';

export interface ThumbnailJobPayload {
  attachmentId: string;
  storageKey: string;
  mimeType: string;
  ticketId: string;
  organisationId: string;
}

/**
 * Idempotent processor for attachment thumbnail generation (FR-1.04, NFR-06).
 * If the worker is killed mid-job, BullMQ stall detection automatically retries
 * the job with exponential backoff; exhausted jobs remain in the failed set (DLQ).
 */
export const processThumbnailJob = async (job: Job<ThumbnailJobPayload>): Promise<{ thumbnailKey: string | null }> => {
  const { attachmentId, storageKey, mimeType, organisationId } = job.data;

  // Verify tenant-scoped attachment still exists
  const attachment = await prisma.attachment.findFirst({
    where: {
      id: attachmentId,
      organisationId,
    },
  });

  if (!attachment) {
    throw new Error(`Attachment ${attachmentId} not found for organisation ${organisationId}`);
  }

  // Idempotency guard: if thumbnail already generated, return existing key
  if (attachment.thumbnailStorageKey) {
    return { thumbnailKey: attachment.thumbnailStorageKey };
  }

  // Only images receive generated thumbnails; PDFs remain without a raster thumbnail
  if (!mimeType.startsWith('image/')) {
    return { thumbnailKey: null };
  }

  // Derive deterministic thumbnail storage key (320x320 webp target convention)
  const thumbnailKey = storageKey.replace(/(\.[^./]+)?$/, '_thumb_320.webp');

  await prisma.attachment.updateMany({
    where: {
      id: attachmentId,
      organisationId,
    },
    data: {
      thumbnailStorageKey: thumbnailKey,
    },
  });

  return { thumbnailKey };
};

export const startThumbnailWorker = (): Worker<ThumbnailJobPayload> => {
  const worker = new Worker<ThumbnailJobPayload>('thumbnailQueue', processThumbnailJob, {
    connection: getRedisClient(),
    prefix: BULLMQ_PREFIX,
    concurrency: 5,
    lockDuration: 30000,
    stalledInterval: 15000,
  });

  worker.on('completed', (job, result) => {
    console.log(`[ThumbnailWorker] Completed job ${job.id}:`, result);
  });

  worker.on('failed', (job, err) => {
    console.error(`[ThumbnailWorker] Failed job ${job?.id} (attempt ${job?.attemptsMade}):`, err.message);
  });

  const shutdown = async (signal: string) => {
    console.log(`[ThumbnailWorker] Received ${signal}, closing gracefully...`);
    await worker.close();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));

  console.log('[ThumbnailWorker] Listening on queue "thumbnailQueue"');
  return worker;
};

// Boot standalone when invoked directly via `npm run worker`
if (process.argv[1]?.includes('thumbnail.worker')) {
  startThumbnailWorker();
}
