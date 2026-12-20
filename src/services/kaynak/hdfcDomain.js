/* ==========================================================================
   CinePulse — Otomatik HDFilmCehennemi Alan Adı Keşif & Kendini Güncelleme Motoru
   --------------------------------------------------------------------------
   hdfilmcehennemi sık sık uzantı (.nl → .ws → .pw → ...) değiştirdiği için
   statik alan adına bağımlılığı kaldırır:
     1) Kalıcı önbellekten (localStorage) son doğrulanan canlı origin'i okur.
     2) Eski/önbellekteki herhangi bir `hdfilmcehennemi.<eski>` URL'sini anında
        güncel canlı origin'e yeniden yazar (bayat .nl önbelleği kırılmaz).
     3) Mevcut domain BTK engeli / zaman aşımı / yönlendirme verirse:
        - Topluluk listelerini (izlelan, patr0nq, Kekik, cine-pulse) paralel tarar
        - Liste bayatsa öncelikli TLD matrisini paralel yoklayıp gerçek HDFC
          sayfasını (<title> + imza doğrulamasıyla) canlı bulup kaydeder.
   ========================================================================== */

const LS_KEY = 'cp_hdfc_live_origin_v1';
const DEFAULT_HDFC_ORIGIN = 'https://www.hdfilmcehennemi.is';
const VERIFY_TTL_MS = 6 * 60 * 60 * 1000; // 6 saat
const FAIL_COOLDOWN_MS = 60 * 1000; // 1 dk

export const HDFC_HOST_RE = /(^|\.)hdfilmcehennemi\.[a-z]{2,8}$/i;
export const HDFC_URL_RE = /https?:\/\/(?:www\.)?hdfilmcehennemi\.[a-z]{2,8}/i;

const COMMUNITY_FEEDS = [
  'https://cdn.izlelan.com/domains.json',
  'https://raw.githubusercontent.com/patr0nq/veriler/main/siteurl.txt',
  'https://raw.githubusercontent.com/keyiflerolsun/Kekik-cloudstream/master/HDFilmCehennemi/src/main/kotlin/com/keyiflerolsun/HDFilmCehennemi.kt',
  'https://raw.githubusercontent.com/caca1403/cine-pulse/main/public/alanlar.json',
];

const TLD_PRIORITY = [
  'is', 'ws', 'nl', 'lol', 'pw', 'cx', 'life', 'to', 'cc', 'co', 'tv',
  'net', 'org', 'com', 'dev', 'pro', 'vip', 'fun', 'one', 'top',
  'live', 'club', 'site', 'online', 'xyz', 'io', 'me', 'sh', 'gg',
  'la', 'biz', 'info',
];

let memOrigin = '';
let memVerifiedAt = 0;
let lastDiscoverFailAt = 0;
let discoverInFlight = null;

const EXCLUDED_CLONE_HOSTS = new Set([
  'hdfilmcehennemi.land',
  'www.hdfilmcehennemi.land',
  'hdfilmcehennemi.vip',
  'www.hdfilmcehennemi.vip',
  'hdfilmcehennemi.net',
  'www.hdfilmcehennemi.net',
]);

function normalizeOrigin(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (!HDFC_HOST_RE.test(u.hostname)) return '';
    if (EXCLUDED_CLONE_HOSTS.has(u.hostname.toLowerCase())) return '';
    const host = u.hostname.startsWith('www.') ? u.hostname : `www.${u.hostname}`;
    return `https://${host}`;
  } catch (_) {
    return '';
  }
}

function readStored() {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const origin = normalizeOrigin(parsed?.origin);
    if (!origin) return null;
    return {
      origin,
      verifiedAt: Number(parsed?.verifiedAt) || 0,
      source: String(parsed?.source || ''),
    };
  } catch (_) {
    return null;
  }
}

function writeStored(origin, source = 'auto') {
  const norm = normalizeOrigin(origin);
  if (!norm) return '';
  memOrigin = norm;
  memVerifiedAt = Date.now();
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LS_KEY, JSON.stringify({
        origin: norm,
        verifiedAt: memVerifiedAt,
        source,
      }));
    }
  } catch (_) {}
  return norm;
}

export function isHdfcUrl(urlOrHost) {
  const s = String(urlOrHost || '').trim();
  if (!s) return false;
  if (HDFC_URL_RE.test(s)) return true;
  return HDFC_HOST_RE.test(s.replace(/^www\./i, ''));
}

