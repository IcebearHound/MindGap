// One microphone owner per IndexedDB workspace. Never infer abandonment from
// elapsed time: the owner might be paused, hidden or waiting for a disk retry.
const name = 'MindGap.Studio.recording';
type Ownership = 'acquired' | 'busy' | 'unavailable';
let release: (() => void) | undefined;

export function acquireCapture(wait = false): Promise<Ownership> {
  return new Promise((resolve) => {
    if (release) return resolve('busy');
    try {
      const locks = navigator.locks;
      if (!locks) return resolve('unavailable');
      void locks
        .request(name, { ifAvailable: !wait }, (lock) => {
          if (!lock) return resolve('busy');
          // The returned promise, not just a successful request, keeps this
          // lock alive. Closing the page also releases it after a crash.
          return new Promise<void>((done) => {
            release = done;
            resolve('acquired');
          });
        })
        .catch(() => resolve('unavailable'));
    } catch {
      resolve('unavailable');
    }
  });
}

export function releaseCapture() {
  release?.();
  release = undefined;
}
