"""End-to-end tests for the installed clients' shared UI, in fresh Chrome profiles.

Start the built site with npm run preview -- --port 4177, then run with Python
3.10+, playwright and local Chrome. Only the loopback server and synthetic
materials are used. No microphone, real account, data export or cloud model.
"""
from __future__ import annotations

import argparse
from contextlib import contextmanager
from pathlib import Path
import re
import tempfile
import time
import zipfile
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
from client_media import after, recording, board, asr, verified


class App:
    def __init__(self, browser, port, output, width=1400, height=940, scope="/"):
        self.browser, self.port, self.output = browser, port, output
        self.failures = []
        self.page = p = browser.new_page(locale="zh-CN", viewport={"width": width, "height": height},
                                        has_touch=width < 720, is_mobile=width < 720, accept_downloads=True)
        p.on("pageerror", lambda exc: self.failures.append(str(exc)))
        p.on("request", self.check_request)
        p.on("console", lambda m: self.failures.append(m.text[:320]) if m.type == "error" else None)
        p.set_default_timeout(18000)
        p.goto(f"http://127.0.0.1:{port}{scope}", timeout=90000)
        self.l = p.locator
        self.l(".cover-title").wait_for(timeout=35000)

    def check_request(self, request):
        parts = urlsplit(request.url)
        if parts.scheme in ("https", "http") and parts.netloc != f"127.0.0.1:{self.port}":
            self.failures.append("unexpected network request to " + parts.netloc)

    @property
    def top(self):
        return self.l("dialog[open]").last

    def b(self, name, area=None):
        return (area or self.page).get_by_role("button", name=name, exact=True).first

    def tap(self, name, area=None):
        self.b(name, area).click()

    def close(self):
        self.tap("关闭", self.top)

    def pick(self, name, path, area=None):
        with self.page.expect_file_chooser() as event:
            self.tap(name, area)
        event.value.set_files(path)

    def shot(self, name):
        self.page.wait_for_timeout(260)
        self.page.evaluate("document.fonts.ready")
        if self.output:
            self.page.screenshot(path=self.output / (name + ".png"), animations="disabled")
        assert self.page.evaluate("document.body.scrollWidth<=innerWidth+1"), name
        bad = self.page.evaluate("""()=>Array.from(document.querySelectorAll(
            'button, textarea, input, select, .sheet-content, .page-controls, .notebook-content, .lesson-head, .content'
        )).filter(x=>x.getClientRects().length&&x.clientWidth>0&&x.scrollWidth>x.clientWidth+5&&
          !x.closest('dialog:not([open]), .katex, .mg-reader, .tape, .tree-mat, .oc-box.oc-chosen')&&
          (getComputedStyle(x).overflowX==='visible'||x.classList.contains('sheet-content'))
        ).map(x=>[x.className,x.clientWidth,x.scrollWidth,x.innerText?.slice(0,50)]).slice(0,5)""")
        assert not bad, (name, bad)
        assert not self.failures, self.failures

    def exit(self):
        self.page.context.close()

    def enter(self, filename):
        self.pick("导入课件", filename, self.l(".home-tools"))
        self.tap("进入课堂", self.top)
        self.l(".lesson-head").wait_for(timeout=30000)

    def tab(self, name):
        self.page.get_by_role("tab", name=name, exact=True).click()


