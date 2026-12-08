/* ==========================================================================
   CinePulse Studio - Vega Kısa Dizi Sağlayıcısı (dramaizlesene.com)
   Sıfır CAPTCHA Türkçe dublajlı ve altyazılı kısa diziler + doğrudan
   Range-doğrulamalı MP4/HLS akışları. Arayüze yalnız anonim "Vega" adı yansır.
   ========================================================================== */

import { isStrictMediaTitleMatch } from '../icerik/mediaMatcher.js';
import { apiUrl } from '../altyapi/apiOrigin.js';

const BASE_URL = 'https://dramaizlesene.com';
const PLAYER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const LIST_TTL_MS = 10 * 60 * 1000;

let listCache = null;
let listCacheAt = 0;

function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[ğüşıöç]/g, ch => ({ ğ: 'g', ü: 'u', ş: 's', ı: 'i', ö: 'o', ç: 'c' }[ch] || ch))
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function cleanTitle(raw, fallback = '') {
  const s = String(raw || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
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

async function fetchSafe(pathOrUrl, timeoutMs = 17000) {
  const raw = pathOrUrl.startsWith('http')
    ? pathOrUrl
    : `${BASE_URL}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
  let targetUrl = raw;
  if (typeof window !== 'undefined') {
    try {
      const parsed = new URL(raw);
      if (parsed.origin === BASE_URL || parsed.hostname.includes('dramaizlesene')) {
        const proxied = `/api/diz${parsed.pathname}${parsed.search}`;
        targetUrl = apiUrl(proxied);
      }
    } catch (_) {}
  }
  try {
    const res = await fetch(targetUrl, {
      headers: {
        'User-Agent': PLAYER_UA,
        Accept: 'text/html,application/xhtml+xml,application/json,*/*',
        'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8'
      },
      signal: AbortSignal.timeout(timeoutMs)
    });
    return res.ok ? res : null;
  } catch (_) {
    return null;
  }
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
  const [resK, resH] = await Promise.all([fetchSafe('/kesfet'), fetchSafe('/')]);
  const hK = resK ? await resK.text().catch(() => '') : '';
  const hH = resH ? await resH.text().catch(() => '') : '';
  const merged = [];
  const seen = new Set();
  for (const c of [...parseCards(hK), ...parseCards(hH)]) {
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
}

export async function searchDramaIzlesene(query = '', page = 1) {
  const all = await loadCatalogPage();
  const qNorm = normalizeText(query);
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

export async function fetchDramaIzleseneEpisodeSources({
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
  if (!allTitles.length) return [];

  const seasonNum = parseInt(season, 10) || 1;
  const episodeNum = parseInt(episode, 10) || 1;

  let rawSlug = '';
  for (const t of allTitles) {
    if (t.startsWith('diz_')) { rawSlug = t.slice(4).trim(); break; }
  }

  let matchedCard = null;
  if (!rawSlug) {
    const cleanCandidates = [...new Set(allTitles
      .filter(t => !/^(?:ddz_|dml_|sz_|dp_|diz_)/.test(t))
      .map(t => cleanTitle(t))
      .filter(t => t.length > 1))];
    if (cleanCandidates.length) {
      const list = await loadCatalogPage();
      const normCandidates = cleanCandidates.map(normalizeText).filter(Boolean);
      const hits = list.filter(c =>
        isStrictMediaTitleMatch(c.title, cleanCandidates, 0.72) ||
        normCandidates.includes(normalizeText(c.title))
      );
      matchedCard = hits.find(c => Boolean(c.isDubbed) === Boolean(isDub)) || hits[0] || null;
      if (matchedCard) rawSlug = matchedCard.rawSlug;
    }
  }
  if (!rawSlug) return [];

  const epRes = await fetchSafe(`/dizi/${rawSlug}/bolum/${episodeNum}`);
  if (!epRes) return [];
  const epHtml = await epRes.text().catch(() => '');
  if (!epHtml) return [];

  const candidates = [...new Set(epHtml.match(/https?:\/\/[^"'\s\\<>]+(?:\.mp4|\.m3u8)[^"'\s\\<>]*/gi) || [])]
    .filter(u => !/trailer|fragman/i.test(u));
  if (!candidates.length) return [];

  const headers = { 'User-Agent': PLAYER_UA, Referer: `${BASE_URL}/`, Origin: BASE_URL };
  const isBrowser = typeof window !== 'undefined';
  for (const url of candidates.slice(0, 3)) {
    const isHls = /\.m3u8(?:\?|$)/i.test(url);
    const verifyUrl = isBrowser
      ? apiUrl(`/api/proxy?url=${encodeURIComponent(url)}&ref=${encodeURIComponent(`${BASE_URL}/`)}`)
      : url;
    try {
      if (isHls) {
        const r = await fetch(verifyUrl, {
          headers: isBrowser ? undefined : headers,
          signal: AbortSignal.timeout(15000)
        });
        const txt = r.ok ? await r.text().catch(() => '') : '';
        if (!/#EXTM3U/.test(txt.slice(0, 128))) continue;
      } else {
        const r = await fetch(verifyUrl, {
          headers: isBrowser ? { Range: 'bytes=0-1023' } : { ...headers, Range: 'bytes=0-1023' },
          signal: AbortSignal.timeout(15000)
        });
        if (!r.ok && r.status !== 206) continue;
        const ct = String(r.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('text/html') || ct.includes('application/json')) continue;
      }
      const sourceIsDub = matchedCard ? matchedCard.isDubbed : (/dublaj/i.test(rawSlug) || isDub === true);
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
