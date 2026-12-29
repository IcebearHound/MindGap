# 数字、范围与操作阶段

一段登记示例写着「同一读者一天借两本不同的书，表里就写两行」。这能说明每位读者同时最多借几本书吗？这类题要求指出材料缺了什么，不能把一个相关数字附在答案后面。

## 试题和解读

- 第一组 [18 题](inputs/cases.json)配《小册子排印》《校园电台实训》《图书角借阅统计》。固定题面文件的 SHA-256 为 `243cc901e0a655902b698226aa0599dceb35ba02742c10b292d3afddd8646b89`。
- 追加 [12 题](transfer/cases.json)配《工作坊报名》《社团器材领用》，更换措辞、计数对象和场景。固定题面文件的 SHA-256 为 `66b6be05a77cb90a3feefa0d24bc61f2101a3d66e611b641ff47ea501f1c9ba0`。
- 摘要按仓库中的 LF 文件计算。两组都是为测试制作的材料，题目和预期在各轮修正前写入，调试期间可见。成绩不代表学生试用、独立盲测或开放域问答的准确率。

## 重跑

在 MindGap 目录构建客户端，使用安装了 Playwright 的 Python 和本机 Chrome。每次选择新的输出目录。

```powershell
npm run build
node --test tests/evidence-scope.test.mts
py -B -X utf8 tests/scope/run.py --build dist --output ../.work/scope-check
py -B -X utf8 tests/originals_smoke.py --build dist --output ../.work/originals-check
```

脚本在本机临时地址打开构建产物，通过真实界面提问，逐一打开引用。每个有依据的题目都须命中预期片段、跳到正确位置并高亮原文。缺项题须显示「资料不足」，没有引文。随后逐题读记录中的回答，按 `must` 和 `avoid` 核对意思。落点通过并不能保证解答正确。

要连同三组历史题复测并生成离线对照页，按[问答实测](../../tools/qa-gallery/README.md)使用 [qa_capture.py](../qa_capture.py)。
