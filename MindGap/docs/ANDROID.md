# 知隙 Android 客户端

在 Android 9（API 28）及以上的手机上安装 `MindGap-Android-0.10.0.apk`，打开「知隙」即可使用。需要系统 WebView 110 或更新版本；如果看到版本提示，请先更新 Android 系统 WebView 或 Chrome。上课前可在飞行模式下试录十秒，拍一张照片，再停止并回听，确认麦克风和录音环境合适。

点头像进入「学习画像 → [版本与更新](UPDATES.md)」。原生更新器直接从 GitHub 获取正式版清单，不发送笔记或账号信息。只有点「安装更新」才会请求允许此来源安装应用（`REQUEST_INSTALL_PACKAGES`），并交给 Android 确认。不需要卸载原应用。

## 单手记课

- **接着学。** 在「今日」点上次学到的课。下方可切换日程、待复习和日报。想看别的日期，点日程右侧的日历图标。要导入课表或设置提醒，点底部「日程 → 工具」。
- **开新课。** 点导航栏中间的「记课」，带课件开始，或先录音、课后再加课件。横屏时，手机的导航栏会移到左边。
- **翻课件。** 在课件中间单指左滑到下一页、右滑回上一页。放大阅读、选字、手写时保留原手势。录音或闭卷复习时，请用底部翻页键。
- **听漏一句。** 点课堂底部「没跟上」。想查老师刚讲的话，切到「转写」，点对应时间。需要调倍速、循环或看波形，点播放时间旁的波形按钮。
- **从相册补回照片。** 进课堂点「笔记 → 补照片」。在投影照片下点「按画面找页」，核对课件原图后固定页码。要把照片放到讲解的某一句，再点「对齐讲解」。点底部「拍照」仍会直接打开相机。[试一张半页投影](PHOTO-PAGES.md)
- **手机拍，电脑收。** 点右上角的双屏图标进入「设备互联」。两端核对数字后，手机用「拍照传送」发板书。电脑已发来邀请时，从邀请里的按钮拍照，才会落到当时的页码和时间。
- **换另一台设备学。** 点头像 →「资料接力」登录同步，或导出学习包。只调整讲解方式和字号，在头像里点「学习画像」。

## 录音、资料和提醒

- **录音。** 先取得授课者和相关人员许可，再在前台开始录音并授权麦克风。录音由 Android 前台服务处理；打开系统相机、文件选择器或熄屏时，录音仍可继续。单次最长 4 小时，剩余空间不足时会提前停止。暂停期间不累加课堂时间。允许通知后也可在通知栏停止录音，回到知隙完成入库。前台出现[收音偏弱提醒](RECORDING.md)时，检查麦克风，录音不会因此中断。
- **文件。** 文件选择器只授予本次选中的内容，不需要整个存储空间的访问权。系统相机向本次拍摄专用的临时地址写入照片，无需向知隙授予相机权限。来自其他应用的分享只进入临时区；确认来源和内容后再导入。导出时请保留原扩展名；“分享”会打开系统分享界面，接收方的处理取决于所选应用。
- **互传时拍照。** Android 14 及以上从「设备互联」打开系统相机或文件选择器时，知隙会尝试为这次发送保持连接，最多两分钟。选好或取消就结束，不延长配对或邀请。若传送未获确认，先看[怎样找回待发送照片](PHOTO-PRIVACY.md)，不要直接退出应用。
- **分享一道题。** 从支持分享文字的应用把选中的问题发给知隙。短文本（不超过 1,800 个 UTF-16 代码单元）可选「向课堂提问」，选择相关课堂，核对页码和问题，点「生成讲解」。确认前可改写或退出，不会自动发送。较长的材料可保存到课堂笔记。
- **查一段原声。** 打开记录，点「[回看这一刻](MOMENT.md)」。时间轴和原笔记页码不同时，能同时核对两处。还可以点原图、查看术语，回到预览后仍停在原位置。
- **请电脑看题。** 配对后，在课堂的「AI 讲解」输入问题，点「[请对方看题](PARTNER.md)」先核对原文。对方可以手写答复，也能在 Windows 用本机模型起草。对方回传时可在提问处点「去接收」。核对后点「保存到问答」，在手机上就能按时间或页码回查。
- **问手机上的 AI。** 在「AI 讲解」点 [问手机 AI](MODEL-SERVICE.md)，核对问题和选段，交给同一台手机里的 ChatGPT、DeepSeek 或其他应用。确认提问后，将回答正文分享给知隙或粘贴回来，再点「保存到问答」。无需电脑和 API Key。
- **连接模型服务。** 想直接取回答案，可选 [API / MCP](MODEL-SERVICE.md)，连接手机上运行的模型服务或可信 HTTPS 地址。电脑上的 Codex 是独立的[配对功能](PARTNER.md)。
- **提醒。** 允许系统通知并开启应用内提醒后，原生端最多安排最近 60 条未来提醒。使用非精确闹钟，省电策略可能延迟送达。设备重启或强行停止应用后，请再次打开知隙，让日程重新同步。
- **保留数据。** 正常停止的录音先保存在私有目录，界面确认已保存后再清理临时音频。强行停止进程、设备关机或空间耗尽可能使进行中的录音不完整。卸载、清空应用数据或切换签名之前，请先导出并核对学习包。

