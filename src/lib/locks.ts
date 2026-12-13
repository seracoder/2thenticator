// Cross-context mutual exclusion. Extension pages and the service worker share one origin, so
// Web Locks serialise them; where the API is missing (unit tests) fall back to an in-process queue.
const queues = new Map<string, Promise<unknown>>();

export async function withLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  if (locks?.request) {
    return locks.request(`2thenticator:${name}`, fn) as Promise<T>;
  }
  const prev = queues.get(name) ?? Promise.resolve();
  const run = prev.then(fn, fn);
  queues.set(name, run.catch(() => undefined));
  return run;
}
