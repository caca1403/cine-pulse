/* ==========================================================================
   CinePulse Studio - Instant Browse Snapshots & Idle Warmup
   Compact localStorage snapshots for 0ms first-paint in browse views.
   Safe in Node test environments (no window/localStorage required).
   ========================================================================== */

const SNAP_PREFIX = 'cp_browse_snap_v1_';
const MAX_ITEMS = 40;
let _warmupTimer = null;

function getStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined') {
      const desc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
      if (desc && 'value' in desc && desc.value) {
        return desc.value;
      }
    }
  } catch (_) {}
  return null;
}

/**
 * Returns a compact card object suitable for localStorage caching,
 * or null if the item is missing or lacks an id.
 */
export function slimSnapshotItem(item) {
  if (!item || !item.id) return null;
  return {
    id: item.id,
    title: item.title,
    name: item.name,
    original_title: item.original_title,
    original_name: item.original_name,
    poster_path: item.poster_path,
    backdrop_path: item.backdrop_path,
    vote_average: item.vote_average,
    release_date: item.release_date,
    first_air_date: item.first_air_date,
    genre_ids: Array.isArray(item.genre_ids) ? [...item.genre_ids] : item.genre_ids,
    original_language: item.original_language,
    media_type: item.media_type,
    type: item.type,
    isAnime: item.isAnime,
    isSeries: item.isSeries
  };
}

/**
 * Reads a browse snapshot from localStorage.
 * Returns { items, savedAt, isFresh } or null if missing, corrupt, or expired.
 */
export function readBrowseSnapshot(
  key,
  { maxAgeMs = 24 * 60 * 60 * 1000, freshMs = 10 * 60 * 1000 } = {}
) {
  if (!key) return null;
  const storage = getStorage();
  if (!storage) return null;
  try {
    const raw = storage.getItem(`${SNAP_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      !Array.isArray(parsed.items) ||
      typeof parsed.savedAt !== 'number' ||
      !Number.isFinite(parsed.savedAt)
    ) {
      return null;
    }
    const age = Date.now() - parsed.savedAt;
    if (age > maxAgeMs) return null;
    return {
      items: parsed.items,
      savedAt: parsed.savedAt,
      isFresh: age <= freshMs
    };
  } catch (_) {
    return null;
  }
}

/**
 * Writes up to 40 slimmed items with savedAt: Date.now() to localStorage.
 */
export function writeBrowseSnapshot(key, items) {
  if (!key || !Array.isArray(items)) return false;
  const storage = getStorage();
  if (!storage) return false;
  try {
    const slimmed = items.map(slimSnapshotItem).filter(Boolean).slice(0, MAX_ITEMS);
    if (slimmed.length === 0) return false;
    storage.setItem(
      `${SNAP_PREFIX}${key}`,
      JSON.stringify({ items: slimmed, savedAt: Date.now() })
    );
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Schedules a single idle warmup 3500ms after boot, sequentially warming page 1
 * for each [type, fn] in fetchers if its snapshot is not already fresh.
 * Never throws.
 */
export function schedulePageWarmup({ isKid = false, fetchers = {} } = {}) {
  try {
    if (_warmupTimer) {
      clearTimeout(_warmupTimer);
      _warmupTimer = null;
    }
    const entries = Object.entries(fetchers || {});
    if (entries.length === 0) return;

    const runWarmup = async () => {
      try {
        for (const [type, fn] of entries) {
          if (typeof fn !== 'function') continue;
          const snapKey = isKid ? `${type}_kids` : type;
          if (readBrowseSnapshot(snapKey)?.isFresh === true) continue;
          try {
            const result = await fn(1);
            if (Array.isArray(result) && result.length > 0) {
              writeBrowseSnapshot(snapKey, result);
            }
          } catch (_) {
            // Individual fetcher failures never block remaining warmups
          }
        }
      } catch (_) {}
    };

    _warmupTimer = setTimeout(() => {
      _warmupTimer = null;
      try {
        if (typeof requestIdleCallback === 'function') {
          requestIdleCallback(() => {
            runWarmup();
          }, { timeout: 2000 });
        } else {
          runWarmup();
        }
      } catch (_) {
        runWarmup();
      }
    }, 3500);
  } catch (_) {}
}
