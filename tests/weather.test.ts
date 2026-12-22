import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import {
  compareSemver as comparePulseSemver,
  isLoopbackHost,
  renderFleetBadgeSvg,
  renderFleetGraphSvg,
  sanitizeSiteKey,
} from '../workers/pulse/src/index.ts';
import {
  WEATHER_CATALOG,
  isValidWeatherCondition,
  getTierLabel,
  computeOverrideSurface,
  deriveLiveWeatherAndPower,
  isValidHolidayDisplayMode,
  detectHolidayContext,
  detectSpecialEvents,
  parseSpecialEventParam,
  HOLIDAY_DATASET,
  computeAstronomicalSeasonDates,
  computeGoodFriday,
  computeGregorianEaster,
  computeInaugurationDate,
  getHolidaysForYear,
  sensorFrostPower,
  sensorFreezeBadgeLabel,
  getSensorFrostStyle,
  colliderTopYAt,
  colliderBottomYAt,
  maxSnowDepthAtBin,
  parseCssAlpha,
  parseCssBorderRadiusPx,
  hasVisualSurfaceStyle,
  classifyElementGeometry,
  fft1d,
  generateSpectralField2D,
  generateTurbulenceSeries1D,
  CurlWindField,
  computePsychrometrics,
  computeHumidityAtmosphere,
  computeAirProperties,
  computeWetBulbC,
  classifyPrecipPhase,
  computeSurfaceRadiativeCooling,
  computeEvaporationRate,
  stepSnowpackEnergy,
  stepSnowCompaction,
  computeSnowThermalConductivity,
  computeWindDriftMassFlux,
  snowNeckSinterFactor,
  stepStefanIceThicknessMm,
  raindropAxisRatio,
  furmidgeCriticalRadiusMm,
  computeThermalIndices,
  computeConvectiveLightningRate,
  logWindProfileFactor,
  computeParticleRelaxationTimeSec,
  computeRaindropAspectRatio,
  computeBondNumber,
  shouldPendantDropDetach,
  computeIcicleFlexuralStressPa,
  shouldIcicleSnap,
  computeLogWindProfileFactor,
  computeStrouhalFlutterHz,
  computeMagnusAcceleration,
  computeMaterialFriction,
  computeCoulombSlipAccelMs2,
  computeSolarPosition,
  computeLunarPosition,
  computePhysicalSkyPalette,
  detectMeteorShower,
  computeOpticalPhenomena,
  henyeyGreensteinPhase,
  computeAngstromOpticalDepth,
  computeIceHaloMinDeviationDeg,
  BASIN_FILL_LEVELS,
  CLEARING_METHODS,
  FooterBasinEngine,
  mapConditionToBasinMode,
  PERFORMANCE_PROFILES,
  classifyHardwareTier,
  snapDisplayHz,
  shouldRunRafFrame,
  AdaptivePerformanceGovernor,
  type HardwareCapabilities,
  fuseImuMotionSample,
  computeScreenMotionSample,
  computeOrientationTilt,
  computeOrientationGravity3D,
  resolveMotionPhysics,
  DeviceMotionController,
  evaluateMohrCoulombSlough,
  freshSnowDensityKgM3,
  getClearingMethodsForMode,
  heymsfieldWestbrookFallSpeedMs,
  isValidBasinFillLevel,
  pickLeafSpecies,
  koschmiederOpticalAlpha,
  makkonenFreezingFraction,
  marshallPalmerLambda,
  raindropTerminalVelocityMs,
  selectCrystalHabitWeights,
  getTimeSlot,
  getBrandIconSvg,
  buildFleetModalMarkup,
  buildUnifiedAttributionMarkup,
  compareAttributionSemver,
  WFX_VERSION,
  computeCommercialLicenseSignature,
  verifyCommercialLicenseKey,
  resolveGeoConsensus,
  shouldMergeHostAndViewer,
  looksLikeVpn,
  abbreviateCity,
  formatCityRegion,
  describeWmoCode,
  SurfacePhysicsEngine,
  buildContourFromAlpha,
  buildSyntheticGlyphProfile,
  isWordartCandidate,
  sampleBottomAttachX,
  HOLIDAY_PHOTO_SPRITE_COUNTS,
  DEFAULT_LOCAL_HOLIDAY_ASSET_BASE_URL,
  DEFAULT_CDN_HOLIDAY_ASSET_BASE_URL,
  getHolidayAssetBaseUrl,
  setHolidayAssetBaseUrl,
  getHolidayPhotoSpriteCount,
  getHolidayPhotoSpriteUrl,
  detectSolidOuterRingSpreadPx,
  extractPolarRingSignature,
  estimateRingAngleDeltaRad,
  computeTopClearances,
  isElementVisibleAndUnclipped,
  isTransformCollapsedOrClipped,
  computeRankineVortex,
  computeBagnoldSaltation,
  computeHollandCycloneWind,
  computeTephraFallVelocityMs,
  computeBlackbodyEmberRgb,
  computeLightPillarStrength,
  WeatherAudioEngine,
  filterUiExclusionRects,
  clipOutsideUiRects,
  pickSafeMotifSpawn,
  type ActiveCollider,
} from '../dist/core.js';
import {
  DEFAULT_UPDATE_POLICY,
  classifySemverBump,
  deriveReportFailureUrl,
  evaluateUpdateDecision,
  isTriggerPermitted,
  isWithinMaintenanceWindow,
  normalizeRuntimeManifest,
  normalizeUpdatePolicy,
  type WeatherFxUpdatePolicy,
} from '../dist/updater.js';

describe('weatherCatalog', () => {
  it('defines all 20 weather conditions and derives live and manual states', () => {
    assert.equal(WEATHER_CATALOG.length, 20);
    for (const meta of WEATHER_CATALOG) {
      assert.ok(isValidWeatherCondition(meta.id));
    }

    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 0, tempF: 72, isDay: true }, null).condition, 'clear');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 0, tempF: 26, humidity: 82, isDay: false }, null).condition, 'frost');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 3, tempF: 55, cloudCover: 90 }, null).condition, 'cloudy');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 45, tempF: 50 }, null).condition, 'fog');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 48, tempF: 28 }, null).condition, 'freezing_fog');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 63, tempF: 48, rainMm: 3.5 }, null).condition, 'rain');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 66, tempF: 29, precipMm: 1.5 }, null).condition, 'freezing_rain');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 77, tempF: 33, precipMm: 1.2 }, null).condition, 'sleet');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 73, tempF: 26, snowfallCm: 1.8 }, null).condition, 'snow');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 95, tempF: 68 }, null).condition, 'storm');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 96, tempF: 62 }, null).condition, 'hail');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 1, tempF: 58, windGustsMph: 42 }, null).condition, 'wind');
    assert.equal(deriveLiveWeatherAndPower({ available: true, code: 0, tempF: 94, feelsF: 98, isDay: true }, null).condition, 'heat');

    assert.equal(getTierLabel('haze', 3), 'Smoke Haze');
    assert.deepEqual(computeOverrideSurface('haze', 2), { frostPower: 0, glazePower: 0, frostLevel: 0 });
  });

  it('does not invent frost at 57F during winter holidays and spans marginal to extreme ranges', () => {
    const hanukkahEvents = detectSpecialEvents(new Date('2026-12-08T16:00:00-05:00'), 'auto', undefined, 'America/New_York');
    const mildDay = deriveLiveWeatherAndPower(
      { available: true, code: 0, tempF: 57, humidity: 72, isDay: true },
      hanukkahEvents,
    );
    assert.equal(mildDay.condition, 'clear');
    assert.equal(mildDay.frostPower, 0);
    assert.equal(mildDay.frostLevel, 0);

    const marginalChill = deriveLiveWeatherAndPower({ available: true, code: 1, tempF: 43, humidity: 58, isDay: true }, null);
    const extremeFreeze = deriveLiveWeatherAndPower({ available: true, code: 1, tempF: -8, feelsF: -18, humidity: 92, isDay: false }, null);
    assert.equal(marginalChill.rarity, 'marginal');
    assert.ok(marginalChill.intensity < 0.28);
    assert.equal(extremeFreeze.rarity, 'extreme');
    assert.ok(extremeFreeze.intensity >= 0.84);
    assert.ok(extremeFreeze.frostLevel > marginalChill.frostLevel * 3);

    const lightDrizzle = deriveLiveWeatherAndPower({ available: true, code: 51, tempF: 54, precipMm: 0.15 }, null);
    const downpour = deriveLiveWeatherAndPower({ available: true, code: 65, tempF: 58, precipMm: 14 }, null);
    assert.equal(lightDrizzle.rarity, 'marginal');
    assert.equal(downpour.rarity, 'extreme');
  });
});

describe('atmosphericPhysics published equations', () => {
  it('models mild coastal humidity & Beysens condensation without fake frost at 57F', () => {
    const coastal = computeHumidityAtmosphere(57, 95, 8);
    assert.equal(coastal.regime, 'saturated_fog_bank');
    assert.ok(coastal.condensationIndex > 0.7);
    assert.ok(coastal.kohlerGrowthFactor > 1.5);
    assert.ok(coastal.dewDepressionF <= 2.5);

    const arid = computeHumidityAtmosphere(72, 28, 12);
    assert.equal(arid.regime, 'arid');
    assert.ok(arid.condensationIndex < 0.05);

    const fog57 = deriveLiveWeatherAndPower(
      { available: true, code: 45, tempF: 57, humidity: 95, cloudCover: 90, isDay: true },
      null,
    );
    assert.equal(fog57.condition, 'fog');
    assert.equal(fog57.frostPower, 0);
    assert.equal(fog57.glazePower, 0);
  });

  it('calculates Alduchov-Eskridge frost point and saturation contrast cleanly', () => {
    const humid = computePsychrometrics(28, 94);
    const arid = computePsychrometrics(28, 25);
    assert.ok(humid.frostPointF > humid.dewPointF - 0.1);
    assert.ok(humid.frostPotential > arid.frostPotential);
  });

  it('models Mohr-Coulomb snow sloughing across dry spindrift, slab fracture, and wet thaw', () => {
    assert.ok(freshSnowDensityKgM3(0) > freshSnowDensityKgM3(-20));

    const stableFlat = evaluateMohrCoulombSlough({
      depthPx: 5,
      slopeRad: 0.08,
      densityKgM3: 150,
      lwc: 0,
      sinterAgeSec: 20,
      windMph: 6,
      isOverhang: false,
    });
    assert.equal(stableFlat.shouldSlough, false);

    const wetSlope = evaluateMohrCoulombSlough({
      depthPx: 14,
      slopeRad: 0.65,
      densityKgM3: 240,
      lwc: 0.09,
      sinterAgeSec: 2,
      windMph: 8,
      isOverhang: true,
    });
    assert.equal(wetSlope.shouldSlough, true);
    assert.equal(wetSlope.mode, 'wet_slush');
    assert.ok(wetSlope.factorOfSafety < 1.0);

    const windyPowder = evaluateMohrCoulombSlough({
      depthPx: 7,
      slopeRad: 0.15,
      densityKgM3: 80,
      lwc: 0,
      sinterAgeSec: 1,
      windMph: 28,
      isOverhang: false,
    });
    assert.equal(windyPowder.shouldSlough, true);
    assert.equal(windyPowder.mode, 'dry_spindrift');
  });

  it('matches Nakaya-Libbrecht crystal regimes, Heymsfield-Westbrook fall speeds, Marshall-Palmer, Makkonen, and Koschmieder', () => {
    const dgz = selectCrystalHabitWeights(-15, 92);
    const needle = selectCrystalHabitWeights(-6, 75);
    assert.ok(dgz.weights[0]! > dgz.weights[3]!);
    assert.ok(needle.weights[3]! > needle.weights[0]!);

    const airyDendrite = heymsfieldWestbrookFallSpeedMs(3.5, 0.26, 0.12);
    const denseGraupel = heymsfieldWestbrookFallSpeedMs(2.2, 0.84, 0.9);
    assert.ok(denseGraupel > airyDendrite);

    assert.ok(marshallPalmerLambda(20).medianDropMm > marshallPalmerLambda(0.5).medianDropMm);
    assert.ok(raindropTerminalVelocityMs(4.0) > raindropTerminalVelocityMs(0.6));

    const gl = makkonenFreezingFraction(-4, 14, 2.0);
    assert.ok(gl.freezingFraction > 0.2 && gl.freezingFraction < 0.98);
    assert.ok(makkonenFreezingFraction(2.5, 8, 2.0).basalDetachmentRisk > gl.basalDetachmentRisk);

    assert.ok(koschmiederOpticalAlpha(0.25, 0.12) > koschmiederOpticalAlpha(5.0, 0.12));
  });
});

describe('specialEvents', () => {
  it('stacks overlapping Hanukkah and Christmas on Dec 25, 2027', () => {
    const events = detectSpecialEvents(new Date('2027-12-25T14:00:00-05:00'), 'auto', undefined, 'America/New_York');
    const ids = events.map((e) => e.id);
    assert.ok(ids.includes('hanukkah'));
    assert.ok(ids.includes('christmas'));
  });

  it('parses comma-separated event overrides cleanly', () => {
    assert.deepEqual(parseSpecialEventParam('hanukkah,christmas'), ['hanukkah', 'christmas']);
    assert.equal(parseSpecialEventParam('none'), 'none');
    assert.equal(parseSpecialEventParam('auto'), 'auto');
  });

  it('validates all four HolidayDisplayMode options', () => {
    for (const mode of ['ephemeral', 'pill', 'both', 'off']) {
      assert.equal(isValidHolidayDisplayMode(mode), true);
    }
    assert.equal(isValidHolidayDisplayMode('banner'), false);
    assert.equal(isValidHolidayDisplayMode(null), false);
  });

  it('includes all 60 holidays and computes floating, Easter, quadrennial, astronomical, and lunisolar dates', () => {
    assert.equal(HOLIDAY_DATASET.length, 60);
    const categories = new Set(HOLIDAY_DATASET.map((h) => h.category));
    assert.deepEqual([...categories].sort(), [
      'cultural_seasonal',
      'international',
      'us_federal',
      'world_religious',
    ]);

    assert.deepEqual(computeGregorianEaster(2026), { year: 2026, month: 4, day: 5 });
    assert.deepEqual(computeGoodFriday(2026), { year: 2026, month: 4, day: 3 });
    assert.deepEqual(computeGregorianEaster(2027), { year: 2027, month: 3, day: 28 });

    assert.deepEqual(computeInaugurationDate(2025), { year: 2025, month: 1, day: 20 });
    assert.equal(computeInaugurationDate(2026), null);
    assert.deepEqual(computeInaugurationDate(2013), { year: 2013, month: 1, day: 21 });

    const seasons2026 = computeAstronomicalSeasonDates(2026);
    assert.equal(seasons2026.vernalEquinox.month, 3);
    assert.equal(seasons2026.winterSolstice.month, 12);

    const occ2026 = getHolidaysForYear(2026);
    const election = occ2026.find((o) => o.holiday.id === 'election_day');
    const th = occ2026.find((o) => o.holiday.id === 'thanksgiving');
    const bf = occ2026.find((o) => o.holiday.id === 'black_friday');
    const diwali = occ2026.find((o) => o.holiday.id === 'diwali');
    assert.deepEqual(election?.start, { year: 2026, month: 11, day: 3 });
    assert.deepEqual(th?.start, { year: 2026, month: 11, day: 26 });
    assert.deepEqual(bf?.start, { year: 2026, month: 11, day: 27 });
    assert.equal(diwali?.start.year, 2026);

    const han5 = detectSpecialEvents(new Date('2026-12-08T17:00:00-05:00'), 'auto', undefined, 'America/New_York');
    const hObj = han5.find((e) => e.id === 'hanukkah');
    assert.equal(hObj?.night, 5);

    const kwanzaaJan = detectSpecialEvents(new Date('2027-01-01T12:00:00-05:00'), 'auto', undefined, 'America/New_York');
    assert.ok(kwanzaaJan.some((e) => e.id === 'newyear'));
    assert.ok(kwanzaaJan.some((e) => e.id === 'kwanzaa'));
  });
});

