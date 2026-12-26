import { player, isBusy, pause } from './media.ts';
import { getLesson, data, update } from './vault.ts';
import { go, toast, type QuestionOrigin, type Route } from './navigation.ts';
import { pageAt, timeline } from './timeline.ts';
import type { Lesson, Source } from './model.ts';
import { clamp } from './time.ts';
export function openLesson(lesson: string | Lesson, options: Partial<Route> = {}) {
  const id = typeof lesson === 'string' ? lesson : lesson.id;
  const l = data().lessons.find((x) => x.id === id);
  if (!l) {
    toast('这节课已从资料库移除。', 'info');
    return;
  }
  if (isBusy() && (id !== player().id || options.study)) {
    toast('请先保存本次录音，或返回录音中的课堂。', 'info');
    return;
  }
  if (!isBusy()) pause();
  const orig = getLesson(id);
  const page = clamp(
    options.page ?? (options.time != null ? pageAt(orig, options.time) : orig.page),
    0,
    orig.slides.length - 1,
  );
  const row = timeline(orig)[page];
  const time = clamp(
    options.time ?? (options.page == null || row.unseen ? orig.pos : row.start),
    0,
    orig.duration,
  );
  update((w) => {
    w.active = id;
    const item = w.lessons.find((x) => x.id === id)!;
    if (!isBusy() && (item.page !== page || item.pos !== time)) {
      item.page = page;
      item.pos = time;
      item.updated = Date.now();
    }
  });
  go({
    screen: 'lesson',
    id,
    ...options,
    page,
    time,
    node: row.unseen && options.node === 'autoplay' ? undefined : options.node,
  });
}
export function openSource(ref: Source, origin?: QuestionOrigin) {
  openLesson(ref.lesson, {
    page: ref.page,
    time: ref.time,
    tab: ref.kind === '转写' ? 'audio' : 'notes',
    node: ref.note,
    noteSource: ref.note ? ref : undefined,
    fromQuestion: origin && { ...origin, source: ref },
  });
}
export function openMap(id?: string, node?: string) {
  if (isBusy() && player().id !== id) {
    toast('先保存录音，再切换课堂。', 'info');
    return;
  }
  if (id && data().lessons.some((x) => x.id === id))
    update((w) => {
      w.active = id;
    });
  go({ screen: 'map', id, node });
}
