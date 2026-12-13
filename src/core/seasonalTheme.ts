import { computeSolarPosition } from './celestialOptics';
import type { PowerLevel } from './frostGenerator';
import type { SpecialEventInfo } from './specialEvents';
import { surfacePowerForCondition, type WeatherCondition } from './weatherCatalog';

/**
 * Pure TypeScript season, time-of-day, condition mapping, and 24-hour tint interpolation.
 */

export type Season = 'spring' | 'summer' | 'fall' | 'winter';
export type TimeSlot = 'pre-dawn' | 'morning' | 'midday' | 'golden' | 'dusk' | 'night';
export type WeatherKind = 'clear' | 'cloudy' | 'rain' | 'snow' | 'storm' | 'fog';
export type WeatherOverride = 'auto' | 'off' | WeatherCondition;

export interface FrostState {
  active: boolean;
  level: number;
  tier: string;
  snowing: boolean;
  windMph: number;
}

export function getSeason(d: Date): Season {
  const m = d.getMonth();
  if (m <= 1 || m === 11) return 'winter';
  if (m <= 4) return 'spring';
  if (m <= 7) return 'summer';
  return 'fall';
}

export function getTimeSlot(d: Date, lat?: number, lon?: number): TimeSlot {
  if (typeof lat === 'number' && typeof lon === 'number' && Number.isFinite(lat) && Number.isFinite(lon)) {
    const sol = computeSolarPosition(d, lat, lon);
    if (sol.elevationDeg < -6) return 'night';
    if (sol.elevationDeg < 6) {
      // Distinguish morning/pre-dawn vs golden/dusk via azimuth (east < 180, west >= 180)
      if (sol.azimuthDeg < 180) return sol.elevationDeg < 0 ? 'pre-dawn' : 'morning';
      return sol.elevationDeg < 0 ? 'dusk' : 'golden';
    }
    if (sol.elevationDeg < 28) {
      return sol.azimuthDeg < 180 ? 'morning' : 'golden';
    }
    return 'midday';
  }
  const h = d.getHours();
  if (h < 5) return 'night';
  if (h < 7) return 'pre-dawn';
  if (h < 11) return 'morning';
  if (h < 15) return 'midday';
  if (h < 18) return 'golden';
  if (h < 21) return 'dusk';
  return 'night';
}

export function classifyWeather(code: number | undefined, precipMm?: number): WeatherKind {
  if (precipMm && precipMm > 0.5) {
    if (code != null && code >= 71 && code <= 86) return 'snow';
    return 'rain';
  }
  if (code == null) return 'clear';
  if (code === 0 || code === 1 || code === 2) return 'clear';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 67) return 'rain';
  if (code >= 71 && code <= 86) return 'snow';
  if (code >= 80 && code <= 82) return 'rain';
  if (code >= 95 && code <= 99) return 'storm';
  return 'clear';
}

export function conditionToKind(c: WeatherCondition): WeatherKind {
  switch (c) {
    case 'rain':
    case 'freezing_rain':
    case 'hurricane':
      return 'rain';
    case 'snow':
    case 'blizzard':
    case 'sleet':
    case 'frost':
      return 'snow';
    case 'storm':
    case 'hail':
    case 'tornado':
      return 'storm';
    case 'fog':
    case 'freezing_fog':
    case 'haze':
    case 'sandstorm':
    case 'wildfire':
    case 'volcanic_ash':
      return 'fog';
    case 'cloudy':
      return 'cloudy';
    default:
      return 'clear';
  }
}

export function computeOverrideSurface(
  condition: WeatherCondition,
  power: PowerLevel,
  intensity?: number,
): { frostPower: 0 | PowerLevel; glazePower: 0 | PowerLevel; frostLevel: number } {
  const tempHint = condition === 'frost' ? 28 : condition === 'freezing_rain' ? 29 : undefined;
  return surfacePowerForCondition(condition, power, tempHint, intensity);
}

