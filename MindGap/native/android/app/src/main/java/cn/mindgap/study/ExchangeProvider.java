package cn.mindgap.study;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.util.Locale;
import java.util.UUID;

/**
 * Narrow, grant-only surface for one camera output or one requested export.
 * No classroom database or private recording is reachable through this provider.
 */
public final class ExchangeProvider extends ContentProvider {
    static final String HOST = "cn.mindgap.study.app.exchange";

    static Uri reserve(Context context, String name) throws IOException {
        String id = UUID.randomUUID().toString();
        String safe = name.replaceAll("[\\\\/\\p{Cntrl}:*?\"<>|\\u202a-\\u202e\\u2066-\\u2069]", "_").trim();
        if (safe.isEmpty() || safe.equals("..") || safe.equals(".")) safe = "MindGap";
        if (safe.length() > 78) {
            int start = safe.length() - 78;
            if (Character.isLowSurrogate(safe.charAt(start))) start++;
            safe = safe.substring(start);
        }
        Uri uri = new Uri.Builder().scheme("content").authority(HOST).appendPath(id).appendPath(safe).build();
        File file = resolve(context, uri);
        if (!file.getParentFile().mkdirs() || !file.createNewFile()) throw new IOException("无法准备导出文件。");
        return uri;
    }

    static File resolve(Context context, Uri uri) {
        if (uri == null || !HOST.equals(uri.getAuthority()) || uri.getPathSegments().size() != 2) {
            throw new IllegalArgumentException();
        }
        String name = uri.getLastPathSegment();
        String id = uri.getPathSegments().get(0);
        if (!UUID.fromString(id).toString().equals(id) || name == null || name.contains("/") ||
                name.contains("\\") || name.equals("..") || name.equals(".") || name.isEmpty()) {
            throw new IllegalArgumentException();
        }
        return new File(new File(new File(context.getCacheDir(), "exchange"), id), name);
    }

    static void prune(Context context) {
        File[] dirs = new File(context.getCacheDir(), "exchange").listFiles();
        if (dirs == null) return;
        long cutoff = System.currentTimeMillis() - 86400000L;
        for (File dir : dirs) {
            if (!dir.isDirectory() || !dir.getName().matches("[a-f0-9-]{36}")) continue;
            File[] files = dir.listFiles();
            if (files == null) continue;
            boolean expired = dir.lastModified() < cutoff;
            for (File file : files) {
                if (file.isFile() && file.lastModified() < cutoff) file.delete();
            }
            if (expired) dir.delete();
        }
    }

    @Override public boolean onCreate() { return true; }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File file = resolve(getContext(), uri);
        if (!file.isFile()) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(file, ParcelFileDescriptor.parseMode(mode));
    }

    @Override public String getType(Uri uri) {
        String name = resolve(getContext(), uri).getName();
        String ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return type == null ? "application/octet-stream" : type;
    }

    @Override public Cursor query(Uri uri, String[] columns, String selection, String[] args, String order) {
        File file = resolve(getContext(), uri);
        String[] selected = columns == null
            ? new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE} : columns;
        MatrixCursor result = new MatrixCursor(selected, 1);
        MatrixCursor.RowBuilder row = result.newRow();
        for (String column : selected) {
            if (OpenableColumns.DISPLAY_NAME.equals(column)) row.add(file.getName());
            else if (OpenableColumns.SIZE.equals(column)) row.add(file.length());
            else row.add(null);
        }
        return result;
    }

    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String selection, String[] args) { return 0; }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] args) { return 0; }
}
