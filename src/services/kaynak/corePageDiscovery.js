/* ==========================================================================
   CinePulse — 6-Çekirdek Doğrudan Sayfa Keşfi (Arama Motoru Bağımsız)
   --------------------------------------------------------------------------
   Yandex / Bing / DDG yerine doğrudan canlı sitelerin kendi arama uçlarından
   (ve warm-browser adaylarından) kesin film / bölüm URL'lerini üretir:
     • HTTP-200 Çekirdekleri (paralel, <=3.2s):
         1) hdfilmizle.live   : POST /search/ (query=) JSON
         2) setfilmizle.ltd   : GET /wp-admin/admin-ajax.php?action=stf_live_search (IMDb-önce)
         3) hdfilmcehennemi.land : GET /wp-json/stmovie/search/?keyword= (IMDb-önce)
         4) roketdizi.life    : GET /arama-yap?s= (YALNIZ DİZİ)
     • Warm-Browser Adayları (CF/444 kapılı siteler, gömülü tarayıcıya akar):
         5) hdfilmcehennemi.nl (tv-root slug önbelleği + doğrudan slug)
         6) filmmakinesi.to (filmler)
   ========================================================================== */

import { alanAdaylari } from '../../providers/alanlar.js';
import { apiUrl } from '../altyapi/apiOrigin.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const DEFAULT_DISCOVERY_TIMEOUT_MS = 3200;
const PER_CORE_TIMEOUT_MS = 3000;
const STOPWORDS = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'on', 'at', 'to', 'for', 've', 'ile', 'bir']);

function entityCoz(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d) || 32))
    .replace(/&(ccedil|ouml|uuml|scedil|gbreve|Ouml|Uuml|Ccedil|Scedil|Gbreve|amp|quot|nbsp|#0?39|apos|lt|gt);?/g, (_, e) => ({
      ccedil: 'ç', ouml: 'ö', uuml: 'ü', scedil: 'ş', gbreve: 'ğ',
      Ouml: 'Ö', Uuml: 'Ü', Ccedil: 'Ç', Scedil: 'Ş', Gbreve: 'Ğ',
      amp: '&', quot: '"', nbsp: ' ', '#039': "'", '#39': "'", apos: "'", lt: '<', gt: '>',
    })[e] || '');
}

