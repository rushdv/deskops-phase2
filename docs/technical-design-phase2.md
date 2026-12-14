# DeskOps — Service Desk Platform with an SLA Engine
## Phase 2: SLA Engine and Routing — Technical Design Specification

**Document Identifier:** `DESKOPS-TDD-P2-v1.0`  
**Document Status:** Ready for Mentor Approval (Week 1 Deliverable)  
**Version:** 1.0  
**Project:** DeskOps  
**Phase:** Phase 2 — SLA Engine and Routing (`v2.0.0`)  
**Primary Requirements Document:** `LV-WD-DESKOPS-P2` (v1.0, 12 Nov 2026, LogicVeda Programme Office)  
**Baseline Release:** [`v1.0.0` (Phase 1 Ticketing Core)](./release-notes.md)  
**Solo Delivery Owner:** Md. Shihab Shahriar Rashu ([`rushdv/deskops-phase2`](https://github.com/rushdv/deskops-phase2))  
**Mentor:** Shaurya Pandey  

---

## 1. Document Control, Milestones & Deliverables

| Item | Details |
| :--- | :--- |
| **Document Title** | DeskOps Phase 2: SLA Engine and Routing — Technical Design Specification |
| **Baseline Reference** | [`docs/technical-design.md`](./technical-design.md) (`DESKOPS-TDD-P1-v1.0`, incl. [Section 21: Phase 2 requirements](./technical-design.md#21-phase-2-requirements)) |
| **Phase Period** | 7 December 2026 to 7 January 2027 (Submission window: 2 Jan – 7 Jan 2027, 11:59 PM IST) |
| **Solo Engineering Owner** | Md. Shihab Shahriar Rashu *(solo delivery per `LV-WD-DESKOPS-P2 §8`: "An intern working alone delivers the Phase with Docker and CI")* |
| **Assigned Client (`FR-2.08`)** | **Sablewood Cold Storage** (Contact: **Farhan Mistry**, Operations Director) |
| **Peer Code Review Assignment** | Weeks 1–2: Review **Team No 7** repository & pull requests |

### 1.1 Official Phase 2 Milestones (`LV-WD-DESKOPS-P2 §3`)

| ID | Milestone | Official Due Date |
| :---: | :--- | :--- |
| **M2.1** | Technical design document updated and approved (SLA model, job list, rule format) | 9 Dec 2026 *(Week 1 submission)* |
| **M2.2** | Foundations live on staging (business-hours calendar, delayed jobs, fake clock for tests) | 11 Dec 2026 *(Week 2 completion)* |
| **M2.3** | Core flows complete on staging | 20 Dec 2026 |
| **M2.4** | Change request `CR-2` issued by the client | 21 Dec 2026 |
| **M2.5** | Submission window opens on LogicVeda | 2 Jan 2027 |
| **M2.6** | Production release `v2.0.0` tagged and submitted | 7 Jan 2027, 11:59 pm IST |
| **M2.7** | Release review: live demonstration and individual questions | Scheduled by mentor after submission |

### 1.2 Phase 2 Release Deliverables (`D-2.1` to `D-2.9`)

| ID | Deliverable | Target Artifact / Verification |
| :---: | :--- | :--- |
| **D-2.1** | Git release tag | Tag `v2.0.0` on `main` with passing CI run and mentor repository access (`rushdv/deskops-phase2`). |
| **D-2.2** | Staging & production URLs | Live Render staging/production URLs with one test login per role (labelled sample data). |
| **D-2.3** | Technical design & ADRs | Updated `docs/technical-design.md`, `docs/technical-design-phase2.md`, and `docs/adr/0003-*.md`. |
| **D-2.4** | OpenAPI & API collection | Live Swagger/OpenAPI spec at `/docs` and updated Postman collection in `docs/`. |
| **D-2.5** | Test report | Service coverage ≥ 70%, Playwright E2E, tenant isolation, concurrency, and Fake Clock tests. |
| **D-2.6** | `k6` & ZAP reports | `k6` load test (`p95 < 300 ms` @ 50 VUs) and OWASP ZAP baseline scan (0 high-severity findings). |
| **D-2.7** | Release notes | `docs/release-notes.md` (`v2.0.0`) with delivered stories, `CR-2` impact estimate & outcome, and known issues. |
| **D-2.8** | Runbook | Updated `docs/runbook.md` covering deploy, rollback, secret rotation, and dead-letter job replay. |
| **D-2.9** | Individual contribution statement | `docs/contribution-statement.md` detailing owned modules, platform areas, and PR links. |

---

## 2. Client Context & Assigned Phase 2 Rule (`FR-2.08`, `AC-2.5`)

### 2.1 Assigned Client: Sablewood Cold Storage
- **Client Representative:** **Farhan Mistry** (Operations Director, Sablewood Cold Storage)
- **Verbatim Client Requirement:**
  > *"Each SLA clock must pause for the warehouse's own shutdown windows, which are stored per site, not just on hold status. A ticket raised during a site shutdown has its clock start at the shutdown end."*
- **Client Quote:**
  > *"Our sites shut down for cleaning and defrost cycles each night, and no engineer can work in those windows. Please let the SLA clock stop during each site's shutdown hours, which we will store per warehouse. A ticket raised during shutdown should start its clock when the site reopens."*

### 2.2 Architectural Design for the Sablewood Cold Storage Rule
1. **Per-Warehouse Shutdown Model (`PropertyShutdownWindow`):**
   - Each `Property` (warehouse/site) stores zero or more active `PropertyShutdownWindow` rows scoped by `organisationId` and `propertyId`, containing `name`, `startTime` (`"HH:mm"`), `endTime` (`"HH:mm"`), and `daysOfWeek` (`0=Sun..6=Sat`).
   - Supports both daytime windows (e.g. `12:00–14:00`) and overnight midnight-crossing cleaning/defrost windows (e.g. `22:00–02:00`, split into `[22:00, 24:00)` on day `D` and `[00:00, 02:00)` on day `D+1` when `D` is in `daysOfWeek`).
2. **Site-Scoped Calendar Subtraction (`slaCalculator.ts`):**
   - When computing SLA milestones for a ticket at `propertyId`, `SlaService.loadPropertyCalendarContext` loads the site's `BusinessCalendar`, `BusinessHoliday` records, and active `PropertyShutdownWindow` records.
   - `getEffectiveDayIntervals` subtracts active shutdown windows from the site's working shifts so SLA clocks automatically pause during each site's shutdown window—without requiring the ticket to be manually put into `ON_HOLD`.
3. **Delayed Start During Site Shutdown (`effectiveStartedAt`):**
   - `resolveEffectiveStart(startedAt, calendarCtx)` advances `startedAt` to the exact end of the shutdown window (next active working instant) whenever a ticket is raised inside a site shutdown, storing `effectiveStartedAt` on `TicketSla`.
4. **Backwards Compatibility with Phase 1 (`FR-1.08`):**
   - The Phase 1 Harrowfield Homes Trust `HAZARD` rule (`RuleInterceptor` auto-escalating `damp`, `gas`, `electrical` hazards to `URGENT` and requiring `TechTradeSkill.HAZARD` before `IN_PROGRESS`) remains active for Phase 1 regression parity and composes cleanly before SLA attachment.

---

## 3. Requirements Traceability Matrix (`LV-WD-DESKOPS-P2`)

| ID | Capability | Key Engineering Mechanism | Delivering Module |
| :--- | :--- | :--- | :--- |
| **FR-2.01** | **SLA policies** | `BusinessCalendar` (timezone + weekly shift windows), `BusinessHoliday`, and `SlaPolicy` scoped by `organisationId`, `propertyId`, `category`, `priority`. | **Module 1** (Calendars & Policies) |
| **FR-2.02** | **SLA clock** | `TicketSla` tracks `pausedAt` and `totalPausedBusinessMinutes`; pauses on `ON_HOLD`, resumes & shifts due dates on exit inside `prisma.$transaction`. | **Module 2** (SLA Engine & Fake Clock) |
| **FR-2.03** | **Breach handling** | Delayed BullMQ jobs at 75% warning and 100% breach/escalation with `TicketSla.version` fencing; cancelled & rescheduled on every ticket change. | **Module 4** (Async SLA Workers) |
| **FR-2.04** | **Routing rules** | Ordered `RoutingRule` JSON conditions/actions (`priority ASC`), evaluated at creation/triage with `TICKET_ROUTED` `TicketEvent`. | **Module 3** (Routing Engine) |
| **FR-2.05** | **Rule testing** | `POST /api/v1/routing-rules/dry-run` evaluates rules against sample input in-memory with rule-by-rule trace and zero DB writes. | **Module 3** + **Module 5** (UI) |
| **FR-2.06** | **Assignment strategies** | `TechnicianTeam` supports `ROUND_ROBIN` (row-locked cursor) and `LEAST_LOADED` (lowest open ticket count within active tx). | **Module 3** (Team Assignment) |
| **FR-2.07** | **Satisfaction survey** | Dispatched on `RESOLVED` via `survey-dispatch-queue`; HMAC-SHA256 signed single-use token stored as SHA-256 hash in `SatisfactionSurvey`. | **Module 5** (Surveys & Analytics) |
| **FR-2.08** | **Client-specific rule** | **Sablewood Cold Storage**: per-warehouse `PropertyShutdownWindow` pauses SLA clocks during site cleaning/defrost cycles; tickets raised during shutdown set `effectiveStartedAt` to shutdown end. | **Module 1** + **Module 2** |
| **CR-2** | **Change Request (Week 4)** | Urgent tickets created between 22:00 and 07:00 page the on-call technician via `oncall-page-queue`; non-urgent tickets wait for business hours. | **Module 4** + **Module 5** |
| **NFR-01..11** | **Quality gates** | Tenant isolation (`404`), RBAC matrix tests, 20-parallel concurrency tests, Zod + OpenAPI `/docs`, `k6` (`p95 < 300ms`), ZAP scan, 70% coverage, CI. | **Platform Tracks 1–5** |
| **AC-2.1..2.5** | **Acceptance criteria** | Fake clock weekend/holiday rollover, mid-job worker crash recovery, `k6`+ZAP reports, `CR-2` live, Sablewood shutdown rule verified. | **All Tracks** |

---

## 4. SLA Data Model & Calculation Engine (For Mentor Approval)

### 4.1 Entity Relationship Diagram (Phase 2 Extensions)

```mermaid
erDiagram
    Organisation ||--o{ BusinessCalendar : owns
    Organisation ||--o{ SlaPolicy : owns
    Organisation ||--o{ TechnicianTeam : owns
    Organisation ||--o{ RoutingRule : owns
    Organisation ||--o{ TicketSla : scopes
    Organisation ||--o{ SatisfactionSurvey : scopes

    BusinessCalendar ||--o{ BusinessHoliday : contains
    BusinessCalendar ||--o{ Property : assigned_to
    BusinessCalendar ||--o{ SlaPolicy : governs
    Property ||--o{ PropertyShutdownWindow : shuts_down_during

    TechnicianTeam ||--o{ TechnicianTeamMember : contains
    TechnicianProfile ||--o{ TechnicianTeamMember : member_of
    TechnicianTeam ||--o{ Ticket : assigned_team

    Ticket ||--o| TicketSla : tracked_by
    Ticket ||--o| SatisfactionSurvey : rated_by
    SlaPolicy ||--o{ TicketSla : applies_to
    RoutingRule ||--o{ Ticket : matched_by
```

### 4.2 Canonical Prisma Schema Extensions

All new models follow `AGENTS.md` and `NFR-01`: every tenant-owned table includes `organisationId` with foreign keys to `Organisation`, composite `@@unique` / `@@index` declarations starting with `organisationId`, and snake-case `@@map` table names.

```prisma
// -----------------------------------------------------------------------------
// Phase 2 Enums
// -----------------------------------------------------------------------------

enum SlaClockMode {
  BUSINESS_HOURS
  CLOCK_24X7
}

enum SlaBreachStatus {
  ON_TRACK
  WARNING
  BREACHED
  PAUSED
  MET
}

enum AssignmentStrategy {
  ROUND_ROBIN
  LEAST_LOADED
}

enum SurveyStatus {
  PENDING
  COMPLETED
  EXPIRED
}

// Extend existing TicketEventType enum in prisma/schema.prisma:
//   SLA_ATTACHED
//   SLA_PAUSED
//   SLA_RESUMED
//   SLA_WARNING
//   SLA_BREACHED
//   TICKET_ROUTED
//   TICKET_ESCALATED
//   SURVEY_SENT
//   SURVEY_SUBMITTED
//   ONCALL_PAGED

// -----------------------------------------------------------------------------
// Phase 2 Additions on Existing Models
// -----------------------------------------------------------------------------
// On Property:
//   businessCalendarId String?
//   businessCalendar   BusinessCalendar?        @relation(fields: [businessCalendarId], references: [id])
//   shutdownWindows    PropertyShutdownWindow[]
//
// On Ticket:
//   teamId             String?
//   team               TechnicianTeam?          @relation(fields: [teamId], references: [id])
//   matchedRuleId      String?
//   matchedRule        RoutingRule?             @relation(fields: [matchedRuleId], references: [id])
//   firstRespondedAt   DateTime?
//   sla                TicketSla?
//   survey             SatisfactionSurvey?

// -----------------------------------------------------------------------------
// Business Calendars & Holidays (FR-2.01)
// -----------------------------------------------------------------------------

model BusinessCalendar {
  id             String            @id @default(uuid())
  organisationId String
  organisation   Organisation      @relation(fields: [organisationId], references: [id], onDelete: Cascade)
  name           String
  timezone       String            @default("UTC") // IANA e.g. "Asia/Kolkata"
  isDefault      Boolean           @default(false)
  // JSON weekly schedule: { mon: [{ start: "09:00", end: "17:00" }], ..., sat: [], sun: [] }
  weeklySchedule Json
  createdAt      DateTime          @default(now())
  updatedAt      DateTime          @updatedAt

  holidays       BusinessHoliday[]
  properties     Property[]
  slaPolicies    SlaPolicy[]

  @@unique([organisationId, name])
  @@index([organisationId, isDefault])
  @@map("business_calendars")
}

model BusinessHoliday {
  id             String           @id @default(uuid())
  organisationId String
  organisation   Organisation     @relation(fields: [organisationId], references: [id], onDelete: Cascade)
  calendarId     String
  calendar       BusinessCalendar @relation(fields: [calendarId], references: [id], onDelete: Cascade)
  name           String
  holidayDate    DateTime         @db.Date
  isRecurring    Boolean          @default(false)
  createdAt      DateTime         @default(now())

  @@unique([calendarId, holidayDate])
  @@index([organisationId, calendarId])
  @@map("business_holidays")
}

model PropertyShutdownWindow {
  id             String       @id @default(uuid())
  organisationId String
  organisation   Organisation @relation(fields: [organisationId], references: [id], onDelete: Cascade)
  propertyId     String
  property       Property     @relation(fields: [propertyId], references: [id], onDelete: Cascade)
  name           String
  startTime      String       // "HH:mm"
  endTime        String       // "HH:mm"; if <= startTime, crosses midnight
  daysOfWeek     Int[]        @default([0, 1, 2, 3, 4, 5, 6])
  isActive       Boolean      @default(true)
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt

  @@index([organisationId, propertyId, isActive])
  @@map("property_shutdown_windows")
}

// -----------------------------------------------------------------------------
// SLA Policies & Per-Ticket SLA State (FR-2.01, FR-2.02, FR-2.03, FR-2.08)
// -----------------------------------------------------------------------------

model SlaPolicy {
  id                         String           @id @default(uuid())
  organisationId             String
  organisation               Organisation     @relation(fields: [organisationId], references: [id], onDelete: Cascade)
  name                       String
  propertyId                 String?
  property                   Property?        @relation(fields: [propertyId], references: [id], onDelete: SetNull)
  category                   String?          // null = wildcard across categories
  priority                   TicketPriority
  businessCalendarId         String
  businessCalendar           BusinessCalendar @relation(fields: [businessCalendarId], references: [id])
  firstResponseTargetMinutes Int
  resolutionTargetMinutes    Int
  warningThresholdPercent    Int              @default(75)
  isActive                   Boolean          @default(true)
  createdAt                  DateTime         @default(now())
  updatedAt                  DateTime         @updatedAt

  ticketSlas                 TicketSla[]

  @@unique([organisationId, name])
  @@index([organisationId, priority, category, isActive])
  @@map("sla_policies")
}

model TicketSla {
  id                       String          @id @default(uuid())
  organisationId           String
  organisation             Organisation    @relation(fields: [organisationId], references: [id], onDelete: Cascade)
  ticketId                 String          @unique
  ticket                   Ticket          @relation(fields: [ticketId], references: [id], onDelete: Cascade)
  policyId                 String
  policy                   SlaPolicy       @relation(fields: [policyId], references: [id])
  version                  Int             @default(1) // Monotonic guard against stale BullMQ jobs
  firstResponseTargetMins  Int
  resolutionTargetMins     Int
  startedAt                DateTime
  effectiveStartedAt       DateTime        // Delayed to shutdown end if raised during site shutdown
  firstResponseWarningAt   DateTime?
  firstResponseDueAt       DateTime
  firstRespondedAt         DateTime?
  firstResponseStatus      SlaBreachStatus @default(ON_TRACK)
  resolutionWarningAt      DateTime?
  resolutionDueAt          DateTime
  resolvedAt               DateTime?
  resolutionStatus         SlaBreachStatus @default(ON_TRACK)
  pausedAt                 DateTime?
  totalPausedBusinessMins  Int             @default(0)
  firstResponseWarnJobId   String?
  firstResponseBreachJobId String?
  resolutionWarnJobId      String?
  resolutionBreachJobId    String?
  createdAt                DateTime        @default(now())
  updatedAt                DateTime        @updatedAt

  @@index([organisationId, firstResponseStatus, firstResponseDueAt])
  @@index([organisationId, resolutionStatus, resolutionDueAt])
  @@map("ticket_slas")
}

// -----------------------------------------------------------------------------
// Technician Teams & Declarative Routing Rules (FR-2.04, FR-2.05, FR-2.06)
// -----------------------------------------------------------------------------

model TechnicianTeam {
  id                 String                 @id @default(uuid())
  organisationId     String
  organisation       Organisation           @relation(fields: [organisationId], references: [id], onDelete: Cascade)
  name               String
  slug               String
  assignmentStrategy AssignmentStrategy     @default(ROUND_ROBIN)
  roundRobinCursor   Int                    @default(0)
  onCallTechnicianId String?                // Used by CR-2 (22:00-07:00 urgent paging)
  isActive           Boolean                @default(true)
  createdAt          DateTime               @default(now())
  updatedAt          DateTime               @updatedAt

  members            TechnicianTeamMember[]
  tickets            Ticket[]

  @@unique([organisationId, slug])
  @@index([organisationId, isActive])
  @@map("technician_teams")
}

model TechnicianTeamMember {
  id             String            @id @default(uuid())
  organisationId String
  organisation   Organisation      @relation(fields: [organisationId], references: [id], onDelete: Cascade)
  teamId         String
  team           TechnicianTeam    @relation(fields: [teamId], references: [id], onDelete: Cascade)
  technicianId   String
  technician     TechnicianProfile @relation(fields: [technicianId], references: [id], onDelete: Cascade)
  joinOrder      Int               @default(0)
  createdAt      DateTime          @default(now())

  @@unique([teamId, technicianId])
  @@index([organisationId, teamId])
  @@map("technician_team_members")
}

model RoutingRule {
  id             String       @id @default(uuid())
  organisationId String
  organisation   Organisation @relation(fields: [organisationId], references: [id], onDelete: Cascade)
  name           String
  description    String?
  priority       Int          @default(100) // Evaluated ascending (lowest number first)
  isActive       Boolean      @default(true)
  conditionsJson Json
  actionsJson    Json
  createdAt      DateTime     @default(now())
  updatedAt      DateTime     @updatedAt

  matchedTickets Ticket[]

  @@unique([organisationId, name])
  @@index([organisationId, isActive, priority])
  @@map("routing_rules")
}

// -----------------------------------------------------------------------------
// Signed Single-Use Satisfaction Surveys (FR-2.07)
// -----------------------------------------------------------------------------

model SatisfactionSurvey {
  id             String       @id @default(uuid())
  organisationId String
  organisation   Organisation @relation(fields: [organisationId], references: [id], onDelete: Cascade)
  ticketId       String       @unique
  ticket         Ticket       @relation(fields: [ticketId], references: [id], onDelete: Cascade)
  residentId     String
  tokenHash      String       @unique // SHA-256 of signed token; never store raw token
  status         SurveyStatus @default(PENDING)
  rating         Int?         // 1..5
  comment        String?
  expiresAt      DateTime
  usedAt         DateTime?
  createdAt      DateTime     @default(now())

  @@index([organisationId, status])
  @@map("satisfaction_surveys")
}
```

### 4.3 Business-Hours Calculator & Deterministic Fake Clock (`FR-2.01`, `FR-2.02`, `FR-2.03`, `AC-2.1`)

#### Business-Hours Arithmetic & Site Shutdown Subtraction
Given `(startUtc: Date, targetMinutes: number, calendar: SlaCalendarContext)`:
1. Convert `startUtc` to the calendar's IANA `timezone` via `Intl.DateTimeFormat`.
2. Walk day-by-day forward through local dates:
   - Skip the entire date if its local `YYYY-MM-DD` matches any `BusinessHoliday` (exact date or recurring `MM-DD`).
   - Read the weekday's shift intervals from `weeklySchedule` (e.g., `[{ start: "09:00", end: "17:00" }]` or `[{ start: "00:00", end: "24:00" }]` for 24×7 cold warehouses).
   - **Subtract per-warehouse `PropertyShutdownWindow`s (`FR-2.08`):** Any daytime (`[startMin, endMin)`) or overnight midnight-crossing (`[startMin, 1440)` on day `D` + `[0, endMin)` on day `D+1`) shutdown interval is subtracted from the day's shifts via `getEffectiveDayIntervals`.
   - Advance `cursorMs` to the first open interval (`resolveEffectiveStart`), ensuring tickets raised during a shutdown begin at shutdown end, and consume `remainingMs` across open intervals.
3. Warning timestamp is calculated using the same function at `Math.floor(targetMinutes * warningThresholdPercent / 100)` (default 75%).

#### `ON_HOLD` Pause & Resume (`FR-2.02`)
- **Entering `ON_HOLD`:**
  - Record `pausedAt = clock.now()`.
  - Set `resolutionStatus = 'PAUSED'` (and `firstResponseStatus = 'PAUSED'` if `firstRespondedAt` is still null).
  - Cancel pending warning/breach BullMQ jobs for the paused metric(s) and increment `TicketSla.version`.
  - Append `TicketEvent(SLA_PAUSED)` inside the same `prisma.$transaction`.
- **Exiting `ON_HOLD` (e.g., returning to `IN_PROGRESS`):**
  - Compute `pausedBusinessMinutes = countBusinessMinutesBetween(pausedAt, now, calendarCtx)` (excluding non-shift hours, weekends, holidays, and per-warehouse shutdown windows).
  - Recompute `resolutionDueAt = addBusinessMinutes(resolutionDueAt, pausedBusinessMinutes, calendarCtx)` and shift `resolutionWarningAt` forward by `pausedBusinessMinutes`.
  - Increment `TicketSla.version`, clear `pausedAt`, restore `resolutionStatus = 'ON_TRACK'` (or `'WARNING'` if already past warning), re-enqueue BullMQ delayed warning/breach jobs, and append `TicketEvent(SLA_RESUMED)`.

#### `ClockProvider` & Fake Clock Endpoints (`AC-2.1`, `NFR-07`)
- Every SLA calculation, ticket timestamp helper, and sweep check injects `clockProvider.now()` instead of calling `new Date()`.
- `SystemClock`: returns `new Date()`. Always enforced in production (`NODE_ENV === 'production' || ENABLE_FAKE_CLOCK !== 'true'`).
- `FakeClock`: reads a simulated ISO timestamp from Redis (`deskops:fake_clock:now`, falling back to process-local memory when Redis is offline in unit tests).
- **Protected Admin Endpoints (Non-Production Only):**
  - `GET /api/v1/admin/clock` — returns `{ mode: 'system' | 'fake', now: ISOString }`.
  - `POST /api/v1/admin/clock/set` — sets simulated clock to an exact ISO timestamp.
  - `POST /api/v1/admin/clock/advance` — advances simulated clock by `{ minutes | hours | days }` and triggers an immediate `sla-recovery-sweep-queue` evaluation so delayed breaches fire deterministically in tests.
  - `POST /api/v1/admin/clock/reset` — clears override back to real system time.
  - **Production Safety Guard:** Middleware rejects any `/api/v1/admin/clock/*` mutation with **`403 Forbidden` (`ERR_FAKE_CLOCK_DISABLED`)** whenever `NODE_ENV === 'production'` or `ENABLE_FAKE_CLOCK !== 'true'`.

---

## 5. BullMQ Job List & Failure Recovery Architecture (For Mentor Approval)

Per `LV-WD-DESKOPS-P2 §3 & §11`, delayed jobs must be moved/cancelled whenever a ticket changes, and escalations must survive a worker stopping mid-job (`AC-2.2`, `NFR-06`).

### 5.1 Complete Queue & Job Catalog

| Queue Name | Job Name | Trigger & Delay | Payload Fields (Required) | Idempotency & Stale-Job Guard |
| :--- | :--- | :--- | :--- | :--- |
| **`thumbnailQueue`** *(Phase 1)* | `generate-thumbnail` | Attachment confirm (immediate) | `organisationId`, `ticketId`, `attachmentId`, `storageKey`, `mimeType` | Checks `Attachment.status`; skips if already `ACTIVE` with `thumbnailStorageKey`. |
| **`emailQueue`** *(Phase 1)* | `dispatch-email` | Ticket/comment/inbound events (immediate) | `organisationId`, `to`, `subject`, `template`, `context` | `jobId` deduplication per event ID. |
| **`slaWarningQueue`** *(Phase 2)* | `sla-warning-check` | Ticket create / SLA recalc; `delay = max(0, warningAt - clock.now())` | `organisationId`, `ticketId`, `ticketSlaId`, `metric` (`FIRST_RESPONSE` \| `RESOLUTION`), `slaVersion` | `jobId: warn:${ticketSlaId}:${metric}:v${slaVersion}`. Worker loads `TicketSla` + `Ticket`: aborts cleanly if `version !== slaVersion`, ticket is `ON_HOLD`/`RESOLVED`/`CLOSED`, or metric already responded/met. |
| **`slaEscalationQueue`** *(Phase 2)* | `sla-breach-escalate` | Ticket create / SLA recalc; `delay = max(0, dueAt - clock.now())` | `organisationId`, `ticketId`, `ticketSlaId`, `metric`, `slaVersion` | `jobId: breach:${ticketSlaId}:${metric}:v${slaVersion}`. Executes inside `prisma.$transaction`: verifies `version === slaVersion`, active state, and `status === ON_TRACK \| WARNING`; marks `BREACHED`, escalates priority (e.g. `+1` tier up to `URGENT`), emits `SLA_BREACHED` & `TICKET_ESCALATED` `TicketEvent`, pushes Socket.io alert to `tenant:<orgId>:staff`. |
| **`slaRecoverySweepQueue`** *(Phase 2)* | `sla-recovery-sweep` | Repeatable every `60s` + triggered on worker startup + Fake Clock `/advance` | `triggeredAt`, `reason` (`STARTUP` \| `INTERVAL` \| `FAKE_CLOCK`) | Queries `TicketSla` rows where `dueAt <= clock.now()` and `status IN ('ON_TRACK','WARNING')` (and warning windows missed), enqueuing missing warning/escalation jobs with deterministic `jobId`s so **no escalation is lost if a worker crashes mid-job (`AC-2.2`)**. |
| **`surveyDispatchQueue`** *(Phase 2)* | `dispatch-survey` | Ticket transitions to `RESOLVED` (immediate) | `organisationId`, `ticketId`, `residentId` | `jobId: survey:${ticketId}`. Ensures at most one `SatisfactionSurvey` per ticket (`ticketId @unique`), creates SHA-256 hashed signed token, sends notification/email link. |
| **`oncallPageQueue`** *(Phase 2 — `CR-2`)* | `page-oncall-tech` | `URGENT` ticket raised between `22:00` and `07:00` local time | `organisationId`, `ticketId`, `teamId`, `onCallTechnicianId` | `jobId: oncall:${ticketId}`. Records `ONCALL_PAGED` `TicketEvent`, notifies on-call technician via Socket.io + email/notification record. |

### 5.2 Retry, Dead-Letter Queue (DLQ) & Mid-Job Crash Recovery (`NFR-06`, `AC-2.2`)
- **Retry & Backoff Policy:** All Phase 2 queues use `attempts: 5` with exponential backoff (`type: 'exponential', delay: 2000`) and `removeOnFail: false` (bounded count `1000`) so exhausted jobs remain inspectable and replayable in the tenant-scoped Admin DLQ UI (`AdminService.listDeadLetterJobs` / `replayDeadLetterJob`).
- **Cancellation & Rescheduling on Ticket Mutation:**
  - Whenever `Ticket` status changes (`TRIAGED`, `ASSIGNED`, `IN_PROGRESS`, `ON_HOLD`, `RESOLVED`, `CLOSED`), `priority` changes, or `firstRespondedAt` is recorded:
    1. Increment `TicketSla.version` inside the same `prisma.$transaction`.
    2. Remove existing `firstResponseWarnJobId` / `firstResponseBreachJobId` / `resolutionWarnJobId` / `resolutionBreachJobId` from BullMQ (best-effort; even if removal races, the `slaVersion` check prevents stale execution).
    3. Re-enqueue updated delayed jobs if the ticket remains active and unpaused.
- **Worker Crash / Mid-Job Stoppage Guarantee (`AC-2.2`):**
  - BullMQ stores stalled/active locks in Redis (`lockDuration: 30000`, `stalledInterval: 15000`) and reclaims incomplete jobs when another worker starts or lock expires.
  - Because `sla-escalation-queue` updates `TicketSla` + `TicketEvent` in a single `prisma.$transaction`, a worker killed mid-job rolls back uncommitted DB writes. On worker restart, both BullMQ stalled-job recovery **and** the startup `sla-recovery-sweep` immediately pick up the due SLA and complete the escalation idempotently.

---

## 6. Declarative Routing Rule JSON Format, Dry-Run Tester & Assignment Strategies (For Mentor Approval)

### 6.1 Routing Rule JSON Structure & Zod Schema (`FR-2.04`)

Each `RoutingRule` stores `conditionsJson` and `actionsJson` validated strictly at write time by Zod:

```typescript
const ConditionClauseSchema = z.object({
  field: z.enum([
    'category',
    'priority',
    'propertyId',
    'propertyCode',
    'title',
    'description',
  ]),
  operator: z.enum(['EQUALS', 'NOT_EQUALS', 'IN', 'CONTAINS']),
  value: z.union([z.string(), z.boolean(), z.array(z.string()).min(1)]),
});

export const RoutingConditionsSchema = z.object({
  match: z.enum(['ALL', 'ANY']).default('ALL'),
  clauses: z.array(ConditionClauseSchema).min(1),
});

export const RoutingActionsSchema = z.object({
  assignTeamSlug: z.string().min(1).optional(),
  assignTeamId: z.string().uuid().optional(),
  assignmentStrategy: z.enum(['ROUND_ROBIN', 'LEAST_LOADED']).optional(),
  setPriority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).optional(),
  stopProcessing: z.boolean().default(true),
});
```

### 6.2 Worked Routing Rule JSON Examples

#### Example A — Standard Property + Category Routing (`LV-WD-DESKOPS-P2 §4.1`)
*"Category is plumbing and property is Tower B → assign to Plumbing Team with HIGH priority."*
```json
{
  "name": "Tower B Plumbing Escalation",
  "priority": 20,
  "isActive": true,
  "conditionsJson": {
    "match": "ALL",
    "clauses": [
      { "field": "category", "operator": "EQUALS", "value": "PLUMBING" },
      { "field": "propertyCode", "operator": "EQUALS", "value": "TOWER-B" }
    ]
  },
  "actionsJson": {
    "assignTeamSlug": "plumbing-response",
    "assignmentStrategy": "ROUND_ROBIN",
    "setPriority": "HIGH",
    "stopProcessing": true
  }
}
```

#### Example B — Sablewood Cold Storage Refrigeration Escalation Rule (`FR-2.08`)
*"HVAC / refrigeration alerts in `SW-NORTH` warehouse → route to `cold-chain-engineers` team (`LEAST_LOADED`) with `URGENT` priority while retaining per-site defrost shutdown pauses."*
```json
{
  "name": "Sablewood North Refrigeration Urgent",
  "priority": 1,
  "isActive": true,
  "conditionsJson": {
    "match": "ALL",
    "clauses": [
      { "field": "propertyCode", "operator": "EQUALS", "value": "SW-NORTH" },
      { "field": "category", "operator": "EQUALS", "value": "HVAC" }
    ]
  },
  "actionsJson": {
    "setPriority": "URGENT",
    "assignTeamSlug": "cold-chain-engineers",
    "assignmentStrategy": "LEAST_LOADED",
    "stopProcessing": true
  }
}
```

### 6.3 Dry-Run Rule Tester (`FR-2.05`)
- **Endpoint:** `POST /api/v1/routing-rules/dry-run` (Permitted role: `ORGANISATION_ADMIN`)
- **Request:** `{ propertyId, category, priority, title, description, equipmentType?, isLifeCritical? }`
- **Response:**
  - `matchedRule`: rule ID, name, and priority (or `null`)
  - `evaluatedRules`: ordered trace `[{ ruleId, name, priority, matched: boolean, clauseResults: [...] }]`
  - `simulatedActions`: `{ teamId, teamName, candidateTechnicianId, candidateTechnicianName, finalPriority, isLifeCritical, firstResponseClockMode, estimatedFirstResponseDueAt, estimatedResolutionDueAt }`
- **Guarantee:** Executes strictly read-only without creating tickets, mutating `roundRobinCursor`, or enqueueing BullMQ jobs.

### 6.4 Team Assignment Strategies (`FR-2.06`, `NFR-03`)
Inside the ticket creation/routing `prisma.$transaction`:
1. **`ROUND_ROBIN`:**
   - Acquires a PostgreSQL row lock on the target team (`SELECT "roundRobinCursor" FROM technician_teams WHERE id = $1 AND organisation_id = $2 FOR UPDATE`).
   - Filters `TechnicianTeamMember` rows to active technicians with required property coverage (`PropertyTechnicianCoverage`) and `HAZARD` skill when `FR-1.08` applies, sorted deterministically by `(joinOrder ASC, technicianId ASC)`.
   - Selects member at `roundRobinCursor % eligibleMembers.length` and updates `roundRobinCursor = roundRobinCursor + 1`.
2. **`LEAST_LOADED`:**
   - Queries active ticket counts (`status IN ('ASSIGNED', 'IN_PROGRESS', 'ON_HOLD')`) per eligible team member inside the transaction.
   - Selects the eligible technician with the lowest active count (tie-broken by `joinOrder ASC, technicianId ASC`).
3. **Concurrency Safety:** Protected by row-level locking (`FOR UPDATE`) so 20 parallel ticket-routing requests never corrupt cursor state or violate capacity invariants (`NFR-03`).

---

## 7. Signed Single-Use Satisfaction Survey Design (`FR-2.07`)

1. **Generation on Resolution:**
   - When a ticket transitions to `RESOLVED`, `surveyDispatchQueue` creates a `SatisfactionSurvey` record (`expiresAt = clock.now() + 7 days`).
   - Raw token format: `<surveyId>.<random32BytesHex>.<hmacSha256Signature>` signed using `SURVEY_SIGNING_SECRET`.
   - Database persists **only** `tokenHash = sha256(rawToken)` (`@unique`), never the raw token.
2. **One-Click Rating Endpoint:**
   - `GET /api/v1/surveys/rate?token=...&rating=5` (and `POST /api/v1/surveys/submit` for optional text comment).
   - Verifies HMAC signature in constant time (`crypto.timingSafeEqual`).
   - Executes an atomic conditional update:
     ```sql
     UPDATE satisfaction_surveys
     SET status = 'COMPLETED', rating = $rating, comment = $comment, used_at = $now
     WHERE token_hash = $tokenHash AND status = 'PENDING' AND used_at IS NULL AND expires_at > $now
     ```
   - Returns `200 OK` on first use and appends `TicketEvent(SURVEY_SUBMITTED)`; any replay or expired link returns **`410 Gone` (`ERR_SURVEY_TOKEN_USED_OR_EXPIRED`)**; tampered signatures return **`401 Unauthorized`**.

---

## 8. Phase 2 API Map & Updated RBAC Matrix (`NFR-02`, `NFR-04`)

### 8.1 New `/api/v1` Endpoints (Published to Swagger `/docs`)

| Domain | Endpoints | Auth & Role Scope |
| :--- | :--- | :--- |
| **Business Calendars** | `POST /api/v1/calendars`, `GET /api/v1/calendars`, `GET /api/v1/calendars/:id`, `POST /api/v1/calendars/:id/holidays`, `DELETE /api/v1/calendars/:id/holidays/:holidayId` | `ORGANISATION_ADMIN` (write); `TECHNICIAN` (read) |
| **Site Shutdown Windows** | `GET /api/v1/properties/:propertyId/shutdown-windows`, `POST /api/v1/properties/:propertyId/shutdown-windows`, `DELETE /api/v1/properties/:propertyId/shutdown-windows/:windowId` | `ORGANISATION_ADMIN` (write); `TECHNICIAN` (read) |
| **SLA Policies** | `POST /api/v1/sla-policies`, `GET /api/v1/sla-policies` | `ORGANISATION_ADMIN` (write); `TECHNICIAN` (read) |
| **Technician Teams** | `POST /api/v1/teams`, `GET /api/v1/teams`, `PATCH /api/v1/teams/:id`, `POST /api/v1/teams/:id/members`, `DELETE /api/v1/teams/:id/members/:techId` | `ORGANISATION_ADMIN` (write); `TECHNICIAN` (read) |
| **Routing Rules** | `POST /api/v1/routing-rules`, `GET /api/v1/routing-rules`, `PATCH /api/v1/routing-rules/:id`, `DELETE /api/v1/routing-rules/:id`, `POST /api/v1/routing-rules/dry-run` | `ORGANISATION_ADMIN` only |
| **SLA Analytics** | `GET /api/v1/analytics/sla` (compliance %, avg first response, avg resolution, breach breakdown by property/category, survey CSAT avg) | `ORGANISATION_ADMIN`, `TECHNICIAN` (denied for `RESIDENT`) |
| **Satisfaction Surveys** | `GET /api/v1/surveys/rate` (public signed token), `POST /api/v1/surveys/submit` (public signed token), `GET /api/v1/surveys` (admin list) | Public HMAC token (`rate`/`submit`); `ORGANISATION_ADMIN` (`list`) |
| **Fake Clock (Dev/Test)** | `GET /api/v1/admin/clock`, `POST /api/v1/admin/clock/set`, `POST /api/v1/admin/clock/advance`, `POST /api/v1/admin/clock/reset` | `ORGANISATION_ADMIN` + `ENABLE_FAKE_CLOCK=true` & `NODE_ENV !== 'production'` (`403` in prod) |

Every protected Phase 2 route will have automated `rbacAndOps` tests verifying at least one permitted role and one denied role (`NFR-02`), plus cross-tenant `404` checks (`NFR-01`).

---

## 9. Testing, `k6` Load Test & OWASP ZAP Verification Plan (`NFR-05`, `NFR-07`, `NFR-10`, `AC-2.1`–`AC-2.5`)

1. **Deterministic Fake Clock & SLA Tests (`AC-2.1`, `AC-2.5`):**
   - Test Friday 16:30 ticket creation with 09:00–17:00 calendar + Monday holiday → `resolutionDueAt` lands Tuesday 12:30.
   - Test `ON_HOLD` pause for 6 business hours → resume shifts `resolutionDueAt` forward accurately.
   - Test **Sablewood Cold Storage** per-warehouse shutdown windows (`SW-NORTH` `22:00–02:00` defrost): a ticket raised at `23:00` starts its SLA clock at `02:00`, a ticket spanning a shutdown pauses across the window, and Warehouse B remains unaffected by Warehouse A's shutdown.
2. **Routing, Assignment & Survey Tests:**
   - Dry-run tester produces matching rule trace with zero DB mutations.
   - 20 parallel requests against `ROUND_ROBIN` team maintain monotonic cursor without race corruption (`NFR-03`).
   - Signed survey token succeeds once (`200`), then rejects replay (`410`) and tampered signature (`401`).
3. **Worker Crash & Recovery Test (`AC-2.2`, `NFR-06`):**
   - Integration test + live demo script: enqueue delayed escalation, stop worker process mid-job / advance Fake Clock past due, restart worker, verify `slaRecoverySweepQueue` completes `SLA_BREACHED` + `TICKET_ESCALATED` with zero lost escalations.
4. **Performance (`k6`, `NFR-05`, `AC-2.3`):**
   - `k6` script driving 50 concurrent VUs across `GET /api/v1/tickets`, `GET /api/v1/tickets/:id`, and `GET /api/v1/analytics/sla`, asserting `http_req_duration p(95) < 300ms` and `http_req_failed < 1%`.
5. **Security (`OWASP ZAP`, `NFR-07`, `AC-2.3`):**
   - Run OWASP ZAP baseline scan in CI/staging against the deployed API and attach the HTML/Markdown summary with zero High/Critical alerts to `docs/release-notes.md`.
