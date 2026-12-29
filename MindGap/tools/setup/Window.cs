using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Markup;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using Forms = System.Windows.Forms;

namespace Setup
{
    sealed class Shell
    {
        internal readonly Window Window;
        readonly string installed;
        readonly TextBox folder;
        readonly CheckBox cache, bounds;
        readonly long required;
        readonly bool hasRuntime;
        Extras cacheFiles, windowFiles;
        bool busy, review;
        int result = 2;

        T Element<T>(string name) where T : FrameworkElement { return (T)Window.FindName(name); }
        TextBlock Text(string name) { return Element<TextBlock>(name); }
        Button Button(string name) { return Element<Button>(name); }
        void Show(string name, bool show) { Element<FrameworkElement>(name).Visibility = show ? Visibility.Visible : Visibility.Collapsed; }
        void Page(string page)
        {
            foreach (string name in new[] { "InstallPage", "RemovePage", "StatusPage" }) Show(name, name == page);
        }

        internal Shell(string removeDir, bool complete)
        {
            using (var stream = Program.Resource("Window.xaml")) Window = (Window)XamlReader.Load(stream);
            double scale = Math.Min(1, Math.Min((SystemParameters.WorkArea.Width - 24) / 1000,
                                                (SystemParameters.WorkArea.Height - 24) / 640));
            Window.Width = 1000 * scale;
            Window.Height = 640 * scale;
            using (var stream = Program.Resource("scene"))
            {
                var scene = BitmapFrame.Create(stream, BitmapCreateOptions.None, BitmapCacheOption.OnLoad);
                Element<Image>("Scene").Source = Element<Image>("Frost").Source = scene;
            }
            using (var stream = Program.Resource("icon"))
            {
                var icon = new IconBitmapDecoder(stream, BitmapCreateOptions.None, BitmapCacheOption.OnLoad);
                Window.Icon = Element<Image>("Mark").Source = icon.Frames.OrderByDescending(frame => frame.PixelWidth).First();
            }

            folder = Element<TextBox>("Folder");
            cache = Element<CheckBox>("Cache");
            bounds = Element<CheckBox>("Bounds");
            Button("Exit").Click += delegate { Window.Close(); };
            Button("Minimize").Click += delegate { Window.WindowState = WindowState.Minimized; };
            Button("Done").Click += delegate { Window.Close(); };
            Window.Closing += delegate(object sender, System.ComponentModel.CancelEventArgs e) { e.Cancel = busy; };
            Window.MouseLeftButtonDown += delegate(object sender, MouseButtonEventArgs e)
            {
                if (e.LeftButton == MouseButtonState.Pressed) Window.DragMove();
            };
            Window.PreviewKeyDown += delegate(object sender, KeyEventArgs e)
            {
                if (e.Key != Key.Escape || busy) return;
                if (review) SetReview(false);
                else Window.Close();
            };

            if (removeDir != null)
            {
                Window.Title = "卸载知隙 MindGap";
                if (complete)
                {
                    Status("卸载完成", "已卸载知隙，课件、笔记和录音仍保留在本机。", false);
                    result = 0;
                    return;
                }
                Page("RemovePage");
                Text("RemovePath").Text = "v" + Package.Version + "    ·    " + removeDir;
                Text("RemovePath").ToolTip = removeDir;
                cache.IsEnabled = bounds.IsEnabled = Button("Confirm").IsEnabled = false;
                Button("Cancel").Click += delegate { if (review) SetReview(false); else Window.Close(); };
                Button("Confirm").Click += async delegate { await Confirm(); };
                cache.Click += delegate { UpdateChoice(); };
                bounds.Click += delegate { UpdateChoice(); };
                Window.Loaded += async delegate
                {
                    cacheFiles = await LoadExtras(cache, "CacheSize", true);
                    windowFiles = await LoadExtras(bounds, "BoundsSize", false);
                    Button("Confirm").IsEnabled = true;
                };
                return;
            }
            Window.Title = "安装知隙 MindGap";
            Page("InstallPage");
            installed = Program.ReadInstall("InstallLocation").TrimEnd('\\');
            bool existing = !string.IsNullOrEmpty(installed);
            var previous = Program.ReadInstall("DisplayVersion");
            bool repair = existing && previous == Package.Version;
            required = Package.Size + 8L * 1024 * 1024;
            hasRuntime = Program.WebViewAvailable();
            Text("Version").Text = "Windows  x64    |    v" + Package.Version;
            Show("Uninstall", existing);
            Show("Reset", !existing);
            Show("Browse", !existing);
            if (existing)
            {
                Text("Heading").Text = repair ? "重新安装知隙" : "更新知隙";
                Text("InstallLabel").Text = repair ? "重新安装" : "立即更新";
                if (!repair) Text("Version").Text = "Windows  x64    |    v" + previous + "  →  v" + Package.Version;
                Text("InstallNote").Text = "沿用原安装位置，保留课件、笔记和录音。";
                folder.IsReadOnly = true;
                Grid.SetColumnSpan(folder, 2);
                Element<CheckBox>("Desktop").IsChecked = File.Exists(Program.Shortcut);
            }
            Show("Runtime", !hasRuntime);
            Show("InstallNote", hasRuntime);
            Element<CheckBox>("Launch").IsChecked = hasRuntime;
            Button("Runtime").Click += delegate
            {
                try { Process.Start("https://developer.microsoft.com/microsoft-edge/webview2/"); }
                catch (Exception e) { Alert(e.Message); }
            };
            Button("Uninstall").Click += delegate
            {
                try { Program.StartUninstaller(installed); Window.Close(); }
                catch (Exception e) { Alert(e.Message); }
            };
            folder.TextChanged += delegate { ValidateLocation(); };
            folder.Text = existing ? installed : Program.DefaultDir;
            Button("Reset").Click += delegate { folder.Text = Program.DefaultDir; };
            Button("Browse").Click += delegate
            {
                using (var dialog = new Forms.FolderBrowserDialog())
                {
                    dialog.Description = "选择安装位置，知隙将安装在所选文件夹下的 MindGap 子目录。";
                    dialog.SelectedPath = folder.Text;
                    if (dialog.ShowDialog() != Forms.DialogResult.OK) return;
                    var path = dialog.SelectedPath;
                    folder.Text = Path.GetFileName(path).Equals("MindGap", StringComparison.OrdinalIgnoreCase)
                        ? path : Path.Combine(path, "MindGap");
                    folder.ScrollToEnd();
                }
            };
            Button("Install").Click += async delegate { await Install(); };
        }