def class_case(a, folder):
    a.shot("test-home")
    a.tap("继续回放")
    a.page.wait_for_function("()=>document.querySelector('.play-clock b')?.innerText>='00:27'")
    a.tap("暂停")
    a.l(".dataset-rows select").select_option("NULL")
    assert a.l(".sql-metrics b").all_inner_texts() == ["2", "1", "1"]
    a.l(".example-slide .inline-term").nth(1).click()
    expect(a.top).to_contain_text("课程号")
    a.close()
    a.tap("没跟上")
    expect(a.l(".page-notes")).to_contain_text("没跟上：")
    a.tap("记一笔")
    a.top.locator("textarea").first.fill("同一门课程会多次出现。")
    a.page.keyboard.press("Escape")
    expect(a.top).to_contain_text("放弃这次编辑")
    a.close()
    expect(a.top.locator("textarea").first).to_have_value("同一门课程会多次出现。")
    a.tap("保存笔记", a.top)
    expect(a.l(".page-notes")).to_contain_text("同一门课程会多次出现。")
    a.tap("下一页")
    a.tap("闭卷复习")
    a.l(".recall-mask textarea").fill("COUNT(course_id) 为 1，COUNT(*) 为 0。")
    a.tap("对照原文")
    expect(a.l(".recall-pair")).to_have_count(2)
    a.shot("test-recall")
    a.l(".recall-pair").first.click()
    expect(a.top).to_contain_text("00:45")
    expect(a.top.locator("audio")).to_have_count(1)
    a.page.wait_for_function("()=>document.querySelector('dialog[open] audio')?.currentTime >= 45")
    a.shot("test-evidence")
    a.close()
    a.l(".recall-after textarea").fill("COUNT(course_id) 为零，COUNT(*) 为一。")
    expect(a.l(".recall-pair")).to_have_count(0)
    a.tap("保存到笔记")
    a.page.keyboard.press("Escape")
    expect(a.l(".page-notes")).to_contain_text("为零")
    a.tap("返回")
    a.tap("复习")
    a.shot("test-review")
    a.l(".next-gap").click()
    expect(a.top).to_contain_text("疑问追踪")
    a.shot("test-trace")
    a.close()
    a.tap("学习日报")
    a.tap("归档日报")
    expect(a.l(".story-tag")).to_contain_text("已归档")
    a.shot("test-journal")
    with a.page.expect_download() as ev:
        a.tap("导出日报")
    path = folder / "daily.md"
    ev.value.save_as(path)
    assert "COUNT" in path.read_text("utf-8")
    a.page.reload(timeout=65000)
    a.l(".cover-title").click()
    expect(a.l(".page-notes")).to_contain_text("为零")


def coach_case(a, folder):
    a.tap("学习画像")
    expect(a.b("自动学习")).to_have_attribute("aria-pressed", "true")
    a.shot("test-profile")
    a.tap("今日学习")
    a.l(".cover-title").click()
    a.tab("AI 讲解")
    a.l(".chat-input textarea").fill("重修一门课，怎么区分记录数和课程数？")
    a.l(".profile-link").first.click()
    a.tap("推导", a.top)
    a.tap("详细", a.top)
    a.tap("应用到本次", a.top)
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("推导 · 详细", timeout=95000)
    expect(a.l(".thread")).to_contain_text("COUNT")
    a.tap("没看懂")
    a.tap("追问")
    expect(a.top.locator(".profile-link")).to_contain_text("没看懂")
    a.top.locator("textarea").fill("再举个例子。")
    a.tap("生成讲解", a.top)
    a.top.locator(".answer-head").wait_for(timeout=95000)
    a.tap("对话地图", a.top)
    expect(a.l(".tree-node")).to_have_count(6)
    a.shot("test-map")
    a.tap("放大地图")
    a.tap("列表")
    expect(a.l(".branch-row")).to_have_count(6)
    a.tap("回课堂")
    a.tap("对照课堂补记")
    a.tap("生成补记建议", a.top)
    a.top.locator("textarea[name=suggestion]").wait_for(timeout=95000)
    a.tap("采纳为新笔记", a.top)
    expect(a.l(".note-item.type-ai")).to_have_count(1)
    a.shot("test-supplement")


def source_case(a, folder):
    slides = folder / "速度讲义.md"
    slides.write_text("# 速度\n平均速度是位移与时间的比值。平均速率是路程与时间的比值。", encoding="utf-8")
    a.enter(slides)
    a.tab("AI 讲解")
    a.l(".chat-input textarea").fill("平均速率和平均速度怎么区分？")
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("原文精讲", timeout=95000)
    expect(a.l(".thread")).to_contain_text("路程")
    expect(a.l(".thread")).to_contain_text("分母")
    a.shot("test-source")
    expect(a.l(".thread .cite")).to_have_count(2)
    a.l(".thread .cite").filter(has_text="平均速率是路程").click()
    expect(a.top.locator(".citation-context mark")).to_have_text("平均速率是路程与时间的比值。")
    expect(a.top.locator(".citation-context")).to_contain_text("平均速度是位移与时间的比值。")
    a.shot("test-citation")
    a.tap("回到课件", a.top)
    expect(a.l(".paper-slide")).to_contain_text("平均速度是位移与时间的比值。")
    expect(a.l(".paper-slide")).not_to_contain_text("# 速度")
    a.shot("test-source-page")


