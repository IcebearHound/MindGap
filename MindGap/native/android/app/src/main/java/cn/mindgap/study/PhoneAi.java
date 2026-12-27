package cn.mindgap.study;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipDescription;
import android.content.ClipboardManager;
import android.content.ComponentName;
import android.content.Intent;
import android.os.PersistableBundle;
import org.json.JSONObject;

import static cn.mindgap.study.StudyActivity.json;

/** Only hand over the reviewed text. No generic package launcher or clipboard reader. */
final class PhoneAi {
    private static final String GPT = "com.openai.chatgpt";
    private static final String DEEPSEEK = "com.deepseek.chat";

    private static Intent send(String pkg) {
        return new Intent(Intent.ACTION_SEND).setType("text/plain").setPackage(pkg);
    }

    private static String mode(Activity host, String pkg) {
        if (send(pkg).resolveActivity(host.getPackageManager()) != null) return "share";
        return host.getPackageManager().getLaunchIntentForPackage(pkg) != null ? "paste" : "";
    }

    static JSONObject targets(Activity host) {
        return json("ChatGPT", mode(host, GPT), "DeepSeek", mode(host, DEEPSEEK));
    }

    private static void copy(Activity host, String text) {
        ClipData clip = ClipData.newPlainText("知隙提问", text);
        PersistableBundle flags = new PersistableBundle();
        flags.putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true);
        clip.getDescription().setExtras(flags);
        host.getSystemService(ClipboardManager.class).setPrimaryClip(clip);
    }

    static void handoff(StudyActivity host, String id, JSONObject data) {
        String text = data.optString("text"), action = data.optString("action"), target = data.optString("target");
        if (text.trim().isEmpty() || text.length() > 12000) {
            host.fail(id, "请核对提问文字的长度。");
            return;
        }
        boolean copied = false;
        try {
            if ("copy".equals(action)) {
                copy(host, text);
            } else if ("chooser".equals(action)) {
                Intent picker = Intent.createChooser(send(null).putExtra(Intent.EXTRA_TEXT, text), null);
                picker.putExtra(Intent.EXTRA_EXCLUDE_COMPONENTS, new ComponentName[]{host.getComponentName()});
                host.startActivity(picker);
            } else {
                String pkg = "ChatGPT".equals(target) ? GPT : "DeepSeek".equals(target) ? DEEPSEEK : null;
                // Never switch to clipboard or a different app after the user chose a direct share.
                if (pkg == null || action.isEmpty() || !mode(host, pkg).equals(action)) {
                    host.fail(id, "应用状态已变，请重新打开提问或选择其他应用。");
                    return;
                }
                if ("share".equals(action)) {
                    host.startActivity(send(pkg).putExtra(Intent.EXTRA_TEXT, text));
                } else {
                    Intent launch = host.getPackageManager().getLaunchIntentForPackage(pkg);
                    if (launch == null) throw new IllegalStateException();
                    copy(host, text);
                    copied = true;
                    host.startActivity(launch);
                }
            }
            host.reply(id, json());
        } catch (RuntimeException unavailable) {
            host.fail(id, copied ? "提问已复制，请手动打开应用粘贴。" : "未能交给应用，请换个应用或手动复制提问。");
        }
    }
}
