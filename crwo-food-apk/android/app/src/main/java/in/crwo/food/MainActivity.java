package in.crwo.food;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import androidx.core.app.NotificationCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {
    private static final String CHANNEL_ID = "crwo_food_siren";
    private Ringtone activeSiren = null;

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
            ensureSirenChannel();
        } catch (Throwable ignored) {
        }

        // Prompt once for "Display over other apps" (Overlay) permission for auto-on incoming order popup
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
                SharedPreferences prefs = getSharedPreferences("crwo_food_prefs", MODE_PRIVATE);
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

    private void ensureSirenChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(
            CHANNEL_ID,
            "CRWO Food Order Siren",
            NotificationManager.IMPORTANCE_HIGH
        );
        ch.setDescription("Loud full-screen alerts for new incoming restaurant orders");
        ch.enableVibration(true);
        ch.setVibrationPattern(new long[]{0, 800, 250, 800, 250, 800});
        ch.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
        Uri ringUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
        if (ringUri == null) ringUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        AudioAttributes attrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        ch.setSound(ringUri, attrs);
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

    private void stopNativeRingtone() {
        try {
            if (activeSiren != null && activeSiren.isPlaying()) {
                activeSiren.stop();
            }
            activeSiren = null;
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
            runOnUiThread(() -> stopNativeRingtone());
        }

        @JavascriptInterface
        public void alertNewOrder(String title, String body, String orderId) {
            runOnUiThread(() -> {
                try {
                    PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                    if (pm != null) {
                        PowerManager.WakeLock wl = pm.newWakeLock(
                            PowerManager.PARTIAL_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP,
                            "crwo_food:new_order_wakelock"
                        );
                        wl.acquire(15_000L);
                    }
                } catch (Exception ignored) {
                }

                // Start loud native alarm ringtone immediately
                try {
                    stopNativeRingtone();
                    Uri uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
                    if (uri == null) uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                    if (uri != null) {
                        activeSiren = RingtoneManager.getRingtone(getApplicationContext(), uri);
                        if (activeSiren != null) {
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                                activeSiren.setLooping(true);
                            }
                            activeSiren.play();
                        }
                    }
                } catch (Exception ignored) {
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

                // Bring app directly to front if overlay permission is granted
                if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(MainActivity.this)) {
                    try {
                        startActivity(launchIntent);
                    } catch (Exception ignored) {
                    }
                }

                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    ensureSirenChannel();
                    Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
                    if (soundUri == null) soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                    NotificationCompat.Builder builder = new NotificationCompat.Builder(MainActivity.this, CHANNEL_ID)
                        .setSmallIcon(getApplicationInfo().icon)
                        .setContentTitle(title != null && !title.isEmpty() ? title : "NEW CRWO FOOD ORDER!")
                        .setContentText(body != null && !body.isEmpty() ? body : "Tap to accept and start preparing")
                        .setPriority(NotificationCompat.PRIORITY_MAX)
                        .setCategory(NotificationCompat.CATEGORY_CALL)
                        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                        .setSound(soundUri)
                        .setVibrate(new long[]{0, 800, 250, 800, 250, 800})
                        .setAutoCancel(true)
                        .setContentIntent(fullScreenPI)
                        .setFullScreenIntent(fullScreenPI, true);
                    nm.notify(orderId != null ? orderId.hashCode() : 7001, builder.build());
                }
            });
        }
    }
}
