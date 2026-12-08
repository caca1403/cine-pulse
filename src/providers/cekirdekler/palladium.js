/* ==========================================================================
   CinePulse — "Palladium" çekirdeği (birinci taraf, bağımlılıksız) — FİLM + DİZİ
   --------------------------------------------------------------------------
   HDFilmDelisi sağlayıcısı (numaralı domain rotasyonu: hdfilmdelisi1..5.com
   + hdfilmdelisi.one yedeği; 0-CF canlı kök keşfi + bellek önbelleği).
   0-iframe kuralı: yalnızca canlı doğrulanmış (#EXTM3U + alt liste + ilk
   segment HTTP 200/206) doğrudan HLS akışı üretir; iframe ASLA döndürmez.

   Akış:
     • Numaralı domain rotasyonu: yapılandırılan adresten ileriye doğru
       hdfilmdelisi{N..N+4}.com + hdfilmdelisi.one yoklaması (r.url proxy korumalı)
     • Arama: GET {kok}/api/search?q=... → slug / imdbId eşleştirme
     • Film detayı: GET {kok}/api/films/{slug} → imdbId + çoklu-ses HLS
       veya sayfa içi vidpapi/vixolity gömülü oynatıcı çözümü
     • Canlı doğrulama: master + alt liste + ilk segment HTTP 200/206 (>= 16B)
   ========================================================================== */

import {
  metinAl,
  jsonAl,
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugPuani,
  yilUyar,
  kaliteEtiket,
  zamanAsimi,
  m3u8AudioSatiriTrMi,
} from '../ortakCekirdek.js';
import { alanYaniti, alanAdaylari } from '../alanlar.js';
import { firePlayerCoz } from '../extractors/fireplayer.js';

const AD = 'Palladium';
const VARSAYILAN_KOK = 'https://hdfilmdelisi1.com';
const YEDEK_KOKLER = ['https://hdfilmdelisi.one'];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';
const KOK_OMUR_MS = 10 * 60 * 1000;

let onbellekKok = '';
let onbellekZaman = 0;

const norm = (s) => sadeles(String(s || '')).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

function engelMi(govde) {
  const s = String(govde || '');
  if (!s) return true;
  const kucuk = s.slice(0, 6000).toLowerCase();
  return [
    'cf-turnstile',
    'just a moment',
    'challenge-platform',
    'checking your browser',
    'verifying you are human',
    'ddos-guard',
  ].some((k) => kucuk.includes(k));
}

function guvenliOrigin(yanitUrl, yedekKok) {
  try {
    const raw = String(yanitUrl || '');
    if (
      raw
      && !raw.includes('/api/proxy')
      && !raw.includes('/api/hls_proxy')
      && !raw.includes('127.0.0.1')
      && !raw.includes('localhost')
    ) {
      const u = new URL(raw);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        return u.origin.replace(/\/+$/, '');
      }
    }
  } catch (_) {}
  return String(yedekKok || VARSAYILAN_KOK).replace(/\/+$/, '');
}

/**
 * Verilen taban adresinden ileriye doğru numaralı domain adayları üretir.
 * Örn: https://hdfilmdelisi1.com → hdfilmdelisi1..5.com + hdfilmdelisi.one
 */
