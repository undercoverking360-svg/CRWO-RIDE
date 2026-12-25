package in.crwo.rider;

import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import java.util.Locale;
import android.speech.tts.TextToSpeech;
import android.provider.Settings;
import android.Manifest;
import android.content.pm.PackageManager;
import android.webkit.PermissionRequest;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {
    private TextToSpeech crwoTts;

    private class CrwoUnifiedNative {
        @JavascriptInterface
        public boolean canDrawOverlays() {
            return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(MainActivity.this);
        }
        @JavascriptInterface
        public void openOverlaySettings() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                runOnUiThread(() -> {
                    try { startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName()))); } catch (Exception ignored) {}
                });
            }
        }
        @JavascriptInterface
        public void bringToFront() {
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(MainActivity.this, MainActivity.class);
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                    startActivity(i);
                } catch (Exception ignored) {}
            });
        }
        @JavascriptInterface
        public void speakTts(final String text) {
            if (text == null || text.isEmpty()) return;
            runOnUiThread(() -> {
                try { if (crwoTts != null) crwoTts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "crwo_" + System.currentTimeMillis()); } catch (Exception ignored) {}
            });
        }
        @JavascriptInterface
        public void stopTts() {
            runOnUiThread(() -> { try { if (crwoTts != null) crwoTts.stop(); } catch (Exception ignored) {} });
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
    private class CrwoNativeBridge {
        @JavascriptInterface
        public boolean canDrawOverlays() {
            return Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(MainActivity.this);
        }

        @JavascriptInterface
        public void bringToFront() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(MainActivity.this)) {
                return;
            }
            runOnUiThread(() -> {
                try {
                    Intent bringIntent = new Intent(MainActivity.this, MainActivity.class);
                    bringIntent.addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK |
                        Intent.FLAG_ACTIVITY_SINGLE_TOP |
                        Intent.FLAG_ACTIVITY_REORDER_TO_FRONT |
                        Intent.FLAG_ACTIVITY_CLEAR_TOP
                    );
                    startActivity(bringIntent);
                } catch (Exception ignored) {
                }
            });
        }
    }

    private void dispatchIncomingOrderEvent(Intent intent) {
        if (intent == null || this.bridge == null || this.bridge.getWebView() == null) return;
        String rideId = intent.getStringExtra("ride_id");
        String serviceType = intent.getStringExtra("service_type");
        if (rideId == null && serviceType == null) return;
        final String safeId = rideId != null ? rideId.replace("'", "\\'") : "";
        final String safeSvc = serviceType != null ? serviceType.replace("'", "\\'") : "ride";
        this.bridge.getWebView().post(() -> {
            try {
                this.bridge.getWebView().evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('crwo-incoming-order',{detail:{ride_id:'" + safeId + "',service_type:'" + safeSvc + "'}}));",
                    null
                );
            } catch (Exception ignored) {
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        dispatchIncomingOrderEvent(intent);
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

        // Allow incoming ride popup to appear over lock screen and wake display
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }

        // Prompt once for "Display over other apps" (Overlay) permission so rides pop up full-screen
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            SharedPreferences prefs = getSharedPreferences("crwo_prefs", MODE_PRIVATE);
            if (!prefs.getBoolean("asked_overlay_once", false)) {
                prefs.edit().putBoolean("asked_overlay_once", true).apply();
                try {
                    Intent overlayIntent = new Intent(
                        Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:" + getPackageName())
                    );
                    startActivity(overlayIntent);
                } catch (Exception ignored) {
                }
            }
        }

        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().addJavascriptInterface(new CrwoUnifiedNative(), "CrwoNative");
            this.bridge.getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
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
}