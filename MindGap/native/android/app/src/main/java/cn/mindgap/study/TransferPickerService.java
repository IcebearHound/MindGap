package cn.mindgap.study;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;

/**
 * A user has started a live transfer, but the system camera or document
 * chooser temporarily covers our activity. Keep that one transaction in
 * the foreground. No network, media permissions or file access here.
 */
public final class TransferPickerService extends Service {
    private static final int NOTE = 4752;
    private static final String CHANNEL = "transfer-selection";
    private final Handler main = new Handler(Looper.getMainLooper());
    private static final long LIMIT_MS = 120_000L;

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        try {
            NotificationManager manager = getSystemService(NotificationManager.class);
            manager.createNotificationChannel(new NotificationChannel(
                CHANNEL, "互传选取文件", NotificationManager.IMPORTANCE_LOW));
            Notification notice = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_study)
                .setContentTitle("知隙 · 等待你拍照或选文件")
                .setContentText("本次互传最多等待 2 分钟，返回知隙后结束提醒。")
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setOnlyAlertOnce(true)
                .setOngoing(true)
                .setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
                .build();
            startForeground(NOTE, notice, ServiceInfo.FOREGROUND_SERVICE_TYPE_SHORT_SERVICE);
            // Finish a minute before the system's limit, including when a
            // third-party picker never returns or the user walks away.
            main.postDelayed(() -> stopSelf(startId), LIMIT_MS);
        } catch (RuntimeException unavailable) {
            // An OEM may refuse foreground work. File selection still works;
            // the app keeps an unacknowledged photo available on return.
            stopSelf(startId);
        }
        return START_NOT_STICKY;
    }

    @Override public void onTimeout(int startId) { stopSelf(startId); }
    @Override public void onTimeout(int startId, int type) { stopSelf(startId); }

    @Override public void onDestroy() {
        main.removeCallbacksAndMessages(null);
        stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
}
