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
  const jsAsset = typeof rawAssets['js'] === 'string' && rawAssets['js'] ? rawAssets['js'] : jsUrl ?? '';
  const cssAsset = typeof rawAssets['css'] === 'string' && rawAssets['css'] ? rawAssets['css'] : cssUrl ?? '';
  if (!jsAsset) return null;

  return {
    active: typeof r['active'] === 'boolean' ? r['active'] : true,
    version: typeof r['version'] === 'string' && r['version'] ? r['version'] : '0.0.0',
    commitSha,
    shortSha: typeof r['shortSha'] === 'string' && r['shortSha'] ? r['shortSha'] : commitSha.slice(0, 8),
    branch: typeof r['branch'] === 'string' && r['branch'] ? r['branch'] : 'main',
    builtAt: typeof r['builtAt'] === 'string' ? r['builtAt'] : '',
    prerelease: Boolean(r['prerelease']),
    assets: { js: jsAsset, css: cssAsset },
    sha256: {
      js: typeof rawSha['js'] === 'string' ? rawSha['js'] : '',
      css: typeof rawSha['css'] === 'string' ? rawSha['css'] : '',
    },
    ...(jsUrl ? { jsUrl } : {}),
    ...(cssUrl ? { cssUrl } : {}),
    ...(typeof r['updatedAt'] === 'number' ? { updatedAt: r['updatedAt'] } : {}),
    ...(typeof r['holidayDisplay'] === 'string' ? { holidayDisplay: r['holidayDisplay'] as RuntimeManifest['holidayDisplay'] } : {}),
  };
}

export async function fetchRuntimeManifest(manifestUrl: string): Promise<RuntimeManifest | null> {
  try {
    const res = await fetch(manifestUrl, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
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
  onUpdate: (loaded: LoadedRuntimeModule) => void;
  onError?: ((err: unknown) => void) | undefined;
}

/**
 * Periodically polls the runtime manifest URL while the tab is visible and invokes
 * `onUpdate` whenever a new verified commit SHA becomes active, enabling zero-refresh hot-swaps.
 */
export function watchRuntimeManifest(options: WatchRuntimeOptions): () => void {
  const manifestUrl = options.manifestUrl ?? '/weather-fx-runtime/manifest.json';
  const intervalMs = Math.max(15_000, options.intervalMs ?? 5 * 60_000);
  let activeSha = options.currentSha ?? '';
  let stopped = false;

  const tick = async () => {
    if (stopped) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    try {
      const manifest = await fetchRuntimeManifest(manifestUrl);
      if (!manifest || stopped) return;
      if (manifest.commitSha && manifest.commitSha !== activeSha) {
        const loaded = await loadRuntimeBundle(manifest, {
          baseUrl: options.baseUrl,
          hostReact: options.hostReact,
          verifyIntegrity: options.verifyIntegrity,
          reportFailureUrl: options.reportFailureUrl,
        });
        if (!stopped) {
          activeSha = manifest.commitSha;
          options.onUpdate(loaded);
        }
      }
    } catch (err) {
      options.onError?.(err);
    }
  };

  const timer = globalThis.setInterval(() => {
    void tick();
  }, intervalMs);

  return () => {
    stopped = true;
    globalThis.clearInterval(timer);
  };
}
