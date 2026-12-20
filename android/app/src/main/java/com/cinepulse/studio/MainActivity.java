package com.cinepulse.studio;

import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.content.ContentValues;
import android.Manifest;
import android.os.Build;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.os.StatFs;
import android.provider.MediaStore;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.URLUtil;
import android.widget.Toast;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import org.json.JSONObject;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    private static final int NOTIFICATION_PERMISSION_REQUEST = 4402;
    private NativePageResolver pageResolver;
    private NativeMediaGateway mediaGateway;

    /** Oynatıcının alt yazıları da yerel ağ geçidinden okuyabilmesi için kök. */
    String mediaGatewayOrigin() { return mediaGateway != null ? mediaGateway.origin() : null; }
    // Yerel torrent motoru köprüsü (gömülü servis): libtorrent + 127.0.0.1 sunucu.
    TorrentBridge torrentBridge;

    /** CloudStream3 eklenti konağı (kullanıcı 2026-10-29): DexClassLoader tabanlı
     *  plugin host; JS'e window.CinePulseCloudStream olarak açılır. */
    com.cinepulse.studio.cloudstream.CloudStreamHost csHost;
    boolean csDiskYuklendi = false;

    /* TorrentBridge paketi içinden WebView'a erişim (bridge alanı protected). */
    android.webkit.WebView torrentWebView() {
        return bridge != null ? bridge.getWebView() : null;
    }
    private NativePlayerView nativePlayer;
    private NativeVerificationView verificationView;

    /** APK güncelleme indirmesi: kimlik + tamamlanma alıcısı (otomatik kurulum). */
    private volatile long apkDownloadId = -1L;
    private boolean apkReceiverRegistered = false;
    private volatile File lastDownloadedApkFile = null;
    private final ScheduledExecutorService apkProgressExec = Executors.newSingleThreadScheduledExecutor();
    private volatile ScheduledFuture<?> apkProgressTask = null;

    /** Sistem indirme tamamlandığında APK'yı otomatik açıp kurulum ekranını başlatır. */
    private final BroadcastReceiver apkDownloadReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
            if (id == -1L || apkDownloadId != id) return;
            apkDownloadId = -1L; // aynı indirme için tekrar işlem yapma
            apkIndirmeyiTamamla(context, id);
        }
    };

    /** 6a: TorrentBridge 'yayinda' olduğunda (magnetOynat otomatik) yerel akışı
     *  native oynatıcıya verir — JS köprü beklemeden çalar; play yolu JS'in
     *  kullandığıyla BİREBİRMEDİR (sözleşme aynı). */
    void nativeYerelOynat(String url, String ad) {
        try {
            if (nativePlayer == null) nativePlayer = new NativePlayerView(MainActivity.this);
            nativePlayer.play(url, ad == null ? "" : ad, null);
        } catch (Exception ignored) {}
    }

    /** JS'in play öncesi verdiği dil ipucu ("dublaj"/"altyazili"); playAt'te native'a aktarılır. */
    String bekleyenDilIpucu = "";
    private volatile String bekleyenKaynakDurumu = "";
    private volatile String bekleyenLogoUrl = "";

    /** Native oynatıcı, yüzeyi WebView'in arkasına yerleştirmek için
     *  WebView'in konteynerini bulur. */
    com.getcapacitor.Bridge bridgeForPlayer() { return this.bridge; }

    /** Geri tuşu: doğrulama katmanı veya native oynatıcı açıksa önce onu yönet. */
    @Override
    public void onBackPressed() {
        try {
            if (verificationView != null && verificationView.acikMi()) { verificationView.close(); return; }
            if (nativePlayer != null && nativePlayer.acikMi()) { nativePlayer.handleBack(); return; }
        } catch (Exception ignored) {}
        super.onBackPressed();
    }

    /** WebView saydam olmalı: native oynatıcının görüntüsü WebView'in
     *  ARKASINDA çizilir (ses WebView'de, görüntü native yüzeyde). Saydam
     *  olmazsa WebView o görüntüyü örter ve ekranda ses var/görüntü yok olur. */
    private void webViewiSaydamYap() {
        try {
            if (bridge != null && bridge.getWebView() != null) {
                bridge.getWebView().setBackgroundColor(0x00000000);
                // LAYER_TYPE_NONE (varsayılan): LAYER_TYPE_HARDWARE ekstra FBO tahsis
                // ederek NativePlayerView üzerinde Chromium/Skia renderer çökmesine
                // (SIGTRAP code 5) yol açabiliyordu.
                bridge.getWebView().setLayerType(android.view.View.LAYER_TYPE_NONE, null);
            }
        } catch (Exception ignored) {}
    }

    private void attachRenderProcessGuard(final android.webkit.WebView wv) {
        if (wv == null || android.os.Build.VERSION.SDK_INT < android.os.Build.VERSION_CODES.O) return;
        try {
            final android.webkit.WebViewClient delegate = wv.getWebViewClient();
            if (delegate == null) return;
            wv.setWebViewClient(new android.webkit.WebViewClient() {
                @Override
                public android.webkit.WebResourceResponse shouldInterceptRequest(android.webkit.WebView view, android.webkit.WebResourceRequest request) {
                    return delegate.shouldInterceptRequest(view, request);
                }
                @Override
                public boolean shouldOverrideUrlLoading(android.webkit.WebView view, android.webkit.WebResourceRequest request) {
                    return delegate.shouldOverrideUrlLoading(view, request);
                }
                @Override
                public void onPageStarted(android.webkit.WebView view, String url, android.graphics.Bitmap favicon) {
                    delegate.onPageStarted(view, url, favicon);
                }
                @Override
                public void onPageFinished(android.webkit.WebView view, String url) {
                    delegate.onPageFinished(view, url);
                }
                @Override
                public void onReceivedError(android.webkit.WebView view, android.webkit.WebResourceRequest request, android.webkit.WebResourceError error) {
                    delegate.onReceivedError(view, request, error);
                }
                @Override
                public void onReceivedHttpError(android.webkit.WebView view, android.webkit.WebResourceRequest request, android.webkit.WebResourceResponse errorResponse) {
                    delegate.onReceivedHttpError(view, request, errorResponse);
                }
                @Override
                public void onReceivedSslError(android.webkit.WebView view, android.webkit.SslErrorHandler handler, android.net.http.SslError error) {
                    delegate.onReceivedSslError(view, handler, error);
                }
                @Override
                public boolean onRenderProcessGone(android.webkit.WebView view, android.webkit.RenderProcessGoneDetail detail) {
                    android.util.Log.w("CinePulseWebView", "Main WebView renderer gone (didCrash="
                            + (detail != null && detail.didCrash()) + "); handled defensively.");
                    return true;
                }
            });
        } catch (Throwable ignored) {}
    }

    /**
     * NATIVE OYNATICI KÖPRÜSÜ.
     * WebView (Chromium) HEVC/H.265 çözemiyor — ölçülen hata:
     * video.error.code 4 "Format error". Cihazın donanım çözücüsü HEVC
     * destekli; Media3/ExoPlayer o çözücüyü kullanır. APK'nın içinde
     * olduğu için her cihazda çalışır (donanım yoksa yazılım çözümleyici).
     */
    public final class NativePlayerBridge {
        @JavascriptInterface
        public boolean isAvailable() { return true; }

        @JavascriptInterface
        public void play(String url, String title, String headersJson) {
            play(url, title, headersJson, null);
        }

        /**
         * Altyazılı oynatma. WebView tarafı altyazıyı (WebVTT metni) önceden
         * çözer ve buraya verir; ExoPlayer'da oynatma başladıktan sonra altyazı
         * eklenemediği için liste PLAY ANINDA taşınır.
         */
        @JavascriptInterface
        public void play(String url, String title, String headersJson, String altyaziJson) {
            playAt(url, title, headersJson, altyaziJson, 0);
        }

        /**
         * Kaldığın yerden devam: başlangıç saniyesi verilirse ExoPlayer medyayı
         * DOĞRUDAN o noktadan hazırlar (WebView'a değil). 0 → baştan. Ayrı ad
         * (playAt) — JS köprüsünde aynı adlı aşırı yükleme güvenilir değildir.
         */
        @JavascriptInterface
        public void playAt(String url, String title, String headersJson, String altyaziJson, double startSaniye) {
            playWithLogo(url, title, headersJson, altyaziJson, startSaniye, bekleyenLogoUrl);
        }

        /**
         * Vizyona-stili logo dolgulu yükleme perdesi için opsiyonel logoUrl alan köprü.
         * JS tarafı doğrudan playWithLogo(...) çağırabilir veya playAt öncesi
         * nativeLogo(logoUrl) / nativeKaynakDurumu({ ..., logoUrl }) ile gönderebilir.
         */
        @JavascriptInterface
        public void playWithLogo(String url, String title, String headersJson, String altyaziJson, double startSaniye, String logoUrl) {
            // 6a zincir logu (kullanıcı 2026-10-28): magnet → motor → 127.0.0.1 →
            // play köprüsü aynı 'CinePulseTorrent' etiketiyle izlenir.
            try {
                String kisa = url == null ? "-" : (url.length() > 90 ? url.substring(0, 90) + "…" : url);
                android.util.Log.i("CinePulseTorrent", "köprü playAt: url=" + kisa
                        + " startSn=" + startSaniye + " başlık=" + (title == null ? "-" : title));
            } catch (Exception ignored) {}
            if (nativePlayer == null) nativePlayer = new NativePlayerView(MainActivity.this);
            if (bekleyenKaynakDurumu != null && !bekleyenKaynakDurumu.isEmpty()) {
                nativePlayer.kaynakDurumuGuncelle(bekleyenKaynakDurumu);
            }
            if (logoUrl != null) {
                bekleyenLogoUrl = logoUrl.trim();
            }
            nativePlayer.dilIpucuAyarla(bekleyenDilIpucu);
            nativePlayer.play(url, title, headersJson, altyaziJson, startSaniye,
                    (bekleyenLogoUrl != null && !bekleyenLogoUrl.isEmpty()) ? bekleyenLogoUrl : null);
        }

        /**
         * MADDE 6a GENİŞLEME (kullanıcı 2026-10-28): kaynak listesine yapıştırılan
         * magnet / btih bağlantısını DOĞRUDAN oynatır. Zincir: magnet → yerel
         * motor (pulsar/libtorrent) → 127.0.0.1 HTTP akış URL'i → NativePlayerView.play.
         *
         * İMZA (JS tarafı torrentYerel.js için):
         *   window.CinePulsePlayer.magnetOynat(magnetString, otomatikOynatBoolean)
         *   → SENKRON dönüş (JSON string):
         *       {"durum":"kabul"}                          motor işi aldı
         *       {"durum":"reddedildi","kod":"unsupported"} magnet/btih çözülemedi
         *       {"durum":"reddedildi","kod":"motor-yok"}   köprü hazır değil
         *   ASYNC sonuçlar mevcut olay kanalından gelir (window.__cpTorrentOlay):
         *       {"durum":"yayinda","url","ad","boyut"}     url = 127.0.0.1:port (sözleşme aynı)
         *       {"durum":"hata","kod","mesaj"}  kod: unsupported | timeout | no-peers | motor-hatasi
         * otomatikOynat=true ise 'yayinda' URL'ini Java tarafı native oynatıcıya
         * verir; false ise JS kendi play çağrısını yapar (davranış aynı kalır).
         */
        @JavascriptInterface
        public String magnetOynat(String magnet, boolean otomatikOynat) {
            if (torrentBridge == null) {
                android.util.Log.w("CinePulseTorrent", "magnetOynat: köprü yok (motor-yok)");
                return "{\"durum\":\"reddedildi\",\"kod\":\"motor-yok\"}";
            }
            try {
                return torrentBridge.magnetKabulEt(magnet, otomatikOynat);
            } catch (Throwable t) {
                android.util.Log.e("CinePulseTorrent", "magnetOynat beklenmeyen hata", t);
                return "{\"durum\":\"reddedildi\",\"kod\":\"unsupported\",\"mesaj\":\""
                        + String.valueOf(t.getMessage()).replace("\"", "'") + "\"}";
            }
        }

        /**
         * Dil ipucu ("dublaj" | "altyazili"): JS, kaynak kartı analizinden
         * (yayinSesBilgisi) dili play'den ÖNCE bildirir; HLS metadata'sı suskun
         * olan yayınlarda ses satırı "Ses 1" yerine gerçek dilini gösterir.
         */
        @JavascriptInterface
        public void setDilIpucu(String ipucu) {
            bekleyenDilIpucu = ipucu == null ? "" : ipucu;
            if (nativePlayer != null) nativePlayer.dilIpucuAyarla(bekleyenDilIpucu);
        }

        @JavascriptInterface
        public void close() {
            bekleyenLogoUrl = "";
            bekleyenKaynakDurumu = "";
            if (nativePlayer != null) nativePlayer.close();
        }

        /**
         * Yüzeyi videonun ekran dikdörtgenine taşır (Nuvio mantığı: video
         * player'ın içinde, ekrana göre ölçek). Değerler CSS pikselidir;
         * Java tarafında cihaz pikseline çevrilir.
         */
        @JavascriptInterface
        public void setBounds(double x, double y, double w, double h) {
            try {
                if (nativePlayer == null || bridge == null || bridge.getWebView() == null) return;
                android.view.View wv = bridge.getWebView();
                int[] loc = new int[2];
                wv.getLocationInWindow(loc);
                float d = getResources().getDisplayMetrics().density;
                int l = loc[0] + (int) Math.round(x * d);
                int t = loc[1] + (int) Math.round(y * d);
                int r = l + (int) Math.round(w * d);
                int b = t + (int) Math.round(h * d);
                nativePlayer.setBounds(l, t, r, b);
            } catch (Exception ignored) {}
        }

        // ── Player butonları native oynatıcıyı yönetir ──────────────────
        /** Stremio tarzı yükleme perdesi: video açılana kadar blurlu backdrop. */
        @JavascriptInterface public void nativeBackdrop(String url) { if (nativePlayer != null) nativePlayer.backdropAyarla(url); }
        /** Vizyona-stili yükleme perdesi: şeffaf dizi/film logosu. */
        @JavascriptInterface public void nativeLogo(String url) {
            bekleyenLogoUrl = url == null ? "" : url.trim();
            if (nativePlayer != null) nativePlayer.logoAyarla(bekleyenLogoUrl);
        }
        @JavascriptInterface public void nativePlay() { if (nativePlayer != null) nativePlayer.oynat(); }
        @JavascriptInterface public void nativePause() { if (nativePlayer != null) nativePlayer.durdur(); }
        @JavascriptInterface public void nativeToggle() {
            if (nativePlayer == null) return;
            if (nativePlayer.oynatiliyorMu()) nativePlayer.durdur(); else nativePlayer.oynat();
        }
        @JavascriptInterface public void nativeSeekBy(double sn) { if (nativePlayer != null) nativePlayer.atla(sn); }
        @JavascriptInterface public void nativeSeekTo(double sn) { if (nativePlayer != null) nativePlayer.ilerle(sn); }
        @JavascriptInterface public boolean nativePlaying() { return nativePlayer != null && nativePlayer.oynatiliyorMu(); }
        /** "Birlikte izle" hız/ses eşitlemesi native oynatıcıya uygulanır. */
        @JavascriptInterface public void nativeHiz(double kat) { if (nativePlayer != null) nativePlayer.hiz(kat); }
        @JavascriptInterface public void nativeSes(double seviye) { if (nativePlayer != null) nativePlayer.ses(seviye); }
        /** JSON: {"konum":ms,"sure":ms} — ilerleme çubuğu ve zaman yazısı için. */
        @JavascriptInterface public String nativeDurum() {
            if (nativePlayer == null) return "{\"konum\":0,\"sure\":0}";
            return "{\"konum\":" + nativePlayer.konumMs() + ",\"sure\":" + nativePlayer.sureMs()
                    + ",\"buffering\":" + nativePlayer.yukleniyorMu() + "}";
        }

        // ── İZ SEÇİMİ + GÖRÜNTÜ ORANI (kontrol katmanı DOM'da) ──────────
        // Stremio mimarisi: ses/altyazı menüsü ve oran düğmesi WebView DOM'unda
        // çizilir; bu üç köprü yalnız ExoPlayer'a okur/yazar.
        /** JSON: {"ses":[{"i":0,"ad":"…","aktif":true}],"alt":[…]} */
        @JavascriptInterface public String nativeIzlerJson() {
            return nativePlayer == null
                    ? "{\"ses\":[],\"alt\":[]}"
                    : nativePlayer.izlerJson();
        }
        /** tur: "ses" | "alt"; i: izlerJson()'daki düz indeks ("alt" için i<0 → kapat). */
        @JavascriptInterface public void nativeIzSec(String tur, int i) {
            if (nativePlayer != null) nativePlayer.izSec(tur, i);
        }
        /** mod: "fit" | "zoom" | "fill" */
        @JavascriptInterface public void nativeOran(String mod) {
            if (nativePlayer != null) nativePlayer.oran(mod);
        }
        @JavascriptInterface public void nativeKaynakDurumu(String json) {
            bekleyenKaynakDurumu = json == null ? "" : json;
            if (nativePlayer != null) nativePlayer.kaynakDurumuGuncelle(bekleyenKaynakDurumu);
        }
        @JavascriptInterface public void setRoomHud(boolean aktif, String etiket) {
            if (nativePlayer != null) nativePlayer.odaHudAyarla(aktif, etiket);
        }
        @JavascriptInterface public void showRoomReaction(String emoji) {
            if (nativePlayer != null) nativePlayer.odaTepkiGoster(emoji);
        }

        /** Görünür reCAPTCHA doğrulama penceresini açar (Android). */
        @JavascriptInterface
        public void openVerificationPlayer(final String requestId, final String url) {
            runOnUiThread(() -> {
                try {
                    if (verificationView == null) {
                        verificationView = new NativeVerificationView(MainActivity.this);
                    }
                    verificationView.open(requestId, url);
                } catch (Exception ignored) {}
            });
        }

        /** Görünür doğrulama penceresini kapatır (Android). */
        @JavascriptInterface
        public void closeVerificationPlayer(final String requestId) {
            runOnUiThread(() -> {
                try {
                    if (verificationView != null) {
                        verificationView.close(requestId);
                    }
                } catch (Exception ignored) {}
            });
        }
    }

    /** Doğrulama katmanı doğrudan medya akışını yakaladığında ana WebView'a bildirir. */
    void notifyVerificationResolved(final String json) {
        try {
            runOnUiThread(() -> {
                try {
                    if (bridge == null || bridge.getWebView() == null) return;
                    String literal = JSONObject.quote(json == null ? "{}" : json);
                    bridge.getWebView().evaluateJavascript(
                            "window.__cpNativeVerificationResolved && window.__cpNativeVerificationResolved(" + literal + ");",
                            null);
                } catch (Exception ignored) {}
            });
        } catch (Exception ignored) {}
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0 && getPackageName().endsWith(".devtest")) {
            android.webkit.WebView.setWebContentsDebuggingEnabled(true);
        }
        try {
            pageResolver = new NativePageResolver(this);
            mediaGateway = new NativeMediaGateway(this);
            mediaGateway.start();
        } catch (Exception ignored) {}
        try {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                this.bridge.getWebView().addJavascriptInterface(new DeviceStorageBridge(), "CinePulseNative");
                // Native medya cozucu: HEVC dahil her yayini cihaz cozucusuyle acar.
                this.bridge.getWebView().addJavascriptInterface(new NativePlayerBridge(), "CinePulsePlayer");
                // Gizli WebView cozumleyicisi cevabi dogrudan uygulama icine
                // geri verir: window.__cinepulseWebViewResolve(id, json).
                this.bridge.getWebView().addJavascriptInterface(new WebViewResolverBridge(), "CinePulseWebView");
                // Yerel torrent motoru: Torrentio satırları uygulama içinde oynar.
                torrentBridge = new TorrentBridge(this);
                this.bridge.getWebView().addJavascriptInterface(torrentBridge, "CinePulseTorrent");
                android.util.Log.i("CinePulseTorrent", "TorrentBridge bağlandı (CinePulseTorrent + magnetOynat)");
                // #12 Biometrik uygulama kilidi.
                this.bridge.getWebView().addJavascriptInterface(new BiometricBridge(), "CinePulseBiometric");
                // CloudStream3 eklenti konağı (kullanıcı 2026-10-29): .cs3/.apk
                // plugin'lerini yükler, sağlayıcı listesi/arama/akış üretir.
                csHost = new com.cinepulse.studio.cloudstream.CloudStreamHost(this);
                this.bridge.getWebView().addJavascriptInterface(new CloudStreamBridge(), "CinePulseCloudStream");
                this.bridge.getWebView().setDownloadListener(new DownloadListener() {
                    @Override
                    public void onDownloadStart(String url, String userAgent, String contentDisposition, String mimeType, long contentLength) {
                        try {
                            enqueueDownload(url, userAgent, contentDisposition, mimeType);
                        } catch (Exception ignored) {}
                    }
                });
            }
        } catch (Exception ignored) {}
        // WebView SAYDAM olmalı: native yüzey artık kontrolsüz (headless), DOM
        // kontrolleri video görüntüsünün ÜSTÜNDE kalabilsin diye saydamlık
        // şart. Opaque WebView videoyu ve perdeyi örter (ses var, görüntü yok).
        webViewiSaydamYap();
        attachRenderProcessGuard(this.bridge != null ? this.bridge.getWebView() : null);
        // #7: tema simgesi kaydını launcher durumuyla eşitle.
        temaSimgeOnar();
        // #13/#15: uygulama şemalı bağlantıyla (magnet:/cinepulse:) AÇILDIYSA yönlendir.
        semaliVeriYonlendir(getIntent());
    }

    void resolveNativePage(String url, String userAgent, NativePageResolver.Callback callback) {
        if (pageResolver == null || url == null) { callback.onResult("", "{}"); return; }
        pageResolver.resolve("py-" + java.util.UUID.randomUUID(), url, 35000, false, userAgent, callback);
    }

    /** Cloudflare'i gercek tarayici ile gecip sayfa HTML'ini dondurur. */
    public final class WebViewResolverBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return pageResolver != null;
        }

        @JavascriptInterface
        public void resolvePage(String requestId, String url, int timeoutMs, boolean media, String referer) {
            resolvePageWithHeaders(requestId, url, timeoutMs, media, referer, "");
        }

        @JavascriptInterface
        public void resolvePageWithHeaders(String requestId, String url, int timeoutMs, boolean media, String referer, String headersJson) {
            final NativePageResolver resolver = pageResolver;
            if (resolver == null || url == null || url.trim().isEmpty()) return;
            resolver.resolve(requestId, url.trim(), timeoutMs, media, "",
                referer == null ? "" : referer.trim(),
                headersJson == null ? "" : headersJson,
                new NativePageResolver.Callback() {
                    @Override
                    public void onResult(final String id, final String json) {
                        try {
                            runOnUiThread(new Runnable() {
                                @Override
                                public void run() {
                                    if (bridge == null || bridge.getWebView() == null) return;
                            String literal = JSONObject.quote(json == null ? "" : json);
                            bridge.getWebView().evaluateJavascript(
                                "window.__cinepulseWebViewResolve && window.__cinepulseWebViewResolve("
                                    + JSONObject.quote(id) + "," + literal + ");", null);
                        }
                    });
                } catch (Exception ignored) {}
            }
        });
        }

        @JavascriptInterface
        public void sniffStream(String requestId, String url, int timeoutMs, String referer, String headersJson) {
            final NativePageResolver resolver = pageResolver;
            if (resolver == null || url == null || url.trim().isEmpty()) return;
            resolver.sniffStream(requestId, url.trim(), timeoutMs, "",
                referer == null ? "" : referer.trim(),
                headersJson == null ? "" : headersJson,
                new NativePageResolver.Callback() {
                    @Override
                    public void onResult(final String id, final String json) {
                        try {
                            runOnUiThread(new Runnable() {
                                @Override
                                public void run() {
                                    if (bridge == null || bridge.getWebView() == null) return;
                                    String literal = JSONObject.quote(json == null ? "" : json);
                                    bridge.getWebView().evaluateJavascript(
                                        "window.__cinepulseSniffStream && window.__cinepulseSniffStream("
                                            + JSONObject.quote(id) + "," + literal + ");", null);
                                }
                            });
                        } catch (Exception ignored) {}
                    }
                });
        }

        @JavascriptInterface
        public void searchPages(String requestId, String query, int maxHosts, int timeoutMs) {
            final NativePageResolver resolver = pageResolver;
            if (resolver == null || query == null || query.trim().isEmpty()) return;
            resolver.searchPages(requestId, query.trim(), maxHosts, timeoutMs,
                new NativePageResolver.Callback() {
                    @Override
                    public void onResult(final String id, final String json) {
                        try {
                            runOnUiThread(new Runnable() {
                                @Override
                                public void run() {
                                    if (bridge == null || bridge.getWebView() == null) return;
                                    String literal = JSONObject.quote(json == null ? "" : json);
                                    bridge.getWebView().evaluateJavascript(
                                        "window.__cinepulseSearchPages && window.__cinepulseSearchPages("
                                            + JSONObject.quote(id) + "," + literal + ");", null);
                                }
                            });
                        } catch (Exception ignored) {}
                    }
                });
        }
    }

    private boolean kilitIstekli = false;
    private long arkaPlanZaman = 0L;

    @Override
    public void onPause() {
        super.onPause();
        arkaPlanZaman = System.currentTimeMillis();
        if (nativePlayer != null) nativePlayer.ekranUyanikAyarla(false);
        else getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private void notifyJsPermissionsChanged() {
        try {
            runOnUiThread(() -> {
                try {
                    if (bridge == null || bridge.getWebView() == null) return;
                    bridge.getWebView().evaluateJavascript(
                        "window.__cpPermissionsChanged && window.__cpPermissionsChanged();", null);
                } catch (Exception ignored) {}
            });
        } catch (Exception ignored) {}
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        notifyJsPermissionsChanged();
    }

    @Override
    public void onResume() {
        super.onResume();
        if (nativePlayer != null) nativePlayer.ekranUyanikGuncelle();
        notifyJsPermissionsChanged();
        // #12: kilit ayarı açıksa ve uygulama 30 sn'den uzun süre arka planda
        // kaldıysa kilit ekranını yeniden göster (karar JS tarafında).
        if (kilitIstekli && arkaPlanZaman > 0
                && System.currentTimeMillis() - arkaPlanZaman > 30_000
                && bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().postDelayed(() -> {
                try {
                    bridge.getWebView().evaluateJavascript(
                        "window.__cpKilitGoster && window.__cpKilitGoster();", null);
                } catch (Exception ignored) {
                }
            }, 350);
        }
    }

    /* ── #12 Biometrik uygulama kilidi (BiometricPrompt → __cpBiometrik) ── */
    public final class BiometricBridge {
        private static final int POLICY = androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
                | androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK
                | androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL;

        @JavascriptInterface
        public String durum() {
            try {
                int r = androidx.biometric.BiometricManager.from(MainActivity.this)
                        .canAuthenticate(POLICY);
                return r == androidx.biometric.BiometricManager.BIOMETRIC_SUCCESS ? "hazir" : "yok";
            } catch (Exception e) {
                return "yok";
            }
        }

        /* JS ayarı Java'ya bildirir (localStorage Java'dan okunamaz). */
        @JavascriptInterface
        public void ayarla(boolean acik) {
            kilitIstekli = acik;
        }

        @JavascriptInterface
        public void dogrula() {
            runOnUiThread(() -> {
                try {
                    androidx.biometric.BiometricPrompt prompt = new androidx.biometric.BiometricPrompt(
                            MainActivity.this,
                            androidx.core.content.ContextCompat.getMainExecutor(MainActivity.this),
                            new androidx.biometric.BiometricPrompt.AuthenticationCallback() {
                                @Override
                                public void onAuthenticationSucceeded(
                                        androidx.biometric.BiometricPrompt.AuthenticationResult r) {
                                    biometrikSonuc(true);
                                }
                                @Override
                                public void onAuthenticationError(int code, CharSequence msg) {
                                    biometrikSonuc(false);
                                }
                                @Override
                                public void onAuthenticationFailed() {
                                    /* yanlış parmak: prompt devam eder, sonuç gönderme */
                                }
                            });
                    // DEVICE_CREDENTIAL izinli olduğunda negatif düğme yasak (API kuralı):
                    // kullanıcı ekran kilidine geçebilir, iptal ettiğinde USER_CANCELED gelir.
                    androidx.biometric.BiometricPrompt.PromptInfo params =
                            new androidx.biometric.BiometricPrompt.PromptInfo.Builder()
                                    .setAllowedAuthenticators(POLICY)
                                    .setTitle("CinePulse kilitli")
                                    .setSubtitle("Parmak izi, yüz veya ekran kilidi ile aç")
                                    .build();
                    prompt.authenticate(params);
                } catch (Exception e) {
                    biometrikSonuc(false);
                }
            });
        }
    }

    private void biometrikSonuc(boolean basarili) {
        try {
            if (bridge != null && bridge.getWebView() != null) {
                bridge.getWebView().evaluateJavascript(
                    "window.__cpBiometrik && window.__cpBiometrik("
                        + (basarili ? "true" : "false") + ");", null);
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onDestroy() {
        stopApkProgressPolling();
        try { apkProgressExec.shutdownNow(); } catch (Exception ignored) {}
        if (nativePlayer != null) nativePlayer.dispose();
        else getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (verificationView != null) verificationView.close();
        if (mediaGateway != null) mediaGateway.stop();
        if (pageResolver != null) pageResolver.close();
        if (torrentBridge != null) torrentBridge.close();
        super.onDestroy();
    }

    // #13/#15 şema yakalama — gelen URI'yi WebView kancalarına yönlendir:
    // magnet: → __cpMagnetGeldi (P2P penceresi); cinepulse: → __cpDerinBaglanti.
    private void semaliVeriYonlendir(Intent intent) {
        try {
            if (intent == null || intent.getData() == null) return;
            Uri veri = intent.getData();
            String sema = veri.getScheme();
            String kanca;
            if ("magnet".equals(sema)) kanca = "__cpMagnetGeldi";
            else if ("cinepulse".equals(sema)) kanca = "__cpDerinBaglanti";
            else return;
            final String adres = veri.toString();
            // WebView henüz hazır değilse kısa bekle ve tekrar dene.
            final android.os.Handler h = new android.os.Handler(android.os.Looper.getMainLooper());
            final int[] deneme = {0};
            Runnable dene = new Runnable() {
                @Override public void run() {
                    try {
                        if (bridge != null && bridge.getWebView() != null) {
                            String kacak = adres.replace("\\", "\\\\").replace("'", "\\'");
                            bridge.getWebView().evaluateJavascript(
                                "window." + kanca + " && window." + kanca + "('" + kacak + "')", null);
                        } else if (deneme[0]++ < 20) {
                            h.postDelayed(this, 500);
                        }
                    } catch (Exception ignored) {}
                }
            };
            h.post(dene);
        } catch (Exception ignored) {}
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        semaliVeriYonlendir(intent);
    }

    // #7 Tema simgeleri: launcher takma adlarından yalnız biri etkin olmalı.
    private static final String[] TEMA_ALIASLARI = {"TemaKlasik", "TemaKizil", "TemaOkyanus", "TemaOrman", "TemaMor"};

    private void temaSimgeUygula(String ad) {
        String hedef = aliasAdi(ad);
        android.content.pm.PackageManager pm = getPackageManager();
        for (String alias : TEMA_ALIASLARI) {
            try {
                android.content.ComponentName cn =
                    new android.content.ComponentName(getPackageName(), getPackageName() + "." + alias);
                int istenen = alias.equals(hedef)
                    ? android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_ENABLED
                    : android.content.pm.PackageManager.COMPONENT_ENABLED_STATE_DISABLED;
                if (pm.getComponentEnabledSetting(cn) != istenen) {
                    pm.setComponentEnabledSetting(cn, istenen, android.content.pm.PackageManager.DONT_KILL_APP);
                }
            } catch (Exception ignored) {}
        }
    }

    private static String aliasAdi(String ad) {
        if ("kizil".equals(ad)) return "TemaKizil";
        if ("okyanus".equals(ad)) return "TemaOkyanus";
        if ("orman".equals(ad)) return "TemaOrman";
        if ("mor".equals(ad)) return "TemaMor";
        return "TemaKlasik";
    }

    // Doğrulama: açılışta kayıtla gerçeği eşitle (yarım kalan geçiş düzelir).
    private void temaSimgeOnar() {
        try {
            temaSimgeUygula(getSharedPreferences("cp_uygulama", MODE_PRIVATE).getString("tema_simge", "klasik"));
        } catch (Exception ignored) {}
    }

    public final class DeviceStorageBridge {
        @JavascriptInterface
        public String getApiOrigin() {
            return mediaGateway == null ? "" : mediaGateway.origin();
        }

        // Pulsar kataloğu: magnet → harici torrent uygulaması. Uygulama bulunamazsa
        // "YOK" dön (JS panoya düşer) — klik sessiz ölmesin (ölü özellik kuralı).
        @JavascriptInterface
        public String openMagnet(String magnet) {
            try {
                String m = magnet == null ? "" : magnet.trim();
                if (!m.startsWith("magnet:")) return "YOK";
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(m));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                if (i.resolveActivity(getPackageManager()) == null) return "YOK";
                startActivity(i);
                return "OK";
            } catch (Exception e) {
                return "YOK";
            }
        }

        // Yol haritası #9: harici oynatıcıda OYNATMA (VLC/mpv/JustPlayer...).
        // MIME kısıtı oynatıcı bulamazsa kısıtsız yeniden denenir.
        @JavascriptInterface
        public String openExternalPlayer(String url, String mime) {
            try {
                String u = url == null ? "" : url.trim();
                if (!u.startsWith("http://") && !u.startsWith("https://")) return "YOK";
                String m = (mime == null || mime.trim().isEmpty()) ? "video/*" : mime.trim();
                Intent i = new Intent(Intent.ACTION_VIEW);
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                i.setDataAndType(Uri.parse(u), m);
                if (i.resolveActivity(getPackageManager()) == null) {
                    i.setDataAndType(Uri.parse(u), "*/*");
                    if (i.resolveActivity(getPackageManager()) == null) return "YOK";
                }
                startActivity(i);
                return "OK";
            } catch (Exception e) {
                return "YOK";
            }
        }

        // #7: launcher simge temasını değiştir (klasik|kizil|okyanus|orman|mor).
        @JavascriptInterface
        public String setThemeIcon(String ad) {
            try {
                String a = ad == null ? "klasik" : ad.trim().toLowerCase(java.util.Locale.US);
                if (!a.equals("klasik") && !a.equals("kizil") && !a.equals("okyanus")
                    && !a.equals("orman") && !a.equals("mor")) return "YOK";
                getSharedPreferences("cp_uygulama", MODE_PRIVATE).edit().putString("tema_simge", a).apply();
                temaSimgeUygula(a);
                return "OK";
            } catch (Exception e) {
                return "YOK";
            }
        }

        @JavascriptInterface
        public String getInstalledVersion() {
            try {
                android.content.pm.PackageInfo info = getPackageManager().getPackageInfo(getPackageName(), 0);
                long code = Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
                return new JSONObject().put("version", info.versionName).put("versionCode", code).toString();
            } catch (Exception e) { return "{}"; }
        }

        @JavascriptInterface
        public void startDownloadNotification(String title) {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_PERMISSION_REQUEST);
                }
                Intent intent = new Intent(MainActivity.this, DownloadProgressService.class)
                        .setAction(DownloadProgressService.ACTION_START)
                        .putExtra(DownloadProgressService.EXTRA_TITLE, title);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(intent);
                else startService(intent);
            });
        }

        @JavascriptInterface
        public void updateDownloadNotification(String title, int percent, String status, long loaded, long total) {
            Intent intent = new Intent(MainActivity.this, DownloadProgressService.class)
                    .setAction(DownloadProgressService.ACTION_UPDATE)
                    .putExtra(DownloadProgressService.EXTRA_TITLE, title)
                    .putExtra(DownloadProgressService.EXTRA_PERCENT, percent)
                    .putExtra(DownloadProgressService.EXTRA_STATUS, status)
                    .putExtra(DownloadProgressService.EXTRA_LOADED, loaded)
                    .putExtra(DownloadProgressService.EXTRA_TOTAL, total);
            startService(intent);
        }

        @JavascriptInterface
        public void finishDownloadNotification(boolean success, String message) {
            Intent intent = new Intent(MainActivity.this, DownloadProgressService.class)
                    .setAction(DownloadProgressService.ACTION_FINISH)
                    .putExtra(DownloadProgressService.EXTRA_SUCCESS, success)
                    .putExtra(DownloadProgressService.EXTRA_STATUS, message);
            startService(intent);
        }

        @JavascriptInterface
        public void downloadApk(String url) {
            downloadApkYeni(url, null);
        }

        /**
         * APK güncellemesini sistem DownloadManager'a kuyruklar.
         * DÖNÜŞ DEĞERİ: "OK:<id>" ya da "ERR:<mesaj>" — JS artık başarısızlığı
         * hissedip yedek yolu (harici tarayıcı) deneyebilir; eskiden void
         * döndüğü için hatalar sessizce yutuluyordu.
         */
        @JavascriptInterface
        public String downloadApkYeni(String url, String suggestedName) {
            try {
                final String hedefAd = (suggestedName != null && suggestedName.trim().toLowerCase().endsWith(".apk"))
                        ? suggestedName.trim()
                        : "cinepulse.apk";
                // Bildirim izni UI işidir; arka plan iş parçacığından ister.
                runOnUiThread(() -> {
                    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                        requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_PERMISSION_REQUEST);
                    }
                });
                long id = enqueueDownload(url, null, null, "application/vnd.android.package-archive", true, hedefAd);
                apkDownloadId = id;
                apkTamamlanmaAlicisiEkle();
                startApkProgressPolling(id);
                return "OK:" + id;
            } catch (Exception error) {
                android.util.Log.w("CinePulseUpdate", "APK indirilemedi: " + error);
                notifyJsApkUpdateProgress("error", 0, 0, 0, error.getMessage() == null ? "APK indirilemedi" : error.getMessage());
                return "ERR:" + (error.getMessage() == null ? error.getClass().getSimpleName() : error.getMessage());
            }
        }

        @JavascriptInterface
        public String getPermissionStatus() {
            try {
                boolean notifications = true;
                if (Build.VERSION.SDK_INT >= 33) {
                    notifications = checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED;
                }
                boolean canInstallApk = true;
                if (Build.VERSION.SDK_INT >= 26) {
                    canInstallApk = getPackageManager().canRequestPackageInstalls();
                }
                return new JSONObject()
                    .put("sdkInt", Build.VERSION.SDK_INT)
                    .put("notifications", notifications)
                    .put("canInstallApk", canInstallApk)
                    .toString();
            } catch (Exception e) {
                return "{}";
            }
        }

        @JavascriptInterface
        public boolean requestNotificationPermission() {
            try {
                if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    runOnUiThread(() -> requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_PERMISSION_REQUEST));
                    return true;
                }
            } catch (Exception ignored) {}
            notifyJsPermissionsChanged();
            return false;
        }

        @JavascriptInterface
        public boolean requestInstallPermission() {
            if (Build.VERSION.SDK_INT < 26) return false;
            runOnUiThread(() -> {
                try {
                    Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName()));
                    i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(i);
                } catch (Exception ignored) {}
            });
            return true;
        }

        @JavascriptInterface
        public boolean openPendingApkInstall() {
            try {
                File f = lastDownloadedApkFile;
                if (f == null || !f.exists() || f.length() <= 0) return false;
                if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
                    requestInstallPermission();
                    return false;
                }
                launchApkInstallIntent(MainActivity.this, f);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        /**
         * Gizli WebView'in çerez kavanozunu JS'e açar. Cloudflare `cf_clearance`
         * çerezi bu sayede HTTP katmanına taşınır; aksi halde her istek
         * challenge'ı baştan çözmeye çalışıp zaman aşımına düşüyor.
         */
        @JavascriptInterface
        public String getCookies(String url) {
            try {
                String c = CookieManager.getInstance().getCookie(url);
                return c == null ? "" : c;
            } catch (Exception e) { return ""; }
        }

        @JavascriptInterface
        public void setCookies(String url, String cookie) {
            try {
                if (url == null || cookie == null || cookie.isEmpty()) return;
                for (String part : cookie.split(";")) {
                    String p = part.trim();
                    if (!p.isEmpty()) CookieManager.getInstance().setCookie(url, p);
                }
                CookieManager.getInstance().flush();
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public String getDeviceStorageInfo() {            try {
                StatFs stats = new StatFs(Environment.getDataDirectory().getAbsolutePath());
                long total = stats.getTotalBytes();
                long free = stats.getAvailableBytes();
                return "{\"total\":" + total + ",\"free\":" + free + "}";
            } catch (Exception error) {
                return "";
            }
        }

        @JavascriptInterface
        public String saveJsonBackup(String json, String filename) {
            try {
                String safeName = (filename == null ? "cinepulse_yedek.json" : filename)
                        .replaceAll("[^a-zA-Z0-9._-]", "_");
                if (!safeName.endsWith(".json")) safeName += ".json";
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, "application/json");
                    values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/CinePulse");
                    Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) return "ERROR:Dosya Downloads klasörüne kaydedilemedi";
                    try (OutputStream output = getContentResolver().openOutputStream(uri)) {
                        if (output == null) throw new IllegalStateException("Dosya açılamadı");
                        output.write(json.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                        output.flush();
                    } catch (Exception error) {
                        getContentResolver().delete(uri, null, null);
                        throw error;
                    }
                } else {
                    File downloads = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (downloads == null || (!downloads.exists() && !downloads.mkdirs())) {
                        return "ERROR:İndirme klasörü oluşturulamadı";
                    }
                    try (FileOutputStream output = new FileOutputStream(new File(downloads, safeName))) {
                        output.write(json.getBytes(java.nio.charset.StandardCharsets.UTF_8));
                        output.flush();
                    }
                }
                return "OK";
            } catch (Exception error) {
                return "ERROR:" + (error.getMessage() == null ? "Yedek kaydedilemedi" : error.getMessage());
            }
        }
    }

    /**
     * CLOUDSTREAM3 EKLENTİ KÖPRÜSÜ (kullanıcı 2026-10-29).
     * JS tarafı: window.CinePulseCloudStream. Tüm metotlar senkron JSON string
     * döner (JS köprü metotları binder havuz iş parçacığında koşar; ağ işi
     * ana iş parçacığını bloklamaz). Mevcut köprü adlarıyla çakışmaması için
     * tümü 'cs' öneki + benzersiz addır — overload YOK (JS↔Java köprüsü
     * aşırı yüklemeleri çözemez; skill kuralı).
     * Dönüş şeması: {ok:true,...} / {ok:false, islem, tur, hata} — hata tipi
     * NoClassDefFoundError ise 'hata' alanı eksik FQN'i taşır.
     */
    public final class CloudStreamBridge {
        /** csAs havuzu: TEK thread — provider'lar (APIHolder static) thread-safe değil;
         *  serial çalışma hem güvenliği hem beklenen sırayı garanti eder. */
        private final java.util.concurrent.ExecutorService csHavuz =
            java.util.concurrent.Executors.newSingleThreadExecutor(r -> {
                Thread t = new Thread(r, "cs-asenkran");
                t.setDaemon(true);
                return t;
            });
        private synchronized void csDiskiHazirla() {
            if (csDiskYuklendi || csHost == null) return;
            csDiskYuklendi = true;
            try { csHost.disktekiEklentileriYenidenYukle(); } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public String csDurum() {
            try {
                csDiskiHazirla();
                return csHost.durum().toString();
            } catch (Throwable t) { return "{\"ok\":false,\"hata\":\"" + safeMsg(t) + "\"}"; }
        }

        /** .cs3 (zip içinde classes.dex + manifest.json) veya .apk eklentisini indirir ve yükler. */
        @JavascriptInterface
        public String csEklentiYukle(String url, String gorunenAd) {
            csDiskiHazirla();
            try { return csHost.apkYukle(url, gorunenAd).toString(); }
            catch (Throwable t) { return "{\"ok\":false,\"hata\":\"" + safeMsg(t) + "\"}"; }
        }

        @JavascriptInterface
        public String csEklentiListesi() {
            csDiskiHazirla();
            try { return csHost.listesi().toString(); }
            catch (Throwable t) { return "{\"ok\":false,\"hata\":\"" + safeMsg(t) + "\"}"; }
        }

        @JavascriptInterface
        public String csEklentiKaldir(String eklentiId) {
            try { return csHost.kaldir(eklentiId).toString(); }
            catch (Throwable t) { return "{\"ok\":false,\"hata\":\"" + safeMsg(t) + "\"}"; }
        }

        /** CloudStream repo.json manifestini indirir; KALEMLERİ LİSTER ( yüklemez). */
        @JavascriptInterface
        public String csRepoEkle(String repoUrl) {
            try { return csHost.repoEkle(repoUrl, false).toString(); }
            catch (Throwable t) { return "{\"ok\":false,\"hata\":\"" + safeMsg(t) + "\"}"; }
        }

        /** repo.json manifestini indirir ve TÜM eklenti APK'larını yükler (ağ yoğun). */
        @JavascriptInterface
        public String csRepoYukle(String repoUrl) {
            csDiskiHazirla();
            try { return csHost.repoEkle(repoUrl, true).toString(); }
            catch (Throwable t) { return "{\"ok\":false,\"hata\":\"" + safeMsg(t) + "\"}"; }
        }

        /** Sağlayıcının ana sayfa sekmeleri: sagId = 'eklentiId#sağlayıcıIndex'. */
        @JavascriptInterface
        public String csSaglayiciAnaSayfalar(String sagId) {
            csDiskiHazirla();
            try { return csHost.anaSayfalar(sagId).toString(); }
            catch (Throwable t) { return "{\"ok\":false,\"hata\":\"" + safeMsg(t) + "\"}"; }
        }

        @JavascriptInterface
        public String csAnaSayfaIcerik(String sagId, int sayfaIndex, int sayfa) {
            csDiskiHazirla();
            try { return csHost.anaSayfaIcerik(sagId, sayfaIndex, sayfa).toString(); }
            catch (Throwable t) { return "{\"ok\":false,\"hata\":\"" + safeMsg(t) + "\"}"; }
        }

        /** sagId boş veya '*' → tüm yüklü sağlayıcılarda arar. */
        @JavascriptInterface
        public String csAra(String sagId, String sorgu) {
            csDiskiHazirla();
            try { return csHost.ara(sagId, sorgu).toString(); }
            catch (Throwable t) { return "{\"ok\":false,\"hata\":\"" + safeMsg(t) + "\"}"; }
        }

        /** Arama/ana sayfa sonucundaki url'yi açar: {ad,tur,bolumler:[{veri,...}]}. */
        @JavascriptInterface
        public String csYukle(String sagId, String url) {
            csDiskiHazirla();
            try { return csHost.yukle(sagId, url).toString(); }
            catch (Throwable t) { return "{\"ok\":false,\"hata\":\"" + safeMsg(t) + "\"}"; }
        }

        /** loadLinks → ExtractorLink listesi: {linkler:[{ad,url,referer,kalite,tur}],altyazilar:[]}. */
        @JavascriptInterface
        public String csAkislar(String sagId, String veriUrl) {
            csDiskiHazirla();
            try { return csHost.akislar(sagId, veriUrl).toString(); }
            catch (Throwable t) { return "{\"ok\":false,\"hata\":\"" + safeMsg(t) + "\"}"; }
        }

        /* ---- Asenkran çağrılar (kullanıcı 2026-10-29): senkron cs* metodları
         * WebView JS thread'ini ağ süresi boyunca TAMAMEN blokluyordu — KAYNAKLAR
         * sekmesine girince uygulama donuyordu (kullanıcı şikâyeti, cihazda doğrulandı).
         * csAs ağ işini havuz thread'ine alır, sonucu window.__csCb(cbId, json) ile
         * geri döner (WebViewResolverBridge deseni). cbId [A-Za-z0-9_] olmalı. ---- */
        private java.util.Set<String> csAsIzin = new java.util.HashSet<>(java.util.Arrays.asList(
            "csAra", "csYukle", "csAkislar", "csRepoYukle", "csEklentiYukle", "csRepoEkle"));

        @JavascriptInterface
        public void csAs(final String cbId, final String metot, final String a1, final String a2) {
            if (cbId == null || !cbId.matches("[A-Za-z0-9_]{1,48}")
                || metot == null || !csAsIzin.contains(metot)) {
                csCbGonder(cbId, "{\"ok\":false,\"hata\":\"gecersiz csAs cagrisi\"}");
                return;
            }
            csHavuz.execute(() -> {
                String json;
                try {
                    csDiskiHazirla();
                    switch (metot) {
                        case "csAra":           json = csHost.ara(a1, a2).toString(); break;
                        case "csYukle":         json = csHost.yukle(a1, a2).toString(); break;
                        case "csAkislar":       json = csHost.akislar(a1, a2).toString(); break;
                        case "csRepoYukle":     json = csHost.repoEkle(a1, true).toString(); break;
                        case "csRepoEkle":      json = csHost.repoEkle(a1, false).toString(); break;
                        default /*csEklentiYukle*/: json = csHost.apkYukle(a1, a2).toString(); break;
                    }
                } catch (Throwable t) {
                    json = "{\"ok\":false,\"hata\":\"" + safeMsg(t) + "\"}";
                }
                csCbGonder(cbId, json);
            });
        }

        private void csCbGonder(String cbId, String json) {
            if (cbId == null || !cbId.matches("[A-Za-z0-9_]{1,48}")) return;
            final String literal = JSONObject.quote(json == null ? "" : json);
            runOnUiThread(() -> {
                try {
                    if (bridge == null || bridge.getWebView() == null) return;
                    bridge.getWebView().evaluateJavascript(
                        "window.__csCb && window.__csCb(" + JSONObject.quote(cbId) + "," + literal + ");", null);
                } catch (Exception ignored) {}
            });
        }

        private String safeMsg(Throwable t) {
            String m = t.getMessage() == null ? t.getClass().getSimpleName() : t.getMessage();
            return m.replace("\\", "\\\\").replace("\"", "'").replace("\n", " ");
        }
    }

    private void enqueueDownload(String url, String userAgent, String contentDisposition, String mimeType) {
        enqueueDownload(url, userAgent, contentDisposition, mimeType, false, null);
    }

    private long enqueueDownload(String url, String userAgent, String contentDisposition, String mimeType,
                                 boolean apkUpdate, String apkFileName) {
        Uri uri = Uri.parse(url);
        DownloadManager.Request request = new DownloadManager.Request(uri);
        String cookie = CookieManager.getInstance().getCookie(url);
        if (cookie != null && !cookie.isEmpty()) request.addRequestHeader("Cookie", cookie);
        if (userAgent != null && !userAgent.isEmpty()) request.addRequestHeader("User-Agent", userAgent);
        request.setMimeType(apkUpdate ? "application/vnd.android.package-archive" : mimeType);
        request.setTitle(apkUpdate ? "CinePulse güncellemesi" : URLUtil.guessFileName(url, contentDisposition, mimeType));
        request.setDescription(apkUpdate ? "Güncel APK indiriliyor" : "CinePulse bölüm indiriliyor");
        request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS,
                apkUpdate && apkFileName != null && apkFileName.endsWith(".apk")
                        ? apkFileName
                        : URLUtil.guessFileName(url, contentDisposition, mimeType));
        DownloadManager manager = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
        if (manager == null) throw new IllegalStateException("Android indirme servisi kullanılamıyor");
        long downloadId = manager.enqueue(request);
        if (apkUpdate) apkTamamlanmaAlicisiEkle();
        Cursor cursor = manager.query(new DownloadManager.Query().setFilterById(downloadId));
        if (cursor != null) {
            try {
                if (cursor.moveToFirst() && cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS)) == DownloadManager.STATUS_FAILED) {
                    throw new IllegalStateException("Android indirme kuyruğu isteği reddetti");
                }
            } finally {
                cursor.close();
            }
        }
        return downloadId;
    }

    /** Tamamlanma alıcısını (targetSdk 34+ flag zorunlu) tek kez kaydeder. */
    private void apkTamamlanmaAlicisiEkle() {
        if (apkReceiverRegistered) return;
        apkReceiverRegistered = true;
        try {
            ContextCompat.registerReceiver(this, apkDownloadReceiver,
                    new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
                    ContextCompat.RECEIVER_EXPORTED); // gönderici sistem DownloadProvider'ı (başka uygulama)
        } catch (Exception error) {
            apkReceiverRegistered = false;
            android.util.Log.w("CinePulseUpdate", "Tamamlanma alıcısı kaydedilemedi: " + error);
        }
    }

    private void notifyJsApkUpdateProgress(String status, int percent, long downloaded, long total, String message) {
        try {
            JSONObject obj = new JSONObject();
            obj.put("status", status == null ? "" : status);
            obj.put("percent", percent);
            obj.put("downloadedBytes", downloaded);
            obj.put("totalBytes", total);
            obj.put("message", message == null ? "" : message);
            final String literal = JSONObject.quote(obj.toString());
            runOnUiThread(() -> {
                try {
                    if (bridge == null || bridge.getWebView() == null) return;
                    bridge.getWebView().evaluateJavascript(
                        "window.__cpApkUpdateProgress && window.__cpApkUpdateProgress(" + literal + ");", null);
                } catch (Exception ignored) {}
            });
        } catch (Exception ignored) {}
    }

    private void stopApkProgressPolling() {
        try {
            if (apkProgressTask != null) {
                apkProgressTask.cancel(false);
                apkProgressTask = null;
            }
        } catch (Exception ignored) {}
    }

    private void startApkProgressPolling(final long id) {
        stopApkProgressPolling();
        notifyJsApkUpdateProgress("downloading", 0, 0, 0, "APK indirme hazırlanıyor...");
        apkProgressTask = apkProgressExec.scheduleWithFixedDelay(() -> {
            try {
                if (apkDownloadId != id) {
                    stopApkProgressPolling();
                    return;
                }
                DownloadManager manager = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                if (manager == null) return;
                Cursor cursor = manager.query(new DownloadManager.Query().setFilterById(id));
                if (cursor == null) return;
                try {
                    if (!cursor.moveToFirst()) return;
                    int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                    long dl = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                    long total = cursor.getLong(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                    int pct = total > 0 ? (int) Math.min(99, Math.round((dl * 100.0) / total)) : 0;
                    if (status == DownloadManager.STATUS_RUNNING || status == DownloadManager.STATUS_PENDING || status == DownloadManager.STATUS_PAUSED) {
                        String msg = status == DownloadManager.STATUS_PENDING
                            ? "İndirme sıraya alındı..."
                            : (status == DownloadManager.STATUS_PAUSED ? "İndirme bekliyor..." : (total > 0 ? "%" + pct + " indiriliyor..." : "İndiriliyor..."));
                        notifyJsApkUpdateProgress("downloading", pct, dl, total, msg);
                    }
                } finally {
                    cursor.close();
                }
            } catch (Exception ignored) {}
        }, 250, 350, TimeUnit.MILLISECONDS);
    }

    private void launchApkInstallIntent(Context context, File apkDosyasi) {
        Uri contentUri = FileProvider.getUriForFile(context, getPackageName() + ".fileprovider", apkDosyasi);
        Intent kurulum = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(contentUri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(kurulum);
    }

    /**
     * İndirme bitti: başarılıysa APK'yı FileProvider üzerinden açıp sistem
     * kurulum ekranını OTOMATİK başlatır; başarısızsa kullanıcıya net hata
     * verir. Dosyaya doğrudan erişilemezse (API 30+ kısıtları) önce uygulama
     * önbelleğine kopyalar.
     */
    private void apkIndirmeyiTamamla(Context context, long id) {
        stopApkProgressPolling();
        try {
            DownloadManager manager = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
            if (manager == null) return;
            Cursor cursor = manager.query(new DownloadManager.Query().setFilterById(id));
            int status = DownloadManager.STATUS_FAILED;
            String localUri = null;
            int reason = -1;
            if (cursor != null) {
                try {
                    if (cursor.moveToFirst()) {
                        status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                        localUri = cursor.getString(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_LOCAL_URI));
                        reason = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
                    }
                } finally {
                    cursor.close();
                }
            }
            if (status != DownloadManager.STATUS_SUCCESSFUL) {
                String mesaj = "Güncelleme indirilemedi (kod " + reason + "). İndirme yöneticisine izin verip tekrar deneyin.";
                notifyJsApkUpdateProgress("error", 0, 0, 0, mesaj);
                Toast.makeText(context, mesaj, Toast.LENGTH_LONG).show();
                return;
            }

            File apkDosyasi = null;
            if (localUri != null && localUri.startsWith("file:")) {
                File dogrudan = new File(Uri.parse(localUri).getPath());
                if (dogrudan.exists() && dogrudan.length() > 0) apkDosyasi = dogrudan;
            }
            if (apkDosyasi == null) {
                // Doğrudan erişim yok (kapsamlı depolama): indirme sağlayıcısından
                // uygulama önbelleğine aktar; AutoCloseInputStream pfd'yi kapatır.
                File kopya = new File(getCacheDir(), "cinepulse_guncelleme.apk");
                try (InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(manager.openDownloadedFile(id));
                     OutputStream out = new FileOutputStream(kopya)) {
                    byte[] tampon = new byte[65536];
                    int okunan;
                    while ((okunan = in.read(tampon)) > 0) out.write(tampon, 0, okunan);
                }
                if (kopya.length() <= 0) throw new IllegalStateException("APK kopyalanamadı");
                apkDosyasi = kopya;
            }

            lastDownloadedApkFile = apkDosyasi;
            long len = apkDosyasi.length();
            if (Build.VERSION.SDK_INT >= 26 && !getPackageManager().canRequestPackageInstalls()) {
                notifyJsApkUpdateProgress("needs-permission", 100, len, len, "APK indi; kurulum için bilinmeyen kaynak iznini onaylayın.");
                runOnUiThread(() -> {
                    try {
                        Intent permIntent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + getPackageName()));
                        permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(permIntent);
                    } catch (Exception ignored) {}
                });
                return;
            }

            launchApkInstallIntent(context, apkDosyasi);
            notifyJsApkUpdateProgress("ready", 100, len, len, "APK indirildi; kurulum ekranı açıldı.");
            Toast.makeText(context, "Güncelleme indirildi; kurulum ekranı açıldı.", Toast.LENGTH_LONG).show();
        } catch (Exception error) {
            android.util.Log.w("CinePulseUpdate", "APK açılamadı: " + error);
            notifyJsApkUpdateProgress("error", 0, 0, 0, "Güncelleme indirildi ancak açılamadı. Tekrar açmayı deneyin.");
            Toast.makeText(context,
                    "Güncelleme indirildi ama açılamadı. İndirilenler klasöründen cinepulse.apk dosyasına dokun.",
                    Toast.LENGTH_LONG).show();
        }
    }
}
