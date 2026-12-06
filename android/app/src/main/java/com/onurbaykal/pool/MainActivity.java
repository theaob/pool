package com.onurbaykal.pool;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.content.res.AssetManager;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.view.DisplayCutout;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebChromeClient;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Fullscreen WebView host for the web game. Assets are served from a local
 * https origin (ES modules do not load from file:// URLs).
 */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.pixelpool.local";
    private static final String ORIGIN = "https://" + HOST + "/";
    private WebView web;
    /** Camera cutout safe area in CSS px, read by the game via PixelPoolNative.safeInsets(). */
    private volatile String safeInsets = "{\"top\":0,\"right\":0,\"bottom\":0,\"left\":0}";
    /** Game code from an invite link, handed to the game once the page has loaded. */
    private String pendingJoin;
    private boolean pageReady;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        web = new WebView(this);
        web.setBackgroundColor(0xFF170F22);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setUserAgentString(s.getUserAgentString() + " PixelPoolApp/1");
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.addJavascriptInterface(new Bridge(this), "PixelPoolNative");
        web.setOnApplyWindowInsetsListener((v, insets) -> {
            updateSafeInsets(insets);
            return v.onApplyWindowInsets(insets);
        });
        web.setWebViewClient(new AssetClient(getAssets()) {
            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                deliverJoin();
            }
        });
        web.setWebChromeClient(new WebChromeClient());
        setContentView(web);
        hideSystemBars();

        if (state != null) web.restoreState(state);
        else {
            pendingJoin = joinCode(getIntent());
            web.loadUrl(ORIGIN + "index.html");
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        String code = joinCode(intent);
        if (code != null) { pendingJoin = code; deliverJoin(); }
    }

    /** The 4-digit game code in https://<server>/join/1234 or pixelpool://join/1234, else null. */
    private static String joinCode(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return null;
        Uri u = intent.getData();
        if (u == null || u.getPath() == null) return null;
        String p = "pixelpool".equals(u.getScheme()) ? u.getPath() : u.getPath().replaceFirst("^/join", "");
        p = p.replaceAll("^/+|/+$", "");
        return p.matches("\\d{4}") ? p : null;
    }

    private void deliverJoin() {
        if (!pageReady || pendingJoin == null) return;
        web.evaluateJavascript("window.__onJoinLink && window.__onJoinLink('" + pendingJoin + "')", null);
        pendingJoin = null;
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        web.saveState(out);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemBars();
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.evaluateJavascript("window.__onAppPause && window.__onAppPause()", null);
        web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onBackPressed() {
        // Let the game handle Back (open/close the pause menu); exit otherwise.
        web.evaluateJavascript("!!(window.__onBack && window.__onBack())", handled -> {
            if (!"true".equals(handled)) finish();
        });
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }

    // The app draws edge to edge (behind the camera cutout), so tell the game
    // where the cutout is; it keeps its HUD and buttons out of that area.
    private void updateSafeInsets(WindowInsets insets) {
        if (Build.VERSION.SDK_INT < 28) return;
        DisplayCutout c = insets.getDisplayCutout();
        float d = getResources().getDisplayMetrics().density;
        int t = 0, r = 0, b = 0, l = 0;
        if (c != null) { t = c.getSafeInsetTop(); r = c.getSafeInsetRight(); b = c.getSafeInsetBottom(); l = c.getSafeInsetLeft(); }
        String json = String.format(Locale.US, "{\"top\":%.1f,\"right\":%.1f,\"bottom\":%.1f,\"left\":%.1f}", t / d, r / d, b / d, l / d);
        if (!json.equals(safeInsets)) {
            safeInsets = json;
            web.evaluateJavascript("window.dispatchEvent(new Event('resize'))", null);
        }
    }

    @SuppressWarnings("deprecation")
    private void hideSystemBars() {
        Window w = getWindow();
        if (Build.VERSION.SDK_INT >= 30) {
            w.setDecorFitsSystemWindows(false);
            WindowInsetsController c = w.getInsetsController();
            if (c != null) {
                c.hide(WindowInsets.Type.systemBars());
                c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        } else {
            w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
        }
    }

    /** Serves files from assets/www for the fake https origin. */
    private static class AssetClient extends WebViewClient {
        private static final Map<String, String> MIME = new HashMap<>();
        static {
            MIME.put("html", "text/html");
            MIME.put("js", "text/javascript");
            MIME.put("css", "text/css");
            MIME.put("png", "image/png");
            MIME.put("json", "application/json");
        }
        private final AssetManager assets;
        AssetClient(AssetManager assets) { this.assets = assets; }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
            if (!HOST.equals(req.getUrl().getHost())) return null;
            String path = req.getUrl().getPath();
            if (path == null || path.equals("/")) path = "/index.html";
            String ext = path.substring(path.lastIndexOf('.') + 1);
            String mime = MIME.containsKey(ext) ? MIME.get(ext) : "application/octet-stream";
            try {
                InputStream in = assets.open("www" + path);
                WebResourceResponse r = new WebResourceResponse(mime, "utf-8", in);
                Map<String, String> h = new HashMap<>();
                h.put("Access-Control-Allow-Origin", "*");
                h.put("Cache-Control", "no-cache");
                r.setResponseHeaders(h);
                return r;
            } catch (IOException e) {
                return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", null, null);
            }
        }

        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
            return !HOST.equals(req.getUrl().getHost()); // never navigate away
        }
    }

    /** Native features exposed to the game as window.PixelPoolNative. */
    private class Bridge {
        private final Vibrator vib;
        Bridge(Context ctx) { vib = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE); }

        @JavascriptInterface
        public String safeInsets() { return safeInsets; }

        /** Opens the phone's share sheet with an invite message. */
        @JavascriptInterface
        public void share(String text) {
            runOnUiThread(() -> {
                Intent send = new Intent(Intent.ACTION_SEND);
                send.setType("text/plain");
                send.putExtra(Intent.EXTRA_TEXT, text);
                startActivity(Intent.createChooser(send, null));
            });
        }

        @SuppressWarnings("deprecation")
        @JavascriptInterface
        public void vibrate(int ms) {
            if (vib == null || !vib.hasVibrator()) return;
            if (Build.VERSION.SDK_INT >= 26) vib.vibrate(VibrationEffect.createOneShot(ms, VibrationEffect.DEFAULT_AMPLITUDE));
            else vib.vibrate(ms);
        }
    }
}
