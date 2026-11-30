hdfi# CinePulse — Kalıcı Notlar (kullanıcı talepleri)

## 1. ZORUNLU KURAL — iframe YOK
> "sezonluk dizide iframesiz bir çözüm gerekli bunu asla unutma not al"

- **Lithium (sezonlukdizi.cc)** kaynakları iframe/gömülü oynatıcı döndürüyor.
  Çözüm: embed sayfasının içinden **doğrudan akış adresi** (m3u8/mp4) çıkarılacak;
  iframe hiç çizilmeyecek. Çıkarılamıyorsa hat listelenmeyecek.
- Genel kural: **uygulama yalnız kendi oynatıcısını kullanır.** Hiçbir sağlayıcı
  için `<iframe>` render edilmez. (PlayerModal'da iframe dalları 2026-11-24'te
  kaldırıldı; gömülü hat gelirse "sıradaki doğrudan video hattına geç" ekranı çıkar.)
- Yeni sağlayıcı eklerken ölçüt: **doğrudan m3u8/mp4 üretebiliyor mu?**
  Üretemiyorsa eklenmez.

## 2. Sağlayıcı adlandırma
Gerçek site adı kodda/arayüzde GEÇMEZ. Element sırası:
Hydrogen (hdfilmcehennemi) → Helium (filmmakinesi) → Lithium (sezonlukdizi) →
Beryllium (anizium) → **Boron** (5.) → **Carbon** (6.) …

## 3. Dil ayrımı
`dilDurumu`: `dublaj` (TR ses) · `orijinal` (özgün ses) · `yabanci` (TR olmayan dublaj).
Kova seçimi bu alana göre yapılır; başlık tahmini yalnız yedek.

## 4. Açılış perdesi
Player ilk açılışta "CinePulse iyi seyirler diler" perdesi (2.6 sn sonra kalkar).
Bulanıklık (backdrop-filter) yasak.

## 5. Cloudflare 403 = ENGELL DEĞİL (kullanıcı 2026-11-24)
> "hdfc de cloudflare veriyor ama oynatıyoruz, o nasıl olacak"

Node/`fetch` ile 403 almak bir sağlayıcıyı ELEMEZ. Uygulamada üç katman var
(`vekil.js` → `cfGerekirseDüzelt`):
1. **Electron `netFetch`** — Chromium ağı, CF'yi ~150 ms'de geçer
2. **Ghost WebView** — `resolvePageInNativeWebView`
3. Düz `fetch` — yalnız CORS açıksa

Kanıt: hdfilmcehennemi (Hydrogen) Node'da 403, uygulamada oynuyor.
→ dizibox.live / fullhdfilmizlesene.now / yabancidizi.news de **eklenebilir**.
Node testinde 0 kaynak görmek normal; gerçek doğrulama uygulamada yapılır.
Yeni çekirdek `hydrogen.js` desenini kopyalar (düz HTTP → CF katmanı → embed çöz).

