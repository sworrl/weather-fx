#!/usr/bin/env node
// SPDX-License-Identifier: AGPL-3.0-only

import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';

const VALID_BACKENDS = new Set(['go', 'rust', 'static']);
const VALID_MODES = new Set([
  'off',
  'notify',
  'auto-patch',
  'auto-minor',
  'auto-major',
  'auto-latest',
  'pinned',
]);
const VALID_TRIGGERS = new Set(['both', 'webhook', 'poll', 'manual']);
const VALID_CHANNELS = new Set(['main', 'stable', 'beta', 'custom']);
const VALID_HOLIDAYS = new Set(['ephemeral', 'pill', 'both', 'off']);
const VALID_PROXIES = new Set(['caddy', 'nginx', 'none']);

function parseCliArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const cur = argv[i];
    if (!cur?.startsWith('--')) continue;
    const eq = cur.indexOf('=');
    if (eq !== -1) {
      args[cur.slice(2, eq)] = cur.slice(eq + 1);
      continue;
    }
    const key = cur.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) {
      args[key] = 'true';
    } else {
      args[key] = next;
      i++;
    }
  }
  return args;
}

async function promptChoice(rl, label, validSet, fallback) {
  const opts = Array.from(validSet).join(' | ');
  while (true) {
    const raw = (await rl.question(`${label} [${opts}] (${fallback}): `)).trim().toLowerCase();
    const val = raw || fallback;
    if (validSet.has(val)) return val;
    console.log(`Invalid choice "${val}". Valid options: ${opts}`);
  }
}

async function promptText(rl, label, fallback) {
  const raw = (await rl.question(`${label} (${fallback}): `)).trim();
  return raw || fallback;
}

function buildPolicyJson(cfg) {
  return JSON.stringify(
    {
      enabled: cfg.mode !== 'off',
      mode: cfg.mode,
      trigger: cfg.trigger,
      channel: cfg.channel,
      branch: 'main',
      pollIntervalMinutes: cfg.pollIntervalMinutes,
      pinnedRef: cfg.pinnedRef || '',
      allowPrerelease: cfg.channel === 'beta',
      requireVerifiedChecksum: true,
      autoRollback: true,
      maintenanceWindow: {
        enabled: false,
        startHourUtc: 2,
        endHourUtc: 6,
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      },
      holidayDisplay: cfg.holidayDisplay,
      repo: cfg.repo,
    },
    null,
    2,
  );
}

function buildEnvExample(cfg) {
  return [
    '# Weather-FX by Falcon Technix updater environment configuration',
    '# Copy to /etc/weather-fx.env (chmod 0640) before starting the service.',
    `WEATHER_FX_LISTEN_ADDR=${cfg.listenAddr}`,
    `WEATHER_FX_DATA_DIR=/var/lib/weather-fx`,
    `WEATHER_FX_REPO=${cfg.repo}`,
    `WEATHER_FX_POLICY_FILE=/etc/weather-fx/policy.json`,
    `WEATHER_FX_WEBHOOK_SECRET=${cfg.webhookSecret}`,
    `WEATHER_FX_ADMIN_TOKEN=${cfg.adminToken}`,
    '# Optional direct manifest URL (bypasses GitHub API rate limits) and notification webhook:',
    'WEATHER_FX_MANIFEST_URL=',
    'WEATHER_FX_NOTIFY_WEBHOOK=',
    '# Required only if your source repository is private:',
    'WEATHER_FX_GITHUB_TOKEN=',
    '',
  ].join('\n');
}

