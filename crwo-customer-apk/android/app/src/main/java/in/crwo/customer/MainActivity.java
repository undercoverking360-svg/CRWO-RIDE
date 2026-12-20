package in.crwo.customer;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.GeolocationPermissions;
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

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (this.bridge != null && this.bridge.getWebView() != null) {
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
