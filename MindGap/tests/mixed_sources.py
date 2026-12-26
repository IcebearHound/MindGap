"""Run with Vite dev. Tests retrieval on interleaved synthetic pages, not answer accuracy."""
import argparse
import json
from pathlib import Path

from playwright.sync_api import sync_playwright


def fixtures():
    material, cases = {}, []
    for group in ("trial", "holdout", "fieldcheck"):
        root = Path(__file__).resolve().parent / group / "inputs"
        for case in json.loads((root / "cases.json").read_text(encoding="utf-8")):
            name = case["course"]
            if name not in material:
                material[name] = (root / (name + ".md")).read_text(encoding="utf-8")
            cases.append(dict(case, group=group, offset=list(material).index(name)))
    assert len(cases) == 72 and len(material) == 12
    return list(material.values()), cases


RUN = """async ([material,cases]) => {
  const {newLesson,defaults,blank,parsePackage} = await import('/src/core/model.ts');
  const {plain} = await import('/src/reader/plain.ts');
  const {teach} = await import('/src/intelligence/coach.ts');
  const {claimLinks} = await import('/src/ui/claimLinks.ts');
  const decks = await Promise.all(material.map(async text=>
    (await plain(new File([text], '示例.md', {type:'text/markdown'}))).slides));
  if(!decks.every(g=>g.length===3)) throw Error('资料页数发生变化');
  const slides=[0,1,2].flatMap(i=>decks.map(g=>g[i]));
  const lesson = newLesson('公选课','综合复习',slides,'iris','2026-12-26');
  async function ask(l,question){
    const {turn,warning}=await teach({l,page:0,time:0,question,prefs:defaults});
    if(warning)throw Error(warning);
    return turn;
  }
  const missed=[];
  for(const c of cases){
    const t=await ask(lesson,c.question);
    const ok = c.evidence.length ? !t.mode.startsWith('资料不足') && c.evidence.every(([p,q])=>
      t.refs.some(r=>r.page===(p-1)*decks.length+c.offset && r.quote.includes(q)))
      : t.mode.startsWith('资料不足') && t.refs.length===0;
    if (!ok) missed.push(c.group+'/'+c.id);
  }

  // Put identical old questions and AI rewrites before the actual facts.
  const repeated='看展时从哪扇门进？', question=repeated+'参观完了把耳机还到哪里？';
  const noisy=Array.from({length:24},(_,i)=>({
    title:'看展须知 '+(i+1),text:repeated+'校园艺术节分组讨论作业之'+(i+1)+'。'
  }));
  noisy[0].text='今天去看展。';
  noisy[13].text='看展时请从北门进入展馆。';
  noisy[22].text='参观完了要把耳机交还到门口的服务台。';
  const trip=newLesson('公选课','参观交流',noisy,'iris','2026-12-26');
  trip.cues=[{start:17,end:21,text:'看展时请从南门进入。',origin:'import'}];
  trip.anchors=Object.fromEntries(noisy.map((_,i)=>[i,i*60]));
  const meta={time:0,updated:1,created:'2026-12-26',star:false};
  trip.notes=Array.from({length:8},(_,i)=>({...meta,id:'q-'+i,type:i%2?'ai':'question',
    text:question+'旧答案第'+i+'题：从东门进入。',pinnedPage:i}));
  trip.notes.push({...meta,id:'n',type:'note',text:'看展时请从西门进入。',pinnedPage:15,time:914});
  const l=parsePackage({...blank(),lessons:[trip],active:trip.id}).lessons[0];
  const t=await ask(l,question);
  const source=(t)=>t.refs.map(s=>[s.kind,s.page+1,s.note||null,s.time]);
  const separate=[];
  for(const prefix of ['课件上','老师的原话里','笔记里']) {
    const r=await ask(l,prefix+repeated);
    separate.push([r.answer, source(r)]);
  }
  const missing=[];
  for (const [title,q] of [
    ['校园新闻写作','这节校园新闻写作课考试能带书吗？'],
    ['校园新闻写作','写完消息以后要交给谁审核？'],
    ['咖啡店里的微观经济学','我打算开咖啡店，有推荐的咖啡豆吗？'],
    ['社团海报的版式设计','海报上主标题用什么颜色合适？']
  ]){
    const i=cases.find(c=>c.course===title).offset;
    const r=await ask(newLesson(title,'核对原句',decks[i],'iris','2026-12-26'),q);
    if(!r.mode.startsWith('资料不足')||r.refs.length) missing.push(q);
  }
  return {missed,missing, mode:t.mode, answer:t.answer, source:source(t), separate,
    linked:claimLinks(t)?.complete};
}"""


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--port", type=int, default=5194)
    args = cli.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page()
        page.goto(f"http://127.0.0.1:{args.port}/")
        result = page.evaluate(RUN, fixtures())
        browser.close()
    assert not result["missed"], result["missed"]
    assert not result["missing"], result["missing"]
    assert result["mode"].startswith("出处对照") and result["linked"], result
    assert "东门" not in result["answer"] and "服务台" in result["answer"], result
    sources = [["课件", 14, None, 780], ["转写", 1, None, 17], ["笔记", 16, "n", 914]]
    assert result["source"] == sources + [["课件", 23, None, 1320]], result
    for i, (answer, refs) in enumerate(result["separate"]):
        assert refs == [sources[i]] and "北南西"[i] + "门" in answer, (answer, refs)
    print("36 pages: 61 required source sets, 11 gaps; 4 related distractors rejected.")
    print("24 pages: 4 precise links, all 3 source-specific follow-ups, no AI note as evidence.")


if __name__ == "__main__":
    main()