export function numaraliAdaylarUret(tabanUrl = VARSAYILAN_KOK, ileriAdim = 4) {
  const liste = [];
  const ekle = (u) => {
    const temiz = String(u || '').trim().replace(/\/+$/, '');
    if (/^https?:\/\//i.test(temiz) && !liste.includes(temiz)) liste.push(temiz);
  };

  ekle(tabanUrl);
  try {
    const u = new URL(String(tabanUrl || VARSAYILAN_KOK));
    const m = u.hostname.match(/^(.*?)(\d+)(\.[a-z]{2,})$/i);
    if (m) {
      const [, on, sayiStr, tld] = m;
      const bas = parseInt(sayiStr, 10) || 1;
      for (let i = 0; i <= ileriAdim; i++) {
        ekle(`${u.protocol}//${on}${bas + i}${tld}`);
      }
    } else {
      const dot = u.hostname.lastIndexOf('.');
      if (dot > 0) {
        const ad = u.hostname.slice(0, dot).replace(/^www\./i, '');
        for (let i = 1; i <= ileriAdim + 1; i++) {
          ekle(`${u.protocol}//${ad}${i}.com`);
        }
      }
    }
  } catch (_) {}

  for (const y of YEDEK_KOKLER) ekle(y);
  return liste;
}

function adayKokleriTopla() {
  const tohumlar = [];
  try {
    const canli = alanYaniti()?.domains?.[AD];
    if (canli) tohumlar.push(canli);
  } catch (_) {}
  try {
    for (const a of alanAdaylari(AD) || []) {
      if (a) tohumlar.push(a);
    }
  } catch (_) {}
  if (!tohumlar.length) tohumlar.push(VARSAYILAN_KOK);

  const sonuc = [];
  for (const t of tohumlar) {
    for (const aday of numaraliAdaylarUret(t, 4)) {
      if (!sonuc.includes(aday)) sonuc.push(aday);
    }
  }
  return sonuc;
}

/** Canlı, 0-CF HDFilmDelisi kök adresini numaralı rotasyonla bulur (10 dk önbellekli). */
export async function canliKokBul(zorla = false) {
  if (!zorla && onbellekKok && Date.now() - onbellekZaman < KOK_OMUR_MS) {
    return onbellekKok;
  }
  const adaylar = adayKokleriTopla();
  for (const kok of adaylar) {
    try {
      const r = await fetch(`${kok}/`, {
        headers: { 'User-Agent': UA, Accept: 'text/html,*/*' },
        redirect: 'follow',
        signal: zamanAsimi(6000),
      });
      if (!r.ok) continue;
      const html = await r.text();
      if (html.length < 1000 || engelMi(html)) continue;
      onbellekKok = guvenliOrigin(r.url, kok);
      onbellekZaman = Date.now();
      return onbellekKok;
    } catch (_) {}
  }
  return adaylar[0] || VARSAYILAN_KOK;
}

export function kokOnbellekSifirla() {
  onbellekKok = '';
  onbellekZaman = 0;
}

function ilkAltAdres(plMetin, temelUrl) {
  const satirlar = String(plMetin || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const l of satirlar) {
    if (!l.startsWith('#')) {
      try { return new URL(l, temelUrl).toString(); } catch (_) { return ''; }
    }
  }
  return '';
}

function dilBilgisiCikar(pl, sayfaMetin = '') {
  const sesSatirlari = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
  const altSatirlari = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=SUBTITLES[^\n]*/gi) || [];

  const diller = [];
  for (const s of sesSatirlari) {
    const ad = (s.match(/NAME="([^"]+)"/i) || [])[1] || (s.match(/LANGUAGE="([^"]+)"/i) || [])[1];
    if (ad && !diller.includes(ad)) diller.push(ad);
  }

  const trSesManifest = sesSatirlari.some(
    m3u8AudioSatiriTrMi,
  );
  const trAltyazi = altSatirlari.some(
    (s) => /LANGUAGE="?(?:tr|tur)"?/i.test(s) || /NAME="[^"]*(?:turk|türk)[^"]*"/i.test(s),
  );
  const trSes = Boolean(trSesManifest || (sesSatirlari.length === 0 && /türkçe dublaj|turkce dublaj/i.test(sayfaMetin)));
  const ciftSes = sesSatirlari.length > 1;

  if (!diller.length) {
    if (trSes) diller.push('tr');
    if (trAltyazi) diller.push('altyazi');
    if (!diller.length) diller.push('orijinal');
  }

  const dilDurumu = trSes ? 'dublaj' : trAltyazi ? 'altyazi' : 'orijinal';
  let dilEtiketi = 'Orijinal';
  if (trSes && ciftSes && trAltyazi) dilEtiketi = 'Çift Ses (Dublaj + Altyazı)';
  else if (trSes && ciftSes) dilEtiketi = 'Çift Ses (Türkçe Dublaj)';
  else if (trSes && trAltyazi) dilEtiketi = 'Türkçe Dublaj + Altyazı';
  else if (trSes) dilEtiketi = 'Türkçe Dublaj';
  else if (trAltyazi) dilEtiketi = 'Türkçe Altyazı';

  return { trSes, trAltyazi, dilDurumu, diller, dilEtiketi };
}

