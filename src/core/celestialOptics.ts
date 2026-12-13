/**
 * Astronomical ephemeris, Rayleigh/Mie/ozone atmospheric scattering palette,
 * meteor shower calendar, and optical sky phenomena (rainbows, 22-deg ice halos,
 * crepuscular rays, and geomagnetic aurora).
 *
 * Pure TypeScript with zero runtime dependencies.
 */

export type TwilightPhase =
  | 'day'
  | 'golden'
  | 'civil'
  | 'nautical'
  | 'astronomical'
  | 'night';

export interface SolarPosition {
  elevationDeg: number;
  zenithDeg: number;
  azimuthDeg: number;
  declinationDeg: number;
  isDay: boolean;
  twilightPhase: TwilightPhase;
  /** Normalized viewport X in [0, 1] (0 = west/left or east/left depending on azimuth). */
  screenX: number;
  /** Normalized viewport Y in [0, 1] from top (0 = zenith/top, 1 = bottom). */
  screenY: number;
}

export type MoonPhaseName =
  | 'New Moon'
  | 'Waxing Crescent'
  | 'First Quarter'
  | 'Waxing Gibbous'
  | 'Full Moon'
  | 'Waning Gibbous'
  | 'Last Quarter'
  | 'Waning Crescent';

export interface LunarPosition {
  /** Synodic cycle fraction in [0, 1): 0 = New, 0.5 = Full. */
  phaseFrac: number;
  /** Illuminated disk fraction in [0, 1]. */
  illumination: number;
  phaseName: MoonPhaseName;
  elevationDeg: number;
  azimuthDeg: number;
  screenX: number;
  screenY: number;
}

export interface PhysicalSkyPalette {
  zenithRgb: [number, number, number];
  horizonRgb: [number, number, number];
  sunGlowRgb: [number, number, number];
  moonGlowRgb: [number, number, number];
  skyLuminance: number;
  turbidity: number;
}

export interface MeteorShowerInfo {
  id: string;
  name: string;
  zhr: number;
}

export interface OpticalPhenomenaInput {
  solarElevDeg: number;
  lunarElevDeg?: number | undefined;
  lunarIllumination?: number | undefined;
  lat?: number | undefined;
  cloudCoverPct?: number | undefined;
  tempC?: number | undefined;
  isRaining?: boolean | undefined;
  isFreezingFog?: boolean | undefined;
  isFrost?: boolean | undefined;
  kpIndex?: number | undefined;
  date?: Date | undefined;
}

export interface OpticalPhenomena {
  rainbowStrength: number;
  iceHaloStrength: number;
  auroraStrength: number;
  crepuscularStrength: number;
  lightPillarStrength: number;
  meteorShower: MeteorShowerInfo | null;
}

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const SYNODIC_MONTH_DAYS = 29.530588853;
const J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);
const NEW_MOON_REF_MS = Date.UTC(2000, 0, 6, 18, 14, 0);

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function julianDaysSinceJ2000(date: Date): number {
  return (date.getTime() - J2000_MS) / 86_400_000;
}

function normalizeDeg(deg: number): number {
  const m = deg % 360;
  return m < 0 ? m + 360 : m;
}

function skyScreenCoords(azimuthDeg: number, elevationDeg: number): { screenX: number; screenY: number } {
  // Map azimuth 60..300 deg smoothly across [0.08, 0.92]
  const azCentered = Math.sin((azimuthDeg - 180) * DEG2RAD);
  const screenX = clamp(0.5 + azCentered * 0.42, 0.06, 0.94);
  // Map elevation -8..70 deg into upper sky viewport band
  const elevNorm = clamp((elevationDeg + 8) / 78, 0, 1);
  const screenY = clamp(0.42 - elevNorm * 0.34, 0.06, 0.44);
  return {
    screenX: Number(screenX.toFixed(4)),
    screenY: Number(screenY.toFixed(4)),
  };
}

/**
 * Meeus/NOAA solar ephemeris from UTC timestamp and geographic coordinates.
 */
