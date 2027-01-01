// Deploys the hosted installer to /install on the landing site's address: node installer/deploy.ts
import { execFileSync, spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { experimental_readRawConfig } from 'wrangler';
import { privacyProblems, readAccessApps } from '../scripts/access.ts';
import { readSettings } from '../scripts/deployment.ts';
import { publishProblem, readRelease } from '../scripts/release.ts';
import { buildBundle } from './build.ts';

const root = join(import.meta.dirname, '..');
const problem = publishProblem(readRelease());
if (problem) throw new Error(`Not deployed. ${problem}`);

const { accountId, site } = readSettings(join(root, 'deployment.json'));
const token = process.env.CLOUDFLARE_API_TOKEN;
if (!site || !accountId || !token)
  throw new Error('Set accountId and site in deployment.json, and CLOUDFLARE_API_TOKEN.');

if (!site.public) {
  const problems = privacyProblems(await readAccessApps(accountId, token), site.hostname);
  if (problems.length) throw new Error(`Not deployed, because it would not be private.\n- ${problems.join('\n- ')}`);
}

const clientId = execFileSync('terraform', ['-chdir=infra/installer', 'output', '-raw', 'client_id'], {
  cwd: root,
  encoding: 'utf8',
  env: { ...process.env, TF_CLI_CONFIG_FILE: '/dev/null' },
}).trim();
if (!/^[0-9a-f]{32}$/.test(clientId)) throw new Error('Create the client in infra/installer first.');

buildBundle(site.supportUrl);
const { rawConfig } = experimental_readRawConfig({ config: join(import.meta.dirname, 'wrangler.jsonc') });
const config = join(import.meta.dirname, 'wrangler.generated.json');
try {
  writeFileSync(
    config,
    JSON.stringify({
      ...rawConfig,
      routes: [`${site.hostname}/install*`],
      vars: { CLIENT_ID: clientId, ...(site.supportUrl && { SUPPORT_URL: site.supportUrl }) },
    }),
  );
  const { status } = spawnSync('npx', ['wrangler', 'deploy', '--config', config, ...process.argv.slice(2)], {
    cwd: root,
    env: { ...process.env, CLOUDFLARE_ACCOUNT_ID: accountId },
    stdio: 'inherit',
  });
  process.exitCode = status ?? 1;
} finally {
  rmSync(config, { force: true });
}
