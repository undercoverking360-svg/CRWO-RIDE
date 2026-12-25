package in.crwo.customer;

import android.animation.ObjectAnimator;
import android.animation.PropertyValuesHolder;
import android.animation.ValueAnimator;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.IBinder;
import android.provider.Settings;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import androidx.core.app.NotificationCompat;

public class CrwoBubbleService extends Service {
    public static final String ACTION_START = "in.crwo.customer.BUBBLE_START";
    public static final String ACTION_STOP = "in.crwo.customer.BUBBLE_STOP";
    public static final String ACTION_ALERT = "in.crwo.customer.BUBBLE_ALERT";
    public static final String ACTION_CLEAR_ALERT = "in.crwo.customer.BUBBLE_CLEAR_ALERT";
    private static final String CH_ID = "crwo_bubble_fg_v1";
    private static final int FG_ID = 9955;
    private static final int RING_NORMAL = Color.parseColor("#2563eb");
    private static final int RING_ALERT = Color.parseColor("#ef4444");

    private WindowManager wm;
    private FrameLayout bubbleRoot;
    private View dotView;
    private GradientDrawable ringBg;
    private WindowManager.LayoutParams lp;
    private ObjectAnimator pulseAnim;
    private int screenW = 1080;
    private boolean alerting = false;

    @Override
    public IBinder onBind(Intent intent) { return null; }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    private void ensureFgChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        NotificationChannel ch = new NotificationChannel(CH_ID, "CRWO Ride Online Bubble", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("Keeps CRWO Ride ready for instant incoming calls and orders");
        ch.setSound(null, null);
        ch.enableVibration(false);
        ch.setShowBadge(false);
        nm.createNotificationChannel(ch);
    }

    private Notification buildFgNotif(String title, String body) {
        ensureFgChannel();
        Intent open = new Intent(this, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) flags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(this, FG_ID, open, flags);
        return new NotificationCompat.Builder(this, CH_ID)
            .setSmallIcon(getApplicationInfo().icon)
            .setContentTitle(title)
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(true)
            .setSilent(true)
            .setContentIntent(pi)
            .build();
    }

    private void startFg(String title, String body) {
        Notification n = buildFgNotif(title, body);
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(FG_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else {
                startForeground(FG_ID, n);
            }
        } catch (Throwable ignored) {
            try { startForeground(FG_ID, n); } catch (Throwable ignored2) {}
        }
    }

    private void createBubbleIfNeeded() {
        if (bubbleRoot != null) return;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) return;

        wm = (WindowManager) getSystemService(WINDOW_SERVICE);
        if (wm == null) return;
        DisplayMetrics dm = getResources().getDisplayMetrics();
        screenW = dm.widthPixels;

        int size = dp(58);
        bubbleRoot = new FrameLayout(this);

