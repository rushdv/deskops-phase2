# DeskOps Phase 2 Release Notes (Draft) — `v2.0.0`

**Release Tag (Target):** `v2.0.0`  
**Phase Period:** 7 December 2026 – 7 January 2027 (Submission window: 2 Jan – 7 Jan 2027, 11:59 PM IST)  
**Repository:** [https://github.com/rushdv/deskops-phase2](https://github.com/rushdv/deskops-phase2)  
**Owner (Solo Delivery):** Md. Shihab Shahriar Rashu  
**Assigned Client (`FR-2.08`):** **Sablewood Cold Storage** (Farhan Mistry, Operations Director)  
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

---

## 2. Phase 2 Scope & Implementation Progress (`FR-2.01` – `FR-2.08`)

- [x] **FR-2.01 SLA policies & calendars (Week 2 Foundation):** `BusinessCalendar`, `BusinessHoliday` (one-off + recurring), and `SlaPolicy` schema, migrations, CRUD APIs, and timezone-aware calculator (`slaCalculator.ts`).
- [x] **FR-2.02 SLA clock & Fake Clock (Week 2 Foundation):** `TicketSla` attachment, `ON_HOLD` pause/resume deadline recalculation, and `ClockProvider` (`FakeClock` + `/api/v1/admin/clock/*` with production `403` guard).
- [x] **FR-2.03 Breach handling delayed jobs (Week 2 Foundation):** Delayed BullMQ `slaWarningQueue` (75%) and `slaEscalationQueue` (100%) + `slaRecoverySweepQueue`, each re-checking live DB ticket status & `TicketSla.version` before acting.
- [x] **FR-2.04 Routing rules (Week 3):** Ordered JSON routing rules evaluated on incoming tickets (`RoutingRule`, `RoutingService`, `TICKET_ROUTED` audit event).
- [x] **FR-2.05 Rule testing (Week 3):** Interactive dry-run tester API (`POST /api/v1/routing-rules/dry-run`) and Admin UI panel (`RoutingAdminPanel.tsx`) showing matched rules without mutating data.
- [x] **FR-2.06 Assignment strategies (Week 3):** Team-level `ROUND_ROBIN` (PostgreSQL `FOR UPDATE` row-locked cursor) and `LEAST_LOADED` technician assignment (`TechnicianTeam`, `POST /api/v1/tickets/:id/auto-assign`).
- [x] **FR-2.07 Satisfaction survey (Week 3):** Resolution satisfaction survey with a one-click rating link protected by an HMAC-SHA256 signed, single-use token (`SatisfactionSurvey`, `GET /api/v1/surveys/rate`, `410` on replay).
- [x] **FR-2.08 Client-specific rule — Sablewood Cold Storage (Week 2 Core):** Per-warehouse `PropertyShutdownWindow` table (supporting daytime & overnight midnight-crossing defrost windows); SLA clocks pause during site shutdowns and tickets raised during shutdown start at shutdown end, verified by automated Fake Clock tests.

---

## 3. Sample Test Logins (Labelled Seed Data — `prisma/seed.ts`)
All seeded demo accounts use password **`Password123!`**:

| Organisation | Role | Email | Notes |
| :--- | :--- | :--- | :--- |
| **Greenfield Facilities** | `ORGANISATION_ADMIN` | `admin@greenfield.com` | Standard Mon–Fri `09:00–17:00` calendar + holidays + `LOW..URGENT` SLA policies |
| **Greenfield Facilities** | `TECHNICIAN` | `tech@greenfield.com` | `HAZARD` certified technician |
| **Greenfield Facilities** | `RESIDENT` | `resident@greenfield.com` | Unit `Apt 4B` resident |
| **Sablewood Cold Storage** | `ORGANISATION_ADMIN` | `admin@sablewood.com` | Farhan Mistry — manages `SW-NORTH` (`22:00–02:00` defrost) & `SW-SOUTH` (`01:00–04:00` defrost) |
| **Sablewood Cold Storage** | `TECHNICIAN` | `tech@sablewood.com` | Rohan Refrigeration Tech |
| **Sablewood Cold Storage** | `RESIDENT` | `resident@sablewood.com` | Bay-N1 supervisor (`SW-NORTH`) |

---

## 4. Change Request (`CR-2`) — Week 4 Placeholder
- **Client Request (`LV-WD-DESKOPS-P2 §4.2`):** *"Urgent tickets raised between 22:00 and 07:00 must page the on-call technician; non-urgent tickets wait for business hours."*
- **Status:** Scheduled for Week 4 (`M2.4`, 21 Dec 2026 onward). Impact estimate and delivery outcome will be documented here prior to `v2.0.0`.

---

## 5. Quality & Verification Gates (Target for `v2.0.0`)

| Gate | Requirement (`LV-WD-DESKOPS-P2`) | Current Status (Week 2) |
| :--- | :--- | :--- |
| **Backend & Frontend Typecheck / Build** | Zero TypeScript or Vite build errors (`server` + `client`) | ✅ Passing |
| **Automated Test Suite (`NFR-10`, `AC-2.1`, `AC-2.5`)** | ≥ 70% service coverage + Fake Clock weekend/holiday/shutdown tests | ✅ 59/59 tests passing (40 Phase 1 + 19 Week 2 SLA/Fake Clock/Job tests) |
| **Worker Crash Recovery (`AC-2.2`, `NFR-06`)** | Mid-job worker stop recovers with zero lost escalations | ✅ `slaRecoverySweepQueue` & state-recheck tests passing |
| **Performance Load Test (`NFR-05`, `AC-2.3`)** | `k6` `p95 < 300 ms` at 50 VUs for list & detail APIs + Lighthouse ≥ 90 | ⏳ Scheduled Week 4 |
| **Security Scan (`NFR-07`, `AC-2.3`)** | OWASP ZAP baseline scan with 0 high-severity findings + Gitleaks CI | ⏳ Gitleaks active; ZAP scheduled Week 4 |
| **Docker Compose Validation** | Validated local `postgres` + `redis` + `server` + `client` stack | ✅ Validated |
