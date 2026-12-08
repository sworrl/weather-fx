import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  root: resolve(import.meta.dirname, 'demo'),
  plugins: [react()],
  resolve: {
    alias: {
      '@falcontechnix/weather-fx/styles.css': resolve(import.meta.dirname, 'src/styles.css'),
      '@falcontechnix/weather-fx': resolve(import.meta.dirname, 'src/index.ts'),
    },
  },
  build: {
    outDir: resolve(import.meta.dirname, 'demo-dist'),
    emptyOutDir: true,
  },
});
