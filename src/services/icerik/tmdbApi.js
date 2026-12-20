/* ==========================================================================
   CinePulse Studio - TMDB API Metadata Service
   ========================================================================== */

import { registerAnimeId, isKidProfileActive, isItemKidSafe, getUserSettings } from '../altyapi/storage.js';
import { imdbPuaniniAl } from './imdbRating.js';
import { apiUrl } from '../altyapi/apiOrigin.js';

const API_BASE_URL = 'https://api.themoviedb.org/3';

const API_KEYS = [
  '4e44d9029b1270a757cddc766a1bcb63',
  '844dba0bfd8f3a4f3799f6130ef9e335'
];

let activeKeyIndex = 0;

function getActiveApiKey() {
  return API_KEYS[activeKeyIndex];
}

function rotateApiKey() {
  activeKeyIndex = (activeKeyIndex + 1) % API_KEYS.length;
}

/** Görsel/logo isteyen birinci taraf çekirdekler ve fanart kuyruğu için:
 *  anahtar HAVUZUNDAN dönüşümlü anahtar. Tek sabit anahtar kullanmak TMDB
 *  kotasını (HTTP 429) tek başına tüketiyordu — kart logolarının yarısının
 *  gelmemesinin kökü buydu. */
export function aktifAnahtar() {
  return API_KEYS[activeKeyIndex];
}

/** Kota yendiğinde sıradaki anahtara geçer ve onu döner. */
export function siradakiAnahtar() {
  activeKeyIndex = (activeKeyIndex + 1) % API_KEYS.length;
  return API_KEYS[activeKeyIndex];
}

export const TMDB_IMAGE_SIZES = {
  POSTER_SMALL: 'https://image.tmdb.org/t/p/w185',
  POSTER_MEDIUM: 'https://image.tmdb.org/t/p/w342', // Crisp Retina & 6x lighter than w500
  BACKDROP_LARGE: 'https://image.tmdb.org/t/p/w780',
  BACKDROP_XLARGE: 'https://image.tmdb.org/t/p/w1280',
  BACKDROP_ORIGINAL: 'https://image.tmdb.org/t/p/original',
  STILL_MEDIUM: 'https://image.tmdb.org/t/p/w300'
};

const rawPosterSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="750" viewBox="0 0 500 750"><rect width="500" height="750" fill="#0b0f19"/><circle cx="250" cy="300" r="160" fill="#f59e0b" opacity="0.25"/><g transform="translate(190, 230) scale(2.5)" fill="none" stroke="#f59e0b" stroke-width="2"><rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"/><line x1="7" y1="2" x2="7" y2="22"/><line x1="17" y1="2" x2="17" y2="22"/><line x1="2" y1="12" x2="22" y2="12"/><line x1="2" y1="7" x2="7" y2="7"/><line x1="2" y1="17" x2="7" y2="17"/><line x1="17" y1="17" x2="22" y2="17"/><line x1="17" y1="7" x2="22" y2="7"/></g><text x="250" y="430" font-family="sans-serif" font-weight="800" font-size="30" fill="#ffffff" text-anchor="middle">Cine<tspan fill="#f59e0b">Pulse</tspan></text><text x="250" y="470" font-family="sans-serif" font-weight="500" font-size="16" fill="#64748b" text-anchor="middle">Görsel Yüklenemedi</text></svg>`;
export const SINEFLIX_POSTER_FALLBACK = `data:image/svg+xml,${encodeURIComponent(rawPosterSvg)}`;

const rawActorSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><circle cx="50" cy="50" r="50" fill="#1e293b"/><circle cx="50" cy="40" r="18" fill="#64748b"/><path d="M 20 85 C 20 65, 80 65, 80 85 Z" fill="#64748b"/></svg>`;
export const SINEFLIX_ACTOR_FALLBACK = `data:image/svg+xml,${encodeURIComponent(rawActorSvg)}`;

export function getImageUrl(path, size = TMDB_IMAGE_SIZES.POSTER_MEDIUM) {
  if (!path || path === 'null' || path === 'undefined' || path === '') return SINEFLIX_POSTER_FALLBACK;
  if (path.startsWith('http') || path.startsWith('data:')) return path;

  // Fully decode any nested URI encoding (e.g. /%2F%252F...acYXu4KaDj1NIkMgObnhe4C4a0T.jpg)
  let clean = path;
  try {
    while (clean.includes('%')) {
      const decoded = decodeURIComponent(clean);
      if (decoded === clean) break;
      clean = decoded;
    }
  } catch (e) {
    // If malformed URI, fallback
  }

  // Remove multiple leading slashes
  clean = clean.replace(/^\/+/, '/');
  if (!clean.startsWith('/')) clean = `/${clean}`;

  // If path somehow ended up without a filename or invalid
  if (clean === '/' || clean === '/null' || clean === '/undefined') return SINEFLIX_POSTER_FALLBACK;

  return `${size}${clean}`;
}

const translationCache = {};
export async function translateToTurkish(text) {
  if (!text || text.trim().length === 0) return '';
  if (translationCache[text]) return translationCache[text];

  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=dict-chrome-ex&sl=auto&tl=tr&dt=t&q=${encodeURIComponent(text)}`;
    const res = await fetch(url, {
      signal: AbortSignal.timeout(3000),
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
      }
    });
    if (res.ok) {
      const data = await res.json();
      if (data && data[0]) {
        const translatedStr = data[0].map(item => item[0]).join('');
        if (translatedStr && translatedStr.trim().length > 0) {
          translationCache[text] = translatedStr;
          return translatedStr;
        }
      }
    }
  } catch (err) {
    // Fail gracefully without blocking UI
  }
  return text;
}

