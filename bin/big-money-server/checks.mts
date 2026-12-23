// From .github/workflows/check.yml, which runs on every commit to main.
const REQUIRED = ['lint', 'test', 'typecheck', 'validate-cli'];

type CheckRun = { status: string; conclusion: string | null; name: string };

/** Why this commit should not be put in service yet, or null when it is fine. */
export function checksProblem(runs: CheckRun[]): string | null {
  const missing = REQUIRED.find(name => !runs.some(run => run.name === name));
  if (missing) return `GitHub has no result for "${missing}" yet`;
  const unfinished = runs.find(run => run.status !== 'completed');
  if (unfinished) return `GitHub is still checking it (${unfinished.name})`;
  const failed = runs.find(
    run => !['success', 'neutral', 'skipped'].includes(run.conclusion ?? ''),
  );
  return failed ? `a GitHub check failed (${failed.name})` : null;
}

export async function fetchChecksProblem(repository: string, commit: string) {
  const response = await fetch(
    `https://api.github.com/repos/${repository}/commits/${commit}/check-runs?per_page=100`,
    { signal: AbortSignal.timeout(20_000) },
  );
  if (!response.ok) return `GitHub answered ${response.status}`;
  const body: { check_runs: CheckRun[] } = await response.json();
  return checksProblem(body.check_runs);
}

function versionParts(version: string) {
  return /^(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number) ?? null;
}

/**
 * Why a deploy should not move from the running version to `next`, or null.
 * Every deploy is a release, so it must carry a newer version than the one
 * running: `yarn version:bump` sets it and writes the changelog entry.
 */
export function versionProblem(running: string, next: string): string | null {
  const now = versionParts(running);
  const then = versionParts(next);
  if (!then) return `its version, "${next}", is not x.y.z`;
  // A release from before versions were tracked is not held against it.
  if (!now) return null;
  const differs = then.findIndex((part, i) => part !== now[i]);
  if (differs >= 0 && then[differs] > now[differs]) return null;
  const which = differs < 0 ? 'the same version as' : 'older than';
  return `it is version ${next}, ${which} the running ${running}. Cut a release first with "yarn version:bump" (see docs/big-money/RELEASES.md)`;
}
