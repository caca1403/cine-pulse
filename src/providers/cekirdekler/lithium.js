/* ==========================================================================
   CinePulse — "Lithium" çekirdeği (birinci taraf, bağımlılıksız) — YALNIZ TV
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca doğrudan akış (.m3u8 / .mp4) üretir; gömülü
   oynatıcı veya iframe ASLA döndürmez.
     • Bölüm adresi: /{slug}/{S}-sezon-{E}-bolum.html (tutmazsa /diziler.asp?adi=…)
     • Kaynak listesi: POST /ajax/dataAlternatif22.asp (dil=1 Dublaj & dil=0 Altyazı)
     • Oynatıcı çözücüler (doğrudan akış):
         - Byse / Filemoon (AES-256-GCM API → .m3u8)
         - Sibnet (player.src → .mp4)
         - Okru (data-options metadata → .m3u8 / .mp4)
         - Dzen (embed akış manifesti → .m3u8)
         - VidMoly (sources/file → .m3u8)
         - Pixel / Pixeldrain (api/file veya sources → .mp4 / .m3u8)
         - Genel şifre/packer/m3u8/mp4 çıkarıcı
     • Sunucu tarafında reCAPTCHA kapısı (/ajax/reCAPTCHADATA.asp) dönen
       alternatifler aşılmaya çalışılmaz, iframe açılmaz — temizce elenir.
   ========================================================================== */

import { metinAl, jsonAl, sadeles, adayBasliklar, tmdbBilgi, slugla, rplayerPaketiCoz } from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';
import { sifreCoz } from '../kodCozler.js';
import {
  resolvePageInNativeWebView,
  hasNativeWebViewResolver,
} from '../../services/platform/androidWebViewResolver.js';

const AD = 'Lithium';
const VARSAYILAN_KOK = 'https://sezonlukdizi.cc';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const CAPTCHA_TTL_MS = 10 * 60 * 1000;

/* Sunucu bazında reCAPTCHA kapısı önbelleği (TTL: 10 dk):
   sezonlukdizi dataEmbed22.asp ucu sıkı 429 hız limitine sahip (~6 istek/dk).
   reCAPTCHADATA dönen sunucu adını geçici olarak atlayarak açık sunucuların
   429'a takılmasını önler; süre dolunca tekrar dener. */
const captchaKapili = new Map();

function captchaKapiliMi(ad) {
  const k = String(ad || '').trim().toLowerCase();
  if (!k) return false;
  const ts = captchaKapili.get(k);
  if (!ts) return false;
  if (Date.now() - ts > CAPTCHA_TTL_MS) {
    captchaKapili.delete(k);
    return false;
  }
  return true;
}

function captchaIsaretle(ad) {
  const k = String(ad || '').trim().toLowerCase();
  if (k) captchaKapili.set(k, Date.now());
}

function kokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli) return canli.replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
}

