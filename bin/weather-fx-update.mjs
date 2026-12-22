#!/usr/bin/env node
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import {
  DEFAULT_UPDATE_POLICY,
  evaluateUpdateDecision,
  normalizeUpdatePolicy,
} from '../dist/updater.js';

function parseArgs(argv) {
  const args = { check: false, apply: false, json: false, rollback: false, ssh: false, noPulse: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--check') args.check = true;
    else if (k === '--apply') args.apply = true;
    else if (k === '--json') args.json = true;
    else if (k === '--rollback') args.rollback = true;
    else if (k === '--ssh') args.ssh = true;
    else if (k === '--no-pulse') args.noPulse = true;
    else if (k === '--policy' && argv[i + 1]) args.policyPath = argv[++i];
    else if (k === '--manifest-url' && argv[i + 1]) args.manifestUrl = argv[++i];
    else if (k === '--repo' && argv[i + 1]) args.repo = argv[++i];
    else if (k === '--out' && argv[i + 1]) args.outDir = argv[++i];
    else if (k === '--api-base' && argv[i + 1]) args.apiBase = argv[++i];
    else if (k === '--download-base' && argv[i + 1]) args.downloadBase = argv[++i];
    else if (k === '--base-path' && argv[i + 1]) args.basePath = argv[++i];
    else if (k === '--pulse-url' && argv[i + 1]) args.pulseUrl = argv[++i];
    else if (k === '--site-host' && argv[i + 1]) args.siteHost = argv[++i];
  }
  return args;
}

function normalizeBasePath(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed === '/') return '/weather-fx-runtime';
  const withLead = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLead.replace(/\/+$/, '') || '/weather-fx-runtime';
}

async function sendCliPulseCheckin({ pulseUrl, siteHost, version, commitSha }) {
  if (!pulseUrl || !siteHost || !version) return;
  try {
    const endpoint = pulseUrl.replace(/\/+$/, '').endsWith('/api/checkin')
      ? pulseUrl.replace(/\/+$/, '')
      : `${pulseUrl.replace(/\/+$/, '')}/api/checkin`;
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 4000) : null;
    try {
      await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          site: siteHost,
          version,
          commitSha: commitSha || '',
          source: 'cli',
        }),
        ...(controller ? { signal: controller.signal } : {}),
      });
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch {
    /* best-effort checkin */
  }
}

function sha256Hex(buf) {
  return createHash('sha256').update(buf).digest('hex');
}

function isValidSha(s) {
  return typeof s === 'string' && /^[a-f0-9]{7,64}$/i.test(s.trim());
}

function writeAtomic(filePath, content) {
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(tmp, content);
  renameSync(tmp, filePath);
}

