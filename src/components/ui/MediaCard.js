import { renderIcons } from '../../services/kabuk/icons.js';
// Tarayıcıda kart cilası CSS'ini yükle; Node test ortamında .css ESM çözümlenemez.
if (typeof window !== 'undefined') {
  await import('../../styles/card-polish.css');
}
/* ==========================================================================
   CinePulse Studio - Media Card Component
   Ultra-sleek, borderless luxury cards with floating gold star rating badge,
   clean typography, smart type detection, and smooth responsive hover animations.
   ========================================================================== */

import { getImageUrl, TMDB_IMAGE_SIZES, SINEFLIX_POSTER_FALLBACK, hasNonLatinCharacters, fetchMediaTrailer } from '../../services/icerik/tmdbApi.js';
import { getMediaProgress, getLastWatchedEpisode, formatSecondsToTime, formatRemainingTime, isRegisteredAnimeId, registerAnimeId, unregisterAnimeId, getUserSettings, KNOWN_ANIME_KEYWORDS as STORAGE_ANIME_KEYWORDS } from '../../services/altyapi/storage.js';
import { openPlayerModal } from '../player/openPlayer.js';
import { showToast } from './Toast.js';
import { saveAllScrollState } from '../../services/kabuk/scrollManager.js';
import { getBestBackdrop, baslikLogosu } from '../../services/icerik/fanartService.js';
import { kur as hoverOnizlemeKur, temizle as hoverOnizlemeDurdur } from '../../services/kesif/hoverOnizleme.js';
import { tmdbBilgiTohumla } from '../../providers/ortakCekirdek.js';
import { kaynaklariIsit } from '../../services/kaynak/kaynakOnIsitma.js';
import { icerikOnIsit } from '../../services/kaynak/canliEklentiMotoru.js';

const KNOWN_ANIME_KEYWORDS = STORAGE_ANIME_KEYWORDS || [
  'anime', 'kimetsu', 'yaiba', 'iblis keser', 'demon slayer', 'naruto', 'boruto', 'shingeki', 'attack on titan'
];

function hasJapaneseCharacters(text) {
  if (!text) return false;
  return /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff]/.test(text);
}

export function isAnimeItem(item) {
  if (!item) return false;
  const genreIds = item.genre_ids || (Array.isArray(item.genres) ? item.genres.map(g => (typeof g === 'object' ? g.id : g)) : []);
  const hasGenres = Array.isArray(genreIds) && genreIds.length > 0;
  const hasAnimationGenre = genreIds.some(id => Number(id) === 16);
  const hasNonJaLang = Boolean(item.original_language && item.original_language !== 'ja');

  // Canlı aksiyon (Animasyon=16 olmayan) veya Japonca olmayan yapımlar
  // (ör. Titanic=597, Monster, Overlord) yanlışlıkla anime işaretlenmişse temizle.
  if ((hasGenres && !hasAnimationGenre) || (hasNonJaLang && !hasAnimationGenre)) {
    if (item.id && isRegisteredAnimeId(item.id)) unregisterAnimeId(item.id);
    return false;
  }

  if (item.isAnime === true || item.type === 'anime' || item.media_type === 'anime') return true;
  if (item.id && isRegisteredAnimeId(item.id)) return true;

  const isJapanese = item.original_language === 'ja' || (Array.isArray(item.origin_country) && item.origin_country.includes('JP'));

  // 1. Animation genre + Japanese origin or language
  if (hasAnimationGenre && isJapanese) {
    if (item.id) registerAnimeId(item.id);
    return true;
  }

  // 2. Japanese original language with animation or Japanese script
  if (item.original_language === 'ja' && (hasAnimationGenre || hasJapaneseCharacters(item.original_name || item.original_title || item.title || item.name))) {
    if (item.id) registerAnimeId(item.id);
    return true;
  }

  // 3. Explicit anime genre name
  if (Array.isArray(item.genres)) {
    const genreNames = item.genres.map(g => (typeof g === 'object' ? g.name : String(g))).filter(Boolean);
    if (genreNames.some(n => /anime/i.test(n))) {
      if (item.id) registerAnimeId(item.id);
      return true;
    }
  }

  // 4. Scraper IDs
  if (typeof item.id === 'string' && (item.id.startsWith('ta_') || item.id.startsWith('acx_') || item.id.startsWith('tra_'))) {
    registerAnimeId(item.id);
    return true;
  }

  // 5. Known keywords (yalnız tür bilgisi eksikse veya animasyon ise)
  if (!hasGenres || hasAnimationGenre) {
    const rawTitle = (item.title || item.name || item.original_title || item.original_name || '').toLowerCase();
    for (const kw of KNOWN_ANIME_KEYWORDS) {
      if (rawTitle.includes(kw)) {
        if (item.id && hasAnimationGenre) registerAnimeId(item.id);
        return true;
      }
    }
  }

  return false;
}


export function isSeriesItem(item) {
  if (!item) return false;
  if (
    item.first_air_date ||
    item.number_of_seasons ||
    item.episodesCount ||
    (Array.isArray(item.seasons) && item.seasons.length > 0)
  ) {
    return true;
  }
  if (item.type === 'tv' || item.media_type === 'tv') {
    return true;
  }
  if (item.type === 'movie' || item.media_type === 'movie' || (item.release_date && !item.first_air_date)) {
    return false;
  }
  return false;
}

export function determineMediaType(item) {
  if (!item) return 'movie';

  // 1. Anime Detection
  if (item.isAnime || item.type === 'anime' || isAnimeItem(item) || (item.id && isRegisteredAnimeId(item.id))) {
    return 'anime';
  }

  // 2. Documentary Detection
  if (item.type === 'documentary' || item.media_type === 'documentary') {
    return 'documentary';
  }
  const genreIds = item.genre_ids || (Array.isArray(item.genres) ? item.genres.map(g => (typeof g === 'object' ? g.id : g)) : []);
  if (genreIds.some(id => Number(id) === 99)) {
    return 'documentary';
  }

  // 3. Explicit Movie Check (Do NOT misclassify movies with progress timestamps)
  if (item.type === 'movie' || item.media_type === 'movie') {
    return 'movie';
  }

  // 4. Explicit TV Check
  if (item.type === 'tv' || item.media_type === 'tv') {
    return 'tv';
  }

  // 5. Smart Inference
  if (isSeriesItem(item)) {
    return 'tv';
  }

  return 'movie';
}

