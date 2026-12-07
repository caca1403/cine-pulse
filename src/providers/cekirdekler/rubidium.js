/* ==========================================================================
   CinePulse — "Rubidium" çekirdeği (Topluluk Bakımlı Açık GitHub M3U/VOD)
   --------------------------------------------------------------------------
   0-iframe, 0-crack kuralı: yalnızca GitHub'da herkesçe açık tutulan topluluk
   M3U VOD listelerini (mooncrown04/m3u birlesik.m3u + nuviotr dizi.m3u) TTL
   önbellekli olarak çeker, IMDb/başlık/yıl/sezon-bölüm ile eşleştirir ve
   canlı HTTP 200/206 doğrulamasından geçen oynatılabilir akışları döndürür.
   ========================================================================== */

import {
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugPuani,
  yilUyar,
  kaliteEtiket,
  m3u8AudioSatiriTrMi,
} from '../ortakCekirdek.js';

const AD = 'Rubidium';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const ONBELLEK_TTL_MS = 30 * 60 * 1000;

export const M3U_KAYNAKLARI = Object.freeze([
  {
    ad: 'birlesik-vod',
    url: 'https://raw.githubusercontent.com/mooncrown04/m3u/refs/heads/main/birlesik.m3u',
    tur: 'all',
  },
  {
    ad: 'nuviotr-dizi',
    url: 'https://raw.githubusercontent.com/mooncrown04/nuviotr/main/providers/M3U/Liste/dizi.m3u',
    tur: 'tv',
  },
]);

let onbellek = null; // { t, kayitlar, imdbIndex }
let ucusta = null;

export function m3uOnbelleginiTemizle() {
  onbellek = null;
  ucusta = null;
}

function zamanAsimi(ms) {
  try {
    return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(ms)
      : undefined;
  } catch (_) {
    return undefined;
  }
}

