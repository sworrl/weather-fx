import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

const pkg = JSON.parse(readFileSync(resolve(import.meta.dirname, 'package.json'), 'utf8')) as {
  version: string;
};

let commitSha = process.env['GITHUB_SHA'] ?? 'dev';
if (commitSha === 'dev') {
  try {
    commitSha = execSync('git rev-parse HEAD', { cwd: import.meta.dirname, stdio: ['ignore', 'pipe', 'ignore'] })
      .toString('utf8')
      .trim();
  } catch {
    /* keep dev */
  }
}

/**
 * Resolves react, react-dom, and react/jsx-runtime imports to
 * `globalThis.__WFX_HOST_REACT__` so the standalone runtime bundle shares the
 * host page's React 18/19 runtime and hooks state seamlessly.
 */
function hostReactShimPlugin(): Plugin {
  const virtualMap: Record<string, string> = {
    react: '\0wfx-host-react',
    'react-dom': '\0wfx-host-react-dom',
    'react/jsx-runtime': '\0wfx-host-jsx-runtime',
    'react/jsx-dev-runtime': '\0wfx-host-jsx-runtime',
  };

  return {
    name: 'wfx-host-react-shim',
    enforce: 'pre',
    resolveId(id) {
      return virtualMap[id] ?? null;
    },
    load(id) {
      if (id === '\0wfx-host-react') {
        return `
const h = globalThis.__WFX_HOST_REACT__?.React;
if (!h) throw new Error('[weather-fx-runtime] Host React missing on globalThis.__WFX_HOST_REACT__');
export default h;
export const {
  Children, Component, Fragment, Profiler, PureComponent, StrictMode, Suspense,
  cloneElement, createContext, createElement, createRef, forwardRef, isValidElement,
  lazy, memo, startTransition, use, useActionState, useCallback, useContext,
  useDebugValue, useDeferredValue, useEffect, useId, useImperativeHandle,
  useInsertionEffect, useLayoutEffect, useMemo, useOptimistic, useReducer,
  useRef, useState, useSyncExternalStore, useTransition, version
} = h;
`;
      }
      if (id === '\0wfx-host-react-dom') {
        return `
const d = globalThis.__WFX_HOST_REACT__?.ReactDOM;
if (!d) throw new Error('[weather-fx-runtime] Host ReactDOM missing on globalThis.__WFX_HOST_REACT__');
export default d;
export const { createPortal, flushSync, preconnect, prefetchDNS, preinit, preload, version } = d;
`;
      }
      if (id === '\0wfx-host-jsx-runtime') {
        return `
const j = globalThis.__WFX_HOST_REACT__?.jsxRuntime;
if (!j) throw new Error('[weather-fx-runtime] Host jsxRuntime missing on globalThis.__WFX_HOST_REACT__');
export default j;
export const { Fragment, jsx, jsxs } = j;
export const jsxDEV = j.jsxDEV ?? j.jsx;
`;
      }
      return null;
    },
  };
}

export default defineConfig({
  plugins: [hostReactShimPlugin(), react()],
  define: {
    __WFX_VERSION__: JSON.stringify(pkg.version),
    __WFX_COMMIT_SHA__: JSON.stringify(commitSha),
  },
  build: {
    outDir: 'dist/runtime',
    emptyOutDir: true,
    sourcemap: false,
    cssCodeSplit: false,
    lib: {
      entry: resolve(import.meta.dirname, 'src/runtimeEntry.ts'),
      formats: ['es'],
      fileName: () => 'weather-fx-runtime.js',
    },
    rolldownOptions: {
      output: {
        assetFileNames: (assetInfo) => {
          if (assetInfo.name?.endsWith('.css')) return 'weather-fx-runtime.css';
          return '[name][extname]';
        },
      },
    },
  },
});
