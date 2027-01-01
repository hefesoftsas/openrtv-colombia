package co.rtvcplay.core;

import android.content.Context;
import android.content.SharedPreferences;
import android.text.TextUtils;

import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Persistent user-configured media provider store for Open RTV Colombia.
 * No third-party catalog URLs are hardcoded anywhere in the app.
 */
public final class ProviderStore {

    private static final String PREFS_NAME = "openrtv_providers_v1";
    private static final String KEY_TERMS_ACCEPTED = "terms_accepted";
    private static final String KEY_PROVIDERS_JSON = "providers_json";
    private static final String KEY_ACTIVE_ID = "active_provider_id";

    private ProviderStore() {}

    public static boolean isTermsAccepted(Context ctx) {
        if (ctx == null) return false;
        return prefs(ctx).getBoolean(KEY_TERMS_ACCEPTED, false);
    }

    public static void setTermsAccepted(Context ctx, boolean accepted) {
        if (ctx == null) return;
        prefs(ctx).edit().putBoolean(KEY_TERMS_ACCEPTED, accepted).apply();
    }

    public static String getStateJson(Context ctx) {
        if (ctx == null) return "{\"termsAccepted\":false,\"activeProviderId\":\"\",\"providers\":[]}";
        SharedPreferences p = prefs(ctx);
        boolean terms = p.getBoolean(KEY_TERMS_ACCEPTED, false);
        String activeId = p.getString(KEY_ACTIVE_ID, "");
        String rawArr = p.getString(KEY_PROVIDERS_JSON, "[]");
        try {
            JSONArray providers = new JSONArray(TextUtils.isEmpty(rawArr) ? "[]" : rawArr);
            return new JSONObject()
                    .put("termsAccepted", terms)
                    .put("activeProviderId", activeId == null ? "" : activeId)
                    .put("providers", providers)
                    .toString();
        } catch (Exception e) {
            return "{\"termsAccepted\":" + terms + ",\"activeProviderId\":\"\",\"providers\":[]}";
        }
    }

    public static void saveStateJson(Context ctx, String json) {
        if (ctx == null || TextUtils.isEmpty(json)) return;
        try {
            JSONObject obj = new JSONObject(json);
            boolean terms = obj.optBoolean("termsAccepted", false);
            String activeId = obj.optString("activeProviderId", "");
            JSONArray providers = obj.optJSONArray("providers");
            if (providers == null) providers = new JSONArray();
            prefs(ctx).edit()
                    .putBoolean(KEY_TERMS_ACCEPTED, terms)
                    .putString(KEY_ACTIVE_ID, activeId)
                    .putString(KEY_PROVIDERS_JSON, providers.toString())
                    .apply();
        } catch (Exception ignored) {}
    }

    public static JSONObject getActiveProvider(Context ctx) {
        if (ctx == null) return null;
        SharedPreferences p = prefs(ctx);
        String activeId = p.getString(KEY_ACTIVE_ID, "");
        if (TextUtils.isEmpty(activeId)) return null;
        String rawArr = p.getString(KEY_PROVIDERS_JSON, "[]");
        try {
            JSONArray providers = new JSONArray(TextUtils.isEmpty(rawArr) ? "[]" : rawArr);
            for (int i = 0; i < providers.length(); i++) {
                JSONObject item = providers.optJSONObject(i);
                if (item != null && activeId.equals(item.optString("id", ""))) {
                    return item;
                }
            }
        } catch (Exception ignored) {}
        return null;
    }

    public static String getActiveCmsBaseUrl(Context ctx) {
        JSONObject active = getActiveProvider(ctx);
        if (active == null) return "";
        if (!"drupal_vod".equalsIgnoreCase(active.optString("type", ""))) return "";
        return sanitizeOrigin(active.optString("baseUrl", ""));
    }

    public static String getActiveBaseHls(Context ctx) {
        JSONObject active = getActiveProvider(ctx);
        if (active == null) return "";
        String raw = active.optString("baseUrlHls", "").trim();
        if (!raw.startsWith("https://")) return "";
        return raw.contains("[node:field_asset_id]") ? raw : "";
    }

    public static String sanitizeOrigin(String raw) {
        if (TextUtils.isEmpty(raw)) return "";
        String s = raw.trim();
        if (s.startsWith("http://")) s = "https://" + s.substring(7);
        if (!s.startsWith("https://")) return "";
        while (s.endsWith("/")) s = s.substring(0, s.length() - 1);
        return s;
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }
}
