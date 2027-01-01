package co.rtvcplay.core;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.text.TextUtils;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.zip.GZIPInputStream;

/**
 * Periodic background JobService checking the active Open RTV Colombia Home catalog
 * every 6 hours for newly added series, movies, and documentaries.
 */
public final class CatalogReleaseJobService extends JobService {

    private static final String TAG = "RTVCReleasesJob";
    public static final int JOB_ID = 7401;
    private static final long INTERVAL_MS = 6L * 60L * 60L * 1000L; // 6 hours
    private static final String PREFS_SEEN = "andes_catalog_seen_v1";
    private static final String KEY_SEEN_IDS = "seen_ids";
    private static final int MAX_SEEN_IDS = 400;

    private volatile boolean cancelled = false;

    private static final class ReleaseItem {
        final String id;
        final String title;
        final String label;
        final String synopsis;
        final String posterUrl;

        ReleaseItem(String id, String title, String label, String synopsis, String posterUrl) {
            this.id = id;
            this.title = title;
            this.label = label;
            this.synopsis = synopsis;
            this.posterUrl = posterUrl;
        }
    }

    public static void schedule(Context ctx) {
        if (ctx == null) return;
        try {
            JobScheduler js = (JobScheduler) ctx.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (js == null) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && js.getPendingJob(JOB_ID) != null) {
                return;
            }
            JobInfo info = new JobInfo.Builder(JOB_ID, new ComponentName(ctx, CatalogReleaseJobService.class))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPersisted(true)
                    .setPeriodic(INTERVAL_MS)
                    .build();
            js.schedule(info);
        } catch (Exception e) {
            Log.w(TAG, "Failed scheduling release job", e);
        }
    }

    public static void seedBaselineAsync(Context ctx) {
        if (ctx == null) return;
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_SEEN, Context.MODE_PRIVATE);
        if (!TextUtils.isEmpty(prefs.getString(KEY_SEEN_IDS, ""))) return;
        final Context app = ctx.getApplicationContext();
        Thread t = new Thread(() -> checkForNewReleases(app, false), "rtvc-release-seed");
        t.setDaemon(true);
        t.start();
    }

    public static void checkForNewReleases(Context ctx, boolean allowNotify) {
        String baseUrl = ProviderStore.getActiveCmsBaseUrl(ctx);
        if (TextUtils.isEmpty(baseUrl)) return;
        String json = fetchHomeJson(baseUrl + "/api/v1/taxonomy_term/secciones/74");
        if (TextUtils.isEmpty(json)) return;
        processHomeJson(ctx, json, allowNotify);
    }

    public static void seedBaselineFromJson(Context ctx, String homeJson) {
        if (ctx == null || TextUtils.isEmpty(homeJson)) return;
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_SEEN, Context.MODE_PRIVATE);
        if (!TextUtils.isEmpty(prefs.getString(KEY_SEEN_IDS, ""))) return;
        processHomeJson(ctx, homeJson, false);
    }

    private static void processHomeJson(Context ctx, String homeJson, boolean allowNotify) {
        try {
            List<ReleaseItem> catalog = extractCatalogItems(homeJson);
            if (catalog.isEmpty()) return;

            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_SEEN, Context.MODE_PRIVATE);
            Set<String> seen = loadSeenIds(prefs);

            // First baseline run: record everything silently without spamming notifications
            if (seen.isEmpty()) {
                for (ReleaseItem item : catalog) seen.add(item.id);
                saveSeenIds(prefs, seen);
                return;
            }

            List<ReleaseItem> fresh = new ArrayList<>();
            for (ReleaseItem item : catalog) {
                if (!seen.contains(item.id)) {
                    fresh.add(item);
                    seen.add(item.id);
                }
            }
            if (fresh.isEmpty()) return;
            saveSeenIds(prefs, seen);

            if (!allowNotify || !NotificationHelper.canPostNotifications(ctx)) return;

            if (fresh.size() == 1) {
                ReleaseItem r = fresh.get(0);
                Bitmap poster = downloadPoster(r.posterUrl);
                NotificationHelper.notifyNewRelease(ctx, r.id, r.label, r.title, r.synopsis, poster);
            } else {
                StringBuilder preview = new StringBuilder();
                int limit = Math.min(3, fresh.size());
                for (int i = 0; i < limit; i++) {
                    if (i > 0) preview.append(", ");
                    preview.append(fresh.get(i).title);
                }
                if (fresh.size() > 3) {
                    preview.append(" y ").append(fresh.size() - 3).append(" más");
                }
                NotificationHelper.notifyMultipleReleases(ctx, fresh.size(), preview.toString());
            }
        } catch (Exception e) {
            Log.w(TAG, "Error processing release catalog", e);
        }
    }

    private static List<ReleaseItem> extractCatalogItems(String homeJson) {
        List<ReleaseItem> out = new ArrayList<>();
        Set<String> addedIds = new LinkedHashSet<>();
        try {
            JSONObject root = new JSONObject(homeJson);
            JSONArray widgets = root.optJSONArray("widgets");
            if (widgets == null) return out;
            for (int w = 0; w < widgets.length(); w++) {
                JSONObject widget = widgets.optJSONObject(w);
                if (widget == null) continue;
                String widgetTitle = widget.optString("title", "").toLowerCase(Locale.ROOT);
                JSONArray contents = widget.optJSONArray("contents");
                if (contents == null) continue;
                for (int i = 0; i < contents.length(); i++) {
                    JSONObject obj = contents.optJSONObject(i);
                    if (obj == null) continue;
                    String id = String.valueOf(obj.opt("id")).trim();
                    if (!id.matches("[1-9]\\d{0,8}") || addedIds.contains(id)) continue;
                    String title = obj.optString("title", "").trim();
                    if (title.isEmpty()) continue;

                    String typeRaw = (obj.optString("type", "") + " " + obj.optString("category", "") + " " + widgetTitle).toLowerCase(Locale.ROOT);
                    // Skip live channels & pure audio feeds
                    if (typeRaw.contains("vivo") || typeRaw.contains("radio") || typeRaw.contains("audio") || typeRaw.contains("podcast")) {
                        continue;
                    }

                    String label;
                    if (typeRaw.contains("serie") || typeRaw.contains("temporada") || typeRaw.contains("cap")) {
                        label = "Nueva serie en Open RTV Colombia";
                    } else if (typeRaw.contains("documental")) {
                        label = "Nuevo documental en Open RTV Colombia";
                    } else {
                        label = "Nueva película en Open RTV Colombia";
                    }

                    String synopsis = obj.optString("synopsis", obj.optString("summary", obj.optString("description", "")))
                            .replaceAll("<[^>]+>", " ").replaceAll("\\s+", " ").trim();
                    if (synopsis.length() > 140) synopsis = synopsis.substring(0, 140) + "…";

                    String posterUrl = "";
                    JSONObject images = obj.optJSONObject("images");
                    if (images != null) {
                        posterUrl = images.optString("landscape", images.optString("horizontal", images.optString("poster", "")));
                    }
                    if (TextUtils.isEmpty(posterUrl)) {
                        posterUrl = obj.optString("image", obj.optString("thumbnail", ""));
                    }
                    addedIds.add(id);
                    out.add(new ReleaseItem(id, title, label, synopsis, PlayerActivity.safeMediaUrl(posterUrl)));
                }
            }
        } catch (Exception ignored) {}
        return out;
    }

    private static Set<String> loadSeenIds(SharedPreferences prefs) {
        Set<String> set = new LinkedHashSet<>();
        String raw = prefs.getString(KEY_SEEN_IDS, "");
        if (!TextUtils.isEmpty(raw)) {
            for (String part : raw.split(",")) {
                if (!part.isEmpty()) set.add(part);
            }
        }
        return set;
    }

    private static void saveSeenIds(SharedPreferences prefs, Set<String> seen) {
        List<String> list = new ArrayList<>(seen);
        if (list.size() > MAX_SEEN_IDS) {
            list = list.subList(list.size() - MAX_SEEN_IDS, list.size());
        }
        prefs.edit().putString(KEY_SEEN_IDS, TextUtils.join(",", list)).apply();
    }

    private static String fetchHomeJson(String homeUrl) {
        if (TextUtils.isEmpty(homeUrl)) return "";
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(homeUrl).openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(6_000);
            conn.setReadTimeout(8_000);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("Accept-Encoding", "gzip");
            if (conn.getResponseCode() != 200) return "";
            InputStream raw = conn.getInputStream();
            String enc = conn.getContentEncoding();
            try (InputStream is = "gzip".equalsIgnoreCase(enc) ? new GZIPInputStream(raw) : raw;
                 ByteArrayOutputStream out = new ByteArrayOutputStream(32 * 1024)) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = is.read(buf)) != -1) {
                    out.write(buf, 0, n);
                    if (out.size() > 2 * 1024 * 1024) return "";
                }
                return new String(out.toByteArray(), StandardCharsets.UTF_8);
            }
        } catch (Exception ignored) {
            return "";
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static Bitmap downloadPoster(String urlStr) {
        if (TextUtils.isEmpty(urlStr)) return null;
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(urlStr).openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(5_000);
            conn.setReadTimeout(5_000);
            if (conn.getResponseCode() != 200) return null;
            try (InputStream is = conn.getInputStream(); ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = is.read(buf)) != -1) {
                    baos.write(buf, 0, n);
                    if (baos.size() > 2 * 1024 * 1024) return null;
                }
                byte[] bytes = baos.toByteArray();
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
                int sample = 1;
                while ((bounds.outWidth / sample) > 512 || (bounds.outHeight / sample) > 512) {
                    sample *= 2;
                }
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = sample;
                opts.inPreferredConfig = Bitmap.Config.RGB_565;
                return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
            }
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        cancelled = false;
        Thread t = new Thread(() -> {
            try {
                if (!cancelled) checkForNewReleases(getApplicationContext(), true);
            } finally {
                jobFinished(params, false);
            }
        }, "rtvc-release-job");
        t.setDaemon(true);
        t.start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        cancelled = true;
        return false;
    }
}
