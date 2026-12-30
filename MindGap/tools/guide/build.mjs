import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as icons from 'lucide-react';
import { byEar } from './ear.mjs';
import { excerpt } from './excerpt.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const output = resolve(root, '../release');
const evidence = process.argv[2] ? resolve(process.argv[2]) : resolve(root, '../.work/evidence');
const url = 'https://icebearhound.github.io/MindGap/';
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('不支持当前版本号');
const read = (...path) => readFileSync(join(...path));
const inline = (type, ...path) => 'data:' + type + ';base64,' + read(...path).toString('base64');
const pictures = new Set([
  'test-home',
  'test-mobile-class',
  'desktop-comparison',
  'test-mobile-bridge',
  'moment-1366',
  'voice-choose-390',
  'voice-pick-390',
  'voice-blank-390',
  'voice-check-390',
  'check-quick-390',
  'check-hear-390',
  'check-quiet-390',
  'rewind-390',
  'custom-loop-390',
  'differences-390',
  'lookup-390',
  'gap-bounds-390',
  'originals-390',
  'projection-match-390',
  'chalk-compare',
  'chalk-read',
  'chalk-message',
]);
const examples = {
  deck: '数据库系统·聚合与分组.md',
  audio: '数据库系统·聚合与分组.wav',
  subtitles: '数据库系统·聚合与分组.srt',
  clock: '校时练习·越往后越慢.srt',
  physics: '大学物理·速度与速率.md',
  probability: '概率论课堂.md',
  schedule: '学习日程·课程、实验与考试.ics',
  cinema: '剪辑入门.md',
  library: '图书角借阅统计.md',
  visit: '看展须知.md',
  plan: '行前说明.srt',
  wayfinding: '导视走查.md',
  interview: '口述展签.md',
  recording: '采访收音.md',
  stop: '采访收音.srt',
  queue: '缓冲区.md',
  steps: '缓冲区.srt',
  illustration: '缓冲区·图解.pdf',
  projection: '投影局部.png',
  chalk: '斜拍黑板.jpg',
};
const dates = Array.from(
  read(output, '演示材料', examples.schedule)
    .toString('utf8')
    .matchAll(/^DTSTART[^:]*:(\d{4})(\d{2})(\d{2})T/gm),
  ([, y, m, d]) => y + '/' + m + '/' + d,
);
if (dates.length !== 3) throw Error('请先生成配套演示日程。');
// Render the eight possible rear positions without embedding executable
// code in the downloaded guide. Front is fixed at slot 1.
const wheel = Array.from({ length: 8 }, (_, rear) => {
  const theta = (Math.PI * rear) / 4;
  const x = Math.round(90 * Math.sin(theta)),
    y = Math.round(-90 * Math.cos(theta));
  const used = (rear + 7) % 8;
  const feedback =
    used === 7
      ? '对了。0 号格空着，下一格就是 1，已经队满。'
      : used === 0
        ? '两个指针都在 1 号格，现在是队空。再试试。'
        : '现在有 ' + used + ' 个任务，还能放 ' + (7 - used) + ' 个。试试把 rear 再往前移。';
  const id = 'rear-' + rear;
  return `<input type="radio" id="${id}" name="rear" aria-label="rear 指向 ${rear} 号格" aria-describedby="${id}-result"><label for="${id}" style="--x:${x}px;--y:${y}px">${rear}</label><output id="${id}-result">${feedback}</output>`;
}).join('\n');
const lecture = read(root, 'assets/lecture.wav');
if (!lecture.equals(read(output, '演示材料', examples.audio))) throw Error('示例录音不一致。');
const vars = {
  ...excerpt(lecture, read(root, 'sample.js').toString('utf8')),
  ...(await byEar(lecture)),
  wheel,
  url,
  version,
  dates: dates.join('、'),
  logo: inline('image/svg+xml', root, 'studio/public/logo.svg'),
  qr: await QRCode.toDataURL(url, {
    width: 420,
    margin: 3,
    errorCorrectionLevel: 'M',
    color: { dark: '#172143' },
  }),
};
const template = read(root, 'tools/guide/guide.html').toString('utf8');
const html = template.replace(/\{\{([\w-]+)(?::([\w-]+))?\}\}/g, (_, token, name) => {
  if (token === 'icon' && Object.hasOwn(icons, name)) {
    return renderToStaticMarkup(
      createElement(icons[name], { size: 20, strokeWidth: 1.8, 'aria-hidden': true }),
    );
  }
  if (token === 'image' && pictures.has(name)) {
    const folder = /^(voice|check)-/.test(name) ? join(root, 'docs/screenshots') : evidence;
    return inline('image/png', folder, name + '.png');
  }
  if ((token === 'data' || token === 'file') && Object.hasOwn(examples, name)) {
    return token === 'file'
      ? examples[name]
      : inline('application/octet-stream', output, '演示材料', examples[name]);
  }
  if (Object.hasOwn(vars, token)) return vars[token];
  throw Error('错误的指南字段：' + token);
});
if (html.includes('{{') || /<script\b|src="https?:/i.test(html)) throw Error('指南不能加载外部资源。');
const target = join(output, '使用指南.html');
writeFileSync(target, html, 'utf8');
console.log('使用指南 ·', (statSync(target).size / 1048576).toFixed(1), 'MiB ·', target);
