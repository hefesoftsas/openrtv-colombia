package co.rtvcplay.core;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.text.TextUtils;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Locale;

/**
 * Foreground dataSync service keeping private in-app downloads alive and showing live
 * progress notifications even when the user switches apps or turns the screen off.
 */
public final class OfflineDownloadService extends Service {

    private static final String TAG = "RTVCDownloadSvc";
    public static final String ACTION_SYNC = "co.rtvcplay.core.action.DL_SYNC";
    public static final String ACTION_PAUSE_ALL = "co.rtvcplay.core.action.DL_PAUSE_ALL";

    private OfflineDownloadManager manager;
    private OfflineDownloadManager.Listener listener;
    private boolean listenerAttached = false;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    public static void startOrSync(Context ctx) {
        if (ctx == null) return;
        try {
            Intent intent = new Intent(ctx, OfflineDownloadService.class);
            intent.setAction(ACTION_SYNC);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ctx.startForegroundService(intent);
            } else {
                ctx.startService(intent);
            }
        } catch (Exception e) {
            Log.w(TAG, "Could not start download service", e);
        }
    }

    @Override
    public void onCreate() {
        super.onCreate();
        NotificationHelper.ensureChannels(this);
        manager = OfflineDownloadManager.getInstance(this);
        listener = this::updateFromSnapshot;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : ACTION_SYNC;

        // Always enter foreground immediately to satisfy Android 8-15 FGS contract
        PendingIntent pauseAllPi = buildPauseAllPendingIntent();
        Notification initial = NotificationHelper.buildDownloadProgressNotification(
                this,
                "Descargas de Open RTV Colombia",
                "Preparando descarga en segundo plano…",
                0,
                true,
                pauseAllPi
        );
        startForegroundSafely(initial);

        if (ACTION_PAUSE_ALL.equals(action)) {
            manager.pauseAllActiveDownloads();
            detachAndStop();
            return START_NOT_STICKY;
        }

        if (!listenerAttached) {
            listenerAttached = true;
            acquireLocks();
            manager.addListener(listener);
        } else {
            acquireLocks();
            updateFromSnapshot(manager.getDownloadsJson());
        }
        return START_NOT_STICKY;
    }

    @SuppressWarnings("deprecation")
    private void acquireLocks() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "rtvcplay:offline_dl");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(45L * 60L * 1000L); // 45-minute safety ceiling
            }
        } catch (Exception ignored) {}
        try {
            if (wifiLock == null) {
                WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wm != null) {
                    wifiLock = wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "rtvcplay:offline_wifi");
                    wifiLock.setReferenceCounted(false);
                }
            }
            if (wifiLock != null && !wifiLock.isHeld()) {
                wifiLock.acquire();
            }
        } catch (Exception ignored) {}
    }

    private void releaseLocks() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Exception ignored) {}
        try {
            if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        } catch (Exception ignored) {}
    }

    private void updateFromSnapshot(String json) {
        try {
            JSONObject root = new JSONObject(json);
            JSONArray items = root.optJSONArray("items");
            int activeCount = 0;
            int totalPct = 0;
            long activeBytes = 0L;
            String leadTitle = "";
            boolean anyIndeterminate = true;

            if (items != null) {
                for (int i = 0; i < items.length(); i++) {
                    JSONObject it = items.optJSONObject(i);
                    if (it == null) continue;
                    String state = it.optString("state", "");
                    if ("preparing".equals(state) || "queued".equals(state) || "downloading".equals(state)) {
                        activeCount++;
                        int pct = Math.max(0, Math.min(100, it.optInt("percent", 0)));
                        totalPct += pct;
                        activeBytes += Math.max(0L, it.optLong("bytesDownloaded", 0L));
                        if ("downloading".equals(state) && pct > 0) {
                            anyIndeterminate = false;
                        }
                        if (TextUtils.isEmpty(leadTitle)) {
                            String ep = it.optString("episodeTitle", "");
                            String main = it.optString("title", "Open RTV Colombia");
                            leadTitle = !TextUtils.isEmpty(ep) ? ep : main;
                        }
                    }
                }
            }

            if (activeCount == 0) {
                detachAndStop();
                return;
            }

            int avgPct = Math.max(0, Math.min(100, totalPct / activeCount));
            String title = activeCount == 1
                    ? "Descargando: " + leadTitle
                    : "Descargando " + activeCount + " elementos";
            String sizeStr = formatBytes(activeBytes);
            String text;
            if (anyIndeterminate) {
                text = sizeStr.isEmpty() ? "Preparando · Solo en Open RTV Colombia" : sizeStr + " · Solo en Open RTV Colombia";
            } else {
                text = avgPct + "% · " + sizeStr + " · Solo en Open RTV Colombia";
            }

            Notification notif = NotificationHelper.buildDownloadProgressNotification(
                    this, title, text, avgPct, anyIndeterminate, buildPauseAllPendingIntent());
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(NotificationHelper.ID_DOWNLOAD_PROGRESS, notif);
            }
        } catch (Exception e) {
            Log.w(TAG, "Failed updating download notification", e);
        }
    }

    private void startForegroundSafely(Notification notif) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NotificationHelper.ID_DOWNLOAD_PROGRESS, notif,
                        ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } else {
                startForeground(NotificationHelper.ID_DOWNLOAD_PROGRESS, notif);
            }
        } catch (Exception e) {
            Log.w(TAG, "startForeground failed", e);
        }
    }

    private PendingIntent buildPauseAllPendingIntent() {
        Intent pauseIntent = new Intent(this, OfflineDownloadService.class);
        pauseIntent.setAction(ACTION_PAUSE_ALL);
        return PendingIntent.getService(
                this, 4102, pauseIntent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void detachAndStop() {
        releaseLocks();
        if (listenerAttached && manager != null) {
            listenerAttached = false;
            manager.removeListener(listener);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }
        stopSelf();
    }

    private static String formatBytes(long bytes) {
        if (bytes <= 0L) return "";
        if (bytes < 1024L * 1024L) {
            return String.format(Locale.US, "%.0f KB", bytes / 1024.0);
        }
        return String.format(Locale.US, "%.1f MB", bytes / (1024.0 * 1024.0));
    }

    @Override
    public void onDestroy() {
        releaseLocks();
        if (listenerAttached && manager != null) {
            listenerAttached = false;
            manager.removeListener(listener);
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
