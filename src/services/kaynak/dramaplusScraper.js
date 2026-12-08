/* ==========================================================================
   CinePulse Studio - Nova Kısa Dizi Sağlayıcısı (api.dramaplus.tv)
   Sıfır CAPTCHA, CORS açık JSON kataloğu + canlı doğrulamalı doğrudan
   HLS (.m3u8) / MP4 akışları. Arayüze yalnız anonim "Nova" adı yansır.
   ========================================================================== */

import { isStrictMediaTitleMatch } from '../icerik/mediaMatcher.js';
import { apiUrl } from '../altyapi/apiOrigin.js';

const API_BASE = 'https://api.dramaplus.tv';
const SITE_ORIGIN = 'https://dramaplus.tv';
const PLAYER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CATALOG_TTL_MS = 10 * 60 * 1000;

let catalogCache = null;
let catalogCacheAt = 0;

function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[ğüşıöç]/g, ch => ({ ğ: 'g', ü: 'u', ş: 's', ı: 'i', ö: 'o', ç: 'c' }[ch] || ch))
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function cleanTitle(raw) {
  return String(raw || '')
    .replace(/\s*(?:[İI]zle)?\s*[—–\-|]\s*(?:T[üu]rk[çc]e\s*)?(?:Dublajl?[ıi]|Altyaz[ıi]l?[ıi])(?:\s*[·•|\-–—]\s*\d+\s*B[öo]l[üu]m)?[\s\S]*$/i, '')
    .replace(/\s*[·•|\-–—]\s*\d+\s*B[öo]l[üu]m[\s\S]*$/i, '')
    .trim();
}

