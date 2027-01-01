// Builds the installer's styles and its light and dark menu. installer/build.ts runs it.
import { join } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  publicDir: false,
  resolve: { alias: { '@': join(import.meta.dirname, '../src') } },
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      input: [join(import.meta.dirname, 'styles.css'), join(import.meta.dirname, '../site/theme-menu.tsx')],
      // The Worker's pages link to them by these names.
      output: { assetFileNames: 'styles.css', entryFileNames: '[name].js' },
    },
  },
});
