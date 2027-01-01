import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readRelease } from './scripts/release.ts';
import sqlBundle from './src/sql/bundle.ts';

export default defineConfig({
  plugins: [react(), tailwindcss(), sqlBundle()],
  define: { atollRelease: JSON.stringify(readRelease()) },
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  // The content policy blocks fonts written into the stylesheet, which is what happens to small ones otherwise.
  build: { assetsInlineLimit: 0 },
});
