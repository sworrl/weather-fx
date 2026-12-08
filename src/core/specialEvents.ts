/**
 * Special events and holiday calendar anchored to an IANA timezone (defaults to
 * America/New_York). Supports overlapping holidays simultaneously, Thanksgiving
 * (4th Thursday of November), and 2025-2035 lookup tables for Hanukkah and
 * Lunar New Year.
 */

export type SpecialEventId =
  | 'hanukkah'
  | 'christmas'
  | 'newyear'
  | 'lunar'
  | 'valentine'
  | 'stpatricks'
  | 'july4'
  | 'halloween'
  | 'thanksgiving';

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
  night?: number;
  accent: string;
  accentSoft: string;
  glow: string;
  wintryBoost?: number;
}

export const EVENT_CATALOG: { id: SpecialEventId; label: string }[] = [
  { id: 'hanukkah', label: 'Hanukkah' },
  { id: 'christmas', label: 'Christmas' },
  { id: 'newyear', label: 'New Year' },
  { id: 'lunar', label: 'Lunar New Year' },
  { id: 'valentine', label: "Valentine's" },
  { id: 'stpatricks', label: "St. Patrick's" },
  { id: 'july4', label: 'July 4th' },
  { id: 'halloween', label: 'Halloween' },
  { id: 'thanksgiving', label: 'Thanksgiving' },
];

const HANUKKAH_FIRST_EVE: Record<number, [number, number]> = {
  2025: [12, 14],
  2026: [12, 4],
  2027: [12, 24],
  2028: [12, 12],
  2029: [12, 1],
  2030: [12, 20],
  2031: [12, 9],
  2032: [11, 27],
  2033: [12, 16],
  2034: [12, 6],
  2035: [12, 25],
};

const LUNAR_NEW_YEAR: Record<number, [number, number]> = {
  2025: [1, 29],
  2026: [2, 17],
  2027: [2, 6],
  2028: [1, 26],
  2029: [2, 13],
  2030: [2, 3],
  2031: [1, 23],
  2032: [2, 11],
  2033: [1, 31],
  2034: [2, 19],
  2035: [2, 8],
};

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

