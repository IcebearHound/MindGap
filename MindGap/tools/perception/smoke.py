"""Exercise real production workers in an isolated local Chrome profile."""
import http.server
import json
import mimetypes
import re
import subprocess
import sys
import tempfile
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PUBLIC = ROOT / 'studio' / 'public'
BUILD = """
import {build} from 'vite'
await build({root:'tools/perception',base:'./',configFile:false,publicDir:false,
 resolve:{conditions:['module','browser','development|production','onnxruntime-web-use-extern-wasm']},
 worker:{format:'es'},build:{target:'chrome110',emptyOutDir:false,outDir:process.argv[1]}})
"""

def compare(transcript):
    # Keep the reference on the Python side, outside of the served app.
    script = (ROOT / 'sample.js').read_text(encoding='utf-8')
    sample = json.loads(script[script.index('{'):script.rindex('}') + 1])
    def normalize(s):
        return re.sub(r'[^\u4e00-\u9fffA-Z0-9]', '', s.upper())
    reference = normalize(''.join(cue['text'] for cue in sample['cues']))
    actual = normalize(transcript)
    row = list(range(len(actual) + 1))
    for expected in reference:
        current = [row[0] + 1]
        for j, char in enumerate(actual):
            current.append(min(row[j+1] + 1, current[-1] + 1, row[j] + (expected != char)))
        row = current
    return {'characters':len(reference), 'edits':row[-1], 'CER':row[-1] / len(reference)}

class Site(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        local = Path(super().translate_path(path))
        relative = local.relative_to(out)
        if relative == Path('lecture.wav'):
            return str(ROOT / 'assets' / 'lecture.wav')
        if relative.parts[:1] == ('ort',) or relative.parts[:2] == ('models', 'perception'):
            return str(PUBLIC / relative)
        return str(local)

    def end_headers(self):
        self.send_header('Content-Security-Policy',
            "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; "
            "connect-src 'self' blob: data:; img-src 'self' data:; media-src 'self' blob:")
        self.send_header('X-Content-Type-Options', 'nosniff')
        super().end_headers()

    def log_message(self, *args):
        pass

for ext in ('.js', '.mjs'):
    mimetypes.add_type('text/javascript', ext)
mimetypes.add_type('application/wasm', '.wasm')
with tempfile.TemporaryDirectory() as directory:
    out = Path(directory)
    subprocess.run(['node', '--input-type=module', '-e', BUILD, directory], cwd=ROOT, check=True)
    with http.server.ThreadingHTTPServer(('127.0.0.1', 0),
            lambda *a: Site(*a, directory=directory)) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        origin = f'http://127.0.0.1:{server.server_port}/'
        browser = pw.chromium.launch(channel='chrome')
        try:
            page = browser.new_page()
            errors = []
            page.on('pageerror', lambda error: errors.append(str(error)))
            def restrict(route):
                if route.request.url.startswith(origin):
                    route.continue_()
                else:
                    errors.append(route.request.url)
                    route.abort()
            page.context.route('**/*', restrict)
            page.goto(origin)
            if '--alignment' in sys.argv:
                result = page.evaluate('window.captureAlignment()')
            else:
                result = page.evaluate('full => window.verify(full)', '--full' in sys.argv)
            if errors:
                raise RuntimeError(errors)
            result['sample'] = compare(result['text'])
            print(json.dumps(result, ensure_ascii=False, indent=2))
        finally:
            browser.close()
            server.shutdown()
