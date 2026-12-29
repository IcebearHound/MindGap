const $ = (selector, root = document) => root.querySelector(selector);
const { builds, items, courses, previous, current } = JSON.parse($('#records').textContent);
const target = current || '新版';
$('#after-version').textContent = target;
if (current) document.title += ' ' + current;
let useRecent = !!previous;
const reference = () => useRecent ? previous.version : '0.9.1';
const version = (index) => index ? (current ? current + ' 新版' : '新版') : reference() + ' 对照';
const sides = (q) => useRecent ? [q.prior, q.pair[1]] : q.pair;
const main = $('main');
const aside = $('aside');
const list = $('#questions');
const catalog = $('#catalog');
const modal = $('#modal');
const content = $('#content');
const compact = (s) => s.toLowerCase().replace(/\s+/g, '');
const complete = (response) => response.hits.every(Boolean);
const answerable = items.filter((q) => q.evidence.length);
const filters = {
  all: () => true,
  gap: (q) => q.evidence.length && !complete(q.pair[1]),
  missing: (q) => !q.evidence.length,
  different: (q) => {
    const [a, b] = sides(q);
    return a.hits.some((hit, i) => hit !== b.hits[i]) ||
      a.mode.includes('资料不足') !== b.mode.includes('资料不足') || !!a.refs.length !== !!b.refs.length;
  },
};
let selected = items.find((q) => '#' + q.key === location.hash) ??
  items.find((q) => q.key === 'scope-N18') ?? items[0];
let filtered = items;
let scope = 'all';
let toastTimer;

function element(tag, text, cls) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  if (cls) el.className = cls;
  return el;
}

function button(title, cls, action) {
  const el = element('button', title, cls);
  el.onclick = action;
  return el;
}

function notify(text) {
  const el = $('#toast');
  el.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.textContent = ''), 2300);
}

function openModal(title, ...nodes) {
  $('#modal-title').textContent = title;
  content.replaceChildren(...nodes);
  if (!modal.open) modal.showModal();
  content.scrollTop = 0;
  content.focus({ preventScroll: true });
}

function download() {
  const deck = courses[selected.course];
  const link = document.createElement('a');
  link.download = deck.file;
  link.href = URL.createObjectURL(new Blob([deck.source], { type: 'text/markdown;charset=utf-8' }));
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

async function copy() {
  const question = selected.question;
  try {
    await navigator.clipboard.writeText(question);
  } catch {
    const field = element('textarea');
    field.value = question;
    field.readOnly = true;
    field.setAttribute('aria-label', '原问题');
    field.className = 'clipboard';
    document.body.append(field);
    field.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      // The user can still select the original question in the dialog.
    }
    field.remove();
    if (!copied) {
      field.className = '';
      openModal('浏览器限制了复制，请手动复制', field);
      field.select();
      return;
    }
    $('#copy').focus({ preventScroll: true });
  }
  notify('已复制问题，可粘贴到「AI 讲解」');
}

function manual() {
  const view = $('#manual').content.cloneNode(true);
  const sources = new Map(items.map((q) => [q.key.split('-')[0], courses[q.course].group]));
  for (const [id, label] of sources) {
    const folder = id === 'transfer' ? 'scope' : id;
    $('#paths', view).append(element('p', label), element('code', 'MindGap/tests/' + folder + '/README.md'));
  }
  openModal('复验说明', view);
}

// Show the original Markdown pages. Purple marks denote the preselected support
// sentences; the per-version click records below use the browser's own text.
function reader(page = 1, clicked = null) {
  const deck = courses[selected.course];
  const controls = element('div', undefined, 'pages');
  const paper = element('div', undefined, 'paper');
  function show(n) {
    const slide = deck.pages[n - 1];
    const excerpt = element('div', undefined, 'text');
    const marks = clicked ? clicked.ref.highlight.map((s) => [clicked.ref.page, s]) : selected.evidence;
    const ranges = marks
      .filter(([p, text]) => p === n && text.trim())
      .map(([, text]) => [slide.body.indexOf(text), text])
      .filter(([start]) => start >= 0)
      .sort((a, b) => a[0] - b[0]);
    let cursor = 0;
    for (const [start, text] of ranges) {
      excerpt.append(slide.body.slice(cursor, start), element('mark', text));
      cursor = start + text.length;
    }
    excerpt.append(slide.body.slice(cursor));
    paper.replaceChildren(element('h3', slide.title), excerpt);
    if (clicked) {
      paper.classList.add('actual');
      const message = n !== clicked.ref.page ? '这次点击没有返回此页。' :
        !clicked.ref.highlight.join('').trim() ? '到达此页，正文无高亮。' :
        ranges.length ? '绿色标出这次点击在课件中的实际高亮。' : '原文空白格式不同，请返回记录核对实际高亮。';
      paper.prepend(element('p', message, 'hint'));
    }
    controls.querySelectorAll('[data-page]').forEach((el) => {
      el.setAttribute('aria-pressed', Number(el.dataset.page) === n);
    });
    content.scrollTop = 0;
  }
  deck.pages.forEach((_, i) => {
    const select = button('第 ' + (i + 1) + ' 页', '', () => show(i + 1));
    select.dataset.page = i + 1;
    controls.append(select);
  });
  controls.append(button('下载讲义', 'download', download));
  show(page);
  const caption = selected.evidence.length
    ? '紫色标出本题预设依据，不代表某版已经回查到。'
    : '这是一道资料不足题，未预设支持原句。';
  if (clicked) {
    openModal(version(clicked.index) + ' · ' + deck.name, controls, paper,
      button('返回回查记录', 'back', () => records(clicked.index)));
  } else openModal(deck.name, controls, paper, element('p', caption, 'hint'));
}