const tmdbApiCache = new Map();
const TMDB_CACHE_TTL = 10 * 60 * 1000;
export function clearTmdbCache() {
  tmdbApiCache.clear();
  try {
    const keysToRemove = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith('cp_tmdb_')) keysToRemove.push(k);
    }
    keysToRemove.forEach((k) => sessionStorage.removeItem(k));
  } catch (_) {}
}
function readTmdbSessionCache(key) {
  try {
    const raw = sessionStorage.getItem(`cp_tmdb_${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || Date.now() - parsed.time > TMDB_CACHE_TTL) return null;
    return parsed.data;
  } catch (_) {
    return null;
  }
}
function writeTmdbSessionCache(key, data) {
  try {
    sessionStorage.setItem(`cp_tmdb_${key}`, JSON.stringify({ time: Date.now(), data }));
  } catch (_) {}
}
/** Kısa bekleme (429 nefesi). Zamanlayıcı yoksa engellemeden döner. */
function bekle(ms = 0) {
  return new Promise(çöz => (typeof setTimeout === 'function' ? setTimeout(çöz, ms) : çöz()));
}

async function tmdbFetch(endpoint, params = {}, secenek = {}) {
  // Zaman aşımı çağrıyı ağır/hafif olmasına göre seçilir: detay isteği
  // append_to_response ile en büyük yükü taşır ve mobil bağlantıda 3 sn'ye
  // sığmaz. 3 sn kullanmak TMDB'yi "yok" saydırıp "İçerik bulunamadı"
  // ekranına yol açıyordu.
  // ÖLÇÜM (2026-10-18): mobil ağda api.themoviedb.org ping'i 1.4–4 sn'ye
  // çıkıyor (normal <100 ms); 3 sn'lik pencere ana sayfayı BOMBOŞ bıraktı.
  // Varsayılan 8 sn'ye çekildi — yavaş ağda istek artık tamamlanıyor.
  const zamanAsimiMs = Number(secenek.timeoutMs) > 0 ? Number(secenek.timeoutMs) : 8000;
  const cacheKey = `${endpoint}_${JSON.stringify(params)}`;
  if (tmdbApiCache.has(cacheKey)) {
    return tmdbApiCache.get(cacheKey);
  }
  const sess = readTmdbSessionCache(cacheKey);
  if (sess) {
    tmdbApiCache.set(cacheKey, sess);
    return sess;
  }

  let görülen429 = false;
  for (let attempt = 0; attempt < API_KEYS.length; attempt++) {
    try {
      const url = new URL(`${API_BASE_URL}${endpoint}`);
      url.searchParams.append('api_key', getActiveApiKey());

      for (let key in params) {
        if (params[key] !== undefined && params[key] !== null) {
          url.searchParams.append(key, params[key]);
        }
      }

      const response = await fetch(url.toString(), { signal: AbortSignal.timeout(zamanAsimiMs) });
      if (response.ok) {
        const data = await response.json();
        tmdbApiCache.set(cacheKey, data);
        writeTmdbSessionCache(cacheKey, data);
        return data;
      } else {
        // 429 = kota: anahtarı hemen tüketmek yerine kısa bir nefes ver.
        // Kart logoları için yapılan görsel istekler anahtarı 429'a soktuğunda
        // detay isteği de aynı kota yüzünden "içerik yok" oluyordu.
        if (response.status === 429) {
          görülen429 = true;
          await bekle(400 * (attempt + 1));
        }
        rotateApiKey();
      }
    } catch (err) {
      // Zaman aşımı/bağlantı anahtar sorunu değildir: aynı anahtarla bir kez
      // daha dene, sonra sıradaki anahtara geç.
      const bekleme = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      if (!(bekleme && attempt < API_KEYS.length - 1)) rotateApiKey();
    }
  }

  // Tüm anahtarlar 429 dediyse içerik GERÇEKTEN yok değildir: kısa bir bekleme
  // sonrası tek bir deneme daha yap. Bu, rafların sonraki sayfalarının ve detay
  // ekranının kota dolayısıyla boş kalmasını keser.
  if (görülen429) {
    try {
      await bekle(1200);
      const url = new URL(`${API_BASE_URL}${endpoint}`);
      url.searchParams.append('api_key', getActiveApiKey());
      for (let key in params) {
        if (params[key] !== undefined && params[key] !== null) {
          url.searchParams.append(key, params[key]);
        }
      }
      const cevap = await fetch(url.toString(), { signal: AbortSignal.timeout(Math.max(zamanAsimiMs, 6000)) });
      if (cevap.ok) {
        const data = await cevap.json();
        tmdbApiCache.set(cacheKey, data);
        writeTmdbSessionCache(cacheKey, data);
        return data;
      }
    } catch (_) { /* kota hâlâ dolu: çağıran kendi yedek yolunu dener */ }
  }

  // Son çare: doğrudan Chromium fetch düşerse yerel/uzak ağ geçidi proxy'si üzerinden dene.
  if (typeof window !== 'undefined') {
    try {
      const hedef = new URL(`${API_BASE_URL}${endpoint}`);
      hedef.searchParams.append('api_key', getActiveApiKey());
      for (const key in params) {
        if (params[key] !== undefined && params[key] !== null) {
          hedef.searchParams.append(key, params[key]);
        }
      }
      const proxyAdres = apiUrl(`/api/proxy?url=${encodeURIComponent(hedef.toString())}`);
      const proxyYanit = await fetch(proxyAdres, { signal: AbortSignal.timeout(Math.max(zamanAsimiMs, 8000)) });
      if (proxyYanit.ok) {
        const data = await proxyYanit.json();
        if (data && !data.error) {
          tmdbApiCache.set(cacheKey, data);
          writeTmdbSessionCache(cacheKey, data);
          return data;
        }
      }
    } catch (_) { /* ağ tamamen kapalıysa null dön */ }
  }
  return null;
}

const BLOCKED_NETWORKS = new Set([
  64,   // Discovery Channel
  84,   // TLC
  4370  // DMAX
]);

const BLOCKED_GENRE_IDS = new Set([
  10764 // Reality TV
]);

const BLOCKED_TITLES = [
  'hayalet hikayeleri',
  'a haunting',
  'altin pesinde',
  'gold rush',
  'olumcul av',
  'deadliest catch',
  'hurda avcilari',
  'salvage hunters',
  'tamirat tadilat',
  'wheeler dealers',
  'agir yasamlar',
  'my 600-lb life',
  'evlilige 90 gun',
  '90 day fiance',
  'pasta ustalari',
  'cake boss',
  'agac ev ustalari',
  'treehouse masters',
  'alaska yi kurtarmak',
  'alaskayi kurtarmak',
  'alaska: the last frontier',
  'oto kurtarma kulubu',
  'fast n loud',
  'nehir canavarlari',
  'river monsters',
  'kupon delileri',
  'extreme couponing',
  'temizlik bagimlilari',
  'obsessive compulsive cleaners',
  'asiri cimriler',
  'extreme cheapskates',
  'restoran kurtarma',
  'depo savaslari',
  'storage wars',
  'gumruk kontrol',
  'border security',
  'nasil yapilir',
  'how it\'s made',
  'how its made',
  'dmax',
  'tlc'
];

const BLOCKED_IDS = new Set([3072, 34634, 3126, 45814, 1356, 45598, 61498, 59792, 29849, 23067, 44383, 44372]);

/** #1 Jenerik atlama: TMDB dış kimlikleri (anidb_id, mal_id, imdb_id). */
export async function tmdbHariciIdleriGetir(tur, tmdbId) {
  return tmdbFetch(`/${tur === 'movie' ? 'movie' : 'tv'}/${tmdbId}/external_ids`, {});
}

const _kimlikOnbellek = new Map();
/** Kaynak taraması için hafif ve hızlı TMDB kimlik/orijinal ad çözücü (imdbId + originalTitle + year). */
export async function tmdbKimlikGetir(tur, tmdbId) {
  const id = String(tmdbId || '').trim();
  if (!/^\d+$/.test(id)) return null;
  const kind = tur === 'movie' ? 'movie' : 'tv';
  const key = `${kind}:${id}`;
  if (_kimlikOnbellek.has(key)) return _kimlikOnbellek.get(key);
  try {
    const res = await tmdbFetch(`/${kind}/${id}`, { append_to_response: 'external_ids', language: 'en-US' }, { timeoutMs: 2500 });
    if (!res) return null;
    const out = {
      imdbId: String(res.imdb_id || res.external_ids?.imdb_id || '').trim(),
      originalTitle: String(res.original_name || res.original_title || res.name || res.title || '').trim(),
      title: String(res.name || res.title || '').trim(),
      year: Number(String(res.first_air_date || res.release_date || '').slice(0, 4)) || null,
    };
    _kimlikOnbellek.set(key, out);
    return out;
  } catch (_) {
    return null;
  }
}

export function isBlockedContent(item) {
  if (!item) return true;
  if (item.id && BLOCKED_IDS.has(Number(item.id))) return true;

  // 1. Filter out by TMDB Genre (Reality 10764, Soap 10766, Talk 10767, News 10763)
  const genreIds = item.genre_ids || (Array.isArray(item.genres) ? item.genres.map(g => (typeof g === 'object' ? g.id : g)) : []);
  if (genreIds.some(id => BLOCKED_GENRE_IDS.has(Number(id)))) {
    return true;
  }

  // 2. Filter out by Network (Discovery, TLC, DMAX, HGTV, Food Network, Animal Planet)
  const networks = item.networks || [];
  if (Array.isArray(networks) && networks.some(n => BLOCKED_NETWORKS.has(Number(n.id || n)))) {
    return true;
  }

  // 3. Filter out by Title keywords
  const rawTitle = (item.title || item.name || item.original_title || item.original_name || '').toLowerCase()
    .replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ı/g, 'i').replace(/ö/g, 'o').replace(/ç/g, 'c');

  for (const b of BLOCKED_TITLES) {
    if (rawTitle.includes(b)) return true;
  }

  // 4. Strict Kid Filter when in Kids Mode
  if (isKidProfileActive()) {
    if (!isItemKidSafe(item)) return true;
  }

  return false;
}

// TMDB does not expose country-specific TV popularity. Build a transparent
// Turkey-oriented score from its live popularity/vote signals plus titles
// with demonstrably strong recognition among Turkish kids and young viewers.
const TR_CARTOON_BOOSTS = [
  [180, ['rafadan tayfa', 'kral sakir', 'niloya', 'pepee']],
  [225, ['miraculous', 'gumball', 'adventure time', 'regular show', 'teen titans go', 'ben 10', 'spongebob', 'sunger bob']],
  [130, ['masha and the bear', 'masa ile koca ayi', 'winx', 'scooby doo', 'ninjago', 'paw patrol', 'pijamaskeliler']],
  [150, ['samurai jack', 'johnny test', 'johnny bravo', 'dexter laboratory', 'powerpuff girls', 'courage cowardly dog']],
  [110, ['avatar the last airbender', 'avatar son hava bukucu', 'gravity falls', 'steven universe', 'the owl house', 'amphibia']]
];

const TR_ANIME_BOOSTS = [
  [180, ['naruto', 'one piece', 'attack on titan', 'shingeki no kyojin', 'demon slayer', 'kimetsu no yaiba']],
  [160, ['jujutsu kaisen', 'death note', 'solo leveling', 'bleach', 'dragon ball']],
  [140, ['pokemon', 'beyblade', 'captain tsubasa', 'yu gi oh', 'bakugan', 'my hero academia', 'boku no hero']],
  [120, ['hunter x hunter', 'tokyo ghoul', 'fullmetal alchemist', 'vinland saga', 'monster', 'jojo', 'haikyuu', 'blue lock']],
  [105, ['chainsaw man', 'one punch man', 'spy x family', 'black clover', 'frieren', 'kaiju no 8', 'dandadan']]
];

const ADULT_ANIMATION_BOOSTS = [
  [320, ['rick and morty', 'invincible', 'arcane', 'bojack horseman']],
  [280, ['south park', 'family guy', 'american dad', 'futurama', 'the simpsons']],
  [250, ['love death robots', 'harley quinn', 'archer', 'solar opposites']],
  [220, ['castlevania', 'blue eye samurai', 'the legend of vox machina', 'spawn', 'primal']],
  [200, ['big mouth', 'f is for family', 'disenchantment', 'inside job', 'smiling friends', 'hazbin hotel', 'helluva boss']],
  [180, ['boondocks', 'paradise pd', 'brickleberry', 'final space', 'scavengers reign', 'pantheon', 'undone', 'creature commandos']]
];

function normalizeTrPopularityTitle(value = '') {
  return String(value)
    .toLocaleLowerCase('tr-TR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function isEastAsianAnimation(item) {
  const language = String(item?.original_language || '').toLowerCase();
  const countries = Array.isArray(item?.origin_country)
    ? item.origin_country.map(code => String(code).toUpperCase())
    : [];
  return ['ja', 'zh', 'ko'].includes(language)
    || countries.some(code => ['JP', 'CN', 'KR'].includes(code));
}

function getRegionalTitleBoost(item, animeOnly = false) {
  const title = normalizeTrPopularityTitle([
    item.name,
    item.title,
    item.original_name,
    item.original_title
  ].filter(Boolean).join(' '));
  const groups = animeOnly ? TR_ANIME_BOOSTS : [...TR_CARTOON_BOOSTS, ...TR_ANIME_BOOSTS];
  for (const [boost, patterns] of groups) {
    if (patterns.some(pattern => title.includes(pattern))) return boost;
  }
  return 0;
}

function getAdultAnimationBoost(item) {
  const title = normalizeTrPopularityTitle([
    item.name,
    item.title,
    item.original_name,
    item.original_title
  ].filter(Boolean).join(' '));
  for (const [boost, patterns] of ADULT_ANIMATION_BOOSTS) {
    if (patterns.some(pattern => title.includes(pattern))) return boost;
  }
  return 0;
}

function isKnownKidsCartoon(item) {
  const title = normalizeTrPopularityTitle([
    item.name,
    item.title,
    item.original_name,
    item.original_title
  ].filter(Boolean).join(' '));
  return TR_CARTOON_BOOSTS.some(([, patterns]) => patterns.some(pattern => title.includes(pattern)));
}

function getCartoonRecognitionBoost(item) {
  const title = normalizeTrPopularityTitle([
    item.name,
    item.title,
    item.original_name,
    item.original_title
  ].filter(Boolean).join(' '));
  for (const [boost, patterns] of TR_CARTOON_BOOSTS) {
    if (patterns.some(pattern => title.includes(pattern))) return boost;
  }
  return 0;
}

function rankForTurkey(items, { animeOnly = false } = {}) {
  return items
    .map(item => {
      const livePopularity = Math.min(220, Number(item.popularity) || 0);
      const audienceConfidence = Math.min(95, Math.log10((Number(item.vote_count) || 0) + 1) * 22);
      const ratingQuality = Math.max(0, (Number(item.vote_average) || 0) - 5) * 5;
      const localOriginBoost = !animeOnly && item.origin_country?.includes('TR') ? 115 : 0;
      const turkeyScore = livePopularity + audienceConfidence + ratingQuality + localOriginBoost + getRegionalTitleBoost(item, animeOnly);
      return { ...item, _turkeyPopularityScore: Math.round(turkeyScore * 100) / 100 };
    })
    .sort((a, b) => b._turkeyPopularityScore - a._turkeyPopularityScore);
}

export async function fetchKidsPopularSeries(page = 1) {
  // Current cartoons, youth animation and safe anime ranked for Turkey.
  const [animationRes, kidsRes, localRes, classicRes, trendingRes] = await Promise.all([
    tmdbFetch('/discover/tv', {
      sort_by: 'popularity.desc',
      page,
      language: 'tr-TR',
      with_genres: '16',
      without_genres: '27,80,53,10752,18',
      'vote_count.gte': 10,
      include_adult: false
    }),
    tmdbFetch('/discover/tv', {
      sort_by: 'popularity.desc',
      page,
      language: 'tr-TR',
      with_genres: '10762',
      without_genres: '27,80,53',
      'vote_count.gte': 5,
      include_adult: false
    }),
    tmdbFetch('/discover/tv', {
      sort_by: 'popularity.desc',
      page,
      language: 'tr-TR',
      with_genres: '16',
      with_origin_country: 'TR',
      without_genres: '27,80,53,10752,18',
      include_adult: false
    }),
    tmdbFetch('/discover/tv', {
      sort_by: 'vote_count.desc',
      page: page + 2,
      language: 'tr-TR',
      with_genres: '16',
      without_genres: '27,80,53,10752,18',
      'vote_count.gte': 10,
      include_adult: false
    }),
    page === 1 ? tmdbFetch('/trending/tv/week', { language: 'tr-TR' }) : Promise.resolve(null)
  ]);

  const safeTrending = (trendingRes?.results || []).filter(item => (item.genre_ids || []).includes(16));
  const combined = [...(animationRes?.results || []), ...(kidsRes?.results || []), ...(localRes?.results || []), ...(classicRes?.results || []), ...safeTrending];
  const uniqueMap = new Map();
  for (const item of combined) {
    if (item && item.id && !uniqueMap.has(item.id)) {
      uniqueMap.set(item.id, item);
    }
  }

  return rankForTurkey(Array.from(uniqueMap.values())
    .filter(item => (item.poster_path || item.backdrop_path) && !isBlockedContent(item))
    .map(item => ({
      ...item,
      type: 'tv',
      media_type: 'tv',
      isSeries: true,
      overview: (item.overview || '').trim() || generateCinematicOverview(item, 'tv')
    })));
}

function prepareKidsCartoonSeries(items) {
  const unique = new Map();
  for (const item of items) {
    if (item?.id && !unique.has(item.id)) unique.set(item.id, item);
  }

  return rankForTurkey(Array.from(unique.values())
    .filter(item => {
      const genres = (item.genre_ids || []).map(Number);
      return (item.poster_path || item.backdrop_path)
        && genres.includes(16)
        && (genres.includes(10751) || genres.includes(10762) || isKnownKidsCartoon(item))
        && !isEastAsianAnimation(item)
        && isItemKidSafe(item)
        && !isBlockedContent(item);
    })
    .map(item => ({
      ...item,
      type: 'tv',
      media_type: 'tv',
      isSeries: true,
      overview: (item.overview || '').trim() || generateCinematicOverview(item, 'tv')
    })));
}

async function fetchKidsCartoonsByPeriods(page, periods, sortBy) {
  const responses = await Promise.all(periods.map(([from, to]) =>
    tmdbFetch('/discover/tv', {
      sort_by: sortBy,
      page,
      language: 'tr-TR',
      with_genres: '16',
      without_genres: '18,27,53,80,99,10752,10764,10766,10767',
      'first_air_date.gte': from,
      'first_air_date.lte': to,
      include_adult: false
    })
  ));
  return prepareKidsCartoonSeries(responses.flatMap(response => response?.results || []));
}

export async function fetchKidsAnimationSeries(page = 1) {
  return fetchKidsCartoonsByPeriods(page, [
    ['2020-01-01', '2099-12-31'],
    ['2015-01-01', '2019-12-31']
  ], 'popularity.desc');
}

export async function fetchKidsClassicCartoonSeries(page = 1) {
  return fetchKidsCartoonsByPeriods(page, [
    ['2010-01-01', '2014-12-31'],
    ['2000-01-01', '2009-12-31'],
    ['1990-01-01', '1999-12-31'],
    ['1900-01-01', '1989-12-31']
  ], 'vote_count.desc');
}

export async function fetchAdultAnimationSeries(page = 1) {
  const [popularRes, acclaimedRes, trendingRes] = await Promise.all([
    tmdbFetch('/discover/tv', {
      sort_by: 'popularity.desc',
      page,
      language: 'tr-TR',
      with_genres: '16',
      without_genres: '10751,10762',
      'vote_count.gte': 80,
      include_adult: false
    }),
    tmdbFetch('/discover/tv', {
      sort_by: 'vote_count.desc',
      page,
      language: 'tr-TR',
      with_genres: '16',
      without_genres: '10751,10762',
      'vote_average.gte': 6.5,
      'vote_count.gte': 150,
      include_adult: false
    }),
    page === 1 ? tmdbFetch('/trending/tv/week', { language: 'tr-TR' }) : Promise.resolve(null)
  ]);

  const trendingAnimation = (trendingRes?.results || []).filter(item =>
    (item.genre_ids || []).includes(16)
  );
  const unique = new Map();
  for (const item of [...(popularRes?.results || []), ...(acclaimedRes?.results || []), ...trendingAnimation]) {
    if (item?.id && !unique.has(item.id)) unique.set(item.id, item);
  }

  return Array.from(unique.values())
    .filter(item => {
      const genres = (item.genre_ids || []).map(Number);
      return (item.poster_path || item.backdrop_path)
        && genres.includes(16)
        && !genres.includes(10751)
        && !genres.includes(10762)
        && !isEastAsianAnimation(item)
        && !isKnownKidsCartoon(item)
        && (page === 1 ? getAdultAnimationBoost(item) > 0 : true)
        && !isBlockedContent(item);
    })
    .map(item => {
      const popularity = Math.min(250, Number(item.popularity) || 0);
      const votes = Math.min(130, Math.log10((Number(item.vote_count) || 0) + 1) * 30);
      const rating = Math.max(0, (Number(item.vote_average) || 0) - 5) * 8;
      return {
        ...item,
        type: 'tv',
        media_type: 'tv',
        isSeries: true,
        overview: (item.overview || '').trim() || generateCinematicOverview(item, 'tv'),
        _adultAnimationScore: popularity + votes + rating + getAdultAnimationBoost(item)
      };
    })
    .sort((a, b) => b._adultAnimationScore - a._adultAnimationScore);
}

export async function fetchCartoonSeries(page = 1) {
  // TMDB caps a single discover query at 500 pages. Non-overlapping release
  // periods expose the full catalogue without recycling the same popular set.
  const periods = [
    ['2020-01-01', '2099-12-31'],
    ['2015-01-01', '2019-12-31'],
    ['2010-01-01', '2014-12-31'],
    ['2000-01-01', '2009-12-31'],
    ['1990-01-01', '1999-12-31'],
    ['1980-01-01', '1989-12-31'],
    ['1900-01-01', '1979-12-31']
  ];
  const responses = await Promise.all(periods.map(([from, to]) =>
    tmdbFetch('/discover/tv', {
      sort_by: 'vote_count.desc',
      page,
      language: 'tr-TR',
      with_genres: '16',
      without_genres: '27,80,53,99,10764,10766,10767',
      'first_air_date.gte': from,
      'first_air_date.lte': to,
      include_adult: false
    })
  ));

  const unique = new Map();
  for (const response of responses) {
    for (const item of response?.results || []) {
      if (item?.id && !unique.has(item.id)) unique.set(item.id, item);
    }
  }

  return Array.from(unique.values())
    .filter(item => {
      const genres = (item.genre_ids || []).map(Number);
      return (item.poster_path || item.backdrop_path)
        && genres.includes(16)
        && !genres.includes(99)
        && !isEastAsianAnimation(item)
        && !hasNonLatinCharacters(item.name || item.title || '')
        && !isBlockedContent(item);
    })
    .map(item => {
      const year = parseInt(String(item.first_air_date || '').slice(0, 4), 10) || 9999;
      const popularity = Math.min(220, Number(item.popularity) || 0);
      const votes = Math.min(115, Math.log10((Number(item.vote_count) || 0) + 1) * 27);
      const classicBonus = year <= 2018 ? 35 : 0;
      return {
        ...item,
        type: 'tv',
        media_type: 'tv',
        isSeries: true,
        overview: (item.overview || '').trim() || generateCinematicOverview(item, 'tv'),
        _cartoonScore: popularity + votes + classicBonus + getCartoonRecognitionBoost(item)
      };
    })
    .sort((a, b) => b._cartoonScore - a._cartoonScore);
}

export async function fetchKidsPopularMovies(page = 1) {
  // All-time most popular animated feature films with Turkish localization
  const trRes = await tmdbFetch('/discover/movie', {
    sort_by: 'vote_count.desc',
    page,
    language: 'tr-TR',
    with_genres: '16,10751',
    without_genres: '27,80,53,10752',
    'vote_count.gte': 40
  });
  if (!trRes || !trRes.results) return [];

  return trRes.results
    .filter(item => (item.poster_path || item.backdrop_path) && !isBlockedContent(item))
    .map(item => ({
      ...item,
      type: 'movie',
      media_type: 'movie',
      overview: (item.overview || '').trim() || generateCinematicOverview(item, 'movie')
    }));
}

export async function fetchKidsAdventures(page = 1) {
  const trRes = await tmdbFetch('/discover/movie', {
    sort_by: 'vote_average.desc',
    page,
    language: 'tr-TR',
    with_genres: '12,14,10751',
    'vote_count.gte': 150,
    without_genres: '27,80,53'
  });
  if (!trRes || !trRes.results) return [];

  return trRes.results
    .filter(item => (item.poster_path || item.backdrop_path) && !isBlockedContent(item))
    .map(item => ({
      ...item,
      type: 'movie',
      media_type: 'movie',
      overview: (item.overview || '').trim() || generateCinematicOverview(item, 'movie')
    }));
}

export async function fetchTrending(type = 'all', timeWindow = 'week', page = 1) {
  const [trRes, enRes] = await Promise.all([
    tmdbFetch(`/trending/${type}/${timeWindow}`, { page, language: 'tr-TR' }),
    tmdbFetch(`/trending/${type}/${timeWindow}`, { page, language: 'en-US' })
  ]);
  if (!trRes || !trRes.results) return [];

  const enMap = new Map((enRes?.results || []).map(i => [i.id, i.overview]));

  return trRes.results
    .filter(item => (item.poster_path || item.backdrop_path) && !isBlockedContent(item))
    .map(item => {
      const isTv = item.media_type === 'tv' || !!item.first_air_date;
      const t = isTv ? 'tv' : 'movie';
      const overview = (item.overview || '').trim();
      const enOverview = (enMap.get(item.id) || '').trim();

      return {
        ...item,
        type: t,
        media_type: t,
        overview: overview || enOverview || generateCinematicOverview(item, t)
      };
    });
}

export async function fetchPopularSeries(page = 1) {
  // All-time most popular and acclaimed series (Game of Thrones, Breaking Bad, Stranger Things, Lucifer, etc.)
  const trRes = await tmdbFetch('/discover/tv', {
    sort_by: 'vote_count.desc',
    page,
    language: 'tr-TR',
    'vote_count.gte': 300,
    without_genres: '16' // anime is handled in anime section
  });
  if (!trRes || !trRes.results) return [];

  return trRes.results
    .filter(item => (item.poster_path || item.backdrop_path) && !isBlockedContent(item))
    .map(item => {
      const overview = (item.overview || '').trim();
      return {
        ...item,
        type: 'tv',
        media_type: 'tv',
        overview: overview || generateCinematicOverview(item, 'tv')
      };
    });
}

export async function fetchPopularMovies(page = 1) {
  // All-time most popular movies (Inception, Interstellar, The Dark Knight, Avatar, Avengers, Titanic, etc.)
  const trRes = await tmdbFetch('/discover/movie', {
    sort_by: 'vote_count.desc',
    page,
    language: 'tr-TR',
    'vote_count.gte': 500
  });
  if (!trRes || !trRes.results) return [];

  return trRes.results
    .filter(item => (item.poster_path || item.backdrop_path) && !isBlockedContent(item))
    .map(item => {
      const overview = (item.overview || '').trim();
      return {
        ...item,
        type: 'movie',
        media_type: 'movie',
        overview: overview || generateCinematicOverview(item, 'movie')
      };
    });
}

export function hasNonLatinCharacters(text) {
  if (!text) return false;
  // Detects Japanese, Chinese, Korean, Arabic, Cyrillic, Thai, etc.
  const nonLatinRegex = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff66-\uff9f\u1100-\u11ff\u3130-\u318f\ua960-\ua97f\ud7b0-\ud7ff\u0600-\u06ff\u0400-\u04ff\u0e00-\u0e7f]/;
  return nonLatinRegex.test(text);
}

export async function fetchPopularAnime(page = 1) {
  // Live popularity plus a Turkey-specific recognition signal.
  const [trRes, enRes, classicRes, trendingRes] = await Promise.all([
    tmdbFetch('/discover/tv', {
      sort_by: 'popularity.desc',
      page,
      language: 'tr-TR',
      with_genres: '16',
      with_original_language: 'ja',
      'vote_count.gte': 50
    }),
    tmdbFetch('/discover/tv', {
      sort_by: 'popularity.desc',
      page,
      language: 'en-US',
      with_genres: '16',
      with_original_language: 'ja',
      'vote_count.gte': 50
    }),
    tmdbFetch('/discover/tv', {
      sort_by: 'vote_count.desc',
      page,
      language: 'tr-TR',
      with_genres: '16',
      with_original_language: 'ja',
      'vote_count.gte': 100
    }),
    page === 1 ? tmdbFetch('/trending/tv/week', { language: 'tr-TR' }) : Promise.resolve(null)
  ]);
  if (!trRes || !trRes.results) return [];

  const enMap = new Map((enRes?.results || []).map(i => [i.id, i.name || i.title]));

  const animeMap = new Map([...(trRes.results || []), ...(classicRes?.results || []), ...(trendingRes?.results || [])
    .filter(item => item.original_language === 'ja' && (item.genre_ids || []).includes(16))]
    .map(item => [item.id, item]));

  return rankForTurkey(Array.from(animeMap.values())
    .filter(item => (item.poster_path || item.backdrop_path) && !isBlockedContent(item))
    .map(item => {
      let displayName = item.name || item.title || '';
      // If Turkish name is Japanese/Kanji or non-Latin, use the clean English/Romaji name
      if (!displayName || hasNonLatinCharacters(displayName)) {
        displayName = enMap.get(item.id) || item.original_name || item.original_title || displayName;
      }
      if (item.id) registerAnimeId(item.id);
      return {
        ...item,
        name: displayName,
        title: displayName,
        type: 'anime',
        media_type: 'anime',
        isAnime: true,
        isSeries: true,
        overview: item.overview || generateCinematicOverview(item, 'tv')
      };
    }), { animeOnly: true });
}

export async function fetchKidsAnime(page = 1) {
  // Family & kid-friendly anime (Pokemon, Doraemon, Digimon, Studio Ghibli, Tsubasa, etc.)
  const [trRes, enRes] = await Promise.all([
    tmdbFetch('/discover/tv', {
      sort_by: 'popularity.desc',
      page,
      language: 'tr-TR',
      with_genres: '16,10762',
      with_original_language: 'ja',
      without_genres: '27,80,53,10752,18',
      'vote_count.gte': 10
    }),
    tmdbFetch('/discover/tv', {
      sort_by: 'popularity.desc',
      page,
      language: 'en-US',
      with_genres: '16,10762',
      with_original_language: 'ja',
      without_genres: '27,80,53,10752,18',
      'vote_count.gte': 10
    })
  ]);
  if (!trRes || !trRes.results) return [];

  const enMap = new Map((enRes?.results || []).map(i => [i.id, i.name || i.title]));

  return rankForTurkey(trRes.results
    .filter(item => (item.poster_path || item.backdrop_path) && !isBlockedContent(item))
    .map(item => {
      let displayName = item.name || item.title || '';
      if (!displayName || hasNonLatinCharacters(displayName)) {
        displayName = enMap.get(item.id) || item.original_name || item.original_title || displayName;
      }
      if (item.id) registerAnimeId(item.id);
      return {
        ...item,
        name: displayName,
        title: displayName,
        type: 'anime',
        media_type: 'anime',
        isAnime: true,
        isSeries: true,
        overview: item.overview || generateCinematicOverview(item, 'tv')
      };
    }), { animeOnly: true });
}

export async function fetchPopularDocumentaries(page = 1) {
  // All-time most popular & acclaimed documentaries (Planet Earth, Cosmos, Our Planet, Free Solo, etc.)
  const [movieRes, tvRes] = await Promise.all([
    tmdbFetch('/discover/movie', {
      sort_by: 'vote_count.desc',
      page,
      language: 'tr-TR',
      with_genres: '99',
      'vote_count.gte': 40
    }),
    tmdbFetch('/discover/tv', {
      sort_by: 'vote_count.desc',
      page,
      language: 'tr-TR',
      with_genres: '99',
      'vote_count.gte': 30
    })
  ]);

  const movieItems = (movieRes?.results || [])
    .filter(item => (item.poster_path || item.backdrop_path) && !isBlockedContent(item))
    .map(item => ({
      ...item,
      type: 'movie',
      media_type: 'movie',
      overview: (item.overview || '').trim() || generateCinematicOverview(item, 'movie')
    }));

  const tvItems = (tvRes?.results || [])
    .filter(item => (item.poster_path || item.backdrop_path) && !isBlockedContent(item))
    .map(item => ({
      ...item,
      type: 'tv',
      media_type: 'tv',
      overview: (item.overview || '').trim() || generateCinematicOverview(item, 'tv')
    }));

  // Combine and sort by vote_count descending
  return [...movieItems, ...tvItems].sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0));
}

export async function fetchKidsDocumentaries(page = 1) {
  // Fetch family-friendly documentaries (Documentary + Family genre)
  const movieRes = await tmdbFetch('/discover/movie', {
    sort_by: 'popularity.desc',
    page,
    language: 'tr-TR',
    with_genres: '99,10751',
    without_genres: '27,80,53,10752',
    'vote_count.gte': 10
  });
  
  // Also fetch animation documentaries as fallback
  const animDocRes = await tmdbFetch('/discover/movie', {
    sort_by: 'popularity.desc',
    page,
    language: 'tr-TR',
    with_genres: '99,16',
    without_genres: '27,80,53',
    'vote_count.gte': 5
  });

  const results1 = (movieRes?.results || []);
  const results2 = (animDocRes?.results || []);
  const seenIds = new Set();
  const combined = [];
  
  for (const item of [...results1, ...results2]) {
    if (item && item.id && !seenIds.has(item.id)) {
      seenIds.add(item.id);
      combined.push(item);
    }
  }

  // Extra filter: block any adult-sounding keywords
  const blockedWords = ['jackass', 'murder', 'killer', 'war', 'drug', 'crime', 'sex', 'violent', 'savaş', 'cinayet', 'uyuşturucu'];
  
  return combined
    .filter(item => {
      if (!(item.poster_path || item.backdrop_path) || isBlockedContent(item)) return false;
      const text = `${item.title || ''} ${item.name || ''} ${item.overview || ''}`.toLowerCase();
      return !blockedWords.some(kw => text.includes(kw));
    })
    .map(item => ({
      ...item,
      type: 'movie',
      media_type: 'movie',
      overview: item.overview || generateCinematicOverview(item, 'movie')
    }));
}

export async function fetchTopRated(type = 'tv', page = 1) {
  const [trRes, enRes] = await Promise.all([
    tmdbFetch(`/${type}/top_rated`, { page, language: 'tr-TR' }),
    tmdbFetch(`/${type}/top_rated`, { page, language: 'en-US' })
  ]);
  if (!trRes || !trRes.results) return [];

  const enMap = new Map((enRes?.results || []).map(i => [i.id, i.overview]));

  return Promise.all(
    trRes.results
      .filter(item => (item.poster_path || item.backdrop_path) && !isBlockedContent(item))
      .map(async (item) => {
        let overview = (item.overview || '').trim();
        const enOverview = (enMap.get(item.id) || '').trim();

        if (!overview || overview.length < 15) {
          if (enOverview && enOverview.length > 10) {
            overview = await translateToTurkish(enOverview);
          }
        }

        return {
          ...item,
          type,
          media_type: type,
          overview: overview || enOverview || generateCinematicOverview(item, type)
        };
      })
  );
}

export async function fetchDiscoverMedia({
  type = 'tv',
  genreId = null,
  page = 1,
  sortBy = 'popularity.desc',
  minRating = 0,
  isAnime = false,
  isDoc = false,
  yearMin = null,
  yearMax = null,
  withNetworks = null,
  withProviders = null
}) {
  const params = {
    sort_by: sortBy,
    page,
    language: 'tr-TR'
  };

  if (isAnime) {
    params.with_genres = genreId ? `16,${genreId}` : '16';
    params.with_original_language = 'ja';
  } else if (isDoc) {
    params.with_genres = genreId ? `99,${genreId}` : '99';
  } else if (genreId) {
    params.with_genres = genreId;
  }

  if (minRating > 0) {
    params['vote_average.gte'] = minRating;
    params['vote_count.gte'] = 40;
  }

  if (yearMin) {
    if (type === 'movie') {
      params['primary_release_date.gte'] = `${yearMin}-01-01`;
    } else {
      params['first_air_date.gte'] = `${yearMin}-01-01`;
    }
  }
  if (yearMax) {
    if (type === 'movie') {
      params['primary_release_date.lte'] = `${yearMax}-12-31`;
    } else {
      params['first_air_date.lte'] = `${yearMax}-12-31`;
    }
  }

  if (withNetworks) {
    if (type === 'tv') {
      params.with_networks = withNetworks;
    } else {
      params.with_watch_providers = withProviders || withNetworks;
      params.watch_region = 'TR';
    }
  }

  const endpoint = type === 'movie' ? '/discover/movie' : '/discover/tv';
  const res = await tmdbFetch(endpoint, params);
  const items = res?.results || [];

  return items
    .filter(item => (item.poster_path || item.backdrop_path) && !isBlockedContent(item))
    .map(item => {
      if (isAnime && item.id) registerAnimeId(item.id);
      return {
        ...item,
        type: isAnime ? 'anime' : type,
        media_type: isAnime ? 'anime' : type,
        isAnime: isAnime,
        isSeries: type === 'tv'
      };
    });
}

export async function fetchByGenre(type = 'tv', genreId, page = 1, sortBy = 'popularity.desc') {
  return fetchDiscoverMedia({ type, genreId, page, sortBy });
}

export function generateCinematicOverview(media, type = 'tv') {
  if (!media) return 'Sürükleyici atmosferi ve zengin hikaye örgüsüyle izleyicileri ekran başına kilitleyen etkileyici bir yapım.';

  const title = media.title || media.name || 'Bu yapım';
  const isTv = type === 'tv' || media.media_type === 'tv' || !!media.first_air_date || (media.seasons && media.seasons.length > 0) || !!media.number_of_seasons;
  const kind = isTv ? 'dizi' : 'film';

  // 1. Genres
  let genreNames = [];
  if (Array.isArray(media.genres) && media.genres.length > 0) {
    genreNames = media.genres.map(g => (typeof g === 'string' ? g : g.name)).filter(Boolean);
  }
  const genreText = genreNames.length > 0 ? genreNames.slice(0, 3).join(', ') : (isTv ? 'Dram ve Gerilim' : 'Sinema');

  // 2. Year
  const rawDate = media.release_date || media.first_air_date || (media.year ? String(media.year) : '');
  const yearText = rawDate ? ` ${rawDate.slice(0, 4)} yılında izleyiciyle buluşan ve` : '';

  // 3. Rating
  const rating = Number(media.vote_average || media.rating || 0);
  const ratingText = rating > 0
    ? `IMDb'de ${rating.toFixed(1)}/10 gibi başarılı bir puana sahip olan`
    : 'Eleştirmenler ve izleyiciler tarafından büyük beğeni toplayan';

  // 4. Cast / Actors
  let castText = '';
  const castList = media.credits?.cast || [];
  if (castList.length > 0) {
    const topActors = castList.slice(0, 3).map(a => a.name).filter(Boolean).join(', ');
    if (topActors) {
      castText = ` Başrollerinde ${topActors} gibi başarılı isimlerin yer aldığı`;
    }
  }

  // 5. Creator / Director
  let directorText = '';
  const directors = media.credits?.crew?.filter(c => c.job === 'Director').map(d => d.name) || [];
  const creators = media.created_by?.map(c => c.name) || [];
  const keyPerson = directors[0] || creators[0];
  if (keyPerson) {
    directorText = ` ${keyPerson} imzalı`;
  }

  // 6. Tagline
  let taglineText = '';
  if (media.tagline && media.tagline.trim().length > 6) {
    taglineText = ` "${media.tagline.trim()}" temasıyla dikkat çeken yapım,`;
  }

  return `${title}, ${genreText} türünde öne çıkan${yearText}${directorText}${castText} etkileyici bir ${kind} deneyimi sunuyor.${taglineText} ${ratingText} yapım, beklenmedik ters köşeleri, derin karakter gelişimleri ve soluksuz temposuyla izleyenlere unutulmaz anlar vadediyor.`;
}

export async function fetchMediaDetails(type = 'tv', id) {
  let res = await tmdbFetch(
    `/${type}/${id}`,
    {
      // external_ids → IMDb ID (altyazı arama ve TVmaze yayın takvimi için gerekir)
      append_to_response: 'credits,similar,recommendations,videos,external_ids',
      language: 'tr-TR'
    },
    // En ağır TMDB çağrısı: mobil bağlantıda 3 sn yetmiyor, "içerik yok"a
    // dönmesin diye geniş bir tavan veriliyor.
    { timeoutMs: 9000 }
  );

  // Ağır isteği alamadıysak içeriği kaybetmeyelim: yalın hâliyle bir kez daha
  // dene. Detay ekranı oyuncusuz/önerisiz de açılsın; "İçerik bulunamadı"
  // ekranı yalnız içerik GERÇEKTEN yoksa görünsün.
  if (!res) {
    res = await tmdbFetch(`/${type}/${id}`, { language: 'tr-TR' }, { timeoutMs: 9000 });
  }
  if (!res) return null;

  const isAnimeMedia = (res.original_language === 'ja' || (Array.isArray(res.origin_country) && res.origin_country.includes('JP'))) &&
    Array.isArray(res.genres) && res.genres.some(g => g.id === 16 || /anim/i.test(g.name));
  if (isAnimeMedia && res.id) {
    registerAnimeId(res.id);
  }

  // 1. Overview Fallback & Auto-Translation to Turkish (Rich cinematic synopsis)
  let trOverview = (res.overview || '').trim();
  if (!trOverview || trOverview.length < 180) {
    try {
      const enRes = await tmdbFetch(`/${type}/${id}`, { language: 'en-US' });
      if (enRes && enRes.overview && enRes.overview.trim().length > trOverview.length + 30) {
        const translated = await translateToTurkish(enRes.overview.trim());
        if (translated && translated.length > trOverview.length) {
          res.overview = translated;
        }
      }
    } catch (e) {
      console.warn('Overview translation fallback error:', e);
    }
  }

  // If overview is still missing or very short, dynamically generate a rich cinematic synopsis!
  if (!res.overview || res.overview.trim().length < 20) {
    res.overview = generateCinematicOverview(res, type);
  }

  // 2. Videos / Trailer Fallback
  let videosList = res.videos?.results || [];
  const uniqueYoutubeVideos = new Set(videosList.filter(v => v.site === 'YouTube' && v.key).map(v => v.key));
  if (uniqueYoutubeVideos.size < 4) {
    try {
      const [enVideos, internationalVideos] = await Promise.all([
        tmdbFetch(`/${type}/${id}/videos`, { language: 'en-US' }).catch(() => null),
        tmdbFetch(`/${type}/${id}/videos`, { include_video_language: 'tr,en,ja,ko,null' }).catch(() => null)
      ]);
      const extraVideos = [...(enVideos?.results || []), ...(internationalVideos?.results || [])]
        .filter(video => video.site === 'YouTube' && video.key && !uniqueYoutubeVideos.has(video.key) && uniqueYoutubeVideos.add(video.key));
      if (extraVideos.length) {
        res.videos = res.videos || {};
        res.videos.results = [...videosList, ...extraVideos];
      }
    } catch (_) {}
  }

  // 3. IMDb puanı — sunucu ucundan, KISA tavanla ve arayüzü bekletmeden.
  //    Ulaşamazsak puan alanı boş kalır; detay ekranı bundan etkilenmez.
  try {
    res.imdbRating = await imdbPuaniniAl(res.id, type, { timeoutMs: 2500 });
  } catch (_) {
    res.imdbRating = null;
  }

  return res;
}

const trailerRequestCache = new Map();

function scoreTrailer(video, language) {
  if (!video || video.site !== 'YouTube' || !video.key) return -1;
  const typeScores = {
    Trailer: 500,
    Teaser: 360,
    Promo: 280,
    'Opening Credits': 240,
    Clip: 160,
    Featurette: 100
  };
  let score = typeScores[video.type] || 50;
  if (video.official === true) score += 1000;
  if (language === 'tr') score += 50;
  else if (language === 'en') score += 25;
  else if (language === 'ja') score += 15;
  if (/official|resmi|final trailer|main trailer|tanıtım|fragman/i.test(video.name || '')) score += 80;
  if (/fan|concept|reaction|breakdown/i.test(video.name || '')) score -= 800;
  return score;
}

export function fetchMediaTrailer(type = 'tv', id, fallbackTitle = '') {
  if (getUserSettings().trailersEnabled === false) return Promise.resolve(null);
  const cacheKey = `${type}:${id}`;
  if (trailerRequestCache.has(cacheKey)) return trailerRequestCache.get(cacheKey);

  const request = (async () => {
    try {
      // Fetch Turkish, English, Japanese (anime), Korean, and universal (null) videos together
      const [trRes, enRes, multiRes] = await Promise.all([
        tmdbFetch(`/${type}/${id}/videos`, { language: 'tr-TR' }).catch(() => null),
        tmdbFetch(`/${type}/${id}/videos`, { language: 'en-US' }).catch(() => null),
        tmdbFetch(`/${type}/${id}/videos`, { include_video_language: 'tr,en,ja,ko,null' }).catch(() => null)
      ]);

      const seenKeys = new Set();
      const candidates = [];

      const addVideos = (list, lang) => {
        if (!Array.isArray(list)) return;
        for (const v of list) {
          if (v && v.key && !seenKeys.has(v.key)) {
            seenKeys.add(v.key);
            candidates.push({ video: v, language: lang || v.iso_639_1 || 'en' });
          }
        }
      };

      addVideos(trRes?.results, 'tr');
      addVideos(enRes?.results, 'en');
      addVideos(multiRes?.results, '');

      candidates.sort((a, b) => scoreTrailer(b.video, b.language) - scoreTrailer(a.video, a.language));
      const trailer = candidates.find(entry => scoreTrailer(entry.video, entry.language) >= 0)?.video;

      if (trailer?.key) {
        const cleanKey = trailer.key.trim();
        const encodedKey = encodeURIComponent(cleanKey);
        return {
          key: cleanKey,
          name: trailer.name || 'Resmi Fragman',
          site: trailer.site,
          type: trailer.type,
          embedUrl: `https://www.youtube.com/embed/${encodedKey}?autoplay=1&rel=0&modestbranding=1&playsinline=1`,
          watchUrl: `https://www.youtube.com/watch?v=${encodedKey}`
        };
      }

      // Fallback for animations/cartoons with no TMDB video records (e.g. Ben 10)
      if (fallbackTitle && typeof fallbackTitle === 'string' && fallbackTitle.trim().length > 1) {
        const cleanTitle = fallbackTitle.trim();
        const searchQ = `${cleanTitle} Fragman`;
        return {
          key: '',
          name: `${cleanTitle} Tanıtım`,
          site: 'YouTube',
          type: 'Trailer',
          embedUrl: `https://www.youtube.com/embed?listType=search&list=${encodeURIComponent(searchQ)}&autoplay=1&rel=0`,
          watchUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQ)}`
        };
      }
    } catch (err) {
      console.error('fetchMediaTrailer error:', err);
    }
    return null;
  })();

  trailerRequestCache.set(cacheKey, request);
  request.then(result => {
    if (!result) trailerRequestCache.delete(cacheKey);
  });
  return request;
}

export async function fetchSeasonDetails(tvId, seasonNumber = 1) {
  const trRes = await tmdbFetch(`/tv/${tvId}/season/${seasonNumber}`, { language: 'tr-TR' });
  if (!trRes || !trRes.episodes) return trRes;

  const enRes = await tmdbFetch(`/tv/${tvId}/season/${seasonNumber}`, { language: 'en-US' });

  await Promise.all(trRes.episodes.map(async (ep, idx) => {
    let overviewText = ep.overview ? ep.overview.trim() : '';

    if (!overviewText || overviewText.length < 5) {
      if (enRes && enRes.episodes && enRes.episodes[idx] && enRes.episodes[idx].overview) {
        overviewText = enRes.episodes[idx].overview;
      }
    }

    if (overviewText && (!ep.overview || ep.overview.length < 5)) {
      ep.overview = await translateToTurkish(overviewText);
    }
  }));

  return trRes;
}

/** Tek bir bölümün detayını çek (recap için önceki bölüm overview'i) */
export async function fetchEpisodeDetails(tvId, seasonNumber, episodeNumber) {
  // Önce TR dili dene
  const trRes = await tmdbFetch(`/tv/${tvId}/season/${seasonNumber}/episode/${episodeNumber}`, { language: 'tr-TR' });
  if (trRes && trRes.overview && trRes.overview.trim().length > 0) {
    return { overview: trRes.overview.trim(), source: 'tr' };
  }

  // TR'de yoksa EN dili dene
  const enRes = await tmdbFetch(`/tv/${tvId}/season/${seasonNumber}/episode/${episodeNumber}`, { language: 'en-US' });
  if (enRes && enRes.overview && enRes.overview.trim().length > 0) {
    const translated = await translateToTurkish(enRes.overview.trim());
    if (translated && translated.trim().length > 0) {
      return { overview: translated.trim(), source: 'en->tr' };
    }
    return { overview: enRes.overview.trim(), source: 'en' };
  }

  return { overview: '', source: 'none' };
}

export async function searchMulti(query, page = 1) {
  if (!query || !query.trim()) return [];
  // Turkce buyuk 'İ' harfi JS .toLowerCase() ile 'i\u0307' (bozuk Unicode) uretir ve TMDB 0 doner!
  // Turkce sorguda toLocaleLowerCase('tr-TR'), Ingilizce sorguda 'İ'->'i' + toLowerCase kullanilir.
  const rawTrim = query.trim();
  const trQuery = rawTrim.toLocaleLowerCase('tr-TR').normalize('NFC');
  const enQuery = rawTrim.replace(/İ/g, 'i').toLowerCase().normalize('NFC');

  // 1. Parallel search in Turkish and English to catch multi-language queries (e.g. "Demon Slayer", "SİHİR", "IRON MAN")
  const [trRes, enRes, tvRes] = await Promise.all([
    tmdbFetch('/search/multi', { query: trQuery, page, language: 'tr-TR', include_adult: false }),
    tmdbFetch('/search/multi', { query: enQuery, page, language: 'en-US', include_adult: false }),
    tmdbFetch('/search/tv', { query: trQuery, page, language: 'tr-TR', include_adult: false })
  ]);

  const itemsMap = new Map();

  const addItems = (list) => {
    if (!Array.isArray(list)) return;
    for (const item of list) {
      if (!item || !item.id || item.media_type === 'person') continue;
      if (!item.poster_path && !item.backdrop_path) continue;
      if (isBlockedContent(item)) continue;
      const isTv = item.media_type === 'tv' || (!item.media_type && (!!item.first_air_date || (item.name && !item.title)));
      const key = `${isTv ? 'tv' : 'movie'}_${item.id}`;
      if (!itemsMap.has(key)) {
        itemsMap.set(key, {
          ...item,
          type: isTv ? 'tv' : 'movie',
          media_type: isTv ? 'tv' : 'movie'
        });
      }
    }
  };

  addItems(trRes?.results);
  addItems(enRes?.results);
  addItems(tvRes?.results);

  const allResults = Array.from(itemsMap.values());

  // Smart relevance & popularity sorting (real high-vote releases ALWAYS beat unreleased <20-vote duplicates)
  const todayIso = new Date().toISOString().slice(0, 10);
  allResults.sort((a, b) => {
    const titleA = (a.title || a.name || a.original_title || a.original_name || '').toLocaleLowerCase('tr-TR');
    const titleB = (b.title || b.name || b.original_title || b.original_name || '').toLocaleLowerCase('tr-TR');

    const exactA = (titleA === trQuery || titleA === enQuery) ? 100 : ((titleA.startsWith(trQuery) || titleA.startsWith(enQuery)) ? 50 : 0);
    const exactB = (titleB === trQuery || titleB === enQuery) ? 100 : ((titleB.startsWith(trQuery) || titleB.startsWith(enQuery)) ? 50 : 0);

    const votesA = Number(a.vote_count || 0);
    const votesB = Number(b.vote_count || 0);
    const dateA = String(a.release_date || a.first_air_date || '');
    const dateB = String(b.release_date || b.first_air_date || '');
    const futurePenaltyA = (dateA && dateA > todayIso && votesA < 20) ? -75 : 0;
    const futurePenaltyB = (dateB && dateB > todayIso && votesB < 20) ? -75 : 0;

    const scoreA = exactA + Math.min(180, Math.log10(1 + votesA) * 40) + (a.popularity || 0) * 0.4 + futurePenaltyA;
    const scoreB = exactB + Math.min(180, Math.log10(1 + votesB) * 40) + (b.popularity || 0) * 0.4 + futurePenaltyB;

    return scoreB - scoreA;
  });

  return allResults;
}

export const GENRE_MAP_TV = {
  ACTION_ADVENTURE: 10759,
  ANIMATION: 16,
  COMEDY: 35,
  CRIME: 80,
  DOCUMENTARY: 99,
  DRAMA: 18,
  FAMILY: 10751,
  KIDS: 10762,
  MYSTERY: 9648,
  NEWS: 10763,
  REALITY: 10764,
  SCI_FI_FANTASY: 10765,
  SOAP: 10766,
  TALK: 10767,
  WAR_POLITICS: 10768,
  WESTERN: 37
};

export const GENRE_MAP_MOVIE = {
  ACTION: 28,
  ADVENTURE: 12,
  ANIMATION: 16,
  COMEDY: 35,
  CRIME: 80,
  DOCUMENTARY: 99,
  DRAMA: 18,
  FAMILY: 10751,
  FANTASY: 14,
  HISTORY: 36,
  HORROR: 27,
  MUSIC: 10402,
  MYSTERY: 9648,
  ROMANCE: 10749,
  SCI_FI: 878,
  TV_MOVIE: 10770,
  THRILLER: 53,
  WAR: 10752,
  WESTERN: 37
};

export async function fetchPersonDetails(personId) {
  if (!personId) return null;
  const data = await tmdbFetch(`/person/${personId}`, {
    language: 'tr-TR',
    append_to_response: 'combined_credits'
  });
  if (!data || !data.biography || data.biography.trim().length === 0) {
    const enData = await tmdbFetch(`/person/${personId}`, {
      language: 'en-US',
      append_to_response: 'combined_credits'
    });
    if (enData) {
      if (data) {
        data.biography = enData.biography;
        if (!data.combined_credits && enData.combined_credits) {
          data.combined_credits = enData.combined_credits;
        }
      } else {
        return enData;
      }
    }
  }
  return data;
}

/**
 * "Çünkü bunu izledin" kişisel satır önerileri (Netflix Öneri #1 — personalRails.js çekirdeği).
 * TMDB /{tur}/{id}/recommendations; çıktı diğer Ana Sayfa satırlarıyla aynı normalize
 * biçimdedir (type/media_type set edilir). anime → tv olarak çekilir (DetailView normalizasyonu).
 * Ağ hatasında/idsiz her zaman [] döner, atmaz.
 */
export async function fetchRecommendations(type = 'tv', tmdbId, page = 1) {
  const t = type === 'movie' ? 'movie' : 'tv';
  const id = Number(tmdbId);
  if (!Number.isFinite(id) || id <= 0) return [];
  const data = await tmdbFetch(`/${t}/${id}/recommendations`, { page, language: 'tr-TR' });
  if (!data || !Array.isArray(data.results)) return [];
  return data.results
    .filter(item => item && (item.poster_path || item.backdrop_path) && !isBlockedContent(item))
    .map(item => ({ ...item, type: t, media_type: t }));
}

/**
 * Hafif görsel/künye isteği — "Kanalım" kartları için poster + arka plan.
 * Ağır detay çağrısından (credits+similar+videos+çeviri) farklı olarak tek
 * uç nokta okur; sonuç modül belleğinde tutulur (aynı içerik iki kez istenmez).
 * Ağ hatasında null döner, atmaz.
 *
 * @param {'tv'|'movie'} type
 * @param {string|number} id
 * @returns {Promise<{id:number, ad:string, poster_path:string, backdrop_path:string,
 *   overview:string, puan:number, yil:string, turler:string[], sureDk:number|null}|null>}
 */
const GORSEL_CACHE = new Map();
export async function fetchMediaArtwork(type = 'tv', id) {
  const tur = type === 'movie' ? 'movie' : 'tv';
  const anahtar = `${tur}:${id}`;
  if (GORSEL_CACHE.has(anahtar)) return GORSEL_CACHE.get(anahtar);
  if (!id) return null;
  let res = null;
  try {
    res = await tmdbFetch(`/${tur}/${id}`, { language: 'tr-TR' }, { timeoutMs: 7000 });
  } catch (_) {
    res = null;
  }
  if (!res) return null;
  const yilHam = res.release_date || res.first_air_date || '';
  const sure = Number(res.runtime) || (Array.isArray(res.episode_run_time) ? Number(res.episode_run_time[0]) : 0) || null;
  const cikti = {
    id: res.id != null ? res.id : id,
    ad: res.title || res.name || '',
    poster_path: res.poster_path || '',
    backdrop_path: res.backdrop_path || '',
    overview: String(res.overview || '').trim(),
    puan: Number(res.vote_average) || 0,
    yil: yilHam ? String(yilHam).slice(0, 4) : '',
    turler: Array.isArray(res.genres) ? res.genres.map((g) => g && g.name).filter(Boolean) : [],
    sureDk: sure
  };
  GORSEL_CACHE.set(anahtar, cikti);
  return cikti;
}

/**
 * "Yakında" rail'i için TMDB /movie/upcoming + /tv/on_the_air. Mevcut
 * tmdbFetch anahtar rotasyonu/geri-deneme deseniyle çekilir; çıktı diğer Ana
 * Sayfa satırlarıyla aynı normalize biçimdedir (type/media_type; anime → tv).
 * Ağ hatasında/boş sonuçta [] döner, atmaz.
 */
export async function fetchUpcoming(page = 1) {
  const [movieRes, tvRes] = await Promise.all([
    tmdbFetch('/movie/upcoming', { page, language: 'tr-TR' }),
    tmdbFetch('/tv/on_the_air', { page, language: 'tr-TR' })
  ]);
  const combined = [...(movieRes?.results || []), ...(tvRes?.results || [])];
  const unique = new Map();
  for (const item of combined) {
    if (item && item.id && !unique.has(item.id)) unique.set(item.id, item);
  }
  return Array.from(unique.values())
    .filter(item => (item.poster_path || item.backdrop_path) && !isBlockedContent(item))
    .map(item => {
      const isTv = item.media_type === 'tv' || !!item.first_air_date;
      const t = isTv ? 'tv' : 'movie';
      return {
        ...item,
        type: t,
        media_type: t,
        overview: (item.overview || '').trim() || generateCinematicOverview(item, t)
      };
    });
}
