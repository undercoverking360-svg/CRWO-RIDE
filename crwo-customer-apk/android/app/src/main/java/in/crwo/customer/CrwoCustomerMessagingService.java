package in.crwo.customer;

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

public class CrwoCustomerMessagingService extends MessagingService {
    private static final String CHANNEL_ID = "crwo_cust_fcm_v1";

    @Override
    public void onMessageReceived(RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        Map<String, String> data = remoteMessage.getData();
        String msgType = data != null ? data.get("type") : null;
        if (data == null || msgType == null) return;
        if (!"incoming_call".equals(msgType)
            && !"incoming_food_order".equals(msgType)
            && !"incoming_grocery".equals(msgType)
            && !"incoming_support".equals(msgType)
            && !"incoming_ride".equals(msgType)
            && !"incoming_parcel".equals(msgType)) {
            return;
        }

        String title = data.get("title");
        if (title == null || title.isEmpty()) title = "CRWO Live Alert";
        String body = data.get("body");
        if (body == null || body.isEmpty()) body = "Tap to open immediately";
        String oid = data.get("order_id");
        if (oid == null || oid.isEmpty()) oid = data.get("call_id");
        int notifId = oid != null ? oid.hashCode() : 9044;

        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                @SuppressWarnings("deprecation")
                PowerManager.WakeLock wl = pm.newWakeLock(
                    PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP | PowerManager.ON_AFTER_RELEASE,
                    "in.crwo.customer:fcm_wake"
                );
                wl.acquire(15_000L);
            }
        } catch (Throwable ignored) {
            try {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    PowerManager.WakeLock wl = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "in.crwo.customer:fcm_wake_fb");
                    wl.acquire(15_000L);
                }
            } catch (Throwable ignored2) {}
        }

        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
            Intent.FLAG_ACTIVITY_SINGLE_TOP |
            Intent.FLAG_ACTIVITY_REORDER_TO_FRONT |
            Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        if (oid != null) launchIntent.putExtra("order_id", oid);

        int pFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) pFlags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent fsPi = PendingIntent.getActivity(this, notifId, launchIntent, pFlags);

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this)) {
            try { startActivity(launchIntent); } catch (Throwable ignored) {}
        }

        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "CRWO Customer Calls & Alerts", NotificationManager.IMPORTANCE_HIGH);
                ch.enableVibration(false);
                ch.setSound(null, null);
                ch.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
                nm.createNotificationChannel(ch);
            }
            NotificationCompat.Builder b = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(getApplicationInfo().icon)
                .setContentTitle(title)
                .setContentText(body)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setSound(null)
                .setVibrate(null)
                .setAutoCancel(true)
                .setContentIntent(fsPi)
                .setFullScreenIntent(fsPi, true);
            nm.notify(notifId, b.build());
        }
    }
}