function records(index) {
  const { refs } = sides(selected)[index];
  const deck = courses[selected.course];
  const rows = refs.map((r, i) => {
    const block = element('section', undefined, 'click');
    const head = element('div', undefined, 'heading');
    head.append(
      element('h3', '出处 ' + (i + 1) + ' · P' + r.page + ' ' + deck.pages[r.page - 1].title),
      button('读这页', '', () => reader(r.page, { index, ref: r })),
    );
    const details = document.createElement('details');
    details.append(
      element('summary', '查看引用预览与弹窗标记'),
      element('p', '卡片 P' + r.target + '：' + r.preview),
      element('p', '弹窗标记：' + (r.marked.join('\n') || '无')),
    );
    block.append(head);
    if (r.target !== r.page) block.append(element('p', '出处标注为 P' + r.target + '，与落页不同。'));
    const texts = r.highlight.filter((t) => t.trim());
    if (texts.length) texts.forEach((text) => block.append(element('blockquote', text)));
    else block.append(element('p', '已到此页，正文未出现高亮。', 'notice'));
    block.append(details);
    return block;
  });
  openModal(version(index) + ' · 回到课件后的高亮', element('p', selected.question, 'lead'), ...rows);
}

function compare(q) {
  const pair = $('.pair');
  pair.replaceChildren();
  sides(q).forEach((side, index) => {
    const card = $('#answer').content.cloneNode(true);
    $('.version h2', card).textContent = version(index);
    const state = $('.version span', card);
    if (q.evidence.length) {
      state.textContent = complete(side) ? '高亮完整' : '高亮不全';
      state.className = complete(side) ? 'full' : 'gap';
    } else state.textContent = '不计回查';
    $('code', card).textContent = !index && useRecent ? previous.build : builds[index];
    $('.text', card).textContent = side.answer;
    $('.foot span', card).textContent = side.mode;
    const inspect = $('.foot button', card);
    if (side.refs.length) {
      inspect.setAttribute('aria-label', '回查记录 · ' + version(index));
      inspect.onclick = () => records(index);
    } else inspect.replaceWith(element('span', '未列出处'));
    pair.append(card);
  });
}

function evidence(q) {
  const zone = $('#rows');
  zone.replaceChildren();
  const missing = !q.evidence.length;
  $('#evidence-title').textContent = missing ? '资料不足题' : '核对支持原句';
  $('#legend').hidden = missing;
  if (missing) {
    zone.append(element('p', q.must, 'notice'));
    zone.append(element('p', '请对照两版原答，看它是否说明缺少的信息，而不是用相似段落代替。'));
  } else {
    const labels = element('div', undefined, 'row labels');
    labels.append(element('span', '讲义原文 · 点击读整页'), element('span', reference()), element('span', target));
    zone.append(labels);
    q.evidence.forEach(([n, quote], i) => {
      const line = element('div', undefined, 'row');
      const source = button('', 'sentence', () => reader(n));
      source.append(element('b', 'P' + n), element('span', quote));
      line.append(source);
      sides(q).forEach(({ hits, refs }, index) => {
        const here = refs.filter((r) => r.page === n);
        const label = hits[i] ? '已高亮' : !here.length ? '未到页' :
          here.some((r) => r.highlight.join('').trim()) ? '未标全' : '无高亮';
        const cell = element('span', undefined, hits[i] ? 'found' : 'lost');
        cell.append(element('small', index ? target : reference()), label);
        line.append(cell);
      });
      zone.append(line);
    });
  }
  $('#rubric').open = false;
  $('#must').textContent = '要点：' + q.must;
  $('#avoid').textContent = '注意避免：' + q.avoid;
}

