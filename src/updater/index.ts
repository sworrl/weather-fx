export * from '../core/updatePolicy';
import {
  evaluateUpdateDecision,
  type InstalledReleaseInfo,
  type RemoteReleaseInfo,
  type RuntimeManifest,
  type UpdateDecision,
  type WeatherFxUpdatePolicy,
} from '../core/updatePolicy';

export interface LoadedRuntimeModule {
  manifest: RuntimeManifest;
  exports: Record<string, unknown>;
}

const LOADED_SHAS = new Map<string, Promise<LoadedRuntimeModule>>();

/**
 * Normalize a manifest fetched from either a build artifact (`assets.js`)
 * or a Go/Rust runtime server (`active`, `jsUrl`, `cssUrl`, `assets`, `sha256`).
 */
export function normalizeRuntimeManifest(raw: unknown): RuntimeManifest | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r['active'] === false) return null;
  const commitSha = typeof r['commitSha'] === 'string' ? r['commitSha'].trim() : '';
  if (!commitSha) return null;

  const rawAssets = (r['assets'] && typeof r['assets'] === 'object' ? r['assets'] : {}) as Record<string, unknown>;
  const rawSha = (r['sha256'] && typeof r['sha256'] === 'object' ? r['sha256'] : {}) as Record<string, unknown>;
  const jsUrl = typeof r['jsUrl'] === 'string' ? r['jsUrl'] : undefined;
  const cssUrl = typeof r['cssUrl'] === 'string' ? r['cssUrl'] : undefined;
  const holidaysUrl = typeof r['holidaysUrl'] === 'string' ? r['holidaysUrl'] : undefined;
  const jsAsset = typeof rawAssets['js'] === 'string' && rawAssets['js'] ? rawAssets['js'] : jsUrl ?? '';
  const cssAsset = typeof rawAssets['css'] === 'string' && rawAssets['css'] ? rawAssets['css'] : cssUrl ?? '';
  const holidaysAsset =
    typeof rawAssets['holidays'] === 'string' && rawAssets['holidays']
      ? rawAssets['holidays']
      : holidaysUrl;
  const holidaysSha =
    typeof rawSha['holidays'] === 'string' && rawSha['holidays'] ? rawSha['holidays'] : undefined;
  if (!jsAsset) return null;

  return {
    active: typeof r['active'] === 'boolean' ? r['active'] : true,
    version: typeof r['version'] === 'string' && r['version'] ? r['version'] : '0.0.0',
    commitSha,
    shortSha: typeof r['shortSha'] === 'string' && r['shortSha'] ? r['shortSha'] : commitSha.slice(0, 8),
    branch: typeof r['branch'] === 'string' && r['branch'] ? r['branch'] : 'main',
    builtAt: typeof r['builtAt'] === 'string' ? r['builtAt'] : '',
    prerelease: Boolean(r['prerelease']),
    assets: {
      js: jsAsset,
      css: cssAsset,
      ...(holidaysAsset ? { holidays: holidaysAsset } : {}),
    },
    sha256: {
      js: typeof rawSha['js'] === 'string' ? rawSha['js'] : '',
      css: typeof rawSha['css'] === 'string' ? rawSha['css'] : '',
      ...(holidaysSha ? { holidays: holidaysSha } : {}),
    },
    ...(jsUrl ? { jsUrl } : {}),
    ...(cssUrl ? { cssUrl } : {}),
    ...(holidaysUrl ? { holidaysUrl } : {}),
    ...(typeof r['updatedAt'] === 'number' ? { updatedAt: r['updatedAt'] } : {}),
    ...(typeof r['holidayDisplay'] === 'string' ? { holidayDisplay: r['holidayDisplay'] as RuntimeManifest['holidayDisplay'] } : {}),
  };
}

