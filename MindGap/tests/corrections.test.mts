import { test } from 'node:test';
import assert from 'node:assert/strict';
import { produce } from 'immer';
import {
  blank,
  newLesson,
  parsePackage,
  storedWorkspace,
  openStored,
  type Turn,
} from '../studio/src/core/model.ts';
import { digest, insightSources } from '../studio/src/core/digest.ts';
import { records } from '../studio/src/journal/evidence.ts';
import { nextStep } from '../studio/src/journal/step.ts';
import { remapCopy } from '../studio/src/core/handoff.ts';
import { checkedSource, revisions } from '../studio/src/core/corrections.ts';
import { prepareResponse, sourceLines, suggestedSources } from '../studio/src/ui/response.ts';
import { resolveCitation } from '../studio/src/ui/citation.ts';
import { ask } from '../studio/src/grounding/ask.ts';
import { collect } from '../studio/src/grounding/collect.ts';
import { studyText } from '../studio/src/grounding/retrieve.ts';

const old = '包好器材再贴标签。',
  fixed = '先核对器材标签，装袋时让标签朝外。';

function setup() {
  const lesson = newLesson(
    '摄影',
    '清点',
    [{ title: '整理器材', text: '装袋前要核对器材标签。' }],
    'iris',
    '2026-12-26',
  );
  lesson.duration = 40;
  lesson.anchors = { 0: 0 };
  lesson.cues = [{ text: '标签要朝外，方便取用。', start: 5, end: 9, origin: 'manual' }];
  lesson.notes = [
    {
      id: 'memo',
      type: 'note',
      time: 3,
      text: old,
      created: lesson.date,
      updated: 45,
      star: false,
      pinnedPage: 0,
    },
  ];
  const refs = sourceLines(lesson, 0, '').refs;
  const turn: Turn = {
    mode: '笔记核对 · 类比 · 标准',
    id: 'checked',
    page: 0,
    parentId: null,
    day: lesson.date,
    time: 3,
    createdAt: '2026-12-26T00:00:00Z',
    note: 'memo',
    question: '整理器材的笔记记对了吗？',
    answer: '核对标签朝向。',
    refs: [refs.find((s) => s.note)!, ...refs.filter((s) => !s.note)],
  };
  lesson.history.push(turn);
  const w = { ...blank(), active: lesson.id, lessons: [lesson] };
  const target = { lesson, turn };
  const picked = suggestedSources(target);
  return { lesson, turn, w, target, picked };
}

test('订正必须以被检查的笔记为对象，不能静默替换，也不把个人记法当作证明', () => {
  const { lesson, turn, w, target, picked } = setup();
  assert.equal(checkedSource(turn)?.quote, old);
  assert.deepEqual(
    picked.map((s) => s.kind),
    ['课件', '转写'],
  );
  assert.deepEqual(sourceLines(lesson, undefined, '标签', 24, true).refs, picked);
  assert.throws(() => prepareResponse(w, target, '  ' + old, picked), /相同/);
  assert.throws(() => prepareResponse(w, target, fixed, turn.refs), /课件或转写/);
  const { next, note } = prepareResponse(w, target, fixed, picked);
  assert.equal(w.lessons[0].notes.length, 1);
  assert.equal(next.lessons[0].notes[0].text, old);
  assert.equal(next.lessons[0].notes[1].text, fixed);
  assert.equal(next.lessons[0].cards.length, 0);
  assert.equal(revisions(next.lessons[0]).current.get('memo')?.[0].id, note.id);
  assert.equal(prepareResponse(next, target, fixed, picked).next, next);
  const more = prepareResponse(next, target, '把标签放到朝外的一面。', []);
  assert.equal(revisions(more.next.lessons[0]).current.get('memo')?.length, 2);
  assert.deepEqual(revisions(lesson).current.size, 0);
});

