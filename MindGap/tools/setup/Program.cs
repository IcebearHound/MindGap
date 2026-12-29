using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows;
using Microsoft.Win32;

namespace Setup
{
    static class Program
    {
        const string Key = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\{5AD1EE2E-B06B-4705-9D2D-B1996016EE5A}_is1";
        internal static readonly string Local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
        internal static readonly string DefaultDir = Path.Combine(Local, "Programs", "MindGap");
        internal static readonly string Study = Path.Combine(Local, "MindGap", "Study");
        internal static readonly string Shortcut = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "知隙 MindGap.lnk");

        internal static Stream Resource(string name)
        {
            return Assembly.GetExecutingAssembly().GetManifestResourceStream(name);
        }

        internal static string ReadInstall(string name)
        {
            using (var key = Registry.CurrentUser.OpenSubKey(Key))
                return key == null ? "" : Convert.ToString(key.GetValue(name));
        }

        internal static bool WebViewAvailable()
        {
            const string id = @"Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}";
            foreach (var key in new[] { @"HKEY_LOCAL_MACHINE\SOFTWARE\WOW6432Node\", @"HKEY_CURRENT_USER\Software\" })
            {
                Version version;
                if (Version.TryParse(Registry.GetValue(key + id, "pv", null) as string, out version) && version.Major > 0)
                    return true;
            }
            return false;
        }

        internal static void CheckClosed()
        {
            foreach (var suffix in new[] { "Local", "Portable" })
            {
                Mutex mutex;
                if (Mutex.TryOpenExisting(@"Local\MindGap.Study.0." + suffix, out mutex))
                {
                    mutex.Dispose();
                    throw new IOException("请先保存录音并退出知隙，包括解压版，再重试。");
                }
            }
        }

        internal static string Size(long bytes)
        {
            if (bytes >= 1073741824L) return (bytes / 1073741824.0).ToString("0.##") + " GB";
            if (bytes >= 1048576) return (bytes / 1048576.0).ToString("0.#") + " MB";
            if (bytes >= 1024) return (bytes / 1024.0).ToString("0.#") + " KB";
            return bytes + " B";
        }

        static bool Same(string a, string b)
        {
            return string.Equals(a.TrimEnd('\\'), b.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);
        }

        static bool Inside(string child, string parent)
        {
            return (child.TrimEnd('\\') + "\\").StartsWith(parent.TrimEnd('\\') + "\\", StringComparison.OrdinalIgnoreCase);
        }

        internal static string Validate(string value, string installed, long bytes, out long free)
        {
            var dir = value.Trim().TrimEnd('\\');
            if (!Regex.IsMatch(dir, @"^[a-zA-Z]:\\[^\\]") || dir.Substring(3).Split('\\').Any(part =>
                part.Length == 0 || part.Trim() != part || part.EndsWith(".") ||
                part.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 ||
                Regex.IsMatch(part, @"^(CON|PRN|NUL|AUX|COM[1-9]|LPT[1-9])(\.|$)", RegexOptions.IgnoreCase)))
                throw new IOException(@"请选择本机磁盘中的文件夹，例如 D:\Apps\MindGap。");
            dir = Path.GetFullPath(dir);
            if (dir.Length + Package.MaxSuffix >= 260)
                throw new IOException("安装路径过长，请选择层级更少的文件夹。");
            if (Inside(dir, Study) || Inside(Study, dir) || Inside(dir, Environment.GetFolderPath(Environment.SpecialFolder.Windows)))
                throw new IOException("请选择学习资料和 Windows 系统目录以外的文件夹。");
            if (installed != "" && !Same(dir, installed))
                throw new IOException("请先卸载已安装的知隙，再更改安装位置。");
            var drive = new DriveInfo(Path.GetPathRoot(dir));
            if (!drive.IsReady || drive.DriveType == DriveType.Network)
                throw new IOException("磁盘未就绪，请选择本机可用磁盘。");
            free = drive.AvailableFreeSpace;
            if (free < bytes) throw new IOException("安装盘空间不足，请释放空间后重试。");
            if (File.Exists(dir)) throw new IOException("该路径是文件，请选择文件夹。");
            if (installed == "" && Directory.Exists(dir) && Directory.EnumerateFileSystemEntries(dir).Any())
                throw new IOException("文件夹已有内容，请选择空文件夹或新建子目录。");
            return dir;
        }

        internal static void CheckWritable(string dir)
        {
            var parent = dir;
            while (!Directory.Exists(parent)) parent = Path.GetDirectoryName(parent);
            var probe = Path.Combine(parent, ".mindgap-" + Guid.NewGuid().ToString("N"));
            using (File.Create(probe, 1, FileOptions.DeleteOnClose)) { }
        }

        internal static string Quote(string value)
        {
            if (value.Contains("\"")) throw new ArgumentException("参数中包含无效的双引号。");
            return "\"" + value + new string('\\', value.Length - value.TrimEnd('\\').Length) + "\"";
        }

        internal static void CheckPath(string path)
        {
            for (var p = path; p != null; p = Path.GetDirectoryName(p))
                if ((File.GetAttributes(p) & FileAttributes.ReparsePoint) != 0)
                    throw new IOException("检测到目录链接，已跳过此清理项。");
        }

        internal static int RunEngine(string args, IProgress<int> progress, string target)
        {
            var previous = RetiredAssets.BeforeInstall(target);
            string dir = Path.Combine(Path.GetTempPath(), "MindGap-" + Guid.NewGuid().ToString("N"));
            string engine = Path.Combine(dir, "Setup.exe");
            string report = Path.Combine(dir, "progress");
            Directory.CreateDirectory(dir);
            try
            {
                using (var resource = Resource("engine"))
                using (var file = new FileStream(engine, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                    resource.CopyTo(file);
                using (var process = Process.Start(new ProcessStartInfo(engine, args) { UseShellExecute = false }))
                {
                    while (!process.WaitForExit(150))
                    {
                        if (progress == null || !File.Exists(report)) continue;
                        try
                        {
                            int percent;
                            if (int.TryParse(File.ReadAllText(report), out percent))
                                progress.Report(Math.Min(99, percent));
                        }
                        catch (IOException) { } // Inno is replacing the progress value.
                    }
                    if (process.ExitCode == 0 && previous != null) previous.AfterInstall();
                    return process.ExitCode;
                }
            }
            finally
            {
                try { File.Delete(report); File.Delete(engine); Directory.Delete(dir); }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }

        internal static void StartUninstaller(string installed)
        {
            // Accept only an Inno uninstaller in the registered application folder.
            var match = Regex.Match(ReadInstall("UninstallString"), "^\"([^\"]+\\\\unins[0-9]{3}\\.exe)\"", RegexOptions.IgnoreCase);
            string file = match.Groups[1].Value;
            if (!match.Success || !Same(Path.GetDirectoryName(file), installed) || !File.Exists(file))
                throw new IOException("未找到原卸载程序，请先修复安装。");
            string args = ReadInstall("UninstallString").Contains("/MINDGAPUI=1")
                ? "/MINDGAPUI=1 /VERYSILENT /NORESTART" : "";
            Process.Start(new ProcessStartInfo(file, args) { UseShellExecute = false, WorkingDirectory = Local });
        }

        [STAThread]
        static int Main(string[] args)
        {
            try
            {
#if MAINTENANCE
                if (args.Length == 2 && args[0] == "--confirm") return new Shell(args[1], false).Run();
                if (args.Length == 1 && args[0] == "--complete") return new Shell("", true).Run();
                return 2;
#else
                if (args.Any(a => new[] { "/silent", "/verysilent", "/help", "/?" }.Contains(a, StringComparer.OrdinalIgnoreCase)))
                {
                    var dir = args.LastOrDefault(a => a.StartsWith("/DIR=", StringComparison.OrdinalIgnoreCase));
                    return RunEngine(string.Join(" ", args.Select(Quote)), null,
                        dir == null ? ReadInstall("InstallLocation") : dir.Substring(5));
                }
                return new Shell(null, false).Run();
#endif
            }
            catch (Exception error)
            {
                if (!args.Any(a => a.Equals("/verysilent", StringComparison.OrdinalIgnoreCase)))
                    MessageBox.Show(error.Message, "知隙 MindGap", MessageBoxButton.OK, MessageBoxImage.Error);
                return 1;
            }
        }
    }

    // Only disposable browser caches and the native window geometry are eligible.
    // IndexedDB, OPFS, cookies, Service Worker data and portable libraries stay intact.
    sealed class Extras
    {
        readonly List<FileInfo> files = new List<FileInfo>();
        readonly List<string> folders = new List<string>();
        internal long Bytes { get; private set; }
        internal int Count { get { return files.Count; } }

        internal Extras(string study, bool cache)
        {
            if (cache)
            {
                var profile = Path.Combine(study, @"Profile\EBWebView\Default");
                foreach (string name in new[] { "Cache", "Code Cache", "GPUCache" })
                {
                    string path = Path.Combine(profile, name);
                    if (Directory.Exists(path)) Scan(path);
                }
            }
            else
            {
                var path = Path.Combine(study, "bounds.json");
                if (File.Exists(path)) Add(path);
            }
        }

        void Scan(string path)
        {
            Program.CheckPath(path);
            foreach (string file in Directory.EnumerateFiles(path)) Add(file);
            foreach (string child in Directory.EnumerateDirectories(path)) Scan(child);
            folders.Add(path);
        }

        void Add(string path)
        {
            Program.CheckPath(path);
            var file = new FileInfo(path);
            Bytes += file.Length;
            files.Add(file);
        }

        internal void Remove()
        {
            foreach (var file in files)
            {
                if (!File.Exists(file.FullName)) continue;
                Program.CheckPath(file.FullName);
                var current = new FileInfo(file.FullName);
                if (file.Length != current.Length || file.LastWriteTimeUtc != current.LastWriteTimeUtc)
                    throw new IOException("文件已变更，请退出知隙并重新打开卸载程序。");
                File.Delete(current.FullName);
            }
            foreach (var path in folders)
            {
                if (!Directory.Exists(path)) continue;
                Program.CheckPath(path);
                if (!Directory.EnumerateFileSystemEntries(path).Any()) Directory.Delete(path);
            }
        }
    }
}
