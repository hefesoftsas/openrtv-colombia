package co.rtvcplay.core;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.StateListDrawable;
import android.text.TextUtils;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

final class EpisodeBrowser extends FrameLayout {
    interface ArtworkLoader {
        void load(String url, ImageView target, boolean large);
    }

    interface EpisodeSelection {
        void play(int index);
    }

    private static final int SURFACE = Color.rgb(12, 15, 21);
    private static final int CARD = Color.rgb(26, 32, 42);
    private static final int BORDER = Color.rgb(54, 64, 79);
    private static final int ACCENT = Color.rgb(77, 211, 255);
    private static final int SECONDARY = Color.rgb(191, 201, 215);

    private static final class Season {
        final String title;
        final List<Integer> episodes = new ArrayList<>();
        int focusedEpisode;

        Season(String title) {
            this.title = title;
        }
    }

    private final List<PlayerActivity.PlaylistEntry> playlist;
    private final List<Season> seasons = new ArrayList<>();
    private final String synopsis;
    private final ArtworkLoader artworkLoader;
    private final EpisodeSelection onSelection;
    private final Runnable onClose;
    private final int inset;
    private final int cardWidth;
    private final int cardHeight;
    private final ImageView backdrop;
    private final TextView episodeMeta;
    private final TextView episodeName;
    private final TextView episodeSummary;
    private final TextView episodeCount;
    private final TextView close;
    private final HorizontalScrollView episodeScroll;
    private final LinearLayout seasonStrip;
    private final LinearLayout episodeStrip;
    private final List<FrameLayout> cards = new ArrayList<>();
    private final List<ImageView> thumbnails = new ArrayList<>();

    private int currentIndex;
    private int seasonIndex;
    private int previewIndex = -1;
    private float currentProgress;

    EpisodeBrowser(Context context, String seriesTitle, String synopsis,
                   List<PlayerActivity.PlaylistEntry> playlist, ArtworkLoader artworkLoader,
                   EpisodeSelection onSelection, Runnable onClose) {
        super(context);
        this.playlist = playlist;
        this.synopsis = synopsis;
        this.artworkLoader = artworkLoader;
        this.onSelection = onSelection;
        this.onClose = onClose;

        Map<String, Season> grouped = new LinkedHashMap<>();
        for (int index = 0; index < playlist.size(); index++) {
            PlayerActivity.PlaylistEntry item = playlist.get(index);
            String key = item.seasonId.isEmpty() ? item.seasonTitle : item.seasonId;
            grouped.computeIfAbsent(key, ignored -> new Season(item.seasonTitle)).episodes.add(index);
        }
        seasons.addAll(grouped.values());

        DisplayMetrics metrics = getResources().getDisplayMetrics();
        float screenWidth = metrics.widthPixels / metrics.density;
        float screenHeight = metrics.heightPixels / metrics.density;
        boolean compact = screenHeight < 450 || screenWidth < 600;
        inset = dp(compact ? 18 : 42);
        float divisor = screenWidth < 600 ? 2.15f : (screenWidth < 900 ? 3.2f : 4.3f);
        cardWidth = dp(Math.min(compact ? 156 : 214, Math.max(132, (screenWidth - (compact ? 40 : 80)) / divisor)));
        cardHeight = cardWidth * 9 / 16;
        setBackgroundColor(SURFACE);
        setVisibility(GONE);
        setClipChildren(false);
        setClickable(true);

        LinearLayout columns = new LinearLayout(context);
        columns.setOrientation(LinearLayout.VERTICAL);
        addView(columns, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));

