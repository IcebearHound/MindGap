import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Run after Vite, before either client packages the dist tree. This is an
// offline build step: every upstream text is in the bundle, npm or licenses/.
const root = fileURLToPath(new URL('../', import.meta.url));
const dist = resolve(process.argv[2] ?? join(root, 'dist'));
const modules = join(root, 'node_modules');
const licenses = join(root, 'tools/licenses');
const marker = '<!-- mindgap:runtime-notices -->';
const end = '<!-- /mindgap:runtime-notices -->';

function check(ok, message) {
  if (!ok) throw new Error(message);
}
function read(base, path) {
  const data = readFileSync(join(base, path));
  check(data.length, `许可资料为空：${path}`);
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(data);
}
const asset = (path) => read(dist, path);
const upstream = (path) => read(licenses, path);
const npm = (path) => read(modules, path);
const version = (name) => JSON.parse(npm(`${name}/package.json`)).version;

function original(title, text) {
  const fence = '````';
  check(!text.includes(fence), `请检查 ${title} 的 Markdown 围栏。`);
  return `### ${title}\n\n${fence}text\n${text}${text.endsWith('\n') ? '' : '\n'}${fence}`;
}

function fromAssets(folder, paths) {
  return paths.map((name) => original(`${folder}/${name}`, asset(`${folder}/${name}`))).join('\n\n');
}