export function normBaslik(metin) {
  return entityCoz(metin)
    .toLowerCase()
    .replace(/\(\s*(?:19|20)\d{2}\s*\)/g, ' ')
    .replace(/\b(?:turkce|türkçe|dublaj|altyazi|altyazılı|altyazili|izle|full|hd|1080p|720p|4k|dual)\b/gi, ' ')
    .replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i').replace(/İ/g, 'i')
    .replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function slugUret(metin) {
  return normBaslik(metin).replace(/\s+/g, '-').replace(/^-+|-+$/g, '');
}

function kelimeler(norm) {
  return String(norm || '')
    .split(' ')
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
}

function diceBenzerlik(aNorm, bNorm) {
  const a = new Set(kelimeler(aNorm));
  const b = new Set(kelimeler(bNorm));
  if (!a.size || !b.size) return 0;
  let kesisim = 0;
  for (const w of a) if (b.has(w)) kesisim += 1;
  return (2 * kesisim) / (a.size + b.size);
}

/**
 * Aday içerik başlığını (ve varsa yılını) hedef içerikle karşılaştırır.
 * Türkçe + orijinal başlıkları destekler; yanlış başlık eşleşmelerini (örn.
 * "Prisoners" -> "Prisoners of the Ghostland", "Bates Motel" -> "Psycho") eler.
 */
export function baslikEslesirMi(candidateTitle, { title = '', originalTitle = '', year = null, candidateYear = null } = {}) {
  const candNorm = normBaslik(candidateTitle);
  if (!candNorm) return false;

  const targetYear = Number(year) || null;
  const candY = Number(candidateYear) || null;
  if (targetYear && candY && Math.abs(targetYear - candY) > 2) {
    return false;
  }

  const hedefler = [...new Set([title, originalTitle].map(normBaslik).filter(Boolean))];
  if (!hedefler.length) return false;

  for (const h of hedefler) {
    if (candNorm === h) return true;
    const hWords = kelimeler(h);
    const cWords = kelimeler(candNorm);
    if (!hWords.length || !cWords.length) continue;
    // Tek/iki kelimelik başlıklarda alt-dizi eşleşmesi yalnızca uzunluk oranıyla kabul edilir
    const dice = diceBenzerlik(candNorm, h);
    if (dice >= 0.72) return true;
    if (hWords.length >= 2 && hWords.every((w) => cWords.includes(w)) && cWords.length <= hWords.length + 2) {
      return true;
    }
  }
  return false;
}

function yilCikar(deger) {
  const m = String(deger || '').match(/\b(19\d{2}|20\d{2})\b/);
  return m ? Number(m[1]) : null;
}

function withTimeoutSignal(parentSignal, ms) {
  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer = null;
  const onAbort = () => { try { ac?.abort(); } catch (_) {} };
  if (parentSignal) {
    if (parentSignal.aborted) onAbort();
    else parentSignal.addEventListener('abort', onAbort, { once: true });
  }
  if (ac && ms > 0) timer = setTimeout(onAbort, ms);
  return {
    signal: ac ? ac.signal : parentSignal || undefined,
    cleanup() {
      if (timer) clearTimeout(timer);
      if (parentSignal) parentSignal.removeEventListener('abort', onAbort);
    },
  };
}

async function httpMetinAl(url, { method = 'GET', headers = {}, body = undefined, referer = '', timeoutMs = PER_CORE_TIMEOUT_MS, fetchImpl = null, signal = null } = {}) {
  if (signal?.aborted) return '';
  const mergedHeaders = { 'User-Agent': UA, ...headers };
  if (referer && !mergedHeaders.Referer) mergedHeaders.Referer = referer;

  // Test enjeksiyonu varsa doğrudan kullan
  if (typeof fetchImpl === 'function') {
    const t = withTimeoutSignal(signal, timeoutMs);
    try {
      const r = await fetchImpl(url, { method, headers: mergedHeaders, ...(body !== undefined ? { body } : {}), signal: t.signal });
      if (!r || !r.ok) return '';
      return await r.text();
    } catch (_) {
      return '';
    } finally {
      t.cleanup();
    }
  }

  // Electron masaüstü: Chromium ağı CORS'suz ve TLS uyumlu
  if (typeof window !== 'undefined' && window.CinePulseDesktop?.isDesktop === true && typeof window.CinePulseDesktop.netFetch === 'function') {
    try {
      const r = await window.CinePulseDesktop.netFetch(url, { method, headers: mergedHeaders, body, timeoutMs });
      if (r && r.status >= 200 && r.status < 400) return String(r.text || '');
      return '';
    } catch (_) {
      return '';
    }
  }

  // Android Capacitor: doğrudan cihaz IP'si
  if (typeof window !== 'undefined' && window.Capacitor?.Plugins?.CapacitorHttp) {
    const cap = window.Capacitor.Plugins.CapacitorHttp;
    try {
      const req = {
        url,
        headers: mergedHeaders,
        responseType: 'text',
        connectTimeout: Math.min(4000, timeoutMs),
        readTimeout: timeoutMs,
      };
      const r = method === 'POST'
        ? await cap.post({ ...req, data: body || '' })
        : await cap.get(req);
      if (r && r.status >= 200 && r.status < 400) {
        return typeof r.data === 'string' ? r.data : JSON.stringify(r.data || '');
      }
      return '';
    } catch (_) {
      return '';
    }
  }

  // Web tarayıcısı → /api/proxy, Node → doğrudan fetch
  const fn = typeof fetch === 'function' ? fetch : null;
  if (!fn) return '';
  const t = withTimeoutSignal(signal, timeoutMs);
  try {
    let target = url;
    let reqOpts = { method, headers: mergedHeaders, ...(body !== undefined ? { body } : {}), signal: t.signal };
    if (typeof window !== 'undefined') {
      const proxyPath = `/api/proxy?url=${encodeURIComponent(url)}${referer ? `&ref=${encodeURIComponent(referer)}` : ''}&headers=${encodeURIComponent(JSON.stringify(mergedHeaders))}`;
      target = apiUrl(proxyPath);
      reqOpts = {
        method,
        ...(mergedHeaders['Content-Type'] ? { headers: { 'Content-Type': mergedHeaders['Content-Type'] } } : {}),
        ...(body !== undefined ? { body } : {}),
        signal: t.signal,
      };
    }
    const r = await fn(target, reqOpts);
    if (!r || !r.ok) return '';
    return await r.text();
  } catch (_) {
    return '';
  } finally {
    t.cleanup();
  }
}

async function httpJsonAl(url, opts = {}) {
  const txt = await httpMetinAl(url, opts);
  if (!txt) return null;
  try { return JSON.parse(txt); } catch (_) { return null; }
}

function sorguAdaylari({ imdbId = '', title = '', originalTitle = '' }) {
  const list = [];
  const push = (v, isImdb = false) => {
    const s = String(v || '').trim();
    if (!s || list.some((x) => x.q.toLowerCase() === s.toLowerCase())) return;
    list.push({ q: s, isImdb });
  };
  if (/^tt\d{5,10}$/i.test(String(imdbId || '').trim())) push(String(imdbId).trim(), true);
  push(originalTitle, false);
  push(title, false);
  return list;
}

function guvenliOrigin(raw, fallback) {
  try {
    const u = new URL(String(raw || '').trim());
    return u.origin;
  } catch (_) {
    return fallback;
  }
}

function kokSec(kod, fallback, dislaRe = null) {
  try {
    for (const c of alanAdaylari(kod) || []) {
      const o = guvenliOrigin(c, '');
      if (o && (!dislaRe || !dislaRe.test(o))) return o;
    }
  } catch (_) {}
  return fallback;
}

async function hdfilmizleLiveKesfet(ctx, opts) {
  const kok = 'https://www.hdfilmizle.live';
  const sorgular = sorguAdaylari(ctx).filter((x) => !x.isImdb).slice(0, 2);
  const s = Math.max(1, Number(ctx.season) || 1);
  const e = Math.max(1, Number(ctx.episode) || 1);
  const isTv = ctx.type === 'tv';

  for (const { q } of sorgular) {
    if (opts.signal?.aborted) return [];
    const data = await httpJsonAl(`${kok}/search/`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Requested-With': 'XMLHttpRequest',
        Origin: kok,
      },
      body: `query=${encodeURIComponent(q)}`,
      referer: `${kok}/`,
      timeoutMs: opts.timeoutMs,
      fetchImpl: opts.fetchImpl,
      signal: opts.signal,
    });
    const items = Array.isArray(data) ? data : (Array.isArray(data?.results) ? data.results : []);
    if (!items.length) continue;

    for (const item of items) {
      const itemType = String(item?.type || '').toLowerCase();
      const turUygun = isTv ? (itemType === 'dizi' || itemType === 'tv' || itemType === 'series') : (itemType === 'film' || itemType === 'movie' || !itemType);
      if (!turUygun || !item?.slug) continue;

      const candTitle = String(item.name || item.title || '').trim();
      const candYear = yilCikar(item.year);
      if (!baslikEslesirMi(candTitle, { title: ctx.title, originalTitle: ctx.originalTitle, year: ctx.year, candidateYear: candYear })) {
        continue;
      }

      const cleanSlug = String(item.slug).replace(/^\/+|\/+$/g, '').replace(/^dizi\//, '');
      const url = isTv ? `${kok}/dizi/${cleanSlug}/sezon-${s}/bolum-${e}/` : `${kok}/${cleanSlug}/`;
      const dubHint = /dual|dublaj/i.test(String(item.lang || ''));
      return [{ url, host: 'hdfilmizle.live', core: 'hdfilmizle-live', skor: dubHint ? 99 : 94, title: candTitle, dublajHint: dubHint }];
    }
  }
  return [];
}

