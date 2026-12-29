"""Isolated Android storage faults against the packaged application in Chrome / Edge.

The phone store is a test double outside the page. The IndexedDB, IDB file
storage, UI, recovery coordinator and password-protected .mgpack are real.
No external sites or personal profiles are opened.
"""
import argparse
import base64
import hashlib
from pathlib import Path
import re
from secrets import token_urlsafe
from tempfile import TemporaryDirectory
import time
import zipfile

from playwright.sync_api import expect, sync_playwright

from client_smoke import App
import pwa_upgrade as web

ROOT = Path(__file__).resolve().parents[1]
COURSE = ROOT / 'tests/scope/inputs/图书角借阅统计.md'
NOTE = '月末借阅人数要按读者号去重。'
BRIDGE = r"""
if(sessionStorage.getItem('no-database')) {
  const open = IDBFactory.prototype.open;
  IDBFactory.prototype.open = function(name, ...rest) {
    if(name==='MindGap.Studio') throw new DOMException('Test database unavailable','UnknownError');
    return open.call(this, name, ...rest);
  }
}
window.MindGapNative = {
  recoveryVersion: () => 1,
  async postMessage(body) {
    const {id, op, data} = JSON.parse(body);
    const result = /^(copy|export)\./.test(op) ? await phoneStore(op, data) : {};
    if (op === 'copy.read' && window.delayRead) await new Promise(r=>setTimeout(r, 1200));
    if (op === 'copy.publish' && !result.error) window.saved = result.revision;
    if (op === 'copy.disable') window.cleared = true;
    const detail = { id, ok: !result.error, data:result, error:result.error };
    window.dispatchEvent(new CustomEvent('mindgap-native', {detail}));
  }
};
"""
# Scoped to a fresh context on the ephemeral loopback server. Only the
# dedicated synthetic test library may be removed or moved to a past revision.
DB = r"""async action => {
  const req = request => new Promise((resolve, reject) => {
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  const db = await req(indexedDB.open('MindGap.Studio'));
  const tx = db.transaction(['meta','files'], action==='read'?'readonly':'readwrite');
  const done = new Promise((resolve,reject)=>{tx.oncomplete=()=>resolve();tx.onabort=()=>reject(tx.error);});
  const meta = tx.objectStore('meta'), files = tx.objectStore('files');
  const row = await req(meta.get('active'));
  const keys = await req(files.getAllKeys());
  const blobs = await Promise.all(keys.map(k=>req(files.get(k))));
  if(action==='lose'||action==='rewind'||action==='damage'){
    if(location.hostname!=='127.0.0.1'||!row?.workspace.lessons.some(l =>
      l.notes.some(n=>n.text==='月末借阅人数要按读者号去重。'))) throw Error('Unexpected profile');
    if(action==='damage'){
      if(keys.length!==2) throw Error('Fixture requires two files');
      files.delete(keys[0]);
      files.put(new Blob([new Uint8Array(blobs[1].size)]),keys[1]);
    }
    else if(action==='lose'){meta.clear(); files.clear();}
    else meta.put({...row,revision:row.revision-1},'active');
  }
  await done;
  db.close();
  const digests=await Promise.all(blobs.map(async b=> Array.from(
      new Uint8Array(await crypto.subtle.digest('SHA-256',await b.arrayBuffer()))
    ).map(n=>n.toString(16).padStart(2,'0')).join('')));
  // Playwright maps explicit undefined to Python None. JSON drops optional
  // undefined fields (such as board and ocr on a text note), retaining null.
  return {row: row ? JSON.parse(JSON.stringify(row)) : null, digests:digests.sort()};
}"""


# A synchronous throw while enqueueing a later request does not by itself
# abort earlier writes in the same IndexedDB transaction.
FAIL_PUT = r"""([target, nth]) => {
  const proto = IDBObjectStore.prototype, put = proto.put;
  if (location.hostname !== '127.0.0.1') throw Error('Unexpected test host');
  window.rejectedWrite = false;
  proto.put = function(...args) {
    if (this.name === target && --nth === 0) {
      proto.put = put;
      window.rejectedWrite = true;
      throw new DOMException('模拟写入中断', 'DataCloneError');
    }
    return put.apply(this,args);
  };
}"""


