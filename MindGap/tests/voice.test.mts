import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  blank,
  newLesson,
  newAttachment,
  parsePackage,
  parsePhoneSnapshot,
  readerNotice,
  storedWorkspace,
  openStored,
  type Voice,
  type Note,
  type Lesson,
  type Workspace,
} from '../studio/src/core/model.ts';
import { draftCard, reviseCard } from '../studio/src/core/cardBack.ts';
import { challenge, assess, isObjective } from '../studio/src/core/practice.ts';
import {
  blankIn,
  spokenPrompt,
  wordHint,
  clipLength,
  clipRange,
  recording,
  sameTrack,
  voiceStamp,
  matchingVoice,
  removeAttachment,
  checksRecording,
  matchesRecording,
} from '../studio/src/core/voice.ts';
import { mergeWorkspace, pack, unpack, snapshot, remapCopy } from '../studio/src/core/handoff.ts';
import { reconcile } from '../studio/src/network/reconcile.ts';
import { suggestions, cueReference, forCue } from '../studio/src/voice/cue.ts';

const file = new Blob(['Synthetic speech for the test'], { type: 'audio/wav' });
const stamp = await voiceStamp(file);

test('转写制卡不越过字幕首尾，拒绝缺少录音、范围不完整和过长或过短的语句', () => {
  const l = lesson(),
    cue = { start: 32.934, end: 39.483, text: '按行计数是两次。先对课程号去重，才知道是同一门课。' };
  assert.deepEqual(forCue(l, cue).clip, { audio: l.audio, duration: 85, from: 330, to: 394 });
  assert.deepEqual(forCue(l, { ...cue, start: 2.2, end: 2.6 }).clip, {
    audio: l.audio,
    duration: 85,
    from: 22,
    to: 26,
  });
  assert.equal(forCue({ ...l, audio: undefined }, cue).clip, undefined);
  for (const values of [
    { end: 33.21 },
    { start: 2 },
    { text: ' ' },
    { text: '甲'.repeat(1801) },
    { end: 90 },
    { start: -2 },
    { end: NaN },
  ]) {
    const r = forCue(l, { ...cue, ...values });
    assert.equal(r.clip, undefined);
    assert.ok(r.reason);
  }
});

test('原句挖空只认原文，重复出现的字词全部隐藏，保留公式和标点', () => {
  const text = 'COUNT(*) 计算行数，COUNT(*) 也会数到左表的这一行。';
  const result = blankIn(text, ' COUNT(*) ');
  assert.deepEqual(result, {
    question: '补全原句 · 【　】 计算行数，【　】 也会数到左表的这一行。',
    answer: 'COUNT(*)',
    count: 2,
  });
  assert.equal(blankIn('前 [x+y] 后', '[x+y]')?.question, '补全原句 · 前 【　】 后');
  assert.equal(blankIn('频率是 5.7 Hz', '5.7')?.answer, '5.7');
  for (const off of ['', '   ', '行数与个数', '不存在', '…', '(*)', text])
    assert.equal(blankIn(text, off), undefined);
  assert.equal(blankIn('五五五。', '五'), undefined);
  assert.equal(blankIn('甲'.repeat(900) + '乙', '甲'), undefined);
  const tokens = suggestions(text, [
    { term: '行数', definition: '' },
    { term: '虚构', definition: '' },
  ]);
  assert.equal(tokens[0], '行数');
  assert.ok(tokens.includes('COUNT(*)'));
  assert.ok(tokens.every((word) => text.includes(word) && !!blankIn(text, word)));
  assert.equal(tokens.length, new Set(tokens).size);
  assert.ok(tokens.length <= 5);
});

test('回忆提示只按留存的原句给出长度、重复次数和长词首字，不把改写过的核对要点当成原词', () => {
  const l = lesson();
  const cue = { start: 47.1, end: 50.9, text: '课程号去重以后再计数，课程号去重是关键。' };
  const { clip } = forCue(l, cue);
  const { question, answer } = blankIn(cue.text, '课程号去重')!;
  const card = draftCard(l, 0, {
    voice: { ...clip!, stamp },
    answer,
    basis: { kind: 'note', refs: [cueReference(l, 0, cue)] },
  });
  card.question = question;
  assert.equal(wordHint(card), '这 2 处填同样的内容。空缺处有 5 个汉字。开头是「课」。');
  assert.equal(wordHint({ ...card, answer: '课程编号' }), undefined);
  assert.equal(wordHint({ ...card, voice: undefined }), undefined);
  assert.equal((spokenPrompt(question)!.match(/此处填空/g) ?? []).length, 2);
  assert.equal(spokenPrompt('普通问题'), undefined);
});

