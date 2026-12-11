# Android WebView host (ShartTV reference integration)

This folder is the reference host for running the Weather-FX **runtime bundle** inside an Android
`WebView` (an Android TV launcher in the ShartTV case). It is not part of the npm package; it is a
worked example of the browser-facing integration contract. The Android/Java side lives in the
[sworrl/ShartTv](https://github.com/sworrl/ShartTv) repository at commit `1908d4a`:

- `com.sharttv.launcher.WeatherFxOverlay` — transparent foreground layer over the native cards; pushes
  the card rects and clips the air canvas.
- `com.sharttv.launcher.WeatherFxSkyView` — optional opaque `mode=sky` WebGL backdrop behind the cards
  (experimental; see caveats).
- `com.sharttv.launcher.WeatherFxUpdater` — verified runtime updates from GitHub releases.
- `weatherfx-host/` — the sources in this folder, built into the app assets.

## Two modes, one host page

The page reads `mode` from the query string:

| mode | Renders | Used as |
| --- | --- | --- |
| `layer` (default) | `<AtmosphereProvider><AtmosphereLayer/></AtmosphereProvider>` | transparent WebView **above** the native UI |
| `sky` | `<AtmosphereProvider><AtmosphereWebGL/></AtmosphereProvider>` | opaque WebView **behind** the native UI |

Both modes use the same React host shim:

```js
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as jsxRuntime from 'react/jsx-runtime';
globalThis.__WFX_HOST_REACT__ = { React, ReactDOM, jsxRuntime };
const mod = await import(runtimeUrl);   // the standalone runtime bundle
```

The runtime must not bundle a second React instance; it resolves React from
`globalThis.__WFX_HOST_REACT__`.

## Surface bridge (the part that is host-specific)

`AtmosphereLayer` discovers DOM elements matching `[data-wfx-surface]` and builds snow/rain colliders
from their rects. Native Android cards are not DOM, so the host measures the real card views and pushes
viewport-relative **CSS-pixel** rects:

```js
window.shartWx.setSurfaces([
  { id: 'card:com.disney.disneyplus', x: 82, y: 300, w: 500, h: 250, r: 22 },
  ...
]);
```

- Rect units are CSS px in the WebView viewport (`native_px / density`).
- The host creates one transparent `div[data-wfx-surface]` per id and removes ids that disappear.
- It also builds an SVG `clipPath` with the same rects (top edge +4 px so the ledge stays visible) and
  applies it to `.wfx-air-canvas` only. Holiday motifs and airborne flakes therefore disappear behind
  native cards, while `.wfx-surface-canvas` keeps the frost/accumulation that crowns the card ledges.
- Keep updates at ~8 Hz (the engine rescans colliders every 300 ms); send only when the rects change.

## Attribution

The upstream runtime mounts a full-width AGPL attribution bar via a global registry that re-adds it
with an internal observer. Standard hosts must keep that bar, or use a commercial license key.

The ShartTV consumer is the Weather-FX copyright owner and intentionally displays the compact
bottom-right credit instead; its host blocks the bar at `Node.prototype.appendChild` time (removing it
later causes an add/remove loop). **Do not copy that blocker into a third-party host without an
explicit commercial license.** The small credit reads `Weather-FX <version> by Falcon Technix`.

## Runtime updates

The updater fetches the latest GitHub release (`releases/latest/download/manifest.json`) and installs a
verified copy under `files/weatherfx/<commitSha>/`:

- Assets: `manifest.json`, `weather-fx-runtime.js`, `weather-fx-runtime.css`,
  `weather-fx-holidays.tar.gz`.
- Every asset is SHA-256 verified against the manifest before activation.
- The holiday tar begins with `holidays/<event>/<nn>.webp`. Extract it **into the version directory**
  (which yields `<version>/holidays/...`), not into a `holidays/` subdirectory, and never delete the
  staging directory while reading the tar.
- Serve downloaded files with a `WebViewAssetLoader`: `/assets/` from
  `assets/weatherfx/`, `/files/` rooted at `files/weatherfx/`, version paths as `/files/<commitSha>/`.
- Bundled `assets/weatherfx/runtime/` is the offline fallback.

## Build the host page

```bash
cd integrations/android-webview-host/host
npm install
npm run build      # writes host/dist/host.js and index.html
```

Copy `dist/host.js` and `index.html` into the Android app's `assets/weatherfx/host/`. In ShartTv the
build script points directly at `app/launcher/src/main/assets/weatherfx/host`.

## Caveats found on the target TV

- Sony BRAVIA VH21 (Android 12, WebView Chrome 81): `mode=sky` using `AtmosphereWebGL` renders a black
  frame, so the app defaults to the native sky; the sky path remains available as an experiment and
  falls back on page errors/WebGL absence. Do not assume WebGL2 shaders work on TV WebViews.
- The transparent layer + WebGL sky are two separate WebViews; memory/GPU cost is significant. Keep
  the sky off unless verified on the target device.
- Use `WebViewAssetLoader` (same-origin `https://appassets.androidplatform.net`) so ES-module imports
  and holiday fetches work without file:// CORS problems.

## Verification

1. `mode=layer&test=1` in a desktop browser: the dark test background and holiday motifs should show;
   `window.shartWx.setSurfaces([...])` should create colliders.
2. On device: adb install, launch, screenshot; `logcat -s ShartTV` logs `Weather-FX colliders=<n>` from
   the bridge.
3. Force snow during QA with `&wx=snow&power=3` on the host URL (remove it before shipping).
