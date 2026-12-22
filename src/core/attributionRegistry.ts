// SPDX-License-Identifier: AGPL-3.0-only

import {
  DEFAULT_FLEET_PULSE_URL,
  type FleetPulseHistoryPoint,
  type FleetPulseStats,
  fetchFleetStats,
  formatFleetSummary,
  normalizePulseBaseUrl,
  sendFleetCheckin,
} from './fleetPulse';

export interface FtAttributionEntry {
  readonly id: string;
  readonly order: number;
  readonly name: string;
  readonly brandUrl: string;
  readonly repoUrl: string;
  readonly licenseLabel: string;
  readonly accentDark: string;
  readonly accentLight: string;
  readonly borderDark: string;
  readonly borderLight: string;
  readonly legacyHostAttr?: string | undefined;
  readonly currentVersion?: string | undefined;
  readonly latestVersionUrl?: string | undefined;
  readonly runtimeManifestUrl?: string | undefined;
  readonly pulseUrl?: string | undefined;
  readonly disablePulse?: boolean | undefined;
  readonly getIconSvg: (theme: 'dark' | 'light') => string;
}

interface RegistryRecord {
  entry: FtAttributionEntry;
  refs: number;
  isDark: boolean;
  latestVersion?: string | null | undefined;
  checkedAt?: number | undefined;
  checking?: boolean | undefined;
  pulseStats?: FleetPulseStats | null | undefined;
  pulseCheckedAt?: number | undefined;
  pulseChecking?: boolean | undefined;
}

interface FtAttributionRegistry {
  version: number;
  entries: Map<string, RegistryRecord>;
  host: HTMLElement | null;
  shadow: ShadowRoot | null;
  modalHost: HTMLElement | null;
  modalShadow: ShadowRoot | null;
  openModalEntryId: string | null;
  modalHours: 24 | 168;
  observer: MutationObserver | null;
  timer: number | null;
  render: () => void;
  ensureIntegrity: () => void;
  openFleetModal: (entryId: string) => void;
  closeFleetModal: () => void;
  register: (entry: FtAttributionEntry, isDark: boolean) => {
    updateTheme: (nextDark: boolean) => void;
    unregister: () => void;
  };
}

export interface FleetModalOptions {
  readonly isDark: boolean;
  readonly hours?: 24 | 168 | undefined;
  readonly cacheBust?: string | number | undefined;
}

const REGISTRY_KEY = '__FT_ATTRIBUTION_REGISTRY__';
const HOST_ATTR = 'data-ft-attribution-host';
const MODAL_HOST_ATTR = 'data-ft-fleet-modal-host';
const SHADOW_MAP = new WeakMap<HTMLElement, ShadowRoot>();
const BOUND_PILL_SHADOWS = new WeakSet<ShadowRoot>();
const UPDATE_CACHE_PREFIX = '__ft_attr_upd_v3_';
const UPDATE_CHECK_TTL_MS = 10 * 60 * 1000;
const PULSE_CHECK_INTERVAL_MS = 90 * 1000;
const PULSE_MODAL_REFRESH_MS = 15 * 1000;

function escHtml(raw: string): string {
  return String(raw).replace(/[&<>"]/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return ch;
    }
  });
}

function parseVersionTuple(
  raw: string | null | undefined,
): { major: number; minor: number; patch: number; pre: string } | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^v/i, '');
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(cleaned);
  if (!m) return null;
  return {
    major: Number(m[1]),
    minor: Number(m[2]),
    patch: Number(m[3]),
    pre: m[4] ?? '',
  };
}

/**
 * Compare two semver strings (`v1.9.1` vs `1.9.2`). Returns `1` if `a > b`,
 * `-1` if `a < b`, or `0` when equal or non-semver.
 */
export function compareAttributionSemver(a: string | null | undefined, b: string | null | undefined): -1 | 0 | 1 {
  const pa = parseVersionTuple(a);
  const pb = parseVersionTuple(b);
  if (!pa || !pb) return 0;
  if (pa.major !== pb.major) return pa.major > pb.major ? 1 : -1;
  if (pa.minor !== pb.minor) return pa.minor > pb.minor ? 1 : -1;
  if (pa.patch !== pb.patch) return pa.patch > pb.patch ? 1 : -1;
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && !pb.pre) return -1;
  if (pa.pre === pb.pre) return 0;
  return pa.pre > pb.pre ? 1 : -1;
}

export function detectAttributionDarkMode(): boolean {
  if (typeof document === 'undefined') return true;
  const root = document.documentElement;
  const body = document.body;

  const rootTheme = root.getAttribute('data-theme') ?? root.getAttribute('data-color-scheme');
  const bodyTheme = body?.getAttribute('data-theme') ?? body?.getAttribute('data-color-scheme');

  if (root.classList.contains('dark') || body?.classList.contains('dark') || rootTheme === 'dark' || bodyTheme === 'dark') {
    return true;
  }
  if (root.classList.contains('light') || body?.classList.contains('light') || rootTheme === 'light' || bodyTheme === 'light') {
    return false;
  }

  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    for (const el of [root, body]) {
      if (!el) continue;
      const bg = window.getComputedStyle(el).backgroundColor;
      const m = bg.match(/rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?/i);
      if (!m) continue;
      const alpha = m[4] !== undefined ? Number(m[4]) : 1;
      if (!Number.isFinite(alpha) || alpha <= 0.1) continue;
      const lum = (0.2126 * Number(m[1]) + 0.7152 * Number(m[2]) + 0.0722 * Number(m[3])) / 255;
      return lum < 0.45;
    }
    if (typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
  }

  return true;
}

function pickFooterTarget(): HTMLElement {
  const footers = document.querySelectorAll('footer');
  if (footers.length > 0) {
    const lastFooter = footers[footers.length - 1];
    if (lastFooter instanceof HTMLElement) return lastFooter;
  }
  return document.body;
}

function applyMandatoryHostStyles(el: HTMLElement): void {
  el.setAttribute(HOST_ATTR, '1');
  el.style.setProperty('display', 'flex', 'important');
  el.style.setProperty('visibility', 'visible', 'important');
  el.style.setProperty('opacity', '1', 'important');
  el.style.setProperty('position', 'relative', 'important');
  el.style.setProperty('z-index', '38', 'important');
  el.style.setProperty('width', '100%', 'important');
  el.style.setProperty('min-height', '34px', 'important');
  el.style.setProperty('margin', '8px 0 0 0', 'important');
  el.style.setProperty('padding', '6px 12px 10px 12px', 'important');
  el.style.setProperty('box-sizing', 'border-box', 'important');
  el.style.setProperty('justify-content', 'center', 'important');
  el.style.setProperty('align-items', 'center', 'important');
  el.style.setProperty('pointer-events', 'auto', 'important');
  el.style.setProperty('transform', 'none', 'important');
  el.style.setProperty('clip-path', 'none', 'important');
  el.style.setProperty('overflow', 'visible', 'important');
}

