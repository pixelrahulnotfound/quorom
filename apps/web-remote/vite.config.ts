import { defineConfig } from 'vite';

const proxy = {
  '/v1': 'http://localhost:8787',
  '/healthz': 'http://localhost:8787',
};

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  server: { port: 5173, proxy },
  preview: { port: 4173, proxy },
});
