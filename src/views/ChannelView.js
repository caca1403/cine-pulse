import { renderIcons } from '../services/kabuk/icons.js';
import { renderMediaCard, attachMediaCardEvents } from '../components/ui/MediaCard.js';
import {
  getGroupedWatchHistory,
  getCompletedWatchList,
  getFavorites,
  getWatchlist,
  filterForActiveProfile,
  getActiveProfile,
  isKidProfileActive,
  isItemKidSafe,
  isWatchlist,
  toggleWatchlist
} from '../services/altyapi/storage.js';
import {
  fetchTrending,
  fetchPopularSeries,
  fetchPopularMovies,
  fetchRecommendations,
  fetchDiscoverMedia,
  getImageUrl,
  TMDB_IMAGE_SIZES
} from '../services/icerik/tmdbApi.js';
import { modeliHazirla2, gosterimKaydet, tiklamaKaydet } from '../services/kisisel/kisiselMotor.js';
import { fetchPersonalizedRows, onerilenlerdenCikar, adaylariTekillestir } from '../services/kisisel/recommendationEngine.js';
import { profilKur, TUR_ADLARI } from '../services/kisisel/zevkProfili.js';
import {
  MOOD_FILTERS,
  TASTE_SEED_GENRES,
  medyaTipi,
  medyaAnahtari,
  ogeYili,
  eslesmePuaniHesapla,
  modFiltrele,
  reddedilenleriAyikla,
  tohumlariSec,
  eslesmeNedeniMetni,
  getDismissedRecs,
  addDismissedRec,
  getTasteSeeds,
  saveTasteSeeds
} from '../services/kisisel/oneriSkor.js';
import { openPlayerModal } from '../components/player/openPlayer.js';
import { showToast } from '../components/ui/Toast.js';
import '../styles/home-polish.css';
import '../styles/channel-netflix.css';

const SNAPSHOT_TTL_MS = 5 * 60 * 1000;
let feedSnapshot = null;

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]
  ));
}

function renderSkeleton() {
  const cards = Array.from({ length: 6 }, () => '<div class="channel-skeleton-card cp-skeleton"></div>').join('');
  return `
    <div class="container">
      <div class="channel-skeleton-hero cp-skeleton" aria-label="Öneri Merkezi yükleniyor"></div>
      <div class="channel-skeleton-rail">${cards}</div>
      <div class="channel-skeleton-rail">${cards}</div>
    </div>
  `;
}

function renderSpotlight(item, profil, seedTitle) {
  if (!item) return '';
  const type = medyaTipi(item);
  const isSeries = type === 'tv';
  const title = escapeHtml(item.title || item.name || 'Önerilen Yapım');
  const year = ogeYili(item);
  const rating = Number(item.vote_average || 0);
  const matchPct = eslesmePuaniHesapla(item, profil, { seedMatch: Boolean(seedTitle) });
  const reason = escapeHtml(eslesmeNedeniMetni(item, profil, seedTitle));
  const backdropUrl = getImageUrl(item.backdrop_path || item.poster_path, TMDB_IMAGE_SIZES.BACKDROP_LARGE);
  const inWatchlist = isWatchlist(item.id);
  const overview = escapeHtml(item.overview || 'Zevk profilin ve izleme alışkanlıkların doğrultusunda senin için seçildi.');

  return `
    <article class="channel-spotlight" data-spotlight-key="${medyaAnahtari(item)}">
      ${backdropUrl ? `<img class="channel-spotlight-backdrop" src="${backdropUrl}" alt="${title}" loading="eager" decoding="async" />` : ''}
      <div class="channel-spotlight-scrim" aria-hidden="true"></div>
      <div class="channel-spotlight-body">
        <div class="channel-spotlight-kicker">
          <i data-lucide="wand-2" aria-hidden="true"></i>
          <span>Bugün Senin İçin Seçtik</span>
        </div>
        <div class="channel-spotlight-badges">
          <span class="channel-match-badge">%${matchPct} Eşleşme</span>
          <span class="channel-reason-chip">${reason}</span>
        </div>
        <h2 class="channel-spotlight-title">${title}</h2>
        <div class="channel-spotlight-meta">
          <span>${isSeries ? 'Dizi' : 'Film'}</span>
          ${year ? `<span class="dot"></span><span>${year}</span>` : ''}
          ${rating > 0 ? `<span class="dot"></span><span>★ ${rating.toFixed(1)}</span>` : ''}
        </div>
        <p class="channel-spotlight-overview">${overview}</p>
        <div class="channel-spotlight-actions">
          <button type="button" class="channel-btn-play" id="rec-hero-play">
            <i data-lucide="play" aria-hidden="true"></i> Hemen İzle
          </button>
          <button type="button" class="channel-btn-ghost ${inWatchlist ? 'is-active' : ''}" id="rec-hero-watchlist">
            <i data-lucide="${inWatchlist ? 'check' : 'plus'}" aria-hidden="true"></i>
            <span>${inWatchlist ? 'Listemde' : 'Listem'}</span>
          </button>
          <button type="button" class="channel-btn-ghost" id="rec-hero-detail">
            <i data-lucide="info" aria-hidden="true"></i> İncele
          </button>
          <button type="button" class="channel-btn-dismiss" id="rec-hero-dismiss" title="Bu öneriyi gizle ve sıradakine geç">
            <i data-lucide="x" aria-hidden="true"></i> İlgilenmiyorum
          </button>
        </div>
      </div>
    </article>
  `;
}

