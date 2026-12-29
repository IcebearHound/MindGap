import { matchCopy, readFile } from '../core/vault.ts';
import { recoverCopy } from './phone.ts';
import { useProtection, type Copy } from './state.ts';

async function matches(id: string, restored: Blob, signal: AbortSignal) {
  try {
    const actual = await readFile(id);
    if (actual.size !== restored.size) return false;
    const chunk = 512 * 1024;
    for (let p = 0; p < actual.size; p += chunk) {
      signal.throwIfAborted();
      const [a, b] = await Promise.all(
        [actual, restored].map(async (file) => new Uint8Array(await file.slice(p, p + chunk).arrayBuffer())),
      );
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    }
    return true;
  } catch {
    signal.throwIfAborted();
    return false;
  }
}

export async function verifyCopy(
  copy: Copy,
  progress: (n: number, message?: string) => void,
  signal: AbortSignal,
) {
  const checked = await recoverCopy(
    copy,
    (n) => progress(n, '正在核对课堂和附件'),
    signal,
    (id, blob) => matches(id, blob, signal),
  ).catch(() => {
    signal.throwIfAborted();
    if (useProtection.getState().copy?.id === copy.id && useProtection.getState().phase === 'ready')
      useProtection.setState({ phase: 'damaged' });
    throw Error('未能完整核验副本。当前资料未更改，请先将学习包另存至安全位置。');
  });
  signal.throwIfAborted();
  await matchCopy(checked.row);
  const names = checked.workspace.lessons
    .flatMap((l) => l.files)
    .filter((f) => checked.files.has(f.id))
    .map((f) => f.name);
  return { names, repair: () => matchCopy(checked.row, checked.files) };
}
