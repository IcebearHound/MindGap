'use strict';
const nav = {
  class: ['课堂', 'class'],
  review: ['PPT 复习', 'review'],
  materials: ['课程资料', 'folder'],
  map: ['对话地图', 'map'],
  schedule: ['学习日程', 'calendar'],
  daily: ['每日日报', 'journal'],
};
let view = 'class',
  tab = 'notes',
  mix = false,
  masked = false,
  focusId = '',
  query = '',
  playingUrl = '',
  tl = [],
  recording = null;
const audio = $('player'),
  modal = $('modal');
const modelLabel = () => state.profile.model || '离线导学';
const empty = (msg) => '<p class="muted empty">' + esc(msg) + '</p>';
const group = (...items) => '<div class="actions">' + items.join('') + '</div>';
const heading = (title, sub, buttons = '') =>
  '<div class="heading"><div><h1>' +
  esc(title) +
  '</h1><p class="muted">' +
  esc(sub) +
  '</p></div>' +
  buttons +
  '</div>';
const mark = () =>
  '<svg width="34" height="34" viewBox="0 0 36 36" aria-hidden="true"><rect x="1" y="1" width="34" height="34" rx="11" fill="#4f50d4"/><path d="M7 10q7 0 10 5v13q-4-5-10-5zM29 10q-7 0-10 5v13q4-5 10-5z" fill="white"/><path d="M18 4q0 4 4 5-4 1-4 5-1-4-4-5 3-1 4-5" fill="#b9fbdc"/></svg>';
function chrome(l) {
  $('side').innerHTML =
    '<div class="logo">' +
    mark() +
    '<b>知隙</b> MindGap</div><div class="navLabel">学习空间</div><nav>' +
    Object.entries(nav)
      .map(([k, [name, ic]]) => btn('nav', name, ic, k === view ? 'active' : '', k))
      .join('') +
    '</nav>' +
    '<div class="sidefoot">' +
    btn('help', '使用说明', 'help', 'plain') +
    '<button class="user" data-a="profile"><span class="ava">' +
    icon('profile') +
    '</span><span>学习画像<small>' +
    esc(state.profile.style) +
    ' · ' +
    esc(state.profile.depth) +
    '</small></span>' +
    icon('next', 16) +
    '</button></div>';
  $('top').innerHTML =
    '<div class="path"><span class="smallMark">' +
    mark() +
    '</span><button class="plain course" data-a="choose">' +
    esc(l.course) +
    icon('down', 15) +
    '</button><span class="sep">/</span><span class="pageTitle">' +
    nav[view][0] +
    '</span></div>' +
    group(
      btn('search', '查找', 'search', 'plain find'),
      btn('profile', modelLabel(), 'profile', 'model'),
      btn('help', '', 'help', 'iconOnly mobileHelp', '', '使用说明'),
    );
}
function render() {
  const l = current();
  tl = timeline(l);
  document.body.dataset.view = view;
  chrome(l);
  $('main').innerHTML = {
    class: room,
    review: room,
    map: conversationMap,
    materials: materials,
    daily: daily,
    schedule: schedule,
  }[view](l);
  const active = document.querySelector('.many .here');
  if (active)
    active.parentElement.scrollLeft =
      active.offsetLeft - active.parentElement.offsetLeft - active.parentElement.clientWidth / 2;
  updateTime();
  loadPhotos($('main'));
}
function deck(l) {
  const i = l.page,
    s = l.slides[i],
    n = l.slides.length,
    isDemo = l.id === 'demo' && i === 2;
  const stamp = tl[i];
  const demoBadge = l.id === 'demo' ? '示例课' : '课件';
  let html;
  if (masked && view === 'review') {
    html =
      '<div class="blind"><p>先不看原文，用自己的话讲一遍这一页。</p>' +
      btn('reveal', '核对原文', 'review', 'primary') +
      '</div>';
  } else if (isDemo) {
    html =
      '<div class="practice"><div class="tablewrap"><div class="tabletop"><b>选课记录</b><span>小林 · 2 条</span></div>' +
      '<div class="data" data-explore="选课记录"><div>学期</div><div>课程号</div><div>课程</div><div>秋季</div><div>DB01</div><div>数据库</div><div>春季</div><div>' +
      (mix ? 'OS02' : 'DB01') +
      '</div><button class="switcher" data-a="mix">' +
      (mix ? '操作系统' : '数据库') +
      icon('merge', 15) +
      '</button></div></div>' +
      '<div class="stats"><button class="counter" ' +
      act('term', 'COUNT(*)') +
      '><span>COUNT(*)</span><strong>2<em>次</em></strong></button>' +
      '<button class="counter accent" ' +
      act('term', 'COUNT(DISTINCT course_id)') +
      '><span>COUNT(DISTINCT<br> course_id)</span><strong>' +
      (mix ? 2 : 1) +
      '<em>门</em></strong></button></div></div>' +
      '<div class="labline">' +
      btn('mix', mix ? '换回重修数据' : '换一门课试试', 'merge', 'textBtn') +
      '<span>' +
      (mix ? '课程号不同，两种计数相等。' : '同一个课程号，去重后只算一次。') +
      '</span></div>';
  } else {
    html =
      '<div class="paragraph" data-explore="课件原文">' +
      (s.text ? rich(s.text) : '此页未提取到文本，可在课程资料中查看原文件或添加笔记。') +
      '</div>';
    if (l.id === 'demo' && i === 4) html += btn('quiz', '独立挑战', 'sparks', 'primary');
  }
  return (
    '<div class="panel slide"><div class="slideMeta">' +
    btn('index', demoBadge + '  /  ' + pad(i + 1) + ' · ' + pad(n), 'stack', 'plain') +
    btn(
      'align',
      clock(stamp.start) +
        ' · ' +
        (l.id === 'demo' && stamp.method === 'manual'
          ? '示例锚点'
          : stamp.method === 'manual'
            ? '已锚定'
            : stamp.method === 'text'
              ? stamp.confidence < 0.55
                ? '弱匹配'
                : '文本对齐'
              : '时间估算'),
      'pin',
      'timeBtn',
    ) +
    '</div>' +
    '<h2 data-explore="课件标题">' +
    rich(s.title) +
    '</h2>' +
    html +
    '<div class="slideFoot">' +
    btn('step', '', 'back', 'iconOnly', '-1', '上一页') +
    '<div class="dots">' +
    l.slides
      .map((_, j) =>
        Math.abs(j - i) < 5
          ? '<button class="dot ' +
            (i === j ? 'now' : '') +
            '" ' +
            act('page', j) +
            ' aria-label="第 ' +
            (j + 1) +
            ' 页"></button>'
          : '',
      )
      .join('') +
    '</div>' +
    btn('step', '', 'next', 'iconOnly', '1', '下一页') +
    '<span class="push"></span>' +
    btn('rel', '本页关联', 'link', 'plain') +
    btn('ask', '讲解这页', 'sparks', 'soft') +
    '</div></div>'
  );
}
function player(l) {
  const duration = l.duration || tl.at(-1).end;
  const pills = tl
    .map(
      (v, i) =>
        '<button class="segment ' +
        (i === l.page ? 'here' : '') +
        '" ' +
        act('page', i) +
        ' title="' +
        esc(l.slides[i].title) +
        '" style="flex:' +
        Math.max(0.01, v.end - v.start) +
        '"><span>P' +
        (i + 1) +
        '</span></button>',
    )
    .join('');
  return (
    '<section class="panel player"><div class="row"><b>' +
    icon('sound') +
    '课堂时间轴</b><span class="muted">' +
    (recording ? '录制中' : l.audio === 'demo' ? '合成示例音频' : l.audio ? '本地录音' : '未载入录音') +
    '</span><span class="push"></span>' +
    btn('attach', '关联资料', 'plus', 'plain') +
    '</div><div class="waveRow">' +
    btn('play', '', audio.paused ? 'play' : 'pause', 'iconOnly play', '', '播放或暂停') +
    '<div class="waveBox"><div class="bars">' +
    (l.audio === 'demo'
      ? MGSample.peaks.map((h) => '<i style="height:' + h + '%"></i>').join('')
      : '<div class="track"></div>') +
    '</div>' +
    '<input type="range" id="scrub" ' +
    (recording ? 'disabled' : '') +
    ' min="0" max="' +
    duration +
    '" step="0.01" value="' +
    l.pos +
    '" aria-label="课堂时间轴"></div>' +
    '<div class="times"><b id="elapsed">' +
    clock(l.pos) +
    '</b> / ' +
    clock(duration) +
    '</div></div>' +
    '<div class="segments ' +
    (tl.length > 18 ? 'many' : '') +
    '">' +
    pills +
    '</div>' +
    '<div class="lineTools">' +
    (l.notes.length
      ? '<div class="marks" aria-label="时间标记">' +
        l.notes
          .map((n) =>
            btn(
              'note',
              clock(n.time),
              n.type === 'photo' ? 'camera' : 'pen',
              'stamp ' + (n.type === 'photo' ? 'pic' : ''),
              n.id,
              'P' + (notePage(n, tl) + 1) + ' · ' + clock(n.time) + ' · ' + n.text.slice(0, 45),
            ),
          )
          .join('') +
        '</div>'
      : '') +
    btn('align', '校正页码', 'pin', 'plain') +
    btn('photo', '添加照片', 'camera', 'plain') +
    btn(
      'record',
      recording ? '结束录音' : '录音',
      recording ? 'stop' : 'mic',
      recording ? 'danger' : 'plain',
    ) +
    '</div></section>'
  );
}
const sketch =
  '<div class="sketch"><span>板书示意</span><strong>DB01　 DB01</strong><i>↘　　 ↙</i><b>1 门课</b></div>';
