# ADR-0003: Business-Hours SLA Engine, Per-Warehouse Shutdown Windows, Fake Clock, and Declarative Routing

- **Status:** Accepted / In Implementation (Week 2 — `M2.2`)
- **Date:** 2026-12-14
- **Deciders:** Md. Shihab Shahriar Rashu (Solo Delivery Owner, `rushdv/deskops-phase2`)
- **Mentor:** Shaurya Pandey

## Context
Phase 2 (`LV-WD-DESKOPS-P2`) extends DeskOps `v1.0.0` with business-hours SLA tracking, `ON_HOLD` pause/resume, delayed 75%/100% breach/escalation jobs, ordered JSON routing rules with dry-run testing, round-robin / least-loaded team assignment, signed one-click satisfaction surveys, and the **Sablewood Cold Storage** client rule (`FR-2.08`):
> *"Each SLA clock must pause for the warehouse's own shutdown windows, which are stored per site, not just on hold status. A ticket raised during a site shutdown has its clock start at the shutdown end."*

Testing multi-day weekend/holiday rollovers, nightly defrost shutdowns, and `ON_HOLD` pauses using raw `new Date()` is slow and non-deterministic. Hardcoding routing rules in TypeScript `if/else` chains makes tenant customization and dry-run testing brittle. Finally, delayed BullMQ jobs can become stale when a ticket changes state or be interrupted if a worker stops mid-job.

## Decision
1. **Inject a `ClockProvider` abstraction (`SystemClock` vs `FakeClock`)** across all SLA, ticket lifecycle, and escalation services. When `ENABLE_FAKE_CLOCK=true` (or `NODE_ENV=test`) and `NODE_ENV !== 'production'`, `FakeClock` provides deterministic time controllable via `/api/v1/admin/clock/*` and triggers an immediate recovery sweep on `/advance`. Production environments hard-reject Fake Clock mutations with `403 ERR_FAKE_CLOCK_DISABLED`.
2. **Model per-site cleaning/defrost shutdown windows in `PropertyShutdownWindow`** scoped by `organisationId` and `propertyId`, supporting daytime windows and overnight midnight-crossing windows (e.g., `22:00–02:00`). `slaCalculator.ts` subtracts active shutdown windows from `BusinessCalendar` shift intervals so tickets raised during shutdown set `effectiveStartedAt` to shutdown end and active tickets pause cleanly across shutdown windows.
3. **Protect delayed BullMQ warning/escalation jobs with `TicketSla.version` fencing + `slaRecoverySweepQueue`:** Every ticket or pause mutation increments `TicketSla.version`, cancels prior delayed job IDs, and reschedules; jobs re-verify `version` and `Ticket.status` inside `prisma.$transaction`, while a startup/interval recovery sweep guarantees zero lost escalations (`AC-2.2`).
4. **Model routing as ordered, Zod-validated JSON `RoutingRule` definitions** supporting read-only dry-run evaluation (`POST /api/v1/routing-rules/dry-run`) and transaction-locked `ROUND_ROBIN` / `LEAST_LOADED` team assignment.
5. **Secure one-click satisfaction surveys (`FR-2.07`)** using HMAC-SHA256 signed tokens whose SHA-256 hash is stored in `SatisfactionSurvey.tokenHash` and consumed atomically with `usedAt IS NULL`.

## Consequences
- **Positive:** Multi-day weekend/holiday SLA rollovers (`AC-2.1`), `ON_HOLD` pauses, and Sablewood per-warehouse shutdown windows (`AC-2.5`) are tested deterministically in milliseconds.
- **Positive:** Delayed jobs cannot fire stale escalations after ticket changes, and mid-job worker failures self-heal via BullMQ stalled recovery + `slaRecoverySweepQueue`.
- **Trade-off:** All Phase 2 services and workers must consistently read `clock.now()` instead of `new Date()` and increment `TicketSla.version` on every SLA-affecting mutation.