describe('branding, commercial key verification, and deployer CLI', () => {
  it('generates distinct 3-tier bespoke SVGs and verifies commercial license keys', () => {
    const sm = getBrandIconSvg('sm');
    const md = getBrandIconSvg('md');
    const lg = getBrandIconSvg('lg');
    assert.ok(sm.includes('<svg') && sm.includes('0 0 24 24'));
    assert.ok(md.includes('<svg') && md.includes('0 0 48 48'));
    assert.ok(lg.includes('<svg') && lg.includes('0 0 96 96'));
    assert.ok(sm.length < md.length && md.length < lg.length);

    assert.equal(verifyCommercialLicenseKey('', 'example.com'), false);
    assert.equal(verifyCommercialLicenseKey('WFX-FT-EXAMPLE-0001-DEADBEEF', 'example.com'), false);
    const sig = computeCommercialLicenseSignature('EXAMPLE', 'A1B2');
    const validKey = `WFX-FT-EXAMPLE-A1B2-${sig}`;
    assert.equal(verifyCommercialLicenseKey(validKey, 'www.example.com'), true);
    assert.equal(verifyCommercialLicenseKey(validKey, 'other-domain.org'), false);

    const wfxEntry = {
      id: 'weather-fx',
      order: 10,
      name: 'Weather-FX',
      brandUrl: 'https://falcontechnix.com/#weather-fx',
      repoUrl: 'https://github.com/sworrl/weather-fx',
      licenseLabel: 'AGPL-3.0',
      accentDark: '#38bdf8',
      accentLight: '#0369a1',
      borderDark: 'rgba(56, 189, 248, 0.24)',
      borderLight: 'rgba(2, 132, 199, 0.22)',
      getIconSvg: (t: 'dark' | 'light') => getBrandIconSvg('sm', { theme: t }),
    };
    const frxEntry = {
      id: 'falcon-reach',
      order: 20,
      name: 'FalconReach',
      brandUrl: 'https://falcontechnix.com/#falcon-reach',
      repoUrl: 'https://github.com/sworrl/falcon-reach',
      licenseLabel: 'AGPL-3.0',
      accentDark: '#ffb454',
      accentLight: '#b45309',
      borderDark: 'rgba(216, 150, 67, 0.28)',
      borderLight: 'rgba(217, 119, 6, 0.24)',
      getIconSvg: (t: 'dark' | 'light') => `<svg data-frx="${t}"></svg>`,
    };

    const singleHtml = buildUnifiedAttributionMarkup([wfxEntry], true);
    assert.ok(singleHtml.includes('class="bar"'));
    assert.ok(!singleHtml.includes('class="bar bar--mingled"'));
    assert.ok(singleHtml.includes('href="https://github.com/sworrl/weather-fx"'));

    const mingledHtml = buildUnifiedAttributionMarkup([frxEntry, wfxEntry], true);
    assert.ok(mingledHtml.includes('class="bar bar--mingled"'));
    assert.ok(mingledHtml.indexOf('Weather-FX') < mingledHtml.indexOf('FalconReach'));
    assert.equal((mingledHtml.match(/by Falcon Technix/g) ?? []).length, 1);
    assert.equal((mingledHtml.match(/class="lic"/g) ?? []).length, 1);
    assert.ok(mingledHtml.includes('href="https://github.com/sworrl"'));

    // Version and waiting-update rendering + package.json parity check
    const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, '..', 'package.json'), 'utf8')) as { version: string };
    assert.equal(WFX_VERSION, pkg.version);
    assert.equal(compareAttributionSemver('1.9.3', '1.9.2'), 1);
    assert.equal(compareAttributionSemver('1.9.2', '1.9.2'), 0);
    assert.equal(compareAttributionSemver('1.9.1', '1.9.2'), -1);

    const versionedHtml = buildUnifiedAttributionMarkup(
      [
        { ...wfxEntry, currentVersion: '1.9.2' },
        { ...frxEntry, currentVersion: '1.3.1' },
      ],
      true,
      new Map([
        ['weather-fx', '1.9.3'],
        ['falcon-reach', '1.3.1'],
      ]),
    );
    assert.ok(versionedHtml.includes('>v1.9.2<'));
    assert.ok(versionedHtml.includes('>v1.3.1<'));
    assert.ok(versionedHtml.includes('Update v1.9.3'));
    assert.ok(!versionedHtml.includes('Update v1.3.1'));
  });

  it('scaffolds Go and Rust deployment bundles cleanly via weather-fx-deploy CLI', () => {
    const cliPath = resolve(import.meta.dirname, '..', 'bin', 'weather-fx-deploy.mjs');
    const goDir = mkdtempSync(join(tmpdir(), 'wfx-deploy-go-'));
    const rustDir = mkdtempSync(join(tmpdir(), 'wfx-deploy-rust-'));
    try {
      execFileSync(
        process.execPath,
        [cliPath, '--non-interactive', '--target', goDir, '--backend', 'go', '--domain', 'test.example', '--mode', 'auto-minor', '--proxy', 'caddy'],
        { encoding: 'utf8' },
      );
      assert.ok(existsSync(join(goDir, 'weather-fx-deploy', 'weatherfx_mount.go.example')));
      assert.ok(existsSync(join(goDir, 'weather-fx-deploy', 'Caddyfile.weather-fx')));
      const goLoader = readFileSync(join(goDir, 'weather-fx-deploy', 'weatherFxRuntime.ts'), 'utf8');
      assert.ok(goLoader.includes('{ React, ReactDOM, jsxRuntime }'));
      assert.ok(goLoader.includes('/weather-fx-runtime/report-failure'));
      const goPolicy = JSON.parse(readFileSync(join(goDir, 'weather-fx-deploy', 'policy.json'), 'utf8'));
      assert.equal(goPolicy.mode, 'auto-minor');

      execFileSync(
        process.execPath,
        [cliPath, '--non-interactive', '--target', rustDir, '--backend', 'rust', '--domain', 'rust.example', '--trigger', 'webhook', '--mode', 'auto-latest', '--proxy', 'nginx'],
        { encoding: 'utf8' },
      );
      assert.ok(existsSync(join(rustDir, 'weather-fx-deploy', 'weatherfx_mount.rs.example')));
      assert.ok(existsSync(join(rustDir, 'weather-fx-deploy', 'nginx-weather-fx.conf')));
    } finally {
      rmSync(goDir, { recursive: true, force: true });
      rmSync(rustDir, { recursive: true, force: true });
    }
  });

  it('normalizes sidecar manifests and runs static --out apply, ETag 304, and rollback via weather-fx-update CLI', async () => {
    const sidecarNormalized = normalizeRuntimeManifest({
      active: true,
      version: '1.2.3',
      commitSha: 'aaaa1111bbbb2222cccc3333',
      jsUrl: '/weather-fx-runtime/aaaa1111bbbb2222cccc3333/weather-fx-runtime.js',
      cssUrl: '/weather-fx-runtime/aaaa1111bbbb2222cccc3333/weather-fx-runtime.css',
      sha256: { js: 'abc', css: 'def' },
    });
    assert.ok(sidecarNormalized);
    assert.equal(sidecarNormalized.assets.js, '/weather-fx-runtime/aaaa1111bbbb2222cccc3333/weather-fx-runtime.js');
    assert.equal(normalizeRuntimeManifest({ active: false, commitSha: 'aaaa1111' }), null);

    const jsV1 = 'console.log("wfx-static-v1");'.repeat(10);
    const cssV1 = '.wfx-pill{color:#fff;}'.repeat(4);
    const jsV2 = 'console.log("wfx-static-v2");'.repeat(10);
    const cssV2 = '.wfx-pill{color:#38bdf8;}'.repeat(4);
    const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

    let ver = 1;
    let sawIfNoneMatch = false;
    const srv = createServer((req, res) => {
      if (req.url === '/repos/sworrl/weather-fx/releases/tags/latest-runtime') {
        const curEtag = `"rel-v${ver}"`;
        if (req.headers['if-none-match'] === curEtag) {
          sawIfNoneMatch = true;
          res.writeHead(304);
          res.end();
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json', ETag: curEtag });
        res.end(
          JSON.stringify({
            tag_name: 'latest-runtime',
            assets: [
              { name: 'manifest.json', url: `${baseUrl}/assets/manifest.json` },
              { name: 'weather-fx-runtime.js', url: `${baseUrl}/assets/weather-fx-runtime.js` },
              { name: 'weather-fx-runtime.css', url: `${baseUrl}/assets/weather-fx-runtime.css` },
            ],
          }),
        );
        return;
      }
      if (req.url === '/assets/manifest.json') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(
          JSON.stringify(
            ver === 1
              ? {
                  version: '1.1.0',
                  commitSha: 'aaaa1111bbbb2222cccc3333',
                  shortSha: 'aaaa1111',
                  branch: 'main',
                  prerelease: false,
                  assets: { js: 'weather-fx-runtime.js', css: 'weather-fx-runtime.css' },
                  sha256: { js: sha256(jsV1), css: sha256(cssV1) },
                }
              : {
                  version: '1.2.0',
                  commitSha: 'dddd4444eeee5555ffff6666',
                  shortSha: 'dddd4444',
                  branch: 'main',
                  prerelease: false,
                  assets: { js: 'weather-fx-runtime.js', css: 'weather-fx-runtime.css' },
                  sha256: { js: sha256(jsV2), css: sha256(cssV2) },
                },
          ),
        );
        return;
      }
      if (req.url === '/assets/weather-fx-runtime.js') {
        res.writeHead(200, { 'Content-Type': 'application/javascript' });
        res.end(ver === 1 ? jsV1 : jsV2);
        return;
      }
      if (req.url === '/assets/weather-fx-runtime.css') {
        res.writeHead(200, { 'Content-Type': 'text/css' });
        res.end(ver === 1 ? cssV1 : cssV2);
        return;
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', () => r()));
    const addr = srv.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;
    const baseUrl = `http://127.0.0.1:${port}`;
    const staticDir = mkdtempSync(join(tmpdir(), 'wfx-static-'));
    const policyPath = join(staticDir, 'policy.json');
    writeFileSync(policyPath, JSON.stringify({ ...DEFAULT_UPDATE_POLICY, mode: 'auto-latest' }));
    const updateCli = resolve(import.meta.dirname, '..', 'bin', 'weather-fx-update.mjs');
    const execFileAsync = promisify(execFile);

    try {
      const { stdout: raw1 } = await execFileAsync(
        process.execPath,
        [updateCli, '--apply', '--json', '--out', staticDir, '--policy', policyPath, '--api-base', baseUrl],
        { encoding: 'utf8' },
      );
      const out1 = JSON.parse(raw1);
      assert.equal(out1.applied, true);
      const m1 = JSON.parse(readFileSync(join(staticDir, 'manifest.json'), 'utf8'));
      assert.equal(m1.active, true);
      assert.equal(m1.commitSha, 'aaaa1111bbbb2222cccc3333');
      assert.ok(existsSync(join(staticDir, 'aaaa1111bbbb2222cccc3333', 'weather-fx-runtime.js')));

      // Second check with same ETag returns 304 Not Modified cleanly
      const { stdout: raw304 } = await execFileAsync(
        process.execPath,
        [updateCli, '--apply', '--json', '--out', staticDir, '--policy', policyPath, '--api-base', baseUrl],
        { encoding: 'utf8' },
      );
      const out304 = JSON.parse(raw304);
      assert.equal(out304.applied, false);
      assert.equal(sawIfNoneMatch, true);

      // Upgrade to v2 and rollback to v1
      ver = 2;
      const { stdout: raw2 } = await execFileAsync(
        process.execPath,
        [updateCli, '--apply', '--json', '--out', staticDir, '--policy', policyPath, '--api-base', baseUrl],
        { encoding: 'utf8' },
      );
      const out2 = JSON.parse(raw2);
      assert.equal(out2.applied, true);
      assert.equal(JSON.parse(readFileSync(join(staticDir, 'manifest.json'), 'utf8')).version, '1.2.0');

      const { stdout: rawRb } = await execFileAsync(
        process.execPath,
        [updateCli, '--rollback', '--json', '--out', staticDir, '--policy', policyPath],
        { encoding: 'utf8' },
      );
      const outRb = JSON.parse(rawRb);
      assert.equal(outRb.rolledBack, true);
      assert.equal(JSON.parse(readFileSync(join(staticDir, 'manifest.json'), 'utf8')).version, '1.1.0');
    } finally {
      srv.closeAllConnections();
      srv.close();
      rmSync(staticDir, { recursive: true, force: true });
    }
  });
});

describe('updatePolicy engine', () => {
  const baseInstalled = { version: '1.2.3', commitSha: 'aaaa1111bbbb2222' };
  const patchRemote = { version: '1.2.4', commitSha: 'cccc3333dddd4444', prerelease: false };
  const minorRemote = { version: '1.3.0', commitSha: 'eeee5555ffff6666', prerelease: false };
  const majorRemote = { version: '2.0.0', commitSha: '99990000aaaa1111', prerelease: false };
  const preRemote = { version: '1.3.1-beta.1', commitSha: '1234567890abcdef', prerelease: true };

  it('evaluates off, notify, and semver auto-update permutations', () => {
    assert.equal(
      evaluateUpdateDecision({ ...DEFAULT_UPDATE_POLICY, enabled: false, mode: 'auto-latest' }, baseInstalled, patchRemote).shouldApply,
      false,
    );
    assert.equal(
      evaluateUpdateDecision({ ...DEFAULT_UPDATE_POLICY, mode: 'off' }, baseInstalled, patchRemote).shouldNotify,
      false,
    );
    const notifyRes = evaluateUpdateDecision({ ...DEFAULT_UPDATE_POLICY, mode: 'notify' }, baseInstalled, minorRemote);
    assert.equal(notifyRes.hasUpdate, true);
    assert.equal(notifyRes.shouldNotify, true);
    assert.equal(notifyRes.shouldApply, false);

    assert.equal(evaluateUpdateDecision({ ...DEFAULT_UPDATE_POLICY, mode: 'auto-patch' }, baseInstalled, patchRemote).shouldApply, true);
    assert.equal(evaluateUpdateDecision({ ...DEFAULT_UPDATE_POLICY, mode: 'auto-patch' }, baseInstalled, minorRemote).shouldApply, false);
    assert.equal(evaluateUpdateDecision({ ...DEFAULT_UPDATE_POLICY, mode: 'auto-minor' }, baseInstalled, minorRemote).shouldApply, true);
    assert.equal(evaluateUpdateDecision({ ...DEFAULT_UPDATE_POLICY, mode: 'auto-minor' }, baseInstalled, majorRemote).shouldApply, false);
    assert.equal(evaluateUpdateDecision({ ...DEFAULT_UPDATE_POLICY, mode: 'auto-major' }, baseInstalled, majorRemote).shouldApply, true);
    assert.equal(evaluateUpdateDecision({ ...DEFAULT_UPDATE_POLICY, mode: 'auto-latest' }, baseInstalled, { version: '1.2.3', commitSha: 'newcommit123456' }).shouldApply, true);
    assert.equal(classifySemverBump('1.2.3', '1.2.4'), 'patch');
    assert.equal(classifySemverBump('1.2.3', '1.3.0'), 'minor');
    assert.equal(classifySemverBump('1.2.3', '2.0.0'), 'major');
  });

  it('defaults to a polling cadence that fits inside one 10 minute update cycle', () => {
    assert.equal(DEFAULT_UPDATE_POLICY.pollIntervalMinutes, 10);
    assert.equal(DEFAULT_UPDATE_POLICY.trigger, 'both');
    assert.equal(normalizeUpdatePolicy({ pollIntervalMinutes: 10 }).pollIntervalMinutes, 10);
    assert.equal(normalizeUpdatePolicy({ pollIntervalMinutes: 10081 }).pollIntervalMinutes, 10080);
  });

  it('supports pinned refs, prerelease gates, triggers, and overnight maintenance windows', () => {
    const pinnedPolicy: WeatherFxUpdatePolicy = {
      ...DEFAULT_UPDATE_POLICY,
      mode: 'pinned',
      pinnedRef: 'eeee5555',
    };
    assert.equal(evaluateUpdateDecision(pinnedPolicy, baseInstalled, minorRemote).shouldApply, true);
    assert.equal(evaluateUpdateDecision(pinnedPolicy, baseInstalled, patchRemote).shouldApply, false);

    assert.equal(evaluateUpdateDecision({ ...DEFAULT_UPDATE_POLICY, allowPrerelease: false }, baseInstalled, preRemote).shouldApply, false);
    assert.equal(evaluateUpdateDecision({ ...DEFAULT_UPDATE_POLICY, allowPrerelease: true }, baseInstalled, preRemote).shouldApply, true);

    assert.equal(isTriggerPermitted({ ...DEFAULT_UPDATE_POLICY, trigger: 'webhook' }, 'webhook'), true);
    assert.equal(isTriggerPermitted({ ...DEFAULT_UPDATE_POLICY, trigger: 'webhook' }, 'poll'), false);
    assert.equal(isTriggerPermitted({ ...DEFAULT_UPDATE_POLICY, trigger: 'manual' }, 'webhook'), false);
    assert.equal(isTriggerPermitted({ ...DEFAULT_UPDATE_POLICY, trigger: 'manual' }, 'manual'), true);

    const overnightWin = { enabled: true, startHourUtc: 22, endHourUtc: 4, daysOfWeek: [0, 1, 2, 3, 4, 5, 6] };
    assert.equal(isWithinMaintenanceWindow(overnightWin, new Date('2026-12-08T23:30:00Z')), true);
    assert.equal(isWithinMaintenanceWindow(overnightWin, new Date('2026-12-08T02:15:00Z')), true);
    assert.equal(isWithinMaintenanceWindow(overnightWin, new Date('2026-12-08T14:00:00Z')), false);

    const clamped = normalizeUpdatePolicy({ pollIntervalMinutes: 0, mode: 'auto-minor' });
    assert.equal(clamped.pollIntervalMinutes, 1);
  });
});

describe('frostGenerator sensor thresholds & non-uniformity', () => {
  it('maps freezer to warm room temperatures accurately', () => {
    assert.equal(sensorFrostPower(-4), 4);
    assert.equal(sensorFrostPower(18), 3);
    assert.equal(sensorFrostPower(34), 2);
    assert.equal(sensorFrostPower(44), 1);
    assert.equal(sensorFrostPower(68), 0);

    assert.equal(sensorFreezeBadgeLabel(-4), 'Deep Freeze');
    assert.equal(sensorFreezeBadgeLabel(18), 'Hard Freeze');
    assert.equal(sensorFreezeBadgeLabel(34), 'Cooler Frost');
    assert.equal(sensorFreezeBadgeLabel(44), 'Chill Mist');
    assert.equal(sensorFreezeBadgeLabel(68), null);
  });

  it('assigns distinct frost dimensions and phase offsets at identical temperatures', () => {
    const styleA = getSensorFrostStyle(34, true, 'chiller-a', 2026);
    const styleB = getSensorFrostStyle(34, true, 'chiller-b', 2026);
    assert.ok(styleA && styleB);
    const differs =
      styleA['--wfx-s-tr-w'] !== styleB['--wfx-s-tr-w'] ||
      styleA['--wfx-s-top-x'] !== styleB['--wfx-s-top-x'] ||
      styleA['--wfx-s-frost-op'] !== styleB['--wfx-s-frost-op'];
    assert.ok(differs);
  });

  it('populates all 4 corners including br, clamps to card dimensions, and overrides legacy site CSS', () => {
    const deepFreeze = getSensorFrostStyle(-10.1, true, 'jb-l2-10', 2026);
    assert.ok(deepFreeze);
    assert.ok(deepFreeze['--wfx-s-frost-tl']);
    assert.ok(deepFreeze['--wfx-s-frost-tr']);
    assert.ok(deepFreeze['--wfx-s-frost-bl']);
    assert.ok(deepFreeze['--wfx-s-frost-br']);
    assert.ok(deepFreeze['--wfx-s-frost-br'] !== 'none');
    assert.ok(deepFreeze['--wfx-s-br-w'] && deepFreeze['--wfx-s-br-h']);

    const compact = getSensorFrostStyle(-10.1, true, 'jb-l2-10', 2026, 150, 95);
    assert.ok(compact);
    for (const k of ['--wfx-s-tl-w', '--wfx-s-tr-w', '--wfx-s-bl-w', '--wfx-s-br-w'] as const) {
      assert.ok(parseInt(compact[k]!, 10) <= 72, `${k} exceeded 48% of 150px`);
    }
    for (const k of ['--wfx-s-tl-h', '--wfx-s-tr-h', '--wfx-s-bl-h', '--wfx-s-br-h'] as const) {
      assert.ok(parseInt(compact[k]!, 10) <= 49, `${k} exceeded 52% of 95px`);
    }

    const css = readFileSync(resolve(import.meta.dirname, '..', 'src', 'styles.css'), 'utf8');
    assert.ok(css.includes('html .jb-sensor-frost[data-sensor-frost]::before'));
    assert.ok(css.includes('--wfx-rt-s-frost-br'));
    assert.ok(css.includes("[data-wfx-frosted='surface']"));
    assert.ok(css.includes(':not(.fixed):not(.sticky):not(.absolute)'));

    const basinSrc = readFileSync(resolve(import.meta.dirname, '..', 'src', 'react', 'FooterBasin.tsx'), 'utf8');
    const layerSrc = readFileSync(resolve(import.meta.dirname, '..', 'src', 'react', 'AtmosphereLayer.tsx'), 'utf8');
    assert.ok(!basinSrc.includes('showDemoFills = true'));
    assert.ok(basinSrc.includes('showBasinBar = false'));
    assert.ok(basinSrc.includes('const showBar = Boolean(showBasinBar);'));
    assert.ok(basinSrc.includes('notifyScrollAtBottom'));
    assert.ok(layerSrc.includes('Boolean(demoMode || (enabled &&'));
    assert.ok(layerSrc.includes('dispatchBasinClear') && layerSrc.includes('dispatchBasinFill'));
  });
});

describe('spectralNoise FFT engine', () => {
  it('recovers signal accurately across forward and inverse fft1d', () => {
    const orig = Float32Array.from([1.5, -0.4, 2.2, 0.0, -1.8, 0.9, 3.1, -0.7]);
    const re = new Float32Array(orig);
    const im = new Float32Array(orig.length);
    fft1d(re, im, false);
    fft1d(re, im, true);
    for (let i = 0; i < orig.length; i++) {
      assert.ok(Math.abs(re[i]! - orig[i]!) < 1e-4);
      assert.ok(Math.abs(im[i]!) < 1e-4);
    }
  });

  it('synthesizes bounded 1D/2D spectral fields sensitive to seed', () => {
    const s1 = generateTurbulenceSeries1D(64, 101);
    assert.equal(s1.length, 64);
    for (const v of s1) assert.ok(v >= -1.0001 && v <= 1.0001);

    const f1 = generateSpectralField2D(32, { seed: 101, anisotropy: 1.8 });
    const f2 = generateSpectralField2D(32, { seed: 202, anisotropy: 1.8 });
    assert.equal(f1.length, 32 * 32);
    let diffSum = 0;
    for (let i = 0; i < f1.length; i++) {
      assert.ok(f1[i]! >= 0 && f1[i]! <= 1);
      diffSum += Math.abs(f1[i]! - f2[i]!);
    }
    assert.ok(diffSum > 10);
  });

  it('samples spatially and temporally varying curl wind vectors', () => {
    const wind = new CurlWindField(2026, 20);
    const a = wind.sample(120, 80, 0.5, 16, 3);
    const b = wind.sample(480, 320, 0.5, 16, 3);
    const c = wind.sample(120, 80, 2.5, 16, 3);
    assert.ok(Number.isFinite(a.vx) && Number.isFinite(a.vy));
    assert.ok(Math.abs(a.vx - b.vx) > 0.1 || Math.abs(a.vy - b.vy) > 0.1);
    assert.ok(Math.abs(a.vx - c.vx) > 0.05 || Math.abs(a.gustFactor - c.gustFactor) > 0.01);
  });
});

describe('surfacePhysics collider geometry', () => {
  it('computes circular crest top and underside attach coordinates accurately', () => {
    const circleCol: ActiveCollider = {
      el: {} as Element,
      kind: 'circle',
      fixed: false,
      borderRadius: 64,
      borderBottomRadius: 64,
      ringOutset: 4,
      left: 100,
      top: 50,
      width: 128,
      height: 128,
      right: 228,
      bottom: 178,
      radius: 64,
      cx: 164,
      cy: 114,
      state: {
        binWidth: 4,
        snowBins: new Float32Array(32),
        drips: [],
        icicles: [],
        leaves: [],
        lastWidth: 128,
      },
    };

    const topCenter = colliderTopYAt(circleCol, 64);
    const topOuter = colliderTopYAt(circleCol, 2);
    assert.equal(topCenter, 50);
    assert.equal(topOuter, null);

    const botCenter = colliderBottomYAt(circleCol, 64);
    const botShoulder = colliderBottomYAt(circleCol, 6);
    assert.ok(botCenter !== null && Math.abs(botCenter - 177.2) < 0.01);
    assert.equal(botShoulder, null);
  });
});

describe('realistic atmospheric thermodynamics, ephemeris, optics, and basin coupling', () => {
  it('computes solar/lunar ephemeris, sky scattering palette, meteor showers, and optical phenomena', () => {
    // Solar noon in Seattle on summer solstice vs midnight
    const noon = new Date('2026-06-21T20:15:00Z');
    const midnight = new Date('2026-06-22T08:15:00Z');
    const solNoon = computeSolarPosition(noon, 47.6062, -122.3321);
    const solNight = computeSolarPosition(midnight, 47.6062, -122.3321);
    assert.equal(solNoon.isDay, true);
    assert.ok(solNoon.elevationDeg > 55);
    assert.equal(solNight.isDay, false);
    assert.ok(solNight.elevationDeg < -12);

    assert.equal(getTimeSlot(noon, 47.6062, -122.3321), 'midday');
    assert.equal(getTimeSlot(midnight, 47.6062, -122.3321), 'night');

    const moon = computeLunarPosition(new Date('2026-12-08T04:00:00Z'), 47.6062, -122.3321);
    assert.ok(moon.phaseFrac >= 0 && moon.phaseFrac < 1);
    assert.ok(moon.illumination >= 0 && moon.illumination <= 1);

    const clearDaySky = computePhysicalSkyPalette({ solarElevDeg: 45, rhPct: 45, cloudCoverPct: 10 });
    const smokeSky = computePhysicalSkyPalette({ solarElevDeg: 25, rhPct: 35, cloudCoverPct: 15, isSmoke: true });
    assert.ok(clearDaySky.zenithRgb[2] > clearDaySky.zenithRgb[0]);
    assert.ok(smokeSky.horizonRgb[0] > smokeSky.horizonRgb[2]);

    assert.equal(detectMeteorShower(new Date('2026-08-12T04:00:00Z'))?.id, 'perseids');
    assert.equal(detectMeteorShower(new Date('2026-12-13T04:00:00Z'))?.id, 'geminids');
    assert.equal(detectMeteorShower(new Date('2026-03-15T04:00:00Z')), null);

    const rainbowOpt = computeOpticalPhenomena({
      solarElevDeg: 20,
      cloudCoverPct: 45,
      isRaining: true,
    });
    assert.ok(rainbowOpt.rainbowStrength > 0.5);

    const haloOpt = computeOpticalPhenomena({
      solarElevDeg: 24,
      cloudCoverPct: 30,
      tempC: -15,
      isFrost: true,
    });
    assert.ok(haloOpt.iceHaloStrength > 0.4);

    const auroraOpt = computeOpticalPhenomena({
      solarElevDeg: -18,
      lat: 65,
      cloudCoverPct: 15,
      kpIndex: 6,
      date: new Date('2026-12-13T06:00:00Z'),
    });
    assert.ok(auroraOpt.auroraStrength > 0.5);
    assert.equal(auroraOpt.meteorShower?.id, 'geminids');
  });

  it('computes variable air density/viscosity, wet-bulb phase, Brunt radiative cooling, snowpack energy, and fluid indices', () => {
    const seaLevel = computeAirProperties(15, 1013.25, 60);
    const highAlt = computeAirProperties(15, 700, 60);
    assert.ok(seaLevel.densityKgM3 > highAlt.densityKgM3);
    assert.ok(raindropTerminalVelocityMs(3.0, 700, 15) > raindropTerminalVelocityMs(3.0, 1013.25, 15));

    // Evaporative wet-bulb cooling yields snow above 32F in dry air
    const dryCold = classifyPrecipPhase(34.5, 45);
    assert.equal(dryCold.phase, 'snow');
    assert.ok(computeWetBulbC(1.5, 45) < 0);

    // Clear calm night radiates below air temp; overcast suppresses radiative cooling
    const clearNight = computeSurfaceRadiativeCooling({ tempF: 38, rhPct: 78, cloudCoverPct: 5, windMph: 2, isDay: false });
    const cloudyNight = computeSurfaceRadiativeCooling({ tempF: 38, rhPct: 78, cloudCoverPct: 95, windMph: 14, isDay: false });
    assert.ok(clearNight.surfaceTempF < 38);
    assert.ok(clearNight.radiativeCoolingF > cloudyNight.radiativeCoolingF);
    assert.ok(clearNight.radiationFrostRisk > cloudyNight.radiationFrostRisk);

    // Sub-freezing snowpack does not melt and refreezes LWC into crust that increases Mohr-Coulomb cohesion
    const coldPack = stepSnowpackEnergy({
      depthPx: 10,
      lwc: 0.04,
      densityKgM3: 150,
      crustStrength: 0.1,
      albedo: 0.84,
      tempC: -6,
      rhPct: 75,
      windMph: 8,
      dt: 0.1,
    });
    assert.equal(coldPack.meltPx, 0);
    assert.ok(coldPack.nextLwc < 0.04);
    assert.ok(coldPack.nextCrustStrength > 0.1);

    const warmPack = stepSnowpackEnergy({
      depthPx: 10,
      lwc: 0.03,
      densityKgM3: 180,
      crustStrength: 0.3,
      albedo: 0.72,
      tempC: 6,
      rhPct: 70,
      windMph: 12,
      shortwaveWm2: 500,
      rainMmH: 4,
      dt: 0.1,
    });
    assert.ok(warmPack.meltPx > 0);

    const softSlab = evaluateMohrCoulombSlough({
      depthPx: 10,
      slopeRad: 0.5,
      densityKgM3: 180,
      lwc: 0.01,
      sinterAgeSec: 6,
      windMph: 8,
      isOverhang: false,
      crustStrength: 0,
    });
    const crustSlab = evaluateMohrCoulombSlough({
      depthPx: 10,
      slopeRad: 0.5,
      densityKgM3: 180,
      lwc: 0.01,
      sinterAgeSec: 6,
      windMph: 8,
      isOverhang: false,
      crustStrength: 0.9,
    });
    assert.ok(crustSlab.factorOfSafety > softSlab.factorOfSafety);

    assert.ok(raindropAxisRatio(4.0) < raindropAxisRatio(0.8));
    assert.ok(furmidgeCriticalRadiusMm(Math.PI / 2) > 1.0);
    assert.ok(computeEvaporationRate(25, 25, 16, 650).dryingRatePerSec > computeEvaporationRate(5, 92, 2, 0).dryingRatePerSec);
    assert.ok(computeThermalIndices(96, 65, 4, 800).heatIndexF > 105);
    assert.ok(computeThermalIndices(15, 70, 22, 0).windChillF < 5);
    assert.ok(computeConvectiveLightningRate(2500, 18, 0.8).flashRatePerMin > computeConvectiveLightningRate(150, 2, 0.2).flashRatePerMin);
    assert.ok(logWindProfileFactor(0.95) > logWindProfileFactor(0.05));
  });

  it('derives live haze/smoke/dust and compound secondaryHazards and injects deposits into FooterBasinEngine', () => {
    const smoke = deriveLiveWeatherAndPower(
      { available: true, code: 0, tempF: 78, humidity: 32, pm25UgM3: 85, usAqi: 165, visibilityM: 3200, windMph: 10 },
      null,
    );
    assert.equal(smoke.condition, 'haze');
    assert.equal(smoke.aerosolRegime, 'wildfire_smoke');
    assert.ok(smoke.secondaryHazards.includes('wildfire_smoke'));

    const blizzard = deriveLiveWeatherAndPower(
      { available: true, code: 75, tempF: 18, humidity: 88, snowfallCm: 2.5, windMph: 26, windGustsMph: 36, windDirectionDeg: 315 },
      null,
    );
    assert.equal(blizzard.condition, 'snow');
    assert.ok(blizzard.secondaryHazards.includes('blowing_snow'));
    assert.ok(blizzard.secondaryHazards.includes('high_wind'));
    assert.equal(blizzard.windDirectionDeg, 315);

    const basin = new FooterBasinEngine();
    basin.resize(600, 140);
    basin.setWeather(true, 'rain', 2, 'spring', 8, 55, 75);
    basin.clearInstantReducedMotion();
    assert.equal(basin.getHudState().hasContent, false);
    for (let i = 0; i < 360; i++) {
      basin.receiveDeposit({ kind: 'rain', xNorm: ((i % 45) + 0.5) / 45, mass: 3.2, velocityY: 320, radius: 2 });
    }
    basin.step(0.05);
    assert.equal(basin.getHudState().hasContent, true);
  });

  it('auto-clears across snow, water, ice, leaves, and mist when full or near full at scroll bottom', () => {
    for (const [cond, season] of [
      ['snow', 'winter'],
      ['rain', 'spring'],
      ['freezing_rain', 'winter'],
      ['wind', 'fall'],
      ['fog', 'fall'],
    ] as const) {
      const basin = new FooterBasinEngine();
      basin.resize(600, 140);
      basin.setAutoClear({ enabled: true, fullThresholdPct: 92, scrollBottomThresholdPct: 60, cooldownSec: 12, fullDwellSec: 1.0 });
      basin.setWeather(true, cond, 3, season, 10, cond === 'rain' ? 54 : 28, 85);

      for (let t = 0; t < 240; t++) {
        basin.step(0.08);
        if (basin.getHudState().clearing) break;
      }
      assert.equal(basin.getHudState().clearing, true, `expected full auto-clear for ${cond}`);

      // Complete clear cycle and verify cooldown blocks immediate re-trigger on scroll bottom
      for (let t = 0; t < 80; t++) {
        basin.step(0.08);
      }
      assert.equal(basin.getHudState().clearing, false);
      assert.equal(basin.notifyScrollAtBottom(false), false);
    }

    // Demo mode keeps auto-clear off and scroll-bottom disabled
    const demoBasin = new FooterBasinEngine();
    demoBasin.resize(600, 140);
    demoBasin.setAutoClear(false);
    demoBasin.setWeather(true, 'snow', 3, 'winter', 12, 24, 85);
    for (let t = 0; t < 160; t++) {
      demoBasin.step(0.08);
    }
    assert.equal(demoBasin.getHudState().clearing, false);
    assert.equal(demoBasin.notifyScrollAtBottom(false), false);

    // Near-full scroll bottom triggers clear immediately when auto-clear is enabled
    const scrollBasin = new FooterBasinEngine();
    scrollBasin.resize(600, 140);
    scrollBasin.setAutoClear({ enabled: true, fullThresholdPct: 95, scrollBottomThresholdPct: 60, cooldownSec: 10, fullDwellSec: 10 });
    scrollBasin.setWeather(true, 'rain', 3, 'spring', 8, 52, 90);
    assert.ok(scrollBasin.getCapacityFillPct() >= 60);
    assert.equal(scrollBasin.notifyScrollAtBottom(false), true);
    assert.equal(scrollBasin.getHudState().clearing, true);
  });

  it('supports configurable Low/Mid/High basin fill heights and clears deep fills completely', () => {
    assert.equal(BASIN_FILL_LEVELS.length, 3);
    assert.equal(BASIN_FILL_LEVELS.find((l) => l.id === 'low')?.maxDepthPx, 150);
    assert.equal(BASIN_FILL_LEVELS.find((l) => l.id === 'mid')?.maxDepthPx, 360);
    assert.equal(BASIN_FILL_LEVELS.find((l) => l.id === 'high')?.maxDepthPx, 600);
    assert.equal(isValidBasinFillLevel('mid'), true);
    assert.equal(isValidBasinFillLevel('ultra'), false);

    // High (600px) snowpack rises well above legacy 48px cap before auto-plow clears it
    const snowBasin = new FooterBasinEngine();
    snowBasin.resize(900, 680);
    snowBasin.setFillLevel('high');
    snowBasin.setAutoClear({ enabled: true, fullThresholdPct: 96, cooldownSec: 12, fullDwellSec: 0.4 });
    snowBasin.setWeather(true, 'snow', 4, 'winter', 12, 22, 85);

    snowBasin.triggerDemoFill('snow');
    snowBasin.triggerDemoFill('snow');
    snowBasin.triggerDemoFill('snow');
    assert.ok(snowBasin.getHudState().targetDepthPx >= 550);
    assert.ok(snowBasin.getCapacityFillPct() >= 90);

    for (let t = 0; t < 60; t++) {
      snowBasin.step(0.08);
      if (snowBasin.getHudState().clearing) break;
    }
    assert.equal(snowBasin.getHudState().clearing, true);
    for (let t = 0; t < 80; t++) {
      snowBasin.step(0.08);
    }
    assert.equal(snowBasin.getHudState().clearing, false);
    assert.ok(snowBasin.getCapacityFillPct() < 15);

    // Mid/High water flood drains down completely
    const rainBasin = new FooterBasinEngine();
    rainBasin.resize(900, 680);
    rainBasin.setFillLevel('high');
    rainBasin.setWeather(true, 'rain', 4, 'spring', 10, 56, 92);
    rainBasin.triggerDemoFill('water');
    rainBasin.triggerDemoFill('water');
    rainBasin.triggerDemoFill('water');
    assert.ok(rainBasin.getCapacityFillPct() >= 90);
    rainBasin.triggerClear();
    for (let t = 0; t < 75; t++) {
      rainBasin.step(0.08);
    }
    assert.equal(rainBasin.getHudState().clearing, false);
    assert.ok(rainBasin.getCapacityFillPct() <= 5);
  });

  it('couples mobile accelerometer tilt and shake into water slosh and snow avalanches', () => {
    const portraitRight = computeScreenMotionSample({
      ax: 7.2,
      ay: 6.8,
      az: 0.5,
      linAx: 2.5,
      linAy: 3.1,
      orientationAngleDeg: 0,
      prevTiltX: 0,
      prevTiltY: 1,
      prevShakeG: 0,
      dt: 0.016,
    });
    assert.ok(portraitRight.tiltX > 0.1);
    assert.ok(portraitRight.shakeG > 0.3);

    const rot90 = computeOrientationTilt(30, 0, 90);
    assert.ok(Math.abs(rot90.tiltX) < 0.1 && rot90.tiltY > 0.4);

    // Pour water and tilt right; right bins must rise relative to left bins while conserving volume
    const basin = new FooterBasinEngine();
    basin.resize(600, 430);
    basin.setFillLevel('mid');
    basin.setWeather(true, 'rain', 3, 'spring', 6, 55, 80);
    basin.triggerDemoFill('water');
    basin.setDeviceMotion({
      active: true,
      mobile: true,
      permission: 'granted',
      tiltX: 0.85,
      tiltY: 0.45,
      joltX: 1.1,
      joltY: 0.9,
      shakeG: 1.4,
    });
    for (let t = 0; t < 45; t++) {
      basin.step(0.05);
    }
    const hud = basin.getHudState();
    assert.ok(hud.fillPct > 25);

    // Snow pack tilts and sheds particles under vigorous shaking
    const snowTilt = new FooterBasinEngine();
    snowTilt.resize(600, 430);
    snowTilt.setFillLevel('mid');
    snowTilt.setWeather(true, 'snow', 3, 'winter', 10, 24, 85);
    snowTilt.triggerDemoFill('snow');
    snowTilt.setDeviceMotion({
      active: true,
      mobile: true,
      permission: 'granted',
      tiltX: 0.9,
      tiltY: 0.35,
      joltX: 1.4,
      joltY: 1.2,
      shakeG: 1.8,
    });
    for (let t = 0; t < 35; t++) {
      snowTilt.step(0.05);
    }
    assert.ok(snowTilt.getHudState().hasContent);
  });

  it('provides 10 clearing methods per mode (50 total), rotates without repeating, and clears cleanly', () => {
    assert.equal(CLEARING_METHODS.length, 50);
    const seenIds = new Set(CLEARING_METHODS.map((m) => m.id));
    assert.equal(seenIds.size, 50);

    const modes = ['snow', 'water', 'ice', 'leaves', 'mist'] as const;
    for (const mode of modes) {
      const methods = getClearingMethodsForMode(mode);
      assert.equal(methods.length, 10, `${mode} should have 10 clearing methods`);

      // Test both vehicle/first and non-vehicle/last methods for each mode
      for (const spec of [methods[0]!, methods[4]!, methods[9]!]) {
        const eng = new FooterBasinEngine();
        eng.resize(800, 240);
        eng.seedInitialFill(mode, 3);
        eng.triggerClear(spec.id);
        const midHud = eng.getHudState();
        assert.equal(midHud.clearing, true);
        assert.equal(midHud.activeMethodId, spec.id);

        const totalSteps = Math.ceil((spec.durationSec + 0.4) / 0.08);
        for (let i = 0; i < totalSteps; i++) {
          eng.step(0.08);
        }
        assert.equal(eng.getHudState().clearing, false);
        assert.equal(eng.getCapacityFillPct(), 0);
      }
    }

    // Auto-rotation cycles sequentially without consecutive duplicates
    const rotator = new FooterBasinEngine();
    rotator.resize(800, 240);
    const seenOrder: string[] = [];
    for (let k = 0; k < 4; k++) {
      rotator.seedInitialFill('snow', 2);
      rotator.triggerClear();
      seenOrder.push(rotator.getHudState().activeMethodId);
      for (let t = 0; t < 80; t++) rotator.step(0.08);
    }
    assert.equal(new Set(seenOrder).size, 4);

    // Botanical leaf species selection covers maple/oak/birch/ginkgo/elm and spring petals
    assert.equal(pickLeafSpecies(0, false), 'maple');
    assert.equal(pickLeafSpecies(1, false), 'oak');
    assert.equal(pickLeafSpecies(0, true), 'sakura');
  });

  it('resolves multi-source GeoIP consensus, detects VPNs, merges host/viewer, and maps WMO weather codes', () => {
    // 2 of 3 candidates agree in Austin TX; outlier in Dallas is trimmed cleanly
    const agreed = resolveGeoConsensus([
      { source: 'cf', lat: 30.2672, lon: -97.7431, city: 'Austin', region: 'Texas', country: 'US', postal: '78701', org: 'AT&T Fiber', priority: 1 },
      { source: 'ipinfo', lat: 30.285, lon: -97.73, city: 'Austin', region: 'Texas', country: 'US', org: 'AT&T', priority: 2 },
      { source: 'ipwho', lat: 32.7767, lon: -96.797, city: 'Dallas', region: 'Texas', country: 'US', org: 'Outlier', priority: 3 },
    ]);
    assert.ok(agreed);
    assert.equal(agreed.source, 'consensus');
    assert.equal(agreed.confidence, 'medium');
    assert.equal(agreed.abbr, 'AUS');
    assert.equal(agreed.name, 'Austin, TX');
    assert.equal(agreed.isVpn, false);

    // Wide disagreement flags low confidence & uncertain while honoring highest priority
    const split = resolveGeoConsensus([
      { source: 'cf', lat: 40.3467, lon: -79.8885, city: 'Dravosburg', region: 'Pennsylvania', country: 'US', org: 'NordVPN', priority: 1 },
      { source: 'ipinfo', lat: 34.0522, lon: -118.2437, city: 'Los Angeles', region: 'California', country: 'US', priority: 2 },
    ]);
    assert.ok(split);
    assert.equal(split.confidence, 'low');
    assert.equal(split.uncertain, true);
    assert.equal(split.isVpn, true);

    assert.equal(looksLikeVpn('AS24940 Hetzner Online GmbH'), true);
    assert.equal(looksLikeVpn('AS7922 Comcast Cable Communications'), false);
    assert.equal(abbreviateCity('Dravosburg', 'US'), 'DRA');
    assert.equal(formatCityRegion('Austin', 'Texas', 'US'), 'Austin, TX');

    // Merge when on host LAN or same city/ZIP, separate when across states
    assert.equal(
      shouldMergeHostAndViewer(agreed, { ...agreed, source: 'lan' }),
      true,
    );
    assert.equal(
      shouldMergeHostAndViewer(agreed, split),
      false,
    );

    // WMO day vs night icons & WeatherPill React exports
    assert.equal(describeWmoCode(0, true).kind, 'clear_day');
    assert.equal(describeWmoCode(0, false).kind, 'clear_night');
    assert.equal(describeWmoCode(73, true).label, 'Snow');
  });

  it('auto-discovers visual surfaces, classifies shapes from geometry, and clamps snow depth by vertical clearance', () => {
    assert.equal(parseCssAlpha('transparent'), 0);
    assert.equal(parseCssAlpha('rgba(0, 0, 0, 0)'), 0);
    assert.equal(parseCssAlpha('rgba(20, 20, 32, 0.55)'), 0.55);
    assert.equal(parseCssAlpha('rgb(255 0 0 / 50%)'), 0.5);
    assert.equal(parseCssAlpha('#12345680') > 0.49 && parseCssAlpha('#12345680') < 0.51, true);

    assert.equal(parseCssBorderRadiusPx('50%', 520, 520), 260);
    assert.equal(parseCssBorderRadiusPx('50%', 130, 130), 65);
    assert.equal(parseCssBorderRadiusPx('12px', 200, 48), 12);

    // Reject transparent layout wrappers & negative z-index banners; accept cards, gradient pills, canvases, and visible images
    assert.equal(
      hasVisualSurfaceStyle({
        tagName: 'DIV',
        backgroundColor: 'rgba(0, 0, 0, 0)',
        backgroundImage: 'none',
        borderTopWidth: '0px',
        borderTopStyle: 'none',
        boxShadow: 'none',
      }),
      false,
    );
    assert.equal(
      hasVisualSurfaceStyle({
        tagName: 'DIV',
        backgroundColor: 'rgba(20, 20, 32, 0.9)',
        zIndex: '-1',
      }),
      false,
    );
    assert.equal(
      hasVisualSurfaceStyle({
        tagName: 'DIV',
        backgroundColor: 'rgba(20, 20, 32, 0.55)',
        borderTopWidth: '1px',
        borderTopStyle: 'solid',
        borderTopColor: 'rgb(42, 42, 62)',
      }),
      true,
    );
    assert.equal(
      hasVisualSurfaceStyle({
        tagName: 'BUTTON',
        backgroundImage: 'linear-gradient(135deg, #e74c3c, #c0392b)',
      }),
      true,
    );
    assert.equal(hasVisualSurfaceStyle({ tagName: 'CANVAS' }), true);
    assert.equal(hasVisualSurfaceStyle({ tagName: 'IMG', naturalWidth: 0 }), false);
    assert.equal(hasVisualSurfaceStyle({ tagName: 'IMG', naturalWidth: 150 }), true);

    // Classify rendered geometry cleanly without data-wfx attributes
    assert.equal(
      classifyElementGeometry({
        tagName: 'IMG',
        width: 150,
        height: 150,
        top: 240,
        viewportWidth: 1280,
        fixed: false,
        borderTopLeftRadius: 75,
      }),
      'circle',
    );
    assert.equal(
      classifyElementGeometry({
        tagName: 'CANVAS',
        width: 520,
        height: 520,
        top: 260,
        viewportWidth: 1280,
        fixed: false,
        borderTopLeftRadius: 260,
      }),
      'circle',
    );
    assert.equal(
      classifyElementGeometry({
        tagName: 'DIV',
        width: 1280,
        height: 220,
        top: 0,
        viewportWidth: 1280,
        fixed: true,
        borderTopLeftRadius: 0,
      }),
      'header',
    );
    assert.equal(
      classifyElementGeometry({
        tagName: 'BUTTON',
        width: 130,
        height: 130,
        top: 400,
        viewportWidth: 1280,
        fixed: false,
        borderTopLeftRadius: 65,
      }),
      'circle',
    );
    assert.equal(
      classifyElementGeometry({
        tagName: 'BUTTON',
        width: 240,
        height: 52,
        top: 450,
        viewportWidth: 1280,
        fixed: false,
        borderTopLeftRadius: 12,
      }),
      'pill',
    );
    assert.equal(
      classifyElementGeometry({
        tagName: 'DIV',
        width: 380,
        height: 120,
        top: 600,
        viewportWidth: 1280,
        fixed: false,
        borderTopLeftRadius: 8,
      }),
      'rect',
    );
    assert.equal(
      classifyElementGeometry({
        tagName: 'DIV',
        width: 200,
        height: 40,
        top: 300,
        viewportWidth: 1280,
        fixed: false,
        borderTopLeftRadius: 4,
        explicitKind: 'circle',
      }),
      'circle',
    );

    // maxSnowDepthAtBin clamps against tight vertical topClearance & pill proportions
    const tightCard: ActiveCollider = {
      el: {} as Element,
      kind: 'rect',
      fixed: false,
      borderRadius: 8,
      borderBottomRadius: 8,
      ringOutset: 0,
      left: 100,
      top: 520,
      width: 360,
      height: 110,
      right: 460,
      bottom: 630,
      radius: 55,
      cx: 280,
      cy: 575,
      topClearance: 10,
      state: {
        binWidth: 4,
        snowBins: new Float32Array(90),
        drips: [],
        icicles: [],
        leaves: [],
        lastWidth: 360,
      },
    };
    const midBin = 45;
    assert.equal(maxSnowDepthAtBin(tightCard, midBin, 24) <= 7, true);
    tightCard.topClearance = 2;
    assert.equal(maxSnowDepthAtBin(tightCard, midBin, 24), 0);
  });

  it('classifies hardware tiers accurately from Raspberry Pi 3B to i3-7th-gen to 240Hz workstations', () => {
    const baseCaps: HardwareCapabilities = {
      cores: 4,
      memoryGb: 8,
      isMobile: false,
      isRaspberryPi: false,
      gpuVendor: 'Intel Inc.',
      gpuRenderer: 'Intel HD Graphics 620',
      isSoftwareGl: false,
      isLowEndGpu: false,
      isDiscreteHighGpu: false,
      cpuBenchMs: 2.8,
      displayHz: 60,
      dpr: 1,
      reducedMotion: false,
      saveData: false,
    };

    assert.equal(classifyHardwareTier(baseCaps), 'balanced');
    assert.equal(
      classifyHardwareTier({
        ...baseCaps,
        isRaspberryPi: true,
        memoryGb: 1,
        gpuRenderer: 'Broadcom VC4',
        isLowEndGpu: true,
        cpuBenchMs: 18,
      }),
      'potato',
    );
    assert.equal(classifyHardwareTier({ ...baseCaps, reducedMotion: true }), 'potato');
    assert.equal(
      classifyHardwareTier({
        ...baseCaps,
        cores: 16,
        memoryGb: 32,
        gpuRenderer: 'NVIDIA GeForce RTX 4090',
        isDiscreteHighGpu: true,
        displayHz: 240,
        cpuBenchMs: 0.85,
      }),
      'ultra',
    );
  });

  it('snaps refresh rates and drives adaptive governor downshift and upshift', () => {
    assert.equal(snapDisplayHz(59.94), 60);
    assert.equal(snapDisplayHz(144.2), 144);
    assert.equal(snapDisplayHz(239.7), 240);

    const gov = new AdaptivePerformanceGovernor('auto', {
      cores: 16,
      memoryGb: 32,
      isMobile: false,
      isRaspberryPi: false,
      gpuVendor: 'NVIDIA',
      gpuRenderer: 'NVIDIA GeForce RTX 4090',
      isSoftwareGl: false,
      isLowEndGpu: false,
      isDiscreteHighGpu: true,
      cpuBenchMs: 0.8,
      displayHz: 240,
      dpr: 1,
      reducedMotion: false,
      saveData: false,
    });
    assert.equal(gov.getActiveTier(), 'ultra');

    for (let i = 0; i < 65; i++) {
      gov.recordFrame(42, 16);
    }
    assert.equal(gov.getActiveTier(), 'high');

    for (let i = 0; i < 320; i++) {
      gov.recordFrame(4.16, 0.7);
    }
    assert.equal(gov.getActiveTier(), 'ultra');

    // Verify tier minimums (60 potato, 120 med, 240+ flagship) and 240Hz RAF discovery from potato/balanced
    assert.ok(PERFORMANCE_PROFILES.potato.targetFps >= 60);
    assert.ok(PERFORMANCE_PROFILES.potato.basinFps >= 60);
    assert.ok(PERFORMANCE_PROFILES.balanced.targetFps >= 120);
    assert.ok(PERFORMANCE_PROFILES.balanced.basinFps >= 120);
    assert.ok(PERFORMANCE_PROFILES.balanced.webglFps >= 120);
    assert.ok(PERFORMANCE_PROFILES.high.targetFps >= 240);
    assert.ok(PERFORMANCE_PROFILES.ultra.targetFps >= 240);
    assert.ok(PERFORMANCE_PROFILES.ultra.webglFps >= 240);

    // Flagship RTX 5090 always classifies to 'ultra' even under startup CPU jitter
    assert.equal(
      classifyHardwareTier({
        cores: 16,
        memoryGb: 64,
        isMobile: false,
        isRaspberryPi: false,
        gpuVendor: 'NVIDIA',
        gpuRenderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5090 Direct3D11 vs_5_0 ps_5_0, D3D11)',
        isSoftwareGl: false,
        isLowEndGpu: false,
        isDiscreteHighGpu: true,
        isFlagshipGpu: true,
        cpuBenchMs: 4.5,
        displayHz: 60,
        dpr: 1,
        reducedMotion: false,
        saveData: false,
      }),
      'ultra',
    );

    // Monitor 240Hz discovery via observeRafTick works before recordFrame even on constrained hardware
    const gov240 = new AdaptivePerformanceGovernor('auto', {
      cores: 4,
      memoryGb: 8,
      isMobile: false,
      isRaspberryPi: false,
      gpuVendor: 'Intel Inc.',
      gpuRenderer: 'Intel HD Graphics 620',
      isSoftwareGl: false,
      isLowEndGpu: false,
      isDiscreteHighGpu: false,
      cpuBenchMs: 3.1,
      displayHz: 60,
      dpr: 1,
      reducedMotion: false,
      saveData: false,
    });
    for (let i = 0; i < 24; i++) {
      gov240.observeRafTick(4.16);
    }
    assert.equal(gov240.getDisplayHz(), 240);
    assert.ok(gov240.getEffectiveTargetFps('main') >= 240);
    assert.equal(shouldRunRafFrame(100, 95.84, 240, 240), true);
  });

  it('detectHolidayContext exposes overlapping active holidays and upcoming seasonal cluster members', () => {
    // Dec 9, 2026 at 18:00 EST -> Hanukkah is active + Winter Solstice, Christmas, Kwanzaa upcoming & related
    const dec9 = new Date('2026-12-09T23:00:00Z');
    const ctx = detectHolidayContext(dec9, 'auto', undefined, 'America/New_York');
    assert.ok(ctx.active.some((e) => e.id === 'hanukkah'));
    assert.ok(ctx.upcoming.some((u) => u.event.id === 'christmas'));
    assert.ok(ctx.upcoming.some((u) => u.event.id === 'kwanzaa'));
    assert.ok(ctx.related.some((r) => r.event.id === 'christmas'));
    assert.ok(ctx.related.some((r) => r.event.id === 'winter_solstice'));

    // Multi-holiday simultaneous override
    const multi = detectHolidayContext(dec9, ['hanukkah', 'christmas'], 5, 'America/New_York');
    assert.equal(multi.active.length, 2);
    assert.ok(multi.upcoming.every((u) => u.event.id !== 'hanukkah' && u.event.id !== 'christmas'));
  });

  it('FooterBasinEngine.isIdle() pauses idle ticks when dry and wakes on deposit', () => {
    const basin = new FooterBasinEngine();
    basin.resize(1200, 156);
    assert.equal(basin.isIdle(), true);

    basin.triggerDemoFill('snow');
    assert.equal(basin.isIdle(), false);

    basin.clearInstantReducedMotion();
    for (let i = 0; i < 60; i++) {
      basin.step(0.1);
    }
    assert.equal(basin.isIdle(), true);
  });
});