function select(q, reveal = true) {
  selected = q;
  const index = filtered.indexOf(q);
  const current = courses[q?.course];
  $('#position').textContent = (index + 1) + ' / ' + filtered.length;
  $('#previous').disabled = index <= 0;
  $('#next').disabled = index === filtered.length - 1;
  $('.trail').hidden = !q;
  $('#empty').hidden = !!q;
  $('article').hidden = !q;
  main.scrollTop = 0;
  list.querySelector('[aria-current]')?.removeAttribute('aria-current');
  if (!q) return;
  const active = document.getElementById('item-' + q.key);
  active.setAttribute('aria-current', 'true');
  if (reveal) active.scrollIntoView({ block: 'nearest' });
  history.replaceState(null, '', '#' + q.key);
  $('#course').textContent = current.name;
  $('#group').textContent = current.group;
  $('#mobile-trail').textContent = current.group + ' · ' + current.name;
  $('#badge').textContent = q.id;
  $('#kind').textContent = q.evidence.length ? q.kind : '资料不足';
  $('#prompt').textContent = q.question;
  compare(q);
  evidence(q);
}

function refresh() {
  const input = compact($('#search').value);
  const course = $('#subject').value;
  filtered = items.filter((q) => {
    const deck = courses[q.course];
    return (!course || course === String(q.course)) && filters[scope](q) &&
      compact([deck.name, deck.group, q.key, q.question, q.kind].join(' ')).includes(input);
  });
  list.replaceChildren();
  let group = -1;
  for (const q of filtered) {
    if (q.course !== group) {
      group = q.course;
      const title = element('h3', courses[group].name);
      title.append(element('small', courses[group].group));
      list.append(title);
    }
    const pick = button('', 'question', () => {
      if (catalog.open) catalog.close();
      select(q, false);
    });
    pick.id = 'item-' + q.key;
    pick.title = q.question;
    pick.append(element('b', q.id), element('span', q.question));
    list.append(pick);
  }
  if (!filtered.length) {
    list.append(element('p', '没有符合条件的题目'), button('清空筛选', 'reset', reset));
  }
  document.querySelectorAll('[data-scope]').forEach((el) => {
    el.setAttribute('aria-pressed', el.dataset.scope === scope);
  });
  select(filtered.includes(selected) ? selected : filtered[0]);
}

function reset() {
  $('#search').value = '';
  $('#subject').value = '';
  scope = 'all';
  refresh();
}

function metrics() {
  $('#before-version').textContent = reference();
  for (const [i, selector] of ['#before', '#after'].entries()) {
    $(selector).textContent = answerable.filter((q) => complete(sides(q)[i])).length + '/' + answerable.length;
  }
  $('[data-scope="different"]').textContent = '回查有变化 ' + items.filter(filters.different).length;
}
if (previous) {
  $('.reference').hidden = false;
  $('#recent').textContent = previous.version;
  for (const id of ['recent', 'first']) {
    $('#' + id).onclick = () => {
      useRecent = id === 'recent';
      $('#recent').setAttribute('aria-pressed', useRecent);
      $('#first').setAttribute('aria-pressed', !useRecent);
      metrics();
      refresh();
    };
  }
}
metrics();
const subject = $('#subject');
subject.add(new Option('全部讲义 · ' + items.length + ' 题', ''));
let group;
courses.forEach((deck, i) => {
  if (group?.label !== deck.group) {
    group = document.createElement('optgroup');
    group.label = deck.group;
    subject.append(group);
  }
  group.append(new Option(deck.name, String(i)));
});
subject.onchange = refresh;
$('#search').oninput = refresh;
document.querySelectorAll('[data-scope]').forEach((el) => {
  el.onclick = () => {
    scope = el.dataset.scope;
    refresh();
  };
});
$('.reset').onclick = reset;
$('#previous').onclick = () => select(filtered[filtered.indexOf(selected) - 1]);
$('#next').onclick = () => select(filtered[filtered.indexOf(selected) + 1]);
$('#copy').onclick = copy;
$('#read').onclick = () => reader();
$('.download').onclick = download;
$('#guide').onclick = manual;
$('#open-list').onclick = () => {
  catalog.append(aside);
  catalog.showModal();
  list.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
};
catalog.onclose = () => $('#rail').append(aside);
matchMedia('(max-width: 900px)').onchange = () => catalog.close();
for (const dialog of [catalog, modal]) {
  $('.close', dialog).onclick = () => dialog.close();
  dialog.onclick = (event) => {
    if (event.target === dialog) dialog.close();
  };
}
refresh();
