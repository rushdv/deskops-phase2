# Sprint 1 & Phase 1 Retrospective

**Date:** 2026-12-05  
**Participants:** Md. Shihab Shahriar (Developer A), Faizul (Developer B)

## What Went Well
- Vertical module ownership kept PRs focused and prevented merge conflicts on core ticket state machine and comments modules.
- Automated tests (`Vitest` + `Supertest`) caught a real parallel `ticketNumber` collision bug before production release.
- Early technical design approval (`M1.1`) and `AGENTS.md` invariants kept tenant isolation and 3-tier backend boundaries consistent.

## What Could Be Improved
- Feature branches remained unmerged for too long before `M1.5`, creating last-week integration pressure.
- Earlier sync on assigned client-specific rule (`HAZARD` skill requirement) would have avoided a late migration.

## Action Items for Phase 2
- Merge smaller PRs daily to `main` with mandatory CI checks.
- Confirm Phase 2 SLA engine client rules on Day 1 before schema design.
