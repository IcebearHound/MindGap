import { ScanSearch } from 'lucide-react';
import illustration from '../../../assets/queue-lesson.pdf';
import picture from '../../../assets/queue-projection.png';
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
import { Form, type Progress } from '../ui/common.tsx';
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
  const [book, pictureFile] = await Promise.all([
    exampleFile(illustration, '缓冲区·图解.pdf', 'application/pdf', signal),
    exampleFile(picture, '投影局部.png', 'image/png', signal),
  ]);
  const file = new File([transcript], '缓冲区.srt', { type: 'text/plain' });
  const [deck, cues] = await Promise.all([
    readCourse(book, { signal, onProgress }),
    lecture.readTranscript(file),
  ]);
  signal.throwIfAborted();
  const plan = reviewImport(deck.slides, { caption: { file, cues } });
  async function begin() {
    if (isBusy()) throw Error('请先保存本次录音，再新建练习。');
    const l = newLesson('数据结构', '图解练习 · 打印机的循环缓冲区', deck.slides, 'jade', today());
    const ref = newAttachment(book, book.name, 'deck');
    l.deck = ref.id;
    l.files.push(ref);
    l.terms = deck.terms;
    const current = data();
    const staged = includeMaterials(current, l, new Map([[ref.id, book]]), plan);
    await replaceWorkspace(current, staged.next, staged.files, []);
    openLesson(l.id, { tab: 'notes' });
    photoNote(getLesson(l.id), pictureFile, false, { page: 0, time: 0 });
  }
  return () =>
    sheet(
      '用半张投影找页',
      <Form className="projection-example" icon={ScanSearch} label="新建练习并打开照片" onSubmit={begin}>
        <div className="projection-question">
          <img src={picture} alt="投影局部：front 和 rear 都指向零号格" />
          <div>
            <small>循环队列 · 图解练习</small>
            <h3>
              投影上两个指针都在 0。
              <br />
              老师后来改了哪一个？
            </h3>
          </div>
        </div>
        <ol>
          <li>点「按画面找页」，对照标框，固定到图形相同的那页。</li>
          <li>点「对齐讲解」，找到改口的那句话，选好时刻再保存笔记。</li>
          <li>试着问 AI：「看投影判断题，改过以后队空还是队满？」</li>
        </ol>
        <small className="sub">
          每次新建都会在课程中添加一节练习（{deck.slides.length} 页图解、{cues.length}{' '}
          句模拟字幕，无录音）。照片由你确认后才保存。
        </small>
      </Form>,
    );
}
