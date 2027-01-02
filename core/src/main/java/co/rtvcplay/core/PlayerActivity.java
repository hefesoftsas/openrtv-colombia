package co.rtvcplay.core;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.animation.ValueAnimator;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.app.PictureInPictureParams;
import android.app.RemoteAction;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.Rect;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.Icon;
import android.media.AudioManager;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.text.InputType;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.util.Log;
import android.util.LruCache;
import android.util.Rational;
import android.util.TypedValue;
import android.view.GestureDetector;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.TextureView;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import android.view.animation.LinearInterpolator;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.DrawableRes;
import androidx.annotation.NonNull;
import androidx.annotation.OptIn;
import androidx.media3.common.AudioAttributes;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.MediaItem;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.common.Tracks;
import androidx.media3.common.VideoSize;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.SeekParameters;
import androidx.media3.exoplayer.hls.HlsMediaSource;
import androidx.media3.exoplayer.hls.DefaultHlsExtractorFactory;
import androidx.media3.exoplayer.mediacodec.MediaCodecInfo;
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector;
import androidx.media3.exoplayer.offline.DownloadHelper;
import androidx.media3.exoplayer.offline.DownloadRequest;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.source.MediaSource;
import androidx.media3.exoplayer.trackselection.DefaultTrackSelector;
import androidx.media3.ui.AspectRatioFrameLayout;
import androidx.media3.ui.CaptionStyleCompat;
import androidx.media3.ui.PlayerView;
import androidx.media3.ui.SubtitleView;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@OptIn(markerClass = UnstableApi.class)
public class PlayerActivity extends Activity {

    public static final String EXTRA_PAYLOAD_JSON = "extra_payload_json";
    public static final String EXTRA_RESULT_JSON = "extra_result_json";
    public static final String EXTRA_IS_TV = "extra_is_tv";

    private static final String TAG = "RTVCPlayer";
    private static final String ACTION_PIP_CONTROL = "co.rtvcplay.core.action.PIP_CONTROL";
    private static final String EXTRA_PIP_CMD = "cmd";
    private static final int PIP_CMD_TOGGLE = 1;
    private static final int PIP_CMD_REW = 2;
    private static final int PIP_CMD_FWD = 3;
    private static final int REQ_TRAILER = 1003;
    private static final String USER_AGENT = "OpenRTVColombia/1.0 (Android)";
    private static final long SEEK_BUTTON_STEP_MS = 10_000L;
    private static final long OSD_HIDE_DELAY_MS = 5_000L;
    private static final long PREVIEW_SEEK_DEBOUNCE_MS = 120L;
    private static final long NEXT_EP_PRE_END_MS = 15_000L;
    private static final long NEXT_EP_MIN_DURATION_MS = 30_000L;
    private static final long NEXT_EP_REDISARM_MARGIN_MS = 20_000L;
    private static final int NEXT_EP_END_COUNTDOWN_SEC = 8;

    // Open RTV Colombia cinema palette
    private static final int COLOR_CERULEAN = Color.parseColor("#009BDB");
    private static final int COLOR_CYAN = Color.parseColor("#00EAFF");
    private static final int COLOR_LIVE_RED = Color.parseColor("#E6CD2947");
    private static final int COLOR_GOLD = Color.parseColor("#F3D333");
    private static final int COLOR_IMDB_YELLOW = Color.parseColor("#F5C518");
    private static final int COLOR_DARK_ICON = Color.parseColor("#0B0E14");
    private static final int COLOR_MUTED_LIGHT = Color.parseColor("#B8C0CC");
    private static final int COLOR_GLASS_SURFACE = Color.parseColor("#26FFFFFF");
    private static final int COLOR_GLASS_BORDER = Color.parseColor("#2EFFFFFF");

    static final class PlaylistEntry {
        String episodeId = "";
        String episodeTitle = "";
        String episodeNumber = "";
        String episodeSynopsis = "";
        String seasonId = "";
        String seasonTitle = "";
        String title = "";
        String subtitle = "";
        String artworkUrl = "";
        String streamUrl = "";
        String assetId = "";
        String videoNodeId = "";
        String durationLabel = "";
    }

    private static class CastEntry {
        String name = "";
        String role = "Elenco";
        String photoUrl = "";
        String bio = "";
        String fullBio = "";
        ActorBiography.Article article;
        String knownFor = "";
        String source = "";
        boolean wikiFetched = false;
        ImageView cardAvatarView;
        TextView cardInitialsView;
    }

    private interface OnTimelineSeekListener {
        void onScrubChanged(float fraction, boolean finished);
    }

    private static class NextEpProgressBar extends View {
        private final Paint trackPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint fillPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF rect = new RectF();
        private float fraction = 1f;
        private int lastShaderW = -1;

        NextEpProgressBar(Context ctx) {
            super(ctx);
            trackPaint.setColor(Color.parseColor("#38FFFFFF"));
        }

        void setFraction(float f) {
            float clamped = Math.max(0f, Math.min(1f, f));
            if (Math.abs(clamped - fraction) > 0.001f) {
                fraction = clamped;
                invalidate();
            }
        }

        @Override
        protected void onDraw(@NonNull Canvas canvas) {
            super.onDraw(canvas);
            float w = getWidth();
            float h = getHeight();
            if (w <= 0f || h <= 0f) return;
            float r = h / 2f;
            rect.set(0f, 0f, w, h);
            canvas.drawRoundRect(rect, r, r, trackPaint);
            if (fraction > 0.001f) {
                if (lastShaderW != getWidth()) {
                    lastShaderW = getWidth();
                    fillPaint.setShader(new LinearGradient(
                            0f, 0f, w, 0f,
                            COLOR_CERULEAN, COLOR_CYAN,
                            Shader.TileMode.CLAMP
                    ));
                }
                float fw = Math.max(h, w * fraction);
                rect.set(0f, 0f, fw, h);
                canvas.drawRoundRect(rect, r, r, fillPaint);
            }
        }
    }

    /**
     * Custom Netflix / Apple TV+ cinema timeline scrubber with animated focus expansion,
     * buffered track, cerulean-to-cyan progress gradient, origin tick marker, and glowing thumb.
     */
    private static class CinemaTimelineView extends View {
        private final Paint trackPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint bufferedPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint progressPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint originPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint haloPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint thumbPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final RectF rect = new RectF();

        private float progress = 0f;
        private float buffered = 0f;
        private float originFraction = 0f;
        private boolean scrubbing = false;
        private float focusExpand = 0f;
        private ValueAnimator focusAnim;
        private OnTimelineSeekListener listener;
        private int lastShaderWidth = -1;

        private final float hPad;
        private final float trackHUnfocused;
        private final float trackHFocused;
        private final float thumbRUnfocused;
        private final float thumbRFocused;
        private final float haloR;
        private final float originW;
        private final float originH;

        CinemaTimelineView(Context ctx) {
            super(ctx);
            setFocusable(true);
            setFocusableInTouchMode(false);
            setClickable(true);

            hPad = dpF(ctx, 12f);
            trackHUnfocused = dpF(ctx, 4f);
            trackHFocused = dpF(ctx, 7f);
            thumbRUnfocused = dpF(ctx, 6f);
            thumbRFocused = dpF(ctx, 9.5f);
            haloR = dpF(ctx, 15.5f);
            originW = dpF(ctx, 2f);
            originH = dpF(ctx, 13f);

            trackPaint.setColor(Color.parseColor("#40FFFFFF"));
            bufferedPaint.setColor(Color.parseColor("#4DFFFFFF"));
            originPaint.setColor(Color.parseColor("#B3FFFFFF"));
            haloPaint.setColor(Color.parseColor("#5500EAFF"));
            thumbPaint.setColor(Color.WHITE);
        }

        private static float dpF(Context ctx, float v) {
            return TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, ctx.getResources().getDisplayMetrics());
        }

        void setOnTimelineSeekListener(OnTimelineSeekListener l) {
            this.listener = l;
        }

        void setProgress(float p) {
            float clamped = Math.max(0f, Math.min(1f, p));
            if (Math.abs(clamped - progress) > 0.0001f) {
                progress = clamped;
                invalidate();
            }
        }

        void setBuffered(float b) {
            float clamped = Math.max(0f, Math.min(1f, b));
            if (Math.abs(clamped - buffered) > 0.001f) {
                buffered = clamped;
                invalidate();
            }
        }

        void setScrubbing(boolean active, float origin) {
            boolean changed = (this.scrubbing != active) || (Math.abs(this.originFraction - origin) > 0.001f);
            this.scrubbing = active;
            this.originFraction = Math.max(0f, Math.min(1f, origin));
            if (changed) {
                animateFocusState(hasFocus() || active);
                invalidate();
            }
        }

        float getThumbCenterX() {
            float usable = Math.max(0f, getWidth() - 2f * hPad);
            return hPad + progress * usable;
        }

        private void animateFocusState(boolean expanded) {
            float target = expanded ? 1f : 0f;
            if (focusAnim != null) {
                focusAnim.cancel();
            }
            focusAnim = ValueAnimator.ofFloat(focusExpand, target);
            focusAnim.setDuration(140);
            focusAnim.setInterpolator(new DecelerateInterpolator());
            focusAnim.addUpdateListener(a -> {
                focusExpand = (float) a.getAnimatedValue();
                invalidate();
            });
            focusAnim.start();
        }

        @Override
        protected void onFocusChanged(boolean gainFocus, int direction, android.graphics.Rect previouslyFocusedRect) {
            super.onFocusChanged(gainFocus, direction, previouslyFocusedRect);
            animateFocusState(gainFocus || scrubbing);
        }

        @Override
        protected void onSizeChanged(int w, int h, int oldw, int oldh) {
            super.onSizeChanged(w, h, oldw, oldh);
            updateProgressShader(w);
        }

        private void updateProgressShader(int w) {
            if (w <= 0 || w == lastShaderWidth) return;
            lastShaderWidth = w;
            progressPaint.setShader(new LinearGradient(
                    hPad, 0f, Math.max(hPad + 1f, w - hPad), 0f,
                    COLOR_CERULEAN, COLOR_CYAN, Shader.TileMode.CLAMP
            ));
        }

        @Override
        protected void onDraw(@NonNull Canvas canvas) {
            super.onDraw(canvas);
            int w = getWidth();
            int h = getHeight();
            if (w <= 0 || h <= 0) return;
            updateProgressShader(w);

            float cy = h / 2f;
            float left = hPad;
            float right = w - hPad;
            float usable = Math.max(1f, right - left);

            float th = trackHUnfocused + (trackHFocused - trackHUnfocused) * focusExpand;
            float rad = th / 2f;

            // Base track
            rect.set(left, cy - th / 2f, right, cy + th / 2f);
            canvas.drawRoundRect(rect, rad, rad, trackPaint);

            // Buffered range
            if (buffered > 0f) {
                float bx = left + buffered * usable;
                rect.set(left, cy - th / 2f, bx, cy + th / 2f);
                canvas.drawRoundRect(rect, rad, rad, bufferedPaint);
            }

            // Active progress fill
            float px = left + progress * usable;
            if (progress > 0f) {
                rect.set(left, cy - th / 2f, Math.max(left + rad, px), cy + th / 2f);
                canvas.drawRoundRect(rect, rad, rad, progressPaint);
            }

            // Scrub origin tick marker
            if (scrubbing) {
                float ox = left + originFraction * usable;
                rect.set(ox - originW / 2f, cy - originH / 2f, ox + originW / 2f, cy + originH / 2f);
                canvas.drawRoundRect(rect, originW / 2f, originW / 2f, originPaint);
            }

            // Glow halo when focused or scrubbing
            if (focusExpand > 0.02f) {
                int alpha = Math.round(0x55 * focusExpand);
                haloPaint.setAlpha(alpha);
                canvas.drawCircle(px, cy, haloR * (0.75f + 0.25f * focusExpand), haloPaint);
            }

            // Thumb knob
            float tr = thumbRUnfocused + (thumbRFocused - thumbRUnfocused) * focusExpand;
            canvas.drawCircle(px, cy, tr, thumbPaint);
        }

