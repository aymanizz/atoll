import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readRelease } from '../scripts/release.ts';
import { productName } from '../shared/brand.ts';
import { staticSqlWorkerPolicy } from '../shared/sql-policy.ts';
import { commonHeaders, emit, hashedFiles, headersFile, webAddress } from '../site/build-settings.ts';
import sqlBundle from '../src/sql/bundle.ts';

const file = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));

const contentPolicy =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

const headers = headersFile(
  { ...commonHeaders, 'Content-Security-Policy': contentPolicy, 'X-Robots-Tag': 'noindex, nofollow' },
  {
    '/assets/*': hashedFiles,
    '/assets/duckdb-browser-eh.worker-*': { 'Content-Security-Policy': staticSqlWorkerPolicy },
  },
);

/** The Worker colours the real dashboard's icon. A static site has one, in the default theme. */
const icon = readFileSync(file('site/mark.svg'), 'utf8');

/** The dashboard's own page, started by demo/main.tsx. */
function demoPage(): Plugin {
  return {
    name: 'demo-page',
    transformIndexHtml: {
      order: 'pre',
      handler(html) {
        const page = html
          .replace('/src/main.tsx', '/demo/main.tsx')
          .replace('<div id="root">', '<div id="demo-bar"></div>\n    <div id="root">')
          .replace(/<title>.*<\/title>/, `<title>${productName} demo</title>`);
        if (!page.includes('/demo/main.tsx') || !page.includes('id="demo-bar"')) {
          throw new Error('index.html has changed. Update demo/vite.config.ts to match.');
        }
        return page;
      },
    },
  };
}

export default defineConfig({
  root: file('.'),
  mode: 'demo',
  plugins: [
    demoPage(),
    react(),
    tailwindcss(),
    sqlBundle({ worker: false }),
    emit('_headers', headers),
    emit('brand/mark.svg', icon),
  ],
  define: {
    'import.meta.env.DEMO_SITE_URL': JSON.stringify(webAddress('DEMO_SITE_URL') ?? ''),
    atollRelease: JSON.stringify(readRelease()),
  },
  resolve: { alias: { '@': file('src') } },
  // The content policy blocks fonts written into the stylesheet.
  build: { outDir: file('dist-demo'), emptyOutDir: true, assetsInlineLimit: 0 },
});