test('直接制卡保存原句出处，无额外疑问笔记，另存副本仍回到建卡时的原句', () => {
  const l = lesson();
  l.notes = [];
  l.cards = [];
  const cue = { start: 47.031, end: 50.92, text: '声音的传播需要介质。' };
  l.cues = [cue];
  const { clip } = forCue(l, cue);
  const draft = draftCard(l, 0, {
    voice: { ...clip!, stamp },
    answer: '',
    basis: { kind: 'note', refs: [cueReference(l, 0, cue)] },
  });
  const mask = blankIn(cue.text, '介质')!;
  const saved = reviseCard(l, draft, mask.question, mask.answer);
  assert.equal(challenge(l, saved).hint, '空缺处有 2 个汉字。');
  assert.equal(spokenPrompt(saved.question), '补全原句 · 声音的传播需要（此处填空）。');
  assert.equal(wordHint({ ...saved, answer: '已另写了核对要点' }), undefined);
  assert.equal(wordHint({ ...saved, question: '哪两个字？' }), undefined);
  assert.equal(wordHint({ ...saved, basis: undefined }), undefined);
  l.cards.push(saved);
  assert.equal(matchingVoice(l, undefined, clip!), saved);
  assert.equal(matchingVoice(l, 'query', clip!), undefined);
  cue.text = '新转写';
  const pack = remapCopy({ incoming: notebook(l), files: new Map([[l.audio!, file]]) });
  const copy = pack.incoming.lessons[0],
    c = copy.cards[0],
    ref = c.basis!.refs[0];
  assert.equal(ref.quote, '声音的传播需要介质。');
  assert.equal(ref.lesson, copy.id);
  assert.equal(ref.time, 47.031);
  assert.equal(c.time, 47.1);
  assert.equal(c.voice?.audio, copy.audio);
  assert.equal(copy.notes.length, 0);
  assert.equal(c.note, undefined);
  parsePackage(pack.incoming);
});

function lesson() {
  const l = newLesson(
    '声学',
    '一段示例',
    [{ title: '声音的传播', text: '声音的传播需要介质。' }],
    'iris',
    '2026-12-29',
  );
  const track = newAttachment(file, '示例.wav', 'audio');
  l.files.push(track);
  l.audio = track.id;
  l.duration = 85;
  const n: Note = {
    id: 'question',
    star: false,
    created: l.date,
    updated: 1,
    type: 'question',
    time: 48,
    text: '传播需要什么条件？',
  };
  l.notes.push(n);
  const voice: Voice = { audio: l.audio, from: 471, to: 509, duration: l.duration, stamp };
  const c = draftCard(l, 0, { note: n, voice, answer: '需要介质。' });
  l.cards.push(c);
  return l;
}
function notebook(l: Lesson): Workspace {
  return { ...blank(), lessons: [l], active: l.id };
}

test('保存范围以十分之一秒计，卡背允许只留原声，时间无需移动到疑问标记', () => {
  const l = lesson(),
    c = l.cards[0],
    v = c.voice!;
  assert.equal(clipLength(v), '3.8 秒');
  assert.equal(clipRange(v), '00:47.1 – 00:50.9');
  assert.equal(c.time, 47.1);
  assert.equal(l.notes[0].time, 48);
  assert.equal(matchingVoice(l, 'question', v), c);
  assert.equal(matchingVoice(l, 'question', { ...v, to: 510 }), undefined);
  assert.equal(matchingVoice(l, 'second', v), undefined);
  const next = reviseCard(l, c, '什么条件？', '');
  assert.equal(next.answer, '');
  assert.deepEqual(next.voice, v);
  assert.throws(() => reviseCard(l, c, '  ', ''));
  assert.throws(() => reviseCard(l, { ...c, voice: undefined }, '普通卡', ''));
  c.archived = true;
  assert.equal(matchingVoice(l, 'question', v), undefined);
});