export function brandGradient(
  season: Season,
  slot: TimeSlot,
  wx: WeatherKind | WeatherCondition,
  eventInput?: SpecialEventInfo | SpecialEventInfo[] | null,
): { a: string; b: string; accent: string } {
  const events = Array.isArray(eventInput)
    ? eventInput
    : eventInput
      ? [eventInput]
      : [];
  if (events.length >= 2) {
    const first = events[0]!;
    const second = events[1]!;
    return { a: first.accent, b: second.accent, accent: (events[2] ?? first).glow };
  }
  const event = events[0] ?? null;

  if (event?.id === 'hanukkah') return { a: '#7dd3fc', b: '#2563eb', accent: '#f59e0b' };
  if (event?.id === 'christmas' && wx !== 'storm' && wx !== 'hail') {
    return { a: '#34d399', b: '#15803d', accent: '#fb7185' };
  }
  if (event?.id === 'july4') return { a: '#60a5fa', b: '#1d4ed8', accent: '#f87171' };
  if (event?.id === 'halloween') return { a: '#f97316', b: '#7e22ce', accent: '#fbbf24' };

  if (wx === 'storm' || wx === 'hail') return { a: '#64748b', b: '#334155', accent: '#facc15' };
  if (wx === 'tornado') return { a: '#4d7c0f', b: '#1e293b', accent: '#bef264' };
  if (wx === 'hurricane') return { a: '#334155', b: '#0f172a', accent: '#38bdf8' };
  if (wx === 'blizzard') return { a: '#e0f2fe', b: '#1e40af', accent: '#ffffff' };
  if (wx === 'sandstorm') return { a: '#d97706', b: '#78350f', accent: '#fcd34d' };
  if (wx === 'wildfire') return { a: '#ea580c', b: '#7f1d1d', accent: '#fde047' };
  if (wx === 'volcanic_ash') return { a: '#64748b', b: '#1e293b', accent: '#f97316' };
  if (wx === 'freezing_rain' || wx === 'sleet' || wx === 'freezing_fog') {
    return { a: '#bae6fd', b: '#0284c7', accent: '#e0f2fe' };
  }
  if (wx === 'snow' || wx === 'frost') return { a: '#7dd3fc', b: '#1d4ed8', accent: '#e0f2fe' };
  if (wx === 'rain') return { a: '#38bdf8', b: '#0c4a6e', accent: '#bae6fd' };
  if (wx === 'fog') return { a: '#94a3b8', b: '#475569', accent: '#cbd5e1' };
  if (wx === 'haze') return { a: '#fbbf24', b: '#92400e', accent: '#fde68a' };
  if (wx === 'heat') return { a: '#fb923c', b: '#b91c1c', accent: '#fde047' };
  if (wx === 'wind') return { a: '#34d399', b: '#0f766e', accent: '#a7f3d0' };

  if (slot === 'night') return { a: '#a78bfa', b: '#2563eb', accent: '#f59e0b' };
  if (slot === 'pre-dawn') return { a: '#60a5fa', b: '#7c3aed', accent: '#fbbf24' };
  if (slot === 'dusk') return { a: '#c084fc', b: '#7c3aed', accent: '#fbbf24' };
  if (slot === 'golden') return { a: '#f59e0b', b: '#b45309', accent: '#fde68a' };

  switch (season) {
    case 'spring':
      return { a: '#34d399', b: '#15803d', accent: '#f9a8d4' };
    case 'summer':
      return { a: '#22c55e', b: '#15803d', accent: '#fbbf24' };
    case 'fall':
      return { a: '#f59e0b', b: '#b45309', accent: '#ea580c' };
    case 'winter':
      return { a: '#38bdf8', b: '#0369a1', accent: '#7dd3fc' };
  }
}

type Anchor = { hour: number; a: [number, number, number]; b: [number, number, number] };
const TINT_ANCHORS: Anchor[] = [
  { hour: 0, a: [10, 20, 40], b: [26, 31, 60] },
  { hour: 4.5, a: [40, 50, 110], b: [120, 90, 160] },
  { hour: 6.5, a: [249, 168, 122], b: [251, 209, 176] },
  { hour: 8, a: [253, 212, 126], b: [254, 243, 199] },
  { hour: 11, a: [186, 230, 253], b: [254, 243, 199] },
  { hour: 14, a: [254, 215, 170], b: [253, 212, 126] },
  { hour: 17, a: [245, 158, 11], b: [180, 83, 9] },
  { hour: 18.5, a: [249, 115, 22], b: [126, 34, 206] },
  { hour: 20, a: [126, 34, 206], b: [49, 46, 129] },
  { hour: 21.5, a: [49, 46, 129], b: [15, 23, 42] },
  { hour: 24, a: [10, 20, 40], b: [26, 31, 60] },
];

function lerp3(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function rgb([r, g, b]: [number, number, number]): string {
  return `rgb(${r}, ${g}, ${b})`;
}

export function tintGradientForHour(hourF: number): { a: string; b: string } {
  const h = ((hourF % 24) + 24) % 24;
  for (let i = 0; i < TINT_ANCHORS.length - 1; i++) {
    const cur = TINT_ANCHORS[i];
    const nxt = TINT_ANCHORS[i + 1];
    if (!cur || !nxt) continue;
    if (h >= cur.hour && h < nxt.hour) {
      const t = (h - cur.hour) / (nxt.hour - cur.hour);
      return { a: rgb(lerp3(cur.a, nxt.a, t)), b: rgb(lerp3(cur.b, nxt.b, t)) };
    }
  }
  const first = TINT_ANCHORS[0]!;
  return { a: rgb(first.a), b: rgb(first.b) };
}