describe('wordart glyph contour physics and button animation shedding (v1.8.0)', () => {
  it('treats background-clip: text gradients as non-box text and builds per-letter contours with inter-letter gaps', () => {
    assert.equal(
      hasVisualSurfaceStyle({
        tagName: 'SPAN',
        backgroundColor: 'rgba(0, 0, 0, 0)',
        backgroundImage: 'linear-gradient(180deg, #fceabb, #d4af37)',
        webkitBackgroundClip: 'text',
        backgroundClip: 'text',
      }),
      false,
    );

    // Two distinct letter columns [4..19] and [32..47] with an inter-letter gap [20..31]
    const width = 56;
    const height = 40;
    const profile = buildContourFromAlpha(
      (x, y) => {
        const inLeft = x >= 4 && x <= 19 && y >= 6 && y <= 34;
        const inRight = x >= 32 && x <= 47 && y >= 10 && y <= 36;
        return inLeft || inRight ? 255 : 0;
      },
      width,
      height,
      4,
    );

    // Bin 6 (x=24..28) sits inside the gap between letters
    assert.equal(profile.topProfile[6], -1);
    assert.equal(profile.bottomProfile[6], -1);
    // Bin 2 (x=8..12) sits on left letter, bin 9 (x=36..40) on right letter
    assert.equal(profile.topProfile[2], 6);
    assert.equal(profile.bottomProfile[2], 35);
    assert.equal(profile.topProfile[9], 10);
    assert.equal(profile.bottomProfile[9], 37);

    const waCollider: ActiveCollider = {
      el: {} as Element,
      kind: 'wordart',
      fixed: false,
      borderRadius: 0,
      borderBottomRadius: 0,
      ringOutset: 0,
      left: 100,
      top: 200,
      width,
      height,
      right: 100 + width,
      bottom: 200 + height,
      radius: 20,
      cx: 100 + width * 0.5,
      cy: 200 + height * 0.5,
      wordart: profile,
      state: {
        binWidth: 4,
        snowBins: new Float32Array(profile.numBins),
        drips: [],
        icicles: [],
        leaves: [],
        lastWidth: width,
      },
    };

    assert.equal(colliderTopYAt(waCollider, 10), 206);
    assert.equal(colliderTopYAt(waCollider, 26), null);
    assert.equal(colliderBottomYAt(waCollider, 26), null);
    assert.ok(colliderBottomYAt(waCollider, 38)! > 235);
    assert.equal(maxSnowDepthAtBin(waCollider, 6, 16), 0);
    assert.ok(maxSnowDepthAtBin(waCollider, 2, 16) > 4);

    const attachX = sampleBottomAttachX(waCollider);
    assert.ok(colliderBottomYAt(waCollider, attachX) !== null);
  });

  it('builds curved shoulder profiles in synthetic glyph fallback for round letters', () => {
    const profile = buildSyntheticGlyphProfile(
      [
        { char: 'S', rx: 4, ry: 2, rw: 28, rh: 36 },
        { char: 'o', rx: 38, ry: 2, rw: 24, rh: 36 },
      ],
      70,
      40,
      34,
      4,
    );
    assert.ok(profile.solidBins.length >= 6);
    assert.equal(profile.topProfile[8], -1);
    assert.ok(profile.dripAnchorBins.length >= 1);
  });

  it('sheds snow chunks, drops, icicles, and leaves on button hover/click and scale animation without false scroll shedding', () => {
    const makeEl = (tag: string, cls: string, text: string, rectData: { left: number; top: number; width: number; height: number }) => {
      const attrs = new Map<string, string>();
      const classes = new Set(cls.split(/\s+/).filter(Boolean));
      const el = {
        tagName: tag.toUpperCase(),
        className: cls,
        textContent: text,
        isConnected: true,
        children: [] as unknown[],
        childNodes: [{ nodeType: 3, nodeValue: text }],
        parentElement: null as unknown,
        classList: {
          contains: (c: string) => classes.has(c),
        },
        hasAttribute: (k: string) => attrs.has(k),
        getAttribute: (k: string) => attrs.get(k) ?? null,
        setAttribute: (k: string, v: string) => attrs.set(k, v),
        removeAttribute: (k: string) => attrs.delete(k),
        closest: () => null,
        contains: (other: unknown) => other === el,
        getBoundingClientRect: () => ({
          ...rectData,
          right: rectData.left + rectData.width,
          bottom: rectData.top + rectData.height,
        }),
      };
      return el;
    };

    const btnRect = { left: 200, top: 260, width: 160, height: 42 };
    const btnEl = makeEl('BUTTON', 'start-btn', 'NEW GAME', btnRect);
    const waRect = { left: 220, top: 180, width: 180, height: 48 };
    const waEl = makeEl('H1', 'wordart-title', 'Sonder', waRect);

    const g = globalThis as Record<string, unknown>;
    const prevDoc = g['document'];
    const prevWin = g['window'];
    const prevGetComp = g['getComputedStyle'];
    const prevEl = g['Element'];

    const fakeCtor = function FakeElement() {} as unknown as typeof Element;
    g['Element'] = fakeCtor;
    Object.setPrototypeOf(btnEl, fakeCtor.prototype);
    Object.setPrototypeOf(waEl, fakeCtor.prototype);

    let scrollYVal = 0;
    const prevScrollYDesc = Object.getOwnPropertyDescriptor(globalThis, 'scrollY');
    g['window'] = { scrollX: 0, scrollY: 0, innerWidth: 1280, innerHeight: 720 };
    Object.defineProperty(g['window'], 'scrollY', { get: () => scrollYVal, configurable: true });
    g['document'] = {
      documentElement: {},
      querySelectorAll: (sel: string) => {
        if (sel.includes('h1') || sel.includes('wordart')) return [waEl];
        if (sel.includes('button') || sel.includes('pill')) return [btnEl];
        return [];
      },
      createRange: () => {
        let curNode: { nodeValue?: string } = { nodeValue: '' };
        let startIdx = 0;
        return {
          setStart: (n: { nodeValue?: string }, idx: number) => {
            curNode = n;
            startIdx = idx;
          },
          setEnd: () => {},
          getBoundingClientRect: () => ({
            left: waRect.left + startIdx * 28,
            top: waRect.top + 4,
            width: Math.max(8, curNode.nodeValue ? 24 : 8),
            height: 40,
          }),
        };
      },
      createElement: () => ({ width: 0, height: 0, getContext: () => null }),
    };
    g['getComputedStyle'] = (el: unknown) => {
      if (el === waEl) {
        return {
          display: 'block',
          visibility: 'visible',
          opacity: '1',
          position: 'static',
          overflowX: 'visible',
          overflowY: 'visible',
          zIndex: 'auto',
          backgroundColor: 'rgba(0, 0, 0, 0)',
          backgroundImage: 'linear-gradient(135deg, #fff, #e74c3c)',
          webkitBackgroundClip: 'text',
          backgroundClip: 'text',
          fontSize: '40px',
          fontWeight: '900',
          fontStyle: 'normal',
          fontFamily: 'sans-serif',
          lineHeight: '44px',
          borderTopWidth: '0px',
          borderTopStyle: 'none',
          borderTopColor: 'transparent',
          borderTopLeftRadius: '0px',
          boxShadow: 'none',
          backdropFilter: 'none',
        };
      }
      return {
        display: 'inline-block',
        visibility: 'visible',
        opacity: '1',
        position: 'relative',
        overflowX: 'visible',
        overflowY: 'visible',
        zIndex: 'auto',
        backgroundColor: 'rgb(231, 76, 60)',
        backgroundImage: 'none',
        fontSize: '16px',
        fontWeight: '700',
        borderTopWidth: '1px',
        borderTopStyle: 'solid',
        borderTopColor: 'rgba(255,255,255,0.2)',
        borderTopLeftRadius: '12px',
        borderBottomLeftRadius: '12px',
        boxShadow: 'none',
        backdropFilter: 'none',
      };
    };

    try {
      assert.equal(
        isWordartCandidate(waEl as unknown as Element, waRect, getComputedStyle(waEl as unknown as Element)),
        true,
      );

      // Even with a custom selector + classify (like Jordan Banana), wordart is still auto-discovered
      const engine = new SurfacePhysicsEngine({
        selector: '.pill-custom',
        classify: () => 'rect',
      });
      engine.refreshColliders(1280, 720, true);
      const waCol = engine.colliders.find((c) => c.el === (waEl as unknown as Element));
      const btnCol = engine.colliders.find((c) => c.el === (btnEl as unknown as Element));
      assert.ok(waCol, 'expected wordart element to be discovered alongside custom selector');
      assert.equal(waCol.kind, 'wordart');
      assert.ok(btnCol, 'expected button element to be discovered');

      // Load snow, drips, icicles, and leaves onto the button
      btnCol.state.snowBins.fill(7);
      btnCol.state.drips.push({ relX: 0.5, radius: 1.8, maxRadius: 2.8, shimmerPhase: 0 });
      btnCol.state.icicles.push({ relX: 80, length: 9, targetLength: 14, baseWidth: 3.5, glintPhase: 0, lean: 0 });
      btnCol.state.leaves.push({ relX: 40, rot: 0.2, colorIdx: 0, size: 5, flutterPhase: 0, isPetal: false });

      // Seed initial kinematic bounds, then simulate smooth page scroll -> zero shedding
      engine.syncBounds(true, 0);
      scrollYVal = 120;
      btnRect.top -= 120;
      waRect.top -= 120;
      engine.shiftBoundsByScroll(120);
      engine.syncBounds(true, 0);
      assert.equal(engine.totalAnimationShedEvents, 0);

      // Simulate CSS hover scale(1.05) + click interaction -> sheds chunks, drips, icicles, leaves
      const tBefore = btnCol.state.kinPrevAt!;
      btnCol.state.kinPrevAt = tBefore - 40;
      btnRect.left -= 4;
      btnRect.top -= 2;
      btnRect.width += 10;
      btnRect.height += 4;
      engine.syncBounds(true, 0);
      assert.ok(engine.totalAnimationShedEvents >= 1);
      assert.ok(engine.sloughChunks.length >= 2);
      assert.ok(engine.puffs.length >= 4);

      // Explicit click interaction snaps remaining/added material & queues ejected leaves into step()
      btnCol.state.snowBins.fill(6);
      btnCol.state.leaves.push({ relX: 70, rot: 0.1, colorIdx: 1, size: 5, flutterPhase: 0, isPetal: false });
      engine.onElementInteraction(btnEl as unknown as Element, 'click', btnRect.left + 80, btnRect.top + 20);
      const released: { x: number; y: number }[] = [];
      engine.step(0.016, 'snow', 3, 'winter', 8, released as never);
      assert.ok(released.length >= 1 || btnCol.state.leaves.length === 0);
    } finally {
      if (prevDoc === undefined) delete g['document'];
      else g['document'] = prevDoc;
      if (prevWin === undefined) delete g['window'];
      else g['window'] = prevWin;
      if (prevGetComp === undefined) delete g['getComputedStyle'];
      else g['getComputedStyle'] = prevGetComp;
      if (prevEl === undefined) delete g['Element'];
      else g['Element'] = prevEl;
      if (prevScrollYDesc) Object.defineProperty(globalThis, 'scrollY', prevScrollYDesc);
    }
  });

  it('detects solid CSS outer rings without double-counting blurred drop shadows', () => {
    assert.equal(detectSolidOuterRingSpreadPx('none'), 0);
    assert.equal(detectSolidOuterRingSpreadPx('rgba(0, 0, 0, 0.7) 0px 6px 30px 0px'), 0);
    assert.equal(
      detectSolidOuterRingSpreadPx(
        'rgb(255, 255, 255) 0px 0px 0px 0px, rgba(212, 167, 70, 0.8) 0px 0px 0px 4px, rgba(0, 0, 0, 0.25) 0px 25px 50px -12px',
      ),
      4,
    );
    assert.equal(
      detectSolidOuterRingSpreadPx('inset rgba(255, 255, 255, 0.1) 0px 0px 0px 4px, rgba(0, 0, 0, 0) 0px 0px 0px 5px'),
      0,
    );
  });

  it('detects signed clockwise and counter-clockwise wheel rotation and flings surface material tangentially', () => {
    const size = 48;
    const renderSyntheticWheel = (angleRad: number): Uint8ClampedArray => {
      const buf = new Uint8ClampedArray(size * size * 4);
      const cx = (size - 1) * 0.5;
      const cy = (size - 1) * 0.5;
      const rMax = size * 0.48;
      const sliceColors: [number, number, number][] = [
        [235, 64, 52],
        [46, 204, 113],
        [52, 152, 219],
        [241, 196, 15],
        [155, 89, 182],
        [230, 126, 34],
        [26, 188, 156],
        [240, 240, 240],
      ];
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const dx = x - cx;
          const dy = y - cy;
          const d = Math.hypot(dx, dy);
          if (d > rMax || d < rMax * 0.22) continue;
          const th = ((Math.atan2(dy, dx) - angleRad) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
          const idx = Math.floor((th / (Math.PI * 2)) * sliceColors.length) % sliceColors.length;
          const col = sliceColors[idx]!;
          const off = (y * size + x) * 4;
          buf[off] = col[0];
          buf[off + 1] = col[1];
          buf[off + 2] = col[2];
          buf[off + 3] = 255;
        }
      }
      return buf;
    };

    const sig0 = extractPolarRingSignature(renderSyntheticWheel(0), size);
    const sigCW = extractPolarRingSignature(renderSyntheticWheel(0.35), size);
    const sigCCW = extractPolarRingSignature(renderSyntheticWheel(-0.35), size);
    assert.ok(sig0 && sigCW && sigCCW);

    const estSame = estimateRingAngleDeltaRad(sig0, sig0);
    assert.equal(estSame.changed, false);

    const estCW = estimateRingAngleDeltaRad(sig0, sigCW);
    assert.equal(estCW.changed, true);
    assert.ok(Math.abs(estCW.deltaRad - 0.35) < 0.08, `expected CW ~0.35 rad, got ${estCW.deltaRad}`);

    const estCCW = estimateRingAngleDeltaRad(sig0, sigCCW);
    assert.equal(estCCW.changed, true);
    assert.ok(Math.abs(estCCW.deltaRad + 0.35) < 0.08, `expected CCW ~-0.35 rad, got ${estCCW.deltaRad}`);

    // Verify centrifugal fling physics on a snow-loaded wheel collider
    const engine = new SurfacePhysicsEngine({ autoDiscover: false });
    const mockWheel = { id: 'wheelCanvas' } as unknown as Element;
    const wheelCol: ActiveCollider = {
      el: mockWheel,
      kind: 'circle',
      fixed: false,
      borderRadius: 160,
      borderBottomRadius: 160,
      ringOutset: 0,
      left: 200,
      top: 100,
      width: 320,
      height: 320,
      right: 520,
      bottom: 420,
      radius: 160,
      cx: 360,
      cy: 260,
      state: {
        binWidth: 4,
        snowBins: new Float32Array(80),
        drips: [],
        icicles: [],
        leaves: [],
        lastWidth: 320,
      },
    };
    engine.colliders = [wheelCol];
    wheelCol.state.snowBins.fill(9);
    wheelCol.state.icicles.push({ relX: 160, length: 10, targetLength: 12, baseWidth: 3, glintPhase: 0, lean: 0 });
    wheelCol.state.drips.push({ relX: 0.5, radius: 1.8, maxRadius: 2.8, shimmerPhase: 0 });

    engine.setElementAngularVelocity(mockWheel, 12);
    const releasedCW: unknown[] = [];
    engine.step(0.05, 'snow', 3, 'winter', 4, releasedCW as never);
    assert.ok(engine.sloughChunks.length >= 2);
    assert.ok(engine.puffs.length >= 4);
    assert.ok(engine.iceShards.length >= 1);
    assert.ok(engine.fallingDrops.length >= 1);
    const topRightFling = engine.sloughChunks.some((ch) => ch.vx > 80);
    assert.ok(topRightFling, 'expected clockwise top-arc tangential vx > 80');

    // Incoming snowflakes whip off instead of piling back up while spinning rapidly
    const depthBefore = wheelCol.state.snowBins[40]!;
    const hit = engine.tryDepositSnowflake(360, 100, 2.2, 4, false);
    assert.equal(hit, true);
    assert.equal(wheelCol.state.snowBins[40], depthBefore);

    // Reverse CCW spin launches top-arc snow leftwards (vx < -80)
    engine.sloughChunks.length = 0;
    wheelCol.state.snowBins.fill(9);
    wheelCol.state.spinFlingCooldown = 0;
    engine.setElementAngularVelocity(mockWheel, -12);
    engine.step(0.05, 'snow', 3, 'winter', 4, releasedCW as never);
    const topLeftFling = engine.sloughChunks.some((ch) => ch.vx < -80);
    assert.ok(topLeftFling, 'expected counter-clockwise top-arc tangential vx < -80');
  });
});

