/* ==========================================================================
   CinePulse Studio - Nova Kısa Dizi Sağlayıcısı (api.dramaplus.tv)
   Sıfır CAPTCHA, CORS açık JSON kataloğu + canlı doğrulamalı doğrudan
   HLS (.m3u8) / MP4 akışları. Arayüze yalnız anonim "Nova" adı yansır.
   ========================================================================== */

import { isStrictMediaTitleMatch } from '../icerik/mediaMatcher.js';
import { apiUrl } from '../altyapi/apiOrigin.js';
import { motorFetch } from './canliEklentiMotoru.js';

const API_BASE = 'https://api.dramaplus.tv';
const SITE_ORIGIN = 'https://dramaplus.tv';
const PLAYER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CATALOG_TTL_MS = 10 * 60 * 1000;

let catalogCache = null;
let catalogCacheAt = 0;
let catalogInFlight = null;

function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/İ/g, 'i')
    .toLowerCase()
    .replace(/[ğüşıöç]/g, ch => ({ ğ: 'g', ü: 'u', ş: 's', ı: 'i', ö: 'o', ç: 'c' }[ch] || ch))
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const MATCH_NOISE = new Set(['turkce', 'dublaj', 'dublajli', 'altyazi', 'altyazili', 'izle', 'full', 'hd', 'bolum']);

function isDramaPlusTitleMatch(candidateTitle, cleanCandidates, normCandidates) {
  if (!candidateTitle) return false;
  if (isStrictMediaTitleMatch(candidateTitle, cleanCandidates, 0.72)) return true;
  const rNorm = normalizeText(candidateTitle);
  if (normCandidates.includes(rNorm)) return true;
  const cTokens = rNorm.split(/\s+/).filter(w => w && !MATCH_NOISE.has(w));
  for (const qNorm of normCandidates) {
    const qTokens = qNorm.split(/\s+/).filter(w => w && !MATCH_NOISE.has(w));
    if (cTokens.length >= 2 && cTokens.length === qTokens.length) {
      if ([...cTokens].sort().join(' ') === [...qTokens].sort().join(' ')) return true;
    }
    if (Math.min(cTokens.length, qTokens.length) >= 3) {
      const qSet = new Set(qTokens);
      let overlap = 0;
      for (const tok of new Set(cTokens)) if (qSet.has(tok)) overlap += 1;
      const dice = (2 * overlap) / (new Set(cTokens).size + qSet.size);
      if (dice >= 0.85) return true;
    }
  }
  return false;
}

function cleanTitle(raw) {
  return String(raw || '')
    .replace(/^\s*(?:\(|\[)?\s*(?:t[üu]rk[çc]e\s*)?(?:dublaj(?:l[ıi])?|altyaz[ıi](?:l[ıi])?|tr\s*dublaj|tr\s*altyaz[ıi])\s*(?:\)|\])?\s*[:\-–—|]*\s*/i, '')
    .replace(/\s*(?:[İI]zle)?\s*[—–\-|]\s*(?:T[üu]rk[çc]e\s*)?(?:Dublajl?[ıi]|Altyaz[ıi]l?[ıi])(?:\s*[·•|\-–—]\s*\d+\s*B[öo]l[üu]m)?[\s\S]*$/i, '')
    .replace(/\s*[·•|\-–—]\s*\d+\s*B[öo]l[üu]m[\s\S]*$/i, '')
    .trim();
}

