package in.crwo.customer;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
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
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class MainActivity extends BridgeActivity {
    private String pendingSharedJson = null;

    private String jsonEscape(String s) {
        if (s == null) return "";
        return s.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", " ").replace("\r", " ");
    }

    private double[] parseCoords(String input) {
        if (input == null || input.isEmpty()) return null;
        String[] patterns = new String[] {
            "geo:(-?\\d{1,3}\\.\\d+),(-?\\d{1,3}\\.\\d+)",
            "[?&](?:q|ll|destination|center|query)=(-?\\d{1,3}\\.\\d+)%2C(-?\\d{1,3}\\.\\d+)",
            "[?&](?:q|ll|destination|center|query)=(-?\\d{1,3}\\.\\d+),(-?\\d{1,3}\\.\\d+)",
            "@(-?\\d{1,3}\\.\\d+),(-?\\d{1,3}\\.\\d+)",
            "(-?\\d{1,2}\\.\\d{4,})\\s*,\\s*(-?\\d{1,3}\\.\\d{4,})"
        };
        for (String p : patterns) {
            Matcher m = Pattern.compile(p).matcher(input);
            if (m.find()) {
                try {
                    double lat = Double.parseDouble(m.group(1));
                    double lng = Double.parseDouble(m.group(2));
                    if (lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
                        return new double[] { lat, lng };
                    }
                } catch (Exception ignored) {}
            }
        }
        return null;
    }

    private String followRedirectForMapsUrl(String startUrl) {
        String cur = startUrl;
        for (int i = 0; i < 4; i++) {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(cur).openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(6000);
                conn.setReadTimeout(6000);
                conn.setRequestProperty("User-Agent", "Mozilla/5.0");
                int code = conn.getResponseCode();
                if (code >= 300 && code < 400) {
                    String loc = conn.getHeaderField("Location");
                    if (loc == null || loc.isEmpty()) break;
                    cur = loc;
                    if (parseCoords(cur) != null) return cur;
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

        final String finalRaw = raw;
        new Thread(() -> {
            String source = finalRaw;
            double[] coords = parseCoords(source);
            if (coords == null) {
                Matcher urlM = Pattern.compile("(https?://\\S+)").matcher(source);
                if (urlM.find()) {
                    String expanded = followRedirectForMapsUrl(urlM.group(1));
                    coords = parseCoords(expanded);
                    source = expanded;
                }
            }
            String json;
            if (coords != null) {
                json = "{\"lat\":" + coords[0] + ",\"lng\":" + coords[1] + ",\"raw\":\"" + jsonEscape(finalRaw) + "\"}";
            } else {
                json = "{\"lat\":null,\"lng\":null,\"raw\":\"" + jsonEscape(finalRaw) + "\"}";
            }
            pendingSharedJson = json;
            final String dispatchJson = json;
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
        handleIncomingLocationIntent(getIntent());
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().addJavascriptInterface(new SharedLocationBridge(), "CrwoSharedLocation");
            this.bridge.getWebView().setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
                @Override
                public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                    callback.invoke(origin, true, false);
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
}