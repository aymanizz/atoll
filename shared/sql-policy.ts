export const sqlEnginePath = '/sql-engine/';

export function sqlEngineAsset(pathname: string) {
  const match = /^\/sql-engine\/([0-9a-f]{16})\.wasm$/.exec(pathname);
  return match ? `/assets/sql-duckdb.wasm-${match[1]}.gz` : null;
}

// Only the DuckDB worker can compile Wasm and its network access is limited to
// the engine route. DuckDB separately disables external filesystem access.
export function sqlWorkerPolicy({ origin, pathname }: Pick<URL, 'origin' | 'pathname'>) {
  if (!/^\/assets\/duckdb-browser-eh\.worker-[\w-]+\.js$/.test(pathname)) return null;
  return `default-src 'none'; script-src 'wasm-unsafe-eval'; connect-src ${origin}${sqlEnginePath}; frame-ancestors 'none'`;
}

/** The same limits for a site without a Worker, where the page unpacks the engine and passes it on as a blob. */
export const staticSqlWorkerPolicy =
  "default-src 'none'; script-src 'wasm-unsafe-eval'; connect-src blob:; frame-ancestors 'none'";