        @Override
        public boolean onTouchEvent(MotionEvent event) {
            if (!isEnabled() || listener == null) return super.onTouchEvent(event);
            int action = event.getActionMasked();
            if (action == MotionEvent.ACTION_DOWN || action == MotionEvent.ACTION_MOVE || action == MotionEvent.ACTION_UP) {
                float usable = Math.max(1f, getWidth() - 2f * hPad);
                float f = Math.max(0f, Math.min(1f, (event.getX() - hPad) / usable));
                setProgress(f);
                listener.onScrubChanged(f, action == MotionEvent.ACTION_UP);
                return true;
            }
            return super.onTouchEvent(event);
        }
    }

    /**
     * Crisp downward triangle pointer below the floating preview thumbnail card.
     */
    private static class PointerTriangleView extends View {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path path = new Path();

        PointerTriangleView(Context ctx, int color) {
            super(ctx);
            paint.setColor(color);
            paint.setStyle(Paint.Style.FILL);
        }

        @Override
        protected void onDraw(@NonNull Canvas canvas) {
            super.onDraw(canvas);
            int w = getWidth();
            int h = getHeight();
            if (w <= 0 || h <= 0) return;
            path.reset();
            path.moveTo(0f, 0f);
            path.lineTo(w, 0f);
            path.lineTo(w / 2f, h);
            path.close();
            canvas.drawPath(path, paint);
        }
    }

    /**
     * Circular cinema icon transport button with smooth scale & white focus inversion.
     */
    private class CinemaIconButton extends FrameLayout {
        private final ImageView iconView;
        private final int normalBgColor;
        private int normalIconColor = Color.WHITE;
        private final float focusScale;
        private final GradientDrawable bgDrawable;

        CinemaIconButton(Context ctx, int sizeDp, int iconSizeDp, @DrawableRes int iconRes, int normalBgColor, float focusScale) {
            super(ctx);
            this.normalBgColor = normalBgColor;
            this.focusScale = focusScale;

            setFocusable(true);
            setClickable(true);
            setClipChildren(false);
            setClipToPadding(false);

            bgDrawable = new GradientDrawable();
            bgDrawable.setShape(GradientDrawable.OVAL);
            bgDrawable.setColor(normalBgColor);
            setBackground(bgDrawable);

            iconView = new ImageView(ctx);
            iconView.setImageResource(iconRes);
            iconView.setScaleType(ImageView.ScaleType.FIT_CENTER);
            iconView.setColorFilter(Color.WHITE);
            FrameLayout.LayoutParams ilp = new FrameLayout.LayoutParams(dp(iconSizeDp), dp(iconSizeDp), Gravity.CENTER);
            addView(iconView, ilp);

            setLayoutParams(new LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp)));
            setOnFocusChangeListener((v, hasFocus) -> applyVisualState(hasFocus));
        }

        void setIcon(@DrawableRes int iconRes) {
            iconView.setImageResource(iconRes);
        }

        void setIconTint(int color) {
            normalIconColor = color;
            if (!hasFocus()) {
                iconView.setColorFilter(color);
            }
        }

        private void applyVisualState(boolean focused) {
            if (focused) {
                bgDrawable.setColor(Color.WHITE);
                bgDrawable.setStroke(0, Color.TRANSPARENT);
                iconView.setColorFilter(COLOR_DARK_ICON);
                animate().scaleX(focusScale).scaleY(focusScale).translationZ(dp(10)).setDuration(130).start();
            } else {
                bgDrawable.setColor(normalBgColor);
                bgDrawable.setStroke(0, Color.TRANSPARENT);
                iconView.setColorFilter(normalIconColor);
                animate().scaleX(1f).scaleY(1f).translationZ(0f).setDuration(130).start();
            }
        }
    }

    /**
     * Pill-shaped cinema action button with vector icon + clean sans-serif label.
     */
    private class CinemaPillButton extends LinearLayout {
        private final ImageView iconView;
        private final TextView labelView;
        private final GradientDrawable bgDrawable;
        private final int normalBgColor;
        private final int normalBorderColor;
        private boolean activeToggle = false;

        CinemaPillButton(Context ctx, @DrawableRes int iconRes, String label, boolean isPrimary) {
            super(ctx);
            setOrientation(HORIZONTAL);
            setGravity(Gravity.CENTER_VERTICAL);
            setFocusable(true);
            setClickable(true);
            setMinimumHeight(dp(40));
            setPadding(dp(16), dp(8), dp(18), dp(8));

            normalBgColor = isPrimary ? COLOR_CERULEAN : COLOR_GLASS_SURFACE;
            normalBorderColor = isPrimary ? Color.TRANSPARENT : COLOR_GLASS_BORDER;

            bgDrawable = new GradientDrawable();
            bgDrawable.setCornerRadius(dp(20));
            bgDrawable.setColor(normalBgColor);
            if (normalBorderColor != Color.TRANSPARENT) {
                bgDrawable.setStroke(dp(1), normalBorderColor);
            }
            setBackground(bgDrawable);

            iconView = new ImageView(ctx);
            iconView.setImageResource(iconRes);
            iconView.setScaleType(ImageView.ScaleType.FIT_CENTER);
            iconView.setColorFilter(Color.WHITE);
            LinearLayout.LayoutParams iconLp = new LinearLayout.LayoutParams(dp(18), dp(18));
            iconLp.rightMargin = dp(8);
            addView(iconView, iconLp);

            labelView = new TextView(ctx);
            labelView.setText(label);
            labelView.setTextColor(Color.WHITE);
            labelView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
            labelView.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
            labelView.setSingleLine(true);
            addView(labelView);

            setOnFocusChangeListener((v, hasFocus) -> applyVisualState(hasFocus));
        }

        void setLabel(String text) {
            labelView.setText(text);
        }

        void setActiveToggle(boolean active) {
            this.activeToggle = active;
            applyVisualState(hasFocus());
        }

        private void applyVisualState(boolean focused) {
            if (focused) {
                bgDrawable.setColor(Color.WHITE);
                bgDrawable.setStroke(0, Color.TRANSPARENT);
                iconView.setColorFilter(COLOR_DARK_ICON);
                labelView.setTextColor(COLOR_DARK_ICON);
                animate().scaleX(1.07f).scaleY(1.07f).translationZ(dp(8)).setDuration(130).start();
            } else if (activeToggle) {
                bgDrawable.setColor(Color.parseColor("#33009BDB"));
                bgDrawable.setStroke(dp(1), COLOR_CYAN);
                iconView.setColorFilter(COLOR_CYAN);
                labelView.setTextColor(Color.WHITE);
                animate().scaleX(1f).scaleY(1f).translationZ(0f).setDuration(130).start();
            } else {
                bgDrawable.setColor(normalBgColor);
                if (normalBorderColor != Color.TRANSPARENT) {
                    bgDrawable.setStroke(dp(1), normalBorderColor);
                } else {
                    bgDrawable.setStroke(0, Color.TRANSPARENT);
                }
                iconView.setColorFilter(Color.WHITE);
                labelView.setTextColor(Color.WHITE);
                animate().scaleX(1f).scaleY(1f).translationZ(0f).setDuration(130).start();
            }
        }
    }

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final ExecutorService executor = Executors.newFixedThreadPool(2, r -> {
        Thread t = new Thread(r, "rtvc-player-bg");
        t.setDaemon(true);
        return t;
    });
    private final LruCache<String, Bitmap> bitmapCache = new LruCache<String, Bitmap>(3 * 1024) {
        @Override
        protected int sizeOf(String key, Bitmap value) {
            return Math.max(1, value.getByteCount() / 1024);
        }
    };

    private static final long PREVIEW_IDLE_RELEASE_MS = 12_000L;
    private boolean castAvatarsLoaded = false;
    private FrameLayout rootContainer;
    private LinearLayout contentColumn;
    private FrameLayout videoStage;
    private ScrollView portraitBelowPanel;
    private LinearLayout portraitBelowContent;
    private LinearLayout portraitInfoSection;
    private View portraitDivider;
    private TextView portraitZoomChipLabel;
    private boolean portraitZoomFill = true;
    private boolean portraitCommentsExpanded = false;
    private TextView portraitInfoTitle;
    private TextView portraitInfoMeta;
    private LinearLayout portraitImdbBadge;
    private TextView portraitImdbVal;
    private LinearLayout portraitLiveBadge;
    private TextView portraitSynopsisView;
    private TextView portraitSynopsisToggle;
    private boolean portraitSynopsisExpanded = false;
    private PortraitCommentsPanel portraitCommentsPanel;
    private boolean portraitCommentsEnabled = false;
    private boolean deviceOnline = true;
    private View portraitTrailerChip;
    private View portraitCastChip;
    private CinemaPillButton btnPauseTrailer;
    private TextView portraitOfflineNotice;
    private CinemaIconButton btnPortraitBack;
    private CinemaIconButton btnPortraitCast;
    private CinemaIconButton btnPortraitCc;
    private CinemaIconButton btnPortraitPip;
    private CinemaIconButton btnLandscapeCast;
    private MediaCastController castController;
    private FrameLayout castingOverlay;
    private TextView castingDeviceTitle;
    private TextView castingStatusText;
    private CinemaPillButton btnCastingDisconnect;
    private CinemaIconButton btnPortraitRew;
    private CinemaIconButton btnPortraitPlayPause;
    private CinemaIconButton btnPortraitFwd;
    private CinemaIconButton btnPortraitFullscreen;
    private LinearLayout portraitCenterControls;
    private HorizontalScrollView controlsScroll;
    private FrameLayout thumbFrameView;
    private boolean ccAvailable = false;
    private boolean ccSelected = false;
    private boolean lastPortraitVideo = false;
    private int lastPreEndIdx = -1;
    private long lastPreEndDur = -1L;
    private ExoPlayer player;
    private ExoPlayer previewPlayer;
    private DefaultHttpDataSource.Factory httpDataSourceFactory;
    private DataSource.Factory playbackDataSourceFactory;
    private String activeMediaUrl = "";
    private boolean pendingPreviewSeekOnReady = false;
    private final Runnable releasePreviewIdleRunnable = () -> {
        if (!this.isScrubbing && this.previewPlayer != null) {
            try {
                this.previewPlayer.release();
            } catch (Exception ignored) {}
            this.previewPlayer = null;
            this.previewPrepared = false;
            this.pendingPreviewSeekOnReady = false;
        }
    };

    // Payload state
    private String itemId = "";
    private String mainTitle = "Open RTV Colombia";
    private String mainSubtitle = "";
    private String mainSynopsis = "";
    private String trailerAssetId = "";
    private long positionBeforeTrailerMs;
    private String mainArtworkUrl = "";
    private String mediaType = "video"; // video | audio | live
    private boolean isLive = false;
    private String baseUrlHls = "";
    private String cmsBaseUrl = "";
    private long resumePositionMs = 0L;
    private boolean appliedResumeSeek = false;
    private boolean playbackCompleted = false;
    private boolean restartedFromBeginning;
    private long lastKnownPositionMs = 0L;
    private long lastKnownDurationMs = 0L;
    private final List<PlaylistEntry> playlist = new ArrayList<>();
    private final List<CastEntry> castList = new ArrayList<>();
    private String imdbRating = "";
    private String metaYear = "";
    private String metaAwards = "";
    private int playlistIndex = 0;
    private int resolveGeneration = 0;
    private int nextEpSecondsLeft = (int) (NEXT_EP_PRE_END_MS / 1000L);
    private int nextEpTotalSeconds = (int) (NEXT_EP_PRE_END_MS / 1000L);
    private boolean nextDismissedForEpisode = false;
    private boolean nextOverlayAtEnd = false;
    private boolean isSwitchingItem = false;
    private boolean previewPrepared = false;
    private boolean isTvMode = true;
    private boolean isInPipMode = false;
    private boolean wasInPipBeforeStop = false;
    private BroadcastReceiver pipControlReceiver;
    private GestureDetector touchGestureDetector;
    private CinemaIconButton btnRotate;
    private CinemaIconButton btnPip;
    private LinearLayout topBarView;
    private LinearLayout bottomBarView;
    private FrameLayout.LayoutParams nextCardLayoutParams;
    private int insetLeft = 0;
    private int insetTop = 0;
    private int insetRight = 0;
    private int insetBottom = 0;
    private String activePreviewUrl = "";

    // Scrubbing state
    private boolean isScrubbing = false;
    private long scrubTargetMs = 0L;
    private long scrubOriginMs = 0L;
    private boolean wasPlayingBeforeScrub = false;
    private long pendingPreviewSeekMs = 0L;

    // Views
    private PlayerView playerView;
    private LinearLayout audioStage;
    private ImageView audioCoverView;
    private TextView audioTitleView;
    private TextView audioSubtitleView;
    private TextView audioStatusView;
    private TextView audioBadgeView;
    private FrameLayout loadingOverlay;
    private ImageView loadingArtwork;
    private TextView loadingTitle;
    private TextView loadingStatus;
    private boolean renderedVideoFrame;
    private boolean openingOverlayShown;

    // Fleeting center HUD feedback
    private FrameLayout actionHud;
    private ImageView actionHudIcon;
    private final Runnable hideActionHudTask = () -> {
        if (actionHud == null) return;
        actionHud.animate().alpha(0f).scaleX(0.92f).scaleY(0.92f).setDuration(260)
                .withEndAction(() -> {
                    if (actionHud != null) actionHud.setVisibility(View.GONE);
                }).start();
    };

    private FrameLayout osdContainer;
    private TextView osdEyebrowView;
    private TextView osdTitleView;
    private TextView osdSubtitleView;
    private LinearLayout osdLiveBadge;
    private LinearLayout osdImdbBadge;
    private TextView osdImdbValView;
    private TextView osdMetaBadge;
    private LinearLayout pausePanel;
    private LinearLayout pauseActions;
    private CinemaPillButton btnContinue;
    private CinemaPillButton btnEpisodes;
    private EpisodeBrowser episodeBrowser;

    // Floating cinema preview card above timeline
    private FrameLayout previewTrackArea;
    private LinearLayout previewCard;
    private TextureView previewTextureView;
    private ImageView previewAudioThumb;
    private ProgressBar previewSpinner;
    private TextView previewTimeView;
    private TextView previewDeltaView;

    // Cinema timeline + info row
    private CinemaTimelineView cinemaTimeline;
    private LinearLayout timeInfoRow;
    private TextView timelineHintView;
    private TextView timeCurrentView;
    private TextView timeTotalView;

    private LinearLayout controlsRow;
    private CinemaIconButton btnPrev;
    private CinemaIconButton btnRew;
    private CinemaIconButton btnPlayPause;
    private CinemaIconButton btnFwd;
    private CinemaIconButton btnNext;
    private CinemaPillButton btnCc;
    private SubtitleView captions;
    private PlaybackRanking playbackRanking;
    private CinemaPillButton btnCast;
    private CinemaPillButton btnWatchParty;
    private WatchPartyController watchPartyController;
    private TvWatchPartyPane watchPartyPane;
    private boolean watchPartyPaneDismissedByUser = false;
    private String watchPartyActiveCode = "";
    private long partyPendingSeekMs = -1L;
    private Boolean partyPendingPlay = null;
    private JSONObject initialWatchPartyConfig;
    private long partySuppressSyncUntilMs = 0L;
    private boolean partyDeafened = false;
    private LinearLayout partyHudBar;
    private TextView partyHudLabel;
    private CinemaIconButton partyHudMicBtn;
    private final Runnable partyNoticeClearTask = () -> updatePartyHud(watchPartyController != null ? watchPartyController.getLastSnapshot() : null);
    private CinemaPillButton btnComments;
    private boolean commentsEnabled;
    private TvDiscussion discussion;
    private CinemaPillButton btnExit;

    private LinearLayout castOverlay;
    private LinearLayout castListContainer;
    private LinearLayout actorDetailContainer;
    private CinemaPillButton btnCastClose;
    private CinemaPillButton btnActorBack;
    private CinemaPillButton btnActorClose;
    private ImageView actorDetailAvatar;
    private TextView actorDetailInitials;
    private TextView actorDetailName;
    private TextView actorDetailRole;
    private TextView actorDetailKnownFor;
    private ProgressBar actorDetailSpinner;
    private TextView actorDetailBio;
    private TextView actorDetailSource;
    private CinemaPillButton btnActorMore;
    private ActorBiography actorBiography;
    private View firstCastCardView;
    private View lastFocusedCastCard;
    private CastEntry activeDetailActor;
    private boolean wasPlayingBeforeCast = false;

    private FrameLayout nextOverlay;
    private ImageView nextThumbView;
    private TextView nextTitleView;
    private TextView nextCountdownView;
    private NextEpProgressBar nextProgressBar;
    private ValueAnimator nextProgressAnim;
    private CinemaPillButton btnNextPlayNow;
    private CinemaPillButton btnNextCancel;

    private FrameLayout errorOverlay;
    private TextView errorMsgView;
    private CinemaPillButton btnRetry;
    private CinemaPillButton btnErrorBack;

    private boolean osdVisible = false;

    private final Runnable hideOsdTask = this::hideOsd;
    private final Runnable previewSeekRunnable = () -> {
        if (previewPlayer == null || !previewPrepared || !isScrubbing) return;
        try {
            previewSpinner.setVisibility(View.VISIBLE);
            previewPlayer.seekTo(pendingPreviewSeekMs);
        } catch (Exception e) {
            Log.w(TAG, "Preview seek failed", e);
        }
    };
    private final Runnable progressTickTask = new Runnable() {
        @Override
        public void run() {
            updateProgressUI();
            if (player != null && !isDestroyed()) {
                handler.postDelayed(this, 500);
            }
        }
    };
    private final Runnable preEndTriggerTask = new Runnable() {
        @Override
        public void run() {
            if (isDestroyed() || isLive || player == null || nextDismissedForEpisode || isSwitchingItem) return;
            if (playlistIndex + 1 >= playlist.size()) return;
            if (nextOverlay != null && nextOverlay.getVisibility() == View.VISIBLE) return;
            if (player.getPlaybackState() != Player.STATE_READY || !player.isPlaying()) return;
            if (isScrubbing
                    || (castOverlay != null && castOverlay.getVisibility() == View.VISIBLE)
                    || (errorOverlay != null && errorOverlay.getVisibility() == View.VISIBLE)) {
                handler.postDelayed(this, 2_000L);
                return;
            }
            long dur = player.getDuration();
            if (dur < NEXT_EP_MIN_DURATION_MS) return;
            long pos = Math.max(0L, player.getCurrentPosition());
            long remaining = dur - pos;
            if (remaining <= NEXT_EP_PRE_END_MS + 500L) {
                int secs = (int) Math.max(5L, Math.min(15L, Math.round(remaining / 1000.0)));
                showNextEpisodeOverlay(false, secs);
            } else {
                handler.postDelayed(this, Math.max(500L, remaining - NEXT_EP_PRE_END_MS));
            }
        }
    };
    private final Runnable nextCountdownTask = new Runnable() {
        @Override
        public void run() {
            if (nextOverlay.getVisibility() != View.VISIBLE) return;
            nextEpSecondsLeft--;
            if (nextEpSecondsLeft <= 0) {
                cancelNextProgressAnim();
                playPlaylistItem(playlistIndex + 1, 0L);
            } else {
                nextCountdownView.setText("Reproduciendo siguiente en " + nextEpSecondsLeft + " s");
                handler.postDelayed(this, 1000);
            }
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        isTvMode = getIntent().getBooleanExtra(EXTRA_IS_TV, true);
        deviceOnline = isDeviceOnline();
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        enterImmersiveMode();

        parsePayload(getIntent().getStringExtra(EXTRA_PAYLOAD_JSON));
        if (!isTvMode) {
            applyInitialMobileOrientation();
        }
        buildUI();
        if (!isTvMode) {
            setupTouchGestures();
        }
        initPlayer();
        if (!isTvMode) {
            initCastController();
        }
        registerPipReceiver();
        updatePipParams();
        startCurrentItem(resumePositionMs);
        if (initialWatchPartyConfig != null) {
            startWatchPartyWithConfig(initialWatchPartyConfig);
        }
    }

    private boolean isCurrentlyInPip() {
        return isInPipMode || (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N && isInPictureInPictureMode());
    }

    private void registerPipReceiver() {
        if (!supportsPip() || pipControlReceiver != null) return;
        pipControlReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent == null || !ACTION_PIP_CONTROL.equals(intent.getAction()) || player == null) return;
                int cmd = intent.getIntExtra(EXTRA_PIP_CMD, 0);
                if (cmd == PIP_CMD_TOGGLE) {
                    togglePlayPause();
                } else if (cmd == PIP_CMD_REW) {
                    seekRelative(-SEEK_BUTTON_STEP_MS);
                } else if (cmd == PIP_CMD_FWD) {
                    seekRelative(SEEK_BUTTON_STEP_MS);
                }
                updatePipParams();
            }
        };
        IntentFilter filter = new IntentFilter(ACTION_PIP_CONTROL);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(pipControlReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            registerReceiver(pipControlReceiver, filter);
        }
    }

    private void hideAllOverlaysForPip() {
        hideOsdImmediately();
        if (pausePanel != null) pausePanel.setVisibility(View.GONE);
        if (nextOverlay != null) nextOverlay.setVisibility(View.GONE);
        if (castOverlay != null) castOverlay.setVisibility(View.GONE);
        if (episodeBrowser != null) episodeBrowser.setVisibility(View.GONE);
        if (loadingOverlay != null) loadingOverlay.setVisibility(View.GONE);
    }

    private PictureInPictureParams buildPipParams() {
        Rational aspect = new Rational(16, 9);
        if (player != null) {
            VideoSize vs = player.getVideoSize();
            if (vs.width > 0 && vs.height > 0) {
                float ratio = vs.width / (float) vs.height;
                if (ratio >= 0.42f && ratio <= 2.38f) {
                    aspect = new Rational(vs.width, vs.height);
                }
            }
        }
        PictureInPictureParams.Builder builder = new PictureInPictureParams.Builder()
                .setAspectRatio(aspect);

        List<RemoteAction> actions = new ArrayList<>();
        boolean playing = player != null && player.getPlayWhenReady();
        if (!isLive) {
            Intent rewIntent = new Intent(ACTION_PIP_CONTROL).setPackage(getPackageName()).putExtra(EXTRA_PIP_CMD, PIP_CMD_REW);
            PendingIntent rewPi = PendingIntent.getBroadcast(this, PIP_CMD_REW, rewIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            actions.add(new RemoteAction(
                    Icon.createWithResource(this, R.drawable.ic_player_replay_10),
                    "Retroceder 10 s", "Retroceder 10 segundos", rewPi));
        }
        Intent toggleIntent = new Intent(ACTION_PIP_CONTROL).setPackage(getPackageName()).putExtra(EXTRA_PIP_CMD, PIP_CMD_TOGGLE);
        PendingIntent togglePi = PendingIntent.getBroadcast(this, PIP_CMD_TOGGLE, toggleIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        actions.add(new RemoteAction(
                Icon.createWithResource(this, playing ? R.drawable.ic_player_pause : R.drawable.ic_player_play),
                playing ? "Pausar" : "Reproducir",
                playing ? "Pausar reproducción" : "Reanudar reproducción", togglePi));
        if (!isLive) {
            Intent fwdIntent = new Intent(ACTION_PIP_CONTROL).setPackage(getPackageName()).putExtra(EXTRA_PIP_CMD, PIP_CMD_FWD);
            PendingIntent fwdPi = PendingIntent.getBroadcast(this, PIP_CMD_FWD, fwdIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            actions.add(new RemoteAction(
                    Icon.createWithResource(this, R.drawable.ic_player_forward_10),
                    "Adelantar 10 s", "Adelantar 10 segundos", fwdPi));
        }
        builder.setActions(actions);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            builder.setAutoEnterEnabled(playing);
            builder.setSeamlessResizeEnabled(true);
            if (playerView != null) {
                Rect sourceRect = new Rect();
                playerView.getGlobalVisibleRect(sourceRect);
                if (!sourceRect.isEmpty()) {
                    builder.setSourceRectHint(sourceRect);
                }
            }
        }
        return builder.build();
    }

    private void updatePipParams() {
        if (!supportsPip() || isDestroyed() || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            setPictureInPictureParams(buildPipParams());
        } catch (Exception ignored) {}
    }

    private boolean isTabletDevice() {
        return getResources().getConfiguration().smallestScreenWidthDp >= 600;
    }

    private void applyInitialMobileOrientation() {
        if ("audio".equalsIgnoreCase(mediaType)) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        } else if (isTabletDevice()) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR);
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        }
    }

    private void toggleMobileOrientation() {
        int current = getResources().getConfiguration().orientation;
        if (current == Configuration.ORIENTATION_LANDSCAPE) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT);
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE);
        }
        scheduleHideOsd();
    }

    private boolean supportsPip() {
        if (isTvMode || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return false;
        if ("audio".equalsIgnoreCase(mediaType)) return false;
        return getPackageManager().hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE);
    }

    private void enterPipModeIfPossible() {
        if (!supportsPip() || player == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            hideAllOverlaysForPip();
            isInPipMode = true;
            enterPictureInPictureMode(buildPipParams());
        } catch (Exception e) {
            isInPipMode = false;
            Log.w(TAG, "PiP not entered", e);
        }
    }

    private void setupTouchGestures() {
        touchGestureDetector = new GestureDetector(this, new GestureDetector.SimpleOnGestureListener() {
            @Override
            public boolean onSingleTapConfirmed(MotionEvent e) {
                if (castOverlay != null && castOverlay.getVisibility() == View.VISIBLE) return false;
                if (errorOverlay != null && errorOverlay.getVisibility() == View.VISIBLE) return false;
                if (nextOverlay != null && nextOverlay.getVisibility() == View.VISIBLE) return false;
                if (episodeBrowser != null && episodeBrowser.getVisibility() == View.VISIBLE) return false;
                if (osdVisible) {
                    hideOsd();
                } else {
                    showOsd(false);
                }
                return true;
            }

            @Override
            public boolean onDoubleTap(MotionEvent e) {
                if (isLive || player == null || "audio".equalsIgnoreCase(mediaType)) return false;
                if (castOverlay != null && castOverlay.getVisibility() == View.VISIBLE) return false;
                if (episodeBrowser != null && episodeBrowser.getVisibility() == View.VISIBLE) return false;
                float w = playerView != null ? playerView.getWidth() : getResources().getDisplayMetrics().widthPixels;
                float x = e.getX();
                if (x < w * 0.35f) {
                    cancelScrubbing(false);
                    seekRelative(-SEEK_BUTTON_STEP_MS);
                    flashActionHud(R.drawable.ic_player_replay_10);
                    return true;
                } else if (x > w * 0.65f) {
                    cancelScrubbing(false);
                    seekRelative(SEEK_BUTTON_STEP_MS);
                    flashActionHud(R.drawable.ic_player_forward_10);
                    return true;
                } else {
                    togglePlayPause();
                    return true;
                }
            }

            @Override
            public boolean onDown(MotionEvent e) {
                return true;
            }
        });
        View.OnTouchListener surfaceTouch = (v, event) -> touchGestureDetector != null && touchGestureDetector.onTouchEvent(event);
        playerView.setOnTouchListener(surfaceTouch);
        audioStage.setOnTouchListener((v, event) -> {
            if (event.getAction() == MotionEvent.ACTION_UP) {
                if (osdVisible) hideOsd();
                else showOsd(false);
                return true;
            }
            return true;
        });
    }

    private void applyResponsiveLayout() {
        DisplayMetrics dm = getResources().getDisplayMetrics();
        int screenW = dm.widthPixels;
        int screenH = dm.heightPixels;
        boolean narrow = (screenW / dm.density) < 520f;
        boolean portrait = screenH > screenW;
        boolean portraitVideo = isPortraitMobileVideo();
        deviceOnline = isDeviceOnline();

        if (btnLandscapeCast != null) {
            btnLandscapeCast.setVisibility(!isTvMode && deviceOnline ? View.VISIBLE : View.GONE);
        }
        if (btnPauseTrailer != null) {
            btnPauseTrailer.setVisibility(!TextUtils.isEmpty(trailerAssetId) && deviceOnline ? View.VISIBLE : View.GONE);
        }
        if (portraitTrailerChip != null) {
            portraitTrailerChip.setVisibility(!TextUtils.isEmpty(trailerAssetId) && deviceOnline ? View.VISIBLE : View.GONE);
        }
        if (portraitCastChip != null) {
            portraitCastChip.setVisibility(deviceOnline ? View.VISIBLE : View.GONE);
        }
        if (portraitCommentsPanel != null) {
            portraitCommentsPanel.setVisibility(deviceOnline ? View.VISIBLE : View.GONE);
        }
        if (portraitOfflineNotice != null) {
            portraitOfflineNotice.setVisibility(!deviceOnline ? View.VISIBLE : View.GONE);
        }

        if (videoStage != null) {
            if (portraitVideo) {
                int videoH;
                int min16x9 = Math.round(screenW * 9f / 16f);
                if (portraitCommentsExpanded) {
                    videoH = Math.min(min16x9, Math.round(screenH * 0.28f));
                    if (playerView != null) playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
                } else {
                    int naturalH = min16x9;
                    if (player != null) {
                        VideoSize vs = player.getVideoSize();
                        if (vs.width > 0 && vs.height > 0) {
                            naturalH = Math.round(screenW * (vs.height / (float) vs.width));
                        }
                    }
                    int targetH = portraitZoomFill ? Math.max(naturalH, Math.round(screenH * 0.42f)) : naturalH;
                    videoH = Math.max(min16x9, Math.min(targetH, Math.round(screenH * 0.48f)));
                    if (playerView != null) {
                        playerView.setResizeMode(portraitZoomFill
                                ? AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                                : AspectRatioFrameLayout.RESIZE_MODE_FIT);
                    }
                }
                videoStage.setLayoutParams(new LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT, videoH + insetTop));
                videoStage.setPadding(0, insetTop, 0, 0);
            } else {
                if (playerView != null) playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
                videoStage.setLayoutParams(new LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.MATCH_PARENT));
                videoStage.setPadding(0, 0, 0, 0);
            }
        }

        if (portraitInfoSection != null) {
            portraitInfoSection.setVisibility(portraitVideo && !portraitCommentsExpanded ? View.VISIBLE : View.GONE);
        }
        if (portraitDivider != null) {
            portraitDivider.setVisibility(portraitVideo && !portraitCommentsExpanded ? View.VISIBLE : View.GONE);
        }

        if (portraitBelowPanel != null) {
            portraitBelowPanel.setVisibility(portraitVideo ? View.VISIBLE : View.GONE);
            if (portraitBelowContent != null) {
                portraitBelowContent.setPadding(
                        dp(16) + insetLeft, dp(14), dp(16) + insetRight, dp(24) + insetBottom);
            }
            if (portraitVideo && portraitCommentsPanel != null) {
                portraitCommentsPanel.loadInitialIfNeeded();
            }
            if (!portraitVideo && getCurrentFocus() instanceof EditText) {
                InputMethodManager imm = (InputMethodManager) getSystemService(INPUT_METHOD_SERVICE);
                if (imm != null) imm.hideSoftInputFromWindow(getCurrentFocus().getWindowToken(), 0);
                getCurrentFocus().clearFocus();
            }
        }

        if (!isTvMode && !isCurrentlyInPip()) {
            if (portraitVideo) {
                exitImmersiveForPortrait();
            } else {
                enterImmersiveMode();
            }
        }

        if (topBarView != null) {
            if (portraitVideo) {
                topBarView.setPadding(dp(10) + insetLeft, dp(8), dp(10) + insetRight, dp(18));
            } else {
                int hPad = dp(isTvMode ? 44 : (narrow ? 16 : 28));
                int tPad = dp(isTvMode ? 28 : 16);
                topBarView.setPadding(hPad + insetLeft, tPad + insetTop, hPad + insetRight, dp(32));
            }
        }
        if (osdTitleView != null) {
            osdTitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, portraitVideo ? 15 : 25);
        }
        if (osdEyebrowView != null) {
            osdEyebrowView.setVisibility(portraitVideo ? View.GONE : View.VISIBLE);
        }
        if (osdSubtitleView != null) {
            osdSubtitleView.setVisibility(portraitVideo || TextUtils.isEmpty(osdSubtitleView.getText()) ? View.GONE : View.VISIBLE);
        }
        if (osdMetaBadge != null) {
            osdMetaBadge.setVisibility(portraitVideo || TextUtils.isEmpty(osdMetaBadge.getText()) ? View.GONE : View.VISIBLE);
        }
        if (osdImdbBadge != null) {
            osdImdbBadge.setVisibility(portraitVideo || TextUtils.isEmpty(imdbRating) ? View.GONE : View.VISIBLE);
        }
        if (btnPortraitBack != null) {
            btnPortraitBack.setVisibility(portraitVideo ? View.VISIBLE : View.GONE);
        }
        if (btnPortraitCast != null) {
            btnPortraitCast.setVisibility(portraitVideo && deviceOnline ? View.VISIBLE : View.GONE);
        }
        if (btnPortraitPip != null) {
            btnPortraitPip.setVisibility(portraitVideo && supportsPip() ? View.VISIBLE : View.GONE);
        }
        if (btnPortraitCc != null) {
            btnPortraitCc.setVisibility(portraitVideo && ccAvailable ? View.VISIBLE : View.GONE);
        }
        if (portraitCenterControls != null) {
            portraitCenterControls.setVisibility(portraitVideo ? View.VISIBLE : View.GONE);
        }
        if (btnPortraitRew != null) {
            btnPortraitRew.setVisibility(portraitVideo && !isLive ? View.VISIBLE : View.GONE);
        }
        if (btnPortraitFwd != null) {
            btnPortraitFwd.setVisibility(portraitVideo && !isLive ? View.VISIBLE : View.GONE);
        }
        if (btnPortraitFullscreen != null) {
            btnPortraitFullscreen.setVisibility(portraitVideo ? View.VISIBLE : View.GONE);
        }
        if (controlsScroll != null) {
            controlsScroll.setVisibility(portraitVideo ? View.GONE : View.VISIBLE);
        }
        if (previewTrackArea != null) {
            LinearLayout.LayoutParams ptaLp = (LinearLayout.LayoutParams) previewTrackArea.getLayoutParams();
            if (ptaLp != null) {
                ptaLp.height = dp(portraitVideo ? 98 : 156);
                previewTrackArea.setLayoutParams(ptaLp);
            }
        }
        if (thumbFrameView != null) {
            int tw = dp(portraitVideo ? 148 : 228);
            int th = dp(portraitVideo ? 83 : 128);
            LinearLayout.LayoutParams tfLp = (LinearLayout.LayoutParams) thumbFrameView.getLayoutParams();
            if (tfLp != null) {
                tfLp.width = tw;
                tfLp.height = th;
                thumbFrameView.setLayoutParams(tfLp);
            }
            if (previewCard != null) {
                FrameLayout.LayoutParams pcLp = (FrameLayout.LayoutParams) previewCard.getLayoutParams();
                if (pcLp != null) {
                    pcLp.width = tw;
                    previewCard.setLayoutParams(pcLp);
                }
            }
        }
        if (bottomBarView != null) {
            if (portraitVideo) {
                bottomBarView.setPadding(dp(10) + insetLeft, dp(10), dp(10) + insetRight, dp(6));
            } else {
                int hPad = dp(isTvMode ? 44 : (narrow ? 16 : 28));
                int bPad = dp(isTvMode ? 28 : 16);
                bottomBarView.setPadding(hPad + insetLeft, dp(48), hPad + insetRight, bPad + insetBottom);
            }
        }
        if (castOverlay != null) {
            int hPad = dp(isTvMode ? 44 : (narrow ? 16 : 28));
            castOverlay.setPadding(hPad + insetLeft, dp(24), hPad + insetRight, dp(16) + insetBottom);
        }
        if (nextCardLayoutParams != null) {
            int margin = dp(isTvMode ? 32 : (narrow ? 14 : 24));
            nextCardLayoutParams.width = Math.min(dp(440), Math.max(dp(260), screenW - margin * 2 - insetLeft - insetRight));
            nextCardLayoutParams.setMargins(margin + insetLeft, margin, margin + insetRight, margin + insetBottom);
        }
        if (audioStage != null) {
            audioStage.setOrientation(portrait ? LinearLayout.VERTICAL : LinearLayout.HORIZONTAL);
            int pad = dp(narrow ? 24 : 56);
            audioStage.setPadding(pad + insetLeft, pad + insetTop, pad + insetRight, dp(portrait ? 140 : 120) + insetBottom);
        }
        if (lastPortraitVideo != portraitVideo) {
            lastPortraitVideo = portraitVideo;
            if (osdVisible) {
                updatePausePanel();
            }
        }
    }

    private boolean isPortraitMobileVideo() {
        if (isTvMode || isCurrentlyInPip() || "audio".equalsIgnoreCase(mediaType)) return false;
        DisplayMetrics dm = getResources().getDisplayMetrics();
        return dm.heightPixels > dm.widthPixels;
    }

    private void exitImmersiveForPortrait() {
        getWindow().setStatusBarColor(Color.BLACK);
        getWindow().setNavigationBarColor(Color.parseColor("#0E1219"));
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
        );
    }

    private void parsePayload(String raw) {
        playlist.clear();
        playlistIndex = 0;
        if (TextUtils.isEmpty(raw)) return;
        try {
            JSONObject obj = new JSONObject(raw);
            itemId = obj.optString("itemId", "");
            commentsEnabled = obj.optBoolean("commentsEnabled") && isTvMode && TvDiscussion.available(itemId);
            mainTitle = obj.optString("title", "Open RTV Colombia");
            mainSubtitle = obj.optString("subtitle", "");
            mainSynopsis = obj.optString("synopsis", "");
            trailerAssetId = obj.optString("trailerAssetId", "");
            mainArtworkUrl = obj.optString("artworkUrl", "");
            mediaType = obj.optString("mediaType", "video");
            isLive = obj.optBoolean("isLive", "live".equalsIgnoreCase(mediaType));
            portraitCommentsEnabled = !isTvMode && !isLive && !itemId.startsWith("trailer:")
                    && itemId.matches("[1-9]\\d{0,8}") && obj.optBoolean("commentsEnabled", true);
            if (obj.optBoolean("rankedPlayback") && !isLive && "video".equals(mediaType)
                    && itemId.matches("[1-9]\\d{0,8}") && !BuildConfig.RANKINGS_URL.isEmpty()
                    && !BuildConfig.SUPABASE_PUBLISHABLE_KEY.isEmpty()) {
                playbackRanking = new PlaybackRanking(this, itemId);
            }
            imdbRating = obj.optString("imdbRating", "");
            metaYear = obj.optString("year", "");
            metaAwards = obj.optString("awards", "");
            castList.clear();
            JSONArray castArr = obj.optJSONArray("cast");
            if (castArr != null) {
                for (int i = 0; i < castArr.length(); i++) {
                    JSONObject c = castArr.optJSONObject(i);
                    if (c == null) continue;
                    String cn = c.optString("name", "").trim();
                    if (cn.isEmpty()) continue;
                    CastEntry ce = new CastEntry();
                    ce.name = cn;
                    ce.role = c.optString("role", "Elenco");
                    ce.photoUrl = c.optString("photoUrl", "");
                    ce.bio = c.optString("bio", "");
                    ce.fullBio = c.optString("fullBio", "");
                    ce.knownFor = c.optString("knownFor", "");
                    ce.source = c.optString("source", "");
                    castList.add(ce);
                }
            }
            String cfgBase = obj.optString("baseUrlHls", "");
            if (!cfgBase.isEmpty() && cfgBase.contains("[node:field_asset_id]")) {
                baseUrlHls = cfgBase;
            } else {
                baseUrlHls = ProviderStore.getActiveBaseHls(this);
            }
            String cfgCms = ProviderStore.sanitizeOrigin(obj.optString("cmsBaseUrl", ""));
            cmsBaseUrl = !cfgCms.isEmpty() ? cfgCms : ProviderStore.getActiveCmsBaseUrl(this);
            resumePositionMs = Math.max(0L, obj.optLong("resumePositionMs", 0L));
            initialWatchPartyConfig = obj.optJSONObject("watchParty");

            JSONArray arr = obj.optJSONArray("playlist");
            if (arr != null && arr.length() > 0) {
                for (int i = 0; i < arr.length(); i++) {
                    JSONObject ep = arr.optJSONObject(i);
                    if (ep == null) continue;
                    PlaylistEntry entry = new PlaylistEntry();
                    entry.episodeId = ep.optString("episodeId", "");
                    entry.episodeTitle = ep.optString("episodeTitle", "");
                    entry.episodeNumber = ep.optString("episodeNumber", "");
                    entry.episodeSynopsis = ep.optString("episodeSynopsis", "");
                    entry.seasonId = ep.optString("seasonId", "");
                    entry.seasonTitle = ep.optString("seasonTitle", "");
                    entry.title = ep.optString("title", mainTitle);
                    entry.subtitle = ep.optString("subtitle", "");
                    entry.artworkUrl = ep.optString("artworkUrl", mainArtworkUrl);
                    entry.streamUrl = ep.optString("streamUrl", "");
                    entry.assetId = ep.optString("assetId", "");
                    entry.videoNodeId = ep.optString("videoNodeId", "");
                    entry.durationLabel = ep.optString("duration", "");
                    playlist.add(entry);
                }
                playlistIndex = Math.max(0, Math.min(playlist.size() - 1, obj.optInt("playlistIndex", 0)));
            } else {
                PlaylistEntry single = new PlaylistEntry();
                single.episodeId = obj.optString("episodeId", "");
                single.title = mainTitle;
                single.subtitle = mainSubtitle;
                single.artworkUrl = mainArtworkUrl;
                single.streamUrl = obj.optString("streamUrl", "");
                single.assetId = obj.optString("assetId", "");
                single.videoNodeId = obj.optString("videoNodeId", "");
                playlist.add(single);
            }
        } catch (Exception e) {
            Log.e(TAG, "Failed to parse payload JSON", e);
        }
    }

    private void buildUI() {
        FrameLayout root = new FrameLayout(this);
        rootContainer = root;
        root.setBackgroundColor(Color.BLACK);
        root.setClipChildren(false);
        root.setClipToPadding(false);

        contentColumn = new LinearLayout(this);
        contentColumn.setOrientation(LinearLayout.VERTICAL);
        contentColumn.setClipChildren(false);
        contentColumn.setClipToPadding(false);
        root.addView(contentColumn, matchParent());

        videoStage = new FrameLayout(this);
        videoStage.setBackgroundColor(Color.BLACK);
        videoStage.setClipChildren(false);
        videoStage.setClipToPadding(false);
        contentColumn.addView(videoStage, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.MATCH_PARENT));

        // 1. Native Media3 PlayerView
        playerView = new PlayerView(this);
        playerView.setUseController(false);
        playerView.setKeepScreenOn(true);
        playerView.setResizeMode(AspectRatioFrameLayout.RESIZE_MODE_FIT);
        playerView.setBackgroundColor(Color.BLACK);
        playerView.setShutterBackgroundColor(Color.BLACK);
        captions = playerView.getSubtitleView();
        if (captions != null) {
            captions.setApplyEmbeddedStyles(false);
            captions.setApplyEmbeddedFontSizes(false);
            captions.setStyle(new CaptionStyleCompat(Color.WHITE, 0x8C000000, Color.TRANSPARENT,
                    CaptionStyleCompat.EDGE_TYPE_OUTLINE, 0xE6000000,
                    Typeface.create("sans-serif-medium", Typeface.NORMAL)));
            captions.setBottomPaddingFraction(0.04f);
            captions.addOnLayoutChangeListener((view, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
                if (right - left != oldRight - oldLeft || bottom - top != oldBottom - oldTop) {
                    captions.setFixedTextSize(TypedValue.COMPLEX_UNIT_PX, (bottom - top) * 0.05f);
                    updateCaptionBounds(osdVisible);
                }
            });
        }
        videoStage.addView(playerView, matchParent());

        // 2. Cinema 2-Column Audio / Radio Stage
        audioStage = new LinearLayout(this);
        audioStage.setOrientation(LinearLayout.HORIZONTAL);
        audioStage.setGravity(Gravity.CENTER);
        audioStage.setPadding(dp(64), dp(48), dp(64), dp(120));
        audioStage.setBackground(new GradientDrawable(
                GradientDrawable.Orientation.TL_BR,
                new int[]{Color.parseColor("#0C2B3D"), Color.parseColor("#13171F"), Color.parseColor("#090B0F")}
        ));
        audioStage.setVisibility(View.GONE);

        audioCoverView = new ImageView(this);
        audioCoverView.setScaleType(ImageView.ScaleType.CENTER_CROP);
        GradientDrawable coverFrame = new GradientDrawable();
        coverFrame.setCornerRadius(dp(14));
        coverFrame.setColor(Color.parseColor("#1B212C"));
        coverFrame.setStroke(dp(1), Color.parseColor("#2EFFFFFF"));
        audioCoverView.setBackground(coverFrame);
        audioCoverView.setClipToOutline(true);
        audioCoverView.setElevation(dp(16));
        LinearLayout.LayoutParams coverLp = new LinearLayout.LayoutParams(dp(220), dp(220));
        audioStage.addView(audioCoverView, coverLp);

        LinearLayout audioInfoCol = new LinearLayout(this);
        audioInfoCol.setOrientation(LinearLayout.VERTICAL);
        audioInfoCol.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams aiLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        aiLp.leftMargin = dp(32);

        audioBadgeView = new TextView(this);
        audioBadgeView.setText("AUDIO · PÓDCAST");
        audioBadgeView.setTextColor(Color.WHITE);
        audioBadgeView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        audioBadgeView.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        audioBadgeView.setLetterSpacing(0.1f);
        audioBadgeView.setPadding(dp(12), dp(5), dp(12), dp(5));
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setCornerRadius(dp(12));
        badgeBg.setColor(COLOR_LIVE_RED);
        audioBadgeView.setBackground(badgeBg);
        audioInfoCol.addView(audioBadgeView, wrapParams(0, 0, 0, dp(14)));

        audioTitleView = new TextView(this);
        audioTitleView.setTextColor(Color.WHITE);
        audioTitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 28);
        audioTitleView.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        audioTitleView.setMaxWidth(dp(460));
        audioTitleView.setMaxLines(2);
        audioTitleView.setEllipsize(TextUtils.TruncateAt.END);
        audioInfoCol.addView(audioTitleView, wrapParams(0, 0, 0, dp(8)));

        audioSubtitleView = new TextView(this);
        audioSubtitleView.setTextColor(Color.parseColor("#CCFFFFFF"));
        audioSubtitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        audioSubtitleView.setMaxWidth(dp(460));
        audioSubtitleView.setMaxLines(2);
        audioSubtitleView.setEllipsize(TextUtils.TruncateAt.END);
        audioInfoCol.addView(audioSubtitleView, wrapParams(0, 0, 0, dp(16)));

        audioStatusView = new TextView(this);
        audioStatusView.setText("Conectando audio…");
        audioStatusView.setTextColor(COLOR_CYAN);
        audioStatusView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        audioStatusView.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        audioInfoCol.addView(audioStatusView, wrapParams(0, 0, 0, 0));

        audioStage.addView(audioInfoCol, aiLp);
        videoStage.addView(audioStage, matchParent());

        loadingOverlay = new FrameLayout(this);
        loadingOverlay.setVisibility(View.GONE);
        loadingArtwork = new ImageView(this);
        loadingArtwork.setScaleType(ImageView.ScaleType.CENTER_CROP);
        loadingOverlay.addView(loadingArtwork, matchParent());
        View loadingScrim = new View(this);
        loadingScrim.setBackgroundColor(0xC4090C12);
        loadingOverlay.addView(loadingScrim, matchParent());

        LinearLayout loadingContent = new LinearLayout(this);
        loadingContent.setOrientation(LinearLayout.VERTICAL);
        loadingContent.setGravity(Gravity.CENTER);
        loadingContent.setPadding(dp(24), 0, dp(24), 0);
        ProgressBar spinner = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        spinner.setIndeterminate(true);
        spinner.setIndeterminateTintList(ColorStateList.valueOf(COLOR_CYAN));
        loadingContent.addView(spinner, new LinearLayout.LayoutParams(dp(132), dp(8)));
        loadingTitle = new TextView(this);
        loadingTitle.setTextColor(Color.WHITE);
        loadingTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 26);
        loadingTitle.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        loadingTitle.setGravity(Gravity.CENTER);
        loadingContent.addView(loadingTitle, wrapParams(0, dp(16), 0, dp(4)));
        loadingStatus = new TextView(this);
        loadingStatus.setTextColor(0xDDFFFFFF);
        loadingStatus.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        loadingStatus.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        loadingContent.addView(loadingStatus, wrapParams(0, 0, 0, 0));
        loadingOverlay.addView(loadingContent, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        videoStage.addView(loadingOverlay, matchParent());

        // 4. Fleeting Center Action HUD
        actionHud = new FrameLayout(this);
        GradientDrawable hudBg = new GradientDrawable();
        hudBg.setShape(GradientDrawable.OVAL);
        hudBg.setColor(Color.parseColor("#B80B0E14"));
        hudBg.setStroke(dp(1), Color.parseColor("#33FFFFFF"));
        actionHud.setBackground(hudBg);
        actionHud.setElevation(dp(12));
        actionHud.setVisibility(View.GONE);

        actionHudIcon = new ImageView(this);
        actionHudIcon.setScaleType(ImageView.ScaleType.FIT_CENTER);
        actionHudIcon.setColorFilter(Color.WHITE);
        actionHud.addView(actionHudIcon, new FrameLayout.LayoutParams(dp(32), dp(32), Gravity.CENTER));
        videoStage.addView(actionHud, new FrameLayout.LayoutParams(dp(76), dp(76), Gravity.CENTER));

        // 5. Cinema TV OSD Overlay
        osdContainer = new FrameLayout(this);
        osdContainer.setVisibility(View.GONE);
        osdContainer.setAlpha(0f);
        osdContainer.setClipChildren(false);
        osdContainer.setClipToPadding(false);

        // Top Multi-stop Scrim & Header (vertical so pausePanel spans full width below title/IMDb)
        LinearLayout topBar = new LinearLayout(this);
        topBarView = topBar;
        topBar.setOrientation(LinearLayout.VERTICAL);
        topBar.setPadding(dp(44), dp(28), dp(44), dp(48));
        GradientDrawable topScrim = new GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{Color.parseColor("#D9000000"), Color.parseColor("#55000000"), Color.parseColor("#00000000")}
        );
        topBar.setBackground(topScrim);

        LinearLayout topHeaderRow = new LinearLayout(this);
        topHeaderRow.setOrientation(LinearLayout.HORIZONTAL);
        topHeaderRow.setGravity(Gravity.CENTER_VERTICAL);

        if (!isTvMode) {
            btnPortraitBack = new CinemaIconButton(this, 36, 18, R.drawable.ic_player_back, Color.parseColor("#66000000"), 1.08f);
            btnPortraitBack.setContentDescription("Volver");
            btnPortraitBack.setVisibility(View.GONE);
            btnPortraitBack.setOnClickListener(v -> finishWithResult());
            topHeaderRow.addView(btnPortraitBack, iconGap(36, 8));
        }

        LinearLayout titleCol = new LinearLayout(this);
        titleCol.setOrientation(LinearLayout.VERTICAL);

        osdEyebrowView = new TextView(this);
        osdEyebrowView.setText(isLive ? "EN VIVO · OPEN RTV" : "OPEN RTV COLOMBIA");
        osdEyebrowView.setTextColor(COLOR_CYAN);
        osdEyebrowView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        osdEyebrowView.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        osdEyebrowView.setLetterSpacing(0.16f);
        titleCol.addView(osdEyebrowView, wrapParams(0, 0, 0, dp(3)));

        osdTitleView = new TextView(this);
        osdTitleView.setTextColor(Color.WHITE);
        osdTitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 25);
        osdTitleView.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        osdTitleView.setShadowLayer(8f, 0f, 2f, 0x99000000);
        osdTitleView.setSingleLine(true);
        osdTitleView.setEllipsize(TextUtils.TruncateAt.END);
        titleCol.addView(osdTitleView);

        osdSubtitleView = new TextView(this);
        osdSubtitleView.setTextColor(Color.parseColor("#CCFFFFFF"));
        osdSubtitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        osdSubtitleView.setShadowLayer(6f, 0f, 1f, 0x88000000);
        osdSubtitleView.setSingleLine(true);
        osdSubtitleView.setEllipsize(TextUtils.TruncateAt.END);
        titleCol.addView(osdSubtitleView, wrapParams(0, dp(2), 0, 0));

        topHeaderRow.addView(titleCol, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        // Right metadata cluster
        LinearLayout metaCluster = new LinearLayout(this);
        metaCluster.setOrientation(LinearLayout.HORIZONTAL);
        metaCluster.setGravity(Gravity.CENTER_VERTICAL);

        // Live pill with crisp white dot
        osdLiveBadge = new LinearLayout(this);
        osdLiveBadge.setOrientation(LinearLayout.HORIZONTAL);
        osdLiveBadge.setGravity(Gravity.CENTER_VERTICAL);
        osdLiveBadge.setPadding(dp(10), dp(4), dp(12), dp(4));
        GradientDrawable liveBg = new GradientDrawable();
        liveBg.setCornerRadius(dp(12));
        liveBg.setColor(COLOR_LIVE_RED);
        osdLiveBadge.setBackground(liveBg);

        View liveDot = new View(this);
        GradientDrawable dotBg = new GradientDrawable();
        dotBg.setShape(GradientDrawable.OVAL);
        dotBg.setColor(Color.WHITE);
        liveDot.setBackground(dotBg);
        LinearLayout.LayoutParams dotLp = new LinearLayout.LayoutParams(dp(6), dp(6));
        dotLp.rightMargin = dp(6);
        osdLiveBadge.addView(liveDot, dotLp);

        TextView liveText = new TextView(this);
        liveText.setText("EN VIVO");
        liveText.setTextColor(Color.WHITE);
        liveText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        liveText.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        liveText.setLetterSpacing(0.08f);
        osdLiveBadge.addView(liveText);
        osdLiveBadge.setVisibility(View.GONE);
        metaCluster.addView(osdLiveBadge, wrapParams(dp(14), 0, 0, 0));

        // 2-part IMDb pill matching catalog UI
        osdImdbBadge = new LinearLayout(this);
        osdImdbBadge.setOrientation(LinearLayout.HORIZONTAL);
        osdImdbBadge.setGravity(Gravity.CENTER_VERTICAL);
        GradientDrawable imdbContainerBg = new GradientDrawable();
        imdbContainerBg.setCornerRadius(dp(4));
        imdbContainerBg.setColor(Color.parseColor("#80000000"));
        imdbContainerBg.setStroke(dp(1), Color.parseColor("#33FFFFFF"));
        osdImdbBadge.setBackground(imdbContainerBg);
        osdImdbBadge.setClipToOutline(true);

        TextView imdbTag = new TextView(this);
        imdbTag.setText("IMDb");
        imdbTag.setTextColor(Color.parseColor("#111111"));
        imdbTag.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        imdbTag.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        imdbTag.setPadding(dp(7), dp(3), dp(7), dp(3));
        imdbTag.setBackgroundColor(COLOR_IMDB_YELLOW);
        osdImdbBadge.addView(imdbTag);

        osdImdbValView = new TextView(this);
        osdImdbValView.setTextColor(Color.WHITE);
        osdImdbValView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        osdImdbValView.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        osdImdbValView.setFontFeatureSettings("tnum");
        osdImdbValView.setPadding(dp(8), dp(3), dp(8), dp(3));
        osdImdbBadge.addView(osdImdbValView);

        if (!TextUtils.isEmpty(imdbRating)) {
            osdImdbValView.setText(imdbRating);
            osdImdbBadge.setVisibility(View.VISIBLE);
        } else {
            osdImdbBadge.setVisibility(View.GONE);
        }
        metaCluster.addView(osdImdbBadge, wrapParams(dp(14), 0, 0, 0));

        // Clean unboxed year / duration metadata
        osdMetaBadge = new TextView(this);
        osdMetaBadge.setTextColor(COLOR_MUTED_LIGHT);
        osdMetaBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        osdMetaBadge.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        osdMetaBadge.setFontFeatureSettings("tnum");
        osdMetaBadge.setShadowLayer(6f, 0f, 1f, 0x88000000);
        osdMetaBadge.setVisibility(View.GONE);
        titleCol.addView(osdMetaBadge, 2, wrapParams(0, dp(4), 0, 0));

        if (!isTvMode) {
            btnPortraitCast = new CinemaIconButton(this, 36, 18, R.drawable.ic_player_cast_tv, Color.parseColor("#66000000"), 1.08f);
            btnPortraitCast.setContentDescription("Transmitir a Chromecast o AirPlay");
            btnPortraitCast.setVisibility(View.GONE);
            btnPortraitCast.setOnClickListener(v -> openCastPicker());
            metaCluster.addView(btnPortraitCast, iconGap(36, 6));

            btnPortraitCc = new CinemaIconButton(this, 36, 18, R.drawable.ic_player_cc, Color.parseColor("#66000000"), 1.08f);
            btnPortraitCc.setContentDescription("Subtítulos");
            btnPortraitCc.setVisibility(View.GONE);
            btnPortraitCc.setOnClickListener(v -> showSubtitlePicker());
            metaCluster.addView(btnPortraitCc, iconGap(36, 6));

            if (supportsPip()) {
                btnPortraitPip = new CinemaIconButton(this, 36, 18, R.drawable.ic_player_pip, Color.parseColor("#66000000"), 1.08f);
                btnPortraitPip.setContentDescription("Imagen en imagen");
                btnPortraitPip.setVisibility(View.GONE);
                btnPortraitPip.setOnClickListener(v -> enterPipModeIfPossible());
                metaCluster.addView(btnPortraitPip, iconGap(36, 0));
            }
        }

        topHeaderRow.addView(metaCluster, wrapParams(dp(12), 0, 0, 0));
        topBar.addView(topHeaderRow, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        addPausePanel(topBar);
        osdContainer.addView(topBar, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP
        ));

        // Compact center playback controls shown only in Portrait mobile mode
        if (!isTvMode) {
            portraitCenterControls = new LinearLayout(this);
            portraitCenterControls.setOrientation(LinearLayout.HORIZONTAL);
            portraitCenterControls.setGravity(Gravity.CENTER);
            portraitCenterControls.setVisibility(View.GONE);

            btnPortraitRew = new CinemaIconButton(this, 42, 22, R.drawable.ic_player_replay_10, Color.parseColor("#88000000"), 1.1f);
            btnPortraitRew.setContentDescription("Retroceder 10 segundos");
            btnPortraitRew.setOnClickListener(v -> {
                cancelScrubbing(false);
                seekRelative(-SEEK_BUTTON_STEP_MS);
                flashActionHud(R.drawable.ic_player_replay_10);
                scheduleHideOsd();
            });
            portraitCenterControls.addView(btnPortraitRew, iconGap(42, 18));

            btnPortraitPlayPause = new CinemaIconButton(this, 54, 26, R.drawable.ic_player_pause, Color.parseColor("#E6009BDB"), 1.1f);
            btnPortraitPlayPause.setContentDescription("Reproducir o pausar");
            btnPortraitPlayPause.setOnClickListener(v -> {
                if (isScrubbing) commitScrubSeek();
                else {
                    togglePlayPause();
                    scheduleHideOsd();
                }
            });
            portraitCenterControls.addView(btnPortraitPlayPause, iconGap(54, 18));

            btnPortraitFwd = new CinemaIconButton(this, 42, 22, R.drawable.ic_player_forward_10, Color.parseColor("#88000000"), 1.1f);
            btnPortraitFwd.setContentDescription("Adelantar 10 segundos");
            btnPortraitFwd.setOnClickListener(v -> {
                cancelScrubbing(false);
                seekRelative(SEEK_BUTTON_STEP_MS);
                flashActionHud(R.drawable.ic_player_forward_10);
                scheduleHideOsd();
            });
            portraitCenterControls.addView(btnPortraitFwd, new LinearLayout.LayoutParams(dp(42), dp(42)));

            osdContainer.addView(portraitCenterControls, new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        }

        // Bottom Control Dock (3-stop tall cinema gradient)
        LinearLayout bottomBar = new LinearLayout(this);
        bottomBarView = bottomBar;
        bottomBar.setOrientation(LinearLayout.VERTICAL);
        bottomBar.setPadding(dp(44), dp(64), dp(44), dp(28));
        bottomBar.setClipChildren(false);
        bottomBar.setClipToPadding(false);
        bottomBar.setBackground(new GradientDrawable(
                GradientDrawable.Orientation.BOTTOM_TOP,
                new int[]{Color.parseColor("#F2080A0F"), Color.parseColor("#A8080A0F"), Color.parseColor("#00000000")}
        ));

        // Floating thumbnail preview track area above CinemaTimelineView
        previewTrackArea = new FrameLayout(this);
        previewTrackArea.setClipChildren(false);
        previewTrackArea.setClipToPadding(false);
        LinearLayout.LayoutParams ptaLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(156));
        ptaLp.bottomMargin = dp(2);

        previewCard = new LinearLayout(this);
        previewCard.setOrientation(LinearLayout.VERTICAL);
        previewCard.setGravity(Gravity.CENTER_HORIZONTAL);
        previewCard.setClipChildren(false);
        // Keep INVISIBLE (not GONE) so TextureView preserves its SurfaceTexture
        previewCard.setVisibility(View.INVISIBLE);

        FrameLayout thumbFrame = new FrameLayout(this);
        thumbFrameView = thumbFrame;
        GradientDrawable thumbBg = new GradientDrawable();
        thumbBg.setCornerRadius(dp(10));
        thumbBg.setColor(Color.parseColor("#0A0C10"));
        thumbBg.setStroke(dp(2), Color.parseColor("#66FFFFFF"));
        thumbFrame.setBackground(thumbBg);
        thumbFrame.setElevation(dp(12));
        thumbFrame.setClipToOutline(true);

        previewTextureView = new TextureView(this);
        thumbFrame.addView(previewTextureView, matchParent());

        previewAudioThumb = new ImageView(this);
        previewAudioThumb.setScaleType(ImageView.ScaleType.CENTER_CROP);
        previewAudioThumb.setVisibility(View.GONE);
        thumbFrame.addView(previewAudioThumb, matchParent());

        previewSpinner = new ProgressBar(this);
        previewSpinner.setIndeterminateTintList(ColorStateList.valueOf(COLOR_CYAN));
        previewSpinner.setVisibility(View.GONE);
        thumbFrame.addView(previewSpinner, new FrameLayout.LayoutParams(dp(26), dp(26), Gravity.CENTER));

        // Inside-frame bottom gradient overlay with timestamp + delta pill
        LinearLayout previewMetaBar = new LinearLayout(this);
        previewMetaBar.setOrientation(LinearLayout.HORIZONTAL);
        previewMetaBar.setGravity(Gravity.BOTTOM | Gravity.CENTER_VERTICAL);
        previewMetaBar.setPadding(dp(10), dp(14), dp(10), dp(8));
        previewMetaBar.setBackground(new GradientDrawable(
                GradientDrawable.Orientation.BOTTOM_TOP,
                new int[]{Color.parseColor("#D9000000"), Color.parseColor("#00000000")}
        ));

        previewTimeView = new TextView(this);
        previewTimeView.setText("00:00");
        previewTimeView.setTextColor(Color.WHITE);
        previewTimeView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        previewTimeView.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        previewTimeView.setFontFeatureSettings("tnum");
        previewTimeView.setShadowLayer(4f, 0f, 1f, 0xCC000000);
        previewMetaBar.addView(previewTimeView, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        previewDeltaView = new TextView(this);
        previewDeltaView.setText("+00:10");
        previewDeltaView.setTextColor(COLOR_CYAN);
        previewDeltaView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        previewDeltaView.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        previewDeltaView.setFontFeatureSettings("tnum");
        previewDeltaView.setPadding(dp(7), dp(2), dp(7), dp(2));
        GradientDrawable deltaBg = new GradientDrawable();
        deltaBg.setCornerRadius(dp(10));
        deltaBg.setColor(Color.parseColor("#99000000"));
        previewDeltaView.setBackground(deltaBg);
        previewMetaBar.addView(previewDeltaView, wrapParams(dp(6), 0, 0, 0));

        thumbFrame.addView(previewMetaBar, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, dp(44), Gravity.BOTTOM));

        // Crisp border overlay above TextureView so frame edges stay razor-sharp over bright scenes
        View thumbBorderOverlay = new View(this);
        GradientDrawable thumbBorder = new GradientDrawable();
        thumbBorder.setCornerRadius(dp(10));
        thumbBorder.setColor(Color.TRANSPARENT);
        thumbBorder.setStroke(dp(1), Color.parseColor("#66FFFFFF"));
        thumbBorderOverlay.setBackground(thumbBorder);
        thumbFrame.addView(thumbBorderOverlay, matchParent());

        previewCard.addView(thumbFrame, new LinearLayout.LayoutParams(dp(228), dp(128)));

        PointerTriangleView pointer = new PointerTriangleView(this, Color.parseColor("#CCFFFFFF"));
        LinearLayout.LayoutParams ptrLp = new LinearLayout.LayoutParams(dp(10), dp(5));
        ptrLp.topMargin = dp(4);
        previewCard.addView(pointer, ptrLp);

        previewTrackArea.addView(previewCard, new FrameLayout.LayoutParams(
                dp(228), FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.START));
        bottomBar.addView(previewTrackArea, ptaLp);

        // Custom Cinema Timeline Bar
        cinemaTimeline = new CinemaTimelineView(this);
        cinemaTimeline.setOnFocusChangeListener((v, hasFocus) -> {
            updateTimelineHint(hasFocus);
        });
        cinemaTimeline.setOnTimelineSeekListener((fraction, finished) -> {
            if (player == null || isLive || player.getDuration() <= 0) return;
            long dur = player.getDuration();
            if (!isScrubbing) {
                isScrubbing = true;
                scrubOriginMs = Math.max(0L, player.getCurrentPosition());
                wasPlayingBeforeScrub = player.isPlaying();
                player.pause();
                pendingPreviewSeekOnReady = true;
                ensurePreviewPlayerReady();
            }
            scrubTargetMs = Math.max(0L, Math.min(dur, (long) (fraction * dur)));
            showOsd(false);
            handler.removeCallbacks(hideOsdTask);
            updateScrubUI(dur, finished);
            if (finished) {
                commitScrubSeek();
            }
        });
        LinearLayout.LayoutParams ctlLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(36));
        bottomBar.addView(cinemaTimeline, ctlLp);

        // Time & Whisper-Hint Row
        timeInfoRow = new LinearLayout(this);
        timeInfoRow.setOrientation(LinearLayout.HORIZONTAL);
        timeInfoRow.setGravity(Gravity.CENTER_VERTICAL);
        timeInfoRow.setPadding(dp(12), 0, dp(12), 0);
        LinearLayout.LayoutParams tirLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        tirLp.bottomMargin = dp(14);

        timeCurrentView = new TextView(this);
        timeCurrentView.setText("00:00");
        timeCurrentView.setTextColor(Color.WHITE);
        timeCurrentView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        timeCurrentView.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        timeCurrentView.setFontFeatureSettings("tnum");
        timeInfoRow.addView(timeCurrentView);

        timelineHintView = new TextView(this);
        timelineHintView.setText("◀ ▶ Desliza para buscar escena");
        timelineHintView.setTextColor(Color.parseColor("#88FFFFFF"));
        timelineHintView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        timelineHintView.setGravity(Gravity.CENTER);
        timelineHintView.setVisibility(View.INVISIBLE);
        timeInfoRow.addView(timelineHintView, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        timeTotalView = new TextView(this);
        timeTotalView.setText("00:00");
        timeTotalView.setTextColor(COLOR_MUTED_LIGHT);
        timeTotalView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        timeTotalView.setTypeface(Typeface.create("sans-serif", Typeface.NORMAL));
        timeTotalView.setFontFeatureSettings("tnum");
        timeInfoRow.addView(timeTotalView);

        if (!isTvMode && !"audio".equalsIgnoreCase(mediaType)) {
            btnPortraitFullscreen = new CinemaIconButton(this, 34, 18, R.drawable.ic_player_rotate, Color.parseColor("#55000000"), 1.08f);
            btnPortraitFullscreen.setContentDescription("Pantalla completa");
            btnPortraitFullscreen.setVisibility(View.GONE);
            btnPortraitFullscreen.setOnClickListener(v -> toggleMobileOrientation());
            LinearLayout.LayoutParams fsLp = new LinearLayout.LayoutParams(dp(34), dp(34));
            fsLp.leftMargin = dp(10);
            timeInfoRow.addView(btnPortraitFullscreen, fsLp);
        }

        bottomBar.addView(timeInfoRow, tirLp);

        // Transport & Actions Row (100% vector icons, zero emojis)
        controlsRow = new LinearLayout(this);
        controlsRow.setOrientation(LinearLayout.HORIZONTAL);
        controlsRow.setGravity(Gravity.CENTER_VERTICAL);
        controlsRow.setClipChildren(false);
        controlsRow.setClipToPadding(false);

        btnPrev = new CinemaIconButton(this, 42, 20, R.drawable.ic_player_prev, Color.parseColor("#2BFFFFFF"), 1.14f);
        btnPrev.setContentDescription("Anterior");
        btnPrev.setOnClickListener(v -> {
            if (playlistIndex > 0) playPlaylistItem(playlistIndex - 1, 0L);
        });
        controlsRow.addView(btnPrev, iconGap(42, 10));

        btnRew = new CinemaIconButton(this, 44, 22, R.drawable.ic_player_replay_10, Color.parseColor("#2BFFFFFF"), 1.14f);
        btnRew.setContentDescription("Retroceder 10 segundos");
        btnRew.setOnClickListener(v -> {
            cancelScrubbing(false);
            seekRelative(-SEEK_BUTTON_STEP_MS);
            flashActionHud(R.drawable.ic_player_replay_10);
            scheduleHideOsd();
        });
        controlsRow.addView(btnRew, iconGap(44, 12));

        btnPlayPause = new CinemaIconButton(this, 52, 26, R.drawable.ic_player_pause, Color.parseColor("#E6009BDB"), 1.14f);
        btnPlayPause.setContentDescription("Reproducir o pausar");
        btnPlayPause.setOnClickListener(v -> {
            if (isScrubbing) {
                commitScrubSeek();
            } else {
                togglePlayPause();
                scheduleHideOsd();
            }
        });
        controlsRow.addView(btnPlayPause, iconGap(52, 12));

        btnFwd = new CinemaIconButton(this, 44, 22, R.drawable.ic_player_forward_10, Color.parseColor("#2BFFFFFF"), 1.14f);
        btnFwd.setContentDescription("Adelantar 10 segundos");
        btnFwd.setOnClickListener(v -> {
            cancelScrubbing(false);
            seekRelative(SEEK_BUTTON_STEP_MS);
            flashActionHud(R.drawable.ic_player_forward_10);
            scheduleHideOsd();
        });
        controlsRow.addView(btnFwd, iconGap(44, 10));

        btnNext = new CinemaIconButton(this, 42, 20, R.drawable.ic_player_next, Color.parseColor("#2BFFFFFF"), 1.14f);
        btnNext.setContentDescription("Siguiente");
        btnNext.setOnClickListener(v -> {
            if (playlistIndex + 1 < playlist.size()) playPlaylistItem(playlistIndex + 1, 0L);
        });
        controlsRow.addView(btnNext, iconGap(42, 10));

        View spacer = new View(this);
        controlsRow.addView(spacer, new LinearLayout.LayoutParams(0, 1, 1f));

        LinearLayout actionsGroup = new LinearLayout(this);
        actionsGroup.setOrientation(LinearLayout.HORIZONTAL);
        actionsGroup.setGravity(Gravity.CENTER_VERTICAL);
        actionsGroup.setClipChildren(false);
        actionsGroup.setClipToPadding(false);

        String castBtnLabel = castList.isEmpty() ? "Información" : "Reparto";
        btnCast = new CinemaPillButton(this, R.drawable.ic_player_cast, castBtnLabel, false);
        btnCast.setVisibility((castList.isEmpty() && TextUtils.isEmpty(mainSynopsis)) ? View.GONE : View.VISIBLE);
        btnCast.setOnClickListener(v -> openCastOverlay());
        actionsGroup.addView(btnCast, pillGap(10));

        btnWatchParty = new CinemaPillButton(this, R.drawable.ic_player_cast, "Amigos", false);
        btnWatchParty.setOnClickListener(v -> openWatchPartyDialog());
        actionsGroup.addView(btnWatchParty, pillGap(isTvMode ? 8 : 10));

        if (commentsEnabled) {
            btnComments = new CinemaPillButton(this, R.drawable.ic_player_comments, "Comentarios", false);
            btnComments.setOnClickListener(view -> openDiscussion());
            actionsGroup.addView(btnComments, pillGap(isTvMode ? 8 : 10));
        }

        btnCc = new CinemaPillButton(this, R.drawable.ic_player_cc, "Subtítulos", false);
        btnCc.setVisibility(View.GONE);
        btnCc.setOnClickListener(v -> showSubtitlePicker());
        actionsGroup.addView(btnCc, pillGap(10));

        if (!isTvMode) {
            btnLandscapeCast = new CinemaIconButton(this, 42, 20, R.drawable.ic_player_cast_tv, Color.parseColor("#2BFFFFFF"), 1.12f);
            btnLandscapeCast.setContentDescription("Transmitir a Chromecast o AirPlay");
            btnLandscapeCast.setOnClickListener(v -> openCastPicker());
            actionsGroup.addView(btnLandscapeCast, iconGap(42, 10));
        }

        if (!isTvMode && supportsPip()) {
            btnPip = new CinemaIconButton(this, 42, 20, R.drawable.ic_player_pip, Color.parseColor("#2BFFFFFF"), 1.12f);
            btnPip.setContentDescription("Imagen en imagen");
            btnPip.setOnClickListener(v -> enterPipModeIfPossible());
            actionsGroup.addView(btnPip, iconGap(42, 10));
        }

        if (!isTvMode && !"audio".equalsIgnoreCase(mediaType)) {
            btnRotate = new CinemaIconButton(this, 42, 20, R.drawable.ic_player_rotate, Color.parseColor("#2BFFFFFF"), 1.12f);
            btnRotate.setContentDescription("Rotar pantalla");
            btnRotate.setOnClickListener(v -> toggleMobileOrientation());
            actionsGroup.addView(btnRotate, iconGap(42, 10));
        }

        btnExit = new CinemaPillButton(this, R.drawable.ic_player_back,
                itemId.startsWith("trailer:") ? "Volver al título" : "Salir", false);
        btnExit.setOnClickListener(v -> finishWithResult());
        actionsGroup.addView(btnExit, wrapParams(0, 0, 0, 0));

        controlsRow.addView(actionsGroup, wrapParams(0, 0, 0, 0));
        controlsScroll = new HorizontalScrollView(this);
        controlsScroll.setHorizontalScrollBarEnabled(false);
        controlsScroll.setFillViewport(true);
        controlsScroll.setClipChildren(false);
        controlsScroll.setClipToPadding(false);
        controlsScroll.addView(controlsRow, new HorizontalScrollView.LayoutParams(
                HorizontalScrollView.LayoutParams.MATCH_PARENT, HorizontalScrollView.LayoutParams.WRAP_CONTENT));
        bottomBar.addView(controlsScroll, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        osdContainer.addView(bottomBar, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM
        ));

        videoStage.addView(osdContainer, matchParent());

        // Floating Watch Party status HUD (only visible when connected to a room)
        partyHudBar = new LinearLayout(this);
        partyHudBar.setOrientation(LinearLayout.HORIZONTAL);
        partyHudBar.setGravity(Gravity.CENTER_VERTICAL);
        partyHudBar.setPadding(dp(12), dp(6), dp(8), dp(6));
        partyHudBar.setVisibility(View.GONE);
        GradientDrawable partyHudBg = new GradientDrawable();
        partyHudBg.setColor(Color.parseColor("#CC0A1826"));
        partyHudBg.setCornerRadius(dp(999));
        partyHudBg.setStroke(dp(1), Color.parseColor("#662EE6A6"));
        partyHudBar.setBackground(partyHudBg);
        partyHudLabel = new TextView(this);
        partyHudLabel.setTextColor(Color.parseColor("#E6FFF6"));
        partyHudLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        partyHudLabel.setTypeface(Typeface.DEFAULT_BOLD);
        partyHudLabel.setSingleLine(true);
        partyHudLabel.setEllipsize(TextUtils.TruncateAt.END);
        partyHudLabel.setMaxWidth(dp(230));
        partyHudLabel.setOnClickListener(v -> openWatchPartyDialog());
        partyHudBar.addView(partyHudLabel, wrapParams(0, 0, dp(8), 0));
        partyHudMicBtn = new CinemaIconButton(this, 32, 16, R.drawable.ic_party_mic_off, Color.parseColor("#2BFFFFFF"), 1.08f);
        partyHudMicBtn.setContentDescription("Activar o silenciar micrófono");
        partyHudMicBtn.setOnClickListener(v -> {
            if (watchPartyController != null) watchPartyController.toggleMic();
        });
        partyHudBar.addView(partyHudMicBtn, new LinearLayout.LayoutParams(dp(32), dp(32)));
        if (isTvMode) {
            partyHudBar.setAlpha(0.86f);
            partyHudBar.setFocusable(false);
            partyHudBar.setDescendantFocusability(ViewGroup.FOCUS_BLOCK_DESCENDANTS);
            partyHudLabel.setFocusable(false);
            partyHudLabel.setClickable(false);
            partyHudMicBtn.setFocusable(false);
            partyHudMicBtn.setFocusableInTouchMode(false);
        }
        FrameLayout.LayoutParams hudLp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP | Gravity.END);
        hudLp.topMargin = dp(isTvMode ? 24 : 58);
        hudLp.rightMargin = dp(isTvMode ? 28 : 16);
        videoStage.addView(partyHudBar, hudLp);

        // 6. Floating Bottom-Right Auto-Next Episode Card
        nextOverlay = new FrameLayout(this);
        nextOverlay.setVisibility(View.GONE);
        nextOverlay.setClipChildren(false);
        nextOverlay.setClipToPadding(false);

        LinearLayout nextCard = new LinearLayout(this);
        nextCard.setOrientation(LinearLayout.VERTICAL);
        nextCard.setPadding(dp(18), dp(16), dp(18), dp(16));
        nextCard.setClipChildren(false);
        nextCard.setClipToPadding(false);
        GradientDrawable nextBg = new GradientDrawable();
        nextBg.setCornerRadius(dp(14));
        nextBg.setColor(Color.parseColor("#F010141C"));
        nextBg.setStroke(dp(1), Color.parseColor("#33FFFFFF"));
        nextCard.setBackground(nextBg);
        nextCard.setElevation(dp(16));

        LinearLayout nextTopRow = new LinearLayout(this);
        nextTopRow.setOrientation(LinearLayout.HORIZONTAL);
        nextTopRow.setGravity(Gravity.CENTER_VERTICAL);

        nextThumbView = new ImageView(this);
        nextThumbView.setScaleType(ImageView.ScaleType.CENTER_CROP);
        GradientDrawable nextThumbBg = new GradientDrawable();
        nextThumbBg.setCornerRadius(dp(8));
        nextThumbBg.setColor(Color.parseColor("#1A2230"));
        nextThumbView.setBackground(nextThumbBg);
        nextThumbView.setClipToOutline(true);
        LinearLayout.LayoutParams thumbLp = new LinearLayout.LayoutParams(dp(112), dp(63));
        thumbLp.rightMargin = dp(14);
        nextTopRow.addView(nextThumbView, thumbLp);

        LinearLayout nextInfoCol = new LinearLayout(this);
        nextInfoCol.setOrientation(LinearLayout.VERTICAL);

        TextView nextLabel = new TextView(this);
        nextLabel.setText("SIGUIENTE EPISODIO");
        nextLabel.setTextColor(COLOR_CYAN);
        nextLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        nextLabel.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        nextLabel.setLetterSpacing(0.14f);
        nextInfoCol.addView(nextLabel, wrapParams(0, 0, 0, dp(4)));

        nextTitleView = new TextView(this);
        nextTitleView.setTextColor(Color.WHITE);
        nextTitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
        nextTitleView.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        nextTitleView.setMaxLines(2);
        nextTitleView.setEllipsize(TextUtils.TruncateAt.END);
        nextInfoCol.addView(nextTitleView, wrapParams(0, 0, 0, dp(5)));

        nextCountdownView = new TextView(this);
        nextCountdownView.setTextColor(Color.parseColor("#D4DAE6"));
        nextCountdownView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        nextCountdownView.setFontFeatureSettings("tnum");
        nextInfoCol.addView(nextCountdownView, wrapParams(0, 0, 0, 0));

        nextTopRow.addView(nextInfoCol, new LinearLayout.LayoutParams(
                0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        nextCard.addView(nextTopRow, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        nextProgressBar = new NextEpProgressBar(this);
        LinearLayout.LayoutParams trackLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(4));
        trackLp.topMargin = dp(14);
        trackLp.bottomMargin = dp(14);
        nextCard.addView(nextProgressBar, trackLp);

        LinearLayout nextBtns = new LinearLayout(this);
        nextBtns.setOrientation(LinearLayout.HORIZONTAL);
        nextBtns.setClipChildren(false);
        nextBtns.setClipToPadding(false);

        btnNextPlayNow = new CinemaPillButton(this, R.drawable.ic_player_play, "Reproducir ahora", true);
        btnNextPlayNow.setOnClickListener(v -> {
            handler.removeCallbacks(nextCountdownTask);
            cancelNextProgressAnim();
            playPlaylistItem(playlistIndex + 1, 0L);
        });
        nextBtns.addView(btnNextPlayNow, pillGap(10));

        btnNextCancel = new CinemaPillButton(this, R.drawable.ic_player_back, "Cancelar", false);
        btnNextCancel.setOnClickListener(v -> dismissNextEpisodePrompt());
        nextBtns.addView(btnNextCancel, wrapParams(0, 0, 0, 0));
        nextCard.addView(nextBtns);

        FrameLayout.LayoutParams ncLp = new FrameLayout.LayoutParams(
                dp(440), FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.END);
        ncLp.setMargins(dp(32), dp(32), dp(32), dp(32));
        nextCardLayoutParams = ncLp;
        nextOverlay.addView(nextCard, ncLp);
        videoStage.addView(nextOverlay, matchParent());

        // 7. Centered Frosted Glass Error Card
        errorOverlay = new FrameLayout(this);
        errorOverlay.setBackgroundColor(Color.parseColor("#CC07090D"));
        errorOverlay.setVisibility(View.GONE);
        errorOverlay.setClipChildren(false);

        LinearLayout errCard = new LinearLayout(this);
        errCard.setOrientation(LinearLayout.VERTICAL);
        errCard.setGravity(Gravity.CENTER_HORIZONTAL);
        errCard.setPadding(dp(32), dp(28), dp(32), dp(28));
        errCard.setClipChildren(false);
        errCard.setClipToPadding(false);
        GradientDrawable errBg = new GradientDrawable();
        errBg.setCornerRadius(dp(16));
        errBg.setColor(Color.parseColor("#F2141822"));
        errBg.setStroke(dp(1), COLOR_GLASS_BORDER);
        errCard.setBackground(errBg);
        errCard.setElevation(dp(16));

        TextView errTitle = new TextView(this);
        errTitle.setText("No se pudo reproducir el contenido");
        errTitle.setTextColor(Color.WHITE);
        errTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
        errTitle.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        errTitle.setGravity(Gravity.CENTER);
        errCard.addView(errTitle, wrapParams(0, 0, 0, dp(10)));

        errorMsgView = new TextView(this);
        errorMsgView.setTextColor(COLOR_MUTED_LIGHT);
        errorMsgView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        errorMsgView.setGravity(Gravity.CENTER);
        errorMsgView.setLineSpacing(dp(2), 1.0f);
        errCard.addView(errorMsgView, wrapParams(0, 0, 0, dp(22)));

        LinearLayout errBtns = new LinearLayout(this);
        errBtns.setOrientation(LinearLayout.HORIZONTAL);
        errBtns.setClipChildren(false);
        errBtns.setClipToPadding(false);

        btnRetry = new CinemaPillButton(this, R.drawable.ic_player_retry, "Reintentar", true);
        btnRetry.setOnClickListener(v -> {
            errorOverlay.setVisibility(View.GONE);
            startCurrentItem(lastKnownPositionMs);
        });
        errBtns.addView(btnRetry, pillGap(12));

        btnErrorBack = new CinemaPillButton(this, R.drawable.ic_player_back, "Volver", false);
        btnErrorBack.setOnClickListener(v -> finishWithResult());
        errBtns.addView(btnErrorBack, wrapParams(0, 0, 0, 0));
        errCard.addView(errBtns);

        errorOverlay.addView(errCard, new FrameLayout.LayoutParams(
                dp(460), FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        videoStage.addView(errorOverlay, matchParent());

        // Active Chromecast / AirPlay casting overlay inside videoStage
        if (!isTvMode) {
            buildCastingOverlay();
            videoStage.addView(castingOverlay, matchParent());
        }

        // Portrait below-video info & comments panel (YouTube/Netflix mobile pattern)
        if (!isTvMode) {
            buildPortraitBelowPanel();
            contentColumn.addView(portraitBelowPanel, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f));
        }

        // 8. Bottom-Docked Cast & Artist Detail Drawer
        castOverlay = new LinearLayout(this);
        castOverlay.setOrientation(LinearLayout.VERTICAL);
        castOverlay.setGravity(Gravity.BOTTOM);
        castOverlay.setPadding(dp(44), dp(36), dp(44), dp(18));
        castOverlay.setMinimumHeight(dp(320));
        castOverlay.setClipChildren(false);
        castOverlay.setClipToPadding(false);
        castOverlay.setBackground(new GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{Color.parseColor("#00080A0F"), Color.parseColor("#C2080A0F"), Color.parseColor("#F00A0D14")}
        ));
        castOverlay.setVisibility(View.GONE);

        // --- View 1: Cast List Container ---
        castListContainer = new LinearLayout(this);
        castListContainer.setOrientation(LinearLayout.VERTICAL);
        castListContainer.setClipChildren(false);
        castListContainer.setClipToPadding(false);

        LinearLayout castHeader = new LinearLayout(this);
        castHeader.setOrientation(LinearLayout.HORIZONTAL);
        castHeader.setGravity(Gravity.CENTER_VERTICAL);
        castHeader.setClipChildren(false);
        castHeader.setClipToPadding(false);

        LinearLayout castTitleCol = new LinearLayout(this);
        castTitleCol.setOrientation(LinearLayout.VERTICAL);

        TextView castKicker = new TextView(this);
        castKicker.setText(castList.isEmpty() ? "SINOPSIS E INFORMACIÓN" : "REPARTO Y EQUIPO");
        castKicker.setTextColor(COLOR_GOLD);
        castKicker.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        castKicker.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        castKicker.setLetterSpacing(0.14f);
        castTitleCol.addView(castKicker);

        TextView castTitle = new TextView(this);
        String cMeta = mainTitle + (TextUtils.isEmpty(metaYear) ? "" : " (" + metaYear + ")");
        castTitle.setText(cMeta);
        castTitle.setTextColor(Color.WHITE);
        castTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        castTitle.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        castTitle.setSingleLine(true);
        castTitle.setEllipsize(TextUtils.TruncateAt.END);
        castTitleCol.addView(castTitle, wrapParams(0, dp(2), 0, 0));

        if (!TextUtils.isEmpty(imdbRating) || !TextUtils.isEmpty(metaAwards)) {
            TextView castSub = new TextView(this);
            StringBuilder sb = new StringBuilder();
            if (!TextUtils.isEmpty(imdbRating)) sb.append("IMDb ").append(imdbRating).append("/10");
            if (!TextUtils.isEmpty(metaAwards)) {
                if (sb.length() > 0) sb.append("  ·  ");
                sb.append(metaAwards);
            }
            castSub.setText(sb.toString());
            castSub.setTextColor(COLOR_GOLD);
            castSub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
            castSub.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
            castSub.setSingleLine(true);
            castSub.setEllipsize(TextUtils.TruncateAt.END);
            castTitleCol.addView(castSub, wrapParams(0, dp(3), 0, 0));
        }

        castHeader.addView(castTitleCol, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));
        btnCastClose = new CinemaPillButton(this, R.drawable.ic_player_back, "Cerrar", false);
        btnCastClose.setId(View.generateViewId());
        btnCastClose.setOnClickListener(v -> closeCastOverlay());
        castHeader.addView(btnCastClose);
        LinearLayout.LayoutParams chLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        chLp.bottomMargin = dp(12);
        castListContainer.addView(castHeader, chLp);

        HorizontalScrollView hsv = new HorizontalScrollView(this);
        hsv.setHorizontalScrollBarEnabled(false);
        hsv.setClipChildren(false);
        hsv.setClipToPadding(false);

        LinearLayout castRow = new LinearLayout(this);
        castRow.setOrientation(LinearLayout.HORIZONTAL);
        castRow.setPadding(dp(4), dp(6), dp(4), dp(8));
        castRow.setClipChildren(false);
        castRow.setClipToPadding(false);

        firstCastCardView = null;
        if (castList.isEmpty()) {
            LinearLayout synCard = new LinearLayout(this);
            synCard.setOrientation(LinearLayout.VERTICAL);
            synCard.setPadding(dp(20), dp(16), dp(20), dp(16));
            GradientDrawable synBg = new GradientDrawable();
            synBg.setCornerRadius(dp(12));
            synBg.setColor(Color.parseColor("#E6141922"));
            synBg.setStroke(dp(1), Color.parseColor("#2EFFFFFF"));
            synCard.setBackground(synBg);
            TextView synView = new TextView(this);
            synView.setText(!TextUtils.isEmpty(mainSynopsis) ? mainSynopsis : "Sin información adicional disponible.");
            synView.setTextColor(Color.parseColor("#E4E8F0"));
            synView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
            synView.setLineSpacing(dp(3), 1.0f);
            synView.setMaxLines(5);
            synView.setEllipsize(TextUtils.TruncateAt.END);
            synCard.addView(synView);
            castListContainer.addView(synCard, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        } else {
            for (int i = 0; i < castList.size(); i++) {
                final CastEntry ce = castList.get(i);
                final LinearLayout card = new LinearLayout(this);
                card.setOrientation(LinearLayout.VERTICAL);
                card.setGravity(Gravity.CENTER_HORIZONTAL);
                card.setPadding(dp(12), dp(12), dp(12), dp(12));
                card.setFocusable(true);
                card.setClickable(true);
                card.setNextFocusUpId(btnCastClose.getId());

                GradientDrawable cardBg = new GradientDrawable();
                cardBg.setCornerRadius(dp(12));
                cardBg.setColor(Color.parseColor("#D9181D26"));
                cardBg.setStroke(dp(1), Color.parseColor("#2EFFFFFF"));
                card.setBackground(cardBg);

                card.setOnFocusChangeListener((v, hasFocus) -> {
                    if (hasFocus) {
                        cardBg.setColor(Color.parseColor("#F0222A38"));
                        cardBg.setStroke(dp(2), Color.WHITE);
                        v.animate().scaleX(1.04f).scaleY(1.04f).translationZ(dp(8)).setDuration(120).start();
                    } else {
                        cardBg.setColor(Color.parseColor("#D9181D26"));
                        cardBg.setStroke(dp(1), Color.parseColor("#2EFFFFFF"));
                        v.animate().scaleX(1f).scaleY(1f).translationZ(0f).setDuration(120).start();
                    }
                });
                card.setOnClickListener(v -> showActorDetail(ce, card));

                FrameLayout avatarWrap = new FrameLayout(this);
                GradientDrawable circle = new GradientDrawable();
                circle.setShape(GradientDrawable.OVAL);
                circle.setColor(Color.parseColor("#253042"));
                circle.setStroke(dp(1), Color.parseColor("#33FFFFFF"));
                avatarWrap.setBackground(circle);
                avatarWrap.setClipToOutline(true);

                TextView initialsView = new TextView(this);
                initialsView.setText(getInitials(ce.name));
                initialsView.setTextColor(Color.parseColor("#CCFFFFFF"));
                initialsView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 20);
                initialsView.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
                initialsView.setGravity(Gravity.CENTER);
                avatarWrap.addView(initialsView, matchParent());

                ImageView avatar = new ImageView(this);
                avatar.setScaleType(ImageView.ScaleType.CENTER_CROP);
                avatar.setVisibility(View.INVISIBLE);
                avatarWrap.addView(avatar, matchParent());
                ce.cardAvatarView = avatar;
                ce.cardInitialsView = initialsView;

                LinearLayout.LayoutParams avLp = new LinearLayout.LayoutParams(dp(70), dp(70));
                avLp.bottomMargin = dp(8);
                card.addView(avatarWrap, avLp);
                // Defer avatar network fetches until user opens Reparto so playback starts instantly

                TextView nameView = new TextView(this);
                nameView.setText(ce.name);
                nameView.setTextColor(Color.WHITE);
                nameView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
                nameView.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
                nameView.setGravity(Gravity.CENTER);
                nameView.setMaxLines(2);
                nameView.setEllipsize(TextUtils.TruncateAt.END);
                card.addView(nameView);

                TextView roleView = new TextView(this);
                roleView.setText(ce.role.toUpperCase(Locale.US));
                roleView.setTextColor("Dirección".equalsIgnoreCase(ce.role) ? COLOR_CYAN : COLOR_GOLD);
                roleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
                roleView.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
                roleView.setLetterSpacing(0.06f);
                card.addView(roleView, wrapParams(0, dp(3), 0, dp(4)));

                if (!TextUtils.isEmpty(ce.bio)) {
                    TextView bioView = new TextView(this);
                    bioView.setText(ce.bio);
                    bioView.setTextColor(COLOR_MUTED_LIGHT);
                    bioView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
                    bioView.setGravity(Gravity.CENTER);
                    bioView.setMaxLines(2);
                    bioView.setLineSpacing(dp(1), 1.0f);
                    bioView.setEllipsize(TextUtils.TruncateAt.END);
                    card.addView(bioView);
                }

                LinearLayout.LayoutParams cLp = new LinearLayout.LayoutParams(dp(152), dp(188));
                cLp.rightMargin = dp(12);
                castRow.addView(card, cLp);
                if (i == 0) firstCastCardView = card;
            }
            hsv.addView(castRow);
            castListContainer.addView(hsv, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

            TextView castHint = new TextView(this);
            castHint.setText("OK sobre una persona para ver su biografía");
            castHint.setTextColor(Color.parseColor("#88FFFFFF"));
            castHint.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
            castListContainer.addView(castHint, wrapParams(dp(4), dp(6), 0, 0));
        }

        castOverlay.addView(castListContainer, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        // --- View 2: Artist Detail Container (shown on clicking any cast card) ---
        actorDetailContainer = new LinearLayout(this);
        actorDetailContainer.setOrientation(LinearLayout.VERTICAL);
        actorDetailContainer.setClipChildren(false);
        actorDetailContainer.setClipToPadding(false);
        actorDetailContainer.setVisibility(View.GONE);

        LinearLayout detailHeader = new LinearLayout(this);
        detailHeader.setOrientation(LinearLayout.HORIZONTAL);
        detailHeader.setGravity(Gravity.CENTER_VERTICAL);
        detailHeader.setClipChildren(false);
        detailHeader.setClipToPadding(false);

        TextView detailKicker = new TextView(this);
        detailKicker.setText("FICHA DE ARTISTA");
        detailKicker.setTextColor(COLOR_CYAN);
        detailKicker.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        detailKicker.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        detailKicker.setLetterSpacing(0.14f);
        detailHeader.addView(detailKicker, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        btnActorBack = new CinemaPillButton(this, R.drawable.ic_player_back, "Volver al reparto", true);
        btnActorBack.setOnClickListener(v -> showCastListView());
        detailHeader.addView(btnActorBack, pillGap(10));

        btnActorClose = new CinemaPillButton(this, R.drawable.ic_player_back, "Cerrar", false);
        btnActorClose.setOnClickListener(v -> closeCastOverlay());
        detailHeader.addView(btnActorClose);

        LinearLayout.LayoutParams dhLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        dhLp.bottomMargin = dp(18);
        actorDetailContainer.addView(detailHeader, dhLp);

        LinearLayout detailBody = new LinearLayout(this);
        detailBody.setOrientation(LinearLayout.HORIZONTAL);
        detailBody.setGravity(Gravity.CENTER_VERTICAL);
        detailBody.setPadding(dp(20), dp(18), dp(24), dp(18));
        GradientDrawable detailCardBg = new GradientDrawable();
        detailCardBg.setCornerRadius(dp(14));
        detailCardBg.setColor(Color.parseColor("#E6141922"));
        detailCardBg.setStroke(dp(1), Color.parseColor("#2EFFFFFF"));
        detailBody.setBackground(detailCardBg);

        FrameLayout detailAvatarWrap = new FrameLayout(this);
        GradientDrawable dCircle = new GradientDrawable();
        dCircle.setShape(GradientDrawable.OVAL);
        dCircle.setColor(Color.parseColor("#253042"));
        dCircle.setStroke(dp(2), Color.parseColor("#44FFFFFF"));
        detailAvatarWrap.setBackground(dCircle);
        detailAvatarWrap.setClipToOutline(true);

        actorDetailInitials = new TextView(this);
        actorDetailInitials.setTextColor(Color.parseColor("#DDFFFFFF"));
        actorDetailInitials.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30);
        actorDetailInitials.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        actorDetailInitials.setGravity(Gravity.CENTER);
        detailAvatarWrap.addView(actorDetailInitials, matchParent());

        actorDetailAvatar = new ImageView(this);
        actorDetailAvatar.setScaleType(ImageView.ScaleType.CENTER_CROP);
        actorDetailAvatar.setVisibility(View.INVISIBLE);
        detailAvatarWrap.addView(actorDetailAvatar, matchParent());

        detailBody.addView(detailAvatarWrap, new LinearLayout.LayoutParams(dp(108), dp(108)));

        LinearLayout detailTextCol = new LinearLayout(this);
        detailTextCol.setOrientation(LinearLayout.VERTICAL);
        LinearLayout.LayoutParams dtcLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        dtcLp.leftMargin = dp(24);

        LinearLayout nameRoleRow = new LinearLayout(this);
        nameRoleRow.setOrientation(LinearLayout.HORIZONTAL);
        nameRoleRow.setGravity(Gravity.CENTER_VERTICAL);

        actorDetailName = new TextView(this);
        actorDetailName.setTextColor(Color.WHITE);
        actorDetailName.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        actorDetailName.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        actorDetailName.setSingleLine(true);
        actorDetailName.setEllipsize(TextUtils.TruncateAt.END);
        nameRoleRow.addView(actorDetailName);

        actorDetailRole = new TextView(this);
        actorDetailRole.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        actorDetailRole.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        actorDetailRole.setLetterSpacing(0.08f);
        actorDetailRole.setPadding(dp(9), dp(3), dp(9), dp(3));
        nameRoleRow.addView(actorDetailRole, wrapParams(dp(12), 0, 0, 0));

        detailTextCol.addView(nameRoleRow, wrapParams(0, 0, 0, dp(4)));

        actorDetailKnownFor = new TextView(this);
        actorDetailKnownFor.setTextColor(COLOR_CYAN);
        actorDetailKnownFor.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        actorDetailKnownFor.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        actorDetailKnownFor.setSingleLine(true);
        actorDetailKnownFor.setEllipsize(TextUtils.TruncateAt.END);
        detailTextCol.addView(actorDetailKnownFor, wrapParams(0, 0, 0, dp(8)));

        actorDetailSpinner = new ProgressBar(this);
        actorDetailSpinner.setIndeterminateTintList(ColorStateList.valueOf(COLOR_CYAN));
        actorDetailSpinner.setVisibility(View.GONE);
        LinearLayout.LayoutParams spLp = new LinearLayout.LayoutParams(dp(22), dp(22));
        spLp.bottomMargin = dp(6);
        detailTextCol.addView(actorDetailSpinner, spLp);

        actorDetailBio = new TextView(this);
        actorDetailBio.setTextColor(Color.parseColor("#E4E8F0"));
        actorDetailBio.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        actorDetailBio.setLineSpacing(dp(3), 1.0f);
        actorDetailBio.setMaxLines(5);
        actorDetailBio.setEllipsize(TextUtils.TruncateAt.END);
        detailTextCol.addView(actorDetailBio);

        actorDetailSource = new TextView(this);
        actorDetailSource.setTextColor(Color.parseColor("#88FFFFFF"));
        actorDetailSource.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        actorDetailSource.setVisibility(View.GONE);
        detailTextCol.addView(actorDetailSource, wrapParams(0, dp(8), 0, 0));

        btnActorMore = new CinemaPillButton(this, R.drawable.ic_player_cast, "Ver más", false);
        btnActorMore.setId(View.generateViewId());
        btnActorBack.setId(View.generateViewId());
        btnActorClose.setId(View.generateViewId());
        btnActorBack.setNextFocusDownId(btnActorMore.getId());
        btnActorClose.setNextFocusDownId(btnActorMore.getId());
        btnActorMore.setNextFocusUpId(btnActorBack.getId());
        btnActorMore.setOnClickListener(v -> openActorBiography());
        detailTextCol.addView(btnActorMore, wrapParams(0, dp(12), 0, 0));

        detailBody.addView(detailTextCol, dtcLp);
        actorDetailContainer.addView(detailBody, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        castOverlay.addView(actorDetailContainer, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        root.addView(castOverlay, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM));

        if (!isTvMode) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    android.graphics.Insets sys = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                    android.graphics.Insets ime = insets.getInsets(WindowInsets.Type.ime());
                    insetLeft = sys.left;
                    insetTop = sys.top;
                    insetRight = sys.right;
                    insetBottom = Math.max(sys.bottom, ime.bottom);
                } else {
                    insetLeft = insets.getSystemWindowInsetLeft();
                    insetTop = insets.getSystemWindowInsetTop();
                    insetRight = insets.getSystemWindowInsetRight();
                    insetBottom = insets.getSystemWindowInsetBottom();
                }
                applyResponsiveLayout();
                return insets;
            });
            applyResponsiveLayout();
        }
        setContentView(root);
    }

    private void addPausePanel(LinearLayout parentContainer) {
        pausePanel = new LinearLayout(this);
        pausePanel.setOrientation(LinearLayout.VERTICAL);
        pausePanel.setClipChildren(false);
        pausePanel.setVisibility(View.GONE);

        if (!TextUtils.isEmpty(mainSynopsis)) {
            TextView synopsis = new TextView(this);
            synopsis.setText(mainSynopsis);
            synopsis.setTextColor(Color.WHITE);
            synopsis.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
            synopsis.setShadowLayer(dp(4), 0f, dp(1), 0xBB000000);
            synopsis.setMaxWidth(dp(590));
            synopsis.setMaxLines(4);
            synopsis.setEllipsize(TextUtils.TruncateAt.END);
            pausePanel.addView(synopsis, wrapParams(0, dp(12), 0, 0));
        }

        HorizontalScrollView scroll = new HorizontalScrollView(this);
        scroll.setHorizontalScrollBarEnabled(false);
        scroll.setClipToPadding(false);
        scroll.setPadding(dp(2), dp(8), dp(2), dp(6));
        pauseActions = new LinearLayout(this);
        pauseActions.setOrientation(LinearLayout.HORIZONTAL);
        pauseActions.setClipChildren(false);
        scroll.addView(pauseActions, new HorizontalScrollView.LayoutParams(
                HorizontalScrollView.LayoutParams.WRAP_CONTENT, HorizontalScrollView.LayoutParams.WRAP_CONTENT));
        pausePanel.addView(scroll, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        btnContinue = new CinemaPillButton(this, R.drawable.ic_player_play, "Continuar", true);
        btnContinue.setOnClickListener(v -> player.play());
        pauseActions.addView(btnContinue, pillGap(10));

        CinemaPillButton restart = new CinemaPillButton(this, R.drawable.ic_player_retry, "Desde el inicio", false);
        restart.setOnClickListener(v -> restartFromBeginning());
        pauseActions.addView(restart, pillGap(10));

        if (playlist.size() > 1) {
            btnEpisodes = new CinemaPillButton(this, R.drawable.ic_player_next, "Capítulos", false);
            btnEpisodes.setOnClickListener(v -> showEpisodePicker());
            pauseActions.addView(btnEpisodes, pillGap(10));
        }

        if (!TextUtils.isEmpty(trailerAssetId)) {
            btnPauseTrailer = new CinemaPillButton(this, R.drawable.ic_player_play, "Ver tráiler", false);
            btnPauseTrailer.setOnClickListener(v -> playPauseTrailer());
            btnPauseTrailer.setVisibility(deviceOnline ? View.VISIBLE : View.GONE);
            pauseActions.addView(btnPauseTrailer, pillGap(10));
        }
        parentContainer.addView(pausePanel, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
    }

    private void buildPortraitBelowPanel() {
        portraitBelowPanel = new ScrollView(this);
        portraitBelowPanel.setBackgroundColor(Color.parseColor("#0E1219"));
        portraitBelowPanel.setFillViewport(true);
        portraitBelowPanel.setVerticalScrollBarEnabled(false);
        portraitBelowPanel.setVisibility(View.GONE);

        portraitBelowContent = new LinearLayout(this);
        portraitBelowContent.setOrientation(LinearLayout.VERTICAL);
        portraitBelowContent.setPadding(dp(16), dp(14), dp(16), dp(24));

        portraitInfoSection = new LinearLayout(this);
        portraitInfoSection.setOrientation(LinearLayout.VERTICAL);

        // Title + IMDb / Live Badge row
        LinearLayout infoHeader = new LinearLayout(this);
        infoHeader.setOrientation(LinearLayout.HORIZONTAL);
        infoHeader.setGravity(Gravity.TOP);

        portraitInfoTitle = new TextView(this);
        portraitInfoTitle.setText(mainTitle);
        portraitInfoTitle.setTextColor(Color.WHITE);
        portraitInfoTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        portraitInfoTitle.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        portraitInfoTitle.setMaxLines(2);
        portraitInfoTitle.setEllipsize(TextUtils.TruncateAt.END);
        infoHeader.addView(portraitInfoTitle, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        portraitLiveBadge = new LinearLayout(this);
        portraitLiveBadge.setOrientation(LinearLayout.HORIZONTAL);
        portraitLiveBadge.setGravity(Gravity.CENTER_VERTICAL);
        portraitLiveBadge.setPadding(dp(9), dp(3), dp(10), dp(3));
        GradientDrawable pLiveBg = new GradientDrawable();
        pLiveBg.setCornerRadius(dp(10));
        pLiveBg.setColor(COLOR_LIVE_RED);
        portraitLiveBadge.setBackground(pLiveBg);
        TextView pLiveTxt = new TextView(this);
        pLiveTxt.setText("EN VIVO");
        pLiveTxt.setTextColor(Color.WHITE);
        pLiveTxt.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        pLiveTxt.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        portraitLiveBadge.addView(pLiveTxt);
        portraitLiveBadge.setVisibility(isLive ? View.VISIBLE : View.GONE);
        infoHeader.addView(portraitLiveBadge, wrapParams(dp(10), dp(2), 0, 0));

        portraitImdbBadge = new LinearLayout(this);
        portraitImdbBadge.setOrientation(LinearLayout.HORIZONTAL);
        portraitImdbBadge.setGravity(Gravity.CENTER_VERTICAL);
        GradientDrawable pImdbBg = new GradientDrawable();
        pImdbBg.setCornerRadius(dp(4));
        pImdbBg.setColor(Color.parseColor("#1D2430"));
        pImdbBg.setStroke(dp(1), Color.parseColor("#30FFFFFF"));
        portraitImdbBadge.setBackground(pImdbBg);
        portraitImdbBadge.setClipToOutline(true);
        TextView pImdbTag = new TextView(this);
        pImdbTag.setText("IMDb");
        pImdbTag.setTextColor(Color.parseColor("#111111"));
        pImdbTag.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10);
        pImdbTag.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        pImdbTag.setPadding(dp(6), dp(2), dp(6), dp(2));
        pImdbTag.setBackgroundColor(COLOR_IMDB_YELLOW);
        portraitImdbBadge.addView(pImdbTag);
        portraitImdbVal = new TextView(this);
        portraitImdbVal.setTextColor(Color.WHITE);
        portraitImdbVal.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        portraitImdbVal.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        portraitImdbVal.setFontFeatureSettings("tnum");
        portraitImdbVal.setPadding(dp(7), dp(2), dp(7), dp(2));
        portraitImdbBadge.addView(portraitImdbVal);
        if (!TextUtils.isEmpty(imdbRating)) {
            portraitImdbVal.setText(imdbRating);
            portraitImdbBadge.setVisibility(View.VISIBLE);
        } else {
            portraitImdbBadge.setVisibility(View.GONE);
        }
        infoHeader.addView(portraitImdbBadge, wrapParams(dp(10), dp(2), 0, 0));

        portraitInfoSection.addView(infoHeader, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        portraitInfoMeta = new TextView(this);
        portraitInfoMeta.setTextColor(Color.parseColor("#98A6B8"));
        portraitInfoMeta.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        portraitInfoMeta.setFontFeatureSettings("tnum");
        portraitInfoMeta.setSingleLine(true);
        portraitInfoMeta.setEllipsize(TextUtils.TruncateAt.END);
        portraitInfoMeta.setVisibility(View.GONE);
        portraitInfoSection.addView(portraitInfoMeta, wrapParams(0, dp(4), 0, 0));

        if (!TextUtils.isEmpty(mainSynopsis)) {
            portraitSynopsisView = new TextView(this);
            portraitSynopsisView.setText(mainSynopsis);
            portraitSynopsisView.setTextColor(Color.parseColor("#D3DCE6"));
            portraitSynopsisView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
            portraitSynopsisView.setLineSpacing(dp(2), 1.0f);
            portraitSynopsisView.setMaxLines(2);
            portraitSynopsisView.setEllipsize(TextUtils.TruncateAt.END);
            LinearLayout.LayoutParams synLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            synLp.topMargin = dp(8);
            portraitInfoSection.addView(portraitSynopsisView, synLp);

            portraitSynopsisToggle = new TextView(this);
            portraitSynopsisToggle.setText("Ver más");
            portraitSynopsisToggle.setTextColor(COLOR_CYAN);
            portraitSynopsisToggle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
            portraitSynopsisToggle.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
            portraitSynopsisToggle.setPadding(0, dp(4), dp(12), dp(2));
            View.OnClickListener toggleSyn = v -> {
                portraitSynopsisExpanded = !portraitSynopsisExpanded;
                portraitSynopsisView.setMaxLines(portraitSynopsisExpanded ? 40 : 2);
                portraitSynopsisToggle.setText(portraitSynopsisExpanded ? "Ver menos" : "Ver más");
            };
            portraitSynopsisView.setOnClickListener(toggleSyn);
            portraitSynopsisToggle.setOnClickListener(toggleSyn);
            portraitInfoSection.addView(portraitSynopsisToggle, wrapParams(0, 0, 0, 0));
        }

        // Compact scrollable action chips
        HorizontalScrollView chipScroll = new HorizontalScrollView(this);
        chipScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout chipRow = new LinearLayout(this);
        chipRow.setOrientation(LinearLayout.HORIZONTAL);
        chipRow.setGravity(Gravity.CENTER_VERTICAL);

        if (!isLive) {
            chipRow.addView(makePortraitActionChip(R.drawable.ic_player_retry, "Desde el inicio",
                    v -> restartFromBeginning()), pillGap(8));
        }
        if (!"audio".equalsIgnoreCase(mediaType)) {
            LinearLayout zoomChip = makePortraitActionChip(R.drawable.ic_player_rotate,
                    portraitZoomFill ? "Ajustar" : "Ampliar", v -> {
                        portraitZoomFill = !portraitZoomFill;
                        if (portraitZoomChipLabel != null) {
                            portraitZoomChipLabel.setText(portraitZoomFill ? "Ajustar" : "Ampliar");
                        }
                        applyResponsiveLayout();
                    });
            portraitZoomChipLabel = (TextView) zoomChip.getChildAt(1);
            chipRow.addView(zoomChip, pillGap(8));
        }
        if (playlist.size() > 1) {
            chipRow.addView(makePortraitActionChip(R.drawable.ic_player_next, "Capítulos",
                    v -> showEpisodePicker()), pillGap(8));
        }
        if (!castList.isEmpty() || !TextUtils.isEmpty(mainSynopsis)) {
            chipRow.addView(makePortraitActionChip(R.drawable.ic_player_cast,
                    castList.isEmpty() ? "Información" : "Reparto",
                    v -> openCastOverlay()), pillGap(8));
        }
        if (!TextUtils.isEmpty(trailerAssetId)) {
            portraitTrailerChip = makePortraitActionChip(R.drawable.ic_player_play, "Ver tráiler",
                    v -> playPauseTrailer());
            portraitTrailerChip.setVisibility(deviceOnline ? View.VISIBLE : View.GONE);
            chipRow.addView(portraitTrailerChip, pillGap(8));
        }
        portraitCastChip = makePortraitActionChip(R.drawable.ic_player_cast_tv, "Transmitir",
                v -> openCastPicker());
        portraitCastChip.setVisibility(deviceOnline ? View.VISIBLE : View.GONE);
        chipRow.addView(portraitCastChip, pillGap(8));
        if (!"audio".equalsIgnoreCase(mediaType)) {
            chipRow.addView(makePortraitActionChip(R.drawable.ic_player_rotate, "Pantalla completa",
                    v -> toggleMobileOrientation()), wrapParams(0, 0, 0, 0));
        }

        chipScroll.addView(chipRow);
        LinearLayout.LayoutParams csLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        csLp.topMargin = dp(12);
        portraitInfoSection.addView(chipScroll, csLp);

        portraitBelowContent.addView(portraitInfoSection, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        portraitDivider = new View(this);
        portraitDivider.setBackgroundColor(Color.parseColor("#1CFFFFFF"));
        LinearLayout.LayoutParams divLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(1));
        divLp.topMargin = dp(14);
        divLp.bottomMargin = dp(14);
        portraitBelowContent.addView(portraitDivider, divLp);

        if (portraitCommentsEnabled) {
            portraitCommentsPanel = new PortraitCommentsPanel(this, itemId, () -> {
                if (portraitBelowPanel != null && portraitCommentsPanel != null) {
                    portraitBelowPanel.postDelayed(() -> {
                        if (portraitBelowPanel != null && portraitCommentsPanel != null && !isDestroyed()) {
                            portraitBelowPanel.smoothScrollTo(0, portraitCommentsPanel.getTop());
                        }
                    }, 220);
                }
            });
            portraitCommentsPanel.setOnToggleExpandListener(() -> setPortraitCommentsExpanded(!portraitCommentsExpanded));
            portraitCommentsPanel.setVisibility(deviceOnline ? View.VISIBLE : View.GONE);
            portraitBelowContent.addView(portraitCommentsPanel, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        }

        portraitOfflineNotice = new TextView(this);
        portraitOfflineNotice.setText("Modo sin conexión · Los comentarios y la transmisión requieren internet.");
        portraitOfflineNotice.setTextColor(Color.parseColor("#98A6B8"));
        portraitOfflineNotice.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        portraitOfflineNotice.setGravity(Gravity.CENTER);
        portraitOfflineNotice.setPadding(dp(14), dp(14), dp(14), dp(14));
        GradientDrawable offBg = new GradientDrawable();
        offBg.setCornerRadius(dp(10));
        offBg.setColor(Color.parseColor("#161D28"));
        offBg.setStroke(dp(1), Color.parseColor("#253244"));
        portraitOfflineNotice.setBackground(offBg);
        portraitOfflineNotice.setVisibility(deviceOnline ? View.GONE : View.VISIBLE);
        portraitBelowContent.addView(portraitOfflineNotice, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        portraitBelowPanel.addView(portraitBelowContent, new ScrollView.LayoutParams(
                ScrollView.LayoutParams.MATCH_PARENT, ScrollView.LayoutParams.WRAP_CONTENT));
    }

    private void setPortraitCommentsExpanded(boolean expanded) {
        portraitCommentsExpanded = expanded;
        if (portraitCommentsPanel != null) {
            portraitCommentsPanel.setExpanded(expanded);
        }
        applyResponsiveLayout();
        if (portraitBelowPanel != null) {
            portraitBelowPanel.post(() -> {
                if (portraitBelowPanel != null && !isDestroyed()) {
                    portraitBelowPanel.smoothScrollTo(0, 0);
                }
            });
        }
    }

    private void buildCastingOverlay() {
        castingOverlay = new FrameLayout(this);
        castingOverlay.setBackgroundColor(Color.parseColor("#D90B0F17"));
        castingOverlay.setVisibility(View.GONE);
        castingOverlay.setClickable(true);

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        box.setPadding(dp(24), dp(20), dp(24), dp(20));

        ImageView icon = new ImageView(this);
        icon.setImageResource(R.drawable.ic_player_cast_tv);
        icon.setColorFilter(COLOR_CYAN);
        LinearLayout.LayoutParams iLp = new LinearLayout.LayoutParams(dp(40), dp(40));
        iLp.bottomMargin = dp(10);
        box.addView(icon, iLp);

        castingDeviceTitle = new TextView(this);
        castingDeviceTitle.setText("Transmitiendo…");
        castingDeviceTitle.setTextColor(Color.WHITE);
        castingDeviceTitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        castingDeviceTitle.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        castingDeviceTitle.setGravity(Gravity.CENTER);
        box.addView(castingDeviceTitle);

        castingStatusText = new TextView(this);
        castingStatusText.setText("Conectando…");
        castingStatusText.setTextColor(COLOR_MUTED_LIGHT);
        castingStatusText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        castingStatusText.setGravity(Gravity.CENTER);
        box.addView(castingStatusText, wrapParams(0, dp(4), 0, dp(14)));

        btnCastingDisconnect = new CinemaPillButton(this, R.drawable.ic_player_back, "Desconectar", false);
        btnCastingDisconnect.setOnClickListener(v -> {
            if (castController != null) castController.disconnect();
        });
        box.addView(btnCastingDisconnect);

        castingOverlay.addView(box, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
    }

    private void initCastController() {
        castController = new MediaCastController(this, new MediaCastController.Listener() {
            @Override
            public void onDevicesChanged(List<MediaCastController.CastDevice> devices) {}

            @Override
            public void onCastConnecting(MediaCastController.CastDevice device) {
                if (castingOverlay != null) {
                    castingDeviceTitle.setText("Conectando a " + device.name);
                    castingStatusText.setText(device.type == MediaCastController.CastDevice.Type.CHROMECAST ? "Chromecast" : "AirPlay");
                    castingOverlay.setVisibility(View.VISIBLE);
                }
            }

            @Override
            public void onCastConnected(MediaCastController.CastDevice device) {
                if (player != null) player.pause();
                updateCastButtonTint(true);
                if (castingOverlay != null) {
                    castingDeviceTitle.setText("Transmitiendo en " + device.name);
                    castingStatusText.setText("Reproduciendo");
                    castingOverlay.setVisibility(View.VISIBLE);
                }
                Toast.makeText(PlayerActivity.this, "Transmitiendo en " + device.name, Toast.LENGTH_SHORT).show();
            }

            @Override
            public void onCastPlaybackChanged(boolean playing, long positionMs, long durationMs) {
                if (castingStatusText != null && castController != null && castController.isConnected()) {
                    castingStatusText.setText(playing ? "Reproduciendo" : "En pausa");
                }
                int iconRes = playing ? R.drawable.ic_player_pause : R.drawable.ic_player_play;
                if (btnPlayPause != null) btnPlayPause.setIcon(iconRes);
                if (btnPortraitPlayPause != null) btnPortraitPlayPause.setIcon(iconRes);
            }

            @Override
            public void onCastDisconnected() {
                updateCastButtonTint(false);
                if (castingOverlay != null) castingOverlay.setVisibility(View.GONE);
                if (!isFinishing() && !isDestroyed() && player != null && castController != null) {
                    long pos = castController.getLastPositionMs();
                    if (!isLive && pos > 0L) player.seekTo(pos);
                    player.play();
                }
            }

            @Override
            public void onCastError(String message) {
                updateCastButtonTint(false);
                if (castingOverlay != null) castingOverlay.setVisibility(View.GONE);
                Toast.makeText(PlayerActivity.this, message, Toast.LENGTH_LONG).show();
            }
        });
    }

    private void updateCastButtonTint(boolean active) {
        int color = active ? COLOR_CYAN : Color.WHITE;
        if (btnPortraitCast != null) btnPortraitCast.setIconTint(color);
        if (btnLandscapeCast != null) btnLandscapeCast.setIconTint(color);
    }

    private boolean isDeviceOnline() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                Network net = cm.getActiveNetwork();
                if (net == null) return false;
                NetworkCapabilities caps = cm.getNetworkCapabilities(net);
                return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
            }
            android.net.NetworkInfo info = cm.getActiveNetworkInfo();
            return info != null && info.isConnected();
        } catch (Exception e) {
            return false;
        }
    }

    private void openCastPicker() {
        if (!isDeviceOnline()) {
            Toast.makeText(this, "La transmisión requiere conexión a internet.", Toast.LENGTH_SHORT).show();
            return;
        }
        if (castController == null) return;
        PlaylistEntry entry = playlist.isEmpty() ? null : playlist.get(playlistIndex);
        String displayTitle = entry != null && !TextUtils.isEmpty(entry.title) ? entry.title : mainTitle;
        String displaySub = entry != null && !TextUtils.isEmpty(entry.subtitle) ? entry.subtitle : mainSubtitle;
        String artwork = entry != null && !TextUtils.isEmpty(entry.artworkUrl) ? entry.artworkUrl : mainArtworkUrl;
        long pos = player != null ? Math.max(0L, player.getCurrentPosition()) : lastKnownPositionMs;
        castController.showPickerDialog(this, activeMediaUrl, displayTitle, displaySub,
                safeMediaUrl(artwork), mediaType, isLive, pos);
    }

    private LinearLayout makePortraitActionChip(@DrawableRes int iconRes, String label, View.OnClickListener listener) {
        LinearLayout chip = new LinearLayout(this);
        chip.setOrientation(LinearLayout.HORIZONTAL);
        chip.setGravity(Gravity.CENTER_VERTICAL);
        chip.setPadding(dp(12), dp(8), dp(14), dp(8));
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(18));
        bg.setColor(Color.parseColor("#18202C"));
        bg.setStroke(dp(1), Color.parseColor("#263447"));
        chip.setBackground(bg);

        ImageView icon = new ImageView(this);
        icon.setImageResource(iconRes);
        icon.setScaleType(ImageView.ScaleType.FIT_CENTER);
        icon.setColorFilter(Color.parseColor("#E2E8F0"));
        LinearLayout.LayoutParams iLp = new LinearLayout.LayoutParams(dp(16), dp(16));
        iLp.rightMargin = dp(7);
        chip.addView(icon, iLp);

        TextView tv = new TextView(this);
        tv.setText(label);
        tv.setTextColor(Color.WHITE);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        tv.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        tv.setSingleLine(true);
        chip.addView(tv);

        chip.setOnClickListener(listener);
        return chip;
    }

    private void restartFromBeginning() {
        if (player == null || !player.isCurrentMediaItemSeekable()) return;
        cancelScrubbing(false);
        nextDismissedForEpisode = false;
        playbackCompleted = false;
        lastKnownPositionMs = 0;
        restartedFromBeginning = true;
        player.seekTo(0L);
        player.play();
        updateProgressUI();
        sendPartySyncIfActive(true, 0L, "seek", false);
    }

    private void ensureEpisodeBrowser() {
        if (episodeBrowser != null || rootContainer == null || playlist.size() <= 1) return;
        episodeBrowser = new EpisodeBrowser(this, mainTitle, mainSynopsis, playlist,
                this::loadEpisodeArtwork, this::chooseEpisode, this::closeEpisodeBrowser);
        rootContainer.addView(episodeBrowser, matchParent());
    }

    private void showEpisodePicker() {
        if (player == null || playlist.size() <= 1) return;
        ensureEpisodeBrowser();
        if (episodeBrowser == null) return;
        long duration = player.getDuration();
        float progress = duration > 0 ? Math.min(1f, player.getCurrentPosition() / (float) duration) : 0f;
        hideOsdImmediately();
        episodeBrowser.open(playlistIndex, progress);
    }

    private void closeEpisodeBrowser() {
        if (episodeBrowser != null) episodeBrowser.close();
        showOsd(false);
        if (btnEpisodes != null) btnEpisodes.requestFocus();
    }

    private void chooseEpisode(int index) {
        if (episodeBrowser != null) episodeBrowser.close();
        if (index == playlistIndex) {
            player.play();
            showOsd(true);
        } else {
            playPlaylistItem(index, 0L);
        }
    }

    private void playPauseTrailer() {
        if (!isDeviceOnline()) {
            Toast.makeText(this, "El tráiler requiere conexión a internet.", Toast.LENGTH_SHORT).show();
            return;
        }
        if (player == null || TextUtils.isEmpty(trailerAssetId)) return;
        try {
            JSONObject trailer = new JSONObject();
            trailer.put("itemId", "trailer:" + itemId);
            trailer.put("title", "Tráiler — " + mainTitle);
            trailer.put("artworkUrl", mainArtworkUrl);
            trailer.put("assetId", trailerAssetId);
            trailer.put("baseUrlHls", baseUrlHls);
            trailer.put("cmsBaseUrl", cmsBaseUrl);
            trailer.put("year", metaYear);

            positionBeforeTrailerMs = Math.max(0L, player.getCurrentPosition());
            lastKnownPositionMs = positionBeforeTrailerMs;
            hideOsdImmediately();
            handler.removeCallbacks(releasePreviewIdleRunnable);
            releasePreviewIdleRunnable.run();
            player.stop();
            Intent intent = new Intent(this, PlayerActivity.class);
            intent.putExtra(EXTRA_PAYLOAD_JSON, trailer.toString());
            startActivityForResult(intent, REQ_TRAILER);
        } catch (Exception error) {
            Log.w(TAG, "Could not open trailer", error);
            if (player.getPlaybackState() == Player.STATE_IDLE) startCurrentItem(positionBeforeTrailerMs, false);
            Toast.makeText(this, "No se pudo abrir el tráiler.", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_TRAILER && player != null && !isFinishing()) {
            startCurrentItem(positionBeforeTrailerMs, false);
        }
    }

    private boolean updatePausePanel() {
        if (isCurrentlyInPip() || isPortraitMobileVideo()) {
            if (pausePanel != null) pausePanel.setVisibility(View.GONE);
            return false;
        }
        boolean visible = player != null && !isLive && "video".equalsIgnoreCase(mediaType)
                && player.getPlaybackState() == Player.STATE_READY && !player.getPlayWhenReady()
                && !isScrubbing && castOverlay.getVisibility() != View.VISIBLE;
        boolean wasVisible = pausePanel.getVisibility() == View.VISIBLE;
        boolean hadFocus = pausePanel.hasFocus();
        pausePanel.setVisibility(visible ? View.VISIBLE : View.GONE);
        osdEyebrowView.setText(visible ? "EN PAUSA" : isLive ? "EN VIVO · OPEN RTV" : "OPEN RTV COLOMBIA");
        if (visible && !wasVisible) btnContinue.requestFocus();
        else if (!visible && hadFocus) btnPlayPause.requestFocus();
        return visible;
    }

    private void flashActionHud(@DrawableRes int iconRes) {
        if (actionHud == null || loadingOverlay.getVisibility() == View.VISIBLE) return;
        handler.removeCallbacks(hideActionHudTask);
        actionHud.animate().cancel();
        actionHudIcon.setImageResource(iconRes);
        actionHud.setVisibility(View.VISIBLE);
        actionHud.setAlpha(0f);
        actionHud.setScaleX(0.85f);
        actionHud.setScaleY(0.85f);
        actionHud.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(120)
                .setInterpolator(new DecelerateInterpolator())
                .withEndAction(() -> handler.postDelayed(hideActionHudTask, 350))
                .start();
    }

    private void updateTimelineHint(boolean timelineFocused) {
        if (timelineHintView == null) return;
        if (isLive) {
            timelineHintView.setVisibility(View.GONE);
            return;
        }
        if (isScrubbing) {
            timelineHintView.setText("OK para confirmar  ·  Atrás para cancelar");
            timelineHintView.setVisibility(View.VISIBLE);
        } else if (timelineFocused) {
            timelineHintView.setText("◀ ▶ Desliza para buscar escena");
            timelineHintView.setVisibility(View.VISIBLE);
        } else {
            timelineHintView.setVisibility(View.INVISIBLE);
        }
    }

    private void initPlayer() {
        httpDataSourceFactory = new DefaultHttpDataSource.Factory()
                .setUserAgent(USER_AGENT)
                .setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(15_000)
                .setReadTimeoutMs(15_000);
        playbackDataSourceFactory = OfflineDownloadManager.getInstance(this).getPlaybackDataSourceFactory();

        AudioAttributes audioAttrs = new AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType("audio".equalsIgnoreCase(mediaType) ? C.AUDIO_CONTENT_TYPE_SPEECH : C.AUDIO_CONTENT_TYPE_MOVIE)
                .build();

        DisplayMetrics dm = getResources().getDisplayMetrics();
        int capW = Math.min(1920, Math.max(dm.widthPixels, dm.heightPixels));
        int capH = Math.min(1080, Math.min(dm.widthPixels, dm.heightPixels));
        if (capW <= 0 || capH <= 0) {
            capW = 1280;
            capH = 720;
        }
        DefaultTrackSelector mainTrackSelector = new DefaultTrackSelector(this);
        mainTrackSelector.setParameters(
                mainTrackSelector.buildUponParameters()
                        .setMaxVideoSize(capW, capH)
        );
        int targetBufBytes = (!isTvMode && isTabletDevice()) ? 24 * 1024 * 1024 : 16 * 1024 * 1024;
        DefaultLoadControl mainLoadControl = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(12_000, 24_000, 750, 1_500)
                .setTargetBufferBytes(targetBufBytes)
                .setBackBuffer(2_000, false)
                .setPrioritizeTimeOverSizeThresholds(true)
                .build();

        player = new ExoPlayer.Builder(this)
                .setTrackSelector(mainTrackSelector)
                .setLoadControl(mainLoadControl)
                .setMediaSourceFactory(new DefaultMediaSourceFactory(playbackDataSourceFactory))
                .build();
        player.setAudioAttributes(audioAttrs, true);
        player.setHandleAudioBecomingNoisy(true);
        player.setTrackSelectionParameters(player.getTrackSelectionParameters()
                .buildUpon().setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true).build());
        player.setPlayWhenReady(true);
        playerView.setPlayer(player);

        player.addListener(new Player.Listener() {
            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (playbackState == Player.STATE_BUFFERING) {
                    setLoading(true);
                    if (audioStage.getVisibility() == View.VISIBLE) {
                        audioStatusView.setText("Cargando…");
                    }
                } else if (playbackState == Player.STATE_READY) {
                    if (renderedVideoFrame || !player.getCurrentTracks().isTypeSelected(C.TRACK_TYPE_VIDEO)) finishLoading();
                    errorOverlay.setVisibility(View.GONE);
                    isSwitchingItem = false;
                    long effectivePos = -1L;
                    if (partyPendingSeekMs >= 0L) {
                        if (!isLive) {
                            long dur = player.getDuration();
                            long seekTarget = dur > 0 ? Math.min(partyPendingSeekMs, Math.max(0L, dur - 1_000L)) : partyPendingSeekMs;
                            player.seekTo(seekTarget);
                            effectivePos = seekTarget;
                        }
                        partyPendingSeekMs = -1L;
                        appliedResumeSeek = true;
                        if (partyPendingPlay != null) {
                            if (partyPendingPlay) player.play();
                            else player.pause();
                            partyPendingPlay = null;
                        }
                    } else if (!isLive && !appliedResumeSeek && resumePositionMs > 0L
                            && (resumePositionMs > 5_000L || (watchPartyController != null && watchPartyController.isActive()))) {
                        long dur = player.getDuration();
                        if (dur > 0 && resumePositionMs < dur - 15_000L) {
                            player.seekTo(resumePositionMs);
                            effectivePos = resumePositionMs;
                        }
                        appliedResumeSeek = true;
                    }
                    Log.i(TAG, "STATE_READY idx=" + playlistIndex + " pos=" + player.getCurrentPosition() + " dur=" + player.getDuration());
                    updateAudioStageText();
                    updateProgressUI();
                    updatePipParams();
                    schedulePreEndTrigger(effectivePos);
                    prefetchNextEpisodeAssetId();
                    if (watchPartyController != null && watchPartyController.isActive()
                            && watchPartyController.getLastSnapshot() != null
                            && watchPartyController.getLastSnapshot().optBoolean("isHost")
                            && player.getPlayWhenReady()) {
                        sendPartySyncIfActive(true, effectivePos >= 0L ? effectivePos : player.getCurrentPosition(), "heartbeat", false);
                    }
                } else if (playbackState == Player.STATE_ENDED) {
                    setLoading(false);
                    cancelPreEndTrigger();
                    if (isSwitchingItem || TextUtils.isEmpty(activeMediaUrl)) {
                        Log.i(TAG, "Ignoring stale STATE_ENDED while switching idx=" + playlistIndex);
                        return;
                    }
                    Log.i(TAG, "STATE_ENDED idx=" + playlistIndex + " pos=" + player.getCurrentPosition() + " dur=" + player.getDuration());
                    playbackCompleted = true;
                    if (!isLive && playlistIndex + 1 < playlist.size()) {
                        if (nextOverlay.getVisibility() == View.VISIBLE) {
                            nextOverlayAtEnd = true;
                        } else if (!nextDismissedForEpisode) {
                            showNextEpisodeOverlay(true, NEXT_EP_END_COUNTDOWN_SEC);
                        } else {
                            finishWithResult();
                        }
                    } else {
                        finishWithResult();
                    }
                }
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                if (playbackRanking != null) playbackRanking.playbackChanged(isPlaying);
                int iconRes = player.getPlayWhenReady() ? R.drawable.ic_player_pause : R.drawable.ic_player_play;
                btnPlayPause.setIcon(iconRes);
                if (btnPortraitPlayPause != null) btnPortraitPlayPause.setIcon(iconRes);
                updateAudioStageText();
                updatePipParams();
                if (watchPartyController != null && watchPartyController.isActive()) {
                    watchPartyController.updatePlaybackState(isPlaying, Math.max(0L, player.getCurrentPosition()), buildCurrentPartyMedia());
                }
                if (isPlaying) {
                    updatePausePanel();
                    schedulePreEndTrigger(-1L);
                    if (osdVisible && !isScrubbing && !isCurrentlyInPip()) {
                        scheduleHideOsd();
                    }
                } else {
                    cancelPreEndTrigger();
                    if (!isCurrentlyInPip() && player.getPlaybackState() == Player.STATE_READY && !player.getPlayWhenReady()
                            && !isScrubbing && errorOverlay.getVisibility() != View.VISIBLE
                            && nextOverlay.getVisibility() != View.VISIBLE && castOverlay.getVisibility() != View.VISIBLE) {
                        handler.removeCallbacks(hideOsdTask);
                        showOsd(false);
                    }
                }
            }

            @Override
            public void onVideoSizeChanged(@NonNull VideoSize videoSize) {
                updatePipParams();
                if (isPortraitMobileVideo()) {
                    applyResponsiveLayout();
                }
            }

            @Override
            public void onTracksChanged(@NonNull Tracks tracks) {
                boolean selected = tracks.isTypeSelected(C.TRACK_TYPE_TEXT);
                boolean available = !"audio".equalsIgnoreCase(mediaType)
                        && tracks.isTypeSupported(C.TRACK_TYPE_TEXT);
                ccAvailable = available;
                ccSelected = selected;
                btnCc.setVisibility(available ? View.VISIBLE : View.GONE);
                btnCc.setLabel(selected ? "CC · Activos" : "Subtítulos");
                btnCc.setActiveToggle(selected);
                if (btnPortraitCc != null) {
                    btnPortraitCc.setVisibility(isPortraitMobileVideo() && available ? View.VISIBLE : View.GONE);
                }
            }

            @Override
            public void onRenderedFirstFrame() {
                renderedVideoFrame = true;
                if (player.getPlaybackState() == Player.STATE_READY) finishLoading();
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                Log.e(TAG, "ExoPlayer error: " + error.getErrorCodeName(), error);
                setLoading(false);
                showError("Verifica tu conexión o intenta de nuevo. Este contenido podría tener restricción geográfica temporal.\n(" + error.getErrorCodeName() + ")");
            }
        });
    }

    private void ensurePreviewPlayerReady() {
        handler.removeCallbacks(releasePreviewIdleRunnable);
        if (isLive || "audio".equalsIgnoreCase(mediaType) || TextUtils.isEmpty(activeMediaUrl)) return;
        if (previewPlayer == null) {
            initPreviewPlayer();
        }
        if (previewPlayer != null && (!previewPrepared || !activeMediaUrl.equals(activePreviewUrl))) {
            preparePreviewStream(activeMediaUrl);
        }
    }

    private void schedulePreviewIdleRelease() {
        handler.removeCallbacks(releasePreviewIdleRunnable);
        handler.postDelayed(releasePreviewIdleRunnable, PREVIEW_IDLE_RELEASE_MS);
    }

    private void initPreviewPlayer() {
        try {
            MediaCodecSelector swFirstSelector = (mimeType, requiresSecureDecoder, requiresTunnelingDecoder) -> {
                List<MediaCodecInfo> all = MediaCodecSelector.DEFAULT.getDecoderInfos(
                        mimeType, requiresSecureDecoder, requiresTunnelingDecoder);
                List<MediaCodecInfo> sorted = new ArrayList<>(all.size());
                for (MediaCodecInfo info : all) {
                    String name = info.name.toLowerCase(Locale.US);
                    if (info.softwareOnly || name.startsWith("c2.android.") || name.startsWith("omx.google.")) {
                        sorted.add(info);
                    }
                }
                for (MediaCodecInfo info : all) {
                    if (!sorted.contains(info)) {
                        sorted.add(info);
                    }
                }
                return sorted;
            };

            DefaultRenderersFactory renderersFactory = new DefaultRenderersFactory(this)
                    .setMediaCodecSelector(swFirstSelector)
                    .setExtensionRendererMode(DefaultRenderersFactory.EXTENSION_RENDERER_MODE_OFF);

            DefaultTrackSelector trackSelector = new DefaultTrackSelector(this);
            trackSelector.setParameters(
                    trackSelector.buildUponParameters()
                            .setMaxVideoBitrate(350_000)
                            .setMaxVideoSize(480, 270)
                            .setTrackTypeDisabled(C.TRACK_TYPE_AUDIO, true)
                            .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
            );

            DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
                    .setBufferDurationsMs(1_500, 3_000, 500, 1_000)
                    .build();

            previewPlayer = new ExoPlayer.Builder(this, renderersFactory)
                    .setTrackSelector(trackSelector)
                    .setLoadControl(loadControl)
                    .setMediaSourceFactory(new DefaultMediaSourceFactory(playbackDataSourceFactory))
                    .build();

            previewPlayer.setVolume(0f);
            previewPlayer.setPlayWhenReady(false);
            previewPlayer.setSeekParameters(SeekParameters.CLOSEST_SYNC);
            previewPlayer.setVideoTextureView(previewTextureView);

            previewPlayer.addListener(new Player.Listener() {
                @Override
                public void onRenderedFirstFrame() {
                    previewSpinner.setVisibility(View.GONE);
                }

                @Override
                public void onPlaybackStateChanged(int playbackState) {
                    if (playbackState == Player.STATE_READY) {
                        if (pendingPreviewSeekOnReady && isScrubbing && previewPlayer != null) {
                            pendingPreviewSeekOnReady = false;
                            try {
                                previewPlayer.seekTo(scrubTargetMs);
                            } catch (Exception ignored) {}
                        } else {
                            previewSpinner.setVisibility(View.GONE);
                        }
                    }
                }

                @Override
                public void onPlayerError(@NonNull PlaybackException error) {
                    Log.w(TAG, "Preview player error (ignored): " + error.getErrorCodeName());
                    previewSpinner.setVisibility(View.GONE);
                }
            });
        } catch (Exception e) {
            Log.w(TAG, "Could not initialize preview player", e);
            previewPlayer = null;
        }
    }

    private void preparePreviewStream(String url) {
        activePreviewUrl = url;
        previewPrepared = false;
        if (previewPlayer == null || isLive || "audio".equalsIgnoreCase(mediaType) || TextUtils.isEmpty(url)) {
            return;
        }
        try {
            previewPlayer.stop();
            MediaItem item = MediaItem.fromUri(Uri.parse(url));
            if (url.toLowerCase(Locale.US).contains(".m3u8")) {
                MediaSource src = new HlsMediaSource.Factory(playbackDataSourceFactory)
                        .setAllowChunklessPreparation(true)
                        .createMediaSource(item);
                previewPlayer.setMediaSource(src);
            } else {
                previewPlayer.setMediaItem(item);
            }
            previewPlayer.setVideoTextureView(previewTextureView);
            previewPlayer.prepare();
            previewPlayer.setPlayWhenReady(false);
            previewPrepared = true;
        } catch (Exception e) {
            Log.w(TAG, "Failed to prepare preview stream", e);
            previewPrepared = false;
        }
    }

    private void playPlaylistItem(int newIndex, long startPosMs) {
        if (newIndex < 0 || newIndex >= playlist.size()) return;
        handler.removeCallbacks(nextCountdownTask);
        cancelPreEndTrigger();
        cancelNextProgressAnim();
        nextOverlay.animate().cancel();
        nextOverlay.setVisibility(View.GONE);
        nextDismissedForEpisode = false;
        nextOverlayAtEnd = false;
        cancelScrubbing(false);
        playlistIndex = newIndex;
        playbackCompleted = false;
        restartedFromBeginning = false;
        lastKnownPositionMs = 0L;
        lastKnownDurationMs = 0L;
        startCurrentItem(startPosMs);
        sendPartySyncIfActive(true, startPosMs, "media", true);
    }

    private void startCurrentItem(long startPosMs) {
        startCurrentItem(startPosMs, true);
    }

    private void startCurrentItem(long startPosMs, boolean autoplay) {
        if (playlist.isEmpty()) {
            showError("No se encontró una fuente de reproducción válida.");
            return;
        }
        final int gen = ++resolveGeneration;
        final PlaylistEntry entry = playlist.get(playlistIndex);
        isSwitchingItem = true;
        activeMediaUrl = "";
        cancelPreEndTrigger();
        if (player != null) {
            player.stop();
            player.clearMediaItems();
        }
        resumePositionMs = startPosMs;
        boolean partyActive = watchPartyController != null && watchPartyController.isActive();
        appliedResumeSeek = !autoplay && !(partyActive && startPosMs > 0L);
        cancelScrubbing(false);
        errorOverlay.setVisibility(View.GONE);
        nextOverlay.setVisibility(View.GONE);
        renderedVideoFrame = false;
        openingOverlayShown = false;
        loadingArtwork.setImageDrawable(null);

        String displayTitle = TextUtils.isEmpty(entry.title) ? mainTitle : entry.title;
        String displaySub = TextUtils.isEmpty(entry.subtitle) ? mainSubtitle : entry.subtitle;
        loadingTitle.setText(displayTitle);
        setLoading(true);
        osdEyebrowView.setText(isLive ? "EN VIVO · OPEN RTV" : "OPEN RTV COLOMBIA");
        osdTitleView.setText(displayTitle);
        osdSubtitleView.setText(displaySub);
        osdSubtitleView.setVisibility(TextUtils.isEmpty(displaySub) ? View.GONE : View.VISIBLE);
        osdLiveBadge.setVisibility(isLive ? View.VISIBLE : View.GONE);

        previewTrackArea.setVisibility(isLive ? View.GONE : View.VISIBLE);
        cinemaTimeline.setVisibility(isLive ? View.GONE : View.VISIBLE);
        timeInfoRow.setVisibility(isLive ? View.GONE : View.VISIBLE);
        btnRew.setVisibility(isLive ? View.GONE : View.VISIBLE);
        btnFwd.setVisibility(isLive ? View.GONE : View.VISIBLE);
        btnPrev.setVisibility(playlistIndex > 0 ? View.VISIBLE : View.GONE);
        btnNext.setVisibility(playlistIndex + 1 < playlist.size() ? View.VISIBLE : View.GONE);
        btnCc.setVisibility(View.GONE);

        StringBuilder metaText = new StringBuilder();
        if (!TextUtils.isEmpty(metaYear)) metaText.append(metaYear);
        if (!TextUtils.isEmpty(entry.durationLabel) && !isLive) {
            if (metaText.length() > 0) metaText.append(" · ");
            metaText.append(entry.durationLabel);
        }
        if (metaText.length() > 0) {
            osdMetaBadge.setText(metaText.toString());
            osdMetaBadge.setVisibility(isPortraitMobileVideo() ? View.GONE : View.VISIBLE);
        } else {
            osdMetaBadge.setVisibility(View.GONE);
        }
        if (portraitInfoTitle != null) {
            portraitInfoTitle.setText(displayTitle);
        }
        if (portraitInfoMeta != null) {
            StringBuilder pMeta = new StringBuilder();
            if (metaText.length() > 0) pMeta.append(metaText);
            if (!TextUtils.isEmpty(displaySub)) {
                if (pMeta.length() > 0) pMeta.append(" · ");
                pMeta.append(displaySub);
            }
            if (pMeta.length() > 0) {
                portraitInfoMeta.setText(pMeta.toString());
                portraitInfoMeta.setVisibility(View.VISIBLE);
            } else {
                portraitInfoMeta.setVisibility(View.GONE);
            }
        }
        if (portraitLiveBadge != null) {
            portraitLiveBadge.setVisibility(isLive ? View.VISIBLE : View.GONE);
        }
        if (isPortraitMobileVideo()) {
            osdSubtitleView.setVisibility(View.GONE);
        }

        boolean audioMode = "audio".equalsIgnoreCase(mediaType);
        audioStage.setVisibility(audioMode ? View.VISIBLE : View.GONE);
        playerView.setVisibility(audioMode ? View.GONE : View.VISIBLE);
        previewTextureView.setVisibility(audioMode ? View.GONE : View.VISIBLE);
        previewAudioThumb.setVisibility(audioMode ? View.VISIBLE : View.GONE);

        if (audioMode) {
            audioBadgeView.setText(isLive ? "● RADIO EN VIVO" : "AUDIO · PÓDCAST");
            audioTitleView.setText(displayTitle);
            audioSubtitleView.setText(displaySub);
            audioSubtitleView.setVisibility(TextUtils.isEmpty(displaySub) ? View.GONE : View.VISIBLE);
            audioStatusView.setText("Conectando audio…");
            loadArtwork(entry.artworkUrl);
        } else if (!TextUtils.isEmpty(entry.artworkUrl)) {
            loadPreviewArtwork(entry.artworkUrl, gen);
        }

        executor.execute(() -> {
            String resolvedUrl = null;
            try {
                if (!TextUtils.isEmpty(entry.streamUrl)) {
                    resolvedUrl = safeMediaUrl(entry.streamUrl);
                } else if (!TextUtils.isEmpty(entry.assetId) && !TextUtils.isEmpty(baseUrlHls)) {
                    resolvedUrl = safeMediaUrl(baseUrlHls.replace("[node:field_asset_id]", entry.assetId.trim()));
                } else if (!TextUtils.isEmpty(entry.videoNodeId) && !TextUtils.isEmpty(cmsBaseUrl)) {
                    String aid = fetchAssetIdFromVideoNode(entry.videoNodeId.trim());
                    if (!TextUtils.isEmpty(aid) && !TextUtils.isEmpty(baseUrlHls)) {
                        entry.assetId = aid;
                        resolvedUrl = safeMediaUrl(baseUrlHls.replace("[node:field_asset_id]", aid));
                    }
                }
            } catch (Exception e) {
                Log.e(TAG, "Stream resolution failed", e);
            }

            final String finalUrl = resolvedUrl;
            runOnUiThread(() -> {
                if (isDestroyed() || gen != resolveGeneration || player == null) return;
                if (TextUtils.isEmpty(finalUrl)) {
                    setLoading(false);
                    showError("El flujo multimedia no está disponible en este momento para este título.");
                    return;
                }
                Log.i(TAG, "Playing media URL: " + finalUrl);
                long initialPosition = autoplay ? C.TIME_UNSET : startPosMs;
                OfflineDownloadManager odm = OfflineDownloadManager.getInstance(PlayerActivity.this);
                DownloadRequest offlineReq = odm.getCompletedDownloadRequest(finalUrl);
                if (offlineReq == null && !isLive) {
                    PlaylistEntry cur = playlist.isEmpty() ? null : playlist.get(playlistIndex);
                    String dlId = OfflineDownloadManager.buildDownloadId(itemId, cur != null ? cur.episodeId : "");
                    offlineReq = odm.getCompletedDownloadRequestById(dlId);
                }
                if (offlineReq != null) {
                    Log.i(TAG, "Playing OFFLINE cached download id=" + offlineReq.id);
                    MediaSource offlineSource = DownloadHelper.createMediaSource(offlineReq, playbackDataSourceFactory);
                    player.setMediaSource(offlineSource, initialPosition);
                } else {
                    MediaItem mediaItem = MediaItem.fromUri(Uri.parse(finalUrl));
                    if (finalUrl.toLowerCase(Locale.US).contains(".m3u8")) {
                        MediaSource hlsSource = new HlsMediaSource.Factory(playbackDataSourceFactory)
                                // Auto-exposed CEA-608 can be empty when the manifest declares no captions.
                                .setExtractorFactory(new DefaultHlsExtractorFactory(0, false))
                                .experimentalParseSubtitlesDuringExtraction(true)
                                .setAllowChunklessPreparation(false)
                                .createMediaSource(mediaItem);
                        player.setMediaSource(hlsSource, initialPosition);
                    } else {
                        player.setMediaItem(mediaItem, initialPosition);
                    }
                }
                activeMediaUrl = finalUrl;
                player.setPlayWhenReady(autoplay);
                player.prepare();
                previewPrepared = false;
                pendingPreviewSeekOnReady = false;
            });
        });
    }

    private String fetchAssetIdFromVideoNode(String nodeId) throws Exception {
        String base = !TextUtils.isEmpty(cmsBaseUrl) ? cmsBaseUrl : ProviderStore.getActiveCmsBaseUrl(this);
        if (TextUtils.isEmpty(base) || TextUtils.isEmpty(nodeId)) return null;
        URL url = new URL(base + "/api/v1/node/video/" + URLEncoder.encode(nodeId, "UTF-8"));
        HttpURLConnection conn = (HttpURLConnection) url.openConnection();
        conn.setConnectTimeout(12_000);
        conn.setReadTimeout(12_000);
        conn.setRequestProperty("User-Agent", USER_AGENT);
        int code = conn.getResponseCode();
        if (code != 200) throw new IllegalStateException("HTTP " + code);
        BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream()));
        StringBuilder sb = new StringBuilder();
        String line;
        while ((line = br.readLine()) != null) sb.append(line);
        br.close();
        conn.disconnect();
        JSONObject json = new JSONObject(sb.toString());
        JSONObject video = json.optJSONObject("video");
        if (video == null) return null;
        String aid = video.optString("assetid", "");
        return ("null".equalsIgnoreCase(aid) || aid.trim().isEmpty()) ? null : aid.trim();
    }

    private Bitmap decodeSampledBitmap(InputStream is, int reqW, int reqH) {
        try {
            java.io.ByteArrayOutputStream baos = new java.io.ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = is.read(buf)) != -1) {
                baos.write(buf, 0, n);
                if (baos.size() > 2 * 1024 * 1024) return null;
            }
            byte[] bytes = baos.toByteArray();
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);

            int inSample = 1;
            if (bounds.outHeight > reqH || bounds.outWidth > reqW) {
                int halfH = bounds.outHeight / 2;
                int halfW = bounds.outWidth / 2;
                while ((halfH / inSample) >= reqH && (halfW / inSample) >= reqW) {
                    inSample *= 2;
                }
            }
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = inSample;
            opts.inPreferredConfig = Bitmap.Config.RGB_565;
            return BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
        } catch (Exception e) {
            return null;
        }
    }

    private void loadArtwork(String rawUrl) {
        if (TextUtils.isEmpty(rawUrl)) return;
        final String safeUrl = safeMediaUrl(rawUrl);
        if (TextUtils.isEmpty(safeUrl)) return;
        final Bitmap cached = bitmapCache.get("art:" + safeUrl);
        if (cached != null && !cached.isRecycled()) {
            if (audioCoverView != null) audioCoverView.setImageBitmap(cached);
            if (previewAudioThumb != null) previewAudioThumb.setImageBitmap(cached);
            return;
        }
        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(safeUrl).openConnection();
                conn.setConnectTimeout(10_000);
                conn.setReadTimeout(10_000);
                conn.setRequestProperty("User-Agent", USER_AGENT);
                conn.setInstanceFollowRedirects(true);
                try (InputStream is = conn.getInputStream()) {
                    final Bitmap bmp = decodeSampledBitmap(is, 440, 440);
                    if (bmp != null) {
                        bitmapCache.put("art:" + safeUrl, bmp);
                        runOnUiThread(() -> {
                            if (!isDestroyed()) {
                                if (audioCoverView != null) audioCoverView.setImageBitmap(bmp);
                                if (previewAudioThumb != null) previewAudioThumb.setImageBitmap(bmp);
                            }
                        });
                    }
                }
            } catch (Exception e) {
                Log.w(TAG, "Artwork load failed: " + rawUrl, e);
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private void prefetchNextEpisodeAssetId() {
        if (isLive || playlistIndex + 1 >= playlist.size()) return;
        final PlaylistEntry next = playlist.get(playlistIndex + 1);
        if (!TextUtils.isEmpty(next.streamUrl) || !TextUtils.isEmpty(next.assetId) || TextUtils.isEmpty(next.videoNodeId)) {
            return;
        }
        final String nodeId = next.videoNodeId.trim();
        executor.execute(() -> {
            try {
                String aid = fetchAssetIdFromVideoNode(nodeId);
                if (!TextUtils.isEmpty(aid)) {
                    next.assetId = aid;
                }
            } catch (Exception ignored) {}
        });
    }

    private void openCastOverlay() {
        if (castList.isEmpty() && TextUtils.isEmpty(mainSynopsis)) return;
        if (!castAvatarsLoaded) {
            castAvatarsLoaded = true;
            for (CastEntry ce : castList) {
                if (!TextUtils.isEmpty(ce.photoUrl) && ce.cardAvatarView != null && ce.cardInitialsView != null) {
                    loadCastAvatar(ce.photoUrl, ce.cardAvatarView, ce.cardInitialsView);
                }
            }
        }
        cancelScrubbing(false);
        hideOsdImmediately();
        activeDetailActor = null;
        actorDetailContainer.setVisibility(View.GONE);
        castListContainer.setVisibility(View.VISIBLE);
        castOverlay.setVisibility(View.VISIBLE);
        castOverlay.setAlpha(0f);
        castOverlay.animate().alpha(1f).setDuration(180).start();
        wasPlayingBeforeCast = player != null && player.isPlaying();
        if (player != null) player.pause();
        if (firstCastCardView != null) {
            firstCastCardView.requestFocus();
        } else {
            btnCastClose.requestFocus();
        }
    }

    private void openDiscussion() {
        if (discussion != null || playerView == null) return;
        if (watchPartyPane != null) closeWatchPartyPane(false, false);
        cancelScrubbing(false);
        hideOsdImmediately();
        FrameLayout stage = (FrameLayout) playerView.getParent();
        int paneWidth = TvDiscussion.paneWidth(this, stage.getWidth());
        if (paneWidth <= 0) return;
        FrameLayout.LayoutParams video = (FrameLayout.LayoutParams) playerView.getLayoutParams();
        video.rightMargin = paneWidth;
        playerView.setLayoutParams(video);
        if (partyHudBar != null) {
            FrameLayout.LayoutParams hudLp = (FrameLayout.LayoutParams) partyHudBar.getLayoutParams();
            hudLp.rightMargin = paneWidth + dp(16);
            partyHudBar.setLayoutParams(hudLp);
        }
        discussion = new TvDiscussion(this, itemId, mainTitle, this::closeDiscussion);
        stage.addView(discussion, new FrameLayout.LayoutParams(paneWidth,
                FrameLayout.LayoutParams.MATCH_PARENT, Gravity.RIGHT));
        discussion.start();
    }

    private void closeDiscussion() {
        closeDiscussion(true);
    }

    private void closeDiscussion(boolean restoreOsd) {
        if (discussion == null) return;
        TvDiscussion panel = discussion;
        discussion = null;
        panel.release();
        ((FrameLayout) panel.getParent()).removeView(panel);
        FrameLayout.LayoutParams video = (FrameLayout.LayoutParams) playerView.getLayoutParams();
        video.rightMargin = 0;
        playerView.setLayoutParams(video);
        if (partyHudBar != null) {
            FrameLayout.LayoutParams hudLp = (FrameLayout.LayoutParams) partyHudBar.getLayoutParams();
            hudLp.rightMargin = dp(isTvMode ? 28 : 16);
            partyHudBar.setLayoutParams(hudLp);
        }
        if (restoreOsd && !isFinishing()) {
            showOsd(false);
            if (btnComments != null) btnComments.requestFocus();
        }
    }

    private void openWatchPartyPane(boolean stealFocus) {
        if (watchPartyPane != null || playerView == null) return;
        if (discussion != null) closeDiscussion(false);
        if (stealFocus) {
            cancelScrubbing(false);
            hideOsdImmediately();
        }
        FrameLayout stage = (FrameLayout) playerView.getParent();
        int stageW = stage.getWidth();
        if (stageW <= 0) stageW = getResources().getDisplayMetrics().widthPixels;
        int paneWidth = TvDiscussion.paneWidth(this, stageW);
        if (paneWidth <= 0) return;
        FrameLayout.LayoutParams video = (FrameLayout.LayoutParams) playerView.getLayoutParams();
        video.rightMargin = paneWidth;
        playerView.setLayoutParams(video);
        if (partyHudBar != null) partyHudBar.setVisibility(View.GONE);
        watchPartyPane = new TvWatchPartyPane(this, new TvWatchPartyPane.Actions() {
            @Override
            public void onToggleMic() {
                if (watchPartyController != null) watchPartyController.toggleMic();
            }

            @Override
            public void onToggleDeafen() {
                partyDeafened = !partyDeafened;
                if (watchPartyController != null) watchPartyController.setDeafened(partyDeafened);
                if (watchPartyPane != null && watchPartyController != null) {
                    watchPartyPane.updateSnapshot(watchPartyController.getLastSnapshot(), partyDeafened);
                }
            }

            @Override
            public void onWriteMessage() {
                openPartyChatInputDialog();
            }

            @Override
            public void onSendReaction(String emoji) {
                if (watchPartyController != null) watchPartyController.sendReaction(emoji);
            }

            @Override
            public void onLeaveRoom() {
                watchPartyPaneDismissedByUser = false;
                watchPartyActiveCode = "";
                closeWatchPartyPane(true, false);
                if (watchPartyController != null) watchPartyController.leave();
            }

            @Override
            public void onClose() {
                closeWatchPartyPane(true, true);
            }
        });
        stage.addView(watchPartyPane, new FrameLayout.LayoutParams(paneWidth,
                FrameLayout.LayoutParams.MATCH_PARENT, Gravity.RIGHT));
        if (watchPartyController != null && watchPartyController.getLastSnapshot() != null) {
            watchPartyPane.updateSnapshot(watchPartyController.getLastSnapshot(), partyDeafened);
        }
        if (stealFocus) {
            watchPartyPane.focusInitial();
        }
    }

    private void closeWatchPartyPane(boolean restoreOsd, boolean dismissedByUser) {
        if (dismissedByUser) watchPartyPaneDismissedByUser = true;
        if (watchPartyPane == null) return;
        TvWatchPartyPane pane = watchPartyPane;
        watchPartyPane = null;
        pane.release();
        ((FrameLayout) pane.getParent()).removeView(pane);
        FrameLayout.LayoutParams video = (FrameLayout.LayoutParams) playerView.getLayoutParams();
        video.rightMargin = 0;
        playerView.setLayoutParams(video);
        updatePartyHud(watchPartyController != null ? watchPartyController.getLastSnapshot() : null);
        if (restoreOsd && !isFinishing()) {
            showOsd(false);
            if (btnWatchParty != null) btnWatchParty.requestFocus();
        }
    }

    private void closeCastOverlay() {
        if (castOverlay.getVisibility() != View.VISIBLE) return;
        activeDetailActor = null;
        actorDetailContainer.setVisibility(View.GONE);
        castListContainer.setVisibility(View.VISIBLE);
        castOverlay.setVisibility(View.GONE);
        if (wasPlayingBeforeCast && player != null) {
            player.play();
        }
        showOsd(true);
    }

    private void showCastListView() {
        activeDetailActor = null;
        actorDetailSpinner.setVisibility(View.GONE);
        actorDetailContainer.setVisibility(View.GONE);
        castListContainer.setVisibility(View.VISIBLE);
        View restore = lastFocusedCastCard != null ? lastFocusedCastCard : firstCastCardView;
        if (restore != null) {
            restore.requestFocus();
        } else {
            btnCastClose.requestFocus();
        }
    }

    private void showActorDetail(CastEntry ce, View sourceCard) {
        if (ce == null) return;
        lastFocusedCastCard = sourceCard;
        activeDetailActor = ce;

        castListContainer.setVisibility(View.GONE);
        actorDetailContainer.setVisibility(View.VISIBLE);
        actorDetailContainer.setAlpha(0f);
        actorDetailContainer.animate().alpha(1f).setDuration(160).start();

        actorDetailName.setText(ce.name);
        boolean isDir = "Dirección".equalsIgnoreCase(ce.role);
        actorDetailRole.setText(ce.role.toUpperCase(Locale.US));
        actorDetailRole.setTextColor(isDir ? COLOR_CYAN : COLOR_GOLD);
        GradientDrawable rBg = new GradientDrawable();
        rBg.setCornerRadius(dp(6));
        rBg.setColor(isDir ? Color.parseColor("#2E00EAFF") : Color.parseColor("#2EF3D333"));
        actorDetailRole.setBackground(rBg);

        String headline = !TextUtils.isEmpty(ce.knownFor) ? ce.knownFor : ce.bio;
        if (!TextUtils.isEmpty(headline)) {
            actorDetailKnownFor.setText(headline);
            actorDetailKnownFor.setVisibility(View.VISIBLE);
        } else {
            actorDetailKnownFor.setVisibility(View.GONE);
        }

        actorDetailInitials.setText(getInitials(ce.name));
        actorDetailInitials.setVisibility(View.VISIBLE);
        actorDetailAvatar.setImageDrawable(null);
        actorDetailAvatar.setVisibility(View.INVISIBLE);
        if (!TextUtils.isEmpty(ce.photoUrl)) {
            loadCastAvatar(ce.photoUrl, actorDetailAvatar, actorDetailInitials);
        }

        updateActorSourceLabel(ce);

        boolean needsEnrich = isDeviceOnline() && (TextUtils.isEmpty(ce.fullBio) || ce.fullBio.length() < 60 || TextUtils.isEmpty(ce.photoUrl)) && !ce.wikiFetched;
        if (needsEnrich) {
            actorDetailSpinner.setVisibility(View.VISIBLE);
            actorDetailBio.setText(!TextUtils.isEmpty(ce.fullBio)
                    ? ce.fullBio
                    : (!TextUtils.isEmpty(ce.bio) ? ce.bio : "Consultando fuentes públicas…"));
            fetchActorMultiSource(ce);
        } else {
            actorDetailSpinner.setVisibility(View.GONE);
            if (!TextUtils.isEmpty(ce.fullBio)) {
                actorDetailBio.setText(ce.fullBio);
            } else {
                actorDetailBio.setText(!TextUtils.isEmpty(ce.bio)
                        ? ce.bio
                        : "Participa en «" + mainTitle + "» en el rol de " + ce.role.toLowerCase(Locale.ROOT) + ".");
            }
        }

        btnActorMore.requestFocus();
    }

    private void openActorBiography() {
        CastEntry actor = activeDetailActor;
        if (actor == null || actorBiography != null) return;
        String summary = !TextUtils.isEmpty(actor.fullBio) ? actor.fullBio : actor.bio;
        ActorBiography reader = new ActorBiography(this, actor.name, summary, actor.source, () -> {
            actorBiography = null;
            if (activeDetailActor == actor) btnActorMore.requestFocus();
        });
        actorBiography = reader;
        reader.show();
        loadCastAvatar(actor.photoUrl, reader.portrait, null);
        if (actor.article != null) {
            reader.showArticle(actor.article);
            if (TextUtils.isEmpty(actor.photoUrl)) loadCastAvatar(actor.article.photoUrl, reader.portrait, null);
            return;
        }
        executor.execute(() -> {
            ActorBiography.Article article = fetchActorArticle(actor.name, "es");
            if (article == null && actor.source != null && actor.source.contains("Wikipedia (EN)")) {
                article = fetchActorArticle(actor.name, "en");
            }
            ActorBiography.Article result = article;
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                if (result != null) actor.article = result;
                if (actorBiography != reader) return;
                if (result != null) {
                    reader.showArticle(result);
                    if (TextUtils.isEmpty(actor.photoUrl)) loadCastAvatar(result.photoUrl, reader.portrait, null);
                } else {
                    reader.showSummary(!TextUtils.isEmpty(actor.fullBio) ? actor.fullBio : actor.bio, actor.source);
                }
            });
        });
    }

    private ActorBiography.Article fetchActorArticle(String name, String language) {
        String url = "https://" + language + ".wikipedia.org/w/api.php?action=query"
                + "&prop=extracts%7Cpageprops%7Cpageimages&piprop=thumbnail&pithumbsize=320"
                + "&redirects=1&explaintext=1&exsectionformat=wiki"
                + "&format=json&formatversion=2&titles=" + Uri.encode(name);
        try {
            String response = httpGetString(url, 6000);
            if (response == null) return null;
            JSONObject page = new JSONObject(response).getJSONObject("query").getJSONArray("pages").getJSONObject(0);
            JSONObject props = page.optJSONObject("pageprops");
            String title = page.optString("title", "");
            long pageId = page.optLong("pageid", 0);
            String candidate = normalizeForMatch(title.replaceFirst("\\s*\\([^)]*\\)$", ""));
            String extract = page.optString("extract", "");
            String intro = normalizeForMatch(extract.substring(0, Math.min(extract.length(), 500)));
            if (pageId <= 0 || (props != null && props.has("disambiguation"))
                    || !candidate.equals(normalizeForMatch(name))
                    || !intro.matches(".*\\b(actor|actriz|actores|actress|actors|director|directora|filmmaker|cineasta|comedian|guionista)\\b.*")) {
                return null;
            }
            JSONObject thumbnail = page.optJSONObject("thumbnail");
            String photoUrl = thumbnail == null ? "" : safeMediaUrl(thumbnail.optString("source", ""));
            return new ActorBiography.Article(extract, language, pageId, photoUrl);
        } catch (JSONException ignored) {
            return null;
        }
    }

    private void updateActorSourceLabel(CastEntry ce) {
        if (actorDetailSource == null) return;
        if (ce != null && !TextUtils.isEmpty(ce.source)) {
            actorDetailSource.setText("Fuentes: " + ce.source);
            actorDetailSource.setVisibility(View.VISIBLE);
        } else {
            actorDetailSource.setVisibility(View.GONE);
        }
    }

    private String httpGetString(String urlStr, int timeoutMs) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(timeoutMs);
            conn.setReadTimeout(timeoutMs);
            conn.setRequestProperty("User-Agent", USER_AGENT);
            conn.setRequestProperty("Accept", "application/json");
            conn.setInstanceFollowRedirects(true);
            if (conn.getResponseCode() == 200) {
                BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), "UTF-8"));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
                br.close();
                return sb.toString();
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
        return null;
    }

    private String normalizeForMatch(String s) {
        if (s == null) return "";
        String n = java.text.Normalizer.normalize(s.toLowerCase(Locale.ROOT), java.text.Normalizer.Form.NFD);
        return n.replaceAll("\\p{M}+", "").replaceAll("[^a-z0-9\\s]", " ").replaceAll("\\s+", " ").trim();
    }

    private String formatLifeSpanJava(String birth, String death) {
        String by = (birth != null) ? birth.replaceFirst("^\\+", "") : "";
        String dy = (death != null) ? death.replaceFirst("^\\+", "") : "";
        if (by.length() >= 4) by = by.substring(0, 4); else by = "";
        if (dy.length() >= 4) dy = dy.substring(0, 4); else dy = "";
        if (by.matches("\\d{4}") && dy.matches("\\d{4}")) return by + "–" + dy;
        if (by.matches("\\d{4}")) return "n. " + by;
        if (dy.matches("\\d{4}")) return "f. " + dy;
        return "";
    }

    private void addSourceUnique(List<String> list, String src) {
        if (!TextUtils.isEmpty(src) && !list.contains(src)) list.add(src);
    }

    private void fetchActorMultiSource(CastEntry ce) {
        executor.execute(() -> {
            String fetchedExtract = ce.fullBio != null ? ce.fullBio : "";
            String fetchedDesc = ce.bio != null ? ce.bio : "";
            String fetchedPhoto = ce.photoUrl != null ? ce.photoUrl : "";
            String lifeSpan = "";
            String countryName = "";
            String wdDesc = "";
            String enWikiTitle = "";
            int tvMazeId = -1;
            List<String> credits = new ArrayList<>();
            List<String> sources = new ArrayList<>();
            if (!TextUtils.isEmpty(ce.source)) {
                for (String s : ce.source.split("·")) {
                    addSourceUnique(sources, s.trim());
                }
            }

            try {
                String tNorm = normalizeForMatch(ce.name);
                String slug = URLEncoder.encode(ce.name.trim().replace(" ", "_"), "UTF-8");

                // 1. Wikipedia ES exact summary
                if (fetchedExtract.length() < 60 || fetchedPhoto.isEmpty()) {
                    String raw = httpGetString("https://es.wikipedia.org/api/rest_v1/page/summary/" + slug, 5000);
                    if (raw != null) {
                        JSONObject json = new JSONObject(raw);
                        if (!"disambiguation".equalsIgnoreCase(json.optString("type", ""))) {
                            String desc = json.optString("description", "").trim();
                            if (!desc.isEmpty() && !desc.toLowerCase(Locale.ROOT).contains("desambiguación") && fetchedDesc.isEmpty()) {
                                fetchedDesc = desc;
                            }
                            String ext = json.optString("extract", "").trim();
                            if (!ext.isEmpty() && fetchedExtract.length() < 60) {
                                fetchedExtract = ext.length() > 520 ? ext.substring(0, 520) + "…" : ext;
                            }
                            JSONObject thumb = json.optJSONObject("thumbnail");
                            if (thumb != null && fetchedPhoto.isEmpty()) {
                                fetchedPhoto = safeMediaUrl(thumb.optString("source", ""));
                            }
                            addSourceUnique(sources, "Wikipedia");
                        }
                    }
                }

                // 2. Wikipedia ES search fallback
                if (fetchedExtract.length() < 60) {
                    String q = URLEncoder.encode(ce.name + " actor OR actriz OR director OR cine", "UTF-8");
                    String raw = httpGetString("https://es.wikipedia.org/w/api.php?action=query&list=search&srsearch=" + q + "&srlimit=3&format=json&origin=*", 4500);
                    if (raw != null) {
                        JSONObject json = new JSONObject(raw);
                        JSONObject query = json.optJSONObject("query");
                        JSONArray hits = query != null ? query.optJSONArray("search") : null;
                        if (hits != null) {
                            for (int i = 0; i < hits.length(); i++) {
                                JSONObject h = hits.optJSONObject(i);
                                if (h == null) continue;
                                String title = h.optString("title", "");
                                String hn = normalizeForMatch(title);
                                if (hn.equals(tNorm) || hn.startsWith(tNorm + " ")) {
                                    String hSlug = URLEncoder.encode(title.trim().replace(" ", "_"), "UTF-8");
                                    String sumRaw = httpGetString("https://es.wikipedia.org/api/rest_v1/page/summary/" + hSlug, 4500);
                                    if (sumRaw != null) {
                                        JSONObject sum = new JSONObject(sumRaw);
                                        if (!"disambiguation".equalsIgnoreCase(sum.optString("type", ""))) {
                                            String ext = sum.optString("extract", "").trim();
                                            if (!ext.isEmpty()) {
                                                fetchedExtract = ext.length() > 520 ? ext.substring(0, 520) + "…" : ext;
                                            }
                                            String desc = sum.optString("description", "").trim();
                                            if (fetchedDesc.isEmpty() && !desc.isEmpty() && !desc.toLowerCase(Locale.ROOT).contains("desambiguación")) {
                                                fetchedDesc = desc;
                                            }
                                            JSONObject thumb = sum.optJSONObject("thumbnail");
                                            if (fetchedPhoto.isEmpty() && thumb != null) {
                                                fetchedPhoto = safeMediaUrl(thumb.optString("source", ""));
                                            }
                                            addSourceUnique(sources, "Wikipedia");
                                            break;
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                // 3. TVMaze people search + cast credits
                if (fetchedExtract.length() < 60 || fetchedPhoto.isEmpty()) {
                    String tmRaw = httpGetString("https://api.tvmaze.com/search/people?q=" + URLEncoder.encode(ce.name, "UTF-8"), 4500);
                    if (tmRaw != null) {
                        JSONArray arr = new JSONArray(tmRaw);
                        for (int i = 0; i < arr.length(); i++) {
                            JSONObject p = arr.optJSONObject(i) != null ? arr.optJSONObject(i).optJSONObject("person") : null;
                            if (p == null) continue;
                            String pn = normalizeForMatch(p.optString("name", ""));
                            if (pn.equals(tNorm)) {
                                tvMazeId = p.optInt("id", -1);
                                JSONObject img = p.optJSONObject("image");
                                if (fetchedPhoto.isEmpty() && img != null) {
                                    fetchedPhoto = safeMediaUrl(img.optString("medium", img.optString("original", "")));
                                }
                                if (lifeSpan.isEmpty()) {
                                    lifeSpan = formatLifeSpanJava(p.optString("birthday", ""), p.optString("deathday", ""));
                                }
                                JSONObject ctry = p.optJSONObject("country");
                                if (ctry != null) countryName = ctry.optString("name", "");
                                addSourceUnique(sources, "TVMaze");
                                break;
                            }
                        }
                    }
                }

                // 4. Wikidata ES search + EntityData (Spanish desc, lifespan, Wikimedia Commons P18 photo, enwiki sitelink)
                if (fetchedExtract.length() < 60 || fetchedPhoto.isEmpty()) {
                    String wdSearchRaw = httpGetString("https://www.wikidata.org/w/api.php?action=wbsearchentities&search=" + URLEncoder.encode(ce.name, "UTF-8") + "&language=es&limit=4&format=json&origin=*", 4500);
                    if (wdSearchRaw != null) {
                        JSONObject wdSearch = new JSONObject(wdSearchRaw);
                        JSONArray hits = wdSearch.optJSONArray("search");
                        String bestId = "";
                        if (hits != null) {
                            String fallbackId = "";
                            for (int i = 0; i < hits.length(); i++) {
                                JSONObject h = hits.optJSONObject(i);
                                if (h == null) continue;
                                String ln = normalizeForMatch(h.optString("label", ""));
                                if (!ln.equals(tNorm) && !ln.contains(tNorm)) continue;
                                String desc = h.optString("description", "").toLowerCase(Locale.ROOT);
                                if (fallbackId.isEmpty()) fallbackId = h.optString("id", "");
                                if (desc.matches(".*(actor|actriz|director|cine|televis|music|guion|product|colomb).*")) {
                                    bestId = h.optString("id", "");
                                    break;
                                }
                            }
                            if (bestId.isEmpty()) bestId = fallbackId;
                        }
                        if (!bestId.isEmpty()) {
                            String entRaw = httpGetString("https://www.wikidata.org/wiki/Special:EntityData/" + URLEncoder.encode(bestId, "UTF-8") + ".json", 4500);
                            if (entRaw != null) {
                                JSONObject entRoot = new JSONObject(entRaw);
                                JSONObject ents = entRoot.optJSONObject("entities");
                                JSONObject ent = ents != null ? ents.optJSONObject(bestId) : null;
                                if (ent != null) {
                                    JSONObject descs = ent.optJSONObject("descriptions");
                                    if (descs != null) {
                                        JSONObject dEs = descs.optJSONObject("es");
                                        JSONObject dEn = descs.optJSONObject("en");
                                        if (dEs != null) wdDesc = dEs.optString("value", "");
                                        if (wdDesc.isEmpty() && dEn != null) wdDesc = dEn.optString("value", "");
                                    }
                                    JSONObject claims = ent.optJSONObject("claims");
                                    if (claims != null) {
                                        if (lifeSpan.isEmpty()) {
                                            String b = extractWikidataTime(claims, "P569");
                                            String d = extractWikidataTime(claims, "P570");
                                            lifeSpan = formatLifeSpanJava(b, d);
                                        }
                                        if (fetchedPhoto.isEmpty()) {
                                            String imgFile = extractWikidataString(claims, "P18");
                                            if (!imgFile.isEmpty()) {
                                                fetchedPhoto = safeMediaUrl("https://commons.wikimedia.org/wiki/Special:FilePath/" + URLEncoder.encode(imgFile, "UTF-8") + "?width=320");
                                            }
                                        }
                                    }
                                    JSONObject sl = ent.optJSONObject("sitelinks");
                                    if (sl != null && sl.optJSONObject("enwiki") != null) {
                                        enWikiTitle = sl.optJSONObject("enwiki").optString("title", "");
                                    }
                                    if (!wdDesc.isEmpty() || !fetchedPhoto.isEmpty() || !lifeSpan.isEmpty()) {
                                        addSourceUnique(sources, "Wikidata");
                                    }
                                }
                            }
                        }
                    }
                }

                // 5. English Wikipedia summary fallback
                if (fetchedExtract.length() < 60) {
                    String enSlug = !enWikiTitle.isEmpty()
                            ? URLEncoder.encode(enWikiTitle.trim().replace(" ", "_"), "UTF-8")
                            : slug;
                    String enRaw = httpGetString("https://en.wikipedia.org/api/rest_v1/page/summary/" + enSlug, 4500);
                    if (enRaw != null) {
                        JSONObject enJson = new JSONObject(enRaw);
                        if (!"disambiguation".equalsIgnoreCase(enJson.optString("type", ""))) {
                            String ext = enJson.optString("extract", "").trim();
                            if (!ext.isEmpty()) {
                                fetchedExtract = ext.length() > 520 ? ext.substring(0, 520) + "…" : ext;
                            }
                            if (fetchedDesc.isEmpty()) {
                                String desc = enJson.optString("description", "").trim();
                                if (!desc.isEmpty()) fetchedDesc = desc;
                            }
                            JSONObject thumb = enJson.optJSONObject("thumbnail");
                            if (fetchedPhoto.isEmpty() && thumb != null) {
                                fetchedPhoto = safeMediaUrl(thumb.optString("source", ""));
                            }
                            addSourceUnique(sources, "Wikipedia (EN)");
                        }
                    }
                }

                // 6. TVMaze cast credits for extra context when bio is still sparse
                if (tvMazeId > 0 && fetchedExtract.length() < 110) {
                    String ccRaw = httpGetString("https://api.tvmaze.com/people/" + tvMazeId + "/castcredits?embed=show", 4000);
                    if (ccRaw != null) {
                        JSONArray arr = new JSONArray(ccRaw);
                        for (int i = 0; i < arr.length() && credits.size() < 5; i++) {
                            JSONObject emb = arr.optJSONObject(i) != null ? arr.optJSONObject(i).optJSONObject("_embedded") : null;
                            JSONObject sh = emb != null ? emb.optJSONObject("show") : null;
                            String sn = sh != null ? sh.optString("name", "").trim() : "";
                            if (!sn.isEmpty() && !credits.contains(sn)) credits.add(sn);
                        }
                        if (!credits.isEmpty()) addSourceUnique(sources, "TVMaze");
                    }
                }
            } catch (Exception ignored) {}

            // Compose clean Spanish fallback bio if no long extract was found
            if (fetchedDesc.isEmpty()) {
                if (!wdDesc.isEmpty()) fetchedDesc = wdDesc;
                else if (!ce.knownFor.isEmpty()) fetchedDesc = ce.knownFor;
                else if (!countryName.isEmpty()) fetchedDesc = ce.role + " · " + countryName;
            }
            if (fetchedExtract.length() < 60) {
                StringBuilder fb = new StringBuilder();
                String base = !wdDesc.isEmpty() ? wdDesc : (!fetchedDesc.isEmpty() ? fetchedDesc : ("Dirección".equalsIgnoreCase(ce.role) ? "Dirección" : "Intérprete"));
                base = base.substring(0, 1).toUpperCase(Locale.ROOT) + base.substring(1);
                fb.append(base);
                if (!lifeSpan.isEmpty()) fb.append(" (").append(lifeSpan).append(")");
                if (!countryName.isEmpty() && !base.toLowerCase(Locale.ROOT).contains(countryName.toLowerCase(Locale.ROOT))) {
                    fb.append(" — ").append(countryName);
                }
                fb.append(".");
                if (!credits.isEmpty()) {
                    fb.append(" También participó en: ").append(TextUtils.join(", ", credits)).append(".");
                } else if (!ce.knownFor.isEmpty() && !base.toLowerCase(Locale.ROOT).contains(ce.knownFor.toLowerCase(Locale.ROOT))) {
                    fb.append(" Reconocido por: ").append(ce.knownFor).append(".");
                }
                fetchedExtract = fb.toString();
            }

            ce.wikiFetched = true;
            if (!fetchedExtract.isEmpty()) ce.fullBio = fetchedExtract;
            if (!fetchedDesc.isEmpty()) ce.bio = fetchedDesc;
            if (!fetchedPhoto.isEmpty()) ce.photoUrl = fetchedPhoto;
            if (!sources.isEmpty()) ce.source = TextUtils.join(" · ", sources);

            final String fPhoto = fetchedPhoto;
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                if (!TextUtils.isEmpty(fPhoto) && ce.cardAvatarView != null && ce.cardAvatarView.getVisibility() != View.VISIBLE) {
                    loadCastAvatar(fPhoto, ce.cardAvatarView, ce.cardInitialsView);
                }
                if (activeDetailActor != ce) return;
                actorDetailSpinner.setVisibility(View.GONE);
                actorDetailBio.setText(!TextUtils.isEmpty(ce.fullBio)
                        ? ce.fullBio
                        : "Participa en «" + mainTitle + "» en el rol de " + ce.role.toLowerCase(Locale.ROOT) + ".");
                String hl = !TextUtils.isEmpty(ce.knownFor) ? ce.knownFor : ce.bio;
                if (!TextUtils.isEmpty(hl)) {
                    actorDetailKnownFor.setText(hl);
                    actorDetailKnownFor.setVisibility(View.VISIBLE);
                }
                updateActorSourceLabel(ce);
                if (!TextUtils.isEmpty(fPhoto) && actorDetailAvatar.getVisibility() != View.VISIBLE) {
                    loadCastAvatar(fPhoto, actorDetailAvatar, actorDetailInitials);
                }
                if (!TextUtils.isEmpty(fPhoto) && actorBiography != null && actorBiography.portrait.getVisibility() != View.VISIBLE) {
                    loadCastAvatar(fPhoto, actorBiography.portrait, null);
                }
            });
        });
    }

    private String extractWikidataTime(JSONObject claims, String prop) {
        try {
            JSONArray arr = claims.optJSONArray(prop);
            if (arr == null || arr.length() == 0) return "";
            JSONObject ms = arr.optJSONObject(0).optJSONObject("mainsnak");
            JSONObject dv = ms != null ? ms.optJSONObject("datavalue") : null;
            JSONObject val = dv != null ? dv.optJSONObject("value") : null;
            return val != null ? val.optString("time", "") : "";
        } catch (Exception e) {
            return "";
        }
    }

    private String extractWikidataString(JSONObject claims, String prop) {
        try {
            JSONArray arr = claims.optJSONArray(prop);
            if (arr == null || arr.length() == 0) return "";
            JSONObject ms = arr.optJSONObject(0).optJSONObject("mainsnak");
            JSONObject dv = ms != null ? ms.optJSONObject("datavalue") : null;
            return dv != null ? dv.optString("value", "") : "";
        } catch (Exception e) {
            return "";
        }
    }

    private String getInitials(String name) {
        if (TextUtils.isEmpty(name)) return "?";
        String[] parts = name.trim().split("\\s+");
        if (parts.length == 1) {
            return parts[0].substring(0, Math.min(2, parts[0].length())).toUpperCase(Locale.US);
        }
        return (parts[0].substring(0, 1) + parts[parts.length - 1].substring(0, 1)).toUpperCase(Locale.US);
    }

    private void loadCastAvatar(String rawUrl, ImageView target, TextView initialsFallback) {
        final String safeUrl = safeMediaUrl(rawUrl);
        if (TextUtils.isEmpty(safeUrl)) return;
        final Bitmap cached = bitmapCache.get("av:" + safeUrl);
        if (cached != null && !cached.isRecycled()) {
            target.setImageBitmap(cached);
            target.setVisibility(View.VISIBLE);
            if (initialsFallback != null) initialsFallback.setVisibility(View.GONE);
            return;
        }
        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(safeUrl).openConnection();
                conn.setConnectTimeout(7_000);
                conn.setReadTimeout(7_000);
                conn.setRequestProperty("User-Agent", USER_AGENT);
                try (InputStream is = conn.getInputStream()) {
                    final Bitmap bmp = decodeSampledBitmap(is, 216, 216);
                    if (bmp != null) {
                        bitmapCache.put("av:" + safeUrl, bmp);
                        runOnUiThread(() -> {
                            if (!isDestroyed()) {
                                target.setImageBitmap(bmp);
                                target.setVisibility(View.VISIBLE);
                                if (initialsFallback != null) initialsFallback.setVisibility(View.GONE);
                            }
                        });
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private void loadPreviewArtwork(String rawUrl, int generation) {
        final String safeUrl = safeMediaUrl(rawUrl);
        if (TextUtils.isEmpty(safeUrl)) return;
        final Bitmap cached = bitmapCache.get("prev:" + safeUrl);
        if (cached != null && !cached.isRecycled()) {
            previewAudioThumb.setImageBitmap(cached);
            loadingArtwork.setImageBitmap(cached);
            return;
        }
        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(safeUrl).openConnection();
                conn.setConnectTimeout(8_000);
                conn.setReadTimeout(8_000);
                conn.setRequestProperty("User-Agent", USER_AGENT);
                try (InputStream is = conn.getInputStream()) {
                    final Bitmap bmp = decodeSampledBitmap(is, 960, 540);
                    if (bmp != null) {
                        bitmapCache.put("prev:" + safeUrl, bmp);
                        runOnUiThread(() -> {
                            if (!isDestroyed() && generation == resolveGeneration) {
                                previewAudioThumb.setImageBitmap(bmp);
                                loadingArtwork.setImageBitmap(bmp);
                            }
                        });
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    /* ===================== Netflix-Style Scrubbing Engine ===================== */

    private long computeScrubStepMs(int repeatCount) {
        if (repeatCount < 4) return 10_000L;
        if (repeatCount < 10) return 30_000L;
        return 60_000L;
    }

    private void startOrStepScrubbing(long deltaMs, int repeatCount) {
        if (player == null || isLive) return;
        long dur = player.getDuration();
        if (dur <= 0) {
            seekRelative(deltaMs);
            return;
        }

        if (!isScrubbing) {
            isScrubbing = true;
            scrubOriginMs = Math.max(0L, player.getCurrentPosition());
            scrubTargetMs = scrubOriginMs;
            wasPlayingBeforeScrub = player.isPlaying();
            player.pause();
            pendingPreviewSeekOnReady = true;
            ensurePreviewPlayerReady();
        }

        scrubTargetMs = Math.max(0L, Math.min(dur, scrubTargetMs + deltaMs));
        showOsd(false);
        handler.removeCallbacks(hideOsdTask);
        cinemaTimeline.requestFocus();
        updateTimelineHint(true);
        updateScrubUI(dur, repeatCount == 0);
    }

    private void updateScrubUI(long dur, boolean immediateSeek) {
        float fraction = Math.max(0f, Math.min(1f, scrubTargetMs / (float) dur));
        float originFraction = Math.max(0f, Math.min(1f, scrubOriginMs / (float) dur));
        cinemaTimeline.setScrubbing(true, originFraction);
        cinemaTimeline.setProgress(fraction);

        timeCurrentView.setText(formatMs(scrubTargetMs));
        long remaining = Math.max(0L, dur - scrubTargetMs);
        timeTotalView.setText("-" + formatMs(remaining) + "  ·  " + formatMs(dur));

        previewTimeView.setText(formatMs(scrubTargetMs));
        long delta = scrubTargetMs - scrubOriginMs;
        String sign = delta >= 0 ? "+" : "-";
        previewDeltaView.setText(sign + formatMs(Math.abs(delta)));

        positionPreviewCard(dur);

        previewCard.setVisibility(View.VISIBLE);
        previewCard.setAlpha(1f);

        if (!"audio".equalsIgnoreCase(mediaType) && previewPlayer != null && previewPrepared) {
            pendingPreviewSeekMs = scrubTargetMs;
            handler.removeCallbacks(previewSeekRunnable);
            if (immediateSeek) {
                handler.post(previewSeekRunnable);
            } else {
                handler.postDelayed(previewSeekRunnable, PREVIEW_SEEK_DEBOUNCE_MS);
            }
        }
    }

    private void positionPreviewCard(long dur) {
        if (dur <= 0) return;
        int trackW = previewTrackArea.getWidth();
        if (trackW <= 0) {
            previewTrackArea.post(() -> {
                if (isScrubbing && !isDestroyed()) {
                    positionPreviewCard(dur);
                }
            });
            return;
        }
        int cardW = previewCard.getWidth() > 0 ? previewCard.getWidth() : dp(228);
        float thumbX = cinemaTimeline.getLeft() + cinemaTimeline.getThumbCenterX();
        float targetX = thumbX - (cardW / 2f);
        float maxX = Math.max(0f, trackW - cardW);
        previewCard.setTranslationX(Math.max(0f, Math.min(maxX, targetX)));
    }

    private void commitScrubSeek() {
        if (!isScrubbing || player == null) return;
        handler.removeCallbacks(previewSeekRunnable);
        long target = scrubTargetMs;
        isScrubbing = false;
        cinemaTimeline.setScrubbing(false, 0f);
        previewCard.setVisibility(View.INVISIBLE);
        previewSpinner.setVisibility(View.GONE);
        if (castController != null && castController.isConnected()) {
            castController.seekTo(target);
        } else {
            player.seekTo(target);
            player.play();
        }
        lastKnownPositionMs = target;
        long dur = player.getDuration();
        if (dur > 0 && target < dur - NEXT_EP_REDISARM_MARGIN_MS) {
            nextDismissedForEpisode = false;
        }
        updateTimelineHint(cinemaTimeline.hasFocus());
        updateProgressUI();
        schedulePreviewIdleRelease();
        schedulePreEndTrigger(target);
        scheduleHideOsd();
        sendPartySyncIfActive(player.isPlaying(), target, "seek", false);
    }

    private void cancelScrubbing(boolean restorePlayback) {
        if (!isScrubbing) return;
        handler.removeCallbacks(previewSeekRunnable);
        isScrubbing = false;
        cinemaTimeline.setScrubbing(false, 0f);
        previewCard.setVisibility(View.INVISIBLE);
        previewSpinner.setVisibility(View.GONE);
        updateTimelineHint(cinemaTimeline.hasFocus());
        if (restorePlayback && player != null && wasPlayingBeforeScrub) {
            player.play();
        }
        updateProgressUI();
        schedulePreviewIdleRelease();
    }

    static String safeMediaUrl(String raw) {
        if (raw == null) return "";
        String s = raw.trim();
        if (s.isEmpty()) return "";
        if (s.startsWith("http://")) {
            s = "https://" + s.substring(7);
        }
        try {
            URL u = new URL(s);
            String path = u.getPath();
            String[] segments = path.split("/", -1);
            StringBuilder encodedPath = new StringBuilder();
            for (int i = 0; i < segments.length; i++) {
                if (i > 0) encodedPath.append("/");
                String seg = segments[i];
                if (!seg.isEmpty()) {
                    String decoded = URLDecoder.decode(seg.replace("+", "%2B"), "UTF-8");
                    String enc = URLEncoder.encode(decoded, "UTF-8")
                            .replace("+", "%20")
                            .replace("%3A", ":")
                            .replace("%3a", ":");
                    encodedPath.append(enc);
                }
            }
            StringBuilder out = new StringBuilder();
            out.append(u.getProtocol()).append("://").append(u.getHost());
            if (u.getPort() != -1 && u.getPort() != u.getDefaultPort()) {
                out.append(":").append(u.getPort());
            }
            out.append(encodedPath);
            if (u.getQuery() != null && !u.getQuery().isEmpty()) {
                out.append("?").append(u.getQuery());
            }
            return out.toString();
        } catch (Exception e) {
            return s.replace(" ", "%20");
        }
    }

    private void updateAudioStageText() {
        if (audioStage.getVisibility() != View.VISIBLE || player == null) return;
        if (player.isPlaying()) {
            audioStatusView.setText(isLive ? "Transmitiendo en vivo" : "Reproduciendo audio");
        } else {
            audioStatusView.setText("En pausa");
        }
    }

    private void updateProgressUI() {
        if (player == null || isScrubbing) return;
        long pos = Math.max(0L, player.getCurrentPosition());
        long dur = Math.max(0L, player.getDuration());
        long buf = Math.max(0L, player.getBufferedPosition());
        if (player.getPlaybackState() == Player.STATE_READY || pos > 0) {
            lastKnownPositionMs = pos;
        }
        if (dur > 0) {
            lastKnownDurationMs = dur;
        }
        if (!isLive && dur > 0) {
            timeCurrentView.setText(formatMs(pos));
            long remaining = Math.max(0L, dur - pos);
            timeTotalView.setText("-" + formatMs(remaining) + "  ·  " + formatMs(dur));
            cinemaTimeline.setProgress(pos / (float) dur);
            cinemaTimeline.setBuffered(buf / (float) dur);
        }
        if (watchPartyController != null && watchPartyController.isActive()) {
            watchPartyController.updatePlaybackState(player.isPlaying(), pos, buildCurrentPartyMedia());
        }
    }

    private void togglePlayPause() {
        if (castController != null && castController.isConnected()) {
            castController.togglePlayPause();
            flashActionHud(castController.isPlaying() ? R.drawable.ic_player_pause : R.drawable.ic_player_play);
            return;
        }
        if (player == null) return;
        if (player.isPlaying()) {
            player.pause();
            flashActionHud(R.drawable.ic_player_pause);
            sendPartySyncIfActive(false, player.getCurrentPosition(), "pause", false);
        } else {
            player.play();
            flashActionHud(R.drawable.ic_player_play);
            sendPartySyncIfActive(true, player.getCurrentPosition(), "play", false);
        }
    }

    private void seekRelative(long deltaMs) {
        if (castController != null && castController.isConnected() && !isLive) {
            castController.seekTo(Math.max(0L, castController.getLastPositionMs() + deltaMs));
            return;
        }
        if (player == null || isLive) return;
        long dur = player.getDuration();
        long target = player.getCurrentPosition() + deltaMs;
        if (target < 0) target = 0;
        if (dur > 0 && target > dur) target = dur;
        if (dur > 0 && target < dur - NEXT_EP_REDISARM_MARGIN_MS) {
            nextDismissedForEpisode = false;
        }
        player.seekTo(target);
        updateProgressUI();
        if (player.isPlaying()) {
            schedulePreEndTrigger(target);
        }
        sendPartySyncIfActive(player.isPlaying(), target, "seek", false);
    }

    private void finishLoading() {
        setLoading(false);
        if (isCurrentlyInPip()) return;
        if (renderedVideoFrame && !openingOverlayShown && !isLive) {
            openingOverlayShown = true;
            showOsd(true);
        } else if (!player.getPlayWhenReady() && !isLive && !isScrubbing
                && castOverlay.getVisibility() != View.VISIBLE) {
            showOsd(false);
        }
    }

    private void setLoading(boolean loading) {
        loadingOverlay.setVisibility(loading ? View.VISIBLE : View.GONE);
        if (!loading) return;
        loadingStatus.setText(renderedVideoFrame ? "Cargando más video…" : "Cargando…");
        handler.removeCallbacks(hideActionHudTask);
        actionHud.animate().cancel();
        actionHud.setVisibility(View.GONE);
        if (!isScrubbing) hideOsdImmediately();
    }

    private void showSubtitlePicker() {
        if (player == null) return;
        List<String> labels = new ArrayList<>();
        List<TrackSelectionOverride> choices = new ArrayList<>();
        List<String> languages = new ArrayList<>();
        labels.add("Desactivados");
        choices.add(null);
        languages.add(null);
        int selected = 0;
        for (Tracks.Group group : player.getCurrentTracks().getGroups()) {
            if (group.getType() != C.TRACK_TYPE_TEXT) continue;
            for (int index = 0; index < group.length; index++) {
                if (!group.isTrackSupported(index)) continue;
                Format format = group.getTrackFormat(index);
                String label = format.label;
                if (TextUtils.isEmpty(label) && !TextUtils.isEmpty(format.language)
                        && !"und".equals(format.language)) {
                    label = Locale.forLanguageTag(format.language).getDisplayLanguage(new Locale("es"));
                }
                if (TextUtils.isEmpty(label)) label = "Idioma sin especificar";
                label = label.substring(0, 1).toUpperCase(new Locale("es")) + label.substring(1);
                if ((format.roleFlags & C.ROLE_FLAG_DESCRIBES_MUSIC_AND_SOUND) != 0) label += " · CC";
                if (labels.contains(label)) label += " (" + choices.size() + ")";
                if (group.isTrackSelected(index)) selected = choices.size();
                labels.add(label);
                choices.add(new TrackSelectionOverride(group.getMediaTrackGroup(), index));
                languages.add(format.language);
            }
        }
        if (choices.size() == 1) return;
        handler.removeCallbacks(hideOsdTask);
        SubtitleMenu.show(this, labels, selected, index -> {
            TrackSelectionOverride choice = choices.get(index);
            TrackSelectionParameters.Builder parameters = player
                    .getTrackSelectionParameters().buildUpon()
                    .clearOverridesOfType(C.TRACK_TYPE_TEXT)
                    .setPreferredTextLanguage(choice == null ? null : languages.get(index))
                    .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, choice == null);
            if (choice != null) parameters.setOverrideForType(choice);
            player.setTrackSelectionParameters(parameters.build());
        }, () -> {
            btnCc.requestFocus();
            scheduleHideOsd();
        });
    }

    private void updateCaptionBounds(boolean controlsVisible) {
        if (captions == null) return;
        int side = Math.round(captions.getWidth() * 0.04f);
        int bottom = Math.round(captions.getHeight() * (controlsVisible ? 0.24f : 0.04f));
        // Inset the drawing area so WebVTT cues with authored positions also clear the controls.
        captions.setPadding(side, 0, side, bottom);
    }

    private void showOsd(boolean focusDefault) {
        if (isCurrentlyInPip() || discussion != null) return;
        handler.removeCallbacks(hideOsdTask);
        osdContainer.animate().cancel();
        if (osdContainer.getVisibility() != View.VISIBLE) {
            osdContainer.setAlpha(0f);
            osdContainer.setVisibility(View.VISIBLE);
        }
        osdContainer.animate()
                .alpha(1f)
                .setDuration(180)
                .setInterpolator(new DecelerateInterpolator())
                .setListener(null)
                .start();
        osdVisible = true;
        updateCaptionBounds(true);
        boolean paused = updatePausePanel();
        handler.removeCallbacks(progressTickTask);
        handler.post(progressTickTask);
        if (!isPortraitMobileVideo()) {
            if (focusDefault && paused) {
                btnContinue.requestFocus();
            } else if (focusDefault) {
                if (!isLive && cinemaTimeline.getVisibility() == View.VISIBLE) {
                    cinemaTimeline.requestFocus();
                } else {
                    btnPlayPause.requestFocus();
                }
            }
        }
        if ((player == null || player.isPlaying()) && !isScrubbing) {
            scheduleHideOsd();
        }
    }

    private void hideOsdImmediately() {
        handler.removeCallbacks(hideOsdTask);
        handler.removeCallbacks(progressTickTask);
        osdVisible = false;
        updateCaptionBounds(false);
        osdContainer.animate().cancel();
        previewCard.setVisibility(View.INVISIBLE);
        osdContainer.setVisibility(View.GONE);
        osdContainer.setAlpha(0f);
    }

    private void hideOsd() {
        if ((player != null && !player.isPlaying()) || isScrubbing) return;
        osdVisible = false;
        handler.removeCallbacks(progressTickTask);
        osdContainer.animate().cancel();
        osdContainer.animate()
                .alpha(0f)
                .setDuration(240)
                .setListener(new AnimatorListenerAdapter() {
                    @Override
                    public void onAnimationEnd(Animator animation) {
                        if (!osdVisible && !isDestroyed()) {
                            previewCard.setVisibility(View.INVISIBLE);
                            osdContainer.setVisibility(View.GONE);
                            updateCaptionBounds(false);
                        }
                    }
                })
                .start();
    }

    private void scheduleHideOsd() {
        handler.removeCallbacks(hideOsdTask);
        handler.postDelayed(hideOsdTask, OSD_HIDE_DELAY_MS);
    }

    private void cancelPreEndTrigger() {
        handler.removeCallbacks(preEndTriggerTask);
        lastPreEndIdx = -1;
        lastPreEndDur = -1L;
    }

    private void schedulePreEndTrigger(long posHintMs) {
        if (isDestroyed() || isLive || player == null || nextDismissedForEpisode || isSwitchingItem) return;
        if (playlistIndex + 1 >= playlist.size()) return;
        if (nextOverlay != null && nextOverlay.getVisibility() == View.VISIBLE) return;
        long dur = player.getDuration();
        if (dur < NEXT_EP_MIN_DURATION_MS) return;
        long pos = posHintMs >= 0L ? posHintMs : Math.max(0L, player.getCurrentPosition());
        if (posHintMs < 0L && lastPreEndIdx == playlistIndex && Math.abs(dur - lastPreEndDur) < 500L) {
            return;
        }
        handler.removeCallbacks(preEndTriggerTask);
        lastPreEndIdx = playlistIndex;
        lastPreEndDur = dur;
        long remaining = dur - pos;
        Log.i(TAG, "schedulePreEndTrigger idx=" + playlistIndex + " pos=" + pos + " dur=" + dur + " rem=" + remaining);
        if (remaining <= NEXT_EP_PRE_END_MS) {
            handler.postDelayed(preEndTriggerTask, 150L);
        } else {
            handler.postDelayed(preEndTriggerTask, remaining - NEXT_EP_PRE_END_MS);
        }
    }

    private void cancelNextProgressAnim() {
        if (nextProgressAnim != null) {
            nextProgressAnim.cancel();
            nextProgressAnim = null;
        }
    }

    private void dismissNextEpisodePrompt() {
        handler.removeCallbacks(nextCountdownTask);
        cancelPreEndTrigger();
        cancelNextProgressAnim();
        nextDismissedForEpisode = true;
        nextOverlay.animate().cancel();
        nextOverlay.setVisibility(View.GONE);
        if (nextOverlayAtEnd) {
            finishWithResult();
        }
    }

    private void loadNextThumb(String rawUrl) {
        loadChapterArtwork(rawUrl, nextThumbView, false, executor);
    }

    private void loadEpisodeArtwork(String rawUrl, ImageView target, boolean large) {
        loadChapterArtwork(rawUrl, target, large, executor);
    }

    private void loadChapterArtwork(String rawUrl, ImageView target, boolean large, ExecutorService worker) {
        String url = safeMediaUrl(rawUrl);
        if (url.equals(target.getTag())) return;
        target.setTag(url);
        target.setImageDrawable(null);
        if (url.isEmpty()) return;

        String cacheKey = (large ? "episode-backdrop:" : "episode-thumb:") + url;
        Bitmap cached = bitmapCache.get(cacheKey);
        if (cached != null) {
            target.setImageBitmap(cached);
            return;
        }
        worker.execute(() -> {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(url).openConnection();
                connection.setConnectTimeout(5_000);
                connection.setReadTimeout(5_000);
                connection.setRequestProperty("User-Agent", USER_AGENT);
                try (InputStream stream = connection.getInputStream()) {
                    Bitmap artwork = decodeSampledBitmap(stream, large ? 720 : 288, large ? 405 : 162);
                    if (artwork != null) {
                        bitmapCache.put(cacheKey, artwork);
                        runOnUiThread(() -> {
                            if (!isDestroyed() && url.equals(target.getTag())) target.setImageBitmap(artwork);
                        });
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    private void showNextEpisodeOverlay(boolean atEnd, int startSeconds) {
        if (playlistIndex + 1 >= playlist.size()) return;
        cancelPreEndTrigger();
        cancelScrubbing(false);
        hideOsdImmediately();
        nextOverlayAtEnd = atEnd;
        PlaylistEntry next = playlist.get(playlistIndex + 1);
        nextTitleView.setText(TextUtils.isEmpty(next.subtitle) ? next.title : next.title + " — " + next.subtitle);
        loadNextThumb(next.artworkUrl);

        Log.i(TAG, "showNextEpisodeOverlay idx=" + playlistIndex + " atEnd=" + atEnd + " secs=" + startSeconds);
        nextEpTotalSeconds = Math.max(1, startSeconds);
        nextEpSecondsLeft = nextEpTotalSeconds;
        nextCountdownView.setText("Reproduciendo siguiente en " + nextEpSecondsLeft + " s");

        cancelNextProgressAnim();
        if (nextProgressBar != null) {
            nextProgressBar.setFraction(1f);
            nextProgressAnim = ValueAnimator.ofFloat(1f, 0f);
            nextProgressAnim.setDuration(nextEpTotalSeconds * 1000L);
            nextProgressAnim.setInterpolator(new LinearInterpolator());
            nextProgressAnim.addUpdateListener(anim -> {
                if (nextProgressBar != null) {
                    nextProgressBar.setFraction((Float) anim.getAnimatedValue());
                }
            });
            nextProgressAnim.start();
        }

        nextOverlay.animate().cancel();
        nextOverlay.setVisibility(View.VISIBLE);
        nextOverlay.setAlpha(0f);
        nextOverlay.setTranslationY(dp(24));
        nextOverlay.animate()
                .alpha(1f)
                .translationY(0f)
                .setDuration(240)
                .setInterpolator(new DecelerateInterpolator())
                .start();

        nextOverlay.post(() -> {
            if (!isDestroyed() && nextOverlay.getVisibility() == View.VISIBLE) {
                btnNextPlayNow.requestFocus();
            }
        });
        handler.removeCallbacks(nextCountdownTask);
        handler.postDelayed(nextCountdownTask, 1000);
    }

    private void showError(String msg) {
        setLoading(false);
        cancelScrubbing(false);
        hideOsdImmediately();
        errorMsgView.setText(msg);
        errorOverlay.setVisibility(View.VISIBLE);
        btnRetry.requestFocus();
    }

    private void finishWithResult() {
        cancelScrubbing(false);
        try {
            if (player != null) {
                long pos = Math.max(0L, player.getCurrentPosition());
                long dur = Math.max(0L, player.getDuration());
                if (pos > 0) lastKnownPositionMs = pos;
                if (dur > 0) lastKnownDurationMs = dur;
            }
            PlaylistEntry cur = playlist.isEmpty() ? null : playlist.get(playlistIndex);
            JSONObject res = new JSONObject();
            res.put("itemId", itemId);
            res.put("episodeId", cur != null ? cur.episodeId : "");
            res.put("episodeTitle", cur != null ? (TextUtils.isEmpty(cur.subtitle) ? cur.title : cur.subtitle) : "");
            res.put("positionMs", lastKnownPositionMs);
            res.put("durationMs", lastKnownDurationMs);
            boolean completed = playbackCompleted || (lastKnownDurationMs > 0 && lastKnownPositionMs >= lastKnownDurationMs - 15_000L);
            res.put("completed", completed);
            res.put("restartedFromBeginning", restartedFromBeginning);
            res.put("isLive", isLive);
            Intent data = new Intent();
            data.putExtra(EXTRA_RESULT_JSON, res.toString());
            setResult(RESULT_OK, data);
        } catch (Exception e) {
            Log.w(TAG, "Failed to serialize playback result", e);
        }
        finish();
    }

    @Override
    public void onBackPressed() {
        if (episodeBrowser != null && episodeBrowser.getVisibility() == View.VISIBLE) {
            closeEpisodeBrowser();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        if (getCurrentFocus() instanceof EditText) {
            if (event.getKeyCode() == KeyEvent.KEYCODE_BACK && portraitCommentsPanel != null
                    && portraitCommentsPanel.handleBackKey(event)) {
                return true;
            }
            return super.dispatchKeyEvent(event);
        }
        if (portraitCommentsPanel != null && isPortraitMobileVideo()
                && portraitCommentsPanel.handleBackKey(event)) {
            return true;
        }
        if (portraitCommentsExpanded && isPortraitMobileVideo() && event.getKeyCode() == KeyEvent.KEYCODE_BACK) {
            if (event.getAction() == KeyEvent.ACTION_DOWN) {
                setPortraitCommentsExpanded(false);
            }
            return true;
        }
        if (watchPartyPane != null) {
            if (event.getKeyCode() == KeyEvent.KEYCODE_BACK && watchPartyPane.handleBackKey(event)) return true;
            if (event.getAction() == KeyEvent.ACTION_DOWN && player != null) {
                int code = event.getKeyCode();
                if (code == KeyEvent.KEYCODE_MEDIA_PLAY || code == KeyEvent.KEYCODE_MEDIA_PAUSE
                        || code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) {
                    boolean nextPlaying = code == KeyEvent.KEYCODE_MEDIA_PLAY
                            || (code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE && !player.getPlayWhenReady());
                    player.setPlayWhenReady(nextPlaying);
                    sendPartySyncIfActive(nextPlaying, player.getCurrentPosition(), nextPlaying ? "play" : "pause", false);
                    return true;
                }
                View focused = getCurrentFocus();
                boolean focusInsidePane = focused != null && watchPartyPane.findFocus() == focused;
                if (!focusInsidePane && !osdVisible && code == KeyEvent.KEYCODE_DPAD_RIGHT) {
                    watchPartyPane.focusInitial();
                    return true;
                }
            }
            if (getCurrentFocus() != null && watchPartyPane.findFocus() == getCurrentFocus()) {
                return super.dispatchKeyEvent(event);
            }
        }
        if (discussion != null) {
            if (discussion.handleBackKey(event)) return true;
            if (event.getAction() == KeyEvent.ACTION_DOWN && player != null) {
                int code = event.getKeyCode();
                if (code == KeyEvent.KEYCODE_MEDIA_PLAY || code == KeyEvent.KEYCODE_MEDIA_PAUSE
                        || code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE) {
                    boolean nextPlaying = code == KeyEvent.KEYCODE_MEDIA_PLAY
                            || (code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE && !player.getPlayWhenReady());
                    player.setPlayWhenReady(nextPlaying);
                    sendPartySyncIfActive(nextPlaying, player.getCurrentPosition(), nextPlaying ? "play" : "pause", false);
                    return true;
                }
            }
            return super.dispatchKeyEvent(event);
        }
        if (episodeBrowser != null && episodeBrowser.getVisibility() == View.VISIBLE) {
            return episodeBrowser.handleKey(event) || super.dispatchKeyEvent(event);
        }
        if (event.getKeyCode() == KeyEvent.KEYCODE_BACK) {
            if (event.getAction() == KeyEvent.ACTION_UP) return true;
            if (itemId.startsWith("trailer:")) {
                if (event.getRepeatCount() == 0) finishWithResult();
                return true;
            }
        }
        if (castOverlay != null && castOverlay.getVisibility() == View.VISIBLE) {
            int code = event.getKeyCode();
            if (code == KeyEvent.KEYCODE_DPAD_CENTER || code == KeyEvent.KEYCODE_ENTER || code == KeyEvent.KEYCODE_NUMPAD_ENTER) {
                if (event.getAction() == KeyEvent.ACTION_DOWN) {
                    View focused = getCurrentFocus();
                    if (focused != null && focused.isClickable()) {
                        focused.performClick();
                    }
                }
                return true;
            }
            if (code == KeyEvent.KEYCODE_BACK) {
                if (event.getAction() == KeyEvent.ACTION_DOWN) {
                    if (actorDetailContainer.getVisibility() == View.VISIBLE) {
                        showCastListView();
                    } else {
                        closeCastOverlay();
                    }
                }
                return true;
            }
            if (event.getAction() == KeyEvent.ACTION_DOWN && actorDetailContainer.getVisibility() != View.VISIBLE) {
                if (code == KeyEvent.KEYCODE_DPAD_DOWN && btnCastClose.hasFocus() && firstCastCardView != null) {
                    firstCastCardView.requestFocus();
                    return true;
                }
            }
            return super.dispatchKeyEvent(event);
        }

        if (nextOverlay != null && nextOverlay.getVisibility() == View.VISIBLE) {
            int code = event.getKeyCode();
            if (code == KeyEvent.KEYCODE_DPAD_CENTER || code == KeyEvent.KEYCODE_ENTER || code == KeyEvent.KEYCODE_NUMPAD_ENTER) {
                if (event.getAction() == KeyEvent.ACTION_DOWN) {
                    View focused = getCurrentFocus();
                    if (focused != null && focused.isClickable()) {
                        focused.performClick();
                    }
                }
                return true;
            }
            if (code == KeyEvent.KEYCODE_BACK) {
                if (event.getAction() == KeyEvent.ACTION_DOWN) {
                    dismissNextEpisodePrompt();
                }
                return true;
            }
            return super.dispatchKeyEvent(event);
        }

        if (event.getAction() == KeyEvent.ACTION_DOWN) {
            int code = event.getKeyCode();
            int repeat = event.getRepeatCount();

            if (errorOverlay.getVisibility() == View.VISIBLE) {
                if (code == KeyEvent.KEYCODE_BACK) {
                    finishWithResult();
                    return true;
                }
                return super.dispatchKeyEvent(event);
            }

            if (loadingOverlay.getVisibility() == View.VISIBLE && !isScrubbing) {
                if (code == KeyEvent.KEYCODE_BACK) finishWithResult();
                return true;
            }

            // Hardware media keys work always
            if (code == KeyEvent.KEYCODE_MEDIA_FAST_FORWARD) {
                if (!isLive) {
                    startOrStepScrubbing(computeScrubStepMs(repeat), repeat);
                }
                return true;
            }
            if (code == KeyEvent.KEYCODE_MEDIA_REWIND) {
                if (!isLive) {
                    startOrStepScrubbing(-computeScrubStepMs(repeat), repeat);
                }
                return true;
            }
            if (code == KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE || code == KeyEvent.KEYCODE_MEDIA_PLAY) {
                if (isScrubbing) {
                    commitScrubSeek();
                } else {
                    if (code == KeyEvent.KEYCODE_MEDIA_PLAY && player != null && !player.isPlaying()) {
                        player.play();
                        flashActionHud(R.drawable.ic_player_play);
                    } else {
                        togglePlayPause();
                    }
                    showOsd(false);
                }
                return true;
            }
            if (code == KeyEvent.KEYCODE_MEDIA_PAUSE) {
                cancelScrubbing(false);
                if (player != null && player.isPlaying()) {
                    player.pause();
                    flashActionHud(R.drawable.ic_player_pause);
                }
                showOsd(false);
                return true;
            }

            // OSD hidden
            if (!osdVisible) {
                if (code == KeyEvent.KEYCODE_BACK) {
                    finishWithResult();
                    return true;
                }
                if (!isLive && code == KeyEvent.KEYCODE_DPAD_LEFT) {
                    startOrStepScrubbing(-computeScrubStepMs(repeat), repeat);
                    return true;
                }
                if (!isLive && code == KeyEvent.KEYCODE_DPAD_RIGHT) {
                    startOrStepScrubbing(computeScrubStepMs(repeat), repeat);
                    return true;
                }
                if (code == KeyEvent.KEYCODE_DPAD_CENTER || code == KeyEvent.KEYCODE_ENTER || code == KeyEvent.KEYCODE_NUMPAD_ENTER) {
                    togglePlayPause();
                    showOsd(true);
                    return true;
                }
                if (code == KeyEvent.KEYCODE_DPAD_UP || code == KeyEvent.KEYCODE_DPAD_DOWN || code == KeyEvent.KEYCODE_MENU) {
                    showOsd(true);
                    return true;
                }
            } else {
                // Move between pause actions, the timeline, and transport controls.
                if (pausePanel.hasFocus()) {
                    if (code == KeyEvent.KEYCODE_DPAD_LEFT || code == KeyEvent.KEYCODE_DPAD_RIGHT) {
                        int current = pauseActions.indexOfChild(getCurrentFocus());
                        int next = current + (code == KeyEvent.KEYCODE_DPAD_RIGHT ? 1 : -1);
                        if (next >= 0 && next < pauseActions.getChildCount()) pauseActions.getChildAt(next).requestFocus();
                        return true;
                    }
                    if (code == KeyEvent.KEYCODE_DPAD_DOWN) {
                        cinemaTimeline.requestFocus();
                        return true;
                    }
                    if (code == KeyEvent.KEYCODE_DPAD_UP) return true;
                }
                if (cinemaTimeline.hasFocus() && !isScrubbing && code == KeyEvent.KEYCODE_DPAD_UP
                        && pausePanel.getVisibility() == View.VISIBLE) {
                    btnContinue.requestFocus();
                    return true;
                }
                if (isScrubbing || (!isLive && cinemaTimeline.hasFocus())) {
                    if (code == KeyEvent.KEYCODE_DPAD_LEFT) {
                        startOrStepScrubbing(-computeScrubStepMs(repeat), repeat);
                        return true;
                    }
                    if (code == KeyEvent.KEYCODE_DPAD_RIGHT) {
                        startOrStepScrubbing(computeScrubStepMs(repeat), repeat);
                        return true;
                    }
                    if (code == KeyEvent.KEYCODE_DPAD_CENTER || code == KeyEvent.KEYCODE_ENTER || code == KeyEvent.KEYCODE_NUMPAD_ENTER) {
                        if (isScrubbing) {
                            commitScrubSeek();
                        } else {
                            togglePlayPause();
                            scheduleHideOsd();
                        }
                        return true;
                    }
                    if (code == KeyEvent.KEYCODE_DPAD_DOWN) {
                        if (isScrubbing) cancelScrubbing(true);
                        btnPlayPause.requestFocus();
                        scheduleHideOsd();
                        return true;
                    }
                    if (code == KeyEvent.KEYCODE_BACK) {
                        if (isScrubbing) {
                            cancelScrubbing(true);
                            hideOsd();
                        } else if (player != null && player.isPlaying()) {
                            hideOsd();
                        } else {
                            finishWithResult();
                        }
                        return true;
                    }
                    return true;
                }

                // Controls row focused
                scheduleHideOsd();
                if (code == KeyEvent.KEYCODE_DPAD_UP && !isLive && !pausePanel.hasFocus()) {
                    cinemaTimeline.requestFocus();
                    return true;
                }
                if (code == KeyEvent.KEYCODE_BACK) {
                    if (player != null && player.isPlaying()) {
                        hideOsd();
                    } else {
                        finishWithResult();
                    }
                    return true;
                }
            }
        }
        return super.dispatchKeyEvent(event);
    }

    private LinearLayout.LayoutParams iconGap(int sizeDp, int marginEndDp) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(dp(sizeDp), dp(sizeDp));
        lp.rightMargin = dp(marginEndDp);
        return lp;
    }

    private LinearLayout.LayoutParams pillGap(int marginEndDp) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.rightMargin = dp(marginEndDp);
        return lp;
    }

    private LinearLayout.LayoutParams wrapParams(int l, int t, int r, int b) {
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        lp.setMargins(l, t, r, b);
        return lp;
    }

    private FrameLayout.LayoutParams matchParent() {
        return new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT);
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }

    private String formatMs(long ms) {
        long totalSec = Math.max(0L, ms / 1000L);
        long h = totalSec / 3600L;
        long m = (totalSec % 3600L) / 60L;
        long s = totalSec % 60L;
        if (h > 0) {
            return String.format(Locale.US, "%d:%02d:%02d", h, m, s);
        }
        return String.format(Locale.US, "%02d:%02d", m, s);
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
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        if (!isTvMode && Build.VERSION.SDK_INT < Build.VERSION_CODES.S
                && !isCurrentlyInPip() && player != null && player.getPlayWhenReady() && supportsPip()) {
            enterPipModeIfPossible();
        }
    }

    @Override
    public void onPictureInPictureModeChanged(boolean isInPictureInPictureMode, Configuration newConfig) {
        super.onPictureInPictureModeChanged(isInPictureInPictureMode, newConfig);
        isInPipMode = isInPictureInPictureMode;
        if (isInPictureInPictureMode) {
            wasInPipBeforeStop = false;
            hideAllOverlaysForPip();
            applyResponsiveLayout();
            updatePipParams();
        } else {
            wasInPipBeforeStop = true;
            applyResponsiveLayout();
            updatePipParams();
        }
    }

    @Override
    public void onConfigurationChanged(@NonNull Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (!isTvMode) {
            applyResponsiveLayout();
        }
    }

    @Override
    protected void onPause() {
        super.onPause();
        cancelScrubbing(false);
        if (!isTvMode) {
            // Keep playback alive during PiP, split-screen, and app switching;
            // AudioFocus automatically pauses us when another media app (e.g. YouTube) starts.
            return;
        }
        if (playbackRanking != null) playbackRanking.playbackChanged(false);
        cancelPreEndTrigger();
        handler.removeCallbacks(nextCountdownTask);
        cancelNextProgressAnim();
        if (player != null) {
            player.pause();
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        wasInPipBeforeStop = false;
        deviceOnline = isDeviceOnline();
        if (!isTvMode) applyResponsiveLayout();
        if (isPortraitMobileVideo()) {
            exitImmersiveForPortrait();
        } else {
            enterImmersiveMode();
        }
        updatePipParams();
        if (player != null && player.isPlaying()) {
            schedulePreEndTrigger(-1L);
        }
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= TRIM_MEMORY_RUNNING_LOW) {
            bitmapCache.evictAll();
            if (!isScrubbing && previewPlayer != null) {
                try {
                    previewPlayer.release();
                } catch (Exception ignored) {}
                previewPlayer = null;
                previewPrepared = false;
            }
        }
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (!isCurrentlyInPip()) {
            bitmapCache.evictAll();
            if (!isScrubbing && previewPlayer != null) {
                try {
                    previewPlayer.release();
                } catch (Exception ignored) {}
                previewPlayer = null;
                previewPrepared = false;
            }
            if (isTvMode || isFinishing() || wasInPipBeforeStop) {
                if (playbackRanking != null) playbackRanking.playbackChanged(false);
                cancelPreEndTrigger();
                handler.removeCallbacks(nextCountdownTask);
                cancelNextProgressAnim();
                if (player != null) {
                    player.pause();
                }
                if (wasInPipBeforeStop && !isFinishing()) {
                    wasInPipBeforeStop = false;
                    finishWithResult();
                }
            }
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (watchPartyController != null) {
            watchPartyController.onRequestPermissionsResult(requestCode, grantResults);
        }
    }

    private WatchPartyController ensureWatchPartyController() {
        if (watchPartyController != null) return watchPartyController;
        watchPartyController = new WatchPartyController(this, rootContainer, new WatchPartyController.Callback() {
            @Override
            public void onStateChanged(JSONObject snapshot) {
                updatePartyHud(snapshot);
            }

            @Override
            public void onRemoteSync(boolean playing, long targetPosMs, JSONObject media, String actorName, String action) {
                applyRemotePartySync(playing, targetPosMs, media, actorName, action);
            }

            @Override
            public void onNotice(String message) {
                showPartyHudNotice(message);
            }

            @Override
            public void onError(String message) {
                Toast.makeText(PlayerActivity.this, message, Toast.LENGTH_LONG).show();
            }

            @Override
            public void onChatMessage(String author, String text, boolean isSelf) {
                if (!isSelf && watchPartyPane == null) {
                    showPartyHudNotice(author + ": " + text);
                }
            }

            @Override
            public void onReaction(String author, String emoji) {
                if (watchPartyPane == null) {
                    showPartyHudNotice(emoji + (TextUtils.isEmpty(author) ? "" : " " + author));
                }
            }
        });
        return watchPartyController;
    }

    private JSONObject buildCurrentPartyMedia() {
        try {
            PlaylistEntry entry = (playlistIndex >= 0 && playlistIndex < playlist.size())
                    ? playlist.get(playlistIndex) : null;
            JSONObject obj = new JSONObject();
            obj.put("itemId", itemId == null ? "" : itemId);
            obj.put("title", mainTitle == null ? "Open RTV Colombia" : mainTitle);
            obj.put("subtitle", entry != null && !TextUtils.isEmpty(entry.subtitle) ? entry.subtitle : (mainSubtitle == null ? "" : mainSubtitle));
            obj.put("streamUrl", entry != null && !TextUtils.isEmpty(entry.streamUrl)
                    ? entry.streamUrl
                    : (activeMediaUrl == null ? "" : activeMediaUrl));
            obj.put("assetId", entry != null ? (entry.assetId == null ? "" : entry.assetId) : "");
            obj.put("videoNodeId", entry != null ? (entry.videoNodeId == null ? "" : entry.videoNodeId) : "");
            obj.put("baseUrlHls", baseUrlHls == null ? "" : baseUrlHls);
            obj.put("cmsBaseUrl", cmsBaseUrl == null ? "" : cmsBaseUrl);
            obj.put("mediaType", mediaType == null ? "video" : mediaType);
            obj.put("isLive", isLive);
            obj.put("artworkUrl", entry != null && !TextUtils.isEmpty(entry.artworkUrl) ? entry.artworkUrl : (mainArtworkUrl == null ? "" : mainArtworkUrl));
            obj.put("episodeId", entry != null ? (entry.episodeId == null ? "" : entry.episodeId) : "");
            obj.put("episodeTitle", entry != null ? (entry.episodeTitle == null ? "" : entry.episodeTitle) : "");
            obj.put("seasonTitle", entry != null ? (entry.seasonTitle == null ? "" : entry.seasonTitle) : "");
            obj.put("playlistIndex", playlistIndex);
            obj.put("duration", entry != null ? (entry.durationLabel == null ? "" : entry.durationLabel) : "");
            return obj;
        } catch (Exception e) {
            return null;
        }
    }

    private void startWatchPartyWithConfig(JSONObject rawCfg) {
        try {
            JSONObject cfg = new JSONObject(rawCfg.toString());
            if (TextUtils.isEmpty(cfg.optString("client"))) {
                cfg.put("client", isTvMode ? "tv" : "mobile");
            }
            if (TextUtils.isEmpty(cfg.optString("name"))) {
                cfg.put("name", isTvMode ? "TV Sala" : "Móvil");
            }
            if (TextUtils.isEmpty(cfg.optString("serverUrl"))) {
                cfg.put("serverUrl", BuildConfig.WATCH_PARTY_URL);
            }
            if (!"join".equals(cfg.optString("mode"))) {
                cfg.put("mode", "create");
                cfg.put("media", buildCurrentPartyMedia());
                cfg.put("playing", player != null && player.getPlayWhenReady());
                cfg.put("positionMs", player != null ? Math.max(0L, player.getCurrentPosition()) : resumePositionMs);
            }
            ensureWatchPartyController().start(cfg);
        } catch (Exception ignored) {}
    }

    private void sendPartySyncIfActive(boolean playing, long posMs, String action, boolean force) {
        if (watchPartyController == null || !watchPartyController.isActive()) return;
        if (!force && SystemClock.elapsedRealtime() < partySuppressSyncUntilMs) return;
        watchPartyController.sendSync(playing, posMs, buildCurrentPartyMedia(), action, force);
    }

    private void applyRemotePartySync(boolean playing, long targetPosMs, JSONObject media, String actorName, String action) {
        partySuppressSyncUntilMs = SystemClock.elapsedRealtime() + 1500L;
        if (media != null) {
            String remItem = media.optString("itemId", "");
            String remEp = media.optString("episodeId", "");
            String remStream = media.optString("streamUrl", "");
            PlaylistEntry curEntry = (playlistIndex >= 0 && playlistIndex < playlist.size()) ? playlist.get(playlistIndex) : null;
            boolean sameItem = TextUtils.isEmpty(remItem) || remItem.equals(itemId);
            boolean sameEp = curEntry == null || remEp.equals(curEntry.episodeId);
            boolean sameStream = curEntry == null || (!TextUtils.isEmpty(remItem) && remItem.equals(itemId) && sameEp)
                    || TextUtils.isEmpty(remStream) || remStream.equals(curEntry.streamUrl);

            if (!sameItem || !sameEp || !sameStream) {
                int matchIdx = -1;
                if (sameItem && !TextUtils.isEmpty(remEp)) {
                    for (int i = 0; i < playlist.size(); i++) {
                        if (remEp.equals(playlist.get(i).episodeId)) {
                            matchIdx = i;
                            break;
                        }
                    }
                }
                if (matchIdx >= 0) {
                    playlistIndex = matchIdx;
                    startCurrentItem(targetPosMs, playing);
                    return;
                }
                itemId = remItem.isEmpty() ? itemId : remItem;
                mainTitle = media.optString("title", mainTitle);
                mainSubtitle = media.optString("subtitle", mainSubtitle);
                mainArtworkUrl = media.optString("artworkUrl", mainArtworkUrl);
                mediaType = media.optString("mediaType", mediaType);
                isLive = media.optBoolean("isLive", false);
                String cfgBase = media.optString("baseUrlHls", "");
                if (!cfgBase.isEmpty() && cfgBase.contains("[node:field_asset_id]")) baseUrlHls = cfgBase;
                PlaylistEntry replacement = new PlaylistEntry();
                replacement.episodeId = remEp;
                replacement.episodeTitle = media.optString("episodeTitle", "");
                replacement.seasonTitle = media.optString("seasonTitle", "");
                replacement.title = mainTitle;
                replacement.subtitle = mainSubtitle;
                replacement.artworkUrl = mainArtworkUrl;
                replacement.streamUrl = remStream;
                replacement.assetId = media.optString("assetId", "");
                replacement.videoNodeId = media.optString("videoNodeId", "");
                replacement.durationLabel = media.optString("duration", "");
                playlist.clear();
                playlist.add(replacement);
                playlistIndex = 0;
                startCurrentItem(targetPosMs, playing);
                return;
            }
        }
        if (player == null || isSwitchingItem
                || player.getPlaybackState() == Player.STATE_IDLE
                || player.getPlaybackState() == Player.STATE_BUFFERING) {
            partyPendingSeekMs = Math.max(0L, targetPosMs);
            partyPendingPlay = playing;
            return;
        }
        if (!isLive && targetPosMs >= 0L) {
            long drift = Math.abs(player.getCurrentPosition() - targetPosMs);
            if (drift > 1000L) {
                player.seekTo(targetPosMs);
                updateProgressUI();
            }
        }
        if (playing && !player.getPlayWhenReady()) {
            player.play();
        } else if (!playing && player.getPlayWhenReady()) {
            player.pause();
        }
    }

    private void showPartyHudNotice(String message) {
        if (watchPartyPane != null || partyHudBar == null || partyHudLabel == null || TextUtils.isEmpty(message)) return;
        partyHudBar.setVisibility(View.VISIBLE);
        partyHudLabel.setText(message);
        handler.removeCallbacks(partyNoticeClearTask);
        handler.postDelayed(partyNoticeClearTask, 3200L);
    }

    private void updatePartyHud(JSONObject snapshot) {
        boolean active = snapshot != null && snapshot.optBoolean("active", false);
        String code = active ? snapshot.optString("code", "") : "";
        if (!active) {
            watchPartyPaneDismissedByUser = false;
            watchPartyActiveCode = "";
            if (watchPartyPane != null) closeWatchPartyPane(true, false);
        } else {
            if (!code.equals(watchPartyActiveCode)) {
                watchPartyActiveCode = code;
                watchPartyPaneDismissedByUser = false;
            }
            if (watchPartyPane != null) {
                watchPartyPane.updateSnapshot(snapshot, partyDeafened);
            } else if (isTvMode && !watchPartyPaneDismissedByUser && discussion == null && playerView != null) {
                playerView.post(() -> {
                    if (!isFinishing() && watchPartyPane == null && !watchPartyPaneDismissedByUser
                            && discussion == null && watchPartyController != null && watchPartyController.isActive()) {
                        openWatchPartyPane(false);
                    }
                });
            }
        }
        if (btnWatchParty != null) {
            if (active) {
                JSONArray peers = snapshot.optJSONArray("peers");
                int count = peers != null ? peers.length() : 1;
                btnWatchParty.setLabel(isTvMode ? ("Sala " + code) : ("Sala " + code + " · " + count));
                btnWatchParty.setActiveToggle(true);
            } else {
                btnWatchParty.setLabel("Amigos");
                btnWatchParty.setActiveToggle(false);
            }
        }
        if (partyHudBar == null || partyHudLabel == null || partyHudMicBtn == null) return;
        if (!active || watchPartyPane != null) {
            partyHudBar.setVisibility(View.GONE);
            return;
        }
        JSONArray peers = snapshot.optJSONArray("peers");
        int count = peers != null ? peers.length() : 1;
        JSONArray typing = snapshot.optJSONArray("typingPeers");
        String typingName = (typing != null && typing.length() > 0) ? typing.optString(0, "") : "";
        String speaker = "";
        if (peers != null) {
            for (int i = 0; i < peers.length(); i++) {
                JSONObject p = peers.optJSONObject(i);
                if (p != null && p.optBoolean("speaking")) {
                    speaker = p.optString("name", "");
                    break;
                }
            }
        }
        boolean micEnabled = snapshot.optBoolean("micEnabled", false);
        partyHudLabel.setText(!typingName.isEmpty()
                ? "✎ " + typingName + " escribiendo…"
                : (!speaker.isEmpty()
                    ? "● " + speaker + " hablando…"
                    : "● SALA " + code + " · " + count));
        partyHudMicBtn.setIcon(micEnabled ? R.drawable.ic_voice_mic : R.drawable.ic_party_mic_off);
        partyHudBar.setVisibility(View.VISIBLE);
    }

    private void openWatchPartyDialog() {
        JSONObject snap = watchPartyController != null ? watchPartyController.getLastSnapshot() : null;
        if (snap == null || !snap.optBoolean("active", false)) {
            final String[] opts = new String[]{"Crear sala con este título", "Unirse con código"};
            new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
                    .setTitle("Ver con amigos")
                    .setItems(opts, (d, which) -> {
                        if (which == 0) {
                            try {
                                JSONObject cfg = new JSONObject();
                                cfg.put("mode", "create");
                                startWatchPartyWithConfig(cfg);
                            } catch (Exception ignored) {}
                        } else {
                            openJoinPartyCodeDialog();
                        }
                    })
                    .setNegativeButton("Cancelar", null)
                    .show();
            return;
        }

        String code = snap.optString("code", "");
        String roomUrl = snap.optString("roomUrl", BuildConfig.WATCH_PARTY_URL + "/sala/" + code);
        boolean micEnabled = snap.optBoolean("micEnabled", false);
        String peersText = WatchPartyController.summarizePeers(snap);
        String msg = "Código: " + code + "\n" + roomUrl
                + (peersText.isEmpty() ? "" : "\n\nEn la sala:\n" + peersText);

        if (isTvMode) {
            watchPartyPaneDismissedByUser = false;
            openWatchPartyPane(true);
            return;
        }

        new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
                .setTitle("Sala " + code + " · Chat y voz")
                .setMessage(msg)
                .setPositiveButton(micEnabled ? "Silenciar mic" : "Activar mic", (d, w) -> {
                    if (watchPartyController != null) watchPartyController.toggleMic();
                })
                .setNeutralButton("Enviar mensaje", (d, w) -> openPartyChatInputDialog())
                .setNegativeButton("Salir de sala", (d, w) -> {
                    if (watchPartyController != null) watchPartyController.leave();
                })
                .show();
    }

    private void openPartyChatInputDialog() {
        final EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        input.setSingleLine(true);
        input.setImeOptions(EditorInfo.IME_ACTION_SEND);
        input.setHint("Escribe un mensaje para la sala…");
        input.setTextColor(Color.WHITE);
        input.setHintTextColor(Color.parseColor("#A1A1AA"));

        FrameLayout wrap = new FrameLayout(this);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT);
        int pad = dp(20);
        lp.setMargins(pad, pad / 2, pad, pad / 4);
        wrap.addView(input, lp);

        final AlertDialog dialog = new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
                .setTitle("Enviar mensaje a la sala")
                .setView(wrap)
                .setPositiveButton("Enviar", (d, w) -> {
                    String text = input.getText() != null ? input.getText().toString().trim() : "";
                    if (!text.isEmpty() && watchPartyController != null) {
                        watchPartyController.sendChat(text);
                        if (watchPartyPane == null) showPartyHudNotice("Tú: " + text);
                    }
                })
                .setNegativeButton("Cancelar", null)
                .create();
        input.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_SEND
                    || actionId == EditorInfo.IME_ACTION_DONE
                    || (event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER && event.getAction() == KeyEvent.ACTION_DOWN)) {
                String text = input.getText() != null ? input.getText().toString().trim() : "";
                dialog.dismiss();
                if (!text.isEmpty() && watchPartyController != null) {
                    watchPartyController.sendChat(text);
                    if (watchPartyPane == null) showPartyHudNotice("Tú: " + text);
                }
                return true;
            }
            return false;
        });
        dialog.show();
        input.requestFocus();
    }

    private void openJoinPartyCodeDialog() {
        final EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_CAP_CHARACTERS | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        input.setSingleLine(true);
        input.setImeOptions(EditorInfo.IME_ACTION_GO);
        input.setHint("Ej: K7M9P2");
        input.setTextColor(Color.WHITE);
        input.setHintTextColor(Color.parseColor("#A1A1AA"));

        FrameLayout wrap = new FrameLayout(this);
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT);
        int pad = dp(20);
        lp.setMargins(pad, pad / 2, pad, pad / 4);
        wrap.addView(input, lp);

        final AlertDialog dialog = new AlertDialog.Builder(this, android.R.style.Theme_Material_Dialog_Alert)
                .setTitle("Unirse con código")
                .setView(wrap)
                .setPositiveButton("Unirse", (d, w) -> {
                    String val = input.getText() != null ? input.getText().toString().trim().toUpperCase(Locale.ROOT) : "";
                    if (val.length() >= 4) {
                        try {
                            JSONObject cfg = new JSONObject();
                            cfg.put("mode", "join");
                            cfg.put("code", val);
                            startWatchPartyWithConfig(cfg);
                        } catch (Exception ignored) {}
                    }
                })
                .setNegativeButton("Cancelar", null)
                .create();
        input.setOnEditorActionListener((v, actionId, event) -> {
            if (actionId == EditorInfo.IME_ACTION_GO
                    || actionId == EditorInfo.IME_ACTION_DONE
                    || (event != null && event.getKeyCode() == KeyEvent.KEYCODE_ENTER && event.getAction() == KeyEvent.ACTION_DOWN)) {
                String val = input.getText() != null ? input.getText().toString().trim().toUpperCase(Locale.ROOT) : "";
                dialog.dismiss();
                if (val.length() >= 4) {
                    try {
                        JSONObject cfg = new JSONObject();
                        cfg.put("mode", "join");
                        cfg.put("code", val);
                        startWatchPartyWithConfig(cfg);
                    } catch (Exception ignored) {}
                }
                return true;
            }
            return false;
        });
        dialog.show();
        input.requestFocus();
    }

    @Override
    protected void onDestroy() {
        if (watchPartyPane != null) {
            watchPartyPane.release();
            watchPartyPane = null;
        }
        if (watchPartyController != null) {
            watchPartyController.release();
            watchPartyController = null;
        }
        if (castController != null) castController.release();
        if (portraitCommentsPanel != null) portraitCommentsPanel.release();
        if (discussion != null) discussion.release();
        if (pipControlReceiver != null) {
            try {
                unregisterReceiver(pipControlReceiver);
            } catch (Exception ignored) {}
            pipControlReceiver = null;
        }
        if (actorBiography != null) actorBiography.dismiss();
        if (playbackRanking != null) playbackRanking.playbackChanged(false);
        cancelNextProgressAnim();
        handler.removeCallbacksAndMessages(null);
        executor.shutdownNow();
        bitmapCache.evictAll();
        if (previewPlayer != null) {
            previewPlayer.release();
            previewPlayer = null;
        }
        if (player != null) {
            player.release();
            player = null;
        }
        super.onDestroy();
    }
}
