#requires -Version 7.2
[CmdletBinding()]
param(
    [string] $WebRoot = (Join-Path $PSScriptRoot '..\dist'),
    [string] $OutputApk,
    [switch] $Release
)

# Uses only the JDK and official Android SDK command-line tools. No global Android
# settings, signing configuration, Gradle daemon, emulator or ADB are required.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$project = (Resolve-Path "$PSScriptRoot\..").Path
$source = "$project\native\android\app\src\main"
$work = [IO.Path]::GetFullPath("$project\..\.work\android")
$version = (Get-Content "$project\package.json" -Raw | ConvertFrom-Json).version
if (!$OutputApk) {
    $OutputApk = "$project\..\release\MindGap-Android-$version.apk"
}
$OutputApk = [IO.Path]::GetFullPath($OutputApk, $PWD.Path)
if ([IO.Path]::GetExtension($OutputApk) -ne '.apk') { throw 'OutputApk 必须为 .apk 文件。' }
if (!(Test-Path -LiteralPath "$WebRoot\index.html" -PathType Leaf)) {
    throw '找不到 WebRoot\index.html。请先在 MindGap 执行 npm run build。'
}
$WebRoot = (Resolve-Path -LiteralPath $WebRoot).Path
if ($OutputApk.StartsWith("$WebRoot\", [StringComparison]::OrdinalIgnoreCase)) {
    throw '请将 APK 输出到 WebRoot 之外。'
}
if ($Release -and $WebRoot -ne "$project\dist") {
    throw '正式签名仅支持本项目 dist 构建。'
}
$bad = Get-ChildItem -LiteralPath $WebRoot -Force -Recurse | Where-Object {
    $_.LinkType -or $_.Name -match '^(node_modules|\.git|\.env.*)$|\.(apk|jks|keystore|pfx|p12|pem|key|map)$'
} | Select-Object -First 1
if ($bad) { throw "WebRoot 含不应打包的文件：$($bad.Name)" }

if (!$env:JAVA_HOME -or !$env:ANDROID_HOME) { throw '请设置 JAVA_HOME (JDK 17) 与 ANDROID_HOME (SDK 36)。' }
$jdk = "$env:JAVA_HOME\bin"
$tools = "$env:ANDROID_HOME\build-tools\36.0.0"
$platform = "$env:ANDROID_HOME\platforms\android-36\android.jar"
foreach ($path in @("$jdk\javac.exe", "$jdk\keytool.exe", $platform,
    "$tools\aapt2.exe", "$tools\lib\d8.jar", "$tools\zipalign.exe", "$tools\lib\apksigner.jar")) {
    if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw "缺少工具：$path" }
}

function Run([string]$binary) {
    & $binary @args
    if ($LASTEXITCODE) { throw "$([IO.Path]::GetFileName($binary)) 构建失败 ($LASTEXITCODE)。" }
}
function SignTool {
    Run "$jdk\java.exe" -jar "$tools\lib\apksigner.jar" @args
}

$build = Join-Path $work ([Guid]::NewGuid().ToString('N'))
$manifest = "$source\AndroidManifest.xml"
[xml]$app = Get-Content -LiteralPath $manifest -Raw -Encoding utf8
if ($app.manifest.versionName -ne $version) { throw 'AndroidManifest.xml 与 package.json 的版本号不一致。' }

