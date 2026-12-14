# DeskOps Phase 2: Module & Platform Ownership Roadmap

**Document Identifier:** `LV-WD-DESKOPS-P2 v1.0`  
**Phase:** Phase 2 — SLA Engine and Routing (`v2.0.0`)  
**Timeline:** 7 December 2026 – 7 January 2027 (Submission window: 2 Jan – 7 Jan 2027, 11:59 PM IST)  
**Repository:** [https://github.com/rushdv/deskops-phase2](https://github.com/rushdv/deskops-phase2)  
**Assigned Client (`FR-2.08`):** **Sablewood Cold Storage** *(Farhan Mistry, Operations Director)*  
**Solo Delivery Owner:** Md. Shihab Shahriar Rashu  
**Mentor:** Shaurya Pandey  

> [!NOTE]
> **Solo Delivery Ownership (Mentor-Aligned):** Following team restructuring discussed with mentor **Shaurya Pandey**, Phase 2 is delivered individually by **Md. Shihab Shahriar Rashu** per `LV-WD-DESKOPS-P2 §8` (*"An intern working alone delivers the Phase with Docker and CI"*). To keep module boundaries, GitHub Projects board cards, and viva traceability crisp, the system is decomposed into **5 explicit Product Module + Platform Responsibility tracks** owned end-to-end (schema → API → UI → tests).

---

## 1. Module & Platform Ownership Matrix (Board Mapping)

| Track | Product Module Owned (Schema → API → UI → Tests) | Paired Platform Responsibility | Owner | Current Status |
| :---: | :--- | :--- | :--- | :---: |
| **Track 1** | **Module 1: Business Calendars, Holidays & SLA Policies** (`FR-2.01`) | **Platform 1: Prisma Schema, Migrations, Indexes & Sablewood Seed Data** (`NFR-01`) | Md. Shihab Shahriar Rashu | 🟢 Backend, Migration & Seed Done (Week 2) |
| **Track 2** | **Module 2: SLA Engine, Pause/Resume, Fake Clock & Sablewood Shutdown Windows** (`FR-2.02`, `FR-2.08`, `AC-2.1`, `AC-2.5`) | **Platform 2: Security Hardening, Fake Clock Prod Guard, RBAC Matrix & OWASP ZAP Scan** (`NFR-02`, `NFR-07`) | Md. Shihab Shahriar Rashu | 🟢 Calculator, Fake Clock & Shutdown Windows Done (Week 2) |
| **Track 3** | **Module 3: Declarative JSON Routing Rules, Dry-Run Tester & Round-Robin / Least-Loaded Assignment** (`FR-2.04`, `FR-2.05`, `FR-2.06`) | **Platform 3: Data Integrity, Row-Lock Concurrency Tests & OpenAPI `/docs`** (`NFR-03`, `NFR-04`) | Md. Shihab Shahriar Rashu | 🟡 Spec Ready — Builds Week 3 |
| **Track 4** | **Module 4: Delayed 75%/100% Breach/Escalation Workers, Mid-Job Recovery & `CR-2` On-Call Paging** (`FR-2.03`, `CR-2`, `AC-2.2`, `AC-2.4`) | **Platform 4: BullMQ Retries, DLQ Admin Replay, Pino/Sentry Observability & `k6` Load Testing** (`NFR-05`, `NFR-06`, `NFR-08`) | Md. Shihab Shahriar Rashu | 🟢 Delayed SLA Jobs & Recovery Sweep Done (Week 2); `CR-2` Week 4 |
| **Track 5** | **Module 5: One-Click Signed Satisfaction Surveys, Admin SLA/Routing UI & Compliance Analytics** (`FR-2.07`, `FR-2.05` UI) | **Platform 5: Docker Compose, GitHub Actions CI/CD, Render Staging/Production, Playwright E2E & Release Docs** (`NFR-10`, `NFR-11`) | Md. Shihab Shahriar Rashu | 🟡 Week 1–2 Docs & OpenAPI Done; UI & Staging in Progress |

---

## 2. Four-Week Sprint Schedule (Aligned with `M2.1`–`M2.7`)

| Week | Dates | Goals & Deliverables | Exit Gate |
| :--- | :--- | :--- | :--- |
| **Week 1** | **7 Dec – 13 Dec 2026** | • Bootstrap `rushdv/deskops-phase2` from `v1.0.0` with `KI-1.1`–`KI-1.4` fixes<br>• Add `## 21. Phase 2 requirements` (`FR-2.01`–`FR-2.08`, `NFR-01`–`NFR-11`, `AC-2.1`–`AC-2.5`) to `docs/technical-design.md`<br>• Author `DESKOPS-TDD-P2-v1.0` + `ADR-0003` + `v2.0.0` draft release notes<br>• Set up GitHub Projects board | All 4 Week 1 tasks & mentor update submitted (`4/4 done`). |
| **Week 2** | **14 Dec – 20 Dec 2026** | • Write Fake Clock TDD tests first (`slaClock.test.ts` — weekends, holidays, Sablewood shutdown windows)<br>• Prisma migration `add_sla_calendar_shutdown_foundations` (`BusinessCalendar`, `BusinessHoliday`, `PropertyShutdownWindow`, `SlaPolicy`, `TicketSla`) + Sablewood seed data<br>• Implement `ClockProvider` (`/api/v1/admin/clock/*` with prod `403` guard), `slaCalculator.ts`, Calendar/Shutdown/Policy APIs, delayed BullMQ SLA jobs (`slaWarningQueue`, `slaEscalationQueue`, `slaRecoverySweepQueue`) with ticket-state re-check<br>• Complete **Team No 7** Weeks 1–2 PR review & verify staging | `slaClock.test.ts`, `calendarAndShutdown.test.ts`, and `slaJobs.test.ts` green; staging foundations deployed (`M2.2`). |
| **Week 3** | **21 Dec – 27 Dec 2026** | • Prisma migration & implementation for `TechnicianTeam`, `TechnicianTeamMember`, `RoutingRule`, `SatisfactionSurvey`<br>• Implement `RoutingRule` Zod validator, ordered evaluator, `/dry-run` tester, and `ROUND_ROBIN` / `LEAST_LOADED` assignment (`FR-2.04`–`FR-2.06`)<br>• Implement signed single-use `SatisfactionSurvey` flow (`FR-2.07`) and Admin SLA/Calendar/Shutdown/Routing/Dry-Run/Analytics UI | Core flows live on staging (`M2.3`). |
| **Week 4** | **28 Dec 2026 – 7 Jan 2027** | • Implement `CR-2` (22:00–07:00 urgent on-call paging vs non-urgent business hours) + impact estimate (`AC-2.4`)<br>• Run `k6` load test (`p95 < 300ms` @ 50 VUs), OWASP ZAP baseline scan (`0` high findings), Lighthouse ≥ 90, Playwright E2E (`AC-2.3`)<br>• Finalize `docs/release-notes.md` (`v2.0.0`), `runbook.md`, `contribution-statement.md`, tag `v2.0.0` on `main`, and submit on LogicVeda (`M2.5`–`M2.6`) | All `NFR-01`–`NFR-11` and `AC-2.1`–`AC-2.5` gates green; production `v2.0.0` & viva ready. |