async function setfilmizleKesfet(ctx, opts) {
  const kok = kokSec('Potassium', 'https://www.setfilmizle.ltd');
  const host = new URL(kok).hostname.replace(/^www\./, '');
  const sorgular = sorguAdaylari(ctx).slice(0, 3);
  const s = Math.max(1, Number(ctx.season) || 1);
  const e = Math.max(1, Number(ctx.episode) || 1);
  const isTv = ctx.type === 'tv';
  const hedefTur = isTv ? '/dizi/' : '/film/';

  let secilen = null;
  for (const { q, isImdb } of sorgular) {
    if (opts.signal?.aborted) return [];
    const data = await httpJsonAl(`${kok}/wp-admin/admin-ajax.php?action=stf_live_search&keyword=${encodeURIComponent(q)}`, {
      referer: `${kok}/`,
      timeoutMs: Math.min(2200, opts.timeoutMs),
      fetchImpl: opts.fetchImpl,
      signal: opts.signal,
    });
    if (!data || typeof data !== 'object' || data.error) continue;

    for (const item of Object.values(data)) {
      const u = String(item?.url || '').trim();
      if (!u.includes(hedefTur)) continue;
      const candTitle = String(item?.title || '').trim();
      const candYear = yilCikar(item?.extra?.date);
      if (!isImdb && !baslikEslesirMi(candTitle, { title: ctx.title, originalTitle: ctx.originalTitle, year: ctx.year, candidateYear: candYear })) {
        continue;
      }
      if (isImdb && ctx.year && candYear && Math.abs(ctx.year - candYear) > 2) continue;
      const dil = String(item?.extra?.dil || '');
      secilen = { url: u, title: candTitle, dublajHint: /dublaj|dual/i.test(dil) };
      break;
    }
    if (secilen) break;
  }

  if (!secilen) return [];
  if (!isTv) {
    return [{ url: secilen.url, host, core: 'Potassium', skor: secilen.dublajHint ? 98 : 93, title: secilen.title, dublajHint: secilen.dublajHint }];
  }

  // Dizi: bölüm linkini dizi sayfasından çıkar, bulamazsan deterministic /bolum/ yedeği ver
  const diziHtml = await httpMetinAl(secilen.url, {
    referer: `${kok}/`,
    timeoutMs: Math.min(1800, opts.timeoutMs),
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });
  if (diziHtml) {
    const absRe = new RegExp(`href=["'](https?://[^"']*/bolum/[^"']*-${s}-sezon-${e}-bolum[^"']*)["']`, 'i');
    const relRe = new RegExp(`href=["'](/bolum/[^"']*-${s}-sezon-${e}-bolum[^"']*)["']`, 'i');
    const matchUrl = diziHtml.match(absRe)?.[1] || (diziHtml.match(relRe)?.[1] ? `${kok}${diziHtml.match(relRe)[1]}` : '');
    if (matchUrl) {
      return [{ url: matchUrl, host, core: 'Potassium', skor: 98, title: secilen.title, dublajHint: secilen.dublajHint }];
    }
  }
  const diziSlug = secilen.url.replace(/\/+$/, '').split('/').pop() || '';
  const out = [];
  if (diziSlug) {
    out.push({ url: `${kok}/bolum/${diziSlug}-${s}-sezon-${e}-bolum/`, host, core: 'Potassium', skor: 91, title: secilen.title, dublajHint: secilen.dublajHint });
  }
  out.push({ url: secilen.url, host, core: 'Potassium', skor: 40, title: secilen.title, dublajHint: secilen.dublajHint });
  return out;
}