export function renderMediaCard(item, options = {}) {
  const id = item.id;
  const mediaType = determineMediaType(item);
  const isAnime = Boolean(item.isAnime || mediaType === 'anime' || isAnimeItem(item) || (item.id && isRegisteredAnimeId(item.id)));
  const isSeries = Boolean(item.isSeries !== undefined ? item.isSeries : isSeriesItem(item));
  const effectivePlayerType = isSeries ? 'tv' : 'movie';

  let rawTitle = item.title || item.name || '';
  if (!rawTitle || hasNonLatinCharacters(rawTitle)) {
    rawTitle = item.title_en || item.name_en || item.original_name || item.original_title || rawTitle || 'İsimsiz İçerik';
  }
  const title = rawTitle;
  const posterPath = item.poster_path || item.posterPath || item.poster || '';
  const backdropPath = item.backdrop_path || item.backdropPath || item.backdrop || '';
  const posterUrl = getImageUrl(posterPath, TMDB_IMAGE_SIZES.POSTER_MEDIUM);
  const fallbackLandscapeUrl = backdropPath
    ? getImageUrl(backdropPath, TMDB_IMAGE_SIZES.BACKDROP_LARGE)
    : posterUrl;
  const settings = getUserSettings();
  const usesLandscapeCards = settings.cardLayout === 'landscape';
  const cardImageUrl = usesLandscapeCards ? fallbackLandscapeUrl : posterUrl;
  const posterBadgePos = settings.posterBadgePos || 'top-right';
  const showPosterRating = settings.showPosterRating !== false;
  const showPosterType = Boolean(settings.showPosterType);
  
  // Real rating or empty
  let rawRating = item.vote_average ?? item.voteAverage ?? item.rating;
  let rating = rawRating ? Number(rawRating).toFixed(1) : '';
  if (rating === '0.0') rating = '';

  const rawDate = item.release_date || item.first_air_date || (item.year ? String(item.year) : '');
  const year = rawDate ? String(rawDate).substring(0, 4) : '';

  let progressPercent = item.progressPercent || 0;
  let season = item.season || 1;
  let episode = item.episode || 1;
  let currentTime = item.currentTime || 0;
  let isCompleted = item.completed || false;
  let isContinue = false;

  if (options.isContinueSection || (item.currentTime > 0 && !isCompleted) || (item.progressPercent > 0 && !isCompleted)) {
    isContinue = true;
  } else {
    const prog = options.skipProgressLookup ? null : getMediaProgress(id, season, episode);
    if (prog) {
      isCompleted = prog.completed || false;
      if (!isCompleted && prog.duration > 0 && prog.currentTime > 15) {
        isContinue = true;
        progressPercent = Math.min(100, Math.round((prog.currentTime / prog.duration) * 100));
        currentTime = prog.currentTime;
        if (isSeries) {
          season = prog.season || 1;
          episode = prog.episode || 1;
        }
      }
    }
  }

  // Type Tag Labels & Styles
  let typeLabel = 'FİLM';
  let typeClass = 'type-movie';
  let detailedTypeLabel = 'Film';

  if (isAnime) {
    typeLabel = isSeries ? 'ANİME DİZİSİ' : 'ANİME FİLMİ';
    typeClass = 'type-anime';
    detailedTypeLabel = isSeries ? 'Anime Dizisi' : 'Anime Filmi';
  } else if (mediaType === 'tv' || isSeries) {
    typeLabel = 'DİZİ';
    typeClass = 'type-tv';
    detailedTypeLabel = 'Dizi';
  } else if (mediaType === 'documentary') {
    typeLabel = 'BELGESEL';
    typeClass = 'type-doc';
    detailedTypeLabel = 'Belgesel';
  }

  const originalTitle = item.original_title || item.original_name || '';
  try {
    if (id && !/^(ddz_|dml_)/.test(String(id))) {
      tmdbBilgiTohumla({
        tmdbId: id,
        baslik: title,
        orijinal: originalTitle || title,
        yil: year || null,
        tur: isSeries ? 'tv' : 'movie'
      });
    }
  } catch (_) {}
  const encodedTitle = encodeURIComponent(title);
  const encodedOrigTitle = encodeURIComponent(originalTitle);
  const encodedPoster = encodeURIComponent(posterPath || '');
  const encodedBackdrop = encodeURIComponent(backdropPath || '');
  const type = effectivePlayerType;
  const cardPlayLabel = isContinue
    ? (isSeries ? 'Bölüme devam et' : 'Devam et')
    : (isSeries ? 'Bölümü izle' : 'İzle');
  const compactPlayLabel = isContinue ? 'Devam Et' : 'İzle';
  const showCornerBadge = posterBadgePos !== 'off' && ((showPosterRating && rating) || showPosterType);
  const showCornerRating = posterBadgePos !== 'off' && showPosterRating && Boolean(rating);
  const showMetaRating = !showCornerRating && showPosterRating && Boolean(rating);

  // İzleme durumu (izlendi / devam ediyor) artık ayrı bir tam-genişlik şeritte
  // değil; meta satırında tek bir kompakt rozet. Kart bu yüzden daha kısa ve
  // derli toplu durur (tasarım v3).
  let durumRozeti = '';
  if (isCompleted) {
    durumRozeti = '<span class="card-status-chip card-status-chip--done">✓ İzlendi</span>';
  } else if (isContinue && isSeries) {
    durumRozeti = `<span class="card-status-chip card-status-chip--continue">▶ S${season}B${episode}</span>`;
  } else if (isContinue && progressPercent > 0) {
    durumRozeti = `<span class="card-status-chip card-status-chip--continue">▶ %${progressPercent}</span>`;
  }

  return `
    <div class="media-card cp-press" 
      data-id="${id}" 
      data-type="${type}" 
      data-isanime="${isAnime ? 'true' : 'false'}"
      data-title="${encodedTitle}" 
      data-originaltitle="${encodedOrigTitle}"
      data-poster="${encodedPoster}"
      data-backdrop="${encodedBackdrop}"
      data-overview="${encodeURIComponent(item.overview || '')}"
      data-year="${year}"
      data-rating="${rating}"
      data-tmdbid="${id}"
      data-tmdb-id="${id}"
      data-mediatype="${mediaType === 'tv' || isSeries ? 'tv' : 'movie'}"
      data-isseries="${isSeries ? 'true' : 'false'}"
      data-season="${season}" 
      data-episode="${episode}" 
      data-currenttime="${currentTime}"
      data-iscontinue="${isContinue ? 'true' : 'false'}"
      tabindex="0"
      role="group"
      aria-label="${title}">
      
      <div class="card-poster-wrapper ${!backdropPath ? 'card-fanart-portrait-fallback' : ''}">
        <img 
          src="${cardImageUrl}"
          data-poster-src="${posterUrl}"
          data-backdrop-src="${fallbackLandscapeUrl}"
          alt="${title}" 
          class="card-poster-img cp-skeleton" 
          loading="lazy" 
          decoding="async"
          onload="this.classList.remove('cp-skeleton');this.classList.add('cp-anim-in')"
          onerror="this.onerror=null;this.src='${SINEFLIX_POSTER_FALLBACK}'"
        />
        ${backdropPath ? `
          <img
            src="${fallbackLandscapeUrl}"
            alt=""
            aria-hidden="true"
            class="card-backdrop-img"
            loading="lazy"
            decoding="async"
          />
        ` : ''}
        
        <div class="card-glass-glow"></div>

        <button type="button" class="card-touch-expand-btn" data-card-expand="toggle"
          aria-label="Önizlemeyi genişlet: ${title}" title="Genişlet">
          <svg class="icon-expand" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>
          <svg class="icon-collapse" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>
        </button>

        ${showCornerBadge ? `
          <div class="cp-poster-badges pos-${posterBadgePos}">
            ${showCornerRating ? `<span class="cp-poster-badge cp-poster-badge--rating">★ ${rating}</span>` : ''}
            ${showPosterType ? `<span class="cp-poster-badge cp-poster-badge--type ${typeClass}">${typeLabel}</span>` : ''}
          </div>
        ` : ''}

        <div class="card-hover-overlay" aria-label="${title} seçenekleri">
          <button type="button" class="card-action-btn card-action-watch" data-card-action="watch"
            aria-label="${cardPlayLabel}: ${title}">
            <i data-lucide="play" aria-hidden="true"></i><span>${compactPlayLabel}</span>
          </button>
          <button type="button" class="card-action-btn card-action-detail" data-card-action="detail"
            aria-label="İçerik sayfasına git: ${title}" title="Detaylar">
            <i data-lucide="info" aria-hidden="true"></i>
          </button>
        </div>

        <div class="card-bottom-cinematic-overlay" aria-hidden="true"></div>

        <!-- Netflix tarzi genisleyen yatay onizleme icindeki resmi logo + ozet katmani -->
        <div class="card-expand-overlay">
          <img class="card-title-logo card-expand-logo" alt="" aria-hidden="true" hidden />
          <div class="card-expand-title">${title}</div>
          <div class="card-expand-meta">
            ${year ? `<span>${year}</span><span>·</span>` : ''}
            <span>${detailedTypeLabel}</span>
            ${rating ? `<span>·</span><span class="card-expand-rating">★ ${rating}</span>` : ''}
          </div>
          ${item.overview ? `<p class="card-expand-overview">${String(item.overview).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])}</p>` : ''}
        </div>

        <!-- Progress Bar at bottom if watch in progress -->
        ${progressPercent > 0 && !isCompleted ? `
          <div class="card-progress-bar-bg">
            <div class="card-progress-bar-fill" style="width: ${progressPercent}%;"></div>
          </div>
        ` : ''}
      </div>

      <!-- Kart bilgi şeridi: tek satır temiz başlık + sade meta satırı -->
      <div class="card-info">
        <h3 class="card-title" title="${title}">${title}</h3>
        <div class="card-meta">
          ${year ? `<span class="card-year-tag">${year}</span><span class="card-meta-dot" aria-hidden="true">·</span>` : ''}
          <span class="card-type-tag ${typeClass}">${detailedTypeLabel}</span>
          ${durumRozeti}
          ${showMetaRating ? `<span class="card-rating-inline" title="Puan">★ ${rating}</span>` : ''}
        </div>
      </div>
    </div>
  `;
}

