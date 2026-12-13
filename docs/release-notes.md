# DeskOps Phase 1 Release Notes — `v1.0.0` (D-1.7)

**Release Tag:** `v1.0.0`  
**Release Date:** 6 December 2026  
**Programme:** LogicVeda Technologies — Batch 1.1 (Team 6)  
**Client Model:** Greenfield Facilities (Base) + Harrowfield Homes Trust (Assigned Client Rule)  
**Production Frontend URL:** https://deskops-client.onrender.com  
**Production API URL:** https://deskops-api-chcg.onrender.com  
**Live OpenAPI Docs:** https://deskops-api-chcg.onrender.com/docs  
**Postman Collection:** [`docs/deskops-postman-collection.json`](./deskops-postman-collection.json)  
**Lighthouse Report:** [`docs/lighthouse-report.md`](./lighthouse-report.md)  
**Test & Coverage Report:** [`docs/test-report.md`](./test-report.md)

---

## 1. Stories & Capabilities Delivered
- **FR-1.01 Multi-Tenant Organisation Model:** Strict `organisationId` isolation across Organisations, Properties, Units, Residents, Technicians (with skills & coverage), Tickets, Events, Comments, Attachments, and Watchers.
- **FR-1.02 & FR-1.03 Ticket Lifecycle & Immutable Timeline:** Strict server-side state machine (`NEW → TRIAGED → ASSIGNED → IN_PROGRESS ↔ ON_HOLD → RESOLVED → CLOSED`) with configurable `reopenWindowHours` and append-only `TicketEvent` audit trail.
- **FR-1.04 Attachments & Thumbnail Worker:** S3/R2 presigned upload workflow with server-side type/size validation and an idempotent BullMQ `thumbnailQueue` worker (`server/src/workers/thumbnail.worker.ts`) supporting exponential backoff, graceful shutdown, and DLQ inspection/replay.
- **FR-1.05 Inbound Email-to-Ticket Webhook:** `POST /api/v1/webhooks/inbound-email` supporting Postmark, Mailgun, and mock payloads; creates `NEW` tickets with hazard priority inference or threads replies onto existing tickets via `[TICK-...]` subject reply tokens, emitting Socket.io live updates and immutable `TicketEvent` logs.
- **FR-1.06 Real-Time Updates:** Authenticated Socket.io server with tenant rooms (`tenant:<orgId>`) and staff-only rooms (`tenant:<orgId>:staff`) so residents never receive internal comments; live UI refresh without page reload.
- **FR-1.07 Public & Internal Comments:** Server-enforced visibility filtering (`PUBLIC` vs `INTERNAL`) with `COMMENT_ADDED` audit events.
- **FR-1.08 Client-Specific Rule (Harrowfield Homes Trust):** Any ticket for `damp`, `gas`, or `electrical` hazards is automatically escalated to `URGENT` priority and **cannot transition to `IN_PROGRESS`** unless assigned to a technician carrying the `HAZARD` skill (`422 ERR_HAZARD_SKILL_REQUIRED`).
- **NFRs Delivered:** Zod validation, cursor pagination, `Idempotency-Key` deduplication, OpenAPI `/docs`, Helmet + rate limiting + Gitleaks secret scanning, Pino structured JSON logs with `X-Request-Id`, Sentry hooks (frontend & backend), `/health` & `/ready` probes, Admin Audit Log & DLQ UI, and 79.66% service test coverage (40/40 automated tests passing).

---

## 2. Change Request CR-1: Impact Estimate & Outcome (AC-1.4)
- **Requirement:** Merge duplicate tickets: close the duplicate, move its comments and watchers to the original, and preserve an auditable record.
- **Impact Estimate:** See detailed estimate in [`docs/cr-1-impact.md`](./cr-1-impact.md) — affected `ticket.service.ts`, `ticket.controller.ts`, `ticket.routes.ts`, and `App.tsx`; low regression risk due to atomic `prisma.$transaction` isolation and watcher deduplication.
- **Outcome:** Delivered at `POST /api/v1/tickets/:id/merge` + Admin UI modal (`Merge Duplicate (CR-1)`), verified by 4 automated integration tests in `server/tests/ticketMerge.test.ts` including cross-tenant rejection (`404`) and watcher/comment preservation.

---

## 3. Sample Test Logins (Labelled Seed Data — D-1.2)
All sample accounts use password **`Password123!`**:

| Role | Email | Purpose |
| :--- | :--- | :--- |
| **Organisation Admin** | `admin@greenfield.com` | Triage, assign, merge duplicates (CR-1), view Analytics, Audit Log & DLQ |
| **Technician (HAZARD Certified)** | `tech@greenfield.com` | Allowed to start `IN_PROGRESS` on damp/gas/electrical hazard tickets |
| **Technician (General / Non-Hazard)** | `tech2@greenfield.com` | Blocked with `422 ERR_HAZARD_SKILL_REQUIRED` on hazard tickets (AC-1.5 demo) |
| **Resident** | `resident@greenfield.com` | Submit maintenance tickets, upload attachments, post public comments, close/reopen |

---

## 4. Known Issues & Operational Notes
- **Render Free-Tier Cold Start:** On the Render free plan, `deskops-api` spins down after 15 minutes of inactivity and takes ~40–50 seconds on the first cold request.
- **Redis Offline Fallback:** In local environments without Redis running, `/ready` reports `redis: "down"` while core HTTP APIs remain available and the DLQ panel gracefully reports broker offline status. In production (Render + Upstash Redis), `/ready` reports both `database: "up"` and `redis: "up"`.
