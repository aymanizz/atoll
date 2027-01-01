import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Release } from '../shared/release.ts';

const root = join(import.meta.dirname, '..');

function git(...args: string[]) {
  try {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

export function readRelease(): Release {
  const { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string };
  return { version, build: git('rev-parse', 'HEAD') };
}

/** Why this checkout cannot be published, or null when it is exactly the commit that its version's tag names. */
export function publishProblem(
  { version, build }: Release,
  tags = git('tag', '--points-at', 'HEAD').split('\n'),
  changes = git('status', '--porcelain'),
) {
  if (!build) return 'This is not a Git checkout.';
  if (changes) return 'Commit or remove your changes first, so that the tag names what is published.';
  if (!tags.includes(`v${version}`))
    return `Check out the commit tagged v${version}, or make a new version with pnpm version.`;
  return null;
}
