/**
 * Starfire — shortizle.com Kısa Dizi Kaynağı (Inertia v2 JSON + Oturum Çerezli HLS)
 *
 * CANLI DOĞRULANMIŞ YAPI (shortizle.com):
 * - Ana sayfa (/): <script data-page="app" type="application/json"> içinde
 *   desktopNewest, desktopTrending, top10, newEpisodes listeleri
 * - Arama (/search?q=...): props.titles.data[]
 * - İzleme (/watch/{slug}/{season}/{episode}):
 *   props.title, props.currentEpisode, props.externalSources.{dublaj, altyazi}
 * - Çözümleme: resolve_url (/media/mbdp/...) + oturum çerezi + X-XSRF-TOKEN
 *   → { type: "hls", url: "https://...m3u8" }
 *
 * KURAL: Arayüzde gerçek site adı asla görünmez — kaynak adı 'Starfire'.
 */
import { motorFetch } from './canliEklentiMotoru.js';

const BASE_URL = 'https://shortizle.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

const cookieJar = new Map();

function updateCookiesFromResponse(res) {
  try {
    const sc = typeof res?.headers?.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const raw of sc) {
      const pair = String(raw || '').split(';')[0];
      const eq = pair.indexOf('=');
      if (eq > 0) {
        cookieJar.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
      }
    }
  } catch (_) {}
}

