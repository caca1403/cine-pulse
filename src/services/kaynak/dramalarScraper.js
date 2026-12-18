/* ==========================================================================
   CinePulse Studio - Dramalar.com Scraper (Kısa Dizi / Mini Series VIP)
   High-speed direct HLS m3u8 streams from dramalar.com CDN with CORS enabled.
   ========================================================================== */

import { isStrictMediaTitleMatch } from '../icerik/mediaMatcher.js';
import { apiUrl } from '../altyapi/apiOrigin.js';
import { motorFetch } from './canliEklentiMotoru.js';
import { resolvePageInNativeWebView, hasNativeWebViewResolver, looksBlocked } from '../platform/androidWebViewResolver.js';

const BASE_URL = 'https://dramalar.com';
const PLAYER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const CF_CHALLENGE_RE = /just a moment|cf-challenge|challenge-platform|attention required|checking your browser/i;

function toTurkishSlug(title) {
  if (!title) return '';
  return title
    .toLowerCase()
    .trim()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-');
}

function normalizeTitle(str) {
  if (!str) return '';
  return String(str)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/İ/g, 'i')
    .toLowerCase()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]/g, '');
}

function tokenizeDramalarTitle(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/İ/g, 'i')
    .toLowerCase()
    .replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's')
    .replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w && !['turkce', 'dublaj', 'dublajli', 'altyazi', 'altyazili', 'izle', 'full', 'hd'].includes(w));
}

function isDramalarTitleMatch(candidateTitle, matchTitles) {
  if (!candidateTitle) return false;
  if (isStrictMediaTitleMatch(candidateTitle, matchTitles, 0.72)) return true;
  const normCand = normalizeTitle(candidateTitle);
  const candTokens = tokenizeDramalarTitle(candidateTitle);
  for (const t of matchTitles) {
    const normT = normalizeTitle(t);
    if (!normT) continue;
    if (normCand === normT) return true;
    const tTokens = tokenizeDramalarTitle(t);
    if (candTokens.length >= 2 && candTokens.length === tTokens.length) {
      if ([...candTokens].sort().join(' ') === [...tTokens].sort().join(' ')) return true;
    }
    if (Math.min(candTokens.length, tTokens.length) >= 3) {
      const tSet = new Set(tTokens);
      let overlap = 0;
      for (const tok of new Set(candTokens)) if (tSet.has(tok)) overlap += 1;
      const dice = (2 * overlap) / (new Set(candTokens).size + tSet.size);
      if (dice >= 0.85) return true;
    }
  }
  return false;
}

function wrapTextResponse(res, body) {
  return {
    ok: Boolean(res?.ok),
    status: Number(res?.status) || 200,
    url: String(res?.url || ''),
    headers: res?.headers,
    text: async () => body,
    json: async () => JSON.parse(body),
  };
}

async function fetchSafe(pathUrl, options = {}) {
  const timeoutMs = options.timeout || 14000;
  const fullUrl = pathUrl.startsWith('http')
    ? pathUrl
    : `${BASE_URL}${pathUrl.startsWith('/') ? '' : '/'}${pathUrl}`;
  const reqHeaders = {
    'User-Agent': PLAYER_UA,
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    Referer: `${BASE_URL}/`,
    ...(options.headers || {}),
  };

  try {
    const directRes = await motorFetch(fullUrl, {
      method: options.method || 'GET',
      headers: reqHeaders,
      timeoutMs,
    });
    if (directRes && directRes.ok) {
      if (String(options.method || 'GET').toUpperCase() === 'HEAD') return directRes;
      const body = await directRes.text().catch(() => '');
      if (body && !CF_CHALLENGE_RE.test(body.slice(0, 4096))) {
        return wrapTextResponse(directRes, body);
      }
    }
  } catch (_) {}

  if (typeof window !== 'undefined') {
    let proxyPath = pathUrl;
    if (pathUrl.startsWith('http')) {
      try {
        const u = new URL(pathUrl);
        proxyPath = `/api/dml${u.pathname}${u.search}`;
      } catch (_) {
        proxyPath = pathUrl;
      }
    } else {
      proxyPath = `/api/dml${pathUrl.startsWith('/') ? '' : '/'}${pathUrl}`;
    }
    try {
      const res = await fetch(apiUrl(proxyPath), {
        ...options,
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          ...(options.headers || {}),
        },
      });
      if (res && res.ok) {
        const body = await res.text().catch(() => '');
        if (body && !CF_CHALLENGE_RE.test(body.slice(0, 4096))) {
          return wrapTextResponse(res, body);
        }
      }
    } catch (_) {}

    if (hasNativeWebViewResolver()) {
      try {
        const resolved = await resolvePageInNativeWebView(fullUrl, {
          timeoutMs: 18000,
          referer: `${BASE_URL}/`,
        });
        if (resolved && !looksBlocked(resolved) && resolved.html) {
          return wrapTextResponse({ ok: true, status: 200, url: fullUrl, headers: new Headers() }, resolved.html);
        }
      } catch (_) {}
    }
  }

  return null;
}

