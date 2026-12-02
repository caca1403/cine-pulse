/* ==========================================================================
   CinePulse Studio — ÜCRETSİZ PUBLIC TORRENT KAYNAK BULUCU
   --------------------------------------------------------------------------
   API key'siz, sunucusuz public torrent kaynakları:
     1) Film: YTS API (yts.mx/api/v2/list_movies.json)
     2) Dizi: EZTV API (eztv.re/api/get-torrents)
     3) Genel Yedek: apibay (apibay.org/q.php)

   Dönen her öğe CinePulse'ın `subtitled` (Orijinal + Altyazı) havuzuna
   uyumludur. Ağ yoksa/engelliyse hatalar yutulur ve sessizce `[]` döner.
   ========================================================================== */

import { apiUrl } from '../altyapi/apiOrigin.js';

const VARSAYILAN_TIMEOUT_MS = 6000;
const YTS_AYNALARI = ['https://yts.lt', 'https://yts.mx'];

export const PUBLIC_TRACKERS = [
  'udp://tracker.opentrackr.org:1337/announce',
  'udp://open.stealth.si:80/announce',
  'udp://tracker.torrent.eu.org:451/announce',
  'udp://tracker.bittor.pw:1337/announce',
  'udp://public.popcorn-tracker.org:6969/announce',
  'udp://tracker.dler.org:6969/announce',
  'udp://exodus.desync.com:6969/announce',
  'udp://open.demonii.com:1337/announce',
];

function imdbNormalize(deger) {
  const m = String(deger || '').match(/tt\d{5,9}/i);
  return m ? m[0].toLowerCase() : '';
}

function bilesikSinyal(signal, timeoutMs = VARSAYILAN_TIMEOUT_MS) {
  const zamanAsimi = AbortSignal.timeout(timeoutMs);
  if (!signal) return zamanAsimi;
  if (typeof AbortSignal.any === 'function') {
    return AbortSignal.any([signal, zamanAsimi]);
  }
  const ctrl = new AbortController();
  const durdur = () => ctrl.abort();
  if (signal.aborted || zamanAsimi.aborted) {
    ctrl.abort();
    return ctrl.signal;
  }
  signal.addEventListener('abort', durdur, { once: true });
  zamanAsimi.addEventListener('abort', durdur, { once: true });
  return ctrl.signal;
}

export function boyutFormatla(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1024 ** 3) return `${(n / (1024 ** 3)).toFixed(2).replace(/\.00$/, '')} GB`;
  if (n >= 1024 ** 2) return `${Math.round(n / (1024 ** 2))} MB`;
  return `${Math.round(n / 1024)} KB`;
}

export function kaliteCikar(metin = '') {
  const s = String(metin || '');
  if (/\b(2160p|4k|uhd)\b/i.test(s)) return '2160p';
  if (/\b1080p\b/i.test(s)) return '1080p';
  if (/\b720p\b/i.test(s)) return '720p';
  if (/\b480p\b/i.test(s)) return '480p';
  return 'HD';
}

export function magnetOlustur(hash, ad = '') {
  const temizHash = String(hash || '').trim().toUpperCase();
  if (!/^[A-F0-9]{32,40}$/.test(temizHash)) return '';
  const params = new URLSearchParams();
  params.set('xt', `urn:btih:${temizHash}`);
  if (ad) params.set('dn', String(ad).trim());
  const trParcalari = PUBLIC_TRACKERS.map(tr => `tr=${encodeURIComponent(tr)}`).join('&');
  // URLSearchParams `urn:btih:` iki noktasını kodlar; magnet protokolünde ham bırakmak daha uyumludur.
  const dn = ad ? `&dn=${encodeURIComponent(String(ad).trim())}` : '';
  return `magnet:?xt=urn:btih:${temizHash}${dn}&${trParcalari}`;
}

function magnettenHashAl(magnetUrl) {
  const m = String(magnetUrl || '').match(/btih:([a-f0-9]{32,40})/i);
  return m ? m[1].toUpperCase() : '';
}

function torrentOgesi({ id, kaynakEtiketi, quality, magnet, seeds, size }) {
  return {
    id,
    name: [kaynakEtiketi, quality, size, `${seeds} seed`].filter(Boolean).join(' · '),
    displayName: `${kaynakEtiketi} ${quality}${seeds ? ` (${seeds} seed)` : ''}`,
    url: magnet,
    streamUrl: magnet,
    quality: quality || 'HD',
    category: 'subtitled',
    isTorrent: true,
    seeds: Number(seeds) || 0,
    size: size || '',
    source: 'torrent',
    dilDurumu: 'orijinal',
    oncedenDogrulandi: true,
  };
}

