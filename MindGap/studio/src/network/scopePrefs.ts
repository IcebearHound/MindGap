import type { Session } from './account.ts';
import { type Bytes, open, seal, stringOf, utf8 } from './codec.ts';

export type Selection = { stamp: string; paused: readonly string[] };
export type SelectionBox = { stamp: string; box: Bytes };
export const allLessons: Selection = { stamp: '', paused: [] };

export const selectionKey = (site: string, s: Session) => 'MG/paused/1/' + site + '/' + s.tag;
const failure = () =>
  Error('无法读取本机保存的同步范围。为避免上传已暂停的课堂，已停止同步。请先在原设备备份资料。');

function ordered(ids: unknown) {
  if (!Array.isArray(ids) || ids.some((x) => typeof x !== 'string' || !/^[a-zA-Z0-9_-]{1,160}$/.test(x)))
    throw failure();
  return [...new Set<string>(ids)].sort();
}

export async function readSelection(site: string, s: Session, stored?: SelectionBox): Promise<Selection> {
  if (stored === undefined) return allLessons;
  try {
    if (!stored?.stamp || typeof stored.stamp !== 'string') throw failure();
    const clear = await open(s.key, stored.box, selectionKey(site, s) + '/' + stored.stamp);
    return { stamp: stored.stamp, paused: ordered(JSON.parse(stringOf(clear))) };
  } catch {
    throw failure();
  }
}

export async function writeSelection(site: string, s: Session, ids: readonly string[]) {
  const paused = ordered(ids);
  const stamp = crypto.randomUUID();
  const box = await seal(s.key, utf8(JSON.stringify(paused)), selectionKey(site, s) + '/' + stamp);
  return { selection: { stamp, paused }, record: { stamp, box } };
}
