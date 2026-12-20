/* ==========================================================================
   CinePulse V4 — "Ne İzlesem?" Sinematik Afiş Ruleti
   Gerçek film/dizi afişlerinin akıp fiziksel ivmeyle yavaşlayarak kazanan
   içerikte durduğu pürüzsüz rulet seçicisi.
   ========================================================================== */

import '../../styles/lucky-wheel-3d.css';
import { renderIcons } from '../../services/kabuk/icons.js';
import { fetchDiscoverMedia, fetchTrending, getImageUrl, TMDB_IMAGE_SIZES } from '../../services/icerik/tmdbApi.js';
import { openPlayerModal } from '../player/openPlayer.js';

let activeCleanup = null;
const POOL_CACHE = new Map(); // key -> { ts, items }
const POOL_CACHE_TTL_MS = 10 * 60 * 1000;

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[c]);

const GENRE_OPTIONS = [
  { label: 'Karışık', id: null },
  { label: 'Aksiyon', movie: 28, tv: 10759 },
  { label: 'Bilim Kurgu', movie: 878, tv: 10765 },
  { label: 'Komedi', movie: 35, tv: 35 },
  { label: 'Gerilim', movie: 27, tv: 9648 },
  { label: 'Dram', movie: 18, tv: 18 },
  { label: 'Suç & Gizem', movie: 80, tv: 9648 },
  { label: 'Animasyon', movie: 16, tv: 16 },
  { label: 'Belgesel', movie: 99, tv: 99 },
];

const CARD_STEP = 156; // 142px kart + 14px gap

function playTickSound(ctxRef) {
  try {
    if (!ctxRef.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctxRef.ctx = new AC();
    }
    const ctx = ctxRef.ctx;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(760, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(260, ctx.currentTime + 0.028);
    gain.gain.setValueAtTime(0.055, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.03);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.032);
  } catch (_) {}
}

function normalizeResults(data) {
  const arr = Array.isArray(data) ? data : (Array.isArray(data?.results) ? data.results : []);
  return arr.filter((r) => r && r.id && (r.title || r.name) && (r.poster_path || r.backdrop_path));
}

