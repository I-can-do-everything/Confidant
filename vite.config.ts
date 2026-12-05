import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const root = import.meta.dirname;

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    chunkSizeWarningLimit: 1000,
    // Two static pages: the landing page at "/" and the analyzer at "/app/".
    // Directory index files are served as-is by Vercel and Cloudflare Pages, so no rewrites are needed.
    rollupOptions: {
      input: {
        landing: resolve(root, 'index.html'),
        app: resolve(root, 'app/index.html'),
      },
    },
  },
  test: { include: ['src/**/*.test.ts'] },
} as any);
