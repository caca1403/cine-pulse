import { TUR_ADLARI, turKimlikleri } from './zevkProfili.js';

export const DISMISSED_STORAGE_KEY = 'cp_rec_dismissed_v1';
export const TASTE_SEEDS_STORAGE_KEY = 'cp_rec_taste_seeds_v1';

export const MOOD_FILTERS = Object.freeze([
  { id: 'all', label: 'Tümü', icon: 'sparkles' },
  { id: 'high_rated', label: '8.0+ Puan', icon: 'star' },
  { id: 'series', label: 'Sürükleyici Diziler', icon: 'tv-2' },
  { id: 'movies', label: 'Filmler', icon: 'film' },
  { id: 'fresh', label: 'Yeni Çıkanlar', icon: 'flame' },
  { id: 'hidden_gems', label: 'Gizli Cevherler', icon: 'gem' }
]);

export const TASTE_SEED_GENRES = Object.freeze([
  { id: 878, label: 'Bilim Kurgu' },
  { id: 53, label: 'Gerilim' },
  { id: 80, label: 'Suç' },
  { id: 18, label: 'Dram' },
  { id: 28, label: 'Aksiyon' },
  { id: 35, label: 'Komedi' },
  { id: 9648, label: 'Gizem' },
  { id: 27, label: 'Korku' },
  { id: 16, label: 'Animasyon' },
  { id: 14, label: 'Fantastik' },
  { id: 12, label: 'Macera' },
  { id: 99, label: 'Belgesel' }
]);

export function medyaTipi(oge) {
  const tipler = [oge?.media_type, oge?.type].map((tip) => String(tip || '').toLowerCase());
  if (tipler.includes('movie')) return 'movie';
  if (tipler.includes('tv') || tipler.includes('anime')) return 'tv';
  if (oge?.first_air_date || oge?.number_of_seasons || oge?.isSeries) return 'tv';
  return 'movie';
}

export function medyaAnahtari(oge) {
  if (!oge || oge.id == null) return '';
  return `${medyaTipi(oge)}:${String(oge.id)}`;
}

export function ogeYili(oge) {
  const raw = String(oge?.release_date || oge?.first_air_date || '');
  const match = raw.match(/^(\d{4})/);
  return match ? Number(match[1]) : 0;
}

/**
 * Computes an honest deterministic 65–99% Match Score from real genre affinity,
 * TMDB vote_average/vote_count confidence, recency, and seed similarity.
 */
export function eslesmePuaniHesapla(item, profil, { dismissedGenres = [], seedMatch = false } = {}) {
  if (!item) return 65;

  const turAgirlik = profil?.turAgirlik && typeof profil.turAgirlik === 'object' ? profil.turAgirlik : {};
  const turler = turKimlikleri(item);

  // 1. Genre affinity (0..18 pts)
  let genreScore = 0;
  if (turler.length > 0) {
    const weights = turler.map((id) => Number(turAgirlik[id]) || 0);
    const maxW = Math.max(...weights);
    const avgW = weights.reduce((a, b) => a + b, 0) / weights.length;
    const combinedW = maxW * 0.65 + avgW * 0.35;
    genreScore = combinedW * 18;
  }

  // 2. TMDB vote_average & vote_count confidence (0..11 pts)
  const voteAvg = Math.max(0, Math.min(10, Number(item.vote_average) || 0));
  const voteCount = Math.max(0, Number(item.vote_count) || 0);
  const confidence = Math.min(1, Math.log10(voteCount + 10) / 3.2); // ~1.0 at 1500+ votes
  const normalizedRating = Math.max(0, Math.min(1, (voteAvg - 5.0) / 4.2));
  const ratingScore = normalizedRating * confidence * 11;

  // 3. Recency boost (0..3 pts)
  const year = ogeYili(item);
  let recencyScore = 0;
  if (year >= 2023) recencyScore = 3;
  else if (year >= 2019) recencyScore = 2;
  else if (year >= 2012) recencyScore = 1;

  // 4. Direct seed similarity bonus (+7 pts)
  const seedBonus = seedMatch ? 7 : 0;

  // 5. Dismissed genre penalty (up to -8 pts)
  let penalty = 0;
  const dismissedSet = dismissedGenres instanceof Set
    ? dismissedGenres
    : new Set(Array.isArray(dismissedGenres) ? dismissedGenres.map(Number) : []);
  if (dismissedSet.size > 0 && turler.length > 0) {
    const overlap = turler.filter((id) => dismissedSet.has(id)).length;
    penalty = Math.min(8, overlap * 4);
  }

  const raw = 66 + genreScore + ratingScore + recencyScore + seedBonus - penalty;
  return Math.max(65, Math.min(99, Math.round(raw)));
}

/**
 * Filters recommendation items by mood pill.
 */
