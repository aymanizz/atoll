import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { gzipSync } from 'node:zlib';
import type { Plugin, PreviewServer, ViteDevServer } from 'vite';
import { sqlEngineAsset, sqlEnginePath } from '../../shared/sql-policy.ts';

const moduleId = 'virtual:sql-duckdb-wasm';

/**
 * Without a Worker to decompress it, the page has to unpack the engine itself. src/sql/engine.ts does this for an
 * address ending in .gz.
 */
export default function sqlBundle({ worker = true } = {}): Plugin {
  let serving: boolean;
  let module: { wasm: Buffer; path: string } | undefined;
  function engine() {
    if (!module) {
      const resolve = createRequire(import.meta.url).resolve;
      const wasm = readFileSync(resolve('@duckdb/duckdb-wasm/dist/duckdb-eh.wasm'));
      const hash = createHash('sha256').update(wasm).digest('hex').slice(0, 16);
      module = { wasm, path: `${sqlEnginePath}${hash}.wasm` };
    }
    return module;
  }
  function serveEngine(server: ViteDevServer | PreviewServer) {
    server.middlewares.use((request, response, next) => {
      if (!request.url?.startsWith(sqlEnginePath) || !['GET', 'HEAD'].includes(request.method!)) return next();
      const { wasm, path } = engine();
      if (request.url !== path) return next();
      response.setHeader('Content-Type', 'application/wasm');
      response.end(request.method === 'HEAD' ? undefined : wasm);
    });
  }
  return {
    name: 'sql-duckdb-bundle',
    configResolved(config) {
      serving = config.command === 'serve';
    },
    configureServer: serveEngine,
    configurePreviewServer: serveEngine,
    resolveId(id) {
      if (id === moduleId) return `\0${id}`;
    },
    load(id) {
      if (id !== `\0${moduleId}`) return;
      const { wasm, path } = engine();
      // Store compressed bytes to fit Cloudflare's per-asset size limit.
      if (!serving)
        this.emitFile({
          type: 'asset',
          fileName: sqlEngineAsset(path)!.slice(1),
          source: gzipSync(wasm),
        });
      return `export default ${JSON.stringify(serving || worker ? path : sqlEngineAsset(path))};`;
    },
  };
}
