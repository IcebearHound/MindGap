# 离线使用指南

`release/使用指南.html` 内含公开网页入口、二十二张示例截图和全部二十份演示材料，单独复制即可打开。只在选择打开网站时需要联网。客户端安装包和可选模型在同一发布目录另放，不嵌入指南。

「试试声音书签」有两段可试听的 6.4 秒声音。构建时用 Node 24 直接加载本版[定位算法](../../studio/src/listen/acoustic.ts)，把原声、加噪片段、书签分别在原录音、掐头、重复和缺失四份音轨上查一遍，位置偏差超过 20 毫秒或结果类型不符就停止。时间轴框由检测位置生成。所有声音来自内置示例，书签二维码可在客户端中读取。指南本身保持无脚本。运行 `node tools/listen/check.mts 2700` 可复测匹配和长音轨的索引大小。

「找入口、回听、太安静」取自 `docs/screenshots/check-*.png`。构建后运行 `py -B -X utf8 tests/launch_smoke.py --output ../.work/quick` 和 `py -B -X utf8 tests/sound_check_smoke.py --output ../.work/mic`。选取 `quick-390`、`check-hear` 和 `check-quiet` 的 390 px 画面，按 `check-quick-390`、`check-hear-390`、`check-quiet-390` 保存。用合成输入和示例课，截图前检查不含个人资料。

「选句、点字、预览、核对」使用 `docs/screenshots/voice-*.png` 四张内置课程截图。需要更新时，在本版预览服务启动后运行以下命令，核对每一步都是「课程号去重」这五个字。

```powershell
py -B -X utf8 tests/voice_cue_smoke.py --port 4177 --width 390 --output ../.work/voice-cue
py -B -X utf8 tests/phrase_smoke.py --port 4177 --width 390 --output ../.work/voice-cue
```

将 `pick-390`、`reverse-390`、`preview-390`、`check-390` 依次另存为 `voice-choose-390`、`voice-pick-390`、`voice-blank-390`、`voice-check-390`。

点「离线试听第 48 秒」，先猜没选课时的两个计数，再播放两句合成讲解或读逐字稿。构建脚本按示例字幕的首尾时间从 `assets/lecture.wav` 截取音频，按实际信号强度绘制波形。指南用浏览器原生播放器，不自动播放，不含脚本。验收时会实际播放静音选段，逐字核对字幕，逐字节核对录音样本。

在 `MindGap` 目录安装依赖并完成正式构建。准备一套与产品版本一致、只含内置示例和测试材料的截图，不要使用个人账号或真实课堂。保持 `npm run preview` 运行，在另一个终端执行：

```powershell
py -B -X utf8 tests/client_smoke.py --case room --case phone --output ../.work/evidence
py -B -X utf8 tests/reteach_smoke.py --port 4177 --output ../.work/evidence
py -B -X utf8 tests/moment_smoke.py --port 4177 --output ../.work/evidence
py -B -X utf8 tests/rewind_smoke.py --port 4177 --output ../.work/evidence
py -B -X utf8 tests/lookup_smoke.py --port 4177 --output ../.work/evidence
py -B -X utf8 tests/originals_smoke.py --output ../.work/evidence
py -B -X utf8 tests/ring/photo.py --port 4177 --output ../.work/evidence
py -B -X utf8 tests/ring/board.py --port 4177 --output ../.work/evidence
py -B -X utf8 tools/demo/build.py
node tools/guide/build.mjs
py -B -X utf8 tests/guide_smoke.py --output ../.work/evidence
```

`build.mjs` 可选第一个参数覆盖截图目录。除上述七张图外，脚本仅嵌入 `test-home`、`test-mobile-class`、`test-mobile-bridge`、`desktop-comparison`、`moment-1366`、`projection-match-390`、`chalk-compare`、`chalk-read`、`chalk-message`、`rewind-390`、`custom-loop-390`、`differences-390`、`lookup-390`、`gap-bounds-390` 和 `originals-390` 十五张 PNG，不读取任意目录中的其他文件。日期取自[日程示例](../demo/README.md)，重新生成材料后要再生成指南。验收脚本在独立 Chrome 中解码网页入口及声音书签两张二维码、核对两段音频和四种剪辑结果、切换回听、选段、核对与搜索步骤，试答借阅上限并查本课原文，展开笔记对读、试选循环队列指针、切换条件核对两种分母、切换板书取景、识字和消息回看，查看两端看题与跨页研读方法、逐字节核对下载文件、检查章节跳转和不同屏宽的排版，不登录账号。
