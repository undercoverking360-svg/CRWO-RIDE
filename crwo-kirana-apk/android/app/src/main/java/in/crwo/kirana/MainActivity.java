package in.crwo.kirana;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import java.util.Locale;
import android.speech.tts.TextToSpeech;
import android.os.PowerManager;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.Settings;
import android.Manifest;
import android.content.pm.PackageManager;
import android.webkit.PermissionRequest;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.core.app.NotificationCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;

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
    private static final String CHANNEL_ID = "crwo_kirana_silent_v1";
    private WebView activePrintWebView = null;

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

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                setShowWhenLocked(true);
                setTurnScreenOn(true);
            }
        } catch (Throwable ignored) {
        }

        try {
            ensureOrderChannel();
        } catch (Throwable ignored) {
        }

        // Prompt once for "Display over other apps" (Overlay) so new orders auto-open on screen
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
                SharedPreferences prefs = getSharedPreferences("crwo_kirana_prefs", MODE_PRIVATE);
                if (!prefs.getBoolean("asked_overlay_once", false)) {
                    prefs.edit().putBoolean("asked_overlay_once", true).apply();
                    openOverlaySettings();
                }
            }
        } catch (Throwable ignored) {
        }

        if (this.bridge != null && this.bridge.getWebView() != null) {
            WebView wv = this.bridge.getWebView();
            wv.addJavascriptInterface(new FoodNativeBridge(), "CrwoFoodNative");
            wv.getSettings().setMediaPlaybackRequiresUserGesture(false);
            wv.addJavascriptInterface(new CrwoUnifiedNative(), "CrwoNative");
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
            wv.setWebViewClient(new BridgeWebViewClient(this.bridge) {
                @Override
                public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    Uri uri = request.getUrl();
                    String url = uri != null ? uri.toString() : "";
                    String scheme = uri != null && uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
                    if (scheme.equals("tel") || scheme.equals("upi") || scheme.equals("mailto") || scheme.equals("geo") || url.contains("google.com/maps") || url.endsWith(".apk") || url.contains("github.com/") || url.contains("rzp.io") || url.contains("razorpay.com")) {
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

    // Delete legacy noisy channels & keep a strictly silent IMPORTANCE_HIGH channel so full-screen wake works!
    private void ensureOrderChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        try { nm.deleteNotificationChannel("crwo_kirana_siren"); } catch (Throwable ignored) {}
        try { nm.deleteNotificationChannel("crwo_kirana_order_popup_v2"); } catch (Throwable ignored) {}
        try { nm.deleteNotificationChannel("crwo_kirana_silent_v3"); } catch (Throwable ignored) {}
        NotificationChannel ch = new NotificationChannel(
            CHANNEL_ID,
            "CRWO Kirana Incoming Orders (Auto-Open)",
            NotificationManager.IMPORTANCE_HIGH
        );
        ch.setDescription("Silent auto-open popup alerts — custom siren plays inside app");
        ch.enableVibration(false);
        ch.setSound(null, null);
        ch.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ch);
    }

    private void openOverlaySettings() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
        try {
            Intent overlayIntent = new Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getPackageName())
            );
            startActivity(overlayIntent);
        } catch (Exception ignored) {
        }
    }

    public class FoodNativeBridge {
        @JavascriptInterface
        public boolean hasOverlayPermission() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                return Settings.canDrawOverlays(MainActivity.this);
            }
            return true;
        }

        @JavascriptInterface
        public void requestOverlayPermission() {
            runOnUiThread(() -> openOverlaySettings());
        }

        @JavascriptInterface
        public void stopSiren() {
            // Custom Kirana store siren runs cleanly inside WebAudio only — no native Android alarm tone
        }

        @JavascriptInterface
        public void printHtml(String html, String jobName) {
            runOnUiThread(() -> {
                try {
                    WebView printWv = new WebView(MainActivity.this);
                    activePrintWebView = printWv;
                    printWv.getSettings().setJavaScriptEnabled(false);
                    printWv.setWebViewClient(new WebViewClient() {
                        @Override
                        public void onPageFinished(WebView view, String url) {
                            try {
                                PrintManager pm = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                                if (pm != null) {
                                    String safeName = (jobName != null && !jobName.trim().isEmpty())
                                        ? jobName.trim()
                                        : "CRWO-Kirana-Bill";
                                    PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(safeName);
                                    PrintAttributes attrs = new PrintAttributes.Builder()
                                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                                        .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                                        .build();
                                    pm.print(safeName, adapter, attrs);
                                }
                            } catch (Throwable ignored) {
                            }
                        }
                    });
                    printWv.loadDataWithBaseURL(null, html != null ? html : "", "text/html", "UTF-8", null);
                } catch (Throwable ignored) {
                }
            });
        }

        @JavascriptInterface
        public void alertNewOrder(String title, String body, String orderId) {
            runOnUiThread(() -> {
                try {
                    PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                    if (pm != null) {
                        PowerManager.WakeLock wl = pm.newWakeLock(
                            PowerManager.PARTIAL_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP,
                            "crwo_kirana:new_order_wakelock"
                        );
                        wl.acquire(15_000L);
                    }
                } catch (Throwable ignored) {
                }

                Intent launchIntent = new Intent(MainActivity.this, MainActivity.class);
                launchIntent.addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK |
                    Intent.FLAG_ACTIVITY_SINGLE_TOP |
                    Intent.FLAG_ACTIVITY_REORDER_TO_FRONT |
                    Intent.FLAG_ACTIVITY_CLEAR_TOP
                );
                if (orderId != null) launchIntent.putExtra("order_id", orderId);

                int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
                }
                PendingIntent fullScreenPI = PendingIntent.getActivity(
                    MainActivity.this,
                    orderId != null ? orderId.hashCode() : 7001,
                    launchIntent,
                    pendingFlags
                );

                // Auto-open app directly on top of screen when overlay permission is granted
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(MainActivity.this)) {
                    try {
                        startActivity(launchIntent);
                    } catch (Throwable ignored) {
                    }
                }

                // Full-screen intent notification with NO system ringtone and NO vibration
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    ensureOrderChannel();
                    NotificationCompat.Builder builder = new NotificationCompat.Builder(MainActivity.this, CHANNEL_ID)
                        .setSmallIcon(getApplicationInfo().icon)
                        .setContentTitle(title != null && !title.isEmpty() ? title : "NEW CRWO KIRANA ORDER!")
                        .setContentText(body != null && !body.isEmpty() ? body : "Tap to accept and start preparing")
                        .setPriority(NotificationCompat.PRIORITY_MAX)
                        .setCategory(NotificationCompat.CATEGORY_CALL)
                        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                        .setSound(null)
                        .setVibrate(null)
                        .setAutoCancel(true)
                        .setContentIntent(fullScreenPI)
                        .setFullScreenIntent(fullScreenPI, true);
                    nm.notify(orderId != null ? orderId.hashCode() : 7001, builder.build());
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
