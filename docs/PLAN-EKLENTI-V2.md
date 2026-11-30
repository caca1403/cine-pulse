# PLAN: CinePulse Eklenti Sistemi v2 — Onay Taslağı

> Durum: **ONAY BEKLİYOR** — kod yazılmadı. Üç araştırma hattının (repo denetimi,
> Dizisol bundle tersine mühendisliği, canlı site yoklamaları) kanıtlarına dayanır.
> Tarih: 2026-11-21

## 0. Kanıtlanmış teşhis (özet)

### Repo denetimi (kök nedenler)
1. **Üç paralel sağlayıcı sistemi aynı anda çalışıyor**: çekirdek akış
   (`providerAggregator` → `providerRuntime/batch`), ölü `vekil.js` zinciri (hiç
   import edilmiyor, 72KB+42KB+18KB+21KB), ve legacy `SITE_SURUCULERI`.
2. **Kimlik alanı 6 ayrı yerde, birbiriyle çelişkili** (`kayit.js` vs `pluginCatalog`
   vs `inventory` vs `siteProviders` vs `sourceLabels` vs vekilin kendi kaydı).
   Aynı gerçek site 2-3 farklı id ile çözülüyor; bir yolun değişikliği diğerine yansımıyor.
3. **İki çelişik çözümleme sözleşmesi**: `{videoUrl,sources,embedUrls,iframes}` +
   30sn (vekil) vs `{sources,trace}` + 10sn (batch). `contract.normalizeStream`
   her ikisini yutuyor → bozuk şekiller sessizce eleniyor ("site ölü" sanılıyor).
4. **Aynı provider platform dalına göre FARKLI İÇERİK üretiyor**:
   `aniziumScraper.js:65` ve `animecixScraper.js:64` APK'da `a[href*="/anime/"]`
   link selector'ını ekliyor → APK ile EXE farklı kaynak listesi görüyor.
5. **5 farklı HTTP katmanı, 4 proxy tabanı, 2 farklı proxy uygulaması** —
   proxy/timeout/hedef-saplaması platforma göre değişiyor.
6. 403'lere tek cevap: cihazdan UA taklidi (`vekil.js:695`). CF JS-challenge
   ve CF IP-engeli bununla geçilemez.
7. Sağlayıcı network çağrılarının **~%80'i cihazdan direkt** gidiyor → exe/apk
   ayrışmasının birincil nedeni.

### Dizisol tersine mühendisliği (referans mimari)
- İstemcide **sıfır scraping, sıfır site adı**. Tüm bundle'da tek host:
  dizisol.com. Katalog TMDB-id'li **kendi DB'sinden** (SSR + `/api/library*`).
- Oynatma akışı: `/api/admin/resolve-stream/{id}` → taze `m3u8Url`; segmentler
  **same-origin proxy**'den (`/proxy/setplay/…`, `/api/proxy/eksen/…`).
- Upstream'ler **kod adlarıyla** proxy'leniyor: `load-mixi, cortina, canlidizi14,
  rapidrame, dizipal3008, dizilla, ydx, videoplays, closeload, filmekseni, ytb`.
- **CF Worker havuzu**: `*.bedirpalas.workers.dev`, `fm-eksen.bdrpluss.workers.dev`
  — kendi deploy ettikleri worker'lar upstream'i server-side çekiyor;
  `/api/active-worker-pools` ile havuz canlı listeleniyor.
- **30 sn TTL'li kök-nişanı config'i**: `/api/playback/load-mixi/config`
  origin→provider haritasını sunucudan verir → **site domain değiştirse istemci
  güncellemesi gerekmez**.
- `viewer-proof` token'ı + `ipBindingOrigins`: stream erişimi IP'ye bağlı,
  token'la ispatlanıyor (hotlink/havuz koruması).

### Canlı site yoklamaları (2026-11-21)
| Site | Cihazdan direkt | Engel türü | Yeni karar |
|---|---|---|---|
| sezonlukdizi.cc | ✅ 200 | — | `net` sınıfı (API yolu yok, HTML adapter) |
| dizibox.live | ⚠️ 200 ama arama 520 | origin kararsız | `net` + düşük güven skoru |
| dizisol.com | ✅ 200 | — | referans (kaynak değil, rakip) |
| dizibal.org | ❌ 403 | CF WAF/IP engeli (challenge yok) | `relay` (worker+oturum) |
| hdfilmcehennemi.nl | ❌ 403 | CF JS-challenge | `relay` (clearance havuzu) |
| filmmakinesi.to | ❌ 403 | CF JS-challenge | `relay` (clearance havuzu) |
| aynalar (filmmakinesi.ch, hdfc.cx) | ❌ / ölü | — | domain rotasyonu sunucu tarafında |

> Sonuç: "403 sitelerin direkt çalışması" cihazdan direkt mümkün değil; Dizisol
> de cihazdan direkt yapmıyor — **worker havuzu + same-origin proxy** yapıyor.
> Aynı sonucu exe+APK'ya ortak veren şey: istemcide tek sözleşme, farkın
> tamamının sunucu/taşım katmanında yaşanması.

