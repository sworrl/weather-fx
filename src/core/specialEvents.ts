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

export interface SeasonalHolidayCluster {
  id: string;
  label: string;
  relationNote: string;
  members: readonly SpecialEventId[];
}

export const SEASONAL_HOLIDAY_CLUSTERS: readonly SeasonalHolidayCluster[] = [
  {
    id: 'winter_lights',
    label: 'Winter Festival & Solstice Season',
    relationNote: 'Shares winter light & holiday season',
    members: [
      'hanukkah',
      'human_rights_day',
      'winter_solstice',
      'christmas_eve',
      'christmas',
      'kwanzaa',
      'boxing_day',
      'new_years_eve',
      'newyear',
      'epiphany',
      'orthodox_christmas',
    ],
  },
  {
    id: 'spring_renewal',
    label: 'Spring Renewal & Equinox Season',
    relationNote: 'Shares spring renewal season',
    members: ['vernal_equinox', 'holi', 'nowruz', 'passover', 'good_friday', 'easter', 'vesak', 'earth_day'],
  },
  {
    id: 'summer_solstice',
    label: 'Mid-Summer & Civic Season',
    relationNote: 'Shares summer celebration season',
    members: ['summer_solstice', 'juneteenth', 'canada_day', 'july4', 'bastille_day'],
  },
  {
    id: 'autumn_harvest',
    label: 'Autumn Harvest & Festival of Lights',
    relationNote: 'Shares autumn harvest & festival season',
    members: [
      'autumnal_equinox',
      'rosh_hashanah',
      'yom_kippur',
      'halloween',
      'dia_de_los_muertos',
      'diwali',
      'guy_fawkes_night',
      'thanksgiving',
    ],
  },
  {
    id: 'lunar_winter',
    label: 'Late Winter Observances',
    relationNote: 'Shares late winter season',
    members: ['lunar', 'groundhog_day', 'valentine', 'presidents_day', 'stpatricks'],
  },
  {
    id: 'ramadan_eid',
    label: 'Ramadan & Eid Season',
    relationNote: 'Part of Ramadan & Eid cycle',
    members: ['ramadan', 'eid_al_fitr', 'eid_al_adha'],
  },
];

export interface UpcomingHolidayInfo {
  event: SpecialEventInfo;
  startDate: CalendarDate;
  endDate: CalendarDate;
  daysUntil: number;
  isRelatedToActive: boolean;
  relationNote?: string | undefined;
}

export interface HolidayContext {
  active: SpecialEventInfo[];
  upcoming: UpcomingHolidayInfo[];
  related: UpcomingHolidayInfo[];
  seasonLabel: string;
}

export interface DetectHolidayContextOptions extends DetectSpecialEventsOptions {
  lookaheadDays?: number | undefined;
  maxUpcoming?: number | undefined;
}

function buildUpcomingEventInfo(id: SpecialEventId): SpecialEventInfo {
  const meta = HOLIDAY_MAP[id];
  return {
    id,
    label: id === 'hanukkah' ? 'Hanukkah' : meta.name,
    shortLabel: meta.shortLabel,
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

function findClusterForId(id: SpecialEventId): SeasonalHolidayCluster | null {
  for (const cluster of SEASONAL_HOLIDAY_CLUSTERS) {
    if (cluster.members.includes(id)) return cluster;
  }
  return null;
}

export function detectHolidayContext(
  now: Date,
  overrideIds?: SpecialEventId[] | SpecialEventId | 'none' | 'auto' | null,
  overrideNight?: number,
  timeZone = 'America/New_York',
  options?: DetectHolidayContextOptions,
): HolidayContext {
  const active = detectSpecialEvents(now, overrideIds, overrideNight, timeZone, options);
  if (overrideIds === 'none') {
    return {
      active: [],
      upcoming: [],
      related: [],
      seasonLabel: '',
    };
  }

  const z = getZonedDateParts(now, timeZone);
  const todayNum = utcDayNumber(z.year, z.month, z.day);
  const lookaheadDays = Math.max(7, Math.min(90, options?.lookaheadDays ?? 28));
  const maxUpcoming = Math.max(1, Math.min(16, options?.maxUpcoming ?? 8));
  const allowedCategories = options?.categories;

  const activeIds = new Set(active.map((ev) => ev.id));
  const activeClusters = new Set<SeasonalHolidayCluster>();
  for (const ev of active) {
    const cluster = findClusterForId(ev.id);
    if (cluster) activeClusters.add(cluster);
  }

  const seenUpcoming = new Set<SpecialEventId>();
  const upcomingAll: UpcomingHolidayInfo[] = [];

  for (const checkYear of [z.year, z.year + 1]) {
    const occurrences = getHolidaysForYear(checkYear, allowedCategories);
    for (const occ of occurrences) {
      const id = occ.holiday.id;
      if (activeIds.has(id) || seenUpcoming.has(id)) continue;
      const startNum = utcDayNumber(occ.start.year, occ.start.month, occ.start.day);
      const daysUntil = startNum - todayNum;
      if (daysUntil <= 0 || daysUntil > lookaheadDays) continue;

      seenUpcoming.add(id);
      const occCluster = findClusterForId(id);
      let isRelatedToActive = false;
      let relationNote: string | undefined;

      if (occCluster && activeClusters.has(occCluster)) {
        isRelatedToActive = true;
        relationNote = occCluster.relationNote;
      } else if (active.length > 0 && daysUntil <= 10) {
        isRelatedToActive = true;
        relationNote = daysUntil === 1 ? 'Tomorrow' : `In ${daysUntil} days`;
      } else if (occCluster) {
        relationNote = occCluster.label;
      }

      upcomingAll.push({
        event: buildUpcomingEventInfo(id),
        startDate: occ.start,
        endDate: occ.end,
        daysUntil,
        isRelatedToActive,
        relationNote,
      });
    }
  }

  upcomingAll.sort((a, b) => {
    if (a.daysUntil !== b.daysUntil) return a.daysUntil - b.daysUntil;
    if (a.isRelatedToActive !== b.isRelatedToActive) return a.isRelatedToActive ? -1 : 1;
    return a.event.label.localeCompare(b.event.label);
  });

  const upcoming = upcomingAll.slice(0, maxUpcoming);
  const related = upcomingAll.filter((u) => u.isRelatedToActive).slice(0, maxUpcoming);

  let seasonLabel = '';
  const firstActiveCluster = activeClusters.values().next().value as SeasonalHolidayCluster | undefined;
  if (firstActiveCluster) {
    seasonLabel = firstActiveCluster.label;
  } else if (upcoming[0]) {
    const upCluster = findClusterForId(upcoming[0].event.id);
    seasonLabel = upCluster ? upCluster.label : 'Upcoming Observances';
  }

  return {
    active,
    upcoming,
    related,
    seasonLabel,
  };
}
