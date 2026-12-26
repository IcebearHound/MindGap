import { useMemo, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { sizeOf } from '../core/time.ts';
import { sheet, toast } from '../core/navigation.ts';
import { Btn, Form, ErrorLine } from '../ui/common.tsx';
import { lessonBytes } from './scope.ts';
import { same } from './reconcile.ts';
import { chooseClassrooms, useCloud, type Preview } from './sync.ts';
import './classroom-select.css';

type Control = { view: Preview; saved: (next: Preview) => void };
function rows({ local, remote, base, selection }: Preview) {
  const device = new Map(local.lessons.map((l) => [l.id, l]));
  const cloud = new Map(remote.doc?.workspace.lessons.map((l) => [l.id, l]));
  const known = new Map(base?.lessons.map((l) => [l.id, l]));
  return Array.from(
    new Set([...device.keys(), ...cloud.keys(), ...known.keys(), ...selection.paused]),
    (id) => {
      const here = device.get(id),
        there = cloud.get(id);
      const l = here || there || known.get(id);
      const localBytes = lessonBytes(here),
        cloudBytes = lessonBytes(there);
      const title = l?.title || '当前两端都没有这节课';
      const otherTitle = here && there && here.title !== there.title ? there.title : '';
      return {
        id,
        title,
        otherTitle,
        course: l?.course ?? '',
        date: l?.date ?? '',
        here,
        there,
        localBytes,
        cloudBytes,
      };
    },
  ).sort(
    (a, b) => b.localBytes - b.cloudBytes - (a.localBytes - a.cloudBytes) || b.localBytes - a.localBytes,
  );
}

function Pick({ view, saved }: Control) {
  const [paused, setPaused] = useState(new Set(view.selection.paused));
  const [filter, search] = useState('');
  const automatic = useCloud((s) => s.auto);
  const list = useMemo(() => rows(view), [view]);
  const query = filter.trim().toLowerCase();
  const visible = query
    ? list.filter((l) =>
        (l.title + ' ' + l.course + ' ' + l.date + ' ' + l.otherTitle).toLowerCase().includes(query),
      )
    : list;
  const value = Array.from(paused).sort();
  const changed = !same(value, view.selection.paused);
  const retained = list.reduce((s, x) => s + (paused.has(x.id) ? x.cloudBytes : 0), 0);
  const omitted = list.reduce((s, x) => s + (paused.has(x.id) ? x.localBytes : 0), 0);
  function toggle(id: string, checked: boolean) {
    const copy = new Set(paused);
    if (checked) copy.delete(id);
    else copy.add(id);
    setPaused(copy);
  }
  return (
    <Form
      className="scope-editor"
      label="保存选择"
      dirty={changed}
      protect={changed}
      onSubmit={async () => {
        if (!changed) return;
        saved(await chooseClassrooms(view, value, new AbortController().signal));
        toast(automatic ? '已保存选择，自动同步已关闭。请核对后同步。' : '已保存选择，尚未上传。');
      }}
      extra={
        <small className="sub" role="status">
          已选 {list.length - paused.size} / {list.length}
        </small>
      }
    >
      <div>
        <h3>只同步勾选的课堂</h3>
        <p className="sub">取消勾选，暂停这节课及关联的日程和日报。两端各自保留原件，恢复时再核对。</p>
      </div>
      {list.length > 6 && (
        <input
          type="search"
          aria-label="筛选课堂"
          placeholder="搜索课程、课名或日期"
          value={filter}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.preventDefault();
          }}
          onChange={(e) => search(e.target.value)}
        />
      )}
      <div className="scope-choices" data-compact={visible.length <= 4}>
        {visible.map(({ id, title, otherTitle, course, date, here, there, localBytes, cloudBytes }) => {
          const on = !paused.has(id);
          return (
            <label key={id}>
              <input
                type="checkbox"
                aria-label={'同步 ' + title}
                checked={on}
                onChange={(e) => toggle(id, e.target.checked)}
              />
              <span>
                <b>{title}</b>
                {otherTitle && <small>云端名：{otherTitle}</small>}
                {course && (
                  <small>
                    {course} · {date}
                  </small>
                )}
                <small>
                  {here ? '本机 ' + sizeOf(localBytes) : '本机无此课'} ·{' '}
                  {there ? '云端 ' + sizeOf(cloudBytes) : '云端无此课'}
                </small>
              </span>
              {!on && <small className="scope-hold">暂停</small>}
            </label>
          );
        })}
        {!visible.length && <p className="sub">没有匹配的课堂</p>}
      </div>
      {!!paused.size && (
        <div className="scope-excluded">
          <span>
            暂停 {paused.size} 节 · 跳过本机附件 {sizeOf(omitted)}
          </span>
          {!!retained && <small>原有云端附件 {sizeOf(retained)} 仍占空间，暂停不会删除它们。</small>}
        </div>
      )}
      <small className="sub">
        仅对这台设备上的 @{view.session.name} 生效。新建课堂默认参与同步。
        {automatic && '更改后将关闭自动同步。'}
      </small>
    </Form>
  );
}

export function ClassroomSelect({ view, saved, bytes, issue }: Control & { bytes?: number; issue?: string }) {
  const count = view.selection.paused.length;
  const limit = view.remote.head.limit;
  const exceeded = bytes !== undefined && bytes > limit;
  const available = !!(
    count ||
    view.local.lessons.length ||
    view.remote.doc?.workspace.lessons.length ||
    view.base?.lessons.length
  );
  if (!available) return null;
  return (
    <section className="scope-info">
      <div className="between wrap">
        <b>{count ? '已暂停 ' + count + ' 节课' : '全部课堂参与同步'}</b>
        <Btn
          tone="soft"
          small
          icon={SlidersHorizontal}
          onClick={() => sheet('选择课堂', <Pick view={view} saved={saved} />)}
        >
          选择课堂
        </Btn>
      </div>
      {bytes !== undefined && (
        <>
          <div className="scope-gauge">
            <span
              style={{
                width: Math.min(100, (bytes / limit) * 100) + '%',
                backgroundColor: exceeded ? 'var(--bad)' : undefined,
              }}
            />
          </div>
          <small className={exceeded ? 'bad' : 'sub'}>
            附件合计 {sizeOf(bytes)} · 云端上限 {limit / 1048576} MiB（含加密目录）
          </small>
        </>
      )}
      {issue && <ErrorLine message={issue} />}
      {exceeded && (
        <p className="bad" role="alert">
          仅附件就超出云端容量 {sizeOf(bytes - limit)}。点「选择课堂」暂停大课，已有云端副本仍占空间。
        </p>
      )}
      {bytes === limit && (
        <p className="bad" role="status">
          附件大小已达上限。加密目录还需空间，若没有可复用的内容，请先暂停较大的课堂。
        </p>
      )}
      {!!count && (
        <small className="sub">
          下表只核对参与部分。暂停的课堂、关联日程和引用该课的归档日报保持各端原样。
        </small>
      )}
    </section>
  );
}
