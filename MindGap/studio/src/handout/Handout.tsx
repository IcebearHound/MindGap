import { useEffect, useMemo, useRef, useState, useLayoutEffect } from 'react';
import {
  ArrowLeft,
  AudioLines,
  BookOpenCheck,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Image,
  NotebookPen,
  Share2,
  Square,
  Star,
} from 'lucide-react';
import type { Lesson } from '../core/model.ts';
import { revisions } from '../core/corrections.ts';
import { close, sheet, toast } from '../core/navigation.ts';
import { pageOf } from '../core/timeline.ts';
import { excerpt } from '../core/time.ts';
import { isAndroid, platform, saveAs } from '../core/native.ts';
import { isBusy, pause } from '../core/media.ts';
import {
  Badge,
  Btn,
  Empty,
  ErrorLine,
  Field,
  IconBtn,
  Toggle,
  useDismissGuard,
  useLayer,
} from '../ui/common.tsx';
import { describeNotes, mib, nameOf, picture, plan, stamp, type Choices } from './plan.ts';
import { prepare } from './prepare.ts';
import { preview, type Paper } from './publish.ts';
import './handout.css';

export function openHandout(l: Lesson): void {
  if (isBusy()) {
    toast('请先保存当前录音，再制作讲义。', 'info');
    return;
  }
  pause();
  sheet(
    '随课讲义',
    l.notes.length ? (
      <Handout lesson={l} />
    ) : (
      <Empty
        icon={NotebookPen}
        title="先记一笔，再做讲义"
        detail="可选择这节课的笔记、疑问或课堂照片，整理成可离线阅读的 HTML 文件。"
      />
    ),
    l.notes.length ? 'xl' : 'm',
  );
}

function PaperView({ paper }: { paper: Paper }) {
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => preview(host.current!, paper), [paper]);
  return <div className="ho-preview" ref={host} role="region" aria-label="讲义预览" tabIndex={0} />;
}

function describe(bytes: number) {
  return bytes >= mib ? (bytes / mib).toFixed(1) + ' MB' : Math.ceil(bytes / 1024) + ' KB';
}

