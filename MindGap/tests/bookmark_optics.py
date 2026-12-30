"""Optical regression with the synthetic bookmark from tools/listen/build.mjs.

Exercise the shipped offline worker. No device camera, network, private data,
or QR text goes into the report. Live capture is tested by listen_smoke.py.
"""

import argparse
import json
import re
from pathlib import Path

from playwright.sync_api import sync_playwright
from pwa_upgrade import SCOPE, Build, local_site, wait_for_control

CASES = """async ({path,image,expected})=>{
    const worker=new Worker(new URL(path,document.baseURI),{type:'module'});
    const tile=new Image();
    tile.src=image;
    const canvas=document.createElement('canvas'),middle=document.createElement('canvas');
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const zoom=middle.getContext('2d',{willReadFrequently:true});
    function read(context,still=false){
        const {width,height}=context.canvas;
        const data=context.getImageData(0,0,width,height);
        return new Promise((ok,fail)=>{
            const timer=setTimeout(()=>fail(Error('decoder timed out')),5000);
            worker.onerror=()=>{clearTimeout(timer);fail(Error('worker failed'))};
            worker.onmessage=({data})=>{
                clearTimeout(timer);
                if(data && data!==expected)fail(Error('unexpected payload'));
                else ok(!!data);
            };
            worker.postMessage(still?{picture:data}:data,[data.data.buffer]);
        });
    }
    try{
        await tile.decode();
        canvas.width=tile.width;
        canvas.height=tile.height;
        ctx.drawImage(tile,0,0);
        if(!await read(ctx,true))throw Error('original image failed');
        canvas.width=canvas.height=middle.width=middle.height=720;
        const rows=[];
        for(const width of [130,180,230,288,360,540]){
            for(const [mode,filter,tilt] of [
                ['clear','none',0],
                ['dim','contrast(.38) brightness(.86)',0],
                ['soft','blur(0.9px)',0],
                ['tilt','none',.25],
                ['mixed','contrast(.7) brightness(.8) blur(0.6px)',.18]
            ]){
                for(const angle of [-14,0,8,23]){
                    ctx.fillStyle='#dadce9';
                    ctx.fillRect(0,0,720,720);
                    ctx.save();
                    ctx.translate(360,360);
                    ctx.rotate(angle*Math.PI/180);
                    ctx.transform(1-tilt*.65,.03*tilt,tilt,1,0,0);
                    ctx.filter=filter;
                    ctx.imageSmoothingQuality='high';
                    ctx.drawImage(tile,-width/2,-width/2,width,width);
                    ctx.restore();
                    // Same two fields of view as the first two samples in
                    // camera.ts, keeping the frame fixed for comparison.
                    let result='whole';
                    if(!await read(ctx)){
                        zoom.drawImage(canvas,180,180,360,360,0,0,720,720);
                        result=await read(zoom)?'centre':'miss';
                    }
                    rows.push({width,mode,angle,result});
                }
            }
        }
        for(let i=0;i<6;i++){
            ctx.fillStyle=['white','black','#777','#bbb','#ccc','#eee'][i];
            ctx.fillRect(0,0,720,720);
            if(i>1){
                ctx.fillStyle='#333';
                for(let j=0;j<720;j+=i*2)ctx.fillRect(j,0,i,720);
            }
            if(await read(ctx,true))throw Error('non-code read as a bookmark');
        }
        return rows;
    }finally{
        worker.terminate();
    }
}"""


def verify(build, html, args):
    # Parse only our local sample. Do not run the contents of an input HTML file.
    image = re.search(r'<img id="book" src="(data:image/png;base64,[a-zA-Z0-9+/=]+)"', html)
    code = re.search(r'<textarea id="token"[^>]*>(MG-EAR1\.[0-9A-V]{342})</textarea>', html)
    assert image and code, "Build the listening experiment first"
    (worker,) = [
        p for p in build.files if p.startswith("assets/frame.worker-") and p.endswith(".js")
    ]
    with local_site(build) as site, sync_playwright() as w:
        browser = w.chromium.launch(channel=args.channel)
        try:
            p = browser.new_page(viewport={"width": 390, "height": 844}, locale="zh-CN")
            errors = []
            p.on("pageerror", lambda problem: errors.append(str(problem)))
            p.goto(f"http://127.0.0.1:{site.server_port}{SCOPE}")
            wait_for_control(p)
            p.context.set_offline(True)
            rows = p.evaluate(CASES, {"path": worker, "image": image[1], "expected": code[1]})
            assert not errors, errors
        finally:
            browser.close()
    assert len(rows) == 120
    if args.output:
        args.output.mkdir(exist_ok=True, parents=True)
        report = {"release": build.release, "channel": args.channel, "samples": rows}
        (args.output / "samples.json").write_text(json.dumps(report, indent=2), encoding="utf8")
    # Tiny defocused codes may be unreadable. No guessing. Count those, and
    # require all large, clear and dim cases on this deterministic chart.
    for width in sorted({row["width"] for row in rows}):
        samples = [row["result"] for row in rows if row["width"] == width]
        print(width, "px", {k: samples.count(k) for k in ("whole", "centre", "miss")})
    failures = [
        row
        for row in rows
        if row["result"] == "miss" and row["width"] >= 288 and row["mode"] in ("clear", "dim")
    ]
    assert not failures, failures
    matched = sum(row["result"] != "miss" for row in rows)
    print(
        "PASS",
        args.channel,
        build.release,
        matched,
        "of",
        len(rows),
        "no false reads, six blanks or patterns refused",
    )


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    version = json.loads((root / "package.json").read_bytes())["version"]
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--build", type=Path, default=root / "dist")
    cli.add_argument("--output", type=Path)
    cli.add_argument("--channel", choices=["chrome", "msedge"], default="chrome")
    args = cli.parse_args()
    sample = root.parent / "release" / f"知隙-以声定位-{version}.html"
    verify(Build(args.build, version), sample.read_text("utf8"), args)
