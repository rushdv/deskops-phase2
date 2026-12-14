-- CreateEnum
CREATE TYPE "SlaBreachStatus" AS ENUM ('ON_TRACK', 'WARNING', 'BREACHED', 'PAUSED', 'MET');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TicketEventType" ADD VALUE 'SLA_ATTACHED';
ALTER TYPE "TicketEventType" ADD VALUE 'SLA_PAUSED';
ALTER TYPE "TicketEventType" ADD VALUE 'SLA_RESUMED';
ALTER TYPE "TicketEventType" ADD VALUE 'SLA_WARNING';
ALTER TYPE "TicketEventType" ADD VALUE 'SLA_BREACHED';
ALTER TYPE "TicketEventType" ADD VALUE 'TICKET_ESCALATED';
ALTER TYPE "TicketEventType" ADD VALUE 'TICKET_ROUTED';
ALTER TYPE "TicketEventType" ADD VALUE 'SURVEY_SENT';
ALTER TYPE "TicketEventType" ADD VALUE 'SURVEY_SUBMITTED';
ALTER TYPE "TicketEventType" ADD VALUE 'ONCALL_PAGED';

-- AlterTable
ALTER TABLE "properties" ADD COLUMN     "businessCalendarId" TEXT;

-- AlterTable
ALTER TABLE "tickets" ADD COLUMN     "firstRespondedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "business_calendars" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'UTC',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "weeklySchedule" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "business_calendars_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_holidays" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "calendarId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "holidayDate" DATE NOT NULL,
    "isRecurring" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "business_holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "property_shutdown_windows" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "propertyId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "startTime" TEXT NOT NULL,
    "endTime" TEXT NOT NULL,
    "daysOfWeek" INTEGER[] DEFAULT ARRAY[0, 1, 2, 3, 4, 5, 6]::INTEGER[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "property_shutdown_windows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sla_policies" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "propertyId" TEXT,
    "category" TEXT,
    "priority" "TicketPriority" NOT NULL,
    "businessCalendarId" TEXT NOT NULL,
    "firstResponseTargetMinutes" INTEGER NOT NULL,
    "resolutionTargetMinutes" INTEGER NOT NULL,
    "warningThresholdPercent" INTEGER NOT NULL DEFAULT 75,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sla_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_slas" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "policyId" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "firstResponseTargetMins" INTEGER NOT NULL,
    "resolutionTargetMins" INTEGER NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "effectiveStartedAt" TIMESTAMP(3) NOT NULL,
    "firstResponseWarningAt" TIMESTAMP(3),
    "firstResponseDueAt" TIMESTAMP(3) NOT NULL,
    "firstRespondedAt" TIMESTAMP(3),
    "firstResponseStatus" "SlaBreachStatus" NOT NULL DEFAULT 'ON_TRACK',
    "resolutionWarningAt" TIMESTAMP(3),
    "resolutionDueAt" TIMESTAMP(3) NOT NULL,
    "resolvedAt" TIMESTAMP(3),
    "resolutionStatus" "SlaBreachStatus" NOT NULL DEFAULT 'ON_TRACK',
    "pausedAt" TIMESTAMP(3),
    "totalPausedBusinessMins" INTEGER NOT NULL DEFAULT 0,
    "firstResponseWarnJobId" TEXT,
    "firstResponseBreachJobId" TEXT,
    "resolutionWarnJobId" TEXT,
    "resolutionBreachJobId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ticket_slas_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "business_calendars_organisationId_isDefault_idx" ON "business_calendars"("organisationId", "isDefault");

-- CreateIndex
CREATE UNIQUE INDEX "business_calendars_organisationId_name_key" ON "business_calendars"("organisationId", "name");

-- CreateIndex
CREATE INDEX "business_holidays_organisationId_calendarId_idx" ON "business_holidays"("organisationId", "calendarId");

-- CreateIndex
CREATE UNIQUE INDEX "business_holidays_calendarId_holidayDate_key" ON "business_holidays"("calendarId", "holidayDate");

-- CreateIndex
CREATE INDEX "property_shutdown_windows_organisationId_propertyId_isActiv_idx" ON "property_shutdown_windows"("organisationId", "propertyId", "isActive");

-- CreateIndex
CREATE INDEX "sla_policies_organisationId_priority_category_isActive_idx" ON "sla_policies"("organisationId", "priority", "category", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "sla_policies_organisationId_name_key" ON "sla_policies"("organisationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "ticket_slas_ticketId_key" ON "ticket_slas"("ticketId");

-- CreateIndex
CREATE INDEX "ticket_slas_organisationId_firstResponseStatus_firstRespons_idx" ON "ticket_slas"("organisationId", "firstResponseStatus", "firstResponseDueAt");

-- CreateIndex
CREATE INDEX "ticket_slas_organisationId_resolutionStatus_resolutionDueAt_idx" ON "ticket_slas"("organisationId", "resolutionStatus", "resolutionDueAt");

-- CreateIndex
CREATE INDEX "properties_organisationId_businessCalendarId_idx" ON "properties"("organisationId", "businessCalendarId");

-- AddForeignKey
ALTER TABLE "properties" ADD CONSTRAINT "properties_businessCalendarId_fkey" FOREIGN KEY ("businessCalendarId") REFERENCES "business_calendars"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_calendars" ADD CONSTRAINT "business_calendars_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_holidays" ADD CONSTRAINT "business_holidays_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "business_holidays" ADD CONSTRAINT "business_holidays_calendarId_fkey" FOREIGN KEY ("calendarId") REFERENCES "business_calendars"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "property_shutdown_windows" ADD CONSTRAINT "property_shutdown_windows_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "property_shutdown_windows" ADD CONSTRAINT "property_shutdown_windows_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sla_policies" ADD CONSTRAINT "sla_policies_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sla_policies" ADD CONSTRAINT "sla_policies_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "properties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sla_policies" ADD CONSTRAINT "sla_policies_businessCalendarId_fkey" FOREIGN KEY ("businessCalendarId") REFERENCES "business_calendars"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_slas" ADD CONSTRAINT "ticket_slas_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_slas" ADD CONSTRAINT "ticket_slas_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_slas" ADD CONSTRAINT "ticket_slas_policyId_fkey" FOREIGN KEY ("policyId") REFERENCES "sla_policies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
