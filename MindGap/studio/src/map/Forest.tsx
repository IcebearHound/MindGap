import { useLayoutEffect, useMemo, type ReactNode } from 'react';
import {
  CornerDownRight,
  Focus,
  GitFork,
  MessageCircle,
  Minus,
  Plus,
  Search,
  ChevronRight,
} from 'lucide-react';
import { pathTo, type Graph, type TreePoint } from '../core/graph.ts';
import type { Lesson, Turn } from '../core/model.ts';
import { Empty, IconBtn } from '../ui/common.tsx';
import { place } from './compare.ts';
import { useBoard, useViewport } from './gestures.ts';
import { windowTree, rowIndices, smallSet } from './window.ts';
import { TrailRow, type TrailView } from './Trail.tsx';

type Props = {
  l: Lesson;
  selected: TreePoint;
  seek: number;
  first?: string;
  select: (turn: Turn) => void;
};
export function Tree({
  l,
  selected,
  seek,
  select,
  first,
  graph,
  matching,
  children,
}: Props & { graph: Graph; matching?: Set<string>; children: ReactNode }) {
  const { area, scale, center, zoom, view, events, min, max } = useBoard(graph, selected, seek);
  const trail = useMemo(() => new Set(pathTo(graph, selected.node.id).map((t) => t.id)), [graph, selected]);
  const win = useMemo(
    () =>
      windowTree(
        graph,
        { x: view.x / scale, y: view.y / scale, width: view.width / scale, height: view.height / scale },
        trail,
        selected.node.id,
      ),
    [graph, view, scale, trail, selected],
  );
  return (
    <>
      <div className="tree-tools">
        {children}
        <div className="row zoom-tools">
          <span className="map-pinch">双指缩放</span>
          <IconBtn
            icon={Minus}
            size={16}
            label="缩小地图"
            disabled={scale === min}
            onClick={() => zoom(scale - 0.12)}
          />
          <button type="button" className="scale" onClick={() => zoom(1)} title="恢复原始大小">
            {Math.round(scale * 100)}%
          </button>
          <IconBtn
            icon={Plus}
            size={16}
            label="放大地图"
            disabled={scale === max}
            onClick={() => zoom(scale + 0.12)}
          />
          <IconBtn icon={Focus} label="定位当前提问" onClick={center} />
        </div>
      </div>
      <div className="tree-mat">
        <div
          className="tree-scroll"
          ref={area}
          {...events}
          role="group"
          aria-label="对话地图。上下键切换问题，左右键沿分支移动，加减键缩放，F 定位"
        >
          <div className="tree-bounds" style={{ width: graph.width * scale, height: graph.height * scale }}>
            <div
              className="tree-board"
              style={{ width: graph.width, height: graph.height, transform: 'scale(' + scale + ')' }}
            >
              <svg
                className="tree-connections"
                fill="none"
                aria-hidden
                width={win.width}
                height={win.height}
                style={{ left: win.x, top: win.y }}
                viewBox={[win.x, win.y, win.width, win.height].join(' ')}
              >
                <path d={win.base} />
                <path d={win.active} className="trail" />
              </svg>
              {win.nodes.map(({ node: x, x: left, y: top, children }) => {
                const current = selected.node.id === x.id;
                const pinned = first === x.id;
                return (
                  <button
                    key={x.id}
                    type="button"
                    className={
                      'tree-node' +
                      (trail.has(x.id) ? ' trail' : '') +
                      (pinned ? ' pinned' : '') +
                      (matching && !matching.has(x.id) && !pinned && !current ? ' faded' : '')
                    }
                    data-turn={x.id}
                    style={{ left, top }}
                    aria-pressed={current}
                    tabIndex={current ? 0 : -1}
                    onClick={() => select(x)}
                  >
                    <span className="node-header">
                      {pinned ? (
                        <span className="map-pin">A</span>
                      ) : x.parentId ? (
                        <GitFork size={14} />
                      ) : (
                        <MessageCircle size={14} />
                      )}
                      {place(l, x)}
                      <span className="grow" />
                      {children > 0 ? children + ' 条追问' : x.help || ''}
                    </span>
                    <b className="clamp">{x.question}</b>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

export function Outline({
  l,
  nodes,
  selected,
  select,
  first,
  seek,
  trail,
}: Props & { nodes: TreePoint[]; trail?: TrailView }) {
  const { area, view, read } = useViewport();
  const selectedIndex = nodes.indexOf(selected);
  const index = selectedIndex < 0 ? 0 : selectedIndex;
  const height = trail ? 96 : 103;
  const virtual = nodes.length > smallSet;
  const rows = rowIndices(nodes.length, height, view, index);
  useLayoutEffect(() => {
    const box = area.current!;
    if (selectedIndex < 0) box.scrollTop = 0;
    else if (virtual) box.scrollTop = height * (index + 0.5) - box.clientHeight / 2;
    else {
      const el = box.querySelector<HTMLElement>('.selected');
      if (el) box.scrollTop = el.offsetTop + el.offsetHeight / 2 - box.clientHeight / 2;
    }
    if (box.contains(document.activeElement))
      box.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus({ preventScroll: true });
    read();
  }, [selectedIndex, seek, nodes, read, virtual, height, view.height, view.width]);
  return (
    <div
      className="outline-list"
      ref={area}
      role="group"
      aria-label="问题列表。上下键选择，左右键切换到上文或追问"
    >
      {!nodes.length ? (
        <Empty title="没有匹配节点" icon={Search} />
      ) : (
        <div style={virtual ? { position: 'relative', height: nodes.length * height } : undefined}>
          {rows.map((i) => {
            const { node, level } = nodes[i];
            const active = i === selectedIndex;
            if (trail)
              return (
                <div
                  className={
                    'branch-row trail-row' + (active ? ' selected' : '') + (virtual ? ' virtual' : '')
                  }
                  style={virtual ? { top: i * height, height } : undefined}
                  key={node.id}
                >
                  <TrailRow
                    {...trail}
                    l={l}
                    point={nodes[i]}
                    active={active}
                    pinned={first === node.id}
                    tab={i === index}
                    select={select}
                  />
                </div>
              );
            return (
              <div
                className={'branch-row' + (virtual ? ' virtual' : '')}
                style={{ top: virtual ? i * height : undefined, marginLeft: Math.min(5, level) * 12 }}
                key={node.id}
              >
                <button
                  className={'item-row' + (active ? ' selected' : '')}
                  type="button"
                  aria-pressed={active}
                  tabIndex={i === index ? 0 : -1}
                  data-turn={node.id}
                  onClick={() => select(node)}
                >
                  <span className="row-icon">
                    {first === node.id ? (
                      <span className="map-pin">A</span>
                    ) : node.parentId ? (
                      <CornerDownRight size={18} />
                    ) : (
                      <MessageCircle size={18} />
                    )}
                  </span>
                  <span className="item-text">
                    <b className="clamp">{node.question}</b>
                    <small className="cut">
                      {place(l, node)} · {node.parentId ? '追问' : '新话题'}
                      {node.sample ? ' · 示例' : ''}
                    </small>
                  </span>
                  <ChevronRight size={17} className="dim" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
