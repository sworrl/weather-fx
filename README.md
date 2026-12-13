# Weather-FX by Falcon Technix (`@falcontechnix/weather-fx`)

[![Weather-FX Live Fleet](https://weather-fx-pulse.falcontechnix.com/badge.svg)](https://weather-fx-pulse.falcontechnix.com/graph.svg)

Standalone client-side weather physics, coastal humidity condensation, inverse FFT spectral turbulence, and WebGL optics engine with optional React bindings, reusable Go and Rust runtime updaters, and an interactive deployment CLI. One stylesheet (`@falcontechnix/weather-fx/styles.css`) handles procedural frost borders, glass humidity sheen, thermal sensor overlays, the studio switcher, and the interactive footer basin.

**Interactive Demo:** [demo/](demo/) | **Product Home:** <https://falcontechnix.com/#weather-fx>

What is included:

- **20 weather conditions x 4 power tiers (P1 to P4) + compound hazards**: `clear`, `frost`, `cloudy`, `fog`, `freezing_fog`, `rain`, `freezing_rain`, `sleet`, `snow`, `blizzard`, `storm`, `tornado`, `hurricane`, `hail`, `wind`, `sandstorm`, `heat`, `haze`, `wildfire`, and `volcanic_ash`, plus live `aerosolRegime` (`urban_haze`, `wildfire_smoke`, `blowing_dust`, `pollen`, `volcanic_ash`) and `secondaryHazards` (`blowing_snow`, `high_wind`, `fog_bank`, `radiation_frost`, `sunbreaks`, `glaze_risk`, `lightning_risk`, `tornado_watch`, `cyclone_surge`, `light_pillars`, `mammatus`, `virga`, `ember_fall`).
- **Astronomical ephemeris & sky optics ([celestialOptics.ts](src/core/celestialOptics.ts), [AtmosphereWebGL.tsx](src/react/AtmosphereWebGL.tsx))**: computes Meeus/NOAA solar elevation/azimuth and twilight phases, synodic moon phase and disk illumination, Kasten-Young airmass + Rayleigh/Mie/ozone sky palettes, 42-deg/51-deg rainbow arcs, 22-deg ice halos with sundogs, geomagnetic aurora curtains, and meteor shower windows (Quadrantids, Lyrids, Eta Aquariids, Perseids, Orionids, Leonids, Geminids).
- **Thermodynamics, air properties & energy balance ([atmosphericPhysics.ts](src/core/atmosphericPhysics.ts))**: computes moist-air density and Sutherland dynamic viscosity from barometric pressure, Stull wet-bulb phase transitions, Brunt clear-sky longwave radiative cooling (`surfaceTempF` and radiation frost), Penman/Dalton surface drying and virga evaporation, sub-freezing snowpack persistence/crust refreezing (`stepSnowpackEnergy`), NOAA Heat Index / NWS Wind Chill / WBGT / convective shimmer (`C_n^2`), and Romps `CAPE * precip` intracloud vs cloud-to-ground lightning partitioning.
- **Coastal humidity and dropwise glass condensation ([atmosphericPhysics.ts](src/core/atmosphericPhysics.ts), [AtmosphereWebGL.tsx](src/react/AtmosphereWebGL.tsx))**: computes Petters-Kreidenweis kappa-Kohler marine aerosol swelling (`gf`), Beysens breath-figure dropwise nucleation from dewpoint depression (`T - Td`), Furmidge stick-slip glass droplet surges, and Mie forward-scattering bloom. High coastal humidity (such as `95% RH` at `57F`) renders coastal vapor wisps, coalescing card-edge dew beads, and wipeable WebGL lens condensation with zero fake frost.
- **1D/2D radix-2 FFT spectral turbulence engine ([spectralNoise.ts](src/core/spectralNoise.ts))**: synthesizes Kolmogorov `1D` gust/drift envelopes (`generateTurbulenceSeries1D`), anisotropic `64x64` Hermitian `2D` moisture/nucleation fields (`generateSpectralField2D`), and a divergence-free `CurlWindField` with logarithmic boundary-layer shear driving wind eddies across snowflakes, rain sheets, leaves, and droplets.
- **Non-uniform per-element frost ([frostGenerator.ts](src/core/frostGenerator.ts))**: builds a 6-variant FFT texture pool per power level and calls `applyElementFrostVariation` on each collider so adjacent cards receive independent corner variants, windward reach scaling from real `windDirectionDeg`, shifted top-edge phases, and varying frost opacity instead of cloned stamps.
- **Dual-canvas scroll-locked DOM surface physics ([surfacePhysics.ts](src/core/surfacePhysics.ts))**: 6 distinct hexagonal crystal habits fall onto cards, buttons, pills (`[data-wfx-pill]`), inverted SVG triangles (`triangle` pointers such as spinner tickers), wordart lettering, and circular dials/canvases (`[data-wfx-circle]`, `canvas[id*="wheel"]`) using per-element `1D` FFT snow-drift profiles, foreground occlusion carving (`occluders`), angular-velocity centrifugal tangential throwing (`72`-bin polar ring tracking + `pixelDiff` continuity), directional windward rime feathers, and Penman wetness hysteresis. Pointer swipes carve snow, brush droplets, scatter leaves, and snap hanging icicles into bouncing ice shards that feed directly into `FooterBasinEngine`.
- **WebGPU WGSL & WebGL volumetric shaders ([webgpuAtmosphere.ts](src/core/webgpuAtmosphere.ts), [AtmosphereWebGL.tsx](src/react/AtmosphereWebGL.tsx))**: async WebGPU -> WebGL2 -> WebGL1 cascade with 4K-capable `ultra` profile scaling (`dprCap: 3`, `maxParticlesCap: 2800`) while staying off on `potato`/`low` hardware. Includes `drops`, `mist`, `humid`, `frostglass`, `solar` (with sub-zero `u_light_pillar`), and `vortex` (swirling helical funnel, eyewall bands, and heat/ember convection). Skips allocating GPU contexts on conditions that do not use one.
- **60-holiday calendar ([holidayDataset.ts](src/core/holidayDataset.ts), [specialEvents.ts](src/core/specialEvents.ts))**: covers 12 U.S. Federal, 20 Cultural & Seasonal, 18 World Religious & Cultural, and 10 International/National holidays with fixed, floating nth-weekday, quadrennial, Meeus equinox/solstice, Gregorian Easter Computus, Hebrew, Hijri, Hindu/Buddhist, and Chinese lunisolar calculators plus historical origins. Supports stacking overlapping holidays and four display modes (`ephemeral` ambient motifs by default, `pill`, `both`, or `off`).
- **Bespoke 3-size brand icon set and enforced footer attribution ([brandMark.ts](src/core/brandMark.ts), [AttributionFooter.tsx](src/react/AttributionFooter.tsx))**: progressive complexity across `sm` (20px geometric wing emblem), `md` (40px graduated barometric crest), and `lg` (88px compass/FFT instrument crest). `<AttributionFooter />` mounts automatically inside a closed Shadow DOM with integrity checks for AGPL-3.0 Section 7(b) notice preservation (configurable via Falcon Technix commercial license keys).
- **Reusable Go and Rust backend updaters plus deployer CLI ([backends/go/](backends/go/), [backends/rust/](backends/rust/), [weather-fx-deploy.mjs](bin/weather-fx-deploy.mjs))**: full-parity HTTP asset servers and GitHub release pullers with SHA-256 verification, atomic swaps, rollback, HMAC-SHA256 webhook receivers, and interactive deployment scaffolding for Go, Rust, or static sites.
- **Interactive footer precipitation basin ([footerBasinEngine.ts](src/core/footerBasinEngine.ts))**: shallow-water puddle simulation, FFT sastrugi snowpack with SWE-conserving viscoplastic compaction (`stepSnowCompaction`) and subsurface shadows, Stefan glaze ice thickness (`stepStefanIceThicknessMm`) with hailstones and fractures, leaf/petal drifts, interactive DOM control cutouts with side-drift banking and front/corner frost glaze (`[data-wfx-basin-wrapped]`), accelerometer tilt/shake response, and 50 triggerable clearing methods (10 per clearable mode across municipal vehicles, machinery, infrastructure, thermal, and natural events).

## Previews

All screenshots below are generated from the Weather Physics Workbench demo via `npm run screenshots`.

### Bespoke Workbench: Snow (P3) + 2D FFT Curl Visualizer (`?wx=snow&power=3&event=hanukkah,christmas`)

![Weather physics workbench showing non-uniform per-card FFT frost, circular wind compass, live 64x64 FFT streamfunction heatmap, and stacked holiday badges](docs/screenshots/hero-snow-holidays.png)

### Coastal Humidity & Breath-Figure Condensation (`?wx=clear&rh=95&event=none`)

![Coastal humidity preview showing WebGL glass condensation beads and mild 95% RH vapor wisps with zero frost](docs/screenshots/humidity-coastal-condensation.png)

### Freezing Rain + Shatterable Curved Icicles (`?wx=freezing_rain&power=3&event=none`)

![Freezing rain WebGL glass droplets and translucent banded icicles clinging to header, circular compass, buttons, and cards](docs/screenshots/freezing-rain-icicles.png)

### Non-Uniform Thermal Probe Matrix (`-12°F` to `68°F`)

![Thermal sensor matrix with matching 34F Probe 04A and Probe 04B showing distinct seeded FFT crystal patterns](docs/screenshots/sensor-frost-cards.png)

### Footer Basin: Mechanical Plow Clearing (`?wx=snow&power=3`)

![Plow rig driving across FFT snowpack with halogen headlights, rooster-tail spray, and rear salt spreader](docs/screenshots/footer-snowplow.png)

### Footer Basin: Triple Vortex Storm Drains (`?wx=rain&power=3`)

![Shallow-water pool draining down through illuminated sump grates with spinning funnel vortices](docs/screenshots/footer-storm-drains.png)

## Install

Install from GitHub (`prepare` builds `./dist` automatically on install):

```bash
npm install github:sworrl/weather-fx
```

Or link locally during development:

```bash
npm install ../weather-fx
```

Peer dependencies (`react` and `react-dom` >= 18) are optional. Importing `@falcontechnix/weather-fx/core` loads zero React modules.

## React Quickstart

```tsx
import '@falcontechnix/weather-fx/styles.css';
import {
  AtmosphereProvider,
  AtmosphereLayer,
  AtmosphereWebGL,
  FooterBasin,
  WeatherFxBrandMark,
} from '@falcontechnix/weather-fx';

export function App() {
  return (
    <AtmosphereProvider
      location={{
        lat: 47.6062,
        lon: -122.3321,
        name: 'Weather Lab',
        timeZone: 'America/Los_Angeles',
      }}
      defaultWx="auto"
      defaultPower="auto"
    >
      <AtmosphereWebGL />
      <AtmosphereLayer />

      <header data-wfx-header className="wfx-header">
        <WeatherFxBrandMark size="md" showWordmark />
      </header>

      <main>
        <div data-wfx-circle>Compass</div>
        <div data-wfx-pill className="wfx-pill">
          Status badge
        </div>
        <section data-wfx-surface className="wfx-surface">
          Cards with `[data-wfx-surface]` catch snow, rain, icicles, dew beads, and leaves.
        </section>
      </main>

      <footer>
        <FooterBasin
          brand={{
            fleetLabel: 'LAB RIG #01',
            primaryColor: '#1e293b',
            accentColor: '#38bdf8',
          }}
        />
      </footer>
    </AtmosphereProvider>
  );
}
```

Use `spectralSeed` and `randomizeSpectralSeed()` from `useAtmosphere()` to regenerate the 2D FFT wind field and per-element frost patterns live, or pass `onTelemetry` to `<AtmosphereLayer />` for FPS, wind vector, humidity regime, Kohler growth factor, and active collider counts.

### Temperature-Reactive Cards

Attach `getSensorFrostStyle(tempF, isDark, seed, globalSeed)` and `data-wfx-temp-frost` onto thermal tiles:

```tsx
import { getSensorFrostStyle, sensorFrostPower } from '@falcontechnix/weather-fx';

const power = sensorFrostPower(tempF);
const styleVars = getSensorFrostStyle(tempF, true, 'probe-04a', spectralSeed);

<div
  data-wfx-surface
  data-wfx-temp-frost={power > 0 ? power : undefined}
  className="wfx-surface wfx-temp-frost"
  style={styleVars}
>
  {tempF}°F
</div>;
```

Thresholds: `<= 12°F` -> `P4`, `<= 28°F` -> `P3`, `<= 38°F` -> `P2`, `<= 44°F` -> `P1`, above `44°F` -> off.

## Published Physics, Algorithms & Citations

Core equations in [atmosphericPhysics.ts](src/core/atmosphericPhysics.ts), [celestialOptics.ts](src/core/celestialOptics.ts), [spectralNoise.ts](src/core/spectralNoise.ts), [surfacePhysics.ts](src/core/surfacePhysics.ts), and [footerBasinEngine.ts](src/core/footerBasinEngine.ts) implement peer-reviewed physical models and standard engineering formulations:

| Domain | Reference | Model & Implemented Equations |
| :--- | :--- | :--- |
| Psychrometrics & Wet-Bulb | Alduchov & Eskridge (1996, *J. Appl. Meteorol.* 35:601); Stull (2011, *J. Appl. Meteorol. Climatol.* 50:2267) | Magnus-Tetens saturation vapor pressure over liquid/ice, dew point, frost point, VPD, and `computeWetBulbC` rain/sleet/snow transition |
| Clear-Sky LW & Drying | Brunt (1932, *Q. J. R. Meteorol. Soc.* 58:389); Penman (1948); Dalton (1802) | Clear-sky emissivity cooling (`surfaceTempF`), radiation frost detection, aerodynamic + radiative evaporation, and sub-cloud virga shrinkage |
| Air & Hydrometeor Motion | Ideal Gas + Sutherland (1893); Foote & du Toit (1969, *J. Appl. Meteorol.* 8:249); Pruppacher & Beard (1970); Beard & Chuang (1987, *J. Atmos. Sci.* 44:1509); Clift, Grace & Weber (1978, *Bubbles, Drops, and Particles*); Williamson (1996, *Annu. Rev. Fluid Mech.* 28:477) | Barometric moist-air density/viscosity, altitude fall-speed scaling `(rho0 / rho)^0.45`, oblate raindrop deformation `b/a`, exponential aerodynamic relaxation timescale `tau_p = v_t / g`, Strouhal vortex flutter `f = St * v / L`, Magnus lift `c_M * (omega x v)`, and logarithmic ABL wind shear (`u(z)`) |
| Hygroscopic Growth, Bond & Dew | Petters & Kreidenweis (2007, *Atmos. Chem. Phys.* 7:1961); Harkins & Brown (1919, *J. Am. Chem. Soc.* 41:499); Beysens (1995, 2006); Furmidge (1962, *J. Colloid Sci.* 17:309); Mie (1908) | Single-parameter kappa-Kohler aerosol swelling (`gf`), Tate's Law / Bond number (`Bo = rho * g * R^2 / sigma`) pendant droplet detachment (`Bo >= 0.84`), dropwise breath-figure nucleation, stick-slip glass droplet retention, and forward-scattering bloom |
| Fresh Snow & Thermal Conductivity | Hedstrom & Pomeroy (1998, *Hydrol. Process.* 12:1611); Sturm et al. (1997, *J. Glaciol.* 43:26) | Temperature-dependent snowfall density (`65-280 kg/m3`) and two-branch quadratic effective thermal conductivity `k_eff(rho)` (`0.024-1.15 W/(m*K)`) |
| Snow Compaction (SWE-Conserving) | Kojima (1967, *Physics of Snow and Ice* 1:929); Anderson (1976, NOAA NWS-19); Jordan (1991, CRREL SNTHERM.89); Brun et al. (1989, *Ann. Glaciol.* 13:22); Colbeck (1979); Liston et al. (2007, *J. Hydrometeorol.* 8:1007); Vionnet et al. (2012, Crocus) | Viscoplastic overburden creep (`sigma / eta(T, rho)`), destructive low-density metamorphism, capillary LWC lubrication, saltation wind-packing, and mass-conserving depth settlement (`rho * h = SWE`) |
| Snow Energy, Albedo & Sintering | Wiscombe & Warren (1980, *J. Atmos. Sci.* 37:2712); Verseghy (1991); Colbeck (1997, *J. Glaciol.*); Szabo & Schneebeli (2007, *Geophys. Res. Lett.* 34) | Fresh-snow albedo reset and wet/dry exponential decay (`0.88 -> 0.50`), rain-on-snow melt-freeze crust, and Arrhenius ice-grain neck sintering (`exp(-Q/RT)`) |
| Snow Sloughing & Stability | Mellor (1975); Reiweger et al. (2015, *Geophys. Res. Lett.* 42:1427); Bobillier et al. (2020) | Mohr-Coulomb slab stability factor (`sigma_n`, `tau_g`, `tau_wind`), overhang stress concentration, LWC exponential weakening, and sintered/crust cohesion |
| Saltation & Blowing Snow | Li & Pomeroy (1997, *J. Geophys. Res.* 102:21955); Pomeroy & Gray (1990, *Water Resour. Res.* 26:1583); Tabler (1975) | Density/LWC saltation threshold speed `u_t` and cubic excess-wind drift transport mass flux index |
| Crystal Habit & Terminal Speed | Nakaya (1954, *Snow Crystals*, Harvard Univ. Press); Libbrecht (2005, *Rep. Prog. Phys.* 68:855); Heymsfield & Westbrook (2010, *J. Atmos. Sci.* 67:2469) | 6-habit crystal sampler (`dendrite`, `plate`, `column`, `needle`, `bullet`, `rime`) and Best-number (`X`) area-ratio fall speed |
| Drop Spectrum & Lightning | Marshall & Palmer (1948, *J. Meteorol.* 5:165); Atlas et al. (1973, *Rev. Geophys.* 11:1); Romps et al. (2014, *Science* 346:851) | Rain-rate `lambda = 4.1 * R^-0.21` diameter sampling, `v_t(D) = 9.65 - 10.3*e^-0.6D`, and `CAPE * precip` IC/CG lightning flash rate |
| Glaze Accretion, Fracture & Ice Thickness | Makkonen (2000, *Philos. Trans. R. Soc. A* 358:2913); Petrovic (2003, *J. Mater. Sci.* 38:1-6); Ashton (1986); Lepparanta (1983, *J. Glaciol.* 29:122) | Wet-growth freezing fraction, conical cantilever icicle flexural fracture (`sigma_max = rho * a_lat * L^2 / (3 * R)`), basal icicle shedding, and Stefan downward freezing thickness (`dh/dt`) damped by Sturm snow resistance |
| Atmospheric Optics & Indices | Koschmieder (1924); Kasten & Young (1989, *Appl. Opt.* 28:4735); Henyey & Greenstein (1941, *ApJ* 93:70); Angstrom (1929, *Geogr. Ann.* 11:156); Tape (1994, *Atmospheric Halos*); Meeus (1998, *Astronomical Algorithms*); Rothfusz (1990, NWS SR-90-23); Steadman (1979) | Visibility optical transmittance, optical airmass, Henyey-Greenstein Mie phase function, Angstrom + Hansen-Travis spectral optical depth, 22-deg hexagonal ice minimum deviation (`~21.84 deg`), primary/secondary rainbows, sub-zero crystal light pillars (`computeLightPillarStrength`), lunar illumination, geomagnetic mid-latitude aurora (`kpIndex >= 4.5`), NOAA Heat Index, NWS Wind Chill, and outdoor WBGT |
| Extreme Earth Vortices, Saltation, Tephra & Embers | Rankine (1882, *Manual of Applied Mechanics*); Holland (1980, *Mon. Wea. Rev.* 108:1212); Bagnold (1941, *Physics of Blown Sand and Desert Dunes*); Wilson & Huang (1979, *Earth Planet. Sci. Lett.* 44:311); Planck (1901) | Rankine tangential velocity + cyclostrophic core pressure drop (`computeRankineVortex`), Holland B-exponent tropical cyclone wind profile (`computeHollandCycloneWind`), Bagnold threshold shear & saltation flux (`computeBagnoldSaltation`), Wilson-Huang shape-dependent tephra fall speed (`computeTephraFallVelocityMs`), and blackbody ember RGB cooling (`computeBlackbodyEmberRgb`) |
| Spectral Turbulence, Tribology, IMU & Fluid Basin | Cooley & Tukey (1965) Radix-2 FFT; Kolmogorov (1941) `-5/3` / `-8/3` spectra; Perlin (2002); Higgins (1975); Mahony, Hamel & Pflimlin (2008, *IEEE TAC*); Colbeck (1988); Baurle et al. (2006); Bowden & Hughes (1939); Oksanen & Keinonen (1982); Makkonen & Tikanmaki (2014); Kestin et al. (1978, *JPCRD* 7:941); Barre de Saint-Venant (1871); Bagnold (1954) | `fft1d` gust envelopes, hermitian `64x64` streamfunction fields (`CurlWindField`), 3D complementary gyro + jerk-gated accelerometer + native WebView `window.__WFX_NATIVE_SENSORS__` gravity fusion (`fuseImuMotionSample`), weather-coupled static/kinetic Coulomb tribology (`computeMaterialFriction`, `computeCoulombSlipAccelMs2`), Kestin temperature viscosity, CFL-clamped 1D Saint-Venant SWE + bulk snow/leaf momentum advection, pointer snow carving (`applyPointerCarve`), and tilted Bagnold/Mohr-Coulomb granular avalanche |

### Datasets, Ephemeris & External Feeds

| Resource | Source & Usage |
| :--- | :--- |
| Live Meteorology, Air Quality, Space Weather & Alerts | [Open-Meteo](https://open-meteo.com/) Forecast API (WMO codes, temp, RH, dew point, pressure, precip, wind, CAPE, radiation) + Air Quality API (US AQI, PM2.5, PM10, dust, pollen), [NOAA SWPC](https://services.swpc.noaa.gov/json/planetary_k_index_1m.json) 1-minute planetary `Kp` geomagnetic index (`fetchNoaaKpIndex`), and [US NWS Alerts](https://api.weather.gov/) (`fetchNwsAlerts`, WeatherStar severe weather ticker); optional site-hosted proxy supported first |
| Geolocation Consensus | Server/client Geo-IP consensus layer ([geo.ts](src/core/geo.ts)) using RFC 8805 / Cloudflare trace + multi-provider Geo-IP quorum (`ipinfo`, `ipapi`, `geojs`) separating datacenter/VPN hops (`ASNs`) from viewer vs host site location |
| Holiday & Lunisolar Reference | Embedded 60-entry catalog ([holidayDataset.ts](src/core/holidayDataset.ts)) using NOAA/USNO U.S. Federal rules, Meeus (1998) equinox/solstice longitudes, Gregorian Anonymous Computus, Hillel II arithmetic Hebrew calendar rules, tabular Kuweit/Umm al-Qura Hijri offset calculation, and sexagenary lunisolar festival tables |
| Clearing Vehicle & Machinery Catalog | 50-method catalog ([clearingCatalog.ts](src/core/clearingCatalog.ts)) modeled after North American/European municipal specifications (Mack Granite tandem plow, Oshkosh H-Series rotary blower, Sicard runway jet broom, Bucher CityCat 5006, Zamboni 552AC, Unimog railway scraper) and natural atmospheric events |

All math, spectral synthesis, ephemeris, physics, holiday calculators, brand icons, and basin simulation code can be imported from `@falcontechnix/weather-fx/core`:

- `fft1d`, `generateTurbulenceSeries1D`, `generateSpectralField2D`, `CurlWindField`, `hashSeed`
- `computeSolarPosition`, `computeLunarPosition`, `computePhysicalSkyPalette`, `detectMeteorShower`, `computeOpticalPhenomena`, `henyeyGreensteinPhase`, `computeAngstromOpticalDepth`, `computeIceHaloMinDeviationDeg`
- `computeAirProperties`, `computeWetBulbC`, `classifyPrecipPhase`, `computeSurfaceRadiativeCooling`, `computePsychrometrics`, `computeHumidityAtmosphere`, `computeEvaporationRate`, `stepSnowpackEnergy`, `stepSnowCompaction`, `computeSnowThermalConductivity`, `computeWindDriftMassFlux`, `snowNeckSinterFactor`, `stepStefanIceThicknessMm`, `evaluateMohrCoulombSlough`, `freshSnowDensityKgM3`, `selectCrystalHabitWeights`, `heymsfieldWestbrookFallSpeedMs`, `marshallPalmerLambda`, `raindropTerminalVelocityMs`, `raindropAxisRatio`, `computeRaindropAspectRatio`, `computeParticleRelaxationTimeSec`, `computeBondNumber`, `shouldPendantDropDetach`, `computeIcicleFlexuralStressPa`, `shouldIcicleSnap`, `computeLogWindProfileFactor`, `computeStrouhalFlutterHz`, `computeMagnusAcceleration`, `computeMaterialFriction`, `computeCoulombSlipAccelMs2`, `furmidgeCriticalRadiusMm`, `computeThermalIndices`, `computeConvectiveLightningRate`, `logWindProfileFactor`, `makkonenFreezingFraction`, `koschmiederOpticalAlpha`, `computeRankineVortex`, `computeBagnoldSaltation`, `computeHollandCycloneWind`, `computeTephraFallVelocityMs`, `computeBlackbodyEmberRgb`, `computeLightPillarStrength`
- `createWebGpuAtmosphereRenderer`, `WeatherAudioEngine`
- `fuseImuMotionSample`, `computeScreenMotionSample`, `computeOrientationTilt`, `computeOrientationGravity3D`, `resolveMotionPhysics`, `isAppleMobileDevice`, `DeviceMotionController`
- `SurfacePhysicsEngine` (`isInPrecipShadow`, `averageWetness`, `setElementAngularVelocity`), `computeTopClearances`, `isElementVisibleAndUnclipped`, `colliderTopYAt`, `colliderBottomYAt`
- `FooterBasinEngine` (`receiveDeposit`, `applyPointerCarve`, `setControlCutouts`, `getControlCutouts`) and `mapConditionToBasinMode`
- `applyProceduralSurfaceAssets`, `applyElementFrostVariation`, `clearElementFrostVariation`, `getSensorFrostStyle`, `sensorFrostPower`
- `WEATHER_CATALOG`, `deriveLiveWeatherAndPower`, `getTierLabel`
- `HOLIDAY_DATASET`, `EVENT_CATALOG`, `detectSpecialEvents`, `parseSpecialEventParam`, `getHolidaysForYear`, `computeGregorianEaster`, `computeAstronomicalSeasonDates`, `computeInaugurationDate`, `nthWeekdayOfMonth`, `lastWeekdayOfMonth`
- `getBrandIconSvg`, `verifyCommercialLicenseKey`, `WFX_BRAND_FULL`
- `fetchLiveWeather`, `fetchNoaaKpIndex`, `fetchNwsAlerts`
- `getSeason`, `getTimeSlot`, `brandGradient`, `tintGradientForHour`

## Live Fleet Tracker

The attribution pill (`AttributionFooter`) reports active site hosts and open browser sessions to `https://weather-fx-pulse.falcontechnix.com` and displays live counts alongside up-to-date vs outdated status. Loopback/local hosts are ignored so dev builds never skew counts.

![Weather-FX Live Fleet Tracker](https://weather-fx-pulse.falcontechnix.com/graph.svg?theme=dark&hours=24)

Embed on any website or README:

```html
<img src="https://weather-fx-pulse.falcontechnix.com/graph.svg?theme=dark&hours=24" alt="Weather-FX Live Fleet Tracker" />
```

Query JSON counts directly from `https://weather-fx-pulse.falcontechnix.com/api/stats` (`sites: { total, upToDate, outOfDate }`, `sessions: { total, upToDate, outOfDate }`, `versions`, and `history`).

## URL Query Preview Parameters

During testing or QA, append query parameters to preview any state immediately:

- `?wx=snow&power=4` (any of the 20 conditions + `auto` or `off`, power `1` to `4`)
- `?rh=95` (relative humidity override from `20` to `100`, or `auto`)
- `?windDir=285` (meteorological wind direction in degrees `0-359`, or `auto`)
- `?aerosol=wildfire_smoke` (`auto`, `none`, `urban_haze`, `wildfire_smoke`, `blowing_dust`, `pollen`)
- `?optics=rainbow` (`auto`, `none`, `rainbow`, `halo`, `aurora`)
- `?event=hanukkah,christmas&night=5` (any of the 60 holiday IDs comma-separated, `auto`, or `none`; `night` sets Hanukkah candles `1` to `8`)
- `?holidayDisplay=ephemeral` (`ephemeral`, `pill`, `both`, or `off`; defaults to `ephemeral`)
- `?tilt=45` (simulated device gravity tilt angle in degrees `-180` to `+180`, testing real-world down vector parity across desktop and mobile)

## Go & Rust Backends + Interactive Deployer CLI

Deployers can pull and serve hot-loadable runtime bundles from GitHub Releases using either reusable backend or the interactive generator:

```bash
npx @falcontechnix/weather-fx weather-fx-deploy
```

This wizard prompts for target directory, backend runtime (`go`, `rust`, or `static`), update policy (`off`, `notify`, `auto-patch`, `auto-minor`, `auto-major`, `auto-latest`, `pinned`), trigger (`both`, `webhook`, `poll`, `manual`), holiday mode, and reverse-proxy config (`caddy`, `nginx`, or `none`), and outputs a ready `policy.json`, env template, systemd unit, reverse-proxy snippet, and frontend loader (`weatherFxRuntime.ts`).

Direct backend modules live under:

- **Go (`github.com/sworrl/weather-fx/backends/go`)**: stdlib-only package + `cmd/weather-fx-server` daemon. Test with `cd backends/go && go test -v ./...`.
- **Rust (`weather-fx-updater`)**: Axum + Tokio + Reqwest + SHA-256/HMAC sidecar crate in [backends/rust/](backends/rust/). Test with `cd backends/rust && cargo test`.

Both backends expose identical routes (`GET /weather-fx-runtime/manifest.json`, `GET /weather-fx-runtime/<sha>/<asset>`, `POST /webhooks/weather-fx`, optional bearer-gated `/api/weather-fx/*` admin endpoints).

### Update propagation guarantees

Weather-FX ships two independent channels so a published runtime cannot sit unapplied on a live site:

- **Pull (guaranteed):** the Go and Rust backends poll GitHub every `pollIntervalMinutes` (default **10**) and also run a reconciliation check seconds after a service restart. The browser-side `watchRuntimeManifest()` helper re-checks at least every 5 minutes and immediately when a tab becomes visible again or the device comes back online.
- **Push (low latency):** the release workflow in [.github/workflows/ci.yml](.github/workflows/ci.yml) calls [scripts/notify-update.mjs](scripts/notify-update.mjs), which HMAC-signs a GitHub-style `release` event and posts it to every site listed in the `WEATHER_FX_PUSH_TARGETS` repository secret. Each entry is `{ "name": "site", "url": "https://site.example/webhooks/weather-fx", "secret": "<same value as the site's WEATHER_FX_WEBHOOK_SECRET>" }`. With no secret configured the step logs a skip, so polling remains the only requirement.

The static `weather-fx-update --out <dir>` path is pull-only by design; drive it from a systemd timer (the deployer generates one at the same `pollIntervalMinutes` cadence) or from your own scheduler.

The sidecar **binary** also self-updates: [scripts/selfupdate-sidecar.sh](scripts/selfupdate-sidecar.sh) compares `/usr/local/bin/weather-fx-server` against the published `sidecars.sha256`, verifies the download, atomically installs it, and restarts the unit. Install it with a 15-minute systemd timer (`weather-fx-selfupdate.{service,timer}`) so backend fixes propagate the same way runtime fixes do. Release asset downloads go through the CDN (`github.com/.../releases/download`), so fleets that share one egress IP never burn the unauthenticated GitHub API quota with asset traffic.

## Local Development & Verification

```bash
npm install
npm test
npm run lint
npm run build
npm run build:runtime
npm run dev
npm run screenshots
```

`npm test` builds `./dist` and runs unit tests in [tests/weather.test.ts](tests/weather.test.ts). Run `npm run screenshots` to rebuild `demo-dist/` and refresh all PNGs under [docs/screenshots/](docs/screenshots/) whenever visual effects change.

For host-site integration standards (DOM stacking, hidden modal visibility, SVG/wordart/wheel classification, footer basin cutouts, CSP origins, `demo` gating, `FalconReach` pill merging, and auto-update sync), follow [SITE-COMPATIBILITY.md](SITE-COMPATIBILITY.md).

## License

Dual-licensed:

- **Open Source**: GNU Affero General Public License v3.0 (`AGPL-3.0-only`). See [LICENSE](LICENSE). Under AGPL-3.0 Sections 7(b) and 13, network deployments must disclose corresponding source code and preserve the `Weather-FX by Falcon Technix` footer attribution badge.
- **Commercial**: Proprietary/white-label licenses without AGPL source disclosure or public attribution are available through Falcon Technix (`licensing@falcontechnix.com`, <https://falcontechnix.com/#weather-fx>). See [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md).
