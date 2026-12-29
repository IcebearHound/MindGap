import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join } from 'node:path';
import { collect, currentVersion, render } from './build.mjs';

test('only show a release number for the matching captured client and complete download tag', () => {
  const id = 'a'.repeat(24);
  const index = `<meta name="mindgap-release" content="${id}"/><meta name="mindgap-shell" content="assets/home-x_2.js"/>`;
  const version = '1.2.3';
  const code = (name) => name === 'assets/home-x_2.js' ? 'installers(`v1.2.3`)' : '';
  assert.equal(currentVersion(id, version, index, code), version);
  assert.equal(currentVersion('b'.repeat(24), version, index, code), undefined);
  assert.equal(currentVersion(id, version, '', code), undefined);
  assert.equal(currentVersion(id, version, index, () => '"v1.2.31"'), undefined);
  assert.equal(currentVersion(id, version, index, () => ''), undefined);
});

// No private browser records needed: emulate the recorder against the frozen inputs.
const tests = fileURLToPath(new URL('../../tests/', import.meta.url));
const baseline = '018fddfb1b9b60806b3a1e5e';
const options = { work: 'local', trial: 'local/trial/new', holdout: 'local/holdout/new', fieldcheck: 'local/fieldcheck/new' };
const fixtures = new Map();
for (const suite of ['trial', 'holdout', 'fieldcheck', 'scope', 'transfer']) {
  const input = suite === 'transfer' ? 'scope/transfer' : join(suite, 'inputs');
  const file = (name) => readFileSync(join(tests, input, name), 'utf8');
  for (const q of JSON.parse(file('cases.json'))) {
    const pages = file(q.course + '.md').split('---');
    fixtures.set(suite + '-' + q.id, {
      id: q.id, question: q.question, mode: '示例模式', engine: '语义导学 · 本机检索与学习提示',
      answer: '仅供测试 </script><script>alert(0)</script>', screen: 'DO_NOT_COPY',
      citations: q.evidence.map(([page, quote]) => ({
        page, title: pages[page - 1].trim().split(/\r?\n/)[0].slice(2),
        label: '课件 · P' + page + '\n' + q.course, preview: quote, marked: [quote],
        dialog: 'DO_NOT_COPY', highlight: [quote.slice(0, 2) + '\n' + quote.slice(2)],
      })),
    });
  }
}

function fixture(change = () => {}) {
  return (path) => {
    const group = basename(dirname(dirname(path)));
    const key = group + '-' + basename(path, '.json');
    const record = structuredClone(fixtures.get(key));
    const old = basename(dirname(path)) === 'baseline';
    record.release = old ? baseline :
      basename(dirname(path)) === 'previous' ? 'c507920cdbcbb101f33b3be4' : 'a'.repeat(24);
    if (!old) {
      change(record, key);
    }
    return record;
  };
}

test('all questions in source order, including both D1s and unanswerable questions', () => {
  const data = collect(options, fixture());
  assert.equal(data.courses.length, 12);
  assert.equal(data.items.length, 72);
  assert.equal(data.items.filter((q) => !q.evidence.length).length, 11);
  assert.deepEqual(data.items.filter((q) => q.id === 'D1').map((q) => q.key), ['trial-D1', 'fieldcheck-D1']);
  assert.ok(data.items.every((q) => q.pair[0].hits.every(Boolean)));
  const html = render(data);
  assert.doesNotMatch(html, /DO_NOT_COPY|<script>alert|<script\s+src/i);
  const payload = JSON.parse(html.match(/<script id="records" type="application\/json">([\s\S]*?)<\/script>/)[1]);
  assert.equal(payload.items[0].pair[1].answer, data.items[0].pair[1].answer);
});

test('compare three independent builds only when every question and capture is present', () => {
  const all = { ...options, previous: true, scope: 'local/scope/new', transfer: 'local/transfer/new' };
  const data = collect(all, fixture());
  assert.equal(data.courses.length, 17);
  assert.equal(data.items.length, 102);
  assert.equal(data.items.filter((item) => !item.evidence.length).length, 16);
  assert.equal(data.previous.build, 'c507920cdbcbb101f33b3be4');
  assert.ok(data.items.every((item) => item.prior));
  assert.doesNotMatch(render(data), /DO_NOT_COPY|<script>alert|<script\s+src/i);
  assert.throws(() => collect(all, fixture((record, key) => {
    if (key === 'transfer-S12' && record.release === data.previous.build) record.release = baseline;
  })), /S12.json.*构建不一致/);
  assert.throws(() => collect(all, fixture((record, key) => {
    if (key === 'scope-N18' && record.release === data.previous.build) record.question = '缺少旧记录';
  })), /N18.json.*题号或题面不符/);
});

test('preserve missing and partial highlights, not filled in from dialog or card', () => {
  const data = collect(options, fixture((r, key) => {
    if (key === 'holdout-H04') r.citations[0].highlight = [''];
    if (key === 'trial-P5') r.citations[1].highlight[0] = r.citations[1].highlight[0].slice(1);
    if (key === 'trial-D2') r.citations = [];
  }));
  const hits = (key) => data.items.find((q) => q.key === key).pair[1].hits;
  assert.deepEqual(hits('holdout-H04'), [false, true]);
  assert.deepEqual(hits('trial-P5'), [true, false]);
  assert.deepEqual(hits('trial-D2'), [false, false]);
});

test('reject mixed releases even across suites, wrong inputs and incomplete click records', () => {
  assert.throws(() => collect({}, fixture()), /至少指定/);
  assert.throws(() => collect({ ...options, release: 'b'.repeat(24) }, fixture()), /构建不一致/);
  assert.throws(() => collect(options, fixture((r, key) => {
    if (key.startsWith('fieldcheck-')) r.release = 'b'.repeat(24);
  })), /构建不一致/);
  for (const change of [
    (r) => (r.question = '另一道题'), (r) => (r.id = 'D2'), (r) => (r.error = 'timeout'),
    (r) => delete r.answer, (r) => delete r.citations, (r) => delete r.citations[0].highlight,
    (r) => (r.citations[0].title = '不匹配'), (r) => (r.citations[0].highlight = ['不是该页原文']),
    () => { throw new Error('缺少原始记录'); },
  ]) assert.throws(() => collect(options, fixture(change)), /P1.json/);
});
