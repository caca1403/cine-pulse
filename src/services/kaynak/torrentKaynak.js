/* ==========================================================================
   CinePulse Studio — ÜCRETSİZ PUBLIC TORRENT KAYNAK BULUCU
   --------------------------------------------------------------------------
   API key'siz, sunucusuz public torrent kaynakları:
     1) Film: YTS API (yts.mx/api/v2/list_movies.json)
     2) Dizi: EZTV API (eztv.re/api/get-torrents)
     3) Stremio Torrentio: torrentio.strem.fun/stream/...
     4) Genel & TR/Dual Yedek: apibay (apibay.org/q.php)

   Türkçe dublaj işaretli torrentler `category: 'dubbed'`, `dilDurumu: 'dublaj'`,
   `trSes: true` ile işaretlenir ve sıralamada öne çıkar.
   Ağ yoksa/engelliyse hatalar yutulur ve sessizce `[]` döner.
   ========================================================================== */

const VARSAYILAN_TIMEOUT_MS = 6000;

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

const SUBTITLE_FLAG_RX = /(?:^|[^a-z0-9çğıöşü])(?:sub|subs|subbed|subtitles?|trsub|subtr|tursub|engsub|multisub|multisubs|altyaz[ıi](?:l[ıi]|s[ıi])?|alt[\s._-]*yaz[ıi](?:l[ıi]|s[ıi])?)(?=$|[^a-z0-9çğıöşü])/i;
const COUNTRY_FLAG_RX = /(?:\uD83C[\uDDE6-\uDDFF]){2}/g;
const EXPLICIT_TR_DUB_RX = /(?:^|[^a-z0-9çğıöşü])(?:tr|tur|turkish|t[uü]rk[cç]e)[\s._-]*(?:dublaj|dubbed|dub|audio|ses(?:lendirme)?)(?=$|[^a-z0-9çğıöşü])/i;
const TR_GROUP_RX = /(?:^|[^a-z0-9çğıöşü])turg(?=$|[^a-z0-9çğıöşü])/i;
const TR_PAIR_OR_DUAL_RX = /(?:^|[^a-z0-9çğıöşü])(?:(?:tr|tur)[\s._+-]+(?:en|eng)|(?:en|eng)[\s._+-]+(?:tr|tur)|(?:(?:dual|multi)(?:[\s._-]*audio)?|cift[\s._-]*ses|çift[\s._-]*ses)[\s._-]+(?:tr|tur|turkish|t[uü]rk[cç]e)|(?:tr|tur|turkish|t[uü]rk[cç]e)[\s._-]+(?:(?:dual|multi)(?:[\s._-]*audio)?|cift[\s._-]*ses|çift[\s._-]*ses))(?=$|[^a-z0-9çğıöşü])/i;
const DUAL_MULTI_RX = /\b(?:dual[\s._-]*audio|dual|multi[\s._-]*audio|multi|çift[\s._-]*ses|cift[\s._-]*ses)\b/i;

export function torrentDilPuanla(metin = '') {
  const s = String(metin || '');
  const isDual = DUAL_MULTI_RX.test(s);
  const hasSubtitleFlag = SUBTITLE_FLAG_RX.test(s);
  const flagCount = (s.match(COUNTRY_FLAG_RX) || []).length;
  const hasMultiCountryFlags = flagCount >= 2;
  const hasTrDubIndicator =
    EXPLICIT_TR_DUB_RX.test(s) ||
    TR_GROUP_RX.test(s) ||
    TR_PAIR_OR_DUAL_RX.test(s);
  const isTrDub = !hasSubtitleFlag && !hasMultiCountryFlags && hasTrDubIndicator;
  if (isTrDub) {
    return { isTrDub: true, isDual, oncelikPuani: 10000 };
  }
  if (isDual) {
    return { isTrDub: false, isDual: true, oncelikPuani: 5 };
  }
  return { isTrDub: false, isDual: false, oncelikPuani: 0 };
}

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

