// SPDX-License-Identifier: AGPL-3.0-only

export const DEFAULT_FLEET_PULSE_URL = 'https://weather-fx-pulse.falcontechnix.com';

export interface FleetPulseCounts {
  total: number;
  upToDate: number;
  outOfDate: number;
}

export interface FleetPulseVersionRow {
  version: string;
  sites: number;
  sessions: number;
  upToDate: boolean;
}

export interface FleetPulseStats {
  latestVersion: string;
  updatedAt: number;
  sites: FleetPulseCounts;
  sessions: FleetPulseCounts;
  versions?: FleetPulseVersionRow[] | undefined;
}

export interface FleetCheckinOptions {
  pulseUrl?: string | undefined;
  version: string;
  site?: string | undefined;
  commitSha?: string | undefined;
  source?: 'browser' | 'go' | 'rust' | 'cli' | undefined;
  sessionId?: string | undefined;
}

let inMemoryTabSessionId = '';

export function getOrCreateTabSessionId(): string {
  if (inMemoryTabSessionId) return inMemoryTabSessionId;
  if (typeof crypto !== 'undefined') {
    if (typeof crypto.randomUUID === 'function') {
      inMemoryTabSessionId = crypto.randomUUID();
      return inMemoryTabSessionId;
    }
    if (typeof crypto.getRandomValues === 'function') {
      const buf = new Uint8Array(16);
      crypto.getRandomValues(buf);
      inMemoryTabSessionId = Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
      return inMemoryTabSessionId;
    }
  }
  const ts = Date.now().toString(36);
  const perf = typeof performance !== 'undefined' ? Math.round(performance.now() * 1000).toString(36) : '0';
  inMemoryTabSessionId = `wfx-${ts}-${perf}`;
  return inMemoryTabSessionId;
}

export function normalizePulseBaseUrl(raw?: string | undefined): string {
  const trimmed = (raw ?? DEFAULT_FLEET_PULSE_URL).trim().replace(/\/+$/, '');
  if (!trimmed || trimmed === 'off' || trimmed === 'none') return '';
  return trimmed;
}

export function formatFleetSummary(stats: FleetPulseStats | null | undefined): string {
  if (!stats) return '';
  const base = `${stats.sites.total} ${stats.sites.total === 1 ? 'site' : 'sites'} · ${stats.sessions.total} live`;
  if (stats.sites.outOfDate > 0 || stats.sessions.outOfDate > 0) {
    return `${base} (${stats.sites.upToDate} ok, ${stats.sites.outOfDate} old)`;
  }
  return base;
}

export async function sendFleetCheckin(opts: FleetCheckinOptions): Promise<FleetPulseStats | null> {
  if (typeof fetch !== 'function') return null;
  const base = normalizePulseBaseUrl(opts.pulseUrl);
  if (!base) return null;

  const site =
    opts.site ??
    (typeof window !== 'undefined' && window.location ? window.location.hostname : '');
  if (!site) return null;

  const sessionId = opts.sessionId ?? getOrCreateTabSessionId();
  const payload = {
    site,
    sessionId,
    version: opts.version,
    commitSha: opts.commitSha ?? '',
    source: opts.source ?? 'browser',
  };

  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer =
      controller && typeof setTimeout === 'function'
        ? setTimeout(() => controller.abort(), 5000)
        : null;
    try {
      const res = await fetch(`${base}/api/checkin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        ...(controller ? { signal: controller.signal } : {}),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as Partial<FleetPulseStats> | null;
      if (!data || !data.sites || !data.sessions || typeof data.latestVersion !== 'string') {
        return null;
      }
      return {
        latestVersion: data.latestVersion,
        updatedAt: typeof data.updatedAt === 'number' ? data.updatedAt : Math.floor(Date.now() / 1000),
        sites: {
          total: Number(data.sites.total) || 0,
          upToDate: Number(data.sites.upToDate) || 0,
          outOfDate: Number(data.sites.outOfDate) || 0,
        },
        sessions: {
          total: Number(data.sessions.total) || 0,
          upToDate: Number(data.sessions.upToDate) || 0,
          outOfDate: Number(data.sessions.outOfDate) || 0,
        },
        versions: Array.isArray(data.versions) ? data.versions : undefined,
      };
    } finally {
      if (timer !== null && typeof clearTimeout === 'function') clearTimeout(timer);
    }
  } catch {
    return null;
  }
}
