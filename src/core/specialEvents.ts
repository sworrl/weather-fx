// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Special events and comprehensive 60-holiday calendar anchored to an IANA timezone
 * (defaults to America/New_York). Supports overlapping holidays simultaneously,
 * U.S. federal/floating rules, astronomical equinoxes/solstices, Gregorian Easter,
 * plus Hebrew, Islamic, Hindu, Buddhist, and Chinese lunisolar observances.
 */

import {
  HANUKKAH_FIRST_EVE,
  HOLIDAY_CATEGORY_LABELS,
  HOLIDAY_DATASET,
  HOLIDAY_MAP,
  addCalendarDays,
  computeAstronomicalSeasonDates,
  computeGoodFriday,
  computeGregorianEaster,
  computeInaugurationDate,
  dateFromUtcDayNumber,
  getHolidaysForYear,
  lastWeekdayOfMonth,
  nthWeekdayOfMonth,
  resolveHolidayDatesForYear,
  utcDayNumber,
  type CalendarDate,
  type HolidayCategory,
  type HolidayDefinition,
  type HolidayMotifKind,
  type HolidayOccurrence,
  type HolidayRuleType,
  type SpecialEventId,
} from './holidayDataset';

export {
  HOLIDAY_CATEGORY_LABELS,
  HOLIDAY_DATASET,
  HOLIDAY_MAP,
  addCalendarDays,
  computeAstronomicalSeasonDates,
  computeGoodFriday,
  computeGregorianEaster,
  computeInaugurationDate,
  dateFromUtcDayNumber,
  getHolidaysForYear,
  lastWeekdayOfMonth,
  nthWeekdayOfMonth,
  resolveHolidayDatesForYear,
  utcDayNumber,
  type CalendarDate,
  type HolidayCategory,
  type HolidayDefinition,
  type HolidayMotifKind,
  type HolidayOccurrence,
  type HolidayRuleType,
  type SpecialEventId,
};

export type HolidayDisplayMode = 'ephemeral' | 'pill' | 'both' | 'off';

export const HOLIDAY_DISPLAY_MODES: readonly HolidayDisplayMode[] = [
  'ephemeral',
  'pill',
  'both',
  'off',
] as const;

export function isValidHolidayDisplayMode(
  value: string | null | undefined,
): value is HolidayDisplayMode {
  return value === 'ephemeral' || value === 'pill' || value === 'both' || value === 'off';
}

export interface SpecialEventInfo {
  id: SpecialEventId;
  label: string;
  shortLabel: string;
  category: HolidayCategory;
  motif: HolidayMotifKind;
  night?: number | undefined;
  accent: string;
  accentSoft: string;
  glow: string;
  sparkRgb: readonly [string, string, string];
  fireworks?: boolean | undefined;
  wintryBoost?: number | undefined;
  dateRule: string;
  established?: string | undefined;
  history: string;
}

export const EVENT_CATALOG: { id: SpecialEventId; label: string; category: HolidayCategory }[] =
  HOLIDAY_DATASET.map((h) => ({
    id: h.id,
    label: h.shortLabel,
    category: h.category,
  }));

export interface ZonedDateParts {
  year: number;
  month: number;
  day: number;
  hour: number;
}

const FMT_CACHE = new Map<string, Intl.DateTimeFormat>();

function getFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = FMT_CACHE.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hour12: false,
    });
    FMT_CACHE.set(timeZone, fmt);
  }
  return fmt;
}

export function getZonedDateParts(now: Date, timeZone = 'America/New_York'): ZonedDateParts {
  const parts = getFormatter(timeZone).formatToParts(now);
  let year = now.getFullYear();
  let month = now.getMonth() + 1;
  let day = now.getDate();
  let hour = now.getHours();
  for (const p of parts) {
    if (p.type === 'year') year = Number(p.value);
    else if (p.type === 'month') month = Number(p.value);
    else if (p.type === 'day') day = Number(p.value);
    else if (p.type === 'hour') hour = Number(p.value) % 24;
  }
  return { year, month, day, hour };
}

function detectHanukkahNight(z: ZonedDateParts): number | null {
  for (const checkYear of [z.year, z.year - 1]) {
    const start = HANUKKAH_FIRST_EVE[checkYear];
    if (!start) continue;
    const diff = utcDayNumber(z.year, z.month, z.day) - utcDayNumber(checkYear, start[0], start[1]);
    if (diff < 0 || diff > 8) continue;
    if (diff === 0) return z.hour >= 16 ? 1 : null;
    if (diff === 8) return z.hour < 18 ? 8 : null;
    return z.hour >= 16 ? diff + 1 : diff;
  }
  return null;
}