## 1. Hedef mimari (tek eklenti çekirdeği, 3 taşıma sınıfı)

```mermaid
flowchart TD
    UI[Views / PlayerModal] --> AGG[Tek Aggregator\nKAYIT v2]
    AGG --> CORE[Eklenti Çekirdeği\nteck sözleşme: kimlik+ara+çöz+sources]
    CORE --> T1[Sınıf NET\ntek httpFetch]
    CORE --> T2[Sınıf RELAY\nsunucu worker havuzu]
    CORE --> T3[Sınıf BROWSER\ngizli BrowserWindow / sistem WebView]
    T1 --> NORM[Normalizatör\nTMDB-id + contract v2 + probe]
    T2 --> NORM
    T3 --> NORM
    NORM --> SP[İmzalı Stream-Proxy\nsame-origin m3u8\nWeb API ∥ sidecar]
    SP --> HLS[HLS.js oynatıcı]
```

- **Eklenti = tek dosya + bildirim**: `{ id, kodAdi, sinif: net|relay|browser, yetenek, çöz(f, ctx) }`.
  `çöz` **salt veri dönüşümü** yapar (HTML/JSON → sözleşme); hiçbir ağ çağrısı
  kendi içinde yapmaz, platform okumaz. Çağrıları çekirdek yapar → exe/apk'ta
  baytsal aynı çıktı garantisi.
- **NET**: tek `httpFetch` arayüzü; exe'de nativeHttp, apk'da CapacitorHttp —
  aynı timeout/proxy/header politikası tek yerden.
