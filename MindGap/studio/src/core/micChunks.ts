// The recorder pauses at the first write failure. A few queued events and
// the stop event can still arrive. Keep failed, encoded pieces only; the
// regular, already-written recording stays in the vault's "take" store.
const maxPieces = 8;
const maxBytes = 8 * 1024 * 1024;

export function micChunks(
  write: (index: number, blob: Blob) => Promise<unknown>,
  onFailure: (lost: boolean) => void,
) {
  const pending = new Map<number, Blob>();
  let sequence = 0,
    bytes = 0,
    lost = false;
  let tail = Promise.resolve();
  function append(blob: Blob) {
    if (!blob.size) return;
    const index = sequence++;
    tail = tail.then(async () => {
      try {
        await write(index, blob);
      } catch {
        if (pending.size < maxPieces && bytes + blob.size <= maxBytes) {
          pending.set(index, blob);
          bytes += blob.size;
        } else lost = true;
        onFailure(lost);
      }
    });
  }
  function retry() {
    // Serialize with normal writes, including the final recorder event. A
    // retry replaces the original key, never appends an out-of-order tail.
    const attempt = tail.then(async () => {
      for (const [index, blob] of pending) {
        await write(index, blob);
        pending.delete(index);
        bytes -= blob.size;
      }
    });
    // The caller sees the rejection; leave the queue usable for another try.
    tail = attempt.catch(() => {});
    return attempt;
  }
  return {
    append,
    retry,
    get blocked() {
      return !!pending.size || lost;
    },
    get lost() {
      return lost;
    },
  };
}
