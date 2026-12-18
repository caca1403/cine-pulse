/* ==========================================================================
   CinePulse — Evrensel Domain-Bağımsız Türkçe Dublaj Motoru
   --------------------------------------------------------------------------
   Mevcut 46 çekirdeği SİLMEDEN, onların yanında çalışan ≤10 sn hızlı hat:
     1) Paylaşımlı önbelleğe (sharedApiUrl('/api/evrensel-cache')) bakar
        (movie:/tv: + dizi kök slug'ları için tv-root:{tmdbId}).
     2) Paralel olarak:
          • Germanium HTTP fast-path (ha.vixolity.com, film + dizi)
          • Doğrudan 4 HTTP-200 çekirdek keşfi (corePageDiscovery.js:
            hdfilmizle.live, setfilmizle.ltd, hdfilmcehennemi.land, roketdizi.life)
          • Warm-browser adayları (hdfilmcehennemi.nl, filmmakinesi.to)
     3) Bulunan her sayfa URL'si beklemeden streaming producer-consumer havuzuna
        akar ve genelCozucu.sniffStream (+ DUBLAJ_NUDGE_JS + buildEpisodeJumpJs)
        ile gerçek .m3u8/.mp4 + tam başlıklara çözülür.
     4) Yalnızca 2.8 sn içinde <3 aday geldiyse arama motoruna (searchPages) düşer.
     5) 4 farklı doğrulanmış kaynak bulununca veya 10 sn bütçede durur; çalışan
        sayfaları ve tv-root köklerini paylaşımlı önbelleğe yazar.
   ========================================================================== */

import { genelAkisCoz, evrenselSayfalariAra, evrenselHdfcCoz, evrenselHdfcOnAra } from '../../providers/genelCozucu.js';
import { oynatmaAdresi } from '../../providers/vekil.js';
import { alanAdaylari } from '../../providers/alanlar.js';
import { sharedApiUrl } from '../altyapi/apiOrigin.js';
import { cekirdekSayfalariKesfet, warmBrowserAdaylari } from './corePageDiscovery.js';
import { getHdfcLiveOrigin, getHdfcLiveHost, rewriteHdfcUrl, reportHdfcLiveOrigin } from './hdfcDomain.js';

const HEDEF_KAYNAK = 4;
const MAKS_ADAY_SAYFA = 12;
const SNIFF_TIMEOUT_DESKTOP_MS = 8500;
const SNIFF_TIMEOUT_ANDROID_MS = 9000;
const SEARCH_TIMEOUT_MS = 7500;
const FAST_LANE_DEADLINE_MS = 10_000;
const DISCOVERY_TIMEOUT_MS = 3200;
const SEARCH_FALLBACK_DELAY_MS = 2800;
const CACHE_READ_TIMEOUT_MS = 1500;
const YEREL_CACHE_TTL_MS = 30 * 60_000;
const yerelSayfaOnbellek = new Map(); // key -> { expiresAt, pages }

export function evrenselDublajAcikMi() {
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem('cp_evrensel_dublaj') === '0') {
      return false;
    }
  } catch (_) {}
  return true;
}

export function evrenselTarayiciVarMi(win) {
  const w = win || (typeof window !== 'undefined' ? window : null);
  if (!w) return false;
  if (w.CinePulseDesktop && typeof w.CinePulseDesktop.searchPages === 'function' && typeof w.CinePulseDesktop.sniffStream === 'function') {
    return true;
  }
  if (w.CinePulseWebView && typeof w.CinePulseWebView.sniffStream === 'function') {
    return true;
  }
  return false;
}

export function evrenselOnbellekAnahtari({ tmdbId, type, season, episode }) {
  const tur = type === 'tv' || type === 'series' ? 'tv' : 'movie';
  const id = String(tmdbId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!id) return '';
  if (tur === 'tv') {
    const s = Math.max(1, Number(season) || 1);
    const e = Math.max(1, Number(episode) || 1);
    return `tv:${id}:${s}:${e}`;
  }
  return `movie:${id}`;
}

