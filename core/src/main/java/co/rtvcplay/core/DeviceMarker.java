package co.rtvcplay.core;

import android.content.Context;
import android.content.SharedPreferences;
import android.provider.Settings;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.UUID;

public final class DeviceMarker {
    private DeviceMarker() {}

    public static String forScope(Context context, String scope) {
        String seed = Settings.Secure.getString(context.getContentResolver(), Settings.Secure.ANDROID_ID);
        if (seed == null || seed.isEmpty()) seed = installationSeed(context);
        // Keep the raw device identifier local and use a separate marker for every scope.
        // Uses the host application package name so TV keeps "co.rtvcplay.tv:" compatibility.
        String prefix = context.getPackageName();
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest((prefix + ":" + seed + ":" + scope).getBytes(StandardCharsets.UTF_8));
            StringBuilder marker = new StringBuilder(digest.length * 2);
            for (byte value : digest) {
                marker.append(Character.forDigit((value >> 4) & 15, 16));
                marker.append(Character.forDigit(value & 15, 16));
            }
            return marker.toString();
        } catch (NoSuchAlgorithmException error) {
            throw new IllegalStateException(error);
        }
    }

    private static synchronized String installationSeed(Context context) {
        SharedPreferences preferences = context.getSharedPreferences("ranking_local", Context.MODE_PRIVATE);
        String seed = preferences.getString("installation_seed", "");
        if (seed.isEmpty()) {
            seed = UUID.randomUUID().toString();
            preferences.edit().putString("installation_seed", seed).apply();
        }
        return seed;
    }
}
