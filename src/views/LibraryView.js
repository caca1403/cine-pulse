import { renderIcons } from '../services/kabuk/icons.js';
import { showAppConfirm } from '../components/ui/AppDialog.js';
/* ==========================================================================
   CinePulse Studio - Library & Watch Analytics View
   Displays in-progress continue watching, completed watch history,
   user watch time statistics, favorites, watchlist, and JSON Data Management.
   Features live search, type filters (Dizi/Film/Anime), multi-criteria sorting,
   and touch-friendly deletion controls.
   ========================================================================== */

import {
  getWatchHistory,
  getGroupedWatchHistory,
  getContinueWatchingList,
  getCompletedWatchList,
  getFavorites,
  getWatchlist,
  getTotalWatchStats,
  exportDataAsJSON,
  importDataFromJSON,
  removeEpisodeFromHistory,
  removeSeriesFromHistory,
  removeFavorite,
  removeWatchlist,
  clearCompletedHistory,
  clearAllWatchHistory,
  clearStorageCache,
  syncHistoryAnimeStatus
} from '../services/altyapi/storage.js';
import { renderMediaCard, attachMediaCardEvents, upgradeLandscapeBackdrops, determineMediaType } from '../components/ui/MediaCard.js';
import { prefetchBackdrops } from '../services/icerik/fanartService.js';
import { openDataManagerModal } from '../components/modals/DataManagerModal.js';
import { showToast } from '../components/ui/Toast.js';
import { getDownloadedMediaList, deleteOfflineMedia, getDownloadedPlaybackUrl, getOfflinePosterUrl, formatBytes } from '../services/kabuk/offlineManager.js';
import { openPlayerModal } from '../components/player/openPlayer.js';
import { getImageUrl, SINEFLIX_POSTER_FALLBACK } from '../services/icerik/tmdbApi.js';
import { isAppPlatform } from '../services/platform/platformBridge.js';

const escapeOfflineHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function renderLibraryCard(item, tabType) {
  const resolvedType = determineMediaType(item);
  return `
    <div class="continue-card-wrapper library-card-item" 
         data-id="${item.id}" 
         data-season="${item.season || 1}" 
         data-episode="${item.episode || 1}" 
         data-tab="${tabType}"
         data-type="${resolvedType}"
         data-title="${encodeURIComponent(item.title || item.name || 'İçerik')}"
         data-rating="${item.vote_average || item.voteAverage || item.rating || 0}"
      data-imdbrating="${item.imdbRating || ''}"
         data-year="${(item.release_date || item.first_air_date || item.year || '2024').substring(0, 4)}">
      ${renderMediaCard({ ...item, type: resolvedType }, { isContinueSection: tabType === 'continue' })}
      <button class="btn-delete-history btn-lib-delete" title="Listeden / Geçmişten Sil" aria-label="Sil">
        <i data-lucide="trash-2" style="width:13px;height:13px;"></i>
      </button>
    </div>
  `;
}

