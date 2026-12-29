using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace MindGap;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        if (args.FirstOrDefault()=="--apply-update")
        {
            try { UpdateFiles.Apply(args); }
            catch (Exception) { MessageBox.Show("无法接管更新。请检查安装目录或手动升级。","知隙更新"); }
            return;
        }
        var health=Array.IndexOf(args,"--updated");
        if (health<0 && UpdateFiles.InProgress()) return;
        if (health<0) _=Task.Run(UpdateFiles.Cleanup);
        bool portable = args.Contains("--portable",StringComparer.OrdinalIgnoreCase);
        string suffix = portable ? "Portable" : "Local";
        using var single = new Mutex(true, @"Local\MindGap.Study.0." + suffix, out var first);
        using var show = new EventWaitHandle(false, EventResetMode.AutoReset, @"Local\MindGap.Study.Activate.0." + suffix);
        if (!first) { show.Set(); return; }
        using var window = new StudyWindow(portable,health>=0 ? args.ElementAtOrDefault(health+1) : null);
        var handler = ThreadPool.RegisterWaitForSingleObject(show, (_,_) =>
        {
            if (window.IsHandleCreated && !window.IsDisposed) window.BeginInvoke(window.ShowWindow);
        }, null, Timeout.Infinite, false);
        try { Application.Run(window); } finally { handler.Unregister(null); }
    }
}

