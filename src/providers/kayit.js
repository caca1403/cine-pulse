/* ==========================================================================
   CinePulse — Element Sağlayıcı Kaydı (Temizlendi)
   --------------------------------------------------------------------------
   Eski site kazıyıcı çekirdekleri kaldırıldı; yalnızca `evrenselDublaj.js`
   (`hdfilmcehennemi.nl`) ve `kisaDizi` kaynakları aktiftir.
   Bu modül ve yardımcıları geriye dönük uyumluluk için boş `KAYIT` haritasıyla
   korunur.
   ========================================================================== */

/** kahraman kodu -> kayit (eski kazıyıcılar kaldırıldı) */
export const KAYIT = new Map([]);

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
