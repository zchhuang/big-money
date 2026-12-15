// yarn workspace @actual-app/sync-server ai:evaluate [--local ADDRESS] MODEL...
// How well each model sorts invented transactions (docs/big-money/INFERENCE.md).
import { parseArgs } from 'node:util';

import { evaluate } from '#inference/evaluation/evaluate';
import { report } from '#inference/evaluation/score';
import { isSettingsRefusal } from '#inference/settings-service';

import { readSecret } from './read-secret';

const USAGE = `Usage:
  yarn workspace @actual-app/sync-server ai:evaluate gemini-3.1-flash-lite
  yarn workspace @actual-app/sync-server ai:evaluate --local http://localhost:11434 MODEL

Asks for a Gemini key without showing it; do not put the key in the command.
Name several models to compare them. Each takes about seven calls. Only
invented transactions are sent.`;

const { values, positionals: models } = parseArgs({
  allowPositionals: true,
  options: { local: { type: 'string' } },
});
const key =
  models.length === 0 || values.local
    ? null
    : await readSecret('Gemini API key (not shown): ');
if (models.length === 0 || (!values.local && !key)) {
  console.error(USAGE);
  process.exitCode = 1;
} else {
  for (const model of models) {
    try {
      const { score, stopped } = await evaluate(
        values.local
          ? { provider: 'local', model, address: values.local }
          : { provider: 'gemini', model, key: key ?? '' },
      );
      console.log(report(model, score));
      if (stopped) {
        console.log(
          `  stopped early: ${stopped.reason} (${stopped.problem ?? 'no detail'})`,
        );
        process.exitCode = 1;
      }
    } catch (error) {
      // Ours are codes; any other error could quote the request.
      const reason = isSettingsRefusal(error) ? error.message : 'failed';
      console.error(`${model}: ${reason}`);
      process.exitCode = 1;
    }
  }
}