export function buildUnifiedAttributionMarkup(
  entries: readonly FtAttributionEntry[],
  isDark: boolean,
  latestVersions?: ReadonlyMap<string, string | null | undefined>,
  pulseStats?: ReadonlyMap<string, FleetPulseStats | null | undefined> | FleetPulseStats | null,
): string {
  const sorted = [...entries].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  if (sorted.length === 0) return '';

  const theme = isDark ? 'dark' : 'light';
  const bg = isDark ? 'rgba(9, 14, 22, 0.90)' : 'rgba(248, 250, 252, 0.95)';
  const fg = isDark ? '#e2e8f0' : '#0f172a';
  const muted = isDark ? '#94a3b8' : '#475569';
  const verBg = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.06)';
  const verBorder = isDark ? 'rgba(148, 163, 184, 0.24)' : 'rgba(15, 23, 42, 0.14)';
  const verFg = isDark ? '#cbd5e1' : '#334155';
  const updBg = isDark ? 'rgba(16, 185, 129, 0.16)' : 'rgba(5, 150, 105, 0.12)';
  const updBorder = isDark ? 'rgba(52, 211, 153, 0.44)' : 'rgba(5, 150, 105, 0.36)';
  const updFg = isDark ? '#6ee7b7' : '#047857';
  const badgeBg = isDark ? 'rgba(251, 191, 36, 0.14)' : 'rgba(217, 119, 6, 0.12)';
  const badgeBorder = isDark ? 'rgba(251, 191, 36, 0.34)' : 'rgba(217, 119, 6, 0.32)';
  const badgeFg = isDark ? '#fde68a' : '#92400e';
  const fleetBg = isDark ? 'rgba(14, 165, 233, 0.14)' : 'rgba(2, 132, 199, 0.10)';
  const fleetBorder = isDark ? 'rgba(56, 189, 248, 0.34)' : 'rgba(2, 132, 199, 0.28)';
  const fleetFg = isDark ? '#bae6fd' : '#0369a1';
  const fleetWarnBg = isDark ? 'rgba(245, 158, 11, 0.16)' : 'rgba(217, 119, 6, 0.12)';
  const fleetWarnBorder = isDark ? 'rgba(251, 191, 36, 0.42)' : 'rgba(217, 119, 6, 0.36)';
  const fleetWarnFg = isDark ? '#fde68a' : '#b45309';

  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const single = sorted.length === 1;
  const firstBorder = isDark ? first.borderDark : first.borderLight;
  const lastBorder = isDark ? last.borderDark : last.borderLight;

  const uniqueLicenses: string[] = [];
  for (const e of sorted) {
    if (!uniqueLicenses.includes(e.licenseLabel)) uniqueLicenses.push(e.licenseLabel);
  }
  const licenseText = uniqueLicenses.join(' + ');
  const licHref = single ? first.repoUrl : 'https://github.com/sworrl';
  const licTitle = single
    ? `Licensed under GNU ${licenseText}`
    : `${sorted.map((e) => e.name).join(' + ')} (GNU ${licenseText})`;
  const ariaLabel = sorted.map((e) => e.name).join(' and ') + ' attribution';

  const brandItems = sorted
    .map((entry, idx) => {
      const accent = isDark ? entry.accentDark : entry.accentLight;
      const sep = idx > 0 ? `<span class="mingle" aria-hidden="true">+</span>` : '';
      const curVer = entry.currentVersion ? entry.currentVersion.trim().replace(/^v/i, '') : '';
      const latestVerRaw = latestVersions?.get(entry.id) ?? null;
      const latestVer = latestVerRaw ? latestVerRaw.trim().replace(/^v/i, '') : '';
      const hasWaitingUpdate = Boolean(curVer && latestVer && compareAttributionSemver(latestVer, curVer) > 0);
      const entryPulse =
        pulseStats instanceof Map
          ? pulseStats.get(entry.id) ?? null
          : idx === 0 || entry.id === 'weather-fx'
            ? pulseStats ?? null
            : null;
      const verHtml = curVer
        ? `<span class="ver" title="Installed ${escHtml(entry.name)} v${escHtml(curVer)}">v${escHtml(curVer)}</span>`
        : '';
      const updHtml = hasWaitingUpdate
        ? `<a class="upd" href="${escHtml(entry.repoUrl)}/releases" target="_blank" rel="noopener noreferrer" ` +
          `title="Waiting update for ${escHtml(entry.name)}: v${escHtml(curVer)} to v${escHtml(latestVer)}">` +
          `<span class="upd-dot" aria-hidden="true"></span><span>Update v${escHtml(latestVer)}</span></a>`
        : '';
      const hasOutdated = Boolean(entryPulse && (entryPulse.sites.outOfDate > 0 || entryPulse.sessions.outOfDate > 0));
      const fleetHtml = entryPulse
        ? `<button type="button" class="fleet${hasOutdated ? ' fleet--warn' : ''}" data-ft-fleet-entry="${escHtml(entry.id)}" aria-haspopup="dialog" ` +
          `title="${escHtml(formatFleetSummary(entryPulse))} | Sites: ${entryPulse.sites.upToDate} up to date, ${entryPulse.sites.outOfDate} outdated | Sessions: ${entryPulse.sessions.upToDate} up to date, ${entryPulse.sessions.outOfDate} outdated (Latest v${escHtml(entryPulse.latestVersion)})">` +
          `<span class="fleet-dot" aria-hidden="true"></span>` +
          `<span>${entryPulse.sites.total} ${entryPulse.sites.total === 1 ? 'site' : 'sites'} &middot; ${entryPulse.sessions.total} live` +
          `${hasOutdated ? ` &middot; ${entryPulse.sites.outOfDate} outdated` : ''}</span>` +
          `</button>`
        : '';

      return (
        sep +
        `<span class="brand-group">` +
        `<a class="brand" href="${escHtml(entry.brandUrl)}" target="_blank" rel="noopener noreferrer" ` +
        `style="--ft-accent:${accent}" title="${escHtml(entry.name)}${curVer ? ` v${escHtml(curVer)}` : ''} (${escHtml(entry.licenseLabel)})">` +
        `${entry.getIconSvg(theme)}` +
        `<span class="name">${escHtml(entry.name)}</span>` +
        `</a>` +
        verHtml +
        updHtml +
        fleetHtml +
        `</span>`
      );
    })
    .join('');

  return `
    <style>
      :host {
        all: initial;
        display: flex !important;
        width: 100% !important;
        justify-content: center !important;
        align-items: center !important;
      }
      .bar {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: center;
        gap: 7px;
        padding: 5px 12px;
        border-radius: 9999px;
        border: 1px solid ${firstBorder};
        background: ${bg};
        color: ${fg};
        font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        font-size: 11px;
        line-height: 1.3;
        backdrop-filter: blur(8px);
        -webkit-backdrop-filter: blur(8px);
        box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18);
      }
      .bar--mingled {
        border: 1px solid transparent;
        background:
          linear-gradient(${bg}, ${bg}) padding-box,
          linear-gradient(90deg, ${firstBorder}, ${lastBorder}) border-box;
        gap: 8px;
        padding: 5px 13px;
      }
      .brands {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
      }
      .brand-group {
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }
      .brand {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        color: ${fg};
        text-decoration: none;
        font-weight: 700;
      }
      .brand:hover .name {
        color: var(--ft-accent, ${fg});
      }
      .name {
        color: ${fg};
        letter-spacing: -0.01em;
        transition: color 0.15s ease;
      }
      .ver {
        display: inline-flex;
        align-items: center;
        padding: 1px 5px;
        border-radius: 9999px;
        border: 1px solid ${verBorder};
        background: ${verBg};
        color: ${verFg};
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 9.5px;
        font-weight: 600;
        line-height: 1.2;
      }
      .upd {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 1px 6px;
        border-radius: 9999px;
        border: 1px solid ${updBorder};
        background: ${updBg};
        color: ${updFg};
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 9.5px;
        font-weight: 700;
        line-height: 1.2;
        text-decoration: none;
      }
      .upd:hover {
        filter: brightness(1.12);
      }
      .upd-dot {
        width: 5px;
        height: 5px;
        border-radius: 9999px;
        background: currentColor;
        animation: ft-upd-pulse 1.8s ease-in-out infinite;
      }
      .fleet {
        appearance: none;
        -webkit-appearance: none;
        margin: 0;
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 1px 6px;
        border-radius: 9999px;
        border: 1px solid ${fleetBorder};
        background: ${fleetBg};
        color: ${fleetFg};
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 9.5px;
        font-weight: 600;
        line-height: 1.2;
        text-decoration: none;
        cursor: pointer;
      }
      .fleet--warn {
        border-color: ${fleetWarnBorder};
        background: ${fleetWarnBg};
        color: ${fleetWarnFg};
      }
      .fleet:hover {
        filter: brightness(1.12);
      }
      .fleet:focus-visible {
        outline: 2px solid ${fleetBorder};
        outline-offset: 2px;
      }
      .fleet-dot {
        width: 5px;
        height: 5px;
        border-radius: 9999px;
        background: #10b981;
      }
      .fleet--warn .fleet-dot {
        background: #f59e0b;
      }
      @keyframes ft-upd-pulse {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.4; }
      }
      .mingle {
        color: ${muted};
        opacity: 0.72;
        font-size: 11px;
        font-weight: 700;
        padding: 0 1px;
      }
      .addendum {
        color: ${muted};
        font-weight: 500;
        text-decoration: none;
      }
      .addendum:hover {
        color: ${fg};
      }
      .sep {
        color: ${muted};
        opacity: 0.55;
      }
      .lic {
        display: inline-flex;
        align-items: center;
        padding: 1px 7px;
        border-radius: 9999px;
        border: 1px solid ${badgeBorder};
        background: ${badgeBg};
        color: ${badgeFg};
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 9.5px;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-decoration: none;
      }
      .lic:hover {
        filter: brightness(1.1);
      }
    </style>
    <div class="bar${single ? '' : ' bar--mingled'}" role="contentinfo" aria-label="${escHtml(ariaLabel)}">
      <span class="brands">${brandItems}</span>
      <a class="addendum" href="https://falcontechnix.com" target="_blank" rel="noopener noreferrer">by Falcon Technix</a>
      <span class="sep" aria-hidden="true">/</span>
      <a class="lic" href="${escHtml(licHref)}" target="_blank" rel="noopener noreferrer" title="${escHtml(licTitle)}">
        ${escHtml(licenseText)}
      </a>
    </div>
  `;
}

