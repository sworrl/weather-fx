import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const OUT_DIR = resolve(ROOT, 'dist', 'runtime');

mkdirSync(OUT_DIR, { recursive: true });

execSync('npx vite build --config vite.runtime.config.ts', {
  cwd: ROOT,
  stdio: 'inherit',
});

// Ensure standalone CSS is present in dist/runtime/weather-fx-runtime.css
const cssOut = resolve(OUT_DIR, 'weather-fx-runtime.css');
if (!existsSync(cssOut)) {
  copyFileSync(resolve(ROOT, 'src', 'styles.css'), cssOut);
}

const jsOut = resolve(OUT_DIR, 'weather-fx-runtime.js');
if (!existsSync(jsOut)) {
  throw new Error('Missing built runtime bundle dist/runtime/weather-fx-runtime.js');
}

function sha256File(filePath) {
  const buf = readFileSync(filePath);
  return createHash('sha256').update(buf).digest('hex');
}

const pkg = JSON.parse(readFileSync(resolve(ROOT, 'package.json'), 'utf8'));
let commitSha = process.env.GITHUB_SHA || '';
if (!commitSha) {
  try {
    commitSha = execSync('git rev-parse HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString('utf8')
      .trim();
  } catch {
    commitSha = 'dev';
  }
}

let branch = process.env.GITHUB_REF_NAME || '';
if (!branch) {
  try {
    branch = execSync('git rev-parse --abbrev-ref HEAD', { cwd: ROOT, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString('utf8')
      .trim();
  } catch {
    branch = 'main';
  }
}

const manifest = {
  version: pkg.version,
  commitSha,
  shortSha: commitSha.slice(0, 8),
  branch,
  builtAt: new Date().toISOString(),
  prerelease: String(pkg.version).includes('-'),
  assets: {
    js: 'weather-fx-runtime.js',
    css: 'weather-fx-runtime.css',
  },
  sha256: {
    js: sha256File(jsOut),
    css: sha256File(cssOut),
  },
};

writeFileSync(resolve(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

// Package portable tarball for airgapped or GitHub release distribution
execSync('tar -czf weather-fx-runtime.tar.gz manifest.json weather-fx-runtime.js weather-fx-runtime.css', {
  cwd: OUT_DIR,
  stdio: 'inherit',
});

console.log(
  `Built runtime bundle v${manifest.version} (${manifest.shortSha}) js=${manifest.sha256.js.slice(0, 12)} css=${manifest.sha256.css.slice(0, 12)}`,
);