/**
 * Searches Dramalar.com for titles matching query or discovers catalog items.
 */
export async function searchDramalar(query = '', page = 1) {
  const cleanQ = (query || '').trim();
  const searchPath = cleanQ
    ? `/kesfet?query=${encodeURIComponent(cleanQ)}${page > 1 ? `&page=${page}` : ''}`
    : `/kesfet${page > 1 ? `?page=${page}` : ''}`;

  const res = await fetchSafe(searchPath);
  if (!res) return [];

  const html = await res.text().catch(() => '');
  if (!html) return [];

  const nextDataMatch = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!nextDataMatch) return [];

  try {
    const nextData = JSON.parse(nextDataMatch[1]);
    const rows = nextData?.props?.pageProps?.initialData?.rows || [];
    return rows.map(r => {
      const coverHash = (r.cover || '').match(/\/([a-f0-9]+)\/cover/)?.[1] || '';
      const seoSlug = r.seoSlug || '';
      const isDubbed = /dublaj/i.test(`${seoSlug} ${r.slug || ''} ${r.title || ''}`);
      return {
        id: `dml_${r.slug || r.rawSlug || r.id}`,
        slug: r.slug || r.rawSlug,
        seoSlug,
        rawSlug: r.rawSlug || r.slug,
        title: r.title,
        cover: r.cover,
        poster: r.cover,
        description: r.description || '',
        rating: r.rating || 0,
        provider: r.provider || 'netshort',
        coverHash,
        isDubbed,
        source: 'Dramalar VIP'
      };
    });
  } catch (err) {
    console.warn('[DramalarScraper] JSON parse error:', err);
    return [];
  }
}

/**
 * Fetches full details and episodes for a Dramalar series by slug.
 */
export async function fetchDramalarDetails(slug) {
  if (!slug) return null;
  const cleanSlug = slug.replace(/^dml_/, '');
  const res = await fetchSafe(`/dizi/${cleanSlug}`);
  if (!res) return null;

  const html = await res.text().catch(() => '');
  if (!html) return null;

  const nextDataMatch = html.match(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/);
  if (!nextDataMatch) return null;

  try {
    const nextData = JSON.parse(nextDataMatch[1]);
    const data = nextData?.props?.pageProps?.initialData;
    if (!data) return null;

    const coverHash = (data.cover || '').match(/\/([a-f0-9]+)\/cover/)?.[1] || '';
    const rawEpisodes = data.episodes?.rows || [];

    const episodes = rawEpisodes.map(ep => {
      const epNum = ep.number || 1;
      const streamUrl = ep.video || ep.streamUrl || (coverHash ? `https://cdn.dramalar.com/${coverHash}/${epNum}/index.m3u8` : '');
      return {
        id: ep.id || `dml_ep_${cleanSlug}_${epNum}`,
        season: 1,
        episode: epNum,
        number: epNum,
        title: ep.title || `${epNum}. Bölüm`,
        description: ep.description || '',
        duration: ep.durationSeconds || ep.duration || 0,
        thumb: ep.cover || ep.thumbnailUrl || data.cover,
        streamUrl,
        url: streamUrl
      };
    });

    const seoSlug = data.seoSlug || data.slug || '';
    const isDubbed = /dublaj/i.test(`${seoSlug} ${data.slug || ''} ${data.title || ''} ${cleanSlug}`);
    return {
      id: `dml_${cleanSlug}`,
      slug: cleanSlug,
      seoSlug,
      title: data.title,
      description: data.description || '',
      cover: data.cover,
      poster: data.cover,
      backdrop: data.cover,
      rating: data.rating || 0,
      tags: data.tags || [],
      provider: data.provider || 'netshort',
      coverHash,
      isDubbed,
      totalEpisodes: data.totalEpisodes || episodes.length,
      episodes
    };
  } catch (err) {
    console.warn('[DramalarScraper] fetchDetails parse error:', err);
    return null;
  }
}

/**
 * Extracts direct HLS stream from dramalar.com CDN for a given series title/slug and episode.
 */
