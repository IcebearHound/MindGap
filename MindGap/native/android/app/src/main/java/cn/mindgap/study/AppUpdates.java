package cn.mindgap.study;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InterruptedIOException;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;

import static cn.mindgap.study.StudyActivity.json;

/** Update requests never accept URLs, package paths or expected checksums from the page. */
final class AppUpdates {
    private static final String RELEASES = "https://github.com/IcebearHound/MindGap/releases/";
    private final StudyActivity host;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile boolean cancelled;
    private volatile HttpsURLConnection transfer;
    private boolean busy, downloading, closed;
    private Release available;
    private Uri verified;

    AppUpdates(StudyActivity host) { this.host = host; }

    static final class Release {
        final String version, summary, digest;
        final long code, size;

        Release(JSONObject feed) throws Exception {
            version = feed.getString("version");
            summary = feed.getString("summary");
            JSONObject file = feed.getJSONObject("android");
            digest = file.getString("sha256");
            code = file.getLong("code");
            size = file.getLong("size");
            if (feed.getInt("schema") != 1 || !version.matches("(0|[1-9][0-9]{0,4})(\\.(0|[1-9][0-9]{0,4})){2}") ||
                    !digest.matches("[0-9a-f]{64}") || code <= 0 || code > 2100000000L ||
                    size <= 0 || size > 536870912L || summary.trim().isEmpty() || summary.length() > 600)
                throw new IOException();
        }

        boolean newer(PackageInfo current) throws IOException {
            String[] a = version.split("\\."), b = current.versionName.split("\\.");
            for (int i = 0; i < 3; ++i) {
                int diff = Integer.parseInt(a[i]) - Integer.parseInt(b[i]);
                if (diff < 0) return false;
                if (diff > 0) {
                    if (code <= current.getLongVersionCode()) throw new IOException();
                    return true;
                }
            }
            return false;
        }
    }

    private static HttpsURLConnection open(String path) throws IOException {
        URL url = new URL(RELEASES + path);
        for (int hop = 0; hop < 6; ++hop) {
            String name = url.getHost();
            if (!"https".equals(url.getProtocol()) || url.getUserInfo() != null ||
                    (url.getPort() != -1 && url.getPort() != 443) ||
                    !("github.com".equals(name) || "objects.githubusercontent.com".equals(name) ||
                    "release-assets.githubusercontent.com".equals(name))) break;
            HttpsURLConnection conn = (HttpsURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setUseCaches(false);
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(20000);
            conn.setRequestProperty("Accept-Encoding", "identity");
            conn.setRequestProperty("User-Agent", "MindGap-Android");
            try {
                int status = conn.getResponseCode();
                if (status == 200) return conn;
                String location = conn.getHeaderField("Location");
                if (location == null || !(status == 301 || status == 302 || status == 303 ||
                        status == 307 || status == 308)) throw new IOException();
                url = new URL(url, location);
            } catch (IOException error) {
                conn.disconnect();
                throw error;
            }
            conn.disconnect();
        }
        throw new IOException();
    }

    private Release check() throws Exception {
        HttpsURLConnection conn = open("latest/download/MindGap-update.json");
        try (InputStream input = conn.getInputStream()) {
            ByteArrayOutputStream body = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int n; (n = input.read(buffer)) != -1;) {
                if (body.size() + n > 16384) throw new IOException();
                body.write(buffer, 0, n);
            }
            return new Release(new JSONObject(body.toString("UTF-8")));
        } finally { conn.disconnect(); }
    }