function bolumEslesirMi(baslik, season, episode) {
  const s = Number(season);
  const e = Number(episode);
  if (!s || !e) return true;
  const rx = new RegExp(`(?:^|[^a-z0-9])s0*${s}e0*${e}(?:$|[^0-9])`, 'i');
  return rx.test(String(baslik || ''));
}

async function guvenliJsonTek(url, { fetchFn, signal, timeoutMs }) {
  try {
    const res = await fetchFn(url, {
      signal: bilesikSinyal(signal, timeoutMs),
      headers: { Accept: 'application/json' },
    });
    if (!res || !res.ok) return null;
    return await res.json();
  } catch (_) {
    return null;
  }
}

async function guvenliJson(url, { fetchFn, signal, timeoutMs, proxyKullan = false }) {
  if (proxyKullan) {
    try {
      const proxied = apiUrl(`/api/proxy?url=${encodeURIComponent(url)}`);
      const veri = await guvenliJsonTek(proxied, { fetchFn, signal, timeoutMs });
      if (veri) return veri;
    } catch (_) { /* doğrudan fetch yedeğine düş */ }
  }
  return guvenliJsonTek(url, { fetchFn, signal, timeoutMs });
}

/* ── 1. YTS (Film) ──────────────────────────────────────────────────────── */
async function ytsKaynaklari({ imdbId, title, fetchFn, signal, timeoutMs, proxyKullan }) {
  const sorgu = imdbId || String(title || '').trim();
  if (!sorgu) return [];
  let filmler = null;
  for (const taban of YTS_AYNALARI) {
    const url = `${taban}/api/v2/list_movies.json?query_term=${encodeURIComponent(sorgu)}`;
    const veri = await guvenliJson(url, { fetchFn, signal, timeoutMs, proxyKullan });
    if (Array.isArray(veri?.data?.movies) && veri.data.movies.length) {
      filmler = veri.data.movies;
      break;
    }
  }
  if (!Array.isArray(filmler) || !filmler.length) return [];

  const film = (imdbId ? filmler.find(m => String(m?.imdb_code || '').toLowerCase() === imdbId) : null) || filmler[0];
  const torrentler = Array.isArray(film?.torrents) ? film.torrents : [];
  const izinliKaliteler = new Set(['720p', '1080p', '2160p']);
  const oncelik = { '2160p': 3, '1080p': 2, '720p': 1 };

  const secilenler = torrentler
    .filter(t => t?.hash && izinliKaliteler.has(String(t.quality || '').toLowerCase()) && Number(t.seeds || 0) > 0)
    .sort((a, b) => (Number(b.seeds || 0) - Number(a.seeds || 0)) || ((oncelik[b.quality] || 0) - (oncelik[a.quality] || 0)));

  const cikti = [];
  const gorulenKalite = new Set();
  for (const t of secilenler) {
    const q = String(t.quality).toLowerCase();
    if (gorulenKalite.has(q)) continue;
    gorulenKalite.add(q);
    const ad = `${film.title || imdbId} (${q})`;
    const magnet = magnetOlustur(t.hash, ad);
    if (!magnet) continue;
    cikti.push(torrentOgesi({
      id: `torrent_yts_${String(t.hash).slice(0, 8).toLowerCase()}_${q}`,
      kaynakEtiketi: 'YTS',
      quality: q,
      magnet,
      seeds: Number(t.seeds || 0),
      size: t.size || boyutFormatla(t.size_bytes),
    }));
  }
  return cikti;
}

/* ── 2. EZTV (Dizi) ─────────────────────────────────────────────────────── */
async function eztvKaynaklari({ imdbId, season, episode, fetchFn, signal, timeoutMs, proxyKullan }) {
  if (!imdbId) return [];
  const sayisalId = imdbId.replace(/^tt/i, '');
  if (!/^\d+$/.test(sayisalId)) return [];
  const url = `https://eztv.re/api/get-torrents?imdb_id=${encodeURIComponent(sayisalId)}`;
  const veri = await guvenliJson(url, { fetchFn, signal, timeoutMs, proxyKullan });
  const torrentler = Array.isArray(veri?.torrents) ? veri.torrents : [];
  if (!torrentler.length) return [];

  const s = Number(season) || 0;
  const e = Number(episode) || 0;

  const eslesen = torrentler
    .filter((t) => {
      if (!t || Number(t.seeds || 0) <= 0) return false;
      const magnet = t.magnet_url || (t.hash ? magnetOlustur(t.hash, t.title || t.filename) : '');
      if (!magnet) return false;
      if (s > 0 && e > 0) {
        const ts = Number(t.season || 0);
        const te = Number(t.episode || 0);
        if (ts > 0 && te > 0) return ts === s && te === e;
        return bolumEslesirMi(t.title || t.filename, s, e);
      }
      return true;
    })
    .sort((a, b) => Number(b.seeds || 0) - Number(a.seeds || 0))
    .slice(0, 3);

  return eslesen.map((t, idx) => {
    const magnet = t.magnet_url || magnetOlustur(t.hash, t.title || t.filename);
    const hash = magnettenHashAl(magnet) || String(t.hash || idx);
    const quality = kaliteCikar(t.title || t.filename);
    return torrentOgesi({
      id: `torrent_eztv_${hash.slice(0, 8).toLowerCase()}_${quality}`,
      kaynakEtiketi: 'EZTV',
      quality,
      magnet,
      seeds: Number(t.seeds || 0),
      size: boyutFormatla(t.size_bytes),
    });
  });
}

