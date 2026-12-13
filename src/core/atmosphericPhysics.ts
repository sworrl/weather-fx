/**
 * Peer-reviewed atmospheric microphysics, snow mechanics, and optical visibility equations:
 *   1. Psychrometrics & ice supersaturation: Alduchov & Eskridge (1996, J. Appl. Meteorol. 35:601).
 *   2. Snowpack density, compaction, thermal conductivity & drift: Hedstrom & Pomeroy (1998,
 *      Hydrol. Process. 12:1611); Kojima (1967, Physics of Snow and Ice 1); Anderson (1976,
 *      NOAA Tech. Rep. NWS-19); Jordan (1991, CRREL Rep. 91-16, SNTHERM.89); Brun et al. (1989,
 *      J. Glaciol. 35:333); Sturm et al. (1997, J. Glaciol. 43:26); Li & Pomeroy (1997, J. Geophys.
 *      Res. 102:21955); Pomeroy & Gray (1990, Water Resour. Res. 26:1583); Liston et al. (2007).
 *   3. Cohesive snow slab / sintering / wet-snow sloughing: Mohr-Coulomb failure criterion — Mellor
 *      (1975, IAHS 114), Colbeck (1997, J. Glaciol.), Szabo & Schneebeli (2007, Geophys. Res.
 *      Lett. 34), Reiweger, Gaume & Schweizer (2015, Geophys. Res. Lett. 42), Bobillier et al. (2020).
 *   4. Ice crystal habit & terminal velocity: Nakaya (1954), Libbrecht (2005 Rep. Prog. Phys. 68;
 *      2022), and Heymsfield & Westbrook (2010, J. Atmos. Sci. 67:2469) Best-number model.
 *   5. Raindrop & hail spectra / fall speeds: Marshall & Palmer (1948, J. Meteorol. 5:165), Beard
 *      (1976) / Atlas, Srivastava & Sekhon (1973, Rev. Geophys. 11:1), Heymsfield & Wright (2014).
 *   6. Glaze/icicle accretion & visibility extinction: Makkonen (2000, Phil. Trans. R. Soc. A 358);
 *      Koschmieder (1924) & Stoelinga & Warner (1999, J. Appl. Meteorol. 38:385).
 */

export interface AirProperties {
  pressureHpa: number;
  densityKgM3: number;
  viscosityPaS: number;
  virtualTempC: number;
}

export interface PsychrometricOptions {
  cloudCoverPct?: number | undefined;
  windMph?: number | undefined;
  shortwaveWm2?: number | undefined;
  isDay?: boolean | undefined;
}

export interface Psychrometrics {
  tempC: number;
  dewPointF: number;
  frostPointF: number;
  wetBulbF: number;
  vpdHpa: number;
  surfaceTempF: number;
  radiativeCoolingF: number;
  satVaporWaterHpa: number;
  satVaporIceHpa: number;
  vaporPressureHpa: number;
  iceSupersaturation: number;
  frostPotential: number;
}

export type PrecipPhase = 'snow' | 'sleet' | 'freezing_rain' | 'rain' | 'mixed';

export interface PrecipPhaseResult {
  wetBulbC: number;
  wetBulbF: number;
  phase: PrecipPhase;
}

export interface RadiativeSurfaceInput {
  tempF: number;
  rhPct: number;
  cloudCoverPct?: number | undefined;
  windMph?: number | undefined;
  shortwaveWm2?: number | undefined;
  isDay?: boolean | undefined;
  albedo?: number | undefined;
}

export interface RadiativeSurfaceState {
  skyEmissivity: number;
  netLongwaveWm2: number;
  surfaceTempF: number;
  radiativeCoolingF: number;
  radiationFrostRisk: number;
}

export interface EvaporationState {
  vpdHpa: number;
  dryingRatePerSec: number;
  sublimationRatePerSec: number;
  virgaEvapFactor: number;
}

export interface SnowpackEnergyInput {
  depthPx: number;
  lwc: number;
  densityKgM3: number;
  crustStrength: number;
  albedo: number;
  tempC: number;
  rhPct: number;
  windMph: number;
  shortwaveWm2?: number | undefined;
  rainMmH?: number | undefined;
  isSnowing?: boolean | undefined;
  dt: number;
}

export interface SnowpackEnergyResult {
  meltPx: number;
  sublimationPx: number;
  compactionSettlementPx: number;
  nextLwc: number;
  nextDensityKgM3: number;
  nextCrustStrength: number;
  nextAlbedo: number;
  thermalConductivityWmK: number;
}

export interface SnowCompactionInput {
  depthPx: number;
  densityKgM3: number;
  tempC: number;
  lwc: number;
  windMph?: number | undefined;
  dt: number;
  /** Optional speedup factor so multi-hour snow settling plays legibly on UI timescales. Default: 1. */
  timeAcceleration?: number | undefined;
}

export interface SnowCompactionResult {
  nextDensityKgM3: number;
  nextDepthPx: number;
  settlementPx: number;
  strainRatePerSec: number;
  metamorphicRatePerSec: number;
  overburdenRatePerSec: number;
  windPackingRatePerSec: number;
  sweKgM2: number;
  compactionRatio: number;
}

export interface ThermalIndices {
  heatIndexF: number;
  windChillF: number;
  wbgtEstimateF: number;
  shimmerIndex: number;
}

export interface ConvectiveLightningProfile {
  flashRatePerMin: number;
  icFraction: number;
  meanIntervalMs: number;
}

export type SloughMode = 'none' | 'dry_spindrift' | 'slab_fracture' | 'wet_slush';

export interface MohrCoulombInput {
  depthPx: number;
  slopeRad: number;
  densityKgM3: number;
  lwc: number;
  sinterAgeSec: number;
  windMph: number;
  isOverhang: boolean;
  crustStrength?: number | undefined;
}

export interface MohrCoulombResult {
  factorOfSafety: number;
  shouldSlough: boolean;
  mode: SloughMode;
  releaseFraction: number;
}

export type CrystalHabitWeights = readonly [number, number, number, number, number, number];

export interface CrystalHabitProfile {
  weights: CrystalHabitWeights;
  dominantHabitLabel: string;
}

export interface MakkonenIcicleState {
  freezingFraction: number;
  icicleGrowthRate: number;
  dripFraction: number;
  basalDetachmentRisk: number;
}

export type HumidityRegime = 'arid' | 'comfortable' | 'humid' | 'marine_dew' | 'saturated_fog_bank';

