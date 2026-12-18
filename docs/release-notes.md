## CinePulse v2.5.5 (versionCode 255)

### Kaynak Motoru ve Yerleşik Sağlayıcılar
- **Otomatik Alan Adı Keşfi ve Kalıcı Güncelleme (`src/services/kaynak/hdfcDomain.js`, `electron/main.cjs`, `electron/preload.cjs`, `src/providers/genelCozucu.js`):**
  - HDFilmCehennemi birincil adresi `https://www.hdfilmcehennemi.ws` olarak güncellendi.
  - Uzantı değişimi, 301/302 yönlendirmesi veya BTK/ISP engeli durumunda topluluk kaynak listeleri ve öncelikli 31 uzantılık TLD matrisi üzerinden 6'lı paralel tarama yapan otomatik keşif motoru eklendi.
  - Gerçek HDFilmCehennemi HTML/CMS imzası doğrulanarak WordPress klonları (`.land` vb.) reddedilir; doğrulanan canlı origin masaüstünde `userData/hdfc-live-domain.json`, istemcide `localStorage` (`cp_hdfc_live_origin_v1`) altında kalıcı olarak saklanır.
  - Eski/bayat alan adlarına sahip URL'ler istek öncesinde otomatik olarak aktif canlı origin'e yeniden yazılır (`rewriteHdfcUrl`).
- **Önbellekten İzole HDFilmCehennemi Hattı ve TMDB Kimlik Tamamlama (`src/services/kaynak/evrenselDublaj.js`, `src/services/kaynak/providerAggregator.js`, `src/services/icerik/tmdbApi.js`):**
  - HDFilmCehennemi taraması paylaşımlı önbellek okumalarından tamamen ayrıldı; bayat sayfa URL'si beklemeden 0. ms'de canlı oturum üzerinde aramaya başlar.
  - Ana Sayfa, Devam Et, Kütüphane veya kart üstü oynatma butonlarından eksik `imdbId` ya da yalnız Türkçe başlıkla açılan içerikler için `tmdbKimlikGetir` eklendi; eksik `imdbId`, `originalTitle` ve `year` değerleri tarama başlamadan otomatik tamamlanarak tüm giriş noktalarında aynı dublaj eşleşmesi sağlandı.
- **6 Yerleşik Sağlayıcı Motoru (`src/services/kaynak/ozelKaynakMotoru.js`, `src/services/kaynak/canliEklentiMotoru.js`):**
  - `Pulse Ekran` (`ddizimom.biz`), `Pulse Süper` (`superfilmizle2.icu`, film + dizi), `Pulse Çift` (`dizibal.org`), `Pulse Best` (`hdfilmizle.best`), `Pulse Kore` (`dizikorea3.com`) ve `Pulse Mavi` (`japierdolevid.com`, WebCrypto AES-CBC) 3. parti eklenti bağımlılığı olmadan yerleşik hale getirildi.
  - Ortak `resolvePilavyerFromPage`, `probeMasterAudioAndQuality` ve `getIzlelanDomain` (`cdn.izlelan.com/domains.json`) yardımcıları eklendi; eski ve kırık 3. parti çekirdek dosyaları temizlendi.
- **Kısa Dizi Dikey Oynatıcı ve Hatlar (`src/components/player/VerticalDramaPlayer.js`, `src/services/kaynak/providerAggregator.js`):**
  - Dora (`dramalarScraper.js`), Rhea (`dramaDizilerimScraper.js`), Nova (`dramaplusScraper.js`), Vega (`dramaIzleseneScraper.js`) ve Starfire (`shortizleScraper.js`) kısa dizi hatları masaüstü ve Android ortak paketinde korundu.

### Medya Sunucusu, HLS ve Altyazı Düzeltmeleri
- **HLS Master Sıralaması ve Segment Zaman Aşımı (`server/mediaServer.js`):**
  - `blueflix.top` master playlist yanıtları 720p akışı öne alacak ve baştaki `#EXT-X-DISCONTINUITY` etiketini temizleyecek şekilde düzenlendi; 1080p PTS zaman damgası kaymasından kaynaklanan ilk kare donması giderildi.
  - Sayısal `.txt` uzantılı segmentler `isDirectSegmentUrl` kapsamına alınarak 8 sn yerine 25 sn segment zaman aşımı uygulanması sağlandı.
- **OpenSubtitles Zamanlama ve Öncelik (`src/services/icerik/altyaziServisi.js`, `src/components/player/PlayerModal.js`):**
  - `nativeAltyazilariHazirla` zaman aşımı sayacı aday listesi tamamlandıktan sonra başlayacak şekilde düzeltildi; Türkçe eşleşme bulunduğunda v3 adayları ek bekleme olmadan hemen döndürülüyor.
  - Oynatıcı dış altyazı yarış süresi 6000 ms'den 9500 ms'ye çıkarıldı.

### Android Yerel Katman (`android/app/src/main/java/com/cinepulse/studio/`)
- **DoH + SNI Geçidi ve Sayfa Çözücü (`NativeMediaGateway.java`, `NativePageResolver.java`):**
  - `dns.google` ve `cloudflare-dns.com` destekli yerleşik DoH + SNI çözümlemesi ve `dohInterceptIfPoisoned` katmanı eklendi.
  - `hdfcRecoverJs` yalnızca 404/boş sayfa koşuluna bağlı olmaktan çıkarılarak ana sayfa dahil her durumda çalışacak şekilde güncellendi; `evrenselTarayiciVarMi` Android WebView kapısı düzeltildi.
- **Oynatıcı Arayüzü ve Ses Etiketi (`NativePlayerView.java`):**
  - Etiketsiz tek kanallı akışlarda hatalı "Türkçe (Dublaj) · Mono" etiketi "Orijinal dil" olarak düzeltildi.
  - Açılış ekranında metin kırpılmasına yol açan `WRAP_CONTENT` yerleşimi `MATCH_PARENT` yapılarak marka ve alt başlık metinlerinin tam görünmesi sağlandı.

### Derleme ve Paket Bilgileri
- `version`: `2.5.5`, `versionCode`: `255`
- Android APK mevcut kalıcı imza anahtarıyla imzalanır; önceki resmî sürümlerin üzerine doğrudan güncellenir.
- Dağıtım paketleri: Android APK, Windows NSIS EXE, Linux DEB, Linux Flatpak.
