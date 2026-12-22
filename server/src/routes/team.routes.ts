import { Router } from 'express';
import { RoleName } from '@prisma/client';
import { authenticate } from '../middleware/auth.middleware.js';
import { resolveTenant } from '../middleware/tenant.middleware.js';
import { requireRoles } from '../middleware/rbac.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import {
  listTeams,
  createTeam,
  updateTeam,
  addTeamMember,
  removeTeamMember,
  createTeamSchema,
  updateTeamSchema,
  addTeamMemberSchema,
} from '../controllers/team.controller.js';

const router = Router();

router.use(authenticate, resolveTenant);

router.get('/', requireRoles([RoleName.ORGANISATION_ADMIN, RoleName.TECHNICIAN]), listTeams);
router.post('/', requireRoles([RoleName.ORGANISATION_ADMIN]), validateBody(createTeamSchema), createTeam);
router.patch('/:id', requireRoles([RoleName.ORGANISATION_ADMIN]), validateBody(updateTeamSchema), updateTeam);
router.post(
  '/:id/members',
  requireRoles([RoleName.ORGANISATION_ADMIN]),
  validateBody(addTeamMemberSchema),
  addTeamMember
);
router.delete('/:id/members/:techId', requireRoles([RoleName.ORGANISATION_ADMIN]), removeTeamMember);

export default router;