function readCachedLatestVersion(id: string, currentVersion: string): string | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(`${UPDATE_CACHE_PREFIX}${id}_${currentVersion}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { latestVersion?: string | null; ts?: number };
    if (!parsed.ts || Date.now() - parsed.ts > UPDATE_CHECK_TTL_MS) return null;
    return typeof parsed.latestVersion === 'string' && parsed.latestVersion ? parsed.latestVersion : null;
  } catch {
    return null;
  }
}

function writeCachedLatestVersion(id: string, currentVersion: string, latestVersion: string | null): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(
      `${UPDATE_CACHE_PREFIX}${id}_${currentVersion}`,
      JSON.stringify({ latestVersion, ts: Date.now() }),
    );
  } catch {
    // Ignore storage quota or private-mode restriction
  }
}

async function fetchJsonVersion(url: string): Promise<string | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tid = controller && typeof window !== 'undefined' ? window.setTimeout(() => controller.abort(), 5000) : null;
    try {
      const res = await fetch(url, {
        cache: 'no-store',
        headers: { Accept: 'application/json' },
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as Record<string, unknown>;
      const remoteVer = typeof data['remoteVersion'] === 'string' ? data['remoteVersion'].trim() : '';
      const activeVer = typeof data['version'] === 'string' ? data['version'].trim() : '';
      if (remoteVer && activeVer) {
        return compareAttributionSemver(remoteVer, activeVer) >= 0 ? remoteVer : activeVer;
      }
      return remoteVer || activeVer || null;
    } finally {
      if (tid !== null && typeof window !== 'undefined') window.clearTimeout(tid);
    }
  } catch {
    return null;
  }
}

function pulseStatsSignature(stats: FleetPulseStats | null | undefined): string {
  if (!stats) return '';
  const versions = (stats.versions ?? [])
    .map((v) => `${v.version}:${v.sites}:${v.sessions}:${v.upToDate ? 1 : 0}`)
    .join(',');
  const histLen = stats.history?.length ?? 0;
  const lastHistTs = histLen > 0 ? stats.history![histLen - 1]!.ts : 0;
  return [
    stats.latestVersion,
    stats.sites.total,
    stats.sites.upToDate,
    stats.sites.outOfDate,
    stats.sessions.total,
    stats.sessions.upToDate,
    stats.sessions.outOfDate,
    histLen,
    lastHistTs,
    versions,
  ].join('|');
}

export function renderInlineFleetChartSvg(
  stats: FleetPulseStats,
  options: { readonly isDark: boolean; readonly hours: 24 | 168 },
): string {
  const isLight = !options.isDark;
  const hours = options.hours === 168 ? 168 : 24;
  const W = 720;
  const H = 170;

  const cardBg = isLight ? '#ffffff' : '#0b1324';
  const border = isLight ? '#cbd5e1' : '#1e293b';
  const muted = isLight ? '#475569' : '#94a3b8';
  const grid = isLight ? '#e2e8f0' : '#1e293b';
  const okColor = isLight ? '#059669' : '#10b981';
  const warnColor = isLight ? '#d97706' : '#f59e0b';
  const accent = isLight ? '#0284c7' : '#38bdf8';

  const points: FleetPulseHistoryPoint[] =
    stats.history && stats.history.length >= 2
      ? stats.history
      : [
          {
            ts: stats.updatedAt - 900,
            sitesTotal: stats.sites.total,
            sitesUpToDate: stats.sites.upToDate,
            sitesOutOfDate: stats.sites.outOfDate,
            sessionsTotal: stats.sessions.total,
            sessionsUpToDate: stats.sessions.upToDate,
            sessionsOutOfDate: stats.sessions.outOfDate,
          },
          {
            ts: stats.updatedAt,
            sitesTotal: stats.sites.total,
            sitesUpToDate: stats.sites.upToDate,
            sitesOutOfDate: stats.sites.outOfDate,
            sessionsTotal: stats.sessions.total,
            sessionsUpToDate: stats.sessions.upToDate,
            sessionsOutOfDate: stats.sessions.outOfDate,
          },
        ];

  const plotX = 40;
  const plotY = 14;
  const plotW = 664;
  const plotH = 122;

  let maxVal = 4;
  for (const p of points) {
    maxVal = Math.max(maxVal, p.sitesTotal, p.sessionsTotal, p.sitesUpToDate + p.sitesOutOfDate);
  }
  const yCeiling = Math.ceil(maxVal * 1.18);

  const mapX = (idx: number): number => {
    if (points.length <= 1) return plotX + plotW;
    return plotX + (idx / (points.length - 1)) * plotW;
  };
  const mapY = (val: number): number =>
    plotY + plotH - (Math.max(0, val) / Math.max(1, yCeiling)) * plotH;

  const upCoords = points.map((p, i) => `${mapX(i).toFixed(1)},${mapY(p.sitesUpToDate).toFixed(1)}`);
  const outCoords = points.map((p, i) => `${mapX(i).toFixed(1)},${mapY(p.sitesOutOfDate).toFixed(1)}`);
  const sessCoords = points.map((p, i) => `${mapX(i).toFixed(1)},${mapY(p.sessionsTotal).toFixed(1)}`);
  const upArea = `M ${plotX.toFixed(1)},${(plotY + plotH).toFixed(1)} L ${upCoords.join(' L ')} L ${(plotX + plotW).toFixed(1)},${(plotY + plotH).toFixed(1)} Z`;

  const gridLines = [0, 0.5, 1]
    .map((frac) => {
      const y = (plotY + plotH * (1 - frac)).toFixed(1);
      const tick = Math.round(yCeiling * frac);
      return `<line x1="${plotX}" y1="${y}" x2="${plotX + plotW}" y2="${y}" stroke="${grid}" stroke-dasharray="3 3" stroke-width="1"/>` +
        `<text x="${plotX - 7}" y="${Number(y) + 3}" text-anchor="end" fill="${muted}" font-size="9.5">${tick}</text>`;
    })
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" class="chart" role="img" aria-label="Live fleet tracker chart (${hours}h)">` +
    `<rect x="${plotX}" y="${plotY}" width="${plotW}" height="${plotH}" rx="6" fill="${cardBg}" stroke="${border}" stroke-width="1"/>` +
    gridLines +
    `<path d="${upArea}" fill="${okColor}" fill-opacity="0.16"/>` +
    `<polyline fill="none" stroke="${okColor}" stroke-width="2" stroke-linejoin="round" points="${upCoords.join(' ')}"/>` +
    `<polyline fill="none" stroke="${warnColor}" stroke-width="2" stroke-linejoin="round" points="${outCoords.join(' ')}"/>` +
    `<polyline fill="none" stroke="${accent}" stroke-width="1.6" stroke-dasharray="4 3" stroke-linejoin="round" points="${sessCoords.join(' ')}"/>` +
    `<g transform="translate(${plotX},${plotY + plotH + 22})" font-size="10.5" fill="${muted}" font-family="ui-sans-serif,system-ui,-apple-system,sans-serif">` +
      `<rect width="12" height="3" y="-4" rx="1.5" fill="${okColor}"/><text x="17" y="0">Sites Up to Date</text>` +
      `<rect x="130" width="12" height="3" y="-4" rx="1.5" fill="${warnColor}"/><text x="147" y="0">Sites Out of Date</text>` +
      `<line x1="262" y1="-2.5" x2="276" y2="-2.5" stroke="${accent}" stroke-width="2" stroke-dasharray="4 3"/><text x="282" y="0">Concurrent Sessions</text>` +
      `<text x="${plotW}" y="0" text-anchor="end" font-family="ui-monospace,SFMono-Regular,Consolas,monospace" font-size="9.5">${hours}h window</text>` +
    `</g>` +
  `</svg>`;
}

