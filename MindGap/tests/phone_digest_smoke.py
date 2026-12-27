"""Local Vite or preview: py -B -X utf8 tests/phone_digest_smoke.py --port 4182 --output test-results/phone-digest"""
import argparse
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from client_smoke import App


def seed(a, scenario):
    """Only write synthetic data in this disposable Chrome context, then reopen through the normal vault."""
    p = a.page
    p.clock.set_fixed_time(p.evaluate("new Date(2027, 0, 3, 12, 15).toISOString()"))
    p.evaluate("""scenario => new Promise((resolve, reject) => {
      const db = indexedDB.open('MindGap.Studio');
      db.onerror = () => reject(db.error);
      db.onsuccess = () => {
        const tx = db.result.transaction('meta','readwrite');
        tx.oncomplete = () => {db.result.close(); resolve()};
        tx.onabort = () => reject(tx.error);
        const store = tx.objectStore('meta'), read = store.get('active');
        read.onsuccess = () => {
          const record = read.result, w = record.workspace, base = w.lessons[2];
          const day = '2027-01-03', yesterday = '2027-01-02', first = '2027-01-01';
          const title = '区间只剩一个元素，还要继续查找吗？';
          const l = {...base, id:'mine', sample:undefined, date:first, page:1, pos:60, cards:[]};
          if (innerWidth === 320) Object.assign(w.prefs, {font:'大字',theme:'dark'});
          Object.assign(w, {active:l.id, lessons:[l], events:[], journals:[]});
          if (scenario === 'blank') Object.assign(w, {active:'', lessons:[]});
          if (scenario === 'busy' || scenario === 'prior') {
            const c = {...base.cards[0], id:'mine-card', sample:undefined, due:'2027-01-06',
              question:title, page:2, time:120, created:first};
            l.cards = [c];
            const earlier = {id:'old-try',card:c.id, day:first, question:title, correct:false, hint:false,
              self:false, error:'还要检查', page:2, answerAt:+new Date(first+'T08:00'), answer:'还要检查', prompt:'不用检查'};
            l.attempts = [earlier];
            if (scenario === 'busy') {
              l.attempts.push({...earlier,id:'new-try',day,answerAt:+new Date(day+'T10:01'),correct:true,
                error:'',prompt:'最后一次仍需比较',hint:true,support:'hint'});
              l.notes = [day, day, yesterday].map((created, i) => ({id:'note-'+i, type:'note',
                time:i*60, text:['二分查找需要有序。','先排除已经检查过的中点。','闭区间两端都包含在内。'][i],
                created, updated:+new Date(created+'T09:00')+i, star:false}));
              l.history = [{id:'ask',parentId:null,page:1,time:60,question:'为什么要排除中点？',
                answer:'确保查找区间每次都能缩小。',refs:[],mode:'原文精讲',day,createdAt:day+'T11:00'}];
              w.events = [{id:'exam',lesson:l.id,course:l.course,title:'数据结构期末考核',date:'2027-01-05',
                kind:'考试',time:'10:00',end:'12:00',location:'北楼 301',detail:''}];
              w.journals = [{day:yesterday,title:'一次复盘',model:'旧版',text:'旧版原文',items:[],
                reflection:'保留我的反思',insight:{model:'本机',text:'核对过的内容'}}];
            }
          }
          record.revision++;
          store.put(record,'active');
        };
      };
    })""", scenario)
    p.reload()
    expect(a.l(".today")).to_be_visible()


def enter(a):
    a.b("日报", a.l(".day-tabs")).tap()
    a.l(".story-main").tap()
    expect(a.l(".digest-dates button")).to_have_count(7)
    expect(a.b("后一天")).to_be_disabled()


def check(a, name):
    a.shot(name)
    bad = a.l(".viewport,.digest-page,.digest-page section,.page-heading,.digest-phone button,"
              ".sheet:not(.behind) .sheet-content").evaluate_all("""nodes => nodes.filter(e =>
      e.clientWidth && e.scrollWidth > e.clientWidth+1).map(e=>[e.className,e.clientWidth,e.scrollWidth])""")
    assert not bad, (name, bad)
    small = a.l(".digest-phone button,.digest-phone summary").evaluate_all("""nodes => nodes.filter(e =>
      e.offsetHeight && (e.offsetHeight<44 || e.offsetWidth<32)).map(e=>[e.innerText,e.offsetWidth,e.offsetHeight])""")
    assert not small, (name, small)


