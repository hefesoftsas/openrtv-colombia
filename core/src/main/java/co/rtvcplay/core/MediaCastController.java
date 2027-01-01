package co.rtvcplay.core;

import android.app.Activity;
import android.app.Dialog;
import android.content.Context;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.Log;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.security.cert.X509Certificate;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.SSLSocketFactory;
import javax.net.ssl.TrustManager;
import javax.net.ssl.X509TrustManager;

/**
 * Pure-Java LAN media casting controller supporting Chromecast (CastV2 over TLS:8009)
 * and AirPlay (HTTP /play), discovered simultaneously via Android NsdManager.
 * Requires zero Google Play Services dependencies.
 */
public final class MediaCastController {

    private static final String TAG = "RTVCCast";
    private static final String SERVICE_CAST = "_googlecast._tcp.";
    private static final String SERVICE_AIRPLAY = "_airplay._tcp.";
    private static final String DEFAULT_RECEIVER_APP_ID = "CC1AD845";
    private static final String NS_CONNECTION = "urn:x-cast:com.google.cast.tp.connection";
    private static final String NS_HEARTBEAT = "urn:x-cast:com.google.cast.tp.heartbeat";
    private static final String NS_RECEIVER = "urn:x-cast:com.google.cast.receiver";
    private static final String NS_MEDIA = "urn:x-cast:com.google.cast.media";
    private static final String SENDER_ID = "sender-0";
    private static final String RECEIVER_ID = "receiver-0";

    private static final int COLOR_BG = Color.parseColor("#121822");
    private static final int COLOR_CARD = Color.parseColor("#192230");
    private static final int COLOR_BORDER = Color.parseColor("#28364A");
    private static final int COLOR_CYAN = Color.parseColor("#00EAFF");
    private static final int COLOR_CERULEAN = Color.parseColor("#009BDB");
    private static final int COLOR_MUTED = Color.parseColor("#93A4B8");
    private static final int COLOR_GREEN = Color.parseColor("#22C55E");

    public static final class CastDevice {
        public enum Type { CHROMECAST, AIRPLAY }

        public final Type type;
        public final String id;
        public final String name;
        public final String model;
        public final String host;
        public final int port;
        public final boolean audioOnly;

        CastDevice(Type type, String id, String name, String model, String host, int port, boolean audioOnly) {
            this.type = type;
            this.id = id;
            this.name = name;
            this.model = model;
            this.host = host;
            this.port = port;
            this.audioOnly = audioOnly;
        }
    }

    public interface Listener {
        void onDevicesChanged(List<CastDevice> devices);
        void onCastConnecting(CastDevice device);
        void onCastConnected(CastDevice device);
        void onCastPlaybackChanged(boolean playing, long positionMs, long durationMs);
        void onCastDisconnected();
        void onCastError(String message);
    }

