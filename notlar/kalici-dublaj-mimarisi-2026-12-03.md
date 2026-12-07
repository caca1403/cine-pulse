# CinePulse — Türkçe Dublaj & Sağlayıcı Kırılmalarından Kalıcı Kurtulma Mimarisi

**Tarih:** 2026-12-03  
**Kapsam:** `cine-pulse` (Web / Electron / Android Capacitor)  
**Hedef:** Türk dizi/film sitelerinin alan adı değişimi, embed/player değişikliği ve bot/PoW kapıları yüzünden kaynakların sürekli bozulması döngüsünden **kalıcı olarak çıkmak**.

---

## 1. Kök Neden Teşhisi (2026-12-03 Canlı Saha Kanıtı)

Bugün 24 mevcut çekirdek + 42 aktif CloudStream TR (`cs-kraptor` / `Kekik-cloudstream`) + 11 `patr0nq/nuvioaddons` + `PopWatch`/`VidBolt` sağlayıcısı **Bates Motel (S01E01)** ve **Endeavour (S01E01)** üzerinde canlı test edildi. Ortaya çıkan 4 yapısal kırılma nedeni:

1. **Haftalık Alan Adı Rotasyonu (Domain Churn):**
   - `hdfilmcehennemi.nl` → Cloudflare 403, çalışan ayna `hdfilmcehennemi.land` (`Vanadium`).
   - `sezonlukdizi.cc` → 403, güncel ayna `sezonlukdizi8.com`.
   - `dizipal1587.com` → `dizipal2163.com`.
   - Alan adları koda/APK'ya gömülü kaldıkça her rotasyon yeni derleme ve manuel yama gerektiriyor (`src/providers/alanlar.js` + `public/alanlar.json` bunu kısmen azaltsa da parser değişikliklerini çözmüyor).

2. **Embed Konsolidasyonu & PoW / Anti-Bot Kapıları:**
   - Türk dizi sitelerinin büyük bölümü (`dizilla.la`, `roketdizi.life`, `selcukflix.app`, `ybncidizi.com`) aynı tekil embed altyapısına (`four.pichive.online` / `pichive.online`) bağlanmış durumda ve bu embed istemci tarafı Proof-of-Work kapısı (`window.NP_GATE`) ile korunuyor.
   - 4 farklı site gibi görünen kaynak, gerçekte **tek nokta arızası (SPOF)** oluşturuyor.

3. **Uzun Kuyruk (Long-Tail) Katalog Kıtlığı:**
   - Popüler yapımlarda (`Breaking Bad`, `Fight Club`, `Inception`) tek koşuda **10–13 benzersiz TR dublaj** kaynağı çıkarken, daha eski/niş dizilerde (`Endeavour` 2012) tüm Türk ekosisteminde PoW kapısı olmayan yalnızca **2 çalışan TR dublaj** kaynağı bulundu (`Argon` / `liderfilmizle.vip` ve yeni `Gallium` / `diziroom.com`; `Bates Motel` için **5**: `Neon`, `Potassium`, `Nitrogen`, `Argon`, `Gallium`).
   - Tek tek site kazıyıcısı yazarak her niş dizide 11+ TR dublaj garantilemek **matematiksel olarak sürdürülemez**.

4. **Parser'ın Uygulama Derlemesine Kilitli Olması:**
   - Her `src/providers/cekirdekler/*.js` dosyası Vite bundle'ı ile APK ve EXE içine derleniyor. Bir sitenin HTML seçicisi veya player JSON anahtarı değiştiğinde kullanıcıya yeni APK/EXE dağıtmadan düzeltme ulaştırılamıyor.

---

## 2. Kalıcı Çözüm: 5 Katmanlı Dayanıklı Mimari

CinePulse'ın mevcut kod tabanında bu mimarinin parçaları zaten var (`alanlar.js`, `genelCozucu.js`, `nuvioMotoru.js`, `eklentiServisi.js`, `debridService.js`, `torrentKaynak.js`, `server/mediaServer.js`). Yapılması gereken, bunları **bakım yükünü sıfıra yaklaştıran tek bir boru hattında** birleştirmektir.

### Katman 1 — İmzalı Uzak Sağlayıcı Paketi (Zero-Rebuild OTA Güncelleme)
*Amaç: Bir site/embed değiştiğinde APK/EXE derlemeden dakikalar içinde tüm kullanıcılara düzeltme ulaştırmak.*

