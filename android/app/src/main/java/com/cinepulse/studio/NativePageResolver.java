package com.cinepulse.studio;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import org.json.JSONArray;
import java.util.Collections;
import java.util.ArrayList;
import java.util.List;
import java.util.ArrayDeque;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

/**
 * Cloudstream "WebViewResolver" esdegeri: gizli bir WebView ile gercek site
 * sayfasini yukler (Cloudflare challenge'i tarayici olarak cozer), sonra
 * sayfanin HTML'ini, metnini ve cerezlerini disariye dondurur.
 *
 * Gerekce: HDFC gibi siteler datacenter IP'sine "Just a moment..." verir.
 * CapacitorHttp düz bir HTTP istemcisidir; challenge JS'i calismaz. Tek gercek
 * cozum sayfayi gercek bir WebView'de acmaktir.
 */
final class NativePageResolver {

    interface Callback {
        void onResult(String id, String json);
    }

    interface SnapshotListener {
        void onSnapshot(String href, String html, String text, String knAdres);
    }

    private static final String READ_JS =
        "(function(){try{return {href:String(location.href||''),"
            + "html:(document.documentElement?document.documentElement.outerHTML:''),"
            + "text:(document.body?document.body.innerText:''),"
            + "knAdres:(typeof window.knAdres==='string'?window.knAdres:'')};}catch(e){return null;}})()";

    private static final String READ_IN_PAGE_FETCH_JS =
        "(function(){try{if(!window.__cpInPageFetchDone)return null;"
            + "var r=window.__cpInPageFetchRes||{ok:false,status:0,text:''};"
            + "return {done:true,ok:!!r.ok,status:Number(r.status||0),text:String(r.text||'')};}"
            + "catch(e){return {done:true,ok:false,status:0,text:''};}})()";

    private static final String READ_KN_ADRES_JS =
        "(function(){try{return typeof window.knAdres==='string'?window.knAdres:'';}catch(e){return '';}})()";

    /**
     * Otomatik-baslatma cikisi (olculen 2026-10-18, cihaz): bolum sayfalarinda
     * oynatici, "onayla/oynat/sunucu N" dugmesine tiklamayi veya CF Turnstile
     * kutusunu bekliyor; gorunmez WebView'da tiklama olmadigi icin hicbir akis
     * yakalanmiyordu (Robin/Raven 0 kaynak). Bu JS ayni-kokenli dugmeleri tiklar
     * (kisa + TAM eslesen etiket; serbest metinli baglantilara dokunmaz) ve CF
     * widget koordinatini dondurur — Java oraya gercek dokunis gonderir, cunku
     * cf iframe capraz-koken: JS icine tiklayamaz.
     */
    /**
     * Sayfa içi gözlemci KALDIRILDI (2026-10-18): site ajax'ları sayfa-sonundan
     * ÖNCE bittiği için yakalanamıyordu; sayfa JS'ini sarmalamak riskli ve
     * verimsiz kaldı. Statik istek günlüğü (requestLog) teşhis için yeterlidir.
     */
    private static final String NUDGE_JS =
        "(function(){try{var n=0;"
            + "var els=document.querySelectorAll('button,a,[role=button],li,span,div');"
            + "for(var i=0;i<els.length&&n<8;i++){var el=els[i];"
            + "var t=((el.innerText||el.value||'')+'').trim().toLowerCase();"
            + "if(t.length>0&&t.length<42&&/^(onayla|onay|do\\u011frula|dogrula|oynat|dene|sunucu\\s?\\d*)$/.test(t)){el.click();n++;}}"
            + "var sels=document.querySelectorAll('[onclick*=startPlayer],[aria-label*=Oynat],[aria-label*=ynat],[class*=play-btn],[class*=playButton],[class*=play_btn],#playBtn,.play-button,#play,[data-dil=\"0\"]');for(var i=0;i<sels.length&&n<8;i++){sels[i].click();n++;}"
            + "var w=null;var f=document.querySelector('.cf-turnstile iframe,iframe[src*=\"challenges.cloudflare.com\"]');"
            + "if(f){var b=f.getBoundingClientRect();if(b.width>0&&b.height>0)w={x:b.left+b.width/2,y:b.top+b.height/2};}"
            + "return JSON.stringify({n:n,w:w});}catch(e){return '{\"n\":-1,\"w\":null}'}})()";

    private static final String CLEAN_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
    private final MainActivity activity;
    private final Handler main = new Handler(Looper.getMainLooper());

    private final ArrayDeque<Runnable> jobs = new ArrayDeque<>();
    private boolean busy = false;
    private volatile WebView webView;
    private ViewGroup holder;
    private Runnable pollTask;

