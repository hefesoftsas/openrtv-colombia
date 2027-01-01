package co.rtvcplay.core;

import android.util.Base64;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/**
 * ALTCHA v1 (SHA-256) Proof-of-Work challenge generator, solver, and verifier.
 * Spec: https://altcha.org/docs/
 * challenge = hex(SHA-256(salt + number))
 * salt = "<random_hex>?expires=<unix_ts>&"
 * signature = hex(HMAC-SHA-256(hmacKey, challenge))
 */
public final class AltchaEngine {

    private static final String ALG_SHA256 = "SHA-256";
    private static final int LOCAL_MIN_NUMBER = 12_000;
    private static final int LOCAL_MAX_NUMBER = 42_000;
    private static final int LOCAL_SEARCH_MAX = 50_000;
    private static final long CHALLENGE_TTL_SEC = 300L;
    private static final Pattern EXPIRES_PATTERN = Pattern.compile("expires=(\\d+)");

    private static final SecureRandom RANDOM = new SecureRandom();
    private static final byte[] LOCAL_HMAC_KEY = createLocalHmacKey();
    private static final Set<String> USED_LOCAL_CHALLENGES = new HashSet<>();
    private static final char[] HEX = "0123456789abcdef".toCharArray();

    private AltchaEngine() {}

    private static byte[] createLocalHmacKey() {
        byte[] key = new byte[32];
        RANDOM.nextBytes(key);
        return key;
    }

    public static final class Challenge {
        public final String algorithm;
        public final String challenge;
        public final String salt;
        public final int maxnumber;
        public final String signature;
        public final boolean isServerBacked;

        Challenge(String algorithm, String challenge, String salt, int maxnumber, String signature, boolean isServerBacked) {
            this.algorithm = algorithm;
            this.challenge = challenge;
            this.salt = salt;
            this.maxnumber = maxnumber;
            this.signature = signature;
            this.isServerBacked = isServerBacked;
        }
    }

    public static final class Solution {
        public final String algorithm;
        public final String challenge;
        public final String salt;
        public final String signature;
        public final int number;
        public final long tookMs;
        public final boolean isServerBacked;

        Solution(String algorithm, String challenge, String salt, String signature, int number, long tookMs, boolean isServerBacked) {
            this.algorithm = algorithm;
            this.challenge = challenge;
            this.salt = salt;
            this.signature = signature;
            this.number = number;
            this.tookMs = tookMs;
            this.isServerBacked = isServerBacked;
        }

        public JSONObject toJson() {
            JSONObject obj = new JSONObject();
            try {
                obj.put("algorithm", algorithm);
                obj.put("challenge", challenge);
                obj.put("salt", salt);
                obj.put("signature", signature);
                obj.put("number", number);
                obj.put("took", tookMs);
            } catch (Exception ignored) {}
            return obj;
        }

        public String toBase64Payload() {
            byte[] bytes = toJson().toString().getBytes(StandardCharsets.UTF_8);
            return Base64.encodeToString(bytes, Base64.NO_WRAP);
        }
    }

