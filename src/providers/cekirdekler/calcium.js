/* ==========================================================================
   CinePulse — "Calcium" çekirdeği (birinci taraf, bağımlılıksız) — FİLM
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca canlı doğrulanmış (#EXTM3U + alt liste + ilk
   segment HTTP 200/206) doğrudan HLS akışı üretir; iframe ASLA döndürmez.
   ========================================================================== */

import {
  metinAl,
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugPuani,
  yilUyar,
  kaliteEtiket,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Calcium';
const VARSAYILAN_KOK = 'https://webteizle.info';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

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
  const re = /<a\b[^>]*href=["']([^"']*\/izle\/(dublaj|altyazi)\/([^"'/?#]+))["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of String(html || '').matchAll(re)) {
    const yol = m[1];
    const dilEtiket = m[2].toLowerCase();
    const slug = m[3];
    const blok = m[4] || '';
    const baslik = blok.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() || slug.replace(/-/g, ' ');
    const yilM = baslik.match(/\b((?:19|20)\d{2})\b/);
    const yil = yilM ? Number(yilM[1]) : null;
    const tamUrl = yol.startsWith('http') ? yol : `${kok}${yol.startsWith('/') ? '' : '/'}${yol}`;
    if (!kartlar.has(tamUrl)) {
      kartlar.set(tamUrl, { url: tamUrl, dil: dilEtiket === 'dublaj' ? 1 : 0, slug, baslik, yil });
    }
  }
  return [...kartlar.values()];
}

async function fetchDenemeli(url, secenekler = {}, { deneme = 2, ms = 9000 } = {}) {
  for (let i = 0; i < deneme; i++) {
    try {
      return await fetch(url, { ...secenekler, signal: zamanAsimi(ms) });
    } catch (_) {
      if (i < deneme - 1) await new Promise((r) => setTimeout(r, 200 * (i + 1)));
    }
  }
  return null;
}

