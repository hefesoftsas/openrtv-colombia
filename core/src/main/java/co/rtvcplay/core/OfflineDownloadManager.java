package co.rtvcplay.core;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.common.util.Util;
import androidx.media3.database.DatabaseProvider;
import androidx.media3.database.StandaloneDatabaseProvider;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.cache.CacheDataSource;
import androidx.media3.datasource.cache.NoOpCacheEvictor;
import androidx.media3.datasource.cache.SimpleCache;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.hls.offline.HlsDownloader;
import androidx.media3.exoplayer.offline.DefaultDownloadIndex;
import androidx.media3.exoplayer.offline.Download;
import androidx.media3.exoplayer.offline.DownloadCursor;
import androidx.media3.exoplayer.offline.DownloadHelper;
import androidx.media3.exoplayer.offline.DownloadManager;
import androidx.media3.exoplayer.offline.DownloadRequest;
import androidx.media3.exoplayer.offline.Downloader;
import androidx.media3.exoplayer.offline.DownloaderFactory;
import androidx.media3.exoplayer.offline.ProgressiveDownloader;
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArraySet;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Private, in-app-only offline download manager backed by Media3 SimpleCache + DownloadManager.
 * All media segments, thumbnails, and metadata reside strictly inside app-private noBackupFilesDir
 * (invisible to Files, Gallery, or any external app).
 */
@OptIn(markerClass = UnstableApi.class)
public final class OfflineDownloadManager {
    private static final String TAG = "RTVCOffline";
    private static final String PREFS_NAME = "rtvc_offline_meta_v1";
    private static final String SETTINGS_PREFS_NAME = "rtvc_offline_settings_v1";
    private static final String KEY_DOWNLOAD_LIMIT_BYTES = "download_limit_bytes";
    private static final long MIN_LIMIT_BYTES = 512L * 1024L * 1024L;
    private static final long MAX_LIMIT_BYTES = 12L * 1024L * 1024L * 1024L;
    private static final long DEFAULT_LIMIT_BYTES = 5L * 1024L * 1024L * 1024L;
    private static final String USER_AGENT = "OpenRTVColombia/1.0 (Android)";
    private static final int STOP_REASON_USER_PAUSED = 1;
    private static final int STOP_REASON_LIMIT_REACHED = 2;
    private static final long PROGRESS_POLL_MS = 650L;

    public interface Listener {
        void onDownloadsChanged(String downloadsJson);
    }

    private static volatile OfflineDownloadManager instance;

    private final Context app;
    private final File mediaDir;
    private final File thumbsDir;
    private final SharedPreferences prefs;
    private final SharedPreferences settingsPrefs;
    private final DatabaseProvider dbProvider;
    private final SimpleCache cache;
    private final DefaultHttpDataSource.Factory httpFactory;
    private final CacheDataSource.Factory playbackFactory;
    private final DownloadManager downloadManager;
    private final ExecutorService prepExecutor;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Set<Listener> listeners = new CopyOnWriteArraySet<>();
    private final Set<String> preparingIds = Collections.synchronizedSet(new HashSet<>());
    private final Map<String, Integer> lastNotifiedState = Collections.synchronizedMap(new HashMap<>());
    private boolean polling = false;

    private final Runnable progressPollTask = new Runnable() {
        @Override
        public void run() {
            if (listeners.isEmpty()) {
                polling = false;
                return;
            }
            enforceLimitIfNeeded();
            notifyListenersNow();
            if (hasActiveDownloads()) {
                polling = true;
                mainHandler.postDelayed(this, PROGRESS_POLL_MS);
            } else {
                polling = false;
            }
        }
    };

    public static OfflineDownloadManager getInstance(Context context) {
        if (instance == null) {
            synchronized (OfflineDownloadManager.class) {
                if (instance == null) {
                    instance = new OfflineDownloadManager(context.getApplicationContext());
                }
            }
        }
        return instance;
    }

    private OfflineDownloadManager(Context context) {
        this.app = context.getApplicationContext();
        File base = app.getNoBackupFilesDir();
        this.mediaDir = new File(base, "rtvc_offline_media");
        this.thumbsDir = new File(base, "rtvc_offline_thumbs");
        if (!mediaDir.exists()) mediaDir.mkdirs();
        if (!thumbsDir.exists()) thumbsDir.mkdirs();
        ensureNoMedia(mediaDir);
        ensureNoMedia(thumbsDir);

        this.prefs = app.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        this.settingsPrefs = app.getSharedPreferences(SETTINGS_PREFS_NAME, Context.MODE_PRIVATE);
        this.dbProvider = new StandaloneDatabaseProvider(app);
        this.cache = new SimpleCache(mediaDir, new NoOpCacheEvictor(), dbProvider);
        this.httpFactory = new DefaultHttpDataSource.Factory()
                .setUserAgent(USER_AGENT)
                .setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(25_000)
                .setReadTimeoutMs(30_000);
        this.playbackFactory = new CacheDataSource.Factory()
                .setCache(cache)
                .setUpstreamDataSourceFactory(httpFactory)
                .setCacheWriteDataSinkFactory(null)
                .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR);

