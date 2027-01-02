package co.rtvcplay.tv;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.SearchManager;
import android.content.Intent;
import android.graphics.Color;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.text.TextUtils;
import co.rtvcplay.core.ProviderStore;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;

import androidx.webkit.WebViewAssetLoader;

import org.json.JSONObject;

import co.rtvcplay.core.CmsPrefetcher;
import co.rtvcplay.core.DeviceMarker;
import co.rtvcplay.core.PlayerActivity;
import co.rtvcplay.core.ProxyHandler;
import co.rtvcplay.core.TvDiscussion;
import co.rtvcplay.core.VoiceSearchController;

public class MainActivity extends Activity {

    private static final int REQ_PLAYER = 1001;
    private static final String APP_ORIGIN = "https://appassets.androidplatform.net";
    private static final String APP_URL = APP_ORIGIN + "/assets/www/index.html?tv=1";

    private WebView webView;
    private WebViewAssetLoader assetLoader;
    private ProxyHandler proxyHandler;
    private VoiceSearchController voiceController;
    private boolean pageLoaded = false;
    private String pendingVoiceQuery = null;
    private String pendingAddonDeepLinkJson = null;
    private String pendingPartyCode = null;

    @SuppressLint({"SetJavaScriptEnabled", "JavascriptInterface"})
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        CmsPrefetcher.prefetchHome(this);
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        getWindow().getDecorView().setBackgroundColor(Color.parseColor("#222222"));
        enterImmersiveMode();

