package in.crwo.customer;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import java.util.Locale;
import android.speech.tts.TextToSpeech;
import android.provider.Settings;
import android.content.SharedPreferences;
import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import android.webkit.PermissionRequest;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLDecoder;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private TextToSpeech crwoTts;

    private static final String CRWO_WAKE_CH = "crwo_wake_fs_v1";
    private static final int CRWO_WAKE_NOTIF_ID = 9944;

    private void ensureCrwoWakeChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            android.app.NotificationManager nm = (android.app.NotificationManager) getSystemService(android.content.Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            android.app.NotificationChannel ch = new android.app.NotificationChannel(
                CRWO_WAKE_CH,
                "CRWO Instant Order & Call Popup",
                android.app.NotificationManager.IMPORTANCE_HIGH
            );
            ch.setDescription("Wakes screen immediately for live CRWO orders and calls");
            ch.enableVibration(false);
            ch.setSound(null, null);
            ch.setLockscreenVisibility(androidx.core.app.NotificationCompat.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(ch);
        } catch (Throwable ignored) {}
    }

    private void wakeAndBringToFront(final String title, final String body) {
        runOnUiThread(() -> {
            // 1. Wake screen immediately (works even when screen is locked!)
            try {
                android.os.PowerManager pm = (android.os.PowerManager) getSystemService(android.content.Context.POWER_SERVICE);
                if (pm != null) {
                    @SuppressWarnings("deprecation")
                    android.os.PowerManager.WakeLock wl = pm.newWakeLock(
                        android.os.PowerManager.SCREEN_BRIGHT_WAKE_LOCK | android.os.PowerManager.ACQUIRE_CAUSES_WAKEUP | android.os.PowerManager.ON_AFTER_RELEASE,
                        "crwo:instant_wake"
                    );
                    wl.acquire(12_000L);
                }
            } catch (Throwable ignored) {
                try {
                    android.os.PowerManager pm = (android.os.PowerManager) getSystemService(android.content.Context.POWER_SERVICE);
                    if (pm != null) {
                        android.os.PowerManager.WakeLock wl = pm.newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "crwo:instant_wake_fb");
                        wl.acquire(12_000L);
                    }
                } catch (Throwable ignored2) {}
            }

            Intent launchIntent = new Intent(MainActivity.this, MainActivity.class);
            launchIntent.addFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK |
                Intent.FLAG_ACTIVITY_SINGLE_TOP |
                Intent.FLAG_ACTIVITY_REORDER_TO_FRONT |
                Intent.FLAG_ACTIVITY_CLEAR_TOP
            );

            // 2. Official Android 10-15 Full-Screen Intent popup (NEVER silently killed by BAL limiter!)
            try {
                ensureCrwoWakeChannel();
                int pFlags = android.app.PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) pFlags |= android.app.PendingIntent.FLAG_IMMUTABLE;
                android.app.PendingIntent fsPi = android.app.PendingIntent.getActivity(MainActivity.this, CRWO_WAKE_NOTIF_ID, launchIntent, pFlags);
                android.app.NotificationManager nm = (android.app.NotificationManager) getSystemService(android.content.Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    String t = (title != null && !title.isEmpty()) ? title : "CRWO Live Alert";
                    String b = (body != null && !body.isEmpty()) ? body : "Tap to open live order or call";
                    androidx.core.app.NotificationCompat.Builder nb = new androidx.core.app.NotificationCompat.Builder(MainActivity.this, CRWO_WAKE_CH)
                        .setSmallIcon(getApplicationInfo().icon)
                        .setContentTitle(t)
                        .setContentText(b)
                        .setPriority(androidx.core.app.NotificationCompat.PRIORITY_MAX)
                        .setCategory(androidx.core.app.NotificationCompat.CATEGORY_CALL)
                        .setVisibility(androidx.core.app.NotificationCompat.VISIBILITY_PUBLIC)
                        .setSound(null)
                        .setVibrate(null)
                        .setAutoCancel(true)
                        .setContentIntent(fsPi)
                        .setFullScreenIntent(fsPi, true);
                    nm.notify(CRWO_WAKE_NOTIF_ID, nb.build());
                }
            } catch (Throwable ignored) {}

            // 3. Direct startActivity when "Display over other apps" permission is granted
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(MainActivity.this)) {
                try {
                    startActivity(launchIntent);
                } catch (Throwable ignored) {}
            }
        });
    }

    private void ensureCrwoTtsReady(final Runnable onReady) {
        if (crwoTts != null) {
            if (onReady != null) onReady.run();
            return;
        }
        
    }

    private class CrwoUnifiedNative {
        @JavascriptInterface
        public boolean canDrawOverlays() {
            return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(MainActivity.this);
        }
        @JavascriptInterface
        public void openOverlaySettings() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                runOnUiThread(() -> {
                    try { startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName()))); } catch (Throwable ignored) {}
                });
            }
        }
        @JavascriptInterface
        public void bringToFront() {
            wakeAndBringToFront("CRWO Live Alert", "Incoming live order or call");
        }
        @JavascriptInterface
        public void bringToFrontWithMeta(final String title, final String body) {
            wakeAndBringToFront(title, body);
        }
        @JavascriptInterface
        public void speakTts(final String text) {
            if (text == null || text.isEmpty()) return;
            runOnUiThread(() -> ensureCrwoTtsReady(() -> {
                try {
                    if (crwoTts != null) crwoTts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "crwo_" + System.currentTimeMillis());
                } catch (Throwable ignored) {}
            }));
        }
        @JavascriptInterface
        public void setBubbleOnline(final boolean online) {
            runOnUiThread(() -> {
                try {
                    getSharedPreferences("crwo_bubble_prefs", MODE_PRIVATE).edit().putBoolean("bubble_online", online).apply();
                    Intent bi = new Intent(MainActivity.this, CrwoBubbleService.class);
                    bi.setAction(online ? CrwoBubbleService.ACTION_START : CrwoBubbleService.ACTION_STOP);
                    if (online) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(bi);
                        else startService(bi);
                    } else {
                        startService(bi);
                    }
                } catch (Throwable ignored) {}
            });
        }
        @JavascriptInterface
        public void alertBubble(final String title, final String body) {
            wakeAndBringToFront(title, body);
            runOnUiThread(() -> {
                try {
                    boolean on = getSharedPreferences("crwo_bubble_prefs", MODE_PRIVATE).getBoolean("bubble_online", false);
                    if (on) {
                        Intent bi = new Intent(MainActivity.this, CrwoBubbleService.class);
                        bi.setAction(CrwoBubbleService.ACTION_ALERT);
                        bi.putExtra("title", title != null ? title : "");
                        bi.putExtra("body", body != null ? body : "");
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(bi);
                        else startService(bi);
                    }
                } catch (Throwable ignored) {}
            });
        }
        @JavascriptInterface
        public void stopTts() {
            runOnUiThread(() -> { try { if (crwoTts != null) crwoTts.stop(); } catch (Throwable ignored) {} });
        }
    }
    private PermissionRequest pendingAudioPermReq = null;
    private static final int REQ_RECORD_AUDIO = 9412;

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_RECORD_AUDIO && pendingAudioPermReq != null) {
            final PermissionRequest req = pendingAudioPermReq;
            pendingAudioPermReq = null;
            boolean ok = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            runOnUiThread(() -> {
                try {
                    if (ok) req.grant(req.getResources());
                    else req.deny();
                } catch (Exception ignored) {}
            });
        }
    }
    private volatile String pendingSharedJson = null;

    private boolean isValidCoord(double lat, double lng) {
        if (Double.isNaN(lat) || Double.isNaN(lng) || Double.isInfinite(lat) || Double.isInfinite(lng)) return false;
        if (lat < -90.0 || lat > 90.0 || lng < -180.0 || lng > 180.0) return false;
        // Reject Null Island (0, 0) e.g. from geo:0,0?q=... placeholder
        return !(Math.abs(lat) < 0.001 && Math.abs(lng) < 0.001);
    }

    private String safeDecode(String s) {
        if (s == null) return "";
        try {
            return URLDecoder.decode(s, "UTF-8");
        } catch (Exception ignored) {
            return s;
        }
    }

    private double[] parseCoordsSingle(String input) {
        if (input == null || input.isEmpty()) return null;
        // Priority order: exact pinned place (!3d/!4d) -> query/ll/destination/center params -> @viewport -> non-zero geo: -> generic pair
        String[] patterns = new String[] {
            "!3d(-?\\d{1,2}\\.\\d{3,})!4d(-?\\d{1,3}\\.\\d{3,})",
            "[?&](?:q|ll|destination|center|query|daddr|saddr)=(?:loc:)?\\s*(-?\\d{1,2}\\.\\d{3,})\\s*,\\s*\\+?(-?\\d{1,3}\\.\\d{3,})",
            "maps/search/(?:[^?/]*/)?(-?\\d{1,2}\\.\\d{3,})\\s*,\\s*\\+?(-?\\d{1,3}\\.\\d{3,})",
            "geo:(-?\\d{1,2}\\.\\d{3,})\\s*,\\s*(-?\\d{1,3}\\.\\d{3,})",
            "@(-?\\d{1,2}\\.\\d{3,})\\s*,\\s*(-?\\d{1,3}\\.\\d{3,})",
            "(-?\\d{1,2}\\.\\d{4,})\\s*,\\s*(-?\\d{1,3}\\.\\d{4,})"
        };
        for (String p : patterns) {
            Matcher m = Pattern.compile(p, Pattern.CASE_INSENSITIVE).matcher(input);
            while (m.find()) {
                try {
                    double lat = Double.parseDouble(m.group(1));
                    double lng = Double.parseDouble(m.group(2));
                    if (isValidCoord(lat, lng)) {
                        return new double[] { lat, lng };
                    }
                } catch (Exception ignored) {}
            }
        }
        return null;
    }

    private double[] parseCoords(String input) {
        if (input == null || input.isEmpty()) return null;
        // Check decoded form first so %2C / + encoded coords in ?q= / ?query= win over geo:0,0
        String decoded = safeDecode(input);
        double[] c = parseCoordsSingle(decoded);
        if (c != null) return c;
        if (!decoded.equals(input)) {
            c = parseCoordsSingle(input);
            if (c != null) return c;
        }
        // Check nested continue=/link=/url= parameters used by Google dynamic links
        Matcher nested = Pattern.compile("[?&](?:continue|link|url)=([^&]+)", Pattern.CASE_INSENSITIVE).matcher(input);
        while (nested.find()) {
            String inner = safeDecode(nested.group(1));
            c = parseCoordsSingle(inner);
            if (c != null) return c;
        }
        return null;
    }

    private String extractQueryLabel(String input) {
        if (input == null || input.isEmpty()) return "";
        String decoded = safeDecode(input);
        Matcher paren = Pattern.compile("\\(([^()]{2,80})\\)").matcher(decoded);
        if (paren.find()) {
            String lbl = paren.group(1).trim();
            if (!lbl.isEmpty()) return lbl;
        }
        Matcher qm = Pattern.compile("[?&](?:q|query)=([^&]+)", Pattern.CASE_INSENSITIVE).matcher(decoded);
        if (qm.find()) {
            String qv = qm.group(1).replace("+", " ").trim();
            // Strip leading "loc:" or bare coordinates if present
            qv = qv.replaceFirst("(?i)^loc:\\s*", "").trim();
            if (!qv.matches("^-?\\d+(\\.\\d+)?\\s*,\\s*-?\\d+(\\.\\d+)?$")) {
                return qv;
            }
        }
        return "";
    }

    private String followRedirectForMapsUrl(String startUrl) {
        String cur = startUrl;
        for (int i = 0; i < 8; i++) {
            HttpURLConnection conn = null;
            try {
                URL curUrl = new URL(cur);
                conn = (HttpURLConnection) curUrl.openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(6500);
                conn.setReadTimeout(6500);
                conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Mobile Safari/537.36");
                int code = conn.getResponseCode();
                if (code >= 300 && code < 400) {
                    String loc = conn.getHeaderField("Location");
                    if (loc == null || loc.isEmpty()) break;
                    cur = new URL(curUrl, loc).toString();
                    if (parseCoords(cur) != null) return cur;
                } else if (code >= 200 && code < 300) {
                    // Fallback: inspect small HTML slice for meta refresh / canonical / !3d...!4d... pin coords
                    InputStream is = conn.getInputStream();
                    if (is != null) {
                        ByteArrayOutputStream baos = new ByteArrayOutputStream();
                        byte[] buf = new byte[4096];
                        int total = 0;
                        int n;
                        while (total < 131072 && (n = is.read(buf)) != -1) {
                            baos.write(buf, 0, n);
                            total += n;
                        }
                        is.close();
                        String html = baos.toString("UTF-8");
                        if (parseCoords(html) != null) return html;
                        Matcher meta = Pattern.compile("url=([^\"'\\s>]+)", Pattern.CASE_INSENSITIVE).matcher(html);
                        if (meta.find()) {
                            String next = safeDecode(meta.group(1)).replace("&amp;", "&");
                            if (!next.equals(cur) && next.startsWith("http")) {
                                cur = next;
                                if (parseCoords(cur) != null) return cur;
                                continue;
                            }
                        }
                    }
                    break;
                } else {
                    break;
                }
            } catch (Exception ignored) {
                break;
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        return cur;
    }

    private void handleIncomingLocationIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        String raw = null;
        if (Intent.ACTION_VIEW.equals(action) && intent.getData() != null) {
            raw = intent.getData().toString();
        } else if (Intent.ACTION_SEND.equals(action)) {
            CharSequence txt = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if (txt != null) raw = txt.toString();
        }
        if (raw == null || raw.trim().isEmpty()) return;

        final String finalRaw = raw.trim();
        new Thread(() -> {
            String source = finalRaw;
            double[] coords = parseCoords(source);
            String label = extractQueryLabel(source);
            if (coords == null) {
                Matcher urlM = Pattern.compile("(https?://[^\\s\"'<>]+)").matcher(source);
                while (urlM.find()) {
                    String expanded = followRedirectForMapsUrl(urlM.group(1));
                    coords = parseCoords(expanded);
                    if (label.isEmpty()) label = extractQueryLabel(expanded);
                    if (coords != null) {
                        source = expanded;
                        break;
                    }
                }
            }
            String json;
            try {
                JSONObject obj = new JSONObject();
                if (coords != null && isValidCoord(coords[0], coords[1])) {
                    obj.put("lat", coords[0]);
                    obj.put("lng", coords[1]);
                } else {
                    obj.put("lat", JSONObject.NULL);
                    obj.put("lng", JSONObject.NULL);
                }
                obj.put("query", label != null ? label : "");
                obj.put("raw", finalRaw.length() > 600 ? finalRaw.substring(0, 600) : finalRaw);
                json = obj.toString();
            } catch (Exception ignored) {
                return;
            }
            pendingSharedJson = json;
            final String dispatchJson = json.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
            runOnUiThread(() -> {
                if (this.bridge != null && this.bridge.getWebView() != null) {
                    this.bridge.getWebView().evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('crwo-shared-location',{detail:" + dispatchJson + "}));",
                        null
                    );
                }
            });
        }).start();
    }

    public class SharedLocationBridge {
        @JavascriptInterface
        public String consume() {
            String out = pendingSharedJson;
            pendingSharedJson = null;
            return out != null ? out : "";
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingLocationIntent(intent);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }
        try {
            crwoTts = new TextToSpeech(this, st -> {
                if (st == TextToSpeech.SUCCESS) {
                    try { crwoTts.setLanguage(new Locale("en", "IN")); crwoTts.setSpeechRate(0.95f); } catch (Exception ignored) {}
                }
            });
        } catch (Exception ignored) {}
        handleIncomingLocationIntent(getIntent());
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().addJavascriptInterface(new SharedLocationBridge(), "CrwoSharedLocation");
            this.bridge.getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
            this.bridge.getWebView().addJavascriptInterface(new CrwoUnifiedNative(), "CrwoNative");
            this.bridge.getWebView().setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
                @Override
                public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                    callback.invoke(origin, true, false);
                }

                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    runOnUiThread(() -> {
                        try {
                            boolean needsAudio = false;
                            for (String res : request.getResources()) {
                                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                                    needsAudio = true;
                                    break;
                                }
                            }
                            if (needsAudio && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                                && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
                                pendingAudioPermReq = request;
                                requestPermissions(new String[]{ Manifest.permission.RECORD_AUDIO }, REQ_RECORD_AUDIO);
                            } else {
                                request.grant(request.getResources());
                            }
                        } catch (Exception ignored) {
                            try { request.grant(request.getResources()); } catch (Exception ignored2) {}
                        }
                    });
                }
            });
            this.bridge.getWebView().setWebViewClient(new BridgeWebViewClient(this.bridge) {
                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    Uri uri = request.getUrl();
                    String url = uri != null ? uri.toString() : "";
                    if (url.contains("api.olamaps.io")) {
                        String method = request.getMethod() != null ? request.getMethod().toUpperCase() : "GET";
                        Map<String, String> corsHeaders = new HashMap<>();
                        corsHeaders.put("Access-Control-Allow-Origin", "*");
                        corsHeaders.put("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
                        corsHeaders.put("Access-Control-Allow-Headers", "*");

                        if ("OPTIONS".equals(method)) {
                            return new WebResourceResponse("text/plain", "utf-8", 200, "OK", corsHeaders, new ByteArrayInputStream(new byte[0]));
                        }

                        if ("GET".equals(method)) {
                            HttpURLConnection conn = null;
                            try {
                                conn = (HttpURLConnection) new URL(url).openConnection();
                                conn.setRequestMethod("GET");
                                conn.setConnectTimeout(10000);
                                conn.setReadTimeout(15000);
                                conn.setRequestProperty("Origin", "https://ride.crwo.in");
                                conn.setRequestProperty("Referer", "https://ride.crwo.in/");
                                conn.setRequestProperty("X-Request-Id", UUID.randomUUID().toString());
                                conn.setRequestProperty("Accept-Encoding", "identity");

                                int status = conn.getResponseCode();
                                String ct = conn.getContentType();
                                String mime = "application/json";
                                String enc = null;
                                if (ct != null && !ct.isEmpty()) {
                                    mime = ct.split(";")[0].trim().toLowerCase();
                                } else if (url.contains(".png")) {
                                    mime = "image/png";
                                } else if (url.contains(".pbf")) {
                                    mime = "application/x-protobuf";
                                }
                                if (mime.startsWith("text/") || mime.contains("json")) {
                                    enc = "utf-8";
                                }

                                InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                                if (is != null) {
                                    byte[] buf = new byte[8192];
                                    int n;
                                    while ((n = is.read(buf)) != -1) {
                                        baos.write(buf, 0, n);
                                    }
                                    is.close();
                                }

                                return new WebResourceResponse(
                                    mime,
                                    enc,
                                    status,
                                    status >= 400 ? "Error" : "OK",
                                    corsHeaders,
                                    new ByteArrayInputStream(baos.toByteArray())
                                );
                            } catch (Exception ignored) {
                            } finally {
                                if (conn != null) conn.disconnect();
                            }
                        }
                    }
                    return super.shouldInterceptRequest(view, request);
                }

                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    Uri uri = request.getUrl();
                    String url = uri != null ? uri.toString() : "";
                    String scheme = uri != null && uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
                    if (scheme.equals("tel") || scheme.equals("upi") || scheme.equals("mailto") || scheme.equals("geo") || url.contains("google.com/maps") || url.endsWith(".apk") || url.contains("github.com/")) {
                        try {
                            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
                            startActivity(intent);
                            return true;
                        } catch (Exception ignored) {
                            return true;
                        }
                    }
                    return super.shouldOverrideUrlLoading(view, request);
                }
            });
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        try {
            android.app.NotificationManager nm = (android.app.NotificationManager) getSystemService(android.content.Context.NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(CRWO_WAKE_NOTIF_ID);
            if (getSharedPreferences("crwo_bubble_prefs", MODE_PRIVATE).getBoolean("bubble_online", false)) {
                Intent ci = new Intent(MainActivity.this, CrwoBubbleService.class);
                ci.setAction(CrwoBubbleService.ACTION_CLEAR_ALERT);
                startService(ci);
            }
        } catch (Throwable ignored) {}
    }

    @Override
    public void onDestroy() {
        if (crwoTts != null) {
            try { crwoTts.stop(); crwoTts.shutdown(); } catch (Throwable ignored) {}
            crwoTts = null;
        }
        super.onDestroy();
    }
}