describe('v1.9.0 snow compaction, triangle pointer occlusion, visCache fix & basin cutouts', () => {
  it('conserves SWE during multi-mechanism snow compaction and models thermal/drift/Stefan equations', () => {
    const initial = {
      depthPx: 60,
      densityKgM3: 110,
      tempC: -4,
      lwc: 0,
      windMph: 4,
      dt: 0.1,
      timeAcceleration: 240,
    };
    const dryRes = stepSnowCompaction(initial);
    assert.ok(dryRes.nextDensityKgM3 > initial.densityKgM3, 'compaction should increase density');
    assert.ok(dryRes.nextDepthPx < initial.depthPx, 'compaction should settle snow depth');
    assert.ok(dryRes.settlementPx > 0);

    // SWE conservation: initial rho * h * 0.012 == nextDensity * nextDepth * 0.012
    const initialSwe = initial.densityKgM3 * initial.depthPx * 0.012;
    assert.ok(Math.abs(dryRes.sweKgM2 - initialSwe) < 0.12, `expected SWE ~${initialSwe}, got ${dryRes.sweKgM2}`);

    // Wet snow compacts faster than dry cold snow via capillary lubrication
    const wetRes = stepSnowCompaction({ ...initial, tempC: 0, lwc: 0.08 });
    assert.ok(wetRes.strainRatePerSec > dryRes.strainRatePerSec);
    assert.ok(wetRes.settlementPx > dryRes.settlementPx);

    // Wind packing kicks in above saltation threshold
    const windyRes = stepSnowCompaction({ ...initial, windMph: 28 });
    assert.ok(windyRes.windPackingRatePerSec > 0);
    assert.ok(computeWindDriftMassFlux(28, 110, 0) > computeWindDriftMassFlux(4, 110, 0));

    // Sturm thermal conductivity strictly increases with snow density
    assert.ok(computeSnowThermalConductivity(380) > computeSnowThermalConductivity(110));

    // Arrhenius neck sintering grows faster near -1C than at -28C
    assert.ok(snowNeckSinterFactor(45, -1, 0) > snowNeckSinterFactor(45, -28, 0));

    // Ashton/Lepparanta Stefan ice accretion: bare ice thickens faster than snow-insulated ice
    const bareNextMm = stepStefanIceThicknessMm(8, -12, 0, 120, 10, 0.2);
    const insulatedNextMm = stepStefanIceThicknessMm(8, -12, 40, 100, 10, 0.2);
    assert.ok(bareNextMm > 8);
    assert.ok(bareNextMm > insulatedNextMm);
  });

  it('invalidates ancestor visCache entries when outer modal overlay has opacity 0', () => {
    const prevDoc = (globalThis as Record<string, unknown>)['document'];
    const prevGCS = (globalThis as Record<string, unknown>)['getComputedStyle'];
    try {
      const makeNode = (
        id: string,
        opts: { opacity?: string; display?: string; visibility?: string; transform?: string; parent?: unknown },
      ) => ({
        id,
        parentElement: opts.parent ?? null,
        hasAttribute: () => false,
        getAttribute: () => null,
        getBoundingClientRect: () => ({ left: 100, top: 100, right: 260, bottom: 140, width: 160, height: 40 }),
        _style: {
          display: opts.display ?? 'block',
          visibility: opts.visibility ?? 'visible',
          opacity: opts.opacity ?? '1',
          overflow: 'visible',
          overflowX: 'visible',
          overflowY: 'visible',
          transform: opts.transform ?? 'none',
          clipPath: 'none',
        },
      });

      const docRoot = makeNode('html', {});
      const overlay = makeNode('settingsOverlay', { opacity: '0', parent: docRoot });
      const modal = makeNode('settingsModal', { opacity: '1', parent: overlay });
      const btn1 = makeNode('btn1', { opacity: '1', parent: modal });
      const btn2 = makeNode('btn2', { opacity: '1', parent: modal });
      const scaleZeroBtn = makeNode('scaleZeroBtn', { opacity: '1', transform: 'matrix(0.01, 0, 0, 0.01, 0, 0)', parent: docRoot });

      (globalThis as Record<string, unknown>)['document'] = { documentElement: docRoot };
      (globalThis as Record<string, unknown>)['getComputedStyle'] = (node: { _style: CSSStyleDeclaration }) => node._style;

      const cache = new Map();
      const r1 = btn1.getBoundingClientRect() as unknown as DOMRect;
      const r2 = btn2.getBoundingClientRect() as unknown as DOMRect;
      const r3 = scaleZeroBtn.getBoundingClientRect() as unknown as DOMRect;

      // Both sibling buttons inside the faded modal must fail visibility — not just the first!
      assert.equal(isElementVisibleAndUnclipped(btn1 as unknown as Element, r1, 1200, 800, 'pill', cache), false);
      assert.equal(isElementVisibleAndUnclipped(btn2 as unknown as Element, r2, 1200, 800, 'pill', cache), false);
      assert.equal(isTransformCollapsedOrClipped(scaleZeroBtn._style as unknown as CSSStyleDeclaration), true);
      assert.equal(isElementVisibleAndUnclipped(scaleZeroBtn as unknown as Element, r3, 1200, 800, 'pill', cache), false);
    } finally {
      (globalThis as Record<string, unknown>)['document'] = prevDoc;
      (globalThis as Record<string, unknown>)['getComputedStyle'] = prevGCS;
    }
  });

  it('assigns triangle pointer as foreground occluder and carves wheel snow beneath it', () => {
    const containsFalse = { contains: () => false } as unknown as Element;
    const wheel: ActiveCollider = {
      el: containsFalse,
      kind: 'circle',
      fixed: false,
      zOrder: 1,
      borderRadius: 180,
      borderBottomRadius: 180,
      ringOutset: 0,
      left: 200,
      top: 100,
      width: 360,
      height: 360,
      right: 560,
      bottom: 460,
      radius: 180,
      cx: 380,
      cy: 280,
      state: { binWidth: 4, snowBins: new Float32Array(90), drips: [], icicles: [], leaves: [], lastWidth: 360 },
    };
    const ticker: ActiveCollider = {
      el: containsFalse,
      kind: 'triangle',
      fixed: false,
      zOrder: 10,
      borderRadius: 0,
      borderBottomRadius: 0,
      ringOutset: 0,
      left: 364,
      top: 84,
      width: 32,
      height: 40,
      right: 396,
      bottom: 124,
      triangle: { topLeftFrac: 0.08, topRightFrac: 0.92, tipXFrac: 0.5, topYFrac: 0.05, tipYFrac: 0.96 },
      state: { binWidth: 4, snowBins: new Float32Array(8), drips: [], icicles: [], leaves: [], lastWidth: 32 },
    };

    computeTopClearances([wheel, ticker]);
    assert.ok(wheel.occluders && wheel.occluders.length === 1, 'wheel should receive ticker as foreground occluder');

    // Center wheel bin beneath the triangle should carve surface & reject snow stacking behind the ticker
    assert.equal(colliderTopYAt(wheel, 180), null);
    assert.equal(maxSnowDepthAtBin(wheel, 45, 24), 0);
    // Unoccluded flank bin (dx = 120, away from ticker [364..396]) keeps normal circular arc height
    assert.ok(colliderTopYAt(wheel, 120) !== null);
    assert.ok(maxSnowDepthAtBin(wheel, 30, 24) > 0);
    // Ticker itself holds snow along its flat top bar
    assert.ok(colliderTopYAt(ticker, 16) !== null);
    assert.ok(maxSnowDepthAtBin(ticker, 4, 24) > 0);
  });

  it('tracks rotated triangle pointer occlusion dynamically across wheel rim', () => {
    const containsFalse = { contains: () => false } as unknown as Element;
    const wheel: ActiveCollider = {
      el: containsFalse,
      kind: 'circle',
      fixed: false,
      zOrder: 0,
      borderRadius: 180,
      borderBottomRadius: 180,
      ringOutset: 0,
      left: 200,
      top: 100,
      width: 360,
      height: 360,
      right: 560,
      bottom: 460,
      radius: 180,
      cx: 380,
      cy: 280,
      state: { binWidth: 4, snowBins: new Float32Array(90), drips: [], icicles: [], leaves: [], lastWidth: 360 },
    };
    // Deflected -0.35 rad (~-20 deg): tip swings right (positive X in CSS rotate(-20deg) around top-center)
    // Wait: CSS rotate(-20deg) rotates the downward +Y axis toward +X (`x' = -y * sin(-0.35) > 0`)!
    // Check formula: x' = dx*cos - dy*sin; dy = +38, rot = -0.35 => x' = -38*sin(-0.35) = +13.0px!
    const ticker: ActiveCollider = {
      el: containsFalse,
      kind: 'triangle',
      fixed: false,
      zOrder: 10,
      rotRad: -0.35,
      borderRadius: 0,
      borderBottomRadius: 0,
      ringOutset: 0,
      left: 364,
      top: 84,
      width: 32,
      height: 40,
      right: 396,
      bottom: 124,
      triangle: { topLeftFrac: 0.08, topRightFrac: 0.92, tipXFrac: 0.5, topYFrac: 0.05, tipYFrac: 0.96 },
      state: { binWidth: 4, snowBins: new Float32Array(8), drips: [], icicles: [], leaves: [], lastWidth: 32 },
    };

    computeTopClearances([wheel, ticker]);
    assert.ok(wheel.occluders && wheel.occluders[0]?.rotRad === -0.35);
    // At pivot/top-right-shifted rim point dx = 186 (x = 386, y = ~100): occluded by rotated pointer body
    assert.equal(colliderTopYAt(wheel, 186), null);
    // Far left flank away from pointer dx = 156 (x = 356): unoccluded
    assert.ok(colliderTopYAt(wheel, 156) !== null);
  });

  it('tracks valid basin control cutouts cleanly in FooterBasinEngine', () => {
    const basin = new FooterBasinEngine();
    basin.resize(1200, 180);
    basin.setControlCutouts([
      { id: 'skip-btn', x: 820, y: 80, width: 140, height: 38, borderRadius: 10 },
      { id: 'tiny-bad', x: 10, y: 10, width: 6, height: 6, borderRadius: 2 },
    ]);
    assert.equal(basin.getControlCutouts().length, 1);
    assert.equal(basin.getControlCutouts()[0]!.id, 'skip-btn');

    basin.setWeather(true, 'snow', 3, 'winter', 8, 22, 70);
    basin.triggerDemoFill('snow');
    basin.step(0.05);
    assert.equal(basin.getHudState().mode, 'snow');
    assert.ok(basin.getHudState().fillPct > 0);
  });

  it('prevents inter-button snow geyser spikes across adjacent cutouts and compacts settled basin snow', () => {
    const basin = new FooterBasinEngine();
    basin.resize(1200, 220);
    basin.setFillLevel('mid');
    // Side-by-side buttons separated by a narrow 8px gap
    basin.setControlCutouts([
      { id: 'left-btn', x: 300, y: 120, width: 180, height: 38, borderRadius: 10 },
      { id: 'right-btn', x: 488, y: 120, width: 180, height: 38, borderRadius: 10 },
    ]);
    basin.setWeather(true, 'snow', 4, 'winter', 12, 24, 72);
    basin.triggerDemoFill('snow');
    const peakBefore = basin.getHudState().fillPct;
    for (let i = 0; i < 60; i++) {
      basin.step(0.05);
    }
    const maxSpike = (basin as unknown as { snowBins: Float32Array }).snowBins;
    const gapPeak = Math.max(maxSpike[Math.floor(484 / 6)]!, maxSpike[Math.floor(486 / 6)]!);
    assert.ok(gapPeak < basin.getTargetDepthPx() * 1.12, `gap snow spike too tall: ${gapPeak}`);
    assert.ok(basin.getHudState().fillPct < peakBefore, 'manual settled snow should visibly compact over time');
  });
});

