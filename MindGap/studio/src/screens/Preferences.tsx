import { removeLessons } from '../ui/Remove.tsx';
import { useState, useEffect } from 'react';
import {
  ArrowLeftRight,
  BookOpen,
  CalendarClock,
  Check,
  ChevronRight,
  Cpu,
  Download,
  HardDrive,
  Info,
  Laptop,
  ListRestart,
  Monitor,
  Moon,
  Palette,
  ShieldCheck,
  SlidersHorizontal,
  ThumbsUp,
  MessagesSquare,
  Sun,
  Trash2,
  Upload,
  WifiOff,
} from 'lucide-react';
import { useData, data, update, storage } from '../core/vault.ts';
import { examples } from '../core/seed.ts';
import { type Prefs } from '../core/model.ts';
import { label, platform, call, saveAs } from '../core/native.ts';
import { sizeOf } from '../core/time.ts';
import { go, work, sheet, pick, toast } from '../core/navigation.ts';
import { engineName } from '../intelligence/engineName.ts';
import { recentPoints } from '../intelligence/boundary.ts';
import { ServiceSettings } from '../study/ServicePanel.tsx';
import { ProfileFields } from '../ui/Chat.tsx';
import {
  Btn,
  Badge,
  PageHeader,
  Section,
  Callout,
  Field,
  Row,
  Segments,
  Toggle,
  Avatar,
  Form,
  confirmAction,
  task,
} from '../ui/common.tsx';
import { notificationSettings } from './Planner.tsx';
import { AccountRow } from '../network/AccountUI.tsx';
import { ClientDownload } from '../pwa/Downloads.tsx';
import { WebOffline } from '../pwa/index.tsx';
import { NativeUpdates } from '../ui/Updates.tsx';
import '../styles/settings.css';

declare const __MINDGAP_VERSION__: string;