function writeServedManifest(outDir, st, policy, basePath = '/weather-fx-runtime') {
  const sha = st.activeSha;
  const bp = normalizeBasePath(basePath);
  const holidaysReady = existsSync(join(outDir, 'holidays'));
  const manifest = {
    active: Boolean(sha),
    version: st.activeVersion || '0.0.0',
    commitSha: sha || '',
    shortSha: (sha || '').slice(0, 8),
    holidayDisplay: policy.holidayDisplay,
    updatedAt: st.lastUpdateAt || Math.floor(Date.now() / 1000),
    assets: {
      js: sha ? `${bp}/${sha}/weather-fx-runtime.js` : '',
      css: sha ? `${bp}/${sha}/weather-fx-runtime.css` : '',
      ...(holidaysReady ? { holidays: `${bp}/holidays` } : {}),
    },
    sha256: {
      js: st.activeJsSha256 || '',
      css: st.activeCssSha256 || '',
      ...(st.activeHolidaysSha256 ? { holidays: st.activeHolidaysSha256 } : {}),
    },
    ...(sha
      ? {
          jsUrl: `${bp}/${sha}/weather-fx-runtime.js`,
          cssUrl: `${bp}/${sha}/weather-fx-runtime.css`,
        }
      : {}),
    ...(holidaysReady ? { holidaysUrl: `${bp}/holidays` } : {}),
  };
  writeAtomic(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
}

async function syncHolidayAssets(outDir, manifest, assetMap, dlHeaders, policy, currentSha) {
  const holAsset = assetMap?.['weather-fx-holidays.tar.gz'];
  if (!holAsset || !manifest.assets?.holidays) return { synced: false, sha256: currentSha || '' };
  const wantSha = String(manifest.sha256?.holidays || '').toLowerCase();
  const holidaysDir = join(outDir, 'holidays');
  if (wantSha && currentSha && wantSha === currentSha.toLowerCase() && existsSync(holidaysDir)) {
    return { synced: false, sha256: currentSha };
  }
  const holRes = await fetch(holAsset.browser_download_url || holAsset.url, { headers: dlHeaders });
  if (!holRes.ok) return { synced: false, sha256: currentSha || '' };
  const holBuf = Buffer.from(await holRes.arrayBuffer());
  if (holBuf.length < 128) return { synced: false, sha256: currentSha || '' };
  const gotSha = sha256Hex(holBuf);
  if (policy.requireVerifiedChecksum && wantSha && gotSha.toLowerCase() !== wantSha) {
    throw new Error('Holiday sprites SHA-256 checksum mismatch.');
  }
  const ts = Date.now();
  const stageDir = join(outDir, `.staging-holidays-${ts}`);
  const tgzPath = join(stageDir, 'holidays.tar.gz');
  mkdirSync(stageDir, { recursive: true });
  try {
    writeFileSync(tgzPath, holBuf);
    execSync(`tar -xzf "${tgzPath}" -C "${stageDir}"`, { stdio: 'ignore' });
    const extracted = join(stageDir, 'holidays');
    if (existsSync(extracted)) {
      if (existsSync(holidaysDir)) rmSync(holidaysDir, { recursive: true, force: true });
      renameSync(extracted, holidaysDir);
      return { synced: true, sha256: gotSha };
    }
  } finally {
    if (existsSync(stageDir)) rmSync(stageDir, { recursive: true, force: true });
  }
  return { synced: false, sha256: currentSha || '' };
}

function pruneStaticReleases(outDir, keepA, keepB, maxKeep = 5) {
  const entries = readdirSync(outDir, { withFileTypes: true });
  const dirs = [];
  for (const e of entries) {
    if (!e.isDirectory() || e.name.startsWith('.staging-') || e.name === keepA || e.name === keepB) {
      continue;
    }
    if (!isValidSha(e.name)) continue;
    const p = join(outDir, e.name);
    dirs.push({ path: p, mtime: statSync(p).mtimeMs });
  }
  dirs.sort((a, b) => b.mtime - a.mtime);
  const extras = Math.max(0, maxKeep - 2);
  for (const d of dirs.slice(extras)) {
    rmSync(d.path, { recursive: true, force: true });
  }
}

const args = parseArgs(process.argv.slice(2));
const policyRaw =
  args.policyPath && existsSync(args.policyPath)
    ? JSON.parse(readFileSync(args.policyPath, 'utf8'))
    : DEFAULT_UPDATE_POLICY;
const policy = normalizeUpdatePolicy({
  ...policyRaw,
  ...(args.repo ? { repo: args.repo } : {}),
  ...(args.manifestUrl ? { manifestUrl: args.manifestUrl } : {}),
});

const apiBase = (
  args.apiBase ||
  process.env.WEATHER_FX_GITHUB_API_URL ||
  'https://api.github.com'
).replace(/\/+$/, '');
const downloadBase = (
  args.downloadBase ||
  process.env.WEATHER_FX_GITHUB_DOWNLOAD_URL ||
  'https://github.com'
).replace(/\/+$/, '');
const basePath = normalizeBasePath(args.basePath || process.env.WEATHER_FX_BASE_PATH || '/weather-fx-runtime');
const rawPulse = args.noPulse
  ? ''
  : (args.pulseUrl || process.env.WEATHER_FX_PULSE_URL || 'https://weather-fx-pulse.falcontechnix.com').trim();
const pulseUrl = rawPulse === 'off' || rawPulse === 'none' ? '' : rawPulse;
const siteHost = (args.siteHost || process.env.WEATHER_FX_SITE_HOST || '').trim();
const token = process.env.WEATHER_FX_GITHUB_TOKEN || process.env.GITHUB_TOKEN || '';
const baseHeaders = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'weather-fx-updater',
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
};