function buildBackendScaffold(cfg) {
  if (cfg.backend === 'go') {
    return {
      'weatherfx_mount.go.example': `package main

import (
\t"context"
\t"log"
\t"net/http"
\t"os"

\tweatherfx "github.com/sworrl/weather-fx/backends/go"
)

func mountWeatherFx(ctx context.Context, mux *http.ServeMux) *weatherfx.Manager {
\tmgr, err := weatherfx.NewManager(weatherfx.Config{
\t\tDataDir:       os.Getenv("WEATHER_FX_DATA_DIR"),
\t\tRepo:          "${cfg.repo}",
\t\tGitHubToken:   os.Getenv("WEATHER_FX_GITHUB_TOKEN"),
\t\tWebhookSecret: os.Getenv("WEATHER_FX_WEBHOOK_SECRET"),
\t})
\tif err != nil {
\t\tlog.Fatal(err)
\t}
\tmgr.RegisterRoutes(mux, os.Getenv("WEATHER_FX_ADMIN_TOKEN"))
\tgo mgr.StartPoller(ctx)
\treturn mgr
}
`,
      'weather-fx-updater.service': `[Unit]
Description=Weather-FX by Falcon Technix Updater (Go)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
EnvironmentFile=/etc/weather-fx.env
ExecStart=/usr/local/bin/weather-fx-server
Restart=on-failure
RestartSec=5
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=/var/lib/weather-fx

[Install]
WantedBy=multi-user.target
`,
    };
  }

  if (cfg.backend === 'rust') {
    return {
      'weatherfx_mount.rs.example': `use std::path::PathBuf;
use std::sync::Arc;
use weather_fx_updater::{build_router, ManagerConfig, WeatherFxManager};

pub async fn weather_fx_router() -> axum::Router {
    let mgr = Arc::new(
        WeatherFxManager::new(ManagerConfig {
            data_dir: PathBuf::from(
                std::env::var("WEATHER_FX_DATA_DIR").unwrap_or_else(|_| "/var/lib/weather-fx".into()),
            ),
            repo: Some("${cfg.repo}".to_string()),
            github_api_base: None,
            github_token: std::env::var("WEATHER_FX_GITHUB_TOKEN").ok(),
            webhook_secret: std::env::var("WEATHER_FX_WEBHOOK_SECRET").ok(),
            default_policy: None,
        })
        .expect("weather-fx manager init"),
    );

    let _poller = mgr.clone().spawn_poller();
    build_router(mgr, std::env::var("WEATHER_FX_ADMIN_TOKEN").ok())
}
`,
      'weather-fx-updater.service': `[Unit]
Description=Weather-FX by Falcon Technix Updater (Rust)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
EnvironmentFile=/etc/weather-fx.env
ExecStart=/usr/local/bin/weather-fx-updater
Restart=on-failure
RestartSec=5
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
ReadWritePaths=/var/lib/weather-fx

[Install]
WantedBy=multi-user.target
`,
    };
  }

  return {
    'update-weather-fx.sh': `#!/usr/bin/env bash
set -euo pipefail
source /etc/weather-fx.env
npx --yes @falcontechnix/weather-fx weather-fx-update \\
  --apply \\
  --repo "\${WEATHER_FX_REPO}" \\
  --out /var/www/html/${cfg.domain.replace(/[^a-zA-Z0-9.-]/g, '')}/weather-fx-runtime \\
  --policy /etc/weather-fx/policy.json
`,
    'weather-fx-updater.service': `[Unit]
Description=Weather-FX Static Runtime Puller

[Service]
Type=oneshot
ExecStart=/usr/local/bin/update-weather-fx.sh
`,
    'weather-fx-updater.timer': `[Unit]
Description=Periodic Weather-FX Runtime Check

[Timer]
OnBootSec=2min
OnUnitActiveSec=${cfg.pollIntervalMinutes}m

[Install]
WantedBy=timers.target
`,
  };
}

function buildProxySnippet(cfg) {
  if (cfg.proxy === 'caddy') {
    return {
      'Caddyfile.weather-fx': `# Include inside the ${cfg.domain} server block in /etc/caddy/Caddyfile
handle /weather-fx-runtime/* {
\treverse_proxy ${cfg.listenAddr}
}

handle /webhooks/weather-fx {
\treverse_proxy ${cfg.listenAddr}
}
`,
    };
  }
  if (cfg.proxy === 'nginx') {
    return {
      'nginx-weather-fx.conf': `# Include inside the ${cfg.domain} nginx server {} block
location /weather-fx-runtime/ {
    proxy_pass http://${cfg.listenAddr};
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}

location = /webhooks/weather-fx {
    proxy_pass http://${cfg.listenAddr};
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
}
`,
    };
  }
  return {};
}