function utcDayNumber(y: number, m: number, d: number): number {
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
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

function detectThanksgivingWindow(z: ZonedDateParts): boolean {
  if (z.month !== 11) return false;
  const nov1Dow = new Date(Date.UTC(z.year, 10, 1)).getUTCDay();
  const firstThursday = 1 + ((4 - nov1Dow + 7) % 7);
  const fourthThursday = firstThursday + 21;
  return z.day >= fourthThursday - 1 && z.day <= fourthThursday + 1;
}

function buildEvent(id: SpecialEventId, z: ZonedDateParts, overrideNight?: number): SpecialEventInfo {
  const clampNight = (n: number) => Math.max(1, Math.min(8, Math.round(n)));
  switch (id) {
    case 'hanukkah': {
      const night =
        overrideNight != null && Number.isFinite(overrideNight)
          ? clampNight(overrideNight)
          : (detectHanukkahNight(z) ?? 4);
      return {
        id: 'hanukkah',
        label: `Hanukkah · Night ${night}`,
        shortLabel: `Night ${night}`,
        night,
        accent: '#38bdf8',
        accentSoft: 'rgba(56, 189, 248, 0.24)',
        glow: 'rgba(251, 191, 36, 0.40)',
        wintryBoost: 0.32,
      };
    }
    case 'christmas': {
      const isCoreDay = z.month === 12 && (z.day === 24 || z.day === 25);
      return {
        id: 'christmas',
        label: isCoreDay ? 'Merry Christmas' : 'Holiday Season',
        shortLabel: isCoreDay ? 'Christmas' : 'Holidays',
        accent: '#e11d48',
        accentSoft: 'rgba(52, 211, 153, 0.24)',
        glow: 'rgba(251, 191, 36, 0.42)',
        wintryBoost: 0.42,
      };
    }
    case 'newyear': {
      const isEve = z.month === 12 && z.day === 31;
      return {
        id: 'newyear',
        label: isEve ? "New Year's Eve" : 'Happy New Year',
        shortLabel: 'New Year',
        accent: '#fde68a',
        accentSoft: 'rgba(253, 230, 138, 0.24)',
        glow: 'rgba(248, 250, 252, 0.42)',
        wintryBoost: 0.28,
      };
    }
    case 'lunar':
      return {
        id: 'lunar',
        label: 'Lunar New Year',
        shortLabel: 'Lunar New Year',
        accent: '#ef4444',
        accentSoft: 'rgba(239, 68, 68, 0.22)',
        glow: 'rgba(251, 191, 36, 0.44)',
      };
    case 'valentine':
      return {
        id: 'valentine',
        label: "Valentine's Day",
        shortLabel: "Valentine's",
        accent: '#fb7185',
        accentSoft: 'rgba(251, 113, 133, 0.22)',
        glow: 'rgba(253, 230, 138, 0.36)',
      };
    case 'stpatricks':
      return {
        id: 'stpatricks',
        label: "St. Patrick's Day",
        shortLabel: "St. Patrick's",
        accent: '#34d399',
        accentSoft: 'rgba(52, 211, 153, 0.24)',
        glow: 'rgba(212, 167, 70, 0.38)',
      };
    case 'july4':
      return {
        id: 'july4',
        label: 'Independence Day',
        shortLabel: 'July 4th',
        accent: '#60a5fa',
        accentSoft: 'rgba(96, 165, 250, 0.24)',
        glow: 'rgba(239, 68, 68, 0.36)',
      };
    case 'halloween':
      return {
        id: 'halloween',
        label: 'Halloween',
        shortLabel: 'Halloween',
        accent: '#f97316',
        accentSoft: 'rgba(167, 139, 250, 0.24)',
        glow: 'rgba(249, 115, 22, 0.40)',
      };
    case 'thanksgiving':
      return {
        id: 'thanksgiving',
        label: 'Thanksgiving',
        shortLabel: 'Thanksgiving',
        accent: '#f59e0b',
        accentSoft: 'rgba(245, 158, 11, 0.24)',
        glow: 'rgba(217, 119, 6, 0.38)',
      };
  }
}

export function isValidSpecialEventId(value: string | null | undefined): value is SpecialEventId {
  return EVENT_CATALOG.some((e) => e.id === value);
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

export function detectSpecialEvents(
  now: Date,
  overrideIds?: SpecialEventId[] | SpecialEventId | 'none' | 'auto' | null,
  overrideNight?: number,
  timeZone = 'America/New_York',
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

  const found: SpecialEventInfo[] = [];
  const push = (id: SpecialEventId, night?: number) => {
    if (!found.some((e) => e.id === id)) {
      found.push(buildEvent(id, z, night));
    }
  };

  if ((z.month === 12 && z.day === 31) || (z.month === 1 && z.day === 1)) {
    push('newyear');
  }
  if (z.month === 12 && (z.day === 24 || z.day === 25)) {
    push('christmas');
  }
  const hanukkahNight = detectHanukkahNight(z);
  if (hanukkahNight !== null) {
    push('hanukkah', hanukkahNight);
  }
  if (z.month === 12 && z.day >= 13 && z.day <= 26) {
    push('christmas');
  }
  const lny = LUNAR_NEW_YEAR[z.year];
  if (lny) {
    const diff = utcDayNumber(z.year, z.month, z.day) - utcDayNumber(z.year, lny[0], lny[1]);
    if (diff === -1 || diff === 0) {
      push('lunar');
    }
  }
  if (z.month === 2 && (z.day === 13 || z.day === 14)) {
    push('valentine');
  }
  if (z.month === 3 && z.day === 17) {
    push('stpatricks');
  }
  if (z.month === 7 && (z.day === 3 || z.day === 4)) {
    push('july4');
  }
  if (z.month === 10 && z.day >= 28 && z.day <= 31) {
    push('halloween');
  }
  if (detectThanksgivingWindow(z)) {
    push('thanksgiving');
  }

  return found;
}

export function detectSpecialEvent(
  now: Date,
  overrideId?: SpecialEventId | 'none' | 'auto' | null,
  overrideNight?: number,
  timeZone = 'America/New_York',
): SpecialEventInfo | null {
  return detectSpecialEvents(now, overrideId, overrideNight, timeZone)[0] ?? null;
}
