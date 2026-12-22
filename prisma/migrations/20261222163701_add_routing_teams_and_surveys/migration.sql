-- CreateEnum
CREATE TYPE "AssignmentStrategy" AS ENUM ('ROUND_ROBIN', 'LEAST_LOADED');

-- CreateEnum
CREATE TYPE "SurveyStatus" AS ENUM ('PENDING', 'COMPLETED', 'EXPIRED');

-- AlterTable
ALTER TABLE "tickets" ADD COLUMN     "matchedRuleId" TEXT,
ADD COLUMN     "teamId" TEXT;

-- CreateTable
CREATE TABLE "technician_teams" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "assignmentStrategy" "AssignmentStrategy" NOT NULL DEFAULT 'ROUND_ROBIN',
    "roundRobinCursor" INTEGER NOT NULL DEFAULT 0,
    "onCallTechnicianId" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "technician_teams_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "technician_team_members" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "teamId" TEXT NOT NULL,
    "technicianId" TEXT NOT NULL,
    "joinOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "technician_team_members_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "routing_rules" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "priority" INTEGER NOT NULL DEFAULT 100,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "conditionsJson" JSONB NOT NULL,
    "actionsJson" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "routing_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "satisfaction_surveys" (
    "id" TEXT NOT NULL,
    "organisationId" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "residentId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "status" "SurveyStatus" NOT NULL DEFAULT 'PENDING',
    "rating" INTEGER,
    "comment" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "satisfaction_surveys_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "technician_teams_organisationId_isActive_idx" ON "technician_teams"("organisationId", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "technician_teams_organisationId_slug_key" ON "technician_teams"("organisationId", "slug");

-- CreateIndex
CREATE INDEX "technician_team_members_organisationId_teamId_idx" ON "technician_team_members"("organisationId", "teamId");

-- CreateIndex
CREATE UNIQUE INDEX "technician_team_members_teamId_technicianId_key" ON "technician_team_members"("teamId", "technicianId");

-- CreateIndex
CREATE INDEX "routing_rules_organisationId_isActive_priority_idx" ON "routing_rules"("organisationId", "isActive", "priority");

-- CreateIndex
CREATE UNIQUE INDEX "routing_rules_organisationId_name_key" ON "routing_rules"("organisationId", "name");

-- CreateIndex
CREATE UNIQUE INDEX "satisfaction_surveys_ticketId_key" ON "satisfaction_surveys"("ticketId");

-- CreateIndex
CREATE UNIQUE INDEX "satisfaction_surveys_tokenHash_key" ON "satisfaction_surveys"("tokenHash");

-- CreateIndex
CREATE INDEX "satisfaction_surveys_organisationId_status_idx" ON "satisfaction_surveys"("organisationId", "status");

-- CreateIndex
CREATE INDEX "tickets_teamId_idx" ON "tickets"("teamId");

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "technician_teams"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_matchedRuleId_fkey" FOREIGN KEY ("matchedRuleId") REFERENCES "routing_rules"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technician_teams" ADD CONSTRAINT "technician_teams_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technician_team_members" ADD CONSTRAINT "technician_team_members_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technician_team_members" ADD CONSTRAINT "technician_team_members_teamId_fkey" FOREIGN KEY ("teamId") REFERENCES "technician_teams"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "technician_team_members" ADD CONSTRAINT "technician_team_members_technicianId_fkey" FOREIGN KEY ("technicianId") REFERENCES "technician_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "routing_rules" ADD CONSTRAINT "routing_rules_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "satisfaction_surveys" ADD CONSTRAINT "satisfaction_surveys_organisationId_fkey" FOREIGN KEY ("organisationId") REFERENCES "organisations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "satisfaction_surveys" ADD CONSTRAINT "satisfaction_surveys_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "tickets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