    private final Context appContext;
    private final Listener listener;
    private final NsdManager nsdManager;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "rtvc-cast-io");
        t.setDaemon(true);
        return t;
    });
    private ExecutorService readerExecutor;
    private final AtomicInteger requestIdCounter = new AtomicInteger(1);

    // Discovery state
    private WifiManager.MulticastLock multicastLock;
    private NsdManager.DiscoveryListener castDiscoveryListener;
    private NsdManager.DiscoveryListener airplayDiscoveryListener;
    private final ArrayDeque<NsdServiceInfo> resolveQueue = new ArrayDeque<>();
    private final Map<String, CastDevice> discoveredDevices = new LinkedHashMap<>();
    private boolean discovering = false;
    private boolean resolving = false;
    private final Runnable resolveWatchdog = () -> {
        synchronized (resolveQueue) {
            resolving = false;
        }
        resolveNextService();
    };

    // Session state
    private CastDevice activeDevice;
    private SSLSocket castSocket;
    private OutputStream castOut;
    private String transportId;
    private String castSessionId;
    private int mediaSessionId = -1;
    private boolean connected = false;
    private boolean playing = false;
    private long lastPositionMs = 0L;
    private long lastDurationMs = 0L;
    private volatile boolean sessionActive = false;

    // Pending load payload for CastV2
    private JSONObject pendingLoadMedia;
    private double pendingLoadTimeSec = 0.0;
    private boolean pendingLoadSent = false;

    // Heartbeat
    private final Runnable heartbeatTask = new Runnable() {
        @Override
        public void run() {
            if (!sessionActive || activeDevice == null || activeDevice.type != CastDevice.Type.CHROMECAST) {
                return;
            }
            sendCastJsonAsync(RECEIVER_ID, NS_HEARTBEAT, "{\"type\":\"PING\"}");
            mainHandler.postDelayed(this, 5_000L);
        }
    };

    // Active picker dialog
    private Dialog pickerDialog;
    private LinearLayout pickerDevicesContainer;
    private TextView pickerEmptyView;
    private ProgressBar pickerSpinner;

    public MediaCastController(Context context, Listener listener) {
        this.appContext = context.getApplicationContext();
        this.listener = listener;
        this.nsdManager = (NsdManager) appContext.getSystemService(Context.NSD_SERVICE);
    }

    public boolean isConnected() {
        return connected && activeDevice != null;
    }

    public boolean isPlaying() {
        return playing;
    }

    public CastDevice getActiveDevice() {
        return activeDevice;
    }

    public long getLastPositionMs() {
        return lastPositionMs;
    }

    /* ===================== Discovery ===================== */

    public void startDiscovery() {
        if (discovering || nsdManager == null) return;
        discovering = true;
        try {
            WifiManager wm = (WifiManager) appContext.getSystemService(Context.WIFI_SERVICE);
            if (wm != null) {
                if (multicastLock == null) {
                    multicastLock = wm.createMulticastLock("rtvc-cast");
                    multicastLock.setReferenceCounted(true);
                }
                if (!multicastLock.isHeld()) multicastLock.acquire();
            }
        } catch (Exception ignored) {}

        castDiscoveryListener = makeDiscoveryListener(SERVICE_CAST);
        airplayDiscoveryListener = makeDiscoveryListener(SERVICE_AIRPLAY);
        try {
            nsdManager.discoverServices(SERVICE_CAST, NsdManager.PROTOCOL_DNS_SD, castDiscoveryListener);
        } catch (Exception e) {
            Log.w(TAG, "Cast discovery start failed", e);
        }
        try {
            nsdManager.discoverServices(SERVICE_AIRPLAY, NsdManager.PROTOCOL_DNS_SD, airplayDiscoveryListener);
        } catch (Exception e) {
            Log.w(TAG, "AirPlay discovery start failed", e);
        }
    }

    public void stopDiscovery() {
        if (!discovering) return;
        discovering = false;
        mainHandler.removeCallbacks(resolveWatchdog);
        synchronized (resolveQueue) {
            resolveQueue.clear();
            resolving = false;
        }
        if (nsdManager != null) {
            if (castDiscoveryListener != null) {
                try { nsdManager.stopServiceDiscovery(castDiscoveryListener); } catch (Exception ignored) {}
                castDiscoveryListener = null;
            }
            if (airplayDiscoveryListener != null) {
                try { nsdManager.stopServiceDiscovery(airplayDiscoveryListener); } catch (Exception ignored) {}
                airplayDiscoveryListener = null;
            }
        }
        try {
            if (multicastLock != null && multicastLock.isHeld()) multicastLock.release();
        } catch (Exception ignored) {}
    }

    private NsdManager.DiscoveryListener makeDiscoveryListener(String expectedType) {
        return new NsdManager.DiscoveryListener() {
            @Override public void onStartDiscoveryFailed(String serviceType, int errorCode) {}
            @Override public void onStopDiscoveryFailed(String serviceType, int errorCode) {}
            @Override public void onDiscoveryStarted(String serviceType) {}
            @Override public void onDiscoveryStopped(String serviceType) {}

            @Override
            public void onServiceFound(NsdServiceInfo serviceInfo) {
                if (!discovering || serviceInfo == null) return;
                synchronized (resolveQueue) {
                    resolveQueue.add(serviceInfo);
                }
                resolveNextService();
            }

            @Override
            public void onServiceLost(NsdServiceInfo serviceInfo) {
                if (serviceInfo == null || serviceInfo.getServiceName() == null) return;
                String lostName = serviceInfo.getServiceName();
                boolean removed = false;
                synchronized (discoveredDevices) {
                    String foundKey = null;
                    for (Map.Entry<String, CastDevice> e : discoveredDevices.entrySet()) {
                        if (lostName.equalsIgnoreCase(e.getValue().name)
                                || e.getValue().id.contains(lostName)) {
                            foundKey = e.getKey();
                            break;
                        }
                    }
                    if (foundKey != null) {
                        discoveredDevices.remove(foundKey);
                        removed = true;
                    }
                }
                if (removed) notifyDevicesChanged();
            }
        };
    }

    private void resolveNextService() {
        final NsdServiceInfo next;
        synchronized (resolveQueue) {
            if (!discovering || resolving || resolveQueue.isEmpty()) return;
            resolving = true;
            next = resolveQueue.poll();
        }
        if (next == null) return;
        mainHandler.removeCallbacks(resolveWatchdog);
        mainHandler.postDelayed(resolveWatchdog, 2_500L);
        try {
            nsdManager.resolveService(next, new NsdManager.ResolveListener() {
                @Override
                public void onResolveFailed(NsdServiceInfo serviceInfo, int errorCode) {
                    mainHandler.removeCallbacks(resolveWatchdog);
                    synchronized (resolveQueue) { resolving = false; }
                    resolveNextService();
                }

                @Override
                public void onServiceResolved(NsdServiceInfo info) {
                    mainHandler.removeCallbacks(resolveWatchdog);
                    handleResolvedService(info);
                    synchronized (resolveQueue) { resolving = false; }
                    resolveNextService();
                }
            });
        } catch (Exception e) {
            mainHandler.removeCallbacks(resolveWatchdog);
            synchronized (resolveQueue) { resolving = false; }
            resolveNextService();
        }
    }

    private void handleResolvedService(NsdServiceInfo info) {
        if (info == null) return;
        InetAddress addr = info.getHost();
        if (addr == null) return;
        String host = addr.getHostAddress();
        int port = info.getPort();
        if (TextUtils.isEmpty(host) || port <= 0) return;
        String typeStr = info.getServiceType() != null ? info.getServiceType().toLowerCase(Locale.US) : "";
        boolean isCast = typeStr.contains("googlecast");
        CastDevice.Type type = isCast ? CastDevice.Type.CHROMECAST : CastDevice.Type.AIRPLAY;
        Map<String, byte[]> attrs = info.getAttributes();
        String name = info.getServiceName() != null ? info.getServiceName() : host;
        String model = isCast ? "Chromecast" : "AirPlay";
        boolean audioOnly = false;
        if (isCast && attrs != null) {
            String fn = readAttr(attrs, "fn");
            if (!TextUtils.isEmpty(fn)) name = fn;
            String md = readAttr(attrs, "md");
            if (!TextUtils.isEmpty(md)) model = md;
            String ca = readAttr(attrs, "ca");
            if (!TextUtils.isEmpty(ca)) {
                try {
                    int caps = Integer.parseInt(ca.trim());
                    audioOnly = (caps & 1) == 0;
                } catch (Exception ignored) {}
            }
        } else if (!isCast && attrs != null) {
            String md = readAttr(attrs, "model");
            if (!TextUtils.isEmpty(md)) model = md;
        }
        String key = type.name() + ":" + host + ":" + port;
        CastDevice dev = new CastDevice(type, type.name() + ":" + info.getServiceName(), name, model, host, port, audioOnly);
        synchronized (discoveredDevices) {
            // Prefer IPv4 if same name/port already exists
            if (!(addr instanceof Inet4Address)) {
                for (CastDevice existing : discoveredDevices.values()) {
                    if (existing.type == type && existing.name.equalsIgnoreCase(name) && existing.port == port) {
                        return;
                    }
                }
            }
            discoveredDevices.put(key, dev);
        }
        notifyDevicesChanged();
    }

    private String readAttr(Map<String, byte[]> attrs, String key) {
        byte[] val = attrs.get(key);
        if (val == null || val.length == 0) return "";
        return new String(val, StandardCharsets.UTF_8).trim();
    }

    private List<CastDevice> getSortedDevices() {
        List<CastDevice> list;
        synchronized (discoveredDevices) {
            list = new ArrayList<>(discoveredDevices.values());
        }
        Collections.sort(list, Comparator
                .comparingInt((CastDevice d) -> d.type == CastDevice.Type.CHROMECAST ? 0 : 1)
                .thenComparingInt(d -> d.audioOnly ? 1 : 0)
                .thenComparing(d -> d.name.toLowerCase(Locale.ROOT)));
        return list;
    }

    private void notifyDevicesChanged() {
        final List<CastDevice> snapshot = getSortedDevices();
        mainHandler.post(() -> {
            if (listener != null) listener.onDevicesChanged(snapshot);
            refreshPickerList(snapshot);
        });
    }

    /* ===================== Casting Session ===================== */

    public void castMedia(CastDevice device, String streamUrl, String title, String subtitle,
                          String artworkUrl, String mediaType, boolean isLive, long positionMs) {
        if (device == null || TextUtils.isEmpty(streamUrl)) {
            if (listener != null) listener.onCastError("No hay una transmisión lista para enviar.");
            return;
        }
        disconnectInternal(false);
        activeDevice = device;
        lastPositionMs = Math.max(0L, positionMs);
        lastDurationMs = 0L;
        sessionActive = true;
        if (listener != null) listener.onCastConnecting(device);

        if (device.type == CastDevice.Type.CHROMECAST) {
            startChromecastSession(device, streamUrl, title, subtitle, artworkUrl, mediaType, isLive, positionMs);
        } else {
            startAirPlaySession(device, streamUrl, isLive, positionMs);
        }
    }

    private void startChromecastSession(CastDevice device, String streamUrl, String title, String subtitle,
                                        String artworkUrl, String mediaType, boolean isLive, long positionMs) {
        try {
            JSONObject metadata = new JSONObject();
            boolean isAudio = "audio".equalsIgnoreCase(mediaType);
            metadata.put("metadataType", isAudio ? 3 : 1);
            metadata.put("title", TextUtils.isEmpty(title) ? "Open RTV Colombia" : title);
            if (!TextUtils.isEmpty(subtitle)) metadata.put("subtitle", subtitle);
            if (!TextUtils.isEmpty(artworkUrl)) {
                JSONArray imgs = new JSONArray();
                imgs.put(new JSONObject().put("url", artworkUrl));
                metadata.put("images", imgs);
            }
            String contentType;
            if (streamUrl.toLowerCase(Locale.US).contains(".m3u8")) {
                contentType = "application/x-mpegURL";
            } else if (isAudio) {
                contentType = "audio/mpeg";
            } else {
                contentType = "video/mp4";
            }
            JSONObject media = new JSONObject();
            media.put("contentId", streamUrl);
            media.put("streamType", isLive ? "LIVE" : "BUFFERED");
            media.put("contentType", contentType);
            media.put("metadata", metadata);

            pendingLoadMedia = media;
            pendingLoadTimeSec = isLive ? 0.0 : Math.max(0.0, positionMs / 1000.0);
            pendingLoadSent = false;
        } catch (Exception e) {
            failCast("Error preparando el video para Chromecast.");
            return;
        }

        ioExecutor.execute(() -> {
            try {
                TrustManager[] trustAll = new TrustManager[]{
                        new X509TrustManager() {
                            @Override public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
                            @Override public void checkClientTrusted(X509Certificate[] c, String a) {}
                            @Override public void checkServerTrusted(X509Certificate[] c, String a) {}
                        }
                };
                SSLContext sc = SSLContext.getInstance("TLS");
                sc.init(null, trustAll, new SecureRandom());
                SSLSocketFactory sf = sc.getSocketFactory();
                SSLSocket sock = (SSLSocket) sf.createSocket();
                sock.connect(new InetSocketAddress(device.host, device.port), 5_500);
                sock.setSoTimeout(15_000);
                sock.startHandshake();

                if (!sessionActive) {
                    sock.close();
                    return;
                }
                castSocket = sock;
                castOut = sock.getOutputStream();
                final InputStream in = new BufferedInputStream(sock.getInputStream());

                // 1. Connect to receiver-0
                writeCastMessage(RECEIVER_ID, NS_CONNECTION, "{\"type\":\"CONNECT\",\"origin\":{}}");
                // 2. Launch Default Media Receiver
                int reqId = requestIdCounter.incrementAndGet();
                writeCastMessage(RECEIVER_ID, NS_RECEIVER,
                        "{\"type\":\"LAUNCH\",\"appId\":\"" + DEFAULT_RECEIVER_APP_ID + "\",\"requestId\":" + reqId + "}");

                mainHandler.removeCallbacks(heartbeatTask);
                mainHandler.postDelayed(heartbeatTask, 5_000L);

                if (readerExecutor != null) readerExecutor.shutdownNow();
                readerExecutor = Executors.newSingleThreadExecutor(r -> {
                    Thread t = new Thread(r, "rtvc-cast-rx");
                    t.setDaemon(true);
                    return t;
                });
                readerExecutor.execute(() -> runCastReaderLoop(in, device));
            } catch (Exception e) {
                Log.w(TAG, "Chromecast connect failed", e);
                failCast("No se pudo conectar con " + device.name + ". Verifica que esté en el mismo Wi-Fi.");
            }
        });
    }

    private void runCastReaderLoop(InputStream in, CastDevice device) {
        try {
            while (sessionActive) {
                CastFrame frame = readCastMessage(in);
                if (frame == null) break;
                if (NS_HEARTBEAT.equals(frame.namespace)) {
                    if (frame.payloadUtf8.contains("\"PING\"")) {
                        sendCastJsonAsync(RECEIVER_ID, NS_HEARTBEAT, "{\"type\":\"PONG\"}");
                    }
                    continue;
                }
                if (NS_RECEIVER.equals(frame.namespace) && frame.payloadUtf8.contains("RECEIVER_STATUS")) {
                    JSONObject json = new JSONObject(frame.payloadUtf8);
                    JSONObject status = json.optJSONObject("status");
                    JSONArray apps = status != null ? status.optJSONArray("applications") : null;
                    if (apps != null) {
                        for (int i = 0; i < apps.length(); i++) {
                            JSONObject app = apps.optJSONObject(i);
                            if (app != null && DEFAULT_RECEIVER_APP_ID.equals(app.optString("appId"))) {
                                String tid = app.optString("transportId", "");
                                castSessionId = app.optString("sessionId", "");
                                if (!TextUtils.isEmpty(tid) && !pendingLoadSent) {
                                    transportId = tid;
                                    pendingLoadSent = true;
                                    sendCastJsonAsync(transportId, NS_CONNECTION, "{\"type\":\"CONNECT\",\"origin\":{}}");
                                    JSONObject load = new JSONObject();
                                    load.put("type", "LOAD");
                                    load.put("requestId", requestIdCounter.incrementAndGet());
                                    load.put("media", pendingLoadMedia);
                                    load.put("autoplay", true);
                                    load.put("currentTime", pendingLoadTimeSec);
                                    sendCastJsonAsync(transportId, NS_MEDIA, load.toString());
                                    connected = true;
                                    playing = true;
                                    mainHandler.post(() -> {
                                        if (listener != null && sessionActive) {
                                            listener.onCastConnected(device);
                                        }
                                    });
                                }
                            }
                        }
                    }
                    continue;
                }
                if (NS_MEDIA.equals(frame.namespace) && frame.payloadUtf8.contains("MEDIA_STATUS")) {
                    JSONObject json = new JSONObject(frame.payloadUtf8);
                    JSONArray statuses = json.optJSONArray("status");
                    if (statuses != null && statuses.length() > 0) {
                        JSONObject st = statuses.optJSONObject(0);
                        if (st != null) {
                            mediaSessionId = st.optInt("mediaSessionId", mediaSessionId);
                            String ps = st.optString("playerState", "");
                            playing = "PLAYING".equals(ps) || "BUFFERING".equals(ps);
                            lastPositionMs = Math.max(0L, Math.round(st.optDouble("currentTime", lastPositionMs / 1000.0) * 1000.0));
                            JSONObject m = st.optJSONObject("media");
                            if (m != null && m.has("duration")) {
                                lastDurationMs = Math.max(0L, Math.round(m.optDouble("duration", 0.0) * 1000.0));
                            }
                            final boolean fPlaying = playing;
                            final long fPos = lastPositionMs;
                            final long fDur = lastDurationMs;
                            mainHandler.post(() -> {
                                if (listener != null && sessionActive) {
                                    listener.onCastPlaybackChanged(fPlaying, fPos, fDur);
                                }
                            });
                        }
                    }
                }
            }
        } catch (Exception e) {
            if (sessionActive) Log.w(TAG, "Cast reader ended", e);
        } finally {
            if (sessionActive) {
                mainHandler.post(() -> disconnectInternal(true));
            }
        }
    }

    private void startAirPlaySession(CastDevice device, String streamUrl, boolean isLive, long positionMs) {
        ioExecutor.execute(() -> {
            try {
                String body = "Content-Location: " + streamUrl + "\nStart-Position: " + (isLive ? "0.0" : "0.0") + "\n";
                int statusCode = sendAirPlayRequest(device, "POST", "/play", "text/parameters", body);
                if (statusCode >= 200 && statusCode < 300) {
                    connected = true;
                    playing = true;
                    mainHandler.post(() -> {
                        if (listener != null && sessionActive) listener.onCastConnected(device);
                    });
                } else if (statusCode == 403 || statusCode == 453 || statusCode == 470 || statusCode == 401) {
                    failCast("Este receptor AirPlay requiere emparejamiento de Apple (AirPlay 2). Usa un Chromecast o la opción 'Pantalla inalámbrica (Sistema)'.");
                } else {
                    failCast(device.name + " rechazó la transmisión AirPlay (HTTP " + statusCode + ").");
                }
            } catch (Exception e) {
                Log.w(TAG, "AirPlay failed", e);
                failCast("No se pudo transmitir por AirPlay a " + device.name + ".");
            }
        });
    }

    private int sendAirPlayRequest(CastDevice device, String method, String path, String contentType, String body) throws IOException {
        try (Socket sock = new Socket()) {
            sock.connect(new InetSocketAddress(device.host, device.port), 4_000);
            sock.setSoTimeout(4_000);
            byte[] bodyBytes = body != null ? body.getBytes(StandardCharsets.UTF_8) : new byte[0];
            StringBuilder req = new StringBuilder();
            req.append(method).append(" ").append(path).append(" HTTP/1.1\r\n");
            req.append("User-Agent: MediaControl/1.0\r\n");
            if (contentType != null) req.append("Content-Type: ").append(contentType).append("\r\n");
            req.append("Content-Length: ").append(bodyBytes.length).append("\r\n");
            req.append("Connection: close\r\n\r\n");
            OutputStream out = sock.getOutputStream();
            out.write(req.toString().getBytes(StandardCharsets.UTF_8));
            if (bodyBytes.length > 0) out.write(bodyBytes);
            out.flush();
            BufferedReader br = new BufferedReader(new InputStreamReader(sock.getInputStream(), StandardCharsets.UTF_8));
            String line = br.readLine();
            if (line == null) return -1;
            String[] parts = line.split(" ");
            if (parts.length >= 2) {
                return Integer.parseInt(parts[1]);
            }
            return -1;
        }
    }

    public void play() {
        if (!isConnected()) return;
        playing = true;
        if (activeDevice.type == CastDevice.Type.CHROMECAST && transportId != null && mediaSessionId >= 0) {
            sendCastJsonAsync(transportId, NS_MEDIA,
                    "{\"type\":\"PLAY\",\"mediaSessionId\":" + mediaSessionId + ",\"requestId\":" + requestIdCounter.incrementAndGet() + "}");
        } else if (activeDevice.type == CastDevice.Type.AIRPLAY) {
            final CastDevice dev = activeDevice;
            ioExecutor.execute(() -> {
                try { sendAirPlayRequest(dev, "POST", "/rate?value=1.000000", null, null); } catch (Exception ignored) {}
            });
        }
        if (listener != null) listener.onCastPlaybackChanged(true, lastPositionMs, lastDurationMs);
    }

    public void pause() {
        if (!isConnected()) return;
        playing = false;
        if (activeDevice.type == CastDevice.Type.CHROMECAST && transportId != null && mediaSessionId >= 0) {
            sendCastJsonAsync(transportId, NS_MEDIA,
                    "{\"type\":\"PAUSE\",\"mediaSessionId\":" + mediaSessionId + ",\"requestId\":" + requestIdCounter.incrementAndGet() + "}");
        } else if (activeDevice.type == CastDevice.Type.AIRPLAY) {
            final CastDevice dev = activeDevice;
            ioExecutor.execute(() -> {
                try { sendAirPlayRequest(dev, "POST", "/rate?value=0.000000", null, null); } catch (Exception ignored) {}
            });
        }
        if (listener != null) listener.onCastPlaybackChanged(false, lastPositionMs, lastDurationMs);
    }

    public void togglePlayPause() {
        if (playing) pause(); else play();
    }

    public void seekTo(long posMs) {
        if (!isConnected()) return;
        long target = Math.max(0L, posMs);
        lastPositionMs = target;
        double sec = target / 1000.0;
        if (activeDevice.type == CastDevice.Type.CHROMECAST && transportId != null && mediaSessionId >= 0) {
            sendCastJsonAsync(transportId, NS_MEDIA,
                    "{\"type\":\"SEEK\",\"mediaSessionId\":" + mediaSessionId
                            + ",\"currentTime\":" + String.format(Locale.US, "%.2f", sec)
                            + ",\"requestId\":" + requestIdCounter.incrementAndGet() + "}");
        } else if (activeDevice.type == CastDevice.Type.AIRPLAY) {
            final CastDevice dev = activeDevice;
            ioExecutor.execute(() -> {
                try { sendAirPlayRequest(dev, "POST", "/scrub?position=" + String.format(Locale.US, "%.2f", sec), null, null); } catch (Exception ignored) {}
            });
        }
    }

    public void disconnect() {
        disconnectInternal(true);
    }

    private void disconnectInternal(boolean notify) {
        mainHandler.removeCallbacks(heartbeatTask);
        final CastDevice prev = activeDevice;
        final SSLSocket prevSock = castSocket;
        final String prevSession = castSessionId;
        sessionActive = false;
        connected = false;
        playing = false;
        activeDevice = null;
        transportId = null;
        castSessionId = null;
        mediaSessionId = -1;
        castSocket = null;
        castOut = null;

        if (prev != null && prev.type == CastDevice.Type.CHROMECAST && prevSock != null) {
            ioExecutor.execute(() -> {
                try {
                    if (!TextUtils.isEmpty(prevSession)) {
                        byte[] pkt = encodeCastMessage(SENDER_ID, RECEIVER_ID, NS_RECEIVER,
                                "{\"type\":\"STOP\",\"sessionId\":\"" + prevSession + "\",\"requestId\":" + requestIdCounter.incrementAndGet() + "}");
                        OutputStream os = prevSock.getOutputStream();
                        os.write(pkt);
                        os.flush();
                    }
                } catch (Exception ignored) {}
                try { prevSock.close(); } catch (Exception ignored) {}
            });
        } else if (prev != null && prev.type == CastDevice.Type.AIRPLAY) {
            ioExecutor.execute(() -> {
                try { sendAirPlayRequest(prev, "POST", "/stop", null, null); } catch (Exception ignored) {}
            });
        }

        if (readerExecutor != null) {
            readerExecutor.shutdownNow();
            readerExecutor = null;
        }
        if (notify && listener != null) {
            mainHandler.post(listener::onCastDisconnected);
        }
    }

    private void failCast(String message) {
        disconnectInternal(false);
        mainHandler.post(() -> {
            if (listener != null) listener.onCastError(message);
        });
    }

    public void release() {
        if (pickerDialog != null && pickerDialog.isShowing()) {
            try { pickerDialog.dismiss(); } catch (Exception ignored) {}
        }
        stopDiscovery();
        disconnectInternal(false);
        ioExecutor.shutdownNow();
    }

    /* ===================== CastV2 Wire Codec (Protobuf) ===================== */

    private static final class CastFrame {
        final String namespace;
        final String payloadUtf8;

        CastFrame(String namespace, String payloadUtf8) {
            this.namespace = namespace;
            this.payloadUtf8 = payloadUtf8;
        }
    }

    private void sendCastJsonAsync(String destId, String namespace, String json) {
        ioExecutor.execute(() -> {
            try {
                writeCastMessage(destId, namespace, json);
            } catch (Exception e) {
                Log.w(TAG, "Cast send failed", e);
            }
        });
    }

    private synchronized void writeCastMessage(String destId, String namespace, String json) throws IOException {
        if (castOut == null) throw new IOException("No Cast stream");
        byte[] pkt = encodeCastMessage(SENDER_ID, destId, namespace, json);
        castOut.write(pkt);
        castOut.flush();
    }

    private static byte[] encodeCastMessage(String sourceId, String destId, String namespace, String payloadUtf8) {
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        writeVarintField(body, 1, 0); // protocol_version = CASTV2_1_0 (0)
        writeStringField(body, 2, sourceId);
        writeStringField(body, 3, destId);
        writeStringField(body, 4, namespace);
        writeVarintField(body, 5, 0); // payload_type = STRING (0)
        writeStringField(body, 6, payloadUtf8);
        byte[] data = body.toByteArray();
        byte[] framed = new byte[4 + data.length];
        framed[0] = (byte) ((data.length >>> 24) & 0xFF);
        framed[1] = (byte) ((data.length >>> 16) & 0xFF);
        framed[2] = (byte) ((data.length >>> 8) & 0xFF);
        framed[3] = (byte) (data.length & 0xFF);
        System.arraycopy(data, 0, framed, 4, data.length);
        return framed;
    }

    private static CastFrame readCastMessage(InputStream in) throws IOException {
        byte[] lenBuf = readFully(in, 4);
        if (lenBuf == null) return null;
        int len = ((lenBuf[0] & 0xFF) << 24)
                | ((lenBuf[1] & 0xFF) << 16)
                | ((lenBuf[2] & 0xFF) << 8)
                | (lenBuf[3] & 0xFF);
        if (len <= 0 || len > 512 * 1024) return null;
        byte[] msg = readFully(in, len);
        if (msg == null) return null;

        int pos = 0;
        String namespace = "";
        String payload = "";
        while (pos < msg.length) {
            int[] tagRes = readVarint(msg, pos);
            int tag = tagRes[0];
            pos = tagRes[1];
            int field = tag >>> 3;
            int wire = tag & 0x07;
            if (wire == 0) {
                int[] valRes = readVarint(msg, pos);
                pos = valRes[1];
            } else if (wire == 2) {
                int[] slenRes = readVarint(msg, pos);
                int slen = slenRes[0];
                pos = slenRes[1];
                if (pos + slen > msg.length) break;
                if (field == 4) namespace = new String(msg, pos, slen, StandardCharsets.UTF_8);
                else if (field == 6) payload = new String(msg, pos, slen, StandardCharsets.UTF_8);
                pos += slen;
            } else if (wire == 5) {
                pos += 4;
            } else if (wire == 1) {
                pos += 8;
            } else {
                break;
            }
        }
        return new CastFrame(namespace, payload);
    }

    private static byte[] readFully(InputStream in, int len) throws IOException {
        byte[] buf = new byte[len];
        int off = 0;
        while (off < len) {
            int n = in.read(buf, off, len - off);
            if (n < 0) return null;
            off += n;
        }
        return buf;
    }

    private static void writeVarintField(ByteArrayOutputStream out, int field, int value) {
        writeVarint(out, (field << 3));
        writeVarint(out, value);
    }

    private static void writeStringField(ByteArrayOutputStream out, int field, String str) {
        byte[] bytes = str.getBytes(StandardCharsets.UTF_8);
        writeVarint(out, (field << 3) | 2);
        writeVarint(out, bytes.length);
        out.write(bytes, 0, bytes.length);
    }

    private static void writeVarint(ByteArrayOutputStream out, int v) {
        int val = v;
        while ((val & ~0x7F) != 0) {
            out.write((val & 0x7F) | 0x80);
            val >>>= 7;
        }
        out.write(val);
    }

    private static int[] readVarint(byte[] buf, int pos) {
        int result = 0;
        int shift = 0;
        int p = pos;
        while (p < buf.length) {
            int b = buf[p++] & 0xFF;
            result |= (b & 0x7F) << shift;
            if ((b & 0x80) == 0) break;
            shift += 7;
        }
        return new int[]{result, p};
    }

    /* ===================== Device Picker Dialog ===================== */

    public void showPickerDialog(Activity activity, String streamUrl, String title, String subtitle,
                                 String artworkUrl, String mediaType, boolean isLive, long positionMs) {
        if (activity == null || activity.isFinishing()) return;
        if (pickerDialog != null && pickerDialog.isShowing()) {
            pickerDialog.dismiss();
        }
        Dialog dialog = new Dialog(activity);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        pickerDialog = dialog;

        LinearLayout root = new LinearLayout(activity);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(activity, 18), dp(activity, 18), dp(activity, 18), dp(activity, 16));
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(activity, 16));
        bg.setColor(COLOR_BG);
        bg.setStroke(dp(activity, 1), COLOR_BORDER);
        root.setBackground(bg);

        // Header
        LinearLayout header = new LinearLayout(activity);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);

        ImageView castIcon = new ImageView(activity);
        castIcon.setImageResource(R.drawable.ic_player_cast_tv);
        castIcon.setColorFilter(COLOR_CYAN);
        LinearLayout.LayoutParams ciLp = new LinearLayout.LayoutParams(dp(activity, 22), dp(activity, 22));
        ciLp.rightMargin = dp(activity, 10);
        header.addView(castIcon, ciLp);

        LinearLayout titleCol = new LinearLayout(activity);
        titleCol.setOrientation(LinearLayout.VERTICAL);
        TextView hTitle = new TextView(activity);
        hTitle.setText("Transmitir");
        hTitle.setTextColor(Color.WHITE);
        hTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
        hTitle.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        titleCol.addView(hTitle);

        TextView hSub = new TextView(activity);
        hSub.setText("Chromecast · AirPlay");
        hSub.setTextColor(COLOR_MUTED);
        hSub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        titleCol.addView(hSub);
        header.addView(titleCol, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        pickerSpinner = new ProgressBar(activity);
        pickerSpinner.setIndeterminateTintList(ColorStateList.valueOf(COLOR_CYAN));
        LinearLayout.LayoutParams spLp = new LinearLayout.LayoutParams(dp(activity, 20), dp(activity, 20));
        spLp.rightMargin = dp(activity, 10);
        header.addView(pickerSpinner, spLp);

        TextView closeBtn = new TextView(activity);
        closeBtn.setText("Cerrar");
        closeBtn.setTextColor(COLOR_MUTED);
        closeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        closeBtn.setPadding(dp(activity, 10), dp(activity, 6), dp(activity, 4), dp(activity, 6));
        closeBtn.setOnClickListener(v -> dialog.dismiss());
        header.addView(closeBtn);
        root.addView(header);

        // Active session banner
        if (isConnected()) {
            LinearLayout activeCard = new LinearLayout(activity);
            activeCard.setOrientation(LinearLayout.HORIZONTAL);
            activeCard.setGravity(Gravity.CENTER_VERTICAL);
            activeCard.setPadding(dp(activity, 12), dp(activity, 10), dp(activity, 12), dp(activity, 10));
            GradientDrawable acBg = new GradientDrawable();
            acBg.setCornerRadius(dp(activity, 10));
            acBg.setColor(Color.parseColor("#142838"));
            acBg.setStroke(dp(activity, 1), Color.parseColor("#3800EAFF"));
            activeCard.setBackground(acBg);

            View dot = new View(activity);
            GradientDrawable dotBg = new GradientDrawable();
            dotBg.setShape(GradientDrawable.OVAL);
            dotBg.setColor(COLOR_GREEN);
            dot.setBackground(dotBg);
            LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(activity, 8), dp(activity, 8));
            dotLp.rightMargin = dp(activity, 10);
            activeCard.addView(dot, dotLp);

            TextView activeName = new TextView(activity);
            activeName.setText("Conectado a " + activeDevice.name);
            activeName.setTextColor(Color.WHITE);
            activeName.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            activeName.setSingleLine(true);
            activeName.setEllipsize(TextUtils.TruncateAt.END);
            activeCard.addView(activeName, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

            TextView discBtn = new TextView(activity);
            discBtn.setText("Desconectar");
            discBtn.setTextColor(Color.parseColor("#FCA5A5"));
            discBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
            discBtn.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
            discBtn.setPadding(dp(activity, 10), dp(activity, 4), dp(activity, 4), dp(activity, 4));
            discBtn.setOnClickListener(v -> {
                disconnect();
                dialog.dismiss();
            });
            activeCard.addView(discBtn);

            LinearLayout.LayoutParams acLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            acLp.topMargin = dp(activity, 12);
            root.addView(activeCard, acLp);
        }

        // Scrollable devices container
        ScrollView scroll = new ScrollView(activity);
        scroll.setVerticalScrollBarEnabled(false);
        pickerDevicesContainer = new LinearLayout(activity);
        pickerDevicesContainer.setOrientation(LinearLayout.VERTICAL);
        pickerDevicesContainer.setTag(new Object[]{streamUrl, title, subtitle, artworkUrl, mediaType, isLive, positionMs});
        scroll.addView(pickerDevicesContainer);
        LinearLayout.LayoutParams scLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        scLp.topMargin = dp(activity, 14);
        root.addView(scroll, scLp);

        pickerEmptyView = new TextView(activity);
        pickerEmptyView.setText("Buscando dispositivos Chromecast y AirPlay en tu Wi-Fi…");
        pickerEmptyView.setTextColor(COLOR_MUTED);
        pickerEmptyView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        pickerEmptyView.setGravity(Gravity.CENTER);
        pickerEmptyView.setPadding(dp(activity, 12), dp(activity, 18), dp(activity, 12), dp(activity, 18));
        root.addView(pickerEmptyView);

        // System Cast settings fallback
        TextView sysCastBtn = new TextView(activity);
        sysCastBtn.setText("Pantalla inalámbrica (Sistema)");
        sysCastBtn.setTextColor(Color.WHITE);
        sysCastBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        sysCastBtn.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        sysCastBtn.setGravity(Gravity.CENTER);
        sysCastBtn.setPadding(dp(activity, 14), dp(activity, 11), dp(activity, 14), dp(activity, 11));
        GradientDrawable scBg = new GradientDrawable();
        scBg.setCornerRadius(dp(activity, 10));
        scBg.setColor(COLOR_CARD);
        scBg.setStroke(dp(activity, 1), COLOR_BORDER);
        sysCastBtn.setBackground(scBg);
        sysCastBtn.setOnClickListener(v -> {
            dialog.dismiss();
            try {
                activity.startActivity(new Intent(Settings.ACTION_CAST_SETTINGS));
            } catch (Exception e) {
                Toast.makeText(activity, "Ajustes de pantalla inalámbrica no disponibles.", Toast.LENGTH_SHORT).show();
            }
        });
        LinearLayout.LayoutParams sysLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        sysLp.topMargin = dp(activity, 12);
        root.addView(sysCastBtn, sysLp);

        dialog.setContentView(root);
        dialog.setOnDismissListener(d -> {
            stopDiscovery();
            pickerDialog = null;
            pickerDevicesContainer = null;
            pickerEmptyView = null;
            pickerSpinner = null;
        });

        Window w = dialog.getWindow();
        if (w != null) {
            w.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
            int screenW = activity.getResources().getDisplayMetrics().widthPixels;
            w.setLayout(Math.min(dp(activity, 400), Math.round(screenW * 0.92f)),
                    android.view.ViewGroup.LayoutParams.WRAP_CONTENT);
        }

        startDiscovery();
        refreshPickerList(getSortedDevices());
        dialog.show();
    }

    private void refreshPickerList(List<CastDevice> devices) {
        if (pickerDialog == null || !pickerDialog.isShowing() || pickerDevicesContainer == null) return;
        Context ctx = pickerDevicesContainer.getContext();
        Object[] payload = (Object[]) pickerDevicesContainer.getTag();
        pickerDevicesContainer.removeAllViews();
        if (devices.isEmpty()) {
            if (pickerEmptyView != null) pickerEmptyView.setVisibility(View.VISIBLE);
            return;
        }
        if (pickerEmptyView != null) pickerEmptyView.setVisibility(View.GONE);
        for (int i = 0; i < devices.size(); i++) {
            final CastDevice dev = devices.get(i);
            LinearLayout row = new LinearLayout(ctx);
            row.setOrientation(LinearLayout.HORIZONTAL);
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(dp(ctx, 12), dp(ctx, 11), dp(ctx, 12), dp(ctx, 11));
            GradientDrawable rBg = new GradientDrawable();
            rBg.setCornerRadius(dp(ctx, 10));
            rBg.setColor(COLOR_CARD);
            rBg.setStroke(dp(ctx, 1), COLOR_BORDER);
            row.setBackground(rBg);

            ImageView icon = new ImageView(ctx);
            icon.setImageResource(R.drawable.ic_player_cast_tv);
            icon.setColorFilter(dev.type == CastDevice.Type.CHROMECAST ? COLOR_CYAN : Color.parseColor("#CBD5E1"));
            LinearLayout.LayoutParams iLp = new LinearLayout.LayoutParams(dp(ctx, 20), dp(ctx, 20));
            iLp.rightMargin = dp(ctx, 12);
            row.addView(icon, iLp);

            LinearLayout col = new LinearLayout(ctx);
            col.setOrientation(LinearLayout.VERTICAL);
            TextView name = new TextView(ctx);
            name.setText(dev.name);
            name.setTextColor(Color.WHITE);
            name.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            name.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
            name.setSingleLine(true);
            name.setEllipsize(TextUtils.TruncateAt.END);
            col.addView(name);

            TextView meta = new TextView(ctx);
            String typeLabel = dev.type == CastDevice.Type.CHROMECAST ? "Chromecast" : "AirPlay";
            meta.setText(dev.model + (dev.audioOnly ? " · Solo audio" : " · " + typeLabel));
            meta.setTextColor(COLOR_MUTED);
            meta.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
            col.addView(meta);
            row.addView(col, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

            TextView badge = new TextView(ctx);
            badge.setText(typeLabel);
            badge.setTextColor(dev.type == CastDevice.Type.CHROMECAST ? COLOR_CYAN : Color.parseColor("#E2E8F0"));
            badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
            badge.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
            badge.setPadding(dp(ctx, 8), dp(ctx, 3), dp(ctx, 8), dp(ctx, 3));
            GradientDrawable bBg = new GradientDrawable();
            bBg.setCornerRadius(dp(ctx, 8));
            bBg.setColor(dev.type == CastDevice.Type.CHROMECAST ? Color.parseColor("#132C3D") : Color.parseColor("#242E3D"));
            badge.setBackground(bBg);
            row.addView(badge);

            row.setOnClickListener(v -> {
                if (pickerDialog != null) pickerDialog.dismiss();
                if (payload != null) {
                    castMedia(dev, (String) payload[0], (String) payload[1], (String) payload[2],
                            (String) payload[3], (String) payload[4], (Boolean) payload[5], (Long) payload[6]);
                }
            });
            LinearLayout.LayoutParams rLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            if (i > 0) rLp.topMargin = dp(ctx, 8);
            pickerDevicesContainer.addView(row, rLp);
        }
    }

    private static int dp(Context ctx, int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, ctx.getResources().getDisplayMetrics()));
    }
}