async function hlsDogrula(m3u8Url, headers) {
  try {
    const mr = await fetchDenemeli(m3u8Url, { headers }, { deneme: 2, ms: 9000 });
    if (!mr || !mr.ok) return null;
    const master = await mr.text();
    if (!/#EXTM3U/.test(master.slice(0, 300))) return null;

    let childUrl = m3u8Url;
    let childTxt = master;
    if (/#EXT-X-STREAM-INF/i.test(master)) {
      const childRel = master.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
      if (!childRel) return null;
      childUrl = new URL(childRel, mr.url || m3u8Url).href;
      const cr = await fetchDenemeli(childUrl, { headers }, { deneme: 2, ms: 9000 });
      if (!cr || !cr.ok) return null;
      childTxt = await cr.text();
      if (!/#EXTM3U/.test(childTxt.slice(0, 300))) return null;
    }

    const segRel = childTxt.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
    if (!segRel) return null;
    const segUrl = new URL(segRel, childUrl).href;
    const sr = await fetchDenemeli(segUrl, {
      headers: { ...headers, Range: 'bytes=0-1023' },
    }, { deneme: 2, ms: 9000 });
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

async function vidmolyCoz(kok, vidId, refUrl) {
  try {
    const aspUrl = `${kok}/player/vidmoly.asp?v=${encodeURIComponent(vidId)}`;
    const aspHtml = await metinAl(aspUrl, {
      ref: refUrl,
      ms: 9000,
      deneme: 3,
      basliklar: { 'User-Agent': UA },
    });
    if (!aspHtml || engelMi(aspHtml)) return null;

    const iframeSrc = (aspHtml.match(/src=["']([^"']*vidmoly[^"']+)["']/i) || [])[1];
    if (!iframeSrc) return null;
    const embedUrl = iframeSrc.startsWith('//') ? `https:${iframeSrc}` : iframeSrc;
    const embedOrigin = new URL(embedUrl).origin;

    const embedHtml = await metinAl(embedUrl, {
      ref: `${kok}/`,
      ms: 9000,
      deneme: 3,
      basliklar: { 'User-Agent': UA },
    });
    if (!embedHtml || engelMi(embedHtml)) return null;

    const m3u8 = (embedHtml.match(/https?:\/\/[^"'\s\\]+\.m3u8[^"'\s\\]*/i) || [])[0];
    if (!m3u8) return null;

    const headers = {
      'User-Agent': UA,
      Referer: `${embedOrigin}/`,
      Origin: embedOrigin,
    };
    const dogrulama = await hlsDogrula(m3u8, headers);
    if (!dogrulama) return null;

    return { url: m3u8, headers, kalite: dogrulama.kalite };
  } catch (_) {
    return null;
  }
}

export async function getStreams(tmdbId, mediaType = 'movie') {
  if (mediaType !== 'movie') return [];
  const kok = kokAl();
  let bilgi = await tmdbBilgi(tmdbId, 'movie');
  if (!bilgi && /^\d+$/.test(String(tmdbId || '').trim())) {
    bilgi = await tmdbBilgi(tmdbId, 'movie');
  }
  const adaylar = adayBasliklar(bilgi);
  if (!adaylar.length) return [];

  const gorulenKart = new Map();
  for (const sorgu of adaylar.slice(0, 2)) {
    const html = await metinAl(`${kok}/filtre?a=${encodeURIComponent(sorgu)}`, {
      ref: `${kok}/`,
      ms: 9000,
      deneme: 3,
      basliklar: { 'User-Agent': UA },
    });
    if (!html || engelMi(html)) continue;
    for (const kart of aramaKartlariCikar(html, kok)) {
      if (!gorulenKart.has(kart.url)) gorulenKart.set(kart.url, kart);
    }
    if (gorulenKart.size > 0) break;
  }

  const eslesenler = [...gorulenKart.values()]
    .map((k) => {
      const ad = sadeles(k.baslik);
      const skor = Math.max(...adaylar.map((a) => slugPuani(a, ad))) + (yilUyar(k.yil, bilgi?.yil) ? 0.15 : 0);
      return { ...k, skor };
    })
    .filter((k) => k.skor >= 0.45)
    .sort((a, b) => (b.skor - a.skor) || (b.dil - a.dil))
    .slice(0, 2);

  if (!eslesenler.length) return [];

  const sonuclar = [];
  const gorulenUrl = new Set();

  for (const kart of eslesenler) {
    const sayfaHtml = await metinAl(kart.url, {
      ref: `${kok}/`,
      ms: 8000,
      basliklar: { 'User-Agent': UA },
    });
    if (!sayfaHtml || engelMi(sayfaHtml)) continue;
    const filmId = (sayfaHtml.match(/data-id=["'](\d+)["']/i) || [])[1];
    if (!filmId) continue;

    let altJson = null;
    try {
      const ar = await fetchDenemeli(`${kok}/ajax/dataAlternatif3.asp`, {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: kart.url,
          Origin: kok,
        },
        body: `filmid=${encodeURIComponent(filmId)}&dil=${kart.dil}&s=&b=&bot=0`,
      }, { deneme: 3, ms: 9000 });
      if (ar && ar.ok) altJson = await ar.json().catch(() => null);
    } catch (_) {}

    const altList = Array.isArray(altJson?.data) ? altJson.data : [];
    const vidmolyAlt = altList.find((a) => /vidmoly/i.test(String(a?.baslik || '')));
    if (!vidmolyAlt?.id) continue;

    let embedHtml = '';
    try {
      const er = await fetchDenemeli(`${kok}/ajax/dataEmbed.asp`, {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: kart.url,
          Origin: kok,
        },
        body: `id=${encodeURIComponent(vidmolyAlt.id)}`,
      }, { deneme: 3, ms: 9000 });
      if (er && er.ok) embedHtml = await er.text();
    } catch (_) {}

    const vmId = (embedHtml.match(/vidmoly\(\s*['"]([a-zA-Z0-9]+)['"]/i) || [])[1];
    if (!vmId) continue;

    const cozum = await vidmolyCoz(kok, vmId, kart.url);
    if (!cozum || gorulenUrl.has(cozum.url)) continue;
    gorulenUrl.add(cozum.url);

    const isDublaj = kart.dil === 1;
    sonuclar.push({
      name: AD,
      title: `${AD} · ${isDublaj ? 'Türkçe Dublaj' : 'Türkçe Altyazılı'} · ${cozum.kalite}`,
      url: cozum.url,
      quality: cozum.kalite,
      headers: cozum.headers,
      subtitles: [],
      trSes: isDublaj,
      trAltyazi: !isDublaj,
      dilDurumu: isDublaj ? 'dublaj' : 'altyazi',
      diller: isDublaj ? ['Türkçe Dublaj'] : ['Türkçe Altyazı'],
      oncedenDogrulandi: true,
    });
  }

  return sonuclar;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
