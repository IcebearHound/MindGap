// Build a standalone experiment with the *same* matcher as the client.
// All speech, pictures and executable code are local and fully enumerated.
import { build } from 'vite';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { bookmark } from '../../studio/src/listen/marks.ts';
import { example } from './sample.mts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const read = (file) => readFileSync(join(root, file));
const { track, phrase } = await example(read('assets/lecture.wav'));
const code = bookmark(phrase);
const version = JSON.parse(read('package.json').toString()).version;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('请核对客户端版本。');
const output = await build({
  configFile: false,
  envFile: false,
  publicDir: false,
  logLevel: 'error',
  build: {
    target: 'es2022',
    write: false,
    sourcemap: false,
    lib: {
      entry: join(here, 'lab.mts'),
      name: 'MindGapAudioExample',
      formats: ['iife'],
    },
  },
});
const chunks = (Array.isArray(output) ? output : [output]).flatMap((x) => x.output);
if (
  chunks.length !== 1 ||
  chunks[0].type !== 'chunk' ||
  chunks[0].imports.length ||
  chunks[0].dynamicImports.length ||
  /<\/script/i.test(chunks[0].code)
)
  throw Error('请检查示例依赖。');
const script = chunks[0].code.replace(/\r\n?/g, '\n');
const data = {
  version,
  script,
  code,
  hash: createHash('sha256').update(script).digest('base64'),
  css: read('tools/listen/lab.css').toString('utf8'),
  logo: 'data:image/svg+xml;base64,' + read('studio/public/logo.svg').toString('base64'),
  qr: await QRCode.toDataURL(code, {
    scale: 9,
    margin: 4,
    errorCorrectionLevel: 'M',
    color: { dark: '#151c36' },
  }),
  pcm: Buffer.from(track.buffer, track.byteOffset, 675 * 1600 * 2).toString('base64'),
};
const page = read('tools/listen/lab.html')
  .toString('utf8')
  .replace(/\{\{(\w+)\}\}/g, (_, token) => {
    if (!Object.hasOwn(data, token)) throw Error('未知模板变量 ' + token);
    return data[token];
  });
const file = join(root, '../release', '知隙-以声定位-' + version + '.html');
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, page, 'utf8');
console.log('知隙 · 以声定位', Buffer.byteLength(page), 'B', file);
