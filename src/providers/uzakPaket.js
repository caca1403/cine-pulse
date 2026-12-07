/* ==========================================================================
   CinePulse — Uzak Manifest OTA (Zero-Rebuild Sağlayıcı & Alan Adı Paketi)
   --------------------------------------------------------------------------
   Uygulamayı (APK/EXE) yeniden derlemeden güncel alan adlarını ve SHA-256
   bütünlük doğrulamalı uzak Nuvio-JS / dinamik sağlayıcı modüllerini yükler:
     1) Öncelik: GitHub Raw manifest (`UZAK_PAKET_URL`)
     2) Yedek 1: Yerel paket manifesti (`YEREL_PAKET_URL` = `/uzak-paket/manifest.json`)
     3) Yedek 2: `localStorage` / bellek içindeki son çalışan doğrulanmış paket
        (ağ hatası veya SHA-256 uyuşmazlığında otomatik geri dönüş / rollback).
   ========================================================================== */

export const UZAK_PAKET_URL = 'https://raw.githubusercontent.com/caca1403/cine-pulse/main/public/uzak-paket/manifest.json';
export const YEREL_PAKET_URL = '/uzak-paket/manifest.json';
export const LS_PAKET_ANAHTAR = 'cp_uzak_paket_v1';
export const PAKET_OMUR_MS = 6 * 60 * 60 * 1000; // 6 saat
export const OTA_COOLDOWN_MS = 5 * 60 * 1000; // 5 dakika

function yerelPaketAdresi(yerelUrl) {
  if (yerelUrl !== YEREL_PAKET_URL) return yerelUrl;
  try {
    if (typeof document !== 'undefined' && document.baseURI && /^file:/i.test(document.baseURI)) {
      return new URL('uzak-paket/manifest.json', document.baseURI).href;
    }
  } catch (_) {}
  return yerelUrl;
}

let bellekSonIyiPaket = null;
let _otaUcus = null;
let _sonOtaDenemeAt = 0;
let sonYuklemeDurumu = {
  kaynak: 'yok',
  yuklendiAt: 0,
  hata: '',
  tohumlanan: 0,
  alanSayisi: 0,
};

/** Nesneyi deterministik anahtar sırasıyla JSON dizesine çevirir (SHA-256 için). */
export function kanonikJson(deger) {
  if (deger === null || typeof deger !== 'object') return JSON.stringify(deger);
  if (Array.isArray(deger)) return `[${deger.map((x) => kanonikJson(x)).join(',')}]`;
  const anahtarlar = Object.keys(deger).sort();
  return `{${anahtarlar.map((k) => `${JSON.stringify(k)}:${kanonikJson(deger[k])}`).join(',')}}`;
}

/** Verilen UTF-8 metnin küçük harfli 64-karakter SHA-256 özetini döner. */
export async function sha256Hex(metin) {
  const veri = new TextEncoder().encode(String(metin ?? ''));
  const subtle = globalThis?.crypto?.subtle;
  if (subtle && typeof subtle.digest === 'function') {
    const ozet = await subtle.digest('SHA-256', veri);
    return Array.from(new Uint8Array(ozet))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(veri).digest('hex');
}

/** Manifest şemasını ve `domainsSha256` bütünlüğünü doğrular. */
export async function manifestDogrula(manifest) {
  if (!manifest || typeof manifest !== 'object') {
    return { ok: false, neden: 'gecersiz-nesne' };
  }
  if (manifest.schemaVersion !== 1) {
    return { ok: false, neden: 'desteklenmeyen-sema' };
  }
  if (!manifest.domains || typeof manifest.domains !== 'object' || Array.isArray(manifest.domains)) {
    return { ok: false, neden: 'domains-eksik' };
  }
  if (!Array.isArray(manifest.providers)) {
    return { ok: false, neden: 'providers-eksik' };
  }
  const beklenen = String(manifest.domainsSha256 || '').trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(beklenen)) {
    return { ok: false, neden: 'domains-hash-eksik' };
  }
  const hesaplanan = await sha256Hex(kanonikJson(manifest.domains));
  if (hesaplanan !== beklenen) {
    return { ok: false, neden: 'domains-hash-uyusmazligi', beklenen, hesaplanan };
  }
  for (const p of manifest.providers) {
    if (!p || typeof p !== 'object' || !p.id || !p.filename || !/^[a-f0-9]{64}$/i.test(String(p.sha256 || ''))) {
      return { ok: false, neden: `saglayici-gecersiz:${p?.id || '?'}` };
    }
  }
  return { ok: true };
}