async function fetchJsonSafe(url, timeoutMs = 16000) {
  const reqHeaders = {
    Accept: 'application/json',
    Referer: `${SITE_ORIGIN}/`,
    Origin: SITE_ORIGIN,
    'User-Agent': PLAYER_UA,
  };
  try {
    const res = await motorFetch(url, { headers: reqHeaders, timeoutMs });
    if (res && res.ok) {
      const data = await res.json().catch(() => null);
      if (data) return data;
    }
  } catch (_) {}

  if (typeof window !== 'undefined') {
    try {
      const proxied = apiUrl(`/api/proxy?url=${encodeURIComponent(url)}&ref=${encodeURIComponent(`${SITE_ORIGIN}/`)}`);
      const res = await fetch(proxied, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return await res.json().catch(() => null);
    } catch (_) {}
  }
  return null;
}

async function loadCatalog() {
  if (catalogCache && Date.now() - catalogCacheAt < CATALOG_TTL_MS) {
    return catalogCache;
  }
  if (catalogInFlight) return catalogInFlight;
  catalogInFlight = (async () => {
    const lite = await fetchJsonSafe(`${API_BASE}/api/catalog?lite=1`, 16000);
    const rows = Array.isArray(lite) ? lite : (Array.isArray(lite?.items) ? lite.items : null);
    if (Array.isArray(rows) && rows.length > 0) {
      catalogCache = rows;
      catalogCacheAt = Date.now();
      return rows;
    }
    return catalogCache || [];
  })().finally(() => {
    catalogInFlight = null;
  });
  return catalogInFlight;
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

async function fetchTextOrHead(url, headers, timeoutMs = 15000) {
  try {
    const res = await motorFetch(url, { headers, timeoutMs });
    if (res && (res.ok || res.status === 206)) return res;
  } catch (_) {}

  if (typeof window !== 'undefined') {
    try {
      const proxied = apiUrl(`/api/proxy?url=${encodeURIComponent(url)}&ref=${encodeURIComponent(`${SITE_ORIGIN}/`)}`);
      const browserHeaders = headers?.Range ? { Range: headers.Range } : undefined;
      const res = await fetch(proxied, { headers: browserHeaders, signal: AbortSignal.timeout(timeoutMs) });
      if (res && (res.ok || res.status === 206)) return res;
    } catch (_) {}
  }
  return null;
}

async function resolveAndVerifyStream(rawUrl) {
  rawUrl = String(rawUrl || '').trim();
  if (!rawUrl) return null;

  let streamOrigin = SITE_ORIGIN;
  if (/^resolve:/i.test(rawUrl)) {
    const srcTarget = rawUrl.replace(/^resolve:/i, '').trim();
    if (!srcTarget) return null;
    try {
      if (/^https?:\/\//i.test(srcTarget)) {
        streamOrigin = new URL(srcTarget).origin;
      }
    } catch (_) {}
    const resolved = await fetchJsonSafe(`${API_BASE}/api/resolve?src=${encodeURIComponent(srcTarget)}`, 14000);
    if (!resolved?.ok || !resolved?.url || !/^https?:\/\//i.test(resolved.url)) return null;
    rawUrl = String(resolved.url).trim();
  }

  if (!/^https?:\/\//i.test(rawUrl)) return null;
  let host = '';
  try { host = new URL(rawUrl).hostname.toLowerCase(); } catch (_) { return null; }

  // Known Cloudflare-gated host returning 403 HTML without challenge solve
  if (host === 'cdn.dramatr.com') return null;

  if (host === 'api.dramaplus.tv' || host === 'dramaplus.tv') {
    streamOrigin = SITE_ORIGIN;
  }

  const reqHeaders = {
    'User-Agent': PLAYER_UA,
    Referer: `${streamOrigin}/`,
    Origin: streamOrigin,
  };

  // Freedrama wrapper page -> extract direct .mp4/.m3u8 media URL
  if (host.endsWith('freedrama.ai')) {
    const pageRes = await fetchTextOrHead(rawUrl, reqHeaders, 15000);
    if (!pageRes) return null;
    const html = await pageRes.text().catch(() => '');
    const mediaUrl = html.match(/https?:\/\/[^"'\s\\<>]+(?:\.mp4|\.m3u8)[^"'\s\\<>]*/i)?.[0];
    if (!mediaUrl) return null;
    rawUrl = mediaUrl;
  }

  const looksM3u8 = /\.m3u8(?:\?|$)|m3u8/i.test(rawUrl) && !/\.mp4(?:\?|$)/i.test(rawUrl);
  try {
    if (looksM3u8) {
      const res = await fetchTextOrHead(rawUrl, reqHeaders, 15000);
      if (!res || !res.ok) return null;
      const txt = await res.text().catch(() => '');
      if (!/#EXTM3U/.test(txt.slice(0, 128))) return null;
      return { url: rawUrl, format: 'm3u8', isHls: true, headers: reqHeaders };
    }
    const res = await fetchTextOrHead(rawUrl, { ...reqHeaders, Range: 'bytes=0-1023' }, 15000);
    if (!res || (res.status !== 200 && res.status !== 206)) return null;
    const ct = String(res.headers?.get?.('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) return null;
    if (/#EXTM3U/i.test(ct) || ct.includes('mpegurl')) {
      return { url: rawUrl, format: 'm3u8', isHls: true, headers: reqHeaders };
    }
    return { url: rawUrl, format: 'mp4', isHls: false, headers: reqHeaders };
  } catch (_) {
    return null;
  }
}

export async function fetchDramaPlusEpisodeSources({
  tmdbId = '',
  titles = [],
  seriesTitle = '',
  title = '',
  originalTitle = '',
  season = 1,
  episode = 1,
  isDub = true
} = {}) {
  const allTitles = [...new Set([tmdbId, seriesTitle, title, originalTitle, ...(Array.isArray(titles) ? titles : [titles])])]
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
    if (detail?.series) {
      const detailIsDub = /dublaj/i.test(`${detail.series.lang || ''} ${detail.series.badge || ''} ${detail.series.title || ''}`);
      if (detailIsDub === Boolean(isDub)) matchedSeries = detail.series;
    }
  }

  if (!matchedSeries) {
    const cleanCandidates = [...new Set(allTitles
      .filter(t => !/^(?:ddz_|dml_|sz_|dp_|diz_|mdz_)/.test(t))
      .map(cleanTitle)
      .filter(t => t.length > 1))];
    if (cleanCandidates.length === 0) return [];

    const rows = await loadCatalog();
    const normCandidates = cleanCandidates.map(t => normalizeText(t)).filter(Boolean);
    const matching = rows.filter(r => {
      const rTitle = cleanTitle(r.title || '');
      return isDramaPlusTitleMatch(rTitle, cleanCandidates, normCandidates);
    });
    matchedSeries = matching.find(r => /dublaj/i.test(`${r.lang || ''} ${r.badge || ''} ${r.title || ''}`) === Boolean(isDub)) || null;
    if (matchedSeries && (!Array.isArray(matchedSeries.episodes) || !matchedSeries.episodes.length)) {
      const full = await fetchJsonSafe(`${API_BASE}/api/series?id=${encodeURIComponent(matchedSeries.id)}`);
      if (full?.series) matchedSeries = full.series;
    }
  }

  if (!matchedSeries || !Array.isArray(matchedSeries.episodes)) return [];

  const epObj = matchedSeries.episodes.find(e => Number(e?.num) === episodeNum) || matchedSeries.episodes[episodeNum - 1];
  const candidateUrls = [epObj?.url, ...(Array.isArray(epObj?.alt) ? epObj.alt : [])]
    .filter(u => typeof u === 'string' && u.trim().length > 0);
  if (!candidateUrls.length) return [];

  let verified = null;
  for (const cand of candidateUrls.slice(0, 3)) {
    verified = await resolveAndVerifyStream(cand);
    if (verified) break;
  }
  if (!verified) return [];

  const sourceIsDub = /dublaj/i.test(`${matchedSeries.lang || ''} ${matchedSeries.badge || ''} ${matchedSeries.title || ''}`);
  if (sourceIsDub !== Boolean(isDub)) return [];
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
