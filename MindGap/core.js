'use strict';
const $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const uid = () => crypto.randomUUID();
const localDate = (n = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
};
const pad = (n) => String(n).padStart(2, '0');
const clock = (n) => pad(Math.floor(Math.max(0, n) / 60)) + ':' + pad(Math.floor(Math.max(0, n) % 60));
const pretty = (d) =>
  d === localDate() ? '今天' : d === localDate(1) ? '明天' : d.slice(5).replace('-', ' / ');
const svg = {
  class: 'M3 4h18v13H3z M8 21l4-4 4 4 M8 8h8 M8 12h4',
  review: 'M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1z M12 6v14',
  map: 'M5 4a2 2 0 1 0 .01 0 M18 4a2 2 0 1 0 .01 0 M18 16a2 2 0 1 0 .01 0 M5 8v7q0 3 3 3h8 M5 13q0-7 7-7h4',
  calendar: 'M3 5h18v16H3z M3 10h18 M7 3v4m10-4v4 M7 14h2m4 0h2m-8 3h2',
  journal: 'M5 3h14v18H5z M9 8h6M9 12h6M9 16h2M3 8h2m-2 5h2',
  folder: 'M3 5h7l2 2h9v13H3z M3 11h18',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  back: 'M14 6l-6 6 6 6',
  next: 'M10 6l6 6-6 6',
  down: 'M6 9l6 6 6-6',
  close: 'M6 6l12 12M6 18 18 6',
  plus: 'M4 12h16M12 4v16',
  play: 'M7 4l12 8-12 8z',
  pause: 'M8 5v14M16 5v14',
  stop: 'M6 6h12v12H6z',
  profile: 'M4 6h6m4 0h6M4 12h11m4 0h1M4 18h3m4 0h9M10 4h4v4h-4zM15 10h4v4h-4zM7 16h4v4H7z',
  sparks: 'M11 3q0 8 8 9-8 1-8 9-1-8-9-9 8-1 9-9z M19 2v6m-3-3h6',
  time: 'M12 3a9 9 0 1 0 .01 0 M12 7v5l4 2',
  pen: 'M5 15 16 4l4 4L9 19l-5 1z M13 7l4 4',
  pin: 'M6 4h12l-2 7 3 3H5l3-3zM12 14v7',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3zM12 10a3.5 3.5 0 1 0 .01 0',
  mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0z M5 10a7 7 0 0 0 14 0M12 17v4M9 21h6',
  merge: 'M3 6h13m-4-4 4 4-4 4 M21 18H8m4-4-4 4 4 4',
  send: 'M3 11 21 3l-8 18-2-8zM11 13 21 3',
  check: 'M4 12l5 5L20 6',
  more: 'M5 12h.1m6.9 0h.1m6.9 0h.1',
  search: 'M10 3a7 7 0 1 0 .01 0M15 15l6 6',
  stack: 'M3 8l9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5',
  upload: 'M3 15v5h18v-5M12 16V3m-5 5 5-5 5 5',
  sound: 'M3 10v4M7 6v12M11 3v18M15 8v8M19 5v14M23 10v4',
  book: 'M5 3h14v14H7a2 2 0 0 0 0 4h12V3M5 3v16M9 8h6',
  help: 'M12 3a9 9 0 1 0 .01 0M9 9a3 3 0 1 1 4 2.8q-1 .4-1 2M12 17h.1',
  link: 'M9 15l6-6M14 5l1.5-1.5A4 4 0 0 1 21 9l-4 4a4 4 0 0 1-5 0M10 19l-1.5 1.5A4 4 0 0 1 3 15l4-4a4 4 0 0 1 5 0',
};
const icon = (name, size = 18) =>
  name
    ? '<svg width="' +
      size +
      '" height="' +
      size +
      '" viewBox="0 0 24 24" fill="' +
      (name === 'play' || name === 'stop' ? 'currentColor' : 'none') +
      '" stroke="currentColor" stroke-width="' +
      (name === 'pause' || name === 'more' ? 3 : 1.8) +
      '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
      svg[name] +
      '"/></svg>'
    : '';