export function attachMediaCardEvents(container) {
  if (!container) return;
  // Özel başlık logoları: olay bagimlisi degil, her kart ekleme cagrisinda
  // yenilerini gozler (idempotent — gozlenen kart iki kez gozlenmez).
  kartLogolariBagla(container);
  // Card artwork is supplied by the primary TMDB response. Avoid issuing a
  // second artwork/logo lookup for every card in the home rails.
  if (container._hasMediaEventsDelegated) return;
  container._hasMediaEventsDelegated = true;
  let suppressCardNavigationUntil = 0;

  // Netflix dikey -> yatay genisleme (170ms hover-intent, hizli kaydirmada titreme yapmaz).
  // APK / dokunmatikte sentetik pointer/scroll geri besleme dongusunu kesmek icin:
  // - Yalniz gercek imlec (hover: hover + pointer: fine) hover ile genisler.
  // - Dokunmatikte 350ms kasitli uzun basis ile acilir, hizli tiklama normal acar.
  // - Genisleme/kapanma gecisinde scroll-snap ve layout-shift kaynakli olaylar yutulur.
  const canHoverExpand = () => {
    try {
      return Boolean(window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches);
    } catch (_) {
      return false;
    }
  };
  let hoverExpandTimer = null;
  let hoverLeaveTimer = null;
  let activeExpandedCard = null;
  let lastTouchAt = 0;
  let lastExpandedByTouch = false;
  let expandTransitionLockUntil = 0;
  let reopenLockCard = null;
  let reopenLockUntil = 0;
  let expandedScrollTarget = null;
  let expandedScrollLeft = 0;
  let expandedScrollTop = 0;
  let expandedWindowScrollY = 0;

  const findScrollAncestor = (el) => {
    if (!el) return null;
    if (el.closest) {
      const rail = el.closest('.card-rail');
      if (rail) return rail;
    }
    let cur = el.parentElement;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      try {
        const st = window.getComputedStyle(cur);
        if (/(auto|scroll)/.test(st.overflowX || '') || /(auto|scroll)/.test(st.overflowY || '')) {
          return cur;
        }
      } catch (_) {
        break;
      }
      cur = cur.parentElement;
    }
    return null;
  };

  const prewarmExpandedCard = (card) => {
    const tid = card?.dataset?.tmdbid || card?.dataset?.id || '';
    if (!tid || /^(ddz_|dml_)/.test(tid)) return;
    try {
      icerikOnIsit({
        type: card.dataset.isseries === 'true' ? 'tv' : 'movie',
        tmdbId: tid,
        title: decodeURIComponent(card.dataset.title || ''),
        originalTitle: decodeURIComponent(card.dataset.originaltitle || ''),
        year: card.dataset.year || '',
        season: Number(card.dataset.season) || 1,
        episode: Number(card.dataset.episode) || 1,
      });
    } catch (_) {}
  };

  const clearExpandedClasses = (card) => {
    if (!card) return;
    card.classList?.remove('is-expanded', 'expand-align-left', 'expand-align-right');
    const rail = card.closest?.('.card-rail');
    if (rail && (!rail.querySelector || !rail.querySelector('.media-card.is-expanded'))) {
      rail.classList?.remove('has-expanded-card');
    }
  };

  const collapseExpanded = () => {
    if (hoverExpandTimer) { clearTimeout(hoverExpandTimer); hoverExpandTimer = null; }
    if (hoverLeaveTimer) { clearTimeout(hoverLeaveTimer); hoverLeaveTimer = null; }
    if (activeExpandedCard) {
      const prev = activeExpandedCard;
      activeExpandedCard = null;
      expandedScrollTarget = null;
      lastExpandedByTouch = false;
      reopenLockCard = prev;
      reopenLockUntil = Date.now() + 450;
      expandTransitionLockUntil = Date.now() + 400;
      clearExpandedClasses(prev);
    }
  };

  const expandCard = (card, { alignForGrid = false, byTouch = false } = {}) => {
    if (!card || card.isConnected === false) return;
    if (activeExpandedCard && activeExpandedCard !== card) {
      clearExpandedClasses(activeExpandedCard);
    }
    card.classList?.remove('expand-align-left', 'expand-align-right');
    if (alignForGrid) {
      try {
        const rect = card.getBoundingClientRect();
        if (rect.left < 130) card.classList.add('expand-align-left');
        else if (window.innerWidth - rect.right < 130) card.classList.add('expand-align-right');
      } catch (_) {}
    }
    const rail = card.closest?.('.card-rail');
    if (rail) rail.classList?.add('has-expanded-card');
    card.classList?.add('is-expanded');
    activeExpandedCard = card;
    lastExpandedByTouch = byTouch;
    reopenLockCard = null;
    reopenLockUntil = 0;
    expandTransitionLockUntil = Date.now() + 450;
    expandedScrollTarget = findScrollAncestor(card);
    expandedScrollLeft = expandedScrollTarget ? (expandedScrollTarget.scrollLeft || 0) : 0;
    expandedScrollTop = expandedScrollTarget ? (expandedScrollTarget.scrollTop || 0) : 0;
    expandedWindowScrollY = (typeof window !== 'undefined' && window.scrollY) ? window.scrollY : 0;
    prewarmExpandedCard(card);
  };

  container.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch') {
      lastTouchAt = Date.now();
      return;
    }
    if (e.pointerType === 'pen' || !canHoverExpand()) return;
    if (Date.now() - lastTouchAt < 900) return;
    const wrap = e.target?.closest?.('.continue-card-wrapper, .library-card-wrapper');
    const card = e.target?.closest?.('.media-card') || (wrap && wrap.querySelector?.('.media-card'));
    if (!card) return;
    if (card === activeExpandedCard) {
      if (hoverLeaveTimer) { clearTimeout(hoverLeaveTimer); hoverLeaveTimer = null; }
      return;
    }
    if (card === reopenLockCard && Date.now() < reopenLockUntil) return;
    if (hoverExpandTimer) clearTimeout(hoverExpandTimer);
    hoverExpandTimer = setTimeout(() => {
      hoverExpandTimer = null;
      if (card.isConnected === false) return;
      if (Date.now() - lastTouchAt < 900) return;
      if (card === reopenLockCard && Date.now() < reopenLockUntil) return;
      expandCard(card, { alignForGrid: true, byTouch: false });
    }, 170);
  });
  container.addEventListener('pointerout', (e) => {
    if (e.pointerType === 'touch') return;
    if (e.pointerType === 'pen' || !canHoverExpand()) return;
    const wrap = e.target?.closest?.('.continue-card-wrapper, .library-card-wrapper');
    const card = e.target?.closest?.('.media-card') || (wrap && wrap.querySelector?.('.media-card'));
    if (!card) return;
    if (e.relatedTarget && (card.contains?.(e.relatedTarget) || (wrap && wrap.contains?.(e.relatedTarget)))) return;
    if (hoverExpandTimer) { clearTimeout(hoverExpandTimer); hoverExpandTimer = null; }
    if (card === activeExpandedCard) {
      // Genisleme animasyonu sirasinda olusan sahte cikis olayinda hemen kapatma;
      // kilit bitince imlec hala disaridaysa duzgunce kapat.
      const remaining = expandTransitionLockUntil - Date.now();
      if (remaining > 0) {
        if (hoverLeaveTimer) clearTimeout(hoverLeaveTimer);
        hoverLeaveTimer = setTimeout(() => {
          hoverLeaveTimer = null;
          if (activeExpandedCard === card) collapseExpanded();
        }, remaining);
        return;
      }
      collapseExpanded();
    }
  });

  // Dokunmatik (APK / Tablet): Kasitli uzun basis (350ms) ile yana genisler;
  // kaydirma veya hizli tiklama asla ac-kapan dongusu olusturmaz.
  let touchHoldTimer = null;
  let touchStartX = 0;
  let touchStartY = 0;
  let expandedDuringThisTouch = false;
  const clearTouchHold = () => {
    if (touchHoldTimer) { clearTimeout(touchHoldTimer); touchHoldTimer = null; }
  };

  container.addEventListener('scroll', (e) => {
    clearTouchHold();
    if (!activeExpandedCard) return;
    const target = e.target;
    if (Date.now() < expandTransitionLockUntil) {
      if (expandedScrollTarget && target === expandedScrollTarget) {
        expandedScrollLeft = expandedScrollTarget.scrollLeft || 0;
        expandedScrollTop = expandedScrollTarget.scrollTop || 0;
      }
      expandedWindowScrollY = (typeof window !== 'undefined' && window.scrollY) ? window.scrollY : 0;
      return;
    }
    if (expandedScrollTarget && target !== expandedScrollTarget && target !== window && target !== document && target !== document.documentElement && target !== document.body) {
      if (!(target && target.contains && target.contains(activeExpandedCard))) return;
    }
    if (lastExpandedByTouch) {
      if (expandedScrollTarget && target === expandedScrollTarget) {
        const dx = Math.abs((expandedScrollTarget.scrollLeft || 0) - expandedScrollLeft);
        const dy = Math.abs((expandedScrollTarget.scrollTop || 0) - expandedScrollTop);
        if (dx < 18 && dy < 18) return;
      } else if (target === window || target === document || target === document.documentElement || target === document.body) {
        const dyWin = Math.abs(((typeof window !== 'undefined' && window.scrollY) ? window.scrollY : 0) - expandedWindowScrollY);
        if (dyWin < 18) return;
      }
    }
    collapseExpanded();
  }, { capture: true, passive: true });

  container.addEventListener('touchstart', (e) => {
    lastTouchAt = Date.now();
    expandedDuringThisTouch = false;
    clearTouchHold();
    if (!e.touches || e.touches.length !== 1) return;
    const t = e.touches[0];
    const target = e.target;
    const card = target?.closest?.('.media-card');
    if (!card) {
      collapseExpanded();
      return;
    }
    if (target.closest?.('button, [data-card-action], .btn-lib-delete, .btn-delete-history')) {
      return;
    }
    if (activeExpandedCard && activeExpandedCard !== card) {
      collapseExpanded();
    }
    // Dokunmatikte yatay raf (.card-rail) ve izgara kartlari (Filmler, Diziler, Cizgi Film, Kesfet, Kitaplik) genisler
    const isRailCard = Boolean(card.closest?.('.card-rail'));
    const isGridCard = Boolean(card.closest?.('.media-grid, .discover-grid, .popular-grid, .library-grid'));
    if (!isRailCard && !isGridCard) return;
    if (card.classList?.contains('is-expanded')) return;
    touchStartX = t.clientX;
    touchStartY = t.clientY;
    touchHoldTimer = setTimeout(() => {
      touchHoldTimer = null;
      if (card.isConnected === false) return;
      expandedDuringThisTouch = true;
      // Fragman onizleme uzun-basis zamanlayicisi ile cakismasin
      if (uzunBasisTimer) { clearTimeout(uzunBasisTimer); uzunBasisTimer = null; }
      uzunBasisNokta = null;
      try { if (navigator.vibrate) navigator.vibrate(8); } catch (_) {}
      expandCard(card, { alignForGrid: isGridCard, byTouch: true });
      suppressCardNavigationUntil = Date.now() + 900;
    }, 220);
  }, { passive: true });
  container.addEventListener('touchmove', (e) => {
    lastTouchAt = Date.now();
    if (!touchHoldTimer) return;
    const t = e.touches && e.touches[0];
    if (!t) return;
    if (Math.abs(t.clientX - touchStartX) > 18 || Math.abs(t.clientY - touchStartY) > 18) {
      clearTouchHold();
    }
  }, { passive: true });
  const onTouchFinish = () => {
    lastTouchAt = Date.now();
    clearTouchHold();
    if (expandedDuringThisTouch) {
      // Parmak ne kadar sure basili kalirsa kalsin, kaldirma anindaki sentetik click'i yut;
      // 450ms sonra oynat/detay/kapat dokunuslari aninda calissin.
      suppressCardNavigationUntil = Date.now() + 450;
      expandedDuringThisTouch = false;
    }
  };
  container.addEventListener('touchend', onTouchFinish, { passive: true });
  container.addEventListener('touchcancel', onTouchFinish, { passive: true });

  container.addEventListener('click', (e) => {
    if (Date.now() < suppressCardNavigationUntil) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    // Don't trigger card navigation if delete button or other child button clicked
    if (e.target.closest('.btn-lib-delete') || e.target.closest('.btn-delete-history')) {
      return;
    }
    const expandBtn = e.target.closest('[data-card-expand]');
    if (expandBtn) {
      e.preventDefault();
      e.stopPropagation();
      const targetCard = expandBtn.closest('.media-card');
      if (!targetCard) return;
      if (targetCard === activeExpandedCard || targetCard.classList.contains('is-expanded')) {
        collapseExpanded();
      } else {
        try { if (navigator.vibrate) navigator.vibrate(6); } catch (_) {}
        const isGridTarget = Boolean(targetCard.closest?.('.media-grid, .discover-grid, .popular-grid, .library-grid'));
        expandCard(targetCard, { alignForGrid: isGridTarget, byTouch: true });
      }
      return;
    }
    const card = e.target.closest('.media-card');
    if (!card) return;

    e.preventDefault();
    const actionButton = e.target.closest('[data-card-action]');
    // Dokunmatikte genislemis kartin bos govdesine dokunulunca karti duzgunce kapat
    if (lastExpandedByTouch && card === activeExpandedCard && !actionButton) {
      collapseExpanded();
      return;
    }
    if (actionButton && card === activeExpandedCard) {
      collapseExpanded();
    }
    const id = card.getAttribute('data-id');
    const type = card.getAttribute('data-type');
    const isAnime = card.getAttribute('data-isanime') === 'true' || type === 'anime' || isRegisteredAnimeId(id);
    const season = parseInt(card.getAttribute('data-season') || '1', 10);
    const episode = parseInt(card.getAttribute('data-episode') || '1', 10);
    const currentTime = parseFloat(card.getAttribute('data-currenttime') || '0');
    const title = decodeURIComponent(card.getAttribute('data-title') || '');
    const originalTitle = decodeURIComponent(card.getAttribute('data-originaltitle') || '');
    const posterPath = decodeURIComponent(card.getAttribute('data-poster') || '');
    const backdropPath = decodeURIComponent(card.getAttribute('data-backdrop') || '');
    const year = card.getAttribute('data-year') || '';
    const isContinue = card.getAttribute('data-iscontinue') === 'true';
    const isSeriesAttr = card.getAttribute('data-isseries');
    const mediaTypeAttr = card.getAttribute('data-mediatype');

    const isSeriesCard = isSeriesAttr !== null
      ? isSeriesAttr === 'true'
      : (mediaTypeAttr === 'tv' || type === 'tv');
    const action = actionButton?.getAttribute('data-card-action')
      || (isContinue ? 'watch' : 'detail');

    try {
      if (id && !/^(ddz_|dml_)/.test(String(id))) {
        tmdbBilgiTohumla({
          tmdbId: id,
          baslik: title,
          orijinal: originalTitle || title,
          yil: year || null,
          tur: isSeriesCard ? 'tv' : 'movie'
        });
      }
    } catch (_) {}

    if (action === 'detail') {
      saveAllScrollState();
      if (/^(ddz_|dml_)/.test(String(id || ''))) {
        window.location.hash = `#dramas?${new URLSearchParams({ slug: id }).toString()}`;
      } else {
        // Filmler (anime filmi dahil) her zaman type=movie ile açılmalı ki
        // TMDB'de aynı sayısal ID'ye sahip alakasız bir TV dizisi (ör. 597 Titanic → Cold Squad) çekilmesin.
        const detailType = isSeriesCard ? (isAnime ? 'anime' : 'tv') : 'movie';
        window.location.hash = `#detail?type=${detailType}&id=${id}`;
      }
      return;
    }

    if (/^(ddz_|dml_)/.test(String(id || ''))) {
      saveAllScrollState();
      const dramaParams = new URLSearchParams({
        slug: id,
        season: String(season),
        episode: String(episode),
        play: '1'
      });
      if (isContinue) dramaParams.set('time', String(Math.max(0, currentTime)));
      window.location.hash = `#dramas?${dramaParams.toString()}`;
      return;
    }

    (async () => {
      try {
        await openPlayerModal({
          type: isSeriesCard ? (isAnime ? 'anime' : 'tv') : 'movie',
          isAnime: isSeriesCard ? isAnime : false,
          isSeries: isSeriesCard,
          tmdbId: id,
          title: isSeriesCard ? `${title} - S${season}E${episode}` : title,
          seriesTitle: title,
          originalTitle: originalTitle || title,
          year,
          season: isSeriesCard ? season : undefined,
          episode: isSeriesCard ? episode : undefined,
          posterPath,
          backdropPath,
          currentTime: isContinue ? currentTime : 0
        });
      } catch (err) {
        console.error('[MediaCard] Karttan oynatma açılamadı:', err);
        showToast('İçerik açılırken bir sorun oluştu, lütfen tekrar deneyin.', 'error');
      }
    })();
  });

  // Kart üzerine gelindiğinde ("Direkt İzle" düğmesine tıklanmadan ~180ms önce)
  // kaynak taramasını arka planda ısıt ki oynatıcı açıldığı anda kaynaklar hazır olsun.
  let hoverWarmTimer = null;
  let lastWarmedCardId = '';
  container.addEventListener('pointerover', (e) => {
    if (e.pointerType === 'touch' || Date.now() - lastTouchAt < 900) return;
    const card = e.target?.closest?.('.media-card');
    if (!card) return;
    const id = card.getAttribute('data-id') || '';
    if (!id || /^(ddz_|dml_)/.test(id)) return;
    const isSeriesAttr = card.getAttribute('data-isseries');
    const mediaTypeAttr = card.getAttribute('data-mediatype');
    const typeAttr = card.getAttribute('data-type');
    const isSeriesCard = isSeriesAttr !== null ? isSeriesAttr === 'true' : (mediaTypeAttr === 'tv' || typeAttr === 'tv');
    const season = parseInt(card.getAttribute('data-season') || '1', 10);
    const episode = parseInt(card.getAttribute('data-episode') || '1', 10);
    const warmKey = `${isSeriesCard ? 'tv' : 'movie'}:${id}:${season}:${episode}`;
    if (warmKey === lastWarmedCardId) return;
    if (hoverWarmTimer) clearTimeout(hoverWarmTimer);
    hoverWarmTimer = setTimeout(() => {
      hoverWarmTimer = null;
      lastWarmedCardId = warmKey;
      try {
        const title = decodeURIComponent(card.getAttribute('data-title') || '');
        const originalTitle = decodeURIComponent(card.getAttribute('data-originaltitle') || '');
        const year = card.getAttribute('data-year') || '';
        tmdbBilgiTohumla({
          tmdbId: id,
          baslik: title,
          orijinal: originalTitle || title,
          yil: year || null,
          tur: isSeriesCard ? 'tv' : 'movie'
        });
        kaynaklariIsit({
          type: isSeriesCard ? 'tv' : 'movie',
          tmdbId: id,
          title,
          originalTitle: originalTitle || title,
          season: isSeriesCard ? season : 1,
          episode: isSeriesCard ? episode : 1
        });
      } catch (_) {}
    }, 180);
  });
  container.addEventListener('pointerleave', () => {
    if (hoverWarmTimer) { clearTimeout(hoverWarmTimer); hoverWarmTimer = null; }
  });
  container.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const card = e.target.closest?.('.media-card');
    if (!card || e.target !== card) return;
    e.preventDefault();
    card.click();
  });

  /* ── CP-QUALITY-PACK: fragman önizlemesi tetikleyicileri ────────────────
     İmleç aygıtında hover önizlemesi (yönetici: src/services/kesif/hoverOnizleme.js),
     dokunmatikte uzun basış (500 ms). Yalnız gerçek imleçte ve kullanıcının
     açık tercihiyle kurulur; kart tıklaması eski davranışında çalışır. */
  if (imlecAygiti() && getUserSettings().hoverPreviewsEnabled) {
    const getVideoUrl = async (kart) => {
      const id = kart.getAttribute('data-tmdb-id') || kart.getAttribute('data-id');
      const tip = kart.getAttribute('data-mediatype') === 'tv' ? 'tv' : 'movie';
      if (!/^\d+$/.test(String(id))) return null;           // yalnız TMDB id'leri
      try { return await fetchMediaTrailer(tip, id, ''); } catch (_) { return null; }
    };
    hoverOnizlemeKur(getVideoUrl);
  }
  container.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    const hedef = e.target;
    const kart = hedef.closest && hedef.closest('.media-card');
    if (!kart || (hedef.closest && hedef.closest('button'))) return;
    // Yatay raf ve izgara kartlarinda uzun basis zaten kart genislemesine ayrilmistir
    if (kart.closest && kart.closest('.card-rail, .media-grid, .discover-grid, .popular-grid, .library-grid')) return;
    const p = e.touches[0];
    uzunBasisNokta = { x: p.clientX, y: p.clientY };
    if (uzunBasisTimer) clearTimeout(uzunBasisTimer);
    uzunBasisTimer = setTimeout(() => {
      uzunBasisTimer = null;
      tiklamaYutmaBitis = Date.now() + 700; // parmak kalkınca kart detaya gitmesin
      try { if (navigator.vibrate) navigator.vibrate(8); } catch (_) { /* destek yoksa sessiz */ }
      onizlemeGoster(kart, true);
    }, ONIZLEME.uzunBasisMs);
  }, { passive: true });
  const uzunBasisIptal = () => {
    if (uzunBasisTimer) { clearTimeout(uzunBasisTimer); uzunBasisTimer = null; }
    uzunBasisNokta = null;
  };
  container.addEventListener('touchmove', (e) => {
    if (!uzunBasisTimer || !uzunBasisNokta) return;
    const p = e.touches[0];
    if (Math.abs(p.clientX - uzunBasisNokta.x) > 12 || Math.abs(p.clientY - uzunBasisNokta.y) > 12) {
      uzunBasisIptal();
    }
  }, { passive: true });
  container.addEventListener('touchend', uzunBasisIptal, { passive: true });
  container.addEventListener('touchcancel', uzunBasisIptal, { passive: true });
  // Uzun basış sürerken Android bağlam menüsü önizlemeyi bozmasın.
  container.addEventListener('contextmenu', (e) => {
    if ((uzunBasisTimer || touchHoldTimer || expandedDuringThisTouch) && e.target.closest && e.target.closest('.media-card')) e.preventDefault();
  });

}

