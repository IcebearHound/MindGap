import{i as e}from"./rolldown-runtime-COiEfhsA.js";import{n as t,t as n}from"./jsx-runtime-BvYpr7yH.js";import{A as r,B as i,D as a,F as o,G as s,I as c,K as l,M as u,O as d,P as f,R as p,V as m,k as h,l as g,n as _,o as v,q as y,t as b,z as x}from"./index-DtJjN-cU.js";var S=e(t(),1),C=new URL(`queue-lesson-Fn3qba6d.pdf`,import.meta.url).href,w=new URL(`queue-projection-veLswQJ1.png`,import.meta.url).href,T=new URL(`queue-chalk-C_VAr_gR.jpg`,import.meta.url).href,E=`1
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
`,D=n();async function O(e,t,n,r){let i=await fetch(e,{signal:r});if(!i.ok)throw Error(`练习材料暂时无法打开，请确认已下载完整应用。`);return new File([await i.blob()],t,{type:n})}async function k(e,t){let[n,l,d]=await Promise.all([O(C,`缓冲区·图解.pdf`,`application/pdf`,t),O(w,`投影局部.png`,`image/png`,t),O(T,`斜拍黑板.jpg`,`image/jpeg`,t)]),y=new File([E],`缓冲区.srt`,{type:`text/plain`}),[S,k]=await Promise.all([g(n,{signal:t,onProgress:e}),x.readTranscript(y)]);t.throwIfAborted();let j=_(S.slides,{caption:{file:y,cues:k}});async function M(e){if(r())throw Error(`请先保存本次录音，再新建练习。`);let t=m(`数据结构`,`图解练习 · 打印机的循环缓冲区`,S.slides,`jade`,p()),a=i(n,n.name,`deck`);t.deck=a.id,t.files.push(a),t.terms=S.terms;let s=f(),u=b(s,t,new Map([[a.id,n]]),j);await c(s,u.next,u.files,[]);let g=e.get(`capture`)===`board`;h(t.id,{tab:`notes`,page:+!!g});let _=o(t.id);v(_,g?d:l,!1,{page:_.page,time:_.pos})}return()=>u(`找回老师的更正`,(0,D.jsxs)(a,{className:`projection-example`,icon:s,label:`新建练习并打开照片`,onSubmit:M,children:[(0,D.jsx)(A,{}),(0,D.jsxs)(`small`,{className:`sub`,children:[`每次新建都会在课程中添加一节练习（`,S.slides.length,` 页图解、`,k.length,` `,`句模拟字幕，无录音）。照片由你确认后才保存。`]})]}))}function A(){let[e,t]=(0,S.useState)(`projection`),n=e===`board`;return(0,D.jsxs)(D.Fragment,{children:[(0,D.jsx)(`input`,{type:`hidden`,name:`capture`,value:e}),(0,D.jsx)(d,{label:`练习照片`,value:e,onChange:t,options:[{id:`projection`,icon:y,label:`半张投影`},{id:`board`,icon:l,label:`斜拍黑板`}]}),(0,D.jsxs)(`div`,{className:`projection-question`+(n?` with-board`:``),children:[(0,D.jsx)(`img`,{src:n?T:w,alt:n?`教室斜拍示意图：黑板旁贴着校内通知`:`投影局部：front 和 rear 都指向零号格`}),(0,D.jsxs)(`div`,{children:[(0,D.jsx)(`small`,{children:n?`课堂板书 · 合成照片`:`循环队列 · 图解练习`}),(0,D.jsx)(`h3`,{children:n?(0,D.jsxs)(D.Fragment,{children:[`从侧面拍的板书，`,(0,D.jsx)(`br`,{}),`能把通知排除吗？`]}):(0,D.jsxs)(D.Fragment,{children:[`投影上两个指针都在 0。`,(0,D.jsx)(`br`,{}),`老师后来改了哪一个？`]})})]})]}),(0,D.jsx)(`ol`,{children:n?(0,D.jsxs)(D.Fragment,{children:[(0,D.jsx)(`li`,{children:`等板面自动拉正。点照片，切到「原图选区」，看通知是否在框外。`}),(0,D.jsx)(`li`,{children:`核对板书文字。若未自动识字，点「识别图中文字」。`}),(0,D.jsx)(`li`,{children:`点引文或「对齐讲解」，找出老师更正指针的那一句。`})]}):(0,D.jsxs)(D.Fragment,{children:[(0,D.jsx)(`li`,{children:`知隙会自动找页。点「核对 P2」或「按画面找页」，对照标框再固定页码。`}),(0,D.jsx)(`li`,{children:`点「对齐讲解」，找到改口的那句话，选好时刻再保存笔记。`}),(0,D.jsx)(`li`,{children:`试着问 AI：「看投影判断题，改过以后队空还是队满？」`})]})})]})}export{k as prepare};