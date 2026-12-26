package cn.mindgap.study;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.Set;

/** Inexact, on-device reminders. No cloud, exact alarm or boot privileges. */
public final class StudyReminder extends BroadcastReceiver {
    static final String CHANNEL = "reviews_v1";
    static final String OPEN = "cn.mindgap.study.OPEN_REMINDER";
    private static final int FLAGS = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

    private static PendingIntent alarm(Context context, String id, String title) {
        Uri url = new Uri.Builder().scheme("mindgap").authority("event").appendPath(id).build();
        Intent intent = new Intent(context, StudyReminder.class).setData(url).putExtra("title", title);
        return PendingIntent.getBroadcast(context, 0, intent, FLAGS);
    }

    static void sync(Context context, JSONArray items) throws JSONException {
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        SharedPreferences prefs = context.getSharedPreferences("alerts", Context.MODE_PRIVATE);
        ArrayList<JSONObject> future = new ArrayList<>();
        long now = System.currentTimeMillis();
        for (int i = 0; i < items.length(); i++) {
            JSONObject item = items.getJSONObject(i);
            if (item.getLong("when") > now && !item.getString("id").isEmpty() &&
                    !item.getString("title").isEmpty()) future.add(item);
        }
        future.sort(Comparator.comparingLong(item -> item.optLong("when")));
        // Rescheduling a matching PendingIntent replaces it, preserving changes
        // of date/title without a cancel-and-recreate window.
        Set<String> next = new HashSet<>();
        for (JSONObject item : future) {
            if (next.size() >= 60) break;
            String id = item.getString("id");
            if (next.add(id)) {
                manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, item.getLong("when"),
                    alarm(context, id, item.getString("title")));
            }
        }
        for (String id : prefs.getStringSet("ids", new HashSet<>())) {
            if (!next.contains(id)) manager.cancel(alarm(context, id, ""));
        }
        prefs.edit().putStringSet("ids", next).apply();
    }

    @Override public void onReceive(Context context, Intent intent) {
        if (intent.getData() == null) return;
        String id = intent.getData().getLastPathSegment();
        if (id == null) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) return;
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "学习日程", NotificationManager.IMPORTANCE_DEFAULT));
        Intent link = new Intent(context, StudyActivity.class).setAction(OPEN).setData(intent.getData());
        PendingIntent open = PendingIntent.getActivity(context, 0, link, FLAGS);
        manager.notify(id, 4751, new Notification.Builder(context, CHANNEL).setSmallIcon(R.drawable.ic_study)
            .setContentTitle("学习提醒").setContentText(intent.getStringExtra("title"))
            .setVisibility(Notification.VISIBILITY_PRIVATE)
            .setAutoCancel(true).setContentIntent(open).build());
    }
}
