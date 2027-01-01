package co.rtvcplay.core;

import android.app.Activity;
import android.app.Dialog;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.net.Uri;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.TextUtils;
import android.text.style.ForegroundColorSpan;
import android.text.style.StyleSpan;
import android.text.style.UnderlineSpan;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.ImageView;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

final class ActorBiography {
    private static final int PAGE = 0xFF101721;
    private static final int PANEL = 0xFF192432;
    private static final int MUTED = 0xFFBDCCDE;
    private static final Pattern HEADING = Pattern.compile("^={2,6}\\s*(.*?)\\s*={2,6}$");
    private static final Pattern FOOTNOTES = Pattern.compile(
            "^(referencias|enlaces externos|véase también|bibliografía|notas|references|external links|see also|bibliography|notes)$",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);

    static final class Article {
        final String text;
        final String language;
        final long pageId;
        final String photoUrl;

        Article(String text, String language, long pageId, String photoUrl) {
            this.text = text;
            this.language = language;
            this.pageId = pageId;
            this.photoUrl = photoUrl;
        }
    }

    private final Activity activity;
    private final Dialog dialog;
    private final TextView body;
    private final TextView credit;
    private final ScrollView scroll;
    private final TextView back;
    final ImageView portrait;

    ActorBiography(Activity activity, String name, String summary, String source, Runnable onClose) {
        this.activity = activity;
        dialog = new Dialog(activity);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        dialog.setOnDismissListener(ignored -> onClose.run());

        boolean compact = activity.getResources().getConfiguration().screenWidthDp < 600;
        LinearLayout panel = new LinearLayout(activity);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(compact ? 20 : 52), dp(compact ? 24 : 32), dp(compact ? 20 : 52), dp(22));
        panel.setBackgroundColor(PAGE);

        LinearLayout header = new LinearLayout(activity);
        header.setGravity(Gravity.CENTER_VERTICAL);
        portrait = new ImageView(activity);
        portrait.setScaleType(ImageView.ScaleType.CENTER_CROP);
        portrait.setBackground(surface(PANEL, 0xFF586A7F));
        portrait.setClipToOutline(true);
        portrait.setVisibility(View.GONE);
        portrait.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        LinearLayout.LayoutParams photo = new LinearLayout.LayoutParams(dp(compact ? 52 : 76), dp(compact ? 52 : 76));
        photo.rightMargin = dp(16);
        header.addView(portrait, photo);
        TextView title = text(name, compact ? 24 : 32, Color.WHITE, true);
        if (android.os.Build.VERSION.SDK_INT >= 28) title.setAccessibilityHeading(true);
        header.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
        back = text("Volver", 16, Color.WHITE, true);
        back.setGravity(Gravity.CENTER);
        back.setPadding(dp(20), dp(10), dp(20), dp(10));
        back.setMinimumHeight(dp(44));
        back.setFocusable(true);
        back.setOnClickListener(view -> dismiss());
        StateListDrawable button = new StateListDrawable();
        button.addState(new int[]{android.R.attr.state_focused}, surface(PANEL, Color.WHITE));
        button.addState(new int[0], surface(PANEL, MUTED));
        back.setBackground(button);
        header.addView(back);
        panel.addView(header, new LinearLayout.LayoutParams(-1, -2));

        scroll = new ScrollView(activity);
        scroll.setFocusable(true);
        scroll.setVerticalScrollBarEnabled(true);
        scroll.setFillViewport(true);
        scroll.setBackground(surface(PANEL, 0xFF35475E));
        scroll.setOnFocusChangeListener((view, focused) ->
                scroll.setBackground(surface(PANEL, focused ? Color.WHITE : 0xFF35475E)));
        scroll.setOnKeyListener((view, key, event) -> {
            if (event.getAction() != KeyEvent.ACTION_DOWN) return false;
            if (key == KeyEvent.KEYCODE_DPAD_UP && scroll.getScrollY() == 0) return back.requestFocus();
            if (key != KeyEvent.KEYCODE_DPAD_DOWN && key != KeyEvent.KEYCODE_DPAD_UP) return false;
            scroll.scrollBy(0, Math.max(dp(30), scroll.getHeight() * 2 / 3)
                    * (key == KeyEvent.KEYCODE_DPAD_DOWN ? 1 : -1));
            return true;
        });
        back.setOnKeyListener((view, key, event) -> key == KeyEvent.KEYCODE_DPAD_DOWN
                && event.getAction() == KeyEvent.ACTION_DOWN && scroll.requestFocus());

