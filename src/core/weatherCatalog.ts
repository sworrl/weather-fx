import {
  classifyPrecipPhase,
  computePsychrometrics,
  computeSurfaceRadiativeCooling,
} from './atmosphericPhysics';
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
  | 'blizzard'
  | 'storm'
  | 'hail'
  | 'tornado'
  | 'hurricane'
  | 'wind'
  | 'sandstorm'
  | 'heat'
  | 'haze'
  | 'wildfire'
  | 'volcanic_ash';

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
    tiers: ['Flurries', 'Steady Snow', 'Heavy Lake-Effect', 'Heavy Powder'],
  },
  {
    id: 'blizzard',
    shortLabel: 'Blizzard',
    label: 'Severe Blizzard',
    tiers: ['Snow Squall', 'Ground Blizzard', 'Whiteout', 'Historic Nor-Easter'],
  },
  {
    id: 'storm',
    shortLabel: 'Storm',
    label: 'Thunderstorm',
    tiers: ['Isolated Cell', 'Thunderstorm', 'Squall Line', 'Supercell'],
  },
  {
    id: 'hail',
    shortLabel: 'Hail',
    label: 'Hail Squall',
    tiers: ['Pea Hail', 'Marble Hail', 'Quarter Hail', 'Giant Hail'],
  },
  {
    id: 'tornado',
    shortLabel: 'Tornado',
    label: 'Supercell Tornado',
    tiers: ['Funnel Cloud', 'EF1 Vortex', 'EF3 Wedge', 'EF5 Violent'],
  },
  {
    id: 'hurricane',
    shortLabel: 'Hurricane',
    label: 'Tropical Cyclone',
    tiers: ['Tropical Storm', 'Cat 1 Hurricane', 'Major Cat 3', 'Cat 5 Eyewall'],
  },
  {
    id: 'wind',
    shortLabel: 'Wind',
    label: 'High Wind',
    tiers: ['Breezy', 'Windy', 'Strong Gusts', 'Damaging Gale'],
  },
  {
    id: 'sandstorm',
    shortLabel: 'Sandstorm',
    label: 'Haboob & Sandstorm',
    tiers: ['Blowing Dust', 'Sand Squall', 'Advancing Haboob', 'Black Dust Storm'],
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
  {
    id: 'wildfire',
    shortLabel: 'Wildfire',
    label: 'Wildfire & Ember Fall',
    tiers: ['Brush Smoke', 'Ember Drift', 'Pyrocumulus Plume', 'Firestorm Glow'],
  },
  {
    id: 'volcanic_ash',
    shortLabel: 'Ashfall',
    label: 'Volcanic Tephra & Ash',
    tiers: ['Trace Ash', 'Steady Tephra', 'Heavy Ashfall', 'Volcanic Night'],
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

export interface WeatherAlertSummary {
  event: string;
  severity: 'Extreme' | 'Severe' | 'Moderate' | 'Minor' | 'Unknown';
  headline?: string | undefined;
  expires?: string | undefined;
}

export interface TelemetrySample {
  available: boolean;
  kpIndex?: number | undefined;
  alerts?: WeatherAlertSummary[] | undefined;
  tempF?: number | undefined;
  feelsF?: number | undefined;
  windMph?: number | undefined;
  windGustsMph?: number | undefined;
  windDirectionDeg?: number | undefined;
  surfacePressureHpa?: number | undefined;
  pressureMslHpa?: number | undefined;
  visibilityM?: number | undefined;
  shortwaveWm2?: number | undefined;
  uvIndex?: number | undefined;
  vpdHpa?: number | undefined;
  capeJKg?: number | undefined;
  freezingLevelM?: number | undefined;
  pm25UgM3?: number | undefined;
  pm10UgM3?: number | undefined;
  dustUgM3?: number | undefined;
  usAqi?: number | undefined;
  pollenGrainsM3?: number | undefined;
  precipMm?: number | undefined;
  snowfallCm?: number | undefined;
  rainMm?: number | undefined;
  showersMm?: number | undefined;
  cloudCover?: number | undefined;
  humidity?: number | undefined;
  code?: number | undefined;
  isDay?: boolean | undefined;
}

export type AerosolRegime =
  | 'none'
  | 'urban_haze'
  | 'wildfire_smoke'
  | 'blowing_dust'
  | 'pollen'
  | 'volcanic_ash';

export type SecondaryHazard =
  | 'blowing_snow'
  | 'high_wind'
  | 'fog_bank'
  | 'radiation_frost'
  | 'wildfire_smoke'
  | 'blowing_dust'
  | 'pollen_drift'
  | 'heat_stress'
  | 'sunbreaks'
  | 'glaze_risk'
  | 'lightning_risk'
  | 'tornado_watch'
  | 'cyclone_surge'
  | 'light_pillars'
  | 'mammatus'
  | 'virga'
  | 'ember_fall';

export type WeatherRarity = 'marginal' | 'moderate' | 'strong' | 'extreme';

export function classifyRarity(intensity: number): WeatherRarity {
  if (intensity < 0.28) return 'marginal';
  if (intensity < 0.58) return 'moderate';
  if (intensity < 0.84) return 'strong';
  return 'extreme';
}

export function defaultIntensityForPower(power: PowerLevel): number {
  switch (power) {
    case 1:
      return 0.16;
    case 2:
      return 0.42;
    case 3:
      return 0.72;
    case 4:
      return 0.98;
  }
}

export interface DerivedWeatherState {
  condition: WeatherCondition;
  power: PowerLevel;
  intensity: number;
  rarity: WeatherRarity;
  frostPower: 0 | PowerLevel;
  glazePower: 0 | PowerLevel;
  frostLevel: number;
  windMph: number;
  windDirectionDeg: number;
  pressureHpa: number;
  visibilityKm: number;
  wetBulbF: number;
  surfaceTempF: number;
  radiativeCoolingF: number;
  capeJKg: number;
  aerosolRegime: AerosolRegime;
  secondaryHazards: SecondaryHazard[];
  tierLabel: string;
}

export interface DeriveWeatherOptions {
  /** Allow winter holidays to add trace frost when available & tempF <= 48F. Default: false. */
  holidayWintryBoost?: boolean;
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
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
  intensityOverride?: number,
): { frostPower: 0 | PowerLevel; glazePower: 0 | PowerLevel; frostLevel: number } {
  const intensity = clamp01(intensityOverride ?? defaultIntensityForPower(power));
  const curved = Math.pow(intensity, 1.18);

  if (condition === 'freezing_rain') {
    return { frostPower: power, glazePower: power, frostLevel: 0.09 + curved * 0.88 };
  }
  if (condition === 'frost') {
    return { frostPower: power, glazePower: 0, frostLevel: 0.06 + curved * 0.92 };
  }
  if (condition === 'snow' || condition === 'blizzard') {
    return { frostPower: power, glazePower: 0, frostLevel: 0.1 + curved * 0.88 };
  }
  if (condition === 'sleet') {
    const fp = clampPower(Math.max(power >= 2 ? 2 : 1, power));
    return {
      frostPower: fp,
      glazePower: power >= 3 ? clampPower(power - 1) : 1,
      frostLevel: 0.08 + curved * 0.86,
    };
  }
  if (condition === 'freezing_fog') {
    return { frostPower: power, glazePower: 0, frostLevel: 0.07 + curved * 0.88 };
  }
  if (typeof tempF === 'number' && tempF <= 38) {
    const fp: PowerLevel = tempF <= 14 ? 4 : tempF <= 26 ? 3 : tempF <= 33 ? 2 : 1;
    const coldFrac = clamp01((38 - tempF) / 38);
    if (
      condition === 'rain' ||
      condition === 'storm' ||
      condition === 'hail' ||
      condition === 'tornado' ||
      condition === 'hurricane' ||
      condition === 'wildfire' ||
      condition === 'volcanic_ash'
    ) {
      return { frostPower: 0, glazePower: tempF <= 32 ? 1 : 0, frostLevel: 0 };
    }
    return { frostPower: fp, glazePower: 0, frostLevel: 0.06 + coldFrac * 0.82 };
  }
  return { frostPower: 0, glazePower: 0, frostLevel: 0 };
}

export function deriveLiveWeatherAndPower(
  wx: TelemetrySample,
  specialEvents: SpecialEventInfo | SpecialEventInfo[] | null,
  options: DeriveWeatherOptions = {},
): DerivedWeatherState {
  const windMph = typeof wx.windMph === 'number' && Number.isFinite(wx.windMph) ? wx.windMph : 0;
  const gustMph = typeof wx.windGustsMph === 'number' && Number.isFinite(wx.windGustsMph) ? wx.windGustsMph : windMph;
  const peakWind = Math.max(windMph, gustMph);
  const windDirectionDeg =
    typeof wx.windDirectionDeg === 'number' && Number.isFinite(wx.windDirectionDeg)
      ? ((wx.windDirectionDeg % 360) + 360) % 360
      : 285;
  const pressureHpa =
    typeof wx.surfacePressureHpa === 'number' && Number.isFinite(wx.surfacePressureHpa)
      ? wx.surfacePressureHpa
      : typeof wx.pressureMslHpa === 'number' && Number.isFinite(wx.pressureMslHpa)
        ? wx.pressureMslHpa
        : 1013.25;
  const code = typeof wx.code === 'number' && Number.isFinite(wx.code) ? wx.code : 0;
  const tempF = typeof wx.tempF === 'number' && Number.isFinite(wx.tempF) ? wx.tempF : 55;
  const feelsF = typeof wx.feelsF === 'number' && Number.isFinite(wx.feelsF) ? wx.feelsF : tempF;
  const effectiveCold = Math.min(tempF, feelsF + 2);
  const precip = typeof wx.precipMm === 'number' && Number.isFinite(wx.precipMm) ? wx.precipMm : 0;
  const snowfall = typeof wx.snowfallCm === 'number' && Number.isFinite(wx.snowfallCm) ? wx.snowfallCm : 0;
  const humidity = typeof wx.humidity === 'number' && Number.isFinite(wx.humidity) ? wx.humidity : 55;
  const clouds = typeof wx.cloudCover === 'number' && Number.isFinite(wx.cloudCover) ? wx.cloudCover : 20;
  const isDay = wx.isDay !== false;
  const capeJKg = typeof wx.capeJKg === 'number' && Number.isFinite(wx.capeJKg) ? wx.capeJKg : 0;
  const pm25 = typeof wx.pm25UgM3 === 'number' && Number.isFinite(wx.pm25UgM3) ? wx.pm25UgM3 : 0;
  const dust = typeof wx.dustUgM3 === 'number' && Number.isFinite(wx.dustUgM3) ? wx.dustUgM3 : 0;
  const usAqi = typeof wx.usAqi === 'number' && Number.isFinite(wx.usAqi) ? wx.usAqi : 0;
  const pollen = typeof wx.pollenGrainsM3 === 'number' && Number.isFinite(wx.pollenGrainsM3) ? wx.pollenGrainsM3 : 0;

  const psychro = computePsychrometrics(tempF, humidity, {
    cloudCoverPct: clouds,
    windMph: peakWind,
    shortwaveWm2: wx.shortwaveWm2,
    isDay,
  });
  const radState = computeSurfaceRadiativeCooling({
    tempF,
    rhPct: humidity,
    cloudCoverPct: clouds,
    windMph,
    shortwaveWm2: wx.shortwaveWm2,
    isDay,
  });
  const phaseInfo = classifyPrecipPhase(tempF, humidity, wx.freezingLevelM);

  // Detect aerosol regime from AQ telemetry or low non-fog visibility
  let aerosolRegime: AerosolRegime = 'none';
  if (wx.available) {
    if (dust >= 80 || (dust >= 40 && peakWind >= 18)) {
      aerosolRegime = 'blowing_dust';
    } else if (pm25 >= 35 || usAqi >= 100) {
      aerosolRegime = pm25 >= 55 ? 'wildfire_smoke' : 'urban_haze';
    } else if (pollen >= 80 && precip <= 0.05) {
      aerosolRegime = 'pollen';
    } else if (typeof wx.visibilityM === 'number' && wx.visibilityM < 8000 && humidity < 78 && precip <= 0.05) {
      aerosolRegime = 'urban_haze';
    }
  }

  let condition: WeatherCondition = 'clear';
  let power: PowerLevel = 1;
  let intensity = 0.22;

  if (wx.available) {
    const alertText = (wx.alerts ?? []).map((a) => `${a.event} ${a.headline ?? ''}`).join(' ').toLowerCase();
    if (/tornado\s+warning/.test(alertText)) {
      condition = 'tornado';
      intensity = clamp01(Math.max(0.76, peakWind / 90, capeJKg / 2800));
      power = intensity >= 0.9 ? 4 : 3;
    } else if (/hurricane\s+warning|typhoon\s+warning/.test(alertText) || (peakWind >= 74 && precip >= 2)) {
      condition = 'hurricane';
      intensity = clamp01(Math.max(0.62, peakWind / 135, precip / 20));
      power = peakWind >= 111 ? 4 : peakWind >= 96 ? 3 : 2;
    } else if (/volcanic\s+ash|ashfall/.test(alertText)) {
      condition = 'volcanic_ash';
      aerosolRegime = 'volcanic_ash';
      intensity = clamp01(Math.max(0.65, pm25 / 120));
      power = intensity >= 0.84 ? 4 : 3;
    } else if (/blizzard\s+warning/.test(alertText) || (snowfall > 0.05 && windMph >= 35)) {
      condition = 'blizzard';
      intensity = clamp01(Math.max(0.72, snowfall / 3.2, peakWind / 55));
      power = peakWind >= 55 || snowfall >= 3 ? 4 : 3;
    } else if (/dust\s+storm/.test(alertText) || dust >= 250 || (dust >= 120 && peakWind >= 28)) {
      condition = 'sandstorm';
      aerosolRegime = 'blowing_dust';
      intensity = clamp01(Math.max(0.55, dust / 350, peakWind / 48));
      power = intensity >= 0.84 ? 4 : intensity >= 0.56 ? 3 : 2;
    } else if (/red\s+flag|wildfire/.test(alertText) && pm25 >= 65 || pm25 >= 150) {
      condition = 'wildfire';
      aerosolRegime = 'wildfire_smoke';
      intensity = clamp01(Math.max(0.6, pm25 / 220));
      power = pm25 >= 200 ? 4 : 3;
    } else if (code === 96 || code === 99) {
      condition = 'hail';
      intensity = clamp01(Math.max(code === 99 ? 0.88 : 0.32, precip / 12, peakWind / 55));
      power = intensity >= 0.84 ? 4 : intensity >= 0.56 ? 3 : intensity >= 0.28 ? 2 : 1;
    } else if (code === 95) {
      condition = 'storm';
      intensity = clamp01(0.14 + Math.max(precip / 14, peakWind / 54, capeJKg / 2800) * 0.86);
      power = intensity >= 0.82 ? 4 : intensity >= 0.55 ? 3 : intensity >= 0.28 ? 2 : 1;
    } else if (code === 56 || code === 57 || code === 66 || code === 67) {
      condition = 'freezing_rain';
      intensity = clamp01(0.14 + Math.max(code === 67 ? 0.85 : code === 66 || code === 57 ? 0.55 : 0.16, precip / 6) * 0.86);
      power = code === 67 || intensity >= 0.82 ? 4 : code === 57 || code === 66 || intensity >= 0.55 ? 3 : intensity >= 0.28 ? 2 : 1;
    } else if (code === 77) {
      condition = 'sleet';
      intensity = clamp01(0.14 + (precip / 4) * 0.86);
      power = intensity >= 0.82 ? 4 : intensity >= 0.54 ? 3 : intensity >= 0.28 ? 2 : 1;
    } else if ((code >= 71 && code <= 75) || code === 85 || code === 86 || snowfall > 0.05) {
      condition = 'snow';
      const snowDrive = Math.max(
        snowfall / 2.4,
        precip / 4.0,
        code === 75 || code === 86 ? 0.72 : code === 73 ? 0.42 : 0.14,
      );
      intensity = clamp01(0.08 + snowDrive * 0.78 + (peakWind >= 30 ? 0.14 : 0));
      power = intensity >= 0.84 ? 4 : intensity >= 0.55 ? 3 : intensity >= 0.28 ? 2 : 1;
    } else if ((code >= 51 && code <= 65) || (code >= 80 && code <= 82) || precip > 0.08) {
      if (phaseInfo.phase === 'snow' && tempF <= 36 && typeof wx.code === 'number' && code >= 70) {
        condition = 'snow';
      } else if (tempF <= 32 || (phaseInfo.phase === 'freezing_rain' && tempF <= 33)) {
        condition = 'freezing_rain';
      } else if (phaseInfo.phase === 'snow' && tempF <= 35 && humidity < 65) {
        // Evaporative wet-bulb cooling turns light rain into snow at 33-35F in dry air
        condition = 'snow';
      } else {
        condition = 'rain';
      }
      const rainDrive = Math.max(
        precip / 11,
        code === 65 || code === 82 ? 0.88 : code === 63 || code === 81 ? 0.58 : code === 53 || code === 61 ? 0.34 : 0.09,
      );
      intensity = clamp01(0.08 + rainDrive * 0.92);
      power = intensity >= 0.82 ? 4 : intensity >= 0.55 ? 3 : intensity >= 0.28 ? 2 : 1;
    } else if (code === 48) {
      condition = 'freezing_fog';
      intensity = clamp01(0.24 + ((34 - Math.min(34, tempF)) / 26) * 0.5 + ((Math.max(82, humidity) - 82) / 18) * 0.26);
      power = intensity >= 0.8 ? 4 : intensity >= 0.52 ? 3 : intensity >= 0.26 ? 2 : 1;
    } else if (code === 45) {
      condition = tempF <= 32 ? 'freezing_fog' : 'fog';
      intensity = clamp01(0.14 + ((Math.max(76, humidity) - 76) / 24) * 0.66 + (clouds / 100) * 0.2);
      power = intensity >= 0.84 ? 4 : intensity >= 0.56 ? 3 : intensity >= 0.28 ? 2 : 1;
    } else if (tempF <= 45 || (radState.radiationFrostRisk >= 0.22 && tempF <= 46)) {
      condition = 'frost';
      const coldCurve = clamp01((45 - Math.max(-5, effectiveCold)) / 50);
      const radBoost = clouds < 45 && !isDay ? radState.radiationFrostRisk * 0.16 : 0;
      intensity = clamp01(0.05 + coldCurve * 0.52 + psychro.frostPotential * 0.38 + radBoost);
      if (tempF <= 14 || feelsF <= 8) power = 4;
      else if (tempF <= 28 || feelsF <= 22) power = 3;
      else if (tempF <= 36 || feelsF <= 30) power = 2;
      else power = 1;
    } else if (peakWind >= 18) {
      condition = 'wind';
      intensity = clamp01(0.08 + ((Math.min(60, peakWind) - 18) / 40) * 0.92);
      power = intensity >= 0.82 ? 4 : intensity >= 0.55 ? 3 : intensity >= 0.28 ? 2 : 1;
    } else if (tempF >= 84 || feelsF >= 86) {
      condition = 'heat';
      const heatScore = Math.max(tempF, feelsF);
      intensity = clamp01(0.1 + ((Math.min(108, heatScore) - 84) / 24) * 0.9);
      power = intensity >= 0.82 ? 4 : intensity >= 0.55 ? 3 : intensity >= 0.28 ? 2 : 1;
    } else if (aerosolRegime === 'wildfire_smoke' || aerosolRegime === 'blowing_dust' || aerosolRegime === 'urban_haze') {
      condition = 'haze';
      const aqiDrive = Math.max(pm25 / 120, dust / 250, usAqi / 220, typeof wx.visibilityM === 'number' ? clamp01((10000 - wx.visibilityM) / 9000) : 0);
      intensity = clamp01(0.18 + aqiDrive * 0.82);
      power = intensity >= 0.82 ? 4 : intensity >= 0.55 ? 3 : intensity >= 0.28 ? 2 : 1;
    } else if (code === 3 || clouds >= 70) {
      condition = 'cloudy';
      intensity = clamp01(0.18 + ((Math.max(70, clouds) - 70) / 30) * 0.72);
      power = intensity >= 0.82 ? 4 : intensity >= 0.56 ? 3 : intensity >= 0.3 ? 2 : 1;
    } else {
      condition = 'clear';
      intensity = code === 0 ? 0.52 : 0.28;
      power = code === 0 ? 3 : 2;
    }
  }

  const eventsList = Array.isArray(specialEvents)
    ? specialEvents
    : specialEvents
      ? [specialEvents]
      : [];
  const wintryEvent = eventsList.find((e) => e.wintryBoost);
  if (
    options.holidayWintryBoost === true &&
    wx.available &&
    wintryEvent &&
    (condition === 'clear' || condition === 'cloudy') &&
    tempF <= 48
  ) {
    condition = 'frost';
    power = 1;
    intensity = clamp01(0.08 + ((48 - Math.min(48, tempF)) / 30) * 0.22);
  }

  const secondaryHazards: SecondaryHazard[] = [];
  if (wx.available) {
    if ((condition === 'snow' || condition === 'blizzard' || condition === 'sleet') && peakWind >= 22) {
      secondaryHazards.push('blowing_snow');
    }
    if (peakWind >= 18 && condition !== 'wind' && condition !== 'tornado' && condition !== 'hurricane') {
      secondaryHazards.push('high_wind');
    }
    if (humidity >= 92 && condition !== 'fog' && condition !== 'freezing_fog') {
      secondaryHazards.push('fog_bank');
    }
    if (radState.radiationFrostRisk >= 0.35 && tempF <= 42 && condition !== 'frost') {
      secondaryHazards.push('radiation_frost');
    }
    if (aerosolRegime === 'wildfire_smoke') secondaryHazards.push('wildfire_smoke');
    else if (aerosolRegime === 'blowing_dust') secondaryHazards.push('blowing_dust');
    else if (aerosolRegime === 'pollen') secondaryHazards.push('pollen_drift');
    if (condition === 'wildfire') secondaryHazards.push('ember_fall');
    if (condition === 'tornado' || (capeJKg >= 2400 && peakWind >= 42)) secondaryHazards.push('tornado_watch');
    if (condition === 'hurricane') secondaryHazards.push('cyclone_surge');
    if (tempF <= 12 && !isDay && windMph < 12) secondaryHazards.push('light_pillars');
    if (capeJKg >= 1800 && (condition === 'storm' || condition === 'hail' || condition === 'tornado')) {
      secondaryHazards.push('mammatus');
    }
    if (feelsF >= 90 && condition !== 'heat') secondaryHazards.push('heat_stress');
    if ((condition === 'rain' || condition === 'storm') && clouds < 72 && isDay) {
      secondaryHazards.push('sunbreaks');
    }
    if (tempF <= 33 && precip > 0.05 && condition !== 'freezing_rain') {
      secondaryHazards.push('glaze_risk');
    }
    if (capeJKg >= 1000 && condition !== 'storm' && condition !== 'hail') {
      secondaryHazards.push('lightning_risk');
    }
  }

  const visibilityKm =
    typeof wx.visibilityM === 'number' && Number.isFinite(wx.visibilityM)
      ? Number(Math.max(0.05, wx.visibilityM / 1000).toFixed(2))
      : condition === 'fog' || condition === 'freezing_fog'
        ? Number(Math.max(0.12, 1.4 - intensity * 1.15).toFixed(2))
        : condition === 'snow' && intensity >= 0.72
          ? Number(Math.max(0.2, 2.2 - intensity * 1.8).toFixed(2))
          : condition === 'haze'
            ? Number(Math.max(0.8, 12 - intensity * 9).toFixed(2))
            : 16;

  const surf = surfacePowerForCondition(condition, power, wx.available ? tempF : undefined, intensity);
  return {
    condition,
    power,
    intensity: Number(intensity.toFixed(3)),
    rarity: classifyRarity(intensity),
    frostPower: surf.frostPower,
    glazePower: surf.glazePower,
    frostLevel: Number(surf.frostLevel.toFixed(3)),
    windMph,
    windDirectionDeg: Math.round(windDirectionDeg),
    pressureHpa: Number(pressureHpa.toFixed(1)),
    visibilityKm,
    wetBulbF: psychro.wetBulbF,
    surfaceTempF: radState.surfaceTempF,
    radiativeCoolingF: radState.radiativeCoolingF,
    capeJKg: Math.round(capeJKg),
    aerosolRegime,
    secondaryHazards,
    tierLabel: getTierLabel(condition, power, isDay),
  };
}
