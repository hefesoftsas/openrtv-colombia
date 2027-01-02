package co.rtvcplay.core;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.view.View;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import androidx.annotation.Keep;
import androidx.webkit.WebViewAssetLoader;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Lightweight WebRTC + SSE Watch Party engine hosted inside a hidden 1x1 WebView.
 * Created lazily only when a user creates or joins a room so normal playback incurs zero overhead.
 */
@Keep
public class WatchPartyController {

    public static final int REQ_RECORD_AUDIO = 3107;
    private static final String APP_ORIGIN = "https://appassets.androidplatform.net";
    private static final String BRIDGE_URL = APP_ORIGIN + "/assets/www/party-bridge.html";

    public interface Callback {
        void onStateChanged(JSONObject snapshot);
        void onRemoteSync(boolean playing, long targetPosMs, JSONObject media, String actorName, String action);
        void onNotice(String message);
        void onError(String message);
        void onChatMessage(String author, String text, boolean isSelf);
        void onReaction(String author, String emoji);
    }

    private final Activity activity;
    private final FrameLayout hostContainer;
    private final Callback callback;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private WebView webView;
    private WebViewAssetLoader assetLoader;
    private boolean bridgeReady = false;
    private boolean active = false;
    private boolean released = false;
    private String pendingStartJson = null;
    private PermissionRequest pendingMicRequest = null;
    private boolean pendingMicToggleAfterPerm = false;
    private JSONObject lastSnapshot = null;

    public WatchPartyController(Activity activity, FrameLayout hostContainer, Callback callback) {
        this.activity = activity;
        this.hostContainer = hostContainer;
        this.callback = callback;
    }

    public boolean isActive() {
        return active && !released;
    }

    public JSONObject getLastSnapshot() {
        return lastSnapshot;
    }

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    private void ensureBridgeLoaded() {
        if (released || webView != null) return;
        assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(activity))
                .build();

