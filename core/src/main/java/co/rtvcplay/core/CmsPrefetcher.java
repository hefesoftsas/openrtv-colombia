package co.rtvcplay.core;

import android.content.Context;
import android.text.TextUtils;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.GZIPInputStream;

/**
 * Prefetches the user-configured Drupal VOD provider's Home JSON on a daemon thread
 * while Chromium WebView initializes. Does nothing when no CMS provider is configured.
 */
public final class CmsPrefetcher {
    private static final long MAX_AGE_MS = 60_000L;
    private static final int MAX_BYTES = 2 * 1024 * 1024;

    private static final AtomicBoolean inFlight = new AtomicBoolean(false);
    private static volatile String cachedJson = "";
    private static volatile long cachedAtMs = 0L;

    private CmsPrefetcher() {}

    public static void prefetchHome() {
        // No-op when called without a Context (provider base URL is user-configured).
    }

    public static void prefetchHome(Context ctx) {
        if (ctx == null) return;
        String baseUrl = ProviderStore.getActiveCmsBaseUrl(ctx);
        if (TextUtils.isEmpty(baseUrl)) return;
        final String homeUrl = baseUrl + "/api/v1/taxonomy_term/secciones/74";

        long now = System.currentTimeMillis();
        if (!TextUtils.isEmpty(cachedJson) && (now - cachedAtMs) < MAX_AGE_MS) return;
        if (!inFlight.compareAndSet(false, true)) return;

        Thread t = new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(homeUrl).openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(6_000);
                conn.setReadTimeout(8_000);
                conn.setRequestProperty("Accept", "application/json");
                conn.setRequestProperty("Accept-Encoding", "gzip");
                if (conn.getResponseCode() == 200) {
                    InputStream raw = conn.getInputStream();
                    String enc = conn.getContentEncoding();
                    try (InputStream is = "gzip".equalsIgnoreCase(enc) ? new GZIPInputStream(raw) : raw;
                         ByteArrayOutputStream out = new ByteArrayOutputStream(32 * 1024)) {
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = is.read(buf)) != -1) {
                            out.write(buf, 0, n);
                            if (out.size() > MAX_BYTES) return;
                        }
                        if (out.size() > 64) {
                            cachedJson = new String(out.toByteArray(), StandardCharsets.UTF_8);
                            cachedAtMs = System.currentTimeMillis();
                        }
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
                inFlight.set(false);
            }
        }, "andes-home-prefetch");
        t.setDaemon(true);
        t.start();
    }

    public static String consumeHome() {
        String json = cachedJson;
        long ts = cachedAtMs;
        cachedJson = "";
        cachedAtMs = 0L;
        if (TextUtils.isEmpty(json) || (System.currentTimeMillis() - ts) > MAX_AGE_MS) {
            return "";
        }
        return json;
    }
}
