"""Compare visual retrieval to normalized grayscale correlation.

Use locally authorized test documents and projection pictures only, on an
isolated Vite dev server. Each directory supplies inputs.json, an array of
{id, pdf: filename, images: [filename,...]}. The scoring pass alone reads
key.json, a mapping from each unique picture name to its 1-based PDF page.
"""

import argparse
import json
from pathlib import Path
from urllib.parse import urlsplit


def read(path):
    return json.loads(path.read_text(encoding="utf-8-sig"))


def predict(root, port):
    from playwright.sync_api import sync_playwright

    items = read(root / "inputs.json")
    assert len(items) >= 2
    assert len({item["id"] for item in items}) == len(items)
    images = [{"source": item["id"], "name": image} for item in items for image in item["images"]]
    assert images and len({entry["name"] for entry in images}) == len(images)

    def asset(name):
        path = (root / name).resolve(strict=True)
        assert path.parent == root.resolve() and name == path.name
        return path

    rows = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="chrome", headless=True, args=["--disable-gpu"])
        p = browser.new_page(locale="zh-CN")
        url = f"http://127.0.0.1:{port}"
        errors = []

        def route(r):
            parts = urlsplit(r.request.url)
            if parts.scheme not in ("https", "http") or parts.netloc == urlsplit(url).netloc:
                r.continue_()
            else:
                errors.append(parts.netloc)
                r.abort()

        p.route("**/*", route)
        p.on("pageerror", lambda error: errors.append(str(error)))
        p.goto(url, timeout=60000)
        p.locator(".cover-title").wait_for()
        p.evaluate("""() => {
            const input = document.createElement('input');
            input.type='file';
            input.multiple=true;
            input.id='local-measure';
            document.body.append(input);
        }""")
        for book in items:
            files = [asset(book["pdf"])] + [asset(img["name"]) for img in images]
            p.locator("#local-measure").set_input_files(files)
            result = p.locator("#local-measure").evaluate(
                """async input => {
              const {pageSamples, imageSamples} = await import('/src/photo/pageMatch.ts');
              const {describe} = await import('/src/photo/visual.ts');
              const {projectionSearch} = await import('/src/photo/partial.ts');
              const {readPdf} = await import('/src/reader/pdf.ts');
              const [doc, ...photos] = input.files;
              const count = (await readPdf(doc, {})).slides.length;
              const cancel = new AbortController();
              const signal = cancel.signal;
              function zeroMean(rgba) {
                const data=new Float32Array(rgba.length/4);
                let sum = 0, norm=0;
                for (let i=0;i<data.length;i++){
                  const j=4*i;
                  data[i]=0.299*rgba[j]+0.587*rgba[j+1]+0.114*rgba[j+2];
                  sum+=data[i];
                }
                const mean=sum/data.length;
                for(let i=0;i<data.length;i++){
                  data[i]-=mean;
                  norm+=data[i]*data[i];
                }
                const divisor=Math.sqrt(norm)||1;
                for(let i=0;i<data.length;i++)data[i]/=divisor;
                return data;
              }
              function similarity(a,b){
                let value=0;
                for(let i=0;i<a.length;i++)value+=a[i]*b[i];
                return value;
              }
              try {
                const queries=[];
                for (const f of photos) {
                  const image=await imageSamples(f,signal);
                  queries.push({search:projectionSearch(image), gray:zeroMean(image.pixels), scores:[]});
                }
                const begin=performance.now();
                const sample=await pageSamples(doc,signal);
                const skipped=[];
                for(let i=0;i<count;i++){
                  let image;
                  try{image=await sample(i);}
                  catch(e){skipped.push({page:i+1,kind:e.name});continue;}
                  const visual=describe(image.pixels), gray=zeroMean(image.pixels);
                  for(const q of queries){
                    q.search.add(i,visual,image.aspect);
                    q.scores.push({page:i+1,n:similarity(q.gray,gray)});
                  }
                }
                const results=queries.map(q=>{
                  const {pages,status,regions}=q.search.result();
                  q.scores.sort((a,b)=>b.n-a.n || a.page-b.page);
                  return {status, partial:pages.filter(i=>regions?.[i]).map(x=>x+1), pages:pages.map(x=>x+1), baseline:q.scores.slice(0,3).map(x=>x.page), zncc:q.scores.slice(0,3).map(x=>x.n)};
                });
                return {count, skipped, ms:Math.round(performance.now()-begin), results};
              } finally {cancel.abort();}
            }""",
                timeout=180000,
            )
            for q, entry in zip(images, result["results"], strict=True):
                entry.update(q)
            result["id"] = book["id"]
            rows.append(result)
            print(
                book["id"],
                "pages",
                result["count"],
                "skipped",
                len(result["skipped"]),
                "queries",
                len(images),
                "ms",
                result["ms"],
                flush=True,
            )
        assert not errors, errors
        browser.close()
    return rows


def score(root, output, cutoff):
    key = read(root / "key.json")
    docs = read(output)
    each = set(key)
    assert len(docs) > 1
    for book in docs:
        assert set(r["name"] for r in book["results"]) == each
        assert len(book["results"]) == len(each)
        for same in (True, False):
            raw = [r for r in book["results"] if (r["source"] == book["id"]) == same]

            def correct(r, field="pages", limit=3):
                return same and key[r["name"]] in r[field][:limit]

            for r in raw:
                assert {"none": 0, "single": 1, "several": 2}[r["status"]] == min(len(r["pages"]), 2)
                assert len(set(r["pages"])) == len(r["pages"]) <= 3
                assert all(1 <= v <= book["count"] for v in r["pages"] + r["baseline"])
                if same:
                    assert 1 <= key[r["name"]] <= book["count"]

            def n(f):
                return sum(int(bool(f(r))) for r in raw)

            metrics = dict(
                id=book["id"],
                task="book" if same else "other",
                n=len(raw),
                single=n(lambda r: r["status"] == "single"),
                several=n(lambda r: r["status"] == "several"),
                none=n(lambda r: not r["pages"]),
                singleWrong=n(lambda r: r["status"] == "single" and not correct(r)),
                listWrong=n(lambda r: r["pages"] and not correct(r)),
            )
            if cutoff is not None:

                def accept(r):
                    return r["zncc"] and r["zncc"][0] >= cutoff

                metrics.update(
                    cutoff=cutoff,
                    grayReported=n(accept),
                    grayWrong=n(lambda r: accept(r) and not correct(r, "baseline", 1)),
                )
            if same:
                metrics.update(
                    first=n(lambda r: correct(r, limit=1)),
                    inList=n(correct),
                    baseline=n(lambda r: correct(r, "baseline", 1)),
                    baseline3=n(lambda r: correct(r, "baseline", 3)),
                )
            print(json.dumps(metrics))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["predict", "score"])
    parser.add_argument("root", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--port", type=int, default=4179)
    parser.add_argument("--cutoff", type=float, help="optional fixed grayscale baseline cutoff when scoring")
    args = parser.parse_args()
    if args.mode == "score":
        score(args.root, args.output, args.cutoff)
        return
    if args.output.exists():
        raise FileExistsError(args.output)
    results = predict(args.root, args.port)
    with args.output.open("x", encoding="utf-8") as f:
        json.dump(results, f, indent=2)
        f.write("\n")


if __name__ == "__main__":
    main()
