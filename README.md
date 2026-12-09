# Weather-FX by Falcon Technix (`@falcontechnix/weather-fx`)

Standalone client-side weather physics, coastal humidity condensation, inverse FFT spectral turbulence, and WebGL optics engine with optional React bindings, reusable Go and Rust runtime updaters, and an interactive deployment CLI. One stylesheet (`@falcontechnix/weather-fx/styles.css`) handles procedural frost borders, glass humidity sheen, thermal sensor overlays, the studio switcher, and the interactive footer basin.

**Interactive Demo:** [demo/](demo/) | **Product Home:** <https://falcontechnix.com/#weather-fx>

What is included:

- **14 weather conditions x 4 power tiers (P1 to P4) + compound hazards**: `clear`, `frost`, `cloudy`, `fog`, `freezing_fog`, `rain`, `freezing_rain`, `sleet`, `snow`, `storm`, `hail`, `wind`, `heat`, and `haze`, plus live `aerosolRegime` (`urban_haze`, `wildfire_smoke`, `blowing_dust`, `pollen`) and `secondaryHazards` (`blowing_snow`, `high_wind`, `fog_bank`, `radiation_frost`, `sunbreaks`, `glaze_risk`, `lightning_risk`).
- **Astronomical ephemeris & sky optics ([celestialOptics.ts](src/core/celestialOptics.ts), [AtmosphereWebGL.tsx](src/react/AtmosphereWebGL.tsx))**: computes Meeus/NOAA solar elevation/azimuth and twilight phases, synodic moon phase and disk illumination, Kasten-Young airmass + Rayleigh/Mie/ozone sky palettes, 42-deg/51-deg rainbow arcs, 22-deg ice halos with sundogs, geomagnetic aurora curtains, and meteor shower windows (Quadrantids, Lyrids, Eta Aquariids, Perseids, Orionids, Leonids, Geminids).
- **Thermodynamics, air properties & energy balance ([atmosphericPhysics.ts](src/core/atmosphericPhysics.ts))**: computes moist-air density and Sutherland dynamic viscosity from barometric pressure, Stull wet-bulb phase transitions, Brunt clear-sky longwave radiative cooling (`surfaceTempF` and radiation frost), Penman/Dalton surface drying and virga evaporation, sub-freezing snowpack persistence/crust refreezing (`stepSnowpackEnergy`), NOAA Heat Index / NWS Wind Chill / WBGT / convective shimmer (`C_n^2`), and Romps `CAPE * precip` intracloud vs cloud-to-ground lightning partitioning.
- **Coastal humidity and dropwise glass condensation ([atmosphericPhysics.ts](src/core/atmosphericPhysics.ts), [AtmosphereWebGL.tsx](src/react/AtmosphereWebGL.tsx))**: computes Petters-Kreidenweis kappa-Kohler marine aerosol swelling (`gf`), Beysens breath-figure dropwise nucleation from dewpoint depression (`T - Td`), Furmidge stick-slip glass droplet surges, and Mie forward-scattering bloom. High coastal humidity (such as `95% RH` at `57F`) renders coastal vapor wisps, coalescing card-edge dew beads, and wipeable WebGL lens condensation with zero fake frost.
- **1D/2D radix-2 FFT spectral turbulence engine ([spectralNoise.ts](src/core/spectralNoise.ts))**: synthesizes Kolmogorov `1D` gust/drift envelopes (`generateTurbulenceSeries1D`), anisotropic `64x64` Hermitian `2D` moisture/nucleation fields (`generateSpectralField2D`), and a divergence-free `CurlWindField` with logarithmic boundary-layer shear driving wind eddies across snowflakes, rain sheets, leaves, and droplets.
- **Non-uniform per-element frost ([frostGenerator.ts](src/core/frostGenerator.ts))**: builds a 6-variant FFT texture pool per power level and calls `applyElementFrostVariation` on each collider so adjacent cards receive independent corner variants, windward reach scaling from real `windDirectionDeg`, shifted top-edge phases, and varying frost opacity instead of cloned stamps.
- **Dual-canvas scroll-locked DOM surface physics ([surfacePhysics.ts](src/core/surfacePhysics.ts))**: 6 distinct hexagonal crystal habits fall onto cards, buttons, pills (`[data-wfx-pill]`), and circular dials (`[data-wfx-circle]`) using per-element `1D` FFT snow-drift profiles, DOM leeward precipitation shadows, directional windward rime feathers, and Penman wetness hysteresis. Pointer swipes carve snow, brush droplets, scatter leaves, and snap hanging icicles into bouncing ice shards that feed directly into `FooterBasinEngine`.
- **WebGL refraction and condensation shaders ([AtmosphereWebGL.tsx](src/react/AtmosphereWebGL.tsx))**: `drops` (refraction raindrops with cursor wiper clearing), `mist` (domain-warped fBm valley fog/haze with humid lens beads), `humid` (Beysens perimeter condensation film with cursor wiping), `frostglass` (`P3`/`P4` viewport-edge crystal frost melted by cursor proximity), and `solar` shaders. Skips allocating WebGL contexts on conditions that do not use one.
- **60-holiday calendar ([holidayDataset.ts](src/core/holidayDataset.ts), [specialEvents.ts](src/core/specialEvents.ts))**: covers 12 U.S. Federal, 20 Cultural & Seasonal, 18 World Religious & Cultural, and 10 International/National holidays with fixed, floating nth-weekday, quadrennial, Meeus equinox/solstice, Gregorian Easter Computus, Hebrew, Hijri, Hindu/Buddhist, and Chinese lunisolar calculators plus historical origins. Supports stacking overlapping holidays and four display modes (`ephemeral` ambient motifs by default, `pill`, `both`, or `off`).
- **Bespoke 3-size brand icon set and enforced footer attribution ([brandMark.ts](src/core/brandMark.ts), [AttributionFooter.tsx](src/react/AttributionFooter.tsx))**: progressive complexity across `sm` (20px geometric wing emblem), `md` (40px graduated barometric crest), and `lg` (88px compass/FFT instrument crest). `<AttributionFooter />` mounts automatically inside a closed Shadow DOM with integrity checks for AGPL-3.0 Section 7(b) notice preservation (configurable via Falcon Technix commercial license keys).
- **Reusable Go and Rust backend updaters plus deployer CLI ([backends/go/](backends/go/), [backends/rust/](backends/rust/), [weather-fx-deploy.mjs](bin/weather-fx-deploy.mjs))**: full-parity HTTP asset servers and GitHub release pullers with SHA-256 verification, atomic swaps, rollback, HMAC-SHA256 webhook receivers, and interactive deployment scaffolding for Go, Rust, or static sites.
- **Interactive footer precipitation basin ([footerBasinEngine.ts](src/core/footerBasinEngine.ts))**: shallow-water puddle simulation, FFT sastrugi snowpack with subsurface shadows, glaze ice fractures with hailstones, leaf/petal drifts, and 4 triggerable clearing rigs (snowplow with pitch suspension, triple vortex storm drains, infrared de-icer, and turbine sweeper).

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