let fanartObserver = null;

function getFanartObserver() {
  if (fanartObserver) return fanartObserver;
  if (!('IntersectionObserver' in window)) return null;
  fanartObserver = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      fanartObserver.unobserve(entry.target);
      loadLandscapeArtwork(entry.target);
    });
  }, { rootMargin: '150px 0px' });
  return fanartObserver;
}

async function loadLandscapeArtwork(card) {
  if (!card || card.dataset.fanartState === 'loaded' || card.dataset.fanartState === 'loading') return;
  card.dataset.fanartState = 'loading';
  const img = card.querySelector('.card-poster-img');
  if (!img) return;

  try {
    const artwork = await getBestBackdrop(card.dataset.tmdbid, card.dataset.mediatype || 'movie');
    if (!card.isConnected) return;

    if (!artwork?.image && !artwork?.logo) {
      card.dataset.fanartState = 'empty';
      return;
    }

    if (artwork.image) {
      img.dataset.backdropSrc = artwork.image;
      const isLandscape = getUserSettings().cardLayout === 'landscape' || document.documentElement.classList.contains('cards-landscape');
      if (isLandscape) {
        img.src = artwork.image;
      }
    }
    // Afise icerik LOGOSU da konmaz: ozel baslik yalniz hero/detayda.

    card.dataset.fanartState = 'loaded';
  } catch (_) {
    card.dataset.fanartState = 'empty';
  }
}

