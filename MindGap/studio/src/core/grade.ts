import { findLesson, type Card } from './model.ts';
import type { assess } from './practice.ts';
import { update } from './vault.ts';

// The quiz and the review dialog share a single atomic scheduling update.
export function recordAttempt(id: string, card: string, record: ReturnType<typeof assess>, draft?: Card) {
  update((d) => {
    const source = findLesson(d, id);
    if (draft) source.cards.push(draft);
    source.attempts.push(record.attempt);
    source.updated = Date.now();
    const item = source.cards.find((x) => x.id === card)!;
    item.step = record.step;
    item.due = record.due;
    delete item.support;
    if (record.passed)
      d.events.forEach((e) => {
        if (e.card === card && e.date <= record.attempt.day) e.completed = true;
      });
  });
}
