import { PassThrough, Readable } from 'node:stream';

import { confirmRestore } from './confirm';

function answer(input: Readable) {
  return confirmRestore(input, new PassThrough());
}

describe('confirming a backup this server did not record', () => {
  it.each<[string, string[], boolean]>([
    ['"restore" typed', ['restore\n'], true],
    ['"restore" piped without a newline', ['restore'], true],
    ['anything else', ['yes\n'], false],
    ['an empty line', ['\n'], false],
    ['the end of input, with nothing typed', [], false],
  ])('%s', async (_case, lines, confirmed) => {
    await expect(answer(Readable.from(lines))).resolves.toBe(confirmed);
  });

  it('treats a closed terminal as no, without waiting', async () => {
    // stdin that stays open but is closed under the prompt (Ctrl-D).
    const input = new PassThrough();
    const confirmed = answer(input);
    input.end();
    await expect(confirmed).resolves.toBe(false);
  });
});
