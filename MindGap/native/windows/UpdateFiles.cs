using System.Diagnostics;
using System.IO.Compression;
using System.Reflection;
using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace MindGap;

internal static class UpdateFiles
{
    const string Manifest = "install-files.json";
    const string Maintenance = @"Local\MindGap.Study.Updating";
    static readonly StringComparer Names = StringComparer.OrdinalIgnoreCase;
    static readonly string Root = AppContext.BaseDirectory;
    static readonly string[] Required = ["MindGap.exe","MindGap.dll","coreclr.dll","app/index.html","app/third-party.md"];

    // Paths are relative to the package root, never supplied by the WebView.
    internal static bool Safe(string name)
    {
        var parts=name.Split('/');
        if (name.Length>240 || parts.Any(part=>part.Length==0 || part.EndsWith('.') || part.EndsWith(' ') ||
            part.IndexOfAny(Path.GetInvalidFileNameChars())>=0 ||
            Regex.IsMatch(part,@"^(con|aux|prn|nul|com\d|lpt\d)(\.|$)",RegexOptions.IgnoreCase))) return false;
        if (parts.Length==1) return name is Manifest or "MindGap.exe" or "createdump.exe" or
            "MindGap.deps.json" or "MindGap.runtimeconfig.json" or "使用说明.txt" || name.EndsWith(".dll");
        return parts[0] is "app" or "Licenses" or "runtimes" ||
            (parts.Length==2 && Regex.IsMatch(parts[0],"^[a-z]{2}(-[A-Za-z]{2,4})?$") && name.EndsWith(".resources.dll"));
    }

    static string PathFor(string root,string name)
    {
        if (!Safe(name)) throw new InvalidDataException();
        var path=root;
        foreach (string part in name.Split('/'))
        {
            path=Path.Combine(path,part);
            try
            {
                if ((File.GetAttributes(path)&FileAttributes.ReparsePoint)!=0) throw new InvalidDataException();
            }
            catch (FileNotFoundException) { }
            catch (DirectoryNotFoundException) { }
        }
        return path;
    }

    static string VersionAt(string root) =>
        AssemblyName.GetAssemblyName(Path.Combine(root,"MindGap.dll")).Version!.ToString(3);

    static HashSet<string> Inventory(string root)
    {
        using var json=JsonDocument.Parse(File.ReadAllBytes(PathFor(root,Manifest)));
        var files=new HashSet<string>(Names) { Manifest };
        if (json.RootElement.GetProperty("version").GetString()!=VersionAt(root)) throw new InvalidDataException();
        foreach (var item in json.RootElement.GetProperty("files").EnumerateArray())
        {
            var name=item.GetString()!;
            if (!Safe(name) || !files.Add(name)) throw new InvalidDataException();
        }
        if (!Required.All(files.Contains)) throw new InvalidDataException();
        return files;
    }

    internal static string Prepare(string zip,AppUpdates.Release release)
    {
        using var stream=File.OpenRead(zip);
        if (stream.Length!=release.Size || Convert.ToHexStringLower(SHA256.HashData(stream))!=release.Digest ||
            Version.Parse(release.Version)<=Version.Parse(AppUpdates.Current)) throw new InvalidDataException();
        stream.Position=0;
        using var archive=new ZipArchive(stream,ZipArchiveMode.Read);
        var files=new HashSet<string>(Names);
        long total=0;
        foreach (var item in archive.Entries)
        {
            if (!item.FullName.StartsWith("MindGap/",StringComparison.Ordinal) ||
                !Safe(item.FullName[8..]) || !files.Add(item.FullName[8..]) ||
                ((item.ExternalAttributes>>16)&0xf000)==0xa000 ||
                (item.ExternalAttributes & (int)FileAttributes.ReparsePoint)!=0 ||
                item.Length>1073741824 || (total+=item.Length)>1073741824)
                throw new InvalidDataException();
        }
        var job=Path.Combine(AppUpdates.Jobs,Guid.NewGuid().ToString("N"));
        var stage=Path.Combine(job,"MindGap");
        Directory.CreateDirectory(job);
        try
        {
            archive.ExtractToDirectory(job);
            if (VersionAt(stage)!=release.Version || !files.SetEquals(Inventory(stage))) throw new InvalidDataException();
            ValidateTargets(Root,files,Inventory(Root));
            return stage;
        }
        catch { Directory.Delete(job,true); throw; }
    }

