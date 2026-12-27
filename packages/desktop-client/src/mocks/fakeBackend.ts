import { init } from '@actual-app/core/platform/client/connection';

type Request = { id?: string; name: string; args: unknown };
type Handler = (args: unknown) => unknown;

/**
 * Connects the real client connection to a fake backend for the tests of one
 * file. `vi.mock` of the connection does not reach modules the test setup has
 * already loaded (the store and the account mutations), so this answers them
 * where the real backend would. Tests resolve either the Electron variant (an
 * IPC client) or the browser one (a worker); both are answered.
 *
 * Returns a function that replaces the handlers. A request with no handler is
 * answered with `undefined`; a handler's rejected promise fails the request.
 */
export function installFakeBackend() {
  let handlers: Record<string, Handler> = {};
  let replyTo: (data: unknown) => void = () => undefined;

  function answer({ id, name, args }: Request) {
    if (!id) return;
    void Promise.resolve(handlers[name]?.(args)).then(
      result => replyTo({ type: 'reply', id, result, mutated: true }),
      error => replyTo({ type: 'error', id, error }),
    );
  }

  const fakeWorker = {
    onmessage: null as null | ((event: { data: unknown }) => void),
    postMessage: answer,
  };

  beforeAll(async () => {
    replyTo = data => fakeWorker.onmessage?.({ data });
    Object.assign(globalThis, {
      Actual: {
        ipcConnect(onClient: (client: unknown) => void) {
          onClient({
            on(_event: string, listener: (data: unknown) => void) {
              replyTo = listener;
            },
            emit(_event: string, msg: Request) {
              answer(msg);
            },
          });
        },
      },
    });
    const connected = init(fakeWorker as unknown as Worker);
    fakeWorker.onmessage?.({ data: { type: 'connect' } });
    await connected;
  });

  afterEach(() => {
    handlers = {};
  });

  afterAll(() => {
    Reflect.deleteProperty(globalThis, 'Actual');
  });

  return (next: Record<string, Handler>) => {
    handlers = next;
  };
}
