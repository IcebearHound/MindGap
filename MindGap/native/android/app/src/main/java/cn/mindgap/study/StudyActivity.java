package cn.mindgap.study;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.window.OnBackInvokedDispatcher;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayDeque;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

/** The WebView only renders packaged UI. Permissions and user file grants belong to Android. */
public final class StudyActivity extends Activity {
    private static final int MICROPHONE = 51, ALERTS = 52;
    private final SoundCheck soundCheck = new SoundCheck(this);
    private final ArrayDeque<JSONObject> waiting = new ArrayDeque<>();
    private final AtomicReference<String> firstShortcut = new AtomicReference<>();
    private FrameLayout frame;
    private WebView web;
    private MobileFiles files;
    private final AppUpdates updates = new AppUpdates(this);
    private final RecoveryBridge recovery = new RecoveryBridge(this);
    private boolean writing;

    boolean canInstallUpdate() { return ready && resumed && !writing && !selectingFile; }
    private BlePeripheral ble;
    private final ModelService models = new ModelService(this);
    private boolean selectingFile, protectingTransfer;
    private long nextTransferPick;
    private boolean ready, resumed, dark, leftDuringPrompt;
    private String permissionRequest;
    private JSONObject permissionData;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        frame = new FrameLayout(this);
        setContentView(frame);
        configureInsets();
        boolean night = (getResources().getConfiguration().uiMode
            & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        applyTheme(getPreferences(MODE_PRIVATE).getBoolean("dark", night));
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::onBackPressed);
        }
        PackageInfo provider = WebView.getCurrentWebViewPackage();
        if (provider == null || !compatible(provider.versionName)) {
            unavailable("请先更新 Android 系统 WebView 或 Chrome，再打开知隙。");
            return;
        }

        files = new MobileFiles(this);
        ble = new BlePeripheral(this);
        WebView.setWebContentsDebuggingEnabled(false);
        web = new WebView(this);
        frame.addView(web);
        web.setBackgroundColor(backgroundColor());
        configurePage();
        String shortcut = state == null ? StudyShortcuts.destination(this, getIntent()) : null;
        firstShortcut.set(shortcut);
        web.loadUrl(LocalContent.PAGE);
        if (state == null && shortcut == null) receive(getIntent());
    }

    private static boolean compatible(String version) {
        try { return Integer.parseInt(version.split("\\.")[0]) >= 110; }
        catch (RuntimeException error) { return false; }
    }

    private void unavailable(String message) {
        TextView notice = new TextView(this);
        notice.setPadding(64, 64, 64, 64);
        notice.setGravity(Gravity.CENTER);
        notice.setTextSize(18);
        notice.setTextColor(dark ? Color.WHITE : Color.rgb(44, 47, 62));
        notice.setText(message + "\n\n点此重试");
        notice.setOnClickListener(v -> recreate());
        frame.addView(notice);
    }

    private void configureInsets() {
        if (Build.VERSION.SDK_INT < 30) return;
        getWindow().setDecorFitsSystemWindows(false);
        frame.setOnApplyWindowInsetsListener((v, insets) -> {
            Insets edge = insets.getInsets(WindowInsets.Type.systemBars() |
                WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(edge.left, edge.top, edge.right, edge.bottom);
            return WindowInsets.CONSUMED;
        });
    }

    private int backgroundColor() {
        return dark ? Color.rgb(20, 21, 31) : Color.rgb(247, 248, 252);
    }

    private void applyTheme(boolean night) {
        dark = night;
        Window window = getWindow();
        frame.setBackgroundColor(backgroundColor());
        if (web != null) web.setBackgroundColor(backgroundColor());
        if (Build.VERSION.SDK_INT >= 30) {
            int lightBars = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS |
                WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            window.getInsetsController().setSystemBarsAppearance(dark ? 0 : lightBars, lightBars);
            window.setNavigationBarContrastEnforced(false);
        } else {
            int lightBars = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            window.getDecorView().setSystemUiVisibility(dark ? 0 : lightBars);
        }
        if (Build.VERSION.SDK_INT < 35) {
            window.setStatusBarColor(backgroundColor());
            window.setNavigationBarColor(backgroundColor());
        }
    }

    private void configurePage() {
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        // LocalContent whitelists one build-time HTTPS API. Data-only WebRTC
        // sessions can also use the network after the user pairs a peer.
        settings.setBlockNetworkLoads(false);
        settings.setGeolocationEnabled(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        if (Build.VERSION.SDK_INT >= 33) settings.setAlgorithmicDarkeningAllowed(false);
        CookieManager.getInstance().setAcceptCookie(false);
        web.setWebViewClient(new LocalContent(this) {
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                ready = false;
                soundCheck.cancel();
                finishTransferPicker();
                ble.close("页面已刷新，蓝牙连接已关闭。");
            }

            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // The foreground service and pending audio survive renderer memory pressure.
                ready = false;
                finishTransferPicker();
                ble.close("页面已关闭。");
                frame.removeView(view);
                view.destroy();
                web = null;
                soundCheck.cancel();
                unavailable("界面进程已停止，请重新打开知隙。");
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> result,
                                                        FileChooserParams params) {
                if (selectingFile) {
                    result.onReceiveValue(null);
                    return true;
                }
                selectingFile = true;
                beginTransferPicker();
                return files.choose(value -> {
                    selectingFile = false;
                    finishTransferPicker();
                    result.onReceiveValue(value);
                }, params);
            }
        });
        web.addJavascriptInterface(new Bridge(), "MindGapNative");
    }

    private void beginTransferPicker() {
        long until = nextTransferPick;
        nextTransferPick = 0;
        if (Build.VERSION.SDK_INT < 34 || !resumed || !ready || until <= SystemClock.elapsedRealtime()) return;
        try {
            protectingTransfer = startForegroundService(new Intent(this, TransferPickerService.class)) != null;
        } catch (RuntimeException unavailable) {
            protectingTransfer = false;
        }
    }

    private void finishTransferPicker() {
        nextTransferPick = 0;
        if (!protectingTransfer) return;
        protectingTransfer = false;
        stopService(new Intent(this, TransferPickerService.class));
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (files != null) files.result(code, result, data);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (files == null) return;
        String shortcut = StudyShortcuts.destination(this, intent);
        if (shortcut != null) event("shortcut", json("destination", shortcut));
        else receive(intent);
    }

    private void receive(Intent intent) {
        if (intent == null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        Uri url = intent.getData();
        if (StudyReminder.OPEN.equals(intent.getAction()) && url != null &&
                "mindgap".equals(url.getScheme()) && "event".equals(url.getAuthority()) &&
                url.getPathSegments().size() == 1) {
            event("event", json("id", url.getLastPathSegment()));
        } else {
            files.receive(intent);
        }
    }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        if (web != null) web.onResume();
        if (ble != null) ble.resume();
        if (ready) event("resume", json());
    }

    @Override protected void onPause() {
        resumed = false;
        soundCheck.cancel();
        nextTransferPick = 0;
        if (ble != null) ble.pause();
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override protected void onStop() {
        leftDuringPrompt = true;
        if (ble != null) ble.stopped(selectingFile);
        super.onStop();
    }

    @Override public void onBackPressed() {
        if (ready) event("back", json());
        else moveTaskToBack(true);
    }

    @Override protected void onDestroy() {
        ready = false;
        soundCheck.cancel();
        updates.close();
        recovery.close();
        models.close();
        finishTransferPicker();
        if (ble != null) ble.close("已离开知隙。");
        if (files != null) files.close();
        if (web != null) {
            web.removeJavascriptInterface("MindGapNative");
            frame.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    static JSONObject json(Object... pairs) {
        JSONObject result = new JSONObject();
        try {
            for (int i = 0; i < pairs.length; i += 2) result.put((String)pairs[i], pairs[i + 1]);
        } catch (JSONException impossible) { throw new IllegalArgumentException(impossible); }
        return result;
    }

    private void send(JSONObject detail) {
        if (Looper.myLooper() != Looper.getMainLooper()) {
            runOnUiThread(() -> send(detail));
            return;
        }
        if (web == null || isFinishing()) return;
        // Only unsolicited events wait for UI subscriptions. Startup calls (for
        // example, recovery of a pending recording) can precede the first state.
        if ((ready || detail.has("id")) && LocalContent.PAGE.equals(web.getUrl())) {
            String value = JSONObject.quote(detail.toString());
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('mindgap-native'," +
                "{detail:JSON.parse(" + value + ")}));", null);
        } else if (detail.has("event") && waiting.size() < 32) {
            waiting.addLast(detail);
        }
    }

    void event(String name, JSONObject data) { send(json("event", name, "data", data)); }
    void reply(String id, JSONObject data) { send(json("id", id, "ok", true, "data", data)); }
    void fail(String id, String message) { send(json("id", id, "ok", false, "error", message)); }

    private final class Bridge {
        @JavascriptInterface public String takeShortcut() { return firstShortcut.getAndSet(null); }
        @JavascriptInterface public int recoveryVersion() { return 1; }

        @JavascriptInterface public void postMessage(String text) {
            if (text == null || text.length() > 400000) return;
            try {
                JSONObject call = new JSONObject(text);
                String id = call.getString("id");
                if (!UUID.fromString(id).toString().equals(id)) return;
                String op = call.getString("op");
                JSONObject data = call.getJSONObject("data");
                runOnUiThread(() -> invoke(id, op, data));
            } catch (JSONException | IllegalArgumentException ignored) {
                // Only well-formed application messages are accepted.
            }
        }
    }

    private void invoke(String id, String op, JSONObject data) {
        if (web == null || !LocalContent.PAGE.equals(web.getUrl())) return;
        try {
            switch (op) {
                case "copy.status":
                case "copy.disable":
                case "copy.enable":
                case "copy.begin":
                case "copy.keep":
                case "copy.write":
                case "copy.publish":
                case "copy.cancel":
                case "copy.read":
                    recovery.post(id, op, data);
                    return;
                case "migration.available":
                    // Only check for the previous MindGap package. Never query
                    // arbitrary applications or try to read their private data.
                    try {
                        getPackageManager().getApplicationInfo("cn.mindgap.study", 0);
                        reply(id, json("available", true));
                    } catch (PackageManager.NameNotFoundException missing) {
                        reply(id, json("available", false));
                    }
                    return;
                case "ai.targets":
                    reply(id, PhoneAi.targets(this));
                    return;
                case "ai.handoff":
                    if (!resumed || !ready) {
                        fail(id, "请回到知隙再选择应用。");
                        return;
                    }
                    PhoneAi.handoff(this, id, data);
                    return;
                case "model.post":
                    models.post(id, data);
                    return;
                case "model.cancel":
                    models.cancel(data.getString("request"));
                    reply(id, json());
                    return;
                case "state":
                    writing = data.optBoolean("writing", false);
                    boolean next = data.getBoolean("dark");
                    if (dark != next) {
                        applyTheme(next);
                        getPreferences(MODE_PRIVATE).edit().putBoolean("dark", next).apply();
                    }
                    if (!ready) web.postDelayed(() -> StudyShortcuts.publish(getApplicationContext()), 1800);
                    ready = true;
                    reply(id, json("platform", "android"));
                    while (!waiting.isEmpty()) send(waiting.removeFirst());
                    return;
                case "update.check":
                case "update.open":
                case "update.download":
                case "update.cancel":
                case "update.install":
                    updates.command(id, op, data);
                    return;
                case "background":
                    reply(id, json());
                    moveTaskToBack(true);
                    return;
                case "link.pick":
                    // This only arms the next actual chooser from the packaged UI.
                    // Pairing itself and regular lesson imports never start a service.
                    if (resumed && ready && !selectingFile) {
                        nextTransferPick = SystemClock.elapsedRealtime() + 3000;
                    }
                    reply(id, json());
                    return;
                case "ble.supported":
                case "ble.start":
                case "ble.stop":
                case "ble.accept":
                case "ble.write":
                    ble.command(id, op, data, permissionRequest != null);
                    return;
                case "mic.permission":
                    // A late permission grant must never start a recording.
                    if (!resumed || !ready) fail(id, "请回到知隙后再使用麦克风。");
                    else if (!permitted(Manifest.permission.RECORD_AUDIO))
                        ask(MICROPHONE, id, data, Manifest.permission.RECORD_AUDIO);
                    else reply(id, json("granted", true));
                    return;
                case "mic.settings":
                    if (!ready || !resumed) {
                        fail(id, "请回到知隙再打开设置。");
                        return;
                    }
                    try {
                        startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                            Uri.fromParts("package", getPackageName(), null)));
                        reply(id, json());
                    } catch (RuntimeException unavailable) {
                        fail(id, "请在系统设置 → 应用 → 知隙 → 权限中检查麦克风。");
                    }
                    return;
                case "mic.check":
                    if (!resumed || !ready || !permitted(Manifest.permission.RECORD_AUDIO))
                        fail(id, "请回到知隙并允许使用麦克风。");
                    else soundCheck.begin(id);
                    return;
                case "mic.cancel":
                    soundCheck.cancel(data.getString("request"));
                    reply(id, json());
                    return;
                case "record.start":
                    if (!permitted(Manifest.permission.RECORD_AUDIO)) {
                        fail(id, "麦克风权限已更改，请重新开始录音。");
                    } else {
                        startTake(id, data);
                    }
                    return;
                case "record.toggle":
                    RecorderService.togglePause();
                    break;
                case "record.stop":
                    if (RecorderService.active != null) RecorderService.active.finish();
                    break;
                case "record.saved":
                    File f = RecorderService.take(this, data.getString("id"));
                    if (f.isFile() && !f.delete()) {
                        fail(id, "暂存录音尚未清理，请稍后重试。");
                        return;
                    }
                    break;
                case "record.status": break;
                case "export.begin":
                case "export.chunk":
                case "export.cancel":
                case "export.end":
                case "incoming.done":
                    files.command(id, op, data);
                    return;
                case "reminders":
                    if (Build.VERSION.SDK_INT >= 33 && data.optBoolean("request") &&
                            !permitted(Manifest.permission.POST_NOTIFICATIONS)) {
                        ask(ALERTS, id, data, Manifest.permission.POST_NOTIFICATIONS);
                    } else {
                        syncReminders(id, data);
                    }
                    return;
                default:
                    fail(id, "此设备不支持该操作。");
                    return;
            }
            reply(id, RecorderService.status(this));
        } catch (JSONException | RuntimeException error) {
            fail(id, "操作失败，请检查参数和设备权限。");
        }
    }

    private boolean permitted(String name) {
        return checkSelfPermission(name) == PackageManager.PERMISSION_GRANTED;
    }

    private void ask(int code, String id, JSONObject data, String name) {
        if (permissionRequest != null || (ble != null && ble.requesting())) {
            fail(id, "请先处理当前权限请求。");
            return;
        }
        permissionRequest = id;
        permissionData = data;
        if (code == MICROPHONE) leftDuringPrompt = false;
        requestPermissions(new String[]{name}, code);
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] granted) {
        super.onRequestPermissionsResult(code, permissions, granted);
        if (code == BlePeripheral.PERMISSION) {
            if (ble != null) ble.permissionResult();
            return;
        }
        if (permissionRequest == null) return;
        String id = permissionRequest;
        JSONObject data = permissionData;
        permissionRequest = null;
        permissionData = null;
        if (code == MICROPHONE && !permitted(Manifest.permission.RECORD_AUDIO)) {
            reply(id, json("granted", false));
        } else if (code == MICROPHONE) {
            // The system permission sheet pauses us briefly. A real departure
            // invalidates the request, even if the user grants it upon return.
            frame.post(() -> {
                if (leftDuringPrompt || !resumed) fail(id, "已离开知隙，请回到前台后重试。");
                else reply(id, json("granted", true));
            });
        } else {
            data.remove("request");
            frame.post(() -> invoke(id, "reminders", data));
        }
    }

    private void startTake(String id, JSONObject data) throws JSONException {
        String key = data.getString("id");
        if (!UUID.fromString(key).toString().equals(key)) throw new IllegalArgumentException();
        if (!resumed || soundCheck.active() || RecorderService.active != null || RecorderService.starting) {
            fail(id, "请先回到知隙并确认没有进行中的录音。");
            return;
        }
        RecorderService.error = "";
        RecorderService.starting = true;
        try {
            startForegroundService(new Intent(this, RecorderService.class).putExtra("id", key));
            waitForTake(id, 0);
        } catch (RuntimeException error) {
            RecorderService.starting = false;
            fail(id, "无法开启前台录音，请确认应用在前台并已授权麦克风。");
        }
    }

    private void waitForTake(String id, int count) {
        if (web == null) return;
        if (RecorderService.starting && count < 120) {
            frame.postDelayed(() -> waitForTake(id, count + 1), 50);
        } else if (RecorderService.active == null) {
            fail(id, RecorderService.error.isEmpty() ? "录音服务没有就绪，请稍后重试。" : RecorderService.error);
        } else {
            invoke(id, "record.status", json());
        }
    }

    private void syncReminders(String id, JSONObject data) throws JSONException {
        NotificationManager manager = getSystemService(NotificationManager.class);
        android.app.NotificationChannel channel = manager.getNotificationChannel(StudyReminder.CHANNEL);
        boolean enabled = manager.areNotificationsEnabled() &&
            (channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE);
        StudyReminder.sync(this, enabled ? data.getJSONArray("items") : new org.json.JSONArray());
        reply(id, json("enabled", enabled));
    }
}
