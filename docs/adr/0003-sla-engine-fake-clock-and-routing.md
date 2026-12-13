# ADR-0003: Dual-Mode SLA Engine, Deterministic Fake Clock, Declarative Routing, and Signed Surveys

- **Status:** Proposed (Week 1 Mentor Review — `M2.1`)
- **Date:** 2026-12-13
- **Deciders:** Md. Shihab Shahriar Rashu (Solo Delivery Owner, `rushdv/deskops-phase2`)
- **Mentor:** Shaurya Pandey

## Context
Phase 2 (`LV-WD-DESKOPS-P2`) extends DeskOps `v1.0.0` with business-hours SLA tracking, `ON_HOLD` pause/resume, delayed 75%/100% breach/escalation jobs, ordered JSON routing rules with dry-run testing, round-robin / least-loaded team assignment, signed one-click satisfaction surveys, and the **Marigold Biomed Services** client rule (`FR-2.08`):
> *"Tickets for life-critical equipment (for example ventilators or oxygen lines) must use a 1-hour first-response target that runs on 24x7 hours, ignoring the holiday calendar. Other tickets keep business-hours targets."*

Testing multi-day weekend/holiday rollovers and `ON_HOLD` pauses using raw `new Date()` is slow and non-deterministic. Hardcoding routing rules in TypeScript `if/else` chains makes tenant customization and dry-run testing brittle. Finally, delayed BullMQ jobs can become stale when a ticket changes state or be interrupted if a worker stops mid-job.

## Decision
1. **Inject a `ClockProvider` abstraction (`SystemClock` vs `FakeClock`)** across all SLA, ticket lifecycle, and escalation services. When `ENABLE_FAKE_CLOCK=true` and `NODE_ENV !== 'production'`, `FakeClock` reads a Redis-backed simulated timestamp controllable via `/api/v1/admin/clock/*` and triggers an immediate recovery sweep on `/advance`. Production environments hard-reject Fake Clock mutations with `403 ERR_FAKE_CLOCK_DISABLED`.
2. **Support dual SLA clock modes (`BUSINESS_HOURS` and `CLOCK_24X7`) per metric on `TicketSla`:** Standard tickets compute both first-response and resolution targets against tenant `BusinessCalendar` + `BusinessHoliday` intervals; **Marigold Biomed Services** life-critical equipment tickets override `firstResponseClockMode = CLOCK_24X7` with a `60`-minute target ignoring holidays.
3. **Protect delayed BullMQ warning/escalation jobs with `TicketSla.version` fencing + `slaRecoverySweepQueue`:** Every ticket or pause mutation increments `TicketSla.version`, cancels prior delayed job IDs, and reschedules; jobs re-verify `version` and `Ticket.status` inside `prisma.$transaction`, while a startup/interval recovery sweep guarantees zero lost escalations (`AC-2.2`).
4. **Model routing as ordered, Zod-validated JSON `RoutingRule` definitions** supporting read-only dry-run evaluation (`POST /api/v1/routing-rules/dry-run`) and transaction-locked `ROUND_ROBIN` / `LEAST_LOADED` team assignment.
5. **Secure one-click satisfaction surveys (`FR-2.07`)** using HMAC-SHA256 signed tokens whose SHA-256 hash is stored in `SatisfactionSurvey.tokenHash` and consumed atomically with `usedAt IS NULL`.

## Consequences
- **Positive:** Multi-day weekend/holiday SLA rollovers (`AC-2.1`), `ON_HOLD` pauses, and Marigold 24×7 overrides are tested deterministically in milliseconds.
- **Positive:** Delayed jobs cannot fire stale escalations after ticket changes, and mid-job worker failures self-heal via BullMQ stalled recovery + `slaRecoverySweepQueue`.
- **Trade-off:** All Phase 2 services and workers must consistently read `clockProvider.now()` instead of `new Date()` and increment `TicketSla.version` on every SLA-affecting mutation.
