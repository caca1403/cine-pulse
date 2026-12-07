/* ==========================================================================
   CinePulse — "Rhodium" çekirdeği (birinci taraf, bağımlılıksız) — DİZİ
   --------------------------------------------------------------------------
   DDizi (www.ddizi.tel) yerli dizi sağlayıcısı.
   0-iframe kuralı: yalnızca canlı doğrulanmış HTTP 200/206 doğrudan MP4 veya
   HLS akışı üretir; ham iframe URL'si ASLA döndürmez.

   Akış:
     • Arama: POST {kok}/arama/ (arama=<başlık>) → /diziler/... eşleştirme
     • Dizi sayfası + sayfalama (sayfa-N) üzerinden hedef bölüm (/izle/...)
     • Bölüm sayfasındaki doğrudan .m3u8/.mp4 veya YouTube embed ID'sinden
       youtubei/v1/player (Android istemcisi) ile doğrudan MP4/HLS çözümü
     • Canlı doğrulama: Range bytes=0-1023 HTTP 200/206 (>= 16B)
   ========================================================================== */

import {
  metinAl,
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugPuani,
  kaliteEtiket,
  zamanAsimi,
} from '../ortakCekirdek.js';
import { alanYaniti, alanAdaylari } from '../alanlar.js';

const AD = 'Rhodium';
const VARSAYILAN_KOK = 'https://www.ddizi.tel';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';
const YT_ANDROID_UA = 'com.google.android.youtube/20.10.38 (Linux; U; Android 11) gzip';
const YT_KEY = 'AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8';

const norm = (s) => sadeles(String(s || '')).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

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

function tamUrl(kok, href) {
  const s = String(href || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('//')) return `https:${s}`;
  return `${kok}${s.startsWith('/') ? '' : '/'}${s}`;
}

async function mp4Dogrula(url, headers) {
  try {
    const r = await fetch(url, {
      headers: { ...headers, Range: 'bytes=0-1023' },
      signal: zamanAsimi(7000),
    });
    if (!r.ok && r.status !== 206) return false;
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length < 16) return false;
    const bas = new TextDecoder('utf-8', { fatal: false }).decode(buf.slice(0, 64)).trimStart().toLowerCase();
    return !bas.startsWith('<!doctype') && !bas.startsWith('<html');
  } catch (_) {
    return false;
  }
}

