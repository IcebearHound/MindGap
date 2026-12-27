import assert from 'node:assert/strict';
import test from 'node:test';
import { checkSource, cueWindow, nextCheck, previewAnchor } from '../studio/src/anchor/plan.ts';
import { type Anchor, type Note, newLesson } from '../studio/src/core/model.ts';
import { pageOf, timeline } from '../studio/src/core/timeline.ts';

const blank = () => {
  const slides = ['甲', '乙', '丙', '丁'].map((title) => ({ title, text: '' }));
  return { ...newLesson('实习', '讲评', slides, 'jade', '2026-12-20'), duration: 120 };
};

function note(id: string, time: number, pinnedPage?: number): Note {
  return {
    id,
    text: id,
    type: id === '照片' ? 'photo' : 'note',
    time,
    pinnedPage,
    created: '2026-12-20',
    updated: 0,
    star: false,
  };
}

test('字幕窗口以最近的句首为中心，向两端翻看时保留上下文', () => {
  const cues = [1, 5, 7, 12, 40, 43, 46, 49, 52, 60, 65, 70, 110].map((start) => ({
    start,
    end: start + 1,
    text: '一句',
  }));
  const mid = cueWindow(cues, 41);
  assert.deepEqual(
    cues.slice(mid.first, mid.end).map((c) => c.start),
    [7, 12, 40, 43, 46],
  );
  const after = cueWindow(cues, 41, mid.next);
  assert.equal(after.first, mid.end - 1);
  assert.equal(after.previous, mid.first);
  assert.equal(after.away, true);
  assert.equal(cueWindow(cues, 0).first, 0);
  assert.equal(cueWindow(cues, 120).end, cues.length);
  assert.equal(cueWindow(cues, 41, 100).end, cues.length);
  assert.equal(cueWindow([], 0).end, 0);
});

test('直接点字幕保留原始精度；完整试算包含隔页笔记和照片，区分锁定 P1 与按时间跟随', () => {
  const l = blank();
  const start = 15.00056;
  l.cues = [{ start, end: 17, text: '一起看这里' }];
  l.notes = [
    note('后段', 87),
    note('照片', 56),
    note('在句首', start),
    note('之前', 15.0005),
    note('锁定', 56, 0),
  ];
  const previous = timeline(l);
  const snapshot = structuredClone(l);
  const { proposed, moves, others, locked } = previewAnchor(l, 1, start);
  assert.deepEqual(proposed.anchors, { 1: start });
  assert.equal(others, 2);
  assert.equal(locked, 1);
  assert.deepEqual(
    moves.map(({ note, from, to }) => [note.id, from, to]),
    [
      ['在句首', 0, 1],
      ['照片', 1, 2],
      ['后段', 2, 3],
    ],
  );
  assert.deepEqual(
    l.notes.map((n) => pageOf(proposed, n)),
    [3, 2, 1, 0, 0],
  );
  assert.equal(proposed.notes, l.notes);
  assert.deepEqual(l, snapshot);
  assert.equal(previous, timeline(l));
});

test('手输、取消固定按现行规则预览，不跨越其他固定页，不覆盖翻页轨迹', () => {
  const l = blank();
  l.anchors = { 0: 0, 2: 79 };
  const fixed = previewAnchor(l, 1, '00:25.5');
  assert.deepEqual(fixed.proposed.anchors, { 0: 0, 1: 25.5, 2: 79 });
  const free = previewAnchor(fixed.proposed, 1, undefined);
  assert.deepEqual(free.proposed.anchors, l.anchors);
  assert.deepEqual(timeline(free.proposed), timeline(l));
  assert.equal(free.start, 39.5);
  for (const invalid of ['', 0, '01:19', '120', NaN]) assert.throws(() => previewAnchor(l, 1, invalid));
  l.projection = [
    { page: 0, start: 0 },
    { page: 1, start: 15 },
    { page: 0, start: 45 },
  ];
  assert.throws(() => previewAnchor(l, 1, 33), /翻页轨迹/);
});

test('跳至下一处待核对页，跳过手动和强匹配，不重复当前页', () => {
  const rows: Anchor[] = timeline(blank());
  rows[0] = { ...rows[0], method: 'manual', confidence: 1 };
  rows[1] = { ...rows[1], method: 'text', confidence: 0.54 };
  rows[2] = { ...rows[2], method: 'text', confidence: 0.55 };
  assert.equal(nextCheck(rows, 1), 3);
  assert.equal(nextCheck(rows, 3), 1);
  assert.equal(nextCheck(rows.slice(0, 3), 1), undefined);
});

test('播放位置更新不妨碍确认，笔记或原时间轴变化需要重新核对', () => {
  const l = blank();
  assert.doesNotThrow(() => checkSource(l, { ...l, pos: 17 }));
  assert.throws(() => checkSource(l, { ...l, notes: [note('新笔记', 7)] }), /重新打开/);
  assert.throws(() => checkSource(l, { ...l, anchors: { 1: 4 } }), /重新打开/);
  assert.throws(() => checkSource(l, { ...l, projection: [{ page: 0, start: 0 }] }), /重新打开/);
});
