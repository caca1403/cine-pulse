/* ==========================================================================
   CinePulse — Merkezi OK.ru / Odnoklassniki Çıkarıcısı (Extractor)
   ========================================================================== */

import { metinAl, zamanAsimi } from '../ortakCekirdek.js';
import {
  DEFAULT_UA,
  hlsDogrula,
  mp4Dogrula,
  mutlakUrl,
} from './ortak.js';

/** URL'nin OK.ru / Odnoklassniki gömüsüne ait olup olmadığını kontrol eder. */
export function okRuEslesir(url) {
  return /(?:^|\/\/|\.)(?:ok\.ru|odnoklassniki\.ru)\/videoembed\//i.test(String(url || ''));
}

const KALITE_ETIKET = Object.freeze({
  ultra: '2160p',
  quad: '1440p',
  full: '1080p',
  hd: '720p',
  sd: '480p',
  low: '360p',
  lowest: '240p',
  mobile: '144p',
});

/**
 * OK.ru embed URL'sinden `data-options` JSON'ını okuyup HLS veya en iyi MP4 akışını çıkarır.
 */
export async function okRuCoz(
  embedUrl,
  { referer = '', ua = DEFAULT_UA, dogrula = false, parcaKontrol = false, ms = 9000, fetchFn = null, sayfaAl = null, html: hazirHtml = '' } = {}
) {
  const url = mutlakUrl(embedUrl, 'https://ok.ru');
  if (!url && !hazirHtml) return null;

  let html = hazirHtml;
  if (!html) {
    if (typeof sayfaAl === 'function') {
      html = await sayfaAl(url, { ref: referer, ua, ms }).catch(() => '');
    } else if (fetchFn) {
      try {
        const r = await fetchFn(url, {
          headers: { 'User-Agent': ua, Accept: 'text/html,application/xhtml+xml,*/*', ...(referer ? { Referer: referer } : {}) },
          signal: zamanAsimi(ms),
        });
        if (r?.ok) html = await r.text().catch(() => '');
      } catch (_) {}
    } else {
      html = await metinAl(url, { ref: referer, ua, ms });
    }
  }
  if (!html) return null;

  const optHam = html.match(/data-options=["']([^"']+)["']/i)?.[1];
  if (!optHam) return null;

  try {
    const opt = JSON.parse(optHam.replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
    const rawMeta = opt?.flashvars?.metadata;
    const md = typeof rawMeta === 'string' ? JSON.parse(rawMeta) : rawMeta;
    if (!md) return null;

    const headers = { 'User-Agent': ua, Referer: 'https://ok.ru/', Origin: 'https://ok.ru' };

    const hls = String(md.hlsMasterPlaylistUrl || md.hlsManifestUrl || '').trim();
    if (hls && /^https?:\/\//i.test(hls)) {
      if (dogrula) {
        const verified = await hlsDogrula(hls, headers, { ms, parcaKontrol, fetchFn });
        if (!verified) return null;
        return {
          url: verified.url,
          format: 'm3u8',
          isHls: true,
          headers,
          subtitles: [],
          quality: verified.kalite,
          extractor: 'okru',
        };
      }
      return {
        url: hls,
        format: 'm3u8',
        isHls: true,
        headers,
        subtitles: [],
        quality: '1080p',
        extractor: 'okru',
      };
    }

    const videos = Array.isArray(md.videos) ? [...md.videos] : [];
    const sira = ['ultra', 'quad', 'full', 'hd', 'sd', 'low', 'lowest', 'mobile'];
    videos.sort((a, b) => {
      const ia = sira.indexOf(String(a?.name || '').toLowerCase());
      const ib = sira.indexOf(String(b?.name || '').toLowerCase());
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

    const secili = videos.find((v) => /^https?:\/\//i.test(v?.url || ''));
    if (!secili?.url) return null;

    if (dogrula && !(await mp4Dogrula(secili.url, headers, { ms, fetchFn }))) {
      return null;
    }

    return {
      url: secili.url,
      format: 'mp4',
      isHls: false,
      headers,
      subtitles: [],
      quality: KALITE_ETIKET[String(secili.name || '').toLowerCase()] || '720p',
      extractor: 'okru',
    };
  } catch (_) {
    return null;
  }
}
