"""Local picker timing. Reports input to the next layout read, not touch latency.

Start the built preview. Run this script alone for reproducible local samples.
There is no timing pass/fail threshold. The selection and row counts are checked.
"""
import argparse
import json
from pathlib import Path
from statistics import median

from client_smoke import App, expect, sync_playwright

OPEN = """async button => {
    await new Promise(requestAnimationFrame);
    const start = performance.now();
    button.click();
    while (!document.querySelector('.vc-letters button')) {
        if (performance.now() - start > 5000) throw Error('Picker did not open');
        await new Promise(requestAnimationFrame);
    }
    document.querySelector('.vc-letters').getBoundingClientRect();
    return performance.now() - start;
}"""

MOVE = """async grid => {
    const frame = () => new Promise(requestAnimationFrame);
    const arrow = [], shift = [];
    grid.firstElementChild.focus();
    await frame();
    for (let i = 0; i < 16; i++) {
        const t = performance.now();
        document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {
            key: 'ArrowRight', bubbles: true, cancelable: true, shiftKey: i >= 8
        }));
        await frame();
        grid.getBoundingClientRect();
        (i >= 8 ? shift : arrow).push(performance.now()-t);
    }
    return {
        arrow, shift, rendered: grid.children.length,
        focus: [...grid.children].indexOf(document.activeElement),
        selected: grid.querySelectorAll('[aria-pressed="true"]').length,
    };
}"""


def measure(a, count, rate, runs):
    p, box = a.page, a.top
    a.l(".cover-title").click()
    a.tab("转写")
    a.tap("校对这句转写")
    sentence = ("记录这次播放。课件里的图和曲线，随着时间发生变化。" * 90)[:count - 8] + "潮汐涨落的条件。"
    assert len(sentence) == count
    box.locator("textarea").first.fill(sentence)
    a.tap("保存校对", box)
    a.tap("原声制卡")
    a.l(".cue-choose").filter(has_text=sentence[:10]).click()
    expect(a.b("播放卡片原声", box)).to_be_enabled()
    p.wait_for_timeout(300)
    session = p.context.new_cdp_session(p)
    session.send("Emulation.setCPUThrottlingRate", {"rate": rate})
    samples = []
    try:
        for trial in range(runs + 1):
            opened = a.b("点字挖空", box).evaluate(OPEN)
            expect(box.locator(".vc-letters button").first).to_be_visible()
            p.wait_for_timeout(300)
            row = box.locator(".vc-matrix").evaluate(MOVE)
            assert row["focus"] == 16 and row["selected"] == 9, row
            assert row["rendered"] <= min(count, 160), row
            if trial:  # Omit the first run for each new context.
                samples.append(dict(open=opened, **row))
            a.close()
        assert not a.failures, a.failures
    finally:
        session.detach()
    return samples


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=4177)
    parser.add_argument("--runs", type=int, choices=range(1, 31), default=7)
    parser.add_argument("--rate", type=int, choices=range(1, 11), default=4)
    parser.add_argument("--output", type=Path)
    opts = parser.parse_args()
    output = {"runs": opts.runs, "slowdown": opts.rate, "viewport": [390, 844], "samples": {}}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome")
        output["chrome"] = browser.version
        for count in (26, 150, 600, 1800):
            a = App(browser, opts.port, None, *output["viewport"])
            try:
                records = measure(a, count, opts.rate, opts.runs)
                output["samples"][count] = records
                values = [median(record["open"] for record in records)]
                for name in ("arrow", "shift"):
                    values.append(median(median(record[name]) for record in records))
                print(count, "glyphs", max(r["rendered"] for r in records),
                      "rendered. Median ms (open, arrow, shift)", [round(x, 1) for x in values], flush=True)
            finally:
                a.exit()
        browser.close()
    if opts.output:
        opts.output.parent.mkdir(parents=True, exist_ok=True)
        opts.output.write_text(json.dumps(output, indent=2), encoding="utf8")


if __name__ == "__main__":
    main()
