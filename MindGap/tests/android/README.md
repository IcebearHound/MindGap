# Android 本机恢复副本

以下测试在 MindGap 目录运行。只使用临时文件、隔离浏览器或专用虚拟设备和合成资料。

## 存储和中断

使用 JDK 17，在桌面编译与发行版相同的文件实现。测试会创建临时目录，检查首次提交、未完成提交、重启、复用与替换附件、清理旧内容、同长度损坏、截断和关闭后清除。

```powershell
$out = "../.work/test-recovery-java"
New-Item -ItemType Directory -Force -Path $out | Out-Null
javac --release 8 -encoding UTF-8 -d $out native/android/app/src/main/java/cn/mindgap/study/RecoveryFiles.java tests/android/RecoveryFilesTest.java
java -cp $out cn.mindgap.study.RecoveryFilesTest
```

## 资料恢复与导出

需要 Node 24、安装了 Playwright 的 Python 与本机 Chrome 或 Edge。

```powershell
npm run build
node --test tests/recovery.test.mts
py -B -X utf8 tests/android_recovery_smoke.py --channel chrome --output ../.work/recovery-chrome
py -B -X utf8 tests/android_recovery_smoke.py --channel msedge --output ../.work/recovery-edge
py -B -X utf8 tests/vault_atomic_smoke.py --channel chrome --output ../.work/atomic-chrome
py -B -X utf8 tests/vault_atomic_smoke.py --channel msedge --output ../.work/atomic-edge
```

浏览器测试模拟 Android 的私有文件接口。浏览器资料库、恢复选择、附件读写、口令和加密学习包使用产品代码。检查缺失和同长度变更、修复前取消、版本冲突、读写故障、回退、口令错误以及主库不可用时的另存和导入。不能用浏览器测试代替 Android 的文件权限、实际升级和系统选择器验收。

`vault_atomic_smoke.py` 不注入安卓接口。在普通浏览器中排入附件后，让元数据写入同步抛错。分别核对日常保存和完整学习包导入时不会留下部分附件，也不会删掉原文件。再从弹窗或主界面重试，重新打开并核对笔记和附件摘要。

## 专用设备验收

1. 在隔离的 Android 测试环境安装上一版，导入测试课件、写带位置的笔记、保存附件，另存完整学习包。确认版本、应用标识和首次安装时间。覆盖安装同一发行证书的新版，再次检查这些记录，打开原课堂，核对附件和笔记。
2. 等待「资料接力 → 本机恢复副本」出现保存时间，点「核验副本」。断网后重启检查课堂和进度。检查可关闭并清除副本，当前课堂不变。
3. 文件丢失仅在另设应用标识的测试包中模拟。保留应用私有副本，模拟浏览器资料库丢失，在恢复页先取消，再次打开并「另存加密学习包」。用另一空测试库解锁、预览和导入。再验证直接恢复。每条路径都要比较笔记、位置、字节数和附件内容。不要在正式包中增加清库入口。
4. 0.12.1 的 Android 16 模拟器测试使用一份 8,610,456 字节的合成附件。直接恢复和学习包导入后导出的附件都与原件逐字节相同，SHA-256 为 `25da96d27eebda54496ddc02098abf14c49f6d798ac9657290a21ca638e28b0b`。单一模拟设备不能覆盖各厂商的断电、系统清理、存储介质故障或空间限制。

更多使用范围和限制见[在本机核验或找回资料](../../docs/ANDROID.md#在本机核验或找回资料)。