def sample(a):
    enter(a)
    expect(a.l(".story-tag")).to_contain_text("今天还没有学习记录")
    expect(a.l(".stats,.digest-week")).to_have_count(0)
    expect(a.l(".digest-evidence")).to_contain_text("示例课")
    check(a, "sample-390")
    a.l(".digest-evidence").tap()
    expect(a.l(".lesson-head")).to_be_visible()
    a.b("返回").tap()
    a.b("试做示例题").tap()
    expect(a.top).to_contain_text("示例卡 · 客观题练习")
    a.b("给我提示", a.top).tap()
    a.top.locator(".answers button").filter(has_text="1 和 0").tap()
    a.b("提交答案", a.top).tap()
    expect(a.top).to_contain_text("在提示下完成")
    a.close()
    expect(a.l(".story .stats b")).to_have_text(["0", "0", "1", "0"])
    expect(a.l(".digest-evidence")).to_contain_text("示例卡")
    a.l(".digest-summary summary").tap()
    expect(a.l(".digest-summary p")).to_contain_text("含示例卡 1 次（独立答对 0 次）")
    a.l(".digest-summary summary").tap()
    check(a, "sample-result-390")


def records(a):
    seed(a, "busy")
    enter(a)
    expect(a.l(".story .stats b")).to_have_text(["2", "1", "1", "0"])
    expect(a.l(".digest-evidence")).to_contain_text("看提示后答对")
    check(a, "records-390")
    a.l(".digest-evidence").tap()
    expect(a.top).to_contain_text("最后一次仍需比较")
    expect(a.top).to_contain_text("上次遇到这道题")
    check(a, "answer")
    a.close()
    a.b("开始练习", a.l(".story")).tap()
    expect(a.top).to_contain_text("客观题练习")
    a.close()
    a.l(".digest-when").tap()
    expect(a.top).to_contain_text("北楼 301")
    a.close()
    a.l(".story .stats button").filter(has_text="提问").tap()
    a.top.locator(".item-row").tap()
    expect(a.top).to_contain_text("确保查找区间")
    a.close()
    a.close()
    a.b("查看记录").tap()
    a.b("辅助作答", a.top).tap()
    expect(a.top.locator(".item-row")).to_have_count(1)
    a.close()
    a.page.set_viewport_size({"width":844,"height":390})
    a.l(".viewport").evaluate("(el) => el.scrollTo(0, 0)")
    check(a, "wide-844")
    a.page.set_viewport_size({"width":568,"height":320})
    check(a, "wide-568")
    a.page.set_viewport_size({"width":390,"height":844})
    a.l(".digest-dates button").nth(5).tap()
    expect(a.l(".digest-stamp")).to_contain_text("旧版归档没有保存统计")
    expect(a.l(".story .stats,.digest-next")).to_have_count(0)
    check(a, "old-archive-390")
    a.b("重算预览").tap()
    expect(a.l(".story .stats b")).to_have_text(["1", "0", "0", "0"])
    a.b("返回归档").tap()
    expect(a.l(".story")).to_contain_text("旧版原文")
    a.b("重算预览").tap()
    a.b("更新归档").tap()
    a.b("确认更新", a.top).tap()
    expect(a.l(".story-tag")).to_contain_text("已归档")
    expect(a.l(".story .stats button")).to_have_count(0)
    expect(a.l(".story")).to_contain_text("保留我的反思")
    expect(a.l(".story")).to_contain_text("核对过的内容")
    a.l(".story summary").filter(has_text="原归档正文").tap()
    expect(a.l(".story")).to_contain_text("旧版原文")
    a.l(".digest-sources .item-row").tap()
    expect(a.l(".lesson-head")).to_be_visible()
    a.b("返回").tap()
    expect(a.l(".digest-dates button[aria-pressed=true]")).to_contain_text("2")
    expect(a.l(".story-tag")).to_contain_text("已归档")
    a.l(".digest-dates button").nth(4).tap()
    expect(a.l(".digest-next")).to_have_count(0)
    a.l(".digest-evidence").tap()
    expect(a.top).to_contain_text("不用检查")
    expect(a.top).not_to_contain_text("最后一次仍需比较")
    a.close()
    a.b("今天", a.l(".story")).tap()
    a.b("归档日报").tap()
    expect(a.l(".story-tag")).to_contain_text("已归档")
    a.l(".toast").wait_for(state="hidden")
    check(a, "archive-390")