/* ── Özel tasarımlı içerik başlığı (kart) ─────────────────────────────────
   Kartlarda afişin üstüne başlık YAZILMAZ; bunun yerine içeriğin resmi
   saydam logosu (TMDB → Fanart.tv) afişin altındaki gradyan scrime oturur.
   Ağır olmasın diye: yalnız görünen kartlar yüklenir, sonuç önbellekten gelir
   (getBestBackdrop localStorage + bellek önbelleği), tekrar tekrar istek atılmaz. */

let logoGozlemcisi = null;

function logoGozlemcisiniAl() {
  if (logoGozlemcisi) return logoGozlemcisi;
  if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return null;
  logoGozlemcisi = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      const kart = entry.target;
      logoGozlemcisi.unobserve(kart);
      Promise.resolve(kartLogosunuYukle(kart)).then(() => {
        // Kullanıcı isteği: "yana kaydırdıkça kendini güncellesin". Logo
        // bulunamayan kart, kullanıcı rafta geri geldiğinde yeniden denenir
        // (isimle eşleştirme ikinci turda farklı sonuç verebilir). Sınırsız
        // deneme TMDB anahtarını 429'a sokardı: en fazla 2 ek deneme.
        const deneme = Number(kart.dataset.logoDeneme || '0');
        if (!kart.isConnected || kart.dataset.logoState !== 'bos' || deneme >= 2) return;
        kart.dataset.logoDeneme = String(deneme + 1);
        setTimeout(() => {
          if (kart.isConnected) logoGozlemcisi.observe(kart);
        }, 5000);
      });
    });
  },
  /* ÖLÇÜLEN DARBOĞAZ (2026-10-17): `900px 0px` yalnız DİKEY genişletiyordu.
     Yatay raflarda ekranın sağında duran kartlar kapsama alanına hiç
     girmiyordu → "logolar ana kartlarda görünmüyor". 1200×1200 ile hem
     birkaç ekran alttaki hem de rafın sağındaki kartlar önceden yüklenir.
     Daha geniş bir alan (1400×1800) DENENDİ ve yanlış çıktı: yüzlerce kart
     birden kuyruğa girip GÖRÜNEN kartın logosunu geciktiriyordu. Sınır:
     görünene yakın olanlar. */
  { rootMargin: '1200px 1200px' });
  return logoGozlemcisi;
}

