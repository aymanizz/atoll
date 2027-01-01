import { join } from 'node:path';
import { runnerImport } from 'vite';

const root = join(import.meta.dirname, '..');

/** Loads a file that uses React components, which Node cannot do by itself. */
export async function loadPage<Module>(path: string) {
  const { module } = await runnerImport<Module>(join(root, path), {
    configFile: false,
    root,
    logLevel: 'error',
    esbuild: { jsx: 'automatic' },
    resolve: { alias: { '@': join(root, 'src') } },
  });
  return module;
}
