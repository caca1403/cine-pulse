/* ==========================================================================
   CinePulse — Merkezi Video Çıkarıcı (Extractor) Ortak Yardımcıları
   --------------------------------------------------------------------------
   Tekrarlayan embed çözümleyicilerin (VidMoly, FirePlayer, Pilavyer, Ok.ru,
   Sibnet) paylaştığı URL çözümleme, kaçış açma, Dean Edwards P.A.C.K.E.R.
   çözücü, HLS/MP4 bayt doğrulama ve Türkçe ses izi algılama yardımcıları.
   ========================================================================== */

import {
  kaliteEtiket,
  m3u8AudioSatiriTrMi,
  zamanAsimi,
} from '../ortakCekirdek.js';

export const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';

/** Kaçış karakterlerini (\u0026, \u002f, \/, &amp;, &quot;) çözer. */
export function kacisCoz(s) {
  return String(s || '')
    .replace(/\\u0026/gi, '&')
    .replace(/\\u002f/gi, '/')
    .replace(/\\\//g, '/')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .trim();
}

/** Göreli veya protokol-göreli (//...) adresi base origin/URL üzerinden mutlak yapar. */
export function mutlakUrl(url, base) {
  const ham = kacisCoz(url);
  if (!ham) return '';
  if (/^https?:\/\//i.test(ham)) return ham;
  if (ham.startsWith('//')) return `https:${ham}`;
  try {
    return new URL(ham, base).toString();
  } catch (_) {
    const kok = String(base || '').replace(/\/+$/, '');
    return kok ? `${kok}${ham.startsWith('/') ? '' : '/'}${ham}` : '';
  }
}

/** Loopback vekil adreslerinin (127.0.0.1/localhost /api/proxy) final URL olarak sızmasını engeller. */
export function gercekAkisUrl(yanitUrl, orijinalUrl) {
  const aday = String(yanitUrl || '').trim();
  if (!aday || !/^https?:\/\//i.test(aday)) return String(orijinalUrl || '').trim();
  if (/\/api\/(?:proxy|hls_proxy)|^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?/i.test(aday)) {
    return String(orijinalUrl || '').trim();
  }
  return aday;
}

/** İlk 3000 karakterde Cloudflare / anti-bot engel sayfası var mı? */
export function cfEngelliMi(metin) {
  return /Just a moment|Attention Required|challenges\.cloudflare\.com|cf-browser-verification|__cf_chl/i.test(
    String(metin || '').slice(0, 3000)
  );
}

/** Dean Edwards eval(function(p,a,c,k,e,d)...) P.A.C.K.E.R. bloğunu eval() kullanmadan açar. */
export function evalPaketCoz(kod) {
  const ham = String(kod || '');
  const m = ham.match(
    /eval\s*\(\s*function\s*\(\s*p\s*,\s*a\s*,\s*c\s*,\s*k\s*,\s*e\s*,\s*[dr]\s*\)\s*\{[\s\S]*?\}\s*\(\s*(['"])([\s\S]*?)\1\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(['"])([\s\S]*?)\5\.split\s*\(\s*['"]\|['"]\s*\)/
  );
  if (!m) return '';
  let payload = m[2].replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\\\/g, '\\');
  const radix = Math.max(2, Math.min(36, Number(m[3]) || 36));
  let count = Number(m[4]) || 0;
  const sym = m[6].split('|');

  const encode = (c) => {
    const prefix = c < radix ? '' : encode(Math.floor(c / radix));
    const rem = c % radix;
    return prefix + (rem > 35 ? String.fromCharCode(rem + 29) : rem.toString(36));
  };

  const dict = new Map();
  while (count--) {
    const anahtar = encode(count);
    dict.set(anahtar, sym[count] || anahtar);
  }
  return payload.replace(/\b\w+\b/g, (w) => (dict.has(w) ? dict.get(w) : w));
}

function ilkMedyaSatiri(pl, temelUrl) {
  const satirlar = String(pl || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (const l of satirlar) {
    if (!l.startsWith('#')) {
      try {
        return new URL(l, temelUrl).toString();
      } catch (_) {
        return '';
      }
    }
  }
  return '';
}

function sesBilgisiCikar(pl) {
  const sesSatirlari = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
  const diller = [];
  for (const s of sesSatirlari) {
    const ad = (s.match(/NAME="([^"]+)"/i) || [])[1] || (s.match(/LANGUAGE="?([^",\s]+)"?/i) || [])[1];
    if (ad && !diller.includes(ad)) diller.push(ad);
  }
  const trSes = sesSatirlari.some(m3u8AudioSatiriTrMi);
  return {
    sesSayisi: sesSatirlari.length,
    trSes,
    diller,
  };
}

/**
 * HLS (.m3u8) manifestini ve isteğe bağlı olarak ilk varyant + ilk medya parçasını doğrular.
 * @returns {Promise<{url: string, pl: string, kalite: string, sesSayisi: number, trSes: boolean, diller: string[]}|null>}
 */
export async function hlsDogrula(
  m3u8Url,
  headers = {},
  { ms = 7000, parcaKontrol = true, fetchFn = null } = {}
) {
  const f = fetchFn || globalThis.fetch;
  if (typeof f !== 'function') return null;
  try {
    const r = await f(m3u8Url, { headers, signal: zamanAsimi(ms) });
    if (!r || !r.ok) return null;
    const pl = await r.text().catch(() => '');
    if (!/#EXTM3U/.test(pl.slice(0, 400))) return null;

    const finalUrl = gercekAkisUrl(r.url, m3u8Url);
    let altPl = pl;
    let altUrl = finalUrl;

    if (parcaKontrol) {
      if (/#EXT-X-STREAM-INF/i.test(pl)) {
        const varyant = ilkMedyaSatiri(pl, finalUrl);
        if (!varyant) return null;
        const r2 = await f(varyant, { headers, signal: zamanAsimi(Math.min(ms, 8000)) });
        if (!r2 || !r2.ok) return null;
        altPl = await r2.text().catch(() => '');
        if (!/#EXTM3U/.test(altPl.slice(0, 400))) return null;
        altUrl = gercekAkisUrl(r2.url, varyant);
      }

      const parca = ilkMedyaSatiri(altPl, altUrl);
      if (parca) {
        const r3 = await f(parca, {
          headers: { ...headers, Range: 'bytes=0-1023' },
          signal: zamanAsimi(Math.min(ms, 8000)),
        });
        if (!r3 || (!r3.ok && r3.status !== 206)) return null;
        const ct = String(r3.headers?.get?.('content-type') || '').toLowerCase();
        if (ct.includes('text/html') || ct.includes('application/json')) return null;
      } else if (!/#EXTINF/i.test(altPl)) {
        return null;
      }
    }

    const ses = sesBilgisiCikar(pl);
    const kalite = kaliteEtiket(pl) || '720p';
    return {
      url: finalUrl,
      pl,
      kalite,
      sesSayisi: ses.sesSayisi,
      trSes: ses.trSes,
      diller: ses.diller,
    };
  } catch (_) {
    return null;
  }
}

/**
 * Doğrudan MP4 akışını Range: bytes=0-65535 ile doğrular.
 * @returns {Promise<boolean>}
 */
export async function mp4Dogrula(
  mp4Url,
  headers = {},
  { ms = 7000, fetchFn = null, range = 'bytes=0-65535' } = {}
) {
  const f = fetchFn || globalThis.fetch;
  if (typeof f !== 'function') return false;
  try {
    const r = await f(mp4Url, {
      headers: { ...headers, Range: range },
      signal: zamanAsimi(ms),
    });
    if (!r || (!r.ok && r.status !== 206)) return false;
    const ct = String(r.headers?.get?.('content-type') || '').toLowerCase();
    return !ct.includes('text/html') && !ct.includes('application/json');
  } catch (_) {
    return false;
  }
}
