# @falcontechnix/weather-fx

Standalone client-side weather physics, FFT spectral turbulence, and WebGL optics engine with zero external runtime dependencies beyond optional React bindings. One stylesheet (`@falcontechnix/weather-fx/styles.css`) handles non-uniform procedural frost borders, thermal sensor overlays, the studio switcher, and the interactive footer basin.

**Interactive Demo:** [demo/](demo/)

What is included:

- **14 weather conditions x 4 power tiers (P1 to P4)**: `clear`, `frost`, `cloudy`, `fog`, `freezing_fog`, `rain`, `freezing_rain`, `sleet`, `snow`, `storm`, `hail`, `wind`, `heat`, and `haze`.
- **1D/2D radix-2 FFT spectral turbulence engine ([spectralNoise.ts](src/core/spectralNoise.ts))**: synthesizes Kolmogorov `1D` gust/drift envelopes (`generateTurbulenceSeries1D`), anisotropic `64x64` Hermitian `2D` moisture/nucleation fields (`generateSpectralField2D`), and a divergence-free `CurlWindField` driving wind eddies across snowflakes, rain angles, leaves, and droplets.
- **Non-uniform per-element frost ([frostGenerator.ts](src/core/frostGenerator.ts))**: builds a 6-variant FFT texture pool per power level and calls `applyElementFrostVariation` on each collider so adjacent cards receive independent corner variants, windward reach scaling, shifted top-edge phases, and varying frost opacity instead of cloned stamps.
- **Dual-canvas scroll-locked DOM surface physics ([surfacePhysics.ts](src/core/surfacePhysics.ts))**: 6 distinct hexagonal crystal habits fall onto cards, buttons, pills (`[data-wfx-pill]`), and circular dials (`[data-wfx-circle]`) using per-element `1D` FFT snow-drift profiles. Fast pointer swipes carve snow, brush droplets, scatter leaves, and snap hanging icicles into bouncing ice shards.
- **WebGL refraction and glass shaders ([AtmosphereWebGL.tsx](src/react/AtmosphereWebGL.tsx))**: `drops` (refraction raindrops with cursor wiper clearing), `mist` (domain-warped fBm valley fog/haze), `frostglass` (`P3`/`P4` viewport-edge crystal frost melted by cursor proximity), and `solar` shaders. Skips allocating WebGL contexts on conditions that do not use one.
- **Temperature-reactive element overlays**: `sensorFrostPower(tempF)` and `getSensorFrostStyle(tempF, isDark, seed, globalSeed)` render cold-zone frost (`-4°F` to `44°F`) with unique crystal placement per `seed` even at matching temperatures.
- **Stacked seasonal/holiday events**: overlapping events combine palettes and header gradient underlines using 2025 to 2035 lunar/Hebrew lookup tables and DST-aware timezone checks. Supports four display modes (`ephemeral` ambient omnipresent motifs by default, classic corner `pill`, `both`, or `off`).
- **Auto-update policy engine and runtime bundle (`@falcontechnix/weather-fx/updater`)**: pure policy evaluator covering `off`, `notify`, `auto-patch`, `auto-minor`, `auto-major`, `auto-latest`, `pinned`, `manual`/`poll`/`webhook`/`both` triggers, maintenance windows, and SHA-256 verified hot-loadable ESM/CSS runtime bundles.
- **Interactive footer precipitation basin ([footerBasinEngine.ts](src/core/footerBasinEngine.ts))**: shallow-water puddle simulation, FFT sastrugi snowpack with subsurface shadows, glaze ice fractures with hailstones, leaf/petal drifts, and 4 triggerable clearing rigs (snowplow with pitch suspension, triple vortex storm drains, infrared de-icer, and turbine sweeper).

## Previews

All screenshots below are generated from the bespoke Weather Physics Workbench demo via `npm run screenshots`.

### Bespoke Workbench: Snow (P3) + 2D FFT Curl Visualizer (`?wx=snow&power=3&event=hanukkah,christmas`)

![Obsidian weather physics workbench showing non-uniform per-card FFT frost, circular wind compass, live 64x64 FFT streamfunction heatmap, and stacked holiday badges](docs/screenshots/hero-snow-holidays.png)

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
        My App
      </header>

      <main>
        <div data-wfx-circle>Compass</div>
        <div data-wfx-pill className="wfx-pill">
          Status badge
        </div>
        <section data-wfx-surface className="wfx-surface">
          Cards with `[data-wfx-surface]` catch snow, rain, icicles, and leaves.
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

Use `spectralSeed` and `randomizeSpectralSeed()` from `useAtmosphere()` to regenerate the 2D FFT wind field and per-element frost patterns live, or pass `onTelemetry` to `<AtmosphereLayer />` for FPS, wind vector, gust multiplier, and active collider counts.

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
| Psychrometrics | Alduchov & Eskridge (1996) | Frost point, saturation over water/ice, ice supersaturation |
| Snow Density | Hedstrom & Pomeroy (1998) | Temperature-dependent snowfall bulk density (`65-280 kg/m3`) |
| Snow Sloughing | Mellor (1975); Reiweger et al. (2015); Bobillier et al. (2020) | Mohr-Coulomb shear stability, LWC weakening, wet slush & slab fracture |
| Spindrift Scour | Li & Pomeroy (1997) | Density/LWC wind saltation threshold |
| Crystal Habit & Speed | Nakaya (1954); Libbrecht (2005); Heymsfield & Westbrook (2010) | Temperature-regime crystal sampling & Best-number terminal fall speed |
| Drop Spectrum & Fall | Marshall & Palmer (1948); Atlas et al. (1973); Beard (1976) | Rain-rate `D0` sampling & terminal velocity `v_t(D)` |
| Glaze & Optics | Makkonen (2000); Koschmieder (1924) | Freezing fraction, basal icicle detachment, optical whiteout extinction |

