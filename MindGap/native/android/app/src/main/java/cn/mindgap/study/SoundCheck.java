package cn.mindgap.study;

import android.media.MediaRecorder;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Base64;
import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;

/** A short, foreground-only mic check. No service, lesson, media entry or export. */
final class SoundCheck {
    private static final long LENGTH = 5000;
    private static final int MAX_BYTES = 128 * 1024;
    private final StudyActivity host;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable done = this::complete;
    private RandomAccessFile buffer;
    private MediaRecorder recorder;
    private String request;

    SoundCheck(StudyActivity activity) { host = activity; }

    boolean active() { return request != null; }

    void begin(String id) {
        if (active() || RecorderService.starting || RecorderService.active != null) {
            host.fail(id, "麦克风正在使用中。");
            return;
        }
        request = id;
        try {
            // The MPEG-4 muxer requires a seekable descriptor. Unlink the EMPTY
            // file before opening the mic. Even process death leaves no named clip.
            File temp = File.createTempFile("mic-check-", ".tmp", host.getCacheDir());
            try {
                buffer = new RandomAccessFile(temp, "rw");
            } finally {
                if (!temp.delete()) throw new IOException();
            }
            recorder = Build.VERSION.SDK_INT >= 31 ? new MediaRecorder(host) : new MediaRecorder();
            RecorderService.configureVoice(recorder);
            recorder.setOutputFile(buffer.getFD());
            // Independent native limits also apply while the WebView is stalled.
            recorder.setMaxDuration((int)LENGTH + 600);
            recorder.setMaxFileSize(MAX_BYTES);
            recorder.setOnErrorListener((source, what, extra) -> {
                if (recorder == source) fail();
            });
            recorder.prepare();
            recorder.start();
            main.postDelayed(done, LENGTH);
        } catch (IOException | RuntimeException unavailable) {
            fail();
        }
    }

    private void complete() {
        if (!active()) return;
        String id = request;
        try {
            recorder.stop();
            long size = buffer.length();
            if (size <= 0 || size > MAX_BYTES) throw new IOException();
            byte[] bytes = new byte[(int)size];
            buffer.seek(0);
            buffer.readFully(bytes);
            release();
            host.reply(id, StudyActivity.json("audio", Base64.encodeToString(bytes, Base64.NO_WRAP)));
        } catch (IOException | RuntimeException error) {
            fail();
        }
    }

    private void fail() {
        String id = request;
        release();
        if (id != null) host.fail(id, "未能完成试音。请检查麦克风是否可用，再试一次。");
    }

    void cancel(String id) {
        if (active() && request.equals(id)) cancel();
    }

    void cancel() {
        if (!active()) return;
        String id = request;
        release();
        host.fail(id, "试音已取消，回到前台后可以重试。");
    }

    private void release() {
        request = null;
        main.removeCallbacks(done);
        if (recorder != null) {
            try { recorder.release(); } catch (RuntimeException ignored) {}
            recorder = null;
        }
        if (buffer != null) {
            try { buffer.close(); } catch (IOException ignored) {}
            buffer = null;
        }
    }
}