- **RELAY**: eklenti kodu sunucuda AYNEN çalışır (worker/sidecar JS runtime'ı).
  CF sitelerinde clearance/oturum havuzu worker tarafında; `cf_clearance`
  IP+UA'ya bağlı olduğundan çözüm: **worker başına yapışkan oturum + otomatik
  yeniden-çözüm cron'u** (Dizisol'un `active-worker-pools`'ının karşılığı).
- **BROWSER**: son çare; cihaz-bağlı clearance gereken nadir siteler için.
  EXE'de gizli BrowserWindow, APK'da sistem WebView — motor aynı Chromium,
  eklenti kodu aynı; sadece taşıyıcı farklı.
- **Katalog birleştirme** Dizisol modeli:TMDB-id etrafında; `sourceReliability`
  telemetrisi sıralama/güven ağırlığı olarak kullanılır (ekranda gösterilmez — mevcut kural).
- **Domain rotasyonu** Dizisol modeli: upstream domain'leri eklenti içinde değil
  sunucudan beslenen kök-nişanı haritasında (30sn cache). APK/exe güncellemeden
  ayna değişir.
- **Oynatma**: tüm m3u8'ler imzalı `sid` ile same-origin proxy'den.
  Web/uzak: Vercel API ucu. Cihaz-yerel fallback: `mediaServer.js` sidecar
  aynı sözleşmeyi uygular (exe'de her zaman; APK'da sunucuya ulaşılamazsa).

## 1b. REVİZYON (2026-11-21, ikinci denetim + bizzat doğrulama sonrası)

> [!IMPORTANT]
> İlk teşhis taslağındaki iki yanlış, ikinci denetim + yerinde kontrollerle düzeltildi:
> - `providerRuntime/` ve `pluginCatalog.js` **zaten sökülmüş** (Test-Path False).
> - `vekil.js` **ÖLÜ DEĞİL, canlı çekirdek**: `providerAggregator.js:23` import ediyor
>   (`kaynakTara/gercekKaynakEtiketi/oynatmaAdresi`). **SİLİNMEYECEK** — v2'nin
>   çekirdek embriyosu olarak evriltilir.
>
> Asıl sapma mimarisi (kanıtlı): TEK `/api/<kod>` sözleşmesi ÜÇ bağımsız motorla
> çalıştırılıyor — Java `NativeMediaGateway`+`native-routes.json` (APK),
> Node `saglayiciKopru.js` (EXE), `cf/provider-routes.js` (Worker). Üç farklı
> header/cookie/UA filtresi + challenge çözümleme mekaniği platformdan mekaniğe
> değişiyor (EXE ghost BrowserWindow ≠ APK WebView-cookie ≠ Worker yok).

**V2'nin tek motor ilkesi:** Eklenti handler'ları **workerd-uyumlu tek JS seti**
yazılır (`cf/provider-routes.js` deseni). EXE sidecar AYNEN bu modülü import
eder (Node workerd-uyumlu importu kabul eder). APK'da Java gateway kalınlaşmaz:
`/api/<kod>` istekleri tek yere — Worker'a — iletilir; Java yalnız taşıyıcıdır
(önbellek + çevrimdışı kuyruk). Challenge çözümleme tek arayüz ardında:
`coz(url) → {html, cookies}` — birincil RELAY (Worker havuzu), ikincil
cihaz-adaptörü (EXE ghost window / APK WebView), üçüncü düz net.

## 2. Tek kaynaklı doğruluk (kök neden temizliği — revize)

- `kayit.js` **tek** kayıt defteri olur; `pluginCatalog.ALIASES`, `sourceLabels`,
  `inventory` kayıtları ondan **üretilir** (build-time kod üretimi veya tek import).
- Eski sözleşme (`embedUrls/iframe/videoUrl` alanları) kaldırılır; yeni sözleşme:
  `{sources:[{url,kind,m3u8,mp4,dil,kalite,sinif,kodAdi}], trace}` + zorunlu
  fixture-test'i. `iframe` alanı tip düzeyinde yasak (mevcut kural zaten).
- Silinecekler: `vekil.js` + `cekirdekler/vekilCekirdek.js` + `cekirdekler/uyum.js`
  + `alanlar.js` + `kodCozler.js` (yararlı regex birikimi ilgili eklentiye taşınır),
  `providerAggregator` legacy `SITE_SURUCULERI` dalı, `inventory` çakışan id'ler,
  `services/*Scraper` delegeleri (artık gereksiz), 5 ölü proxy tabanı.
  (Hiçbiri canlı akışta çalışmıyor — denetim raporu kanıtlı.)

## 3. Fazlar (her fazın sonunda çalışan uygulama + kanıt)

| Faz | İş | Kanıt/çıktı |
|---|---|---|
| P0 | Mevcut davranışın **golden fixture**'ları: 19 eklenti × örnek sorgu, gerçek resolve çıktıları kaydedilir | `tests/fikstürler/*.json` |
| P1 | Çekirdek v2: sözleşme, tek KAYIT, tek httpFetch, agregatör v2; ilk 3 eklenti (net sınıfı: sezonlukdizi, diziyou slotu, atlas) taşınır | `node --test` + fixture eşitliği |
| P2 | **RELAY altyapısı**: CF Worker'da eklenti-çalıştırıcı + oturum havuzu + `resolve` ucu (Vercel API'ye ek, mevcut `[...all].js` yönlendiricisine takılır). hdfc + filmmakinesi + dizibal buradan | Worker deploy + `curl` kanıtı: 403 sitelerden `sources[]` |
| P3 | Kalan 16 eklenti taşınır; legacy yollar silinir (P0 fixture'ları eşitlik kapısı) | diff'te silme sayısı > ekleme; testler yeşil |
| P4 | Stream-proxy birleştirme: `httpProxy`+`mediaProxy` tek imzalı-sid uygulaması; Vercel ucu + sidecar aynı sözleşme | APK+EXE'de aynı epizod aynı segment URL deseni |
| P5 | Çapraz-platform determinizm harnesi: aynı eklenti kodu Node + CDP(exe) + adb(apk) üçünde çalışır, `sources[]` hash'leri karşılaştırılır; CI kapısı | `cihaz-sweep` çıktısı + CI job |

## 4. Site seçim matrisi (ilk sürüm, telemetriyle güncellenir)

- **NET (direkt, güvenilir)**: sezonlukdizi.cc ailesi, diziyou slotu, atlas
  mecrası, anizium, animecix, belgesel (perseus), sinemacc
- **NET (kararsız, düşük skor)**: dizibox.live (520 gözlemi)
- **RELAY (CF korumalı — Dizisol tarzı worker havuzu)**: hdfilmcehennemi ailesi,
  filmmakinesi ailesi, dizibal.org
- **ELENEN**: iframe-only veya 4xx-yayın veren hiçbir kaynak (mevcut katı kural).

## 5. Riskler ve karar noktaları

1. **cf_clearance IP+UA bağları**: worker başına yapışkan oturum + cron re-solve;
   tutmazsa headless solve fallback (P2'de ölçülür, Dizisol'un `ipBinding` +
   proof deseni de aynı soruna işaret).
2. **Ücret/altyapı**: Cloudflare Workers ücretsiz kotası relay için yeterli
   başlangıç; Vercel API mevcut. Yeni servis gerekmez.
3. **Sır güvenliği**: worker secret'ları mevcut rotate+kayıt kurallarına tabi;
   `gizli-tara.mjs` kapısı P2'de worker kaynaklarına da genişletilir.
4. **Kod adı kuralı** korunur: upstream adları yalnız sunucu tarafında;
   istemci kodunda Dizisol'daki gibi kod adları dolaşır.
5. **Süreç**: her faz ayrı commit + fixture kanıtı; P3 silme fazı senin
   "SİLİNENLER geri getirme" listenle çapraz kontrol edilir.

## 6. Onay soruları
1. Mimari yön onaylanıyor mu? (istemcide sözleşme, fark sunucuda)
2. RELAY için Cloudflare Worker deploy'u (mevcut `cf/` alanı üzerinden) serbest mi?
3. P3'teki legacy silme listesi (vekil zinciri + legacy yollar) onaylı mı?
4. Sıra onayı: P0→P5 sırayla mı, yoksa P2 (403 siteler) önce mi?
