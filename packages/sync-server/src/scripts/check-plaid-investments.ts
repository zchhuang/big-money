import { createPlaidClient } from '#plaid/client';
import { readPlaidConfig } from '#plaid/config';
import { checkPlaidInvestmentsSandbox } from '#plaid/coverage';
import { plaidErrorCode } from '#plaid/service';

// Usage: plaid:check-investments [--user <Sandbox Studio username>]
const flag = process.argv.indexOf('--user');
const username = flag === -1 ? undefined : process.argv[flag + 1];

try {
  const config = readPlaidConfig();
  if (flag !== -1 && !username) {
    console.error('--user needs a Sandbox Studio username.');
    process.exitCode = 1;
  } else if (!config) {
    console.error(
      'Plaid is disabled. Run the setup wizard or set PLAID_ENABLED=true in .env.plaid.',
    );
    process.exitCode = 1;
  } else if (config.environment !== 'sandbox') {
    console.error(
      'This diagnostic only runs in Sandbox. Production was not contacted.',
    );
    process.exitCode = 1;
  } else {
    const report = await checkPlaidInvestmentsSandbox(
      createPlaidClient(config),
      config,
      { username },
    );
    // Counts, booleans and dates only: safe to paste.
    console.log(JSON.stringify(report, null, 2));
    console.log(
      'Temporary Sandbox Item removed. No financial data or provider tokens were saved.',
    );
  }
} catch (error) {
  const code = plaidErrorCode(error);
  const safeCode = code && /^[A-Z0-9_]{1,100}$/.test(code) ? ` (${code})` : '';
  console.error(
    `Sandbox investments check failed${safeCode}. Verify your Sandbox keys, Investments access, and network connection.`,
  );
  console.error(
    'If an Item was created, cleanup was attempted. Check the Plaid Dashboard for temporary Items if cleanup failed.',
  );
  process.exitCode = 1;
}
