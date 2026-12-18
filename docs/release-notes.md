## CinePulse v2.5.5 (versionCode 255)

### Kaynak Motoru ve Yerleşik Sağlayıcılar
- **Otomatik Alan Adı Keşfi (`hdfcDomain.js`, `electron/main.cjs`, `genelCozucu.js`):** HDFilmCehennemi birincil adresi `hdfilmcehennemi.ws` olarak güncellendi; uzantı değişimi veya BTK/ISP engeli durumunda topluluk listeleri ve öncelikli 31 uzantılık TLD matrisi üzerinden gerçek CMS imzası doğrulamalı otomatik keşif ve kalıcı kayıt (`userData/hdfc-live-domain.json`, `localStorage`) eklendi.
- **Önbellekten İzole HDFilmCehennemi Hattı ve TMDB Kimlik Tamamlama (`evrenselDublaj.js`, `providerAggregator.js`, `tmdbApi.js`):** HDFC taraması paylaşımlı önbellekten bağımsızlaştırılarak 0. ms'de canlı başlatılacak şekilde ayrıldı. Ana Sayfa, Devam Et veya Kütüphane kartlarından eksik `imdbId`/`originalTitle` ile açılan içerikler için `tmdbKimlikGetir` üzerinden hızlı kimlik ve orijinal ad tamamlaması eklendi.
- **Yerleşik 6 Yeni Sağlayıcı Motoru (`ozelKaynakMotoru.js`, `canliEklentiMotoru.js`):** `Pulse Ekran` (`ddizimom.biz`), `Pulse Süper` (`superfilmizle2.icu`, film + dizi), `Pulse Çift` (`dizibal.org`), `Pulse Best` (`hdfilmizle.best`), `Pulse Kore` (`dizikorea3.com`) ve `Pulse Mavi` (`japierdolevid.com`, WebCrypto AES-CBC) 3. parti eklenti bağımlılığı olmadan yerleşik hale getirildi; ortak `resolvePilavyerFromPage`, `probeMasterAudioAndQuality` ve `getIzlelanDomain` yardımcıları eklendi.
- **Kısa Dizi Dikey Oynatıcı ve Hatlar (`VerticalDramaPlayer.js`, `providerAggregator.js`):** Dora, Rhea, Nova, Vega ve Starfire kısa dizi hatları masaüstü ve Android ortak akışında korundu.

### Medya Sunucusu, HLS ve Oynatıcı Düzeltmeleri
- **HLS Zaman Damgası ve Segment Zaman Aşımı (`server/mediaServer.js`):** `blueflix.top` master playlist sıralaması 720p öncelikli ve baştaki `#EXT-X-DISCONTINUITY` etiketi temizlenecek şekilde düzenlenerek 1080p PTS kayması kaynaklı ilk kare donması giderildi; sayısal `.txt` segmentler için doğrudan segment zaman aşımı 25 sn'ye çıkarıldı.
- **OpenSubtitles Zamanlama ve Öncelik (`altyaziServisi.js`, `PlayerModal.js`):** Android ve masaüstünde `nativeAltyazilariHazirla` zaman aşımı aday listesi alındıktan sonra başlayacak şekilde düzeltildi; Türkçe eşleşme bulunduğunda v3 adayları bekletilmeden döndürülüyor.

### Android Yerel Katman (`android/app/src/main/java/com/cinepulse/studio/`)
- **Yerel DoH + SNI Geçidi ve Sayfa Çözücü (`NativeMediaGateway.java`, `NativePageResolver.java`):** `dns.google` ve `cloudflare-dns.com` destekli DoH + SNI çözümlemesi eklendi; `hdfcRecoverJs` ana sayfada da koşulsuz tetiklenecek şekilde güncellendi.
- **Oynatıcı Arayüzü ve Ses Etiketi (`NativePlayerView.java`):** Etiketsiz tek kanallı akışlarda hatalı "Türkçe (Dublaj) · Mono" etiketi "Orijinal dil" olarak düzeltildi; açılış ekranında harf kırpılmasına yol açan `WRAP_CONTENT` yerleşimi `MATCH_PARENT` yapıldı.

### Paketler
- `version`: `2.5.5`, `versionCode`: `255` (mevcut kalıcı Android imza anahtarıyla önceki sürümlerin üzerine doğrudan kurulur).
- Dağıtımlar: Android APK, Windows NSIS EXE, Linux DEB ve Linux Flatpak.

## CinePulse v2.5.3 — 38 Canlı Çekirdek, OTA Nöbetçi, Dublaj & Oynatıcı Güncellemesi

