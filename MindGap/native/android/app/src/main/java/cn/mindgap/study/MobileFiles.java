package cn.mindgap.study;

import android.app.Activity;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient.FileChooserParams;
import android.widget.Toast;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import static cn.mindgap.study.StudyActivity.json;

/** Content-URI and file lifetimes are native; no raw local paths enter the document. */
final class MobileFiles {
    private static final int SELECT = 41, SAVE = 42;
    // Mirrors the maximum attachment, manifest and envelope size in core/handoff.ts.
    private static final long MAX_INCOMING = (1536L + 48 + 1) << 20;
    private static final int READ = Intent.FLAG_GRANT_READ_URI_PERMISSION;
    private static final int WRITE = Intent.FLAG_GRANT_WRITE_URI_PERMISSION;

    private final StudyActivity host;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private ValueCallback<Uri[]> selection;
    private Uri cameraOutput;
    private String saveRequest;
    private Export saving;
    // Accumulation is confined to the IO executor. A finalized export changes
    // ownership when the user opens the system share sheet / document picker.
    private Export upload;

    MobileFiles(StudyActivity host) {
        this.host = host;
        io.execute(() -> {
            ExchangeProvider.prune(host);
            File[] files = new File(host.getCacheDir(), "inbox").listFiles();
            if (files != null) {
                long expiry = System.currentTimeMillis() - 86400000L;
                for (File file : files) {
                    if (file.isFile() && file.lastModified() < expiry) file.delete();
                }
            }
        });
    }

    private static boolean external(Uri uri) {
        if (uri == null || !"content".equals(uri.getScheme())) return false;
        String authority = uri.getAuthority();
        return authority != null && !authority.contains("@") && !ExchangeProvider.HOST.equals(authority);
    }

