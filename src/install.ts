import { productName } from '../shared/brand.ts';

/** How this browser installs the dashboard: with its own prompt, or by hand from a menu. */
export type InstallMethod = 'prompt' | 'share-menu' | 'file-menu';

/** What the browser says about itself. */
export interface BrowserInfo {
  userAgent: string;
  maxTouchPoints: number;
}

// An iPad says that it is a Mac, but no Mac has a touchscreen.
const isIpad = ({ userAgent, maxTouchPoints }: BrowserInfo) =>
  /iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1);

/** Null when the browser cannot install the dashboard, or has not offered to. */
export function findInstallMethod(browser: BrowserInfo, canPrompt: boolean): InstallMethod | null {
  if (canPrompt) return 'prompt';
  const { userAgent } = browser;
  if (isIpad(browser) || /iPhone|iPod/.test(userAgent)) return 'share-menu';
  // Safari can add a site to the Dock from version 17. Other browsers on a Mac do not give a Version.
  const safari = /Macintosh.* Version\/(\d+)[\d.]* Safari\//.exec(userAgent);
  return safari && Number(safari[1]) >= 17 ? 'file-menu' : null;
}

/** What to do in a browser that has no prompt of its own. */
export const installSteps: Record<Exclude<InstallMethod, 'prompt'>, string> = {
  'share-menu': 'Open your browser’s Share menu, then choose Add to Home Screen.',
  'file-menu': 'In Safari’s menu bar, choose File, then Add to Dock.',
};

/** The same on every device. */
export const installText = {
  title: `Install ${productName} on your device`,
  description: 'Add it to your apps for easy access.',
};
