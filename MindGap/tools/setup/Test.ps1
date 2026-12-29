#requires -Version 7.2
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$Installer,
  [string]$SourceDir
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$exe=(Resolve-Path -LiteralPath $Installer).Path
$parent=[IO.Path]::GetFullPath("$PSScriptRoot\..\..\..\.work\setup-tests")
$tmp=[IO.Directory]::CreateDirectory((Join-Path $parent ([Guid]::NewGuid().ToString('N')))).FullName
$target="$tmp\中文 空格\MindGap"
$study="$tmp\Study"
$profile="$study\Profile\EBWebView\Default"
$instance=[Reflection.BindingFlags]'Instance,NonPublic'
$static=[Reflection.BindingFlags]'Static,NonPublic'
# Exercise the same policy code embedded in the package. Never use the actual WebView profile.
$assembly=[Reflection.Assembly]::LoadFrom($exe)
$program=$assembly.GetType('Setup.Program',$true)
$extras=$assembly.GetType('Setup.Extras',$true)
function New-CleanupPlan([bool]$cache) {
  [Activator]::CreateInstance($extras,$instance,$null,@($study,$cache),$null)
}
function Assert-Rejected([scriptblock]$action) {
  try { & $action | Out-Null }
  catch { if ($_.Exception.GetBaseException() -is [IO.IOException]) {return}; throw }
  throw '预期操作被拒绝。'
}
function Test-Location([string]$path) {
  $program.GetMethod('Validate',$static).Invoke($null,@($path,'',[long]0,[long]0))
}
try {
  if ((Test-Location $target) -ne $target) {throw '无法使用中文安装目录。'}
  Assert-Rejected {Test-Location ([IO.Path]::GetPathRoot($target))}
  Assert-Rejected {Test-Location "$tmp\NUL"}
  Assert-Rejected {Test-Location "$tmp\bad|path"}
  Assert-Rejected {Test-Location $program.GetField('Study',$static).GetValue($null)}
  foreach ($subdir in 'IndexedDB','Cache','Code Cache','GPUCache') {
    [void][IO.Directory]::CreateDirectory("$profile\$subdir")
    [IO.File]::WriteAllText("$profile\$subdir\data",'fixture')
  }
  [IO.File]::WriteAllText("$study\bounds.json",'{}')
  Assert-Rejected {Test-Location $study}
  $clear=$extras.GetMethod('Remove',$instance)
  $cache=New-CleanupPlan $true
  [IO.File]::WriteAllText("$profile\Cache\new",'not selected')
  $clear.Invoke($cache,$null)
  foreach ($file in 'IndexedDB\data','Cache\new','..\..\..\bounds.json') {
    if (!(Test-Path -LiteralPath "$profile\$file")) {throw "误删文件 $file"}
  }
  foreach ($file in 'Cache\data','Code Cache\data','GPUCache\data') {
    if (Test-Path -LiteralPath "$profile\$file") {throw "未清理缓存 $file"}
  }
  $bounds=New-CleanupPlan $false
  [IO.File]::WriteAllText("$study\bounds.json",'changed')
  Assert-Rejected {$clear.Invoke($bounds,$null)}
  $clear.Invoke((New-CleanupPlan $false),$null)
  if (Test-Path -LiteralPath "$study\bounds.json") {throw '未清理窗口设置。'}
  $junction=New-Item -ItemType Junction -Path "$profile\GPUCache" -Target "$profile\IndexedDB"
  try { Assert-Rejected {New-CleanupPlan $true} }
  finally { [IO.Directory]::Delete($junction.FullName) }
  $opts='/VERYSILENT /LOCALCHECK=1 /SUPPRESSMSGBOXES /NORESTART /NOCLOSEAPPLICATIONS /DIR="'+$target+'"'
  $proc=Start-Process -FilePath $exe -WindowStyle Hidden -ArgumentList $opts -Wait -PassThru
  if ($proc.ExitCode) {throw "安装测试退出码 $($proc.ExitCode)"}
  foreach ($file in 'MindGap.exe','app\index.html','WebView2Loader.dll') {
    if (!(Test-Path -LiteralPath "$target\$file")) {throw "未安装 $file"}
  }
  if (Get-ChildItem -LiteralPath $target -Filter 'unins*.exe') {throw '本地校验模式不应生成卸载器。'}
  if ($SourceDir) {
    $src=(Resolve-Path -LiteralPath $SourceDir).Path.TrimEnd('\')
    $files=Get-ChildItem -LiteralPath $src -File -Recurse
    if ($files.Count -ne (Get-ChildItem -LiteralPath $target -File -Recurse).Count) {throw '文件总数不符。'}
    foreach ($file in $files) {
      $copy=$target+$file.FullName.Substring($src.Length)
      if ((Get-FileHash -LiteralPath $file.FullName).Hash -ne (Get-FileHash -LiteralPath $copy).Hash) {
        throw "安装文件与原件不符 $copy"
      }
    }
    Write-Host "已校验 $($files.Count) 个文件的 SHA-256。"
  }
  # Repeat over a previous inventory. An unrelated file, an edited copy of the
  # same size and a portable library must all survive a successful upgrade.
  $fixture=[Text.Encoding]::UTF8.GetBytes('classroom')
  $digest=[Convert]::ToHexString([Security.Cryptography.SHA384]::HashData($fixture)).ToLowerInvariant()
  $names='old-A1B2C3D4.js','edited-12345678.css','personal-Ab_89-xy.js'
  $records=foreach ($name in $names) {
    [IO.File]::WriteAllBytes("$target\app\assets\$name",$fixture)
    ,@("assets/$name",$fixture.Length,$digest,$true)
  }
  [IO.File]::WriteAllText("$target\app\assets\$($names[1])",'classRoom')
  $old=@{version='0.11.0'; files=@('MindGap.exe',"app/assets/$($names[0])","app/assets/$($names[1])")}
  [IO.File]::WriteAllText("$target\install-files.json",($old | ConvertTo-Json))
  $worker=[ordered]@{version='a'*24;records=$records} | ConvertTo-Json -Depth 4 -Compress
  [IO.File]::WriteAllText("$target\app\mindgap-sw.js","'use strict';`nconst build=$worker;")
  [void][IO.Directory]::CreateDirectory("$target\MindGapData")
  [IO.File]::WriteAllText("$target\MindGapData\study",'my notes')
  $proc=Start-Process -FilePath $exe -WindowStyle Hidden -ArgumentList $opts -Wait -PassThru
  if ($proc.ExitCode) {throw "覆盖安装测试退出码 $($proc.ExitCode)"}
  if (Test-Path -LiteralPath "$target\app\assets\$($names[0])") {throw '旧脚本未清理。'}
  if ([IO.File]::ReadAllText("$target\app\assets\$($names[1])") -cne 'classRoom' -or
      [IO.File]::ReadAllText("$target\app\assets\$($names[2])") -cne 'classroom' -or
      [IO.File]::ReadAllText("$target\MindGapData\study") -cne 'my notes') {throw '覆盖安装损坏个人文件。'}
  Write-Host '安装路径、可选清理、独立解包与覆盖升级测试通过。'
} finally {
  if ((Split-Path -Parent $tmp) -eq $parent -and (Split-Path -Leaf $tmp) -match '^[a-f0-9]{32}$') {
    Remove-Item -LiteralPath $tmp -Recurse -Force
  }
}
