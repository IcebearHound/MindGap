"""Check cancellation, stream completion and ordinary chat through WebView2.

Run on a test PC with no model service; uses an exclusive loopback listener.
No downloaded model, account, or personal material is involved.
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import socket
from threading import Thread, Event

from playwright.sync_api import sync_playwright, expect
from desktop import portable, Native, reading

fixture = "host-smoke:local"
requests = []
stop = Event()
write = Event()
complete = Event()
cancel = Event()


class Private(ThreadingHTTPServer):
    allow_reuse_address = False

    def server_bind(self):
        self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


class Local(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *_):
        pass

    def reply(self, data):
        # Close one-shot fixture connections before WebView2 is torn down.
        self.close_connection = True
        body = json.dumps(data).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Connection", "close")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/api/tags":
            self.reply({"models": [{"name": fixture}, {"name": "bad:cloud"}]})
        else:
            self.send_error(404)

    def do_POST(self):
        if self.path not in ("/api/show", "/api/chat"):
            return self.send_error(404)
        self.connection.settimeout(25)
        raw = b""
        if self.headers.get("Transfer-Encoding") == "chunked":
            while True:
                n = int(self.rfile.readline(), 16)
                if not n:
                    self.rfile.readline()
                    break
                raw += self.rfile.read(n)
                self.rfile.read(2)
        else:
            raw = self.rfile.read(int(self.headers.get("Content-Length", "0")))
        data = json.loads(raw)
        if data.get("model") != fixture:
            return self.send_error(404)
        if self.path == "/api/show":
            self.reply({"capabilities": ["completion","thinking"]})
            return
        index = len(requests)
        requests.append((data["stream"], data.get("think"), data["options"]["num_predict"],
                         data["options"].get("num_ctx")))
        if index == 3:
            return self.send_error(500, "fixture-secret-path")
        if not data["stream"]:
            self.reply({"message": {"content": "<think>fixture-discard</think>普通问答正常。"}})
            return
        self.close_connection = True
        self.send_response(200)
        self.send_header("Content-Type", "application/x-ndjson")
        self.send_header("Connection", "close")
        self.end_headers()

        def chunk(message, tail=b"\n"):
            wire = json.dumps(message, ensure_ascii=False).encode() + tail
            for offset in range(0, len(wire), 13):
                self.wfile.write(wire[offset:offset+13])
                self.wfile.flush()

        chunk({"done": False, "message": {"thinking": "fixture-hidden", "content": ""}})
        if index == 0:
            stop.set()
            try:
                if not self.connection.recv(1):
                    cancel.set()
            except ConnectionResetError:
                cancel.set()
            return
        if index == 1:
            chunk({"message": {"content": "不完整"}, "done": True, "done_reason": "length"})
            return
        if index == 2:
            chunk({"message": {"content": "断流结果"}, "done": False})
            return
        assert write.wait(20)
        chunk({"message": {"content": "核对页上的"}, "done": False}, b"\r\n")
        assert complete.wait(20)
        chunk({"message": {"content": "课程号。[E1]"}, "done": True, "done_reason": "stop"}, b"")


def run(a):
    a.choose(fixture)
    a.l(".cover-title").click()
    a.tab("AI 讲解")
    question = "怎么理解这页里提到的重复记录？"
    a.l(".chat-input textarea").fill(question)
    reading(a, a.page)
    a.tap("发送问题")
    assert stop.wait(110)
    expect(a.l(".ai-wait")).to_contain_text("正在对照", timeout=14000)
    a.tap("停止")
    assert cancel.wait(8), "HTTP stream left open"
    expect(a.l(".chat-input textarea")).to_have_value(question)
    for _ in range(2):
        reading(a, a.page)
        a.tap("发送问题")
        expect(a.l(".composer .error-line")).to_contain_text("研读结果不完整", timeout=40000)
        expect(a.l(".answer-head")).to_have_count(0)
    reading(a, a.page)
    a.tap("发送问题")
    expect(a.l(".composer .error-line")).to_contain_text("模型所在路径", timeout=40000)
    expect(a.l(".composer")).not_to_contain_text("fixture-secret-path")
    expect(a.l(".composer .error-line")).to_be_in_viewport()
    expect(a.b("改用课堂导学")).to_be_in_viewport()
    a.page.screenshot(path=a.output / "native-error.png", animations="disabled")
    expect(a.l(".answer-head")).to_have_count(0)
    reading(a, a.page)
    a.tap("发送问题")
    expect(a.l(".ai-wait")).to_contain_text("正在对照", timeout=40000)
    write.set()
    expect(a.l(".ai-wait")).to_contain_text("正在撰写")
    expect(a.l(".lesson-wait")).not_to_contain_text("核对页上的")
    shot = lambda name: a.page.screenshot(path=a.output / (name+".png"), animations="disabled")
    shot("native-stage")
    complete.set()
    expect(a.l(".study-answer")).to_contain_text("核对页上的课程号")
    expect(a.l(".study-answer .claim-source")).to_have_count(1)
    expect(a.l(".thread")).not_to_contain_text("fixture-hidden")
    shot("native-answer")
    a.tap("新提问")
    expect(a.l(".read-options input")).not_to_be_checked()
    a.l(".chat-input textarea").fill("快读对照本页的课程号。")
    reading(a, a.page, quick=True)
    shot("native-quick")
    a.tap("发送问题")
    expect(a.l(".answer-head")).to_contain_text("研读 · 快读", timeout=60000)
    expect(a.l(".study-answer .claim-source")).to_have_count(1)
    a.tap("新提问")
    expect(a.l(".read-options input")).not_to_be_checked()
    a.l(".chat-input textarea").fill("再解释一下本页例子。")
    a.tap("发送问题")
    expect(a.l(".thread")).to_contain_text("普通问答正常。", timeout=60000)
    expect(a.l(".thread")).not_to_contain_text("fixture-discard")
    assert requests == [(True, True, 7600, 12288)] * 5 + [
        (True, False, 1300, 12288), (False, False, 900, None)
    ], requests
    assert not a.failures, a.failures
    print("PASS native cancel, length, EOF, safe 500, UTF8 fragments, phase-only progress, final no newline, quick reading, ordinary answer")


if __name__ == "__main__":
    import argparse
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--windows", required=True, type=Path)
    p.add_argument("--build", required=True)
    p.add_argument("--output", required=True, type=Path)
    args = p.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    with Private(("127.0.0.1", 11434), Local) as service:
        worker = Thread(target=service.serve_forever, daemon=True)
        worker.start()
        try:
            with sync_playwright() as pw, portable(pw, args.windows, args.build) as (_, page):
                try:
                    run(Native(page, args.output))
                except Exception:
                    page.screenshot(path=args.output / "failure.png")
                    raise
        finally:
            service.shutdown()
            worker.join()
