import type { Activity } from '../core/model.ts';

export function kindOf(text: string, fallback: Activity['kind'] = '课程'): Activity['kind'] {
  if (/班会|假期|放假|值班|校庆|运动会|\b(holiday|vacation)\b/i.test(text)) return '其他';
  if (/作业|提交|交付|实验报告|截止|\b(homework|assignment|deadline)\b/i.test(text)) return '作业';
  if (/复习|复盘|回顾|\breview\b/i.test(text)) return '复习';
  if (
    /考试|测验|笔试|机考|小测|期末考|期中考|补考|答辩|\b(exam(?:ination)?|quiz|midterm|final)\b/i.test(text)
  )
    return '考试';
  if (/实验(?!楼|室|中心)|实训|上机|\b(lab(?:oratory)?|practicum)\b/i.test(text)) return '实验';
  if (/上课|补课|课程|讲座|授课|课$|\b(course|class|lecture|seminar)\b/i.test(text)) return '课程';
  return fallback;
}

export function courseOf(title: string) {
  const quoted = /[《「]([^》」\n]{1,100})[》」]/.exec(title)?.[1];
  if (quoted) return quoted.trim();
  const course = title
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/^(?:课程|考试|实验|复习|作业|通知)\s*[:·-]\s*/, '')
    .replace(
      /(?:\s*[·:_-]?\s*)(?:(?:期中|期末|随堂)?(?:考试|测验|复习|小测|测试)|提交作业|作业|实验课?|上机课?|补课|上课|讲座|授课|课程|课|期中考|期末考|实训|补考|答辩)(?:通知|安排|[一二三四五六七八九十\d]+)?$/,
      '',
    )
    .replace(
      /\s+(?:(?:final|midterm)\s+)?(?:exam(?:ination)?|lab|class|lecture|quiz|assignment|seminar|review|homework|midterm|final)\s*\d*$/i,
      '',
    )
    .trim();
  return /^(?:通知|提醒|上课|课程|考试|实验|复习|作业|讲座|补课|实验课|请注意|class|lecture|exam|lab|quiz|homework)$/i.test(
    course,
  )
    ? ''
    : course;
}