- **Mevcut durum:** `src/providers/alanlar.js` yalnızca alan adlarını (`UZAK_ALANLAR_URL` → `public/alanlar.json`) uzaktan çekiyor; çekirdek JS kodu sabit derli. `src/services/dogrudan/nuvioMotoru.js` ise zaten dinamik JS sağlayıcı çalıştırabiliyor (`kodTohumla`).
- **Hedef tasarım:**
  1. GitHub Releases veya `raw.githubusercontent.com` üzerinde **imzalı bir sağlayıcı paketi** (`providers-bundle.json` + SHA-256 + Ed25519 imza) yayınla.
  2. Uygulama açılışta (ve 6 saatte bir) ETag ile kontrol etsin; imza doğrulanırsa `IndexedDB` / yerel önbelleğe yazsın, doğrulanmazsa veya ağ yoksa gömülü son çalışan pakete geri dönsün (rollback garantisi).
  3. Böylece `kayit.js` çekirdekleri iki katmanlı çalışır: **gömülü çekirdek** (çevrimdışı taban) + **imzalı OTA yama katmanı** (güncel alan adı + güncel parser).

### Katman 2 — Topluluk Eklenti Köprüsü: Stremio + Nuvio-JS Öncelikli, CloudStream Opsiyonel
*Amaç: 25+ Türk sitesinin bakımını tek geliştiricinin sırtından alıp aktif topluluk ekosistemlerine (Nuvio / Stremio / CloudStream) devretmek.*

- **Mevcut durum:**
  - `src/services/dogrudan/eklentiServisi.js` zaten Stremio/Nuvio `/manifest.json` + `/stream/` sözleşmesini ve Android'de `window.CinePulseCloudStream` köprüsünü tanıyor.
  - `src/services/dogrudan/builtinNuvio.js` (`PopWatch`, `VidBolt`) gömülü Nuvio-JS çalıştırıyor.
  - `notlar/cloudstream-eklenti-fizibilite.md` ve `notlar/nuvio-uyarlama.md` analizleri, **Nuvio-JS**'in 3 platformda (Web/Electron/Android) çalıştığını, sandbox'lanabilir olduğunu ve GPL bulaşma riski taşımadığını zaten kanıtladı.