## 构建可安装 APK

在 Windows 使用 PowerShell 7.2+、JDK 17、Android SDK Platform 36 和 Build Tools 36.0.0。设置当前终端的 `JAVA_HOME` 与 `ANDROID_HOME`，分别指向 JDK 和 SDK 根目录。下列命令从 `MindGap` 目录执行：

```powershell
npm ci
npm run build
npm run android
```

已有完整 `dist` 时，直接执行 `./tools/android.ps1` 即可。脚本调用 SDK 内的 aapt2、D8、zipalign、apksigner 和 JDK 编译工具，检查版本号、资源条目及长度，再校验 APK 签名和对齐。此步骤无需联网、Gradle、ADB 或运行中的模拟器。默认产物为 `../release/MindGap-Android-<版本号>.apk`，版本号取自 [package.json](../package.json)。包名为 `cn.mindgap.study`，目标 API 36。覆盖升级前请核对 [AndroidManifest.xml](../native/android/app/src/main/AndroidManifest.xml) 的 `versionCode`，不要用较小的版本码覆盖新版本。

首个本地构建会在 `../.work/android` 创建独立的开发证书库和由当前 Windows 用户保护的口令文件。后续开发构建复用该身份，以便覆盖安装。请勿随 APK 分发构建工作目录或密钥。即使是开发签名，应用也不开放 WebView 调试。

**正式签名。** 仅在已有受管签名证书的发布环境中使用。由密钥管理系统注入 `MINDGAP_ANDROID_KEYSTORE`（证书库路径）、`MINDGAP_ANDROID_KEY_ALIAS`、`MINDGAP_ANDROID_STORE_PASS`、`MINDGAP_ANDROID_KEY_PASS`，再执行 `./tools/android.ps1 -Release -OutputApk ../release/MindGap-Android-production.apk`。缺少配置时构建会失败。开发签名与正式签名不能互相覆盖安装。

## 开发联调

可以用独立的可信界面目录验证原生功能，不必改动 `dist`：

```powershell
./tools/android.ps1 -WebRoot ../.work/android/fixture -OutputApk ../.work/android/smoke.apk
```

测试目录要有 `index.html` 和独立脚本。夹具和正式应用使用相同的包名与存储源，**只在隔离的测试模拟器中安装夹具**。不要加载不受信任的页面。正式签名只接受项目的 `dist`。

[原生入口](../native/android/app/src/main/java/cn/mindgap/study/StudyActivity.java) 以 `https://appassets.androidplatform.net/index.html` 加载 APK 内资源。应用清单声明 `INTERNET` 和 `ACCESS_NETWORK_STATE`，用于[账号与设备互联](CONNECT.md)。[本地资源处理器](../native/android/app/src/main/java/cn/mindgap/study/LocalContent.java) 阻止外部页面跳转，按构建时固定的服务地址放行同步及配对所用的 HTTPS `/v1/` 接口、跨网接力的 WSS `/v1/link`。Wi-Fi 直传另用 WebRTC。Android 端等待蓝牙连接时还需允许附近设备。WebView 通过[消息桥](../studio/src/core/native.ts)与原生端交换 JSON；外来文件不以可执行脚本类型提供。

- **初始化。** 注册 `mg-back`、`mg-resume`、`mg-incoming`、`mg-event` 监听后发送 `state`。首次 `state` 会释放冷启动时暂存的分享和日程事件。旧页面的操作不要在恢复时重复提交。
- **录音。** `record.start` 使用小写 UUID 作为录音标识。状态中的 `elapsed` 是毫秒，暂停时保持不变。停止后用 `record.status.pending` 中的标识读取同源 `/recordings/{id}`（M4A、AAC 单声道）。确认本地事务成功后再调用 `record.saved`，失败则保留待处理文件。
- **互传选取。** `link.pick` 只在前台预告紧接着的一次选择，三秒后作废。仅在打开系统选择器时才尝试启动 [Android 短时前台服务](https://developer.android.com/develop/background-work/services/fgs/service-types#short-service)；普通课件导入和进入配对界面不启动。服务不读取文件、访问网络或申请额外权限。返回、取消、退出或两分钟到期都会结束它。选择器可继续使用，连接是否还有效由发送前的检查决定。
- **导出。** `export.begin` 声明文件名、类型、总字节数与分享意图；依次等待每个 `export.chunk` 完成，原始块最大 256 KiB。原生端核对总长度后才打开系统界面。保存成功在写入完成后返回；分享成功仅表示已交给系统。中断用 `export.cancel` 结束未提交的传输。
- **接收。** `mg-incoming` 携带文本、错误或临时文件描述 `{url,name,type,size}`。确认导入或主动放弃后调用 `incoming.done` 清理临时文件。过期的收件、拍照和分享缓存会在后续启动时清理。

验收时至少覆盖：首次拒绝与允许录音、暂停和恢复、切换相机、熄屏、通知停止、待入库录音恢复、选择多种扩展名、取消保存和文件往返、通知点入，以及离线 Worker 模型加载。模拟器可验证服务状态、录音容器和时间线；真实课堂的收音质量及厂商后台限制须在目标手机上检查。
