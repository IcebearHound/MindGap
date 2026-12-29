import{i as e}from"./rolldown-runtime-COiEfhsA.js";import{t}from"./react-CWZSz_zr.js";import{Hi as n,Ji as r,Ui as i,bn as a,h as o,ir as s,m as c,mi as l,yi as u}from"./index-CMRM0Yfy.js";import{h as d,o as f,r as p,w as m}from"./vault-Cx5_oDKR.js";import{m as h,p as g}from"./model-DBl7YOO-.js";import{C as _}from"./time-D1CvLIRB.js";import{g as v,j as y,l as b}from"./common-Bnrb09lw.js";import{t as x}from"./jsx-runtime-DePvh3-m.js";var S=e(t(),1),C=new URL(`queue-lesson-Fn3qba6d.pdf`,import.meta.url).href,w=new URL(`queue-projection-veLswQJ1.png`,import.meta.url).href,T=new URL(`queue-chalk-C_VAr_gR.jpg`,import.meta.url).href,E=`1
00:00:00,000 --> 00:00:10,000
循环缓冲区用八个格子，预留一个空格。

2
00:00:10,000 --> 00:00:13,000
判断题的投影有笔误，改一下。

3
00:00:13,000 --> 00:00:16,000
front 改为一，rear 还是零。

4
00:00:16,000 --> 00:00:20,000
按更正后的指针判断队列状态。

5
00:00:20,000 --> 00:00:22,000
看板书上等待打印的任务。

6
00:00:22,000 --> 00:00:25,000
第一步：R3 入队。

7
00:00:25,000 --> 00:00:28,000
第二步：R1 出队。

8
00:00:28,000 --> 00:00:30,000
第三步：入队 R4。
`,D=x();async function O(e,t,n,r){let i=await fetch(e,{signal:r});if(!i.ok)throw Error(`练习材料暂时无法打开，请确认已下载完整应用。`);return new File([await i.blob()],t,{type:n})}async function k(e,t){let[r,i,v]=await Promise.all([O(C,`缓冲区·图解.pdf`,`application/pdf`,t),O(w,`投影局部.png`,`image/png`,t),O(T,`斜拍黑板.jpg`,`image/jpeg`,t)]),x=new File([E],`缓冲区.srt`,{type:`text/plain`}),[S,k]=await Promise.all([s(r,{signal:t,onProgress:e}),m.readTranscript(x)]);t.throwIfAborted();let j=o(S.slides,{caption:{file:x,cues:k}});async function M(e){if(u())throw Error(`请先保存本次录音，再新建练习。`);let t=h(`数据结构`,`图解练习 · 打印机的循环缓冲区`,S.slides,`jade`,_()),n=g(r,r.name,`deck`);t.deck=n.id,t.files.push(n),t.terms=S.terms;let o=p(),s=c(o,t,new Map([[n.id,r]]),j);await d(o,s.next,s.files,[]);let m=e.get(`capture`)===`board`;l(t.id,{tab:`notes`,page:+!!m});let y=f(t.id);a(y,m?v:i,!1,{page:y.page,time:y.pos})}return()=>y(`找回老师的更正`,(0,D.jsxs)(b,{className:`projection-example`,icon:n,label:`新建练习并打开照片`,onSubmit:M,children:[(0,D.jsx)(A,{}),(0,D.jsxs)(`small`,{className:`sub`,children:[`每次新建都会在课程中添加一节练习（`,S.slides.length,` 页图解、`,k.length,` `,`句模拟字幕，无录音）。照片由你确认后才保存。`]})]}))}function A(){let[e,t]=(0,S.useState)(`projection`),n=e===`board`;return(0,D.jsxs)(D.Fragment,{children:[(0,D.jsx)(`input`,{type:`hidden`,name:`capture`,value:e}),(0,D.jsx)(v,{label:`练习照片`,value:e,onChange:t,options:[{id:`projection`,icon:r,label:`半张投影`},{id:`board`,icon:i,label:`斜拍黑板`}]}),(0,D.jsxs)(`div`,{className:`projection-question`+(n?` with-board`:``),children:[(0,D.jsx)(`img`,{src:n?T:w,alt:n?`教室斜拍示意图：黑板旁贴着校内通知`:`投影局部：front 和 rear 都指向零号格`}),(0,D.jsxs)(`div`,{children:[(0,D.jsx)(`small`,{children:n?`课堂板书 · 合成照片`:`循环队列 · 图解练习`}),(0,D.jsx)(`h3`,{children:n?(0,D.jsxs)(D.Fragment,{children:[`从侧面拍的板书，`,(0,D.jsx)(`br`,{}),`能把通知排除吗？`]}):(0,D.jsxs)(D.Fragment,{children:[`投影上两个指针都在 0。`,(0,D.jsx)(`br`,{}),`老师后来改了哪一个？`]})})]})]}),(0,D.jsx)(`ol`,{children:n?(0,D.jsxs)(D.Fragment,{children:[(0,D.jsx)(`li`,{children:`等板面自动拉正。点照片，切到「原图选区」，看通知是否在框外。`}),(0,D.jsx)(`li`,{children:`核对板书文字。若未自动识字，点「识别图中文字」。`}),(0,D.jsx)(`li`,{children:`点引文或「对齐讲解」，找出老师更正指针的那一句。`})]}):(0,D.jsxs)(D.Fragment,{children:[(0,D.jsx)(`li`,{children:`知隙会自动找页。点「核对 P2」或「按画面找页」，对照标框再固定页码。`}),(0,D.jsx)(`li`,{children:`点「对齐讲解」，找到改口的那句话，选好时刻再保存笔记。`}),(0,D.jsx)(`li`,{children:`试着问 AI：「看投影判断题，改过以后队空还是队满？」`})]})})]})}export{k as prepare};