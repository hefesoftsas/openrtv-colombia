package co.rtvcplay.core;

import android.app.Activity;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.widget.HorizontalScrollView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.HashSet;
import java.util.Set;

/**
 * Native D-pad-friendly side drawer for Android TV Watch Party chat, voice status,
 * quick reactions, and room controls. Matches TvDiscussion geometry and focus handling.
 */
public final class TvWatchPartyPane extends LinearLayout {

    public interface Actions {
        void onToggleMic();
        void onToggleDeafen();
        void onWriteMessage();
        void onSendReaction(String emoji);
        void onLeaveRoom();
        void onClose();
    }

    private static final int PANEL = 0xFF0F1927;
    private static final int CARD_OTHER = 0xFF1A2738;
    private static final int CARD_SELF = 0xFF0D5B7B;
    private static final int ACCENT = 0xFF8BDBFF;
    private static final int LIVE_GREEN = 0xFF2EE6A6;
    private static final int MUTED = 0xFFB0C4D8;
    private static final int MATCH = LayoutParams.MATCH_PARENT;
    private static final int WRAP = LayoutParams.WRAP_CONTENT;
    private static final int MAX_RENDERED_MESSAGES = 60;
    private static final String[] QUICK_REACTIONS = {"❤️", "😂", "🔥", "👏"};

    private final Activity activity;
    private final Actions actions;
    private final TextView titleView;
    private final TextView countView;
    private final TextView closeBtn;
    private final TextView micBtn;
    private final TextView deafBtn;
    private final TextView leaveBtn;
    private final LinearLayout peersStrip;
    private final ScrollView scroll;
    private final LinearLayout messageList;
    private final TextView emptyHint;
    private final TextView typingView;
    private final Set<String> renderedMsgIds = new HashSet<>();
    private String lastPeerSig = "";
    private boolean released = false;

    public TvWatchPartyPane(Activity activity, Actions actions) {
        super(activity);
        this.activity = activity;
        this.actions = actions;
        setOrientation(VERTICAL);
        setPadding(dp(18), dp(16), dp(18), dp(14));
        setBackgroundColor(PANEL);
        setClickable(true);

        // Header row
        LinearLayout header = new LinearLayout(activity);
        header.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout titleCol = new LinearLayout(activity);
        titleCol.setOrientation(VERTICAL);
        titleView = text("● SALA", 18, LIVE_GREEN, true);
        titleView.setSingleLine(true);
        countView = text("1 en sala", 12, MUTED, false);
        titleCol.addView(titleView);
        titleCol.addView(countView);
        header.addView(titleCol, new LayoutParams(0, WRAP, 1f));
        closeBtn = pillButton("Ocultar", 0x1FFFFFFF, Color.WHITE, v -> actions.onClose());
        header.addView(closeBtn, new LayoutParams(WRAP, WRAP));
        addView(header);

        // Voice controls row
        LinearLayout voiceRow = new LinearLayout(activity);
        voiceRow.setOrientation(HORIZONTAL);
        voiceRow.setGravity(Gravity.CENTER_VERTICAL);
        LayoutParams vrLp = new LayoutParams(MATCH, WRAP);
        vrLp.topMargin = dp(10);
        micBtn = pillButton("Hablar", 0x22FFFFFF, Color.WHITE, v -> actions.onToggleMic());
        deafBtn = pillButton("Voces", 0x22FFFFFF, Color.WHITE, v -> actions.onToggleDeafen());
        leaveBtn = pillButton("Salir", 0x33EF4444, 0xFFFFC2CC, v -> actions.onLeaveRoom());
        voiceRow.addView(micBtn, gapParams(0, 6));
        voiceRow.addView(deafBtn, gapParams(0, 6));
        voiceRow.addView(leaveBtn, new LayoutParams(WRAP, WRAP));
        addView(voiceRow, vrLp);

        // Horizontal peers strip (non-focusable visual indicator)
        HorizontalScrollView peersScroll = new HorizontalScrollView(activity);
        peersScroll.setHorizontalScrollBarEnabled(false);
        peersScroll.setFocusable(false);
        peersStrip = new LinearLayout(activity);
        peersStrip.setOrientation(HORIZONTAL);
        peersStrip.setGravity(Gravity.CENTER_VERTICAL);
        peersScroll.addView(peersStrip, new HorizontalScrollView.LayoutParams(WRAP, WRAP));
        LayoutParams psLp = new LayoutParams(MATCH, WRAP);
        psLp.topMargin = dp(8);
        addView(peersScroll, psLp);

        // Chat feed
        scroll = new ScrollView(activity);
        scroll.setFillViewport(false);
        scroll.setFocusable(false);
        scroll.setDescendantFocusability(FOCUS_AFTER_DESCENDANTS);
        messageList = new LinearLayout(activity);
        messageList.setOrientation(VERTICAL);
        messageList.setPadding(dp(2), dp(6), dp(2), dp(6));
        emptyHint = text("Comparte el código para chatear, reaccionar y hablar mientras ven juntos.", 13, MUTED, false);
        emptyHint.setGravity(Gravity.CENTER);
        emptyHint.setPadding(dp(8), dp(20), dp(8), dp(20));
        messageList.addView(emptyHint, new LayoutParams(MATCH, WRAP));
        scroll.addView(messageList, new ScrollView.LayoutParams(MATCH, WRAP));
        LayoutParams scLp = new LayoutParams(MATCH, 0, 1f);
        scLp.topMargin = dp(8);
        addView(scroll, scLp);

        // Live typing indicator
        typingView = text("", 12, ACCENT, true);
        typingView.setSingleLine(true);
        typingView.setEllipsize(TextUtils.TruncateAt.END);
        typingView.setVisibility(GONE);
        LayoutParams tvLp = new LayoutParams(MATCH, WRAP);
        tvLp.topMargin = dp(4);
        addView(typingView, tvLp);

        // Quick reaction buttons (1-click with D-pad)
        LinearLayout reactRow = new LinearLayout(activity);
        reactRow.setOrientation(HORIZONTAL);
        reactRow.setGravity(Gravity.CENTER);
        LayoutParams rrLp = new LayoutParams(MATCH, WRAP);
        rrLp.topMargin = dp(6);
        for (int i = 0; i < QUICK_REACTIONS.length; i++) {
            final String emoji = QUICK_REACTIONS[i];
            TextView rBtn = pillButton(emoji, 0x18FFFFFF, Color.WHITE, v -> actions.onSendReaction(emoji));
            rBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
            rBtn.setPadding(dp(12), dp(6), dp(12), dp(6));
            rBtn.setContentDescription("Reaccionar " + emoji);
            reactRow.addView(rBtn, gapParams(0, i < QUICK_REACTIONS.length - 1 ? 6 : 0));
        }
        addView(reactRow, rrLp);

        // Write message CTA
        TextView writeBtn = pillButton("Escribir mensaje", 0xFF1A4B63, Color.WHITE, v -> actions.onWriteMessage());
        writeBtn.setGravity(Gravity.CENTER);
        LayoutParams wbLp = new LayoutParams(MATCH, WRAP);
        wbLp.topMargin = dp(8);
        addView(writeBtn, wbLp);
    }

