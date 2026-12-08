# @falcontechnix/weather-fx

Client-side weather and surface physics engine extracted from our production site work so other sites and apps can reuse it directly. Zero Tailwind dependency; one optional stylesheet (`@falcontechnix/weather-fx/styles.css`) handles procedural frost borders, sensor cards, the studio switcher, and the footer basin.

**Live Demo:** https://sworrl.github.io/weather-fx/

What is included:

- **14 weather conditions x 4 power tiers (P1 to P4)**: `clear`, `frost`, `cloudy`, `fog`, `freezing_fog`, `rain`, `freezing_rain`, `sleet`, `snow`, `storm`, `hail`, `wind`, `heat`, and `haze`.
- **Dual-canvas scroll-locked surface physics**: falling snow piles along rectangular cards, circular badges (`[data-wfx-circle]`), pill buttons (`[data-wfx-pill]`), and top bars without drifting out of place when scrolling. Includes freezing-rain icicles along curved undersides, melt drips, cascading splashes, and mouse hover/click snow clearing.
- **WebGL refraction and atmospheric shaders**: raindrops with cursor wiper clearing on glass, domain-warped fBm valley fog/haze, and solar/heat shimmer. Skips allocating WebGL contexts on conditions that do not use one.
- **Procedural 2x DPI frost and glaze textures**: deterministic hexagonal crystal corners, snow cornices, and icicles bound to `--wfx-*` CSS custom properties.
- **Temperature-reactive element frost**: `sensorFrostPower(tempF)` and `getSensorFrostStyle(tempF, isDark)` add cold-room/sensor overlays independent of outdoor weather (`-4°F` to `44°F`).
- **Stacked seasonal/holiday events**: overlaps combine palettes and header accents cleanly (for example Hanukkah + Christmas in overlapping years), using 2025 to 2035 lunar/Hebrew lookup tables and US DST-aware timezone checks.
- **Interactive footer precipitation basin**: shallow-water puddle simulation, windblown snowpack, glaze ice fractures with hailstones, leaf/petal drifts, and 4 triggerable clearing animations (snowplow with salt spreader, triple vortex storm drains, infrared de-icer drum, turbine sweeper).

## Previews

All screenshots below are generated directly from the demo app using `npm run screenshots`.

### Heavy Snow + Stacked Holidays (`?wx=snow&power=3&event=hanukkah,christmas`)

![Heavy snow accumulation across circular emblem, pills, buttons, cards, and stacked Hanukkah and Christmas controls](docs/screenshots/hero-snow-holidays.png)

### Freezing Rain + Curved Glaze Icicles (`?wx=freezing_rain&power=3&event=none`)

![Freezing rain WebGL window drops with procedural underside icicles and melt droplets along rounded UI elements](docs/screenshots/freezing-rain-icicles.png)

### Temperature-Reactive Sensor Overlays (`-4°F` to `68°F`)

![Five cold-storage sensor cards showing automatic P4 Deep Freeze down to un-frosted ambient overlays](docs/screenshots/sensor-frost-cards.png)

### Footer Basin: Mechanical Snowplow Clearing (`?wx=snow&power=3`)

![Animated plow truck clearing accumulated footer snowpack with salt spreader and rooster-tail snow spray](docs/screenshots/footer-snowplow.png)

### Footer Basin: Triple Vortex Storm Drains (`?wx=rain&power=3`)

![Shallow-water rain basin draining down through three lit storm grates with spinning funnel vortices](docs/screenshots/footer-storm-drains.png)

## Install

Install straight from GitHub:

```bash
npm install github:sworrl/weather-fx
```

Or link locally during development:

```bash
npm install ../weather-fx
```

Peer dependencies (`react` and `react-dom` >= 18) are optional. If you import `@falcontechnix/weather-fx/core` in a vanilla JS/TS app or another framework, React is not loaded.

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
        lat: 40.4406,
        lon: -79.9959,
        name: 'Pittsburgh, PA',
        timeZone: 'America/New_York',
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
        <div data-wfx-circle>Crest</div>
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
            fleetLabel: 'MY PLOW #01',
            primaryColor: '#1e4a37',
            accentColor: '#d4a746',
          }}
        />
      </footer>
    </AtmosphereProvider>
  );
}
```

You can pass `defaultWx` (any condition, `'auto'`, or `'off'`) and `defaultPower` (`1 | 2 | 3 | 4 | 'auto'`) to `<AtmosphereProvider>` to control the initial fallback state when no query parameter or session override is present.

### Temperature-Reactive Cards

Attach `getSensorFrostStyle(tempF, isDark)` and `data-wfx-temp-frost` onto freezer tiles, cold-storage cards, or thermostat badges:

```tsx
import { getSensorFrostStyle, sensorFrostPower } from '@falcontechnix/weather-fx';

const power = sensorFrostPower(tempF);
const styleVars = getSensorFrostStyle(tempF, true);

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

## Core (Framework-Free) Imports

All physics, weather mapping, procedural texture generation, and basin simulation code can be imported from `@falcontechnix/weather-fx/core` with zero React dependency:

- `SurfacePhysicsEngine` and `colliderTopYAt` / `colliderBottomYAt`
- `FooterBasinEngine` and `mapConditionToBasinMode`
- `applyProceduralSurfaceAssets`, `getSensorFrostStyle`, `sensorFrostPower`
- `WEATHER_CATALOG`, `deriveLiveWeatherAndPower`, `getTierLabel`
- `EVENT_CATALOG`, `detectSpecialEvents`, `parseSpecialEventParam`
- `fetchLiveWeather` (polls an optional `proxyUrl` first, then Open-Meteo directly)
- `getSeason`, `getTimeSlot`, `brandGradient`, `tintGradientForHour`

## DOM Surface Attributes & Colliders

Add any of these attributes or classes to opt elements into surface accumulation and CSS frost overlays:

- `data-wfx-header` / `.wfx-header`: header shelf for glaze icicles and stacked holiday underline gradient.
- `data-wfx-circle` / `.wfx-circle`: circular logo/emblem with curved radial top & bottom rim attachment.
- `data-wfx-pill` / `.wfx-pill`: pill badge with tapered corner bounds and non-tiled snow cornice.
- `data-wfx-surface` / `.wfx-surface`: panel or card collecting flat/rounded top drifts, bottom drips, and leaves.
- `data-wfx-ignore`: skips automatic button discovery on UI controls you want kept clear.
- `data-wfx-ring-outset="<px>"`: offsets collision rim outward to match thick circular borders (defaults to `4` on circles).

You can also pass custom selectors or a custom `classify(el)` callback into `<AtmosphereLayer colliderOptions={...} />`.

## URL Query Preview Parameters

During testing or QA, append query parameters to preview any weather state without waiting for live forecasts:

- `?wx=snow&power=4` (any of the 14 conditions + `auto` or `off`, power `1` to `4`)
- `?event=hanukkah,christmas&night=5` (comma-separated stacked holidays, `auto`, or `none`; `night` sets Hanukkah candles `1` to `8`)

## Local Development & Verification

```bash
npm install
npm test
npm run lint
npm run build
npm run dev
npm run screenshots
```

`npm test` builds `./dist` and runs unit tests in [tests/weather.test.ts](tests/weather.test.ts). `npm run dev` starts the interactive showcase app in [demo/](demo/). Run `npm run screenshots` to rebuild `demo-dist/` and refresh all 5 PNGs under [docs/screenshots/](docs/screenshots/) whenever a visual effect changes.

## License

MIT.
