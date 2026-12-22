import { Router } from 'express';
import { RoleName } from '@prisma/client';
import { authenticate } from '../middleware/auth.middleware.js';
import { resolveTenant } from '../middleware/tenant.middleware.js';
import { requireRoles } from '../middleware/rbac.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import {
  listRoutingRules,
  createRoutingRule,
  updateRoutingRule,
  deleteRoutingRule,
  dryRunRoutingRules,
  createRoutingRuleSchema,
  updateRoutingRuleSchema,
  dryRunRoutingSchema,
} from '../controllers/routing.controller.js';

const router = Router();

router.use(authenticate, resolveTenant, requireRoles([RoleName.ORGANISATION_ADMIN]));

router.get('/', listRoutingRules);
router.post('/dry-run', validateBody(dryRunRoutingSchema), dryRunRoutingRules);
router.post('/', validateBody(createRoutingRuleSchema), createRoutingRule);
router.patch('/:id', validateBody(updateRoutingRuleSchema), updateRoutingRule);
router.delete('/:id', deleteRoutingRule);

export default router;
