package co.rtvcplay.core;

import android.animation.ObjectAnimator;
import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import androidx.annotation.NonNull;

import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Interactive dark-themed ALTCHA Proof-of-Work verification widget.
 * Matches Open RTV Colombia's palette with zero external dependencies and crisp drawn vector icons.
 */
public final class AltchaWidgetView extends LinearLayout {

    public enum State {
        IDLE, SOLVING, VERIFIED, EXPIRED, ERROR
    }

    public interface OnStateChangedListener {
        void onStateChanged(State state);
    }

    private static final int COLOR_SURFACE = Color.parseColor("#141B26");
    private static final int COLOR_BORDER = Color.parseColor("#2A394D");
    private static final int COLOR_BORDER_WARN = Color.parseColor("#F59E0B");
    private static final int COLOR_BORDER_OK = Color.parseColor("#1D6B44");
    private static final int COLOR_BORDER_ERR = Color.parseColor("#B91C1C");
    private static final int COLOR_MUTED = Color.parseColor("#8598AE");
    private static final int COLOR_CERULEAN = Color.parseColor("#009BDB");
    private static final int COLOR_OK = Color.parseColor("#16A34A");
    private static final int COLOR_ERR = Color.parseColor("#DC2626");

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService solverExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "rtvc-altcha");
        t.setDaemon(true);
        return t;
    });
    private final boolean serverMode;
    private final GradientDrawable bgDrawable;
    private final View checkboxOutline;
    private final ProgressBar spinner;
    private final View verifiedBadge;
    private final View errorBadge;
    private final TextView labelView;
    private final TextView subLabelView;

    private volatile AtomicBoolean activeCancel;
    private State state = State.IDLE;
    private AltchaEngine.Solution solution;
    private OnStateChangedListener stateListener;
    private boolean released = false;

    public AltchaWidgetView(Context ctx, boolean serverMode) {
        super(ctx);
        this.serverMode = serverMode;
        setOrientation(HORIZONTAL);
        setGravity(Gravity.CENTER_VERTICAL);
        setClickable(true);
        setFocusable(true);
        setMinimumHeight(dp(50));
        setPadding(dp(12), dp(10), dp(12), dp(10));

        bgDrawable = new GradientDrawable();
        bgDrawable.setCornerRadius(dp(10));
        bgDrawable.setColor(COLOR_SURFACE);
        bgDrawable.setStroke(dp(1), COLOR_BORDER);
        setBackground(bgDrawable);

        // Left state slot (24x24dp)
        FrameLayout stateSlot = new FrameLayout(ctx);

        checkboxOutline = new View(ctx);
        GradientDrawable cbBg = new GradientDrawable();
        cbBg.setCornerRadius(dp(6));
        cbBg.setColor(Color.parseColor("#0D131C"));
        cbBg.setStroke(dp(2), Color.parseColor("#6E8199"));
        checkboxOutline.setBackground(cbBg);
        stateSlot.addView(checkboxOutline, new FrameLayout.LayoutParams(dp(22), dp(22), Gravity.CENTER));

        spinner = new ProgressBar(ctx);
        spinner.setIndeterminateTintList(ColorStateList.valueOf(COLOR_CERULEAN));
        spinner.setVisibility(GONE);
        stateSlot.addView(spinner, new FrameLayout.LayoutParams(dp(22), dp(22), Gravity.CENTER));

        verifiedBadge = new CheckBadgeView(ctx);
        verifiedBadge.setVisibility(GONE);
        stateSlot.addView(verifiedBadge, new FrameLayout.LayoutParams(dp(24), dp(24), Gravity.CENTER));

        errorBadge = new ErrorBadgeView(ctx);
        errorBadge.setVisibility(GONE);
        stateSlot.addView(errorBadge, new FrameLayout.LayoutParams(dp(24), dp(24), Gravity.CENTER));

        LayoutParams slotLp = new LayoutParams(dp(26), dp(26));
        slotLp.rightMargin = dp(12);
        addView(stateSlot, slotLp);

        // Center text column
        LinearLayout textCol = new LinearLayout(ctx);
        textCol.setOrientation(VERTICAL);
        labelView = new TextView(ctx);
        labelView.setText("No soy un robot");
        labelView.setTextColor(Color.WHITE);
        labelView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        labelView.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        textCol.addView(labelView);

        subLabelView = new TextView(ctx);
        subLabelView.setText("Protección antispam sin rastreo");
        subLabelView.setTextColor(COLOR_MUTED);
        subLabelView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        LayoutParams subLp = new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
        subLp.topMargin = dp(1);
        textCol.addView(subLabelView, subLp);

        addView(textCol, new LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f));

        // Right brand lockup: drawn shield + ALTCHA label
        LinearLayout brand = new LinearLayout(ctx);
        brand.setOrientation(HORIZONTAL);
        brand.setGravity(Gravity.CENTER_VERTICAL);
        ShieldIconView shield = new ShieldIconView(ctx, COLOR_MUTED);
        LayoutParams shLp = new LayoutParams(dp(13), dp(15));
        shLp.rightMargin = dp(5);
        brand.addView(shield, shLp);

        TextView brandText = new TextView(ctx);
        brandText.setText("ALTCHA");
        brandText.setTextColor(COLOR_MUTED);
        brandText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        brandText.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        brandText.setLetterSpacing(0.08f);
        brand.addView(brandText);

        LayoutParams brandLp = new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
        brandLp.leftMargin = dp(8);
        addView(brand, brandLp);

        setOnClickListener(v -> {
            if (state == State.IDLE || state == State.ERROR || state == State.EXPIRED) {
                startVerification();
            }
        });
    }

    public void setOnStateChangedListener(OnStateChangedListener listener) {
        this.stateListener = listener;
    }

    public boolean isVerified() {
        if (state == State.VERIFIED && solution != null) {
            if (AltchaEngine.isExpired(solution.salt)) {
                solution = null;
                applyState(State.EXPIRED);
                return false;
            }
            return true;
        }
        return false;
    }

    public AltchaEngine.Solution getSolution() {
        return isVerified() ? solution : null;
    }

    public void reset() {
        cancelRunning();
        solution = null;
        applyState(State.IDLE);
    }

    public void highlightRequired() {
        bgDrawable.setStroke(dp(1), COLOR_BORDER_WARN);
        ObjectAnimator shake = ObjectAnimator.ofFloat(this, View.TRANSLATION_X, 0f, -10f, 10f, -6f, 6f, 0f);
        shake.setDuration(320);
        shake.start();
        mainHandler.postDelayed(() -> {
            if (!released && state != State.VERIFIED && state != State.ERROR) {
                bgDrawable.setStroke(dp(1), COLOR_BORDER);
            }
        }, 1400);
    }

    public void release() {
        released = true;
        cancelRunning();
        mainHandler.removeCallbacksAndMessages(null);
        solverExecutor.shutdownNow();
    }

    private void cancelRunning() {
        if (activeCancel != null) {
            activeCancel.set(true);
            activeCancel = null;
        }
    }

    private void startVerification() {
        cancelRunning();
        final AtomicBoolean cancelled = new AtomicBoolean(false);
        activeCancel = cancelled;
        solution = null;
        applyState(State.SOLVING);

        solverExecutor.execute(() -> {
            AltchaEngine.Challenge challenge = null;
            if (serverMode) {
                challenge = AltchaEngine.fetchServerChallenge();
            }
            if (cancelled.get() || released) return;
            if (challenge == null && !serverMode) {
                challenge = AltchaEngine.createLocalChallenge();
            }
            AltchaEngine.Solution solved = challenge == null ? null : AltchaEngine.solve(challenge, cancelled);
            if (cancelled.get() || released) return;

            mainHandler.post(() -> {
                if (released || cancelled.get()) return;
                activeCancel = null;
                if (solved != null) {
                    solution = solved;
                    applyState(State.VERIFIED);
                } else {
                    applyState(State.ERROR);
                }
            });
        });
    }

    private void applyState(State next) {
        state = next;
        checkboxOutline.setVisibility(GONE);
        spinner.setVisibility(GONE);
        verifiedBadge.setVisibility(GONE);
        errorBadge.setVisibility(GONE);

        switch (next) {
            case IDLE:
                checkboxOutline.setVisibility(VISIBLE);
                bgDrawable.setStroke(dp(1), COLOR_BORDER);
                labelView.setText("No soy un robot");
                labelView.setTextColor(Color.WHITE);
                subLabelView.setText("Protección antispam sin rastreo");
                subLabelView.setVisibility(VISIBLE);
                setContentDescription("Verificación ALTCHA: no soy un robot");
                break;
            case SOLVING:
                spinner.setVisibility(VISIBLE);
                bgDrawable.setStroke(dp(1), COLOR_CERULEAN);
                labelView.setText("Verificando…");
                labelView.setTextColor(Color.WHITE);
                subLabelView.setText("Resolviendo prueba criptográfica");
                subLabelView.setVisibility(VISIBLE);
                setContentDescription("Verificando con ALTCHA");
                break;
            case VERIFIED:
                verifiedBadge.setVisibility(VISIBLE);
                bgDrawable.setStroke(dp(1), COLOR_BORDER_OK);
                labelView.setText("Verificado");
                labelView.setTextColor(Color.parseColor("#86EFAC"));
                subLabelView.setText("Prueba de trabajo completada");
                subLabelView.setVisibility(VISIBLE);
                setContentDescription("Verificado con ALTCHA");
                break;
            case EXPIRED:
                errorBadge.setVisibility(VISIBLE);
                bgDrawable.setStroke(dp(1), COLOR_BORDER_WARN);
                labelView.setText("Expirado · Toca para verificar");
                labelView.setTextColor(Color.parseColor("#FDE68A"));
                subLabelView.setText("La verificación caducó por seguridad");
                subLabelView.setVisibility(VISIBLE);
                setContentDescription("Verificación ALTCHA expirada. Toca para verificar de nuevo.");
                break;
            case ERROR:
                errorBadge.setVisibility(VISIBLE);
                bgDrawable.setStroke(dp(1), COLOR_BORDER_ERR);
                labelView.setText("Error · Toca para reintentar");
                labelView.setTextColor(Color.parseColor("#FCA5A5"));
                subLabelView.setText("No se pudo completar la verificación");
                subLabelView.setVisibility(VISIBLE);
                setContentDescription("Error en verificación ALTCHA. Toca para reintentar.");
                break;
        }
        if (stateListener != null) {
            stateListener.onStateChanged(next);
        }
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    private static final class CheckBadgeView extends View {
        private final Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint checkPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();

        CheckBadgeView(Context ctx) {
            super(ctx);
            bgPaint.setColor(COLOR_OK);
            checkPaint.setColor(Color.WHITE);
            checkPaint.setStyle(Paint.Style.STROKE);
            checkPaint.setStrokeCap(Paint.Cap.ROUND);
            checkPaint.setStrokeJoin(Paint.Join.ROUND);
            checkPaint.setStrokeWidth(ctx.getResources().getDisplayMetrics().density * 2.4f);
        }

        @Override
        protected void onDraw(@NonNull Canvas canvas) {
            float w = getWidth();
            float h = getHeight();
            canvas.drawCircle(w / 2f, h / 2f, Math.min(w, h) / 2f, bgPaint);
            path.reset();
            path.moveTo(w * 0.28f, h * 0.52f);
            path.lineTo(w * 0.44f, h * 0.68f);
            path.lineTo(w * 0.74f, h * 0.34f);
            canvas.drawPath(path, checkPaint);
        }
    }

    private static final class ErrorBadgeView extends View {
        private final Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint markPaint = new Paint(Paint.ANTI_ALIAS_FLAG);

        ErrorBadgeView(Context ctx) {
            super(ctx);
            bgPaint.setColor(COLOR_ERR);
            markPaint.setColor(Color.WHITE);
            markPaint.setStyle(Paint.Style.STROKE);
            markPaint.setStrokeCap(Paint.Cap.ROUND);
            markPaint.setStrokeWidth(ctx.getResources().getDisplayMetrics().density * 2.3f);
        }

        @Override
        protected void onDraw(@NonNull Canvas canvas) {
            float w = getWidth();
            float h = getHeight();
            canvas.drawCircle(w / 2f, h / 2f, Math.min(w, h) / 2f, bgPaint);
            canvas.drawLine(w / 2f, h * 0.27f, w / 2f, h * 0.57f, markPaint);
            canvas.drawPoint(w / 2f, h * 0.73f, markPaint);
        }
    }

    private static final class ShieldIconView extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();

        ShieldIconView(Context ctx, int color) {
            super(ctx);
            paint.setColor(color);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeJoin(Paint.Join.ROUND);
            paint.setStrokeWidth(ctx.getResources().getDisplayMetrics().density * 1.35f);
        }

        @Override
        protected void onDraw(@NonNull Canvas canvas) {
            float w = getWidth();
            float h = getHeight();
            float pad = paint.getStrokeWidth();
            path.reset();
            path.moveTo(w / 2f, pad);
            path.lineTo(w - pad, h * 0.24f);
            path.lineTo(w - pad, h * 0.54f);
            path.cubicTo(w - pad, h * 0.76f, w * 0.72f, h * 0.90f, w / 2f, h - pad);
            path.cubicTo(w * 0.28f, h * 0.90f, pad, h * 0.76f, pad, h * 0.54f);
            path.lineTo(pad, h * 0.24f);
            path.close();
            canvas.drawPath(path, paint);
        }
    }
}
