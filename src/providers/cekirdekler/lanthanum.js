/* ==========================================================================
   CinePulse — "Lanthanum" çekirdeği (birinci taraf, bağımlılıksız) — ASYA DİZİ & FİLM
   --------------------------------------------------------------------------
   0-iframe kuralı: WebdramaTurkey2 (/arama/<q>, POST /ajax/embed) ve
   AsyaFanatikleri (/?s=<q>, /dizi/... + /film/...) kaynaklarından FirePlayer
   (POST /player/index.php?data=<hash>&do=getVideo) / Sibnet / doğrudan
   .m3u8/.mp4 üzerinden yalnızca canlı HTTP 200/206 doğrulamalı akış üretir.
   Not: asyawatch.com'un four.pichive.online kapısı Cloudflare/timeout verdiği
   için aşılmaya çalışılmaz (yalnızca CF-siz doğrudan/FirePlayer gömüleri varsa
   işlenir). Loopback proxy sızıntısı gercekAkisUrl ile engellenir.
   ========================================================================== */

import {
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugPuani,
  slugla,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Lanthanum';
const KOK_WD = 'https://webdramaturkey2.com';
const KOK_AF = 'https://asyafanatikleri.vip';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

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
  let wd = KOK_WD;
  let af = KOK_AF;
  try {
    const canli = alanYaniti()?.domains?.[AD];
    if (canli && /^https?:\/\//i.test(canli)) {
      if (canli.includes('webdrama')) wd = canli.replace(/\/+$/, '');
      else if (canli.includes('asyafanatik')) af = canli.replace(/\/+$/, '');
    }
  } catch (_) {}
  return { wd, af };
}

