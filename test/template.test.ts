import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// Anyone can deploy this repository, so it must not name one person's site, email address or account.
// Your own hostnames and addresses belong in the settings that Git ignores.

/** Sites that the code, configuration and documentation may name, with everything under them. */
const publicSites = [
  'example.com',
  'example.net',
  'example.org',
  'example.workers.dev',
  'cloudflare.com',
  'monzo.com',
  'monzo.me',
  'biomejs.dev',
  'keepachangelog.com',
  'semver.org',
  'modelcontextprotocol.io',
  'duckdb.org',
  'fsf.org',
  'gnu.org',
  'nodejs.org',
  'npmjs.org',
  'pnpm.io',
  'shadcn.com',
  'terraform.io',
  'hashicorp.com',
  'w3.org',
];
/** Names allowed on their own. Anything in front of these identifies someone's account. */
const exactNames = ['workers.dev', 'cloudflareaccess.com', 'github.com', 'gitlab.com', 'ko-fi.com'];
/** Made-up Zero Trust teams. */
const exampleTeams = ['example', 'your-team', 'unit-test', 'other', 'wrong'].map(
  team => `${team}.cloudflareaccess.com`,
);
const repositoryOwners = ['example', 'your-name', 'actions', 'cloudflare', 'hashicorp', 'biomejs'];

/** Atoll's own website and demo. Only the README links to them, so that no deployment inherits them. */
const projectSites = ['atoll.aymanizz.com', 'demo.atoll.aymanizz.com'];
const namesProjectSites = ['README.md', 'test/template.test.ts'];

/** Written by tools, with addresses of the packages they lock. */
const lockFiles = /(^|\/)(pnpm-lock\.yaml|\.terraform\.lock\.hcl)$/;
const binaryFiles = /\.(png|jpe?g|webp|avif|gif|ico|woff2?)$/;

const name = '((?:[a-z0-9-]+\\.)+(?:com|net|org|dev|io|uk|me|app|co|sh|page|site|xyz))(?![\\w-]|\\.\\w)';
const anywhere = new RegExp(`(?<![\\w.-])${name}`, 'gi');
/** In code, a property such as month.net is not a hostname, so only addresses and strings count. */
const inStrings = new RegExp(`(?<=[/@'"\`])${name}`, 'gi');

const isAllowed = (file: string, host: string) =>
  (namesProjectSites.includes(file) && projectSites.includes(host)) ||
  exactNames.includes(host) ||
  exampleTeams.includes(host) ||
  publicSites.some(site => host === site || host.endsWith(`.${site}`));

function personalReferences(file: string, text: string) {
  const hosts = text.matchAll(/\.[cm]?[jt]sx?$/.test(file) ? inStrings : anywhere);
  const owners = text.matchAll(/(?:git(?:hub|lab)|ko-fi)\.com[/:]([\w-]+)/gi);
  return [
    ...[...hosts].map(([, host]) => host.toLowerCase()).filter(host => !isAllowed(file, host)),
    ...[...owners].map(([, owner]) => owner.toLowerCase()).filter(owner => !repositoryOwners.includes(owner)),
  ];
}

function repositoryFiles() {
  try {
    // Includes new files that have not been committed yet.
    const list = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return list.split('\0').filter(file => file && !lockFiles.test(file) && !binaryFiles.test(file));
  } catch {
    return null;
  }
}

test('the repository names no hostname, email address or account of its own', async t => {
  const files = repositoryFiles();
  if (!files) return t.skip('not a Git checkout');
  const found: string[] = [];
  for (const file of files) {
    // A deleted file stays in the list until the deletion is staged.
    const text = await readFile(file, 'utf8').catch(() => '');
    for (const reference of personalReferences(file, text)) found.push(`${file}: ${reference}`);
  }
  assert.deepEqual(found, [], 'Use example.com, or add a public site to the list in this test.');
});

test('notices personal hostnames, addresses, teams and repositories', () => {
  // Joined here so that this file does not name them.
  const site = ['finance', 'somebody', 'co', 'uk'].join('.');
  const team = ['somebody', 'cloudflareaccess', 'com'].join('.');
  const worker = ['atoll', 'somebody', 'workers', 'dev'].join('.');
  for (const [file, text] of [
    ['a.ts', `'${site}'`],
    ['a.ts', `https://${site}/path`],
    ['a.ts', `me@${site}`],
    ['a.jsonc', `{ "pattern": "${site}" }`],
    ['a.md', `Open ${site}.`],
    ['a.tf', `issuer = "https://${team}"`],
    ['a.md', worker],
    ['a.md', `https://github.com${'/'}somebody/atoll`],
  ]) {
    assert.equal(personalReferences(file, text).length, 1, `${file}: ${text}`);
  }
  for (const site of projectSites) {
    assert.deepEqual(personalReferences('README.md', `https://${site}`), []);
    assert.equal(personalReferences('a.ts', `https://${site}`).length, 1);
    assert.equal(personalReferences('README.md', `https://other.${site}`).length, 1);
  }
  assert.deepEqual(personalReferences('a.ts', 'total + month.net + pattern.test(url)'), []);
});

test('every icon of the installed app has the size that the manifest gives, and one can be masked', async () => {
  const { icons } = JSON.parse(await readFile('public/manifest.webmanifest', 'utf8'));
  for (const { src, sizes } of icons) {
    const image = await readFile(`public${src}`);
    assert.equal(`${image.readUInt32BE(16)}x${image.readUInt32BE(20)}`, sizes, src);
  }
  assert.ok(icons.some(({ purpose }: { purpose: string }) => purpose === 'maskable'));
});
