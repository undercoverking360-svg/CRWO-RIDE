package in.crwo.food;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public class CrwoFoodMessagingService extends MessagingService {
    private static final String CHANNEL_ID = "crwo_food_silent_v4";

    @Override
    public void onMessageReceived(RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);

        Map<String, String> data = remoteMessage.getData();
        String _mt = data != null ? data.get("type") : null; if (data == null || (!"incoming_food_order".equals(_mt) && !"incoming_call".equals(_mt) && !"incoming_grocery".equals(_mt))) {
            return;
        }

        String title = data.get("title");
        if (title == null || title.isEmpty()) title = "NEW CRWO FOOD ORDER!";
        String body = data.get("body");
        if (body == null || body.isEmpty()) body = "Open to accept and start preparing";
        String orderId = data.get("order_id");

        // Wake screen immediately
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                PowerManager.WakeLock wl = pm.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP,
                    "crwo_food:fcm_wakelock"
                );
                wl.acquire(15_000L);
            }
        } catch (Throwable ignored) {
        }

        Intent launchIntent = new Intent(this, MainActivity.class);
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
            this,
            orderId != null ? orderId.hashCode() : 8001,
            launchIntent,
            pendingFlags
        );

        // Bring CRWO Food straight to front on screen when overlay permission is granted
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this)) {
            try {
                startActivity(launchIntent);
            } catch (Throwable ignored) {
            }
        }

        // Silent IMPORTANCE_HIGH channel so full-screen wake works with NO system ringtone & NO vibration
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                try { nm.deleteNotificationChannel("crwo_food_siren"); } catch (Throwable ignored) {}
                try { nm.deleteNotificationChannel("crwo_food_order_popup_v2"); } catch (Throwable ignored) {}
                try { nm.deleteNotificationChannel("crwo_food_silent_v3"); } catch (Throwable ignored) {}
                NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "CRWO Food Incoming Orders (Auto-Open)",
                    NotificationManager.IMPORTANCE_HIGH
                );
                ch.enableVibration(false);
                ch.setSound(null, null);
                ch.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
                nm.createNotificationChannel(ch);
            }

            NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(getApplicationInfo().icon)
                .setContentTitle(title)
                .setContentText(body)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setSound(null)
                .setVibrate(null)
                .setAutoCancel(true)
                .setContentIntent(fullScreenPI)
                .setFullScreenIntent(fullScreenPI, true);
            nm.notify(orderId != null ? orderId.hashCode() : 8001, builder.build());
        }
    }
}