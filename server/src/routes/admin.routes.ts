import { Router } from 'express';
import { RoleName } from '@prisma/client';
import { authenticate } from '../middleware/auth.middleware.js';
import { resolveTenant } from '../middleware/tenant.middleware.js';
import { requireRoles } from '../middleware/rbac.middleware.js';
import {
  listAuditLogs,
  listDeadLetterJobs,
  replayDeadLetterJob,
  getAnalyticsSummary,
} from '../controllers/admin.controller.js';

const router = Router();

router.use(authenticate, resolveTenant, requireRoles([RoleName.ORGANISATION_ADMIN]));

// GET /api/v1/admin/audit (NFR-09)
router.get('/audit', listAuditLogs);

// GET /api/v1/admin/dlq & replay (NFR-06)
router.get('/dlq', listDeadLetterJobs);
router.post('/dlq/:queueName/:jobId/replay', replayDeadLetterJob);

// GET /api/v1/admin/analytics/summary
router.get('/analytics/summary', getAnalyticsSummary);

export default router;
