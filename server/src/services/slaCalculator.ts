export interface ShiftWindow {
  start: string; // "HH:mm"
  end: string;   // "HH:mm" (supports "24:00")
}

export interface WeeklySchedule {
  sun?: ShiftWindow[];
  mon?: ShiftWindow[];
  tue?: ShiftWindow[];
  wed?: ShiftWindow[];
  thu?: ShiftWindow[];
  fri?: ShiftWindow[];
  sat?: ShiftWindow[];
}

export interface HolidayInput {
  holidayDate: Date | string;
  isRecurring?: boolean;
}

export interface ShutdownWindowInput {
  id?: string;
  name?: string;
  startTime: string; // "HH:mm"
  endTime: string;   // "HH:mm"; if <= startTime, crosses midnight into next day
  daysOfWeek?: number[]; // 0=Sun..6=Sat
  isActive?: boolean;
}

export interface SlaCalendarContext {
  timezone: string;
  weeklySchedule: WeeklySchedule;
  holidays?: HolidayInput[];
  shutdownWindows?: ShutdownWindowInput[];
}

export interface MinuteInterval {
  startMin: number;
  endMin: number;
}

export interface SlaMilestonesResult {
  startedAt: Date;
  effectiveStartedAt: Date;
  firstResponseWarningAt: Date;
  firstResponseDueAt: Date;
  resolutionWarningAt: Date;
  resolutionDueAt: Date;
}

const WEEKDAY_KEYS: Array<keyof WeeklySchedule> = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

const MAX_SCAN_DAYS = 366 * 3;

const parseTimeToMinutes = (hhmm: string): number => {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) {
    throw new Error(`Invalid HH:mm time string: "${hhmm}"`);
  }
  const hours = Number(match[1]);
  const mins = Number(match[2]);
  if (hours === 24 && mins === 0) return 1440;
  if (hours < 0 || hours > 23 || mins < 0 || mins > 59) {
    throw new Error(`Out-of-range HH:mm time string: "${hhmm}"`);
  }
  return hours * 60 + mins;
};