function apply(p: Partial<Prefs>) {
  update((w) => {
    Object.assign(w.prefs, p);
  });
}
function editIdentity() {
  const p = data().prefs;
  sheet(
    '个人资料',
    <Form
      onSubmit={(fd) => {
        apply({ name: (fd.get('name') + '').trim(), goal: (fd.get('goal') + '').trim() });
        toast('个人资料已更新');
      }}
    >
      <Field label="怎么称呼你">
        <input data-focus name="name" defaultValue={p.name} maxLength={35} placeholder="留空也可以" />
      </Field>
      <Field label="学习目标" hint="使用生成模型时，目标会作为讲解背景。">
        <textarea
          rows={4}
          name="goal"
          defaultValue={p.goal}
          maxLength={500}
          placeholder="例如：准备期末，上课听懂概念后要能独立做题。"
        />
      </Field>
    </Form>,
  );
}
function modelSetup() {
  sheet('讲解引擎', <Engine />);
}
function Engine() {
  const { prefs: p } = useData();
  const [installed, set] = useState<boolean>(),
    [models, save] = useState<string[]>(),
    [connecting, check] = useState(false),
    [error, problem] = useState('');
  useEffect(() => {
    work(async () => set(await (await import('../intelligence/local.ts')).exists()));
  }, []);
  async function detect() {
    check(true);
    problem('');
    try {
      const list = await call<string[]>('models');
      save(list);
      if (!list.length) problem('没有找到已安装的本地模型。');
    } catch {
      problem('未连接到 Ollama。请先在本机启动服务并准备模型。');
    } finally {
      check(false);
    }
  }
  function importModel(file: File) {
    task(
      '导入本机模型',
      async (progress) => {
        progress(0.02, '正在保存模型文件，请保持应用开启');
        await (
          await import('../intelligence/local.ts')
        ).install(file, (rate) => progress(0.02 + rate * 0.96, rate === 1 ? '正在检查模型文件' : undefined));
        progress(1, '模型已保存');
      },
      () => {
        set(true);
        apply({ model: '@qwen' });
        toast('已启用 Qwen3 · 本机生成');
      },
      false,
    );
  }
  function configure(model: string) {
    apply({ model });
    toast(model ? '已切换讲解引擎' : '已启用本机语义导学');
  }
  return (
    <div className="stack engine-panel">
      <Callout tone="jade" icon={ShieldCheck}>
        识别、检索和默认讲解在设备上完成。重要结论请回到课件和原声核对。
      </Callout>
      <Row
        title="语义导学"
        sub="内置 BGE 中文检索，组合原文依据与分步引导。示例课含专门编写的讲解。"
        active={!p.model}
        icon={BookOpen}
        side={!p.model ? <Check size={18} /> : undefined}
        onClick={() => configure('')}
      />
      <ServiceSettings />
      <div className="box stack">
        <div className="row">
          <Cpu size={20} className="brand-ink" />
          <h3 className="grow">Qwen3 · 0.6B</h3>
          {installed ? <Badge tone="jade">已导入</Badge> : <Badge>可选</Badge>}
        </div>
        <p className="sub small-text">
          离线生成中文讲解。适合短题与材料梳理，占用约 378 MB 存储，低内存设备建议使用语义导学。
        </p>
        {installed ? (
          <div className="between">
            <Btn
              tone={p.model === '@qwen' ? 'soft' : 'accent'}
              icon={p.model === '@qwen' ? Check : Cpu}
              onClick={() => configure('@qwen')}
            >
              {p.model === '@qwen' ? '正在使用' : '启用生成模型'}
            </Btn>
            <Btn
              tone="quiet"
              onClick={() =>
                confirmAction(
                  '从设备移除生成模型？',
                  '保留已生成的讲解，本机将切换到内置语义导学。',
                  async () => {
                    await (await import('../intelligence/local.ts')).removeEngine();
                    set(false);
                    if (data().prefs.model === '@qwen') apply({ model: '' });
                    toast('已移除模型文件');
                  },
                  '移除模型',
                )
              }
            >
              移除
            </Btn>
          </div>
        ) : (
          <>
            <small className="dim">配套文件：Qwen3-0.6B-Q4_K_M.gguf</small>
            <Btn icon={Upload} onClick={() => pick('.gguf', importModel)}>
              选择本机模型文件
            </Btn>
          </>
        )}
      </div>
      {platform === 'windows' && (
        <div className="stack">
          <div className="between">
            <b>Ollama · 这台电脑</b>
            <Btn spin={connecting} small onClick={detect}>
              检测服务
            </Btn>
          </div>
          <small className="sub">
            仅连接 127.0.0.1:11434。选择后，问题和相关课堂片段将发送给所选本机服务。
          </small>
          {error && <Callout tone="peach">{error}</Callout>}
          {models?.map((name) => (
            <Row
              icon={Laptop}
              key={name}
              title={name}
              active={p.model === name}
              side={p.model === name ? <Check size={18} /> : undefined}
              onClick={() => configure(name)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
function StorageCard() {
  const w = useData();
  const [summary, set] = useState<Awaited<ReturnType<typeof storage>>>();
  useEffect(() => {
    work(async () => set(await storage()));
  }, [w.lessons]);
  const demo = w.lessons.filter((l) => l.sample && l.id.startsWith('demo-'));
  function remove() {
    removeLessons(demo, true);
  }
  function add() {
    const demo = examples();
    update((w) => {
      w.lessons.push(...demo.lessons);
      w.events.push(...demo.events);
      if (!w.active) w.active = demo.active;
    });
    toast('已载入三节示例课', 'ok', { label: '查看', fn: () => go('library') });
  }
  return (
    <div className="surface pad">
      <Section title="资料与设备" icon={HardDrive} />
      <AccountRow />
      <ClientDownload row />
      <WebOffline />
      <NativeUpdates />
      <Row
        icon={ArrowLeftRight}
        title="资料接力与备份"
        sub={summary ? summary.count + ' 个附件 · ' + sizeOf(summary.total) : '检查存储空间…'}
        onClick={() => go('transfer')}
      />
      {demo.length ? (
        <Row
          icon={Trash2}
          title="移除示例资料"
          sub={demo.length + ' 节示例课，包含课内修改'}
          onClick={remove}
        />
      ) : (
        <Row icon={ListRestart} title="恢复示例课堂" sub="数据库系统、高等数学、数据结构" onClick={add} />
      )}
      <Row icon={Info} title={'关于知隙 · ' + label} sub={'MindGap ' + __MINDGAP_VERSION__} onClick={about} />
    </div>
  );
}
async function notices() {
  const response = await fetch('./third-party.md');
  if (!response.ok || response.headers.get('content-type')?.includes('text/html'))
    throw Error('开发预览不含授权汇编，请在发行客户端查看。');
  const text = await response.text();
  sheet(
    '开源组件与许可',
    <div className="stack">
      <Btn
        icon={Download}
        onClick={() => work(() => saveAs('MindGap-开源许可.md', new Blob([text], { type: 'text/markdown' })))}
      >
        导出完整许可文件
      </Btn>
      <pre className="notices">{text}</pre>
    </div>,
    'l',
  );
}
function about() {
  sheet(
    '关于知隙',
    <div className="stack">
      <div className="row">
        <img src="./logo.svg" alt="" width={48} />
        <div>
          <h3>知隙 · MindGap</h3>
          <small className="sub">
            {label} · {__MINDGAP_VERSION__}
          </small>
        </div>
      </div>
      <p>
        用一条时间轴串起课堂与复习。课程、问答和画像默认保存在这台设备。可选择加密云同步、设备直传或导出备份。
      </p>
      <Callout tone="jade" icon={WifiOff}>
        内置中文语义检索、普通话转写和图像识别。使用前请确认拥有资料使用权和必要的录音许可。
      </Callout>
      <Row
        title="开源组件与许可"
        sub="查看模型、字体、阅读器与运行库的授权说明"
        icon={BookOpen}
        onClick={() => work(notices)}
      />
    </div>,
  );
}
function LearningRecord() {
  const { lessons, prefs } = useData();
  const recent = recentPoints(lessons);
  return (
    <div className="learning-record">
      <h3>{recent.length ? '最近的调整' : '知隙如何调整讲解'}</h3>
      {recent.length ? (
        recent.map((p, i) => (
          <div className="learning-point" key={i}>
            <div className="between">
              <small className="sub cut">
                {p.lesson} · P{p.page + 1}
              </small>
              <Badge tone={p.depth === '详细' ? 'iris' : 'jade'}>
                {prefs.style === '启发' ? '启发' : p.style} · {p.depth}
              </Badge>
            </div>
            <b className="clamp">{p.title}</b>
            <small className="sub">{p.why}</small>
          </div>
        ))
      ) : (
        <>
          <div className="learning-rule">
            <BookOpen size={19} />
            <span className="item-text">
              <b>卡住时，先补基础</b>
              <small>答错、看过提示或留下疑问时，举例拆开讲。</small>
            </span>
          </div>
          <div className="learning-rule">
            <Check size={19} />
            <span className="item-text">
              <b>会做了，就少讲</b>
              <small>独立答对后讲关键步骤，连续答对后只讲重点。</small>
            </span>
          </div>
          <div className="learning-rule">
            <ThumbsUp size={19} />
            <span className="item-text">
              <b>记住有用的讲法</b>
              <small>点「有帮助」会沿用这种讲法，点「没看懂」会换一种。</small>
            </span>
          </div>
        </>
      )}
      <p className="sub small-text">只想改一道题？发送前点输入框下方的讲法，选「只改本次」。</p>
    </div>
  );
}
export default function Preferences() {
  const w = useData(),
    p = w.prefs;
  return (
    <div className="page preferences">
      <PageHeader
        title="学习画像"
        sub={p.adaptive ? '根据答题记录和反馈自动调整讲解。' : '正在使用固定讲法。'}
      />
      <div className="preferences-grid">
        <div className="stack">
          <section className="surface pad profile-info">
            <button type="button" className="row" onClick={editIdentity}>
              <Avatar name={p.name} />
              <span className="item-text">
                <b className="cut">{p.name || '我的学习空间'}</b>
                <small className="clamp">{p.goal || '设置称呼与学习目标'}</small>
              </span>
              <ChevronRight size={17} />
            </button>
          </section>
          <section className="surface pad">
            <Section title="讲解偏好" icon={SlidersHorizontal} />
            <ProfileFields value={p} onChange={apply} />
            {p.adaptive && <LearningRecord />}
          </section>
        </div>
        <div className="stack">
          <section className="surface pad">
            <Section title="学习助手" icon={MessagesSquare} />
            <Row title="讲解引擎" sub={engineName(p)} onClick={modelSetup} icon={Cpu} />
            <Row
              title="日程提醒"
              sub={p.alert ? (p.lead ? '提前 ' + p.lead + ' 分钟' : '开始时') : '关闭'}
              onClick={notificationSettings}
              icon={CalendarClock}
            />
          </section>
          <section className="surface pad stack display-options">
            <Section title="外观与操作" icon={Palette} />
            <Segments
              label="界面主题"
              value={p.theme}
              options={[
                { id: 'system', label: '系统', icon: Monitor },
                { id: 'light', label: '浅色', icon: Sun },
                { id: 'dark', label: '深色', icon: Moon },
              ]}
              onChange={(theme) => apply({ theme })}
            />
            <div className="between">
              <b>文字大小</b>
              <Segments
                label="文字大小"
                value={p.font}
                options={['标准', '大字']}
                onChange={(font) => apply({ font })}
              />
            </div>
            <Toggle
              title="减少动态效果"
              checked={p.reduceMotion}
              onChange={(reduceMotion) => apply({ reduceMotion })}
            />
          </section>
          <StorageCard />
        </div>
      </div>
    </div>
  );
}
