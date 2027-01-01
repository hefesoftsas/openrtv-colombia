package co.rtvcplay.core;

import android.net.Uri;
import android.util.LruCache;
import android.webkit.WebResourceResponse;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public final class ProxyHandler {
    private static final String APP_ASSET_HOST = "appassets.androidplatform.net";
    private static final Pattern RT_SCORECARD = Pattern.compile(
            "<script[^>]*\\bid=[\"']media-scorecard-json[\"'][^>]*>(.*?)</script>", Pattern.DOTALL);

    private final String userAgent;
    private final LruCache<String, byte[]> rottenTomatoesCache = new LruCache<>(32);
    private final LruCache<String, byte[]> imdbProxyCache = new LruCache<>(64);

    public ProxyHandler(String userAgent) {
        this.userAgent = (userAgent == null || userAgent.trim().isEmpty())
                ? "Mozilla/5.0 (Android)"
                : userAgent;
    }

    public WebResourceResponse maybeHandle(Uri uri) {
        if (uri == null || !APP_ASSET_HOST.equalsIgnoreCase(uri.getHost())) {
            return null;
        }
        String path = uri.getPath();
        if ("/proxy/imdb-suggest".equals(path)) {
            return proxyImdbSuggest(uri.getQueryParameter("q"));
        }
        if ("/proxy/rotten-tomatoes".equals(path)) {
            return proxyRottenTomatoes(uri.getQueryParameter("id"));
        }
        return null;
    }

    public void evictAll() {
        imdbProxyCache.evictAll();
        rottenTomatoesCache.evictAll();
    }

    private WebResourceResponse proxyImdbSuggest(String rawQuery) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Access-Control-Allow-Origin", "*");
        headers.put("Cache-Control", "max-age=86400");
        byte[] empty = "{\"d\":[]}".getBytes(StandardCharsets.UTF_8);
        if (rawQuery == null) {
            return new WebResourceResponse("application/json", "UTF-8", 200, "OK", headers, new ByteArrayInputStream(empty));
        }
        String q = rawQuery.trim();
        if (q.isEmpty() || q.length() > 80) {
            return new WebResourceResponse("application/json", "UTF-8", 200, "OK", headers, new ByteArrayInputStream(empty));
        }
        String cacheKey = q.toLowerCase();
        byte[] cached = imdbProxyCache.get(cacheKey);
        if (cached != null) {
            return new WebResourceResponse("application/json", "UTF-8", 200, "OK", headers, new ByteArrayInputStream(cached));
        }
        HttpURLConnection conn = null;
        try {
            String encoded = URLEncoder.encode(cacheKey, "UTF-8").replace("+", "%20");
            URL url = new URL("https://v3.sg.media-imdb.com/suggestion/x/" + encoded + ".json");
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(6000);
            conn.setRequestProperty("User-Agent", userAgent);
            conn.setRequestProperty("Accept", "application/json");
            if (conn.getResponseCode() == 200) {
                try (InputStream is = conn.getInputStream();
                     ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
                    byte[] buf = new byte[4096];
                    int n;
                    while ((n = is.read(buf)) != -1) {
                        baos.write(buf, 0, n);
                        if (baos.size() > 262144) break;
                    }
                    byte[] payload = baos.toByteArray();
                    if (payload.length > 0 && payload.length <= 131072) {
                        imdbProxyCache.put(cacheKey, payload);
                    }
                    return new WebResourceResponse("application/json", "UTF-8", 200, "OK", headers,
                            new ByteArrayInputStream(payload));
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
        return new WebResourceResponse("application/json", "UTF-8", 200, "OK", headers, new ByteArrayInputStream(empty));
    }

    private WebResourceResponse proxyRottenTomatoes(String id) {
        byte[] payload = "{}".getBytes(StandardCharsets.UTF_8);
        if (id != null && id.length() <= 150 && id.matches("(m|tv)/[a-z0-9_]+")) {
            byte[] cached = rottenTomatoesCache.get(id);
            if (cached != null) {
                payload = cached;
            } else {
                HttpURLConnection connection = null;
                try {
                    connection = (HttpURLConnection) new URL("https://www.rottentomatoes.com/" + id).openConnection();
                    connection.setInstanceFollowRedirects(false);
                    connection.setConnectTimeout(4500);
                    connection.setReadTimeout(4500);
                    connection.setRequestProperty("User-Agent", userAgent);
                    try (InputStream input = connection.getInputStream();
                         ByteArrayOutputStream page = new ByteArrayOutputStream()) {
                        byte[] buffer = new byte[8192];
                        int count;
                        while (page.size() < 2_000_000 && (count = input.read(buffer)) != -1) {
                            page.write(buffer, 0, count);
                        }
                        Matcher matcher = RT_SCORECARD.matcher(new String(page.toByteArray(), StandardCharsets.UTF_8));
                        if (matcher.find()) {
                            JSONObject scores = new JSONObject(matcher.group(1));
                            JSONObject result = new JSONObject();
                            putTomatoesScore(result, "critics", scores.optJSONObject("criticsScore"));
                            putTomatoesScore(result, "audience", scores.optJSONObject("audienceScore"));
                            result.put("description", scores.optString("description"));
                            payload = result.toString().getBytes(StandardCharsets.UTF_8);
                            rottenTomatoesCache.put(id, payload);
                        }
                    }
                } catch (Exception ignored) {
                } finally {
                    if (connection != null) connection.disconnect();
                }
            }
        }
        return new WebResourceResponse("application/json", "UTF-8", new ByteArrayInputStream(payload));
    }

    private void putTomatoesScore(JSONObject result, String key, JSONObject score) throws JSONException {
        if (score == null) return;
        String percent = score.optString("scorePercent");
        if (percent.matches("(100|[1-9]?[0-9])%")) result.put(key, percent);
    }
}
