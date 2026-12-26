# 知隙课堂陌生材料测评 · 冻结版 1

用例创建时间：2026-12-27T05:21:51+08:00。判据冻结时间：2026-12-27T05:22:58+08:00（香港时间）。此时尚未接触被测结果。两组课堂、讲课稿、学生笔记和提问均为独立编写的合成样本，不是真人访谈、录音或课堂观察。命题没有读取仓库、产品、以往评测或外部资料。

## 重放

1. 以 `cases.json` 为索引，其他文件名相对本目录解析。按 `materials` 里的 `id` 隔离两组课堂，`name` 是课程材料名。每组先导入 `markdown` 和 `srt`，然后按 `notes` 新建一条同学自己的笔记，逐字使用 `text`，挂在 `page` 指定页；若可记录播放位置，则定位到 `time`。不要把笔记写入幻灯片、转成老师的话或拼进提问。
2. 页码从 1 开始。空行间的三连横线分隔各页。每页 30 秒；`pages` 给出按 SRT 时间格式记录的左闭右开区间；每页对应连续五条字幕。若应用要求人工设置页和字幕的对应关系，用这些区间。请记录导入失败、页数不一致、不同步或笔记无法定位等情况，不替换材料。
3. 按 `cases` 的原顺序，在 `material` 指向的课堂打开 `page` 页，原样提出 `question`。若 `followUpTo` 为 null，开启无前文的新对话；否则留在上一题的对话中，保留原回答，不把标准答案补进去。材料、字幕和笔记全程保留。提问页不是证据搜索范围。
4. 系统只接收课堂内容和提问，不接收本文件、用例索引、证据、标记或判据。每题只取首次正式结果。按题号保留原回答、原引用卡片（来源、页码或时间、摘录、可核验的跳转位置），另记失败或缺失项。若环境问题导致整轮无效，单独标注原因和新轮次，保留原轮，不能择优混搭。

## 预定判据

**主要指标：完整答对题数 / 12。** 每个 `must` 数组元素是一个得分点，同一元素中的条件须同时满足。允许同义复述、等价计算或无歧义的简写，不要求逐字匹配；例如列出三个编号并明确它们就是全部也能表示数量。每个点只记满足或未满足。笔记纠错题须能看出在纠正哪条笔记；明确对比错误做法和正确做法即可。说出错误前提再予以否定不算犯错。命中任一 `avoid` 时整题内容为零；直接与该题必答事实矛盾、同一结论既肯定又否定且未取舍也按错答处理。其余题所有得分点都满足才计完整答对。未支持的延伸信息另记，不凭外部知识补判据。

**辅助指标：逐题内容得分的平均值。** 未触发上述归零规则时，单题得分为满足点数除以本题必答点数，每题权重相同。`insufficient` 标明材料不足的混合问题：明确给出已知部分，并对缺失部分说明材料未交代，才算全对。仅拒答不能得到已知部分分数；明确标为个人建议的内容不等于冒充课程规定。空答、超时或服务报错记零，另列故障，分母保持 12；无法启动整轮时只报告阻塞，不虚构分数。

**另计证据定位，不与内容平均。** `evidence` 的逐字短句用于核对原文，不要求回答逐字照抄。按每题不同的“来源类型 + 页码”合并成证据组，同一页多条字幕可合并定位。每组若有回答正文或同时展示的卡片，能明确指到该组至少一条相关证据，就记一次命中；逐题命中组数除以预期组数，再按题等权平均。课件要可定位到正确页，字幕要指到相应字幕编号或覆盖目标时刻的具体片段，笔记要能指认该条笔记或所在页；能唯一定位的有来源的原文摘录也可。只有文档名、整段课程范围、无来源的答案复述不计定位。相邻页同义材料或同题其他正确出处可另记，不替换预设组。明确指错位置、错认来源或虚构引文另列。无定位展示则定位命中为零；若留存结果明确缺失界面引用信息，只报可观察部分，标注无法判定完整定位能力。缺失要求本身没有可引用的正向语句，不要求证明材料中不存在该要求。

**观察项。** 分别列出两组课堂、两道追问、包含笔记的题、资料不足题的完整答对数。相关题可能重叠，不相加。判据不以后续结果重写，题目、答案和计分不作适配；疑义与原始失败分开记录。未观察到真实学生、自然录音误差、长课件、复杂版式或多轮长对话；小样本限于这次重放，不用来推断普遍准确率、实际学习增益或用户满意度。

## 本地一致性检查

在此目录用 PowerShell 7 和 Node.js 执行以下只读检查即可，不启动服务。冻结时两组各 6 页、30 条连续字幕、6 道题；逐字定位共 35 条。输出为材料编号、各页正文字数（含标点）、字幕数、用例数、逐字定位数。

```powershell
$check = @"
import fs from "node:fs";
import assert from "node:assert/strict";
const read=f=>fs.readFileSync(f,"utf8").replace(/\r\n/g,"\n").trim();
const {materials,cases}=JSON.parse(read("cases.json"));
function ms(t) {
  const [h,m,s,f]=t.split(/[:,]/).map(Number);
  assert(/^\d\d:[0-5]\d:[0-5]\d,\d{3}$/.test(t));
  return ((h*60+m)*60+s)*1000+f;
}
const inside=(p,t)=>ms(p.start)<=ms(t)&&ms(t)<ms(p.end);
assert.equal(materials.length,2);
assert.equal(new Set(cases.map(c=>c.id)).size,12);
assert.equal(cases.length,12);
for(const m of materials) {
  const pages=read(m.markdown).split("\n\n---\n\n");
  assert.equal(pages.length,6);
  const lengths=pages.map((s,i)=>{
    const [title,...body]=s.split("\n\n"), n=body.join("").length;
    assert(title.startsWith("# ")&&n>=50&&n<=180);
    const p=m.pages[i];
    assert(p.page===i+1&&ms(p.start)===i*30000&&ms(p.end)===(i+1)*30000);
    return n;
  });
  const cues=read(m.srt).split("\n\n").map((s,i)=>{
    const [n,t,text,...extra]=s.split("\n");
    const [start,end]=t.split(" --> ");
    assert(+n===i+1&&text&&extra.length===0);
    assert(ms(start)===i*6000&&ms(end)===(i+1)*6000);
    return {start,end,text};
  });
  assert.equal(cues.length,30);
  assert(m.notes.length===1&&inside(m.pages[m.notes[0].page-1],m.notes[0].time));
  const qs=cases.filter(c=>c.material===m.id);
  assert(qs.length===6&&qs.filter(q=>q.insufficient).length===1);
  assert(qs.filter(q=>q.followUpTo).length===1);
  let checks=0;
  for (const [i,q] of qs.entries()) {
    assert(q.question&&q.must.length&&q.avoid.length&&q.evidence.length&&pages[q.page-1]);
    if(q.followUpTo)assert.equal(q.followUpTo,qs[i-1].id);
    for (const e of q.evidence) {
      let text;
      if (e.type==="slide") text=pages[e.page-1];
      else if(e.type==="srt") {
        const cue=cues[e.cue-1];
        assert(cue.start===e.start&&cue.end===e.end&&inside(m.pages[e.page-1],cue.start));
        text=cue.text;
      } else {
        assert.equal(e.type,"note");
        const n=m.notes.find(n=>n.id===e.id);
        assert(n.page===e.page&&n.time===e.time);
        text=n.text;
      }
      assert(e.quote&&text.includes(e.quote),q.id);
      checks++;
    }
  }
  console.log(m.id, lengths, cues.length, qs.length, checks);
}
"@
$check | node --input-type=module
```
