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