    public void focusInitial() {
        post(() -> {
            if (!released && closeBtn != null) closeBtn.requestFocus();
        });
    }

    public boolean handleBackKey(KeyEvent event) {
        if (event.getKeyCode() != KeyEvent.KEYCODE_BACK) return false;
        if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
            actions.onClose();
        }
        return true;
    }

    public void release() {
        released = true;
    }

    public void updateSnapshot(JSONObject snap, boolean deafened) {
        if (released || snap == null) return;
        String code = snap.optString("code", "");
        titleView.setText("● SALA " + code);
        JSONArray peers = snap.optJSONArray("peers");
        int count = peers != null ? peers.length() : 1;
        countView.setText(count + (count == 1 ? " persona en sala" : " personas en sala"));

        boolean micEnabled = snap.optBoolean("micEnabled", false);
        micBtn.setText(micEnabled ? "En vivo" : "Hablar");
        micBtn.setTextColor(micEnabled ? 0xFF042218 : Color.WHITE);
        micBtn.setBackground(focusBackground(micEnabled ? LIVE_GREEN : 0x22FFFFFF));

        deafBtn.setText(deafened ? "Silenc." : "Voces");
        deafBtn.setTextColor(deafened ? 0xFFFDE68A : Color.WHITE);
        deafBtn.setBackground(focusBackground(deafened ? 0x38F59E0B : 0x22FFFFFF));

        // Update peer chips only if changed (preserves layout stability)
        if (peers != null) {
            String myPeerId = snap.optString("peerId", "");
            StringBuilder sig = new StringBuilder();
            for (int i = 0; i < peers.length(); i++) {
                JSONObject p = peers.optJSONObject(i);
                if (p == null) continue;
                sig.append(p.optString("peerId")).append(':')
                        .append(p.optString("name")).append(':')
                        .append(p.optBoolean("speaking")).append(':')
                        .append(p.optBoolean("muted", true)).append('|');
            }
            String newSig = sig.toString();
            if (!newSig.equals(lastPeerSig)) {
                lastPeerSig = newSig;
                peersStrip.removeAllViews();
                for (int i = 0; i < peers.length(); i++) {
                    JSONObject p = peers.optJSONObject(i);
                    if (p == null) continue;
                    boolean speaking = p.optBoolean("speaking");
                    boolean isSelf = myPeerId.equals(p.optString("peerId"));
                    String label = (speaking ? "● " : "○ ") + (isSelf ? "Tú" : p.optString("name", "Invitado"));
                    TextView chip = text(label, 12, speaking ? LIVE_GREEN : MUTED, speaking);
                    chip.setPadding(dp(9), dp(4), dp(9), dp(4));
                    GradientDrawable bg = new GradientDrawable();
                    bg.setColor(speaking ? 0x3310B981 : 0x1AFFFFFF);
                    bg.setCornerRadius(dp(999));
                    bg.setStroke(dp(1), speaking ? LIVE_GREEN : 0x22FFFFFF);
                    chip.setBackground(bg);
                    peersStrip.addView(chip, gapParams(0, 6));
                }
            }
        }

        // Incrementally append new chat messages without touching focus
        JSONArray messages = snap.optJSONArray("messages");
        if (messages == null || messages.length() == 0) return;
        String myPeerId = snap.optString("peerId", "");
        boolean added = false;
        int startIdx = Math.max(0, messages.length() - MAX_RENDERED_MESSAGES);
        for (int i = startIdx; i < messages.length(); i++) {
            JSONObject m = messages.optJSONObject(i);
            if (m == null) continue;
            String id = m.optString("id", "");
            if (id.isEmpty() || renderedMsgIds.contains(id)) continue;
            renderedMsgIds.add(id);
            added = true;

            String body = m.optString("text", "").trim();
            if (body.isEmpty()) continue;

            if (m.optBoolean("system")) {
                TextView sys = text(body, 11, MUTED, false);
                sys.setGravity(Gravity.CENTER);
                sys.setPadding(dp(10), dp(3), dp(10), dp(3));
                GradientDrawable bg = new GradientDrawable();
                bg.setColor(0x14FFFFFF);
                bg.setCornerRadius(dp(999));
                sys.setBackground(bg);
                LayoutParams lp = new LayoutParams(WRAP, WRAP);
                lp.gravity = Gravity.CENTER_HORIZONTAL;
                lp.topMargin = dp(4);
                messageList.addView(sys, lp);
                continue;
            }

            emptyHint.setVisibility(GONE);
            boolean isSelf = !myPeerId.isEmpty() && myPeerId.equals(m.optString("peerId"));
            LinearLayout row = new LinearLayout(activity);
            row.setOrientation(VERTICAL);
            row.setPadding(dp(10), dp(7), dp(10), dp(7));
            GradientDrawable bg = new GradientDrawable();
            bg.setColor(isSelf ? CARD_SELF : CARD_OTHER);
            bg.setCornerRadius(dp(12));
            row.setBackground(bg);

            if (!isSelf) {
                String author = m.optString("name", "Invitado");
                TextView authorView = text(author, 11, ACCENT, true);
                row.addView(authorView);
            }
            TextView msgView = text(body, 13, Color.WHITE, false);
            row.addView(msgView);

            LayoutParams lp = new LayoutParams(WRAP, WRAP);
            lp.gravity = isSelf ? Gravity.END : Gravity.START;
            lp.topMargin = dp(6);
            if (isSelf) lp.leftMargin = dp(28);
            else lp.rightMargin = dp(28);
            messageList.addView(row, lp);
        }

        if (added) {
            scroll.post(() -> scroll.fullScroll(View.FOCUS_DOWN));
        }

        JSONArray typing = snap.optJSONArray("typingPeers");
        if (typing == null || typing.length() == 0) {
            typingView.setVisibility(GONE);
            typingView.setText("");
        } else if (typing.length() == 1) {
            typingView.setText(typing.optString(0, "Alguien") + " está escribiendo…");
            typingView.setVisibility(VISIBLE);
        } else if (typing.length() == 2) {
            typingView.setText(typing.optString(0, "Alguien") + " y " + typing.optString(1, "alguien") + " están escribiendo…");
            typingView.setVisibility(VISIBLE);
        } else {
            typingView.setText(typing.optString(0, "Alguien") + " y " + (typing.length() - 1) + " más están escribiendo…");
            typingView.setVisibility(VISIBLE);
        }
    }

    private TextView pillButton(String label, int bgColor, int fgColor, OnClickListener click) {
        TextView view = text(label, 13, fgColor, true);
        view.setFocusable(true);
        view.setClickable(true);
        view.setPadding(dp(12), dp(8), dp(12), dp(8));
        view.setBackground(focusBackground(bgColor));
        view.setOnClickListener(click);
        return view;
    }

    private StateListDrawable focusBackground(int baseColor) {
        StateListDrawable states = new StateListDrawable();
        GradientDrawable focused = new GradientDrawable();
        focused.setColor(baseColor);
        focused.setCornerRadius(dp(999));
        focused.setStroke(dp(2), ACCENT);
        states.addState(new int[]{android.R.attr.state_focused}, focused);

        GradientDrawable normal = new GradientDrawable();
        normal.setColor(baseColor);
        normal.setCornerRadius(dp(999));
        states.addState(new int[]{}, normal);
        return states;
    }

    private TextView text(String value, int sp, int color, boolean bold) {
        TextView tv = new TextView(activity);
        tv.setText(value);
        tv.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        tv.setTextColor(color);
        if (bold) tv.setTypeface(Typeface.DEFAULT_BOLD);
        return tv;
    }

    private LayoutParams gapParams(int leftDp, int rightDp) {
        LayoutParams lp = new LayoutParams(WRAP, WRAP);
        lp.leftMargin = dp(leftDp);
        lp.rightMargin = dp(rightDp);
        return lp;
    }

    private int dp(int value) {
        return Math.round(getResources().getDisplayMetrics().density * value);
    }
}
