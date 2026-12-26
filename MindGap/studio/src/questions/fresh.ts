import type { Attempt, Card } from '../core/model.ts';
import { label, normalized, usable } from './prompts.ts';
import { sourceRule } from './rules.ts';
import { scenario } from './scenarios.ts';
import { firstDraft } from './variants.ts';

export type FreshVariant = {
  question: string;
  options: string[];
  key: number;
  hint: string;
  explanation: string;
  label: '迁移练习';
};

const parameters = (text: string) => text.match(/\d+/g)?.join(',') ?? '';
const canon = (text: string) => text.normalize('NFKC').replace(/\s+/g, '');

/** Reconstruct the approved exercise from its exact source. A revised card,
 * unknown legacy template or inconsistent choice/key stays on the caller's
 * original practice path. Never infer a new rule from the learner's answer. */
export function freshVariant(c: Card, prior: readonly Attempt[]): FreshVariant | null {
  const d = c.derived;
  if (
    !prior.length ||
    !d ||
    d.kind !== '迁移练习' ||
    !d.options ||
    d.key == null ||
    d.source === '转写' ||
    !d.quote ||
    d.quote.length > 180
  )
    return null;
  if (d.source === '词条' ? !d.term || !label(d.term) : d.term !== undefined) return null;
  const body = normalized(d.quote);
  if (!usable(body)) return null;
  const source = sourceRule(body, d.term);
  if (!source) return null;
  const seed = source.length + 7 * c.page;
  const base = firstDraft(source.rule, seed);
  if (
    !base?.options ||
    base.question !== c.question ||
    base.answer !== c.answer ||
    d.key !== base.key ||
    d.options.length !== base.options.length ||
    d.options.some((v, i) => v !== base.options![i])
  )
    return null;

  const asked = new Set([canon(c.question)]);
  const used = new Set([parameters(c.question)]);
  let round = 0,
    last = '';
  for (const attempt of prior) {
    if (attempt.card !== c.id || attempt.self || !attempt.question.trim()) continue;
    asked.add(canon(attempt.question));
    used.add(parameters(attempt.question));
    last = attempt.answer.split('。', 1)[0];
    round++;
  }
  if (!round) return null;
  // The key depends on the completed round, not on the chosen answer or
  // retry count. Its increment is always one or two, never zero modulo three.
  const slot = (d.key + round + Math.floor(round / 4)) % 3;
  for (let offset = 0; offset < 128; offset++) {
    const draft = scenario(source.rule, seed + round * 43 + offset, round, slot);
    if (!draft?.options || draft.key !== slot) continue;
    const { question, options, key, hint, answer } = draft;
    const tuple = parameters(question);
    if (!tuple || used.has(tuple) || asked.has(canon(question))) continue;
    const correct = options[key];
    if (!correct || correct === last || correct === d.options[d.key] || !answer.startsWith(correct + '。'))
      continue;
    if (options.length !== 3 || new Set(options.map(canon)).size !== 3) continue;
    return { question, options, key, hint, explanation: answer, label: '迁移练习' };
  }
  // Exhaustion is preferable to repeating an old problem as a new variant.
  return null;
}