export function modFiltrele(items, mod = 'all') {
  const list = Array.isArray(items) ? items.filter((x) => x && x.id != null) : [];
  switch (mod) {
    case 'high_rated':
      return list.filter((item) => Number(item.vote_average) >= 7.8);
    case 'series':
      return list.filter((item) => medyaTipi(item) === 'tv');
    case 'movies':
      return list.filter((item) => medyaTipi(item) === 'movie');
    case 'fresh':
      return list.filter((item) => ogeYili(item) >= 2023);
    case 'hidden_gems':
      return list.filter((item) => Number(item.vote_average) >= 7.4 && Number(item.popularity || 0) < 80);
    case 'all':
    default:
      return list;
  }
}

/**
 * Excludes items that the user explicitly dismissed ("İlgilenmiyorum").
 */
export function reddedilenleriAyikla(items, dismissedIds = []) {
  const list = Array.isArray(items) ? items : [];
  const set = dismissedIds instanceof Set
    ? dismissedIds
    : new Set((Array.isArray(dismissedIds) ? dismissedIds : []).map(String));
  if (set.size === 0) return list;

  return list.filter((item) => {
    if (!item || item.id == null) return false;
    const key = medyaAnahtari(item);
    const rawId = String(item.id);
    return !set.has(key) && !set.has(rawId);
  });
}

/**
 * Picks top recent favorite/watched/completed items to drive "Because You Watched" rows.
 */
export function tohumlariSec({ favoriler = [], tamamlanan = [], gecmis = [] } = {}, limit = 2) {
  const sortRecent = (arr) => (Array.isArray(arr) ? arr : [])
    .filter((x) => x && x.id != null && (x.title || x.name))
    .slice()
    .sort((a, b) => (Number(b.lastWatchedAt || b.addedAt) || 0) - (Number(a.lastWatchedAt || a.addedAt) || 0));

  const seen = new Set();
  const out = [];
  for (const item of [...sortRecent(favoriler), ...sortRecent(tamamlanan), ...sortRecent(gecmis)]) {
    const key = medyaAnahtari(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Generates a transparent reason chip for a recommended item.
 */
export function eslesmeNedeniMetni(item, profil, seedTitle = '') {
  if (seedTitle) return `${seedTitle} izlediğin için`;
  const turler = turKimlikleri(item);
  const turAgirlik = profil?.turAgirlik || {};
  const matched = turler
    .filter((id) => Number(turAgirlik[id]) > 0.25 && TUR_ADLARI[id])
    .sort((a, b) => (Number(turAgirlik[b]) || 0) - (Number(turAgirlik[a]) || 0))
    .slice(0, 2)
    .map((id) => TUR_ADLARI[id]);

  if (matched.length > 0) return `${matched.join(' · ')} zevkine göre`;
  if (Number(item?.vote_average) >= 8.0) return 'Yüksek izleyici puanıyla öne çıkıyor';
  return 'Zevk profilinle uyumlu seçki';
}

function safeStorage() {
  try {
    return typeof localStorage !== 'undefined' ? localStorage : null;
  } catch {
    return null;
  }
}

export function getDismissedRecs(storageKey = DISMISSED_STORAGE_KEY) {
  const ls = safeStorage();
  if (!ls) return [];
  try {
    const parsed = JSON.parse(ls.getItem(storageKey) || '[]');
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export function addDismissedRec(item, storageKey = DISMISSED_STORAGE_KEY) {
  const key = typeof item === 'string' ? item : medyaAnahtari(item);
  if (!key) return getDismissedRecs(storageKey);
  const current = getDismissedRecs(storageKey);
  if (!current.includes(key)) {
    current.push(key);
    const trimmed = current.slice(-200);
    const ls = safeStorage();
    if (ls) {
      try { ls.setItem(storageKey, JSON.stringify(trimmed)); } catch {}
    }
    return trimmed;
  }
  return current;
}

export function getTasteSeeds(storageKey = TASTE_SEEDS_STORAGE_KEY) {
  const ls = safeStorage();
  if (!ls) return [];
  try {
    const parsed = JSON.parse(ls.getItem(storageKey) || '[]');
    return Array.isArray(parsed) ? parsed.map(Number).filter((n) => Number.isFinite(n) && n > 0) : [];
  } catch {
    return [];
  }
}

export function saveTasteSeeds(genreIds, storageKey = TASTE_SEEDS_STORAGE_KEY) {
  const clean = [...new Set((Array.isArray(genreIds) ? genreIds : []).map(Number).filter((n) => Number.isFinite(n) && n > 0))].slice(0, 5);
  const ls = safeStorage();
  if (ls) {
    try { ls.setItem(storageKey, JSON.stringify(clean)); } catch {}
  }
  return clean;
}