function buildFrontendRuntimeLoader(cfg) {
  return `// SPDX-License-Identifier: AGPL-3.0-only
import * as React from 'react';
import * as ReactDOM from 'react-dom';
import * as jsxRuntime from 'react/jsx-runtime';
import * as BundledWeatherFx from '@falcontechnix/weather-fx';
import type { HolidayDisplayMode } from '@falcontechnix/weather-fx';

export type WeatherFxModule = typeof BundledWeatherFx;

export interface LoadedWeatherFx {
  mod: WeatherFxModule;
  holidayDisplay: HolidayDisplayMode;
  version: string;
}

const REGISTRY_KEY = '__WFX_HOST_REACT__';

function reportFailure(commitSha: string, version: string, reason: string): void {
  try {
    void fetch('/weather-fx-runtime/report-failure', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commitSha, version, reason: reason.slice(0, 240) }),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* ignore */
  }
}

export async function loadWeatherFxRuntime(): Promise<LoadedWeatherFx> {
  const g = globalThis as Record<string, unknown>;
  g[REGISTRY_KEY] = { React, ReactDOM, jsxRuntime };

  let manifestCommitSha = '';
  let manifestVersion = 'runtime';
  try {
    const res = await fetch('/weather-fx-runtime/manifest.json', { cache: 'no-store' });
    if (!res.ok) {
      return {
        mod: BundledWeatherFx,
        holidayDisplay: '${cfg.holidayDisplay}',
        version: 'bundled',
      };
    }
    const manifest = (await res.json()) as {
      active?: boolean;
      jsUrl?: string;
      cssUrl?: string;
      assets?: { js?: string; css?: string };
      holidayDisplay?: HolidayDisplayMode;
      version?: string;
      commitSha?: string;
    };
    manifestCommitSha = manifest.commitSha ?? '';
    manifestVersion = manifest.version ?? 'runtime';
    const holidayDisplay: HolidayDisplayMode = manifest.holidayDisplay ?? '${cfg.holidayDisplay}';
    const jsTarget = manifest.jsUrl ?? manifest.assets?.js;
    const cssTarget = manifest.cssUrl ?? manifest.assets?.css;
    if (manifest.active === false || !jsTarget) {
      return { mod: BundledWeatherFx, holidayDisplay, version: 'bundled' };
    }
    if (cssTarget && typeof document !== 'undefined') {
      const id = 'wfx-runtime-css';
      let link = document.getElementById(id) as HTMLLinkElement | null;
      if (!link) {
        link = document.createElement('link');
        link.id = id;
        link.rel = 'stylesheet';
        document.head.appendChild(link);
      }
      if (link.href !== cssTarget) link.href = cssTarget;
    }
    const loaded = (await import(/* @vite-ignore */ jsTarget)) as WeatherFxModule;
    if (
      typeof loaded?.AtmosphereProvider !== 'function' ||
      typeof loaded?.AtmosphereLayer !== 'function'
    ) {
      throw new Error('Runtime bundle failed export smoke check');
    }
    return { mod: loaded, holidayDisplay, version: manifestVersion };
  } catch (err) {
    if (manifestCommitSha) {
      reportFailure(
        manifestCommitSha,
        manifestVersion,
        err instanceof Error ? err.message : String(err),
      );
    }
    return {
      mod: BundledWeatherFx,
      holidayDisplay: '${cfg.holidayDisplay}',
      version: 'bundled',
    };
  }
}
`;
}

function buildChecklist(cfg, outDir) {
  const buildStep =
    cfg.backend === 'go'
      ? `Download pre-built \`weather-fx-server-linux-amd64\` (or \`arm64\`) from GitHub Releases (verify via \`sidecars.sha256\`), or build from source:\n   \`cd backends/go && GOOS=linux GOARCH=amd64 go build -o weather-fx-server ./cmd/weather-fx-server\``
      : cfg.backend === 'rust'
        ? `Build Rust sidecar binary:\n   \`cd backends/rust && cargo build --release\``
        : `Copy \`update-weather-fx.sh\` to \`/usr/local/bin/update-weather-fx.sh\` (\`chmod +x\`) and enable \`weather-fx-updater.timer\`.`;

  return `# Weather-FX Deployment Bundle (${cfg.domain})

Generated directory: \`${outDir}\`
Backend runtime: \`${cfg.backend}\`
Source repository: \`${cfg.repo}\`
Update policy: \`mode=${cfg.mode}\`, \`trigger=${cfg.trigger}\`, \`channel=${cfg.channel}\`, \`holidayDisplay=${cfg.holidayDisplay}\`

## Setup Steps

1. Copy \`policy.json\` to \`/etc/weather-fx/policy.json\`.
2. Review \`weather-fx.env.example\`, install it at \`/etc/weather-fx.env\` (\`chmod 0640\`), and add a GitHub PAT if pointing at a private fork.
3. ${buildStep}
4. Install \`weather-fx-updater.service\` into \`/etc/systemd/system/\` and run \`systemctl enable --now weather-fx-updater\`.
5. Include the generated reverse-proxy config (${cfg.proxy}) in your web server configuration and reload it.
6. In GitHub repo settings -> Webhooks, add \`https://${cfg.domain}/webhooks/weather-fx\` with content type \`application/json\`, secret matching \`WEATHER_FX_WEBHOOK_SECRET\`, subscribing to \`release\` and \`workflow_run\` events. Alternatively (recommended for fleets) set the \`WEATHER_FX_PUSH_TARGETS\` repository secret so the release workflow signs and posts the same event to every site. Polling every ${cfg.pollIntervalMinutes} minute(s) remains the fallback channel.
`;
}

