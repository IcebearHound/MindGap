import type { Lesson, Source } from '../core/model.ts';
import { best, candidates, queryOf, type Focus, type SelectText } from './search/rank.ts';
export { literalRefs, pageSource, sources } from './search/passages.ts';

type Task = {
  id: number;
  query: string;
  texts: string[];
  resolve: (scores: number[]) => void;
  reject: (error: Error) => void;
};
let worker: Worker | undefined;
let seq = 0,
  generation = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
const jobs: Task[] = [];

function close(reason: Error) {
  generation++;
  clearTimeout(timer);
  for (const job of jobs.splice(0)) job.reject(reason);
  worker?.terminate();
  worker = undefined;
}

// Called before local generation/OCR and when the semantic worker is idle.
export function stopIndex() {
  close(Error('语义引擎已释放。'));
}

// Dispatch just one batch at a time. Queued queries don't time out while
// another lesson is being encoded, and an old worker can't stop its successor.
function next() {
  clearTimeout(timer);
  if (!jobs.length) {
    timer = setTimeout(stopIndex, 90000);
    return;
  }
  try {
    if (!worker) {
      const current = new Worker(new URL('./semantic.worker.ts', import.meta.url), { type: 'module' });
      worker = current;
      current.onerror = (e) => {
        if (current !== worker) return;
        e.preventDefault();
        close(Error('本机语义引擎未能启动。'));
      };
      current.onmessage = (e) => {
        if (current !== worker) return;
        const { id, scores, error } = e.data;
        const job = jobs[0];
        if (!job || job.id !== id) return;
        if (
          error ||
          !Array.isArray(scores) ||
          scores.length !== job.texts.length ||
          !scores.every(Number.isFinite)
        ) {
          close(Error(error || '本机语义引擎返回了无效结果。'));
          return;
        }
        jobs.shift();
        job.resolve(scores);
        next();
      };
    }
    const { id, query, texts } = jobs[0];
    timer = setTimeout(() => close(Error('本机语义检索超时。')), 45000);
    worker.postMessage({ id, query, texts, base: new URL('./', document.baseURI).href });
  } catch (e) {
    close(e instanceof Error ? e : Error('本机语义引擎未能启动。'));
  }
}

export function semantic(query: string, texts: string[], interrupts: AbortSignal[] = []): Promise<number[]> {
  if (!texts.length) return Promise.resolve([]);
  let job: Task;
  function cancel() {
    // Unsent work can be removed. Let an in-flight batch finish and warm the
    // shared cache; its promise is already settled when the reply arrives.
    const at = jobs.indexOf(job);
    if (at > 0) jobs.splice(at, 1);
    job.reject(new DOMException('已停止等待语义检索。', 'AbortError'));
  }
  return new Promise<number[]>((resolve, reject) => {
    job = { id: ++seq, query, texts, resolve, reject };
    for (const signal of interrupts) {
      signal.throwIfAborted();
      signal.addEventListener('abort', cancel);
    }
    jobs.push(job);
    if (jobs.length === 1) next();
  }).finally(() => {
    for (const signal of interrupts) signal.removeEventListener('abort', cancel);
  });
}

// One question can have several passage searches and several sentence checks.
// Share their fallback decision, never a failure flag on the worker itself.
export function searchSession(stop?: AbortSignal, keywords?: AbortSignal) {
  const interrupts = [stop, keywords].filter((signal) => signal !== undefined);
  let failed = false;
  return {
    get warning() {
      if (keywords?.aborted) return '本次已改用原文关键词检索。';
      if (failed) return '本机语义模型暂不可用，已按原文关键词检索。';
    },
    async score(query: string, texts: string[], start = generation) {
      stop?.throwIfAborted();
      if (failed || keywords?.aborted) return [];
      try {
        if (start !== generation) throw Error('语义引擎已释放。');
        return await semantic(query, texts, interrupts);
      } catch {
        stop?.throwIfAborted();
        failed = true;
        return [];
      }
    },
  };
}

export type Ranked = Source & { score: number; semantic?: number };
export async function findEvidence(
  ls: Lesson[],
  question: string,
  focus?: Focus,
  limit = 5,
  select?: SelectText,
  session = searchSession(),
) {
  const q = queryOf(question);
  const empty = { choices: [] as Source[], warning: undefined as string | undefined, matched: false };
  if (!q.usable || !ls.length || !(limit > 0)) return empty;
  const start = generation;
  const rows = await candidates(ls, q, focus, select);
  if (!rows.length) return empty;
  const sims = await session.score(
    q.query,
    rows.map((r) => r.doc),
    start,
  );
  const choices = best(rows, sims.length ? sims : undefined, Math.floor(limit));
  return { choices, warning: session.warning, matched: choices.length > 0 };
}
