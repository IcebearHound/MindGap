"""Two fresh Chromium profiles against *only* the loopback Vite and D1 servers.

Start the local API on 8798 with DEV_CORS:true and an isolated, migrated D1,
then run Vite on 4176 with VITE_MINDGAP_API=http://127.0.0.1:8798.
Run: python tests/cloud_scope_smoke.py [--out ../.work/scope-ui]
--baseline is only for reproducing the all-or-nothing failure on 0.9.3.

Use the loaded client modules for fixtures and one explicit idle revision read.
Account, selection, review, transfer and automatic sync go through the UI.
"""
import argparse
import re
import secrets
from contextlib import ExitStack
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


SITE = "http://127.0.0.1:4176/"
API = "http://127.0.0.1:8798"
BIG = "超额课堂 · 长时录音与配套资料"
SHARED = "自由落体 · 实验记录"
SMALL = "速度与位移"
EXTRA = "云端选修 · " + "LongLectureTitle" * 5
LESSONS = [BIG, SHARED, SMALL, EXTRA]

# The repeated blank Blob is deliberately larger than 128 MiB. Bookend bytes
# distinguish it from an empty or zero-filled replacement after a merge.
SEED = """async titles => {
    const {newLesson, newAttachment, uid, parsePackage, blank} = await import('/src/core/model.ts');
    const {update, flush} = await import(performance.getEntriesByType('resource')
        .find(r=>new URL(r.name).pathname==='/src/core/vault.ts').name);
    const w = blank(), files = new Map();
    const block = new Blob([new Uint8Array(1024*1024)]);
    const big = new Blob(['A', ...Array(128).fill(block), 'Z']);
    const source = l => ({lesson:l.id, page:0, time:0, label:l.title, quote:'合成课件', kind:'课件'});
    titles.forEach((title, i) => {
        const date = '2026-04-0' + (i+1);
        const l = newLesson('力学实验', title, [], 'iris', date);
        const body = i ? new Blob(['sample-' + i]) : big;
        const file = newAttachment(body, i ? '实验记录.txt' : '录音原件.bin', 'file');
        if(i===1) l.notes.push({id:uid(),text:'原始记录',type:'note',time:0,star:false,
                               updated:Date.now(),created:date});
        l.files.push(file);
        files.set(file.id, body);
        w.lessons.push(l);
        w.events.push({id:uid(), title:'预习'+i, lesson:l.id, kind:'课程', date, time:'08:00',
                       end:'09:00', course:l.course, location:'实验室', detail:'准备'+i});
        w.journals.push({day:date, title:'小结'+i, text:'记录'+i, model:'合成', items:[source(l)]});
    });
    w.journals.push({day:'2026-04-05',title:'合并小结',text:'两节课共同来源',model:'合成',
                     items:[source(w.lessons[0]), source(w.lessons[2])]});
    w.active = w.lessons[2].id;
    const valid = parsePackage(w);
    update(d => Object.assign(d,valid), files);
    await flush();
}"""

# Branch editing is pure fixture setup. Omit a previously shared note on the
# paused side: resume must not turn that local omission into a cloud deletion.
EDIT = """async ([title, phone]) => {
    const {update,flush} = await import(performance.getEntriesByType('resource')
        .find(r=>new URL(r.name).pathname==='/src/core/vault.ts').name);
    const {uid} = await import('/src/core/model.ts');
    const id = phone ? '手机' : '电脑';
    const day = phone ? '2026-04-07' : '2026-04-06';
    update(w=>{
        const l = w.lessons.find(x=>x.title===title);
        if(!phone) l.notes=[];
        l.notes.push({id:uid(),text:id+'笔记',type:'note',time:0,star:false,
                      updated:Date.now(),created:day});
        l.updated=Date.now();
        w.events.push({id:uid(),title:id+'日程',lesson:l.id,kind:'复习',date:day,
                       time:'08:00',end:'09:00',course:l.course,location:'',detail:''});
        w.journals.push({day,title:id+'日报',text:'回看实验',model:'合成',
                         items:[{lesson:l.id,page:0,time:0,label:title,quote:'合成',kind:'课件'}]});
    });
    await flush();
}"""

