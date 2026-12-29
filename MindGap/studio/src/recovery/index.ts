import { parsePhoneSnapshot, uid } from '../core/model.ts';
import type { StoredWorkspace } from '../core/model.ts';
import type { Active, Copy, Inspection, Receipt } from './state.ts';

export function receipt(workspace: StoredWorkspace, old: Receipt | undefined, changed: Set<string>): Receipt {
  const slots = new Map(old?.slots);
  return {
    id: uid(),
    slots: workspace.lessons.flatMap((l) =>
      l.files.map(({ id }): [string, string] => [id, (!changed.has(id) && slots.get(id)) || uid()]),
    ),
  };
}
export function needsChoice(row: Active | undefined, inspection: Inspection) {
  const { copy } = inspection;
  if (!row) return !!(inspection.known || inspection.damaged || inspection.disabled || copy);
  return (
    !!copy &&
    (copy.revision > row.revision || (copy.revision === row.revision && copy.id !== row.receipt?.id))
  );
}
export function entries(row: Active) {
  const refs = row.receipt;
  const files = row.workspace.lessons.flatMap((l) => l.files);
  const slots = new Map(refs?.slots);
  const used = new Set([refs?.id]);
  if (!refs || slots.size !== files.length || slots.size !== refs.slots.length)
    throw Error('副本的附件目录与课堂不匹配。');
  return files.map((desc) => {
    const slot = slots.get(desc.id);
    if (!slot || used.has(slot) || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(slot))
      throw Error('副本的附件标识不完整。');
    used.add(slot);
    return { desc, slot };
  });
}
export function parseIndex(text: string, copy: Copy) {
  const row = JSON.parse(text) as Active;
  if (!row?.receipt || row.receipt.id !== copy.id || row.revision !== copy.revision)
    throw Error('副本时间和目录不一致。');
  const workspace = parsePhoneSnapshot(row.workspace);
  const refs = entries(row);
  if (
    workspace.lessons.length !== copy.lessons ||
    refs.length !== copy.count ||
    refs.reduce((a, { desc }) => a + desc.size, copy.index) !== copy.bytes
  )
    throw Error('课堂数量或附件大小与副本不一致。');
  return { row, workspace, refs };
}
