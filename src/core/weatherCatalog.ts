import type { PowerLevel } from './frostGenerator';
import type { SpecialEventInfo } from './specialEvents';

/**
 * Full 4-season atmospheric condition taxonomy (14 conditions x 4 power levels)
 * with WMO weather code, precipitation, wind, temperature, and humidity mapping.
 */

export type WeatherCondition =
  | 'clear'
  | 'cloudy'
  | 'fog'
  | 'freezing_fog'
  | 'frost'
  | 'rain'
  | 'freezing_rain'
  | 'sleet'
  | 'snow'
  | 'storm'
  | 'hail'
  | 'wind'
  | 'heat'
  | 'haze';

export interface ConditionMeta {
  id: WeatherCondition;
  shortLabel: string;
  label: string;
  tiers: readonly [string, string, string, string];
  nightTiers?: readonly [string, string, string, string];
}

export const WEATHER_CATALOG: readonly ConditionMeta[] = [
  {
    id: 'clear',
    shortLabel: 'Clear',
    label: 'Clear Sky',
    tiers: ['Calm', 'Bright', 'Radiant', 'Blazing'],
    nightTiers: ['Clear', 'Crisp Night', 'Starry', 'Moonlit'],
  },
  {
    id: 'cloudy',
    shortLabel: 'Cloudy',
    label: 'Cloud Deck',
    tiers: ['Partly Cloudy', 'Mostly Cloudy', 'Overcast', 'Heavy Gray'],
  },
  {
    id: 'fog',
    shortLabel: 'Fog',
    label: 'Valley Fog',
    tiers: ['River Mist', 'Patchy Fog', 'Dense Fog', 'Valley Whiteout'],
  },
  {
    id: 'freezing_fog',
    shortLabel: 'Frz Fog',
    label: 'Freezing Rime Fog',
    tiers: ['Light Rime', 'Frost Mist', 'Heavy Rime', 'Hoarfrost Fog'],
  },
  {
    id: 'frost',
    shortLabel: 'Frost',
    label: 'Frost & Freeze',
    tiers: ['Light Chill', 'Crisp Frost', 'Hard Freeze', 'Arctic Freeze'],
  },
  {
    id: 'rain',
    shortLabel: 'Rain',
    label: 'Rain',
    tiers: ['Light Drizzle', 'Steady Rain', 'Heavy Rain', 'Downpour'],
  },
  {
    id: 'freezing_rain',
    shortLabel: 'Ice',
    label: 'Freezing Rain & Glaze',
    tiers: ['Freezing Drizzle', 'Glaze Rain', 'Ice Storm', 'Severe Glaze'],
  },
  {
    id: 'sleet',
    shortLabel: 'Sleet',
    label: 'Sleet & Ice Pellets',
    tiers: ['Light Pellets', 'Sleet Mix', 'Heavy Sleet', 'Wintry Mix'],
  },
  {
    id: 'snow',
    shortLabel: 'Snow',
    label: 'Snow',
    tiers: ['Flurries', 'Steady Snow', 'Heavy Lake-Effect', 'Blizzard'],
  },
  {
    id: 'storm',
    shortLabel: 'Storm',
    label: 'Thunderstorm',
    tiers: ['Isolated Cell', 'Thunderstorm', 'Squall Line', 'Severe Storm'],
  },
  {
    id: 'hail',
    shortLabel: 'Hail',
    label: 'Hail Squall',
    tiers: ['Pea Hail', 'Marble Hail', 'Quarter Hail', 'Severe Hail'],
  },
  {
    id: 'wind',
    shortLabel: 'Wind',
    label: 'High Wind',
    tiers: ['Breezy', 'Windy', 'Strong Gusts', 'Damaging Gale'],
  },
  {
    id: 'heat',
    shortLabel: 'Heat',
    label: 'Summer Heat',
    tiers: ['Warm Muggy', 'Sticky Heat', 'Heat Advisory', 'Excessive Heat'],
  },
  {
    id: 'haze',
    shortLabel: 'Haze',
    label: 'Valley Haze & Smoke',
    tiers: ['Light Inversion', 'Summer Haze', 'Smoke Haze', 'Air Alert'],
  },
] as const;