async function hdfilmcehennemiLandKesfet(ctx, opts) {
  const kok = kokSec('Vanadium', 'https://www.hdfilmcehennemi.land', /hdfilmcehennemi\.nl/i);
  const host = new URL(kok).hostname.replace(/^www\./, '');
  const sorgular = sorguAdaylari(ctx).slice(0, 3);
  const s = Math.max(1, Number(ctx.season) || 1);
  const e = Math.max(1, Number(ctx.episode) || 1);
  const isTv = ctx.type === 'tv';
  const hedefTur = isTv ? '/dizi/' : '/film/';

  let secilen = null;
  for (const { q, isImdb } of sorgular) {
    if (opts.signal?.aborted) return [];
    const data = await httpJsonAl(`${kok}/wp-json/stmovie/search/?keyword=${encodeURIComponent(q)}`, {
      referer: `${kok}/`,
      timeoutMs: Math.min(2200, opts.timeoutMs),
      fetchImpl: opts.fetchImpl,
      signal: opts.signal,
    });
    if (!data || typeof data !== 'object' || data.error) continue;

    for (const item of Object.values(data)) {
      const u = String(item?.url || '').trim();
      if (!u.includes(hedefTur)) continue;
      const candTitle = String(item?.title || '').trim();
      const candYear = yilCikar(item?.extra?.date);
      if (!isImdb && !baslikEslesirMi(candTitle, { title: ctx.title, originalTitle: ctx.originalTitle, year: ctx.year, candidateYear: candYear })) {
        continue;
      }
      secilen = { url: u, title: candTitle };
      break;
    }
    if (secilen) break;
  }

  if (!secilen) return [];
  if (!isTv) {
    return [{ url: secilen.url, host, core: 'Vanadium', skor: 95, title: secilen.title, dublajHint: true }];
  }

  const diziHtml = await httpMetinAl(secilen.url, {
    referer: `${kok}/`,
    timeoutMs: Math.min(1800, opts.timeoutMs),
    fetchImpl: opts.fetchImpl,
    signal: opts.signal,
  });
  if (diziHtml) {
    const absRe = new RegExp(`href=["'](https?://[^"']*/bolum/[^"']*-${s}-sezon-${e}-bolum[^"']*)["']`, 'i');
    const relRe = new RegExp(`href=["'](/bolum/[^"']*-${s}-sezon-${e}-bolum[^"']*)["']`, 'i');
    const matchUrl = diziHtml.match(absRe)?.[1] || (diziHtml.match(relRe)?.[1] ? `${kok}${diziHtml.match(relRe)[1]}` : '');
    if (matchUrl) {
      return [{ url: matchUrl, host, core: 'Vanadium', skor: 96, title: secilen.title, dublajHint: true }];
    }
  }
  const diziSlug = secilen.url.replace(/\/+$/, '').split('/').pop() || '';
  return [
    ...(diziSlug ? [{ url: `${kok}/bolum/${diziSlug}-${s}-sezon-${e}-bolum/`, host, core: 'Vanadium', skor: 89, title: secilen.title }] : []),
    { url: secilen.url, host, core: 'Vanadium', skor: 40, title: secilen.title },
  ];
}

