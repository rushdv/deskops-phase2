import { Router } from 'express';
import { z } from 'zod';
import {
  listTickets,
  getTicketById,
  createTicket,
  triageTicket,
  assignTicket,
  updateTicketStatus,
  mergeTickets,
} from '../controllers/ticket.controller.js';
import {
  listTicketComments,
  createTicketComment,
} from '../controllers/comment.controller.js';
import {
  autoAssignTicket,
  autoAssignSchema,
} from '../controllers/team.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { resolveTenant } from '../middleware/tenant.middleware.js';
import { requireRoles } from '../middleware/rbac.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import { idempotencyMiddleware } from '../middleware/idempotency.middleware.js';
import { RoleName, TicketPriority, TicketStatus } from '@prisma/client';

const createTicketSchema = z.object({
  propertyId: z.string().min(1),
  unitId: z.string().min(1),
  title: z.string().min(3).max(200),
  description: z.string().min(3).max(5000),
  category: z.string().min(1).max(100),
  priority: z.nativeEnum(TicketPriority).optional(),
});

const triageTicketSchema = z.object({
  category: z.string().min(1).max(100),
  priority: z.nativeEnum(TicketPriority),
});

const assignTicketSchema = z.object({
  assignedTechnicianId: z.string().min(1),
});

const updateStatusSchema = z.object({
  status: z.nativeEnum(TicketStatus),
  reason: z.string().max(1000).optional(),
  notes: z.string().max(1000).optional(),
});

const mergeTicketSchema = z.object({
  duplicateTicketId: z.string().min(1),
  reason: z.string().max(1000).optional(),
});

const router = Router();

// Apply auth & tenant resolver to all ticket routes
router.use(authenticate, resolveTenant);

router.get('/', listTickets);
router.get('/:id', getTicketById);
router.post(
  '/',
  requireRoles([RoleName.RESIDENT, RoleName.ORGANISATION_ADMIN]),
  idempotencyMiddleware,
  validateBody(createTicketSchema),
  createTicket
);
router.patch(
  '/:id/triage',
  requireRoles([RoleName.ORGANISATION_ADMIN]),
  validateBody(triageTicketSchema),
  triageTicket
);
router.patch(
  '/:id/assign',
  requireRoles([RoleName.ORGANISATION_ADMIN]),
  validateBody(assignTicketSchema),
  assignTicket
);
router.post(
  '/:id/auto-assign',
  requireRoles([RoleName.ORGANISATION_ADMIN]),
  validateBody(autoAssignSchema),
  autoAssignTicket
);
router.patch(
  '/:id/status',
  requireRoles([RoleName.ORGANISATION_ADMIN, RoleName.TECHNICIAN, RoleName.RESIDENT]),
  validateBody(updateStatusSchema),
  updateTicketStatus
);

// CR-1: Duplicate Ticket Merge (AC-1.4)
router.post(
  '/:id/merge',
  requireRoles([RoleName.ORGANISATION_ADMIN]),
  validateBody(mergeTicketSchema),
  mergeTickets
);

// FR-1.07: Ticket Comments
router.get('/:id/comments', listTicketComments);
router.post(
  '/:id/comments',
  requireRoles([RoleName.ORGANISATION_ADMIN, RoleName.TECHNICIAN, RoleName.RESIDENT]),
  createTicketComment
);

export default router;