export function boyutBaytaCevir(metin = '') {
  const m = String(metin || '').match(/([\d.]+)\s*(tb|gb|mb|kb|b)/i);
  if (!m) return 0;
  const n = Number(m[1]);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const u = m[2].toUpperCase();
  if (u === 'TB') return n * 1024 ** 4;
  if (u === 'GB') return n * 1024 ** 3;
  if (u === 'MB') return n * 1024 ** 2;
  if (u === 'KB') return n * 1024;
  return n;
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

export function magnetOlustur(hash, ad = '', fileIdx = null) {
  const temizHash = String(hash || '').trim().toUpperCase();
  if (!/^[A-F0-9]{32,40}$/.test(temizHash)) return '';
  const trParcalari = PUBLIC_TRACKERS.map(tr => `tr=${encodeURIComponent(tr)}`).join('&');
  const dn = ad ? `&dn=${encodeURIComponent(String(ad).trim())}` : '';
  const fi = Number.isInteger(fileIdx) && fileIdx >= 0 ? `&fi=${fileIdx}` : '';
  return `magnet:?xt=urn:btih:${temizHash}${dn}${fi}&${trParcalari}`;
}

function magnettenHashAl(magnetUrl) {
  const m = String(magnetUrl || '').match(/btih:([a-f0-9]{32,40})/i);
  return m ? m[1].toUpperCase() : '';
}

function torrentOgesi({ id, kaynakEtiketi, quality, magnet, seeds, size, hamMetin = '', sizeBytes = 0 }) {
  const dil = torrentDilPuanla(hamMetin);
  const dilEtiketi = dil.isTrDub ? 'TR Dublaj' : (dil.isDual ? 'Dual/Multi' : '');
  const numericSeeds = Number(seeds) || 0;
  // 0-1 peer kaynakları takılmaya meyilli olduğu için yüksek seed'li kaynakların arkasına alınır
  const seedMod = numericSeeds <= 1 ? -4950 : 0;
  // 12 GB+ dev 4K REMUX dosyaları yerine akıcı 1080p/720p kaynaklar tercih edilir
  const devRemuxCeza = sizeBytes >= 12 * 1024 ** 3 ? -200 : 0;
  return {
    id,
    name: [kaynakEtiketi, dilEtiketi, quality, size, `${numericSeeds} seed`].filter(Boolean).join(' · '),
    displayName: `${kaynakEtiketi}${dilEtiketi ? ` ${dilEtiketi}` : ''} ${quality}${numericSeeds ? ` (${numericSeeds} seed)` : ''}`,
    url: magnet,
    streamUrl: magnet,
    quality: quality || 'HD',
    category: dil.isTrDub ? 'dubbed' : 'subtitled',
    isTorrent: true,
    ...(dil.isTrDub ? { trSes: true } : {}),
    ...(dil.isDual ? { isDual: true } : {}),
    _oncelikPuani: dil.oncelikPuani + seedMod + devRemuxCeza,
    seeds: numericSeeds,
    size: size || '',
    source: 'torrent',
    dilDurumu: dil.isTrDub ? 'dublaj' : 'orijinal',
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

async function guvenliJson(url, { fetchFn, signal, timeoutMs }) {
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

/* ── 1. YTS (Film) ──────────────────────────────────────────────────────── */
async function ytsKaynaklari({ imdbId, title, fetchFn, signal, timeoutMs }) {
  const sorgu = imdbId || String(title || '').trim();
  if (!sorgu) return [];
  let veri = null;
  for (const kok of ['https://yts.lt', 'https://yts.mx']) {
    const url = `${kok}/api/v2/list_movies.json?query_term=${encodeURIComponent(sorgu)}`;
    veri = await guvenliJson(url, { fetchFn, signal, timeoutMs });
    if (Array.isArray(veri?.data?.movies) && veri.data.movies.length) break;
  }
  const filmler = veri?.data?.movies;
  if (!Array.isArray(filmler) || !filmler.length) return [];

  const film = (imdbId && filmler.find(m => String(m?.imdb_code || '').toLowerCase() === imdbId)) || filmler[0];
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
    const ad = `${film.title || sorgu} (${q})`;
    const magnet = magnetOlustur(t.hash, ad);
    if (!magnet) continue;
    cikti.push(torrentOgesi({
      id: `torrent_yts_${String(t.hash).slice(0, 8).toLowerCase()}_${q}`,
      kaynakEtiketi: 'YTS',
      quality: q,
      magnet,
      seeds: Number(t.seeds || 0),
      size: t.size || boyutFormatla(t.size_bytes),
      sizeBytes: Number(t.size_bytes) || boyutBaytaCevir(t.size),
      hamMetin: `${film.title || ''} ${film.language || ''}`,
    }));
  }
  return cikti;
}

/* ── 2. EZTV (Dizi) ─────────────────────────────────────────────────────── */
async function eztvKaynaklari({ imdbId, season, episode, fetchFn, signal, timeoutMs }) {
  if (!imdbId) return [];
  const sayisalId = imdbId.replace(/^tt/i, '');
  if (!/^\d+$/.test(sayisalId)) return [];
  const url = `https://eztv.re/api/get-torrents?imdb_id=${encodeURIComponent(sayisalId)}`;
  const veri = await guvenliJson(url, { fetchFn, signal, timeoutMs });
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
      sizeBytes: Number(t.size_bytes) || 0,
      hamMetin: `${t.title || ''} ${t.filename || ''}`,
    });
  });
}