test('原声回忆只记自评，提前试听、提示、独立作答分别记录', () => {
  const l = lesson(),
    c = l.cards[0];
  assert.equal(isObjective(c), false);
  assert.equal(challenge(l, c).label, '原声卡');
  for (const support of [undefined, 'hint', 'solution'] as const) {
    const r = assess({ ...c, support }, challenge(l, c), '我的回答', true, false, c.due);
    assert.equal(r.attempt.self, true);
    assert.equal(r.attempt.support, support);
    assert.equal(r.attempt.hint, !!support);
    assert.equal(r.passed, !support);
    assert.equal(r.step, support ? 0 : 1);
  }
});

test('只为包含原声卡的备份升级格式，保留旧学习包和板面隐私说明', () => {
  const l = lesson();
  const older = newLesson('物理', '普通课堂', [{ title: '例题', text: '内容' }], 'iris', l.date);
  const w = { ...notebook(l), lessons: [l, older] };
  assert.equal(storedWorkspace(w).version, 5);
  assert.equal(storedWorkspace(snapshot(w, older.id)).version, 2);
  assert.equal(storedWorkspace(snapshot(w, l.id)).version, 5);
  assert.equal(openStored(storedWorkspace(w)).version, 2);
  assert.deepEqual(parsePackage(storedWorkspace(w)).lessons[0].cards, l.cards);
  assert.deepEqual(parsePhoneSnapshot(storedWorkspace(w)).lessons[0].cards, l.cards);
  assert.match(readerNotice([l]), /0\.13\.0/);
  assert.equal(readerNotice([older]), '');
  const withBoard = structuredClone(l);
  Object.assign(withBoard.notes[0], { board: {} });
  assert.match(readerNotice([withBoard]), /完整原图/);
  assert.throws(() => parsePackage({ ...w, version: 6 }));
});

test('拒绝不完整、越界、混用客观题或指向别课附件的原声卡', () => {
  const l = lesson(),
    w = notebook(l);
  const v = l.cards[0].voice!;
  for (const change of [
    { from: 470.1 },
    { to: 474 },
    { from: -1 },
    { to: 740 },
    { to: 851 },
    { stamp: 'bad' },
    { audio: 'demo' },
    { audio: 'other' },
  ]) {
    const bad = structuredClone(w);
    const c = bad.lessons[0].cards[0];
    c.voice = { ...v, ...change };
    c.time = c.voice.from / 10;
    assert.throws(() => parsePackage(bad));
  }
  for (const edit of [{ time: 48 }, { topic: 'mid' }]) {
    const bad = structuredClone(w);
    Object.assign(bad.lessons[0].cards[0], edit);
    assert.throws(() => parsePackage(bad));
  }
  const foreign = lesson();
  const ref = { ...v, audio: foreign.audio };
  assert.throws(() => recording(l, ref));
  const bad = structuredClone(l);
  bad.files[0].kind = 'file';
  assert.throws(() => parsePackage(notebook(bad)));
  assert.throws(() => recording(bad, v));
});

test('旧录音可追溯，主动移除只解除关联，保留原记录，不能误用新录音', () => {
  const l = lesson(),
    c = l.cards[0],
    v = c.voice!;
  assert.throws(() => removeAttachment(l, l.audio!));
  const replacement = newAttachment(file, '第二份.wav', 'audio');
  l.files.push(replacement);
  l.audio = replacement.id;
  l.duration = 49;
  assert.equal(sameTrack(l, c), false);
  assert.equal(recording(l, v).audio, v.audio);
  assert.equal(recording(l, v).duration, 85);
  const old = notebook(l);
  parsePackage(old);
  const key = v.audio!;
  removeAttachment(l, key);
  assert.equal(v.audio, undefined);
  assert.equal(l.files.length, 1);
  assert.equal(c.answer, '需要介质。');
  assert.equal(c.time, 47.1);
  assert.throws(() => recording(l, v), /移除/);
  parsePackage(old);
});

