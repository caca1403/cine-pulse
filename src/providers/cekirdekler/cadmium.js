/* ==========================================================================
   CinePulse — "Cadmium" çekirdeği (birinci taraf, bağımlılıksız) — ASYA DİZİLERİ
   --------------------------------------------------------------------------
   0-iframe kuralı: WebdramaTurkey2 (/arama/<q>, POST /ajax/embed) ve
   AsyaFanatikleri (/?s=<q>) kaynaklarından FirePlayer POST do=getVideo /
   VidMoly / Ok.ru / Sibnet üzerinden yalnızca canlı doğrulanan #EXTM3U /
   MP4 akışları üretir; iframe ASLA döndürmez.
   Not: asyawatch.com'un four.pichive.online kapısı Cloudflare challenge
   döndürdüğü için aşılmaya çalışılmaz (dışlanır).
   ========================================================================== */

import {
  metinAl,
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugPuani,
  slugla,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Cadmium';
const KOK_WD = 'https://webdramaturkey2.com';
const KOK_AF = 'https://asyafanatikleri.vip';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function kokler() {
  let wd = KOK_WD;
  let af = KOK_AF;
  try {
    const canli = alanYaniti().domains[AD];
    if (canli && canli.includes('webdrama')) wd = canli.replace(/\/+$/, '');
    else if (canli && canli.includes('asyafanatik')) af = canli.replace(/\/+$/, '');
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
  .replace(/\b(?:izle|turkce|altyazili|dublajli|dublaj|bl|hd)\b/gi, ' ')
  .replace(/[^a-z0-9 ]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

function zamanAsimi(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

async function hlsDogrula(m3u8Url, headers) {
  try {
    const r = await fetch(m3u8Url, { headers, signal: zamanAsimi(7000) });
    if (!r.ok) return null;
    const body = await r.text().catch(() => '');
    if (!/#EXTM3U/.test(body.slice(0, 128))) return null;
    return r.url || m3u8Url;
  } catch (_) {
    return null;
  }
}

async function mp4Dogrula(mp4Url, headers) {
  try {
    const r = await fetch(mp4Url, { headers: { ...headers, Range: 'bytes=0-1023' }, signal: zamanAsimi(7000) });
    if (!r.ok && r.status !== 206) return false;
    const ct = String(r.headers.get('content-type') || '').toLowerCase();
    return !ct.includes('text/html') && !ct.includes('application/json');
  } catch (_) {
    return false;
  }
}

async function firePlayerCoz(embedUrl, pageRef) {
  try {
    const u = new URL(embedUrl);
    const hash = u.pathname.split('/').filter(Boolean).pop();
    if (!hash) return null;
    const postUrl = `${u.origin}/player/index.php?data=${encodeURIComponent(hash)}&do=getVideo`;
    const r = await fetch(postUrl, {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        Referer: embedUrl,
        Origin: u.origin,
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: `hash=${encodeURIComponent(hash)}&r=${encodeURIComponent(pageRef)}`,
      signal: zamanAsimi(7500),
    });
    if (!r.ok) return null;
    const j = await r.json().catch(() => null);
    const src = String(j?.videoSource || '').trim();
    if (!/^https?:\/\//i.test(src)) return null;
    const headers = { 'User-Agent': UA, Referer: `${u.origin}/`, Origin: u.origin };
    if (j?.hls || /\.m3u8|master\.txt/i.test(src)) {
      const okUrl = await hlsDogrula(src, headers);
      if (!okUrl) return null;
      return { url: okUrl, format: 'm3u8', isHls: true, headers };
    }
    if (await mp4Dogrula(src, headers)) {
      return { url: src, format: 'mp4', isHls: false, headers };
    }
    return null;
  } catch (_) {
    return null;
  }
}

async function genelIframeCoz(embedUrl, pageRef) {
  const cleanUrl = String(embedUrl || '').replace(/&amp;/g, '&').trim();
  if (!/^https?:\/\//i.test(cleanUrl)) return null;

  // FirePlayer tarzı /video/<hex> bağlantıları
  if (/\/video\/[a-f0-9]{16,}/i.test(cleanUrl) || /dtpasn|playerdkorea|pichive|molystream/i.test(cleanUrl)) {
    const fp = await firePlayerCoz(cleanUrl, pageRef);
    if (fp) return fp;
  }

  // Oynatıcı HTML'ini oku (vidmoly, ok.ru, vk, sibnet vb.)
  try {
    const html = await metinAl(cleanUrl, { ref: pageRef, ua: UA, ms: 7000 }).catch(() => '');
    if (!html) return null;

    // Sibnet doğrudan MP4
    const sib = html.match(/player\.src\(\[\{\s*src:\s*["']([^"']+)["']/i)?.[1];
    if (sib) {
      const tam = sib.startsWith('http') ? sib : `https://video.sibnet.ru${sib}`;
      const sh = { 'User-Agent': UA, Referer: 'https://video.sibnet.ru/' };
      if (await mp4Dogrula(tam, sh)) return { url: tam, format: 'mp4', isHls: false, headers: sh };
    }

    // Doğrudan .m3u8 / master.txt
    const m3u8 = html.replace(/\\\//g, '/').match(/https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/i)?.[0];
    if (m3u8) {
      const ori = `${new URL(cleanUrl).origin}/`;
      const mh = { 'User-Agent': UA, Referer: ori, Origin: ori.slice(0, -1) };
      const okUrl = await hlsDogrula(m3u8, mh);
      if (okUrl) return { url: okUrl, format: 'm3u8', isHls: true, headers: mh };
    }
  } catch (_) {}
  return null;
}

function eslesmeBul(html, kok, adaylar) {
  const urls = [];
  const seen = new Set();
  const re = new RegExp(`<a\\b[^>]*href=["'](${kok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\/dizi\\/[a-z0-9-]+\\/?|\\/?dizi\\/[a-z0-9-]+\\/?)["'][^>]*>([\\s\\S]{0,600}?)<\\/a>`, 'gi');
  let m;
  while ((m = re.exec(html)) !== null) {
    const rawHref = m[1].startsWith('http') ? m[1] : `${kok}${m[1].startsWith('/') ? '' : '/'}${m[1]}`;
    const url = rawHref.replace(/\/+$/, '');
    if (seen.has(url)) continue;
    const text = entitySoy(m[2]);
    const slug = url.split('/').filter(Boolean).pop() || '';
    const nText = norm(text);
    const nSlug = norm(slug.replace(/-izle$/, '').replace(/-/g, ' '));
    const exact = adaylar.includes(nText) || adaylar.includes(nSlug);
    const score = Math.max(slugPuani(nText, adaylar), slugPuani(nSlug, adaylar));
    if (!exact && score < 3) continue;
    seen.add(url);
    urls.push({ url, score: exact ? 10 : score });
  }
  urls.sort((a, b) => b.score - a.score);
  return urls.slice(0, 2).map((x) => x.url);
}

async function webdramaGetir(kok, adaylar, sorgular, sezon, bolum) {
  let diziUrl = '';
  for (const q of sorgular.slice(0, 2)) {
    const html = await metinAl(`${kok}/arama/${encodeURIComponent(q)}`, { ref: `${kok}/`, ua: UA, ms: 8000 }).catch(() => '');
    const eslesmeler = eslesmeBul(html, kok, adaylar);
    if (eslesmeler[0]) { diziUrl = eslesmeler[0]; break; }
  }
  if (!diziUrl) {
    for (const q of sorgular.slice(0, 2)) {
      const s = slugla(q);
      if (!s) continue;
      for (const suffix of ['', '-izle']) {
        const test = `${kok}/dizi/${s}${suffix}/${sezon}-sezon/${bolum}-bolum`;
        const h = await metinAl(test, { ref: `${kok}/`, ua: UA, ms: 6000 }).catch(() => '');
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
  const epHtml = await metinAl(epUrl, { ref: diziUrl, ua: UA, ms: 8000 }).catch(() => '');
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
      const embRes = await fetch(`${kok}/ajax/embed`, {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          Referer: epUrl,
          Origin: kok,
          'X-Requested-With': 'XMLHttpRequest',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: `id=${encodeURIComponent(b.id)}`,
        signal: zamanAsimi(7000),
      });
      if (!embRes.ok) return null;
      const embHtml = await embRes.text();
      let iframeSrc = embHtml.match(/<iframe[^>]+src=["']([^"']+)["']/i)?.[1]?.replace(/&amp;/g, '&') || '';
      if (!iframeSrc) return null;
      if (!iframeSrc.startsWith('http')) iframeSrc = `${kok}${iframeSrc.startsWith('/') ? '' : '/'}${iframeSrc}`;

      if (iframeSrc.includes('/video.php')) {
        const vpHtml = await metinAl(iframeSrc, { ref: epUrl, ua: UA, ms: 7000 }).catch(() => '');
        const innerSrc = vpHtml.match(/<iframe[^>]+src=["']([^"']+)["']/i)?.[1]?.replace(/&amp;/g, '&');
        if (!innerSrc) return null;
        iframeSrc = innerSrc;
      }

      const resolved = await genelIframeCoz(iframeSrc, `${kok}/`);
      if (!resolved) return null;
      return { ...resolved, isDub: b.isDub };
    } catch (_) {
      return null;
    }
  }));

  return akislar.filter(Boolean);
}

async function asyaFanatikleriGetir(kok, adaylar, sorgular, sezon, bolum) {
  let diziUrl = '';
  for (const q of sorgular.slice(0, 2)) {
    const html = await metinAl(`${kok}/?s=${encodeURIComponent(q)}`, { ref: `${kok}/`, ua: UA, ms: 8000 }).catch(() => '');
    const eslesmeler = eslesmeBul(html, kok, adaylar);
    if (eslesmeler[0]) { diziUrl = eslesmeler[0]; break; }
  }
  if (!diziUrl) return [];

  const epUrl = `${diziUrl}/sezon-${sezon}/bolum-${bolum}`;
  let epHtml = await metinAl(epUrl, { ref: diziUrl, ua: UA, ms: 8000 }).catch(() => '');
  if (!epHtml || !epHtml.includes('<iframe')) {
    const diziHtml = await metinAl(diziUrl, { ref: `${kok}/`, ua: UA, ms: 8000 }).catch(() => '');
    const epRe = new RegExp(`href=["']([^"']*sezon[-_/]${sezon}[^"']*bolum[-_/]${bolum}[^"']*)["']`, 'i');
    const altUrl = diziHtml.match(epRe)?.[1];
    if (altUrl) {
      epHtml = await metinAl(altUrl.startsWith('http') ? altUrl : `${kok}${altUrl}`, { ref: diziUrl, ua: UA, ms: 8000 }).catch(() => '');
    }
  }
  if (!epHtml) return [];

  const isDubPage = /t[üu]rk[çc]e\s*dublaj/i.test(epHtml.slice(0, 12000));
  const iframes = [...new Set([
    ...[...epHtml.matchAll(/<iframe[^>]+(?:data-src|src)=["'](https?:\/\/[^"']+)["']/gi)].map((m) => m[1]),
  ])].filter((u) => !/facebook|google|youtube|disqus|reklam/i.test(u));

  const akislar = await Promise.all(iframes.slice(0, 4).map(async (src) => {
    const resolved = await genelIframeCoz(src, epUrl);
    return resolved ? { ...resolved, isDub: isDubPage } : null;
  }));
  return akislar.filter(Boolean);
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1) {
  const ham = String(kimlik || '').trim();
  if (!ham) return [];

  const tip = String(tur || '').toLowerCase() === 'movie' ? 'movie' : 'tv';
  const bilgi = await tmdbBilgi(ham, tip).catch(() => null);
  const hamBasliklar = bilgi ? adayBasliklar(bilgi) : [ham];
  const adaylar = [...new Set(hamBasliklar.map(norm).filter((s) => s.length >= 2))];
  if (!adaylar.length) return [];

  const sorgular = [...new Set(hamBasliklar.map((s) => String(s || '').trim()).filter((s) => s.length >= 2))];
  const sNo = Math.max(1, parseInt(sezon, 10) || 1);
  const bNo = Math.max(1, parseInt(bolum, 10) || 1);
  const { wd, af } = kokler();

  const [wdAkis, afAkis] = tip === 'tv'
    ? await Promise.all([
        webdramaGetir(wd, adaylar, sorgular, sNo, bNo).catch(() => []),
        asyaFanatikleriGetir(af, adaylar, sorgular, sNo, bNo).catch(() => []),
      ])
    : [[], []];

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
      etiketler: ['asya', 'dizi', 'tv'],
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
