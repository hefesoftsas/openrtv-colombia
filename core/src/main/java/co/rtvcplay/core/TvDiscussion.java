package co.rtvcplay.core;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.Dialog;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.text.InputFilter;
import android.text.InputType;
import android.text.TextUtils;
import android.text.format.DateUtils;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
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
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class TvDiscussion extends LinearLayout {
    private static final int PANEL = 0xFF101B29;
    private static final int CARD = 0xFF192A3C;
    private static final int ACCENT = 0xFF9BE8F5;
    private static final int MUTED = 0xFFB9CEDF;
    private static final int MATCH = LayoutParams.MATCH_PARENT;
    private static final int WRAP = LayoutParams.WRAP_CONTENT;

    private static final class Comment {
        final String id;
        final String text;
        final String date;
        final boolean own;
        int likes;
        int replies;
        String reaction;

        Comment(JSONObject json) {
            id = json.optString("id");
            text = json.optString("body");
            date = json.optString("createdAt");
            own = json.optBoolean("mine");
            likes = json.optInt("likes");
            replies = json.optInt("replies");
            reaction = json.isNull("reaction") ? "" : json.optString("reaction");
        }
    }

    private interface Completed {
        void receive(JSONObject result);
    }

    private final Activity activity;
    private final String titleId;
    private final String viewer;
    private final Runnable onClose;
    private final ExecutorService network = Executors.newSingleThreadExecutor();
    private final List<Comment> roots = new ArrayList<>();
    private final List<Comment> replies = new ArrayList<>();
    private final ScrollView scroll;
    private final LinearLayout list;
    private final TextView title;
    private final TextView close;
    private final TextView compose;
    private final TextView status;
    private final TextView more;
    private Comment thread;
    private String rootCursor;
    private String replyCursor;
    private String draftBody = "";
    private String draftParent = "";
    private String draftRequest;
    private int viewGeneration;
    private boolean loading;
    private boolean released;
    private boolean posting;
    private boolean reacting;
    private AlertDialog auxiliaryDialog;

    public static boolean available(String id) {
        return id != null && id.matches("[1-9]\\d{0,8}") && !BuildConfig.RANKINGS_URL.isEmpty()
                && !BuildConfig.SUPABASE_PUBLISHABLE_KEY.isEmpty();
    }

    public static int paneWidth(Activity activity, int width) {
        int wanted = Math.round(width * 0.39f);
        int lower = Math.round(activity.getResources().getDisplayMetrics().density * 286);
        int upper = Math.round(activity.getResources().getDisplayMetrics().density * 420);
        return Math.min(Math.round(width * 0.50f), Math.min(upper, Math.max(lower, wanted)));
    }

    public static void showFromDetails(Activity activity, String titleId, String name) {
        if (!available(titleId) || activity.isFinishing()) return;
        Dialog dialog = new Dialog(activity);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        TvDiscussion panel = new TvDiscussion(activity, titleId, name, dialog::dismiss);
        dialog.setContentView(panel);
        dialog.setOnDismissListener(unused -> panel.release());
        dialog.setOnKeyListener((unused, key, event) -> panel.handleBackKey(event));
        Window window = dialog.getWindow();
        if (window != null) {
            window.setBackgroundDrawable(new ColorDrawable(PANEL));
            window.setGravity(Gravity.END);
            window.getDecorView().setSystemUiVisibility(activity.getWindow().getDecorView().getSystemUiVisibility());
        }
        dialog.show();
        if (window != null) {
            window.setLayout(paneWidth(activity, activity.getResources().getDisplayMetrics().widthPixels), MATCH);
        }
        panel.start();
    }

    public TvDiscussion(Activity activity, String titleId, String name, Runnable onClose) {
        super(activity);
        this.activity = activity;
        this.titleId = titleId;
        this.onClose = onClose;
        viewer = DeviceMarker.forScope(activity, "comment:" + titleId);
        setOrientation(VERTICAL);
        setPadding(dp(19), dp(17), dp(19), dp(12));
        setBackgroundColor(PANEL);

        LinearLayout heading = new LinearLayout(activity);
        heading.setGravity(Gravity.CENTER_VERTICAL);
        title = text("Comentarios", 22, Color.WHITE, true);
        if (android.os.Build.VERSION.SDK_INT >= 28) title.setAccessibilityHeading(true);
        heading.addView(title, new LayoutParams(0, WRAP, 1));
        close = button("Cerrar", view -> goBack());
        heading.addView(close, new LayoutParams(WRAP, WRAP));
        addView(heading);

        TextView context = text(name, 14, MUTED, false);
        context.setMaxLines(2);
        context.setEllipsize(TextUtils.TruncateAt.END);
        addView(context, vertical(4));
        compose = button("Escribir comentario", view -> editComment());
        addView(compose, vertical(10));

        scroll = new ScrollView(activity);
        scroll.setFillViewport(false);
        scroll.setFocusable(false);
        scroll.setDescendantFocusability(FOCUS_AFTER_DESCENDANTS);
        list = new LinearLayout(activity);
        list.setOrientation(VERTICAL);
        list.setPadding(dp(2), dp(3), dp(2), dp(7));
        list.setClipChildren(false);
        list.setClipToPadding(false);
        scroll.addView(list, new ScrollView.LayoutParams(MATCH, WRAP));
        LayoutParams scrollParams = new LayoutParams(MATCH, 0, 1);
        scrollParams.topMargin = dp(8);
        addView(scroll, scrollParams);

        status = text("", 13, MUTED, false);
        status.setVisibility(GONE);
        addView(status, vertical(3));
        more = button("Ver más", view -> loadPage(false));
        more.setVisibility(GONE);
        addView(more, vertical(5));
    }

    public void start() {
        compose.requestFocus();
        loadPage(true);
    }

    public boolean handleBackKey(KeyEvent event) {
        if (event.getKeyCode() != KeyEvent.KEYCODE_BACK) return false;
        if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) goBack();
        return true;
    }

    private void goBack() {
        if (thread == null) {
            onClose.run();
            return;
        }
        Comment previous = thread;
        thread = null;
        viewGeneration++;
        loading = false;
        renderPage();
        View selected = list.findViewWithTag(previous.id);
        if (selected != null) selected.requestFocus();
        else compose.requestFocus();
    }

    public void release() {
        released = true;
        if (auxiliaryDialog != null) auxiliaryDialog.dismiss();
        network.shutdownNow();
    }

    private void openThread(Comment comment) {
        thread = comment;
        viewGeneration++;
        replies.clear();
        replyCursor = null;
        loading = false;
        renderPage();
        compose.requestFocus();
        loadPage(true);
    }

    private void renderPage() {
        boolean inThread = thread != null;
        title.setText(inThread ? "Respuestas" : "Comentarios");
        close.setText(inThread ? "Volver" : "Cerrar");
        compose.setText(inThread ? "Responder" : "Escribir comentario");
        setStatus("");
        list.removeAllViews();
        if (inThread) addExpanded(thread);
        for (Comment comment : inThread ? replies : roots) addCard(comment, inThread);
        more.setText("Ver más");
        more.setOnClickListener(view -> loadPage(false));
        more.setVisibility((inThread ? replyCursor : rootCursor) == null ? GONE : VISIBLE);
    }

    private void loadPage(boolean reset) {
        if (loading) return;
        loading = true;
        final int generation = viewGeneration;
        final Comment parent = thread;
        final View focusedBefore = findFocus();
        setStatus("Cargando…");
        JSONObject params = params();
        put(params, "p_thread", parent == null ? null : parent.id);
        put(params, "p_before", reset ? null : parent == null ? rootCursor : replyCursor);
        submit("rtvc_discussion", params, result -> {
            if (generation != viewGeneration) return;
            loading = false;
            JSONArray items = result == null ? null : result.optJSONArray("items");
            if (items == null) {
                setStatus("No se pudo cargar la conversación.");
                more.setVisibility(VISIBLE);
                more.setText("Reintentar");
                more.setOnClickListener(view -> loadPage(reset));
                return;
            }
            more.setOnClickListener(view -> loadPage(false));
            String cursor = result.isNull("next") ? null : result.optString("next");
            List<Comment> entries = parent == null ? roots : replies;
            if (parent == null) rootCursor = cursor;
            else replyCursor = cursor;
            if (reset) {
                entries.clear();
                list.removeAllViews();
                if (parent != null) addExpanded(parent);
                scroll.scrollTo(0, 0);
            }
            View firstNew = null;
            for (int i = 0; i < items.length(); i++) {
                JSONObject json = items.optJSONObject(i);
                if (json == null) continue;
                Comment comment = new Comment(json);
                entries.add(comment);
                View card = addCard(comment, parent != null);
                if (firstNew == null) firstNew = card;
            }
            setStatus("");
            if (entries.isEmpty()) {
                TextView empty = text(parent == null ? "Todavía no hay comentarios." : "Todavía no hay respuestas.",
                        16, MUTED, false);
                empty.setPadding(dp(3), dp(10), dp(3), dp(10));
                list.addView(empty, vertical(7));
            }
            more.setText("Ver más");
            if (focusedBefore == more && firstNew != null) firstNew.requestFocus();
            else if (focusedBefore == more && cursor == null) compose.requestFocus();
            more.setVisibility(cursor == null ? GONE : VISIBLE);
        });
    }

    private View addCard(Comment comment, boolean isReply) {
        LinearLayout card = commentCard(comment, isReply ? 0 : 3);
        card.setTag(comment.id);
        card.setBackground(focusBackground(CARD));
        card.setFocusable(true);
        card.setOnClickListener(view -> {
            if (isReply) showReplyReactions(comment);
            else openThread(comment);
        });
        list.addView(card, vertical(6));
        return card;
    }

    private void addExpanded(Comment comment) {
        LinearLayout expanded = commentCard(comment, 0);
        LinearLayout actions = new LinearLayout(activity);
        TextView like = button(likeLabel(comment), view -> {});
        TextView dislike = button(dislikeLabel(comment), view -> {});
        like.setOnClickListener(view -> react(comment, "like", () -> {
            like.setText(likeLabel(comment));
            dislike.setText(dislikeLabel(comment));
        }));
        dislike.setOnClickListener(view -> react(comment, "dislike", () -> {
            like.setText(likeLabel(comment));
            dislike.setText(dislikeLabel(comment));
        }));
        actions.addView(like, new LayoutParams(0, WRAP, 1));
        LayoutParams second = new LayoutParams(0, WRAP, 1);
        second.leftMargin = dp(6);
        actions.addView(dislike, second);
        expanded.addView(actions, vertical(8));
        list.addView(expanded, vertical(4));
    }

    private LinearLayout commentCard(Comment comment, int maxLines) {
        LinearLayout card = new LinearLayout(activity);
        card.setOrientation(VERTICAL);
        card.setPadding(dp(12), dp(9), dp(12), dp(9));
        card.setBackground(focusBackground(CARD));
        card.addView(text((comment.own ? "Tú" : "Espectador") + relativeDate(comment.date), 13, ACCENT, true));
        TextView content = text(comment.text, 16, Color.WHITE, false);
        content.setLineSpacing(dp(3), 1f);
        if (maxLines > 0) {
            content.setMaxLines(maxLines);
            content.setEllipsize(TextUtils.TruncateAt.END);
        }
        card.addView(content, vertical(5));
        if (maxLines > 0) {
            String count = comment.replies == 1 ? "1 respuesta" : comment.replies + " respuestas";
            String likes = comment.likes == 1 ? "1 Me gusta" : comment.likes + " Me gusta";
            card.addView(text(likes + "  ·  " + count, 13, MUTED, false), vertical(6));
        }
        return card;
    }

    private String relativeDate(String created) {
        try {
            String utc = created.replaceFirst("\\.[0-9]+", "").replaceFirst("\\+00:00$", "Z");
            java.util.Date date = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.ROOT).parse(utc);
            if (date != null) return "  ·  " + DateUtils.getRelativeTimeSpanString(
                    date.getTime(), System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS);
        } catch (Exception ignored) {}
        return "";
    }

    private String likeLabel(Comment comment) {
        return ("like".equals(comment.reaction) ? "✓ " : "") + "Me gusta" + (comment.likes > 0 ? " " + comment.likes : "");
    }

    private String dislikeLabel(Comment comment) {
        return ("dislike".equals(comment.reaction) ? "✓ " : "") + "No me gusta";
    }

    private void showReplyReactions(Comment comment) {
        if (auxiliaryDialog != null) return;
        AlertDialog dialog = new AlertDialog.Builder(activity, android.R.style.Theme_Material_Dialog_Alert)
                .setTitle(comment.own ? "Tu respuesta" : "Respuesta")
                .setItems(new String[]{likeLabel(comment), dislikeLabel(comment)}, (unused, index) ->
                        react(comment, index == 0 ? "like" : "dislike", () -> {}))
                .setNegativeButton("Volver", null).create();
        showAuxiliary(dialog);
    }

    private void react(Comment comment, String choice, Runnable update) {
        if (reacting) return;
        reacting = true;
        JSONObject params = params();
        put(params, "p_comment", comment.id);
        put(params, "p_reaction", choice.equals(comment.reaction) ? null : choice);
        final int generation = viewGeneration;
        submit("rtvc_react_to_comment", params, response -> {
            reacting = false;
            if (response != null) {
                comment.reaction = response.isNull("reaction") ? "" : response.optString("reaction");
                comment.likes = response.optInt("likes");
            }
            if (generation != viewGeneration) return;
            if (response == null) setStatus("No se pudo guardar la reacción.");
            else {
                setStatus("");
                update.run();
            }
        });
    }

    private void editComment() {
        if (auxiliaryDialog != null || posting) return;
        final Comment parent = thread;
        final String parentId = parent == null ? "" : parent.id;
        EditText input = new EditText(activity);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_CAP_SENTENCES);
        input.setFilters(new InputFilter[]{new InputFilter.LengthFilter(500)});
        input.setMinLines(3);
        input.setHint(parent == null ? "Escribe un comentario" : "Escribe una respuesta");
        if (parentId.equals(draftParent)) input.setText(draftBody);
        input.setSelection(input.length());
        LinearLayout wrapper = new LinearLayout(activity);
        wrapper.setPadding(dp(22), 0, dp(22), 0);
        wrapper.setOrientation(VERTICAL);
        wrapper.addView(input, new LayoutParams(MATCH, WRAP));
        AltchaWidgetView captcha = new AltchaWidgetView(activity, true);
        wrapper.addView(captcha, vertical(9));
        AlertDialog dialog = new AlertDialog.Builder(activity, android.R.style.Theme_Material_Dialog_Alert)
                .setTitle(parent == null ? "Comentario público" : "Respuesta pública")
                .setView(wrapper).setNegativeButton("Cancelar", null).setPositiveButton("Publicar", null).create();
        Window window = dialog.getWindow();
        if (window != null) window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
        showAuxiliary(dialog);
        dialog.setOnDismissListener(unused -> {
            auxiliaryDialog = null;
            captcha.release();
        });
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(view -> {
            String body = input.getText().toString().trim();
            if (body.isEmpty()) {
                input.setError("Escribe un mensaje.");
                return;
            }
            AltchaEngine.Solution proof = captcha.getSolution();
            if (proof == null) {
                captcha.highlightRequired();
                captcha.requestFocus();
                return;
            }
            dialog.dismiss();
            post(parent, parentId, body, proof);
        });
        input.requestFocus();
    }

    private void showAuxiliary(AlertDialog dialog) {
        auxiliaryDialog = dialog;
        dialog.setOnDismissListener(unused -> auxiliaryDialog = null);
        dialog.show();
    }

    private void post(Comment parent, String parentId, String body, AltchaEngine.Solution proof) {
        if (draftRequest == null || !draftParent.equals(parentId) || !draftBody.equals(body)) {
            draftRequest = UUID.randomUUID().toString();
        }
        draftParent = parentId;
        draftBody = body;
        posting = true;
        final int generation = viewGeneration;
        setStatus("Publicando…");
        JSONObject params = params();
        put(params, "p_parent", parent == null ? null : parent.id);
        put(params, "p_request", draftRequest);
        put(params, "p_body", body);
        put(params, "p_altcha", proof.toJson());
        submit("rtvc_post_discussion_verified", params, result -> {
            posting = false;
            boolean saved = result != null && result.optBoolean("published");
            if (saved) {
                draftBody = "";
                draftRequest = null;
                if (parent != null) parent.replies++;
            }
            if (generation != viewGeneration) return;
            if (saved) loadPage(true);
            else {
                String reason = result == null ? "" : result.optString("reason");
                if ("rate_limit".equals(reason)) setStatus("Espera un momento antes de volver a publicar.");
                else if ("captcha_invalid".equals(reason)) setStatus("Completa de nuevo la verificación.");
                else setStatus("No se pudo publicar. Puedes reintentar con el mismo texto.");
            }
        });
    }

    private JSONObject params() {
        JSONObject data = new JSONObject();
        put(data, "p_title", titleId);
        put(data, "p_viewer", viewer);
        return data;
    }

    private void submit(String rpc, JSONObject params, Completed callback) {
        network.execute(() -> {
            JSONObject result = call(rpc, params);
            activity.runOnUiThread(() -> {
                if (!released && !activity.isDestroyed()) callback.receive(result);
            });
        });
    }

    private static JSONObject call(String rpc, JSONObject params) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(BuildConfig.RANKINGS_URL + "/rest/v1/rpc/" + rpc).openConnection();
            connection.setRequestMethod("POST");
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(4500);
            connection.setReadTimeout(8500);
            connection.setRequestProperty("apikey", BuildConfig.SUPABASE_PUBLISHABLE_KEY);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setDoOutput(true);
            try (OutputStream body = connection.getOutputStream()) {
                body.write(params.toString().getBytes(StandardCharsets.UTF_8));
            }
            if (connection.getResponseCode() != 200) return null;
            try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] bytes = new byte[2048];
                for (int size; (size = input.read(bytes)) != -1; ) output.write(bytes, 0, size);
                return new JSONObject(new String(output.toByteArray(), StandardCharsets.UTF_8));
            }
        } catch (Exception ignored) {
            return null;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static void put(JSONObject object, String key, Object value) {
        try {
            object.put(key, value == null ? JSONObject.NULL : value);
        } catch (org.json.JSONException e) {
            throw new IllegalArgumentException(e);
        }
    }

    private void setStatus(String value) {
        status.setText(value);
        status.setVisibility(value.isEmpty() ? GONE : VISIBLE);
    }

    private TextView text(String value, int size, int color, boolean bold) {
        TextView label = new TextView(activity);
        label.setText(value);
        label.setTextColor(color);
        label.setTextSize(size);
        if (bold) label.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        return label;
    }

    private TextView button(String value, OnClickListener listener) {
        TextView button = text(value, 14, Color.WHITE, true);
        button.setGravity(Gravity.CENTER);
        button.setPadding(dp(11), dp(5), dp(11), dp(5));
        button.setMinHeight(dp(42));
        button.setBackground(focusBackground(0xFF244156));
        button.setFocusable(true);
        button.setOnClickListener(listener);
        return button;
    }

    private StateListDrawable focusBackground(int fill) {
        StateListDrawable result = new StateListDrawable();
        result.addState(new int[]{android.R.attr.state_focused}, surface(fill, ACCENT));
        result.addState(new int[0], surface(fill, fill));
        return result;
    }

    private GradientDrawable surface(int fill, int border) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(fill);
        drawable.setCornerRadius(dp(9));
        drawable.setStroke(dp(2), border);
        return drawable;
    }

    private LayoutParams vertical(int topMargin) {
        LayoutParams params = new LayoutParams(MATCH, WRAP);
        params.topMargin = dp(topMargin);
        return params;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