        proxyHandler = new ProxyHandler("Mozilla/5.0 (Android TV)");
        assetLoader = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#222222"));

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#222222"));
        webView.setFocusable(true);
        webView.setFocusableInTouchMode(true);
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
                return super.onConsoleMessage(consoleMessage);
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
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
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                pageLoaded = true;
                flushPendingVoiceQuery();
                flushPendingAddonDeepLink();
            }
        });

        webView.addJavascriptInterface(new AndroidTVBridge(), "AndroidTV");
        root.addView(webView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));

        voiceController = new VoiceSearchController(
                this,
                root,
                "Habla cerca del control remoto  ·  Atrás para cancelar",
                new VoiceSearchController.Callback() {
                    @Override
                    public void onPausePreview() {
                        dispatchJs("window.RTVC_TV && window.RTVC_TV.pausePreview && window.RTVC_TV.pausePreview();");
                    }

                    @Override
                    public void onResumePreview() {
                        dispatchJs("window.RTVC_TV && window.RTVC_TV.resumePreview && window.RTVC_TV.resumePreview();");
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
                        openNativeKeyboardDialog("");
                    }
                }
        );

        setContentView(root);
        handleSearchIntent(getIntent());
        handleAddonDeepLinkIntent(getIntent());
        webView.requestFocus();
        webView.loadUrl(APP_URL);
    }

    private void enterImmersiveMode() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        );
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            enterImmersiveMode();
        }
    }

    private void launchNativePlayer(final String payloadJson) {
        runOnUiThread(() -> {
            if (payloadJson == null || payloadJson.trim().isEmpty()) return;
            dispatchJs("window.RTVC_TV && window.RTVC_TV.pausePreview && window.RTVC_TV.pausePreview();");
            Intent intent = new Intent(MainActivity.this, PlayerActivity.class);
            intent.putExtra(PlayerActivity.EXTRA_PAYLOAD_JSON, payloadJson);
            intent.putExtra(PlayerActivity.EXTRA_IS_TV, true);
            startActivityForResult(intent, REQ_PLAYER);
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleSearchIntent(intent);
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
            dispatchJs("window.RTVC_TV && window.RTVC_TV.onAddonDeepLink && window.RTVC_TV.onAddonDeepLink(JSON.parse(" + payload + "));");
        }
        if (!TextUtils.isEmpty(pendingPartyCode)) {
            String code = JSONObject.quote(pendingPartyCode);
            pendingPartyCode = null;
            dispatchJs("window.RTVC_TV && window.RTVC_TV.onPartyDeepLink && window.RTVC_TV.onPartyDeepLink(" + code + ");");
        }
    }

    private boolean openExternalUrl(final String rawUrl) {
        if (TextUtils.isEmpty(rawUrl)) return false;
        final Uri uri;
        try {
            uri = Uri.parse(rawUrl.trim());
        } catch (Exception e) {
            return false;
        }
        String scheme = uri.getScheme();
        if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) return false;
        Intent intent = new Intent(Intent.ACTION_VIEW, uri);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        if (intent.resolveActivity(getPackageManager()) == null) {
            return false;
        }
        runOnUiThread(() -> {
            try {
                startActivity(intent);
            } catch (Exception ignored) {}
        });
        return true;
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
        dispatchJs("window.RTVC_TV && window.RTVC_TV.setSearchQuery && window.RTVC_TV.setSearchQuery(" + quoted + ");");
    }

    private void notifyVoiceStatus(String msg) {
        if (TextUtils.isEmpty(msg)) return;
        String quoted = JSONObject.quote(msg);
        dispatchJs("window.RTVC_TV && window.RTVC_TV.onVoiceStatus && window.RTVC_TV.onVoiceStatus(" + quoted + ");");
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_PLAYER && resultCode == RESULT_OK && data != null) {
            String resultJson = data.getStringExtra(PlayerActivity.EXTRA_RESULT_JSON);
            if (resultJson != null && !resultJson.isEmpty()) {
                String quoted = JSONObject.quote(resultJson);
                dispatchJs("window.RTVC_TV && window.RTVC_TV.onPlaybackResult && window.RTVC_TV.onPlaybackResult(JSON.parse(" + quoted + "));");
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
    public boolean dispatchKeyEvent(KeyEvent event) {
        int code = event.getKeyCode();
        if (voiceController != null && voiceController.isOverlayVisible()) {
            if (event.getAction() == KeyEvent.ACTION_DOWN) {
                if (code == KeyEvent.KEYCODE_BACK
                        || code == KeyEvent.KEYCODE_DPAD_CENTER
                        || code == KeyEvent.KEYCODE_ENTER
                        || code == KeyEvent.KEYCODE_NUMPAD_ENTER) {
                    voiceController.cancel(true, null);
                }
            }
            return true;
        }

        if (event.getAction() == KeyEvent.ACTION_DOWN) {
            if (code == KeyEvent.KEYCODE_BACK) {
                dispatchJs("window.RTVC_TV && window.RTVC_TV.onBack();");
                return true;
            }
            if (code == KeyEvent.KEYCODE_VOICE_ASSIST) {
                if (voiceController != null) voiceController.start();
                return true;
            }

            String jsKey = null;
            switch (code) {
                case KeyEvent.KEYCODE_DPAD_UP:
                    jsKey = "ArrowUp";
                    break;
                case KeyEvent.KEYCODE_DPAD_DOWN:
                    jsKey = "ArrowDown";
                    break;
                case KeyEvent.KEYCODE_DPAD_LEFT:
                    jsKey = "ArrowLeft";
                    break;
                case KeyEvent.KEYCODE_DPAD_RIGHT:
                    jsKey = "ArrowRight";
                    break;
                case KeyEvent.KEYCODE_DPAD_CENTER:
                case KeyEvent.KEYCODE_ENTER:
                case KeyEvent.KEYCODE_NUMPAD_ENTER:
                    if (event.getRepeatCount() > 0) return true;
                    jsKey = "Enter";
                    break;
                case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                    jsKey = "MediaPlayPause";
                    break;
                case KeyEvent.KEYCODE_MEDIA_PLAY:
                    jsKey = "MediaPlay";
                    break;
                case KeyEvent.KEYCODE_MEDIA_PAUSE:
                    jsKey = "MediaPause";
                    break;
                case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                    jsKey = "MediaFastForward";
                    break;
                case KeyEvent.KEYCODE_MEDIA_REWIND:
                    jsKey = "MediaRewind";
                    break;
                case KeyEvent.KEYCODE_SEARCH:
                    jsKey = "Search";
                    break;
                case KeyEvent.KEYCODE_REFRESH:
                case KeyEvent.KEYCODE_F5:
                    dispatchJs("window.RTVC_TV && window.RTVC_TV.refreshNow && window.RTVC_TV.refreshNow();");
                    return true;
                default:
                    break;
            }

            if (jsKey != null) {
                dispatchJs("window.RTVC_TV && window.RTVC_TV.onKey('" + jsKey + "');");
                return true;
            }
        }
        return super.dispatchKeyEvent(event);
    }

    private void openNativeKeyboardDialog(final String initialQuery) {
        runOnUiThread(() -> {
            final EditText input = new EditText(MainActivity.this);
            input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
            input.setSingleLine(true);
            input.setImeOptions(EditorInfo.IME_ACTION_SEARCH);
            input.setHint("Película, serie, actor o pódcast…");
            input.setTextColor(Color.WHITE);
            input.setHintTextColor(Color.parseColor("#A1A1AA"));
            if (initialQuery != null && !initialQuery.isEmpty()) {
                input.setText(initialQuery);
                input.setSelection(initialQuery.length());
            }

            FrameLayout wrap = new FrameLayout(MainActivity.this);
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT);
            int pad = Math.round(getResources().getDisplayMetrics().density * 20);
            lp.setMargins(pad, pad / 2, pad, pad / 4);
            wrap.addView(input, lp);

            final AlertDialog dialog = new AlertDialog.Builder(MainActivity.this, android.R.style.Theme_Material_Dialog_Alert)
                    .setTitle("Buscar en Open RTV Colombia")
                    .setView(wrap)
                    .setPositiveButton("Buscar", (d, w) -> {
                        String q = input.getText() != null ? input.getText().toString().trim() : "";
                        String quoted = JSONObject.quote(q);
                        dispatchJs("window.RTVC_TV && window.RTVC_TV.setSearchQuery && window.RTVC_TV.setSearchQuery(" + quoted + ");");
                    })
                    .setNegativeButton("Cancelar", null)
                    .create();

            input.setOnEditorActionListener((v, actionId, event) -> {
                if (actionId == EditorInfo.IME_ACTION_SEARCH
                        || (event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER && event.getAction() == KeyEvent.ACTION_DOWN)) {
                    String q = input.getText() != null ? input.getText().toString().trim() : "";
                    String quoted = JSONObject.quote(q);
                    dialog.dismiss();
                    dispatchJs("window.RTVC_TV && window.RTVC_TV.setSearchQuery && window.RTVC_TV.setSearchQuery(" + quoted + ");");
                    return true;
                }
                return false;
            });

            if (dialog.getWindow() != null) {
                dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
            }
            dialog.show();
            input.requestFocus();
        });
    }

    private void openNativePartyCodeDialog() {
        runOnUiThread(() -> {
            final EditText input = new EditText(MainActivity.this);
            input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
            input.setSingleLine(true);
            input.setImeOptions(EditorInfo.IME_ACTION_GO);
            input.setHint("Ej: K7M9P2");
            input.setTextColor(Color.WHITE);
            input.setHintTextColor(Color.parseColor("#A1A1AA"));

            FrameLayout wrap = new FrameLayout(MainActivity.this);
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT);
            int pad = Math.round(getResources().getDisplayMetrics().density * 20);
            lp.setMargins(pad, pad / 2, pad, pad / 4);
            wrap.addView(input, lp);

            final AlertDialog dialog = new AlertDialog.Builder(MainActivity.this, android.R.style.Theme_Material_Dialog_Alert)
                    .setTitle("Unirse a sala (Ver con amigos)")
                    .setMessage("Ingresa el código de 6 caracteres compartido por tus amigos.")
                    .setView(wrap)
                    .setPositiveButton("Unirse", (d, w) -> {
                        String val = input.getText() != null ? input.getText().toString().trim().toUpperCase() : "";
                        String quoted = JSONObject.quote(val);
                        dispatchJs("window.RTVC_TV && window.RTVC_TV.onPartyCodeEntered && window.RTVC_TV.onPartyCodeEntered(" + quoted + ");");
                    })
                    .setNegativeButton("Cancelar", null)
                    .create();

            input.setOnEditorActionListener((v, actionId, event) -> {
                if (actionId == EditorInfo.IME_ACTION_GO
                        || actionId == EditorInfo.IME_ACTION_DONE
                        || (event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER && event.getAction() == KeyEvent.ACTION_DOWN)) {
                    String val = input.getText() != null ? input.getText().toString().trim().toUpperCase() : "";
                    String quoted = JSONObject.quote(val);
                    dialog.dismiss();
                    dispatchJs("window.RTVC_TV && window.RTVC_TV.onPartyCodeEntered && window.RTVC_TV.onPartyCodeEntered(" + quoted + ");");
                    return true;
                }
                return false;
            });

            if (dialog.getWindow() != null) {
                dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
            }
            dialog.show();
            input.requestFocus();
        });
    }

    private void openNativeUrlInputDialog(final String initialUrl) {
        runOnUiThread(() -> {
            final EditText input = new EditText(MainActivity.this);
            input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
            input.setSingleLine(true);
            input.setImeOptions(EditorInfo.IME_ACTION_GO);
            input.setHint("https://... o openrtv://install?config=...");
            input.setTextColor(Color.WHITE);
            input.setHintTextColor(Color.parseColor("#A1A1AA"));
            if (!TextUtils.isEmpty(initialUrl)) {
                input.setText(initialUrl);
                input.setSelection(initialUrl.length());
            }

            FrameLayout wrap = new FrameLayout(MainActivity.this);
            FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT);
            int pad = Math.round(getResources().getDisplayMetrics().density * 20);
            lp.setMargins(pad, pad / 2, pad, pad / 4);
            wrap.addView(input, lp);

            final AlertDialog dialog = new AlertDialog.Builder(MainActivity.this, android.R.style.Theme_Material_Dialog_Alert)
                    .setTitle("URL del manifiesto o proveedor")
                    .setView(wrap)
                    .setPositiveButton("Conectar", (d, w) -> {
                        String val = input.getText() != null ? input.getText().toString().trim() : "";
                        String quoted = JSONObject.quote(val);
                        dispatchJs("window.RTVC_TV && window.RTVC_TV.onManualProviderUrl && window.RTVC_TV.onManualProviderUrl(" + quoted + ");");
                    })
                    .setNegativeButton("Cancelar", null)
                    .create();

            input.setOnEditorActionListener((v, actionId, event) -> {
                if (actionId == EditorInfo.IME_ACTION_GO
                        || actionId == EditorInfo.IME_ACTION_DONE
                        || (event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER && event.getAction() == KeyEvent.ACTION_DOWN)) {
                    String val = input.getText() != null ? input.getText().toString().trim() : "";
                    String quoted = JSONObject.quote(val);
                    dialog.dismiss();
                    dispatchJs("window.RTVC_TV && window.RTVC_TV.onManualProviderUrl && window.RTVC_TV.onManualProviderUrl(" + quoted + ");");
                    return true;
                }
                return false;
            });

            if (dialog.getWindow() != null) {
                dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
            }
            dialog.show();
            input.requestFocus();
        });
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

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
            if (pendingVoiceQuery != null && pageLoaded) {
                webView.postDelayed(this::flushPendingVoiceQuery, 120);
            }
            if (pendingAddonDeepLinkJson != null && pageLoaded) {
                webView.postDelayed(this::flushPendingAddonDeepLink, 120);
            }
            if (pendingPartyCode != null && pageLoaded) {
                webView.postDelayed(this::flushPendingAddonDeepLink, 120);
            }
            dispatchJs("window.RTVC_TV && window.RTVC_TV.onAppResume && window.RTVC_TV.onAppResume();");
        }
        enterImmersiveMode();
    }

    @Override
    protected void onPause() {
        if (voiceController != null) voiceController.onPause();
        if (webView != null) {
            dispatchJs("window.RTVC_TV && window.RTVC_TV.pausePreview && window.RTVC_TV.pausePreview();");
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
                dispatchJs("window.RTVC_TV && window.RTVC_TV.releaseBackgroundPreview && window.RTVC_TV.releaseBackgroundPreview();");
                if (level >= TRIM_MEMORY_MODERATE) {
                    webView.clearCache(false);
                }
            }
        }
    }

    @Override
    protected void onDestroy() {
        if (voiceController != null) voiceController.onDestroy();
        if (webView != null) {
            webView.destroy();
            webView = null;
        }
        super.onDestroy();
    }

    public class AndroidTVBridge {
        @JavascriptInterface
        public boolean isAndroidTV() {
            return true;
        }

        @JavascriptInterface
        public String getAppVersion() {
            return BuildConfig.VERSION_NAME;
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
        public void openTitleComments(String titleId, String title) {
            runOnUiThread(() -> TvDiscussion.showFromDetails(MainActivity.this, titleId, title));
        }

        @JavascriptInterface
        public void playMedia(String payloadJson) {
            launchNativePlayer(payloadJson);
        }

        @JavascriptInterface
        public void openNativeKeyboard(String currentQuery) {
            openNativeKeyboardDialog(currentQuery);
        }

        @JavascriptInterface
        public void startVoiceSearch() {
            if (voiceController != null) voiceController.start();
        }

        @JavascriptInterface
        public void setSearchFocused(boolean focused) {
            // Backward compatibility
        }

        @JavascriptInterface
        public String consumePrefetchedHome() {
            return CmsPrefetcher.consumeHome();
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
        public void openNativePartyCodeDialog() {
            MainActivity.this.openNativePartyCodeDialog();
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
        public boolean openExternalUrl(String url) {
            return MainActivity.this.openExternalUrl(url);
        }

        @JavascriptInterface
        public void openNativeUrlInput(String currentUrl) {
            openNativeUrlInputDialog(currentUrl);
        }

        @JavascriptInterface
        public void exitApp() {
            runOnUiThread(() -> finishAffinity());
        }
    }
}
