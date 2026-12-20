## CinePulse v2.5.6 (versionCode 256)

### Birlikte İzle ve Ortak Kaynak Senkronizasyonu
- **Oynatıcı Öncesi Ortak Kaynak Seçimi ve Onayı (`src/services/altyapi/anonymousDecisionRoom.js`, `src/components/modals/DecisionRoomModal.js`, `src/styles/decision-room-cinema.css`):**
  - `stage-card` / `stage-cancel` WebRTC protokolü eklendi; moderatör "Birlikte Aç" seçtiğinde her iki cihaz da oynatıcı açılmadan odada kalarak yerel kaynak taramasını başlatır.
  - Oda içinde bağımsız stillendirilmiş 3 sütunlu kaynak kart gridi (`.cp-rh-ep-grid` / `.cp-rh-ep-card`) eklendi; ortak kaynaklar üstte listelenir ve onaylanan kaynak `initialSync.source` ile her iki cihazda doğrudan `0:00` konumundan başlatılır.
  - `room-sources` paketi uzun imzalı URL sorguları çıkarılarak sadeleştirildi ve karşı liste alındığında otomatik `echo` yanıtı eklendi.
  - Koltuk etiketlerinde `p.nickname` ve `p.role === 'moderator'` alanları bağlanarak moderatör/misafir ayrımı düzeltildi.
- **Oynatıcı Senkronu ve Android Yerel HUD (`src/components/player/playerRoomSync.js`, `src/components/player/PlayerModal.js`, `android/app/src/main/java/com/cinepulse/studio/NativePlayerView.java`, `MainActivity.java`, `src/services/platform/nativePlayer.js`):**
  - Açık `play` / `pause` / `seek` ve kaynak değiştirme komutları hem `hls.js` hem yerel ExoPlayer üzerinde eşitlendi.
  - Onaylı kaynakla başlatılan oturumlarda oynatıcı içi `#cp-room-handshake` penceresinin gereksiz otomatik açılması kapatıldı (bulut menüsünden elle erişilebilir).
  - Android yerel ExoPlayer üzerinde `Birlikte İzle · N kişi` göstergesi ve anlık tepki çubuğu/animasyonu eklendi.
  - `sourceMatchesRoomDescriptor` ve `applyRequiredRoomSource` eşleştirmesi sorgusuz `streamUrl` ve birebir ad/sağlayıcı kontrolüyle sıkılaştırıldı; sentetik `_fromRoom` kaynakları korundu.

### Detay Sayfası Kaynak Çekmecesi ve Çevrimdışı İndirme
- **Film ve Dizi Kaynak Çekmecesi (`src/views/DetailView.js`, `src/components/player/SeasonSelector.js`, `src/styles/DetailView.css`):**
  - Film detay sayfasındaki `.dt-aksiyonlar` satırına **Kaynaklar** ve **İndir** butonları eklendi; seçilen kaynak `openMovie(preferredSource)` ile önceliklendirilerek açılır.
  - Dizi bölümlerindeki `.btn-ep-sources` tetiklemesi `DetailView.js` üzerinde capture-phase event delegation ile tek noktaya taşındı; açılan çekmece ekran dışındaysa görünür alana kaydırılır.
- **Oynatılabilirlik Doğrulaması ve Başlık İletimi (`src/services/kabuk/offlineManager.js`, `src/views/DetailView.js`):**
  - `DetailView.js` indirme çağrısındaki `detail` → `media` `ReferenceError` hatası düzeltildi; film ve dizi indirmeleri doğrudan 3 sütunlu kaynak çekmecesine bağlandı.
  - `startOfflineDownload`, `Referer` / `Origin` / `User-Agent` ve özel başlıkları proxy URL'sine aktaracak şekilde güncellendi.
  - `text/html`, `application/json`, `text/plain` yanıtları, `< 64 KB` (HLS'de `< 32 KB`) boş/bozuk dosyalar ve HTML/hata başlıkları kaydetmeden önce reddedilir.

### Masaüstü Oynatıcı (HLS.js) ve Kaynak Eşleştirme
- **Electron AES-128 / Worker Düzeltmesi (`src/components/player/PlayerModal.js`):**
  - `new Hls(...)` ve ayrı dublaj ses `audioHls` örneklerinde masaüstünde `enableWorker: !isDesktopApp()` ve `progressive: false` uygulanarak proxy üzerinden gelen AES-128 şifreli `.txt`/`.ts` akışlarındaki (örn. `pilavyerplay.top` / `Pulse Çift`) worker ve kısmi şifre çözme takılmaları giderildi.
- **Android `Pulse Prime` ve Logo Dolma (`android/app/src/main/java/com/cinepulse/studio/NativePageResolver.java`, `src/services/kaynak/hdfcDomain.js`, `electron/main.cjs`, `src/providers/genelCozucu.js`, `src/styles/player-cinema.css`):**
  - Paralel `dedicatedHdfcSlot` WebView yuvası ve çoklu akış (`X-Cp-Max-Matches: 2`) desteği eklendi; varsayılan origin `https://www.hdfilmcehennemi.is` olarak güncellendi.
  - Android ExoPlayer yükleme ekranında saf CSS `@keyframes cpVsplashFill` logo dolma animasyonu eklendi ve WebView oynatıcı kontrollerinin anlık görünmesi engellendi.
- **TMDB Film/Dizi Sıralaması ve Arayüz (`src/services/icerik/tmdbApi.js`, `src/components/modals/RandomPickerModal.js`, `src/components/ui/customSelect.js`, `src/services/platform/keyboardNav.js`, `src/components/ui/MediaCard.js`, `src/components/ui/Navbar.js`):**
  - `searchMulti` sıralamasında `log10(vote_count)` ağırlığı ve yayınlanmamış düşük oylu yinelenen kayıt cezası eklenerek film/dizi çakışmaları giderildi.
  - Masaüstü tam klavye navigasyonu, özel cam `<select>` açılır menüleri, "Ne İzlesem?" segment düzeni ve dokunmatik cihazlar için görünür kart genişletme düğmesi eklendi.

### Derleme ve Paket Bilgileri
- `version`: `2.5.6`, `versionCode`: `256`
- Android APK mevcut kalıcı imza anahtarıyla imzalanır; önceki resmî sürümlerin üzerine doğrudan güncellenir.
- Dağıtım paketleri: Android APK, Windows NSIS EXE, Linux DEB, Linux Flatpak.
