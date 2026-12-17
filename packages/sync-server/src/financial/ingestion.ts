import { logUnexpected } from '#logging/errors';

import type { SourceAdapter, SourceIngestionResult } from './models';
import { isFinancialDataError } from './service';
import type { createFinancialService } from './service';

type FinancialService = ReturnType<typeof createFinancialService>;

function failureReason(error: unknown) {
  if (isFinancialDataError(error)) return error.message;
  logUnexpected('financial', error);
  return 'financial-ingestion-failed';
}

// Runs every batch an adapter reads, each in its own transaction, so one
// connection's failure is reported beside the others' results. Repeatable:
// a batch that was already ingested changes nothing.
export function runSourceIngestion(
  service: FinancialService,
  adapter: SourceAdapter,
): SourceIngestionResult[] {
  let batches;
  try {
    batches = adapter.read();
  } catch (error) {
    return [{ status: 'failed', source: null, reason: failureReason(error) }];
  }
  return batches.map((batch): SourceIngestionResult => {
    try {
      return { status: 'ok', ...service.ingestBatch(batch) };
    } catch (error) {
      return {
        status: 'failed',
        source: batch.source,
        reason: failureReason(error),
      };
    }
  });
}