All math, spectral synthesis, physics, and basin simulation code can be imported from `@falcontechnix/weather-fx/core`:

- `fft1d`, `generateTurbulenceSeries1D`, `generateSpectralField2D`, `CurlWindField`, `hashSeed`
- `computePsychrometrics`, `evaluateMohrCoulombSlough`, `freshSnowDensityKgM3`, `selectCrystalHabitWeights`, `heymsfieldWestbrookFallSpeedMs`, `marshallPalmerLambda`, `raindropTerminalVelocityMs`, `makkonenFreezingFraction`, `koschmiederOpticalAlpha`
- `SurfacePhysicsEngine` and `colliderTopYAt` / `colliderBottomYAt`
- `FooterBasinEngine` and `mapConditionToBasinMode`
- `applyProceduralSurfaceAssets`, `applyElementFrostVariation`, `clearElementFrostVariation`, `getSensorFrostStyle`, `sensorFrostPower`
- `WEATHER_CATALOG`, `deriveLiveWeatherAndPower`, `getTierLabel`
- `EVENT_CATALOG`, `detectSpecialEvents`, `parseSpecialEventParam`
- `fetchLiveWeather` (polls an optional `proxyUrl` first, then Open-Meteo directly)
- `getSeason`, `getTimeSlot`, `brandGradient`, `tintGradientForHour`

## DOM Surface Attributes & Colliders

Add any of these attributes or classes to opt elements into surface accumulation and CSS frost overlays:

- `data-wfx-header` / `.wfx-header`: header shelf for glaze icicles and stacked holiday underline gradient.
- `data-wfx-circle` / `.wfx-circle`: circular emblem/dial with curved radial top and bottom rim attachment.
- `data-wfx-pill` / `.wfx-pill`: pill badge with tapered corner bounds and non-tiled snow cornice.
- `data-wfx-surface` / `.wfx-surface`: panel or card collecting asymmetric FFT drifts, bottom drips, leaves, and per-element corner frost.
- `data-wfx-ignore`: skips automatic button discovery on interactive UI controls.
- `data-wfx-ring-outset="<px>"`: offsets circular collision rim outward to match thick borders (defaults to `4` on circles).

You can also pass custom selectors or a custom `classify(el)` callback into `<AtmosphereLayer colliderOptions={...} />`.

## URL Query Preview Parameters

During testing or QA, append query parameters to preview any weather state immediately:

- `?wx=snow&power=4` (any of the 14 conditions + `auto` or `off`, power `1` to `4`)
- `?event=hanukkah,christmas&night=5` (comma-separated stacked holidays, `auto`, or `none`; `night` sets Hanukkah candles `1` to `8`)
- `?holidayDisplay=ephemeral` (`ephemeral`, `pill`, `both`, or `off`; defaults to `ephemeral`)

## Auto-Update Policy & Hot-Load Runtime

`@falcontechnix/weather-fx/updater` exports policy evaluation helpers (`DEFAULT_UPDATE_POLICY`, `evaluateUpdateDecision`, `normalizeUpdatePolicy`, `isWithinMaintenanceWindow`, `fetchRuntimeManifest`, `loadRuntimeBundle`) and ships a CLI helper `weather-fx-update`.

Supported update permutations:

- **Modes**: `off`, `notify`, `auto-patch`, `auto-minor`, `auto-major`, `auto-latest`, `pinned` (by commit SHA or git tag)
- **Triggers**: `manual`, `poll` (1 to 10,080 minute intervals), `webhook`, `both`
- **Channels & Safety**: `main`, `stable`, `beta`, `custom`, prerelease toggle, SHA-256 verification against `manifest.json`, automatic rollback on failure, and UTC maintenance windows

Run `npm run build:runtime` to output `dist/runtime/manifest.json`, `weather-fx-runtime.js`, `weather-fx-runtime.css`, and `weather-fx-runtime.tar.gz` (published automatically to the `latest-runtime` GitHub Release on pushes to `main`). Host React 18/19 applications attach `{ React, ReactDOM, jsxRuntime }` onto `globalThis.__WFX_HOST_REACT__` and call `loadRuntimeBundle(manifest)` to hot-swap without duplicate React runtimes.

## Local Development & Verification

```bash
npm install
npm test
npm run lint
npm run build
npm run dev
npm run screenshots
```

`npm test` builds `./dist` and runs unit tests in [tests/weather.test.ts](tests/weather.test.ts). `npm run dev` starts the Physics Workbench showcase in [demo/](demo/). Run `npm run screenshots` to rebuild `demo-dist/` and refresh all 5 PNGs under [docs/screenshots/](docs/screenshots/) whenever a visual effect changes.

## License

MIT.
