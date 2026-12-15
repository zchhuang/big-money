import type { Readable, Writable } from 'node:stream';

type Terminal = Readable & {
  isTTY?: boolean;
  setRawMode?: (isRaw: boolean) => unknown;
};

/**
 * Asks for one line and shows nothing of it, so that a key is in no command,
 * shell history or screen. Piped input is read the same way. Null when the
 * person stops (Ctrl+C) or gives nothing.
 */
export function readSecret(
  prompt: string,
  input: Terminal = process.stdin,
  output: Writable = process.stderr,
): Promise<string | null> {
  output.write(prompt);
  // Raw: the terminal itself would show what is typed.
  if (input.isTTY) input.setRawMode?.(true);
  return new Promise(resolve => {
    let line = '';
    function finish(value: string | null) {
      input.off('data', read);
      input.off('end', end);
      if (input.isTTY) input.setRawMode?.(false);
      input.pause();
      output.write('\n');
      resolve(value?.trim() || null);
    }
    function end() {
      finish(line);
    }
    function read(chunk: Buffer | string) {
      for (const char of String(chunk)) {
        if (char === '\r' || char === '\n') return finish(line);
        if (char === '\u0003') return finish(null);
        if (char === '\u0004') return finish(line);
        if (char === '\u007f' || char === '\b') line = line.slice(0, -1);
        else line += char;
      }
    }
    input.on('data', read);
    input.on('end', end);
    input.resume();
  });
}