function shuffle(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function closeRandomPickerModal() {
  if (typeof activeCleanup === 'function') {
    const fn = activeCleanup;
    activeCleanup = null;
    fn();
  }
}

export function openRandomPickerModal({ type = 'all' } = {}) {
  closeRandomPickerModal();

  let selectedType = type === 'tv' ? 'tv' : type === 'movie' ? 'movie' : 'all';
  let selectedGenreIndex = 0;
  let selectedMinRating = 7.0;
  let spinning = false;
  let rafId = 0;
  let destroyed = false;
  const audioRef = { ctx: null };

  const root = document.createElement('div');
  root.id = 'random-picker-modal-root';
  root.className = 'lw3d-backdrop';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.innerHTML = `
    <div class="lw3d-dialog">
      <div class="lw3d-bg-glow" id="lw3d-bg-glow"></div>
      <div class="lw3d-content">
        <div class="lw3d-head">
          <div class="lw3d-title-group">
            <h2>Ne İzlesem?</h2>
            <p>Filtreni seç, çevir — afiş akışı senin için seçsin.</p>
          </div>
          <button class="lw3d-close" id="btn-close-random-picker" title="Kapat" aria-label="Kapat">
            <i data-lucide="x" style="width:18px;height:18px"></i>
          </button>
        </div>

        <div class="lw3d-filters">
          <div class="lw3d-filter-top-grid">
            <div class="lw3d-filter-group">
              <span class="lw3d-filter-label">İçerik</span>
              <div class="lw3d-segmented" id="random-type-pills">
                <button class="lw3d-pill ${selectedType === 'all' ? 'is-active' : ''}" data-type="all">Tümü</button>
                <button class="lw3d-pill ${selectedType === 'movie' ? 'is-active' : ''}" data-type="movie">Film</button>
                <button class="lw3d-pill ${selectedType === 'tv' ? 'is-active' : ''}" data-type="tv">Dizi</button>
              </div>
            </div>
            <div class="lw3d-filter-group">
              <span class="lw3d-filter-label">Puan</span>
              <div class="lw3d-segmented" id="random-rating-pills">
                <button class="lw3d-pill" data-rating="0">Tümü</button>
                <button class="lw3d-pill is-active" data-rating="7.0">7.0+</button>
                <button class="lw3d-pill" data-rating="7.5">7.5+</button>
                <button class="lw3d-pill" data-rating="8.0">8.0+</button>
              </div>
            </div>
          </div>

          <div class="lw3d-filter-group lw3d-filter-genres">
            <span class="lw3d-filter-label">Tür</span>
            <div class="lw3d-pills lw3d-pills-scroll" id="random-genre-pills">
              ${GENRE_OPTIONS.map((g, idx) => `<button class="lw3d-pill ${idx === 0 ? 'is-active' : ''}" data-genre-idx="${idx}">${escapeHtml(g.label)}</button>`).join('')}
            </div>
          </div>
        </div>

        <div class="lw3d-reel-shell" id="lw3d-reel-shell">
          <div class="lw3d-center-marker"></div>
          <div class="lw3d-reel-track" id="lw3d-reel-track"></div>
        </div>

        <div class="lw3d-actions-bar">
          <button class="lw3d-spin-btn" id="btn-spin-wheel">Çevir</button>
        </div>

        <div class="lw3d-winner" id="lw3d-winner"></div>
      </div>
    </div>
  `;

  document.body.appendChild(root);
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  renderIcons(root);

  const reelShell = root.querySelector('#lw3d-reel-shell');
  const reelTrack = root.querySelector('#lw3d-reel-track');
  const spinBtn = root.querySelector('#btn-spin-wheel');
  const winnerEl = root.querySelector('#lw3d-winner');
  const bgGlow = root.querySelector('#lw3d-bg-glow');

  function renderReelCards(items) {
    reelTrack.innerHTML = items.map((it, i) => {
      const poster = getImageUrl(it.poster_path || it.backdrop_path, TMDB_IMAGE_SIZES.POSTER_SMALL);
      const t = it.title || it.name || '';
      return `
        <div class="lw3d-reel-card" data-reel-idx="${i}">
          <img src="${escapeHtml(poster)}" alt="${escapeHtml(t)}" loading="eager" decoding="async" fetchpriority="high" />
          <div class="lw3d-reel-card-cap">${escapeHtml(t)}</div>
        </div>
      `;
    }).join('');
  }

  async function fetchPool(targetType, { fast = false } = {}) {
    const genreObj = GENRE_OPTIONS[selectedGenreIndex] || GENRE_OPTIONS[0];
    const genreId = targetType === 'tv' ? genreObj.tv : genreObj.movie;
    const cacheKey = `${targetType}|${genreId || 'all'}|${selectedMinRating}`;
    const cached = POOL_CACHE.get(cacheKey);
    if (cached && (Date.now() - cached.ts) < POOL_CACHE_TTL_MS && cached.items.length >= 8) {
      return cached.items;
    }

    let items = [];
    if (fast && !genreId) {
      const tr = await fetchTrending(targetType, 'week').catch(() => []);
      items = normalizeResults(tr).filter((it) => !selectedMinRating || Number(it.vote_average || 0) >= selectedMinRating);
    }
    if (items.length < 10) {
      const page1 = fast ? 1 : (Math.floor(Math.random() * 3) + 1);
      const reqs = [
        fetchDiscoverMedia({ type: targetType, page: page1, genreId: genreId || null, minRating: selectedMinRating }).catch(() => []),
      ];
      if (!fast) {
        reqs.push(fetchDiscoverMedia({ type: targetType, page: page1 + 1, genreId: genreId || null, minRating: selectedMinRating }).catch(() => []));
      }
      const resArr = await Promise.all(reqs);
      for (const r of resArr) items.push(...normalizeResults(r));
    }
    if (!items.length && selectedMinRating > 0) {
      const fallback = await fetchDiscoverMedia({ type: targetType, page: 1, genreId: genreId || null, minRating: 0 }).catch(() => []);
      items = normalizeResults(fallback);
    }
    const seen = new Set();
    const deduped = items.filter((it) => {
      if (seen.has(it.id)) return false;
      seen.add(it.id);
      return true;
    });
    if (deduped.length) {
      POOL_CACHE.set(cacheKey, { ts: Date.now(), items: deduped });
    }
    return deduped;
  }

  // Açılışta anında gerçek afişlerle şeridi doldur (önce önbellek/trend 1 istek)
  (async () => {
    try {
      const initType = selectedType === 'all' ? 'movie' : selectedType;
      const preview = await fetchPool(initType, { fast: true });
      if (!destroyed && preview.length && !spinning) {
        renderReelCards(shuffle(preview).slice(0, 14));
        reelTrack.style.transform = 'translate3d(0px, 0, 0)';
      }
      // Arka planda diğer türü de ısıt ki Çevir 0ms başlasın
      if (!destroyed && selectedType === 'all') {
        fetchPool('tv', { fast: true }).catch(() => {});
      }
    } catch (_) {}
  })();

  function showWinner(item, mediaType) {
    const title = item.title || item.name || 'Öneri';
    const year = String(item.release_date || item.first_air_date || '').slice(0, 4);
    const rating = item.vote_average ? Number(item.vote_average).toFixed(1) : '7.5';
    const poster = getImageUrl(item.poster_path || item.backdrop_path, TMDB_IMAGE_SIZES.POSTER_MEDIUM);
    const backdrop = item.backdrop_path ? getImageUrl(item.backdrop_path, TMDB_IMAGE_SIZES.BACKDROP_LARGE) : poster;

    if (backdrop) {
      bgGlow.style.backgroundImage = `url('${backdrop}')`;
      bgGlow.classList.add('is-active');
    }

    winnerEl.innerHTML = `
      <img src="${escapeHtml(poster)}" alt="${escapeHtml(title)}">
      <div class="lw3d-winner-info">
        <h3>${escapeHtml(title)}</h3>
        <div class="lw3d-winner-meta">${mediaType === 'tv' ? 'Dizi' : 'Film'}${year ? ` · ${escapeHtml(year)}` : ''} · ★ ${escapeHtml(rating)}</div>
        ${item.overview ? `<p class="lw3d-winner-overview">${escapeHtml(item.overview)}</p>` : ''}
        <div class="lw3d-winner-actions">
          <button class="lw3d-play-btn" id="lw3d-play">▶ Hemen İzle</button>
          <button class="lw3d-detail-btn" id="lw3d-detail">Detaya Git</button>
        </div>
      </div>
    `;
    winnerEl.classList.add('is-visible');

    winnerEl.querySelector('#lw3d-play').onclick = () => {
      closeRandomPickerModal();
      openPlayerModal({
        type: mediaType,
        tmdbId: String(item.id),
        title,
        originalTitle: item.original_title || item.original_name || title,
        year,
        season: 1,
        episode: 1,
        posterPath: item.poster_path || '',
        backdropPath: item.backdrop_path || '',
      });
    };
    winnerEl.querySelector('#lw3d-detail').onclick = () => {
      closeRandomPickerModal();
      window.location.hash = `#detail?type=${mediaType}&id=${item.id}`;
    };
  }

  async function spinWheel() {
    if (spinning) return;
    spinning = true;
    spinBtn.disabled = true;
    spinBtn.textContent = 'Afişler hazırlanıyor...';
    winnerEl.classList.remove('is-visible');
    reelShell.classList.remove('has-winner');

    try {
      const targetType = selectedType === 'all' ? (Math.random() < 0.5 ? 'movie' : 'tv') : selectedType;
      const pool = await fetchPool(targetType);
      if (destroyed) return;
      if (!pool.length) {
        spinBtn.textContent = 'Sonuç bulunamadı, tekrar dene';
        return;
      }

      const shuffled = shuffle(pool);
      const reelLength = 42;
      const winnerIdx = 34; // 34. kartta tam ortada duracak
      const strip = Array.from({ length: reelLength }, (_, i) => shuffled[i % shuffled.length]);
      const picked = strip[winnerIdx];

      renderReelCards(strip);
      reelTrack.style.transform = 'translate3d(0px, 0, 0)';

      // Hedef X: winnerIdx kartının tam ortası reelShell'in tam ortasına gelsin
      const shellW = reelShell.clientWidth || 860;
      const cardCenterX = 14 + winnerIdx * CARD_STEP + 71;
      const jitter = (Math.random() - 0.5) * 44; // kart içi doğal hafif sapma
      const targetX = Math.max(0, cardCenterX - shellW / 2 + jitter);

      spinBtn.textContent = 'Seçiliyor...';
      const durationMs = 3800;
      const startTs = performance.now();
      let lastTickIdx = -1;

      await new Promise((resolve) => {
        const step = (now) => {
          if (destroyed) { resolve(); return; }
          const t = Math.min(1, (now - startTs) / durationMs);
          // Smooth quartic ease-out (hızlı kalkış → gerilimli yumuşak duruş)
          const eased = 1 - Math.pow(1 - t, 4);
          const curX = targetX * eased;
          reelTrack.style.transform = `translate3d(${-curX.toFixed(1)}px, 0, 0)`;

          const curIdx = Math.floor((curX + shellW / 2) / CARD_STEP);
          if (curIdx !== lastTickIdx) {
            lastTickIdx = curIdx;
            playTickSound(audioRef);
          }

          if (t < 1) {
            rafId = requestAnimationFrame(step);
          } else {
            resolve();
          }
        };
        rafId = requestAnimationFrame(step);
      });

      if (destroyed) return;
      reelShell.classList.add('has-winner');
      const winCard = reelTrack.querySelector(`[data-reel-idx="${winnerIdx}"]`);
      if (winCard) winCard.classList.add('is-picked');
      showWinner(picked, targetType);
    } catch (_) {
      spinBtn.textContent = 'Tekrar Dene';
    } finally {
      spinning = false;
      spinBtn.disabled = false;
      spinBtn.textContent = 'Tekrar Çevir';
    }
  }

  root.addEventListener('click', (e) => {
    if (e.target === root || e.target.closest('#btn-close-random-picker')) {
      closeRandomPickerModal();
      return;
    }
    const typeBtn = e.target.closest('[data-type]');
    if (typeBtn) {
      selectedType = typeBtn.dataset.type;
      root.querySelectorAll('#random-type-pills .lw3d-pill').forEach((b) => b.classList.toggle('is-active', b === typeBtn));
      return;
    }
    const ratBtn = e.target.closest('[data-rating]');
    if (ratBtn) {
      selectedMinRating = Number(ratBtn.dataset.rating) || 0;
      root.querySelectorAll('#random-rating-pills .lw3d-pill').forEach((b) => b.classList.toggle('is-active', b === ratBtn));
      return;
    }
    const genBtn = e.target.closest('[data-genre-idx]');
    if (genBtn) {
      selectedGenreIndex = Number(genBtn.dataset.genreIdx) || 0;
      root.querySelectorAll('#random-genre-pills .lw3d-pill').forEach((b) => b.classList.toggle('is-active', b === genBtn));
    }
  });

  spinBtn.onclick = spinWheel;

  const onKey = (e) => {
    if (e.key === 'Escape') closeRandomPickerModal();
  };
  window.addEventListener('keydown', onKey);

  activeCleanup = () => {
    destroyed = true;
    if (rafId) cancelAnimationFrame(rafId);
    if (audioRef.ctx) { try { audioRef.ctx.close(); } catch (_) {} }
    window.removeEventListener('keydown', onKey);
    document.body.style.overflow = prevOverflow;
    root.remove();
  };
}
