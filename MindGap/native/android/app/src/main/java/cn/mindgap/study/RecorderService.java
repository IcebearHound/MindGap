package cn.mindgap.study;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.MediaMetadataRetriever;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;

import java.io.File;
import java.io.IOException;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The service and the activity share one process. Control and status run on the
 * main looper; the Android media server encodes AAC directly to a private file.
 * Only a finalized recording can be read by the page, until it confirms storage.
 */
public final class RecorderService extends Service {
    private static final String STOP = "cn.mindgap.study.record.STOP";
    private static final String CHANNEL = "lecture_v1";
    private static final int NOTE = 4750;
    private static final int DURATION_MS = 4 * 60 * 60 * 1000;

    static RecorderService active;
    static String error = "";
    static boolean starting;
    private MediaRecorder recorder;
    private PowerManager.WakeLock lock;
    private String key;
    private long started, stoppedFor, pausedAt;
    private File working;
    private boolean ended;

    private static File root(Context context) {
        return new File(context.getFilesDir(), "takes");
    }

    static File take(Context context, String id) {
        if (!UUID.fromString(id).toString().equals(id)) throw new IllegalArgumentException();
        return new File(root(context), id + ".m4a");
    }

    private long elapsed() {
        long now = pausedAt == 0 ? SystemClock.elapsedRealtime() : pausedAt;
        return Math.max(0, now - started - stoppedFor);
    }

    static JSONObject status(Context context) throws JSONException {
        JSONObject result = new JSONObject();
        if (active != null) {
            result.put("id", active.key);
            result.put("elapsed", active.elapsed());
            result.put("paused", active.pausedAt != 0);
            result.put("level", active.level());
        }
        JSONArray pending = new JSONArray();
        File[] files = root(context).listFiles();
        if (files != null) {
            for (File f : files) {
                if (f.getName().matches("[a-f0-9-]{36}\\.m4a") && f.length() > 0) {
                    pending.put(f.getName().substring(0, 36));
                }
            }
        }
        result.put("running", active != null);
        result.put("starting", starting);
        result.put("pending", pending);
        result.put("error", error);
        return result;
    }

    private int level() {
        if (pausedAt != 0) return 0;
        try { return recorder.getMaxAmplitude(); }
        catch (IllegalStateException error) { return 0; }
    }

    static void togglePause() {
        if (active == null) throw new IllegalStateException("没有进行中的录音。");
        if (active.pausedAt == 0) {
            active.recorder.pause();
            active.pausedAt = SystemClock.elapsedRealtime();
        } else {
            active.recorder.resume();
            active.stoppedFor += SystemClock.elapsedRealtime() - active.pausedAt;
            active.pausedAt = 0;
        }
        NotificationManager manager = active.getSystemService(NotificationManager.class);
        if (manager.areNotificationsEnabled()) manager.notify(NOTE, active.notification());
    }

    private Notification notification() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "课堂录音", NotificationManager.IMPORTANCE_LOW));
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, StudyActivity.class), flags);
        Intent end = new Intent(this, RecorderService.class).setAction(STOP);
        PendingIntent stop = PendingIntent.getService(this, 1, end, flags);
        Notification.Builder notice = new Notification.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_study)
            .setContentTitle(pausedAt == 0 ? "知隙正在录音" : "录音已暂停")
            .setContentText("点此返回课堂做标记").setContentIntent(open).setOngoing(true)
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setOnlyAlertOnce(true).setUsesChronometer(pausedAt == 0)
            .setWhen(System.currentTimeMillis() - (active == null ? 0 : elapsed()))
            .addAction(new Notification.Action.Builder(null, "停止并保存", stop).build());
        if (Build.VERSION.SDK_INT >= 31) {
            notice.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        }
        return notice.build();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || STOP.equals(intent.getAction())) {
            finish();
            return START_NOT_STICKY;
        }
        if (active != null) return START_NOT_STICKY;
        ended = false;
        stoppedFor = pausedAt = 0;
        starting = false;
        try {
            key = UUID.fromString(intent.getStringExtra("id")).toString();
            if (Build.VERSION.SDK_INT >= 30) {
                startForeground(NOTE, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            } else {
                startForeground(NOTE, notification());
            }
            File folder = root(this);
            if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException();
            long available = folder.getUsableSpace();
            if (available < (20L << 20)) throw new IOException();
            File target = new File(folder, key + ".part");
            if (target.exists() || take(this, key).exists()) throw new IOException();
            working = target;
            startRecording(available - (16L << 20));
            started = SystemClock.elapsedRealtime();
            active = this;
            lock = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MindGap:lecture");
            lock.acquire(DURATION_MS);
        } catch (IOException | RuntimeException e) {
            error = "无法启动录音，请检查麦克风权限、占用情况和剩余空间。";
            finish();
        }
        return START_NOT_STICKY;
    }

    static void configureVoice(MediaRecorder recorder) {
        recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
        recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
        recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
        recorder.setAudioSamplingRate(44100);
        recorder.setAudioChannels(1);
        recorder.setAudioEncodingBitRate(64000);
    }

    private void startRecording(long limit) throws IOException {
        recorder = Build.VERSION.SDK_INT >= 31 ? new MediaRecorder(this) : new MediaRecorder();
        configureVoice(recorder);
        recorder.setMaxDuration(DURATION_MS);
        recorder.setMaxFileSize(limit);
        recorder.setOutputFile(working.getAbsolutePath());
        recorder.setOnErrorListener((source, what, extra) -> {
            if (source != recorder) return;
            error = "录音中断，请检查设备和剩余空间。";
            finish();
        });
        recorder.setOnInfoListener((source, what, extra) -> {
            if (source == recorder && (what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_DURATION_REACHED ||
                    what == MediaRecorder.MEDIA_RECORDER_INFO_MAX_FILESIZE_REACHED)) finish();
        });
        recorder.prepare();
        recorder.start();
    }

    // Some devices finalize their MPEG-4 container before dispatching the limit
    // callback. In that case stop() throws even though the file is playable.
    private boolean finalizedBySystem() {
        MediaMetadataRetriever media = new MediaMetadataRetriever();
        try {
            media.setDataSource(working.getAbsolutePath());
            return Long.parseLong(media.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)) > 0;
        } catch (RuntimeException error) {
            return false;
        } finally {
            try { media.release(); } catch (IOException ignored) {}
        }
    }

    void finish() {
        if (ended) return;
        ended = true;
        boolean saving = active == this;
        if (saving) active = null;
        if (recorder != null) {
            boolean stopped = false;
            try {
                if (saving) {
                    recorder.stop();
                    stopped = true;
                }
            } catch (RuntimeException ignored) {
                // Check the file after releasing the recorder.
            } finally {
                recorder.release();
                recorder = null;
            }
            if (saving && (working.length() == 0 || (!stopped && !finalizedBySystem()) ||
                    !working.renameTo(take(this, key)))) {
                error = "没有获得完整音频。请确认麦克风可用，至少录制一秒。";
            }
        }
        if (lock != null && lock.isHeld()) lock.release();
        if (working != null && working.length() == 0) working.delete();
        working = null;
        stopForeground(STOP_FOREGROUND_REMOVE);
        stopSelf();
    }

    @Override public void onDestroy() {
        finish();
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent unused) { return null; }
}
