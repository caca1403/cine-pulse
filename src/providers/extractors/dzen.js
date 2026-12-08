/* ==========================================================================
   CinePulse — Merkezi Dzen.ru (Yandex Zen) Çıkarıcısı (Extractor)
   ========================================================================== */

import { metinAl, zamanAsimi } from '../ortakCekirdek.js';
import {
  DEFAULT_UA,
  cfEngelliMi,
  hlsDogrula,
  mp4Dogrula,
  mutlakUrl,
} from './ortak.js';

/** URL'nin dzen.ru gömüsüne ait olup olmadığını kontrol eder. */
export function dzenEslesir(url) {
  return /dzen\.ru/i.test(String(url || ''));
}

/**
 * Dzen.ru embed URL'sinden veya halihazırda çekilmiş HTML'inden HLS/MP4 akışı çıkarır.
 */
export async function dzenCoz(
  embedUrl,
  { referer = '', ua = DEFAULT_UA, dogrula = false, parcaKontrol = false, ms = 7000, fetchFn = null, html: hazirHtml = '' } = {}
) {
  const cleanUrl = mutlakUrl(embedUrl, 'https://dzen.ru');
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

  const temiz = String(html).replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
  const headers = { 'User-Agent': ua, Referer: 'https://dzen.ru/' };

  const hlsUrl = temiz.match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/i)?.[0];
  if (hlsUrl) {
    if (dogrula) {
      const hls = await hlsDogrula(hlsUrl, headers, { ms, parcaKontrol, fetchFn });
      if (!hls) return null;
      return {
        url: hls.url,
        format: 'm3u8',
        isHls: true,
        headers,
        subtitles: [],
        quality: hls.kalite,
        extractor: 'dzen',
      };
    }
    return {
      url: hlsUrl,
      format: 'm3u8',
      isHls: true,
      headers,
      subtitles: [],
      quality: '1080p',
      extractor: 'dzen',
    };
  }

  const mp4Url = temiz.match(/https?:\/\/[^"'\s<>\\]+\.mp4[^"'\s<>\\]*/i)?.[0];
  if (!mp4Url) return null;
  if (dogrula && !(await mp4Dogrula(mp4Url, headers, { ms, fetchFn }))) {
    return null;
  }

  return {
    url: mp4Url,
    format: 'mp4',
    isHls: false,
    headers,
    subtitles: [],
    quality: '720p',
    extractor: 'dzen',
  };
}
