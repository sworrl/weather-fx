/**
 * Peer-reviewed atmospheric microphysics, snow mechanics, and optical visibility equations:
 *   1. Psychrometrics & ice supersaturation: Alduchov & Eskridge (1996, J. Appl. Meteorol. 35:601).
 *   2. Snowpack density: Hedstrom & Pomeroy (1998, Hydrol. Process. 12:1611); threshold saltation:
 *      Li & Pomeroy (1997, J. Geophys. Res. 102:21955).
 *   3. Cohesive snow slab / wet-snow sloughing: Mohr-Coulomb failure criterion — Mellor (1975,
 *      IAHS 114), Reiweger, Gaume & Schweizer (2015, Geophys. Res. Lett. 42), Bobillier et al.
 *      (2020, The Cryosphere 14).
 *   4. Ice crystal habit & terminal velocity: Nakaya (1954), Libbrecht (2005 Rep. Prog. Phys. 68;
 *      2022), and Heymsfield & Westbrook (2010, J. Atmos. Sci. 67:2469) Best-number model.
 *   5. Raindrop & hail spectra / fall speeds: Marshall & Palmer (1948, J. Meteorol. 5:165), Beard
 *      (1976) / Atlas, Srivastava & Sekhon (1973, Rev. Geophys. 11:1), Heymsfield & Wright (2014).
 *   6. Glaze/icicle accretion & visibility extinction: Makkonen (2000, Phil. Trans. R. Soc. A 358);
 *      Koschmieder (1924) & Stoelinga & Warner (1999, J. Appl. Meteorol. 38:385).
 */

export interface Psychrometrics {
  tempC: number;
  dewPointF: number;
  frostPointF: number;
  satVaporWaterHpa: number;
  satVaporIceHpa: number;
  vaporPressureHpa: number;
  iceSupersaturation: number;
  frostPotential: number;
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
 * Alduchov & Eskridge (1996) Magnus-Tetens saturation vapor pressure over liquid water (hPa)
 * and ice (hPa), returning dew point, frost point, and ice supersaturation / frost potential.
 */
export function computePsychrometrics(tempF: number, rhPct = 70): Psychrometrics {
  const tempC = fahrenheitToCelsius(tempF);
  const rh = clamp(rhPct, 5, 100);

  // AERWQa coefficients (water) & AERQi coefficients (ice)
  const satVaporWaterHpa = 6.1094 * Math.exp((17.625 * tempC) / (tempC + 243.04));
  const satVaporIceHpa =
    tempC <= 0
      ? 6.1121 * Math.exp((22.587 * tempC) / (tempC + 273.86))
      : satVaporWaterHpa;

  const vaporPressureHpa = satVaporWaterHpa * (rh / 100);

  const lw = Math.log(Math.max(1e-4, vaporPressureHpa / 6.1094));
  const dewPointC = (243.04 * lw) / (17.625 - lw);

  const li = Math.log(Math.max(1e-4, vaporPressureHpa / 6.1121));
  const frostPointC =
    tempC <= 2
      ? (273.86 * li) / (22.587 - li)
      : dewPointC;

  const iceSupersaturation = satVaporIceHpa > 0 ? vaporPressureHpa / satVaporIceHpa : 0;

  // Real radiative/surface frost nucleates below ~44F air when humid enough or <= frost point
  let frostPotential = 0;
  if (tempF <= 45) {
    const tempDrive = clamp((45 - tempF) / 45, 0, 1);
    const satBoost = clamp((iceSupersaturation - 0.55) / 0.55, 0.12, 1.15);
    const dewDeficitF = Math.max(0, tempF - frostPointFOr(frostPointC));
    const depressionFactor = clamp(1 - dewDeficitF / 24, 0.2, 1.0);
    frostPotential = clamp(tempDrive * 0.65 * satBoost + depressionFactor * 0.35 * tempDrive, 0.04, 1);
  }

  return {
    tempC: Number(tempC.toFixed(2)),
    dewPointF: Number(celsiusToFahrenheit(dewPointC).toFixed(1)),
    frostPointF: Number(celsiusToFahrenheit(frostPointC).toFixed(1)),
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

  // Cohesive strength grows with density & sintering time, degrades sharply as LWC rises
  const sinterFactor = 0.45 + 0.75 * clamp(input.sinterAgeSec / 28, 0, 1);
  const cDry = 12 + Math.pow(rho / 100, 2.2) * 34 * sinterFactor;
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
 * velocity (m/s) incorporating particle mass (mg), diameter (mm), and projected area ratio Ar.
 */
export function heymsfieldWestbrookFallSpeedMs(
  diameterMm: number,
  areaRatio: number,
  massMg: number,
): number {
  const D = Math.max(0.2, diameterMm) * 1e-3;
  const Ar = clamp(areaRatio, 0.12, 0.98);
  const m = Math.max(0.002, massMg) * 1e-6;
  const rhoAir = 1.29;
  const eta = 1.72e-5;
  const g = 9.81;

  const X = (rhoAir / (eta * eta)) * ((8 * m * g) / (Math.PI * Math.sqrt(Ar)));
  const c0 = 0.35;
  const delta0 = 8.0;
  const inner = 1 + (4 * Math.sqrt(Math.max(0, X))) / (delta0 * delta0 * Math.sqrt(c0));
  const Re = (delta0 * delta0 * 0.25) * Math.pow(Math.sqrt(inner) - 1, 2);
  const vt = (Re * eta) / (rhoAir * D);
  return clamp(vt, 0.22, 4.8);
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
 * terminal velocity (m/s) for raindrops of equivalent diameter D (mm).
 */
export function raindropTerminalVelocityMs(diameterMm: number): number {
  const d = clamp(diameterMm, 0.2, 6.0);
  const vt = 9.65 - 10.3 * Math.exp(-0.6 * d);
  return clamp(vt, 0.75, 9.4);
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