# Read committed metadata and actual Blob contents independently of React.
INSPECT = """async full => {
    const request = req => new Promise((ok,fail) => {
        req.onsuccess = () => ok(req.result);
        req.onerror = () => fail(req.error);
    });
    const db = await request(indexedDB.open('MindGap.Studio'));
    try {
        const w = (await request(db.transaction('meta').objectStore('meta').get('active'))).workspace;
        const out = {lessons:{}, events:w.events.map(e=>e.title), journals:w.journals.map(j=>j.title),
                     count:await request(db.transaction('files').objectStore('files').count())};
        for (const l of w.lessons) {
            const list=[];
            for(const f of l.files){
                const b=await request(db.transaction('files').objectStore('files').get(f.id));
                if(!b || b.size!==f.size) throw Error('missing or truncated local file');
                if (b.size<256) list.push(await b.text());
                else {
                    if(b.size!==128*1024*1024+2 || await b.slice(0,1).text()!=='A'
                       || await b.slice(-1).text()!=='Z') throw Error('fixture size or markers changed');
                    if(full){
                        let n=0;
                        for await(const piece of b.slice(1,-1).stream()){
                            if(piece.some(b=>b!==0)) throw Error('changed original');
                            n+=piece.length;
                        }
                        if(n!==128*1024*1024) throw Error('incomplete original');
                    }
                    list.push('original');
                }
            }
            out.lessons[l.title]={files:list, notes:l.notes.map(n=>n.text)};
        }
        return out;
    } finally { db.close() }
}"""


