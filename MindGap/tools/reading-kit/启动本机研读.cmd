@echo off
setlocal EnableExtensions DisableDelayedExpansion
"%SystemRoot%\System32\chcp.com" 65001 >nul
echo 知隙 · 本机研读    qwen3.5:4b
echo.
set "OLLAMA_MODELS=%~dp0models"
set "OLLAMA_HOST=127.0.0.1:11434"
set "OLLAMA_NO_CLOUD=1"
set "KIT_EXE=%LOCALAPPDATA%\Programs\Ollama\ollama.exe"
set "KIT_MANIFEST=@MANIFEST@"
set "KIT_CONFIG=@CONFIG@"
cd /d "%SystemRoot%\System32" || goto failed

rem Check only the local listener table. Never contact or stop an existing service.
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -Command ^
  "$ErrorActionPreference='Stop';" ^
  "$root=$env:OLLAMA_MODELS; $tag='manifests\registry.ollama.ai\library\qwen3.5\4b';" ^
  "if ($root -cmatch '[\u0080-\uFFFF]') {exit 5};" ^
  "if (![IO.File]::Exists($root+'\'+$tag)) {exit 4};" ^
  "if (!$env:LOCALAPPDATA -or ![IO.File]::Exists($env:KIT_EXE) -or ([IO.File]::GetAttributes($env:KIT_EXE) -band [IO.FileAttributes]::ReparsePoint)) {exit 2};" ^
  "if ([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains 11434) {exit 3};" ^
  "$files=@{}; $files[$tag]=@{size=$env:KIT_MANIFEST.Length};" ^
  "$m=ConvertFrom-Json -InputObject $env:KIT_MANIFEST;" ^
  "foreach ($b in @($m.config)+$m.layers) { $files['blobs\'+$b.digest.Replace(':','-')]=$b };" ^
  "function CheckTree($item) {" ^
  "  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {exit 4};" ^
  "  if ($item -is [IO.DirectoryInfo]) { foreach ($child in $item.EnumerateFileSystemInfos()) {CheckTree $child}; return };" ^
  "  $name=$item.FullName.Substring($root.Length+1);" ^
  "  if (!$files.ContainsKey($name) -or $files[$name].size -ne $item.Length) {exit 4};" ^
  "  if ($files[$name].from) {" ^
  "    $reader=[IO.BinaryReader]::new($item.OpenRead());" ^
  "    try { if ($reader.ReadUInt32() -ne 0x46554747 -or $reader.ReadUInt32() -ne 3) {exit 4} } finally { $reader.Dispose() };" ^
  "  };" ^
  "  $files.Remove($name);" ^
  "};" ^
  "CheckTree ([IO.DirectoryInfo]$root);" ^
  "if ($files.Count -or [IO.File]::ReadAllText($root+'\'+$tag) -cne $env:KIT_MANIFEST) {exit 4};" ^
  "$config=$root+'\blobs\'+$m.config.digest.Replace(':','-');" ^
  "if ([IO.File]::ReadAllText($config).TrimEnd() -cne $env:KIT_CONFIG) {exit 4}; exit 0"
if "%errorlevel%"=="2" goto missing
if "%errorlevel%"=="3" goto busy
if "%errorlevel%"=="4" goto incomplete
if "%errorlevel%"=="5" goto path
if not "%errorlevel%"=="0" goto unavailable

rem Ollama uses USERPROFILE for its private state. Keep it outside the distributable kit.
set "KIT_MANIFEST="
set "KIT_CONFIG="
set "USERPROFILE=%LOCALAPPDATA%\MindGap\ReadingKit"
echo 正在启动本机 Ollama。看到 Listening on 127.0.0.1:11434 后，请保留这个窗口。
echo 在知隙 Windows 版打开「学习画像 → 讲解引擎 → 检测服务」，选择 qwen3.5:4b。
echo 用完回到这里按 Ctrl+C 停止。
echo.
"%KIT_EXE%" serve
if "%errorlevel%"=="0" exit /b 0
echo 本机 Ollama 已退出。请确认版本至少为 0.30.0 且端口空闲，详见使用说明.txt。
goto failed

:missing
echo 未找到默认安装的 Ollama。请提前安装 Windows 版 0.30.0 或更高版本。
echo 本包不会下载安装程序或模型。可先在知隙选用「语义导学」。
goto failed
:busy
echo 端口 11434 已占用，未启动第二个服务。
echo 若你自己的 Ollama 正在运行，可直接在知隙检测已有模型。
echo 若要使用本包，请确认没有任务后从托盘退出自己的 Ollama，再双击本文件。
goto failed
:incomplete
echo 模型包不完整或有其他文件。请把 MindGap-Reading 完整复制到新的本地英文目录。
goto failed
:path
echo 模型路径含中文或其他非 ASCII 字符，Ollama 可能列出模型却无法读取。
echo 请把整个文件夹复制到 D:\Tools\MindGap-Reading 或其他可写的英文路径，再双击启动。
echo 所有上级目录也要使用英文路径，可以有空格。启动文件的中文名不用改。
goto failed
:unavailable
echo 无法完成本机检查。请确认系统允许使用 Windows PowerShell，或在知隙选用「语义导学」。
:failed
echo 按任意键关闭。
pause >nul
exit /b 1