/* Tek başlatma kilidi: dikey (viewport köklü) ve yatay (raf köklü) iki
   gözlemci aynı karta aynı anda dokunursa LOGO isteği iki kez atmasın.
   Yükleme bitince kilit açılır; mevcut 5 sn'lik yeniden deneme akışı bu
   sayede tekrar çalışabilir. */
const logoIstekleri = new WeakSet();

function kartLogosunuYukle(kart) {
  if (logoIstekleri.has(kart)) return Promise.resolve();
  logoIstekleri.add(kart);
  return Promise.resolve(kartLogosunuIc(kart)).finally(() => logoIstekleri.delete(kart));
}

async function kartLogosunuIc(kart) {
  const hedef = kart.querySelector('.card-title-logo');
  if (!hedef) {
    kart.dataset.logoState = 'yiksiz';
    return;
  }
  try {
    const coz = (deger) => {
      try { return decodeURIComponent(deger || ''); } catch (_) { return deger || ''; }
    };
    // İçeriğin adı da verilir: id altında saydam logo yoksa aynı yapımın başka
    // kaydından logo bulunur (kullanıcı isteği: "isimle eşleştir").
    const logo = await baslikLogosu(
      kart.dataset.tmdbid,
      kart.dataset.mediatype === 'tv' ? 'tv' : 'movie',
      [coz(kart.getAttribute('data-title')), coz(kart.getAttribute('data-originaltitle'))]
    );
    if (!logo || !kart.isConnected) {
      kart.dataset.logoState = 'bos';
      return;
    }
    hedef.addEventListener('load', () => {
      // Boyutu 0 olan (bozuk/SVG) yüklemeler afişi bozmasın: yazı düzeni kalır.
      if (!hedef.isConnected || !hedef.naturalWidth) return;
      hedef.hidden = false;
      kart.classList.add('card--title-logo');
      kart.dataset.logoState = 'yuklendi';
    }, { once: true });
    // Bozuk/404 logo: kart logosuz KALMAZ — adıyla eşleşen stilize başlık
    // (logotype) görünür kalır. Yeni içeriklerde isimle eşleşme daha doğru
    // sonuç verir, çünkü elde her zaman içeriğin kendi adı vardır.
    hedef.addEventListener('error', () => {
      hedef.hidden = true;
      kart.classList.remove('card--title-logo');
      kart.dataset.logoState = 'bos';
    }, { once: true });
    hedef.src = logo;
    kart.dataset.logoState = 'yukleniyor';
  } catch (_) {
    kart.dataset.logoState = 'bos';
  }
}

