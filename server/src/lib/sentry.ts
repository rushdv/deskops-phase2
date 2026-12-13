import * as Sentry from '@sentry/node';

let sentryInitialized = false;

export const initBackendSentry = (): void => {
  const dsn = process.env.SENTRY_DSN;
  if (!dsn || sentryInitialized) return;

  Sentry.init({
    dsn,
    environment: process.env.NODE_ENV || 'development',
    tracesSampleRate: 0.2,
  });
  sentryInitialized = true;
};

export const captureBackendException = (err: unknown, context?: Record<string, unknown>): void => {
  if (!sentryInitialized) return;
  Sentry.captureException(err, context ? { extra: context } : undefined);
};