function getCookieHeader() {
  if (!cookieJar.size) return '';
  return [...cookieJar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

function getXsrfToken() {
  const raw = cookieJar.get('XSRF-TOKEN') || '';
  if (!raw) return '';
  try { return decodeURIComponent(raw); } catch (_) { return raw; }
}

async function szFetch(pathOrUrl, opts = {}) {
  const url = /^https?:\/\//i.test(pathOrUrl)
    ? pathOrUrl
    : `${BASE_URL}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
  const cookie = getCookieHeader();
  const xsrf = getXsrfToken();
  const headers = {
    'User-Agent': UA,
    'Accept': opts.accept || 'text/html,application/xhtml+xml,application/json,*/*',
    'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8',
    ...(cookie ? { Cookie: cookie } : {}),
    ...(opts.xhr ? { 'X-Requested-With': 'XMLHttpRequest', ...(xsrf ? { 'X-XSRF-TOKEN': xsrf } : {}) } : {}),
    ...(opts.headers || {}),
  };
  try {
    const res = await motorFetch(url, {
      method: opts.method || 'GET',
      headers,
      timeoutMs: opts.timeout || 15000,
    });
    updateCookiesFromResponse(res);
    return res && res.ok ? res : null;
  } catch (_) {
    return null;
  }
}

function extractInertiaPage(html) {
  if (!html) return null;
  const m = html.match(/<script[^>]*data-page="app"[^>]*>([\s\S]*?)<\/script>/i);
  if (m && m[1]) {
    try { return JSON.parse(m[1]); } catch (_) {}
  }
  const m2 = html.match(/data-page="(\{[\s\S]*?\})"/);
  if (m2 && m2[1]) {
    try {
      return JSON.parse(
        m2[1].replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#039;/g, "'")
      );
    } catch (_) {}
  }
  return null;
}

function extractPosterFromItem(item) {
  if (!item || typeof item !== 'object') return '';
  const direct = item.poster_url || item.poster || item.thumbnail || item.cover || '';
  if (direct && /^https?:\/\//i.test(direct)) return direct;
  const grad = String(item.poster_gradient || item.backdrop_gradient || '');
  const u = grad.match(/url\(['"]?(https?:\/\/[^'")]+)['"]?\)/i);
  if (u && u[1]) return u[1];
  return '';
}

function normalizeText(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/İ/g, 'i')
    .toLowerCase()
    .replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's')
    .replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const MATCH_NOISE = new Set(['turkce', 'dublaj', 'dublajli', 'altyazi', 'altyazili', 'izle', 'full', 'hd', 'bolum']);

function tokenizeTitle(s) {
  return normalizeText(cleanShortizleQuery(s))
    .split(/\s+/)
    .filter((w) => w && !MATCH_NOISE.has(w));
}

/** Başlık eşleştirme puanı (0: eşleşmez, 2: birebir, 1: aynı kelimeler farklı sıra, 0.5: >=0.85 Dice). */
function scoreTitleMatch(candidateTitle, queryTitle) {
  const cTokens = tokenizeTitle(candidateTitle);
  const qTokens = tokenizeTitle(queryTitle);
  if (!cTokens.length || !qTokens.length) return 0;
  const cNorm = cTokens.join(' ');
  const qNorm = qTokens.join(' ');
  if (cNorm === qNorm) return 2;
  if (cTokens.length >= 2 && cTokens.length === qTokens.length) {
    const cSorted = [...cTokens].sort().join(' ');
    const qSorted = [...qTokens].sort().join(' ');
    if (cSorted === qSorted) return 1;
  }
  if (Math.min(cTokens.length, qTokens.length) >= 3) {
    const qSet = new Set(qTokens);
    let overlap = 0;
    for (const tok of new Set(cTokens)) {
      if (qSet.has(tok)) overlap += 1;
    }
    const dice = (2 * overlap) / (new Set(cTokens).size + qSet.size);
    if (dice >= 0.85) return 0.5;
  }
  return 0;
}

export function cleanShortizleQuery(raw) {
  return String(raw || '')
    .replace(/^\s*(?:\(|\[)?\s*(?:t[üu]rk[çc]e\s*)?(?:dublaj(?:l[ıi])?|altyaz[ıi](?:l[ıi])?|tr\s*dublaj|tr\s*altyaz[ıi])\s*(?:\)|\])?\s*[:\-–—|]*\s*/i, '')
    .replace(/\s*(?:\(|\[)\s*(?:t[üu]rk[çc]e\s*)?(?:dublaj(?:l[ıi])?|altyaz[ıi](?:l[ıi])?|tr\s*dublaj|tr\s*altyaz[ıi]|full|hd|1080p)\s*(?:\)|\])\s*$/i, '')
    .replace(/\s*(?:[İI]zle)?\s*[—–\-|]\s*(?:T[üu]rk[çc]e\s*)?(?:Dublaj(?:l[ıi])?|Altyaz[ıi](?:l[ıi])?)(?:\s*[·•|\-–—]\s*\d+\s*B[öo]l[üu]m)?[\s\S]*$/i, '')
    .replace(/\s*[·•|\-–—]\s*\d+\s*B[öo]l[üu]m[\s\S]*$/i, '')
    .replace(/\s+(?:t[üu]rk[çc]e\s+)?(?:dublaj(?:l[ıi])?|altyaz[ıi](?:l[ıi])?|full\s*hd|izle)\s*$/i, '')
    .trim();
}

export function cleanImageUrl(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('//')) return `https:${s}`;
  return `${BASE_URL}${s.startsWith('/') ? '' : '/'}${s}`;
}

function mapTitleCard(raw) {
  if (!raw || !raw.slug) return null;
  const slug = String(raw.slug).trim();
  const title = String(raw.name || raw.title || slug).trim();
  const poster = cleanImageUrl(extractPosterFromItem(raw));
  return {
    id: `sz_${slug}`,
    slug,
    title,
    description: String(raw.description || '').trim(),
    poster,
    isDubbed: Boolean(raw.has_dublaj || raw.is_dubbed || /dublaj/i.test(title)),
    episodeCount: Number(raw.episodes_count || raw.episode_count || 0) || 40,
    source: 'Starfire',
    url: `${BASE_URL}/watch/${slug}/1/1`,
  };
}

let catalogCache = null;
let catalogCacheAt = 0;

/** shortizle.com ana sayfasından dikey kısa dizi kataloğunu çeker. */
export async function fetchShortizleCatalog() {
  if (catalogCache && Date.now() - catalogCacheAt < 5 * 60 * 1000) {
    return catalogCache;
  }
  const res = await szFetch('/');
  if (!res) return [];
  const html = await res.text().catch(() => '');
  const page = extractInertiaPage(html);
  const props = page?.props || {};
  const seen = new Set();
  const items = [];
  const pushItem = (raw) => {
    const mapped = mapTitleCard(raw);
    if (!mapped || seen.has(mapped.slug)) return;
    seen.add(mapped.slug);
    items.push(mapped);
  };

  for (const key of ['desktopTrending', 'top10', 'desktopNewest', 'newest', 'hero']) {
    const list = props[key];
    if (Array.isArray(list)) list.forEach(pushItem);
  }
  if (Array.isArray(props.newEpisodes)) {
    for (const row of props.newEpisodes) {
      if (row?.title) pushItem(row.title);
    }
  }
  if (items.length) {
    catalogCache = items;
    catalogCacheAt = Date.now();
  }
  return items;
}

/** shortizle.com üzerinde kısa dizi arar. */
export async function searchShortizle(query, page = 1) {
  const cleaned = cleanShortizleQuery(query);
  const q = cleaned.length >= 2 ? cleaned : String(query || '').trim();
  if (!q || q.length < 2) return [];
  const res = await szFetch(`/search?q=${encodeURIComponent(q)}${page > 1 ? `&page=${page}` : ''}`);
  if (!res) return [];
  const html = await res.text().catch(() => '');
  const inertia = extractInertiaPage(html);
  const data = inertia?.props?.titles?.data || inertia?.props?.titles || [];
  if (!Array.isArray(data)) return [];
  return data.map(mapTitleCard).filter(Boolean);
}

/** shortizle.com kategori arşivini sayfalayarak çeker (sayfa başına 60 kısa dizi). */
export async function fetchShortizleCategory(categorySlug, page = 1) {
  const slug = String(categorySlug || 'dram').trim().toLowerCase();
  const p = Math.max(1, Number(page) || 1);
  const res = await szFetch(`/kategori/${encodeURIComponent(slug)}?page=${p}`);
  if (!res) return { items: [], hasMore: false, lastPage: 0 };
  const html = await res.text().catch(() => '');
  const inertia = extractInertiaPage(html);
  const titles = inertia?.props?.titles;
  const data = Array.isArray(titles?.data) ? titles.data : (Array.isArray(titles) ? titles : []);
  const lastPage = Number(titles?.last_page || 0);
  return {
    items: data.map(mapTitleCard).filter(Boolean),
    hasMore: lastPage > 0 ? p < lastPage : data.length >= 20,
    lastPage,
  };
}

/** shortizle.com detay ve bölüm bilgisi. */
export async function fetchShortizleDetails(slug) {
  const cleanSlug = String(slug || '').replace(/^sz_/, '').replace(/^\/+|\/+$/g, '');
  if (!cleanSlug) return null;
  let resolvedSlug = cleanSlug;
  let res = await szFetch(`/watch/${encodeURIComponent(resolvedSlug)}/1/1`);
  if (!res) {
    const qGuess = cleanSlug.replace(/-/g, ' ').trim();
    if (qGuess.length >= 2) {
      const hits = await searchShortizle(qGuess).catch(() => []);
      const best = hits
        .map((h) => ({ h, score: scoreTitleMatch(h.title, qGuess) }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)[0]?.h;
      if (best?.slug && best.slug !== resolvedSlug) {
        resolvedSlug = best.slug;
        res = await szFetch(`/watch/${encodeURIComponent(resolvedSlug)}/1/1`);
      }
    }
  }
  if (!res) return null;
  const html = await res.text().catch(() => '');
  const inertia = extractInertiaPage(html);
  const props = inertia?.props || {};
  const t = props.title || {};
  const poster = cleanImageUrl(extractPosterFromItem(t));

  // Bölüm listesi props.title.seasons / episodes içinde veya episodeCount
  let epList = [];
  if (Array.isArray(t.episodes) && t.episodes.length) {
    epList = t.episodes.map((ep, i) => ({
      season: Number(ep.season_number || 1),
      episode: Number(ep.number || i + 1),
      thumb: poster,
    }));
  } else if (Array.isArray(t.seasons) && t.seasons.length) {
    for (const s of t.seasons) {
      const sNum = Number(s.number || 1);
      for (const ep of (s.episodes || [])) {
        epList.push({ season: sNum, episode: Number(ep.number || 1), thumb: poster });
      }
    }
  }
  const count = epList.length || Number(t.episodes_count || t.episode_count || 60);
  if (!epList.length) {
    epList = Array.from({ length: Math.max(1, count) }, (_, i) => ({ season: 1, episode: i + 1, thumb: poster }));
  }

  const ext = props.externalSources || {};
  return {
    id: `sz_${resolvedSlug}`,
    slug: resolvedSlug,
    title: String(t.name || resolvedSlug).trim(),
    description: String(t.description || '').trim(),
    poster,
    isDubbed: Array.isArray(ext.dublaj) && ext.dublaj.length > 0,
    episodeCount: epList.length,
    episodes: epList,
    source: 'Starfire',
  };
}

/** Tek bir kaynağı (direct url veya resolve_url) oynatılabilir HLS/MP4'e çözer. */
async function resolveSingleSource(src, watchUrl) {
  if (!src) return null;
  let finalUrl = String(src.url || '').trim();
  let isHls = String(src.type || '').toLowerCase() === 'hls' || /\.m3u8(\?|$)/i.test(finalUrl);

  if (!finalUrl && src.resolve_url) {
    const rr = await szFetch(src.resolve_url, {
      xhr: true,
      accept: 'application/json, */*',
      headers: { Referer: watchUrl },
      timeout: 12000,
    });
    if (rr) {
      try {
        const j = await rr.json();
        if (j?.url && /^https?:\/\//i.test(j.url)) {
          finalUrl = j.url;
          isHls = String(j.type || '').toLowerCase() === 'hls' || /\.m3u8(\?|$)/i.test(finalUrl);
        }
      } catch (_) {}
    }
  }

  if (!finalUrl || !/^https?:\/\//i.test(finalUrl)) return null;

  const subtitles = [];
  if (src.subtitle_url) {
    subtitles.push({
      label: 'Türkçe (Starfire)',
      src: cleanImageUrl(src.subtitle_url),
    });
  }

  const quality = src.quality ? String(src.quality).trim() : '1080p';
  return {
    streamUrl: finalUrl,
    isHls,
    quality,
    headers: {
      Referer: `${BASE_URL}/`,
      Origin: BASE_URL,
      'User-Agent': UA,
    },
    subtitles,
  };
}

/**
 * Belirli bir shortizle.com bölümündeki tüm uygun kaynakları paralel olarak çözer
 * ve `streamUrl` bazında tekilleştirir.
 * Katı dil ayrımı: opts.isDub === true → yalnız dublaj; opts.isDub === false → yalnız altyazi.
 */
export async function fetchShortizleStreams(slug, season = 1, episode = 1, opts = {}) {
  const cleanSlug = String(slug || '').replace(/^sz_/, '').replace(/^\/+|\/+$/g, '');
  if (!cleanSlug) return [];
  const watchPath = `/watch/${encodeURIComponent(cleanSlug)}/${Number(season) || 1}/${Number(episode) || 1}`;
  const watchUrl = `${BASE_URL}${watchPath}`;
  const res = await szFetch(watchPath);
  if (!res) return [];
  const html = await res.text().catch(() => '');
  const inertia = extractInertiaPage(html);
  const ext = inertia?.props?.externalSources || {};

  const wantDub = opts.isDub !== false;
  const bucket = wantDub
    ? (Array.isArray(ext.dublaj) ? ext.dublaj : [])
    : (Array.isArray(ext.altyazi) ? ext.altyazi : []);

  if (!bucket.length) return [];

  // primary olanları öne al, tüm adayları paralel çöz
  const sorted = [...bucket].sort((a, b) => (b?.primary ? 1 : 0) - (a?.primary ? 1 : 0));
  const resolvedList = await Promise.all(
    sorted.map((cand) => resolveSingleSource(cand, watchUrl).catch(() => null))
  );

  const unique = [];
  const seen = new Set();
  for (let i = 0; i < resolvedList.length; i++) {
    const resolved = resolvedList[i];
    if (!resolved?.streamUrl || seen.has(resolved.streamUrl)) continue;
    seen.add(resolved.streamUrl);
    unique.push({
      ...resolved,
      primary: Boolean(sorted[i]?.primary),
    });
  }
  return unique;
}

/**
 * Belirli bir shortizle.com bölümü için canlı HLS/MP4 akışı çıkarır (ilk geçerli kaynak).
 * Katı dil ayrımı: opts.isDub === true → yalnız dublaj; opts.isDub === false → yalnız altyazi.
 */
export async function fetchShortizleStream(slug, season = 1, episode = 1, opts = {}) {
  const list = await fetchShortizleStreams(slug, season, episode, opts);
  return list[0] || null;
}

/**
 * Aggregator uyumlu kısa dizi kaynak toplayıcısı (Starfire).
 * Doğrudan sz_ slug varsa onu kullanır (404 dönerse başlık aramasına düşer),
 * yoksa başlıkla shortizle.com'da arayıp tüm benzersiz akışları döner.
 */
export async function fetchShortizleEpisodeSources({
  tmdbId = '',
  slug = '',
  titles = [],
  seriesTitle = '',
  season = 1,
  episode = 1,
  isDub = true,
} = {}) {
  const rawId = String(slug || tmdbId || '');
  let targetSlug = /^sz_/.test(rawId) ? rawId.replace(/^sz_/, '') : '';
  let streams = targetSlug ? await fetchShortizleStreams(targetSlug, season, episode, { isDub }) : [];

  if (!streams.length) {
    const rawCandidates = [
      seriesTitle,
      ...(Array.isArray(titles) ? titles : []),
      ...(targetSlug ? [targetSlug.replace(/-/g, ' ')] : []),
    ]
      .filter((t) => typeof t === 'string' && !/^(?:ddz_|dml_|sz_|dp_|diz_|mdz_)/.test(t.trim()))
      .map(cleanShortizleQuery)
      .filter((t) => t.length >= 2);
    const queryList = [...new Set(rawCandidates)];
    for (const q of queryList.slice(0, 3)) {
      const hits = await searchShortizle(q);
      if (!hits.length) continue;
      const scored = hits
        .map((h) => ({
          h,
          score: scoreTitleMatch(h.title, q),
          langMatch: Boolean(h.isDubbed) === Boolean(isDub) ? 1 : 0,
        }))
        .filter((x) => x.score > 0)
        .sort((a, b) => (b.score - a.score) || (b.langMatch - a.langMatch));
      const best = scored[0]?.h;
      if (best && best.slug !== targetSlug) {
        targetSlug = best.slug;
        streams = await fetchShortizleStreams(targetSlug, season, episode, { isDub });
        if (streams.length) break;
      }
    }
  }
  if (!targetSlug || !streams.length) return [];

  const dilLabel = isDub ? 'Türkçe Dublaj' : 'Türkçe Altyazı';
  return streams.map((stream, idx) => {
    const qLabel = stream.quality || '1080p';
    const name = idx === 0 ? `Starfire · ${qLabel}` : `Starfire · ${qLabel} #${idx + 1}`;
    return {
      id: `sz_${targetSlug}_s${season}e${episode}_${isDub ? 'dub' : 'sub'}${idx > 0 ? `_${idx + 1}` : ''}`,
      name,
      displayName: name,
      title: `${name} · ${dilLabel}`,
      source: 'Starfire',
      provider: 'Starfire',
      streamUrl: stream.streamUrl,
      url: stream.streamUrl,
      rawStreamUrl: stream.streamUrl,
      format: stream.isHls ? 'm3u8' : 'mp4',
      isHls: Boolean(stream.isHls),
      isDirectVideo: true,
      oncedenDogrulandi: true,
      quality: qLabel,
      isDub,
      dublaj: isDub,
      trSes: isDub,
      trAltyazi: !isDub,
      dilDurumu: isDub ? 'dublaj' : 'altyazi',
      headers: stream.headers,
      subtitles: stream.subtitles || [],
      getUrl: () => stream.streamUrl,
    };
  });
}