    private PackageInfo current() throws PackageManager.NameNotFoundException {
        return host.getPackageManager().getPackageInfo(host.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
    }

    private Uri download(Release release) throws Exception {
        String name = "MindGap-Android-" + release.version + ".apk";
        Uri uri = ExchangeProvider.reserve(host, name);
        File file = ExchangeProvider.resolve(host, uri);
        boolean success = false;
        try {
            HttpsURLConnection conn = open("download/v" + release.version + "/" + name);
            transfer = conn;
            MessageDigest sha = MessageDigest.getInstance("SHA-256");
            long count = 0, last = -1;
            try (InputStream input = conn.getInputStream(); FileOutputStream output = new FileOutputStream(file)) {
                if (conn.getContentLengthLong() >= 0 && conn.getContentLengthLong() != release.size) throw new IOException();
                byte[] buffer = new byte[65536];
                for (int n; (n = input.read(buffer)) != -1;) {
                    if (cancelled) throw new InterruptedIOException();
                    count += n;
                    if (count > release.size) throw new IOException();
                    sha.update(buffer, 0, n);
                    output.write(buffer, 0, n);
                    long percent = 100 * count / release.size;
                    if (percent > last) {
                        last = percent;
                        host.event("update", json("percent", percent));
                    }
                }
            } finally { conn.disconnect(); }
            StringBuilder digest = new StringBuilder();
            for (byte b : sha.digest()) digest.append(Integer.toHexString(256 + (b & 255)).substring(1));
            if (cancelled || count != release.size || !release.digest.equals(digest.toString())) throw new IOException();
            PackageInfo original = current();
            PackageInfo apk = host.getPackageManager().getPackageArchiveInfo(file.getPath(), PackageManager.GET_SIGNING_CERTIFICATES);
            if (apk == null || !original.packageName.equals(apk.packageName) || !release.version.equals(apk.versionName) ||
                    !release.newer(original) || release.code != apk.getLongVersionCode() || apk.signingInfo == null ||
                    !Arrays.equals(original.signingInfo.getApkContentsSigners(), apk.signingInfo.getApkContentsSigners()))
                throw new SecurityException();
            success = true;
            return uri;
        } finally {
            transfer = null;
            if (!success) file.delete();
        }
    }

    void command(String id, String op, JSONObject data) {
        if ("update.open".equals(op)) {
            host.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(RELEASES + "latest")));
            host.reply(id, json());
            return;
        }
        if ("update.cancel".equals(op)) {
            if (downloading) cancel();
            host.reply(id, json());
            return;
        }
        if (busy) { host.fail(id, "另一项更新操作正在进行。"); return; }
        boolean checking = "update.check".equals(op);
        Release release = available;
        if (!checking && (release == null || !release.version.equals(data.optString("version")))) {
            host.fail(id, "请先重新检查更新。");
            return;
        }
        if ("update.install".equals(op)) {
            if (!host.canInstallUpdate() || RecorderService.active != null || RecorderService.starting) {
                host.fail(id, "请回到知隙，结束录音并保存资料后再安装。");
                return;
            }
            if (verified == null || ExchangeProvider.resolve(host, verified).length() != release.size) {
                host.fail(id, "更新包已失效，请重新检查并下载。");
                return;
            }
            if (!host.getPackageManager().canRequestPackageInstalls()) {
                host.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + host.getPackageName())));
                host.reply(id, json("permission", true));
                return;
            }
            host.startActivity(new Intent(Intent.ACTION_VIEW)
                    .setDataAndType(verified, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
            host.reply(id, json());
            return;
        }
        busy = true;
        downloading = !checking;
        cancelled = false;
        worker.execute(() -> {
            try {
                Release next = checking ? check() : release;
                PackageInfo installed = current();
                boolean newer = next.newer(installed);
                Uri apk = checking ? null : download(next);
                host.runOnUiThread(() -> {
                    if (closed) return;
                    busy = downloading = false;
                    if (cancelled) {
                        if (apk != null) ExchangeProvider.resolve(host, apk).delete();
                        host.fail(id, "已取消下载。");
                        return;
                    }
                    available = newer ? next : null;
                    verified = apk;
                    host.reply(id, json("current", installed.versionName, "version", newer ? next.version : null,
                            "size", next.size, "summary", next.summary));
                });
            } catch (Exception error) {
                host.runOnUiThread(() -> {
                    if (closed) return;
                    busy = downloading = false;
                    host.fail(id, cancelled ? "已取消下载。" : checking ? "无法读取更新清单，请检查网络或打开 GitHub 发布页。" :
                            error instanceof SecurityException ? "安装包签名或版本不匹配，已停止安装。请勿卸载当前版本。" :
                            "下载或校验失败，请检查网络和剩余空间后重试。");
                });
            }
        });
    }

    private void cancel() {
        cancelled = true;
        HttpsURLConnection current = transfer;
        if (current != null) new Thread(current::disconnect, "cancel-update").start();
    }

    void close() {
        closed = true;
        cancel();
        worker.shutdownNow();
    }
}