internal sealed class StudyWindow : Form
{
    const string Host = "studio.mindgap.invalid";
    const string StartPage = "https://" + Host + "/index.html";
    readonly string data;
    readonly WebView2 view = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(247,248,252) };
    readonly Label progress = new() { Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter,
        Text = "知隙    MindGap", ForeColor = Color.FromArgb(92, 74, 205), Font = new Font("Microsoft YaHei UI",18,FontStyle.Bold) };
    readonly CancellationTokenSource lifetime = new();
    // Receive and its continuations run on this window's UI thread.
    readonly Dictionary<Guid,CancellationTokenSource> chats = new();
    readonly BleCentral bluetooth;
    readonly AppUpdates updates;
    readonly bool portable;
    readonly string? health;
    bool recording;
    bool writing;
    readonly HashSet<CoreWebView2DownloadOperation> exports = new();
    bool permitClosing;
    bool appReady;
    bool checkingClose;
    Guid closeRequest;
    TaskCompletionSource<string>? closeCheck;
    bool dark;

    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr hwnd, int attribute, ref int value, int size);
    public StudyWindow(bool portable,string? health)
    {
        this.portable=portable;
        this.health=health;
        updates=new AppUpdates(Send,lifetime.Token);
        bluetooth=new BleCentral(Send);
        data=portable ? Path.Combine(AppContext.BaseDirectory,"MindGapData") :
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"MindGap","Study");
        Text = "知隙 · MindGap";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        BackColor = view.DefaultBackgroundColor;
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleMode = AutoScaleMode.Dpi;
        AutoScaleDimensions = new SizeF(96,96);
        MinimumSize = new Size(680,540);
        var desktop = Screen.PrimaryScreen!.WorkingArea;
        Size = new Size(Math.Min(1480, desktop.Width * 93/100),Math.Min(1000,desktop.Height * 92/100));
        if(desktop.Width<=1440 || desktop.Height<=850) WindowState = FormWindowState.Maximized;
        Controls.Add(view); Controls.Add(progress); progress.BringToFront();
        if (File.Exists(Path.Combine(data,"bounds.json")))
        {
            try
            {
                var prefs = JsonSerializer.Deserialize<int[]>(File.ReadAllText(Path.Combine(data,"bounds.json")));
                if(prefs is { Length: 5 })
                {
                    Rectangle saved = new(prefs[0],prefs[1],prefs[2],prefs[3]);
                    if (saved.Width >= 600 && saved.Height >= 480 && Screen.AllScreens.Any(screen =>
                        screen.WorkingArea.Contains(new Rectangle(saved.X+24,saved.Y+12,200,120))))
                    {
                        StartPosition = FormStartPosition.Manual;
                        Bounds=saved;
                        WindowState=prefs[4] == 1 ? FormWindowState.Maximized : FormWindowState.Normal;
                    }
                }
            }
            catch(Exception ex) when (ex is IOException or JsonException or UnauthorizedAccessException) { }
        }
    }

    public void ShowWindow()
    {
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Show(); Activate(); view.Focus();
    }

    static bool OwnPage(string url) => Uri.TryCreate(url,UriKind.Absolute,out var uri)
        && uri.Scheme=="https" && uri.Host==Host && uri.IsDefaultPort && uri.AbsolutePath=="/index.html";

    protected override async void OnShown(EventArgs e)
    {
        base.OnShown(e);
        try
        {
            var path=Path.Combine(AppContext.BaseDirectory,"app");
            if(!File.Exists(Path.Combine(path,"index.html"))) throw new FileNotFoundException("未找到应用界面。请重新解压或安装完整的知隙客户端。");
            Directory.CreateDirectory(data);
            var env=await CoreWebView2Environment.CreateAsync(null,Path.Combine(data,"Profile"));
            await view.EnsureCoreWebView2Async(env);
            if(IsDisposed) return;
            var core=view.CoreWebView2;
            core.SetVirtualHostNameToFolderMapping(Host,path,CoreWebView2HostResourceAccessKind.DenyCors);
            core.Settings.AreHostObjectsAllowed=false;
            core.Settings.IsStatusBarEnabled=false;
            core.Settings.AreBrowserAcceleratorKeysEnabled=false;
            core.Settings.IsSwipeNavigationEnabled=false;
            core.Settings.IsPinchZoomEnabled=true;
            core.Settings.IsZoomControlEnabled=true;
            core.Settings.IsPasswordAutosaveEnabled=false;
            core.Settings.IsGeneralAutofillEnabled=false;
#if !DEBUG
            core.Settings.AreDevToolsEnabled=false;
#endif
            core.NavigationStarting+=(_,args)=>{
                args.Cancel=!OwnPage(args.Uri);
                if(!args.Cancel)bluetooth.Reset();
            };
            core.NewWindowRequested+=(_,args)=>args.Handled=true;
            core.FrameNavigationStarting+=(_,args)=> {if(args.Uri!="about:blank") args.Cancel=true;};
            core.PermissionRequested+=(_,args)=>{
                args.SavesInProfile=false;
                args.State=CoreWebView2PermissionState.Deny;
                if(!OwnPage(args.Uri) && !args.Uri.Equals("https://"+Host+"/",StringComparison.OrdinalIgnoreCase))return;
                if(args.PermissionKind==CoreWebView2PermissionKind.Microphone &&
                   MessageBox.Show(this,"允许知隙这次使用麦克风吗？\r\n请确认已取得在场人员同意。试音不存入课堂，正式录音保存在此电脑。",
                    "麦克风权限",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)==DialogResult.Yes)
                    args.State=CoreWebView2PermissionState.Allow;
                if(args.PermissionKind==CoreWebView2PermissionKind.Camera &&
                   MessageBox.Show(this,"允许知隙使用这台电脑的摄像头拍摄笔记或扫描知隙二维码吗？\r\n仅在取景时开启，关闭取景框后停止。请确认已获拍摄许可。",
                   "课堂拍照",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)==DialogResult.Yes)
                    args.State=CoreWebView2PermissionState.Allow;
                if(args.PermissionKind==CoreWebView2PermissionKind.ClipboardRead && args.IsUserInitiated)
                    args.State=CoreWebView2PermissionState.Default;
            };
            core.WebMessageReceived+=Receive;
            core.DownloadStarting+=SaveExport;
            core.NavigationCompleted+=(_,args)=>{
                if (args.IsSuccess) { progress.Visible=false; view.Focus(); }
                else progress.Text="无法载入学习空间，请检查安装文件后重试。";
            };
            core.ProcessFailed+=(_,args)=>{
                if (args.ProcessFailedKind==CoreWebView2ProcessFailedKind.RenderProcessExited && !IsDisposed)
                {
                    bluetooth.Reset();
                    progress.Visible=true;
                    progress.Text="正在从本机记录恢复…"; core.Reload();
                }
            };
            core.Navigate(StartPage);
        }
        catch(WebView2RuntimeNotFoundException)
        {
            MessageBox.Show(this, "需要 Microsoft Edge WebView2 Runtime。请从 Microsoft 官方安装 Evergreen Runtime 后重新打开。",
                "知隙启动", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            Close();
        }
        catch(Exception ex)
        {
            if(IsDisposed) return;
            MessageBox.Show(this,ex.Message,"知隙启动失败",MessageBoxButtons.OK,MessageBoxIcon.Error);
            Close();
        }
    }

    void SaveExport(object? sender, CoreWebView2DownloadStartingEventArgs args)
    {
        args.Handled = true;
        var operation=args.DownloadOperation;
        string url=operation.Uri;
        if (!url.StartsWith("blob:https://" + Host + "/",StringComparison.Ordinal)) {args.Cancel=true;return;}
        void Result(string state) => Send(new { @event="export",data=new {url,state} });
        void OnStateChanged(object? sender, object e)
        {
            if (operation.State==CoreWebView2DownloadState.InProgress) return;
            operation.StateChanged-=OnStateChanged;
            if (exports.Remove(operation))
                Result(operation.State==CoreWebView2DownloadState.Completed ? "saved" : "failed");
        }
        var wait=args.GetDeferral();
        BeginInvoke(() => {
            try
            {
                using SaveFileDialog dialog = new() { FileName = Path.GetFileName(args.ResultFilePath),
                    RestoreDirectory=true, Title = "导出到此电脑", OverwritePrompt=true };
                if(dialog.ShowDialog(this)==DialogResult.OK)
                {
                    args.ResultFilePath=dialog.FileName;
                    exports.Add(operation);
                    operation.StateChanged+=OnStateChanged;
                }
                else { args.Cancel=true; Result("cancelled"); }
            }
            catch(Exception ex) when(ex is IOException or ArgumentException or UnauthorizedAccessException or COMException)
            {
                args.Cancel=true;
                exports.Remove(operation);
                Result("failed");
            }
            finally{wait.Complete();}
        });
    }

    async void Receive(object? sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        if(!OwnPage(args.Source))return;
        string? id=null;
        try
        {
            using var message=JsonDocument.Parse(args.WebMessageAsJson);
            var root=message.RootElement;
            id=root.GetProperty("id").GetString();
            if(!Guid.TryParse(id,out var request))return;
            string? op=root.GetProperty("op").GetString();
            var value=root.GetProperty("data");
            object? response=true;
            switch(op)
            {
                case "state":
                    if (!appReady) UpdateFiles.Ready(health);
                    appReady=true;
                    recording=value.GetProperty("recording").GetBoolean();
                    writing=value.GetProperty("writing").GetBoolean();
                    bool next=value.GetProperty("dark").GetBoolean();
                    if (dark!=next) {
                        dark=next; int enabled=dark ? 1:0;
                        DwmSetWindowAttribute(Handle,20,ref enabled,4);
                    }
                    Text=recording?"● 正在录音 · 知隙":"知隙 · MindGap";
                    break;
                case "close.ready":
                    if(closeCheck is not null && Guid.TryParse(value.GetProperty("token").GetString(),out var key) && key==closeRequest)
                        closeCheck.TrySetResult(value.GetProperty("state").GetString() ?? "failed");
                    break;
                case "update.check" or "update.download" or "update.cancel" or "update.install" or "update.open":
                    response=await updates.Run(op,value,InstallUpdate);break;
                case "models": response=await LocalTutor.List(lifetime.Token);break;
                case "model.post":
                case "codex.status":
                case "codex.ask":
                case "chat":
                    using (var generation=CancellationTokenSource.CreateLinkedTokenSource(lifetime.Token))
                    {
                        if(!chats.TryAdd(request,generation))return;
                        var progress=new Progress<string>(stage=>{
                            if(chats.TryGetValue(request,out var current) && current==generation && !current.IsCancellationRequested)
                                Send(new{id,stage});
                        });
                        try {
                            response=op switch {
                                "model.post" => await ModelService.Post(value,generation.Token),
                                "codex.status" or "codex.ask" => await CodexTutor.Request(value,op=="codex.status",generation.Token),
                                _ => await LocalTutor.Generate(value,generation.Token,progress)
                            };
                        }
                        catch(OperationCanceledException) when(generation.IsCancellationRequested) {return;}
                        finally {chats.Remove(request);}
                    }
                    break;
                case "model.cancel":
                case "chat.cancel":
                    if(Guid.TryParse(value.GetProperty("request").GetString(),out var target) &&
                       chats.TryGetValue(target,out var active))active.Cancel();
                    break;
                case "ble.supported" or "ble.scan" or "ble.connect" or "ble.write" or "ble.accept" or "ble.stop":
                    response=await bluetooth.Handle(op,value);break;
                case "fullscreen":
                    if(FormBorderStyle!=FormBorderStyle.None)
                    {
                        FormBorderStyle=FormBorderStyle.None; WindowState=FormWindowState.Maximized;
                    }
                    else { FormBorderStyle=FormBorderStyle.Sizable; WindowState=FormWindowState.Normal; }
                    response=FormBorderStyle==FormBorderStyle.None;break;
                default:throw new InvalidOperationException("此版本没有提供该功能。");
            }
            Send(new{id,ok=true,data=response});
        }
        catch(Exception ex)
        {
            string message=ex switch
            {
                HttpRequestException=>"没有连接到本机 Ollama，请先启动服务并准备一个本地模型。",
                OperationCanceledException=>"本机模型响应超时。请改用端侧导学或稍后重试。",
                InvalidOperationException=>ex.Message,
                _=>"操作没有完成，请重试。"
            };
            Send(new{id,ok=false,error=message});
        }
    }
    void Send(object packet)
    {
        if (!IsDisposed && view.CoreWebView2 is not null && OwnPage(view.CoreWebView2.Source))
            view.CoreWebView2.PostWebMessageAsJson(JsonSerializer.Serialize(packet));
    }

    async Task InstallUpdate(string stage)
    {
        if (checkingClose || recording || !appReady || exports.Count!=0)
            throw new InvalidOperationException("请先结束录音或导出，再安装更新。");
        checkingClose=true;
        try
        {
            view.Enabled=false;
            if (await SaveBeforeClose(false)!="saved" || recording || exports.Count!=0)
                throw new InvalidOperationException("请先保存编辑并完成当前任务，再安装更新。");
            await UpdateFiles.HandOff(stage,portable);
            permitClosing=true;
            BeginInvoke(Close);
        }
        finally
        {
            if (!permitClosing && !IsDisposed) view.Enabled=true;
            checkingClose=false;
            closeCheck=null;
        }
    }

    async Task<string> SaveBeforeClose(bool stop)
    {
        closeCheck=new(TaskCreationOptions.RunContinuationsAsynchronously);
        closeRequest=Guid.NewGuid();
        Send(new { @event="closing", data=new {token=closeRequest,stop} });
        return await closeCheck.Task.WaitAsync(TimeSpan.FromSeconds(stop||writing?60:8),lifetime.Token);
    }

    // Let the renderer commit its current audio position and outstanding
    // IndexedDB transaction before destroying the WebView. Do not spin a
    // nested message loop from a WebView callback.
    async Task FinishClose()
    {
        try
        {
            if(IsDisposed)return;
            bool stop=recording;
            if(stop && MessageBox.Show(this,"课堂录音尚未结束。现在停止录音、保存到本机并退出吗？\r\n选择「否」可回到课堂。",
                "关闭知隙",MessageBoxButtons.YesNo,MessageBoxIcon.Question,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
            string result;
            try
            {
                result=await SaveBeforeClose(stop);
            }
            catch(OperationCanceledException){return;}
            catch(Exception ex) when(ex is TimeoutException or COMException or InvalidOperationException){result="failed";}
            if(IsDisposed||lifetime.IsCancellationRequested)return;
            if(result!="saved"||exports.Count>0)
            {
                string reason=result=="draft"?"还有未保存的编辑或正在处理的任务。退出后将丢失这些改动。":
                    exports.Count>0?"文件还在导出。退出后文件可能不完整。":"没有确认保存完成。强制退出可能丢失当前进度或未完成的录音。";
                if(MessageBox.Show(this,reason+"仍要退出吗？","关闭知隙",MessageBoxButtons.YesNo,
                    MessageBoxIcon.Warning,MessageBoxDefaultButton.Button2)!=DialogResult.Yes)return;
            }
            permitClosing=true;
            Close();
        }
        finally{checkingClose=false;closeCheck=null;}
    }
    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if(!permitClosing && appReady && e.CloseReason!=CloseReason.WindowsShutDown)
        {
            e.Cancel=true;
            if(!checkingClose)
            {
                checkingClose=true;
                BeginInvoke(()=>{ _=FinishClose(); });
            }
            return;
        }
        permitClosing=true;
        bluetooth.Reset();
        lifetime.Cancel();
        try
        {
            var r=WindowState==FormWindowState.Normal?Bounds:RestoreBounds;
            File.WriteAllText(Path.Combine(data,"bounds.json"),JsonSerializer.Serialize(new[]{r.X,r.Y,r.Width,r.Height,WindowState==FormWindowState.Maximized?1:0}));
        } catch (Exception ex) when (ex is IOException or UnauthorizedAccessException) { }
        base.OnFormClosing(e);
    }
}
