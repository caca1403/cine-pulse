/* ==========================================================================
   CinePulse — Merkezi PixelDrain Çıkarıcısı (Extractor)
   ========================================================================== */

import { DEFAULT_UA, mp4Dogrula } from './ortak.js';

/** URL'nin PixelDrain (/u|e|l/<id>) bağlantısı olup olmadığını kontrol eder. */
export function pixeldrainEslesir(url) {
  return /pixeldrain\.com\/(?:u|e|l)\/([a-zA-Z0-9_-]+)/i.test(String(url || ''));
}

/**
 * PixelDrain URL'sinden doğrudan `/api/file/<id>` MP4 akışı üretir.
 */
export async function pixeldrainCoz(
  embedUrl,
  { ua = DEFAULT_UA, dogrula = false, ms = 7000, fetchFn = null } = {}
) {
  const m = String(embedUrl || '').match(/pixeldrain\.com\/(?:u|e|l)\/([a-zA-Z0-9_-]+)/i);
  if (!m?.[1]) return null;

  const tamUrl = `https://pixeldrain.com/api/file/${m[1]}`;
  const headers = { 'User-Agent': ua, Referer: 'https://pixeldrain.com/' };
  if (dogrula && !(await mp4Dogrula(tamUrl, headers, { ms, fetchFn }))) {
    return null;
  }

  return {
    url: tamUrl,
    format: 'mp4',
    isHls: false,
    headers,
    subtitles: [],
    quality: '1080p',
    extractor: 'pixeldrain',
  };
}