function baslikTemizle(ham) {
  return String(ham || '')
    .replace(/\[\d{2}\.\d{2}\.\d{4}(?:\s+\d{2}:\d{2})?\]/g, ' ')
    .replace(/[🌟⚡✨🎬📺🔥]/g, ' ')
    .replace(/\b\d+\.\d+-/g, ' ')
    .replace(/\bS\d{1,2}\s*E\d{1,3}\b/gi, ' ')
    .replace(/\b\d{1,2}\s*\.\s*sezon\s*\d{1,3}\s*\.\s*b[oö]l[uü]m\b/gi, ' ')
    .replace(/(?:^|\s)(?:t[uü]rk[cç]e\s+)?(?:dublaj|altyaz[ıi](?:l[ıi])?)(?=\s|$)/gi, ' ')
    .replace(/\(\s*(?:19|20)\d{2}\s*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sezonBolumCikar(metin) {
  const s = String(metin || '');
  const m1 = s.match(/\bS(\d{1,2})\s*E(\d{1,3})\b/i);
  if (m1) return { sezon: Number(m1[1]), bolum: Number(m1[2]) };
  const m2 = s.match(/\b(\d{1,2})\s*\.\s*sezon\s*(\d{1,3})\s*\.\s*b[oö]l[uü]m\b/i);
  if (m2) return { sezon: Number(m2[1]), bolum: Number(m2[2]) };
  return null;
}

/**
 * M3U metnini hızlı ve bellek-dostu biçimde ayrıştırır.
 * @param {string} metin
 * @returns {Array<object>}
 */
export function m3uAyristir(metin) {
  const satirlar = String(metin || '').split(/\r?\n/);
  const kayitlar = [];
  let sonMeta = null;

  for (let i = 0; i < satirlar.length; i++) {
    const satir = satirlar[i].trim();
    if (!satir) continue;

    if (satir.startsWith('#EXTINF:')) {
      const virgul = satir.lastIndexOf(',');
      const metaKismi = virgul >= 0 ? satir.slice(8, virgul) : satir.slice(8);
      const hamBaslik = virgul >= 0 ? satir.slice(virgul + 1).trim() : '';
      const dilAttr = (metaKismi.match(/tvg-language=["']([^"']*)["']/i) || [])[1] || '';
      const grup = (metaKismi.match(/group-title=["']([^"']*)["']/i) || [])[1] || '';
      const logo = (metaKismi.match(/tvg-logo=["']([^"']*)["']/i) || [])[1] || '';
      const yilM = hamBaslik.match(/\b((?:19|20)\d{2})\b/);
      const sb = sezonBolumCikar(hamBaslik);
      sonMeta = {
        hamBaslik,
        baslik: baslikTemizle(hamBaslik),
        dilAttr,
        grup,
        logo,
        yil: yilM ? Number(yilM[1]) : null,
        sezon: sb ? sb.sezon : null,
        bolum: sb ? sb.bolum : null,
      };
      continue;
    }

    if (satir.startsWith('#')) continue;
    if (!/^https?:\/\//i.test(satir)) {
      sonMeta = null;
      continue;
    }

    const meta = sonMeta || {
      hamBaslik: satir,
      baslik: '',
      dilAttr: '',
      grup: '',
      logo: '',
      yil: null,
      sezon: null,
      bolum: null,
    };
    sonMeta = null;

    const imdbM = satir.match(/\/(tt\d{6,9})(?:\/|$)/i)
      || meta.hamBaslik.match(/\b(tt\d{6,9})\b/i);
    const imdbId = imdbM ? imdbM[1].toLowerCase() : '';

    kayitlar.push({
      ...meta,
      url: satir,
      imdbId,
    });
  }

  return kayitlar;
}

async function listeleriYukle(fetchFn = globalThis.fetch, kaynaklar = M3U_KAYNAKLARI) {
  const simdi = Date.now();
  if (onbellek && simdi - onbellek.t < ONBELLEK_TTL_MS) {
    return onbellek;
  }
  if (ucusta) return ucusta;

  ucusta = (async () => {
    try {
      const sonuclar = await Promise.allSettled(
        kaynaklar.map(async (k) => {
          const r = await fetchFn(k.url, {
            headers: { 'User-Agent': UA },
            signal: zamanAsimi(12000),
          });
          if (!r || !r.ok) return [];
          const txt = await r.text();
          return m3uAyristir(txt).map((item) => ({ ...item, kaynak: k.ad, kaynakTur: k.tur }));
        }),
      );

      const kayitlar = [];
      const imdbIndex = new Map();
      const gorulenUrl = new Set();

      for (const s of sonuclar) {
        if (s.status !== 'fulfilled' || !Array.isArray(s.value)) continue;
        for (const item of s.value) {
          if (!item.url || gorulenUrl.has(item.url)) continue;
          gorulenUrl.add(item.url);
          kayitlar.push(item);
          if (item.imdbId) {
            if (!imdbIndex.has(item.imdbId)) imdbIndex.set(item.imdbId, []);
            imdbIndex.get(item.imdbId).push(item);
          }
        }
      }

      const paket = { t: Date.now(), kayitlar, imdbIndex };
      if (kayitlar.length > 0) onbellek = paket;
      return paket;
    } finally {
      ucusta = null;
    }
  })();

  return ucusta;
}

function adaylariSec(paket, { imdbId = '', adaylar = [], yil = null, tur = 'movie', sezon = 1, bolum = 1 }) {
  const secilen = [];
  const gorulen = new Set();
  const ekle = (item, skor) => {
    if (!item?.url || gorulen.has(item.url)) return;
    gorulen.add(item.url);
    secilen.push({ ...item, skor });
  };

  const normImdb = String(imdbId || '').trim().toLowerCase();
  if (normImdb && paket.imdbIndex.has(normImdb)) {
    for (const item of paket.imdbIndex.get(normImdb)) {
      if (tur === 'tv' && item.sezon != null && (item.sezon !== sezon || item.bolum !== bolum)) continue;
      ekle(item, 100);
    }
  }
  if (secilen.length > 0) {
    return secilen.slice(0, 6);
  }

  for (const item of paket.kayitlar) {
    if (tur === 'tv') {
      if (item.sezon != null && (item.sezon !== sezon || item.bolum !== bolum)) continue;
      if (item.kaynakTur === 'all' && item.sezon == null && !/dizi|series/i.test(item.grup)) continue;
    } else if (item.sezon != null) {
      continue;
    }

    const temiz = sadeles(item.baslik || item.hamBaslik);
    if (!temiz) continue;
    const sp = Math.max(...adaylar.map((a) => slugPuani(a, temiz)));
    if (sp < 0.75) continue;
    const yilBonus = yilUyar(item.yil, yil) ? 0.2 : 0;
    ekle(item, sp + yilBonus);
  }

  return secilen
    .sort((a, b) => b.skor - a.skor)
    .slice(0, 6);
}

async function akisDogrula(url, fetchFn = globalThis.fetch) {
  let origin = '';
  try { origin = new URL(url).origin; } catch (_) { return null; }
  const headers = { 'User-Agent': UA, Referer: `${origin}/` };

  try {
    const mr = await fetchFn(url, { headers, signal: zamanAsimi(7000) });
    if (!mr || !mr.ok) return null;

    const ct = String(mr.headers?.get?.('content-type') || '').toLowerCase();
    if (/\.mp4(\?|$)/i.test(url) || ct.includes('video/mp4')) {
      return { format: 'mp4', kalite: '1080p', trSesM3u8: false, cokluSes: false, headers };
    }

    const master = await mr.text();
    if (!/#EXTM3U/.test(master.slice(0, 300))) return null;

    const audioSatirlari = master.match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
    const trSesM3u8 = audioSatirlari.some(
      m3u8AudioSatiriTrMi,
    );
    const cokluSes = audioSatirlari.length > 1;

    let childUrl = url;
    let childTxt = master;
    if (/#EXT-X-STREAM-INF/i.test(master)) {
      const childRel = master.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
      if (!childRel) return null;
      childUrl = new URL(childRel, url).href;
      const cr = await fetchFn(childUrl, { headers, signal: zamanAsimi(7000) });
      if (!cr || !cr.ok) return null;
      childTxt = await cr.text();
      if (!/#EXTM3U/.test(childTxt.slice(0, 300))) return null;
    }

    const segRel = childTxt.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
    if (segRel) {
      const segUrl = new URL(segRel, childUrl).href;
      const sr = await fetchFn(segUrl, {
        headers: { ...headers, Range: 'bytes=0-1023' },
        signal: zamanAsimi(7000),
      });
      if (!sr || (!sr.ok && sr.status !== 206)) return null;
      const sct = String(sr.headers?.get?.('content-type') || '').toLowerCase();
      if (sct.includes('text/html') || sct.includes('application/json')) return null;
    }

    return {
      format: 'm3u8',
      kalite: kaliteEtiket(master) || '1080p',
      trSesM3u8,
      cokluSes,
      headers,
    };
  } catch (_) {
    return null;
  }
}

export async function getStreams(kimlik, tur = 'movie', sezon = 1, bolum = 1, secenekler = {}) {
  const fetchFn = secenekler.fetchFn || globalThis.fetch;
  const kaynaklar = secenekler.kaynaklar || M3U_KAYNAKLARI;

  const isImdb = /^tt\d{6,9}$/i.test(String(kimlik || '').trim());
  const bilgi = isImdb
    ? { imdbId: String(kimlik).trim().toLowerCase(), baslik: secenekler.title || '', orijinal: secenekler.title || '', yil: secenekler.yil || null }
    : await tmdbBilgi(kimlik, tur === 'tv' ? 'tv' : 'movie');

  const imdbId = bilgi?.imdbId || (isImdb ? String(kimlik).trim().toLowerCase() : '');
  const adaylar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '').trim()];
  if (!imdbId && !adaylar.length) return [];

  const paket = await listeleriYukle(fetchFn, kaynaklar);
  if (!paket?.kayitlar?.length) return [];

  const eslesenler = adaylariSec(paket, {
    imdbId,
    adaylar,
    yil: bilgi?.yil || null,
    tur: tur === 'tv' ? 'tv' : 'movie',
    sezon: Math.max(1, parseInt(sezon, 10) || 1),
    bolum: Math.max(1, parseInt(bolum, 10) || 1),
  });
  if (!eslesenler.length) return [];

  const dogrulanmis = await Promise.all(
    eslesenler.map(async (item) => {
      const d = await akisDogrula(item.url, fetchFn);
      if (!d) return null;
      return { item, d };
    }),
  );

  const sonuc = [];
  for (const kayit of dogrulanmis) {
    if (!kayit) continue;
    const { item, d } = kayit;
    const metaMetin = sadeles(`${item.hamBaslik} ${item.dilAttr} ${item.grup}`);
    const altyaziOnly = /altyaz[ıi]/.test(metaMetin) && !/dublaj|\btr\b/.test(metaMetin) && !d.trSesM3u8;
    const trSes = d.trSesM3u8 || (!altyaziOnly && (/dublaj|\btr\b|t[uü]rk[cç]e/i.test(metaMetin)));
    const trAltyazi = /altyaz[ıi]/.test(metaMetin) || (!trSes && /tr/.test(metaMetin));
    const dilDurumu = trSes ? 'dublaj' : trAltyazi ? 'altyazi' : 'orijinal';
    const diller = [];
    if (trSes) diller.push('tr');
    if (d.cokluSes) diller.push('en');
    if (trAltyazi && !diller.includes('altyazi')) diller.push('altyazi');
    if (!diller.length) diller.push('orijinal');

    const dilEtiketi = d.cokluSes && trSes
      ? 'Çift Ses (TR/EN)'
      : trSes
        ? 'Türkçe Dublaj'
        : trAltyazi
          ? 'Türkçe Altyazı'
          : 'Orijinal';

    sonuc.push({
      name: AD,
      title: `${AD} Sunucu ${sonuc.length + 1} · ${dilEtiketi} · ${d.kalite}`,
      url: item.url,
      quality: d.kalite,
      format: d.format,
      isHls: d.format === 'm3u8',
      isDirectVideo: true,
      oncedenDogrulandi: true,
      diller,
      trSes,
      trAltyazi,
      dilDurumu,
      headers: d.headers,
    });
  }

  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
