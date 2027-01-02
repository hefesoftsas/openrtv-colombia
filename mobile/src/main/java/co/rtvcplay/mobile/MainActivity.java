package co.rtvcplay.mobile;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.SearchManager;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Insets;
import android.media.AudioManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.TextUtils;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import androidx.annotation.NonNull;
import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.util.HashMap;
import java.util.Map;

import co.rtvcplay.core.CatalogReleaseJobService;
import co.rtvcplay.core.CmsPrefetcher;
import co.rtvcplay.core.DeviceMarker;
import co.rtvcplay.core.LaunchSplashView;
import co.rtvcplay.core.NotificationHelper;
import co.rtvcplay.core.OfflineDownloadManager;
import co.rtvcplay.core.PlayerActivity;
import co.rtvcplay.core.ProviderStore;
import co.rtvcplay.core.ProxyHandler;
import co.rtvcplay.core.VoiceSearchController;

public class MainActivity extends Activity {

    private static final int REQ_PLAYER = 1001;
    private static final int REQ_NOTIF_PERM = 2002;
    private static final String PREFS_APP = "rtvc_mobile_app_prefs";
    private static final String KEY_NOTIF_PROMPTED = "notif_prompted_v1";
    private static final String APP_ORIGIN = "https://appassets.androidplatform.net";
    private static final String APP_URL = APP_ORIGIN + "/assets/www/index.html?mobile=1";

    private WebView webView;
    private LaunchSplashView launchSplash;
    private WebViewAssetLoader assetLoader;
    private ProxyHandler proxyHandler;
    private VoiceSearchController voiceController;
    private OfflineDownloadManager.Listener downloadListener;
    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;
    private boolean pageLoaded = false;
    private String pendingVoiceQuery = null;
    private String pendingOpenTab = null;
    private String pendingOpenTitleId = null;
    private String pendingAddonDeepLinkJson = null;
    private String pendingPartyCode = null;
    private int lastInsetTop = 0;
    private int lastInsetBottom = 0;
    private int lastInsetLeft = 0;
    private int lastInsetRight = 0;
    private OnBackInvokedCallback backInvokedCallback;

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        NotificationHelper.ensureChannels(this);
        CatalogReleaseJobService.schedule(this);
        CatalogReleaseJobService.seedBaselineAsync(this);
        CmsPrefetcher.prefetchHome(this);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        configureEdgeToEdge();

