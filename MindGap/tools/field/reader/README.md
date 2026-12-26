# 同材阅读器

用浏览器打开单个 HTML 即可离线阅读。从第 1 页、00:00 暂停开始；交给下一位前点「重置」。课件与音频独立，翻页不改变播放位置，播放也不翻页。点击任一句字幕，从该句的 SRT 起点播放合成音频。

- 用目录或左右键翻页。按 `/` 或 `Ctrl+F`（Mac 为 `⌘F`）搜索，按回车或 `Shift+回车` 前后定位，`Esc` 清空。按字面匹配，英文不分大小写；先查课件，再查字幕。
- 手动滚动字幕或定位到字幕搜索结果时，暂停「跟随播放」，便于对照。点字幕或打开该开关即可恢复。可拖动波形、前后跳 5 秒、切换倍速。

在 `MindGap` 目录运行：

```powershell
py -B -X utf8 tools/field/reader/build.py --output ../.work/field-reader/同材阅读器.html
py -B -X utf8 tools/field/reader/smoke.py ../.work/field-reader/同材阅读器.html --output ../.work/field-reader/check
```

生成仅需 Python 标准库。材料固定为 `release/演示材料/数据库系统·聚合与分组` 的 MD、SRT 和 WAV；文件缺失时先按[演示材料说明](../../demo/README.md)生成。阅读器不接入模型、不联网、不保存搜索词或进度。验收使用 Python Playwright 和独立 Chrome，断网打开本地文件，核对课件全文、全部字幕及毫秒时间、WAV 原始字节，再操作电脑和手机布局。验收命令的 `--output` 可省略以跳过截图。
