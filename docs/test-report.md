# DeskOps Phase 1 (`v1.0.0`) — Automated Test & Coverage Report (D-1.5)

**Date:** 6 December 2026  
**Test Runner:** Vitest v5.1.2 + Supertest + Playwright  
**Result:** **8 / 8 test suites passed — 40 / 40 tests passed**

---

## 1. Service Layer Coverage Summary (NFR-10: Target ≥ 70%)

Executed via `cd server && npm run test:coverage`:

| File | % Stmts | % Branch | % Funcs | % Lines |
| :--- | :---: | :---: | :---: | :---: |
| **All services** | **79.66%** | **61.79%** | **87.50%** | **80.13%** |
| `ruleInterceptor.ts` | 100.00% | 78.57% | 100.00% | 100.00% |
| `ticketStateMachine.ts` | 100.00% | 93.33% | 100.00% | 100.00% |
| `storage.service.ts` | 93.33% | 78.57% | 100.00% | 93.33% |
| `webhook.service.ts` | 86.04% | 58.06% | 100.00% | 87.50% |
| `ticket.service.ts` | 83.96% | 62.12% | 95.00% | 84.61% |
| `comment.service.ts` | 79.16% | 68.18% | 100.00% | 79.16% |
| `admin.service.ts` | 57.14% | 45.23% | 50.00% | 58.53% |
| `auth.service.ts` | 43.47% | 25.00% | 66.66% | 43.47% |

---

## 2. Acceptance Criteria & Quality Gate Verification

| Criterion | Test File | Outcome |
| :--- | :--- | :---: |
| **AC-1.1 / NFR-01:** Cross-tenant ticket lookup returns `404 Not Found` | `server/tests/tenantIsolation.test.ts` | ✅ PASS (4/4) |
| **AC-1.2 / NFR-03:** 20 parallel assignment requests produce exactly 1 success & 19 clean conflicts | `server/tests/concurrency.test.ts` | ✅ PASS (1/1) |
| **AC-1.3 / FR-1.02:** Strict state machine transitions & configurable reopen window | `server/tests/stateMachine.test.ts` | ✅ PASS (13/13) |
| **AC-1.4 / CR-1:** Duplicate ticket merge moves comments/watchers, closes duplicate, logs `TICKET_MERGED` | `server/tests/ticketMerge.test.ts` | ✅ PASS (4/4) |
| **AC-1.5 / FR-1.08:** Harrowfield Homes Trust rule — damp/gas/electrical hazards auto-escalate to `URGENT` and require `HAZARD` skill before `IN_PROGRESS` | `server/tests/ruleInterceptor.test.ts` | ✅ PASS (5/5) |
| **FR-1.04 & FR-1.05:** Inbound email webhook (Postmark/Mailgun/mock) creates ticket / threads replies + S3 presigned attachment validation & confirmation | `server/tests/webhook.test.ts` | ✅ PASS (3/3) |
| **NFR-02 / NFR-04 / NFR-06 / FR-1.07:** RBAC matrix, Zod validation, `Idempotency-Key`, cursor pagination, `/health` & `/ready`, public/internal comments | `server/tests/rbacAndOps.test.ts` | ✅ PASS (6/6) |
| **NFR-04 / D-1.4:** Interactive OpenAPI docs live at `/docs` & `/docs.json` | `server/tests/openapi.test.ts` | ✅ PASS (4/4) |
| **NFR-10:** Main browser user journey (Resident → Admin → Technician → Close) | `client/e2e/main-journey.spec.ts` | ✅ Ready (`npx playwright test`) |
