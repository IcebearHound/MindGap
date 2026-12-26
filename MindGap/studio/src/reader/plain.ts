import { check, clean, MiB, fileTitle, source, maxPages, type Course } from './common';

export async function plain(file: File): Promise<Course> {
  check(file.size <= 8 * MiB, '文本过大，请按章节拆分。');
  const data = new Uint8Array(await file.arrayBuffer());
  const bom = data[0] * 256 + data[1];
  let text: string;
  try {
    const codec = bom === 0xfffe ? 'utf-16le' : bom === 0xfeff ? 'utf-16be' : 'utf-8';
    text = new TextDecoder(codec, { fatal: true }).decode(data);
  } catch {
    text = new TextDecoder('gb18030', { fatal: true }).decode(data);
  }
  check(!text.includes('\0'), '请选择可读的纯文本或 Markdown 课件。');
  const title = fileTitle(file);
  // Preserve the original MindGap Markdown heading, page break and --- rules.
  const sections = text.replace(/\r\n?/g, '\n').split(/\f|^[ \t]*---+[ \t]*$|(?=^#{1,2} )/m, maxPages + 1);
  check(sections.length <= maxPages, '文本页数过多，请按章节拆分。');
  const slides = sections
    .map(clean)
    .filter(Boolean)
    .map((text, i) => ({
      title:
        text
          .split('\n', 1)[0]
          .replace(/^#+\s*/, '')
          .slice(0, 80) || source(title, i + 1),
      text,
      source: source(title, i + 1),
    }));
  check(slides.length, '课件没有可读文字。');
  return { title, slides, terms: [] };
}
