/* ==========================================================================
   CinePulse — Merkezi FirePlayer / VidPapi (do=getVideo) Çıkarıcısı
   ========================================================================== */

import { sadeles, zamanAsimi } from '../ortakCekirdek.js';
import {
  DEFAULT_UA,
  gercekAkisUrl,
  hlsDogrula,
  mp4Dogrula,
  mutlakUrl,
} from './ortak.js';

/** URL'nin FirePlayer / VidPapi embedi olup olmadığını kontrol eder. */
export function firePlayerEslesir(url) {
  return /\/video\/[a-f0-9]{16,}|player\/index\.php\?data=|vidpapi\.|dtpasn|playerdkorea|molystream/i.test(
    String(url || '')
  );
}

/** FirePlayer URL'sinden video hash'ini çıkarır (?data=... veya /video/<hash>). */
export function firePlayerHashCikar(embedUrl) {
  try {
    const u = new URL(String(embedUrl || '').trim());
    const dataParam = u.searchParams.get('data');
    if (dataParam && /^[a-z0-9_-]{8,}$/i.test(dataParam)) return dataParam;
    const m = u.pathname.match(/\/video\/([a-f0-9]{16,})/i);
    if (m?.[1]) return m[1];
    const seg = u.pathname.split('/').filter(Boolean).pop() || '';
    if (seg && !/\.php$/i.test(seg) && /^[a-z0-9_-]{4,}$/i.test(seg)) return seg;
  } catch (_) {}
  return '';
}

function firePlayerAltYazilar(j, origin) {
  const subs = [];
  const hamListe = Array.isArray(j?.subtitles) ? j.subtitles : (Array.isArray(j?.tracks) ? j.tracks : []);
  for (const s of hamListe) {
    const url = mutlakUrl(s?.file || s?.src || s?.url || '', origin);
    if (!url || !/^https?:\/\//i.test(url)) continue;
    const label = String(s?.label || s?.name || s?.lang || 'Türkçe Altyazı').trim();
    const lang = sadeles(s?.lang || s?.language || label).includes('en') ? 'en' : 'tr';
    subs.push({ id: `sub_${lang}_${subs.length}`, label, name: label, lang, language: lang, title: label, url });
  }
  return subs;
}

/**
 * FirePlayer / VidPapi embed URL'sini `do=getVideo` POST isteğiyle çözer.
 */
export async function firePlayerCoz(
  embedUrl,
  { referer = '', ua = DEFAULT_UA, dogrula = true, parcaKontrol = false, ms = 7500, fetchFn = null } = {}
) {
  const f = fetchFn || globalThis.fetch;
  if (typeof f !== 'function') return null;

  try {
    const temizUrl = String(embedUrl || '').replace(/&amp;/g, '&').trim();
    const u = new URL(temizUrl);
    const hash = firePlayerHashCikar(temizUrl);
    if (!hash) return null;

    const postUrl = `${u.origin}/player/index.php?data=${encodeURIComponent(hash)}&do=getVideo`;
    const r = await f(postUrl, {
      method: 'POST',
      headers: {
        'User-Agent': ua,
        Referer: temizUrl,
        Origin: u.origin,
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: `hash=${encodeURIComponent(hash)}&r=${encodeURIComponent(referer || '')}`,
      signal: zamanAsimi(ms),
    });
    if (!r || !r.ok) return null;

    const j = await r.json().catch(() => null);
    const adayKaynaklar = [j?.videoSource, j?.securedLink]
      .map((s) => String(s || '').trim())
      .filter((s) => /^https?:\/\//i.test(s));
    if (!adayKaynaklar.length) return null;

    const headers = { 'User-Agent': ua, Referer: `${u.origin}/`, Origin: u.origin };
    const subtitles = firePlayerAltYazilar(j, u.origin);

    for (const src of adayKaynaklar) {
      const hlsMi = Boolean(j?.hls) || /\.m3u8|master\.txt/i.test(src);
      if (hlsMi) {
        if (!dogrula) {
          return {
            url: gercekAkisUrl(src, src),
            format: 'm3u8',
            isHls: true,
            headers,
            subtitles,
            quality: '1080p',
            extractor: 'fireplayer',
          };
        }
        const hls = await hlsDogrula(src, headers, { ms, parcaKontrol, fetchFn: f });
        if (hls) {
          return {
            url: gercekAkisUrl(hls.url, src),
            format: 'm3u8',
            isHls: true,
            headers,
            subtitles,
            pl: hls.pl || '',
            quality: hls.kalite,
            trSes: hls.trSes,
            sesSayisi: hls.sesSayisi,
            diller: hls.diller,
            extractor: 'fireplayer',
          };
        }
      } else {
        if (!dogrula || (await mp4Dogrula(src, headers, { ms, fetchFn: f }))) {
          return {
            url: gercekAkisUrl(src, src),
            format: 'mp4',
            isHls: false,
            headers,
            subtitles,
            quality: '720p',
            extractor: 'fireplayer',
          };
        }
      }
    }
    return null;
  } catch (_) {
    return null;
  }
}
