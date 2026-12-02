/* ==========================================================================
   CinePulse — Genel Ag Yakalama Cozucusu (Electron / Android / Web)
   Herhangi bir embed/player URL'sinden gercek medya akisini (.m3u8, .mpd,
   .mp4, .m4s) ve gerekli basliklari (Referer, User-Agent, Origin, Cookie)
   platformun ag katmanindan yakalar; kisa sureli onbellekle temiz sonuc doner.
   ========================================================================== */

const AD_TRACKER_PATTERN = /(?:^|[./_-])(doubleclick\.net|googlesyndication\.com|google-analytics\.com|googletagmanager\.com|yandex\.ru|histats\.com|popads\.net|popcash\.net|exoclick\.com|juicyads\.com|propellerads\.com|adsterra\.com|trafficjunky\.net|adnxs\.com|taboola\.com|outbrain\.com|wargamings\.net|recaptcha|gstatic\.com\/recaptcha|videosample|preroll|vast)(?:[/?#.]|$)|\/ads?\//i;

const HLS_PLAYLIST_PATTERN = /(?:\.m3u8(?:[?#].*)?$|\/(?:master\.txt|txt\/master|playlist\.txt)(?:[?#].*)?$)/i;
const MPD_PATTERN = /\.mpd(?:[?#].*)?$/i;
const MP4_PATTERN = /\.mp4(?:[?#].*)?$/i;
const M4S_PATTERN = /\.m4s(?:[?#].*)?$/i;

const DEFAULT_CACHE_TTL_MS = 120_000;
const DEFAULT_TIMEOUT_MS = 15_000;

const cache = new Map(); // cacheKey -> { expiresAt, value }
const inflight = new Map(); // cacheKey -> Promise
const androidPending = new Map(); // requestId -> { resolve, timer }
let androidSeq = 0;
let androidHandlerWin = null;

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
    headers: opts.headers || undefined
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
      const headersJson = opts.headers && typeof opts.headers === 'object' ? JSON.stringify(opts.headers) : '';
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
  if (!isValidMediaStreamUrl(streamUrl)) return null;
  const format = raw.format || detectStreamFormat(streamUrl);
  if (!format) return null;

  const headers = packageStreamHeaders(raw.headers || {}, {
    embedUrl: raw.embedUrl || embedUrl,
    referer: opts.referer || '',
    userAgent: opts.userAgent || '',
    cookie: raw.cookies || raw.cookie || ''
  });

  return {
    streamUrl,
    format,
    headers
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
  const cacheKey = `${target}::${opts.referer || ''}`;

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
