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
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.media.ToneGenerator;
import android.os.PowerManager;
import android.os.Vibrator;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.Settings;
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
    private static final String CHANNEL_ID = "crwo_kirana_silent_v1";
    private WebView activePrintWebView = null;
    private Ringtone activeAlarmRingtone = null;
    private ToneGenerator activeToneGen = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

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
            wv.setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
                @Override
                public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                    callback.invoke(origin, true, false);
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
            runOnUiThread(() -> {
                try {
                    if (activeAlarmRingtone != null && activeAlarmRingtone.isPlaying()) {
                        activeAlarmRingtone.stop();
                    }
                    activeAlarmRingtone = null;
                } catch (Throwable ignored) {}
                try {
                    if (activeToneGen != null) {
                        activeToneGen.stopTone();
                        activeToneGen.release();
                        activeToneGen = null;
                    }
                } catch (Throwable ignored) {}
                try {
                    Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                    if (v != null) v.cancel();
                } catch (Throwable ignored) {}
            });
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

                // Play LOUD native Android alarm ringtone + vibration (works even in background / lockscreen!)
                try {
                    if (activeAlarmRingtone != null && activeAlarmRingtone.isPlaying()) {
                        activeAlarmRingtone.stop();
                    }
                    Uri alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
                    if (alarmUri == null) alarmUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                    if (alarmUri != null) {
                        Ringtone r = RingtoneManager.getRingtone(getApplicationContext(), alarmUri);
                        if (r != null) {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                                r.setAudioAttributes(new AudioAttributes.Builder()
                                    .setUsage(AudioAttributes.USAGE_ALARM)
                                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                                    .build());
                            }
                            r.play();
                            activeAlarmRingtone = r;
                        }
                    } else {
                        if (activeToneGen != null) activeToneGen.release();
                        activeToneGen = new ToneGenerator(AudioManager.STREAM_ALARM, 100);
                        activeToneGen.startTone(ToneGenerator.TONE_CDMA_EMERGENCY_RINGBACK, 4000);
                    }
                } catch (Throwable ignored) {}
                try {
                    Vibrator v = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                    if (v != null) {
                        v.vibrate(new long[]{0, 400, 180, 400, 180, 600}, -1);
                    }
                } catch (Throwable ignored) {}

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
}