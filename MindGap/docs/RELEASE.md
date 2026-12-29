# 发布一个新版本

从 [GitHub Releases](https://github.com/IcebearHound/MindGap/releases) 下载安装包；[公开网页](https://icebearhound.github.io/MindGap/)只分发静态客户端。版本发布需要两处都完成。以下命令在 `MindGap` 目录下执行，需要 Git、已授权的 GitHub CLI 和 Python 3.10+。

从 0.12.0 起，正式 APK 用 `./tools/android.ps1 -Release` 构建，开发版不可发布。保留 `ANDROID_HOME` 与 `JAVA_HOME`，发布工具还会使用 Build Tools 36.0.0 核对 APK 内的应用标识、版本、版本代码和唯一的[发行证书摘要](../native/android/release.sha256)。若为 0.11.0 或更早版移交，请先核对[安卓资料迁入](ANDROID.md)，勿假定旧签名可以覆盖安装。后续版本需使用同一发行证书。

## 准备同一批产物

1. 统一 `package.json`、锁文件和两端原生版本号，递增 Android 的版本代码。在 `docs/releases/版本号.md` 写本版中文说明，首行为 `# 知隙 版本号 · 本版主题`。说明怎么试新功能，把体验版的实际限制说清楚。同步检查[仓库首页](../../README.md)、[客户端说明](../README.md)和离线指南中的下载链接及升级范围。可用 `py -B -X utf8 tests/github_release.py` 核对首页版本、指南和问答链接以及安装包名称。
2. [构建、测试](../README.md#回归验证)，检查差异并提交。用同一份 `dist` [打包客户端](../README.md#打包原生客户端)，安装到测试环境，验收实际操作和从上一版保留资料的升级。运行 `py -B -X utf8 tests/client_assets.py --installed "已安装目录"`，核对三份原生包与网页资源。
3. 只推送已验收的提交到 `origin/main`。[部署 Pages](WEB.md#发布到-github-pages)，确认部署成功，打开公开页面核对构建号、安装和离线更新。不要把安装包、工作目录或用户资料提交到任一分支。
4. 制作同版本的[使用指南](../tools/guide/README.md)、[问答实测](../tools/qa-gallery/README.md)和[课堂试用包](../tools/field/README.md)。确认只使用自制示例和已获准的测试内容。最后用 `py -B -X utf8 tools/demo/bundle.py --include-qa` 收集[演示包](../tools/demo/README.md)。材料均放在仓库根目录的 `release` 中。不要把整个目录传到 GitHub。

从 0.13.0 起，先提交本次源码，再构建 Windows 版。发布工具会读取解压包内 `MindGap.exe` 和 `MindGap.dll` 的产品版本，逐一核对 `版本号+完整的 40 位提交号`。打包后又修改了源码或补交说明，需从新的提交重新构建和验收，不能沿用旧提交的二进制文件。

## 检查和发布

```powershell
py -B -X utf8 tools/release.py
py -B -X utf8 tools/release.py --publish
```

第一条仅在本地检查，列出八项附件。第二条限定知隙的公开仓库，要求工作区干净，且本地 HEAD、origin/main 与远端 main 指向同一提交。工具会检查版本、对应的 Pages 提交与标签，再创建指向完整源码提交号的草稿。按清单上传、复查大小和 SHA-256 后，发布为最新版本。脚本不从目录通配取文件，也不会上传独立的大模型、真实课堂或本地配置。GitHub 根据标签另提供源代码归档。

| 文件 | 用途 |
| --- | --- |
| `MindGap-Android-版本号.apk` | 手机安装或同签名升级 |
| `MindGap-Windows-x64-版本号-Setup.exe` | Windows 安装版 |
| `MindGap-Windows-x64-版本号.zip` | Windows 解压版 |
| `MindGap-update.json` | 0.10.0 起由发布工具生成；含版本、说明首段、APK 版本代码和两端更新包的字节数及 SHA-256 |
| `MindGap-版本号-Guide.html`、`MindGap-版本号-QA.html` | 下载后离线打开，从同版演示包提取 |
| `MindGap-版本号-Classroom.zip` | 空白试用记录、对照阅读器与材料 |
| `MindGap-版本号-Demo.zip` | 安装程序、APK、使用指南、问答和示例材料 |

打开脚本返回的发布页，核对 `v版本号`、更新说明和附件。重新打开公开网页上的「下载客户端」，检查三个下载链接均指向新标签，能匿名访问。未登录时打开[最新清单](https://github.com/IcebearHound/MindGap/releases/latest/download/MindGap-update.json)，确认对应这版正式附件。按[应用内更新](UPDATES.md)在两端检查更新。分享这一版的链接，不分享草稿或临时下载地址。

保持本版 `dist` 和 `release`，运行 `py -B -X utf8 tests/release_live.py --output ../.work/release-live --packages ../release`。它用全新 Chrome 分别从手机与桌面入口读取真实发布信息，核对公开页面构建号和版本，以匿名请求读取三个安装包的开头。分别按 Android 和 Windows 客户端的 User-Agent 请求最新更新清单，要求两个响应一致，核对版本代码、包大小和 SHA-256，再将本地的七份文件和刚收到的清单逐项与公开附件比对。需要 Playwright 和 curl。

发布工具的离线测试：`py -B -X utf8 tests/github_release.py`。它用临时样本和模拟的草稿验证续传、不覆盖已有文件，以及上传期间远端分支变化时停止发布。从 0.10.0 起，打包时按指南中的示例日期重建材料，发布前再检查一次。只有名称和内容都与仓库中的公开示例一致，才能随指南和演示包发布。课堂试用包只接受指定的六个文件。

如需逐字节核验，给上述 `tests/release_live.py` 命令加 `--all-bytes`。它会匿名完整下载八份附件，按实际字节数和 SHA-256 核对。若 GitHub 明确返回匿名 API 限流，检查网页是否标注「未核实附件状态」及三条固定链接。两端都限流时，单独用已授权的 GitHub CLI 确认最新正式版及附件元数据。网页、两个更新入口和所有附件下载始终不带凭据。其余异常按失败处理。

## 中断后继续

网络中断时保留同一批产物、源提交和说明，重新执行带 `--publish` 的命令。它复用同一草稿，只补缺失文件，检查名称、大小、摘要、上传状态和标签说明。遇到不同版本、上传不完整的同名附件或意外附件会停下；先在仓库核实草稿，不要强制覆盖。已正式发布的版本只读核对；需要替换程序时递增版本号重新发布。
