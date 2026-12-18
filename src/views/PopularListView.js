import { renderIcons } from '../services/kabuk/icons.js';
/* ==========================================================================
   CinePulse Studio - Ultra-Fast Infinite Scrolling View
   Progressive 3-page parallel fetching with instant first-paint rendering.
   ========================================================================== */

import { fetchPopularSeries, fetchPopularMovies, fetchPopularAnime, fetchPopularDocumentaries, fetchKidsPopularSeries, fetchKidsPopularMovies, fetchKidsDocumentaries, fetchKidsAnime, fetchCartoonSeries } from '../services/icerik/tmdbApi.js';
import { renderMediaCard, attachMediaCardEvents } from '../components/ui/MediaCard.js';
import { isKidProfileActive } from '../services/altyapi/storage.js';
import { readBrowseSnapshot, writeBrowseSnapshot } from '../services/kabuk/browseSnapshot.js';

// In-memory cache per category — resets on each fresh view render
const popularListCache = {};

function findScrollRoot(el) {
  let cur = el?.parentElement;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const overflowY = getComputedStyle(cur).overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

function getCache(type) {
  const isKid = isKidProfileActive();
  const cacheKey = isKid ? `${type}_kids` : type;
  if (!popularListCache[cacheKey] || popularListCache[cacheKey].stale) {
    popularListCache[cacheKey] = { allItems: [], seenIds: new Set(), nextPage: 1, isExhausted: false, stale: false };
  }
  return popularListCache[cacheKey];
}

function getFetcher(type) {
  const isKid = isKidProfileActive();
  if (isKid) {
    switch (type) {
      case 'movie': return fetchKidsPopularMovies;
      case 'anime': return fetchKidsAnime;
      case 'documentary': return fetchKidsDocumentaries;
      case 'cartoon': return fetchKidsPopularSeries;
      default: return fetchKidsPopularSeries;
    }
  }
  switch (type) {
    case 'movie': return fetchPopularMovies;
    case 'anime': return fetchPopularAnime;
    case 'documentary': return fetchPopularDocumentaries;
    case 'cartoon': return fetchCartoonSeries;
    default: return fetchPopularSeries;
  }
}

export async function renderPopularListView(type = 'tv') {
  const isKid = isKidProfileActive();
  const cacheKey = isKid ? `${type}_kids` : type;

  // Mark old cache as stale so it gets reset
  if (popularListCache[cacheKey]) {
    popularListCache[cacheKey].stale = true;
  }

  const cache = getCache(type);
  const snap = readBrowseSnapshot(cacheKey);
  const hasSnapshot = Boolean(snap?.items?.length);
  if (hasSnapshot) {
    for (const item of snap.items) {
      if (item && item.id && !cache.seenIds.has(item.id)) {
        cache.seenIds.add(item.id);
        cache.allItems.push(item);
      }
    }
  }

  const skeletonHtml = Array.from({ length: 12 }, () =>
    '<div class="cp-sk-card"><div class="cp-sk-poster cp-shimmer"></div><div class="cp-sk-line cp-shimmer"></div><div class="cp-sk-line short cp-shimmer"></div></div>'
  ).join('');
  const initialGridHtml = hasSnapshot
    ? cache.allItems.map(item => renderMediaCard(item)).join('')
    : skeletonHtml;

  const titleMap = isKid ? {
    tv: ['Türkiye’de Popüler Çizgi ve Gençlik Dizileri', 'monitor-play'],
    movie: ['🎈 Animasyon & Çocuk Filmleri', 'popcorn'],
    anime: ['Türkiye’de Popüler Çocuk ve Genç Animeleri', 'cat'],
    documentary: ['🐾 Doğa & Hayvan Belgeselleri', 'globe']
  } : {
    tv: ['Tüm Zamanların En Popüler Dizileri', 'monitor-play'],
    cartoon: ['Çizgi Dizi Dünyası & Unutulmaz Klasikler', 'wand-2'],
    movie: ['Tüm Zamanların En Popüler Filmleri', 'popcorn'],
    anime: ['Türkiye’de En Popüler Animeler', 'cat'],
    documentary: ['Tüm Zamanların En Çok İzlenen Belgeselleri', 'globe']
  };
  const [titleText, iconName] = titleMap[type] || titleMap.tv;
  const popularityDescription = (type === 'anime' || type === 'cartoon' || (isKid && type === 'tv'))
    ? 'Güncel ilgi, izleyici güveni ve Türkiye popülerlik sinyaline göre sıralanıyor'
    : 'Tüm zamanların popülerliğine göre akıcı olarak listeleniyor';

  const html = `
    <div class="popular-list-view">
      <div class="container">
        <div class="popular-list-header">
          <h1 class="popular-list-title">
            <span class="rail-icon-pill" style="--rail-color: #dfff76; width: 32px; height: 32px; flex-shrink: 0;">
              <i data-lucide="${iconName}" style="width: 17px; height: 17px;"></i>
            </span>
            <span>${titleText}</span>
          </h1>
          <p class="popular-list-sub" id="popular-count-label">${popularityDescription}</p>
        </div>

        <div class="media-grid" id="popular-media-grid">
          ${initialGridHtml}
        </div>

        <div id="popular-sentinel" style="min-height: 90px; display: flex; flex-direction: column; align-items: center; justify-content: center; margin: 2rem 0 5rem; color: var(--text-muted);"></div>
      </div>
    </div>
  `;

  return {
    html,
    init: (container) => {
      if (!container) return;

      const grid = container.querySelector('#popular-media-grid');
      const sentinel = container.querySelector('#popular-sentinel');
      if (!grid) return;

      window.__popularListCleanup?.();
      window.__popularListCleanup = null;

      attachMediaCardEvents(grid);
      if (hasSnapshot) renderIcons();
      let isFetching = false;
      let isDestroyed = false;
      let rafId = 0;
      let observer = null;
      const fetcher = getFetcher(type);

      const updateSentinel = () => {
        if (!sentinel) return;
        if (cache.isExhausted) {
          sentinel.innerHTML = `<p style="color: var(--text-muted); font-size: 0.9rem;">Tüm popüler içerikler listelendi.</p>`;
        } else {
          sentinel.innerHTML = `
            <div style="display: flex; align-items: center; gap: 0.6rem; color: var(--text-muted); font-size: 0.9rem;">
              <div class="spin-loader" style="width: 20px; height: 20px; border: 2px solid rgba(223, 255, 118,0.25); border-top-color: #dfff76; border-radius: 50%; animation: spin 0.8s linear infinite;"></div>
              <span>Daha fazla içerik akıyor...</span>
            </div>
          `;
        }
      };

      // Append items to grid immediately as they arrive
      const appendItems = (items) => {
        if (!items || items.length === 0) return;

        const unique = [];
        for (const item of items) {
          if (item && item.id && !cache.seenIds.has(item.id)) {
            cache.seenIds.add(item.id);
            unique.push(item);
          }
        }
        if (unique.length === 0) return;

        cache.allItems.push(...unique);

        const newHTML = unique.map(item => renderMediaCard(item)).join('');
        const skeletons = grid.querySelectorAll('.cp-sk-card, .popular-loading-placeholder');
        if (skeletons.length > 0) {
          skeletons.forEach(el => el.remove());
        }
        grid.insertAdjacentHTML('beforeend', newHTML);
        attachMediaCardEvents(grid);
        renderIcons();
      };

      // Progressive parallel fetch: fires all 3 pages simultaneously,
      // renders each page's results AS SOON as they arrive (no waiting for all 3)
      const fetchBatch = async (pageCount = 3) => {
        if (isDestroyed || isFetching || cache.isExhausted) return;
        isFetching = true;
        updateSentinel();

        try {
          const startPage = cache.nextPage;
          const pages = Array.from({ length: pageCount }, (_, i) => startPage + i);
          cache.nextPage += pageCount;

          let totalNew = 0;

          const preserveRegionalOrder = type === 'anime' || type === 'cartoon' || (isKid && type === 'tv');
          // Turkey-ranked animation needs the whole parallel batch before
          // painting; otherwise a slower page could appear above page one.
          const promises = pages.map(p => fetcher(p).catch(() => []));

          const results = await Promise.all(promises);
          if (isDestroyed) return;
          const allItems = results.flat().filter(Boolean);
          if (preserveRegionalOrder) {
            const scoreKey = type === 'cartoon' ? '_cartoonScore' : '_turkeyPopularityScore';
            allItems.sort((a, b) => (b[scoreKey] || 0) - (a[scoreKey] || 0));
            totalNew = allItems.length;
            appendItems(allItems);
          } else {
            for (const items of results) {
              if (items && items.length > 0) {
                totalNew += items.length;
                appendItems(items);
              }
            }
          }

          // Only mark exhausted if TMDB returned zero results across ALL pages
          if (allItems.length === 0) {
            cache.isExhausted = true;
          } else if (startPage === 1 && cache.allItems.length > 0) {
            writeBrowseSnapshot(cacheKey, cache.allItems.slice(0, 40));
          }
        } catch (err) {
          if (!isDestroyed) console.error('Error fetching popular batch:', err);
        } finally {
          isFetching = false;
          if (!isDestroyed) {
            updateSentinel();
            if (rafId) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(checkNearSentinel);
          }
        }
      };

      const checkNearSentinel = () => {
        if (isDestroyed || !sentinel || !sentinel.isConnected || isFetching || cache.isExhausted) return;
        if (sentinel.getBoundingClientRect().top <= window.innerHeight + 1200) {
          fetchBatch(2);
        }
      };

      // Start with two pages (40 cards); prefetch more near the visible sentinel.
      fetchBatch(2);

      // IntersectionObserver for infinite scroll
      if (sentinel && 'IntersectionObserver' in window) {
        observer = new IntersectionObserver((entries) => {
          if (isDestroyed || !sentinel.isConnected || isFetching || cache.isExhausted) return;
          if (entries.some((entry) => entry.isIntersecting)) {
            fetchBatch(2);
          }
        }, {
          root: findScrollRoot(sentinel),
          rootMargin: '0px 0px 1200px 0px'
        });
        observer.observe(sentinel);
      }

      // Viewport-relative scroll/resize fallback (capture: true catches inner container scroll)
      window.addEventListener('scroll', checkNearSentinel, { passive: true, capture: true });
      window.addEventListener('resize', checkNearSentinel, { passive: true });
      window.__popularListCleanup = () => {
        isDestroyed = true;
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        observer?.disconnect();
        window.removeEventListener('scroll', checkNearSentinel, { capture: true });
        window.removeEventListener('resize', checkNearSentinel);
      };
    }
  };
}
