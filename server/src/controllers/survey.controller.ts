import { Request, Response } from 'express';
import { z } from 'zod';
import { AuthenticatedRequest } from '../types/auth.js';
import { SurveyService } from '../services/survey.service.js';

export const submitSurveySchema = z.object({
  token: z.string().min(10),
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(1000).optional(),
});

const handleSurveyError = (res: Response, err: unknown): void => {
  const msg = err instanceof Error ? err.message : 'Survey error';
  if (msg.includes('ERR_INVALID_SURVEY_TOKEN')) {
    res.status(401).json({ success: false, error: { code: 'ERR_INVALID_SURVEY_TOKEN', message: msg } });
    return;
  }
  if (msg.includes('ERR_SURVEY_TOKEN_USED_OR_EXPIRED')) {
    res.status(410).json({ success: false, error: { code: 'ERR_SURVEY_TOKEN_USED_OR_EXPIRED', message: msg } });
    return;
  }
  if (msg.includes('ERR_VALIDATION_FAILED')) {
    res.status(400).json({ success: false, error: { code: 'ERR_VALIDATION_FAILED', message: msg } });
    return;
  }
  res.status(500).json({ success: false, error: { code: 'INTERNAL_ERROR', message: msg } });
};

export const rateSurveyOneClick = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    const rating = Number(req.query.rating);
    const comment = typeof req.query.comment === 'string' ? req.query.comment : undefined;
    if (!token) {
      res.status(400).json({
        success: false,
        error: { code: 'ERR_VALIDATION_FAILED', message: 'token query parameter is required' },
      });
      return;
    }
    const survey = await SurveyService.submitSurveyRating(token, rating, comment);
    res.status(200).json({
      success: true,
      data: {
        id: survey.id,
        ticketId: survey.ticketId,
        status: survey.status,
        rating: survey.rating,
        usedAt: survey.usedAt,
      },
    });
  } catch (err) {
    handleSurveyError(res, err);
  }
};

export const submitSurvey = async (req: Request, res: Response): Promise<void> => {
  try {
    const survey = await SurveyService.submitSurveyRating(
      req.body.token,
      req.body.rating,
      req.body.comment
    );
    res.status(200).json({
      success: true,
      data: {
        id: survey.id,
        ticketId: survey.ticketId,
        status: survey.status,
        rating: survey.rating,
        comment: survey.comment,
        usedAt: survey.usedAt,
      },
    });
  } catch (err) {
    handleSurveyError(res, err);
  }
};

export const listSurveys = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const surveys = await SurveyService.listSurveys(req.tenant!);
    res.status(200).json({ success: true, data: surveys });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : 'Failed to list surveys' },
    });
  }
};