        ringBg = new GradientDrawable();
        ringBg.setShape(GradientDrawable.OVAL);
        ringBg.setColor(Color.parseColor("#0f172a"));
        ringBg.setStroke(dp(3), RING_NORMAL);
        bubbleRoot.setBackground(ringBg);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            bubbleRoot.setElevation(dp(8));
        }

        ImageView icon = new ImageView(this);
        int pad = dp(5);
        FrameLayout.LayoutParams iconLp = new FrameLayout.LayoutParams(size - pad * 2, size - pad * 2, Gravity.CENTER);
        icon.setLayoutParams(iconLp);
        int iconRes = getApplicationInfo().icon;
        icon.setImageResource(iconRes);
        icon.setScaleType(ImageView.ScaleType.CENTER_CROP);
        bubbleRoot.addView(icon);

        dotView = new View(this);
        GradientDrawable dotBg = new GradientDrawable();
        dotBg.setShape(GradientDrawable.OVAL);
        dotBg.setColor(Color.parseColor("#22c55e"));
        dotBg.setStroke(dp(2), Color.WHITE);
        dotView.setBackground(dotBg);
        FrameLayout.LayoutParams dotLp = new FrameLayout.LayoutParams(dp(13), dp(13), Gravity.TOP | Gravity.END);
        dotLp.setMargins(0, dp(2), dp(2), 0);
        dotView.setLayoutParams(dotLp);
        bubbleRoot.addView(dotView);

        int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;

        lp = new WindowManager.LayoutParams(
            size, size, overlayType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT
        );
        lp.gravity = Gravity.TOP | Gravity.START;
        lp.x = Math.max(0, screenW - size - dp(8));
        lp.y = dp(220);

        bubbleRoot.setOnTouchListener(new View.OnTouchListener() {
            int initX, initY;
            float downX, downY;
            long downTime;

            @Override
            public boolean onTouch(View v, MotionEvent ev) {
                switch (ev.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        initX = lp.x; initY = lp.y;
                        downX = ev.getRawX(); downY = ev.getRawY();
                        downTime = System.currentTimeMillis();
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        lp.x = initX + Math.round(ev.getRawX() - downX);
                        lp.y = Math.max(dp(40), initY + Math.round(ev.getRawY() - downY));
                        try { wm.updateViewLayout(bubbleRoot, lp); } catch (Throwable ignored) {}
                        return true;
                    case MotionEvent.ACTION_UP:
                        float dx = Math.abs(ev.getRawX() - downX);
                        float dy = Math.abs(ev.getRawY() - downY);
                        long dt = System.currentTimeMillis() - downTime;
                        if (dx < dp(10) && dy < dp(10) && dt < 350) {
                            clearAlertState();
                            openApp();
                        } else {
                            // Snap smoothly to nearest left or right screen edge
                            lp.x = (lp.x + size / 2) < (screenW / 2) ? dp(6) : Math.max(0, screenW - size - dp(6));
                            try { wm.updateViewLayout(bubbleRoot, lp); } catch (Throwable ignored) {}
                        }
                        return true;
                }
                return false;
            }
        });

        try {
            wm.addView(bubbleRoot, lp);
        } catch (Throwable ignored) {
            bubbleRoot = null;
        }
    }

    private void openApp() {
        try {
            Intent i = new Intent(this, MainActivity.class);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            startActivity(i);
        } catch (Throwable ignored) {}
    }

    private void setAlertState(boolean on) {
        alerting = on;
        if (ringBg != null) {
            ringBg.setStroke(dp(on ? 4 : 3), on ? RING_ALERT : RING_NORMAL);
        }
        if (dotView != null) {
            GradientDrawable db = new GradientDrawable();
            db.setShape(GradientDrawable.OVAL);
            db.setColor(on ? RING_ALERT : Color.parseColor("#22c55e"));
            db.setStroke(dp(2), Color.WHITE);
            dotView.setBackground(db);
        }
        if (bubbleRoot != null) {
            if (on) {
                if (pulseAnim == null) {
                    pulseAnim = ObjectAnimator.ofPropertyValuesHolder(
                        bubbleRoot,
                        PropertyValuesHolder.ofFloat(View.SCALE_X, 1.0f, 1.18f),
                        PropertyValuesHolder.ofFloat(View.SCALE_Y, 1.0f, 1.18f)
                    );
                    pulseAnim.setDuration(420);
                    pulseAnim.setRepeatCount(ValueAnimator.INFINITE);
                    pulseAnim.setRepeatMode(ValueAnimator.REVERSE);
                    pulseAnim.start();
                }
            } else {
                clearAlertState();
            }
        }
    }

    private void clearAlertState() {
        alerting = false;
        if (pulseAnim != null) {
            try { pulseAnim.cancel(); } catch (Throwable ignored) {}
            pulseAnim = null;
        }
        if (bubbleRoot != null) {
            bubbleRoot.setScaleX(1.0f);
            bubbleRoot.setScaleY(1.0f);
        }
        if (ringBg != null) ringBg.setStroke(dp(3), RING_NORMAL);
        if (dotView != null) {
            GradientDrawable db = new GradientDrawable();
            db.setShape(GradientDrawable.OVAL);
            db.setColor(Color.parseColor("#22c55e"));
            db.setStroke(dp(2), Color.WHITE);
            dotView.setBackground(db);
        }
    }

    private void removeBubble() {
        clearAlertState();
        if (bubbleRoot != null && wm != null) {
            try { wm.removeView(bubbleRoot); } catch (Throwable ignored) {}
        }
        bubbleRoot = null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String act = intent != null ? intent.getAction() : ACTION_START;
        if (ACTION_STOP.equals(act)) {
            removeBubble();
            try { stopForeground(true); } catch (Throwable ignored) {}
            stopSelf();
            return START_NOT_STICKY;
        }
        if (ACTION_CLEAR_ALERT.equals(act)) {
            clearAlertState();
            return START_STICKY;
        }
        if (ACTION_ALERT.equals(act)) {
            String t = intent != null ? intent.getStringExtra("title") : null;
            String b = intent != null ? intent.getStringExtra("body") : null;
            startFg(t != null && !t.isEmpty() ? t : "CRWO Ride Incoming Alert!", b != null && !b.isEmpty() ? b : "Tap floating bubble or notification");
            createBubbleIfNeeded();
            setAlertState(true);
            openApp();
            return START_STICKY;
        }
        startFg("CRWO Ride Online", "Floating bubble active • Tap to open anytime");
        createBubbleIfNeeded();
        if (!alerting) clearAlertState();
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        removeBubble();
        super.onDestroy();
    }
}
