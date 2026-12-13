import { Response } from 'express';
import { AuthenticatedRequest } from '../types/auth.js';
import { AdminService } from '../services/admin.service.js';

export const listAuditLogs = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const limit = req.query.limit ? Number(req.query.limit) : 50;
    const logs = await AdminService.listAuditLogs(req.tenant!, Number.isFinite(limit) ? limit : 50);
    res.status(200).json({ success: true, data: logs });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : 'Failed to fetch audit logs' },
    });
  }
};

export const listDeadLetterJobs = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const result = await AdminService.listDeadLetterJobs(req.tenant!);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : 'Failed to inspect DLQ' },
    });
  }
};

export const replayDeadLetterJob = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { queueName, jobId } = req.params;
    const result = await AdminService.replayDeadLetterJob(req.tenant!, queueName, jobId);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to replay job';
    const isNotFound = message.includes('NOT_FOUND');
    const isValidation = message.includes('ERR_VALIDATION_FAILED');
    res.status(isNotFound ? 404 : isValidation ? 400 : 500).json({
      success: false,
      error: {
        code: isNotFound ? 'NOT_FOUND' : isValidation ? 'ERR_VALIDATION_FAILED' : 'INTERNAL_ERROR',
        message,
      },
    });
  }
};

export const getAnalyticsSummary = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const summary = await AdminService.getAnalyticsSummary(req.tenant!);
    res.status(200).json({ success: true, data: summary });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : 'Failed to compute analytics' },
    });
  }
};
