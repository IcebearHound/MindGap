# 哪张幻灯片出现在画面里？

两场未用于调参的讲座、18 张放映画面。[冻结的客户端实现](https://github.com/IcebearHound/MindGap/commit/bd1776643b1717db0283b71e4aef81e64b099ae3)给出 14 个单页、2 组双页，真页都排在首位；另 2 张没给候选。给它另一场的整份课件，18 次都没有推荐。**最简单的灰度相关强取首位在同课件上反而找全了 18 张**，但面对另一讲座也每次都报了一页。

这里测的是公开录播中裁出的投影区域，不是手机实拍。测量不包括找四角、镜头景深、斜拍、反光、手抖和教室遮挡。并未据此测量学生学习效果或真实课堂准确率。

## 首次结果

| 组别和方法 | 同课件张数 | 只给一页且正确 | 只给一页且错误 | 给多页、含真页 | 没给候选 | 首位正确 | 不是这份课件却推荐了页码 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 开发 · 灰度首位 | 14 | 13 | 1 | 0 | 0 | 13 | 14/14 |
| 开发 · 灰度 ≥ 0.42 | 14 | 12 | 0 | 0 | 2 | 12 | 0/14 |
| 开发 · 客户端 | 14 | 13 | 0 | 0 | 1 | 13 | 0/14 |
| 留出 · 灰度首位 | 18 | 18 | 0 | 0 | 0 | 18 | 18/18 |
| 留出 · 灰度 ≥ 0.42 | 18 | 14 | 0 | 0 | 4 | 14 | 0/18 |
| 留出 · 客户端 | 18 | 14 | 0 | 2 | 2 | 16 | 0/18 |

- **同一份输入。** 每张图都分别与两份完整 PDF 比对。图片和课件页在同一浏览器中按同一方式缩成 160 × 120，无 OCR、字幕、文件名或放映时刻特征。开发组两份 PDF 各 10 页，留出组为 35 页与 19 页，均无跳过页。两组的灰度前三覆盖数分别为 13、18。表里的异课件误荐按整份文档判断；不同文档里页码恰好相同也不算找对。
- **灰度对照。** 用同一批像素算灰度的去均值归一化互相关（ZNCC），并列取物理页号较小者。主对照始终给出一页。为拆开「会不会拒绝」和「排序好不好」，在看留出组前增设固定阈值对照：只看开发组 14 次异课件和 1 次同课件首位错误，最高相关为 0.414339，取 0.01 网格上严格大于它的最小阈值 0.42。
- **局限。** 留出组同课件灰度首位的最小值约 0.306，异课件的最大值约 0.274。事后选在两者中间的阈值就能把这批样本分开，这不是可用于选参的独立证据。不能据此宣布复杂方法普遍胜出。留出组的 16 张全部走整页路径，局部路径只在开发组 B 第 6 页用到一次；局部标框另用[合成图示](../visual-pages.test.mts)和[半页投影](../ring/photo.py)验证。
- **应当让用户看见什么。** 留出 A 的 P10 是大块纯色的章节封面，P13 的正文区只有一行短代码，均未给候选。留出 B 的 P11、P12 是逐步展开、版式接近的两页；比对 P11 得到 [11,12]，比对 P12 得到 [12,11]。所以结果页保留相似页切换与原页核对，用户明确选择并保存后才写入笔记。

## 取样与来源

在做画面检索前已对放映变化做过两轮独立人工标注。取原有连续页段中每个区间的中点，使用距离中点最近的实际视频时间戳（等距取早帧）。最后一项只是上一段的右边界。无论停留长短、内容是否重复或文字是否稀少，都保留。按录播中的实际投影版式裁去边框、摄像区域等，不增强、不拼接。每张图的起止毫秒、实际 PTS、从零开始的帧号，以及相对 1920 × 1080 源帧左上角的裁框像素，见[开发组采样表](dev/capture.csv)和[留出组采样表](check/capture.csv)。

| 组别 | 讲者与主办方材料页（含原始附件、录像） | 样本对应的 PDF 物理页 |
| --- | --- | --- |
| 开发 A | Francesco Pham · [Bringing Oniro to Mobile](https://archive.fosdem.org/2025/schedule/event/fosdem-2025-4684-bringing-oniro-to-mobile-challenges-in-hardware-enablement/) | 3–9 |
| 开发 B | Christian Weissmann · [CitrineOS](https://archive.fosdem.org/2025/schedule/event/fosdem-2025-5019-citrineos-one-year-of-progress-of-a-charge-station-management-system/) | 3–9 |
| 留出 A | Femke Weijsenfeld · [Hedy](https://archive.fosdem.org/2026/schedule/event/QVRM9K-hedy-gradual-programming/) | 6–16 |
| 留出 B | Arne Baeyens · [Vehicle Dynamics Sim](https://archive.fosdem.org/2026/schedule/event/QXGHRL-vehicle-dynamics-sim/) | 7–13 |

录像由 FOSDEM 录制，源文件标示 CC BY，详见 [FOSDEM 录像目录](https://video.fosdem.org/2026/ud6215/)；课件与其中第三方内容归各权利人。这里只保留测量数据、链接和复验方法，不附外部录像、截图或 PDF，应用和 Pages 中的演示图来自自制的[循环队列课件](../ring/projection.html)。

## 复算和重新测量

在 `MindGap` 目录复算已有记录，不需要外部材料：

```powershell
py -B -X utf8 tests/visual_placement.py score tests/projection/dev tests/projection/dev/predictions.json --cutoff 0.42
py -B -X utf8 tests/visual_placement.py score tests/projection/check tests/projection/check/predictions.json --cutoff 0.42
```

原始记录按被检索的 PDF 分组。每条结果的 `source` 是图片所属场次，`pages` 是返回的物理页号，`partial` 是其中显示局部标框的页，`baseline` 与 `zncc` 保留灰度前三和相关值。`ms` 只记录批量比对部分，包含渲染与灰度基线，不是手机单次操作耗时。

如需重新跑图像，另建本机文件夹，放入同组 `inputs.json`、两份有权使用的原始 PDF（按 A.pdf、B.pdf 命名）及按 `capture.csv` 从主办方 AV1/WebM 版本无损裁出的 PNG。先在隔离的本机 Vite 开发站点上预测；脚本禁止额外的 HTTP 请求，拒绝覆盖既有结果。预测完成后再用该组 `key.json` 计分。首次测量时只用开发组做联调，留出组预测落盘后才查看其画面、键表和逐帧记录。此后再跑同组应称回归验证。

```powershell
py -B -X utf8 tests/visual_placement.py predict PATH_TO_INPUTS fresh.json --port 4177
py -B -X utf8 tests/visual_placement.py score tests/projection/check fresh.json --cutoff 0.42
```
