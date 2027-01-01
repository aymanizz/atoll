import type { Release } from '../shared/release.ts';

/** The built dashboard, ready to upload. */
export interface Bundle {
  release: Release;
  script: string;
  assets: Asset[];
  /** Settings from wrangler.jsonc. */
  compatibilityDate: string;
  observability: unknown;
  assetsConfig: { run_worker_first: boolean };
  durableObjects: { name: string; class_name: string }[];
  migrations: { tag: string; [change: string]: unknown }[];
}

export interface Asset {
  /** Starts with a slash. */
  path: string;
  hash: string;
  type: string;
  /** In bytes, before encoding. */
  size: number;
  base64: string;
}