def remove_case(a, folder):
    a.l(".cover-title").click()
    a.tap("记一笔")
    a.top.locator("textarea").first.fill("我自己添加的笔记。")
    a.tap("保存笔记", a.top)
    a.tap("返回")
    a.tap("学习日报")
    a.tap("写反思")
    a.top.locator("textarea").fill("个人反思：先确认要统计的对象。")
    a.tap("保存并归档", a.top)
    expect(a.l(".digest-reflection")).to_contain_text("个人反思")
    a.tap("学习画像")
    a.page.get_by_role("button", name=re.compile("移除示例资料")).click()
    expect(a.top).to_contain_text("保留正文和反思")
    expect(a.top.locator("input[name=reports]")).not_to_be_checked()
    a.shot("test-removal")
    a.tap("移除示例", a.top)
    a.page.get_by_role("button", name=re.compile("恢复示例课堂")).wait_for()
    a.page.reload(timeout=75000)
    expect(a.l(".start-here")).to_contain_text("开始第一节课")
    expect(a.l("body")).not_to_contain_text("聚合与分组")
    a.shot("test-empty")
    a.tap("学习日报")
    expect(a.l(".story-tag")).to_contain_text("已归档")
    expect(a.l(".digest-reflection")).to_contain_text("个人反思：先确认要统计的对象。")
    a.shot("test-reflection")


def transfer_case(a, folder):
    file = folder / "栈的应用.md"
    file.write_text("# 撤销操作\n栈（Stack）遵循后进先出（LIFO）原则。\n\n---\n# 任务调度\n队列遵循先进先出原则。", "utf-8")
    a.enter(file)
    a.tap("没跟上")
    a.l(".note-copy").first.click()
    a.tap("关联验证题", a.top)
    a.top.get_by_role("button", name=re.compile("根据本页出题")).click()
    item = a.top.locator(".suggested").filter(has_text="迁移练习").first
    item.locator("input").check()
    a.shot("test-proposals")
    a.tap("加入复习 · 1", a.top)
    a.tap("开始练习", a.l(".toast"))
    first = a.top.locator("h3").first.inner_text()
    a.tap("给我提示", a.top)
    a.close()
    a.tap("返回")
    a.tap("复习")
    a.tap("验证一下")
    expect(a.top).to_contain_text("已使用提示")
    a.top.locator(".answers button").first.click()
    a.tap("提交答案", a.top)
    expect(a.top).not_to_contain_text("已独立答对")
    a.tap("换道题试试", a.top)
    assert a.top.locator("h3").first.inner_text() != first
    expect(a.top).to_contain_text("无提示")
    a.shot("test-variant")
    a.close()
    a.tap("资料接力")
    a.tap("备份全部")
    a.top.locator("input[name=key]").fill("only-a-test-01")
    a.top.locator("input[name=again]").fill("only-a-test-01")
    with a.page.expect_download(timeout=60000) as ev:
        a.tap("导出学习包", a.top)
    pack = folder / "study.mgpack"
    ev.value.save_as(pack)
    with zipfile.ZipFile(pack) as z:
        assert z.getinfo("notebook.json").flag_bits & 1
    t = App(a.browser, a.port, a.output)
    try:
        t.tap("资料接力")
        t.pick("接收学习包", pack)
        t.top.locator("input[type=password]").fill("only-a-test-01")
        t.tap("查看内容", t.top)
        t.b("接收并继续", t.top).wait_for()
        t.shot("test-package")
        t.tap("接收并继续", t.top)
        expect(t.l(".lesson-name")).to_contain_text("栈的应用")
        expect(t.l(".page-notes")).to_contain_text("没跟上：")
        t.shot("test-restored")
    finally:
        t.exit()