    static void ValidateTargets(string root,HashSet<string> next,HashSet<string> old)
    {
        foreach (string name in next.Union(old,Names))
        {
            var path=PathFor(root,name);
            if (Directory.Exists(path) || File.Exists(path) && !old.Contains(name))
                throw new InvalidOperationException("有同名的非程序文件。请保留资料，从发布页手动升级。");
        }
        // A read-only installation must never be asked to quit.
        using var probe=new FileStream(Path.Combine(root,Path.GetRandomFileName()),FileMode.CreateNew,
            FileAccess.Write,FileShare.None,1,FileOptions.DeleteOnClose);
    }

    static Process Start(string root, params string[] args)
    {
        var info=new ProcessStartInfo(Path.Combine(root,"MindGap.exe")) { WorkingDirectory=root, UseShellExecute=false };
        foreach (var arg in args) info.ArgumentList.Add(arg);
        return Process.Start(info) ?? throw new IOException();
    }

    static string Signal(string id) => @"Local\MindGap.Study.Update."+id;
    internal static async Task HandOff(string stage,bool portable)
    {
        var id=Guid.NewGuid().ToString("N");
        using var ready=new EventWaitHandle(false,EventResetMode.AutoReset,Signal(id));
        using var worker=Start(stage,"--apply-update",Environment.ProcessId.ToString(),id,portable?"portable":"local");
        if (!await Task.Run(()=>ready.WaitOne(12000)))
        {
            if (!worker.HasExited) worker.Kill();
            throw new InvalidOperationException("更新程序未就绪。请关闭其他知隙窗口，再重试。");
        }
    }

    internal static bool InProgress()
    {
        if (!Mutex.TryOpenExisting(Maintenance,out var gate)) return false;
        gate.Dispose();
        return true;
    }

    internal static void Ready(string? id)
    {
        if (Guid.TryParseExact(id,"N",out _) && EventWaitHandle.TryOpenExisting(Signal(id),out var ready))
            using (ready) ready.Set();
    }

    // The worker runs from the verified package, outside the directory being replaced.
    // Resolve the destination from the live parent, not from a command-line path.
    internal static void Apply(string[] args)
    {
        using var gate=new Mutex(true,Maintenance,out var first);
        if (!first || args.Length!=4 || !int.TryParse(args[1],out int pid) || !Guid.TryParseExact(args[2],"N",out _)) return;
        var job=Directory.GetParent(Path.TrimEndingDirectorySeparator(Root))!;
        if (!Names.Equals(job.Parent?.FullName,AppUpdates.Jobs) || !Guid.TryParseExact(job.Name,"N",out _)) return;
        bool portable=args[3]=="portable";
        using var parent=Process.GetProcessById(pid);
        var exe=parent.MainModule!.FileName;
        if (!Names.Equals(Path.GetFileName(exe),"MindGap.exe")) return;
        var dest=Path.GetDirectoryName(exe)!;
        var next=Inventory(Root);
        var old=Inventory(dest);
        if (Version.Parse(VersionAt(dest))>=Version.Parse(AppUpdates.Current)) return;
        ValidateTargets(dest,next,old);
        using (var ready=EventWaitHandle.OpenExisting(Signal(args[2]))) ready.Set();
        if (!parent.WaitForExit(30000)) return;
        string[] mode=portable ? ["--portable"] : [];
        using var window=new Form {
            Text="知隙 · MindGap", StartPosition=FormStartPosition.CenterScreen,
            FormBorderStyle=FormBorderStyle.FixedDialog, ControlBox=false,
            ClientSize=new Size(350,108), BackColor=Color.White, Padding=new Padding(24)
        };
        window.Controls.Add(new Label { Dock=DockStyle.Fill, Text="正在更新知隙，请稍候。完成后将自动打开。",
            TextAlign=ContentAlignment.MiddleLeft, ForeColor=Color.FromArgb(32,38,64) });
        window.Controls.Add(new ProgressBar { Dock=DockStyle.Bottom, Height=6, Style=ProgressBarStyle.Marquee });
        Exception? failure=null;
        bool done=false;
        window.FormClosing+=(_,e)=>e.Cancel=!done;
        window.Shown+=async (_,_)=>{
            try
            {
                await Task.Run(()=>Replace(dest,Root,Path.Combine(job.FullName,"backup"),old,next,()=>Launch(dest,mode)));
            }
            catch (Exception ex) { failure=ex; }
            finally { done=true; window.Close(); }
        };
        Application.Run(window);
        if (failure is not null)
        {
            gate.Dispose(); // The restored copy must be allowed to open before showing the failure.
            if (failure is not AggregateException) Start(dest,mode);
            MessageBox.Show(failure is AggregateException ? "自动恢复未完成，请先关闭知隙再从备份恢复："+job.FullName :
                "未能启动新版，已保留原版。请关闭其他知隙窗口，检查空间和目录权限后重试。","知隙更新");
            return;
        }
        try { File.WriteAllText(Path.Combine(job.FullName,"complete"),""); }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
    }

