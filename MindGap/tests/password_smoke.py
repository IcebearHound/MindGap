"""Local password lifecycle. Use Vite on 4176 and an isolated Worker/D1 on 8798."""
import argparse
from pathlib import Path
import secrets
from playwright.sync_api import sync_playwright, expect

site = "http://127.0.0.1:4176/"
api = "http://127.0.0.1:8798/v1/"


def exercise(browser, out):
    username = "class_" + secrets.token_hex(6)
    password = " 春日 " + secrets.token_urlsafe(18)
    new = " 🌸 " + secrets.token_urlsafe(18)
    errors, sent = [], []

    def guard(route):
        if route.request.url.startswith((site, api)):
            if route.request.url.startswith(api):
                body = route.request.post_data_buffer or b""
                if any(v.encode() in body for v in [password, new, "MG1."]):
                    errors.append("unexpected secret in request")
                    return route.abort()
                sent.append(route.request.url.removeprefix(api))
            return route.continue_()
        errors.append("external request")
        return route.abort()

    def window(phone=False):
        p = browser.new_page(
            is_mobile=phone, has_touch=phone, locale="zh-CN",
            viewport={"width": 375, "height": 740} if phone else {"width": 1280, "height": 800},
        )
        p.on("pageerror", lambda _: errors.append("page error"))
        p.route("**/*", guard)
        p.goto(site, wait_until="domcontentloaded")
        p.locator(".cover-title").wait_for(timeout=90000)
        assert p.evaluate("async () => (await import('/src/network/api.ts')).endpoint") + "/v1/" == api
        return p

    def shot(p, label):
        p.wait_for_timeout(280)
        assert not errors, errors
        assert p.evaluate("""() => document.body.scrollWidth <= innerWidth + 1 &&
            Array.from(document.querySelectorAll('.sheet-content,.titlebar,.account-form'))
                .every(e => e.scrollWidth <= e.clientWidth + 1)""")
        if out:
            assert not any(p.locator("input[name=" + k + "]").count() and
                           p.locator("input[name=" + k + "]").first.input_value()
                           for k in ["password", "current", "legacy", "repeat", "confirm"])
            p.screenshot(path=out / (label + ".png"), animations="disabled")

    def click(scope, label):
        scope.get_by_role("button", name=label, exact=True).click()

    def form(p):
        return p.locator("dialog[open]").last.locator("form")

    def submit(p):
        form(p).locator("button[type=submit]").click()

    def fill(p, field, text):
        form(p).locator(f"[name={field}]").fill(text)

    def message(p, text):
        expect(form(p).locator(".error-line")).to_contain_text(text, timeout=25000)

    a = window()
    click(a, "登录知隙")
    shot(a, "account-login")
    click(form(a), "创建账号")
    shot(a, "account-register")
    assert not form(a).locator(".code-panel,.mg-read-actions").count()
    fill(a, "username", username.upper())
    fill(a, "password", "short")
    fill(a, "repeat", "short")
    submit(a)
    message(a, "15–128")
    fill(a, "password", password)
    submit(a)
    message(a, "不一致")
    assert not sent
    fill(a, "repeat", password)
    form(a).locator(".toggle").click()
    submit(a)
    header = a.locator(".header-account")
    expect(header).to_contain_text("@" + username, timeout=30000)
    assert sent == ["password/register"]
    a.reload(wait_until="domcontentloaded")
    expect(header).to_contain_text(username, timeout=30000)
    assert a.evaluate("""async () => {
        const db = await new Promise(resolve => {
          const req = indexedDB.open('MindGap.Link');
          req.onsuccess = () => resolve(req.result);
        });
        const req = db.transaction('link').objectStore('link').get('login');
        const saved = await new Promise(resolve => req.onsuccess = () => resolve(req.result));
        return !saved.auto && !['password','proof','wrapped','raw'].some(k=>k in saved.session);
    }""")

    b = window(True)
    click(b, "更多功能")
    b.get_by_text("登录或创建知隙账号", exact=True).click()
    shot(b, "account-phone-login")
    click(form(b), "创建账号")
    shot(b, "account-phone-register")
    fill(b, "username", username)
    fill(b, "password", new)
    fill(b, "repeat", new)
    submit(b)
    message(b, "已被使用")
    click(form(b).locator(".segments"), "登录")
    expect(form(b).locator("[name=password]")).to_have_value("")
    fill(b, "password", new)
    submit(b)
    message(b, "账号名或密码不正确")
    fill(b, "password", password)
    submit(b)
    b.locator(".phone-space").get_by_text("@" + username, exact=True).wait_for(timeout=30000)

    header.click()
    a.get_by_text("修改密码", exact=True).click()
    shot(a, "account-change")
    fill(a, "current", new)
    fill(a, "password", new + "x")
    fill(a, "repeat", new + "x")
    submit(a)
    message(a, "当前密码不正确")
    fill(a, "current", password)
    fill(a, "password", new)
    fill(a, "repeat", new)
    submit(a)
    expect(a.locator("dialog[open]")).to_have_count(1, timeout=45000)
    expect(a.get_by_text("密码已更新，其他设备需重新登录。", exact=True)).to_be_visible()
    a.reload(wait_until="domcontentloaded")
    expect(header).to_contain_text(username, timeout=30000)
    b.locator(".phone-space").get_by_text("@" + username, exact=True).click()
    click(b, "立即同步")
    expect(b.locator(".task .error-line")).to_contain_text("登录已失效", timeout=25000)
    click(b, "知道了")
    b.get_by_text("登录或创建知隙账号", exact=True).wait_for(timeout=25000)
    b.get_by_text("登录或创建知隙账号", exact=True).click()
    fill(b, "username", username)
    fill(b, "password", new)
    submit(b)
    b.locator(".phone-space").get_by_text("@" + username, exact=True).wait_for(timeout=30000)
    b.reload(wait_until="domcontentloaded")
    click(b, "更多功能")
    b.get_by_text("登录或创建知隙账号", exact=True).wait_for()

    header.click()
    a.get_by_text("注销云端账号", exact=True).click()
    fill(a, "confirm", password)
    submit(a)
    message(a, "未删除")
    fill(a, "confirm", new)
    submit(a)
    expect(header).to_have_text("登录知隙", timeout=25000)
    assert not errors, errors
    print("PASS desktop and phone, validation, remember, manual sync, change, revoked device, re-login and deletion")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path)
    out = parser.parse_args().out
    if out:
        out.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        try:
            exercise(browser, out)
        finally:
            browser.close()
