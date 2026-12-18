import { renderIcons } from '../services/kabuk/icons.js';
/* ==========================================================================
   CinePulse Studio - Ultra-Customized Advanced Discover View
   Features multi-filters: Type (TV/Movie), Genre, Sorting, Min IMDb Rating, Year.
   ========================================================================== */

import {
  fetchDiscoverMedia,
  GENRE_MAP_TV,
  GENRE_MAP_MOVIE
} from '../services/icerik/tmdbApi.js';
import { renderMediaCard, attachMediaCardEvents } from '../components/ui/MediaCard.js';
import '../styles/discover-cinema.css';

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

const discoverCache = {
  currentType: 'tv',
  currentGenreId: null,
  currentSortBy: 'popularity.desc',
  currentMinRating: 0,
  currentPlatform: null,
  currentYearRange: 'all',
  currentPage: 1,
  allItems: [],
  isExhausted: false
};

export async function renderDiscoverView(initialType = 'tv') {
  if (initialType && initialType !== discoverCache.currentType && discoverCache.allItems.length === 0) {
    discoverCache.currentType = initialType;
  }

  let currentType = discoverCache.currentType;
  let currentGenreId = discoverCache.currentGenreId;
  let currentSortBy = discoverCache.currentSortBy;
  let currentMinRating = discoverCache.currentMinRating;
  let currentPlatform = discoverCache.currentPlatform;
  let currentYearRange = discoverCache.currentYearRange;
  let isLoading = false;

  const tvGenres = [
    { id: null, name: 'Tüm Türler' },
    { id: GENRE_MAP_TV.MYSTERY, name: 'Korku & Gerilim' },
    { id: GENRE_MAP_TV.ACTION_ADVENTURE, name: 'Aksiyon & Macera' },
    { id: GENRE_MAP_TV.SCI_FI_FANTASY, name: 'Bilim Kurgu & Fantastik' },
    { id: GENRE_MAP_TV.DRAMA, name: 'Dram' },
    { id: GENRE_MAP_TV.COMEDY, name: 'Komedi' },
    { id: GENRE_MAP_TV.CRIME, name: 'Suç & Polisiye' },
    { id: GENRE_MAP_TV.ANIMATION, name: 'Animasyon & Anime' },
    { id: GENRE_MAP_TV.DOCUMENTARY, name: 'Belgesel' },
    { id: GENRE_MAP_TV.FAMILY, name: 'Aile & Gençlik' },
    { id: GENRE_MAP_TV.WAR_POLITICS, name: 'Savaş & Politika' },
    { id: GENRE_MAP_TV.WESTERN, name: 'Western' }
  ];

  const movieGenres = [
    { id: null, name: 'Tüm Türler' },
    { id: GENRE_MAP_MOVIE.HORROR, name: 'Korku' },
    { id: GENRE_MAP_MOVIE.THRILLER, name: 'Gerilim' },
    { id: GENRE_MAP_MOVIE.ACTION, name: 'Aksiyon' },
    { id: GENRE_MAP_MOVIE.ADVENTURE, name: 'Macera' },
    { id: GENRE_MAP_MOVIE.SCI_FI, name: 'Bilim Kurgu' },
    { id: GENRE_MAP_MOVIE.FANTASY, name: 'Fantastik' },
    { id: GENRE_MAP_MOVIE.DRAMA, name: 'Dram' },
    { id: GENRE_MAP_MOVIE.COMEDY, name: 'Komedi' },
    { id: GENRE_MAP_MOVIE.CRIME, name: 'Suç' },
    { id: GENRE_MAP_MOVIE.ANIMATION, name: 'Animasyon' },
    { id: GENRE_MAP_MOVIE.MYSTERY, name: 'Gizem' },
    { id: GENRE_MAP_MOVIE.ROMANCE, name: 'Romantik' },
    { id: GENRE_MAP_MOVIE.DOCUMENTARY, name: 'Belgesel' },
    { id: GENRE_MAP_MOVIE.HISTORY, name: 'Tarih & Savaş' },
    { id: GENRE_MAP_MOVIE.FAMILY, name: 'Aile' },
    { id: GENRE_MAP_MOVIE.MUSIC, name: 'Müzikal' },
    { id: GENRE_MAP_MOVIE.WESTERN, name: 'Western' }
  ];

  const getActiveGenres = () => currentType === 'movie' ? movieGenres : tvGenres;
  const hasCachedItems = discoverCache.allItems.length > 0;
  const initialCardsHTML = hasCachedItems
    ? discoverCache.allItems.map(item => renderMediaCard(item)).join('')
    : '<div style="grid-column: 1/-1; padding: 4rem; text-align: center; color: var(--text-muted);">İçerikler yükleniyor...</div>';

  const html = `
    <div class="discover-view" style="padding-top: 6.5rem; padding-bottom: 5rem;">
      <div class="container">
        
        <header class="discover-header-card cp-view-header">
          <div><span class="cp-eyebrow">TAM SENLİK.</span>
            <h1><i data-lucide="compass" aria-hidden="true"></i> Detaylı Keşif</h1>
            <p>Türünü, yılını ve puanını seç. Sıradaki hikâyeni bul.</p>
          </div>
          <div class="cp-view-header-actions"></div>
        </header>

        <!-- Filter Controls Container -->
        <div class="discover-controls-wrap glass-panel" style="padding: 1.5rem; border-radius: var(--radius-md); margin-bottom: 2rem; border: 1px solid var(--border-color);">
          
          <!-- Type Filter Tabs Segmented Track (Apple TV+ Capsule) -->
          <div class="discover-segmented-deck">
            <button id="discover-type-tv" class="discover-type-tab ${currentType === 'tv' ? 'active' : ''}">
              <i data-lucide="tv" style="width:16px; height:16px;"></i> Diziler
            </button>
            <button id="discover-type-movie" class="discover-type-tab ${currentType === 'movie' ? 'active' : ''}">
              <i data-lucide="clapperboard" style="width:16px; height:16px;"></i> Filmler
            </button>
            <button id="discover-type-anime" class="discover-type-tab ${currentType === 'anime' ? 'active' : ''}">
              <i data-lucide="sparkles" style="width:16px; height:16px;"></i> Anime
            </button>
            <button id="discover-type-doc" class="discover-type-tab ${currentType === 'documentary' ? 'active' : ''}">
              <i data-lucide="globe" style="width:16px; height:16px;"></i> Belgesel
            </button>
          </div>

          <!-- Secondary Filters Row (Mega Filter) -->
          <div class="cp-filter-grid">
            
            <!-- Platform Filter -->
            <div>
              <label for="discover-platform-select" style="display: block; font-size: 0.8rem; font-weight: 700; color: var(--text-muted); margin-bottom: 0.5rem; text-transform: uppercase; letter-spacing: 0.05em;">
                <i data-lucide="tv" style="width:12px; height:12px;"></i> Yayın Platformu
              </label>
              <select id="discover-platform-select" class="discover-filter-select">
                <option value="" ${!currentPlatform ? 'selected' : ''}>Tüm Platformlar</option>
                <option value="213" ${currentPlatform === '213' ? 'selected' : ''}>Netflix</option>
                <option value="49" ${currentPlatform === '49' ? 'selected' : ''}>HBO / Max</option>
                <option value="2739" ${currentPlatform === '2739' ? 'selected' : ''}>Disney+</option>
                <option value="1024" ${currentPlatform === '1024' ? 'selected' : ''}>Amazon Prime</option>
                <option value="2552" ${currentPlatform === '2552' ? 'selected' : ''}>Apple TV+</option>
              </select>
            </div>

            <!-- Year Range Filter -->
            <div>
              <label for="discover-year-select" style="display: block; font-size: 0.8rem; font-weight: 700; color: var(--text-muted); margin-bottom: 0.5rem; text-transform: uppercase; letter-spacing: 0.05em;">
                <i data-lucide="calendar" style="width:12px; height:12px;"></i> Çıkış Yılı Aralığı
              </label>
              <select id="discover-year-select" class="discover-filter-select">
                <option value="all" ${currentYearRange === 'all' ? 'selected' : ''}>Tüm Yıllar</option>
                <option value="2024-2026" ${currentYearRange === '2024-2026' ? 'selected' : ''}>2024 - 2026 (En Yeniler)</option>
                <option value="2020-2023" ${currentYearRange === '2020-2023' ? 'selected' : ''}>2020 - 2023 (Son Yıllar)</option>
                <option value="2010-2019" ${currentYearRange === '2010-2019' ? 'selected' : ''}>2010 - 2019 (2010'lar)</option>
                <option value="2000-2009" ${currentYearRange === '2000-2009' ? 'selected' : ''}>2000 - 2009 (2000'ler)</option>
                <option value="1990-1999" ${currentYearRange === '1990-1999' ? 'selected' : ''}>1990 - 1999 (90'lar)</option>
                <option value="before-1990" ${currentYearRange === 'before-1990' ? 'selected' : ''}>1990 Öncesi (Klasikler)</option>
              </select>
            </div>

            <!-- Sort Filter -->
            <div>
              <label for="discover-sort-select" style="display: block; font-size: 0.8rem; font-weight: 700; color: var(--text-muted); margin-bottom: 0.5rem; text-transform: uppercase; letter-spacing: 0.05em;">
                <i data-lucide="arrow-down-up" style="width:12px; height:12px;"></i> Sıralama Ölçütü
              </label>
              <select id="discover-sort-select" class="discover-filter-select">
                <option value="popularity.desc" ${currentSortBy === 'popularity.desc' ? 'selected' : ''}>En Popülerler (Trend)</option>
                <option value="vote_average.desc" ${currentSortBy === 'vote_average.desc' ? 'selected' : ''}>En Yüksek IMDb Puanı</option>
                <option value="vote_count.desc" ${currentSortBy === 'vote_count.desc' ? 'selected' : ''}>En Çok Oylananlar</option>
                <option value="first_air_date.desc" ${currentSortBy === 'first_air_date.desc' ? 'selected' : ''}>En Yeniler (Vizyon / Çıkış)</option>
              </select>
            </div>

            <!-- Min IMDb Rating Slider/Select -->
            <div>
              <label for="discover-rating-select" style="display: block; font-size: 0.8rem; font-weight: 700; color: var(--text-muted); margin-bottom: 0.5rem; text-transform: uppercase; letter-spacing: 0.05em;">
                <i data-lucide="star" style="width:12px; height:12px;"></i> Minimum IMDb Puanı
              </label>
              <select id="discover-rating-select" class="discover-filter-select">
                <option value="0" ${currentMinRating === 0 ? 'selected' : ''}>Tümü (Puan Sınırı Yok)</option>
                <option value="8.0" ${currentMinRating === 8.0 ? 'selected' : ''}>8.0 ve Üzeri (Başyapıtlar)</option>
                <option value="7.5" ${currentMinRating === 7.5 ? 'selected' : ''}>7.5 ve Üzeri (Çok Yüksek)</option>
                <option value="7.0" ${currentMinRating === 7.0 ? 'selected' : ''}>7.0 ve Üzeri (Çok İyi)</option>
                <option value="6.0" ${currentMinRating === 6.0 ? 'selected' : ''}>6.0 ve Üzeri (İyi)</option>
              </select>
            </div>
          </div>
        </div>

        <!-- Quick Genre Pills Filter Bar -->
        <div id="discover-genre-bar" class="genre-pills-bar" style="display: flex; gap: 0.6rem; overflow-x: auto; padding-bottom: 1.2rem; margin-bottom: 2rem; scrollbar-width: none;">
          <!-- Dynamically populated -->
        </div>

        <!-- Results Grid -->
        <div class="media-grid" id="discover-media-grid">
          ${initialCardsHTML}
        </div>

        <!-- Scroll Sentinel / Loader -->
        <div id="discover-sentinel" style="height: 60px; display: flex; align-items: center; justify-content: center; margin-top: 2rem; color: var(--text-muted);">
          <i data-lucide="loader-2" class="spin-loader" style="width: 28px; height: 28px; display: none;"></i>
        </div>

      </div>
    </div>
  `;

  return {
    html,
    init: (container) => {
      if (!container) return;

      const tvBtn = container.querySelector('#discover-type-tv');
      const movieBtn = container.querySelector('#discover-type-movie');
      const animeBtn = container.querySelector('#discover-type-anime');
      const docBtn = container.querySelector('#discover-type-doc');
      const platformSelect = container.querySelector('#discover-platform-select');
      const yearSelect = container.querySelector('#discover-year-select');
      const sortSelect = container.querySelector('#discover-sort-select');
      const ratingSelect = container.querySelector('#discover-rating-select');
      const genreBar = container.querySelector('#discover-genre-bar');
      const grid = container.querySelector('#discover-media-grid');
      const sentinel = container.querySelector('#discover-sentinel');
      const spinner = sentinel ? sentinel.querySelector('.spin-loader') : null;

      window.__discoverCleanup?.();
      window.__discoverCleanup = null;

      if (platformSelect) {
        platformSelect.addEventListener('change', () => {
          currentPlatform = platformSelect.value || null;
          discoverCache.currentPlatform = currentPlatform;
          resetAndFetch();
        });
      }

      if (yearSelect) {
        yearSelect.addEventListener('change', () => {
          currentYearRange = yearSelect.value || 'all';
          discoverCache.currentYearRange = currentYearRange;
          resetAndFetch();
        });
      }

      const renderGenreBar = () => {
        const activeGenres = getActiveGenres();
        genreBar.innerHTML = activeGenres.map(g => `
          <button class="genre-pill-btn ${currentGenreId === g.id ? 'active' : ''}" data-genre-id="${g.id || ''}">
            ${g.name}
          </button>
        `).join('');

        genreBar.querySelectorAll('.genre-pill-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            const gid = btn.dataset.genreId ? parseInt(btn.dataset.genreId, 10) : null;
            if (currentGenreId === gid) return;
            currentGenreId = gid;
            genreBar.querySelectorAll('.genre-pill-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            resetAndFetch();
          });
        });
      };

      let isDestroyed = false;
      let hasFetchError = false;
      let rafId = 0;
      let observer = null;
      let currentFetchId = 0;

      const fetchContent = async (reqFetchId) => {
        const myFetchId = reqFetchId ?? currentFetchId;
        if (isDestroyed || isLoading || discoverCache.isExhausted || myFetchId !== currentFetchId) return;
        isLoading = true;
        let hadError = false;

        if (spinner) spinner.style.display = 'block';

        const pageToFetch = discoverCache.currentPage || 1;

        try {
          const effectiveType = (currentType === 'anime' || currentType === 'documentary') ? 'tv' : currentType;
          const isAnime = currentType === 'anime';
          const isDoc = currentType === 'documentary';

          let effectiveSort = currentSortBy;
          if (currentSortBy === 'first_air_date.desc' && effectiveType === 'movie') {
            effectiveSort = 'primary_release_date.desc';
          }

          let yearMin = null, yearMax = null;
          if (currentYearRange === '2024-2026') { yearMin = 2024; yearMax = 2026; }
          else if (currentYearRange === '2020-2023') { yearMin = 2020; yearMax = 2023; }
          else if (currentYearRange === '2010-2019') { yearMin = 2010; yearMax = 2019; }
          else if (currentYearRange === '2000-2009') { yearMin = 2000; yearMax = 2009; }
          else if (currentYearRange === '1990-1999') { yearMin = 1990; yearMax = 1999; }
          else if (currentYearRange === 'before-1990') { yearMin = 1940; yearMax = 1989; }

          const results = await fetchDiscoverMedia({
            type: effectiveType,
            genreId: currentGenreId,
            page: pageToFetch,
            sortBy: effectiveSort,
            minRating: currentMinRating,
            isAnime,
            isDoc,
            yearMin,
            yearMax,
            withNetworks: currentPlatform
          });

          // Discard stale responses if filter changed or view unmounted while fetching
          if (isDestroyed || myFetchId !== currentFetchId) return;

          if (spinner) spinner.style.display = 'none';

          if (!results || results.length === 0) {
            if (pageToFetch === 1) {
              grid.innerHTML = `<div style="grid-column: 1/-1; padding: 4rem; text-align: center; color: var(--text-muted); font-size: 1.05rem;">Bu filtre kriterlerine uygun içerik bulunamadı.</div>`;
            }
            discoverCache.isExhausted = true;
            return;
          }

          discoverCache.allItems = [...discoverCache.allItems, ...results];
          discoverCache.currentType = currentType;
          discoverCache.currentGenreId = currentGenreId;
          discoverCache.currentSortBy = currentSortBy;
          discoverCache.currentMinRating = currentMinRating;

          const newCardsHTML = results.map(item => renderMediaCard(item)).join('');
          if (pageToFetch === 1) {
            grid.innerHTML = newCardsHTML;
          } else {
            grid.insertAdjacentHTML('beforeend', newCardsHTML);
          }
          renderIcons();
          attachMediaCardEvents(grid);

          discoverCache.currentPage = pageToFetch + 1;
        } catch (err) {
          if (isDestroyed || myFetchId !== currentFetchId) return;
          hadError = true;
          if (pageToFetch === 1) hasFetchError = true;
          console.error('Discover fetch error:', err);
          if (spinner) spinner.style.display = 'none';
          if (pageToFetch === 1 && (!discoverCache.allItems || discoverCache.allItems.length === 0)) {
            grid.innerHTML = `
              <div style="grid-column: 1/-1; padding: 4rem; text-align: center; color: var(--text-muted);">
                <p style="margin-bottom: 0.75rem;">İçerikler getirilirken bir sorun oluştu.</p>
                <button id="btn-retry-discover" class="btn-secondary" style="padding: 0.5rem 1.2rem; border-radius: var(--radius-full); display: inline-flex; align-items: center; gap: 0.35rem; cursor: pointer;">
                  <i data-lucide="refresh-cw" style="width: 14px; height: 14px;"></i>
                  <span>Tekrar Dene</span>
                </button>
              </div>
            `;
            renderIcons();
            grid.querySelector('#btn-retry-discover')?.addEventListener('click', () => {
              resetAndFetch();
            });
          }
        } finally {
          if (myFetchId === currentFetchId) {
            isLoading = false;
            if (spinner) spinner.style.display = 'none';
            if (!isDestroyed && !hadError) {
              if (rafId) cancelAnimationFrame(rafId);
              rafId = requestAnimationFrame(checkNearSentinel);
            }
          }
        }
      };

      const checkNearSentinel = () => {
        if (isDestroyed || !sentinel || !sentinel.isConnected || isLoading || discoverCache.isExhausted || hasFetchError) return;
        if (sentinel.getBoundingClientRect().top <= window.innerHeight + 1000) {
          fetchContent(currentFetchId);
        }
      };

      const resetAndFetch = () => {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        currentFetchId++;
        const myFetchId = currentFetchId;
        hasFetchError = false;
        discoverCache.currentPage = 1;
        discoverCache.allItems = [];
        discoverCache.isExhausted = false;
        isLoading = false;
        grid.innerHTML = `
          <div style="grid-column: 1/-1; padding: 4rem; text-align: center; color: var(--text-muted);">
            <div class="spin-loader" style="width: 32px; height: 32px; border: 3px solid rgba(223, 255, 118,0.2); border-top-color: #dfff76; border-radius: 50%; animation: spin 0.8s linear infinite; margin: 0 auto 1rem;"></div>
            <div>İçerikler yükleniyor...</div>
          </div>
        `;
        if (spinner) spinner.style.display = 'none';
        fetchContent(myFetchId);
      };

      // Initial Render
      renderGenreBar();
      if (!hasCachedItems) {
        fetchContent(currentFetchId);
      } else {
        attachMediaCardEvents(grid);
        renderIcons();
        if (rafId) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(checkNearSentinel);
      }

      // 1. Infinite scroll observer
      if (sentinel && 'IntersectionObserver' in window) {
        observer = new IntersectionObserver((entries) => {
          if (isDestroyed || !sentinel.isConnected || isLoading || discoverCache.isExhausted || hasFetchError) return;
          if (entries.some((entry) => entry.isIntersecting)) {
            fetchContent(currentFetchId);
          }
        }, {
          root: findScrollRoot(sentinel),
          rootMargin: '0px 0px 1200px 0px'
        });
        observer.observe(sentinel);
      }

      // 2. Viewport-relative scroll/resize fallback (capture: true catches inner container scroll)
      window.addEventListener('scroll', checkNearSentinel, { passive: true, capture: true });
      window.addEventListener('resize', checkNearSentinel, { passive: true });
      window.__discoverCleanup = () => {
        isDestroyed = true;
        currentFetchId++;
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
        observer?.disconnect();
        window.removeEventListener('scroll', checkNearSentinel, { capture: true });
        window.removeEventListener('resize', checkNearSentinel);
      };

      // Filter listeners
      const setType = (newType) => {
        if (currentType === newType) return;
        currentType = newType;
        currentGenreId = null;
        [tvBtn, movieBtn, animeBtn, docBtn].forEach(b => b?.classList.remove('active'));
        if (newType === 'tv') tvBtn?.classList.add('active');
        if (newType === 'movie') movieBtn?.classList.add('active');
        if (newType === 'anime') animeBtn?.classList.add('active');
        if (newType === 'documentary') docBtn?.classList.add('active');
        renderGenreBar();
        resetAndFetch();
      };

      if (tvBtn) tvBtn.addEventListener('click', () => setType('tv'));
      if (movieBtn) movieBtn.addEventListener('click', () => setType('movie'));
      if (animeBtn) animeBtn.addEventListener('click', () => setType('anime'));
      if (docBtn) docBtn.addEventListener('click', () => setType('documentary'));

      if (sortSelect) {
        sortSelect.addEventListener('change', (e) => {
          currentSortBy = e.target.value;
          resetAndFetch();
        });
      }

      if (ratingSelect) {
        ratingSelect.addEventListener('change', (e) => {
          currentMinRating = parseFloat(e.target.value);
          resetAndFetch();
        });
      }
    }
  };
}
