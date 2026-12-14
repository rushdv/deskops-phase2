import { Router } from 'express';
import { RoleName } from '@prisma/client';
import { authenticate } from '../middleware/auth.middleware.js';
import { resolveTenant } from '../middleware/tenant.middleware.js';
import { requireRoles } from '../middleware/rbac.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import {
  listCalendars,
  getCalendarById,
  createCalendar,
  addHoliday,
  deleteHoliday,
  listSlaPolicies,
  createSlaPolicy,
  createCalendarSchema,
  createHolidaySchema,
  createSlaPolicySchema,
} from '../controllers/calendar.controller.js';

export const calendarRouter = Router();
calendarRouter.use(authenticate, resolveTenant);

calendarRouter.get('/', requireRoles([RoleName.ORGANISATION_ADMIN, RoleName.TECHNICIAN]), listCalendars);
calendarRouter.get('/:id', requireRoles([RoleName.ORGANISATION_ADMIN, RoleName.TECHNICIAN]), getCalendarById);
calendarRouter.post(
  '/',
  requireRoles([RoleName.ORGANISATION_ADMIN]),
  validateBody(createCalendarSchema),
  createCalendar
);
calendarRouter.post(
  '/:id/holidays',
  requireRoles([RoleName.ORGANISATION_ADMIN]),
  validateBody(createHolidaySchema),
  addHoliday
);
calendarRouter.delete(
  '/:id/holidays/:holidayId',
  requireRoles([RoleName.ORGANISATION_ADMIN]),
  deleteHoliday
);

export const slaPolicyRouter = Router();
slaPolicyRouter.use(authenticate, resolveTenant);

slaPolicyRouter.get('/', requireRoles([RoleName.ORGANISATION_ADMIN, RoleName.TECHNICIAN]), listSlaPolicies);
slaPolicyRouter.post(
  '/',
  requireRoles([RoleName.ORGANISATION_ADMIN]),
  validateBody(createSlaPolicySchema),
  createSlaPolicy
);
