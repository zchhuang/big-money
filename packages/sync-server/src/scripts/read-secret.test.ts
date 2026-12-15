import { PassThrough } from 'node:stream';

import { readSecret } from './read-secret';

function terminal() {
  const modes: boolean[] = [];
  const input = Object.assign(new PassThrough(), {
    isTTY: true,
    setRawMode: (isRaw: boolean) => modes.push(isRaw),
  });
  const shown: string[] = [];
  const output = new PassThrough();
  output.on('data', chunk => shown.push(String(chunk)));
  return { input, output, modes, shown };
}

describe('readSecret', () => {
  it('reads a line without showing it, and gives the terminal back', async () => {
    const { input, output, modes, shown } = terminal();
    const secret = readSecret('Key: ', input, output);
    input.write('fixture-kex');
    input.write('\u007fy\r');
    expect(await secret).toBe('fixture-key');
    await new Promise(resolve => output.end(resolve));
    expect(shown.join('')).toBe('Key: \n');
    expect(modes).toEqual([true, false]);
  });

  it('gives nothing when stopped or left empty, and takes piped input', async () => {
    for (const [typed, expected] of [
      ['fixture\u0003', null],
      ['\r', null],
      ['fixture-key\n', 'fixture-key'],
    ] as const) {
      const { input, output } = terminal();
      const secret = readSecret('Key: ', input, output);
      input.end(typed);
      expect(await secret).toBe(expected);
    }
  });
});
