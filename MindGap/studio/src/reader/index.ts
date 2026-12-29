import { check, format, messageFor, progress, ReaderError, type ReadOptions, type Course } from './common';
import { readers } from './modules';

export { PageView, type PageViewProps } from './PageView';
export type { Course, ReadOptions };

export async function readCourse(file: File, options: ReadOptions = {}): Promise<Course> {
  progress(options, 0, '正在检查课件');
  check(file.size, '课件为空，请重新选择文件。');
  try {
    let book: Course;
    switch (format(file)) {
      case 'pptx':
        book = await (await readers.pptx()).readPptx(file, options);
        break;
      case 'pdf':
        book = await (await readers.pdf()).readPdf(file, options);
        break;
      case 'lens':
        book = (await (await readers.lens()).readLens(file, options)).course;
        break;
      case 'txt':
      case 'md':
      case 'markdown':
        book = await (await import('./plain')).plain(file);
        break;
      case 'ppt':
        throw new ReaderError('请先将旧版 PPT 另存为 PPTX 或 PDF。');
      default:
        throw new ReaderError('支持 PPTX、PDF、LectureLens 课程包、Markdown 或 TXT。');
    }
    // A successful import must fit the same bounds as the persisted lesson.
    check(
      book.title.length <= 2000 &&
        book.slides.every(
          (slide) =>
            slide.title.length <= 2000 && (slide.source?.length ?? 0) <= 2000 && slide.text.length <= 500000,
        ),
      '单页文字或标题太长，请分段或按章节导出。',
    );
    check(
      book.terms.length <= 30000 &&
        book.terms.every((t) => t.term.length <= 300 && t.definition.length <= 500000),
      '术语过多或过长，请按章节导出课程包。',
    );
    progress(options, 1, '课件已就绪');
    return book;
  } catch (error) {
    options.signal?.throwIfAborted();
    throw messageFor(error, '课件读取失败，请检查格式、加密设置或重新导出。');
  }
}