const formatDateParts = (date: Date, timezone: string) => {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }

  const rawHour = Number(map.hour);
  const hour = rawHour === 24 ? 0 : rawHour;
  const minute = Number(map.minute);
  const second = Number(map.second);
  const year = Number(map.year);
  const month = Number(map.month);
  const day = Number(map.day);
  const dayOfWeek = WEEKDAY_MAP[map.weekday] ?? 0;

  return {
    year,
    month,
    day,
    dayOfWeek,
    hour,
    minute,
    second,
    localDateStr: `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
  };
};

const getTimeZoneOffsetMs = (utcMs: number, timezone: string): number => {
  const p = formatDateParts(new Date(utcMs), timezone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second, 0);
  const wholeSecUtc = Math.floor(utcMs / 1000) * 1000;
  return asUtc - wholeSecUtc;
};

const localTimeToUtcMs = (localDateStr: string, minuteOfDay: number, timezone: string): number => {
  const [y, m, d] = localDateStr.split('-').map(Number);
  const hours = Math.floor(minuteOfDay / 60);
  const mins = minuteOfDay % 60;
  const guessUtc = Date.UTC(y, m - 1, d, hours, mins, 0, 0);
  const offset1 = getTimeZoneOffsetMs(guessUtc, timezone);
  const candidate = guessUtc - offset1;
  const offset2 = getTimeZoneOffsetMs(candidate, timezone);
  return guessUtc - offset2;
};

const addDaysToDateStr = (localDateStr: string, days: number): string => {
  const [y, m, d] = localDateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days, 0, 0, 0, 0));
  return dt.toISOString().slice(0, 10);
};

const getDayOfWeekFromDateStr = (localDateStr: string): number => {
  const [y, m, d] = localDateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, 0, 0, 0)).getUTCDay();
};

const toUtcDateStr = (value: Date | string): string => {
  if (typeof value === 'string') {
    return value.slice(0, 10);
  }
  return value.toISOString().slice(0, 10);
};

const isHolidayDate = (localDateStr: string, holidays: HolidayInput[] = []): boolean => {
  const mmDd = localDateStr.slice(5);
  return holidays.some((h) => {
    const hStr = toUtcDateStr(h.holidayDate);
    if (h.isRecurring) {
      return hStr.slice(5) === mmDd;
    }
    return hStr === localDateStr;
  });
};

const mergeIntervals = (intervals: MinuteInterval[]): MinuteInterval[] => {
  if (intervals.length === 0) return [];
  const sorted = [...intervals].sort((a, b) => a.startMin - b.startMin);
  const merged: MinuteInterval[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i += 1) {
    const curr = sorted[i];
    const last = merged[merged.length - 1];
    if (curr.startMin <= last.endMin) {
      last.endMin = Math.max(last.endMin, curr.endMin);
    } else {
      merged.push({ ...curr });
    }
  }
  return merged;
};

const subtractIntervals = (
  baseIntervals: MinuteInterval[],
  blockedIntervals: MinuteInterval[]
): MinuteInterval[] => {
  if (blockedIntervals.length === 0) return baseIntervals;
  let result = [...baseIntervals];

  for (const block of mergeIntervals(blockedIntervals)) {
    const next: MinuteInterval[] = [];
    for (const seg of result) {
      if (block.endMin <= seg.startMin || block.startMin >= seg.endMin) {
        next.push(seg);
      } else {
        if (block.startMin > seg.startMin) {
          next.push({ startMin: seg.startMin, endMin: block.startMin });
        }
        if (block.endMin < seg.endMin) {
          next.push({ startMin: block.endMin, endMin: seg.endMin });
        }
      }
    }
    result = next;
  }

  return result.filter((seg) => seg.endMin > seg.startMin);
};

/**
 * Computes active working minute intervals [0..1440] for a local date (YYYY-MM-DD),
 * excluding holidays and per-warehouse shutdown windows (FR-2.01, FR-2.08).
 */
export const getEffectiveDayIntervals = (
  localDateStr: string,
  context: SlaCalendarContext
): MinuteInterval[] => {
  if (isHolidayDate(localDateStr, context.holidays)) {
    return [];
  }

  const dow = getDayOfWeekFromDateStr(localDateStr);
  const prevDow = (dow + 6) % 7;
  const dayKey = WEEKDAY_KEYS[dow];
  const rawShifts = context.weeklySchedule[dayKey] ?? [];

  const baseIntervals = mergeIntervals(
    rawShifts
      .map((s) => ({
        startMin: parseTimeToMinutes(s.start),
        endMin: parseTimeToMinutes(s.end),
      }))
      .filter((s) => s.endMin > s.startMin)
  );

  if (baseIntervals.length === 0) {
    return [];
  }

  const blocked: MinuteInterval[] = [];
  for (const win of context.shutdownWindows ?? []) {
    if (win.isActive === false) continue;
    const days = win.daysOfWeek && win.daysOfWeek.length > 0 ? win.daysOfWeek : [0, 1, 2, 3, 4, 5, 6];
    const startMin = parseTimeToMinutes(win.startTime);
    const endMin = parseTimeToMinutes(win.endTime);

    if (endMin > startMin) {
      if (days.includes(dow)) {
        blocked.push({ startMin, endMin });
      }
    } else {
      // Overnight shutdown window crossing midnight (e.g., 22:00 -> 02:00)
      if (days.includes(dow) && startMin < 1440) {
        blocked.push({ startMin, endMin: 1440 });
      }
      if (days.includes(prevDow) && endMin > 0) {
        blocked.push({ startMin: 0, endMin });
      }
    }
  }

  return subtractIntervals(baseIntervals, blocked);
};

/**
 * Returns the first active working timestamp >= startUtc.
 * When a ticket is raised during a warehouse shutdown, weekend, or holiday,
 * the SLA clock starts when the site reopens (FR-2.08).
 */
export const resolveEffectiveStart = (startUtc: Date, context: SlaCalendarContext): Date => {
  return addBusinessMinutes(startUtc, 0, context);
};

/**
 * Adds `minutes` of active working time (excluding non-shift hours, weekends,
 * holidays, and per-warehouse shutdown windows) starting from `startUtc`.
 */
export const addBusinessMinutes = (
  startUtc: Date,
  minutes: number,
  context: SlaCalendarContext
): Date => {
  if (minutes < 0 || !Number.isFinite(minutes)) {
    throw new Error('ERR_VALIDATION_FAILED: Business minutes must be a non-negative number.');
  }

  const tz = context.timezone || 'UTC';
  const startParts = formatDateParts(startUtc, tz);
  let currentDateStr = startParts.localDateStr;
  let cursorMs = startUtc.getTime();
  let remainingMs = Math.round(minutes * 60_000);

  for (let dayOffset = 0; dayOffset < MAX_SCAN_DAYS; dayOffset += 1) {
    const intervals = getEffectiveDayIntervals(currentDateStr, context);
    for (const interval of intervals) {
      const intervalStartMs = localTimeToUtcMs(currentDateStr, interval.startMin, tz);
      const intervalEndMs = localTimeToUtcMs(currentDateStr, interval.endMin, tz);
      const effectiveCursor = Math.max(cursorMs, intervalStartMs);

      if (effectiveCursor >= intervalEndMs) {
        continue;
      }

      if (remainingMs === 0) {
        return new Date(effectiveCursor);
      }

      const availableMs = intervalEndMs - effectiveCursor;
      if (remainingMs <= availableMs) {
        return new Date(effectiveCursor + remainingMs);
      }

      remainingMs -= availableMs;
      cursorMs = intervalEndMs;
    }

    currentDateStr = addDaysToDateStr(currentDateStr, 1);
    cursorMs = Math.max(cursorMs, localTimeToUtcMs(currentDateStr, 0, tz));
  }

  throw new Error('Unable to resolve business-hours SLA target within calendar scan horizon (check empty schedule).');
};

/**
 * Counts active business minutes between two UTC timestamps (used for ON_HOLD pause/resume).
 */
export const countBusinessMinutesBetween = (
  startUtc: Date,
  endUtc: Date,
  context: SlaCalendarContext
): number => {
  if (endUtc.getTime() <= startUtc.getTime()) {
    return 0;
  }

  const tz = context.timezone || 'UTC';
  const startDateStr = formatDateParts(startUtc, tz).localDateStr;
  const endDateStr = formatDateParts(endUtc, tz).localDateStr;
  const startMs = startUtc.getTime();
  const endMs = endUtc.getTime();

  let currentDateStr = startDateStr;
  let activeMs = 0;

  for (let i = 0; i < MAX_SCAN_DAYS; i += 1) {
    const intervals = getEffectiveDayIntervals(currentDateStr, context);
    for (const interval of intervals) {
      const intervalStartMs = localTimeToUtcMs(currentDateStr, interval.startMin, tz);
      const intervalEndMs = localTimeToUtcMs(currentDateStr, interval.endMin, tz);
      const overlapStart = Math.max(startMs, intervalStartMs);
      const overlapEnd = Math.min(endMs, intervalEndMs);
      if (overlapEnd > overlapStart) {
        activeMs += overlapEnd - overlapStart;
      }
    }

    if (currentDateStr >= endDateStr) {
      break;
    }
    currentDateStr = addDaysToDateStr(currentDateStr, 1);
  }

  return Math.floor(activeMs / 60_000);
};

/**
 * Computes effective start, 75% warning timestamps, and 100% due timestamps
 * for both first-response and resolution SLA targets.
 */
export const computeSlaMilestones = (params: {
  startedAt: Date;
  firstResponseTargetMins: number;
  resolutionTargetMins: number;
  warningThresholdPercent?: number;
  calendar: SlaCalendarContext;
}): SlaMilestonesResult => {
  const {
    startedAt,
    firstResponseTargetMins,
    resolutionTargetMins,
    warningThresholdPercent = 75,
    calendar,
  } = params;

  const effectiveStartedAt = resolveEffectiveStart(startedAt, calendar);
  const firstResponseWarnMins = Math.max(1, Math.floor((firstResponseTargetMins * warningThresholdPercent) / 100));
  const resolutionWarnMins = Math.max(1, Math.floor((resolutionTargetMins * warningThresholdPercent) / 100));

  return {
    startedAt,
    effectiveStartedAt,
    firstResponseWarningAt: addBusinessMinutes(effectiveStartedAt, firstResponseWarnMins, calendar),
    firstResponseDueAt: addBusinessMinutes(effectiveStartedAt, firstResponseTargetMins, calendar),
    resolutionWarningAt: addBusinessMinutes(effectiveStartedAt, resolutionWarnMins, calendar),
    resolutionDueAt: addBusinessMinutes(effectiveStartedAt, resolutionTargetMins, calendar),
  };
};
