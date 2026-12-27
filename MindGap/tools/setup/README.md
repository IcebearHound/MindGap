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

[安装背景](open.png)以半透明书页和薄荷色四角星呼应知隙图标。[卸载背景](closed.png)使用同一视角，把四角星嵌入合上的封面。两幅图都由内置 ImageGen 生成，保留原始分辨率。

主要图形位于 1000 × 640 窗口的左侧。右侧磨砂面板从横坐标 443 开始，使用同一张图放大 5% 并模糊，边框和高光由 WPF 绘制。更换背景时，请同时检查安装、卸载和清理确认页的文字对比度。

### 安装背景提示词

A high-end contemporary 3D brand campaign hero for a cutting-edge study app, full bleed 16:10 landscape wallpaper, absolutely no type, no UI. Create a single bold, sculptural OPEN BOOK made of translucent dichroic glass and satin frosted acrylic, levitating in a dark luminous studio gradient. Art direction: high-fashion industrial design object photograph with playful energy, futuristic and refined, tactile, a clean iconic silhouette that reads at a glance. The open book is a piece of kinetic sculpture: a few thick rounded lilac clear acrylic covers and 5-7 beautifully thin opal glass leaves, turning upwards in a rhythmic fan, smooth curved pages like two wings, layered pearl white, bright lavender, electric periwinkle, with turquoise edges, hints of rose-pink refraction. The object is tilted dynamically in three-quarter view, looking slightly down into it, all pages connected at a single clear spine. One chunky four-point sparkle made of polished bright seafoam glass, like a softly inflated 4-point star with curved edges, floats just above the pages on the upper RIGHT of the book, forming a bold logo-like lockup. Two tiny glass beads for scale. Gorgeous realistic refractions and prismatic streaks of light, high-end photographic softbox highlights. The object casts a beautiful diffused prism of cyan lilac and pink light on the abstract surface below.
CRUCIAL LAYOUT: the COMPLETE book is on the far LEFT. Book is 36% of the whole image width, centered at x=22%, y=54%, fitting between x=4% and x=40%. Star centered at x=30%, y=28%. Plenty of breathing space around the edges of the book. The entire right 56% of the image should be pure, effortless negative space: luminous blue-violet gradient fading into deep midnight indigo. Top left is dark ink violet and uncluttered. Background is abstract and glossy, huge soft-focus sweeps of refracted lavender, indigo and vivid cobalt light, a subtle curving cyan highlight running across the lower part. Generous clean space, depth, bold color, immaculate ray traced finish like a flagship tech product launch. No horizon line. No physical room, no pedestal, no realistic paper or leather, no letters, no text, no logo box, no icons, no borders, no panels, no interface, no stars in the sky, no mountains or clouds, no galaxies, no fantasy elements, no decorative clutter. Only the landscape image.

### 卸载背景提示词

以安装背景为编辑输入。

Create the matching second image of the attached original 3D brand campaign. A very precise local edit on the left. Keep the lighting, smooth blue and purple luminous gradients, bottom prismatic caustic, camera, same wide 16:10 framing and composition. Keep the right half untouched. The lavender glass book has now gently CLOSED and floats in the same place at the same size, tilted at a beautiful dynamic angle so we see the entire cover from slightly above, spine along the left, with a little bit of the bottom and page edges. The same shiny chunky four-pointed mint glass sparkle now sits inset like a jewel in the center of the translucent purple front cover, clearly visible, instead of floating above. Keep the two small glass beads floating nearby. The book is a gorgeous sculptural design object made of thick softly rounded clear lilac acrylic covers with glowing polished edges and several layered, very thin frosted pearl white luminous opal glass pages neatly sandwiched together. A single short satin cyan ribbon bookmark peeks out from the bottom edge. Maintain the sleek premium modern industrial design, clean geometric aesthetic and high fidelity glossy iridescent refractions. Center the book in the LEFT 42% of the whole canvas, x=22%, y=52%, between x=5% and x=39%. Top left quiet space stays empty. No text, no writing, no graphic elements, no logos, no other objects, no stars in the sky, no screens, no UI, no borders. Return only this full bleed wide wallpaper.
