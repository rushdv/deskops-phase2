# Individual Contribution Statements — DeskOps Phase 1 (`v1.0.0`) (D-1.9)

## 1. Md. Shihab Shahriar Rashu (Developer A — Lead / Architecture & Infra)
- **Product Modules Owned:** Identity & Auth, Multi-Tenant Isolation, Properties/Units, Ticket Lifecycle State Machine & Audit Timeline, CR-1 Duplicate Ticket Merge, Harrowfield Homes Trust Client Rule (`HAZARD` skill gate), Attachments Presigned Pipeline, Real-Time Socket.io Gateway, Admin Analytics / Audit Log / DLQ Views.
- **Platform Responsibilities:** PostgreSQL/Prisma schema & migrations, Seed Data, Concurrency Locking (`AC-1.2`), BullMQ Worker & `/ready` probe, Zod / Helmet / Pino / Sentry, OpenAPI `/docs` + Postman Collection, Webhook route mount & Postmark/Mailgun payload normalization, Vitest Coverage (79.66%) + Playwright E2E, Docker, GitHub Actions CI + Gitleaks Secret Scanning, Render Deployment & Runbook.
- **Key Pull Requests / Commits:**
  - PR #1, #2: Technical Design Document & project docs foundation
  - PR #3: Monorepo scaffold, Docker Compose, README, `.env.example`
  - PR #4: Prisma schema, initial migrations & Greenfield seed data
  - PR #5: JWT Auth, Tenant middleware, RBAC & Ticket State Machine APIs
  - PR #6, #8: Multi-role React UI & GitHub Actions CI workflow
  - PR #9, #10, #12: Concurrency locking (`AC-1.2`), S3/BullMQ/Socket.io infra, CR-1 Merge (`AC-1.4`)
  - `main` release commits: Harrowfield `HAZARD` rule (`AC-1.5`), Admin DLQ/Audit/Analytics, NFR hardening, Webhook mount/tests & `v1.0.0` release package.

---

## 2. Faizul (Developer B — Feature Modules)
- **Product Modules Owned:** Ticket Comments (`FR-1.07` — public/internal staff visibility + UI modal), Inbound Email-to-Ticket Webhook (`FR-1.05` — subject reply-token threading + ticket creation), and Realtime Hook (`useRealtimeTickets.ts`).
- **Key Pull Requests:**
  - PR #7 (`feature/comments`): Backend comments API (`comment.service.ts`, `comment.controller.ts`), `COMMENT_ADDED` audit event, and frontend Ticket Comments modal.
  - PR #13 (`feat/week4-webhook-realtime`): Inbound email webhook (`webhook.routes.ts`, `webhook.controller.ts`, `webhook.service.ts`) and `client/src/hooks/useRealtimeTickets.ts`.
