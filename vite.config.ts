import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { redactBuildExtras } from './scripts/build-extras.ts';

export default defineConfig({
  // Relative base so one build works at a domain root, on GitHub Pages project sites and inside the desktop app.
  base: './',
  plugins: [react(), redactBuildExtras()],
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 900,
  },
  server: {
    port: 5173,
  },
});
