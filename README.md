# DeskOps Phase 2 — SLA Engine, Routing & Service Desk Platform

DeskOps is a multi-tenant service desk and maintenance ticketing platform built for property and facilities management operations.

- **Phase 2 Repository (`v2.0.0` target):** [https://github.com/rushdv/deskops-phase2](https://github.com/rushdv/deskops-phase2)
- **Phase 1 Baseline Repository (`v1.0.0`):** [https://github.com/rushdv/deskops](https://github.com/rushdv/deskops)
- **Assigned Client (Phase 2):** **Sablewood Cold Storage** *(Per-warehouse cleaning/defrost shutdown windows pausing SLA clocks)*
- **Delivery Owner:** Md. Shihab Shahriar Rashu (Solo Delivery)  
. 
## Phase 2 Focus (`LV-WD-DESKOPS-P2`)    
Building on the `v1.0.0` multi-tenant ticketing core, Phase 2 adds:
- **SLA Policies & Business-Hours Calendars (`FR-2.01`):** First-response and resolution targets per property, category, and priority using tenant working hours and holiday calendars.
- **SLA Clock Pause/Resume & Fake Clock (`FR-2.02`, `AC-2.1`):** Automatic pause on `ON_HOLD`, resume recalculation, and a non-production `ClockProvider` (`FakeClock`) for deterministic multi-day weekend/holiday testing.
- **Delayed Breach & Escalation Jobs (`FR-2.03`, `AC-2.2`):** BullMQ delayed jobs at 75% (warning) and 100% (escalation) that cancel/reschedule on ticket updates and survive mid-job worker failures.
- **Declarative JSON Routing, Dry-Run Tester & Team Assignment (`FR-2.04`–`FR-2.06`):** Ordered JSON routing rules, a dry-run rule tester UI/API, and round-robin / least-loaded team assignment.
- **One-Click Satisfaction Surveys (`FR-2.07`):** Resolution surveys protected by signed, single-use tokens.
- **Sablewood Cold Storage Client Rule (`FR-2.08`, `AC-2.5`):** Each SLA clock pauses during the warehouse's own stored shutdown windows (not only `ON_HOLD` status), and tickets raised during a site shutdown start their clock at the shutdown end.
- **Change Request CR-2 (`CR-2`, `AC-2.4`):** Urgent tickets raised between 22:00 and 07:00 page the on-call technician; non-urgent tickets wait for business hours.

## Tech Stack
- **Frontend:** React 18, TypeScript (Vite), TanStack Query, React Hook Form + Zod, Tailwind CSS, Playwright, Sentry
- **Backend:** Node.js 22, TypeScript, Express (routes / controllers / services / repositories), Zod, OpenAPI (`/docs`), Pino structured logs, Sentry
- **Data & Async:** PostgreSQL (Prisma migrations), Redis, BullMQ workers, Socket.io
- **Storage & Delivery:** S3-compatible presigned uploads, Docker & `docker-compose`, GitHub Actions CI + Gitleaks, Render, k6, OWASP ZAP

## Documentation
- [Technical Design Document (Phase 1 + Section 21 Phase 2 Requirements)](./docs/technical-design.md)
- [Phase 2 Technical Design Specification (SLA Model, BullMQ Jobs & Routing JSON)](./docs/technical-design-phase2.md)
- [ADR-0003: SLA Engine, Fake Clock & Routing](./docs/adr/0003-sla-engine-fake-clock-and-routing.md)
- [Phase 2 Roadmap & Module Ownership](./docs/phase2-roadmap.md)
- [Phase 2 Release Notes Draft (v2.0.0 & v1.0.0 Carry-Over Fixes)](./docs/release-notes-v2.0.0-draft.md)
- [Phase 1 Release Notes (v1.0.0)](./docs/release-notes.md) & [Runbook](./docs/runbook.md)

## Project Structure

```text
deskops-phase2/
├── client/                 # React + Vite + TypeScript frontend
├── server/                 # Node.js + Express + TypeScript backend & BullMQ workers
├── prisma/                 # Canonical PostgreSQL Prisma schema, migrations & seed
├── docs/                   # Design docs, ADRs, Postman collection, runbook & release notes
├── .github/workflows/      # CI build/test & Gitleaks secret scanning
├── docker-compose.yml      # Local stack (PostgreSQL 16, Redis 7, Server, Client)
├── render.yaml             # Render staging/production deployment manifest
└── .env.example            # Environment configuration template
```

## Prerequisites
- **Node.js**: v22+ recommended
- **npm**: v10+
- **Docker & Docker Compose** (for local PostgreSQL 16 + Redis 7)

## Local Setup & Verification

### 1. Environment & Containers
```bash
cp .env.example server/.env
docker compose up -d postgres redis
```

### 2. Backend (`server/`)
```bash
cd server
npm ci
npx prisma generate
npx prisma migrate deploy
npm run seed
npm run typecheck
npm test
npm run build
npm run dev
```
- API listens on `http://localhost:5000` (`GET /health`, `GET /ready`, OpenAPI at `GET /docs`).

### 3. Frontend (`client/`)
```bash
cd client
npm ci
npm run typecheck
npm run build
npm run dev
```
- Client runs on `http://localhost:5173`.
