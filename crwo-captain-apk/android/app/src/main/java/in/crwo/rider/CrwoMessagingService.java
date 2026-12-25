package in.crwo.rider;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

public class CrwoMessagingService extends MessagingService {
    private static final String CHANNEL_ID = "crwo_ride_ring";

    @Override
    public void onMessageReceived(RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);

        Map<String, String> data = remoteMessage.getData();
        String msgType = data != null ? data.get("type") : null;
        if (data == null || (!"incoming_ride".equals(msgType) && !"incoming_parcel".equals(msgType) && !"incoming_food".equals(msgType) && !"incoming_grocery".equals(msgType) && !"incoming_call".equals(msgType) && !"incoming_support".equals(msgType))) {
            return;
        }

        String serviceType = data.get("service_type");
        boolean isParcel = "parcel".equalsIgnoreCase(serviceType) || "incoming_parcel".equals(msgType);
        boolean isFood = "food".equalsIgnoreCase(serviceType);

        String title = data.get("title");
        if (title == null || title.isEmpty()) {
            title = isParcel ? "📦 New CRWO Parcel Request!" : isFood ? "🚨 URGENT HOT FOOD ORDER!" : "New CRWO Ride Request!";
        }
        String body = data.get("body");
        if (body == null || body.isEmpty()) {
            body = isParcel ? "Tap to view and accept parcel now" : "Tap to view and accept ride now";
        }
        String rideId = data.get("ride_id");

        // Wake screen reliably so incoming ride/parcel popup turns the display on
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                @SuppressWarnings("deprecation")
                PowerManager.WakeLock wl = pm.newWakeLock(
                    PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP | PowerManager.ON_AFTER_RELEASE,
                    "crwo:incoming_ride_wakelock"
                );
                wl.acquire(10_000L);
            }
        } catch (Exception ignored) {
            try {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    PowerManager.WakeLock wl = pm.newWakeLock(
                        PowerManager.PARTIAL_WAKE_LOCK,
                        "crwo:incoming_ride_wakelock_fallback"
                    );
                    wl.acquire(10_000L);
                }
            } catch (Exception ignored2) {
            }
        }

        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK |
            Intent.FLAG_ACTIVITY_SINGLE_TOP |
            Intent.FLAG_ACTIVITY_REORDER_TO_FRONT |
            Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        if (rideId != null) {
            launchIntent.putExtra("ride_id", rideId);
        }
        launchIntent.putExtra("service_type", isParcel ? "parcel" : isFood ? "food" : "ride");

        int pendingFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            pendingFlags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent fullScreenPendingIntent = PendingIntent.getActivity(
            this,
            rideId != null ? rideId.hashCode() : 9001,
            launchIntent,
            pendingFlags
        );

        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel ch = new NotificationChannel(
                    CHANNEL_ID,
                    "CRWO Incoming Rides",
                    NotificationManager.IMPORTANCE_HIGH
                );
                ch.setDescription("High-priority alerts for nearby ride and parcel requests");
                ch.enableVibration(true);
                ch.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
                Uri ringUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
                if (ringUri == null) {
                    ringUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                }
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
                ch.setSound(ringUri, attrs);
                nm.createNotificationChannel(ch);
            }

            Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            if (soundUri == null) {
                soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            }

            NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(getApplicationInfo().icon)
                .setContentTitle(title)
                .setContentText(body)
                .setPriority(NotificationCompat.PRIORITY_MAX)
                .setCategory(NotificationCompat.CATEGORY_CALL)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setSound(soundUri)
                .setVibrate(isParcel ? new long[]{0, 220, 120, 220, 120, 380} : new long[]{0, 600, 300, 600, 300, 600})
                .setAutoCancel(true)
                .setOngoing(false)
                .setContentIntent(fullScreenPendingIntent)
                .setFullScreenIntent(fullScreenPendingIntent, true);

            nm.notify(rideId != null ? rideId.hashCode() : 9001, builder.build());
        }

        // If "Display over other apps" permission is granted, pop the Rider app straight to the front
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this)) {
            try {
                startActivity(launchIntent);
            } catch (Exception ignored) {
            }
        }
    }
}