class Device:
    def __init__(self, browser, out, phone=False):
        self.phone, self.out = phone, out
        self.errors = []
        self.uploads = 0
        self.commits = 0
        self.allow_put = False
        ctx = browser.new_context(
            locale="zh-CN", service_workers="block", is_mobile=phone, has_touch=phone,
            viewport={"width": 360, "height": 800} if phone else {"width": 1366, "height": 900},
        )
        ctx.route("**/*", self.guard)
        ctx.route_web_socket("**/*", lambda ws: ws.connect_to_server() if ws.url.startswith("ws://127.0.0.1:4176/") else ws.close())
        self.p = ctx.new_page()
        self.p.on("pageerror", lambda _: self.errors.append("page error"))
        self.p.on("response", self.track)
        self.p.set_default_timeout(20000)
        self.p.goto(SITE, wait_until="domcontentloaded", timeout=90000)
        print("Loaded local Vite on", "phone" if phone else "desktop", flush=True)
        self.l = self.p.locator
        self.l(".cover-title").wait_for(timeout=90000)
        assert self.p.evaluate("async () => (await import('/src/network/api.ts')).endpoint") == API
        self.cloud = self.l(".cloud-card:not(.direct-card)")
        self.dlg = self.l("dialog[open]").last
        self.preview = self.l(".sync-preview")

    def guard(self, route):
        req = route.request
        if req.url.startswith(SITE):
            return route.continue_()
        if not req.url.startswith(API + "/v1/"):
            self.errors.append("non-loopback request")
            return route.abort()
        if req.method == "PUT":
            self.uploads += 1
            # Even on a regression, never forward an oversized fixture chunk.
            if not self.allow_put or len(req.post_data_buffer or b"") > 128 * 1024:
                self.errors.append("unexpected upload")
                return route.abort()
        return route.continue_()

    def track(self, response):
        if response.url.startswith(API + "/v1/"):
            if response.status >= 400:
                self.errors.append("local API status " + str(response.status))
            if response.url == API + "/v1/commit" and response.request.method == "POST":
                self.commits += 1

    def check_layout(self, name):
        self.p.wait_for_timeout(250)
        assert not self.errors, self.errors
        assert not self.l("input[type=password],.login-confirm,.verify-pin,.code-data").count()
        assert self.p.evaluate("document.body.scrollWidth <= innerWidth+1")
        assert not self.dlg.evaluate("""d=>[...d.querySelectorAll('.sheet-content,.sync-preview,table,button,label')]
            .some(x=>x.clientWidth && x.scrollWidth>x.clientWidth+3)"""), name
        if self.out:
            self.p.screenshot(path=self.out / (name + ".png"), animations="disabled")

    def click(self, label, area=None):
        (area or self.p).get_by_role("button", name=label, exact=True).first.click()

    def close(self):
        self.click("关闭", self.dlg)

    def transfer(self):
        if self.phone:
            self.click("更多功能")
            self.dlg.get_by_role("button", name=re.compile("资料接力")).first.click()
        else:
            self.click("资料接力")
        self.cloud.wait_for()

    def refresh(self):
        self.p.reload(wait_until="domcontentloaded", timeout=90000)
        self.l(".cover-title").wait_for(timeout=60000)
        self.transfer()

    def credential(self, card):
        # Never include the value, an input traceback, or a QR screenshot in diagnostics.
        try:
            self.dlg.locator("input[type=password]").fill(card)
        except Exception:
            raise RuntimeError("credential input unavailable") from None

    def account(self, card=None):
        label = "登录" if card else "创建账号"
        self.click(label, self.cloud)
        if card:
            self.credential(card)
        else:
            self.dlg.locator("input[data-focus]").fill("scope_" + secrets.token_hex(7))
            self.click("生成账号密钥", self.dlg)
            card = self.dlg.locator("textarea[readonly]").input_value()
            self.dlg.locator(".login-confirm input").check()
        self.dlg.locator("label.toggle").click()
        self.click(label, self.dlg.locator("footer"))
        self.cloud.get_by_role("button", name="管理账号").wait_for(timeout=45000)
        return card

    def remove_account(self, card):
        self.refresh()
        self.click("管理账号", self.cloud)
        self.dlg.get_by_role("button", name=re.compile("注销云端账号")).click()
        self.credential(card)
        self.click("永久注销", self.dlg.locator("footer"))
        expect(self.cloud).to_contain_text("未登录", timeout=30000)

    def review(self):
        self.click("立即同步", self.cloud)
        self.preview.wait_for(timeout=60000)

    def peer_window(self, stack):
        tab = self.p.context.new_page()
        stack.callback(tab.close)
        tab.goto(SITE, wait_until="domcontentloaded", timeout=60000)
        tab.locator(".cover-title").wait_for(timeout=60000)
        tab.get_by_role("button", name="资料接力", exact=True).first.click()
        tab.get_by_role("button", name="立即同步", exact=True).first.click()
        tab.locator(".sync-preview").wait_for(timeout=30000)
        return tab

    def stale_check(self, tab, message):
        uploads = self.uploads
        posts = []
        tab.on("request", lambda r: posts.append(1) if r.url == API + "/v1/commit" else None)
        tab.get_by_role("button", name="确认同步", exact=True).click()
        expect(tab.locator("dialog[open]").last).to_contain_text(message, timeout=20000)
        assert self.uploads == uploads and not posts

    def select(self, before, after, case):
        self.click("选择课堂", self.preview)
        for label in LESSONS:
            item = self.dlg.get_by_role("checkbox", name="同步 " + label, exact=True)
            if label not in before:
                expect(item).to_have_count(0)
                continue
            expect(item).to_be_checked(checked=before[label])
            if before[label] != after[label]:
                item.set_checked(after[label])
                expect(item).to_be_checked(checked=after[label])
        self.check_layout(case)
        self.click("保存选择", self.dlg)
        expect(self.dlg.get_by_role("button", name="确认同步", exact=True)).to_be_visible()

    def confirm(self):
        self.allow_put = True
        self.click("确认同步", self.preview)
        # Do not click through a destructive confirmation or a conflict.
        self.preview.wait_for(state="hidden", timeout=30000)
        expect(self.cloud.locator(".good")).to_contain_text(re.compile("同步完成|已一致"))
        assert not self.errors, self.errors

    def sync(self):
        self.review()
        self.confirm()

    def automatic(self, enable):
        self.click("管理账号", self.cloud)
        control = self.dlg.get_by_role("switch")
        if enable:
            expect(control).to_be_enabled()
            self.dlg.locator("label.toggle").click()
            expect(control).to_be_checked()
        else:
            expect(control).not_to_be_checked()
            expect(control).to_be_disabled()
        self.close()

    def note(self, value):
        self.click("今日" if self.phone else "今日学习")
        expect(self.l(".cover-title")).to_contain_text(SMALL)
        self.l(".cover-title").click()
        self.l(".lesson-head").wait_for()
        self.click("记一笔")
        self.dlg.locator("textarea").first.fill(value)
        self.click("保存笔记", self.dlg)
        expect(self.l(".page-notes")).to_contain_text(value)
        self.click("返回")
        self.transfer()

    def verify(self, indices, branches=(), full=False):
        detail = self.p.evaluate(INSPECT, full)
        assert set(detail["lessons"]) == {LESSONS[i] for i in indices}
        assert detail["count"] == len(indices), "unexpected file retained or lost"
        events = ["预习" + str(i) for i in indices] + [x + "日程" for x in branches]
        assert sorted(detail["events"]) == sorted(events)
        journals = ["小结" + str(i) for i in indices] + [x + "日报" for x in branches]
        if 0 in indices:
            journals.append("合并小结")
        assert sorted(detail["journals"]) == sorted(journals)
        for i in indices:
            expected = "sample-" + str(i) if i else "original"
            assert detail["lessons"][LESSONS[i]]["files"] == [expected]
        return detail["lessons"]


