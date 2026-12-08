/* ==========================================================================
   CinePulse — Merkezi Sibnet (video.sibnet.ru) Çıkarıcısı (Extractor)
   ========================================================================== */

import { metinAl, zamanAsimi } from '../ortakCekirdek.js';
import { DEFAULT_UA, cfEngelliMi, mp4Dogrula, mutlakUrl } from './ortak.js';

/** URL'nin Sibnet embedine ait olup olmadığını kontrol eder. */
export function sibnetEslesir(url) {
  return /sibnet\.ru/i.test(String(url || ''));
}

/**
 * Sibnet embed URL'sinden veya halihazırda çekilmiş HTML'inden MP4 akışını çıkarır.
 */
export async function sibnetCoz(
  embedUrl,
  { referer = '', ua = DEFAULT_UA, dogrula = true, ms = 7000, fetchFn = null, html: hazirHtml = '' } = {}
) {
  const cleanUrl = mutlakUrl(embedUrl, 'https://video.sibnet.ru');
  if (!cleanUrl && !hazirHtml) return null;

  let html = hazirHtml;
  if (!html) {
    if (fetchFn) {
      try {
        const r = await fetchFn(cleanUrl, {
          headers: { 'User-Agent': ua, Accept: 'text/html,application/xhtml+xml,*/*', ...(referer ? { Referer: referer } : {}) },
          signal: zamanAsimi(ms),
        });
        if (r?.ok) html = await r.text().catch(() => '');
      } catch (_) {}
    } else {
      html = await metinAl(cleanUrl, { ref: referer, ua, ms });
    }
  }

  if (!html || cfEngelliMi(html)) return null;

  const src = html.match(/player\.src\(\[\{\s*src:\s*["']([^"']+)["']/i)?.[1];
  if (!src) return null;

  const tamUrl = mutlakUrl(src, 'https://video.sibnet.ru');
  if (!tamUrl || !/^https?:\/\//i.test(tamUrl)) return null;

  const headers = { 'User-Agent': ua, Referer: 'https://video.sibnet.ru/' };
  if (dogrula && !(await mp4Dogrula(tamUrl, headers, { ms, fetchFn }))) {
    return null;
  }

  return {
    url: tamUrl,
    format: 'mp4',
    isHls: false,
    headers,
    subtitles: [],
    quality: '720p',
    extractor: 'sibnet',
  };
}
