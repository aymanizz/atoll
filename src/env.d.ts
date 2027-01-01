/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Where people can tip the author. */
  readonly VITE_SUPPORT_URL?: string;
}

/** This copy of the dashboard, filled in by the build. */
declare const atollRelease: import('../shared/release.ts').Release;

declare module 'virtual:sql-duckdb-wasm' {
  const url: string;
  export default url;
}
