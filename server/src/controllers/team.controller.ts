import { Response } from 'express';
import { z } from 'zod';
import { AssignmentStrategy } from '@prisma/client';
import { AuthenticatedRequest } from '../types/auth.js';
import { TeamService } from '../services/team.service.js';

export const createTeamSchema = z.object({
  name: z.string().min(2).max(120),
  slug: z.string().min(2).max(100).regex(/^[a-z0-9-]+$/, 'slug must be lowercase alphanumeric with hyphens'),
  assignmentStrategy: z.nativeEnum(AssignmentStrategy).optional(),
  onCallTechnicianId: z.string().uuid().nullable().optional(),
  isActive: z.boolean().optional(),
});

export const updateTeamSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  assignmentStrategy: z.nativeEnum(AssignmentStrategy).optional(),
  onCallTechnicianId: z.string().uuid().nullable().optional(),
  isActive: z.boolean().optional(),
});

export const addTeamMemberSchema = z.object({
  technicianId: z.string().min(1),
  joinOrder: z.number().int().min(0).optional(),
});

export const autoAssignSchema = z.object({
  teamId: z.string().uuid(),
  strategy: z.nativeEnum(AssignmentStrategy).optional(),
});

export const listTeams = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const teams = await TeamService.listTeams(req.tenant!);
    res.status(200).json({ success: true, data: teams });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : 'Failed to list teams' },
    });
  }
};

export const createTeam = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const team = await TeamService.createTeam(req.tenant!, req.body);
    res.status(201).json({ success: true, data: team });
  } catch (err) {
    res.status(400).json({
      success: false,
      error: { code: 'ERR_VALIDATION_FAILED', message: err instanceof Error ? err.message : 'Failed to create team' },
    });
  }
};

export const updateTeam = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const team = await TeamService.updateTeam(req.tenant!, req.params.id, req.body);
    if (!team) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Team not found' } });
      return;
    }
    res.status(200).json({ success: true, data: team });
  } catch (err) {
    res.status(400).json({
      success: false,
      error: { code: 'ERR_VALIDATION_FAILED', message: err instanceof Error ? err.message : 'Failed to update team' },
    });
  }
};

export const addTeamMember = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const member = await TeamService.addMember(
      req.tenant!,
      req.params.id,
      req.body.technicianId,
      req.body.joinOrder
    );
    if (!member) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Team not found' } });
      return;
    }
    res.status(201).json({ success: true, data: member });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to add member';
    const isNotFound = msg.includes('NOT_FOUND');
    res.status(isNotFound ? 404 : 400).json({
      success: false,
      error: { code: isNotFound ? 'NOT_FOUND' : 'ERR_VALIDATION_FAILED', message: msg },
    });
  }
};

export const removeTeamMember = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const removed = await TeamService.removeMember(req.tenant!, req.params.id, req.params.techId);
    if (!removed) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Team member not found' } });
      return;
    }
    res.status(200).json({ success: true, data: { removed: true } });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : 'Failed to remove member' },
    });
  }
};

export const autoAssignTicket = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const ticket = await TeamService.autoAssignTicket(req.tenant!, req.user!, req.params.id, req.body);
    if (!ticket) {
      res.status(404).json({ success: false, error: { code: 'TICKET_NOT_FOUND', message: 'Ticket not found' } });
      return;
    }
    res.status(200).json({ success: true, data: ticket });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to auto-assign ticket';
    if (msg.includes('ERR_ILLEGAL_STATE_TRANSITION')) {
      res.status(422).json({ success: false, error: { code: 'ERR_ILLEGAL_STATE_TRANSITION', message: msg } });
      return;
    }
    if (msg.includes('NOT_FOUND')) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: msg } });
      return;
    }
    res.status(400).json({ success: false, error: { code: 'ERR_ASSIGNMENT_FAILED', message: msg } });
  }
};
