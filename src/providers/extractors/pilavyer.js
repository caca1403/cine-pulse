/* ==========================================================================
   CinePulse — Merkezi Pilavyer (s.php?s=... → __PLAYER__) Çıkarıcısı
   ========================================================================== */

import { metinAl, zamanAsimi } from '../ortakCekirdek.js';
import {
  DEFAULT_UA,
  gercekAkisUrl,
  hlsDogrula,
  kacisCoz,
} from './ortak.js';

const VARSAYILAN_OYNATICI = 'https://pilavyerplay.top';

/** URL'nin Pilavyer oynatıcısına ait olup olmadığını kontrol eder. */
export function pilavyerEslesir(url) {
  return /pilavyer/i.test(String(url || ''));
}

function pilavyerHedefCoz(hedef, playerOrigin) {
  const ham = String(hedef || '').trim();
  if (!ham) return { sUrl: '', origin: '' };
  if (/^https?:\/\//i.test(ham)) {
    try {
      const u = new URL(ham);
      const pv = u.searchParams.get('s') || u.searchParams.get('v') || '';
      if (/\/assets\/js\/s\.php/i.test(u.pathname)) {
        return { sUrl: ham, origin: u.origin };
      }
      if (pv) {
        return { sUrl: `${u.origin}/assets/js/s.php?s=${encodeURIComponent(pv)}`, origin: u.origin };
      }
      return { sUrl: ham, origin: u.origin };
    } catch (_) {
      return { sUrl: '', origin: '' };
    }
  }
  const cleanOrigin = String(playerOrigin || VARSAYILAN_OYNATICI).replace(/\/+$/, '');
  return {
    sUrl: `${cleanOrigin}/assets/js/s.php?s=${encodeURIComponent(ham)}`,
    origin: cleanOrigin,
  };
}

/**
 * Pilavyer embed URL'si veya `data-pv` token'ından HLS akışı ve altyazıları çıkarır.
 */
export async function pilavyerCoz(
  hedef,
  {
    playerOrigin = VARSAYILAN_OYNATICI,
    referer = '',
    fallbackReferer = '',
    ua = DEFAULT_UA,
    dogrula = true,
    parcaKontrol = true,
    ms = 8000,
    fetchFn = null,
    sayfaAl = null,
  } = {}
) {
  const { sUrl, origin } = pilavyerHedefCoz(hedef, playerOrigin);
  if (!sUrl || !origin) return null;

  const oku = async (ref) => {
    if (typeof sayfaAl === 'function') {
      return sayfaAl(sUrl, { ref, ua, ms }).catch(() => '');
    }
    if (fetchFn) {
      try {
        const r = await fetchFn(sUrl, {
          headers: { 'User-Agent': ua, Accept: 'text/html,*/*', ...(ref ? { Referer: ref } : {}) },
          signal: zamanAsimi(ms),
        });
        return r?.ok ? await r.text().catch(() => '') : '';
      } catch (_) {
        return '';
      }
    }
    return metinAl(sUrl, { ref, ms, basliklar: { 'User-Agent': ua } });
  };

  let sHtml = await oku(referer);
  if (!sHtml && fallbackReferer && fallbackReferer !== referer) {
    sHtml = await oku(fallbackReferer);
  }
  if (!sHtml) return null;

  const pMatch = sHtml.match(/window\.__PLAYER__\s*=\s*(\{[\s\S]*?\});/);
  if (!pMatch) return null;

  let pData = null;
  try {
    pData = JSON.parse(pMatch[1]);
  } catch (_) {
    return null;
  }

  const hamStream = kacisCoz(pData?.stream || '').trim();
  if (!/^https?:\/\//i.test(hamStream)) return null;
  const streamUrl = gercekAkisUrl(hamStream, hamStream);

  const subtitles = [];
  for (const s of Array.isArray(pData?.subs) ? pData.subs : []) {
    const u = kacisCoz(s?.src || s?.url || '').trim();
    if (!/^https?:\/\//i.test(u)) continue;
    const lang = String(s?.lang || 'tr').toLowerCase().startsWith('tr') ? 'tr' : 'en';
    const label = String(s?.label || (lang === 'tr' ? 'Türkçe Altyazı' : 'İngilizce Altyazı'));
    subtitles.push({ id: `sub_${lang}_${subtitles.length}`, label, lang, language: lang, title: label, name: label, url: u });
  }

  const headers = {
    'User-Agent': ua,
    Referer: `${origin}/`,
    Origin: origin,
    Accept: '*/*',
  };

  const audios = Array.isArray(pData?.audios) ? pData.audios : [];

  if (!dogrula) {
    return {
      url: streamUrl,
      format: 'm3u8',
      isHls: true,
      headers,
      subtitles,
      audios,
      pl: '',
      quality: '720p',
      trSes: false,
      sesSayisi: 0,
      diller: [],
      extractor: 'pilavyer',
    };
  }

  const hls = await hlsDogrula(streamUrl, headers, { ms, parcaKontrol, fetchFn });
  if (!hls) return null;

  return {
    url: gercekAkisUrl(hls.url, streamUrl),
    format: 'm3u8',
    isHls: true,
    headers,
    subtitles,
    audios,
    pl: hls.pl || '',
    quality: hls.kalite,
    trSes: hls.trSes,
    sesSayisi: hls.sesSayisi,
    diller: hls.diller,
    extractor: 'pilavyer',
  };
}
