package co.rtvcplay.core;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.ArrayList;

public final class VoiceSearchController {
    public static final int REQ_VOICE = 1002;
    public static final int REQ_AUDIO_PERM = 1003;
    private static final long VOICE_TIMEOUT_MS = 10_000L;

    public interface Callback {
        void onPausePreview();
        void onResumePreview();
        void onVoiceQuery(String query, boolean deferUntilResume);
        void onVoiceStatus(String message);
        void onVoiceFallbackKeyboard();
    }

    private final Activity activity;
    private final Callback callback;
    private final String hintLabel;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private SpeechRecognizer speechRecognizer;
    private boolean overlayVisible = false;
    private boolean triedExternalFallback = false;
    private boolean pendingVoiceAfterPerm = false;

    private FrameLayout overlay;
    private View pulseRing;
    private TextView statusText;
    private TextView partialText;

    private final Runnable timeoutTask = () -> {
        if (overlayVisible) {
            cancel(true, "No se escuchó voz. Habla cerca del micrófono e intenta de nuevo.");
        }
    };

    public VoiceSearchController(Activity activity, FrameLayout root, String hintLabel, Callback callback) {
        this.activity = activity;
        this.callback = callback;
        this.hintLabel = hintLabel != null ? hintLabel : "Toca o pulsa Atrás para cancelar";
        buildOverlay(root);
    }

    public boolean isOverlayVisible() {
        return overlayVisible;
    }

