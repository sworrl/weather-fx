# Site Compatibility Ruleset (`@falcontechnix/weather-fx`)

Mandatory integration rules for developers and coding agents wiring `@falcontechnix/weather-fx` (`1.9.1+`) into host sites and wrappers. Follow every rule below so automatic surface discovery, SVG/wordart physics, spinner throw correlation, footer basin cutouts, `WeatherPill`, `FalconReach` attribution mingling, hardware scaling, and CSP work cleanly without manual hacks.

## 1. CSS, Layout, and Surface Stacking

1. **Import the stylesheet once at app root**: import `@falcontechnix/weather-fx/styles.css` in your entry module so procedural surface frost, basin UI tokens, and pill styles apply uniformly.
2. **Never break box geometry with clip hacks on surfaced cards**: cards and buttons should keep real CSS `border-radius`, borders, and opaque/translucent fills (`hasVisualSurfaceStyle` reads real computed backgrounds, borders, shadows, and corner radii). Clipping a card with aggressive negative margins or nested masks breaks `colliderTopYAt`.
3. **Keep card/tile labels above `z-index: 4`**:
   - `[data-wfx-frosted="surface"]`, `.wfx-surface`, and `.wfx-temp-frost` paint procedural frost crystals on `::before` / `::after` at `z-index: 2` to `4` (`overflow: hidden` on `.wfx-temp-frost`).
   - Wrap text, icons, and live readings inside a container with `position: relative; z-index: 10` so frost never covers text.
4. **Never wash light buttons with custom full-face white overlays**: rely on the built-in `--wfx-frost-tl-url` .. `--wfx-frost-br-url` corner crystal variables and keep `background-size` bounded with `min(...)` on compact elements so small buttons and chips stay high-contrast.
5. **Opt out noise/chrome elements with `data-wfx-ignore`**: place `data-wfx-ignore` on any header weather pill wrapper (`#wfxHeaderWeatherSlot`), floating mini-control, or chrome overlay that should never catch snow or punch cutouts in `FooterBasin`.
6. **Hide inactive modals, drawers, and screens cleanly**:
   - Every closed modal, off-screen tab panel, or inactive screen overlay MUST hide via `display: none`, `visibility: hidden`, `opacity: 0` (under `0.12`), `[hidden]`, `[inert]`, `[aria-hidden="true"]`, or collapsed `transform: scale(0)` / `clip-path` on an ancestor element.
   - `isElementVisibleAndUnclipped` walks ancestors; never leave child buttons at `opacity: 1; visibility: visible` inside a `pointer-events: none` wrapper expecting only pointer filtering to hide them.

## 2. Automatic Shape Discovery, WordArt, Triangles, and Spinners

Do NOT write per-site coordinate tables or brittle `colliderOptions` overrides when semantic DOM attributes or standard markup already express the shape:

1. **Headers (`header`, `.wfx-header`, `[data-wfx-header]`)**: automatically classified as `'header'` for viewport-top freezing-rain icicle ledges (`::before` at `top: 100%`).
2. **Circular dials, wheels, and avatars**:
   - Any element with `data-wfx-circle`, `border-radius >= 45%` on a near-square box, or circular `<canvas>` (`#wheelCanvas`, `.big-avatar`) is auto-classified as `'circle'`.
   - When rotating a wheel or spinner, either animate CSS `transform: rotate(...)` OR draw angular canvas frames normally. `SurfacePhysicsEngine` tracks optical rotation via a `72`-bin polar ring probe + `pixelDiff` continuity guard and throws accumulated snow, ice shards, drips, and leaves tangentially.
   - Use solid CSS borders or clean `box-shadow` spread rings rather than thick blurred glow halos so `detectSolidOuterRingSpreadPx` seats snow flush against the real visible edge with zero air gap.
3. **Spinner pointers & inverted triangles (`<svg><polygon .../></svg>`)**:
   - Foreground SVG inverted triangles (`16px` to `160px`, flat upper bar narrowing to a downward tip, such as `#wheelPointer`) are auto-classified as `'triangle'` and registered as foreground `occluders` over the wheel behind them (`computeTopClearances` + `maxSnowDepthAtBin`). Keep them in a higher stacking context (`z-index`) than the wheel canvas and keep an explicit SVG `viewBox` + `<polygon points="...">`.
