package co.rtvcplay.core;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.view.View;
import android.view.ViewGroup;
import android.view.animation.AccelerateDecelerateInterpolator;
import android.view.animation.LinearInterpolator;

/**
 * Native hardware-accelerated Netflix-style launch splash animation for Open RTV Colombia.
 * Runs immediately from frame 0 while the WebView boots and fades smoothly into the Home screen.
 */
public class LaunchSplashView extends View {

    private static final String WORDMARK = "OpenRTV";
    private static final String SUBTITLE = "COLOMBIA";
    private static final long REVEAL_DURATION_MS = 1120L;
    private static final long EXIT_DURATION_MS = 340L;
    private static final long SAFETY_TIMEOUT_MS = 2400L;
    private static final long WAIT_BAR_PERIOD_MS = 900L;

    private final float density;
    private final Drawable emblemDrawable;

    private final Paint glowPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint textPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint subPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint shimmerPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint edgeGlowPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint barTrackPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint barFillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final RectF trackRect = new RectF();
    private final RectF fillRect = new RectF();

    private final float[] charAdvances = new float[WORDMARK.length()];
    private float totalWordWidth = 0f;
    private float lastMeasuredTextSize = -1f;
    private LinearGradient playGradient = null;
    private int lastGradientWidth = -1;
    private int lastGradientHeight = -1;
    private RadialGradient cyanGlow = null;
    private RadialGradient goldGlow = null;

    private ValueAnimator revealAnimator;
    private ValueAnimator waitBarAnimator;
    private ValueAnimator exitAnimator;

    private float timeline = 0f;
    private float waitBarPhase = 0f;
    private float exitProgress = 0f;
    private boolean started = false;
    private boolean minAnimDone = false;
    private boolean appReady = false;
    private boolean dismissing = false;
    private boolean cancelled = false;

    private final Runnable safetyTimeoutRunnable = new Runnable() {
        @Override
        public void run() {
            if (cancelled || dismissing) return;
            minAnimDone = true;
            appReady = true;
            maybeDismiss();
        }
    };

    public LaunchSplashView(Context context) {
        super(context);
        this.density = Math.max(1f, context.getResources().getDisplayMetrics().density);

        Drawable d = null;
        try {
            d = context.getResources().getDrawable(R.drawable.ic_openrtv_foreground, context.getTheme());
        } catch (Throwable ignored) {
        }
        if (d == null) {
            try {
                d = context.getResources().getDrawable(R.mipmap.ic_launcher_foreground, context.getTheme());
            } catch (Throwable ignored) {
            }
        }
        this.emblemDrawable = d;

        setClickable(true);
        setFocusable(true);
        setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
        setBackgroundColor(Color.BLACK);

        textPaint.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        textPaint.setLetterSpacing(-0.02f);
        textPaint.setSubpixelText(true);

        subPaint.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        subPaint.setLetterSpacing(0.42f);
        subPaint.setColor(0xFFF3D333);
        subPaint.setTextAlign(Paint.Align.CENTER);
        subPaint.setSubpixelText(true);

        barTrackPaint.setColor(0x1FFFFFFF);
        barTrackPaint.setStyle(Paint.Style.FILL);
        barFillPaint.setStyle(Paint.Style.FILL);
        shimmerPaint.setStyle(Paint.Style.FILL);
        edgeGlowPaint.setStyle(Paint.Style.FILL);
    }

    public void start() {
        if (started || cancelled) return;
        started = true;

        revealAnimator = ValueAnimator.ofFloat(0f, 1f);
        revealAnimator.setDuration(REVEAL_DURATION_MS);
        revealAnimator.setInterpolator(new LinearInterpolator());
        revealAnimator.addUpdateListener(anim -> {
            timeline = (float) anim.getAnimatedValue();
            invalidate();
        });
        revealAnimator.addListener(new AnimatorListenerAdapter() {
            @Override
            public void onAnimationEnd(Animator animation) {
                if (cancelled) return;
                timeline = 1f;
                minAnimDone = true;
                if (appReady) {
                    maybeDismiss();
                } else {
                    startWaitBar();
                }
                invalidate();
            }
        });
        revealAnimator.start();
        postDelayed(safetyTimeoutRunnable, SAFETY_TIMEOUT_MS);
    }

    public void markAppReady() {
        post(() -> {
            if (cancelled || dismissing) return;
            appReady = true;
            maybeDismiss();
        });
    }