/* ── 3. Stremio Torrentio ───────────────────────────────────────────────── */
async function torrentioKaynaklari({ type, imdbId, season, episode, fetchFn, signal, timeoutMs }) {
  if (!imdbId) return [];
  const isTv = String(type) === 'tv' || String(type) === 'series';
  const s = Number(season) || 0;
  const e = Number(episode) || 0;
  const idPart = isTv && s > 0 && e > 0 ? `${imdbId}:${s}:${e}` : imdbId;
  const url = `https://torrentio.strem.fun/stream/${isTv ? 'series' : 'movie'}/${encodeURIComponent(idPart)}.json`;
  const veri = await guvenliJson(url, { fetchFn, signal, timeoutMs });
  const akislar = Array.isArray(veri?.streams) ? veri.streams : [];
  if (!akislar.length) return [];

  const adaylar = [];
  for (const st of akislar) {
    if (!st || !st.infoHash) continue;
    const metin = `${st.name || ''} ${st.title || ''}`;
    const seedMatch = String(st.title || '').match(/👤\s*(\d+)/);
    const seeds = seedMatch ? Number(seedMatch[1]) : 1;
    if (seeds <= 0) continue;
    const sizeMatch = String(st.title || '').match(/💾\s*([\d.]+\s*[KMGT]?B)/i);
    const size = sizeMatch ? sizeMatch[1] : '';
    const quality = kaliteCikar(metin);
    const magnet = magnetOlustur(st.infoHash, st.title ? String(st.title).split('\n')[0] : imdbId, st.fileIdx);
    if (!magnet) continue;
    adaylar.push(torrentOgesi({
      id: `torrent_torrentio_${String(st.infoHash).slice(0, 8).toLowerCase()}_${quality}`,
      kaynakEtiketi: 'Torrentio',
      quality,
      magnet,
      seeds,
      size,
      sizeBytes: boyutBaytaCevir(size),
      hamMetin: metin,
    }));
  }

  return adaylar
    .sort((a, b) => (b._oncelikPuani - a._oncelikPuani) || (b.seeds - a.seeds))
    .slice(0, 8);
}

/* ── 4. apibay (Genel + Hedefli TR/Dual Sorgular) ───────────────────────── */
async function apibayTekSorgu(sorgu, { isTv, season, episode, fetchFn, signal, timeoutMs }) {
  if (!sorgu) return [];
  const url = `https://apibay.org/q.php?q=${encodeURIComponent(sorgu)}`;
  const veri = await guvenliJson(url, { fetchFn, signal, timeoutMs });
  if (!Array.isArray(veri) || !veri.length) return [];

  const s = Number(season) || 0;
  const e = Number(episode) || 0;

  return veri
    .filter((t) => {
      if (!t || !t.info_hash) return false;
      if (/^0+$/.test(String(t.info_hash))) return false;
      if (Number(t.seeders || 0) <= 0) return false;
      if (isTv && s > 0 && e > 0 && !bolumEslesirMi(t.name, s, e)) return false;
      return true;
    })
    .map((t) => {
      const magnet = magnetOlustur(t.info_hash, t.name);
      const quality = kaliteCikar(t.name);
      return torrentOgesi({
        id: `torrent_apibay_${String(t.info_hash).slice(0, 8).toLowerCase()}_${quality}`,
        kaynakEtiketi: 'Torrent',
        quality,
        magnet,
        seeds: Number(t.seeders || 0),
        size: boyutFormatla(t.size),
        sizeBytes: Number(t.size) || 0,
        hamMetin: t.name || '',
      });
    })
    .filter(x => Boolean(x.url));
}