async function hlsDogrula(m3u8Url, headers) {
  try {
    const pl = await metinAl(m3u8Url, { ref: headers.Referer, ms: 8000, basliklar: headers });
    if (!/#EXTM3U/.test(String(pl || '').slice(0, 300))) return null;

    let medyaUrl = m3u8Url;
    let medyaPl = pl;
    if (/#EXT-X-STREAM-INF/i.test(pl)) {
      const alt = ilkAltAdres(pl, m3u8Url);
      if (!alt) return null;
      const altPl = await metinAl(alt, { ref: headers.Referer, ms: 7000, basliklar: headers });
      if (!/#EXTM3U/.test(String(altPl || '').slice(0, 300))) return null;
      medyaUrl = alt;
      medyaPl = altPl;
    }

    const ilkParca = ilkAltAdres(medyaPl, medyaUrl);
    if (!ilkParca) return null;
    const sr = await fetch(ilkParca, {
      headers: { ...headers, Range: 'bytes=0-1023' },
      signal: zamanAsimi(7000),
    });
    if (!sr.ok && sr.status !== 206) return null;
    const buf = new Uint8Array(await sr.arrayBuffer());
    if (buf.length < 16) return null;
    const bas = new TextDecoder('utf-8', { fatal: false }).decode(buf.slice(0, 64)).trimStart().toLowerCase();
    if (bas.startsWith('<!doctype') || bas.startsWith('<html') || bas.startsWith('{"error')) return null;

    return { pl, kalite: kaliteEtiket(pl) || '1080p' };
  } catch (_) {
    return null;
  }
}

async function filmAra(kok, bilgi, kimlik) {
  const sorgular = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '')];
  const temizSorgular = [...new Set(sorgular.map((s) => String(s || '').trim()).filter(Boolean))].slice(0, 3);
  const normAdaylar = [...new Set(temizSorgular.map(norm).filter((t) => t.length >= 2))];

  let enIyi = null;
  let enYuksek = 0;

  for (const q of temizSorgular) {
    const veri = await jsonAl(`${kok}/api/search?q=${encodeURIComponent(q)}`, {
      ref: `${kok}/`,
      ms: 8000,
      basliklar: { 'User-Agent': UA },
    });
    const liste = Array.isArray(veri?.results) ? veri.results : (Array.isArray(veri?.films) ? veri.films : []);
    for (const item of liste) {
      if (!item?.slug) continue;
      const adlar = [item.baslik, item.orijinalBaslik, item.title].filter(Boolean);
      let puan = 0;
      for (const ad of adlar) {
        const sp = slugPuani(ad, temizSorgular);
        const tam = normAdaylar.includes(norm(ad));
        const p = tam ? 10 : sp === 3 ? 9 : sp === 2 ? 6 : sp === 1 ? 3 : 0;
        if (p > puan) puan = p;
      }
      if (puan === 0) continue;
      if (bilgi?.yil && item.yil && yilUyar(item.yil, bilgi.yil)) puan += 2;
      if (puan > enYuksek) {
        enYuksek = puan;
        enIyi = item;
      }
    }
    if (enYuksek >= 9) break;
  }

  return enYuksek >= 4 ? enIyi : null;
}