4. **Stylized typography & wordart (`Sonder`, hero display headers)**:
   - Large display headings (`>= 28px` or `background-clip: text` gradients) are auto-detected for `'wordart'` glyph-contour snow and drips (`wordartContour`). Do not replace crisp DOM text nodes with raster PNGs for display titles unless unavoidable; add `data-wfx-wordart` if an unusually sized display element should opt in explicitly.
5. **Buttons vs rectangular sensor tiles**:
   - Native `<button>`, `[role="button"]`, and `.pill` elements classify as `'pill'` with rounded shoulders and shed snow/drips cleanly on hover, click, and CSS transform transitions.
   - If a `<button>` is used as a rectangular probe or card tile, attach `.wfx-surface` / `[data-wfx-surface]` or `[data-wfx-temp-frost]` so `defaultClassifyElement` classifies it as `'rect'` with flat shelf accumulation instead of pill taper.

## 3. Footer Basin (`<FooterBasin />`) and Interactive Control Cutouts

1. **Keep interactive overlays clickable**: `<FooterBasin>` renders its simulation canvas with `pointer-events: none`. Do not wrap `<FooterBasin>` inside an opaque blocking container that intercepts pointer events above site links.
2. **Automatic cutout compatibility**:
   - `FooterBasin` scans visible `button`, `a[href]`, `input:not([type="hidden"])`, `select`, and `[role="button"]` elements overlapping the basin canvas and punches `destination-out` windows around them (`setControlCutouts`) while clamping gap shoulders (`4`-bin spread + 3-pass angle-of-repose smoothing).
   - Never use full-width (`>= 65vw`) invisible clickable `div[role="button"]` backdrops over the footer (excluded automatically, and semantically broken for accessibility anyway).
   - Keep adjacent action buttons spaced by at least `4px` horizontally so frost perimeter trims never collide inside sub-pixel gaps.
   - If a control already uses `::after` for its own icon or badge (`content` != `none`), `FooterBasin` automatically omits `[data-wfx-basin-pseudo="1"]` and applies only `[data-wfx-basin-wrapped="1"]` perimeter `box-shadow` frost.
3. **Respect user fill heights**: expose or preserve `'low' | 'mid' | 'high'` basin levels cleanly when using the studio controls (`BASIN_FILL_LEVELS`).

## 4. `WeatherPill`, Location Detection, `FalconReach`, and `demo` Mode

1. **Pick the right `WeatherPill` `displayMode`**:
   - Dual-location sites (Host + Viewer, e.g. headquarters + visitor): `<WeatherPill enabled displayMode="both" autoMerge hostLabel="JB" />` inside `<AtmosphereProvider hostLocation={...}>`.
   - Viewer-only tools (e.g. `kvnaust.falcontechnix.com`): `<WeatherPill enabled displayMode="viewer" pillStyle="glass" align="left" />`.
   - Keep the header pill wrapper marked `data-wfx-ignore` and positioned outside main surface colliders (for example `#wfxHeaderWeatherSlot` in upper-left or header nav flex slot).
2. **Keep `demo` off in production**:
   - `AtmosphereProvider` `demo`, `FooterBasin` `demo`, and `showDemoFills` MUST default to `false` on live production sites (`falcontechnix.com`, `kvnaust.falcontechnix.com`, `fog-bank.org`).
   - Enable `demo={true}` ONLY on explicit staging/demo sites (such as `new.jordanbanana.com`) or behind gated admin panels.
3. **Sister-project footer pill mingling (`@falcontechnix/falcon-reach` + `@falcontechnix/weather-fx`)**:
   - When both `Weather-FX` and `FalconReach` are installed on the same site, render `<AttributionFooter />` (or `FooterBasin` which includes it) cleanly in the footer alongside `FalconReach`. They share `[data-fr-pill]` / `buildUnifiedAttributionMarkup` and auto-merge into one unified pill instead of rendering duplicate floating badges.
   - Do NOT remove, obscure (`display: none`, `opacity: 0`), or alter `<AttributionFooter />` closed Shadow DOM markup unless a valid `commercialLicenseKey` is passed (required under `AGPL-3.0-only` Sections 7(b) and 13).

