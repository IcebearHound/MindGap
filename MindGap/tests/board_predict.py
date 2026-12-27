"""Paired board predictions in a clean Chrome against local Vite. Reads no labels."""
import argparse
from base64 import b64encode
import json
from pathlib import Path
import re

from playwright.sync_api import sync_playwright


def predict(root, port, destination, *, hints=False):
    destination.mkdir(parents=True, exist_ok=True)
    targets = [destination / "predictions.json", destination / "baseline.json"]
    if hints:
        targets.append(destination / "hints.json")
    if any(path.exists() for path in targets):
        raise FileExistsError("A prediction file already exists. Use a new evaluation directory.")
    inputs = json.loads((root / "inputs.json").read_text("utf-8"))
    assert isinstance(inputs, list) and inputs and len(inputs) == len(set(inputs))
    assert all(Path(name).name == name and name.lower().endswith(".jpg") for name in inputs)
    results = [{} for _ in targets]
    origin = f"http://127.0.0.1:{port}/"
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True)
        page = browser.new_page(service_workers="block")
        page.route(re.compile(r"^https?://"), lambda r: r.continue_()
                   if r.request.url.startswith(origin) else r.abort())
        # Use a blank same-origin document. No account or workspace is needed.
        page.route(origin + "board-probe", lambda r: r.fulfill(content_type="text/html", body="<title>Probe</title>"))
        page.goto(origin + "board-probe")
        version = browser.version
        page.evaluate("""async withHints => {
            const {boardFrame} = await import('/src/photo/board.ts');
            const {suggestFrame} = await import('/src/photo/autoFrame.ts');
            const editor = withHints ? await import('/src/photo/tapFrame.ts') : null;
            const normalize = p => {
              if (p === 'several' || p === 'unclear') return p;
              if (!Array.isArray(p) || p.length !== 4) throw Error('Missing prediction');
              return p.map(({x,y}) => {
                if (!(x>=0 && x<=1 && y>=0 && y<=1)) throw Error('Bad point');
                return [x,y];
              });
            };
            window.predict = async encoded => {
              const data = Uint8Array.from(atob(encoded), ch => ch.charCodeAt(0));
              const image = await createImageBitmap(new Blob([data], {type:'image/jpeg'}),
                                                    {imageOrientation:'from-image'});
              try {
                const auto = normalize(boardFrame(image));
                const pair = [auto, normalize(suggestFrame(image,0))];
                if (editor) pair.push(Array.isArray(auto) ? [] : editor.editorHints(image).map(normalize));
                return pair;
              } finally { image.close(); }
            };
        }""", hints)
        for name in inputs:
            content = (root / "images" / name).read_bytes()
            assert content[:2] == bytes([255, 216])
            pair = page.evaluate("x => window.predict(x)", b64encode(content).decode())
            assert len(pair) == len(targets)
            for out, row in zip(results, pair):
                out[name] = row
        browser.close()
    for target, result in zip(targets, results):
        with target.open("x", encoding="utf-8", newline="\n") as f:
            json.dump(result, f, indent=2, allow_nan=False)
            f.write("\n")
    print(f"Wrote {len(inputs)} paired predictions; Chrome {version}. No labels read.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=4177)
    parser.add_argument("--input", type=Path, help="directory with inputs.json and images/ (defaults to --output)")
    parser.add_argument("--output", type=Path, required=True, help="new predictions; existing files are never replaced")
    parser.add_argument("--hints", action="store_true", help="also record explicit choices after abstention")
    args = parser.parse_args()
    predict(args.input or args.output, args.port, args.output, hints=args.hints)
