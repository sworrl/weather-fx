#!/usr/bin/env node
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  DEFAULT_UPDATE_POLICY,
  evaluateUpdateDecision,
  normalizeUpdatePolicy,
} from '../dist/updater.js';

function parseArgs(argv) {
  const args = { check: false, apply: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--check') args.check = true;
    else if (k === '--apply') args.apply = true;
    else if (k === '--json') args.json = true;
    else if (k === '--policy' && argv[i + 1]) args.policyPath = argv[++i];
    else if (k === '--manifest-url' && argv[i + 1]) args.manifestUrl = argv[++i];
    else if (k === '--repo' && argv[i + 1]) args.repo = argv[++i];
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const policyRaw =
  args.policyPath && existsSync(args.policyPath)
    ? JSON.parse(readFileSync(args.policyPath, 'utf8'))
    : DEFAULT_UPDATE_POLICY;
const policy = normalizeUpdatePolicy({
  ...policyRaw,
  ...(args.repo ? { repo: args.repo } : {}),
});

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
const token = process.env.WEATHER_FX_GITHUB_TOKEN || process.env.GITHUB_TOKEN || '';
const headers = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'weather-fx-updater',
  ...(token ? { Authorization: `Bearer ${token}` } : {}),
};

if (args.manifestUrl) {
  const res = await fetch(args.manifestUrl);
  if (res.ok) {
    const m = await res.json();
    remote = { version: m.version, commitSha: m.commitSha, branch: m.branch, prerelease: m.prerelease };
  }
} else {
  const [owner, repoName] = policy.repo.split('/');
  const relRes = await fetch(`https://api.github.com/repos/${owner}/${repoName}/releases/tags/latest-runtime`, { headers });
  if (relRes.ok) {
    const rel = await relRes.json();
    const manifestAsset = rel.assets?.find((a) => a.name === 'manifest.json');
    if (manifestAsset) {
      const mRes = await fetch(manifestAsset.url, {
        headers: { ...headers, Accept: 'application/octet-stream' },
      });
      if (mRes.ok) {
        const m = await mRes.json();
        remote = { version: m.version, commitSha: m.commitSha, branch: m.branch, prerelease: m.prerelease };
      }
    }
  }
  if (!remote) {
    const branchRes = await fetch(`https://api.github.com/repos/${owner}/${repoName}/commits/${encodeURIComponent(policy.branch)}`, { headers });
    if (branchRes.ok) {
      const commit = await branchRes.json();
      remote = { version: installed.version || '1.0.0', commitSha: commit.sha, branch: policy.branch };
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
  execSync(`npm install --no-audit --no-fund git+ssh://git@github.com/${policy.repo}.git#${ref}`, {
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
