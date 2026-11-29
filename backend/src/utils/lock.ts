// One user's changes run one at a time.
//
// With SQLite every change was a single synchronous step, so a replan could
// never see a task half edited or a block half removed. Prisma calls are
// asynchronous, so that guarantee has to be made explicitly: anything that
// changes a user's data takes that user's lock first. Other users are not
// held up.
//
// The lock is not re-entrant. Take it at the outermost level only: in a
// router, or around the planning step. Services never take it themselves.

const tails = new Map<string, Promise<void>>();

export function withUserLock<T>(
  userId: string,
  fn: () => Promise<T>
): Promise<T> {
  const previous = tails.get(userId) ?? Promise.resolve();
  const run = previous.then(fn);
  // The next caller waits for this one to settle, whether it worked or not.
  const tail = run.then(
    () => undefined,
    () => undefined
  );
  tails.set(userId, tail);
  void tail.then(() => {
    if (tails.get(userId) === tail) tails.delete(userId);
  });
  return run;
}
