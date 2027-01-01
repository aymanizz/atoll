import type { Plugin } from 'vite';

/** An optional web address from the build's environment. A mistake stops the build instead of reaching the page. */
export function webAddress(name: string, env: Record<string, string | undefined> = process.env) {
  const value = env[name]?.trim();
  if (!value) return null;
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url?.protocol !== 'https:' || url.username || url.password) {
    throw new Error(`${name} must be a full https:// address.`);
  }
  return value;
}

type Headers = Record<string, string>;

/** Cloudflare's _headers file. Every matching rule applies, so a narrower one first removes what it replaces. */
export function headersFile(everywhere: Headers, narrower: Record<string, Headers>) {
  const block = (path: string, lines: string[]) => [path, ...lines.map(line => `  ${line}`)].join('\n');
  const set = (headers: Headers) => Object.entries(headers).map(([name, value]) => `${name}: ${value}`);
  const replace = (headers: Headers) => [...Object.keys(headers).map(name => `! ${name}`), ...set(headers)];
  return `${[
    block('/*', set(everywhere)),
    ...Object.entries(narrower).map(([path, headers]) => block(path, replace(headers))),
  ].join('\n\n')}\n`;
}

/** Vite names these files after their contents. */
export const hashedFiles = { 'Cache-Control': 'public, max-age=31536000, immutable' };

export const commonHeaders = {
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'Permissions-Policy': 'camera=(), geolocation=(), microphone=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

/** Adds a file to the build. */
export function emit(fileName: string, source: string): Plugin {
  return {
    name: `emit-${fileName}`,
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName, source });
    },
  };
}
