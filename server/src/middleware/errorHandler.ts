import { Request, Response, NextFunction } from 'express';
import { logger } from '../lib/logger.js';
import { captureBackendException } from '../lib/sentry.js';

export const errorHandler = (
  err: Error,
  req: Request,
  res: Response,
  _next: NextFunction
): void => {
  logger.error({ err, path: req.path, method: req.method }, 'Unhandled API error');
  captureBackendException(err, { path: req.path, method: req.method });
  res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: err.message || 'An unexpected error occurred',
    },
  });
};
