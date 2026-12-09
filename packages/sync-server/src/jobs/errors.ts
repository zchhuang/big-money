import type { JobErrorInfo } from './models';

const CODE = /^[A-Za-z0-9_.-]{1,64}$/;
const ACTION = /^[a-z_]{1,32}$/;
const MESSAGE_LIMIT = 200;

type ErrorOptions = {
  /** Machine-readable, for example `ITEM_LOGIN_REQUIRED`. */
  code: string;
  /**
   * Shown to the user as is. Write it yourself: never pass a provider's or a
   * library's message, which can carry tokens or financial data.
   */
  message?: string;
};

/** A failure worth retrying with backoff, up to the job's attempt cap. */
export class RetryableJobError extends Error {
  readonly code: string;
  readonly publicMessage: string | null;
  readonly retryAfterMs: number | null;

  constructor(options: ErrorOptions & { retryAfterMs?: number }) {
    super(options.code);
    this.name = 'RetryableJobError';
    this.code = options.code;
    this.publicMessage = options.message ?? null;
    this.retryAfterMs = options.retryAfterMs ?? null;
  }
}

/** A failure retrying cannot fix. `action` says what the user must do. */
export class PermanentJobError extends Error {
  readonly code: string;
  readonly action: string | null;
  readonly publicMessage: string | null;

  constructor(options: ErrorOptions & { action?: string }) {
    super(options.code);
    this.name = 'PermanentJobError';
    this.code = options.code;
    this.action = options.action ?? null;
    this.publicMessage = options.message ?? null;
  }
}

function cleanMessage(message: string | null): string | null {
  if (message == null) return null;
  // oxlint-disable-next-line no-control-regex
  const flat = message.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
  return flat ? flat.slice(0, MESSAGE_LIMIT) : null;
}

/**
 * Reduces a thrown value to what may be stored and shown. Only the typed job
 * errors keep a message; anything else keeps only a generic code.
 */
export function toErrorInfo(error: unknown): JobErrorInfo {
  if (
    error instanceof PermanentJobError ||
    error instanceof RetryableJobError
  ) {
    return {
      code: CODE.test(error.code) ? error.code : 'JOB_FAILED',
      action:
        error instanceof PermanentJobError &&
        error.action != null &&
        ACTION.test(error.action)
          ? error.action
          : null,
      message: cleanMessage(error.publicMessage),
    };
  }
  return {
    code: 'JOB_FAILED',
    action: null,
    message: 'The job stopped with an unexpected error.',
  };
}
