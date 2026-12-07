/* ==========================================================================
   CinePulse — "Gallium" çekirdeği (birinci taraf, bağımlılıksız) — FİLM + DİZİ
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca doğrulanmış doğrudan akış (.m3u8 / .mp4) üretir.
     • Dizi bölüm adresi:
         1) {kok}/bolum/{slug}-{S}-sezon-{E}-bolum-izle/
         2) {kok}/dizi/{slug}/ sayfasından sezon/bölüm bağlantısı
     • Film arama:
         1) {kok}/wp-json/wp/v2/search?search=<sorgu>&per_page=10 (JSON)
         2) {kok}/{slug}/ doğrudan deneme
     • Oynatıcı çözümleme:
         - Sayfadaki `<iframe src="...">` (ör. x.ag2m5.cfd/embed-*.html)
         - `$.cookie(...)` + `/dl?op=get_stream&view_id=...&hash=...` JSON { url }
         - Harici VTT altyazılar (`"subtitle":"[Türkçe]https://..."`)
         - Yedek: `sayfaKoduCoz` / `sifreCoz` / doğrudan `.m3u8`/`.mp4`
     • Canlı doğrulama: `#EXTM3U` + alt liste + ilk segment HTTP 200/206
       ve `#EXT-X-MEDIA:TYPE=AUDIO` üzerinden gerçek TR Dublaj tespiti.
   ========================================================================== */

import {
  metinAl,
  jsonAl,
  sadeles,
  adayBasliklar,
  tmdbBilgi,
  trSesAdiMi,
  slugla,
  slugPuani,
  m3u8eCevir,
  kaliteEtiket,
  ilki,
  sayfaKoduCoz,
} from '../ortakCekirdek.js';
import { sifreCoz } from '../kodCozler.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Gallium';
const VARSAYILAN_KOK = 'https://diziroom.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const norm = (s) => sadeles(String(s || '')).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
const kacisCoz = (s) => String(s || '')
  .replace(/\\u0026/gi, '&')
  .replace(/\\u002f/gi, '/')
  .replace(/\\\//g, '/')
  .replace(/&amp;/g, '&');

function kokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli) return canli.replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
}