function entitySoy(s) {
  return String(s || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const norm = (s) => sadeles(entitySoy(s))
  .replace(/\b(?:izle|izlex|turkce|altyazili|dublajli|dublaj|bl|hd)\b/gi, ' ')
  .replace(/[^a-z0-9 ]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

export function firePlayerHashCikar(embedUrl) {
  try {
    const u = new URL(String(embedUrl || '').trim());
    const dataParam = u.searchParams.get('data');
    if (dataParam && /^[a-z0-9_-]{8,}$/i.test(dataParam)) return dataParam;
    const seg = u.pathname.split('/').filter(Boolean).pop() || '';
    if (seg && !/\.php$/i.test(seg)) return seg;
  } catch (_) {}
  return '';
}

export function iframeCikar(html) {
  return [...new Set(
    [...String(html || '').matchAll(/<iframe[^>]+(?:data-src|src)=["'](https?:\/\/[^"']+)["']/gi)].map((m) => m[1].replace(/&amp;/g, '&').trim())
  )].filter((u) => !/facebook|google|youtube|youtu\.be|disqus|reklam/i.test(u));
}

export function eslesmeBul(html, kok, adaylar, tur = 'tv') {
  const urls = [];
  const seen = new Set();
  const kacisKok = kok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const yolTipi = tur === 'movie' ? '(?:film|movie)' : 'dizi';
  const re = new RegExp(`<a\\b[^>]*href=["'](${kacisKok}\\/${yolTipi}\\/[a-z0-9-]+\\/?|\\/?${yolTipi}\\/[a-z0-9-]+\\/?)["'][^>]*>([\\s\\S]{0,600}?)<\\/a>`, 'gi');
  let m;
  while ((m = re.exec(String(html || ''))) !== null) {
    const rawHref = m[1].startsWith('http') ? m[1] : `${kok}${m[1].startsWith('/') ? '' : '/'}${m[1]}`;
    const url = rawHref.replace(/\/+$/, '');
    if (seen.has(url)) continue;
    const text = entitySoy(m[2]);
    const slug = url.split('/').filter(Boolean).pop() || '';
    const nText = norm(text);
    const nSlug = norm(slug.replace(/-izlex?$/, '').replace(/-/g, ' '));
    const exact = adaylar.includes(nText) || adaylar.includes(nSlug);
    const score = Math.max(slugPuani(nText, adaylar), slugPuani(nSlug, adaylar));
    if (!exact && score < 3) continue;
    seen.add(url);
    urls.push({ url, score: exact ? 10 : score });
  }
  urls.sort((a, b) => b.score - a.score);
  return urls.slice(0, 2).map((x) => x.url);
}

async function metinFetch(url, headers, fetchFn, ms = 8500) {
  try {
    const r = await fetchFn(url, { headers, signal: zamanAsimi(ms) });
    if (!r || !r.ok) return '';
    return await r.text();
  } catch (_) {
    return '';
  }
}

async function hlsDogrula(m3u8Url, headers, fetchFn) {
  try {
    const r = await fetchFn(m3u8Url, { headers, signal: zamanAsimi(7500) });
    if (!r || !r.ok) return '';
    const body = await r.text().catch(() => '');
    if (!/#EXTM3U/.test(body.slice(0, 128))) return '';
    return gercekAkisUrl(r.url, m3u8Url);
  } catch (_) {
    return '';
  }
}

async function mp4Dogrula(mp4Url, headers, fetchFn) {
  try {
    const r = await fetchFn(mp4Url, {
      headers: { ...headers, Range: 'bytes=0-1023' },
      signal: zamanAsimi(7500),
    });
    if (!r || (!r.ok && r.status !== 206)) return '';
    const ct = String(r.headers?.get?.('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) return '';
    return gercekAkisUrl(r.url, mp4Url);
  } catch (_) {
    return '';
  }
}

async function firePlayerCoz(embedUrl, pageRef, fetchFn) {
  try {
    const u = new URL(embedUrl);
    const hash = firePlayerHashCikar(embedUrl);
    if (!hash) return null;
    const postUrl = `${u.origin}/player/index.php?data=${encodeURIComponent(hash)}&do=getVideo`;
    const r = await fetchFn(postUrl, {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        Referer: embedUrl,
        Origin: u.origin,
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: `hash=${encodeURIComponent(hash)}&r=${encodeURIComponent(pageRef)}`,
      signal: zamanAsimi(8000),
    });
    if (!r || !r.ok) return null;
    const j = await r.json().catch(() => null);
    const adayKaynaklar = [j?.videoSource, j?.securedLink]
      .map((s) => String(s || '').trim())
      .filter((s) => /^https?:\/\//i.test(s));
    if (!adayKaynaklar.length) return null;

    const headers = { 'User-Agent': UA, Referer: `${u.origin}/`, Origin: u.origin };
    for (const src of adayKaynaklar) {
      if (j?.hls || /\.m3u8|master\.txt/i.test(src)) {
        const okUrl = await hlsDogrula(src, headers, fetchFn);
        if (okUrl) return { url: okUrl, format: 'm3u8', isHls: true, headers };
      } else {
        const okUrl = await mp4Dogrula(src, headers, fetchFn);
        if (okUrl) return { url: okUrl, format: 'mp4', isHls: false, headers };
      }
    }
    return null;
  } catch (_) {
    return null;
  }
}

async function genelIframeCoz(embedUrl, pageRef, fetchFn) {
  const cleanUrl = String(embedUrl || '').replace(/&amp;/g, '&').trim();
  if (!/^https?:\/\//i.test(cleanUrl)) return null;

  if (/\/video\/[a-f0-9]{16,}/i.test(cleanUrl) || /\/player\/index\.php\?data=/i.test(cleanUrl) || /dtpasn|playerdkorea|molystream/i.test(cleanUrl)) {
    const fp = await firePlayerCoz(cleanUrl, pageRef, fetchFn);
    if (fp) return fp;
  }

  try {
    const html = await metinFetch(cleanUrl, { 'User-Agent': UA, Referer: pageRef }, fetchFn, 7500);
    if (!html || /Just a moment|cf-browser-verification|__cf_chl/i.test(html)) return null;

    const sib = html.match(/player\.src\(\[\{\s*src:\s*["']([^"']+)["']/i)?.[1];
    if (sib) {
      const tam = sib.startsWith('http') ? sib : `https://video.sibnet.ru${sib}`;
      const sh = { 'User-Agent': UA, Referer: 'https://video.sibnet.ru/' };
      const okUrl = await mp4Dogrula(tam, sh, fetchFn);
      if (okUrl) return { url: okUrl, format: 'mp4', isHls: false, headers: sh };
    }

    const m3u8 = html.replace(/\\\//g, '/').match(/https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/i)?.[0];
    if (m3u8) {
      const ori = `${new URL(cleanUrl).origin}/`;
      const mh = { 'User-Agent': UA, Referer: ori, Origin: ori.slice(0, -1) };
      const okUrl = await hlsDogrula(m3u8, mh, fetchFn);
      if (okUrl) return { url: okUrl, format: 'm3u8', isHls: true, headers: mh };
    }
  } catch (_) {}
  return null;
}

async function webdramaGetir(kok, adaylar, sorgular, tip, sezon, bolum, fetchFn) {
  if (tip === 'movie') return [];
  let diziUrl = '';
  for (const q of sorgular.slice(0, 2)) {
    const html = await metinFetch(`${kok}/arama/${encodeURIComponent(q)}`, { 'User-Agent': UA, Referer: `${kok}/` }, fetchFn, 9000);
    const eslesmeler = eslesmeBul(html, kok, adaylar, 'tv');
    if (eslesmeler[0]) { diziUrl = eslesmeler[0]; break; }
  }
  if (!diziUrl) {
    for (const q of sorgular.slice(0, 2)) {
      const s = slugla(q);
      if (!s) continue;
      for (const suffix of ['', '-izle']) {
        const test = `${kok}/dizi/${s}${suffix}/${sezon}-sezon/${bolum}-bolum`;
        const h = await metinFetch(test, { 'User-Agent': UA, Referer: `${kok}/` }, fetchFn, 7000);
        if (h && h.includes('data-embed=')) {
          const h1 = norm(entitySoy(h.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || ''));
          if (adaylar.some((a) => h1.includes(a) || a.includes(h1))) {
            diziUrl = `${kok}/dizi/${s}${suffix}`;
            break;
          }
        }
      }
      if (diziUrl) break;
    }
  }
  if (!diziUrl) return [];

  const epUrl = `${diziUrl}/${sezon}-sezon/${bolum}-bolum`;
  const epHtml = await metinFetch(epUrl, { 'User-Agent': UA, Referer: diziUrl }, fetchFn, 9000);
  if (!epHtml) return [];

  const btns = [];
  const btnRe = /<button\b[^>]*data-embed=["'](\d+)["'][^>]*>([\s\S]*?)<\/button>/gi;
  let bm;
  while ((bm = btnRe.exec(epHtml)) !== null) {
    const id = bm[1];
    const txt = entitySoy(bm[2]);
    if (!btns.some((b) => b.id === id)) {
      btns.push({ id, isDub: /dublaj/i.test(txt), label: txt });
    }
  }
  if (!btns.length) return [];

  const akislar = await Promise.all(btns.slice(0, 4).map(async (b) => {
    try {
      const embRes = await fetchFn(`${kok}/ajax/embed`, {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          Referer: epUrl,
          Origin: kok,
          'X-Requested-With': 'XMLHttpRequest',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: `id=${encodeURIComponent(b.id)}`,
        signal: zamanAsimi(7500),
      });
      if (!embRes || !embRes.ok) return null;
      const embHtml = await embRes.text();
      let iframeSrc = embHtml.match(/<iframe[^>]+src=["']([^"']+)["']/i)?.[1]?.replace(/&amp;/g, '&') || '';
      if (!iframeSrc) return null;
      if (!iframeSrc.startsWith('http')) iframeSrc = `${kok}${iframeSrc.startsWith('/') ? '' : '/'}${iframeSrc}`;

      if (iframeSrc.includes('/video.php')) {
        const vpHtml = await metinFetch(iframeSrc, { 'User-Agent': UA, Referer: epUrl }, fetchFn, 7500);
        const innerSrc = vpHtml.match(/<iframe[^>]+src=["']([^"']+)["']/i)?.[1]?.replace(/&amp;/g, '&');
        if (!innerSrc) return null;
        iframeSrc = innerSrc;
      }

      const resolved = await genelIframeCoz(iframeSrc, `${kok}/`, fetchFn);
      if (!resolved) return null;
      return { ...resolved, isDub: b.isDub };
    } catch (_) {
      return null;
    }
  }));

  return akislar.filter(Boolean);
}

async function asyaFanatikleriGetir(kok, adaylar, sorgular, tip, sezon, bolum, fetchFn) {
  let hedefUrl = '';
  for (const q of sorgular.slice(0, 2)) {
    const html = await metinFetch(`${kok}/?s=${encodeURIComponent(q)}`, { 'User-Agent': UA, Referer: `${kok}/` }, fetchFn, 9000);
    const eslesmeler = eslesmeBul(html, kok, adaylar, tip);
    if (eslesmeler[0]) { hedefUrl = eslesmeler[0]; break; }
  }
  if (!hedefUrl) return [];

  let sayfaUrl = hedefUrl;
  let sayfaHtml = '';
  if (tip === 'movie') {
    sayfaHtml = await metinFetch(sayfaUrl, { 'User-Agent': UA, Referer: `${kok}/` }, fetchFn, 9000);
  } else {
    sayfaUrl = `${hedefUrl}/sezon-${sezon}/bolum-${bolum}`;
    sayfaHtml = await metinFetch(sayfaUrl, { 'User-Agent': UA, Referer: hedefUrl }, fetchFn, 9000);
    if (!sayfaHtml || !sayfaHtml.includes('<iframe')) {
      const diziHtml = await metinFetch(hedefUrl, { 'User-Agent': UA, Referer: `${kok}/` }, fetchFn, 9000);
      const epRe = new RegExp(`href=["']([^"']*sezon[-_/]${sezon}[^"']*bolum[-_/]${bolum}[^"']*)["']`, 'i');
      const altUrl = diziHtml.match(epRe)?.[1];
      if (altUrl) {
        sayfaUrl = altUrl.startsWith('http') ? altUrl : `${kok}${altUrl}`;
        sayfaHtml = await metinFetch(sayfaUrl, { 'User-Agent': UA, Referer: hedefUrl }, fetchFn, 9000);
      }
    }
  }
  if (!sayfaHtml) return [];

  const isDubPage = /t[üu]rk[çc]e\s*dublaj/i.test(sayfaHtml.slice(0, 12000));
  const iframes = iframeCikar(sayfaHtml);
  const akislar = await Promise.all(iframes.slice(0, 4).map(async (src) => {
    const resolved = await genelIframeCoz(src, sayfaUrl, fetchFn);
    return resolved ? { ...resolved, isDub: isDubPage } : null;
  }));
  return akislar.filter(Boolean);
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1, secenekler = {}) {
  const ham = String(kimlik || '').trim();
  if (!ham) return [];

  const fetchFn = secenekler.fetchFn || globalThis.fetch;
  const tip = String(tur || '').toLowerCase() === 'movie' ? 'movie' : 'tv';
  const bilgi = await tmdbBilgi(ham, tip).catch(() => null);
  const hamBasliklar = bilgi ? adayBasliklar(bilgi) : [ham];
  if (!secenekler.fetchFn && bilgi?.tmdbId && !norm(bilgi.orijinal)) {
    try {
      const enRes = await fetchFn(
        `https://api.themoviedb.org/3/${tip}/${bilgi.tmdbId}?api_key=4e44d9029b1270a757cddc766a1bcb63&language=en-US`,
        { signal: zamanAsimi(5000) }
      );
      if (enRes?.ok) {
        const enJson = await enRes.json().catch(() => null);
        const enTitle = String(enJson?.title || enJson?.name || '').trim();
        if (enTitle && !hamBasliklar.includes(enTitle)) hamBasliklar.push(enTitle);
      }
    } catch (_) {}
  }
  const adaylar = [...new Set(hamBasliklar.map(norm).filter((s) => s.length >= 2))];
  if (!adaylar.length) return [];

  const sorgular = [...new Set(hamBasliklar.map((s) => String(s || '').trim()).filter((s) => s.length >= 2))];
  const sNo = Math.max(1, parseInt(sezon, 10) || 1);
  const bNo = Math.max(1, parseInt(bolum, 10) || 1);
  const { wd, af } = kokler();

  const [wdAkis, afAkis] = await Promise.all([
    webdramaGetir(wd, adaylar, sorgular, tip, sNo, bNo, fetchFn).catch(() => []),
    asyaFanatikleriGetir(af, adaylar, sorgular, tip, sNo, bNo, fetchFn).catch(() => []),
  ]);

  const tumu = [...wdAkis, ...afAkis];
  const cikti = [];
  const gorulen = new Set();

  for (const s of tumu) {
    if (!s?.url || gorulen.has(s.url)) continue;
    gorulen.add(s.url);
    const dilEtiket = s.isDub ? 'Türkçe Dublaj' : 'Türkçe Altyazı';
    cikti.push({
      name: AD,
      title: `${AD} Sunucu ${cikti.length + 1} · 1080p · ${dilEtiket}`,
      displayName: `${AD} Sunucu ${cikti.length + 1} · 1080p · ${dilEtiket}`,
      url: s.url,
      quality: '1080p',
      format: s.format,
      isHls: s.isHls,
      isDirectVideo: true,
      oncedenDogrulandi: true,
      etiketler: ['asya', tip === 'movie' ? 'film' : 'dizi', tip],
      diller: [s.isDub ? 'dublaj' : 'altyazi'],
      trSes: Boolean(s.isDub),
      trAltyazi: !s.isDub,
      dilDurumu: s.isDub ? 'dublaj' : 'altyazi',
      headers: s.headers,
      subtitles: [],
    });
  }

  return cikti;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;

export default { name: AD, getStreams };
