// The recorder pauses at the first write failure. A few queued events and
// the stop event can still arrive. Keep failed, encoded pieces only; the
// regular, already-written recording stays in the vault's "take" store.
const maxPieces = 8;
const maxBytes = 8 * 1024 * 1024;

// A WebM fragment need not start at a decodable boundary. Preserve the
// continuous prefix including the file header, never splice across a hole.
export function splitRecording(
  stored: Map<number, Blob>,
  memory?: {
    pending: Map<number, Blob>;
    count: number;
  },
  type = 'audio/webm',
) {
  const rows = new Map(stored);
  for (const [i, piece] of memory?.pending ?? []) rows.set(i, piece);
  const pieces: Blob[] = [];
  for (let i = 0; rows.has(i); i++) {
    const blob = rows.get(i);
    if (!blob?.size) break;
    pieces.push(blob);
    rows.delete(i);
  }
  // Keep the original sequence numbers for the raw fragments. Re-indexing
  // the surviving tail after a crash would silently edit the timeline.
  return {
    file: pieces.length ? new Blob(pieces, { type }) : undefined,
    gap: rows.size > 0 || (!!memory && pieces.length !== memory.count),
    count: pieces.length,
    rest: new Map([...rows].filter(([, part]) => part.size > 0).sort(([a], [b]) => a - b)),
  };
}

export type RecordingParts = ReturnType<typeof splitRecording>;

export function recoverableAudio(stored: Map<number, Blob>, memory?: Parameters<typeof splitRecording>[1]) {
  const { file, gap } = splitRecording(stored, memory);
  if (!file) throw Error(gap ? '首段声音缺失，无法另存为可回放文件。' : '没有找到可另存的录音片段。');
  return { file, gap };
}

// Part numbers start at one in the user-facing copy. Do not include any
// course, account or note identifiers. The .part entries are not recordings.
export async function fragmentArchive(parts: RecordingParts, includePrefix: boolean) {
  if (!parts.rest.size) throw Error('没有可保留的零散片段。');
  const { ZipWriter, BlobWriter, TextReader, BlobReader } = await import('@zip.js/zip.js');
  const zip = new ZipWriter(new BlobWriter('application/zip'), { useWebWorkers: false, level: 0 });
  const prefix = includePrefix ? parts.file : undefined;
  const note = [
    '知隙 · 中断的课堂录音',
    '第 ' + (parts.count + 1) + ' 段缺失。文件编号从 1 开始，顺序对应原录音。',
    prefix
      ? 'start.webm 是缺口前的连续录音。请回听核对。'
      : parts.count
        ? '缺口前的连续录音另存于课堂中。'
        : '录音首段缺失，没有可直接回放的开头。',
    '后缀为 .part 的文件保留原始录音数据，不能单独播放。请勿跨过缺口直接拼接。',
    '这个压缩包未加密。请妥善保存，避免泄露课堂声音。',
  ];
  await zip.add('说明.txt', new TextReader(note.join('\r\n')));
  if (prefix) await zip.add('start.webm', new BlobReader(prefix));
  for (const [index, blob] of parts.rest)
    await zip.add(String(index + 1).padStart(8, '0') + '.part', new BlobReader(blob));
  return zip.close();
}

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
    // Only for copying a stopped recorder. Wait for the final write,
    // without retrying it or consuming the in-memory emergency buffer.
    snapshot() {
      return tail.then(() => ({ pending: new Map(pending), count: sequence }));
    },
    get blocked() {
      return !!pending.size || lost;
    },
    get lost() {
      return lost;
    },
  };
}
