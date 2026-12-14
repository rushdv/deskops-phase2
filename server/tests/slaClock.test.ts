import { describe, it, expect, beforeAll, afterEach, afterAll } from 'vitest';
import request from 'supertest';
import app from '../src/app.js';
import { clock } from '../src/lib/clock.js';
import {
  SlaCalendarContext,
  addBusinessMinutes,
  computeSlaMilestones,
  countBusinessMinutesBetween,
  resolveEffectiveStart,
} from '../src/services/slaCalculator.js';

const STANDARD_MON_FRI_UTC: SlaCalendarContext = {
  timezone: 'UTC',
  weeklySchedule: {
    sun: [],
    mon: [{ start: '09:00', end: '17:00' }],
    tue: [{ start: '09:00', end: '17:00' }],
    wed: [{ start: '09:00', end: '17:00' }],
    thu: [{ start: '09:00', end: '17:00' }],
    fri: [{ start: '09:00', end: '17:00' }],
    sat: [],
  },
  holidays: [],
  shutdownWindows: [],
};

const COLD_STORAGE_24X5_WITH_SHUTDOWN = (
  shutdownWindows: SlaCalendarContext['shutdownWindows']
): SlaCalendarContext => ({
  timezone: 'UTC',
  weeklySchedule: {
    sun: [{ start: '00:00', end: '24:00' }],
    mon: [{ start: '00:00', end: '24:00' }],
    tue: [{ start: '00:00', end: '24:00' }],
    wed: [{ start: '00:00', end: '24:00' }],
    thu: [{ start: '00:00', end: '24:00' }],
    fri: [{ start: '00:00', end: '24:00' }],
    sat: [{ start: '00:00', end: '24:00' }],
  },
  holidays: [],
  shutdownWindows,
});