## Published Physics & Core Imports

Core equations in [atmosphericPhysics.ts](src/core/atmosphericPhysics.ts) and [surfacePhysics.ts](src/core/surfacePhysics.ts) follow peer-reviewed models:

| Domain | Reference | Mechanism Modeled |
| :--- | :--- | :--- |
| Psychrometrics | Alduchov & Eskridge (1996); Stull (2011) | Dew point, frost point, wet-bulb temperature, VPD, saturation over water/ice |
| Radiative Cooling & Drying | Brunt (1932); Penman / Dalton | Clear-sky longwave cooling (`surfaceTempF`), radiation frost risk, surface drying, virga shrinkage |
| Air & Fluid Mechanics | Ideal Gas + Sutherland; Foote & du Toit (1969); Beard & Chuang (1987) | Variable air density/viscosity, density-scaled fall speeds, drop oblateness, log boundary layer shear |
| Hygroscopic Growth & Dew | Petters & Kreidenweis (2007); Beysens (1995, 2006); Furmidge (1962) | Kappa-Kohler aerosol growth, dropwise breath-figure nucleation, stick-slip droplet surge, Mie bloom |
| Snow Density & Energy | Hedstrom & Pomeroy (1998); Anderson (1976) | Temperature-dependent snowfall density (`65-280 kg/m3`), sub-freezing persistence, melt-freeze crust |
| Snow Sloughing | Mellor (1975); Reiweger et al. (2015); Bobillier et al. (2020) | Mohr-Coulomb shear stability, LWC weakening, ice crust reinforcement, wet slush & slab fracture |
| Spindrift Scour | Li & Pomeroy (1997) | Density/LWC wind saltation threshold |
| Crystal Habit & Speed | Nakaya (1954); Libbrecht (2005); Heymsfield & Westbrook (2010) | Temperature-regime crystal sampling & pressure-aware Best-number terminal fall speed |
| Drop Spectrum & Lightning | Marshall & Palmer (1948); Atlas et al. (1973); Romps et al. (2014) | Rain-rate `D0` sampling, `v_t(D)`, `CAPE * precip` intracloud vs cloud-to-ground flash rates |
| Glaze & Optics | Makkonen (2000); Koschmieder (1924); Kasten & Young (1989) | Freezing fraction, basal icicle detachment, Rayleigh/Mie/ozone sky palette, rainbows, 22-deg halos, aurora |