describe('v1.11.0 IMU gravity parity, peer-reviewed physics & Saint-Venant basin', () => {
  it('fuses 3D gyro + accelerometer gravity, rejects high-G jerks, and preserves D-Alembert inertia', () => {
    const right90 = fuseImuMotionSample({
      ax: 9.80665,
      ay: 0,
      az: 0,
      linAx: 4.9,
      linAy: 0,
      rotAlphaDegS: 0,
      rotBetaDegS: 0,
      rotGammaDegS: 0,
      prevGravityX: 1,
      prevGravityY: 0,
      prevGravityZ: 0,
      dt: 0.016,
    });
    assert.ok(right90.gravityX > 0.98 && Math.abs(right90.gravityY) < 0.05);
    assert.ok(right90.accelX < -0.45 && right90.joltX < -0.45);
    assert.ok(Math.abs(Math.hypot(right90.gravityX, right90.gravityY, right90.gravityZ) - 1) < 1e-4);

    // High-G downward bounce spike should attenuate accelerometer trust instead of rotating down sideways
    const shakeFiltered = fuseImuMotionSample({
      ax: 28,
      ay: -28,
      az: 0,
      prevGravityX: 0,
      prevGravityY: 1,
      prevGravityZ: 0,
      rotAlphaDegS: 0,
      rotBetaDegS: 0,
      rotGammaDegS: 0,
      dt: 0.016,
    });
    assert.ok(shakeFiltered.gravityY > 0.9 && Math.abs(shakeFiltered.gravityX) < 0.25);

    const g3Up = computeOrientationGravity3D(0, -90, 0);
    assert.ok(g3Up.gravityY < -0.95);

    const ctrl = new DeviceMotionController();
    ctrl.setSimulatedTilt(-90);
    const stLeft = ctrl.getState();
    assert.equal(stLeft.active, true);
    assert.equal(stLeft.sensorSource, 'simulated');
    assert.ok(stLeft.gravityX! < -0.98 && Math.abs(stLeft.gravityY!) < 0.05);

    ctrl.setSimulatedTilt(180);
    const stInv = ctrl.getState();
    assert.ok(stInv.gravityY! < -0.98);

    const resolved = resolveMotionPhysics(stInv);
    assert.ok(resolved.gy < -0.98);
  });

  it('evaluates peer-reviewed fluid, solid-mechanics, and radiative optics equations', () => {
    assert.ok(computeParticleRelaxationTimeSec(2.0, 9.80665) > 0.15);
    assert.equal(computeRaindropAspectRatio(0.4), 1.0);
    assert.ok(computeRaindropAspectRatio(4.0) < 0.85);
    assert.ok(computeBondNumber(2.0) < 0.84);
    assert.equal(shouldPendantDropDetach(2.0), false);
    assert.equal(shouldPendantDropDetach(6.2), true);
    assert.ok(computeIcicleFlexuralStressPa(28, 3, 9.81) > computeIcicleFlexuralStressPa(10, 3, 9.81));
    assert.equal(shouldIcicleSnap(42, 2.5, 9.81), true);
    assert.ok(computeLogWindProfileFactor(0.1) < computeLogWindProfileFactor(0.9));
    assert.ok(computeStrouhalFlutterHz(0.01, 1.0) > 10);
    const mag = computeMagnusAcceleration(4, 10, 0);
    assert.ok(Math.abs(mag.ax) < 1e-6 && mag.ay > 0);
    assert.ok(henyeyGreensteinPhase(1.0, 0.75) > henyeyGreensteinPhase(-1.0, 0.75));
    assert.ok(computeAngstromOpticalDepth(0.45, 0.12) > computeAngstromOpticalDepth(0.65, 0.12));
    const minDev = computeIceHaloMinDeviationDeg(1.309);
    assert.ok(minDev > 21.5 && minDev < 22.2);
  });

  it('slides DOM surface snow laterally and snaps icicles under tilted gravity in SurfacePhysicsEngine', () => {
    const engine = new SurfacePhysicsEngine();
    const fakeEl = {
      nodeType: 1,
      tagName: 'DIV',
      contains: () => false,
      style: { setProperty: () => {}, removeProperty: () => {} },
    } as unknown as Element;
    const bins = new Float32Array(20);
    for (let i = 0; i < 10; i++) bins[i] = 10;
    const col: ActiveCollider = {
      el: fakeEl,
      kind: 'card',
      fixed: false,
      zOrder: 1,
      borderRadius: 8,
      borderBottomRadius: 8,
      ringOutset: 0,
      left: 100,
      top: 100,
      width: 120,
      height: 80,
      right: 220,
      bottom: 180,
      state: {
        binWidth: 6,
        snowBins: bins,
        drips: [],
        icicles: [{ relX: 40, length: 40, targetLength: 40, baseWidth: 4, glintPhase: 0, lean: 0 }],
        leaves: [],
        lastWidth: 120,
        crustStrength: 0.1,
      },
    };
    engine.colliders = [col];
    engine.setDeviceMotion({
      active: true,
      mobile: true,
      permission: 'granted',
      tiltX: 1,
      tiltY: 0,
      gravityX: 1,
      gravityY: 0,
      gravityZ: 0,
      joltX: 0,
      joltY: 0,
      shakeG: 0.2,
    });
    for (let s = 0; s < 10; s++) {
      engine.step(0.05, 'snow', 3, 'winter', 4, []);
    }
    assert.ok((col.state.snowBins[15] ?? 0) > 0, 'snow should slide downhill into right-side bins');
    assert.equal(col.state.icicles.length, 0, 'long brittle icicle should snap under lateral 1g torque');
    assert.ok(engine.iceShards.length >= 1, 'snapped icicle should spawn falling shard');
  });

  it('conserves water volume and banks waves & snow downhill via 1D Saint-Venant solver in FooterBasinEngine', () => {
    const testWaterSide = (gx: number, gy: number) => {
      const basin = new FooterBasinEngine();
      basin.resize(600, 320);
      basin.setFillLevel('mid');
      basin.setWeather(true, 'rain', 3, 'spring', 4, 55, 80);
      basin.triggerDemoFill('water');
      const before = Array.from(basin.getWaterProfile()).reduce((a, b) => a + b, 0);
      basin.setDeviceMotion({
        active: true,
        mobile: true,
        permission: 'granted',
        tiltX: gx,
        tiltY: gy,
        gravityX: gx,
        gravityY: gy,
        gravityZ: 0,
        joltX: 0,
        joltY: 0,
        shakeG: 0,
      });
      for (let t = 0; t < 40; t++) basin.step(0.04);
      const afterArr = basin.getWaterProfile();
      const after = Array.from(afterArr).reduce((a, b) => a + b, 0);
      const half = Math.floor(afterArr.length / 2);
      const leftSum = Array.from(afterArr.slice(0, half)).reduce((a, b) => a + b, 0);
      const rightSum = Array.from(afterArr.slice(half)).reduce((a, b) => a + b, 0);
      return { before, after, leftSum, rightSum };
    };

    const tiltRight = testWaterSide(0.85, 0.52);
    assert.ok(tiltRight.rightSum > tiltRight.leftSum * 1.15, 'tilting right must slosh water right');
    assert.ok(Math.abs(tiltRight.after - tiltRight.before) / Math.max(1, tiltRight.before) < 0.03);

    const tiltLeft = testWaterSide(-0.85, 0.52);
    assert.ok(tiltLeft.leftSum > tiltLeft.rightSum * 1.15, 'tilting left must slosh water left');

    // Upside-down basin spills snow toward screen top
    const snowInv = new FooterBasinEngine();
    snowInv.resize(600, 320);
    snowInv.setWeather(true, 'snow', 3, 'winter', 4, 24, 80);
    snowInv.triggerDemoFill('snow');
    const snowBefore = Array.from(snowInv.getSnowProfile()).reduce((a, b) => a + b, 0);
    snowInv.setDeviceMotion({
      active: true,
      mobile: true,
      permission: 'granted',
      tiltX: 0,
      tiltY: -1,
      gravityX: 0,
      gravityY: -1,
      gravityZ: 0,
      joltX: 0,
      joltY: 0,
      shakeG: 0,
    });
    for (let t = 0; t < 30; t++) snowInv.step(0.04);
    const snowAfter = Array.from(snowInv.getSnowProfile()).reduce((a, b) => a + b, 0);
    assert.ok(snowAfter < snowBefore * 0.9, 'inverted phone should spill snow upward out of the basin');
  });
});

