package co.rtvcplay.core;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.os.Build;
import android.text.TextUtils;

import java.io.File;

/**
 * Centralized notification channel manager and builders for background offline downloads
 * and new catalog release alerts (zero AndroidX dependency).
 */
public final class NotificationHelper {

    public static final String CHANNEL_DOWNLOAD_PROGRESS = "rtvc_downloads_progress";
    public static final String CHANNEL_DOWNLOAD_DONE = "rtvc_downloads_done";
    public static final String CHANNEL_NEW_RELEASES = "rtvc_new_releases";

    public static final int ID_DOWNLOAD_PROGRESS = 4101;
    public static final int ID_NEW_RELEASE_SUMMARY = 4201;

    public static final String EXTRA_OPEN_TAB = "extra_open_tab";
    public static final String EXTRA_OPEN_TITLE_ID = "extra_open_title_id";

    private static final int COLOR_BRAND = Color.parseColor("#009BDB");

    private NotificationHelper() {}

    public static void ensureChannels(Context ctx) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        NotificationChannel progress = new NotificationChannel(
                CHANNEL_DOWNLOAD_PROGRESS,
                "Descargas en curso",
                NotificationManager.IMPORTANCE_LOW
        );
        progress.setDescription("Progreso de descargas en segundo plano dentro de Open RTV Colombia");
        progress.setShowBadge(false);
        progress.enableVibration(false);
        progress.setSound(null, null);
        nm.createNotificationChannel(progress);

        NotificationChannel done = new NotificationChannel(
                CHANNEL_DOWNLOAD_DONE,
                "Descargas completadas",
                NotificationManager.IMPORTANCE_DEFAULT
        );
        done.setDescription("Avisos cuando una película o episodio termina de descargarse");
        nm.createNotificationChannel(done);