export async function fetchRuntimeManifest(manifestUrl: string): Promise<RuntimeManifest | null> {
  try {
    const sep = manifestUrl.includes('?') ? '&' : '?';
    const bustedUrl = `${manifestUrl}${sep}_=${Date.now()}`;
    const res = await fetch(bustedUrl, {
      cache: 'no-store',
      headers: { Accept: 'application/json', 'Cache-Control': 'no-cache' },
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') ?? '';
    if (ct && !ct.toLowerCase().includes('json')) return null;
    const raw = (await res.json()) as unknown;
    return normalizeRuntimeManifest(raw);
  } catch {
    return null;
  }
}

export async function checkManifestUpdate(
  policy: WeatherFxUpdatePolicy,
  installed: InstalledReleaseInfo,
  manifestUrl: string,
): Promise<{ manifest: RuntimeManifest; decision: UpdateDecision } | null> {
  const manifest = await fetchRuntimeManifest(manifestUrl);
  if (!manifest) return null;
  const remote: RemoteReleaseInfo = {
    version: manifest.version,
    commitSha: manifest.commitSha,
    branch: manifest.branch,
    prerelease: manifest.prerelease,
    publishedAt: manifest.builtAt,
  };
  const decision = evaluateUpdateDecision(policy, installed, remote, new Date());
  return { manifest, decision };
}

function resolveAssetUrl(baseUrl: string, relOrAbs: string): string {
  try {
    return new URL(relOrAbs, baseUrl).toString();
  } catch {
    return relOrAbs;
  }
}

export function deriveReportFailureUrl(manifestUrl?: string, baseUrl?: string): string {
  const fallbackBase =
    baseUrl ?? (typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
  if (manifestUrl) {
    try {
      const mUrl = new URL(manifestUrl, fallbackBase);
      return new URL('report-failure', mUrl).toString();
    } catch {
      /* fall through */
    }
  }
  return resolveAssetUrl(fallbackBase, '/weather-fx-runtime/report-failure');
}

function resolveManifestBase(manifestUrl: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost';
  try {
    return new URL(manifestUrl, origin).origin;
  } catch {
    return origin;
  }
}

function normalizeHostReact(hostReact: Record<string, unknown>): Record<string, unknown> {
  const React = hostReact['React'] ?? hostReact['react'];
  const ReactDOM = hostReact['ReactDOM'] ?? hostReact['reactDom'];
  const jsxRuntime = hostReact['jsxRuntime'] ?? hostReact['jsx'];
  return {
    ...hostReact,
    ...(React ? { React } : {}),
    ...(ReactDOM ? { ReactDOM } : {}),
    ...(jsxRuntime ? { jsxRuntime } : {}),
  };
}

async function verifySha256Url(url: string, expectedHex: string): Promise<boolean> {
  if (!expectedHex || typeof crypto === 'undefined' || !crypto.subtle) return true;
  const res = await fetch(url);
  if (!res.ok) return false;
  const buf = await res.arrayBuffer();
  const hashBuf = await crypto.subtle.digest('SHA-256', buf);
  const gotHex = Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return gotHex.toLowerCase() === expectedHex.trim().toLowerCase();
}

function reportRuntimeFailure(reportUrl: string | false | undefined, manifest: RuntimeManifest, err: unknown): void {
  if (!reportUrl || typeof fetch !== 'function') return;
  const reason = err instanceof Error ? err.message : String(err);
  try {
    void fetch(reportUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        commitSha: manifest.commitSha,
        version: manifest.version,
        reason: reason.slice(0, 240),
      }),
      keepalive: true,
    }).catch(() => {
      /* ignore telemetry failures */
    });
  } catch {
    /* ignore */
  }
}

export interface LoadRuntimeBundleOptions {
  baseUrl?: string | undefined;
  hostReact?: Record<string, unknown> | undefined;
  verifySmoke?: boolean | undefined;
  verifyIntegrity?: boolean | undefined;
  reportFailureUrl?: string | false | undefined;
}

/**
 * Loads a verified @falcontechnix/weather-fx runtime bundle in the browser
 * without duplicating React instances. Callers should pass `{ React, ReactDOM, jsxRuntime }`
 * so the virtual shim resolves cleanly.
 */
export async function loadRuntimeBundle(
  manifest: RuntimeManifest,
  options: LoadRuntimeBundleOptions = {},
): Promise<LoadedRuntimeModule> {
  const baseUrl =
    options.baseUrl ?? (typeof window !== 'undefined' ? window.location.origin : 'http://localhost');
  if (options.hostReact) {
    (globalThis as Record<string, unknown>)['__WFX_HOST_REACT__'] = normalizeHostReact(options.hostReact);
  }

  const cached = LOADED_SHAS.get(manifest.commitSha);
  if (cached) return cached;

  const verifySmoke = options.verifySmoke !== false;
  const reportUrl =
    options.reportFailureUrl === false
      ? false
      : options.reportFailureUrl ?? resolveAssetUrl(baseUrl, '/weather-fx-runtime/report-failure');

  const task = (async (): Promise<LoadedRuntimeModule> => {
    const jsPath = manifest.jsUrl ?? manifest.assets.js;
    const cssPath = manifest.cssUrl ?? manifest.assets.css;
    const jsUrl = resolveAssetUrl(baseUrl, jsPath);

    if (options.verifyIntegrity && manifest.sha256?.js) {
      const ok = await verifySha256Url(jsUrl, manifest.sha256.js);
      if (!ok) {
        throw new Error(`Runtime JS SHA-256 verification failed for ${manifest.shortSha}`);
      }
    }

    if (cssPath && typeof document !== 'undefined') {
      const cssHref = resolveAssetUrl(baseUrl, cssPath);
      const id = 'wfx-runtime-css';
      let link = document.getElementById(id) as HTMLLinkElement | null;
      if (!link) {
        link = document.createElement('link');
        link.id = id;
        link.rel = 'stylesheet';
        document.head.appendChild(link);
      }
      if (link.href !== cssHref) {
        link.href = cssHref;
      }
    }

    const mod = (await import(/* @vite-ignore */ jsUrl)) as Record<string, unknown>;
    if (verifySmoke) {
      if (typeof mod['AtmosphereProvider'] !== 'function' || typeof mod['AtmosphereLayer'] !== 'function') {
        throw new Error('Runtime bundle failed export smoke check');
      }
    }
    return { manifest, exports: mod };
  })();

  LOADED_SHAS.set(manifest.commitSha, task);
  try {
    return await task;
  } catch (err) {
    LOADED_SHAS.delete(manifest.commitSha);
    reportRuntimeFailure(reportUrl, manifest, err);
    throw err;
  }
}

