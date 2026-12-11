// ShartTV host for the Weather-FX runtime.
//
// Two modes share this page:
//   mode=sky   -> the physical WebGL sky only, loaded behind the native UI as a backdrop
//   mode=layer -> the foreground atmosphere layer; the native cards are mirrored as DOM surface
//                 colliders and their rects also clip the air canvas (holiday motifs stay behind
//                 the cards, ledge accumulation on the surface canvas stays on top)
//
// The runtime is deliberately not bundled: app/launcher/src/main/assets/weatherfx/runtime is the
// pinned fallback, and WeatherFxUpdater can swap in a verified GitHub release at runtime.
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import { createRoot } from 'react-dom/client';
import * as jsxRuntime from 'react/jsx-runtime';

globalThis.__WFX_HOST_REACT__ = { React, ReactDOM, jsxRuntime };

// Weather-FX mounts a full-width AGPL attribution bar via a global registry that re-adds it with an
// internal observer (removing it from the DOM causes an add/remove loop). The launcher shows the
// small bottom-right credit instead, so swallow that host at insertion time. ShartTV owns the
// Weather-FX license, so the compact credit is the attribution.
const origAppendChild = Node.prototype.appendChild;
const origInsertBefore = Node.prototype.insertBefore;
const isAttributionHost = (n) =>
  n && n.nodeType === 1 && typeof n.getAttribute === 'function'
  && n.getAttribute('data-wfx-attribution-host') !== null;
Node.prototype.appendChild = function (n) {
  if (isAttributionHost(n)) return n;
  return origAppendChild.call(this, n);
};
Node.prototype.insertBefore = function (n, ref) {
  if (isAttributionHost(n)) return n;
  return origInsertBefore.call(this, n, ref);
};

const q = new URLSearchParams(location.search);
const runtimeUrl = q.get('runtime') || '/assets/weatherfx/runtime/weather-fx-runtime.js';
const cssUrl = q.get('css') || '/assets/weatherfx/runtime/weather-fx-runtime.css';
const holidayBase = q.get('holidays') || '/assets/weatherfx/runtime/holidays';
const lat = Number(q.get('lat') || 'NaN');
const lon = Number(q.get('lon') || 'NaN');
const place = q.get('name') || '';
const tz = q.get('tz') || Intl.DateTimeFormat().resolvedOptions().timeZone;
const wx = q.get('wx') || 'auto';
const power = q.get('power') || 'auto';
const mode = q.get('mode') || 'layer';
const showCredit = mode !== 'sky' && q.get('credit') !== '0';

// The air canvas carries holiday motifs and airborne precipitation; the surface canvas carries the
// snow/rain that piles on ledges. The cards are native views BEHIND this transparent WebView, so
// clip only the air canvas around the real card rects: holiday items disappear behind cards while
// the ledge accumulation on the surface canvas still shows on top of them.
function installCardClip() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
  const defs = document.createElementNS(ns, 'defs');
  const cp = document.createElementNS(ns, 'clipPath');
  cp.id = 'wfx-card-clip';
  cp.setAttribute('clipPathUnits', 'objectBoundingBox');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('clip-rule', 'evenodd');
  path.setAttribute('d', 'M0 0H1V1H0Z');
  cp.appendChild(path);
  defs.appendChild(cp);
  svg.appendChild(defs);
  document.body.appendChild(svg);

  const style = document.createElement('style');
  style.textContent = '.wfx-air-canvas{clip-path:url(#wfx-card-clip) !important;}';
  document.head.appendChild(style);
  return path;
}

