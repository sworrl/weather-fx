// SPDX-License-Identifier: AGPL-3.0-only

export interface D1PreparedStatementLike {
  bind(...values: unknown[]): D1PreparedStatementLike;
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<unknown>;
}

export interface D1DatabaseLike {
  prepare(query: string): D1PreparedStatementLike;
  batch?(statements: D1PreparedStatementLike[]): Promise<unknown[]>;
}

export interface Env {
  DB: D1DatabaseLike;
  DEFAULT_LATEST_VERSION?: string;
}

export interface PulseCountPair {
  total: number;
  upToDate: number;
  outOfDate: number;
}

export interface PulseVersionBreakdown {
  version: string;
  sites: number;
  sessions: number;
  upToDate: boolean;
}

export interface PulseHistoryPoint {
  ts: number;
  sitesTotal: number;
  sitesUpToDate: number;
  sitesOutOfDate: number;
  sessionsTotal: number;
  sessionsUpToDate: number;
  sessionsOutOfDate: number;
}

export interface PulseStats {
  latestVersion: string;
  updatedAt: number;
  sites: PulseCountPair;
  sessions: PulseCountPair;
  versions: PulseVersionBreakdown[];
  history: PulseHistoryPoint[];
}

export interface GraphRenderOptions {
  theme?: 'dark' | 'light';
  hours?: number;
}

const SITE_ACTIVE_SEC = 1800;
const SESSION_ACTIVE_SEC = 180;
const SESSION_PRUNE_SEC = 600;
const BUCKET_SEC = 900;
const LATEST_CACHE_TTL_SEC = 300;
const FALLBACK_VERSION = '1.17.3';
const PKG_VERSION_URL = 'https://raw.githubusercontent.com/sworrl/weather-fx/main/package.json';
const RELEASE_MANIFEST_URL = 'https://github.com/sworrl/weather-fx/releases/download/latest-runtime/manifest.json';

function parseSemver(raw: string | null | undefined): [number, number, number, string] | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/^v/i, '');
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/.exec(cleaned);
  if (!m) return null;
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] ?? ''];
}

export function compareSemver(a: string | null | undefined, b: string | null | undefined): -1 | 0 | 1 {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return 0;
  if (pa[0] !== pb[0]) return pa[0] > pb[0] ? 1 : -1;
  if (pa[1] !== pb[1]) return pa[1] > pb[1] ? 1 : -1;
  if (pa[2] !== pb[2]) return pa[2] > pb[2] ? 1 : -1;
  if (!pa[3] && pb[3]) return 1;
  if (pa[3] && !pb[3]) return -1;
  if (pa[3] === pb[3]) return 0;
  return pa[3] > pb[3] ? 1 : -1;
}

export function sanitizeSiteKey(raw: string | null | undefined): string {
  if (!raw) return '';
  let input = raw.trim().toLowerCase();
  if (!input) return '';
  if (input.includes('://')) {
    try {
      input = new URL(input).hostname.toLowerCase();
    } catch {
      /* keep raw string */
    }
  } else {
    const slash = input.indexOf('/');
    if (slash >= 0) input = input.slice(0, slash);
    const colon = input.indexOf(':');
    if (colon >= 0) input = input.slice(0, colon);
  }
  const clean = input.replace(/[^a-z0-9.-]/g, '').replace(/^\.+|\.+$/g, '').slice(0, 120);
  if (!clean || !clean.includes('.')) {
    if (clean === 'localhost') return 'localhost';
    return '';
  }
  return clean;
}

export function isLoopbackHost(host: string | null | undefined): boolean {
  if (!host) return true;
  const h = host.trim().toLowerCase();
  if (!h) return true;
  if (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '::1' ||
    h === '0.0.0.0' ||
    h.endsWith('.localhost') ||
    h.endsWith('.local') ||
    h.endsWith('.test') ||
    h.endsWith('.invalid')
  ) {
    return true;
  }
  return false;
}

function normalizeVersion(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().replace(/^v/i, '');
  return parseSemver(cleaned) ? cleaned : '';
}