        internal int Run() { Window.ShowDialog(); return result; }

        void Alert(string message)
        {
            MessageBox.Show(Window, message, "知隙 MindGap", MessageBoxButton.OK, MessageBoxImage.Warning);
        }

        string ValidateLocation()
        {
            var message = Text("Space");
            folder.ToolTip = folder.Text;
            try
            {
                long free;
                string path = Program.Validate(folder.Text, installed, required, out free);
                Version previous;
                if (Version.TryParse(Program.ReadInstall("DisplayVersion"), out previous) && previous > new Version(Package.Version))
                    throw new IOException("已安装更新版本，请使用最新安装包。");
                message.Text = "需要 " + Program.Size(required) + "     ·     " + char.ToUpper(path[0]) + " 盘可用 " + Program.Size(free);
                message.Foreground = (Brush)Window.Resources["Dim"];
                Button("Install").IsEnabled = true;
                return path;
            }
            catch (Exception e)
            {
                message.Text = e.Message;
                message.Foreground = Brushes.LightSalmon;
                Button("Install").IsEnabled = false;
                return null;
            }
        }

        void Status(string title, string detail, bool running)
        {
            busy = running;
            Page("StatusPage");
            Show("Track", running);
            Show("Done", !running);
            Button("Exit").IsEnabled = !running;
            Text("StatusTitle").Text = title;
            Text("StatusDetail").Text = detail;
            Element<System.Windows.Shapes.Path>("StatusIcon").Data = Geometry.Parse(running
                ? "M18,0 V25 M7,14 L18,25 L29,14 M0,25 V34 H36 V25" : "M0,15 L11,26 L36,0");
        }

