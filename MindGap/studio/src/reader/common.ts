export type Slide = { title: string; text: string; source?: string };
export type Course = { title: string; slides: Slide[]; terms: { term: string; definition: string }[] };
export type ReadOptions = { onProgress?: (fraction: number, message?: string) => void; signal?: AbortSignal };
export type Page = { element: HTMLElement; width: number; height: number; dispose?: () => void };
export const MiB = 1024 * 1024;
export const maxPdf = 192 * MiB;
export const maxPages = 5000;
export class ReaderError extends Error {}
export function check(value: unknown, message = '课件结构不完整，请检查文件或重新导出。'): asserts value {
  if (!value) throw new ReaderError(message);
}
export const clean = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
export const fileTitle = (file: File) => file.name.replace(/\.[^.]+$/, '').trim() || '未命名课件';
export const source = (title: string, n: number) => `${title} · 第 ${n} 页`;
export const format = (file: File) => file.name.split('.').pop()?.toLowerCase();
export function progress({ signal, onProgress }: ReadOptions, fraction: number, message: string) {
  signal?.throwIfAborted();
  onProgress?.(fraction, message);
  signal?.throwIfAborted();
}

// A page change can unmount the previous view before the next one mounts.
// Lease the source, not the canvas/slide DOM, across that short handover.
type Lease<T> = { ready: Promise<T>; stop: AbortController; users: number; expiry?: number };
export function sharedSource<T>() {
  const books = new WeakMap<File, Map<string, Lease<T>>>();
  return (file: File, key: string, open: (lifetime: AbortSignal) => Promise<T>, signal: AbortSignal) => {
    signal.throwIfAborted();
    const slots = books.get(file) ?? new Map<string, Lease<T>>();
    books.set(file, slots);
    let lease = slots.get(key);
    if (!lease) {
      const stop = new AbortController();
      lease = { ready: open(stop.signal), users: 0, stop };
      slots.set(key, lease);
      lease.ready.catch(() => {
        if (slots.get(key) === lease) slots.delete(key);
        stop.abort();
      });
    }
    const current = lease;
    clearTimeout(current.expiry);
    current.users++;
    signal.addEventListener(
      'abort',
      () => {
        if (--current.users > 0) return;
        current.expiry = window.setTimeout(() => {
          if (slots.get(key) === current) slots.delete(key);
          current.stop.abort();
        }, 280);
      },
      { once: true },
    );
    return current.ready;
  };
}

export function messageFor(error: unknown, fallback: string) {
  return error instanceof ReaderError ? error : new ReaderError(fallback, { cause: error });
}
