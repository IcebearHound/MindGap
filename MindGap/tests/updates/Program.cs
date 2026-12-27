using System.Text.Json;
using System.Diagnostics;
using System.IO.Compression;
using System.Security.Cryptography;
using MindGap;

static void Require(bool ok) { if (!ok) throw new InvalidOperationException(); }
// Only the staged test host runs this path. The worker must recognize its parent,
// take over after exit and boot the real packaged WebView with --portable.
if (args is ["--parent", string version, string package])
{
    var root=AppContext.BaseDirectory;
    Require(File.Exists(Path.Combine(root,"MindGapData","upgrade-test.txt")));
    using var file=File.OpenRead(package);
    var release=new AppUpdates.Release(version,"测试",file.Length,Convert.ToHexStringLower(SHA256.HashData(file)));
    var stage=UpdateFiles.Prepare(package,release);
    File.WriteAllText(Path.Combine(root,"upgrade-stage.txt"),stage);
    await UpdateFiles.HandOff(stage,true);
    return;
}
foreach (string name in new[]{"..","app/../x","app/COM3","app/evil:stream","app//x","data.json",
    "MindGapData/secret.dll","app\\index.html","app/abs. ","C:/x","app/evil.","unins000.exe","/app/foo"})
    Require(!UpdateFiles.Safe(name));
Require(AppUpdates.Trusted(new Uri("https://release-assets.githubusercontent.com/a")));
foreach (string url in new[]{"http://github.com","https://github.com.evil.test","https://x@github.com","https://github.com:8080"})
    Require(!AppUpdates.Trusted(new Uri(url)));
var feed = new { schema=1, version="0.10.10", summary="改善回放", windows=new { size=1024, sha256=new string('a',64) } };
var sample=JsonSerializer.Serialize(feed);
Require(AppUpdates.Parse(JsonDocument.Parse(sample).RootElement).Version=="0.10.10");
foreach (var bad in new[] {sample.Replace("1024","-10"),sample.Replace("0.10.10","0.10.10-beta"),
    sample.Replace("0.10.10","1.2"),sample.Replace("aa","zz")})
{
    try { AppUpdates.Parse(JsonDocument.Parse(bad).RootElement); throw new Exception("Invalid feed accepted."); }
    catch (InvalidDataException) { }
}
var folder=Directory.CreateTempSubdirectory("mindgap-updater-");
try
{
    var dest=folder.CreateSubdirectory("installed").FullName;
    var stage=folder.CreateSubdirectory("stage").FullName;
    Directory.CreateDirectory(Path.Combine(dest,"app"));
    Directory.CreateDirectory(Path.Combine(stage,"app"));
    Directory.CreateDirectory(Path.Combine(dest,"MindGapData"));
    string[] old=["app/index.html","app/old.js"];
    string[] next=["app/index.html","app/new.js"];
    string[] keep=["app/notes.txt","MindGapData/test.db","unins000.exe"];
    foreach (var item in old.Concat(keep)) File.WriteAllText(Path.Combine(dest,item),"original");
    foreach (var item in next) File.WriteAllText(Path.Combine(stage,item),"new");
    void Updated()
    {
        Require(!File.Exists(Path.Combine(dest,"app/old.js")));
        foreach (var item in next) Require(File.ReadAllText(Path.Combine(dest,item))=="new");
    }
    try
    {
        UpdateFiles.Replace(dest,stage,Path.Combine(folder.FullName,"backup"),[..old],[..next],()=>{
            Updated();
            throw new IOException("bad launch");
        });
        throw new Exception("Failed launch accepted.");
    }
    catch (IOException ex) when (ex.Message=="bad launch") { }
    Require(!File.Exists(Path.Combine(dest,"app/new.js")));
    foreach (var item in old.Concat(keep)) Require(File.ReadAllText(Path.Combine(dest,item))=="original");
    UpdateFiles.Replace(dest,stage,Path.Combine(folder.FullName,"retry"),[..old],[..next],Updated);
    foreach (var item in keep) Require(File.ReadAllText(Path.Combine(dest,item))=="original");
}
finally { folder.Delete(true); }

if (args is ["--check-live"])
{
    var updates=new AppUpdates(_=>{},CancellationToken.None);
    var result=await updates.Run("update.check",default,_=>Task.CompletedTask);
    Console.WriteLine(JsonSerializer.Serialize(result));
}
if (args is ["--upgrade", string previous, string candidate, string target])
{
    if (Mutex.TryOpenExisting(@"Local\MindGap.Study.0.Portable",out var running))
    {
        running.Dispose();
        throw new Exception("请先退出测试用的便携版。");
    }
    var sandbox=Directory.CreateTempSubdirectory("mindgap-portable-");
    Console.WriteLine(sandbox.FullName);
    ZipFile.ExtractToDirectory(previous,sandbox.FullName);
    var dest=sandbox.CreateSubdirectory("MindGap").FullName;
    var data=Directory.CreateDirectory(Path.Combine(dest,"MindGapData"));
    var note=Path.Combine(data.FullName,"upgrade-test.txt");
    File.WriteAllText(note,"保留测试资料");
    foreach (var path in Directory.GetFiles(AppContext.BaseDirectory,"UpdateTests.*"))
        File.Copy(path,Path.Combine(dest,Path.GetFileName(path)));
    // The previous package ships its own hostfxr. Run the test parent with that runtime.
    foreach (var suffix in new[] { ".runtimeconfig.json", ".deps.json" })
        File.Copy(Path.Combine(dest,"MindGap"+suffix),Path.Combine(dest,"UpdateTests"+suffix),true);
    var exe=Path.Combine(dest,"MindGap.exe");
    File.Copy(Path.Combine(dest,"UpdateTests.exe"),exe,true);
    using var oldHost=Process.Start(new ProcessStartInfo(exe) {
        UseShellExecute=false, WorkingDirectory=dest, CreateNoWindow=true,
        ArgumentList={"--parent",target,Path.GetFullPath(candidate)}
    })!;
    await oldHost.WaitForExitAsync();
    if (oldHost.ExitCode!=0) throw new Exception("Update handoff failed: "+oldHost.ExitCode);
    var stage=File.ReadAllText(Path.Combine(dest,"upgrade-stage.txt"));
    var complete=Path.Combine(Directory.GetParent(stage)!.FullName,"complete");
    for (int i=0;i<300 && !File.Exists(complete);i++) await Task.Delay(1000);
    Require(File.Exists(complete) && File.ReadAllText(note)=="保留测试资料");
    Require(Directory.Exists(Path.Combine(data.FullName,"Profile")));
    var newHost=Process.GetProcessesByName("MindGap").Single(p=>!p.HasExited &&
        StringComparer.OrdinalIgnoreCase.Equals(p.MainModule?.FileName,exe));
    Require(newHost.CloseMainWindow() && newHost.WaitForExit(30000));
    Console.WriteLine("Portable upgrade, WebView health, data directory and close handshake OK.");
}
Console.WriteLine("Manifest, origin, traversal, rollback and preservation tests passed.");
