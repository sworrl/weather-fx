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

export async function fetchRuntimeManifest(manifestUrl: string): Promise<RuntimeManifest | null> {
  try {
    const res = await fetch(manifestUrl, {
      cache: 'no-store',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as RuntimeManifest;
    if (!data || !data.commitSha || !data.assets?.js) return null;
    return data;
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

/**
 * Loads a verified @falcontechnix/weather-fx runtime bundle in the browser
 * without duplicating React instances. Callers should pass their React,
 * ReactDOM, and jsxRuntime objects so the virtual shim resolves cleanly.
 */
export async function loadRuntimeBundle(
  manifest: RuntimeManifest,
  options: {
    baseUrl?: string;
    hostReact?: Record<string, unknown>;
  } = {},
): Promise<LoadedRuntimeModule> {
  const baseUrl = options.baseUrl ?? window.location.origin;
  if (options.hostReact) {
    (globalThis as Record<string, unknown>)['__WFX_HOST_REACT__'] = options.hostReact;
  }

  const cached = LOADED_SHAS.get(manifest.commitSha);
  if (cached) return cached;

  const task = (async (): Promise<LoadedRuntimeModule> => {
    if (manifest.assets.css && typeof document !== 'undefined') {
      const cssHref = resolveAssetUrl(baseUrl, manifest.assets.css);
      const linkId = `wfx-runtime-css-${manifest.shortSha || manifest.commitSha.slice(0, 8)}`;
      if (!document.getElementById(linkId)) {
        const link = document.createElement('link');
        link.id = linkId;
        link.rel = 'stylesheet';
        link.href = cssHref;
        document.head.appendChild(link);
      }
    }

    const jsUrl = resolveAssetUrl(baseUrl, manifest.assets.js);
    const mod = (await import(/* @vite-ignore */ jsUrl)) as Record<string, unknown>;
    return { manifest, exports: mod };
  })();

  LOADED_SHAS.set(manifest.commitSha, task);
  try {
    return await task;
  } catch (err) {
    LOADED_SHAS.delete(manifest.commitSha);
    throw err;
  }
}
