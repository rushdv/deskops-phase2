import { Router } from 'express';
import { RoleName } from '@prisma/client';
import { listPropertiesAndUnits, listTechnicians } from '../controllers/property.controller.js';
import { authenticate } from '../middleware/auth.middleware.js';
import { resolveTenant } from '../middleware/tenant.middleware.js';
import { requireRoles } from '../middleware/rbac.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import {
  listShutdownWindows,
  createShutdownWindow,
  deleteShutdownWindow,
  createShutdownWindowSchema,
} from '../controllers/calendar.controller.js';

const router = Router();

router.use(authenticate, resolveTenant);

router.get('/', listPropertiesAndUnits);
router.get('/technicians', listTechnicians);

// Per-warehouse shutdown windows (FR-2.08 Sablewood Cold Storage)
router.get(
  '/:propertyId/shutdown-windows',
  requireRoles([RoleName.ORGANISATION_ADMIN, RoleName.TECHNICIAN]),
  listShutdownWindows
);
router.post(
  '/:propertyId/shutdown-windows',
  requireRoles([RoleName.ORGANISATION_ADMIN]),
  validateBody(createShutdownWindowSchema),
  createShutdownWindow
);
router.delete(
  '/:propertyId/shutdown-windows/:windowId',
  requireRoles([RoleName.ORGANISATION_ADMIN]),
  deleteShutdownWindow
);

export default router;