export function buildFleetModalMarkup(
  entry: FtAttributionEntry,
  stats: FleetPulseStats,
  options: FleetModalOptions,
): string {
  const isDark = options.isDark;
  const theme = isDark ? 'dark' : 'light';
  const hours: 24 | 168 = options.hours === 168 ? 168 : 24;
  const pulseBase = normalizePulseBaseUrl(entry.pulseUrl ?? DEFAULT_FLEET_PULSE_URL);
  const directGraphUrl = pulseBase
    ? `${pulseBase}/graph.svg?theme=${theme}&hours=${hours}`
    : `${entry.repoUrl}#live-fleet-tracker`;
  const curVer = entry.currentVersion ? entry.currentVersion.trim().replace(/^v/i, '') : '';
  const latestVer = stats.latestVersion.trim().replace(/^v/i, '');
  const hasOutdated = stats.sites.outOfDate > 0 || stats.sessions.outOfDate > 0;

  const scrim = isDark ? 'rgba(2, 6, 23, 0.72)' : 'rgba(15, 23, 42, 0.48)';
  const surface = isDark ? '#0b1220' : '#f8fafc';
  const cardBg = isDark ? '#0f172a' : '#ffffff';
  const border = isDark ? 'rgba(148, 163, 184, 0.22)' : 'rgba(15, 23, 42, 0.14)';
  const fg = isDark ? '#f1f5f9' : '#0f172a';
  const muted = isDark ? '#94a3b8' : '#475569';
  const accent = isDark ? '#38bdf8' : '#0284c7';
  const ok = isDark ? '#34d399' : '#059669';
  const okBg = isDark ? 'rgba(16, 185, 129, 0.14)' : 'rgba(5, 150, 105, 0.10)';
  const okBorder = isDark ? 'rgba(52, 211, 153, 0.36)' : 'rgba(5, 150, 105, 0.28)';
  const warn = isDark ? '#fbbf24' : '#b45309';
  const warnBg = isDark ? 'rgba(245, 158, 11, 0.14)' : 'rgba(217, 119, 6, 0.10)';
  const warnBorder = isDark ? 'rgba(251, 191, 36, 0.38)' : 'rgba(217, 119, 6, 0.32)';
  const pillBg = isDark ? 'rgba(148, 163, 184, 0.12)' : 'rgba(15, 23, 42, 0.06)';
  const activeTabBg = isDark ? 'rgba(56, 189, 248, 0.18)' : 'rgba(2, 132, 199, 0.12)';
  const activeTabBorder = isDark ? 'rgba(56, 189, 248, 0.48)' : 'rgba(2, 132, 199, 0.38)';
  const activeTabFg = isDark ? '#bae6fd' : '#0369a1';
  const outdatedColor = hasOutdated ? warn : muted;
  const dotColor = hasOutdated ? '#f59e0b' : '#10b981';

  const installedBadge = curVer
    ? `<span class="tag">Installed v${escHtml(curVer)}</span>`
    : '';

  const chartHtml = pulseBase
    ? `<div class="chart-wrap">${renderInlineFleetChartSvg(stats, { isDark, hours })}</div>`
    : '';

  const versionsHtml =
    stats.versions && stats.versions.length > 0
      ? `<div class="versions">` +
        stats.versions
          .map((row) => {
            const ver = row.version.trim().replace(/^v/i, '');
            const cls = row.upToDate ? 'ver-chip ver-chip--ok' : 'ver-chip ver-chip--warn';
            return (
              `<span class="${cls}">` +
              `<span class="ver-dot" aria-hidden="true"></span>` +
              `<span>v${escHtml(ver)} &middot; ${row.sites} ${row.sites === 1 ? 'site' : 'sites'} &middot; ${row.sessions} live</span>` +
              `</span>`
            );
          })
          .join('') +
        `</div>`
      : '';

  const openSvgLink = pulseBase
    ? `<a class="foot-link" href="${escHtml(directGraphUrl)}" target="_blank" rel="noopener noreferrer">Open SVG</a>`
    : '';

  return `
    <style>
      :host {
        all: initial;
        position: fixed !important;
        inset: 0 !important;
        z-index: 2147483647 !important;
        display: block !important;
      }
      *, *::before, *::after {
        box-sizing: border-box;
      }
      .backdrop {
        position: fixed;
        inset: 0;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 16px;
        background: ${scrim};
        backdrop-filter: blur(6px);
        -webkit-backdrop-filter: blur(6px);
        font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        color: ${fg};
      }
      .dialog {
        width: min(780px, 100%);
        max-height: min(90vh, 760px);
        overflow-y: auto;
        border-radius: 14px;
        border: 1px solid ${border};
        background: ${surface};
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.42);
        padding: 18px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .header {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }
      .title-wrap {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }
      .status-dot {
        width: 8px;
        height: 8px;
        border-radius: 9999px;
        background: ${dotColor};
        flex-shrink: 0;
      }
      h2 {
        margin: 0;
        font-size: 15px;
        font-weight: 700;
        line-height: 1.2;
        letter-spacing: -0.01em;
        color: ${fg};
      }
      .tag {
        display: inline-flex;
        align-items: center;
        padding: 2px 7px;
        border-radius: 9999px;
        border: 1px solid ${border};
        background: ${pillBg};
        color: ${muted};
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 10px;
        font-weight: 600;
        line-height: 1.2;
      }
      .controls {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .range-btn {
        appearance: none;
        -webkit-appearance: none;
        margin: 0;
        padding: 4px 9px;
        border-radius: 8px;
        border: 1px solid ${border};
        background: ${cardBg};
        color: ${muted};
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 11px;
        font-weight: 600;
        line-height: 1.2;
        cursor: pointer;
      }
      .range-btn[aria-pressed="true"] {
        border-color: ${activeTabBorder};
        background: ${activeTabBg};
        color: ${activeTabFg};
      }
      .range-btn:hover {
        filter: brightness(1.08);
      }
      .close {
        appearance: none;
        -webkit-appearance: none;
        margin: 0;
        width: 28px;
        height: 28px;
        border-radius: 8px;
        border: 1px solid ${border};
        background: ${cardBg};
        color: ${fg};
        font-size: 18px;
        line-height: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
      }
      .close:hover {
        filter: brightness(1.1);
      }
      .range-btn:focus-visible,
      .close:focus-visible,
      .foot-link:focus-visible {
        outline: 2px solid ${accent};
        outline-offset: 2px;
      }
      .kpis {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
        gap: 10px;
      }
      .kpi {
        border-radius: 10px;
        border: 1px solid ${border};
        background: ${cardBg};
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 3px;
      }
      .kpi-label {
        font-size: 10px;
        font-weight: 700;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: ${muted};
      }
      .kpi-value {
        font-size: 20px;
        font-weight: 800;
        line-height: 1.2;
        color: ${fg};
      }
      .kpi-value--accent { color: ${accent}; }
      .kpi-value--ok { color: ${ok}; }
      .kpi-value--outdated { color: ${outdatedColor}; }
      .kpi-sub {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 10px;
        color: ${muted};
        line-height: 1.3;
      }
      .chart-wrap {
        border-radius: 10px;
        border: 1px solid ${border};
        background: ${cardBg};
        padding: 8px;
        overflow: hidden;
      }
      .chart {
        display: block;
        width: 100%;
        height: auto;
        border-radius: 6px;
      }
      .chart-fallback {
        padding: 20px 12px;
        text-align: center;
        font-size: 12px;
        color: ${muted};
      }
      .versions {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .ver-chip {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 3px 8px;
        border-radius: 9999px;
        border: 1px solid ${border};
        background: ${cardBg};
        color: ${fg};
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 10.5px;
        font-weight: 600;
        line-height: 1.2;
      }
      .ver-chip--ok {
        border-color: ${okBorder};
        background: ${okBg};
        color: ${ok};
      }
      .ver-chip--warn {
        border-color: ${warnBorder};
        background: ${warnBg};
        color: ${warn};
      }
      .ver-dot {
        width: 6px;
        height: 6px;
        border-radius: 9999px;
        background: currentColor;
      }
      .footer {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding-top: 2px;
        border-top: 1px solid ${border};
      }
      .hint {
        font-size: 11px;
        color: ${muted};
      }
      .links {
        display: inline-flex;
        align-items: center;
        gap: 10px;
      }
      .foot-link {
        color: ${accent};
        font-size: 11px;
        font-weight: 600;
        text-decoration: none;
      }
      .foot-link:hover {
        text-decoration: underline;
      }
    </style>
    <div class="backdrop" data-ft-fleet-close="backdrop">
      <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="ft-fleet-modal-title">
        <div class="header">
          <div class="title-wrap">
            <span class="status-dot" aria-hidden="true"></span>
            <h2 id="ft-fleet-modal-title">${escHtml(entry.name)} Live Fleet</h2>
            <span class="tag">Latest v${escHtml(latestVer)}</span>
            ${installedBadge}
          </div>
          <div class="controls">
            <button type="button" class="range-btn" data-ft-fleet-hours="24" aria-pressed="${hours === 24}">24h</button>
            <button type="button" class="range-btn" data-ft-fleet-hours="168" aria-pressed="${hours === 168}">7d</button>
            <button type="button" class="close" data-ft-fleet-close="button" aria-label="Close fleet tracker">&times;</button>
          </div>
        </div>
        <div class="kpis">
          <div class="kpi">
            <span class="kpi-label">Sites</span>
            <span class="kpi-value kpi-value--accent">${stats.sites.total}</span>
            <span class="kpi-sub">${stats.sites.upToDate} up to date &middot; ${stats.sites.outOfDate} outdated</span>
          </div>
          <div class="kpi">
            <span class="kpi-label">Live Sessions</span>
            <span class="kpi-value">${stats.sessions.total}</span>
            <span class="kpi-sub">${stats.sessions.upToDate} up to date &middot; ${stats.sessions.outOfDate} outdated</span>
          </div>
          <div class="kpi">
            <span class="kpi-label">Up to Date</span>
            <span class="kpi-value kpi-value--ok">${stats.sites.upToDate} ${stats.sites.upToDate === 1 ? 'site' : 'sites'}</span>
            <span class="kpi-sub">${stats.sessions.upToDate} ${stats.sessions.upToDate === 1 ? 'session' : 'sessions'}</span>
          </div>
          <div class="kpi">
            <span class="kpi-label">Outdated</span>
            <span class="kpi-value kpi-value--outdated">${stats.sites.outOfDate} ${stats.sites.outOfDate === 1 ? 'site' : 'sites'}</span>
            <span class="kpi-sub">${stats.sessions.outOfDate} ${stats.sessions.outOfDate === 1 ? 'session' : 'sessions'}</span>
          </div>
        </div>
        ${chartHtml}
        ${versionsHtml}
        <div class="footer">
          <span class="hint">Press Esc or click outside to close</span>
          <div class="links">
            ${openSvgLink}
            <a class="foot-link" href="${escHtml(entry.repoUrl)}" target="_blank" rel="noopener noreferrer">GitHub</a>
          </div>
        </div>
      </div>
    </div>
  `;
}

