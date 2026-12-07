/* ==========================================================================
   CinePulse — "Ruthenium" çekirdeği (SeiCode — Saf JSON API + Tau-Video)
   --------------------------------------------------------------------------
   0-iframe, 0-CAPTCHA kuralı: next.seicode.net JSON API üzerinden bölümü
   bulur, tau-video.xyz JSON API ile doğrudan MP4 akışlarını çözer ve HTTP
   200/206 ile doğrular.
   ========================================================================== */

import {
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugPuani,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Ruthenium';
const VARSAYILAN_KOK = 'https://seicode.net';
const VARSAYILAN_API = 'https://next.seicode.net';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function apiKokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli && /^https?:\/\//i.test(canli)) {
      const u = new URL(canli);
      if (u.hostname.startsWith('next.')) return u.origin;
      return `https://next.${u.hostname.replace(/^www\./, '')}`;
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

async function jsonGet(url, fetchFn = globalThis.fetch, ref = `${VARSAYILAN_KOK}/`, ms = 7000) {
  try {
    const r = await fetchFn(url, {
      headers: { 'User-Agent': UA, Referer: ref, Accept: 'application/json' },
      signal: zamanAsimi(ms),
    });
    if (!r || !r.ok) return null;
    return await r.json();
  } catch (_) {
    return null;
  }
}

async function mp4Dogrula(url, fetchFn = globalThis.fetch, ref = 'https://tau-video.xyz/') {
  try {
    const r = await fetchFn(url, {
      headers: { 'User-Agent': UA, Referer: ref, Range: 'bytes=0-63' },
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

const TMDB_KEY = '4e44d9029b1270a757cddc766a1bcb63';

async function enBasliklarAl(kimlik, tur, fetchFn) {
  const id = String(kimlik || '').trim();
  if (!/^\d+$/.test(id)) return [];
  const d = await jsonGet(`https://api.themoviedb.org/3/${tur === 'movie' ? 'movie' : 'tv'}/${id}?api_key=${TMDB_KEY}&language=en-US`, fetchFn, `${VARSAYILAN_KOK}/`, 5000);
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

  const gorulen = new Map();
  for (const soru of adaylar.slice(0, 4)) {
    const liste = await jsonGet(`${apiKok}/anime/search?q=${encodeURIComponent(soru)}`, fetchFn);
    if (!Array.isArray(liste)) continue;
    for (const item of liste) {
      const slug = item?.slug || item?.id;
      if (!slug || gorulen.has(slug)) continue;
      const ad = sadeles(item.english || item.title || slug.replace(/-/g, ' '));
      const sp = Math.max(...adaylar.map((a) => slugPuani(a, ad)));
      const tmdbTam = bilgi?.tmdbId && item?.tmdbID && Number(item.tmdbID) === Number(bilgi.tmdbId);
      gorulen.set(slug, { slug, skor: tmdbTam ? 10 : sp });
    }
    if ([...gorulen.values()].some((x) => x.skor >= 0.85)) break;
  }

  const enIyi = [...gorulen.values()]
    .filter((x) => x.skor >= 0.5)
    .sort((a, b) => b.skor - a.skor)[0];
  if (!enIyi) return [];

  const detay = await jsonGet(`${apiKok}/anime/${encodeURIComponent(enIyi.slug)}`, fetchFn);
  const seasons = Array.isArray(detay?.seasons) ? detay.seasons : [];
  if (!seasons.length) return [];

  const sNo = Math.max(1, parseInt(sezon, 10) || 1);
  const bNo = Math.max(1, parseInt(bolum, 10) || 1);

  const sezonObj = seasons.find((s) => Number(s?.season_number) === sNo)
    || (sNo === 1 ? seasons[0] : null);
  const eps = Array.isArray(sezonObj?.episodes) ? sezonObj.episodes : [];
  const ep = eps.find((e) => Number(e?.episode_number) === bNo) || (tur === 'movie' ? eps[0] : null);
  if (!ep?.video_links) return [];

  const tauEmbed = ep.video_links['tau-video.xyz'] || '';
  const tauId = tauEmbed.match(/tau-video\.xyz\/embed\/([a-zA-Z0-9_-]+)/i)?.[1];
  if (!tauId) return [];

  const tauJson = await jsonGet(`https://tau-video.xyz/api/video/${encodeURIComponent(tauId)}`, fetchFn, 'https://animecix.tv/');
  const urls = Array.isArray(tauJson?.urls) ? [...tauJson.urls] : [];
  if (!urls.length) return [];

  urls.sort((a, b) => (parseInt(b?.label, 10) || 0) - (parseInt(a?.label, 10) || 0));

  const sonuc = [];
  for (const u of urls.slice(0, 2)) {
    if (!u?.url || !/^https?:\/\//i.test(u.url)) continue;
    const ok = await mp4Dogrula(u.url, fetchFn, 'https://tau-video.xyz/');
    if (!ok) continue;
    const kalite = u.label || '1080p';
    sonuc.push({
      name: AD,
      title: `${AD} · Türkçe Altyazılı · ${kalite}`,
      url: u.url,
      quality: kalite,
      format: 'mp4',
      isHls: false,
      isDirectVideo: true,
      oncedenDogrulandi: true,
      diller: ['altyazi'],
      trSes: false,
      trAltyazi: true,
      dilDurumu: 'altyazi',
      headers: { Referer: 'https://tau-video.xyz/', 'User-Agent': UA },
    });
  }

  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