## 5. Hardware Tiering and Frame-Budget Rules

1. **Always default `performanceTier` / `defaultPerformanceTier` to `'auto'`**:
   - `AdaptivePerformanceGovernor` targets at least `60 FPS` on potato/Raspberry Pi systems (`potato`), at least `120 FPS` on medium systems (`balanced`), and `240 FPS+` (uncapped native browser vsync) on high/flagship hardware (`ultra`, e.g. RTX 5090 / 4090 / M-Max), while pushing right up to detected `displayHz` (`144 / 165 / 240 / 360 Hz`) across any monitor when frame budget permits via `observeRafTick` + `shouldRunRafFrame`.
   - Do not hard-lock `'ultra'` in shared production templates, and do not wrap `<AtmosphereLayer />` or `<FooterBasin />` inside custom RAF throttlers that fight the governor.
2. **Mount one atmosphere stack per document**: mount `<AtmosphereProvider>`, `<AtmosphereWebGL />`, and `<AtmosphereLayer />` once near the root layout (`AtmosphereWebGL` automatically skips allocating WebGL contexts on conditions that do not use one).

## 6. Content Security Policy (CSP) Requirements

For sites emitting a strict `Content-Security-Policy` header:

| Directive | Required Origins / Sources | When Needed |
| :--- | :--- | :--- |
| `connect-src` | `https://api.open-meteo.com https://air-quality-api.open-meteo.com https://geocoding-api.open-meteo.com` | Live weather, AQI, and city search without `proxyUrl` |
| `connect-src` | `https://ipwho.is https://ipinfo.io https://api.bigdatacloud.net https://api.zippopotam.us` | Client-side viewer GeoIP consensus & ZIP/reverse geocode (if `enableViewerLocation` is true and no `proxyUrl` is set) |
| `connect-src` | `https://raw.githubusercontent.com` | Shared footer attribution pill (`Weather-FX` / `FalconReach`) live update check (`package.json`); fails soft if omitted |
| `frame-src` | `https://embed.windy.com` | `<WeatherPill showRadar />` interactive Windy radar tab |
| `img-src` / `style-src` | `'self' data: blob:` | Procedural FFT frost textures and icicle masks via `--wfx-frost-*` / `--wfx-icicle-url` (defaults to `blob:` object URLs and falls back to `data:` on CSP violation) |

### Mobile IMU Sensor Header Compatibility
- If a host emits a strict `Permissions-Policy` header, include `accelerometer=(self), gyroscope=(self)` (do not send `accelerometer=(), gyroscope=()`) so mobile browsers can deliver `DeviceMotionEvent` / `GravitySensor` tilt readings cleanly.
- On iOS Safari (`DeviceMotionEvent.requestPermission()`), `DeviceMotionController` automatically hooks direct `click` / `touchend` activations and surfaces an **Enable Motion** trigger in `<AtmosphereLayer />` / `<FooterBasin />` controls without requiring site-side scripts.

If your site proxies weather and GeoIP through a first-party backend (`proxyUrl="/backend/api.php"`), you only need `'self'` in `connect-src` for those calls.

## 7. Auto-Update and Cache-Busting Workflow

1. **Hot-runtime deployments (`backends/go`, `backends/rust`, `weather-fx-deploy`, `weather-fx-update`)**:
   - Configure `updatePolicy` (`auto-patch`, `auto-minor`, or `auto-latest`) in `policy.json` and expose `/weather-fx-runtime/manifest.json`, `/weather-fx-runtime/holidays/<holiday>/<nn>.webp`, and `/webhooks/weather-fx`.
   - Keep `pollIntervalMinutes` at **10 or less** with `trigger: "both"`. Polling is the guaranteed channel: every host must re-read the published runtime at least once per 10 minutes, including after the host process restarts (the backends run a startup check immediately).
   - The push channel is optional but recommended: set the `WEATHER_FX_PUSH_TARGETS` repository secret in `sworrl/weather-fx` to a JSON array of `{ "name", "url", "secret" }` entries pointing at each site's `/webhooks/weather-fx`. The release workflow then HMAC-signs (`X-Hub-Signature-256`) an `X-GitHub-Event: release` request so hosts apply within seconds instead of one poll cycle. The site secret must match the server's `WEATHER_FX_WEBHOOK_SECRET`; when the repository secret is absent the step is a no-op.
   - Do not cache `/weather-fx-runtime/manifest.json` aggressively at CDN edge or Service Worker level (`network-first` or short TTL).
   - Holiday photoreal sprite packs (`weather-fx-holidays.tar.gz`) auto-propagate on updater poll/webhook runs and extract locally to `/weather-fx-runtime/holidays/`; deploys do not need to pre-bundle `assets/holidays/`. If the client requests a sprite before the server finishes its initial post-deploy sync, `holidayRenderer` automatically falls back to `cdn.jsdelivr.net` or procedural Canvas2D until local files are ready. Sites whose CSP does not allow `cdn.jsdelivr.net` in `img-src` must let the updater finish its holiday sync, otherwise sprites fall back to procedural rendering.
