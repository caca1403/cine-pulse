/* ==========================================================================
   CinePulse — "Tellurium" çekirdeği (birinci taraf, bağımlılıksız) — ÇİZGİ FİLM / ÇOCUK
   --------------------------------------------------------------------------
   0-iframe kuralı: MinikaGO ve MinikaCocuk /programlar + /webtv kataloglarından
   yalnızca canlı HTTP 200/206 Range-doğrulamalı doğrudan MP4/HLS akışları üretir.
   Ölü/erişilemeyen adaylar (cizgivedizi.com timeout, cizgisite.com NXDOMAIN)
   dürüstçe dışlanmıştır.
   ========================================================================== */

import {
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugPuani,
  slugla,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Tellurium';
const VARSAYILAN_GO = 'https://www.minikago.com.tr';
const VARSAYILAN_COCUK = 'https://www.minikacocuk.com.tr';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const KATALOG_TTL_MS = 30 * 60 * 1000;

let katalogCache = null;
let katalogCacheAt = 0;

function zamanAsimi(ms) {
  try {
    return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(ms)
      : undefined;
  } catch (_) {
    return undefined;
  }
}

export function gercekAkisUrl(yanitUrl, hedefUrl) {
  const u = String(yanitUrl || '').trim();
  if (!u || /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//i.test(u) || /\/api\/(?:hls_)?proxy\b/i.test(u)) {
    return String(hedefUrl || '').trim();
  }
  return u;
}

function kokler() {
  const liste = [VARSAYILAN_GO, VARSAYILAN_COCUK];
  try {
    const canli = alanYaniti()?.domains?.[AD];
    if (canli && /^https?:\/\//i.test(canli)) {
      const temiz = canli.replace(/\/+$/, '');
      if (!liste.includes(temiz)) liste.unshift(temiz);
    }
  } catch (_) {}
  return [...new Set(liste)];
}

function htmlTemizle(s) {
  return String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const norm = (s) => sadeles(htmlTemizle(s))
  .replace(/[^a-z0-9 ]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

function slugInsan(slug) {
  return String(slug || '').replace(/[-_]+/g, ' ').trim();
}

export function katalogAyristir(html, origin) {
  const liste = [];
  const gorulen = new Set();
  const re = /<a\b[^>]*href=["'](?:https?:\/\/[^"'/]+)?(\/programlar\/([a-z0-9-]+))["'][^>]*>([\s\S]{0,800}?)<\/a>/gi;
  let m;
  while ((m = re.exec(String(html || ''))) !== null) {
    const slug = m[2];
    const inner = m[3] || '';
    const alt = inner.match(/\balt=["']([^"']+)["']/i)?.[1] || '';
    const titleAttr = inner.match(/\btitle=["']([^"']+)["']/i)?.[1] || '';
    const title = htmlTemizle(inner) || htmlTemizle(alt) || htmlTemizle(titleAttr) || slugInsan(slug);
    const key = `${origin}|${slug}`;
    if (gorulen.has(key)) continue;
    gorulen.add(key);
    liste.push({
      origin,
      slug,
      title,
      normTitle: norm(title),
      normSlug: norm(slugInsan(slug)),
    });
  }
  return liste;
}

export function bolumYollariAyristir(html, slug) {
  const yollar = [];
  const kacisSlug = String(slug || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const epRe = new RegExp(`href=["'](?:https?:\\/\\/[^"'/]+)?(\\/webtv\\/${kacisSlug}\\/bolum\\/[a-z0-9-]+)["']`, 'gi');
  let m;
  while ((m = epRe.exec(String(html || ''))) !== null) {
    if (!yollar.includes(m[1])) yollar.push(m[1]);
  }
  return yollar;
}

export function medyaAdaylariAyristir(html) {
  const adaylar = [...new Set(
    String(html || '').match(/https?:\/\/[^"'\s\\<>]+(?:\.mp4|\.m3u8)[^"'\s\\<>]*/gi) || []
  )].filter((u) => !/fragman|tanitim|reklam/i.test(u));

  adaylar.sort((a, b) => {
    const pa = (/\.mp4/i.test(a) ? 2 : 1) + (/1080p/i.test(a) ? 2 : (/720p/i.test(a) ? 1 : 0));
    const pb = (/\.mp4/i.test(b) ? 2 : 1) + (/1080p/i.test(b) ? 2 : (/720p/i.test(b) ? 1 : 0));
    return pb - pa;
  });
  return adaylar;
}

async function metinFetch(url, headers, fetchFn, ms = 9000) {
  try {
    const r = await fetchFn(url, { headers, signal: zamanAsimi(ms) });
    if (!r || !r.ok) return '';
    return await r.text();
  } catch (_) {
    return '';
  }
}

async function katalogYukle(fetchFn, bypassCache = false) {
  if (!bypassCache && katalogCache && Date.now() - katalogCacheAt < KATALOG_TTL_MS && katalogCache.length > 0) {
    return katalogCache;
  }
  const liste = [];
  const gorulen = new Set();
  await Promise.all(kokler().map(async (origin) => {
    const html = await metinFetch(`${origin}/programlar`, { 'User-Agent': UA, Referer: `${origin}/` }, fetchFn, 9000);
    if (!html) return;
    for (const item of katalogAyristir(html, origin)) {
      const key = `${item.origin}|${item.slug}`;
      if (gorulen.has(key)) continue;
      gorulen.add(key);
      liste.push(item);
    }
  }));
  if (!bypassCache && liste.length > 0) {
    katalogCache = liste;
    katalogCacheAt = Date.now();
  }
  return liste;
}

async function mp4Dogrula(mp4Url, headers, fetchFn) {
  try {
    const r = await fetchFn(mp4Url, {
      headers: { ...headers, Range: 'bytes=0-1023' },
      signal: zamanAsimi(7000),
    });
    if (!r || (!r.ok && r.status !== 206)) return '';
    const ct = String(r.headers?.get?.('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) return '';
    return gercekAkisUrl(r.url, mp4Url);
  } catch (_) {
    return '';
  }
}

async function m3u8Dogrula(m3u8Url, headers, fetchFn) {
  try {
    const r = await fetchFn(m3u8Url, { headers, signal: zamanAsimi(7000) });
    if (!r || !r.ok) return '';
    const body = await r.text().catch(() => '');
    if (!/#EXTM3U/.test(body.slice(0, 128))) return '';
    return gercekAkisUrl(r.url, m3u8Url);
  } catch (_) {
    return '';
  }
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1, secenekler = {}) {
  const ham = String(kimlik || '').trim();
  if (!ham) return [];

  const fetchFn = secenekler.fetchFn || globalThis.fetch;
  const tip = String(tur || '').toLowerCase() === 'movie' ? 'movie' : 'tv';
  const bilgi = await tmdbBilgi(ham, tip).catch(() => null);
  const hamBasliklar = bilgi ? adayBasliklar(bilgi) : [ham];
  const normAdaylar = [...new Set(hamBasliklar.map(norm).filter((s) => s.length >= 2))];
  const slugAdaylari = [...new Set(hamBasliklar.map(slugla).filter((s) => s.length >= 2))];
  if (!normAdaylar.length && !slugAdaylari.length) return [];

  const bNo = Math.max(1, parseInt(bolum, 10) || 1);
  const katalog = await katalogYukle(fetchFn, Boolean(secenekler.fetchFn));
  if (!katalog.length) return [];

  const adayProgramlar = [];
  for (const prog of katalog) {
    let puan = 0;
    if (normAdaylar.includes(prog.normTitle) || normAdaylar.includes(prog.normSlug) || slugAdaylari.includes(prog.slug)) {
      puan = 10;
    } else {
      const s = Math.max(slugPuani(prog.normTitle, normAdaylar), slugPuani(prog.normSlug, normAdaylar));
      if (s >= 3) puan = s;
    }
    if (puan > 0) adayProgramlar.push({ ...prog, puan });
  }
  adayProgramlar.sort((a, b) => b.puan - a.puan);
  const secilenler = adayProgramlar.slice(0, 2);
  if (!secilenler.length) return [];

  const cikti = [];
  const gorulenUrl = new Set();

  for (const prog of secilenler) {
    const hdr = { 'User-Agent': UA, Referer: `${prog.origin}/` };
    const webtvUrl = `${prog.origin}/webtv/${prog.slug}`;
    let epYollar = bolumYollariAyristir(
      await metinFetch(webtvUrl, { ...hdr, Referer: `${prog.origin}/programlar/${prog.slug}` }, fetchFn, 8000),
      prog.slug
    );
    if (!epYollar.length) {
      epYollar = bolumYollariAyristir(
        await metinFetch(`${prog.origin}/programlar/${prog.slug}`, hdr, fetchFn, 8000),
        prog.slug
      );
    }
    if (!epYollar.length) continue;

    const bolumRegex = new RegExp(`(?:^|[-_])${bNo}(?:$|[-_]|-bolum|bolum)`, 'i');
    const hedefYol = epYollar.find((y) => bolumRegex.test(y)) || epYollar[bNo - 1] || epYollar[0];
    const epUrl = `${prog.origin}${hedefYol}`;
    const epHtml = await metinFetch(epUrl, { ...hdr, Referer: webtvUrl }, fetchFn, 8000);
    if (!epHtml) continue;

    const medyaAdaylari = medyaAdaylariAyristir(epHtml);
    for (const adayUrl of medyaAdaylari.slice(0, 3)) {
      if (gorulenUrl.has(adayUrl)) continue;
      const isHls = /\.m3u8(?:\?|$)/i.test(adayUrl);
      const dogrulanmisUrl = isHls
        ? await m3u8Dogrula(adayUrl, hdr, fetchFn)
        : await mp4Dogrula(adayUrl, hdr, fetchFn);
      if (!dogrulanmisUrl || gorulenUrl.has(dogrulanmisUrl)) continue;
      gorulenUrl.add(dogrulanmisUrl);
      const kalite = /1080p/i.test(dogrulanmisUrl) ? '1080p' : (/720p/i.test(dogrulanmisUrl) ? '720p' : 'HD');
      cikti.push({
        name: AD,
        title: `${AD} Sunucu ${cikti.length + 1} · ${kalite} · Türkçe Dublaj`,
        displayName: `${AD} Sunucu ${cikti.length + 1} · ${kalite} · Türkçe Dublaj`,
        url: dogrulanmisUrl,
        quality: kalite,
        format: isHls ? 'm3u8' : 'mp4',
        isHls,
        isDirectVideo: true,
        oncedenDogrulandi: true,
        proxyGerekmez: true,
        etiketler: ['cizgifilm', 'cocuk', tip],
        diller: ['dublaj'],
        trSes: true,
        trAltyazi: false,
        dilDurumu: 'dublaj',
        headers: hdr,
        subtitles: [],
      });
      break;
    }
  }

  return cikti;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;

export default { name: AD, getStreams };