        async Task Install()
        {
            string path = ValidateLocation();
            if (path == null || busy) return;
            bool desktop = Element<CheckBox>("Desktop").IsChecked == true;
            bool launch = Element<CheckBox>("Launch").IsChecked == true;
            try
            {
                Program.CheckClosed();
                Program.CheckWritable(path);
                using (var engine = Program.Resource("engine"))
                {
                    var temp = new DriveInfo(Path.GetPathRoot(Path.GetTempPath()));
                    long shared = temp.Name.Equals(Path.GetPathRoot(path), StringComparison.OrdinalIgnoreCase) ? required : 0;
                    if (temp.AvailableFreeSpace < engine.Length + shared + 8388608)
                        throw new IOException("临时目录空间不足，请释放 " + temp.Name + " 的磁盘空间。");
                }
                Status("正在安装知隙", "正在准备安装文件…", true);
                var meter = Element<Border>("Meter");
                meter.Width = 0;
                var progress = new Progress<int>(delegate(int percent)
                {
                    if (!busy) return;
                    meter.Width = 4.51 * percent;
                    Text("StatusDetail").Text = "正在写入程序文件    " + percent + "%";
                });
                var args = "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOCLOSEAPPLICATIONS /MINDGAPUI=1 " +
                    "/DIR=" + Program.Quote(path) + " /TASKS=" + (desktop ? "desktopicon" : "\"\"");
                int exit = await Task.Run(() => Program.RunEngine(args, progress, path));
                if (exit != 0) throw new IOException("安装未完成（代码 " + exit + "）。请检查文件占用和目录权限后重试。");
                if (!File.Exists(Path.Combine(path, "MindGap.exe"))) throw new IOException("未找到已安装的知隙，请重试。");
            }
            catch (Exception e)
            {
                busy = false;
                Button("Exit").IsEnabled = true;
                Page("InstallPage");
                Alert(e is UnauthorizedAccessException ? "当前用户没有写入权限，请更换安装位置。" : e.Message);
                return;
            }
            result = 0;
            Status("安装完成", "已将知隙安装到\n" + path, false);
            if (!launch) return;
            try
            {
                Process.Start(new ProcessStartInfo(Path.Combine(path, "MindGap.exe")) { WorkingDirectory = path, UseShellExecute = false });
                Window.Close();
            }
            catch (Exception e) { Alert("已安装知隙，但未能启动。" + e.Message); }
        }

        async Task<Extras> LoadExtras(CheckBox check, string label, bool isCache)
        {
            try
            {
                var files = await Task.Run(() => new Extras(Program.Study, isCache));
                check.IsEnabled = files.Count != 0;
                Text(label).Text = files.Count == 0 ? "未发现" : Program.Size(files.Bytes) + "  ·  " + files.Count + " 个文件";
                return files;
            }
            catch (Exception e)
            {
                Text(label).Text = "无法核对，已保留";
                check.ToolTip = e.Message;
                return null;
            }
        }

        bool Chosen { get { return cache.IsChecked == true || bounds.IsChecked == true; } }
        void UpdateChoice()
        {
            Text("ConfirmLabel").Text = review ? "卸载并清理" : Chosen ? "核对清理内容" : "确认卸载";
        }

        void SetReview(bool value)
        {
            review = value;
            cache.IsEnabled = !review && cacheFiles != null && cacheFiles.Count > 0;
            bounds.IsEnabled = !review && windowFiles != null && windowFiles.Count > 0;
            Text("RemoveTitle").Text = review ? "核对清理内容" : "卸载知隙";
            Text("RemoveIntro").Text = review ? "将卸载知隙并永久删除已选文件" : "将移除知隙和快捷方式";
            Text("RemoveDetail").Text = review ? "仅清理下方已开启的项目。学习资料和账号会保留，解压版下次打开时也会使用清理后的设置。"
                : "课件、笔记和录音会保留在此电脑上。重新安装后，仍可使用原来的学习资料。";
            Button("Cancel").Content = review ? "修改选择" : "取消";
            UpdateChoice();
        }

        async Task Confirm()
        {
            if (busy) return;
            try
            {
                Program.CheckClosed();
                if (Chosen && !review) { SetReview(true); return; }
                bool purgeCache = cache.IsChecked == true, purgeBounds = bounds.IsChecked == true;
                Status("正在卸载知隙", "正在处理所选项目…", true);
                await Task.Run(delegate
                {
                    if (purgeCache) cacheFiles.Remove();
                    if (purgeBounds) windowFiles.Remove();
                });
                // Only this explicit confirmation permits Inno to uninstall.
                result = 10;
                busy = false;
                Window.Close();
            }
            catch (Exception e)
            {
                busy = false;
                Button("Exit").IsEnabled = true;
                Page("RemovePage");
                Alert(e.Message + "\n可取消清理选项后重试。");
            }
        }
    }
}
