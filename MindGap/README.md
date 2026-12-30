# 知隙客户端 · 0.15.0

[开始使用](../README.md) · [网页体验](https://icebearhound.github.io/MindGap/) · [互传与同步](docs/CONNECT.md) · [制作离线使用指南](tools/guide/README.md)

## 安装

从 [GitHub Releases](https://github.com/IcebearHound/MindGap/releases/latest) 下载最新版。也可以在网页端点「下载客户端」，手机在右上角头像里找这个入口。

- **电脑**：Windows 10 1809 或更新版本、x64、Microsoft Edge WebView2 Evergreen。运行 `MindGap-Windows-x64-0.15.0-Setup.exe`，或完整解压同版 ZIP 后启动 `MindGap.exe`。体验版未做发行代码签名。两种启动方式默认共用 `%LOCALAPPDATA%\MindGap\Study`；若需独立资料库，在可写目录用 `MindGap.exe --portable`，不要转发含有 `MindGapData` 的文件夹。
- **手机**：[Android 9+，WebView 110+](docs/ANDROID.md)。安装 `MindGap-Android-0.15.0.apk`，打开「知隙 MindGap」。0.12.0 至 0.14.0 可直接升级。从 0.11.0 或更早版本升级请保留旧版，先用「资料接力」备份全部，再从新版迁入。
- **网页**　首次联网打开 [GitHub Pages](https://icebearhound.github.io/MindGap/)。到「学习画像 → 安装与离线使用」按需准备。离线读 PDF、PPTX 或公式可下载约 8.5 MiB 的阅读包。听示例讲解可单独下载约 3.2 MiB 的录音。完整离线包还包含识字、转写和语义检索。[离线与更新](docs/WEB.md)

**[上课前试音](docs/RECORDING.md)。** 在搜索框留空时，选「开始记课 → 试音 5 秒」。也可从「使用指南 → 检查麦克风」进入。先征得在场人员同意，确认试录，再点「回听试音」。正式录音还要单独确认。

**[核对两项要求](docs/VALIDATION.md)。** 课件里写着「交接时必须携带钥匙。登记表只需放在前台。」时，问「交接的时候，钥匙和登记表都要带吗？」点回答下的出处核对两句，再试着把第二句改成报到后的要求。

**[以声定位和分句精听](docs/LISTEN.md)。** 从「使用指南 → 试试以声定位」找回内置讲解，或在有录音的课堂点「转写 → 原声精听」。按停顿分句后点「留白复述」，自己讲一遍再听原句。分享声音书签前先确认许可，两端都需 0.15.0 或更新版本。

**做一张[原声卡](docs/VOICE.md)。** 从「今日」试一张，或在「转写 → 原声制卡」选一句，打开「点字挖空」，点想遮住的首尾两个字。疑问复盘的循环选段也能直接制卡。回忆后翻开听原话，核对自己漏掉的条件。单张 HTML 可以断网练习，学习包和同步资料含原声卡时，另一端需要知隙 0.13.0 或更高版本。

**回听问题，自己讲一遍。** 从「今日 → [疑问复盘](docs/REWIND.md)」打开一条标记。点字幕循环本句，或自己选一小段。把理解存回原页，对照原句再做题。打开搜索可按课堂、课件、字幕、卡片等筛选并选择两处「对照」。

**查一查原文怎么说。** 遇到「资料不足」，用[查本课原文](docs/GAPS.md)检索这节课的课件和转写。换词、对照，再点回原页或原声。顶部的「回到提问」可继续追问。

**在手机上听课。** 课件、笔记、转写和 AI 讲解在上方切换。左右滑动课件翻页，录音或闭卷复习期间请用翻页键。点底部「记一笔」保存当前页和时间。[手机操作](docs/ANDROID.md#单手记课)

**拍黑板，找原话。** 在「笔记 → 补照片」打开相册。知隙会在本机[自动框选并拉正板面](docs/PHOTO.md)，再[按画面找页](docs/PHOTO-PAGES.md)。默认保留原图，也可选「只存板面」。有字幕时，点与图中文字相近的原话核对。多块板面入镜时，可以在「框选矫正」里点选虚线框。配对传图时，在手机上选[只发板面](docs/PHOTO-PRIVACY.md)可以先裁后传。手机里没有素材？从头像的「使用指南」试试半张投影。

**把日报聊下去。** 手机从「今日 → AI 日报」、电脑从「知隙 AI」进入。发 `板书里搜：front`，点「看图」对读照片和字幕。也可以问「明天的日程和作业」，再追问「后天呢？」。点课堂里的原话回看课件、做题，或在消息里勾选作业。当天的聊天只留在窗口里，保存的作答和任务状态照常保留。[在 AI 日报里能做什么](docs/DIGEST.md)

**听漏了一句？** 上课点「没跟上」，从首页的「继续解惑」打开原问题，在笔记里点「[回看这一刻](docs/MOMENT.md)」。看录音前后的课件、转写和照片，想从那里继续再点「打开课堂」。先[试录并回听](docs/RECORDING.md)，页码不对时可[校正课件与录音](docs/ANCHOR-EDITOR.md)。

默认使用本机中文 BGE 检索、原文引导和有明确适用范围的题型复算；内置普通话转写和照片识字。生成式讲解另选 **学习画像 → 讲解引擎 → 选择本机模型文件**，导入 [Qwen3-0.6B-Q4_K_M.gguf](tools/licenses/Qwen3-0.6B-Q4_K_M.md) 后启用。导入时请保持应用开启。模型会复制到本机独立存储区，占约 378 MiB；「移除」不删除原始下载文件或已生成的讲解。低内存设备可继续使用语义导学。模型文件、提醒权限和界面外观不跨设备同步。

**电脑先看题，手机核对原话。** Windows 可选择已运行的本机 Ollama，或配置另行提供的[本机研读包](tools/reading-kit/README.md)。在「AI 讲解」开启[这次跨页研读](docs/GENERATION.md)。查原话可选「快读」，多步题保留「细读」。需要几分钟时可以收起等待，也能中途改用课堂导学。手机通过[请对方看题](docs/PARTNER.md)发送审核过的选段，电脑写好、核对后再发回。点答复里的时间、页码，回原文检查结论。

**直接问手机里的 AI。** 安卓「AI 讲解 → [问手机 AI](docs/MODEL-SERVICE.md)」可把本题分享给同一台手机上的 ChatGPT、DeepSeek 等应用，再把回答分享或粘贴回来保存。不需要电脑或 API Key。

**想让答复自动回到知隙？** Android 和 Windows 可接入 [LLM API 或 MCP](docs/MODEL-SERVICE.md)。Windows 还能「一键连接 Codex」。选段逐题确认，普通发送仍用本机引擎。

### 检查更新

从 0.10.0 开始，手机和 Windows 在「学习画像 → [版本与更新](docs/UPDATES.md)」中检查和下载。核对摘要、下载大小后再更新。可跳过一版，也可关闭自动检查。

### 从旧版本升级

**Android 0.12.0 至 0.14.0** 先保存笔记、结束录音并在「资料接力」备份全部，再到「学习画像 → 版本与更新」检查并下载安装，或直接安装同一发行签名的 APK。升级后在「资料接力 → [本机恢复副本](docs/ANDROID.md#在本机核验或找回资料)」查看最近完成的保存时间。副本会占用手机空间，不能代替另存的学习包。

**Android 0.11.0 及更早版本**采用不同的应用标识和签名，内置更新器无法覆盖安装本版。请从[发布页](https://github.com/IcebearHound/MindGap/releases/tag/v0.15.0)手动下载安装。在旧版中导出学习包，打开「知隙 MindGap → 从旧版迁入」，解锁并预览，按需要合并。核对录音和笔记后再处理旧版。详见[迁入步骤](docs/ANDROID.md)。

先在「资料接力」备份，确认录音已保存后再关闭程序。Windows 安装版使用新安装包覆盖原安装目录；解压版请解压到新目录。使用 `--portable` 时，先复制旧目录下的 `MindGapData` 到新目录，再以相同参数启动。网页版保存改动后，从「学习画像 → 安装与离线使用」检查更新。若曾下载过离线包，请在新版本中确认离线状态。

在「学习画像 → 关于知隙」核对版本号。学习包、双向同步或云同步里有可还原的板面时，请两端都升级到 **0.10.0 或以上**。只保存校正后图片，无需为这张图升级接收端。使用「补一句」和邀请位置回图时，请将两端升级到 **0.9.8 或以上**。两端都需 **0.9.7 或以上**才能配对看题、在对话地图核对研读出处。有个人作答或新卡背来源的资料，请先把收发两端都升级到 **0.9.6 或更高版本**，以保留题目和引文的关联。旧课堂仍按原格式读取。使用位置便笺时，两端都请升级到 **0.9.4 或以上**。打开「发送便笺 → 附上课堂位置」，让对方直接回到同一页和同一秒。

一节课的录音太大时，在「立即同步 → [选择课堂](docs/CLOUD-SCOPE.md)」暂停这节课，先同步其他课。本机原件与已有云端副本分别保留。关闭旧版窗口后再设置，恢复时请先核对两端的变更。[互联与断线处理](docs/CONNECT.md)

如果手头有课件和录音，可以从「导入课件 → [带上录音和字幕](docs/COMBINED.md)」一起建课。点页标题核对原稿和字幕，再点时间试听。只导入课件时，仍可直接点「进入课堂」。

如果讲义是一张张图片，在空白文字页点「[识别本页文字](docs/SCANS.md)」，改好后再采纳。核对引文时，PDF 和 PPTX 的原页会[标出能唯一定位的原句](docs/CITATIONS.md)。图片识别稿和讲者备注请切到「文字」核对。

**讲解偏好会自动学习。** 知隙按知识点区分你能独立完成的部分和还需要帮助的部分。提问时看输入框下方的调整原因，或到「学习画像」查看[最近的调整](docs/RETEACH.md#讲解从哪一步开始)。也可以只改这一题的讲法。

讲解会优先核对课内原句再回答。试着用自己的话问一个操作顺序，点回答下的依据，再点「回到课件」，核对高亮的是不是支持结论的那一句。点「回到提问」，可以从这条分支继续追问。缺少数值时可以[补充依据后再问](docs/GAPS.md)。在同一题里问两件事，可逐句回查各自的来源；同一事项的课件、笔记和转写若有[不同记录](docs/GROUNDING.md)，可展开对照并记为疑问。

如果查找原文耗时较长，可选「本次改用关键词」。它可能漏掉同义表达，适合已经记得课件原词的情况。下一问仍会尝试语义检索。

读完讲解还不确定自己会不会？点「[我来答](docs/ANSWERS.md)」，先用自己的话说明理由，再从不同页面挑选能核对的原句。点「复习卡」留给明天。练习时先写回答，再[翻开卡背](docs/PRACTICE.md)；发现自己记错可以直接看原文、改卡背。也可用[条件概率](docs/CONDITIONAL.md)试试换个情境还能不能选对分母。

## 从源码运行

使用 Node.js 24 和 npm，以下命令均在本目录。`studio/index.html` 是新版构建入口，**不要双击仓库下的 `index.html` 启动新版**，那是保存早期资料入口的[旧原型](docs/PROTOTYPE.md)。

```powershell
npm ci
npm run dev
# 浏览器打开 http://127.0.0.1:4176/ ；Ctrl+C 停止
npm test
npm run build
npm run verify:publish
npm run preview
# 生产预览 http://127.0.0.1:4177/
```

正式 Worker 不接受开发服务器的浏览器来源；离线学习不受影响。对接本地 Worker 的方法见[本地联调](docs/CONNECT.md)。构建会准备 ORT、图标、课件阅读器、[许可清单](docs/THIRD_PARTY.md)和 PWA 版本目录。离线清单生成后不得再改 `dist` 内的字节。

### 打包原生客户端

先完成上面的生产构建。在 Windows 上使用 PowerShell 7.2+，产物默认位于仓库根的 `release`。两端打包直接复用同一份 `dist`。只需安装要构建的平台工具：

```powershell
# Windows：.NET 10 SDK、Inno Setup 7（含简体中文语言文件）、系统自带的 .NET Framework 4.x
./tools/windows.ps1 -Compiler 'C:\Program Files\Inno Setup 7\ISCC.exe'
# 只构建解压包，无需 Inno Setup
./tools/windows.ps1 -PortableOnly
# Android：JDK 17、Android SDK Platform 36、Build Tools 36.0.0
./tools/android.ps1 -Release
```

不要将签名密钥、个人备份、真实二维码或安装包提交到源代码仓库。安装包通过 [GitHub Releases](https://github.com/IcebearHound/MindGap/releases/latest) 分发。Android 正式签名说明见 [ANDROID.md](docs/ANDROID.md)。网页端按[静态分支发布流程](docs/WEB.md#发布到-github-pages)从本地构建，只向 `gh-pages` 分支上传检查后的网页资源。提交到 `main` 不会自动部署网页或 Worker；后端独立使用 [D1 迁移与 Worker 发布](docs/CLOUD-SERVER.md)和[跨网接力 Worker](cloud/bridge/README.md)。

核验网页和客户端后，按[发布流程](docs/RELEASE.md)上传安装包和更新清单。

### Windows 安装和卸载

[从本分支构建的安装包](tools/setup/README.md)可以选择安装位置、桌面快捷方式和安装完成后是否启动。已有安装时会沿用原目录，可直接更新或重装。更改安装位置前，先备份学习资料并卸载原程序。

在 Windows「设置 → 应用」中找到「知隙 MindGap」，或从开始菜单选择「卸载知隙 MindGap」。默认只移除程序和快捷方式。清理浏览缓存、删除窗口设置均需主动勾选并再次确认。学习资料、登录信息和便携目录 `MindGapData` 不在清理范围内。

### 回归验证

`npm test` 运行客户端与云端策略单测及严格类型检查。安装 Python 3.10+、Playwright 和 Chrome，保持生产预览打开，另起终端运行：

```powershell
py -X utf8 tests/client_smoke.py --output ../.work/evidence
py -X utf8 tests/claim_smoke.py --port 4177
py -X utf8 tests/versions_smoke.py --port 4177
node tools/listen/check.mts 2700
node tools/listen/build.mjs
py -B -X utf8 tests/listen_lab.py --build dist --output ../.work/listen-lab
py -B -X utf8 tests/listen_smoke.py --build dist --output ../.work/by-ear
py -X utf8 tests/voice_trial_smoke.py --output ../.work/voice/trial
py -X utf8 tests/voice_cue_smoke.py --output ../.work/voice/cue
py -X utf8 tests/phrase_smoke.py --output ../.work/voice/phrase
py -X utf8 tests/voice_smoke.py --output ../.work/voice/review
py -X utf8 tests/voice_record_smoke.py --output ../.work/voice/record
py -X utf8 tests/voice_files_smoke.py --output ../.work/voice/files
py -X utf8 tests/voice_export_smoke.py --output ../.work/voice/export
py -B -X utf8 tests/voice_offline_smoke.py --build dist --output ../.work/voice/offline
py -X utf8 tests/phone_shell_smoke.py --output ../.work/mobile
py -X utf8 tests/lesson_phone_smoke.py --output ../.work/mobile
py -X utf8 tests/phone_lists_smoke.py --port 4177 --output ../.work/mobile
py -B -X utf8 tests/originals_smoke.py --build dist --output ../.work/originals
py -B -X utf8 tests/launch_smoke.py --dist dist --output ../.work/quick
py -B -X utf8 tests/sound_check_smoke.py --dist dist --output ../.work/sound-check
py -B -X utf8 tests/capture_window_smoke.py --dist dist --output ../.work/capture-window
py -B -X utf8 tests/vault_atomic_smoke.py --build dist --output ../.work/atomic
py -B -X utf8 tests/android_recovery_smoke.py --build dist --output ../.work/recovery
```

测试使用新建的临时配置和模拟媒体，涵盖可点击来源、画像追问、局部遮挡、图像识字、闭卷复习、保存恢复、删除与归档等。`tests/link_smoke.py` 专测双设备互联，`tests/ui_smoke.py` 针对旧原型。`tests/ink_smoke.py` 和 `tests/handout_smoke.py` 提供专项验证。

在 `npm run dev` 启动的开发服务上，另跑 `py -X utf8 tests/peer_mobile_smoke.py --port 4176 --output ../.work/mobile` 和 `py -X utf8 tests/photo_rescue_smoke.py --port 4176`。这两项通过开发模块装入合成课堂，模拟 Android 选图桥，但配对和发送使用真实的本地 WebRTC。`py -X utf8 tests/lesson_swipe_smoke.py --port 4176 --output ../.work/mobile` 同样需要开发服务，检查单指翻页及放大、滚动、手写、录音时的防误触。

[升级中断录音测试](docs/VALIDATION.md#check-mic)还需要 0.13.1 或 0.14.0 的 Pages 快照。将旧版的 `index.html` 和 `mindgap-sw.js` 所在目录传给 `py -B -X utf8 tests/capture_upgrade_smoke.py --old 旧版网页目录 --new dist`。开发服务在修改模块后请重启，避免自动化测试与页面引用到不同的热更新模块实例。

[问答复测方法](docs/VALIDATION.md)区分网页端实际点击和单独检索命中。[资料不足](docs/GAPS.md)的落盘、回滚检查以及 `tests/citations_focus.py`、`tests/mixed_sources.py`、`tests/position_smoke.py`、`tests/mic_smoke.py` 要用 `npm run dev` 的端口（默认 4176），以便读取测试模块。Android 私有文件与故障恢复的分层测试见[恢复副本验收](tests/android/README.md)。

## 项目结构

| 目录 | 责任 |
| --- | --- |
| `studio/src/core` | 课堂与资料结构、事务保存、录音回放、时间线、学习包 |
| `studio/src/screens`、`ui` | 响应式工作台、笔记编辑、课程与日程交互 |
| `studio/src/intelligence`、`grounding`、`perception` | 资料检索、题型复算、个性化解释和本机识别 |
| `studio/src/study`、`partner`、`arithmetic` | 本机研读、两端看题、原文编号与算式复核 |
| `studio/src/link`、`network`、`pwa` | 近端传输、密码账号和加密同步、前端离线缓存 |
| `native` | Windows WinForms/WebView2、Android 原生服务和 WebView |
| `cloud` | 专用 Cloudflare Worker、D1 schema 与本地测试 |
| `tools`、`tests`、`docs` | 打包、授权、专项回归与使用文档 |