### 🚀 2.5.3 Değişiklikleri
- **Yeni & Dayanıklı Sağlayıcı Mimarisi (`38` Canlı / `46` Toplam):** Çoklu-sesli ağlar (`Gallium`, `Germanium`, `Arsenic`), JSON paneller (`Vanadium`, `Molybdenum`, `Ruthenium`), Türkçe film/dizi/yerli/belgesel çekirdekleri (`Strontium`, `Yttrium`, `Palladium`, `Zirconium`, `Rhodium`, `Rhodium2`, `Iodine`, `Cesium`), Çocuk/Çizgi (`Tellurium`: MinikaGO + MinikaCocuk), Kore/Asya (`Lanthanum`), Kısa Dizi (`Cerium`) ve Niş Dizi/Film (`Praseodymium`, `Neodymium`, `Promethium`) eklendi; ISP/SSL engelli `Neon` ve tekrarlı `Rubidium` kapatıldı.
- **Sıfır-Derleme OTA & 38 Çekirdekli Nöbetçi:** `public/uzak-paket/manifest.json` (`uzakPaket.js`), doğrulanmış yedek aynalar (`alanlar.js` + `public/alanlar.json`), çalışma anı devre kesici + ayna geçişi (`vekil.js`) ve 6 saatlik `provider-health-monitor.yml` manifest senkronu eklendi.
- **Gerçek Türkçe Dublaj & Ses Doğrulama:** `Sulfur` (`dizisol.com`) 0-iframe ve dış segment başlık sorunu çözüldü; `Nitrogen` ve 19 çekirdekte `"İngilizce Dublaj"` sahte dublaj sızıntısı engellendi (`trSesAdiMi`); `dublajKestirme.js` MPEG-TS PAT/PMT `tur` ses tespiti ve `providerAggregator.js` DUAL/MULTi dublaj sekmesi süzgeci düzeltildi.
- **Torrent, Kısa Dizi, Paralel Proxy & Trakt:** Masaüstü `/api/proxy` (`etkinHavuz = 6` + `keepAlive` + `ipv4first`), Torrent 14 sn eş bulunamama hatası + otomatik failover + seed sıralaması ve `torrentDilPuanla` sahte TR düzeltmesi; kısa dizi/Dora `+8–10 sn` bekleme süresi ve `"Dublaj"` başlık eşleştirmesi; Trakt.tv OAuth Worker köprü başlıkları tamamlandı.
- versionCode 253; mevcut kalıcı imzayla 2.5.2 üstüne güncellenir.

## CinePulse v2.5.2 — Hız, Genel Çözücü, TR Dublaj ve Trakt/Altyazı Güncellemesi

### 🚀 2.5.2 Değişiklikleri
- **Anında Açılış & Tier-1 Hızlandırma:** Oynatma önündeki seri doğrulama blokajı kaldırıldı; hızlı Tier-1 çekirdekler öne alınıp masaüstü havuzu 18 paralel çalışmaya çıkarıldı, kalıcı eleme oturum içi yumuşak sicile çevrildi.
- **Genel Ağ Yakalama Çözücüsü & Otomatik Alanlar:** Electron ve Android WebView üzerinden doğrudan `.m3u8`/`.mpd`/`.mp4` + başlık/cookie yakalayan genel çözücü eklendi; 6 saatlik GitHub Actions nöbetçisi ile `public/alanlar.json` otomatik güncellenir.
- **Türkçe Dublaj & Ücretsiz Torrent/Altyazı:** Sağlayıcı çekirdekleri onarılarak canlı TR dublaj kapasitesi genişletildi (`Zinc`, `Calcium`, `Chromium`, `Lithium`, `Scandium`, `Magnesium`, `Boron`, `Neon`, `Iron`, `Silicon`, `Potassium`, `Sulfur`, `Manganese`, `Argon`); eklentisiz ücretsiz YTS (`yts.lt`/`yts.mx`) + EZTV + `apibay` torrent ve Wyzie/SubDL + `windows-1254` → WebVTT altyazı boru hattı eklendi.
- **APK Genel Bakış, Player & Trakt:** Dar ekran/APK'da Genel Bakış metninin sağdan taşması giderildi; oynatıcı içinden bölüm değiştirilince **İzlemeye Devam Et** listesine anında kayıt düşer; Trakt OAuth odak dönüşü, özel anahtar seçeneği ve devam eden içerik aktarımı eklendi.
- versionCode 252; mevcut kalıcı imzayla 2.5.1 üstüne güncellenir.

## CinePulse v2.5.1 — Tam Ekran Düzeltmesi

### 🚀 2.5.1 Değişiklikleri
- **Android:** Çentikli cihazlarda yatay tam ekranda oynatıcının yanında kalan boşluk giderildi.
- versionCode 251; mevcut kalıcı imzayla 2.5.0 üstüne güncellenir.

## CinePulse v2.5.0 — Aura Arayüzü & Kaynak Doğrulama Sürümü

