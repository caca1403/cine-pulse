/* ==========================================================================
   CinePulse — "Iodine" çekirdeği (JetFilmizle — TR Dublaj & Altyazı)
   --------------------------------------------------------------------------
   0-iframe, 0-CAPTCHA kuralı: jetfilmizle.eu/arama?q=... üzerinden filmi
   bulur, POST /jetplayer ile kaynak iframe'lerini alır (ok.ru, videopark,
   vidmoly, pixeldrain vb.) ve doğrudan .m3u8/.mp4 akışına çözüp doğrular.
   ========================================================================== */

import {
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugPuani,
  yilUyar,
  kaliteEtiket,
  rplayerPaketiCoz,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';
import { sifreCoz } from '../kodCozler.js';

const AD = 'Iodine';
const VARSAYILAN_KOK = 'https://jetfilmizle.eu';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function kokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli && /^https?:\/\//i.test(canli)) return canli.replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
}

function zamanAsimi(ms) {
  try {
    return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(ms)
      : undefined;
  } catch (_) {
    return undefined;
  }
}

function htmlEntityCoz(s) {
  return String(s || '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

async function metinGet(url, fetchFn, ref, ms = 7000) {
  try {
    const r = await fetchFn(url, {
      headers: { 'User-Agent': UA, ...(ref ? { Referer: ref } : {}), Accept: 'text/html,*/*' },
      signal: zamanAsimi(ms),
    });
    if (!r || !r.ok) return '';
    return await r.text();
  } catch (_) {
    return '';
  }
}

function okruCoz(html) {
  const optsRaw = String(html || '').match(/data-options=["']([^"']+)["']/i)?.[1];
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
    const videolar = Array.isArray(meta.videos) ? [...meta.videos] : [];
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

async function embedCoz(embedUrl, movieUrl, fetchFn) {
  const tamUrl = embedUrl.startsWith('//') ? `https:${embedUrl}` : embedUrl;
  if (!/^https?:\/\//i.test(tamUrl)) return null;

  const pdId = tamUrl.match(/pixeldrain\.com\/(?:u|e|l)\/([a-zA-Z0-9_-]+)/i)?.[1];
  if (pdId) {
    return { url: `https://pixeldrain.com/api/file/${pdId}`, ref: 'https://pixeldrain.com/', kalite: '1080p', format: 'mp4' };
  }

  const html = await metinGet(tamUrl, fetchFn, movieUrl, 7000);
  if (!html) return null;

  if (/ok\.ru|odnoklassniki/i.test(tamUrl)) {
    const ok = okruCoz(html);
    if (ok?.url) return ok;
  }

  const temiz = html.replace(/\\\//g, '/');
  const dogrudan = sifreCoz(temiz)
    || rplayerPaketiCoz(temiz, tamUrl)
    || temiz.match(/sources\s*:\s*\[\s*\{\s*file\s*:\s*["'](https?:\/\/[^"']+\.(?:m3u8|mp4)[^"']*)["']/i)?.[1]
    || temiz.match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/i)?.[0]
    || temiz.match(/https?:\/\/[^"'\s<>\\]+\.mp4(?:\?[^"'\s<>\\]*)?/i)?.[0];
  if (!dogrudan || !/^https?:\/\//i.test(dogrudan)) return null;

  let ref = movieUrl;
  try { ref = `${new URL(tamUrl).origin}/`; } catch (_) {}
  return {
    url: dogrudan,
    ref,
    kalite: '1080p',
    format: /\.mp4(\?|$)/i.test(dogrudan) ? 'mp4' : 'm3u8',
  };
}

async function akisDogrula(cozum, fetchFn) {
  const headers = { 'User-Agent': UA, Referer: cozum.ref };
  try {
    if (cozum.format === 'mp4') {
      const r = await fetchFn(cozum.url, { headers: { ...headers, Range: 'bytes=0-63' }, signal: zamanAsimi(7000) });
      if (!r || (!r.ok && r.status !== 206)) return null;
      const ct = String(r.headers?.get?.('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) return null;
      return { kalite: cozum.kalite, headers };
    }
    const mr = await fetchFn(cozum.url, { headers, signal: zamanAsimi(7000) });
    if (!mr || !mr.ok) return null;
    const mt = await mr.text();
    if (!/#EXTM3U/.test(mt.slice(0, 300))) return null;
    return { kalite: kaliteEtiket(mt) || cozum.kalite, headers };
  } catch (_) {
    return null;
  }
}

export async function getStreams(kimlik, tur = 'movie', _sezon = 1, _bolum = 1, secenekler = {}) {
  if (tur === 'tv') return [];
  const fetchFn = secenekler.fetchFn || globalThis.fetch;
  const kok = kokAl();

  const bilgi = await tmdbBilgi(kimlik, 'movie');
  const adaylar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '').trim()];
  const sorgular = [...new Set([bilgi?.imdbId, ...adaylar].filter(Boolean))].slice(0, 3);
  if (!sorgular.length) return [];

  const gorulenFilm = new Map();
  for (const q of sorgular) {
    const html = await metinGet(`${kok}/arama?q=${encodeURIComponent(q)}`, fetchFn, `${kok}/`, 7000);
    if (!html) continue;
    const re = new RegExp(`href=["'](${kok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/film/([a-z0-9-]+))["']`, 'gi');
    for (const m of html.matchAll(re)) {
      const url = m[1];
      if (gorulenFilm.has(url)) continue;
      const slugBaslik = m[2].replace(/-/g, ' ');
      const sp = /^tt\d+$/i.test(q) ? 1 : Math.max(...adaylar.map((a) => slugPuani(a, sadeles(slugBaslik))));
      gorulenFilm.set(url, { url, skor: sp });
    }
    if (gorulenFilm.size > 0 && (/^tt\d+$/i.test(q) || [...gorulenFilm.values()].some((x) => x.skor >= 0.75))) break;
  }

  const secilen = [...gorulenFilm.values()]
    .filter((x) => x.skor >= 0.5)
    .sort((a, b) => b.skor - a.skor)[0];
  if (!secilen) return [];

  const filmHtml = await metinGet(secilen.url, fetchFn, `${kok}/`, 7000);
  if (!filmHtml) return [];

  const filmId = filmHtml.match(/name=["']film_id["'][^>]*value=["'](\d+)["']/i)?.[1]
    || filmHtml.match(/value=["'](\d+)["'][^>]*name=["']film_id["']/i)?.[1];
  if (!filmId) return [];

  const butonlar = [];
  const gorulenBtn = new Set();
  for (const m of filmHtml.matchAll(/<button[^>]*class=["'][^"']*player-source-btn[^"']*["'][^>]*>/gi)) {
    const tag = m[0];
    const idx = tag.match(/data-source-index=["'](\d+)["']/i)?.[1];
    const tip = tag.match(/data-player-type=["']([^"']+)["']/i)?.[1];
    if (idx == null || !tip) continue;
    const key = `${tip}:${idx}`;
    if (gorulenBtn.has(key)) continue;
    gorulenBtn.add(key);
    butonlar.push({ idx, tip });
  }
  if (!butonlar.length) return [];

  const sonuc = [];
  const gorulenUrl = new Set();

  const cozumler = await Promise.all(
    butonlar.slice(0, 8).map(async ({ idx, tip }) => {
      try {
        const pr = await fetchFn(`${kok}/jetplayer`, {
          method: 'POST',
          headers: {
            'User-Agent': UA,
            'Content-Type': 'application/x-www-form-urlencoded',
            'X-Requested-With': 'XMLHttpRequest',
            Referer: secilen.url,
          },
          body: `film_id=${encodeURIComponent(filmId)}&source_index=${encodeURIComponent(idx)}&player_type=${encodeURIComponent(tip)}`,
          signal: zamanAsimi(7000),
        });
        if (!pr || !pr.ok) return null;
        const pHtml = await pr.text();
        const iframeSrc = pHtml.match(/<iframe[^>]+src=["']([^"']+)["']/i)?.[1];
        if (!iframeSrc) return null;
        const cozum = await embedCoz(iframeSrc, secilen.url, fetchFn);
        if (!cozum?.url) return null;
        const dogrulanan = await akisDogrula(cozum, fetchFn);
        if (!dogrulanan) return null;
        return { cozum, dogrulanan, tip };
      } catch (_) {
        return null;
      }
    }),
  );

  for (const item of cozumler) {
    if (!item || gorulenUrl.has(item.cozum.url)) continue;
    gorulenUrl.add(item.cozum.url);
    const dublaj = item.tip === 'dublaj';
    sonuc.push({
      name: AD,
      title: `${AD} Sunucu ${sonuc.length + 1} · ${dublaj ? 'Türkçe Dublaj' : 'Türkçe Altyazı'} · ${item.dogrulanan.kalite}`,
      url: item.cozum.url,
      quality: item.dogrulanan.kalite,
      format: item.cozum.format,
      isHls: item.cozum.format === 'm3u8',
      isDirectVideo: true,
      oncedenDogrulandi: true,
      diller: dublaj ? ['tr'] : ['altyazi'],
      trSes: dublaj,
      trAltyazi: !dublaj,
      dilDurumu: dublaj ? 'dublaj' : 'altyazi',
      headers: item.dogrulanan.headers,
    });
  }

  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
