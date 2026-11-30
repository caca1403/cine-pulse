/* ==========================================================================
   CinePulse — "Iron" çekirdeği (birinci taraf, bağımlılıksız) — FİLM + DİZİ
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca canlı doğrulanmış (#EXTM3U + alt liste + ilk
   segment HTTP 200/206) doğrudan HLS akışı üretir; iframe ASLA döndürmez.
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
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Iron';
const VARSAYILAN_KOK = 'https://filmekseni.pro';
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

function base64Decode(b64) {
  try {
    if (typeof Buffer !== 'undefined') return Buffer.from(String(b64), 'base64').toString('utf8');
    if (typeof atob === 'function') {
      const bin = atob(String(b64));
      return decodeURIComponent(
        Array.from(bin, (c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0')).join('')
      );
    }
  } catch (_) {}
  return '';
}

function entitySoy(s) {
  return String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

const norm = (s) => sadeles(entitySoy(String(s || ''))).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

function turkceSlug(baslik) {
  return sadeles(String(baslik || ''))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function eslesmePuani(oge, adaylar, hedefYil, dizi) {
  const tip = String(oge?.contentableType || '');
  if (dizi ? !/series/i.test(tip) : !/movie/i.test(tip)) return 0;
  const baslik = norm(oge?.title || '');
  if (!baslik) return 0;
  let p = 0;
  if (adaylar.some((a) => a === baslik)) p = 12;
  else {
    const sp = Math.max(0, ...adaylar.map((a) => slugPuani(baslik, [a])));
    if (sp >= 3) p = 8;
    else if (sp >= 2) p = 5;
  }
  if (!p) return 0;
  if (hedefYil && oge?.releaseYear && !yilUyar(oge.releaseYear, hedefYil)) p -= 5;
  return p;
}

function playerVerisiCikar(html) {
  const m = String(html || '').match(/x-data="videoPlayerData\(JSON\.parse\('([^']+)'\)/);
  if (!m) return null;
  const decoded = m[1]
    .replace(/\\u0022/g, '"')
    .replace(/\\u0027/g, "'")
    .replace(/\\\\/g, '\\');
  try { return JSON.parse(decoded); } catch (_) { return null; }
}

function embedAdaylari(playerData) {
  const dual = Array.isArray(playerData?.dual) ? playerData.dual : [];
  const out = [];
  const seen = new Set();
  for (const item of dual) {
    if (out.length >= 4) break;
    const tmpl = base64Decode(item?.template || '');
    const um = tmpl.match(/data-src="([^"]+)"/);
    if (!um) continue;
    let url = um[1]
      .replace(/\{slug\}/g, item?.service_slug || '')
      .replace(/\{url\}/g, item?.link || '');
    if (url.startsWith('//')) url = `https:${url}`;
    if (!/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);
    out.push({
      url,
      servis: String(item?.service_name || ''),
      not: String(item?.note || ''),
      kalite: String(item?.quality || ''),
    });
  }
  return out;
}

async function hlsDogrula(m3u8Url, headers) {
  try {
    const mr = await fetch(m3u8Url, { headers, signal: zamanAsimi(7000) });
    if (!mr.ok) return null;
    const master = await mr.text();
    if (!/#EXTM3U/.test(master.slice(0, 300))) return null;

    let childUrl = m3u8Url;
    let childTxt = master;
    if (/#EXT-X-STREAM-INF/i.test(master)) {
      const childRel = master.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
      if (!childRel) return null;
      childUrl = new URL(childRel, m3u8Url).href;
      const cr = await fetch(childUrl, { headers, signal: zamanAsimi(7000) });
      if (!cr.ok) return null;
      childTxt = await cr.text();
      if (!/#EXTM3U/.test(childTxt.slice(0, 300))) return null;
    }

    const segRel = childTxt.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
    if (!segRel) return null;
    const segUrl = new URL(segRel, childUrl).href;
    const sr = await fetch(segUrl, {
      headers: { ...headers, Range: 'bytes=0-1023' },
      signal: zamanAsimi(7000),
    });
    if (!sr.ok && sr.status !== 206) return null;
    const ct = String(sr.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) return null;

    return {
      kalite: kaliteEtiket(master) || '1080p',
    };
  } catch (_) {
    return null;
  }
}

async function embedCoz(embed, kok) {
  const html = await metinAl(embed.url, { ref: `${kok}/`, ua: UA, ms: 9000 });
  if (!html) return null;
  const m = String(html).match(/\.setup\(JSON\.parse\('([^']+)'\)\)/);
  if (!m) return null;
  const rawJson = m[1].replace(/\\u0022/g, '"').replace(/\\\\\//g, '/').replace(/\\\\/g, '\\');
  let config;
  try {
    config = JSON.parse(rawJson);
  } catch (_) {
    try { config = JSON.parse(m[1]); } catch (__) { return null; }
  }
  if (!config?.file || !/^https?:\/\//i.test(config.file)) return null;

  let embedOrigin = '';
  try { embedOrigin = new URL(embed.url).origin; } catch (_) { embedOrigin = kok; }
  const mediaHeaders = {
    'User-Agent': UA,
    Referer: `${embedOrigin}/`,
    Origin: embedOrigin,
  };

  const dogrulama = await hlsDogrula(config.file, mediaHeaders);
  if (!dogrulama) return null;

  const subtitles = [];
  const tracks = Array.isArray(config.tracks) ? config.tracks : [];
  for (const t of tracks) {
    if (!t?.file) continue;
    const fLow = String(t.file).toLowerCase();
    const lbl = String(t.label || '');
    const lang = (/tur|_tr\b|\.tr\./i.test(fLow) || /türk|turk|tr/i.test(lbl))
      ? 'tr'
      : ((/eng|_en\b|\.en\./i.test(fLow) || /ingiliz|english|\ben\b/i.test(lbl)) ? 'en' : 'und');
    subtitles.push({
      url: t.file,
      language: lang,
      name: lbl || (lang === 'tr' ? 'Türkçe' : lang === 'en' ? 'İngilizce' : 'Altyazı'),
      lang,
      headers: mediaHeaders,
    });
  }

  const hay = `${embed.servis} ${embed.not}`;
  const dublaj = /dublaj|dual/i.test(hay);
  const trAlt = subtitles.some((s) => s.lang === 'tr');
  const diller = [];
  if (dublaj) diller.push('dublaj');
  if (trAlt || /altyaz/i.test(hay) || !dublaj) diller.push('altyazi');
  const dilDurumu = (dublaj && trAlt) ? 'cift' : (dublaj ? 'dublaj' : 'altyazi');
  const dilEtiketi = dilDurumu === 'cift'
    ? 'Çift Ses (Dublaj + Altyazı)'
    : (dilDurumu === 'dublaj' ? 'Türkçe Dublaj' : 'Türkçe Altyazı');
  const kalite = embed.kalite || dogrulama.kalite || '1080p';

  return {
    name: AD,
    title: `${AD} ${kalite} · ${dilEtiketi}`,
    displayName: `${AD} ${kalite} · ${dilEtiketi}`,
    url: config.file,
    quality: kalite,
    format: 'm3u8',
    isHls: true,
    isDirectVideo: true,
    oncedenDogrulandi: true,
    diller,
    trSes: dublaj,
    trAltyazi: trAlt,
    dilDurumu,
    headers: mediaHeaders,
    subtitles,
  };
}

export async function getStreams(kimlik, tur = 'movie', sezon = 1, bolum = 1) {
  const dizi = tur === 'tv';
  const bilgi = await tmdbBilgi(kimlik, tur);
  const hamBasliklar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '')];
  const adaylar = [...new Set(hamBasliklar.map(norm).filter((s) => s.length > 1))];
  if (!adaylar.length) return [];

  const kok = kokAl();
  const sorgular = [...new Set(hamBasliklar.map((s) => String(s || '').trim()).filter((s) => s.length > 1))].slice(0, 4);

  let enIyi = null;
  let enIyiPuan = 0;

  for (const q of sorgular) {
    const j = await jsonAl(`${kok}/api/search?q=${encodeURIComponent(q)}`, { ref: `${kok}/`, ua: UA, ms: 8000 });
    const liste = Array.isArray(j?.data) ? j.data : [];
    for (const oge of liste) {
      const p = eslesmePuani(oge, adaylar, bilgi?.yil, dizi);
      if (p > enIyiPuan) {
        enIyiPuan = p;
        enIyi = oge;
      }
    }
    if (enIyiPuan >= 10) break;
  }

  let slug = enIyi?.slug || '';
  if (!slug && dizi) {
    // Dizi sitemap yedeği
    const xml = await metinAl(`${kok}/sitemap.series.1.xml`, { ref: `${kok}/`, ua: UA, ms: 7000 });
    if (xml) {
      const slugs = [...xml.matchAll(/<loc>https?:\/\/[^/]+\/dizi\/([a-z0-9-]+)\/?<\/loc>/gi)].map((m) => m[1]);
      const wanted = [...new Set(hamBasliklar.map(turkceSlug).filter(Boolean))];
      const hit = slugs.find((s) => wanted.includes(s)) || slugs.find((s) => wanted.some((w) => s.startsWith(w)));
      if (hit) slug = `dizi/${hit}`;
    }
  }
  if (!slug) return [];

  const sayfaUrl = dizi
    ? `${kok}/${slug.replace(/^\/+|\/+$/g, '')}/sezon-${sezon}/bolum-${bolum}/`
    : `${kok}/${slug.replace(/^\/+|\/+$/g, '')}/`;

  let html = await metinAl(sayfaUrl, { ref: `${kok}/`, ua: UA, ms: 9000 });
  let playerData = playerVerisiCikar(html);

  if (!playerData && dizi) {
    const diziHtml = await metinAl(`${kok}/${slug.replace(/^\/+|\/+$/g, '')}/`, { ref: `${kok}/`, ua: UA, ms: 9000 });
    const epMatch = String(diziHtml || '').match(
      new RegExp(`href="([^"]*\\/dizi\\/[a-z0-9-]+\\/sezon-${sezon}\\/bolum-${bolum}[^"]*)"`, 'i')
    );
    if (epMatch) {
      const epHref = epMatch[1].startsWith('http') ? epMatch[1] : `${kok}${epMatch[1].startsWith('/') ? '' : '/'}${epMatch[1]}`;
      html = await metinAl(epHref, { ref: `${kok}/`, ua: UA, ms: 9000 });
      playerData = playerVerisiCikar(html);
    }
  }

  if (!playerData) return [];
  const embeds = embedAdaylari(playerData);
  if (!embeds.length) return [];

  const sonuclar = await Promise.all(embeds.map((em) => embedCoz(em, kok).catch(() => null)));
  return sonuclar.filter(Boolean);
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;

export default { name: AD, getStreams };
