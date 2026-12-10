#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only
//
// CI push channel for Weather-FX runtime releases.
//
// The pull channel (each host polling `latest-runtime` every <=10 minutes) is the
// guaranteed path. This script adds the low-latency push path: after the release
// workflow publishes a runtime, it posts a signed "release" event to every site's
// `/webhooks/weather-fx` endpoint so the site's updater applies immediately.
//
// Configuration lives in the repository secret `WEATHER_FX_PUSH_TARGETS`, a JSON
// array (or object map) of:
//
//   [
//     { "name": "falcontechnix", "url": "https://www.falcontechnix.com/webhooks/weather-fx", "secret": "<site WEATHER_FX_WEBHOOK_SECRET>" },
//     { "name": "jordanbanana", "url": "https://jordanbanana.falcontechnix.com/webhooks/weather-fx", "secret": "<site WEATHER_FX_WEBHOOK_SECRET>" }
//   ]
//
// The site receiver verifies `X-Hub-Signature-256: sha256=<hmac-sha256 hex of body>`
// and `X-GitHub-Event: release`, then runs its normal check-and-apply flow.
// When the secret is unset the step is a no-op, so forks and dry installs never fail.

import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const TARGETS_ENV = 'WEATHER_FX_PUSH_TARGETS';
const TIMEOUT_MS = 12_000;
const RETRY_ATTEMPTS = 3;
const RETRY_DELAY_MS = 5_000;

// Status codes that indicate the edge (Cloudflare challenges, origin blips,
// load balancer 502s) rather than a misconfiguration on our side. These are
// retried and, if they persist, logged as warnings without failing the step:
// the hosts' <=10 minute polling is the guaranteed channel anyway.
function isEdgeBlock(status) {
  return status === 0 || status === 403 || status === 429 || status >= 500;
}

function readPackageVersion() {
  try {
    const pkg = JSON.parse(readFileSync(resolve(process.cwd(), 'package.json'), 'utf8'));
    return typeof pkg.version === 'string' ? pkg.version : '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function normalizeTargets(raw) {
  if (!raw || !raw.trim()) return [];
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`${TARGETS_ENV} is not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
  }

  const entries = Array.isArray(parsed)
    ? parsed.map((value, index) => ({ name: `target-${index + 1}`, value }))
    : parsed && typeof parsed === 'object'
      ? Object.entries(parsed).map(([name, value]) => ({ name, value }))
      : [];

  const targets = [];
  for (const { name, value } of entries) {
    const target = typeof value === 'string' ? { url: value } : value;
    if (!target || typeof target !== 'object') continue;
    const url = typeof target.url === 'string' ? target.url.trim() : '';
    if (!url) continue;
    let parsedUrl;
    try {
      parsedUrl = new URL(url);
    } catch {
      throw new Error(`${TARGETS_ENV} entry ${name} has an invalid url: ${url}`);
    }
    if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
      throw new Error(`${TARGETS_ENV} entry ${name} must use http(s): ${url}`);
    }
    targets.push({
      name,
      url: parsedUrl.toString(),
      secret: typeof target.secret === 'string' ? target.secret : '',
    });
  }
  return targets;
}

function buildBody({ version, commitSha, repo, tag }) {
  return JSON.stringify({
    action: 'published',
    release: {
      tag_name: tag,
      name: `Weather-FX ${version}`,
      prerelease: false,
      draft: false,
    },
    repository: { full_name: repo },
    sender: { login: 'github-actions[bot]' },
    // Convenience fields for non-GitHub receivers (including our own backends).
    event: 'release',
    version,
    commitSha,
    publishedAt: new Date().toISOString(),
  });
}

async function postTarget(target, body) {
  const headers = {
    'Content-Type': 'application/json',
    'User-Agent': 'weather-fx-ci-broadcast',
    'X-GitHub-Event': 'release',
    'X-GitHub-Delivery': randomUUID(),
  };
  if (target.secret) {
    headers['X-Hub-Signature-256'] =
      'sha256=' + createHmac('sha256', target.secret).update(body).digest('hex');
  }
  const res = await fetch(target.url, {
    method: 'POST',
    headers,
    body,
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  let detail = '';
  try {
    const text = (await res.text()).slice(0, 300);
    if (text) detail = ` ${text.replace(/\s+/g, ' ').trim()}`;
  } catch {
    /* body is best-effort */
  }
  return { ok: res.ok, status: res.status, detail };
}

async function main() {
  const raw = process.env[TARGETS_ENV] ?? '';
  let targets;
  try {
    targets = normalizeTargets(raw);
  } catch (err) {
    console.error(`[weather-fx] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }

  if (targets.length === 0) {
    console.log(`[weather-fx] ${TARGETS_ENV} not configured; relying on <=10 minute polling.`);
    return;
  }

  const version = process.env.WEATHER_FX_VERSION || readPackageVersion();
  const commitSha = process.env.GITHUB_SHA || process.env.WEATHER_FX_COMMIT_SHA || '';
  const repo = process.env.GITHUB_REPOSITORY || 'sworrl/weather-fx';
  const tag = process.env.WEATHER_FX_TAG || 'latest-runtime';
  const body = buildBody({ version, commitSha, repo, tag });

  console.log(`[weather-fx] broadcasting v${version} (${commitSha.slice(0, 8) || 'unknown'}) to ${targets.length} target(s)`);
  const results = await Promise.all(
    targets.map(async (target) => {
      for (let attempt = 1; attempt <= RETRY_ATTEMPTS; attempt++) {
        try {
          const result = await postTarget(target, body);
          const suffix = result.ok
            ? 'accepted'
            : result.status === 401
              ? 'rejected: signature/secret mismatch (hard failure)'
              : `rejected HTTP ${result.status}${result.detail}`;
          console.log(`[weather-fx] ${target.name} (attempt ${attempt}): ${suffix}`);
          if (result.ok) return 'accepted';
          if (!isEdgeBlock(result.status)) return 'hard-failure';
          if (attempt < RETRY_ATTEMPTS) {
            console.warn(`[weather-fx] ${target.name}: edge block, retrying in ${RETRY_DELAY_MS / 1000}s`);
            await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
          } else {
            console.warn(`[weather-fx] ${target.name}: edge block persisted after ${RETRY_ATTEMPTS} attempts; polling fallback covers this site.`);
            return 'edge-blocked';
          }
        } catch (err) {
          console.warn(
            `[weather-fx] ${target.name} (attempt ${attempt}): push failed (${err instanceof Error ? err.message : String(err)})`,
          );
          if (attempt === RETRY_ATTEMPTS) return 'edge-blocked';
          await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
        }
      }
      return 'edge-blocked';
    }),
  );

  const hardFailures = results.filter((r) => r === 'hard-failure').length;
  const edgeBlocked = results.filter((r) => r === 'edge-blocked').length;
  if (hardFailures > 0) {
    // A 401 means the site secret drifted from WEATHER_FX_PUSH_TARGETS; that is
    // a real configuration error the operator must fix, so fail loudly.
    console.error(`[weather-fx] ${hardFailures}/${targets.length} push target(s) rejected authentication; check WEATHER_FX_PUSH_TARGETS.`);
    process.exit(1);
  }
  if (edgeBlocked > 0) {
    console.warn(`[weather-fx] ${edgeBlocked}/${targets.length} push target(s) edge-blocked; polling fallback remains active.`);
    return;
  }
  console.log('[weather-fx] all push targets accepted the update flag.');
}

main().catch((err) => {
  console.error(`[weather-fx] broadcast crashed: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