        final CacheDataSource.Factory downloadCacheFactory = new CacheDataSource.Factory()
                .setCache(cache)
                .setUpstreamDataSourceFactory(httpFactory);

        final ExecutorService dlExecutor = Executors.newFixedThreadPool(4, r -> {
            Thread t = new Thread(r, "rtvc-offline-dl");
            t.setDaemon(true);
            return t;
        });
        this.prepExecutor = Executors.newFixedThreadPool(2, r -> {
            Thread t = new Thread(r, "rtvc-offline-prep");
            t.setDaemon(true);
            return t;
        });

        DownloaderFactory directFactory = new DownloaderFactory() {
            @NonNull
            @Override
            public Downloader createDownloader(@NonNull DownloadRequest request) {
                MediaItem.Builder mib = new MediaItem.Builder()
                        .setUri(request.uri)
                        .setCustomCacheKey(request.customCacheKey)
                        .setStreamKeys(request.streamKeys);
                if (!TextUtils.isEmpty(request.mimeType)) {
                    mib.setMimeType(request.mimeType);
                }
                MediaItem mi = mib.build();
                int contentType = Util.inferContentTypeForUriAndMimeType(request.uri, request.mimeType);
                if (contentType == C.CONTENT_TYPE_HLS) {
                    return new HlsDownloader(mi, downloadCacheFactory, dlExecutor);
                }
                return new ProgressiveDownloader(mi, downloadCacheFactory, dlExecutor);
            }
        };