const thumb = (n) =>
  n.sketch ? sketch : n.file ? '<img class="snapshot" data-photo="' + esc(n.file) + '" alt="课堂照片">' : '';
async function loadPhotos(container) {
  for (const el of container.querySelectorAll('[data-photo]')) {
    const data = await read(el.dataset.photo);
    if (!data || !el.isConnected) continue;
    const u = URL.createObjectURL(data);
    el.onload = el.onerror = () => URL.revokeObjectURL(u);
    el.src = u;
  }
}
function noteBlock(n) {
  return (
    '<article class="note"><div class="noteMeta">' +
    btn('seek', clock(n.time), 'time', 'stamp', n.time) +
    '<span>' +
    { note: '我的笔记', photo: '课堂照片', ai: '已采纳补记', answer: '讲解摘录' }[n.type] +
    '</span><span class="push"></span>' +
    btn('editNote', '', 'more', 'iconOnly', n.id, '编辑笔记与时间') +
    '</div>' +
    '<div class="prose" ' +
    act('note', n.id) +
    ' tabindex="0" role="button">' +
    rich(n.text) +
    thumb(n) +
    '</div></article>'
  );
}
const drafts = new Map();
const draftKey = (l) => l.id + ':' + l.page;
const recallDraft = (l) => drafts.get(draftKey(l)) || '';
function rail(l) {
  if (view === 'review' && masked)
    return (
      '<aside class="panel card recall"><h3>闭卷回忆</h3><p class="muted">笔记、照片和原声文字已一起收起。</p><ol><li>这页要解决什么问题？</li><li>结论依赖什么条件？</li><li>换一个例子，还成立吗？</li></ol>' +
      field(
        '先写下你的理解',
        area('draft', recallDraft(l), '仅在本次打开期间保留，核对后可存入笔记。', 'id="draft"'),
      ) +
      btn('checkRecall', '写入笔记并核对', 'pen', 'soft') +
      '</aside>'
    );
  const notes = l.notes.filter((n) => notePage(n, tl) === l.page);
  const cueList = cuesFor(l, l.page, tl);
  let body;
  if (tab === 'notes')
    body = notes.map(noteBlock).join('') || empty('本页还没有记录。写一句，或从原声文字中补记。');
  if (tab === 'voice')
    body =
      cueList
        .map(
          (c) =>
            '<article class="note" data-cue="' +
            c.start +
            '" data-stop="' +
            c.end +
            '">' +
            btn('seek', clock(c.start), 'play', 'stamp', c.start) +
            '<div class="prose" ' +
            act('excerpt', c.start) +
            ' role="button" tabindex="0">' +
            rich(c.text) +
            '</div></article>',
        )
        .join('') || empty('当前页没有转写。通过「关联资料」导入带时间戳的字幕。');
  if (tab === 'related') body = related(l);
  return (
    '<aside class="panel rail"><div class="tabs">' +
    [
      ['notes', '笔记'],
      ['voice', '原声文字'],
      ['related', '关联'],
    ]
      .map(([k, s]) => btn('tab', s, '', tab === k ? 'selected' : '', k))
      .join('') +
    '</div>' +
    '<div class="railScroll">' +
    body +
    '</div><div class="composer">' +
    btn('addNote', '在 ' + clock(l.pos) + ' 记一笔', 'pen', 'newnote') +
    group(btn('supp', '对照原文补记', 'sparks', 'plain'), btn('allNotes', '全部笔记', 'journal', 'plain')) +
    '</div></aside>'
  );
}
function room(l) {
  const review = view === 'review';
  return (
    heading(
      l.title,
      (review ? 'PPT 复习 · ' + (masked ? '已遮住正文' : '逐页回忆') : '课堂回放') +
        '　/　' +
        l.slides.length +
        ' 页　·　' +
        l.notes.length +
        ' 条记录',
      review
        ? group(
            btn('reveal', masked ? '显示原文' : '遮住原文', 'book'),
            btn('quiz', '独立自测', 'sparks', 'primary'),
          )
        : group(btn('index', '目录', 'stack'), btn('nav', '进入复习', 'review', 'primary', 'review')),
    ) +
    '<div class="workspace"><div class="stage">' +
    deck(l) +
    (review
      ? '<section class="panel review"><div class="row"><b>复习这一页</b><span class="push"></span>' +
        btn('nav', '返回课堂', 'class', 'plain', 'class') +
        '</div>' +
        group(
          btn('eventNew', '安排复习', 'calendar', '', '复习'),
          btn('ask', '给我一点提示', 'sparks', 'soft', '只给提示，先不要直接告诉我答案。'),
        ) +
        '</section>'
      : player(l)) +
    '</div>' +
    rail(l) +
    '</div>'
  );
}
function jump(a, k, line, desc = '', ic = 'book') {
  return (
    '<button class="jump" ' +
    act(a, k) +
    '>' +
    icon(ic, 19) +
    '<span>' +
    esc(line) +
    '<small>' +
    esc(desc) +
    '</small></span>' +
    icon('next', 16) +
    '</button>'
  );
}
function related(l) {
  const phrases = terms(l)
    .filter((t) =>
      (l.slides[l.page].title + l.slides[l.page].text).toLowerCase().includes(t.term.toLowerCase()),
    )
    .slice(0, 8);
  return (
    '<div class="linkList"><h4>本页概念</h4><div class="pills">' +
    phrases.map((t) => btn('term', t.term, '', 'soft', t.term)).join('') +
    btn('customTerm', '添加释义', 'plus', 'plain') +
    '</div><h4>讲解分支</h4>' +
    (l.history
      .filter((h) => h.page === l.page)
      .map((h) => jump('node', h.id, h.question, h.mode, 'map'))
      .join('') || plain('ask', '从本页开始提问')) +
    '<h4>关联日程</h4>' +
    eventsOf(l)
      .slice(0, 4)
      .map((e) => jump('event', e.id, e.title, pretty(e.date) + ' ' + e.time, 'calendar'))
      .join('') +
    plain('eventNew', '添加复习计划', '复习') +
    '</div>'
  );
}
function materials(l) {
  return (
    heading(
      '课程资料',
      '按课程收纳课件、录音、照片和个人笔记。',
      group(
        btn('legacyExport', '导出旧版资料', 'send', 'soft'),
        btn('new', '新建课堂', 'plus'),
        btn('import', '导入课件', 'upload', 'primary'),
      ),
    ) +
    '<div class="cards">' +
    state.lessons
      .map(
        (x) =>
          '<section class="panel card"><div class="row">' +
          tag(x.course) +
          (x.id === 'demo' ? tag('示例', 'gold') : '') +
          '<span class="push"></span>' +
          btn('manage', '', 'more', 'iconOnly', x.id, '管理课程资料') +
          '</div><h3>' +
          esc(x.title) +
          '</h3>' +
          '<p class="muted">' +
          x.slides.length +
          ' 页课件 · ' +
          x.notes.length +
          ' 条记录 · ' +
          x.cues.length +
          ' 段转写</p>' +
          jump('open', x.id, '从 P' + (x.page + 1) + ' 继续', x.slides[x.page].title, 'class') +
          group(
            btn('files', '文件', 'folder', 'plain', x.id),
            btn('lessonNotes', '笔记', 'pen', 'plain', x.id),
            btn('revise', '复习', 'review', 'soft', x.id),
          ) +
          '</section>',
      )
      .join('') +
    '</div>' +
    '<div class="footNote">可导入 LectureLens .lens 课程包、PPTX 或用独立一行 --- 分页的文本文档。复习模式读取文字与术语，原始文件保留在本机。</div>'
  );
}
const sortedEvents = () => [...state.events].sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
const eventsOf = (l) =>
  sortedEvents().filter((e) => e.lesson === l.id || (!e.lesson && e.course === l.course));
const eventItem = (e) =>
  '<button class="event ' +
  (e.completed ? 'done' : '') +
  '" ' +
  act('event', e.id) +
  '><time>' +
  esc(e.time) +
  '</time>' +
  tag(e.kind, e.kind === '考试' ? 'gold' : e.kind === '实验' ? 'teal' : '') +
  '<span>' +
  esc(e.title) +
  '<small>' +
  esc([e.course, e.location, e.completed ? '已完成' : ''].filter(Boolean).join(' · ')) +
  '</small></span>' +
  icon('next', 16) +
  '</button>';