function sanitizeCommitSha(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim().toLowerCase();
  return /^[0-9a-f]{7,64}$/.test(cleaned) ? cleaned : '';
}

function sanitizeSessionId(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = raw.trim();
  return /^[A-Za-z0-9_-]{8,80}$/.test(cleaned) ? cleaned : '';
}

function sanitizeSource(raw: unknown): 'browser' | 'go' | 'rust' | 'cli' {
  if (raw === 'go' || raw === 'rust' || raw === 'cli') return raw;
  return 'browser';
}

function escXml(raw: string): string {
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

function corsHeaders(extra: Record<string, string> = {}): Headers {
  const h = new Headers({
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    ...extra,
  });
  return h;
}

async function fetchUpstreamLatestVersion(): Promise<string> {
  for (const url of [PKG_VERSION_URL, RELEASE_MANIFEST_URL]) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': 'weather-fx-pulse/1.0' },
      });
      if (!res.ok) continue;
      const data = (await res.json()) as { version?: unknown };
      const ver = normalizeVersion(data?.version);
      if (ver) return ver;
    } catch {
      /* fail soft to next source */
    }
  }
  return '';
}

async function getLatestVersion(env: Env, nowSec: number): Promise<string> {
  const fallback = normalizeVersion(env.DEFAULT_LATEST_VERSION) || FALLBACK_VERSION;
  try {
    const row = await env.DB.prepare('SELECT value, updated_at FROM meta WHERE key = ?')
      .bind('latest_version')
      .first<{ value: string; updated_at: number }>();

    const cachedVer = normalizeVersion(row?.value);
    if (cachedVer && row && nowSec - Number(row.updated_at) < LATEST_CACHE_TTL_SEC) {
      return cachedVer;
    }

    const fresh = await fetchUpstreamLatestVersion();
    const resolved = fresh || cachedVer || fallback;
    if (fresh) {
      await env.DB.prepare(
        'INSERT INTO meta (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      )
        .bind('latest_version', resolved, nowSec)
        .run();
    }
    return resolved;
  } catch {
    return fallback;
  }
}

async function buildPulseStats(
  env: Env,
  nowSec: number,
  hours = 24,
  cachedLatest?: string,
): Promise<PulseStats> {
  const latestVersion = cachedLatest || (await getLatestVersion(env, nowSec));
  const siteCutoff = nowSec - SITE_ACTIVE_SEC;
  const sessionCutoff = nowSec - SESSION_ACTIVE_SEC;
  const historyCutoff = nowSec - Math.max(1, Math.min(168, hours)) * 3600;

  const siteRowsRes = await env.DB.prepare('SELECT site_key, version FROM sites WHERE last_seen >= ?')
    .bind(siteCutoff)
    .all<{ site_key: string; version: string }>();
  const sessionRowsRes = await env.DB.prepare('SELECT session_id, version FROM sessions WHERE last_seen >= ?')
    .bind(sessionCutoff)
    .all<{ session_id: string; version: string }>();
  const historyRowsRes = await env.DB.prepare(
    'SELECT bucket_ts, sites_total, sites_uptodate, sites_outdated, sessions_total, sessions_uptodate, sessions_outdated FROM snapshots WHERE bucket_ts >= ? ORDER BY bucket_ts ASC LIMIT 672',
  )
    .bind(historyCutoff)
    .all<{
      bucket_ts: number;
      sites_total: number;
      sites_uptodate: number;
      sites_outdated: number;
      sessions_total: number;
      sessions_uptodate: number;
      sessions_outdated: number;
    }>();

  const versionMap = new Map<string, { sites: number; sessions: number; upToDate: boolean }>();
  const sitesCounts: PulseCountPair = { total: 0, upToDate: 0, outOfDate: 0 };
  for (const r of siteRowsRes.results ?? []) {
    const v = normalizeVersion(r.version) || r.version;
    const isCurrent = compareSemver(v, latestVersion) >= 0;
    sitesCounts.total += 1;
    if (isCurrent) sitesCounts.upToDate += 1;
    else sitesCounts.outOfDate += 1;
    const cur = versionMap.get(v) ?? { sites: 0, sessions: 0, upToDate: isCurrent };
    cur.sites += 1;
    versionMap.set(v, cur);
  }

  const sessionsCounts: PulseCountPair = { total: 0, upToDate: 0, outOfDate: 0 };
  for (const r of sessionRowsRes.results ?? []) {
    const v = normalizeVersion(r.version) || r.version;
    const isCurrent = compareSemver(v, latestVersion) >= 0;
    sessionsCounts.total += 1;
    if (isCurrent) sessionsCounts.upToDate += 1;
    else sessionsCounts.outOfDate += 1;
    const cur = versionMap.get(v) ?? { sites: 0, sessions: 0, upToDate: isCurrent };
    cur.sessions += 1;
    versionMap.set(v, cur);
  }

  const versions: PulseVersionBreakdown[] = [...versionMap.entries()]
    .map(([version, d]) => ({ version, sites: d.sites, sessions: d.sessions, upToDate: d.upToDate }))
    .sort((a, b) => compareSemver(b.version, a.version) || b.sites - a.sites || b.sessions - a.sessions);

  const history: PulseHistoryPoint[] = (historyRowsRes.results ?? []).map((h) => ({
    ts: Number(h.bucket_ts),
    sitesTotal: Number(h.sites_total),
    sitesUpToDate: Number(h.sites_uptodate),
    sitesOutOfDate: Number(h.sites_outdated),
    sessionsTotal: Number(h.sessions_total),
    sessionsUpToDate: Number(h.sessions_uptodate),
    sessionsOutOfDate: Number(h.sessions_outdated),
  }));

  return {
    latestVersion,
    updatedAt: nowSec,
    sites: sitesCounts,
    sessions: sessionsCounts,
    versions,
    history,
  };
}

export function renderFleetBadgeSvg(stats: PulseStats): string {
  const ver = `v${stats.latestVersion}`;
  const summary =
    stats.sites.outOfDate > 0 || stats.sessions.outOfDate > 0
      ? `${stats.sites.total} sites | ${stats.sessions.total} live | ${stats.sites.upToDate} ok / ${stats.sites.outOfDate} old`
      : `${stats.sites.total} sites | ${stats.sessions.total} live | ${stats.sites.upToDate} up to date`;

  const leftText = `Weather-FX ${ver}`;
  const leftW = Math.max(106, leftText.length * 7 + 22);
  const rightW = Math.max(140, summary.length * 6.4 + 22);
  const totalW = Math.round(leftW + rightW);
  const dotColor = stats.sites.outOfDate > 0 ? '#f59e0b' : '#10b981';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="22" role="img" aria-label="${escXml(leftText)}: ${escXml(summary)}">
  <linearGradient id="bg" x2="0" y2="100%">
    <stop offset="0" stop-color="#ffffff" stop-opacity="0.08"/>
    <stop offset="1" stop-opacity="0.12"/>
  </linearGradient>
  <clipPath id="r"><rect width="${totalW}" height="22" rx="5" fill="#fff"/></clipPath>
  <g clip-path="url(#r)">
    <rect width="${leftW}" height="22" fill="#0f172a"/>
    <rect x="${leftW}" width="${totalW - leftW}" height="22" fill="#1e293b"/>
    <rect width="${totalW}" height="22" fill="url(#bg)"/>
  </g>
  <circle cx="11" cy="11" r="3.5" fill="${dotColor}"/>
  <g fill="#f8fafc" font-family="ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace" font-size="11" font-weight="600">
    <text x="19" y="15">${escXml(leftText)}</text>
    <text x="${leftW + 10}" y="15" fill="${stats.sites.outOfDate > 0 ? '#fde68a' : '#a7f3d0'}">${escXml(summary)}</text>
  </g>
</svg>`;
}

export function renderFleetGraphSvg(stats: PulseStats, opts: GraphRenderOptions = {}): string {
  const isLight = opts.theme === 'light';
  const hours = Math.max(1, Math.min(168, opts.hours ?? 24));
  const W = 760;
  const H = 260;

  const bg = isLight ? '#f8fafc' : '#090e1a';
  const cardBg = isLight ? '#ffffff' : '#0f172a';
  const border = isLight ? '#cbd5e1' : '#1e293b';
  const fg = isLight ? '#0f172a' : '#f1f5f9';
  const muted = isLight ? '#475569' : '#94a3b8';
  const grid = isLight ? '#e2e8f0' : '#1e293b';
  const okColor = isLight ? '#059669' : '#10b981';
  const warnColor = isLight ? '#d97706' : '#f59e0b';
  const accent = isLight ? '#0284c7' : '#38bdf8';

  const kpis = [
    { label: 'LIVE SITES', value: String(stats.sites.total), color: accent },
    { label: 'CONCURRENT SESSIONS', value: String(stats.sessions.total), color: fg },
    { label: 'SITES UP TO DATE', value: String(stats.sites.upToDate), color: okColor },
    { label: 'SITES OUT OF DATE', value: String(stats.sites.outOfDate), color: stats.sites.outOfDate > 0 ? warnColor : muted },
  ];

  const kpiSvg = kpis
    .map((k, idx) => {
      const kx = 18 + idx * 184;
      return `<g transform="translate(${kx},48)">
        <rect width="172" height="44" rx="7" fill="${cardBg}" stroke="${border}" stroke-width="1"/>
        <text x="10" y="15" fill="${muted}" font-size="9" font-weight="700" letter-spacing="0.06em">${escXml(k.label)}</text>
        <text x="10" y="34" fill="${k.color}" font-size="18" font-weight="800">${escXml(k.value)}</text>
      </g>`;
    })
    .join('');

  const points: PulseHistoryPoint[] =
    stats.history.length >= 2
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

  const plotX = 48;
  const plotY = 108;
  const plotW = 690;
  const plotH = 100;

  let maxVal = 4;
  for (const p of points) {
    maxVal = Math.max(maxVal, p.sitesTotal, p.sessionsTotal, p.sitesUpToDate + p.sitesOutOfDate);
  }
  const yCeiling = Math.ceil(maxVal * 1.18);

  const mapX = (idx: number): number => {
    if (points.length <= 1) return plotX + plotW;
    return plotX + (idx / (points.length - 1)) * plotW;
  };
  const mapY = (val: number): number => plotY + plotH - (Math.max(0, val) / Math.max(1, yCeiling)) * plotH;

  const upCoords = points.map((p, i) => `${mapX(i).toFixed(1)},${mapY(p.sitesUpToDate).toFixed(1)}`);
  const outCoords = points.map((p, i) => `${mapX(i).toFixed(1)},${mapY(p.sitesOutOfDate).toFixed(1)}`);
  const sessCoords = points.map((p, i) => `${mapX(i).toFixed(1)},${mapY(p.sessionsTotal).toFixed(1)}`);

  const upArea = `M ${plotX.toFixed(1)},${(plotY + plotH).toFixed(1)} L ${upCoords.join(' L ')} L ${(plotX + plotW).toFixed(1)},${(plotY + plotH).toFixed(1)} Z`;

  const gridLines = [0, 0.5, 1]
    .map((frac) => {
      const y = (plotY + plotH * (1 - frac)).toFixed(1);
      const tick = Math.round(yCeiling * frac);
      return `<line x1="${plotX}" y1="${y}" x2="${plotX + plotW}" y2="${y}" stroke="${grid}" stroke-dasharray="3 3" stroke-width="1"/>
        <text x="${plotX - 6}" y="${Number(y) + 3}" text-anchor="end" fill="${muted}" font-size="9">${tick}</text>`;
    })
    .join('');

  const versionPills =
    stats.versions.length > 0
      ? stats.versions
          .slice(0, 6)
          .map((v) => `v${v.version}: ${v.sites} site${v.sites === 1 ? '' : 's'} / ${v.sessions} live (${v.upToDate ? 'current' : 'outdated'})`)
          .join('  |  ')
      : 'Waiting for first active check-in';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weather-FX Live Fleet Tracker">
  <rect width="${W}" height="${H}" rx="12" fill="${bg}" stroke="${border}" stroke-width="1.2"/>
  <g font-family="ui-sans-serif,system-ui,-apple-system,Segoe UI,Roboto,sans-serif">
    <circle cx="24" cy="24" r="5" fill="${okColor}"/>
    <text x="36" y="28" fill="${fg}" font-size="14" font-weight="800">Weather-FX Live Fleet Tracker</text>
    <text x="${W - 20}" y="28" text-anchor="end" fill="${muted}" font-size="11" font-family="ui-monospace,SFMono-Regular,Consolas,monospace">Latest v${escXml(stats.latestVersion)} | Window ${hours}h | Sessions ${stats.sessions.upToDate} ok / ${stats.sessions.outOfDate} old</text>
    ${kpiSvg}
    <rect x="${plotX}" y="${plotY}" width="${plotW}" height="${plotH}" rx="4" fill="${cardBg}" stroke="${border}" stroke-width="1"/>
    ${gridLines}
    <path d="${upArea}" fill="${okColor}" fill-opacity="0.14"/>
    <polyline fill="none" stroke="${okColor}" stroke-width="2" points="${upCoords.join(' ')}"/>
    <polyline fill="none" stroke="${warnColor}" stroke-width="2" points="${outCoords.join(' ')}"/>
    <polyline fill="none" stroke="${accent}" stroke-width="1.5" stroke-dasharray="4 3" points="${sessCoords.join(' ')}"/>
    <g transform="translate(${plotX},${plotY + plotH + 18})" font-size="10" fill="${muted}">
      <rect width="10" height="3" y="-4" fill="${okColor}"/><text x="14" y="0">Sites Up to Date</text>
      <rect x="118" width="10" height="3" y="-4" fill="${warnColor}"/><text x="132" y="0">Sites Out of Date</text>
      <line x1="242" y1="-2" x2="256" y2="-2" stroke="${accent}" stroke-width="2" stroke-dasharray="4 3"/><text x="261" y="0">Concurrent Sessions</text>
    </g>
    <text x="${plotX}" y="${H - 12}" fill="${muted}" font-size="10" font-family="ui-monospace,SFMono-Regular,Consolas,monospace">${escXml(versionPills)}</text>
  </g>
</svg>`;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    const nowSec = Math.floor(Date.now() / 1000);

    if (url.pathname === '/healthz') {
      return new Response('ok\n', { status: 200, headers: corsHeaders({ 'Content-Type': 'text/plain; charset=utf-8' }) });
    }

    if (url.pathname === '/api/checkin' && request.method === 'POST') {
      let body: Record<string, unknown> = {};
      try {
        const text = await request.text();
        if (text && text.length <= 8192) {
          const parsed = JSON.parse(text) as unknown;
          if (parsed && typeof parsed === 'object') body = parsed as Record<string, unknown>;
        }
      } catch {
        return new Response(JSON.stringify({ ok: false, error: 'invalid JSON body' }), {
          status: 400,
          headers: corsHeaders({ 'Content-Type': 'application/json; charset=utf-8' }),
        });
      }

      const originHeader = request.headers.get('Origin') || request.headers.get('Referer') || '';
      const siteKey = sanitizeSiteKey(typeof body['site'] === 'string' ? body['site'] : '') || sanitizeSiteKey(originHeader);
      const version = normalizeVersion(body['version']);
      const commitSha = sanitizeCommitSha(body['commitSha']);
      const source = sanitizeSource(body['source']);
      const sessionId = sanitizeSessionId(body['sessionId']);
      const latestVersion = await getLatestVersion(env, nowSec);

      if (siteKey && version && !isLoopbackHost(siteKey)) {
        await env.DB.prepare(
          `INSERT INTO sites (site_key, version, commit_sha, source, first_seen, last_seen)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(site_key) DO UPDATE SET
             version = excluded.version,
             commit_sha = CASE WHEN excluded.commit_sha != '' THEN excluded.commit_sha ELSE sites.commit_sha END,
             source = excluded.source,
             last_seen = excluded.last_seen`,
        )
          .bind(siteKey, version, commitSha, source, nowSec, nowSec)
          .run();

        if (sessionId) {
          await env.DB.prepare(
            `INSERT INTO sessions (session_id, site_key, version, last_seen)
             VALUES (?, ?, ?, ?)
             ON CONFLICT(session_id) DO UPDATE SET
               site_key = excluded.site_key,
               version = excluded.version,
               last_seen = excluded.last_seen`,
          )
            .bind(sessionId, siteKey, version, nowSec)
            .run();
        }

        await env.DB.prepare('DELETE FROM sessions WHERE last_seen < ?')
          .bind(nowSec - SESSION_PRUNE_SEC)
          .run();

        const stats = await buildPulseStats(env, nowSec, 24, latestVersion);
        const bucketTs = nowSec - (nowSec % BUCKET_SEC);
        await env.DB.prepare(
          `INSERT INTO snapshots (bucket_ts, latest_version, sites_total, sites_uptodate, sites_outdated, sessions_total, sessions_uptodate, sessions_outdated)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(bucket_ts) DO UPDATE SET
             latest_version = excluded.latest_version,
             sites_total = excluded.sites_total,
             sites_uptodate = excluded.sites_uptodate,
             sites_outdated = excluded.sites_outdated,
             sessions_total = excluded.sessions_total,
             sessions_uptodate = excluded.sessions_uptodate,
             sessions_outdated = excluded.sessions_outdated`,
        )
          .bind(
            bucketTs,
            latestVersion,
            stats.sites.total,
            stats.sites.upToDate,
            stats.sites.outOfDate,
            stats.sessions.total,
            stats.sessions.upToDate,
            stats.sessions.outOfDate,
          )
          .run();

        return new Response(JSON.stringify({ ok: true, recorded: true, ...stats }), {
          status: 200,
          headers: corsHeaders({
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
          }),
        });
      }

      const stats = await buildPulseStats(env, nowSec, 24, latestVersion);
      return new Response(JSON.stringify({ ok: true, recorded: false, ...stats }), {
        status: 200,
        headers: corsHeaders({
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        }),
      });
    }

    if (url.pathname === '/api/stats' && request.method === 'GET') {
      const hours = Number(url.searchParams.get('hours') ?? '24') || 24;
      const stats = await buildPulseStats(env, nowSec, hours);
      return new Response(JSON.stringify(stats), {
        status: 200,
        headers: corsHeaders({
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=30, s-maxage=30',
        }),
      });
    }

    if (url.pathname === '/graph.svg' && request.method === 'GET') {
      const hours = Number(url.searchParams.get('hours') ?? '24') || 24;
      const theme = url.searchParams.get('theme') === 'light' ? 'light' : 'dark';
      const stats = await buildPulseStats(env, nowSec, hours);
      const svg = renderFleetGraphSvg(stats, { theme, hours });
      return new Response(svg, {
        status: 200,
        headers: corsHeaders({
          'Content-Type': 'image/svg+xml; charset=utf-8',
          'Cache-Control': 'no-cache, max-age=60',
        }),
      });
    }

    if (url.pathname === '/badge.svg' && request.method === 'GET') {
      const stats = await buildPulseStats(env, nowSec, 24);
      const svg = renderFleetBadgeSvg(stats);
      return new Response(svg, {
        status: 200,
        headers: corsHeaders({
          'Content-Type': 'image/svg+xml; charset=utf-8',
          'Cache-Control': 'no-cache, max-age=60',
        }),
      });
    }

    return new Response(JSON.stringify({ ok: false, error: 'not found' }), {
      status: 404,
      headers: corsHeaders({ 'Content-Type': 'application/json; charset=utf-8' }),
    });
  },
};