/** `localStorage` veya bellekteki son doğrulanmış paketi okur. */
export function kayitliPaketiOku() {
  try {
    if (typeof localStorage !== 'undefined') {
      const ham = localStorage.getItem(LS_PAKET_ANAHTAR);
      if (ham) {
        const j = JSON.parse(ham);
        if (j?.manifest && typeof j.manifest === 'object') {
          return { manifest: j.manifest, t: Number(j.t || 0), kaynak: j.kaynak || 'onbellek' };
        }
      }
    }
  } catch (_) {}
  if (bellekSonIyiPaket) return bellekSonIyiPaket;
  return null;
}

/** Doğrulanmış paketi diske ve belleğe kaydeder (rollback noktası). */
export function paketiKaydet(manifest, kaynak = 'uzak') {
  const kayit = { manifest, t: Date.now(), kaynak };
  bellekSonIyiPaket = kayit;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LS_PAKET_ANAHTAR, JSON.stringify(kayit));
    }
  } catch (_) {}
  return kayit;
}

/** Uzak manifestteki `providers[]` listesini `nuvioMotoru` / `eklentiServisi` depo biçimine çevirir. */
export function uzakSaglayiciKayitlari(manifest, tabanUrl = '') {
  const kok = String(tabanUrl || manifest?.providerBaseUrl || '/nuvio-builtin').replace(/\/+$/, '');
  const liste = Array.isArray(manifest?.providers) ? manifest.providers : [];
  return {
    ad: 'Uzak OTA',
    aile: 'nuvio-depo',
    url: kok,
    scrapers: liste
      .filter((p) => p && p.enabled !== false && p.filename)
      .map((p) => ({
        ad: p.name || p.id,
        id: p.id,
        filename: p.filename,
        sha256: p.sha256,
        supportedTypes: Array.isArray(p.supportedTypes) && p.supportedTypes.length ? p.supportedTypes : ['movie', 'tv'],
        contentLanguage: Array.isArray(p.contentLanguage) ? p.contentLanguage : ['tr'],
        enabled: true,
      })),
  };
}

/**
 * Doğrulanmış manifestteki uzak Nuvio-JS sağlayıcı kodlarını indirir, her biri
 * için SHA-256 doğrulaması yapar ve yalnızca bütünlüğü geçenleri `motor.kodTohumla`
 * ile tohumlar. Hash uyuşmazsa o modül sessizce reddedilir (zehirleme koruması).
 */
export async function uzakSaglayicilariTohumla(manifest, { fetchFn = null, motor = null, tabanUrl = '' } = {}) {
  const f = fetchFn || (typeof fetch === 'function' ? fetch : null);
  if (!f || !motor || typeof motor.kodTohumla !== 'function' || !Array.isArray(manifest?.providers)) {
    return { tohumlanan: 0, reddedilen: [] };
  }
  const kok = String(tabanUrl || manifest.providerBaseUrl || '/nuvio-builtin').replace(/\/+$/, '');
  let tohumlanan = 0;
  const reddedilen = [];

  await Promise.all(manifest.providers.map(async (p) => {
    if (!p || p.enabled === false || !p.filename || !p.sha256) return;
    const url = /^https?:\/\//i.test(p.filename) ? p.filename : `${kok}/${String(p.filename).replace(/^\/+/, '')}`;
    try {
      const r = await f(url, { signal: AbortSignal.timeout?.(9000) });
      if (!r || !r.ok) {
        reddedilen.push({ id: p.id, neden: `http-${r?.status || 0}` });
        return;
      }
      const kod = await r.text();
      const gercekHash = await sha256Hex(kod);
      if (gercekHash !== String(p.sha256).toLowerCase()) {
        reddedilen.push({ id: p.id, neden: 'sha256-uyusmazligi' });
        return;
      }
      motor.kodTohumla(url, kod);
      tohumlanan += 1;
    } catch (e) {
      reddedilen.push({ id: p.id, neden: e?.message || 'ag-hatasi' });
    }
  }));

  return { tohumlanan, reddedilen };
}

/**
 * Uzak manifest OTA akışını çalıştırır:
 *  1) Önbellek tazeyse (`zorla !== true`) önbellekten döner.
 *  2) Önce `UZAK_PAKET_URL`, olmazsa `YEREL_PAKET_URL` denenir ve SHA-256 doğrulanır.
 *  3) Her ikisi de başarısızsa veya bozuksa son çalışan doğrulanmış pakete (rollback) dönülür.
 *  4) Geçerli manifestteki `domains` bilgisi `onAlanGuncelle(kod, bilgi)` kancasına aktarılır
 *     ve `motor` verilmişse SHA-256 doğrulamalı sağlayıcı JS'leri tohumlanır.
 */