function schedule() {
  let d = '';
  return (
    heading(
      '学习日程',
      '课表、实验和考试，与课堂资料放在一起。',
      group(btn('exchange', 'TimeScheduler', 'merge'), btn('eventNew', '添加日程', 'plus', 'primary')),
    ) +
    '<section class="panel list">' +
    (sortedEvents()
      .map((e) => {
        const date = e.date !== d ? '<h4>' + pretty(e.date) + '　' + esc(e.date) + '</h4>' : '';
        d = e.date;
        return date + eventItem(e);
      })
      .join('') || empty('还没有日程，请添加或导入事件组。')) +
    '</section>'
  );
}
function conversationMap(l) {
  const renderBranch = (id, depth = 0) =>
    '<ul>' +
    l.history
      .filter((h) => (h.parentId || null) === id)
      .map(
        (h) =>
          '<li><button class="node ' +
          (h.id === focusId ? 'focus' : '') +
          '" ' +
          act('node', h.id) +
          '><small>P' +
          (h.page + 1) +
          ' · ' +
          clock(h.time) +
          '　' +
          esc(h.mode) +
          '</small><b>' +
          esc(h.question) +
          '</b></button>' +
          (depth < 100 ? renderBranch(h.id, depth + 1) : '') +
          '</li>',
      )
      .join('') +
    '</ul>';
  return (
    heading(
      '对话地图',
      l.title + ' · ' + l.history.length + ' 次提问。点开一个节点，回看依据或从这里追问。',
      group(btn('atlas', '导出给 AgentAtlas', 'upload'), btn('ask', '新提问', 'plus', 'primary')),
    ) +
    '<div class="panel tree"><div class="root">' +
    btn('nav', l.course + ' · ' + l.title, 'book', 'primary', 'class') +
    '</div>' +
    (l.history.length ? renderBranch(null) : empty('在课件或任意术语中提问，第一条学习分支会出现在这里。')) +
    '</div>'
  );
}
function daily(l) {
  const day = localDate(),
    soon = sortedEvents().filter(
      (e) => !e.completed && (e.endDate || e.date) >= day && e.date <= localDate(7),
    );
  const newNotes = state.lessons.flatMap((x) =>
    x.notes.filter((n) => n.created === day).map((n) => ({ x, n })),
  );
  const missed = state.lessons.flatMap((x) =>
    [...new Map(x.attempts.map((a) => [a.page, a])).values()]
      .filter((a) => !a.correct)
      .map((a) => ({ x, a })),
  );
  const questions = state.lessons.flatMap((x) =>
    x.history.filter((h) => h.day === day).map((h) => ({ x, h })),
  );
  const summary = state.reports[day + '-' + l.id];
  const text = summary && summary.mode !== '离线导学' ? summary.text : MGTutor.daily(dailyCtx(l));
  if (!summary || summary.text !== text) {
    state.reports[day + '-' + l.id] = { date: day, course: l.course, lesson: l.id, mode: '离线导学', text };
    save();
  }
  return (
    heading(
      '每日日报',
      day + '　·　打开时从本机的学习记录和日程整理',
      group(btn('report', '更新课程简报', 'sparks', 'primary'), btn('archive', '往期', 'journal')),
    ) +
    '<div class="digest"><div><section class="panel card feature"><div class="row">' +
    tag(l.course) +
    '<span class="muted">' +
    esc(summary?.mode || '离线导学') +
    '</span></div><h3>今天，先想清一个问题</h3><div class="prose" data-explore="课程简报">' +
    rich(text) +
    '</div>' +
    group(btn('nav', '回到课件', 'review', 'soft', 'review'), btn('quiz', '无提示自测', 'arrow', 'primary')) +
    '</section>' +
    '<section class="panel card"><h3>今天留下的线索</h3>' +
    (newNotes.length || questions.length
      ? newNotes
          .map(({ x, n }) =>
            jump('locate', x.id + ':' + n.time, n.text, x.course + ' · ' + clock(n.time), 'pen'),
          )
          .join('') +
        questions.map(({ x, h }) => jump('findNode', x.id + ':' + h.id, h.question, x.course, 'map')).join('')
      : empty('今日还没有新笔记或提问。课堂里的记录会回到这里。')) +
    '</section></div>' +
    '<div><section class="panel card"><h3>值得再试</h3>' +
    (missed
      .map(({ x, a }) => jump('retry', x.id + ':' + a.page, x.slides[a.page].title, a.error, 'review'))
      .join('') || jump('nav', 'review', l.slides[l.page].title, '从上次停下的地方继续', 'review')) +
    '</section>' +
    '<section class="panel card"><h3>接下来一周</h3>' +
    soon
      .slice(0, 6)
      .map((e) =>
        jump(
          'event',
          e.id,
          e.title,
          pretty(e.date) + ' · ' + e.time + ' ' + (e.sample ? '示例' : ''),
          'calendar',
        ),
      )
      .join('') +
    plain('nav', '查看日程', 'schedule') +
    '</section></div></div>'
  );
}

// Context sheets share the same source page, timestamp and related objects.
let submit = null,
  revision = 0;
