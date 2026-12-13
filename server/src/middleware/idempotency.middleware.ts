import { Response, NextFunction } from 'express';
import { AuthenticatedRequest } from '../types/auth.js';

interface CachedResponse {
  statusCode: number;
  body: unknown;
  expiresAt: number;
}

// Scoped by `${organisationId}:${idempotencyKey}` (24h TTL)
const idempotencyStore = new Map<string, CachedResponse>();
const TTL_MS = 24 * 60 * 60 * 1000;

/**
 * NFR-04: Idempotency-Key support on create endpoints to prevent duplicate writes on retry.
 */
export const idempotencyMiddleware = (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): void => {
  const key = req.header('Idempotency-Key') || req.header('idempotency-key');
  if (!key || !req.tenant) {
    next();
    return;
  }

  const cacheKey = `${req.tenant.organisationId}:${req.path}:${key}`;
  const existing = idempotencyStore.get(cacheKey);

  if (existing && existing.expiresAt > Date.now()) {
    res.setHeader('X-Idempotent-Replayed', 'true');
    res.status(existing.statusCode).json(existing.body);
    return;
  }

  const originalJson = res.json.bind(res);
  res.json = ((body: unknown) => {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      idempotencyStore.set(cacheKey, {
        statusCode: res.statusCode,
        body,
        expiresAt: Date.now() + TTL_MS,
      });
    }
    return originalJson(body);
  }) as Response['json'];

  next();
};
