/* ==========================================================================
   CinePulse — Genel Ag Yakalama Cozucusu (Electron / Android / Web)
   Herhangi bir embed/player URL'sinden gercek medya akisini (.m3u8, .mpd,
   .mp4, .m4s) ve gerekli basliklari (Referer, User-Agent, Origin, Cookie)
   platformun ag katmanindan yakalar; kisa sureli onbellekle temiz sonuc doner.
   ========================================================================== */

import {
  getHdfcLiveOrigin,
  rewriteHdfcUrl,
  reportHdfcLiveOrigin,
  discoverLiveHdfcOrigin,
} from '../services/kaynak/hdfcDomain.js';

const AD_TRACKER_PATTERN = /(?:^|[./_-])(doubleclick\.net|googlesyndication\.com|google-analytics\.com|googletagmanager\.com|yandex\.ru|histats\.com|popads\.net|popcash\.net|exoclick\.com|juicyads\.com|propellerads\.com|adsterra\.com|trafficjunky\.net|adnxs\.com|taboola\.com|outbrain\.com|wargamings\.net|recaptcha|gstatic\.com\/recaptcha|videosample|preroll|vast)(?:[/?#.]|$)|\/ads?\//i;

const HLS_PLAYLIST_PATTERN = /(?:\.m3u8(?:[?#].*)?$|\/(?:master\.txt|txt\/master|playlist\.txt|manifest\.php)(?:[?#].*)?$)/i;
const MPD_PATTERN = /\.mpd(?:[?#].*)?$/i;
const MP4_PATTERN = /\.mp4(?:[?#].*)?$/i;
const M4S_PATTERN = /\.m4s(?:[?#].*)?$/i;

const DEFAULT_CACHE_TTL_MS = 120_000;
const DEFAULT_TIMEOUT_MS = 15_000;

const cache = new Map(); // cacheKey -> { expiresAt, value }
const inflight = new Map(); // cacheKey -> Promise
const androidPending = new Map(); // requestId -> { resolve, timer }
const androidSearchPending = new Map();
let androidSeq = 0;
let androidHandlerWin = null;
let androidSearchHandlerWin = null;

function getGlobalWindow(explicitWin) {
  if (explicitWin !== undefined) return explicitWin;
  try {
    return typeof window !== 'undefined' ? window : globalThis.window || null;
  } catch (_) {
    return null;
  }
}

export function isAdOrTrackerUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return true;
  return AD_TRACKER_PATTERN.test(rawUrl.trim());
}

export function detectStreamFormat(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const u = rawUrl.trim();
  if (HLS_PLAYLIST_PATTERN.test(u)) return 'm3u8';
  if (MPD_PATTERN.test(u)) return 'mpd';
  if (M4S_PATTERN.test(u)) return 'm4s';
  if (MP4_PATTERN.test(u)) return 'mp4';
  return null;
}

export function isValidMediaStreamUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
  } catch (_) {
    return false;
  }
  if (isAdOrTrackerUrl(rawUrl)) return false;
  return detectStreamFormat(rawUrl) !== null;
}

export function packageStreamHeaders(rawHeaders = {}, { embedUrl = '', referer = '', userAgent = '', cookie = '' } = {}) {
  const out = {};
  const blocked = new Set(['host', 'content-length', 'connection', 'accept-encoding']);

  let foundReferer = '';
  let foundUa = '';
  let foundOrigin = '';
  let foundCookie = '';

  if (rawHeaders && typeof rawHeaders === 'object') {
    for (const [k, v] of Object.entries(rawHeaders)) {
      if (!k || v == null || v === '') continue;
      const lk = String(k).toLowerCase();
      if (blocked.has(lk)) continue;
      const val = String(v).trim();
      if (!val) continue;
      if (lk === 'referer') foundReferer = val;
      else if (lk === 'user-agent') foundUa = val;
      else if (lk === 'origin') foundOrigin = val;
      else if (lk === 'cookie') foundCookie = val;
      else out[k] = val;
    }
  }

  let fallbackOrigin = '';
  try {
    if (embedUrl) fallbackOrigin = `${new URL(embedUrl).origin}/`;
  } catch (_) {}

  const finalReferer = foundReferer || (referer ? String(referer).trim() : '') || fallbackOrigin;
  if (finalReferer) out.Referer = finalReferer;

  let finalOrigin = foundOrigin;
  if (!finalOrigin && finalReferer) {
    try { finalOrigin = new URL(finalReferer).origin; } catch (_) {}
  }
  if (finalOrigin) out.Origin = finalOrigin;

  const finalUa = foundUa || (userAgent ? String(userAgent).trim() : '');
  if (finalUa) out['User-Agent'] = finalUa;

  const mergedCookies = [foundCookie, cookie ? String(cookie).trim() : '']
    .filter(Boolean)
    .join('; ')
    .replace(/;\s*;+/g, '; ')
    .trim();
  if (mergedCookies) out.Cookie = mergedCookies;

  return out;
}

export function detectSniffPlatform(explicitWin) {
  const win = getGlobalWindow(explicitWin);
  if (!win) return 'web';
  try {
    if (win.CinePulseDesktop?.isDesktop && typeof win.CinePulseDesktop.sniffStream === 'function') {
      return 'electron';
    }
  } catch (_) {}
  try {
    if (win.CinePulseWebView && typeof win.CinePulseWebView.sniffStream === 'function') {
      if (!win.Capacitor || typeof win.Capacitor.isNativePlatform !== 'function' || win.Capacitor.isNativePlatform()) {
        return 'android';
      }
    }
  } catch (_) {}
  return 'web';
}

function ensureAndroidSniffHandler(win) {
  if (!win || androidHandlerWin === win) return;
  androidHandlerWin = win;
  win.__cinepulseSniffStream = (id, rawJson) => {
    const entry = androidPending.get(id);
    if (!entry) return;
    androidPending.delete(id);
    clearTimeout(entry.timer);
    let data = null;
    try {
      data = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    } catch (_) {
      data = null;
    }
    entry.resolve(data || { ok: false, error: 'invalid-json' });
  };
}

async function sniffWithElectron(win, url, opts) {
  const res = await win.CinePulseDesktop.sniffStream(url, {
    timeoutMs: opts.timeoutMs,
    referer: opts.referer || '',
    userAgent: opts.userAgent || '',
    headers: opts.headers || undefined,
    dublajModu: opts.dublajModu === true,
    season: opts.season || 0,
    episode: opts.episode || 0,
    maxMatches: Math.max(1, Math.min(4, Number(opts.maxMatches) || 1)),
    searchQueries: Array.isArray(opts.searchQueries) ? opts.searchQueries.slice(0, 3) : undefined,
    year: Number(opts.year) || 0
  });
  return res || null;
}

function sniffWithAndroid(win, url, opts) {
  return new Promise((resolve) => {
    const bridge = win?.CinePulseWebView;
    if (!bridge || typeof bridge.sniffStream !== 'function') {
      resolve(null);
      return;
    }
    ensureAndroidSniffHandler(win);
    const id = `sniff-${++androidSeq}`;
    const timer = setTimeout(() => {
      if (androidPending.has(id)) {
        androidPending.delete(id);
        resolve({ ok: false, error: 'sniff-timeout' });
      }
    }, Math.max(50, Number(opts.timeoutMs) || DEFAULT_TIMEOUT_MS) + 1000);

    androidPending.set(id, { resolve, timer });
    try {
      const hdrPayload = (opts.headers && typeof opts.headers === 'object') ? { ...opts.headers } : {};
      if (opts.season && opts.episode) {
        hdrPayload['X-Cp-Season'] = String(opts.season);
        hdrPayload['X-Cp-Episode'] = String(opts.episode);
      }
      if (opts.dublajModu === true) {
        hdrPayload['X-Cp-Dublaj'] = '1';
      }
      if (Array.isArray(opts.searchQueries) && opts.searchQueries.length) {
        hdrPayload['X-Cp-Search-Q'] = JSON.stringify(opts.searchQueries.slice(0, 3));
      }
      if (opts.year) {
        hdrPayload['X-Cp-Year'] = String(opts.year);
      }
      if (opts.maxMatches && Number(opts.maxMatches) > 1) {
        hdrPayload['X-Cp-Max-Matches'] = String(Math.max(1, Math.min(4, Number(opts.maxMatches) || 1)));
      }
      const headersJson = Object.keys(hdrPayload).length ? JSON.stringify(hdrPayload) : '';
      bridge.sniffStream(
        id,
        String(url),
        Math.max(1000, Number(opts.timeoutMs) || DEFAULT_TIMEOUT_MS),
        String(opts.referer || ''),
        headersJson
      );
    } catch (_) {
      clearTimeout(timer);
      androidPending.delete(id);
      resolve(null);
    }
  });
}

async function sniffWithWebFallback(url, opts) {
  const fetchFn = opts.fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!fetchFn) return null;

  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl
    ? setTimeout(() => ctrl.abort(), Math.max(50, Number(opts.timeoutMs) || DEFAULT_TIMEOUT_MS))
    : null;

  try {
    const reqHeaders = {};
    if (opts.referer) reqHeaders.Referer = opts.referer;
    if (opts.headers && typeof opts.headers === 'object') {
      Object.assign(reqHeaders, opts.headers);
    }
    const resp = await fetchFn(url, {
      method: 'GET',
      headers: reqHeaders,
      signal: ctrl?.signal
    });
    if (!resp || !resp.ok) return null;
    const text = await resp.text();
    if (!text) return null;

    const cleaned = text.replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
    const candidates = cleaned.match(/https?:\/\/[^"'\s<>\\]+/gi) || [];
    for (const rawCandidate of candidates) {
      const candidate = rawCandidate.replace(/["'`,;)\]]+$/, '');
      if (isValidMediaStreamUrl(candidate)) {
        return {
          ok: true,
          streamUrl: candidate,
          format: detectStreamFormat(candidate),
          headers: { Referer: opts.referer || url },
          embedUrl: url
        };
      }
    }
    return null;
  } catch (_) {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function normalizeSniffResult(raw, embedUrl, opts = {}) {
  if (!raw || raw.ok === false) return null;
  const streamUrl = String(raw.streamUrl || raw.url || '').trim();
  const explicitFormat = ['m3u8', 'mpd', 'mp4', 'm4s'].includes(String(raw.format || '').toLowerCase())
    ? String(raw.format).toLowerCase()
    : '';
  // Content-Type ile yakalanan (uzantısız / .gif / .txt) akışlar da kabul edilir
  if (!isValidMediaStreamUrl(streamUrl)) {
    if (!explicitFormat || !/^https?:\/\//i.test(streamUrl) || isAdOrTrackerUrl(streamUrl)) return null;
  }
  const format = explicitFormat || detectStreamFormat(streamUrl);
  if (!format) return null;

  const headers = packageStreamHeaders(raw.headers || {}, {
    embedUrl: raw.embedUrl || embedUrl,
    referer: opts.referer || '',
    userAgent: opts.userAgent || '',
    cookie: raw.cookies || raw.cookie || ''
  });

  const normStreams = [];
  if (Array.isArray(raw.streams) && raw.streams.length > 0) {
    for (const s of raw.streams) {
      if (!s || typeof s.streamUrl !== 'string') continue;
      const su = s.streamUrl.trim();
      const sFmt = ['m3u8', 'mpd', 'mp4', 'm4s'].includes(String(s.format || '').toLowerCase())
        ? String(s.format).toLowerCase()
        : (detectStreamFormat(su) || '');
      if (!isValidMediaStreamUrl(su) && (!sFmt || !/^https?:\/\//i.test(su) || isAdOrTrackerUrl(su))) continue;
      normStreams.push({
        streamUrl: su,
        format: sFmt || format,
        headers: packageStreamHeaders(s.headers || raw.headers || {}, {
          embedUrl: s.embedUrl || raw.embedUrl || embedUrl,
          referer: opts.referer || '',
          userAgent: opts.userAgent || '',
          cookie: s.cookies || s.cookie || raw.cookies || raw.cookie || ''
        }),
        ...(s.finalUrl || raw.finalUrl ? { finalUrl: String(s.finalUrl || raw.finalUrl).trim() } : {})
      });
    }
  }

  return {
    streamUrl,
    format,
    headers,
    ...(raw.finalUrl ? { finalUrl: String(raw.finalUrl).trim() } : {}),
    ...(normStreams.length > 0 ? { streams: normStreams } : {})
  };
}

export function clearSniffCache() {
  cache.clear();
  inflight.clear();
}

export async function genelAkisCoz(url, opts = {}) {
  const target = String(url || '').trim();
  if (!target || !/^https?:\/\//i.test(target)) return null;

  if (isValidMediaStreamUrl(target)) {
    return {
      streamUrl: target,
      format: detectStreamFormat(target),
      headers: packageStreamHeaders(opts.headers || {}, {
        embedUrl: target,
        referer: opts.referer || '',
        userAgent: opts.userAgent || ''
      })
    };
  }

  const useCache = opts.cache !== false;
  const cacheTtlMs = Math.max(0, Number(opts.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS));
  const cacheKey = `${target}::${opts.referer || ''}::${opts.dublajModu ? 1 : 0}::${opts.season || 0}::${opts.episode || 0}::${opts.maxMatches || 1}`;

  if (useCache && cacheTtlMs > 0) {
    const cached = cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
    cache.delete(cacheKey);
  }

  if (inflight.has(cacheKey)) {
    return inflight.get(cacheKey);
  }

  const win = getGlobalWindow(opts.win);
  const platform = opts.platform || detectSniffPlatform(win);
  const timeoutMs = Math.max(50, Number(opts.timeoutMs) || DEFAULT_TIMEOUT_MS);

  const run = (async () => {
    let raw = null;
    const execPromise = (async () => {
      if (platform === 'electron') return sniffWithElectron(win, target, { ...opts, timeoutMs });
      if (platform === 'android') return sniffWithAndroid(win, target, { ...opts, timeoutMs });
      return sniffWithWebFallback(target, { ...opts, timeoutMs });
    })();

    let raceTimer = null;
    try {
      raw = await Promise.race([
        execPromise,
        new Promise((resolve) => {
          raceTimer = setTimeout(() => resolve({ ok: false, error: 'timeout' }), timeoutMs);
        })
      ]);
    } catch (_) {
      raw = null;
    } finally {
      if (raceTimer) clearTimeout(raceTimer);
    }

    const normalized = normalizeSniffResult(raw, target, opts);
    if (normalized && useCache && cacheTtlMs > 0) {
      cache.set(cacheKey, {
        expiresAt: Date.now() + cacheTtlMs,
        value: normalized
      });
    }
    return normalized;
  })();

  inflight.set(cacheKey, run);
  try {
    return await run;
  } finally {
    inflight.delete(cacheKey);
  }
}

export const sniffStream = genelAkisCoz;

/**
 * Birincil hdfilmcehennemi.nl oturum çözücüsü (Electron tek sıcak pencere).
 * CloseLoad + Rapidrame akışlarını paralel çıkarıp normalize eder.
 */
export async function evrenselHdfcOnAra(opts = {}) {
  const win = getGlobalWindow(opts.win);
  const desktop = win?.CinePulseDesktop;
  if (!desktop || typeof desktop.presearchHdfcNl !== 'function') return null;
  try {
    const isTv = opts.type === 'tv' || opts.type === 'series';
    return await desktop.presearchHdfcNl({
      imdbId: String(opts.imdbId || '').trim(),
      title: String(opts.title || '').trim(),
      originalTitle: String(opts.originalTitle || '').trim(),
      type: isTv ? 'tv' : 'movie',
      year: Number(opts.year) || 0,
    });
  } catch (_) {
    return null;
  }
}

export async function evrenselHdfcCoz(opts = {}) {
  const win = getGlobalWindow(opts.win);
  const desktop = win?.CinePulseDesktop;
  const sig = opts.signal || null;
  if (sig?.aborted) return null;

  // Android yerel WebView yolu (Electron IPC yoksa NativePageResolver.sniffStream + hdfcRecoverJs kullan)
  if (!desktop || typeof desktop.resolveHdfcNl !== 'function') {
    if (!win?.CinePulseWebView || typeof win.CinePulseWebView.sniffStream !== 'function') return null;
    const isTv = opts.type === 'tv' || opts.type === 'series';
    const sNum = Math.max(1, Number(opts.season) || 1);
    const eNum = Math.max(1, Number(opts.episode) || 1);
    const searchQueries = [...new Set([opts.imdbId, opts.originalTitle, opts.title].map((v) => String(v || '').trim()).filter(Boolean))].slice(0, 3);
    const runAndroidWithOrigin = async (origin, budgetMs) => {
      let rawCached = String(opts.pageUrl || opts.cachedUrl || '').trim();
      if (!rawCached && isTv && opts.cachedRootUrl) {
        const rootClean = String(opts.cachedRootUrl).trim().replace(/\/+$/, '');
        if (/^https?:\/\//i.test(rootClean)) {
          rawCached = `${rootClean}/sezon-${sNum}/bolum-${eNum}/`;
        }
      }
      const cachedTarget = rewriteHdfcUrl(rawCached, origin);
      const targetUrl = cachedTarget || `${origin}/`;
      const res = await genelAkisCoz(targetUrl, {
        platform: 'android',
        referer: `${origin}/`,
        timeoutMs: Math.max(10000, Math.min(35000, budgetMs)),
        season: isTv ? sNum : 0,
        episode: isTv ? eNum : 0,
        dublajModu: true,
        maxMatches: Math.max(1, Math.min(4, Number(opts.maxMatches) || 2)),
        searchQueries,
        year: Number(opts.year) || 0,
        signal: sig,
      });
      if (!res?.streamUrl || sig?.aborted) return null;
      const finalUrl = res.finalUrl || targetUrl;
      reportHdfcLiveOrigin(finalUrl, 'android-nav');
      return { ...res, finalUrl };
    };
    try {
      const initialOrigin = getHdfcLiveOrigin();
      const totalBudget = Math.max(12000, Math.min(35000, Number(opts.timeoutMs) || 28000));
      const first = await runAndroidWithOrigin(initialOrigin, Math.min(totalBudget, 18000));
      if (first) return first;
      if (sig?.aborted) return null;
      // Ilk deneme basarisizsa (domain tasinmis/BTK engelli olabilir) yeni canli domaini otomatik bul ve tekrar dene
      const disc = await discoverLiveHdfcOrigin({ force: true, startOrigin: initialOrigin, win }).catch(() => null);
      if (disc?.ok && disc.origin && disc.origin !== initialOrigin && !sig?.aborted) {
        return await runAndroidWithOrigin(disc.origin, Math.max(12000, totalBudget - 10000));
      }
      return null;
    } catch (_) {
      return null;
    }
  }
  const requestId = `hdfc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const onAbort = () => {
    try { desktop.cancelHdfcNl?.(requestId)?.catch?.(() => {}); } catch (_) {}
  };
  if (sig && typeof sig.addEventListener === 'function') {
    sig.addEventListener('abort', onAbort, { once: true });
  }
  let offStream = null;
  if (typeof opts.onStream === 'function' && typeof desktop.onHdfcStream === 'function') {
    offStream = desktop.onHdfcStream((payload) => {
      if (!payload || (payload.requestId && payload.requestId !== requestId) || sig?.aborted) return;
      const st = payload.stream;
      if (!st?.streamUrl) return;
      const ref = payload.finalUrl || st.embedUrl || `${getHdfcLiveOrigin()}/`;
      if (payload.finalUrl) reportHdfcLiveOrigin(payload.finalUrl, 'desktop-stream');
      const norm = normalizeSniffResult(st, ref, { referer: ref });
      if (norm?.streamUrl) {
        try { opts.onStream({ ...norm, finalUrl: ref }); } catch (_) {}
      }
    });
  }

  try {
    const isTv = opts.type === 'tv' || opts.type === 'series';
    const raw = await desktop.resolveHdfcNl({
      imdbId: String(opts.imdbId || '').trim(),
      title: String(opts.title || '').trim(),
      originalTitle: String(opts.originalTitle || '').trim(),
      type: isTv ? 'tv' : 'movie',
      year: Number(opts.year) || 0,
      season: isTv ? (Number(opts.season) || 1) : 0,
      episode: isTv ? (Number(opts.episode) || 1) : 0,
      maxMatches: Math.max(1, Math.min(4, Number(opts.maxMatches) || 4)),
      timeoutMs: Math.max(4000, Math.min(42000, Number(opts.timeoutMs) || 38000)),
      pageUrl: rewriteHdfcUrl(String(opts.pageUrl || '').trim()),
      cachedUrl: rewriteHdfcUrl(String(opts.cachedUrl || '').trim()),
      cachedRootUrl: rewriteHdfcUrl(String(opts.cachedRootUrl || '').trim()),
      cachedHdcs: Array.isArray(opts.cachedHdcs) ? opts.cachedHdcs.map((u) => rewriteHdfcUrl(u)) : undefined,
      requestId,
    });
    if (!raw || raw.ok === false || sig?.aborted) return null;
    const liveRef = raw.finalUrl || `${getHdfcLiveOrigin()}/`;
    if (raw.finalUrl) reportHdfcLiveOrigin(raw.finalUrl, 'desktop-result');
    const norm = normalizeSniffResult(raw, liveRef, {
      referer: liveRef,
    });
    if (!norm) return null;
    if (Array.isArray(raw.hdcs) && raw.hdcs.length) norm.hdcs = raw.hdcs;
    return norm;
  } catch (_) {
    return null;
  } finally {
    if (typeof offStream === 'function') {
      try { offStream(); } catch (_) {}
    }
    if (sig && typeof sig.removeEventListener === 'function') {
      sig.removeEventListener('abort', onAbort);
    }
  }
}

function ensureAndroidSearchHandler(win) {
  if (!win || androidSearchHandlerWin === win) return;
  androidSearchHandlerWin = win;
  win.__cinepulseSearchPages = (id, rawJson) => {
    const entry = androidSearchPending.get(id);
    if (!entry) return;
    androidSearchPending.delete(id);
    clearTimeout(entry.timer);
    let data = null;
    try {
      data = typeof rawJson === 'string' ? JSON.parse(rawJson) : rawJson;
    } catch (_) {
      data = null;
    }
    entry.resolve(data || { ok: false, results: [] });
  };
}

/**
 * Domain-bağımsız sayfa arama köprüsü (Electron BrowserWindow / Android WebView).
 * Düz web ortamında null/boş dizi döner.
 */
export async function evrenselSayfalariAra(query, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return [];
  const win = getGlobalWindow(opts.win);
  const maxHosts = Math.max(2, Math.min(10, Number(opts.maxHosts) || 7));
  const timeoutMs = Math.max(4000, Math.min(20000, Number(opts.timeoutMs) || 10000));

  try {
    if (win?.CinePulseDesktop && typeof win.CinePulseDesktop.searchPages === 'function') {
      const res = await win.CinePulseDesktop.searchPages(q, { maxHosts, timeoutMs });
      return Array.isArray(res?.results) ? res.results : [];
    }
  } catch (_) {}

  try {
    const bridge = win?.CinePulseWebView;
    if (bridge && typeof bridge.searchPages === 'function') {
      ensureAndroidSearchHandler(win);
      const id = `search-${++androidSeq}`;
      const res = await new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (androidSearchPending.has(id)) {
            androidSearchPending.delete(id);
            resolve({ ok: false, results: [] });
          }
        }, timeoutMs + 1500);
        androidSearchPending.set(id, { resolve, timer });
        try {
          bridge.searchPages(id, q, maxHosts, timeoutMs);
        } catch (_) {
          clearTimeout(timer);
          androidSearchPending.delete(id);
          resolve({ ok: false, results: [] });
        }
      });
      return Array.isArray(res?.results) ? res.results : [];
    }
  } catch (_) {}

  return [];
}
