import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import path from 'node:path';

/** Runs the checkout's own yarn from its root; throws with the last output. */
export function runYarn(dir: string, args: string[], env: NodeJS.ProcessEnv) {
  const folder = path.join(dir, '.yarn', 'releases');
  const file = readdirSync(folder).find(name => name.endsWith('.cjs'));
  if (!file) throw new Error(`No yarn in ${folder}.`);
  const result = spawnSync(
    process.execPath,
    [path.join(folder, file), ...args],
    {
      cwd: dir,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      env,
    },
  );
  if (result.status !== 0) {
    const tail = `${result.stdout}\n${result.stderr}`.trim().slice(-3000);
    throw new Error(`yarn ${args.join(' ')} failed:\n${tail}`);
  }
}