    boolean choose(ValueCallback<Uri[]> result, FileChooserParams params) {
        if (selection != null) {
            result.onReceiveValue(null);
            return true;
        }
        selection = result;
        String types = String.join(",", params.getAcceptTypes()).toLowerCase(Locale.ROOT);
        boolean image = types.contains("image/") || types.matches(".*\\.(jpg|jpeg|webp|png).*");
        // Android does not map extensions such as .lens or .mgpack to standard MIME
        // types. Leave mixed-format pickers unrestricted and validate in the importer.
        String type = types.equals("image/*") || types.equals("audio/*") ? types : "*/*";
        Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
            .setType(type).addFlags(READ)
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
        if (image) {
            try {
                cameraOutput = ExchangeProvider.reserve(host, "课堂照片-" + System.currentTimeMillis() + ".jpg");
                Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE)
                    .putExtra(MediaStore.EXTRA_OUTPUT, cameraOutput).addFlags(READ | WRITE);
                camera.setClipData(ClipData.newRawUri("课堂照片", cameraOutput));
                Intent launch = params.isCaptureEnabled() ? camera : Intent.createChooser(picker, "选择文件或拍照")
                    .putExtra(Intent.EXTRA_INITIAL_INTENTS, new Intent[]{camera});
                host.startActivityForResult(launch, SELECT);
                return true;
            } catch (IOException | RuntimeException error) {
                clearCamera(false);
                Toast.makeText(host, "相机不可用，请从文件中选择照片。", Toast.LENGTH_SHORT).show();
            }
        }
        try {
            host.startActivityForResult(picker, SELECT);
        } catch (RuntimeException error) {
            selection = null;
            result.onReceiveValue(null);
            Toast.makeText(host, "无法打开系统文件选择器。", Toast.LENGTH_SHORT).show();
        }
        return true;
    }

    private void clearCamera(boolean keep) {
        if (cameraOutput == null) return;
        host.revokeUriPermission(cameraOutput, READ | WRITE);
        if (!keep) ExchangeProvider.resolve(host, cameraOutput).delete();
        cameraOutput = null;
    }

    private void selected(boolean success, Intent result) {
        ArrayList<Uri> selected = new ArrayList<>();
        boolean captured = success && cameraOutput != null &&
            ExchangeProvider.resolve(host, cameraOutput).length() > 0;
        if (captured) {
            selected.add(cameraOutput);
        } else if (success && result != null) {
            ClipData clip = result.getClipData();
            if (clip != null) {
                for (int i = 0; i < clip.getItemCount(); i++) {
                    Uri uri = clip.getItemAt(i).getUri();
                    if (external(uri)) selected.add(uri);
                }
            } else if (external(result.getData())) {
                selected.add(result.getData());
            }
        }
        clearCamera(captured);
        ValueCallback<Uri[]> callback = selection;
        selection = null;
        if (callback != null) callback.onReceiveValue(selected.isEmpty() ? null : selected.toArray(new Uri[0]));
    }

    void receive(Intent intent) {
        if (!Intent.ACTION_SEND.equals(intent.getAction())) return;
        try {
            Uri stream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (stream == null && intent.getClipData() != null && intent.getClipData().getItemCount() > 0) {
                stream = intent.getClipData().getItemAt(0).getUri();
            }
            if (external(stream)) {
                Uri source = stream;
                io.execute(() -> stage(source));
                return;
            }
            CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if (stream == null && text != null && text.length() > 0 && text.length() <= 200000) {
                host.event("incoming", json("text", text.toString()));
                return;
            }
        } catch (RuntimeException ignored) {
            // Extras from another process may be malformed.
        }
        host.event("incoming", json("error", "无法读取分享内容，请从知隙内选择文件。"));
    }

    private void stage(Uri source) {
        String url = LocalContent.INCOMING + UUID.randomUUID();
        File temp = LocalContent.incoming(host, url);
        try {
            String name = "分享文件";
            String type = mime(host.getContentResolver().getType(source));
            try (Cursor details = host.getContentResolver().query(source,
                    new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                if (details != null && details.moveToFirst() && !details.isNull(0)) {
                    name = details.getString(0).replaceAll("[\\\\/\\p{Cntrl}]","_");
                    if (name.length() > 240) name = name.substring(name.length() - 240);
                }
            }
            File folder = temp.getParentFile();
            if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException();
            long limit = Math.min(MAX_INCOMING, folder.getUsableSpace() - (32L << 20));
            try (InputStream in = host.getContentResolver().openInputStream(source);
                    OutputStream out = new FileOutputStream(temp)) {
                copy(in, out, limit);
            }
            if (temp.length() == 0) throw new IOException();
            host.event("incoming", json("url", url, "type", type, "name", name, "size", temp.length()));
        } catch (IOException | RuntimeException e) {
            temp.delete();
            host.event("incoming", json("error", "无法接收分享文件。请确认文件可读、存储空间充足，或改为按单节课堂分享。"));
        }
    }

    private static void copy(InputStream in, OutputStream out, long limit) throws IOException {
        if (in == null || out == null) throw new IOException();
        byte[] buffer = new byte[65536];
        int count;
        while ((count = in.read(buffer)) != -1) {
            limit -= count;
            if (limit < 0) throw new IOException();
            out.write(buffer, 0, count);
        }
    }

    private static String mime(String type) {
        if (type == null) return "application/octet-stream";
        String bare = type.split(";", 2)[0].trim().toLowerCase(Locale.ROOT);
        return bare.matches("[a-z0-9.+_-]+/[a-z0-9.+_-]+") ? bare : "application/octet-stream";
    }

    private static final class Export {
        final String token = UUID.randomUUID().toString();
        final String type;
        final boolean share;
        final long size;
        final Uri uri;
        final File file;
        final FileOutputStream out;
        long written;

        Export(StudyActivity host, JSONObject data) throws JSONException, IOException {
            type = mime(data.optString("type"));
            share = data.optBoolean("share");
            size = data.getLong("size");
            if (size < 0 || size > host.getCacheDir().getUsableSpace() - (32L << 20)) throw new IOException();
            uri = ExchangeProvider.reserve(host, data.getString("name"));
            file = ExchangeProvider.resolve(host, uri);
            out = new FileOutputStream(file);
        }

        void append(String encoded) throws IOException {
            byte[] bytes = Base64.decode(encoded, Base64.NO_WRAP);
            if (bytes.length > 262144 || written + bytes.length > size) throw new IOException();
            out.write(bytes);
            written += bytes.length;
        }

        void discard() {
            try { out.close(); } catch (IOException ignored) {}
            file.delete();
            file.getParentFile().delete();
        }
    }

    void command(String id, String op, JSONObject data) {
        if (saving != null && "export.begin".equals(op)) {
            host.fail(id, "请先完成当前文件的保存。");
            return;
        }
        io.execute(() -> {
            try {
                if ("incoming.done".equals(op)) {
                    LocalContent.incoming(host, data.getString("url")).delete();
                } else if ("export.begin".equals(op)) {
                    if (upload != null) {
                        host.fail(id, "还有文件正在导出，请稍后再试。");
                        return;
                    }
                    upload = new Export(host, data);
                    host.reply(id, json("token", upload.token));
                    return;
                } else if (upload == null || !upload.token.equals(data.optString("token"))) {
                    host.fail(id, "文件传输已失效，请重新导出。");
                    return;
                } else if ("export.chunk".equals(op)) {
                    upload.append(data.getString("base64"));
                } else if ("export.end".equals(op)) {
                    upload.out.close();
                    if (upload.written != upload.size || upload.file.length() != upload.size) throw new IOException();
                    Export done = upload;
                    upload = null;
                    host.runOnUiThread(() -> deliver(id, done));
                    return;
                } else if ("export.cancel".equals(op)) {
                    upload.discard();
                    upload = null;
                }
                host.reply(id, json());
            } catch (IOException | JSONException | RuntimeException error) {
                if (upload != null && upload.token.equals(data.optString("token"))) {
                    upload.discard();
                    upload = null;
                }
                host.fail(id, "文件传输失败。请检查剩余空间后重试。");
            }
        });
    }

    private void deliver(String id, Export file) {
        try {
            if (host.isDestroyed() || host.isFinishing() || saving != null) throw new IllegalStateException();
            if (file.share) {
                Intent send = new Intent(Intent.ACTION_SEND).setType(file.type)
                    .putExtra(Intent.EXTRA_STREAM, file.uri).addFlags(READ);
                send.setClipData(ClipData.newRawUri(file.file.getName(), file.uri));
                Intent chooser = Intent.createChooser(send, "分享文件")
                    .putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, new ComponentName[]{host.getComponentName()});
                host.startActivity(chooser);
                host.reply(id, json("shared", true));
            } else {
                // DocumentsUI otherwise appends .txt or .json to custom extensions.
                String mime = file.file.getName().toLowerCase(Locale.ROOT).matches(".*\\.(lens|mgpack|events|jsonl|md)")
                    ? "application/octet-stream" : file.type;
                Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT).setType(mime)
                    .addCategory(Intent.CATEGORY_OPENABLE).putExtra(Intent.EXTRA_TITLE, file.file.getName());
                host.startActivityForResult(create, SAVE);
                saving = file;
                saveRequest = id;
            }
        } catch (RuntimeException error) {
            file.discard();
            host.fail(id, "无法打开系统保存或分享窗口。");
        }
    }

    void result(int requestCode, int resultCode, Intent data) {
        boolean success = resultCode == Activity.RESULT_OK;
        if (requestCode == SELECT) {
            selected(success, data);
        } else if (requestCode == SAVE && saving != null) {
            String id = saveRequest;
            Export done = saving;
            saving = null;
            saveRequest = null;
            Uri uri = success && data != null ? data.getData() : null;
            io.execute(() -> {
                try {
                    if (!external(uri)) {
                        host.fail(id, "已取消保存。");
                        return;
                    }
                    try (FileInputStream input = new FileInputStream(done.file);
                            OutputStream output = host.getContentResolver().openOutputStream(uri, "wt")) {
                        copy(input, output, done.size);
                    }
                    host.reply(id, json("shared", false));
                } catch (IOException | RuntimeException e) {
                    host.fail(id, "未能写入文件，请确认目标位置可用。");
                } finally {
                    done.discard();
                }
            });
        }
    }

    void close() {
        selected(false, null);
        if (saving != null) saving.discard();
        io.execute(() -> { if (upload != null) upload.discard(); });
        io.shutdown();
    }
}
