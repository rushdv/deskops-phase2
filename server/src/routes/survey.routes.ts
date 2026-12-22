import { Router } from 'express';
import { RoleName } from '@prisma/client';
import { authenticate } from '../middleware/auth.middleware.js';
import { resolveTenant } from '../middleware/tenant.middleware.js';
import { requireRoles } from '../middleware/rbac.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import {
  rateSurveyOneClick,
  submitSurvey,
  listSurveys,
  submitSurveySchema,
} from '../controllers/survey.controller.js';

const router = Router();

// Public one-click signed single-use token endpoints (FR-2.07)
router.get('/rate', rateSurveyOneClick);
router.post('/submit', validateBody(submitSurveySchema), submitSurvey);

// Admin list endpoint (tenant-scoped)
router.get('/', authenticate, resolveTenant, requireRoles([RoleName.ORGANISATION_ADMIN]), listSurveys);

export default router;
