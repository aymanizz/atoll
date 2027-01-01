import { productName } from '../shared/brand.ts';

export interface SiteSettings {
  /** Each is an https:// address, or null when it is not set. */
  demo: string | null;
  repository: string | null;
  /** Where the installer is. */
  installer: string;
  /** Where people can leave a tip. */
  support: string | null;
}

export const title = `${productName}: a private dashboard for your Monzo money`;
export const description = 'A personal finance dashboard for Monzo accounts that runs in your own Cloudflare account.';