    public static Challenge fetchServerChallenge() {
        if (BuildConfig.RANKINGS_URL.isEmpty() || BuildConfig.SUPABASE_PUBLISHABLE_KEY.isEmpty()) {
            return null;
        }
        HttpURLConnection conn = null;
        try {
            URL url = new URL(BuildConfig.RANKINGS_URL + "/rest/v1/rpc/rtvc_altcha_challenge");
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(4_500);
            conn.setReadTimeout(8_000);
            conn.setRequestProperty("apikey", BuildConfig.SUPABASE_PUBLISHABLE_KEY);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setDoOutput(true);
            try (OutputStream out = conn.getOutputStream()) {
                out.write("{}".getBytes(StandardCharsets.UTF_8));
            }
            if (conn.getResponseCode() != 200) return null;
            try (InputStream in = conn.getInputStream(); ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
                byte[] buf = new byte[1024];
                for (int n; (n = in.read(buf)) != -1; ) {
                    baos.write(buf, 0, n);
                }
                JSONObject json = new JSONObject(new String(baos.toByteArray(), StandardCharsets.UTF_8));
                String alg = json.optString("algorithm", "");
                String ch = json.optString("challenge", "").toLowerCase(Locale.ROOT);
                String salt = json.optString("salt", "");
                String sig = json.optString("signature", "").toLowerCase(Locale.ROOT);
                int max = json.optInt("maxnumber", 60_000);
                if (!ALG_SHA256.equals(alg) || ch.length() != 64 || sig.length() != 64 || salt.isEmpty() || max <= 0 || max > 250_000) {
                    return null;
                }
                return new Challenge(alg, ch, salt, max, sig, true);
            }
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    public static Challenge createLocalChallenge() {
        byte[] rand = new byte[12];
        RANDOM.nextBytes(rand);
        long expires = (System.currentTimeMillis() / 1000L) + CHALLENGE_TTL_SEC;
        String salt = toHex(rand) + "?expires=" + expires + "&";
        int secretNumber = LOCAL_MIN_NUMBER + RANDOM.nextInt(LOCAL_MAX_NUMBER - LOCAL_MIN_NUMBER + 1);
        String challenge = sha256Hex(salt + secretNumber);
        String signature = hmacSha256Hex(LOCAL_HMAC_KEY, challenge);
        return new Challenge(ALG_SHA256, challenge, salt, LOCAL_SEARCH_MAX, signature, false);
    }

    public static Solution solve(Challenge c, AtomicBoolean cancelled) {
        if (c == null || !ALG_SHA256.equals(c.algorithm) || c.challenge == null || c.salt == null) {
            return null;
        }
        long startNs = System.nanoTime();
        try {
            MessageDigest md = MessageDigest.getInstance(ALG_SHA256);
            byte[] saltBytes = c.salt.getBytes(StandardCharsets.UTF_8);
            byte[] targetBytes = hexToBytes(c.challenge);
            if (targetBytes == null || targetBytes.length != 32) return null;

            for (int n = 0; n <= c.maxnumber; n++) {
                if ((n & 0xFF) == 0 && cancelled != null && cancelled.get()) {
                    return null;
                }
                md.reset();
                md.update(saltBytes);
                md.update(Integer.toString(n).getBytes(StandardCharsets.US_ASCII));
                byte[] digest = md.digest();
                if (MessageDigest.isEqual(digest, targetBytes)) {
                    long tookMs = Math.max(1L, (System.nanoTime() - startNs) / 1_000_000L);
                    return new Solution(c.algorithm, c.challenge, c.salt, c.signature, n, tookMs, c.isServerBacked);
                }
            }
        } catch (Exception ignored) {}
        return null;
    }

    public static boolean verifyLocalSolution(Solution sol) {
        if (sol == null || !ALG_SHA256.equals(sol.algorithm)) return false;
        if (sol.salt == null || sol.challenge == null || sol.signature == null) return false;
        if (sol.number < 0 || sol.number > 200_000) return false;
        if (isExpired(sol.salt)) return false;

        String expectedSig = hmacSha256Hex(LOCAL_HMAC_KEY, sol.challenge);
        if (!MessageDigest.isEqual(
                expectedSig.getBytes(StandardCharsets.US_ASCII),
                sol.signature.toLowerCase(Locale.ROOT).getBytes(StandardCharsets.US_ASCII))) {
            return false;
        }

        String computed = sha256Hex(sol.salt + sol.number);
        if (!MessageDigest.isEqual(
                computed.getBytes(StandardCharsets.US_ASCII),
                sol.challenge.toLowerCase(Locale.ROOT).getBytes(StandardCharsets.US_ASCII))) {
            return false;
        }

        synchronized (USED_LOCAL_CHALLENGES) {
            if (USED_LOCAL_CHALLENGES.contains(sol.challenge)) {
                return false;
            }
            if (USED_LOCAL_CHALLENGES.size() > 256) {
                USED_LOCAL_CHALLENGES.clear();
            }
            USED_LOCAL_CHALLENGES.add(sol.challenge);
        }
        return true;
    }

    public static boolean isExpired(String salt) {
        if (salt == null) return true;
        Matcher m = EXPIRES_PATTERN.matcher(salt);
        if (!m.find()) return true;
        try {
            long expires = Long.parseLong(m.group(1));
            long nowSec = System.currentTimeMillis() / 1000L;
            return nowSec >= (expires - 5L);
        } catch (Exception e) {
            return true;
        }
    }

    private static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance(ALG_SHA256);
            return toHex(md.digest(input.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            return "";
        }
    }

    private static String hmacSha256Hex(byte[] key, String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return toHex(mac.doFinal(data.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            return "";
        }
    }

    private static String toHex(byte[] bytes) {
        char[] out = new char[bytes.length * 2];
        for (int i = 0; i < bytes.length; i++) {
            int v = bytes[i] & 0xFF;
            out[i * 2] = HEX[v >>> 4];
            out[i * 2 + 1] = HEX[v & 0x0F];
        }
        return new String(out);
    }

    private static byte[] hexToBytes(String hex) {
        if (hex == null || (hex.length() & 1) != 0) return null;
        int len = hex.length();
        byte[] out = new byte[len / 2];
        for (int i = 0; i < len; i += 2) {
            int hi = Character.digit(hex.charAt(i), 16);
            int lo = Character.digit(hex.charAt(i + 1), 16);
            if (hi < 0 || lo < 0) return null;
            out[i / 2] = (byte) ((hi << 4) + lo);
        }
        return out;
    }
}
