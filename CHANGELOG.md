# Changelog

All notable changes to DeskOps are documented in this file using [Conventional Commits](https://www.conventionalcommits.org/) and Semantic Versioning.

## [Unreleased] - v2.0.0 (Phase 2: SLA Engine & Routing)
### Fixed (v1.0.0 Carry-Over Known Issues)
- **KI-1.1:** Attached error listeners to `thumbnailQueue` and `emailQueue`, added offline test short-circuits, and enforced `organisationId` on `enqueueEmailJob` payloads (`server/src/lib/queues.ts`).
- **KI-1.2:** Tightened strict `organisationId` filtering in `AdminService.listDeadLetterJobs()` and `replayDeadLetterJob()`, cleared race timeout timers in `finally`, and added offline test short-circuits (`server/src/services/admin.service.ts`, `server/tests/rbacAndOps.test.ts`).
- **KI-1.3:** Fixed timer leak in `/ready` Redis ping timeout race via `finally` cleanup (`server/src/controllers/health.controller.ts`).
- **KI-1.4:** Added `redis:7-alpine` service with healthcheck and default `REDIS_URL`/JWT env vars to `docker-compose.yml`.

### Added (Week 1–2 Foundations & Fake Clock)
- Bootstrapped `rushdv/deskops-phase2` from `v1.0.0` baseline.
- Added `## 21. Phase 2 requirements` (`FR-2.01`–`FR-2.08`, `CR-2`, `NFR-01`–`NFR-11`, `AC-2.1`–`AC-2.5`) to `docs/technical-design.md`.
- Authored Phase 2 Technical Design Specification (`docs/technical-design-phase2.md`) and `ADR-0003` covering SLA Prisma models, Fake Clock, BullMQ job list, JSON routing format, signed survey tokens, and the **Sablewood Cold Storage** per-warehouse shutdown window rule.
- Added Prisma migration `20261214162743_add_sla_calendar_shutdown_foundations` (`BusinessCalendar`, `BusinessHoliday`, `PropertyShutdownWindow`, `SlaPolicy`, `TicketSla`).
- Implemented timezone-aware `slaCalculator.ts` (weekends, one-off & recurring holidays, and overnight/daytime per-warehouse shutdown window subtraction), `ClockProvider` (`FakeClock` + `/api/v1/admin/clock/*` with production `403` guard), Calendar/Holiday/Shutdown/SLA Policy APIs, and Sablewood Cold Storage seed data.
- Added delayed BullMQ `slaWarningQueue` (75%), `slaEscalationQueue` (100%), and `slaRecoverySweepQueue` workers with live DB ticket-state & `TicketSla.version` re-check before acting, `ON_HOLD` pause/resume synchronization, and 19 new automated Phase 2 tests (`slaClock.test.ts`, `calendarAndShutdown.test.ts`, `slaJobs.test.ts`).

### Added (Week 3 Core Flows & Routing)
- Added dedicated `ON_HOLD` SLA pause/resume fake-clock tests (`server/tests/slaPauseResume.test.ts`, `FR-2.02`).
- Added `slaJobScheduler` adapter and tests proving delayed BullMQ warning/escalation jobs cancel & reschedule on create, triage, `ON_HOLD`, resume, and resolve (`server/tests/slaReschedule.test.ts`, `FR-2.03`).
- Added Prisma migration `20261222163701_add_routing_teams_and_surveys` (`TechnicianTeam`, `TechnicianTeamMember`, `RoutingRule`, `SatisfactionSurvey`) and idempotent seed data.
- Implemented declarative JSON Routing Engine + read-only `/api/v1/routing-rules/dry-run` tester (`FR-2.04`, `FR-2.05`) and Admin UI panel (`client/src/components/RoutingAdminPanel.tsx`).
- Implemented concurrency-safe `ROUND_ROBIN` (PostgreSQL `FOR UPDATE` row lock) and `LEAST_LOADED` team assignment (`FR-2.06`) plus signed single-use HMAC-SHA256 satisfaction surveys (`FR-2.07`).
- Updated OpenAPI `/docs` (`2.0.0-beta.1`) and `.env.example` (`SURVEY_SIGNING_SECRET`).

## [1.0.0] - 2026-12-05
### Added
- Multi-tenant PostgreSQL + Prisma schema (`organisations`, `properties`, `units`, `users`, `tickets`, `ticket_events`, `comments`, `attachments`, `watchers`, `notifications`) with composite tenant indexes.
- JWT authentication, `resolveTenant` isolation middleware, and RBAC permission enforcement (`NFR-01`, `NFR-02`).
- Strict `TicketStateMachine` with configurable reopen window and atomic assignment concurrency locking verified under 20 parallel requests (`FR-1.02`, `AC-1.2`).
- Public and internal staff comments with server-side resident filtering (`FR-1.07`).
- Change Request CR-1 duplicate ticket merge endpoint and Admin UI modal (`AC-1.4`).
- Harrowfield Homes Trust client rule (`FR-1.08`, `AC-1.5`): auto-escalation of damp/gas/electrical hazards to `URGENT` and `HAZARD` technician skill gate before `IN_PROGRESS`.
- S3/R2 presigned attachment upload flow, idempotent BullMQ thumbnail worker with graceful shutdown & DLQ replay, and `/health` + `/ready` probes (`FR-1.04`, `NFR-06`).
- Authenticated Socket.io real-time updates with staff-isolated rooms (`FR-1.06`).
- Admin Analytics Summary, Audit Trail (`NFR-09`), and Dead-Letter Queue (`NFR-06`) UI views.
- Zod request validation, cursor pagination, `Idempotency-Key` support, OpenAPI `/docs`, Helmet, rate limiting, Pino structured JSON logs with `X-Request-Id`, Sentry integration, Gitleaks CI secret scanning, 37 automated Vitest tests (70.81% service coverage), and Playwright E2E journey test.
