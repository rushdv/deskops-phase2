# DeskOps Phase 2 Release Notes (Draft) — `v2.0.0`

**Release Tag (Target):** `v2.0.0`  
**Phase Period:** 7 December 2026 – 7 January 2027 (Submission window: 2 Jan – 7 Jan 2027, 11:59 PM IST)  
**Repository:** [https://github.com/rushdv/deskops-phase2](https://github.com/rushdv/deskops-phase2)  
**Owner (Solo Delivery):** Md. Shihab Shahriar Rashu  
**Assigned Client (`FR-2.08`):** **Marigold Biomed Services** (Sunita Raghavan, Clinical Operations Manager)  
**Baseline Release:** [`v1.0.0` (Phase 1 Ticketing Core)](./release-notes.md)  
**Design Specifications:** [`docs/technical-design.md#21-phase-2-requirements`](./technical-design.md#21-phase-2-requirements) · [`docs/technical-design-phase2.md`](./technical-design-phase2.md) (`DESKOPS-TDD-P2-v1.0`)

---

## 1. Known Issues Carried Over from `v1.0.0` — Fixed in Week 1

During the `v1.0.0` Phase 1 handover and Week 1 audit, four operational/correctness carry-over issues were identified, resolved, and verified in `deskops-phase2`:

| ID | Carry-Over Issue (`v1.0.0`) | Root Cause & Fix Applied | Files Updated | Status |
| :--- | :--- | :--- | :--- | :---: |
| **KI-1.1** | **BullMQ `ECONNREFUSED` stderr noise & missing `organisationId` on email jobs** | `thumbnailQueue` and `emailQueue` lacked `.on('error')` listeners and attempted `.add()` unconditionally during `NODE_ENV=test` when Redis was offline; `enqueueEmailJob` also omitted `organisationId`. Attached queue error listeners, added clean offline test short-circuits, and required `organisationId` on `enqueueEmailJob`. | [`server/src/lib/queues.ts`](../server/src/lib/queues.ts) | ✅ Fixed & Verified |
| **KI-1.2** | **DLQ tenant filter permitted unscoped jobs & leaked timeout timers** | `AdminService.listDeadLetterJobs()` and `replayDeadLetterJob()` allowed unscoped jobs without `organisationId`, and the `1200ms` Redis race timeout was not cleared in `finally`. Enforced strict `data.organisationId === tenant.organisationId` scoping, cleared timeouts in `finally`, and added offline test short-circuits. | [`server/src/services/admin.service.ts`](../server/src/services/admin.service.ts), [`server/tests/rbacAndOps.test.ts`](../server/tests/rbacAndOps.test.ts) | ✅ Fixed & Verified |
| **KI-1.3** | **`/ready` probe timer leak on Redis ping race** | `getReady` created a `1000ms` `setTimeout` inside `Promise.race` without clearing it when `redis.ping()` resolved early. Added `finally` cleanup (`clearTimeout`) and offline test short-circuiting. | [`server/src/controllers/health.controller.ts`](../server/src/controllers/health.controller.ts) | ✅ Fixed & Verified |
| **KI-1.4** | **Local `docker-compose.yml` missing `redis` service & server env defaults** | `docker-compose.yml` ran `postgres`, `server`, and `client` without a `redis` container or `REDIS_URL`, degrading local BullMQ and `/ready` checks. Added `redis:7-alpine` with healthcheck and wired `REDIS_URL` + JWT defaults into `server`. | [`docker-compose.yml`](../docker-compose.yml) | ✅ Fixed & Validated |

> **Operational Notes Retained from `v1.0.0`:**
> - **Render Free-Tier Cold Start:** On the Render free tier, `deskops-api` spins down after 15 minutes of inactivity (~40–50s initial wake-up).
> - **Repository Migration:** Phase 2 continues in the dedicated [`rushdv/deskops-phase2`](https://github.com/rushdv/deskops-phase2) repository, bootstrapped cleanly from `v1.0.0` with all `KI-1.1`–`KI-1.4` fixes applied.

---

## 2. Phase 2 Scope & Planned Stories (`FR-2.01` – `FR-2.08`)

- [ ] **FR-2.01 SLA policies:** Per-property, category, and priority first-response/resolution targets measured in business hours using tenant holiday calendars (`BusinessCalendar`, `BusinessHoliday`, `SlaPolicy`).
- [ ] **FR-2.02 SLA clock:** Pause active SLA clock on `ON_HOLD` and resume/recalculate deadlines on exit (`TicketSla`, `ClockProvider` Fake Clock).
- [ ] **FR-2.03 Breach handling:** 75% warning and 100% escalation delayed BullMQ jobs (`slaWarningQueue`, `slaEscalationQueue`, `slaRecoverySweepQueue`) cancelled/rescheduled whenever tickets change.
- [ ] **FR-2.04 Routing rules:** Ordered JSON routing rules evaluated on incoming tickets (`RoutingRule`).
- [ ] **FR-2.05 Rule testing:** Interactive dry-run tester API & UI (`POST /api/v1/routing-rules/dry-run`) showing matched rules without mutating data.
- [ ] **FR-2.06 Assignment strategies:** Team-level `ROUND_ROBIN` (row-locked cursor) and `LEAST_LOADED` technician assignment (`TechnicianTeam`).
- [ ] **FR-2.07 Satisfaction survey:** Resolution satisfaction survey with a one-click rating link protected by an HMAC-SHA256 signed, single-use token (`SatisfactionSurvey`, `surveyDispatchQueue`).
- [ ] **FR-2.08 Client-specific rule (Marigold Biomed Services):** Tickets for life-critical equipment (e.g., ventilators, oxygen lines) enforce a 1-hour first-response target on a 24×7 clock ignoring the holiday calendar; other tickets keep business-hours targets.

---

## 3. Change Request (`CR-2`) — Week 4 Placeholder
- **Client Request (`LV-WD-DESKOPS-P2 §4.2`):** *"Urgent tickets raised between 22:00 and 07:00 must page the on-call technician; non-urgent tickets wait for business hours."*
- **Status:** Scheduled for issuance in Week 4 (client milestone `M2.4`, 21 Dec 2026 onward). Impact estimate and delivery outcome will be documented here prior to `v2.0.0`.

---

## 4. Quality & Verification Gates (Target for `v2.0.0`)

| Gate | Requirement (`LV-WD-DESKOPS-P2`) | Week 1 Status |
| :--- | :--- | :--- |
| **Backend & Frontend Typecheck / Build** | Zero TypeScript or Vite build errors (`server` + `client`) | ✅ Verified in `deskops-phase2` |
| **Automated Test Suite (`NFR-10`, `AC-2.1`)** | ≥ 70% service coverage + Fake Clock weekend/holiday tests | ⏳ Baseline Phase 1 tests migrated; Phase 2 suite starts Week 2 |
| **Worker Crash Recovery (`AC-2.2`, `NFR-06`)** | Mid-job worker stop recovers with zero lost escalations | ⏳ Scheduled Week 3 |
| **Performance Load Test (`NFR-05`, `AC-2.3`)** | `k6` `p95 < 300 ms` at 50 VUs for list & detail APIs + Lighthouse ≥ 90 | ⏳ Scheduled Week 4 |
| **Security Scan (`NFR-07`, `AC-2.3`)** | OWASP ZAP baseline scan with 0 high-severity findings + Gitleaks CI | ⏳ Gitleaks active; ZAP scheduled Week 4 |
| **Docker Compose Validation** | Validated local `postgres` + `redis` + `server` + `client` stack | ✅ Validated |
