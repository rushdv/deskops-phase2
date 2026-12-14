import { Response } from 'express';
import { z } from 'zod';
import { TicketPriority } from '@prisma/client';
import { AuthenticatedRequest } from '../types/auth.js';
import { CalendarService } from '../services/calendar.service.js';

const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
const shiftEndRegex = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;

const ShiftWindowSchema = z.object({
  start: z.string().regex(timeRegex, 'start must be HH:mm'),
  end: z.string().regex(shiftEndRegex, 'end must be HH:mm or 24:00'),
});

const WeeklyScheduleSchema = z.object({
  sun: z.array(ShiftWindowSchema).optional(),
  mon: z.array(ShiftWindowSchema).optional(),
  tue: z.array(ShiftWindowSchema).optional(),
  wed: z.array(ShiftWindowSchema).optional(),
  thu: z.array(ShiftWindowSchema).optional(),
  fri: z.array(ShiftWindowSchema).optional(),
  sat: z.array(ShiftWindowSchema).optional(),
});

export const createCalendarSchema = z.object({
  name: z.string().min(2).max(120),
  timezone: z.string().min(1).max(64).default('UTC'),
  isDefault: z.boolean().optional(),
  weeklySchedule: WeeklyScheduleSchema,
});

export const createHolidaySchema = z.object({
  name: z.string().min(2).max(120),
  holidayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'holidayDate must be YYYY-MM-DD'),
  isRecurring: z.boolean().optional(),
});

export const createShutdownWindowSchema = z.object({
  name: z.string().min(2).max(120),
  startTime: z.string().regex(timeRegex, 'startTime must be HH:mm'),
  endTime: z.string().regex(timeRegex, 'endTime must be HH:mm'),
  daysOfWeek: z.array(z.number().int().min(0).max(6)).min(1).optional(),
  isActive: z.boolean().optional(),
});

export const createSlaPolicySchema = z.object({
  name: z.string().min(2).max(120),
  propertyId: z.string().uuid().nullable().optional(),
  category: z.string().min(1).max(64).nullable().optional(),
  priority: z.nativeEnum(TicketPriority),
  businessCalendarId: z.string().uuid(),
  firstResponseTargetMinutes: z.number().int().min(1),
  resolutionTargetMinutes: z.number().int().min(1),
  warningThresholdPercent: z.number().int().min(1).max(99).optional(),
  isActive: z.boolean().optional(),
});

export const listCalendars = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const calendars = await CalendarService.listCalendars(req.tenant!);
    res.status(200).json({ success: true, data: calendars });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : 'Failed to list calendars' },
    });
  }
};

export const getCalendarById = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const calendar = await CalendarService.getCalendarById(req.tenant!, req.params.id);
    if (!calendar) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Business calendar not found' } });
      return;
    }
    res.status(200).json({ success: true, data: calendar });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : 'Failed to fetch calendar' },
    });
  }
};

export const createCalendar = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const calendar = await CalendarService.createCalendar(req.tenant!, req.body);
    res.status(201).json({ success: true, data: calendar });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to create calendar';
    res.status(400).json({ success: false, error: { code: 'ERR_VALIDATION_FAILED', message: msg } });
  }
};

export const addHoliday = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const holiday = await CalendarService.addHoliday(req.tenant!, req.params.id, req.body);
    if (!holiday) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Business calendar not found' } });
      return;
    }
    res.status(201).json({ success: true, data: holiday });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to add holiday';
    res.status(400).json({ success: false, error: { code: 'ERR_VALIDATION_FAILED', message: msg } });
  }
};

export const deleteHoliday = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const deleted = await CalendarService.deleteHoliday(req.tenant!, req.params.id, req.params.holidayId);
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Holiday not found' } });
      return;
    }
    res.status(200).json({ success: true, data: { deleted: true } });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : 'Failed to delete holiday' },
    });
  }
};

export const listShutdownWindows = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const windows = await CalendarService.listShutdownWindows(req.tenant!, req.params.propertyId);
    if (!windows) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Property not found' } });
      return;
    }
    res.status(200).json({ success: true, data: windows });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : 'Failed to list shutdown windows' },
    });
  }
};

export const createShutdownWindow = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const window = await CalendarService.createShutdownWindow(req.tenant!, req.params.propertyId, req.body);
    if (!window) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Property not found' } });
      return;
    }
    res.status(201).json({ success: true, data: window });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to create shutdown window';
    res.status(400).json({ success: false, error: { code: 'ERR_VALIDATION_FAILED', message: msg } });
  }
};

export const deleteShutdownWindow = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const deleted = await CalendarService.deleteShutdownWindow(
      req.tenant!,
      req.params.propertyId,
      req.params.windowId
    );
    if (!deleted) {
      res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: 'Shutdown window not found' } });
      return;
    }
    res.status(200).json({ success: true, data: { deleted: true } });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : 'Failed to delete shutdown window' },
    });
  }
};

export const listSlaPolicies = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const policies = await CalendarService.listSlaPolicies(req.tenant!);
    res.status(200).json({ success: true, data: policies });
  } catch (err) {
    res.status(500).json({
      success: false,
      error: { code: 'INTERNAL_ERROR', message: err instanceof Error ? err.message : 'Failed to list SLA policies' },
    });
  }
};

export const createSlaPolicy = async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const policy = await CalendarService.createSlaPolicy(req.tenant!, req.body);
    res.status(201).json({ success: true, data: policy });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Failed to create SLA policy';
    const isNotFound = msg.includes('NOT_FOUND');
    res.status(isNotFound ? 404 : 400).json({
      success: false,
      error: { code: isNotFound ? 'NOT_FOUND' : 'ERR_VALIDATION_FAILED', message: msg },
    });
  }
};