function sheet(title, body, callback = null, ok = '保存') {
  revision++;
  audio.pause();
  submit = callback;
  modal.innerHTML =
    '<div class="sheetHead"><h2 id="modal-title">' +
    esc(title) +
    '</h2>' +
    btn('close', '', 'close', 'iconOnly', '', '关闭') +
    '</div><form id="sheetForm">' +
    body +
    '<p id="error" class="danger" role="alert" hidden></p>' +
    (callback
      ? '<div class="submitLine"><button type="submit" class="primary">' +
        esc(ok) +
        icon('arrow', 16) +
        '</button></div>'
      : '') +
    '</form>';
  if (!modal.open) modal.showModal();
  modal.scrollTop = 0;
  loadPhotos(modal);
}
function close() {
  revision++;
  modal.close();
  submit = null;
}
function done(message) {
  close();
  save();
  render();
  if (message) notice(message);
}
function pageInfo(l, i) {
  return jump(
    'source',
    i,
    'P' + (i + 1) + ' · ' + l.slides[i].title,
    clock(tl[i].start) + '　' + l.course,
    'class',
  );
}
function sourceLinks(l, page) {
  return (
    pageInfo(l, page) +
    cuesFor(l, page, tl)
      .slice(0, 4)
      .map((c) => jump('seek', c.start, c.text, '录音 ' + clock(c.start), 'sound'))
      .join('')
  );
}
function studyProfile(resume) {
  const p = state.profile;
  sheet(
    '学习画像',
    field('我的基础', select('level', ['入门', '进阶', '熟练'], p.level)) +
      '<div class="grid2">' +
      field('讲解风格', select('style', ['类比', '推导', '启发', '案例'], p.style)) +
      field('详细程度', select('depth', ['简短', '标准', '详细'], p.depth)) +
      '</div>' +
      '<label class="check">' +
      inp('adaptive', 'yes', 'checkbox', p.adaptive ? 'checked' : '') +
      '上次自测未通过时，临时改用入门详解</label>' +
      '<div class="preview"><b>离线导学预览</b><div id="preview" class="prose"></div></div>' +
      field(
        '讲解引擎',
        select('model', [['', '离线导学 · 规则与资料摘录'], ...(p.model ? [p.model] : [])], p.model),
      ) +
      btn('models', '检测本机 Ollama 模型', 'search', 'plain') +
      '<p class="muted">未选模型时不会调用大语言模型。选择后，提问、补记或更新日报时，会把相关材料与画像发送至本机 127.0.0.1:11434；不发送照片及录音文件。切回离线导学即可关闭。</p>',
    (fd) => {
      state.profile = {
        level: fd.get('level'),
        style: fd.get('style'),
        depth: fd.get('depth'),
        adaptive: fd.has('adaptive'),
        model: fd.get('model') || '',
      };
      if (resume) {
        save();
        render();
        resume();
      } else done('已保存画像。下次提问将按新偏好讲解。');
    },
  );
  const demo = () => {
    $('preview').textContent = MGTutor.explain({
      profile: Object.fromEntries(new FormData($('sheetForm'))),
      question: '为什么重修要去重？',
    });
  };
  $('sheetForm').onchange = demo;
  demo();
}
async function gen(mode, c) {
  const token = revision;
  const text = await MGTutor.generate(mode, c, state.profile.model);
  return token === revision ? text : null;
}
function ask(question = '', parentId = null, page = current().page) {
  const l = current(),
    p = ctx(l, page).profile,
    prev = l.history.find((a) => a.id === parentId);
  sheet(
    prev ? '从这里追问' : '讲解这页',
    pageInfo(l, page) +
      (prev ? '<div class="preview">' + esc(prev.question) + '</div>' : '') +
      field(
        '想弄懂什么？',
        area('q', question || '请讲解这页：' + l.slides[page].title, '输入问题', 'required maxlength="2000"'),
      ) +
      '<div class="row wrap">' +
      tag(p.level + ' · ' + p.style + ' · ' + p.depth) +
      plain('questionProfile', '调整画像') +
      '</div>' +
      (p.adaptive && l.attempts.at(-1)?.correct === false
        ? '<p class="muted">上次自测有遗漏，已临时改为入门详解。调整画像可关闭。</p>'
        : '') +
      '<p class="muted">' +
      esc(modelLabel()) +
      ' · ' +
      (state.profile.model
        ? '只调用已选的本机模型。'
        : '示例课内置规则讲解，其他课程以原文检索和学习提示为主。') +
      '</p>',
    async (fd) => {
      const q = fd.get('q').trim();
      if (!q) throw Error('请输入问题。');
      const answer = await gen('explain', ctx(l, page, q, parentId));
      if (!answer) return;
      const h = {
        id: uid(),
        page,
        time: page === l.page ? l.pos : tl[page].start,
        question: q,
        answer,
        parentId,
        createdAt: new Date().toISOString(),
        day: localDate(),
        mode: modelLabel() + ' · ' + p.style + ' · ' + p.depth,
      };
      l.history.push(h);
      focusId = h.id;
      await save();
      render();
      node(h.id);
    },
    '生成讲解',
  );
  modal.querySelector('[data-a="questionProfile"]').onclick = () => {
    const value = $('sheetForm').elements.q.value;
    studyProfile(() => ask(value, parentId, page));
  };
}
function node(id) {
  const l = current(),
    h = l.history.find((a) => a.id === id);
  if (!h) return;
  focusId = h.id;
  const children = l.history.filter((x) => x.parentId === id);
  sheet(
    '讲解分支',
    tag(h.mode) +
      '<h3>' +
      esc(h.question) +
      '</h3><div class="prose answer" data-explore="讲解">' +
      rich(h.answer) +
      '</div>' +
      group(
        btn('follow', '继续追问', 'map', 'primary', id),
        btn('snippet', '摘入笔记', 'pen', '', id),
        btn('nav', '对话地图', 'map', '', 'map'),
      ) +
      '<h4>原始位置</h4>' +
      jump('seek', h.time, l.slides[h.page]?.title, 'P' + (h.page + 1) + ' · ' + clock(h.time), 'class') +
      (h.parentId
        ? jump('node', h.parentId, '上一个问题', l.history.find((x) => x.id === h.parentId)?.question, 'back')
        : '') +
      children.map((child) => jump('node', child.id, child.question, '关联追问', 'map')).join('') +
      group(plain('atlas', '导出这条分支', id), btn('dropBranch', '删除分支', '', 'danger', id)),
  );
}
function noteForm(n, at = current().pos, starter = '', type = 'note', blob = null) {
  const l = current();
  sheet(
    n ? '编辑这条记录' : type === 'photo' ? '照片与录音对齐' : '记一笔',
    (n ? thumb(n) : '') +
      field(
        type === 'photo' || n?.type === 'photo' ? '照片说明' : '笔记内容',
        area('text', n?.text || starter, '记下一个疑问、推导或灵感…', 'required'),
      ) +
      field(
        '相对课堂起点的秒数',
        inp('time', +(n?.time ?? at).toFixed(3), 'number', 'required min="0" step="any"'),
      ) +
      '<p class="muted">按秒数关联到对应课件页。调节时间即可移到另一页。</p>' +
      (n ? btn('delNote', '删除这条记录', '', 'danger', n.id) : ''),
    async (fd) => {
      const time = Number(fd.get('time')),
        text = fd.get('text').trim();
      if (!text) throw Error('请先填写记录。');
      if (time > l.duration && !recording)
        throw Error('超过课堂时长，请输入 0 到 ' + l.duration.toFixed(1) + ' 秒。');
      let file;
      if (blob) {
        file = uid();
        await write([[file, blob]]);
      }
      if (n) {
        Object.assign(n, { time, text });
        l.notes.sort((a, b) => a.time - b.time);
      } else addNote(l, type, time, text, file ? { file } : {});
      if (!recording) seek(time, false);
      tab = 'notes';
      done('已关联到第 ' + (l.page + 1) + ' 页 · ' + clock(time));
    },
  );
}
function showNote(n) {
  const l = current(),
    page = notePage(n, tl);
  sheet(
    n.type === 'photo' ? '课堂照片' : '笔记与课堂依据',
    thumb(n) +
      '<div class="prose answer" data-explore="笔记">' +
      rich(n.text) +
      '</div>' +
      group(
        btn('seek', '回到 ' + clock(n.time), 'play', 'primary', n.time),
        btn('editNote', '编辑', 'pen', '', n.id),
        btn('askNote', '讲解这一条', 'sparks', 'soft', n.id),
      ) +
      '<h4>关联资料</h4>' +
      sourceLinks(l, page),
  );
}
function explore(text) {
  const previous = modal.open
    ? { content: [...modal.childNodes], onSubmit: submit, top: modal.scrollTop }
    : null;
  const l = current(),
    s = text.trim().slice(0, 450);
  if (!s) return;
  const t = l.terms.find((t) => t.term.toLowerCase() === s.toLowerCase());
  const hit = (str) =>
    String(str || '')
      .toLowerCase()
      .includes(s.toLowerCase());
  const concept = t
    ? '<div class="answer prose">' + esc(t.definition) + '</div>'
    : '<p class="muted">这段内容来自当前课堂，可继续查找关联或请求讲解。</p>';
  const origin = l.slides.flatMap((v, i) => (hit(v.title + v.text) ? [i] : [])).slice(0, 6);
  const notes = l.notes.filter((n) => hit(n.text)).slice(0, 4),
    qs = l.history.filter((n) => hit(n.answer + n.question)).slice(0, 4);
  sheet(
    t ? s : '释义与关联',
    (previous ? btn('returnContext', '返回上一步', 'back', 'plain') : '') +
      (!t ? '<blockquote>' + esc(s) + '</blockquote>' : '') +
      concept +
      group(
        btn('ask', '结合本页解释', 'sparks', 'primary', '结合本页解释：' + s),
        btn('customTerm', t ? '编辑释义' : '记入词库', 'pen', '', s),
      ) +
      '<h4>关联课件与笔记</h4>' +
      (origin.length ? origin : [l.page]).map((i) => pageInfo(l, i)).join('') +
      notes.map((n) => jump('note', n.id, n.text.slice(0, 78), '笔记 · ' + clock(n.time), 'pen')).join('') +
      qs.map((n) => jump('node', n.id, n.question, '讲解分支', 'map')).join(''),
  );
  if (previous)
    modal.querySelector('[data-a="returnContext"]').onclick = () => {
      revision++;
      submit = previous.onSubmit;
      modal.replaceChildren(...previous.content);
      modal.scrollTop = previous.top;
    };
}
function quiz() {
  const l = current(),
    n = l.attempts.length,
    tests = [
      [
        '读者反复续借同一册书。每次续借一行，怎样统计每位读者借过的不同书目数？',
        ['COUNT(*)', 'COUNT(book_id)', 'COUNT(DISTINCT book_id)'],
        2,
        '同一书目出现多次，先按书目号去重再计数。',
        2,
      ],
      [
        '学生表左连接选课表。小林没选课，他这组的 COUNT(*) 与 COUNT(course_id) 各是多少？',
        ['1 和 0', '0 和 0', '1 和 1'],
        0,
        '左表行仍保留，课程号为 NULL，数行和数非空值不同。',
        3,
      ],
      [
        '一列为 A、A、B、NULL。COUNT(列) 和 COUNT(DISTINCT 列) 分别是多少？',
        ['4 和 3', '3 和 2', '4 和 2'],
        1,
        '两者都不数 NULL，只有后一项去重。',
        1,
      ],
    ];
  if (l.id === 'demo') {
    const [q, answers, key, why, page] = tests[n % tests.length];
    sheet(
      '无提示自测',
      '<h3>' +
        esc(q) +
        '</h3>' +
        answers
          .map(
            (s, i) => '<label class="choice">' + inp('answer', i, 'radio', 'required') + esc(s) + '</label>',
          )
          .join(''),
      (fd) => {
        const correct = Number(fd.get('answer')) === key;
        l.attempts.push({ correct, error: correct ? '' : why, day: localDate(), page });
        save();
        render();
        sheet(
          correct ? '答对了' : '再看看这个条件',
          '<p>' +
            rich(why) +
            '</p>' +
            pageInfo(l, page) +
            group(
              btn('quiz', '再来一道', 'arrow', 'primary'),
              btn('planRetry', '明天复测', 'calendar', '', page),
            ),
        );
      },
      '提交核对',
    );
  } else {
    sheet(
      '闭卷回忆 · 自评',
      '<h3>' +
        esc(l.slides[l.page].title) +
        '</h3>' +
        field('合上原文，写出前提、结论和一个例外', area('recall', '', '', 'required')),
      (fd) => {
        const text = fd.get('recall');
        sheet(
          '对照原文',
          '<blockquote>' +
            esc(text) +
            '</blockquote><div class="prose">' +
            rich(l.slides[l.page].text) +
            '</div>' +
            field('自评结果', select('result', ['有遗漏', '能独立解释'], '有遗漏')),
          (result) => {
            const correct = result.get('result') === '能独立解释';
            l.attempts.push({
              day: localDate(),
              page: l.page,
              correct,
              error: correct ? '' : '回忆不完整：' + l.slides[l.page].title,
              self: true,
            });
            addNote(l, 'note', l.pos, '闭卷回忆（自评：' + result.get('result') + '）\n' + text);
            done('自评结果已存入笔记');
          },
          '保存回忆',
        );
      },
      '核对原文',
    );
  }
}
function alignSheet() {
  const l = current(),
    i = l.page;
  sheet(
    '校正课件与录音',
    pageInfo(l, i) +
      field(
        '第 ' + (i + 1) + ' 页从第几秒开始？',
        inp('anchor', +l.pos.toFixed(4), 'number', 'min="0" step="any" required'),
      ) +
      '<p class="muted">当前页起点：' +
      tl[i].start.toFixed(2) +
      ' 秒。默认填入播放位置。手动锚点优先；其余页按转写文字与顺序对齐，证据不足则按时间估算。笔记和照片保留原始秒数。</p>' +
      group(plain('unpin', '取消本页锚点'), plain('auto', '重新自动对齐')) +
      '<h4>查看每页起点</h4>' +
      tl
        .map((x, j) =>
          jump(
            'source',
            j,
            'P' + (j + 1) + '　' + l.slides[j].title,
            clock(x.start) +
              ' · ' +
              {
                manual: '固定',
                text: x.confidence < 0.55 ? '弱匹配，请复核' : '文字匹配',
                estimate: '未匹配，估算',
              }[x.method],
            'pin',
          ),
        )
        .join(''),
    (fd) => {
      const start = Number(fd.get('anchor'));
      const anchors = { ...l.anchors, [i]: start };
      const test = timeline({ ...l, anchors });
      if (test.some((x) => x.end <= x.start)) throw Error('相邻页面不能重叠，请调整时间。');
      l.anchors = anchors;
      tl = test;
      seek(start, false);
      done('已固定起点，重新关联笔记和照片。');
    },
    '固定此页起点',
  );
}
function eventForm(e, kind = '课程', page = current().page) {
  const l = current(),
    revisionEvent = kind === '复习';
  const v = e || {
    title: revisionEvent ? '复习 · ' + l.slides[page].title : '',
    lesson: l.id,
    course: l.course,
    kind,
    date: localDate(revisionEvent ? 1 : 0),
    time: revisionEvent ? '19:00' : '08:00',
    end: revisionEvent ? '19:20' : '09:40',
  };
  sheet(
    e ? '编辑日程' : '添加日程',
    field('标题', inp('title', v.title, 'text', 'required maxlength="200"')) +
      '<div class="grid2">' +
      field('类型', select('kind', ['课程', '考试', '实验', '复习', '其他'], v.kind)) +
      field(
        '关联课堂',
        select(
          'lesson',
          [['', '不关联'], ...state.lessons.map((x) => [x.id, x.course + ' · ' + x.title])],
          v.lesson || '',
        ),
      ) +
      field('日期', inp('date', v.date, 'date', 'required')) +
      field('结束日期（跨天时填写）', inp('endDate', v.endDate, 'date')) +
      field('开始', inp('time', v.time, 'time', 'required')) +
      field('结束', inp('end', v.end, 'time', 'required')) +
      '</div>' +
      field('地点', inp('location', v.location)) +
      field('备注', area('detail', v.detail)),
    (fd) => {
      const item = { ...v, ...Object.fromEntries(fd), id: e?.id || uid() };
      item.title = item.title.trim();
      item.course = state.lessons.find((x) => x.id === item.lesson)?.course || (!v.lesson ? v.course : '');
      if (v.kind !== item.kind) delete item.taskKind;
      if (!e && item.kind === '复习' && item.lesson === l.id) item.page = page;
      if ((e && e.lesson !== item.lesson) || item.kind !== '复习') delete item.page;
      MGSchedule.exportEvents([item]);
      if (e) Object.assign(e, item);
      else state.events.push(item);
      done('日程已存入学习日历');
    },
  );
}
function showEvent(e) {
  const l =
    state.lessons.find((x) => x.id === e.lesson) ||
    state.lessons.find((x) => !e.lesson && e.course === x.course);
  sheet(
    e.kind + ' · ' + e.title,
    '<p>' +
      esc(e.date + ' ' + e.time + ' — ' + (e.endDate ? e.endDate + ' ' : '') + e.end) +
      '</p><p>' +
      esc([e.course, e.location, e.sample ? '示例日程' : ''].filter(Boolean).join(' · ')) +
      '</p><p class="prose">' +
      esc(e.detail) +
      '</p>' +
      (l
        ? jump('fromEvent', e.id, l.title, e.kind === '复习' ? '打开关联复习页' : '进入关联课堂', 'class')
        : btn('editEvent', '关联课堂', 'link', 'soft', e.id)) +
      group(
        btn('complete', e.completed ? '标为未完成' : '标为完成', 'check', 'primary', e.id),
        btn('editEvent', '编辑', 'pen', '', e.id),
        btn('delEvent', '删除', '', 'danger', e.id),
      ),
  );
}
function exchange() {
  sheet(
    'TimeScheduler 文件互通',
    '<p>从 TimeScheduler 导出事件组或完整备份。导入前可勾选，同一来源 ID 不会重复添加。</p>' +
      btn('loadEvents', '导入 .events / .json', 'upload', 'soft') +
      '<h4>导出到 TimeScheduler</h4><p class="muted">在 TimeScheduler 中选择「导入事件组」。每次导入会新建一组，不是实时同步。</p>' +
      sortedEvents()
        .map(
          (e) =>
            '<label class="choice">' +
            inp('ids', e.id, 'checkbox', !e.sample && e.kind === '复习' ? 'checked' : '') +
            esc(e.date + ' · ' + e.title) +
            '</label>',
        )
        .join(''),
    (fd) => {
      const ids = fd.getAll('ids');
      saveFile(
        'MindGap.events',
        MGSchedule.exportEvents(state.events.filter((e) => ids.includes(e.id))),
        'application/json',
      );
      close();
      notice('请在 TimeScheduler 中导入事件组。');
    },
    '下载所选事件',
  );
}
async function loadEvents(file) {
  const events = MGSchedule.parse(await file.text()).filter((e) => !state.events.some((x) => x.id === e.id));
  if (!events.length) throw Error('没有可新增的日程。');
  sheet(
    '选择要导入的日程',
    events
      .map(
        (e) =>
          '<label class="choice">' +
          inp('ids', e.id, 'checkbox', 'checked') +
          esc(e.date + ' ' + e.time + ' · ' + e.kind + ' · ' + e.title) +
          '</label>',
      )
      .join(''),
    (fd) => {
      const ids = new Set(fd.getAll('ids'));
      if (!ids.size) throw Error('请勾选至少一项。');
      state.events.push(
        ...events
          .filter((e) => ids.has(e.id))
          .map((e) => ({ ...e, lesson: state.lessons.find((l) => l.course === e.course)?.id || '' })),
      );
      done('已导入 ' + ids.size + ' 项。点开日程可以更换关联课堂。');
    },
    '导入选中日程',
  );
}

