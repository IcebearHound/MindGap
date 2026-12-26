import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

// PDF.js computes CMap/font paths at runtime. Keep these files' original names
// and serve the same allowlist in dev, WebView2 and WebViewAssetLoader.
export function readerAssets(): Plugin {
  const resolve = createRequire(import.meta.url).resolve;
  const pdf = dirname(resolve('pdfjs-dist/package.json'));
  const ppt = dirname(dirname(resolve('@aiden0z/pptx-renderer')));
  // Ship unmodified OFL 2.1.5 builds in place of the 1.x Liberation files in PDF.js.
  const liberation = fileURLToPath(new URL('../licenses/liberation/',import.meta.url));
  const assets = new Map<string, string>();
  assets.set('reader/pdf/worker.js', join(pdf, 'legacy/build/pdf.worker.min.mjs'));
  assets.set('reader/pdf/LICENSE', join(pdf, 'LICENSE'));
  for (const dir of ['cmaps', 'iccs', 'standard_fonts', 'wasm']) {
    for (const file of readdirSync(join(pdf, dir))) {
      // No sandbox runtime: this viewer never runs PDF JavaScript.
      const replacement = dir === 'standard_fonts' && (file === 'LICENSE_LIBERATION' || file.startsWith('LiberationSans-'));
      if (!file.startsWith('quickjs-')) assets.set(`reader/pdf/${dir}/${file}`, replacement ? join(liberation,file) : join(pdf, dir, file));
    }
  }
  for (const file of [
    'LICENSE',
    'THIRD_PARTY_NOTICES.md',
    'scripts/ooxml-geometry/source-manifest.json',
    ...readdirSync(join(ppt, 'licenses')).map((f) => 'licenses/' + f),
  ]) {
    assets.set('reader/pptx/' + file, join(ppt, file));
  }
  return {
    name: 'mindgap:local-reader',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0].slice(1);
        const file = path && assets.get(path);
        if (!file) return next();
        res.setHeader(
          'Content-Type',
          file.endsWith('.js') || file.endsWith('.mjs')
            ? 'text/javascript'
            : file.endsWith('.wasm')
              ? 'application/wasm'
              : 'application/octet-stream',
        );
        res.end(readFileSync(file));
      });
    },
    generateBundle() {
      for (const [fileName, file] of assets) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(file) });
      }
    },
  };
}
