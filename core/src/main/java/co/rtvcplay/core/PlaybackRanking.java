package co.rtvcplay.core;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;

import org.json.JSONObject;

import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

public final class PlaybackRanking {
    private static final long QUALIFY_MS = 30_000;
    private static final ThreadPoolExecutor NETWORK = new ThreadPoolExecutor(0, 1, 30, TimeUnit.SECONDS,
            new ArrayBlockingQueue<>(32), new ThreadPoolExecutor.DiscardPolicy());

    private final Context app;
    private final String titleId;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable threshold = this::count;
    private long playedMs;
    private long startedAt = -1;
    private boolean sent;

    public PlaybackRanking(Context context, String titleId) {
        app = context.getApplicationContext();
        this.titleId = titleId;
    }

    public void playbackChanged(boolean playing) {
        if (sent) return;
        if (playing && startedAt < 0) {
            startedAt = SystemClock.elapsedRealtime();
            handler.postDelayed(threshold, Math.max(0, QUALIFY_MS - playedMs));
        } else if (!playing && startedAt >= 0) {
            playedMs += SystemClock.elapsedRealtime() - startedAt;
            startedAt = -1;
            handler.removeCallbacks(threshold);
            if (playedMs >= QUALIFY_MS) count();
        }
    }

    private void count() {
        if (sent) return;
        sent = true;
        final Date viewedAt = new Date();
        NETWORK.execute(() -> report(viewedAt));
    }

    private void report(Date viewedAt) {
        try {
            SimpleDateFormat format = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            format.setTimeZone(TimeZone.getTimeZone("America/Bogota"));
            String day = format.format(viewedAt);
            byte[] payload = new JSONObject().put("p_title", titleId).put("p_day", day)
                    .put("p_viewer", DeviceMarker.forScope(app, "view:" + day + ":" + titleId))
                    .toString().getBytes(StandardCharsets.UTF_8);
            for (int attempt = 0; attempt < 2; attempt++) {
                int status = send(payload);
                if (status >= 200 && status < 500) break;
            }
        } catch (Exception ignored) {
            // Rankings can never interrupt playback.
        }
    }

    private int send(byte[] payload) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(BuildConfig.RANKINGS_URL + "/rest/v1/rpc/rtvc_record_view").openConnection();
            connection.setRequestMethod("POST");
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(4000);
            connection.setReadTimeout(6000);
            connection.setDoOutput(true);
            connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
            connection.setRequestProperty("apikey", BuildConfig.SUPABASE_PUBLISHABLE_KEY);
            connection.setFixedLengthStreamingMode(payload.length);
            try (java.io.OutputStream output = connection.getOutputStream()) {
                output.write(payload);
            }
            return connection.getResponseCode();
        } catch (Exception ignored) {
            return 0;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }
}