test('再次编辑、删除后重新核验；同页新增记录、分支移除均不误绑', () => {
  const { target, w, picked } = setup();
  const { next, note } = prepareResponse(w, target, fixed, picked);
  const edit = produce(next, (d) => {
    d.lessons[0].notes[0].text += '再拍照。';
  });
  assert.throws(() => prepareResponse(edit, target, '新答案', picked), /原笔记/);
  assert.equal(revisions(edit.lessons[0]).current.size, 0);
  assert.equal(revisions(edit.lessons[0]).responses.get(note.id)?.id, 'checked');
  const remove = produce(next, (d) => {
    d.lessons[0].notes.shift();
  });
  assert.throws(() => prepareResponse(remove, target, '新答案', []), /原笔记/);
  assert.equal(revisions(remove.lessons[0]).current.size, 0);
  const other = produce(next, (d) => {
    d.lessons[0].history[0].question = '另一条问题';
  });
  assert.equal(revisions(other.lessons[0]).responses.size, 0);
  const gone = produce(next, (d) => {
    d.lessons[0].history = [];
  });
  assert.equal(revisions(gone.lessons[0]).current.size, 0);
  assert.equal(gone.lessons[0].notes[1].text, fixed);
  const rollback = produce(next, (d) => {
    d.lessons[0].notes.pop();
  });
  assert.equal(revisions(rollback.lessons[0]).current.size, 0);
});

test('日报分清旧记和订正，不泄露下一步的答案，也不把旧归档中的已订正说法交给生成模型', () => {
  const { w, lesson, target, picked } = setup();
  const archived = digest(w, lesson.date);
  const { next } = prepareResponse(w, target, fixed, picked);
  const live = produce(next, (d) => {
    d.lessons[0].notes[1].created = lesson.date;
  });
  const brief = digest(live, lesson.date);
  assert.match(brief.title, /订正/);
  assert.ok(!brief.text.includes(old) && !brief.text.includes(fixed));
  const wrong = brief.items.find((s) => s.note === 'memo')!;
  assert.match(wrong.label, /已订正/);
  assert.ok(brief.items.some((s) => s.label.startsWith('我的订正') && s.quote === fixed));
  assert.ok(!insightSources(live, brief.items).includes(wrong));
  assert.ok(archived.items.some((s) => s.quote === old));
  assert.ok(!insightSources(live, archived.items).some((s) => s.quote === old));
  const step = nextStep(live, records(live, lesson.date, 7), new Date(lesson.date + 'T15:00'));
  assert.ok(step?.kind === 'note' && step.revised);
  assert.ok(!step.title.includes(fixed) && !step.title.includes(old));
  assert.equal(step.n.text, fixed);
});

test('设备存取和副本重映射之后，按原问题、原课、原笔记重新建立关联', () => {
  const { target, w, picked } = setup();
  const { next } = prepareResponse(w, target, fixed, picked);
  const saved = openStored(storedWorkspace(next));
  const copy = parsePackage(remapCopy({ incoming: parsePackage(next), files: new Map() }).incoming);
  for (const x of [saved, copy]) {
    const l = x.lessons[0];
    const [original, entry] = l.notes;
    assert.equal(revisions(l).current.get(original.id)?.[0].id, entry.id);
    const h = revisions(l).responses.get(entry.id)!;
    assert.equal(h.id, entry.response!.turn);
    assert.equal(checkedSource(h)!.note, original.id);
    for (const s of h.refs) assert.equal(resolveCitation(l, s).state, 'found');
    const owner = { lesson: l, note: original, title: '', text: old };
    assert.equal(studyText()(owner, old), '');
    assert.equal(studyText()({ ...owner, note: entry, text: fixed }, fixed), '');
    assert.equal(studyText('笔记')(owner, old), old);
    const q = {
      lesson: l,
      page: 0,
      question: '应该怎么贴标签？',
      profile: x.prefs,
      refs: h.refs,
      hint: false,
    };
    assert.deepEqual(
      collect(q, ask(q)).filter((p) => p.ref.note),
      [],
    );
    assert.equal(
      collect(q, ask({ ...q, question: '笔记里怎么贴标签？' })).find((p) => p.ref.note)?.body,
      '包好器材再贴标签',
    );
  }
  assert.notEqual(copy.lessons[0].id, saved.lessons[0].id);
  assert.notEqual(copy.lessons[0].notes[0].id, saved.lessons[0].notes[0].id);
});