- **Hedef tasarım:**
  1. **Birinci sınıf Nuvio-JS / Stremio Eklenti Yöneticisi:** Kullanıcı tek tıkla kendi seçtiği topluluk deposunu (`manifest.json` URL'si — ör. `patr0nq/nuvioaddons` veya Stremio Torrentio/MediaFusion/Comet) ekleyebilsin; `nuvioMotoru.js` bunu Web Worker / korumalı CommonJS kabuğunda çalıştırsın.
  2. **Ortak Normalizasyon Adaptörü:** Dış eklentilerden dönen akışlar `vekil.js` `normalizeEt()` hattından geçip `trSes` / `dilDurumu` / `subtitles` etiketleriyle tek listede birleşsin.
  3. **Android Opsiyonel CloudStream Köprüsü:** Yalnız kullanıcının kendi eklediği repolar için (varsayılan boş, güvenlik uyarılı + `fileHash` denetimli) mevcut `CinePulseCloudStream` arayüzünü koru; ana çekirdek bağımlılığı haline getirme.

### Katman 3 — Deklaratif Kural Motoru + `genelCozucu.js` Ağ Yakalama (Sniff) Yedeği
*Amaç: Embed siteleri obfuscation / JS packer değiştirdiğinde regex savaşını bitirmek.*

- **Mevcut durum:** `src/providers/genelCozucu.js` içinde Electron (`CinePulseDesktop.sniffStream`) ve Android (`CinePulseWebView.sniffStream`) için gerçek ağ trafiğinden `.m3u8` / `.mpd` / `.mp4` + `Referer`/`Origin`/`Cookie` yakalayan genel çözücü zaten yazılmış durumda.
- **Hedef tasarım:**
  1. Basit WordPress / Next.js Türk siteleri için her siteye 350 satır özel JS yazmak yerine, **deklaratif JSON kural şeması** tanımla:
     ```json
     {
       "id": "Gallium",
       "mirrors": ["https://diziroom.com"],
       "tvEpisodeUrl": "{base}/bolum/{slug}-{s}-sezon-{e}-bolum-izle/",
       "iframeSelector": "iframe[src]:not([src*='youtube'])",
       "extractor": "xfilesharing-get-stream",
       "fallback": "native-sniff"
     }
     ```
  2. Statik HTTP çıkarıcı (`xfilesharing-get-stream`, `pilavyer`, `setplay`, `dosyaload`) başarısız olursa ve hedef sayfa PoW/CAPTCHA engeli taşımıyorsa, son çare olarak `genelCozucu.js` (`sniffStream`) yalnızca ilgili embed URL'sini 10 sn bütçeyle arka planda açıp gerçek `.m3u8` + başlıkları yakalasın ve 2 dk önbelleğe alsın.

### Katman 4 — Otomatik Sağlık Nöbetçisi & Çoklu Ayna Devre Kesicisi
*Amaç: Bozuk domain'i kullanıcı değil, CI otomasyonu fark edip düzeltsin.*

- **Mevcut durum:** `tools/dublaj-canli-rapor.mjs` ve `tools/saglayici-nobetci.mjs` canlı test yapabiliyor; `src/providers/alanlar.js` içinde `ADAYLAR` + `alanYedekOnayla` mekanizması var.
- **Hedef tasarım:**
  1. **Günlük GitHub Actions Nöbetçisi:** Her gün 04:00 UTC'de `patr0nq/siteurl.txt`, `cdn.izlelan.com/domains.json` ve `public/alanlar.json` aynalarını yoklayıp ölü domain'leri canlı aynalarla değiştiren otomatik PR açsın.
  2. **Çalışma Anı Devre Kesici (Circuit Breaker):** `src/services/dogrudan/dublajSicili.js` içinde art arda 3 kez 403/5xx/timeout veren çekirdek 30 dk boyunca `tier: 3`'e (arka plan) düşsün; tarama bütçesini (30 sn) sağlıklı kaynaklar için tıkamasın.

### Katman 5 — Uzun Kuyruk (Endeavour gibi Niş Diziler) İçin Torrent / Debrid + Çoklu Ses & Harici TR Ses Hattı
*Amaç: Türk kazıma sitelerinde dublajı olmayan veya silinmiş dizilerde bile yüksek kaliteli, kesintisiz oynatma.*

- **Mevcut durum:**
  - `src/services/kaynak/torrentKaynak.js` + `server/mediaServer.js` (masaüstü HTTP 206 Range + MKV/MP4) + `src/services/platform/torrentYerel.js` (Android) + `src/services/dogrudan/debridService.js` halihazırda çalışıyor.
  - `src/services/dogrudan/multiDubEndgame.js` ve `dublajArsivi.js` çoklu ses eşleştirme fikrinin temelini atıyor.
- **Hedef tasarım:**
  1. **Çok Sesli (Dual-Audio / Multi-Audio) Torrent & Debrid Önceliği:** `torrentKaynak.js` sorgularına `TR`, `Turkish`, `Dual`, `Multi` anahtar kelime puanlaması ekle; Debrid (Real-Debrid / TorBox / AllDebrid) bağlıysa anlık önbellekli HTTP akışı (0 bekleme) olarak sun.
  2. **Harici Senkron TR Ses + Altyazı Katmanı:** Yalnız İngilizce sesli yüksek kaliteli (1080p/4K) global akış (Torrent / Debrid / VidBolt) oynarken, kullanıcı isterse harici `.vtt`/`.srt` Türkçe altyazı (OpenSubtitles — zaten mevcut) veya senkronize harici Türkçe ses dosyası (ExoPlayer `MergingMediaSource` / masaüstü `<audio>` senkron katmanı) bindirebilsin.

---

## 3. Uygulama Yol Haritası (Öncelik & Efor)

| Faz | İş Paketi | Dokunulacak Dosyalar | Efor | Etki |
|---|---|---|---|---|
| **Faz 1 (Hemen)** | Günlük `alanlar.json` CI nöbetçisi + devre kesici (circuit breaker) | `.github/workflows/alanlar-nobetci.yml`, `src/services/dogrudan/dublajSicili.js`, `public/alanlar.json` | 2–3 sa | Domain kırılmalarının %70'ini sıfır derlemeyle çözer |
| **Faz 2 (Kısa Vade)** | İmzalı OTA sağlayıcı paketi (`providers-bundle.json` + Ed25519 doğrulama + `nuvioMotoru.js` köprüsü) | `src/providers/kayit.js`, `src/services/dogrudan/nuvioMotoru.js`, `tools/paket-imzala.mjs` | 1–2 gün | Parser kırılmalarında APK/EXE derleme ihtiyacını bitirir |
| **Faz 3 (Orta Vade)** | Deklaratif JSON kural motoru + `genelCozucu.js` sniff yedeği | `src/providers/kuralMotoru.js`, `src/providers/genelCozucu.js` | 2–3 gün | Yeni site eklemeyi 350 satır JS'ten 15 satır JSON'a indirir |
| **Faz 4 (Kalıcı Çıkış)** | Stremio/Nuvio topluluk eklenti galerisi + Debrid/Torrent Dual-Audio puanlama | `src/services/dogrudan/eklentiServisi.js`, `src/services/kaynak/torrentKaynak.js`, `src/services/dogrudan/debridService.js` | 3–5 gün | Türk scraper tekeline bağımlılığı kalıcı olarak sonlandırır |

---

## 4. Özet Karar Kuralı

1. **Scraper bakımını koda gömmeyi bırak:** Alan adları + kurallar imzalı uzak paketten gelsin.
2. **Tekil PoW/CF embed'lerle savaşma:** `pichive.online` gibi PoW kapılı siteleri zorlamak yerine, açık çoklu-sesli kaynakları + topluluk Nuvio/Stremio eklentilerini + Torrent/Debrid hattını öne al.
3. **Niş içerikte (Endeavour vb.) dürüst fallback:** Gerçek TR dublaj akışı bulunan kaynakları (ör. `Argon`, `Gallium`) en üstte göster; bulunmadığında yüksek kaliteli global akış + otomatik Türkçe altyazı (OpenSubtitles) ve Torrent/Debrid hattını şeffaf biçimde sun.
