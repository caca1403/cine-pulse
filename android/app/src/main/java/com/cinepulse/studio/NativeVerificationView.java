package com.cinepulse.studio;

import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Handler;
import android.os.Looper;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Görünür reCAPTCHA / doğrulama WebView katmanı (PC verificationPlayer.cjs Android eşdeğeri).
 * Kullanıcı doğrulamayı kendi yapar; gerçek .m3u8/.mp4/pixeldrain akışı yakalandığı anda
 * katman kapanır ve oynatma native ExoPlayer'a devredilir. CAPTCHA asla otomatik aşılmaz.
 */
final class NativeVerificationView {

    private static final String CLEAN_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

    private static final Pattern EXCLUDE_URL_PATTERN = Pattern.compile(
            "(?i)(reCAPTCHADATA|recaptcha|google\\.com|gstatic\\.com|cloudflare\\.com|doubleclick|googlesyndication|videosample)"
    );

    private static final Pattern DIRECT_MEDIA_PATH_PATTERN = Pattern.compile(
            "(?i).*(\\.(m3u8|mp4|m4v)([?#].*)?$|/master\\.txt([?#].*)?$|/txt/master([?#].*)?$|/playlist\\.txt([?#].*)?$)"
    );

    private static final Pattern PIXELDRAIN_API_PATTERN = Pattern.compile(
            "(?i)pixeldrain\\.com/api/file/"
    );

    private static final Pattern PIXELDRAIN_PAGE_PATTERN = Pattern.compile(
            "(?i)^https?://(?:www\\.)?pixeldrain\\.com/(?:u|e|l)/([A-Za-z0-9_-]{6,20})(?:[/?#].*)?$"
    );

    private static final Pattern SIBNET_SRC_PATTERN = Pattern.compile(
            "(?i)player\\.src\\(\\[\\{\\s*src:\\s*[\"']([^\"']+)[\"']"
    );

    private static final Pattern OKRU_OPTIONS_PATTERN = Pattern.compile(
            "(?i)data-options=[\"']([^\"']+)[\"']"
    );

    private static final Pattern M3U8_EXTRACT_PATTERN = Pattern.compile(
            "(?i)https?://[^\"'\\s<>\\\\]+\\.m3u8[^\"'\\s<>\\\\]*"
    );

    private static final Pattern MP4_EXTRACT_PATTERN = Pattern.compile(
            "(?i)https?://[^\"'\\s<>\\\\]+\\.mp4(?:\\?[^\"'\\s<>\\\\]*)?"
    );

    private static final long POLL_INTERVAL_MS = 700L;

