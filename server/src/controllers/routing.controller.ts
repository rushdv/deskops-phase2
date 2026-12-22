import { Response } from 'express';
import { z } from 'zod';
import { TicketPriority } from '@prisma/client';
import { AuthenticatedRequest } from '../types/auth.js';
import {
  RoutingActionsSchema,
  RoutingConditionsSchema,
  RoutingService,
} from '../services/routing.service.js';

export const createRoutingRuleSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(500).nullable().optional(),
  priority: z.number().int().min(1).max(10000).optional(),
  isActive: z.boolean().optional(),
  conditionsJson: RoutingConditionsSchema,
  actionsJson: RoutingActionsSchema,
});

export const updateRoutingRuleSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  description: z.string().max(500).nullable().optional(),
  priority: z.number().int().min(1).max(10000).optional(),
  isActive: z.boolean().optional(),
  conditionsJson: RoutingConditionsSchema.optional(),
  actionsJson: RoutingActionsSchema.optional(),
});

export const dryRunRoutingSchema = z.object({
  propertyId: z.string().uuid().optional(),
  propertyCode: z.string().min(1).max(64).optional(),
  category: z.string().min(1).max(100),
  priority: z.nativeEnum(TicketPriority).default(TicketPriority.MEDIUM),
  title: z.string().min(1).max(200),
  description: z.string().max(5000).default(''),
});

export const listRoutingRules = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const rules = await RoutingService.listRules(req.tenant!);
    res.status(200).json({ success: true, data: rules });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : 'Failed to list routing rules' },
    });
  }
};

export const createRoutingRule = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const rule = await RoutingService.createRule(req.tenant!, req.body);
    res.status(201).json({ success: true, data: rule });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to create routing rule';
    const isNotFound = msg.includes('NOT_FOUND');
    res.status(isNotFound ? 404 : 400).json({
      success: false,
      error: { code: isNotFound ? 'NOT_FOUND' : 'ERR_VALIDATION_FAILED', message: msg },
    });
  }
};

export const updateRoutingRule = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const rule = await RoutingService.updateRule(req.tenant!, req.params.id, req.body);
    if (!rule) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Routing rule not found' } });
      return;
    }
    res.status(200).json({ success: true, data: rule });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to update routing rule';
    const isNotFound = msg.includes('NOT_FOUND');
    res.status(isNotFound ? 404 : 400).json({
      success: false,
      error: { code: isNotFound ? 'NOT_FOUND' : 'ERR_VALIDATION_FAILED', message: msg },
    });
  }
};

export const deleteRoutingRule = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const deleted = await RoutingService.deleteRule(req.tenant!, req.params.id);
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Routing rule not found' } });
      return;
    }
    res.status(200).json({ success: true, data: { deleted: true } });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : 'Failed to delete routing rule' },
    });
  }
};

export const dryRunRoutingRules = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const result = await RoutingService.dryRun(req.tenant!, req.body);
    res.status(200).json({ success: true, data: result });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to dry-run routing rules';
    const isNotFound = msg.includes('NOT_FOUND');
    res.status(isNotFound ? 404 : 400).json({
      success: false,
      error: { code: isNotFound ? 'NOT_FOUND' : 'ERR_VALIDATION_FAILED', message: msg },
    });
  }
};