        NotificationChannel releases = new NotificationChannel(
                CHANNEL_NEW_RELEASES,
                "Estrenos y novedades",
                NotificationManager.IMPORTANCE_DEFAULT
        );
        releases.setDescription("Nuevas series, películas y documentales disponibles en tus fuentes de Open RTV Colombia");
        nm.createNotificationChannel(releases);
    }

    public static boolean canPostNotifications(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ctx.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                    == PackageManager.PERMISSION_GRANTED;
        }
        return true;
    }

    public static PendingIntent buildLaunchPendingIntent(Context ctx, int reqCode, String openTab, String openTitleId) {
        Intent launch = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        if (launch == null) {
            launch = new Intent();
            launch.setPackage(ctx.getPackageName());
        }
        launch.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (!TextUtils.isEmpty(openTab)) launch.putExtra(EXTRA_OPEN_TAB, openTab);
        if (!TextUtils.isEmpty(openTitleId)) launch.putExtra(EXTRA_OPEN_TITLE_ID, openTitleId);
        return PendingIntent.getActivity(
                ctx, reqCode, launch, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    public static Notification buildDownloadProgressNotification(
            Context ctx,
            String title,
            String contentText,
            int percent,
            boolean indeterminate,
            PendingIntent pauseAction
    ) {
        ensureChannels(ctx);
        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(ctx, CHANNEL_DOWNLOAD_PROGRESS)
                : new Notification.Builder(ctx);

        b.setSmallIcon(R.drawable.ic_notif_download)
                .setColor(COLOR_BRAND)
                .setContentTitle(title)
                .setContentText(contentText)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setProgress(100, Math.max(0, Math.min(100, percent)), indeterminate)
                .setContentIntent(buildLaunchPendingIntent(ctx, ID_DOWNLOAD_PROGRESS, "descargas", null));

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            b.setCategory(Notification.CATEGORY_PROGRESS);
            b.setVisibility(Notification.VISIBILITY_PUBLIC);
        }
        if (pauseAction != null) {
            Notification.Action action = new Notification.Action.Builder(
                    R.drawable.ic_player_pause, "Pausar", pauseAction).build();
            b.addAction(action);
        }
        return b.build();
    }

    public static void notifyDownloadCompleted(Context ctx, String downloadId, String title, String subtitle, File thumbFile) {
        if (!canPostNotifications(ctx)) return;
        ensureChannels(ctx);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        int notifId = 41000 + Math.abs(downloadId.hashCode() % 10000);
        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(ctx, CHANNEL_DOWNLOAD_DONE)
                : new Notification.Builder(ctx);

        String body = TextUtils.isEmpty(subtitle)
                ? "Disponible sin conexión dentro de Open RTV Colombia"
                : subtitle + " · Disponible sin conexión";
        b.setSmallIcon(R.drawable.ic_notif_download)
                .setColor(COLOR_BRAND)
                .setContentTitle("Descarga completa: " + title)
                .setContentText(body)
                .setAutoCancel(true)
                .setContentIntent(buildLaunchPendingIntent(ctx, notifId, "descargas", null));

        Bitmap large = decodeThumb(thumbFile);
        if (large != null) {
            b.setLargeIcon(large);
        }
        nm.notify(notifId, b.build());
    }

    public static void notifyDownloadFailed(Context ctx, String downloadId, String title) {
        if (!canPostNotifications(ctx)) return;
        ensureChannels(ctx);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        int notifId = 41000 + Math.abs(downloadId.hashCode() % 10000);
        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(ctx, CHANNEL_DOWNLOAD_DONE)
                : new Notification.Builder(ctx);

        b.setSmallIcon(R.drawable.ic_notif_download)
                .setColor(COLOR_BRAND)
                .setContentTitle("No se pudo descargar: " + title)
                .setContentText("Toca para reintentar desde Descargas")
                .setAutoCancel(true)
                .setContentIntent(buildLaunchPendingIntent(ctx, notifId, "descargas", null));
        nm.notify(notifId, b.build());
    }

    public static void notifyNewRelease(Context ctx, String titleId, String label, String title, String synopsis, Bitmap poster) {
        if (!canPostNotifications(ctx)) return;
        ensureChannels(ctx);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        int notifId = 42000 + Math.abs(titleId.hashCode() % 10000);
        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(ctx, CHANNEL_NEW_RELEASES)
                : new Notification.Builder(ctx);

        String sub = TextUtils.isEmpty(synopsis) ? "Ya disponible en Open RTV Colombia" : synopsis;
        b.setSmallIcon(R.drawable.ic_notif_rtvc)
                .setColor(COLOR_BRAND)
                .setContentTitle(label)
                .setContentText(title)
                .setAutoCancel(true)
                .setContentIntent(buildLaunchPendingIntent(ctx, notifId, null, titleId));

        if (poster != null) {
            b.setLargeIcon(poster);
            b.setStyle(new Notification.BigPictureStyle()
                    .bigPicture(poster)
                    .setBigContentTitle(title)
                    .setSummaryText(label));
        } else {
            b.setStyle(new Notification.BigTextStyle()
                    .setBigContentTitle(title)
                    .bigText(sub));
        }
        nm.notify(notifId, b.build());
    }

    public static void notifyMultipleReleases(Context ctx, int count, String titlesPreview) {
        if (!canPostNotifications(ctx)) return;
        ensureChannels(ctx);
        NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? new Notification.Builder(ctx, CHANNEL_NEW_RELEASES)
                : new Notification.Builder(ctx);

        String body = TextUtils.isEmpty(titlesPreview)
                ? "Nuevas series y películas disponibles en Open RTV Colombia"
                : titlesPreview;
        b.setSmallIcon(R.drawable.ic_notif_rtvc)
                .setColor(COLOR_BRAND)
                .setContentTitle(count + " estrenos nuevos en Open RTV Colombia")
                .setContentText(body)
                .setStyle(new Notification.BigTextStyle().bigText(body))
                .setAutoCancel(true)
                .setContentIntent(buildLaunchPendingIntent(ctx, ID_NEW_RELEASE_SUMMARY, "inicio", null));
        nm.notify(ID_NEW_RELEASE_SUMMARY, b.build());
    }

    private static Bitmap decodeThumb(File file) {
        if (file == null || !file.exists()) return null;
        try {
            return BitmapFactory.decodeFile(file.getAbsolutePath());
        } catch (Exception e) {
            return null;
        }
    }
}