class Phone:
    def __init__(self):
        self.disabled = self.known = self.broken = False
        self.copy, self.blobs, self.staging = None, {}, {}
        self.writes = self.reads = 0
        self.fail = ''
        self.errors = []
        self.download = b''

    def dispatch(self, operation, data):
        if operation == self.fail:
            return {'error': '模拟存储失败'}
        try:
            return self.storage(operation, data)
        except Exception as e:
            self.errors.append((operation, type(e).__name__, str(e)))
            return {'error': '意外的桥接消息'}

    def storage(self, op, d):
        if op == 'copy.status':
            self.known |= d['present']
            return {'known': self.known, 'disabled': self.disabled, 'damaged': self.broken,
                    **({'copy': self.copy} if self.copy and not self.broken else {})}
        if op == 'copy.disable':
            self.copy, self.blobs, self.staging, self.disabled = None, {}, {}, True
        elif op == 'copy.enable':
            assert self.disabled
            self.disabled = False
        elif op == 'copy.begin':
            assert not self.disabled and d['base'] == (self.copy or {}).get('id', '')
            self.header, self.staging, self.known = d, {}, True
        elif op == 'copy.keep':
            need = []
            for item in d['items']:
                slot = item['slot']
                if slot not in self.blobs:
                    need.append(slot)
                else:
                    assert item['size'] == len(self.blobs[slot])
                    self.staging[slot] = self.blobs[slot]
            return {'missing': need}
        elif op == 'copy.write':
            slot = d['slot']
            before = self.staging.get(slot, b'')
            assert len(before) == d['offset']
            self.staging[slot] = before + base64.b64decode(d['bytes'], validate=True)
            if slot != d['id']:
                self.writes += 1
        elif op == 'copy.publish':
            h = self.header
            assert h['id'] == d['id'] and len(self.staging) == h['count'] + 1
            self.blobs, self.staging = self.staging, {}
            self.copy = {**h, 'at': int(time.time() * 1000), 'index': len(self.blobs[d['id']]),
                         'bytes': sum(len(blob) for blob in self.blobs.values())}
            return self.copy
        elif op == 'copy.read':
            blob = self.blobs[d['slot']]
            assert d['id'] == self.copy['id'] and len(blob) == d['size']
            self.reads += 1
            return {'bytes': base64.b64encode(blob[d['offset']:d['offset'] + 192 * 1024]).decode()}
        elif op == 'copy.cancel':
            self.staging = {}
        elif op == 'export.begin':
            assert d['name'].endswith('.mgpack') and not d['share']
            self.download = b''
            self.size = d['size']
            return {'token': 'local-test'}
        elif op == 'export.chunk':
            assert d['token'] == 'local-test'
            self.download += base64.b64decode(d['base64'], validate=True)
        elif op == 'export.end':
            assert len(self.download) == self.size and d['token'] == 'local-test'
        elif op == 'export.cancel':
            self.download = b''
        else:
            raise AssertionError(op)
        return {}


def transfer(a):
    a.tap('更多功能')
    a.top.get_by_role('button', name=re.compile('资料接力')).click()
    a.b('备份全部').wait_for()


def seed(a, folder, password):
    a.enter(COURSE)
    a.tab('笔记')
    a.tap('记一笔')
    a.top.locator('textarea').first.fill(NOTE)
    a.tap('保存笔记', a.top)
    a.tap('资料')
    large = folder / '月末数据.txt'
    large.write_bytes(b'MindGap_Test_Only_2026\n' * 30000)
    with a.page.expect_file_chooser() as selected:
        a.top.get_by_role('button', name=re.compile('添加参考文件')).click()
    selected.value.set_files(large)
    expect(a.top).to_contain_text('2 个附件')
    a.close()
    a.tap('返回')
    transfer(a)
    a.tap('备份全部')
    for name in ('key', 'again'):
        a.top.locator(f'input[name={name}]').fill(password)
    with a.page.expect_download(timeout=60000) as event:
        a.tap('导出学习包', a.top)
    path = folder / '课堂与附件.mgpack'
    event.value.save_as(path)
    with zipfile.ZipFile(path) as archive:
        assert archive.getinfo('notebook.json').flag_bits & 1
    before = a.page.evaluate(DB, 'read')
    assert before['digests'] == sorted(hashlib.sha256(p.read_bytes()).hexdigest() for p in [COURSE, large])
    return path, before


def validate(a, baseline):
    restored = a.page.evaluate(DB, 'read')
    assert restored['digests'] == baseline['digests']
    for l, r in zip(restored['row']['workspace']['lessons'], baseline['row']['workspace']['lessons'], strict=True):
        if l!=r:
            print('Lesson delta', [(k, str(l.get(k))[:70], str(r.get(k))[:70]) for k in set(l)|set(r)
                                   if l.get(k, 'absent') != r.get(k, 'absent')], flush=True)
        assert l == r
    return restored