        LinearLayout article = new LinearLayout(activity);
        article.setOrientation(LinearLayout.VERTICAL);
        article.setPadding(dp(18), dp(18), dp(18), dp(18));
        TextView heading = text("Biografía", 19, MUTED, true);
        article.addView(heading, new LinearLayout.LayoutParams(-1, -2));
        body = text(summary, compact ? 17 : 20, Color.WHITE, false);
        body.setPadding(0, dp(12), 0, 0);
        body.setLineSpacing(dp(4), 1f);
        article.addView(body, new LinearLayout.LayoutParams(-1, -2));
        credit = text("", 13, MUTED, false);
        credit.setPadding(0, dp(18), 0, 0);
        credit.setText(TextUtils.isEmpty(source) ? "Consultando Wikipedia…" : "Consultando Wikipedia… · " + source);
        article.addView(credit, new LinearLayout.LayoutParams(-1, -2));
        scroll.addView(article);
        LinearLayout.LayoutParams scrollParams = new LinearLayout.LayoutParams(-1, 0, 1);
        scrollParams.topMargin = dp(16);
        panel.addView(scroll, scrollParams);
        dialog.setContentView(panel);
    }

    void show() {
        Window window = dialog.getWindow();
        if (window != null) {
            window.setBackgroundDrawable(new ColorDrawable(PAGE));
            window.addFlags(WindowManager.LayoutParams.FLAG_FULLSCREEN);
            window.getDecorView().setSystemUiVisibility(activity.getWindow().getDecorView().getSystemUiVisibility());
        }
        dialog.show();
        if (window != null) window.setLayout(-1, -1);
        scroll.requestFocus();
    }

    void dismiss() {
        dialog.dismiss();
    }

    void showArticle(Article article) {
        SpannableStringBuilder content = new SpannableStringBuilder();
        String pendingHeading = "";
        for (String raw : article.text.split("\\r?\\n")) {
            String line = raw.replace("\u200b", "").trim();
            if (line.isEmpty()) continue;
            Matcher heading = HEADING.matcher(line);
            if (heading.matches()) {
                String label = heading.group(1);
                if (FOOTNOTES.matcher(label).matches()) break;
                pendingHeading = label;
                continue;
            }
            if (content.length() > 0) content.append("\n\n");
            if (!pendingHeading.isEmpty()) {
                int start = content.length();
                content.append(pendingHeading);
                content.setSpan(new StyleSpan(Typeface.BOLD), start, content.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
                content.append("\n");
                pendingHeading = "";
            }
            content.append(line);
        }
        body.setText(content);
        final String wikiUrl = "https://" + article.language + ".wikipedia.org/?curid=" + article.pageId;
        String prefix = "Wikipedia · CC BY-SA 4.0 · Abrir artículo\n";
        SpannableStringBuilder creditSpan = new SpannableStringBuilder(prefix + wikiUrl);
        creditSpan.setSpan(new ForegroundColorSpan(0xFF00EAFF), prefix.length(), creditSpan.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        creditSpan.setSpan(new UnderlineSpan(), prefix.length(), creditSpan.length(), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        credit.setText(creditSpan);
        credit.setClickable(true);
        credit.setFocusable(true);
        credit.setOnClickListener(v -> {
            try {
                Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse(wikiUrl));
                open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                activity.startActivity(open);
            } catch (Exception ignored) {}
        });
        scroll.scrollTo(0, 0);
    }

    void showSummary(String summary, String source) {
        body.setText(TextUtils.isEmpty(summary) ? "No hay una biografía disponible." : summary);
        credit.setText(TextUtils.isEmpty(source) ? "No se encontró un artículo para esta ficha."
                : "Fuentes: " + source);
    }

    private TextView text(String value, int size, int color, boolean bold) {
        TextView view = new TextView(activity);
        view.setText(value);
        view.setTextSize(size);
        view.setTextColor(color);
        if (bold) view.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        return view;
    }

    private GradientDrawable surface(int color, int border) {
        GradientDrawable background = new GradientDrawable();
        background.setColor(color);
        background.setCornerRadius(dp(12));
        background.setStroke(dp(2), border);
        return background;
    }

    private int dp(int value) {
        return Math.round(value * activity.getResources().getDisplayMetrics().density);
    }
}