### 🚀 2.5.0 Değişiklikleri
- **Aura arayüzü:** Yeni kabuk tasarımı, yenilenmiş modallar, oynatıcı ve kanal görünümü.
- **Kaynak doğrulama:** Gösterilen her kaynağın gerçekten açıldığı doğrulanır; çalışan çekirdekler canlı olarak yeniden test edildi, ölü olanlar elendi.
- **Android:** Uygulama içi sistem izinleri penceresi (bildirim + uygulama içi APK kurulumu), yerel doğrulama oynatıcısı.
- **Masaüstü:** Windows EXE, Linux DEB ve Flatpak aynı sürümden üretilir.
- **Web sitesi:** Vitrin sadeleştirildi, giriş doğrudan vitrine yönlendirilir.
- **İmza:** Android APK, mevcut kalıcı anahtarla imzalanır; mevcut kurulumların üstüne güncellenir (versionCode 250).
## CinePulse v2.0.1 — Alpha & Quick Update Release

CinePulse 2.0.1; v2.0.0 majör mimarisini temel alan, izlenme durumu senkronizasyonunu düzelten ve mevcut kullanıcılara anında güncelleme sağlayan Alpha sürümüdür.

### 🚀 2.0.1 Değişiklikleri
- **İzlenme Durumu Düzeltmesi:** Detay ekranında film/dizi izlenme butonunun tıklandıktan sonra düzeninin bozulması ve ikon-metin kayması giderildi.
- **Güncelleme Bildirimi:** v2.0.0 yüklü cihazların otomatik olarak yeni yayını algılaması için versionCode 201'e yükseltildi.

## CinePulse v2.0.0 — Major Architecture & Multi-Platform Release

CinePulse 2.0.0; Android, masaüstü (Windows & Linux) ve web ekosistemini tek bir çatı altında birleştiren, çekirdek mimarisi ve kullanıcı deneyimi baştan aşağı yenilenmiş majör dönüm noktası sürümüdür.

### 🚀 Öne Çıkan Başlıklar

- **Evrensel Sürüm & Çapraz Platform Eşitliği:**
  - Tüm dağıtımlar (`Android APK`, `Windows EXE`, `Linux DEB`, `Linux Flatpak`) senkronize sürüm döngüsüne (`v2.0.0` / versionCode `200`) kavuşturuldu.
  - Masaüstü sürümlerinde çevrimdışı yerel indirme motoru ve entegre **İndirilenler Kitaplığı** devreye alındı.

- **Güvenlik & Bütünlük (Kalıcı İmza Garantisi):**
  - Android APK yayın hattı, resmî imza sertifikasının SHA-256 parmak izi (`429f0788...`) ile CI/CD seviyesinde kilitlendi.
  - Mevcut kullanıcılar için kesintisiz yerinde güncelleme desteği korunurken, yetkisiz veya yabancı anahtarla derlenen paketlerin dağıtımı engellendi.

- **Akıllı Akış & Medya Motoru:**
  - **Çoklu Kaynak Çözümleme:** Yerli ve küresel sağlayıcılar için gelişmiş akış yakalama, şifreli HLS/DASH işleme ve anında parça düşürme mekanizması.
  - **Ses & Altyazı Bütünlüğü:** Doğrudan doğrulanmış Türkçe ses/altyazı tespiti, otomatik OpenSubtitles TR fallback zinciri ve Anubis korumalı istek köprüsü.
  - **Kalite Rozetleri:** Gerçek akış çözünürlüğüne dayalı kesin kalite etiketlemesi (4K, 2K, 1080p, 720p).

- **Modern Arayüz & Kullanılabilirlik:**
  - Doğal dil ve anlamsal içerik arama motoru.
  - Dinamik "Bugün / Yakında" yayın rafları ve gelişmiş recap kartları.
  - Aile ve ebeveyn denetimi için bağımsız PIN korumalı Çocuk Profili mimarisi.
  - Masaüstünde kaynak seçmeden doğrudan video/ses akışını koklayan hızlı hover önizlemesi.

### 📦 Dağıtım Paketleri

| Platform | Paket Türü | Not |
| :--- | :--- | :--- |
| **Android** | `CinePulse-v2.0.0.apk` | Resmî release anahtarıyla imzalı (armeabi-v7a / arm64-v8a / x86_64 evrensel) |
| **Windows** | `CinePulse-Setup-2.0.0.exe` | NSIS tabanlı 64-bit bağımsız kurulum |
| **Linux (Debian/Ubuntu)** | `CinePulse-2.0.0-amd64.deb` | Native deb paketi |
| **Linux (Universal)** | `CinePulse-2.0.0.flatpak` | Sandbox uyumlu bağımsız Flatpak paketi |

