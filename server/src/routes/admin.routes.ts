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
import {
  getClockState,
  setClockTime,
  advanceClockTime,
  resetClockTime,
  setClockSchema,
  advanceClockSchema,
} from '../controllers/clock.controller.js';
import { validateBody } from '../middleware/validate.middleware.js';

const router = Router();

router.use(authenticate, resolveTenant, requireRoles([RoleName.ORGANISATION_ADMIN]));

// GET /api/v1/admin/audit (NFR-09)
router.get('/audit', listAuditLogs);

// GET /api/v1/admin/dlq & replay (NFR-06)
router.get('/dlq', listDeadLetterJobs);
router.post('/dlq/:queueName/:jobId/replay', replayDeadLetterJob);

// GET /api/v1/admin/analytics/summary
router.get('/analytics/summary', getAnalyticsSummary);

// Fake Clock endpoints (FR-2.03, AC-2.1 — disabled in production)
router.get('/clock', getClockState);
router.post('/clock/set', validateBody(setClockSchema), setClockTime);
router.post('/clock/advance', validateBody(advanceClockSchema), advanceClockTime);
router.post('/clock/reset', resetClockTime);

export default router;
