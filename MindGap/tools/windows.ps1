#requires -Version 7.2
[CmdletBinding()]
param(
  [string]$Compiler,
  [switch]$PortableOnly,
  [switch]$NoRestore,
  [string]$Destination
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$project=(Resolve-Path "$PSScriptRoot\..").Path
$version=(Get-Content "$project\package.json" -Raw | ConvertFrom-Json).version
$csproj="$project\native\windows\MindGap.csproj"
[xml]$meta=Get-Content -LiteralPath $csproj -Raw
if ($version -ne $meta.Project.PropertyGroup.Version) {throw '客户端版本号不一致'}
$work=[IO.Path]::GetFullPath("$project\..\.work\windows")
$bundle=Join-Path $work ([Guid]::NewGuid().ToString('N'))
$publish=Join-Path $bundle 'MindGap'
if(!$Destination){$Destination="$project\..\release"}
$dest=[IO.Path]::GetFullPath($Destination,$PWD.Path)
if ($dest.StartsWith("$project\dist",[StringComparison]::OrdinalIgnoreCase)) {throw '发行目录不得位于 dist 下。'}
foreach($asset in 'index.html','third-party.md','logo.svg','reader\pdf\worker.js'){
  if(!(Test-Path -LiteralPath "$project\dist\$asset" -PathType Leaf)){throw '请先在 MindGap 目录运行 npm run build。'}
}
$private=Get-ChildItem "$project\dist" -Force -Recurse |Where-Object {
  $_.LinkType -or $_.Name -match '^(node_modules|\.git|\.env.*)$|\.(apk|jks|keystore|pfx|p12|pem|key|map|mgpack|mglegacy)$'
} |Select-Object -First 1
if($private){throw "dist 含不应分发的文件：$($private.Name)"}
$dotnet=(Get-Command dotnet -CommandType Application | Select-Object -First 1).Source
$runtime=Split-Path -Parent $dotnet
if(!$PortableOnly -and !$Compiler){
  if($env:ISCC_EXE){$Compiler=$env:ISCC_EXE}
  if(!$Compiler){$Compiler=(Get-Command iscc.exe -ErrorAction Ignore|Select-Object -First 1 -ExpandProperty Source)}
  if(!$Compiler){
    foreach($base in @($env:ProgramFiles, ${env:ProgramFiles(x86)}, "$env:LOCALAPPDATA\Programs")){
      foreach($v in 7,6){$tool=Join-Path $base "Inno Setup $v\ISCC.exe"; if(Test-Path -LiteralPath $tool){$Compiler=$tool; break}}
      if($Compiler){break}
    }
  }
  if(!$Compiler){throw '缺少 Inno Setup。设置 ISCC_EXE 或通过 -Compiler 指定 ISCC.exe，亦可用 -PortableOnly。'}
}
[void][IO.Directory]::CreateDirectory($dest)
[void][IO.Directory]::CreateDirectory($publish)
try{
  $opts=@('publish',$csproj,'-r','win-x64','-c','Release','--self-contained','true','-p:DebugType=None','-p:DebugSymbols=false','-o',$publish)
  if($NoRestore){$opts+='--no-restore'}
  & $dotnet @opts
  if($LASTEXITCODE){throw 'Windows 客户端编译失败。'}
  foreach($f in 'MindGap.exe','WebView2Loader.dll','app\index.html','app\third-party.md','coreclr.dll'){
    if(!(Test-Path -LiteralPath "$publish\$f" -PathType Leaf)){throw "构建产物缺失：$f"}
  }
  $legal="$publish\Licenses"
  [void][IO.Directory]::CreateDirectory($legal)
  Copy-Item -LiteralPath "$runtime\LICENSE.txt" -Destination "$legal\dotnet-LICENSE.txt"
  Copy-Item -LiteralPath "$runtime\ThirdPartyNotices.txt" -Destination "$legal\dotnet-ThirdPartyNotices.txt"
  $packages=if($env:NUGET_PACKAGES){$env:NUGET_PACKAGES}else{"$env:USERPROFILE\.nuget\packages"}
  $webview=$meta.SelectSingleNode('//PackageReference[@Include="Microsoft.Web.WebView2"]').Version
  foreach($notice in 'LICENSE','NOTICE'){
    Copy-Item -LiteralPath "$packages\microsoft.web.webview2\$webview\$notice.txt" -Destination "$legal\WebView2-$notice.txt"
  }
  foreach($xml in 'Microsoft.Web.WebView2.Core.xml','Microsoft.Web.WebView2.WinForms.xml'){
    if(Test-Path -LiteralPath "$publish\$xml"){Remove-Item -LiteralPath "$publish\$xml"}
  }
  $brief=@'
知隙 · MindGap
双击 MindGap.exe。需要 Windows x64 和 Microsoft Edge WebView2 Evergreen 运行时。
解压包需要先完整解压，不要只复制 EXE。
默认资料：%LOCALAPPDATA%\MindGap\Study。安装版和解压版默认共用当前用户的资料。
如果希望分开保管，可在可写目录下用 MindGap.exe --portable 启动，资料保存在程序旁边的 MindGapData。
换机、删除文件夹或清理数据前，请在「资料接力」导出完整备份并检查。请勿把带个人资料的程序文件夹直接分享给他人。
组件许可见 Licenses 及 app\third-party.md。安装程序由 Inno Setup 制作，https://jrsoftware.org/。
'@
  Set-Content -LiteralPath "$publish\使用说明.txt" -Value $brief -Encoding utf8BOM
  $inventory = @(Get-ChildItem -LiteralPath $publish -File -Recurse | ForEach-Object {
    [IO.Path]::GetRelativePath($publish,$_.FullName).Replace('\','/')
  } | Sort-Object)
  @{version=$version;files=$inventory} | ConvertTo-Json |
    Set-Content -LiteralPath "$publish\install-files.json" -Encoding utf8NoBOM
  if(!$PortableOnly){
    & $Compiler '/Qp' "/DAppVersion=$version" "/DReleaseRoot=$publish" "/DPackageRoot=$bundle" "$project\native\windows\installer.iss"
    if($LASTEXITCODE){throw '安装程序构建失败。'}
  }
  $name="MindGap-Windows-x64-$version"
  $portable="$name.zip"
  [IO.Compression.ZipFile]::CreateFromDirectory($publish,"$bundle\$portable",[IO.Compression.CompressionLevel]::Fastest,$true)
  if(!$PortableOnly){
    Copy-Item -LiteralPath "$bundle\$name-Setup.exe" -Destination "$dest\$name-Setup.exe" -Force
    Write-Host "Windows 安装包：$dest\$name-Setup.exe"
  }
  Copy-Item -LiteralPath "$bundle\$portable" -Destination "$dest\$portable" -Force
  Write-Host "Windows 解压包：$dest\$portable"
}finally{
  $actual=(Resolve-Path -LiteralPath $bundle).Path
  if((Split-Path -Parent $actual) -eq $work -and (Split-Path -Leaf $actual) -match '^[a-f0-9]{32}$'){
    Remove-Item -LiteralPath $actual -Recurse -Force
  }
}