        proxyHandler = new ProxyHandler("Mozilla/5.0 (Linux; Android) OpenRTVColombia");
        assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#131313"));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#131313"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);
        settings.setCacheMode(WebSettings.LOAD_DEFAULT);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            settings.setOffscreenPreRaster(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true);
        }

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage consoleMessage) {
                if (consoleMessage != null && consoleMessage.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    android.util.Log.e("RTVCMobileJS",
                            consoleMessage.message() + " (" + consoleMessage.sourceId() + ":" + consoleMessage.lineNumber() + ")");
                }
                return super.onConsoleMessage(consoleMessage);
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null
                        && "appassets.androidplatform.net".equalsIgnoreCase(uri.getHost())
                        && uri.getPath() != null
                        && uri.getPath().startsWith("/offline-thumb/")) {
                    String name = uri.getLastPathSegment();
                    File thumb = OfflineDownloadManager.getInstance(MainActivity.this).getOfflineThumbFile(name);
                    if (thumb != null) {
                        try {
                            Map<String, String> headers = new HashMap<>();
                            headers.put("Cache-Control", "max-age=86400");
                            return new WebResourceResponse("image/jpeg", null, 200, "OK", headers, new FileInputStream(thumb));
                        } catch (Exception ignored) {}
                    }
                    return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
                }
                WebResourceResponse proxied = proxyHandler.maybeHandle(uri);
                if (proxied != null) return proxied;
                return assetLoader.shouldInterceptRequest(uri);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (uri != null && APP_ORIGIN.equalsIgnoreCase(uri.getScheme() + "://" + uri.getHost())) {
                    return false;
                }
                if (uri != null && ("https".equalsIgnoreCase(uri.getScheme()) || "http".equalsIgnoreCase(uri.getScheme()))) {
                    openExternalUrl(uri.toString());
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                pageLoaded = true;
                pushSafeAreaInsetsToJs();
                pushConnectivityToJs(isNetworkAvailable());
                flushPendingVoiceQuery();
                flushPendingNotificationAction();
                flushPendingAddonDeepLink();
                if (launchSplash != null) {
                    webView.postDelayed(() -> {
                        if (launchSplash != null) launchSplash.markAppReady();
                    }, 400);
                }
            }
        });

        // Expose AndroidTV compat bridge so shared core/api.js works verbatim with Supabase rankings
        webView.addJavascriptInterface(new AndroidTVCompatBridge(), "AndroidTV");
        webView.addJavascriptInterface(new AndroidMobileBridge(), "AndroidMobile");

        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        launchSplash = new LaunchSplashView(this);
        root.addView(launchSplash, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));
        launchSplash.start();

        root.setOnApplyWindowInsetsListener((v, insets) -> {
            float density = Math.max(1f, getResources().getDisplayMetrics().density);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                lastInsetTop = Math.round(bars.top / density);
                lastInsetBottom = Math.round(bars.bottom / density);
                lastInsetLeft = Math.round(bars.left / density);
                lastInsetRight = Math.round(bars.right / density);
            } else {
                lastInsetTop = Math.round(insets.getSystemWindowInsetTop() / density);
                lastInsetBottom = Math.round(insets.getSystemWindowInsetBottom() / density);
                lastInsetLeft = Math.round(insets.getSystemWindowInsetLeft() / density);
                lastInsetRight = Math.round(insets.getSystemWindowInsetRight() / density);
            }
            pushSafeAreaInsetsToJs();
            return insets;
        });

        voiceController = new VoiceSearchController(
                this,
                root,
                "Toca fuera o pulsa Atrás para cancelar",
                new VoiceSearchController.Callback() {
                    @Override
                    public void onPausePreview() {
                        dispatchJs("window.RTVC_MOBILE && window.RTVC_MOBILE.pausePreview && window.RTVC_MOBILE.pausePreview();");
                    }

                    @Override
                    public void onResumePreview() {
                        dispatchJs("window.RTVC_MOBILE && window.RTVC_MOBILE.resumePreview && window.RTVC_MOBILE.resumePreview();");
                    }

                    @Override
                    public void onVoiceQuery(String query, boolean deferUntilResume) {
                        if (deferUntilResume) {
                            pendingVoiceQuery = query;
                        } else {
                            deliverVoiceQuery(query);
                        }
                    }

                    @Override
                    public void onVoiceStatus(String message) {
                        notifyVoiceStatus(message);
                    }

                    @Override
                    public void onVoiceFallbackKeyboard() {
                        dispatchJs("window.RTVC_MOBILE && window.RTVC_MOBILE.focusSearchInput && window.RTVC_MOBILE.focusSearchInput();");
                    }
                }
        );

        downloadListener = json -> {
            if (!TextUtils.isEmpty(json)) {
                String quoted = JSONObject.quote(json);
                dispatchJs("window.RTVC_MOBILE && window.RTVC_MOBILE.onDownloadsChanged && window.RTVC_MOBILE.onDownloadsChanged(JSON.parse(" + quoted + "));");
            }
        };

        setContentView(root);
        registerBackHandler();
        registerNetworkCallback();
        requestNotificationPermissionOnce();
        handleSearchIntent(getIntent());
        handleNotificationIntent(getIntent());
        handleAddonDeepLinkIntent(getIntent());
        webView.loadUrl(APP_URL);
    }

    private boolean isNetworkAvailable() {
        ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        if (cm == null) return false;
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Network net = cm.getActiveNetwork();
                if (net == null) return false;
                NetworkCapabilities caps = cm.getNetworkCapabilities(net);
                return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
            } else {
                android.net.NetworkInfo info = cm.getActiveNetworkInfo();
                return info != null && info.isConnected();
            }
        } catch (Exception e) {
            return false;
        }
    }

    private void pushConnectivityToJs(boolean online) {
        dispatchJs("window.RTVC_MOBILE && window.RTVC_MOBILE.onConnectivityChanged && window.RTVC_MOBILE.onConnectivityChanged(" + online + ");");
    }

    private void registerNetworkCallback() {
        connectivityManager = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
        if (connectivityManager == null) return;
        networkCallback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(@NonNull Network network) {
                pushConnectivityToJs(true);
            }

            @Override
            public void onLost(@NonNull Network network) {
                pushConnectivityToJs(isNetworkAvailable());
            }

            @Override
            public void onCapabilitiesChanged(@NonNull Network network, @NonNull NetworkCapabilities caps) {
                pushConnectivityToJs(caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET));
            }
        };
        try {
            NetworkRequest req = new NetworkRequest.Builder()
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .build();
            connectivityManager.registerNetworkCallback(req, networkCallback);
        } catch (Exception ignored) {}
    }

    private void requestNotificationPermissionOnce() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return;
        SharedPreferences prefs = getSharedPreferences(PREFS_APP, MODE_PRIVATE);
        if (prefs.getBoolean(KEY_NOTIF_PROMPTED, false)) return;
        prefs.edit().putBoolean(KEY_NOTIF_PROMPTED, true).apply();
        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF_PERM);
    }

    private void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return;
        if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) return;
        runOnUiThread(() -> {
            if (!isDestroyed()) {
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, REQ_NOTIF_PERM);
            }
        });
    }

    private void configureEdgeToEdge() {
        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.parseColor("#131313"));
        View decor = window.getDecorView();
        decor.setBackgroundColor(Color.parseColor("#131313"));
        decor.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
        );
    }

    private void registerBackHandler() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            backInvokedCallback = this::handleBackAction;
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, backInvokedCallback);
        }
    }

    private void handleBackAction() {
        if (voiceController != null && voiceController.isOverlayVisible()) {
            voiceController.cancel(true, null);
            return;
        }
        if (webView == null || !pageLoaded) {
            finish();
            return;
        }
        webView.evaluateJavascript(
                "Boolean(window.RTVC_MOBILE && window.RTVC_MOBILE.handleBack && window.RTVC_MOBILE.handleBack())",
                value -> {
                    if (!"true".equals(value)) {
                        runOnUiThread(this::finish);
                    }
                }
        );
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBackAction();
    }

    private void pushSafeAreaInsetsToJs() {
        if (!pageLoaded || webView == null) return;
        String js = String.format(java.util.Locale.US,
                "document.documentElement.style.setProperty('--safe-top','%dpx');" +
                        "document.documentElement.style.setProperty('--safe-bottom','%dpx');" +
                        "document.documentElement.style.setProperty('--safe-left','%dpx');" +
                        "document.documentElement.style.setProperty('--safe-right','%dpx');" +
                        "window.RTVC_MOBILE && window.RTVC_MOBILE.onResize && window.RTVC_MOBILE.onResize();",
                lastInsetTop, lastInsetBottom, lastInsetLeft, lastInsetRight);
        dispatchJs(js);
    }

    private boolean isTablet() {
        return getResources().getConfiguration().smallestScreenWidthDp >= 600;
    }

    private void launchNativePlayer(final String payloadJson) {
        runOnUiThread(() -> {
            if (payloadJson == null || payloadJson.trim().isEmpty()) return;
            dispatchJs("window.RTVC_MOBILE && window.RTVC_MOBILE.pausePreview && window.RTVC_MOBILE.pausePreview();");
            Intent intent = new Intent(MainActivity.this, PlayerActivity.class);
            intent.putExtra(PlayerActivity.EXTRA_PAYLOAD_JSON, payloadJson);
            intent.putExtra(PlayerActivity.EXTRA_IS_TV, false);
            startActivityForResult(intent, REQ_PLAYER);
        });
    }

    private void shareContent(final String title, final String text) {
        runOnUiThread(() -> {
            try {
                Intent share = new Intent(Intent.ACTION_SEND);
                share.setType("text/plain");
                if (!TextUtils.isEmpty(title)) share.putExtra(Intent.EXTRA_SUBJECT, title);
                share.putExtra(Intent.EXTRA_TEXT, TextUtils.isEmpty(text) ? title : text);
                startActivity(Intent.createChooser(share, "Compartir"));
            } catch (Exception ignored) {
            }
        });
    }

    private void openExternalUrl(final String rawUrl) {
        if (TextUtils.isEmpty(rawUrl)) return;
        final Uri uri;
        try {
            uri = Uri.parse(rawUrl.trim());
        } catch (Exception e) {
            return;
        }
        String scheme = uri.getScheme();
        if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) return;
        runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            } catch (Exception ignored) {}
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleSearchIntent(intent);
        handleNotificationIntent(intent);
        handleAddonDeepLinkIntent(intent);
    }

    private void handleAddonDeepLinkIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
        Uri data = intent.getData();
        if (data == null || !"openrtv".equalsIgnoreCase(data.getScheme())) return;
        if ("party".equalsIgnoreCase(data.getHost())) {
            String code = data.getQueryParameter("code");
            if (TextUtils.isEmpty(code) && data.getLastPathSegment() != null) {
                code = data.getLastPathSegment();
            }
            if (!TextUtils.isEmpty(code)) {
                pendingPartyCode = code.trim().toUpperCase();
                intent.setData(null);
                if (pageLoaded && webView != null) {
                    webView.postDelayed(this::flushPendingAddonDeepLink, 140);
                }
            }
            return;
        }
        String manifest = data.getQueryParameter("manifest");
        if (TextUtils.isEmpty(manifest)) manifest = data.getQueryParameter("url");
        String config = data.getQueryParameter("config");
        String name = data.getQueryParameter("name");
        if (TextUtils.isEmpty(manifest) && TextUtils.isEmpty(config)) return;
        try {
            pendingAddonDeepLinkJson = new JSONObject()
                    .put("manifest", manifest == null ? "" : manifest.trim())
                    .put("config", config == null ? "" : config.trim())
                    .put("name", name == null ? "" : name.trim())
                    .toString();
        } catch (Exception ignored) {
            return;
        }
        intent.setData(null);
        if (pageLoaded && webView != null) {
            webView.postDelayed(this::flushPendingAddonDeepLink, 140);
        }
    }

    private void flushPendingAddonDeepLink() {
        if (webView == null || !pageLoaded) return;
        if (!TextUtils.isEmpty(pendingAddonDeepLinkJson)) {
            String payload = JSONObject.quote(pendingAddonDeepLinkJson);
            pendingAddonDeepLinkJson = null;
            dispatchJs("window.RTVC_MOBILE && window.RTVC_MOBILE.onAddonDeepLink && window.RTVC_MOBILE.onAddonDeepLink(JSON.parse(" + payload + "));");
        }
        if (!TextUtils.isEmpty(pendingPartyCode)) {
            String code = JSONObject.quote(pendingPartyCode);
            pendingPartyCode = null;
            dispatchJs("window.RTVC_MOBILE && window.RTVC_MOBILE.onPartyDeepLink && window.RTVC_MOBILE.onPartyDeepLink(" + code + ");");
        }
    }

    private void handleNotificationIntent(Intent intent) {
        if (intent == null) return;
        String tab = intent.getStringExtra(NotificationHelper.EXTRA_OPEN_TAB);
        String titleId = intent.getStringExtra(NotificationHelper.EXTRA_OPEN_TITLE_ID);
        if (!TextUtils.isEmpty(tab)) {
            pendingOpenTab = tab;
            intent.removeExtra(NotificationHelper.EXTRA_OPEN_TAB);
        }
        if (!TextUtils.isEmpty(titleId)) {
            pendingOpenTitleId = titleId;
            intent.removeExtra(NotificationHelper.EXTRA_OPEN_TITLE_ID);
        }
        if (pageLoaded && webView != null) {
            webView.postDelayed(this::flushPendingNotificationAction, 120);
        }
    }

    private void flushPendingNotificationAction() {
        if (webView == null || !pageLoaded) return;
        if (!TextUtils.isEmpty(pendingOpenTab)) {
            String tab = JSONObject.quote(pendingOpenTab);
            pendingOpenTab = null;
            dispatchJs("window.RTVC_MOBILE && window.RTVC_MOBILE.openTab && window.RTVC_MOBILE.openTab(" + tab + ");");
        }
        if (!TextUtils.isEmpty(pendingOpenTitleId)) {
            String tid = JSONObject.quote(pendingOpenTitleId);
            pendingOpenTitleId = null;
            dispatchJs("window.RTVC_MOBILE && window.RTVC_MOBILE.openTitle && window.RTVC_MOBILE.openTitle(" + tid + ");");
        }
    }

    private void handleSearchIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (Intent.ACTION_SEARCH.equals(action) || "com.google.android.gms.actions.SEARCH_ACTION".equals(action)) {
            String q = intent.getStringExtra(SearchManager.QUERY);
            if (!TextUtils.isEmpty(q)) {
                pendingVoiceQuery = q.trim();
                if (pageLoaded && webView != null) {
                    webView.postDelayed(this::flushPendingVoiceQuery, 150);
                }
            }
        }
    }

    private void flushPendingVoiceQuery() {
        if (TextUtils.isEmpty(pendingVoiceQuery) || webView == null || !pageLoaded) return;
        String q = pendingVoiceQuery;
        pendingVoiceQuery = null;
        deliverVoiceQuery(q);
    }

    private void deliverVoiceQuery(String rawQuery) {
        if (TextUtils.isEmpty(rawQuery)) return;
        String quoted = JSONObject.quote(rawQuery.trim());
        dispatchJs("window.RTVC_MOBILE && window.RTVC_MOBILE.setSearchQuery && window.RTVC_MOBILE.setSearchQuery(" + quoted + ");");
    }

    private void notifyVoiceStatus(String msg) {
        if (TextUtils.isEmpty(msg)) return;
        String quoted = JSONObject.quote(msg);
        dispatchJs("window.RTVC_MOBILE && window.RTVC_MOBILE.onVoiceStatus && window.RTVC_MOBILE.onVoiceStatus(" + quoted + ");");
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_PLAYER && resultCode == RESULT_OK && data != null) {
            String resultJson = data.getStringExtra(PlayerActivity.EXTRA_RESULT_JSON);
            if (resultJson != null && !resultJson.isEmpty()) {
                String quoted = JSONObject.quote(resultJson);
                dispatchJs("window.RTVC_MOBILE && window.RTVC_MOBILE.onPlaybackResult && window.RTVC_MOBILE.onPlaybackResult(JSON.parse(" + quoted + "));");
            }
        } else if (voiceController != null) {
            voiceController.onActivityResult(requestCode, resultCode, data);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (voiceController != null) {
            voiceController.onRequestPermissionsResult(requestCode, grantResults);
        }
    }

    @Override
    public void onConfigurationChanged(@NonNull Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (webView != null) {
            webView.postDelayed(this::pushSafeAreaInsetsToJs, 80);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (downloadListener != null) {
            OfflineDownloadManager.getInstance(this).addListener(downloadListener);
        }
        if (webView != null) {
            webView.onResume();
            if (pendingVoiceQuery != null && pageLoaded) {
                webView.postDelayed(this::flushPendingVoiceQuery, 120);
            }
            if ((pendingAddonDeepLinkJson != null || pendingPartyCode != null) && pageLoaded) {
                webView.postDelayed(this::flushPendingAddonDeepLink, 120);
            }
            dispatchJs("window.RTVC_MOBILE && window.RTVC_MOBILE.onAppResume && window.RTVC_MOBILE.onAppResume();");
        }
    }

    @Override
    protected void onPause() {
        if (downloadListener != null) {
            OfflineDownloadManager.getInstance(this).removeListener(downloadListener);
        }
        if (voiceController != null) voiceController.onPause();
        if (webView != null) {
            dispatchJs("window.RTVC_MOBILE && window.RTVC_MOBILE.pausePreview && window.RTVC_MOBILE.pausePreview();");
            webView.onPause();
        }
        super.onPause();
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= TRIM_MEMORY_RUNNING_LOW) {
            if (proxyHandler != null) proxyHandler.evictAll();
            if (webView != null) {
                dispatchJs("window.RTVC_MOBILE && window.RTVC_MOBILE.releaseBackgroundPreview && window.RTVC_MOBILE.releaseBackgroundPreview();");
                if (level >= TRIM_MEMORY_MODERATE) {
                    webView.clearCache(false);
                }
            }
        }
    }

    @Override
    protected void onDestroy() {
        if (launchSplash != null) {
            launchSplash.cancel();
            launchSplash = null;
        }
        if (connectivityManager != null && networkCallback != null) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            } catch (Exception ignored) {}
            networkCallback = null;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && backInvokedCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(backInvokedCallback);
            backInvokedCallback = null;
        }
        if (voiceController != null) voiceController.onDestroy();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    private void dispatchJs(final String script) {
        final WebView wv = webView;
        if (wv != null && !isDestroyed()) {
            wv.post(() -> {
                if (webView == wv && !isDestroyed()) {
                    wv.evaluateJavascript(script, null);
                }
            });
        }
    }

    // Compatibility bridge so shared core/api.js works identically across TV & Mobile
    public class AndroidTVCompatBridge {
        @JavascriptInterface
        public boolean isAndroidTV() {
            return false;
        }

        @JavascriptInterface
        public String getAppVersion() {
            return BuildConfig.VERSION_NAME;
        }

        @JavascriptInterface
        public void notifyAppReady() {
            if (launchSplash != null) launchSplash.markAppReady();
        }

        @JavascriptInterface
        public String getRankingsUrl() {
            return co.rtvcplay.core.BuildConfig.RANKINGS_URL;
        }

        @JavascriptInterface
        public String getSupabasePublishableKey() {
            return co.rtvcplay.core.BuildConfig.SUPABASE_PUBLISHABLE_KEY;
        }

        @JavascriptInterface
        public String getReactionMarker(String titleId) {
            if (titleId == null || !titleId.matches("[1-9]\\d{0,8}")) return "";
            return DeviceMarker.forScope(MainActivity.this, "vote:" + titleId);
        }
    }

    public class AndroidMobileBridge {
        @JavascriptInterface
        public boolean isTablet() {
            return MainActivity.this.isTablet();
        }

        @JavascriptInterface
        public boolean isOnline() {
            return isNetworkAvailable();
        }

        @JavascriptInterface
        public String getAppVersion() {
            return BuildConfig.VERSION_NAME;
        }

        @JavascriptInterface
        public void notifyAppReady() {
            if (launchSplash != null) launchSplash.markAppReady();
        }

        @JavascriptInterface
        public void playMedia(String payloadJson) {
            launchNativePlayer(payloadJson);
        }

        @JavascriptInterface
        public void startVoiceSearch() {
            if (voiceController != null) voiceController.start();
        }

        @JavascriptInterface
        public void shareTitle(String title, String text) {
            shareContent(title, text);
        }

        @JavascriptInterface
        public void openExternalUrl(String url) {
            MainActivity.this.openExternalUrl(url);
        }

        @JavascriptInterface
        public String getRankingsUrl() {
            return co.rtvcplay.core.BuildConfig.RANKINGS_URL;
        }

        @JavascriptInterface
        public String getSupabasePublishableKey() {
            return co.rtvcplay.core.BuildConfig.SUPABASE_PUBLISHABLE_KEY;
        }

        @JavascriptInterface
        public String getReactionMarker(String titleId) {
            if (titleId == null || !titleId.matches("[1-9]\\d{0,8}")) return "";
            return DeviceMarker.forScope(MainActivity.this, "vote:" + titleId);
        }

        @JavascriptInterface
        public String consumePrefetchedHome() {
            return CmsPrefetcher.consumeHome();
        }

        @JavascriptInterface
        public boolean downloadItem(String payloadJson) {
            requestNotificationPermissionIfNeeded();
            return OfflineDownloadManager.getInstance(MainActivity.this).enqueueDownload(payloadJson);
        }

        @JavascriptInterface
        public int downloadBatch(String arrayJson) {
            requestNotificationPermissionIfNeeded();
            return OfflineDownloadManager.getInstance(MainActivity.this).enqueueBatch(arrayJson);
        }

        @JavascriptInterface
        public void pauseDownload(String downloadId) {
            OfflineDownloadManager.getInstance(MainActivity.this).pauseDownload(downloadId);
        }

        @JavascriptInterface
        public boolean resumeDownload(String downloadId) {
            return OfflineDownloadManager.getInstance(MainActivity.this).resumeDownload(downloadId);
        }

        @JavascriptInterface
        public long getDownloadLimitBytes() {
            return OfflineDownloadManager.getInstance(MainActivity.this).getDownloadLimitBytes();
        }

        @JavascriptInterface
        public void setDownloadLimitBytes(double limitBytes) {
            long bytes = limitBytes <= 0 ? 0L : Math.round(limitBytes);
            OfflineDownloadManager.getInstance(MainActivity.this).setDownloadLimitBytes(bytes);
        }

        @JavascriptInterface
        public void removeDownload(String downloadId) {
            OfflineDownloadManager.getInstance(MainActivity.this).removeDownload(downloadId);
        }

        @JavascriptInterface
        public void clearAllDownloads() {
            OfflineDownloadManager.getInstance(MainActivity.this).clearAllDownloads();
        }

        @JavascriptInterface
        public String getDownloadsJson() {
            return OfflineDownloadManager.getInstance(MainActivity.this).getDownloadsJson();
        }

        @JavascriptInterface
        public String getAddonPortalUrl() {
            return BuildConfig.ADDON_PORTAL_URL;
        }

        @JavascriptInterface
        public String getWatchPartyUrl() {
            return co.rtvcplay.core.BuildConfig.WATCH_PARTY_URL;
        }

        @JavascriptInterface
        public String getProviderStateJson() {
            return ProviderStore.getStateJson(MainActivity.this);
        }

        @JavascriptInterface
        public void saveProviderStateJson(String json) {
            ProviderStore.saveStateJson(MainActivity.this, json);
            if (!TextUtils.isEmpty(ProviderStore.getActiveCmsBaseUrl(MainActivity.this))) {
                CmsPrefetcher.prefetchHome(MainActivity.this);
            }
        }

        @JavascriptInterface
        public void exitApp() {
            runOnUiThread(MainActivity.this::finishAffinity);
        }
    }
}