def picture_case(a, folder):
    pdf = folder / "均值公式.pdf"
    f = a.browser.new_page(locale="zh-CN")
    f.set_content("""<style>@page{size:920px 520px;margin:0}
    body{padding:8%;font:32px "Microsoft YaHei",sans-serif;color:#29253b}
    h1{font-size:46px}p{padding:25px;background:#ededff;border-radius:18px}
    </style><h1>平均变化率</h1>观察区间两个端点的差。<p>平均变化率 = 函数值增量 / 自变量增量</p>""")
    f.pdf(path=pdf, prefer_css_page_size=True, print_background=True)
    f.context.close()
    a.enter(pdf)
    a.tap("原页挖空复习", a.l(".stage-foot"))
    a.b("开始复习", a.top).wait_for(timeout=35000)
    rect = a.top.locator(".oc-sheet").bounding_box()
    assert rect
    def point(x, y):
        return rect["x"]+x*rect["width"], rect["y"]+y*rect["height"]
    a.page.mouse.move(*point(.326, .49))
    a.page.mouse.down()
    a.page.mouse.move(*point(.738, .64), steps=9)
    a.page.mouse.up()
    a.top.get_by_label("第 1 处的回忆提示").fill("变化率的分子和分母分别是什么？")
    # The resize handles intentionally hang outside their rectangle.
    box = a.top.locator(".oc-box").bounding_box()
    assert box and abs(box["width"]/rect["width"]-.412)<.01 and 0<box["x"]<rect["x"]+rect["width"]-box["width"]
    a.shot("test-occlusion")
    a.tap("开始复习", a.top)
    a.tap("翻开核对", a.top)
    a.tap("加入复习", a.top)
    a.tap("加入复习", a.top)
    a.close()
    a.page.reload(timeout=65000)
    a.l(".cover-title").click()
    a.tap("原页挖空复习", a.l(".stage-foot"))
    a.b("翻开核对", a.top).wait_for()
    a.close()
    a.tab("关联")
    a.l(".nearby").get_by_role("button", name=re.compile("变化率的分子")).click()
    a.tap("开始练习", a.top)
    expect(a.top.locator(".oc-box")).to_have_count(1, timeout=30000)
    a.shot("test-mask-card")
    a.top.locator("textarea").fill("函数值增量和自变量增量。")
    a.tap("对照原文", a.top)
    a.shot("test-mask-solution")
    a.tap("能独立解释", a.top)
    expect(a.top).to_contain_text("自评")


def phone_case(a, folder):
    a.shot("test-mobile-home")
    a.tap("更多功能")
    # Touch sheets avoid re-filtering the full classroom on every audio frame.
    expect(a.top).to_be_visible()
    assert a.top.evaluate("d => getComputedStyle(d, '::backdrop').backdropFilter") == "none"
    a.tap("使用指南", a.top)
    a.top.get_by_role("button", name=re.compile("^手机拍照，电脑收板书")).click()
    a.tap("跨网", a.top)
    expect(a.top).to_contain_text("生成接力码")
    a.shot("test-mobile-bridge")
    a.close()
    a.top.get_by_role("button", name=re.compile("^体验示例课堂")).click()
    a.l(".sql-demo").wait_for()
    a.shot("test-mobile-class")
    a.tap("下一页")
    a.tap("闭卷复习")
    a.l(".recall-mask textarea").fill("COUNT(course_id) 为 1，COUNT(*) 为 0。")
    a.tap("对照原文")
    expect(a.l(".recall-pair")).to_have_count(2)
    a.l(".recall-pair").first.scroll_into_view_if_needed()
    a.shot("test-mobile-recall")
    a.tap("回到课堂")
    a.tap("返回")
    a.tap("更多功能")
    a.top.get_by_role("button",name=re.compile("学习画像")).click()
    a.tap("大字")
    a.tap("深色")
    a.shot("test-mobile-dark")
    a.tap("课程")
    a.shot("test-mobile-library")
    a.tap("复习")
    a.shot("test-mobile-review")
    a.tap("日程")
    a.shot("test-mobile-planner")


CASES = dict(room=class_case, coach=coach_case, source=source_case, remove=remove_case, transfer=transfer_case, masks=picture_case, phone=phone_case,
             recording=recording,after=after,board=board,asr=asr,verified=verified)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4177)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--case", choices=list(CASES), action="append")
    parser.add_argument("--channel", default="chrome")
    opts = parser.parse_args()
    if opts.output:
        opts.output.mkdir(exist_ok=True, parents=True)
    expect.set_options(timeout=15000)
    failed = []
    with tempfile.TemporaryDirectory(prefix="mindgap-ui-") as f, sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True,channel=opts.channel,
             args=["--enable-unsafe-swiftshader", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"])
        for label in opts.case or CASES:
            start = time.monotonic()
            a = App(browser, opts.port, opts.output, *( (390,844) if label=="phone" else (1400,940) ))
            try:
                CASES[label](a, Path(f))
                assert not a.failures, a.failures
                print("PASS", label, round(time.monotonic()-start,1),"s",flush=True)
            except Exception as error:
                print("FAILED",label,str(error)[:1200],a.failures[:3],flush=True)
                print(a.l("body").inner_text()[-490:],flush=True)
                if opts.output:
                    a.page.screenshot(path=opts.output / ("failure-"+label+".png"))
                failed.append(label)
            finally:
                a.exit()
        browser.close()
    if failed:
        raise SystemExit("Failed: " + ", ".join(failed))


if __name__ == "__main__":
    main()