// Classroom media stays on device. New recordings never silently replace the sample.
async function mountAudio() {
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  if (playingUrl) URL.revokeObjectURL(playingUrl);
  playingUrl = '';
  const l = current(),
    id = l.audio;
  if (!id) return;
  const file = id === 'demo' ? null : await read(id);
  if (current() !== l || id !== l.audio) return;
  if (id !== 'demo' && !file) throw Error('找不到本机录音文件，请重新关联。');
  audio.src = id === 'demo' ? 'assets/lecture.wav' : (playingUrl = URL.createObjectURL(file));
  audio.currentTime = l.pos;
}
function updateTime() {
  const l = current();
  if (!l || !$('elapsed')) return;
  $('elapsed').textContent = clock(l.pos);
  $('scrub').value = l.pos;
  const pos = l.pos / (l.duration || 1);
  document
    .querySelectorAll('.bars i')
    .forEach((bar, i, arr) => bar.classList.toggle('played', i / arr.length <= pos));
  document
    .querySelectorAll('[data-cue]')
    .forEach((el) => el.classList.toggle('current', +el.dataset.cue <= l.pos && l.pos < +el.dataset.stop));
  const b = document.querySelector('.newnote');
  if (b) b.innerHTML = icon('pen') + '在 ' + clock(l.pos) + ' 记一笔';
  const track = document.querySelector('.track');
  if (track) track.style.setProperty('--pos', pos * 100 + '%');
}
function seek(t, draw = true) {
  if (recording) throw Error('正在录音，结束后可回听。');
  const l = current();
  l.pos = Math.min(l.duration, Math.max(0, t));
  l.page = Math.max(0, MGLecture.pageAt(tl, l.pos));
  if (l.audio) audio.currentTime = l.pos;
  if (draw) {
    save();
    render();
  }
}
function goPage(i) {
  const l = current();
  if (i < 0 || i >= tl.length) return notice(i < 0 ? '已是第一页' : '已经到达最后一页');
  close();
  if (recording) {
    if (i <= l.page) return notice('录音时只能向后翻页，结束后可重新校正。');
    l.anchors[i] = l.pos;
  } else seek(tl[i].start, false);
  l.page = i;
  save();
  render();
}
function navigate(to) {
  if (recording && to !== 'class') throw Error('请先结束录音。');
  close();
  if (to !== 'class') audio.pause();
  view = to;
  masked = false;
  render();
  window.scrollTo(0, 0);
}
async function changeLesson(id, to = 'class') {
  if (recording) throw Error('请先结束录音。');
  if (!state.lessons.some((l) => l.id === id)) throw Error('没有找到该课堂。');
  state.current = id;
  mix = false;
  tab = 'notes';
  focusId = '';
  await mountAudio();
  navigate(to);
  save();
}
function attach() {
  sheet(
    '关联课堂资料',
    '<p class="muted">当前课堂：' +
      esc(current().title) +
      '</p>' +
      jump('loadAudio', '', '关联录音', '选择本地音频，建立以秒为单位的课堂时间轴', 'sound') +
      jump('loadCues', '', '导入时间戳转写', 'SRT / VTT / TXT · 通过文本与页序匹配课件', 'journal') +
      jump('photo', '', '选择照片', '按当前时间关联，可手动修正', 'camera') +
      jump('camera', '', '现场拍照', '在支持拍摄的设备上直接拍摄', 'camera') +
      jump('file', '', '添加参考文件', '存入本节课程资料，保留原文件', 'folder') +
      jump('files', current().id, '本课文件', '查看与下载原始资料', 'book') +
      '<p class="muted">录音不自动转写。没有字幕时，可在录音中翻页或手动校准。示例课建议保留原音频，使用自己的资料请先新建课堂。</p>',
  );
}
function durationOf(file) {
  return new Promise((ok, no) => {
    const source = URL.createObjectURL(file),
      el = new Audio();
    const stop = () => {
      clearTimeout(timer);
      el.removeAttribute('src');
      URL.revokeObjectURL(source);
    };
    const fail = () => {
      stop();
      no(Error('音频格式或时长无法识别，请使用可播放的音频文件。'));
    };
    const timer = setTimeout(fail, 15000);
    el.onerror = fail;
    el.onloadedmetadata = () => {
      const d = el.duration;
      if (!Number.isFinite(d) || d <= 0) return fail();
      stop();
      ok(d);
    };
    el.src = source;
  });
}
async function addAudio(file) {
  const d = await durationOf(file),
    l = current();
  if (l.notes.some((n) => n.time > d) || l.cues.some((c) => c.start >= d))
    throw Error('这段录音短于已有笔记或转写时间，请确认是同一节课。');
  sheet(
    '确认关联录音',
    '<p>' +
      esc(file.name) +
      ' · ' +
      clock(d) +
      '</p><p>切换课堂音轨并按新时长重新对齐。原始文件和笔记保留，手动页码锚点将重置。</p>',
    async () => {
      const id = uid();
      await write([[id, file]]);
      l.files.push({ id, name: file.name });
      l.audio = id;
      l.duration = d;
      l.anchors = {};
      l.pos = 0;
      l.page = 0;
      await mountAudio();
      done('录音已关联。可导入字幕或手动定位每页。');
    },
    '关联录音',
  );
}
async function addCues(file) {
  const cues = await MGLecture.readTranscript(file),
    l = current();
  if (!cues.length || (l.audio && cues.at(-1).start >= l.duration)) throw Error('请检查字幕及录音时长。');
  const candidate = {
    ...l,
    cues,
    duration: l.audio
      ? l.duration
      : Math.max(
          cues.at(-1).end,
          cues.at(-1).start + 1,
          ...l.notes.map((n) => n.time + 1),
          ...Object.values(l.anchors).map((n) => n + 1),
        ),
  };
  const times = timeline(candidate);
  sheet(
    '预览对齐结果',
    '<p>' +
      cues.length +
      ' 段转写。' +
      (l.cues.length ? '将替换当前转写。' : '') +
      '保留手动锚点。未匹配页按时间估算。</p>' +
      times
        .map(
          (t, i) =>
            '<p class="result">' +
            clock(t.start) +
            '　' +
            esc(l.slides[i].title) +
            '　' +
            tag(
              t.method === 'manual'
                ? '锚点'
                : t.method === 'estimate'
                  ? '估算'
                  : t.confidence < 0.55
                    ? '弱匹配'
                    : '文字匹配',
            ) +
            '</p>',
        )
        .join(''),
    async () => {
      const id = uid();
      await write([[id, file]]);
      l.files.push({ id, name: file.name });
      l.cues = cues;
      l.duration = candidate.duration;
      tl = times;
      seek(l.pos, false);
      tab = 'voice';
      done('转写与课件已对齐。');
    },
    '采用对齐',
  );
}
function newLesson(deck = null, file = null) {
  sheet(
    deck ? '导入课件' : '新建课堂',
    field('课程', inp('course', deck?.title || '', 'text', 'required maxlength="160"')) +
      field(
        '本节标题',
        inp('title', file?.name.replace(/\.[^.]+$/, '') || '', 'text', 'required maxlength="160"'),
      ) +
      (deck
        ? '<p>' +
          deck.slides.length +
          ' 页文本 · ' +
          deck.terms.length +
          ' 个术语。保留原文件，不复原原始排版。</p>'
        : field('课件正文（可选）', area('text', '', '每页第一行是标题。用独立一行 --- 分隔不同页。')) +
          btn('import', '改用 PPTX / LectureLens 文件', 'upload', 'plain')),
    async (fd) => {
      const course = fd.get('course').trim(),
        title = fd.get('title').trim();
      if (!course || !title) throw Error('课程和标题不能为空。');
      const slides =
        deck?.slides ||
        fd
          .get('text')
          .split(/^---\s*$/m)
          .map((t) => t.trim())
          .filter(Boolean)
          .map((t) => ({
            title: t.split('\n')[0].slice(0, 90),
            text: t.includes('\n') ? t.slice(t.indexOf('\n') + 1) : t,
          }));
      if (!slides.length) slides.push({ title, text: '' });
      const l = {
        id: uid(),
        course,
        title,
        slides,
        notes: [],
        history: [],
        attempts: [],
        date: localDate(),
        terms: deck?.terms || [],
        duration: slides.length * 60,
        page: 0,
        pos: 0,
        anchors: {},
        audio: '',
        cues: [],
        files: [],
      };
      if (file) {
        const id = uid();
        await write([[id, file]]);
        l.files.push({ id, name: file.name });
      }
      state.lessons.unshift(l);
      await changeLesson(l.id);
      notice('课堂已创建。可录音翻页，或导入音频和转写。');
    },
    '进入课堂',
  );
}
async function beginRecording() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder)
    throw Error('当前浏览器无法录音，请改用本机 Chrome 打开或导入录音。');
  const l = current();
  if (l.audio || l.notes.length || l.cues.length)
    throw Error('请在没有录音、转写或笔记的新课堂开始录制，避免覆盖旧时间轴。');
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  let rec;
  try {
    rec = new MediaRecorder(stream);
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    throw e;
  }
  const chunks = [];
  const start = performance.now(),
    old = l.duration;
  rec.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };
  rec.onstop = () =>
    safe(async () => {
      clearInterval(recording.timer);
      stream.getTracks().forEach((t) => t.stop());
      recording = null;
      const file = new Blob(chunks, { type: rec.mimeType });
      if (!file.size) throw Error('未收到录音数据。');
      const name = '课堂录音.' + (rec.mimeType.includes('mp4') ? 'm4a' : 'webm');
      const id = uid();
      try {
        await write([[id, file]]);
      } catch (e) {
        saveFile(name, file);
        throw e;
      }
      l.files.push({ id, name });
      l.audio = id;
      l.duration = Math.max(l.pos + 0.05, (performance.now() - start) / 1000);
      l.pos = 0;
      l.page = 0;
      await mountAudio();
      done('录音已保存。录制时的翻页和笔记均保留了时间点。');
    });
  try {
    rec.start(1000);
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop());
    throw e;
  }
  l.page = 0;
  l.pos = 0;
  l.anchors = { 0: 0 };
  recording = {
    rec,
    timer: setInterval(() => {
      l.pos = (performance.now() - start) / 1000;
      l.duration = Math.max(old, l.pos + 60);
      updateTime();
    }, 200),
  };
  done('正在录音。翻到下一页时会记录该页起点。');
}
function confirmAction(title, text, fn, label = '确认删除') {
  sheet(title, '<p>' + esc(text) + '</p>', fn, label);
}
function dailyCtx(l) {
  const c = ctx(l);
  const day = localDate(),
    a = l.attempts.filter((t) => t.day === day);
  c.notes = l.notes.filter((t) => t.created === day).map((n) => ({ time: n.time, text: n.text }));
  c.history = l.history.filter((t) => t.day === day);
  c.quiz = {
    total: a.length,
    correct: a.filter((t) => t.correct).length,
    errors: a.filter((t) => !t.correct).map((t) => t.error),
  };
  return c;
}
function search() {
  sheet(
    '搜索学习记录',
    inp('search', '', 'search', 'id="query" placeholder="输入概念、课件、笔记、问题或日程" autofocus') +
      '<div id="found"></div>',
  );
  $('query').oninput = () => {
    const val = $('query').value.trim().toLowerCase(),
      matches = [];
    const has = (s) => val && s.toLowerCase().includes(val);
    for (const l of state.lessons) {
      const times = timeline(l);
      l.slides.forEach((s, i) => {
        if (has(s.title + s.text))
          matches.push(jump('locate', l.id + ':' + times[i].start, s.title, l.course + ' · P' + (i + 1)));
      });
      l.notes.forEach((n) => {
        if (has(n.text))
          matches.push(jump('locate', l.id + ':' + n.time, n.text.slice(0, 90), l.title + ' · 笔记', 'pen'));
      });
      l.history.forEach((h) => {
        if (has(h.question + h.answer))
          matches.push(jump('findNode', l.id + ':' + h.id, h.question, l.title + ' · 提问', 'map'));
      });
    }
    state.events.forEach((e) => {
      if (has(e.title + e.course)) matches.push(jump('event', e.id, e.title, e.date, 'calendar'));
    });
    $('found').innerHTML =
      matches.slice(0, 70).join('') || empty(val ? '没有找到相关内容。' : '可以试试「重修」。');
  };
  $('query').oninput();
}

