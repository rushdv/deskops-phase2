import express, { Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { config } from './config/index.js';
import { requestLogger } from './lib/logger.js';
import { initBackendSentry } from './lib/sentry.js';
import healthRoutes from './routes/health.routes.js';
import { getReady } from './controllers/health.controller.js';
import adminRoutes from './routes/admin.routes.js';
import { authenticate } from './middleware/auth.middleware.js';
import { resolveTenant } from './middleware/tenant.middleware.js';
import { requireRoles } from './middleware/rbac.middleware.js';
import { getAnalyticsSummary } from './controllers/admin.controller.js';
import { RoleName } from '@prisma/client';
import { errorHandler } from './middleware/errorHandler.js';
import { registerClockAdvanceSweepHook } from './controllers/clock.controller.js';
import { runSlaRecoverySweep } from './workers/sla.worker.js';

initBackendSentry();
registerClockAdvanceSweepHook(runSlaRecoverySweep);

const app: Express = express();

// Security & Observability Middlewares (NFR-07, NFR-08)
app.use(helmet({ contentSecurityPolicy: false }));
app.use(
  rateLimit({
    windowMs: 60 * 1000,
    max: process.env.NODE_ENV === 'production' ? 200 : 2000,
    standardHeaders: true,
    legacyHeaders: false,
  })
);
app.use(requestLogger);
app.use(cors({
  origin: config.clientUrl,
  credentials: true,
}));
app.use(express.json({ limit: '1mb' }));

// Routes
// Simple health & readiness endpoints required: GET /health, GET /ready (NFR-06)
app.use('/health', healthRoutes);
app.get('/ready', getReady);
// Also support under apiPrefix for standard routing
app.use(`${config.apiPrefix}/health`, healthRoutes);
app.get(`${config.apiPrefix}/ready`, getReady);

// Auth Routes: /api/v1/auth
import authRoutes from './routes/auth.routes.js';
app.use(`${config.apiPrefix}/auth`, authRoutes);

// Ticket Routes: /api/v1/tickets
import ticketRoutes from './routes/ticket.routes.js';
app.use(`${config.apiPrefix}/tickets`, ticketRoutes);

// Property Routes: /api/v1/properties
import propertyRoutes from './routes/property.routes.js';
app.use(`${config.apiPrefix}/properties`, propertyRoutes);

// Business Calendar & SLA Policy Routes: /api/v1/calendars, /api/v1/sla-policies
import { calendarRouter, slaPolicyRouter } from './routes/calendar.routes.js';
app.use(`${config.apiPrefix}/calendars`, calendarRouter);
app.use(`${config.apiPrefix}/sla-policies`, slaPolicyRouter);

// Declarative JSON Routing Rules Routes: /api/v1/routing-rules (FR-2.04, FR-2.05)
import routingRoutes from './routes/routing.routes.js';
app.use(`${config.apiPrefix}/routing-rules`, routingRoutes);

// Technician Teams Routes: /api/v1/teams (FR-2.06)
import teamRoutes from './routes/team.routes.js';
app.use(`${config.apiPrefix}/teams`, teamRoutes);

// Signed Single-Use Satisfaction Surveys Routes: /api/v1/surveys (FR-2.07)
import surveyRoutes from './routes/survey.routes.js';
app.use(`${config.apiPrefix}/surveys`, surveyRoutes);

// Attachment Routes: /api/v1/attachments
import attachmentRoutes from './routes/attachment.routes.js';
app.use(`${config.apiPrefix}/attachments`, attachmentRoutes);

// Inbound Email Webhook Routes: /api/v1/webhooks (FR-1.05)
import webhookRoutes from './routes/webhook.routes.js';
app.use(`${config.apiPrefix}/webhooks`, webhookRoutes);

// Admin Routes: /api/v1/admin (Audit, DLQ, Analytics)
app.use(`${config.apiPrefix}/admin`, adminRoutes);
app.get(
  `${config.apiPrefix}/analytics/summary`,
  authenticate,
  resolveTenant,
  requireRoles([RoleName.ORGANISATION_ADMIN]),
  getAnalyticsSummary
);

// Interactive OpenAPI Documentation (NFR-04, D-1.4)
import swaggerUi from 'swagger-ui-express';
import { openApiSpec } from './docs/openapi.js';
app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec));
app.get('/docs.json', (_req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.send(openApiSpec);
});

// Error Handling
app.use(errorHandler);

export default app;

