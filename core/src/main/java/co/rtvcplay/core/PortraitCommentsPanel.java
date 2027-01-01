package co.rtvcplay.core;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.text.Editable;
import android.text.InputFilter;
import android.text.InputType;
import android.text.TextUtils;
import android.text.TextWatcher;
import android.text.format.DateUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.inputmethod.InputMethodManager;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * YouTube/Netflix-style inline comments section for Portrait mobile playback.
 * Supports Supabase live discussions when configured and local device storage fallback,
 * always requiring a valid ALTCHA Proof-of-Work verification before publishing.
 */
public final class PortraitCommentsPanel extends LinearLayout {

    private static final String PREFS_LOCAL = "rtvc_local_comments_v1";
    private static final int COLOR_SURFACE = Color.parseColor("#151D29");
    private static final int COLOR_SURFACE_ALT = Color.parseColor("#182230");
    private static final int COLOR_BORDER = Color.parseColor("#243346");
    private static final int COLOR_MUTED = Color.parseColor("#8FA1B8");
    private static final int COLOR_TEXT = Color.parseColor("#F1F5F9");
    private static final int COLOR_CERULEAN = Color.parseColor("#009BDB");
    private static final int COLOR_CYAN = Color.parseColor("#00EAFF");
    private static final int COLOR_WARN = Color.parseColor("#FCD34D");
    private static final int MAX_LEN = 500;

    private static final class CommentItem {
        String id;
        String parentId;
        String body;
        String createdAt;
        boolean own;
        int likes;
        int replies;
        String reaction;

        static CommentItem fromRemote(JSONObject json, String parentId) {
            CommentItem c = new CommentItem();
            c.id = json.optString("id");
            c.parentId = parentId;
            c.body = json.optString("body");
            c.createdAt = json.optString("createdAt");
            c.own = json.optBoolean("mine");
            c.likes = json.optInt("likes");
            c.replies = json.optInt("replies");
            c.reaction = json.isNull("reaction") ? "" : json.optString("reaction");
            return c;
        }

        static CommentItem fromLocal(JSONObject json) {
            CommentItem c = new CommentItem();
            c.id = json.optString("id");
            c.parentId = json.isNull("parentId") ? null : json.optString("parentId", null);
            c.body = json.optString("body");
            c.createdAt = json.optString("createdAt");
            c.own = true;
            c.likes = json.optInt("likes");
            c.replies = json.optInt("replies");
            c.reaction = json.optString("reaction", "");
            return c;
        }

        JSONObject toLocalJson() {
            JSONObject obj = new JSONObject();
            put(obj, "id", id);
            put(obj, "parentId", parentId);
            put(obj, "body", body);
            put(obj, "createdAt", createdAt);
            put(obj, "likes", likes);
            put(obj, "reaction", reaction);
            return obj;
        }
    }

    private static final class RpcResult {
        final int code;
        final JSONObject body;

        RpcResult(int code, JSONObject body) {
            this.code = code;
            this.body = body;
        }
    }

    private interface RpcCallback {
        void onComplete(RpcResult result);
    }

