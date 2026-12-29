#requires -Version 7.2
[CmdletBinding()]
param(
  [Parameter(Mandatory)][string]$Compiler,
  [Parameter(Mandatory)][string]$SourceDir,
  [Parameter(Mandatory)][string]$OutputDir
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$project=(Resolve-Path "$PSScriptRoot\..\..").Path
$version=(Get-Content "$project\package.json" -Raw | ConvertFrom-Json).version
$src=(Resolve-Path -LiteralPath $SourceDir).Path
if ($version -notmatch '^\d+\.\d+\.\d+$' -or
    (Get-Item "$src\MindGap.exe").VersionInfo.FileVersion -ne "$version.0") {
  throw 'Windows 客户端与 package.json 版本不符。'
}
foreach ($file in 'MindGap.dll','WebView2Loader.dll','coreclr.dll','app\index.html','app\third-party.md','Licenses\dotnet-LICENSE.txt') {
  if (!(Test-Path -LiteralPath "$src\$file" -PathType Leaf)) { throw "客户端文件缺失：$file" }
}
$items=Get-ChildItem -LiteralPath $src -Force -Recurse
$bad=$items | Where-Object {
  $_.LinkType -or $_.Name -match '^(MindGapData|Profile|node_modules|\.git|\.env.*|unins\d+.*)$|\.(mgpack|mglegacy|pfx|pem|key|jks|gguf|p12|keystore)$'
} | Select-Object -First 1
if ($bad) { throw "程序目录中含有不可打包的文件：$($bad.FullName)" }
$bytes=($items | Where-Object { !$_.PSIsContainer } | Measure-Object Length -Sum).Sum
$longest=($items.FullName | Measure-Object -Property Length -Maximum).Maximum - $src.Length
$dest=[IO.Directory]::CreateDirectory([IO.Path]::GetFullPath($OutputDir,$PWD.Path)).FullName
if (($dest+'\').StartsWith($src+'\',[StringComparison]::OrdinalIgnoreCase)) {throw '请将安装包输出到客户端目录外。'}
$framework="$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319"
$csc="$framework\csc.exe"
if (!(Test-Path $csc)) {throw '缺少 Windows 自带的 .NET Framework 4.x 编译器。'}
$work=[IO.Path]::GetFullPath("$project\..\.work\setup")
$tmp=[IO.Directory]::CreateDirectory((Join-Path $work ([Guid]::NewGuid().ToString('N')))).FullName
$native="$project\native\windows"
$name="MindGap-Windows-x64-$version-Setup.exe"
$inventoryHash=(Get-FileHash -LiteralPath "$src\install-files.json" -Algorithm SHA256).Hash
try {
  @"
using System.Reflection;
[assembly: AssemblyVersion("$version.0")]
[assembly: AssemblyFileVersion("$version.0")]
[assembly: AssemblyProduct("知隙 MindGap")]
[assembly: AssemblyTitle("知隙 · 安装与卸载")]
[assembly: AssemblyCompany("MindGap")]
namespace Setup {
    static class Package {
        public const string Version = "$version";
        public const long Size = $bytes;
        public const int MaxSuffix = $longest;
        public const string InventoryHash = "$inventoryHash";
    }
}
"@ | Set-Content -LiteralPath "$tmp\Package.cs" -Encoding utf8BOM
  $common=@('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001','/utf8output',
    "/win32icon:$native\MindGap.ico","/win32manifest:$PSScriptRoot\setup.manifest",
    "/resource:$PSScriptRoot\Window.xaml,Window.xaml","/resource:$native\MindGap.ico,icon",
    "/lib:$framework\WPF",'/reference:PresentationCore.dll,PresentationFramework.dll,WindowsBase.dll,System.Xaml.dll,System.Windows.Forms.dll')
  $sources=@("$tmp\Package.cs","$PSScriptRoot\Program.cs","$PSScriptRoot\Window.cs","$PSScriptRoot\RetiredAssets.cs")
  & $csc @common '/define:MAINTENANCE' "/resource:$PSScriptRoot\closed.png,scene" "/out:$tmp\MindGap.Maintenance.exe" @sources
  if ($LASTEXITCODE) {throw '卸载界面编译失败。'}
  & $Compiler '/Q' "/DAppVersion=$version" "/DReleaseRoot=$src" "/DPackageRoot=$tmp" "$native\installer.iss"
  if ($LASTEXITCODE) {throw 'Inno Setup 构建失败。'}
  & $csc @common "/resource:$PSScriptRoot\open.png,scene" "/resource:$tmp\Engine.exe,engine" "/out:$tmp\$name" @sources
  if ($LASTEXITCODE) {throw '安装界面编译失败。'}
  Copy-Item -LiteralPath "$tmp\$name" -Destination "$dest\$name" -Force
  Write-Host "Windows 安装包：$dest\$name"
} finally {
  if ((Split-Path -Parent $tmp) -eq $work -and (Split-Path -Leaf $tmp) -match '^[a-f0-9]{32}$') {
    Remove-Item -LiteralPath $tmp -Recurse -Force
  }
}