All math, spectral synthesis, ephemeris, physics, holiday calculators, brand icons, and basin simulation code can be imported from `@falcontechnix/weather-fx/core`:

- `fft1d`, `generateTurbulenceSeries1D`, `generateSpectralField2D`, `CurlWindField`, `hashSeed`
- `computeSolarPosition`, `computeLunarPosition`, `computePhysicalSkyPalette`, `detectMeteorShower`, `computeOpticalPhenomena`
- `computeAirProperties`, `computeWetBulbC`, `classifyPrecipPhase`, `computeSurfaceRadiativeCooling`, `computePsychrometrics`, `computeHumidityAtmosphere`, `computeEvaporationRate`, `stepSnowpackEnergy`, `evaluateMohrCoulombSlough`, `freshSnowDensityKgM3`, `selectCrystalHabitWeights`, `heymsfieldWestbrookFallSpeedMs`, `marshallPalmerLambda`, `raindropTerminalVelocityMs`, `raindropAxisRatio`, `furmidgeCriticalRadiusMm`, `computeThermalIndices`, `computeConvectiveLightningRate`, `logWindProfileFactor`, `makkonenFreezingFraction`, `koschmiederOpticalAlpha`
- `SurfacePhysicsEngine` (`isInPrecipShadow`, `averageWetness`) and `colliderTopYAt` / `colliderBottomYAt`
- `FooterBasinEngine` (`receiveDeposit`) and `mapConditionToBasinMode`
- `applyProceduralSurfaceAssets`, `applyElementFrostVariation`, `clearElementFrostVariation`, `getSensorFrostStyle`, `sensorFrostPower`
- `WEATHER_CATALOG`, `deriveLiveWeatherAndPower`, `getTierLabel`
- `HOLIDAY_DATASET`, `EVENT_CATALOG`, `detectSpecialEvents`, `parseSpecialEventParam`, `getHolidaysForYear`, `computeGregorianEaster`, `computeAstronomicalSeasonDates`, `computeInaugurationDate`, `nthWeekdayOfMonth`, `lastWeekdayOfMonth`
- `getBrandIconSvg`, `verifyCommercialLicenseKey`, `WFX_BRAND_FULL`
- `fetchLiveWeather` (polls an optional `proxyUrl` first, then Open-Meteo Forecast + fail-soft Air Quality APIs)
- `getSeason`, `getTimeSlot`, `brandGradient`, `tintGradientForHour`

## URL Query Preview Parameters

During testing or QA, append query parameters to preview any state immediately:

- `?wx=snow&power=4` (any of the 14 conditions + `auto` or `off`, power `1` to `4`)
- `?rh=95` (relative humidity override from `20` to `100`, or `auto`)
- `?windDir=285` (meteorological wind direction in degrees `0-359`, or `auto`)
- `?aerosol=wildfire_smoke` (`auto`, `none`, `urban_haze`, `wildfire_smoke`, `blowing_dust`, `pollen`)
- `?optics=rainbow` (`auto`, `none`, `rainbow`, `halo`, `aurora`)
- `?event=hanukkah,christmas&night=5` (any of the 60 holiday IDs comma-separated, `auto`, or `none`; `night` sets Hanukkah candles `1` to `8`)
- `?holidayDisplay=ephemeral` (`ephemeral`, `pill`, `both`, or `off`; defaults to `ephemeral`)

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

## License

Dual-licensed:

- **Open Source**: GNU Affero General Public License v3.0 (`AGPL-3.0-only`). See [LICENSE](LICENSE). Under AGPL-3.0 Sections 7(b) and 13, network deployments must disclose corresponding source code and preserve the `Weather-FX by Falcon Technix` footer attribution badge.
- **Commercial**: Proprietary/white-label licenses without AGPL source disclosure or public attribution are available through Falcon Technix (`licensing@falcontechnix.com`, <https://falcontechnix.com/#weather-fx>). See [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md).