const act = (a, k = '') => 'data-a="' + a + '" data-k="' + esc(k) + '"';
const btn = (a, label, ic = '', cl = '', k = '', title = '') =>
  '<button type="button" class="' +
  cl +
  '" ' +
  act(a, k) +
  (title ? ' title="' + esc(title) + '" aria-label="' + esc(title) + '"' : '') +
  '>' +
  icon(ic) +
  esc(label) +
  '</button>';
const plain = (a, label, k = '') => btn(a, label, '', 'plain', k);
const tag = (text, cl = '') => '<span class="chip ' + cl + '">' + esc(text) + '</span>';
const field = (title, input) => '<label class="field"><span>' + esc(title) + '</span>' + input + '</label>';
const inp = (name, value = '', type = 'text', extra = '') =>
  '<input name="' + name + '" type="' + type + '" value="' + esc(value) + '" ' + extra + '>';
const area = (name, text = '', placeholder = '', extra = '') =>
  '<textarea name="' +
  name +
  '" rows="4" placeholder="' +
  esc(placeholder) +
  '" ' +
  extra +
  '>' +
  esc(text) +
  '</textarea>';
const select = (name, choices, value) =>
  '<select name="' +
  name +
  '">' +
  choices
    .map((o) => {
      const [v, n] = Array.isArray(o) ? o : [o, o];
      return (
        '<option value="' +
        esc(v) +
        '"' +
        (String(value) === String(v) ? ' selected' : '') +
        '>' +
        esc(n) +
        '</option>'
      );
    })
    .join('') +
  '</select>';