/* ── 3. apibay (Genel Yedek) ────────────────────────────────────────────── */
async function apibayKaynaklari({ type, imdbId, title, season, episode, fetchFn, signal, timeoutMs, proxyKullan }) {
  const isTv = String(type) === 'tv' || String(type) === 'series';
  const s = Number(season) || 0;
  const e = Number(episode) || 0;
  const pad2 = n => String(n).padStart(2, '0');
  const sorgu = imdbId
    || (title ? (isTv && s > 0 && e > 0 ? `${title} S${pad2(s)}E${pad2(e)}` : String(title).trim()) : '');
  if (!sorgu) return [];

  const url = `https://apibay.org/q.php?q=${encodeURIComponent(sorgu)}`;
  const veri = await guvenliJson(url, { fetchFn, signal, timeoutMs, proxyKullan });
  if (!Array.isArray(veri) || !veri.length) return [];

  const gecerli = veri
    .filter((t) => {
      if (!t || !t.info_hash) return false;
      if (/^0+$/.test(String(t.info_hash))) return false;
      if (Number(t.seeders || 0) <= 0) return false;
      if (isTv && s > 0 && e > 0 && !bolumEslesirMi(t.name, s, e)) return false;
      return true;
    })
    .sort((a, b) => Number(b.seeders || 0) - Number(a.seeders || 0))
    .slice(0, 3);

  return gecerli.map((t) => {
    const magnet = magnetOlustur(t.info_hash, t.name);
    const quality = kaliteCikar(t.name);
    return torrentOgesi({
      id: `torrent_apibay_${String(t.info_hash).slice(0, 8).toLowerCase()}_${quality}`,
      kaynakEtiketi: 'Torrent',
      quality,
      magnet,
      seeds: Number(t.seeders || 0),
      size: boyutFormatla(t.size),
    });
  }).filter(x => Boolean(x.url));
}

/* ── Ana Dışa Aktarım ───────────────────────────────────────────────────── */
export async function torrentKaynaklariBul({
  type = 'movie',
  imdbId = '',
  title = '',
  season = 0,
  episode = 0,
  signal,
  fetchFn = globalThis.fetch,
} = {}) {
  if (typeof fetchFn !== 'function') return [];
  const imdb = imdbNormalize(imdbId);
  const isTv = String(type) === 'tv' || String(type) === 'series';
  if (!imdb && !title) return [];

  const timeoutMs = VARSAYILAN_TIMEOUT_MS;
  const proxyKullan = typeof window !== 'undefined' && fetchFn === globalThis.fetch;

  try {
    const birincilPromise = isTv
      ? eztvKaynaklari({ imdbId: imdb, season, episode, fetchFn, signal, timeoutMs, proxyKullan })
      : ytsKaynaklari({ imdbId: imdb, title, fetchFn, signal, timeoutMs, proxyKullan });

    const yedekPromise = apibayKaynaklari({ type, imdbId: imdb, title, season, episode, fetchFn, signal, timeoutMs, proxyKullan });

    const [birincilSonuc, yedekSonuc] = await Promise.allSettled([birincilPromise, yedekPromise]);
    const birincil = birincilSonuc.status === 'fulfilled' && Array.isArray(birincilSonuc.value) ? birincilSonuc.value : [];
    const yedek = yedekSonuc.status === 'fulfilled' && Array.isArray(yedekSonuc.value) ? yedekSonuc.value : [];

    const gorulenHash = new Set();
    const cikti = [];
    for (const oge of [...birincil, ...yedek]) {
      const h = magnettenHashAl(oge?.url);
      if (h && gorulenHash.has(h)) continue;
      if (h) gorulenHash.add(h);
      cikti.push(oge);
    }

    return cikti.sort((a, b) => (b.seeds || 0) - (a.seeds || 0));
  } catch (_) {
    return [];
  }
}