// Each navigation target is a related view; content opens a source/definition sheet.
async function action(a, k) {
  const l = current(),
    n = l.notes.find((x) => x.id === k),
    h = l.history.find((x) => x.id === k),
    e = state.events.find((x) => x.id === k),
    x = state.lessons.find((x) => x.id === k);
  if (
    recording &&
    ![
      'addNote',
      'photo',
      'camera',
      'record',
      'page',
      'step',
      'index',
      'close',
      'term',
      'help',
      'customTerm',
      'editNote',
      'note',
      'tab',
      'delNote',
    ].includes(a)
  ) {
    throw Error('正在录音，可记笔记、拍照或向后翻页。请结束录音后再操作。');
  }
  switch (a) {
    case 'close':
      return close();
    case 'nav':
      return navigate(k);
    case 'choose':
      return sheet(
        '切换课堂',
        state.lessons.map((x) => jump('open', x.id, x.course, x.title + ' · P' + (x.page + 1))).join('') +
          group(btn('new', '新建课堂', 'plus'), btn('import', '导入课件', 'upload', 'soft')),
      );
    case 'open':
      return changeLesson(k);
    case 'revise':
      return changeLesson(k, 'review');
    case 'retry': {
      const [lessonId, page] = k.split(':');
      await changeLesson(lessonId, 'review');
      return goPage(+page);
    }
    case 'checkRecall': {
      const answer = recallDraft(l).trim();
      if (!answer) throw Error('先写下一句自己的理解，也可以直接核对原文。');
      addNote(l, 'note', l.pos, '闭卷回忆：' + answer);
      drafts.delete(draftKey(l));
      masked = false;
      tab = 'notes';
      save();
      render();
      return notice('已把这次回忆放在原文旁边。');
    }
    case 'search':
      return search();
    case 'profile':
      return studyProfile();
    case 'models': {
      const token = revision,
        models = await MGTutor.models();
      if (revision !== token) return;
      if (!models.length) throw Error('没有可用的本机模型。请先在 Ollama 中准备本地模型。');
      $('sheetForm').elements.model.outerHTML = select(
        'model',
        [['', '离线导学'], ...models],
        state.profile.model,
      );
      $('error').hidden = true;
      return;
    }
    case 'help':
      return sheet(
        '从这堂课开始',
        '<p>点击带下划线的词查看释义，点课件和讲解中的句子查关联。播放示例录音，观察课件、转写和笔记随时间切换。进入复习后遮住原文，再独立回答。</p>' +
          '<p>个人资料存于当前浏览器的 IndexedDB，不会自动上传。请保留导入的原件，清除浏览器数据会丢失记录。录课前请征得在场人员同意。课程包仅提取文字与释义。</p>' +
          jump('profile', '', '调整讲解风格', '本机模型或离线导学', 'profile') +
          jump('nav', 'materials', '导入自己的资料', 'LectureLens / PPTX / TXT / Markdown', 'folder') +
          jump('nav', 'schedule', '课表、考试与实验', 'TimeScheduler 文件互通', 'calendar') +
          jump('nav', 'map', '学习分支', '可导出给 AgentAtlas', 'map'),
      );
    case 'index':
      return sheet(
        '本节目录',
        l.slides
          .map((s, i) =>
            jump(
              'page',
              i,
              'P' + (i + 1) + '　' + s.title,
              clock(tl[i].start) + ' · ' + (s.source || l.title),
            ),
          )
          .join(''),
      );
    case 'step':
      return goPage(l.page + Number(k));
    case 'page':
      return goPage(+k);
    case 'source':
      navigate('class');
      tab = 'notes';
      return goPage(+k);
    case 'reveal':
      masked = !masked;
      return render();
    case 'mix':
      mix = !mix;
      render();
      return notice(mix ? '课程号变化：去重后有两门课。' : '回到重修场景：两次记录指向同一门课。');
    case 'term':
      return explore(k);
    case 'rel':
      return sheet('本页关联', related(l));
    case 'customTerm': {
      const v = l.terms.find((t) => t.term.toLowerCase() === k.toLowerCase());
      return sheet(
        '课堂词库',
        field('术语', inp('term', k, 'text', 'required maxlength="160"')) +
          field('释义', area('def', v?.definition, '写下自己的解释', 'required')),
        (fd) => {
          const term = fd.get('term').trim(),
            definition = fd.get('def').trim();
          if (!term || !definition) throw Error('请填写术语和释义。');
          const existing = l.terms.find((t) => t.term.toLowerCase() === term.toLowerCase());
          if (existing) existing.definition = definition;
          else l.terms.unshift({ term, definition });
          done('已在本课内容中标注该词。');
        },
      );
    }
    case 'tab':
      tab = k;
      return render();
    case 'play':
      if (!l.audio) return attach();
      if (audio.paused) {
        if (l.pos >= l.duration - 0.01) seek(0);
        await audio.play();
      } else audio.pause();
      return;
    case 'seek':
      navigate('class');
      tab = 'notes';
      seek(+k);
      if (l.audio) await audio.play();
      return;
    case 'align':
      return alignSheet();
    case 'unpin':
      delete l.anchors[l.page];
      tl = timeline(l);
      seek(l.pos, false);
      return done('本页已改为自动定位。');
    case 'auto':
      return confirmAction(
        '清除本节手动锚点？',
        '将按转写和课件重新匹配，时间不足的页面采用估算。笔记和照片不会被删除。',
        () => {
          l.anchors = {};
          tl = timeline(l);
          seek(l.pos, false);
          done('已重新对齐。');
        },
        '重新匹配',
      );
    case 'record':
      if (recording) {
        if (recording.rec.state === 'recording') recording.rec.stop();
        return;
      }
      if (l.audio || l.notes.length || l.cues.length)
        return sheet(
          '为新课堂录音',
          '<p>这节课已有记录。为防止覆盖，请先新建课堂或导入课件，再开始录音。</p>' +
            group(btn('new', '新建课堂', 'plus', 'primary'), btn('import', '导入课件', 'upload')),
        );
      return confirmAction(
        '开始课堂录音',
        '请先确认已取得录音同意。音频仅存本机，请保持页面开启。翻页、拍照和笔记自动记录相对时间，不自动转写。',
        beginRecording,
        '允许并录制',
      );
    case 'attach':
      return attach();
    case 'loadAudio':
      return pick('audio/*', addAudio);
    case 'loadCues':
      return pick('.srt,.vtt,.txt', addCues);
    case 'photo':
    case 'camera': {
      const at = l.pos;
      return pick(
        'image/*',
        (f) => {
          if (!f.type.startsWith('image/')) throw Error('请使用图片文件。');
          noteForm(null, at, '课堂照片', 'photo', f);
        },
        a === 'camera',
      );
    }
    case 'addNote':
      return noteForm(null);
    case 'editNote':
      return noteForm(n);
    case 'note':
      return showNote(n);
    case 'delNote':
      return confirmAction('删除课堂记录', '将同时删除这条记录关联的本机照片。', async () => {
        l.notes = l.notes.filter((x) => x !== n);
        await write([['state', state]], n.file ? [n.file] : []);
        done('已删除记录。');
      });
    case 'lessonNotes':
      await changeLesson(k);
      return action('allNotes', '');
    case 'allNotes':
      return sheet(
        '全部笔记',
        group(btn('addNote', '记一笔', 'plus'), btn('exportNotes', '导出笔记', 'upload', 'soft')) +
          (l.notes.map(noteBlock).join('') || empty('本课还没有笔记。')),
      );
    case 'exportNotes':
      return saveFile(
        l.title + '.md',
        '# ' +
          l.course +
          ' · ' +
          l.title +
          '\n\n' +
          l.notes
            .map((n) => '## P' + (notePage(n, tl) + 1) + ' · ' + clock(n.time) + '\n\n' + n.text)
            .join('\n\n'),
      );
    case 'excerpt': {
      const c = l.cues.find((c) => c.start === +k);
      return sheet(
        '课堂原声 · ' + clock(+k),
        '<blockquote>' +
          rich(c.text) +
          '</blockquote>' +
          group(
            btn('seek', '播放原声', 'play', '', k),
            btn('take', '摘入笔记', 'pen', 'soft', k),
            btn('ask', '解释这句', 'sparks', 'primary', '解释这句：' + c.text),
          ),
      );
    }
    case 'take':
      addNote(l, 'note', +k, l.cues.find((c) => c.start === +k).text);
      tab = 'notes';
      return done('已摘入原声所在时刻。');
    case 'supp': {
      const page = l.page;
      sheet('对照原文补记', '<p>正在比对课件、转写和本页笔记…</p>');
      const text = await gen('supplement', ctx(l));
      if (!text) return;
      return sheet(
        '补记建议 · ' + modelLabel(),
        field('核对并修改后再采纳', area('text', text, '', 'required')) +
          '<h4>核对来源</h4>' +
          sourceLinks(l, page),
        (fd) => {
          addNote(l, 'ai', tl[page].start, fd.get('text'));
          tab = 'notes';
          done('新增一条补记，原笔记未改动。');
        },
        '采纳到本页',
      );
    }
    case 'ask':
      return ask(k);
    case 'askNote':
      return ask('解释这条笔记：' + n.text, null, notePage(n, tl));
    case 'node':
      return node(k);
    case 'follow':
      return ask('', h.id, h.page);
    case 'snippet':
      addNote(l, 'answer', h.time, h.question + '\n' + h.answer);
      return done('已将讲解摘入原课笔记。');
    case 'dropBranch':
      return confirmAction('删除该分支？', '会一并移除这一问题下的追问，已摘入笔记的内容保留。', () => {
        l.history = l.history.filter((v) => !pathTo(l, v.id).includes(h));
        focusId = '';
        done('分支已删除。');
      });
    case 'atlas':
      return saveFile(
        l.title + '.jsonl',
        MGTutor.atlas(k ? pathTo(l, k) : l.history, l.course),
        'application/x-ndjson',
      );
    case 'quiz':
      return quiz();
    case 'new':
      return newLesson();
    case 'import':
      return pick('.pptx,.lens,.txt,.md', async (f) => newLesson(await MGLecture.readDeck(f), f));
    case 'legacyExport':
      return sheet(
        '迁移到知隙客户端',
        '<p>导出全部 ' + state.lessons.length + ' 节课堂和 ' + state.events.length +
          ' 项日程，包括已保存的笔记、照片、录音、课件原件、对话分支和日报。</p>' +
          '<p class="muted">导出不会改动旧版资料。在新版客户端导入 .mglegacy 后，请核对课堂和原件。迁移文件未加密，请勿发给他人。</p>' +
          '<p id="migrationProgress" role="status"></p>',
        async () => {
          const token = revision;
          try {
            const file = await window.MGLegacy.build(state, read, (count, total) => {
              if (token !== revision) throw Error('已取消');
              $('migrationProgress').textContent = '正在核对原件 ' + count + ' / ' + total;
            });
            if (token !== revision) return;
            saveFile('知隙-旧版资料-' + localDate() + '.mglegacy', file);
            close();
            notice('已发起下载。请在新客户端导入 .mglegacy 文件。');
          } catch (error) {
            if (token === revision) throw error;
          }
        },
        '导出到本机',
      );
    case 'manage':
      return sheet(
        '管理课堂',
        field('课程', inp('course', x.course, 'text', 'required')) +
          field('课堂标题', inp('title', x.title, 'text', 'required')) +
          group(btn('files', '原始文件', 'folder', '', k), btn('dropLesson', '移除课堂', '', 'danger', k)),
        (fd) => {
          x.course = fd.get('course').trim();
          x.title = fd.get('title').trim();
          done('已更新课堂信息。');
        },
      );
    case 'dropLesson': {
      if (state.lessons.length === 1) throw Error('请先创建另一节课堂。');
      return confirmAction(
        '移除本机课堂？',
        '这节课的文件、笔记、问答、测验及简报将从此浏览器删除。外部文件不受影响。',
        async () => {
          state.lessons = state.lessons.filter((z) => z !== x);
          if (state.current === x.id) state.current = state.lessons[0].id;
          state.events.forEach((e) => {
            if (e.lesson === k) {
              e.lesson = '';
              delete e.page;
            }
          });
          Object.keys(state.reports).forEach((id) => {
            if (id.endsWith('-' + k)) delete state.reports[id];
          });
          await write(
            [['state', state]],
            [...x.files.map((f) => f.id), ...x.notes.map((n) => n.file).filter(Boolean)],
          );
          await mountAudio();
          done('课堂已从本机移除。');
        },
      );
    }
    case 'file':
      return pick('', async (f) => {
        const id = uid();
        await write([[id, f]]);
        l.files.push({ id, name: f.name });
        save();
        return action('files', l.id);
      });
    case 'files':
      return sheet(
        x.title + ' · 文件',
        x.files.map((f) => jump('download', f.id, f.name, '下载本机副本', 'folder')).join('') +
          (x.files.length ? '' : empty('没有导入的附件。')) +
          btn('moreFiles', '添加参考文件', 'plus', 'soft', x.id),
      );
    case 'moreFiles':
      if (k !== l.id) await changeLesson(k);
      return action('file', '');
    case 'download':
      return saveFile(state.lessons.flatMap((x) => x.files).find((f) => f.id === k).name, await read(k));
    case 'planRetry':
      return eventForm(null, '复习', +k);
    case 'eventNew':
      return eventForm(null, k || '课程');
    case 'editEvent':
      return eventForm(e);
    case 'event':
      return showEvent(e);
    case 'fromEvent': {
      const lesson =
        state.lessons.find((x) => x.id === e.lesson) || state.lessons.find((x) => x.course === e.course);
      await changeLesson(lesson.id, e.kind === '复习' ? 'review' : 'class');
      if (e.page != null) goPage(e.page);
      return;
    }
    case 'complete':
      e.completed = !e.completed;
      return done(e.completed ? '已完成。' : '已移回待办。');
    case 'delEvent':
      return confirmAction('删除日程？', '仅删除知隙内的记录。', () => {
        state.events = state.events.filter((v) => v !== e);
        done('已删除日程。');
      });
    case 'exchange':
      return exchange();
    case 'loadEvents':
      return pick('.events,.json', loadEvents);
    case 'report': {
      sheet('整理每日日报', '<p>正在汇总本课的学习记录…</p>');
      const text = await gen('daily', dailyCtx(l));
      if (!text) return;
      const date = localDate();
      state.reports[date + '-' + l.id] = { date, course: l.course, lesson: l.id, text, mode: modelLabel() };
      return done('今日课程简报已保存。');
    }
    case 'archive':
      return sheet(
        '日报存档',
        Object.values(state.reports)
          .sort((a, b) => b.date.localeCompare(a.date))
          .map(
            (x) =>
              '<h4>' +
              esc(x.date + ' · ' + x.course) +
              '</h4><div class="prose">' +
              esc(x.text) +
              '</div>' +
              plain('open', '回到本课', x.lesson),
          )
          .join('') || empty('点击「更新课程简报」保存当天的汇总。'),
      );
    case 'locate':
    case 'findNode': {
      const [id, target] = k.split(':');
      await changeLesson(id, a === 'locate' ? 'class' : 'map');
      if (a === 'locate') return seek(+target);
      return node(target);
    }
  }
}
document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-a],[data-explore]');
  if (!target) return;
  const selection = window.getSelection();
  const s =
    selection && target.contains(selection.anchorNode) && target.contains(selection.focusNode)
      ? selection.toString().trim()
      : '';
  if (s && (target.dataset.explore || target.classList.contains('prose'))) return safe(() => explore(s));
  if (target.dataset.explore)
    return safe(() =>
      explore(target.classList.contains('data') ? event.target.textContent : target.textContent),
    );
  const { a, k = '' } = target.dataset;
  if (a === 'returnContext' || a === 'questionProfile') return;
  safe(async () => {
    const oldTimer = timer;
    if (!['close', 'term'].includes(a)) $('toast').hidden = true;
    await action(a, k);
    if (modal.open || recording || oldTimer !== timer) return;
    if (a === 'nav') {
      const hint = {
        class: '点时间标记定位笔记或照片',
        review: '遮住原文后，可以写下自己的解释',
        map: '点开一个问题可追问或回到原声',
        materials: '打开课堂可查看课件和关联笔记',
        schedule: '点开日程可关联课堂或复习页',
        daily: '点今天的线索可回看原始记录',
      };
      notice(hint[k], 2300);
    } else if (['step', 'page', 'play', 'seek', 'source', 'tab', 'reveal'].includes(a)) {
      const l = current();
      const tip = masked
        ? '已隐藏本页资料，先独立回忆'
        : 'P' +
          (l.page + 1) +
          ' · ' +
          clock(l.pos) +
          ' · ' +
          l.notes.filter((n) => notePage(n, tl) === l.page).length +
          ' 条记录';
      notice(tip, 2200, masked ? '' : btn('rel', '查看关联', 'link', 'plain'));
    }
  });
});
document.addEventListener('keydown', (event) => {
  if (event.target.matches('.prose[role=button]') && event.key === 'Enter') event.target.click();
  if (modal.open || event.target.closest('input,select,textarea')) return;
  if (['class', 'review'].includes(view) && ['ArrowLeft', 'ArrowRight'].includes(event.key))
    safe(() => goPage(current().page + (event.key === 'ArrowRight' ? 1 : -1)));
});
modal.addEventListener('cancel', () => {
  revision++;
});
modal.addEventListener('click', (e) => {
  if (e.target === modal) {
    const r = modal.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close();
  }
});
modal.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!submit) return;
  const btn = event.target.querySelector('button[type=submit]');
  if (!btn || btn.disabled) return;
  btn.disabled = true;
  $('error').hidden = true;
  safe(() => submit(new FormData(event.target))).finally(() => (btn.disabled = false));
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'draft') drafts.set(draftKey(current()), e.target.value);
  if (e.target.id === 'scrub' && !recording) {
    const old = current().page;
    seek(+e.target.value, false);
    if (old === current().page) updateTime();
  }
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'scrub' && !recording) {
    seek(+e.target.value);
  }
});
audio.addEventListener('timeupdate', () => {
  const l = current();
  if (!l.audio || audio.paused || !tl.length) return;
  l.pos = audio.currentTime;
  const i = Math.max(0, MGLecture.pageAt(tl, l.pos));
  if (l.page !== i) {
    l.page = i;
    render();
  } else updateTime();
});
for (const name of ['play', 'pause', 'ended'])
  audio.addEventListener(name, () => {
    const target = document.querySelector('.play');
    if (target) target.innerHTML = icon(audio.paused ? 'play' : 'pause');
    if (state && name !== 'play') save();
  });
window.addEventListener('pagehide', () => {
  if (state) save();
});
window.addEventListener('beforeunload', (e) => {
  if (recording) {
    e.preventDefault();
    e.returnValue = '';
  }
});
safe(async () => {
  await openStore();
  render();
  await mountAudio();
  await save();
});