const saveFile = (name, content, type = 'text/plain') => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(
    content instanceof Blob ? content : new Blob([content], { type: type + ';charset=utf-8' }),
  );
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 20000);
};
function pick(accept, callback, camera = false) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  if (camera) input.setAttribute('capture', 'environment');
  input.onchange = () => {
    if (input.files[0]) safe(() => callback(input.files[0]));
  };
  input.click();
}
let timer;
function notice(msg, duration = 3400, extra = '') {
  clearTimeout(timer);
  $('toast').textContent = msg;
  if (extra) $('toast').insertAdjacentHTML('beforeend', extra);
  $('toast').hidden = false;
  timer = setTimeout(() => ($('toast').hidden = true), duration);
}
function warn(e) {
  const msg = e?.message || String(e);
  if ($('modal').open) {
    const box = $('error');
    if (box) {
      box.textContent = msg;
      box.hidden = false;
      box.scrollIntoView({ block: 'nearest' });
      return;
    }
  }
  notice(msg, 6000);
}
async function safe(fn) {
  try {
    await fn();
  } catch (e) {
    warn(e);
  }
}
const defaultTerms = [
  ['COUNT(DISTINCT course_id)', '逐组统计不同的非空课程编号。同一门课重修几次也只算一门。'],
  ['COUNT(*)', '统计当前组里的所有行，包括列值为空的行。它不区分同一门课的多次选课。'],
  ['COUNT(course_id)', '统计课程号不为空的行。重复值仍然重复计数。'],
  ['COUNT', '计数函数。星号、列名和带 DISTINCT 的列名，统计口径不同。'],
  ['DISTINCT', '去掉重复值。在 COUNT 里对课程号去重，回答的是“几门”，不是“几次”。'],
  ['NULL', '表示缺失或未知的值。COUNT(列名) 会跳过该列为空的行。'],
  ['LEFT JOIN', '左连接保留左表全部行，右表没有匹配时，右表各列为 NULL。'],
  ['左连接', '保留左表的全部记录，即使没有匹配的右表记录。'],
  ['重修', '同一学生再次选修同一课程。一门课可以对应多条选课记录。'],
  ['去重', '将相同的值只保留一次。必须先明确以哪一列来判断“相同”。'],
  ['聚合函数', '将一组行汇总成一个值，如 COUNT 计数、SUM 求和。'],
  ['课程号', '标识一门课程的编号。示例中同一门课跨学期仍使用相同编号。'],
  ['分组', '把记录按指定字段划分为多个组。按学生分组后，可以逐人计数。'],
].map(([term, definition]) => ({ term, definition }));
function initial() {
  const lesson = {
    id: 'demo',
    course: '数据库系统',
    title: '聚合与分组',
    date: localDate(),
    page: 2,
    pos: MGSample.starts[2],
    duration: MGSample.duration,
    anchors: Object.assign({}, MGSample.starts),
    cues: MGSample.cues,
    audio: 'demo',
    terms: defaultTerms,
    slides: [
      {
        title: '一行代表什么？',
        text: '选课表记录每次选课。允许重修时，同一个人可以在两个学期选择同一门课。先说清要统计的对象，再写查询。',
      },
      {
        title: 'COUNT 如何处理空值？',
        text: 'COUNT(*) 统计全部行。COUNT(course_id) 只计算课程号非空的行。思考：有三行记录，其中一行的课程号为 NULL，结果会差多少？',
      },
      {
        title: '重修一门课，该怎么数？',
        text: '同一学生两次选择同一门课。COUNT(*) 计算选课记录数；COUNT(DISTINCT course_id) 对非空课程号去重计数。',
      },
      {
        title: '没选课，为什么有一行？',
        text: '学生表 LEFT JOIN 选课表，保留没选课的学生。右侧课程号为 NULL，COUNT(*) 得到 1，COUNT(course_id) 得到 0。',
      },
      {
        title: '换到图书馆试一试',
        text: '每次续借都生成一条新记录。按读者分组，如何统计借过的不同书目数？书目编号为 book_id。',
      },
    ],
    notes: [
      { id: 'n1', time: 6, text: '先弄清一条记录代表什么。', type: 'note' },
      { id: 'n2', time: 29, text: '同一门课跨学期重修，记录有两条，但课程号相同。', type: 'note' },
      { id: 'n3', time: 36, text: '板书 · 去重前后', type: 'photo', sketch: true },
      { id: 'n4', time: 48, text: '左连接要检查右表的 NULL。', type: 'note' },
    ],
    history: [
      {
        id: 'a',
        parentId: null,
        page: 1,
        time: 15,
        question: 'COUNT 会统计空值吗？',
        answer: '看括号里是什么。COUNT(*) 数行，COUNT(列名) 跳过这一列为 NULL 的行。',
        mode: '示例讲解',
      },
      {
        id: 'b',
        parentId: 'a',
        page: 2,
        time: 30,
        question: '同一门课重修，为什么算了两次？',
        answer:
          '想象你手里有两张选课单。数单子得到两张，读单子上的课程号再去重，只剩一门。试着换掉第二张单子的课程号。',
        mode: '示例讲解',
      },
      {
        id: 'c',
        parentId: 'a',
        page: 3,
        time: 49,
        question: '没选课的学生怎么办？',
        answer: '左连接产生了一行，但右表没有匹配。只数右表非空的课程号，才会得到零。',
        mode: '示例讲解',
      },
    ],
    attempts: [],
    files: [],
  };
  const ev = (id, kind, title, d, time, end, location) => ({
    id,
    title,
    kind,
    course: lesson.course,
    date: localDate(d),
    time,
    end,
    location,
    lesson: 'demo',
    sample: true,
  });
  return {
    version: 1,
    lessons: [lesson],
    current: lesson.id,
    profile: { level: '入门', style: '类比', depth: '标准', model: '', adaptive: true },
    events: [
      ev('e1', '课程', '数据库系统 · 聚合与分组', 0, '08:00', '09:40', '教学楼 A203'),
      ev('e2', '实验', '选课表查询实验', 1, '14:00', '15:40', '计算机中心'),
      ev('e3', '考试', '数据库系统期末考试', 5, '09:00', '11:00', '教学楼 B101'),
    ],
    reports: {},
  };
}
// One local database for state and binary files. Files are not embedded in the JSON snapshot.
let db, state;
async function openStore() {
  db = await new Promise((ok, no) => {
    const req = indexedDB.open('MindGap.study.v1', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('study');
    req.onerror = () => no(req.error);
    req.onsuccess = () => ok(req.result);
  });
  state = (await read('state')) || initial();
}
function read(key) {
  return new Promise((ok, no) => {
    const req = db.transaction('study').objectStore('study').get(key);
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error);
  });
}
function write(entries, remove = []) {
  return new Promise((ok, no) => {
    const tx = db.transaction('study', 'readwrite'),
      s = tx.objectStore('study');
    entries.forEach(([k, v]) => s.put(v, k));
    remove.forEach((k) => s.delete(k));
    tx.oncomplete = () => ok();
    tx.onabort = () => no(new Error('本机存储未写入，请检查剩余空间或浏览器权限。'));
  });
}
function save() {
  return write([['state', state]]).catch(warn);
}
function current() {
  return state.lessons.find((x) => x.id === state.current);
}
const timeCache = new WeakMap();
function timeline(l) {
  const signature = [l.duration, JSON.stringify(l.anchors)].join('|'),
    item = timeCache.get(l);
  if (item && signature === item.signature && item.cues === l.cues) return item.tl;
  const tl = MGLecture.align(l.slides, l.cues, { duration: l.duration, anchors: l.anchors });
  timeCache.set(l, { signature, cues: l.cues, tl });
  return tl;
}
function notePage(n, tl) {
  return Math.max(0, MGLecture.pageAt(tl, n.time));
}
function cuesFor(l, i, tl = timeline(l)) {
  const range = tl[i];
  return !range
    ? []
    : l.cues.filter((c) => c.start < range.end && (c.end > range.start || c.start >= range.start));
}
function addNote(l, type, time, text, extra = {}) {
  const note = { id: uid(), type, time, text, created: localDate(), ...extra };
  l.notes.push(note);
  l.notes.sort((a, b) => a.time - b.time);
  return note;
}
function pathTo(l, id) {
  const path = [];
  let p = l.history.find((a) => a.id === id);
  while (p && !path.includes(p)) {
    path.unshift(p);
    p = l.history.find((a) => a.id === p.parentId);
  }
  return path;
}
function ctx(l = current(), page = l.page, question = '', parentId = null) {
  const tl = timeline(l),
    attempts = l.attempts,
    profile = { ...state.profile },
    last = attempts.at(-1);
  if (profile.adaptive && last && !last.correct) {
    profile.depth = '详细';
    profile.level = '入门';
  }
  return {
    today: localDate(),
    profile,
    course: l.course,
    page: l.slides[page],
    question,
    notes: l.notes.filter((n) => notePage(n, tl) === page).map(({ time, text }) => ({ text, time })),
    transcript: cuesFor(l, page, tl).map(({ text, start }) => ({ text, time: start })),
    events: state.events
      .filter((e) => e.lesson === l.id || (!e.lesson && e.course === l.course))
      .filter((e) => (e.endDate || e.date) >= localDate() && !e.completed),
    history: pathTo(l, parentId),
    quiz: {
      total: attempts.length,
      correct: attempts.filter((a) => a.correct).length,
      errors: attempts.filter((a) => !a.correct).map((a) => a.error),
    },
  };
}
function terms(l) {
  return l.terms.filter((t) => t.term?.trim() && t.definition).sort((a, b) => b.term.length - a.term.length);
}
function rich(raw, l = current()) {
  const s = String(raw || ''),
    list = terms(l)
      .filter((t) => s.toLowerCase().includes(t.term.toLowerCase()))
      .slice(0, 80);
  if (!list.length) return esc(s);
  const re = new RegExp(list.map((t) => t.term.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, '\\$&')).join('|'), 'gi');
  let out = '',
    i = 0;
  for (const m of s.matchAll(re)) {
    out += esc(s.slice(i, m.index)) + btn('term', m[0], '', 'term', m[0]);
    i = m.index + m[0].length;
  }
  return out + esc(s.slice(i));
}