2. **Bundled npm / widget consumers (`jordanbanana`, `falcontechnix`, `fogcam`, `sonder-wrapper`)**:
   - Always run the project sync script (`npm run update:ft` or `npm run update:wfx`) before release builds so pinned commit SHAs in `package.json` advance together across all sites.
   - Whenever widget assets change in wrapped PHP/HTML hosts (such as `sonder-wrapper`), bump BOTH the query strings (`?v=<version>`) in `index.php` AND `CACHE_VERSION` in `sw.js` in the same deploy.

## 8. Pre-Flight Agent & Dev Checklist Before Shipping

Run through this checklist before signing off on any host site change or `weather-fx` upgrade:

1. **Build & Typecheck**: run `tsc` and `vite build` (plus `npm test` inside `weather-fx` if touching plugin source).
2. **DOM Surface & Cutout Sanity in Headless Browser**:
   - Verify `document.querySelectorAll('.wfx-surface-canvas')` width matches `clientWidth` (`0px` horizontal scrollbar offset).
   - Toggle every modal/drawer and switch tabs: verify zero hidden-modal buttons hold phantom snow bars.
   - Scroll to footer during active `snow` (`?wx=snow&power=4`): verify overlapping footer buttons cut through basin snow cleanly with crisp contrast and zero spikes between adjacent controls.
   - Verify interactive spinners/wheels throw accumulated snow tangentially when spinning.
3. **Demo & Pill Audit**:
   - Confirm `?wx=` works in QA, then verify default load (no query string) shows real weather, `demo` is `false` on production hosts, `WeatherPill` `displayMode` matches site spec, and `<AttributionFooter />` + `FalconReach` merge cleanly.
4. **Zero Console Errors**: confirm `0` uncaught exceptions or CSP violations in DevTools console across desktop and mobile viewports.

## 9. Stale-While-Revalidate Caches & Readiness Hook (`v1.17.0+`)

- `weatherFetcher` caches last-known payloads in `localStorage` (3-hour default TTL) under `wfx-cache:fc:<lat>,<lon>` (7-day forecast bundle) and `wfx-cache:lw:<lat>,<lon>` (live telemetry sample), and dedupes in-flight `POST action=weather` proxy calls with a 60s in-memory memo.
- `LocationProvider` caches last IP-detected viewer location (`${storagePrefix}-viewer-last`, 24h TTL, skipping `gps`/`manual` overrides) and LAN detection state (`${storagePrefix}-onlan-last`, 24h TTL) in `localStorage` so returning visitors render without waiting on `action=ipinfo` or `network_status`.
- `WeatherPill` hydrates immediately from `readCachedForecast` and sets `data-wfx-ready="true"` on `.wfx-wp-wrap` once visible host/viewer data has settled (or failed offline) and `loadingViewer` is `false`. Host boot curtains or skeleton loaders can observe `[data-wfx-ready="true"]` directly.
- (`v1.17.1+`) Procedural frost textures build off the critical path in idle slices (`requestIdleCallback` / `setTimeout`) and encode as `blob:` object URLs with automatic `data:` fallback on `securitypolicyviolation`. Subscribe to texture completion with `subscribeFrostAssets` / `getFrostAssetsVersion` (or switch modes via `setFrostTextureUrlMode`).
