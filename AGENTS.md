# Repository Guidelines (`@falcontechnix/weather-fx`)

## Keep README Screenshots Current

Whenever you modify any visual weather effect, procedural texture, shader, surface accumulation rule, sensor frost style, or footer basin clearing rig (`src/core/frostGenerator.ts`, `src/core/surfacePhysics.ts`, `src/core/footerBasinEngine.ts`, `src/react/AtmosphereLayer.tsx`, `src/react/AtmosphereWebGL.tsx`, `src/react/FooterBasin.tsx`, `src/styles.css`, or `demo/`):

1. Re-run `npm run screenshots` so all 5 PNGs in `docs/screenshots/` are regenerated from the live built demo (`demo-dist/`).
2. Visually open and inspect the updated PNGs in `docs/screenshots/` to confirm the changed effect renders cleanly with zero clipping or contrast issues.
3. Commit the updated `docs/screenshots/*.png` files (and update `README.md` captions if needed) alongside your code changes.