export async function fetchDramalarEpisodeSources({
  tmdbId = '',
  titles = [],
  seriesTitle = '',
  season = 1,
  episode = 1,
  isDub = false
}) {
  const seasonNum = parseInt(season, 10) || 1;
  const episodeNum = parseInt(episode, 10) || 1;

  const allTitles = [
    tmdbId,
    seriesTitle,
    ...(Array.isArray(titles) ? titles : [titles])
  ].filter(Boolean).map(t => String(t).trim());

  if (allTitles.length === 0) return [];

  // Check if any title is already a dml_ slug; temiz basliklarla arama yap
  let targetSlug = '';
  for (const t of allTitles) {
    if (t.startsWith('dml_')) {
      targetSlug = t.replace(/^dml_/, '');
      break;
    }
  }
  const cleanSearchTitles = [...new Set(allTitles
    .filter(t => !/^(?:ddz_|dml_|sz_|dp_|diz_|mdz_)/.test(t))
    .map(t => t.replace(/\s*(?:[İI]zle)?\s*[—–\-|]\s*(?:T[üu]rk[çc]e\s*)?(?:Dublajl?[ıi]|Altyaz[ıi]l?[ıi])[\s\S]*$/i, '').trim())
    .filter(t => t.length > 1)
  )];
  const matchTitles = cleanSearchTitles.length ? cleanSearchTitles : allTitles.filter(t => !/^(?:ddz_|dml_|sz_|dp_|diz_|mdz_)/.test(t));

  let matchedItem = null;

  const isDubText = (s) => /dublaj/i.test(String(s || ''));

  if (targetSlug) {
    // We already have the exact slug, fetch details to get coverHash or stream
    const details = await fetchDramalarDetails(targetSlug);
    if (details && details.coverHash) {
      const slugIsDub = Boolean(details.isDubbed || isDubText(`${details.seoSlug || ''} ${details.title || ''} ${targetSlug}`));
      if (slugIsDub === Boolean(isDub)) {
        matchedItem = {
          title: details.title,
          coverHash: details.coverHash,
          slug: targetSlug,
          seoSlug: details.seoSlug || '',
          isDubbed: slugIsDub,
          episodes: details.episodes,
        };
      }
    }
  }

  if (!matchedItem) {
    for (const t of matchTitles.slice(0, 3)) {
      const searchResults = await searchDramalar(t);
      if (searchResults.length > 0) {
        const candidates = searchResults.filter(item => isDramalarTitleMatch(item.title, matchTitles));
        const langMatch = candidates.find(item => Boolean(item.isDubbed || isDubText(`${item.seoSlug || ''} ${item.title || ''} ${item.slug || ''}`)) === Boolean(isDub));
        if (langMatch) {
          matchedItem = langMatch;
          break;
        }
      }
    }
  }

  if (!matchedItem) return [];

  if (!matchedItem.coverHash && matchedItem.slug) {
    const details = await fetchDramalarDetails(matchedItem.slug);
    if (details?.coverHash) {
      matchedItem.coverHash = details.coverHash;
      matchedItem.seoSlug = matchedItem.seoSlug || details.seoSlug || '';
      matchedItem.episodes = matchedItem.episodes || details.episodes;
    }
  }

  const epFromDetails = Array.isArray(matchedItem.episodes)
    ? matchedItem.episodes.find((ep) => Number(ep?.number || ep?.episode) === episodeNum)
    : null;
  const streamUrl = epFromDetails?.streamUrl || (matchedItem.coverHash ? `https://cdn.dramalar.com/${matchedItem.coverHash}/${episodeNum}/index.m3u8` : '');
  if (!streamUrl) return [];

  const sourceIsDub = Boolean(matchedItem.isDubbed || isDubText(`${matchedItem.seoSlug || ''} ${matchedItem.title || ''} ${matchedItem.slug || ''}`));
  if (sourceIsDub !== Boolean(isDub)) return [];

  const label = sourceIsDub
    ? `🇹🇷 Dora VIP S${seasonNum}E${episodeNum} (TR Dublaj 1080p)`
    : `⚡ Dora VIP S${seasonNum}E${episodeNum} (TR Altyazı 1080p)`;

  // ÖLÇÜLEN HATA (2026-10-17, kullanıcı: "kısa dizilerde kaynaklarda
  // oynatılmıyor"): bu kaynak BAŞLIKSIZ dönüyordu. CDN hotlink koruması
  // Referer/Origin ister; başlıksız istekte ExoPlayer (native) ve hls.js
  // 403 alıp oynatmayı sessizce öldürüyordu. Kaynak nesnesi başlıkları taşır.
  const headers = {
    Referer: `${BASE_URL}/`,
    Origin: BASE_URL,
    'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36'
  };

  return [{
    id: `dml_ep_${matchedItem.coverHash}_${seasonNum}_${episodeNum}`,
    name: label,
    displayName: label,
    badge: '👑 Dora VIP',
    source: 'Dora',
    url: streamUrl,
    streamUrl: streamUrl,
    rawStreamUrl: streamUrl,
    headers,
    quality: '1080p HD',
    format: 'm3u8',
    isHls: true,
    isDirectVideo: true,
    oncedenDogrulandi: true,
    diller: [sourceIsDub ? 'dublaj' : 'altyazi'],
    trSes: sourceIsDub,
    trAltyazi: !sourceIsDub,
    dilDurumu: sourceIsDub ? 'dublaj' : 'altyazi',
    priority: 1,
    getUrl: () => streamUrl
  }];
}
