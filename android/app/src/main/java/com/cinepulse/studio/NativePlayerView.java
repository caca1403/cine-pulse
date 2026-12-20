package com.cinepulse.studio;

import android.app.Activity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import java.util.Map;

import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MimeTypes;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionOverride;
import androidx.media3.common.Tracks;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.source.MediaSource;
import androidx.media3.exoplayer.source.MergingMediaSource;
import androidx.media3.exoplayer.source.SingleSampleMediaSource;
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy;

/**
 * NATIVE OYNATICI — WebView'in yerine.
 *
 * NEDEN VAR (ölçülen, 2026-10-16): oynatma WebView `<video>` ile yapılıyordu.
 * Chromium HEVC/H.265 çözemiyor; cihazdaki yayınlarda `video.error.code = 4`
 * ("MEDIA_ELEMENT_ERROR: Format error") ve `networkState = 3` oluyordu, yani
 * kaynak listede görünüyor ama OYNATILAMIYORDU. Cihazın kendi çözücüsü HEVC
 * destekli (`c2.qti.hevc.decoder`), ama Chromium o çözücüye ulaşmıyor.
 *
 * ÇÖZÜM: ExoPlayer (Media3) doğrudan cihaz çözücüsünü kullanır. WebView
 * devre dışı kalır. Böylece H.264, H.265 ve HLS'in hepsi oynar.
 *
 * Aynı yaklaşımın doğru olduğu yer: Kodi eklentileri de tarayıcı kullanmaz,
 * native oynatıcı kullanır.
 */
final class NativePlayerView {

    private final MainActivity activity;
    private FrameLayout container;
    private android.view.TextureView dokuView;
    private androidx.media3.ui.PlayerView playerView;
    private ExoPlayer player;

    // ── Torrent oynatma zinciri (madde 6a/6b, kullanıcı 2026-10-28) ──────────
    // Tek etiket: magnet → TorrentBridge → 127.0.0.1 → buraya hep 'CinePulseTorrent'
    // ile loglanır (zincir bugün sessiz ölüyordu; tanısızlık başlı başına hataydı).
    static final String AKIS_TAG = "CinePulseTorrent";
    // 6a: uzantısız yerel akışta (http://127.0.0.1:port/f) MIME çıkarımı belirsiz
    // kalıyor, ProgressiveMediaSource reddediyor → siyah ekran. Düzeltme: DETERMİNİSTİK
    // aday zinciri — uzantı ipucu varsa O başta, yoksa MATROSKA → MPEG_4. Hata
    // olınca bir sonraki adayla yeniden hazırlanır; rastgele deneme YOK.
    private String[] adayMimeler = null;
    private int adayIndex = 0;
    private MediaItem aktifItem = null;
    private long aktifBaslangicMs = 0;
    // 6b: yerel köprü akışında (127.0.0.1) seek kapısı — hedef buffer'ın
    // gerisindeyse sarMAZ; önce hedef baytlar Range ile öncelikli indirilir,
    // dilim diskte/buffer'da olunca TEK seek atılır (hemen atan seek takılıyor).
    private boolean yerelTorrentAkisi = false;
    private String aktifAkisUrl = null;
    private final android.os.Handler seekIsci =
            new android.os.Handler(android.os.Looper.getMainLooper());

    NativePlayerView(MainActivity activity) {
        this.activity = activity;
    }

    /**
     * Yayını cihaz çözücüsüyle oynatır.
     *
     * GÖRÜNÜM: ExoPlayer'ın kendi kontrolleri KAPALI — yalnız görüntü üretilir.
     * Yüzey WebView'in ARKASINA eklenir; WebView saydam bırakıldığında
     * uygulamanın kendi player kontrolleri (başlık, ilerleme çubuğu, kaynak
     * listesi, çıkış) üstte görünmeye devam eder. Yani çözücü native,
     * arayüz tamamen CinePulse'un kendi arayüzü — Nuvio'daki gibi.
     */
    void play(final String url, final String title, final String headersJson) {
        play(url, title, headersJson, null, 0, null);
    }

    /**
     * Yayını altyazı ile birlikte oynatır.
     *
     * ALTYAZI NEDEN PLAY ANINDA VERİLİR (ölçülen hata, 2026-10-17): ExoPlayer'da
     * oynatma başladıktan sonra medya öğesine altyazı EKLENEMEZ. Bu yüzden
     * WebView tarafı altyazıyı önce çözer (OpenSubtitles v3), WebVTT'ye çevirir
     * ve metni buraya verir; burada geçici dosyaya yazılıp yayınla BİRLEŞTİRİLİR
     * (SingleSampleMediaSource + MergingMediaSource). Media3'ün CC düğmesi
     * böylece gerçekten çalışır: dil listesi, aç/kapa, "Yok".
     *
     * @param altyaziJson JSON dizi: [{"etiket":"Türkçe","dil":"tr","vtt":"WEBVTT…"}]
     */
    void play(final String url, final String title, final String headersJson, final String altyaziJson) {
        play(url, title, headersJson, altyaziJson, 0, null);
    }

    /**
     * Kaldığın yerden devam: startSaniye>0 ise ExoPlayer medyayı DOĞRUDAN o
     * saniyeden hazırlar (post-hoc seek'e güvenmez — WebView'a değil, native
     * oynatıcıya uygulanır, kullanıcı 2026-10-18).
     */
    void play(final String url, final String title, final String headersJson, final String altyaziJson, final double startSaniye) {
        play(url, title, headersJson, altyaziJson, startSaniye, null);
    }

    /**
     * Vizyona-stili logo dolgulu yükleme perdesi için opsiyonel logoUrl alır.
     * logoUrlParam null ise mevcut logoUrl korunur; boş string gelirse temizlenir.
     */
    void play(final String url, final String title, final String headersJson, final String altyaziJson, final double startSaniye, final String logoUrlParam) {
        if (activity == null || url == null || url.isEmpty()) return;
        if (logoUrlParam != null) {
            String trimmedLogo = logoUrlParam.trim();
            this.logoUrl = trimmedLogo.isEmpty() ? null : trimmedLogo;
        }
        final long baslangicMs = (long) (Math.max(0d, startSaniye) * 1000d);
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                // HER ZAMAN YATAY TAM EKRAN (kullanıcı kararı 2026-10-27):
                // oynatıcı dikeyde açılıp sonra dönmesin diye yön görünüm
                // kurulmadan ÖNCE istenir; MainActivity yön değişimini kendisi
                // karşılıyor (manifest configChanges), yani play kaybolmaz.
                try {
                    activity.setRequestedOrientation(
                            android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
                } catch (Exception ignored) {}
                // Yalnız yüzeyi bırak: yön yatay kalmalı (oynatıcı yeniden açılıyor).
                release(false);
                ilkKareGeldi = false;
                perdeFailoverGonderildi = false;
                perdeGecenSn = 0;
                perdeYuklenenLogoUrl = null;
                container = new FrameLayout(activity);
                container.setLayoutParams(new ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                container.setBackgroundColor(0xFF000000);
                container.setSystemUiVisibility(
                        View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                                | View.SYSTEM_UI_FLAG_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
                // Kapsayıcı tam ekran + JS bayrağı (konumlandırma yapılmasın).
                tamEkraniAyarla(true);

                // KULLANICI KARARI (2026-10-28, premium krom): stok Media3 çubuğu
                // kaldırıldı — video üstte tek başına; tüm kontroller özel çizilmiş
                // premium katmanda (Netflix düzeni, Stremio bölümleri): üst scrim
                // (geri + başlık + saat), yarım ekran çift dokunma ±10 sn, ince lime
                // scrubber, alt segment satırı (Altyazı·Ses·Hız·En-boy·İndir),
                // alttan açılan koyu sayfalar. Köprü API'si aynen durur.
                playerView = new androidx.media3.ui.PlayerView(activity);
                playerView.setUseController(false);
                playerView.setKeepContentOnPlayerReset(true);
                playerView.setShutterBackgroundColor(android.graphics.Color.TRANSPARENT);
                perdeBaslik = title;
                perdeKur();
                container.addView(playerView, new FrameLayout.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                kurChrome(title);
                kurSonrakiBolumKart();
                kurUykuPerdesi();
                oyuniciAyarlariUygula();

                // Çekirdek istek başlıklarını (Referen/User-Agent/Cookie) verirse
                // sunucu 403 dönebiliyor; HTTP veri kaynağına taşınır.
                Map headers = parseBasliklar(headersJson);
                androidx.media3.datasource.DefaultHttpDataSource.Factory httpFactory =
                        new androidx.media3.datasource.DefaultHttpDataSource.Factory()
                                .setAllowCrossProtocolRedirects(true);
                if (headers != null && !headers.isEmpty()) {
                    httpFactory.setDefaultRequestProperties(headers);
                }
                // ÖLÇÜLEN ÇÖKME (2026-10-25): http fabrikası HER şemaya verilirse
                // file:// alt yazılar da DefaultHttpDataSource'a girer →
                // "FileURLConnection cannot be cast to HttpURLConnection" → altyazısı
                // olan HER kaynak ölür. Alt yazı fabrikası ayrı verilir (file→
                // FileDataSource); http başlık+yönlendirme davranışı korunur.
                player = new ExoPlayer.Builder(activity)
                        // CDN'ler geçici 503 döndürebiliyor. Varsayılan 3 deneme
                        // çok kısa kalıyor; 5 deneme ile kesintiyi atlat, yine
                        // başarısızsa JS yedek hatta geçsin.
                        .setMediaSourceFactory(new DefaultMediaSourceFactory(httpFactory)
                                .setLoadErrorHandlingPolicy(new DefaultLoadErrorHandlingPolicy(5)))
                        .build();
                playerView.setPlayer(player);

                // MIME tipi ADRES UZANTISINDAN ÇIKARILAMAZ: yayınlar köprüden geçerken
                // `/api/hls_proxy?url=…` biçimine geliyor (uzantı yok), ExoPlayer
                // bunu "progressive" sanıp playlist'i çözmüyordu. Tip açıkça verilir.
                //
                // ÖLÇÜLEN HATA (2026-10-16, anizium): köprülenmiş HER adresi HLS
                // saymak, başlık isteyen MP4 yayınlarını da HLS sanıyor →
                // "Bu kaynak oynatılamadı" (mp4 baytları playlist sanıldı). Artık
                // köprünün İÇİNDEKİ gerçek adres (`url=` parametresi) incelenir.
                String mime = null;
                String kucuk = url.toLowerCase(java.util.Locale.ROOT);
                String icAdres = kucuk;
                int icBas = kucuk.indexOf("url=");
                if (icBas >= 0) {
                    try {
                        String ham = url.substring(icBas + 4);
                        int ampersand = ham.indexOf('&');
                        if (ampersand >= 0) ham = ham.substring(0, ampersand);
                        icAdres = java.net.URLDecoder.decode(ham, "UTF-8").toLowerCase(java.util.Locale.ROOT);
                    } catch (Exception ignored) { icAdres = kucuk; }
                }
                // UZANTISIZ HLS (2026-10-29): bazı CDN'ler master'ı ".txt" ile
                // sunuyor (ölçüldü: filmmakinesi → /txt/master.txt). Uzantıya
                // bakmak bu yayınları "bilinmeyen MIME" yapıp oynatmıyordu.
                if (icAdres.contains(".m3u8") || icAdres.contains(".m3u")
                        || icAdres.contains("master.txt") || icAdres.contains("/txt/master")
                        || icAdres.contains("playlist.txt")) mime = MimeTypes.APPLICATION_M3U8;
                else if (icAdres.contains(".mp4")) mime = MimeTypes.VIDEO_MP4;
                else if (icAdres.contains(".mkv")) mime = "video/x-matroska";
                else if (icAdres.contains(".webm")) mime = MimeTypes.VIDEO_WEBM;
                else if (icAdres.contains(".mpd")) mime = MimeTypes.APPLICATION_MPD;
                else if (kucuk.contains("/api/hls_proxy")) mime = MimeTypes.APPLICATION_M3U8;

                // ── madde 6a: yerel köprü akışında DETERMİNİSTİK kap zinciri ──
                // TorrentBridge yayını 'http://127.0.0.1:port/f' adresi taşır:
                // uzantı YOK → MIME çıkarımı belirsiz → ProgressiveMediaSource
                // reddedip siyah ekran üretiyordu (ölçüldü 2026-10-28). Artık
                // uzantı ipucuna göre (varsa o önce), yoksa MATROSKA → MPEG_4
                // sırasıyla DENER; her deneme loglanır, son aday da ölürse JS'ye
                // okunabilir hata gider (rastgele deneme yok).
                yerelTorrentAkisi = yerelKopruMu(url);
                aktifAkisUrl = url;
                adayMimeler = null; adayIndex = 0; aktifItem = null;
                if (yerelTorrentAkisi && (MimeTypes.VIDEO_MP4.equals(mime)
                        || "video/x-matroska".equals(mime))) {
                    // Uzantı ipucu var: yine de yanlışsa diğer container denenir.
                    adayMimeler = new String[] { mime,
                            MimeTypes.VIDEO_MP4.equals(mime) ? "video/x-matroska" : MimeTypes.VIDEO_MP4 };
                } else if (yerelTorrentAkisi && mime == null) {
                    adayMimeler = new String[] { "video/x-matroska", MimeTypes.VIDEO_MP4 };
                    mime = adayMimeler[0];
                }
                android.util.Log.i(AKIS_TAG, "play: url=" + (url.length() > 90 ? url.substring(0, 90) + "…" : url)
                        + " mime=" + mime + " kapAdaylari="
                        + (adayMimeler == null ? "-" : java.util.Arrays.toString(adayMimeler))
                        + " startMs=" + baslangicMs);

                // ── ALTYAZI: MediaItem'a BAĞLANIR (yeni Media3 boru hattı) ──
                // ÖLÇÜLEN ÇÖKME (2026-10-25, her kaynakta 1.3 sn): SingleSampleMediaSource
                // + MergingMediaSource "legacy" yoluydu; Media3 1.4 TextRenderer'ı
                // text/vtt örnekleriyle "Legacy decoding is disabled" atıyordu →
                // TÜM kaynaklar "Unexpected runtime error" ile ölüyordu. SubtitleConfiguration
                // doğrudan MediaItem'da verilir; DefaultMediaSourceFactory altyazıyı
                // SubtitleParserFactory'den geçirip application/x-media3-cues üretir.
                senkEtiketler.clear();
                senkDiller.clear();
                java.util.List<MediaItem.SubtitleConfiguration> altyazilar = altyaziKaynaklari(altyaziJson);
                MediaItem.Builder itemBuilder = new MediaItem.Builder().setUri(url);
                if (mime != null) itemBuilder.setMimeType(mime);
                if (!altyazilar.isEmpty()) itemBuilder.setSubtitleConfigurations(altyazilar);
                aktifItem = itemBuilder.build();      // 6a: aday rebuild buildUpon ile buradan
                aktifBaslangicMs = baslangicMs;
                player.setMediaItem(aktifItem, baslangicMs);
                // Altyazı İSTENEREK verildi: varsayılan olarak AÇIK gelsin.
                // Media3 altyazı parçalarını kendiliğinden seçmez; tercih
                // dilini bildirmek seçimi yapar (kullanıcı CC'den değiştirir).
                if (!altyazilar.isEmpty()) {
                    String hedefDil = altyaziDili(altyaziJson);
                    player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                            .setPreferredTextLanguage(hedefDil)
                            .setSelectUndeterminedTextLanguage(true)
                            .build());
                }
                player.prepare();
                // KALDIĞIN YERDEN DEVAM (kullanıcı 2026-10-18): başlangıç konumu
                // doğrudan ExoPlayer'a verilir — arka plandaki WebView <video>'ya
                // değil. setMediaItem(..., baslangicMs) başlangıç sarımını zaten
                // tanımlar; prepare öncesi ikinci seek aynı HLS manifestini iki
                // ayrı konumdan istemeye yol açıp devam oynatmasını dondurabiliyordu.
                player.setPlayWhenReady(true);
                ekranUyanikGuncelle();
                player.addListener(new Player.Listener() {
                    @Override public void onPlayerError(androidx.media3.common.PlaybackException error) {
                        // SİYAH EKRAN YAPMA: native oynatma tutmazsa kullanıcıya
                        // net sebep gösterilir ve player'a dönülür.
                        String ozet = hataOzeti(error);
                        android.util.Log.e(AKIS_TAG, "oynatıcı hatası: " + ozet
                                + " yerelTorrent=" + yerelTorrentAkisi + " aday=" + adayIndex);
                        // 6a: kap (container) yanlışı en olası kopuktu — deterministik
                        // aday zinciri varsa ÖNCE bir sonraki kap denenir; JS'ye
                        // ancak son aday da ölürse hata gider.
                        if (sonrakiKapaGec()) return;
                        ekranUyanikAyarla(false);
                        bildirHata("Bu kaynak oynatılamadı (codec/bağlantı: "
                                + ozet + "). Başka bir kaynak seç.");
                        // Hata halinde yalnız native yüzeyi kaldır. close() tam
                        // kapanış olayı cp-native-kapat da gönderir ve PlayerModal'ı
                        // kapatıp JS yedek kaynak geçişini iptal eder. Başarısız
                        // kaynağı JS işaretleyip listedeki sıradaki hatta geçecek.
                        close(false);
                    }

                    @Override public void onIsPlayingChanged(boolean isPlaying) {
                        ekranUyanikGuncelle();
                    }

                    @Override public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
                        ekranUyanikGuncelle();
                    }

                    @Override public void onPlaybackStateChanged(int state) {
                        // 6a: player durumu zincir logunda görünsün (sessiz ölüm yok).
                        if (yerelTorrentAkisi && player != null) {
                            try {
                                android.util.Log.i(AKIS_TAG, "player durumu: " + durumAdi(state)
                                        + " konum=" + player.getCurrentPosition()
                                        + " buffer=" + player.getBufferedPosition()
                                        + " sure=" + player.getDuration());
                            } catch (Exception ignored) {}
                        }
                        ekranUyanikGuncelle();
                        if (state == Player.STATE_READY && player != null) {
                            android.util.Log.i("CPResume", "READY pos=" + player.getCurrentPosition() + " start=" + baslangicMs + " dur=" + player.getDuration());
                            if (player.getPlayWhenReady()) {
                                ilkKareGeldi = true;
                            }
                            // Güvenlik ağı: frame olayı kaçarsa perde yine kalksın.
                            activity.runOnUiThread(() -> perdeKaldir());
                        }
                        if (state == Player.STATE_ENDED) {
                            ekranUyanikAyarla(false);
                            activity.runOnUiThread(() -> bolumSonuIsle());
                        }
                    }

                    @Override public void onRenderedFirstFrame() {
                        // İlk video frame geldi → perde artık gereksiz.
                        ilkKareGeldi = true;
                        activity.runOnUiThread(() -> perdeKaldir());
                    }
                });

                // Konumlandırma: yüzey yalnız videonun dikdörtgenini kaplar
                // (setBounds); play tam ekranda açıldığı için tam ekran.
                // KULLANICI KARARI (2026-10-28): TEK player native ExoPlayer —
                // DOM hiçbir şeyin üstüne binmeyecek. Container WebView'in
                // parent'ında EN SONA (en üste) eklenir; böylece video tüm
                // WebView'i (modal/backdrop dahil) kapatır. Geri tuşu close()
                // eder (MainActivity.onBackPressed).
                ViewGroup kok = kokBul((ViewGroup) activity.getWindow().getDecorView());
                kok.addView(container, new ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
                // Perde play başında container'dan ÖNCE eklendi → spinner video altında kalmasın.
                if (perdeOverlay != null) perdeOverlay.bringToFront();
                yuzeyArkada = true;
                // Üst çubuk (geri + ad) ARTIK YOK: kontrol katmanı DOM'da.
            }
        });
    }

    /** Oynatıcıyı kapatır ve WebView'e geri döner. */
    void close() {
        close(true);
    }

