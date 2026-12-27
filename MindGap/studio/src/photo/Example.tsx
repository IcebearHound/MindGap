import { useState } from 'react';
import { ScanSearch, Presentation, ScanLine } from 'lucide-react';
import illustration from '../../../assets/queue-lesson.pdf';
import picture from '../../../assets/queue-projection.png';
import chalkboard from '../../../assets/queue-chalk.jpg';
import transcript from '../../../tests/ring/缓冲区.srt?raw';
import { lecture } from '../core/engines.ts';
import { newAttachment, newLesson } from '../core/model.ts';
import { today } from '../core/time.ts';
import { sheet } from '../core/navigation.ts';
import { data, getLesson, replaceWorkspace } from '../core/vault.ts';
import { isBusy } from '../core/media.ts';
import { openLesson } from '../core/open.ts';
import { readCourse } from '../reader/index.ts';
import { includeMaterials, reviewImport } from '../combined/plan.ts';
import { Form, Segments, type Progress } from '../ui/common.tsx';
import { photoNote } from '../ui/Notes.tsx';
import './example.css';

async function exampleFile(url: string, name: string, type: string, signal: AbortSignal) {
  const response = await fetch(url, { signal });
  if (!response.ok) throw Error('练习材料暂时无法打开，请确认已下载完整应用。');
  return new File([await response.blob()], name, { type });
}

// Show the materials before creating anything. The same import review,
// image comparison, timestamp picker and tutor handle non-example files.
export async function prepare(onProgress: Progress, signal: AbortSignal) {
  const [book, pictureFile, boardFile] = await Promise.all([
    exampleFile(illustration, '缓冲区·图解.pdf', 'application/pdf', signal),
    exampleFile(picture, '投影局部.png', 'image/png', signal),
    exampleFile(chalkboard, '斜拍黑板.jpg', 'image/jpeg', signal),
  ]);
  const file = new File([transcript], '缓冲区.srt', { type: 'text/plain' });
  const [deck, cues] = await Promise.all([
    readCourse(book, { signal, onProgress }),
    lecture.readTranscript(file),
  ]);
  signal.throwIfAborted();
  const plan = reviewImport(deck.slides, { caption: { file, cues } });
  async function begin(input: FormData) {
    if (isBusy()) throw Error('请先保存本次录音，再新建练习。');
    const l = newLesson('数据结构', '图解练习 · 打印机的循环缓冲区', deck.slides, 'jade', today());
    const ref = newAttachment(book, book.name, 'deck');
    l.deck = ref.id;
    l.files.push(ref);
    l.terms = deck.terms;
    const current = data();
    const staged = includeMaterials(current, l, new Map([[ref.id, book]]), plan);
    await replaceWorkspace(current, staged.next, staged.files, []);
    // The board exercise starts in class on P2. There are no supplied
    // corners, OCR text or answer timestamps in either photo.
    const board = input.get('capture') === 'board';
    openLesson(l.id, { tab: 'notes', page: board ? 1 : 0 });
    const active = getLesson(l.id);
    photoNote(active, board ? boardFile : pictureFile, false, { page: active.page, time: active.pos });
  }
  return () =>
    sheet(
      '找回老师的更正',
      <Form className="projection-example" icon={ScanSearch} label="新建练习并打开照片" onSubmit={begin}>
        <Capture />
        <small className="sub">
          每次新建都会在课程中添加一节练习（{deck.slides.length} 页图解、{cues.length}{' '}
          句模拟字幕，无录音）。照片由你确认后才保存。
        </small>
      </Form>,
    );
}

function Capture() {
  const [kind, choose] = useState<'projection' | 'board'>('projection');
  const board = kind === 'board';
  return (
    <>
      <input type="hidden" name="capture" value={kind} />
      <Segments
        label="练习照片"
        value={kind}
        onChange={choose}
        options={[
          { id: 'projection', icon: Presentation, label: '半张投影' },
          { id: 'board', icon: ScanLine, label: '斜拍黑板' },
        ]}
      />
      <div className={'projection-question' + (board ? ' with-board' : '')}>
        <img
          src={board ? chalkboard : picture}
          alt={board ? '教室斜拍示意图：黑板旁贴着校内通知' : '投影局部：front 和 rear 都指向零号格'}
        />
        <div>
          <small>{board ? '课堂板书 · 合成照片' : '循环队列 · 图解练习'}</small>
          <h3>
            {board ? (
              <>
                从侧面拍的板书，
                <br />
                能把通知排除吗？
              </>
            ) : (
              <>
                投影上两个指针都在 0。
                <br />
                老师后来改了哪一个？
              </>
            )}
          </h3>
        </div>
      </div>
      <ol>
        {board ? (
          <>
            <li>等板面自动拉正。点照片，切到「原图选区」，看通知是否在框外。</li>
            <li>核对板书文字。若未自动识字，点「识别图中文字」。</li>
            <li>点引文或「对齐讲解」，找出老师更正指针的那一句。</li>
          </>
        ) : (
          <>
            <li>知隙会自动找页。点「核对 P2」或「按画面找页」，对照标框再固定页码。</li>
            <li>点「对齐讲解」，找到改口的那句话，选好时刻再保存笔记。</li>
            <li>试着问 AI：「看投影判断题，改过以后队空还是队满？」</li>
          </>
        )}
      </ol>
    </>
  );
}