function renderDnaAndMoodBar(profil, activeMood, watchCount, seedGenres) {
  const topGenres = (profil?.turSira || []).slice(0, 3).map((g) => g.ad);
  const fallbackNames = seedGenres.map((id) => TUR_ADLARI[id]).filter(Boolean).slice(0, 3);
  const displayGenres = topGenres.length ? topGenres : fallbackNames;

  return `
    <div class="channel-dna-bar">
      <div class="channel-dna-top">
        <div class="channel-dna-info">
          <span class="channel-dna-label">
            <i data-lucide="dna" aria-hidden="true"></i> Zevk DNA'n
          </span>
          <div class="channel-dna-tags">
            ${displayGenres.length
              ? displayGenres.map((ad) => `<span class="channel-dna-tag">${escapeHtml(ad)}</span>`).join('')
              : '<span class="channel-dna-tag">Keşif Modu</span>'}
          </div>
        </div>
        <span class="channel-dna-count">${watchCount} izleme sinyali analiz edildi</span>
      </div>
      <div class="channel-mood-pills" role="tablist" aria-label="Mod filtreleri">
        ${MOOD_FILTERS.map((m) => `
          <button
            type="button"
            role="tab"
            aria-selected="${activeMood === m.id ? 'true' : 'false'}"
            class="channel-mood-pill ${activeMood === m.id ? 'active' : ''}"
            data-mood="${m.id}"
          >
            <i data-lucide="${m.icon}" aria-hidden="true"></i>
            <span>${m.label}</span>
          </button>
        `).join('')}
      </div>
    </div>
  `;
}

function renderColdStartPicker(selectedSeeds) {
  const chosen = new Set(selectedSeeds);
  return `
    <section class="channel-coldstart" aria-label="Hızlı zevk seçimi">
      <div class="channel-coldstart-head">
        <div>
          <h2>Sevdiğin 3 türü seç — motoru anında eğitelim</h2>
          <p>Henüz yeterli izleme geçmişin yok. Seçtiğin türlere göre Öneri Merkezi anında kişiselleşir.</p>
        </div>
        <button type="button" class="channel-seed-save" id="rec-save-seeds" ${chosen.size < 1 ? 'disabled' : ''}>
          <i data-lucide="sparkles" aria-hidden="true"></i>
          <span>Önerileri Oluştur (${chosen.size}/3)</span>
        </button>
      </div>
      <div class="channel-coldstart-genres">
        ${TASTE_SEED_GENRES.map((g) => `
          <button
            type="button"
            class="channel-seed-chip ${chosen.has(g.id) ? 'selected' : ''}"
            data-seed-genre="${g.id}"
          >${g.label}</button>
        `).join('')}
      </div>
    </section>
  `;
}

