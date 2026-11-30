# CinePulse Studio — Klasör Yapısı ve Mimari Özeti

Bu belge, temizlenen ve alt katmanlara ayrılan güncel klasör düzenini özetler.

## Üst Düzey Dizinler

| Dizin | Amaç |
|---|---|
| `src/` | Ön yüz uygulaması (Vite + Vanilla JS modülleri) |
| `electron/` | Masaüstü kabuğu (`main.cjs`, `preload.cjs`, `playerFrame.cjs`, `verificationPlayer.cjs`) |
| `android/` | Capacitor Android projesi ve yerel Java köprüleri (`MainActivity`, `NativePageResolver`, `NativeMediaGateway`, `NativePlayerView`, `NativeVerificationView`) |
| `server/` | Yerel medya & HLS/CORS/headful köprü sunucusu (`mediaServer.js`, `saglayiciKopru.js`, çıkarıcılar) |
| `api/` & `cf/` & `functions/` | Web / Vercel / Cloudflare Pages & Workers dağıtım adaptörleri |
| `tests/` | `node --test` sözleşme, parite ve birim testleri |
| `scripts/` | Derleme, APK temizlik, imza ve rota senkronizasyon betikleri |
| `tools/` | Geliştirici tanı ve canlı ölçüm betikleri |

## `src/` İçi Modül Düzeni

- `src/main.js` — Uygulama giriş noktası ve gezinme yönlendiricisi.
- `src/views/` — Sayfa görünümleri (`HomeView.js`, `DetailView.js`, `DiscoverView.js`, `LibraryView.js`, `LiveTvView.js`, `DramaView.js`, `ChannelView.js`, `DownloadsView.js`, `PopularListView.js`, `ShowcaseView.js`).
- `src/components/` — Üç ana sorumluluğa ayrılmış bileşenler:
  - `src/components/player/` — Oynatıcı yaşam döngüsü, doğrudan yayın oynatıcı, alt denetleyiciler (`playerNativeStage.js`, `playerInfoSections.js`, `playerOfflineDownload.js`, `playerRoomSync.js`), kalite/ses ayarları ve kaynak listesi (`PlayerModal.js`, `openPlayer.js`, `playerLifecycle.js`, `kaynakListesi.js`, `OynatmaAyarModal.js`, `SeasonSelector.js`).
  - `src/components/modals/` — Profil, veri yönetimi, paylaşım, eklenti, fragman, karar odası, P2P, debrid ve kurulum modalları.
  - `src/components/ui/` — Paylaşılan arayüz parçaları (`Navbar.js`, `HeroSlider.js`, `MediaCard.js`, `CardLayoutSwitcher.js`, `BrandLogo.js`, `ProductTour.js`, `Toast.js`).
- `src/providers/` — Sağlayıcı çalışma zamanı ve 16 aktif element çekirdeği:
  - `kayit.js` — 16 aktif element kaydı (`Hydrogen`..`Argon`).
  - `alanlar.js` — Yayın alan adı sabitleri ve canlı ayna güncellemesi.
  - `vekil.js` — Sağlayıcı çalıştırıcı, bütçe/havuz yönetimi ve PC ↔ Android 1:1 sayfa/başlık köprüsü.
  - `ortakCekirdek.js` — Element çekirdeklerinin ortak yardımcıları (HTML/JSON ayrıştırma, TMDB tohumlama, doğrulama yardımcıları).
  - `kodCozler.js` — Gösterim için yerel çözücüler.
  - `cekirdekler/` — Yalnızca aktif 16 element dosyası (`aluminum.js` .. `sulfur.js`).
- `src/services/` — Alt alan servisleri:
  - `altyapi/` — Depolama, API origin çözümleme ve temel altyapı.
  - `kaynak/` — Kaynak toplayıcı (`providerAggregator.js`), doğrulayıcı, kapı/önbellek ve anonim etiketler (`sourceLabels.js`).
  - `platform/` — Masaüstü (`desktopPlatform.js`), Android yerli oynatıcı/doğrulama (`nativePlayer.js`) ve `WebView` köprüsü (`androidWebViewResolver.js`).
  - `icerik/` — TMDB, TVMaze, Fanart ve IMDb puan servisleri.
  - `canli/`, `dogrudan/`, `kabuk/`, `kesif/`, `kisisel/`, `oynatici/` — Canlı TV, doğrudan akış, kabuk güncelleyici, keşif, profil/ML zevk motoru ve oynatıcı yardımcıları.
- `src/styles/` — Modüler CSS katmanları (`main.css` üzerinden toplanır).

## PC (Electron) ↔ Android (APK) 1:1 Akışı

1. **Kaynak tarama:** `providerAggregator.js` → `vekil.js` → `src/providers/cekirdekler/*.js` aynı JS kodu ile çalışır.
2. **Sayfa / WAF / Oturum çözümü:** PC `electron/main.cjs` (`ghostResolve` / gizli `BrowserWindow`) ve Android `NativePageResolver.java` aynı temiz masaüstü UA (`CLEAN_UA`) ve same-origin köprüsünü kullanır.
3. **Etkileşimli doğrulama (reCAPTCHA vb.):** Kullanıcı müdahalesi gerektiğinde PC `electron/verificationPlayer.cjs`, Android `NativeVerificationView.java` penceresini açar ve doğrulama biter bitmez doğrudan akışa döner (oynatıcıda sıfır iframe).
4. **Akış ve başlık proxy:** PC `server/mediaServer.js` (`/api/hls_proxy`), Android `NativeMediaGateway.java` (127.0.0.1 yerel geçit) üzerinden `Origin` / `Referer` / `User-Agent` başlıklarıyla doğrudan `.m3u8`/`.mp4` oynatır.
