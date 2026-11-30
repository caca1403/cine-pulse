import { renderIcons } from '../../services/kabuk/icons.js';
/* ==========================================================================
   CinePulse Studio - Season & Episode Selector Component
   Renders season tabs and episode cards with REAL TMDB overviews,
   instant episode click-to-play, interactive mark-as-watched toggles,
   bulk season watched actions, and halfway in-progress markers.
   ========================================================================== */

import { fetchSeasonDetails, getImageUrl, TMDB_IMAGE_SIZES, SINEFLIX_POSTER_FALLBACK } from '../../services/icerik/tmdbApi.js';
import { getMediaProgress, getWatchHistory, isMediaWatched, toggleEpisodeWatched, markSeasonEpisodesWatched, isSeasonFullyWatched, setMediaHalfway } from '../../services/altyapi/storage.js';
import { showToast } from '../ui/Toast.js';
// Madde 3 (kullanıcı 2026-10-28): bölüm kartından indirme. Yeni servis YOK —
// mevcut çevrimdışı indirme servisinin TEK giriş fonksiyonuna bağlanılır:
// startOfflineDownload(mediaData, onProgress, signal) (offlineManager.js).
import { startOfflineDownload, isMediaDownloaded } from '../../services/kabuk/offlineManager.js';
import { getStreamingServersProgressive } from '../../services/kaynak/providerAggregator.js';

// Oturum içi indirme durum tablosu: "tvId:sX:eY" → { durum, yuzde }.
// Yeniden çizimde butonların durumu kaybolmasın diye modül düzeyinde tutulur;
// servisin 'cinepulse_offline_changed' olayı bitti işaretini tamamlar.
const indirmeDurumu = new Map();
const indirmeAnahtari = (tvId, s, e) => `${tvId}:s${s}:e${e}`;
try {
  window.addEventListener('cinepulse_offline_changed', (olay) => {
    if (olay?.detail?.action !== 'delete') return;
    for (const [anahtar, deger] of indirmeDurumu) {
      if (deger.durum === 'bitti' && String(olay.detail.key || '').startsWith(String(anahtar.split(':s')[0]) + '_')) {
        indirmeDurumu.delete(anahtar);
      }
    }
  });
} catch (_) { /* olay kancası opsiyoneldir */ }

/** Bölüm için indirilebilir bir yayın hattı bul: sağlayıcı havuzunu tek sefer
 *  tara, oynatılabilir ilk doğrudan/HLS adresi dön. Magnet → elenir (tarayıcı
 *  ve çevrimdışı önbek yerel torrent motoru gerektirir). */