    public void start() {
        activity.runOnUiThread(() -> {
            callback.onPausePreview();
            triedExternalFallback = false;

            if (SpeechRecognizer.isRecognitionAvailable(activity)) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                        && activity.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                    pendingVoiceAfterPerm = true;
                    activity.requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQ_AUDIO_PERM);
                    return;
                }
                startInAppSpeechRecognizer();
            } else {
                launchExternalVoiceIntent();
            }
        });
    }

    public void cancel(boolean notifyResume, String statusMsg) {
        destroyRecognizer();
        hideOverlay();
        if (statusMsg != null) {
            callback.onVoiceStatus(statusMsg);
        } else if (notifyResume) {
            callback.onResumePreview();
        }
    }

    public void onPause() {
        if (overlayVisible || speechRecognizer != null) {
            destroyRecognizer();
            hideOverlay();
        }
    }

    public void onDestroy() {
        mainHandler.removeCallbacksAndMessages(null);
        destroyRecognizer();
    }

    public boolean onRequestPermissionsResult(int requestCode, int[] grantResults) {
        if (requestCode == REQ_AUDIO_PERM && pendingVoiceAfterPerm) {
            pendingVoiceAfterPerm = false;
            if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                startInAppSpeechRecognizer();
            } else {
                launchExternalVoiceIntent();
            }
            return true;
        }
        return false;
    }

    public boolean onActivityResult(int requestCode, int resultCode, Intent data) {
        if (requestCode != REQ_VOICE) return false;
        if (resultCode == Activity.RESULT_OK && data != null) {
            ArrayList<String> matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            if (matches != null && !matches.isEmpty() && !TextUtils.isEmpty(matches.get(0))) {
                callback.onVoiceQuery(matches.get(0).trim(), true);
            } else {
                callback.onVoiceStatus("No se escuchó voz. Intenta de nuevo.");
            }
        } else {
            callback.onVoiceStatus("Búsqueda por voz cancelada");
        }
        return true;
    }

    private void buildOverlay(FrameLayout root) {
        overlay = new FrameLayout(activity);
        overlay.setBackgroundColor(Color.parseColor("#D90B0E14"));
        overlay.setVisibility(View.GONE);
        overlay.setClickable(true);
        overlay.setFocusable(true);
        overlay.setOnClickListener(v -> cancel(true, null));

        LinearLayout card = new LinearLayout(activity);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setGravity(Gravity.CENTER_HORIZONTAL);
        card.setPadding(dp(28), dp(26), dp(28), dp(22));
        card.setClickable(true);
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setCornerRadius(dp(18));
        cardBg.setColor(Color.parseColor("#F2141922"));
        cardBg.setStroke(dp(1), Color.parseColor("#2EFFFFFF"));
        card.setBackground(cardBg);
        card.setElevation(dp(16));

        FrameLayout micStack = new FrameLayout(activity);
        micStack.setClipChildren(false);

        pulseRing = new View(activity);
        GradientDrawable pulseBg = new GradientDrawable();
        pulseBg.setShape(GradientDrawable.OVAL);
        pulseBg.setColor(Color.parseColor("#4400EAFF"));
        pulseRing.setBackground(pulseBg);
        micStack.addView(pulseRing, new FrameLayout.LayoutParams(dp(106), dp(106), Gravity.CENTER));

        FrameLayout micCircle = new FrameLayout(activity);
        GradientDrawable micBg = new GradientDrawable();
        micBg.setShape(GradientDrawable.OVAL);
        micBg.setColor(Color.parseColor("#009BDB"));
        micCircle.setBackground(micBg);
        micCircle.setElevation(dp(8));

        ImageView micIcon = new ImageView(activity);
        micIcon.setImageResource(R.drawable.ic_voice_mic);
        micIcon.setColorFilter(Color.WHITE);
        micIcon.setScaleType(ImageView.ScaleType.FIT_CENTER);
        micCircle.addView(micIcon, new FrameLayout.LayoutParams(dp(34), dp(34), Gravity.CENTER));
        micStack.addView(micCircle, new FrameLayout.LayoutParams(dp(74), dp(74), Gravity.CENTER));

        LinearLayout.LayoutParams msLp = new LinearLayout.LayoutParams(dp(140), dp(140));
        msLp.bottomMargin = dp(10);
        card.addView(micStack, msLp);

        statusText = new TextView(activity);
        statusText.setText("Escuchando…");
        statusText.setTextColor(Color.WHITE);
        statusText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 19);
        statusText.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        statusText.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams vsLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        vsLp.bottomMargin = dp(8);
        card.addView(statusText, vsLp);

        partialText = new TextView(activity);
        partialText.setText("Di el nombre de una película, serie o actor");
        partialText.setTextColor(Color.parseColor("#9CA3AF"));
        partialText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        partialText.setGravity(Gravity.CENTER);
        partialText.setMaxLines(2);
        partialText.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams vpLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        vpLp.bottomMargin = dp(16);
        card.addView(partialText, vpLp);

        TextView hintView = new TextView(activity);
        hintView.setText(hintLabel);
        hintView.setTextColor(Color.parseColor("#88FFFFFF"));
        hintView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        hintView.setGravity(Gravity.CENTER);
        card.addView(hintView);

        int maxW = Math.min(dp(440), activity.getResources().getDisplayMetrics().widthPixels - dp(40));
        FrameLayout.LayoutParams cardLp = new FrameLayout.LayoutParams(
                Math.max(dp(260), maxW), FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER);
        overlay.addView(card, cardLp);
        root.addView(overlay, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
    }

    private void destroyRecognizer() {
        mainHandler.removeCallbacks(timeoutTask);
        if (speechRecognizer != null) {
            try {
                speechRecognizer.cancel();
            } catch (Exception ignored) {}
            try {
                speechRecognizer.destroy();
            } catch (Exception ignored) {}
            speechRecognizer = null;
        }
    }

    private void hideOverlay() {
        overlayVisible = false;
        mainHandler.removeCallbacks(timeoutTask);
        if (overlay != null) {
            overlay.setVisibility(View.GONE);
        }
        if (pulseRing != null) {
            pulseRing.animate().cancel();
            pulseRing.setScaleX(1f);
            pulseRing.setScaleY(1f);
        }
    }

    private void startInAppSpeechRecognizer() {
        destroyRecognizer();
        try {
            speechRecognizer = SpeechRecognizer.createSpeechRecognizer(activity);
            speechRecognizer.setRecognitionListener(new RecognitionListener() {
                @Override
                public void onReadyForSpeech(Bundle params) {
                    if (statusText != null) statusText.setText("Escuchando…");
                    mainHandler.removeCallbacks(timeoutTask);
                    mainHandler.postDelayed(timeoutTask, VOICE_TIMEOUT_MS);
                }

                @Override
                public void onBeginningOfSpeech() {
                    if (statusText != null) statusText.setText("Escuchando…");
                    mainHandler.removeCallbacks(timeoutTask);
                    mainHandler.postDelayed(timeoutTask, VOICE_TIMEOUT_MS);
                }

                @Override
                public void onRmsChanged(float rmsdB) {
                    if (!overlayVisible || pulseRing == null) return;
                    float norm = Math.max(0f, Math.min(1f, (rmsdB - 1f) / 14f));
                    float scale = 1.0f + norm * 0.45f;
                    pulseRing.animate().scaleX(scale).scaleY(scale).setDuration(80).start();
                }

                @Override
                public void onBufferReceived(byte[] buffer) {}

                @Override
                public void onEndOfSpeech() {
                    if (statusText != null) statusText.setText("Procesando…");
                }

                @Override
                public void onError(int error) {
                    destroyRecognizer();
                    hideOverlay();
                    if ((error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS
                            || error == SpeechRecognizer.ERROR_CLIENT
                            || error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY)
                            && !triedExternalFallback) {
                        triedExternalFallback = true;
                        launchExternalVoiceIntent();
                        return;
                    }
                    if (error == SpeechRecognizer.ERROR_NO_MATCH
                            || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                        callback.onVoiceStatus("No se escuchó voz. Habla cerca del micrófono e intenta de nuevo.");
                    } else if (error == SpeechRecognizer.ERROR_NETWORK
                            || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT) {
                        callback.onVoiceStatus("Sin conexión para el reconocimiento de voz.");
                    } else if (!triedExternalFallback) {
                        triedExternalFallback = true;
                        launchExternalVoiceIntent();
                    } else {
                        callback.onVoiceStatus("No se pudo iniciar el micrófono en este dispositivo.");
                    }
                }

                @Override
                public void onResults(Bundle results) {
                    destroyRecognizer();
                    hideOverlay();
                    ArrayList<String> matches = results != null
                            ? results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            : null;
                    if (matches != null && !matches.isEmpty() && !TextUtils.isEmpty(matches.get(0))) {
                        callback.onVoiceQuery(matches.get(0).trim(), false);
                    } else {
                        callback.onVoiceStatus("No se entendió la búsqueda. Intenta de nuevo.");
                    }
                }

                @Override
                public void onPartialResults(Bundle partialResults) {
                    if (!overlayVisible || partialText == null || partialResults == null) return;
                    ArrayList<String> partials = partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
                    if (partials != null && !partials.isEmpty() && !TextUtils.isEmpty(partials.get(0))) {
                        partialText.setTextColor(Color.parseColor("#00EAFF"));
                        partialText.setText(partials.get(0).trim());
                    }
                }

                @Override
                public void onEvent(int eventType, Bundle params) {}
            });

            statusText.setText("Escuchando…");
            partialText.setTextColor(Color.parseColor("#9CA3AF"));
            partialText.setText("Di el nombre de una película, serie o actor");
            overlay.setVisibility(View.VISIBLE);
            overlayVisible = true;
            overlay.requestFocus();

            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "es-CO");
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "es-CO");
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5);
            intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, activity.getPackageName());

            mainHandler.removeCallbacks(timeoutTask);
            mainHandler.postDelayed(timeoutTask, VOICE_TIMEOUT_MS);
            speechRecognizer.startListening(intent);
        } catch (Exception e) {
            destroyRecognizer();
            hideOverlay();
            if (!triedExternalFallback) {
                triedExternalFallback = true;
                launchExternalVoiceIntent();
            } else {
                callback.onVoiceFallbackKeyboard();
            }
        }
    }

    private void launchExternalVoiceIntent() {
        activity.runOnUiThread(() -> {
            try {
                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "es-CO");
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, "es-CO");
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5);
                intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Di el nombre de una película, serie o actor");
                activity.startActivityForResult(intent, REQ_VOICE);
            } catch (ActivityNotFoundException e) {
                callback.onVoiceFallbackKeyboard();
            } catch (Exception e) {
                callback.onVoiceFallbackKeyboard();
            }
        });
    }

    private int dp(int v) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, v, activity.getResources().getDisplayMetrics()));
    }
}
