/* ==========================================================================
   CinePulse — "Molybdenum" çekirdeği (SonAnime — Saf JSON API)
   --------------------------------------------------------------------------
   0-iframe, 0-CAPTCHA kuralı: api.sonanime.com JSON API üzerinden doğrudan
   1080p/720p/480p/360p MP4 akışlarını alır ve HTTP 200/206 ile doğrular.
   ========================================================================== */

import {
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugPuani,
  yilUyar,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Molybdenum';
const VARSAYILAN_KOK = 'https://sonanime.com';
const VARSAYILAN_API = 'https://api.sonanime.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function apiKokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli && /^https?:\/\//i.test(canli)) {
      const u = new URL(canli);
      if (u.hostname.startsWith('api.')) return u.origin;
      return `https://api.${u.hostname.replace(/^www\./, '')}`;
    }
  } catch (_) {}
  return VARSAYILAN_API;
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

async function jsonGet(url, fetchFn = globalThis.fetch, ms = 7000) {
  try {
    const r = await fetchFn(url, {
      headers: { 'User-Agent': UA, Referer: `${VARSAYILAN_KOK}/`, Accept: 'application/json' },
      signal: zamanAsimi(ms),
    });
    if (!r || !r.ok) return null;
    return await r.json();
  } catch (_) {
    return null;
  }
}

async function mp4Dogrula(url, fetchFn = globalThis.fetch) {
  try {
    const r = await fetchFn(url, {
      headers: { 'User-Agent': UA, Referer: `${VARSAYILAN_KOK}/`, Range: 'bytes=0-63' },
      signal: zamanAsimi(7000),
    });
    if (!r || (!r.ok && r.status !== 206)) return false;
    const ct = String(r.headers?.get?.('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) return false;
    return true;
  } catch (_) {
    return false;
  }
}

function altyazilariCoz(hamSubs) {
  if (!Array.isArray(hamSubs)) return [];
  const out = [];
  for (const s of hamSubs) {
    const url = s?.url || s?.src || s?.file || '';
    if (!/^https?:\/\//i.test(url)) continue;
    const lang = String(s?.lang || s?.language || 'tr').toLowerCase();
    const label = String(s?.label || s?.name || (lang === 'tr' ? 'Türkçe' : lang.toUpperCase()));
    out.push({ url, src: url, lang, label });
  }
  return out;
}

const TMDB_KEY = '4e44d9029b1270a757cddc766a1bcb63';

async function enBasliklarAl(kimlik, tur, fetchFn) {
  const id = String(kimlik || '').trim();
  if (!/^\d+$/.test(id)) return [];
  const d = await jsonGet(`https://api.themoviedb.org/3/${tur === 'movie' ? 'movie' : 'tv'}/${id}?api_key=${TMDB_KEY}&language=en-US`, fetchFn, 5000);
  const ad = d?.name || d?.title || '';
  if (!ad) return [];
  const out = [ad];
  if (ad.includes(':')) out.push(ad.split(':')[0].trim());
  return out;
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1, secenekler = {}) {
  const fetchFn = secenekler.fetchFn || globalThis.fetch;
  const apiKok = apiKokAl();

  const [bilgi, enAdlar] = await Promise.all([
    tmdbBilgi(kimlik, tur === 'movie' ? 'movie' : 'tv'),
    enBasliklarAl(kimlik, tur, fetchFn),
  ]);
  const adaylar = [...new Set([...enAdlar, ...(bilgi ? adayBasliklar(bilgi) : [String(kimlik || '').trim()])])].filter(Boolean);
  if (!adaylar.length) return [];

  const gorulenSlug = new Map();
  for (const soru of adaylar.slice(0, 3)) {
    const liste = await jsonGet(`${apiKok}/api/anime/search?q=${encodeURIComponent(soru)}`, fetchFn);
    if (!Array.isArray(liste)) continue;
    for (const item of liste) {
      if (!item?.anime_link || gorulenSlug.has(item.anime_link)) continue;
      const ad = sadeles(item.anime_name || '');
      const sp = Math.max(...adaylar.map((a) => slugPuani(a, ad)));
      const yilBonus = yilUyar(item.anime_year, bilgi?.yil) ? 0.15 : 0;
      gorulenSlug.set(item.anime_link, { item, skor: sp + yilBonus });
    }
    if ([...gorulenSlug.values()].some((x) => x.skor >= 0.85)) break;
  }

  const sirali = [...gorulenSlug.values()]
    .filter((x) => x.skor >= 0.5)
    .sort((a, b) => b.skor - a.skor)
    .slice(0, 2);
  if (!sirali.length) return [];

  const sNo = Math.max(1, parseInt(sezon, 10) || 1);
  const bNo = Math.max(1, parseInt(bolum, 10) || 1);

  for (const { item } of sirali) {
    const detay = await jsonGet(`${apiKok}/api/anime/link/${encodeURIComponent(item.anime_link)}`, fetchFn);
    const eps = Array.isArray(detay?.episodes) ? detay.episodes : [];
    if (!eps.length) continue;

    if (detay?.tmdb_id && bilgi?.tmdbId && Number(detay.tmdb_id) !== Number(bilgi.tmdbId) && sirali.length > 1) {
      continue;
    }

    const ep = eps.find((e) => Number(e?.anime_season || 1) === sNo && Number(e?.episode_number) === bNo)
      || (sNo === 1 ? eps.find((e) => Number(e?.episode_number) === bNo) : null)
      || (tur === 'movie' ? eps[0] : null);
    if (!ep) continue;

    const kaliteler = [
      { kalite: '1080p', url: ep.episode_link_1080 },
      { kalite: '720p', url: ep.episode_link_720 },
      { kalite: '480p', url: ep.episode_link_480 },
      { kalite: '360p', url: ep.episode_link_360 },
    ].filter((k) => typeof k.url === 'string' && /^https?:\/\//i.test(k.url));

    if (!kaliteler.length) continue;

    const subtitles = altyazilariCoz(ep.subtitles);
    const sonuc = [];
    for (const k of kaliteler.slice(0, 2)) {
      const ok = await mp4Dogrula(k.url, fetchFn);
      if (!ok) continue;
      sonuc.push({
        name: AD,
        title: `${AD} · Türkçe Altyazılı · ${k.kalite}`,
        url: k.url,
        quality: k.kalite,
        format: 'mp4',
        isHls: false,
        isDirectVideo: true,
        oncedenDogrulandi: true,
        diller: ['altyazi'],
        trSes: false,
        trAltyazi: true,
        dilDurumu: 'altyazi',
        headers: { Referer: `${VARSAYILAN_KOK}/`, 'User-Agent': UA },
        ...(subtitles.length ? { subtitles } : {}),
      });
    }
    if (sonuc.length) return sonuc;
  }

  return [];
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