try {
    foreach ($folder in ('gen','classes','dex')) { [void][IO.Directory]::CreateDirectory("$build\$folder") }
    Write-Host "MindGap Android $version | 编译资源和本地界面"
    Run "$tools\aapt2.exe" compile --dir "$source\res" -o "$build\resources.zip"
    Run "$tools\aapt2.exe" link -I $platform --manifest $manifest --custom-package cn.mindgap.study --java "$build\gen" -o "$build\packed.apk" "$build\resources.zip"
    $sources = (Get-ChildItem -Recurse -File "$source\java","$build\gen" -Filter '*.java').FullName
    Run "$jdk\javac.exe" '-J-Duser.language=en' -encoding UTF-8 -source 8 -target 8 -bootclasspath $platform -classpath "$tools\core-lambda-stubs.jar" -d "$build\classes" @sources
    Run "$jdk\jar.exe" cf "$build\classes.jar" -C "$build\classes" .
    Run "$jdk\java.exe" -Xmx512m -cp "$tools\lib\d8.jar" com.android.tools.r8.D8 --release --min-api $app.manifest.'uses-sdk'.minSdkVersion --lib $platform --output "$build\dex" "$build\classes.jar"

    $zip = [IO.Compression.ZipFile]::Open("$build\packed.apk", 'Update')
    try {
        # Windows aapt2 -A can encode nested asset paths with backslashes. Android
        # AssetManager needs forward slashes for Vite chunks, fonts and worker models.
        foreach ($file in Get-ChildItem -LiteralPath $WebRoot -File -Recurse) {
            $relative = [IO.Path]::GetRelativePath($WebRoot, $file.FullName).Replace('\','/')
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file.FullName, "assets/$relative")
        }
        foreach ($file in Get-ChildItem "$build\dex" -File -Filter '*.dex') {
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file.FullName, $file.Name)
        }
        foreach ($entry in 'classes.dex','assets/index.html','AndroidManifest.xml','resources.arsc') {
            if (!$zip.GetEntry($entry)) { throw "APK 缺少 $entry" }
        }
    } finally { $zip.Dispose() }
    $zip = [IO.Compression.ZipFile]::OpenRead("$build\packed.apk")
    try {
        foreach ($file in Get-ChildItem -LiteralPath $WebRoot -File -Recurse) {
            $relative = [IO.Path]::GetRelativePath($WebRoot, $file.FullName).Replace('\','/')
            $entry = $zip.GetEntry("assets/$relative")
            if (!$entry -or $entry.Length -ne $file.Length) { throw "APK 资源打包错误：$relative" }
        }
    } finally { $zip.Dispose() }
    Run "$tools\zipalign.exe" -f 4 "$build\packed.apk" "$build\aligned.apk"

    if ($Release) {
        $required = @('KEYSTORE','KEY_ALIAS','STORE_PASS','KEY_PASS')
        $provided = @($required | Where-Object { [Environment]::GetEnvironmentVariable("MINDGAP_ANDROID_$_") })
        if ($provided.Count) {
            foreach ($variable in $required) {
                if ($variable -notin $provided) { throw "未设置 MINDGAP_ANDROID_$variable，停止正式签名。" }
            }
            $keystore = (Resolve-Path -LiteralPath $env:MINDGAP_ANDROID_KEYSTORE).Path
            $alias = $env:MINDGAP_ANDROID_KEY_ALIAS
            $storePass = 'env:MINDGAP_ANDROID_STORE_PASS'
            $keyPass = 'env:MINDGAP_ANDROID_KEY_PASS'
        } else {
            # A pre-provisioned release identity. Never mint a replacement or
            # silently fall back to the developer key on a different computer.
            if ($app.manifest.package -ne 'cn.mindgap.study.app') { throw '正式应用标识不符。' }
            $signing = Join-Path $env:LOCALAPPDATA 'MindGap\Signing\cn.mindgap.study.app'
            $keystore = Join-Path $signing 'release.p12'
            $passwordFile = Join-Path $signing 'release.dpapi'
            if (!(Test-Path -LiteralPath $keystore -PathType Leaf) -or !(Test-Path -LiteralPath $passwordFile -PathType Leaf)) {
                throw '未配置正式签名。请在原发布账户下构建，或设置四项 MINDGAP_ANDROID_* 环境变量。'
            }
            $secret = Get-Content -LiteralPath $passwordFile | ConvertTo-SecureString
            $env:MINDGAP_LOCAL_SIGNING_PASS = [Net.NetworkCredential]::new('', $secret).Password
            $alias = 'mindgap-release'
            $storePass = $keyPass = 'env:MINDGAP_LOCAL_SIGNING_PASS'
        }
        Write-Host '使用指定的正式签名。'
    } else {
        # Separate, Windows-user-scoped developer identity. Do not publish this folder.
        $keystore = "$work\development.p12"
        $passwordFile = "$work\development.dpapi"
        $alias = 'mindgap-dev'
        if (!(Test-Path -LiteralPath $keystore)) {
            $env:MINDGAP_DEV_PASS = [Convert]::ToBase64String([Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
            $env:MINDGAP_DEV_PASS | ConvertTo-SecureString -AsPlainText -Force | ConvertFrom-SecureString | Set-Content $passwordFile
            Run "$jdk\keytool.exe" '-J-Duser.language=en' -genkeypair -storetype PKCS12 -keystore $keystore '-storepass:env' MINDGAP_DEV_PASS -alias $alias -keyalg RSA -keysize 3072 -validity 10000 -dname 'CN=MindGap Local Development'
        } else {
            $secret = Get-Content -LiteralPath $passwordFile | ConvertTo-SecureString
            $env:MINDGAP_DEV_PASS = [Net.NetworkCredential]::new('', $secret).Password
        }
        $storePass = $keyPass = 'env:MINDGAP_DEV_PASS'
        Write-Host '本地开发签名，仅供安装体验与测试。'
    }
    SignTool sign --ks $keystore --ks-key-alias $alias --ks-pass $storePass --key-pass $keyPass --v4-signing-enabled false --out "$build\signed.apk" "$build\aligned.apk"
    $details = SignTool verify --verbose --print-certs "$build\signed.apk"
    if ($Release) {
        $expected = (Get-Content -LiteralPath "$project\native\android\release.sha256" -Raw).Trim()
        $signers = @($details | Where-Object { $_ -match '^Signer #\d+ certificate SHA-256 digest:' })
        if ($expected -notmatch '^[0-9a-f]{64}$' -or $signers.Count -ne 1 -or $signers[0] -ne "Signer #1 certificate SHA-256 digest: $expected") {
            throw 'APK 证书与当前正式版不符，停止输出。'
        }
    }
    $details | Where-Object { $_ -match '^(Verif|Number of signers|Signer #1 certificate SHA-256)' }
    Run "$tools\zipalign.exe" -c 4 "$build\signed.apk"
    [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($OutputApk))
    [IO.File]::Copy("$build\signed.apk", $OutputApk, $true)
    Write-Host "Android APK: $OutputApk"
} finally {
    if ($Release -and (Get-Variable -Name signing -Scope Local -ErrorAction SilentlyContinue)) {
        Remove-Item Env:\MINDGAP_LOCAL_SIGNING_PASS -ErrorAction SilentlyContinue
    }
    if (!$Release) { Remove-Item Env:\MINDGAP_DEV_PASS -ErrorAction SilentlyContinue }
    if (Test-Path -LiteralPath $build) {
        $target = (Resolve-Path -LiteralPath $build).Path
        if ([IO.Path]::GetDirectoryName($target) -eq $work -and [IO.Path]::GetFileName($target) -match '^[a-f0-9]{32}$') {
            Remove-Item -LiteralPath $target -Recurse -Force
        }
    }
}