export function evrenselKokAnahtari({ tmdbId, type }) {
  const tur = type === 'tv' || type === 'series' ? 'tv' : 'movie';
  const id = String(tmdbId || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
  if (!id || tur !== 'tv') return '';
  return `tv-root:${id}`;
}

export function evrenselDublajSorgusuOlustur({ title, originalTitle, type, season, episode }) {
  const ham = String(originalTitle || title || '').trim();
  if (!ham) return '';
  const temiz = ham.replace(/[:!?()[\]"']+/g, ' ').replace(/\s+/g, ' ').trim();
  const tur = type === 'tv' || type === 'series' ? 'tv' : 'movie';
  if (tur === 'tv') {
    const s = Math.max(1, Number(season) || 1);
    const e = Math.max(1, Number(episode) || 1);
    return `${temiz} ${s}. sezon ${e}. bölüm türkçe dublaj izle`;
  }
  return `${temiz} türkçe dublaj izle`;
}

/**
 * Dizi aramalarında bölüm sayfası yerine gelen dizi ana sayfalarını
 * (ör. `/dizi/bates-motel`) ayıklayıp gerçek bölüm sayfalarını öne alır.
 */
export function diziBolumSkoru(url, title, season, episode) {
  const s = Math.max(1, Number(season) || 1);
  const e = Math.max(1, Number(episode) || 1);
  const u = String(url || '').toLowerCase();
  const t = String(title || '').toLowerCase();
  const birlesik = `${u} ${t}`;
  const sPad = String(s).padStart(2, '0');
  const ePad = String(e).padStart(2, '0');

  const urlTam = new RegExp(
    `(?:sezon[-_./]?0?${s}[-_./]+bolum[-_./]?0?${e}|0?${s}[-_.]?sezon[-_.]?0?${e}[-_.]?bolum|s0?${s}e0?${e}|s${sPad}e${ePad})(?:[^0-9]|$)`,
    'i',
  ).test(u);
  if (urlTam) return 100;

  const baslikTam = new RegExp(
    `(?:${s}\\.?\\s*sezon\\s*${e}\\.?\\s*b[oö]l[uü]m|s0?${s}e0?${e})`,
    'i',
  ).test(t);
  if (baslikTam) return 80;

  // Başka bir sezon/bölüm sayfasıysa reddet
  if (/sezon[-_./]?\d+|bolum[-_./]?\d+|s\d{1,2}e\d{1,2}/i.test(birlesik)) return -10;
  // Bölüm bilgisi hiç yoksa dizi ana sayfasıdır (video yok)
  return 0;
}

async function paylasimliOnbellekOku(key, fetchImpl) {
  if (!key) return [];
  const yerel = yerelSayfaOnbellek.get(key);
  if (yerel && yerel.expiresAt > Date.now() && Array.isArray(yerel.pages) && yerel.pages.length) {
    return yerel.pages;
  }
  const fn = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!fn) return [];
  try {
    const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = ac ? setTimeout(() => ac.abort(), CACHE_READ_TIMEOUT_MS) : null;
    try {
      const url = sharedApiUrl(`/api/evrensel-cache?key=${encodeURIComponent(key)}`);
      const r = await fn(url, { method: 'GET', ...(ac ? { signal: ac.signal } : {}) });
      if (!r || !r.ok) return [];
      const j = await r.json();
      const pages = Array.isArray(j?.pages) ? j.pages.filter((p) => p && typeof p.url === 'string') : [];
      if (pages.length) {
        yerelSayfaOnbellek.set(key, { expiresAt: Date.now() + YEREL_CACHE_TTL_MS, pages });
      }
      return pages;
    } finally {
      if (t) clearTimeout(t);
    }
  } catch (_) {
    return [];
  }
}

function paylasimliOnbellekYaz(key, pages, fetchImpl) {
  if (!key || !Array.isArray(pages) || !pages.length) return;
  yerelSayfaOnbellek.set(key, { expiresAt: Date.now() + YEREL_CACHE_TTL_MS, pages });
  const fn = fetchImpl || (typeof fetch === 'function' ? fetch : null);
  if (!fn) return;
  try {
    const url = sharedApiUrl('/api/evrensel-cache');
    fn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key, pages: pages.slice(0, 8) }),
    }).catch(() => {});
  } catch (_) {}
}