export interface HumidityAtmosphere {
  rhPct: number;
  dewPointF: number;
  dewDepressionF: number;
  kohlerGrowthFactor: number;
  condensationIndex: number;
  mieBloom: number;
  vaporDensity: number;
  regime: HumidityRegime;
  regimeLabel: string;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export function fahrenheitToCelsius(tempF: number): number {
  return ((tempF - 32) * 5) / 9;
}

export function celsiusToFahrenheit(tempC: number): number {
  return (tempC * 9) / 5 + 32;
}

/**
 * Moist-air density (ideal gas + virtual temperature) and Sutherland dynamic viscosity.
 */
export function computeAirProperties(
  tempC: number,
  pressureHpa = 1013.25,
  rhPct = 60,
): AirProperties {
  const tC = clamp(tempC, -65, 60);
  const tK = tC + 273.15;
  const pHpa = clamp(pressureHpa, 400, 1085);
  const rh = clamp(rhPct, 1, 100);

  const esHpa = 6.1094 * Math.exp((17.625 * tC) / (tC + 243.04));
  const eHpa = esHpa * (rh / 100);
  const qRatio = 0.622 * (eHpa / Math.max(100, pHpa - 0.378 * eHpa));
  const virtualTempK = tK * (1 + 0.61 * qRatio);

  const rDry = 287.058;
  const densityKgM3 = (pHpa * 100) / (rDry * virtualTempK);

  // Sutherland's law for air dynamic viscosity (T0 = 273.15 K, mu0 = 1.716e-5 Pa*s, S = 110.4 K)
  const mu0 = 1.716e-5;
  const t0 = 273.15;
  const suth = 110.4;
  const viscosityPaS = mu0 * Math.pow(tK / t0, 1.5) * ((t0 + suth) / (tK + suth));

  return {
    pressureHpa: Number(pHpa.toFixed(2)),
    densityKgM3: Number(densityKgM3.toFixed(4)),
    viscosityPaS: Number(viscosityPaS.toExponential(4)),
    virtualTempC: Number((virtualTempK - 273.15).toFixed(2)),
  };
}

/**
 * Stull (2011, J. Appl. Meteorol. Climatol. 50:2267) closed-form wet-bulb temperature (C).
 */
export function computeWetBulbC(tempC: number, rhPct: number): number {
  const t = clamp(tempC, -40, 50);
  const rh = clamp(rhPct, 5, 100);
  const tw =
    t * Math.atan(0.151977 * Math.sqrt(rh + 8.313659)) +
    Math.atan(t + rh) -
    Math.atan(rh - 1.676331) +
    0.00391838 * Math.pow(rh, 1.5) * Math.atan(0.023101 * rh) -
    4.686035;
  return Math.min(t, tw);
}

/**
 * Classify hydrometeor phase using wet-bulb temperature (Stull 2011) and freezing level.
 */
export function classifyPrecipPhase(
  tempF: number,
  rhPct: number,
  freezingLevelM?: number,
): PrecipPhaseResult {
  const tempC = fahrenheitToCelsius(tempF);
  const wetBulbC = computeWetBulbC(tempC, rhPct);
  const wetBulbF = celsiusToFahrenheit(wetBulbC);

  let phase: PrecipPhase = 'rain';
  if (wetBulbC <= -0.2 && tempC <= 2.8) {
    phase = tempC > 0.4 && freezingLevelM !== undefined && freezingLevelM > 350 ? 'mixed' : 'snow';
  } else if (tempC <= 0.2 && wetBulbC > 0.2) {
    phase = 'freezing_rain';
  } else if (wetBulbC <= 0.6 && tempC <= 1.5) {
    phase = 'sleet';
  } else if (tempC <= 0.0) {
    phase = 'freezing_rain';
  } else if (wetBulbC <= 1.2) {
    phase = 'mixed';
  }

  return {
    wetBulbC: Number(wetBulbC.toFixed(2)),
    wetBulbF: Number(wetBulbF.toFixed(1)),
    phase,
  };
}

/**
 * Brunt (1932) clear-sky longwave emissivity with cloud cover correction and
 * convective/radiative surface energy balance for true clear-sky radiation frost.
 */
export function computeSurfaceRadiativeCooling(input: RadiativeSurfaceInput): RadiativeSurfaceState {
  const tempC = fahrenheitToCelsius(input.tempF);
  const tK = tempC + 273.15;
  const rh = clamp(input.rhPct, 5, 100);
  const cloudFrac = clamp((input.cloudCoverPct ?? 25) / 100, 0, 1);
  const windMs = Math.max(0, input.windMph ?? 6) * 0.44704;
  const albedo = clamp(input.albedo ?? 0.24, 0.05, 0.92);
  const sw = Math.max(0, input.shortwaveWm2 ?? (input.isDay ? 220 * (1 - 0.72 * cloudFrac) : 0));

  const esHpa = 6.1094 * Math.exp((17.625 * tempC) / (tempC + 243.04));
  const eHpa = esHpa * (rh / 100);

  // Brunt clear-sky emissivity + quadratic cloud base downwelling boost
  const clearEps = clamp(0.52 + 0.065 * Math.sqrt(Math.max(0.2, eHpa)), 0.54, 0.92);
  const skyEmissivity = clamp(clearEps * (1 + 0.22 * cloudFrac * cloudFrac), clearEps, 0.985);

  const sigma = 5.670374e-8;
  const lwOut = 0.97 * sigma * Math.pow(tK, 4);
  const lwIn = skyEmissivity * sigma * Math.pow(tK, 4);
  const netLongwaveWm2 = lwOut - lwIn;

  // Convective heat transfer coefficient (Jurgens / Watmuff): h_c = 5.7 + 3.8 * U
  const hc = 5.7 + 3.8 * Math.min(20, windMs);
  const netSwGain = sw * (1 - albedo);
  const deltaTC = clamp((netSwGain - netLongwaveWm2) / (hc + 4.5), -7.5, 14.0);
  const surfaceTempC = tempC + deltaTC;
  const surfaceTempF = celsiusToFahrenheit(surfaceTempC);
  const radiativeCoolingF = Math.max(0, Number((input.tempF - surfaceTempF).toFixed(1)));

  let radiationFrostRisk = 0;
  if (surfaceTempF <= 34 && cloudFrac < 0.75) {
    const freezeDepth = clamp((34 - surfaceTempF) / 14, 0, 1);
    const clearCalm = (1 - cloudFrac * 0.8) * clamp(1 - windMs / 9, 0.15, 1);
    radiationFrostRisk = clamp(freezeDepth * clearCalm, 0, 1);
  }

  return {
    skyEmissivity: Number(skyEmissivity.toFixed(3)),
    netLongwaveWm2: Number(netLongwaveWm2.toFixed(1)),
    surfaceTempF: Number(surfaceTempF.toFixed(1)),
    radiativeCoolingF,
    radiationFrostRisk: Number(radiationFrostRisk.toFixed(3)),
  };
}

/**
 * Alduchov & Eskridge (1996) Magnus-Tetens saturation vapor pressure over liquid water (hPa)
 * and ice (hPa), returning dew point, frost point, Stull wet-bulb, VPD, surface radiative
 * cooling, and ice supersaturation / frost potential.
 */
export function computePsychrometrics(
  tempF: number,
  rhPct = 70,
  opts?: PsychrometricOptions,
): Psychrometrics {
  const tempC = fahrenheitToCelsius(tempF);
  const rh = clamp(rhPct, 5, 100);

  // AERWQa coefficients (water) & AERQi coefficients (ice)
  const satVaporWaterHpa = 6.1094 * Math.exp((17.625 * tempC) / (tempC + 243.04));
  const satVaporIceHpa =
    tempC <= 0
      ? 6.1121 * Math.exp((22.587 * tempC) / (tempC + 273.86))
      : satVaporWaterHpa;

  const vaporPressureHpa = satVaporWaterHpa * (rh / 100);
  const vpdHpa = Math.max(0, satVaporWaterHpa - vaporPressureHpa);

  const lw = Math.log(Math.max(1e-4, vaporPressureHpa / 6.1094));
  const dewPointC = (243.04 * lw) / (17.625 - lw);

  const li = Math.log(Math.max(1e-4, vaporPressureHpa / 6.1121));
  const frostPointC =
    tempC <= 2
      ? (273.86 * li) / (22.587 - li)
      : dewPointC;

  const wetBulbC = computeWetBulbC(tempC, rh);
  const rad = computeSurfaceRadiativeCooling({
    tempF,
    rhPct: rh,
    cloudCoverPct: opts?.cloudCoverPct,
    windMph: opts?.windMph,
    shortwaveWm2: opts?.shortwaveWm2,
    isDay: opts?.isDay,
  });

  const iceSupersaturation = satVaporIceHpa > 0 ? vaporPressureHpa / satVaporIceHpa : 0;

  // Real radiative/surface frost nucleates below ~44F air when humid enough or <= frost point
  let frostPotential = 0;
  const effTempF = opts ? Math.min(tempF, rad.surfaceTempF + 1.5) : tempF;
  if (effTempF <= 45) {
    const tempDrive = clamp((45 - effTempF) / 45, 0, 1);
    const satBoost = clamp((iceSupersaturation - 0.55) / 0.55, 0.12, 1.15);
    const dewDeficitF = Math.max(0, effTempF - frostPointFOr(frostPointC));
    const depressionFactor = clamp(1 - dewDeficitF / 24, 0.2, 1.0);
    const radBoost = opts ? rad.radiationFrostRisk * 0.22 : 0;
    frostPotential = clamp(tempDrive * 0.65 * satBoost + depressionFactor * 0.35 * tempDrive + radBoost, 0.04, 1);
  }

  return {
    tempC: Number(tempC.toFixed(2)),
    dewPointF: Number(celsiusToFahrenheit(dewPointC).toFixed(1)),
    frostPointF: Number(celsiusToFahrenheit(frostPointC).toFixed(1)),
    wetBulbF: Number(celsiusToFahrenheit(wetBulbC).toFixed(1)),
    vpdHpa: Number(vpdHpa.toFixed(2)),
    surfaceTempF: rad.surfaceTempF,
    radiativeCoolingF: rad.radiativeCoolingF,
    satVaporWaterHpa: Number(satVaporWaterHpa.toFixed(2)),
    satVaporIceHpa: Number(satVaporIceHpa.toFixed(2)),
    vaporPressureHpa: Number(vaporPressureHpa.toFixed(2)),
    iceSupersaturation: Number(iceSupersaturation.toFixed(3)),
    frostPotential: Number(frostPotential.toFixed(3)),
  };
}

function frostPointFOr(frostPointC: number): number {
  return celsiusToFahrenheit(frostPointC);
}

/**
 * Hedstrom & Pomeroy (1998) fresh snowfall bulk density (kg/m^3) from air temperature.
 */
export function freshSnowDensityKgM3(tempC: number): number {
  const t = Math.min(2, Math.max(-35, tempC));
  const rho = 67.9 + 51.25 * Math.exp(t / 2.59);
  return clamp(rho, 65, 280);
}

/**
 * Parameterized surface snow liquid water content (LWC, volumetric fraction 0..0.14).
 */
export function estimateLiquidWaterContent(
  tempC: number,
  isRaining: boolean,
  solarFactor = 0,
): number {
  let lwc = 0;
  if (tempC > -1.5) {
    lwc += clamp((tempC + 1.5) / 14, 0, 0.09);
  }
  if (isRaining) {
    lwc += 0.045;
  }
  if (solarFactor > 0 && tempC > -3) {
    lwc += clamp(solarFactor, 0, 1) * 0.025;
  }
  return clamp(lwc, 0, 0.14);
}

/**
 * Li & Pomeroy (1997) threshold wind speed at 10 m (converted to mph) required
 * to initiate saltation and spindrift transport from unconsolidated surface snow.
 */
export function saltationThresholdMph(densityKgM3: number, lwc: number): number {
  const dryBaseMs = 6.975 + 0.036 * Math.max(0, densityKgM3 - 75);
  const wetBondBoostMs = lwc > 0.005 ? 3.5 + lwc * 55 : 0;
  return (dryBaseMs + wetBondBoostMs) * 2.23694;
}

/**
 * Sturm, Holmgren, Konig & Morris (1997, J. Glaciol. 43:26-41) empirical effective thermal
 * conductivity of seasonal snow k_eff (W/(m*K)) from bulk density rho (kg/m^3).
 */
export function computeSnowThermalConductivity(densityKgM3: number): number {
  const rhoGcm3 = clamp(densityKgM3, 50, 650) / 1000;
  if (rhoGcm3 < 0.156) {
    return clamp(0.023 + 0.234 * rhoGcm3, 0.024, 0.12);
  }
  return clamp(0.138 - 1.01 * rhoGcm3 + 3.233 * rhoGcm3 * rhoGcm3, 0.055, 1.15);
}

/**
 * Pomeroy & Gray (1990, Water Resour. Res. 26:1583) & Tabler (1975) normalized snow
 * transport mass flux index (saltation + turbulent suspension) once 10 m wind exceeds
 * the Li & Pomeroy (1997) threshold.
 */
export function computeWindDriftMassFlux(
  windMph: number,
  densityKgM3: number,
  lwc: number,
): number {
  const uSaltMph = saltationThresholdMph(densityKgM3, lwc);
  if (windMph <= uSaltMph) return 0;
  const uMs = windMph * 0.44704;
  const uSaltMs = uSaltMph * 0.44704;
  const excessCube = Math.max(0, uMs * uMs * uMs - uSaltMs * uSaltMs * uSaltMs);
  return clamp((excessCube / 2200) * (1 - clamp(lwc * 5.5, 0, 0.85)), 0, 2.5);
}

/**
 * Colbeck (1997, J. Glaciol.) & Szabo & Schneebeli (2007, Geophys. Res. Lett. 34)
 * thermally activated ice-grain neck sintering strength factor. Sub-freezing temps near 0C
 * sinter rapidly via surface diffusion/vapor transport; bitter cold sinters far more slowly.
 */
export function snowNeckSinterFactor(
  sinterAgeSec: number,
  tempC: number,
  crustStrength = 0,
): number {
  const age = Math.max(0.25, sinterAgeSec);
  const tK = clamp(tempC, -45, 2) + 273.15;
  const arrhenius = Math.exp(-5.4e3 * (1 / tK - 1 / 273.15));
  const neckGrowth = 0.42 + 0.85 * clamp(Math.sqrt(age / 32) * arrhenius, 0, 1.35);
  return neckGrowth * (1 + clamp(crustStrength, 0, 1) * 2.4);
}

/**
 * Multi-mechanism viscoplastic snow compaction solver conserving dry snow water equivalent
 * (SWE = rho * h):
 *   1. Viscous overburden creep: Kojima (1967) & Anderson (1976, NWS-19) viscosity eta(T, rho).
 *   2. Equi-temperature destructive metamorphism: Jordan (1991, SNTHERM.89) low-density settling.
 *   3. Wet-snow capillary lubrication: Brun et al. (1989, Crocus) & Colbeck (1979).
 *   4. Saltation wind-packing: Liston et al. (2007, SnowModel) & Vionnet et al. (2012).
 */
export function stepSnowCompaction(input: SnowCompactionInput): SnowCompactionResult {
  const depthPx = Math.max(0, input.depthPx);
  const rho0 = clamp(input.densityKgM3, 60, 480);
  const maxCompactedRho = 460;
  const hM = clamp(depthPx * 0.012, 0, 3.6);
  const sweKgM2 = rho0 * hM;

  if (depthPx <= 0.1 || input.dt <= 0) {
    return {
      nextDensityKgM3: rho0,
      nextDepthPx: depthPx,
      settlementPx: 0,
      strainRatePerSec: 0,
      metamorphicRatePerSec: 0,
      overburdenRatePerSec: 0,
      windPackingRatePerSec: 0,
      sweKgM2: Number(sweKgM2.toFixed(3)),
      compactionRatio: 1,
    };
  }

  const tBelowZeroK = Math.max(0, -Math.min(0, input.tempC));
  const lwc = clamp(input.lwc, 0, 0.14);
  const dt = Math.max(0, Math.min(0.25, input.dt));
  const accel = clamp(input.timeAcceleration ?? 1, 1, 1200);

  // 1. Kojima (1967) / Anderson (1976) viscoplastic overburden creep
  const g = 9.81;
  const overburdenPa = 0.5 * rho0 * g * Math.max(0.015, hM);
  const eta0 = 3.6e6;
  const c3 = 0.08;
  const c4 = 0.021;
  const etaC = eta0 * Math.exp(c3 * tBelowZeroK + c4 * rho0);
  const wetBoost = 1 + 12.5 * lwc;
  const overburdenRatePerSec = (overburdenPa / Math.max(1e4, etaC)) * wetBoost;

  // 2. Jordan (1991, SNTHERM.89) destructive metamorphism settling (fastest at fresh low density)
  const excessRho = Math.max(0, rho0 - 150);
  const c1 = 2.778e-6;
  const c2 = 0.04;
  const metamorphicRatePerSec =
    c1 * Math.exp(-c2 * tBelowZeroK - excessRho / 46) * (1 + 8.0 * lwc);

  // 3. Liston et al. (2007) mechanical wind-packing above saltation threshold
  const driftFlux = computeWindDriftMassFlux(input.windMph ?? 0, rho0, lwc);
  const windPackingRatePerSec = driftFlux > 0 && rho0 < 340 ? driftFlux * 1.4e-5 : 0;

  const strainRatePerSec = overburdenRatePerSec + metamorphicRatePerSec + windPackingRatePerSec;
  const fracCompact = clamp(strainRatePerSec * dt * accel, 0, 0.04);
  const nextDensityKgM3 = clamp(rho0 / Math.max(0.5, 1 - fracCompact), rho0, maxCompactedRho);
  const compactionRatio = rho0 / nextDensityKgM3;
  const nextDepthPx = Math.max(0.1, depthPx * compactionRatio);
  const settlementPx = Math.max(0, depthPx - nextDepthPx);

  return {
    nextDensityKgM3: Number(nextDensityKgM3.toFixed(2)),
    nextDepthPx: Number(nextDepthPx.toFixed(4)),
    settlementPx: Number(settlementPx.toFixed(5)),
    strainRatePerSec: Number(strainRatePerSec.toExponential(4)),
    metamorphicRatePerSec: Number(metamorphicRatePerSec.toExponential(4)),
    overburdenRatePerSec: Number(overburdenRatePerSec.toExponential(4)),
    windPackingRatePerSec: Number(windPackingRatePerSec.toExponential(4)),
    sweKgM2: Number((nextDensityKgM3 * nextDepthPx * 0.012).toFixed(3)),
    compactionRatio: Number(compactionRatio.toFixed(6)),
  };
}

/**
 * Ashton (1986) & Lepparanta (1983) modified Stefan ice accretion with Sturm et al. (1997)
 * insulating snowpack thermal resistance. Returns updated ice thickness in mm.
 */
export function stepStefanIceThicknessMm(
  iceThicknessMm: number,
  tempC: number,
  snowDepthPx = 0,
  snowDensityKgM3 = 120,
  windMph = 6,
  dt = 0.016,
): number {
  const hIceMm = Math.max(0.5, iceThicknessMm);
  if (tempC >= -0.2 || dt <= 0) {
    const meltMm = tempC > 0 ? Math.max(0, tempC) * (0.04 + windMph * 0.004) * dt * 15 : 0;
    return Math.max(0, hIceMm - meltMm);
  }
  const rhoIce = 917;
  const latentFreezeJkg = 334000;
  const kIce = 2.18;
  const hIceM = hIceMm * 0.001;
  const hSnowM = Math.max(0, snowDepthPx * 0.012);
  const kSnow = computeSnowThermalConductivity(snowDensityKgM3);
  const hAirM = 0.025 / (1 + windMph * 0.08);
  const thermalResist = hIceM / kIce + (hSnowM > 0 ? hSnowM / kSnow : 0) + hAirM;
  const dhDtMs = ((0 - tempC) / (rhoIce * latentFreezeJkg)) / Math.max(0.01, thermalResist);
  return clamp(hIceMm + dhDtMs * 1000 * dt * 240, 0.5, 280);
}

/**
 * Mohr-Coulomb snow stability evaluation combining Mellor (1975) sintered cohesion,
 * exponential capillary/bond degradation from LWC (Reiweger et al. 2015 / Bobillier et al. 2020),
 * slope inclination, overhang geometry, and wind shear drag.
 */
export function evaluateMohrCoulombSlough(input: MohrCoulombInput): MohrCoulombResult {
  if (input.depthPx < 2.2) {
    return { factorOfSafety: 9.99, shouldSlough: false, mode: 'none', releaseFraction: 0 };
  }

  // Convert visual ledger accumulation pixels into effective slab thickness (~1 px -> 1.2 cm)
  const hM = clamp(input.depthPx * 0.012, 0.02, 0.42);
  const rho = clamp(input.densityKgM3, 65, 450);
  const g = 9.81;
  const slope = clamp(Math.abs(input.slopeRad), 0.02, Math.PI * 0.49);

  // Overhang cornices concentrate cantilevered tensile + shear load
  const overhangFactor = input.isOverhang ? 1.55 : 1.0;
  const sigmaN = rho * g * hM * Math.cos(slope);

  // Wind turbulent skin friction + form drag ~ 0.016 * U^2 Pa
  const windMs = Math.max(0, input.windMph) * 0.44704;
  const tauWind = 0.014 * windMs * windMs;
  const tauGrav = rho * g * hM * Math.sin(slope) * overhangFactor;
  const tauDrive = Math.max(1e-3, tauGrav + tauWind);

  // Cohesive strength grows with density, Colbeck/Szabo thermally activated neck sintering,
  // and melt-freeze ice crust; degrades exponentially as LWC rises (Reiweger et al. 2015)
  const bondGrowth = snowNeckSinterFactor(input.sinterAgeSec, input.lwc > 0.01 ? -0.5 : -6, input.crustStrength ?? 0);
  const cDry = (12 + Math.pow(rho / 100, 2.2) * 34) * bondGrowth;
  const cohesion = cDry * Math.exp(-18 * clamp(input.lwc, 0, 0.14));

  // Internal friction angle weakens when saturated with liquid meltwater
  const phiRad = (clamp(38 - input.lwc * 150, 16, 40) * Math.PI) / 180;
  const tauStrength = cohesion + sigmaN * Math.tan(phiRad);
  const fos = tauStrength / tauDrive;

  const saltMph = saltationThresholdMph(rho, input.lwc);
  if (input.lwc < 0.012 && input.windMph >= saltMph && slope < 0.72) {
    return {
      factorOfSafety: Number(fos.toFixed(2)),
      shouldSlough: true,
      mode: 'dry_spindrift',
      releaseFraction: clamp((input.windMph - saltMph) / 22, 0.14, 0.42),
    };
  }

  if (fos < 1.0) {
    if (input.lwc >= 0.022) {
      return {
        factorOfSafety: Number(fos.toFixed(2)),
        shouldSlough: true,
        mode: 'wet_slush',
        releaseFraction: clamp(0.45 + (1 - fos) * 0.55, 0.45, 0.92),
      };
    }
    return {
      factorOfSafety: Number(fos.toFixed(2)),
      shouldSlough: true,
      mode: 'slab_fracture',
      releaseFraction: clamp(0.38 + (1 - fos) * 0.5, 0.35, 0.85),
    };
  }

  return {
    factorOfSafety: Number(fos.toFixed(2)),
    shouldSlough: false,
    mode: 'none',
    releaseFraction: 0,
  };
}

/**
 * Nakaya (1954) & Libbrecht (2005, 2022) ice crystal habit probability distribution over
 * the 6 snow sprite habits:
 *   0: Stellar Dendrite, 1: Sector Plate, 2: Solid Hex Plate,
 *   3: Needle/Column Prism, 4: Rimed Graupel Cluster, 5: Fluffy Aggregate Bokeh.
 */
export function selectCrystalHabitWeights(tempC: number, rhPct = 82): CrystalHabitProfile {
  const highSat = clamp((rhPct - 65) / 35, 0, 1);

  let dendrite: number;
  let sector: number;
  let plate: number;
  let needle: number;
  let graupel: number;
  let bokeh: number;
  let dominantHabitLabel: string;

  if (tempC >= -2.5) {
    // Near-melting wet plates + large rimed aggregates / graupel
    plate = 0.24;
    bokeh = 0.34;
    graupel = 0.24;
    sector = 0.1;
    dendrite = 0.04;
    needle = 0.04;
    dominantHabitLabel = 'Wet Aggregates & Graupel';
  } else if (tempC >= -10) {
    // Nakaya column/needle regime (-3C to -10C)
    needle = 0.44 + 0.12 * (1 - highSat);
    graupel = 0.18 + 0.08 * highSat;
    sector = 0.12;
    plate = 0.12;
    bokeh = 0.08;
    dendrite = 0.06;
    dominantHabitLabel = 'Atmospheric Needles & Columns';
  } else if (tempC >= -18.5) {
    // Peak dendritic growth zone (-12C to -18C, especially high supersaturation)
    dendrite = 0.46 + 0.16 * highSat;
    sector = 0.24;
    bokeh = 0.14;
    plate = 0.08;
    needle = 0.04;
    graupel = 0.04;
    dominantHabitLabel = 'Stellar Dendrites (-15C DGZ)';
  } else {
    // Cold arctic plates, columns, and small diamond dust prisms (< -18.5C)
    plate = 0.36;
    needle = 0.28;
    sector = 0.2;
    dendrite = 0.08;
    graupel = 0.04;
    bokeh = 0.04;
    dominantHabitLabel = 'Arctic Plates & Prisms';
  }

  const total = dendrite + sector + plate + needle + graupel + bokeh;
  return {
    weights: [
      dendrite / total,
      sector / total,
      plate / total,
      needle / total,
      graupel / total,
      bokeh / total,
    ],
    dominantHabitLabel,
  };
}

export function sampleCrystalHabit(weights: CrystalHabitWeights, u: number): 0 | 1 | 2 | 3 | 4 | 5 {
  const target = clamp(u, 0, 0.999999);
  let acc = 0;
  for (let i = 0; i < 6; i++) {
    acc += weights[i]!;
    if (target <= acc) return i as 0 | 1 | 2 | 3 | 4 | 5;
  }
  return 0;
}

/**
 * Heymsfield & Westbrook (2010, J. Atmos. Sci. 67) modified Best-number X -> Re -> terminal
 * velocity (m/s) incorporating particle mass (mg), diameter (mm), projected area ratio Ar,
 * and pressure/temperature-dependent moist-air properties.
 */
export function heymsfieldWestbrookFallSpeedMs(
  diameterMm: number,
  areaRatio: number,
  massMg: number,
  tempC = -5,
  pressureHpa = 1013.25,
  rhPct = 75,
): number {
  const D = Math.max(0.2, diameterMm) * 1e-3;
  const Ar = clamp(areaRatio, 0.12, 0.98);
  const m = Math.max(0.002, massMg) * 1e-6;
  const air = computeAirProperties(tempC, pressureHpa, rhPct);
  const rhoAir = air.densityKgM3;
  const eta = air.viscosityPaS;
  const g = 9.81;

  const X = (rhoAir / (eta * eta)) * ((8 * m * g) / (Math.PI * Math.sqrt(Ar)));
  const c0 = 0.35;
  const delta0 = 8.0;
  const inner = 1 + (4 * Math.sqrt(Math.max(0, X))) / (delta0 * delta0 * Math.sqrt(c0));
  const Re = (delta0 * delta0 * 0.25) * Math.pow(Math.sqrt(inner) - 1, 2);
  const vt = (Re * eta) / (rhoAir * D);
  return clamp(vt, 0.22, 5.2);
}

/**
 * Marshall & Palmer (1948) slope parameter Lambda (mm^-1) and median volume diameter D0 (mm).
 */
export function marshallPalmerLambda(rainRateMmH: number): { lambdaMmInv: number; medianDropMm: number } {
  const r = clamp(rainRateMmH, 0.1, 120);
  const lambdaMmInv = 4.1 * Math.pow(r, -0.21);
  return {
    lambdaMmInv: Number(lambdaMmInv.toFixed(3)),
    medianDropMm: Number((3.67 / lambdaMmInv).toFixed(2)),
  };
}

export function sampleRaindropDiameterMm(rainRateMmH: number, u: number): number {
  const { lambdaMmInv } = marshallPalmerLambda(rainRateMmH);
  const d = -Math.log(Math.max(0.015, 1 - clamp(u, 0.02, 0.985))) / lambdaMmInv;
  return clamp(d, 0.3, 5.2);
}

/**
 * Atlas, Srivastava & Sekhon (1973) exponential fit to Gunn-Kinzer / Beard (1976) drop
 * terminal velocity (m/s) with Foote & du Toit (1969) air-density scaling.
 */
export function raindropTerminalVelocityMs(
  diameterMm: number,
  pressureHpa = 1013.25,
  tempC = 15,
): number {
  const d = clamp(diameterMm, 0.2, 6.0);
  const air = computeAirProperties(tempC, pressureHpa, 80);
  const densityScale = Math.pow(1.225 / Math.max(0.45, air.densityKgM3), 0.4);
  const vt = (9.65 - 10.3 * Math.exp(-0.6 * d)) * densityScale;
  return clamp(vt, 0.75, 11.2);
}

/**
 * Beard & Chuang (1987) equilibrium raindrop axis ratio b/a (1.0 = sphere, < 1 = oblate).
 */
export function raindropAxisRatio(diameterMm: number): number {
  const d = clamp(diameterMm, 0.2, 6.0);
  if (d <= 1.0) return 1.0;
  const ratio = 1.0048 + 0.00057 * d - 0.02628 * d * d + 0.003682 * d * d * d - 0.0001677 * Math.pow(d, 4);
  return clamp(ratio, 0.56, 1.0);
}

/**
 * Furmidge (1962) critical drop radius (mm) required to overcome contact-angle hysteresis on glass.
 */
export function furmidgeCriticalRadiusMm(
  tiltRad = Math.PI / 2,
  advancingDeg = 72,
  recedingDeg = 42,
): number {
  const sigma = 0.0728; // water-air surface tension N/m
  const rho = 998;
  const g = 9.81;
  const sinTilt = Math.max(0.08, Math.sin(clamp(tiltRad, 0.08, Math.PI * 0.5)));
  const hyst = Math.max(
    0.05,
    Math.cos((recedingDeg * Math.PI) / 180) - Math.cos((advancingDeg * Math.PI) / 180),
  );
  const capRadiusM = Math.sqrt((3 * sigma * hyst) / (2 * rho * g * sinTilt));
  return clamp(capRadiusM * 1000, 0.8, 6.5);
}

/**
 * Heymsfield & Wright (2014) hailstone terminal velocity scaling (~13.96 * sqrt(D_cm)).
 */
export function hailTerminalVelocityMs(diameterMm: number): number {
  const dCm = clamp(diameterMm, 4, 75) / 10;
  return clamp(13.96 * Math.sqrt(dCm), 8.5, 38);
}

/**
 * Makkonen (2000) wet-vs-dry glaze accretion and pending-drip icicle growth balance.
 */
export function makkonenFreezingFraction(
  tempC: number,
  windMph: number,
  precipMmH: number,
): MakkonenIcicleState {
  if (tempC >= 1.5) {
    return {
      freezingFraction: 0,
      icicleGrowthRate: 0,
      dripFraction: 1,
      basalDetachmentRisk: clamp(0.45 + tempC * 0.16, 0.45, 1),
    };
  }
  const supercool = clamp(-tempC, 0, 20);
  const windFactor = 0.55 + clamp(windMph / 35, 0, 1.4);
  const waterLoad = 0.5 + clamp(precipMmH / 6, 0, 2.2);
  const freezingFraction = clamp((supercool * windFactor) / (supercool * windFactor + 2.8 * waterLoad), 0.15, 0.98);
  const dripFraction = clamp(1 - freezingFraction, 0.02, 0.85);
  // Maximum icicle elongation requires balanced runoff water AND heat removal (moderate sub-freezing + drip supply)
  const icicleGrowthRate = clamp(Math.sin(Math.PI * freezingFraction) * Math.min(1.6, supercool / 4 + 0.35), 0.05, 1.4);
  const basalDetachmentRisk = tempC > -0.6 ? clamp(0.42 + (tempC + 0.6) * 0.35, 0.42, 0.95) : 0.06;
  return {
    freezingFraction: Number(freezingFraction.toFixed(3)),
    icicleGrowthRate: Number(icicleGrowthRate.toFixed(3)),
    dripFraction: Number(dripFraction.toFixed(3)),
    basalDetachmentRisk: Number(basalDetachmentRisk.toFixed(3)),
  };
}

/**
 * Koschmieder (1924) & Stoelinga-Warner (1999) Beer-Lambert visibility extinction alpha.
 */
export function koschmiederOpticalAlpha(visibilityKm: number, pathLengthKm = 0.18): number {
  const v = Math.max(0.05, visibilityKm);
  const beta = 3.912 / v;
  const transmittance = Math.exp(-beta * Math.max(0.01, pathLengthKm));
  return clamp(1 - transmittance, 0, 0.85);
}

/**
 * Hygroscopic aerosol growth (Petters & Kreidenweis 2007 kappa-Kohler theory, kappa=0.61 marine),
 * Beysens (1995, 2006) dropwise breath-figure condensation nucleation from dewpoint depression,
 * and Mie forward-scattering bloom factor. Operates cleanly at mild coastal temperatures (e.g. 57F)
 * with zero freezing or frost output.
 */
export function computeHumidityAtmosphere(
  tempF: number,
  rhPct: number,
  windMph = 6,
): HumidityAtmosphere {
  const rh = clamp(Number.isFinite(rhPct) ? rhPct : 60, 5, 100);
  const psychro = computePsychrometrics(tempF, rh);
  const dewDepressionF = Math.max(0, Number((tempF - psychro.dewPointF).toFixed(1)));

  // Marine sea-salt / coastal urban hygroscopicity kappa = 0.61
  const aw = Math.min(0.985, rh / 100);
  const kappa = 0.61;
  const kohlerGrowthFactor = Number(Math.pow(1 + (kappa * aw) / Math.max(0.015, 1 - aw), 1 / 3).toFixed(3));

  // Beysens breath-figure dropwise nucleation rises sharply above RH ~68% as T - Td closes under ~12F
  const rhDrive = clamp((rh - 64) / 36, 0, 1);
  const spreadDrive = clamp(1 - dewDepressionF / 16, 0, 1);
  // Moderate sea breeze accelerates moisture advection up to ~12 mph; high shear partially dries film
  const advectionBoost = 0.88 + 0.16 * clamp(windMph / 10, 0, 1) - 0.1 * clamp((windMph - 22) / 25, 0, 1);
  const rawCond = (rhDrive * 0.58 + Math.pow(rhDrive * spreadDrive, 0.72) * 0.48) * advectionBoost;
  const condensationIndex = Number(clamp(rawCond, 0, 1).toFixed(3));

  const mieBloom = Number(clamp(((kohlerGrowthFactor - 1.15) / 2.4) * (0.4 + 0.6 * spreadDrive), 0, 1).toFixed(3));
  const vaporDensity = Number(clamp(rhDrive * 0.45 + spreadDrive * 0.55, 0, 1).toFixed(3));

  let regime: HumidityRegime = 'comfortable';
  let regimeLabel = 'Balanced Air';
  if (rh < 35) {
    regime = 'arid';
    regimeLabel = 'Dry / Arid';
  } else if (rh >= 92 || (rh >= 86 && dewDepressionF <= 4.5)) {
    regime = 'saturated_fog_bank';
    regimeLabel = 'Saturated Fog-Bank';
  } else if (rh >= 80 || dewDepressionF <= 8.5) {
    regime = 'marine_dew';
    regimeLabel = 'Marine Layer Dew';
  } else if (rh >= 66) {
    regime = 'humid';
    regimeLabel = 'Humid Air';
  }

  return {
    rhPct: Math.round(rh),
    dewPointF: psychro.dewPointF,
    dewDepressionF,
    kohlerGrowthFactor,
    condensationIndex,
    mieBloom,
    vaporDensity,
    regime,
    regimeLabel,
  };
}

/**
 * Penman/Dalton surface drying, snow sublimation, and virga sub-cloud evaporation factor.
 */
export function computeEvaporationRate(
  tempC: number,
  rhPct: number,
  windMph: number,
  shortwaveWm2 = 0,
  albedo = 0.22,
): EvaporationState {
  const rh = clamp(rhPct, 5, 100);
  const esHpa = 6.1094 * Math.exp((17.625 * tempC) / (tempC + 243.04));
  const vpdHpa = Math.max(0, esHpa * (1 - rh / 100));
  const windMs = Math.max(0, windMph) * 0.44704;
  const netSw = Math.max(0, shortwaveWm2) * (1 - clamp(albedo, 0.05, 0.92));

  // Aerodynamic + solar evaporation proxy (normalized film fraction/sec)
  const aero = (0.012 + 0.0085 * windMs) * (vpdHpa / 12);
  const radTerm = netSw / 18000;
  const dryingRatePerSec = clamp(aero + radTerm, 0, 0.28);

  // Ice sublimation is roughly an order of magnitude slower and gated to cold dry air
  const iceEs = tempC <= 0 ? 6.1121 * Math.exp((22.587 * tempC) / (tempC + 273.86)) : esHpa;
  const iceVpd = Math.max(0, iceEs * (1 - rh / 100));
  const sublimationRatePerSec = clamp((0.0014 + 0.0012 * windMs) * (iceVpd / 6), 0, 0.02);

  // Virga shrinkage factor (0 = negligible evaporation, 1 = strong sub-cloud dry-air shrinkage)
  const virgaEvapFactor = clamp((vpdHpa - 5) / 22, 0, 1);

  return {
    vpdHpa: Number(vpdHpa.toFixed(2)),
    dryingRatePerSec: Number(dryingRatePerSec.toFixed(5)),
    sublimationRatePerSec: Number(sublimationRatePerSec.toFixed(5)),
    virgaEvapFactor: Number(virgaEvapFactor.toFixed(3)),
  };
}

/**
 * Physical snowpack surface energy balance: separates sub-freezing persistence, compaction,
 * sublimation, and LWC melt-freeze crust formation from positive-temperature / rain-on-snow melt.
 */
export function stepSnowpackEnergy(input: SnowpackEnergyInput): SnowpackEnergyResult {
  const dt = Math.max(0, Math.min(0.25, input.dt));
  const depth = Math.max(0, input.depthPx);
  const tempC = input.tempC;
  const windMs = Math.max(0, input.windMph) * 0.44704;
  const sw = Math.max(0, input.shortwaveWm2 ?? 0);
  const rainMmH = Math.max(0, input.rainMmH ?? 0);

  // Wiscombe & Warren (1980) / Verseghy (1991) exponential albedo aging reset by fresh snow
  let albedo = clamp(input.albedo, 0.48, 0.9);
  if (input.isSnowing) {
    albedo = Math.min(0.88, albedo + dt * 0.08);
  } else {
    const targetMin = input.lwc > 0.015 || tempC > 0 ? 0.5 : 0.72;
    const decayK = input.lwc > 0.015 || tempC > 0 ? 0.014 : 0.0022;
    albedo = targetMin + (albedo - targetMin) * Math.exp(-decayK * dt);
  }

  const evap = computeEvaporationRate(tempC, input.rhPct, input.windMph, sw, albedo);
  const kEff = computeSnowThermalConductivity(input.densityKgM3);

  if (depth <= 0.01) {
    return {
      meltPx: 0,
      sublimationPx: 0,
      compactionSettlementPx: 0,
      nextLwc: 0,
      nextDensityKgM3: clamp(input.densityKgM3, 65, 460),
      nextCrustStrength: 0,
      nextAlbedo: albedo,
      thermalConductivityWmK: Number(kEff.toFixed(4)),
    };
  }

  // Viscoplastic compaction (Kojima 1967 / Anderson 1976 / Jordan 1991 / Brun et al. 1989)
  const compaction = stepSnowCompaction({
    depthPx: depth,
    densityKgM3: input.densityKgM3,
    tempC,
    lwc: input.lwc,
    windMph: input.windMph,
    dt,
    timeAcceleration: 240,
  });
  let nextDensity = compaction.nextDensityKgM3;
  const compactionSettlementPx = compaction.settlementPx;
  let nextLwc = clamp(input.lwc, 0, 0.14);
  let nextCrust = clamp(input.crustStrength, 0, 1);
  let meltPx = 0;
  let sublimationPx = 0;

  if (tempC <= -0.5 && rainMmH <= 0.05) {
    // Sub-freezing regime: zero bulk melt, slow VPD sublimation, LWC refreezes into hard crust
    sublimationPx = Math.min(depth, evap.sublimationRatePerSec * depth * dt);
    if (nextLwc > 0.002) {
      const refreeze = Math.min(nextLwc, dt * (0.014 + Math.max(0, -tempC) * 0.005));
      nextLwc = Math.max(0, nextLwc - refreeze);
      nextCrust = clamp(nextCrust + refreeze * 6.5, 0, 1);
      nextDensity = clamp(nextDensity + refreeze * 160, 65, 460);
    }
  } else {
    // Positive energy balance: sensible + shortwave + rain-on-snow latent/sensible melt
    const sensibleFactor = Math.max(0, tempC + 0.5) * (0.18 + 0.055 * windMs);
    const shortwaveMelt = (sw * (1 - albedo)) / 140;
    const rainMelt = rainMmH * Math.max(0.2, tempC + 1.5) * 0.065;
    const meltRatePxPerSec = sensibleFactor + shortwaveMelt + rainMelt;
    meltPx = Math.min(depth, meltRatePxPerSec * dt);
    nextLwc = clamp(nextLwc + dt * (0.012 * meltRatePxPerSec + rainMmH * 0.008), 0, 0.14);
    nextCrust = Math.max(0, nextCrust - dt * (0.06 + 0.08 * meltRatePxPerSec));
  }

  return {
    meltPx,
    sublimationPx,
    compactionSettlementPx,
    nextLwc,
    nextDensityKgM3: nextDensity,
    nextCrustStrength: nextCrust,
    nextAlbedo: albedo,
    thermalConductivityWmK: Number(computeSnowThermalConductivity(nextDensity).toFixed(4)),
  };
}

/**
 * NOAA Rothfusz Heat Index, NWS Wind Chill, simplified WBGT, and convective heat shimmer index.
 */
export function computeThermalIndices(
  tempF: number,
  rhPct: number,
  windMph: number,
  shortwaveWm2 = 0,
): ThermalIndices {
  const rh = clamp(rhPct, 5, 100);
  const w = Math.max(0, windMph);

  // NOAA Rothfusz Heat Index (valid >= 80F; Steadman below)
  let heatIndexF: number;
  if (tempF >= 80) {
    const t = tempF;
    let hi =
      -42.379 +
      2.04901523 * t +
      10.14333127 * rh -
      0.22475541 * t * rh -
      0.00683783 * t * t -
      0.05481717 * rh * rh +
      0.00122874 * t * t * rh +
      0.00085282 * t * rh * rh -
      0.00000199 * t * t * rh * rh;
    if (rh < 13 && t >= 80 && t <= 112) {
      hi -= ((13 - rh) / 4) * Math.sqrt((17 - Math.abs(t - 95)) / 17);
    } else if (rh > 85 && t >= 80 && t <= 87) {
      hi += ((rh - 85) / 10) * ((87 - t) / 5);
    }
    heatIndexF = hi;
  } else {
    const steadman = 0.5 * (tempF + 61.0 + (tempF - 68.0) * 1.2 + rh * 0.094);
    heatIndexF = steadman > 80 ? steadman : tempF;
  }

  // NWS Wind Chill (valid <= 50F and wind >= 3 mph)
  const windChillF =
    tempF <= 50 && w >= 3
      ? 35.74 + 0.6215 * tempF - 35.75 * Math.pow(w, 0.16) + 0.4275 * tempF * Math.pow(w, 0.16)
      : tempF;

  // Approximate outdoor WBGT from wet-bulb + solar-adjusted globe
  const twF = celsiusToFahrenheit(computeWetBulbC(fahrenheitToCelsius(tempF), rh));
  const globeDeltaF = clamp(shortwaveWm2 / 95, 0, 14) * clamp(1 - w / 35, 0.45, 1);
  const wbgtEstimateF = 0.7 * twF + 0.2 * (tempF + globeDeltaF) + 0.1 * tempF;

  // Convective refractive-index turbulence (C_n^2 proxy) shimmer strongest in hot, sunny, light-wind conditions
  const heatExcess = clamp((tempF - 76) / 30, 0, 1);
  const solarTerm = clamp(shortwaveWm2 / 750, 0.2, 1.15);
  const calmFactor = clamp(1 - w / 28, 0.25, 1);
  const shimmerIndex = clamp(heatExcess * solarTerm * calmFactor, 0, 1);

  return {
    heatIndexF: Number(heatIndexF.toFixed(1)),
    windChillF: Number(windChillF.toFixed(1)),
    wbgtEstimateF: Number(wbgtEstimateF.toFixed(1)),
    shimmerIndex: Number(shimmerIndex.toFixed(3)),
  };
}

/**
 * Romps et al. (2014, Science 346) convective lightning flash-rate proxy (CAPE * precip),
 * splitting flashes into realistic intracloud (~75%) and cloud-to-ground (~25%) fractions.
 */
export function computeConvectiveLightningRate(
  capeJKg: number,
  precipMmH: number,
  intensity: number,
): ConvectiveLightningProfile {
  const cape = Math.max(0, capeJKg);
  const precip = Math.max(0.2, precipMmH);
  const capeProxy = cape > 0 ? cape : 400 + intensity * 2400;
  const energyProduct = (capeProxy / 1200) * (precip / 8);
  const flashRatePerMin = clamp(1.8 + energyProduct * 9.5 + intensity * 7.5, 1.2, 34);
  const icFraction = clamp(0.72 + (capeProxy > 1800 ? 0.08 : 0), 0.68, 0.85);
  const meanIntervalMs = Math.round(clamp(60000 / flashRatePerMin, 1600, 22000));
  return {
    flashRatePerMin: Number(flashRatePerMin.toFixed(1)),
    icFraction: Number(icFraction.toFixed(2)),
    meanIntervalMs,
  };
}

/**
 * Logarithmic atmospheric boundary-layer wind shear profile u(z)/u_ref in [0.18, 1].
 */
export function logWindProfileFactor(heightNorm: number, roughnessZ0 = 0.04): number {
  const z = clamp(heightNorm, 0.02, 1.0);
  const z0 = clamp(roughnessZ0, 0.002, 0.2);
  const num = Math.log((z + z0) / z0);
  const den = Math.log((1 + z0) / z0);
  return clamp(num / Math.max(1e-4, den), 0.18, 1.0);
}

/**
 * Clift, Grace & Weber (1978, Bubbles, Drops, and Particles) aerodynamic
 * particle relaxation timescale tau_p = v_t / g in seconds, governing how quickly
 * snowflakes, drops, or leaves re-align when gravity/wind rotates.
 */
export function computeParticleRelaxationTimeSec(
  terminalVelMs: number,
  gravityMs2 = 9.80665,
): number {
  const gEff = Math.max(0.5, Math.abs(gravityMs2));
  const vt = Math.max(0.05, Math.abs(terminalVelMs));
  return clamp(vt / gEff, 0.04, 2.5);
}

/**
 * Pruppacher & Beard (1970, Q.J.R. Meteorol. Soc.) / Beard & Chuang (1987, J. Atmos. Sci.)
 * oblate spheroid raindrop equilibrium axis ratio b/a for equivalent spherical diameter in mm.
 */
export function computeRaindropAspectRatio(diameterMm: number): number {
  const d = Math.max(0, diameterMm);
  if (d <= 0.5) return 1.0;
  return clamp(1.03 - 0.062 * d, 0.52, 1.0);
}

/**
 * Tate's Law / Harkins & Brown (1919, JACS 41:499) gravitational Bond number
 * Bo = (rho * g_eff * R^2) / sigma characterizing pendant drop detachment against surface tension.
 */
export function computeBondNumber(
  diameterMm: number,
  effectiveGravityMs2 = 9.80665,
  surfaceTensionNm = 0.0728,
): number {
  const radiusM = Math.max(0.05, diameterMm) * 0.5 * 1e-3;
  const rho = 999.8;
  const gEff = Math.max(0, Math.abs(effectiveGravityMs2));
  const sigma = Math.max(0.01, surfaceTensionNm);
  return (rho * gEff * radiusM * radiusM) / sigma;
}

/**
 * Evaluates pendant droplet detachment from underside ledges using Bond number threshold (Bo >= 0.84).
 */
export function shouldPendantDropDetach(
  diameterMm: number,
  effectiveGravityMs2 = 9.80665,
): boolean {
  return computeBondNumber(diameterMm, effectiveGravityMs2) >= 0.84;
}

/**
 * Petrovic (2003, J. Mater. Sci. 38:1-6) cantilever tapered ice beam maximum bending stress (Pa)
 * at the icicle root under lateral acceleration:
 *   sigma_max = (M * R) / I, with conical beam mass m = (1/3) * pi * R^2 * L * rho,
 *   moment M = m * a_lat * (L / 4), section modulus I / R = (pi / 4) * R^3
 *   => sigma_max = (rho * a_lat * L^2) / (3 * R).
 */
export function computeIcicleFlexuralStressPa(
  lengthPx: number,
  baseRadiusPx: number,
  lateralAccelMs2: number,
  densityKgM3 = 917,
): number {
  const pxToM = 0.008;
  const lengthM = Math.max(0.004, lengthPx * pxToM);
  const radiusM = Math.max(0.002, baseRadiusPx * pxToM);
  const aLat = Math.max(0, Math.abs(lateralAccelMs2));
  return (densityKgM3 * aLat * lengthM * lengthM) / (3 * radiusM);
}

/**
 * Compares cantilever bending stress against wet-notched glaze icicle basal
 * fracture threshold (~12 kPa accounting for thermal root necking & brine channels).
 */
export function shouldIcicleSnap(
  lengthPx: number,
  baseRadiusPx: number,
  lateralAccelMs2: number,
): boolean {
  return computeIcicleFlexuralStressPa(lengthPx, baseRadiusPx, lateralAccelMs2) >= 1.2e4;
}

/**
 * Prandtl-von Karman logarithmic boundary-layer wind scaling from surface elevation frac in [0, 1].
 */
export function computeLogWindProfileFactor(
  heightFracFromBottom: number,
  roughnessZ0 = 0.03,
): number {
  const z = clamp(heightFracFromBottom, 0.005, 2.5);
  const z0 = clamp(roughnessZ0, 0.001, 0.25);
  const ratio = Math.log((z + z0) / z0) / Math.max(1e-4, Math.log((1 + z0) / z0));
  return clamp(ratio, 0.22, 1.25);
}

/**
 * Williamson (1996, Annu. Rev. Fluid Mech. 28:477) Strouhal vortex-shedding flutter
 * frequency f = St * v / L in Hz.
 */
export function computeStrouhalFlutterHz(
  charLengthM: number,
  relSpeedMs: number,
  strouhal = 0.2,
): number {
  const L = Math.max(0.001, charLengthM);
  const v = Math.max(0, Math.abs(relSpeedMs));
  return clamp((strouhal * v) / L, 0.15, 24);
}

/**
 * Aerodynamic Magnus lift acceleration a_M = c_M * (omega x v_rel) perpendicular
 * to instantaneous relative air velocity in 2D screen space.
 */
export function computeMagnusAcceleration(
  spinRadS: number,
  relVx: number,
  relVy: number,
  liftCoeff = 0.12,
): { ax: number; ay: number } {
  const c = liftCoeff * spinRadS;
  return {
    ax: -c * relVy,
    ay: c * relVx,
  };
}

export type FrictionMaterial = 'snow' | 'water' | 'ice' | 'leaves' | 'mist';

export interface MaterialFrictionInput {
  material: FrictionMaterial;
  tempC: number;
  rhPct?: number | undefined;
  lwc?: number | undefined;
  densityKgM3?: number | undefined;
  crustStrength?: number | undefined;
  wetness?: number | undefined;
  isSurfaceFilm?: boolean | undefined;
}

export interface MaterialFrictionResult {
  muStatic: number;
  muKinetic: number;
  cohesionAccelMs2: number;
  slipAngleDeg: number;
  viscosityPas: number;
  gripLabel: string;
}

/**
 * Computes weather-coupled static/kinetic Coulomb friction coefficients,
 * cohesion resistance, and Kestin et al. (1978) dynamic water viscosity from
 * active meteorology & snowpack state:
 *   - Snow: Colbeck (1988); Baurle et al. (2006); Mellor (1975)
 *   - Ice: Bowden & Hughes (1939); Oksanen & Keinonen (1982); Makkonen & Tikanmaki (2014)
 *   - Water / Leaves: Furmidge (1962) contact-angle retention & Kestin et al. (1978) viscosity
 */
export function computeMaterialFriction(input: MaterialFrictionInput): MaterialFrictionResult {
  const tempC = input.tempC;
  const rh = clamp(input.rhPct ?? 65, 5, 100);
  const lwc = clamp(input.lwc ?? 0, 0, 0.3);
  const density = clamp(input.densityKgM3 ?? 120, 45, 920);
  const crust = clamp(input.crustStrength ?? 0, 0, 1);
  const wetness = clamp(input.wetness ?? 0, 0, 1);
  const waterViscPas = clamp(0.001791 * Math.exp(-0.0258 * clamp(tempC, -5, 45)), 0.0005, 0.0024);

  let muStatic: number;
  let muKinetic: number;
  let cohesionAccelMs2: number;
  let gripLabel: string;

  if (input.material === 'water') {
    if (input.isSurfaceFilm) {
      muStatic = clamp(0.16 - 0.10 * wetness, 0.05, 0.18);
      muKinetic = clamp(muStatic * 0.55, 0.025, 0.10);
      cohesionAccelMs2 = clamp(0.26 * (1 - wetness * 0.55), 0.06, 0.32);
      gripLabel = wetness > 0.5 ? 'Wet Film' : 'Thin Dew';
    } else {
      muStatic = 0.012;
      muKinetic = 0.008;
      cohesionAccelMs2 = 0;
      gripLabel = 'Fluid';
    }
  } else if (input.material === 'ice') {
    if (tempC >= -2 || wetness > 0.3) {
      muStatic = clamp(0.065 - wetness * 0.02, 0.04, 0.08);
      muKinetic = clamp(muStatic * 0.48, 0.02, 0.045);
      cohesionAccelMs2 = 0.06;
      gripLabel = 'Slick Wet Ice';
    } else {
      muStatic = clamp(0.08 + (-2 - tempC) * 0.009, 0.08, 0.26);
      muKinetic = clamp(muStatic * 0.50, 0.04, 0.14);
      cohesionAccelMs2 = 0.12 + (tempC < -10 ? 0.12 : 0);
      gripLabel = tempC < -12 ? 'Cold Dry Ice' : 'Glaze Ice';
    }
  } else if (input.material === 'leaves') {
    if (wetness >= 0.45 || rh >= 82) {
      muStatic = clamp(0.68 + wetness * 0.12, 0.66, 0.82);
      muKinetic = 0.40;
      cohesionAccelMs2 = 1.15;
      gripLabel = 'Wet Cling';
    } else if (wetness < 0.25 && rh < 70) {
      muStatic = 0.24;
      muKinetic = 0.13;
      cohesionAccelMs2 = 0.08;
      gripLabel = 'Dry Leaf';
    } else {
      muStatic = 0.42;
      muKinetic = 0.24;
      cohesionAccelMs2 = 0.42;
      gripLabel = 'Damp Leaf';
    }
  } else if (input.material === 'snow') {
    if (lwc >= 0.07 || (tempC > 1.5 && wetness > 0.4)) {
      muStatic = clamp(0.18 - lwc * 0.35, 0.11, 0.20);
      muKinetic = clamp(muStatic * 0.42, 0.05, 0.10);
      cohesionAccelMs2 = 0.12;
      gripLabel = 'Lubricated Slush';
    } else if (tempC <= -8 && lwc < 0.01 && density < 160 && crust < 0.25) {
      muStatic = clamp(0.24 + (tempC + 20) * 0.004, 0.22, 0.30);
      muKinetic = clamp(muStatic * 0.48, 0.10, 0.15);
      cohesionAccelMs2 = 0.16 + crust * 0.3;
      gripLabel = 'Dry Powder';
    } else if (
      (tempC >= -2.5 && lwc >= 0.01 && lwc < 0.07) ||
      (rh >= 78 && tempC > -3.0 && tempC <= 1.2 && crust < 0.45)
    ) {
      muStatic = clamp(0.56 + (0.04 - Math.abs(lwc - 0.035)) * 2.4, 0.52, 0.68);
      muKinetic = clamp(muStatic * 0.54, 0.26, 0.38);
      cohesionAccelMs2 = 0.85 + crust * 0.6;
      gripLabel = 'Sticky Pack';
    } else if (crust >= 0.35) {
      muStatic = clamp(0.45 + crust * 0.32, 0.45, 0.74);
      muKinetic = 0.14;
      cohesionAccelMs2 = 0.75 + crust * 1.1;
      gripLabel = 'Sintered Crust';
    } else {
      muStatic = clamp(0.36 + (tempC + 8) * 0.012 + crust * 0.22, 0.32, 0.48);
      muKinetic = clamp(muStatic * 0.50, 0.14, 0.25);
      cohesionAccelMs2 = 0.35 + crust * 0.45;
      gripLabel = 'Packed Snow';
    }
  } else {
    muStatic = 0;
    muKinetic = 0.02;
    cohesionAccelMs2 = 0;
    gripLabel = 'Gas/Mist';
  }

  return {
    muStatic: Number(muStatic.toFixed(3)),
    muKinetic: Number(muKinetic.toFixed(3)),
    cohesionAccelMs2: Number(cohesionAccelMs2.toFixed(3)),
    slipAngleDeg: Number(((Math.atan(muStatic) * 180) / Math.PI).toFixed(1)),
    viscosityPas: Number(waterViscPas.toFixed(6)),
    gripLabel,
  };
}

/**
 * Evaluates net lateral Coulomb slip acceleration (m/s^2) given gravity
 * components `(gx, gy)`, D'Alembert inertial push `ix`, and material tribology.
 * Returns `0` while static friction holds the mass in place.
 */
export function computeCoulombSlipAccelMs2(
  gx: number,
  gy: number,
  ix: number,
  fric: MaterialFrictionResult,
  currentVelSign = 0,
): number {
  const G = 9.80665;
  const drive = (gx + ix) * G;
  const normalG = Math.max(0, gy) * G;
  if (currentVelSign === 0) {
    const breakaway = fric.muStatic * normalG + fric.cohesionAccelMs2;
    if (Math.abs(drive) <= breakaway) return 0;
    const resist = fric.muKinetic * normalG + fric.cohesionAccelMs2 * 0.25;
    const net = Math.abs(drive) - resist;
    return Math.sign(drive) * Math.max(0.15, net);
  }
  const resist = fric.muKinetic * normalG + fric.cohesionAccelMs2 * 0.25;
  return drive - currentVelSign * resist;
}

export interface RankineVortexResult {
  tangentialWindMs: number;
  radialInflowMs: number;
  pressureDeficitHpa: number;
}

/**
 * Rankine (1882) combined vortex velocity & cyclostrophic pressure deficit:
 * inside core (r <= R): v = Vmax * (r / R); outside core: v = Vmax * (R / r);
 * core pressure deficit: deltaP = rho * Vmax^2.
 */
export function computeRankineVortex(
  rM: number,
  coreRadiusM: number,
  vMaxMs: number,
  airDensityKgM3 = 1.18,
): RankineVortexResult {
  const r = Math.max(0, rM);
  const rc = Math.max(1, coreRadiusM);
  const vmax = Math.max(0, vMaxMs);
  const vTheta = r <= rc ? vmax * (r / rc) : vmax * (rc / r);
  const vRadial = vTheta * 0.28 * Math.exp(-r / (rc * 3.5));
  const deltaPa = airDensityKgM3 * vmax * vmax * Math.exp(-0.5 * Math.pow(r / rc, 1.4));
  return {
    tangentialWindMs: Number(vTheta.toFixed(2)),
    radialInflowMs: Number(vRadial.toFixed(2)),
    pressureDeficitHpa: Number((deltaPa / 100).toFixed(2)),
  };
}

export interface BagnoldSaltationResult {
  thresholdFrictionVelMs: number;
  frictionVelMs: number;
  massFluxKgMS: number;
  isSaltating: boolean;
}

/**
 * Bagnold (1941, "The Physics of Blown Sand and Desert Dunes") threshold friction
 * velocity u_*t = A * sqrt((rho_p - rho_a)/rho_a * g * d) and cubic sand flux
 * q = C * (rho_a / g) * sqrt(d / D) * u_*^3 above threshold.
 */
export function computeBagnoldSaltation(
  windSpeedMs: number,
  grainDiameterMm = 0.25,
  airDensityKgM3 = 1.2,
): BagnoldSaltationResult {
  const g = 9.80665;
  const dM = clamp(grainDiameterMm * 1e-3, 5e-5, 2e-3);
  const rhoParticle = 2650; // Quartz sand
  const A = 0.10;
  const uStarT = A * Math.sqrt(((rhoParticle - airDensityKgM3) / airDensityKgM3) * g * dM);
  const uStar = Math.max(0, windSpeedMs) * 0.055; // Neutrally stratified log-law u_* / U_10m
  if (uStar <= uStarT) {
    return {
      thresholdFrictionVelMs: Number(uStarT.toFixed(3)),
      frictionVelMs: Number(uStar.toFixed(3)),
      massFluxKgMS: 0,
      isSaltating: false,
    };
  }
  const Dref = 0.00025;
  const q = 1.8 * (airDensityKgM3 / g) * Math.sqrt(dM / Dref) * Math.pow(uStar - uStarT, 1) * uStar * uStar;
  return {
    thresholdFrictionVelMs: Number(uStarT.toFixed(3)),
    frictionVelMs: Number(uStar.toFixed(3)),
    massFluxKgMS: Number(Math.max(0, q).toFixed(4)),
    isSaltating: true,
  };
}

/**
 * Holland (1980, MWR 108:1212) tropical cyclone gradient wind radial profile:
 * V(r) = Vmax * ((Rmw / r)^B * exp(1 - (Rmw / r)^B))^(1/2).
 */
export function computeHollandCycloneWind(
  rKm: number,
  rmwKm = 35,
  vMaxMs = 52,
  bParam = 1.55,
): number {
  const r = Math.max(0.5, rKm);
  const rmw = Math.max(2, rmwKm);
  const b = clamp(bParam, 0.9, 2.5);
  const ratio = Math.pow(rmw / r, b);
  const vel = Math.max(0, vMaxMs) * Math.sqrt(Math.max(0, ratio * Math.exp(1 - ratio)));
  return Number(vel.toFixed(2));
}

/**
 * Wilson & Huang (1979, EPSL 44:311) non-spherical volcanic tephra terminal
 * settling speed in air (shape factor F = (b+c)/(2a) ~ 0.55 for jagged ash shards).
 */
export function computeTephraFallVelocityMs(
  diameterMm = 0.6,
  shapeFactor = 0.55,
  rhoAshKgM3 = 2200,
): number {
  const g = 9.80665;
  const d = clamp(diameterMm * 1e-3, 2e-5, 8e-3);
  const F = clamp(shapeFactor, 0.25, 1.0);
  const rhoAir = 1.2;
  const muAir = 1.81e-5;
  // Transition from Stokes + drag coefficient C_d = 24/(Re*F^0.828) + 2*(1-F)
  const stokes = (rhoAshKgM3 * g * d * d * Math.pow(F, 0.828)) / (18 * muAir);
  const cdHigh = 2 * (1.2 - F * 0.45);
  const newtonian = Math.sqrt((4 * rhoAshKgM3 * g * d) / (3 * rhoAir * Math.max(0.35, cdHigh)));
  return Number(clamp(Math.min(stokes, newtonian * 0.92 + stokes * 0.08), 0.04, 14).toFixed(3));
}

/**
 * Simplified Planckian blackbody color approximation for glowing wildfire embers
 * cooling from white-yellow (1150K) through orange (900K) to deep ember red (650K).
 */
export function computeBlackbodyEmberRgb(tempK: number): readonly [number, number, number] {
  const t = clamp((tempK - 620) / (1250 - 620), 0, 1);
  const r = Math.round(clamp(165 + t * 90, 0, 255));
  const g = Math.round(clamp(28 + Math.pow(t, 1.35) * 192, 0, 255));
  const b = Math.round(clamp(6 + Math.pow(t, 2.6) * 135, 0, 255));
  return [r, g, b];
}

/**
 * Sub-zero hexagonal plate-crystal light pillar optical strength (calm nights/twilight <= -10C).
 */
export function computeLightPillarStrength(tempC: number, windMph: number, isDay: boolean): number {
  if (tempC > -8 || windMph > 14) return 0;
  const cold = clamp((-8 - tempC) / 18, 0, 1);
  const calm = clamp(1 - windMph / 14, 0, 1);
  const skyBoost = isDay ? 0.35 : 1.0;
  return Number(clamp(cold * calm * skyBoost, 0, 1).toFixed(3));
}