    private static final String INSPECT_DOM_JS =
            "(function(){try{"
                    + "var p=new URL(location.href).searchParams;"
                    + "var alt=p.get('cpAlternative')||'';"
                    + "var dil=p.get('cpDil')||'';"
                    + "if(/^[01]$/.test(dil)&&!window.__cpDilSecildi){"
                    + "  var dilEl=document.querySelector('#dilsec [data-dil=\"'+dil+'\"]')||document.querySelector('[data-dil=\"'+dil+'\"]');"
                    + "  if(!dilEl){"
                    + "    var tabs=document.querySelectorAll('#dilsec button,#dilsec a,#dilsec li,[role=tab],.dil-sec button,.dil-sec a');"
                    + "    for(var i=0;i<tabs.length;i++){"
                    + "      var tx=((tabs[i].innerText||tabs[i].textContent||'')+'').toLowerCase();"
                    + "      if((dil==='0'&&tx.indexOf('dublaj')!==-1)||(dil==='1'&&tx.indexOf('altyaz')!==-1)){dilEl=tabs[i];break;}"
                    + "    }"
                    + "  }"
                    + "  if(dilEl){"
                    + "    var curDil=document.querySelector('#dilsec')&&document.querySelector('#dilsec').dataset?document.querySelector('#dilsec').dataset.dil:'';"
                    + "    window.__cpDilSecildi=true;"
                    + "    if(curDil!==dil&&!dilEl.classList.contains('selected')&&!dilEl.classList.contains('active')){dilEl.click();}"
                    + "  }"
                    + "}"
                    + "if(alt&&!window.__cpAltSecildi){"
                    + "  var safeAlt=alt.replace(/\"/g,'\\\\\"');"
                    + "  var btn=document.querySelector('#alternatif .menu [data-id=\"'+safeAlt+'\"]')"
                    + "    ||document.querySelector('[data-id=\"'+safeAlt+'\"]')"
                    + "    ||document.querySelector('[data-alternatif=\"'+safeAlt+'\"]')"
                    + "    ||document.querySelector('[onclick*=\"alternatif='+safeAlt+'\"]')"
                    + "    ||document.querySelector('a[href*=\"alternatif='+safeAlt+'\"]');"
                    + "  if(btn){"
                    + "    window.__cpAltSecildi=true;"
                    + "    if(!btn.classList.contains('selected')&&!btn.classList.contains('active')){btn.click();}"
                    + "    try{var emb=document.querySelector('#embed')||btn;emb.scrollIntoView({block:'center'});}catch(_e){}"
                    + "  }"
                    + "}"
                    + "var frames=[];"
                    + "var els=document.querySelectorAll('#embed iframe, iframe');"
                    + "for(var j=0;j<els.length;j++){"
                    + "  var f=els[j];"
                    + "  var s=f.getAttribute('src')||f.getAttribute('data-src')||f.src||'';"
                    + "  if(s)frames.push(s);"
                    + "}"
                    + "var direct='';"
                    + "var vids=document.querySelectorAll('video,video source');"
                    + "for(var k=0;k<vids.length;k++){"
                    + "  var vs=vids[k].getAttribute('src')||vids[k].src||'';"
                    + "  if(vs&&/^https?:/i.test(vs)){direct=vs;break;}"
                    + "}"
                    + "var html=document.documentElement?document.documentElement.innerHTML:'';"
                    + "return JSON.stringify({href:String(location.href||''),frames:frames,direct:direct,html:html});"
                    + "}catch(e){return JSON.stringify({href:'',frames:[],direct:'',html:''});}})()";

