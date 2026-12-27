package cn.mindgap.study;

import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Proxy;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import static cn.mindgap.study.StudyActivity.json;

/** Only the packaged UI can submit a reviewed question. WebView networking
 * stays restricted to the existing synchronization and pairing endpoints. */
final class ModelService {
    private final StudyActivity owner;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final ConcurrentHashMap<String, HttpURLConnection> pending = new ConcurrentHashMap<>();

    ModelService(StudyActivity owner) { this.owner = owner; }

    void post(String id, JSONObject data) {
        try {
            URI uri = new URI(data.getString("url"));
            boolean local = "http".equals(uri.getScheme()) && "127.0.0.1".equals(uri.getHost());
            if ((!local && !"https".equals(uri.getScheme())) || uri.getHost() == null ||
                uri.getUserInfo() != null || uri.getFragment() != null || uri.getQuery() != null ||
                uri.toString().length() > 512) throw new IllegalArgumentException();
            JSONObject message = data.getJSONObject("body");
            boolean rpc = "2.0".equals(message.optString("jsonrpc"));
            if (rpc ? !message.optString("method").matches("initialize|notifications/initialized|tools/list|tools/call")
                    : !uri.getPath().endsWith("/chat/completions") || message.optJSONArray("messages") == null)
                throw new IllegalArgumentException();
            String token = data.getString("token"), session = data.optString("session");
            String version = data.optString("version");
            if (!token.matches("[!-~]{0,4096}") || !session.matches("[!-~]{0,512}") ||
                !(version.isEmpty() || version.equals("2025-11-25") || version.equals("2025-06-18")))
                throw new IllegalArgumentException();
            byte[] bytes = message.toString().getBytes(StandardCharsets.UTF_8);
            if (bytes.length > 128 * 1024) throw new IllegalArgumentException();

            HttpURLConnection con = (HttpURLConnection)uri.toURL().openConnection(Proxy.NO_PROXY);
            con.setInstanceFollowRedirects(false);
            con.setUseCaches(false);
            con.setConnectTimeout(12000);
            con.setReadTimeout(180000);
            con.setRequestMethod("POST");
            con.setDoOutput(true);
            con.setFixedLengthStreamingMode(bytes.length);
            con.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            con.setRequestProperty("Accept", rpc ? "application/json, text/event-stream" : "application/json");
            if (!token.isEmpty()) con.setRequestProperty("Authorization", "Bearer " + token);
            if (!version.isEmpty()) con.setRequestProperty("MCP-Protocol-Version", version);
            if (!session.isEmpty()) con.setRequestProperty("Mcp-Session-Id", session);
            if (pending.size() >= 2 || pending.putIfAbsent(id, con) != null) {
                owner.fail(id, "请等待上一题完成。");
                return;
            }
            worker.execute(() -> submit(id, con, bytes));
        } catch (Exception invalid) {
            owner.fail(id, "请核对模型服务地址和参数。");
        }
    }

    private void submit(String id, HttpURLConnection con, byte[] bytes) {
        try {
            if (pending.get(id) != con) return;
            try (OutputStream stream = con.getOutputStream()) {
                if (pending.get(id) != con) return;
                stream.write(bytes);
            }
            int status = con.getResponseCode();
            JSONObject result = json("status", status, "body", "");
            if (status == 200) {
                String type = con.getContentType();
                result.put("sse", type != null && type.startsWith("text/event-stream"));
                result.put("session", con.getHeaderField("Mcp-Session-Id"));
                ByteArrayOutputStream body = new ByteArrayOutputStream();
                try (InputStream stream = con.getInputStream()) {
                    byte[] buf = new byte[8192];
                    for (int n; (n = stream.read(buf)) != -1;) {
                        if (pending.get(id) != con) return;
                        if (body.size() + n > 512 * 1024) {
                            owner.fail(id, "模型服务返回的内容过大，请缩小问题。");
                            return;
                        }
                        body.write(buf, 0, n);
                    }
                }
                result.put("body", body.toString("UTF-8"));
            }
            if (pending.get(id) == con) owner.reply(id, result);
        } catch (Exception e) {
            if (pending.get(id) == con)
                owner.fail(id, "无法连接模型服务或等待超时，请核对地址、证书和服务状态。");
        } finally {
            pending.remove(id, con);
            con.disconnect();
        }
    }

    void cancel(String id) {
        HttpURLConnection con = pending.remove(id);
        if (con != null) new Thread(con::disconnect, "model-cancel").start();
    }

    void close() {
        for (String id : pending.keySet()) cancel(id);
        worker.shutdownNow();
    }
}
