package cn.mindgap.study;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.os.PersistableBundle;
import java.io.InputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;

/** Fixed destinations only. Never send personal titles or lesson IDs to a launcher. */
final class StudyShortcuts {
    private static final String[] IDS = {"resume", "record", "review"};
    private static final String[] LABELS = {"继续学习", "开始记课", "复习"};
    private static final int MENU_VERSION = 1;
    private static final AtomicBoolean scheduled = new AtomicBoolean();

    private static String action(Context context, String id) {
        return context.getPackageName() + ".shortcut." + id;
    }

    static String destination(Context context, Intent intent) {
        if (intent == null || intent.getData() != null ||
                (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return null;
        for (String id : IDS) {
            if (action(context, id).equals(intent.getAction())) return id;
        }
        return null;
    }

    static void publish(Context host) {
        if (!scheduled.compareAndSet(false, true)) return;
        Context context = host.getApplicationContext();
        new Thread(() -> {
            try {
                update(context);
            } catch (IOException | RuntimeException unavailable) {
                // Locked profiles and some launchers do not support shortcuts.
                // The three actions remain available from the in-app search.
            }
        }, "mindgap-shortcuts").start();
    }

    private static void update(Context context) throws IOException {
        ShortcutManager service = context.getSystemService(ShortcutManager.class);
        if (service == null) return;
        int count = Math.min(IDS.length, service.getMaxShortcutCountPerActivity());
        if (count < 1) return;
        List<ShortcutInfo> old = service.getDynamicShortcuts();
        if (old.size() == count && old.stream().allMatch(item -> {
            int rank = item.getRank();
            return rank >= 0 && rank < count && IDS[rank].equals(item.getId()) &&
                item.getExtras() != null && item.getExtras().getInt("menu") == MENU_VERSION;
        })) return;
        if (service.isRateLimitingActive()) return;
        List<ShortcutInfo> items = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            String id = IDS[i];
            // Unlike the first intent in a static shortcut, this intent does
            // not clear the task. StudyActivity can keep the live WebView.
            Intent intent = new Intent(context, StudyActivity.class)
                    .setAction(action(context, id))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            Bitmap icon;
            try (InputStream input = context.getAssets().open("quick-" + id + ".png")) {
                icon = BitmapFactory.decodeStream(input);
            }
            if (icon == null) return;
            PersistableBundle extras = new PersistableBundle();
            extras.putInt("menu", MENU_VERSION);
            items.add(new ShortcutInfo.Builder(context, id)
                    .setShortLabel(LABELS[i]).setRank(i).setIcon(Icon.createWithBitmap(icon))
                    .setIntent(intent).setExtras(extras).build());
        }
        service.setDynamicShortcuts(items);
    }
}