async function roketdiziKesfet(ctx, opts) {
  if (ctx.type !== 'tv') return [];
  const kok = kokSec('Flash', 'https://roketdizi.life');
  const host = new URL(kok).hostname.replace(/^www\./, '');
  const sorgular = sorguAdaylari(ctx).filter((x) => !x.isImdb).slice(0, 2);
  const s = Math.max(1, Number(ctx.season) || 1);
  const e = Math.max(1, Number(ctx.episode) || 1);

  for (const { q } of sorgular) {
    if (opts.signal?.aborted) return [];
    const html = await httpMetinAl(`${kok}/arama-yap?s=${encodeURIComponent(q)}`, {
      referer: `${kok}/`,
      timeoutMs: opts.timeoutMs,
      fetchImpl: opts.fetchImpl,
      signal: opts.signal,
    });
    if (!html) continue;

    for (const m of html.matchAll(/<a\b([^>]*href=["']([^"']*\/dizi\/[^"']+)["'][^>]*)>([\s\S]*?)<\/a>/gi)) {
      const attrs = m[1] || '';
      const href = String(m[2] || '').trim();
      const body = m[3] || '';
      if (!href || /\/dizi-izle\/?$/i.test(href)) continue;

      const aria = entityCoz((attrs.match(/aria-label=["']([^"']+)["']/i) || [])[1] || '');
      const text = entityCoz(body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
      const rawLabel = aria ? aria.split(',')[0].trim() : text;
      const candYear = yilCikar(aria || body);

      if (!baslikEslesirMi(rawLabel, { title: ctx.title, originalTitle: ctx.originalTitle, year: ctx.year, candidateYear: candYear })) {
        continue;
      }

      const fullRoot = href.startsWith('http') ? href.replace(/\/+$/, '') : `${kok}${href.startsWith('/') ? '' : '/'}${href}`.replace(/\/+$/, '');
      const dubHint = /dublaj/i.test(`${body} ${attrs}`);
      // Roketdizi bölüm URL'lerinde "-c10" vb. sonek olabilir (ör. /dizi/fargo/sezon-1/bolum-1-c10)
      let epUrl = '';
      const epRe = new RegExp(`href=["']([^"']*\\/sezon-${s}\\/bolum-${e}(?:-[^"'/?#]+)?/?)["']`, 'i');
      const diziHtml = await httpMetinAl(fullRoot, {
        referer: `${kok}/`,
        timeoutMs: Math.min(1800, opts.timeoutMs),
        fetchImpl: opts.fetchImpl,
        signal: opts.signal,
      });
      if (diziHtml) {
        let epPath = diziHtml.match(epRe)?.[1] || '';
        if (!epPath && s > 1) {
          const sRe = new RegExp(`href=["']([^"']*\\/sezon-${s}(?:-[^"'/?#]+)?/?)["']`, 'i');
          const sPath = diziHtml.match(sRe)?.[1] || '';
          if (sPath) {
            const sFull = sPath.startsWith('http') ? sPath : `${kok}${sPath.startsWith('/') ? '' : '/'}${sPath}`;
            const sHtml = await httpMetinAl(sFull, {
              referer: fullRoot,
              timeoutMs: Math.min(1500, opts.timeoutMs),
              fetchImpl: opts.fetchImpl,
              signal: opts.signal,
            });
            if (sHtml) epPath = sHtml.match(epRe)?.[1] || '';
          }
        }
        if (epPath) {
          epUrl = epPath.startsWith('http') ? epPath : `${kok}${epPath.startsWith('/') ? '' : '/'}${epPath}`;
        }
      }
      if (!epUrl) epUrl = `${fullRoot}/sezon-${s}/bolum-${e}`;
      return [
        { url: epUrl, host, core: 'Flash', skor: 96, title: rawLabel, dublajHint: dubHint },
      ];
    }
  }
  return [];
}

/**
 * CF/444 nedeniyle doğrudan HTTP aramasına kapalı siteler için warm-browser
 * adayları (gömülü tarayıcı session çerezleri + TV kök önbelleği ile çözülür).
 */
export function warmBrowserAdaylari({
  title = '',
  originalTitle = '',
  type = 'movie',
  season = 1,
  episode = 1,
  cachedTvRoots = [],
} = {}) {
  const isTv = type === 'tv' || type === 'series';
  const s = Math.max(1, Number(season) || 1);
  const e = Math.max(1, Number(episode) || 1);
  const slug = slugUret(originalTitle || title) || slugUret(title);
  if (!slug && (!Array.isArray(cachedTvRoots) || !cachedTvRoots.length)) return [];

  const out = [];
  const seen = new Set();
  const ekle = (item) => {
    if (!item?.url || seen.has(item.url)) return;
    seen.add(item.url);
    out.push(item);
  };

  if (isTv) {
    for (const root of (Array.isArray(cachedTvRoots) ? cachedTvRoots : [])) {
      const rUrl = String(root?.url || root || '').trim().replace(/\/+$/, '');
      if (!/^https?:\/\//i.test(rUrl)) continue;
      let host = '';
      try { host = new URL(rUrl).hostname.toLowerCase().replace(/^www\./, ''); } catch (_) { continue; }
      if (/\/sezon-\d+\/bolum-\d+/i.test(rUrl)) {
        ekle({ url: rUrl, host, core: 'warm-cache', skor: 97 });
      } else {
        ekle({ url: `${rUrl}/sezon-${s}/bolum-${e}/`, host, core: 'warm-cache', skor: 95 });
        ekle({ url: rUrl, host, core: 'warm-cache', skor: 50 });
      }
    }
    if (slug) {
      ekle({ url: `https://www.hdfilmcehennemi.ws/dizi/${slug}/sezon-${s}/bolum-${e}/`, host: 'hdfilmcehennemi.ws', core: 'warm-nl', skor: 88 });
    }
    return out;
  }

  if (slug) {
    ekle({ url: `https://www.hdfilmcehennemi.ws/${slug}-izle/`, host: 'hdfilmcehennemi.ws', core: 'warm-nl', skor: 88 });
    ekle({ url: `https://filmmakinesi.to/film/${slug}-izle/`, host: 'filmmakinesi.to', core: 'warm-fmk', skor: 86 });
  }
  return out;
}

/**
 * Doğrulanmış 4 HTTP-200 çekirdeği paralel koşturur; her çekirdek biter bitmez
 * `onCandidate(aday)` geri çağrısını anında tetikler (producer-consumer akışı).
 */
export async function cekirdekSayfalariKesfet({
  title = '',
  originalTitle = '',
  year = null,
  imdbId = '',
  type = 'movie',
  season = 1,
  episode = 1,
  fetchImpl = null,
  signal = null,
  onCandidate = null,
  timeoutMs = DEFAULT_DISCOVERY_TIMEOUT_MS,
} = {}) {
  const normType = (type === 'tv' || type === 'series') ? 'tv' : 'movie';
  const ctx = {
    title: String(title || '').trim(),
    originalTitle: String(originalTitle || '').trim(),
    year: Number(year) || null,
    imdbId: String(imdbId || '').trim(),
    type: normType,
    season: Math.max(1, Number(season) || 1),
    episode: Math.max(1, Number(episode) || 1),
  };
  if (!ctx.title && !ctx.originalTitle && !/^tt\d{5,10}$/i.test(ctx.imdbId)) return [];

  const coreTimeout = Math.min(PER_CORE_TIMEOUT_MS, Math.max(500, Number(timeoutMs) || DEFAULT_DISCOVERY_TIMEOUT_MS));
  const t = withTimeoutSignal(signal, Math.max(500, Number(timeoutMs) || DEFAULT_DISCOVERY_TIMEOUT_MS));
  const opts = { timeoutMs: coreTimeout, fetchImpl, signal: t.signal };

  const sonuclar = [];
  const seenUrls = new Set();

  const yayinla = (liste) => {
    for (const item of (Array.isArray(liste) ? liste : [])) {
      if (!item?.url || seenUrls.has(item.url)) continue;
      seenUrls.add(item.url);
      sonuclar.push(item);
      if (typeof onCandidate === 'function') {
        try { onCandidate(item); } catch (_) {}
      }
    }
  };

  const gorevler = [
    hdfilmizleLiveKesfet(ctx, opts).then(yayinla).catch(() => {}),
    setfilmizleKesfet(ctx, opts).then(yayinla).catch(() => {}),
    hdfilmcehennemiLandKesfet(ctx, opts).then(yayinla).catch(() => {}),
    ...(normType === 'tv' ? [roketdiziKesfet(ctx, opts).then(yayinla).catch(() => {})] : []),
  ];

  try {
    await Promise.allSettled(gorevler);
  } finally {
    t.cleanup();
  }

  return sonuclar.sort((a, b) => (b.skor || 0) - (a.skor || 0));
}
