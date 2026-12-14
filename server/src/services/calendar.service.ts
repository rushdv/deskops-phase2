import { Prisma, TicketPriority } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { TenantContext } from '../types/auth.js';
import { WeeklySchedule } from './slaCalculator.js';

export interface CreateCalendarDTO {
  name: string;
  timezone: string;
  isDefault?: boolean;
  weeklySchedule: WeeklySchedule;
}

export interface CreateHolidayDTO {
  name: string;
  holidayDate: string; // YYYY-MM-DD
  isRecurring?: boolean;
}

export interface CreateShutdownWindowDTO {
  name: string;
  startTime: string; // HH:mm
  endTime: string;   // HH:mm
  daysOfWeek?: number[];
  isActive?: boolean;
}

export interface CreateSlaPolicyDTO {
  name: string;
  propertyId?: string | null;
  category?: string | null;
  priority: TicketPriority;
  businessCalendarId: string;
  firstResponseTargetMinutes: number;
  resolutionTargetMinutes: number;
  warningThresholdPercent?: number;
  isActive?: boolean;
}

/**
 * Tenant-scoped service managing Business Calendars, Holidays,
 * per-warehouse Shutdown Windows (FR-2.08 Sablewood Cold Storage),
 * and SLA Policies (FR-2.01).
 */
export class CalendarService {
  static async listCalendars(tenant: TenantContext) {
    return prisma.businessCalendar.findMany({
      where: { organisationId: tenant.organisationId },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      include: {
        holidays: { orderBy: { holidayDate: 'asc' } },
      },
    });
  }

  static async getCalendarById(tenant: TenantContext, calendarId: string) {
    return prisma.businessCalendar.findFirst({
      where: {
        id: calendarId,
        organisationId: tenant.organisationId,
      },
      include: {
        holidays: { orderBy: { holidayDate: 'asc' } },
      },
    });
  }

  static async createCalendar(tenant: TenantContext, dto: CreateCalendarDTO) {
    return prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.businessCalendar.updateMany({
          where: { organisationId: tenant.organisationId, isDefault: true },
          data: { isDefault: false },
        });
      }

      return tx.businessCalendar.create({
        data: {
          organisationId: tenant.organisationId,
          name: dto.name,
          timezone: dto.timezone,
          isDefault: dto.isDefault ?? false,
          weeklySchedule: dto.weeklySchedule as unknown as Prisma.InputJsonValue,
        },
        include: { holidays: true },
      });
    });
  }

  static async addHoliday(tenant: TenantContext, calendarId: string, dto: CreateHolidayDTO) {
    const calendar = await prisma.businessCalendar.findFirst({
      where: { id: calendarId, organisationId: tenant.organisationId },
    });

    if (!calendar) {
      return null;
    }

    const parsedDate = new Date(`${dto.holidayDate}T00:00:00.000Z`);
    if (Number.isNaN(parsedDate.getTime())) {
      throw new Error('ERR_VALIDATION_FAILED: Invalid holidayDate');
    }

    return prisma.businessHoliday.create({
      data: {
        organisationId: tenant.organisationId,
        calendarId: calendar.id,
        name: dto.name,
        holidayDate: parsedDate,
        isRecurring: dto.isRecurring ?? false,
      },
    });
  }

  static async deleteHoliday(tenant: TenantContext, calendarId: string, holidayId: string) {
    const deleted = await prisma.businessHoliday.deleteMany({
      where: {
        id: holidayId,
        calendarId,
        organisationId: tenant.organisationId,
      },
    });

    return deleted.count > 0;
  }

  static async listShutdownWindows(tenant: TenantContext, propertyId: string) {
    const property = await prisma.property.findFirst({
      where: { id: propertyId, organisationId: tenant.organisationId },
      select: { id: true },
    });

    if (!property) {
      return null;
    }

    return prisma.propertyShutdownWindow.findMany({
      where: {
        organisationId: tenant.organisationId,
        propertyId: property.id,
      },
      orderBy: { startTime: 'asc' },
    });
  }

  static async createShutdownWindow(
    tenant: TenantContext,
    propertyId: string,
    dto: CreateShutdownWindowDTO
  ) {
    const property = await prisma.property.findFirst({
      where: { id: propertyId, organisationId: tenant.organisationId },
      select: { id: true },
    });

    if (!property) {
      return null;
    }

    return prisma.propertyShutdownWindow.create({
      data: {
        organisationId: tenant.organisationId,
        propertyId: property.id,
        name: dto.name,
        startTime: dto.startTime,
        endTime: dto.endTime,
        daysOfWeek: dto.daysOfWeek ?? [0, 1, 2, 3, 4, 5, 6],
        isActive: dto.isActive ?? true,
      },
    });
  }

  static async deleteShutdownWindow(
    tenant: TenantContext,
    propertyId: string,
    windowId: string
  ) {
    const deleted = await prisma.propertyShutdownWindow.deleteMany({
      where: {
        id: windowId,
        propertyId,
        organisationId: tenant.organisationId,
      },
    });

    return deleted.count > 0;
  }

  static async listSlaPolicies(tenant: TenantContext) {
    return prisma.slaPolicy.findMany({
      where: { organisationId: tenant.organisationId },
      orderBy: [{ priority: 'desc' }, { name: 'asc' }],
      include: {
        businessCalendar: { select: { id: true, name: true, timezone: true } },
        property: { select: { id: true, name: true, code: true } },
      },
    });
  }

  static async createSlaPolicy(tenant: TenantContext, dto: CreateSlaPolicyDTO) {
    const calendar = await prisma.businessCalendar.findFirst({
      where: { id: dto.businessCalendarId, organisationId: tenant.organisationId },
      select: { id: true },
    });

    if (!calendar) {
      throw new Error('NOT_FOUND: Business calendar not found in your organisation.');
    }

    if (dto.propertyId) {
      const property = await prisma.property.findFirst({
        where: { id: dto.propertyId, organisationId: tenant.organisationId },
        select: { id: true },
      });
      if (!property) {
        throw new Error('NOT_FOUND: Property not found in your organisation.');
      }
    }

    return prisma.slaPolicy.create({
      data: {
        organisationId: tenant.organisationId,
        name: dto.name,
        propertyId: dto.propertyId ?? null,
        category: dto.category ?? null,
        priority: dto.priority,
        businessCalendarId: calendar.id,
        firstResponseTargetMinutes: dto.firstResponseTargetMinutes,
        resolutionTargetMinutes: dto.resolutionTargetMinutes,
        warningThresholdPercent: dto.warningThresholdPercent ?? 75,
        isActive: dto.isActive ?? true,
      },
      include: {
        businessCalendar: { select: { id: true, name: true, timezone: true } },
        property: { select: { id: true, name: true, code: true } },
      },
    });
  }
}
