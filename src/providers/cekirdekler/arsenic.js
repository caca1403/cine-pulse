/* ==========================================================================
   CinePulse — "Arsenic" çekirdeği (birinci taraf, bağımlılıksız) — FİLM + DİZİ
   --------------------------------------------------------------------------
   VixSrc (vixsrc.to) çoklu-sesli global HLS sağlayıcısı.
   0-iframe kuralı: yalnızca canlı doğrulanmış (#EXTM3U + alt liste + ilk
   segment HTTP 200/206) doğrudan HLS akışı üretir; iframe ASLA döndürmez.

   Akış:
     • TMDB ID → GET {kok}/api/movie/{id} | {kok}/api/tv/{id}/{s}/{e}
       (Referer: {kok}/) → { src: "/embed/..." }
     • Embed sayfasından `window.masterPlaylist` (url, token, expires, asn)
       ve `window.canPlayFHD` ayrıştırması
     • Master HLS doğrulama: master + alt liste + ilk segment HTTP 200/206
     • #EXT-X-MEDIA TYPE=AUDIO (çoklu ses) + TYPE=SUBTITLES (TR/EN altyazı)
   ========================================================================== */

import {
  metinAl,
  jsonAl,
  kaliteEtiket,
  zamanAsimi,
  m3u8AudioSatiriTrMi,
} from '../ortakCekirdek.js';
import { alanYaniti, alanAdaylari } from '../alanlar.js';

const AD = 'Arsenic';
const VARSAYILAN_KOK = 'https://vixsrc.to';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';
const TMDB_ANAHTARLAR = [
  '4e44d9029b1270a757cddc766a1bcb63',
  '844dba0bfd8f3a4f3799f6130ef9e335',
];

function kokAl() {
  try {
    const canli = alanYaniti()?.domains?.[AD];
    if (canli) return String(canli).replace(/\/+$/, '');
  } catch (_) {}
  try {
    const aday = (alanAdaylari(AD) || [])[0];
    if (aday) return String(aday).replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
}

async function tmdbIdBul(kimlik, tip) {
  const s = String(kimlik || '').trim();
  if (/^\d+$/.test(s)) return s;
  if (/^tt\d{5,10}$/i.test(s)) {
    for (const key of TMDB_ANAHTARLAR) {
      const f = await jsonAl(
        `https://api.themoviedb.org/3/find/${s}?api_key=${key}&external_source=imdb_id`,
        { ms: 6000, basliklar: { 'User-Agent': UA } },
      );
      const ilk = f && (tip === 'tv' ? f.tv_results : f.movie_results)?.[0];
      if (ilk?.id) return String(ilk.id);
    }
  }
  return '';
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

function dilBilgisiCikar(pl) {
  const sesSatirlari = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
  const altSatirlari = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=SUBTITLES[^\n]*/gi) || [];

  const diller = [];
  for (const s of sesSatirlari) {
    const ad = (s.match(/NAME="([^"]+)"/i) || [])[1] || (s.match(/LANGUAGE="([^"]+)"/i) || [])[1];
    if (ad && !diller.includes(ad)) diller.push(ad);
  }

  const trSes = sesSatirlari.some(
    m3u8AudioSatiriTrMi,
  );
  const trAltyazi = altSatirlari.some(
    (s) => /LANGUAGE="?(?:tr|tur)"?/i.test(s) || /NAME="[^"]*(?:turk|türk)[^"]*"/i.test(s),
  );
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
  else if (ciftSes) dilEtiketi = `Çoklu Ses (${diller.slice(0, 2).join('/')})`;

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

export async function getStreams(kimlik, tur = 'movie', sezon = 1, bolum = 1) {
  const tip = String(tur || '').toLowerCase() === 'tv' ? 'tv' : 'movie';
  const kok = kokAl();
  const tmdbId = await tmdbIdBul(kimlik, tip);
  if (!tmdbId) return [];

  const sNo = +sezon || 1;
  const bNo = +bolum || 1;
  const apiUrl = tip === 'tv'
    ? `${kok}/api/tv/${encodeURIComponent(tmdbId)}/${sNo}/${bNo}`
    : `${kok}/api/movie/${encodeURIComponent(tmdbId)}`;

  const apiYanit = await jsonAl(apiUrl, {
    ref: `${kok}/`,
    ms: 8000,
    basliklar: { 'User-Agent': UA },
  });
  if (!apiYanit?.src) return [];

  let embedUrl = '';
  try { embedUrl = new URL(apiYanit.src, `${kok}/`).toString(); } catch (_) { return []; }

  const embedHtml = await metinAl(embedUrl, {
    ref: `${kok}/`,
    ms: 8000,
    basliklar: { 'User-Agent': UA },
  });
  if (!embedHtml) return [];

  const mpIdx = embedHtml.indexOf('masterPlaylist');
  const mpBlok = mpIdx >= 0 ? embedHtml.slice(mpIdx, mpIdx + 900) : embedHtml;
  const mpUrl = mpBlok.match(/url\s*:\s*['"]([^'"]+)['"]/)?.[1] || '';
  const token = mpBlok.match(/['"]?token['"]?\s*:\s*['"]([^'"]+)['"]/)?.[1] || '';
  const expires = mpBlok.match(/['"]?expires['"]?\s*:\s*['"]([^'"]+)['"]/)?.[1] || '';
  const asn = mpBlok.match(/['"]?asn['"]?\s*:\s*['"]([^'"]*)['"]/)?.[1] || '';
  if (!mpUrl || !token) return [];

  const fhd = /canPlayFHD\s*=\s*true/i.test(embedHtml);
  const qs = new URLSearchParams({ token });
  if (expires) qs.set('expires', expires);
  if (asn) qs.set('asn', asn);
  if (fhd) qs.set('h', '1');
  const sep = mpUrl.includes('?') ? '&' : '?';
  const m3u8Url = `${mpUrl}${sep}${qs.toString()}`;

  const headers = {
    'User-Agent': UA,
    Referer: embedUrl,
    Origin: kok,
    Accept: '*/*',
  };

  const dogrulama = await hlsDogrula(m3u8Url, headers);
  if (!dogrulama) return [];

  const dil = dilBilgisiCikar(dogrulama.pl);
  return [{
    name: AD,
    title: `${AD} · ${dogrulama.kalite} · ${dil.dilEtiketi}`,
    url: m3u8Url,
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

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