async function indirilebilirAkisBul({ tvId, seriesTitle, originalTitle, sezon, bolum, isAnime }) {
  const toplanan = [];
  await getStreamingServersProgressive({
    type: isAnime ? 'anime' : 'tv',
    tmdbId: tvId,
    title: seriesTitle,
    seriesTitle,
    originalTitle: originalTitle || '',
    season: sezon,
    episode: bolum,
    onUpdate: ({ dubbed = [], subtitled = [] } = {}) => {
      for (const s of [...dubbed, ...subtitled]) {
        const adres = s?.streamUrl || s?.url || '';
        if (adres && !adres.startsWith('magnet:') && /^https?:\/\//i.test(adres)) toplanan.push(s);
      }
    }
  }).catch(() => null);
  const direkt = toplanan.find(s => (s.isDirectVideo || /\.(?:mp4|m4v|webm|mkv)(?:[?#]|$)/i.test(s.streamUrl || s.url || '')) && !s.isHls);
  return direkt || toplanan[0] || null;
}

/** Buton görsel durumunu (boşta / kuyrukta / sürüyor / bitti) yeniden çizer.
 *  İkon daima <i data-lucide> olarak yazılır; renderIcons svg'ye çevirir. */
function indirmeButonunuCiz(btn) {
  if (!btn) return;
  const tvId = btn.getAttribute('data-tv-id');
  const s = parseInt(btn.getAttribute('data-season'), 10);
  const e = parseInt(btn.getAttribute('data-episode'), 10);
  const kayit = indirmeDurumu.get(indirmeAnahtari(tvId, s, e));
  let ad = 'download';
  let spin = false;
  if (kayit?.durum === 'bitti') ad = 'check-circle-2';
  else if (kayit) { ad = 'loader-2'; spin = true; }
  btn.innerHTML = `<i data-lucide="${ad}"${spin ? ' class="spin-loader"' : ''} style="width:13px;height:13px;"></i>`;
  if (kayit) {
    btn.classList.add('is-inde');
    btn.title = kayit.durum === 'bitti'
      ? 'Bu bölüm cihazda indirili'
      : kayit.durum === 'indiriliyor'
        ? `İndiriliyor${kayit.yuzde ? ` · %${kayit.yuzde}` : '…'}`
        : 'İndirme kuyrukta — kaynak aranıyor';
  } else {
    btn.classList.remove('is-inde');
    btn.title = 'Bölümü cihaza indir';
  }
  renderIcons(btn);
}

export async function renderSeasonSelector({ tvId, seriesTitle, originalTitle = '', seriesOverview = '', seasons = [], posterPath = '', backdropPath = '', isAnime = false, spoilerFree = false }) {
  const validSeasons = seasons.filter(s => s.season_number > 0);
  if (validSeasons.length === 0 && seasons.length > 0) validSeasons.push(seasons[0]);

  const activeSeasonNumber = validSeasons.length > 0 ? validSeasons[0].season_number : 1;
  const initialEpCount = validSeasons.length > 0 ? (validSeasons[0].episode_count || 10) : 10;
  const isInitialSeasonWatched = isSeasonFullyWatched(tvId, activeSeasonNumber, initialEpCount);
  let spoilerSafeEnabled = Boolean(spoilerFree);
  let refreshSpoilerSafe = null;

  const html = `
    <div class="season-selector-wrapper">
      <div class="season-selector-header">
        <div style="display: flex; align-items: center; gap: 0.65rem;">
          <span class="rail-icon-pill" style="--rail-color: #dfff76; width: 28px; height: 28px;">
            <i data-lucide="layers" style="width: 15px; height: 15px;"></i>
          </span>
          <h2 class="season-selector-title" style="margin: 0;">Sezonlar ve Bölümler</h2>
        </div>

        <!-- Bulk Mark Current Season Watched Button -->
        <button id="btn-mark-season-all" class="btn-secondary" style="padding: 0.45rem 1.1rem; font-size: 0.82rem; border-radius: var(--radius-full); display: inline-flex; align-items: center; gap: 0.45rem; cursor: pointer; ${isInitialSeasonWatched ? 'background: rgba(16, 185, 129, 0.2); border-color: #10b981; color: #10b981;' : ''}">
          <i data-lucide="${isInitialSeasonWatched ? 'check-circle-2' : 'check-check'}" style="width: 14px; height: 14px;"></i>
          <span>${isInitialSeasonWatched ? 'Bu Sezon İzlendi' : 'Bu Sezonu İzlendi İşaretle'}</span>
        </button>
      </div>

      <!-- Luxury Segmented Season Pills Track with PC Arrows & Scroll Support -->
      <div class="season-tabs-wrapper" style="position: relative; display: flex; align-items: center; margin-bottom: 1.5rem; width: 100%;">
        <button class="season-nav-arrow left" id="btn-season-prev" title="Önceki Sezonlar" aria-label="Geri">
          <i data-lucide="chevron-left" style="width:16px;height:16px;"></i>
        </button>
        <div class="season-pills-track" id="season-tabs-bar">
          ${validSeasons.map(season => `
            <button class="season-pill ${season.season_number === activeSeasonNumber ? 'active' : ''}" data-season="${season.season_number}" data-ep-count="${season.episode_count || 10}">
              ${season.name || `${season.season_number}. Sezon`} <span style="opacity: 0.75; font-size: 0.72rem; margin-left: 0.2rem;">(${season.episode_count} Bölüm)</span>
            </button>
          `).join('')}
        </div>
        <button class="season-nav-arrow right" id="btn-season-next" title="Sonraki Sezonlar" aria-label="İleri">
          <i data-lucide="chevron-right" style="width:16px;height:16px;"></i>
        </button>
      </div>

      <div class="episodes-grid" id="episode-grid-container">
        <div style="padding: 3rem; text-align: center; color: var(--text-muted); grid-column: 1/-1;">
          <i data-lucide="loader-2" class="spin-loader" style="width: 24px; height: 24px; margin-bottom: 0.5rem;"></i>
          <div>Bölümler yükleniyor...</div>
        </div>
      </div>
    </div>
  `;

  return {
    html,
    init: (container) => {
      if (!container) return;
      
      let currentActiveSeason = activeSeasonNumber;
      let currentEpCount = initialEpCount;

      const updateSeasonBtnVisual = () => {
        const seasonAllBtn = container.querySelector('#btn-mark-season-all');
        if (!seasonAllBtn) return;
        const isWatched = isSeasonFullyWatched(tvId, currentActiveSeason, currentEpCount);
        const span = seasonAllBtn.querySelector('span');
        const icon = seasonAllBtn.querySelector('i');
        if (span) span.textContent = isWatched ? 'Bu Sezon İzlendi' : 'Bu Sezonu İzlendi İşaretle';
        if (icon) icon.setAttribute('data-lucide', isWatched ? 'check-circle-2' : 'check-check');
        if (isWatched) {
          seasonAllBtn.style.background = 'rgba(16, 185, 129, 0.2)';
          seasonAllBtn.style.borderColor = '#10b981';
          seasonAllBtn.style.color = '#10b981';
        } else {
          seasonAllBtn.style.background = '';
          seasonAllBtn.style.borderColor = '';
          seasonAllBtn.style.color = '';
        }
        renderIcons();
      };

      loadSeasonEpisodes(tvId, seriesTitle, seriesOverview, currentActiveSeason, container, posterPath, backdropPath, originalTitle, validSeasons, updateSeasonBtnVisual, isAnime, spoilerSafeEnabled);

      // Instant Real-Time Synchronization with Watch History & Player without page refresh
      const onDataChanged = (e) => {
        if (e && e.detail && e.detail.isProgressUpdate && document.getElementById('player-modal')) return;
        const gridContainer = container.querySelector('#episode-grid-container');
        if (gridContainer) {
          gridContainer.querySelectorAll('.episode-card').forEach(card => {
            const epSeason = parseInt(card.getAttribute('data-season'), 10);
            const epNum = parseInt(card.getAttribute('data-episode'), 10);
            const progress = getMediaProgress(tvId, epSeason, epNum);
            const progressPercent = progress ? progress.progressPercent : 0;
            const isCompleted = progress ? (progress.completed || progressPercent >= 90) : false;
            const isHalfway = progress && !isCompleted && progress.currentTime > 0;

            const badgeEl = card.querySelector('.badge-watched-status');
            const btnEl = card.querySelector('.btn-mark-ep-watched');
            const fillEl = card.querySelector('.card-progress-fill');
            const halfwayBtn = card.querySelector('.btn-mark-ep-halfway');

            if (badgeEl) {
              if (isCompleted) {
                badgeEl.innerHTML = `<i data-lucide="check" style="width:10px; height:10px"></i> İZLENDİ`;
                badgeEl.style.background = 'var(--accent-green)';
                badgeEl.style.color = '#fff';
                badgeEl.style.fontSize = '0.68rem';
                badgeEl.style.fontWeight = '800';
                badgeEl.style.padding = '0.2rem 0.45rem';
                badgeEl.style.borderRadius = '4px';
                badgeEl.style.whiteSpace = 'nowrap';
                badgeEl.style.display = 'inline-flex';
              } else if (isHalfway) {
                badgeEl.innerHTML = `<i data-lucide="clock" style="width:10px; height:10px"></i> YARIDA`;
                badgeEl.style.background = '#dfff76';
                badgeEl.style.color = '#000';
                badgeEl.style.fontSize = '0.68rem';
                badgeEl.style.fontWeight = '850';
                badgeEl.style.padding = '0.2rem 0.45rem';
                badgeEl.style.borderRadius = '4px';
                badgeEl.style.whiteSpace = 'nowrap';
                badgeEl.style.display = 'inline-flex';
              } else {
                badgeEl.style.display = 'none';
              }
            }

            if (btnEl) {
              if (isCompleted) {
                btnEl.classList.add('watched');
                btnEl.style.background = '#10b981';
                btnEl.style.borderColor = '#10b981';
                btnEl.title = 'İzlendi işaretini kaldır';
              } else {
                btnEl.classList.remove('watched');
                btnEl.style.background = 'rgba(0,0,0,0.65)';
                btnEl.style.borderColor = 'rgba(255,255,255,0.3)';
                btnEl.title = 'İzlendi olarak işaretle';
              }
            }

            if (halfwayBtn) {
              halfwayBtn.classList.toggle('is-halfway', Boolean(isHalfway));
              halfwayBtn.style.background = isHalfway ? '#dfff76' : 'rgba(0,0,0,0.65)';
              halfwayBtn.style.borderColor = isHalfway ? '#dfff76' : 'rgba(255,255,255,0.3)';
            }

            if (fillEl) {
              fillEl.style.width = `${progressPercent}%`;
              fillEl.style.background = isCompleted ? 'var(--accent-green)' : '#dfff76';
            }
          });
          renderIcons();
        }
        updateSeasonBtnVisual();
      };

      window.addEventListener('sineflix_data_changed', onDataChanged);

      container.querySelectorAll('.season-pill').forEach(btn => {
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          container.querySelectorAll('.season-pill').forEach(b => b.classList.remove('active'));
          btn.classList.add('active');
          btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
          currentActiveSeason = parseInt(btn.getAttribute('data-season'), 10);
          currentEpCount = parseInt(btn.getAttribute('data-ep-count'), 10) || 10;
          loadSeasonEpisodes(tvId, seriesTitle, seriesOverview, currentActiveSeason, container, posterPath, backdropPath, originalTitle, validSeasons, updateSeasonBtnVisual, isAnime, spoilerSafeEnabled);
          updateSeasonBtnVisual();
        });
      });

      // Auto center initially active season pill
      const initialActivePill = container.querySelector('.season-pill.active');
      if (initialActivePill) {
        setTimeout(() => {
          initialActivePill.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        }, 120);
      }

      // PC Mouse Wheel & Drag & Arrow Scroll
      const track = container.querySelector('#season-tabs-bar');
      const btnPrev = container.querySelector('#btn-season-prev');
      const btnNext = container.querySelector('#btn-season-next');

      if (track) {
        // Arrow clicks
        btnPrev?.addEventListener('click', (e) => {
          e.preventDefault();
          track.scrollBy({ left: -260, behavior: 'smooth' });
        });
        btnNext?.addEventListener('click', (e) => {
          e.preventDefault();
          track.scrollBy({ left: 260, behavior: 'smooth' });
        });

        // PC Mouse wheel horizontal scroll (shift-wheel or regular vertical wheel)
        track.addEventListener('wheel', (e) => {
          if (e.deltaY !== 0 && track.scrollWidth > track.clientWidth) {
            e.preventDefault();
            track.scrollLeft += e.deltaY;
          }
        }, { passive: false });

        // PC Mouse drag-to-scroll
        let isDown = false;
        let startX = 0;
        let scrollLeftPos = 0;
        let hasDragged = false;

        track.addEventListener('mousedown', (e) => {
          if (e.button !== 0) return;
          isDown = true;
          hasDragged = false;
          track.classList.add('dragging');
          startX = e.pageX - track.offsetLeft;
          scrollLeftPos = track.scrollLeft;
        });

        window.addEventListener('mousemove', (e) => {
          if (!isDown) return;
          const x = e.pageX - track.offsetLeft;
          const walk = (x - startX) * 1.5;
          if (Math.abs(walk) > 4) hasDragged = true;
          track.scrollLeft = scrollLeftPos - walk;
        });

        window.addEventListener('mouseup', () => {
          if (!isDown) return;
          isDown = false;
          track.classList.remove('dragging');
          setTimeout(() => { hasDragged = false; }, 50);
        });

        track.addEventListener('click', (e) => {
          if (hasDragged) {
            e.preventDefault();
            e.stopPropagation();
          }
        }, true);
      }

      const seasonAllBtn = container.querySelector('#btn-mark-season-all');
      if (seasonAllBtn) {
        seasonAllBtn.addEventListener('click', (e) => {
          e.preventDefault();
          const isWatched = isSeasonFullyWatched(tvId, currentActiveSeason, currentEpCount);
          const targetWatched = !isWatched;
          markSeasonEpisodesWatched(tvId, currentActiveSeason, currentEpCount, targetWatched, {
            title: seriesTitle,
            posterPath,
            backdropPath,
            type: isAnime ? 'anime' : 'tv',
            isAnime
          });

          showToast(targetWatched ? `${currentActiveSeason}. Sezonun tüm bölümleri izlendi!` : `${currentActiveSeason}. Sezon izlenmedi olarak işaretlendi.`, targetWatched ? 'success' : 'info');
          
          // In-place DOM update for all visible episode cards in this season
          const gridContainer = container.querySelector('#episode-grid-container');
          if (gridContainer) {
            gridContainer.querySelectorAll('.episode-card').forEach(card => {
              const badgeEl = card.querySelector('.badge-watched-status');
              const btnEl = card.querySelector('.btn-mark-ep-watched');
              if (badgeEl) {
                badgeEl.innerHTML = `<i data-lucide="check" style="width:12px; height:12px"></i> İZLENDİ`;
                badgeEl.style.background = 'var(--accent-green)';
                badgeEl.style.color = '#fff';
                badgeEl.style.display = targetWatched ? 'inline-flex' : 'none';
              }
              if (btnEl) {
                if (targetWatched) {
                  btnEl.classList.add('watched');
                  btnEl.style.background = '#10b981';
                  btnEl.style.borderColor = '#10b981';
                  btnEl.title = 'İzlendi işaretini kaldır';
                } else {
                  btnEl.classList.remove('watched');
                  btnEl.style.background = 'rgba(0,0,0,0.65)';
                  btnEl.style.borderColor = 'rgba(255,255,255,0.3)';
                  btnEl.title = 'İzlendi olarak işaretle';
                }
              }
            });
            renderIcons();
          }

          updateSeasonBtnVisual();
        });
      }
      refreshSpoilerSafe = (enabled) => {
        spoilerSafeEnabled = Boolean(enabled);
        loadSeasonEpisodes(tvId, seriesTitle, seriesOverview, currentActiveSeason, container, posterPath, backdropPath, originalTitle, validSeasons, updateSeasonBtnVisual, isAnime, spoilerSafeEnabled);
      };
    },
    setSpoilerSafe(enabled) {
      spoilerSafeEnabled = Boolean(enabled);
      refreshSpoilerSafe?.(spoilerSafeEnabled);
    }
  };
}

function getSpoilerBoundary(tvId) {
  const entries = getWatchHistory()
    .filter(item => String(item?.id) === String(tvId) && (Number(item.currentTime) > 0 || item.completed || Number(item.progressPercent) > 0));
  if (!entries.length) return { season: 1, episode: 1 };
  return entries.reduce((latest, item) => {
    const candidate = { season: Math.max(1, Number(item.season) || 1), episode: Math.max(1, Number(item.episode) || 1) };
    return candidate.season > latest.season || (candidate.season === latest.season && candidate.episode > latest.episode) ? candidate : latest;
  }, { season: 1, episode: 1 });
}

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

async function loadSeasonEpisodes(tvId, seriesTitle, seriesOverview, seasonNum, container, posterPath = '', backdropPath = '', originalTitle = '', validSeasons = [], onStatusChange = null, isAnime = false, spoilerSafe = false) {
  const gridContainer = container.querySelector('#episode-grid-container');
  if (!gridContainer) return;

  gridContainer.innerHTML = `<div style="padding: 3rem; text-align: center; color: var(--text-muted); grid-column: 1/-1;"><i data-lucide="loader-2" class="spin-loader" style="width: 24px; height: 24px; margin-bottom: 0.5rem;"></i><div>${seasonNum}. Sezon bölümleri getiriliyor...</div></div>`;
  renderIcons();

  let seasonData = null;
  try {
    seasonData = await fetchSeasonDetails(tvId, seasonNum);
  } catch (err) {
    console.error('Error fetching season details:', err);
  }

  if (!seasonData || !seasonData.episodes || seasonData.episodes.length === 0) {
    gridContainer.innerHTML = `
      <div style="padding: 3rem; text-align: center; color: var(--text-muted); grid-column: 1/-1;">
        <p style="margin-bottom: 0.75rem;">Bu sezon için bölüm verisi getirilemedi.</p>
        <button id="btn-retry-season-episodes" class="btn-secondary" style="padding: 0.45rem 1rem; border-radius: var(--radius-full); display: inline-flex; align-items: center; gap: 0.35rem; cursor: pointer;">
          <i data-lucide="refresh-cw" style="width: 14px; height: 14px;"></i>
          <span>Tekrar Dene</span>
        </button>
      </div>
    `;
    renderIcons();
    container.querySelector('#btn-retry-season-episodes')?.addEventListener('click', () => {
      loadSeasonEpisodes(tvId, seriesTitle, seriesOverview, seasonNum, container, posterPath, backdropPath, originalTitle, validSeasons, onStatusChange, isAnime, spoilerSafe);
    });
    return;
  }

  const spoilerBoundary = spoilerSafe ? getSpoilerBoundary(tvId) : null;
  const visibleEpisodes = spoilerSafe
    ? seasonData.episodes.filter(ep => seasonNum < spoilerBoundary.season || (seasonNum === spoilerBoundary.season && Number(ep.episode_number) <= spoilerBoundary.episode + 1))
    : seasonData.episodes;
  if (spoilerSafe && visibleEpisodes.length === 0) {
    gridContainer.innerHTML = `<div class="spoiler-safe-locked"><i data-lucide="shield-check"></i><strong>Bu sezon spoiler korumasında</strong><span>Önceki sezona ilerledikçe bölüm detayları burada açılır.</span></div>`;
    renderIcons();
    return;
  }
  const spoilerNotice = spoilerSafe ? `<div class="spoiler-safe-notice"><i data-lucide="shield-check"></i><span>Spoilersız keşif açık · S${spoilerBoundary.season} B${spoilerBoundary.episode + 1} sonrasının detayları gizli.</span></div>` : '';
  gridContainer.innerHTML = spoilerNotice + visibleEpisodes.map(ep => {
    const epNum = ep.episode_number;
    let cleanEpName = (ep.name || '').trim();
    cleanEpName = cleanEpName.replace(new RegExp(`^(?:${epNum}\\s*[\\.\\:\\-]\\s*)+(?:Bölüm\\s*[\\:\\-]\\s*)?`, 'i'), '');
    cleanEpName = cleanEpName.replace(new RegExp(`^Bölüm\\s*${epNum}\\s*[\\:\\-]\\s*`, 'i'), '');
    cleanEpName = cleanEpName.trim();
    const epTitle = cleanEpName ? `${epNum}. Bölüm: ${cleanEpName}` : `${epNum}. Bölüm`;
    
    // REAL TMDB Episode Overview in Turkish
    let rawOverview = ep.overview ? ep.overview.trim() : '';
    if (!rawOverview || rawOverview.length < 5) {
      if (seriesOverview && seriesOverview.length > 10) {
        rawOverview = `${epNum}. Bölüm: ${seriesOverview}`;
      } else {
        rawOverview = `${seriesTitle} ${seasonNum}. Sezon ${epNum}. Bölüm Türkçe Dublaj ve Altyazılı yüksek kalitede kesintisiz HD izle.`;
      }
    }

    const isLongText = rawOverview.length > 90;
    const stillUrl = getImageUrl(ep.still_path, TMDB_IMAGE_SIZES.STILL_MEDIUM);
    const airDate = ep.air_date || '';
    const runtime = ep.runtime ? `${ep.runtime} dk` : '';

    const progress = getMediaProgress(tvId, seasonNum, epNum);
    const progressPercent = progress ? progress.progressPercent : 0;
    const isCompleted = progress ? (progress.completed || progressPercent >= 90) : false;
    const isHalfway = progress && !isCompleted && progress.currentTime > 0;

    const progressHTML = progressPercent > 0 ? `
      <div class="card-progress-bar">
        <div class="card-progress-fill" style="width: ${progressPercent}%; background: ${isCompleted ? 'var(--accent-green)' : '#dfff76'};"></div>
      </div>
    ` : '';

    let badgeStatusHTML = '';
    if (isCompleted) {
      badgeStatusHTML = `
        <span class="badge badge-primary badge-watched-status" style="position: absolute; top: 0.4rem; left: 0.4rem; background: var(--accent-green); color: #fff; z-index: 4; font-size: 0.68rem; font-weight: 800; padding: 0.2rem 0.45rem; border-radius: 4px; display: inline-flex; align-items: center; gap: 3px; line-height: 1; white-space: nowrap;">
          <i data-lucide="check" style="width:10px; height:10px"></i> İZLENDİ
        </span>
      `;
    } else if (isHalfway) {
      badgeStatusHTML = `
        <span class="badge badge-primary badge-watched-status" style="position: absolute; top: 0.4rem; left: 0.4rem; background: #dfff76; color: #000; font-weight: 850; z-index: 4; font-size: 0.68rem; padding: 0.2rem 0.45rem; border-radius: 4px; display: inline-flex; align-items: center; gap: 3px; line-height: 1; white-space: nowrap; box-shadow: 0 2px 6px rgba(0,0,0,0.5);">
          <i data-lucide="clock" style="width:10px; height:10px"></i> YARIDA
        </span>
      `;
    } else {
      badgeStatusHTML = `
        <span class="badge badge-primary badge-watched-status" style="position: absolute; top: 0.4rem; left: 0.4rem; background: var(--accent-green); color: #fff; display: none; z-index: 4; font-size: 0.68rem; font-weight: 800; padding: 0.2rem 0.45rem; border-radius: 4px; line-height: 1; white-space: nowrap;">
          <i data-lucide="check" style="width:10px; height:10px"></i> İZLENDİ
        </span>
      `;
    }

    const safeTitle = escapeHtmlAttr(epTitle);
    const safeOverview = escapeHtmlAttr(rawOverview);

    return `
      <div class="episode-card" data-tv-id="${tvId}" data-season="${seasonNum}" data-episode="${epNum}" data-title="${safeTitle}">
        <div class="episode-thumb-wrap">
          <img src="${stillUrl}" alt="${safeTitle}" loading="lazy" onerror="this.onerror=null; this.src='${SINEFLIX_POSTER_FALLBACK}';" />
          <span class="episode-number-chip">${seasonNum}x${epNum < 10 ? '0' + epNum : epNum}</span>
          ${badgeStatusHTML}
          
          <div class="episode-play-overlay">
            <div style="width: 44px; height: 44px; border-radius: 50%; background: var(--primary-gradient); display: flex; align-items: center; justify-content: center; box-shadow: 0 4px 15px rgba(0,0,0,0.6);">
              <i data-lucide="play" style="width: 20px; height: 20px; fill: #15200b; color: #15200b; margin-left: 2px;"></i>
            </div>
          </div>

          <!-- Top Right Action Controls: Mark Watched & Halfway -->


          ${progressHTML}
        </div>

        <div class="episode-info">
          <div class="episode-header-row">
            <span class="episode-title" title="${safeTitle}">${epTitle}</span>
            <span class="episode-duration">${runtime || airDate}</span>
          </div>
          
          <div class="episode-overview-container">
            <div class="episode-overview ${isLongText ? 'truncated' : ''}" data-full="${safeOverview}">
              ${rawOverview}
            </div>
            ${isLongText ? `
              <button class="btn-toggle-overview" style="color: var(--primary); font-weight: 700; font-size: 0.78rem; margin-top: 0.25rem; display: inline-flex; align-items: center; gap: 0.2rem; cursor: pointer; background: none; border: none; padding: 0;">
                <span>Devamını Oku</span>
                <i data-lucide="chevron-down" style="width: 12px; height: 12px;"></i>
              </button>
            ` : ''}
          </div>

          <div class="episode-footer" style="font-size: 0.76rem; color: var(--text-muted); margin-top: auto; padding-top: 0.45rem; display: flex; align-items: center; justify-content: space-between; border-top: 1px solid rgba(255,255,255,0.06);">
            <span class="episode-airdate">${airDate}</span>
          <div class="episode-status-actions">
            <button class="btn-ep-download" data-tv-id="${tvId}" data-season="${seasonNum}" data-episode="${epNum}" title="Bölümü cihaza indir" aria-label="Bölüm ${epNum}'yi indir" style="width: 28px; height: 28px; border-radius: 50%; background: rgba(0,0,0,0.65); border: 1px solid rgba(255,255,255,0.3); color: #fff; display: flex; align-items: center; justify-content: center; cursor: pointer; transition: all 0.2s ease;">
              <i data-lucide="download" style="width: 13px; height: 13px;"></i>
            </button>
            <button class="btn-mark-ep-halfway ${isHalfway ? 'is-halfway' : ''}" data-tv-id="${tvId}" data-season="${seasonNum}" data-episode="${epNum}" title="Yarıda Bırakıldı (20. dk)" aria-label="Bu bölümü yarıda bırakıldı olarak işaretle" style="width: 28px; height: 28px; border-radius: 50%; background: ${isHalfway ? '#dfff76' : 'rgba(0,0,0,0.65)'}; border: 1px solid ${isHalfway ? '#dfff76' : 'rgba(255,255,255,0.3)'}; color: #fff; display: flex; align-items: center; justify-content: center; cursor: pointer; transition: all 0.2s ease;">
              <i data-lucide="clock" style="width: 13px; height: 13px;"></i>
            </button>

            <button class="btn-mark-ep-watched ${isCompleted ? 'watched' : ''}" data-tv-id="${tvId}" data-season="${seasonNum}" data-episode="${epNum}" title="${isCompleted ? 'İzlendi işaretini kaldır' : 'İzlendi olarak işaretle'}" aria-label="Bölümün izlendi durumunu değiştir" style="width: 28px; height: 28px; border-radius: 50%; background: ${isCompleted ? '#10b981' : 'rgba(0,0,0,0.65)'}; border: 1px solid ${isCompleted ? '#10b981' : 'rgba(255,255,255,0.3)'}; color: #fff; display: flex; align-items: center; justify-content: center; cursor: pointer; transition: all 0.2s ease;">
              <i data-lucide="check" style="width: 14px; height: 14px;"></i>
            </button>
          </div>
            <span class="btn-play-episode-trigger" style="color: var(--primary); font-weight: 700; cursor: pointer; display: inline-flex; align-items: center; gap: 0.25rem;">
              <span>Oynat</span>
              <i data-lucide="play" style="width: 11px; height: 11px; fill: currentColor;"></i>
            </span>
          </div>
        </div>
      </div>
    `;
  }).join('');

  renderIcons();

  // Attach Devamını Oku (Read More) toggle handlers
  container.querySelectorAll('.btn-toggle-overview').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();

      const containerEl = btn.closest('.episode-overview-container');
      const overviewEl = containerEl ? containerEl.querySelector('.episode-overview') : null;
      if (!overviewEl) return;
      const textSpan = btn.querySelector('span');
      const icon = btn.querySelector('i');

      if (overviewEl.classList.contains('truncated')) {
        overviewEl.classList.remove('truncated');
        if (textSpan) textSpan.textContent = 'Daralt';
        if (icon) icon.setAttribute('data-lucide', 'chevron-up');
      } else {
        overviewEl.classList.add('truncated');
        if (textSpan) textSpan.textContent = 'Devamını Oku';
        if (icon) icon.setAttribute('data-lucide', 'chevron-down');
      }

      renderIcons();
    });
  });

  // Attach Mark as Watched button clicks
  gridContainer.querySelectorAll('.btn-mark-ep-watched').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();

      const epSeason = parseInt(btn.getAttribute('data-season'), 10);
      const epNumber = parseInt(btn.getAttribute('data-episode'), 10);
      const card = btn.closest('.episode-card');

      const updated = toggleEpisodeWatched(tvId, epSeason, epNumber, {
        title: seriesTitle,
        posterPath,
        backdropPath,
        type: isAnime ? 'anime' : 'tv',
        isAnime
      });

      const isNowCompleted = updated.completed;
      showToast(isNowCompleted ? `S${epSeason} B${epNumber} izlendi olarak işaretlendi!` : `S${epSeason} B${epNumber} izlendi işareti kaldırıldı.`, isNowCompleted ? 'success' : 'info');

      // Update button visual
      if (isNowCompleted) {
        btn.classList.add('watched');
        btn.style.background = '#10b981';
        btn.style.borderColor = '#10b981';
        btn.title = 'İzlendi işaretini kaldır';
      } else {
        btn.classList.remove('watched');
        btn.style.background = 'rgba(0,0,0,0.65)';
        btn.style.borderColor = 'rgba(255,255,255,0.3)';
        btn.title = 'İzlendi olarak işaretle';
      }

      // Update badge visual
      if (card) {
        const badgeEl = card.querySelector('.badge-watched-status');
        if (badgeEl) {
          badgeEl.innerHTML = `<i data-lucide="check" style="width:12px; height:12px"></i> İZLENDİ`;
          badgeEl.style.background = 'var(--accent-green)';
          badgeEl.style.color = '#fff';
          badgeEl.style.display = isNowCompleted ? 'inline-flex' : 'none';
        }
      }
      if (typeof onStatusChange === 'function') onStatusChange();
      renderIcons();
    });
  });

  // Attach Halfway Mark button clicks
  gridContainer.querySelectorAll('.btn-mark-ep-halfway').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();

      const epSeason = parseInt(btn.getAttribute('data-season'), 10);
      const epNumber = parseInt(btn.getAttribute('data-episode'), 10);
      const card = btn.closest('.episode-card');

      setMediaHalfway(tvId, epSeason, epNumber, 1200, {
        title: seriesTitle,
        posterPath,
        backdropPath,
        type: isAnime ? 'anime' : 'tv',
        isAnime,
        duration: 2700
      });

      btn.classList.add('is-halfway');
      btn.style.background = '#dfff76';
      btn.style.borderColor = '#dfff76';

      if (card) {
        const badgeEl = card.querySelector('.badge-watched-status');
        if (badgeEl) {
          badgeEl.innerHTML = `<i data-lucide="clock" style="width:10px; height:10px"></i> YARIDA`;
          badgeEl.style.background = '#dfff76';
          badgeEl.style.color = '#000';
          badgeEl.style.fontWeight = '850';
          badgeEl.style.padding = '0.2rem 0.45rem';
          badgeEl.style.borderRadius = '4px';
          badgeEl.style.fontSize = '0.68rem';
          badgeEl.style.whiteSpace = 'nowrap';
          badgeEl.style.display = 'inline-flex';
        }
      }

      showToast(`S${epSeason} B${epNumber} 20. dakikada yarıda bırakıldı olarak işaretlendi!`, 'info');
      renderIcons();
    });
  });

  // Indirme butonları (madde 3b, kullanıcı 2026-10-28): kart tıklaması KAYNAKLAR
  // sekmesine geçtiği için stopPropagation ŞART. Durumlar butonda görünür:
  // kuyrukta → sürüyor (%servis yüzdesiyle) → bitti. Yeni servis yok; tek giriş
  // startOfflineDownload. Sezon toplu indirme: offlineManager bunu desteklemiyor,
  // o yüzden buton yok. Ağ türü kontrolü: serviste yok, eklemedik.
  gridContainer.querySelectorAll('.btn-ep-download').forEach(btn => {
    indirmeButonunuCiz(btn);
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const epSeason = parseInt(btn.getAttribute('data-season'), 10);
      const epNumber = parseInt(btn.getAttribute('data-episode'), 10);
      const anahtar = indirmeAnahtari(tvId, epSeason, epNumber);
      const mevcut = indirmeDurumu.get(anahtar);
      if (mevcut?.durum === 'kuyrukta' || mevcut?.durum === 'indiriliyor') {
        showToast(`S${epSeason} B${epNumber} indiriliyor${mevcut.yuzde ? ` · %${mevcut.yuzde}` : ''}.`, 'info');
        return;
      }
      if (mevcut?.durum === 'bitti') {
        showToast(`S${epSeason} B${epNumber} zaten cihazda indirili.`, 'info');
        return;
      }
      indirmeDurumu.set(anahtar, { durum: 'kuyrukta', yuzde: 0 });
      indirmeButonunuCiz(btn);
      showToast('İndirme kuyruğa alındı — kaynak aranıyor…', 'info');
      try {
        const akis = await indirilebilirAkisBul({ tvId, seriesTitle, originalTitle, sezon: epSeason, bolum: epNumber, isAnime });
        if (!akis) throw new Error('bu bölüm için indirilebilir yayın bulunamadı.');
        indirmeDurumu.set(anahtar, { durum: 'indiriliyor', yuzde: 0 });
        if (btn.isConnected) indirmeButonunuCiz(btn);
        await startOfflineDownload({
          tmdbId: tvId,
          type: isAnime ? 'anime' : 'tv',
          title: `${seriesTitle} - S${epSeason}E${epNumber}`,
          seriesTitle,
          poster: posterPath ? getImageUrl(posterPath, TMDB_IMAGE_SIZES.POSTER_SMALL) : '',
          backdrop: backdropPath ? getImageUrl(backdropPath, TMDB_IMAGE_SIZES.BACKDROP_LARGE) : '',
          season: epSeason,
          episode: epNumber,
          streamUrl: akis.streamUrl || akis.url
        }, (ilerleme) => {
          const kayit = indirmeDurumu.get(anahtar);
          if (kayit) kayit.yuzde = Math.floor(Number(ilerleme?.percent) || 0);
          if (btn.isConnected) indirmeButonunuCiz(btn);
        }, null);
        indirmeDurumu.set(anahtar, { durum: 'bitti', yuzde: 100 });
        if (btn.isConnected) indirmeButonunuCiz(btn);
        showToast(`S${epSeason} B${epNumber} indirildi — İndirilenler'den internetsiz izleyebilirsin.`, 'success');
      } catch (err) {
        indirmeDurumu.delete(anahtar);
        if (btn.isConnected) indirmeButonunuCiz(btn);
        showToast(err?.message ? `İndirme başarısız: ${err.message}` : 'İndirme başarısız.', 'error');
      }
    });
    // Zaten indirilmiş bölümler ✓ ile başlasın (IndexedDB — asenkron, bloklamaz).
    isMediaDownloaded(tvId, parseInt(btn.getAttribute('data-season'), 10), parseInt(btn.getAttribute('data-episode'), 10))
      .then(indirili => {
        if (!indirili || !btn.isConnected) return;
        const anahtar = indirmeAnahtari(tvId, parseInt(btn.getAttribute('data-season'), 10), parseInt(btn.getAttribute('data-episode'), 10));
        if (indirmeDurumu.has(anahtar)) return;
        indirmeDurumu.set(anahtar, { durum: 'bitti', yuzde: 100 });
        indirmeButonunuCiz(btn);
      })
      .catch(() => { /* durum çizimi opsiyoneldir */ });
  });

  // Attach Episode Card Click — bölüm seçimi (oynatıcı açmaz)
  gridContainer.querySelectorAll('.episode-card').forEach(card => {
    card.addEventListener('click', (e) => {
      // Don't trigger if clicked on the action buttons
      if (e && e.target && (e.target.closest('.btn-mark-ep-watched') || e.target.closest('.btn-mark-ep-halfway') || e.target.closest('.btn-toggle-overview') || e.target.closest('.btn-ep-download'))) {
        return;
      }
      e?.preventDefault();
      e?.stopPropagation();

      const season = parseInt(card.getAttribute('data-season'), 10);
      const episode = parseInt(card.getAttribute('data-episode'), 10);

      // Seçilen bölüm görünür kalsın: aynı ızgaradaki diğer işaretleri temizle.
      gridContainer.querySelectorAll('.episode-card.is-secili').forEach(diger => diger.classList.remove('is-secili'));
      card.classList.add('is-secili');
      card.setAttribute('aria-current', 'true');

      // Bölüm kartı oynatıcıyı DOĞRUDAN açar (kullanıcı 2026-11-14): olay
      // detay sayfasına ulaşır, detay oynatıcıyı o bölümle başlatır; kaynak
      // taraması ve dil seçimi oynatıcının içinde otomatik koşar.
      card.closest('.detail-view')?.dispatchEvent(new CustomEvent('cp:kaynak-bolum', {
        bubbles: true,
        detail: { sezon: season, bolum: episode }
      }));
    });
  });
}