test('异机另存会重映射所有音轨与疑问，完整合并不增加录音，保留提前翻面状态', async () => {
  const l = lesson(),
    w = notebook(l);
  l.cards[0].support = 'solution';
  const value = await pack(
    w,
    async (id) => {
      assert.equal(id, l.audio);
      return file;
    },
    'sample-only',
    () => {},
  );
  const restored = await unpack(new File([value], 'sample.mgpack'), 'sample-only', () => {});
  assert.equal(restored.files.size, 1);
  assert.equal(await voiceStamp(restored.files.get(l.audio!)!), stamp);
  const fresh = mergeWorkspace(blank(), restored, 'restore');
  const copy = mergeWorkspace(fresh.workspace, restored, 'copy');
  const other = copy.workspace.lessons[1];
  assert.notEqual(other.audio, l.audio);
  assert.equal(other.cards[0].voice!.audio, other.audio);
  assert.equal(other.cards[0].voice!.stamp, stamp);
  assert.equal(other.cards[0].note, other.notes[0].id);
  assert.equal(await voiceStamp(copy.files.get(other.audio!)!), stamp);
  const before = structuredClone(w);
  delete before.lessons[0].cards[0].support;
  const merged = mergeWorkspace(before, restored, 'append');
  assert.equal(merged.files.size, 0);
  assert.equal(merged.workspace.lessons[0].cards.length, 1);
  assert.equal(merged.workspace.lessons[0].cards[0].support, 'solution');
});

test('拷贝自制示例不把内置原声当成私人附件', () => {
  const l = lesson();
  l.audio = 'demo';
  l.files = [];
  l.sample = 'sql';
  l.cards[0].voice!.audio = 'demo';
  const pack = remapCopy({ incoming: notebook(l), files: new Map() });
  const copy = pack.incoming.lessons[0];
  assert.equal(copy.audio, 'demo');
  assert.equal(copy.cards[0].voice?.audio, 'demo');
  assert.doesNotMatch(readerNotice([copy]), /完整录音/);
  parsePackage(pack.incoming);
});

test('个人录音恰好叫 demo，制作副本也必须重新绑定到自己的附件', () => {
  const l = lesson();
  l.audio = 'demo';
  l.files[0].id = 'demo';
  l.cards[0].voice!.audio = 'demo';
  const pack = remapCopy({ incoming: notebook(l), files: new Map([['demo', file]]) });
  const copy = pack.incoming.lessons[0];
  assert.notEqual(copy.audio, 'demo');
  assert.equal(copy.audio, copy.files[0].id);
  assert.equal(copy.audio, copy.cards[0].voice?.audio);
  assert.equal(pack.files.get(copy.audio!), file);
  assert.match(readerNotice([copy]), /完整录音/);
  parsePackage(pack.incoming);
});

test('补回录音时，内容必须与用到它的所有卡片一致，包括已归档的卡', () => {
  const l = lesson(),
    id = l.audio!;
  l.cards[0].archived = true;
  assert.equal(checksRecording(l, id), true);
  assert.equal(matchesRecording(l, id, stamp), true);
  assert.equal(matchesRecording(l, id, '0'.repeat(64)), false);
  l.cards.push({ ...l.cards[0], id: 'another', voice: { ...l.cards[0].voice!, stamp: 'f'.repeat(64) } });
  assert.equal(matchesRecording(l, id, stamp), false);
  assert.equal(checksRecording(l, 'other'), false);
  assert.equal(matchesRecording(l, 'other', stamp), true);
});

test('两端同时编辑，仍在使用的旧录音必须随原声卡保留', () => {
  const l = lesson();
  const replacement = newAttachment(file, '新原件.wav', 'audio');
  const base = notebook({ ...l, cards: [], audio: replacement.id, files: [...l.files, replacement] });
  const local = structuredClone(base),
    cloud = structuredClone(base);
  removeAttachment(local.lessons[0], l.audio!);
  cloud.lessons[0].cards.push(l.cards[0]);
  const pair = reconcile(base, local, cloud);
  assert.equal(pair.problem, '');
  assert.equal(pair.pending, 0);
  const received = pair.result.lessons[0];
  assert.equal(received.files.length, 2);
  assert.equal(recording(received, received.cards[0].voice!).audio, l.audio);
  parsePackage(pair.result);
});

test('分块核对覆盖中间位置，拒绝空文件，同大小替换可辨别，能随时中断', async () => {
  const data = new Uint8Array(4 * 1024 * 1024 + 1);
  const bytes = new Blob([data]);
  const updates: number[] = [];
  const before = await voiceStamp(bytes, undefined, (p) => updates.push(p));
  data[data.length >> 1] = 1;
  assert.notEqual(await voiceStamp(new Blob([data])), before);
  assert.deepEqual(updates, [99, 100]);
  await assert.rejects(voiceStamp(new Blob([])), /空/);
  const signal = new AbortController();
  await assert.rejects(
    voiceStamp(bytes, signal.signal, () => signal.abort()),
    { name: 'AbortError' },
  );
  await assert.rejects(voiceStamp(bytes, signal.signal), { name: 'AbortError' });
});
