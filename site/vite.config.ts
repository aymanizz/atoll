import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { base } from '../installer/session.ts';
import { widgetJsonSchema } from '../shared/widget-schema.ts';
import { widgetSchemaPath } from '../shared/widget-schema-address.ts';
import { commonHeaders, emit, hashedFiles, headersFile, webAddress } from './build-settings.ts';
import { renderLanding, renderMissing } from './render.ts';
import { description, title } from './settings.ts';

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const settings = {
  demo: webAddress('SITE_DEMO_URL'),
  repository: webAddress('SITE_REPO_URL'),
  installer: webAddress('SITE_INSTALL_URL') ?? base,
  support: webAddress('SITE_SUPPORT_URL'),
};

const headers = headersFile(
  {
    ...commonHeaders,
    'Content-Security-Policy':
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    // Kept out of search results until the site is meant to be found.
    ...(process.env.SITE_PUBLIC !== 'true' && { 'X-Robots-Tag': 'noindex, nofollow' }),
  },
  {
    '/assets/*': hashedFiles,
    // Editors in a browser read schemas from other sites.
    '/schemas/*': { 'Access-Control-Allow-Origin': '*' },
  },
);

function pageContent(): Plugin {
  const values: Record<string, string> = {
    TITLE: title,
    DESCRIPTION: description,
    PAGE: renderLanding(settings),
    MISSING: renderMissing(),
  };
  return {
    name: 'page-content',
    transformIndexHtml: { order: 'pre', handler: html => html.replace(/%([A-Z]+)%/g, (_, name) => values[name]) },
  };
}

export default defineConfig({
  root: file('.'),
  publicDir: false,
  resolve: { alias: { '@': file('../src') } },
  plugins: [
    react(),
    tailwindcss(),
    pageContent(),
    emit('_headers', headers),
    emit(widgetSchemaPath.slice(1), `${JSON.stringify(widgetJsonSchema(), null, 2)}\n`),
    emit('theme.js', readFileSync(file('theme.js'), 'utf8')),
  ],
  build: {
    outDir: file('../dist-site'),
    emptyOutDir: true,
    // The content policy does not allow data: addresses.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    rollupOptions: { input: [file('index.html'), file('404.html')] },
  },
});