const b64u = (s) => {
  const b = String(s || '').replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b + '='.repeat((4 - (b.length % 4)) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

function htmlEntityCoz(s) {
  return String(s || '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

/* Byse/Filemoon (bysejikuar.com vb.) API + AES-256-GCM doğrudan m3u8 çözücü. */
async function byseCoz(embedUrl) {
  try {
    const u = new URL(embedUrl);
    const code = u.pathname.split('/').filter(Boolean).pop();
    if (!code || typeof crypto === 'undefined' || !crypto.subtle) return null;
    const v = await jsonAl(`${u.origin}/api/videos/${encodeURIComponent(code)}`, {
      ref: embedUrl,
      ms: 10000,
      basliklar: { 'User-Agent': UA },
    });
    const pb = v?.playback;
    if (!pb?.iv || !pb?.payload || !Array.isArray(pb?.key_parts)) return null;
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
      format: /\.mp4(\?|$)/i.test(src.url) ? 'mp4' : 'm3u8',
    };
  } catch (_) {
    return null;
  }
}

/* Okru (ok.ru / odnoklassniki) data-options metadata çıkarıcı. */
function okruCoz(html) {
  const optsRaw = html.match(/data-options=["']([^"']+)["']/i)?.[1];
  if (!optsRaw) return null;
  try {
    const opts = JSON.parse(htmlEntityCoz(optsRaw));
    const meta = typeof opts?.flashvars?.metadata === 'string'
      ? JSON.parse(opts.flashvars.metadata)
      : opts?.flashvars?.metadata;
    if (!meta) return null;
    const hls = meta.hlsManifestUrl || meta.hlsMasterPlaylistUrl || '';
    if (hls && /^https?:\/\//i.test(hls)) {
      return { url: hls, ref: 'https://ok.ru/', kalite: '1080p', format: 'm3u8' };
    }
    const videolar = Array.isArray(meta.videos) ? meta.videos : [];
    const sira = ['full', 'hd', 'sd', 'low', 'lowest'];
    videolar.sort((a, b) => {
      const ia = sira.indexOf(String(a?.name || '').toLowerCase());
      const ib = sira.indexOf(String(b?.name || '').toLowerCase());
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
    const ilk = videolar.find((v) => v?.url && /^https?:\/\//i.test(v.url));
    if (ilk) {
      const k = /full/i.test(ilk.name) ? '1080p' : (/hd/i.test(ilk.name) ? '720p' : '480p');
      return { url: ilk.url, ref: 'https://ok.ru/', kalite: k, format: 'mp4' };
    }
  } catch (_) {}
  return null;
}

/* Dzen (dzen.ru) embed HTML'inden doğrudan HLS/MP4 çıkarıcı. */
function dzenCoz(html) {
  const temiz = String(html || '').replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
  const hls = temiz.match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/i)?.[0];
  if (hls) return { url: hls, ref: 'https://dzen.ru/', kalite: '1080p', format: 'm3u8' };
  const mp4 = temiz.match(/https?:\/\/[^"'\s<>\\]+\.mp4[^"'\s<>\\]*/i)?.[0];
  if (mp4) return { url: mp4, ref: 'https://dzen.ru/', kalite: '720p', format: 'mp4' };
  return null;
}

/* VidMoly (vidmoly.*) doğrudan sources/file çıkarıcı. */
function vidmolyCoz(html, embedUrl) {
  const temiz = String(html || '').replace(/\\\//g, '/');
  const m = temiz.match(/sources\s*:\s*\[\s*\{\s*file\s*:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/i)?.[1]
    || temiz.match(/file\s*:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/i)?.[1];
  if (!m) return null;
  let ref = 'https://vidmoly.to/';
  try { ref = `${new URL(embedUrl).origin}/`; } catch (_) {}
  return { url: m, ref, kalite: '1080p', format: 'm3u8' };
}

/* Pixel / Pixeldrain doğrudan dosya/akış çıkarıcı. */
function pixelCoz(embedUrl, html) {
  const pdId = String(embedUrl || '').match(/pixeldrain\.com\/(?:u|e|l)\/([a-zA-Z0-9_-]+)/i)?.[1];
  if (pdId) {
    return {
      url: `https://pixeldrain.com/api/file/${pdId}`,
      ref: 'https://pixeldrain.com/',
      kalite: '1080p',
      format: 'mp4',
    };
  }
  const temiz = String(html || '').replace(/\\\//g, '/');
  const m3u8 = temiz.match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/i)?.[0];
  if (m3u8) {
    let ref = 'https://sezonlukdizi.cc/';
    try { ref = `${new URL(embedUrl).origin}/`; } catch (_) {}
    return { url: m3u8, ref, kalite: '1080p', format: 'm3u8' };
  }
  const mp4 = temiz.match(/https?:\/\/[^"'\s<>\\]+\.mp4(?:\?[^"'\s<>\\]*)?/i)?.[0];
  if (mp4) {
    let ref = 'https://sezonlukdizi.cc/';
    try { ref = `${new URL(embedUrl).origin}/`; } catch (_) {}
    return { url: mp4, ref, kalite: '1080p', format: 'mp4' };
  }
  return null;
}

async function formPost(url, body, referer) {
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Accept: '*/*',
        Referer: referer,
      },
      body,
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(9000) : undefined,
    });
    const text = await r.text().catch(() => '');
    return { ok: r.ok, status: r.status, text };
  } catch (_) {
    return { ok: false, status: 0, text: '' };
  }
}

async function embedCozGenel(embedUrl, referer) {
  if (!embedUrl || !/^https?:\/\//i.test(embedUrl)) return null;
  if (/reCAPTCHADATA/i.test(embedUrl)) return null;

  if (/byse|filemoon|fmoon|moon/i.test(embedUrl)) {
    const b = await byseCoz(embedUrl);
    if (b?.url) return b;
  }
  if (/pixeldrain\.com\/(?:u|e|l)\//i.test(embedUrl)) {
    const p = pixelCoz(embedUrl, '');
    if (p?.url) return p;
  }

  const html = await metinAl(embedUrl, { ref: referer, ms: 6000, basliklar: { 'User-Agent': UA } });
  if (!html) return null;

  if (/sibnet\.ru/i.test(embedUrl)) {
    const sib = html.match(/player\.src\(\[\{\s*src:\s*["']([^"']+)["']/i)?.[1];
    if (sib) {
      const tam = sib.startsWith('http') ? sib : `https://video.sibnet.ru${sib}`;
      return { url: tam, ref: 'https://video.sibnet.ru/', kalite: '720p', format: 'mp4' };
    }
  }
  if (/ok\.ru|odnoklassniki/i.test(embedUrl)) {
    const ok = okruCoz(html);
    if (ok?.url) return ok;
  }
  if (/dzen\.ru/i.test(embedUrl)) {
    const dz = dzenCoz(html);
    if (dz?.url) return dz;
  }
  if (/vidmoly/i.test(embedUrl)) {
    const vm = vidmolyCoz(html, embedUrl);
    if (vm?.url) return vm;
  }
  if (/pixel/i.test(embedUrl)) {
    const px = pixelCoz(embedUrl, html);
    if (px?.url) return px;
  }

  const u = sifreCoz(html)
    || rplayerPaketiCoz(html, embedUrl)
    || (html.match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/i)?.[0] || '')
    || (html.match(/https?:\/\/[^"'\s<>\\]+\.mp4(?:\?[^"'\s<>\\]*)?/i)?.[0] || '');
  if (!u || !/^https?:\/\//i.test(u)) return null;
  let ref = referer;
  try { ref = `${new URL(embedUrl).origin}/`; } catch (_) {}
  const temizUrl = u.replace(/\\\//g, '/');
  return {
    url: temizUrl,
    ref,
    kalite: '1080p',
    format: /\.mp4(\?|$)/i.test(temizUrl) ? 'mp4' : 'm3u8',
  };
}

async function slugAra(kok, adaylar) {
  for (const soru of adaylar.slice(0, 2)) {
    const araUrl = `${kok}/diziler.asp?adi=${encodeURIComponent(soru)}`;
    let html = await metinAl(araUrl, {
      ref: `${kok}/`,
      ms: 6000,
      basliklar: { 'User-Agent': UA },
    });
    if ((!html || /just a moment|attention required|cf-chl/i.test(html.slice(0, 4000))) && hasNativeWebViewResolver()) {
      try {
        const cozum = await resolvePageInNativeWebView(araUrl, { timeoutMs: 18000, media: false, referer: `${kok}/` });
        if (cozum?.ok && cozum.html) html = cozum.html;
      } catch (_) {}
    }
    if (!html) continue;
    const normSoru = sadeles(soru).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
    for (const m of html.matchAll(/href=["']\/diziler\/([a-z0-9-]+)\.html["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) {
      const slug = m[1];
      const txt = sadeles(m[2].replace(/<[^>]+>/g, ' ')).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
      if (txt === normSoru || slug === slugla(soru)) return slug;
    }
  }
  return '';
}

function sunucuOnceligi(baslik) {
  const b = String(baslik || '').toLowerCase();
  if (/filemoon|byse/.test(b)) return 0;
  if (/sibnet/.test(b)) return 1;
  if (/okru|mail|vk/.test(b)) return 2;
  if (/dzen/.test(b)) return 3;
  if (/vidmoly/.test(b)) return 4;
  if (/pixel/.test(b)) return 5;
  return 6;
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1) {
  if (tur === 'movie') return [];
  const bilgi = await tmdbBilgi(kimlik, 'tv');
  const hamBasliklar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '')];
  const temelSluglar = [];
  for (const b of hamBasliklar) {
    const s = slugla(b);
    if (!s) continue;
    temelSluglar.push(s);
    if (s.startsWith('the-') && s.length > 6) temelSluglar.push(s.slice(4));
  }
  const sluglar = [...new Set(temelSluglar)].slice(0, 4);
  if (!sluglar.length) return [];

  const kok = kokAl();
  const sNo = +sezon || 1;
  const bNo = +bolum || 1;

  let bolumUrl = '';
  let epHtml = '';
  for (const sl of sluglar) {
    const aday = `${kok}/${sl}/${sNo}-sezon-${bNo}-bolum.html`;
    const h = await metinAl(aday, { ref: `${kok}/`, ms: 6000, basliklar: { 'User-Agent': UA } });
    if (h && /id=["'](?:dilsec|playerMenu)["']/i.test(h)) {
      bolumUrl = aday;
      epHtml = h;
      break;
    }
  }
  if (!epHtml) {
    const bulunanSlug = await slugAra(kok, hamBasliklar);
    if (bulunanSlug && !sluglar.includes(bulunanSlug)) {
      const aday = `${kok}/${bulunanSlug}/${sNo}-sezon-${bNo}-bolum.html`;
      const h = await metinAl(aday, { ref: `${kok}/`, ms: 6000, basliklar: { 'User-Agent': UA } });
      if (h && /id=["'](?:dilsec|playerMenu)["']/i.test(h)) {
        bolumUrl = aday;
        epHtml = h;
      }
    }
  }
  if (!epHtml) return [];

  const bid = epHtml.match(/bid\s*[:=]\s*["']?(\d+)/i)?.[1] || epHtml.match(/data-id=["'](\d+)/i)?.[1];
  if (!bid) return [];

  // Sezonlukdizi dil kodları (canlı #dilsec HTML doğrulaması):
  //   dil=0 → Türkçe Dublaj  (<a data-dil="0">Dublaj</a>)
  //   dil=1 → Türkçe Altyazı (<a data-dil="1">Altyazı</a>)
  // Her iki dil her zaman paralel sorgulanır (olmayan dil boş dizi döner).
  const dilListeleri = await Promise.all([0, 1].map(async (dil) => {
    const { ok, text } = await formPost(`${kok}/ajax/dataAlternatif22.asp`, `bid=${bid}&dil=${dil}`, bolumUrl);
    if (!ok || !text) return [];
    try {
      const j = JSON.parse(text);
      return (Array.isArray(j?.data) ? j.data : []).map((d) => ({ ...d, dil }));
    } catch (_) {
      return [];
    }
  }));

  const alternatifler = dilListeleri
    .flat()
    .filter((a) => a && a.id)
    .sort((a, b) => sunucuOnceligi(a.baslik) - sunucuOnceligi(b.baslik));
  if (!alternatifler.length) return [];

  // Tüm alternatifler (hiçbir sunucu ada göre kalıcı dışlanmaz) sırayla ve
  // 429 hız limitine takılmadan doğrudan akışa çözülür.
  const embedAdaylari = [];
  for (const alt of alternatifler) {
    const sunucuAdi = String(alt.baslik || '').trim();
    if (captchaKapiliMi(sunucuAdi)) continue;

    const { ok, status, text: eHtml } = await formPost(`${kok}/ajax/dataEmbed22.asp`, `id=${alt.id}`, bolumUrl);
    if (status === 429 || /error 1015/i.test(eHtml)) break;
    if (!ok || !eHtml) continue;
    if (/reCAPTCHADATA/i.test(eHtml)) {
      captchaIsaretle(sunucuAdi);
      continue;
    }

    const rawSrc = eHtml.match(/<iframe[^>]+src=["']([^"']+)["']/i)?.[1] || '';
    if (!rawSrc || /reCAPTCHADATA/i.test(rawSrc)) {
      if (/reCAPTCHADATA/i.test(rawSrc)) captchaIsaretle(sunucuAdi);
      continue;
    }
    const embedUrl = rawSrc.startsWith('//') ? `https:${rawSrc}` : (rawSrc.startsWith('http') ? rawSrc : `${kok}${rawSrc}`);
    embedAdaylari.push({ alt, sunucuAdi, embedUrl });
  }

  const cozulmusler = await Promise.all(embedAdaylari.map(async ({ alt, sunucuAdi, embedUrl }) => {
    const cozum = await embedCozGenel(embedUrl, bolumUrl);
    if (!cozum?.url) return null;
    return { ...cozum, dil: alt.dil, altId: alt.id, sunucu: sunucuAdi };
  }));

  const sonuc = [];
  const gorulen = new Set();

  for (const c of cozulmusler) {
    if (!c || gorulen.has(c.url)) continue;
    gorulen.add(c.url);
    const dublaj = c.dil === 0;
    const format = c.format || 'm3u8';
    sonuc.push({
      name: AD,
      title: `${AD} Sunucu ${sonuc.length + 1} · ${dublaj ? 'Türkçe Dublaj' : 'Türkçe Altyazı'}`,
      url: c.url,
      quality: c.kalite || '1080p',
      format,
      isHls: format === 'm3u8',
      isDirectVideo: true,
      oncedenDogrulandi: true,
      diller: dublaj ? ['tr'] : ['altyazi'],
      trSes: dublaj,
      trAltyazi: !dublaj,
      dilDurumu: dublaj ? 'dublaj' : 'altyazi',
      headers: { Referer: c.ref, 'User-Agent': UA, Accept: '*/*' },
    });
  }

  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
