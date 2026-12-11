// Builds the tiny Weather-FX host page and copies it into the host's dist.
// Run from weatherfx-host/:  npm install && npm run build
import { build } from 'esbuild';
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, 'dist');

await mkdir(outDir, { recursive: true });
await build({
  entryPoints: [resolve(here, 'src/host.js')],
  outfile: resolve(outDir, 'host.js'),
  bundle: true,
  format: 'esm',
  target: ['chrome90'],
  minify: true,
  sourcemap: false,
  legalComments: 'none',
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'info',
});
await copyFile(resolve(here, 'index.html'), resolve(outDir, 'index.html'));
console.log('weather-fx host ->', outDir);

