# Repository Guidelines (`@falcontechnix/weather-fx`)

## Keep README Screenshots Current

Whenever you modify any visual weather effect, procedural texture, shader, surface accumulation rule, sensor frost style, or footer basin clearing rig (`src/core/frostGenerator.ts`, `src/core/surfacePhysics.ts`, `src/core/footerBasinEngine.ts`, `src/react/AtmosphereLayer.tsx`, `src/react/AtmosphereWebGL.tsx`, `src/react/FooterBasin.tsx`, `src/styles.css`, or `demo/`):

1. Re-run `npm run screenshots` so all 5 PNGs in `docs/screenshots/` are regenerated from the live built demo (`demo-dist/`).
2. Visually open and inspect the updated PNGs in `docs/screenshots/` to confirm the changed effect renders cleanly with zero clipping or contrast issues.
3. Commit the updated `docs/screenshots/*.png` files (and update `README.md` captions if needed) alongside your code changes.

## Per-Sensor & Cold-Room Microclimate Frost Integration

Weather-FX renders cold-room and probe microclimates independently of outdoor weather (`<= 44F` triggers levels 1 to 4 via `sensorFrostPower`, `sensorFreezeBadgeLabel`, and `getSensorFrostStyle`). When wiring or updating sensor views in host apps:

1. Apply the full sensor contract on every rendered sensor surface: pass inline `getSensorFrostStyle(tempF, isDark, seed)`, set `data-wfx-temp-frost={fp > 0 ? String(fp) : undefined}` (plus any host alias like `data-sensor-frost`), and include the `wfx-temp-frost` class so corner/edge crystals render regardless of outdoor weather.
2. Multi-view dashboards need hooks on every view, not one tab: a page that defaults to a map + selected-probe inspector + compact picker grid (`WarehouseTempMap`) and hides full cards behind a secondary tab (`TempSensorPanel`) will look completely unfrosted on load if only the card grid and modal are wired. Every sensor tile, inspector card, and detail modal needs the hooks.
3. Keep stacking and sizing clean on compact tiles: `.wfx-temp-frost` uses `position: relative; overflow: hidden;` and paints frost on `::before` at `z-index: 4`. Wrap sensor readings and labels inside a `relative z-10` container so numerals stay readable above the crystals, and keep `background-size` bounded with `min(...)` percentages so compact ~90px chips do not clip or wash out.
4. Classify `<button>` sensor tiles as `'rect'` colliders: `SurfacePhysicsManager` (`defaultClassifyElement`) checks `[data-wfx-temp-frost]`, `.wfx-temp-frost`, `[data-wfx-surface]`, and `.wfx-surface` before the generic `BUTTON -> 'pill'` fallback so interactive sensor chips get full rectangular snow and glaze ledges rather than pill tapers. Host `colliderOptions.selector` should also include `[data-wfx-temp-frost]` if overriding the default selector.

## Consumer Site Compatibility Ruleset

All host site integrations and agent PRs touching DOM discovery, `WeatherPill`, `FooterBasin`, CSS stacking, hardware scaling, CSP headers, or auto-update wiring must follow [SITE-COMPATIBILITY.md](SITE-COMPATIBILITY.md). That file ships inside the npm package (`package.json` `files`) as the shared ruleset for both human developers and site coding agents.

## Android WebView Host Integration

Reference implementation: [`integrations/android-webview-host/README.md`](integrations/android-webview-host/README.md). Live consumer: [sworrl/ShartTv](https://github.com/sworrl/ShartTv) commit `1908d4a` (`weatherfx-host/`, `WeatherFxOverlay`, `WeatherFxSkyView`, `WeatherFxUpdater`).

When changing anything the browser-facing host depends on, keep these contracts stable:

1. **Host React shim.** The standalone runtime resolves React from `globalThis.__WFX_HOST_REACT__ = { React, ReactDOM, jsxRuntime }`; the host must set it before `import(runtimeUrl)`. Do not introduce a second React copy into the runtime bundle.
2. **Collider attributes.** `AtmosphereLayer` discovers `[data-wfx-surface]` and classifies elements via `defaultClassifyElement`. Do not rename the attribute or remove the rect-based collider path; native hosts mirror their card views at ~8 Hz in viewport CSS px.
3. **Two canvases.** `.wfx-air-canvas` carries holiday motifs + airborne particles; `.wfx-surface-canvas` carries ledge accumulation/frost. Android hosts clip only the air canvas against native card rects so holiday art hides behind cards while ledge snow remains visible. Preserve the class names and the separate canvases.
4. **Attribution.** The full-width AGPL pill is mounted by a registry that re-adds it with an internal observer; removing it from the DOM causes an add/remove loop. ShartTV (the copyright owner) blocks the host at `appendChild` time and shows a compact bottom-right credit. Third-party hosts must keep the AGPL pill or use a commercial license key — never copy the blocker into a host that is not the licensor.
5. **Runtime release assets.** Android updaters read `manifest.json`, `weather-fx-runtime.js`, `weather-fx-runtime.css`, and `weather-fx-holidays.tar.gz` from `releases/latest/download/`. The holiday archive starts at `holidays/<event>/<nn>.webp`; extract it into the version directory, never a nested `holidays/` dir, and do not delete the staging directory while reading the archive.
6. **Sky mode.** `mode=sky` renders `AtmosphereWebGL` alone. It renders black on the Sony BRAVIA VH21 WebView (Chrome 81), so the integration defaults to the native sky and treats this as an experiment; keep page-level error/WebGL fallback behavior.
7. **QA hooks.** `?wx=snow&power=3` forces a condition for screenshots; `?test=1` paints a dark test background. Do not ship either as default.

If you change the runtime release layout, collider discovery, attribution mounting, or canvas classes, update this section and the reference README in the same commit.
