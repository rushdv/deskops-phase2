import crypto from 'crypto';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import { Request, Response } from 'express';

const isTest = process.env.NODE_ENV === 'test';

export const logger = pino({
  level: isTest ? 'silent' : process.env.LOG_LEVEL || 'info',
  base: { service: 'deskops-api' },
});

/**
 * NFR-08: Structured JSON request logging with deterministic X-Request-Id header
 */
export const requestLogger = pinoHttp({
  logger,
  genReqId: (req: Request, res: Response) => {
    const existing = req.headers['x-request-id'];
    const id = typeof existing === 'string' && existing.length > 0 ? existing : crypto.randomUUID();
    res.setHeader('X-Request-Id', id);
    return id;
  },
});
