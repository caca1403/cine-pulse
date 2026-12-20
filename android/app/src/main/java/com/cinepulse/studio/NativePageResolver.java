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
            + "if(t.length>0&&t.length<42&&/^(onayla|onay|do\\u011frula|dogrula|oynat|dene|sunucu\\s?\\d*)$/.test(t)){el.click();n++;}"
            + "var inNav=el.closest&&el.closest('header,nav,footer,aside,.navbar,.menu,.menu-item,.sidebar');"
            + "var href=(el.getAttribute('href')||'').trim();"
            + "var isCatLink=el.tagName==='A'&&href&&href!=='#'&&!/^javascript:/i.test(href)&&!el.getAttribute('data-video')&&!el.getAttribute('data-video_url')&&!el.getAttribute('data-embed');"
            + "if(!window.__cpDubClicked&&!inNav&&!isCatLink&&t.length>0&&t.length<42&&/(t[u\\u00fc]rk[c\\u00e7]e\\s*dublaj|\\btr\\s*dublaj\\b|^dublaj$|\\u00e7ift\\s*ses|cift\\s*ses|\\bdual\\b)/.test(t)&&!/altyaz|fragman|trailer/.test(t)){window.__cpDubClicked=true;try{el.click();n++;}catch(_){}}}"
            + "var vbtns=document.querySelectorAll('[data-video_url],[data-video],[data-embed],.video-parts a,.alternative-link[data-video],.alternative-link,#hdf-lang button,#hdf-lang a,[data-part-key*=\"dublaj\" i],[data-part-key=\"turkcedublaj\" i],[data-lang=\"tr\" i]');for(var v=0;v<vbtns.length&&n<10;v++){var vb=vbtns[v];var vu=(vb.getAttribute('data-video_url')||vb.getAttribute('data-embed')||'').toLowerCase();if(/youtube\\.com|youtu\\.be|vimeo/.test(vu))continue;var vt=((vb.innerText||'')+' '+(vb.getAttribute('data-part-key')||'')+' '+(vb.getAttribute('data-lang')||'')).toLowerCase();if(/dual|dublaj|\\btr\\b|close|rapid|vidmoly|fastplay|setplay/.test(vt)&&!/altyaz|fragman/.test(vt)){try{vb.click();n++;}catch(_){}break;}}"
            + "if(!window.__cpHdfcMounted&&location.hostname.indexOf('hdfilmcehennemi')!==-1){var va=document.querySelector('.video-alternatives');if(va){window.__cpHdfcMounted=true;try{var vids=[],seen={},hdrs=va.querySelectorAll('.language-tab .language-link'),panes=va.querySelectorAll('.alternative-tab'),pick=function(b){if(!b||b.closest&&b.closest('.d-none,[hidden]'))return;var cls=(b.className||'').trim();if(/\\s[a-z0-9]{5,8}$/i.test(cls)&&!/^(active|selected)$/i.test(cls.split(/\\s+/).pop()))return;var id=b.getAttribute('data-video');if(!id||id==='961439'||seen[id])return;var lb=(b.innerText||'').trim();if(/fragman|trailer/i.test(lb))return;seen[id]=true;vids.push({id:id,lb:lb,p:/close/i.test(lb)?0:/rapid/i.test(lb)?1:2});};for(var p=0;p<panes.length;p++){var ht=(hdrs[p]&&hdrs[p].innerText||'').toLowerCase();var ok=/dual|dublaj|\\btr\\b/.test(ht)||(!/altyaz/.test(ht)&&hdrs.length<=1);if(!ok)continue;var bs=panes[p].querySelectorAll('.alternative-link[data-video],button[data-video]');for(var k=0;k<bs.length;k++)pick(bs[k]);}if(!vids.length){var allb=va.querySelectorAll('.alternative-link[data-video],button[data-video]');for(var k2=0;k2<allb.length;k2++){var bt=(allb[k2].innerText||'').toLowerCase();if(!/altyaz|fragman/.test(bt))pick(allb[k2]);}}vids.sort(function(a,b){return a.p-b.p;});vids.slice(0,3).forEach(function(it){fetch('/video/'+it.id+'/',{credentials:'include',headers:{'X-Requested-With':'fetch'}}).then(function(r){return r.text();}).then(function(tx){var src='';try{var j=JSON.parse(tx);var h=(j&&j.data&&j.data.html)||j.html||'';var m=h.match(/data-src=[\"']([^\"']+)[\"']/i)||h.match(/src=[\"']([^\"']+)[\"']/i);if(m)src=m[1];}catch(_){}if(!src){var m2=tx.match(/(\\/__hdc\\/[a-z]\\/[A-Za-z0-9_-]+)/);if(m2)src=m2[1];}if(!src)return;if(src.indexOf('/')===0)src=location.origin+src;var ifr=document.createElement('iframe');ifr.src=src;ifr.setAttribute('data-cp-mount','1');ifr.style.cssText='width:320px;height:180px;border:0;';document.body.appendChild(ifr);n++;}).catch(function(){});});}catch(_){}}}"
            + "if(!window.__cpScrolled){window.__cpScrolled=true;try{window.scrollTo(0,280);}catch(_){}}"
            + "document.querySelectorAll('video').forEach(function(vd){try{vd.muted=true;}catch(_){}});"
            + "var ifs=document.querySelectorAll('iframe');var w=null;var emb='';for(var j=0;j<ifs.length;j++){var ds=ifs[j].getAttribute('data-src')||ifs[j].getAttribute('data-litespeed-src')||ifs[j].getAttribute('data-lazy-src');if(ds&&/^https?:\\/\\//i.test(ds)&&!/youtube\\.com|youtu\\.be|vimeo|google|facebook|doubleclick/i.test(ds)&&(!ifs[j].src||ifs[j].src==='about:blank'))ifs[j].src=ds;var cs=(ifs[j].src||ds||'');var csl=cs.toLowerCase();if(/^https?:\\/\\//i.test(cs)&&!/youtube|youtu\\.be|vimeo|google|facebook|doubleclick|cloudflare|disqus|twitter|instagram/.test(csl)){if(!emb)emb=cs;if(!w){var ib=ifs[j].getBoundingClientRect();if(ib.width>=200&&ib.height>=120&&ib.top>=0&&ib.top<1200)w={x:ib.left+ib.width/2,y:ib.top+ib.height/2};}}}"
            + "if(!emb){var ve=document.querySelector('[data-video_url],[data-embed]');if(ve){var eu=ve.getAttribute('data-video_url')||ve.getAttribute('data-embed')||'';if(/^https?:\\/\\//i.test(eu)&&!/youtube|youtu\\.be|vimeo/i.test(eu))emb=eu;}}"
            + "try{if(typeof jwplayer==='function'&&jwplayer().play)jwplayer().play(true);}catch(_){}"
            + "document.querySelectorAll('video').forEach(function(vd){try{vd.muted=true;vd.play&&vd.play().catch&&vd.play().catch(function(){});}catch(_){}});"
            + "var sels=document.querySelectorAll('[onclick*=startPlayer],[aria-label*=Oynat],[aria-label*=Play],[class*=play-btn],[class*=playButton],[class*=play_btn],.vjs-big-play-button,.plyr__control--overlaid,.jw-icon-display,#playBtn,.play-button,#play,[data-dil=\"0\"]');for(var i=0;i<sels.length&&n<8;i++){try{sels[i].click();n++;}catch(_){}}"
            + "var f=document.querySelector('.cf-turnstile iframe,iframe[src*=\"challenges.cloudflare.com\"]');"
            + "if(f){var b=f.getBoundingClientRect();if(b.width>0&&b.height>0)w={x:b.left+b.width/2,y:b.top+b.height/2};}"
            + "var nf=/\\b404\\b|sayfa bulunamad|not found/i.test(document.title||'');"
            + "return JSON.stringify({n:n,w:w,nf:nf,emb:emb});}catch(e){return '{\"n\":-1,\"w\":null,\"nf\":false,\"emb\":\"\"}'}})()";

    private static final String CLEAN_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
    private final MainActivity activity;
    private final Handler main = new Handler(Looper.getMainLooper());

    private final ArrayDeque<Runnable> jobs = new ArrayDeque<>();
    private boolean busy = false;
    private volatile WebView webView;
    private ViewGroup holder;
    private Runnable pollTask;

    // Dedicated parallel slot for Pulse Prime (hdfilmcehennemi) so it NEVER waits behind other scrapers
    private volatile WebView hdfcWebView;
    private ViewGroup hdfcHolder;
    private Runnable hdfcPollTask;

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
        final boolean isHdfcPriority = url != null
            && url.toLowerCase(java.util.Locale.ROOT).contains("hdfilmcehennemi");
        final long queuedDeadline = System.currentTimeMillis() + (timeoutMs <= 0 ? 15000 : timeoutMs);
        if (isHdfcPriority) {
            main.post(() -> {
                Callback done = (requestId, json) -> {
                    callback.onResult(requestId, json);
                    main.post(this::finishHdfc);
                };
                final long remaining = queuedDeadline - System.currentTimeMillis();
                if (remaining < 1000) { done.onResult(id, "{\"ok\":false,\"error\":\"sniff-queue-timeout\"}"); return; }
                try { startSniff(id, url, (int) remaining, userAgent, referer, headersJson, true, done); }
                catch (Throwable error) { done.onResult(id, errorJson(error)); }
            });
            return;
        }
        main.post(() -> {
            jobs.add(() -> {
                Callback done = (requestId, json) -> {
                    callback.onResult(requestId, json);
                    main.post(() -> { finish(); busy = false; drain(); });
                };
                final long remaining = queuedDeadline - System.currentTimeMillis();
                if (remaining < 1000) { done.onResult(id, "{\"ok\":false,\"error\":\"sniff-queue-timeout\"}"); return; }
                try { startSniff(id, url, (int) remaining, userAgent, referer, headersJson, false, done); }
                catch (Throwable error) { done.onResult(id, errorJson(error)); }
            });
            drain();
        });
    }

    void searchPages(final String id, final String query, final int maxHosts, final int timeoutMs,
                     final Callback callback) {
        final long queuedDeadline = System.currentTimeMillis() + (timeoutMs <= 0 ? 12000 : timeoutMs);
        main.post(() -> {
            jobs.add(() -> {
                Callback done = (requestId, json) -> {
                    callback.onResult(requestId, json);
                    main.post(() -> { finish(); busy = false; drain(); });
                };
                final long remaining = queuedDeadline - System.currentTimeMillis();
                if (remaining < 1500) { done.onResult(id, "{\"ok\":false,\"results\":[],\"error\":\"search-queue-timeout\"}"); return; }
                try { startSearchPages(id, query, maxHosts <= 0 ? 6 : maxHosts, (int) remaining, done); }
                catch (Throwable error) { done.onResult(id, "{\"ok\":false,\"results\":[],\"error\":\"search-err\"}"); }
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
                WebResourceResponse dohResp = NativeMediaGateway.dohInterceptIfPoisoned(request);
                if (dohResp != null) return dohResp;
                WebResourceResponse yanit = super.shouldInterceptRequest(v, request);
                return yanit;
            }

            @Override
            public void onPageStarted(WebView v, String pageUrl, android.graphics.Bitmap favicon) {
            }

            @Override
            public void onPageFinished(WebView v, String pageUrl) {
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

    void close() { main.post(() -> { jobs.clear(); finish(); finishHdfc(); }); }

    private void finishHdfc() {
        try {
            if (hdfcPollTask != null) main.removeCallbacks(hdfcPollTask);
        } catch (Throwable ignored) {}
        hdfcPollTask = null;
        try {
            if (hdfcHolder != null && hdfcHolder.getParent() instanceof ViewGroup) {
                ((ViewGroup) hdfcHolder.getParent()).removeView(hdfcHolder);
            }
        } catch (Throwable ignored) {}
        try {
            if (hdfcWebView != null) {
                hdfcWebView.stopLoading();
                hdfcWebView.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean onRenderProcessGone(WebView v, android.webkit.RenderProcessGoneDetail d) {
                        return true;
                    }
                });
                hdfcWebView.destroy();
            }
        } catch (Throwable ignored) {}
        hdfcHolder = null;
        hdfcWebView = null;
    }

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
        if (candidate.matches("(?i).*(/sublist_[^/]*\\.txt|/chunklist[^/]*\\.m3u8)([?#].*)?$")) return false;
        return candidate.matches("(?i).*\\.(m3u8|mpd|mp4|m4s)([?#].*)?$")
            || candidate.matches("(?i).*(/master\\.txt|/txt/master|/playlist\\.txt|/manifest\\.php|/master([?#].*)?$)([?#].*)?$");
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
                            final boolean dedicatedHdfcSlot, final Callback callback) {
        if (dedicatedHdfcSlot) finishHdfc(); else finish();
        final java.util.concurrent.atomic.AtomicBoolean matched = new java.util.concurrent.atomic.AtomicBoolean(false);
        final List<JSONObject> collectedStreams = Collections.synchronizedList(new ArrayList<JSONObject>());
        final java.util.Set<String> seenStreamUrls = Collections.synchronizedSet(new java.util.HashSet<String>());
        final long sniffStartAt = System.currentTimeMillis();
        final String[] latestPageUrl = new String[] { url == null ? "" : url };
        int parsedSeason = 0;
        int parsedEpisode = 0;
        int parsedYear = 0;
        int parsedMaxMatches = 1;
        String parsedSearchQJson = "";
        final Map<String, String> parsedExtraHeaders = new HashMap<String, String>();
        if (headersJson != null && !headersJson.isEmpty()) {
            try {
                JSONObject extra = new JSONObject(headersJson);
                parsedSeason = extra.optInt("X-Cp-Season", 0);
                parsedEpisode = extra.optInt("X-Cp-Episode", 0);
                parsedYear = extra.optInt("X-Cp-Year", 0);
                parsedMaxMatches = Math.max(1, Math.min(4, extra.optInt("X-Cp-Max-Matches", 1)));
                parsedSearchQJson = extra.optString("X-Cp-Search-Q", "");
                java.util.Iterator<String> keys = extra.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    String lk = k.toLowerCase(java.util.Locale.ROOT);
                    if ("host".equals(lk) || "cookie".equals(lk) || "user-agent".equals(lk)
                        || "referer".equals(lk) || "content-length".equals(lk)
                        || "x-cp-season".equals(lk) || "x-cp-episode".equals(lk)
                        || "x-cp-dublaj".equals(lk) || "x-cp-max-matches".equals(lk)
                        || "x-cp-search-q".equals(lk) || "x-cp-year".equals(lk)) continue;
                    String val = extra.optString(k, "");
                    if (!val.isEmpty()) parsedExtraHeaders.put(k, val);
                }
            } catch (Throwable ignored) {}
        }
        final int targetMaxMatches = parsedMaxMatches;
        final int targetSeason = parsedSeason;
        final int targetEpisode = parsedEpisode;
        final String epGuardRegex = (targetSeason > 0 && targetEpisode > 0)
            ? "(?i).*(?:sezon[-_./]?0?" + targetSeason + "[-_./]+bolum[-_./]?0?" + targetEpisode
              + "|0?" + targetSeason + "[-_.]?sezon[-_.]?0?" + targetEpisode + "[-_.]?bolum|s0?" + targetSeason + "e0?" + targetEpisode + ")(?:[^0-9].*|$)"
            : null;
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
        settings.setMediaPlaybackRequiresUserGesture(false);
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
        if (dedicatedHdfcSlot) {
            hdfcWebView = view;
            hdfcHolder = container;
        } else {
            webView = view;
            holder = container;
        }

        final Runnable emitCollected = () -> {
            if (!matched.compareAndSet(false, true)) return;
            try {
                List<JSONObject> snap;
                synchronized (collectedStreams) {
                    snap = new ArrayList<JSONObject>(collectedStreams);
                }
                if (snap.isEmpty()) {
                    callback.onResult(id, "{\"ok\":false,\"error\":\"sniff-empty\"}");
                    return;
                }
                JSONObject first = snap.get(0);
                JSONObject res = new JSONObject(first.toString());
                res.put("ok", true);
                if (snap.size() > 1) {
                    JSONArray arr = new JSONArray();
                    for (JSONObject s : snap) arr.put(s);
                    res.put("streams", arr);
                }
                android.util.Log.i("CP-HDFC", "EMIT count=" + snap.size() + " first=" + first.optString("streamUrl", ""));
                callback.onResult(id, res.toString());
            } catch (Throwable err) {
                callback.onResult(id, errorJson(err));
            }
        };

        view.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest request) {
                WebView activeView = dedicatedHdfcSlot ? hdfcWebView : webView;
                if (activeView != v || matched.get()) return null;
                String candidate = request.getUrl() != null ? request.getUrl().toString() : "";
                if (isSniffAdOrTracker(candidate)) {
                    return new WebResourceResponse("text/plain", "utf-8", new java.io.ByteArrayInputStream(new byte[0]));
                }
                if (isSniffMediaUrl(candidate)) {
                    if (epGuardRegex != null) {
                        String curUrl = latestPageUrl[0];
                        if (curUrl != null && !curUrl.matches(epGuardRegex) && (System.currentTimeMillis() - sniffStartAt) < 2200L) {
                            WebResourceResponse dohResp = NativeMediaGateway.dohInterceptIfPoisoned(request);
                            if (dohResp != null) return dohResp;
                            return super.shouldInterceptRequest(v, request);
                        }
                    }
                    if (!seenStreamUrls.add(candidate)) return super.shouldInterceptRequest(v, request);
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
                        JSONObject item = new JSONObject();
                        item.put("streamUrl", candidate);
                        item.put("format", detectSniffFormat(candidate));
                        item.put("headers", hdrs);
                        item.put("embedUrl", url);
                        String curFinal = latestPageUrl[0];
                        if (curFinal != null && !curFinal.isEmpty()) item.put("finalUrl", curFinal);
                        int count;
                        synchronized (collectedStreams) {
                            collectedStreams.add(item);
                            count = collectedStreams.size();
                        }
                        android.util.Log.i("CP-HDFC", "MATCH #" + count + "/" + targetMaxMatches + " " + candidate);
                        if (count >= targetMaxMatches) {
                            main.post(emitCollected);
                        } else if (count == 1) {
                            main.postDelayed(emitCollected, 2800L);
                        }
                    } catch (Throwable err) {
                        if (matched.compareAndSet(false, true)) {
                            main.post(() -> callback.onResult(id, errorJson(err)));
                        }
                    }
                }
                WebResourceResponse dohResp = NativeMediaGateway.dohInterceptIfPoisoned(request);
                if (dohResp != null) return dohResp;
                return super.shouldInterceptRequest(v, request);
            }

            @Override
            public void onPageStarted(WebView v, String pageUrl, android.graphics.Bitmap favicon) {
                if (pageUrl != null && pageUrl.startsWith("http")) latestPageUrl[0] = pageUrl;
            }

            @Override
            public void onPageFinished(WebView v, String pageUrl) {
                if (pageUrl != null && pageUrl.startsWith("http")) latestPageUrl[0] = pageUrl;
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
                    if (dedicatedHdfcSlot) main.post(NativePageResolver.this::finishHdfc); else close();
                }
                return true;
            }
        });

        final long deadline = System.currentTimeMillis() + timeoutMs;
        final Map<String, String> headers = new HashMap<String, String>();
        headers.put("Accept-Language", "tr-TR,tr;q=0.9,en;q=0.8");
        if (referer != null && !referer.isEmpty()) headers.put("Referer", referer);
        headers.putAll(parsedExtraHeaders);
        final String epJumpJs = (targetSeason > 0 && targetEpisode > 0)
            ? "(function(){try{if(window.__cpEpJumped)return;"
              + "var u=String(location.href||'').toLowerCase();"
              + "var epRe=/(?:sezon[-_./]?0?" + targetSeason + "[-_./]+bolum[-_./]?0?" + targetEpisode
              + "|0?" + targetSeason + "[-_.]?sezon[-_.]?0?" + targetEpisode + "[-_.]?bolum|s0?" + targetSeason + "e0?" + targetEpisode + ")(?:[^0-9]|$)/i;"
              + "if(epRe.test(u))return;"
              + "var ls=Array.from(document.querySelectorAll('a[href]'));"
              + "for(var i=0;i<ls.length;i++){var h=String(ls[i].href||'');if(!/^https?:\\/\\//i.test(h))continue;"
              + "var t=(ls[i].innerText||'').trim();"
              + "if(epRe.test(h.toLowerCase())||new RegExp('(?:^|\\\\D)" + targetSeason + "\\\\.?\\\\s*sezon\\\\s*" + targetEpisode + "\\\\.?\\\\s*b[o\\u00f6]l[u\\u00fc]m','i').test(t)){window.__cpEpJumped=true;location.href=h;return;}}"
              + "if(!window.__cpSeasonTabClicked){var sb=Array.from(document.querySelectorAll('button,a,li,span,[data-season]'));for(var j=0;j<sb.length;j++){var el=sb[j];var st=(el.innerText||'').trim();if(el.getAttribute('data-season')==='" + targetSeason + "'||new RegExp('^(?:" + targetSeason + "\\\\.?\\\\s*sezon|sezon\\\\s*" + targetSeason + ")$','i').test(st)){window.__cpSeasonTabClicked=true;try{el.click();}catch(_){}return;}}}"
              + "}catch(_){}})()"
            : "";
        final String hdfcRecoverJs = (!parsedSearchQJson.isEmpty() && parsedSearchQJson.startsWith("["))
            ? "(async function(){try{"
              + "if(window.__cpHdfcRecovered)return 'skip';"
              + "var host=String(location.hostname||'').toLowerCase();"
              + "if(host.indexOf('hdfilmcehennemi')===-1)return 'no-host';"
              + "if(/just a moment|bir dakika|checking your browser|attention required/i.test(document.title||'')||document.getElementById('challenge-running'))return 'cf';"
              + "var is404=/\\b404\\b|sayfa bulunamad|not found|arad[\\u0131i][\\u011fg][\\u0131i]n[\\u0131i]z sayfa/i.test((document.title||'')+' '+((document.querySelector('h1')&&document.querySelector('h1').innerText)||''));"
              + "if(!is404&&String(location.pathname||'/')!=='/')return 'ok';"
              + "window.__cpHdfcRecovered=true;"
              + "var rawQs=" + parsedSearchQJson + ";var queries=[];"
              + "for(var rqi=0;rqi<rawQs.length;rqi++){var rq=String(rawQs[rqi]||'').trim();if(rq&&queries.indexOf(rq)===-1)queries.push(rq);var rqc=rq.replace(/[:!?;,\\u2013\\u2014-]+/g,' ').replace(/\\s+/g,' ').trim();if(rqc&&rqc!==rq&&!/^tt\\d+$/i.test(rqc)&&queries.indexOf(rqc)===-1)queries.push(rqc);}"
              + "var isTv=" + (targetSeason > 0 && targetEpisode > 0 ? "true" : "false") + ";"
              + "var targetYear=" + parsedYear + ";"
              + "var s=" + Math.max(1, targetSeason) + ";var e=" + Math.max(1, targetEpisode) + ";"
              + "var norm=function(t){return String(t||'').toLowerCase().replace(/\\(\\s*(?:19|20)\\d{2}\\s*\\)/g,' ').replace(/[\\u00e7]/g,'c').replace(/[\\u011f]/g,'g').replace(/[\\u0131\\u0130]/g,'i').replace(/[\\u00f6]/g,'o').replace(/[\\u015f]/g,'s').replace(/[\\u00fc]/g,'u').replace(/[^a-z0-9]+/g,' ').replace(/\\s+/g,' ').trim();};"
              + "var cleanTail=function(t){return String(t||'').replace(/\\b(?:turkce|dublaj|altyazili|full|hd|izle|film|dizi|1080p|720p|4k|fragman)\\b/gi,' ').replace(/\\s+/g,' ').trim();};"
              + "var dice=function(a,b){var wa=a.split(' ').filter(Boolean);var wb=b.split(' ').filter(Boolean);if(!wa.length||!wb.length)return 0;var sa={};for(var x=0;x<wa.length;x++)sa[wa[x]]=1;var hit=0;for(var y=0;y<wb.length;y++)if(sa[wb[y]])hit++;return (2*hit)/(wa.length+wb.length);};"
              + "var containsAll=function(nd,hy){var wn=nd.split(' ').filter(Boolean);if(wn.length<2)return false;var sh={};var wh=hy.split(' ').filter(Boolean);for(var x=0;x<wh.length;x++)sh[wh[x]]=1;for(var y=0;y<wn.length;y++)if(!sh[wn[y]])return false;return true;};"
              + "var normQs=queries.filter(function(q){return !/^tt\\d+$/i.test(q);}).map(norm).filter(Boolean);"
              + "var imdbQ=queries.find(function(q){return /^tt\\d+$/i.test(q);})||'';"
              + "for(var qi=0;qi<queries.length;qi++){"
              + "var r=await fetch('/search/?q='+encodeURIComponent(queries[qi]),{headers:{'X-Requested-With':'fetch','Accept':'application/json'}});"
              + "if(!r||!r.ok)continue;var j=await r.json();var cards=Array.isArray(j&&j.results)?j.results:[];var bestHref='';var bestSc=-1;"
              + "for(var ci=0;ci<cards.length;ci++){var ham=String(cards[ci]||'');var hm=ham.match(/href=[\"']([^\"']+)[\"']/i);if(!hm)continue;var href=hm[1];"
              + "var alt=(ham.match(/alt=[\"']([^\"']*)[\"']/i)||[])[1]||'';var h4=(ham.match(/class=[\"']title[\"'][^>]*>([\\s\\S]*?)<\\/h4>/i)||[])[1]||'';"
              + "var tur=((ham.match(/class=[\"']type[\"'][^>]*>([\\s\\S]*?)<\\/span>/i)||[])[1]||'').toLowerCase();"
              + "var cardIsTv=/dizi/.test(tur)||/\\/dizi\\//.test(href);if(isTv!==cardIsTv)continue;"
              + "var ym=ham.match(/\\b(19\\d{2}|20\\d{2})\\b/);var cy=ym?Number(ym[1]):0;var maxYd=isTv?12:2;if(targetYear&&cy&&Math.abs(targetYear-cy)>maxYd)continue;"
              + "var slugP=href.replace(/^https?:\\/\\/[^/]+/i,'').replace(/\\/+$/,'').split('/').filter(Boolean).pop()||'';slugP=slugP.replace(/-(?:izle|hd\\d*)$/i,'').replace(/-/g,' ');"
              + "var plain=(h4+' - '+alt).replace(/<[^>]+>/g,' ');var segs=plain.split(/\\s[-:|]\\s/).concat([h4.replace(/<[^>]+>/g,''),alt,slugP]).map(norm).filter(Boolean);"
              + "var sc=(imdbQ&&ham.indexOf(imdbQ)!==-1?300:0);var titleOk=false;"
              + "for(var k=0;k<normQs.length;k++){var nq=normQs[k];for(var si=0;si<segs.length;si++){if(!segs[si])continue;var sv=[segs[si],cleanTail(segs[si])].filter(Boolean);for(var vi=0;vi<sv.length;vi++){if(sv[vi]===nq){sc=Math.max(sc,150+(imdbQ&&ham.indexOf(imdbQ)!==-1?300:0));titleOk=true;}else if(containsAll(nq,sv[vi])){sc=Math.max(sc,130+(imdbQ&&ham.indexOf(imdbQ)!==-1?300:0));titleOk=true;}else{var dc=dice(sv[vi],nq);if(dc>=0.75){sc=Math.max(sc,Math.round(dc*120)+(imdbQ&&ham.indexOf(imdbQ)!==-1?300:0));titleOk=true;}}}}}"
              + "if(!titleOk&&!(imdbQ&&ham.indexOf(imdbQ)!==-1))continue;"
              + "if(/dublaj|dual/i.test(ham))sc+=20;if(sc>bestSc&&sc>=93){bestSc=sc;bestHref=href;}}"
              + "if(bestHref){var dest=bestHref.indexOf('http')===0?bestHref:(location.origin+(bestHref.charAt(0)==='/'?'':'/')+bestHref);"
              + "if(isTv&&!/\\/sezon-\\d+\\/bolum-\\d+/i.test(dest))dest=dest.replace(/\\/+$/,'')+'/sezon-'+s+'/bolum-'+e+'/';"
              + "location.href=dest;return 'nav';}}return 'miss';}catch(_){return 'err';}})()"
            : "";
        final boolean[] hdfcRecoveryTried = new boolean[] { false };

        final Runnable sniffPoll = new Runnable() {
            private int nudges = 0;
            @Override
            public void run() {
                WebView activeView = dedicatedHdfcSlot ? hdfcWebView : webView;
                if (activeView != view || matched.get()) return;
                if (System.currentTimeMillis() >= deadline) {
                    if (!collectedStreams.isEmpty()) {
                        emitCollected.run();
                        return;
                    }
                    if (matched.compareAndSet(false, true)) {
                        android.util.Log.w("CP-HDFC", "TIMEOUT url=" + latestPageUrl[0]);
                        callback.onResult(id, "{\"ok\":false,\"error\":\"sniff-timeout\"}");
                    }
                    return;
                }
                if (hdfcRecoverJs != null && !hdfcRecoverJs.isEmpty() && (dedicatedHdfcSlot || nudges >= 1)) {
                    String curPg = latestPageUrl[0] != null ? latestPageUrl[0].toLowerCase(java.util.Locale.ROOT) : "";
                    if (curPg.contains("hdfilmcehennemi") && !hdfcRecoveryTried[0]) {
                        view.evaluateJavascript(
                            "(function(){return window.__cpHdfcRecovered?'done':(location.hostname.indexOf('hdfilmcehennemi')!==-1&&!/just a moment|bir dakika|checking your browser/i.test(document.title||'')?'ready':'wait');})()",
                            st -> {
                                if (st != null && st.contains("done")) {
                                    hdfcRecoveryTried[0] = true;
                                } else if (st != null && st.contains("ready")) {
                                    hdfcRecoveryTried[0] = true;
                                    android.util.Log.i("CP-HDFC", "run hdfcRecoverJs on " + latestPageUrl[0]);
                                    view.evaluateJavascript(hdfcRecoverJs, null);
                                }
                            });
                    }
                }
                int maxNudges = dedicatedHdfcSlot ? 28 : 14;
                if (nudges < maxNudges) {
                    nudges++;
                    try {
                        if (epJumpJs != null && !epJumpJs.isEmpty()) {
                            view.evaluateJavascript(epJumpJs, null);
                        }
                        view.evaluateJavascript(NUDGE_JS, raw -> {
                            try {
                                JSONObject sar = new JSONObject("{\"v\":" + raw + "}");
                                JSONObject j = new JSONObject(sar.getString("v"));
                                if (j.optBoolean("nf", false)) {
                                    if (!hdfcRecoveryTried[0] && hdfcRecoverJs != null && !hdfcRecoverJs.isEmpty()) {
                                        hdfcRecoveryTried[0] = true;
                                        view.evaluateJavascript(hdfcRecoverJs, null);
                                        return;
                                    }
                                    if (matched.compareAndSet(false, true)) {
                                        callback.onResult(id, "{\"ok\":false,\"error\":\"sniff-404\"}");
                                    }
                                    return;
                                }
                                JSONObject w = j.optJSONObject("w");
                                if (w != null) tapWidget(view, w.getDouble("x"), w.getDouble("y"));
                            } catch (Throwable ignored) {}
                        });
                    } catch (Throwable ignored) {}
                }
                main.postDelayed(this, dedicatedHdfcSlot ? 550L : 1600L);
            }
        };
        if (dedicatedHdfcSlot) hdfcPollTask = sniffPoll; else pollTask = sniffPoll;

        android.util.Log.i("CP-HDFC", "startSniff dedicated=" + dedicatedHdfcSlot + " max=" + targetMaxMatches + " url=" + url + " q=" + parsedSearchQJson + " s=" + targetSeason + " e=" + targetEpisode);
        try {
            view.loadUrl(url, headers);
        } catch (Throwable error) {
            if (matched.compareAndSet(false, true)) {
                callback.onResult(id, errorJson(error));
            }
            return;
        }
        main.postDelayed(sniffPoll, dedicatedHdfcSlot ? 300L : 450L);
    }

    private void startSearchPages(final String id, final String query, final int maxHosts,
                                  final int timeoutMs, final Callback callback) {
        finish();
        final java.util.concurrent.atomic.AtomicBoolean settled = new java.util.concurrent.atomic.AtomicBoolean(false);
        WebView view = new WebView(activity);
        view.setTag(id);
        WebSettings settings = view.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setUserAgentString(CLEAN_UA);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(true);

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

        final String extractJs =
            "(function(){try{"
            + "if(/showcaptcha|\\/captcha/i.test(location.href))return JSON.stringify({captcha:true,results:[]});"
            + "var dec=function(h){try{var u=new URL(h);var p=u.searchParams.get('u');if(p&&p.indexOf('a1')===0){var b=p.slice(2).replace(/-/g,'+').replace(/_/g,'/');while(b.length%4)b+='=';return atob(b);}}catch(_){}return h;};"
            + "var bl=/youtube\\.com|youtu\\.be|wikipedia\\.org|imdb\\.com|eksisozluk|sinemalar\\.com|beyazperde\\.com|netflix\\.com|disneyplus|primevideo|apple\\.com|facebook\\.com|instagram\\.com|twitter\\.com|x\\.com|tiktok\\.com|reddit\\.com|bing\\.com|microsoft\\.com|google\\.com|duckduckgo\\.com|yandex\\.|tureng|dictionary|wiktionary|wordreference|turkcealtyazi|opensubtitles|subdl|justwatch\\.com|themoviedb\\.org|rottentomatoes|metacritic|letterboxd|tvplus\\.com\\.tr|blutv\\.com|exxen\\.com|gain\\.tv|todtv\\.com\\.tr|tabii\\.com|mubi\\.com|puhutv\\.com/i;"
            + "var cat=/\\/(kategori|category|etiket|tag|en-cok-begenilen|turkce-dublaj-filmler|turkce-dublaj-diziler|turkce-altyazili|filmizle\\/turkce|filmler\\/?$|diziler\\/?$|filmleri-izle|dizileri-izle)/i;"
            + "var pos=/(izle|film|dizi|bolum|b\\u00f6l\\u00fcm|sezon|dublaj|sinema|hd|watch)/i;"
            + "var links=Array.from(document.querySelectorAll('a.OrganicTitle-Link,li.serp-item a.Link,h2 a[href^=\"http\"],li.b_algo a[href^=\"http\"],a[data-testid=\"result-title-a\"],.result__a,article a[href^=\"http\"]'));"
            + "var seen={},brands={},out=[];"
            + "for(var i=0;i<links.length&&out.length<" + maxHosts + ";i++){"
            + "var u=dec(links[i].href||'');var t=(links[i].innerText||'').trim().slice(0,90);"
            + "if(!/^https?:\\/\\//i.test(u)||bl.test(u)||cat.test(u))continue;"
            + "var h='';try{h=new URL(u).hostname.toLowerCase().replace(/^www\\./,'');}catch(_){continue;}"
            + "if(!h||seen[h]||!pos.test((u+' '+t).toLowerCase()))continue;"
            + "var p=h.split('.');var br=(p.length>=2?p[p.length-2]:h).replace(/\\d+$/,'');"
            + "if((brands[br]||0)>=2)continue;seen[h]=1;brands[br]=(brands[br]||0)+1;"
            + "out.push({url:u,host:h,title:t,engine:location.hostname});}"
            + "return JSON.stringify({ok:out.length>0,results:out});"
            + "}catch(e){return '{\"ok\":false,\"results\":[]}';}})()";

        view.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView v, String pageUrl, android.graphics.Bitmap favicon) {
            }

            @Override
            public void onPageFinished(WebView v, String pageUrl) {
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                return false;
            }
        });

        final int minTarget = Math.min(maxHosts, 5);
        final long startAt = System.currentTimeMillis();
        final long deadline = startAt + Math.max(9000, timeoutMs);
        final java.util.LinkedHashMap<String, JSONObject> accByHost = new java.util.LinkedHashMap<>();
        final java.util.HashMap<String, Integer> accBrandCount = new java.util.HashMap<>();
        final String[] engineUrls;
        try {
            String eq = java.net.URLEncoder.encode(query, "UTF-8");
            engineUrls = new String[] {
                "https://yandex.com.tr/search/?text=" + eq,
                "https://www.bing.com/search?q=" + eq + "&cc=TR&setlang=tr",
                "https://duckduckgo.com/?q=" + eq + "&kl=tr-tr"
            };
        } catch (Throwable err) {
            if (settled.compareAndSet(false, true)) {
                callback.onResult(id, "{\"ok\":false,\"results\":[],\"error\":\"search-encode\"}");
            }
            return;
        }
        final int[] engineIdx = new int[] { 0 };
        final long[] engineStartAt = new long[] { startAt };
        final Runnable emitAccumulated = () -> {
            if (!settled.compareAndSet(false, true)) return;
            try {
                org.json.JSONArray arr = new org.json.JSONArray();
                for (JSONObject item : accByHost.values()) arr.put(item);
                JSONObject res = new JSONObject();
                res.put("ok", arr.length() > 0);
                res.put("results", arr);
                callback.onResult(id, res.toString());
            } catch (Throwable err) {
                callback.onResult(id, "{\"ok\":false,\"results\":[]}");
            }
        };

        pollTask = new Runnable() {
            @Override
            public void run() {
                if (webView != view || settled.get()) return;
                long now = System.currentTimeMillis();
                if (now >= deadline) {
                    emitAccumulated.run();
                    return;
                }
                try {
                    view.evaluateJavascript(extractJs, raw -> {
                        if (settled.get()) return;
                        try {
                            JSONObject wrap = new JSONObject("{\"v\":" + raw + "}");
                            JSONObject parsed = new JSONObject(wrap.getString("v"));
                            org.json.JSONArray arr = parsed.optJSONArray("results");
                            int added = 0;
                            if (arr != null) {
                                for (int i = 0; i < arr.length() && accByHost.size() < maxHosts; i++) {
                                    JSONObject it = arr.optJSONObject(i);
                                    if (it == null) continue;
                                    String h = it.optString("host", "").toLowerCase(java.util.Locale.ROOT);
                                    if (h.isEmpty() || accByHost.containsKey(h)) continue;
                                    String[] parts = h.split("\\.");
                                    String br = (parts.length >= 2 ? parts[parts.length - 2] : h).replaceAll("\\d+$", "");
                                    int bc = accBrandCount.containsKey(br) ? accBrandCount.get(br) : 0;
                                    if (bc >= 2) continue;
                                    accByHost.put(h, it);
                                    accBrandCount.put(br, bc + 1);
                                    added++;
                                }
                            }
                            if (accByHost.size() >= minTarget) {
                                emitAccumulated.run();
                                return;
                            }
                            long elapsed = System.currentTimeMillis() - engineStartAt[0];
                            boolean shouldNext = parsed.optBoolean("captcha", false)
                                || (added > 0 && elapsed >= 1800)
                                || elapsed >= 3600;
                            if (shouldNext && engineIdx[0] + 1 < engineUrls.length) {
                                engineIdx[0]++;
                                engineStartAt[0] = System.currentTimeMillis();
                                Map<String, String> nh = new HashMap<String, String>();
                                nh.put("Accept-Language", "tr-TR,tr;q=0.9,en;q=0.8");
                                view.loadUrl(engineUrls[engineIdx[0]], nh);
                            } else if (shouldNext && engineIdx[0] + 1 >= engineUrls.length && accByHost.size() > 0) {
                                emitAccumulated.run();
                                return;
                            }
                        } catch (Throwable ignored) {}
                    });
                } catch (Throwable ignored) {}
                main.postDelayed(this, 850);
            }
        };

        try {
            Map<String, String> hdrs = new HashMap<String, String>();
            hdrs.put("Accept-Language", "tr-TR,tr;q=0.9,en;q=0.8");
            view.loadUrl(engineUrls[0], hdrs);
            main.postDelayed(pollTask, 450);
        } catch (Throwable err) {
            if (settled.compareAndSet(false, true)) {
                callback.onResult(id, "{\"ok\":false,\"results\":[],\"error\":\"search-load\"}");
            }
        }
    }
}