export async function uzakPaketiYukle({
  fetchFn = null,
  motor = null,
  zorla = false,
  uzakUrl = UZAK_PAKET_URL,
  yerelUrl = YEREL_PAKET_URL,
  onAlanGuncelle = null,
} = {}) {
  const onbellek = kayitliPaketiOku();
  if (!zorla && onbellek && (Date.now() - onbellek.t) < PAKET_OMUR_MS) {
    const dogrula = await manifestDogrula(onbellek.manifest);
    if (dogrula.ok) {
      let alanSayisi = 0;
      if (typeof onAlanGuncelle === 'function') {
        for (const [kod, bilgi] of Object.entries(onbellek.manifest.domains)) {
          onAlanGuncelle(kod, bilgi);
          alanSayisi += 1;
        }
      }
      const tohum = motor ? await uzakSaglayicilariTohumla(onbellek.manifest, { fetchFn, motor }) : { tohumlanan: 0, reddedilen: [] };
      sonYuklemeDurumu = { kaynak: 'onbellek', yuklendiAt: Date.now(), hata: '', tohumlanan: tohum.tohumlanan, alanSayisi };
      return { ok: true, kaynak: 'onbellek', manifest: onbellek.manifest, ...tohum, alanSayisi };
    }
  }

  const f = fetchFn || (typeof fetch === 'function' ? fetch : null);
  let secilenManifest = null;
  let secilenKaynak = '';
  let sonHata = '';

  if (f) {
    const yerel = yerelPaketAdresi(yerelUrl);
    for (const [kaynak, url] of [['uzak', uzakUrl], ['yerel', yerel]]) {
      if (!url) continue;
      try {
        const r = await f(url, { signal: AbortSignal.timeout?.(8000) });
        if (!r || !r.ok) {
          sonHata = `${kaynak}-http-${r?.status || 0}`;
          continue;
        }
        const j = await r.json();
        const kontrol = await manifestDogrula(j);
        if (!kontrol.ok) {
          sonHata = `${kaynak}-${kontrol.neden}`;
          continue;
        }
        secilenManifest = j;
        secilenKaynak = kaynak;
        paketiKaydet(j, kaynak);
        break;
      } catch (e) {
        sonHata = `${kaynak}-${e?.message || 'hata'}`;
      }
    }
  }

  // Rollback: uzak ve yerel başarısızsa son çalışan doğrulanmış pakete dön.
  if (!secilenManifest && onbellek) {
    const kontrol = await manifestDogrula(onbellek.manifest);
    if (kontrol.ok) {
      secilenManifest = onbellek.manifest;
      secilenKaynak = 'rollback';
    }
  }

  if (!secilenManifest) {
    sonYuklemeDurumu = { kaynak: 'yok', yuklendiAt: Date.now(), hata: sonHata || 'manifest-yok', tohumlanan: 0, alanSayisi: 0 };
    return { ok: false, kaynak: 'yok', hata: sonYuklemeDurumu.hata, manifest: null, tohumlanan: 0, reddedilen: [], alanSayisi: 0 };
  }

  let alanSayisi = 0;
  if (typeof onAlanGuncelle === 'function') {
    for (const [kod, bilgi] of Object.entries(secilenManifest.domains)) {
      onAlanGuncelle(kod, bilgi);
      alanSayisi += 1;
    }
  }
  const tohum = motor ? await uzakSaglayicilariTohumla(secilenManifest, { fetchFn: f, motor }) : { tohumlanan: 0, reddedilen: [] };
  sonYuklemeDurumu = {
    kaynak: secilenKaynak,
    yuklendiAt: Date.now(),
    hata: secilenKaynak === 'rollback' ? sonHata : '',
    tohumlanan: tohum.tohumlanan,
    alanSayisi,
  };
  return {
    ok: true,
    kaynak: secilenKaynak,
    manifest: secilenManifest,
    ...tohum,
    alanSayisi,
    ...(secilenKaynak === 'rollback' ? { uyari: sonHata } : {}),
  };
}

export async function otaPaketiGerektigindeYenile({ minAralikMs = OTA_COOLDOWN_MS, ...opts } = {}) {
  const simdi = Date.now();
  if (_otaUcus) return _otaUcus;
  if (_sonOtaDenemeAt && (simdi - _sonOtaDenemeAt) < minAralikMs) {
    return { ok: true, kaynak: 'cooldown', atlandi: true };
  }
  _sonOtaDenemeAt = simdi;
  _otaUcus = uzakPaketiYukle(opts).finally(() => { _otaUcus = null; });
  return _otaUcus;
}

export function paketDurumu() {
  return { ...sonYuklemeDurumu };
}

export function uzakPaketSifirla() {
  bellekSonIyiPaket = null;
  _otaUcus = null;
  _sonOtaDenemeAt = 0;
  sonYuklemeDurumu = { kaynak: 'yok', yuklendiAt: 0, hata: '', tohumlanan: 0, alanSayisi: 0 };
  try {
    if (typeof localStorage !== 'undefined') localStorage.removeItem(LS_PAKET_ANAHTAR);
  } catch (_) {}
}
