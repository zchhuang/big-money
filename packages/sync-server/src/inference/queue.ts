// One call at a time per lane. A lane is one profile's calls to one provider,
// so two devices asking at once wait for each other: the second finds what the
// first learned, an answer or a pause. The server is one process
// (docs/big-money/BACKUP.md, the data-folder lock), so memory is enough.
const lanes = new Map<string, Promise<unknown>>();

export function inLane<T>(lane: string, work: () => Promise<T>): Promise<T> {
  const before = lanes.get(lane) ?? Promise.resolve();
  const run = before.then(work, work);
  lanes.set(lane, run);
  const leave = () => {
    if (lanes.get(lane) === run) lanes.delete(lane);
  };
  run.then(leave, leave);
  return run;
}
