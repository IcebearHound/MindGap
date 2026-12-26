// Pack completed local browser runs. Only the fields in these schemas can enter the page.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as icons from 'lucide-react';
import { z } from 'zod';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const work = resolve(root, '../.work');
const read = (path) => readFileSync(path, 'utf8');
const baseline = '018fddfb1b9b60806b3a1e5e';
const suites = { trial: '开发题组', holdout: '保留题组', fieldcheck: '复核题组' };
const courseNames = {
  physics: '普通物理实验',
  survey: '社会调查方法',
  database: '数据库系统',
  ecology: '城市生态实习',
};

const text = z.string().regex(/\S/);
const page = z.int().min(1).max(3);
const id = z.string().regex(/^[A-Z][0-9]+$/);
const list = z.union([text, z.array(text)]).transform((v) => (Array.isArray(v) ? v.join('；') : v));
const cases = z.array(z.object({
  id, course: z.string().regex(/^[A-Za-z\u4e00-\u9fff]+$/),
  question: text, must: list, avoid: list, type: text.optional(), kind: text.optional(),
  evidence: z.array(z.tuple([page, text])),
})).length(24);

const capture = z.object({
  id, question: text, answer: text, mode: text, error: z.never().optional(),
  engine: z.literal('语义导学 · 本机检索与学习提示'),
  release: z.string().regex(/^[0-9a-f]{24}$/),
  citations: z.array(z.object({
    label: text, preview: text, dialog: text, marked: z.array(z.string()),
    page, title: text, highlight: z.array(z.string()),
  })),
});

function check(condition, message) {
  if (!condition) throw new Error(message);
}
const compact = (s) => s.replace(/\s+/gu, '');

function packAnswer(q, pages, raw, expected) {
  const record = capture.parse(raw);
  check(record.id === q.id && record.question === q.question, '题号或题面不符');
  if (expected) check(record.release === expected, '构建不一致：' + record.release + ' ≠ ' + expected);
  const refs = record.citations.map((ref) => {
    const [heading, course] = ref.label.split(/\r?\n/);
    const target = Number(heading.match(/\bP(\d+)\b/)?.[1]);
    check(course === q.course && target >= 1 && target <= pages.length, '出处与讲义不符');
    const source = pages[ref.page - 1];
    check(ref.title === source.title, '落页标题与讲义不符');
    check(ref.highlight.every((s) => compact(source.body).includes(compact(s))), '落页高亮不在讲义正文中');
    return { target, page: ref.page, preview: ref.preview, marked: ref.marked, highlight: ref.highlight };
  });
  // Evaluate each required sentence on the page actually reached. Neither the answer,
  // the card preview nor the dialog's mark substitutes for a reader highlight.
  const hits = q.evidence.map(([n, quote]) => refs.some(
    (r) => r.page === n && compact(r.highlight.join('')).includes(compact(quote)),
  ));
  return { mode: record.mode, answer: record.answer, refs, hits };
}

export function collect(options, load = (file) => JSON.parse(read(file))) {
  const courses = [];
  const items = [];
  let release = options.release;
  for (const [suite, group] of Object.entries(suites)) {
    if (!options[suite]) continue;
    const input = join(root, 'tests', suite, 'inputs');
    const questions = cases.parse(JSON.parse(read(join(input, 'cases.json'))));
    const decks = new Map();
    for (const q of questions) {
      const key = suite + '-' + q.id;
      check(!items.some((item) => item.key === key), key + ' 题号重复');
      const kind = q.kind || q.type;
      check(kind && (!q.evidence.length === kind.endsWith('不足')), key + ' 题型或证据不符');
      if (!decks.has(q.course)) {
        const file = q.course + '.md';
        const source = read(join(input, file));
        const pages = source.split(/^---\s*$/m).map((block) => {
          const [heading, ...body] = block.trim().split(/\r?\n/);
          check(heading.startsWith('# ') && body.length, '请核对标题与分页：' + file);
          return { title: heading.slice(2), body: body.join('\n').trim() };
        });
        check(pages.length === 3, file + ' 应有三页');
        decks.set(q.course, courses.length);
        courses.push({ group, name: courseNames[q.course] ?? q.course, file, source, pages });
      }
      const course = decks.get(q.course);
      const { pages } = courses[course];
      for (const [n, quote] of q.evidence) {
        check(pages[n - 1].body.includes(quote), key + ' 预定原句不在指定页');
      }
      const pair = [join(options.work || work, suite, 'baseline'), options[suite]].map((dir, i) => {
        const path = join(dir, q.id + '.json');
        try {
          const raw = load(path);
          const answer = packAnswer(q, pages, raw, i === 0 ? baseline : release);
          if (i === 1) release = raw.release;
          return answer;
        } catch (e) {
          throw new Error(path + '：' + e.message);
        }
      });
      items.push({ ...q, kind, course, key, pair });
    }
    check(decks.size === 4, suite + ' 讲义数不符');
  }
  check(items.length, '请至少指定一组新版本采集目录：--trial、--holdout 或 --fieldcheck');
  check(release !== baseline, '新版本不能与 0.9.1 基线相同');
  return { builds: [baseline, release], courses, items };
}

export function render(data) {
  const assets = {
    style: read(join(here, 'gallery.css')),
    script: read(join(here, 'gallery.js')),
    data: JSON.stringify(data).replaceAll('<', '\\u003c'),
    logo: 'data:image/svg+xml;base64,' + readFileSync(join(root, 'studio/public/logo.svg')).toString('base64'),
  };
  return read(join(here, 'gallery.html')).replace(/\{\{(\w+)\}\}/g, (_, name) => {
    if (Object.hasOwn(assets, name)) return assets[name];
    check(Object.hasOwn(icons, name), '缺少图标：' + name);
    return renderToStaticMarkup(createElement(icons[name], { size: 18, strokeWidth: 1.85, 'aria-hidden': true }));
  });
}

function build() {
  const { values } = parseArgs({ options: {
    trial: { type: 'string' }, holdout: { type: 'string' }, fieldcheck: { type: 'string' },
    release: { type: 'string' }, output: { type: 'string' }, work: { type: 'string' },
  } });
  const data = collect(values);
  const html = render(data);
  const target = resolve(values.output || join(work, 'gallery', '问答实测.html'));
  check(target.endsWith('.html'), '请使用 .html 文件名');
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, html, 'utf8');
  console.log(data.builds.join(' → '), data.courses.length + ' 份讲义，' + data.items.length + ' 题：', target);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    build();
  } catch (error) {
    console.error('未生成实测页：' + error.message);
    process.exitCode = 1;
  }
}
