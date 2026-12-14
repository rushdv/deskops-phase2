import { Response } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../types/auth.js';
import { clock } from '../lib/clock.js';

type SweepHook = (reason: 'FAKE_CLOCK') => Promise<{ warningsTriggered: number; breachesTriggered: number }>;
let afterClockAdvanceHook: SweepHook | null = null;

export const registerClockAdvanceSweepHook = (hook: SweepHook): void => {
  afterClockAdvanceHook = hook;
};

export const setClockSchema = z.object({
  timestamp: z.string().min(1),
});

export const advanceClockSchema = z.object({
  minutes: z.number().nonnegative().optional(),
  hours: z.number().nonnegative().optional(),
  days: z.number().nonnegative().optional(),
  ms: z.number().nonnegative().optional(),
  runSweep: z.boolean().optional(),
});

const handleClockError = (res: Response, err: unknown): void => {
  const msg = err instanceof Error ? err.message : 'Clock operation failed';
  if (msg.includes('ERR_FAKE_CLOCK_DISABLED')) {
    res.status(403).json({ success: false, error: { code: 'ERR_FAKE_CLOCK_DISABLED', message: msg } });
    return;
  }
  if (msg.includes('ERR_VALIDATION_FAILED')) {
    res.status(400).json({ success: false, error: { code: 'ERR_VALIDATION_FAILED', message: msg } });
    return;
  }
  res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: msg } });
};

export const getClockState = (_req: AuthenticatedRequest, res: Response): void => {
  res.status(200).json({ success: true, data: clock.getState() });
};

export const setClockTime = (req: AuthenticatedRequest, res: Response): void => {
  try {
    clock.set(req.body.timestamp);
    res.status(200).json({ success: true, data: clock.getState() });
  } catch (err) {
    handleClockError(res, err);
  }
};

export const advanceClockTime = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    clock.advance({
      minutes: req.body.minutes,
      hours: req.body.hours,
      days: req.body.days,
      ms: req.body.ms,
    });
    const sweepResult =
      req.body.runSweep !== false && afterClockAdvanceHook
        ? await afterClockAdvanceHook('FAKE_CLOCK')
        : null;
    res.status(200).json({
      success: true,
      data: {
        ...clock.getState(),
        ...(sweepResult ? { sweep: sweepResult } : {}),
      },
    });
  } catch (err) {
    handleClockError(res, err);
  }
};

export const resetClockTime = (_req: AuthenticatedRequest, res: Response): void => {
  clock.reset();
  res.status(200).json({ success: true, data: clock.getState() });
};