export const CONDITION_MAP: Record<WeatherCondition, ConditionMeta> = Object.fromEntries(
  WEATHER_CATALOG.map((c) => [c.id, c]),
) as Record<WeatherCondition, ConditionMeta>;

export function isValidWeatherCondition(v: string | null | undefined): v is WeatherCondition {
  return typeof v === 'string' && v in CONDITION_MAP;
}

export function getTierLabel(condition: WeatherCondition, power: PowerLevel, isDay = true): string {
  const meta = CONDITION_MAP[condition];
  if (!isDay && meta.nightTiers) {
    return meta.nightTiers[power - 1] ?? meta.label;
  }
  return meta.tiers[power - 1] ?? meta.label;
}

export interface TelemetrySample {
  available: boolean;
  tempF?: number | undefined;
  feelsF?: number | undefined;
  windMph?: number | undefined;
  windGustsMph?: number | undefined;
  precipMm?: number | undefined;
  snowfallCm?: number | undefined;
  rainMm?: number | undefined;
  showersMm?: number | undefined;
  cloudCover?: number | undefined;
  humidity?: number | undefined;
  code?: number | undefined;
  isDay?: boolean | undefined;
}

export interface DerivedWeatherState {
  condition: WeatherCondition;
  power: PowerLevel;
  frostPower: 0 | PowerLevel;
  glazePower: 0 | PowerLevel;
  frostLevel: number;
  windMph: number;
  tierLabel: string;
}

function clampPower(n: number): PowerLevel {
  if (n <= 1) return 1;
  if (n === 2) return 2;
  if (n === 3) return 3;
  return 4;
}

export function surfacePowerForCondition(
  condition: WeatherCondition,
  power: PowerLevel,
  tempF?: number,
): { frostPower: 0 | PowerLevel; glazePower: 0 | PowerLevel; frostLevel: number } {
  if (condition === 'freezing_rain') {
    return { frostPower: power, glazePower: power, frostLevel: 0.25 + power * 0.18 };
  }
  if (condition === 'frost') {
    return { frostPower: power, glazePower: 0, frostLevel: 0.22 + power * 0.195 };
  }
  if (condition === 'snow') {
    return { frostPower: power, glazePower: 0, frostLevel: 0.35 + power * 0.162 };
  }
  if (condition === 'sleet') {
    const fp = clampPower(Math.max(2, power));
    return { frostPower: fp, glazePower: power >= 3 ? clampPower(power - 1) : 1, frostLevel: 0.25 + power * 0.16 };
  }
  if (condition === 'freezing_fog') {
    return { frostPower: power, glazePower: 0, frostLevel: 0.22 + power * 0.18 };
  }
  if (typeof tempF === 'number' && tempF <= 38) {
    const fp: PowerLevel = tempF <= 18 ? 4 : tempF <= 28 ? 3 : tempF <= 34 ? 2 : 1;
    if (condition === 'rain' || condition === 'storm' || condition === 'hail') {
      return { frostPower: 0, glazePower: tempF <= 32 ? 1 : 0, frostLevel: 0 };
    }
    return { frostPower: fp, glazePower: 0, frostLevel: 0.18 + fp * 0.16 };
  }
  return { frostPower: 0, glazePower: 0, frostLevel: 0 };
}