function boot() {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = cssUrl;
  document.head.appendChild(link);
  // Keep the launcher's own sky in the foreground layer; the holiday aura is a full-screen tint.
  const baseStyle = document.createElement('style');
  baseStyle.textContent = '.wfx-holiday-aura{display:none !important}';
  document.head.appendChild(baseStyle);
  if (mode === 'sky') {
    document.documentElement.style.background = '#0b0e14';
    document.body.style.background = '#0b0e14';
  }
  if (q.get('test')) {
    const style = document.createElement('style');
    style.textContent = 'html,body,#root{background:#0b0e14 !important;}';
    document.head.appendChild(style);
  }

  let clipPath = null;
  let surfaceCount = null;
  if (mode !== 'sky') {
    clipPath = installCardClip();
    // Collider surface layer. Each div is placed by the native bridge at the exact on-screen rect
    // of a native card; transparent, non-interactive, and explicitly marked for Weather-FX.
    const surfaceRoot = document.createElement('div');
    surfaceRoot.id = 'wfx-surfaces';
    surfaceRoot.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;';
    document.body.appendChild(surfaceRoot);
    const surfaces = new Map();
    surfaceCount = () => surfaces.size;

    window.shartWx = {
      rects: [],
      setSurfaces(list) {
        const arr = Array.isArray(list) ? list : [];
        window.shartWx.rects = arr;
        const seen = new Set();
        for (const s of arr) {
          if (!s || !s.id) continue;
          seen.add(s.id);
          let el = surfaces.get(s.id);
          if (!el) {
            el = document.createElement('div');
            el.setAttribute('data-wfx-surface', '');
            el.style.cssText = 'position:fixed;pointer-events:none;background:rgba(0,0,0,0.001);';
            surfaceRoot.appendChild(el);
            surfaces.set(s.id, el);
          }
          el.style.left = `${s.x}px`;
          el.style.top = `${s.y}px`;
          el.style.width = `${s.w}px`;
          el.style.height = `${s.h}px`;
          el.style.borderRadius = `${s.r || 0}px`;
        }
        for (const [id, el] of [...surfaces]) {
          if (!seen.has(id)) {
            el.remove();
            surfaces.delete(id);
          }
        }
        // Update the air-canvas clip: viewport-normalized card holes, leaving a thin strip at the
        // top so snow can still crown each ledge.
        const W = window.innerWidth || 960, H = window.innerHeight || 540;
        let d = 'M0 0H1V1H0Z';
        for (const r of arr) {
          const top = (r.y + 4) / H;
          const h = Math.max(0, r.h - 4) / H;
          const x = r.x / W, w = r.w / W;
          if (w > 0 && h > 0) {
            d += `M${x.toFixed(4)} ${top.toFixed(4)}H${(x + w).toFixed(4)}V${(top + h).toFixed(4)}H${x.toFixed(4)}Z`;
          }
        }
        clipPath.setAttribute('d', d);
        try {
          if (window.ShartWxNative && window.ShartWxNative.surfaces) {
            window.ShartWxNative.surfaces(String(surfaces.size));
          }
        } catch (e) { /* bridge optional */ }
      },
    };
  }

  return import(runtimeUrl).then((mod) => {
    if (typeof mod.setHolidayAssetBaseUrl === 'function') mod.setHolidayAssetBaseUrl(holidayBase);
    const credit = document.getElementById('wfx-credit');
    if (credit) {
      credit.style.display = showCredit ? '' : 'none';
      if (showCredit) {
        credit.textContent = mod.WEATHER_FX_VERSION
          ? `Weather-FX ${mod.WEATHER_FX_VERSION} by Falcon Technix`
          : 'Weather-FX by Falcon Technix';
      }
    }
    const { AtmosphereProvider, AtmosphereLayer, AtmosphereWebGL } = mod;
    const location = Number.isFinite(lat) && Number.isFinite(lon)
      ? { lat, lon, name: place || 'TV', timeZone: tz }
      : undefined;
    const providerProps = {
      location,
      defaultMode: 'auto',
      defaultWx: wx,
      defaultPower: power,
      defaultHolidayDisplay: 'ephemeral',
      disableRemoteWeather: false,
    };
    const rootEl = document.getElementById('root');

    if (mode === 'sky') {
      const probe = document.createElement('canvas');
      if (!probe.getContext('webgl2') && !probe.getContext('webgl')) {
        throw new Error('WebGL unavailable');
      }
      const Sky = () =>
        React.createElement(
          AtmosphereProvider,
          providerProps,
          React.createElement(AtmosphereWebGL)
        );
      createRoot(rootEl).render(React.createElement(Sky));
    } else {
      const App = () =>
        React.createElement(
          AtmosphereProvider,
          providerProps,
          React.createElement(AtmosphereLayer, {
            showStudioBadge: false,
            showWeatherPill: false,
          })
        );
      createRoot(rootEl).render(React.createElement(App));
      if (q.get('surface')) {
        window.shartWx.setSurfaces([{ id: 'test', x: 240, y: 620, w: 900, h: 260, r: 26 }]);
      }
    }
    if (window.ShartWxNative && window.ShartWxNative.ready) window.ShartWxNative.ready(mode);
  });
}

boot().catch((err) => {
  const msg = String((err && err.message) || err || 'weather-fx failed');
  if (window.ShartWxNative && window.ShartWxNative.failed) window.ShartWxNative.failed(msg);
  const el = document.getElementById('wfx-error');
  if (el) el.textContent = msg;
});
