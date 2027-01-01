// Deploys the dashboard, demo or landing site. Extra arguments go to Wrangler.
import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { experimental_readRawConfig } from 'wrangler';
import { privacyProblems, readAccessApps, signedOutView } from './access.ts';
import { buildEnvironment, configFor, readSettings, type Settings, type Target } from './deployment.ts';

const root = join(import.meta.dirname, '..');
const configs = { dashboard: 'wrangler.jsonc', demo: 'wrangler.demo.jsonc', site: 'wrangler.site.jsonc' };

function run(command: string, args: string[], env: Record<string, string | undefined>) {
  const { status, error } = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' });
  if (error) throw error;
  if (status !== 0) throw new Error(`${command} ${args.slice(0, 2).join(' ')} failed.`);
}

async function requirePrivate(hostname: string, accountId: string | undefined) {
  const token = process.env.CLOUDFLARE_API_TOKEN;
  if (!accountId || !token)
    throw new Error('Set accountId in deployment.json and CLOUDFLARE_API_TOKEN so the Access check can run.');
  const problems = privacyProblems(await readAccessApps(accountId, token), hostname);
  if (problems.length)
    throw new Error(`Not deployed, because ${hostname} would not be private.\n- ${problems.join('\n- ')}`);
}

// A new custom domain can take a few minutes to get its certificate.
async function confirmSignIn(hostname: string) {
  for (let attempt = 0; attempt < 12; attempt++) {
    if (attempt) await wait(10_000);
    const view = await signedOutView(hostname).catch(() => 'not ready');
    if (view === 'sign-in') return console.log(`${hostname} asks signed-out visitors to sign in.`);
    if (view === 'public')
      throw new Error(`${hostname} is public. Delete its Worker, then check the Access application.`);
  }
  throw new Error(
    `Deployed, but ${hostname} is not answering yet. Open it in a private window to check it asks for sign-in.`,
  );
}

async function deploy(target: Target, args: string[]) {
  const settings: Settings = readSettings(join(root, 'deployment.json'));
  const accountId = settings.accountId ?? process.env.CLOUDFLARE_ACCOUNT_ID;
  const env = { ...process.env, ...(accountId && { CLOUDFLARE_ACCOUNT_ID: accountId }) };
  const hostname = settings[target]?.hostname;
  const workerName = target === 'dashboard' ? settings.dashboard?.workerName : undefined;
  const dryRun = args.includes('--dry-run');

  if (!hostname) {
    if (target !== 'dashboard') throw new Error(`Add ${target}.hostname to deployment.json first.`);
    // The Deploy to Cloudflare button runs this. The Worker shows only its setup page until Access is on.
    return run('npx', ['wrangler', 'deploy', '--config', configs.dashboard, ...args], env);
  }

  // The dashboard checks every request itself. The demo and landing site rely on Access alone.
  const mustBePrivate = target !== 'dashboard' && !settings[target]?.public;
  if (mustBePrivate && !dryRun) await requirePrivate(hostname, accountId);
  if (target !== 'dashboard') run('pnpm', ['run', `build:${target}`], { ...env, ...buildEnvironment(settings) });

  const { rawConfig } = experimental_readRawConfig({ config: join(root, configs[target]) });
  // Wrangler resolves paths from the configuration file, so this one sits beside the original.
  const path = join(root, `wrangler.${target}.generated.json`);
  try {
    writeFileSync(
      path,
      JSON.stringify(configFor(target, rawConfig as Record<string, unknown>, hostname, workerName), null, 2),
    );
    run('npx', ['wrangler', 'deploy', '--config', path, ...args], env);
  } finally {
    rmSync(path, { force: true });
  }
  if (mustBePrivate && !dryRun) await confirmSignIn(hostname);
}

const [target, ...args] = process.argv.slice(2);
try {
  if (!target || !(target in configs)) throw new Error('Choose dashboard, demo or site.');
  await deploy(target as Target, args);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
