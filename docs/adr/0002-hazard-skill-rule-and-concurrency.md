# ADR-0002: Harrowfield Homes Trust Client Rule (HAZARD Skill Gate)

- **Status:** Accepted
- **Date:** 2026-12-05
- **Deciders:** Team 6 (Shihab)

## Context
Our assigned client (**Harrowfield Homes Trust**, Priya Lansdowne) mandates that any ticket involving **damp, gas, or electrical hazards** must be marked as priority and **must be assigned to a technician with the `HAZARD` skill before moving to `IN_PROGRESS`**.

## Decision
1. Extend `TechTradeSkill` enum in `prisma/schema.prisma` with `HAZARD` via a versioned Prisma migration (`20261204213137_add_hazard_skill`).
2. Centralize hazard detection in `RuleInterceptor.isHazardTicket()` and auto-escalate matching tickets to `TicketPriority.URGENT` at creation time, recording rule audit metadata in `TicketEvent`.
3. Enforce the skill gate inside `TicketService.updateTicketStatus()` when `targetStatus === IN_PROGRESS`, returning `422 ERR_HAZARD_SKILL_REQUIRED` if the assigned technician lacks `TechTradeSkill.HAZARD`.
4. Seed two technicians (`tech@greenfield.com` with `HAZARD`, `tech2@greenfield.com` without `HAZARD`) for automated verification and live review demonstration.

## Consequences
- Frontend and API consumers cannot bypass the safety gate.
- Fully covered by automated integration tests in `server/tests/ruleInterceptor.test.ts`.