function publishedPackages(vite) {
  const rows = [...vite.matchAll(/^## ([@a-zA-Z0-9_./-]+) - ([\d.\w-]+) \(/gm)];
  return [
    '## 构建依赖的发布来源',
    ...rows.map(([, name, v]) => `- [${name} ${v}](https://www.npmjs.com/package/${name}/v/${v})`),
  ].join('\n');
}

function verifyRuntime(vite) {
  // Converted models have immutable upstream revisions; changed byte counts
  // mean the source / modification notices must be checked again.
  const files = {
    'bge/model_quantized.onnx': 24010842,
    'bge/tokenizer_config.json': 367,
    'bge/vocab.txt': 109540,
    'perception/encoder-epoch-12-avg-2.int8.onnx': 27698322,
    'perception/decoder-epoch-12-avg-2.onnx': 12408860,
    'perception/joiner-epoch-12-avg-2.int8.onnx': 2858478,
    'perception/tokens.txt': 48697,
    'perception/small_rec.onnx': 21159378,
    'perception/tiny_det.onnx': 1780590,
    'perception/readings.json': 72065,
    'perception/characters.json': 112366,
  };
  for (const [name, size] of Object.entries(files))
    check(statSync(join(dist, 'models', name)).size === size, `模型资源有变化，请核实其来源与授权：${name}`);

  // pdfjs-dist 6.5.438 includes the older Liberation 1.x. Never attach an
  // OFL notice to a directory that still contains those binaries.
  for (const name of [
    'LICENSE_LIBERATION',
    ...['Regular', 'Bold', 'Italic', 'BoldItalic'].map((k) => `LiberationSans-${k}.ttf`),
  ]) {
    const shipped = readFileSync(join(dist, 'reader/pdf/standard_fonts', name));
    check(
      shipped.equals(readFileSync(join(licenses, 'liberation', name))),
      `PDF 资源不是随附的 Liberation 2.1.5：${name}。请重新构建阅读器。`,
    );
  }
  const pinned = {
    '@wllama/wllama': '4.1.0',
    '@wllama/wllama-compat': '4.1.0',
    'onnxruntime-web': '1.23.2',
    mediabunny: '1.66.8',
    katex: '0.19.1',
  };
  for (const [name, v] of Object.entries(pinned))
    check(version(name) === v, `请更新 ${name} 对应的上游声明与源码地址。`);
  for (const name of [
    '@wllama/wllama',
    '@wllama/wllama-compat',
    '@aiden0z/pptx-renderer',
    'katex',
    'pdfjs-dist',
    'echarts',
    'jszip',
    '@zip.js/zip.js',
  ])
    check(vite.includes(`## ${name} - ${version(name)} (`), `Vite 的许可目录与当前安装版本不符：${name}`);
  const notices = asset('models/perception/NOTICE.txt');
  for (const term of ['mediabunny-1.66.8.tgz', 'v1.23.2', 'fce700ecd', '2ba1506c', 'b8f84f0b', '17.0.0'])
    check(notices.includes(term), `请检查感知组件来源声明：${term}`);
  for (const filename of [
    'ort/ort-wasm-simd-threaded.mjs',
    'ort/ort-wasm-simd-threaded.wasm',
    'reader/pdf/worker.js',
  ])
    check(statSync(join(dist, filename)).size > 0, `缺少运行文件：${filename}`);
  const assets = readdirSync(join(dist, 'assets'));
  for (const prefix of ['manrope-', 'noto-sans-sc-', 'KaTeX_'])
    check(
      assets.some((f) => f.startsWith(prefix) && f.endsWith('.woff2')),
      `未找到随包字体：${prefix}`,
    );
  check(assets.filter((f) => /^wllama-.*\.wasm$/.test(f)).length === 2, '未找到两个 Wllama 运行文件。');
  return assets;
}

function fonts(assets) {
  // These are name ID 13 notices from the distributed KaTeX TTF files,
  // not the MIT license of the JavaScript typesetter.
  const names = new Set(assets.map((f) => f.match(/^(KaTeX_[A-Za-z0-9]+)-.*\.ttf$/)?.[1]).filter(Boolean));
  const katex = upstream('KaTeX-OFL-notices.txt');
  check(
    names.size && [...names].every((name) => katex.includes('with Reserved Font Name ' + name + '.')),
    '请核对 KaTeX 的保留字体名称。',
  );
  return [
    `## 界面与数学字体

以下字库随应用提供，字体本身适用 [SIL Open Font License 1.1](https://openfontlicense.org/open-font-license-official-text/)。本应用未编辑字形、重命名字体家族或另行销售字体。

- [Noto Sans SC](https://github.com/google/fonts/tree/main/ofl/notosanssc)，由 [Fontsource](https://www.npmjs.com/package/@fontsource-variable/noto-sans-sc/v/${version('@fontsource-variable/noto-sans-sc')}) 提供。保留字体内嵌的 Adobe 版权、保留名称 Source 及 npm 包声明。
- [Manrope](https://github.com/googlefonts/manrope)，由 [Fontsource](https://www.npmjs.com/package/@fontsource-variable/manrope/v/${version('@fontsource-variable/manrope')}) 提供。
- [KaTeX ${version('katex')}](https://github.com/KaTeX/KaTeX) 的数学字体按 OFL-1.1 提供，适用下列同版 OFL 全文；排版代码的 MIT 许可见前文。以下版权及保留名称来自随包字体的名称表。
- [Liberation Sans 2.1.5](https://github.com/liberationfonts/liberation-fonts/releases/tag/2.1.5) 的 Regular、Bold、Italic、BoldItalic 文件来自 [上游 TTF 发布包](https://github.com/liberationfonts/liberation-fonts/files/7261482/liberation-fonts-ttf-2.1.5.tar.gz)，替换 PDF.js 默认的 1.x 字体及其许可。四款 TTF 保持原样，许可见下方 PDF 字体部分。`,
    original('KaTeX · 字体版权与保留名称', katex),
    original('Noto Sans SC · Google Fonts / OFL.txt', upstream('NotoSansSC-OFL.txt')),
    original('@fontsource-variable/noto-sans-sc · LICENSE', npm('@fontsource-variable/noto-sans-sc/LICENSE')),
    original('@fontsource-variable/manrope · LICENSE', npm('@fontsource-variable/manrope/LICENSE')),
  ];
}

function inference() {
  const llama = 'https://github.com/ggml-org/llama.cpp/tree/08c00f2becc85024ef5cb4d705e402bf9a65b0a0';
  return [
    `## 离线检索与识别

- 中文语义检索：[BAAI / bge-small-zh-v1.5](https://huggingface.co/BAAI/bge-small-zh-v1.5) 的模型卡声明 MIT，并指向 [FlagEmbedding](https://github.com/FlagOpen/FlagEmbedding/blob/master/LICENSE)。随包 ONNX 量化版本来自 [Xenova 的转换仓库](https://huggingface.co/Xenova/bge-small-zh-v1.5/tree/75c43b069aac4d136ba6bc1122f995fedcfd2781)：onnx/model_quantized.onnx、tokenizer_config.json、vocab.txt。转换说明指回 BAAI，未另列许可。下附原项目的 MIT 原文。
- 普通话转写、照片文字识别、读音数据、音频读取与 ONNX Runtime Web：下附随包来源记录、修改说明、许可与 Microsoft 的第三方声明。Mediabunny 的对应源码获取方式见 NOTICE.txt。`,
    original('FlagEmbedding · LICENSE', upstream('flagembedding.LICENSE')),
    fromAssets('models/perception', [
      'NOTICE.txt',
      'LICENSE-2.0.txt',
      'LICENSE-UNICODE.txt',
      'LICENSE-MEDIABUNNY.txt',
      'LICENSE-ORT.txt',
    ]),
    `## 可选模型的本机推理运行库

[Wllama 4.1.0](https://github.com/ngxson/wllama/tree/4.1.0) 与同仓库的 wllama-compat 均由 Xuan Son NGUYEN 以 MIT 许可提供，全文见前文。随包两个 WebAssembly 构建基于 [llama.cpp b13358-08c00f2](${llama})（含 ggml），使用 [Emscripten 4.0.20](https://github.com/emscripten-core/emscripten/blob/4.0.20/LICENSE) 和 [Emdawnwebgpu v20260317.182325](https://github.com/google/dawn/releases/tag/v20260317.182325)。保留下列上游及 [vendor 目录](${llama}/vendor) 相关声明。另行提供的模型权重有各自的许可，不随运行库授权。`,
    ...[
      'LICENSE',
      'jsonhpp.txt',
      'cpp-httplib.txt',
      'wuffs.txt',
      'xxhash.txt',
      'rotate-bits.txt',
      'miniaudio.txt',
      'subprocess.txt',
    ].map((name) => original(`llama.cpp · ${name}`, upstream('llama.cpp/' + name))),
    original('Emscripten · LICENSE', upstream('emscripten-4.0.20.LICENSE')),
    original('Dawn / Tint · LICENSE', upstream('dawn.LICENSE')),
  ];
}

function reader() {
  const pdf = version('pdfjs-dist'),
    ppt = version('@aiden0z/pptx-renderer');
  return [
    `## PDF、PPTX 和图表

- [Mozilla PDF.js ${pdf}](https://github.com/mozilla/pdf.js/tree/v${pdf})（Apache-2.0）及 [pdfjs-dist 发布包](https://www.npmjs.com/package/pdfjs-dist/v/${pdf})：阅读器 Worker、Adobe CMap、ICC、PDFium 字体、JBIG2、OpenJPEG、QCMS 及绑定。保留原包附带的 QuickJS 许可文件，阅读器未分发 QuickJS 执行模块。Liberation Sans 版本替换见上文。
- [@aiden0z/pptx-renderer ${ppt}](https://www.npmjs.com/package/@aiden0z/pptx-renderer/v/${ppt})（Apache-2.0）：保留上游关于 MTX 解码器的 MPL-2.0 和对应源码获取说明，以及 ECMA-376 几何数据的版权和来源清单。
- [Apache ECharts](https://github.com/apache/echarts/tree/${version('echarts')}) 的 Apache-2.0 及 zrender 许可见前文。补充其 NOTICE 和 D3 许可。`,
    fromAssets('reader/pdf', [
      'LICENSE',
      'cmaps/LICENSE',
      'iccs/LICENSE',
      'standard_fonts/LICENSE_FOXIT',
      'standard_fonts/LICENSE_LIBERATION',
      ...readdirSync(join(modules, 'pdfjs-dist/wasm'))
        .filter((name) => name.startsWith('LICENSE_'))
        .sort()
        .map((name) => 'wasm/' + name),
    ]),
    fromAssets('reader/pptx', [
      'LICENSE',
      'THIRD_PARTY_NOTICES.md',
      'licenses/ECMA-text-copyright-notice.txt',
      'licenses/mtx-decompressor-MPL-2.0.txt',
      'scripts/ooxml-geometry/source-manifest.json',
    ]),
    original('Apache ECharts · NOTICE', npm('echarts/NOTICE')),
    original('Apache ECharts · licenses/LICENSE-d3', npm('echarts/licenses/LICENSE-d3')),
    original('tslib · CopyrightNotice.txt', npm('tslib/CopyrightNotice.txt')),
  ];
}

function archive() {
  const pako = npm('pako/lib/zlib/inflate.js').match(/\/\/ \(C\) 1995[\s\S]*?source distribution\./)?.[0];
  const zip = npm('@zip.js/zip.js/lib/core/streams/zlib-wasm/zlib-streams.js').match(
    /^\/\*[\s\S]*?\*\//,
  )?.[0];
  check(pako && zip, 'ZIP 发布包中缺少预期的上游声明。');
  return [
    `## 压缩与文件交换

[JSZip ${version('jszip')}](https://github.com/Stuk/jszip) 在此采用上游提供的 MIT 许可选项。Vite 原文同时保留了上游的另一许可选项。下附其浏览器包中相关组件的声明，以及 [zip.js](https://github.com/gildas-lormeau/zip.js) 的流式压缩组件声明。`,
    ...['pako/LICENSE', 'lie/license.md', 'immediate/LICENSE.txt', 'setimmediate/LICENSE.txt'].map((path) =>
      original(path, npm(path)),
    ),
    original('pako · zlib', pako),
    original('zip.js · zlib-streams.js', zip),
  ];
}

function main() {
  check(process.argv.length <= 3, '用法：node tools/notices.mjs [dist 目录]');
  const input = asset('third-party.md');
  const start = input.indexOf(marker);
  const stop = input.indexOf(end);
  check(
    start === input.lastIndexOf(marker) &&
      stop === input.lastIndexOf(end) &&
      (start === -1 ? stop === -1 : stop > start),
    '第三方声明边界不完整或重复，请重新构建 dist。',
  );
  const vite = start === -1 ? input : input.slice(0, start);
  const assets = verifyRuntime(vite);
  const sections = [
    marker,
    '# 知隙 MindGap · 随包资源与第三方补充声明',
    '以下内容补充构建工具列出的依赖。许可文本和版权声明归各上游所有，链接用于查证来源；应用运行时无需联网读取。',
    publishedPackages(vite),
    // Vite's main license list omits dependencies used solely in workers.
    ...(vite.includes('## jsqr - ')
      ? []
      : [
          '## 二维码识别',
          `[jsQR ${version('jsqr')}](https://www.npmjs.com/package/jsqr/v/${version('jsqr')}) 用于在本机扫描图片与取景画面。`,
          original('jsQR · Apache-2.0', npm('jsqr/LICENSE')),
        ]),
    ...fonts(assets),
    ...inference(),
    ...reader(),
    ...archive(),
    '## ONNX Runtime 上游第三方声明',
    original(
      'ONNX Runtime · ORT-ThirdPartyNotices.txt',
      asset('models/perception/ORT-ThirdPartyNotices.txt'),
    ),
    end,
  ];
  const supplement = sections.join('\n\n');
  const output =
    start === -1 ? input + '\n\n' + supplement + '\n' : vite + supplement + input.slice(stop + end.length);
  if (output !== input) writeFileSync(join(dist, 'third-party.md'), output, 'utf8');
  console.log(
    'third-party.md · ' +
      (output === input ? '无变化' : '已补齐') +
      ' · ' +
      Buffer.byteLength(output) +
      ' 字节',
  );
}
try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