    static void Launch(string dest,string[] mode)
    {
        var id=Guid.NewGuid().ToString("N");
        using var ready=new EventWaitHandle(false,EventResetMode.AutoReset,Signal(id));
        using var app=Start(dest, [..mode,"--updated",id]);
        for (int i=0;i<180 && !app.HasExited;i++)
        {
            if (!ready.WaitOne(250)) continue;
            if (!app.WaitForExit(2000)) return;
        }
        if (!app.HasExited) { app.Kill(); app.WaitForExit(10000); }
        throw new IOException();
    }

    static void Put(string source,string target)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(target)!);
        var temp=target+"."+Guid.NewGuid().ToString("N")+".tmp";
        try { File.Copy(source,temp); File.Move(temp,target,true); }
        finally { File.Delete(temp); }
    }

    internal static void Replace(string dest,string stage,string backup,HashSet<string> old,HashSet<string> next,Action launch)
    {
        var existing=new HashSet<string>(Names);
        foreach (var name in old)
        {
            var file=PathFor(dest,name);
            if (!File.Exists(file)) continue;
            Put(file,PathFor(backup,name));
            existing.Add(name);
        }
        var changed=new Stack<string>();
        try
        {
            foreach (var name in next.Union(old,Names))
            {
                var target=PathFor(dest,name);
                if (next.Contains(name)) Put(PathFor(stage,name),target);
                else if (existing.Contains(name)) File.Delete(target);
                else continue;
                changed.Push(name);
            }
            launch();
        }
        catch (Exception error)
        {
            try
            {
                foreach (var name in changed)
                {
                    var target=PathFor(dest,name);
                    if (existing.Contains(name)) Put(PathFor(backup,name),target);
                    else File.Delete(target);
                }
            }
            catch (Exception recovery) { throw new AggregateException(error,recovery); }
            throw;
        }
    }

    internal static void Cleanup()
    {
        try
        {
            if (!Directory.Exists(AppUpdates.Jobs)) return;
            foreach (var entry in new DirectoryInfo(AppUpdates.Jobs).EnumerateFileSystemInfos())
            {
                if (entry.Attributes.HasFlag(FileAttributes.ReparsePoint)) continue;
                if (entry is FileInfo f && f.Extension==".zip" && Guid.TryParseExact(Path.GetFileNameWithoutExtension(f.Name),"N",out _) &&
                    f.LastWriteTimeUtc<DateTime.UtcNow.AddDays(-1)) f.Delete();
                if (entry is DirectoryInfo d && Guid.TryParseExact(d.Name,"N",out _) && File.Exists(Path.Combine(d.FullName,"complete")))
                    d.Delete(true);
            }
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
    }
}