def exercise(a, folder, width, audit=None):
    password = token_urlsafe(18)
    pack, before = seed(a, folder, password)
    p = a.page
    store = Phone()
    p.expose_function('phoneStore', store.dispatch)
    p.add_init_script(BRIDGE)
    p.reload()
    p.wait_for_function('() => !!window.saved')
    a.l('.cover-title').wait_for()
    after = validate(a, before)
    assert store.writes >= 5 and store.copy['count'] == 2
    transfer(a)
    a.l('.local-copy button').first.click()
    for label in ('核验副本', '关闭并清除副本'):
        expect(a.b(label)).to_be_in_viewport(ratio=1)
    a.shot(f'local-copy-{width}')
    if audit:
        audit(a, f'copy-{width}')
    a.tap('核验副本')
    expect(a.l('.local-copy')).to_contain_text('已核验 4 节课堂、2 个附件')
    p.evaluate(DB, 'damage')
    damaged = p.evaluate(DB, 'read')
    assert len(damaged['digests']) == 1 and damaged['digests'][0] not in before['digests']
    a.tap('核验副本')
    expect(a.top).to_contain_text('从副本修复 2 个附件')
    expect(a.top).to_contain_text('图书角借阅统计.md')
    expect(a.top).to_contain_text('月末数据.txt')
    a.shot(f'local-repair-{width}')
    if audit:
        audit(a, f'repair-{width}')
    a.close()
    assert p.evaluate(DB, 'read') == damaged
    a.tap('核验副本')
    p.evaluate(FAIL_PUT, ['files', 2])
    a.tap('修复附件', a.top)
    p.wait_for_function('() => window.rejectedWrite')
    assert p.evaluate(DB, 'read') == damaged, 'Failed repair committed part of the batch'
    expect(a.top.get_by_role('alert')).to_contain_text('原文件未更改')
    a.tap('修复附件', a.top)
    expect(a.l('dialog[open]')).to_have_count(0)
    assert validate(a, before)['row'] == after['row']
    print('PASS', width, 'missing and same-size corrupt attachments, cancel, repair without rewriting metadata',flush=True)

    def lose():
        p.evaluate(DB, 'lose')
        p.reload()
        a.l('.recovery-screen').wait_for()
        expect(a.l('.cover-title')).to_have_count(0)
        assert p.evaluate(DB, 'read') == {'row': None, 'digests': []}

    p.evaluate(DB, 'rewind')
    p.reload()
    expect(a.l('.recovery-card')).to_contain_text('请选择要保留的资料')
    a.tap('恢复本机副本')
    a.tap('返回选择')
    a.tap('恢复本机副本')
    a.tap('确认恢复副本')
    a.l('.cover-title').wait_for()
    validate(a, after)
    n = store.writes
    lose()
    a.shot(f'local-recovery-{width}')
    if audit:
        audit(a, f'recovery-{width}')
    assert store.writes == n
    a.tap('从空资料库开始')
    a.tap('返回选择')
    p.evaluate('window.delayRead = true')
    a.tap('恢复本机副本')
    a.tap('取消')
    a.b('恢复本机副本').wait_for()
    assert not p.evaluate(DB, 'read')['row']
    p.evaluate('window.delayRead = false')
    store.fail = 'copy.read'
    a.tap('恢复本机副本')
    expect(a.l('.recovery-error')).to_contain_text('未替换')
    assert not p.evaluate(DB, 'read')['row']
    store.fail = ''
    p.evaluate(FAIL_PUT, ['meta', 1])
    a.tap('恢复本机副本')
    p.wait_for_function('() => window.rejectedWrite')
    expect(a.l('.recovery-error')).to_contain_text('未替换')
    assert p.evaluate(DB, 'read') == {'row': None,'digests': []}
    a.tap('恢复本机副本')
    a.l('.cover-title').wait_for()
    assert validate(a, after)['row']['receipt'] == after['row']['receipt']
    assert not store.errors and store.writes == n
    print('PASS', width, 'backfill, rollback choice, local recovery, abort, read error and exact attachment hashes',
          flush=True)

    # A failed open cannot accept writes, but the phone can still export
    # a verified, encrypted .mgpack without the unavailable IDB connection.
    p.evaluate("sessionStorage.setItem('no-database', '1')")
    p.reload()
    expect(a.l('.recovery-card')).to_contain_text('暂时无法打开资料库')
    expect(a.b('恢复本机副本')).to_have_count(0)
    expect(a.b('选择完整学习包')).to_have_count(0)
    expect(a.b('从空资料库开始')).to_have_count(0)
    a.shot(f'local-readonly-{width}')
    a.tap('另存加密学习包')
    expect(a.l('.recovery-card')).to_contain_text('忘记后无法找回')
    key = token_urlsafe(18)
    a.l('input[name=key]').fill(key)
    a.l('input[name=again]').fill(token_urlsafe(18))
    a.tap('保存加密学习包')
    expect(a.l('.recovery-error')).to_contain_text('不一致')
    assert not store.download
    a.l('input[name=again]').fill(key)
    a.tap('保存加密学习包')
    expect(a.l('.recovery-card')).to_contain_text('本机资料未更改')
    saved = folder / '应急导出.mgpack'
    saved.write_bytes(store.download)
    with zipfile.ZipFile(saved) as z:
        assert len(z.infolist()) == 3 and all(f.flag_bits & 1 for f in z.infolist())
        assert NOTE.encode('utf8') not in store.download
    p.evaluate("sessionStorage.removeItem('no-database')")
    a.tap('返回选择')
    a.tap('重新打开')
    a.l('.cover-title').wait_for()
    assert validate(a, after)['row'] == after['row']
    print('PASS', width, 'database unavailable, export-only mode, encrypted emergency copy and reopen', flush=True)

    # Losing the library must not overwrite a copy before a successful
    # password and explicit confirmation of an alternative backup.
    lose()
    a.pick('选择完整学习包', pack if width == 390 else saved)
    field = a.l('.recovery-card input[name="key"]')
    field.fill('intentionally incorrect')
    a.tap('查看内容')
    expect(a.l('.recovery-error')).to_contain_text('口令')
    assert not p.evaluate(DB, 'read')['row']
    field.fill(password if width == 390 else key)
    a.tap('查看内容')
    expect(a.l('.recovery-card')).to_contain_text('2 个附件')
    a.shot(f'local-package-{width}')
    assert store.writes == n
    a.tap('恢复完整备份')
    a.l('.cover-title').wait_for()
    p.wait_for_function('() => !!window.saved')
    validate(a, before)
    assert store.writes == 2 * n
    print('PASS', width, 'wrong password, encrypted package preview, restore with new slots', flush=True)

    # A failure in the secondary copy never turns a primary save into
    # a failure or falsely advertises an up-to-date copy.
    previous = store.copy
    store.fail = 'copy.write'
    a.tap('继续学习')
    a.tap('下一页')
    a.tap('返回')
    a.b('检查副本').wait_for()
    assert store.copy == previous and p.evaluate(DB, 'read')['row']['revision'] > previous['revision']
    a.tap('检查副本')
    expect(a.b('重新检查')).to_be_in_viewport(ratio=1)
    store.fail = ''
    a.tap('重新检查')
    expect(a.l('.local-copy')).to_contain_text('MiB' if store.copy['bytes'] >= 1048576 else 'KiB')
    p.wait_for_function('(old)=>window.saved > old', arg=previous['revision'])
    assert store.writes == 2*n
    a.tap('关闭并清除副本')
    a.close()
    assert store.copy
    a.tap('关闭并清除副本')
    a.tap('关闭并清除', a.top)
    expect(a.l('.local-copy')).to_contain_text('已关闭')
    assert not store.copy and not store.blobs and store.disabled
    p.reload()
    a.l('.cover-title').wait_for()
    transfer(a)
    expect(a.l('.local-copy')).to_contain_text('已关闭')
    a.l('.local-copy button').first.click()
    a.tap('开启本机副本')
    p.wait_for_function('() => !!window.saved')
    assert store.copy and store.writes == 3*n
    store.broken = True
    p.reload()
    a.b('检查副本').wait_for()
    assert p.evaluate(DB, 'read')['row']
    lose()
    expect(a.l('.recovery-card')).to_contain_text('本机副本不完整')
    expect(a.b('恢复本机副本')).to_have_count(0)
    a.shot(f'local-damage-{width}')
    assert not store.errors and not a.failures, (store.errors, a.failures)
    print('PASS', width, 'secondary failure, retry, unchanged-blob reuse, opt-out, re-enable, damaged-copy guard',
          flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--build', type=Path, default=ROOT / 'dist')
    parser.add_argument('--channel', default='chrome')
    parser.add_argument('--output', type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    build = web.Build(args.build, 'local')
    print('Testing', build.release, flush=True)
    web.SCOPE = '/'
    with web.local_site(build) as site, sync_playwright() as pw:
        browser = pw.chromium.launch(channel=args.channel, headless=True)
        for w, h in [(390, 844), (320, 640)]:
            with TemporaryDirectory() as folder:
                app = App(browser, site.server_port, args.output, w, h)
                try:
                    exercise(app, Path(folder), w)
                except Exception:
                    print(app.l('body').inner_text()[-540:], app.failures, flush=True)
                    if args.output:
                        app.page.screenshot(path=args.output/f'recovery-error-{w}.png', animations='disabled')
                    raise
                finally:
                    app.exit()
        browser.close()


if __name__ == '__main__':
    main()
