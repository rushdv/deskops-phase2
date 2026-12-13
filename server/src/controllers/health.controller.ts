import { Request, Response } from 'express';
import { HealthResponse } from '../types/index.js';
import { config } from '../config/index.js';
import prisma from '../lib/prisma.js';
import { getRedisClient } from '../lib/redis.js';

export const getHealth = (_req: Request, res: Response<HealthResponse>): void => {
  res.status(200).json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    environment: config.env,
  });
};

export const getReady = async (_req: Request, res: Response): Promise<void> => {
  let dbStatus: 'up' | 'down' = 'down';
  let redisStatus: 'up' | 'down' = 'down';

  try {
    await prisma.$queryRaw`SELECT 1`;
    dbStatus = 'up';
  } catch {
    dbStatus = 'down';
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const redis = getRedisClient();
    if (process.env.NODE_ENV === 'test' && redis.status !== 'ready') {
      redisStatus = 'down';
    } else {
      const pong = await Promise.race([
        redis.ping(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('Redis timeout')), 1000);
        }),
      ]);
      if (pong === 'PONG') {
        redisStatus = 'up';
      }
    }
  } catch {
    redisStatus = 'down';
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }

  const isReady = dbStatus === 'up';
  res.status(isReady ? 200 : 503).json({
    success: isReady,
    status: isReady ? 'ready' : 'degraded',
    timestamp: new Date().toISOString(),
    checks: {
      database: dbStatus,
      redis: redisStatus,
    },
  });
};