function applyMandatoryModalHostStyles(el: HTMLElement): void {
  el.setAttribute(MODAL_HOST_ATTR, '1');
  el.setAttribute('data-wfx-ignore', '1');
  el.style.setProperty('position', 'fixed', 'important');
  el.style.setProperty('inset', '0', 'important');
  el.style.setProperty('z-index', '2147483647', 'important');
  el.style.setProperty('display', 'block', 'important');
  el.style.setProperty('pointer-events', 'auto', 'important');
}

function getOrCreateRegistry(): FtAttributionRegistry {
  const g = globalThis as unknown as Record<string, unknown>;
  const existing = g[REGISTRY_KEY] as FtAttributionRegistry | undefined;
  if (existing && typeof existing.register === 'function' && existing.version >= 4) {
    return existing;
  }

  const entries = new Map<string, RegistryRecord>();
  if (existing && existing.entries instanceof Map) {
    for (const [k, rec] of existing.entries.entries()) {
      entries.set(k, {
        entry: rec.entry,
        refs: rec.refs,
        isDark: rec.isDark,
        latestVersion: rec.latestVersion ?? null,
        checkedAt: rec.checkedAt ?? 0,
        pulseStats: rec.pulseStats ?? null,
        pulseCheckedAt: rec.pulseCheckedAt ?? 0,
      });
    }
    if (existing.observer) existing.observer.disconnect();
    if (existing.timer !== null && typeof window !== 'undefined') window.clearInterval(existing.timer);
    if (typeof existing.closeFleetModal === 'function') existing.closeFleetModal();
  }

  let previousFocus: HTMLElement | null = null;
  let modalCacheBust = 0;
  let lastModalRenderKey = '';

  const resolveDarkMode = (): boolean => {
    for (const rec of entries.values()) {
      if (rec.isDark) return true;
    }
    return false;
  };

  const cleanupModalHosts = (activeHost: HTMLElement | null) => {
    if (typeof document === 'undefined') return;
    const nodes = document.querySelectorAll(`[${MODAL_HOST_ATTR}="1"]`);
    nodes.forEach((node) => {
      if (node !== activeHost && node.parentNode) {
        node.parentNode.removeChild(node);
      }
    });
  };

  const onModalKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeFleetModal();
    }
  };

  const closeFleetModal = () => {
    if (typeof window !== 'undefined') {
      window.removeEventListener('keydown', onModalKeyDown, true);
    }
    if (reg.modalHost?.parentNode) {
      reg.modalHost.parentNode.removeChild(reg.modalHost);
    }
    cleanupModalHosts(null);
    reg.modalHost = null;
    reg.modalShadow = null;
    reg.openModalEntryId = null;
    lastModalRenderKey = '';
    const toFocus = previousFocus;
    previousFocus = null;
    if (toFocus && typeof document !== 'undefined' && document.contains(toFocus)) {
      try {
        toFocus.focus();
      } catch {
        // Ignore focus restoration errors on detached or non-focusable elements
      }
    }
  };

  const renderModal = (focusClose = false, forceCacheBust = false) => {
    if (typeof document === 'undefined' || !reg.openModalEntryId) return;
    const rec = entries.get(reg.openModalEntryId);
    if (!rec || !rec.pulseStats) {
      closeFleetModal();
      return;
    }
    if (!reg.modalHost || !reg.modalShadow || !document.contains(reg.modalHost)) {
      const host = document.createElement('div');
      applyMandatoryModalHostStyles(host);
      const shadow = host.attachShadow({ mode: 'closed' });
      shadow.addEventListener('click', (ev) => {
        const target = ev.target instanceof Element ? ev.target : null;
        if (!target) return;
        if (target.getAttribute('data-ft-fleet-close') === 'backdrop' || target.closest('[data-ft-fleet-close="button"]')) {
          ev.preventDefault();
          closeFleetModal();
          return;
        }
        const hoursBtn = target.closest('[data-ft-fleet-hours]');
        if (hoursBtn) {
          const nextHours: 24 | 168 = hoursBtn.getAttribute('data-ft-fleet-hours') === '168' ? 168 : 24;
          if (reg.modalHours !== nextHours) {
            reg.modalHours = nextHours;
            renderModal(false, true);
            refreshModalStats(rec, nextHours);
          }
        }
      });
      reg.modalHost = host;
      reg.modalShadow = shadow;
      (document.body || document.documentElement).appendChild(host);
    }
    cleanupModalHosts(reg.modalHost);

    const isDark = resolveDarkMode();
    if (forceCacheBust || !modalCacheBust) {
      modalCacheBust = Date.now();
    }
    const renderKey = `${reg.openModalEntryId}|${isDark ? 1 : 0}|${reg.modalHours}|${pulseStatsSignature(rec.pulseStats)}|${modalCacheBust}`;
    if (renderKey !== lastModalRenderKey) {
      lastModalRenderKey = renderKey;
      reg.modalShadow.innerHTML = buildFleetModalMarkup(rec.entry, rec.pulseStats, {
        isDark,
        hours: reg.modalHours,
        cacheBust: modalCacheBust,
      });
    }

    if (focusClose) {
      const closeBtn = reg.modalShadow.querySelector('[data-ft-fleet-close="button"]') as HTMLElement | null;
      if (closeBtn) {
        try {
          closeBtn.focus();
        } catch {
          // Ignore focus errors in restricted environments
        }
      }
    }
  };

  const refreshModalStats = (rec: RegistryRecord, hours: 24 | 168) => {
    const pulseBase = normalizePulseBaseUrl(rec.entry.pulseUrl ?? DEFAULT_FLEET_PULSE_URL);
    if (!pulseBase || rec.entry.disablePulse) return;
    void fetchFleetStats(pulseBase, hours)
      .then((stats) => {
        if (!stats || !entries.has(rec.entry.id)) return;
        rec.pulseStats = stats;
        if (reg.openModalEntryId === rec.entry.id && reg.modalHours === hours) {
          renderModal(false, false);
        }
      })
      .catch(() => {
        /* keep current snapshot */
      });
  };

  const openFleetModal = (entryId: string) => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    const rec = entries.get(entryId);
    if (!rec || !rec.pulseStats) return;
    if (reg.openModalEntryId !== entryId) {
      previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    reg.openModalEntryId = entryId;
    window.removeEventListener('keydown', onModalKeyDown, true);
    window.addEventListener('keydown', onModalKeyDown, true);
    renderModal(true, true);
    refreshModalStats(rec, reg.modalHours);
    checkEntryPulse(rec, PULSE_MODAL_REFRESH_MS);
  };

  const syncLegacyAttrs = (host: HTMLElement) => {
    for (const rec of entries.values()) {
      if (rec.entry.legacyHostAttr) {
        host.setAttribute(rec.entry.legacyHostAttr, '1');
      }
    }
  };

  const cleanupDuplicateOrLegacyHosts = (activeHost: HTMLElement | null) => {
    const legacyNodes = document.querySelectorAll(
      `[data-wfx-attribution-host="1"]:not([${HOST_ATTR}="1"]), [data-frx-attribution-host="1"]:not([${HOST_ATTR}="1"])`,
    );
    legacyNodes.forEach((node) => {
      if (node !== activeHost && node.parentNode) {
        node.parentNode.removeChild(node);
      }
    });

    const hostNodes = document.querySelectorAll(`[${HOST_ATTR}="1"]`);
    hostNodes.forEach((node) => {
      if (node !== activeHost && node.parentNode) {
        node.parentNode.removeChild(node);
      }
    });
  };

  const bindPillShadowEvents = (shadow: ShadowRoot) => {
    if (BOUND_PILL_SHADOWS.has(shadow)) return;
    BOUND_PILL_SHADOWS.add(shadow);
    shadow.addEventListener('click', (ev) => {
      const target = ev.target instanceof Element ? ev.target : null;
      const btn = target?.closest('button.fleet[data-ft-fleet-entry]') as HTMLElement | null;
      if (!btn) return;
      const entryId = btn.getAttribute('data-ft-fleet-entry');
      if (!entryId) return;
      ev.preventDefault();
      openFleetModal(entryId);
    });
  };

  const render = () => {
    if (typeof document === 'undefined') return;
    if (entries.size === 0) {
      closeFleetModal();
      if (reg.observer) {
        reg.observer.disconnect();
        reg.observer = null;
      }
      if (reg.timer !== null) {
        window.clearInterval(reg.timer);
        reg.timer = null;
      }
      cleanupDuplicateOrLegacyHosts(null);
      if (reg.host?.parentNode) {
        reg.host.parentNode.removeChild(reg.host);
      }
      reg.host = null;
      reg.shadow = null;
      return;
    }

    if (!reg.host) {
      const existingHost = document.querySelector(`[${HOST_ATTR}="1"]`) as HTMLElement | null;
      if (existingHost) {
        reg.host = existingHost;
        reg.shadow = SHADOW_MAP.get(existingHost) ?? null;
      }
    }

    if (!reg.host || !reg.shadow) {
      const host = document.createElement('div');
      applyMandatoryHostStyles(host);
      syncLegacyAttrs(host);
      const shadow = host.attachShadow({ mode: 'closed' });
      SHADOW_MAP.set(host, shadow);
      reg.host = host;
      reg.shadow = shadow;
      pickFooterTarget().appendChild(host);
    } else {
      syncLegacyAttrs(reg.host);
      const target = pickFooterTarget();
      if (reg.host.parentElement !== target && (target.tagName === 'FOOTER' || !document.contains(reg.host))) {
        target.appendChild(reg.host);
      }
    }

    bindPillShadowEvents(reg.shadow);
    cleanupDuplicateOrLegacyHosts(reg.host);

    const activeEntries: FtAttributionEntry[] = [];
    const latestVersions = new Map<string, string | null | undefined>();
    const pulseMap = new Map<string, FleetPulseStats | null | undefined>();
    const resolvedDark = resolveDarkMode();
    for (const rec of entries.values()) {
      activeEntries.push(rec.entry);
      latestVersions.set(rec.entry.id, rec.latestVersion);
      pulseMap.set(rec.entry.id, rec.pulseStats);
    }
    reg.shadow.innerHTML = buildUnifiedAttributionMarkup(activeEntries, resolvedDark, latestVersions, pulseMap);

    if (reg.openModalEntryId) {
      const modalRec = entries.get(reg.openModalEntryId);
      if (!modalRec || !modalRec.pulseStats) {
        closeFleetModal();
      } else {
        renderModal(false, false);
      }
    }
  };

  const checkEntryPulse = (rec: RegistryRecord, minIntervalMs = PULSE_CHECK_INTERVAL_MS) => {
    const e = rec.entry;
    if (typeof window === 'undefined' || e.disablePulse || !e.pulseUrl || !e.currentVersion) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    const now = Date.now();
    if (rec.pulseChecking || (rec.pulseCheckedAt && now - rec.pulseCheckedAt < minIntervalMs)) return;

    rec.pulseChecking = true;
    rec.pulseCheckedAt = now;
    void sendFleetCheckin({
      pulseUrl: e.pulseUrl,
      version: e.currentVersion,
      source: 'browser',
    })
      .then((stats) => {
        rec.pulseChecking = false;
        if (!stats || !entries.has(e.id)) return;
        const prev = rec.pulseStats;
        const changed =
          !prev ||
          prev.sites.total !== stats.sites.total ||
          prev.sites.upToDate !== stats.sites.upToDate ||
          prev.sites.outOfDate !== stats.sites.outOfDate ||
          prev.sessions.total !== stats.sessions.total ||
          prev.sessions.upToDate !== stats.sessions.upToDate ||
          prev.sessions.outOfDate !== stats.sessions.outOfDate ||
          prev.latestVersion !== stats.latestVersion;
        rec.pulseStats = stats;
        if (!rec.latestVersion && stats.latestVersion) {
          rec.latestVersion = stats.latestVersion;
        }
        if (changed) render();
      })
      .catch(() => {
        rec.pulseChecking = false;
      });
  };

  const checkEntryUpdate = (rec: RegistryRecord) => {
    const e = rec.entry;
    if (typeof window === 'undefined' || !e.currentVersion) return;
    if (!e.latestVersionUrl && !e.runtimeManifestUrl) return;
    const now = Date.now();
    if (rec.checking || (rec.checkedAt && now - rec.checkedAt < UPDATE_CHECK_TTL_MS)) return;

    const cached = readCachedLatestVersion(e.id, e.currentVersion);
    if (cached !== null) {
      rec.latestVersion = cached;
      rec.checkedAt = now;
      if (compareAttributionSemver(cached, e.currentVersion) > 0) render();
      return;
    }

    rec.checking = true;
    rec.checkedAt = now;
    const lookups: Promise<string | null>[] = [];
    if (e.latestVersionUrl) lookups.push(fetchJsonVersion(e.latestVersionUrl));
    if (e.runtimeManifestUrl && window.location.protocol.startsWith('http')) {
      lookups.push(fetchJsonVersion(e.runtimeManifestUrl));
    }

    void Promise.all(lookups)
      .then((results) => {
        rec.checking = false;
        let best: string | null = rec.latestVersion ?? null;
        for (const v of results) {
          if (!v) continue;
          if (!best || compareAttributionSemver(v, best) > 0) best = v;
        }
        rec.latestVersion = best;
        if (e.currentVersion) writeCachedLatestVersion(e.id, e.currentVersion, best);
        if (entries.has(e.id) && e.currentVersion && best && compareAttributionSemver(best, e.currentVersion) > 0) {
          render();
        }
      })
      .catch(() => {
        rec.checking = false;
      });
  };

  const ensureIntegrity = () => {
    if (typeof document === 'undefined' || entries.size === 0) return;
    cleanupDuplicateOrLegacyHosts(reg.host);
    if (!reg.host || !document.contains(reg.host)) {
      reg.host = null;
      reg.shadow = null;
      render();
      return;
    }
    const target = pickFooterTarget();
    if (reg.host.parentElement !== target && target.tagName === 'FOOTER') {
      target.appendChild(reg.host);
    }
    const cs = window.getComputedStyle(reg.host);
    if (
      cs.display === 'none' ||
      cs.visibility === 'hidden' ||
      Number.parseFloat(cs.opacity || '1') < 0.85 ||
      reg.host.offsetHeight < 16
    ) {
      applyMandatoryHostStyles(reg.host);
    }
    for (const rec of entries.values()) {
      checkEntryUpdate(rec);
      checkEntryPulse(rec);
    }
  };

  const startWatchers = () => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return;
    if (!reg.observer && document.body) {
      reg.observer = new MutationObserver(() => ensureIntegrity());
      reg.observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style', 'class', 'hidden'],
      });
    }
    if (reg.timer === null) {
      reg.timer = window.setInterval(ensureIntegrity, 2500);
    }
  };

  const reg: FtAttributionRegistry = {
    version: 4,
    entries,
    host: null,
    shadow: null,
    modalHost: null,
    modalShadow: null,
    openModalEntryId: null,
    modalHours: 24,
    observer: null,
    timer: null,
    render,
    ensureIntegrity,
    openFleetModal,
    closeFleetModal,
    register(entry, isDark) {
      const prev = entries.get(entry.id);
      let rec: RegistryRecord;
      if (prev) {
        prev.entry = entry;
        prev.refs += 1;
        prev.isDark = isDark;
        if (prev.entry.currentVersion && entry.currentVersion && prev.entry.currentVersion !== entry.currentVersion) {
          prev.checkedAt = 0;
          prev.latestVersion = null;
        }
        rec = prev;
      } else {
        rec = { entry, refs: 1, isDark, latestVersion: null, checkedAt: 0 };
        entries.set(entry.id, rec);
      }
      render();
      checkEntryUpdate(rec);
      checkEntryPulse(rec);
      startWatchers();

      let cleaned = false;
      return {
        updateTheme(nextDark: boolean) {
          if (cleaned) return;
          const r = entries.get(entry.id);
          if (r && r.isDark !== nextDark) {
            r.isDark = nextDark;
            render();
          }
        },
        unregister() {
          if (cleaned) return;
          cleaned = true;
          const r = entries.get(entry.id);
          if (!r) return;
          r.refs -= 1;
          if (r.refs <= 0) {
            entries.delete(entry.id);
            if (entry.legacyHostAttr && reg.host) {
              reg.host.removeAttribute(entry.legacyHostAttr);
            }
          }
          render();
        },
      };
    },
  };

  g[REGISTRY_KEY] = reg;
  return reg;
}

export function registerFtAttribution(
  entry: FtAttributionEntry,
  isDark = detectAttributionDarkMode(),
): { updateTheme: (nextDark: boolean) => void; unregister: () => void } {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { updateTheme: () => {}, unregister: () => {} };
  }
  return getOrCreateRegistry().register(entry, isDark);
}
