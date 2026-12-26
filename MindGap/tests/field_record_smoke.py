"""Exercise the offline observation kit with disposable synthetic input and a virtual clock.

py -B -X utf8 tests/field_record_smoke.py ../.work/field/试用记录.html --output ../.work/field/check
No results produced here can be used as participant observations.
"""
import argparse
import json
from pathlib import Path
import re
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright


def exercise(browser, args, width):
    mobile = width < 500
    ctx = browser.new_context(viewport={"width":width, "height":795 if mobile else 900},
                              locale="zh-CN", is_mobile=mobile, has_touch=mobile,
                              accept_downloads=True, offline=True)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda msg: errors.append(msg.text[:150]) if msg.type == "error" else None)
    page.on("request", lambda r: errors.append(r.url[:100]) if r.url.startswith(("http:","https:")) else None)
    page.set_default_timeout(45000)
    page.clock.install()
    page.goto(args.html.resolve().as_uri())

    def btn(name):
        return page.get_by_role("button",name=name,exact=True)

    def check(name):
        assert not errors,errors
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), (width,name)
        if args.output:
            page.screenshot(path=args.output/f"observer-{width}-{name}.png",animations="disabled",full_page=True)

    def begin(rehearsal=False):
        btn("先演练一轮" if rehearsal else "记录一位同学").click()
        form=page.locator("form")
        if not rehearsal:
            btn("查看本轮安排").click()
            expect(form.locator('input[type=checkbox]')).to_be_visible()
            form.locator('input[type=checkbox]').check()
        form.locator('input[value=Android]').check()
        form.locator('input[value=未学过]').check()
        form.locator('[name=before]').fill('合成测试，不能用于参赛统计。')
        btn("查看本轮安排").click()
        expect(page.locator(".reference")).to_be_visible()

    def find(timeout=False):
        btn("显示任务并计时").click()
        expect(page.locator(".clock")).to_be_visible()
        assert page.locator(".clock b").evaluate("e=>e.getBoundingClientRect().height <= parseFloat(getComputedStyle(e).lineHeight)+1")
        if timeout:
            page.get_by_role("button",name=re.compile("指到对比页")).click()
            page.clock.fast_forward(121000)
        else:
            check("find")
            audio=page.get_by_role("button",name=re.compile('听到解释'))
            audio.click()
            expect(audio).to_have_attribute("aria-pressed","true")
            audio.click()
            expect(audio).to_have_attribute("aria-pressed","false")
            audio.click()
            page.get_by_role("button",name=re.compile("指到对比页")).click()
        expect(page.locator("h1")).to_contain_text("学习设备放到一旁")
        btn("已收起资料，显示新题").click()

    def quiz(rehearsal=False,timeout=False):
        expect(page.locator(".swipes li")).to_have_count(6)
        boxes=page.locator(".inputs input")
        boxes.first.fill("6")
        if timeout:
            page.clock.fast_forward(61000)
        else:
            boxes.nth(1).fill("5")
            boxes.nth(2).fill("3")
            check("task")
            btn("锁定首答").click()
        expect(page.locator("textarea[name=feedback]")).to_be_visible()
        page.locator('textarea[name=feedback]').fill('<b>合成反馈</b>')
        if not rehearsal:
            if timeout:
                page.locator('[name=issue]').select_option('换题')
            else:
                page.locator('[name=quizHelp]').check()
            btn("保存本轮记录").click()
            expect(page.locator("form")).to_be_visible()
            page.locator('form input[type=checkbox]:not([name])').check()
        btn("结束演练" if rehearsal else "保存本轮记录").click()
        expect(page.locator('h1')).to_have_text('回看这一轮')

    try:
        expect(page.locator('h1')).to_contain_text('换个例子')
        check('home')
        begin(True)
        check('prep')
        find()
        quiz(True)
        expect(page.locator(".recap")).to_contain_text('本轮未保存')
        expect(page.locator(".debrief")).to_contain_text('独立答对')
        btn("返回准备").click()
        expect(page.locator("nav")).to_contain_text("0")
        begin()
        expect(page.locator("h1")).to_have_text('本轮使用知隙')
        find()
        quiz()
        expect(page.locator(".debrief")).to_contain_text('答对，非独立记录')
        btn('下一位').click()
        page.on("dialog",lambda d:d.accept())
        btn("退出本轮").click()
        begin()
        expect(page.locator("h1")).to_have_text('本轮使用同材阅读器')
        find(True)
        quiz(timeout=True)
        btn('查看结果').click()
        expect(page.locator('table tbody tr').nth(0).locator('td')).to_have_text(['1 / 1','0 / 1'])
        expect(page.locator('table tbody tr').nth(2).locator('td')).to_have_text(['0 / 1','0 / 1'])
        check("report")
        page.locator('select[aria-label=按经验筛选]').select_option('学过')
        expect(page.locator('table tbody tr').first.locator('td')).to_have_text(['—','—'])
        page.locator('select[aria-label=按经验筛选]').select_option('')
        page.emulate_media(media='print')
        expect(page.locator('.raw')).not_to_be_visible()
        expect(page.locator('table')).to_be_visible()
        page.emulate_media(media='screen')
        with page.expect_download() as download:
            btn('导出完整记录').click()
        with TemporaryDirectory() as tmp:
            saved=Path(tmp)/'test.json'
            download.value.save_as(saved)
            raw=json.loads(saved.read_text('utf-8'))
            a,b=raw['records']
            assert a['number']==1 and a['quizHelp'] and a['quiz']['values']==[6,5,3]
            assert b['search']['audio'] is None and b['search']['ms']==120000
            assert b['quiz']['ms']==60000 and b['quiz']['values']==[6,None,None]
            assert '<b>合成反馈</b>' == b['feedback'] and b['issue']=='换题'
            page.reload()
            page.locator('nav button').last.click()
            expect(page.locator('.empty')).to_be_visible()
            upload=page.locator('input[type=file]')
            upload.set_input_files({'name':'bad.json','mimeType':'application/json','buffer':b'{"records":[]}'})
            expect(page.locator('[role=status]')).to_contain_text("读不到")
            with page.expect_file_chooser() as chooser:
                btn("打开记录文件").click()
            chooser.value.set_files(saved)
            expect(page.locator('.raw details')).to_have_count(2)
            page.locator('.raw summary').first.click()
            expect(page.locator('.raw details').first.locator('dd').last).to_have_text('<b>合成反馈</b>')
            assert page.locator('dd b').count()==0
            btn('删除 S002').click()
            expect(page.locator('.raw details')).to_have_count(1)
            btn('清空本页记录').click()
            expect(page.locator('.empty')).to_be_visible()
        assert not errors,errors
        print('PASS offline observer',width,'practice, marks, new task, both timeouts, report and file round trip',flush=True)
    except Exception:
        if args.output:
            page.screenshot(path=args.output/f"failure-{width}.png",full_page=True)
        print(page.locator("body").inner_text()[:380],errors[:3],flush=True)
        raise
    finally:
        ctx.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('html',type=Path)
    parser.add_argument('--output',type=Path)
    parser.add_argument('--width',type=int,action='append')
    args=parser.parse_args()
    if args.output:
        args.output.mkdir(exist_ok=True,parents=True)
    with sync_playwright() as pw:
        expect.set_options(timeout=15000)
        b=pw.chromium.launch(channel='chrome',headless=True,args=['--no-proxy-server'])
        try:
            for width in args.width or [1366,360]:
                exercise(b,args,width)
        finally:
            b.close()
