"""Regression for history-dependent dynamic quantization. Local Vite dev server only."""
import argparse
import json
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent / "holdout" / "inputs"

RUN = """async ({cases, material}) => {
  const {semantic, stopIndex} = await import('/src/intelligence/retrieval.ts');
  const {plain} = await import('/src/reader/plain.ts');
  const {newLesson, defaults} = await import('/src/core/model.ts');
  const {teach} = await import('/src/intelligence/coach.ts');
  const {slides} = await plain(new File([material], '复习.md', {type:'text/markdown'}));
  const lesson = newLesson('复习', '课堂', slides, 'iris', '2026-12-26');
  const docs = slides.flatMap(x => x.text.split(/[。\\n]/)).filter(x => x && !x.startsWith('#'));
  const query = cases[2].question;
  const ask = async (question) => {
    const {turn, warning} = await teach({l:lesson, page:0, time:0, question, prefs:defaults});
    if (warning) throw Error(warning);
    return [turn.answer, turn.refs.map(x => [x.page + 1, x.quote])];
  };
  try {
    stopIndex();
    const cold = await semantic(query, docs);
    stopIndex();
    await semantic('新问题', docs.filter((_, i) => i % 2 === 0));
    const mixed = (await semantic(query, [...docs].reverse())).reverse();
    stopIndex();
    const first = await ask(query);
    stopIndex();
    for(const c of cases.slice(0,-1)) await ask(c.question);
    return {cold, mixed, first, after: await ask(query)};
  } finally {stopIndex();}
}"""


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--port", type=int, default=5194)
    args = cli.parse_args()
    questions = json.loads((ROOT / "cases.json").read_text(encoding="utf-8"))
    cases = [c for c in questions if c["id"] in ("H07", "H08", "H09")]
    target = cases[-1]
    assert target["id"] == "H09" and len(cases) == 3
    material = (ROOT / (target["course"] + ".md")).read_text(encoding="utf-8")
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page()
        page.goto(f"http://127.0.0.1:{args.port}/")
        data = page.evaluate(RUN, dict(cases=cases, material=material))
        browser.close()
    assert len(data["cold"]) > 5 and len(set(data["cold"])) > 1
    assert data["mixed"] == data["cold"], data
    assert data["first"] == data["after"], data
    answer, refs = data["first"]
    for page, statement in target["evidence"]:
        assert statement in answer.replace("**", ""), answer
        assert any(page == p and statement in quote for p, quote in refs), refs
    print(f"{len(data['cold'])} stable scores; both answers and all citations match.")


if __name__ == "__main__":
    main()