async function fetchJsonSafe(url, timeoutMs = 16000) {
  try {
    const res = await fetch(url, {
      headers: { Accept: 'application/json', 'User-Agent': PLAYER_UA },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!res.ok) return null;
    return await res.json().catch(() => null);
  } catch (_) {
    return null;
  }
}

async function loadCatalog() {
  if (catalogCache && Date.now() - catalogCacheAt < CATALOG_TTL_MS) {
    return catalogCache;
  }
  const rows = await fetchJsonSafe(`${API_BASE}/api/catalog`, 18000);
  if (Array.isArray(rows) && rows.length > 0) {
    catalogCache = rows;
    catalogCacheAt = Date.now();
    return rows;
  }
  return catalogCache || [];
}

function mapCatalogRow(r) {
  const isDubbed = /dublaj/i.test(`${r.lang || ''} ${r.badge || ''} ${r.title || ''}`);
  return {
    id: `dp_${r.id}`,
    slug: `dp_${r.id}`,
    rawId: r.id,
    title: r.title || r.id,
    poster: r.poster || '',
    description: r.desc || '',
    isDubbed,
    totalEpisodes: Number(r.epCount) || (Array.isArray(r.episodes) ? r.episodes.length : 0),
    badge: isDubbed ? '🇹🇷 DUBLAJ' : 'TR ALTYAZI',
    source: 'Nova'
  };
}

export async function searchDramaPlus(query = '', page = 1) {
  const rows = await loadCatalog();
  const qNorm = normalizeText(query);
  let filtered = rows;
  if (qNorm && qNorm.length >= 2) {
    if (qNorm === 'dublaj' || qNorm === 'turkce dublaj') {
      filtered = rows.filter(r => /dublaj/i.test(`${r.lang || ''} ${r.badge || ''} ${r.title || ''}`));
    } else {
      filtered = rows.filter(r => {
        const hay = normalizeText(`${r.title || ''} ${r.genre || ''} ${r.desc || ''} ${r.badge || ''}`);
        return hay.includes(qNorm);
      });
    }
  }
  const pageSize = 24;
  const start = Math.max(0, (Math.max(1, Number(page) || 1) - 1) * pageSize);
  return filtered.slice(start, start + pageSize).map(mapCatalogRow);
}

export async function fetchDramaPlusDetails(slug) {
  if (!slug) return null;
  const cleanId = String(slug).replace(/^dp_/, '').replace(/^\/+|\/+$/g, '');
  if (!cleanId) return null;

  let data = await fetchJsonSafe(`${API_BASE}/api/series?id=${encodeURIComponent(cleanId)}`);
  let series = data?.series || null;
  if (!series) {
    const rows = await loadCatalog();
    series = rows.find(r => r.id === cleanId) || null;
  }
  if (!series) return null;

  const rawEps = Array.isArray(series.episodes) ? series.episodes : [];
  const totalCount = Math.max(Number(series.epCount) || 0, rawEps.length);
  const episodes = [];
  for (let i = 1; i <= (totalCount || 1); i++) {
    const found = rawEps.find(e => Number(e?.num) === i);
    episodes.push({
      id: `dp_ep_${cleanId}_${i}`,
      season: 1,
      episode: i,
      number: i,
      title: found?.title || `Bölüm ${i}`,
      thumb: series.poster || '',
      url: found?.url || ''
    });
  }

  const isDubbed = /dublaj/i.test(`${series.lang || ''} ${series.badge || ''} ${series.title || ''}`);
  return {
    id: `dp_${cleanId}`,
    slug: `dp_${cleanId}`,
    title: series.title || cleanId,
    description: series.desc || '',
    poster: series.poster || '',
    cover: series.poster || '',
    backdrop: series.poster || '',
    isDubbed,
    totalEpisodes: totalCount || episodes.length,
    episodes
  };
}

async function resolveAndVerifyStream(rawUrl) {
  rawUrl = String(rawUrl || '').replace(/^resolve:/i, '').trim();
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return null;
  let host = '';
  try { host = new URL(rawUrl).hostname.toLowerCase(); } catch (_) { return null; }

  // Known Cloudflare-gated host returning 403 HTML without challenge solve
  if (host === 'cdn.dramatr.com') return null;

  const reqHeaders = {
    'User-Agent': PLAYER_UA,
    Referer: `${SITE_ORIGIN}/`,
    Origin: SITE_ORIGIN
  };

  const isBrowser = typeof window !== 'undefined';
  const proxyFor = (u) => isBrowser
    ? apiUrl(`/api/proxy?url=${encodeURIComponent(u)}&ref=${encodeURIComponent(`${SITE_ORIGIN}/`)}`)
    : u;

  // Freedrama wrapper page -> extract direct .mp4/.m3u8 media URL
  if (host.endsWith('freedrama.ai')) {
    try {
      const pageRes = await fetch(proxyFor(rawUrl), {
        headers: isBrowser ? undefined : reqHeaders,
        signal: AbortSignal.timeout(15000)
      });
      if (!pageRes.ok) return null;
      const html = await pageRes.text();
      const mediaUrl = html.match(/https?:\/\/[^"'\s\\<>]+(?:\.mp4|\.m3u8)[^"'\s\\<>]*/i)?.[0];
      if (!mediaUrl) return null;
      rawUrl = mediaUrl;
    } catch (_) {
      return null;
    }
  }

  const looksM3u8 = /\.m3u8(?:\?|$)|m3u8/i.test(rawUrl) && !/\.mp4(?:\?|$)/i.test(rawUrl);
  try {
    if (looksM3u8) {
      const res = await fetch(proxyFor(rawUrl), {
        headers: isBrowser ? undefined : reqHeaders,
        signal: AbortSignal.timeout(15000)
      });
      if (!res.ok) return null;
      const txt = await res.text().catch(() => '');
      if (!/#EXTM3U/.test(txt.slice(0, 128))) return null;
      return { url: isBrowser ? rawUrl : (res.url || rawUrl), format: 'm3u8', isHls: true, headers: reqHeaders };
    }
    const res = await fetch(proxyFor(rawUrl), {
      headers: isBrowser ? { Range: 'bytes=0-1023' } : { ...reqHeaders, Range: 'bytes=0-1023' },
      signal: AbortSignal.timeout(15000)
    });
    if (res.status !== 200 && res.status !== 206) return null;
    const ct = String(res.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) return null;
    if (/#EXTM3U/i.test(ct) || ct.includes('mpegurl')) {
      return { url: isBrowser ? rawUrl : (res.url || rawUrl), format: 'm3u8', isHls: true, headers: reqHeaders };
    }
    return { url: isBrowser ? rawUrl : (res.url || rawUrl), format: 'mp4', isHls: false, headers: reqHeaders };
  } catch (_) {
    return null;
  }
}

export async function fetchDramaPlusEpisodeSources({
  titles = [],
  seriesTitle = '',
  title = '',
  originalTitle = '',
  season = 1,
  episode = 1,
  isDub = true
} = {}) {
  const allTitles = [...new Set([seriesTitle, title, originalTitle, ...(Array.isArray(titles) ? titles : [titles])])]
    .filter(t => typeof t === 'string' && t.trim().length > 1)
    .map(t => t.trim());
  if (allTitles.length === 0) return [];

  const seasonNum = parseInt(season, 10) || 1;
  const episodeNum = parseInt(episode, 10) || 1;

  let targetId = '';
  for (const t of allTitles) {
    if (t.startsWith('dp_')) {
      targetId = t.slice(3).trim();
      break;
    }
  }

  let matchedSeries = null;
  if (targetId) {
    const detail = await fetchJsonSafe(`${API_BASE}/api/series?id=${encodeURIComponent(targetId)}`);
    if (detail?.series) matchedSeries = detail.series;
  }

  if (!matchedSeries) {
    const cleanCandidates = [...new Set(allTitles
      .filter(t => !/^(?:ddz_|dml_|sz_|dp_|diz_)/.test(t))
      .map(cleanTitle)
      .filter(t => t.length > 1))];
    if (cleanCandidates.length === 0) return [];

    const rows = await loadCatalog();
    const normCandidates = cleanCandidates.map(normalizeText).filter(Boolean);
    const matching = rows.filter(r => {
      const rTitle = cleanTitle(r.title || '');
      const rNorm = normalizeText(rTitle);
      return isStrictMediaTitleMatch(rTitle, cleanCandidates, 0.72) || normCandidates.includes(rNorm);
    });
    matchedSeries = matching.find(r => /dublaj/i.test(`${r.lang || ''} ${r.badge || ''}`) === Boolean(isDub)) || matching[0] || null;
    if (matchedSeries && (!Array.isArray(matchedSeries.episodes) || !matchedSeries.episodes.length)) {
      const full = await fetchJsonSafe(`${API_BASE}/api/series?id=${encodeURIComponent(matchedSeries.id)}`);
      if (full?.series) matchedSeries = full.series;
    }
  }

  if (!matchedSeries || !Array.isArray(matchedSeries.episodes)) return [];

  const epObj = matchedSeries.episodes.find(e => Number(e?.num) === episodeNum) || matchedSeries.episodes[episodeNum - 1];
  if (!epObj?.url) return [];

  const verified = await resolveAndVerifyStream(epObj.url);
  if (!verified) return [];

  const sourceIsDub = /dublaj/i.test(`${matchedSeries.lang || ''} ${matchedSeries.badge || ''} ${matchedSeries.title || ''}`) || isDub === true;
  const label = sourceIsDub
    ? `🇹🇷 Nova S${seasonNum}E${episodeNum} (TR Dublaj 1080p)`
    : `⚡ Nova S${seasonNum}E${episodeNum} (TR Altyazı 1080p)`;

  return [{
    id: `dp_ep_${matchedSeries.id}_${seasonNum}_${episodeNum}`,
    name: label,
    displayName: label,
    badge: '✨ Nova',
    source: 'Nova',
    url: verified.url,
    streamUrl: verified.url,
    rawStreamUrl: verified.url,
    headers: verified.headers,
    quality: '1080p HD',
    format: verified.format,
    isHls: verified.isHls,
    isDirectVideo: true,
    oncedenDogrulandi: true,
    diller: [sourceIsDub ? 'dublaj' : 'altyazi'],
    trSes: sourceIsDub,
    trAltyazi: !sourceIsDub,
    dilDurumu: sourceIsDub ? 'dublaj' : 'altyazi',
    priority: 2,
    subtitles: [],
    getUrl: () => verified.url
  }];
}