async function main() {
  const cli = parseCliArgs(process.argv.slice(2));
  const nonInteractive = cli['non-interactive'] === 'true' || !stdin.isTTY;

  let cfg;
  if (nonInteractive) {
    const backend = String(cli.backend ?? 'go').toLowerCase();
    const mode = String(cli.mode ?? 'auto-latest').toLowerCase();
    const trigger = String(cli.trigger ?? 'both').toLowerCase();
    const channel = String(cli.channel ?? 'main').toLowerCase();
    const holidayDisplay = String(cli.holiday ?? 'ephemeral').toLowerCase();
    const proxy = String(cli.proxy ?? 'caddy').toLowerCase();

    if (!VALID_BACKENDS.has(backend)) throw new Error(`Invalid --backend: ${backend}`);
    if (!VALID_MODES.has(mode)) throw new Error(`Invalid --mode: ${mode}`);
    if (!VALID_TRIGGERS.has(trigger)) throw new Error(`Invalid --trigger: ${trigger}`);
    if (!VALID_CHANNELS.has(channel)) throw new Error(`Invalid --channel: ${channel}`);
    if (!VALID_HOLIDAYS.has(holidayDisplay)) throw new Error(`Invalid --holiday: ${holidayDisplay}`);
    if (!VALID_PROXIES.has(proxy)) throw new Error(`Invalid --proxy: ${proxy}`);

    cfg = {
      target: resolve(cli.target ?? '.'),
      domain: String(cli.domain ?? 'example.com'),
      backend,
      repo: String(cli.repo ?? 'sworrl/weather-fx'),
      mode,
      trigger,
      channel,
      pollIntervalMinutes: Math.max(1, Number(cli.poll ?? 10) || 10),
      pinnedRef: String(cli.pinned ?? ''),
      holidayDisplay,
      proxy,
      listenAddr: String(cli.listen ?? '127.0.0.1:8095'),
      webhookSecret: randomBytes(32).toString('hex'),
      adminToken: randomBytes(24).toString('hex'),
    };
  } else {
    const rl = createInterface({ input: stdin, output: stdout });
    try {
      console.log('Weather-FX by Falcon Technix — Interactive Deployment Generator\n');
      const targetRaw = await promptText(rl, 'Target site directory', '.');
      const domain = await promptText(rl, 'Site domain', 'example.com');
      const backend = await promptChoice(rl, 'Backend runtime', VALID_BACKENDS, 'go');
      const repo = await promptText(rl, 'Source GitHub repo', 'sworrl/weather-fx');
      const mode = await promptChoice(rl, 'Auto-update policy mode', VALID_MODES, 'auto-latest');
      const trigger = await promptChoice(rl, 'Update trigger', VALID_TRIGGERS, 'both');
      const channel = await promptChoice(rl, 'Release channel', VALID_CHANNELS, 'main');
      const pollStr = await promptText(rl, 'Poll interval (minutes, 10 keeps every host within one CI cycle)', '10');
      const pinnedRef = mode === 'pinned' ? await promptText(rl, 'Pinned tag or SHA', '') : '';
      const holidayDisplay = await promptChoice(rl, 'Holiday display mode', VALID_HOLIDAYS, 'ephemeral');
      const proxy = await promptChoice(rl, 'Reverse proxy snippet', VALID_PROXIES, 'caddy');
      const listenAddr = await promptText(rl, 'Sidecar listen addr', '127.0.0.1:8095');

      cfg = {
        target: resolve(targetRaw),
        domain,
        backend,
        repo,
        mode,
        trigger,
        channel,
        pollIntervalMinutes: Math.max(1, Number(pollStr) || 30),
        pinnedRef,
        holidayDisplay,
        proxy,
        listenAddr,
        webhookSecret: randomBytes(32).toString('hex'),
        adminToken: randomBytes(24).toString('hex'),
      };
    } finally {
      rl.close();
    }
  }

  const outDir = resolve(cfg.target, 'weather-fx-deploy');
  mkdirSync(outDir, { recursive: true });

  const files = {
    'policy.json': buildPolicyJson(cfg) + '\n',
    'weather-fx.env.example': buildEnvExample(cfg),
    'weatherFxRuntime.ts': buildFrontendRuntimeLoader(cfg),
    'DEPLOY-CHECKLIST.md': buildChecklist(cfg, outDir),
    ...buildBackendScaffold(cfg),
    ...buildProxySnippet(cfg),
  };

  for (const [name, content] of Object.entries(files)) {
    writeFileSync(resolve(outDir, name), content, 'utf8');
  }

  console.log(`Generated Weather-FX deployment bundle (${cfg.backend}) at: ${outDir}`);
  console.log(`Files: ${Object.keys(files).join(', ')}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
