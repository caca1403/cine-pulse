/* ==========================================================================
   CinePulse — "Cobalt" çekirdeği (birinci taraf, bağımlılıksız) — ÇİZGİ DİZİ / TV
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca canlı doğrulanmış doğrudan HLS (.m3u8) veya
   doğrudan MP4 akışları üretir; iframe ASLA döndürmez.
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

const AD = 'Cobalt';
const VARSAYILAN_KOK = 'https://cizgimax.online';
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

function aramaSonuclariCikar(html, kok, adaylar) {
  const scored = [];
  const seen = new Set();
  for (const m of String(html || '').matchAll(/<a\b([^>]*\bclass=["']film-name["'][^>]*)>([^<]{1,300})<\/a>/gi)) {
    const attr = m[1];
    const href = attr.match(/\bhref=["']([^"']+)["']/i)?.[1] || '';
    if (!/^\/diziler\/[a-z0-9-]{1,150}-izle\/?$/.test(href)) continue;
    const alt = attr.match(/\bdata-alt-title=["']([^"']*)["']/i)?.[1] || '';
    const adlar = [m[2], alt].filter(Boolean).map(norm);
    const tamEslesme = adlar.some((a) => adaylar.includes(a));
    const slugEslesme = !tamEslesme && adlar.some((a) => slugPuani(a, adaylar) >= 3);
    if (!tamEslesme && !slugEslesme) continue;
    const tam = `${kok}${href.endsWith('/') ? href : `${href}/`}`;
    if (seen.has(tam)) continue;
    seen.add(tam);
    scored.push({ url: tam, score: tamEslesme ? 2 : 1 });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 6).map((x) => x.url);
}

function bolumBul(html, kok, sezon, bolum, adaylar, hedefYil) {
  const text = String(html || '');
  const ldMatches = [...text.slice(0, 40000).matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  for (const ldm of ldMatches) {
    try {
      const j = JSON.parse(ldm[1]);
      const row = Array.isArray(j) ? j.find((x) => x?.['@type'] === 'TVSeries') : (j?.['@type'] === 'TVSeries' ? j : null);
      if (row) {
        const names = [row.name, row.alternateName].filter((v) => typeof v === 'string').map(norm);
        const exact = names.some((n) => adaylar.includes(n));
        if (!exact && !names.some((n) => slugPuani(n, adaylar) >= 3)) return '';
        if (!exact && hedefYil && row.datePublished && !yilUyar(String(row.datePublished).slice(0, 4), hedefYil)) return '';
      }
    } catch (_) {}
  }

  const epRe = new RegExp(`href="(\\/[a-z0-9-]{1,200}-${sezon}-sezon-${bolum}-bolum(?:-izle)?\\/?)"`, 'i');
  const m = text.match(epRe);
  return m ? `${kok}${m[1]}` : '';
}

function sunucularCikar(html, kok) {
  const text = String(html || '');
  const idx = text.indexOf('serversByLang');
  if (idx < 0) return { drive: [], media: [], vidmoly: [] };
  const raw = text.slice(idx, idx + 61000).match(/serversByLang\s*=\s*JSON\.parse\(atob\("([A-Za-z0-9+/=\\]{4,60000})"\)\)/)?.[1];
  if (!raw) return { drive: [], media: [], vidmoly: [] };

  let lists;
  try {
    lists = JSON.parse(base64Decode(raw.replace(/\\\//g, '/')));
  } catch (_) {
    return { drive: [], media: [], vidmoly: [] };
  }

  const buckets = [
    { rows: Array.isArray(lists?.dub) ? lists.dub : [], meta: { isDub: true, dilDurumu: 'dublaj', trSes: true, trAltyazi: false, diller: ['dublaj'], labelSuffix: 'Türkçe Dublaj' } },
    { rows: Array.isArray(lists?.any) ? lists.any : [], meta: { isDub: true, dilDurumu: 'dublaj', trSes: true, trAltyazi: false, diller: ['dublaj'], labelSuffix: 'Türkçe Dublaj' } },
    { rows: Array.isArray(lists?.sub) ? lists.sub : [], meta: { isDub: false, dilDurumu: 'altyazi', trSes: false, trAltyazi: true, diller: ['altyazi'], labelSuffix: 'Türkçe Altyazı' } },
  ];

  const drive = [];
  const media = [];
  const vidmoly = [];
  const seen = new Set();

  for (const bucket of buckets) {
    for (const s of bucket.rows.slice(0, 20)) {
      if (!s || typeof s.label !== 'string') continue;
      const lbl = s.label.trim();
      const sLang = String(s.lang || '').toLowerCase();
      const meta = sLang === 'sub'
        ? { isDub: false, dilDurumu: 'altyazi', trSes: false, trAltyazi: true, diller: ['altyazi'], labelSuffix: 'Türkçe Altyazı' }
        : bucket.meta;

    if (s.type === 'media' && typeof s.streamUrl === 'string' && /^\/api\/stream\/media\//.test(s.streamUrl)) {
        const u = s.streamUrl.includes('format=') ? `${kok}${s.streamUrl}` : `${kok}${s.streamUrl}&format=.m3u8`;
        const fallback = typeof s.fallbackSrc === 'string' && /^\/oynat\/\?t=/.test(s.fallbackSrc) ? `${kok}${s.fallbackSrc}` : '';
        if (!seen.has(u) && media.length < 3) {
          seen.add(u);
          media.push({ url: u, fallback, meta });
        }
      } else if (typeof s.src === 'string' && /^\/oynat\/\?t=/.test(s.src)) {
        const u = `${kok}${s.src}`;
        if (/\bdrive\b/i.test(lbl)) {
          if (!seen.has(u) && drive.length < 4) {
            seen.add(u);
            drive.push({ url: u, meta });
          }
        } else if (!seen.has(u) && vidmoly.length < 5) {
          seen.add(u);
          vidmoly.push({ url: u, label: lbl, meta });
        }
      }
    }
  }
  return { drive, media, vidmoly };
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
      url: mr.url || m3u8Url,
      kalite: kaliteEtiket(master) || '1080p',
    };
  } catch (_) {
    return null;
  }
}

async function driveCoz(oynatUrl, bolumUrl, meta) {
  try {
    const html = await metinAl(oynatUrl, { ref: bolumUrl, ua: UA, ms: 7000 });
    if (!html) return null;
    const id = String(html).match(/https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{20,100})\/preview/)?.[1]
      || String(html).match(/drive\.google\.com\/open\?id=([A-Za-z0-9_-]{20,100})/)?.[1]
      || String(html).match(/https:\/\/drive\.usercontent\.google\.com\/download\?id=([A-Za-z0-9_-]{20,100})/)?.[1];
    if (!id) return null;
    const dlUrl = `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;
    const r = await fetch(dlUrl, {
      headers: { 'User-Agent': UA, Range: 'bytes=0-1023' },
      signal: zamanAsimi(7000),
    });
    if (!r.ok && r.status !== 206) return null;
    const ct = String(r.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html')) return null;
    return {
      name: AD,
      title: `${AD} MP4 · ${meta.labelSuffix}`,
      displayName: `${AD} MP4 · ${meta.labelSuffix}`,
      url: dlUrl,
      quality: '1080p',
      format: 'mp4',
      isHls: false,
      isDirectVideo: true,
      oncedenDogrulandi: true,
      proxyGerekmez: true,
      diller: meta.diller,
      trSes: meta.trSes,
      trAltyazi: meta.trAltyazi,
      dilDurumu: meta.dilDurumu,
      headers: { 'User-Agent': UA },
      subtitles: [],
    };
  } catch (_) {
    return null;
  }
}

async function mp4Dogrula(mp4Url, headers) {
  try {
    const r = await fetch(mp4Url, {
      headers: { ...headers, Range: 'bytes=0-1023' },
      signal: zamanAsimi(7000),
    });
    if (!r.ok && r.status !== 206) return false;
    const ct = String(r.headers.get('content-type') || '').toLowerCase();
    return !ct.includes('text/html') && !ct.includes('application/json');
  } catch (_) {
    return false;
  }
}

async function byseCoz(embedUrl) {
  try {
    const u = new URL(embedUrl);
    const code = u.pathname.split('/').filter(Boolean).pop();
    if (!code || typeof crypto === 'undefined' || !crypto.subtle) return null;
    const r = await fetch(`${u.origin}/api/videos/${encodeURIComponent(code)}`, {
      headers: { 'User-Agent': UA, Referer: embedUrl, Accept: 'application/json' },
      signal: zamanAsimi(6000),
    });
    if (!r.ok) return null;
    const v = await r.json().catch(() => null);
    const pb = v?.playback;
    if (!pb?.iv || !pb?.payload || !Array.isArray(pb?.key_parts)) return null;
    const b64u = (s) => {
      const b = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
      const bin = atob(b + '='.repeat((4 - (b.length % 4)) % 4));
      return Uint8Array.from(bin, (c) => c.charCodeAt(0));
    };
    const n = parseInt(pb.version, 10);
    const p1 = pb.key_parts[n - 1];
    const p2 = pb.key_parts[31 - n - 1];
    const secilen = (p1 && p2) ? [p1, p2].map(b64u) : pb.key_parts.map(b64u);
    const rawKey = new Uint8Array(secilen.reduce((a, p) => a + p.length, 0));
    let off = 0;
    for (const p of secilen) { rawKey.set(p, off); off += p.length; }
    const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['decrypt']);
    const dec = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64u(pb.iv) }, key, b64u(pb.payload));
    const data = JSON.parse(new TextDecoder().decode(dec));
    const src = (data?.sources || []).find((s) => /\.m3u8/i.test(String(s?.url || ''))) || data?.sources?.[0];
    if (!src?.url) return null;
    return {
      url: src.url,
      ref: `${u.origin}/`,
      kalite: src.label || (src.height ? `${src.height}p` : '1080p'),
    };
  } catch (_) {
    return null;
  }
}

async function vidmolyCoz(oynatUrl, bolumUrl, meta) {
  try {
    const r = await fetch(oynatUrl, { headers: { 'User-Agent': UA, Referer: bolumUrl }, signal: zamanAsimi(7000) });
    if (!r.ok) return null;
    const finalUrl = r.url || oynatUrl;
    const html = await r.text();
    if (!html) return null;

    if (/byse|filemoon|fmoon/i.test(finalUrl) || /Byse Frontend/i.test(html)) {
      const b = await byseCoz(finalUrl);
      if (b?.url) {
        const bh = { 'User-Agent': UA, Referer: b.ref };
        const res = await hlsDogrula(b.url, bh);
        if (res) {
          return {
            name: AD,
            title: `${AD} ${res.kalite} · ${meta.labelSuffix}`,
            displayName: `${AD} ${res.kalite} · ${meta.labelSuffix}`,
            url: res.url,
            quality: res.kalite,
            format: 'm3u8',
            isHls: true,
            isDirectVideo: true,
            oncedenDogrulandi: true,
            etiketler: ['cizgifilm', 'tv'],
            diller: meta.diller,
            trSes: meta.trSes,
            trAltyazi: meta.trAltyazi,
            dilDurumu: meta.dilDurumu,
            headers: bh,
            subtitles: [],
          };
        }
      }
    }

    let originRef = `${new URL(finalUrl).origin}/`;
    if (/okcdn\.ru|dzen\.ru/i.test(html)) originRef = 'https://dzen.ru/';
    else if (/vidmoly/i.test(html) || /vidmoly/i.test(finalUrl)) originRef = 'https://vidmoly.me/';
    else if (/sibnet\.ru/i.test(html)) {
      const sib = html.match(/player\.src\(\[\{\s*src:\s*["']([^"']+)["']/i)?.[1];
      if (sib) {
        const tam = sib.startsWith('http') ? sib : `https://video.sibnet.ru${sib}`;
        const sh = { 'User-Agent': UA, Referer: 'https://video.sibnet.ru/' };
        if (await mp4Dogrula(tam, sh)) {
          return {
            name: AD,
            title: `${AD} MP4 · ${meta.labelSuffix}`,
            displayName: `${AD} MP4 · ${meta.labelSuffix}`,
            url: tam,
            quality: '720p',
            format: 'mp4',
            isHls: false,
            isDirectVideo: true,
            oncedenDogrulandi: true,
            etiketler: ['cizgifilm', 'tv'],
            diller: meta.diller,
            trSes: meta.trSes,
            trAltyazi: meta.trAltyazi,
            dilDurumu: meta.dilDurumu,
            headers: sh,
            subtitles: [],
          };
        }
      }
    }

    const m3u8 = String(html).replace(/\\\//g, '/').match(/https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/i)?.[0];
    if (!m3u8) return null;
    const h1 = { 'User-Agent': UA, Referer: originRef, Origin: originRef.replace(/\/$/, '') };
    let res = await hlsDogrula(m3u8, h1);
    let finalHeaders = h1;
    if (!res) {
      const h2 = { 'User-Agent': UA, Referer: oynatUrl };
      res = await hlsDogrula(m3u8, h2);
      finalHeaders = h2;
    }
    if (!res) return null;
    return {
      name: AD,
      title: `${AD} ${res.kalite} · ${meta.labelSuffix}`,
      displayName: `${AD} ${res.kalite} · ${meta.labelSuffix}`,
      url: res.url,
      quality: res.kalite,
      format: 'm3u8',
      isHls: true,
      isDirectVideo: true,
      oncedenDogrulandi: true,
      etiketler: ['cizgifilm', 'tv'],
      diller: meta.diller,
      trSes: meta.trSes,
      trAltyazi: meta.trAltyazi,
      dilDurumu: meta.dilDurumu,
      headers: finalHeaders,
      subtitles: [],
    };
  } catch (_) {
    return null;
  }
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1) {
  if (tur !== 'tv') return [];
  const bilgi = await tmdbBilgi(kimlik, 'tv');
  const hamBasliklar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '')];
  const adaylar = [...new Set(hamBasliklar.map(norm).filter((s) => s.length > 1))];
  if (!adaylar.length) return [];

  const kok = kokAl();
  const duzOrijinal = String(bilgi?.orijinal || '').replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim();
  const sorgular = [...new Set([bilgi?.orijinal, duzOrijinal, ...hamBasliklar].map((s) => String(s || '').trim()).filter((s) => s.length > 1))].slice(0, 3);

  let bolumUrl = '';
  const denenen = new Set();

  for (const q of sorgular) {
    const aramaHtml = await metinAl(`${kok}/ara/?q=${encodeURIComponent(q)}`, { ref: `${kok}/`, ua: UA, ms: 9000 });
    const diziUrls = aramaSonuclariCikar(aramaHtml, kok, adaylar);
    for (const dUrl of diziUrls) {
      if (denenen.has(dUrl)) continue;
      denenen.add(dUrl);
      const diziHtml = await metinAl(dUrl, { ref: `${kok}/`, ua: UA, ms: 9000 });
      const ep = bolumBul(diziHtml, kok, sezon, bolum, adaylar, bilgi?.yil);
      if (ep) {
        bolumUrl = ep;
        break;
      }
    }
    if (bolumUrl) break;
  }

  if (!bolumUrl) return [];
  const epHtml = await metinAl(bolumUrl, { ref: `${kok}/`, ua: UA, ms: 9000 });
  if (!epHtml) return [];

  const { drive, media, vidmoly } = sunucularCikar(epHtml, kok);
  const mediaHeaders = { 'User-Agent': UA, Referer: `${kok}/`, Origin: kok };

  const jobs = [];
  for (const item of media) {
    jobs.push(
      hlsDogrula(item.url, mediaHeaders).then(async (res) => {
        if (res) {
          return {
            name: AD,
            title: `${AD} ${res.kalite} · ${item.meta.labelSuffix}`,
            displayName: `${AD} ${res.kalite} · ${item.meta.labelSuffix}`,
            url: res.url,
            quality: res.kalite,
            format: 'm3u8',
            isHls: true,
            isDirectVideo: true,
            oncedenDogrulandi: true,
            etiketler: ['cizgifilm', 'tv'],
            diller: item.meta.diller,
            trSes: item.meta.trSes,
            trAltyazi: item.meta.trAltyazi,
            dilDurumu: item.meta.dilDurumu,
            headers: mediaHeaders,
            subtitles: [],
          };
        }
        return item.fallback ? vidmolyCoz(item.fallback, bolumUrl, item.meta) : null;
      })
    );
  }
  for (const item of vidmoly) {
    jobs.push(vidmolyCoz(item.url, bolumUrl, item.meta));
  }
  for (const item of drive) {
    jobs.push(driveCoz(item.url, bolumUrl, item.meta));
  }

  const out = (await Promise.all(jobs)).filter(Boolean);
  return out;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;

export default { name: AD, getStreams };
