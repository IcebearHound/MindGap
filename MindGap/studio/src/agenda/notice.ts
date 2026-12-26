import type { Activity } from '../core/model.ts';
import { dayOf, hour } from '../core/time.ts';
import { kindOf, courseOf } from './subject.ts';
import { dates, times } from './when.ts';

type Preview = { draft: Partial<Activity>; warnings: string[]; evidence: string[] };
const fields =
  '课程(?:名称|名)?|考试科目|科目|标题|主题|地点|教室|考场|位置|(?:上课|考试|开始|结束)?时间|日期|节次|备注|教师|老师|course|subject|location|room|time|date';
const label = new RegExp('(' + fields + ')\\s*:\\s*', 'gi');
const fieldName = new RegExp('^(?:' + fields + ')$', 'i');
const punctuation = /^[\s,.;、:()·~—-]+|[\s,.;、:()·~—-]+$/g;
const place =
  /在?\s*([\u4e00-\u9fffA-Za-z\d-]{0,12}(?:教学楼|楼|馆|校区|教室|机房|实验室|中心|报告厅|教)(?:[ \t]*(?:[A-Z][ -]?)?\d{2,5}(?:室|教室)?|[ \t]*[A-Z][区座]?)?)|(?:\bin\s+|\bat\s+)?\b((?:room|hall|building|lecture theatre)\s+[A-Z\d][A-Z\d -]{0,8}\d)\b|(?:在|^|\s)([A-Za-z]-?\d{3,4})(?:教室|室)?/i;

function subject(text: string, preview: Preview) {
  const { draft, warnings, evidence } = preview;
  const lines = text.replace(label, '\n$1:').split(/[\n,;。!]/);
  let explicit = '',
    title = '',
    location = '';
  const content: string[] = [];
  for (const line of lines) {
    const [key, ...values] = line.split(':');
    if (values.length && fieldName.test(key)) {
      const value = values.join(':').trim().replace(/[.]$/, '');
      if (!value) continue;
      if (/^(?:课程(?:名称|名)?|科目|考试科目|course|subject)$/i.test(key)) {
        explicit = value;
        continue;
      }
      if (/^(?:标题|主题)$/i.test(key)) {
        title = value;
        continue;
      }
      if (/^(?:地点|教室|位置|考场|location|room)$/i.test(key)) {
        location = value;
        continue;
      }
      if (/^(?:日期|时间|节次|备注|教师|老师|time|date)$/i.test(key)) continue;
    }
    content.push(line);
  }
  const clean = content
    .join('\n')
    .replace(/^(?:实验室|教务处|学院)通知[:，]?/, '')
    .replace(/(?:在|到|地点|考场)(?=[^,。\n]{0,12}(?:楼|教室|馆|实验室|报告厅|机房|[A-Z]\d{2,}))/g, ' ')
    .replace(place, (_raw, cn, en, room) => {
      location ||= (cn || en || room).replace(/^(?:在|到|地点|考场|早|晚)\s*/, '');
      return ' ';
    });
  if (location) {
    draft.location = location.trim().slice(0, 2000);
    evidence.push('地点：' + draft.location);
  }
  const quote = /[《「]([^》」\n]{1,100})[》」]/.exec(text)?.[1];
  const hint =
    clean
      .replace(/【(?:温馨)?(?:通知|提醒|课程|上课通知|考试通知|调课通知)】/g, '')
      .replace(/\b(?:please\s+)?attend\b/gi, '')
      .replace(/原定\s*的?|改[为至到]|延期|取消|停课|另行通知/g, '')
      .replace(
        /(?:各位)?同学们?(?:好|注意)?|(?:请)?大家(?:注意|准时)?|通知\s*[:：]?|(?:上课|考试|开始|结束)?时间\s*[:：]?/g,
        ' ',
      )
      .replace(/\b(?:on|from|to|at|until|in)\s*(?=[,\s.:;!?-]|$)/gi, ' ')
      .replace(/\s*[—~–-]\s*/g, ' ')
      .split('\n')
      .map((part) =>
        part
          .replace(punctuation, '')
          .replace(
            /^(?:(?:请|于|到|在|做|参加|进行|安排|举行|开展|上课|上(?!海)|有|开设|将|次日|至|前交)\s*)+/,
            '',
          )
          .replace(/(?:请|记得|携带|别忘|务必|准时|地点|备注|老师|教师).*/, '')
          .trim(),
      )
      .filter(
        (part) =>
          part.length >= 2 &&
          part.length <= 80 &&
          !/^(?:周|星期|礼拜|开始|结束|上午|下午|晚上|日期|地点|同学|通知|提醒|课程|时间|次日|改为|取消|停课|待定|on|from|to|at|until|in)$/i.test(
            part,
          ),
      )
      .sort((a, b) => Number(kindOf(b, '其他') !== '其他') - Number(kindOf(a, '其他') !== '其他'))[0] || '';
  draft.kind = kindOf(
    [title, explicit, clean, text.includes('考试') ? '考试' : ''].join(' '),
    explicit || quote || hint ? '课程' : '其他',
  );
  const course = explicit || quote || courseOf(title || hint);
  if (course && (explicit || quote || draft.kind !== '其他')) draft.course = course.trim().slice(0, 2000);
  if (!title) {
    if (course && hint.includes(course)) title = hint.replace(/[《》「」]/g, '');
    else if (course)
      title =
        course +
        (['考试', '实验', '复习', '作业'].includes(draft.kind) && kindOf(course, '其他') !== draft.kind
          ? draft.kind
          : '');
    else title = hint;
  }
  if (title) draft.title = title.trim().slice(0, 2000);
  else warnings.push('没有明确的日程标题，请补充。');
  if (draft.course) evidence.push('课程：' + draft.course);
}

/** Pure preview: unresolved fields are absent. Only the editor creates a persisted activity. */
export function extractNotice(text: string, base: Date = new Date()): Preview {
  const result: Preview = { draft: {}, warnings: [], evidence: [] };
  if (!text.trim() || text.length > 20000 || !Number.isFinite(+base)) {
    result.warnings.push('请提供一条完整通知，最多 20,000 字，并确认设备日期。');
    return result;
  }
  const { draft, warnings, evidence } = result;
  draft.detail = text.trim();
  const normalized = text
    .normalize('NFKC')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u200b\ufeff]/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n+/g, '\n')
    .trim();
  const rest = times(dates(normalized, base, result), result);
  subject(rest, result);
  if (
    /停课|取消|作废|另行通知|待定|延期|改期|暂缓|\bcancelled\b|\bcanceled\b|\bpostponed\b/i.test(normalized)
  ) {
    delete draft.date;
    delete draft.time;
    delete draft.end;
    delete draft.endDate;
    warnings.unshift('发现取消、延期或待定等字样，请确认是否仍需安排，未填写日期和钟点。');
  }
  if (draft.date && draft.time) {
    const exists = (date: string, time: string) => {
      const instant = new Date(date + 'T' + time + ':00');
      return dayOf(instant) === date && hour(instant) === time;
    };
    if (!exists(draft.date, draft.time) || (draft.end && !exists(draft.endDate ?? draft.date, draft.end))) {
      delete draft.time;
      delete draft.end;
      delete draft.endDate;
      warnings.push('该钟点在本地时区不存在，请核对。');
    }
  }
  result.warnings = [...new Set(warnings)].slice(0, 10);
  result.evidence = [...new Set(evidence)].slice(0, 12);
  return result;
}
