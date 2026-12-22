import {
  PrismaClient,
  RoleName,
  TicketPriority,
  TicketStatus,
  TicketEventType,
  TechTradeSkill,
  AssignmentStrategy,
} from '@prisma/client';

const prisma = new PrismaClient();
// Bcrypt hash for 'Password123!' (cost factor 10)
const DEFAULT_PASSWORD_HASH = '$2b$10$S6BJXy0U0te6T5zB4qd2pO2TtZu/PvZ9MZRh99qfb8gPdGWdJ9c36';

async function main() {
  console.log('[Seed] Starting database seeding for DeskOps...');

  // 1. Roles
  console.log('[Seed] Seeding Roles...');
  const adminRole = await prisma.role.upsert({
    where: { name: RoleName.ORGANISATION_ADMIN },
    update: {},
    create: {
      name: RoleName.ORGANISATION_ADMIN,
      description: 'Organisation Administrator with full tenant access',
    },
  });

  const techRole = await prisma.role.upsert({
    where: { name: RoleName.TECHNICIAN },
    update: {},
    create: {
      name: RoleName.TECHNICIAN,
      description: 'Field service engineer servicing assigned properties and tickets',
    },
  });

  const residentRole = await prisma.role.upsert({
    where: { name: RoleName.RESIDENT },
    update: {},
    create: {
      name: RoleName.RESIDENT,
      description: 'Resident occupant submitting and tracking requests for their unit',
    },
  });

  // 2. Base Organisation (Greenfield Facilities)
  console.log('[Seed] Seeding Greenfield Facilities Organisation...');
  const org = await prisma.organisation.upsert({
    where: { slug: 'greenfield-facilities' },
    update: {},
    create: {
      name: 'Greenfield Facilities',
      slug: 'greenfield-facilities',
      reopenWindowHours: 24,
    },
  });

  // 3. Properties
  console.log('[Seed] Seeding Properties...');
  const propertyA = await prisma.property.upsert({
    where: {
      organisationId_code: {
        organisationId: org.id,
        code: 'GF-HGHTS',
      },
    },
    update: {},
    create: {
      organisationId: org.id,
      name: 'Greenfield Heights',
      code: 'GF-HGHTS',
      address: '100 Maple Avenue, Greenfield, CA',
    },
  });

  const propertyB = await prisma.property.upsert({
    where: {
      organisationId_code: {
        organisationId: org.id,
        code: 'GF-CORP',
      },
    },
    update: {},
    create: {
      organisationId: org.id,
      name: 'Greenfield Corporate Tower',
      code: 'GF-CORP',
      address: '250 Enterprise Boulevard, Greenfield, CA',
    },
  });

  // 4. Units
  console.log('[Seed] Seeding Units...');
  const unit4B = await prisma.unit.upsert({
    where: {
      propertyId_unitNumber: {
        propertyId: propertyA.id,
        unitNumber: 'Apt 4B',
      },
    },
    update: {},
    create: {
      organisationId: org.id,
      propertyId: propertyA.id,
      unitNumber: 'Apt 4B',
      floor: '4',
    },
  });

  const unit101 = await prisma.unit.upsert({
    where: {
      propertyId_unitNumber: {
        propertyId: propertyA.id,
        unitNumber: 'Apt 101',
      },
    },
    update: {},
    create: {
      organisationId: org.id,
      propertyId: propertyA.id,
      unitNumber: 'Apt 101',
      floor: '1',
    },
  });

  const suite200 = await prisma.unit.upsert({
    where: {
      propertyId_unitNumber: {
        propertyId: propertyB.id,
        unitNumber: 'Suite 200',
      },
    },
    update: {},
    create: {
      organisationId: org.id,
      propertyId: propertyB.id,
      unitNumber: 'Suite 200',
      floor: '2',
    },
  });

  // 5. Users (One per role per D-1.2 specification)
  console.log('[Seed] Seeding Users...');
  const defaultPassword = DEFAULT_PASSWORD_HASH;

  // Admin User
  const adminUser = await prisma.user.upsert({
    where: {
      organisationId_email: {
        organisationId: org.id,
        email: 'admin@greenfield.com',
      },
    },
    update: {},
    create: {
      organisationId: org.id,
      email: 'admin@greenfield.com',
      passwordHash: defaultPassword,
      name: 'Alice Admin',
      roleId: adminRole.id,
      isActive: true,
    },
  });

  // Technician User
  const techUser = await prisma.user.upsert({
    where: {
      organisationId_email: {
        organisationId: org.id,
        email: 'tech@greenfield.com',
      },
    },
    update: {},
    create: {
      organisationId: org.id,
      email: 'tech@greenfield.com',
      passwordHash: defaultPassword,
      name: 'Bob Technician',
      roleId: techRole.id,
      isActive: true,
    },
  });

  // Resident User
  const residentUser = await prisma.user.upsert({
    where: {
      organisationId_email: {
        organisationId: org.id,
        email: 'resident@greenfield.com',
      },
    },
    update: {},
    create: {
      organisationId: org.id,
      email: 'resident@greenfield.com',
      passwordHash: defaultPassword,
      name: 'Rachel Resident',
      roleId: residentRole.id,
      isActive: true,
    },
  });

  // 6. Profiles & Coverages
  console.log('[Seed] Seeding Profiles & Technician Coverages...');
  await prisma.residentProfile.upsert({
    where: { userId: residentUser.id },
    update: {},
    create: {
      organisationId: org.id,
      userId: residentUser.id,
      unitId: unit4B.id,
      emergencyContact: '+1-555-0199',
    },
  });

  const techProfile = await prisma.technicianProfile.upsert({
    where: { userId: techUser.id },
    update: {},
    create: {
      organisationId: org.id,
      userId: techUser.id,
      phone: '+1-555-0234',
      maxActiveTickets: 5,
    },
  });

  // Skills
  await prisma.technicianSkill.upsert({
    where: {
      technicianId_skill: {
        technicianId: techProfile.id,
        skill: TechTradeSkill.PLUMBING,
      },
    },
    update: {},
    create: {
      technicianId: techProfile.id,
      skill: TechTradeSkill.PLUMBING,
    },
  });

  await prisma.technicianSkill.upsert({
    where: {
      technicianId_skill: {
        technicianId: techProfile.id,
        skill: TechTradeSkill.HVAC,
      },
    },
    update: {},
    create: {
      technicianId: techProfile.id,
      skill: TechTradeSkill.HVAC,
    },
  });

  await prisma.technicianSkill.upsert({
    where: {
      technicianId_skill: {
        technicianId: techProfile.id,
        skill: TechTradeSkill.HAZARD,
      },
    },
    update: {},
    create: {
      technicianId: techProfile.id,
      skill: TechTradeSkill.HAZARD,
    },
  });

  // Second Technician (without HAZARD skill) for AC-1.5 verification & demo
  const tech2User = await prisma.user.upsert({
    where: {
      organisationId_email: {
        organisationId: org.id,
        email: 'tech2@greenfield.com',
      },
    },
    update: {},
    create: {
      organisationId: org.id,
      email: 'tech2@greenfield.com',
      passwordHash: defaultPassword,
      name: 'Charlie General Tech',
      roleId: techRole.id,
      isActive: true,
    },
  });

  const tech2Profile = await prisma.technicianProfile.upsert({
    where: { userId: tech2User.id },
    update: {},
    create: {
      organisationId: org.id,
      userId: tech2User.id,
      phone: '+1-555-0299',
      maxActiveTickets: 5,
    },
  });

  await prisma.technicianSkill.upsert({
    where: {
      technicianId_skill: {
        technicianId: tech2Profile.id,
        skill: TechTradeSkill.CARPENTRY,
      },
    },
    update: {},
    create: {
      technicianId: tech2Profile.id,
      skill: TechTradeSkill.CARPENTRY,
    },
  });

  // Coverage
  await prisma.propertyTechnicianCoverage.upsert({
    where: {
      technicianId_propertyId: {
        technicianId: techProfile.id,
        propertyId: propertyA.id,
      },
    },
    update: {},
    create: {
      technicianId: techProfile.id,
      propertyId: propertyA.id,
    },
  });

  await prisma.propertyTechnicianCoverage.upsert({
    where: {
      technicianId_propertyId: {
        technicianId: techProfile.id,
        propertyId: propertyB.id,
      },
    },
    update: {},
    create: {
      technicianId: techProfile.id,
      propertyId: propertyB.id,
    },
  });

  // 7. Seed Demonstration Tickets & Event Audits
  console.log('[Seed] Seeding Demonstration Tickets...');
  const ticket1 = await prisma.ticket.upsert({
    where: {
      organisationId_ticketNumber: {
        organisationId: org.id,
        ticketNumber: 'TICK-10024',
      },
    },
    update: {},
    create: {
      organisationId: org.id,
      ticketNumber: 'TICK-10024',
      propertyId: propertyA.id,
      unitId: unit4B.id,
      createdById: residentUser.id,
      title: 'Water leak under kitchen sink',
      description: 'Persistent water leaking beneath the main pipe fitting in the kitchen cabinet.',
      category: 'Plumbing',
      priority: TicketPriority.MEDIUM,
      status: TicketStatus.NEW,
    },
  });

  await prisma.ticketEvent.create({
    data: {
      organisationId: org.id,
      ticketId: ticket1.id,
      actorId: residentUser.id,
      eventType: TicketEventType.STATUS_CHANGE,
      fromStatus: null,
      toStatus: TicketStatus.NEW,
      metadata: { reason: 'Resident initial submission via request portal' },
    },
  });

  const ticket2 = await prisma.ticket.upsert({
    where: {
      organisationId_ticketNumber: {
        organisationId: org.id,
        ticketNumber: 'TICK-10025',
      },
    },
    update: {},
    create: {
      organisationId: org.id,
      ticketNumber: 'TICK-10025',
      propertyId: propertyB.id,
      unitId: suite200.id,
      createdById: adminUser.id,
      assignedTechnicianId: techUser.id,
      title: 'HVAC unit blowing warm air',
      description: 'The second-floor server room temperature is elevating; HVAC compressor not kicking in.',
      category: 'HVAC',
      priority: TicketPriority.HIGH,
      status: TicketStatus.ASSIGNED,
    },
  });

  await prisma.ticketEvent.create({
    data: {
      organisationId: org.id,
      ticketId: ticket2.id,
      actorId: adminUser.id,
      eventType: TicketEventType.ASSIGNMENT,
      fromStatus: TicketStatus.TRIAGED,
      toStatus: TicketStatus.ASSIGNED,
      metadata: {
        assignedTechnicianId: techUser.id,
        assignedTechnicianName: techUser.name,
      },
    },
  });

  // ---------------------------------------------------------------------------
  // Phase 2 Seed Data: Greenfield Business Calendar, Holidays & SLA Policies
  // ---------------------------------------------------------------------------
  console.log('[Seed] Seeding Greenfield Business Calendar & SLA Policies...');
  const gfCalendar = await prisma.businessCalendar.upsert({
    where: {
      organisationId_name: {
        organisationId: org.id,
        name: 'Greenfield Standard Business Hours',
      },
    },
    update: {},
    create: {
      organisationId: org.id,
      name: 'Greenfield Standard Business Hours',
      timezone: 'UTC',
      isDefault: true,
      weeklySchedule: {
        sun: [],
        mon: [{ start: '09:00', end: '17:00' }],
        tue: [{ start: '09:00', end: '17:00' }],
        wed: [{ start: '09:00', end: '17:00' }],
        thu: [{ start: '09:00', end: '17:00' }],
        fri: [{ start: '09:00', end: '17:00' }],
        sat: [],
      },
    },
  });

  await prisma.businessHoliday.upsert({
    where: {
      calendarId_holidayDate: {
        calendarId: gfCalendar.id,
        holidayDate: new Date('2026-12-25T00:00:00.000Z'),
      },
    },
    update: {},
    create: {
      organisationId: org.id,
      calendarId: gfCalendar.id,
      name: 'Christmas Day',
      holidayDate: new Date('2026-12-25T00:00:00.000Z'),
      isRecurring: true,
    },
  });

  const defaultPolicyMatrix: Array<{
    priority: TicketPriority;
    firstResponseTargetMinutes: number;
    resolutionTargetMinutes: number;
  }> = [
    { priority: TicketPriority.URGENT, firstResponseTargetMinutes: 30, resolutionTargetMinutes: 240 },
    { priority: TicketPriority.HIGH, firstResponseTargetMinutes: 60, resolutionTargetMinutes: 480 },
    { priority: TicketPriority.MEDIUM, firstResponseTargetMinutes: 120, resolutionTargetMinutes: 960 },
    { priority: TicketPriority.LOW, firstResponseTargetMinutes: 240, resolutionTargetMinutes: 1440 },
  ];

  for (const entry of defaultPolicyMatrix) {
    await prisma.slaPolicy.upsert({
      where: {
        organisationId_name: {
          organisationId: org.id,
          name: `Greenfield ${entry.priority} SLA`,
        },
      },
      update: {},
      create: {
        organisationId: org.id,
        name: `Greenfield ${entry.priority} SLA`,
        priority: entry.priority,
        businessCalendarId: gfCalendar.id,
        firstResponseTargetMinutes: entry.firstResponseTargetMinutes,
        resolutionTargetMinutes: entry.resolutionTargetMinutes,
        warningThresholdPercent: 75,
      },
    });
  }

  // ---------------------------------------------------------------------------
  // Phase 2 Assigned Client (FR-2.08): Sablewood Cold Storage (Farhan Mistry)
  // ---------------------------------------------------------------------------
  console.log('[Seed] Seeding Sablewood Cold Storage Organisation...');
  const sablewoodOrg = await prisma.organisation.upsert({
    where: { slug: 'sablewood-cold-storage' },
    update: {},
    create: {
      name: 'Sablewood Cold Storage',
      slug: 'sablewood-cold-storage',
      reopenWindowHours: 24,
    },
  });

  const swCalendar = await prisma.businessCalendar.upsert({
    where: {
      organisationId_name: {
        organisationId: sablewoodOrg.id,
        name: 'Sablewood 24x7 Cold Operations',
      },
    },
    update: {},
    create: {
      organisationId: sablewoodOrg.id,
      name: 'Sablewood 24x7 Cold Operations',
      timezone: 'UTC',
      isDefault: true,
      weeklySchedule: {
        sun: [{ start: '00:00', end: '24:00' }],
        mon: [{ start: '00:00', end: '24:00' }],
        tue: [{ start: '00:00', end: '24:00' }],
        wed: [{ start: '00:00', end: '24:00' }],
        thu: [{ start: '00:00', end: '24:00' }],
        fri: [{ start: '00:00', end: '24:00' }],
        sat: [{ start: '00:00', end: '24:00' }],
      },
    },
  });

  await prisma.businessHoliday.upsert({
    where: {
      calendarId_holidayDate: {
        calendarId: swCalendar.id,
        holidayDate: new Date('2026-12-25T00:00:00.000Z'),
      },
    },
    update: {},
    create: {
      organisationId: sablewoodOrg.id,
      calendarId: swCalendar.id,
      name: 'Annual Cold Plant Maintenance Day',
      holidayDate: new Date('2026-12-25T00:00:00.000Z'),
      isRecurring: true,
    },
  });

  const swNorth = await prisma.property.upsert({
    where: {
      organisationId_code: {
        organisationId: sablewoodOrg.id,
        code: 'SW-NORTH',
      },
    },
    update: { businessCalendarId: swCalendar.id },
    create: {
      organisationId: sablewoodOrg.id,
      name: 'Sablewood North Warehouse',
      code: 'SW-NORTH',
      address: '10 Cryo Logistics Way',
      businessCalendarId: swCalendar.id,
    },
  });

  const swSouth = await prisma.property.upsert({
    where: {
      organisationId_code: {
        organisationId: sablewoodOrg.id,
        code: 'SW-SOUTH',
      },
    },
    update: { businessCalendarId: swCalendar.id },
    create: {
      organisationId: sablewoodOrg.id,
      name: 'Sablewood South Warehouse',
      code: 'SW-SOUTH',
      address: '45 Subzero Terminal Rd',
      businessCalendarId: swCalendar.id,
    },
  });

  const swNorthBay = await prisma.unit.upsert({
    where: {
      propertyId_unitNumber: {
        propertyId: swNorth.id,
        unitNumber: 'Bay-N1',
      },
    },
    update: {},
    create: {
      organisationId: sablewoodOrg.id,
      propertyId: swNorth.id,
      unitNumber: 'Bay-N1',
      floor: 'Ground',
    },
  });

  await prisma.unit.upsert({
    where: {
      propertyId_unitNumber: {
        propertyId: swSouth.id,
        unitNumber: 'Bay-S1',
      },
    },
    update: {},
    create: {
      organisationId: sablewoodOrg.id,
      propertyId: swSouth.id,
      unitNumber: 'Bay-S1',
      floor: 'Ground',
    },
  });

  const existingNorthWin = await prisma.propertyShutdownWindow.findFirst({
    where: { organisationId: sablewoodOrg.id, propertyId: swNorth.id, name: 'Nightly Defrost & Cleaning' },
  });
  if (!existingNorthWin) {
    await prisma.propertyShutdownWindow.create({
      data: {
        organisationId: sablewoodOrg.id,
        propertyId: swNorth.id,
        name: 'Nightly Defrost & Cleaning',
        startTime: '22:00',
        endTime: '02:00',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        isActive: true,
      },
    });
  }

  const existingSouthWin = await prisma.propertyShutdownWindow.findFirst({
    where: { organisationId: sablewoodOrg.id, propertyId: swSouth.id, name: 'Early-Morning Blast Chiller Defrost' },
  });
  if (!existingSouthWin) {
    await prisma.propertyShutdownWindow.create({
      data: {
        organisationId: sablewoodOrg.id,
        propertyId: swSouth.id,
        name: 'Early-Morning Blast Chiller Defrost',
        startTime: '01:00',
        endTime: '04:00',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        isActive: true,
      },
    });
  }

  for (const entry of defaultPolicyMatrix) {
    await prisma.slaPolicy.upsert({
      where: {
        organisationId_name: {
          organisationId: sablewoodOrg.id,
          name: `Sablewood ${entry.priority} SLA`,
        },
      },
      update: {},
      create: {
        organisationId: sablewoodOrg.id,
        name: `Sablewood ${entry.priority} SLA`,
        priority: entry.priority,
        businessCalendarId: swCalendar.id,
        firstResponseTargetMinutes: entry.firstResponseTargetMinutes,
        resolutionTargetMinutes: entry.resolutionTargetMinutes,
        warningThresholdPercent: 75,
      },
    });
  }

  await prisma.user.upsert({
    where: {
      organisationId_email: {
        organisationId: sablewoodOrg.id,
        email: 'admin@sablewood.com',
      },
    },
    update: {},
    create: {
      organisationId: sablewoodOrg.id,
      email: 'admin@sablewood.com',
      passwordHash: DEFAULT_PASSWORD_HASH,
      name: 'Farhan Mistry',
      roleId: adminRole.id,
    },
  });

  const swTech = await prisma.user.upsert({
    where: {
      organisationId_email: {
        organisationId: sablewoodOrg.id,
        email: 'tech@sablewood.com',
      },
    },
    update: {},
    create: {
      organisationId: sablewoodOrg.id,
      email: 'tech@sablewood.com',
      passwordHash: DEFAULT_PASSWORD_HASH,
      name: 'Rohan Refrigeration Tech',
      roleId: techRole.id,
    },
  });

  await prisma.technicianProfile.upsert({
    where: { userId: swTech.id },
    update: {},
    create: {
      organisationId: sablewoodOrg.id,
      userId: swTech.id,
      phone: '+1-555-0201',
      maxActiveTickets: 6,
      skills: {
        create: [{ skill: TechTradeSkill.HVAC }, { skill: TechTradeSkill.ELECTRICAL }],
      },
      coverages: {
        create: [{ propertyId: swNorth.id }, { propertyId: swSouth.id }],
      },
    },
  });

  const swResident = await prisma.user.upsert({
    where: {
      organisationId_email: {
        organisationId: sablewoodOrg.id,
        email: 'resident@sablewood.com',
      },
    },
    update: {},
    create: {
      organisationId: sablewoodOrg.id,
      email: 'resident@sablewood.com',
      passwordHash: DEFAULT_PASSWORD_HASH,
      name: 'Meera Warehouse Supervisor',
      roleId: residentRole.id,
    },
  });

  await prisma.residentProfile.upsert({
    where: { userId: swResident.id },
    update: {},
    create: {
      organisationId: sablewoodOrg.id,
      userId: swResident.id,
      unitId: swNorthBay.id,
    },
  });

  // ---------------------------------------------------------------------------
  // Week 3 Seed Data: Technician Teams & Declarative JSON Routing Rules
  // ---------------------------------------------------------------------------
  console.log('[Seed] Seeding Technician Teams & Routing Rules...');
  const gfPlumbingTeam = await prisma.technicianTeam.upsert({
    where: {
      organisationId_slug: {
        organisationId: org.id,
        slug: 'plumbing-response',
      },
    },
    update: {},
    create: {
      organisationId: org.id,
      name: 'Plumbing Response Team',
      slug: 'plumbing-response',
      assignmentStrategy: AssignmentStrategy.ROUND_ROBIN,
      roundRobinCursor: 0,
      isActive: true,
    },
  });

  const gfGeneralTeam = await prisma.technicianTeam.upsert({
    where: {
      organisationId_slug: {
        organisationId: org.id,
        slug: 'general-ops',
      },
    },
    update: {},
    create: {
      organisationId: org.id,
      name: 'General Operations Team',
      slug: 'general-ops',
      assignmentStrategy: AssignmentStrategy.LEAST_LOADED,
      roundRobinCursor: 0,
      isActive: true,
    },
  });

  for (const [teamId, techList] of [
    [gfPlumbingTeam.id, [techProfile.id, tech2Profile.id]],
    [gfGeneralTeam.id, [techProfile.id, tech2Profile.id]],
  ] as Array<[string, string[]]>) {
    for (let idx = 0; idx < techList.length; idx += 1) {
      await prisma.technicianTeamMember.upsert({
        where: {
          teamId_technicianId: {
            teamId,
            technicianId: techList[idx],
          },
        },
        update: {},
        create: {
          organisationId: org.id,
          teamId,
          technicianId: techList[idx],
          joinOrder: idx,
        },
      });
    }
  }

  // Non-intrusive demo rule scoped to GF-CORP so Phase 1 GF-HGHTS tests stay unaffected
  await prisma.routingRule.upsert({
    where: {
      organisationId_name: {
        organisationId: org.id,
        name: 'Corporate Tower Plumbing Priority',
      },
    },
    update: {},
    create: {
      organisationId: org.id,
      name: 'Corporate Tower Plumbing Priority',
      description: 'Route GF-CORP plumbing requests to Plumbing Response Team with HIGH priority.',
      priority: 20,
      isActive: true,
      conditionsJson: {
        match: 'ALL',
        clauses: [
          { field: 'category', operator: 'EQUALS', value: 'Plumbing' },
          { field: 'propertyCode', operator: 'EQUALS', value: 'GF-CORP' },
        ],
      },
      actionsJson: {
        assignTeamSlug: 'plumbing-response',
        assignmentStrategy: 'ROUND_ROBIN',
        setPriority: 'HIGH',
        autoAssign: false,
        stopProcessing: true,
      },
    },
  });

  const swTechProfile = await prisma.technicianProfile.findUniqueOrThrow({
    where: { userId: swTech.id },
  });

  const swColdTeam = await prisma.technicianTeam.upsert({
    where: {
      organisationId_slug: {
        organisationId: sablewoodOrg.id,
        slug: 'cold-chain-engineers',
      },
    },
    update: {},
    create: {
      organisationId: sablewoodOrg.id,
      name: 'Cold Chain Engineers',
      slug: 'cold-chain-engineers',
      assignmentStrategy: AssignmentStrategy.LEAST_LOADED,
      roundRobinCursor: 0,
      isActive: true,
    },
  });

  await prisma.technicianTeamMember.upsert({
    where: {
      teamId_technicianId: {
        teamId: swColdTeam.id,
        technicianId: swTechProfile.id,
      },
    },
    update: {},
    create: {
      organisationId: sablewoodOrg.id,
      teamId: swColdTeam.id,
      technicianId: swTechProfile.id,
      joinOrder: 0,
    },
  });

  await prisma.routingRule.upsert({
    where: {
      organisationId_name: {
        organisationId: sablewoodOrg.id,
        name: 'Sablewood North Refrigeration Urgent',
      },
    },
    update: {},
    create: {
      organisationId: sablewoodOrg.id,
      name: 'Sablewood North Refrigeration Urgent',
      description: 'Route SW-NORTH HVAC alerts to Cold Chain Engineers while keeping defrost shutdown pauses.',
      priority: 10,
      isActive: true,
      conditionsJson: {
        match: 'ALL',
        clauses: [
          { field: 'propertyCode', operator: 'EQUALS', value: 'SW-NORTH' },
          { field: 'category', operator: 'EQUALS', value: 'HVAC' },
        ],
      },
      actionsJson: {
        assignTeamSlug: 'cold-chain-engineers',
        assignmentStrategy: 'LEAST_LOADED',
        setPriority: 'URGENT',
        autoAssign: false,
        stopProcessing: true,
      },
    },
  });

  console.log('[Seed] Seeding completed successfully!');
  console.log('[Seed] Credentials for Demonstration:');
  console.log('   Greenfield Admin:      admin@greenfield.com     / Password123!');
  console.log('   Greenfield Technician: tech@greenfield.com      / Password123!');
  console.log('   Greenfield Resident:   resident@greenfield.com  / Password123!');
  console.log('   Sablewood Admin:       admin@sablewood.com      / Password123!');
  console.log('   Sablewood Technician:  tech@sablewood.com       / Password123!');
  console.log('   Sablewood Resident:    resident@sablewood.com   / Password123!');
}

main()
  .catch((e) => {
    console.error('[Seed Error]:', e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
