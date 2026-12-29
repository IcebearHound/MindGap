import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, lstatSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { badges, cover, launcherArt, shortcuts } from './launcher-art.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const worker = readFileSync(join(root, 'studio/src/pwa/worker.js'), 'utf8');
const digest = (bytes) => createHash('sha384').update(bytes).digest('hex');
const manifest = {
  id: './',
  start_url: './',
  scope: './',
  lang: 'zh-CN',
  name: '知隙 · MindGap',
  short_name: '知隙',
  description: '整理课堂笔记、回听讲解、安排复习。学习资料保存在本机。',
  display: 'standalone',
  background_color: '#f7f7fb',
  theme_color: '#6552d7',
  categories: ['education', 'productivity'],
  shortcuts,
  icons: [
    { src: './touch.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: './icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: './icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};
const generated = ['manifest.webmanifest', 'icon-512.png', 'icon-maskable.png', ...badges];
const marker =
  /<meta name="mindgap-release" content="[0-9a-f]{24}"\/><link rel="manifest" href="\.\/manifest\.webmanifest"\/><link rel="apple-touch-icon" href="\.\/touch\.png"\/>/;
const perception = new Set([
  'characters.json',
  'decoder-epoch-12-avg-2.onnx',
  'encoder-epoch-12-avg-2.int8.onnx',
  'joiner-epoch-12-avg-2.int8.onnx',
  'LICENSE-2.0.txt',
  'LICENSE-MEDIABUNNY.txt',
  'LICENSE-ORT.txt',
  'LICENSE-UNICODE.txt',
  'NOTICE.txt',
  'ORT-ThirdPartyNotices.txt',
  'readings.json',
  'small_rec.onnx',
  'tiny_det.onnx',
  'tokens.txt',
]);

// Only public build artifacts. No catch-all by extension and no walking a
// deployment directory looking for user files, API responses or extra pages.
export function publicAsset(path) {
  if (['index.html', 'logo.svg', 'touch.png', 'third-party.md', cover, ...generated].includes(path))
    return true;
  // These original illustrations are bundled with the user's guide.
  // The publish check also compares them to their exact source files.
  if (
    /^assets\/(?:queue-lesson-[A-Za-z0-9_-]{8}\.pdf|queue-projection-[A-Za-z0-9_-]{8}\.png|queue-chalk-[A-Za-z0-9_-]{8}\.jpg)$/.test(
      path,
    )
  )
    return true;
  if (/^assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]{8}\.(?:css|js|woff2?|ttf|wav|wasm)$/.test(path)) return true;
  if (/^ort\/ort-wasm-simd-threaded\.(?:wasm|mjs)$/.test(path)) return true;
  if (/^models\/bge\/(?:model_quantized\.onnx|tokenizer_config\.json|vocab\.txt)$/.test(path)) return true;
  if (path.startsWith('models/perception/')) return perception.has(path.slice('models/perception/'.length));
  if (
    /^reader\/pdf\/(?:worker\.js|LICENSE|cmaps\/(?:LICENSE|[\w.-]+\.bcmap)|iccs\/(?:LICENSE|[\w.-]+\.icc)|standard_fonts\/(?:LICENSE_\w+|[\w.-]+\.(?:pfb|ttf))|wasm\/(?:LICENSE_\w+|[\w.-]+\.(?:js|wasm)))$/.test(
      path,
    )
  )
    return true;
  return /^reader\/pptx\/(?:LICENSE|THIRD_PARTY_NOTICES\.md|licenses\/(?:ECMA-text-copyright-notice|mtx-decompressor-MPL-2\.0)\.txt|scripts\/ooxml-geometry\/source-manifest\.json)$/.test(
    path,
  );
}
export function packagePwa(folder) {
  if (!lstatSync(folder).isDirectory()) throw Error('需要独立的网页构建目录。');
  const paths = [];
  function scan(dir) {
    const name = join(folder, dir);
    for (const entry of readdirSync(name, { withFileTypes: true })) {
      const path = dir ? dir + '/' + entry.name : entry.name;
      if (entry.isSymbolicLink()) throw Error('离线构建不接受符号链接。');
      if (entry.isFile() && publicAsset(path)) paths.push(path);
      if (
        entry.isDirectory() &&
        (!dir
          ? ['assets', 'ort', 'models', 'reader'].includes(path)
          : dir.startsWith('reader') || dir === 'models')
      )
        scan(path);
    }
  }
  scan('');
  const read = (name) => readFileSync(join(folder, name));
  const save = (name, bytes) => writeFileSync(join(folder, name), bytes);
  const html = read('index.html').toString('utf8').replace(marker, '');
  const entry = [...html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="\.\/(assets\/[^"]+)"/g)].map(
    (x) => x[1],
  );
  if (
    !html.includes('</head>') ||
    !entry.some((name) => name.endsWith('.js')) ||
    html.includes('name="mindgap-release"')
  )
    throw Error('请先用 Vite 构建相对路径的网页入口。');
  const shell = new Set(['index.html', 'logo.svg', 'touch.png', ...generated, ...entry]);
  const reading = new Set();
  for (const path of paths) {
    // Keep numeral widths stable while changing the connection. The large
    // Chinese subsets remain optional and can fall back to the device font.
    if (/^assets\/manrope-latin-wght-normal-[\w-]{8}\.woff2$/.test(path)) shell.add(path);
    if (path.startsWith('reader/') || /^assets\/KaTeX_.+\.(woff2?|ttf)$/.test(path)) reading.add(path);
  }
  for (const [, kind, names] of html.matchAll(/<meta name="mindgap-(shell|reading)" content="([^"]+)">/g)) {
    for (const path of names.split(' ')) {
      if (!publicAsset(path) || !/^assets\/.+\.(js|css)$/.test(path))
        throw Error('不接受此离线界面文件：' + path);
      (kind === 'shell' ? shell : reading).add(path);
    }
  }
  for (const name of [...shell, ...reading])
    if (!paths.includes(name) && !generated.includes(name)) throw Error('缺少离线入口资源：' + name);
  const logo = read('logo.svg').toString('utf8');
  const foreground = logo
    .replace(/<rect [^>]+\/>/, '')
    .replace(
      '<path ',
      '<rect width="128" height="128" fill="url(#a)"/><g transform="translate(14 14) scale(0.78)"><path ',
    )
    .replace('</svg>', '</g></svg>');
  const png = (source) => new Resvg(source, { fitTo: { mode: 'width', value: 512 } }).render().asPng();
  save('manifest.webmanifest', JSON.stringify(manifest, null, 2) + '\n');
  save('icon-512.png', png(logo));
  save('icon-maskable.png', png(foreground));
  // The illustrated cover is for Android. Do not add its PNG to the web shell.
  for (const [name, bytes] of launcherArt()) save(name, bytes);
  const records = [];
  function add(path, bytes) {
    records.push([path, bytes.length, digest(bytes), shell.has(path)]);
  }
  for (const name of [...new Set([...paths, ...generated, cover])].sort())
    if (name !== 'index.html') add(name, read(name));
  // A mutable GitHub Pages path can change while an older tab is still open.
  // Derive each cache key from the exact shipped bytes, including public models.
  const readers = [...reading].filter((name) => !shell.has(name)).sort();
  const version = digest(JSON.stringify([worker, records, readers, html])).slice(0, 24);
  const links =
    '<meta name="mindgap-release" content="' +
    version +
    '"/><link rel="manifest" href="./manifest.webmanifest"/><link rel="apple-touch-icon" href="./touch.png"/>';
  const page = Buffer.from(html.replace('</head>', links + '</head>'));
  add('index.html', page);
  save('index.html', page);
  save(
    'mindgap-sw.js',
    "'use strict';\nconst build=" +
      JSON.stringify({ version, records, readers, launches: shortcuts.map((s) => s.url) }) +
      ';\n' +
      worker,
  );
  return { version, records, readers };
}
if (resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  if (process.argv.length > 3) throw Error('用法：node tools/pwa.mjs [dist 目录]');
  const { version, records } = packagePwa(resolve(process.argv[2] || join(root, 'dist')));
  const size = (rows) => (rows.reduce((sum, row) => sum + row[1], 0) / 1048576).toFixed(1) + ' MB';
  console.log(
    'MindGap PWA · ' +
      version +
      ' · 入口 ' +
      size(records.filter((row) => row[3])) +
      ' · 全量 ' +
      size(records) +
      ' · ' +
      records.length +
      ' 项',
  );
}
