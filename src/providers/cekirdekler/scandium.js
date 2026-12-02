/* ==========================================================================
   CinePulse — "Scandium" çekirdeği (birinci taraf, bağımlılıksız) — YALNIZ TV
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca canlı doğrulanmış (#EXTM3U + alt liste + ilk
   segment HTTP 200/206) doğrudan HLS akışı üretir; iframe ASLA döndürmez.
   ========================================================================== */

import {
  metinAl,
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugla,
  slugPuani,
  yilUyar,
  kaliteEtiket,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Scandium';
const VARSAYILAN_KOK = 'https://www.diziyou.love';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function kokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli) return canli.replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
}

function zamanAsimi(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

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

function aramaKartlariCikar(html, kok) {
  const kartlar = new Map();
  const re = /<a\b[^>]*href=["'](https?:\/\/[^"']*diziyou[^"'/]*\/([a-z0-9-]+)\/?)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of String(html || '').matchAll(re)) {
    const tamUrl = m[1].replace(/\/+$/, '') + '/';
    const slug = m[2];
    if (/^(category|tur|oyuncu|yonetmen|etiket|page|dizi-arsivi|iletisim|bolumler)$/i.test(slug)) continue;
    if (/-sezon-\d+-bolum/i.test(slug)) continue;
    const blok = m[3] || '';
    const baslik = blok.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() || slug.replace(/-/g, ' ');
    const yilM = baslik.match(/\b((?:19|20)\d{2})\b/);
    const yil = yilM ? Number(yilM[1]) : null;
    if (!kartlar.has(tamUrl)) {
      kartlar.set(tamUrl, { url: tamUrl, slug, baslik, yil });
    }
  }
  return [...kartlar.values()];
}

async function guvenliFetch(url, opts = {}, denemeSayisi = 2) {
  for (let i = 0; i < denemeSayisi; i++) {
    try {
      return await fetch(url, opts);
    } catch (e) {
      if (i === denemeSayisi - 1) throw e;
      await new Promise((r) => setTimeout(r, 250 * (i + 1)));
    }
  }
  return null;
}