function renderRail(id, baslik, aciklama, ikon, renk, items, minItems = 4) {
  if (!Array.isArray(items) || items.length < minItems) return '';
  return `
    <section class="rail-section channel-rail-section reco-row" id="${id}" aria-label="${escapeHtml(baslik)}">
      <div class="container">
        <div class="channel-rail-header">
          <div class="channel-rail-title-wrap">
            <div>
              <h2 class="channel-rail-title">
                <span class="rail-icon-pill" style="--rail-color:${renk}">
                  <i data-lucide="${ikon}" aria-hidden="true"></i>
                </span>
                <span>${escapeHtml(baslik)}</span>
              </h2>
              <p class="channel-rail-subtitle">${escapeHtml(aciklama)}</p>
            </div>
          </div>
          <div class="channel-rail-controls">
            <button type="button" class="channel-rail-arrow" data-rail-dir="left" data-rail-target="${id}" aria-label="Sola kaydır">
              <i data-lucide="chevron-left" aria-hidden="true"></i>
            </button>
            <button type="button" class="channel-rail-arrow" data-rail-dir="right" data-rail-target="${id}" aria-label="Sağa kaydır">
              <i data-lucide="chevron-right" aria-hidden="true"></i>
            </button>
          </div>
        </div>
        <div class="card-rail">${items.slice(0, 30).map((oge) => renderMediaCard(oge)).join('')}</div>
      </div>
    </section>
  `;
}