// Static asset directory mode (--out <dir>)
if (args.outDir) {
  const outDir = resolve(args.outDir);
  mkdirSync(outDir, { recursive: true });
  const statePath = join(outDir, 'state.json');
  const state = existsSync(statePath)
    ? JSON.parse(readFileSync(statePath, 'utf8'))
    : {
        activeSha: '',
        activeVersion: '',
        activeJsSha256: '',
        activeCssSha256: '',
        activeHolidaysSha256: '',
        previousSha: '',
        previousVersion: '',
        previousJsSha256: '',
        previousCssSha256: '',
        etag: '',
        lastUpdateAt: 0,
      };

  if (args.rollback) {
    if (!state.previousSha || !existsSync(join(outDir, state.previousSha, 'weather-fx-runtime.js'))) {
      console.error('No previous static release available for rollback.');
      process.exit(1);
    }
    const next = {
      ...state,
      activeSha: state.previousSha,
      activeVersion: state.previousVersion,
      activeJsSha256: state.previousJsSha256 || '',
      activeCssSha256: state.previousCssSha256 || '',
      previousSha: state.activeSha,
      previousVersion: state.activeVersion,
      previousJsSha256: state.activeJsSha256 || '',
      previousCssSha256: state.activeCssSha256 || '',
      lastUpdateAt: Math.floor(Date.now() / 1000),
    };
    writeServedManifest(outDir, next, policy, basePath);
    writeAtomic(statePath, JSON.stringify(next, null, 2) + '\n');
    const out = { ok: true, rolledBack: true, activeSha: next.activeSha, activeVersion: next.activeVersion };
    if (args.json) writeFileSync(process.stdout.fd, JSON.stringify(out, null, 2) + '\n');
    else console.log(`Rolled back to ${next.activeVersion} (${next.activeSha.slice(0, 8)})`);
    process.exit(0);
  }

  let manifest = null;
  let assetMap = null;
  let notModified = false;
  let nextEtag = state.etag || '';

  const directUrl = args.manifestUrl || policy.manifestUrl;
  if (directUrl) {
    const reqHeaders = { Accept: 'application/json', ...(state.etag ? { 'If-None-Match': state.etag } : {}) };
    const res = await fetch(directUrl, { headers: reqHeaders });
    if (res.status === 304) {
      notModified = true;
    } else if (res.ok) {
      nextEtag = res.headers.get('etag') || nextEtag;
      manifest = await res.json();
      const base = directUrl.replace(/[^/]+$/, '');
      assetMap = {
        'weather-fx-runtime.js': { url: new URL(manifest.assets?.js || 'weather-fx-runtime.js', base).toString() },
        'weather-fx-runtime.css': { url: new URL(manifest.assets?.css || 'weather-fx-runtime.css', base).toString() },
        ...(manifest.assets?.holidays
          ? {
              'weather-fx-holidays.tar.gz': {
                url: new URL(manifest.assets.holidays, base).toString(),
              },
            }
          : {}),
      };
    }
  } else {
    const [owner, repoName] = policy.repo.split('/');
    let tag = 'latest-runtime';
    if (policy.mode === 'pinned' && policy.pinnedRef && !isValidSha(policy.pinnedRef)) {
      tag = policy.pinnedRef;
    } else if (
      policy.channel === 'stable' ||
      policy.mode === 'auto-patch' ||
      policy.mode === 'auto-minor' ||
      policy.mode === 'auto-major'
    ) {
      const listRes = await fetch(`${apiBase}/repos/${owner}/${repoName}/releases?per_page=15`, {
        headers: baseHeaders,
      });
      if (listRes.ok) {
        const rels = await listRes.json();
        for (const r of rels) {
          if (r.draft || r.tag_name === 'latest-runtime') continue;
          if (r.prerelease && !policy.allowPrerelease && policy.channel !== 'beta') continue;
          tag = r.tag_name;
          break;
        }
      }
    }

    const relHeaders = { ...baseHeaders, ...(state.etag ? { 'If-None-Match': state.etag } : {}) };
    try {
      const relRes = await fetch(`${apiBase}/repos/${owner}/${repoName}/releases/tags/${encodeURIComponent(tag)}`, {
        headers: relHeaders,
      });
      if (relRes.status === 304) {
        notModified = true;
      } else if (relRes.ok) {
        nextEtag = relRes.headers.get('etag') || nextEtag;
        const rel = await relRes.json();
        assetMap = Object.fromEntries((rel.assets || []).map((a) => [a.name, a]));
        const mAsset = assetMap['manifest.json'];
        if (mAsset) {
          const mUrl = mAsset.browser_download_url || mAsset.url;
          const mRes = await fetch(mUrl, { headers: { ...baseHeaders, Accept: 'application/octet-stream' } });
          if (mRes.ok) manifest = await mRes.json();
        }
      }
    } catch {
      /* fall through to quota-free direct CDN fallback */
    }

    if (!notModified && !manifest && downloadBase) {
      const cdnManifestUrl = `${downloadBase}/${owner}/${repoName}/releases/download/${encodeURIComponent(tag)}/manifest.json`;
      try {
        const cdnHeaders = {
          Accept: 'application/octet-stream',
          'User-Agent': 'weather-fx-updater',
          ...(state.etag ? { 'If-None-Match': state.etag } : {}),
        };
        const cdnRes = await fetch(cdnManifestUrl, { headers: cdnHeaders });
        if (cdnRes.status === 304) {
          notModified = true;
        } else if (cdnRes.ok) {
          nextEtag = cdnRes.headers.get('etag') || nextEtag;
          manifest = await cdnRes.json();
          const jsUrl = new URL('weather-fx-runtime.js', cdnManifestUrl).toString();
          const cssUrl = new URL('weather-fx-runtime.css', cdnManifestUrl).toString();
          assetMap = {
            'weather-fx-runtime.js': { url: jsUrl, browser_download_url: jsUrl },
            'weather-fx-runtime.css': { url: cssUrl, browser_download_url: cssUrl },
            ...(manifest.assets?.holidays
              ? {
                  'weather-fx-holidays.tar.gz': {
                    url: new URL('weather-fx-holidays.tar.gz', cdnManifestUrl).toString(),
                    browser_download_url: new URL('weather-fx-holidays.tar.gz', cdnManifestUrl).toString(),
                  },
                }
              : {}),
          };
        }
      } catch {
        /* report failure below */
      }
    }
  }

  if (notModified) {
    if (siteHost && state.activeVersion) {
      await sendCliPulseCheckin({ pulseUrl, siteHost, version: state.activeVersion, commitSha: state.activeSha });
    }
    const out = { ok: true, hasUpdate: false, applied: false, reason: 'not modified (ETag 304)' };
    if (args.json) writeFileSync(process.stdout.fd, JSON.stringify(out, null, 2) + '\n');
    else console.log('hasUpdate=false shouldApply=false reason="not modified (ETag 304)"');
    process.exit(0);
  }

  if (!manifest || !isValidSha(manifest.commitSha)) {
    console.error('Failed to query valid remote runtime manifest.');
    process.exit(2);
  }

  const installed = { version: state.activeVersion || '0.0.0', commitSha: state.activeSha || '' };
  const remote = {
    version: manifest.version,
    commitSha: manifest.commitSha,
    branch: manifest.branch,
    prerelease: manifest.prerelease,
  };
  const decision = evaluateUpdateDecision(policy, installed, remote, new Date());
  const out = { policy, installed, remote, decision, applied: false };

  const dlHeaders = directUrl ? {} : { ...baseHeaders, Accept: 'application/octet-stream' };
  const holidayWantSha = String(manifest.sha256?.holidays || '').toLowerCase();
  const holidayOutOfDate = Boolean(
    manifest.assets?.holidays &&
      ((holidayWantSha && holidayWantSha !== String(state.activeHolidaysSha256 || '').toLowerCase()) ||
        !existsSync(join(outDir, 'holidays'))),
  );

  if (args.apply && decision.shouldApply) {
    const jsAsset = assetMap?.['weather-fx-runtime.js'];
    const cssAsset = assetMap?.['weather-fx-runtime.css'];
    if (!jsAsset || !cssAsset) {
      console.error('Release is missing weather-fx-runtime.js or .css');
      process.exit(2);
    }
    const [jsRes, cssRes] = await Promise.all([
      fetch(jsAsset.browser_download_url || jsAsset.url, { headers: dlHeaders }),
      fetch(cssAsset.browser_download_url || cssAsset.url, { headers: dlHeaders }),
    ]);
    if (!jsRes.ok || !cssRes.ok) {
      console.error('Failed downloading runtime assets.');
      process.exit(2);
    }
    const jsBuf = Buffer.from(await jsRes.arrayBuffer());
    const cssBuf = Buffer.from(await cssRes.arrayBuffer());
    if (jsBuf.length < 128 || cssBuf.length < 32) {
      console.error('Downloaded runtime asset failed minimum size check.');
      process.exit(2);
    }

    const gotJs = sha256Hex(jsBuf);
    const gotCss = sha256Hex(cssBuf);
    if (policy.requireVerifiedChecksum) {
      const wantJs = manifest.sha256?.js || '';
      const wantCss = manifest.sha256?.css || '';
      if (!wantJs || !wantCss) {
        console.error('Manifest missing required sha256 checksums.');
        process.exit(2);
      }
      if (gotJs.toLowerCase() !== wantJs.toLowerCase() || gotCss.toLowerCase() !== wantCss.toLowerCase()) {
        console.error('SHA-256 checksum mismatch.');
        process.exit(2);
      }
    }

    const shaKey = manifest.commitSha.trim().toLowerCase();
    const stageDir = join(outDir, `.staging-${shaKey}-${Date.now()}`);
    const targetDir = join(outDir, shaKey);
    mkdirSync(stageDir, { recursive: true });
    writeFileSync(join(stageDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    writeFileSync(join(stageDir, 'weather-fx-runtime.js'), jsBuf);
    writeFileSync(join(stageDir, 'weather-fx-runtime.css'), cssBuf);
    if (existsSync(targetDir)) rmSync(targetDir, { recursive: true, force: true });
    renameSync(stageDir, targetDir);

    const holSync = await syncHolidayAssets(outDir, manifest, assetMap, dlHeaders, policy, state.activeHolidaysSha256);

    const next = {
      activeSha: shaKey,
      activeVersion: manifest.version,
      activeJsSha256: gotJs,
      activeCssSha256: gotCss,
      activeHolidaysSha256: holSync.sha256 || state.activeHolidaysSha256 || '',
      previousSha: state.activeSha && state.activeSha !== shaKey ? state.activeSha : state.previousSha,
      previousVersion: state.activeSha && state.activeSha !== shaKey ? state.activeVersion : state.previousVersion,
      previousJsSha256: state.activeSha && state.activeSha !== shaKey ? state.activeJsSha256 : state.previousJsSha256,
      previousCssSha256: state.activeSha && state.activeSha !== shaKey ? state.activeCssSha256 : state.previousCssSha256,
      etag: nextEtag,
      lastUpdateAt: Math.floor(Date.now() / 1000),
    };
    writeServedManifest(outDir, next, policy, basePath);
    writeAtomic(statePath, JSON.stringify(next, null, 2) + '\n');
    pruneStaticReleases(outDir, next.activeSha, next.previousSha, 5);
    out.applied = true;
    out.holidaysSynced = holSync.synced;
    if (siteHost) {
      await sendCliPulseCheckin({ pulseUrl, siteHost, version: next.activeVersion, commitSha: next.activeSha });
    }
  } else if (args.apply && holidayOutOfDate) {
    const holSync = await syncHolidayAssets(outDir, manifest, assetMap, dlHeaders, policy, state.activeHolidaysSha256);
    if (holSync.synced) {
      const next = {
        ...state,
        activeHolidaysSha256: holSync.sha256,
        etag: nextEtag || state.etag,
        lastUpdateAt: Math.floor(Date.now() / 1000),
      };
      writeServedManifest(outDir, next, policy, basePath);
      writeAtomic(statePath, JSON.stringify(next, null, 2) + '\n');
      out.holidaysSynced = true;
    } else if (nextEtag && nextEtag !== state.etag) {
      writeAtomic(statePath, JSON.stringify({ ...state, etag: nextEtag }, null, 2) + '\n');
    }
  } else if (nextEtag && nextEtag !== state.etag) {
    writeAtomic(statePath, JSON.stringify({ ...state, etag: nextEtag }, null, 2) + '\n');
  }

  if (args.json) writeFileSync(process.stdout.fd, JSON.stringify(out, null, 2) + '\n');
  else console.log(`hasUpdate=${decision.hasUpdate} shouldApply=${decision.shouldApply} applied=${out.applied} reason="${decision.reason}"`);
  process.exit(0);
}

// npm package install mode (no --out)
let installed = { version: '0.0.0', commitSha: '' };
const pkgPath = resolve(process.cwd(), 'package.json');
if (existsSync(pkgPath)) {
  try {
    const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
    const lockPath = resolve(process.cwd(), 'package-lock.json');
    let sha = '';
    if (existsSync(lockPath)) {
      const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
      const entry = lock.packages?.['node_modules/@falcontechnix/weather-fx'];
      if (entry?.resolved) {
        const m = /#([a-f0-9]{7,40})$/i.exec(entry.resolved);
        if (m) sha = m[1];
      }
      if (entry?.version) installed.version = entry.version;
    }
    if (!installed.version || installed.version === '0.0.0') {
      installed.version = pkg.dependencies?.['@falcontechnix/weather-fx'] ?? '0.0.0';
    }
    installed.commitSha = sha;
  } catch {
    /* keep defaults */
  }
}

let remote = null;
if (args.manifestUrl || policy.manifestUrl) {
  const res = await fetch(args.manifestUrl || policy.manifestUrl);
  if (res.ok) {
    const m = await res.json();
    remote = { version: m.version, commitSha: m.commitSha, branch: m.branch, prerelease: m.prerelease };
  }
} else {
  const [owner, repoName] = policy.repo.split('/');
  try {
    const relRes = await fetch(`${apiBase}/repos/${owner}/${repoName}/releases/tags/latest-runtime`, {
      headers: baseHeaders,
    });
    if (relRes.ok) {
      const rel = await relRes.json();
      const manifestAsset = rel.assets?.find((a) => a.name === 'manifest.json');
      if (manifestAsset) {
        const mRes = await fetch(manifestAsset.browser_download_url || manifestAsset.url, {
          headers: { ...baseHeaders, Accept: 'application/octet-stream' },
        });
        if (mRes.ok) {
          const m = await mRes.json();
          remote = { version: m.version, commitSha: m.commitSha, branch: m.branch, prerelease: m.prerelease };
        }
      }
    }
  } catch {
    /* fall through to CDN fallback */
  }
  if (!remote && downloadBase) {
    try {
      const cdnRes = await fetch(
        `${downloadBase}/${owner}/${repoName}/releases/download/latest-runtime/manifest.json`,
        { headers: { Accept: 'application/octet-stream', 'User-Agent': 'weather-fx-updater' } },
      );
      if (cdnRes.ok) {
        const m = await cdnRes.json();
        remote = { version: m.version, commitSha: m.commitSha, branch: m.branch, prerelease: m.prerelease };
      }
    } catch {
      /* fall through to commit lookup */
    }
  }
  if (!remote) {
    try {
      const branchRes = await fetch(
        `${apiBase}/repos/${owner}/${repoName}/commits/${encodeURIComponent(policy.branch)}`,
        { headers: baseHeaders },
      );
      if (branchRes.ok) {
        const commit = await branchRes.json();
        remote = { version: installed.version || '1.0.0', commitSha: commit.sha, branch: policy.branch };
      }
    } catch {
      /* handled below */
    }
  }
}

if (!remote) {
  console.error('Failed to query remote weather-fx version.');
  process.exit(2);
}

const decision = evaluateUpdateDecision(policy, installed, remote, new Date());
const result = { policy, installed, remote, decision };

if (args.apply && decision.shouldApply) {
  const ref = policy.mode === 'pinned' && policy.pinnedRef ? policy.pinnedRef : remote.commitSha || policy.branch;
  const spec = args.ssh ? `git+ssh://git@github.com/${policy.repo}.git#${ref}` : `github:${policy.repo}#${ref}`;
  execSync(`npm install --no-audit --no-fund ${spec}`, {
    cwd: process.cwd(),
    stdio: 'inherit',
  });
  result.applied = true;
}

if (args.json) {
  writeFileSync(process.stdout.fd, JSON.stringify(result, null, 2) + '\n');
} else {
  console.log(`hasUpdate=${decision.hasUpdate} shouldApply=${decision.shouldApply} reason="${decision.reason}"`);
}