describe('v1.12.0 cross-platform IMU signs and weather-driven slip/grip tribology', () => {
  it('handles W3C Android properAcceleration vs iOS gravity coordinates cleanly', () => {
    // Android Chrome upright stationary: ay = +9.80665 (normal force opposing gravity) -> gy = +1
    const androidUpright = fuseImuMotionSample({
      ax: 0,
      ay: 9.80665,
      az: 0,
      properAcceleration: true,
      prevGravityX: 0,
      prevGravityY: 1,
      prevGravityZ: 0,
      dt: 0.016,
    });
    assert.ok(androidUpright.gravityY > 0.98 && Math.abs(androidUpright.gravityX) < 0.05);

    // Android Chrome tilted 90 deg right: ax = -9.80665 -> gx = +1
    const androidRight = fuseImuMotionSample({
      ax: -9.80665,
      ay: 0,
      az: 0,
      properAcceleration: true,
      prevGravityX: 1,
      prevGravityY: 0,
      prevGravityZ: 0,
      dt: 0.016,
    });
    assert.ok(androidRight.gravityX > 0.98 && Math.abs(androidRight.gravityY) < 0.05);

    // iOS Safari tilted 90 deg left: ax = -9.80665 (properAcceleration: false) -> gx = -1
    const iosLeft = fuseImuMotionSample({
      ax: -9.80665,
      ay: 0,
      az: 0,
      properAcceleration: false,
      prevGravityX: -1,
      prevGravityY: 0,
      prevGravityZ: 0,
      dt: 0.016,
    });
    assert.ok(iosLeft.gravityX < -0.98);
  });

  it('computes realistic weather-metric friction ordering across snow, leaves, ice, and water', () => {
    const stickyPack = computeMaterialFriction({
      material: 'snow',
      tempC: -0.5,
      rhPct: 86,
      lwc: 0.035,
      densityKgM3: 180,
      crustStrength: 0.15,
    });
    const slush = computeMaterialFriction({
      material: 'snow',
      tempC: 2.5,
      rhPct: 92,
      lwc: 0.12,
      wetness: 0.7,
    });
    const coldPowder = computeMaterialFriction({
      material: 'snow',
      tempC: -14,
      rhPct: 45,
      lwc: 0,
      densityKgM3: 75,
      crustStrength: 0.05,
    });
    assert.ok(slush.muStatic < stickyPack.muStatic, 'lubricated slush should slip sooner than sticky packing snow');
    assert.ok(coldPowder.muStatic < stickyPack.muStatic, 'cold powder should have lower grip than sticky packing snow');

    const dryLeaf = computeMaterialFriction({ material: 'leaves', tempC: 14, rhPct: 48, wetness: 0.05 });
    const wetLeaf = computeMaterialFriction({ material: 'leaves', tempC: 12, rhPct: 94, wetness: 0.8 });
    assert.ok(wetLeaf.muStatic > dryLeaf.muStatic * 2, 'wet plastered leaves must grip much harder than dry leaves');

    const wetIce = computeMaterialFriction({ material: 'ice', tempC: 0.2, wetness: 0.6 });
    const coldIce = computeMaterialFriction({ material: 'ice', tempC: -18, wetness: 0.0 });
    assert.ok(wetIce.muStatic < coldIce.muStatic, 'near-melting ice must be slicker than -18C dry ice');

    const coldWater = computeMaterialFriction({ material: 'water', tempC: 1 });
    const warmWater = computeMaterialFriction({ material: 'water', tempC: 28 });
    assert.ok(coldWater.viscosityPas > warmWater.viscosityPas, 'cold water viscosity must exceed warm water');

    // Static grip holds at gentle 12 deg tilt on sticky packing snow
    const deg12 = (12 * Math.PI) / 180;
    assert.equal(computeCoulombSlipAccelMs2(Math.sin(deg12), Math.cos(deg12), 0, stickyPack, 0), 0);
  });

  it('grips piled DOM snow at gentle tilt and slides cleanly at steep tilt in SurfacePhysicsEngine', () => {
    const engine = new SurfacePhysicsEngine();
    const fakeEl = {
      nodeType: 1,
      tagName: 'DIV',
      contains: () => false,
      style: { setProperty: () => {}, removeProperty: () => {} },
    } as unknown as Element;
    const bins = new Float32Array(20);
    for (let i = 0; i < 10; i++) bins[i] = 10;
    const col: ActiveCollider = {
      el: fakeEl,
      kind: 'card',
      fixed: false,
      zOrder: 1,
      borderRadius: 8,
      borderBottomRadius: 8,
      ringOutset: 0,
      left: 100,
      top: 100,
      width: 120,
      height: 80,
      right: 220,
      bottom: 180,
      state: {
        binWidth: 6,
        snowBins: bins,
        drips: [],
        icicles: [],
        leaves: [],
        lastWidth: 120,
        lwc: 0.035,
        snowDensityKgM3: 170,
        crustStrength: 0.25,
      },
    };
    engine.colliders = [col];

    // Gentle 10 deg tilt on sticky packing snow (~31F): must stay gripped (snowSlideVel === 0)
    const gentleRad = (10 * Math.PI) / 180;
    engine.setDeviceMotion({
      active: true,
      mobile: true,
      permission: 'granted',
      tiltX: Math.sin(gentleRad),
      tiltY: Math.cos(gentleRad),
      gravityX: Math.sin(gentleRad),
      gravityY: Math.cos(gentleRad),
      gravityZ: 0,
      joltX: 0,
      joltY: 0,
      shakeG: 0,
    });
    engine.step(0.04, 'snow', 2, 'winter', 2, [], { tempF: 31, humidity: 86 });
    assert.equal(col.state.snowSlideVel ?? 0, 0, 'sticky packing snow should hold static grip at 10 deg tilt');

    // Steep 50 deg tilt on cold powder (~10F): must break static friction, slide right, and build slide velocity
    col.state.lwc = 0;
    col.state.crustStrength = 0.05;
    col.state.snowDensityKgM3 = 80;
    const steepRad = (50 * Math.PI) / 180;
    engine.setDeviceMotion({
      active: true,
      mobile: true,
      permission: 'granted',
      tiltX: Math.sin(steepRad),
      tiltY: Math.cos(steepRad),
      gravityX: Math.sin(steepRad),
      gravityY: Math.cos(steepRad),
      gravityZ: 0,
      joltX: 0,
      joltY: 0,
      shakeG: 0,
    });
    for (let s = 0; s < 12; s++) {
      engine.step(0.04, 'snow', 2, 'winter', 2, [], { tempF: 10, humidity: 45 });
    }
    assert.ok((col.state.snowSlideVel ?? 0) > 25, 'powder snow at 50 deg tilt should accelerate rapidly downhill');
    assert.ok((col.state.snowBins[14] ?? 0) > 0, 'snow mass should slide into right-side bins');
  });

  it('banks basin snow briskly under tilt via momentum advection and wakes isIdle() when tilted', () => {
    const basin = new FooterBasinEngine();
    basin.resize(600, 320);
    basin.setFillLevel('mid');
    basin.setWeather(true, 'snow', 3, 'winter', 4, 10, 48);
    basin.seedInitialFill('snow', 2);
    const before = Array.from(basin.getSnowProfile()).reduce((a, b) => a + b, 0);

    // Tilting phone 50 deg right must keep isIdle() === false and slide majority of snow right within ~1.2s
    const steepRad = (50 * Math.PI) / 180;
    basin.setDeviceMotion({
      active: true,
      mobile: true,
      permission: 'granted',
      tiltX: Math.sin(steepRad),
      tiltY: Math.cos(steepRad),
      gravityX: Math.sin(steepRad),
      gravityY: Math.cos(steepRad),
      gravityZ: 0,
      joltX: 0,
      joltY: 0,
      shakeG: 0,
    });
    assert.equal(basin.isIdle(), false);
    for (let t = 0; t < 30; t++) {
      basin.step(0.04);
    }
    const arr = basin.getSnowProfile();
    const after = Array.from(arr).reduce((a, b) => a + b, 0);
    const half = Math.floor(arr.length / 2);
    const leftSum = Array.from(arr.slice(0, half)).reduce((a, b) => a + b, 0);
    const rightSum = Array.from(arr.slice(half)).reduce((a, b) => a + b, 0);
    assert.ok(rightSum > leftSum * 1.5, `expected right bank > 1.5x left bank within 1.2s (L=${leftSum.toFixed(1)}, R=${rightSum.toFixed(1)})`);
    assert.ok(Math.abs(after - before) / Math.max(1, before) < 0.08, 'bulk snow advection should preserve mass within compaction loss');
  });

  it('converges Android GravitySensor / properAcceleration right, left, and landscape 90/270 deg without inverting', () => {
    const converge = (input: Omit<Parameters<typeof fuseImuMotionSample>[0], 'prevGravityX' | 'prevGravityY' | 'prevGravityZ' | 'dt'>) => {
      let gx = 0;
      let gy = 1;
      let gz = 0;
      let out = fuseImuMotionSample({ ...input, prevGravityX: gx, prevGravityY: gy, prevGravityZ: gz, dt: 0.016 });
      for (let i = 0; i < 24; i++) {
        out = fuseImuMotionSample({ ...input, prevGravityX: gx, prevGravityY: gy, prevGravityZ: gz, dt: 0.016 });
        gx = out.gravityX;
        gy = out.gravityY;
        gz = out.gravityZ;
      }
      return out;
    };

    // Portrait tilted 45 deg right: proper accel (-6.94, +6.94, 0) -> gravityX > +0.6, gravityY > +0.6
    const right45 = converge({ ax: -6.934, ay: 6.934, az: 0, properAcceleration: true, orientationAngleDeg: 0 });
    assert.ok(right45.gravityX > 0.65 && right45.gravityY > 0.65, `expected (+0.707, +0.707), got (${right45.gravityX}, ${right45.gravityY})`);

    // Portrait tilted 45 deg left: proper accel (+6.94, +6.94, 0) -> gravityX < -0.6, gravityY > +0.6
    const left45 = converge({ ax: 6.934, ay: 6.934, az: 0, properAcceleration: true, orientationAngleDeg: 0 });
    assert.ok(left45.gravityX < -0.65 && left45.gravityY > 0.65, `expected (-0.707, +0.707), got (${left45.gravityX}, ${left45.gravityY})`);

    // Landscape 90 deg (CCW): upright Android proper accel (-9.81, 0, 0) / iOS Earth-down (+9.81, 0, 0) -> gy > 0.9
    const land90Android = converge({ ax: -9.80665, ay: 0, az: 0, properAcceleration: true, orientationAngleDeg: 90 });
    assert.ok(land90Android.gravityY > 0.95 && Math.abs(land90Android.gravityX) < 0.1, `land90 Android gy=${land90Android.gravityY}`);
    const land90Ios = converge({ ax: 9.80665, ay: 0, az: 0, properAcceleration: false, orientationAngleDeg: 90 });
    assert.ok(land90Ios.gravityY > 0.95 && Math.abs(land90Ios.gravityX) < 0.1, `land90 iOS gy=${land90Ios.gravityY}`);

    // Landscape 270 deg (CW): upright Android proper accel (+9.81, 0, 0) / iOS Earth-down (-9.81, 0, 0) -> gy > 0.9
    const land270Android = converge({ ax: 9.80665, ay: 0, az: 0, properAcceleration: true, orientationAngleDeg: 270 });
    assert.ok(land270Android.gravityY > 0.95 && Math.abs(land270Android.gravityX) < 0.1, `land270 Android gy=${land270Android.gravityY}`);
    const land270Ios = converge({ ax: -9.80665, ay: 0, az: 0, properAcceleration: false, orientationAngleDeg: 270 });
    assert.ok(land270Ios.gravityY > 0.95 && Math.abs(land270Ios.gravityX) < 0.1, `land270 iOS gy=${land270Ios.gravityY}`);
  });

  it('deterministically sheds falling sloughChunks off ledges for thin 4px snow caps at 60fps dt when tilted', () => {
    const engine = new SurfacePhysicsEngine();
    const fakeEl = {
      nodeType: 1,
      tagName: 'BUTTON',
      contains: () => false,
      style: { setProperty: () => {}, removeProperty: () => {} },
    } as unknown as Element;
    const bins = new Float32Array(12);
    bins.fill(4.0);
    const col: ActiveCollider = {
      el: fakeEl,
      kind: 'pill',
      fixed: false,
      zOrder: 1,
      borderRadius: 12,
      borderBottomRadius: 12,
      ringOutset: 0,
      left: 80,
      top: 120,
      width: 72,
      height: 36,
      right: 152,
      bottom: 156,
      state: {
        binWidth: 6,
        snowBins: bins,
        drips: [],
        icicles: [],
        leaves: [],
        lastWidth: 72,
        lwc: 0.01,
        snowDensityKgM3: 110,
        crustStrength: 0.02,
        edgeSpillAccum: 0,
      },
    };
    engine.colliders = [col];

    const tiltRad = (45 * Math.PI) / 180;
    engine.setDeviceMotion({
      active: true,
      mobile: true,
      permission: 'granted',
      tiltX: Math.sin(tiltRad),
      tiltY: Math.cos(tiltRad),
      gravityX: Math.sin(tiltRad),
      gravityY: Math.cos(tiltRad),
      gravityZ: 0,
      joltX: 0,
      joltY: 0,
      shakeG: 0,
    });

    for (let s = 0; s < 45; s++) {
      engine.step(0.016, 'snow', 2, 'winter', 2, [], { tempF: 18, humidity: 55 });
    }
    assert.ok(engine.sloughChunks.length > 0, `expected thin 4px ledge snow tilted 45 deg at 60fps to shed visible sloughChunks, got ${engine.sloughChunks.length}`);
  });
});