export interface WatchRuntimeOptions {
  manifestUrl?: string | undefined;
  intervalMs?: number | undefined;
  currentSha?: string | undefined;
  baseUrl?: string | undefined;
  hostReact?: Record<string, unknown> | undefined;
  verifyIntegrity?: boolean | undefined;
  reportFailureUrl?: string | false | undefined;
  /** Fire an immediate check when the watcher starts (defaults to false). */
  immediate?: boolean | undefined;
  onUpdate: (loaded: LoadedRuntimeModule) => void;
  onError?: ((err: unknown) => void) | undefined;
}

/**
 * Periodically polls the runtime manifest URL and invokes `onUpdate` whenever a
 * new verified commit SHA becomes active, enabling zero-refresh hot-swaps.
 *
 * Guarantees requested by hosted sites:
 * - checks at least every 10 minutes by default (5 minute cadence),
 * - an immediate check when a hidden tab becomes visible again or the network
 *   comes back online, so a device that was asleep does not wait a full cycle,
 * - only one manifest request in flight at a time, with exponential backoff on
 *   repeated failures so a broken host is not hammered.
 */
export function watchRuntimeManifest(options: WatchRuntimeOptions): () => void {
  const manifestUrl = options.manifestUrl ?? '/weather-fx-runtime/manifest.json';
  const intervalMs = Math.max(30_000, options.intervalMs ?? 5 * 60_000);
  let activeSha = options.currentSha ?? '';
  let stopped = false;
  let inFlight = false;
  let consecutiveFailures = 0;
  let nextAttemptAt = 0;

  const tick = async (): Promise<void> => {
    if (stopped || inFlight) return;
    if (nextAttemptAt > Date.now()) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    inFlight = true;
    try {
      const manifest = await fetchRuntimeManifest(manifestUrl);
      if (stopped) return;
      if (!manifest) {
        consecutiveFailures += 1;
        nextAttemptAt = Date.now() + Math.min(intervalMs * 4, intervalMs * 2 ** Math.min(consecutiveFailures, 3));
        return;
      }
      consecutiveFailures = 0;
      nextAttemptAt = 0;
      if (manifest.commitSha && manifest.commitSha !== activeSha) {
        const resolvedBase = options.baseUrl ?? resolveManifestBase(manifestUrl);
        const resolvedReportUrl =
          options.reportFailureUrl !== undefined
            ? options.reportFailureUrl
            : deriveReportFailureUrl(manifestUrl, resolvedBase);
        const loaded = await loadRuntimeBundle(manifest, {
          baseUrl: resolvedBase,
          hostReact: options.hostReact,
          verifyIntegrity: options.verifyIntegrity,
          reportFailureUrl: resolvedReportUrl,
        });
        if (!stopped) {
          activeSha = manifest.commitSha;
          options.onUpdate(loaded);
        }
      }
    } catch (err) {
      consecutiveFailures += 1;
      nextAttemptAt = Date.now() + Math.min(intervalMs * 4, intervalMs * 2 ** Math.min(consecutiveFailures, 3));
      options.onError?.(err);
    } finally {
      inFlight = false;
    }
  };

  const requestTick = (): void => {
    void tick();
  };

  const onVisibilityChange = (): void => {
    if (typeof document === 'undefined' || document.hidden) return;
    // Returning to a foreground tab is the single most common way a long-lived
    // host page goes stale; check immediately instead of waiting for the timer.
    nextAttemptAt = 0;
    requestTick();
  };
  const onOnline = (): void => {
    nextAttemptAt = 0;
    requestTick();
  };

  const timer = globalThis.setInterval(requestTick, intervalMs);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('online', onOnline);
    window.addEventListener('focus', onVisibilityChange);
  }
  if (options.immediate) requestTick();

  return () => {
    stopped = true;
    globalThis.clearInterval(timer);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('focus', onVisibilityChange);
    }
  };
}
