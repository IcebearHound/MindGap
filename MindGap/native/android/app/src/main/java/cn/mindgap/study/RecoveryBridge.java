package cn.mindgap.study;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.util.Base64;
import java.io.File;
import java.io.FileDescriptor;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

import static cn.mindgap.study.StudyActivity.json;

/** All disk I/O runs off the UI thread. No URIs, paths or file grants cross this boundary. */
final class RecoveryBridge {
    private static final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final StudyActivity host;
    private RecoveryFiles files;
    private SharedPreferences prefs;
    private boolean opened;

    RecoveryBridge(StudyActivity host) { this.host = host; }

    private static void sync(File dir) {
        try {
            FileDescriptor fd = Os.open(dir.getAbsolutePath(), OsConstants.O_RDONLY, 0);
            try { Os.fsync(fd); } finally { Os.close(fd); }
        } catch (ErrnoException e) { throw new IllegalStateException(e); }
    }

    private static JSONObject summary(RecoveryFiles.Head h) {
        return h == null ? null : json("id", h.id, "revision", h.revision, "at", h.at, "lessons", h.lessons,
            "count", h.expected - 1, "bytes", h.bytes, "index", h.indexSize());
    }

    private JSONObject inspect(boolean present) throws Exception {
        if (files == null) {
            File dir = new File(host.getNoBackupFilesDir(), "recovery-v1");
            files = new RecoveryFiles(dir, () -> sync(dir));
            prefs = host.getSharedPreferences("recovery", Context.MODE_PRIVATE);
        }
        opened = false;
        boolean known = prefs.getBoolean("known", false);
        if (present && !known) {
            if (!prefs.edit().putBoolean("known", true).commit()) throw new IOException();
            known = true;
        }
        // An earlier APK may never have written our marker. Even in that case
        // an empty database after an upgrade shouldn't silently seed examples.
        PackageInfo info = host.getPackageManager().getPackageInfo(host.getPackageName(), 0);
        boolean upgraded = info.lastUpdateTime > info.firstInstallTime;
        boolean disabled = prefs.getBoolean("disabled", false);
        JSONObject result = json("known", known || upgraded, "disabled", disabled);
        if (disabled) {
            // A process exit while disabling must not resurrect an older copy.
            files.clear();
            return result;
        }
        try {
            RecoveryFiles.Head found = files.open();
            if (found != null) result.put("copy", summary(found));
            opened = true;
        } catch (IOException e) {
            result.put("damaged", true);
        }
        return result;
    }

    private JSONObject handle(String op, JSONObject data) throws Exception {
        if (op.equals("copy.status")) return inspect(data.optBoolean("present"));
        if (files == null) throw new IOException();
        if (op.equals("copy.disable")) {
            opened = false;
            if (!prefs.edit().putBoolean("known", true).putBoolean("disabled", true).commit())
                throw new IOException();
            files.clear();
            return json();
        }
        if (op.equals("copy.enable")) {
            if (!prefs.getBoolean("disabled", false)) throw new IOException();
            files.clear();
            if (!prefs.edit().putBoolean("disabled", false).commit()) throw new IOException();
            opened = true;
            return json();
        }
        if (!opened) throw new IOException();
        String id = data.getString("id");
        switch (op) {
            case "copy.begin":
                if (!prefs.getBoolean("known", false) && !prefs.edit().putBoolean("known", true).commit())
                    throw new IOException();
                files.begin(data.getString("base"), id, data.getLong("revision"),
                    data.getInt("lessons"), data.getInt("count") + 1);
                break;
            case "copy.keep":
                JSONArray items = data.getJSONArray("items");
                JSONArray missing = new JSONArray();
                if (items.length() > 512) throw new IOException();
                for (int i = 0; i < items.length(); i++) {
                    JSONObject item = items.getJSONObject(i);
                    String slot = item.getString("slot");
                    if (!files.keep(id, slot, item.getLong("size"))) missing.put(slot);
                }
                return json("missing", missing);
            case "copy.write":
                files.append(id, data.getString("slot"), data.getLong("size"), data.getLong("offset"),
                    Base64.decode(data.getString("bytes"), Base64.NO_WRAP));
                break;
            case "copy.publish":
                return summary(files.publish(id));
            case "copy.cancel":
                files.cancel(id);
                break;
            case "copy.read":
                byte[] bytes = files.read(id, data.getString("slot"), data.getLong("size"), data.getLong("offset"));
                return json("bytes", Base64.encodeToString(bytes, Base64.NO_WRAP));
            default:
                throw new IOException();
        }
        return json();
    }

    void post(String request, String op, JSONObject data) {
        worker.execute(() -> {
            try {
                host.reply(request, handle(op, data));
            } catch (Exception e) {
                host.fail(request, "未能完成本机副本操作。请检查可用空间后重试。");
            }
        });
    }

    void close() { worker.execute(() -> { if (files != null) files.close(); }); }
}