describe('v1.13.0 photorealistic holiday sprite pack & local-first streaming', () => {
  it('ships 24 holidays with 10 transparent 256x256 WebPs each (240 sprites) on disk', () => {
    const entries = Object.entries(HOLIDAY_PHOTO_SPRITE_COUNTS);
    assert.equal(entries.length, 24);
    let total = 0;
    for (const [id, count] of entries) {
      assert.equal(count, 10, `${id} should declare 10 photoreal sprite variants`);
      assert.equal(getHolidayPhotoSpriteCount(id as keyof typeof HOLIDAY_PHOTO_SPRITE_COUNTS), 10);
      for (let i = 1; i <= 10; i++) {
        const padded = String(i).padStart(2, '0');
        const fp = resolve(import.meta.dirname, '..', 'assets', 'holidays', id, `${padded}.webp`);
        assert.equal(existsSync(fp), true, `missing holiday sprite ${id}/${padded}.webp`);
        assert.ok(statSync(fp).size > 1024, `holiday sprite ${id}/${padded}.webp unexpectedly small`);
        total++;
      }
    }
    assert.equal(total, 240);
  });

  it('resolves local-first holiday sprite URLs with CDN fallback and setHolidayAssetBaseUrl override', () => {
    assert.equal(getHolidayAssetBaseUrl(), DEFAULT_LOCAL_HOLIDAY_ASSET_BASE_URL);
    const localUrl = getHolidayPhotoSpriteUrl('hanukkah', 0);
    assert.ok(localUrl?.startsWith(`${DEFAULT_LOCAL_HOLIDAY_ASSET_BASE_URL}/hanukkah/01.webp`));
    const cdnUrl = getHolidayPhotoSpriteUrl('hanukkah', 9, true);
    assert.ok(cdnUrl?.startsWith(`${DEFAULT_CDN_HOLIDAY_ASSET_BASE_URL}/hanukkah/10.webp`));

    setHolidayAssetBaseUrl('https://assets.example.com/wfx-holidays/');
    assert.equal(getHolidayAssetBaseUrl(), 'https://assets.example.com/wfx-holidays');
    assert.ok(getHolidayPhotoSpriteUrl('christmas', 4)?.startsWith('https://assets.example.com/wfx-holidays/christmas/05.webp'));

    setHolidayAssetBaseUrl('');
    assert.equal(getHolidayAssetBaseUrl(), DEFAULT_LOCAL_HOLIDAY_ASSET_BASE_URL);
  });
});