async function hlsDogrula(m3u8Url, headers) {
  try {
    const mr = await guvenliFetch(m3u8Url, { headers, signal: zamanAsimi(7000) });
    if (!mr?.ok) return null;
    const master = await mr.text();
    if (!/#EXTM3U/.test(master.slice(0, 300))) return null;

    let childUrl = m3u8Url;
    let childTxt = master;
    if (/#EXT-X-STREAM-INF/i.test(master)) {
      const childRel = master.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
      if (!childRel) return null;
      childUrl = new URL(childRel, m3u8Url).href;
      const cr = await guvenliFetch(childUrl, { headers, signal: zamanAsimi(7000) });
      if (!cr?.ok) return null;
      childTxt = await cr.text();
      if (!/#EXTM3U/.test(childTxt.slice(0, 300))) return null;
    }

    const segRel = childTxt.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
    if (!segRel) return null;
    const segUrl = new URL(segRel, childUrl).href;
    // Bazı CDN'ler (örn. dystream.com) segment isteğinde Origin başlığıyla ECONNRESET verebiliyor.
    const { Origin: _o, origin: _o2, ...segHeaders } = headers || {};
    const sr = await guvenliFetch(segUrl, {
      headers: { ...segHeaders, Range: 'bytes=0-1023' },
      signal: zamanAsimi(7000),
    });
    if (!sr || (!sr.ok && sr.status !== 206)) return null;
    const ct = String(sr.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) return null;

    return {
      kalite: kaliteEtiket(master) || '1080p',
    };
  } catch (_) {
    return null;
  }
}

function altyazilariCikar(playerHtml, kok) {
  const subs = [];
  const gorulen = new Set();
  const ekle = (url, lang, label) => {
    if (!url || !/^https?:\/\//i.test(url) && !url.startsWith('/')) return;
    const tam = url.startsWith('/') ? `${kok}${url}` : url;
    if (gorulen.has(tam)) return;
    gorulen.add(tam);
    subs.push({ url: tam, lang, label });
  };

  const dyMatch = playerHtml.match(/DYSubtitles\s*=\s*(\{[\s\S]*?\});/i);
  if (dyMatch) {
    try {
      const obj = JSON.parse(dyMatch[1]);
      if (obj.trUrl) ekle(obj.trUrl, 'tr', 'Türkçe');
      if (obj.enUrl) ekle(obj.enUrl, 'en', 'İngilizce');
    } catch (_) {}
  }

  for (const m of playerHtml.matchAll(/<track\b[^>]*src=["']([^"']+)["'][^>]*>/gi)) {
    const tag = m[0];
    const src = m[1];
    const srclang = (tag.match(/srclang=["']([^"']+)["']/i) || [])[1] || '';
    const label = (tag.match(/label=["']([^"']+)["']/i) || [])[1] || '';
    const isTr = /tr|türkçe/i.test(`${srclang} ${label}`);
    ekle(src, isTr ? 'tr' : (srclang || 'en'), label || (isTr ? 'Türkçe' : 'İngilizce'));
  }
  return subs;
}

async function playerCoz(kok, playerId, suffix, epUrl) {
  const playerUrl = `${kok}/player/${playerId}${suffix}.html`;
  const html = await metinAl(playerUrl, {
    ref: epUrl,
    ms: 8000,
    basliklar: { 'User-Agent': UA },
  });
  if (!html || engelMi(html)) return null;

  const m3u8 = (html.match(/https?:\/\/[^"'\s\\]+\.m3u8[^"'\s\\]*/i) || [])[0];
  if (!m3u8) return null;

  const headers = {
    'User-Agent': UA,
    Referer: `${kok}/`,
    Origin: kok,
  };
  const dogrulama = await hlsDogrula(m3u8, headers);
  if (!dogrulama) return null;

  const isDublaj = suffix === '_tr';
  const subtitles = isDublaj ? [] : altyazilariCikar(html, kok);
  const trAltyazi = !isDublaj;

  return {
    name: AD,
    title: `${AD} · ${isDublaj ? 'Türkçe Dublaj' : 'Türkçe Altyazılı'} · ${dogrulama.kalite}`,
    url: m3u8,
    quality: dogrulama.kalite,
    headers,
    subtitles,
    trSes: isDublaj,
    trAltyazi,
    dilDurumu: isDublaj ? 'dublaj' : 'altyazi',
    diller: isDublaj ? ['Türkçe Dublaj'] : ['Türkçe Altyazı'],
    oncedenDogrulandi: true,
  };
}

export async function getStreams(tmdbId, mediaType = 'tv', season = 1, episode = 1) {
  if (mediaType !== 'tv') return [];
  const kok = kokAl();
  const bilgi = await tmdbBilgi(tmdbId, 'tv');
  const adaylar = adayBasliklar(bilgi);
  if (!adaylar.length) return [];

  const gorulenKart = new Map();
  const kartPuanla = (k) => {
    const ad = sadeles(k.baslik);
    return Math.max(...adaylar.map((a) => slugPuani(a, ad))) + (yilUyar(k.yil, bilgi?.yil) ? 0.15 : 0);
  };

  for (const sorgu of adaylar.slice(0, 2)) {
    const html = await metinAl(`${kok}/?s=${encodeURIComponent(sorgu)}`, {
      ref: `${kok}/`,
      ms: 8000,
      basliklar: { 'User-Agent': UA },
    });
    if (!html || engelMi(html)) continue;
    for (const kart of aramaKartlariCikar(html, kok)) {
      if (!gorulenKart.has(kart.url)) gorulenKart.set(kart.url, kart);
    }
    if ([...gorulenKart.values()].some((k) => kartPuanla(k) >= 0.8)) break;
  }

  let eslesen = [...gorulenKart.values()]
    .map((k) => ({ ...k, skor: kartPuanla(k) }))
    .filter((k) => k.skor >= 0.5)
    .sort((a, b) => b.skor - a.skor)[0];

  // Fallback: arama sonuçları yalnızca menü/yan çubuk kartlarından oluştuysa doğrudan slug dene
  if (!eslesen) {
    const slugAdaylari = [];
    for (const a of adaylar) {
      const sl = slugla(a);
      if (!sl) continue;
      slugAdaylari.push(sl);
      if (sl.startsWith('the-') && sl.length > 6) slugAdaylari.push(sl.slice(4));
    }
    const ilkSlug = [...new Set(slugAdaylari)][0];
    if (ilkSlug) {
      eslesen = {
        url: `${kok}/${ilkSlug}/`,
        slug: ilkSlug,
        baslik: adaylar[0],
        yil: bilgi?.yil || null,
      };
    }
  }

  if (!eslesen) return [];

  let epUrl = `${kok}/${eslesen.slug}-${season}-sezon-${episode}-bolum/`;
  const diziHtml = await metinAl(eslesen.url, {
    ref: `${kok}/`,
    ms: 8000,
    basliklar: { 'User-Agent': UA },
  });
  if (diziHtml && !engelMi(diziHtml)) {
    const epRe = new RegExp(`href=["'](https?://[^"']*diziyou[^"']*-${season}-sezon-${episode}-bolum/?)["']`, 'i');
    const epMatch = diziHtml.match(epRe);
    if (epMatch?.[1]) epUrl = epMatch[1];
  }

  const epHtml = await metinAl(epUrl, {
    ref: eslesen.url,
    ms: 8000,
    basliklar: { 'User-Agent': UA },
  });
  if (!epHtml || engelMi(epHtml)) return [];

  const playerId = (epHtml.match(/player\/([0-9a-zA-Z_-]+?)(?:_tr|_enSub)?\.html/i) || [])[1];
  if (!playerId) return [];

  const [subStream, dubStream] = await Promise.all([
    playerCoz(kok, playerId, '', epUrl),
    playerCoz(kok, playerId, '_tr', epUrl),
  ]);

  return [subStream, dubStream].filter(Boolean);
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