export function getHdfcLiveOrigin() {
  if (memOrigin) return memOrigin;
  const stored = readStored();
  if (stored?.origin) {
    memOrigin = stored.origin;
    memVerifiedAt = stored.verifiedAt;
    return memOrigin;
  }
  return DEFAULT_HDFC_ORIGIN;
}

export function getHdfcLiveHost() {
  try {
    return new URL(getHdfcLiveOrigin()).hostname.replace(/^www\./i, '');
  } catch (_) {
    return 'hdfilmcehennemi.ws';
  }
}

export function reportHdfcLiveOrigin(urlOrOrigin, source = 'live-nav') {
  return writeStored(urlOrOrigin, source);
}

/**
 * Eski/önbellekteki bir `hdfilmcehennemi.<eski>` URL'sini aktif canlı origin'e
 * yeniden yazar (örn. `.nl/dizi/...` → `.ws/dizi/...`).
 */
export function rewriteHdfcUrl(rawUrl, targetOrigin = '') {
  const s = String(rawUrl || '').trim();
  if (!s || !/^https?:\/\//i.test(s)) return s;
  try {
    const u = new URL(s);
    if (!HDFC_HOST_RE.test(u.hostname)) return s;
    const live = normalizeOrigin(targetOrigin) || getHdfcLiveOrigin();
    if (!live) return s;
    const liveUrl = new URL(live);
    u.protocol = liveUrl.protocol;
    u.hostname = liveUrl.hostname;
    u.port = '';
    return u.toString();
  } catch (_) {
    return s;
  }
}

function isRealHdfcHtml(html) {
  const txt = String(html || '');
  if (txt.length < 1500) return false;
  if (/just a moment|bir dakika|attention required|erişime engellenmiştir|5651 sayılı|btk\.gov\.tr/i.test(txt)) {
    return false;
  }
  // WordPress (.land) ve Laravel (.vip / hdfvip_session) klonlarini kesin olarak reddet — gercek HDFC ozel CMS kullanir
  if (/wp-content\/|wp-includes\/|wp-json|hdfvip_session|name=["']csrf-token["']/i.test(txt)) return false;
  const titleMatch = txt.match(/<title[^>]*>([^<]+)<\/title>/i);
  const title = titleMatch ? titleMatch[1] : '';
  return /hdfilmcehennemi/i.test(title) && (/images\/(?:list|thumb)\/poster\//i.test(txt) || /\/dizi\/[^"']+-izle/i.test(txt));
}

async function probeSingleOrigin(origin, fetchFn, timeoutMs = 4500) {
  const norm = normalizeOrigin(origin);
  if (!norm) return null;
  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const tm = ac ? setTimeout(() => { try { ac.abort(); } catch (_) {} }, timeoutMs) : null;
  try {
    const res = await fetchFn(`${norm}/`, {
      method: 'GET',
      redirect: 'follow',
      signal: ac?.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'tr-TR,tr;q=0.9',
      },
    });
    const finalNorm = normalizeOrigin(res?.url || norm) || norm;
    if (!res) return null;
    if (res.status >= 200 && res.status < 400) {
      const html = await res.text().catch(() => '');
      if (isRealHdfcHtml(html)) {
        return { origin: finalNorm, status: res.status, verified: true };
      }
    } else if (res.status === 403 || res.status === 503) {
      // Cloudflare challenge (cf-mitigated / Just a moment) domainin BTK engelli degil, CANLI oldugunu kanitlar;
      // WebView/Chromium oturumu bu challenge'i gecer — sahte klonlara (.vip/.land) dusme!
      const cfMit = String(res.headers?.get?.('cf-mitigated') || '');
      const html = await res.text().catch(() => '');
      if (/challenge/i.test(cfMit) || /just a moment|cf-browser-verification|challenge-platform/i.test(html)) {
        return { origin: finalNorm, status: res.status, verified: true, cfProtected: true };
      }
    }
    return null;
  } catch (_) {
    return null;
  } finally {
    if (tm) clearTimeout(tm);
  }
}

async function fetchCommunityCandidates(fetchFn) {
  const found = [];
  const seen = new Set();
  await Promise.allSettled(COMMUNITY_FEEDS.map(async (feedUrl) => {
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tm = ac ? setTimeout(() => { try { ac.abort(); } catch (_) {} }, 3500) : null;
    try {
      const r = await fetchFn(feedUrl, { signal: ac?.signal });
      if (!r || !r.ok) return;
      const txt = await r.text();
      const matches = txt.match(/https?:\/\/(?:www\.)?hdfilmcehennemi\.[a-z]{2,8}/gi) || [];
      for (const m of matches) {
        const norm = normalizeOrigin(m);
        if (norm && !seen.has(norm)) {
          seen.add(norm);
          found.push(norm);
        }
      }
    } catch (_) {
    } finally {
      if (tm) clearTimeout(tm);
    }
  }));
  return found;
}

/**
 * Canlı HDFilmCehennemi alan adını otomatik bulur ve kalıcı olarak kaydeder.
 * Electron masaüstünde ana süreçteki keşfi de (varsa) kullanır.
 */
export async function discoverLiveHdfcOrigin(opts = {}) {
  const force = Boolean(opts.force);
  const current = normalizeOrigin(opts.startOrigin) || getHdfcLiveOrigin();
  const now = Date.now();

  if (!force && memOrigin && memVerifiedAt > 0 && (now - memVerifiedAt) < VERIFY_TTL_MS) {
    return { ok: true, origin: memOrigin, cached: true };
  }
  if (!force && lastDiscoverFailAt > 0 && (now - lastDiscoverFailAt) < FAIL_COOLDOWN_MS) {
    return { ok: false, origin: current, cooldown: true };
  }
  if (discoverInFlight) return discoverInFlight;

  discoverInFlight = (async () => {
    const win = opts.win || (typeof window !== 'undefined' ? window : null);

    // 0) Electron masaüstünde ana süreç (Node + Chromium) keşfini tercih et (CORS yok)
    if (!opts.skipDesktopBridge && win?.CinePulseDesktop?.resolveHdfcDomain) {
      try {
        const res = await win.CinePulseDesktop.resolveHdfcDomain({ force, startOrigin: current });
        if (res?.ok && res.origin) {
          const saved = writeStored(res.origin, res.source || 'desktop');
          return { ok: true, origin: saved, source: res.source || 'desktop' };
        }
      } catch (_) {}
    }

    const fetchFn = opts.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);
    if (!fetchFn) {
      return { ok: false, origin: current, error: 'no-fetch' };
    }

    // 1) Önce mevcut kayıtlı/varsayılan origin'i canlı doğrula
    const curProbe = await probeSingleOrigin(current, fetchFn, 4000);
    if (curProbe?.verified) {
      const saved = writeStored(curProbe.origin, curProbe.origin === current ? 'current-verified' : 'redirect');
      return { ok: true, origin: saved, source: curProbe.origin === current ? 'current-verified' : 'redirect' };
    }

    // 2) Topluluk listelerinden aday çek + öncelikli TLD matrisini birleştir
    const community = await fetchCommunityCandidates(fetchFn);
    const seen = new Set([current]);
    const candidates = [];
    for (const c of community) {
      if (!seen.has(c)) {
        seen.add(c);
        candidates.push({ origin: c, source: 'community' });
      }
    }
    for (const tld of TLD_PRIORITY) {
      const origin = `https://www.hdfilmcehennemi.${tld}`;
      if (!seen.has(origin)) {
        seen.add(origin);
        candidates.push({ origin, source: 'tld-scan' });
      }
    }

    // 3) 6'lı paralel gruplar halinde hızlı tara; ilk canlı doğrulanan kazanır
    const BATCH = 6;
    for (let i = 0; i < candidates.length; i += BATCH) {
      const slice = candidates.slice(i, i + BATCH);
      const results = await Promise.all(
        slice.map(async (item) => {
          const hit = await probeSingleOrigin(item.origin, fetchFn, 4000);
          return hit?.verified ? { origin: hit.origin, source: item.source } : null;
        })
      );
      const winner = results.find(Boolean);
      if (winner) {
        const saved = writeStored(winner.origin, winner.source);
        return { ok: true, origin: saved, source: winner.source };
      }
    }

    lastDiscoverFailAt = Date.now();
    return { ok: false, origin: current, error: 'not-found' };
  })().finally(() => {
    discoverInFlight = null;
  });

  return discoverInFlight;
}