describe('Week 2 TDD — AC-2.1 & FR-2.08: Fake Clock, Business Hours, Holidays & Sablewood Shutdown Windows', () => {
  let adminToken: string;
  let residentToken: string;
  const originalNodeEnv = process.env.NODE_ENV;
  const originalEnableFakeClock = process.env.ENABLE_FAKE_CLOCK;

  beforeAll(async () => {
    const [adminRes, residentRes] = await Promise.all([
      request(app).post('/api/v1/auth/login').send({
        email: 'admin@greenfield.com',
        password: 'Password123!',
      }),
      request(app).post('/api/v1/auth/login').send({
        email: 'resident@greenfield.com',
        password: 'Password123!',
      }),
    ]);

    adminToken = adminRes.body.data.accessToken;
    residentToken = residentRes.body.data.accessToken;
  });

  afterEach(() => {
    clock.reset();
    process.env.NODE_ENV = originalNodeEnv;
    if (originalEnableFakeClock === undefined) {
      delete process.env.ENABLE_FAKE_CLOCK;
    } else {
      process.env.ENABLE_FAKE_CLOCK = originalEnableFakeClock;
    }
  });

  afterAll(() => {
    clock.reset();
  });

  describe('AC-2.1: Business-hours rollover across weekends and holidays', () => {
    it('rolls a Friday 16:30 ticket with 4h (240m) SLA across the weekend to Monday 12:30 UTC', () => {
      clock.set('2026-12-18T16:30:00.000Z'); // Friday 16:30 UTC
      const startedAt = clock.now();

      const milestones = computeSlaMilestones({
        startedAt,
        firstResponseTargetMins: 60,
        resolutionTargetMins: 240,
        warningThresholdPercent: 75,
        calendar: STANDARD_MON_FRI_UTC,
      });

      // 30 mins used on Friday (16:30-17:00), remaining 30 mins first response = Monday 09:30
      expect(milestones.firstResponseDueAt.toISOString()).toBe('2026-12-21T09:30:00.000Z');
      // 75% of 240m = 180m: 30m Fri + 150m Mon => Monday 11:30
      expect(milestones.resolutionWarningAt.toISOString()).toBe('2026-12-21T11:30:00.000Z');
      // 100% of 240m = 240m: 30m Fri + 210m Mon => Monday 12:30
      expect(milestones.resolutionDueAt.toISOString()).toBe('2026-12-21T12:30:00.000Z');
    });

    it('skips a one-off Monday holiday and resolves Friday 16:30 + 4h SLA on Tuesday 12:30 UTC', () => {
      const calendarWithMondayHoliday: SlaCalendarContext = {
        ...STANDARD_MON_FRI_UTC,
        holidays: [{ holidayDate: '2026-12-21', isRecurring: false }],
      };

      const start = new Date('2026-12-18T16:30:00.000Z'); // Friday 16:30 UTC
      const due = addBusinessMinutes(start, 240, calendarWithMondayHoliday);
      expect(due.toISOString()).toBe('2026-12-22T12:30:00.000Z'); // Tuesday 12:30 UTC
    });

    it('respects recurring annual holidays (isRecurring: true) across different years', () => {
      const calendarWithChristmasRecurring: SlaCalendarContext = {
        ...STANDARD_MON_FRI_UTC,
        holidays: [{ holidayDate: '2024-12-25', isRecurring: true }],
      };

      // Thursday 2026-12-24 16:30 UTC -> Friday 2026-12-25 is recurring holiday -> Sat/Sun weekend -> Mon 2026-12-28
      const start = new Date('2026-12-24T16:30:00.000Z');
      const due = addBusinessMinutes(start, 120, calendarWithChristmasRecurring);
      expect(due.toISOString()).toBe('2026-12-28T10:30:00.000Z');
    });

    it('handles non-UTC IANA timezones accurately (Asia/Kolkata UTC+05:30)', () => {
      const istCalendar: SlaCalendarContext = {
        ...STANDARD_MON_FRI_UTC,
        timezone: 'Asia/Kolkata',
      };

      // Friday 2026-12-18 16:30 IST = 11:00 UTC; +2h SLA => 30m Fri + 90m Mon => Monday 10:30 IST = 05:00 UTC
      const start = new Date('2026-12-18T11:00:00.000Z');
      const due = addBusinessMinutes(start, 120, istCalendar);
      expect(due.toISOString()).toBe('2026-12-21T05:00:00.000Z');
    });

    it('counts only active business minutes between two timestamps across weekend + holiday', () => {
      const calendarWithMondayHoliday: SlaCalendarContext = {
        ...STANDARD_MON_FRI_UTC,
        holidays: [{ holidayDate: '2026-12-21', isRecurring: false }],
      };

      const friAfternoon = new Date('2026-12-18T16:00:00.000Z'); // 60m left Friday
      const tueMorning = new Date('2026-12-22T10:30:00.000Z'); // 90m elapsed Tuesday
      const activeMins = countBusinessMinutesBetween(friAfternoon, tueMorning, calendarWithMondayHoliday);
      expect(activeMins).toBe(150);
    });
  });

  describe('FR-2.08 & AC-2.5 (Sablewood Cold Storage): Per-warehouse shutdown windows', () => {
    it('starts the SLA clock at shutdown end when a ticket is raised during a daytime warehouse shutdown', () => {
      const warehouseCalendar: SlaCalendarContext = {
        ...STANDARD_MON_FRI_UTC,
        weeklySchedule: {
          ...STANDARD_MON_FRI_UTC.weeklySchedule,
          mon: [{ start: '08:00', end: '20:00' }],
        },
        shutdownWindows: [{ startTime: '12:00', endTime: '14:00', daysOfWeek: [1] }],
      };

      const raisedDuringShutdown = new Date('2026-12-21T12:30:00.000Z'); // Monday 12:30
      const effectiveStart = resolveEffectiveStart(raisedDuringShutdown, warehouseCalendar);
      expect(effectiveStart.toISOString()).toBe('2026-12-21T14:00:00.000Z');

      const milestones = computeSlaMilestones({
        startedAt: raisedDuringShutdown,
        firstResponseTargetMins: 30,
        resolutionTargetMins: 120,
        calendar: warehouseCalendar,
      });
      expect(milestones.effectiveStartedAt.toISOString()).toBe('2026-12-21T14:00:00.000Z');
      expect(milestones.firstResponseDueAt.toISOString()).toBe('2026-12-21T14:30:00.000Z');
      expect(milestones.resolutionDueAt.toISOString()).toBe('2026-12-21T16:00:00.000Z');
    });

    it('pauses the SLA clock during a warehouse shutdown window and resumes afterward', () => {
      const warehouseCalendar: SlaCalendarContext = {
        ...STANDARD_MON_FRI_UTC,
        weeklySchedule: {
          ...STANDARD_MON_FRI_UTC.weeklySchedule,
          mon: [{ start: '08:00', end: '20:00' }],
        },
        shutdownWindows: [{ startTime: '12:00', endTime: '14:00', daysOfWeek: [1] }],
      };

      // Raised Monday 11:00 with 120m SLA: 60m (11:00-12:00) + pause (12:00-14:00) + 60m (14:00-15:00)
      const start = new Date('2026-12-21T11:00:00.000Z');
      const due = addBusinessMinutes(start, 120, warehouseCalendar);
      expect(due.toISOString()).toBe('2026-12-21T15:00:00.000Z');
    });

    it('handles overnight midnight-crossing cleaning/defrost shutdown windows (22:00-02:00)', () => {
      const defrostCalendar = COLD_STORAGE_24X5_WITH_SHUTDOWN([
        { startTime: '22:00', endTime: '02:00', daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
      ]);

      // Raised during overnight shutdown at 23:00 Mon -> clock starts 02:00 Tue -> +120m = 04:00 Tue
      const duringNightShutdown = new Date('2026-12-21T23:00:00.000Z');
      expect(resolveEffectiveStart(duringNightShutdown, defrostCalendar).toISOString()).toBe(
        '2026-12-22T02:00:00.000Z'
      );
      expect(addBusinessMinutes(duringNightShutdown, 120, defrostCalendar).toISOString()).toBe(
        '2026-12-22T04:00:00.000Z'
      );

      // Raised at 21:00 Mon with 120m SLA -> 60m (21:00-22:00) + pause (22:00-02:00) + 60m (02:00-03:00)
      const beforeNightShutdown = new Date('2026-12-21T21:00:00.000Z');
      expect(addBusinessMinutes(beforeNightShutdown, 120, defrostCalendar).toISOString()).toBe(
        '2026-12-22T03:00:00.000Z'
      );
    });

    it('isolates shutdown windows per warehouse so Warehouse B is unaffected by Warehouse A', () => {
      const warehouseA = COLD_STORAGE_24X5_WITH_SHUTDOWN([{ startTime: '12:00', endTime: '14:00' }]);
      const warehouseB = COLD_STORAGE_24X5_WITH_SHUTDOWN([{ startTime: '15:00', endTime: '17:00' }]);

      const start = new Date('2026-12-21T11:00:00.000Z');
      // Warehouse A pauses 12:00-14:00 => due 15:00
      expect(addBusinessMinutes(start, 120, warehouseA).toISOString()).toBe('2026-12-21T15:00:00.000Z');
      // Warehouse B has no shutdown until 15:00 => due 13:00
      expect(addBusinessMinutes(start, 120, warehouseB).toISOString()).toBe('2026-12-21T13:00:00.000Z');
    });
  });

  describe('ClockProvider & Admin Fake Clock API', () => {
    it('supports set, advance, and reset in unit mode', () => {
      clock.set('2026-12-18T16:30:00.000Z');
      expect(clock.now().toISOString()).toBe('2026-12-18T16:30:00.000Z');

      clock.advance({ hours: 2, minutes: 30 });
      expect(clock.now().toISOString()).toBe('2026-12-18T19:00:00.000Z');

      clock.reset();
      expect(clock.getState().mode).toBe('system');
    });

    it('allows ORGANISATION_ADMIN to control Fake Clock via API and denies RESIDENT (403)', async () => {
      const denied = await request(app)
        .post('/api/v1/admin/clock/set')
        .set('Authorization', `Bearer ${residentToken}`)
        .send({ timestamp: '2026-12-18T16:30:00.000Z' });
      expect(denied.status).toBe(403);

      const setRes = await request(app)
        .post('/api/v1/admin/clock/set')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ timestamp: '2026-12-18T16:30:00.000Z' });
      expect(setRes.status).toBe(200);
      expect(setRes.body.data.mode).toBe('fake');
      expect(setRes.body.data.now).toBe('2026-12-18T16:30:00.000Z');

      const advRes = await request(app)
        .post('/api/v1/admin/clock/advance')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ days: 2, hours: 18 });
      expect(advRes.status).toBe(200);
      expect(advRes.body.data.now).toBe('2026-12-21T10:30:00.000Z');

      const resetRes = await request(app)
        .post('/api/v1/admin/clock/reset')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(resetRes.status).toBe(200);
      expect(resetRes.body.data.mode).toBe('system');
    });

    it('returns 403 ERR_FAKE_CLOCK_DISABLED when NODE_ENV=production', async () => {
      process.env.NODE_ENV = 'production';
      process.env.ENABLE_FAKE_CLOCK = 'false';

      const res = await request(app)
        .post('/api/v1/admin/clock/advance')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ hours: 1 });

      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ERR_FAKE_CLOCK_DISABLED');
    });
  });
});