export function renderLibraryView() {
  const showOfflineDownloads = isAppPlatform();
  const allHistory = getWatchHistory();
  const groupedHistory = getGroupedWatchHistory();
  const favorites = getFavorites();
  const watchlist = getWatchlist();
  const stats = getTotalWatchStats();

  const countContinue = getContinueWatchingList().length;
  const countCompleted = getCompletedWatchList().length;

  let savedActiveTab = 'continue';
  if (typeof window !== 'undefined' && window.sessionStorage) {
    try {
      const stored = window.sessionStorage.getItem('cp_lib_active_tab');
      if (stored && ['continue', 'completed', 'favorites', 'watchlist', 'all-episodes', ...(showOfflineDownloads ? ['downloads'] : [])].includes(stored)) {
        savedActiveTab = stored;
      }
    } catch (_) {}
  }

  const html = `
    <div class="library-view">
      <div class="container">
        
        <!-- Header & Action Group -->
        <header class="library-header-row cp-view-header">
          <div>
            <span class="cp-eyebrow">SENİN SİNEMA GÜNLÜĞÜN.</span>
            <h1 class="library-header-title">
              <i data-lucide="bookmark" style="color: var(--primary)"></i> Kitaplığım
            </h1>
            <p class="library-header-sub">Kaldığın yer, favorilerin ve izleme geçmişin. Hepsi burada.</p>
          </div>

          <div class="library-action-group">
            <button id="lib-data-modal-btn" class="btn-secondary" style="padding: 0.48rem 1.1rem; border-radius: var(--radius-full); font-size: 0.84rem; display: inline-flex; align-items: center; gap: 0.45rem;">
              <i data-lucide="database" style="width: 15px; height: 15px; color: var(--primary);"></i>
              <span>Veri & Yedek</span>
            </button>
            <input type="file" id="lib-file-input" accept=".json,application/json,text/plain" style="display: none;" />
          </div>
        </header>

        <!-- User Watch Analytics Stats Row -->
        <div class="stats-grid">
          
          <div class="stat-card" style="border-color: rgba(223, 255, 118, 0.25);">
            <div class="stat-card-icon" style="background: rgba(223, 255, 118, 0.15); color: #dfff76;">
              <i data-lucide="clock"></i>
            </div>
            <div>
              <div class="stat-card-label" style="color: #dfff76;">Toplam İzleme</div>
              <div id="stat-total-watch" class="stat-card-val">${stats.formattedTotal || stats.formattedTotalTime || '0 dk'}</div>
            </div>
          </div>

          <div class="stat-card" style="border-color: rgba(59, 130, 246, 0.25);">
            <div class="stat-card-icon" style="background: rgba(59, 130, 246, 0.15); color: #60a5fa;">
              <i data-lucide="tv"></i>
            </div>
            <div>
              <div class="stat-card-label" style="color: #60a5fa;">İzlenen Bölüm</div>
              <div id="stat-eps-count" class="stat-card-val">${stats.totalEpisodes ?? stats.episodesCount ?? 0} Bölüm</div>
            </div>
          </div>

          <div class="stat-card" style="border-color: rgba(16, 185, 129, 0.25);">
            <div class="stat-card-icon" style="background: rgba(16, 185, 129, 0.15); color: #34d399;">
              <i data-lucide="film"></i>
            </div>
            <div>
              <div class="stat-card-label" style="color: #34d399;">İzlenen Film</div>
              <div id="stat-movies-count" class="stat-card-val">${stats.totalMovies ?? stats.moviesCount ?? 0} Film</div>
            </div>
          </div>

          <div class="stat-card" style="border-color: rgba(239, 68, 68, 0.25);">
            <div class="stat-card-icon" style="background: rgba(239, 68, 68, 0.15); color: #f87171;">
              <i data-lucide="heart"></i>
            </div>
            <div>
              <div class="stat-card-label" style="color: #f87171;">Favori & Listem</div>
              <div id="stat-favs-count" class="stat-card-val">${favorites.length + watchlist.length} Yapım</div>
            </div>
          </div>

        </div>

        <!-- Section Tabs: Devam Et, Tamamlananlar, Favoriler, Listem, Tüm Bölümler -->
        <div class="library-segmented-nav-track" id="library-tabs">
          <button class="lib-nav-tab ${savedActiveTab === 'continue' ? 'active' : ''}" data-tab="continue">
            <i data-lucide="clock"></i>
            <span>Devam Et</span>
            <span class="lib-tab-badge" id="tab-count-continue">${countContinue}</span>
          </button>
          <button class="lib-nav-tab ${savedActiveTab === 'completed' ? 'active' : ''}" data-tab="completed">
            <i data-lucide="check-circle-2"></i>
            <span>Tamamlananlar</span>
            <span class="lib-tab-badge" id="tab-count-completed">${countCompleted}</span>
          </button>
          <button class="lib-nav-tab ${savedActiveTab === 'favorites' ? 'active' : ''}" data-tab="favorites">
            <i data-lucide="heart"></i>
            <span>Favorilerim</span>
            <span class="lib-tab-badge" id="tab-count-favorites">${favorites.length}</span>
          </button>
          <button class="lib-nav-tab ${savedActiveTab === 'watchlist' ? 'active' : ''}" data-tab="watchlist">
            <i data-lucide="plus-circle"></i>
            <span>İzleme Listesi</span>
            <span class="lib-tab-badge" id="tab-count-watchlist">${watchlist.length}</span>
          </button>
          <button class="lib-nav-tab ${savedActiveTab === 'all-episodes' ? 'active' : ''}" data-tab="all-episodes">
            <i data-lucide="history"></i>
            <span>İzleme Geçmişi</span>
            <span class="lib-tab-badge" id="tab-count-all-episodes">${groupedHistory.length}</span>
          </button>
          ${showOfflineDownloads ? `<button class="lib-nav-tab ${savedActiveTab === 'downloads' ? 'active' : ''}" data-tab="downloads">
            <i data-lucide="download"></i>
            <span>İndirilenler</span>
            <span class="lib-tab-badge" id="tab-count-downloads">0</span>
          </button>` : ''}
        </div>

        <!-- Library Luxury Toolbar Deck (Search, Type Filters, Sort & Batch Actions) -->
        <div class="library-toolbar-deck">
          <!-- Search Pill -->
          <div class="library-search-wrapper">
            <i data-lucide="search" class="library-search-icon"></i>
            <input type="text" id="lib-search-input" class="library-search-input" placeholder="Kitaplıkta ara…" aria-label="Kitaplıkta ara" autocomplete="off" />
            <i data-lucide="x" id="lib-search-clear" class="library-search-clear" title="Temizle"></i>
          </div>

          <!-- Horizontal Smooth Scrollable Filter Segment (Never Wraps!) -->
          <div class="library-filter-segment-track" id="lib-type-filters">
            <button class="lib-segment-btn active" data-filter="all">Tümü</button>
            <button class="lib-segment-btn" data-filter="movie">Filmler</button>
            <button class="lib-segment-btn" data-filter="tv">Diziler</button>
            <button class="lib-segment-btn" data-filter="anime">Animeler</button>
          </div>

          <div class="cp-library-sort-actions">
            <!-- Sort Select Pill -->
            <div class="library-sort-pill-wrap">
              <i data-lucide="arrow-down-up" class="library-sort-icon"></i>
              <select id="lib-sort-select" class="library-sort-select" aria-label="Sırala">
                <option value="recent">Son Eklenen</option>
                <option value="rating-desc">En Yüksek IMDb</option>
                <option value="title-asc">İsim (A-Z)</option>
                <option value="year-desc">Yıla Göre</option>
              </select>
            </div>

            <button id="lib-batch-clear-btn" class="btn-lib-clear-batch hidden" title="Bu listedeki tüm kayıtları temizle">
              <i data-lucide="trash-2" style="width:13px;height:13px;"></i>
              <span>Temizle</span>
            </button>
          </div>
        </div>

        <!-- Tab 1: Continue Watching (In-Progress Only) -->
        <div class="tab-content ${savedActiveTab === 'continue' ? '' : 'hidden'}" id="tab-continue"></div>

        <!-- Tab 2: Completed / Finished Watch List -->
        <div class="tab-content ${savedActiveTab === 'completed' ? '' : 'hidden'}" id="tab-completed"></div>

        <!-- Tab 3: Favorites Grid -->
        <div class="tab-content ${savedActiveTab === 'favorites' ? '' : 'hidden'}" id="tab-favorites"></div>

        <!-- Tab 4: Watchlist Grid -->
        <div class="tab-content ${savedActiveTab === 'watchlist' ? '' : 'hidden'}" id="tab-watchlist"></div>

        <!-- Tab 5: All Episodes Breakdown -->
        <div class="tab-content ${savedActiveTab === 'all-episodes' ? '' : 'hidden'}" id="tab-all-episodes"></div>

        <!-- Tab 6: Offline Downloads -->
        ${showOfflineDownloads ? `<div class="tab-content ${savedActiveTab === 'downloads' ? '' : 'hidden'}" id="tab-downloads"></div>` : ''}
      </div>
    </div>
  `;

  return {
    html,
    init: (container) => {
      if (!container) return;

      let currentTab = savedActiveTab;
      let currentTypeFilter = 'all';
      let currentSort = 'recent';
      let searchQuery = '';

      const searchInput = container.querySelector('#lib-search-input');
      const searchClear = container.querySelector('#lib-search-clear');
      const sortSelect = container.querySelector('#lib-sort-select');
      const batchClearBtn = container.querySelector('#lib-batch-clear-btn');

      // Offline items cache
      let offlineItems = [];
      const loadOfflineItems = async () => {
        try {
          const list = await getDownloadedMediaList();
          offlineItems = list.map(it => ({
            id: it.tmdbId,
            title: String(it.seriesTitle || it.title).replace(/\s*[·-]\s*\d+\.\s*Sezon\s+\d+\.\s*Bölüm.*$/i, '').trim(),
            episodeTitle: it.title,
            poster_path: getImageUrl(it.poster),
            poster_source: it.poster || '',
            poster_cache_key: it.posterCacheKey || '',
            backdrop_path: it.backdrop,
            type: it.type,
            isSeries: it.type === 'tv' || (it.season !== null && it.episode !== null),
            season: it.season ?? null,
            episode: it.episode ?? null,
            sizeBytes: it.sizeBytes,
            mediaKind: it.mediaKind || 'file',
            isDownloaded: true,
            key: it.key,
            downloadedAt: it.downloadedAt
          }));
          const countEl = container.querySelector('#tab-count-downloads');
          if (countEl) countEl.textContent = offlineItems.length;
          if (currentTab === 'downloads') renderActiveTabContent();
        } catch (_) {}
      };
      if (showOfflineDownloads) loadOfflineItems();

      // Tab data provider
      const getTabData = (tab) => {
        if (tab === 'continue') return getContinueWatchingList();
        if (tab === 'completed') return getCompletedWatchList();
        if (tab === 'favorites') return getFavorites();
        if (tab === 'watchlist') return getWatchlist();
        if (tab === 'all-episodes') return getGroupedWatchHistory();
        if (tab === 'downloads') return offlineItems;
        return [];
      };

      const getEmptyState = (tab) => {
        if (tab === 'downloads') {
          return `
            <div class="library-empty-state">
              <div class="empty-state-icon-wrap" style="background: rgba(223, 255, 118, 0.12); border-color: rgba(223, 255, 118, 0.3); color: #dfff76;">
                <i data-lucide="download" style="width: 32px; height: 32px;"></i>
              </div>
              <h3 class="empty-state-title">Henüz indirilmiş içerik yok</h3>
              <p class="empty-state-desc">Oynatıcıdaki "Çevrimdışı İndir" butonuna basarak dizi veya filmleri cihazınıza indirebilir, internetsiz izleyebilirsiniz.</p>
              <a href="#discover" class="btn-primary empty-state-action-btn">
                <i data-lucide="compass" style="width: 16px; height: 16px;"></i>
                <span>İçerik Keşfet</span>
              </a>
            </div>
          `;
        }
        if (tab === 'continue') {
          return `
            <div class="library-empty-state">
              <div class="empty-state-icon-wrap">
                <i data-lucide="clock" style="width: 32px; height: 32px;"></i>
              </div>
              <h3 class="empty-state-title">Yarım kalan içerik yok</h3>
              <p class="empty-state-desc">Dizi veya film izlemeye başladığınızda kaldığınız dakika burada otomatik olarak saklanır.</p>
              <a href="#discover" class="btn-primary empty-state-action-btn">
                <i data-lucide="compass" style="width: 16px; height: 16px;"></i>
                <span>Keşfet'e Göz At</span>
              </a>
            </div>
          `;
        } else if (tab === 'completed') {
          return `
            <div class="library-empty-state">
              <div class="empty-state-icon-wrap" style="background: rgba(16, 185, 129, 0.12); border-color: rgba(16, 185, 129, 0.3); color: #34d399;">
                <i data-lucide="check-circle-2" style="width: 32px; height: 32px;"></i>
              </div>
              <h3 class="empty-state-title">Henüz tamamlanmış içerik yok</h3>
              <p class="empty-state-desc">İzleyip bitirdiğiniz filmler ve tüm sezonlarını tamamladığınız diziler burada listelenir.</p>
              <a href="#movies" class="btn-primary empty-state-action-btn">
                <i data-lucide="film" style="width: 16px; height: 16px;"></i>
                <span>Popüler Filmleri İncele</span>
              </a>
            </div>
          `;
        } else if (tab === 'favorites') {
          return `
            <div class="library-empty-state">
              <div class="empty-state-icon-wrap" style="background: rgba(239, 68, 68, 0.12); border-color: rgba(239, 68, 68, 0.3); color: #f87171;">
                <i data-lucide="heart" style="width: 32px; height: 32px;"></i>
              </div>
              <h3 class="empty-state-title">Favorilerinize henüz yapım eklemediniz</h3>
              <p class="empty-state-desc">Beğendiğiniz dizi ve filmleri detay sayfasından veya kartlardan favorilere ekleyebilirsiniz.</p>
              <a href="#series" class="btn-primary empty-state-action-btn">
                <i data-lucide="tv" style="width: 16px; height: 16px;"></i>
                <span>Trend Dizilere Bak</span>
              </a>
            </div>
          `;
        } else if (tab === 'watchlist') {
          return `
            <div class="library-empty-state">
              <div class="empty-state-icon-wrap" style="background: rgba(56, 189, 248, 0.12); border-color: rgba(56, 189, 248, 0.3); color: #38bdf8;">
                <i data-lucide="plus-circle" style="width: 32px; height: 32px;"></i>
              </div>
              <h3 class="empty-state-title">İzleme listeniz henüz boş</h3>
              <p class="empty-state-desc">Daha sonra izlemek istediğiniz içerikleri listenize kaydedip buradan hızlıca ulaşabilirsiniz.</p>
              <a href="#discover" class="btn-primary empty-state-action-btn">
                <i data-lucide="compass" style="width: 16px; height: 16px;"></i>
                <span>İçerik Keşfet</span>
              </a>
            </div>
          `;
        } else {
          return `
            <div class="library-empty-state">
              <div class="empty-state-icon-wrap" style="background: rgba(168, 85, 247, 0.12); border-color: rgba(168, 85, 247, 0.3); color: #c084fc;">
                <i data-lucide="list-checks" style="width: 32px; height: 32px;"></i>
              </div>
              <h3 class="empty-state-title">Bölüm geçmişi boş</h3>
              <p class="empty-state-desc">Oynatılan veya tek tek işaretlenen tüm bölümler burada kaydedilir.</p>
              <a href="#home" class="btn-primary empty-state-action-btn">
                <i data-lucide="home" style="width: 16px; height: 16px;"></i>
                <span>Ana Sayfaya Dön</span>
              </a>
            </div>
          `;
        }
      };

      // Render Active Tab Content with pagination/batching
      let tabLimit = 36;

      const renderActiveTabContent = () => {
        const activeContent = container.querySelector(`#tab-${currentTab}`);
        if (!activeContent) return;

        let rawItems = getTabData(currentTab);

        // Filter items in memory (fast and instantaneous)
        let filtered = rawItems.filter(item => {
          const title = (item.title || item.name || '').toLowerCase();
          const type = determineMediaType(item);
          const matchesSearch = !searchQuery || title.includes(searchQuery.toLowerCase());
          const matchesType = currentTypeFilter === 'all' || type === currentTypeFilter;
          return matchesSearch && matchesType;
        });

        // Sort items in memory
        if (currentSort === 'rating-desc') {
          filtered.sort((a, b) => {
            const rA = parseFloat(a.vote_average || a.voteAverage || a.rating || 0);
            const rB = parseFloat(b.vote_average || b.voteAverage || b.rating || 0);
            return rB - rA;
          });
        } else if (currentSort === 'title-asc') {
          filtered.sort((a, b) => {
            const tA = (a.title || a.name || '');
            const tB = (b.title || b.name || '');
            return tA.localeCompare(tB, 'tr');
          });
        } else if (currentSort === 'year-desc') {
          filtered.sort((a, b) => {
            const yA = parseInt((a.release_date || a.first_air_date || a.year || '0').substring(0, 4), 10);
            const yB = parseInt((b.release_date || b.first_air_date || b.year || '0').substring(0, 4), 10);
            return yB - yA;
          });
        }

        if (filtered.length === 0) {
          activeContent.innerHTML = getEmptyState(currentTab);
        } else if (currentTab === 'downloads') {
          const grouped = new Map();
          const movies = [];
          filtered.forEach(item => {
            if (item.season !== null && item.episode !== null) {
              const key = String(item.id);
              if (!grouped.has(key)) grouped.set(key, []);
              grouped.get(key).push(item);
            } else movies.push(item);
          });
          const series = [...grouped.values()].map(episodes => ({
            id: episodes[0].id,
            title: episodes[0].title,
            poster_path: episodes.find(ep => ep.poster_path)?.poster_path || SINEFLIX_POSTER_FALLBACK,
            poster_source: episodes.find(ep => ep.poster_source)?.poster_source || '',
            poster_cache_key: episodes.find(ep => ep.poster_cache_key)?.poster_cache_key || '',
            episodes: episodes.sort((a, b) => (a.season - b.season) || (a.episode - b.episode)),
            latest: Math.max(...episodes.map(ep => ep.downloadedAt || 0))
          }));
          const cards = [...series.map(item => ({ ...item, cardType: 'series' })), ...movies.map(item => ({ ...item, cardType: 'movie' }))]
            .sort((a, b) => (b.latest || b.downloadedAt || 0) - (a.latest || a.downloadedAt || 0));
          activeContent.innerHTML = `
            <div class="offline-download-list offline-download-poster-grid">
              ${cards.map((card, index) => card.cardType === 'series' ? `
                <article class="offline-series-card" data-series-index="${index}">
                  <button class="offline-series-toggle" type="button" aria-expanded="false">
                    <span class="offline-series-poster"><img src="${escapeOfflineHtml(card.poster_path || SINEFLIX_POSTER_FALLBACK)}" data-offline-poster-key="${escapeOfflineHtml(card.poster_cache_key)}" data-offline-poster-source="${escapeOfflineHtml(card.poster_source)}" alt="${escapeOfflineHtml(card.title)} afişi" loading="lazy"><span class="offline-series-ready"><i data-lucide="check"></i> İNDİRİLDİ</span></span>
                    <span class="offline-series-summary"><strong>${escapeOfflineHtml(card.title)}</strong><small>${card.episodes.length} bölüm · ${new Set(card.episodes.map(ep => ep.season)).size} sezon</small></span>
                    <i data-lucide="chevron-down" class="offline-series-chevron"></i>
                  </button>
                  <div class="offline-series-episodes" hidden>${[...new Set(card.episodes.map(ep => ep.season))].sort((a,b) => a-b).map(season => `<section class="offline-series-season"><h3>Sezon ${season}</h3>${card.episodes.filter(ep => ep.season === season).map(ep => `<article class="offline-series-episode" data-offline-key="${escapeOfflineHtml(ep.key)}"><span class="offline-series-episode-no">${String(ep.episode).padStart(2, '0')}</span><span class="offline-series-episode-copy"><strong>${escapeOfflineHtml(ep.episodeTitle || ep.title)}</strong><small>Bölüm ${ep.episode} · ${formatBytes(ep.sizeBytes)}</small></span><button class="offline-play-btn" type="button" aria-label="Oynat"><i data-lucide="play"></i></button><button class="btn-delete-history btn-lib-delete" title="Cihazdan sil" aria-label="Cihazdan sil"><i data-lucide="trash-2"></i></button></article>`).join('')}</section>`).join('')}</div>
                </article>` : `
                <article class="offline-series-card offline-movie-card" data-offline-key="${escapeOfflineHtml(card.key)}">
                  <span class="offline-series-poster"><img src="${escapeOfflineHtml(card.poster_path || SINEFLIX_POSTER_FALLBACK)}" data-offline-poster-key="${escapeOfflineHtml(card.poster_cache_key)}" data-offline-poster-source="${escapeOfflineHtml(card.poster_source)}" alt="${escapeOfflineHtml(card.title)} afişi" loading="lazy"><span class="offline-series-ready"><i data-lucide="check"></i> İNDİRİLDİ</span></span>
                  <span class="offline-series-summary"><strong>${escapeOfflineHtml(card.title)}</strong><small>Film · ${formatBytes(card.sizeBytes)}</small></span>
                  <div class="offline-movie-actions"><button class="offline-play-btn" type="button"><i data-lucide="play"></i><span>Oynat</span></button><button class="btn-delete-history btn-lib-delete" title="Cihazdan sil" aria-label="Cihazdan sil"><i data-lucide="trash-2"></i></button></div>
                </article>`).join('')}
            </div>`;
          activeContent.querySelectorAll('.offline-series-poster img').forEach(image => {
            void (async () => {
              image.addEventListener('error', () => {
                if (image.dataset.fallbackApplied === 'true') return;
                image.dataset.fallbackApplied = 'true';
                image.src = SINEFLIX_POSTER_FALLBACK;
              }, { once: true });
              const key = image.dataset.offlinePosterKey;
              if (!key) return;
              const cachedPoster = await getOfflinePosterUrl(key, image.dataset.offlinePosterSource || '');
              if (cachedPoster && image.isConnected) image.src = cachedPoster;
            })().catch(() => {});
          });
          const playOfflineItem = async (row, item) => {
            if (!item) return;
            const button = row.querySelector('.offline-play-btn');
            button.disabled = true;
            try {
              const offlinePlaybackUrl = await getDownloadedPlaybackUrl(item.id, item.season, item.episode);
              if (!offlinePlaybackUrl) throw new Error('İndirilen video dosyası bulunamadı.');
              await openPlayerModal({
                type: item.type === 'movie' ? 'movie' : 'tv', isSeries: item.season !== null && item.episode !== null,
                tmdbId: item.id, title: item.season !== null && item.episode !== null ? item.title.replace(/\s*[·-]\s*\d+\.\s*Sezon\s+\d+\.\s*Bölüm.*$/i, '').trim() : item.title,
                seriesTitle: item.season !== null && item.episode !== null ? item.title.replace(/\s*[·-]\s*\d+\.\s*Sezon\s+\d+\.\s*Bölüm.*$/i, '').trim() : '',
                season: item.season || 1, episode: item.episode || 1,
                posterPath: item.poster_path || '', backdropPath: item.backdrop_path || '', offlinePlaybackUrl, offlineMediaKind: item.mediaKind
              });
            } catch (error) { showToast(error?.message || 'İndirilen içerik açılamadı.', 'error'); }
            finally { button.disabled = false; }
          };
          const deleteOfflineItem = async item => {
            if (!item) return;
            const ok = await showAppConfirm({
              title: 'İndirilen İçeriği Sil',
              message: `“${item.title}” indirilenlerden silinsin mi?`,
              confirmText: 'Sil',
              cancelText: 'Vazgeç',
              danger: true
            });
            if (!ok) return;
            await deleteOfflineMedia(item.id, item.season, item.episode);
            offlineItems = offlineItems.filter(entry => String(entry.key) !== String(item.key));
            const badge = container.querySelector('#tab-count-downloads');
            if (badge) badge.textContent = String(offlineItems.length);
            renderActiveTabContent();
            showToast('İndirilen içerik cihazdan silindi.', 'success');
          };
          activeContent.querySelectorAll('.offline-series-card:not(.offline-movie-card)').forEach((card, index) => {
            const seriesItem = cards.filter(item => item.cardType === 'series')[index];
            const toggle = card.querySelector('.offline-series-toggle');
            const episodesWrap = card.querySelector('.offline-series-episodes');
            toggle.addEventListener('click', () => {
              const open = toggle.getAttribute('aria-expanded') !== 'true';
              toggle.setAttribute('aria-expanded', String(open));
              episodesWrap.hidden = !open;
            });
            card.querySelectorAll('.offline-series-episode').forEach(row => {
              const item = seriesItem.episodes.find(ep => String(ep.key) === row.dataset.offlineKey);
              row.querySelector('.offline-play-btn').addEventListener('click', () => playOfflineItem(row, item));
              row.querySelector('.btn-lib-delete').addEventListener('click', () => deleteOfflineItem(item));
            });
          });
          activeContent.querySelectorAll('.offline-movie-card').forEach(card => {
            const item = movies.find(movie => String(movie.key) === card.dataset.offlineKey);
            card.querySelector('.offline-play-btn').addEventListener('click', () => playOfflineItem(card, item));
            card.querySelector('.btn-lib-delete').addEventListener('click', () => deleteOfflineItem(item));
          });
          renderIcons(activeContent);
          return;
        } else {
          const visibleChunk = filtered.slice(0, tabLimit);
          const hasMore = filtered.length > tabLimit;

          activeContent.innerHTML = `
            <div class="media-grid" id="grid-${currentTab}">
              ${visibleChunk.map(item => renderLibraryCard(item, currentTab)).join('')}
            </div>
            ${hasMore ? `
              <div class="lib-load-more-wrap" style="text-align: center; margin: 2rem 0 1rem;">
                <button id="btn-lib-load-more" class="btn-secondary" style="padding: 0.6rem 1.8rem; border-radius: var(--radius-full); font-size: 0.88rem;">
                  <span>Daha Fazla Göster (${filtered.length - tabLimit} içerik daha)</span>
                </button>
                <div class="lib-scroll-sentinel" style="height: 1px; margin-top: 1rem;"></div>
              </div>
            ` : ''}
          `;

          const grid = activeContent.querySelector(`#grid-${currentTab}`);

          const loadMoreItems = () => {
            const currentRendered = grid.querySelectorAll('.library-card-item').length;
            if (currentRendered >= filtered.length) {
              const wrap = activeContent.querySelector('.lib-load-more-wrap');
              if (wrap) wrap.remove();
              return;
            }

            const nextChunk = filtered.slice(currentRendered, currentRendered + 36);
            tabLimit = currentRendered + nextChunk.length;

            const nextHTML = nextChunk.map(item => renderLibraryCard(item, currentTab)).join('');
            grid.insertAdjacentHTML('beforeend', nextHTML);

            const remaining = filtered.length - tabLimit;
            const wrap = activeContent.querySelector('.lib-load-more-wrap');
            if (remaining > 0) {
              const btnSpan = wrap?.querySelector('#btn-lib-load-more span');
              if (btnSpan) btnSpan.textContent = `Daha Fazla Göster (${remaining} içerik daha)`;
            } else if (wrap) {
              wrap.remove();
            }

            prefetchBackdrops(nextChunk);
            bindDeleteButtons(grid);
            renderIcons(grid);
            attachMediaCardEvents(grid);
            upgradeLandscapeBackdrops(grid);
          };

          const loadMoreBtn = activeContent.querySelector('#btn-lib-load-more');
          if (loadMoreBtn) {
            loadMoreBtn.addEventListener('click', loadMoreItems);
          }

          const sentinel = activeContent.querySelector('.lib-scroll-sentinel');
          if (sentinel && 'IntersectionObserver' in window) {
            const sentinelObserver = new IntersectionObserver((entries) => {
              if (entries.some(e => e.isIntersecting)) {
                loadMoreItems();
              }
            }, { rootMargin: '400px 0px' });
            sentinelObserver.observe(sentinel);
          }

          // Re-bind delete buttons inside this rendered tab
          bindDeleteButtons(activeContent);

          // Prefetch and upgrade Fanart backdrops for active tab
          prefetchBackdrops(visibleChunk);
          attachMediaCardEvents(activeContent);
          upgradeLandscapeBackdrops(activeContent);
        }

        // Update Batch Clear button visibility
        if (batchClearBtn) {
          if (currentTab === 'completed' || currentTab === 'all-episodes' || currentTab === 'continue') {
            batchClearBtn.classList.remove('hidden');
            const labelSpan = batchClearBtn.querySelector('span');
            if (labelSpan) {
              labelSpan.textContent = 'Temizle';
            }
            if (currentTab === 'completed') batchClearBtn.title = 'Tamamlananlar listesini temizle';
            else if (currentTab === 'continue') batchClearBtn.title = 'İzlemeye devam et listesini temizle';
            else batchClearBtn.title = 'Bölüm izleme geçmişini temizle';
          } else {
            batchClearBtn.classList.add('hidden');
          }
        }

        renderIcons();
      };

      // Filter and Sort Engine for Active Tab
      const applyFilterAndSort = () => {
        tabLimit = 36;
        renderActiveTabContent();
      };

      // Tab switching handlers
      const tabs = container.querySelectorAll('#library-tabs .lib-nav-tab');
      tabs.forEach(tab => {
        tab.addEventListener('click', (e) => {
          e.preventDefault();
          const targetTab = tab.getAttribute('data-tab');
          if (currentTab === targetTab) return;

          tabs.forEach(t => t.classList.remove('active'));
          tab.classList.add('active');

          currentTab = targetTab;
          if (typeof window !== 'undefined' && window.sessionStorage) {
            try { window.sessionStorage.setItem('cp_lib_active_tab', targetTab); } catch (_) {}
          }
          container.querySelectorAll('.tab-content').forEach(tc => tc.classList.add('hidden'));
          const activeContent = container.querySelector(`#tab-${currentTab}`);
          if (activeContent) activeContent.classList.remove('hidden');

          tabLimit = 36;
          renderActiveTabContent();
        });
      });

      // Helper to dynamically refresh stats cards and segmented tab counts
      const refreshLibraryStats = () => {
        const updatedStats = getTotalWatchStats();
        const elTime = container.querySelector('#stat-total-watch') || container.querySelector('#stat-total-time');
        const elEp = container.querySelector('#stat-eps-count') || container.querySelector('#stat-episodes-count');
        const elMov = container.querySelector('#stat-movies-count');
        const elFav = container.querySelector('#stat-favs-count');
        if (elTime) elTime.textContent = updatedStats.formattedTotal || updatedStats.formattedTotalTime || '0 dk';
        if (elEp) elEp.textContent = `${updatedStats.totalEpisodes ?? updatedStats.episodesCount ?? 0} Bölüm`;
        if (elMov) elMov.textContent = `${updatedStats.totalMovies ?? updatedStats.moviesCount ?? 0} Film`;
        if (elFav) elFav.textContent = `${getFavorites().length + getWatchlist().length} Yapım`;

        const cCont = container.querySelector('#tab-count-continue');
        const cComp = container.querySelector('#tab-count-completed');
        const cFav = container.querySelector('#tab-count-favorites');
        const cWatch = container.querySelector('#tab-count-watchlist');
        const cAll = container.querySelector('#tab-count-all-episodes');
        if (cCont) cCont.textContent = getContinueWatchingList().length;
        if (cComp) cComp.textContent = getCompletedWatchList().length;
        if (cFav) cFav.textContent = getFavorites().length;
        if (cWatch) cWatch.textContent = getWatchlist().length;
        if (cAll) cAll.textContent = getWatchHistory().length;
      };

      // Helper to bind delete buttons per rendered tab
      const bindDeleteButtons = (scopeEl) => {
        if (!scopeEl) return;
        scopeEl.querySelectorAll('.btn-lib-delete').forEach(btn => {
          btn.addEventListener('click', async (e) => {
            e.stopPropagation();
            const wrapper = btn.closest('.library-card-item');
            if (!wrapper) return;

            const id = wrapper.getAttribute('data-id');
            const season = parseInt(wrapper.getAttribute('data-season') || '1', 10);
            const episode = parseInt(wrapper.getAttribute('data-episode') || '1', 10);
            const tab = wrapper.getAttribute('data-tab');
            const title = decodeURIComponent(wrapper.getAttribute('data-title') || 'İçerik');

            let confirmMsg = `"${title}" kaydını silmek istediğinize emin misiniz?`;
            if (tab === 'all-episodes') {
              confirmMsg = `"${title}" (Sezon ${season}, Bölüm ${episode}) izleme geçmişinizden silinsin mi?`;
            } else if (tab === 'continue') {
              confirmMsg = `"${title}" devam et listesinden kaldırılsın mı?`;
            } else if (tab === 'completed') {
              confirmMsg = `"${title}" tamamlananlar geçmişinden silinsin mi?`;
            } else if (tab === 'favorites') {
              confirmMsg = `"${title}" favorilerinizden kaldırılsın mı?`;
            } else if (tab === 'watchlist') {
              confirmMsg = `"${title}" izleme listenizden kaldırılsın mı?`;
            } else if (tab === 'downloads') {
              confirmMsg = `"${title}" indirilmiş içerik cihazınızdan silinsin mi?`;
            }

            const confirmed = await showAppConfirm({
              title: 'Kaydı Sil',
              message: confirmMsg,
              confirmText: 'Sil',
              cancelText: 'Vazgeç',
              danger: true
            });
            if (confirmed) {
              if (tab === 'all-episodes') {
                removeEpisodeFromHistory(id, season, episode);
              } else if (tab === 'continue' || tab === 'completed') {
                removeSeriesFromHistory(id);
              } else if (tab === 'favorites') {
                removeFavorite(id);
              } else if (tab === 'watchlist') {
                removeWatchlist(id);
              } else if (tab === 'downloads') {
                const offlineItem = offlineItems.find(it => String(it.id) === String(id) && (it.season || 1) === season && (it.episode || 1) === episode);
                deleteOfflineMedia(id, offlineItem?.season ?? null, offlineItem?.episode ?? null);
                offlineItems = offlineItems.filter(it => !(it.id === id && it.season === season && it.episode === episode));
              }

              showToast('✓ Kayıt başarıyla silindi.', 'success');

              wrapper.style.transition = 'all 0.28s ease-out';
              wrapper.style.transform = 'scale(0.85)';
              wrapper.style.opacity = '0';
              setTimeout(() => {
                wrapper.remove();
                refreshLibraryStats();
              }, 300);
            }
          });
        });
      };

      // Search input handler
      if (searchInput) {
        searchInput.addEventListener('input', (e) => {
          searchQuery = e.target.value.trim();
          if (searchClear) {
            searchClear.style.display = searchQuery ? 'block' : 'none';
          }
          applyFilterAndSort();
        });
      }

      if (searchClear) {
        searchClear.addEventListener('click', () => {
          if (searchInput) {
            searchInput.value = '';
            searchQuery = '';
            searchClear.style.display = 'none';
            applyFilterAndSort();
            searchInput.focus();
          }
        });
      }

      // Type Filter Segment handler
      const filterPills = container.querySelectorAll('#lib-type-filters .lib-segment-btn');
      filterPills.forEach(pill => {
        pill.addEventListener('click', () => {
          filterPills.forEach(p => p.classList.remove('active'));
          pill.classList.add('active');
          currentTypeFilter = pill.getAttribute('data-filter') || 'all';
          applyFilterAndSort();
        });
      });

      // Sorting handler
      if (sortSelect) {
        sortSelect.addEventListener('change', (e) => {
          currentSort = e.target.value;
          applyFilterAndSort();
        });
      }

      // Batch Clear Button Handler
      if (batchClearBtn) {
        batchClearBtn.addEventListener('click', async () => {
          let confirmMsg = 'Bu listedeki tüm kayıtları silmek istediğinize emin misiniz?';
          if (currentTab === 'completed') {
            confirmMsg = 'Tamamlananlar listesindeki tüm kayıtlar temizlensin mi?';
          } else if (currentTab === 'continue') {
            confirmMsg = 'İzlemeye devam et listesindeki tüm yarım kalanlar temizlensin mi?';
          } else if (currentTab === 'all-episodes') {
            confirmMsg = 'Tüm bölüm izleme geçmişiniz sıfırlansın mı?';
          }

          const confirmed = await showAppConfirm({
            title: 'Listeyi Temizle',
            message: confirmMsg,
            confirmText: 'Temizle',
            cancelText: 'Vazgeç',
            danger: true
          });
          if (confirmed) {
            if (currentTab === 'completed') {
              clearCompletedHistory();
            } else if (currentTab === 'continue') {
              clearCompletedHistory();
            } else if (currentTab === 'all-episodes') {
              clearAllWatchHistory();
            }

            showToast('✓ Liste başarıyla temizlendi.', 'success');
            
            // Refresh stats & tab counts
            refreshLibraryStats();
            renderActiveTabContent();
          }
        });
      }

      // Export JSON Button Handler
      const exportBtn = container.querySelector('#lib-export-btn');
      if (exportBtn) {
        exportBtn.addEventListener('click', () => {
          try {
            exportDataAsJSON();
            showToast('JSON yedekleme tamamlandı.', 'success');
          } catch (error) {
            showToast(error?.message || 'JSON yedeği kaydedilemedi.', 'error');
          }
        });
      }

      // Quick Import JSON Button Handler
      const importBtn = container.querySelector('#lib-import-btn');
      const fileInput = container.querySelector('#lib-file-input');
      if (importBtn && fileInput) {
        importBtn.addEventListener('click', () => fileInput.click());
        fileInput.addEventListener('change', (e) => {
          if (e.target.files && e.target.files.length > 0) {
            const file = e.target.files[0];
            const reader = new FileReader();
            reader.onload = (event) => {
              const res = importDataFromJSON(event.target.result, 'merge');
              if (res.success) {
                clearStorageCache();
                refreshLibraryStats();
                renderActiveTabContent();
                attachMediaCardEvents(container);
                renderIcons();
                showToast(`✓ Yedek başarıyla yüklendi! (${res.countHistory} izleme, ${res.countFavs} favori aktarıldı)`, 'success');
              } else {
                showToast(`Yükleme hatası: ${res.message || res.error}`, 'error');
              }
            };
            reader.onerror = () => showToast('Dosya okunamadı.', 'error');
            reader.readAsText(file);
          }
        });
      }

      // Open Data Manager Modal Handler
      const dataModalBtn = container.querySelector('#lib-data-modal-btn');
      if (dataModalBtn) {
        dataModalBtn.addEventListener('click', () => openDataManagerModal());
      }

      // Initial active tab render
      renderActiveTabContent();
      attachMediaCardEvents(container);
      renderIcons();

      // Background Anime Enrichment: automatically resolves any anime stored as TV series
      syncHistoryAnimeStatus().then(() => {
        refreshLibraryStats();
        renderActiveTabContent();
      }).catch(() => {});

      const onStorageChanged = (e) => {
        if (e && e.detail && e.detail.isProgressUpdate && document.getElementById('player-modal')) return;
        refreshLibraryStats();
        renderActiveTabContent();
      };
      window.addEventListener('sineflix_data_changed', onStorageChanged);
      window.addEventListener('cinepulse_data_changed', onStorageChanged);

      const onOfflineChanged = () => loadOfflineItems();
      window.addEventListener('cinepulse_offline_changed', onOfflineChanged);
    }
  };
}