    public void cancel() {
        cancelled = true;
        removeCallbacks(safetyTimeoutRunnable);
        if (revealAnimator != null) {
            revealAnimator.cancel();
            revealAnimator = null;
        }
        if (waitBarAnimator != null) {
            waitBarAnimator.cancel();
            waitBarAnimator = null;
        }
        if (exitAnimator != null) {
            exitAnimator.cancel();
            exitAnimator = null;
        }
    }

    private void startWaitBar() {
        if (cancelled || dismissing || waitBarAnimator != null) return;
        waitBarAnimator = ValueAnimator.ofFloat(0f, 1f);
        waitBarAnimator.setDuration(WAIT_BAR_PERIOD_MS);
        waitBarAnimator.setRepeatCount(ValueAnimator.INFINITE);
        waitBarAnimator.setInterpolator(new LinearInterpolator());
        waitBarAnimator.addUpdateListener(anim -> {
            waitBarPhase = (float) anim.getAnimatedValue();
            invalidate();
        });
        waitBarAnimator.start();
    }

    private void maybeDismiss() {
        if (cancelled || dismissing || !minAnimDone || !appReady) return;
        dismissing = true;
        removeCallbacks(safetyTimeoutRunnable);
        if (waitBarAnimator != null) {
            waitBarAnimator.cancel();
            waitBarAnimator = null;
        }

        setLayerType(LAYER_TYPE_HARDWARE, null);
        exitAnimator = ValueAnimator.ofFloat(0f, 1f);
        exitAnimator.setDuration(EXIT_DURATION_MS);
        exitAnimator.setInterpolator(new AccelerateDecelerateInterpolator());
        exitAnimator.addUpdateListener(anim -> {
            exitProgress = (float) anim.getAnimatedValue();
            setAlpha(1f - exitProgress);
            invalidate();
        });
        exitAnimator.addListener(new AnimatorListenerAdapter() {
            @Override
            public void onAnimationEnd(Animator animation) {
                setLayerType(LAYER_TYPE_NONE, null);
                if (getParent() instanceof ViewGroup) {
                    ((ViewGroup) getParent()).removeView(LaunchSplashView.this);
                }
            }
        });
        exitAnimator.start();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        int w = getWidth();
        int h = getHeight();
        if (w <= 0 || h <= 0) return;

        canvas.drawColor(Color.BLACK);

        float cx = w * 0.5f;
        float cy = h * 0.5f;
        float minDim = Math.min(w, h);
        float t = timeline;

        // Ambient cinema glow (dual cyan + gold radial bloom)
        float glowIn = clamp01(t / 0.40f);
        float glowEase = easeOutCubic(glowIn);
        float glowScale = 0.72f + 0.28f * glowEase;
        float glowRadius = minDim * 0.52f;
        if (w != lastGradientWidth || h != lastGradientHeight || cyanGlow == null || goldGlow == null) {
            lastGradientWidth = w;
            lastGradientHeight = h;
            cyanGlow = new RadialGradient(
                    cx - minDim * 0.14f, cy, glowRadius,
                    new int[]{0x3800EAFF, 0x16009BDB, 0x00000000},
                    new float[]{0f, 0.45f, 1f},
                    Shader.TileMode.CLAMP
            );
            goldGlow = new RadialGradient(
                    cx + minDim * 0.16f, cy - minDim * 0.04f, glowRadius * 0.88f,
                    new int[]{0x29F3D333, 0x10EC9900, 0x00000000},
                    new float[]{0f, 0.45f, 1f},
                    Shader.TileMode.CLAMP
            );
        }

        int glowAlpha = Math.round(255f * glowEase * (1f - exitProgress * 0.6f));
        if (glowAlpha > 0) {
            canvas.save();
            canvas.scale(glowScale, glowScale, cx, cy);
            glowPaint.setAlpha(glowAlpha);
            glowPaint.setShader(cyanGlow);
            canvas.drawCircle(cx - minDim * 0.14f, cy, glowRadius, glowPaint);
            glowPaint.setShader(goldGlow);
            canvas.drawCircle(cx + minDim * 0.16f, cy - minDim * 0.04f, glowRadius * 0.88f, glowPaint);
            canvas.restore();
        }

        // Compute lockup geometry fitting comfortably within 76% of screen width
        float targetIconSize = Math.max(46f * density, Math.min(72f * density, minDim * 0.145f));
        float textSize = targetIconSize * 0.78f;
        float gap = targetIconSize * 0.24f;
        float maxLockupWidth = w * 0.76f;

        measureWordmark(textSize);
        float lockupWidth = targetIconSize + gap + totalWordWidth;
        if (lockupWidth > maxLockupWidth && lockupWidth > 0f) {
            float ratio = maxLockupWidth / lockupWidth;
            targetIconSize *= ratio;
            textSize *= ratio;
            gap *= ratio;
            measureWordmark(textSize);
            lockupWidth = targetIconSize + gap + totalWordWidth;
        }

        // Continuous cinema dolly-in + smooth exit push-forward
        float dollyScale = 0.94f + 0.06f * easeOutCubic(t);
        float exitScale = 1f + 0.10f * exitProgress;
        float finalScale = dollyScale * exitScale;

        canvas.save();
        canvas.scale(finalScale, finalScale, cx, cy);

        float startX = cx - lockupWidth * 0.5f;
        float iconCenterX = startX + targetIconSize * 0.5f;

        // 1) Emblem reveal (0ms -> 340ms)
        float embT = clamp01(t / 0.30f);
        if (emblemDrawable != null && embT > 0f) {
            float embScale = 0.55f + 0.45f * easeOutBack(embT);
            float embRot = -10f * (1f - easeOutCubic(embT));
            int embAlpha = Math.round(255f * clamp01(embT * 1.4f));
            // ic_launcher_foreground.png has ~25% adaptive margin around the play triangle
            float drawHalf = targetIconSize * 0.71f;

            canvas.save();
            canvas.translate(iconCenterX, cy);
            canvas.rotate(embRot);
            canvas.scale(embScale, embScale);
            emblemDrawable.setBounds(
                    Math.round(-drawHalf),
                    Math.round(-drawHalf),
                    Math.round(drawHalf),
                    Math.round(drawHalf)
            );
            emblemDrawable.setAlpha(embAlpha);
            emblemDrawable.draw(canvas);
            canvas.restore();
        }

        // 2) Letter-by-letter reveal (220ms -> 860ms)
        Paint.FontMetrics fm = textPaint.getFontMetrics();
        float baselineY = cy - (fm.ascent + fm.descent) * 0.5f;
        float wordStartX = startX + targetIconSize + gap;
        float slideMax = 8f * density;
        float playStartX = wordStartX;
        for (int i = 0; i < 4; i++) playStartX += charAdvances[i];
        float playWidth = Math.max(1f, totalWordWidth - (playStartX - wordStartX));

        if (playGradient == null || Math.abs(lastMeasuredTextSize - textSize) > 0.5f) {
            playGradient = new LinearGradient(
                    playStartX, baselineY + fm.ascent,
                    playStartX + playWidth, baselineY + fm.descent,
                    new int[]{0xFF00EAFF, 0xFF009BDB},
                    null,
                    Shader.TileMode.CLAMP
            );
            lastMeasuredTextSize = textSize;
        }

        float cursorX = wordStartX;
        float revealFrontX = -1f;
        for (int i = 0; i < WORDMARK.length(); i++) {
            float chStart = 0.20f + i * 0.055f;
            float chDur = 0.16f;
            float chT = clamp01((t - chStart) / chDur);
            float adv = charAdvances[i];
            if (chT > 0f) {
                float ease = easeOutCubic(chT);
                float chScale = 0.84f + 0.16f * ease;
                float chSlide = slideMax * (1f - ease);
                int chAlpha = Math.round(255f * ease);
                float chCenterX = cursorX + adv * 0.5f;

                canvas.save();
                canvas.translate(chCenterX, cy + chSlide);
                canvas.scale(chScale, chScale);
                canvas.translate(-chCenterX, -cy);

                if (i < 4) {
                    textPaint.setShader(null);
                    textPaint.setColor(Color.WHITE);
                } else {
                    textPaint.setShader(playGradient);
                    textPaint.setColor(0xFF00EAFF);
                }
                textPaint.setAlpha(chAlpha);
                canvas.drawText(WORDMARK, i, i + 1, cursorX, baselineY, textPaint);
                canvas.restore();

                if (chT < 1f) {
                    revealFrontX = cursorX + adv * ease;
                }
            }
            cursorX += adv;
        }

        // Soft glowing cyan vertical light-edge tracking the reveal front
        if (revealFrontX > 0f && t < 0.82f) {
            float edgeHalfH = textSize * 0.72f;
            float edgeW = 14f * density;
            edgeGlowPaint.setShader(new LinearGradient(
                    revealFrontX - edgeW, cy,
                    revealFrontX + edgeW, cy,
                    new int[]{0x0000EAFF, 0x6600EAFF, 0x0000EAFF},
                    new float[]{0f, 0.5f, 1f},
                    Shader.TileMode.CLAMP
            ));
            canvas.drawRect(revealFrontX - edgeW, cy - edgeHalfH, revealFrontX + edgeW, cy + edgeHalfH, edgeGlowPaint);
        }

        // 3) Glossy diagonal light shimmer sweep across the wordmark (780ms -> 1120ms)
        if (t >= 0.70f && t < 1.0f) {
            float sT = clamp01((t - 0.70f) / 0.30f);
            float sweepWidth = totalWordWidth * 0.36f;
            float sweepX = wordStartX - sweepWidth + (totalWordWidth + sweepWidth * 2f) * sT;
            float topY = baselineY + fm.ascent;
            float botY = baselineY + fm.descent;
            float bandAlpha = (float) Math.sin(sT * Math.PI);
            int hiColor = Color.argb(Math.round(130f * bandAlpha), 220, 250, 255);
            shimmerPaint.setShader(new LinearGradient(
                    sweepX, topY,
                    sweepX + sweepWidth, botY,
                    new int[]{0x0000EAFF, hiColor, 0x0000EAFF},
                    new float[]{0f, 0.5f, 1f},
                    Shader.TileMode.CLAMP
            ));
            canvas.save();
            canvas.clipRect(wordStartX, topY, wordStartX + totalWordWidth, botY);
            canvas.drawText(WORDMARK, wordStartX, baselineY, shimmerPaint);
            canvas.restore();
        }

        // Gold wide-tracked "COLOMBIA" subtitle fading in below the wordmark (0.48 -> 0.85)
        float subT = clamp01((t - 0.48f) / 0.37f);
        if (subT > 0f) {
            float subEase = easeOutCubic(subT);
            subPaint.setTextSize(Math.max(11f * density, textSize * 0.255f));
            subPaint.setAlpha(Math.round(235f * subEase));
            float subY = cy + Math.max(targetIconSize * 0.46f, textSize * 0.62f) + 18f * density + 5f * density * (1f - subEase);
            canvas.drawText(SUBTITLE, cx, subY, subPaint);
        }

        // 4) Subtle loading hairline (only when still waiting past 1120ms)
        if (minAnimDone && !appReady && !dismissing) {
            float barW = 110f * density;
            float barH = 2.5f * density;
            float barTop = cy + Math.max(targetIconSize * 0.5f, textSize * 0.65f) + 38f * density;
            float barLeft = cx - barW * 0.5f;
            float radius = barH * 0.5f;

            trackRect.set(barLeft, barTop, barLeft + barW, barTop + barH);
            canvas.drawRoundRect(trackRect, radius, radius, barTrackPaint);

            float segW = barW * 0.38f;
            float segStart = barLeft - segW + (barW + segW) * waitBarPhase;
            float clippedLeft = Math.max(barLeft, segStart);
            float clippedRight = Math.min(barLeft + barW, segStart + segW);
            if (clippedRight > clippedLeft) {
                barFillPaint.setShader(new LinearGradient(
                        segStart, barTop, segStart + segW, barTop,
                        new int[]{0x0000EAFF, 0xFF00EAFF, 0xFFF3D333, 0x00F3D333},
                        new float[]{0f, 0.35f, 0.72f, 1f},
                        Shader.TileMode.CLAMP
                ));
                fillRect.set(clippedLeft, barTop, clippedRight, barTop + barH);
                canvas.drawRoundRect(fillRect, radius, radius, barFillPaint);
            }
        }

        canvas.restore();
    }

    private void measureWordmark(float textSize) {
        textPaint.setTextSize(textSize);
        textPaint.getTextWidths(WORDMARK, charAdvances);
        float sum = 0f;
        for (float adv : charAdvances) sum += adv;
        totalWordWidth = sum;
    }

    private static float clamp01(float v) {
        return v < 0f ? 0f : (v > 1f ? 1f : v);
    }

    private static float easeOutCubic(float x) {
        float inv = 1f - clamp01(x);
        return 1f - inv * inv * inv;
    }

    private static float easeOutBack(float x) {
        float t = clamp01(x);
        float c1 = 1.70158f;
        float c3 = c1 + 1f;
        float tm1 = t - 1f;
        return 1f + c3 * tm1 * tm1 * tm1 + c1 * tm1 * tm1;
    }
}