function yayinKabulMi(u) {
  const s = String(u || '').trim();
  if (!/^https?:\/\//i.test(s)) return false;
  if (/\.(?:jpg|jpeg|png|webp|gif|svg|css|js|ico|woff2?|ttf|vtt|srt)(?:\?|#|$)/i.test(s)) return false;
  if (/youtube\.com|youtu\.be|doubleclick|googlesyndication|yandex\.ru|histats/i.test(s)) return false;
  return true;
}

function iframeAdaylari(html, sayfaUrl) {
  const bulunan = [];
  const gorulen = new Set();
  const kaynakOrigin = (() => { try { return new URL(sayfaUrl).origin; } catch (_) { return ''; } })();

  for (const m of String(html || '').matchAll(/<iframe\b[^>]*\b(?:src|data-src)=["']([^"']+)["'][^>]*>/gi)) {
    let u = kacisCoz(m[1]).trim();
    if (!u || u.startsWith('about:') || u.startsWith('javascript:')) continue;
    if (u.startsWith('//')) u = `https:${u}`;
    else if (u.startsWith('/') && kaynakOrigin) u = `${kaynakOrigin}${u}`;
    if (!/^https?:\/\//i.test(u)) continue;
    if (/youtube\.com|youtu\.be|googletagmanager|doubleclick|facebook\.com|twitter\.com|recaptcha|hcaptcha|cdn-cgi/i.test(u)) continue;
    if (gorulen.has(u)) continue;
    gorulen.add(u);
    bulunan.push(u);
  }
  return bulunan;
}

function altyaziAyristir(subStr, origin) {
  const out = [];
  const gorulen = new Set();
  if (!subStr) return out;
  for (const parca of String(subStr).split(',')) {
    const m = parca.trim().match(/^\[([^\]]+)\]\s*(.+)$/);
    const etiket = m ? m[1].trim() : 'Altyazı';
    let u = kacisCoz(m ? m[2] : parca).trim();
    if (!u) continue;
    if (u.startsWith('//')) u = `https:${u}`;
    else if (u.startsWith('/')) u = `${origin}${u}`;
    if (!/^https?:\/\//i.test(u) || gorulen.has(u)) continue;
    gorulen.add(u);
    const k = norm(etiket);
    const dil = /turk|tr/.test(k) ? 'tr' : (/eng|ing/.test(k) ? 'en' : 'und');
    out.push({ url: u, lang: dil, label: etiket });
  }
  return out;
}

function ilkAltAdres(plMetin, temelUrl) {
  const satirlar = String(plMetin || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  for (const s of satirlar) {
    if (s.startsWith('#EXT-X-MAP:')) {
      const m = s.match(/URI="([^"]+)"/i);
      if (m?.[1]) {
        try { return new URL(m[1], temelUrl).toString(); } catch (_) {}
      }
    }
    if (!s.startsWith('#')) {
      try { return new URL(s, temelUrl).toString(); } catch (_) { return ''; }
    }
  }
  return '';
}

async function hlsDogrula(akisUrl, refOrigin) {
  const basliklar = {
    'User-Agent': UA,
    Referer: `${refOrigin}/`,
    Origin: refOrigin,
    Accept: '*/*',
  };
  try {
    const r = await fetch(akisUrl, {
      headers: basliklar,
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(9000) : undefined,
    });
    if (!r.ok) return null;
    const metin = await r.text();
    if (!metin.includes('#EXTM3U')) return null;

    let trSes = false;
    let enSes = false;
    let trAudioUri = '';
    for (const satir of metin.split(/\r?\n/)) {
      if (!/^#EXT-X-MEDIA:/i.test(satir) || !/TYPE=AUDIO/i.test(satir)) continue;
      const lang = (satir.match(/LANGUAGE="([^"]*)"/i)?.[1] || '').trim();
      const name = (satir.match(/NAME="([^"]*)"/i)?.[1] || '').trim();
      const uri = (satir.match(/URI="([^"]*)"/i)?.[1] || '').trim();
      if (trSesAdiMi(name, lang)) {
        trSes = true;
        if (uri && !trAudioUri) {
          try { trAudioUri = new URL(uri, akisUrl).toString(); } catch (_) {}
        }
      } else if (/^(en|eng)$/i.test(lang) || /\b(eng|ing|english)\b/i.test(name)) {
        enSes = true;
      }
    }

    let kalite = '1080p';
    const resler = [...metin.matchAll(/RESOLUTION=\d+x(\d+)/gi)].map((m) => Number(m[1])).filter(Boolean);
    if (resler.length) {
      const maks = Math.max(...resler);
      kalite = kaliteEtiket(`${maks}p`) || `${maks}p`;
    }

    const masterMi = /#EXT-X-STREAM-INF:/i.test(metin) || /#EXT-X-MEDIA:/i.test(metin);
    let segUrl = '';
    if (masterMi) {
      const altUrl = ilkAltAdres(metin, akisUrl) || trAudioUri;
      if (!altUrl) return null;
      const ar = await fetch(altUrl, {
        headers: basliklar,
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
      });
      if (!ar.ok) return null;
      const altMetin = await ar.text();
      if (!altMetin.includes('#EXTM3U')) return null;
      segUrl = ilkAltAdres(altMetin, altUrl);
    } else {
      segUrl = ilkAltAdres(metin, akisUrl);
    }

    if (segUrl) {
      const sr = await fetch(segUrl, {
        headers: { ...basliklar, Range: 'bytes=0-1023' },
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
      });
      if (sr.status !== 200 && sr.status !== 206) return null;
    }

    return { trSes, enSes, kalite };
  } catch (_) {
    return null;
  }
}

async function mp4Dogrula(akisUrl, refOrigin) {
  try {
    const r = await fetch(akisUrl, {
      headers: {
        'User-Agent': UA,
        Referer: `${refOrigin}/`,
        Origin: refOrigin,
        Range: 'bytes=0-4095',
      },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
    });
    return r.status === 200 || r.status === 206;
  } catch (_) {
    return false;
  }
}

async function embedCoz(embedUrl, sayfaUrl) {
  let origin = '';
  try { origin = new URL(embedUrl).origin; } catch (_) { return null; }

  let html = '';
  const cerezler = [];
  try {
    const r = await fetch(embedUrl, {
      headers: {
        'User-Agent': UA,
        Accept: 'text/html,application/xhtml+xml,*/*',
        Referer: sayfaUrl,
      },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(9000) : undefined,
    });
    if (!r.ok) return null;
    const sc = typeof r.headers.getSetCookie === 'function'
      ? r.headers.getSetCookie()
      : [r.headers.get('set-cookie')].filter(Boolean);
    for (const c of sc) {
      const parca = String(c || '').split(';')[0].trim();
      if (parca) cerezler.push(parca);
    }
    html = await r.text();
  } catch (_) {
    return null;
  }

  if (!html) return null;

  for (const m of html.matchAll(/\$\.cookie\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]*)['"]/g)) {
    cerezler.push(`${m[1]}=${m[2]}`);
  }

  let akisUrl = '';
  const streamPath = ilki(html, /fetch\(\s*['"]([^'"]*\/dl\?op=get_stream[^'"]*)['"]/i);
  if (streamPath) {
    const apiUrl = /^https?:\/\//i.test(streamPath)
      ? streamPath
      : `${origin}${streamPath.startsWith('/') ? '' : '/'}${streamPath}`;
    try {
      const yanit = await fetch(apiUrl, {
        headers: {
          'User-Agent': UA,
          Accept: '*/*',
          Referer: embedUrl,
          Origin: origin,
          'X-Requested-With': 'XMLHttpRequest',
          'Sec-Fetch-Site': 'same-origin',
          'Sec-Fetch-Mode': 'cors',
          ...(cerezler.length ? { Cookie: cerezler.join('; ') } : {}),
        },
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(9000) : undefined,
      });
      if (yanit.ok) {
        const j = await yanit.json().catch(() => null);
        if (j?.url) akisUrl = kacisCoz(j.url);
      }
    } catch (_) {}
  }

  if (!akisUrl) {
    akisUrl = sayfaKoduCoz(html, { kok: embedUrl })
      || sifreCoz(html)
      || (html.replace(/\\\//g, '/').match(/https?:\/\/[^"'\s<>\\]+\.(?:m3u8|mp4)[^"'\s<>\\]*/gi) || [])
        .find((u) => yayinKabulMi(u))
      || '';
  }

  if (!akisUrl) return null;
  if (akisUrl.startsWith('//')) akisUrl = `https:${akisUrl}`;
  else if (akisUrl.startsWith('/')) akisUrl = `${origin}${akisUrl}`;
  akisUrl = m3u8eCevir(akisUrl);
  if (!yayinKabulMi(akisUrl)) return null;

  const subStr = ilki(html, /["']subtitle["']\s*:\s*["']([^"']+)["']/i);
  const subtitles = altyaziAyristir(subStr, origin);
  const trAltyazi = subtitles.some((s) => s.lang === 'tr');

  const mp4Mu = /\.mp4(?:\?|#|$)/i.test(akisUrl);
  let kalite = '1080p';
  let trSes = false;
  let enSes = false;
  if (mp4Mu) {
    if (!(await mp4Dogrula(akisUrl, origin))) return null;
  } else {
    const hlsBilgi = await hlsDogrula(akisUrl, origin);
    if (!hlsBilgi) return null;
    kalite = hlsBilgi.kalite || '1080p';
    trSes = hlsBilgi.trSes;
    enSes = hlsBilgi.enSes;
  }

  const ciftSes = trSes && (enSes || trAltyazi);
  const dilDurumu = trSes ? 'dublaj' : (trAltyazi ? 'altyazi' : 'bilinmiyor');
  const diller = [];
  if (trSes) diller.push('tr-dublaj');
  if (trAltyazi) diller.push('tr-altyazi');
  const dilEtiketi = ciftSes
    ? 'Çift Ses · TR Dublaj + Altyazı'
    : (trSes ? 'Türkçe Dublaj' : (trAltyazi ? 'Türkçe Altyazı' : 'HD'));

  return {
    url: akisUrl,
    origin,
    format: mp4Mu ? 'mp4' : 'm3u8',
    kalite,
    trSes,
    trAltyazi,
    dilDurumu,
    diller,
    dilEtiketi,
    subtitles,
  };
}

async function diziSayfasiBul(adaylar, kok, sNo, bNo) {
  const sluglar = [...new Set(adaylar.map((a) => slugla(a)).filter((s) => s.length >= 2))];

  // 1) Doğrudan bölüm adresi: /bolum/<slug>-<S>-sezon-<E>-bolum-izle/
  for (const slug of sluglar.slice(0, 4)) {
    const u = `${kok}/bolum/${slug}-${sNo}-sezon-${bNo}-bolum-izle/`;
    const html = await metinAl(u, { ref: `${kok}/`, ua: UA, ms: 9000 });
    if (html && iframeAdaylari(html, u).length) {
      return { url: u, html };
    }
  }

  // 2) Dizi ana sayfasından bölüm bağlantısı: /dizi/<slug>/
  for (const slug of sluglar.slice(0, 3)) {
    const diziUrl = `${kok}/dizi/${slug}/`;
    const diziHtml = await metinAl(diziUrl, { ref: `${kok}/`, ua: UA, ms: 9000 });
    if (!diziHtml) continue;
    const epRe = new RegExp(`href=["']([^"']*\\b${sNo}-sezon-${bNo}-bolum[^"']*)["']`, 'i');
    const epYol = ilki(diziHtml, epRe);
    if (!epYol) continue;
    const epUrl = epYol.startsWith('http') ? epYol : `${kok}${epYol.startsWith('/') ? '' : '/'}${epYol}`;
    const html = await metinAl(epUrl, { ref: diziUrl, ua: UA, ms: 9000 });
    if (html && iframeAdaylari(html, epUrl).length) {
      return { url: epUrl, html };
    }
  }

  return null;
}

async function filmSayfasiBul(adaylar, kok) {
  const sluglar = [...new Set(adaylar.map((a) => slugla(a)).filter((s) => s.length >= 2))];
  const normAdaylar = [...new Set(adaylar.map(norm).filter((t) => t.length >= 2))];

  // 1) WordPress REST arama: /wp-json/wp/v2/search?search=<q>&per_page=10
  const adayMap = new Map();
  for (const soru of adaylar.slice(0, 2)) {
    const sonuclar = await jsonAl(
      `${kok}/wp-json/wp/v2/search?search=${encodeURIComponent(soru)}&per_page=10`,
      { ref: `${kok}/`, ua: UA, ms: 8000 },
    );
    if (!Array.isArray(sonuclar)) continue;
    for (const item of sonuclar) {
      const u = String(item?.url || '').trim();
      const baslik = String(item?.title || '').trim();
      if (!u || /\/(?:dizi|bolum)\//i.test(u)) continue;
      let puan = 0;
      for (const na of normAdaylar) {
        puan = Math.max(puan, slugPuani(baslik, na));
      }
      if (puan >= 0.72) {
        adayMap.set(u, Math.max(adayMap.get(u) || 0, puan));
      }
    }
  }

  const sirali = [...adayMap.entries()].sort((a, b) => b[1] - a[1]).map(([u]) => u);
  for (const slug of sluglar.slice(0, 3)) {
    const direkt = `${kok}/${slug}/`;
    if (!sirali.includes(direkt)) sirali.push(direkt);
  }

  for (const u of sirali.slice(0, 3)) {
    const html = await metinAl(u, { ref: `${kok}/`, ua: UA, ms: 9000 });
    if (html && iframeAdaylari(html, u).length) {
      return { url: u, html };
    }
  }

  return null;
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1) {
  const tip = String(tur || '').toLowerCase() === 'movie' ? 'movie' : 'tv';
  const bilgi = await tmdbBilgi(kimlik, tip);
  const adaylar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '').trim()];
  if (!adaylar.length) return [];

  const kok = kokAl();
  const sNo = +sezon || 1;
  const bNo = +bolum || 1;

  const sayfa = tip === 'tv'
    ? await diziSayfasiBul(adaylar, kok, sNo, bNo)
    : await filmSayfasiBul(adaylar, kok);

  if (!sayfa) return [];

  const iframeler = iframeAdaylari(sayfa.html, sayfa.url).slice(0, 4);
  if (!iframeler.length) return [];

  const cozulmusler = await Promise.all(
    iframeler.map((u) => embedCoz(u, sayfa.url).catch(() => null)),
  );

  const sonuc = [];
  const gorulen = new Set();

  for (const c of cozulmusler) {
    if (!c || !c.url || gorulen.has(c.url)) continue;
    gorulen.add(c.url);
    sonuc.push({
      name: AD,
      title: `${AD} Sunucu ${sonuc.length + 1} · ${c.dilEtiketi}`,
      url: c.url,
      quality: c.kalite || '1080p',
      format: c.format,
      isHls: c.format === 'm3u8',
      isDirectVideo: true,
      oncedenDogrulandi: true,
      diller: c.diller,
      trSes: c.trSes,
      trAltyazi: c.trAltyazi,
      dilDurumu: c.dilDurumu,
      headers: {
        Referer: `${c.origin}/`,
        Origin: c.origin,
        'User-Agent': UA,
        Accept: '*/*',
      },
      ...(c.subtitles.length ? { subtitles: c.subtitles } : {}),
    });
  }

  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