    private void close(final boolean notifyWeb) {
        if (activity == null) return;
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                release(notifyWeb);
            }
        });
    }

    /**
     * Yüzeyi videonun EKRAN DİKDÖRTGENİNE göre konumlandırır.
     *
     * NEDEN: Nuvio (Kodi) video'yu uygulamanın kendi player ekranının İÇİNDE
     * gösterir; ayrı bir oynatıcı ekranı yok. Biz de öyleyiz: WebView saydam,
     * native yüzey onun ALTINDA ve yalnız video alanının dikdörtgenini kaplar.
     * Böylece video, player'ımızın içinde "ekrana göre ölçek" görünür ve
     * başlık/ilerleme/kaynak listesi gibi TÜM kontrollerimiz yerinde kalır.
     *
     * @param l,t,r,b cihaz pikseli (WebView penceresi koordinatlarında)
     */
    void setBounds(int l, int t, int r, int b) {
        if (container == null) return;
        // TAM EKRANDA KONUMLANDIRMA YOK (kullanıcı kararı 2026-10-27): play artık
        // her zaman yatay tam ekran açılıyor; WebView'in eski (dikey) video
        // dikdörtgeni dayatılırsa video ekran ortasında küçük kalıyordu.
        if (tamEkranMi) return;
        final int width = Math.max(1, r - l);
        final int height = Math.max(1, b - t);
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                if (container == null) return;
                ViewGroup decor = (ViewGroup) activity.getWindow().getDecorView();
                ViewGroup.LayoutParams lp = container.getLayoutParams();
                if (!(lp instanceof ViewGroup.MarginLayoutParams)) {
                    lp = new ViewGroup.MarginLayoutParams(width, height);
                }
                lp.width = width;
                lp.height = height;
                if (lp instanceof ViewGroup.MarginLayoutParams) {
                    ViewGroup.MarginLayoutParams mp = (ViewGroup.MarginLayoutParams) lp;
                    mp.setMargins(l, t, 0, 0);
                }
                container.setLayoutParams(lp);
                if (dokuView != null) {
                    dokuView.requestLayout();
                }
            }
        });
    }

    // ── DOM kontrollerinden gelen komutlar ────────────────────────────────
    // Player'ın butonları gizli <video>'yu değil NATIVE oynatıcıyı yönetir.
    //
    // ÖLÇÜLEN HATA (2026-10-18, resume testi): @JavascriptInterface metotları
    // WebView köprü thread'inde koşar; Media3 Player yalnız KENDİ thread'inden
    // (ana thread) çağrılabilir. Doğrudan çağrılar "Player is accessed on the
    // wrong thread" fırlatıyordu → JS yedekçisi konumu hiç okuyamıyor, kaldığın
    // yerden saramıyordu. Tümü ana thread'e köprülenir; okuyucular sonucu
    // bekler (kısa latch), yazıcılar sıraya girer.
    private void anaThread(boolean bekle, Runnable is) {
        if (android.os.Looper.myLooper() == android.os.Looper.getMainLooper()) { is.run(); return; }
        final java.util.concurrent.CountDownLatch lata = new java.util.concurrent.CountDownLatch(1);
        activity.runOnUiThread(new Runnable() {
            @Override public void run() { try { is.run(); } finally { lata.countDown(); } }
        });
        if (bekle) { try { lata.await(400, java.util.concurrent.TimeUnit.MILLISECONDS); } catch (InterruptedException ignored) {} }
    }

    boolean oynatiliyorMu() {
        final boolean[] sonuc = {false};
        anaThread(true, new Runnable() {
            @Override public void run() { sonuc[0] = player != null && player.isPlaying(); }
        });
        return sonuc[0];
    }
    boolean yukleniyorMu() {
        final boolean[] sonuc = {false};
        anaThread(true, new Runnable() {
            @Override public void run() {
                sonuc[0] = player != null && player.getPlayWhenReady()
                        && player.getPlaybackState() == Player.STATE_BUFFERING;
            }
        });
        return sonuc[0];
    }
    void oynat() {
        anaThread(false, new Runnable() {
            @Override public void run() {
                if (uykuModuAktif) uykuPerdesiKapat();
                if (player != null) player.setPlayWhenReady(true);
                ekranUyanikGuncelle();
            }
        });
    }
    void durdur() {
        anaThread(false, new Runnable() {
            @Override public void run() {
                if (player != null) player.setPlayWhenReady(false);
                ekranUyanikGuncelle();
            }
        });
    }
    void ilerle(double saniye) {
        final long ms = (long) (saniye * 1000);
        anaThread(false, new Runnable() {
            @Override public void run() { guvenliSar(ms); }
        });
    }
    void atla(double saniye) {
        anaThread(false, new Runnable() {
            @Override public void run() {
                if (player == null) return;
                long hedef = player.getCurrentPosition() + (long) (saniye * 1000);
                long sure = player.getDuration();
                if (sure > 0 && hedef > sure - 3000) hedef = Math.max(0, sure - 3000);
                if (hedef < 0) hedef = 0;
                guvenliSar(hedef);
            }
        });
    }
    double konumMs() {
        final long[] sonuc = {0};
        anaThread(true, new Runnable() {
            @Override public void run() { if (player != null) sonuc[0] = player.getCurrentPosition(); }
        });
        return sonuc[0];
    }
    double sureMs() {
        final long[] sonuc = {0};
        anaThread(true, new Runnable() {
            @Override public void run() { if (player != null) sonuc[0] = player.getDuration(); }
        });
        long d = sonuc[0];
        return d == 9223372036854775807L ? 0 : d;
    }

    void hiz(final double kat) {
        anaThread(false, new Runnable() {
            @Override public void run() {
                if (player == null) return;
                try { player.setPlaybackSpeed((float) Math.max(0.25, Math.min(3, kat))); } catch (Exception ignored) {}
            }
        });
    }

    void ses(final double seviye) {
        anaThread(false, new Runnable() {
            @Override public void run() {
                if (player == null) return;
                try { player.setVolume((float) Math.max(0, Math.min(1, seviye))); } catch (Exception ignored) {}
            }
        });
    }

    // ── İZ (SES/ALTYAZI) SEÇİMİ — kontrol katmanı DOM'da ─────────────────
    // Stremio mimarisi: parça listesi ve seçim WebView DOM'unda çizilir,
    // uygulama yalnız ExoPlayer'ın parça seçimine yazar. "i" düz indekstir:
    // aynı türün (ses ya da altyazı) parçaları sırayla 0,1,2… numaralanır —
    // izlerJson() ile izSec() AYNI sayımı kullanır.
    private static final String BOS_IZLER = "{\"ses\":[],\"alt\":[]}";

    /** DOM için iz listesi: {"ses":[{"i","ad","aktif"}],"alt":[…]} */
    String izlerJson() {
        final String[] sonuc = {BOS_IZLER};
        anaThread(true, new Runnable() {
            @Override public void run() {
                if (player == null) return;
                try {
                    org.json.JSONArray ses = new org.json.JSONArray();
                    org.json.JSONArray alt = new org.json.JSONArray();
                    Tracks izler = player.getCurrentTracks();
                    for (Tracks.Group grup : izler.getGroups()) {
                        boolean sesMi = grup.getType() == C.TRACK_TYPE_AUDIO;
                        if (!sesMi && grup.getType() != C.TRACK_TYPE_TEXT) continue;
                        org.json.JSONArray hedef = sesMi ? ses : alt;
                        for (int t = 0; t < grup.length; t++) {
                            androidx.media3.common.Format bicim = grup.getTrackFormat(t);
                            // Aynı ad zinciri native sheet'le ortak (dil tahmini + JS ipucu).
                            String ad = adVer(bicim, hedef.length(), sesMi);
                            hedef.put(new org.json.JSONObject()
                                    .put("i", hedef.length())
                                    .put("ad", ad)
                                    .put("aktif", grup.isSelected() && grup.isTrackSelected(t)));
                        }
                    }
                    sonuc[0] = new org.json.JSONObject().put("ses", ses).put("alt", alt).toString();
                } catch (Exception ignored) {}
            }
        });
        return sonuc[0];
    }

    /**
     * İz seçer. tur "ses" → ses parçası, "alt" → altyazı parçası.
     * "alt" için i < 0 → altyazı KAPATILIR (DOM'daki "Yok" satırı).
     */
    void izSec(final String tur, final int i) {
        anaThread(false, new Runnable() {
            @Override public void run() {
                if (player == null) return;
                try {
                    boolean sesMi = "ses".equals(tur);
                    int tip = sesMi ? C.TRACK_TYPE_AUDIO : C.TRACK_TYPE_TEXT;
                    if (i < 0) {
                        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                                .setTrackTypeDisabled(tip, true).build());
                        return;
                    }
                    int sayac = 0;
                    for (Tracks.Group grup : player.getCurrentTracks().getGroups()) {
                        if (grup.getType() != tip) continue;
                        for (int t = 0; t < grup.length; t++, sayac++) {
                            if (sayac != i) continue;
                            player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                                    .setTrackTypeDisabled(tip, false)
                                    .setOverrideForType(new TrackSelectionOverride(
                                            grup.getMediaTrackGroup(), t))
                                    .build());
                            return;
                        }
                    }
                } catch (Exception ignored) {}
            }
        });
    }

    /** Görüntü oranı: "fit" (tam sığdır) | "zoom" (kırparak doldur) | "fill" (esnet). */
    void oran(final String mod) {
        anaThread(false, new Runnable() {
            @Override public void run() {
                if (playerView == null) return;
                int m = androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_FIT;
                if ("zoom".equals(mod)) m = androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_ZOOM;
                else if ("fill".equals(mod)) m = androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_FILL;
                try { playerView.setResizeMode(m); } catch (Exception ignored) {}
            }
        });
    }

    /** Yalnız TorrentBridge'in gerçek dosya akışı mı? Yerel HLS vekili de
     *  127.0.0.1 kullanır ama dosya aralığı/ torrent seek mantığı uygulanamaz. */
    private static boolean yerelKopruMu(String url) {
        try {
            java.net.URI uri = java.net.URI.create(String.valueOf(url));
            String host = String.valueOf(uri.getHost()).toLowerCase(java.util.Locale.ROOT);
            String path = String.valueOf(uri.getPath()).toLowerCase(java.util.Locale.ROOT);
            boolean loopback = "127.0.0.1".equals(host) || "localhost".equals(host) || "[::1]".equals(host);
            return loopback && "/f".equals(path);
        } catch (Exception e) { return false; }
    }

    private static String durumAdi(int state) {
        switch (state) {
            case Player.STATE_IDLE: return "IDLE";
            case Player.STATE_BUFFERING: return "BUFFERING";
            case Player.STATE_READY: return "READY";
            case Player.STATE_ENDED: return "ENDED";
            default: return "?" + state;
        }
    }

    /**
     * 6a: deterministik kap zincirinde bir sonraki MIME adayına geç: aynı
     * MediaItem buildUpon().setMimeType() ile yeniden kurulur (altyazı
     * konfigürasyonu korunur), hazırlanır ve oynatılır. Aday kalmadıysa false.
     * (Media3 1.4.1 javap: MediaItem.buildUpon()→Builder, Builder.setMimeType — doğrulandı.)
     */
    private boolean sonrakiKapaGec() {
        if (adayMimeler == null || aktifItem == null || player == null) return false;
        if (adayIndex + 1 >= adayMimeler.length) return false;
        adayIndex++;
        try {
            MediaItem yeni = aktifItem.buildUpon().setMimeType(adayMimeler[adayIndex]).build();
            aktifItem = yeni;
            android.util.Log.i(AKIS_TAG, "kap denemesi [" + adayIndex + "]: "
                    + adayMimeler[adayIndex] + " ile yeniden hazırlanıyor");
            player.setMediaItem(yeni, aktifBaslangicMs);
            player.prepare();
            player.setPlayWhenReady(true);
            return true;
        } catch (Exception e) {
            android.util.Log.e(AKIS_TAG, "aday yeniden kurulumu başarısız", e);
            return false;
        }
    }

    /**
     * 6b (kullanıcı 2026-10-28): yerel torrent akışında güvenli seek.
     * Kök sebep: seek hedefi henüz indirilmedi ve motor sıralı okuyor — hemen
     * atılan seek takılıyor. Kapı: hedef bufferedPosition'ın GERİSİNDEYSE
     * sarılmaz; önce hedef baytlar için ayrı bir Range isteği ateşlenir
     * (TorrentBridge o pencerenin parçalarını TOP önceliğe alır; oynatma bu
     * arada mevcut konumda sürer), hedef dilim diskte tamamlanınca veya buffer
     * hedefi kapsayınca TEK seek atılır. Üst sınır 20 sn — sonra zorla sar
     * (ExoPlayer zaten kendi yeniden-denemesini yapar). Torrent dışı akışlarda
     * davranış BİREBİR eski gibi: anında seek.
     */
    private void guvenliSar(final long hedefMs) {
        if (player == null) return;
        if (!yerelTorrentAkisi) { player.seekTo(hedefMs); return; }
        seekIsci.removeCallbacksAndMessages(null); // yeni seek önceliklidir (tek seek ilkesi)
        final long sure = player.getDuration();
        final long tampon = player.getBufferedPosition();
        android.util.Log.i(AKIS_TAG, "seek isteği: hedef=" + hedefMs + "ms tampon=" + tampon
                + " sure=" + sure);
        boolean tamponda = tampon != C.POSITION_UNSET && hedefMs <= tampon + 500;
        if (sure == C.TIME_UNSET || sure <= 0 || tamponda) {
            // Süre bilinmiyorsa ms→bayt eşlemi yapılamaz: kaplama yok, doğrudan sar.
            if (!tamponda) android.util.Log.w(AKIS_TAG, "seek: süre bilinmiyor — kapısız doğrudan sar");
            player.seekTo(hedefMs);
            return;
        }
        // Hedef buffer dışında: bayt hedefini Range ile öncelikli indir; dilim
        // hazır olur olmaz (veya tampon hedefi kapsayınca) sar.
        final java.util.concurrent.atomic.AtomicBoolean dilimHazir =
                new java.util.concurrent.atomic.AtomicBoolean(false);
        hedefDilimOnIndir(hedefMs, sure, dilimHazir);
        final long son = System.currentTimeMillis() + 20000L;
        seekIsci.post(new Runnable() {
            @Override public void run() {
                if (player == null) return;
                long b = player.getBufferedPosition();
                boolean hazir = (b != C.POSITION_UNSET && b + 500 >= hedefMs) || dilimHazir.get();
                boolean asim = System.currentTimeMillis() > son;
                if (hazir || asim) {
                    android.util.Log.i(AKIS_TAG, "seek uygulandı: hedef=" + hedefMs + " tampon=" + b
                            + " dilimHazir=" + dilimHazir.get() + (asim && !hazir ? " (20sn sonu, zorla)" : ""));
                    player.seekTo(hedefMs);
                } else {
                    seekIsci.postDelayed(this, 400);
                }
            }
        });
    }

    /**
     * 6b: hedef bayta arka plan Range isteği (torrentYerel sözleşmesi: sunucu
     * istenen aralığın parçalarını TOP önceliğe alır). Dosya boyutu küçük bir
     * bytes=0-0 isteğinin Content-Range'inden okunur; ms→bayt eşlemi süre
     * oranıyla yapılır. Bu istek TAMAMLANINCA hedef dilim diskte demektir →
     * oynatıcının kendi Range isteği diskten okur, seek takılmaz.
     */
    private void hedefDilimOnIndir(final long hedefMs, final long sureMs,
                                   final java.util.concurrent.atomic.AtomicBoolean dilimHazir) {
        final String url = aktifAkisUrl;
        if (url == null) { dilimHazir.set(true); return; }
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    long boyut = -1;
                    java.net.HttpURLConnection k = (java.net.HttpURLConnection)
                            new java.net.URL(url).openConnection();
                    k.setRequestProperty("Range", "bytes=0-0");
                    k.setConnectTimeout(5000);
                    k.setReadTimeout(15000);
                    String cr = k.getHeaderField("Content-Range");
                    if (cr != null && cr.contains("/")) {
                        try { boyut = Long.parseLong(cr.substring(cr.lastIndexOf('/') + 1).trim()); }
                        catch (Exception ignored) {}
                    }
                    k.disconnect();
                    if (boyut <= 0) {
                        android.util.Log.w(AKIS_TAG, "ön-indirme: boyut öğrenilemedi — seek kapısız");
                        return; // dilimHazir zaten true olacak finally'de
                    }
                    long bayt = (long) ((double) hedefMs / sureMs * boyut);
                    long a = Math.max(0, bayt - 512 * 1024);
                    long b2 = Math.min(boyut - 1, bayt + 3L * 1024 * 1024);
                    android.util.Log.i(AKIS_TAG, "hedef dilim ön-indiriliyor: " + a + "-" + b2
                            + "/" + boyut + " (hedef=" + hedefMs + "ms)");
                    java.net.HttpURLConnection k2 = (java.net.HttpURLConnection)
                            new java.net.URL(url).openConnection();
                    k2.setRequestProperty("Range", "bytes=" + a + "-" + b2);
                    k2.setConnectTimeout(5000);
                    k2.setReadTimeout(120000);
                    java.io.InputStream in = k2.getInputStream();
                    byte[] tmp = new byte[64 * 1024];
                    long okunan = 0;
                    int r;
                    while ((r = in.read(tmp)) > 0) okunan += r;
                    in.close();
                    k2.disconnect();
                    android.util.Log.i(AKIS_TAG, "hedef dilim hazır: " + okunan + " bayt");
                } catch (Exception e) {
                    android.util.Log.w(AKIS_TAG, "ön-indirme başarısız (seek yine deneneyecek): " + e);
                } finally {
                    dilimHazir.set(true);
                }
            }
        }, "cp-seek-onindir").start();
    }

    private static String hataOzeti(androidx.media3.common.PlaybackException error) {
        try {
            // Tam iz logcat'e: "Unexpected runtime error" hiç bir şey anlatmıyor;
            // gerçek sebep cause zincirinde (ölçüldü 2026-10-25, tüm kaynaklar).
            android.util.Log.e("CPNativeHata", "tam hata zinciri", error);
            String m = String.valueOf(error.getMessage());
            Throwable c = error.getCause();
            while (c != null) {
                m = c.getClass().getSimpleName() + ": " + String.valueOf(c.getMessage());
                c = c.getCause();
            }
            return m.length() > 90 ? m.substring(0, 90) + "…" : m;
        } catch (Exception e) {
            return "bilinmeyen";
        }
    }

    /** JS'ye olay gönderir: player kendi uyarısını gösterir (siyah ekran yok). */
    private void bildirHata(final String mesaj) {
        try {
            if (bridgeForJs() == null) return;
            final String json = mesaj.replace("\\", "\\\\").replace("\"", "\\\"");
            bridgeForJs().post(new Runnable() {
                @Override public void run() {
                    bridgeForJs().evaluateJavascript(
                            "window.dispatchEvent(new CustomEvent('cp-native-hata',{detail:'" + json + "'}))", null);
                }
            });
        } catch (Exception ignored) {}
    }

    private android.webkit.WebView bridgeForJs() {
        try {
            return activity.bridgeForPlayer() != null ? activity.bridgeForPlayer().getWebView() : null;
        } catch (Exception e) { return null; }
    }

    private void tamEkranDegistir() {
        try {
            boolean yatay = activity.getResources().getConfiguration().orientation
                    == android.content.res.Configuration.ORIENTATION_LANDSCAPE;
            activity.setRequestedOrientation(yatay
                    ? android.content.pm.ActivityInfo.SCREEN_ORIENTATION_PORTRAIT
                    : android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
            if (container != null) {
                container.setSystemUiVisibility(
                        View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                                | View.SYSTEM_UI_FLAG_FULLSCREEN
                                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
            }
        } catch (Exception ignored) {}
    }

    // ── TAM EKRAN ────────────────────────────────────────────────────────
    // Buton artık DOM'da; burada yalnız istenen durum uygulanır:
    // yön + kapsayıcı boyutu + sistem barları.
    private boolean tamEkranMi = false;
    private int[] sonSinirlar = null;

    /** Tam ekranı istenen duruma getirir (durumun kendisi çağıranda tutulur). */
    void tamEkraniAyarla(boolean tamEkran) {
        try {
            if (container == null) return;
            if (tamEkran) {
                // Normal → TAM EKRAN
                ViewGroup.LayoutParams lp = container.getLayoutParams();
                if (lp instanceof ViewGroup.MarginLayoutParams) {
                    ViewGroup.MarginLayoutParams m = (ViewGroup.MarginLayoutParams) lp;
                    sonSinirlar = new int[]{ m.width, m.height, m.leftMargin, m.topMargin };
                }
                lp.width = ViewGroup.LayoutParams.MATCH_PARENT;
                lp.height = ViewGroup.LayoutParams.MATCH_PARENT;
                if (lp instanceof ViewGroup.MarginLayoutParams) {
                    ((ViewGroup.MarginLayoutParams) lp).setMargins(0, 0, 0, 0);
                }
                container.setLayoutParams(lp);
                tamEkranMi = true;
                activity.setRequestedOrientation(android.content.pm.ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE);
                cutoutKenarlariKullan(true);
            } else {
                // TAM EKRAN → normal (eski dikdörtgene dön)
                ViewGroup.LayoutParams lp = container.getLayoutParams();
                if (sonSinirlar != null) {
                    lp.width = sonSinirlar[0];
                    lp.height = sonSinirlar[1];
                    if (lp instanceof ViewGroup.MarginLayoutParams) {
                        ((ViewGroup.MarginLayoutParams) lp).setMargins(sonSinirlar[2], sonSinirlar[3], 0, 0);
                    }
                }
                container.setLayoutParams(lp);
                tamEkranMi = false;
                yonelimiGeriAl();
                cutoutKenarlariKullan(false);
            }
            // Tam ekranda WebView konumlandırmayı BIRAKIR (yoksa video küçük kalır).
            jsCalistir("window.__cpNativeTamEkran = " + tamEkranMi + ";");
            // Tam ekranda immersive; normalde bayraklar temizlenir → durum/gezinme barları geri gelir.
            container.setSystemUiVisibility(tamEkranMi
                    ? (View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY)
                    : View.SYSTEM_UI_FLAG_VISIBLE);
        } catch (Exception ignored) {}
    }

    /** Tam ekranda çentik/kamera kenarını da kullan (yatayda yan siyah şerit kalmasın). */
    private void cutoutKenarlariKullan(boolean ac) {
        try {
            if (android.os.Build.VERSION.SDK_INT < 28) return;
            android.view.WindowManager.LayoutParams wlp = activity.getWindow().getAttributes();
            wlp.layoutInDisplayCutoutMode = ac
                    ? android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES
                    : android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
            activity.getWindow().setAttributes(wlp);
        } catch (Exception ignored) {}
    }

    /** Durumu çevirir (eski çağrı yerleri için). */
    void tamEkraniDegistir() { tamEkraniAyarla(!tamEkranMi); }

    /** Tam ekran ↔ normal arasında geçer (yatay yön + immersive). */
    private void jsCalistir(String kod) {
        try {
            android.webkit.WebView wv = bridgeForJs();
            if (wv != null) wv.post(new Runnable() {
                @Override public void run() { try { wv.evaluateJavascript(kod, null); } catch (Exception ignored) {} }
            });
        } catch (Exception ignored) {}
    }

    // ── YÜKLEME PERDESİ (Vizyona-stili logo alttan-üste dolgu + kaynak geçişi) ──
    private static final long PERDE_TIMEOUT_MS = 15_000L;
    private volatile String backdropUrl = null;
    private volatile String logoUrl = null;
    private volatile String perdeYuklenenLogoUrl = null;
    private volatile boolean ilkKareGeldi = false;
    private volatile boolean perdeFailoverGonderildi = false;
    private long sonGeriBasimMs = 0L;
    private int perdeGecenSn = 0;
    private final android.os.Handler perdeHandler = new android.os.Handler(android.os.Looper.getMainLooper());
    private android.animation.ValueAnimator perdeLogoAnimator = null;

    private android.widget.FrameLayout perdeOverlay = null;
    private LogoDolguView perdeLogoView = null;
    private android.widget.TextView perdeBaslikView = null;
    private android.widget.TextView perdeAltBaslikView = null;
    private android.widget.TextView perdeDurumMetni = null;
    /** Perdede sol üstte görünen içerik adı (ilk karede perdeyle gider). */
    private String perdeBaslik = null;

    /** Şeffaf dizi/film logosunu (yoksa CinePulse marka yazısını) alttan üste doldurarak çizer. */
    private static final class LogoDolguView extends View {
        private android.graphics.Bitmap logoBitmap = null;
        private float progress = 0f;
        private final android.graphics.Paint dimPaint = new android.graphics.Paint(
                android.graphics.Paint.ANTI_ALIAS_FLAG | android.graphics.Paint.FILTER_BITMAP_FLAG);
        private final android.graphics.Paint fullPaint = new android.graphics.Paint(
                android.graphics.Paint.ANTI_ALIAS_FLAG | android.graphics.Paint.FILTER_BITMAP_FLAG);
        private final android.graphics.Paint textPaint = new android.graphics.Paint(
                android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.RectF dstRect = new android.graphics.RectF();
        private final float density;

        LogoDolguView(android.content.Context ctx) {
            super(ctx);
            density = ctx.getResources().getDisplayMetrics().density;
            dimPaint.setAlpha(58);
            fullPaint.setAlpha(255);
            textPaint.setTypeface(android.graphics.Typeface.create("sans-serif", android.graphics.Typeface.BOLD));
            textPaint.setTextSize(42f * density);
        }

        void setBitmap(android.graphics.Bitmap bm) {
            this.logoBitmap = bm;
            invalidate();
        }

        void setProgress(float p) {
            float clamped = Math.max(0f, Math.min(1f, p));
            if (Math.abs(clamped - this.progress) < 0.001f) return;
            this.progress = clamped;
            invalidate();
        }

        @Override
        protected void onDraw(android.graphics.Canvas canvas) {
            super.onDraw(canvas);
            int vw = getWidth();
            int vh = getHeight();
            if (vw <= 0 || vh <= 0) return;

            if (logoBitmap != null && !logoBitmap.isRecycled()) {
                float bw = logoBitmap.getWidth();
                float bh = logoBitmap.getHeight();
                if (bw > 0f && bh > 0f) {
                    float availW = Math.max(1f, vw - 24f * density);
                    float availH = Math.max(1f, vh - 12f * density);
                    float scale = Math.min(availW / bw, availH / bh);
                    float dw = bw * scale;
                    float dh = bh * scale;
                    float left = (vw - dw) / 2f;
                    float top = (vh - dh) / 2f;
                    dstRect.set(left, top, left + dw, top + dh);

                    canvas.drawBitmap(logoBitmap, null, dstRect, dimPaint);
                    float clipTop = dstRect.bottom - dstRect.height() * progress;
                    canvas.save();
                    canvas.clipRect(dstRect.left, clipTop, dstRect.right, dstRect.bottom);
                    canvas.drawBitmap(logoBitmap, null, dstRect, fullPaint);
                    canvas.restore();
                    return;
                }
            }

            // Fallback: styled "CinePulse" marka yazısı (alttan üste dolgu efektiyle).
            String p1 = "Cine";
            String p2 = "Pulse";
            float w1 = textPaint.measureText(p1);
            float w2 = textPaint.measureText(p2);
            float totalW = w1 + w2;
            android.graphics.Paint.FontMetrics fm = textPaint.getFontMetrics();
            float textH = fm.descent - fm.ascent;
            float startX = (vw - totalW) / 2f;
            float textTop = (vh - textH) / 2f;
            float textBottom = textTop + textH;
            float baseline = textTop - fm.ascent;

            textPaint.setColor(0x38F8FAFC);
            canvas.drawText(p1, startX, baseline, textPaint);
            textPaint.setColor(0x38DFFF76);
            canvas.drawText(p2, startX + w1, baseline, textPaint);

            float clipTop = textBottom - textH * progress;
            canvas.save();
            canvas.clipRect(startX - 4f, clipTop, startX + totalW + 4f, textBottom + 4f);
            textPaint.setColor(0xFFF8FAFC);
            canvas.drawText(p1, startX, baseline, textPaint);
            textPaint.setColor(0xFFDFFF76);
            canvas.drawText(p2, startX + w1, baseline, textPaint);
            canvas.restore();
        }
    }

    /** JS köprüsü: bir sonraki (ve varsa mevcut) oynatmanın backdrop'ını saklar. */
    void backdropAyarla(String url) {
        backdropUrl = (url != null && !url.isEmpty()) ? url : null;
    }

    /** JS köprüsü: yükleme perdesindeki şeffaf dizi/film logosunu ayarlar. */
    void logoAyarla(String url) {
        final String temiz = (url != null && !url.trim().isEmpty()) ? url.trim() : null;
        logoUrl = temiz;
        if (perdeOverlay == null || activity == null) return;
        final android.widget.FrameLayout ov = perdeOverlay;
        activity.runOnUiThread(() -> {
            if (perdeOverlay != ov) return;
            if (temiz == null) {
                perdeYuklenenLogoUrl = null;
                if (perdeLogoView != null) perdeLogoView.setBitmap(null);
                return;
            }
            perdeLogoYukle(ov, temiz);
        });
    }

    private int kaynakSayisi() {
        return Math.max(sonKaynaklar.size(), sonDublajAdet + sonAltyaziAdet);
    }

    private boolean baskaKaynakVar() {
        return sonKalanKaynakAdet >= 0 ? sonKalanKaynakAdet > 0 : kaynakSayisi() > 1;
    }

    private void perdeUstGuncelle() {
        if (perdeBaslikView != null) {
            String baslik = (sonTemizBaslik != null && !sonTemizBaslik.trim().isEmpty())
                    ? sonTemizBaslik.trim()
                    : ((perdeBaslik != null && !perdeBaslik.trim().isEmpty())
                            ? perdeBaslik.trim()
                            : "CinePulse");
            perdeBaslikView.setText(baslik);
        }
        if (perdeAltBaslikView != null) {
            String alt = sonDizi
                    ? ("S" + sonSezon + " \u00B7 B" + sonBolum)
                    : "Film";
            perdeAltBaslikView.setText(alt);
        }
    }

    private void perdeDurumGuncelle() {
        if (perdeDurumMetni == null) return;
        if (perdeFailoverGonderildi) {
            perdeDurumMetni.setText("Başka kaynağa geçiliyor\u2026");
            return;
        }
        String alias = (sonAktifKaynak != null && !sonAktifKaynak.trim().isEmpty())
                ? sonAktifKaynak.trim()
                : "Kaynak";
        if (baskaKaynakVar()) {
            perdeDurumMetni.setText("\"" + alias + "\" açılıyor \u00B7 " + perdeGecenSn
                    + "/15 sn \u00B7 Geri tuşu başka kaynağa geçer");
        } else {
            perdeDurumMetni.setText("\"" + alias + "\" açılıyor \u00B7 " + perdeGecenSn + "/15 sn");
        }
    }

    private void sonrakiKaynagaGec(String sebep) {
        if (perdeFailoverGonderildi) return;
        perdeFailoverGonderildi = true;
        perdeHandler.removeCallbacksAndMessages(null);
        if (perdeDurumMetni != null) {
            perdeDurumMetni.setText("Başka kaynağa geçiliyor\u2026");
        }
        android.util.Log.i(AKIS_TAG, "failover: " + sebep + " -> cp-native-sonraki-kaynak");
        jsCalistir("window.dispatchEvent(new CustomEvent('cp-native-sonraki-kaynak'))");
    }

    /** Android Geri tuşu: yükleme perdesinde başka kaynak varsa ona geç; 2 sn içinde tekrar basılırsa kapat. */
    void handleBack() {
        if (activity == null) { close(); return; }
        activity.runOnUiThread(() -> {
            if (aktifSheet != null) {
                try { aktifSheet.dismiss(); } catch (Exception ignored) {}
                aktifSheet = null;
                return;
            }
            if (!ilkKareGeldi && perdeOverlay != null && baskaKaynakVar()) {
                long simdi = android.os.SystemClock.elapsedRealtime();
                if (sonGeriBasimMs > 0L && (simdi - sonGeriBasimMs) <= 2000L) {
                    sonGeriBasimMs = 0L;
                    close();
                    return;
                }
                sonGeriBasimMs = simdi;
                sonrakiKaynagaGec("Geri tuşu");
                return;
            }
            close();
        });
    }

    /** Vizyona-stili saf siyah yükleme perdesi: sol üst başlık/bölüm, orta alttan-üste dolan logo, alt kaynak durumu. */
    private void perdeKur() {
        if (activity == null || perdeOverlay != null) return;
        ViewGroup decor = (ViewGroup) activity.getWindow().getDecorView();
        float d = activity.getResources().getDisplayMetrics().density;
        android.widget.FrameLayout ov = new android.widget.FrameLayout(activity);
        ov.setBackgroundColor(0xFF000000);
        ov.setClickable(true);
        ov.setFocusable(true);

        // SOL ÜST: içerik başlığı + S{s} · B{b} (veya Film)
        android.widget.LinearLayout solUst = new android.widget.LinearLayout(activity);
        solUst.setOrientation(android.widget.LinearLayout.VERTICAL);
        solUst.setPadding((int) (24 * d), (int) (20 * d), (int) (24 * d), (int) (12 * d));

        android.widget.TextView baslikTv = new android.widget.TextView(activity);
        baslikTv.setTextColor(0xFFFFFFFF);
        baslikTv.setTextSize(18);
        baslikTv.setTypeface(yazi(1f));
        baslikTv.setSingleLine(true);
        baslikTv.setEllipsize(android.text.TextUtils.TruncateAt.END);
        solUst.addView(baslikTv, new android.widget.LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        perdeBaslikView = baslikTv;

        android.widget.TextView altTv = new android.widget.TextView(activity);
        altTv.setTextColor(0xFFDFFF76);
        altTv.setTextSize(12);
        altTv.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        altTv.setLetterSpacing(0.04f);
        altTv.setPadding((int) (8 * d), (int) (2 * d), (int) (8 * d), (int) (2 * d));
        android.graphics.drawable.GradientDrawable altArka = new android.graphics.drawable.GradientDrawable();
        altArka.setColor(0x1FDFFF76);
        altArka.setCornerRadius(6 * d);
        altArka.setStroke(Math.max(1, (int) d), 0x44DFFF76);
        altTv.setBackground(altArka);
        android.widget.LinearLayout.LayoutParams altLp = new android.widget.LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        altLp.topMargin = (int) (6 * d);
        solUst.addView(altTv, altLp);
        perdeAltBaslikView = altTv;

        FrameLayout.LayoutParams solUstLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        solUstLp.gravity = android.view.Gravity.TOP | android.view.Gravity.START;
        ov.addView(solUst, solUstLp);

        // ORTA: alttan-üste dolan şeffaf logo (fallback: CinePulse) + alt durum satırı
        android.widget.LinearLayout orta = new android.widget.LinearLayout(activity);
        orta.setOrientation(android.widget.LinearLayout.VERTICAL);
        orta.setGravity(android.view.Gravity.CENTER_HORIZONTAL);
        int padH = (int) (24 * d);
        orta.setPadding(padH, (int) (20 * d), padH, (int) (20 * d));

        LogoDolguView logoView = new LogoDolguView(activity);
        int logoW = (int) (360 * d);
        int logoH = (int) (132 * d);
        orta.addView(logoView, new android.widget.LinearLayout.LayoutParams(logoW, logoH));
        perdeLogoView = logoView;

        android.widget.TextView durumTv = new android.widget.TextView(activity);
        durumTv.setTextColor(0xFFB8C4D4);
        durumTv.setTextSize(13);
        durumTv.setGravity(android.view.Gravity.CENTER);
        durumTv.setSingleLine(true);
        durumTv.setEllipsize(android.text.TextUtils.TruncateAt.END);
        android.widget.LinearLayout.LayoutParams durumLp = new android.widget.LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        durumLp.topMargin = (int) (22 * d);
        orta.addView(durumTv, durumLp);
        perdeDurumMetni = durumTv;

        FrameLayout.LayoutParams ortaLp = new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        ortaLp.gravity = android.view.Gravity.CENTER;
        ov.addView(orta, ortaLp);

        // WebView'in parent'ında en sona: perde hem WebView'in hem video container'ının ÜSTÜNDE.
        kokBul(decor).addView(ov, new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        perdeOverlay = ov;
        perdeGecenSn = 0;
        perdeUstGuncelle();
        perdeDurumGuncelle();

        // 0..15 sn boyunca alttan üste yumuşak dolgu animasyonu.
        if (perdeLogoAnimator != null) {
            try { perdeLogoAnimator.cancel(); } catch (Exception ignored) {}
        }
        android.animation.ValueAnimator anim = android.animation.ValueAnimator.ofFloat(0f, 1f);
        anim.setDuration(PERDE_TIMEOUT_MS);
        anim.setInterpolator(new android.view.animation.LinearInterpolator());
        anim.addUpdateListener(a -> {
            if (perdeOverlay == ov && perdeLogoView != null) {
                perdeLogoView.setProgress((Float) a.getAnimatedValue());
            }
        });
        perdeLogoAnimator = anim;
        anim.start();

        // 1 sn'de bir geri sayım metnini güncelle; 15 sn dolunca başka kaynak varsa otomatik geç.
        perdeHandler.removeCallbacksAndMessages(null);
        final Runnable sayac = new Runnable() {
            @Override public void run() {
                if (perdeOverlay != ov || ilkKareGeldi) return;
                perdeGecenSn++;
                if (perdeGecenSn >= 15) {
                    perdeGecenSn = 15;
                    perdeDurumGuncelle();
                    if (baskaKaynakVar()) {
                        sonrakiKaynagaGec("15 sn zaman aşımı");
                    } else {
                        perdeKaldir();
                    }
                    return;
                }
                perdeDurumGuncelle();
                perdeHandler.postDelayed(this, 1000L);
            }
        };
        perdeHandler.postDelayed(sayac, 1000L);

        if (logoUrl != null && !logoUrl.isEmpty()) {
            perdeLogoYukle(ov, logoUrl);
        }
    }

    /** Şeffaf dizi/film logosunu arka planda indirir; hata/boşsa CinePulse yazısı kalır. */
    private void perdeLogoYukle(final android.widget.FrameLayout ov, final String adres) {
        if (adres == null) return;
        final String url = adres.trim();
        if (!url.startsWith("http://") && !url.startsWith("https://")) return;
        if (url.equals(perdeYuklenenLogoUrl)) return;
        perdeYuklenenLogoUrl = url;
        new Thread(() -> {
            java.net.HttpURLConnection c = null;
            java.io.InputStream in = null;
            try {
                java.net.URL u = new java.net.URL(url);
                c = (java.net.HttpURLConnection) u.openConnection();
                c.setInstanceFollowRedirects(true);
                c.setConnectTimeout(6000);
                c.setReadTimeout(6000);
                c.setRequestProperty("User-Agent", "Mozilla/5.0 CinePulse/1.0");
                int code = c.getResponseCode();
                if (code < 200 || code >= 300) return;
                in = c.getInputStream();
                java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
                byte[] buf = new byte[16 * 1024];
                int n;
                int total = 0;
                while ((n = in.read(buf)) > 0) {
                    total += n;
                    if (total > 4 * 1024 * 1024) return;
                    out.write(buf, 0, n);
                }
                byte[] bytes = out.toByteArray();
                if (bytes.length == 0) return;
                android.graphics.BitmapFactory.Options bounds = new android.graphics.BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
                int sample = 1;
                int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
                while (maxDim / sample > 1024) sample *= 2;
                android.graphics.BitmapFactory.Options opts = new android.graphics.BitmapFactory.Options();
                opts.inSampleSize = sample;
                final android.graphics.Bitmap bm = android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.length, opts);
                if (bm != null) activity.runOnUiThread(() -> {
                    if (perdeOverlay == ov && perdeLogoView != null && url.equals(perdeYuklenenLogoUrl)) {
                        perdeLogoView.setBitmap(bm);
                    }
                });
            } catch (Exception ignored) {
            } finally {
                if (in != null) { try { in.close(); } catch (Exception ignored) {} }
                if (c != null) { try { c.disconnect(); } catch (Exception ignored) {} }
            }
        }, "cp-splash-logo").start();
    }

    /** Perdeyi kaldırır (video frame geldiğinde veya kapanışta). */
    private void perdeKaldir() {
        perdeHandler.removeCallbacksAndMessages(null);
        if (perdeLogoAnimator != null) {
            try { perdeLogoAnimator.cancel(); } catch (Exception ignored) {}
            perdeLogoAnimator = null;
        }
        if (perdeOverlay != null && activity != null) {
            // Perde artık decor'da değil, WebView'in parent'ında: gerçek parent'tan çıkar.
            ViewGroup parent = (ViewGroup) perdeOverlay.getParent();
            if (parent != null) parent.removeView(perdeOverlay);
        }
        perdeOverlay = null;
        perdeLogoView = null;
        perdeBaslikView = null;
        perdeAltBaslikView = null;
        perdeDurumMetni = null;
        perdeYuklenenLogoUrl = null;
        try { jsCalistir("window.dispatchEvent(new CustomEvent('cp:native-hazir'))"); } catch (Exception ignored) {}
    }

    /** Cihaz geri tuşu oynatıcıyı kapatmalı. */
    boolean acikMi() {
        return container != null && player != null;
    }

    private void release() { release(true); }

    /**
     * @param yonelimiGeriAl false → oynatıcı hemen yeniden açılıyor, yön yatay kalmalı.
     */
    private void release(boolean yonelimiGeriAl) {
        // Krom zamanlayıcıları ve sheet kapanışta sızmasın (ticker decor'a
        // yazmaya devam etmesin; dialog activity yokken patlamasın).
        kromIsci.removeCallbacksAndMessages(null);
        sonrakiBolumSayaciIptal();
        ekranUyanikAyarla(false);
        // JS modalını bilgilendir: geri tuşu/✕ ile native kapanışta PlayerModal
        // siyah sahne üstünde açık kalmasın (kullanıcı 2026-10-28). YALNIZ gerçek
        // kapanışta: play() yeniden bağlamada release(false) çağırır — olay orada
        // yeni açılan playerı anında öldürürdü (ölçüldü 2026-10-29, NATIVE-OK sonra
        // konum hep 0).
        if (yonelimiGeriAl) {
            uykuTemizle(false);
            uykuModuAktif = false;
            try { jsCalistir("window.dispatchEvent(new CustomEvent('cp-native-kapat'))"); } catch (Exception ignored) {}
        }
        if (aktifSheet != null) { try { aktifSheet.dismiss(); } catch (Exception ignored) {} aktifSheet = null; }
        try {
            if (playerView != null) { try { playerView.setPlayer(null); } catch (Exception ignored) {} playerView = null; }
            if (player != null) {
                if (dokuView != null) { try { player.clearVideoTextureView(dokuView); } catch (Exception ignored) {} }
                player.release();
                player = null;
            }
            if (container != null) {
                // Video parent'ı artık WebView'in konteyneri (decor değil): gerçek parent'tan çıkar.
                ViewGroup parent = (ViewGroup) container.getParent();
                if (parent != null) parent.removeView(container);
                container = null;
            }
            perdeKaldir(); // perde (backdrop+spinner) kalksın; backdropUrl sonraki play için korunur
        } finally {
            // HİÇBİR çıkış yolu (hata yolunda bile) yönü geri almayı atlamaz:
            // oynatıcı kapandıktan sonra detay sayfası yatayda sıkışıyordu (2026-10-27).
            dokuView = null;
            chromeUst = null;
            chromeAlt = null;
            ortaKapsayici = null;
            baslikMetni = null;
            aktifKaynakRozet = null;
            saatMetni = null;
            geriDugmesi = null;
            pillDublaj = null;
            pillAltyazi = null;
            epNavGrup = null;
            epPrevBtn = null;
            epListBtn = null;
            epNextBtn = null;
            bolumSheetRefresher = null;
            kilitBtn = null;
            kilitAcPill = null;
            uykuUstBadge = null;
            uykuUstMetin = null;
            uykuDockIkon = null;
            uykuDockMetin = null;
            uykuDockBadge = null;
            uykuPerdesi = null;
            sonrakiBolumKart = null;
            sonrakiBolumTag = null;
            sonrakiBolumBaslik = null;
            sonrakiBolumAlt = null;
            sonrakiBolumGecBtn = null;
            sonrakiBolumIptalEdildi = false;
            sonrakiBolumTetiklendi = false;
            sonrakiBolumBitisteMi = false;
            sonrakiBolumOynatmaBitti = false;
            sonrakiBolumKalanSn = 0;
            kaynaklarSayacBadge = null;
            ortadaOynat = null;
            skipSol = null;
            skipSag = null;
            skipEtiket = null;
            seekHat = null;
            saatSol = null;
            saatSag = null;
            jestAlani = null;
            ekranKilitliMi = false;
            chromeAcikMi = true;
            surukleMi = false;
            tamEkranMi = false;
            sonSinirlar = null;
            yuzeyArkada = false;
            if (yonelimiGeriAl) {
                logoUrl = null;
                backdropUrl = null;
                ilkKareGeldi = false;
                perdeFailoverGonderildi = false;
                sonGeriBasimMs = 0L;
                perdeGecenSn = 0;
                sonKaynaklar.clear();
                sonDublajAdet = 0;
                sonAltyaziAdet = 0;
                sonAktifKaynak = "";
                sonAktifKalite = "";
                sonAktifIndex = 0;
                sonTemizBaslik = "";
                sonKalanKaynakAdet = -1;
                sonDizi = false;
                sonOncekiVar = false;
                sonMevcutIzlendi = false;
                sonIzlenenBolumler.clear();
                sonBolumAdlari.clear();
                sonBolumSureleri.clear();
                sonSonrakiVar = false;
                yonelimiGeriAl();
                tamEkrandanCik();
            }
        }
    }

    /**
     * Yönü cihazın kendi rotasyon ayarına bırakır (Stremio davranışı):
     * kilit açıksa sensör izlenir, kilit varsa kilit kazanır — boş dönme yok.
     */
    private void yonelimiGeriAl() {
        try {
            activity.setRequestedOrientation(
                    android.content.pm.ActivityInfo.SCREEN_ORIENTATION_USER);
        } catch (Exception ignored) {}
    }

    /** Tam ekrandan normal yerleşime döner: sistem barları geri gelir, WebView bir kez yeniden ölçülür. */
    private void tamEkrandanCik() {
        // Immersive bayrakları yalnız container'daydı; o kaldırılınca barlar kendiliğinden döner.
        jsCalistir("window.__cpNativeTamEkran = false;");
        try {
            android.webkit.WebView wv = bridgeForJs();
            // Saydam WebView eski (tam ekran) inset'lerle kalmıştı: bir kez yeniden ölç.
            if (wv != null) wv.requestLayout();
        } catch (Exception ignored) {}
    }

    // ── PREMIUM KONTROL KROMU (Netflix düzeni · Stremio bölümleri) ───────
    // Kullanıcı (2026-10-28): stok Media3 çubuğu + siyah yazı çipleri "aşırı
    // kötü" — tam özel katman çizildi. Düzen: üst scrim (← + başlık + saat),
    // yarım ekran çift dokunma ±10 sn (Netflix), tek dokunma chrome aç/kapat,
    // ince lime (#dfff76) scrubber — sürüklerken balon, bırakınca tek seek;
    // alt segment satırı: Altyazı · Ses · Hız · En-boy · İndir (gri/pasif,
    // madde 3'te bağlanacak). Menüler PopupMenu değil alttan açılan koyu
    // sayfa (BottomSheet benzeri Dialog — Material bağımlılığı yok).
    // 250ms-500ms poll TEK (tickerGorevi); sheet açıkken auto-hide durur;
    // sheet açıkken yan seek alanları devre dışı (jest sheet'li iken dokunmaz).
    private static final int LIME = 0xFFDFFF76;
    private static final int KOYU_ZEMIN = 0xFF0A0E16;
    private static final int KOYU_PILL = 0xCC121722;
    private static final int DOCK_ZEMIN = 0xD90D111A;
    private static final int YAZI_ACIK = 0xFFE2E8F0;
    private android.widget.FrameLayout chromeUst;   // üst scrim + ← + başlık + kategori + bölüm + kilit + saat
    private android.widget.FrameLayout chromeAlt;   // alt scrim + scrubber + floating pill dock
    private android.widget.LinearLayout ortaKapsayici;
    private android.widget.TextView baslikMetni;
    private android.widget.TextView aktifKaynakRozet;
    private android.widget.TextView saatMetni;
    private android.widget.ImageView geriDugmesi;
    private android.widget.TextView pillDublaj, pillAltyazi;
    private android.widget.LinearLayout epNavGrup;
    private android.widget.ImageView epPrevBtn, epNextBtn, kilitBtn;
    private android.widget.LinearLayout epListBtn;
    private android.widget.TextView epListLabel;
    private Runnable bolumSheetRefresher = null;
    private android.widget.LinearLayout kilitAcPill;
    private android.widget.TextView kaynaklarSayacBadge;
    private android.widget.ImageView ortadaOynat;
    private android.widget.TextView skipSol, skipSag;
    private android.widget.TextView skipEtiket;
    private SeekHat seekHat;
    private android.widget.TextView saatSol, saatSag;
    private View jestAlani;
    private boolean chromeAcikMi = true;
    private boolean surukleMi = false;
    private boolean ekranKilitliMi = false;
    private final android.os.Handler kromIsci = new android.os.Handler(android.os.Looper.getMainLooper());
    private Runnable gizleGorevi, tickerGorevi, saatGorevi;
    private android.app.Dialog aktifSheet;
    private String chromeBaslik = "";

    // ── Uyku Zamanlayıcısı (Sleep Timer) ─────────────────────────────────
    private static final int UYKU_MOR = 0xFFC084FC;
    private android.widget.LinearLayout uykuUstBadge;
    private android.widget.TextView uykuUstMetin;
    private android.widget.ImageView uykuDockIkon;
    private android.widget.TextView uykuDockMetin;
    private android.widget.TextView uykuDockBadge;
    private android.widget.FrameLayout uykuPerdesi;
    private final android.os.Handler uykuIsci = new android.os.Handler(android.os.Looper.getMainLooper());
    private Runnable uykuSureDolduGorevi;
    /** 0 = kapalı, >0 = dakika, -1 = bölüm sonu. */
    private int uykuSeciliDk = 0;
    private long uykuBitisMs = 0L;
    private boolean uykuBolumSonu = false;
    private boolean uykuModuAktif = false;

    // ── Oto-Sonraki Bölüm (Desktop EXE eşdeğeri) ─────────────────────────
    private android.widget.FrameLayout sonrakiBolumKart;
    private android.widget.TextView sonrakiBolumTag;
    private android.widget.TextView sonrakiBolumBaslik;
    private android.widget.TextView sonrakiBolumAlt;
    private android.widget.TextView sonrakiBolumGecBtn;
    private Runnable sonrakiBolumSayacGorevi;
    private int sonrakiBolumKalanSn = 0;
    private boolean sonrakiBolumIptalEdildi = false;
    private boolean sonrakiBolumTetiklendi = false;
    private boolean sonrakiBolumBitisteMi = false;
    private boolean sonrakiBolumOynatmaBitti = false;

    private static final class KaynakOge {
        final int index;
        final String kategori;
        final String ad;
        final String kalite;
        final boolean aktif;
        KaynakOge(int index, String kategori, String ad, String kalite, boolean aktif) {
            this.index = index;
            this.kategori = kategori;
            this.ad = ad;
            this.kalite = kalite;
            this.aktif = aktif;
        }
    }

    private String sonKategori = "dubbed";
    private int sonDublajAdet = 0;
    private int sonAltyaziAdet = 0;
    private String sonAktifKaynak = "";
    private String sonAktifKalite = "";
    private int sonAktifIndex = 0;
    private String sonTemizBaslik = "";
    private int sonKalanKaynakAdet = -1;
    private boolean sonDizi = false;
    private int sonSezon = 1;
    private int sonBolum = 1;
    private boolean sonOncekiVar = false;
    private boolean sonSonrakiVar = false;
    private boolean sonMevcutIzlendi = false;
    private final java.util.List<int[]> sonSezonlar = new java.util.ArrayList<>();
    private final java.util.List<KaynakOge> sonKaynaklar = new java.util.ArrayList<>();
    private final java.util.Set<String> sonIzlenenBolumler = new java.util.HashSet<>();
    private final java.util.Map<String, String> sonBolumAdlari = new java.util.HashMap<>();
    private final java.util.Map<String, Integer> sonBolumSureleri = new java.util.HashMap<>();

    public void kaynakDurumuGuncelle(final String json) {
        if (activity == null) return;
        activity.runOnUiThread(new Runnable() {
            @Override public void run() {
                kaynakDurumuIsle(json);
                kaynakDurumuUygula();
            }
        });
    }

    private void kaynakDurumuIsle(String json) {
        if (json == null || json.trim().isEmpty()) return;
        try {
            boolean oncekiDizi = sonDizi;
            int oncekiSezon = sonSezon;
            int oncekiBolum = sonBolum;
            org.json.JSONObject obj = new org.json.JSONObject(json);
            String kat = obj.optString("kategori", "dubbed");
            sonKategori = "subtitled".equals(kat) ? "subtitled" : "dubbed";
            sonDublajAdet = Math.max(0, obj.optInt("dublajAdet", 0));
            sonAltyaziAdet = Math.max(0, obj.optInt("altyaziAdet", 0));
            sonAktifKaynak = obj.optString("aktifKaynak", "");
            sonAktifKalite = obj.optString("aktifKalite", "");
            sonAktifIndex = obj.optInt("aktifIndex", 0);
            if (obj.has("baslik")) {
                String b = obj.optString("baslik", "").trim();
                sonTemizBaslik = b;
            }
            if (obj.has("kalanKaynakAdet")) {
                sonKalanKaynakAdet = obj.optInt("kalanKaynakAdet", -1);
            }
            sonDizi = obj.optBoolean("dizi", false);
            sonSezon = Math.max(1, obj.optInt("sezon", 1));
            sonBolum = Math.max(1, obj.optInt("bolum", 1));
            if (obj.has("logoUrl")) {
                String jsonLogo = obj.optString("logoUrl", "").trim();
                if (!jsonLogo.isEmpty()) {
                    logoUrl = jsonLogo;
                    if (perdeOverlay != null) {
                        perdeLogoYukle(perdeOverlay, jsonLogo);
                    }
                }
            }
            sonOncekiVar = obj.optBoolean("oncekiVar", false);
            sonSonrakiVar = obj.optBoolean("sonrakiVar", false);
            if (oncekiDizi != sonDizi || oncekiSezon != sonSezon || oncekiBolum != sonBolum) {
                sonrakiBolumIptalEdildi = false;
                sonrakiBolumTetiklendi = false;
                sonrakiBolumBitisteMi = false;
                sonrakiBolumOynatmaBitti = false;
                sonrakiBolumKartGizle();
            }
            sonMevcutIzlendi = obj.optBoolean("mevcutIzlendi", false);
            sonIzlenenBolumler.clear();
            org.json.JSONArray izArr = obj.optJSONArray("izlenenBolumler");
            if (izArr != null) {
                for (int i = 0; i < izArr.length(); i++) {
                    String k = izArr.optString(i, "");
                    if (!k.isEmpty()) sonIzlenenBolumler.add(k);
                }
            }
            if (sonMevcutIzlendi) {
                sonIzlenenBolumler.add(sonSezon + "_" + sonBolum);
            }
            org.json.JSONObject detayObj = obj.optJSONObject("bolumDetay");
            if (detayObj != null) {
                java.util.Iterator<String> keys = detayObj.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    org.json.JSONObject info = detayObj.optJSONObject(k);
                    if (info == null) continue;
                    String ad = info.optString("ad", "").trim();
                    int sure = info.optInt("sure", 0);
                    if (!ad.isEmpty()) sonBolumAdlari.put(k, ad);
                    if (sure > 0) sonBolumSureleri.put(k, sure);
                }
            }
            sonSezonlar.clear();
            org.json.JSONArray sezArr = obj.optJSONArray("sezonlar");
            if (sezArr != null) {
                for (int i = 0; i < sezArr.length(); i++) {
                    org.json.JSONObject sObj = sezArr.optJSONObject(i);
                    if (sObj == null) continue;
                    int sNo = sObj.optInt("sezon", 0);
                    int bSay = Math.max(1, sObj.optInt("bolumSayisi", 12));
                    if (sNo > 0) sonSezonlar.add(new int[]{sNo, bSay});
                }
            }
            sonKaynaklar.clear();
            org.json.JSONArray arr = obj.optJSONArray("kaynaklar");
            if (arr != null) {
                for (int i = 0; i < arr.length(); i++) {
                    org.json.JSONObject item = arr.optJSONObject(i);
                    if (item == null) continue;
                    int idx = item.optInt("index", i);
                    String itemKat = "subtitled".equals(item.optString("kategori", "")) ? "subtitled" : "dubbed";
                    String ad = item.optString("ad", "");
                    String kalite = item.optString("kalite", "");
                    boolean aktif = item.optBoolean("aktif", false);
                    if (!ad.isEmpty()) {
                        sonKaynaklar.add(new KaynakOge(idx, itemKat, ad, kalite, aktif));
                    }
                }
            }
            if (sonAktifKalite.isEmpty()) {
                for (KaynakOge k : sonKaynaklar) {
                    if (k.aktif && k.kalite != null && !k.kalite.isEmpty()) {
                        sonAktifKalite = k.kalite;
                        break;
                    }
                }
            }
        } catch (Exception ignored) {}
    }

    private void pillDurumUygula(android.widget.TextView pill, boolean secili) {
        if (pill == null) return;
        android.graphics.drawable.GradientDrawable arka = new android.graphics.drawable.GradientDrawable();
        arka.setColor(secili ? LIME : KOYU_PILL);
        arka.setCornerRadius(dp(15));
        pill.setBackground(arka);
        pill.setTextColor(secili ? KOYU_ZEMIN : YAZI_ACIK);
        pill.setTypeface(secili ? android.graphics.Typeface.DEFAULT_BOLD : yazi(0f));
    }

    private void kaynakDurumuUygula() {
        if (pillDublaj != null) {
            pillDublaj.setText("Dublaj " + sonDublajAdet);
            pillDurumUygula(pillDublaj, "dubbed".equals(sonKategori));
        }
        if (pillAltyazi != null) {
            pillAltyazi.setText("Altyazılı " + sonAltyaziAdet);
            pillDurumUygula(pillAltyazi, "subtitled".equals(sonKategori));
        }
        if (aktifKaynakRozet != null) {
            if (sonAktifKaynak != null && !sonAktifKaynak.isEmpty()) {
                String metin = (sonAktifKalite != null && !sonAktifKalite.isEmpty())
                        ? (sonAktifKaynak + " · " + sonAktifKalite)
                        : sonAktifKaynak;
                aktifKaynakRozet.setText(metin);
                aktifKaynakRozet.setVisibility(View.VISIBLE);
            } else {
                aktifKaynakRozet.setVisibility(View.GONE);
            }
        }
        if (kaynaklarSayacBadge != null) {
            int toplam = sonKaynaklar.isEmpty() ? (sonDublajAdet + sonAltyaziAdet) : sonKaynaklar.size();
            if (toplam > 0) {
                kaynaklarSayacBadge.setText(String.valueOf(toplam));
                kaynaklarSayacBadge.setVisibility(View.VISIBLE);
            } else {
                kaynaklarSayacBadge.setVisibility(View.GONE);
            }
        }
        if (epNavGrup != null) {
            epNavGrup.setVisibility(sonDizi ? View.VISIBLE : View.GONE);
        }
        if (epListBtn != null && epListLabel != null) {
            epListLabel.setText("S" + sonSezon + " \u00B7 B" + sonBolum);
        }
        if (epPrevBtn != null) {
            epPrevBtn.setEnabled(sonOncekiVar);
            epPrevBtn.setAlpha(sonOncekiVar ? 1f : 0.35f);
        }
        if (epNextBtn != null) {
            epNextBtn.setEnabled(sonSonrakiVar);
            epNextBtn.setAlpha(sonSonrakiVar ? 1f : 0.35f);
        }
        if (bolumSheetRefresher != null) {
            try { bolumSheetRefresher.run(); } catch (Exception ignored) {}
        }
        if (perdeOverlay != null) {
            perdeUstGuncelle();
            perdeDurumGuncelle();
        }
    }

    private int dp(float v) { return Math.round(v * activity.getResources().getDisplayMetrics().density); }

    private int tercihInt(String anahtar, int varsayilan) {
        return activity.getSharedPreferences("cp_player", 0).getInt(anahtar, varsayilan);
    }

    private void tercihYaz(String anahtar, int deger) {
        activity.getSharedPreferences("cp_player", 0).edit().putInt(anahtar, deger).apply();
    }

    private static android.graphics.Typeface yazi(float agirlik) {
        return android.graphics.Typeface.create(agirlik >= 1f ? "sans-serif-medium" : "sans-serif",
                android.graphics.Typeface.NORMAL);
    }

    /** ms → "M:SS" / "SS" (saat varsa "S:MM:SS"). */
    private static String sureMetni(long ms) {
        long s = Math.max(0, ms / 1000);
        long saat = s / 3600, dk = (s % 3600) / 60, sn = s % 60;
        return saat > 0
                ? String.format(java.util.Locale.ROOT, "%d:%02d:%02d", saat, dk, sn)
                : String.format(java.util.Locale.ROOT, "%d:%02d", dk, sn);
    }

    /** Oynatıcı yüzeyinin üstüne premium sinema kontrol katmanını kurar (0 blur). */
    private void kurChrome(String baslik) {
        chromeBaslik = baslik == null ? "" : baslik;
        ekranKilitliMi = false;

        // 1) Jest alanı: tek dokunma → krom aç/kapat; çift dokunma → yan ±10 sn.
        jestAlani = new View(activity);
        final android.view.GestureDetector jest = new android.view.GestureDetector(
                activity, new android.view.GestureDetector.SimpleOnGestureListener() {
            @Override public boolean onSingleTapConfirmed(android.view.MotionEvent e) {
                if (ekranKilitliMi) {
                    kilitAcPillVurgula();
                    return true;
                }
                if (chromeAcikMi) chromeGizle(); else chromeGoster();
                return true;
            }
            @Override public boolean onDoubleTap(android.view.MotionEvent e) {
                if (ekranKilitliMi || aktifSheet != null) return true; // kilitli veya sheet açıkken yanlış sarım yok
                boolean sol = jestAlani != null && e.getX() < jestAlani.getWidth() / 2f;
                atla(sol ? -10 : 10);
                skipGoster(sol);
                chromeGoster();
                return true;
            }
        });
        // OLAYLARI TÜKETMELİ: false dönerse DOWN hiçbir child'ı vurmaz ve
        // GestureDetector MOVE/UP göremez → tek dokunuş asla doğrulanamaz.
        jestAlani.setOnTouchListener((v, ev) -> { jest.onTouchEvent(ev); return true; });
        playerView.addView(jestAlani, new FrameLayout.LayoutParams(-1, -1));

        // 2) ÜST BAR: koyu degrade + sol (← + başlık + lime kaynak rozeti) + orta (Dublaj/Altyazılı) + sağ (bölüm + kilit + saat).
        chromeUst = new android.widget.FrameLayout(activity);
        View scrimUst = new View(activity);
        scrimUst.setBackground(new android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{0xE60A0E16, 0x8C0A0E16, 0x000A0E16}));
        chromeUst.addView(scrimUst, new FrameLayout.LayoutParams(-1, -1));

        android.widget.LinearLayout ustSatir = new android.widget.LinearLayout(activity);
        ustSatir.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        ustSatir.setGravity(android.view.Gravity.CENTER_VERTICAL);
        ustSatir.setPadding(dp(14), dp(12), dp(14), dp(14));
        FrameLayout.LayoutParams ustSatirLp = new FrameLayout.LayoutParams(-1, -2);
        ustSatirLp.gravity = android.view.Gravity.TOP;

        geriDugmesi = ustVektorYuvarlakDugme("chevron-left", 0xFFFFFFFF, dp(36), () -> close());
        ustSatir.addView(geriDugmesi, new android.widget.LinearLayout.LayoutParams(dp(36), dp(36)));

        android.widget.LinearLayout baslikKolon = new android.widget.LinearLayout(activity);
        baslikKolon.setOrientation(android.widget.LinearLayout.VERTICAL);
        baslikKolon.setGravity(android.view.Gravity.CENTER_VERTICAL);
        android.widget.LinearLayout.LayoutParams baslikKolonLp = new android.widget.LinearLayout.LayoutParams(
                0, android.view.ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
        baslikKolonLp.leftMargin = dp(10);
        baslikKolonLp.rightMargin = dp(8);

        baslikMetni = new android.widget.TextView(activity);
        baslikMetni.setText(chromeBaslik);
        baslikMetni.setTextColor(0xFFFFFFFF);
        baslikMetni.setTextSize(15);
        baslikMetni.setTypeface(yazi(1f));
        baslikMetni.setSingleLine(true);
        baslikMetni.setEllipsize(android.text.TextUtils.TruncateAt.END);
        baslikKolon.addView(baslikMetni, new android.widget.LinearLayout.LayoutParams(-1, -2));

        aktifKaynakRozet = new android.widget.TextView(activity);
        aktifKaynakRozet.setTextColor(LIME);
        aktifKaynakRozet.setTextSize(10.5f);
        aktifKaynakRozet.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        aktifKaynakRozet.setSingleLine(true);
        aktifKaynakRozet.setEllipsize(android.text.TextUtils.TruncateAt.END);
        aktifKaynakRozet.setPadding(dp(8), dp(2), dp(8), dp(2));
        android.graphics.drawable.GradientDrawable rozetArka = new android.graphics.drawable.GradientDrawable();
        rozetArka.setColor(0x24DFFF76);
        rozetArka.setCornerRadius(dp(10));
        rozetArka.setStroke(dp(1), 0x4DDFFF76);
        aktifKaynakRozet.setBackground(rozetArka);
        aktifKaynakRozet.setVisibility(View.GONE);
        android.widget.LinearLayout.LayoutParams rozetLp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        rozetLp.topMargin = dp(3);
        baslikKolon.addView(aktifKaynakRozet, rozetLp);
        ustSatir.addView(baslikKolon, baslikKolonLp);

        // Orta: Dublaj / Altyazılı segmented pill toggle
        android.widget.LinearLayout kategoriKapsayici = new android.widget.LinearLayout(activity);
        kategoriKapsayici.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        kategoriKapsayici.setGravity(android.view.Gravity.CENTER_VERTICAL);
        kategoriKapsayici.setPadding(dp(3), dp(3), dp(3), dp(3));
        android.graphics.drawable.GradientDrawable katArka = new android.graphics.drawable.GradientDrawable();
        katArka.setColor(KOYU_PILL);
        katArka.setCornerRadius(dp(18));
        katArka.setStroke(dp(1), 0x26FFFFFF);
        kategoriKapsayici.setBackground(katArka);
        android.widget.LinearLayout.LayoutParams katLp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        katLp.rightMargin = dp(8);

        pillDublaj = new android.widget.TextView(activity);
        pillDublaj.setText("Dublaj 0");
        pillDublaj.setTextSize(11.5f);
        pillDublaj.setSingleLine(true);
        pillDublaj.setGravity(android.view.Gravity.CENTER);
        pillDublaj.setPadding(dp(10), dp(5), dp(10), dp(5));
        pillDublaj.setOnClickListener(v -> {
            chromeGoster();
            jsCalistir("window.dispatchEvent(new CustomEvent('cp-native-kategori', { detail: 'dubbed' }))");
        });
        kategoriKapsayici.addView(pillDublaj);

        pillAltyazi = new android.widget.TextView(activity);
        pillAltyazi.setText("Altyazılı 0");
        pillAltyazi.setTextSize(11.5f);
        pillAltyazi.setSingleLine(true);
        pillAltyazi.setGravity(android.view.Gravity.CENTER);
        pillAltyazi.setPadding(dp(10), dp(5), dp(10), dp(5));
        android.widget.LinearLayout.LayoutParams pillSubLp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        pillSubLp.leftMargin = dp(3);
        pillAltyazi.setOnClickListener(v -> {
            chromeGoster();
            jsCalistir("window.dispatchEvent(new CustomEvent('cp-native-kategori', { detail: 'subtitled' }))");
        });
        kategoriKapsayici.addView(pillAltyazi, pillSubLp);
        ustSatir.addView(kategoriKapsayici, katLp);

        // Sağ: Temiz 3'lü Bölüm Geçiş Pill Grubu ([ |< ] [ ≡▸ S1 · B1 ] [ >| ]) + Ekran Kilidi + Saat
        epNavGrup = new android.widget.LinearLayout(activity);
        epNavGrup.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        epNavGrup.setGravity(android.view.Gravity.CENTER_VERTICAL);
        android.widget.LinearLayout.LayoutParams epNavLp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        epNavLp.rightMargin = dp(8);
        epNavGrup.setVisibility(View.GONE);

        epPrevBtn = ustVektorKapsulDugme("skip-back", 0xFFFFFFFF, dp(38), dp(34), () -> {
            chromeGoster();
            jsCalistir("window.dispatchEvent(new CustomEvent('cp-native-bolum', { detail: -1 }))");
        });
        epNavGrup.addView(epPrevBtn, new android.widget.LinearLayout.LayoutParams(dp(38), dp(34)));

        epListBtn = new android.widget.LinearLayout(activity);
        epListBtn.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        epListBtn.setGravity(android.view.Gravity.CENTER_VERTICAL);
        epListBtn.setPadding(dp(12), 0, dp(12), 0);
        android.graphics.drawable.GradientDrawable epListArka = new android.graphics.drawable.GradientDrawable();
        epListArka.setColor(0xBF181C24);
        epListArka.setCornerRadius(dp(17));
        epListArka.setStroke(dp(1), 0x2EFFFFFF);
        epListBtn.setBackground(epListArka);
        android.widget.ImageView epListIcon = new android.widget.ImageView(activity);
        epListIcon.setImageDrawable(ikonCizim("list", 0xFFDFFF76));
        android.widget.LinearLayout.LayoutParams epIconLp = new android.widget.LinearLayout.LayoutParams(dp(14), dp(14));
        epIconLp.rightMargin = dp(6);
        epListBtn.addView(epListIcon, epIconLp);
        epListLabel = new android.widget.TextView(activity);
        epListLabel.setText("S1 \u00B7 B1");
        epListLabel.setTextSize(12.5f);
        epListLabel.setTextColor(0xFFFFFFFF);
        epListLabel.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        epListLabel.setSingleLine(true);
        epListBtn.addView(epListLabel);
        epListBtn.setOnClickListener(v -> {
            chromeGoster();
            acBolumlerSheet();
        });
        android.widget.LinearLayout.LayoutParams epListLp = new android.widget.LinearLayout.LayoutParams(-2, dp(34));
        epListLp.leftMargin = dp(6);
        epListLp.rightMargin = dp(6);
        epNavGrup.addView(epListBtn, epListLp);

        epNextBtn = ustVektorKapsulDugme("skip-forward", 0xFFFFFFFF, dp(38), dp(34), () -> {
            chromeGoster();
            jsCalistir("window.dispatchEvent(new CustomEvent('cp-native-bolum', { detail: 1 }))");
        });
        epNavGrup.addView(epNextBtn, new android.widget.LinearLayout.LayoutParams(dp(38), dp(34)));

        ustSatir.addView(epNavGrup, epNavLp);

        kilitBtn = ustVektorYuvarlakDugme("lock", 0xFFFFFFFF, dp(34), () -> ekranKilitle(true));
        android.widget.LinearLayout.LayoutParams kilitLp = new android.widget.LinearLayout.LayoutParams(dp(34), dp(34));
        kilitLp.rightMargin = dp(8);
        ustSatir.addView(uykuUstBadgeOlustur());
        ustSatir.addView(kilitBtn, kilitLp);

        saatMetni = new android.widget.TextView(activity);
        saatMetni.setTextColor(0xCCE2E8F0);
        saatMetni.setTextSize(12.5f);
        saatMetni.setTypeface(yazi(1f));
        saatMetni.setSingleLine(true);
        saatMetni.setFontFeatureSettings("tnum");
        ustSatir.addView(saatMetni);

        chromeUst.addView(ustSatir, ustSatirLp);
        playerView.addView(chromeUst, new FrameLayout.LayoutParams(-1, -2, android.view.Gravity.TOP));
        guncleSaat();
        saatGorevi = new Runnable() {
            @Override public void run() {
                guncleSaat();
                kromIsci.postDelayed(this, 30_000);
            }
        };
        kromIsci.postDelayed(saatGorevi, 30_000);

        // 3) ALT BAR: koyu degrade + lime seekbar + tabular zamanlar + floating pill dock.
        chromeAlt = new android.widget.FrameLayout(activity);
        View scrimAlt = new View(activity);
        scrimAlt.setBackground(new android.graphics.drawable.GradientDrawable(
                android.graphics.drawable.GradientDrawable.Orientation.BOTTOM_TOP,
                new int[]{0xF20A0E16, 0x990A0E16, 0x000A0E16}));
        chromeAlt.addView(scrimAlt, new FrameLayout.LayoutParams(-1, -1));
        android.widget.LinearLayout altKol = new android.widget.LinearLayout(activity);
        altKol.setOrientation(android.widget.LinearLayout.VERTICAL);
        altKol.setPadding(dp(18), dp(10), dp(18), dp(12));
        altKol.setGravity(android.view.Gravity.BOTTOM);

        android.widget.LinearLayout scrubSatir = new android.widget.LinearLayout(activity);
        scrubSatir.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        scrubSatir.setGravity(android.view.Gravity.CENTER_VERTICAL);
        saatSol = new android.widget.TextView(activity);
        saatSol.setText("0:00");
        saatSol.setTextColor(0xFFFFFFFF);
        saatSol.setTextSize(12);
        saatSol.setTypeface(yazi(1f));
        saatSol.setFontFeatureSettings("tnum");
        scrubSatir.addView(saatSol);
        seekHat = new SeekHat();
        android.widget.LinearLayout.LayoutParams seekLp = new android.widget.LinearLayout.LayoutParams(
                0, dp(30), 1f);
        seekLp.leftMargin = dp(12);
        seekLp.rightMargin = dp(12);
        scrubSatir.addView(seekHat, seekLp);
        saatSag = new android.widget.TextView(activity);
        saatSag.setText("0:00");
        saatSag.setTextColor(0xCC94A3B8);
        saatSag.setTextSize(12);
        saatSag.setTypeface(yazi(1f));
        saatSag.setFontFeatureSettings("tnum");
        scrubSatir.addView(saatSag);
        altKol.addView(scrubSatir);

        android.widget.HorizontalScrollView dockScroll = new android.widget.HorizontalScrollView(activity);
        dockScroll.setHorizontalScrollBarEnabled(false);
        dockScroll.setOverScrollMode(View.OVER_SCROLL_NEVER);
        android.widget.LinearLayout.LayoutParams dockScrollLp = new android.widget.LinearLayout.LayoutParams(
                -2, -2);
        dockScrollLp.gravity = android.view.Gravity.CENTER_HORIZONTAL;
        dockScrollLp.topMargin = dp(8);

        android.widget.LinearLayout dockKapsayici = new android.widget.LinearLayout(activity);
        dockKapsayici.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        dockKapsayici.setGravity(android.view.Gravity.CENTER_VERTICAL);
        dockKapsayici.setPadding(dp(6), dp(5), dp(6), dp(5));
        android.graphics.drawable.GradientDrawable dockArka = new android.graphics.drawable.GradientDrawable();
        dockArka.setColor(DOCK_ZEMIN);
        dockArka.setCornerRadius(dp(24));
        dockArka.setStroke(dp(1), 0x26FFFFFF);
        dockKapsayici.setBackground(dockArka);

        dockKapsayici.addView(kaynaklarDockDugme());
        dockKapsayici.addView(dockDugme(androidx.media3.ui.R.drawable.exo_ic_subtitle_on,
                "Altyazı", true, () -> sheetAltyazi()));
        dockKapsayici.addView(dockDugme(androidx.media3.ui.R.drawable.exo_ic_audiotrack,
                "Ses", true, () -> sheetSes()));
        dockKapsayici.addView(dockDugme(androidx.media3.ui.R.drawable.exo_ic_speed,
                "Hız", true, () -> sheetHiz()));
        dockKapsayici.addView(dockDugme(androidx.media3.ui.R.drawable.exo_icon_fullscreen_enter,
                "En-boy", true, () -> sheetOran()));
        dockKapsayici.addView(uykuDockDugme());

        dockScroll.addView(dockKapsayici);
        altKol.addView(dockScroll, dockScrollLp);

        FrameLayout.LayoutParams altKolLp = new FrameLayout.LayoutParams(-1, -2);
        altKolLp.gravity = android.view.Gravity.BOTTOM;
        chromeAlt.addView(altKol, altKolLp);
        playerView.addView(chromeAlt, new FrameLayout.LayoutParams(-1, -2, android.view.Gravity.BOTTOM));

        // 4) ORTA KONTROLLER: ortalanmış yatay LinearLayout (36dp aralık — küçük telefonlarda sıkışmaz).
        ortaKapsayici = new android.widget.LinearLayout(activity);
        ortaKapsayici.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        ortaKapsayici.setGravity(android.view.Gravity.CENTER_VERTICAL);

        skipSol = yuvarlakAtlaDugmesi("↺\n10", android.view.Gravity.CENTER, -10);
        ortaKapsayici.addView(skipSol, new android.widget.LinearLayout.LayoutParams(dp(56), dp(56)));

        ortadaOynat = new android.widget.ImageView(activity);
        ortadaOynat.setImageResource(androidx.media3.ui.R.drawable.exo_icon_play);
        ortadaOynat.setColorFilter(0xFFFFFFFF, android.graphics.PorterDuff.Mode.SRC_ATOP);
        ortadaOynat.setScaleType(android.widget.ImageView.ScaleType.CENTER_INSIDE);
        ortadaOynat.setPadding(dp(18), dp(18), dp(18), dp(18));
        android.graphics.drawable.GradientDrawable oynatArka = new android.graphics.drawable.GradientDrawable();
        oynatArka.setColor(0xB30A0E16);
        oynatArka.setCornerRadius(dp(38));
        oynatArka.setStroke(dp(2), LIME);
        ortadaOynat.setBackground(oynatArka);
        ortadaOynat.setOnClickListener(v -> {
            if (player == null) return;
            if (uykuModuAktif) {
                uykuPerdesiKapat();
                player.setPlayWhenReady(true);
            } else if (player.isPlaying()) {
                player.setPlayWhenReady(false);
            } else {
                player.setPlayWhenReady(true);
            }
            ekranUyanikGuncelle();
            chromeGoster();
        });
        android.widget.LinearLayout.LayoutParams ortaBtnLp = new android.widget.LinearLayout.LayoutParams(dp(76), dp(76));
        ortaBtnLp.leftMargin = dp(36);
        ortaBtnLp.rightMargin = dp(36);
        ortaKapsayici.addView(ortadaOynat, ortaBtnLp);

        skipSag = yuvarlakAtlaDugmesi("10\n↻", android.view.Gravity.CENTER, 10);
        ortaKapsayici.addView(skipSag, new android.widget.LinearLayout.LayoutParams(dp(56), dp(56)));

        playerView.addView(ortaKapsayici, new FrameLayout.LayoutParams(-2, -2, android.view.Gravity.CENTER));

        // 5) ±10 sn geri bildirimi (yarım daire etiketi).
        skipEtiket = new android.widget.TextView(activity);
        skipEtiket.setTextColor(0xFFFFFFFF);
        skipEtiket.setTextSize(14);
        skipEtiket.setTypeface(yazi(1f));
        skipEtiket.setPadding(dp(14), dp(8), dp(14), dp(8));
        android.graphics.drawable.GradientDrawable skipArka = new android.graphics.drawable.GradientDrawable();
        skipArka.setColor(0xCC0A0E16);
        skipArka.setCornerRadius(dp(24));
        skipArka.setStroke(dp(1), 0x33FFFFFF);
        skipEtiket.setBackground(skipArka);
        skipEtiket.setVisibility(View.GONE);
        FrameLayout.LayoutParams skipLp = new FrameLayout.LayoutParams(-2, -2,
                android.view.Gravity.CENTER_VERTICAL | android.view.Gravity.START);
        skipLp.leftMargin = dp(48);
        playerView.addView(skipEtiket, skipLp);

        // 6) EKRAN KİLİDİ AÇMA PİLL'İ (sağ üstte, yalnız kilitliyken görünür).
        kilitAcPill = new android.widget.LinearLayout(activity);
        kilitAcPill.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        kilitAcPill.setGravity(android.view.Gravity.CENTER_VERTICAL);
        kilitAcPill.setPadding(dp(12), dp(7), dp(14), dp(7));
        android.graphics.drawable.GradientDrawable kilitAcArka = new android.graphics.drawable.GradientDrawable();
        kilitAcArka.setColor(0xD90A0E16);
        kilitAcArka.setCornerRadius(dp(18));
        kilitAcArka.setStroke(dp(1), 0x59DFFF76);
        kilitAcPill.setBackground(kilitAcArka);
        android.widget.ImageView kilitAcIkon = new android.widget.ImageView(activity);
        kilitAcIkon.setImageDrawable(ikonCizim("unlock", LIME));
        android.widget.LinearLayout.LayoutParams kilitAcIkonLp = new android.widget.LinearLayout.LayoutParams(dp(14), dp(14));
        kilitAcIkonLp.rightMargin = dp(6);
        kilitAcPill.addView(kilitAcIkon, kilitAcIkonLp);
        android.widget.TextView kilitAcMetin = new android.widget.TextView(activity);
        kilitAcMetin.setText("Kilidi Aç");
        kilitAcMetin.setTextColor(LIME);
        kilitAcMetin.setTextSize(12);
        kilitAcMetin.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        kilitAcPill.addView(kilitAcMetin);
        kilitAcPill.setVisibility(View.GONE);
        kilitAcPill.setOnClickListener(v -> ekranKilitle(false));
        FrameLayout.LayoutParams kilitAcLp = new FrameLayout.LayoutParams(-2, -2,
                android.view.Gravity.TOP | android.view.Gravity.END);
        kilitAcLp.topMargin = dp(14);
        kilitAcLp.rightMargin = dp(16);
        playerView.addView(kilitAcPill, kilitAcLp);

        chromeAcikMi = true;
        chromeUst.setAlpha(1f);
        chromeAlt.setAlpha(1f);
        ortaKapsayici.setAlpha(1f);
        kaynakDurumuUygula();
        uykuRozetGuncelle();
        zamanlayiciyiKur();

        // 7) TEK poll (500ms): konum/tampon/durum — segment başına poll YOK.
        tickerGorevi = new Runnable() {
            @Override public void run() {
                try {
                    if (player == null || seekHat == null) return;
                    long dur = player.getDuration();
                    long poz = player.getCurrentPosition();
                    long tampon = player.getBufferedPosition();
                    // Track iz cache'i (adVer son güvenlik ağı için): tek ses
                    // yolu + altyazı varlığı → dil çıkarımı.
                    try {
                        boolean aVar = false; int sSay = 0;
                        for (androidx.media3.common.Tracks.Group g : player.getCurrentTracks().getGroups()) {
                            int t = g.getType();
                            if (t == C.TRACK_TYPE_TEXT) aVar = true;
                            else if (t == C.TRACK_TYPE_AUDIO) sSay += g.length;
                        }
                        altyaziYolVarMi = aVar; sesYolSayisi = sSay;
                    } catch (Exception ignored) {}
                    if (dur > 0 && dur < 86_400_000L) {
                        if (!surukleMi) {
                            seekHat.guncelle(poz, dur, tampon);
                            if (saatSol != null) saatSol.setText(sureMetni(poz));
                        }
                        if (saatSag != null) saatSag.setText(sureMetni(dur));
                    }
                    if (ortadaOynat != null) ortadaOynat.setImageResource(player.isPlaying()
                            ? androidx.media3.ui.R.drawable.exo_icon_pause
                            : androidx.media3.ui.R.drawable.exo_icon_play);
                    // Duraklayınca kontroller kendiliğinden gelsin (kilitli değilse).
                    if (!player.isPlaying() && !chromeAcikMi && !ekranKilitliMi && !uykuModuAktif) chromeGoster();
                    // Uyku zamanlayıcısı: kalan süre rozetini güncelle + süre doldu güvenlik ağı.
                    if (uykuBitisMs > 0L && !uykuModuAktif) {
                        if (android.os.SystemClock.elapsedRealtime() >= uykuBitisMs) {
                            uykuModunuTetikle();
                        } else {
                            uykuRozetGuncelle();
                        }
                    }
                    // Oto-sonraki bölüm (masaüstü EXE eşdeğeri): son 40 sn'de geri sayım kartı.
                    sonrakiBolumTickerKontrol(poz, dur);
                } catch (Exception ignored) {
                } finally {
                    kromIsci.postDelayed(this, 500);
                }
            }
        };
        kromIsci.postDelayed(tickerGorevi, 300);
    }

    private android.widget.TextView ustKapsulDugme(String metin, float textSizeSp, int genislikPx, int yukseklikPx, int hPadPx, Runnable is) {
        android.widget.TextView dugme = new android.widget.TextView(activity);
        dugme.setText(metin);
        dugme.setTextSize(textSizeSp);
        dugme.setTextColor(0xFFFFFFFF);
        dugme.setSingleLine(true);
        dugme.setGravity(android.view.Gravity.CENTER);
        if (hPadPx > 0) dugme.setPadding(hPadPx, 0, hPadPx, 0);
        if (genislikPx > 0) dugme.setMinWidth(genislikPx);
        dugme.setMinHeight(yukseklikPx);
        android.graphics.drawable.GradientDrawable arka = new android.graphics.drawable.GradientDrawable();
        arka.setColor(0xBF282C34);
        arka.setCornerRadius(yukseklikPx / 2f);
        arka.setStroke(dp(1), 0x42FFFFFF);
        dugme.setBackground(arka);
        dugme.setOnClickListener(v -> { if (is != null) is.run(); });
        return dugme;
    }

    private void acBolumlerSheet() {
        if (activity == null || activity.isFinishing()) return;
        if (aktifSheet != null) { try { aktifSheet.dismiss(); } catch (Exception ignored) {} }
        kromIsci.removeCallbacks(gizleGorevi);

        final java.util.List<int[]> liste = new java.util.ArrayList<>(sonSezonlar);
        if (liste.isEmpty()) {
            liste.add(new int[]{sonSezon, Math.max(sonBolum, 12)});
        }
        final int[] seciliSezon = {sonSezon};
        final int[] seciliMaxB = {12};
        for (int[] sez : liste) {
            if (sez[0] == seciliSezon[0]) {
                seciliMaxB[0] = Math.max(1, Math.min(sez[1], 200));
                break;
            }
        }
        final String[] aramaFiltre = {""};

        final android.app.Dialog d = new android.app.Dialog(activity);
        android.widget.LinearLayout kolon = new android.widget.LinearLayout(activity);
        kolon.setOrientation(android.widget.LinearLayout.VERTICAL);
        android.graphics.drawable.GradientDrawable zemin = new android.graphics.drawable.GradientDrawable();
        zemin.setColor(0xF70D1119);
        zemin.setCornerRadii(new float[]{dp(22), dp(22), dp(22), dp(22), 0, 0, 0, 0});
        kolon.setBackground(zemin);

        // Sürükleme tutamağı
        android.widget.FrameLayout tutamacCepe = new android.widget.FrameLayout(activity);
        View tutamac = new View(activity);
        android.graphics.drawable.GradientDrawable tArka = new android.graphics.drawable.GradientDrawable();
        tArka.setColor(0x4DFFFFFF);
        tArka.setCornerRadius(dp(2));
        tutamac.setBackground(tArka);
        FrameLayout.LayoutParams tLp = new FrameLayout.LayoutParams(dp(40), dp(4));
        tLp.gravity = android.view.Gravity.CENTER_HORIZONTAL;
        tLp.topMargin = dp(10);
        tutamacCepe.addView(tutamac, tLp);
        kolon.addView(tutamacCepe, new android.widget.LinearLayout.LayoutParams(-1, -2));

        // Başlık satırı: Bölümler + S·B rozeti + Çarpı
        android.widget.LinearLayout basSatir = new android.widget.LinearLayout(activity);
        basSatir.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        basSatir.setGravity(android.view.Gravity.CENTER_VERTICAL);
        basSatir.setPadding(dp(18), dp(10), dp(14), dp(10));

        android.widget.TextView bas = new android.widget.TextView(activity);
        bas.setText("Bölümler");
        bas.setTextColor(0xFFFFFFFF);
        bas.setTextSize(16.5f);
        bas.setTypeface(yazi(1f));
        basSatir.addView(bas);

        android.widget.TextView aktifRozet = new android.widget.TextView(activity);
        aktifRozet.setText("S" + sonSezon + " · B" + sonBolum);
        aktifRozet.setTextColor(KOYU_ZEMIN);
        aktifRozet.setTextSize(11f);
        aktifRozet.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        aktifRozet.setPadding(dp(8), dp(3), dp(8), dp(3));
        android.graphics.drawable.GradientDrawable rozetBg = new android.graphics.drawable.GradientDrawable();
        rozetBg.setColor(LIME);
        rozetBg.setCornerRadius(dp(99));
        aktifRozet.setBackground(rozetBg);
        android.widget.LinearLayout.LayoutParams rozLp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        rozLp.leftMargin = dp(8);
        basSatir.addView(aktifRozet, rozLp);

        View bosluk = new View(activity);
        basSatir.addView(bosluk, new android.widget.LinearLayout.LayoutParams(0, 1, 1f));

        android.widget.TextView carp = new android.widget.TextView(activity);
        carp.setText("✕");
        carp.setTextColor(0xCCFFFFFF);
        carp.setTextSize(16f);
        carp.setGravity(android.view.Gravity.CENTER);
        android.graphics.drawable.GradientDrawable carpBg = new android.graphics.drawable.GradientDrawable();
        carpBg.setColor(0x22FFFFFF);
        carpBg.setCornerRadius(dp(18));
        carp.setBackground(carpBg);
        carp.setOnClickListener(v -> { try { d.dismiss(); } catch (Exception ignored) {} });
        basSatir.addView(carp, new android.widget.LinearLayout.LayoutParams(dp(36), dp(36)));
        kolon.addView(basSatir);

        // Hızlı kontrol barı: Önceki | Sonraki | Bu Sezonu İzlendi İşaretle
        android.widget.LinearLayout hizliBar = new android.widget.LinearLayout(activity);
        hizliBar.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        hizliBar.setGravity(android.view.Gravity.CENTER_VERTICAL);
        hizliBar.setPadding(dp(16), dp(2), dp(16), dp(8));

        final android.widget.TextView btnOnceki = new android.widget.TextView(activity);
        btnOnceki.setText("◀ Önceki");
        btnOnceki.setTextSize(12f);
        btnOnceki.setTypeface(yazi(1f));
        btnOnceki.setGravity(android.view.Gravity.CENTER);
        btnOnceki.setPadding(dp(10), dp(8), dp(10), dp(8));
        btnOnceki.setTextColor(sonOncekiVar ? 0xFFF1F5F9 : 0x55FFFFFF);
        android.graphics.drawable.GradientDrawable hBg1 = new android.graphics.drawable.GradientDrawable();
        hBg1.setColor(0x14FFFFFF);
        hBg1.setCornerRadius(dp(10));
        hBg1.setStroke(dp(1), 0x20FFFFFF);
        btnOnceki.setBackground(hBg1);
        btnOnceki.setEnabled(sonOncekiVar);
        btnOnceki.setOnClickListener(v -> {
            try { d.dismiss(); } catch (Exception ignored) {}
            jsCalistir("window.dispatchEvent(new CustomEvent('cp-native-bolum', { detail: -1 }))");
        });
        android.widget.LinearLayout.LayoutParams hLp1 = new android.widget.LinearLayout.LayoutParams(0, -2, 1f);
        hLp1.rightMargin = dp(6);
        hizliBar.addView(btnOnceki, hLp1);

        final android.widget.TextView btnSonraki = new android.widget.TextView(activity);
        btnSonraki.setText("Sonraki ▶");
        btnSonraki.setTextSize(12f);
        btnSonraki.setTypeface(yazi(1f));
        btnSonraki.setGravity(android.view.Gravity.CENTER);
        btnSonraki.setPadding(dp(10), dp(8), dp(10), dp(8));
        btnSonraki.setTextColor(sonSonrakiVar ? 0xFFF1F5F9 : 0x55FFFFFF);
        android.graphics.drawable.GradientDrawable hBg2 = new android.graphics.drawable.GradientDrawable();
        hBg2.setColor(0x14FFFFFF);
        hBg2.setCornerRadius(dp(10));
        hBg2.setStroke(dp(1), 0x20FFFFFF);
        btnSonraki.setBackground(hBg2);
        btnSonraki.setEnabled(sonSonrakiVar);
        btnSonraki.setOnClickListener(v -> {
            try { d.dismiss(); } catch (Exception ignored) {}
            jsCalistir("window.dispatchEvent(new CustomEvent('cp-native-bolum', { detail: 1 }))");
        });
        android.widget.LinearLayout.LayoutParams hLp2 = new android.widget.LinearLayout.LayoutParams(0, -2, 1f);
        hLp2.rightMargin = dp(6);
        hizliBar.addView(btnSonraki, hLp2);

        final android.widget.TextView btnSezonIzlendi = new android.widget.TextView(activity);
        btnSezonIzlendi.setText("✓ Sezon İzlendi");
        btnSezonIzlendi.setTextSize(12f);
        btnSezonIzlendi.setTypeface(yazi(1f));
        btnSezonIzlendi.setGravity(android.view.Gravity.CENTER);
        btnSezonIzlendi.setPadding(dp(10), dp(8), dp(10), dp(8));
        android.widget.LinearLayout.LayoutParams hLp3 = new android.widget.LinearLayout.LayoutParams(0, -2, 1.15f);
        hizliBar.addView(btnSezonIzlendi, hLp3);
        kolon.addView(hizliBar);

        // Sezon çipleri (yatay kaydırılabilir)
        final android.widget.LinearLayout sezonPills = new android.widget.LinearLayout(activity);
        if (liste.size() > 1) {
            android.widget.HorizontalScrollView sezonScroll = new android.widget.HorizontalScrollView(activity);
            sezonScroll.setHorizontalScrollBarEnabled(false);
            sezonScroll.setPadding(dp(16), dp(2), dp(16), dp(8));
            sezonPills.setOrientation(android.widget.LinearLayout.HORIZONTAL);
            sezonScroll.addView(sezonPills);
            kolon.addView(sezonScroll, new android.widget.LinearLayout.LayoutParams(-1, -2));
        }

        // Arama kutusu (bölüm sayısı > 8 olduğunda görünür)
        final android.widget.EditText araKutu = new android.widget.EditText(activity);
        araKutu.setHint("Bölüm no veya adı ile ara...");
        araKutu.setHintTextColor(0xFF64748B);
        araKutu.setTextColor(0xFFF8FAFC);
        araKutu.setTextSize(13f);
        araKutu.setSingleLine(true);
        araKutu.setPadding(dp(12), dp(9), dp(12), dp(9));
        android.graphics.drawable.GradientDrawable araBg = new android.graphics.drawable.GradientDrawable();
        araBg.setColor(0xFF151A26);
        araBg.setCornerRadius(dp(10));
        araBg.setStroke(dp(1), 0x22FFFFFF);
        araKutu.setBackground(araBg);
        android.widget.LinearLayout.LayoutParams araLp = new android.widget.LinearLayout.LayoutParams(-1, -2);
        araLp.leftMargin = dp(16);
        araLp.rightMargin = dp(16);
        araLp.bottomMargin = dp(8);
        kolon.addView(araKutu, araLp);

        View bolme = new View(activity);
        bolme.setBackgroundColor(0x18FFFFFF);
        kolon.addView(bolme, new android.widget.LinearLayout.LayoutParams(-1, dp(1)));

        final android.widget.ScrollView kaydir = new android.widget.ScrollView(activity);
        kaydir.setVerticalScrollBarEnabled(true);
        final android.widget.LinearLayout kartKolon = new android.widget.LinearLayout(activity);
        kartKolon.setOrientation(android.widget.LinearLayout.VERTICAL);
        kartKolon.setPadding(dp(14), dp(8), dp(14), dp(16));
        kaydir.addView(kartKolon);
        kolon.addView(kaydir, new android.widget.LinearLayout.LayoutParams(-1, 0, 1f));

        final boolean[] ilkKaydirmaYapildi = {false};

        final Runnable[] ciziciRef = new Runnable[1];
        ciziciRef[0] = () -> {
            int maxB = 12;
            for (int[] s : liste) {
                if (s[0] == seciliSezon[0]) {
                    maxB = Math.max(1, Math.min(s[1], 200));
                    break;
                }
            }
            seciliMaxB[0] = maxB;
            araKutu.setVisibility(maxB > 8 ? View.VISIBLE : View.GONE);

            boolean tumSezonIzlendi = true;
            for (int i = 1; i <= maxB; i++) {
                if (!sonIzlenenBolumler.contains(seciliSezon[0] + "_" + i)) {
                    tumSezonIzlendi = false;
                    break;
                }
            }
            btnSezonIzlendi.setText(tumSezonIzlendi ? "✓ Sezon İzlendi" : "Sezonu İşaretle");
            btnSezonIzlendi.setTextColor(tumSezonIzlendi ? 0xFF34D399 : 0xFFDFFF76);
            android.graphics.drawable.GradientDrawable szBg = new android.graphics.drawable.GradientDrawable();
            szBg.setColor(tumSezonIzlendi ? 0x2610B981 : 0x1CDFFF76);
            szBg.setCornerRadius(dp(10));
            szBg.setStroke(dp(1), tumSezonIzlendi ? 0x6610B981 : 0x45DFFF76);
            btnSezonIzlendi.setBackground(szBg);

            if (liste.size() > 1) {
                sezonPills.removeAllViews();
                for (final int[] sez : liste) {
                    final int sNo = sez[0];
                    final int sCount = Math.max(1, Math.min(sez[1], 200));
                    boolean sAktif = (sNo == seciliSezon[0]);
                    android.widget.TextView pill = new android.widget.TextView(activity);
                    pill.setText(sNo + ". Sezon (" + sCount + ")");
                    pill.setTextSize(12f);
                    pill.setTypeface(sAktif ? android.graphics.Typeface.DEFAULT_BOLD : yazi(1f));
                    pill.setTextColor(sAktif ? KOYU_ZEMIN : 0xFFCBD5E1);
                    pill.setPadding(dp(13), dp(7), dp(13), dp(7));
                    android.graphics.drawable.GradientDrawable pArka = new android.graphics.drawable.GradientDrawable();
                    pArka.setColor(sAktif ? LIME : 0x14FFFFFF);
                    pArka.setCornerRadius(dp(99));
                    if (!sAktif) pArka.setStroke(dp(1), 0x20FFFFFF);
                    pill.setBackground(pArka);
                    android.widget.LinearLayout.LayoutParams pLp = new android.widget.LinearLayout.LayoutParams(-2, -2);
                    pLp.rightMargin = dp(8);
                    pill.setOnClickListener(v -> {
                        seciliSezon[0] = sNo;
                        aramaFiltre[0] = "";
                        araKutu.setText("");
                        jsCalistir("window.dispatchEvent(new CustomEvent('cp-native-sezon-detay-iste', { detail: { sezon: " + sNo + " } }))");
                        if (ciziciRef[0] != null) ciziciRef[0].run();
                    });
                    sezonPills.addView(pill, pLp);
                }
            }

            kartKolon.removeAllViews();
            String q = aramaFiltre[0].trim().toLowerCase(java.util.Locale.ROOT);
            int eslesen = 0;
            View ilkAktifKart = null;

            for (int bNo = 1; bNo <= maxB; bNo++) {
                final int hedefB = bNo;
                final int hedefS = seciliSezon[0];
                final String key = hedefS + "_" + hedefB;
                final String hamAd = sonBolumAdlari.get(key);
                final String gorunenAd = (hamAd != null && !hamAd.isEmpty()) ? hamAd : (hedefB + ". Bölüm");
                if (!q.isEmpty()) {
                    String numaraStr = String.valueOf(hedefB);
                    String adLower = gorunenAd.toLowerCase(java.util.Locale.ROOT);
                    if (!numaraStr.contains(q) && !("b" + numaraStr).contains(q) && !adLower.contains(q)) {
                        continue;
                    }
                }
                eslesen++;
                final boolean oynuyor = (hedefS == sonSezon && hedefB == sonBolum);
                final boolean izlendi = sonIzlenenBolumler.contains(key);
                Integer sureDk = sonBolumSureleri.get(key);

                android.widget.LinearLayout kart = new android.widget.LinearLayout(activity);
                kart.setOrientation(android.widget.LinearLayout.HORIZONTAL);
                kart.setGravity(android.view.Gravity.CENTER_VERTICAL);
                kart.setPadding(dp(12), dp(11), dp(10), dp(11));
                android.graphics.drawable.GradientDrawable kBg = new android.graphics.drawable.GradientDrawable();
                if (oynuyor) {
                    kBg.setColor(0x22DFFF76);
                    kBg.setStroke(dp(1), 0x80DFFF76);
                } else if (izlendi) {
                    kBg.setColor(0x1410B981);
                    kBg.setStroke(dp(1), 0x4510B981);
                } else {
                    kBg.setColor(0x0EFFFFFF);
                    kBg.setStroke(dp(1), 0x1AFFFFFF);
                }
                kBg.setCornerRadius(dp(14));
                kart.setBackground(kBg);

                android.widget.TextView noKutu = new android.widget.TextView(activity);
                noKutu.setText(String.format(java.util.Locale.ROOT, "%02d", hedefB));
                noKutu.setGravity(android.view.Gravity.CENTER);
                noKutu.setTextSize(12.5f);
                noKutu.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
                noKutu.setTextColor(oynuyor ? KOYU_ZEMIN : (izlendi ? 0xFF34D399 : 0xFFCBD5E1));
                android.graphics.drawable.GradientDrawable noBg = new android.graphics.drawable.GradientDrawable();
                noBg.setColor(oynuyor ? LIME : (izlendi ? 0x2610B981 : 0x16FFFFFF));
                noBg.setCornerRadius(dp(9));
                noKutu.setBackground(noBg);
                android.widget.LinearLayout.LayoutParams noLp = new android.widget.LinearLayout.LayoutParams(dp(34), dp(34));
                noLp.rightMargin = dp(11);
                kart.addView(noKutu, noLp);

                android.widget.LinearLayout metinKolon = new android.widget.LinearLayout(activity);
                metinKolon.setOrientation(android.widget.LinearLayout.VERTICAL);
                android.widget.TextView adTxt = new android.widget.TextView(activity);
                adTxt.setText(gorunenAd);
                adTxt.setTextSize(14f);
                adTxt.setTypeface(oynuyor ? android.graphics.Typeface.DEFAULT_BOLD : yazi(1f));
                adTxt.setTextColor(oynuyor ? LIME : 0xFFF8FAFC);
                adTxt.setMaxLines(1);
                adTxt.setEllipsize(android.text.TextUtils.TruncateAt.END);
                metinKolon.addView(adTxt);

                String altYazi = "";
                if (sureDk != null && sureDk > 0) altYazi = sureDk + " dk";
                if (oynuyor) altYazi = altYazi.isEmpty() ? "Şu an oynatılıyor" : (altYazi + " · Şu an oynatılıyor");
                else if (izlendi) altYazi = altYazi.isEmpty() ? "İzlendi" : (altYazi + " · İzlendi");
                if (!altYazi.isEmpty()) {
                    android.widget.TextView altTxt = new android.widget.TextView(activity);
                    altTxt.setText(altYazi);
                    altTxt.setTextSize(11.5f);
                    altTxt.setTextColor(oynuyor ? 0xFFDFFF76 : (izlendi ? 0xFF34D399 : 0xFF94A3B8));
                    metinKolon.addView(altTxt);
                }
                android.widget.LinearLayout.LayoutParams mLp = new android.widget.LinearLayout.LayoutParams(0, -2, 1f);
                mLp.rightMargin = dp(8);
                kart.addView(metinKolon, mLp);

                // İzlenme işaretleme düğmesi (tüm listede doğrudan aç/kapa)
                android.widget.TextView izBtn = new android.widget.TextView(activity);
                izBtn.setText(izlendi ? "✓" : "○");
                izBtn.setGravity(android.view.Gravity.CENTER);
                izBtn.setTextSize(14f);
                izBtn.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
                izBtn.setTextColor(izlendi ? 0xFF34D399 : 0x99CBD5E1);
                android.graphics.drawable.GradientDrawable izBtnBg = new android.graphics.drawable.GradientDrawable();
                izBtnBg.setShape(android.graphics.drawable.GradientDrawable.OVAL);
                izBtnBg.setColor(izlendi ? 0x2E10B981 : 0x12FFFFFF);
                izBtnBg.setStroke(dp(1), izlendi ? 0xFF10B981 : 0x33FFFFFF);
                izBtn.setBackground(izBtnBg);
                izBtn.setOnClickListener(v -> {
                    boolean simdi = sonIzlenenBolumler.contains(key);
                    if (simdi) sonIzlenenBolumler.remove(key); else sonIzlenenBolumler.add(key);
                    if (hedefS == sonSezon && hedefB == sonBolum) {
                        sonMevcutIzlendi = !simdi;
                        kaynakDurumuUygula();
                    } else if (ciziciRef[0] != null) {
                        ciziciRef[0].run();
                    }
                    jsCalistir("window.dispatchEvent(new CustomEvent('cp-native-bolum-izlendi', { detail: { sezon: " + hedefS + ", bolum: " + hedefB + " } }))");
                });
                kart.addView(izBtn, new android.widget.LinearLayout.LayoutParams(dp(36), dp(36)));

                kart.setOnClickListener(v -> {
                    try { d.dismiss(); } catch (Exception ignored) {}
                    jsCalistir("window.dispatchEvent(new CustomEvent('cp-native-bolum-sec', { detail: { sezon: " + hedefS + ", bolum: " + hedefB + " } }))");
                });

                android.widget.LinearLayout.LayoutParams kartLp = new android.widget.LinearLayout.LayoutParams(-1, -2);
                kartLp.bottomMargin = dp(7);
                kartKolon.addView(kart, kartLp);
                if (oynuyor) ilkAktifKart = kart;
            }

            if (eslesen == 0) {
                android.widget.TextView bos = new android.widget.TextView(activity);
                bos.setText("Aranan bölüm bulunamadı.");
                bos.setTextColor(0xFF94A3B8);
                bos.setTextSize(13.5f);
                bos.setGravity(android.view.Gravity.CENTER);
                bos.setPadding(dp(12), dp(28), dp(12), dp(28));
                kartKolon.addView(bos);
            } else if (!ilkKaydirmaYapildi[0] && ilkAktifKart != null) {
                ilkKaydirmaYapildi[0] = true;
                final View hedefGorunum = ilkAktifKart;
                kaydir.post(() -> {
                    try { kaydir.smoothScrollTo(0, Math.max(0, hedefGorunum.getTop() - dp(16))); } catch (Exception ignored) {}
                });
            }
        };

        btnSezonIzlendi.setOnClickListener(v -> {
            int s = seciliSezon[0];
            int m = seciliMaxB[0];
            boolean tumu = true;
            for (int i = 1; i <= m; i++) {
                if (!sonIzlenenBolumler.contains(s + "_" + i)) { tumu = false; break; }
            }
            boolean yeniDurum = !tumu;
            for (int i = 1; i <= m; i++) {
                String k = s + "_" + i;
                if (yeniDurum) sonIzlenenBolumler.add(k); else sonIzlenenBolumler.remove(k);
            }
            if (s == sonSezon) sonMevcutIzlendi = yeniDurum;
            kaynakDurumuUygula();
            jsCalistir("window.dispatchEvent(new CustomEvent('cp-native-sezon-izlendi', { detail: { sezon: " + s + ", bolumSayisi: " + m + ", tamamlansin: " + yeniDurum + " } }))");
        });

        araKutu.addTextChangedListener(new android.text.TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {
                aramaFiltre[0] = s == null ? "" : s.toString();
                if (ciziciRef[0] != null) ciziciRef[0].run();
            }
            @Override public void afterTextChanged(android.text.Editable s) {}
        });

        bolumSheetRefresher = ciziciRef[0];
        ciziciRef[0].run();
        jsCalistir("window.dispatchEvent(new CustomEvent('cp-native-sezon-detay-iste', { detail: { sezon: " + seciliSezon[0] + " } }))");

        d.setContentView(kolon, new ViewGroup.LayoutParams(-1, -2));
        android.view.Window w = d.getWindow();
        if (w != null) {
            w.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            w.setGravity(android.view.Gravity.BOTTOM);
            w.addFlags(android.view.WindowManager.LayoutParams.FLAG_DIM_BEHIND);
            w.setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_HIDDEN);
            android.view.WindowManager.LayoutParams lp = w.getAttributes();
            lp.dimAmount = 0.65f;
            w.setAttributes(lp);
            w.setWindowAnimations(R.style.CpSheetAnim);
        }
        d.setCanceledOnTouchOutside(true);
        d.setOnDismissListener(di -> {
            aktifSheet = null;
            bolumSheetRefresher = null;
            chromeGoster();
        });
        aktifSheet = d;
        try {
            d.show();
            if (w != null) {
                int maxH = (int) (activity.getResources().getDisplayMetrics().heightPixels * 0.78f);
                android.view.ViewGroup.LayoutParams kp = kolon.getLayoutParams();
                kp.height = maxH;
                kolon.setLayoutParams(kp);
            }
        } catch (Exception ignored) {
            aktifSheet = null;
            bolumSheetRefresher = null;
        }
    }

    private android.graphics.drawable.Drawable ikonCizim(final String tip, final int renk) {
        return new android.graphics.drawable.Drawable() {
            private final android.graphics.Paint p = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
            @Override public void draw(android.graphics.Canvas c) {
                android.graphics.Rect b = getBounds();
                float w = b.width();
                float h = b.height();
                float l = b.left;
                float t = b.top;
                p.setColor(renk);
                p.setStyle(android.graphics.Paint.Style.STROKE);
                p.setStrokeWidth(Math.max(2f, dp(1.8f)));
                p.setStrokeCap(android.graphics.Paint.Cap.ROUND);
                p.setStrokeJoin(android.graphics.Paint.Join.ROUND);

                if ("chevron-left".equals(tip)) {
                    android.graphics.Path path = new android.graphics.Path();
                    path.moveTo(l + w * 0.62f, t + h * 0.22f);
                    path.lineTo(l + w * 0.34f, t + h * 0.50f);
                    path.lineTo(l + w * 0.62f, t + h * 0.78f);
                    c.drawPath(path, p);
                } else if ("lock".equals(tip) || "unlock".equals(tip)) {
                    android.graphics.RectF body = new android.graphics.RectF(
                            l + w * 0.22f, t + h * 0.46f, l + w * 0.78f, t + h * 0.86f);
                    c.drawRoundRect(body, w * 0.10f, w * 0.10f, p);
                    android.graphics.RectF shackle = new android.graphics.RectF(
                            l + w * 0.32f, t + h * 0.16f, l + w * 0.68f, t + h * 0.52f);
                    if ("lock".equals(tip)) {
                        c.drawArc(shackle, 180f, 180f, false, p);
                        c.drawLine(shackle.left, shackle.centerY(), shackle.left, body.top, p);
                        c.drawLine(shackle.right, shackle.centerY(), shackle.right, body.top, p);
                    } else {
                        c.drawArc(shackle, 180f, 135f, false, p);
                        c.drawLine(shackle.left, shackle.centerY(), shackle.left, body.top, p);
                    }
                } else if ("skip-back".equals(tip)) {
                    c.drawLine(l + w * 0.24f, t + h * 0.24f, l + w * 0.24f, t + h * 0.76f, p);
                    android.graphics.Path path = new android.graphics.Path();
                    path.moveTo(l + w * 0.74f, t + h * 0.24f);
                    path.lineTo(l + w * 0.38f, t + h * 0.50f);
                    path.lineTo(l + w * 0.74f, t + h * 0.76f);
                    path.close();
                    c.drawPath(path, p);
                } else if ("skip-forward".equals(tip)) {
                    android.graphics.Path path = new android.graphics.Path();
                    path.moveTo(l + w * 0.26f, t + h * 0.24f);
                    path.lineTo(l + w * 0.62f, t + h * 0.50f);
                    path.lineTo(l + w * 0.26f, t + h * 0.76f);
                    path.close();
                    c.drawPath(path, p);
                    c.drawLine(l + w * 0.76f, t + h * 0.24f, l + w * 0.76f, t + h * 0.76f, p);
                } else if ("list".equals(tip)) {
                    c.drawLine(l + w * 0.20f, t + h * 0.28f, l + w * 0.80f, t + h * 0.28f, p);
                    c.drawLine(l + w * 0.20f, t + h * 0.50f, l + w * 0.80f, t + h * 0.50f, p);
                    c.drawLine(l + w * 0.20f, t + h * 0.72f, l + w * 0.62f, t + h * 0.72f, p);
                } else if ("moon".equals(tip)) {
                    android.graphics.Path path = new android.graphics.Path();
                    path.moveTo(l + w * 0.60f, t + h * 0.16f);
                    path.cubicTo(l + w * 0.30f, t + h * 0.22f, l + w * 0.16f, t + h * 0.48f, l + w * 0.28f, t + h * 0.72f);
                    path.cubicTo(l + w * 0.40f, t + h * 0.90f, l + w * 0.68f, t + h * 0.88f, l + w * 0.82f, t + h * 0.68f);
                    path.cubicTo(l + w * 0.60f, t + h * 0.72f, l + w * 0.42f, t + h * 0.56f, l + w * 0.46f, t + h * 0.34f);
                    path.cubicTo(l + w * 0.48f, t + h * 0.26f, l + w * 0.54f, t + h * 0.20f, l + w * 0.60f, t + h * 0.16f);
                    path.close();
                    c.drawPath(path, p);
                }
            }
            @Override public void setAlpha(int alpha) {}
            @Override public void setColorFilter(android.graphics.ColorFilter colorFilter) {}
            @Override public int getOpacity() { return android.graphics.PixelFormat.TRANSLUCENT; }
        };
    }

    private android.widget.ImageView ustVektorYuvarlakDugme(String tip, int renk, int capPx, Runnable is) {
        android.widget.ImageView dugme = new android.widget.ImageView(activity);
        dugme.setImageDrawable(ikonCizim(tip, renk));
        int pad = Math.max(dp(7), capPx / 4);
        dugme.setPadding(pad, pad, pad, pad);
        dugme.setScaleType(android.widget.ImageView.ScaleType.FIT_CENTER);
        android.graphics.drawable.GradientDrawable arka = new android.graphics.drawable.GradientDrawable();
        arka.setColor(0xA612151C);
        arka.setCornerRadius(capPx / 2f);
        arka.setStroke(dp(1), 0x28FFFFFF);
        dugme.setBackground(arka);
        dugme.setOnClickListener(v -> { if (is != null) is.run(); });
        return dugme;
    }

    private android.widget.ImageView ustVektorKapsulDugme(String tip, int renk, int genislikPx, int yukseklikPx, Runnable is) {
        android.widget.ImageView dugme = new android.widget.ImageView(activity);
        dugme.setImageDrawable(ikonCizim(tip, renk));
        int padV = dp(8);
        int padH = dp(10);
        dugme.setPadding(padH, padV, padH, padV);
        dugme.setScaleType(android.widget.ImageView.ScaleType.FIT_CENTER);
        android.graphics.drawable.GradientDrawable arka = new android.graphics.drawable.GradientDrawable();
        arka.setColor(0xBF181C24);
        arka.setCornerRadius(yukseklikPx / 2f);
        arka.setStroke(dp(1), 0x2EFFFFFF);
        dugme.setBackground(arka);
        dugme.setOnClickListener(v -> { if (is != null) is.run(); });
        return dugme;
    }

    private android.widget.TextView ustYuvarlakDugme(String metin, float textSizeSp, int capPx, Runnable is) {
        android.widget.TextView dugme = new android.widget.TextView(activity);
        dugme.setText(metin);
        dugme.setTextSize(textSizeSp);
        dugme.setTextColor(0xFFFFFFFF);
        dugme.setGravity(android.view.Gravity.CENTER);
        android.graphics.drawable.GradientDrawable arka = new android.graphics.drawable.GradientDrawable();
        arka.setColor(KOYU_PILL);
        arka.setCornerRadius(capPx / 2f);
        arka.setStroke(dp(1), 0x33FFFFFF);
        dugme.setBackground(arka);
        dugme.setOnClickListener(v -> { if (is != null) is.run(); });
        return dugme;
    }

    private void ekranKilitle(boolean kilitle) {
        ekranKilitliMi = kilitle;
        if (kilitle) {
            if (aktifSheet != null) { try { aktifSheet.dismiss(); } catch (Exception ignored) {} }
            chromeGizle();
            if (kilitAcPill != null) {
                kilitAcPill.animate().cancel();
                kilitAcPill.setAlpha(1f);
                kilitAcPill.setScaleX(1f);
                kilitAcPill.setScaleY(1f);
                kilitAcPill.setVisibility(View.VISIBLE);
            }
        } else {
            if (kilitAcPill != null) {
                kilitAcPill.animate().cancel();
                kilitAcPill.setVisibility(View.GONE);
            }
            chromeGoster();
        }
    }

    private void kilitAcPillVurgula() {
        if (kilitAcPill == null) return;
        kilitAcPill.setVisibility(View.VISIBLE);
        kilitAcPill.setAlpha(1f);
        kilitAcPill.animate().cancel();
        kilitAcPill.animate().scaleX(1.07f).scaleY(1.07f).setDuration(110)
                .withEndAction(() -> {
                    if (kilitAcPill != null) kilitAcPill.animate().scaleX(1f).scaleY(1f).setDuration(110).start();
                }).start();
    }

    private void guncleSaat() {
        if (saatMetni == null) return;
        try {
            saatMetni.setText(new java.text.SimpleDateFormat("HH:mm", java.util.Locale.ROOT)
                    .format(new java.util.Date()));
        } catch (Exception ignored) {}
    }

    /** Kaynaklar dock düğmesi: 3 katmanlı lime ikon + etiket + canlı sayaç rozeti. */
    private android.widget.LinearLayout kaynaklarDockDugme() {
        android.widget.LinearLayout dugme = new android.widget.LinearLayout(activity);
        dugme.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        dugme.setGravity(android.view.Gravity.CENTER_VERTICAL);
        dugme.setPadding(dp(11), dp(7), dp(11), dp(7));
        android.graphics.drawable.GradientDrawable arka = new android.graphics.drawable.GradientDrawable();
        arka.setColor(0x14FFFFFF);
        arka.setCornerRadius(dp(18));
        dugme.setBackground(arka);

        android.widget.ImageView ikon = new android.widget.ImageView(activity);
        ikon.setImageDrawable(new android.graphics.drawable.Drawable() {
            private final android.graphics.Paint p = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
            @Override public void draw(android.graphics.Canvas c) {
                android.graphics.Rect b = getBounds();
                p.setColor(LIME);
                float h = Math.max(dp(2), b.height() * 0.16f);
                float x0 = b.left + b.width() * 0.12f;
                float x1 = b.right - b.width() * 0.12f;
                c.drawRoundRect(x0, b.top + b.height() * 0.18f, x1, b.top + b.height() * 0.18f + h, h / 2f, h / 2f, p);
                c.drawRoundRect(x0, b.centerY() - h / 2f, x1, b.centerY() + h / 2f, h / 2f, h / 2f, p);
                c.drawRoundRect(x0, b.bottom - b.height() * 0.18f - h, x1, b.bottom - b.height() * 0.18f, h / 2f, h / 2f, p);
            }
            @Override public void setAlpha(int alpha) {}
            @Override public void setColorFilter(android.graphics.ColorFilter colorFilter) {}
            @Override public int getOpacity() { return android.graphics.PixelFormat.TRANSLUCENT; }
        });
        android.widget.LinearLayout.LayoutParams ikLp = new android.widget.LinearLayout.LayoutParams(dp(16), dp(16));
        ikLp.rightMargin = dp(6);
        dugme.addView(ikon, ikLp);

        android.widget.TextView etiket = new android.widget.TextView(activity);
        etiket.setText("Kaynaklar");
        etiket.setTextColor(0xFFFFFFFF);
        etiket.setTextSize(12f);
        etiket.setTypeface(yazi(1f));
        etiket.setSingleLine(true);
        dugme.addView(etiket);

        kaynaklarSayacBadge = new android.widget.TextView(activity);
        kaynaklarSayacBadge.setTextColor(LIME);
        kaynaklarSayacBadge.setTextSize(10.5f);
        kaynaklarSayacBadge.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        kaynaklarSayacBadge.setSingleLine(true);
        kaynaklarSayacBadge.setPadding(dp(6), dp(1), dp(6), dp(1));
        android.graphics.drawable.GradientDrawable badgeArka = new android.graphics.drawable.GradientDrawable();
        badgeArka.setColor(0x24DFFF76);
        badgeArka.setCornerRadius(dp(9));
        kaynaklarSayacBadge.setBackground(badgeArka);
        kaynaklarSayacBadge.setVisibility(View.GONE);
        android.widget.LinearLayout.LayoutParams bLp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        bLp.leftMargin = dp(5);
        dugme.addView(kaynaklarSayacBadge, bLp);

        android.widget.LinearLayout.LayoutParams lp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        lp.leftMargin = dp(2);
        lp.rightMargin = dp(2);
        dugme.setLayoutParams(lp);
        dugme.setClickable(true);
        dugme.setOnClickListener(v -> {
            chromeGoster();
            sheetKaynaklar();
        });
        return dugme;
    }

    /** Dock pill düğmesi: kompakt yatay ikon + etiket. */
    private android.widget.LinearLayout dockDugme(int ikonRes, String ad, boolean aktif, Runnable is) {
        android.widget.LinearLayout dugme = new android.widget.LinearLayout(activity);
        dugme.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        dugme.setGravity(android.view.Gravity.CENTER_VERTICAL);
        dugme.setPadding(dp(11), dp(7), dp(11), dp(7));
        android.graphics.drawable.GradientDrawable arka = new android.graphics.drawable.GradientDrawable();
        arka.setColor(aktif ? 0x14FFFFFF : 0x0AFFFFFF);
        arka.setCornerRadius(dp(18));
        dugme.setBackground(arka);
        android.widget.ImageView ikon = new android.widget.ImageView(activity);
        ikon.setImageResource(ikonRes);
        ikon.setColorFilter(aktif ? YAZI_ACIK : 0x66FFFFFF, android.graphics.PorterDuff.Mode.SRC_ATOP);
        android.widget.LinearLayout.LayoutParams ikLp = new android.widget.LinearLayout.LayoutParams(dp(17), dp(17));
        ikLp.rightMargin = dp(6);
        dugme.addView(ikon, ikLp);
        android.widget.TextView etiket = new android.widget.TextView(activity);
        etiket.setText(ad);
        etiket.setTextColor(aktif ? YAZI_ACIK : 0x66FFFFFF);
        etiket.setTextSize(12f);
        etiket.setTypeface(yazi(1f));
        etiket.setSingleLine(true);
        dugme.addView(etiket);
        android.widget.LinearLayout.LayoutParams lp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        lp.leftMargin = dp(2);
        lp.rightMargin = dp(2);
        dugme.setLayoutParams(lp);
        dugme.setClickable(true);
        dugme.setOnClickListener(v -> {
            chromeGoster();
            if (is != null) is.run();
        });
        return dugme;
    }

    // ── krom görünürlük yönetimi ──────────────────────────────────────────
    /** ±10 sn yuvarlak düğme fabrikası (koyu daire + 1dp sınır + iki satır etiket). */
    private android.widget.TextView yuvarlakAtlaDugmesi(String metin, int gravity, int sn) {
        android.widget.TextView dugme = new android.widget.TextView(activity);
        dugme.setText(metin);
        dugme.setTextColor(0xFFFFFFFF);
        dugme.setTextSize(13);
        dugme.setTypeface(yazi(1f));
        dugme.setGravity(android.view.Gravity.CENTER);
        dugme.setLineSpacing(0f, 0.85f);
        android.graphics.drawable.GradientDrawable arka = new android.graphics.drawable.GradientDrawable();
        arka.setColor(0x990A0E16);
        arka.setCornerRadius(dp(28));
        arka.setStroke(dp(1), 0x33FFFFFF);
        dugme.setBackground(arka);
        dugme.setOnClickListener(v -> {
            atla(sn);
            skipGoster(sn < 0);
            chromeGoster();
        });
        return dugme;
    }

    private void chromeGoster() {
        if (ekranKilitliMi) return;
        chromeAcikMi = true;
        if (chromeUst != null) { chromeUst.animate().cancel(); chromeUst.setAlpha(1f); chromeUst.setVisibility(View.VISIBLE); }
        if (chromeAlt != null) { chromeAlt.animate().cancel(); chromeAlt.setAlpha(1f); chromeAlt.setVisibility(View.VISIBLE); }
        if (ortaKapsayici != null) { ortaKapsayici.animate().cancel(); ortaKapsayici.setAlpha(1f); ortaKapsayici.setVisibility(View.VISIBLE); }
        if (ortadaOynat != null) { ortadaOynat.setAlpha(1f); ortadaOynat.setVisibility(View.VISIBLE); }
        if (skipSol != null) { skipSol.setAlpha(1f); skipSol.setVisibility(View.VISIBLE); }
        if (skipSag != null) { skipSag.setAlpha(1f); skipSag.setVisibility(View.VISIBLE); }
        zamanlayiciyiKur();
    }

    private void chromeGizle() {
        if (!chromeAcikMi) return;
        chromeAcikMi = false;
        // SADECE solmak yetmez: alpha-0 View dokunmayı hâlâ yer. Görünmez
        // krom GONE olmalı ki ekranın her yeri jest alanına düşsün ve tek
        // dokunuş playerı açsın.
        if (chromeUst != null) chromeUst.animate().alpha(0f).setDuration(220)
                .withEndAction(() -> { if (!chromeAcikMi && chromeUst != null) chromeUst.setVisibility(View.GONE); }).start();
        if (chromeAlt != null) chromeAlt.animate().alpha(0f).setDuration(220)
                .withEndAction(() -> { if (!chromeAcikMi && chromeAlt != null) chromeAlt.setVisibility(View.GONE); }).start();
        if (ortaKapsayici != null) {
            ortaKapsayici.animate().alpha(0f).setDuration(220)
                    .withEndAction(() -> { if (!chromeAcikMi && ortaKapsayici != null) ortaKapsayici.setVisibility(View.GONE); }).start();
        } else {
            if (ortadaOynat != null) ortadaOynat.animate().alpha(0f).setDuration(220)
                    .withEndAction(() -> { if (!chromeAcikMi && ortadaOynat != null) ortadaOynat.setVisibility(View.GONE); }).start();
            if (skipSol != null) skipSol.animate().alpha(0f).setDuration(220)
                    .withEndAction(() -> { if (!chromeAcikMi && skipSol != null) skipSol.setVisibility(View.GONE); }).start();
            if (skipSag != null) skipSag.animate().alpha(0f).setDuration(220)
                    .withEndAction(() -> { if (!chromeAcikMi && skipSag != null) skipSag.setVisibility(View.GONE); }).start();
        }
        if (gizleGorevi != null) kromIsci.removeCallbacks(gizleGorevi);
    }

    /** 5.5 sn boşta kalınca krom gizlenir; sheet/sürükleme/oynatmama/kilit engel. */
    private void zamanlayiciyiKur() {
        if (gizleGorevi == null) gizleGorevi = () -> {
            boolean oynuyor = player != null && player.isPlaying();
            if (oynuyor && aktifSheet == null && !surukleMi && !ekranKilitliMi) chromeGizle();
        };
        kromIsci.removeCallbacks(gizleGorevi);
        kromIsci.postDelayed(gizleGorevi, 5500);
    }

    private void skipGoster(boolean sol) {
        if (skipEtiket == null) return;
        skipEtiket.setText(sol ? "↺  10 sn" : "10 sn  ↻");
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) skipEtiket.getLayoutParams();
        lp.gravity = android.view.Gravity.CENTER_VERTICAL | (sol
                ? android.view.Gravity.START : android.view.Gravity.END);
        lp.leftMargin = sol ? dp(48) : 0;
        lp.rightMargin = sol ? 0 : dp(48);
        skipEtiket.setLayoutParams(lp);
        skipEtiket.setAlpha(0f);
        skipEtiket.setScaleX(0.85f);
        skipEtiket.setScaleY(0.85f);
        skipEtiket.setVisibility(View.VISIBLE);
        skipEtiket.animate().alpha(1f).scaleX(1f).scaleY(1f).setDuration(140)
                .withEndAction(() -> skipEtiket.animate().alpha(0f).setStartDelay(450).setDuration(260).start())
                .start();
    }

    /** İnce lime scrubber: yol/tampon/oynanan + sürüklerken süre balonu. */
    private final class SeekHat extends android.view.View {
        SeekHat() { super(activity); }
        private long sure, konum, tampon, surukleMs = -1;
        private final android.graphics.Paint yol = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Paint tamponP = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Paint dolgu = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Paint balon = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        private final android.graphics.Paint balonYazi = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        {
            yol.setColor(0x40FFFFFF); yol.setStrokeWidth(dp(3)); yol.setStrokeCap(android.graphics.Paint.Cap.ROUND);
            tamponP.setColor(0x8CFFFFFF); tamponP.setStrokeWidth(dp(3)); tamponP.setStrokeCap(android.graphics.Paint.Cap.ROUND);
            dolgu.setColor(LIME); dolgu.setStrokeWidth(dp(4)); dolgu.setStrokeCap(android.graphics.Paint.Cap.ROUND);
            balon.setColor(0xE6000000);
            balonYazi.setColor(0xFFFFFFFF); balonYazi.setTextSize(sp13()); balonYazi.setTextAlign(android.graphics.Paint.Align.CENTER);
        }
        private float sp13() { return 13f * activity.getResources().getDisplayMetrics().scaledDensity; }
        void guncelle(long pozMs, long sureMs, long tamponMs) {
            konum = pozMs; sure = sureMs; tampon = tamponMs;
            invalidate();
        }
        private long msFromX(float x) {
            if (sure <= 0) return 0;
            float oran = Math.max(0f, Math.min(1f, (x - dp(2)) / (getWidth() - dp(4))));
            return (long) (oran * sure);
        }
        @Override protected void onDraw(android.graphics.Canvas c) {
            float y = getHeight() - dp(15);
            float x0 = dp(2), x1 = getWidth() - dp(2);
            c.drawLine(x0, y, x1, y, yol);
            if (sure > 0) {
                float xT = x0 + (x1 - x0) * Math.min(1f, Math.max(0f, tampon / (float) sure));
                long gosterim = surukleMs >= 0 ? surukleMs : konum;
                float xK = x0 + (x1 - x0) * Math.min(1f, Math.max(0f, gosterim / (float) sure));
                c.drawLine(x0, y, xT, y, tamponP);
                c.drawLine(x0, y, xK, y, dolgu);
                // Başparmak: beyaz halka + lime dolgu (Netflix inceliği).
                c.drawCircle(xK, y, dp(7), yol);
                yol.setColor(0x33FFFFFF);
                c.drawCircle(xK, y, dp(4.4f), dolgu);
                yol.setColor(0x40FFFFFF);
                if (surukleMi) {
                    String metin = sureMetni(gosterim);
                    float tw = balonYazi.measureText(metin) + dp(18);
                    float bx = Math.max(tw / 2 + dp(6), Math.min(getWidth() - tw / 2 - dp(6), xK));
                    float by = y - dp(34);
                    c.drawRoundRect(bx - tw / 2, by - dp(12), bx + tw / 2, by + dp(12), dp(9), dp(9), balon);
                    c.drawText(metin, bx, by + sp13() * 0.36f, balonYazi);
                }
            }
        }
        @Override public boolean onTouchEvent(android.view.MotionEvent ev) {
            if (ekranKilitliMi || sure <= 0) return false;
            switch (ev.getActionMasked()) {
                case android.view.MotionEvent.ACTION_DOWN:
                    surukleMi = true;
                    kromIsci.removeCallbacks(gizleGorevi);
                    surukleMs = msFromX(ev.getX());
                    if (saatSol != null) saatSol.setText(sureMetni(surukleMs));
                    invalidate();
                    return true;
                case android.view.MotionEvent.ACTION_MOVE:
                    surukleMs = msFromX(ev.getX());
                    if (saatSol != null) saatSol.setText(sureMetni(surukleMs));
                    invalidate();
                    return true;
                case android.view.MotionEvent.ACTION_UP:
                case android.view.MotionEvent.ACTION_CANCEL:
                    long hedef = surukleMs;
                    surukleMs = -1;
                    surukleMi = false;
                    invalidate();
                    if (ev.getActionMasked() == android.view.MotionEvent.ACTION_UP && hedef >= 0 && player != null) {
                        player.seekTo(hedef); // bırakınca TEK seek (sürüklerken spam yok)
                        konum = hedef;
                        if (saatSol != null) saatSol.setText(sureMetni(hedef));
                    }
                    zamanlayiciyiKur();
                    return true;
                default:
                    return super.onTouchEvent(ev);
            }
        }
    }


    private static final int[] ORAN_MODLERI = {
            androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_FIT,
            androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_ZOOM,
            androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_FILL,
    };
    private static final String[] ORAN_ADALRI = {"Sığdır (siyah kenar)", "Yakınlaştır (kırp)", "Ger (uzat)"};
    // Altyazı boyutu: DEFAULT_TEXT_SIZE_FRACTION çarpanları; stil: CaptionStyle tablosu.
    private static final float[] BOYUT_CARPANLARI = {0.75f, 1f, 1.4f};
    private static final String[] BOYUT_ADALRI = {"Küçük", "Normal", "Büyük"};
    private static final String[] STIL_ADALRI = {"Varsayılan (gömülü)", "Beyaz · siyah kutu", "Sarı · siyah kutu", "Konturlu"};

    // Kullanıcı düzenlemesi (2026-10-28): her şey kendi alt menüsünde —
    // Altyazılar (Yok/Otomatik + gerçek track listesi + boyut + stil),
    // Ses (Otomatik + track listesi), Oynatma hızı, En-boy ayrı.
    // Track listeleri her açılışta player.getCurrentTracks()'ten canlı okunur.
    private static final float[] HIZLAR = {0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f};
    private static final String[] HIZ_ADALRI = {"0,5x", "0,75x", "Normal", "1,25x", "1,5x", "2x"};

    private java.util.List<androidx.media3.common.Tracks.Group> turGruplari(int tur) {
        java.util.List<androidx.media3.common.Tracks.Group> out = new java.util.ArrayList<>();
        if (player == null) return out;
        for (androidx.media3.common.Tracks.Group g : player.getCurrentTracks().getGroups())
            if (g.getType() == tur) out.add(g);
        return out;
    }

    // Dil kodu → Türkçe ad (kullanıcı 2026-10-28: "Parça 1 yazmasın, dublaj neyse o yazsın").
    private static final java.util.Map<String, String> DIL_ADLARI = new java.util.HashMap<>();
    static {
        DIL_ADLARI.put("tr", "Türkçe"); DIL_ADLARI.put("en", "İngilizce");
        DIL_ADLARI.put("de", "Almanca"); DIL_ADLARI.put("fr", "Fransızca");
        DIL_ADLARI.put("es", "İspanyolca"); DIL_ADLARI.put("it", "İtalyanca");
        DIL_ADLARI.put("ru", "Rusça"); DIL_ADLARI.put("ja", "Japonca");
        DIL_ADLARI.put("ko", "Korece"); DIL_ADLARI.put("zh", "Çince");
        DIL_ADLARI.put("ar", "Arapça"); DIL_ADLARI.put("hi", "Hintçe");
        DIL_ADLARI.put("pt", "Portekizce"); DIL_ADLARI.put("nl", "Felemenkçe");
        DIL_ADLARI.put("sv", "İsveççe"); DIL_ADLARI.put("pl", "Lehçe");
        DIL_ADLARI.put("uk", "Ukraynaca"); DIL_ADLARI.put("fa", "Farsça");
        DIL_ADLARI.put("az", "Azerbaycanca"); DIL_ADLARI.put("el", "Yunanca");
    }

    /* Dil tahmini zinciri (kullanıcı 2026-10-28): "Ses 1" yazmak yerine
       kaynağın VERDİĞİ ipuçlarından dili otomatik çöz. Sıra: Format.label →
       Format.language (BCP47) → label|language|id birleşik metninde anahtar
       kelime/ISO kodu araması → kanıt yoksa kanala göre tanımlayıcı ad.
       HLS rendition'larının NAME/id alanları ("r2817-tr", "Dublaj", "eng")
       çoğu TR kaynağında dili taşır; Media3 bunları Format'a koyar. */
    private static String izDilTahmin(String birlesik, boolean sesMi) {
        String ham = (" " + birlesik.toLowerCase(java.util.Locale.ROOT).replaceAll("[^a-z0-9]+", " ") + " ");
        boolean dub = ham.contains(" dublaj ") || ham.contains(" dubla") || ham.contains("dublaj")
                || ham.contains(" dubbed") || ham.contains(" dub ") || ham.contains("dub ");
        String bulundu = null;
        if (dub || ham.contains(" turk") || ham.contains(" turkish") || ham.contains(" trke")
                || ham.contains(" trk ") || ham.contains(" tr ") || ham.contains("tr-")) bulundu = "Türkçe";
        else if (ham.contains("ingil") || ham.contains("english") || ham.contains(" eng ")
                || ham.contains(" en ") || ham.contains("en-") || ham.contains(" ing ")) bulundu = "İngilizce";
        else if (ham.contains("alman") || ham.contains("german") || ham.contains(" deu")
                || ham.contains(" ger ") || ham.contains(" de ")) bulundu = "Almanca";
        else if (ham.contains("frans") || ham.contains("french") || ham.contains(" fra")
                || ham.contains(" fr ")) bulundu = "Fransızca";
        else if (ham.contains("ispany") || ham.contains("spanish") || ham.contains(" spa")
                || ham.contains(" es ")) bulundu = "İspanyolca";
        else if (ham.contains("ital")) bulundu = "İtalyanca";
        else if (ham.contains("rus ") || ham.contains("russian")) bulundu = "Rusça";
        else if (ham.contains("japon") || ham.contains("japanese") || ham.contains(" ja ")
                || ham.contains("jpn")) bulundu = "Japonca";
        else if (ham.contains("kore") || ham.contains(" ko ")) bulundu = "Korece";
        else if (ham.contains("cince") || ham.contains("chinese") || ham.contains("zh")) bulundu = "Çince";
        else if (ham.contains("arap") || ham.contains(" ar ")) bulundu = "Arapça";
        if (bulundu == null && dub) bulundu = "Türkçe"; // dublaj = TR ses (yerel kaynak kuralı)
        if (bulundu == null) return null;
        return (sesMi && dub && bulundu.equals("Türkçe")) ? "Türkçe (Dublaj)" : bulundu;
    }

    /* Dil ipucu (JS → native): yayın kartı analizi dublaj/altyazılı bilgisini
       zaten çözüyor (yayinSesBilgisi); HLS metadata'sı suskunsa ses satırının
       adı bundan üretilir — "Ses 1" yerine "Türkçe (Dublaj)" (kullanıcı 2026-10-28). */
    private volatile String dilIpucu = "";
    /** Yükleme-anı altyazı kimlikleri (etiket+dil) — sheet satır adları bundan okur. */
    private final java.util.List<String> senkEtiketler =
            java.util.Collections.synchronizedList(new java.util.ArrayList<String>());
    private final java.util.List<String> senkDiller =
            java.util.Collections.synchronizedList(new java.util.ArrayList<String>());
    /** Ticker'ın 500ms'lik iz cache'i — adVer worker thread'den de okunabilir. */
    private volatile boolean altyaziYolVarMi = false;
    private volatile int sesYolSayisi = 0;
    void dilIpucuAyarla(String v) { dilIpucu = v == null ? "" : v.trim(); }

    /** izAdi + dil ipucu birleşimi: Format suskunsa JS'in bildiğini kullan. */
    private String adVer(androidx.media3.common.Format f, int sira, boolean sesMi) {
        String ad = izAdi(f, sira, sesMi);
        if (!sesMi && ad.startsWith("Altyazı ")) {
            // Yedekten (JS altyaziJson) oku: "Altyazı 1" yerine dil/etiket.
            if (sira >= 0 && sira < senkEtiketler.size()) {
                String et = senkEtiketler.get(sira);
                String dy = senkDiller.get(sira);
                String harita = DIL_ADLARI.get(dy == null ? "" : dy.toLowerCase(java.util.Locale.ROOT));
                String isim = harita;
                if (isim == null && et != null && !et.isEmpty()
                        && !et.equalsIgnoreCase("Altyazı") && !et.equalsIgnoreCase("altyazi")) isim = et;
                if (isim == null && dy != null && !dy.isEmpty()) isim = izDilTahmin(dy, false);
                if (isim != null && !isim.isEmpty()) return isim;
            }
            // Akışa GÖMÜLÜ altyazı (muxed VTT) — dil kutusu boş. Bu kaynaklarda
            // gömülü altyazı Türkçedir (site kuralı; "Altyazı 1" yasak —
            // kullanıcı 2026-10-28).
            return "Türkçe altyazı";
        }
        String ipucu = dilIpucu;
        if (sesMi && ad.startsWith("Ses ")) {
            int nokta = ad.indexOf('·');
            String kuyruk = nokta > 0 ? " · " + ad.substring(nokta + 1).trim() : "";
            if (!ipucu.isEmpty()) {
                if (ipucu.contains("dublaj") || ipucu.contains("dub"))
                    ad = "Türkçe (Dublaj)" + kuyruk;
                else if (ipucu.contains("altyaz") || ipucu.contains("sub") || ipucu.contains("orijinal"))
                    ad = "Orijinal dil" + kuyruk;
            } else if (sesYolSayisi <= 1) {
                // Kanitsiz tek bilinmeyen ses yoluna ASLA sahte "Türkçe (Dublaj)" deme.
                // Yalnızca açık dublaj ipucu (yukarıdaki blok) varsa Dublaj yazılır.
                ad = "Orijinal dil" + kuyruk;
            }
        }
        return ad;
    }

    private static String izAdi(androidx.media3.common.Format f, int sira, boolean sesMi) {
        if (f.label != null && !f.label.isEmpty()) {
            // Etiket çıplak kod olabilir ("tr") — Türkçe okunabilir ada çevir.
            String etiketKucuk = f.label.toLowerCase(java.util.Locale.ROOT).trim();
            String harita = DIL_ADLARI.get(etiketKucuk);
            return harita != null ? harita : f.label;
        }
        String dil = f.language == null ? "" : f.language.toLowerCase(java.util.Locale.ROOT);
        String ad = DIL_ADLARI.get(dil);
        if (ad != null) return (sesMi && dil.equals("tr")) ? "Türkçe (Dublaj)" : ad;
        // language yok/`und`/`mis`: id + language birleşik metninde kazı yap.
        String birlesik = (f.language == null ? "" : f.language) + " " + (f.id == null ? "" : f.id)
                + " " + (f.label == null ? "" : f.label);
        String tahmin = izDilTahmin(birlesik, sesMi);
        if (tahmin != null) return tahmin;
        if (!dil.isEmpty() && !dil.equals("und") && !dil.equals("mis") && !dil.equals("zxx"))
            return dil.toUpperCase(java.util.Locale.ROOT);
        if (sesMi) {
            // Kanıt yoksa "Ses 1" deme — en azından kanalı söyle (kullanıcı 2026-10-28).
            String kanal = f.channelCount <= 1 ? "Mono" : f.channelCount == 2 ? "Stereo" : "5.1+";
            return "Ses " + (sira + 1) + " · " + kanal
                    + (f.bitrate > 0 ? " · " + Math.round(f.bitrate / 1000f) + " kbps" : "");
        }
        return "Altyazı " + (sira + 1);
    }

    /** Tek bir izi seçer (sheet satırlarından çağrılır; menuId hesapları yok). */
    private void izSecDuz(int tip, androidx.media3.common.Tracks.Group grp, int i) {
        if (player == null) return;
        try {
            player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                    .setTrackTypeDisabled(tip, false)
                    .clearOverridesOfType(tip)
                    .setOverrideForType(new androidx.media3.common.TrackSelectionOverride(
                            grp.getMediaTrackGroup(), java.util.Collections.singletonList(i)))
                    .build());
        } catch (Exception ignored) {}
    }

    /** Bu türde elle seçilmiş bir iz var mı? (sheets'te "Yok" tikini belirler) */
    private boolean izSeciliMi(int tip) {
        for (androidx.media3.common.Tracks.Group g : turGruplari(tip))
            for (int i = 0; i < g.length; i++) if (g.isTrackSelected(i)) return true;
        return false;
    }

    private void izKapat(int tur) {
        if (player == null) return;
        androidx.media3.common.TrackSelectionParameters.Builder b =
                player.getTrackSelectionParameters().buildUpon().clearOverridesOfType(tur);
        for (androidx.media3.common.Tracks.Group g : turGruplari(tur))
            b.setOverrideForType(new androidx.media3.common.TrackSelectionOverride(
                    g.getMediaTrackGroup(), java.util.Collections.emptyList()));
        player.setTrackSelectionParameters(b.build());
    }

    private void izOtomatik(int tur) {
        if (player == null) return;
        player.setTrackSelectionParameters(player.getTrackSelectionParameters().buildUpon()
                .clearOverridesOfType(tur).build());
    }

    // ── ALTTAN AÇILAN KOYU SAYFALAR (sheets) ─────────────────────────────
    // PopupMenu devri bitti (2026-10-28): segment dokununca ekranın altından
    // yuvarlatılmış koyu panel kayar (Stremio/Netflix davranışı). Material
    // bağımlılığı yok: Dialog + slide animasyonu (res/anim) + saf View satırlar.
    // Sheet açıkken auto-hide durur ve yan çift-dokunma sarımı devre dışıdır.
    private static final class Satir {
        final String ad; final boolean secili; final Runnable is; final boolean pasif;
        /** Alt başlık satırı (BÖLÜM etiketi): tıklanmaz, sadece gruplar (kullanıcı 2026-10-29). */
        final boolean bolum;
        /** Altyazı önizlemesi: -1 yok; 0-3 altyazı stili; önizlemeBoyut boyut çarpanı (0 → 1). */
        final int onizlemeStil; final float onizlemeBoyut;
        /** Serbest görsel önizleme (en-boy şeması, hız barı) — stil önizlemesinden önce gelirse o kullanılır. */
        final View onizlemeView;
        Satir(String ad, boolean secili, Runnable is) { this(ad, secili, is, false); }
        Satir(String ad, boolean secili, Runnable is, boolean pasif) {
            this(ad, secili, is, pasif, -1, 0f, null);
        }
        Satir(String ad, boolean secili, Runnable is, int onizlemeStil, float onizlemeBoyut) {
            this(ad, secili, is, false, onizlemeStil, onizlemeBoyut, null);
        }
        Satir(String ad, boolean secili, Runnable is, View onizlemeView) {
            this(ad, secili, is, false, -1, 0f, onizlemeView);
        }
        Satir(String ad, boolean secili, Runnable is, boolean pasif, int onizlemeStil, float onizlemeBoyut) {
            this(ad, secili, is, pasif, onizlemeStil, onizlemeBoyut, null);
        }
        Satir(String ad, boolean secili, Runnable is, boolean pasif, int onizlemeStil, float onizlemeBoyut, View onizlemeView) {
            this(ad, secili, is, pasif, onizlemeStil, onizlemeBoyut, onizlemeView, false);
        }
        private Satir(String ad, boolean secili, Runnable is, boolean pasif, int onizlemeStil, float onizlemeBoyut, View onizlemeView, boolean bolum) {
            this.ad = ad; this.secili = secili; this.is = is; this.pasif = pasif;
            this.onizlemeStil = onizlemeStil; this.onizlemeBoyut = onizlemeBoyut;
            this.onizlemeView = onizlemeView; this.bolum = bolum;
        }
        /** Bölüm etikeni üretir: tıklanmaz alt başlık (BÖLÜM başlıkları için). */
        static Satir bolum(String ad) {
            return new Satir(ad, false, null, true, -1, 0f, null, true);
        }
    }

    private void sheetKaynaklar() {
        java.util.List<Satir> s = new java.util.ArrayList<>();
        java.util.List<KaynakOge> dublajlar = new java.util.ArrayList<>();
        java.util.List<KaynakOge> altyazilar = new java.util.ArrayList<>();
        for (KaynakOge k : sonKaynaklar) {
            if ("subtitled".equals(k.kategori)) altyazilar.add(k);
            else dublajlar.add(k);
        }
        if (dublajlar.isEmpty() && altyazilar.isEmpty()) {
            s.add(new Satir("Kaynaklar taranıyor veya bulunamadı", false, null, true));
        } else {
            if (!dublajlar.isEmpty()) {
                s.add(Satir.bolum("Türkçe Dublaj (" + dublajlar.size() + ")"));
                for (KaynakOge k : dublajlar) {
                    String etiket = (k.kalite != null && !k.kalite.isEmpty())
                            ? (k.ad + " · " + k.kalite)
                            : k.ad;
                    final KaynakOge secim = k;
                    s.add(new Satir(etiket, secim.aktif, () -> jsCalistir(
                            "window.dispatchEvent(new CustomEvent('cp-native-kaynak-sec', { detail: { kategori: 'dubbed', index: "
                                    + secim.index + " } }))")));
                }
            }
            if (!altyazilar.isEmpty()) {
                s.add(Satir.bolum("Altyazılı (" + altyazilar.size() + ")"));
                for (KaynakOge k : altyazilar) {
                    String etiket = (k.kalite != null && !k.kalite.isEmpty())
                            ? (k.ad + " · " + k.kalite)
                            : k.ad;
                    final KaynakOge secim = k;
                    s.add(new Satir(etiket, secim.aktif, () -> jsCalistir(
                            "window.dispatchEvent(new CustomEvent('cp-native-kaynak-sec', { detail: { kategori: 'subtitled', index: "
                                    + secim.index + " } }))")));
                }
            }
        }
        sheetAc("Kaynaklar", s);
    }

    private void sheetAltyazi() {
        java.util.List<Satir> s = new java.util.ArrayList<>();
        java.util.List<androidx.media3.common.Tracks.Group> metinler = turGruplari(C.TRACK_TYPE_TEXT);
        if (metinler.isEmpty()) {
            s.add(new Satir("Bu yayında altyazı yok", false, null, true));
        } else {
            s.add(new Satir("Yok", !izSeciliMi(C.TRACK_TYPE_TEXT), () -> izKapat(C.TRACK_TYPE_TEXT)));
            s.add(new Satir("Otomatik seç", false, () -> izOtomatik(C.TRACK_TYPE_TEXT)));
            int sira = 0;
            for (androidx.media3.common.Tracks.Group g : metinler)
                for (int i = 0; i < g.length; i++) {
                    final androidx.media3.common.Tracks.Group gg = g;
                    final int ii = i;
                    final int ss = sira++;
                    s.add(new Satir(adVer(gg.getTrackFormat(ii), ss, false), gg.isTrackSelected(ii),
                            () -> izSecDuz(C.TRACK_TYPE_TEXT, gg, ii)));
                }
        }
        s.add(new Satir("Altyazı boyutu ve stili", false, this::sheetGorunum));
        sheetAc("Altyazılar", s);
    }

    private void sheetSes() {
        java.util.List<Satir> s = new java.util.ArrayList<>();
        java.util.List<androidx.media3.common.Tracks.Group> sesler = turGruplari(C.TRACK_TYPE_AUDIO);
        if (sesler.isEmpty()) {
            s.add(new Satir("Bu yayında tek ses var", false, null, true));
        } else {
            s.add(new Satir("Otomatik seç", !izSeciliMi(C.TRACK_TYPE_AUDIO), () -> izOtomatik(C.TRACK_TYPE_AUDIO)));
            for (androidx.media3.common.Tracks.Group g : sesler)
                for (int i = 0; i < g.length; i++) {
                    final androidx.media3.common.Tracks.Group gg = g;
                    final int ii = i;
                    s.add(new Satir(adVer(gg.getTrackFormat(i), i, true), gg.isTrackSelected(i),
                            () -> izSecDuz(C.TRACK_TYPE_AUDIO, gg, ii)));
                }
        }
        sheetAc("Ses parçaları", s);
    }

    private void sheetHiz() {
        java.util.List<Satir> s = new java.util.ArrayList<>();
        float simdi = player != null ? player.getPlaybackParameters().speed : 1f;
        for (int i = 0; i < HIZLAR.length; i++) {
            final float h = HIZLAR[i];
            s.add(new Satir(HIZ_ADALRI[i], Math.abs(h - simdi) < 0.01f, () -> {
                if (player != null) player.setPlaybackSpeed(h);
            }, hizCubugu(h)));
        }
        sheetAc("Oynatma hızı", s);
    }

    /** En-boy modu şeması: ekran çerçevesi + içine oturan video kutusu. */
    private View oranSemasi(int mod) {
        FrameLayout cep = new FrameLayout(activity);
        android.graphics.drawable.GradientDrawable cerceve
                = new android.graphics.drawable.GradientDrawable();
        cerceve.setColor(0x2EFFFFFF);
        cerceve.setCornerRadius(dp(6));
        cep.setBackground(cerceve);
        View ekran = new View(activity);
        android.graphics.drawable.GradientDrawable eArka
                = new android.graphics.drawable.GradientDrawable();
        eArka.setColor(0xE6FFFFFF);
        eArka.setCornerRadius(dp(3));
        ekran.setBackground(eArka);
        FrameLayout.LayoutParams ep = new FrameLayout.LayoutParams(-1, -1);
        // 0 sığdır: siyah kenarlı kutu; 1 yakınlaştır: çerçeveye yapışık taşkın;
        // 2 ger: çerçeveyi tam dolduran ezilmiş kutu.
        if (mod == 0) ep.setMargins(dp(11), dp(7), dp(11), dp(7));
        else if (mod == 1) ep.setMargins(dp(3), 0, dp(3), 0);
        cep.addView(ekran, ep);
        // Sabit dış ölçü: -1 çocuk wrap-content'u satır genişliğine şişirir
        // (ölçüldü 2026-10-28: şemeler dev gri kutu oldu) — params burada verilir.
        cep.setLayoutParams(new android.widget.LinearLayout.LayoutParams(dp(64), dp(38)));
        ((android.widget.LinearLayout.LayoutParams) cep.getLayoutParams()).rightMargin = dp(12);
        return cep;
    }

    /** Hız önizlemesi: oransal lime dolgu barı (0.5–2x aralığında). */
    private View hizCubugu(float hiz) {
        FrameLayout ray = new FrameLayout(activity);
        android.graphics.drawable.GradientDrawable track
                = new android.graphics.drawable.GradientDrawable();
        track.setColor(0x2EFFFFFF);
        track.setCornerRadius(dp(3));
        ray.setBackground(track);
        View dolgu = new View(activity);
        android.graphics.drawable.GradientDrawable dArka
                = new android.graphics.drawable.GradientDrawable();
        dArka.setColor(LIME);
        dArka.setCornerRadius(dp(3));
        dolgu.setBackground(dArka);
        int genislik = dp(72);
        ray.setLayoutParams(new android.widget.LinearLayout.LayoutParams(genislik, dp(6)));
        ((android.widget.LinearLayout.LayoutParams) ray.getLayoutParams()).rightMargin = dp(12);
        int dolguW = Math.round(genislik * Math.max(0.12f, Math.min(1f, hiz / 2f)));
        FrameLayout.LayoutParams dp2 = new FrameLayout.LayoutParams(dolguW, dp(6));
        dp2.gravity = android.view.Gravity.START | android.view.Gravity.CENTER_VERTICAL;
        ray.addView(dolgu, dp2);
        return ray;
    }

    private void sheetOran() {
        java.util.List<Satir> s = new java.util.ArrayList<>();
        int mevcut = tercihInt("oran", 0);
        for (int i = 0; i < ORAN_ADALRI.length; i++) {
            final int idx = i;
            s.add(new Satir(ORAN_ADALRI[i], i == mevcut, () -> {
                tercihYaz("oran", idx);
                oyuniciAyarlariUygula();
            }, oranSemasi(i)));
        }
        sheetAc("Görüntü oranı", s);
    }

    private void sheetGorunum() {
        java.util.List<Satir> s = new java.util.ArrayList<>();
        // Satırlar GÖRSEL önizleme taşır: her seçenek kendi stilinde/boyutunda
        // "AaBb 123" örneği basar (kullanıcı 2026-10-28: "görsel betimleme yok").
        // 2026-10-29: "Boyut · "/"Stil · " önekleri bölüm başlıklarına taşındı —
        // satır adları sadeleşti, gruplar üst başlıkla ayrışıyor.
        final int suStil = tercihInt("altyazi_stil", 0);
        final float suBoyut = BOYUT_CARPANLARI[Math.max(0,
                Math.min(BOYUT_CARPANLARI.length - 1, tercihInt("altyazi_boyut", 1)))];
        s.add(Satir.bolum("Boyut"));
        for (int i = 0; i < BOYUT_ADALRI.length; i++) {
            final int idx = i;
            s.add(new Satir(BOYUT_ADALRI[i], i == tercihInt("altyazi_boyut", 1), () -> {
                tercihYaz("altyazi_boyut", idx);
                oyuniciAyarlariUygula();
            }, suStil, BOYUT_CARPANLARI[idx]));
        }
        s.add(Satir.bolum("Stil"));
        for (int i = 0; i < STIL_ADALRI.length; i++) {
            final int idx = i;
            s.add(new Satir(STIL_ADALRI[i], i == tercihInt("altyazi_stil", 0), () -> {
                tercihYaz("altyazi_stil", idx);
                oyuniciAyarlariUygula();
            }, i, suBoyut));
        }
        sheetAc("Altyazı görünümü", s);
    }

    /** Koyu, yuvarlatılmış, alttan kayan seçenek paneli. */
    private void sheetAc(String baslik, java.util.List<Satir> satirlar) {
        if (activity == null || activity.isFinishing()) return;
        if (aktifSheet != null) { try { aktifSheet.dismiss(); } catch (Exception ignored) {} }
        kromIsci.removeCallbacks(gizleGorevi); // sheet açıkken krom gizlenmez

        // Aşağı sürükleme ile kapatma durumu (liste satırları DOWN tükettiği
        // için olaylar parent intercept ile yakalanır — kullanıcı 2026-10-28).
        final float[] surukleBasY = {-1f};
        final long[] surukleBasT = {0L};
        final android.app.Dialog d = new android.app.Dialog(activity); // çarpı ileri referans
        final android.widget.ScrollView kaydir = new android.widget.ScrollView(activity);
        kaydir.setVerticalScrollBarEnabled(false);
        android.widget.LinearLayout kolon = new android.widget.LinearLayout(activity) {
            private float basX, basY;
            private boolean surukleDevralindi;
            @Override public boolean onInterceptTouchEvent(android.view.MotionEvent ev) {
                switch (ev.getActionMasked()) {
                    case android.view.MotionEvent.ACTION_DOWN:
                        basX = ev.getY();
                        basY = ev.getY();
                        surukleDevralindi = false;
                        return false;
                    case android.view.MotionEvent.ACTION_MOVE: {
                        float dy = ev.getY() - basY;
                        float dx = Math.abs(ev.getX() - basX);
                        boolean listeKisa = kaydir.getChildCount() == 0
                                || (kaydir.getChildAt(0) != null
                                && kaydir.getChildAt(0).getHeight() <= kaydir.getHeight() + dp(4));
                        // Aşağı çekme + liste en tepede/taşmıyor → kapatma sürüklemesi.
                        if (!surukleDevralindi && dy > dp(12) && dy > dx * 1.5f
                                && (listeKisa || kaydir.getScrollY() <= 0)) {
                            surukleDevralindi = true;
                            surukleBasY[0] = ev.getRawY() - getTranslationY();
                            surukleBasT[0] = android.os.SystemClock.uptimeMillis();
                            return true; // sonraki olaylar kolon'un listener'ına gider
                        }
                        return false;
                    }
                    case android.view.MotionEvent.ACTION_UP:
                    case android.view.MotionEvent.ACTION_CANCEL:
                        surukleDevralindi = false;
                        return false;
                    default:
                        return false;
                }
            }
        };
        kolon.setOrientation(android.widget.LinearLayout.VERTICAL);
        android.graphics.drawable.GradientDrawable zemin = new android.graphics.drawable.GradientDrawable();
        zemin.setColor(0xF2121216);
        zemin.setCornerRadii(new float[]{dp(22), dp(22), dp(22), dp(22), 0, 0, 0, 0});
        kolon.setBackground(zemin);

        // Sürükleme tutamağı
        android.widget.FrameLayout tutamacCepe = new android.widget.FrameLayout(activity);
        View tutamac = new View(activity);
        android.graphics.drawable.GradientDrawable tArka = new android.graphics.drawable.GradientDrawable();
        tArka.setColor(0x4DFFFFFF);
        tArka.setCornerRadius(dp(2));
        tutamac.setBackground(tArka);
        FrameLayout.LayoutParams tLp = new FrameLayout.LayoutParams(dp(40), dp(4));
        tLp.gravity = android.view.Gravity.CENTER_HORIZONTAL;
        tLp.topMargin = dp(10);
        tutamacCepe.addView(tutamac, tLp);
        kolon.addView(tutamacCepe, new android.widget.LinearLayout.LayoutParams(-1, -2));

        android.widget.LinearLayout basSatir = new android.widget.LinearLayout(activity);
        basSatir.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        basSatir.setGravity(android.view.Gravity.CENTER_VERTICAL);
        basSatir.setPadding(dp(24), dp(12), dp(14), dp(14));
        android.widget.TextView bas = new android.widget.TextView(activity);
        bas.setText(baslik);
        bas.setTextColor(0xFFFFFFFF);
        bas.setTextSize(16);
        bas.setTypeface(yazi(1f));
        android.widget.LinearLayout.LayoutParams basLp = new android.widget.LinearLayout.LayoutParams(
                0, -2, 1f);
        basSatir.addView(bas, basLp);
        // Çarpı (kullanıcı 2026-10-28: "bari açılan pencerelere çarpı ekle").
        android.widget.TextView carp = new android.widget.TextView(activity);
        carp.setText("✕");
        carp.setTextColor(0xB3FFFFFF);
        carp.setTextSize(17);
        carp.setGravity(android.view.Gravity.CENTER);
        int carpCep = dp(38);
        android.graphics.drawable.GradientDrawable carpArka = new android.graphics.drawable.GradientDrawable();
        carpArka.setColor(0x26FFFFFF);
        carpArka.setCornerRadius(dp(19));
        carp.setBackground(carpArka);
        carp.setOnClickListener(v -> { try { d.dismiss(); } catch (Exception ignored) {} });
        basSatir.addView(carp, new android.widget.LinearLayout.LayoutParams(carpCep, carpCep));
        kolon.addView(basSatir);
        View bolme = new View(activity);
        bolme.setBackgroundColor(0x1AFFFFFF);
        kolon.addView(bolme, new android.widget.LinearLayout.LayoutParams(-1, dp(1)));

        android.widget.LinearLayout satirKolon = new android.widget.LinearLayout(activity);
        satirKolon.setOrientation(android.widget.LinearLayout.VERTICAL);
        satirKolon.setPadding(dp(10), dp(6), dp(10), dp(14));
        android.util.TypedValue ripple = new android.util.TypedValue();
        activity.getTheme().resolveAttribute(android.R.attr.selectableItemBackground, ripple, true);
        final int limeYumusak = (LIME & 0x00FFFFFF) | 0x1F000000; // seçili satır zemini
        final int limeHalka = (LIME & 0x00FFFFFF) | 0x33000000;   // tik çevresi halka
        for (Satir st : satirlar) {
            if (st.bolum) {
                // Bölüm etiketi: küçük, harf aralıklı, soluk — listeyi gruplar
                // (kullanıcı 2026-10-29: "altyazı görünümü daha görsel olsun").
                android.widget.TextView et = new android.widget.TextView(activity);
                et.setText(st.ad.toUpperCase(java.util.Locale.getDefault()));
                et.setTextColor(0x8CFFFFFF);
                et.setTextSize(11);
                et.setLetterSpacing(0.14f);
                et.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
                et.setPadding(dp(16), dp(14), dp(16), dp(6));
                satirKolon.addView(et, new android.widget.LinearLayout.LayoutParams(-1, -2));
                continue;
            }
            android.widget.LinearLayout satir = new android.widget.LinearLayout(activity);
            satir.setOrientation(android.widget.LinearLayout.HORIZONTAL);
            satir.setGravity(android.view.Gravity.CENTER_VERTICAL);
            satir.setPadding(dp(16), dp(14), dp(14), dp(14));
            android.widget.LinearLayout.LayoutParams slp = new android.widget.LinearLayout.LayoutParams(
                    -1, -2);
            slp.topMargin = dp(2); slp.bottomMargin = dp(2);
            if (st.secili && !st.pasif) {
                // Seçili satır: yumuşak lime kart + kalın ad (Netflix/Roka seçili
                // satır dili — tek başına ✓ yetmiyordu, kullanıcı 2026-10-29).
                android.graphics.drawable.GradientDrawable secZemin
                        = new android.graphics.drawable.GradientDrawable();
                secZemin.setColor(limeYumusak);
                secZemin.setCornerRadius(dp(14));
                secZemin.setStroke(dp(1), (LIME & 0x00FFFFFF) | 0x40000000);
                satir.setBackground(secZemin);
            } else if (!st.pasif) {
                satir.setBackgroundResource(ripple.resourceId);
                // Kart okunurluğu: ripple'ı köşeli bırakmak taşıyor — radii yok
                // (Platform ripple kendi maskesini kullanır, sorun değil).
            }
            satir.setClickable(!st.pasif);
            android.widget.TextView ad = new android.widget.TextView(activity);
            ad.setText(st.ad);
            ad.setTextColor(st.pasif ? 0x66FFFFFF : 0xF2FFFFFF);
            ad.setTextSize(15);
            if (st.secili) ad.setTypeface(yazi(1f));
            android.widget.LinearLayout.LayoutParams adLp = new android.widget.LinearLayout.LayoutParams(
                    0, -2, 1f);
            adLp.leftMargin = dp(6);
            adLp.rightMargin = dp(12);
            satir.addView(ad, adLp);
            // Görsel önizleme: serbest View (oran şeması/hız barı) öncelikli,
            // değilse altyazı stili maketi (kullanıcı 2026-10-28: görsel tasarım).
            if (st.onizlemeView != null) {
                // View kendi LayoutParams'ını taşıyorsa (sabit ölçü + margin) o
                // kullanılır; -2,-2 üretmek ölçüyü bozar.
                if (st.onizlemeView.getLayoutParams() != null) satir.addView(st.onizlemeView);
                else {
                    android.widget.LinearLayout.LayoutParams ozLp
                            = new android.widget.LinearLayout.LayoutParams(-2, -2);
                    ozLp.rightMargin = dp(12);
                    satir.addView(st.onizlemeView, ozLp);
                }
            } else if (st.onizlemeStil >= 0) {
                android.widget.TextView onz = new android.widget.TextView(activity);
                onz.setText("AaBb 123");
                onz.setTextSize(10f * (st.onizlemeBoyut > 0f ? st.onizlemeBoyut : 1f));
                onz.setTextColor(st.onizlemeStil == 2 ? 0xFFFFFF00 : 0xFFFFFFFF);
                if (st.onizlemeStil == 3) {
                    onz.setLayerType(View.LAYER_TYPE_SOFTWARE, null);
                    onz.setShadowLayer(dp(2.5f), 0f, 0f, 0xFF000000);
                } else {
                    android.graphics.drawable.GradientDrawable ark
                            = new android.graphics.drawable.GradientDrawable();
                    ark.setColor(0xCC000000);
                    ark.setCornerRadius(dp(4));
                    onz.setBackground(ark);
                }
                onz.setPadding(dp(8), dp(3), dp(8), dp(4));
                android.widget.LinearLayout.LayoutParams ozLp
                        = new android.widget.LinearLayout.LayoutParams(-2, -2);
                ozLp.rightMargin = dp(10);
                satir.addView(onz, ozLp);
            }
            if (st.secili) {
                // Tik: lime halka içinde ✓ — çıplak glifden çok daha okunur.
                android.widget.TextView tik = new android.widget.TextView(activity);
                tik.setText("✓");
                tik.setTextColor(LIME);
                tik.setTextSize(13);
                tik.setGravity(android.view.Gravity.CENTER);
                tik.setTypeface(yazi(1f));
                android.graphics.drawable.GradientDrawable halka
                        = new android.graphics.drawable.GradientDrawable();
                halka.setShape(android.graphics.drawable.GradientDrawable.OVAL);
                halka.setColor(limeHalka);
                halka.setStroke(dp(1), (LIME & 0x00FFFFFF) | 0x66000000);
                tik.setBackground(halka);
                int cap = dp(26);
                satir.addView(tik, new android.widget.LinearLayout.LayoutParams(cap, cap));
            }
            if (!st.pasif) {
                satir.setOnClickListener(v -> {
                    android.app.Dialog sheet = aktifSheet;
                    try { if (sheet != null) sheet.dismiss(); } catch (Exception ignored) {}
                    if (st.is != null) st.is.run();
                });
            }
            satirKolon.addView(satir, slp);
        }
        kaydir.addView(satirKolon);
        kolon.addView(kaydir);

        d.setContentView(kolon, new ViewGroup.LayoutParams(-1, -2));
        android.view.Window w = d.getWindow();
        if (w != null) {
            w.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            w.setGravity(android.view.Gravity.BOTTOM);
            w.addFlags(android.view.WindowManager.LayoutParams.FLAG_DIM_BEHIND);
            android.view.WindowManager.LayoutParams lp = w.getAttributes();
            lp.dimAmount = 0.6f;
            w.setAttributes(lp);
            w.setWindowAnimations(R.style.CpSheetAnim);
        }
        d.setCanceledOnTouchOutside(true);
        d.setOnDismissListener(di -> {
            aktifSheet = null;
            chromeGoster();
        });
        // Sürükleme listener'ı: intercept devraldığında VEYA tutamaç/başlık
        // bölgesinden doğrudan sürüklenildiğinde paneli aşağı çeker.
        kolon.setOnTouchListener((v, ev) -> {
            switch (ev.getActionMasked()) {
                case android.view.MotionEvent.ACTION_DOWN:
                    surukleBasY[0] = ev.getRawY();
                    surukleBasT[0] = android.os.SystemClock.uptimeMillis();
                    return false;
                case android.view.MotionEvent.ACTION_MOVE:
                    if (surukleBasY[0] >= 0) {
                        float dy = ev.getRawY() - surukleBasY[0];
                        if (dy > 0) kolon.setTranslationY(dy);
                    }
                    return false;
                case android.view.MotionEvent.ACTION_UP:
                case android.view.MotionEvent.ACTION_CANCEL: {
                    float dy = surukleBasY[0] >= 0 ? ev.getRawY() - surukleBasY[0] : 0f;
                    long sure = surukleBasT[0] > 0
                            ? android.os.SystemClock.uptimeMillis() - surukleBasT[0] : 9999L;
                    surukleBasY[0] = -1f;
                    surukleBasT[0] = 0L;
                    // Eşik 64dp + hızlı savurma (260ms'den kısa flick) — parmak
                    // hareketi çoğu zaman uzun mesafe değildir (kullanıcı 2026-10-28).
                    if (dy > dp(64) || (sure < 260L && dy > dp(24))) {
                        kolon.setTranslationY(0f);
                        try { d.dismiss(); } catch (Exception ignored) {}
                    } else kolon.animate().translationY(0f).setDuration(140).start();
                    return false;
                }
                default:
                    return false;
            }
        });
        aktifSheet = d;
        // Panel yüksekliğini gösterim sonrası kırp (uzun listeler ekranı taşmasın).
        try {
            d.show();
            if (w != null) {
                int maxHeight = (int) (activity.getResources().getDisplayMetrics().heightPixels * 0.62f);
                if (kolon.getHeight() > maxHeight) {
                    android.view.ViewGroup.LayoutParams kp = kolon.getLayoutParams();
                    kp.height = maxHeight;
                    kolon.setLayoutParams(kp);
                }
            }
        } catch (Exception ignored) { aktifSheet = null; }
    }

    /** Kayıtlı tercihleri aktif oynatıcıya uygular (her play'de çağrılır). */
    private void oyuniciAyarlariUygula() {
        if (playerView == null) return;
        int oran = tercihInt("oran", 0);
        if (oran >= 0 && oran < ORAN_MODLERI.length) playerView.setResizeMode(ORAN_MODLERI[oran]);
        androidx.media3.ui.SubtitleView sv = playerView.getSubtitleView();
        if (sv == null) return;
        // Altyazı ekranın Ham kenarına gömülmesin (ölçüldü 2026-10-28: yarısı
        // ekran dışına taşıyordu): yan 24dp, alt 40dp boşluk.
        sv.setPadding(dp(24), dp(24), dp(24), dp(40));
        int bIdx = tercihInt("altyazi_boyut", 1);
        if (bIdx >= 0 && bIdx < BOYUT_CARPANLARI.length) {
            sv.setFractionalTextSize(androidx.media3.ui.SubtitleView.DEFAULT_TEXT_SIZE_FRACTION * BOYUT_CARPANLARI[bIdx]);
        }
        int stil = tercihInt("altyazi_stil", 0);
        if (stil == 0) {
            sv.setApplyEmbeddedStyles(true);
            sv.setStyle(androidx.media3.ui.CaptionStyleCompat.DEFAULT);
        } else {
            // Gömülü stiller seçimi ezmesin (ör. sarı kutu üstüne beyaz kutu basmasın).
            sv.setApplyEmbeddedStyles(false);
            androidx.media3.ui.CaptionStyleCompat s;
            if (stil == 1) s = new androidx.media3.ui.CaptionStyleCompat(0xFFFFFFFF, 0xCC000000, 0x00000000,
                    androidx.media3.ui.CaptionStyleCompat.EDGE_TYPE_NONE, 0, null);
            else if (stil == 2) s = new androidx.media3.ui.CaptionStyleCompat(0xFFFFFF00, 0xCC000000, 0x00000000,
                    androidx.media3.ui.CaptionStyleCompat.EDGE_TYPE_NONE, 0, null);
            else s = new androidx.media3.ui.CaptionStyleCompat(0xFFFFFFFF, 0x00000000, 0x00000000,
                    androidx.media3.ui.CaptionStyleCompat.EDGE_TYPE_OUTLINE, 0xFF000000, null);
            sv.setStyle(s);
        }
    }

    /** WebView'in bulunduğu üst konteyneri bulur (yüzey onun altına girer). */
    private ViewGroup kokBul(ViewGroup decor) {
        android.webkit.WebView wv = null;
        if (activity.bridgeForPlayer() != null) wv = activity.bridgeForPlayer().getWebView();
        ViewGroup parent = wv != null ? (ViewGroup) wv.getParent() : decor;
        return parent != null ? parent : decor;
    }

    /** Yüzey WebView'in arkasında mı? (WebView saydam olmalı) */
    boolean yuzeyArkadaMi() { return yuzeyArkada; }

    private boolean yuzeyArkada = false;

    /** Verilen altyazı listesinin ilk dil kodu (altyazıyı açık başlatmak için). */
    private static String altyaziDili(String json) {
        if (json == null || json.trim().isEmpty()) return null;
        try {
            org.json.JSONArray dizi = new org.json.JSONArray(json);
            org.json.JSONObject ilk = dizi.optJSONObject(0);
            if (ilk != null) {
                String dil = ilk.optString("dil", "");
                if (!dil.isEmpty()) return dil;
            }
        } catch (Exception ignored) {}
        return null;
    }

    /**
     * Altyazı metinlerini (WebVTT) geçici dosyaya yazar ve tek örnekli medya
     * kaynaklarına çevirir. MIME açıkça `text/vtt`: uzantısız/dosya adreslerinde
     * ExoPlayer biçimi kestiremiyor ve altyazı sessizce yüklenmiyordu.
     */
    private java.util.List<MediaItem.SubtitleConfiguration> altyaziKaynaklari(String json) {
        java.util.List<MediaItem.SubtitleConfiguration> liste = new java.util.ArrayList<>();
        if (json == null || json.trim().isEmpty() || json.length() > 4_000_000) return liste;
        try {
            org.json.JSONArray dizi = new org.json.JSONArray(json);
            java.io.File dizin = activity.getCacheDir();
            for (int i = 0; i < dizi.length() && i < 3; i++) {
                org.json.JSONObject oge = dizi.optJSONObject(i);
                if (oge == null) continue;
                String vtt = oge.optString("vtt", "");
                if (vtt.isEmpty()) continue;
                // VTT cue ayarları (line:/region:/position:) bazı sitelerde altyazıyı
                // EKRANIN ÜSTÜNE çıkarıyordu (kullanıcı 2026-10-28): zaman damgasından
                // sonraki tüm ayarlar silinir → altyazı varsayılan alt-orta konumda.
                vtt = vtt.replaceAll("(?m)(-->\\s*(?:\\d{2}:)?\\d{2}:\\d{2}[.,]\\d{3}).*", "$1");
                java.io.File dosya = new java.io.File(dizin, "cp_altyazi_" + i + ".vtt");
                try (java.io.OutputStreamWriter yazici = new java.io.OutputStreamWriter(
                        new java.io.FileOutputStream(dosya), java.nio.charset.StandardCharsets.UTF_8)) {
                    yazici.write(vtt);
                }
                String dil = oge.optString("dil", "");
                // Alt yazı adresi YEREL AĞ GEÇİDİNDEN (http) verilir: oynatıcı
                // fabrikası yalnız http şemasını çözüyor; file:// doğrudan
                // "FileURLConnection cannot be cast" çökmesi üretiyordu (2026-10-25).
                String koken = activity.mediaGatewayOrigin();
                android.net.Uri altyaziAdresi = koken != null
                        ? android.net.Uri.parse(koken + "/api/altyazi/" + dosya.getName())
                        : android.net.Uri.fromFile(dosya);
                MediaItem.SubtitleConfiguration yapilandirma = new MediaItem.SubtitleConfiguration.Builder(
                        altyaziAdresi)
                        .setMimeType(MimeTypes.TEXT_VTT)
                        .setLabel(oge.optString("etiket", "Altyazı"))
                        .setLanguage(dil.isEmpty() ? null : dil)
                        .setSelectionFlags(androidx.media3.common.C.SELECTION_FLAG_DEFAULT)
                        .build();
                liste.add(yapilandirma);
                // JS etiketi native Format'a her zaman ulaşmıyor ("Altyazı 1"
                // kökü) — isimleri burada tut, adVer siteden okusun (2026-10-28).
                senkEtiketler.add(oge.optString("etiket", ""));
                senkDiller.add(dil);
            }
        } catch (Exception ignored) {}
        return liste;
    }

    // ── EKRAN UYANIK TUTMA (Wake Lock / FLAG_KEEP_SCREEN_ON) ──────────────
    /** Playback durumuna göre ekranın uykuya geçmesini engeller / serbest bırakır. */
    void ekranUyanikGuncelle() {
        boolean aktif = false;
        if (player != null && !uykuModuAktif) {
            int st = player.getPlaybackState();
            aktif = player.isPlaying()
                    || (player.getPlayWhenReady()
                    && (st == Player.STATE_BUFFERING || st == Player.STATE_READY));
        }
        ekranUyanikAyarla(aktif);
    }

    void ekranUyanikAyarla(final boolean acik) {
        try {
            if (container != null) container.setKeepScreenOn(acik);
            if (playerView != null) playerView.setKeepScreenOn(acik);
            if (activity != null && activity.getWindow() != null) {
                if (acik) {
                    activity.getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                } else {
                    activity.getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            }
        } catch (Exception ignored) {}
    }

    // ── OTO-SONRAKİ BÖLÜM (Desktop EXE eşdeğeri) ──────────────────────────
    private int[] sonrakiBolumHedef() {
        if (!sonDizi || !sonSonrakiVar) return null;
        int mevcutBolumSayisi = 0;
        for (int[] s : sonSezonlar) {
            if (s[0] == sonSezon) { mevcutBolumSayisi = s[1]; break; }
        }
        if (mevcutBolumSayisi > 0 && sonBolum >= mevcutBolumSayisi) {
            for (int[] s : sonSezonlar) {
                if (s[0] == sonSezon + 1) return new int[]{sonSezon + 1, 1};
            }
            return null;
        }
        return new int[]{sonSezon, sonBolum + 1};
    }

    private void bolumSonuIsle() {
        if (uykuBolumSonu) {
            uykuModunuTetikle();
            return;
        }
        if (sonDizi && sonSonrakiVar && !sonrakiBolumTetiklendi && !sonrakiBolumIptalEdildi) {
            sonrakiBolumOynatmaBitti = true;
            if (sonrakiBolumKart != null && sonrakiBolumKart.getVisibility() == View.VISIBLE) {
                sonrakiBolumBitisteMi = true;
                sonrakiBolumMetinGuncelle();
            } else {
                sonrakiBolumKartGoster(true, 5);
            }
            return;
        }
        close();
    }

    private void kurSonrakiBolumKart() {
        if (container == null) return;
        android.widget.FrameLayout kart = new android.widget.FrameLayout(activity);
        kart.setVisibility(View.GONE);
        kart.setClickable(true);
        android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
        bg.setColor(0xF00B101A);
        bg.setCornerRadius(dp(16));
        bg.setStroke(dp(1), 0x66DFFF76);
        kart.setBackground(bg);
        kart.setPadding(dp(16), dp(14), dp(16), dp(14));

        android.widget.LinearLayout kolon = new android.widget.LinearLayout(activity);
        kolon.setOrientation(android.widget.LinearLayout.VERTICAL);

        sonrakiBolumTag = new android.widget.TextView(activity);
        sonrakiBolumTag.setText("SONRAKİ BÖLÜM");
        sonrakiBolumTag.setTextColor(LIME);
        sonrakiBolumTag.setTextSize(10.5f);
        sonrakiBolumTag.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        sonrakiBolumTag.setLetterSpacing(0.10f);
        kolon.addView(sonrakiBolumTag);

        sonrakiBolumBaslik = new android.widget.TextView(activity);
        sonrakiBolumBaslik.setText("S1 · B2");
        sonrakiBolumBaslik.setTextColor(0xFFFFFFFF);
        sonrakiBolumBaslik.setTextSize(15f);
        sonrakiBolumBaslik.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        sonrakiBolumBaslik.setSingleLine(true);
        sonrakiBolumBaslik.setEllipsize(android.text.TextUtils.TruncateAt.END);
        sonrakiBolumBaslik.setMaxWidth(dp(260));
        android.widget.LinearLayout.LayoutParams bLp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        bLp.topMargin = dp(3);
        kolon.addView(sonrakiBolumBaslik, bLp);

        sonrakiBolumAlt = new android.widget.TextView(activity);
        sonrakiBolumAlt.setText("5 saniye içinde geçiliyor…");
        sonrakiBolumAlt.setTextColor(0xB8E2E8F0);
        sonrakiBolumAlt.setTextSize(12f);
        android.widget.LinearLayout.LayoutParams aLp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        aLp.topMargin = dp(2);
        kolon.addView(sonrakiBolumAlt, aLp);

        android.widget.LinearLayout butonlar = new android.widget.LinearLayout(activity);
        butonlar.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        butonlar.setGravity(android.view.Gravity.CENTER_VERTICAL);
        android.widget.LinearLayout.LayoutParams btnRowLp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        btnRowLp.topMargin = dp(12);

        sonrakiBolumGecBtn = new android.widget.TextView(activity);
        sonrakiBolumGecBtn.setText("Hemen Geç");
        sonrakiBolumGecBtn.setTextColor(KOYU_ZEMIN);
        sonrakiBolumGecBtn.setTextSize(12.5f);
        sonrakiBolumGecBtn.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        sonrakiBolumGecBtn.setGravity(android.view.Gravity.CENTER);
        sonrakiBolumGecBtn.setPadding(dp(16), dp(8), dp(16), dp(8));
        android.graphics.drawable.GradientDrawable gecBg = new android.graphics.drawable.GradientDrawable();
        gecBg.setColor(LIME);
        gecBg.setCornerRadius(dp(10));
        sonrakiBolumGecBtn.setBackground(gecBg);
        sonrakiBolumGecBtn.setOnClickListener(v -> sonrakiBolumeGec());
        butonlar.addView(sonrakiBolumGecBtn);

        android.widget.TextView iptalBtn = new android.widget.TextView(activity);
        iptalBtn.setText("İptal");
        iptalBtn.setTextColor(0xFFE2E8F0);
        iptalBtn.setTextSize(12.5f);
        iptalBtn.setTypeface(yazi(1f));
        iptalBtn.setGravity(android.view.Gravity.CENTER);
        iptalBtn.setPadding(dp(14), dp(8), dp(14), dp(8));
        android.graphics.drawable.GradientDrawable iptalBg = new android.graphics.drawable.GradientDrawable();
        iptalBg.setColor(0x22FFFFFF);
        iptalBg.setCornerRadius(dp(10));
        iptalBg.setStroke(dp(1), 0x33FFFFFF);
        iptalBtn.setBackground(iptalBg);
        iptalBtn.setOnClickListener(v -> {
            sonrakiBolumIptalEdildi = true;
            boolean bitisti = sonrakiBolumBitisteMi;
            sonrakiBolumKartGizle();
            if (bitisti) close();
        });
        android.widget.LinearLayout.LayoutParams iptalLp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        iptalLp.leftMargin = dp(8);
        butonlar.addView(iptalBtn, iptalLp);

        kolon.addView(butonlar, btnRowLp);
        kart.addView(kolon);

        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-2, -2,
                android.view.Gravity.BOTTOM | android.view.Gravity.END);
        lp.rightMargin = dp(20);
        lp.bottomMargin = dp(88);
        container.addView(kart, lp);
        sonrakiBolumKart = kart;
    }

    private void sonrakiBolumTickerKontrol(long pozMs, long durMs) {
        if (!sonDizi || !sonSonrakiVar || uykuModuAktif || uykuBolumSonu
                || sonrakiBolumTetiklendi || sonrakiBolumOynatmaBitti) return;
        if (durMs <= 70_000L || durMs >= 86_400_000L) return;
        long kalanMs = durMs - pozMs;
        if (kalanMs > 45_000L && sonrakiBolumKart != null
                && sonrakiBolumKart.getVisibility() == View.VISIBLE && !sonrakiBolumBitisteMi) {
            sonrakiBolumKartGizle();
            return;
        }
        if (kalanMs <= 40_000L && kalanMs > 3_000L && !sonrakiBolumIptalEdildi
                && player != null && player.isPlaying()
                && sonrakiBolumKart != null && sonrakiBolumKart.getVisibility() != View.VISIBLE) {
            sonrakiBolumKartGoster(false, 5);
        }
    }

    private void sonrakiBolumKartGoster(boolean bitiste, int baslangicSn) {
        if (sonrakiBolumKart == null || !sonDizi || !sonSonrakiVar || sonrakiBolumTetiklendi) return;
        int[] hedef = sonrakiBolumHedef();
        if (hedef == null) {
            if (bitiste) close();
            return;
        }
        sonrakiBolumBitisteMi = bitiste;
        sonrakiBolumKalanSn = Math.max(1, baslangicSn);
        sonrakiBolumMetinGuncelle();
        sonrakiBolumKart.setAlpha(0f);
        sonrakiBolumKart.setVisibility(View.VISIBLE);
        sonrakiBolumKart.bringToFront();
        sonrakiBolumKart.animate().alpha(1f).setDuration(200).start();
        sonrakiBolumSayaciIptal();
        sonrakiBolumSayacGorevi = new Runnable() {
            @Override public void run() {
                if (sonrakiBolumKart == null || sonrakiBolumKart.getVisibility() != View.VISIBLE
                        || sonrakiBolumTetiklendi || uykuModuAktif) return;
                if (!sonrakiBolumBitisteMi && (player == null || !player.isPlaying())) {
                    kromIsci.postDelayed(this, 500);
                    return;
                }
                sonrakiBolumKalanSn--;
                if (sonrakiBolumKalanSn <= 0) {
                    sonrakiBolumeGec();
                    return;
                }
                sonrakiBolumMetinGuncelle();
                kromIsci.postDelayed(this, 1000);
            }
        };
        kromIsci.postDelayed(sonrakiBolumSayacGorevi, 1000);
    }

    private void sonrakiBolumMetinGuncelle() {
        int[] hedef = sonrakiBolumHedef();
        if (hedef == null) return;
        if (sonrakiBolumTag != null) {
            sonrakiBolumTag.setText(sonrakiBolumBitisteMi ? "BÖLÜM BİTTİ · SONRAKİ" : "SONRAKİ BÖLÜM");
        }
        if (sonrakiBolumBaslik != null) {
            String key = hedef[0] + "_" + hedef[1];
            String ad = sonBolumAdlari.get(key);
            String metin = "S" + hedef[0] + " · B" + hedef[1];
            if (ad != null && !ad.trim().isEmpty()) metin = metin + " — " + ad.trim();
            sonrakiBolumBaslik.setText(metin);
        }
        if (sonrakiBolumAlt != null) {
            sonrakiBolumAlt.setText(Math.max(0, sonrakiBolumKalanSn) + " saniye içinde otomatik geçiliyor…");
        }
    }

    private void sonrakiBolumSayaciIptal() {
        if (sonrakiBolumSayacGorevi != null) {
            kromIsci.removeCallbacks(sonrakiBolumSayacGorevi);
            sonrakiBolumSayacGorevi = null;
        }
    }

    private void sonrakiBolumKartGizle() {
        sonrakiBolumSayaciIptal();
        sonrakiBolumBitisteMi = false;
        sonrakiBolumKalanSn = 0;
        if (sonrakiBolumKart != null) {
            sonrakiBolumKart.animate().cancel();
            sonrakiBolumKart.setVisibility(View.GONE);
        }
    }

    private void sonrakiBolumeGec() {
        if (sonrakiBolumTetiklendi) return;
        sonrakiBolumTetiklendi = true;
        sonrakiBolumKartGizle();
        try {
            if (player != null) player.setPlayWhenReady(false);
        } catch (Exception ignored) {}
        ekranUyanikAyarla(false);
        jsCalistir("window.dispatchEvent(new CustomEvent('cp-native-bolum', { detail: 1 }))");
    }

    // ── UYKU ZAMANLAYICISI (Sleep Timer) ──────────────────────────────────
    private boolean uykuAktifMi() {
        return uykuBolumSonu || uykuBitisMs > 0L;
    }

    private String uykuKalanMetni() {
        if (uykuBolumSonu) return "Bölüm sonu";
        if (uykuBitisMs <= 0L) return "";
        long kalanMs = Math.max(0L, uykuBitisMs - android.os.SystemClock.elapsedRealtime());
        long topSn = (kalanMs + 999L) / 1000L;
        long dk = topSn / 60L;
        long sn = topSn % 60L;
        return String.format(java.util.Locale.ROOT, "%d:%02d", dk, sn);
    }

    private android.widget.LinearLayout uykuUstBadgeOlustur() {
        uykuUstBadge = new android.widget.LinearLayout(activity);
        uykuUstBadge.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        uykuUstBadge.setGravity(android.view.Gravity.CENTER_VERTICAL);
        uykuUstBadge.setPadding(dp(10), dp(5), dp(10), dp(5));
        android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
        bg.setColor(0x33A855F7);
        bg.setCornerRadius(dp(16));
        bg.setStroke(dp(1), 0x80C084FC);
        uykuUstBadge.setBackground(bg);

        android.widget.ImageView ik = new android.widget.ImageView(activity);
        ik.setImageDrawable(ikonCizim("moon", UYKU_MOR));
        android.widget.LinearLayout.LayoutParams ikLp = new android.widget.LinearLayout.LayoutParams(dp(13), dp(13));
        ikLp.rightMargin = dp(5);
        uykuUstBadge.addView(ik, ikLp);

        uykuUstMetin = new android.widget.TextView(activity);
        uykuUstMetin.setTextColor(0xFFF3E8FF);
        uykuUstMetin.setTextSize(11.5f);
        uykuUstMetin.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        uykuUstMetin.setFontFeatureSettings("tnum");
        uykuUstMetin.setSingleLine(true);
        uykuUstBadge.addView(uykuUstMetin);

        uykuUstBadge.setVisibility(View.GONE);
        uykuUstBadge.setOnClickListener(v -> {
            chromeGoster();
            sheetUyku();
        });
        android.widget.LinearLayout.LayoutParams lp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        lp.rightMargin = dp(8);
        uykuUstBadge.setLayoutParams(lp);
        return uykuUstBadge;
    }

    private android.widget.LinearLayout uykuDockDugme() {
        android.widget.LinearLayout dugme = new android.widget.LinearLayout(activity);
        dugme.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        dugme.setGravity(android.view.Gravity.CENTER_VERTICAL);
        dugme.setPadding(dp(11), dp(7), dp(11), dp(7));
        android.graphics.drawable.GradientDrawable arka = new android.graphics.drawable.GradientDrawable();
        arka.setColor(0x14FFFFFF);
        arka.setCornerRadius(dp(18));
        dugme.setBackground(arka);

        uykuDockIkon = new android.widget.ImageView(activity);
        uykuDockIkon.setImageDrawable(ikonCizim("moon", YAZI_ACIK));
        android.widget.LinearLayout.LayoutParams ikLp = new android.widget.LinearLayout.LayoutParams(dp(16), dp(16));
        ikLp.rightMargin = dp(6);
        dugme.addView(uykuDockIkon, ikLp);

        uykuDockMetin = new android.widget.TextView(activity);
        uykuDockMetin.setText("Uyku");
        uykuDockMetin.setTextColor(YAZI_ACIK);
        uykuDockMetin.setTextSize(12f);
        uykuDockMetin.setTypeface(yazi(1f));
        uykuDockMetin.setSingleLine(true);
        dugme.addView(uykuDockMetin);

        uykuDockBadge = new android.widget.TextView(activity);
        uykuDockBadge.setTextColor(0xFFF3E8FF);
        uykuDockBadge.setTextSize(10.5f);
        uykuDockBadge.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        uykuDockBadge.setFontFeatureSettings("tnum");
        uykuDockBadge.setSingleLine(true);
        uykuDockBadge.setPadding(dp(6), dp(1), dp(6), dp(1));
        android.graphics.drawable.GradientDrawable badgeArka = new android.graphics.drawable.GradientDrawable();
        badgeArka.setColor(0x40A855F7);
        badgeArka.setCornerRadius(dp(9));
        uykuDockBadge.setBackground(badgeArka);
        uykuDockBadge.setVisibility(View.GONE);
        android.widget.LinearLayout.LayoutParams bLp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        bLp.leftMargin = dp(5);
        dugme.addView(uykuDockBadge, bLp);

        android.widget.LinearLayout.LayoutParams lp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        lp.leftMargin = dp(2);
        lp.rightMargin = dp(2);
        dugme.setLayoutParams(lp);
        dugme.setClickable(true);
        dugme.setOnClickListener(v -> {
            chromeGoster();
            sheetUyku();
        });
        return dugme;
    }

    private void uykuRozetGuncelle() {
        boolean aktif = uykuAktifMi();
        String metin = uykuKalanMetni();
        if (uykuUstBadge != null) {
            if (aktif && !metin.isEmpty()) {
                if (uykuUstMetin != null) uykuUstMetin.setText(metin);
                uykuUstBadge.setVisibility(View.VISIBLE);
            } else {
                uykuUstBadge.setVisibility(View.GONE);
            }
        }
        if (uykuDockBadge != null) {
            if (aktif && !metin.isEmpty()) {
                uykuDockBadge.setText(metin);
                uykuDockBadge.setVisibility(View.VISIBLE);
            } else {
                uykuDockBadge.setVisibility(View.GONE);
            }
        }
        if (uykuDockIkon != null) {
            uykuDockIkon.setImageDrawable(ikonCizim("moon", aktif ? UYKU_MOR : YAZI_ACIK));
        }
        if (uykuDockMetin != null) {
            uykuDockMetin.setTextColor(aktif ? 0xFFF3E8FF : YAZI_ACIK);
        }
    }

    private void uykuAyarlaDk(int dakika) {
        uykuTemizle(false);
        uykuModuAktif = false;
        uykuPerdesiKapat();
        if (dakika <= 0) {
            uykuRozetGuncelle();
            android.widget.Toast.makeText(activity, "Uyku zamanlayıcısı kapatıldı", android.widget.Toast.LENGTH_SHORT).show();
            return;
        }
        uykuSeciliDk = dakika;
        uykuBitisMs = android.os.SystemClock.elapsedRealtime() + dakika * 60_000L;
        uykuSureDolduGorevi = () -> uykuModunuTetikle();
        uykuIsci.postDelayed(uykuSureDolduGorevi, dakika * 60_000L);
        uykuRozetGuncelle();
        android.widget.Toast.makeText(activity, "Uyku zamanlayıcısı: " + dakika + " dk", android.widget.Toast.LENGTH_SHORT).show();
    }

    private void uykuAyarlaBolumSonu() {
        uykuTemizle(false);
        uykuModuAktif = false;
        uykuPerdesiKapat();
        uykuSeciliDk = -1;
        uykuBolumSonu = true;
        uykuRozetGuncelle();
        android.widget.Toast.makeText(activity, "Uyku zamanlayıcısı: Bölüm sonunda duraklatılacak", android.widget.Toast.LENGTH_SHORT).show();
    }

    private void uykuTemizle(boolean bildir) {
        if (uykuSureDolduGorevi != null) {
            uykuIsci.removeCallbacks(uykuSureDolduGorevi);
            uykuSureDolduGorevi = null;
        }
        uykuIsci.removeCallbacksAndMessages(null);
        uykuSeciliDk = 0;
        uykuBitisMs = 0L;
        uykuBolumSonu = false;
        uykuRozetGuncelle();
        if (bildir && activity != null) {
            android.widget.Toast.makeText(activity, "Uyku zamanlayıcısı kapatıldı", android.widget.Toast.LENGTH_SHORT).show();
        }
    }

    private void sheetUyku() {
        java.util.List<Satir> s = new java.util.ArrayList<>();
        if (uykuAktifMi()) {
            String kalan = uykuKalanMetni();
            s.add(Satir.bolum(uykuBolumSonu ? "Etkin: Bölüm sonunda duraklat" : ("Kalan süre: " + kalan)));
        }
        s.add(new Satir("Kapalı", uykuSeciliDk == 0 && !uykuBolumSonu, () -> uykuAyarlaDk(0)));
        final int[] secenekler = {15, 30, 45, 60};
        for (final int dk : secenekler) {
            s.add(new Satir(dk + " dk", uykuSeciliDk == dk && !uykuBolumSonu, () -> uykuAyarlaDk(dk)));
        }
        s.add(new Satir("Bölüm sonu", uykuBolumSonu, this::uykuAyarlaBolumSonu));
        sheetAc("Uyku zamanlayıcısı", s);
    }

    private void kurUykuPerdesi() {
        if (container == null) return;
        android.widget.FrameLayout perde = new android.widget.FrameLayout(activity);
        perde.setBackgroundColor(0xE005070C);
        perde.setVisibility(View.GONE);
        perde.setClickable(true);

        android.widget.LinearLayout kutu = new android.widget.LinearLayout(activity);
        kutu.setOrientation(android.widget.LinearLayout.VERTICAL);
        kutu.setGravity(android.view.Gravity.CENTER_HORIZONTAL);
        kutu.setPadding(dp(28), dp(24), dp(28), dp(24));
        android.graphics.drawable.GradientDrawable kBg = new android.graphics.drawable.GradientDrawable();
        kBg.setColor(0xF50F1420);
        kBg.setCornerRadius(dp(20));
        kBg.setStroke(dp(1), 0x55C084FC);
        kutu.setBackground(kBg);

        android.widget.ImageView ik = new android.widget.ImageView(activity);
        ik.setImageDrawable(ikonCizim("moon", UYKU_MOR));
        kutu.addView(ik, new android.widget.LinearLayout.LayoutParams(dp(40), dp(40)));

        android.widget.TextView bas = new android.widget.TextView(activity);
        bas.setText("Uyku Modu Aktif");
        bas.setTextColor(0xFFFFFFFF);
        bas.setTextSize(19f);
        bas.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        android.widget.LinearLayout.LayoutParams basLp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        basLp.topMargin = dp(12);
        kutu.addView(bas, basLp);

        android.widget.TextView alt = new android.widget.TextView(activity);
        alt.setText("Süre doldu, yayın duraklatıldı.");
        alt.setTextColor(0xB8E2E8F0);
        alt.setTextSize(13.5f);
        android.widget.LinearLayout.LayoutParams altLp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        altLp.topMargin = dp(6);
        kutu.addView(alt, altLp);

        android.widget.LinearLayout aks = new android.widget.LinearLayout(activity);
        aks.setOrientation(android.widget.LinearLayout.HORIZONTAL);
        aks.setGravity(android.view.Gravity.CENTER);
        android.widget.LinearLayout.LayoutParams aksLp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        aksLp.topMargin = dp(18);

        android.widget.TextView devam = new android.widget.TextView(activity);
        devam.setText("Devam Et");
        devam.setTextColor(KOYU_ZEMIN);
        devam.setTextSize(13f);
        devam.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        devam.setPadding(dp(18), dp(10), dp(18), dp(10));
        android.graphics.drawable.GradientDrawable dBg = new android.graphics.drawable.GradientDrawable();
        dBg.setColor(LIME);
        dBg.setCornerRadius(dp(12));
        devam.setBackground(dBg);
        devam.setOnClickListener(v -> {
            uykuPerdesiKapat();
            if (player != null) {
                if (player.getPlaybackState() == Player.STATE_ENDED) {
                    player.seekTo(0);
                }
                player.setPlayWhenReady(true);
            }
            ekranUyanikGuncelle();
            chromeGoster();
        });
        aks.addView(devam);

        android.widget.TextView kapat = new android.widget.TextView(activity);
        kapat.setText("Kapat");
        kapat.setTextColor(0xFFE2E8F0);
        kapat.setTextSize(13f);
        kapat.setTypeface(yazi(1f));
        kapat.setPadding(dp(18), dp(10), dp(18), dp(10));
        android.graphics.drawable.GradientDrawable kpBg = new android.graphics.drawable.GradientDrawable();
        kpBg.setColor(0x22FFFFFF);
        kpBg.setCornerRadius(dp(12));
        kpBg.setStroke(dp(1), 0x33FFFFFF);
        kapat.setBackground(kpBg);
        kapat.setOnClickListener(v -> close());
        android.widget.LinearLayout.LayoutParams kpLp = new android.widget.LinearLayout.LayoutParams(-2, -2);
        kpLp.leftMargin = dp(10);
        aks.addView(kapat, kpLp);

        kutu.addView(aks, aksLp);

        FrameLayout.LayoutParams kutuLp = new FrameLayout.LayoutParams(-2, -2, android.view.Gravity.CENTER);
        perde.addView(kutu, kutuLp);
        container.addView(perde, new FrameLayout.LayoutParams(-1, -1));
        uykuPerdesi = perde;
    }

    private void uykuPerdesiKapat() {
        uykuModuAktif = false;
        if (uykuPerdesi != null) {
            uykuPerdesi.animate().cancel();
            uykuPerdesi.setVisibility(View.GONE);
        }
    }

    private void uykuModunuTetikle() {
        if (uykuModuAktif) return;
        sonrakiBolumKartGizle();
        uykuTemizle(false);
        uykuModuAktif = true;
        try {
            if (player != null) {
                player.setPlayWhenReady(false);
                player.pause();
            }
        } catch (Exception ignored) {}
        ekranUyanikAyarla(false);
        if (aktifSheet != null) { try { aktifSheet.dismiss(); } catch (Exception ignored) {} }
        if (uykuPerdesi != null) {
            uykuPerdesi.setAlpha(0f);
            uykuPerdesi.setVisibility(View.VISIBLE);
            uykuPerdesi.bringToFront();
            uykuPerdesi.animate().alpha(1f).setDuration(260).start();
        }
        uykuRozetGuncelle();
    }

    private android.widget.LinearLayout odaHudKonteyner;
    private android.widget.TextView odaHudEtiket;
    private boolean odaHudAktif = false;
    private String odaHudMetin = "";

    public void odaHudAyarla(final boolean aktif, final String etiket) {
        odaHudAktif = aktif;
        odaHudMetin = etiket == null ? "" : etiket;
        if (activity == null) return;
        activity.runOnUiThread(() -> {
            try {
                if (odaHudKonteyner == null && container != null && aktif) {
                    android.widget.LinearLayout bar = new android.widget.LinearLayout(activity);
                    bar.setOrientation(android.widget.LinearLayout.HORIZONTAL);
                    bar.setGravity(android.view.Gravity.CENTER_VERTICAL);
                    int pH = dp(10), pV = dp(5);
                    bar.setPadding(pH, pV, pH, pV);
                    android.graphics.drawable.GradientDrawable bg = new android.graphics.drawable.GradientDrawable();
                    bg.setColor(0xB8090D16);
                    bg.setCornerRadius(dp(999));
                    bg.setStroke(dp(1), 0x44DFFF76);
                    bar.setBackground(bg);

                    android.widget.TextView lbl = new android.widget.TextView(activity);
                    lbl.setTextColor(0xFFDFFF76);
                    lbl.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 11.5f);
                    lbl.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
                    lbl.setPadding(0, 0, dp(8), 0);
                    bar.addView(lbl);
                    odaHudEtiket = lbl;

                    String[] emojis = new String[] { "\uD83D\uDE02", "\uD83D\uDE31", "\u2764\uFE0F", "\uD83D\uDD25" };
                    for (final String em : emojis) {
                        android.widget.TextView btn = new android.widget.TextView(activity);
                        btn.setText(em);
                        btn.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 16f);
                        btn.setGravity(android.view.Gravity.CENTER);
                        android.widget.LinearLayout.LayoutParams bp = new android.widget.LinearLayout.LayoutParams(dp(30), dp(30));
                        bp.setMarginStart(dp(4));
                        btn.setLayoutParams(bp);
                        android.graphics.drawable.GradientDrawable bbg = new android.graphics.drawable.GradientDrawable();
                        bbg.setColor(0x551E293B);
                        bbg.setCornerRadius(dp(999));
                        btn.setBackground(bbg);
                        btn.setOnClickListener(v -> {
                            odaTepkiGoster(em);
                            jsCalistir("window.dispatchEvent(new CustomEvent('cp-native-room-reaction', { detail: " + org.json.JSONObject.quote(em) + " }))");
                        });
                        bar.addView(btn);
                    }

                    android.widget.FrameLayout.LayoutParams lp = new android.widget.FrameLayout.LayoutParams(
                        android.view.ViewGroup.LayoutParams.WRAP_CONTENT,
                        android.view.ViewGroup.LayoutParams.WRAP_CONTENT,
                        android.view.Gravity.TOP | android.view.Gravity.END
                    );
                    lp.topMargin = dp(62);
                    lp.rightMargin = dp(16);
                    container.addView(bar, lp);
                    odaHudKonteyner = bar;
                }
                if (odaHudKonteyner != null) {
                    odaHudKonteyner.setVisibility(odaHudAktif ? android.view.View.VISIBLE : android.view.View.GONE);
                    if (odaHudEtiket != null) {
                        odaHudEtiket.setText(odaHudMetin.isEmpty() ? "Birlikte \u0130zle" : odaHudMetin);
                    }
                }
            } catch (Throwable ignored) {}
        });
    }

    public void odaTepkiGoster(final String emoji) {
        if (activity == null || emoji == null || emoji.trim().isEmpty()) return;
        activity.runOnUiThread(() -> {
            try {
                if (container == null) return;
                final android.widget.TextView burst = new android.widget.TextView(activity);
                burst.setText(emoji);
                burst.setTextSize(android.util.TypedValue.COMPLEX_UNIT_SP, 34f);
                android.widget.FrameLayout.LayoutParams lp = new android.widget.FrameLayout.LayoutParams(
                    android.view.ViewGroup.LayoutParams.WRAP_CONTENT,
                    android.view.ViewGroup.LayoutParams.WRAP_CONTENT,
                    android.view.Gravity.BOTTOM | android.view.Gravity.CENTER_HORIZONTAL
                );
                int jitter = (int) ((Math.random() - 0.5) * dp(180));
                lp.bottomMargin = dp(72);
                lp.leftMargin = jitter;
                container.addView(burst, lp);
                burst.setAlpha(0f);
                burst.setScaleX(0.6f);
                burst.setScaleY(0.6f);
                burst.animate()
                    .alpha(1f).scaleX(1.15f).scaleY(1.15f).translationY(-dp(50))
                    .setDuration(260)
                    .withEndAction(() -> burst.animate()
                        .alpha(0f).scaleX(0.95f).scaleY(0.95f).translationY(-dp(180))
                        .setDuration(1350)
                        .withEndAction(() -> { try { container.removeView(burst); } catch (Throwable ignored) {} })
                        .start())
                    .start();
            } catch (Throwable ignored) {}
        });
    }

    /** Activity destroy sırasında tüm zamanlayıcıları, wake lock'u ve oynatıcıyı sızıntısız temizler. */
    void dispose() {
        try {
            kromIsci.removeCallbacksAndMessages(null);
            uykuIsci.removeCallbacksAndMessages(null);
            seekIsci.removeCallbacksAndMessages(null);
            sonrakiBolumSayaciIptal();
            uykuSeciliDk = 0;
            uykuBitisMs = 0L;
            uykuBolumSonu = false;
            uykuModuAktif = false;
            ekranUyanikAyarla(false);
            if (aktifSheet != null) { try { aktifSheet.dismiss(); } catch (Exception ignored) {} aktifSheet = null; }
            if (playerView != null) { try { playerView.setPlayer(null); } catch (Exception ignored) {} playerView = null; }
            if (player != null) {
                if (dokuView != null) { try { player.clearVideoTextureView(dokuView); } catch (Exception ignored) {} }
                player.release();
                player = null;
            }
        } catch (Exception ignored) {}
    }

    /** JSON başlık nesnesini java Map'e çevirir (hatalıysa null). */
    private static java.util.Map<String, String> parseBasliklar(String json) {
        if (json == null || json.trim().isEmpty()) return null;
        try {
            org.json.JSONObject obj = new org.json.JSONObject(json);
            java.util.Map<String, String> sonuc = new java.util.HashMap<>();
            java.util.Iterator<String> anahtarlar = obj.keys();
            while (anahtarlar.hasNext()) {
                String a = anahtarlar.next();
                sonuc.put(a, obj.optString(a));
            }
            return sonuc.isEmpty() ? null : sonuc;
        } catch (Exception e) {
            return null;
        }
    }
}
