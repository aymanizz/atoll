// Builds the dashboard into one file that the installer uploads to people's accounts.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { experimental_readRawConfig } from 'wrangler';
import { readRelease } from '../scripts/release.ts';
import type { Asset, Bundle } from './bundle.ts';

const root = join(import.meta.dirname, '..');
const folder = '.wrangler/installer';

const types: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.gz': 'application/gzip',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

function readAssets(folder: string): Asset[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => {
      const file = join(entry.parentPath, entry.name);
      const content = readFileSync(file);
      const extension = extname(file);
      const type = types[extension];
      if (!type) throw new Error(`${entry.name} has no known file type.`);
      return {
        path: `/${relative(folder, file).split(sep).join('/')}`,
        // Cloudflare allows 32 characters. The extension keeps equal files of different types apart.
        hash: createHash('sha256').update(content).update(extension).digest('hex').slice(0, 32),
        type,
        size: content.length,
        // Encoded here, because the installer has little processing time.
        base64: content.toString('base64'),
      };
    });
}

/** Everything the installer's pages load. Cloudflare serves these for free, without running the installer. */
export function buildPageFiles(output: string) {
  const args = ['vite', 'build', '--config', 'installer/vite.config.ts', '--outDir', output, '--emptyOutDir'];
  const { status } = spawnSync('npx', [...args, '--logLevel', 'error'], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  if (status !== 0) throw new Error('vite could not build the installer’s styles.');
  for (const [from, name] of [
    ['site/theme.js', 'theme.js'],
    ['installer/steps.js', 'steps.js'],
    ['site/images/ko-fi.png', 'ko-fi.png'],
    ['node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2', 'inter.woff2'],
  ])
    copyFileSync(join(root, from), join(output, name));
}

export function buildBundle(supportUrl?: string) {
  const release = readRelease();
  // The dashboard's build reads this for its Settings page.
  const env = { ...process.env, VITE_SUPPORT_URL: supportUrl ?? '' };
  for (const args of [
    ['vite', 'build', '--outDir', `${folder}/assets`, '--emptyOutDir', '--logLevel', 'error'],
    ['wrangler', 'deploy', '--dry-run', '--config', 'wrangler.jsonc', '--assets', `${folder}/assets`].concat([
      '--outdir',
      `${folder}/worker`,
    ]),
  ]) {
    const { status } = spawnSync('npx', args, { cwd: root, env, stdio: ['ignore', 'ignore', 'inherit'] });
    if (status !== 0) throw new Error(`${args[0]} could not build the dashboard.`);
  }
  const { rawConfig } = experimental_readRawConfig({ config: join(root, 'wrangler.jsonc') });
  const bundle: Bundle = {
    release,
    script: readFileSync(join(root, folder, 'worker/index.js'), 'utf8'),
    assets: readAssets(join(root, folder, 'assets')),
    compatibilityDate: rawConfig.compatibility_date!,
    observability: rawConfig.observability,
    assetsConfig: { run_worker_first: rawConfig.assets?.run_worker_first === true },
    durableObjects: (rawConfig.durable_objects?.bindings ?? []).map(({ name, class_name }) => ({ name, class_name })),
    migrations: rawConfig.migrations as Bundle['migrations'],
  };
  rmSync(join(root, folder, 'files'), { recursive: true, force: true });
  mkdirSync(join(root, folder, 'files'), { recursive: true });
  buildPageFiles(join(root, folder, 'files/install'));
  // Dashboards ask for this file, which Cloudflare serves for free, without running the installer.
  writeFileSync(join(root, folder, 'files/install/version.json'), JSON.stringify(release));
  writeFileSync(
    join(root, folder, 'files/_headers'),
    '/install/version.json\n  Cache-Control: public, max-age=300\n/install/inter.woff2\n  Cache-Control: public, max-age=604800\n',
  );
  // The installer reads it in one request, because each installation has only 50.
  writeFileSync(join(root, folder, 'files/bundle.json'), JSON.stringify(bundle));
}
