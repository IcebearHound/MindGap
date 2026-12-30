import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readerAssets } from './tools/reader/assets.ts';
import { bridgeFor, latestRelease, serviceOrigin } from './studio/src/network/site.ts';
const version: string = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
const origin: string = process.env.VITE_MINDGAP_API || serviceOrigin;
const bridge = bridgeFor(origin);
if (
  origin &&
  !/^https:\/\/[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(origin) &&
  !/^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(origin)
)
  throw Error('不接受此同步地址。请使用专用 Worker 域名。');
export default defineConfig({
  root: 'studio',
  define: { __MINDGAP_VERSION__: JSON.stringify(version) },
  plugins: [
    react(),
    readerAssets(),
    {
      name: 'offline-client',
      apply: 'build',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'network.txt',
          source: (origin || 'offline') + '\n' + bridge + '\n',
        });
      },
      transformIndexHtml(html, context) {
        // Follow the bundler's actual static imports. The feature modules stay
        // out of modulepreload but remain usable after the first SW install.
        const bundle = context.bundle;
        const core = new Set<string>();
        const reading = new Set<string>();
        function add(files: Set<string>, file: string) {
          if (files.has(file)) return;
          const part = bundle?.[file];
          if (!part) throw Error('缺少离线依赖：' + file);
          files.add(file);
          if (part.type === 'chunk') {
            part.imports.forEach((dependency) => add(files, dependency));
            part.viteMetadata?.importedCss.forEach((style) => add(files, style));
          }
        }
        for (const part of Object.values(bundle ?? {})) {
          // Reading a local text handout and packing or unlocking a study
          // archive must work before any optional reader has been opened.
          // Track the zip entry, not filenames of its shared output chunks.
          const id = part.type === 'chunk' ? part.facadeModuleId || '' : '';
          if (
            /\/(?:Brief|Conversation|Trial|Export|RecoveryScreen|Digest|Map|Preferences|Sketch|Proofreading|Session|Handout|Example|Lookup|Peer|Listen|Bookmarks)\.tsx$/.test(
              id,
            ) ||
            /\/(?:grounding\/reply|reader\/plain)\.ts$/.test(id) ||
            id.endsWith('/@zip.js/zip.js/index.js') ||
            id.endsWith('/qrcode/lib/browser.js') ||
            /^assets\/(?:audio|picture|proof|frame)\.worker-[\w-]+\.js$/.test(part.fileName)
          )
            add(core, part.fileName);
          // Include the optional page readers, math typesetter and their
          // shared imports without preloading models or the sample recording.
          if (
            /\/(?:reader\/(?:pdf|powerpoint|pptx|projection|lens|archive)|scans\/pptx|photo\/pageMatch)\.ts$/.test(
              id,
            ) ||
            id.endsWith('/ui/MathText.tsx') ||
            /^assets\/(?:lens|crop)\.worker-[\w-]+\.js$/.test(part.fileName)
          )
            add(reading, part.fileName);
        }
        for (const file of core) reading.delete(file);
        if (
          !core.size ||
          !reading.size ||
          [...core, ...reading].some((name) => !/^assets\/[\w.-]+\.(?:js|css)$/.test(name))
        )
          throw Error('无法确定离线界面文件。');
        const policy =
          "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; img-src 'self' blob: data:; media-src 'self' blob: data:; font-src 'self' data: blob:; connect-src 'self' blob: data: " +
          [origin, bridge, latestRelease].filter(Boolean).join(' ') +
          "; object-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";
        const charset = '<meta charset="utf-8" />';
        if (!html.includes(charset)) throw Error('缺少 UTF-8 网页入口声明。');
        return html.replace(
          charset,
          charset +
            '<meta http-equiv="Content-Security-Policy" content="' +
            policy +
            '"><meta name="mindgap-shell" content="' +
            [...core].sort().join(' ') +
            '"><meta name="mindgap-reading" content="' +
            [...reading].sort().join(' ') +
            '">',
        );
      },
    },
  ],
  worker: { format: 'es' },
  resolve: { conditions: ['module', 'browser', 'development|production', 'onnxruntime-web-use-extern-wasm'] },
  base: './',
  server: { port: 4176, strictPort: true },
  preview: { port: 4177, strictPort: true },
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    assetsInlineLimit: 2048,
    target: 'chrome110',
    // Keep the static home graph together. Otherwise sharing utilities with
    // optional views turns the first frame into dozens of tiny requests.
    rolldownOptions: {
      output: { codeSplitting: { groups: [{ name: 'home', test: /\/src\/main\.tsx$/ }] } },
    },
    sourcemap: false,
    chunkSizeWarningLimit: 1350,
    license: { fileName: 'third-party.md' },
  },
});