async function apibayKaynaklari({ type, imdbId, title, season, episode, fetchFn, signal, timeoutMs }) {
  const isTv = String(type) === 'tv' || String(type) === 'series';
  const s = Number(season) || 0;
  const e = Number(episode) || 0;
  const pad2 = n => String(n).padStart(2, '0');
  const temizBaslik = String(title || '').trim();
  const bolumEki = isTv && s > 0 && e > 0 ? ` S${pad2(s)}E${pad2(e)}` : '';

  const sorgular = [];
  if (imdbId) sorgular.push(imdbId);
  else if (temizBaslik) sorgular.push(`${temizBaslik}${bolumEki}`);

  if (temizBaslik) {
    sorgular.push(`${temizBaslik}${bolumEki} Turkish`);
    sorgular.push(`${temizBaslik}${bolumEki} Dual`);
    sorgular.push(`${temizBaslik}${bolumEki} TR`);
  }

  const tekilSorgular = [...new Set(sorgular.filter(Boolean))];
  if (!tekilSorgular.length) return [];

  const sonuclar = await Promise.allSettled(
    tekilSorgular.map(q => apibayTekSorgu(q, { isTv, season, episode, fetchFn, signal, timeoutMs }))
  );
  const hepsi = sonuclar.flatMap(r => (r.status === 'fulfilled' && Array.isArray(r.value) ? r.value : []));
  return hepsi
    .sort((a, b) => (b._oncelikPuani - a._oncelikPuani) || (b.seeds - a.seeds))
    .slice(0, 6);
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

  try {
    const birincilPromise = isTv
      ? eztvKaynaklari({ imdbId: imdb, season, episode, fetchFn, signal, timeoutMs })
      : ytsKaynaklari({ imdbId: imdb, title, fetchFn, signal, timeoutMs });

    const torrentioPromise = torrentioKaynaklari({ type, imdbId: imdb, season, episode, fetchFn, signal, timeoutMs });
    const yedekPromise = apibayKaynaklari({ type, imdbId: imdb, title, season, episode, fetchFn, signal, timeoutMs });

    const [birincilSonuc, torrentioSonuc, yedekSonuc] = await Promise.allSettled([
      birincilPromise,
      torrentioPromise,
      yedekPromise,
    ]);

    const birincil = birincilSonuc.status === 'fulfilled' && Array.isArray(birincilSonuc.value) ? birincilSonuc.value : [];
    const torrentio = torrentioSonuc.status === 'fulfilled' && Array.isArray(torrentioSonuc.value) ? torrentioSonuc.value : [];
    const yedek = yedekSonuc.status === 'fulfilled' && Array.isArray(yedekSonuc.value) ? yedekSonuc.value : [];

    const gorulenHash = new Set();
    const cikti = [];
    for (const oge of [...birincil, ...torrentio, ...yedek]) {
      const h = magnettenHashAl(oge?.url);
      if (h && gorulenHash.has(h)) continue;
      if (h) gorulenHash.add(h);
      cikti.push(oge);
    }

    cikti.sort((a, b) => (((b._oncelikPuani || 0) + (b.seeds || 0)) - ((a._oncelikPuani || 0) + (a.seeds || 0))) || ((b.seeds || 0) - (a.seeds || 0)));

    return cikti.map(({ _oncelikPuani, ...temiz }) => temiz);
  } catch (_) {
    return [];
  }
}
