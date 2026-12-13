import { createInterface } from 'node:readline/promises';
import type { Readable, Writable } from 'node:stream';

/**
 * Asks the owner to type "restore" to restore a backup this server has no
 * record of. Anything else is a no, and so is the end of input (a closed or
 * empty pipe, or a script that sends nothing), so a restore never goes ahead
 * unattended by accident. `echo restore | …` confirms from a script.
 */
export async function confirmRestore(
  input: Readable,
  output: Writable,
): Promise<boolean> {
  const prompt = createInterface({ input, output });
  // A last line with no newline reaches only the 'line' event, just before
  // 'close': keep it, so `printf restore | …` confirms too.
  let lastLine = '';
  prompt.on('line', line => {
    lastLine = line;
  });
  const ended = new Promise<string>(resolve =>
    prompt.once('close', () => resolve(lastLine)),
  );
  try {
    const answer = await Promise.race([
      prompt.question('Type "restore" if this is your backup: '),
      ended,
    ]);
    return answer.trim() === 'restore';
  } catch {
    return false;
  } finally {
    prompt.close();
  }
}