async function hlsDogrula(m3u8Url, headers) {
  try {
    const pl = await metinAl(m3u8Url, { ref: headers.Referer || '', ms: 7000, basliklar: headers });
    if (!/#EXTM3U/.test(String(pl || '').slice(0, 300))) return null;
    const ilkSatir = pl.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
    if (!ilkSatir) return null;
    const hedef = new URL(ilkSatir, m3u8Url).toString();
    const ok = await mp4Dogrula(hedef, headers);
    return ok ? (kaliteEtiket(pl) || '1080p') : null;
  } catch (_) {
    return null;
  }
}

async function youtubeiCoz(ytId) {
  try {
    const r = await fetch(`https://www.youtube.com/youtubei/v1/player?key=${YT_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'User-Agent': YT_ANDROID_UA },
      body: JSON.stringify({
        context: { client: { clientName: 'ANDROID', clientVersion: '20.10.38' } },
        videoId: ytId,
      }),
      signal: zamanAsimi(6000),
    });
    if (!r.ok) return null;
    const data = await r.json().catch(() => null);
    const sd = data?.streamingData;
    if (!sd) return null;

    const ytHeaders = { 'User-Agent': YT_ANDROID_UA };
    if (sd.hlsManifestUrl) {
      const q = await hlsDogrula(sd.hlsManifestUrl, ytHeaders);
      if (q) return { url: sd.hlsManifestUrl, format: 'm3u8', quality: q, headers: ytHeaders };
    }

    const formats = (Array.isArray(sd.formats) ? sd.formats : [])
      .filter((f) => f?.url && /mp4/i.test(String(f.mimeType || '')))
      .sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0));

    for (const f of formats) {
      if (await mp4Dogrula(f.url, ytHeaders)) {
        return {
          url: f.url,
          format: 'mp4',
          quality: f.qualityLabel || (f.height ? `${f.height}p` : '720p'),
          headers: ytHeaders,
        };
      }
    }
  } catch (_) {}
  return null;
}

async function diziUrlBul(kok, bilgi, kimlik) {
  const basliklar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '')];
  const temizler = [...new Set(basliklar.map((b) => String(b || '').trim()).filter(Boolean))].slice(0, 3);
  const normAdaylar = [...new Set(temizler.map(norm).filter((t) => t.length >= 2))];

  let enIyiUrl = '';
  let enYuksek = 0;

  for (const q of temizler) {
    const r = await fetch(`${kok}/arama/`, {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        Referer: `${kok}/`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ arama: q }).toString(),
      signal: zamanAsimi(8000),
    }).catch(() => null);
    if (!r || !r.ok) continue;
    const html = await r.text();
    const sol = html.split(/class=["']right_sidebar["']/i)[0] || html;
    const eslesmeler = [...sol.matchAll(/<a[^>]+href=["']([^"']*\/diziler\/[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)];

    for (const m of eslesmeler) {
      const href = tamUrl(kok, m[1]);
      const metin = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const slug = href.split('/').filter(Boolean).pop()
        ?.replace(/-\d+-son-bolum.*$/i, '')
        .replace(/-izle.*$/i, '') || '';
      const adlar = [metin, slug].filter(Boolean);
      for (const ad of adlar) {
        const tam = normAdaylar.includes(norm(ad));
        const sp = slugPuani(ad, temizler);
        const p = tam ? 10 : sp === 3 ? 9 : sp === 2 ? 6 : sp === 1 ? 3 : 0;
        if (p > enYuksek) {
          enYuksek = p;
          enIyiUrl = href;
        }
      }
    }
    if (enYuksek >= 9) break;
  }

  return enYuksek >= 4 ? enIyiUrl : '';
}

async function bolumUrlBul(kok, diziUrl, bolumNo) {
  const ilkHtml = await metinAl(diziUrl, { ref: `${kok}/`, ms: 8000, basliklar: { 'User-Agent': UA } });
  if (!ilkHtml) return '';

  const sayfaUrller = [diziUrl];
  const sayfaEslesmeler = [...ilkHtml.matchAll(/href=["']([^"']*sayfa-(\d+)[^"']*)["']/gi)]
    .map((m) => ({ url: tamUrl(kok, m[1]), no: parseInt(m[2], 10) || 1 }))
    .sort((a, b) => b.no - a.no);
  for (const sp of sayfaEslesmeler) {
    if (!sayfaUrller.includes(sp.url)) sayfaUrller.push(sp.url);
  }

  const bolumRe = new RegExp(`(?:^|\\s|\\.|-|/)${bolumNo}\\.?\\s*(?:bolum|bölüm)`, 'i');

  for (const pUrl of sayfaUrller.slice(0, 12)) {
    const html = pUrl === diziUrl
      ? ilkHtml
      : await metinAl(pUrl, { ref: `${kok}/`, ms: 7000, basliklar: { 'User-Agent': UA } });
    if (!html) continue;
    const sol = html.split(/class=["']right_sidebar["']/i)[0] || html;
    const linkler = [...sol.matchAll(/<a[^>]+href=["']([^"']*\/izle\/[^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi)];
    for (const m of linkler) {
      const href = tamUrl(kok, m[1]);
      const metin = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (bolumRe.test(metin) || bolumRe.test(href)) {
        return href;
      }
    }
  }
  return '';
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1) {
  if (String(tur || '').toLowerCase() !== 'tv') return [];
  const kok = kokAl();
  const bilgi = await tmdbBilgi(kimlik, 'tv');
  const bNo = +bolum || 1;

  const diziUrl = await diziUrlBul(kok, bilgi, kimlik);
  if (!diziUrl) return [];

  const epUrl = await bolumUrlBul(kok, diziUrl, bNo);
  if (!epUrl) return [];

  const epHtml = await metinAl(epUrl, { ref: `${kok}/`, ms: 8000, basliklar: { 'User-Agent': UA } });
  if (!epHtml) return [];

  const siteHeaders = { 'User-Agent': UA, Referer: `${kok}/`, Origin: kok };

  // 1. Doğrudan .m3u8 veya .mp4 varsa önce doğrula
  const m3u8 = (epHtml.match(/https?:\/\/[^"'\s\\]+\.m3u8[^"'\s\\]*/i) || [])[0] || '';
  if (m3u8) {
    const q = await hlsDogrula(m3u8, siteHeaders);
    if (q) {
      return [{
        name: AD,
        title: `${AD} · ${q} · Türkçe`,
        url: m3u8,
        quality: q,
        format: 'm3u8',
        isHls: true,
        isDirectVideo: true,
        oncedenDogrulandi: true,
        diller: ['Türkçe'],
        trSes: true,
        trAltyazi: false,
        dilDurumu: 'dublaj',
        headers: siteHeaders,
      }];
    }
  }

  const mp4 = (epHtml.match(/https?:\/\/[^"'\s\\]+\.mp4[^"'\s\\]*/i) || [])[0] || '';
  if (mp4 && await mp4Dogrula(mp4, siteHeaders)) {
    return [{
      name: AD,
      title: `${AD} · 720p · Türkçe`,
      url: mp4,
      quality: '720p',
      format: 'mp4',
      isHls: false,
      isDirectVideo: true,
      oncedenDogrulandi: true,
      diller: ['Türkçe'],
      trSes: true,
      trAltyazi: false,
      dilDurumu: 'dublaj',
      headers: siteHeaders,
    }];
  }

  // 2. YouTube embed ID'sinden doğrudan MP4/HLS akışı
  const ytId = (epHtml.match(/youtube\.com\/(?:embed\/|watch\?v=)([a-zA-Z0-9_-]{11})/i) || [])[1] || '';
  if (ytId) {
    const cozum = await youtubeiCoz(ytId);
    if (cozum?.url) {
      return [{
        name: AD,
        title: `${AD} · ${cozum.quality} · Türkçe`,
        url: cozum.url,
        quality: cozum.quality,
        format: cozum.format,
        isHls: cozum.format === 'm3u8',
        isDirectVideo: true,
        oncedenDogrulandi: true,
        diller: ['Türkçe'],
        trSes: true,
        trAltyazi: false,
        dilDurumu: 'dublaj',
        headers: cozum.headers,
      }];
    }
  }

  return [];
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
