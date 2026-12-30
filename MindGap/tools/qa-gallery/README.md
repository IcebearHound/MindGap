# 问答实测 · 离线复验

发布附件展示知隙真实的提问、回答和点击结果。可以把对照版本在 0.12.0 和 0.9.1 之间切换，左边是所选旧版，右边是本版，窄屏先显示本版。页面不联网，筛选和下载均在本机完成。

在 `MindGap` 目录操作。生成 HTML 需要 Node.js 24 和项目依赖。重新采集还需 Python 3.10+、Playwright 和本机 Chrome。

生成时会核对本机 `dist` 的构建标识和客户端中的下载标签。与采集记录及项目版本一致时，页首与答案栏会写明新版版本号。打包其他历史记录时仍显示「新版」，可用答案栏下方的构建标识核对。用键盘打开「复验说明」或「回查记录」后，可直接用方向键或 Page Down 阅读，按 Esc 返回。

## 复验一个例子

1. 打开「问答实测.html」，搜索 `scope-N18`，也可以直接打开文件的 `#scope-N18` 片段。桌面用左栏，手机打开「目录」。先读「图书角借阅统计」的登记例子，再读两版原答。一次借两本，能否推出每人同时借书的上限？
2. 点「回查记录」核对每次点击返回的页和高亮范围，点「读这页」看上下文。绿色标出当时实际高亮的内容。从「阅读讲义」或预设原句进入时，紫色标出事先指定的依据。两种颜色的含义不同。
3. 「下载讲义」导出原始 Markdown。用独立的临时浏览器环境打开知隙，在第 1 页按默认语义导学提问。每题重新开始，保留回答、引用弹窗、落页和高亮。剪贴板被禁用时可以手动复制问题。
4. 切到「回查有变化」，对照上限、对象和数量条件。切换左栏旧版本后，统计与筛选会相应重算。文字改写未必改变回查结果。

页首统计「在对应原页高亮全部预设原句的题数 / 可答题数」。忽略空白，保留标点。到达对应页、引用卡预览和对话框标记均不能替代原页高亮。材料不足题单独检查有无提示和引文。**这些统计不能衡量回答的完整性或正确率。**

## 采集五组记录

| 组名 | 目录 | 讲义 | 可答 | 材料不足 |
| --- | --- | ---: | ---: | ---: |
| trial | tests/trial/inputs | 4 | 21 | 3 |
| holdout | tests/holdout/inputs | 4 | 20 | 4 |
| fieldcheck | tests/fieldcheck/inputs | 4 | 20 | 4 |
| scope | tests/scope/inputs | 3 | 15 | 3 |
| transfer | tests/scope/transfer | 2 | 10 | 2 |

共 17 份自制讲义、102 道固定问题。每次运行 [qa_capture.py](../../tests/qa_capture.py) 只采集一种构建。脚本使用临时回环端口，在隔离浏览器上下文逐题调用现有试题脚本。用新的工作目录，已有记录不会覆盖。可加 `--suite scope` 等参数单独采一整组，不能挑单题替换结果。

两份历史构建均使用原始 Pages 发布产物。0.9.1 对应提交 `292087771131c86b9a167c1a09dffb9a8aedb057`、入口 `018fddfb1b9b60806b3a1e5e`，0.12.0 对应 `c4f2d1f68c5d914c67de54e13806b77a9985afd8`、入口 `c507920cdbcbb101f33b3be4`。先获取公开的 `gh-pages` 分支（例如 `git fetch origin gh-pages`）。下面的命令保留原文件换行和长度，若有嵌套目录，传入含 `index.html` 和 `mindgap-sw.js` 的目录。

```powershell
$work = "../.work/qa-replay"
New-Item -ItemType Directory -Path $work,"$work/v091","$work/v0120"
git -C .. -c core.autocrlf=false archive --format=tar -o .work/qa-replay/v091.tar 292087771131c86b9a167c1a09dffb9a8aedb057
git -C .. -c core.autocrlf=false archive --format=tar -o .work/qa-replay/v0120.tar c4f2d1f68c5d914c67de54e13806b77a9985afd8
tar -xf "$work/v091.tar" -C "$work/v091"
tar -xf "$work/v0120.tar" -C "$work/v0120"
py -B -X utf8 tests/qa_capture.py --build "$work/v091" --work $work --role baseline
py -B -X utf8 tests/qa_capture.py --build "$work/v0120" --work $work --role previous
py -B -X utf8 tests/qa_capture.py --build dist --work $work
```

每道题读取 `工作目录/组名/baseline|previous|current/题号.json`。旧版缺失证据时保留原始结果。本版出现缺项，请阅读实录、人工核对后再决定能否发布。原始记录和页面截图只保存在工作目录。

## 制作和验收附件

```powershell
node --test tools/qa-gallery/build.test.mjs
node tools/qa-gallery/build.mjs --work $work --all --output ../release/问答实测.html
py -B -X utf8 tests/qa_gallery_smoke.py --output "$work/check"
```

如需同时验证多个构建，可在生成和浏览器测试时都传入 `--build 生产构建目录`。显式指定时会检查实录的构建号、网页入口及客户端版本，任一不符就停止生成。浏览器测试还可加 `--channel msedge`。正式发布仍需在同版的 `dist` 中复核。

`--all` 选择五个 current 目录并启用两种历史对照。调试时也能把不同组的采集目录分别传给 `--trial`、`--holdout`、`--fieldcheck`、`--scope`、`--transfer`，加 `--previous` 读取 0.12.0。用 `--release 构建号` 可固定待审版本。题号、题面、默认引擎、构建号和引用字段都必须能核对。记录缺失、混用构建或采集出错时，生成器会在写文件前停止。

保留同版 `dist` 运行离线测试。它使用全新 Chrome 核对三个构建号、筛选结果、深链接、回查弹窗和阅读页，将 17 份下载讲义与原件逐字节对比。检查自定义文件时给测试加 `--file 文件路径`。