async function vidpapiCoz(embedUrl, kok) {
  try {
    const fp = await firePlayerCoz(embedUrl, { referer: `${kok}/`, ua: UA, ms: 8000, parcaKontrol: true });
    if (fp?.url) {
      return {
        url: fp.url,
        headers: { ...fp.headers, Accept: '*/*' },
        dogrulama: { pl: fp.pl || '', kalite: fp.quality || '720p' },
      };
    }

    const html = await metinAl(embedUrl, { ref: `${kok}/`, ms: 8000, basliklar: { 'User-Agent': UA } });
    if (!html || engelMi(html)) return null;
    const m3u8 = (html.match(/https?:\/\/[^"'\s\\]+\.m3u8[^"'\s\\]*/i) || [])[0] || '';
    if (!m3u8) return null;
    const origin = new URL(embedUrl).origin;
    const headers = { 'User-Agent': UA, Referer: `${origin}/`, Origin: origin, Accept: '*/*' };
    const dogrulama = await hlsDogrula(m3u8, headers);
    if (!dogrulama) return null;
    return { url: m3u8, headers, dogrulama };
  } catch (_) {
    return null;
  }
}

export async function getStreams(kimlik, tur = 'movie', sezon = 1, bolum = 1) {
  const tip = String(tur || '').toLowerCase() === 'tv' ? 'tv' : 'movie';
  const kok = await canliKokBul();
  const bilgi = await tmdbBilgi(kimlik, tip);
  const sNo = +sezon || 1;
  const bNo = +bolum || 1;

  let imdbId = bilgi?.imdbId && /^tt\d{5,10}$/i.test(bilgi.imdbId) ? bilgi.imdbId : '';
  if (!imdbId && /^tt\d{5,10}$/i.test(String(kimlik || ''))) imdbId = String(kimlik).trim();

  const eslesen = await filmAra(kok, bilgi, kimlik);
  if (eslesen?.slug) {
    if (!imdbId && eslesen.imdbId && /^tt\d{5,10}$/i.test(eslesen.imdbId)) {
      imdbId = eslesen.imdbId;
    }
    if (!imdbId) {
      const detay = await jsonAl(`${kok}/api/films/${encodeURIComponent(eslesen.slug)}`, {
        ref: `${kok}/`,
        ms: 7000,
        basliklar: { 'User-Agent': UA },
      });
      if (detay?.imdbId && /^tt\d{5,10}$/i.test(detay.imdbId)) imdbId = detay.imdbId;
    }
  }

  // 1. Öncelikli yol: HDFilmDelisi kataloğunda eşleşen içeriğin çoklu-ses HLS akışı
  if (imdbId && (eslesen || tip === 'movie')) {
    const bPad = String(bNo).padStart(2, '0');
    const vixUrl = tip === 'tv'
      ? `https://ha.vixolity.com/vs/${imdbId}/s${sNo}/e${bPad}`
      : `https://ha.vixolity.com/vs/${imdbId}`;
    const headers = {
      'User-Agent': UA,
      Referer: 'https://pl.vixolity.com/',
      Origin: 'https://pl.vixolity.com',
      Accept: '*/*',
    };
    const dogrulama = await hlsDogrula(vixUrl, headers);
    if (dogrulama) {
      const dil = dilBilgisiCikar(dogrulama.pl);
      return [{
        name: AD,
        title: `${AD} · ${dogrulama.kalite} · ${dil.dilEtiketi}`,
        url: vixUrl,
        quality: dogrulama.kalite,
        format: 'm3u8',
        isHls: true,
        isDirectVideo: true,
        oncedenDogrulandi: true,
        diller: dil.diller,
        trSes: dil.trSes,
        trAltyazi: dil.trAltyazi,
        dilDurumu: dil.dilDurumu,
        headers,
      }];
    }
  }

  // 2. Yedek yol: Sayfa içi vidpapi.xyz gömülü oynatıcı çözümü
  if (eslesen?.slug) {
    const sayfaHtml = await metinAl(`${kok}/film/${eslesen.slug}`, {
      ref: `${kok}/`,
      ms: 8000,
      basliklar: { 'User-Agent': UA },
    });
    const vidpapiUrl = (sayfaHtml.match(/https?:\/\/[^"'\s\\]*vidpapi\.[^"'\s\\]+/i) || [])[0] || '';
    if (vidpapiUrl) {
      const cozum = await vidpapiCoz(vidpapiUrl, kok);
      if (cozum) {
        const dil = dilBilgisiCikar(cozum.dogrulama.pl, sayfaHtml);
        return [{
          name: AD,
          title: `${AD} · ${cozum.dogrulama.kalite} · ${dil.dilEtiketi}`,
          url: cozum.url,
          quality: cozum.dogrulama.kalite,
          format: 'm3u8',
          isHls: true,
          isDirectVideo: true,
          oncedenDogrulandi: true,
          diller: dil.diller,
          trSes: dil.trSes,
          trAltyazi: dil.trAltyazi,
          dilDurumu: dil.dilDurumu,
          headers: cozum.headers,
        }];
      }
    }
  }

  return [];
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
