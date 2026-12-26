// Offline hand-off: TimeScheduler FileManager .events and v1 JSON backups.
// No storage, network requests or direct writes to the source calendar.
(() => {
  'use strict';

  const text = value => typeof value === 'string' ? value.trim() : '';
  const pad = n => String(n).padStart(2, '0');
  const day = d => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
  const clock = d => pad(d.getHours()) + ':' + pad(d.getMinutes());
  const taskNames = new Map([
    ['exam', '考试'], ['lab', '实验课'], ['lab_report', '实验报告'], ['homework', '作业']
  ]);

  function checkId(id, ids, row) {
    if (!text(id) || id.length > 200 || ids.has(id)) throw new Error('第 ' + row + ' 项日程 ID 无效或重复。');
    ids.add(id);
    return id;
  }

  function parse(source, now = new Date()) {
    let data;
    try { data = JSON.parse(source.replace(/^\uFEFF/, '')); }
    catch { throw new Error('无法读取日程。请选择 TimeScheduler 导出的 .events 事件组或 .json 完整备份。'); }
    const group = data?.version === '1.0.0' && data.eventGroup;
    const backup = data?.version === 1 && Array.isArray(data.eventTypes) && Array.isArray(data.groups);
    if ((!group && !backup) || !Array.isArray(data.events) || !Array.isArray(data.eventChains)) {
      throw new Error('格式不匹配。请选择 TimeScheduler 导出的 .events 事件组或 .json 完整备份。');
    }
    const chains = new Map(data.eventChains.map(c => [c?.id, text(c?.name)]));
    // The group export lacks eventTypes; a full backup can also map renamed types.
    const types = new Map((backup ? data.eventTypes : []).map(t => [t?.id, t?.category]));
    const ids = new Set();
    const result = [];
    for (const [i, event] of data.events.entries()) {
      const id = checkId(event?.id, ids, i + 1);
      const title = text(event.name);
      const start = new Date(text(event.startTime)), finish = new Date(text(event.endTime));
      if (!title || !(start < finish)) throw new Error('第 ' + (i + 1) + ' 项日程标题或时间无效。');
      const props = event.properties || {};
      if (props.taskSkipOverride === 'skip') continue;
      const category = types.get(event.typeId) || text(event.typeId).replace(/^type-/, '').replace('lab-report', 'lab_report');
      const taskKind = props.taskKind === '实验' ? '实验验收' : text(props.taskKind) || taskNames.get(category) || '';
      let kind = '其他';
      if (taskKind === '考试') kind = '考试';
      else if (taskKind.startsWith('实验')) kind = '实验';
      else if (taskKind !== '作业') {
        if (props.mindGapKind === '复习' || (!props.mindGapKind && /复习|复测|自习/.test(title))) kind = '复习';
        else if (category === 'course' && props.mindGapKind !== '其他') kind = '课程';
      }
      const autoEnd = ['考试', '实验课'].includes(taskKind) && props.classCompletionOverride !== 'true';
      const completed = autoEnd ? finish <= now : props.completed === 'true';
      const date = day(start), endDate = day(finish);
      const notes = [event.description, props.taskContent, props.实验内容, props.notes, props.备注].map(text).filter(Boolean);
      result.push({
        id, title, kind, date, time: clock(start), end: clock(finish),
        course: chains.get(event.chainId) || text(props.courseName) || (kind === '课程' ? title : ''),
        detail: [...new Set(notes)].join('\n'), location: text(props.location) || text(props.地点),
        ...(endDate !== date && {endDate}), ...(taskKind && {taskKind}), ...(completed && {completed})
      });
    }
    return result.sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  }

  function localTime(date, hhmm, row) {
    const d = new Date(date + 'T' + hhmm + ':00');
    if (!Number.isFinite(+d) || day(d) !== date || clock(d) !== hhmm) throw new Error('第 ' + row + ' 项日程日期或时间无效。');
    return d;
  }

  // Exports only the selected events. FileManager remaps their IDs to a new
  // group on import. Never emit a replacement backup for that operation.
  function exportEvents(items, groupName = '知隙 · 学习计划', now = new Date()) {
    if (!Array.isArray(items) || !items.length) throw new Error('请选择至少一项日程。');
    const exportTime = now.toISOString();
    const stamps = {createdAt: exportTime, updatedAt: exportTime};
    const ids = new Set(), courses = new Map();
    const events = items.map((item, i) => {
      const id = checkId(item?.id, ids, i + 1);
      const name = text(item.title), course = text(item.course), detail = text(item.detail), location = text(item.location);
      if (!name || name.length > 500 || course.length > 500 || detail.length > 20000 || location.length > 20000) {
        throw new Error('第 ' + (i + 1) + ' 项缺少标题或内容过长。');
      }
      const start = localTime(item.date, item.time, i + 1), finish = localTime(item.endDate || item.date, item.end, i + 1);
      if (finish <= start) throw new Error('第 ' + (i + 1) + ' 项结束时间须晚于开始时间。');
      if (course && !courses.has(course)) {
        courses.set(course, {id: 'mg-chain-' + courses.size, name: course, color: '#08796F',
          typeId: 'type-course', defaultReminders: [], ...stamps});
      }
      // TimeScheduler's own study planner uses type-course for revision slots.
      const props = {};
      if (location) props.location = location;
      let typeId = 'type-course';
      if (item.kind === '考试') {
        typeId = 'type-exam';
        props.taskKind = '考试';
      } else if (item.kind === '实验') {
        props.taskKind = ['实验报告', '实验验收'].includes(item.taskKind) ? item.taskKind : '实验课';
        typeId = props.taskKind === '实验报告' ? 'type-lab-report' : 'type-lab';
      } else if (item.taskKind === '作业') {
        typeId = 'type-homework';
        props.taskKind = '作业';
      } else {
        props.mindGapKind = ['课程', '复习'].includes(item.kind) ? item.kind : '其他';
      }
      if (item.completed) {
        props.completed = 'true';
        if (['考试', '实验课'].includes(props.taskKind)) props.classCompletionOverride = 'true';
      }
      const exam = typeId === 'type-exam';
      return {
        id, name, typeId, description: detail, startTime: start.toISOString(), endTime: finish.toISOString(),
        chainId: courses.get(course)?.id || '', properties: props, isHighlight: exam,
        priority: exam ? 3 : 0, reminders: [], ...stamps
      };
    });
    const eventChains = [...courses.values()];
    const eventGroup = {
      id: 'mindgap-group', name: text(groupName) || '知隙 · 学习计划',
      eventChainIds: eventChains.map(c => c.id), eventIds: events.filter(e => !e.chainId).map(e => e.id), ...stamps
    };
    return JSON.stringify({version: '1.0.0', exportTime, eventGroup, events, eventChains}, null, 2);
  }

  window.MGSchedule = Object.freeze({parse, exportEvents});
})();
