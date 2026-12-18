/* ==========================================================================
   CinePulse Studio - Vega Kısa Dizi Sağlayıcısı (dramaizlesene.com)
   Sıfır CAPTCHA Türkçe dublajlı ve altyazılı kısa diziler + doğrudan
   Range-doğrulamalı MP4/HLS akışları. Arayüze yalnız anonim "Vega" adı yansır.
   ========================================================================== */

import { isStrictMediaTitleMatch } from '../icerik/mediaMatcher.js';
import { apiUrl } from '../altyapi/apiOrigin.js';
import { motorFetch } from './canliEklentiMotoru.js';
import { resolvePageInNativeWebView, hasNativeWebViewResolver, looksBlocked } from '../platform/androidWebViewResolver.js';

const BASE_URL = 'https://dramaizlesene.com';
const PLAYER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const LIST_TTL_MS = 10 * 60 * 1000;
const CF_CHALLENGE_RE = /just a moment|cf-challenge|challenge-platform|attention required|checking your browser/i;

let listCache = null;
let listCacheAt = 0;
let portalInFlight = null;
let catalogInFlight = null;
const cookieJar = new Map();

function saveCookies(res) {
  try {
    const rawList = typeof res?.headers?.getSetCookie === 'function'
      ? res.headers.getSetCookie()
      : (res?.headers?.get?.('set-cookie') ? [res.headers.get('set-cookie')] : []);
    for (const raw of rawList) {
      const pair = String(raw || '').split(';')[0];
      const eq = pair.indexOf('=');
      if (eq > 0) cookieJar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  } catch (_) {}
}

function getCookieHeader() {
  if (!cookieJar.size) return '';
  return [...cookieJar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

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

function isDramaIzleseneTitleMatch(candidateTitle, cleanCandidates, normCandidates) {
  if (!candidateTitle) return false;
  if (isStrictMediaTitleMatch(candidateTitle, cleanCandidates, 0.72)) return true;
  const cNorm = normalizeText(candidateTitle);
  if (normCandidates.includes(cNorm)) return true;
  const cTokens = cNorm.split(/\s+/).filter(w => w && !MATCH_NOISE.has(w));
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

function cleanTitle(raw, fallback = '') {
  const s = String(raw || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/^\s*(?:\(|\[)?\s*(?:t[üu]rk[çc]e\s*)?(?:dublaj(?:l[ıi])?|altyaz[ıi](?:l[ıi])?|tr\s*dublaj|tr\s*altyaz[ıi])\s*(?:\)|\])?\s*[:\-–—|]*\s*/i, '')
    .replace(/\s*(?:[İI]zle)?\s*[—–\-|]\s*(?:T[üu]rk[çc]e\s*)?(?:Dublajl?[ıi]|Altyaz[ıi]l?[ıi])[\s\S]*$/i, '')
    .replace(/\s*[-–—|]\s*Drama[İI]zlesene[\s\S]*$/i, '')
    .trim();
  return s || String(fallback || '').replace(/[-_]+/g, ' ').trim();
}

function resolveImg(raw) {
  let u = String(raw || '').trim().replace(/&amp;/g, '&');
  if (u.includes('/_next/image?')) {
    const m = u.match(/[?&]url=([^&]+)/);
    if (m?.[1]) {
      try { u = decodeURIComponent(m[1]); } catch (_) {}
    }
  }
  if (u.startsWith('//')) return `https:${u}`;
  if (u.startsWith('/')) return `${BASE_URL}${u}`;
  return u;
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

async function fetchSafe(pathOrUrl, opts = {}) {
  const timeoutMs = typeof opts === 'number' ? opts : (opts.timeout || 17000);
  const options = typeof opts === 'number' ? {} : (opts || {});
  const method = String(options.method || 'GET').toUpperCase();
  const raw = pathOrUrl.startsWith('http')
    ? pathOrUrl
    : `${BASE_URL}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
  const cookie = getCookieHeader();
  const reqHeaders = {
    'User-Agent': PLAYER_UA,
    Accept: options.accept || 'text/html,application/xhtml+xml,application/json,*/*',
    'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8',
    Referer: `${BASE_URL}/`,
    ...(cookie ? { Cookie: cookie } : {}),
    ...(options.headers || {}),
  };

  try {
    const directRes = await motorFetch(raw, {
      method,
      headers: reqHeaders,
      body: options.body,
      redirect: options.redirect,
      timeoutMs,
    });
    saveCookies(directRes);
    if (directRes && (directRes.ok || options.allowNonOk)) {
      if (directRes.status === 204 || method === 'HEAD') return directRes;
      const body = await directRes.text().catch(() => '');
      if (!CF_CHALLENGE_RE.test(body.slice(0, 4096))) {
        return wrapTextResponse(directRes, body);
      }
    }
  } catch (_) {}

  if (typeof window !== 'undefined' && method === 'GET') {
    let targetUrl = '';
    try {
      const parsed = new URL(raw);
      if (parsed.origin === BASE_URL || parsed.hostname.includes('dramaizlesene')) {
        targetUrl = apiUrl(`/api/diz${parsed.pathname}${parsed.search}`);
      } else {
        targetUrl = apiUrl(`/api/proxy?url=${encodeURIComponent(raw)}&ref=${encodeURIComponent(`${BASE_URL}/`)}`);
      }
    } catch (_) {}
    if (targetUrl) {
      try {
        const res = await fetch(targetUrl, {
          headers: { Accept: reqHeaders.Accept },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res && res.ok) {
          const body = await res.text().catch(() => '');
          if (!CF_CHALLENGE_RE.test(body.slice(0, 4096))) {
            return wrapTextResponse(res, body);
          }
        }
      } catch (_) {}
    }

    if (hasNativeWebViewResolver()) {
      try {
        const resolved = await resolvePageInNativeWebView(raw, {
          timeoutMs: 18000,
          referer: `${BASE_URL}/`,
        });
        if (resolved && !looksBlocked(resolved) && resolved.html) {
          return wrapTextResponse({ ok: true, status: 200, url: raw, headers: new Headers() }, resolved.html);
        }
      } catch (_) {}
    }
  }

  return null;
}

function mapApiCard(it) {
  if (!it?.slug) return null;
  const slug = String(it.slug).trim();
  const rawTitle = String(it.title || '');
  const isDubbed = Boolean(it.dubbed || /dublaj/i.test(`${rawTitle} ${slug}`));
  return {
    id: `diz_${slug}`,
    slug: `diz_${slug}`,
    rawSlug: slug,
    title: cleanTitle(rawTitle, slug),
    poster: resolveImg(it.posterUrl || it.coverUrl || ''),
    isDubbed,
    badge: isDubbed ? '🇹🇷 DUBLAJ' : 'TR ALTYAZI',
    source: 'Vega',
  };
}

async function ensurePortalSession() {
  if (portalInFlight) return portalInFlight;
  portalInFlight = fetchSafe('/api/portal-yenile', {
    method: 'POST',
    allowNonOk: true,
    headers: { Origin: BASE_URL, Referer: `${BASE_URL}/` },
    timeout: 10000,
  }).finally(() => {
    portalInFlight = null;
  });
  return portalInFlight;
}

async function searchDramaIzleseneApi(query) {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  let res = await fetchSafe(`/api/search?q=${encodeURIComponent(q)}`, {
    accept: 'application/json',
    allowNonOk: true,
    timeout: 12000,
  });
  if (res && res.status === 403) {
    await ensurePortalSession();
    res = await fetchSafe(`/api/search?q=${encodeURIComponent(q)}`, {
      accept: 'application/json',
      timeout: 12000,
    });
  }
  if (!res || !res.ok) return [];
  const data = await res.json().catch(() => null);
  const items = Array.isArray(data?.items) ? data.items : [];
  return items.map(mapApiCard).filter(Boolean);
}

function parseCards(html) {
  const cards = [];
  const seen = new Map();
  const ekle = (slug, rawTitle, poster = '') => {
    if (!slug) return;
    const title = cleanTitle(rawTitle, slug);
    const isDubbed = /dublaj/i.test(`${rawTitle} ${slug}`);
    const prev = seen.get(slug);
    if (prev) {
      if (!prev.poster && poster) prev.poster = poster;
      if (rawTitle && prev.title === cleanTitle('', slug)) prev.title = title;
      if (isDubbed) { prev.isDubbed = true; prev.badge = '🇹🇷 DUBLAJ'; }
      return;
    }
    const card = {
      id: `diz_${slug}`,
      slug: `diz_${slug}`,
      rawSlug: slug,
      title,
      poster,
      isDubbed,
      badge: isDubbed ? '🇹🇷 DUBLAJ' : 'TR ALTYAZI',
      source: 'Vega'
    };
    seen.set(slug, card);
    cards.push(card);
  };

  // 1) JSON-LD ItemList (en güvenilir başlık + slug listesi)
  for (const lm of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const ld = JSON.parse(lm[1]);
      const items = ld?.mainEntity?.itemListElement || ld?.itemListElement || [];
      for (const it of items) {
        const u = String(it?.url || it?.item?.['@id'] || '');
        const sm = u.match(/\/dizi\/([a-z0-9-]+)\/?$/i);
        if (sm) ekle(sm[1], it?.name || it?.item?.name || sm[1], resolveImg(it?.image || ''));
      }
    } catch (_) {}
  }

  // 2) DOM kartları (<a ... href="/dizi/<slug>"> ... poster & alt)
  const re = /<a\b[^>]*href=["'](?:https?:\/\/dramaizlesene\.com)?(\/dizi\/([a-z0-9-]+))["'][^>]*>([\s\S]{0,4000}?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const slug = m[2];
    const inner = m[3] || '';
    const altM = inner.match(/alt=["']([^"']+)["']/i) || inner.match(/<h[2-6][^>]*>([\s\S]*?)<\/h[2-6]>/i);
    const srcM = inner.match(/(?:src|data-src|srcSet)=["']([^"'\s]+)/i);
    ekle(slug, altM?.[1] || '', resolveImg(srcM?.[1] || ''));
  }
  return cards;
}

async function loadCatalogPage() {
  if (listCache && Date.now() - listCacheAt < LIST_TTL_MS && listCache.length > 0) {
    return listCache;
  }
  if (catalogInFlight) return catalogInFlight;
  catalogInFlight = (async () => {
    let apiRes = await fetchSafe('/api/kesfet?limit=60', { accept: 'application/json', allowNonOk: true, timeout: 12000 });
    if (apiRes && apiRes.status === 403) {
      await ensurePortalSession();
      apiRes = await fetchSafe('/api/kesfet?limit=60', { accept: 'application/json', timeout: 12000 });
    }
    const apiJson = apiRes && apiRes.ok ? await apiRes.json().catch(() => null) : null;
    const apiCards = Array.isArray(apiJson?.items) ? apiJson.items.map(mapApiCard).filter(Boolean) : [];

    const [resK, resH] = apiCards.length >= 24
      ? [null, null]
      : await Promise.all([fetchSafe('/kesfet'), fetchSafe('/')]);
    const hK = resK ? await resK.text().catch(() => '') : '';
    const hH = resH ? await resH.text().catch(() => '') : '';
    const merged = [];
    const seen = new Set();
    for (const c of [...apiCards, ...parseCards(hK), ...parseCards(hH)]) {
      if (!seen.has(c.rawSlug)) {
        seen.add(c.rawSlug);
        merged.push(c);
      }
    }
    if (merged.length > 0) {
      listCache = merged;
      listCacheAt = Date.now();
    }
    return merged;
  })().finally(() => {
    catalogInFlight = null;
  });
  return catalogInFlight;
}

export async function searchDramaIzlesene(query = '', page = 1) {
  const qRaw = String(query || '').trim();
  const qNorm = normalizeText(qRaw);
  if (qNorm && qNorm.length >= 2 && qNorm !== 'dublaj' && qNorm !== 'turkce dublaj') {
    const apiHits = await searchDramaIzleseneApi(qRaw);
    if (apiHits.length) {
      const start = Math.max(0, (Math.max(1, Number(page) || 1) - 1) * 24);
      return apiHits.slice(start, start + 24);
    }
  }
  const all = await loadCatalogPage();
  let out = all;
  if (qNorm && qNorm.length >= 2) {
    if (qNorm === 'dublaj' || qNorm === 'turkce dublaj') {
      out = all.filter(c => c.isDubbed);
    } else {
      out = all.filter(c => normalizeText(`${c.title} ${c.rawSlug}`).includes(qNorm));
    }
  }
  const start = Math.max(0, (Math.max(1, Number(page) || 1) - 1) * 24);
  return out.slice(start, start + 24);
}

export async function fetchDramaIzleseneDetails(slug) {
  if (!slug) return null;
  const cleanSlug = String(slug).replace(/^diz_/, '').replace(/^\/+|\/+$/g, '');
  const res = await fetchSafe(`/dizi/${cleanSlug}`);
  if (!res) return null;
  const html = await res.text().catch(() => '');
  if (!html) return null;

  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || '';
  const title = cleanTitle(h1, cleanSlug);
  const metaDesc = html.match(/<meta\s+(?:property=["']og:description["']|name=["']description["'])\s+content=["']([^"']+)["']/i)?.[1] || '';
  const poster = resolveImg(html.match(/<meta\s+(?:property=["']og:image["']|name=["']twitter:image["'])\s+content=["']([^"']+)["']/i)?.[1] || '');

  const epSet = new Set();
  const epRe = new RegExp(`\\/dizi\\/${cleanSlug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\/bolum\\/(\\d+)`, 'gi');
  let m;
  while ((m = epRe.exec(html)) !== null) {
    const n = parseInt(m[1], 10);
    if (n > 0) epSet.add(n);
  }
  const nums = [...epSet].sort((a, b) => a - b);
  if (!nums.length) nums.push(1);
  const episodes = nums.map(n => ({
    id: `diz_ep_${cleanSlug}_${n}`,
    season: 1,
    episode: n,
    number: n,
    title: `Bölüm ${n}`,
    thumb: poster
  }));
  const isDubbed = /dublaj/i.test(`${h1} ${cleanSlug}`);
  return {
    id: `diz_${cleanSlug}`,
    slug: `diz_${cleanSlug}`,
    title,
    description: cleanTitle(metaDesc, ''),
    poster,
    cover: poster,
    backdrop: poster,
    isDubbed,
    totalEpisodes: episodes.length,
    episodes
  };
}

function extractMediaCandidates(html) {
  const normalized = String(html || '').replace(/\\\//g, '/');
  return [...new Set(normalized.match(/https?:\/\/[^"'\s\\<>]+(?:\.mp4|\.m3u8)[^"'\s\\<>]*/gi) || [])]
    .filter(u => !/trailer|fragman/i.test(u));
}

async function unlockEpisodeHtml(epPath, epHtml) {
  const epId = (epHtml.match(/"episodeId"\s*:\s*(\d+)/) || epHtml.match(/episodeId\\":(\d+)/))?.[1];
  if (!epId) return { html: epHtml, epId: '' };

  const referer = `${BASE_URL}${epPath}`;
  let chId = epHtml.match(/name="channelId"\s+value="([^"]+)"/)?.[1] || '';
  if (!chId) {
    await fetchSafe('/api/youtube-abonelik', {
      method: 'POST',
      allowNonOk: true,
      headers: { Origin: BASE_URL, Referer: referer, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ episodeId: epId, mode: 'assign' }).toString(),
      timeout: 10000,
    });
    const r2 = await fetchSafe(epPath, { headers: { Referer: referer }, timeout: 12000 });
    const h2 = r2 ? await r2.text().catch(() => '') : '';
    if (h2) {
      const direct = extractMediaCandidates(h2);
      if (direct.length) return { html: h2, epId };
      chId = h2.match(/name="channelId"\s+value="([^"]+)"/)?.[1] || '';
    }
  }

  const recordParams = new URLSearchParams({ episodeId: epId, mode: 'record' });
  if (chId) recordParams.set('channelId', chId);
  await fetchSafe('/api/youtube-abonelik', {
    method: 'POST',
    allowNonOk: true,
    redirect: 'manual',
    headers: { Origin: BASE_URL, Referer: referer, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: recordParams.toString(),
    timeout: 10000,
  });

  const r3 = await fetchSafe(epPath, { headers: { Referer: referer }, timeout: 12000 });
  const h3 = r3 ? await r3.text().catch(() => '') : '';
  return { html: h3 || epHtml, epId };
}

export async function fetchDramaIzleseneEpisodeSources({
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
  if (!allTitles.length) return [];

  const seasonNum = parseInt(season, 10) || 1;
  const episodeNum = parseInt(episode, 10) || 1;

  let rawSlug = '';
  for (const t of allTitles) {
    if (t.startsWith('diz_')) {
      const candSlug = t.slice(4).trim();
      if (/dublaj/i.test(candSlug) === Boolean(isDub)) {
        rawSlug = candSlug;
        break;
      }
    }
  }

  let matchedCard = null;
  if (!rawSlug) {
    const cleanCandidates = [...new Set(allTitles
      .filter(t => !/^(?:ddz_|dml_|sz_|dp_|diz_|mdz_)/.test(t))
      .map(t => cleanTitle(t))
      .filter(t => t.length > 1))];
    if (cleanCandidates.length) {
      const normCandidates = cleanCandidates.map(normalizeText).filter(Boolean);
      const findBest = (pool) => {
        const hits = pool.filter(c => isDramaIzleseneTitleMatch(c.title, cleanCandidates, normCandidates));
        return hits.find(c => Boolean(c.isDubbed) === Boolean(isDub)) || null;
      };
      for (const q of cleanCandidates.slice(0, 2)) {
        const apiHits = await searchDramaIzleseneApi(q);
        matchedCard = findBest(apiHits);
        if (matchedCard) break;
      }
      if (!matchedCard) {
        const list = await loadCatalogPage();
        matchedCard = findBest(list);
      }
      if (matchedCard) rawSlug = matchedCard.rawSlug;
    }
  }
  if (!rawSlug) return [];

  const epPath = `/dizi/${rawSlug}/bolum/${episodeNum}`;
  const epRes = await fetchSafe(epPath);
  if (!epRes) return [];
  let epHtml = await epRes.text().catch(() => '');
  if (!epHtml) return [];

  let candidates = extractMediaCandidates(epHtml);
  if (!candidates.length) {
    const unlocked = await unlockEpisodeHtml(epPath, epHtml);
    epHtml = unlocked.html;
    candidates = extractMediaCandidates(epHtml);
    if (!candidates.length && unlocked.epId) {
      candidates = [`${BASE_URL}/api/akis/${unlocked.epId}`];
    }
  }
  if (!candidates.length) return [];

  const cookie = getCookieHeader();
  const headers = {
    'User-Agent': PLAYER_UA,
    Referer: `${BASE_URL}${epPath}`,
    Origin: BASE_URL,
    ...(cookie ? { Cookie: cookie } : {}),
  };

  for (const url of candidates.slice(0, 3)) {
    const isAkis = /\/api\/akis\//.test(url);
    const isHls = isAkis || /\.m3u8(?:\?|$)/i.test(url);
    const verifyHeaders = isHls ? headers : { ...headers, Range: 'bytes=0-1023' };
    let r = null;
    try {
      r = await motorFetch(url, { headers: verifyHeaders, timeoutMs: 15000 });
    } catch (_) {
      r = null;
    }
    if ((!r || (!r.ok && r.status !== 206)) && typeof window !== 'undefined') {
      try {
        const proxyUrl = apiUrl(`/api/proxy?url=${encodeURIComponent(url)}&ref=${encodeURIComponent(`${BASE_URL}/`)}`);
        r = await fetch(proxyUrl, {
          headers: isHls ? undefined : { Range: 'bytes=0-1023' },
          signal: AbortSignal.timeout(15000),
        });
      } catch (_) {
        r = null;
      }
    }
    if (!r) continue;
    try {
      if (isHls) {
        const txt = r.ok ? await r.text().catch(() => '') : '';
        if (!/#EXTM3U/.test(txt.slice(0, 128))) continue;
      } else {
        if (!r.ok && r.status !== 206) continue;
        const ct = String(r.headers?.get?.('content-type') || '').toLowerCase();
        if (ct.includes('text/html') || ct.includes('application/json')) continue;
      }
      const sourceIsDub = matchedCard ? Boolean(matchedCard.isDubbed) : /dublaj/i.test(rawSlug);
      if (sourceIsDub !== Boolean(isDub)) return [];
      const label = sourceIsDub
        ? `🇹🇷 Vega S${seasonNum}E${episodeNum} (TR Dublaj 1080p)`
        : `⚡ Vega S${seasonNum}E${episodeNum} (TR Altyazı 1080p)`;
      return [{
        id: `diz_ep_${rawSlug}_${seasonNum}_${episodeNum}`,
        name: label,
        displayName: label,
        badge: '🌟 Vega',
        source: 'Vega',
        url,
        streamUrl: url,
        rawStreamUrl: url,
        headers,
        quality: '1080p HD',
        format: isHls ? 'm3u8' : 'mp4',
        isHls,
        isDirectVideo: true,
        oncedenDogrulandi: true,
        diller: [sourceIsDub ? 'dublaj' : 'altyazi'],
        trSes: sourceIsDub,
        trAltyazi: !sourceIsDub,
        dilDurumu: sourceIsDub ? 'dublaj' : 'altyazi',
        priority: 2,
        subtitles: [],
        getUrl: () => url
      }];
    } catch (_) {}
  }
  return [];
}
