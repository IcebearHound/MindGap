// Local-only text extraction and lecture alignment. Times are relative seconds,
// slide indices are zero-based. Never opens embedded documents or follows URLs.
(() => {
  'use strict';

  const MiB = 1024 * 1024;
  const decode = bytes => new TextDecoder().decode(bytes);
  const clean = x => typeof x === 'string' ? x.trim() : '';
  const check = (ok, message = '课件内容不完整，请重新导出。') => {
    if (!ok) throw new Error(message);
  };

  // Only read requested XML/JSON members. Reading the central directory first
  // avoids expanding entire .lens files, which can contain very large PDFs.
  async function zip(file) {
    const view = async (offset, size) => {
      check(offset >= 0 && offset + size <= file.size);
      return new DataView(await file.slice(offset, offset + size).arrayBuffer());
    };
    const len = Math.min(file.size, 22 + 65535);
    const tail = await view(file.size - len, len);
    let i = len - 22;
    while (i >= 0 && (tail.getUint32(i, true) !== 0x06054b50 ||
        i + 22 + tail.getUint16(i + 20, true) !== len)) i--;
    check(i >= 0, '不是可读取的课程包或 PPTX，请检查文件格式和加密设置。');
    const count = tail.getUint16(i + 10, true);
    const size = tail.getUint32(i + 12, true), offset = tail.getUint32(i + 16, true);
    check(count !== 65535 && size < 16 * MiB && offset !== 0xffffffff,
      '课件过大，请拆分文件后导入。');
    const directory = await view(offset, size);
    const entries = new Map();
    let pos = 0;
    for (let j = 0; j < count; j++) {
      check(pos + 46 <= size && directory.getUint32(pos, true) === 0x02014b50);
      const u16 = n => directory.getUint16(pos + n, true);
      const u32 = n => directory.getUint32(pos + n, true);
      const nameSize = u16(28);
      check(pos + 46 + nameSize <= size);
      const path = decode(new Uint8Array(directory.buffer, pos + 46, nameSize));
      check(!entries.has(path));
      entries.set(path, { offset: u32(42), bytes: u32(20), size: u32(24), method: u16(10), flags: u16(8) });
      pos += 46 + nameSize + u16(30) + u16(32);
    }
    let budget = 128 * MiB;
    return async (path, limit = 8 * MiB) => {
      const e = entries.get(path);
      check(e && !(e.flags & 1) && (e.method === 0 || e.method === 8));
      check(e.size <= limit && e.size <= budget, '课件文字量过大，请按章节拆分后再试。');
      budget -= e.size;
      const header = await view(e.offset, 30);
      check(header.getUint32(0, true) === 0x04034b50);
      const start = e.offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
      check(start + e.bytes <= offset);
      let stream = file.slice(start, start + e.bytes).stream();
      if (e.method === 8) {
        check(typeof DecompressionStream === 'function', '请使用新版浏览器解压课程包。');
        stream = stream.pipeThrough(new DecompressionStream('deflate-raw'));
      }
      const reader = stream.getReader();
      const bytes = new Uint8Array(e.size);
      let written = 0;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          check(written + value.length <= e.size);
          bytes.set(value, written);
          written += value.length;
        }
      } finally {
        reader.cancel().catch(() => {});
      }
      check(written === e.size);
      return decode(bytes);
    };
  }

  async function lens(read) {
    const manifest = JSON.parse(await read('manifest.json', 4 * MiB));
    check(manifest?.format === 'LectureLens' && manifest.version === 1,
      '请选择 LectureLens 导出的 v1 课程包。');
    const book = JSON.parse(await read('book.json', 96 * MiB));
    const course = manifest.course;
    check(course?.id && course.id === book?.id && Array.isArray(book.decks) &&
      course.decks === book.decks.length && Array.isArray(book.terms));
    const slides = [];
    for (const deck of book.decks) {
      check(Array.isArray(deck.pages) && deck.count === deck.pages.length);
      for (const p of deck.pages) {
        check(typeof p.text === 'string');
        const lines = p.text.split('\n');
        // LectureLens stores reviewed paragraphs as replacements in the original line numbers.
        for (const [from, to, value] of [...(p.passages || [])].reverse()) {
          check(from >= 0 && from < to && to <= lines.length && typeof value === 'string');
          lines.splice(from, to - from, value);
        }
        const source = (deck.title || deck.filename) + ' · 第 ' + p.n + ' 页';
        const text = lines.join('\n').trim() || clean(p.ocr);
        slides.push({ title: clean(p.title) || clean(p.section) || source, text, source });
      }
    }
    check(course.pages === slides.length);
    const terms = book.terms.map(t => ({ term: clean(t.name), definition: clean(t.meaning) }))
      .filter(t => t.term && t.definition);
    return { title: clean(course.name), slides, terms };
  }

  const nodes = (root, name) => Array.from(root.getElementsByTagNameNS('*', name));
  async function pptx(read, title) {
    async function xml(path) {
      const text = await read(path);
      check(!/<!DOCTYPE/i.test(text));
      const doc = new DOMParser().parseFromString(text, 'application/xml');
      check(!doc.getElementsByTagName('parsererror').length);
      return doc;
    }
    const rels = await xml('ppt/_rels/presentation.xml.rels');
    const targets = new Map();
    for (const rel of nodes(rels, 'Relationship')) {
      if (rel.getAttribute('TargetMode') !== 'External' && rel.getAttribute('Type')?.endsWith('/slide')) {
        const target = rel.getAttribute('Target');
        const path = target.startsWith('/') ? target.slice(1) : 'ppt/' + target.replace(/^\.\//, '');
        check(/^ppt\/slides\/[^/]+\.xml$/i.test(path));
        targets.set(rel.getAttribute('Id'), path);
      }
    }
    const order = nodes(await xml('ppt/presentation.xml'), 'sldIdLst')[0];
    check(order, '此演示文稿没有幻灯片。');
    const slides = [];
    // Slide numbers in a .pptx filename need not match presentation order.
    for (const item of nodes(order, 'sldId')) {
      const id = Array.from(item.attributes).find(a => a.localName === 'id' && a.namespaceURI);
      const page = await xml(targets.get(id?.value));
      const lines = nodes(page, 'p').map(p => nodes(p, 't').map(n => n.textContent).join('').trim())
        .filter(Boolean);
      const label = nodes(page, 'ph').find(ph => ['title', 'ctrTitle'].includes(ph.getAttribute('type')));
      const heading = label ? nodes(label.parentNode.parentNode, 't').map(n => n.textContent).join('') : '';
      const source = title + ' · 第 ' + (slides.length + 1) + ' 页';
      slides.push({ title: clean(heading) || lines[0]?.slice(0, 80) || source,
        text: lines.join('\n'), source });
    }
    check(slides.some(s => s.text), '未找到可提取的文字。图片型幻灯片请先用 LectureLens 识别后导入。');
    return { title, slides, terms: [] };
  }

  async function readDeck(file) {
    const suffix = file.name.split('.').pop().toLowerCase();
    const title = file.name.replace(/\.[^.]+$/, '');
    if (suffix === 'txt' || suffix === 'md') {
      check(file.size <= 8 * MiB, '文本过大，请按章节拆分后再试。');
      const text = (await file.text()).replace(/\r\n?/g, '\n').trim();
      check(text, '课件没有可读文字。');
      const blocks = text.split(/\f|^[ \t]*---+[ \t]*$|(?=^#{1,2} )/m).map(clean).filter(Boolean);
      const slides = blocks.map((text, i) => ({
        title: text.split('\n', 1)[0].replace(/^#+\s*/, '').slice(0, 80),
        text, source: title + ' · 第 ' + (i + 1) + ' 页'
      }));
      check(slides.length, '课件没有可读文字。');
      return { title, slides, terms: [] };
    }
    check(['pptx', 'lens'].includes(suffix), '支持 .pptx、.lens、.md 或 .txt 课件。');
    try {
      const read = await zip(file);
      const result = suffix === 'pptx' ? await pptx(read, title) : await lens(read);
      check(result.slides.length, '没有可复习的页面。');
      return result;
    } catch (error) {
      if (error.constructor === Error) throw error;
      throw new Error('读取失败，请检查课件完整性并使用支持原生解压的新版浏览器。');
    }
  }

  const stamp = /^(?:(\d+):)?(\d+):([0-5]\d)(?:[.,](\d{1,3}))?$/;
  function seconds(value) {
    const t = stamp.exec(value);
    check(t && (!t[1] || +t[2] < 60), '转写时间应为 分:秒 或 时:分:秒。');
    const result = Number(t[1] || 0) * 3600 + Number(t[2]) * 60 + Number(t[3]) + Number('0.' + (t[4] || 0));
    check(Number.isFinite(result), '请检查时间戳。');
    return result;
  }

  function parseTranscript(value) {
    const text = value.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
    const data = [];
    if (text.includes('-->')) {
      for (const block of text.split(/\n[ \t]*\n+/)) {
        const lines = block.trim().split('\n');
        if (/^(NOTE|STYLE|REGION)(\s|$)/.test(lines[0])) continue;
        const i = lines.findIndex(s => s.includes('-->'));
        if (i < 0) continue;
        const range = lines[i].trim().match(/^(\S+)\s*-->\s*(\S+)/);
        check(range, '字幕起止时间格式有误。');
        const start = seconds(range[1]), end = seconds(range[2]);
        check(end >= start, '字幕结束时间不能早于开始时间。');
        const body = lines.slice(i + 1).join(' ').replace(/<[^>]*>/g, '').trim();
        if (body) data.push({ start, end, text: body });
      }
    } else {
      for (const line of text.split('\n')) {
        const part = line.trim().match(/^(?:\[|【)?((?:\d+:)?\d+:\d\d(?:[.,]\d{1,3})?)(?:\]|】|\s+|$)(.*)$/);
        if (part) data.push({ start: seconds(part[1]), text: part[2].trim() });
        else if (data.length && line.trim()) data.at(-1).text += ' ' + line.trim();
      }
    }
    const cues = data.filter(c => clean(c.text)).sort((a, b) => a.start - b.start);
    check(cues.length, '未找到时间戳。请导入 SRT、VTT 或每行以 [01:23] 开头的转写。');
    for (let i = 0; i < cues.length; i++) {
      // Plain text provides starts only; the final caption has no recorded end.
      cues[i].end ??= cues[i + 1]?.start ?? cues[i].start;
    }
    return cues;
  }
  async function readTranscript(file) {
    check(file.size <= 8 * MiB, '转写文件过大，请按课时拆分后再试。');
    return parseTranscript(await file.text());
  }

  // Character pairs for Chinese; whole tokens for Latin terms such as DISTINCT.
  function tokens(text) {
    const keys = new Set();
    const chunks = clean(text).normalize('NFKC').toLowerCase().match(/\p{Script=Han}+|[\p{Script=Latin}\p{N}_]+/gu) || [];
    for (const word of chunks) {
      if (/^\p{Script=Han}/u.test(word)) {
        for (let i = 1; i < word.length; i++) keys.add(word.slice(i - 1, i + 1));
      } else if (word.length > 1 && !/^\d+$/.test(word)) keys.add(word);
    }
    return keys;
  }

  // Within each manually pinned interval, choose the best increasing sequence
  // of slide/caption matches. Both sides may skip: a weak match is less useful
  // than a visibly estimated boundary. One DP row and back-pointers suffice.
  function match(slides, lo, hi, cues, starts) {
    if (lo >= hi || cues.length === 0) return;
    const occurrences = new Map();
    for (let j = 0; j < cues.length; j++) {
      for (const token of tokens(cues[j].text)) {
        if (!occurrences.has(token)) occurrences.set(token, []);
        occurrences.get(token).push(j);
      }
    }
    const best = new Array(cues.length + 1).fill({ score: 0 });
    for (let i = lo; i < hi; i++) {
      const heading = tokens(slides[i].title);
      const words = tokens(slides[i].text);
      for (const t of heading) words.add(t);
      const hits = new Map();
      for (const t of words) {
        const found = occurrences.get(t);
        if (!found || found.length > Math.max(8, cues.length * 0.55)) continue;
        for (const j of found) {
          if (!hits.has(j)) hits.set(j, { count: 0, title: 0 });
          const hit = hits.get(j);
          hit.count++;
          if (heading.has(t)) hit.title++;
        }
      }
      if (!hits.size) continue;
      let previous = best[0];
      for (let j = 0; j < cues.length; j++) {
        const old = best[j + 1];
        best[j + 1] = old.score >= best[j].score ? old : best[j];
        const hit = hits.get(j);
        if (hit) {
          const titleCoverage = hit.title / Math.max(1, heading.size);
          const bodyCoverage = hit.count / Math.max(1, Math.min(12, words.size));
          // Heuristic evidence strength, not a calibrated probability.
          const confidence = Math.min(hit.count === 1 ? 0.45 : 0.98,
            Math.max(titleCoverage * 0.8, bodyCoverage * 0.75) + 0.08 * hit.count);
          const score = previous.score + confidence - 0.32;
          if (score > best[j + 1].score) {
            best[j + 1] = { score, page: i, start: cues[j].start, confidence, previous };
          }
        }
        previous = old;
      }
    }
    for (let node = best.at(-1); node.previous; node = node.previous) {
      starts[node.page] = { start: node.start, confidence: node.confidence, method: 'text' };
    }
  }

  function align(slides, cues = [], { duration = 0, anchors = {} } = {}) {
    const n = slides.length;
    if (!n) return [];
    const starts = Array(n + 1);
    const groups = new Map();
    let tail = 0;
    for (const cue of cues) {
      check(Number.isFinite(cue.start) && cue.start >= 0, '转写中有无效时间。');
      tail = Math.max(tail, cue.end || cue.start);
      if (!groups.has(cue.start)) groups.set(cue.start, []);
      groups.get(cue.start).push(cue.text);
    }
    const ordered = Array.from(groups, ([start, lines]) => ({ start, text: lines.join(' ') }))
      .sort((a, b) => a.start - b.start);
    for (const [index, start] of Object.entries(anchors)) {
      const i = Number(index);
      check(Number.isInteger(i) && i >= 0 && i < n && Number.isFinite(start) && start >= 0,
        '请检查校正页码和时间。');
      starts[i] = { start, method: 'manual', confidence: 1 };
      if (!duration) tail = Math.max(tail, start);
    }
    // If the final text line has no end stamp and no audio is attached, keep
    // its onset eligible for matching without inventing a caption duration.
    if (!duration && ordered.length && ordered.at(-1).start === tail) tail += 1;
    duration = duration || tail || n * 60;
    check(Number.isFinite(duration) && duration > 0, '请检查录音时长。');
    starts[n] = { start: duration };
    let prev = -1;
    for (let i = 0; i <= n; i++) {
      if (!starts[i]) continue;
      const left = prev < 0 ? -1 : starts[prev].start, right = starts[i].start;
      check(left <= right, '时间校正与相邻页或录音时长冲突，请按页序调整。');
      if (i > prev + 1) {
        const subset = ordered.filter(c => c.start > left && c.start < right);
        match(slides, prev + 1, i, subset, starts);
      }
      prev = i;
    }
    starts[0] ??= { start: 0, method: 'estimate', confidence: 0 };
    let from = 0;
    for (let i = 1; i <= n; i++) {
      if (!starts[i]) continue;
      const step = (starts[i].start - starts[from].start) / (i - from);
      for (let j = from + 1; j < i; j++) {
        starts[j] = { start: starts[from].start + step * (j - from), method: 'estimate', confidence: 0 };
      }
      from = i;
    }
    return starts.slice(0, n).map((entry, i) => ({ ...entry, end: starts[i + 1].start }));
  }

  function pageAt(timeline, time) {
    if (!Number.isFinite(time) || !timeline.length || time > timeline.at(-1).end) return -1;
    let lo = 0, hi = timeline.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (timeline[mid].start <= time) lo = mid + 1;
      else hi = mid;
    }
    return lo - 1;
  }

  window.MGLecture = { readDeck, readTranscript, parseTranscript, align, pageAt };
})();