/** Bir kapsayıcıdaki kartlara özel başlık logolarını bağlar (idempotent). */
export function kartLogolariBagla(container = document) {
  const gozlemci = logoGozlemcisiniAl();
  if (!gozlemci) return;
  const kok = container && container.querySelectorAll ? container : document;
  const kartlar = kok.querySelectorAll('.media-card[data-tmdbid]:not([data-logo-state])');
  kartlar.forEach(kart => {
    kart.dataset.logoState = 'bekliyor';
    gozlemci.observe(kart);
    // Cihaz ölçümü (apk40): kökü viewport olan gözlemci, overflow-x rafının
    // sağa taşırdığı kartları asla "kesişiyor" saymıyor → kart sonsuza dek
    // "bekliyor" kalıyordu. Yatay kaydırılabilir atası varsa kökü o raf olan
    // ikinci bir gözlemci daha bağlanır; çift isteği logoIstekleri kilidi önler.
    const raf = yatayKaydiranAtaBul(kart);
    if (raf) {
      const yatayGozlemci = yatayLogoGozlemcisiAl(raf);
      if (yatayGozlemci) yatayGozlemci.observe(kart);
    }
  });
}

/* ── Raf içi (YATAY) logo gözlemcisi (CP-QUALITY-PACK) ──────────────────────
   - Her raf için en fazla bir gözlemci (WeakMap); kadro başı iş yok.
   - Dikey gözlemci AYNEN durur; aynı kart iki gözlemciden gelse bile
     logoIstekleri kilidi sayesinde tek istek atılır.
   - Yüklendi/artık denenecek tur kalmadı → unobserve (dikey ile tutarlı).
   - Sonsuz raf: MutationObserver yalnız o rafın childList'ini izler.
   - IntersectionObserver yoksa (çok eski WebView) sessizce hiçbir şey olmaz. */
const yatayLogoGozlemcileri = new WeakMap(); // raf → IntersectionObserver
const yatayLogoMutasyonlari = new WeakMap(); // raf → MutationObserver

function yatayKaydiranAtaBul(kart) {
  let el = kart.parentElement;
  while (el && el !== document.body) {
    if (el.classList && el.classList.contains('card-rail')) return el;
    try {
      const ovx = window.getComputedStyle(el).overflowX;
      if (ovx === 'auto' || ovx === 'scroll') return el;
    } catch (_) {
      return null;
    }
    el = el.parentElement;
  }
  return null;
}

function yatayLogoGozlemcisiAl(raf) {
  const mevcut = yatayLogoGozlemcileri.get(raf);
  if (mevcut) return mevcut;
  if (typeof window === 'undefined' || !('IntersectionObserver' in window)) return null;
  const gozlemci = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (!entry.isIntersecting) return;
      const kart = entry.target;
      if (!kart.isConnected || logoIstekleri.has(kart)) return; // başka bir gözlemci yüklemeyi zaten yürütüyor
      if (kart.dataset.logoState === 'yuklendi' || kart.dataset.logoState === 'yiksiz' || kart.dataset.logoState === 'yukleniyor') {
        gozlemci.unobserve(kart);
        return;
      }
      Promise.resolve(kartLogosunuYukle(kart)).then(() => {
        // Yalnız "boş" sonuç yeniden deneme gerektirir; ortak sayaç (en fazla
        // 2 ek deneme) TMDB anahtarını 429'a sokmaz. Dikey davranışla aynı.
        if (!kart.isConnected || kart.dataset.logoState !== 'bos') { gozlemci.unobserve(kart); return; }
        const deneme = Number(kart.dataset.logoDeneme || '0');
        if (deneme >= 2) { gozlemci.unobserve(kart); return; }
        kart.dataset.logoDeneme = String(deneme + 1);
        setTimeout(() => { if (kart.isConnected) gozlemci.observe(kart); }, 5000);
      });
    });
  }, { root: raf, rootMargin: '0px 900px 0px 900px' }); // rafın sağına/soluna 900px önden yükleme
  yatayLogoGozlemcileri.set(raf, gozlemci);

  // Sonsuz raf: loadMore ile sonradan eklenen kartlar da iki gözlemciye
  // bağlanır. Yalnız bu rafın childList'i izlenir (kadro başı iş yoktur;
  // geri çağırmada DOM sorgusu sadece gerçekten kart eklendiyse yapılır).
  if ('MutationObserver' in window) {
    const mutasyon = new MutationObserver(kayitlar => {
      let kartEklendi = false;
      for (const kayit of kayitlar) {
        for (const dugum of kayit.addedNodes) {
          if (dugum.nodeType !== 1) continue;
          if ((dugum.matches && dugum.matches('.media-card[data-tmdbid]'))
            || (dugum.querySelector && dugum.querySelector('.media-card[data-tmdbid]'))) {
            kartEklendi = true;
            break;
          }
        }
        if (kartEklendi) break;
      }
      if (!kartEklendi) return;
      const dikey = logoGozlemcisiniAl();
      raf.querySelectorAll('.media-card[data-tmdbid]:not([data-logo-state])').forEach(kart => {
        kart.dataset.logoState = 'bekliyor';
        if (dikey) dikey.observe(kart);
        gozlemci.observe(kart);
      });
    });
    mutasyon.observe(raf, { childList: true });
    yatayLogoMutasyonlari.set(raf, mutasyon);
  }
  return gozlemci;
}

export function upgradeLandscapeBackdrops(container = document, forceImmediate = false) {
  const isLandscape = getUserSettings().cardLayout === 'landscape' || document.documentElement.classList.contains('cards-landscape');
  if (!isLandscape) return;

  const root = (container && container.querySelectorAll) ? container : document;
  const cards = root.querySelectorAll('.media-card[data-tmdbid]:not([data-fanart-state="loaded"])');
  if (!cards.length) return;

  if (forceImmediate) {
    cards.forEach(card => loadLandscapeArtwork(card));
    return;
  }

  const observer = getFanartObserver();
  if (!observer) {
    cards.forEach(card => loadLandscapeArtwork(card));
    return;
  }
  cards.forEach(card => observer.observe(card));
}