export function renderChannelView() {
  return {
    html: `
      <div class="channel-rec-view">
        <header class="container channel-rec-topbar">
          <div class="channel-rec-brand">
            <span class="channel-rec-logo" aria-hidden="true">
              <i data-lucide="wand-2"></i>
            </span>
            <div>
              <span class="channel-rec-eyebrow">ÖĞRENDİKÇE İYİLEŞİR</span>
              <h1 class="channel-rec-title">Öneri Merkezi</h1>
            </div>
          </div>
          <button type="button" class="channel-rec-refresh-btn" id="reco-refresh">
            <i data-lucide="refresh-cw" aria-hidden="true"></i>
            <span>Yenile</span>
          </button>
        </header>
        <div id="channel-rec-content">${renderSkeleton()}</div>
      </div>
    `,
    init: (container) => {
      const contentEl = container.querySelector('#channel-rec-content');
      const refreshBtn = container.querySelector('#reco-refresh');
      if (!contentEl) return;

      renderIcons(container);

      let disposed = false;
      let observer = null;
      const impressionTimers = new Map();
      let activeMood = 'all';
      let currentData = null;
      let selectedSeeds = new Set(getTasteSeeds());

      const timersTemizle = () => {
        impressionTimers.forEach(clearTimeout);
        impressionTimers.clear();
        observer?.disconnect();
        observer = null;
      };

      const dispose = () => {
        disposed = true;
        timersTemizle();
        window.removeEventListener('hashchange', dispose);
        window.removeEventListener('pagehide', dispose);
      };
      window.addEventListener('hashchange', dispose, { once: true });
      window.addEventListener('pagehide', dispose, { once: true });

      const impressionsBagla = () => {
        timersTemizle();
        const cards = [...contentEl.querySelectorAll('.reco-row .media-card[data-id]')];
        if (!cards.length) return;
        if (typeof IntersectionObserver !== 'function') {
          for (const card of cards.slice(0, 5)) {
            gosterimKaydet([{ id: card.dataset.id, type: card.dataset.type || '' }], 'ana');
          }
          return;
        }
        observer = new IntersectionObserver((entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting && entry.intersectionRatio >= 0.5) {
              if (impressionTimers.has(entry.target)) continue;
              impressionTimers.set(entry.target, setTimeout(() => {
                if (!disposed && entry.target.isConnected) {
                  const rowId = entry.target.closest('.reco-row')?.id || '';
                  const source = rowId.startsWith('reco-seed-') ? 'favoriler' : 'ana';
                  gosterimKaydet([{
                    id: entry.target.dataset.id,
                    type: entry.target.dataset.type || ''
                  }], source);
                }
                impressionTimers.delete(entry.target);
                observer?.unobserve(entry.target);
              }, 900));
            } else {
              const timer = impressionTimers.get(entry.target);
              if (timer) clearTimeout(timer);
              impressionTimers.delete(entry.target);
            }
          }
        }, { threshold: 0.5 });
        cards.forEach((card) => observer.observe(card));
      };

      const renderCurrentState = () => {
        if (disposed || !currentData) return;
        const dismissed = getDismissedRecs();
        const {
          profil,
          watchCount,
          needsColdStart,
          seedRows,
          personalizedPool,
          seriesPool,
          hiddenGemsPool
        } = currentData;

        const filterAndClean = (list, { seedMatch = false } = {}) => {
          const clean = reddedilenleriAyikla(list, dismissed);
          const mooded = modFiltrele(clean, activeMood);
          return mooded
            .slice()
            .sort((a, b) => eslesmePuaniHesapla(b, profil, { seedMatch }) - eslesmePuaniHesapla(a, profil, { seedMatch }));
        };

        const filteredPersonalized = filterAndClean(personalizedPool);
        const filteredSeries = filterAndClean(seriesPool);
        const filteredGems = filterAndClean(hiddenGemsPool);
        const filteredSeeds = seedRows
          .map((sr) => ({ ...sr, items: filterAndClean(sr.items, { seedMatch: true }) }))
          .filter((sr) => sr.items.length >= 4);

        const spotlightPool = filteredSeeds[0]?.items?.length
          ? filteredSeeds[0].items
          : filteredPersonalized;
        const spotlightItem = spotlightPool[0] || filteredSeries[0] || filteredGems[0] || null;
        const spotlightSeedTitle = filteredSeeds[0]?.items?.[0]?.id === spotlightItem?.id
          ? filteredSeeds[0].seedTitle
          : '';

        const railsHtml = [
          ...filteredSeeds.map((sr, idx) => renderRail(
            `reco-seed-${idx}`,
            `İzlediğin ${sr.seedTitle} Gibi Yapımlar`,
            'İzlediğin ve beğendiğin yapıma benzer, henüz keşfetmediğin içerikler.',
            'heart',
            '#f472b6',
            sr.items
          )),
          renderRail(
            'reco-personalized',
            'Zevk Profiline Özel Seçki',
            'Tür uyumun, TMDB güven puanı ve tazelik skoruna göre sıralandı.',
            'sparkles',
            '#dfff76',
            filteredPersonalized
          ),
          renderRail(
            'reco-hidden-gems',
            'Yüksek Puanlı Gizli Cevherler',
            'Ana akışta gözden kaçabilen, izleyicilerden yüksek puan almış yapımlar.',
            'gem',
            '#a78bfa',
            filteredGems
          ),
          renderRail(
            'reco-evening-series',
            'Bu Akşam Başlanacak Diziler',
            'Tek oturuşta içine çeken, zevkine en yakın dizi önerileri.',
            'tv-2',
            '#34d399',
            filteredSeries
          )
        ].join('');

        contentEl.innerHTML = `
          <div class="container channel-spotlight-wrap">
            ${renderSpotlight(spotlightItem, profil, spotlightSeedTitle)}
          </div>
          <div class="container">
            ${renderDnaAndMoodBar(profil, activeMood, watchCount, [...selectedSeeds])}
            ${needsColdStart ? renderColdStartPicker([...selectedSeeds]) : ''}
          </div>
          ${railsHtml || '<div class="container"><div class="channel-empty-state">Seçili mod filtresi için uygun yapım bulunamadı. Farklı bir mod seçmeyi dene.</div></div>'}
        `;

        renderIcons(contentEl);
        attachMediaCardEvents(contentEl);
        impressionsBagla();

        // Hero action handlers
        if (spotlightItem) {
          const type = medyaTipi(spotlightItem);
          const isSeries = type === 'tv';
          const title = spotlightItem.title || spotlightItem.name || '';
          const year = ogeYili(spotlightItem);

          contentEl.querySelector('#rec-hero-play')?.addEventListener('click', async () => {
            try {
              await openPlayerModal({
                type,
                isSeries,
                isAnime: false,
                tmdbId: spotlightItem.id,
                title: isSeries ? `${title} - S1E1` : title,
                seriesTitle: title,
                originalTitle: spotlightItem.original_title || spotlightItem.original_name || title,
                year: year ? String(year) : '',
                season: isSeries ? 1 : undefined,
                episode: isSeries ? 1 : undefined,
                posterPath: spotlightItem.poster_path || '',
                backdropPath: spotlightItem.backdrop_path || '',
                currentTime: 0
              });
            } catch (err) {
              console.error('[ChannelView] Hero oynatma hatası:', err);
              showToast('Oynatıcı açılırken bir sorun oluştu.', 'error');
            }
          });

          const wlBtn = contentEl.querySelector('#rec-hero-watchlist');
          wlBtn?.addEventListener('click', () => {
            toggleWatchlist({ ...spotlightItem, type, media_type: type });
            const nowIn = isWatchlist(spotlightItem.id);
            wlBtn.classList.toggle('is-active', nowIn);
            wlBtn.innerHTML = `<i data-lucide="${nowIn ? 'check' : 'plus'}" aria-hidden="true"></i><span>${nowIn ? 'Listemde' : 'Listem'}</span>`;
            renderIcons(wlBtn);
            showToast(nowIn ? 'Listene eklendi' : 'Listenden çıkarıldı', 'success');
          });

          contentEl.querySelector('#rec-hero-detail')?.addEventListener('click', () => {
            window.location.hash = `#detail?type=${type}&id=${spotlightItem.id}`;
          });

          contentEl.querySelector('#rec-hero-dismiss')?.addEventListener('click', () => {
            addDismissedRec(spotlightItem);
            showToast('Öneri gizlendi, sıradaki eşleşmeye geçiliyor.', 'info');
            renderCurrentState();
          });
        }
      };

      const yukle = async (forceRefresh = false) => {
        if (disposed) return;
        const profile = getActiveProfile();
        const isKid = isKidProfileActive();
        const gecmis = filterForActiveProfile(getGroupedWatchHistory() || []);
        const tamamlanan = filterForActiveProfile(getCompletedWatchList() || []);
        const favoriler = filterForActiveProfile(getFavorites() || []);
        const watchlist = filterForActiveProfile(getWatchlist() || []);
        const seedKey = [...selectedSeeds].sort().join(',');
        const snapKey = `${profile?.id || 'default'}:${isKid}:${gecmis.length}:${tamamlanan.length}:${favoriler.length}:${seedKey}`;

        if (!forceRefresh && feedSnapshot && feedSnapshot.key === snapKey && (Date.now() - feedSnapshot.at) < SNAPSHOT_TTL_MS) {
          currentData = feedSnapshot.data;
          renderCurrentState();
          return;
        }

        refreshBtn?.classList.add('is-loading');
        if (!currentData) {
          contentEl.innerHTML = renderSkeleton();
        }

        const watchCount = new Set([...gecmis, ...tamamlanan, ...favoriler].map((x) => x?.id).filter(Boolean)).size;
        const savedSeedIds = getTasteSeeds();
        const needsColdStart = watchCount < 2 && savedSeedIds.length === 0;

        // Build taste profile (augment with cold-start genre seeds if selected)
        const syntheticSeedItems = savedSeedIds.length
          ? [{ id: 'seed-profile', genre_ids: savedSeedIds, addedAt: Date.now() }]
          : [];
        const profil = profilKur({
          favoriler: [...favoriler, ...syntheticSeedItems],
          watchlist,
          tamamlanan,
          gecmis
        });

        const [trending, tv, movies, ...seedDiscover] = await Promise.all([
          fetchTrending().catch(() => []),
          fetchPopularSeries().catch(() => []),
          fetchPopularMovies().catch(() => []),
          ...(savedSeedIds.slice(0, 2).map((gid) =>
            fetchDiscoverMedia({ type: 'movie', genreId: String(gid), page: 1, sortBy: 'vote_average.desc' }).catch(() => [])
          ))
        ]);
        if (disposed) return;

        const fallbackAdaylar = [...(trending || []), ...(tv || []), ...(movies || []), ...seedDiscover.flat()]
          .filter((oge) => oge && oge.id != null && (!isKid || isItemKidSafe(oge)));

        let model = null;
        try {
          model = await modeliHazirla2({ ekKayitlar: [...gecmis, ...tamamlanan, ...favoriler, ...watchlist, ...fallbackAdaylar] });
        } catch (error) {
          console.warn('[Öneri Merkezi] Yerel model hazırlanamadı:', error);
        }
        if (disposed) return;

        const excluded = onerilenlerdenCikar({ gecmis, tamamlanan, favoriler, watchlist });
        const topSeeds = tohumlariSec({ favoriler, tamamlanan, gecmis }, 2);

        const [oneriler, ...seedRecs] = await Promise.all([
          fetchPersonalizedRows({
            gecmis,
            tamamlanan,
            favoriler,
            watchlist,
            model,
            fallbackAdaylar,
            adet: 36,
            isKid,
            guvenliMi: isItemKidSafe
          }),
          ...topSeeds.map((seed) =>
            fetchRecommendations(medyaTipi(seed), seed.id, 1)
              .then((res) => ({
                seedTitle: seed.title || seed.name || '',
                items: adaylariTekillestir(
                  (res || []).filter((x) => !isKid || isItemKidSafe(x)),
                  excluded
                )
              }))
              .catch(() => ({ seedTitle: '', items: [] }))
          )
        ]);
        if (disposed) return;

        const combinedPool = adaylariTekillestir([
          ...(oneriler?.seninIcin || []),
          ...(oneriler?.sanaOzelFilmler || []),
          ...(oneriler?.sanaOzelDiziler || []),
          ...fallbackAdaylar
        ], excluded);

        const hiddenGemsPool = combinedPool.filter((item) =>
          Number(item.vote_average) >= 7.4 && Number(item.popularity || 0) < 80
        );
        const seriesPool = adaylariTekillestir([
          ...(oneriler?.sanaOzelDiziler || []),
          ...combinedPool.filter((item) => medyaTipi(item) === 'tv')
        ], excluded);

        currentData = {
          profil,
          watchCount,
          needsColdStart,
          seedRows: seedRecs.filter((s) => s.seedTitle && s.items.length > 0),
          personalizedPool: combinedPool,
          seriesPool,
          hiddenGemsPool
        };
        feedSnapshot = { key: snapKey, at: Date.now(), data: currentData };
        refreshBtn?.classList.remove('is-loading');
        renderCurrentState();
      };

      // Delegated UI interactions
      refreshBtn?.addEventListener('click', () => yukle(true));

      contentEl.addEventListener('click', (event) => {
        const moodBtn = event.target?.closest?.('[data-mood]');
        if (moodBtn) {
          activeMood = moodBtn.dataset.mood || 'all';
          renderCurrentState();
          return;
        }

        const arrowBtn = event.target?.closest?.('[data-rail-target]');
        if (arrowBtn) {
          const railEl = contentEl.querySelector(`#${arrowBtn.dataset.railTarget} .card-rail`);
          if (railEl) {
            const delta = arrowBtn.dataset.railDir === 'left' ? -520 : 520;
            railEl.scrollBy({ left: delta, behavior: 'smooth' });
          }
          return;
        }

        const seedChip = event.target?.closest?.('[data-seed-genre]');
        if (seedChip) {
          const gid = Number(seedChip.dataset.seedGenre);
          if (selectedSeeds.has(gid)) {
            selectedSeeds.delete(gid);
          } else if (selectedSeeds.size < 3) {
            selectedSeeds.add(gid);
          } else {
            showToast('En fazla 3 tür seçebilirsin.', 'info');
          }
          seedChip.classList.toggle('selected', selectedSeeds.has(gid));
          const saveBtn = contentEl.querySelector('#rec-save-seeds');
          if (saveBtn) {
            saveBtn.disabled = selectedSeeds.size < 1;
            const label = saveBtn.querySelector('span');
            if (label) label.textContent = `Önerileri Oluştur (${selectedSeeds.size}/3)`;
          }
          return;
        }

        if (event.target?.closest?.('#rec-save-seeds')) {
          if (selectedSeeds.size < 1) return;
          saveTasteSeeds([...selectedSeeds]);
          showToast('Zevk tohumların kaydedildi! Öneriler güncelleniyor.', 'success');
          yukle(true);
        }
      });

      contentEl.addEventListener('click', (event) => {
        const card = event.target?.closest?.('.reco-row .media-card[data-id]');
        if (!card) return;
        const rowId = card.closest('.reco-row')?.id || '';
        const source = rowId.startsWith('reco-seed-') ? 'favoriler' : 'ana';
        tiklamaKaydet({ id: card.dataset.id, type: card.dataset.type || '' }, source);
      }, { capture: true });

      yukle(false);
    }
  };
}
