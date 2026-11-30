/* ==========================================================================
   CinePulse — "Manganese" çekirdeği (birinci taraf, bağımlılıksız) — FİLM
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

const AD = 'Manganese';
const VARSAYILAN_KOK = 'https://kultfilmler.net';
const OYNATICI_KOK = 'https://vidpapi.xyz';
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

function entityCoz(s) {
  return String(s || '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));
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

function baslikParcalari(hamBaslik) {
  const temiz = entityCoz(hamBaslik).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const parcalar = temiz.split(/\s+[–—-]\s+/).filter(Boolean);
  const adaylar = new Set([temiz]);
  for (let i = 1; i <= parcalar.length; i += 1) {
    adaylar.add(parcalar.slice(0, i).join(' - '));
  }
  for (const p of parcalar) adaylar.add(p);
  return { temiz, isimler: [...adaylar] };
}

function aramaKartlariCikar(html, kok) {
  const kartlar = new Map();
  const re = /<a\b[^>]*class=["'][^"']*\bmcard\b[^"']*["'][^>]*>([\s\S]{0,6000}?)<\/a>/gi;
  for (const m of String(html || '').slice(0, 450000).matchAll(re)) {
    const tag = m[0].match(/^<a\b[^>]*>/i)?.[0] || '';
    const href = tag.match(/\bhref=["']([^"']+)["']/i)?.[1] || '';
    if (!href) continue;
    const url = href.startsWith('http') ? href : `${kok}${href.startsWith('/') ? '' : '/'}${href}`;
    if (!url.startsWith(kok) || kartlar.has(url)) continue;

    const h3 = m[1].match(/<div[^>]*class=["'][^"']*mtx[^"']*["'][^>]*>\s*<h3>([\s\S]{1,400}?)<\/h3>/i)?.[1]
      || m[1].match(/<h3[^>]*>([\s\S]{1,400}?)<\/h3>/i)?.[1]
      || '';
    const yilM = m[1].match(/<span[^>]*class=["'][^"']*pyear[^"']*["'][^>]*>\s*(\d{4})\s*<\/span>/i);
    const yil = yilM ? Number(yilM[1]) : null;
    const parca = baslikParcalari(h3);
    if (!parca.temiz) continue;
    kartlar.set(url, { url, baslik: parca.temiz, isimler: parca.isimler, yil });
  }
  return [...kartlar.values()];
}

async function hlsDogrula(m3u8Url, headers) {
  try {
    const mr = await fetch(m3u8Url, { headers, signal: zamanAsimi(8000) });
    if (!mr.ok) return null;
    const master = await mr.text();
    if (!/#EXTM3U/.test(master.slice(0, 300))) return null;

    const kalite = kaliteEtiket(master) || '1080p';
    let childUrl = m3u8Url;
    let mediaPlaylist = master;
    if (/#EXT-X-STREAM-INF/i.test(master)) {
      const childRel = master.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
      if (!childRel) return null;
      childUrl = new URL(childRel, mr.url || m3u8Url).href;
      const cr = await fetch(childUrl, { headers, signal: zamanAsimi(8000) });
      if (!cr.ok) return null;
      mediaPlaylist = await cr.text();
      if (!/#EXTM3U/.test(mediaPlaylist.slice(0, 300))) return null;
    }

    const segRel = mediaPlaylist.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
    if (!segRel) return null;
    const segUrl = new URL(segRel, childUrl).href;
    const sr = await fetch(segUrl, { headers: { ...headers, Range: 'bytes=0-1023' }, signal: zamanAsimi(8000) });
    if (!sr.ok && sr.status !== 206) return null;

    return { kalite };
  } catch (_) {
    return null;
  }
}

async function vidpapiCoz(hash, kok) {
  try {
    const r = await fetch(`${OYNATICI_KOK}/player/index.php?data=${encodeURIComponent(hash)}&do=getVideo`, {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Referer: `${OYNATICI_KOK}/video/${hash}`,
        Origin: OYNATICI_KOK,
      },
      body: `hash=${encodeURIComponent(hash)}&r=${encodeURIComponent(`${kok}/`)}`,
      signal: zamanAsimi(9000),
    });
    if (!r.ok) return '';
    const j = await r.json();
    if (!j?.hls || !j?.securedLink) return '';
    return String(j.securedLink).trim();
  } catch (_) {
    return '';
  }
}

export async function getStreams(kimlik, tur = 'movie', _sezon = 1, _bolum = 1) {
  if (String(tur || 'movie').toLowerCase() !== 'movie') return [];

  const bilgi = await tmdbBilgi(kimlik, 'movie');
  const adaylar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '').trim()];
  if (!adaylar.length) return [];

  const kok = kokAl();
  const adayMap = new Map();

  for (const soru of adaylar.slice(0, 2)) {
    const html = await metinAl(`${kok}/?s=${encodeURIComponent(soru)}`, {
      ref: `${kok}/`,
      ms: 8000,
      basliklar: { 'User-Agent': UA },
    });
    if (!html || engelMi(html)) continue;

    for (const k of aramaKartlariCikar(html, kok)) {
      if (bilgi?.yil && k.yil && !yilUyar(k.yil, bilgi.yil)) continue;
      const enYuksekSp = Math.max(0, ...k.isimler.map((n) => slugPuani(n, adaylar)));
      if (enYuksekSp <= 0) continue;
      let puan = enYuksekSp * 3;
      if (bilgi?.yil && k.yil && yilUyar(k.yil, bilgi.yil)) puan += 2;
      const onceki = adayMap.get(k.url);
      if (!onceki || puan > onceki.puan) adayMap.set(k.url, { ...k, puan });
    }
    if (adayMap.size > 0) break;
  }

  const enIyi = [...adayMap.values()].sort((a, b) => b.puan - a.puan).slice(0, 2);
  if (!enIyi.length) return [];

  const sonuc = [];
  const gorulenUrl = new Set();

  for (const aday of enIyi) {
    const sayfa = await metinAl(aday.url, {
      ref: `${kok}/`,
      ms: 9000,
      basliklar: { 'User-Agent': UA },
    });
    if (!sayfa || engelMi(sayfa)) continue;

    const rawSrc = sayfa.match(/<script\b[^>]*\bid=["']kf-srcdata["'][^>]*>([\s\S]{2,30000}?)<\/script>/i)?.[1];
    if (!rawSrc) continue;

    let rows = [];
    try {
      rows = JSON.parse(rawSrc);
    } catch (_) {
      rows = [];
    }
    if (!Array.isArray(rows) || !rows.length) continue;

    const girisler = [];
    const gorulenHash = new Set();
    for (const row of rows.slice(0, 6)) {
      const iframeHtml = String(row?.html || '');
      const src = iframeHtml.match(/\bsrc=["']([^"']+)["']/i)?.[1]?.replace(/\\\//g, '/') || '';
      const hash = src.match(/vidpapi\.xyz\/video\/([0-9a-f]{32})/i)?.[1];
      if (!hash || gorulenHash.has(hash)) continue;
      gorulenHash.add(hash);
      const etiket = String(row?.langLabel || '');
      girisler.push({ hash, dub: /dublaj/i.test(etiket), etiket });
      if (girisler.length >= 3) break;
    }

    const hdrs = {
      Referer: `${OYNATICI_KOK}/`,
      Origin: OYNATICI_KOK,
      'User-Agent': UA,
      Accept: '*/*',
    };

    const cozulmus = await Promise.all(
      girisler.map(async (g) => {
        const m3u8 = await vidpapiCoz(g.hash, kok);
        if (!m3u8 || gorulenUrl.has(m3u8)) return null;
        const dogrulama = await hlsDogrula(m3u8, hdrs);
        if (!dogrulama) return null;
        return { ...g, m3u8, kalite: dogrulama.kalite };
      }),
    );

    for (const c of cozulmus) {
      if (!c || gorulenUrl.has(c.m3u8)) continue;
      gorulenUrl.add(c.m3u8);
      sonuc.push({
        name: AD,
        title: `${AD} · ${c.kalite} · ${c.dub ? 'Türkçe Dublaj' : 'Türkçe Altyazılı'}`,
        url: c.m3u8,
        quality: c.kalite,
        format: 'm3u8',
        isHls: true,
        isDirectVideo: true,
        oncedenDogrulandi: true,
        trSes: c.dub,
        isDual: false,
        trAltyazi: !c.dub,
        dilDurumu: c.dub ? 'dublaj' : 'altyazi',
        diller: [c.dub ? 'tr' : 'en'],
        headers: hdrs,
      });
    }

    if (sonuc.length) break;
  }

  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