const pageSize = 8;
function Handout({ lesson: l }: { lesson: Lesson }) {
  const id = useLayer();
  const [choices, set] = useState<Choices>(() => ({
    title: l.title.slice(0, 96),
    ids: new Set(),
    photos: false,
    audio: false,
    slides: false,
  }));
  const [scope, filter] = useState('all');
  const [page, go] = useState(0);
  const [agreed, consent] = useState(false);
  const [keepOld, confirmOld] = useState(false);
  const [paper, show] = useState<Paper>();
  const [saving, lock] = useState(false);
  const [progress, report] = useState<{ value: number; label: string }>();
  const [error, fail] = useState('');
  const active = useRef<AbortController | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const { ids } = choices;
  const { responses } = revisions(l);
  const notes = useMemo(() => {
    const describe = describeNotes(l, l.notes);
    return l.notes
      .map((n) => ({ n, page: pageOf(l, n), ...describe(n) }))
      .sort((a, b) => a.page - b.page || a.n.time - b.n.time);
  }, [l]);
  const pages = useMemo(() => Array.from(new Set(notes.map((item) => item.page))), [notes]);
  const rows = notes.filter(
    ({ n, page }) =>
      scope === 'all' ||
      (scope === 'star' && n.star) ||
      (scope === 'picked' && ids.has(n.id)) ||
      (scope === 'corrections' && responses.has(n.id)) ||
      page === Number(scope),
  );
  const old = notes.filter(({ n, old }) => old && ids.has(n.id));
  const pictures = notes.filter(({ n }) => ids.has(n.id) && picture(n)).length;
  const total = Math.max(1, Math.ceil(rows.length / pageSize));
  const current = Math.min(total - 1, page);
  const all = rows.length > 0 && rows.every(({ n }) => ids.has(n.id));
  const ready = useMemo(() => {
    if (!ids.size) return {};
    try {
      return { draft: plan(l, choices) };
    } catch (e) {
      return { message: e instanceof Error ? e.message : '请核对所选记录。' };
    }
  }, [l, choices]);
  const draft = ready.draft;
  const needApproval = draft?.whole && !agreed;
  const needOldApproval = old.length > 0 && !keepOld;

  function update(partial: Partial<Choices>) {
    const next = { ...choices, ...partial };
    if (partial.ids) {
      if (!partial.ids.size) {
        next.slides = false;
        next.audio = false;
      }
      if (!notes.some(({ n }) => next.ids.has(n.id) && picture(n))) next.photos = false;
    }
    if (partial.ids || partial.audio !== undefined) consent(false);
    fail('');
    set(next);
  }
  function selectAll() {
    const next = new Set(ids);
    for (const { n } of rows)
      if (all) next.delete(n.id);
      else next.add(n.id);
    update({ ids: next });
  }
  function select(key: string) {
    const next = new Set(ids);
    if (!next.delete(key)) next.add(key);
    update({ ids: next });
  }
  function dropOld() {
    const next = new Set(ids);
    for (const { n } of old) next.delete(n.id);
    update({ ids: next });
  }
  useLayoutEffect(() => {
    list.current?.scrollTo(0, 0);
  }, [current, scope]);
  useLayoutEffect(() => {
    head.current?.closest('.sheet-content')?.scrollTo(0, 0);
  }, [paper, !!progress]);
  useEffect(() => () => active.current?.abort(), []);
  useDismissGuard(
    () => {
      if (saving) {
        toast('请先在系统窗口完成或取消保存。', 'info');
        return false;
      }
      active.current?.abort();
      return true;
    },
    () => saving,
  );
  async function build() {
    if (active.current || !draft || needApproval) return;
    confirmOld(false);
    fail('');
    const ctl = new AbortController();
    active.current = ctl;
    report({ value: 0, label: '整理所选记录' });
    try {
      const result = await prepare(l, draft, ctl.signal, (value, label) => report({ value, label }));
      if (!ctl.signal.aborted) show(result);
    } catch (e) {
      if (!ctl.signal.aborted) fail(e instanceof Error ? e.message : '请减少内容后重试。');
    } finally {
      active.current = null;
      report(undefined);
    }
  }
  async function save(share: boolean) {
    if (!paper || !draft || saving || needOldApproval) return;
    lock(true);
    fail('');
    try {
      await saveAs(nameOf(draft.title), paper.file, share);
      close(id);
      toast(share ? '已打开系统分享。' : platform === 'web' ? '已请求下载随课讲义。' : '随课讲义已保存。');
    } catch (e) {
      if (
        (e instanceof DOMException && e.name === 'AbortError') ||
        (e instanceof Error && e.message === '已取消保存。')
      )
        return;
      fail(e instanceof Error ? e.message : '没有保存成功，请重试。');
    } finally {
      lock(false);
    }
  }

  if (progress)
    return (
      <div className="task ho-wait" ref={head}>
        <div className="task-head" role="status">
          <BookOpenCheck size={19} />
          <span>{progress.label}</span>
          <b>{Math.round(progress.value * 100)}%</b>
        </div>
        <progress value={progress.value} max={1} />
        <div className="end">
          <Btn icon={Square} small onClick={() => active.current?.abort()}>
            取消生成
          </Btn>
        </div>
      </div>
    );
  if (paper && draft) {
    const unmatched = draft.chapters.flatMap((c) => c.notes).filter((n) => n.old && !n.pair).length;
    return (
      <div ref={head} className="handout ho-ready">
        <div className="between wrap">
          <Btn
            icon={ArrowLeft}
            small
            tone="quiet"
            disabled={saving}
            onClick={() => {
              fail('');
              show(undefined);
            }}
          >
            调整内容
          </Btn>
          <span className="sub small-text">单文件 HTML · {describe(paper.file.size)}</span>
        </div>
        <PaperView paper={paper} />
        <ErrorLine message={error} />
        {!!old.length && (
          <label className="row ho-confirm">
            <input
              type="checkbox"
              checked={keepOld}
              disabled={saving}
              onChange={(e) => confirmOld(e.target.checked)}
            />
            <span>
              确认保留 {old.length} 条旧记
              {unmatched
                ? unmatched === old.length
                  ? '（未附对应订正）'
                  : '，其中 ' + unmatched + ' 条未附对应订正'
                : '供对照'}
            </span>
          </label>
        )}
        <footer className="ho-footer">
          <span className="sub small-text">
            {draft.whole
              ? '包含整段录音，分享前请再次确认。'
              : draft.clips.length
                ? '含课堂声音，请先确认可以分享。'
                : '用浏览器打开，离线阅读或打印为 PDF。'}
          </span>
          <div className="actions">
            {isAndroid && (
              <Btn icon={Share2} disabled={saving || needOldApproval} onClick={() => save(true)}>
                分享
              </Btn>
            )}
            <Btn
              tone="accent"
              icon={Download}
              spin={saving}
              disabled={needOldApproval}
              onClick={() => save(false)}
            >
              {saving ? '等待系统保存' : '保存 HTML'}
            </Btn>
          </div>
        </footer>
      </div>
    );
  }
  return (
    <div ref={head} className="handout">
      <div className="ho-compose">
        <div className="ho-scope">
          <div className="between">
            <h3>选择课堂记录</h3>
            <Badge tone={l.tone}>
              {ids.size} / {notes.length} 条
            </Badge>
          </div>
          <div className="row ho-filter">
            <select
              aria-label="筛选课堂记录"
              value={scope}
              onChange={(e) => {
                filter(e.target.value);
                go(0);
              }}
            >
              <option value="all">整节课</option>
              <option value="picked">仅已选 · {ids.size}</option>
              <option value="star">仅收藏</option>
              {!!responses.size && <option value="corrections">仅本人订正</option>}
              {pages.map((p) => (
                <option key={p} value={p}>
                  P{p + 1}
                  {p === l.page ? ' · 当前页' : ''}　{excerpt(l.slides[p].title, 20)}
                </option>
              ))}
            </select>
            <button type="button" className="link" disabled={!rows.length} onClick={selectAll}>
              {all ? '取消全选' : '全选'} · {rows.length}
            </button>
          </div>
          <div ref={list} className="ho-rows">
            {rows.length ? (
              rows
                .slice(current * pageSize, (current + 1) * pageSize)
                .map(({ n, page: p, kind, old, pair }) => (
                  <label key={n.id} className={ids.has(n.id) ? 'chosen' : ''}>
                    <input type="checkbox" checked={ids.has(n.id)} onChange={() => select(n.id)} />
                    <span>
                      <small>
                        P{p + 1} · {stamp(n.time)} · <b className={old ? 'ho-old' : ''}>{kind}</b>
                        {pair && <span>对照 {pair}</span>}
                        {picture(n) && <Image size={14} />}
                        {n.star && <Star size={13} />}
                      </small>
                      <span className="clamp">{n.text || kind}</span>
                    </span>
                  </label>
                ))
            ) : (
              <div className="ho-empty">{scope === 'picked' ? '还没有勾选记录。' : '这部分没有记录。'}</div>
            )}
          </div>
          {total > 1 && (
            <div className="end ho-pager">
              <IconBtn
                label="上组记录"
                disabled={!current}
                icon={ChevronLeft}
                onClick={() => go(current - 1)}
              />
              <small>
                {current + 1} / {total}
              </small>
              <IconBtn
                label="下组记录"
                disabled={current === total - 1}
                icon={ChevronRight}
                onClick={() => go(current + 1)}
              />
            </div>
          )}
        </div>
        <div className="ho-options">
          <Field label="讲义标题">
            <input value={choices.title} maxLength={96} onChange={(e) => update({ title: e.target.value })} />
          </Field>
          <p>默认只带标题、所选正文、类型、页码与时间。不附聊天、引用、识别文字或原文件。</p>
          <Toggle
            title="带上照片与手写"
            sub={pictures ? pictures + ' 张配图，重绘后移除原图元数据。' : '先选带图片的记录。'}
            checked={choices.photos}
            disabled={!pictures}
            onChange={(photos) => update({ photos })}
          />
          <Toggle
            title="附上课件摘录"
            sub="仅摘录所选记录所在页的前 360 字。"
            checked={choices.slides}
            disabled={!ids.size}
            onChange={(slides) => update({ slides })}
          />
          {l.audio ? (
            <Toggle
              title="附上原声片段"
              sub="每条取前 3 秒到后 12 秒，重叠部分合并。可能听到其他人的声音。"
              checked={choices.audio}
              disabled={!ids.size}
              onChange={(audio) => update({ audio })}
            />
          ) : (
            <small className="sub">本课没有录音，仍会标出记录时间。</small>
          )}
          {!!draft?.clips.length && (
            <div className="ho-audio">
              <details>
                <summary>
                  <AudioLines size={16} /> {draft.clips.length} 段 · 共 {stamp(draft.duration)}　查看范围
                </summary>
                <div>
                  {draft.clips.map((c) => (
                    <span key={c.from}>
                      {stamp(c.from)} – {stamp(c.to)}
                    </span>
                  ))}
                </div>
              </details>
              {draft.whole && (
                <label className="row">
                  <input type="checkbox" checked={agreed} onChange={(e) => consent(e.target.checked)} />
                  片段覆盖整段录音，我确认可以附上。
                </label>
              )}
            </div>
          )}
        </div>
      </div>
      <ErrorLine message={ready.message || error} />
      <footer className="ho-footer">
        <span className="sub small-text" role="status">
          {needApproval
            ? '请先确认整段录音可分享。'
            : draft
              ? draft.chapters.length +
                ' 页课件 · ' +
                draft.total +
                ' 条记录' +
                (draft.images.size ? ' · ' + draft.images.size + ' 张配图' : '')
              : '勾选记录后，先预览再保存。'}
          {!!old.length && (
            <span className="ho-old">
              含 {old.length} 条旧记
              <button type="button" className="link" onClick={dropOld}>
                取消勾选旧记
              </button>
            </span>
          )}
        </span>
        <Btn icon={Eye} tone="accent" onClick={build} disabled={!draft || needApproval}>
          预览讲义
        </Btn>
      </footer>
    </div>
  );
}