function buildEvent(id: SpecialEventId, z: ZonedDateParts, overrideNight?: number): SpecialEventInfo {
  const meta = HOLIDAY_MAP[id];
  const clampNight = (n: number) => Math.max(1, Math.min(8, Math.round(n)));

  if (id === 'hanukkah') {
    const night =
      overrideNight != null && Number.isFinite(overrideNight)
        ? clampNight(overrideNight)
        : (detectHanukkahNight(z) ?? 4);
    return {
      id: 'hanukkah',
      label: `Hanukkah · Night ${night}`,
      shortLabel: `Night ${night}`,
      category: meta.category,
      motif: meta.motif,
      night,
      accent: meta.accent,
      accentSoft: meta.accentSoft,
      glow: meta.glow,
      sparkRgb: meta.sparkRgb,
      wintryBoost: meta.wintryBoost,
      dateRule: meta.dateRule,
      established: meta.established,
      history: meta.history,
    };
  }

  let label = meta.name;
  let shortLabel = meta.shortLabel;
  if (id === 'christmas') {
    const isCoreDay = z.month === 12 && (z.day === 24 || z.day === 25);
    label = isCoreDay ? 'Merry Christmas' : 'Holiday Season';
    shortLabel = isCoreDay ? 'Christmas' : 'Holidays';
  } else if (id === 'newyear') {
    const isEve = z.month === 12 && z.day === 31;
    label = isEve ? "New Year's Eve" : 'Happy New Year';
  }

  return {
    id,
    label,
    shortLabel,
    category: meta.category,
    motif: meta.motif,
    accent: meta.accent,
    accentSoft: meta.accentSoft,
    glow: meta.glow,
    sparkRgb: meta.sparkRgb,
    fireworks: meta.fireworks,
    wintryBoost: meta.wintryBoost,
    dateRule: meta.dateRule,
    established: meta.established,
    history: meta.history,
  };
}

export function isValidSpecialEventId(value: string | null | undefined): value is SpecialEventId {
  return typeof value === 'string' && value in HOLIDAY_MAP;
}

export function parseSpecialEventParam(
  raw: string | null | undefined,
): SpecialEventId[] | 'auto' | 'none' | null {
  if (!raw) return null;
  const s = raw.toLowerCase().trim();
  if (!s) return null;
  if (s === 'none' || s === 'off') return 'none';
  if (s === 'auto') return 'auto';
  const ids: SpecialEventId[] = [];
  for (const part of s.split(',')) {
    const id = part.trim();
    if (isValidSpecialEventId(id) && !ids.includes(id)) {
      ids.push(id);
    }
  }
  return ids.length > 0 ? ids : null;
}

export interface DetectSpecialEventsOptions {
  categories?: readonly HolidayCategory[] | undefined;
}

export function detectSpecialEvents(
  now: Date,
  overrideIds?: SpecialEventId[] | SpecialEventId | 'none' | 'auto' | null,
  overrideNight?: number,
  timeZone = 'America/New_York',
  options?: DetectSpecialEventsOptions,
): SpecialEventInfo[] {
  if (overrideIds === 'none') return [];

  const z = getZonedDateParts(now, timeZone);

  if (Array.isArray(overrideIds)) {
    const unique: SpecialEventId[] = [];
    for (const id of overrideIds) {
      if (isValidSpecialEventId(id) && !unique.includes(id)) unique.push(id);
    }
    if (unique.length > 0) {
      return unique.map((id) => buildEvent(id, z, overrideNight));
    }
  } else if (overrideIds && overrideIds !== 'auto') {
    const parsed = parseSpecialEventParam(overrideIds);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map((id) => buildEvent(id, z, overrideNight));
    }
  }

  const todayNum = utcDayNumber(z.year, z.month, z.day);
  const found: SpecialEventInfo[] = [];
  const allowedCategories = options?.categories;

  const push = (id: SpecialEventId, night?: number) => {
    const meta = HOLIDAY_MAP[id];
    if (!meta) return;
    if (allowedCategories && allowedCategories.length > 0 && !allowedCategories.includes(meta.category)) {
      return;
    }
    if (!found.some((e) => e.id === id)) {
      found.push(buildEvent(id, z, night));
    }
  };

  // Multi-day Hanukkah check uses exact 16:00 sundown window
  const hanukkahNight = detectHanukkahNight(z);
  if (hanukkahNight !== null) {
    push('hanukkah', hanukkahNight);
  }

  // Seasonal holiday season window for Christmas Dec 13-26 (preserves prior ambient window)
  if (z.month === 12 && z.day >= 13 && z.day <= 26) {
    push('christmas');
  }

  // Check resolved dates across z.year and z.year - 1 (captures Dec 26 - Jan 1 Kwanzaa)
  for (const checkYear of [z.year, z.year - 1]) {
    const occurrences = getHolidaysForYear(checkYear, allowedCategories);
    for (const occ of occurrences) {
      const id = occ.holiday.id;
      if (id === 'hanukkah') continue;
      const startNum = utcDayNumber(occ.start.year, occ.start.month, occ.start.day);
      const endNum = utcDayNumber(occ.end.year, occ.end.month, occ.end.day);

      // Lead-in eve windows for flagship US/global dates matching prior behavior
      let windowStart = startNum;
      let windowEnd = endNum;
      if (id === 'thanksgiving') {
        windowStart = startNum - 1;
        windowEnd = endNum + 1;
      } else if (id === 'lunar' || id === 'valentine' || id === 'july4') {
        windowStart = startNum - 1;
      } else if (id === 'halloween') {
        windowStart = startNum - 3;
      }

      if (todayNum >= windowStart && todayNum <= windowEnd) {
        push(id);
      }
    }
  }

  return found;
}

export function detectSpecialEvent(
  now: Date,
  overrideId?: SpecialEventId | 'none' | 'auto' | null,
  overrideNight?: number,
  timeZone = 'America/New_York',
  options?: DetectSpecialEventsOptions,
): SpecialEventInfo | null {
  return detectSpecialEvents(now, overrideId, overrideNight, timeZone, options)[0] ?? null;
}