    private final MainActivity activity;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService fetchExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "cp-verify-fetch");
        t.setDaemon(true);
        return t;
    });

    private FrameLayout container;
    private WebView webView;
    private Runnable pollRunnable;

    private volatile boolean handedOff = false;
    private volatile boolean closed = true;
    private volatile String currentRequestId = "";
    private volatile String currentPageUrl = "";
    private volatile String resolvedEmbedUrl = "";

    NativeVerificationView(MainActivity activity) {
        this.activity = activity;
    }

    boolean acikMi() {
        return !closed && container != null && container.getParent() != null;
    }

    void open(final String requestId, final String url) {
        if (activity == null || activity.isFinishing() || activity.isDestroyed()) return;
        if (url == null || url.trim().isEmpty()) return;

        close();

        closed = false;
        handedOff = false;
        currentRequestId = requestId == null ? "" : requestId;
        currentPageUrl = url.trim();
        resolvedEmbedUrl = "";

        final ViewGroup root = activity.findViewById(android.R.id.content);
        if (root == null) return;

        final FrameLayout overlay = new FrameLayout(activity);
        overlay.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));
        overlay.setBackgroundColor(0xFF101318);
        overlay.setClickable(true);
        overlay.setFocusable(true);
        overlay.setOnApplyWindowInsetsListener((v, insets) -> {
            v.setPadding(
                    insets.getSystemWindowInsetLeft(),
                    insets.getSystemWindowInsetTop(),
                    insets.getSystemWindowInsetRight(),
                    insets.getSystemWindowInsetBottom()
            );
            return insets.consumeSystemWindowInsets();
        });

        LinearLayout column = new LinearLayout(activity);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setLayoutParams(new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
        ));

        LinearLayout topBar = new LinearLayout(activity);
        topBar.setOrientation(LinearLayout.HORIZONTAL);
        topBar.setGravity(Gravity.CENTER_VERTICAL);
        topBar.setBackgroundColor(0xFF161B22);
        int padH = dp(12);
        int padV = dp(8);
        topBar.setPadding(padH, padV, padH, padV);
        topBar.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
        ));

        TextView titleView = new TextView(activity);
        titleView.setText("Doğrulama — Tamamladıktan sonra otomatik oynatıcıya geçer");
        titleView.setTextColor(0xFFE6EDF3);
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
        titleView.setMaxLines(2);
        titleView.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
                0,
                ViewGroup.LayoutParams.WRAP_CONTENT,
                1f
        );
        titleParams.setMarginEnd(dp(10));
        titleView.setLayoutParams(titleParams);

        TextView closeBtn = new TextView(activity);
        closeBtn.setText("✕ Kapat");
        closeBtn.setTextColor(Color.WHITE);
        closeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
        closeBtn.setPadding(dp(12), dp(6), dp(12), dp(6));
        GradientDrawable btnBg = new GradientDrawable();
        btnBg.setColor(0xFF2D333B);
        btnBg.setCornerRadius(dp(6));
        btnBg.setStroke(dp(1), 0xFF444C56);
        closeBtn.setBackground(btnBg);
        closeBtn.setClickable(true);
        closeBtn.setFocusable(true);
        closeBtn.setOnClickListener(v -> close());

        topBar.addView(titleView);
        topBar.addView(closeBtn);

        final WebView wv = new WebView(activity);
        wv.setLayoutParams(new LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
        ));
        wv.setBackgroundColor(0xFF101318);

        WebSettings settings = wv.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setUserAgentString(CLEAN_UA);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(wv, true);

        wv.setWebChromeClient(new WebChromeClient());
        wv.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (closed || handedOff || webView != view || request == null || request.getUrl() == null) {
                    return super.shouldInterceptRequest(view, request);
                }
                String reqUrl = request.getUrl().toString();
                if (isDirectMediaUrl(reqUrl)) {
                    Map<String, String> reqHeaders = request.getRequestHeaders();
                    String ref = headerIgnoreCase(reqHeaders, "Referer");
                    if (ref.isEmpty()) {
                        String refBase = !resolvedEmbedUrl.isEmpty() ? resolvedEmbedUrl : currentPageUrl;
                        ref = originOf(refBase, "https://sezonlukdizi.cc/");
                    }
                    final String finalStreamUrl = reqUrl;
                    final String finalEmbedUrl = !resolvedEmbedUrl.isEmpty() ? resolvedEmbedUrl : reqUrl;
                    final String finalFormat = inferFormat(reqUrl, null);
                    final String finalRef = ref;
                    mainHandler.post(() -> handoffDirectStream(finalStreamUrl, finalEmbedUrl, finalFormat, finalRef));
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (closed || handedOff || request == null || request.getUrl() == null) return true;
                String dest = request.getUrl().toString();

                StreamMatch pixel = pixelDirectStream(dest);
                if (pixel != null) {
                    handoffDirectStream(pixel.streamUrl, dest, pixel.format, pixel.referer);
                    return true;
                }
                if (isDirectMediaUrl(dest)) {
                    String ref = originOf(!resolvedEmbedUrl.isEmpty() ? resolvedEmbedUrl : currentPageUrl, "https://sezonlukdizi.cc/");
                    handoffDirectStream(dest, !resolvedEmbedUrl.isEmpty() ? resolvedEmbedUrl : dest, inferFormat(dest, null), ref);
                    return true;
                }
                if (!request.isForMainFrame()) {
                    return false;
                }
                if (isAllowedMainNavigation(dest)) {
                    return false;
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String loadedUrl) {
                super.onPageFinished(view, loadedUrl);
                if (closed || handedOff || webView != view) return;
                if (loadedUrl != null && !loadedUrl.isEmpty()) {
                    currentPageUrl = loadedUrl;
                }
                inspectDomOnce();
            }

            @Override
            public boolean onRenderProcessGone(WebView view, android.webkit.RenderProcessGoneDetail detail) {
                android.util.Log.w("NativeVerificationView", "Verification WebView renderer gone; closing safely");
                final String reqId = currentRequestId;
                mainHandler.post(() -> close(reqId));
                return true;
            }
        });

        column.addView(topBar);
        column.addView(wv);
        overlay.addView(column);

        container = overlay;
        webView = wv;
        root.addView(overlay);
        overlay.requestApplyInsets();

        wv.loadUrl(currentPageUrl);
        startPolling();
    }

    void close(String requestId) {
        if (requestId != null && !requestId.isEmpty() && !requestId.equals(currentRequestId)) {
            return;
        }
        close();
    }

    void close() {
        closed = true;
        currentRequestId = "";
        resolvedEmbedUrl = "";

        if (pollRunnable != null) {
            mainHandler.removeCallbacks(pollRunnable);
            pollRunnable = null;
        }

        final WebView wv = webView;
        webView = null;
        if (wv != null) {
            try {
                wv.stopLoading();
                wv.loadUrl("about:blank");
                wv.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) {
                        return true;
                    }
                });
                wv.setWebChromeClient(null);
                wv.removeAllViews();
                wv.destroy();
            } catch (Throwable ignored) {}
        }

        final FrameLayout overlay = container;
        container = null;
        if (overlay != null) {
            try {
                if (overlay.getParent() instanceof ViewGroup) {
                    ((ViewGroup) overlay.getParent()).removeView(overlay);
                }
            } catch (Throwable ignored) {}
        }
    }

    private void startPolling() {
        if (pollRunnable != null) {
            mainHandler.removeCallbacks(pollRunnable);
        }
        pollRunnable = new Runnable() {
            @Override
            public void run() {
                if (closed || handedOff || webView == null) return;
                inspectDomOnce();
                if (!closed && !handedOff) {
                    mainHandler.postDelayed(this, POLL_INTERVAL_MS);
                }
            }
        };
        mainHandler.postDelayed(pollRunnable, POLL_INTERVAL_MS);
    }

    private void inspectDomOnce() {
        final WebView wv = webView;
        if (closed || handedOff || wv == null) return;
        try {
            wv.evaluateJavascript(INSPECT_DOM_JS, raw -> {
                if (closed || handedOff || webView != wv || raw == null || "null".equals(raw)) return;
                try {
                    String jsonStr = decodeEvaluateResult(raw);
                    if (jsonStr.isEmpty()) return;
                    JSONObject obj = new JSONObject(jsonStr);
                    String href = obj.optString("href", currentPageUrl);
                    String direct = obj.optString("direct", "");
                    if (!direct.isEmpty()) {
                        StreamMatch pxDirect = pixelDirectStream(direct);
                        if (pxDirect != null) {
                            handoffDirectStream(pxDirect.streamUrl, direct, pxDirect.format, pxDirect.referer);
                            return;
                        }
                        if (isDirectMediaUrl(direct)) {
                            handoffDirectStream(direct, href, inferFormat(direct, null), originOf(href, "https://sezonlukdizi.cc/"));
                            return;
                        }
                    }

                    JSONArray frames = obj.optJSONArray("frames");
                    if (frames != null) {
                        for (int i = 0; i < frames.length(); i++) {
                            String rawFrame = frames.optString(i, "").trim();
                            if (rawFrame.isEmpty() || "about:blank".equalsIgnoreCase(rawFrame)) continue;
                            String frameUrl = resolveAbsoluteUrl(href, rawFrame);
                            if (frameUrl.isEmpty()) continue;

                            StreamMatch px = pixelDirectStream(frameUrl);
                            if (px != null) {
                                handoffDirectStream(px.streamUrl, frameUrl, px.format, px.referer);
                                return;
                            }
                            if (isDirectMediaUrl(frameUrl)) {
                                handoffDirectStream(frameUrl, frameUrl, inferFormat(frameUrl, null), originOf(frameUrl, "https://sezonlukdizi.cc/"));
                                return;
                            }
                            if (isInspectableEmbedUrl(frameUrl)) {
                                if (!frameUrl.equals(resolvedEmbedUrl)) {
                                    resolvedEmbedUrl = frameUrl;
                                    fetchAndExtractEmbed(frameUrl, href);
                                }
                            }
                        }
                    }

                    String html = obj.optString("html", "");
                    if (!html.isEmpty()) {
                        StreamMatch inPage = extractDirectFromHtml(html, href);
                        if (inPage != null) {
                            handoffDirectStream(inPage.streamUrl, href, inPage.format, inPage.referer);
                        }
                    }
                } catch (Throwable ignored) {}
            });
        } catch (Throwable ignored) {}
    }

    private void fetchAndExtractEmbed(final String embedUrl, final String pageHref) {
        final String reqIdSnapshot = currentRequestId;
        fetchExecutor.execute(() -> {
            if (closed || handedOff || !reqIdSnapshot.equals(currentRequestId)) return;
            HttpURLConnection conn = null;
            try {
                URL u = new URL(embedUrl);
                conn = (HttpURLConnection) u.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(12000);
                conn.setInstanceFollowRedirects(true);
                conn.setRequestProperty("User-Agent", CLEAN_UA);
                conn.setRequestProperty("Referer", originOf(pageHref, "https://sezonlukdizi.cc/"));
                conn.setRequestProperty("Accept", "text/html,application/xhtml+xml,*/*");
                String cookie = CookieManager.getInstance().getCookie(embedUrl);
                if (cookie != null && !cookie.isEmpty()) {
                    conn.setRequestProperty("Cookie", cookie);
                }
                int code = conn.getResponseCode();
                if (code < 200 || code >= 400) return;

                StringBuilder sb = new StringBuilder();
                try (InputStream is = conn.getInputStream();
                     BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                    char[] buf = new char[4096];
                    int read;
                    int total = 0;
                    while ((read = br.read(buf)) != -1) {
                        sb.append(buf, 0, read);
                        total += read;
                        if (total > 512 * 1024) break;
                    }
                }
                if (closed || handedOff || !reqIdSnapshot.equals(currentRequestId)) return;
                final StreamMatch found = extractDirectFromHtml(sb.toString(), embedUrl);
                if (found != null) {
                    mainHandler.post(() -> {
                        if (!closed && !handedOff && reqIdSnapshot.equals(currentRequestId)) {
                            handoffDirectStream(found.streamUrl, embedUrl, found.format, found.referer);
                        }
                    });
                }
            } catch (Throwable ignored) {
            } finally {
                if (conn != null) {
                    try { conn.disconnect(); } catch (Throwable ignored) {}
                }
            }
        });
    }

    private void handoffDirectStream(String streamUrl, String embedUrl, String format, String referer) {
        if (closed || handedOff || streamUrl == null || streamUrl.isEmpty()) return;
        handedOff = true;

        String finalFormat = inferFormat(streamUrl, format);
        String finalReferer = (referer != null && !referer.isEmpty())
                ? referer
                : originOf(!TextUtils.isEmpty(embedUrl) ? embedUrl : streamUrl, "https://sezonlukdizi.cc/");

        try {
            JSONObject headers = new JSONObject();
            headers.put("Referer", finalReferer);

            JSONObject payload = new JSONObject();
            payload.put("requestId", currentRequestId);
            payload.put("url", !TextUtils.isEmpty(embedUrl) ? embedUrl : streamUrl);
            payload.put("streamUrl", streamUrl);
            payload.put("format", finalFormat);
            payload.put("headers", headers);

            activity.notifyVerificationResolved(payload.toString());
        } catch (Throwable ignored) {}

        close();
    }

    private static boolean isDirectMediaUrl(String value) {
        if (value == null || value.isEmpty()) return false;
        String low = value.toLowerCase(Locale.ROOT);
        if (!low.startsWith("http://") && !low.startsWith("https://")) return false;
        if (EXCLUDE_URL_PATTERN.matcher(value).find()) return false;
        if (PIXELDRAIN_API_PATTERN.matcher(value).find()) return true;
        return DIRECT_MEDIA_PATH_PATTERN.matcher(value).matches();
    }

    private static StreamMatch pixelDirectStream(String value) {
        if (value == null || value.isEmpty()) return null;
        Matcher m = PIXELDRAIN_PAGE_PATTERN.matcher(value.trim());
        if (!m.matches()) return null;
        String id = m.group(1);
        return new StreamMatch("https://pixeldrain.com/api/file/" + id, "mp4", "https://pixeldrain.com/");
    }

    private static StreamMatch extractDirectFromHtml(String html, String embedUrl) {
        if (html == null || html.isEmpty()) return null;
        String temiz = html.replace("\\u002F", "/").replace("\\u002f", "/").replace("\\/", "/");
        String ref = originOf(embedUrl, "https://sezonlukdizi.cc/");

        if (embedUrl != null && embedUrl.toLowerCase(Locale.ROOT).contains("sibnet.ru")) {
            Matcher m = SIBNET_SRC_PATTERN.matcher(temiz);
            if (m.find()) {
                String sib = m.group(1);
                if (sib != null && !sib.isEmpty()) {
                    String tam = sib.startsWith("http") ? sib : ("https://video.sibnet.ru" + sib);
                    return new StreamMatch(tam, "mp4", "https://video.sibnet.ru/");
                }
            }
        }

        if (embedUrl != null && (embedUrl.toLowerCase(Locale.ROOT).contains("ok.ru")
                || embedUrl.toLowerCase(Locale.ROOT).contains("odnoklassniki"))) {
            Matcher m = OKRU_OPTIONS_PATTERN.matcher(html);
            if (m.find()) {
                try {
                    String decoded = m.group(1)
                            .replace("&quot;", "\"")
                            .replace("&amp;", "&")
                            .replace("&#039;", "'")
                            .replace("&#39;", "'")
                            .replace("&apos;", "'");
                    JSONObject opts = new JSONObject(decoded);
                    JSONObject flashvars = opts.optJSONObject("flashvars");
                    if (flashvars != null) {
                        Object rawMeta = flashvars.opt("metadata");
                        JSONObject meta = rawMeta instanceof JSONObject
                                ? (JSONObject) rawMeta
                                : (rawMeta instanceof String ? new JSONObject((String) rawMeta) : null);
                        if (meta != null) {
                            String hls = meta.optString("hlsManifestUrl", "");
                            if (hls.isEmpty()) hls = meta.optString("hlsMasterPlaylistUrl", "");
                            if (hls.startsWith("http://") || hls.startsWith("https://")) {
                                return new StreamMatch(hls, "m3u8", "https://ok.ru/");
                            }
                            JSONArray videos = meta.optJSONArray("videos");
                            if (videos != null) {
                                for (int i = 0; i < videos.length(); i++) {
                                    JSONObject v = videos.optJSONObject(i);
                                    String vu = v != null ? v.optString("url", "") : "";
                                    if (vu.startsWith("http://") || vu.startsWith("https://")) {
                                        return new StreamMatch(vu, "mp4", "https://ok.ru/");
                                    }
                                }
                            }
                        }
                    }
                } catch (Throwable ignored) {}
            }
        }

        Matcher m3u8 = M3U8_EXTRACT_PATTERN.matcher(temiz);
        while (m3u8.find()) {
            String cand = m3u8.group();
            if (isDirectMediaUrl(cand)) {
                return new StreamMatch(cand, "m3u8", ref);
            }
        }

        Matcher mp4 = MP4_EXTRACT_PATTERN.matcher(temiz);
        while (mp4.find()) {
            String cand = mp4.group();
            if (isDirectMediaUrl(cand)) {
                return new StreamMatch(cand, "mp4", ref);
            }
        }

        return null;
    }

    private static boolean isInspectableEmbedUrl(String url) {
        try {
            URI u = new URI(url);
            String scheme = u.getScheme();
            String host = u.getHost();
            if (scheme == null || host == null) return false;
            if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) return false;
            String lowHost = host.toLowerCase(Locale.ROOT);
            if (lowHost.equals("sezonlukdizi.cc") || lowHost.endsWith(".sezonlukdizi.cc")) return false;
            if (EXCLUDE_URL_PATTERN.matcher(url).find()) return false;
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static boolean isAllowedMainNavigation(String url) {
        try {
            URI u = new URI(url);
            String scheme = u.getScheme();
            String host = u.getHost();
            if (scheme == null || host == null) return false;
            if (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme)) return false;
            String low = host.toLowerCase(Locale.ROOT);
            return low.equals("sezonlukdizi.cc")
                    || low.endsWith(".sezonlukdizi.cc")
                    || low.endsWith("cloudflare.com")
                    || low.endsWith("google.com")
                    || low.endsWith("gstatic.com")
                    || low.endsWith("recaptcha.net");
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static String inferFormat(String url, String explicitFormat) {
        if ("mp4".equalsIgnoreCase(explicitFormat)) return "mp4";
        if ("m3u8".equalsIgnoreCase(explicitFormat)) return "m3u8";
        if (url != null) {
            String low = url.toLowerCase(Locale.ROOT);
            if (low.matches(".*\\.(mp4|m4v)([?#].*)?$") || low.contains("pixeldrain.com/api/file/")) {
                return "mp4";
            }
        }
        return "m3u8";
    }

    private static String originOf(String url, String fallback) {
        try {
            URI u = new URI(url);
            if (u.getScheme() != null && u.getHost() != null) {
                int port = u.getPort();
                return u.getScheme() + "://" + u.getHost() + (port > 0 ? ":" + port : "") + "/";
            }
        } catch (Throwable ignored) {}
        return fallback;
    }

    private static String resolveAbsoluteUrl(String base, String raw) {
        try {
            if (raw.startsWith("//")) return "https:" + raw;
            if (raw.startsWith("http://") || raw.startsWith("https://")) return raw;
            return new URI(base).resolve(raw).toString();
        } catch (Throwable ignored) {
            return "";
        }
    }

    private static String headerIgnoreCase(Map<String, String> headers, String name) {
        if (headers == null || name == null) return "";
        for (Map.Entry<String, String> entry : headers.entrySet()) {
            if (name.equalsIgnoreCase(entry.getKey())) {
                return entry.getValue() == null ? "" : entry.getValue();
            }
        }
        return "";
    }

    private static String decodeEvaluateResult(String raw) {
        if (raw == null || raw.isEmpty() || "null".equals(raw)) return "";
        try {
            if (raw.startsWith("\"")) {
                return new JSONObject("{\"v\":" + raw + "}").optString("v", "");
            }
            return raw;
        } catch (Throwable ignored) {
            return "";
        }
    }

    private int dp(int value) {
        float density = activity.getResources().getDisplayMetrics().density;
        return Math.round(value * density);
    }

    private static final class StreamMatch {
        final String streamUrl;
        final String format;
        final String referer;

        StreamMatch(String streamUrl, String format, String referer) {
            this.streamUrl = streamUrl;
            this.format = format;
            this.referer = referer;
        }
    }
}
