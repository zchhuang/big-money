import { AsyncLocalStorage } from 'node:async_hooks';

// The financial profile a request acts for, for code that reads profile-owned
// state deep below its router (Actual's other bank-sync connectors and their
// secrets). requireProfileMiddleware runs the rest of the request inside it.
// Outside a scope there is no profile: callers must fail closed.
const scope = new AsyncLocalStorage<string>();

export function runInProfile<T>(profileId: string, operation: () => T): T {
  return scope.run(profileId, operation);
}

export function currentProfileId(): string | undefined {
  return scope.getStore();
}
