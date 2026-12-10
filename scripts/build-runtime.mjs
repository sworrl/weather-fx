import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';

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

/**
 * Minimal ustar-style tar writer (no PAX, names < 100 bytes) + deterministic
 * gzip (mtime 0, no embedded name). Pure Node so the artifact is byte-stable
 * on Windows, macOS, and Linux CI alike — GNU tar's --sort/--mtime and a
 * standalone gzip binary are not guaranteed to exist on developer machines.
 */
function writeTarGz(destPath, entries) {
  const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
  const blocks = [];
  for (const { name, data } of sorted) {
    const nameBuf = Buffer.from(name, 'utf8');
    if (nameBuf.length >= 100) throw new Error(`tar name too long: ${name}`);
    const header = Buffer.alloc(512);
    nameBuf.copy(header, 0);
    header.write('0000644\0', 100, 'utf8'); // mode
    header.write('0000000\0', 108, 'utf8'); // uid
    header.write('0000000\0', 116, 'utf8'); // gid
    header.write(data.length.toString(8).padStart(11, '0') + '\0', 124, 'utf8'); // size
    header.write('00000000000\0', 136, 'utf8'); // mtime = 0
    header.write('        ', 148, 'utf8'); // checksum placeholder
    header.write('0', 156, 'utf8'); // typeflag = regular file
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += header[i];
    header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 'utf8');
    blocks.push(header, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024)); // end-of-archive marker
  const tarBuf = Buffer.concat(blocks);
  writeFileSync(destPath, gzipSync(tarBuf, { level: 9, mtime: 0 }));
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

const holidaysDir = resolve(ROOT, 'assets', 'holidays');
const holidayCounts = {};
let hasHolidaysArchive = false;
if (existsSync(holidaysDir)) {
  const dirs = readdirSync(holidaysDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .sort((a, b) => a.name.localeCompare(b.name));
  const entries = [];
  for (const d of dirs) {
    const files = readdirSync(resolve(holidaysDir, d.name)).filter((f) => /^\d{2}\.webp$/i.test(f));
    if (files.length > 0) {
      holidayCounts[d.name] = files.length;
    }
    for (const f of files) {
      entries.push({
        name: `holidays/${d.name}/${f}`,
        data: readFileSync(resolve(holidaysDir, d.name, f)),
      });
    }
  }
  if (Object.keys(holidayCounts).length > 0) {
    writeTarGz(resolve(OUT_DIR, 'weather-fx-holidays.tar.gz'), entries);
    hasHolidaysArchive = existsSync(resolve(OUT_DIR, 'weather-fx-holidays.tar.gz'));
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
    ...(hasHolidaysArchive ? { holidays: 'weather-fx-holidays.tar.gz' } : {}),
  },
  sha256: {
    js: sha256File(jsOut),
    css: sha256File(cssOut),
    ...(hasHolidaysArchive ? { holidays: sha256File(resolve(OUT_DIR, 'weather-fx-holidays.tar.gz')) } : {}),
  },
  ...(hasHolidaysArchive ? { holidays: holidayCounts } : {}),
};

writeFileSync(resolve(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

// Package portable tarball for airgapped or GitHub release distribution
// (deterministic as well, for byte-stable release assets).
writeTarGz(resolve(OUT_DIR, 'weather-fx-runtime.tar.gz'), [
  'manifest.json',
  'weather-fx-runtime.js',
  'weather-fx-runtime.css',
].map((name) => ({ name, data: readFileSync(resolve(OUT_DIR, name)) })));

console.log(
  `Built runtime bundle v${manifest.version} (${manifest.shortSha}) js=${manifest.sha256.js.slice(0, 12)} css=${manifest.sha256.css.slice(0, 12)} holidays=${Object.keys(holidayCounts).length}`,
);