        webView = new WebView(activity);
        webView.setAlpha(0f);
        webView.setFocusable(false);
        webView.setFocusableInTouchMode(false);
        webView.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                mainHandler.post(() -> handleWebPermissionRequest(request));
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage consoleMessage) {
                return super.onConsoleMessage(consoleMessage);
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && "appassets.androidplatform.net".equalsIgnoreCase(uri.getHost())) {
                    return assetLoader.shouldInterceptRequest(uri);
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && APP_ORIGIN.equalsIgnoreCase(uri.getScheme() + "://" + uri.getHost())) {
                    return false;
                }
                return true;
            }
        });

        webView.addJavascriptInterface(new BridgeHost(), "AndroidPartyHost");
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(1, 1);
        hostContainer.addView(webView, lp);
        webView.loadUrl(BRIDGE_URL);
    }

    private void handleWebPermissionRequest(PermissionRequest request) {
        if (request == null || released) return;
        Uri origin = request.getOrigin();
        if (origin == null || !origin.toString().startsWith(APP_ORIGIN)) {
            request.deny();
            return;
        }
        boolean wantsAudio = false;
        for (String res : request.getResources()) {
            if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                wantsAudio = true;
                break;
            }
        }
        if (!wantsAudio) {
            request.deny();
            return;
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M
                || activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        } else {
            if (pendingMicRequest != null) {
                try { pendingMicRequest.deny(); } catch (Exception ignored) {}
            }
            pendingMicRequest = request;
            activity.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_RECORD_AUDIO);
        }
    }

    public void onRequestPermissionsResult(int requestCode, int[] grantResults) {
        if (requestCode != REQ_RECORD_AUDIO) return;
        boolean granted = grantResults != null && grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        PermissionRequest req = pendingMicRequest;
        pendingMicRequest = null;
        boolean shouldToggle = pendingMicToggleAfterPerm;
        pendingMicToggleAfterPerm = false;

        if (req != null) {
            if (granted) {
                try { req.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE}); } catch (Exception ignored) {}
            } else {
                try { req.deny(); } catch (Exception ignored) {}
            }
        }
        if (granted) {
            if (shouldToggle && isActive() && bridgeReady) {
                eval("window.NativePartyBridge && window.NativePartyBridge.toggleMic();");
            }
        } else if (req != null || shouldToggle) {
            if (callback != null) {
                callback.onError("Permiso de micrófono denegado. Seguirás en modo solo escucha.");
            }
        }
    }

    public void start(JSONObject config) {
        if (released || config == null) return;
        try {
            if (TextUtils.isEmpty(config.optString("serverUrl"))) {
                config.put("serverUrl", BuildConfig.WATCH_PARTY_URL);
            }
        } catch (Exception ignored) {}
        final String json = config.toString();
        mainHandler.post(() -> {
            if (released) return;
            ensureBridgeLoaded();
            if (bridgeReady) {
                eval("window.NativePartyBridge && window.NativePartyBridge.start(" + JSONObject.quote(json) + ");");
            } else {
                pendingStartJson = json;
            }
        });
    }

    public void sendSync(boolean playing, long positionMs, JSONObject media, String action, boolean force) {
        if (!isActive() || !bridgeReady) return;
        try {
            JSONObject obj = new JSONObject();
            obj.put("playing", playing);
            obj.put("positionMs", Math.max(0L, positionMs));
            obj.put("playbackRate", 1.0);
            obj.put("action", TextUtils.isEmpty(action) ? "state" : action);
            obj.put("force", force);
            if (media != null) obj.put("media", media);
            final String quoted = JSONObject.quote(obj.toString());
            eval("window.NativePartyBridge && window.NativePartyBridge.sendSync(" + quoted + ");");
        } catch (Exception ignored) {}
    }

    public void updatePlaybackState(boolean playing, long positionMs, JSONObject media) {
        if (!isActive() || !bridgeReady) return;
        try {
            JSONObject obj = new JSONObject();
            obj.put("playing", playing);
            obj.put("positionMs", Math.max(0L, positionMs));
            obj.put("playbackRate", 1.0);
            if (media != null) obj.put("media", media);
            final String quoted = JSONObject.quote(obj.toString());
            eval("window.NativePartyBridge && window.NativePartyBridge.updatePlaybackState(" + quoted + ");");
        } catch (Exception ignored) {}
    }

    public void toggleMic() {
        if (!isActive() || !bridgeReady) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                && activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            pendingMicToggleAfterPerm = true;
            activity.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_RECORD_AUDIO);
            return;
        }
        eval("window.NativePartyBridge && window.NativePartyBridge.toggleMic();");
    }

    public void setDeafened(boolean deafened) {
        if (!isActive() || !bridgeReady) return;
        eval("window.NativePartyBridge && window.NativePartyBridge.setDeafened(" + deafened + ");");
    }

    public void sendChat(String text) {
        if (!isActive() || !bridgeReady || TextUtils.isEmpty(text)) return;
        eval("window.NativePartyBridge && window.NativePartyBridge.sendChat(" + JSONObject.quote(text.trim()) + ");");
    }

    public void sendReaction(String emoji) {
        if (!isActive() || !bridgeReady || TextUtils.isEmpty(emoji)) return;
        eval("window.NativePartyBridge && window.NativePartyBridge.sendReaction(" + JSONObject.quote(emoji.trim()) + ");");
    }

    public void leave() {
        active = false;
        lastSnapshot = null;
        if (bridgeReady) {
            eval("window.NativePartyBridge && window.NativePartyBridge.leave();");
        }
    }

    public void release() {
        if (released) return;
        released = true;
        active = false;
        lastSnapshot = null;
        pendingMicToggleAfterPerm = false;
        if (pendingMicRequest != null) {
            try { pendingMicRequest.deny(); } catch (Exception ignored) {}
            pendingMicRequest = null;
        }
        final WebView wv = webView;
        webView = null;
        if (wv != null) {
            try {
                wv.evaluateJavascript("window.NativePartyBridge && window.NativePartyBridge.leave();", null);
            } catch (Exception ignored) {}
            try {
                hostContainer.removeView(wv);
                wv.destroy();
            } catch (Exception ignored) {}
        }
    }

    private void eval(final String script) {
        final WebView wv = webView;
        if (wv == null || released) return;
        mainHandler.post(() -> {
            if (wv == webView && !released) {
                wv.evaluateJavascript(script, null);
            }
        });
    }

    public static String summarizePeers(JSONObject snapshot) {
        if (snapshot == null) return "";
        JSONArray peers = snapshot.optJSONArray("peers");
        if (peers == null || peers.length() == 0) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < peers.length(); i++) {
            JSONObject p = peers.optJSONObject(i);
            if (p == null) continue;
            if (sb.length() > 0) sb.append('\n');
            String name = p.optString("name", "Invitado");
            boolean isHost = p.optBoolean("isHost");
            boolean speaking = p.optBoolean("speaking");
            boolean muted = p.optBoolean("muted", true);
            String client = p.optString("client", "web");
            sb.append(speaking ? "● " : "○ ").append(name);
            if (isHost) sb.append(" (Anfitrión)");
            sb.append(" · ");
            if ("tv".equals(client)) sb.append("TV");
            else if ("mobile".equals(client)) sb.append("Móvil");
            else if ("desktop".equals(client)) sb.append("PC");
            else sb.append("Web");
            sb.append(" · ").append(speaking ? "Hablando" : (muted ? "Silenciado" : "Mic activo"));
        }
        return sb.toString();
    }

    @Keep
    private final class BridgeHost {
        @JavascriptInterface
        public void onBridgeReady() {
            mainHandler.post(() -> {
                if (released) return;
                bridgeReady = true;
                if (pendingStartJson != null) {
                    String json = pendingStartJson;
                    pendingStartJson = null;
                    eval("window.NativePartyBridge && window.NativePartyBridge.start(" + JSONObject.quote(json) + ");");
                }
            });
        }

        @JavascriptInterface
        public void onPartyState(final String snapshotJson) {
            mainHandler.post(() -> {
                if (released) return;
                try {
                    JSONObject obj = new JSONObject(snapshotJson);
                    active = obj.optBoolean("active", false);
                    lastSnapshot = active ? obj : null;
                    if (callback != null) callback.onStateChanged(obj);
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void onPartySync(final String syncJson) {
            mainHandler.post(() -> {
                if (released || callback == null) return;
                try {
                    JSONObject obj = new JSONObject(syncJson);
                    boolean playing = obj.optBoolean("playing", false);
                    long targetPosMs = Math.max(0L, obj.optLong("targetPosMs", 0L));
                    JSONObject media = obj.optJSONObject("media");
                    String actorName = obj.optString("actorName", "");
                    String action = obj.optString("action", "state");
                    callback.onRemoteSync(playing, targetPosMs, media, actorName, action);
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void onPartyNotice(final String message) {
            mainHandler.post(() -> {
                if (!released && callback != null && !TextUtils.isEmpty(message)) {
                    callback.onNotice(message);
                }
            });
        }

        @JavascriptInterface
        public void onPartyError(final String message) {
            mainHandler.post(() -> {
                if (!released && callback != null && !TextUtils.isEmpty(message)) {
                    callback.onError(message);
                }
            });
        }

        @JavascriptInterface
        public void onPartyChat(final String msgJson) {
            mainHandler.post(() -> {
                if (released || callback == null) return;
                try {
                    JSONObject obj = new JSONObject(msgJson);
                    if (obj.optBoolean("system")) return;
                    String text = obj.optString("text", "").trim();
                    if (text.isEmpty()) return;
                    String author = obj.optString("name", "Invitado");
                    String peerId = obj.optString("peerId", "");
                    String myPeerId = lastSnapshot != null ? lastSnapshot.optString("peerId", "") : "";
                    callback.onChatMessage(author, text, !myPeerId.isEmpty() && myPeerId.equals(peerId));
                } catch (Exception ignored) {}
            });
        }

        @JavascriptInterface
        public void onPartyReaction(final String reactionJson) {
            mainHandler.post(() -> {
                if (released || callback == null) return;
                try {
                    JSONObject obj = new JSONObject(reactionJson);
                    String emoji = obj.optString("emoji", "").trim();
                    if (emoji.isEmpty()) return;
                    String author = obj.optString("name", "");
                    callback.onReaction(author, emoji);
                } catch (Exception ignored) {}
            });
        }
    }
}