> **Not:** Yayın erişilebilirliği kaynak sağlayıcılarına ve anlık ağ koşullarına bağlıdır. Android sürümü önceki resmî kurulumların üzerine doğrudan güncellenebilir.

## CinePulse v1.1.71

- **Oynatıcı ses düzeltmesi:** Kaynak değiştirildiğinde ya da durdurulduğunda eski yayının sesi birkaç saniye sürükleniyordu; eski akış artık anında serbest bırakılıyor (durdur → bağ kopar → yeni kaynak başlar).
- **Web oynatma:** Betelgeuse yıldızının yayınları aynı-kök, aralık (Range) destekli vekilden geçiriliyor; "listede görünüp 0:00'da takılma" sınıfı hata giderildi.
- Kaynak adlandırması ve gizlilik modeli aynı: arayüzde yalnız kod adları.

**Paketler:** Android APK (aynı imza anahtarı — mevcut kurulumlar güncellenir), Linux DEB, Windows EXE, Linux AppImage.

## CinePulse v1.1.70

- **Yeni içerik türleri:** Belgesel ve Çocuk arşivleri menüde; katalog 19 yıldıza çıktı, defter tek kaynağa indirildi.
- **Canlı TV yıldızları:** Polaris yeniden yayında (film + dizi + 30+ canlı kanal); adres bilgisi artık sağlayıcının kendi ayar servisinden canlı okunur.
- **Oynatıcı tepkiselliği:** kaynak siteler yanıt vermediğinde artık 9. saniyede uyarı + tek otomatik yeniden deneme; boş durumda hangi yıldızların denendiğini özetleyen rehber.
- **Web düzeltmeleri:** tarayıcıda "hiç kaynak yok" sınıfı hatalar — vekil yolu ve çift-tarama korumasıyla giderildi; canlı TV kaynak adları kod adlarına çevrildi.
- **Masaüstü:** "sıfır kaynak" hatası düzeltildi (tüm yıldızlar artık çalışıyordu, masaüstünde hiçbiri görünmüyordu); tek gizli tarayıcı kuyruğu düzeltildi; ikonlar çevrimdışı da görünür.
- **Sağlama:** yayın adresleri açılışta doğrulanır, ölü/4xx hat listelenmez; iptal edilen aramada istekler anında düşer.

**Paketler:** Android APK (aynı imza anahtarı — mevcut kurulumlar güncellenir), Linux DEB, Windows EXE, Linux AppImage.

Yayınların erişilebilirliği kaynağa ve platforma bağlıdır. Bazı kaynaklar yalnızca Android'de açılır: bunlar tarayıcı motoru gerektiren bir güvenlik kontrolü kullanır.

## CinePulse v1.1.68

- **Güncelleme uyarısı düzeltildi.** Aynı sürüm kuruluysa artık uyarı gelmiyor. Daha önce sürüm kodu yanlış hesaplandığı için güncel uygulamada bile sürekli "güncelle" bildirimi çıkıyordu.
- **Yeni kaynaklar taramaya bağlandı.** Yapılandırması olup hiç sorgulanmayan kaynaklar artık gerçekten çalışıyor; menüden açılıp kapatılabiliyorlar.
- **Oynatıcı çözümleme genişletildi:** sıkıştırılmış kod açma, şifreli dizi çözme, `openPlayer` / `FirePlayer` / gömülü oynatıcı verisi, `master.txt` düzeltmesi, Türkçe ses ve altyazı tanıma, kalite etiketi (4K / 2K / 1080p / 720p / 480p).
- **Android'de tüm trafik cihaz üzerinden.** Uygulama proxy'si, canlı TV ve altyazı istekleri yerel geçitten geçiyor; sunucu yalnızca son çare. Bilinmeyen sunucu adreslerine istek atılmıyor.
- **Düzeltmeler:** bePlayer yapılandırmasındaki değişken hatası (tüm kalıp çöküyordu), katman yeniden deneme kuralı (403/429 sonraki katmana, diğer 4xx tek proxy denemesi), sorgu parantez kodlaması, altyazı dil yedeği, gizli WebView kurulumunda tekrar deneme.

**Paketler:** Android APK, Linux DEB, Windows EXE, Linux AppImage.

Yayınların erişilebilirliği kaynağa ve platforma bağlıdır. Bazı kaynaklar yalnızca Android'de açılır: bunlar tarayıcı motoru gerektiren bir güvenlik kontrolü kullanır.

- **Engel sayfası artık zinciri kırmıyor.** Korumalı sitelerde güvenlik sayfası gelse bile uygulama onu içerik sanıp boş liste döndürmüyor; gizli tarayıcı penceresi devreye girip sayfayı gerçekten açıyor. Bu yüzden daha fazla kaynak listede görünüyor.