describe('v1.15.0 extreme terrestrial weather, optics, WebGPU caps, carving, and audio', () => {
  it('supports all 6 new extreme conditions with realistic WMO/NWS alert derivation', () => {
    const newConditions = ['blizzard', 'tornado', 'hurricane', 'sandstorm', 'wildfire', 'volcanic_ash'] as const;
    for (const cond of newConditions) {
      assert.equal(isValidWeatherCondition(cond), true);
      const ov = computeOverrideSurface(cond, 2);
      assert.ok(typeof ov.frostPower === 'number');
    }

    const blizzard = deriveLiveWeatherAndPower(
      { available: true, code: 75, tempF: 12, windMph: 38, windGustsMph: 48, snowfallCm: 3.5 },
      null,
    );
    assert.equal(blizzard.condition, 'blizzard');

    const tornado = deriveLiveWeatherAndPower(
      {
        available: true,
        code: 95,
        tempF: 78,
        windMph: 28,
        alerts: [{ event: 'Tornado Warning', severity: 'Extreme', headline: 'Radar confirmed tornado' }],
      },
      null,
    );
    assert.equal(tornado.condition, 'tornado');

    const hurricane = deriveLiveWeatherAndPower(
      {
        available: true,
        code: 65,
        tempF: 80,
        windMph: 80,
        windGustsMph: 96,
        alerts: [{ event: 'Hurricane Warning', severity: 'Extreme', headline: 'Category 2 eyewall' }],
      },
      null,
    );
    assert.equal(hurricane.condition, 'hurricane');

    const dust = deriveLiveWeatherAndPower(
      { available: true, code: 3, tempF: 96, windMph: 30, windGustsMph: 42, dustUgM3: 280 },
      null,
    );
    assert.equal(dust.condition, 'sandstorm');

    const fire = deriveLiveWeatherAndPower(
      {
        available: true,
        code: 0,
        tempF: 94,
        windMph: 22,
        pm25UgM3: 95,
        alerts: [{ event: 'Red Flag Warning', severity: 'Severe', headline: 'Active wildfire smoke' }],
      },
      null,
    );
    assert.equal(fire.condition, 'wildfire');

    const volcano = deriveLiveWeatherAndPower(
      {
        available: true,
        code: 0,
        tempF: 68,
        alerts: [{ event: 'Volcanic Ashfall Advisory', severity: 'Extreme', headline: 'Tephra plume' }],
      },
      null,
    );
    assert.equal(volcano.condition, 'volcanic_ash');
  });

  it('computes Rankine vortex, Bagnold saltation, Holland cyclone, Wilson-Huang tephra, Planckian embers, and light pillars', () => {
    const coreEdge = computeRankineVortex(45, 45, 72);
    const outer = computeRankineVortex(180, 45, 72);
    assert.ok(coreEdge.tangentialWindMs > outer.tangentialWindMs);
    assert.ok(coreEdge.pressureDeficitHpa > outer.pressureDeficitHpa);

    const stillSand = computeBagnoldSaltation(2.0);
    assert.equal(stillSand.isSaltating, false);
    assert.equal(stillSand.massFluxKgMS, 0);
    const galeSand = computeBagnoldSaltation(22.0);
    assert.equal(galeSand.isSaltating, true);
    assert.ok(galeSand.massFluxKgMS > 0);
    assert.ok(galeSand.frictionVelMs > galeSand.thresholdFrictionVelMs);

    const rmwWind = computeHollandCycloneWind(35, 35, 62);
    const farWind = computeHollandCycloneWind(150, 35, 62);
    assert.ok(rmwWind > farWind);
    assert.ok(rmwWind >= 55);

    const coarseAsh = computeTephraFallVelocityMs(2.0);
    const fineAsh = computeTephraFallVelocityMs(0.15);
    assert.ok(coarseAsh > fineAsh);

    const hotEmber = computeBlackbodyEmberRgb(2400);
    const coolingEmber = computeBlackbodyEmberRgb(850);
    assert.ok(hotEmber[0] >= coolingEmber[0]);
    assert.ok(hotEmber[1] > coolingEmber[1]);

    assert.equal(computeLightPillarStrength(-18, 4, false) > 0, true);
    assert.equal(computeLightPillarStrength(5, 4, false), 0);

    const nightGeoStorm = computeOpticalPhenomena({
      solarElevDeg: -22,
      lunarElevDeg: 15,
      lunarIllumination: 0.2,
      lat: 40.44,
      tempC: -15,
      cloudCoverPct: 10,
      kpIndex: 6.5,
    });
    assert.ok(nightGeoStorm.auroraStrength > 0.25);
    assert.ok(nightGeoStorm.lightPillarStrength > 0);
  });

  it('configures ultra 4K WebGPU caps while keeping potato WebGPU-free, supports audio default mute and pointer snow carving', () => {
    assert.equal(PERFORMANCE_PROFILES.ultra.webgpuEnabled, true);
    assert.equal(PERFORMANCE_PROFILES.ultra.dprCap, 3);
    assert.equal(PERFORMANCE_PROFILES.ultra.maxParticlesCap, 2800);
    assert.equal(PERFORMANCE_PROFILES.potato.webgpuEnabled, false);
    assert.equal(PERFORMANCE_PROFILES.potato.webglEnabled, false);

    const audio = new WeatherAudioEngine();
    assert.equal(audio.isMuted(), true);
    audio.update('storm', 1.2, 42);
    audio.triggerThunder(0.9);
    audio.destroy();

    const basin = new FooterBasinEngine();
    assert.equal(mapConditionToBasinMode('blizzard'), 'snow');
    assert.equal(mapConditionToBasinMode('volcanic_ash'), 'snow');
    assert.equal(mapConditionToBasinMode('hurricane'), 'water');
    basin.resize(600, 160);
    basin.setWeather(true, 'blizzard', 2, 'winter', 15, 18, 80);
    const profile = basin.getSnowProfile();
    for (let i = 0; i < profile.length; i++) {
      profile[i] = 24;
    }
    const carved = basin.applyPointerCarve(300, 140, 260, -80);
    assert.equal(carved, true);
    const minDepth = Math.min(...profile);
    assert.ok(minDepth < 24);
  });
});

describe('v1.16.0 granular leaf/snow stability and fleet pulse tracker', () => {
  it('keeps dry autumn leaf mounds free of checkerboard spikes and preserves mass on flat basins', () => {
    const basin = new FooterBasinEngine();
    basin.resize(720, 240);
    basin.setFillLevel('mid');
    basin.setWeather(true, 'wind', 2, 'autumn', 6, 54, 48);
    basin.seedInitialFill('leaves', 2);

    const leaves = basin.getLeafProfile();
    const initialMass = Array.from(leaves).reduce((a, b) => a + b, 0);
    assert.ok(initialMass > 50, 'expected seeded leaf mass');

    for (let f = 0; f < 180; f++) {
      basin.step(0.016);
    }

    const afterLeaves = basin.getLeafProfile();
    const afterMass = Array.from(afterLeaves).reduce((a, b) => a + b, 0);
    assert.ok(
      afterMass >= initialMass * 0.97 && afterMass <= initialMass * 1.12,
      `leaf mound mass drifted unexpectedly: before=${initialMass.toFixed(1)}, after=${afterMass.toFixed(1)}`,
    );

    let maxAdjDelta = 0;
    let maxLeafDepth = 0;
    for (let i = 0; i < afterLeaves.length; i++) {
      const cur = afterLeaves[i] ?? 0;
      if (cur > maxLeafDepth) maxLeafDepth = cur;
      if (i + 1 < afterLeaves.length) {
        maxAdjDelta = Math.max(maxAdjDelta, Math.abs((afterLeaves[i + 1] ?? 0) - cur));
      }
    }
    assert.ok(maxAdjDelta < 14, `expected smooth leaf mounds without comb spikes, got maxAdjDelta=${maxAdjDelta.toFixed(2)}`);
    assert.ok(maxLeafDepth < 140, `expected bounded leaf depth, got ${maxLeafDepth.toFixed(1)}`);

    const vel = (basin as unknown as { leafU: Float32Array }).leafU;
    const maxVel = Math.max(...Array.from(vel, (v) => Math.abs(v)));
    assert.equal(maxVel, 0, `expected settled leaf velocities to stick at 0, got maxVel=${maxVel}`);
  });

  it('holds granular snow still under gentle 12-deg phone tilt and arrests cleanly when leveled', () => {
    const basin = new FooterBasinEngine();
    basin.resize(600, 320);
    basin.setFillLevel('mid');
    basin.setWeather(true, 'snow', 3, 'winter', 4, 18, 52);
    basin.seedInitialFill('snow', 2);

    const initialArr = Array.from(basin.getSnowProfile());
    const half = Math.floor(initialArr.length / 2);
    const initialRight = initialArr.slice(half).reduce((a, b) => a + b, 0);

    const gentleRad = (12 * Math.PI) / 180;
    basin.setDeviceMotion({
      active: true,
      mobile: true,
      permission: 'granted',
      tiltX: Math.sin(gentleRad),
      tiltY: Math.cos(gentleRad),
      gravityX: Math.sin(gentleRad),
      gravityY: Math.cos(gentleRad),
      gravityZ: 0,
      joltX: 0,
      joltY: 0,
      shakeG: 0,
    });
    for (let t = 0; t < 40; t++) {
      basin.step(0.025);
    }
    const gentleRight = Array.from(basin.getSnowProfile().slice(half)).reduce((a, b) => a + b, 0);
    assert.ok(
      Math.abs(gentleRight - initialRight) / Math.max(1, initialRight) < 0.02,
      `expected 12-deg gentle tilt to respect Coulomb grip without water-like flow (before=${initialRight.toFixed(1)}, after=${gentleRight.toFixed(1)})`,
    );

    const steepRad = (50 * Math.PI) / 180;
    basin.setDeviceMotion({
      active: true,
      mobile: true,
      permission: 'granted',
      tiltX: Math.sin(steepRad),
      tiltY: Math.cos(steepRad),
      gravityX: Math.sin(steepRad),
      gravityY: Math.cos(steepRad),
      gravityZ: 0,
      joltX: 0,
      joltY: 0,
      shakeG: 0,
    });
    for (let t = 0; t < 25; t++) basin.step(0.03);

    // Level phone back to 0 deg and verify granular snow stops without sloshing back and forth
    basin.setDeviceMotion({
      active: true,
      mobile: true,
      permission: 'granted',
      tiltX: 0,
      tiltY: 1,
      gravityX: 0,
      gravityY: 1,
      gravityZ: 0,
      joltX: 0,
      joltY: 0,
      shakeG: 0,
    });
    for (let t = 0; t < 15; t++) basin.step(0.02);
    const snowU = (basin as unknown as { snowU: Float32Array }).snowU;
    const residualU = Math.max(...Array.from(snowU, (v) => Math.abs(v)));
    assert.ok(residualU < 1.0, `expected leveled snow velocity to arrest cleanly, got max|u|=${residualU.toFixed(2)}`);
  });

  it('renders live fleet count & outdated status in attribution pill and validates pulse Worker SVG helpers', () => {
    const entries = [
      {
        id: 'weather-fx',
        order: 10,
        name: 'Weather-FX',
        brandUrl: 'https://falcontechnix.com/#weather-fx',
        repoUrl: 'https://github.com/sworrl/weather-fx',
        licenseLabel: 'AGPL-3.0',
        accentDark: '#38bdf8',
        accentLight: '#0369a1',
        borderDark: 'rgba(56, 189, 248, 0.24)',
        borderLight: 'rgba(2, 132, 199, 0.22)',
        currentVersion: '1.16.0',
        getIconSvg: (t: 'dark' | 'light') => getBrandIconSvg('sm', { theme: t }),
      },
    ];

    const plainMarkup = buildUnifiedAttributionMarkup(entries, true);
    assert.equal(plainMarkup.includes('class="fleet'), false);

    const pulseMarkup = buildUnifiedAttributionMarkup(entries, true, undefined, {
      latestVersion: '1.16.0',
      updatedAt: 1797180000,
      sites: { total: 4, upToDate: 3, outOfDate: 1 },
      sessions: { total: 19, upToDate: 16, outOfDate: 3 },
    });
    assert.ok(pulseMarkup.includes('<button type="button" class="fleet fleet--warn" data-ft-fleet-entry="weather-fx" aria-haspopup="dialog"'));
    assert.equal(pulseMarkup.includes('<a class="fleet'), false);
    assert.ok(pulseMarkup.includes('4 sites &middot; 19 live &middot; 1 outdated'));
    assert.ok(pulseMarkup.includes('fleet--warn'));
    assert.ok(pulseMarkup.includes('Sites: 3 up to date, 1 outdated'));

    assert.equal(comparePulseSemver('1.16.0', '1.15.0'), 1);
    assert.equal(comparePulseSemver('1.15.0', '1.16.0'), -1);
    assert.equal(sanitizeSiteKey('https://New.JordanBanana.com:8443/path'), 'new.jordanbanana.com');
    assert.equal(isLoopbackHost('localhost'), true);
    assert.equal(isLoopbackHost('127.0.0.1'), true);
    assert.equal(isLoopbackHost('falcontechnix.com'), false);

    const sampleStats = {
      latestVersion: '1.16.0',
      updatedAt: 1797180000,
      sites: { total: 3, upToDate: 2, outOfDate: 1 },
      sessions: { total: 12, upToDate: 9, outOfDate: 3 },
      versions: [
        { version: '1.16.0', sites: 2, sessions: 9, upToDate: true },
        { version: '1.15.0', sites: 1, sessions: 3, upToDate: false },
      ],
      history: [
        { ts: 1797179100, sitesTotal: 2, sitesUpToDate: 1, sitesOutOfDate: 1, sessionsTotal: 8, sessionsUpToDate: 5, sessionsOutOfDate: 3 },
        { ts: 1797180000, sitesTotal: 3, sitesUpToDate: 2, sitesOutOfDate: 1, sessionsTotal: 12, sessionsUpToDate: 9, sessionsOutOfDate: 3 },
      ],
    };

    const modalDark = buildFleetModalMarkup(entries[0]!, sampleStats, {
      isDark: true,
      hours: 24,
      cacheBust: 12345,
    });
    assert.ok(modalDark.includes('role="dialog"'));
    assert.ok(modalDark.includes('aria-modal="true"'));
    assert.ok(modalDark.includes('data-ft-fleet-close="backdrop"'));
    assert.ok(modalDark.includes('data-ft-fleet-close="button"'));
    assert.ok(modalDark.includes('data-ft-fleet-hours="24"'));
    assert.ok(modalDark.includes('data-ft-fleet-hours="168"'));
    assert.ok(modalDark.includes('<svg xmlns="http://www.w3.org/2000/svg"'));
    assert.ok(modalDark.includes('aria-label="Live fleet tracker chart (24h)"'));
    assert.equal(modalDark.includes('<img class="chart"'), false);
    assert.ok(modalDark.includes('/graph.svg?theme=dark&amp;hours=24'));
    assert.ok(modalDark.includes('2 up to date &middot; 1 outdated'));
    assert.ok(modalDark.includes('9 up to date &middot; 3 outdated'));
    assert.ok(modalDark.includes('v1.16.0 &middot; 2 sites &middot; 9 live'));
    assert.ok(modalDark.includes('v1.15.0 &middot; 1 site &middot; 3 live'));
    assert.equal(modalDark.includes('onerror='), false);

    const modalLight = buildFleetModalMarkup(entries[0]!, sampleStats, {
      isDark: false,
      hours: 168,
    });
    assert.ok(modalLight.includes('aria-label="Live fleet tracker chart (168h)"'));
    assert.ok(modalLight.includes('/graph.svg?theme=light&amp;hours=168'));

    const modalOffline = buildFleetModalMarkup(
      { ...entries[0]!, pulseUrl: 'off' },
      sampleStats,
      { isDark: true, hours: 24 },
    );
    assert.equal(modalOffline.includes('<img class="chart"'), false);
    assert.equal(modalOffline.includes('class="chart-wrap"'), false);
    assert.ok(modalOffline.includes('https://github.com/sworrl/weather-fx'));

    const badgeSvg = renderFleetBadgeSvg(sampleStats);
    assert.ok(badgeSvg.includes('<svg'));
    assert.ok(badgeSvg.includes('3 sites | 12 live | 2 ok / 1 old'));

    const graphSvg = renderFleetGraphSvg(sampleStats, { theme: 'dark', hours: 24 });
    assert.ok(graphSvg.includes('<svg'));
    assert.ok(graphSvg.includes('Weather-FX Live Fleet Tracker'));
    assert.ok(graphSvg.includes('Sites Up to Date'));
    assert.ok(graphSvg.includes('Sites Out of Date'));
    assert.ok(graphSvg.includes('v1.16.0: 2 sites / 9 live (current)'));
  });

  it('prunes nested UI exclusion rects and uses iterative evenodd union clipping', () => {
    const raw = [
      { left: 40, top: 80, width: 420, height: 260, radius: 12 }, // outer card
      { left: 60, top: 240, width: 320, height: 44, radius: 22 }, // button nested inside card
      { left: 0, top: 0, width: 1270, height: 700, radius: 0 }, // full-viewport wrapper
      { left: 8, top: 8, width: 10, height: 8, radius: 2 }, // tiny degenerate box
      { left: 500, top: 100, width: 180, height: 120, radius: 10 }, // sibling card
    ];
    const filtered = filterUiExclusionRects(raw, 1280, 720, 48);
    assert.equal(filtered.length, 2);
    assert.equal(filtered[0]!.width, 420);
    assert.equal(filtered[1]!.width, 180);

    let saves = 0;
    let clips = 0;
    let rectCalls = 0;
    const mockCtx = {
      save: () => { saves += 1; },
      beginPath: () => {},
      rect: () => { rectCalls += 1; },
      roundRect: () => {},
      clip: (rule?: string) => {
        assert.equal(rule, 'evenodd');
        clips += 1;
      },
    } as unknown as CanvasRenderingContext2D;

    const clipped = clipOutsideUiRects(mockCtx, 1280, 720, filtered);
    assert.equal(clipped, true);
    assert.equal(saves, 1);
    assert.equal(clips, 2);
    assert.equal(rectCalls, 2);

    const spawn = pickSafeMotifSpawn('left-gutter', 1280, 720, 28, [
      { left: 0, top: 0, width: 120, height: 720, radius: 0 },
    ]);
    assert.equal(spawn.clear, true);
    assert.notEqual(spawn.zone, 'left-gutter');
    assert.ok(spawn.x > 120);
  });

  it('preserves holiday asset URLs in normalized manifests and derives subpath report-failure URLs', () => {
    const manifest = normalizeRuntimeManifest({
      active: true,
      version: '1.18.0',
      commitSha: 'abcdef1234567890abcdef1234567890abcdef12',
      assets: {
        js: '/sub/weather-fx-runtime/abcdef12/weather-fx-runtime.js',
        css: '/sub/weather-fx-runtime/abcdef12/weather-fx-runtime.css',
        holidays: '/sub/weather-fx-runtime/holidays',
      },
      sha256: { js: 'aa', css: 'bb', holidays: 'cc' },
      holidaysUrl: '/sub/weather-fx-runtime/holidays',
    });
    assert.ok(manifest);
    assert.equal(manifest.assets.holidays, '/sub/weather-fx-runtime/holidays');
    assert.equal(manifest.sha256.holidays, 'cc');
    assert.equal(manifest.holidaysUrl, '/sub/weather-fx-runtime/holidays');

    assert.equal(
      deriveReportFailureUrl('https://example.com/sub/weather-fx-runtime/manifest.json'),
      'https://example.com/sub/weather-fx-runtime/report-failure',
    );
    assert.equal(
      deriveReportFailureUrl('/app/weather-fx-runtime/manifest.json', 'https://example.com'),
      'https://example.com/app/weather-fx-runtime/report-failure',
    );
  });
});
