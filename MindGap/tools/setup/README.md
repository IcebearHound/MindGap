# 知隙 Windows 安装与卸载

安装和卸载窗口共用 WPF 布局，图标来自 `native/windows/MindGap.ico`。安装时展开书本，卸载时合上书本。界面使用 Windows 自带的 .NET Framework 4.x，主程序继续使用自包含的 .NET 10 和 WebView2。

## 构建

在 Windows x64 上使用 PowerShell 7.2+。从 `MindGap/` 目录按[客户端说明](../../README.md#打包原生客户端)运行生产构建和 `tools/windows.ps1`。发布目录中的 EXE 已包含客户端、安装引擎和界面资源。ZIP 仍为独立解压版。

如果只改了安装界面，可用同版、未经运行的官方 ZIP 重新打包。先核对下载的 SHA-256 和版本，解压到空目录。不要选已安装目录、个人资料库或第三方分发包。以下命令假设 ZIP 已解压在 `../.work/portable`。

```powershell
./tools/setup/Build.ps1 -Compiler 'C:\Program Files\Inno Setup 7\ISCC.exe' `
  -SourceDir ../.work/portable/MindGap -OutputDir ../release
```

## 工作方式

- `Build.ps1` 先编译卸载界面，再交给 [Inno Setup 脚本](../../native/windows/installer.iss)打包，最后将引擎嵌入安装界面。编译器和图片不需要随安装包额外分发。
- 首次安装默认使用 `%LOCALAPPDATA%\Programs\MindGap`。输入框接受完整目录，浏览时会补上 MindGap 子目录。重新安装沿用当前用户的原目录及 Inno AppId。升级前请关闭普通版和便携版，保存录音并导出备份。
- Windows 应用列表、开始菜单和新版安装包中的卸载入口会调用 Inno 卸载器。它将确认界面复制到自己的临时目录，收到用户确认后再按安装日志移除文件。直接调用旧版的卸载器仍使用原有界面。
- 可选清理只处理 `%LOCALAPPDATA%\MindGap\Study` 下的 `bounds.json` 和 `Profile\EBWebView\Default` 内的 `Cache`、`Code Cache`、`GPUCache`。仅删除确认前列出的文件，遇到目录链接或文件变动会停止对应清理。IndexedDB、OPFS、登录信息、录音和便携版的 `MindGapData` 保留。
- `/SILENT`、`/VERYSILENT` 调用内嵌 Inno 引擎，可配合 `/DIR`、`/TASKS`、`/LOG`。自动化卸载使用原有的 `QuietUninstallString`，不会执行可选清理。

## 验证

```powershell
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
./tools/setup/Test.ps1 -Installer "../release/MindGap-Windows-x64-$version-Setup.exe" `
  -SourceDir ../.work/portable/MindGap
```

测试使用独立临时目录和模拟的浏览器配置，检查路径校验、清理范围、目录链接、文件变更，以及 `/LOCALCHECK=1` 解包。可选的 `-SourceDir` 必须指向同次打包的客户端文件，可逐一比对 SHA-256。校验模式不写入快捷方式和卸载记录。

正式交付前，在没有知隙的测试用户下安装到带空格和中文的路径，检查开始菜单、桌面与应用列表。重复运行切换桌面选项，分别验证取消和确认卸载。再从旧安装版覆盖升级，验证个人文件和 `MindGapData` 保留。

## 背景插画

使用内置 ImageGen 制作。[安装原画](open.png)与[卸载原画](closed.png)为原始输出，界面的磨砂效果、文字和图标由 WPF 分别绘制。生成提示词如下。

### 安装

Create a gorgeous original full-bleed horizontal 1.6:1 hand-painted fantasy illustration for a learning app. An open ivory hardback notebook with an elegant deep purple linen cover, a little mint fabric ribbon and fine gold corner details floats weightlessly above a sea of clouds at blue hour. A soft warm light rises out of the central crease, sending an impossibly beautiful, slender, spiralling stream of mint and gold stardust up towards a single bright four-pointed mint star. Only ONE book, realistic proportion, large (one third of the canvas width), seen in 3/4 from slightly above, gently fluttering curved pages, no writing. Very important composition: the book centered at x=22%, y=62% of the whole canvas, COMPLETELY in the left 40% of the artwork. The luminous star is at x=24%, y=28%. An immersive magical night sky with fine stars and several streaks of shooting stars, a sweeping milky way, wisps of lavender, deep indigo and cornflower blue clouds rim-lit in delicate apricot near the low horizon, layers of distant dreamy mountains far below. A few tiny luminous fragments trail into the distance. Quiet and dark in upper left corner. The entire right 56% should just continue the cobalt and violet atmospheric sky and clouds, calmer and a little darker. Moody, peaceful, inspiring, sophisticated key art. Exquisite hand-painted edge lighting, painterly anime-inspired matte painting, stunning depth and jewel colors, beautifully clear silhouette, crisp elegant detail. Full bleed landscape only. No character, no people, no lettering, no words, no watermark, no UI elements or panels, no borders.

### 卸载

以安装原画为编辑输入。

Local edit of the attached illustration for a companion wallpaper. Keep exactly the same full wide landscape framing, positions, art style, palette, shooting stars, mountains and clouds. Close the floating book on the left. It now floats peacefully closed in the same spot, a little tilted, seen from slightly above, still fully in the leftmost 39% of the image, deep violet linen hardcover revealed with a delicate embossed gold filigree border and one small simple gold 4-point star in the middle of its cover. The thick ivory page block and mint fabric bookmark are still visible. Replace the spiral of magic between the book and the luminous star with only a few drifting tiny points of gold light. Keep the single luminous mint four-point star in the sky at the same place. A beautiful quiet farewell, the story is safe inside the closed book. No writing or symbols other than star, no lettering, no logo, no UI.
