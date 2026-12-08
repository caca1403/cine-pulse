/* ==========================================================================
   CinePulse — Merkezi VidMoly / Vixolity Çıkarıcısı (Extractor)
   ========================================================================== */

import { metinAl, sadeles, zamanAsimi } from '../ortakCekirdek.js';
import {
  DEFAULT_UA,
  cfEngelliMi,
  evalPaketCoz,
  hlsDogrula,
  kacisCoz,
  mutlakUrl,
} from './ortak.js';

/** URL'nin VidMoly / Vixolity / Bemoly gömüsüne ait olup olmadığını kontrol eder. */
export function vidmolyEslesir(url) {
  return /vidmoly\.|vixolity\.|\/bemoly\/bemoly\.php/i.test(String(url || ''));
}

function vidmolyUrlAc(embedUrl) {
  const ham = String(embedUrl || '').trim();
  const bemoly = ham.match(/\/bemoly\/bemoly\.php\?url=(https?:\/\/vidmoly\.[^"'&\s]+)/i)?.[1];
  if (bemoly) return mutlakUrl(bemoly, 'https://vidmoly.to');
  return mutlakUrl(ham, 'https://vidmoly.to');
}

function altyazilariCikar(html, origin) {
  const subs = [];
  const gorulen = new Set();
  const ekle = (u, etiket) => {
    const url = mutlakUrl(u, origin);
    if (!url || !/\.(?:vtt|srt)(?:\?|$)/i.test(url) || /thumbs\.vtt/i.test(url) || gorulen.has(url)) return;
    gorulen.add(url);
    const birlesik = sadeles(`${etiket} ${url}`);
    const lang = birlesik.includes('eng') || birlesik.includes('/en') ? 'en' : 'tr';
    const label = String(etiket || (lang === 'tr' ? 'Türkçe Altyazı' : 'İngilizce')).trim();
    subs.push({ id: `sub_${lang}_${subs.length}`, label, name: label, lang, language: lang, title: label, url });
  };
  const tracksM = String(html || '').match(/tracks\s*:\s*(\[\s*\{[\s\S]*?\}\s*\])/i);
  if (tracksM) {
    for (const tm of tracksM[1].matchAll(/(?:file|src)\s*:\s*["']([^"']+\.(?:vtt|srt)[^"']*)["'](?:[\s\S]{0,120}?label\s*:\s*["']([^"']*)["'])?/gi)) {
      ekle(tm[1], tm[2] || 'Türkçe Altyazı');
    }
  }
  for (const m of kacisCoz(html).matchAll(/(https?:\/\/[^\s"'\\<>]+\.(?:vtt|srt)[^\s"'\\<>]*)/gi)) {
    ekle(m[1], 'Türkçe Altyazı');
  }
  return subs;
}

function m3u8Cikar(html, origin) {
  const acikParcalar = [];
  const paketRe = /eval\s*\(\s*function\s*\(\s*p\s*,\s*a\s*,\s*c\s*,\s*k\s*,\s*e\s*,\s*[dr]\s*\)[\s\S]*?\.split\s*\(\s*['"]\|['"]\s*\)\s*,\s*0\s*,\s*\{\}\s*\)\s*\)/g;
  for (const pm of html.matchAll(paketRe)) {
    let acik = evalPaketCoz(pm[0]);
    if (!acik) continue;
    if (/function\s*\(\s*p\s*,\s*a\s*,\s*c\s*,\s*k\s*,\s*e\s*,\s*[dr]\s*\)/.test(acik)) {
      acik = evalPaketCoz(acik) || acik;
    }
    const temiz = acik
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
      .replace(/\\\//g, '/')
      .replace(/\\/g, '');
    acikParcalar.push(temiz);
  }
  const acikGovde = acikParcalar.join('\n');

  const meta = html.match(/<meta\s+name=["']cp-kn-adres["']\s+content=["']([^"']+)["']/i)?.[1];
  if (meta && /^https?:\/\//i.test(meta)) return { m3u8: kacisCoz(meta), acikGovde };

  for (const temiz of acikParcalar) {
    const fm =
      temiz.match(/["']?file["']?\s*:\s*["']([^"']+\.m3u8[^"']*)["']/i) ||
      temiz.match(/(https?:\/\/[^\s"'`<>]+\.m3u8[^\s"'`<>]*)/i);
    if (fm) {
      const aday = mutlakUrl(fm[1] || fm[0], origin);
      if (aday) return { m3u8: aday, acikGovde };
    }
  }

  const fileM = html.match(/\bfile\s*:\s*["'](https?:\/\/[^"']+\.m3u8[^"']*)["']/i)?.[1];
  if (fileM) return { m3u8: kacisCoz(fileM), acikGovde };

  const raw = kacisCoz(html).match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/i)?.[0];
  return { m3u8: raw || '', acikGovde };
}

/**
 * VidMoly / Vixolity embed URL'sinden doğrulanmış HLS akışını ve altyazıları çıkarır.
 */
export async function vidmolyCoz(
  embedUrl,
  { referer = '', ua = DEFAULT_UA, dogrula = true, parcaKontrol = true, ms = 8000, fetchFn = null, sayfaAl = null, html: hazirHtml = '' } = {}
) {
  const url = vidmolyUrlAc(embedUrl);
  if (!url) return null;
  let origin = '';
  try {
    origin = new URL(url).origin;
  } catch (_) {
    return null;
  }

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

  if (!html || cfEngelliMi(html)) return null;

  const { m3u8, acikGovde } = m3u8Cikar(html, origin);
  if (!m3u8 || !/^https?:\/\//i.test(m3u8)) return null;

  const headers = { 'User-Agent': ua, Referer: `${origin}/`, Origin: origin, Accept: '*/*' };
  const subtitles = altyazilariCikar(acikGovde ? `${html}\n${acikGovde}` : html, origin);

  if (!dogrula) {
    return {
      url: m3u8,
      format: 'm3u8',
      isHls: true,
      headers,
      subtitles,
      quality: '720p',
      pl: '',
      trSes: false,
      sesSayisi: 0,
      diller: [],
      extractor: 'vidmoly',
    };
  }

  const hls = await hlsDogrula(m3u8, headers, { ms, parcaKontrol, fetchFn });
  if (!hls) return null;

  return {
    url: hls.url || m3u8,
    format: 'm3u8',
    isHls: true,
    headers,
    subtitles,
    quality: hls.kalite,
    pl: hls.pl,
    trSes: hls.trSes,
    sesSayisi: hls.sesSayisi,
    diller: hls.diller,
    extractor: 'vidmoly',
  };
}