def small(a):
    seed(a, "busy")
    enter(a)
    expect(a.l("html[data-scale=large][data-theme=dark]")).to_have_count(1)
    check(a, "records-dark-320")
    a.l(".digest-choose").tap()
    field = a.top.locator("input[type=date]")
    expect(field).to_have_attribute("max", "2027-01-03")
    field.fill("2026-12-15")
    a.b("查看", a.top).tap()
    expect(a.l(".digest-dates button[aria-pressed=true]")).to_contain_text("15")
    expect(a.l(".digest-next")).to_have_count(0)
    a.b("前一天").tap()
    expect(a.l(".digest-choose")).to_contain_text("12月14日")
    a.b("后一天").tap()
    check(a, "empty-past-dark-320")
    a.b("今天", a.l(".story")).tap()
    a.b("写反思").tap()
    area = a.top.locator("textarea")
    area.tap()
    area.fill("先判断区间是否为空。")
    a.page.keyboard.press("Escape")
    expect(a.top).to_contain_text("放弃这次编辑")
    a.close()
    expect(area).to_have_value("先判断区间是否为空。")
    area.tap()
    a.page.set_viewport_size({"width":320,"height":320})
    expect(a.l("html[data-keyboard]")).to_have_count(1)
    check(a, "reflection-keyboard")
    save = a.b("保存并归档", a.top)
    assert save.bounding_box()["y"] + save.bounding_box()["height"] <= 321
    save.tap()
    a.page.set_viewport_size({"width":320,"height":568})
    expect(a.l(".digest-reflection")).to_contain_text("先判断区间")
    a.l(".toast").wait_for(state="hidden")
    a.l(".viewport").evaluate("(el) => el.scrollTo(0, 0)")
    check(a, "archive-dark-320")
    a.b("查看已归档日报").tap()
    a.top.locator(".item-row").filter(has_text="一次复盘").tap()
    expect(a.l(".story")).to_contain_text("旧版原文")
    check(a, "old-archive-dark-320")


def blank(a):
    seed(a, "blank")
    enter(a)
    expect(a.l(".digest-evidence,.digest-week,.digest-next")).to_have_count(0)
    check(a, "blank-390")
    a.b("开始记课", a.l(".story")).tap()
    expect(a.top.locator(".quick-start")).to_be_visible()
    a.close()


def own(a):
    seed(a, "mine")
    enter(a)
    expect(a.l(".story")).not_to_contain_text("示例")
    check(a, "class-390")
    a.b("记下疑问").tap()
    a.top.locator("textarea").fill("为什么要排除中点？")
    a.b("保存笔记", a.top).tap()
    expect(a.l(".digest-feature")).to_contain_text("为什么要排除中点")
    a.l(".digest-evidence").tap()
    expect(a.top).to_contain_text("为什么要排除中点")
    a.close()
    check(a, "question-390")
    a.b("结合课件讲解", a.l(".story")).tap()
    expect(a.top.locator("textarea")).to_have_value("为什么要排除中点？")
    expect(a.b("生成讲解", a.top)).to_be_visible()
    a.close()


def earlier(a):
    seed(a, "prior")
    enter(a)
    expect(a.l(".story .stats")).to_have_count(0)
    expect(a.l(".digest-feature")).to_contain_text("1月1日")
    expect(a.l(".story-tag")).to_contain_text("今天还没有学习记录")
    check(a, "earlier-390")


def desktop(a):
    seed(a, "busy")
    a.tap("学习日报")
    expect(a.l(".digest-dates")).to_have_count(0)
    expect(a.l(".digest-rail .digest-next")).to_contain_text("今天的一步")
    expect(a.l(".story")).to_contain_text("下次试试不看提示")
    check(a, "desktop")
    a.tap("前一天")
    expect(a.l(".story")).to_contain_text("旧版原文")
    a.tap("今天", a.l(".page-heading"))
    expect(a.l(".digest-next")).to_be_visible()


if __name__ == "__main__":
    cases = {fn.__name__: fn for fn in (sample, records, small, blank, own, earlier, desktop)}
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4182)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--case", choices=cases, action="append")
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, channel="chrome", args=["--disable-gpu"])
        for case in args.case or cases:
            width, height = {"desktop":(1366,830),"small":(320,568)}.get(case,(390,844))
            app = App(browser, args.port, args.output, width, height)
            try:
                cases[case](app)
                assert not app.failures, app.failures
                print("PASS", case, flush=True)
            except Exception:
                if args.output:
                    app.page.screenshot(path=args.output / ("failure-" + case + ".png"))
                print(app.l("body").inner_text()[-700:],app.failures,flush=True)
                raise
            finally:
                app.exit()
        browser.close()