        FrameLayout hero = new FrameLayout(context);
        columns.addView(hero, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0, 1f));

        backdrop = new ImageView(context);
        backdrop.setScaleType(ImageView.ScaleType.CENTER_CROP);
        backdrop.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        hero.addView(backdrop, new LayoutParams((int) (metrics.widthPixels * .72f),
                LayoutParams.MATCH_PARENT, Gravity.END));

        View sideFade = new View(context);
        sideFade.setBackground(new GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT,
                new int[]{SURFACE, SURFACE, 0x790C0F15, 0x080C0F15}));
        hero.addView(sideFade, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));

        View bottomFade = new View(context);
        bottomFade.setBackground(new GradientDrawable(GradientDrawable.Orientation.BOTTOM_TOP,
                new int[]{SURFACE, 0x420C0F15, Color.TRANSPARENT}));
        hero.addView(bottomFade, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));

        LinearLayout details = new LinearLayout(context);
        details.setOrientation(LinearLayout.VERTICAL);
        details.setGravity(Gravity.TOP);
        int top = dp(compact ? 19 : Math.max(26, Math.min(78, (screenHeight - 420) * .56f)));
        details.setPadding(inset, top, 0, dp(compact ? 10 : 20));
        hero.addView(details, new LayoutParams((int) (metrics.widthPixels * .64f),
                LayoutParams.MATCH_PARENT, Gravity.START));

        TextView seriesName = text(seriesTitle, compact ? 16 : 20, Color.WHITE, true, 1);
        details.addView(seriesName);
        episodeMeta = text("", compact ? 11 : 13, ACCENT, true, 1);
        addText(details, episodeMeta, compact ? 6 : 13);
        episodeName = text("", compact ? 24 : 38, Color.WHITE, true, compact ? 1 : 2);
        episodeName.setLetterSpacing(-.025f);
        addText(details, episodeName, 3);
        episodeSummary = text("", compact ? 12 : 15, SECONDARY, false, compact ? 2 : 3);
        episodeSummary.setLineSpacing(dp(2), 1f);
        addText(details, episodeSummary, 7);

        close = text("Volver", 14, Color.WHITE, true, 1);
        styleButton(close, false);
        LayoutParams closeParams = new LayoutParams(LayoutParams.WRAP_CONTENT, dp(40), Gravity.TOP | Gravity.END);
        closeParams.topMargin = dp(compact ? 12 : 20);
        closeParams.rightMargin = inset;
        hero.addView(close, closeParams);
        close.setOnClickListener(view -> onClose.run());

        LinearLayout section = new LinearLayout(context);
        section.setGravity(Gravity.CENTER_VERTICAL);
        section.setPadding(inset, 0, inset, dp(2));
        columns.addView(section, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, dp(compact ? 23 : 28)));

        TextView heading = text("Capítulos", 18, Color.WHITE, true, 1);
        section.addView(heading, new LinearLayout.LayoutParams(0, LayoutParams.WRAP_CONTENT, 1f));
        episodeCount = text("", 13, SECONDARY, false, 1);
        section.addView(episodeCount);

        HorizontalScrollView seasonScroll = strip();
        seasonStrip = stripContent(seasonScroll, dp(4));
        if (seasons.size() > 1) columns.addView(seasonScroll);

        episodeScroll = strip();
        episodeStrip = stripContent(episodeScroll, dp(compact ? 12 : 18));
        columns.addView(episodeScroll);
        episodeScroll.setOnScrollChangeListener((view, x, y, previousX, previousY) -> loadVisibleThumbnails());
        createSeasonButtons();
    }

    void open(int index, float progress) {
        currentIndex = index;
        currentProgress = progress;
        for (int season = 0; season < seasons.size(); season++) {
            int episode = seasons.get(season).episodes.indexOf(index);
            if (episode >= 0) {
                seasonIndex = season;
                seasons.get(season).focusedEpisode = episode;
                break;
            }
        }
        previewIndex = -1;
        setVisibility(VISIBLE);
        renderEpisodes();
        cards.get(seasons.get(seasonIndex).focusedEpisode).requestFocus();
        setAlpha(0f);
        animate().alpha(1f).setDuration(160).start();
    }

    void close() {
        animate().cancel();
        setVisibility(GONE);
    }

    boolean handleKey(KeyEvent event) {
        int key = event.getKeyCode();
        if (key == KeyEvent.KEYCODE_BACK) {
            if (event.getAction() == KeyEvent.ACTION_UP) onClose.run();
            return true;
        }
        boolean arrow = key == KeyEvent.KEYCODE_DPAD_LEFT || key == KeyEvent.KEYCODE_DPAD_RIGHT
                || key == KeyEvent.KEYCODE_DPAD_UP || key == KeyEvent.KEYCODE_DPAD_DOWN;
        if (!arrow) return false;
        if (event.getAction() != KeyEvent.ACTION_DOWN) return true;

        View focused = findFocus();
        if (focused == close) {
            if (key == KeyEvent.KEYCODE_DPAD_DOWN) focusSeasonOrEpisode();
            return true;
        }
        int season = seasonStrip.indexOfChild(focused);
        int episode = episodeStrip.indexOfChild(focused);
        if (key == KeyEvent.KEYCODE_DPAD_UP) {
            if (episode >= 0 && seasons.size() > 1) seasonStrip.getChildAt(seasonIndex).requestFocus();
            else close.requestFocus();
        } else if (key == KeyEvent.KEYCODE_DPAD_DOWN) {
            if (season >= 0) cards.get(seasons.get(seasonIndex).focusedEpisode).requestFocus();
        } else {
            int step = key == KeyEvent.KEYCODE_DPAD_RIGHT ? 1 : -1;
            if (season >= 0) focusChild(seasonStrip, season + step);
            else if (episode >= 0) focusChild(episodeStrip, episode + step);
        }
        return true;
    }

    private void focusSeasonOrEpisode() {
        if (seasons.size() > 1) seasonStrip.getChildAt(seasonIndex).requestFocus();
        else cards.get(seasons.get(seasonIndex).focusedEpisode).requestFocus();
    }

    private void focusChild(LinearLayout strip, int index) {
        View child = strip.getChildAt(index);
        if (child != null) child.requestFocus();
    }

    private void createSeasonButtons() {
        if (seasons.size() <= 1) return;
        for (int index = 0; index < seasons.size(); index++) {
            final int season = index;
            TextView button = text(seasons.get(index).title, 14, Color.WHITE, true, 1);
            styleButton(button, index == seasonIndex);
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(LayoutParams.WRAP_CONTENT, dp(37));
            params.rightMargin = dp(9);
            seasonStrip.addView(button, params);
            button.setOnFocusChangeListener((view, focused) -> {
                if (focused && seasonIndex != season) {
                    seasonIndex = season;
                    renderEpisodes();
                }
            });
            button.setOnClickListener(view -> {
                if (seasonIndex != season) {
                    seasonIndex = season;
                    renderEpisodes();
                }
                cards.get(seasons.get(season).focusedEpisode).requestFocus();
            });
        }
    }

    private void renderEpisodes() {
        Season season = seasons.get(seasonIndex);
        for (int i = 0; i < seasonStrip.getChildCount(); i++) {
            TextView tab = (TextView) seasonStrip.getChildAt(i);
            styleButton(tab, i == seasonIndex);
            tab.setSelected(i == seasonIndex);
        }
        episodeCount.setText(season.episodes.size() == 1 ? "1 capítulo" : season.episodes.size() + " capítulos");
        cards.clear();
        thumbnails.clear();
        episodeStrip.removeAllViews();
        episodeScroll.scrollTo(0, 0);
        for (int offset = 0; offset < season.episodes.size(); offset++) {
            addCard(season, offset);
        }
        previewEpisode(season.episodes.get(season.focusedEpisode));
        episodeScroll.post(() -> {
            if (!isShown() || seasons.get(seasonIndex) != season) return;
            episodeScroll.scrollTo(Math.max(0, cards.get(season.focusedEpisode).getLeft() - inset), 0);
            loadVisibleThumbnails();
        });
    }

    private void addCard(Season season, int offset) {
        int index = season.episodes.get(offset);
        PlayerActivity.PlaylistEntry item = playlist.get(index);
        boolean current = index == currentIndex;

        FrameLayout tile = new FrameLayout(getContext());
        tile.setFocusable(true);
        tile.setClickable(true);
        tile.setBackground(rounded(CARD, 0, 8));
        tile.setClipToOutline(true);
        LinearLayout cardBody = new LinearLayout(getContext());
        cardBody.setOrientation(LinearLayout.VERTICAL);
        tile.addView(cardBody, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));

        FrameLayout frame = new FrameLayout(getContext());
        frame.setBackgroundColor(BORDER);
        cardBody.addView(frame, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, cardHeight));
        ImageView image = new ImageView(getContext());
        image.setScaleType(ImageView.ScaleType.CENTER_CROP);
        image.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        frame.addView(image, new LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT));

        if (current) {
            TextView playing = text("En curso", 11, Color.WHITE, true, 1);
            playing.setGravity(Gravity.CENTER);
            playing.setPadding(dp(8), 0, dp(8), 0);
            playing.setBackground(rounded(0xEC0C0F15, 0, 4));
            LayoutParams label = new LayoutParams(LayoutParams.WRAP_CONTENT, dp(22), Gravity.BOTTOM | Gravity.START);
            label.leftMargin = dp(7);
            label.bottomMargin = dp(8);
            frame.addView(playing, label);
            if (currentProgress > 0f) {
                View progress = new View(getContext());
                progress.setBackgroundColor(ACCENT);
                frame.addView(progress, new LayoutParams(Math.max(dp(3), (int) (cardWidth * currentProgress)),
                        dp(3), Gravity.BOTTOM | Gravity.START));
            }
        }

        ImageView play = new ImageView(getContext());
        play.setImageResource(R.drawable.ic_player_play);
        play.setColorFilter(Color.WHITE);
        play.setBackground(rounded(0xDA0C0F15, 0, 24));
        play.setPadding(dp(12), dp(12), dp(12), dp(12));
        play.setVisibility(INVISIBLE);
        play.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
        frame.addView(play, new LayoutParams(dp(44), dp(44), Gravity.CENTER));

        TextView name = text(numberedName(item), 15, Color.WHITE, true, 1);
        name.setGravity(Gravity.CENTER_VERTICAL);
        name.setPadding(dp(10), 0, dp(10), 0);
        cardBody.addView(name, new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, dp(37)));
        tile.setContentDescription(numberedName(item) + (current ? ", en curso" : ""));

        StateListDrawable outline = new StateListDrawable();
        outline.addState(new int[]{android.R.attr.state_focused}, rounded(Color.TRANSPARENT, ACCENT, 8));
        outline.addState(new int[]{}, rounded(Color.TRANSPARENT, current ? BORDER : 0, 8));
        tile.setForeground(outline);
        tile.setOnFocusChangeListener((view, focused) -> {
            play.setVisibility(focused ? VISIBLE : INVISIBLE);
            if (focused) {
                season.focusedEpisode = offset;
                previewEpisode(index);
                tile.post(() -> revealFocusedCard(tile));
            }
        });
        tile.setOnClickListener(view -> onSelection.play(index));

        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(cardWidth, cardHeight + dp(37));
        params.rightMargin = dp(14);
        episodeStrip.addView(tile, params);
        cards.add(tile);
        thumbnails.add(image);
    }

    private void revealFocusedCard(View card) {
        if (!isShown() || !card.hasFocus()) return;
        int scrollLeft = episodeScroll.getScrollX();
        int left = card.getLeft() - inset;
        int right = card.getRight() + inset - episodeScroll.getWidth();
        if (left < scrollLeft) episodeScroll.smoothScrollTo(left, 0);
        else if (right > scrollLeft) episodeScroll.smoothScrollTo(right, 0);
    }

    private void loadVisibleThumbnails() {
        if (!isShown()) return;
        int left = episodeScroll.getScrollX() - cardWidth / 2;
        int right = episodeScroll.getScrollX() + episodeScroll.getWidth() + cardWidth / 2;
        List<Integer> episodes = seasons.get(seasonIndex).episodes;
        for (int i = 0; i < cards.size(); i++) {
            View card = cards.get(i);
            ImageView cover = thumbnails.get(i);
            if (cover.getTag() == null && card.getRight() >= left && card.getLeft() <= right) {
                artworkLoader.load(playlist.get(episodes.get(i)).artworkUrl, cover, false);
            }
        }
    }

    private void previewEpisode(int index) {
        if (index == previewIndex) return;
        previewIndex = index;
        PlayerActivity.PlaylistEntry item = playlist.get(index);
        episodeName.setText(episodeName(item));
        List<String> meta = new ArrayList<>();
        if (!item.seasonTitle.isEmpty()) meta.add(item.seasonTitle);
        if (!item.episodeNumber.isEmpty()) meta.add("Capítulo " + item.episodeNumber);
        if (!item.durationLabel.isEmpty()) meta.add(item.durationLabel.replaceAll("(\\d)\\s*m\\b", "$1 min"));
        if (index == currentIndex) meta.add("En curso");
        episodeMeta.setText(TextUtils.join("  ·  ", meta));
        episodeMeta.setVisibility(meta.isEmpty() ? GONE : VISIBLE);
        String summary = item.episodeSynopsis.isEmpty() && index == currentIndex ? synopsis : item.episodeSynopsis;
        episodeSummary.setText(summary);
        episodeSummary.setVisibility(summary.isEmpty() ? GONE : VISIBLE);
        artworkLoader.load(item.artworkUrl, backdrop, true);
    }

    private String episodeName(PlayerActivity.PlaylistEntry item) {
        if (!item.episodeTitle.isEmpty()) return item.episodeTitle;
        return item.subtitle.isEmpty() ? item.title : item.subtitle;
    }

    private String numberedName(PlayerActivity.PlaylistEntry item) {
        return item.episodeNumber.isEmpty() ? episodeName(item) : item.episodeNumber + ". " + episodeName(item);
    }

    private HorizontalScrollView strip() {
        HorizontalScrollView scroll = new HorizontalScrollView(getContext());
        scroll.setLayoutParams(new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT));
        scroll.setHorizontalScrollBarEnabled(false);
        scroll.setClipToPadding(false);
        scroll.setFocusable(false);
        scroll.setOverScrollMode(OVER_SCROLL_NEVER);
        return scroll;
    }

    private LinearLayout stripContent(HorizontalScrollView scroll, int bottom) {
        LinearLayout row = new LinearLayout(getContext());
        row.setOrientation(LinearLayout.HORIZONTAL);
        row.setPadding(inset, dp(6), inset, bottom);
        scroll.addView(row, new HorizontalScrollView.LayoutParams(LayoutParams.WRAP_CONTENT, LayoutParams.WRAP_CONTENT));
        return row;
    }

    private void styleButton(TextView button, boolean active) {
        button.setFocusable(true);
        button.setClickable(true);
        button.setGravity(Gravity.CENTER);
        button.setPadding(dp(14), 0, dp(14), 0);
        StateListDrawable background = new StateListDrawable();
        background.addState(new int[]{android.R.attr.state_focused}, rounded(Color.WHITE, 0, 7));
        background.addState(new int[]{}, rounded(active ? 0xFF193945 : CARD, active ? ACCENT : BORDER, 7));
        button.setBackground(background);
        button.setTextColor(new ColorStateList(
                new int[][]{new int[]{android.R.attr.state_focused}, new int[]{}},
                new int[]{SURFACE, active ? ACCENT : Color.WHITE}
        ));
    }

    private TextView text(String value, int size, int color, boolean bold, int lines) {
        TextView text = new TextView(getContext());
        text.setIncludeFontPadding(false);
        text.setText(value);
        text.setTextSize(size);
        text.setTextColor(color);
        text.setTypeface(Typeface.create("sans-serif", bold ? Typeface.BOLD : Typeface.NORMAL));
        text.setMaxLines(lines);
        text.setEllipsize(TextUtils.TruncateAt.END);
        return text;
    }

    private void addText(LinearLayout parent, TextView child, int top) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.WRAP_CONTENT);
        params.topMargin = dp(top);
        parent.addView(child, params);
    }

    private GradientDrawable rounded(int color, int border, int radius) {
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(color);
        shape.setCornerRadius(dp(radius));
        if (border != 0) shape.setStroke(dp(2), border);
        return shape;
    }

    private int dp(float value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
