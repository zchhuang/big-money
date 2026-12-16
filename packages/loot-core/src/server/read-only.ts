import { withErrorCode } from './errors';

// Whether this process signed in with a read-only key. The server refuses a
// change made with one; this keeps the local copy from making any, so it
// never drifts from the server's.
let isReadOnly = false;

export function setReadOnlySession(value: boolean) {
  isReadOnly = value;
}

export function isReadOnlySession() {
  return isReadOnly;
}

export function assertCanChange() {
  if (isReadOnly) {
    throw withErrorCode(
      new Error(
        'This is a read-only key: it can look at your budget but not change it.',
      ),
      'read-only-key',
    );
  }
}
