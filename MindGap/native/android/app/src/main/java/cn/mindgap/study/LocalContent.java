package cn.mindgap.study;

import android.content.Context;
import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.MimeTypeMap;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/** A single secure origin for code and IndexedDB. Missing assets never fall back to the network. */
class LocalContent extends WebViewClient {
    static final String ORIGIN = "https://appassets.androidplatform.net";
    static final String PAGE = ORIGIN + "/index.html";
    static final String INCOMING = ORIGIN + "/incoming/";
    private static final String POLICY =
        "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; " +
        "script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; " +
        "connect-src 'self' blob: data:; img-src 'self' blob: data:; " +
        "font-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; media-src 'self' blob: data:";

    private final Context app;
    private final String server;
    private final String bridge;
    private final String policy;

    private static String[] bundledEndpoints(Context app) {
        try (java.io.BufferedReader in = new java.io.BufferedReader(
                new java.io.InputStreamReader(app.getAssets().open("network.txt"), java.nio.charset.StandardCharsets.UTF_8))) {
            String origin = in.readLine();
            String socket = in.readLine();
            final String worker = "[a-z0-9-]+\\.[a-z0-9-]+\\.workers\\.dev";
            if (origin != null && origin.matches("https://" + worker)) {
                return new String[]{origin, socket != null && socket.matches("wss://" + worker) ? socket : ""};
            }
        } catch (IOException ignored) { /* Locally built offline edition. */ }
        return new String[]{"", ""};
    }

    LocalContent(Context context) {
        this.app = context.getApplicationContext();
        String[] endpoints = bundledEndpoints(app);
        server = endpoints[0];
        bridge = endpoints[1];
        policy = POLICY.replace("connect-src 'self'", "connect-src 'self' " + server + " " + bridge);
    }

    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
        // The boot/recovery page may retry the very same packaged document.
        // Never navigate to a different URL, frame, redirect or external page.
        return !request.isForMainFrame() || request.isRedirect() || !"GET".equals(request.getMethod())
            || !PAGE.equals(view.getUrl()) || !PAGE.equals(request.getUrl().toString());
    }

    static File incoming(Context app, String url) {
        if (!url.startsWith(INCOMING)) throw new IllegalArgumentException();
        String id = url.substring(INCOMING.length());
        if (!id.matches("[a-f0-9-]{36}")) throw new IllegalArgumentException();
        return new File(new File(app.getCacheDir(), "inbox"), id);
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found",
            null, new ByteArrayInputStream(new byte[0]));
    }

    @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
        Uri url = request.getUrl();
        if (!request.isForMainFrame() && !request.isRedirect() && !bridge.isEmpty() &&
                "GET".equals(request.getMethod()) && url.toString().equals(bridge + "/v1/link")) return null;
        if (!request.isForMainFrame() && !server.isEmpty() && url.toString().startsWith(server + "/v1/") &&
                !request.isRedirect() && ("https://" + url.getEncodedAuthority()).equals(server) &&
                request.getMethod().matches("GET|OPTIONS|POST|PUT|DELETE")) return null;
        if (!"GET".equals(request.getMethod()) || !"https".equals(url.getScheme()) ||
                !"appassets.androidplatform.net".equals(url.getEncodedAuthority())) return missing();

        String path = url.getPath();
        if (path == null || !path.startsWith("/") || path.contains("..") || path.contains("//") ||
                path.indexOf('\\') >= 0 || path.indexOf('\0') >= 0) return missing();
        if (request.isForMainFrame() && !PAGE.equals(url.toString())) return missing();

        Map<String, String> headers = new HashMap<>();
        headers.put("Content-Security-Policy", policy);
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Cache-Control", "no-store");
        headers.put("Cross-Origin-Resource-Policy", "same-origin");
        String type;
        InputStream input;
        try {
            if (path.startsWith("/recordings/") || path.startsWith("/incoming/")) {
                boolean take = path.startsWith("/recordings/");
                File file = take ? RecorderService.take(app, path.substring("/recordings/".length()))
                    : incoming(app, ORIGIN + path);
                if (!file.isFile()) return missing();
                // External content never inherits an executable MIME type from its name or provider.
                type = take ? "audio/mp4" : "application/octet-stream";
                headers.put("Content-Length", Long.toString(file.length()));
                headers.put("Content-Disposition", "attachment");
                input = new FileInputStream(file);
            } else {
                type = type(path);
                input = app.getAssets().open(path.substring(1), AssetManager.ACCESS_STREAMING);
            }
            String encoding = type.startsWith("text/") || "application/json".equals(type) ? "utf-8" : null;
            return new WebResourceResponse(type, encoding, 200, "OK", headers, input);
        } catch (IOException | RuntimeException e) {
            return missing();
        }
    }

    private static String type(String path) {
        String extension = path.substring(path.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
        switch (extension) {
            case "html": return "text/html";
            case "css": return "text/css";
            case "js":
            case "mjs": return "text/javascript";
            case "json": return "application/json";
            case "wasm": return "application/wasm";
            case "svg": return "image/svg+xml";
            case "woff": return "font/woff";
            case "woff2": return "font/woff2";
            case "ttf": return "font/ttf";
            default:
                String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(extension);
                return mime == null ? "application/octet-stream" : mime;
        }
    }
}