export function computeSolarPosition(date: Date, lat: number, lon: number): SolarPosition {
  const d = julianDaysSinceJ2000(date);
  const g = normalizeDeg(357.529 + 0.98560028 * d) * DEG2RAD;
  const q = normalizeDeg(280.459 + 0.98564736 * d);
  const L = normalizeDeg(q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * DEG2RAD;

  const obliquity = (23.439 - 0.00000036 * d) * DEG2RAD;
  const sinDecl = Math.sin(obliquity) * Math.sin(L);
  const declRad = Math.asin(clamp(sinDecl, -1, 1));
  const declinationDeg = declRad * RAD2DEG;

  const raRad = Math.atan2(Math.cos(obliquity) * Math.sin(L), Math.cos(L));
  const raHours = normalizeDeg(raRad * RAD2DEG) / 15;

  // Equation of time in minutes
  const eqTimeMin = 4 * (q - raHours * 15 - (q - raHours * 15 > 180 ? 360 : q - raHours * 15 < -180 ? -360 : 0));

  const utcHours =
    date.getUTCHours() +
    date.getUTCMinutes() / 60 +
    date.getUTCSeconds() / 3600 +
    date.getUTCMilliseconds() / 3_600_000;
  const trueSolarTimeMin = ((utcHours * 60 + eqTimeMin + 4 * lon) % 1440 + 1440) % 1440;
  const hourAngleDeg = trueSolarTimeMin / 4 - 180;
  const hourAngleRad = hourAngleDeg * DEG2RAD;

  const latRad = clamp(lat, -89.9, 89.9) * DEG2RAD;
  const cosZen = clamp(
    Math.sin(latRad) * Math.sin(declRad) + Math.cos(latRad) * Math.cos(declRad) * Math.cos(hourAngleRad),
    -1,
    1,
  );
  const zenithDeg = Math.acos(cosZen) * RAD2DEG;
  const rawElevDeg = 90 - zenithDeg;

  // Atmospheric refraction correction near horizon (Saemundsson / NOAA)
  let refractionDeg = 0;
  if (rawElevDeg > -1.0 && rawElevDeg < 85) {
    const el = Math.max(-0.5, rawElevDeg);
    refractionDeg = 1.02 / Math.tan((el + 10.3 / (el + 5.11)) * DEG2RAD) / 60;
  }
  const elevationDeg = rawElevDeg + refractionDeg;

  const sinZen = Math.max(1e-5, Math.sin(zenithDeg * DEG2RAD));
  const cosAz = clamp(
    (Math.sin(declRad) - Math.sin(latRad) * cosZen) / (Math.cos(latRad) * sinZen),
    -1,
    1,
  );
  let azimuthDeg = Math.acos(cosAz) * RAD2DEG;
  if (hourAngleDeg > 0) azimuthDeg = 360 - azimuthDeg;

  let twilightPhase: TwilightPhase = 'night';
  if (elevationDeg >= 8) twilightPhase = 'day';
  else if (elevationDeg >= -0.833) twilightPhase = 'golden';
  else if (elevationDeg >= -6) twilightPhase = 'civil';
  else if (elevationDeg >= -12) twilightPhase = 'nautical';
  else if (elevationDeg >= -18) twilightPhase = 'astronomical';

  const { screenX, screenY } = skyScreenCoords(azimuthDeg, elevationDeg);
  return {
    elevationDeg: Number(elevationDeg.toFixed(2)),
    zenithDeg: Number((90 - elevationDeg).toFixed(2)),
    azimuthDeg: Number(azimuthDeg.toFixed(2)),
    declinationDeg: Number(declinationDeg.toFixed(2)),
    isDay: elevationDeg > -0.833,
    twilightPhase,
    screenX,
    screenY,
  };
}

/**
 * Synodic moon phase and approximate lunar horizon coordinates.
 */
export function computeLunarPosition(date: Date, lat: number, lon: number): LunarPosition {
  const daysSinceNew = (date.getTime() - NEW_MOON_REF_MS) / 86_400_000;
  const phaseFrac = ((daysSinceNew / SYNODIC_MONTH_DAYS) % 1 + 1) % 1;
  const illumination = 0.5 * (1 - Math.cos(2 * Math.PI * phaseFrac));

  let phaseName: MoonPhaseName;
  if (phaseFrac < 0.03 || phaseFrac >= 0.97) phaseName = 'New Moon';
  else if (phaseFrac < 0.22) phaseName = 'Waxing Crescent';
  else if (phaseFrac < 0.28) phaseName = 'First Quarter';
  else if (phaseFrac < 0.47) phaseName = 'Waxing Gibbous';
  else if (phaseFrac < 0.53) phaseName = 'Full Moon';
  else if (phaseFrac < 0.72) phaseName = 'Waning Gibbous';
  else if (phaseFrac < 0.78) phaseName = 'Last Quarter';
  else phaseName = 'Waning Crescent';

  const solar = computeSolarPosition(date, lat, lon);
  // Lunar hour angle lags solar hour angle by phaseFrac * 360 deg
  const d = julianDaysSinceJ2000(date);
  const eclipticLonDeg = normalizeDeg(218.316 + 13.176396 * d);
  const moonDeclDeg =
    23.439 * Math.sin(eclipticLonDeg * DEG2RAD) * 0.95 +
    5.14 * Math.sin(normalizeDeg(93.272 + 13.22935 * d) * DEG2RAD);
  const moonDeclRad = clamp(moonDeclDeg, -28.6, 28.6) * DEG2RAD;

  const utcHours =
    date.getUTCHours() +
    date.getUTCMinutes() / 60 +
    date.getUTCSeconds() / 3600;
  const solarHaDeg = ((utcHours * 15 + lon - 180) % 360 + 360) % 360 - 180;
  const moonHaDeg = ((solarHaDeg - phaseFrac * 360 + 540) % 360) - 180;
  const moonHaRad = moonHaDeg * DEG2RAD;
  const latRad = clamp(lat, -89.9, 89.9) * DEG2RAD;

  const cosZen = clamp(
    Math.sin(latRad) * Math.sin(moonDeclRad) + Math.cos(latRad) * Math.cos(moonDeclRad) * Math.cos(moonHaRad),
    -1,
    1,
  );
  const zenRad = Math.acos(cosZen);
  const elevationDeg = 90 - zenRad * RAD2DEG;
  const sinZen = Math.max(1e-5, Math.sin(zenRad));
  const cosAz = clamp(
    (Math.sin(moonDeclRad) - Math.sin(latRad) * cosZen) / (Math.cos(latRad) * sinZen),
    -1,
    1,
  );
  let azimuthDeg = Math.acos(cosAz) * RAD2DEG;
  if (moonHaDeg > 0) azimuthDeg = 360 - azimuthDeg;
  // Blend slight stability if near solar anti-phase
  if (!Number.isFinite(azimuthDeg)) azimuthDeg = normalizeDeg(solar.azimuthDeg + 180);

  const { screenX, screenY } = skyScreenCoords(azimuthDeg, elevationDeg);
  return {
    phaseFrac: Number(phaseFrac.toFixed(4)),
    illumination: Number(illumination.toFixed(3)),
    phaseName,
    elevationDeg: Number(elevationDeg.toFixed(2)),
    azimuthDeg: Number(azimuthDeg.toFixed(2)),
    screenX,
    screenY,
  };
}

function lerp3(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  const k = clamp(t, 0, 1);
  return [
    Math.round(a[0] + (b[0] - a[0]) * k),
    Math.round(a[1] + (b[1] - a[1]) * k),
    Math.round(a[2] + (b[2] - a[2]) * k),
  ];
}

/**
 * Kasten-Young (1989) airmass + Rayleigh (lambda^-4), Mie (lambda^-1.3), and ozone Chappuis
 * spectral atmospheric scattering palette.
 */
export function computePhysicalSkyPalette(input: {
  solarElevDeg: number;
  aod?: number | undefined;
  rhPct?: number | undefined;
  cloudCoverPct?: number | undefined;
  lunarIllumination?: number | undefined;
  isSmoke?: boolean | undefined;
  isDust?: boolean | undefined;
}): PhysicalSkyPalette {
  const el = input.solarElevDeg;
  const rh = clamp(input.rhPct ?? 55, 5, 100);
  const cloud = clamp(input.cloudCoverPct ?? 20, 0, 100) / 100;
  const moonIllum = clamp(input.lunarIllumination ?? 0.25, 0, 1);
  const baseAod = input.aod ?? (0.08 + Math.max(0, (rh - 55) / 45) * 0.16);
  const aod = clamp(
    baseAod + (input.isSmoke ? 0.55 : 0) + (input.isDust ? 0.42 : 0),
    0.04,
    1.8,
  );
  const turbidity = Number((1 + aod * 4.5).toFixed(2));

  // Kasten-Young (1989) relative optical airmass
  const elClamped = Math.max(-2.5, el);
  const sinEl = Math.sin(Math.max(0, elClamped) * DEG2RAD);
  const airmass =
    elClamped >= 0
      ? 1 / Math.max(0.025, sinEl + 0.50572 * Math.pow(elClamped + 6.07995, -1.6364))
      : 38;

  // Spectral wavelengths (um): R=0.65, G=0.53, B=0.45
  const tauR = [0.046, 0.112, 0.215] as const;
  const tauO3 = [0.018, 0.024, 0.004] as const;
  const mieRatio = [
    Math.pow(0.55 / 0.65, input.isSmoke ? 1.7 : input.isDust ? 0.6 : 1.3),
    Math.pow(0.55 / 0.53, input.isSmoke ? 1.7 : input.isDust ? 0.6 : 1.3),
    Math.pow(0.55 / 0.45, input.isSmoke ? 1.7 : input.isDust ? 0.6 : 1.3),
  ] as const;

  const directTrans: [number, number, number] = [
    Math.exp(-airmass * (tauR[0] + tauO3[0] + aod * mieRatio[0]!)),
    Math.exp(-airmass * (tauR[1] + tauO3[1] + aod * mieRatio[1]!)),
    Math.exp(-airmass * (tauR[2] + tauO3[2] + aod * mieRatio[2]!)),
  ];

  const dayWeight = clamp((el + 8) / 26, 0, 1);
  const twilightBell = Math.exp(-Math.pow((el - 1.5) / 6.5, 2));

  // Clear midday zenith blue vs twilight deep cobalt/violet
  const dayZenith: [number, number, number] = [
    Math.round(clamp(28 + aod * 46, 18, 130)),
    Math.round(clamp(88 + aod * 34, 52, 165)),
    Math.round(clamp(192 - aod * 22, 110, 228)),
  ];
  const twilightZenith: [number, number, number] = [36, 46, 98];
  const nightZenith: [number, number, number] = [
    Math.round(8 + moonIllum * 10),
    Math.round(14 + moonIllum * 14),
    Math.round(28 + moonIllum * 26),
  ];

  let zenithRgb = lerp3(nightZenith, twilightZenith, clamp((el + 14) / 14, 0, 1));
  zenithRgb = lerp3(zenithRgb, dayZenith, clamp(el / 18, 0, 1));

  // Horizon blends Rayleigh sky with warm Mie forward scatter during low sun
  const warmSunHorizon: [number, number, number] = [
    Math.round(clamp(245 * (0.45 + 0.55 * directTrans[0] + twilightBell * 0.45), 90, 255)),
    Math.round(clamp(165 * directTrans[1] + 55 * twilightBell, 45, 225)),
    Math.round(clamp(140 * directTrans[2] + 38 * clamp(el / 20, 0, 1), 30, 238)),
  ];
  const dayHorizon: [number, number, number] = [
    Math.round(clamp(150 + aod * 48, 120, 232)),
    Math.round(clamp(202 + aod * 16, 145, 236)),
    Math.round(clamp(242 - aod * 26, 155, 250)),
  ];
  const nightHorizon: [number, number, number] = [
    Math.round(14 + moonIllum * 16),
    Math.round(22 + moonIllum * 22),
    Math.round(44 + moonIllum * 34),
  ];

  let horizonRgb = lerp3(nightHorizon, warmSunHorizon, clamp((el + 10) / 13, 0, 1));
  horizonRgb = lerp3(horizonRgb, dayHorizon, clamp((el - 4) / 22, 0, 1));

  if (input.isSmoke) {
    zenithRgb = lerp3(zenithRgb, [118, 72, 46], 0.42 * dayWeight + 0.15);
    horizonRgb = lerp3(horizonRgb, [196, 102, 44], 0.58 * dayWeight + 0.2);
  } else if (input.isDust) {
    zenithRgb = lerp3(zenithRgb, [154, 124, 82], 0.38 * dayWeight + 0.15);
    horizonRgb = lerp3(horizonRgb, [214, 168, 104], 0.52 * dayWeight + 0.2);
  }

  if (cloud > 0.25) {
    const cloudGray = Math.round(28 + dayWeight * 138);
    const overcast: [number, number, number] = [cloudGray, cloudGray + 6, cloudGray + 14];
    const cloudMix = clamp((cloud - 0.25) * 0.88, 0, 0.72);
    zenithRgb = lerp3(zenithRgb, overcast, cloudMix);
    horizonRgb = lerp3(horizonRgb, overcast, cloudMix * 0.82);
  }

  const sunGlowRgb: [number, number, number] = input.isSmoke
    ? [255, 134, 62]
    : [
        Math.round(clamp(255 * Math.max(0.55, directTrans[0] + twilightBell * 0.3), 180, 255)),
        Math.round(clamp(232 * (0.28 + 0.72 * directTrans[1]), 105, 245)),
        Math.round(clamp(190 * (0.1 + 0.9 * directTrans[2]), 48, 225)),
      ];

  const moonGlowRgb: [number, number, number] = [
    Math.round(186 + moonIllum * 34),
    Math.round(212 + moonIllum * 26),
    Math.round(245 + moonIllum * 10),
  ];

  const skyLuminance = Number(
    clamp(dayWeight * (1 - cloud * 0.55) + moonIllum * 0.08 * (1 - cloud * 0.5), 0.02, 1).toFixed(3),
  );

  return {
    zenithRgb,
    horizonRgb,
    sunGlowRgb,
    moonGlowRgb,
    skyLuminance,
    turbidity,
  };
}

interface MeteorWindow {
  id: string;
  name: string;
  zhr: number;
  startMonth: number;
  startDay: number;
  endMonth: number;
  endDay: number;
}

const METEOR_SHOWERS: readonly MeteorWindow[] = [
  { id: 'quadrantids', name: 'Quadrantids', zhr: 110, startMonth: 1, startDay: 1, endMonth: 1, endDay: 5 },
  { id: 'lyrids', name: 'Lyrids', zhr: 18, startMonth: 4, startDay: 20, endMonth: 4, endDay: 24 },
  { id: 'eta_aquariids', name: 'Eta Aquariids', zhr: 50, startMonth: 5, startDay: 4, endMonth: 5, endDay: 8 },
  { id: 'perseids', name: 'Perseids', zhr: 100, startMonth: 8, startDay: 10, endMonth: 8, endDay: 14 },
  { id: 'orionids', name: 'Orionids', zhr: 20, startMonth: 10, startDay: 19, endMonth: 10, endDay: 23 },
  { id: 'leonids', name: 'Leonids', zhr: 15, startMonth: 11, startDay: 16, endMonth: 11, endDay: 19 },
  { id: 'geminids', name: 'Geminids', zhr: 120, startMonth: 12, startDay: 12, endMonth: 12, endDay: 15 },
];

export function detectMeteorShower(date: Date): MeteorShowerInfo | null {
  const m = date.getUTCMonth() + 1;
  const d = date.getUTCDate();
  const key = m * 100 + d;
  for (const s of METEOR_SHOWERS) {
    const startKey = s.startMonth * 100 + s.startDay;
    const endKey = s.endMonth * 100 + s.endDay;
    if (key >= startKey && key <= endKey) {
      return { id: s.id, name: s.name, zhr: s.zhr };
    }
  }
  return null;
}

/**
 * Derive physical sky optical phenomena (rainbows, 22-deg ice halos, crepuscular shafts,
 * aurora, and meteor shower windows) from astronomical geometry and atmospheric state.
 */
export function computeOpticalPhenomena(input: OpticalPhenomenaInput): OpticalPhenomena {
  const cloud = clamp(input.cloudCoverPct ?? 25, 0, 100);
  const sunEl = input.solarElevDeg;
  const moonEl = input.lunarElevDeg ?? -20;
  const moonIllum = input.lunarIllumination ?? 0;
  const latAbs = Math.abs(input.lat ?? 40);
  const tempC = input.tempC ?? 10;

  // Rainbow: sun between 0 and 42 deg, liquid rain/showers, broken clouds (< 88%)
  let rainbowStrength = 0;
  if (input.isRaining && sunEl > 0.5 && sunEl < 42 && cloud < 88) {
    const elevFactor = 1 - Math.abs(sunEl - 20) / 24;
    const breakFactor = clamp((88 - cloud) / 48, 0.2, 1);
    rainbowStrength = clamp(elevFactor * breakFactor, 0, 1);
  }

  // 22-deg solar/lunar halo & sundogs: ice crystals aloft + bright light source > 6 deg
  let iceHaloStrength = 0;
  const crystalPresence =
    input.isFreezingFog || (input.isFrost && tempC <= -4) || tempC <= -8;
  const sourceElev = sunEl > 6 ? sunEl : moonEl > 10 && moonIllum > 0.45 ? moonEl : -1;
  if (crystalPresence && sourceElev > 6 && cloud < 85) {
    const coldBoost = clamp((-tempC - 2) / 18, 0.25, 1);
    const sourceFactor = sunEl > 6 ? 1.0 : moonIllum * 0.75;
    iceHaloStrength = clamp(coldBoost * sourceFactor * 0.85, 0, 1);
  }

  // Aurora: astronomical/deep night, clear-to-partly-cloudy, high latitude or NOAA SWPC Kp >= 4.5
  let auroraStrength = 0;
  const kp = input.kpIndex ?? (latAbs >= 60 ? 3.5 : 2.0);
  if (sunEl < -8 && cloud < 68 && (latAbs >= 52 || kp >= 4.5)) {
    const latFactor = kp >= 6.5 ? clamp((latAbs - 30) / 22, 0.3, 1) : clamp((latAbs - 42) / 22, 0.2, 1);
    const kpFactor = clamp((kp - 2) / 5, 0.2, 1);
    const skyClear = clamp((68 - cloud) / 55, 0.2, 1);
    auroraStrength = clamp(latFactor * kpFactor * skyClear, 0, 1);
  }

  // Light pillars: sub-zero calm air with suspended hexagonal plate ice crystals
  let lightPillarStrength = 0;
  if (tempC <= -8 && (input.isFreezingFog || input.isFrost || cloud < 55) && sunEl < 6) {
    const cold = clamp((-8 - tempC) / 18, 0, 1);
    lightPillarStrength = clamp(cold * (sunEl < -4 ? 1.0 : 0.45), 0, 1);
  }

  // Crepuscular sunbeams: low-to-moderate sun + broken cloud deck
  let crepuscularStrength = 0;
  if (sunEl > -2 && sunEl < 38 && cloud >= 15 && cloud <= 85) {
    crepuscularStrength = clamp(
      (1 - Math.abs(sunEl - 14) / 24) * Math.sin(((cloud - 15) / 70) * Math.PI),
      0,
      1,
    );
  }

  const meteorShower =
    sunEl < -10 && cloud < 60 && input.date ? detectMeteorShower(input.date) : null;

  return {
    rainbowStrength: Number(rainbowStrength.toFixed(3)),
    iceHaloStrength: Number(iceHaloStrength.toFixed(3)),
    auroraStrength: Number(auroraStrength.toFixed(3)),
    crepuscularStrength: Number(crepuscularStrength.toFixed(3)),
    lightPillarStrength: Number(lightPillarStrength.toFixed(3)),
    meteorShower,
  };
}

/**
 * Henyey & Greenstein (1941, ApJ 93:70) anisotropic Mie scattering phase function:
 *   Phi(cosTheta, g) = (1 - g^2) / (4 * pi * (1 + g^2 - 2 * g * cosTheta)^(3/2)).
 */
export function henyeyGreensteinPhase(cosTheta: number, g: number): number {
  const gg = clamp(g, -0.98, 0.98);
  const mu = clamp(cosTheta, -1, 1);
  const denom = Math.max(1e-5, 1 + gg * gg - 2 * gg * mu);
  return (1 - gg * gg) / (4 * Math.PI * denom * Math.sqrt(denom));
}

/**
 * Angstrom (1929, Geogr. Ann. 11:156) aerosol optical depth plus Hansen & Travis (1974)
 * Rayleigh molecular scattering optical depth at wavelength (micrometers).
 */
export function computeAngstromOpticalDepth(
  wavelengthUm: number,
  beta: number,
  alpha = 1.3,
): number {
  const lam = clamp(wavelengthUm, 0.28, 2.5);
  const b = Math.max(0, beta);
  const a = clamp(alpha, 0.1, 2.5);
  const tauRayleigh = 0.008569 * Math.pow(lam, -4) * (1 + 0.0113 * Math.pow(lam, -2));
  const tauAerosol = b * Math.pow(lam, -a);
  return tauRayleigh + tauAerosol;
}

/**
 * Tape (1994, Atmospheric Halos, AGU) minimum deviation angle (degrees) for light
 * refracting through a 60-degree hexagonal ice crystal prism: ~21.84 deg at n = 1.309.
 */
export function computeIceHaloMinDeviationDeg(refractiveIndex = 1.309): number {
  const n = clamp(refractiveIndex, 1.05, 1.8);
  const halfApexRad = (60 * DEG2RAD) / 2;
  const sinInc = clamp(n * Math.sin(halfApexRad), -0.9999, 0.9999);
  return 2 * Math.asin(sinInc) * RAD2DEG - 60;
}