    private final Activity activity;
    private final String titleId;
    private final boolean remoteMode;
    private final String viewer;
    private final Runnable onScrollToComposer;
    private final SharedPreferences localPrefs;
    private final ExecutorService executor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "rtvc-portrait-comments");
        t.setDaemon(true);
        return t;
    });

    private final TextView btnThreadBack;
    private final TextView headingView;
    private final TextView countPill;
    private final TextView modePill;
    private final TextView btnExpandToggle;
    private final TextView collapsedComposer;
    private final LinearLayout expandedComposer;
    private final EditText inputView;
    private final TextView charCounter;
    private final AltchaWidgetView altchaWidget;
    private final TextView composerStatus;
    private final TextView btnCancel;
    private final TextView btnPublish;
    private final ProgressBar loadingBar;
    private final TextView listStatus;
    private final LinearLayout listContainer;
    private final TextView btnMore;

    private Runnable onToggleExpand;
    private boolean expanded = false;

    private final List<CommentItem> roots = new ArrayList<>();
    private final List<CommentItem> replies = new ArrayList<>();
    private CommentItem activeThread;
    private String rootCursor;
    private String replyCursor;
    private String draftRequest;
    private String draftBody = "";
    private String draftParent = "";
    private boolean initialized = false;
    private boolean loading = false;
    private boolean posting = false;
    private boolean reacting = false;
    private boolean released = false;
    private int viewGeneration = 0;

    public PortraitCommentsPanel(Activity activity, String titleId, Runnable onScrollToComposer) {
        super(activity);
        this.activity = activity;
        this.titleId = titleId;
        this.onScrollToComposer = onScrollToComposer;
        this.remoteMode = TvDiscussion.available(titleId);
        this.viewer = DeviceMarker.forScope(activity, "comment:" + titleId);
        this.localPrefs = activity.getSharedPreferences(PREFS_LOCAL, Context.MODE_PRIVATE);

        setOrientation(VERTICAL);
        setLayoutParams(new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));

        // Header Row
        LinearLayout header = new LinearLayout(activity);
        header.setOrientation(HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);

        btnThreadBack = new TextView(activity);
        btnThreadBack.setText("←");
        btnThreadBack.setTextColor(Color.WHITE);
        btnThreadBack.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        btnThreadBack.setPadding(dp(4), dp(2), dp(10), dp(2));
        btnThreadBack.setVisibility(GONE);
        btnThreadBack.setOnClickListener(v -> exitThread());
        header.addView(btnThreadBack);

        headingView = new TextView(activity);
        headingView.setText("Comentarios");
        headingView.setTextColor(Color.WHITE);
        headingView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        headingView.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        header.addView(headingView);

        countPill = makeSmallPill("", COLOR_SURFACE_ALT, COLOR_MUTED);
        countPill.setVisibility(GONE);
        LayoutParams cpLp = wrapLp(dp(8), 0, 0, 0);
        header.addView(countPill, cpLp);

        View spacer = new View(activity);
        header.addView(spacer, new LayoutParams(0, 1, 1f));

        if (!remoteMode) {
            modePill = makeSmallPill("Modo local", Color.parseColor("#1D2636"), COLOR_MUTED);
            LayoutParams mpLp = wrapLp(0, 0, dp(6), 0);
            header.addView(modePill, mpLp);
        } else {
            modePill = null;
        }

        TextView altchaPill = makeSmallPill("ALTCHA", Color.parseColor("#132A38"), COLOR_CYAN);
        header.addView(altchaPill, wrapLp(0, 0, dp(6), 0));

        btnExpandToggle = new TextView(activity);
        btnExpandToggle.setText("Expandir");
        btnExpandToggle.setTextColor(Color.WHITE);
        btnExpandToggle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        btnExpandToggle.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        btnExpandToggle.setPadding(dp(10), dp(4), dp(10), dp(4));
        btnExpandToggle.setBackground(roundRect(Color.parseColor("#223044"), Color.parseColor("#354A66"), 14, 1));
        btnExpandToggle.setOnClickListener(v -> {
            if (onToggleExpand != null) onToggleExpand.run();
        });
        header.addView(btnExpandToggle);

        addView(header, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));

        // Collapsed Composer Button
        collapsedComposer = new TextView(activity);
        collapsedComposer.setText("Agrega un comentario público…");
        collapsedComposer.setTextColor(COLOR_MUTED);
        collapsedComposer.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
        collapsedComposer.setPadding(dp(14), dp(12), dp(14), dp(12));
        collapsedComposer.setBackground(roundRect(COLOR_SURFACE_ALT, COLOR_BORDER, 10, 1));
        collapsedComposer.setOnClickListener(v -> {
            if (!expanded && onToggleExpand != null) {
                onToggleExpand.run();
            }
            expandComposer();
        });
        LayoutParams ccLp = new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        ccLp.topMargin = dp(12);
        addView(collapsedComposer, ccLp);

        // Expanded Composer Card
        expandedComposer = new LinearLayout(activity);
        expandedComposer.setOrientation(VERTICAL);
        expandedComposer.setPadding(dp(12), dp(12), dp(12), dp(12));
        expandedComposer.setBackground(roundRect(COLOR_SURFACE, COLOR_BORDER, 12, 1));
        expandedComposer.setVisibility(GONE);

        inputView = new EditText(activity);
        inputView.setHint("Escribe tu comentario…");
        inputView.setHintTextColor(Color.parseColor("#6E8199"));
        inputView.setTextColor(Color.WHITE);
        inputView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        inputView.setMinLines(2);
        inputView.setMaxLines(5);
        inputView.setGravity(Gravity.TOP | Gravity.START);
        inputView.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        inputView.setFilters(new InputFilter[]{new InputFilter.LengthFilter(MAX_LEN)});
        inputView.setPadding(dp(12), dp(10), dp(12), dp(10));
        inputView.setBackground(roundRect(Color.parseColor("#0D131D"), Color.parseColor("#2A3B50"), 8, 1));
        expandedComposer.addView(inputView, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));

        charCounter = new TextView(activity);
        charCounter.setText("0 / " + MAX_LEN);
        charCounter.setTextColor(COLOR_MUTED);
        charCounter.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        charCounter.setGravity(Gravity.END);
        LayoutParams cntLp = new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        cntLp.topMargin = dp(5);
        expandedComposer.addView(charCounter, cntLp);

        inputView.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {}
            @Override
            public void afterTextChanged(Editable s) {
                int len = s != null ? s.length() : 0;
                charCounter.setText(len + " / " + MAX_LEN);
                if (len > 0 && composerStatus.getVisibility() == VISIBLE) {
                    String cur = composerStatus.getText().toString();
                    if (cur.startsWith("Escribe")) setComposerStatus("", false);
                }
            }
        });

        // ALTCHA Proof-of-Work Widget
        altchaWidget = new AltchaWidgetView(activity, remoteMode);
        LayoutParams awLp = new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        awLp.topMargin = dp(10);
        expandedComposer.addView(altchaWidget, awLp);

        composerStatus = new TextView(activity);
        composerStatus.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        composerStatus.setVisibility(GONE);
        LayoutParams csLp = new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        csLp.topMargin = dp(8);
        expandedComposer.addView(composerStatus, csLp);

        altchaWidget.setOnStateChangedListener(st -> {
            if (st == AltchaWidgetView.State.VERIFIED && composerStatus.getVisibility() == VISIBLE) {
                String cur = composerStatus.getText().toString();
                if (cur.contains("ALTCHA") || cur.contains("robot")) {
                    setComposerStatus("", false);
                }
            }
        });

        LinearLayout btnRow = new LinearLayout(activity);
        btnRow.setOrientation(HORIZONTAL);
        btnRow.setGravity(Gravity.END | Gravity.CENTER_VERTICAL);
        LayoutParams brLp = new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        brLp.topMargin = dp(10);

        btnCancel = new TextView(activity);
        btnCancel.setText("Cancelar");
        btnCancel.setTextColor(COLOR_MUTED);
        btnCancel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        btnCancel.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        btnCancel.setPadding(dp(14), dp(9), dp(14), dp(9));
        btnCancel.setBackground(roundRect(Color.parseColor("#1D2838"), Color.parseColor("#2E3E54"), 20, 1));
        btnCancel.setOnClickListener(v -> collapseComposer(true));
        btnRow.addView(btnCancel, wrapLp(0, 0, dp(8), 0));

        btnPublish = new TextView(activity);
        btnPublish.setText("Publicar");
        btnPublish.setTextColor(Color.WHITE);
        btnPublish.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        btnPublish.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        btnPublish.setPadding(dp(18), dp(9), dp(18), dp(9));
        btnPublish.setBackground(roundRect(COLOR_CERULEAN, Color.TRANSPARENT, 20, 0));
        btnPublish.setOnClickListener(v -> onPublishClicked());
        btnRow.addView(btnPublish);

        expandedComposer.addView(btnRow, brLp);

        LayoutParams ecLp = new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        ecLp.topMargin = dp(12);
        addView(expandedComposer, ecLp);

        // Loading bar
        loadingBar = new ProgressBar(activity);
        loadingBar.setIndeterminateTintList(android.content.res.ColorStateList.valueOf(COLOR_CYAN));
        loadingBar.setVisibility(GONE);
        LayoutParams lbLp = new LayoutParams(dp(24), dp(24));
        lbLp.gravity = Gravity.CENTER_HORIZONTAL;
        lbLp.topMargin = dp(16);
        addView(loadingBar, lbLp);

        // List container
        listContainer = new LinearLayout(activity);
        listContainer.setOrientation(VERTICAL);
        LayoutParams lcLp = new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        lcLp.topMargin = dp(12);
        addView(listContainer, lcLp);

        // Status / Error line
        listStatus = new TextView(activity);
        listStatus.setTextColor(COLOR_MUTED);
        listStatus.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        listStatus.setGravity(Gravity.CENTER);
        listStatus.setVisibility(GONE);
        LayoutParams lsLp = new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        lsLp.topMargin = dp(8);
        addView(listStatus, lsLp);

        // Load More / Retry button
        btnMore = new TextView(activity);
        btnMore.setText("Ver más comentarios");
        btnMore.setTextColor(COLOR_CYAN);
        btnMore.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        btnMore.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        btnMore.setGravity(Gravity.CENTER);
        btnMore.setPadding(dp(16), dp(10), dp(16), dp(10));
        btnMore.setBackground(roundRect(COLOR_SURFACE_ALT, COLOR_BORDER, 10, 1));
        btnMore.setVisibility(GONE);
        btnMore.setOnClickListener(v -> loadPage(false));
        LayoutParams moreLp = new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        moreLp.topMargin = dp(10);
        addView(btnMore, moreLp);
    }

    public void setOnToggleExpandListener(Runnable listener) {
        this.onToggleExpand = listener;
    }

    public void setExpanded(boolean expanded) {
        if (this.expanded == expanded) return;
        this.expanded = expanded;
        btnExpandToggle.setText(expanded ? "Contraer" : "Expandir");
        if (!expanded && expandedComposer.getVisibility() == VISIBLE) {
            collapseComposer(false);
        }
        renderCurrentItems();
        if (!expanded) {
            btnMore.setVisibility(GONE);
        } else {
            String cursor = activeThread == null ? rootCursor : replyCursor;
            btnMore.setVisibility(cursor == null ? GONE : VISIBLE);
        }
    }

    public boolean isExpanded() {
        return expanded;
    }

    public void loadInitialIfNeeded() {
        if (initialized || released) return;
        initialized = true;
        loadPage(true);
    }

    public boolean handleBackKey(KeyEvent event) {
        if (event.getKeyCode() != KeyEvent.KEYCODE_BACK) return false;
        if (expandedComposer.getVisibility() == VISIBLE) {
            if (event.getAction() == KeyEvent.ACTION_DOWN) collapseComposer(false);
            return true;
        }
        if (activeThread != null) {
            if (event.getAction() == KeyEvent.ACTION_DOWN) exitThread();
            return true;
        }
        return false;
    }

    public void release() {
        released = true;
        altchaWidget.release();
        executor.shutdownNow();
    }

    private void expandComposer() {
        collapsedComposer.setVisibility(GONE);
        expandedComposer.setVisibility(VISIBLE);
        inputView.setHint(activeThread == null ? "Escribe un comentario público…" : "Escribe una respuesta…");
        String parentKey = activeThread == null ? "" : activeThread.id;
        if (parentKey.equals(draftParent) && !draftBody.isEmpty()) {
            inputView.setText(draftBody);
            inputView.setSelection(inputView.length());
        }
        setComposerStatus("", false);
        inputView.requestFocus();
        InputMethodManager imm = (InputMethodManager) activity.getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm != null) imm.showSoftInput(inputView, InputMethodManager.SHOW_IMPLICIT);
        if (onScrollToComposer != null) post(onScrollToComposer);
    }

    private void collapseComposer(boolean clearDraft) {
        hideKeyboard();
        if (clearDraft) {
            inputView.setText("");
            draftBody = "";
            draftRequest = null;
        }
        setComposerStatus("", false);
        expandedComposer.setVisibility(GONE);
        collapsedComposer.setVisibility(VISIBLE);
        collapsedComposer.setText(activeThread == null ? "Agrega un comentario público…" : "Escribe una respuesta…");
    }

    private void hideKeyboard() {
        InputMethodManager imm = (InputMethodManager) activity.getSystemService(Context.INPUT_METHOD_SERVICE);
        if (imm != null) {
            imm.hideSoftInputFromWindow(inputView.getWindowToken(), 0);
        }
        inputView.clearFocus();
    }

    private void onPublishClicked() {
        if (posting) return;
        String body = inputView.getText() != null ? inputView.getText().toString().trim() : "";
        if (body.isEmpty()) {
            setComposerStatus("Escribe un mensaje.", true);
            inputView.requestFocus();
            return;
        }
        if (!altchaWidget.isVerified()) {
            altchaWidget.highlightRequired();
            setComposerStatus("Marca 'No soy un robot' (ALTCHA) antes de publicar.", true);
            return;
        }
        AltchaEngine.Solution sol = altchaWidget.getSolution();
        if (sol == null) {
            altchaWidget.highlightRequired();
            setComposerStatus("La verificación ALTCHA expiró. Toca para verificar de nuevo.", true);
            return;
        }
        publishComment(activeThread, body, sol);
    }

    private void publishComment(CommentItem parent, String body, AltchaEngine.Solution sol) {
        String parentId = parent == null ? "" : parent.id;
        if (draftRequest == null || !draftParent.equals(parentId) || !draftBody.equals(body)) {
            draftRequest = UUID.randomUUID().toString();
        }
        draftParent = parentId;
        draftBody = body;

        if (!remoteMode) {
            // Local mode still strictly verifies ALTCHA Proof-of-Work & single-use challenge before saving
            if (!AltchaEngine.verifyLocalSolution(sol)) {
                altchaWidget.reset();
                setComposerStatus("No se pudo validar ALTCHA. Intenta verificar de nuevo.", true);
                return;
            }
            saveLocalComment(parent, body);
            altchaWidget.reset();
            collapseComposer(true);
            loadPage(true);
            return;
        }

        posting = true;
        btnPublish.setEnabled(false);
        btnPublish.setAlpha(0.6f);
        setComposerStatus("Publicando…", false);
        final int gen = viewGeneration;

        JSONObject params = baseParams();
        put(params, "p_parent", parent == null ? null : parent.id);
        put(params, "p_request", draftRequest);
        put(params, "p_body", body);
        put(params, "p_altcha", sol.toJson());
        callRpc("rtvc_post_discussion_verified", params, result -> handlePublishResponse(parent, result, gen));
    }

    private void handlePublishResponse(CommentItem parent, RpcResult result, int gen) {
        posting = false;
        btnPublish.setEnabled(true);
        btnPublish.setAlpha(1f);
        JSONObject json = result.body;
        boolean saved = json != null && json.optBoolean("published");
        if (saved) {
            draftBody = "";
            draftRequest = null;
            if (parent != null) parent.replies++;
            altchaWidget.reset();
            if (gen == viewGeneration) {
                collapseComposer(true);
                loadPage(true);
            }
            return;
        }
        String reason = json != null ? json.optString("reason", "") : "";
        if ("captcha_invalid".equals(reason)) {
            altchaWidget.reset();
            setComposerStatus("Verificación ALTCHA inválida o expirada. Intenta de nuevo.", true);
        } else if ("rate_limit".equals(reason)) {
            setComposerStatus("Espera un momento antes de volver a publicar.", true);
        } else {
            setComposerStatus("No se pudo publicar. Puedes reintentar con el mismo texto.", true);
        }
    }

    private void openThread(CommentItem comment) {
        activeThread = comment;
        viewGeneration++;
        replies.clear();
        replyCursor = null;
        loading = false;
        collapseComposer(false);
        updateHeader();
        loadPage(true);
    }

    private void exitThread() {
        activeThread = null;
        viewGeneration++;
        loading = false;
        collapseComposer(false);
        updateHeader();
        renderCurrentItems();
    }

    private void updateHeader() {
        boolean inThread = activeThread != null;
        btnThreadBack.setVisibility(inThread ? VISIBLE : GONE);
        headingView.setText(inThread ? "Respuestas" : "Comentarios");
        collapsedComposer.setText(inThread ? "Escribe una respuesta…" : "Agrega un comentario público…");
        int count = inThread ? replies.size() : roots.size();
        if (count > 0) {
            countPill.setText(String.valueOf(count));
            countPill.setVisibility(VISIBLE);
        } else {
            countPill.setVisibility(GONE);
        }
    }

    private void loadPage(boolean reset) {
        if (loading || released) return;
        if (!remoteMode) {
            loadLocalItems();
            return;
        }
        loading = true;
        final int gen = viewGeneration;
        final CommentItem parent = activeThread;
        if (reset) {
            loadingBar.setVisibility(VISIBLE);
            listStatus.setVisibility(GONE);
        }
        JSONObject params = baseParams();
        put(params, "p_thread", parent == null ? null : parent.id);
        put(params, "p_before", reset ? null : (parent == null ? rootCursor : replyCursor));
        callRpc("rtvc_discussion", params, result -> {
            if (gen != viewGeneration || released) return;
            loading = false;
            loadingBar.setVisibility(GONE);
            JSONArray items = result.body != null ? result.body.optJSONArray("items") : null;
            if (items == null) {
                listStatus.setText("No se pudieron cargar los comentarios.");
                listStatus.setVisibility(VISIBLE);
                btnMore.setText("Reintentar");
                btnMore.setVisibility(VISIBLE);
                btnMore.setOnClickListener(v -> loadPage(reset));
                return;
            }
            btnMore.setText("Ver más comentarios");
            btnMore.setOnClickListener(v -> loadPage(false));
            String cursor = result.body.isNull("next") ? null : result.body.optString("next");
            List<CommentItem> target = parent == null ? roots : replies;
            if (parent == null) rootCursor = cursor;
            else replyCursor = cursor;
            if (reset) target.clear();
            for (int i = 0; i < items.length(); i++) {
                JSONObject obj = items.optJSONObject(i);
                if (obj != null) {
                    target.add(CommentItem.fromRemote(obj, parent == null ? null : parent.id));
                }
            }
            updateHeader();
            renderCurrentItems();
            btnMore.setVisibility(expanded && cursor != null ? VISIBLE : GONE);
        });
    }

    private void renderCurrentItems() {
        listContainer.removeAllViews();
        listStatus.setVisibility(GONE);
        boolean inThread = activeThread != null;
        if (!expanded && !inThread) {
            if (roots.isEmpty()) {
                TextView empty = new TextView(activity);
                empty.setText("Todavía no hay comentarios · Toca para comentar");
                empty.setTextColor(COLOR_MUTED);
                empty.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
                empty.setGravity(Gravity.CENTER);
                empty.setPadding(dp(14), dp(14), dp(14), dp(14));
                empty.setBackground(roundRect(COLOR_SURFACE, Color.parseColor("#1D2A3A"), 12, 1));
                empty.setOnClickListener(v -> {
                    if (onToggleExpand != null) onToggleExpand.run();
                });
                listContainer.addView(empty, cardLp(0));
            } else {
                CommentItem first = roots.get(0);
                View preview = buildCommentCard(first, false);
                preview.setOnClickListener(v -> {
                    if (onToggleExpand != null) onToggleExpand.run();
                });
                listContainer.addView(preview, cardLp(0));
                if (roots.size() > 1) {
                    TextView viewAll = new TextView(activity);
                    viewAll.setText("Ver los " + roots.size() + " comentarios");
                    viewAll.setTextColor(COLOR_CYAN);
                    viewAll.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
                    viewAll.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
                    viewAll.setPadding(dp(4), dp(8), dp(4), dp(2));
                    viewAll.setOnClickListener(v -> {
                        if (onToggleExpand != null) onToggleExpand.run();
                    });
                    listContainer.addView(viewAll, cardLp(dp(2)));
                }
            }
            return;
        }
        if (inThread) {
            listContainer.addView(buildCommentCard(activeThread, true), cardLp(0));
        }
        List<CommentItem> items = inThread ? replies : roots;
        if (items.isEmpty()) {
            TextView empty = new TextView(activity);
            empty.setText(inThread
                    ? "Todavía no hay respuestas. Sé el primero en responder."
                    : "Todavía no hay comentarios. ¡Comparte tu opinión sobre este título!");
            empty.setTextColor(COLOR_MUTED);
            empty.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13.5f);
            empty.setGravity(Gravity.CENTER);
            empty.setPadding(dp(16), dp(22), dp(16), dp(22));
            empty.setBackground(roundRect(COLOR_SURFACE, Color.parseColor("#1D2A3A"), 12, 1));
            listContainer.addView(empty, cardLp(inThread ? dp(10) : 0));
            return;
        }
        for (int i = 0; i < items.size(); i++) {
            listContainer.addView(buildCommentCard(items.get(i), false), cardLp(i == 0 && !inThread ? 0 : dp(8)));
        }
    }

    private View buildCommentCard(CommentItem item, boolean isExpandedParent) {
        LinearLayout card = new LinearLayout(activity);
        card.setOrientation(VERTICAL);
        card.setPadding(dp(13), dp(11), dp(13), dp(10));
        int bg = isExpandedParent ? Color.parseColor("#1A2636") : COLOR_SURFACE;
        int stroke = isExpandedParent ? Color.parseColor("#2E4661") : Color.parseColor("#1F2D3E");
        card.setBackground(roundRect(bg, stroke, 12, 1));

        // Meta row
        LinearLayout meta = new LinearLayout(activity);
        meta.setOrientation(HORIZONTAL);
        meta.setGravity(Gravity.CENTER_VERTICAL);

        TextView author = new TextView(activity);
        author.setText(item.own ? "Tú" : "Espectador");
        author.setTextColor(item.own ? COLOR_CYAN : Color.parseColor("#CBD5E1"));
        author.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        author.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        meta.addView(author);

        String rel = relativeDate(item.createdAt);
        if (!rel.isEmpty()) {
            TextView dateView = new TextView(activity);
            dateView.setText(" · " + rel);
            dateView.setTextColor(COLOR_MUTED);
            dateView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
            meta.addView(dateView);
        }
        card.addView(meta);

        // Body
        TextView bodyView = new TextView(activity);
        bodyView.setText(item.body);
        bodyView.setTextColor(COLOR_TEXT);
        bodyView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        bodyView.setLineSpacing(dp(2), 1.0f);
        LayoutParams bLp = new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        bLp.topMargin = dp(6);
        card.addView(bodyView, bLp);

        // Action row
        LinearLayout actions = new LinearLayout(activity);
        actions.setOrientation(HORIZONTAL);
        actions.setGravity(Gravity.CENTER_VERTICAL);
        LayoutParams aLp = new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        aLp.topMargin = dp(8);

        TextView likeBtn = makeActionChip(likeLabel(item), "like".equals(item.reaction));
        TextView dislikeBtn = makeActionChip("dislike".equals(item.reaction) ? "No me gusta ✓" : "No me gusta",
                "dislike".equals(item.reaction));
        likeBtn.setOnClickListener(v -> react(item, "like", () -> {
            updateReactionChip(likeBtn, likeLabel(item), "like".equals(item.reaction));
            updateReactionChip(dislikeBtn, "dislike".equals(item.reaction) ? "No me gusta ✓" : "No me gusta",
                    "dislike".equals(item.reaction));
        }));
        dislikeBtn.setOnClickListener(v -> react(item, "dislike", () -> {
            updateReactionChip(likeBtn, likeLabel(item), "like".equals(item.reaction));
            updateReactionChip(dislikeBtn, "dislike".equals(item.reaction) ? "No me gusta ✓" : "No me gusta",
                    "dislike".equals(item.reaction));
        }));

        actions.addView(likeBtn, wrapLp(0, 0, dp(8), 0));
        actions.addView(dislikeBtn, wrapLp(0, 0, dp(8), 0));

        if (activeThread == null && item.parentId == null) {
            String rLabel = item.replies == 0 ? "Responder"
                    : (item.replies == 1 ? "1 respuesta" : item.replies + " respuestas");
            TextView replyBtn = makeActionChip(rLabel, false);
            replyBtn.setOnClickListener(v -> openThread(item));
            actions.addView(replyBtn);
        }

        card.addView(actions, aLp);
        return card;
    }

    private void react(CommentItem item, String choice, Runnable update) {
        String next = choice.equals(item.reaction) ? "" : choice;
        if (!remoteMode) {
            String prev = item.reaction == null ? "" : item.reaction;
            if ("like".equals(prev) && item.likes > 0) item.likes--;
            if ("like".equals(next)) item.likes++;
            item.reaction = next;
            persistLocalReaction(item);
            update.run();
            return;
        }
        if (reacting) return;
        reacting = true;
        JSONObject params = baseParams();
        put(params, "p_comment", item.id);
        put(params, "p_reaction", next.isEmpty() ? null : next);
        callRpc("rtvc_react_to_comment", params, result -> {
            reacting = false;
            if (result.body != null) {
                item.reaction = result.body.isNull("reaction") ? "" : result.body.optString("reaction");
                item.likes = result.body.optInt("likes");
                update.run();
            }
        });
    }

    private String likeLabel(CommentItem item) {
        String base = "like".equals(item.reaction) ? "Me gusta ✓" : "Me gusta";
        return item.likes > 0 ? base + " (" + item.likes + ")" : base;
    }

    private void loadLocalItems() {
        List<CommentItem> all = readAllLocalComments();
        roots.clear();
        replies.clear();
        for (CommentItem c : all) {
            if (activeThread == null) {
                if (TextUtils.isEmpty(c.parentId)) {
                    int cnt = 0;
                    for (CommentItem r : all) {
                        if (c.id.equals(r.parentId)) cnt++;
                    }
                    c.replies = cnt;
                    roots.add(c);
                }
            } else if (activeThread.id.equals(c.parentId)) {
                replies.add(c);
            }
        }
        Collections.reverse(roots);
        Collections.reverse(replies);
        loadingBar.setVisibility(GONE);
        btnMore.setVisibility(GONE);
        updateHeader();
        renderCurrentItems();
    }

    private List<CommentItem> readAllLocalComments() {
        List<CommentItem> list = new ArrayList<>();
        String raw = localPrefs.getString("t:" + titleId, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o != null) list.add(CommentItem.fromLocal(o));
            }
        } catch (Exception ignored) {}
        return list;
    }

    private void saveLocalComment(CommentItem parent, String body) {
        List<CommentItem> all = readAllLocalComments();
        CommentItem c = new CommentItem();
        c.id = "l_" + System.currentTimeMillis();
        c.parentId = parent == null ? null : parent.id;
        c.body = body;
        SimpleDateFormat fmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.ROOT);
        fmt.setTimeZone(TimeZone.getTimeZone("UTC"));
        c.createdAt = fmt.format(new Date());
        c.own = true;
        c.likes = 0;
        c.reaction = "";
        all.add(c);
        JSONArray arr = new JSONArray();
        for (CommentItem item : all) arr.put(item.toLocalJson());
        localPrefs.edit().putString("t:" + titleId, arr.toString()).apply();
    }

    private void persistLocalReaction(CommentItem updated) {
        List<CommentItem> all = readAllLocalComments();
        JSONArray arr = new JSONArray();
        for (CommentItem item : all) {
            if (item.id.equals(updated.id)) {
                item.likes = updated.likes;
                item.reaction = updated.reaction;
            }
            arr.put(item.toLocalJson());
        }
        localPrefs.edit().putString("t:" + titleId, arr.toString()).apply();
    }

    private JSONObject baseParams() {
        JSONObject data = new JSONObject();
        put(data, "p_title", titleId);
        put(data, "p_viewer", viewer);
        return data;
    }

    private void callRpc(String rpc, JSONObject params, RpcCallback callback) {
        executor.execute(() -> {
            RpcResult result = postRpc(rpc, params);
            activity.runOnUiThread(() -> {
                if (!released && !activity.isDestroyed()) callback.onComplete(result);
            });
        });
    }

    private static RpcResult postRpc(String rpc, JSONObject params) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(BuildConfig.RANKINGS_URL + "/rest/v1/rpc/" + rpc);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(4_500);
            conn.setReadTimeout(8_500);
            conn.setRequestProperty("apikey", BuildConfig.SUPABASE_PUBLISHABLE_KEY);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setDoOutput(true);
            try (OutputStream out = conn.getOutputStream()) {
                out.write(params.toString().getBytes(StandardCharsets.UTF_8));
            }
            int code = conn.getResponseCode();
            if (code != 200) return new RpcResult(code, null);
            try (InputStream in = conn.getInputStream(); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buf = new byte[2048];
                for (int n; (n = in.read(buf)) != -1; ) out.write(buf, 0, n);
                return new RpcResult(code, new JSONObject(new String(out.toByteArray(), StandardCharsets.UTF_8)));
            }
        } catch (Exception ignored) {
            return new RpcResult(-1, null);
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void setComposerStatus(String msg, boolean isError) {
        composerStatus.setText(msg);
        composerStatus.setTextColor(isError ? COLOR_WARN : COLOR_MUTED);
        composerStatus.setVisibility(msg.isEmpty() ? GONE : VISIBLE);
    }

    private String relativeDate(String created) {
        if (TextUtils.isEmpty(created)) return "";
        try {
            String utc = created.replaceFirst("\\.[0-9]+", "").replaceFirst("\\+00:00$", "Z");
            SimpleDateFormat parser = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.ROOT);
            parser.setTimeZone(TimeZone.getTimeZone("UTC"));
            Date date = parser.parse(utc);
            if (date != null) {
                return DateUtils.getRelativeTimeSpanString(
                        date.getTime(), System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS).toString();
            }
        } catch (Exception ignored) {}
        return "";
    }

    private TextView makeSmallPill(String text, int bg, int fg) {
        TextView tv = new TextView(activity);
        tv.setText(text);
        tv.setTextColor(fg);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10.5f);
        tv.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
        tv.setPadding(dp(8), dp(3), dp(8), dp(3));
        tv.setBackground(roundRect(bg, Color.TRANSPARENT, 10, 0));
        return tv;
    }

    private TextView makeActionChip(String text, boolean active) {
        TextView tv = new TextView(activity);
        tv.setText(text);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        tv.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        tv.setPadding(dp(10), dp(5), dp(10), dp(5));
        updateReactionChip(tv, text, active);
        return tv;
    }

    private void updateReactionChip(TextView tv, String text, boolean active) {
        tv.setText(text);
        tv.setTextColor(active ? COLOR_CYAN : COLOR_MUTED);
        tv.setBackground(roundRect(
                active ? Color.parseColor("#24009BDB") : Color.parseColor("#1D2838"),
                active ? Color.parseColor("#5500EAFF") : Color.parseColor("#263649"),
                16, 1));
    }

    private GradientDrawable roundRect(int fill, int stroke, int radiusDp, int strokeDp) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fill);
        d.setCornerRadius(dp(radiusDp));
        if (strokeDp > 0 && stroke != Color.TRANSPARENT) {
            d.setStroke(dp(strokeDp), stroke);
        }
        return d;
    }

    private LayoutParams cardLp(int topMargin) {
        LayoutParams lp = new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        lp.topMargin = topMargin;
        return lp;
    }

    private LayoutParams wrapLp(int l, int t, int r, int b) {
        LayoutParams lp = new LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT);
        lp.setMargins(l, t, r, b);
        return lp;
    }

    private static void put(JSONObject obj, String key, Object value) {
        try {
            obj.put(key, value == null ? JSONObject.NULL : value);
        } catch (Exception ignored) {}
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
    }
}
