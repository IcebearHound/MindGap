# 知隙网页版：安装与离线使用

打开[知隙 · MindGap](https://icebearhound.github.io/MindGap/)。要安装客户端，电脑点顶部 **下载客户端**，手机点右上角头像 → **下载客户端**。选 Windows 安装版（EXE）、解压版（ZIP）或 Android 安装包（APK）。如果列表加载失败，直接打开 [GitHub 最新版](https://github.com/IcebearHound/MindGap/releases/latest)。

Android 0.12.0、0.12.1 和 0.13.0 可直接更新。从 0.11.0 或更早版本迁入时，先保留原应用并[导出完整学习包](ANDROID.md)，再手动安装 APK。

要继续使用网页版，首次请联网打开，在 **学习画像 → 资料与设备 → 安装与离线使用** 查看本机缓存和可用操作。

- **安装**：电脑、安卓浏览器可点“安装知隙”，或从浏览器菜单安装。iPhone / iPad 可从“分享”选择“添加到主屏幕”。没有安装选项仍可在浏览器中使用。安装不会下载整套模型。不同系统和浏览器的安装方式见 [MDN 安装指南](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)。
- **按需缓存**　首次打开后，等「离线资源」显示「按需缓存」。这时可以断网导入 TXT 或 Markdown，关联本机录音，查看波形、制卡、回听、导出单张 HTML。复盘、搜索、讲解和核对原文的界面也已缓存。示例原声请先联网播放一次。
- **离线换机**　0.13.1 起，在「资料接力 → 备份全部」设置口令，保存 `.mgpack` 文件。另一端也完成首次缓存后，点「接收学习包」，输入口令并核对课堂和笔记。已有资料时优先合并或另存副本。「完全恢复」会覆盖接收端现有资料。
- **阅读包**　要去教室看课件，点「下载阅读包」。首次约 8.5 MiB，看到「阅读包已就绪」就能断网打开 PDF、PPTX、LectureLens 课程包和公式。阅读包不含识别模型或示例录音。缺少阅读器时，联网补齐后再打开课件即可。
- **完整离线包**　需要图片识字、转写录音、语义检索或示例原声，点「下载离线包」。它包含阅读包，已存的资源会复用。按钮按解码后的字节显示还需缓存的大小，实际网络流量可能更少。下载时保持页面开启。取消或中断后，可继续下载。账号同步仍需联网，另行导入的生成模型不在离线包内。
- **更新**：点“检查更新”。看到“新版已就绪”后先保存，再关闭此网站的所有标签页和独立窗口，重新打开。新版会复用内容不变的文件；需要完整离线环境时检查剩余下载量。
- **清理**：“清理离线资源”只移除可再次下载的资源，保留网页入口，不删除学习资料、附件、录音或手动导入的模型。**不要用浏览器的“清除网站数据”代替此操作**。更换浏览器、卸载应用或清除网站数据前先导出备份。浏览器可能在存储紧张时回收站点数据，详见 [存储配额与回收规则](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria)。

网页断网且离线包不完整时，中文优先使用设备字体。这样即使笔记中有此前未见过的字，也不会为缺少的字体分片反复请求网络。重新联网或备齐完整离线包后会恢复内置字体。

## 构建与部署约定

在 `MindGap` 目录使用 `npm run build`。最后两步依次是 `node tools/notices.mjs` 和 `node tools/pwa.mjs`；后者也接受独立的构建目录参数。它写入网页清单、安装图标和 `mindgap-sw.js`，给入口添加版本和清单链接。运行 `node --test tests/pwa.test.mts` 可验证白名单、作用域、分版缓存、区间播放和清理逻辑。

1. 以 HTTPS 提供完整构建产物，根目录映射为 **`/MindGap/`**（含尾斜杠）。开发服务器、原生 WebView 和该目录之外都不会注册离线服务。静态预览时将构建副本放到本地 HTTP 服务的 `MindGap/` 子目录，从 `http://127.0.0.1:端口/MindGap/` 打开。
2. 直接发布构建目录的原始字节。不要在最后一步之后替换 HTML、重写换行、二次压缩脚本或用 Jekyll 转换文档。GitHub Pages 宜上传静态构件；若走独立静态文件分支，避免 Git 自动转换文本行尾，并在发布根目录添加空的 `.nojekyll`。参见 [GitHub Pages 静态站点构建说明](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)。HTTP 传输压缩可以保留。`mindgap-sw.js` 使用固定 URL，须以 JavaScript 类型返回；不要将它设置为长期不可变。
3. 入口、模型和运行库按构建时的长度与内容摘要核对。发布途中若某个同名文件已变化，旧页不会把新字节当作旧版缓存。新服务先缓存自身入口，旧页退出后再启用，并只清理当前作用域的过期条目，不强制刷新编辑中的页面。[Service Worker 生命周期](https://web.dev/articles/service-worker-lifecycle)

### 发布到 GitHub Pages

Pages 来源是 `gh-pages` 分支根目录。源码分支与站点独立，**不把来源改成 main**。本机使用 Node 24、Git 和已授权的 GitHub CLI。先提交并推送通过验证的客户端源码，在 `MindGap` 下执行：

```powershell
npm ci
npm run unit
npm run build
npm run pages
# 确认站点版本、目标及公开资源检查无误后
npm run pages -- --publish
gh run list --branch gh-pages --limit 1
```

[发布脚本](../tools/pages.mjs)只从生产构建目录生成临时快照。它检查同步地址、内容安全策略、许可与资源白名单，在独立 Git 索引中原样保存文件和空的 `.nojekyll`。不切换工作目录、不合并源码历史、不强推。若发布分支在此期间更新，请核对新变化，不要覆盖他人的发布。GitHub 托管的 Pages 任务完成后，检查[公开站点](https://icebearhound.github.io/MindGap/)响应的 `meta[name="mindgap-release"]` 与脚本打印的版本相同，再用新浏览器配置实测。在 `MindGap` 下运行 `py -B -X utf8 tests/web_smoke.py --live --match-build`；加 `--full` 会下载完整离线包并核对离线重开、音频区间请求和笔记保存。需要回退时，在独立工作区将上一个已验证的静态树作为新的顺序提交，不改写历史。

### 客户端下载

只有打开「下载客户端」时，网页才匿名查询本仓库的 `releases/latest`，不发送账号凭据或课堂资料。发布 `vX.Y.Z` 时保留三个附件名：`MindGap-Windows-x64-X.Y.Z-Setup.exe`、`MindGap-Windows-x64-X.Y.Z.zip`、`MindGap-Android-X.Y.Z.apk`。标为最新版本后，网页按标签和文件名生成直链，不依赖网页构建版本。安装包不进 Pages 或离线缓存。如果 GitHub 明确限制匿名查询，页面会标出「未核实附件状态」，给出当前网页版本的固定下载地址，不显示推测的包大小。查询失败、版本异常或附件不齐时请到发布页核对。

## 两个窗口同时打开时升级

用独立的 Chrome 配置，在本地同一地址切换 **0.9.7 → 0.9.8** 两个正式构建。设置页出现「新版已就绪」时，另一个课堂页里还在编辑的文字仍保留。关闭设置页、保存这段笔记，再关闭课堂页。重新打开后，阅读进度停在第 2 页，两条笔记都在。

这次测试从完整离线包升级，复用 **407 项**未变的资源（145,715,322 字节）。新入口就绪后，再补 2,697,089 字节就能完整离线使用。旧缓存不全时所需下载量会更大。补齐后关闭本地服务器并断网，仍能打开原课件、导出原始文件、根据笔记回答并回查原文，也能读取示例录音片段。

[复验脚本](../tests/pwa_upgrade.py)只从两个构建目录读取文件，入口应各自包含 `index.html` 和 `mindgap-sw.js`。在 `MindGap` 下运行，按实际路径替换旧构建与输出目录。复验其他版本时另传 `--from-version` 与 `--to-version`。

```powershell
py -B -X utf8 tests/pwa_upgrade.py --old ../.work/upgrade-097/MindGap --new dist --from-version 0.9.7 --to-version 0.9.8 --output ../.work/pwa-upgrade/check
```

## 边界与验收

缓存名为 `mindgap-offline:1:` 加本应用完整作用域。仅处理与本次打包白名单精确匹配的 GET 请求，跳过带查询串、身份头和禁止缓存的请求。只读取公开静态文件，不发送凭据，不缓存账号接口、配对码、用户上传、外站资源或相邻 Pages 项目。离线服务不访问 IndexedDB。新增静态模型或运行库时，先核对 `tools/pwa.mjs` 白名单并验证离线功能。

验收时用独立浏览器配置：首次打开应无模型下载；中途取消再继续，下载完成后断网重开并测试示例录音拖动和识别。用新版本替换一个同名资源后检查更新，旧窗口应保留旧版，关闭全部窗口后再打开应切换新版。清理前后核对测试笔记与同源其他项目的缓存仍在。