    NativePageResolver(MainActivity activity) {
        this.activity = activity;
    }

    void resolve(final String id, final String url, final int timeoutMs, final boolean media,
                 final String userAgent, final Callback callback) {
        resolve(id, url, timeoutMs, media, userAgent, "", callback);
    }

    void resolve(final String id, final String url, final int timeoutMs, final boolean media,
                 final String userAgent, final String referer, final Callback callback) {
        resolve(id, url, timeoutMs, media, userAgent, referer, "", callback);
    }

    void resolve(final String id, final String url, final int timeoutMs, final boolean media,
                 final String userAgent, final String referer, final String headersJson, final Callback callback) {
        final long queuedDeadline = System.currentTimeMillis() + (timeoutMs <= 0 ? 20000 : timeoutMs);
        main.post(() -> {
            jobs.add(() -> {
                Callback done = (requestId, json) -> {
                    callback.onResult(requestId, json);
                    main.post(() -> { finish(); busy = false; drain(); });
                };
                final long remaining = queuedDeadline - System.currentTimeMillis();
                if (remaining < 1000) { done.onResult(id, errorJson(new IllegalStateException("resolver-queue-timeout"))); return; }
                try { start(id, url, (int) remaining, media, userAgent, referer, headersJson, done); }
                catch (Throwable error) { done.onResult(id, errorJson(error)); }
            });
            drain();
        });
    }

    void sniffStream(final String id, final String url, final int timeoutMs,
                     final String userAgent, final String referer, final String headersJson,
                     final Callback callback) {
        final long queuedDeadline = System.currentTimeMillis() + (timeoutMs <= 0 ? 15000 : timeoutMs);
        main.post(() -> {
            jobs.add(() -> {
                Callback done = (requestId, json) -> {
                    callback.onResult(requestId, json);
                    main.post(() -> { finish(); busy = false; drain(); });
                };
                final long remaining = queuedDeadline - System.currentTimeMillis();
                if (remaining < 1000) { done.onResult(id, "{\"ok\":false,\"error\":\"sniff-queue-timeout\"}"); return; }
                try { startSniff(id, url, (int) remaining, userAgent, referer, headersJson, done); }
                catch (Throwable error) { done.onResult(id, errorJson(error)); }
            });
            drain();
        });
    }

    private void drain() {
        if (busy || jobs.isEmpty()) return;
        busy = true; jobs.remove().run();
    }

    private void start(final String id, final String url, final int timeoutMs, final boolean media, final String userAgent, final String referer, final String headersJson, final Callback callback) {
        finish();
        final List<JSONObject> mediaRequests = Collections.synchronizedList(new ArrayList<JSONObject>());

        WebView view = new WebView(activity);
        view.setTag(id);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setUserAgentString((userAgent != null && !userAgent.isEmpty()) ? userAgent : CLEAN_UA);
        settings.setDomStorageEnabled(true);
        settings.setLoadWithOverviewMode(false);
        settings.setUseWideViewPort(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        // GİZLİ ÇÖZÜCÜ OYNATICI DEĞİLDİR (kullanıcı kuralı 2026-10-25): medya
        // kendi kendine çalamaz; yalnız sayfa okuma/çözümleme için kullanılır.
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(view, true);

        FrameLayout container = new FrameLayout(activity);
        // Gercek boyut: challenge sayfasi normal bir viewport bekliyor.
        // OLULEN (2026-10-18): INVISIBLE container sayfayi "gizli" yapip
        // Chromium'un lazy-load/autoplay/IntersectionObserver zincirini
        // donduruyordu — oynatici hicbir istek atmiyordu. Cozum: gorunur
        // ama ANA WebView'in Arkasinda (index 0) + alpha ~0: kullanici
        // gormez, sayfa ise kendisini acik sanar.
        container.setLayoutParams(new ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        container.setAlpha(0.01f);
        container.addView(view, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        ViewGroup root = activity.findViewById(android.R.id.content);
        if (root == null) throw new IllegalStateException("icerik kaplamasi bulunamadi");
        root.addView(container, 0);
        webView = view;
        holder = container;
        final List<String> requestLog = Collections.synchronizedList(new ArrayList<String>());

        view.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
                if (webView != v) return null;
                String candidate = request.getUrl().toString();
                // TEŞHİS (2026-10-18): sayfanın 20 sn'de ne çektiğini görmek için
                // statik-varlık dışı tüm istekler kısa biçimde loglanır.
                try {
                    if (!candidate.matches("(?i).*\\.(png|jpe?g|webp|gif|svg|css|woff2?|ttf|ico)([?#].*)?$")
                        && !candidate.startsWith("data:")) {
                        synchronized (requestLog) {
                            if (requestLog.size() < 80) requestLog.add(candidate.length() > 160 ? candidate.substring(0, 160) : candidate);
                        }
                    }
                } catch (Throwable ignored) {}
                if ((candidate.matches("(?i).*\\.(m3u8|mp4|mpd|mkv|webm)([?#].*)?$")
                        || candidate.matches("(?i).*(/master\\.txt|/txt/master|/playlist\\.txt)([?#].*)?$"))
                    && !candidate.matches("(?i).*(/ads?/|preroll|vast|doubleclick|videosample).*")) {
                    try {
                        JSONObject item = new JSONObject(); item.put("url", candidate);
                        item.put("headers", new JSONObject(request.getRequestHeaders()));
                        synchronized (mediaRequests) {
                            if (mediaRequests.size() < 32) mediaRequests.add(item);
                        }
                    } catch (Exception ignored) {}
                }
                WebResourceResponse yanit = super.shouldInterceptRequest(v, request);
                return yanit;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                return false;
            }

            @Override
            public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail detail) {
                android.util.Log.w("NativePageResolver", "WebView renderer gone; cleaning up safely");
                close();
                return true;
            }
        });