/* ── Kart fragman önizlemesi (CP-QUALITY-PACK) ─────────────────────────────
   Masaüstü (gerçek imleç): 600 ms hover → kartın yanında susturulmuş fragman.
   Dokunmatik: 500 ms uzun basış → ekran ortasında yüzen önizleme, ~2,5 sn
   sonra kendini kapatır. CSS iskeleti main.css'te zaten var olan
   .card-hover-video-preview ailesidir; DOM ona göre kurulur.
   Tek seferde tek önizleme; fragman/ağ yoksa sessizce çıkılır. */
const ONIZLEME = {
  uzunBasisMs: 500,
  mobilKapanmaMs: 2500
};

let aktifOnizleme = null;        // { el, kart, timer }
let onizlemeKusak = 0;           // bayat async fragman sonucu koruması
let onizlemeGenelBaglandi = false;
let tiklamaYutmaBitis = 0;       // uzun basış bitiminde doğan dokunmayı yut
let uzunBasisTimer = null;
let uzunBasisNokta = null;

const imlecAygiti = () => Boolean(
  window.matchMedia && window.matchMedia('(pointer: fine)').matches
);

function onizlemeKapat() {
  if (!aktifOnizleme) return;
  if (aktifOnizleme.timer) clearTimeout(aktifOnizleme.timer);
  aktifOnizleme.kart.classList.remove('preview-active');
  aktifOnizleme.el.remove();
  aktifOnizleme = null;
}

/** Rota değişiminde main.js çağırır: iframe ve kart sınıfı temizlenir. */
export function closeCardPreview() {
  if (uzunBasisTimer) { clearTimeout(uzunBasisTimer); uzunBasisTimer = null; }
  uzunBasisNokta = null;
  hoverOnizlemeDurdur();
  onizlemeKapat();
}

function onizlemeGenelDinleyiciler() {
  if (onizlemeGenelBaglandi) return;
  onizlemeGenelBaglandi = true;
  // Sayfa/raf kaydırma ve yeniden boyutlanma önizlemeyi düşürür (Netflix davranışı).
  window.addEventListener('scroll', () => onizlemeKapat(), { capture: true, passive: true });
  window.addEventListener('resize', () => onizlemeKapat(), { passive: true });
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') onizlemeKapat(); });
  // Uzun basıştan sonra parmak kalktığında üretilen dokunma kartı detaya
  // götürmesin: capture aşamasında yakalanıp yutulur.
  document.addEventListener('click', (e) => {
    if (Date.now() < tiklamaYutmaBitis) {
      e.stopPropagation();
      e.preventDefault();
    }
  }, true);
}

async function onizlemeGoster(kart, mobil) {
  const id = kart.getAttribute('data-id');
  const tip = kart.getAttribute('data-mediatype') === 'tv' ? 'tv' : 'movie';
  if (!/^\d+$/.test(String(id))) return;          // yalnız TMDB id'leri; scraper id'lerinde TMDB videosu yok
  if (aktifOnizleme && aktifOnizleme.kart === kart) return;
  onizlemeKapat();
  const kusak = ++onizlemeKusak;

  let trailer = null;
  try {
    trailer = await fetchMediaTrailer(tip, id, '');
  } catch (_) {
    return;                                       // ağ/veri yok → sessiz çık
  }
  if (kusak !== onizlemeKusak || !kart.isConnected) return;
  if (!trailer || !trailer.key || trailer.site !== 'YouTube') return;

  const baslik = decodeURIComponent(kart.getAttribute('data-title') || '');
  const ozet = decodeURIComponent(kart.getAttribute('data-overview') || '');
  const yil = (kart.getAttribute('data-year') || '').slice(0, 4);
  const puan = kart.getAttribute('data-rating') || '';
  const backdrop = kart.getAttribute('data-backdrop') || '';

  const el = document.createElement('div');
  el.className = 'card-hover-video-preview' + (mobil ? ' is-mobile-sheet' : '');
  el.innerHTML = `
    <div class="card-preview-media">
      <span class="card-preview-badge">FRAGMAN</span>
      <button type="button" class="card-preview-close-btn" aria-label="Önizlemeyi kapat"><i data-lucide="x"></i></button>
      <div class="card-preview-cinematic-shade"></div>
    </div>
    <div class="card-preview-details">
      <div class="card-preview-copy">
        <div class="card-preview-title"></div>
        <div class="card-preview-meta">${yil ? `<span>${yil}</span>` : ''}<span>${tip === 'tv' ? 'Dizi' : 'Film'}</span>${puan ? `<span class="card-preview-match">★ ${puan}</span>` : ''}</div>
        <p class="card-preview-overview"></p>
      </div>
      <div class="card-preview-actions">
        <a class="card-preview-detail" href="#detail?type=${tip}&id=${id}"><i data-lucide="info"></i><span>Detay</span></a>
        <button type="button" class="card-preview-sound" aria-label="Sesi aç"><i data-lucide="volume-x"></i></button>
      </div>
    </div>`;
  el.querySelector('.card-preview-title').textContent = baslik;
  const ozetEl = el.querySelector('.card-preview-overview');
  if (ozet) ozetEl.textContent = ozet; else ozetEl.remove();
  const media = el.querySelector('.card-preview-media');
  if (backdrop) media.style.backgroundImage = `url('${getImageUrl(backdrop, TMDB_IMAGE_SIZES.BACKDROP_LARGE)}')`;

  const iframe = document.createElement('iframe');
  const anahtar = encodeURIComponent(trailer.key);
  iframe.src = `https://www.youtube.com/embed/${anahtar}?autoplay=1&mute=1&controls=0&loop=1&playlist=${anahtar}&playsinline=1&modestbranding=1&rel=0&disablekb=1&enablejsapi=1`;
  iframe.allow = 'autoplay; encrypted-media; picture-in-picture';
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  iframe.setAttribute('aria-hidden', 'true');
  iframe.tabIndex = -1;
  media.prepend(iframe);

  onizlemeGenelDinleyiciler();
  document.body.appendChild(el);
  renderIcons(el);
  aktifOnizleme = { el, kart, timer: null };
  kart.classList.add('preview-active');

  // Dokunmatik uzun-basış önizlemesi: 2,5 sn sonra kendisi kapanır.
  aktifOnizleme.timer = setTimeout(onizlemeKapat, ONIZLEME.mobilKapanmaMs);

  el.querySelector('.card-preview-close-btn').addEventListener('click', () => onizlemeKapat());
  el.querySelector('.card-preview-detail').addEventListener('click', () => onizlemeKapat());
  const sesBtn = el.querySelector('.card-preview-sound');
  let sesKapali = true;
  sesBtn.addEventListener('click', () => {
    sesKapali = !sesKapali;
    sesBtn.classList.toggle('is-on', !sesKapali);
    sesBtn.setAttribute('aria-label', sesKapali ? 'Sesi aç' : 'Sesi kapat');
    sesBtn.innerHTML = `<i data-lucide="${sesKapali ? 'volume-x' : 'volume-2'}"></i>`;
    renderIcons(sesBtn);
    try {
      iframe.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: sesKapali ? 'mute' : 'unMute', args: [] }), '*'
      );
    } catch (_) { /* ses açma desteklenmiyorsa önizleme sessiz kalmaya devam eder */ }
  });
}
