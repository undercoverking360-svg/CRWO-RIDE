package in.crwo.care;

import android.Manifest;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;
import java.util.Locale;

public class MainActivity extends BridgeActivity {
    private TextToSpeech crwoTts;
    private PermissionRequest pendingAudioPermReq = null;
    private static final int REQ_RECORD_AUDIO = 9412;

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
        try {
            crwoTts = new TextToSpeech(getApplicationContext(), st -> {
                if (st == TextToSpeech.SUCCESS) {
                    try {
                        crwoTts.setLanguage(new Locale("en", "IN"));
                        crwoTts.setSpeechRate(0.95f);
                        if (onReady != null) onReady.run();
                    } catch (Throwable ignored) {}
                }
            });
        } catch (Throwable ignored) {}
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

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }
        

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            SharedPreferences prefs = getSharedPreferences("crwo_care_prefs", MODE_PRIVATE);
            if (!prefs.getBoolean("asked_overlay_once", false)) {
                prefs.edit().putBoolean("asked_overlay_once", true).apply();
                try {
                    startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName())));
                } catch (Exception ignored) {}
            }
        }

        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView wv = this.bridge.getWebView();
            wv.addJavascriptInterface(new CrwoUnifiedNative(), "CrwoNative");
            wv.getSettings().setMediaPlaybackRequiresUserGesture(false);
            wv.setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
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
                                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) { needsAudio = true; break; }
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
            wv.setWebViewClient(new BridgeWebViewClient(this.bridge) {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    Uri uri = request.getUrl();
                    String url = uri != null ? uri.toString() : "";
                    String scheme = uri != null && uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
                    if (scheme.equals("tel") || scheme.equals("upi") || scheme.equals("mailto") || scheme.equals("geo") || url.contains("google.com/maps") || url.endsWith(".apk") || url.contains("github.com/")) {
                        try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); return true; } catch (Exception ignored) { return true; }
                    }
                    return super.shouldOverrideUrlLoading(view, request);
                }
            });
        }
    }

    @Override
    public void onDestroy() {
        if (crwoTts != null) { try { crwoTts.stop(); crwoTts.shutdown(); } catch (Throwable ignored) {} crwoTts = null; }
        super.onDestroy();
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
}
