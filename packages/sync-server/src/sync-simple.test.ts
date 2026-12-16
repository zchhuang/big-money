import { rmSync, writeFileSync } from 'node:fs';

import { sync } from './sync-simple';
import { getPathForGroupFile } from './util/paths';
import type { GroupId } from './util/paths';

it('fills in a message file that a power cut left empty', () => {
  const groupId = 'power-cut' as GroupId;
  const file = getPathForGroupFile(groupId);
  writeFileSync(file, '');
  onTestFinished(() => rmSync(file));

  const message = {
    timestamp: '2026-12-16T00:00:00.000Z-0000-0123456789abcdef',
    isEncrypted: false,
    content: new Uint8Array([1]),
  };
  sync([message], '1970', groupId);
  expect(sync([], '1970', groupId).newMessages).toHaveLength(1);
});