def baseline(a, b, card):
    a.review()
    expect(a.preview).to_contain_text("尚无云端资料")
    a.check_layout("baseline-review")
    a.click("确认同步", a.preview)
    expect(a.dlg).to_contain_text(re.compile("总量超过.*云端容量"), timeout=30000)
    assert not a.uploads and not a.commits and not a.errors
    a.check_layout("baseline-blocked")
    a.refresh()
    a.verify(range(4), full=True)
    b.account(card)
    b.review()
    expect(b.preview).to_contain_text("尚无云端资料")
    assert not b.errors
    print("PASS baseline: 128 MiB + 2 B blocks all uploads, four lessons intact, cloud empty", flush=True)


def scope(a, b, card):
    all_on = dict.fromkeys(LESSONS, True)
    desktop = {**all_on, BIG: False}
    phone = dict.fromkeys(LESSONS[1:], True)
    a.review()
    expect(a.preview).to_contain_text("超出云端容量")
    expect(a.preview).to_contain_text("128.0 MiB")
    expect(a.preview).to_contain_text("26 B")
    expect(a.preview).not_to_contain_text("完整资料将加密后上传")
    expect(a.preview.get_by_role("button", name="确认同步", exact=True)).to_be_disabled()
    a.check_layout("over-limit")
    a.select(all_on, desktop, "desktop-large")
    assert a.uploads == a.commits == 0
    a.confirm()
    assert a.commits == 1
    lookups=[]
    def check_blocks(request):
        if request.method == "GET" and request.url.startswith(API + "/v1/blocks/"):
            lookups.append(1)
    a.p.on("request", check_blocks)
    assert await_unchanged(a.p), "idle scope should only compare the current cloud revision"
    a.p.remove_listener("request", check_blocks)
    assert not lookups and a.commits == 1
    a.refresh()
    a.verify(range(4), full=True)
    print("PASS original intact after publishing selected lessons only", flush=True)

    # Pause a cloud-only lesson on a pristine device, then explicitly fetch it.
    # Neither operation should replace its original cloud copy.
    b.account(card)
    held = {**phone, EXTRA: False}
    b.review()
    b.select(phone, held, "phone-first")
    b.confirm()
    b.refresh()
    b.verify([1, 2])
    b.review()
    b.select(held, phone, "phone-resume")
    b.confirm()
    b.verify([1, 2, 3])
    assert b.uploads == b.commits == 0
    print("PASS cloud-only pause and restore, calendars and sourced digests filtered", flush=True)

    # A pause on desktop must not become a pause on the phone.
    paused = {**desktop, SHARED: False}
    with ExitStack() as stack:
        old = a.peer_window(stack)
        a.review()
        a.select(desktop, paused, "desktop-existing")
        a.stale_check(old, "另一个窗口已更改同步范围")
    a.confirm()
    with ExitStack() as stack:
        old = a.peer_window(stack)
        a.p.evaluate(EDIT, [SHARED, False])
        a.stale_check(old, "另一个窗口已保存新的学习资料")
    print("PASS two stale previews stopped before any upload or commit", flush=True)
    b.p.evaluate(EDIT, [SHARED, True])
    b.note("手机：同步中的课堂")
    b.sync()
    a.sync()
    left = a.verify(range(4), ["电脑"])
    assert left[SHARED]["notes"] == ["电脑笔记"]
    assert left[SMALL]["notes"] == ["手机：同步中的课堂"]
    a.automatic(True)
    with a.p.expect_response(
        lambda r: r.url == API + "/v1/commit" and r.request.method == "POST", timeout=65000
    ) as post:
        a.note("电脑：空闲时自动同步")
    assert post.value.ok
    expect(a.cloud.locator(".good")).to_contain_text("同步完成", timeout=25000)
    b.sync()
    right = b.verify([1, 2, 3], ["手机"])
    assert sorted(right[SHARED]["notes"]) == sorted(["原始记录", "手机笔记"])
    assert "电脑：空闲时自动同步" in right[SMALL]["notes"]
    print("PASS manual and automatic sync left paused copies independent", flush=True)

    a.review()
    a.select(paused, desktop, "desktop-resume")
    a.check_layout("resume-preview")
    a.close()
    a.refresh()
    a.automatic(False)
    a.sync()
    b.sync()
    for side, ids in [(a, range(4)), (b, [1, 2, 3])]:
        side.refresh()
        state = side.verify(ids, ["手机", "电脑"], full=True)
        assert sorted(state[SHARED]["notes"]) == sorted(["原始记录", "手机笔记", "电脑笔记"])
        assert sorted(state[SMALL]["notes"]) == sorted(["手机：同步中的课堂", "电脑：空闲时自动同步"])
        assert not side.errors, side.errors
    print("PASS first-merge resume retained one-sided omissions and both additions", flush=True)


def await_unchanged(page):
    return page.evaluate("""async () => {
        const {peek}=await import(performance.getEntriesByType('resource')
            .find(r=>new URL(r.name).pathname==='/src/network/sync.ts').name);
        const check=await peek(()=>{},new AbortController().signal,true);
        return !check.remote.doc && check.remote.head.revision===1;
    }""")


def main():
    args = argparse.ArgumentParser()
    args.add_argument("--out", type=Path)
    args.add_argument("--baseline", action="store_true")
    options = args.parse_args()
    if options.out:
        options.out.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw, ExitStack() as stack:
        def device(phone=False):
            browser = pw.chromium.launch(channel="chromium", headless=True, args=[
                "--disable-background-networking", "--no-proxy-server",
                "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
            ])
            stack.callback(browser.close)
            return Device(browser, options.out, phone)

        a, b = device(), device(True)
        a.p.evaluate(SEED, LESSONS)
        print("Synthetic files saved", flush=True)
        a.refresh()
        a.verify(range(4))
        b.transfer()
        card = a.account()
        print("Synthetic account registered", flush=True)
        try:
            if options.baseline:
                baseline(a, b, card)
            else:
                scope(a, b, card)
        finally:
            a.remove_account(card)


if __name__ == "__main__":
    main()