        final long deadline = System.currentTimeMillis() + timeoutMs;

        final Map<String, String> headers = new HashMap<String, String>();
        headers.put("Accept-Language", "tr-TR,tr;q=0.9,en;q=0.8");
        // Gömülü oynatıcılar üst-seviye yüklemeyi Referer'suz bloklar/boşlar
        // (ölçüldü 2026-10-18: sn.dplayer74.site boş sayfa) — ana belge isteğine eklenir.
        if (referer != null && !referer.isEmpty()) headers.put("Referer", referer);
        if (headersJson != null && !headersJson.isEmpty()) {
            try {
                JSONObject extra = new JSONObject(headersJson);
                java.util.Iterator<String> keys = extra.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    String lk = k.toLowerCase(java.util.Locale.ROOT);
                    if ("host".equals(lk) || "cookie".equals(lk) || "user-agent".equals(lk)
                        || "referer".equals(lk) || "content-length".equals(lk)) continue;
                    String v = extra.optString(k, "");
                    if (!v.isEmpty()) headers.put(k, v);
                }
            } catch (Throwable ignored) {}
        }

        final String originRoot = buildOriginRoot(url);
        final boolean startInPageFetch = originRoot != null && isEmbedOriginFetchTarget(url);

        pollTask = new Runnable() {
            private long yukT0 = deadline - timeoutMs;
            private int nudges = 0;
            private long sonNudge = 0;
            private int sonMedyaAdet = 0;
            private long sonMedyaT = 0;
            private boolean inPageFetchMode = startInPageFetch;
            private boolean fetchStarted = false;
            private long fetchStartMs = 0;
            private boolean waitingKn = false;
            private long knStartMs = 0;
            private String knHtml = "";

            private void triggerFallback() {
                inPageFetchMode = false;
                fetchStarted = false;
                waitingKn = false;
                knHtml = "";
                if (System.currentTimeMillis() >= deadline) {
                    deliver(id, url, "", "", "", true, mediaRequests, requestLog, callback);
                    return;
                }
                yukT0 = System.currentTimeMillis();
                nudges = 0;
                sonNudge = 0;
                sonMedyaAdet = mediaRequests.size();
                sonMedyaT = 0;
                try {
                    view.loadUrl(url, headers);
                } catch (Throwable error) {
                    deliver(id, url, "", "", "", true, mediaRequests, requestLog, callback);
                    return;
                }
                main.postDelayed(pollTask, 900);
            }

            @Override
            public void run() {
                if (webView != view) return;
                long nowMs = System.currentTimeMillis();

                if (inPageFetchMode) {
                    if (waitingKn) {
                        try {
                            view.evaluateJavascript(READ_KN_ADRES_JS, raw -> {
                                if (webView != view) return;
                                String knAdres = decodeJsString(raw);
                                if (isHttpUrl(knAdres)) {
                                    addKnAdresMedia(knAdres, mediaRequests);
                                    String finalHtml = prependKnMeta(knHtml, knAdres);
                                    deliver(id, url, url, finalHtml, finalHtml, false, mediaRequests, requestLog, callback);
                                    return;
                                }
                                long tNow = System.currentTimeMillis();
                                if (tNow - knStartMs >= 3500 || tNow >= deadline) {
                                    deliver(id, url, url, knHtml, knHtml, false, mediaRequests, requestLog, callback);
                                    return;
                                }
                                main.postDelayed(pollTask, 200);
                            });
                        } catch (Throwable error) {
                            deliver(id, url, url, knHtml, knHtml, false, mediaRequests, requestLog, callback);
                        }
                        return;
                    }

                    if (fetchStarted) {
                        try {
                            view.evaluateJavascript(READ_IN_PAGE_FETCH_JS, raw -> {
                                if (webView != view) return;
                                long tNow = System.currentTimeMillis();
                                if (raw != null && raw.length() > 2 && raw.charAt(0) == '{') {
                                    try {
                                        JSONObject res = new JSONObject(raw);
                                        if (res.optBoolean("done", false)) {
                                            boolean ok = res.optBoolean("ok", false);
                                            String fetchedText = res.optString("text", "");
                                            if (ok && !fetchedText.isEmpty()
                                                && !isChallenge(fetchedText)
                                                && !isHardBlock(fetchedText)
                                                && !"access denied".equalsIgnoreCase(fetchedText.trim())) {
                                                if (fetchedText.contains("window.knKapi")) {
                                                    waitingKn = true;
                                                    knStartMs = System.currentTimeMillis();
                                                    knHtml = fetchedText;
                                                    String writeJs = "window.knAdres=undefined;document.open();document.write("
                                                        + JSONObject.quote(fetchedText) + ");document.close();";
                                                    view.evaluateJavascript(writeJs, null);
                                                    main.postDelayed(pollTask, 200);
                                                    return;
                                                }
                                                deliver(id, url, url, fetchedText, fetchedText, false, mediaRequests, requestLog, callback);
                                                return;
                                            }
                                            triggerFallback();
                                            return;
                                        }
                                    } catch (Throwable ignored) {
                                        triggerFallback();
                                        return;
                                    }
                                }
                                if (tNow - fetchStartMs >= 9000 || tNow >= deadline) {
                                    triggerFallback();
                                    return;
                                }
                                main.postDelayed(pollTask, 250);
                            });
                        } catch (Throwable error) {
                            triggerFallback();
                        }
                        return;
                    }

                    readSnapshot(view, new SnapshotListener() {
                        @Override
                        public void onSnapshot(String href, String html, String text, String knAdres) {
                            if (webView != view) return;
                            long tNow = System.currentTimeMillis();
                            long elapsed = tNow - yukT0;
                            if (tNow >= deadline) {
                                deliver(id, url, href, html, text, true, mediaRequests, requestLog, callback);
                                return;
                            }
                            if (elapsed > 1200) {
                                if (isHardBlock(html)) {
                                    triggerFallback();
                                    return;
                                }
                                if (!isChallenge(html) || elapsed > 4000) {
                                    fetchStarted = true;
                                    fetchStartMs = System.currentTimeMillis();
                                    String fetchJs =
                                        "window.__cpInPageFetchDone=false;window.__cpInPageFetchRes=null;"
                                            + "(async function(){try{var c=new AbortController();"
                                            + "var t=setTimeout(function(){c.abort();},7000);"
                                            + "var r=await fetch(" + JSONObject.quote(url) + ",{credentials:'include',"
                                            + "headers:{Accept:'text/html,application/xhtml+xml,*/*'},signal:c.signal});"
                                            + "clearTimeout(t);var tx=await r.text();"
                                            + "window.__cpInPageFetchRes={ok:r.ok,status:r.status,text:tx};}"
                                            + "catch(e){window.__cpInPageFetchRes={ok:false,status:0,text:''};}"
                                            + "finally{window.__cpInPageFetchDone=true;}})();";
                                    try {
                                        view.evaluateJavascript(fetchJs, null);
                                        main.postDelayed(pollTask, 250);
                                    } catch (Throwable error) {
                                        triggerFallback();
                                    }
                                    return;
                                }
                            }
                            main.postDelayed(pollTask, 400);
                        }
                    });
                    return;
                }

                // 3.5 sn sonra ve en fazla 3 kez: oynatici/Onay dugmelerini tikla,
                // CF Turnstile varsa gercek dokunus gonder (media isteklerini baslatir).
                if (mediaRequests.size() != sonMedyaAdet) { sonMedyaAdet = mediaRequests.size(); sonMedyaT = nowMs; }
                if (nudges < 3 && nowMs - yukT0 > 2500 && nowMs - sonNudge > 3000) {
                    nudges++; sonNudge = nowMs;
                    try {
                        view.evaluateJavascript(NUDGE_JS, raw -> {
                            try {
                                JSONObject sar = new JSONObject("{\"v\":" + raw + "}");
                                JSONObject j = new JSONObject(sar.getString("v"));
                                JSONObject w = j.optJSONObject("w");
                                if (w != null) tapWidget(view, w.getDouble("x"), w.getDouble("y"));
                            } catch (Throwable ignored) {}
                        });
                    } catch (Throwable ignored) {}
                }
                readSnapshot(view, new SnapshotListener() {
                    @Override
                    public void onSnapshot(String href, String html, String text, String knAdres) {
                        if (webView != view) return;
                        String trimmedText = text == null ? "" : text.trim();
                        boolean isJsonBody = trimmedText.length() > 2
                            && (trimmedText.startsWith("{") || trimmedText.startsWith("["));
                        boolean ready = html != null && (html.length() > 1500 || isJsonBody) && !isChallenge(html);
                        String deliverHtml = html;
                        if (isHttpUrl(knAdres)) {
                            addKnAdresMedia(knAdres, mediaRequests);
                            deliverHtml = prependKnMeta(html, knAdres);
                        }
                        // PREROLL tuzağı (ölçülen 2026-10-18): oynatici önce reklam
                        // mp4'ü çeker; tek istekle erken teslim reklamı yayın yapar.
                        // HLS/master isteği geldiyse veya >=2 istek veya tek istek
                        // 2.5 sn sabit kaldıysa veya HTML hazırsa ve 7.5 sn geçtiyse teslim et.
                        int adet = mediaRequests.size();
                        boolean hasHls = false;
                        synchronized (mediaRequests) {
                            for (JSONObject mr : mediaRequests) {
                                String mu = mr.optString("url", "");
                                if (mu.matches("(?i).*(\\.m3u8|/master\\.txt|/txt/master|/playlist\\.txt)([?#].*)?$")) {
                                    hasHls = true;
                                    break;
                                }
                            }
                        }
                        long elapsed = System.currentTimeMillis() - yukT0;
                        boolean medyaOlgun = hasHls
                            || adet >= 2
                            || (adet == 1 && sonMedyaT > 0 && System.currentTimeMillis() - sonMedyaT > 2500)
                            || (ready && elapsed > 5500);
                        if ((isHardBlock(html) && elapsed > 1500)
                            || (ready && (!media || medyaOlgun))
                            || System.currentTimeMillis() >= deadline) {
                            deliver(id, url, href, deliverHtml, text, !ready || isHardBlock(html), mediaRequests, requestLog, callback);
                            return;
                        }
                        main.postDelayed(pollTask, 500);
                    }
                });
            }
        };

        try {
            if (startInPageFetch) {
                Map<String, String> originHeaders = new HashMap<String, String>();
                originHeaders.put("Accept-Language", "tr-TR,tr;q=0.9,en;q=0.8");
                view.loadUrl(originRoot, originHeaders);
            } else {
                view.loadUrl(url, headers);
            }
        } catch (Throwable error) {
            deliver(id, url, "", "", "", true, mediaRequests, requestLog, callback);
            return;
        }
        main.postDelayed(pollTask, 900);
    }

    private void readSnapshot(final WebView view, final SnapshotListener listener) {
        try {
            view.evaluateJavascript(READ_JS, new android.webkit.ValueCallback<String>() {
                @Override
                public void onReceiveValue(String raw) {
                    String href = "";
                    String html = "";
                    String text = "";
                    String knAdres = "";
                    try {
                        if (raw != null && raw.length() > 2 && raw.charAt(0) == '{') {
                            JSONObject data = new JSONObject(raw);
                            href = data.optString("href", "");
                            html = data.optString("html", "");
                            text = data.optString("text", "");
                            knAdres = data.optString("knAdres", "");
                        }
                    } catch (Throwable ignored) {}
                    listener.onSnapshot(href, html, text, knAdres);
                }
            });
        } catch (Throwable error) {
            listener.onSnapshot("", "", "", "");
        }
    }

    private static boolean isEmbedOriginFetchTarget(String url) {
        if (url == null || url.isEmpty()) return false;
        try {
            java.net.URL parsed = new java.net.URL(url);
            String host = parsed.getHost();
            if (host == null || host.isEmpty()) return false;
            String lowHost = host.toLowerCase(java.util.Locale.ROOT);
            if ("filmmakinesi.to".equals(lowHost) || "www.filmmakinesi.to".equals(lowHost)) {
                return false;
            }
            return url.matches("(?i).*(\\.mobi/video/embed/|closeload\\.|rapid\\.|/embed-|/video/embed/|/rplayer/).*");
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static String buildOriginRoot(String url) {
        if (url == null || url.isEmpty()) return null;
        try {
            java.net.URL parsed = new java.net.URL(url);
            String scheme = parsed.getProtocol();
            String host = parsed.getHost();
            if (scheme == null || host == null || host.isEmpty()) return null;
            String lowScheme = scheme.toLowerCase(java.util.Locale.ROOT);
            if (!"http".equals(lowScheme) && !"https".equals(lowScheme)) return null;
            int port = parsed.getPort();
            return lowScheme + "://" + host + (port > 0 ? ":" + port : "") + "/";
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static boolean isHttpUrl(String value) {
        return value != null && value.matches("(?i)^https?://.+");
    }

    private static String decodeJsString(String raw) {
        if (raw == null || raw.isEmpty() || "null".equals(raw)) return "";
        try {
            return new JSONObject("{\"v\":" + raw + "}").optString("v", "");
        } catch (Throwable ignored) {
            return "";
        }
    }

    private static String prependKnMeta(String html, String knAdres) {
        if (!isHttpUrl(knAdres)) return html == null ? "" : html;
        String safeHtml = html == null ? "" : html;
        if (safeHtml.startsWith("<meta name=\"cp-kn-adres\"")) return safeHtml;
        String meta = "<meta name=\"cp-kn-adres\" content=\"" + knAdres.replace("\"", "&quot;") + "\">\n";
        return meta + safeHtml;
    }

    private static void addKnAdresMedia(String knAdres, List<JSONObject> mediaRequests) {
        if (!isHttpUrl(knAdres) || mediaRequests == null) return;
        try {
            synchronized (mediaRequests) {
                for (JSONObject existing : mediaRequests) {
                    if (knAdres.equals(existing.optString("url", ""))) return;
                }
                if (mediaRequests.size() < 32) {
                    JSONObject item = new JSONObject();
                    item.put("url", knAdres);
                    item.put("headers", new JSONObject());
                    mediaRequests.add(item);
                }
            }
        } catch (Throwable ignored) {}
    }

    /**
     * CF Turnstile kutusuna gercek dokunus: JS'in iframe icine erisimi yok, ama
     * widget koordinati parent'tan okunabiliyor. WebView dogrudan dispatched
     * olaylari gorunmezken de isler (INVISIBLE layout'u korur, sadece cizmez).
     */
    private void tapWidget(final WebView view, final double cx, final double cy) {
        try {
            final float d = view.getResources().getDisplayMetrics().density;
            final float x = (float) (cx * d), y = (float) (cy * d);
            long t = SystemClock.uptimeMillis();
            MotionEvent down = MotionEvent.obtain(t, t, MotionEvent.ACTION_DOWN, x, y, 0);
            view.dispatchTouchEvent(down);
            down.recycle();
            main.postDelayed(() -> {
                if (webView != view) return;
                long t2 = SystemClock.uptimeMillis();
                MotionEvent up = MotionEvent.obtain(t2, t2, MotionEvent.ACTION_UP, x, y, 0);
                view.dispatchTouchEvent(up);
                up.recycle();
            }, 90);
        } catch (Throwable ignored) {}
    }

    private static boolean isHardBlock(String html) {
        if (html == null || html.isEmpty()) return false;
        String sample = html.length() > 8000 ? html.substring(0, 8000) : html;
        String low = sample.toLowerCase();
        return low.contains("attention required")
            || low.contains("you have been blocked")
            || low.contains("cf-error-details");
    }

    private static boolean isChallenge(String html) {
        if (html == null || html.isEmpty()) return true;
        String sample = html.length() > 8000 ? html.substring(0, 8000) : html;
        String low = sample.toLowerCase();
        return low.contains("just a moment")
            || low.contains("enable javascript and cookies")
            || (low.contains("challenge-platform") && (low.contains("just a moment") || low.contains("cf-chl")))
            || low.contains("attention required")
            || low.contains("cf-chl")
            || low.contains("do\u011frulama gerekiyor"); // olculen: dizipal interstisial'i (2026-10-18)
    }

    private void deliver(final String id, final String url, final String href, final String html,
                         final String text, boolean challenge, final List<JSONObject> mediaRequests,
                         final List<String> requestLog, final Callback callback) {
        String cookieHeader = "";
        try {
            cookieHeader = CookieManager.getInstance().getCookie(url);
        } catch (Throwable ignored) {}

        String payload = "{}";
        try {
            JSONObject result = new JSONObject();
            result.put("ok", html != null && html.length() > 0);
            result.put("url", url);
            result.put("finalUrl", (href == null || href.isEmpty()) ? url : href);
            result.put("html", html == null ? "" : html);
            result.put("text", text == null ? "" : text);
            result.put("cookies", cookieHeader == null ? "" : cookieHeader);
            result.put("challenge", challenge);
            synchronized (mediaRequests) { result.put("streams", new JSONArray(mediaRequests)); }
            // TEŞHİS (2026-10-18): sayfa akışının ne yaptığını ölçüm için.
            if (requestLog != null) synchronized (requestLog) { result.put("requests", new JSONArray(requestLog)); }
            payload = result.toString();
        } catch (Throwable ignored) {}

        callback.onResult(id, payload);
    }

    private String errorJson(Throwable error) {
        try {
            JSONObject result = new JSONObject();
            result.put("ok", false);
            result.put("challenge", true);
            result.put("html", "");
            result.put("text", "");
            result.put("cookies", "");
            result.put("error", error == null ? "bilinmeyen hata" : String.valueOf(error.getMessage()));
            return result.toString();
        } catch (Throwable ignored) {
            return "{\"ok\":false,\"challenge\":true,\"html\":\"\",\"text\":\"\",\"cookies\":\"\"}";
        }
    }

    void close() { main.post(() -> { jobs.clear(); finish(); }); }

    private void finish() {
        try {
            if (pollTask != null) main.removeCallbacks(pollTask);
        } catch (Throwable ignored) {}
        pollTask = null;
        try {
            if (holder != null && holder.getParent() instanceof ViewGroup) {
                ((ViewGroup) holder.getParent()).removeView(holder);
            }
        } catch (Throwable ignored) {}
        try {
            if (webView != null) {
                webView.stopLoading();
                webView.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) {
                        return true;
                    }
                });
                webView.destroy();
            }
        } catch (Throwable ignored) {}
        holder = null;
        webView = null;
    }

    private static boolean isSniffAdOrTracker(String candidate) {
        return candidate == null || candidate.matches(
            "(?i).*(/ads?/|preroll|vast|doubleclick\\.net|googlesyndication\\.com|google-analytics\\.com|googletagmanager\\.com|videosample|popads|popcash|exoclick|adsterra|histats\\.com|yandex\\.ru|taboola|outbrain|recaptcha|gstatic\\.com/recaptcha).*"
        );
    }

    private static boolean isSniffMediaUrl(String candidate) {
        if (candidate == null || !candidate.matches("(?i)^https?://.+")) return false;
        if (isSniffAdOrTracker(candidate)) return false;
        return candidate.matches("(?i).*\\.(m3u8|mpd|mp4|m4s)([?#].*)?$")
            || candidate.matches("(?i).*(/master\\.txt|/txt/master|/playlist\\.txt)([?#].*)?$");
    }

    private static String detectSniffFormat(String candidate) {
        if (candidate == null) return "m3u8";
        String low = candidate.toLowerCase(java.util.Locale.ROOT);
        if (low.matches(".*\\.mpd([?#].*)?$")) return "mpd";
        if (low.matches(".*\\.m4s([?#].*)?$")) return "m4s";
        if (low.matches(".*\\.mp4([?#].*)?$")) return "mp4";
        return "m3u8";
    }

    private void startSniff(final String id, final String url, final int timeoutMs,
                            final String userAgent, final String referer, final String headersJson,
                            final Callback callback) {
        finish();
        final java.util.concurrent.atomic.AtomicBoolean matched = new java.util.concurrent.atomic.AtomicBoolean(false);
        final String effectiveUa = (userAgent != null && !userAgent.isEmpty()) ? userAgent : CLEAN_UA;

        WebView view = new WebView(activity);
        view.setTag(id);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setUserAgentString(effectiveUa);
        settings.setDomStorageEnabled(true);
        settings.setLoadWithOverviewMode(false);
        settings.setUseWideViewPort(false);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);

        CookieManager cookies = CookieManager.getInstance();
        cookies.setAcceptCookie(true);
        cookies.setAcceptThirdPartyCookies(view, true);

        FrameLayout container = new FrameLayout(activity);
        container.setLayoutParams(new ViewGroup.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        container.setAlpha(0.01f);
        container.addView(view, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

        ViewGroup root = activity.findViewById(android.R.id.content);
        if (root == null) throw new IllegalStateException("icerik kaplamasi bulunamadi");
        root.addView(container, 0);
        webView = view;
        holder = container;

        view.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
                if (webView != v || matched.get()) return null;
                String candidate = request.getUrl() != null ? request.getUrl().toString() : "";
                if (isSniffMediaUrl(candidate) && matched.compareAndSet(false, true)) {
                    try {
                        JSONObject hdrs = new JSONObject();
                        Map<String, String> reqHdrs = request.getRequestHeaders();
                        if (reqHdrs != null) {
                            for (Map.Entry<String, String> e : reqHdrs.entrySet()) {
                                String k = e.getKey();
                                if (k == null) continue;
                                String lk = k.toLowerCase(java.util.Locale.ROOT);
                                if ("host".equals(lk) || "content-length".equals(lk) || "connection".equals(lk)) continue;
                                if (e.getValue() != null && !e.getValue().isEmpty()) {
                                    hdrs.put(k, e.getValue());
                                }
                            }
                        }
                        if (!hdrs.has("Referer") && !hdrs.has("referer")) {
                            hdrs.put("Referer", (referer != null && !referer.isEmpty()) ? referer : url);
                        }
                        if (!hdrs.has("User-Agent") && !hdrs.has("user-agent")) {
                            hdrs.put("User-Agent", effectiveUa);
                        }
                        if (!hdrs.has("Cookie") && !hdrs.has("cookie")) {
                            String ck = null;
                            try { ck = CookieManager.getInstance().getCookie(candidate); } catch (Throwable ignored) {}
                            if (ck == null || ck.isEmpty()) {
                                try { ck = CookieManager.getInstance().getCookie(url); } catch (Throwable ignored) {}
                            }
                            if (ck != null && !ck.isEmpty()) hdrs.put("Cookie", ck);
                        }
                        JSONObject res = new JSONObject();
                        res.put("ok", true);
                        res.put("streamUrl", candidate);
                        res.put("format", detectSniffFormat(candidate));
                        res.put("headers", hdrs);
                        res.put("embedUrl", url);
                        final String payload = res.toString();
                        main.post(() -> callback.onResult(id, payload));
                    } catch (Throwable err) {
                        main.post(() -> callback.onResult(id, errorJson(err)));
                    }
                }
                return super.shouldInterceptRequest(v, request);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                return false;
            }

            @Override
            public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail detail) {
                if (matched.compareAndSet(false, true)) {
                    main.post(() -> callback.onResult(id, "{\"ok\":false,\"error\":\"sniff-renderer-gone\"}"));
                } else {
                    close();
                }
                return true;
            }
        });

        final long deadline = System.currentTimeMillis() + timeoutMs;
        final Map<String, String> headers = new HashMap<String, String>();
        headers.put("Accept-Language", "tr-TR,tr;q=0.9,en;q=0.8");
        if (referer != null && !referer.isEmpty()) headers.put("Referer", referer);
        if (headersJson != null && !headersJson.isEmpty()) {
            try {
                JSONObject extra = new JSONObject(headersJson);
                java.util.Iterator<String> keys = extra.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    String lk = k.toLowerCase(java.util.Locale.ROOT);
                    if ("host".equals(lk) || "cookie".equals(lk) || "user-agent".equals(lk)
                        || "referer".equals(lk) || "content-length".equals(lk)) continue;
                    String val = extra.optString(k, "");
                    if (!val.isEmpty()) headers.put(k, val);
                }
            } catch (Throwable ignored) {}
        }

        pollTask = new Runnable() {
            private int nudges = 0;
            @Override
            public void run() {
                if (webView != view || matched.get()) return;
                if (System.currentTimeMillis() >= deadline) {
                    if (matched.compareAndSet(false, true)) {
                        callback.onResult(id, "{\"ok\":false,\"error\":\"sniff-timeout\"}");
                    }
                    return;
                }
                if (nudges < 2) {
                    nudges++;
                    try {
                        view.evaluateJavascript(NUDGE_JS, raw -> {
                            try {
                                JSONObject sar = new JSONObject("{\"v\":" + raw + "}");
                                JSONObject j = new JSONObject(sar.getString("v"));
                                JSONObject w = j.optJSONObject("w");
                                if (w != null) tapWidget(view, w.getDouble("x"), w.getDouble("y"));
                            } catch (Throwable ignored) {}
                        });
                    } catch (Throwable ignored) {}
                }
                main.postDelayed(this, 1200);
            }
        };

        try {
            view.loadUrl(url, headers);
        } catch (Throwable error) {
            if (matched.compareAndSet(false, true)) {
                callback.onResult(id, errorJson(error));
            }
            return;
        }
        main.postDelayed(pollTask, 1200);
    }
}