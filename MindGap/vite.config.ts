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
      transformIndexHtml(html) {
        const policy =
          "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; worker-src 'self' blob:; img-src 'self' blob: data:; media-src 'self' blob: data:; font-src 'self' data: blob:; connect-src 'self' blob: data: " +
          [origin, bridge, latestRelease].filter(Boolean).join(' ') +
          "; object-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'";
        return html.replace(
          '<head>',
          '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">',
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
    sourcemap: false,
    chunkSizeWarningLimit: 1350,
    license: { fileName: 'third-party.md' },
  },
});
