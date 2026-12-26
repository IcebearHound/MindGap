import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const here = join(root, 'tools/field');
if (process.argv.length !== 3 || !process.argv[2].endsWith('.html'))
  throw Error('指定输出文件，例如 node tools/field/build.mjs ../.work/field/试用记录.html');
const file = resolve(process.argv[2]);
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf-8')).version;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('需要客户端版本。');
const logo =
  'data:image/svg+xml;base64,' + readFileSync(join(root, 'studio/public/logo.svg')).toString('base64');
const out = await build({
  configFile: false,
  root: here,
  publicDir: false,
  plugins: [react()],
  logLevel: 'error',
  define: {
    __RELEASE__: JSON.stringify(version),
    __LOGO__: JSON.stringify(logo),
    'process.env.NODE_ENV': '"production"',
  },
  build: {
    write: false,
    license: true,
    cssCodeSplit: false,
    target: 'chrome110',
    minify: 'oxc',
    lib: { entry: join(here, 'record.tsx'), name: 'MindGapObserver', formats: ['iife'] },
  },
});
const assets = (Array.isArray(out) ? out : [out]).flatMap((o) => o.output);
const scripts = assets.filter((f) => f.type === 'chunk');
const css = assets.find((f) => f.type === 'asset' && f.fileName.endsWith('.css'))?.source;
const licenses = assets.find((f) => f.fileName.endsWith('license.md'))?.source;
if (scripts.length !== 1 || !css || !licenses || !String(licenses).includes('react-dom'))
  throw Error('需要一个入口、样式及第三方声明。');
const js = scripts[0].code;
if (/<\/script/i.test(js) || /<\/style/i.test(css)) throw Error('无法嵌入本次脚本或样式。');
const html = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>知隙课堂试用 · 观察记录</title><link rel="icon" href="${logo}"><style>${css}</style></head>
<body><div id="root"></div><noscript>请将试用包解压后，在支持 JavaScript 的浏览器中打开。</noscript>
<details id="licenses"><summary>第三方软件许可</summary><pre>${String(licenses).replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</pre></details>
<script>${js}</script></body></html>`;
mkdirSync(dirname(file), { recursive: true });
writeFileSync(file, html);
console.log('观察记录 ·', version, '·', Math.round(Buffer.byteLength(html) / 1024), 'KiB ·', file);