export function deriveLiveWeatherAndPower(
  wx: TelemetrySample,
  specialEvents: SpecialEventInfo | SpecialEventInfo[] | null,
): DerivedWeatherState {
  const windMph = typeof wx.windMph === 'number' && Number.isFinite(wx.windMph) ? wx.windMph : 0;
  const gustMph = typeof wx.windGustsMph === 'number' && Number.isFinite(wx.windGustsMph) ? wx.windGustsMph : windMph;
  const peakWind = Math.max(windMph, gustMph);
  const code = typeof wx.code === 'number' && Number.isFinite(wx.code) ? wx.code : 0;
  const tempF = typeof wx.tempF === 'number' && Number.isFinite(wx.tempF) ? wx.tempF : 55;
  const feelsF = typeof wx.feelsF === 'number' && Number.isFinite(wx.feelsF) ? wx.feelsF : tempF;
  const precip = typeof wx.precipMm === 'number' && Number.isFinite(wx.precipMm) ? wx.precipMm : 0;
  const snowfall = typeof wx.snowfallCm === 'number' && Number.isFinite(wx.snowfallCm) ? wx.snowfallCm : 0;
  const humidity = typeof wx.humidity === 'number' && Number.isFinite(wx.humidity) ? wx.humidity : 55;
  const clouds = typeof wx.cloudCover === 'number' && Number.isFinite(wx.cloudCover) ? wx.cloudCover : 20;
  const isDay = wx.isDay !== false;

  let condition: WeatherCondition = 'clear';
  let power: PowerLevel = 1;

  if (wx.available) {
    if (code === 96 || code === 99) {
      condition = 'hail';
      power = code === 99 ? 4 : precip > 8 || peakWind > 45 ? 3 : 2;
    } else if (code === 95) {
      condition = 'storm';
      power = peakWind >= 48 || precip >= 12 ? 4 : peakWind >= 32 || precip >= 5 ? 3 : precip >= 1.5 ? 2 : 1;
    } else if (code === 56 || code === 57 || code === 66 || code === 67) {
      condition = 'freezing_rain';
      power = code === 67 || precip > 4 ? 4 : code === 57 || code === 66 || precip > 1.5 ? 3 : code === 56 && precip > 0.4 ? 2 : 1;
    } else if (code === 77) {
      condition = 'sleet';
      power = precip > 3 ? 4 : precip > 1 ? 3 : precip > 0.3 ? 2 : 1;
    } else if ((code >= 71 && code <= 75) || code === 85 || code === 86 || snowfall > 0.05) {
      condition = 'snow';
      if (peakWind >= 30 && (code === 75 || code === 86 || snowfall > 1.5)) power = 4;
      else if (code === 75 || code === 86 || snowfall > 0.8 || precip > 2.5) power = 3;
      else if (code === 73 || snowfall > 0.25 || precip > 0.6) power = 2;
      else power = 1;
    } else if ((code >= 51 && code <= 65) || (code >= 80 && code <= 82) || precip > 0.08) {
      condition = tempF <= 32 ? 'freezing_rain' : 'rain';
      if (code === 65 || code === 82 || precip >= 8) power = 4;
      else if (code === 63 || code === 81 || precip >= 3) power = 3;
      else if (code === 53 || code === 55 || code === 61 || code === 80 || precip >= 0.6) power = 2;
      else power = 1;
    } else if (code === 48) {
      condition = 'freezing_fog';
      power = tempF <= 25 ? 3 : 2;
    } else if (code === 45) {
      condition = tempF <= 32 ? 'freezing_fog' : 'fog';
      power = humidity >= 96 ? 3 : 2;
    } else if (tempF <= 45) {
      condition = 'frost';
      if (tempF <= 18 || feelsF <= 12) power = 4;
      else if (tempF <= 30 || feelsF <= 24) power = 3;
      else if (tempF <= 36 || feelsF <= 30) power = 2;
      else power = 1;
    } else if (peakWind >= 20) {
      condition = 'wind';
      power = peakWind >= 48 ? 4 : peakWind >= 36 ? 3 : peakWind >= 26 ? 2 : 1;
    } else if (tempF >= 84 || feelsF >= 86) {
      condition = 'heat';
      power = feelsF >= 102 ? 4 : feelsF >= 95 ? 3 : feelsF >= 89 ? 2 : 1;
    } else if (code === 3 || clouds >= 70) {
      condition = 'cloudy';
      power = clouds >= 95 ? 4 : clouds >= 85 ? 3 : clouds >= 70 ? 2 : 1;
    } else {
      condition = 'clear';
      power = code === 0 ? 3 : 2;
    }
  }

  const eventsList = Array.isArray(specialEvents)
    ? specialEvents
    : specialEvents
      ? [specialEvents]
      : [];
  const wintryEvent = eventsList.find((e) => e.wintryBoost);
  if (wintryEvent && (condition === 'clear' || condition === 'cloudy') && tempF < 72) {
    condition = 'frost';
    power = eventsList.some((e) => e.id === 'christmas') ? 2 : 1;
  }

  const surf = surfacePowerForCondition(condition, power, wx.available ? tempF : undefined);
  return {
    condition,
    power,
    frostPower: surf.frostPower,
    glazePower: surf.glazePower,
    frostLevel: surf.frostLevel,
    windMph,
    tierLabel: getTierLabel(condition, power, isDay),
  };
}
