package co.rtvcplay.core;

import android.app.Activity;
import android.app.Dialog;
import android.content.Context;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.List;

final class SubtitleMenu {
    interface Selection {
        void select(int index);
    }

    private static final int PANEL = 0xFF111923;
    private static final int TEXT = 0xFFF3F7FD;
    private static final int MUTED = 0xFFB5C1D0;
    private static final int ACCENT = 0xFF95E9FA;

    private SubtitleMenu() {}

    static void show(Activity activity, List<String> labels, int selected, Selection selection, Runnable onClose) {
        Dialog dialog = new Dialog(activity);
        dialog.requestWindowFeature(Window.FEATURE_NO_TITLE);
        dialog.setOnDismissListener(ignored -> onClose.run());

        DisplayMetrics metrics = activity.getResources().getDisplayMetrics();
        boolean narrow = (metrics.widthPixels / metrics.density) < 520f;

        LinearLayout panel = new LinearLayout(activity);
        panel.setOrientation(LinearLayout.VERTICAL);
        int inset = dp(activity, narrow ? 20 : 24);
        panel.setPadding(inset, inset, inset, inset);
        panel.setBackground(surface(activity, PANEL, 0xFF344354, 18));

        TextView title = text(activity, "Subtítulos", narrow ? 22 : 27, TEXT, true);
        panel.addView(title, rowParams(activity, 0));
        if (android.os.Build.VERSION.SDK_INT >= 28) title.setAccessibilityHeading(true);

        TextView description = text(activity, "Idioma del texto en pantalla", narrow ? 14 : 15, MUTED, false);
        LinearLayout.LayoutParams descriptionParams = rowParams(activity, 6);
        descriptionParams.bottomMargin = dp(activity, 16);
        panel.addView(description, descriptionParams);

        View selectedRow = null;
        ScrollView list = new ScrollView(activity);
        list.setVerticalScrollBarEnabled(labels.size() > 4);
        list.setFocusable(false);
        LinearLayout items = new LinearLayout(activity);
        items.setOrientation(LinearLayout.VERTICAL);
        list.addView(items);
        panel.addView(list, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT,
                dp(activity, Math.min(labels.size(), 5) * 53)));

        for (int index = 0; index < labels.size(); index++) {
            boolean active = index == selected;
            LinearLayout option = new LinearLayout(activity);
            option.setGravity(Gravity.CENTER_VERTICAL);
            option.setPadding(dp(activity, 14), 0, dp(activity, 14), 0);
            option.setBackground(optionBackground(activity, active));
            option.setFocusable(true);
            option.setClickable(true);
            option.setSelected(active);

            String label = labels.get(index);
            TextView name = text(activity, label, 16, TEXT, active);
            name.setSingleLine(true);
            name.setEllipsize(TextUtils.TruncateAt.END);
            option.addView(name, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
            if (active) {
                TextView mark = text(activity, "✓", 20, ACCENT, true);
                mark.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
                option.addView(mark);
            }
            option.setContentDescription(label + (active ? ", seleccionado" : ""));
            int choice = index;
            option.setOnClickListener(view -> {
                selection.select(choice);
                dialog.dismiss();
            });
            LinearLayout.LayoutParams item = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, dp(activity, 49));
            item.bottomMargin = dp(activity, 4);
            items.addView(option, item);
            if (active) selectedRow = option;
        }

        TextView close = text(activity, "Cerrar", 16, TEXT, true);
        close.setGravity(Gravity.CENTER);
        close.setBackground(optionBackground(activity, false));
        close.setFocusable(true);
        close.setClickable(true);
        close.setOnClickListener(view -> dialog.dismiss());
        LinearLayout.LayoutParams closeParams = new LinearLayout.LayoutParams(dp(activity, 112), dp(activity, 44));
        closeParams.topMargin = dp(activity, 14);
        closeParams.gravity = Gravity.END;
        panel.addView(close, closeParams);

        dialog.setContentView(panel);
        Window window = dialog.getWindow();
        if (window != null) {
            window.setBackgroundDrawable(new ColorDrawable(Color.TRANSPARENT));
            window.setGravity(narrow ? Gravity.CENTER : (Gravity.END | Gravity.CENTER_VERTICAL));
            window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND);
            WindowManager.LayoutParams attrs = window.getAttributes();
            attrs.dimAmount = 0.35f;
            attrs.x = narrow ? 0 : dp(activity, 34);
            window.setAttributes(attrs);
        }
        dialog.show();
        if (window != null) {
            int maxWidth = metrics.widthPixels - dp(activity, narrow ? 32 : 68);
            int width = Math.min(dp(activity, 390), Math.max(dp(activity, 260), maxWidth));
            window.setLayout(width, LinearLayout.LayoutParams.WRAP_CONTENT);
        }
        if (selectedRow != null) selectedRow.requestFocus();
        else close.requestFocus();
    }

    private static StateListDrawable optionBackground(Context context, boolean selected) {
        StateListDrawable background = new StateListDrawable();
        background.addState(new int[]{android.R.attr.state_focused}, surface(context, 0xFF243D50, ACCENT, 10));
        background.addState(new int[]{android.R.attr.state_pressed}, surface(context, 0xFF2A455A, ACCENT, 10));
        background.addState(new int[0], surface(context, selected ? 0xFF203142 : 0xFF192430,
                Color.TRANSPARENT, 10));
        return background;
    }

    private static GradientDrawable surface(Context context, int fill, int stroke, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(fill);
        shape.setCornerRadius(dp(context, radius));
        if (stroke != Color.TRANSPARENT) shape.setStroke(dp(context, 2), stroke);
        return shape;
    }

    private static TextView text(Context context, String label, int size, int color, boolean medium) {
        TextView view = new TextView(context);
        view.setText(label);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setTypeface(Typeface.create(medium ? "sans-serif-medium" : "sans-serif", Typeface.NORMAL));
        view.setIncludeFontPadding(false);
        return view;
    }

    private static LinearLayout.LayoutParams rowParams(Context context, int top) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        params.topMargin = dp(context, top);
        return params;
    }

    private static int dp(Context context, int value) {
        return Math.round(value * context.getResources().getDisplayMetrics().density);
    }
}