        this.downloadManager = new DownloadManager(app, new DefaultDownloadIndex(dbProvider), directFactory);
        this.downloadManager.setMaxParallelDownloads(2);
        this.downloadManager.setMinRetryCount(8);
        this.downloadManager.addListener(new DownloadManager.Listener() {
            @Override
            public void onDownloadChanged(@NonNull DownloadManager dm, @NonNull Download download, Exception finalException) {
                if (finalException != null) {
                    Log.w(TAG, "Download error id=" + download.request.id, finalException);
                }
                handleDownloadStateNotification(download);
                enforceLimitIfNeeded();
                notifyListenersNow();
                ensurePolling();
            }

            @Override
            public void onDownloadRemoved(@NonNull DownloadManager dm, @NonNull Download download) {
                lastNotifiedState.remove(download.request.id);
                removeMetadataAndThumb(download.request.id);
                notifyListenersNow();
            }
        });
        this.downloadManager.resumeDownloads();
    }

    private void handleDownloadStateNotification(@NonNull Download download) {
        String id = download.request.id;
        int state = download.state;
        Log.i(TAG, "Download state id=" + id + " state=" + state + " reason=" + download.failureReason + " bytes=" + download.getBytesDownloaded());
        Integer prev = lastNotifiedState.put(id, state);
        if (prev != null && prev == state) return;

        if (state == Download.STATE_QUEUED || state == Download.STATE_DOWNLOADING || state == Download.STATE_RESTARTING) {
            OfflineDownloadService.startOrSync(app);
        } else if (state == Download.STATE_COMPLETED) {
            JSONObject meta = loadMeta(id);
            String title = meta != null ? meta.optString("title", "Open RTV Colombia") : "Open RTV Colombia";
            String epTitle = meta != null ? meta.optString("episodeTitle", "") : "";
            String displayTitle = !TextUtils.isEmpty(epTitle) ? epTitle : title;
            String subtitle = !TextUtils.isEmpty(epTitle) ? title : (meta != null ? meta.optString("seasonTitle", "") : "");
            String thumbName = meta != null ? meta.optString("thumbName", "") : "";
            File thumbFile = !TextUtils.isEmpty(thumbName) ? getOfflineThumbFile(thumbName) : null;
            NotificationHelper.notifyDownloadCompleted(app, id, displayTitle, subtitle, thumbFile);
        } else if (state == Download.STATE_FAILED) {
            JSONObject meta = loadMeta(id);
            String title = meta != null ? meta.optString("title", "Open RTV Colombia") : "Open RTV Colombia";
            String epTitle = meta != null ? meta.optString("episodeTitle", "") : "";
            String displayTitle = !TextUtils.isEmpty(epTitle) ? epTitle : title;
            NotificationHelper.notifyDownloadFailed(app, id, displayTitle);
        }
    }

    private void ensureNoMedia(File dir) {
        try {
            File nm = new File(dir, ".nomedia");
            if (!nm.exists()) nm.createNewFile();
        } catch (Exception ignored) {}
    }

    public DataSource.Factory getPlaybackDataSourceFactory() {
        return playbackFactory;
    }

    public void addListener(Listener listener) {
        if (listener == null) return;
        listeners.add(listener);
        listener.onDownloadsChanged(getDownloadsJson());
        ensurePolling();
    }

    public void removeListener(Listener listener) {
        if (listener == null) return;
        listeners.remove(listener);
        if (listeners.isEmpty()) {
            polling = false;
            mainHandler.removeCallbacks(progressPollTask);
        }
    }

    private void ensurePolling() {
        mainHandler.post(() -> {
            if (!listeners.isEmpty() && !polling && hasActiveDownloads()) {
                polling = true;
                mainHandler.postDelayed(progressPollTask, PROGRESS_POLL_MS);
            }
        });
    }

    private void notifyListenersNow() {
        if (listeners.isEmpty()) return;
        final String json = getDownloadsJson();
        mainHandler.post(() -> {
            for (Listener l : listeners) {
                try {
                    l.onDownloadsChanged(json);
                } catch (Exception ignored) {}
            }
        });
    }

    private boolean hasActiveDownloads() {
        if (!preparingIds.isEmpty()) return true;
        try (DownloadCursor cursor = downloadManager.getDownloadIndex().getDownloads()) {
            while (cursor.moveToNext()) {
                int st = cursor.getDownload().state;
                if (st == Download.STATE_QUEUED || st == Download.STATE_DOWNLOADING || st == Download.STATE_RESTARTING) {
                    return true;
                }
            }
        } catch (Exception ignored) {}
        return false;
    }

    private static long clampLimitBytes(long raw) {
        if (raw <= 0L || raw > MAX_LIMIT_BYTES) return MAX_LIMIT_BYTES;
        return Math.max(MIN_LIMIT_BYTES, raw);
    }

    public long getDownloadLimitBytes() {
        return clampLimitBytes(settingsPrefs.getLong(KEY_DOWNLOAD_LIMIT_BYTES, DEFAULT_LIMIT_BYTES));
    }

    public long getDeviceFreeBytes() {
        try {
            return new android.os.StatFs(mediaDir.getAbsolutePath()).getAvailableBytes();
        } catch (Throwable ignored) {
            return 0L;
        }
    }

    public long getCurrentDownloadedBytes() {
        long total = 0L;
        try (DownloadCursor cursor = downloadManager.getDownloadIndex().getDownloads()) {
            while (cursor.moveToNext()) {
                Download dl = cursor.getDownload();
                if (dl != null) {
                    total += Math.max(0L, dl.getBytesDownloaded());
                }
            }
        } catch (Exception ignored) {}
        return total;
    }

    public boolean isLimitReached() {
        long lim = getDownloadLimitBytes();
        return lim > 0L && getCurrentDownloadedBytes() >= lim;
    }

    public void setDownloadLimitBytes(long limitBytes) {
        final long safe = clampLimitBytes(limitBytes);
        settingsPrefs.edit().putLong(KEY_DOWNLOAD_LIMIT_BYTES, safe).apply();
        mainHandler.post(() -> {
            if (safe > 0L && getCurrentDownloadedBytes() >= safe) {
                enforceLimitIfNeeded();
            } else {
                resumeLimitPausedDownloads();
            }
            notifyListenersNow();
            ensurePolling();
        });
    }

    private void enforceLimitIfNeeded() {
        long lim = getDownloadLimitBytes();
        if (lim <= 0L) return;
        if (getCurrentDownloadedBytes() < lim) return;
        Runnable pauseTask = () -> {
            preparingIds.clear();
            try (DownloadCursor cursor = downloadManager.getDownloadIndex().getDownloads(
                    Download.STATE_QUEUED, Download.STATE_DOWNLOADING, Download.STATE_RESTARTING)) {
                while (cursor.moveToNext()) {
                    downloadManager.setStopReason(cursor.getDownload().request.id, STOP_REASON_LIMIT_REACHED);
                }
            } catch (Exception ignored) {}
        };
        if (Looper.myLooper() == Looper.getMainLooper()) {
            pauseTask.run();
        } else {
            mainHandler.post(pauseTask);
        }
    }

    private void resumeLimitPausedDownloads() {
        boolean anyResumed = false;
        try (DownloadCursor cursor = downloadManager.getDownloadIndex().getDownloads(Download.STATE_STOPPED)) {
            while (cursor.moveToNext()) {
                Download dl = cursor.getDownload();
                if (dl != null && dl.stopReason == STOP_REASON_LIMIT_REACHED) {
                    downloadManager.setStopReason(dl.request.id, Download.STOP_REASON_NONE);
                    anyResumed = true;
                }
            }
        } catch (Exception ignored) {}
        if (anyResumed) {
            downloadManager.resumeDownloads();
            OfflineDownloadService.startOrSync(app);
        }
    }

    public int enqueueBatch(String arrayJson) {
        if (TextUtils.isEmpty(arrayJson)) return 0;
        if (isLimitReached()) {
            notifyListenersNow();
            return -1;
        }
        int accepted = 0;
        try {
            JSONArray arr = new JSONArray(arrayJson);
            for (int i = 0; i < arr.length(); i++) {
                if (isLimitReached()) break;
                JSONObject obj = arr.optJSONObject(i);
                if (obj != null && enqueueDownload(obj.toString())) {
                    accepted++;
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "enqueueBatch failed", e);
        }
        return accepted;
    }

    public boolean enqueueDownload(String payloadJson) {
        if (TextUtils.isEmpty(payloadJson)) return false;
        final JSONObject meta;
        try {
            meta = new JSONObject(payloadJson);
        } catch (Exception e) {
            return false;
        }
        if (meta.optBoolean("isLive", false)) return false;

        final String itemId = meta.optString("itemId", "").trim();
        final String episodeId = meta.optString("episodeId", "").trim();
        final String downloadId = buildDownloadId(itemId, episodeId);
        if (TextUtils.isEmpty(downloadId)) return false;

        // Resume or retry if already in index instead of duplicating
        try {
            Download existing = downloadManager.getDownloadIndex().getDownload(downloadId);
            if (existing != null) {
                if (existing.state == Download.STATE_COMPLETED) {
                    notifyListenersNow();
                    return true;
                }
                if (isLimitReached()) {
                    notifyListenersNow();
                    return false;
                }
                if (existing.state == Download.STATE_FAILED) {
                    lastNotifiedState.remove(downloadId);
                    Log.i(TAG, "Retrying FAILED download id=" + downloadId + " uri=" + existing.request.uri);
                    downloadManager.addDownload(existing.request);
                    downloadManager.resumeDownloads();
                    OfflineDownloadService.startOrSync(app);
                } else if (existing.state == Download.STATE_STOPPED) {
                    downloadManager.setStopReason(downloadId, Download.STOP_REASON_NONE);
                    downloadManager.resumeDownloads();
                    OfflineDownloadService.startOrSync(app);
                }
                notifyListenersNow();
                ensurePolling();
                return true;
            }
        } catch (Exception ignored) {}

        if (isLimitReached()) {
            notifyListenersNow();
            return false;
        }

        if (!preparingIds.add(downloadId)) return true;
        try {
            meta.put("downloadId", downloadId);
            meta.put("addedAt", System.currentTimeMillis());
            saveMeta(downloadId, meta);
        } catch (Exception ignored) {}
        notifyListenersNow();
        ensurePolling();
        OfflineDownloadService.startOrSync(app);

        prepExecutor.execute(() -> {
            try {
                String mediaType = meta.optString("mediaType", "video");
                String baseUrlHls = meta.optString("baseUrlHls", "");
                if (TextUtils.isEmpty(baseUrlHls) || !baseUrlHls.contains("[node:field_asset_id]")) {
                    baseUrlHls = ProviderStore.getActiveBaseHls(app);
                }
                String cmsBaseUrl = ProviderStore.sanitizeOrigin(meta.optString("cmsBaseUrl", ""));
                if (TextUtils.isEmpty(cmsBaseUrl)) {
                    cmsBaseUrl = ProviderStore.getActiveCmsBaseUrl(app);
                }
                String streamUrl = meta.optString("streamUrl", "").trim();
                String assetId = meta.optString("assetId", "").trim();
                String videoNodeId = meta.optString("videoNodeId", "").trim();

                if (TextUtils.isEmpty(streamUrl)) {
                    if (TextUtils.isEmpty(assetId) && !TextUtils.isEmpty(videoNodeId) && !TextUtils.isEmpty(cmsBaseUrl)) {
                        assetId = fetchAssetIdFromVideoNode(cmsBaseUrl, videoNodeId);
                    }
                    if (!TextUtils.isEmpty(assetId) && !TextUtils.isEmpty(baseUrlHls)) {
                        streamUrl = safeMediaUrl(baseUrlHls.replace("[node:field_asset_id]", assetId));
                    }
                } else {
                    streamUrl = safeMediaUrl(streamUrl);
                }

                if (TextUtils.isEmpty(streamUrl)) {
                    Log.w(TAG, "No resolvable stream URL for downloadId=" + downloadId);
                    preparingIds.remove(downloadId);
                    removeMetadataAndThumb(downloadId);
                    notifyListenersNow();
                    return;
                }

                String artworkUrl = meta.optString("artworkUrl", "");
                if (TextUtils.isEmpty(artworkUrl)) {
                    artworkUrl = meta.optString("parentArtworkUrl", "");
                }
                String thumbFileName = savePrivateThumbnail(downloadId, artworkUrl);

                synchronized (this) {
                    JSONObject fresh = loadMeta(downloadId);
                    if (fresh == null) fresh = meta;
                    fresh.put("streamUrl", streamUrl);
                    fresh.put("assetId", assetId);
                    if (!TextUtils.isEmpty(thumbFileName)) {
                        fresh.put("thumbName", thumbFileName);
                    }
                    fresh.put("mediaType", mediaType);
                    saveMeta(downloadId, fresh);
                }

                final String finalUrl = streamUrl;
                final boolean isHls = finalUrl.toLowerCase(Locale.US).contains(".m3u8");
                if (isHls) {
                    prepareAndAddHlsDownload(downloadId, finalUrl);
                } else {
                    DownloadRequest req = new DownloadRequest.Builder(downloadId, Uri.parse(finalUrl)).build();
                    mainHandler.post(() -> {
                        preparingIds.remove(downloadId);
                        downloadManager.addDownload(req);
                        downloadManager.resumeDownloads();
                        notifyListenersNow();
                        ensurePolling();
                    });
                }
            } catch (Exception e) {
                Log.w(TAG, "Failed preparing download " + downloadId, e);
                preparingIds.remove(downloadId);
                notifyListenersNow();
            }
        });
        return true;
    }

    private void prepareAndAddHlsDownload(String downloadId, String hlsUrl) {
        // Deterministic single-variant HLS selection (avoids downloading all 4 bitrates or DownloadHelper flakiness)
        String selectedUrl = resolveSingleHlsVariant(hlsUrl, 1_600_000);
        if (TextUtils.isEmpty(selectedUrl)) {
            selectedUrl = hlsUrl;
        }
        final String finalVariantUrl = selectedUrl;
        Log.i(TAG, "Enqueue HLS download id=" + downloadId + " variant=" + finalVariantUrl);

        synchronized (this) {
            JSONObject fresh = loadMeta(downloadId);
            if (fresh != null) {
                try {
                    fresh.put("downloadStreamUrl", finalVariantUrl);
                    saveMeta(downloadId, fresh);
                } catch (Exception ignored) {}
            }
        }

        final DownloadRequest req = new DownloadRequest.Builder(downloadId, Uri.parse(finalVariantUrl))
                .setMimeType(MimeTypes.APPLICATION_M3U8)
                .build();
        mainHandler.post(() -> {
            try {
                lastNotifiedState.remove(downloadId);
                downloadManager.addDownload(req);
                downloadManager.resumeDownloads();
                OfflineDownloadService.startOrSync(app);
            } catch (Exception e) {
                Log.w(TAG, "Failed adding HLS DownloadRequest for " + downloadId, e);
            } finally {
                preparingIds.remove(downloadId);
                notifyListenersNow();
                ensurePolling();
            }
        });
    }

    private String resolveSingleHlsVariant(String masterUrl, int maxBandwidthBps) {
        HttpURLConnection conn = null;
        try {
            URL base = new URL(masterUrl);
            conn = (HttpURLConnection) base.openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(15_000);
            conn.setReadTimeout(15_000);
            conn.setRequestProperty("User-Agent", USER_AGENT);
            if (conn.getResponseCode() != 200) {
                Log.w(TAG, "HLS master HTTP " + conn.getResponseCode() + " for " + masterUrl);
                return masterUrl;
            }
            URL effectiveBase = conn.getURL();
            String bestUrl = null;
            int bestBw = -1;
            String lowestUrl = null;
            int lowestBw = Integer.MAX_VALUE;
            boolean pendingStreamInf = false;
            int pendingBw = -1;

            try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String rawLine;
                while ((rawLine = br.readLine()) != null) {
                    String line = rawLine.trim();
                    if (line.isEmpty()) continue;
                    if (line.startsWith("#EXTINF")) {
                        // Already a media playlist
                        return effectiveBase.toString();
                    }
                    if (line.startsWith("#EXT-X-STREAM-INF:")) {
                        pendingStreamInf = true;
                        pendingBw = parseBandwidth(line);
                        continue;
                    }
                    if (line.startsWith("#")) continue;
                    if (pendingStreamInf) {
                        pendingStreamInf = false;
                        String resolved = safeMediaUrl(new URL(effectiveBase, line).toString());
                        int bw = pendingBw > 0 ? pendingBw : 0;
                        if (bw > 0 && bw < lowestBw) {
                            lowestBw = bw;
                            lowestUrl = resolved;
                        }
                        if (bw > 0 && bw <= maxBandwidthBps && bw > bestBw) {
                            bestBw = bw;
                            bestUrl = resolved;
                        } else if (bestUrl == null && bw <= 0) {
                            bestUrl = resolved;
                        }
                    }
                }
            }
            if (!TextUtils.isEmpty(bestUrl)) return bestUrl;
            if (!TextUtils.isEmpty(lowestUrl)) return lowestUrl;
            return effectiveBase.toString();
        } catch (Exception e) {
            Log.w(TAG, "Failed resolving HLS variant for " + masterUrl, e);
            return masterUrl;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static int parseBandwidth(String streamInfLine) {
        String upper = streamInfLine.toUpperCase(Locale.US);
        int idx = upper.indexOf("BANDWIDTH=");
        if (idx < 0) return -1;
        int start = idx + "BANDWIDTH=".length();
        int end = start;
        while (end < upper.length() && Character.isDigit(upper.charAt(end))) end++;
        if (end == start) return -1;
        try {
            return Integer.parseInt(upper.substring(start, end));
        } catch (Exception e) {
            return -1;
        }
    }

    public void pauseDownload(String downloadId) {
        if (TextUtils.isEmpty(downloadId)) return;
        mainHandler.post(() -> {
            try {
                downloadManager.setStopReason(downloadId, STOP_REASON_USER_PAUSED);
                notifyListenersNow();
            } catch (Exception ignored) {}
        });
    }

    public boolean resumeDownload(String downloadId) {
        if (TextUtils.isEmpty(downloadId)) return false;
        if (isLimitReached()) {
            notifyListenersNow();
            return false;
        }
        mainHandler.post(() -> {
            try {
                if (isLimitReached()) {
                    notifyListenersNow();
                    return;
                }
                lastNotifiedState.remove(downloadId);
                Download existing = downloadManager.getDownloadIndex().getDownload(downloadId);
                if (existing != null && existing.state == Download.STATE_FAILED) {
                    Log.i(TAG, "Retrying FAILED download via addDownload id=" + downloadId + " uri=" + existing.request.uri);
                    downloadManager.addDownload(existing.request);
                    downloadManager.resumeDownloads();
                } else if (existing != null && existing.state == Download.STATE_STOPPED) {
                    downloadManager.setStopReason(downloadId, Download.STOP_REASON_NONE);
                    downloadManager.resumeDownloads();
                } else if (existing == null) {
                    JSONObject meta = loadMeta(downloadId);
                    if (meta != null) {
                        enqueueDownload(meta.toString());
                        return;
                    }
                } else {
                    downloadManager.resumeDownloads();
                }
                OfflineDownloadService.startOrSync(app);
                notifyListenersNow();
                ensurePolling();
            } catch (Exception e) {
                Log.w(TAG, "resumeDownload failed for " + downloadId, e);
            }
        });
        return true;
    }

    public void pauseAllActiveDownloads() {
        mainHandler.post(() -> {
            try (DownloadCursor cursor = downloadManager.getDownloadIndex().getDownloads(
                    Download.STATE_QUEUED, Download.STATE_DOWNLOADING, Download.STATE_RESTARTING)) {
                while (cursor.moveToNext()) {
                    downloadManager.setStopReason(cursor.getDownload().request.id, STOP_REASON_USER_PAUSED);
                }
            } catch (Exception ignored) {}
            notifyListenersNow();
        });
    }

    public void removeDownload(String downloadId) {
        if (TextUtils.isEmpty(downloadId)) return;
        preparingIds.remove(downloadId);
        mainHandler.post(() -> {
            try {
                downloadManager.removeDownload(downloadId);
            } catch (Exception ignored) {}
            removeMetadataAndThumb(downloadId);
            if (!isLimitReached()) {
                resumeLimitPausedDownloads();
            }
            notifyListenersNow();
        });
    }

    public void clearAllDownloads() {
        preparingIds.clear();
        mainHandler.post(() -> {
            try {
                downloadManager.removeAllDownloads();
            } catch (Exception ignored) {}
            prefs.edit().clear().apply();
            File[] files = thumbsDir.listFiles();
            if (files != null) {
                for (File f : files) {
                    if (!".nomedia".equals(f.getName())) f.delete();
                }
            }
            notifyListenersNow();
        });
    }

    public DownloadRequest getCompletedDownloadRequest(String streamUrl) {
        if (TextUtils.isEmpty(streamUrl)) return null;
        String normTarget = safeMediaUrl(streamUrl);
        try (DownloadCursor cursor = downloadManager.getDownloadIndex().getDownloads(Download.STATE_COMPLETED)) {
            while (cursor.moveToNext()) {
                Download dl = cursor.getDownload();
                if (dl != null && dl.request != null && dl.request.uri != null) {
                    String dlUrl = safeMediaUrl(dl.request.uri.toString());
                    if (normTarget.equals(dlUrl)) {
                        return dl.request;
                    }
                }
            }
        } catch (Exception ignored) {}
        return null;
    }

    public DownloadRequest getCompletedDownloadRequestById(String downloadId) {
        if (TextUtils.isEmpty(downloadId)) return null;
        try {
            Download dl = downloadManager.getDownloadIndex().getDownload(downloadId);
            if (dl != null && dl.state == Download.STATE_COMPLETED) {
                return dl.request;
            }
        } catch (Exception ignored) {}
        return null;
    }

    public File getOfflineThumbFile(String safeName) {
        if (TextUtils.isEmpty(safeName) || !safeName.matches("[a-zA-Z0-9_-]+\\.jpg")) {
            return null;
        }
        File file = new File(thumbsDir, safeName);
        return (file.exists() && file.isFile()) ? file : null;
    }

    public String getDownloadsJson() {
        long totalBytes = 0L;
        Map<String, Download> indexMap = new HashMap<>();
        try (DownloadCursor cursor = downloadManager.getDownloadIndex().getDownloads()) {
            while (cursor.moveToNext()) {
                Download dl = cursor.getDownload();
                if (dl != null) {
                    indexMap.put(dl.request.id, dl);
                    totalBytes += Math.max(0L, dl.getBytesDownloaded());
                }
            }
        } catch (Exception ignored) {}

        List<JSONObject> rows = new ArrayList<>();
        Map<String, ?> allMeta = prefs.getAll();
        for (Map.Entry<String, ?> entry : allMeta.entrySet()) {
            String downloadId = entry.getKey();
            if (!(entry.getValue() instanceof String)) continue;
            try {
                JSONObject obj = new JSONObject((String) entry.getValue());
                Download dl = indexMap.get(downloadId);
                String state;
                int percent = 0;
                long bytes = 0L;
                long length = -1L;

                if (dl != null) {
                    bytes = Math.max(0L, dl.getBytesDownloaded());
                    length = dl.contentLength;
                    float pct = dl.getPercentDownloaded();
                    percent = pct == C.PERCENTAGE_UNSET ? 0 : Math.max(0, Math.min(100, Math.round(pct)));
                    switch (dl.state) {
                        case Download.STATE_COMPLETED:
                            state = "completed";
                            percent = 100;
                            break;
                        case Download.STATE_DOWNLOADING:
                            state = "downloading";
                            break;
                        case Download.STATE_QUEUED:
                        case Download.STATE_RESTARTING:
                            state = "queued";
                            break;
                        case Download.STATE_STOPPED:
                            state = "paused";
                            break;
                        case Download.STATE_FAILED:
                            state = "failed";
                            break;
                        case Download.STATE_REMOVING:
                            state = "removing";
                            break;
                        default:
                            state = "queued";
                            break;
                    }
                } else if (preparingIds.contains(downloadId)) {
                    state = "preparing";
                } else {
                    continue;
                }

                obj.put("downloadId", downloadId);
                obj.put("state", state);
                obj.put("percent", percent);
                obj.put("bytesDownloaded", bytes);
                obj.put("contentLength", length);
                obj.put("pausedByLimit", dl != null && dl.state == Download.STATE_STOPPED && dl.stopReason == STOP_REASON_LIMIT_REACHED);
                String thumbName = obj.optString("thumbName", "");
                if (!TextUtils.isEmpty(thumbName)) {
                    obj.put("thumbPath", "/offline-thumb/" + thumbName);
                }
                rows.add(obj);
            } catch (Exception ignored) {}
        }

        Collections.sort(rows, Comparator.comparingLong((JSONObject o) -> o.optLong("addedAt", 0L)).reversed());
        JSONArray arr = new JSONArray();
        for (JSONObject r : rows) arr.put(r);

        long limitBytes = getDownloadLimitBytes();
        long freeDeviceBytes = getDeviceFreeBytes();
        boolean limitReached = limitBytes > 0L && totalBytes >= limitBytes;
        try {
            return new JSONObject()
                    .put("totalBytes", totalBytes)
                    .put("limitBytes", limitBytes)
                    .put("freeDeviceBytes", freeDeviceBytes)
                    .put("limitReached", limitReached)
                    .put("items", arr)
                    .toString();
        } catch (Exception e) {
            return "{\"totalBytes\":0,\"limitBytes\":" + limitBytes + ",\"freeDeviceBytes\":" + freeDeviceBytes + ",\"limitReached\":false,\"items\":[]}";
        }
    }

    public static String buildDownloadId(String itemId, String episodeId) {
        String a = itemId == null ? "" : itemId.trim();
        String b = episodeId == null ? "" : episodeId.trim();
        if (a.isEmpty() && b.isEmpty()) return "";
        return b.isEmpty() ? ("item_" + a) : ("ep_" + a + "_" + b);
    }

    private void saveMeta(String downloadId, JSONObject meta) {
        prefs.edit().putString(downloadId, meta.toString()).apply();
    }

    private JSONObject loadMeta(String downloadId) {
        try {
            String raw = prefs.getString(downloadId, null);
            return raw == null ? null : new JSONObject(raw);
        } catch (Exception e) {
            return null;
        }
    }

    private void removeMetadataAndThumb(String downloadId) {
        JSONObject old = loadMeta(downloadId);
        if (old != null) {
            String thumbName = old.optString("thumbName", "");
            if (!TextUtils.isEmpty(thumbName)) {
                File tf = getOfflineThumbFile(thumbName);
                if (tf != null) tf.delete();
            }
        }
        prefs.edit().remove(downloadId).apply();
    }

    private String savePrivateThumbnail(String downloadId, String rawUrl) {
        if (TextUtils.isEmpty(rawUrl)) return "";
        String url = safeMediaUrl(rawUrl);
        if (TextUtils.isEmpty(url)) return "";
        String name = sha256Short(downloadId) + ".jpg";
        File target = new File(thumbsDir, name);
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(8_000);
            conn.setReadTimeout(8_000);
            conn.setRequestProperty("User-Agent", USER_AGENT);
            try (InputStream is = conn.getInputStream();
                 ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = is.read(buf)) != -1) {
                    baos.write(buf, 0, n);
                    if (baos.size() > 2 * 1024 * 1024) return "";
                }
                byte[] bytes = baos.toByteArray();
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
                int sample = 1;
                while ((bounds.outWidth / sample) > 480 || (bounds.outHeight / sample) > 270) {
                    sample *= 2;
                }
                BitmapFactory.Options opts = new BitmapFactory.Options();
                opts.inSampleSize = sample;
                opts.inPreferredConfig = Bitmap.Config.RGB_565;
                Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
                if (bmp == null) return "";
                try (FileOutputStream fos = new FileOutputStream(target)) {
                    bmp.compress(Bitmap.CompressFormat.JPEG, 78, fos);
                }
                bmp.recycle();
                return name;
            }
        } catch (Exception ignored) {
            return "";
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private String fetchAssetIdFromVideoNode(String cmsBaseUrl, String nodeId) throws Exception {
        String base = ProviderStore.sanitizeOrigin(cmsBaseUrl);
        if (TextUtils.isEmpty(base) || TextUtils.isEmpty(nodeId)) return "";
        URL url = new URL(base + "/api/v1/node/video/" + URLEncoder.encode(nodeId, "UTF-8"));
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setConnectTimeout(10_000);
        conn.setReadTimeout(10_000);
        conn.setRequestProperty("User-Agent", USER_AGENT);
        try {
            if (conn.getResponseCode() != 200) return "";
            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream()))) {
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
            }
            JSONObject json = new JSONObject(sb.toString());
            JSONObject video = json.optJSONObject("video");
            if (video == null) return "";
            String aid = video.optString("assetid", "");
            return ("null".equalsIgnoreCase(aid) || aid.trim().isEmpty()) ? "" : aid.trim();
        } finally {
            conn.disconnect();
        }
    }

    private static String sha256Short(String input) {
        try {
            byte[] d = MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(16);
            for (int i = 0; i < 8; i++) {
                sb.append(Character.forDigit((d[i] >> 4) & 15, 16));
                sb.append(Character.forDigit(d[i] & 15, 16));
            }
            return sb.toString();
        } catch (Exception e) {
            return String.valueOf(Math.abs(input.hashCode()));
        }
    }

    private static String safeMediaUrl(String raw) {
        return PlayerActivity.safeMediaUrl(raw);
    }
}
