/* ==========================================================================
   CinePulse — 23 Element Sağlayıcı Kaydı
   --------------------------------------------------------------------------
   Element kodu → { onek, dosya, yukle, turler, durum, tavaniMs, kimlik }
     kodAdı : arayüzde görünen tek anonim isim; gerçek site adı asla sızmaz
     onek   : kaynak id öneki (`sp_<element>_`)
     dosya  : ./cekirdekler/<element>.js
     turler : ['movie'] | ['tv'] | ['movie', 'tv']
     durum  : 'canli' | 'kapali' | 'bilinmiyor'
     kimlik : 'tmdb' → vekil ilk denemede sayısal TMDB numarasını verir
   Gerçek yayın alan adları `src/providers/alanlar.js` içinde tutulur.
   ========================================================================== */

/** kahraman kodu -> kayit */
export const KAYIT = new Map([
  // Zinc (2026-12-01): psrectv — sıfır CF/CAPTCHA imzalı JSON API (çizgi dizi + dizi + film, Dublaj & Altyazı HLS).
  ['Zinc', { onek: 'sp_zinc_', dosya: 'zinc.js', yukle: () => import('./cekirdekler/zinc.js'), turler: ['tv', 'movie'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Neon (2026-11-26): film + dizi Çift Ses Türkçe Dublaj + Altyazı (2026-12-07: dizifilmizle.to ISP/SSL engelli -> kapali).
  ['Neon', { onek: 'sp_neon_', dosya: 'neon.js', yukle: () => import('./cekirdekler/neon.js'), turler: ['movie', 'tv'], durum: 'kapali', tavaniMs: 45000, kimlik: 'tmdb', tier: 1 }],
  // Iron (2026-11-30): filmekseni.pro — film + dizi Türkçe Altyazı doğrudan HLS + VTT çekirdeği.
  ['Iron', { onek: 'sp_iron_', dosya: 'iron.js', yukle: () => import('./cekirdekler/iron.js'), turler: ['movie', 'tv'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Silicon (2026-11-26): film + dizi çok sesli Türkçe Dublaj + VTT (düz HTTP, doğrudan m3u8).
  ['Silicon', { onek: 'sp_silicon_', dosya: 'silicon.js', yukle: () => import('./cekirdekler/silicon.js'), turler: ['movie', 'tv'], durum: 'canli', tavaniMs: 35000, kimlik: 'tmdb', tier: 1 }],
  // Titanium (2026-11-29): hdfilmcehennemi2.biz — sıfır CAPTCHA doğrudan HLS film + dizi çekirdeği.
  ['Titanium', { onek: 'sp_titanium_', dosya: 'titanium.js', yukle: () => import('./cekirdekler/titanium.js'), turler: ['movie', 'tv'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Vanadium (2026-12-03): hdfilmcehennemi.land — sıfır CF film + dizi Çift Ses Türkçe Dublaj + VTT HLS çekirdeği.
  ['Vanadium', { onek: 'sp_vanadium_', dosya: 'vanadium.js', yukle: () => import('./cekirdekler/vanadium.js'), turler: ['movie', 'tv'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Gallium (2026-12-03): diziroom.com — sıfır CF film + dizi Çift Ses Türkçe Dublaj + VTT HLS çekirdeği.
  ['Gallium', { onek: 'sp_gallium_', dosya: 'gallium.js', yukle: () => import('./cekirdekler/gallium.js'), turler: ['movie', 'tv'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Germanium (2026-12-03): ha.vixolity.com (VidMody) — doğrudan IMDb çoklu-ses TR/EN HLS + VTT çekirdeği.
  ['Germanium', { onek: 'sp_germanium_', dosya: 'germanium.js', yukle: () => import('./cekirdekler/germanium.js'), turler: ['movie', 'tv'], durum: 'canli', tavaniMs: 35000, kimlik: 'tmdb', tier: 1 }],
  // Arsenic (2026-12-03): vixsrc.to (VixSrc) — TMDB tabanlı çoklu-ses + TR altyazılı doğrudan HLS çekirdeği.
  ['Arsenic', { onek: 'sp_arsenic_', dosya: 'arsenic.js', yukle: () => import('./cekirdekler/arsenic.js'), turler: ['movie', 'tv'], durum: 'canli', tavaniMs: 35000, kimlik: 'tmdb', tier: 1 }],
  // Rubidium (2026-12-03): açık topluluk GitHub M3U/VOD listeleri (2026-12-07: 6MB indirme zaman aşımı + Germanium tekrarı -> kapali).
  ['Rubidium', { onek: 'sp_rubidium_', dosya: 'rubidium.js', yukle: () => import('./cekirdekler/rubidium.js'), turler: ['movie', 'tv'], durum: 'kapali', tavaniMs: 35000, kimlik: 'tmdb', tier: 1 }],
  // Strontium (2026-12-03): filmmodu.cafe — sıfır CF film + dizi Çift Ses HLS + VTT çekirdeği.
  ['Strontium', { onek: 'sp_strontium_', dosya: 'strontium.js', yukle: () => import('./cekirdekler/strontium.js'), turler: ['movie', 'tv'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Yttrium (2026-12-03): ddizimom.biz — sıfır CF dizi HLS + VTT çekirdeği.
  ['Yttrium', { onek: 'sp_yttrium_', dosya: 'yttrium.js', yukle: () => import('./cekirdekler/yttrium.js'), turler: ['tv'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Palladium (2026-12-03): hdfilmdelisi1..4.com — numaralı alan rotasyonlu Çift Ses HLS çekirdeği.
  ['Palladium', { onek: 'sp_palladium_', dosya: 'palladium.js', yukle: () => import('./cekirdekler/palladium.js'), turler: ['movie', 'tv'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Zirconium (2026-12-03): sinemacc.com — 4K/1080p Türkçe Dublaj film HLS çekirdeği.
  ['Zirconium', { onek: 'sp_zirconium_', dosya: 'zirconium.js', yukle: () => import('./cekirdekler/zirconium.js'), turler: ['movie'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Rhodium (2026-12-03): ddizi.tel — yerli dizi doğrudan MP4/HLS çekirdeği.
  ['Rhodium', { onek: 'sp_rhodium_', dosya: 'rhodium.js', yukle: () => import('./cekirdekler/rhodium.js'), turler: ['tv'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Rhodium2 (2026-12-03): belgeselx.com + dmax.com.tr + tlctv.com.tr — birleşik Türkçe belgesel çekirdeği.
  ['Rhodium2', { onek: 'sp_rhodium2_', dosya: 'rhodium2.js', yukle: () => import('./cekirdekler/rhodium2.js'), turler: ['movie', 'tv', 'documentary'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Molybdenum (2026-12-03): api.sonanime.com — saf JSON API Türkçe anime MP4 çekirdeği.
  ['Molybdenum', { onek: 'sp_molybdenum_', dosya: 'molybdenum.js', yukle: () => import('./cekirdekler/molybdenum.js'), turler: ['tv', 'movie', 'anime'], durum: 'canli', tavaniMs: 35000, kimlik: 'tmdb', tier: 1 }],
  // Ruthenium (2026-12-03): next.seicode.net — saf JSON API Türkçe anime MP4 çekirdeği.
  ['Ruthenium', { onek: 'sp_ruthenium_', dosya: 'ruthenium.js', yukle: () => import('./cekirdekler/ruthenium.js'), turler: ['tv', 'movie', 'anime'], durum: 'canli', tavaniMs: 35000, kimlik: 'tmdb', tier: 1 }],
  // Iodine (2026-12-03): jetfilmizle.eu — sıfır CF Türkçe Dublaj film HLS/MP4 çekirdeği.
  ['Iodine', { onek: 'sp_iodine_', dosya: 'iodine.js', yukle: () => import('./cekirdekler/iodine.js'), turler: ['movie'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Cesium (2026-12-03): puhutv.com — resmî kalıcı yerli dizi/film HLS çekirdeği.
  ['Cesium', { onek: 'sp_cesium_', dosya: 'cesium.js', yukle: () => import('./cekirdekler/cesium.js'), turler: ['tv', 'movie'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Potassium (2026-11-29): setfilmizle.ltd — film + dizi Çift Ses HLS + VTT (X-Cp-Sp-Seed ile taze X-Sp).
  ['Potassium', { onek: 'sp_potassium_', dosya: 'potassium.js', yukle: () => import('./cekirdekler/potassium.js'), turler: ['movie', 'tv'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Calcium (2026-11-29): webteizle.info — sıfır CAPTCHA doğrudan HLS film çekirdeği.
  ['Calcium', { onek: 'sp_calcium_', dosya: 'calcium.js', yukle: () => import('./cekirdekler/calcium.js'), turler: ['movie'], durum: 'kapali', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Scandium (2026-11-30): diziyou.love — dizi Türkçe Dublaj + Altyazı doğrudan HLS çekirdeği.
  ['Scandium', { onek: 'sp_scandium_', dosya: 'scandium.js', yukle: () => import('./cekirdekler/scandium.js'), turler: ['tv'], durum: 'kapali', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Sulfur (2026-11-26): film + dizi Türkçe Dublaj + Altyazı (düz HTTP, çoklu doğrulanmış m3u8).
  ['Sulfur', { onek: 'sp_sulfur_', dosya: 'sulfur.js', yukle: () => import('./cekirdekler/sulfur.js'), turler: ['movie', 'tv'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Nitrogen (2026-11-26): dizibal.org dizi çekirdeği (düz HTTP, doğrudan HLS + VTT).
  ['Nitrogen', { onek: 'sp_nitrogen_', dosya: 'nitrogen.js', yukle: () => import('./cekirdekler/nitrogen.js'), turler: ['tv'], durum: 'canli', tavaniMs: 45000, kimlik: 'tmdb', tier: 1 }],
  // Oxygen (2026-11-26): animecix.tv anime/film çekirdeği (düz HTTP, doğrudan MP4).
  ['Oxygen', { onek: 'sp_oxygen_', dosya: 'oxygen.js', yukle: () => import('./cekirdekler/oxygen.js'), turler: ['tv', 'movie'], durum: 'kapali', tavaniMs: 45000, kimlik: 'tmdb', tier: 1 }],
  // Manganese (2026-11-30): kultfilmler.net — film Türkçe Dublaj + Altyazı doğrudan HLS çekirdeği.
  ['Manganese', { onek: 'sp_manganese_', dosya: 'manganese.js', yukle: () => import('./cekirdekler/manganese.js'), turler: ['movie'], durum: 'kapali', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Chromium (2026-11-30): fullhdfilm.org — film Çift Ses (Dublaj + Altyazı) doğrudan HLS çekirdeği.
  ['Chromium', { onek: 'sp_chromium_', dosya: 'chromium.js', yukle: () => import('./cekirdekler/chromium.js'), turler: ['movie'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Lithium (2026-11-23): düz HTTP yüksek hızlı dizi çekirdeği (Dublaj + Altyazı).
  ['Lithium', { onek: 'sp_lithium_', dosya: 'lithium.js', yukle: () => import('./cekirdekler/lithium.js'), turler: ['tv'], durum: 'canli', tavaniMs: 30000, kimlik: 'tmdb', tier: 1 }],
  // Sodium (2026-11-26): dizi Türkçe Altyazı (düz HTTP, doğrudan m3u8).
  ['Sodium', { onek: 'sp_sodium_', dosya: 'sodium.js', yukle: () => import('./cekirdekler/sodium.js'), turler: ['tv'], durum: 'canli', tavaniMs: 35000, kimlik: 'tmdb', tier: 1 }],
  // Magnesium (2026-11-26): dizi Türkçe Dublaj (düz HTTP, doğrudan m3u8).
  ['Magnesium', { onek: 'sp_magnesium_', dosya: 'magnesium.js', yukle: () => import('./cekirdekler/magnesium.js'), turler: ['tv'], durum: 'canli', tavaniMs: 35000, kimlik: 'tmdb', tier: 1 }],
  // Nickel (2026-11-30): anizume.com — 4K Türkçe anime doğrudan HLS + VTT çekirdeği.
  ['Nickel', { onek: 'sp_nickel_', dosya: 'nickel.js', yukle: () => import('./cekirdekler/nickel.js'), turler: ['tv', 'movie', 'anime'], durum: 'kapali', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Cobalt (2026-11-30): cizgimax.online — çizgi film/animasyon Türkçe Dublaj doğrudan MP4/HLS çekirdeği.
  ['Cobalt', { onek: 'sp_cobalt_', dosya: 'cobalt.js', yukle: () => import('./cekirdekler/cobalt.js'), turler: ['tv'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Boron (2026-11-26): fullhdfilmizlesene.now film çekirdeği (Chromium/Android TLS 200, Çift Ses HLS + VTT).
  ['Boron', { onek: 'sp_boron_', dosya: 'boron.js', yukle: () => import('./cekirdekler/boron.js'), turler: ['movie'], durum: 'kapali', tavaniMs: 60000, kimlik: 'tmdb', tier: 2 }],
  // Aluminum (2026-11-26): dizi Türkçe Dublaj + Altyazı (düz HTTP, doğrudan m3u8).
  ['Aluminum', { onek: 'sp_aluminum_', dosya: 'aluminum.js', yukle: () => import('./cekirdekler/aluminum.js'), turler: ['tv'], durum: 'canli', tavaniMs: 45000, kimlik: 'tmdb', tier: 2 }],
  // Argon (2026-11-26): film + dizi Çift Ses Türkçe Dublaj + VTT (düz HTTP, doğrudan m3u8).
  ['Argon', { onek: 'sp_argon_', dosya: 'argon.js', yukle: () => import('./cekirdekler/argon.js'), turler: ['movie', 'tv'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Fluorine (2026-11-26): kısa dizi kaynakları (düz HTTP, doğrudan MP4/HLS).
  ['Fluorine', { onek: 'sp_fluorine_', dosya: 'fluorine.js', yukle: () => import('./cekirdekler/fluorine.js'), turler: ['tv'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 2 }],
  // Copper (2026-12-01): dizibak.net — çizgi dizi & dizi doğrudan HLS çekirdeği.
  ['Copper', { onek: 'sp_copper_', dosya: 'copper.js', yukle: () => import('./cekirdekler/copper.js'), turler: ['tv'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 2 }],
  // Silver (2026-12-07): minikago.com.tr + minikacocuk.com.tr — çizgi film Türkçe Dublaj doğrudan 1080p MP4 çekirdeği.
  ['Silver', { onek: 'sp_silver_', dosya: 'silver.js', yukle: () => import('./cekirdekler/silver.js'), turler: ['tv'], durum: 'canli', tavaniMs: 35000, kimlik: 'tmdb', tier: 1 }],
  // Cadmium (2026-12-07): webdramaturkey2.com + asyafanatikleri.vip — Asya dizileri doğrudan FirePlayer HLS çekirdeği.
  ['Cadmium', { onek: 'sp_cadmium_', dosya: 'cadmium.js', yukle: () => import('./cekirdekler/cadmium.js'), turler: ['tv', 'movie'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Tellurium (2026-12-07): minikago.com.tr + minikacocuk.com.tr — çocuk/çizgi film doğrudan 1080p MP4 çekirdeği.
  ['Tellurium', { onek: 'sp_tellurium_', dosya: 'tellurium.js', yukle: () => import('./cekirdekler/tellurium.js'), turler: ['tv', 'movie'], durum: 'canli', tavaniMs: 35000, kimlik: 'tmdb', tier: 1 }],
  // Lanthanum (2026-12-07): webdramaturkey2.com + asyafanatikleri.vip — Kore/Asya dizileri & filmleri FirePlayer HLS çekirdeği.
  ['Lanthanum', { onek: 'sp_lanthanum_', dosya: 'lanthanum.js', yukle: () => import('./cekirdekler/lanthanum.js'), turler: ['tv', 'movie'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Cerium (2026-12-07): shortdizipal.com + dramaplus.tv — kısa dikey drama MP4/HLS çekirdeği.
  ['Cerium', { onek: 'sp_cerium_', dosya: 'cerium.js', yukle: () => import('./cekirdekler/cerium.js'), turler: ['tv'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 2 }],
  // Praseodymium (2026-12-07): ddizibox.org + dizi89.life — niş/klasik dizi & film çoklu-ses HLS çekirdeği.
  ['Praseodymium', { onek: 'sp_praseodymium_', dosya: 'praseodymium.js', yukle: () => import('./cekirdekler/praseodymium.js'), turler: ['tv', 'movie'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Neodymium (2026-12-07): siyahfilmizle.vip — niş/klasik film VidMoly Çift Ses HLS çekirdeği.
  ['Neodymium', { onek: 'sp_neodymium_', dosya: 'neodymium.js', yukle: () => import('./cekirdekler/neodymium.js'), turler: ['movie'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
  // Promethium (2026-12-07): dizilab.cc — yabancı dizi Çift Ses Türkçe Dublaj + Altyazı HLS çekirdeği.
  ['Promethium', { onek: 'sp_promethium_', dosya: 'promethium.js', yukle: () => import('./cekirdekler/promethium.js'), turler: ['tv'], durum: 'canli', tavaniMs: 40000, kimlik: 'tmdb', tier: 1 }],
]);

/** Arayüz etiketi üretmek için. */
export function kodAdi(id) {
  return KAYIT.get(id) ? id : null;
}

/* BOZUK KAYIT KAPISI (ölçüm raporu D, 2026-10-29; kullanıcı: "sağlayıcılar
   sessizce düşüyor"). Elle düzenlemede zorunlu alanı yitiren bir kayıt
   (onek/dosya/yukle/turler) vekilde 'cekirdek-yok' ya da yükleme hatasıyla
   SESSİZCE eleniyordu — "bozuk/kaybolmuş kaydın taramaya yansımaması"nın en
   sık kökü buydu (kalıcı sicil de bir kez 'canlı'lenen kaydı temelli öne
   taşıdığı için düşüş hiç fark edilmiyordu). Açılışta her kayıt sözleşmeye
   karşı denetlenir; kusurlu varsa adıyla uyarılır. Davranış birebir korunur:
   hiçbir kayıt kaldırılmaz, sıralama/durum aynı; bütünlük testleri
   (tests/kahraman-kaynaklari.test.mjs) bu sözleşmeyi zaten kilitliyor. */
for (const [ad, k] of KAYIT) {
  const kusur = [];
  if (typeof k?.onek !== 'string' || !/^sp_[a-z0-9_]+$/.test(k.onek)) kusur.push('onek');
  if (typeof k?.dosya !== 'string' || !k.dosya.endsWith('.js')) kusur.push('dosya');
  if (typeof k?.yukle !== 'function') kusur.push('yukle');
  if (!Array.isArray(k?.turler) || !k.turler.length) kusur.push('turler');
  if (!['canli', 'kapali', 'bilinmiyor'].includes(k?.durum)) kusur.push('durum');
  if (kusur.length) console.warn(`[kayit] bozuk kayıt ${ad}: kusurlu alanlar ${kusur.join(', ')} — vekil bu sağlayıcıyı sessizce düşürür, kayit.js onarılmalı`);
}

/** Bu kayıt verilen türü destekliyor mu? (series, tv ile aynı havuz)
 *
 *  ÖLÇÜLEN HATA (2026-10-16): uygulama anime açılışında `tur:'anime'`
 *  gönderiyor, kayıt tablosunda 'anime' türü HİÇ yoktu → sağlayıcı listesi
 *  boş → tarama hiç başlamadan "kaynak bulunamadı" (kullanıcı: "sanki hiç
 *  taramıyor gibi"). Animeler sağlayıcılarda dizi gibi davranır; 'anime'
 *  artık tv havuzunu kapsar, anime etiketli çekirdekler sıralamada öne alınır.
 *  Çizgi film/çocuk içerikleri de aynı havuzdan yararlanır. */
export function turDestekler(kayit, tur) {
  if (!kayit?.turler?.length) return false;
  const t = String(tur || '').toLowerCase();
  if (kayit.turler.includes(t)) return true;
  if (t === 'series' || t === 'anime' || t === 'animeseries') return kayit.turler.includes('tv');
  if (t === 'cizgifilm' || t === 'cartoon' || t === 'animation' || t === 'kids') {
    return kayit.turler.includes('tv') || kayit.turler.includes('movie');
  }
  return false;
}

/* İsteğe bağlı tek-kaynak hata ayıklama bayrağı (`null` → tüm canlı kayıtlar aktif). */
const YALNIZ_KAYNAK = null;
/** Testler ve arayüz bu bayrağı okur: null değilse tek kaynak modu aktif. */
export const TEK_KAYNAK_MODU = YALNIZ_KAYNAK;
if (YALNIZ_KAYNAK) {
  for (const [ad, k] of KAYIT) if (ad !== YALNIZ_KAYNAK && k.durum !== 'kapali') k.durum = 'kapali';
}

/** Canlı ölçümde doğrulanmış KAPALI kayıtlar (taramaya girmez). */
export const KAPALI = new Set(
  [...KAYIT.entries()].filter(([, k]) => k.durum === 'kapali').map(([ad]) => ad)
);

/** Ölçüm sonucu yaz: 'canli' | 'kapali' | 'bilinmiyor' */
export function durumAyarla(id, durum) {
  const k = KAYIT.get(id);
  if (!k) return false;
  if (durum === 'kapali') KAPALI.add(id); else KAPALI.delete(id);
  k.durum = durum;
  return true;
}

/** Ölçüm raporu: kaç kayıt canlı / kapalı / ölçülmemiş. */
export function durumOzeti() {
  const degerler = [...KAYIT.values()];
  return {
    toplam: degerler.length,
    canli: degerler.filter(k => k.durum === 'canli').length,
    kapali: degerler.filter(k => k.durum === 'kapali').length,
    bilinmiyor: degerler.filter(k => k.durum === 'bilinmiyor').length,
  };
}

/** Kayıtları türe göre süz (deterministik sıra: kahraman kodu).
 *  KAPALI kayıtlar listede çıkmaz. */
export function kayitlar(tur) {
  return [...KAYIT.entries()]
    .filter(([ad, k]) => turDestekler(k, tur) && !KAPALI.has(ad))
    .sort((a, b) => a[0].localeCompare(b, 'en'));
}