function diziKokCikar(pageUrl) {
  try {
    const u = new URL(String(pageUrl || '').trim());
    const m = u.pathname.match(/^(\/dizi\/[^/]+)/i);
    if (!m) return '';
    return `${u.origin}${m[1]}/`;
  } catch (_) {
    return '';
  }
}

export function evrenselOnbellekTemizle() {
  yerelSayfaOnbellek.clear();
}

export function baslikSlug(metin) {
  return String(metin || '')
    .toLowerCase()
    .replace(/ç/g, 'c').replace(/ğ/g, 'g').replace(/ı/g, 'i')
    .replace(/ö/g, 'o').replace(/ş/g, 's').replace(/ü/g, 'u')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * Arama motoru geçici rate-limit/captcha yaşarsa sıfır sonuç kalmaması için
 * en yüksek canlı başarı oranlı sitelerin doğrudan bölüm/film slug yedekleri.
 */
export function dogrudanYedekAdaylar({ title, originalTitle, type, season, episode }) {
  const slug = baslikSlug(originalTitle || title);
  if (!slug) return [];
  const isTv = type === 'tv' || type === 'series';
  if (isTv) {
    const s = Math.max(1, Number(season) || 1);
    const e = Math.max(1, Number(episode) || 1);
    return [
      { url: `https://www.setfilmizle.ltd/bolum/${slug}-${s}-sezon-${e}-bolum/`, host: 'setfilmizle.ltd', skor: 95 },
      { url: `https://www.hdfilmizle.live/dizi/${slug}/sezon-${s}/bolum-${e}/`, host: 'hdfilmizle.live', skor: 95 },
      { url: `${getHdfcLiveOrigin()}/dizi/${slug}/sezon-${s}/bolum-${e}/`, host: getHdfcLiveHost(), skor: 95 },
      { url: `https://roketdizi.life/dizi/${slug}/sezon-${s}/bolum-${e}`, host: 'roketdizi.life', skor: 92 },
    ];
  }
  return [
    { url: `https://www.setfilmizle.ltd/film/${slug}-izle/`, host: 'setfilmizle.ltd', skor: 90 },
    { url: `${getHdfcLiveOrigin()}/${slug}-izle/`, host: getHdfcLiveHost(), skor: 90 },
    { url: `https://www.fullhdfilmizlesene.now/film/${slug}-izle`, host: 'fullhdfilmizlesene.now', skor: 90 },
    { url: `https://filmmakinesi.to/film/${slug}-izle/`, host: 'filmmakinesi.to', skor: 90 },
  ];
}

/**
 * Germanium (ha.vixolity.com) hızlı Çift Ses Türkçe Dublaj HLS yolu:
 * Filmde /vs/{imdbId}, dizide /vs/{imdbId}/s{s}/e{ePad} (~0.4 sn).
 */
async function vixolityHizliFilm(imdbId, fetchFn, signal, { isTv = false, season = 1, episode = 1 } = {}) {
  const id = String(imdbId || '').trim();
  if (!/^tt\d{5,10}$/i.test(id) || !fetchFn) return null;

  let kok = 'https://ha.vixolity.com';
  try {
    const aday = (alanAdaylari('Germanium') || [])[0];
    if (aday) kok = String(aday).replace(/\/+$/, '');
  } catch (_) {}

  const s = Math.max(1, Number(season) || 1);
  const e = Math.max(1, Number(episode) || 1);
  const ePad = String(e).padStart(2, '0');
  const u = isTv ? `${kok}/vs/${id}/s${s}/e${ePad}` : `${kok}/vs/${id}`;

  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const onAbort = () => { try { ac?.abort(); } catch (_) {} };
  if (signal) {
    if (signal.aborted) return null;
    signal.addEventListener('abort', onAbort, { once: true });
  }
  const t = ac ? setTimeout(onAbort, 3500) : null;
  try {
    const r = await fetchFn(u, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
        Referer: `${kok}/`,
      },
      signal: ac?.signal || signal || undefined,
    });
    if (!r || !r.ok) return null;
    const txt = await r.text();
    if (!txt.includes('#EXTM3U')) return null;
    if (!/TYPE=AUDIO.*?(LANGUAGE="(tr|tur)"|NAME="[^"]*T[uü]rk)/i.test(txt)) return null;
    return {
      streamUrl: u,
      format: 'm3u8',
      headers: { Referer: `${kok}/`, Origin: kok },
      ciftDil: true,
    };
  } catch (_) {
    return null;
  } finally {
    if (t) clearTimeout(t);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

/**
 * Domain-bağımsız Türkçe Dublaj taraması (≤10 sn streaming producer-consumer).
 * Bulunan her doğrulanmış kaynağı anında `onFound([stream])` ile akıtır ve
 * sonunda tüm bulunanların listesini döner.
 */
export async function evrenselDublajTara({
  tmdbId = '',
  imdbId = '',
  type = 'movie',
  title = '',
  originalTitle = '',
  year = null,
  season = 1,
  episode = 1,
  isPrewarm = false,
  signal = null,
  onFound = null,
  maxStreams = HEDEF_KAYNAK,
  onlyHdfcNl = false,
  companionSitesMode = false,
  deps = {},
} = {}) {
  if (signal?.aborted) return [];
  if (!evrenselDublajAcikMi()) return [];

  const searchFn = deps.searchPages || evrenselSayfalariAra;
  const sniffFn = deps.sniffStream || genelAkisCoz;
  const hdfcFn = deps.resolveHdfcNl || evrenselHdfcCoz;
  const fetchFn = deps.fetchImpl || (typeof fetch === 'function' ? fetch : null);
  const win = deps.win || (typeof window !== 'undefined' ? window : null);
  const hasHdfcResolver = Boolean(!deps.skipHdfc && (deps.resolveHdfcNl || win?.CinePulseDesktop?.resolveHdfcNl || win?.CinePulseWebView?.sniffStream));
  const hdfcOnlyMode = Boolean(onlyHdfcNl || deps.onlyHdfcNl);

  if (!deps.searchPages && !deps.resolveHdfcNl && !evrenselTarayiciVarMi(win)) {
    return [];
  }

  const isTv = type === 'tv' || type === 'series';
  const key = evrenselOnbellekAnahtari({ tmdbId, type, season, episode });
  const rootKey = evrenselKokAnahtari({ tmdbId, type });
  const sorgu = evrenselDublajSorgusuOlustur({ title, originalTitle, type, season, episode });
  if (!sorgu) return [];
  const searchQueries = [...new Set([originalTitle, title, imdbId].map((v) => String(v || '').trim()).filter(Boolean))].slice(0, 3);

  const deadlineMs = Math.max(1000, Number(deps.deadlineMs) || FAST_LANE_DEADLINE_MS);
  const laneAc = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const onParentAbort = () => { try { laneAc?.abort(); } catch (_) {} };
  if (signal) {
    if (signal.aborted) return [];
    signal.addEventListener('abort', onParentAbort, { once: true });
  }
  const deadlineTimer = laneAc ? setTimeout(() => { try { laneAc.abort(); } catch (_) {} }, deadlineMs) : null;
  const laneSignal = laneAc ? laneAc.signal : signal;

  const bulunanlar = [];
  const calisanSayfalar = [];
  const seenUrls = new Set();
  let sira = 0;

  const isStopped = () => Boolean(laneSignal?.aborted || signal?.aborted || bulunanlar.length >= maxStreams);

  const yayinlaStream = ({ streamUrl, format = 'm3u8', headers = {}, ciftDilHint = false, pageUrl = '', host = '', forceNl = false }) => {
    if (!streamUrl || seenUrls.has(streamUrl) || (!forceNl && bulunanlar.length >= maxStreams)) return false;
    seenUrls.add(streamUrl);
    sira += 1;

    const isHls = format !== 'mp4';
    const ciftDil = Boolean(ciftDilHint || /dual|trdual|cift.?ses|çift.?ses/i.test(streamUrl));
    let sonUrl = streamUrl;
    try {
      const sarilmis = oynatmaAdresi(streamUrl, headers);
      if (sarilmis) sonUrl = sarilmis;
    } catch (_) {}

    // Arayüze çıkan alanlarda site adı/host asla yer almaz (sourceLabels.js)
    const streamObj = {
      id: `sp_evrensel_${sira}`,
      name: `Evrensel #${sira}`,
      label: `Evrensel #${sira} · Türkçe Dublaj`,
      source: 'Evrensel',
      provider: 'evrensel',
      url: sonUrl,
      streamUrl: sonUrl,
      src: sonUrl,
      rawUrl: streamUrl,
      format: format || 'm3u8',
      isHls,
      isDirectVideo: true,
      oncedenDogrulandi: true,
      headers,
      requestHeaders: headers,
      lang: 'tr',
      dublaj: true,
      isDub: true,
      ciftDil,
      quality: /1080|bluray/i.test(streamUrl) ? '1080p' : 'HD',
      direct: true,
    };
    bulunanlar.push(streamObj);
    if (pageUrl && host) {
      calisanSayfalar.push({ url: pageUrl, host, ts: Date.now() });
    }
    if (typeof onFound === 'function') {
      try { onFound([streamObj]); } catch (_) {}
    }
    if (bulunanlar.length >= maxStreams && laneAc) {
      try { laneAc.abort(); } catch (_) {}
    }
    return true;
  };

  // Producer-Consumer Sniff Kuyruğu
  const queue = [];
  const queuedUrls = new Set();
  const hostBestScore = new Map();
  let totalCandidatesAdded = 0;
  let producersDone = false;
  let waiters = [];

  const wakeWorkers = () => {
    const list = waiters;
    waiters = [];
    for (const w of list) w();
  };

  const waitForQueue = () => new Promise((resolve) => {
    if (queue.length > 0 || producersDone || isStopped()) {
      resolve();
      return;
    }
    waiters.push(resolve);
  });

  const enqueueCandidate = (item, baseBoost = 0) => {
    if (isStopped() || totalCandidatesAdded >= MAKS_ADAY_SAYFA * 2) return;
    const u = String(item?.url || '').trim();
    if (!/^https?:\/\//i.test(u) || queuedUrls.has(u)) return;
    let host = String(item?.host || '').toLowerCase().replace(/^www\./, '');
    if (!host) {
      try { host = new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch (_) { return; }
    }
    if (!host) return;
    const skor = isTv
      ? (item.skor ?? diziBolumSkoru(u, item?.title || '', season, episode))
      : (item.skor ?? 90);
    if (isTv && skor < 0) return;

    const prevBest = hostBestScore.get(host);
    // Aynı host için zaten çok daha yüksek skorlu (ör. tam bölüm) aday kuyruktaysa daha düşüğünü ekleme
    if (prevBest !== undefined && prevBest >= 90 && skor < 80) return;
    hostBestScore.set(host, Math.max(prevBest ?? -100, skor));

    queuedUrls.add(u);
    totalCandidatesAdded += 1;
    queue.push({ url: u, host, skor: skor + baseBoost });
    queue.sort((a, b) => b.skor - a.skor);
    wakeWorkers();
  };

  // 0) Germanium (ha.vixolity.com) HTTP fast-path (film + dizi)
  const vixPromise = (!hdfcOnlyMode && imdbId && !deps.skipVixolity)
    ? vixolityHizliFilm(imdbId, fetchFn, laneSignal, { isTv, season, episode })
        .then((v) => {
          if (!v) return;
          yayinlaStream({
            streamUrl: v.streamUrl,
            format: v.format,
            headers: v.headers,
            ciftDilHint: v.ciftDil,
          });
        })
        .catch(() => {})
    : Promise.resolve();

  // 1) Arama motoru yedeği (yalnızca cache + çekirdek keşfi 2.8 sn'de <3 aday verirse)
  let fallbackSearchStarted = false;
  const runFallbackSearch = async () => {
    if (hdfcOnlyMode || fallbackSearchStarted || isStopped()) return;
    fallbackSearchStarted = true;
    try {
      const aranan = await searchFn(sorgu, { maxHosts: MAKS_ADAY_SAYFA, timeoutMs: SEARCH_TIMEOUT_MS, win });
      for (const p of (Array.isArray(aranan) ? aranan : [])) enqueueCandidate(p, 0);
      const trSorgu = (title && originalTitle && title.trim().toLowerCase() !== originalTitle.trim().toLowerCase())
        ? evrenselDublajSorgusuOlustur({ title, originalTitle: '', type, season, episode })
        : '';
      if (trSorgu && !isStopped() && totalCandidatesAdded < 6) {
        const yedek = await searchFn(trSorgu, { maxHosts: MAKS_ADAY_SAYFA, timeoutMs: SEARCH_TIMEOUT_MS, win });
        for (const p of (Array.isArray(yedek) ? yedek : [])) enqueueCandidate(p, 0);
      }
    } catch (_) {}
  };

  // 1.5) Kalıcı warm .nl host çözümleyici (Electron masaüstünde CloseLoad + Rapidrame paralel)
  let hdfcStarted = false;
  let hdfcDoneResolve = null;
  const hdfcPromise = hasHdfcResolver
    ? new Promise((resolve) => {
        hdfcDoneResolve = resolve;
        if (laneSignal) laneSignal.addEventListener('abort', resolve, { once: true });
      })
    : Promise.resolve();

  // 2) Üretici boru hattı: önbellek + 4 HTTP çekirdek + warm-browser paralel başlar
  const producerPromise = (async () => {
    let fallbackTimer = null;
    try {
      // HDFC her zaman önbellekten bağımsız, özel ve anında (tick 0) başlar — bayat URL/cache beklemez
      const cachePromise = (hdfcOnlyMode && !companionSitesMode)
        ? Promise.resolve({ cacheCount: 0, tvRoots: [], nlCachedUrl: '' })
        : Promise.all([
            paylasimliOnbellekOku(key, fetchFn),
            isTv && rootKey ? paylasimliOnbellekOku(rootKey, fetchFn) : Promise.resolve([]),
          ]).then(([sayfalar, tvRoots]) => {
            let nlCachedUrl = '';
            for (const p of sayfalar) {
              const isNlPage = /hdfilmcehennemi\.[a-z]{2,6}/i.test(String(p?.host || p?.url || ''));
              if (hdfcOnlyMode && !companionSitesMode && !isNlPage) continue;
              if (hasHdfcResolver && isNlPage) continue;
              enqueueCandidate({ ...p, skor: 100 }, 20);
            }
            if (sayfalar.length < maxStreams && tvRoots.length > 0 && !isStopped()) {
              const warmCached = warmBrowserAdaylari({ title, originalTitle, type, season, episode, cachedTvRoots: tvRoots })
                .filter((w) => w.core === 'warm-cache' && (!hdfcOnlyMode || /hdfilmcehennemi\.[a-z]{2,6}/i.test(w.host)) && (!hasHdfcResolver || !/hdfilmcehennemi\.[a-z]{2,6}/i.test(w.host)));
              for (const w of warmCached) enqueueCandidate(w, 0);
            }
            return { cacheCount: sayfalar.length, tvRoots, nlCachedUrl };
          }).catch(() => ({ cacheCount: 0, tvRoots: [], nlCachedUrl: '' }));

      if (hasHdfcResolver && isPrewarm && !laneSignal?.aborted && !signal?.aborted) {
        evrenselHdfcOnAra({ title, originalTitle, year, imdbId, type, win }).catch(() => {});
      }
      if (hasHdfcResolver && !isPrewarm && !laneSignal?.aborted && !signal?.aborted) {
        hdfcStarted = true;
        Promise.resolve().then(() => hdfcFn({
          title,
          originalTitle,
          year,
          imdbId,
          type,
          season: isTv ? Math.max(1, Number(season) || 1) : 0,
          episode: isTv ? Math.max(1, Number(episode) || 1) : 0,
          timeoutMs: Math.min(hdfcOnlyMode ? 42000 : (win?.CinePulseDesktop?.resolveHdfcNl ? 12000 : 28000), Math.max(deadlineMs, win?.CinePulseWebView?.sniffStream ? 28000 : deadlineMs)),
          signal: laneSignal,
          onStream: (st) => {
            if (!st?.streamUrl || laneSignal?.aborted || signal?.aborted) return;
            const resolvedPageUrl = (st.finalUrl && /^https?:\/\//i.test(st.finalUrl)) ? st.finalUrl : '';
            if (resolvedPageUrl) reportHdfcLiveOrigin(resolvedPageUrl, 'stream');
            yayinlaStream({
              streamUrl: st.streamUrl,
              format: st.format || 'm3u8',
              headers: st.headers || (resolvedPageUrl ? { Referer: resolvedPageUrl } : {}),
              pageUrl: resolvedPageUrl,
              host: getHdfcLiveHost(),
              forceNl: true,
            });
          },
          win,
        })).then((res) => {
          const items = (res && Array.isArray(res.streams) && res.streams.length > 0)
            ? res.streams
            : (res && res.streamUrl ? [res] : []);
          for (const st of items) {
            if (!st?.streamUrl || laneSignal?.aborted || signal?.aborted) break;
            const resolvedPageUrl = (st.finalUrl && /^https?:\/\//i.test(st.finalUrl))
              ? st.finalUrl
              : ((res?.finalUrl && /^https?:\/\//i.test(res.finalUrl)) ? res.finalUrl : '');
            if (resolvedPageUrl) reportHdfcLiveOrigin(resolvedPageUrl, 'result');
            yayinlaStream({
              streamUrl: st.streamUrl,
              format: st.format || 'm3u8',
              headers: st.headers || (resolvedPageUrl ? { Referer: resolvedPageUrl } : {}),
              pageUrl: resolvedPageUrl,
              host: getHdfcLiveHost(),
              forceNl: true,
            });
          }
        }).catch(() => {}).finally(() => { hdfcDoneResolve?.(); });
      } else {
        hdfcDoneResolve?.();
      }
      const { cacheCount, tvRoots } = await cachePromise;
      if (!isStopped() && cacheCount < maxStreams) {
        const nlWarm = warmBrowserAdaylari({ title, originalTitle, type, season, episode, cachedTvRoots: tvRoots })
          .filter((w) => /hdfilmcehennemi\.[a-z]{2,6}/i.test(w.host) && !hasHdfcResolver);
        for (const w of nlWarm) {
          // Cache hit'lerden hemen sonra, her zaman 1. sınıf öncelikli aday olarak sıraya girer
          enqueueCandidate(w, w.core === 'warm-cache' ? 15 : 17);
        }
      }

      const corePromise = (hdfcOnlyMode && !companionSitesMode)
        ? Promise.resolve([])
        : cekirdekSayfalariKesfet({
            title,
            originalTitle,
            year,
            imdbId,
            type,
            season,
            episode,
            fetchImpl: deps.fetchImpl || null,
            signal: laneSignal,
            timeoutMs: Math.min(DISCOVERY_TIMEOUT_MS, deadlineMs),
            onCandidate: (aday) => enqueueCandidate(aday, 5),
          }).catch(() => []);

      fallbackTimer = hdfcOnlyMode
        ? null
        : setTimeout(() => {
            if (!isStopped() && totalCandidatesAdded < 3) {
              runFallbackSearch();
            }
          }, SEARCH_FALLBACK_DELAY_MS);

      await Promise.all([cachePromise, corePromise]);
      if (fallbackTimer) { clearTimeout(fallbackTimer); fallbackTimer = null; }

      if (!hdfcOnlyMode && !isStopped() && cacheCount < maxStreams && totalCandidatesAdded < 3) {
        await runFallbackSearch();
      }
      if (!isStopped() && cacheCount < maxStreams && totalCandidatesAdded < maxStreams) {
        const warm = warmBrowserAdaylari({ title, originalTitle, type, season, episode, cachedTvRoots: tvRoots })
          .filter((w) => (!hdfcOnlyMode || companionSitesMode || /hdfilmcehennemi\.[a-z]{2,6}/i.test(w.host)) && (!hasHdfcResolver || !/hdfilmcehennemi\.[a-z]{2,6}/i.test(w.host)));
        for (const w of warm) enqueueCandidate(w, 0);
      }
      if (!hdfcOnlyMode && !isStopped() && totalCandidatesAdded === 0) {
        for (const y of dogrudanYedekAdaylar({ title, originalTitle, type, season, episode })) {
          enqueueCandidate(y, 0);
        }
      }
    } finally {
      if (fallbackTimer) clearTimeout(fallbackTimer);
      if (!hdfcStarted) hdfcDoneResolve?.();
      producersDone = true;
      wakeWorkers();
    }
  })();

  // 3) Tüketici worker havuzu (Electron 4 paralel, Android WebView tek kuyruk)
  const isAndroid = Boolean(!win?.CinePulseDesktop && win?.CinePulseWebView);
  const eszamanli = deps.concurrency || (isAndroid ? 1 : ((hdfcOnlyMode && companionSitesMode) ? 2 : 4));
  const sniffTimeout = isAndroid ? SNIFF_TIMEOUT_ANDROID_MS : SNIFF_TIMEOUT_DESKTOP_MS;
  const sniffedHosts = new Set();
  const succeededHosts = new Set();

  const worker = async () => {
    while (!isStopped()) {
      if (queue.length === 0) {
        if (producersDone) break;
        await waitForQueue();
        continue;
      }
      const aday = queue.shift();
      if (!aday || succeededHosts.has(aday.host)) continue;
      if (sniffedHosts.has(aday.host) && queue.some((x) => !sniffedHosts.has(x.host))) {
        queue.push(aday);
        continue;
      }
      sniffedHosts.add(aday.host);
      try {
        const isNl = /hdfilmcehennemi\.[a-z]{2,6}/i.test(aday.host);
        const res = await sniffFn(aday.url, {
          dublajModu: true,
          timeoutMs: sniffTimeout,
          referer: aday.url,
          season: isTv ? Math.max(1, Number(season) || 1) : 0,
          episode: isTv ? Math.max(1, Number(episode) || 1) : 0,
          maxMatches: isNl ? 2 : 1,
          searchQueries,
          year: Number(year) || 0,
          win,
        });
        const items = (res && Array.isArray(res.streams) && res.streams.length > 0)
          ? res.streams
          : (res && res.streamUrl ? [res] : []);
        if (items.length > 0 && !isStopped()) {
          succeededHosts.add(aday.host);
          for (const st of items) {
            if (!st?.streamUrl || isStopped()) break;
            const resolvedPageUrl = (st.finalUrl && /^https?:\/\//i.test(st.finalUrl))
              ? st.finalUrl
              : ((res?.finalUrl && /^https?:\/\//i.test(res.finalUrl)) ? res.finalUrl : aday.url);
            yayinlaStream({
              streamUrl: st.streamUrl,
              format: st.format || 'm3u8',
              headers: st.headers || { Referer: resolvedPageUrl },
              pageUrl: resolvedPageUrl,
              host: aday.host,
            });
          }
        }
      } catch (_) {}
    }
  };

  let deadlineRaceTimer = null;
  try {
    await Promise.race([
      Promise.all([
        vixPromise,
        hdfcPromise,
        producerPromise,
        ...Array.from({ length: eszamanli }, () => worker()),
      ]),
      new Promise((resolve) => {
        deadlineRaceTimer = setTimeout(resolve, deadlineMs + 150);
      }),
    ]);
  } finally {
    if (deadlineRaceTimer) clearTimeout(deadlineRaceTimer);
    if (deadlineTimer) clearTimeout(deadlineTimer);
    if (signal) signal.removeEventListener('abort', onParentAbort);
  }

  if (calisanSayfalar.length > 0 && key) {
    paylasimliOnbellekYaz(key, calisanSayfalar, fetchFn);
    if (isTv && rootKey) {
      const kokSayfalar = [];
      const seenKok = new Set();
      for (const s of calisanSayfalar) {
        const rootUrl = diziKokCikar(s.url);
        if (rootUrl && !seenKok.has(rootUrl)) {
          seenKok.add(rootUrl);
          kokSayfalar.push({ url: rootUrl, host: s.host, ts: Date.now() });
        }
      }
      if (kokSayfalar.length > 0) {
        paylasimliOnbellekYaz(rootKey, kokSayfalar, fetchFn);
      }
    }
  }

  return bulunanlar;
}
