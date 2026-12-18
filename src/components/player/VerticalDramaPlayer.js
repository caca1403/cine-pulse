/* ==========================================================================
   CinePulse V4 — Shortizle Tarzi 9:16 Dikey Kisa Dizi Oynaticisi
   --------------------------------------------------------------------------
   Mevcut Dora / Rhea / Nova / Vega kisa dizi kaynaklarini hic bozmadan
   (getStreamingServersProgressive uzerinden) dikey 9:16 tam ekran,
   yukari/asagi kaydirmali bolum gecisli Shortizle deneyimi sunar.
   ========================================================================== */

import '../../styles/vertical-drama.css';
import Hls from 'hls.js';
import { getStreamingServersProgressive } from '../../services/kaynak/providerAggregator.js';
import { getAnonymousSourceLabel } from '../../services/kaynak/sourceLabels.js';
import { oynatmaAdresi } from '../../providers/vekil.js';
import { saveWatchProgress } from '../../services/altyapi/storage.js';
import { apiUrl } from '../../services/altyapi/apiOrigin.js';

let activeCleanup = null;

function esc(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
}

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function resolvePlayableUrl(stream) {
  const raw = String(stream?.streamUrl || stream?.url || '').trim();
  if (!raw) return '';
  if (raw.startsWith('/api/')) {
    try { return apiUrl(raw); } catch (_) { return raw; }
  }
  if (
    !stream?.koprulendi
    && stream?.headers
    && typeof stream.headers === 'object'
    && Object.keys(stream.headers).length > 0
    && !/\/api\/hls_proxy|127\.0\.0\.1|localhost/i.test(raw)
  ) {
    try {
      const wrapped = oynatmaAdresi(raw, stream.headers);
      if (wrapped && wrapped.startsWith('/api/')) {
        try { return apiUrl(wrapped); } catch (_) { return wrapped; }
      }
      if (wrapped) return wrapped;
    } catch (_) {}
  }
  return raw;
}

function resolveSubtitleUrl(sub) {
  const raw = String(sub?.src || sub?.url || '').trim();
  if (!raw) return '';
  if (raw.startsWith('/api/')) {
    try { return apiUrl(raw); } catch (_) { return raw; }
  }
  if (/^https?:\/\//i.test(raw) && ((sub?.headers && Object.keys(sub.headers).length) || /\.srt(?:\?|#|$)/i.test(raw))) {
    try { return apiUrl(`/api/subtitles?url=${encodeURIComponent(raw)}`); } catch (_) { return raw; }
  }
  return raw;
}

export function closeVerticalDramaPlayer() {
  if (typeof activeCleanup === 'function') {
    const fn = activeCleanup;
    activeCleanup = null;
    fn();
  }
}

export async function openVerticalDramaPlayer(opts = {}) {
  closeVerticalDramaPlayer();

  const tmdbId = String(opts.tmdbId || '');
  const seriesTitle = String(opts.seriesTitle || opts.title || 'Kısa Dizi');
  const posterPath = String(opts.posterPath || opts.backdropPath || '');
  const episodes = Array.isArray(opts.shortDramaEpisodes) && opts.shortDramaEpisodes.length
    ? opts.shortDramaEpisodes
    : Array.from({ length: Math.max(1, Number(opts.maxEpisodes) || 1) }, (_, i) => ({
        season: Number(opts.season) || 1,
        episode: i + 1,
      }));

  let currentSeason = Number(opts.season) || episodes[0]?.season || 1;
  let currentEpisode = Number(opts.episode) || episodes[0]?.episode || 1;
  let currentCategory = 'dubbed';
  let currentStreams = { dubbed: [], subtitled: [] };
  let currentSourceIdx = 0;
  let currentSpeedIdx = 0;
  const speeds = [1, 1.25, 1.5, 2];
  let hlsInstance = null;
  let abortCtrl = null;
  let stallTimer = null;
  let currentVideoErrorHandler = null;
  let playAttemptId = 0;
  const prewarmedKeys = new Set();
  let wheelLockUntil = 0;
  let touchStartY = 0;
  let initialResumeSec = Number(opts.currentTime) || 0;

  const root = document.createElement('div');
  root.className = 'vd-overlay';
  root.innerHTML = `
    <div class="vd-backdrop" style="background-image:url('${esc(posterPath)}')"></div>
    <div class="vd-stage">
      <video class="vd-video" playsinline webkit-playsinline autoplay></video>
      <div class="vd-gradient-top"></div>
      <div class="vd-gradient-bottom"></div>

      <div class="vd-topbar">
        <button class="vd-btn-circle" data-act="close" title="Kapat" aria-label="Kapat">✕</button>
        <div class="vd-lang-pills">
          <button class="vd-lang-pill is-active" data-lang="dubbed">Dublaj</button>
          <button class="vd-lang-pill" data-lang="subtitled">Altyazı</button>
        </div>
      </div>

      <div class="vd-center-state" data-role="center">
        <div class="vd-spinner"></div>
        <div class="vd-status-text">Bölüm yükleniyor...</div>
      </div>

      <div class="vd-rail">
        <button class="vd-rail-item" data-act="prev" title="Önceki Bölüm">
          <span class="vd-rail-icon">▲</span>
          <span class="vd-rail-label">Önceki</span>
        </button>
        <button class="vd-rail-item" data-act="next" title="Sonraki Bölüm">
          <span class="vd-rail-icon">▼</span>
          <span class="vd-rail-label">Sonraki</span>
        </button>
        <button class="vd-rail-item" data-act="episodes" title="Bölümler">
          <span class="vd-rail-icon" data-role="epCount">${episodes.length}</span>
          <span class="vd-rail-label">Bölümler</span>
        </button>
        <button class="vd-rail-item" data-act="source" title="Kaynak Değiştir">
          <span class="vd-rail-icon" data-role="srcBadge">HD</span>
          <span class="vd-rail-label">Kaynak</span>
        </button>
        <button class="vd-rail-item" data-act="speed" title="Oynatma Hızı">
          <span class="vd-rail-icon" data-role="speedBadge">1x</span>
          <span class="vd-rail-label">Hız</span>
        </button>
        <button class="vd-rail-item" data-act="mute" title="Ses">
          <span class="vd-rail-icon" data-role="muteBadge">🔊</span>
          <span class="vd-rail-label">Ses</span>
        </button>
      </div>

      <div class="vd-bottom">
        <span class="vd-ep-badge" data-role="epBadge">Bölüm ${currentEpisode} / ${episodes.length}</span>
        <h2 class="vd-title">${esc(seriesTitle)}</h2>
        <div class="vd-meta-line" data-role="metaLine">Yukarı kaydırarak sonraki bölüme geç</div>
      </div>

      <div class="vd-progress-wrap">
        <span class="vd-time" data-role="curTime">0:00</span>
        <div class="vd-scrub" data-role="scrub">
          <div class="vd-scrub-track"><div class="vd-scrub-fill" data-role="scrubFill"></div></div>
        </div>
        <span class="vd-time" data-role="durTime">0:00</span>
      </div>

      <div class="vd-drawer" data-role="drawer">
        <div class="vd-drawer-head">
          <span class="vd-drawer-title">${esc(seriesTitle)} · ${episodes.length} Bölüm</span>
          <button class="vd-btn-circle" data-act="closeDrawer" style="width:32px;height:32px">✕</button>
        </div>
        <div class="vd-ep-grid" data-role="epGrid"></div>
      </div>
    </div>
  `;

  document.body.appendChild(root);
  const prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';

  const stage = root.querySelector('.vd-stage');
  const video = root.querySelector('.vd-video');
  const centerEl = root.querySelector('[data-role="center"]');
  const epBadge = root.querySelector('[data-role="epBadge"]');
  const metaLine = root.querySelector('[data-role="metaLine"]');
  const srcBadge = root.querySelector('[data-role="srcBadge"]');
  const speedBadge = root.querySelector('[data-role="speedBadge"]');
  const muteBadge = root.querySelector('[data-role="muteBadge"]');
  const curTimeEl = root.querySelector('[data-role="curTime"]');
  const durTimeEl = root.querySelector('[data-role="durTime"]');
  const scrubEl = root.querySelector('[data-role="scrub"]');
  const scrubFill = root.querySelector('[data-role="scrubFill"]');
  const drawer = root.querySelector('[data-role="drawer"]');
  const epGrid = root.querySelector('[data-role="epGrid"]');

  function setCenter(mode, text = '') {
    if (mode === 'loading') {
      centerEl.innerHTML = `<div class="vd-spinner"></div><div class="vd-status-text">${esc(text || 'Yükleniyor...')}</div>`;
      centerEl.style.display = 'flex';
    } else if (mode === 'paused') {
      centerEl.innerHTML = `<div class="vd-pause-badge">▶</div>`;
      centerEl.style.display = 'flex';
    } else if (mode === 'error') {
      centerEl.innerHTML = `<div class="vd-status-text">${esc(text || 'Akış açılamadı')}</div>`;
      centerEl.style.display = 'flex';
    } else {
      centerEl.style.display = 'none';
    }
  }

  function clearStallWatchdog() {
    if (stallTimer) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
    if (currentVideoErrorHandler) {
      video.removeEventListener('error', currentVideoErrorHandler);
      currentVideoErrorHandler = null;
    }
  }

  function clearSubtitleTracks() {
    video.querySelectorAll('track').forEach((tr) => tr.remove());
    for (const tt of Array.from(video.textTracks || [])) {
      try { tt.mode = 'disabled'; } catch (_) {}
    }
  }

  function syncSubtitleTracks() {
    const enable = currentCategory === 'subtitled';
    const tracks = Array.from(video.textTracks || []);
    tracks.forEach((tt, i) => {
      try { tt.mode = (enable && i === 0) ? 'showing' : 'disabled'; } catch (_) {}
    });
  }

  function applySubtitleTracks(subtitles) {
    clearSubtitleTracks();
    const list = Array.isArray(subtitles) ? subtitles : [];
    for (let i = 0; i < list.length; i++) {
      const sub = list[i];
      const src = resolveSubtitleUrl(sub);
      if (!src) continue;
      const track = document.createElement('track');
      track.kind = 'subtitles';
      track.label = String(sub?.label || 'Türkçe');
      track.srclang = String(sub?.lang || sub?.language || 'tr');
      track.src = src;
      if (currentCategory === 'subtitled' && i === 0) track.default = true;
      video.appendChild(track);
    }
    syncSubtitleTracks();
  }

  function destroyHls() {
    clearStallWatchdog();
    if (hlsInstance) {
      try { hlsInstance.destroy(); } catch (_) {}
      hlsInstance = null;
    }
  }

  function renderEpisodeGrid() {
    epGrid.innerHTML = episodes.map((ep) => {
      const active = ep.season === currentSeason && ep.episode === currentEpisode;
      return `<button class="vd-ep-cell ${active ? 'is-current' : ''}" data-s="${ep.season}" data-e="${ep.episode}">${ep.episode}</button>`;
    }).join('');
  }

  function updateLangPills() {
    root.querySelectorAll('.vd-lang-pill').forEach((btn) => {
      const lang = btn.dataset.lang;
      const count = (currentStreams[lang] || []).length;
      btn.classList.toggle('is-active', lang === currentCategory);
      btn.textContent = `${lang === 'dubbed' ? 'Dublaj' : 'Altyazı'}${count ? ` (${count})` : ''}`;
    });
  }

  function playStreamAt(idx) {
    const list = currentStreams[currentCategory] || [];
    if (!list.length) {
      setCenter('error', 'Bu bölüm için kaynak bulunamadı');
      return;
    }
    currentSourceIdx = ((idx % list.length) + list.length) % list.length;
    const st = list[currentSourceIdx];
    const url = resolvePlayableUrl(st);
    if (!url) return;

    playAttemptId += 1;
    const attemptId = playAttemptId;
    let failed = false;

    destroyHls();
    applySubtitleTracks(st?.subtitles);

    const sourceLabel = getAnonymousSourceLabel(st, list);
    setCenter('loading', `${sourceLabel} bağlanıyor...`);
    srcBadge.textContent = `${currentSourceIdx + 1}/${list.length}`;
    metaLine.textContent = `${sourceLabel} · Yukarı kaydır: Sonraki bölüm`;

    const tryNextOnFail = () => {
      if (failed || attemptId !== playAttemptId) return;
      failed = true;
      clearStallWatchdog();
      if (currentSourceIdx + 1 < list.length) {
        playStreamAt(currentSourceIdx + 1);
      } else {
        setCenter('error', 'Kaynak yanıt vermedi, diğer dil/bölümü dene');
      }
    };

    currentVideoErrorHandler = () => tryNextOnFail();
    video.addEventListener('error', currentVideoErrorHandler, { once: true });
    stallTimer = setTimeout(() => {
      stallTimer = null;
      if (attemptId === playAttemptId && video.readyState < 2) {
        tryNextOnFail();
      }
    }, 7000);

    const rawTarget = String(st?.rawStreamUrl || st?.streamUrl || st?.url || '').trim();
    const isHls = st.isHls === true || st.format === 'm3u8' || (st.isHls !== false && !/\.mp4(?:$|\?)/i.test(rawTarget) && (/\.m3u8|hls_proxy|\/api\/v2\/media\/|mpegurl/i.test(url) || /\.m3u8|\/api\/v2\/media\//i.test(rawTarget)));
    if (isHls && Hls.isSupported()) {
      hlsInstance = new Hls({ enableWorker: true, lowLatencyMode: false, startLevel: -1, maxBufferLength: 20 });
      hlsInstance.loadSource(url);
      hlsInstance.attachMedia(video);
      hlsInstance.on(Hls.Events.MANIFEST_PARSED, () => {
        if (attemptId !== playAttemptId) return;
        if (initialResumeSec > 3) {
          try { video.currentTime = initialResumeSec; } catch (_) {}
          initialResumeSec = 0;
        }
        video.playbackRate = speeds[currentSpeedIdx];
        syncSubtitleTracks();
        video.play().catch(() => {});
      });
      hlsInstance.on(Hls.Events.ERROR, (_ev, data) => {
        if (data?.fatal) tryNextOnFail();
      });
    } else {
      video.src = url;
      video.playbackRate = speeds[currentSpeedIdx];
      syncSubtitleTracks();
      video.play().catch(() => {});
    }
  }

  async function loadEpisode(season, episode) {
    if (abortCtrl) { try { abortCtrl.abort(); } catch (_) {} }
    abortCtrl = new AbortController();
    playAttemptId += 1;
    destroyHls();
    clearSubtitleTracks();
    video.removeAttribute('src');
    video.load();

    currentSeason = season;
    currentEpisode = episode;
    currentStreams = { dubbed: [], subtitled: [] };
    currentSourceIdx = 0;
    epBadge.textContent = `Bölüm ${currentEpisode} / ${episodes.length}`;
    renderEpisodeGrid();
    updateLangPills();
    setCenter('loading', `Bölüm ${currentEpisode} kaynakları taranıyor...`);

    let started = false;
    try {
      await getStreamingServersProgressive({
        tmdbId,
        type: 'tv',
        title: seriesTitle,
        originalTitle: seriesTitle,
        season: currentSeason,
        episode: currentEpisode,
        signal: abortCtrl.signal,
        onUpdate: (payload) => {
          if (abortCtrl.signal.aborted) return;
          currentStreams = {
            dubbed: Array.isArray(payload?.dubbed) ? payload.dubbed : [],
            subtitled: Array.isArray(payload?.subtitled) ? payload.subtitled : [],
          };
          if (!currentStreams[currentCategory].length) {
            const alt = currentCategory === 'dubbed' ? 'subtitled' : 'dubbed';
            if (currentStreams[alt].length) currentCategory = alt;
          }
          updateLangPills();
          if (!started && currentStreams[currentCategory].length) {
            started = true;
            playStreamAt(0);
          }
        },
      });
      if (!started && !abortCtrl.signal.aborted) {
        if (currentStreams[currentCategory].length) {
          playStreamAt(0);
        } else {
          setCenter('error', `Bölüm ${currentEpisode} için kaynak bulunamadı`);
        }
      }
    } catch (_) {
      if (!abortCtrl.signal.aborted) setCenter('error', 'Kaynak taraması başarısız');
    }
  }

  function stepEpisode(delta) {
    const curIdx = episodes.findIndex((e) => e.season === currentSeason && e.episode === currentEpisode);
    const nextIdx = curIdx + delta;
    if (nextIdx >= 0 && nextIdx < episodes.length) {
      loadEpisode(episodes[nextIdx].season, episodes[nextIdx].episode);
    }
  }

  // Video events
  video.addEventListener('playing', () => {
    if (stallTimer) {
      clearTimeout(stallTimer);
      stallTimer = null;
    }
    setCenter('hidden');
    syncSubtitleTracks();
    const curIdx = episodes.findIndex((e) => e.season === currentSeason && e.episode === currentEpisode);
    const nextEp = curIdx >= 0 && curIdx + 1 < episodes.length ? episodes[curIdx + 1] : null;
    const nextSeason = nextEp ? nextEp.season : currentSeason;
    const nextEpisode = nextEp ? nextEp.episode : (currentEpisode + 1 <= episodes.length ? currentEpisode + 1 : 0);
    if (nextEpisode > 0) {
      const pwKey = `${tmdbId}|s${nextSeason}e${nextEpisode}`;
      if (!prewarmedKeys.has(pwKey)) {
        prewarmedKeys.add(pwKey);
        try {
          getStreamingServersProgressive({
            tmdbId,
            type: 'tv',
            title: seriesTitle,
            originalTitle: seriesTitle,
            season: nextSeason,
            episode: nextEpisode,
            isPrewarm: true,
            onUpdate: () => {},
          }).catch(() => {});
        } catch (_) {}
      }
    }
  });
  video.addEventListener('waiting', () => setCenter('loading', 'Tamponlanıyor...'));
  video.addEventListener('pause', () => {
    if (!video.ended && video.readyState >= 2) setCenter('paused');
  });
  video.addEventListener('timeupdate', () => {
    const dur = Number(video.duration) || 0;
    const cur = Number(video.currentTime) || 0;
    curTimeEl.textContent = fmtTime(cur);
    durTimeEl.textContent = fmtTime(dur);
    if (dur > 0) scrubFill.style.width = `${Math.min(100, (cur / dur) * 100)}%`;
    if (cur > 5 && Math.floor(cur) % 5 === 0) {
      try {
        saveWatchProgress({
          id: tmdbId,
          type: 'tv',
          title: seriesTitle,
          poster_path: posterPath,
          season: currentSeason,
          episode: currentEpisode,
          currentTime: cur,
          duration: dur,
        });
      } catch (_) {}
    }
  });
  video.addEventListener('ended', () => stepEpisode(1));
  video.addEventListener('click', () => {
    if (drawer.classList.contains('is-open')) {
      drawer.classList.remove('is-open');
      return;
    }
    if (video.paused) video.play().catch(() => {});
    else video.pause();
  });

  scrubEl.addEventListener('click', (e) => {
    const rect = scrubEl.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    if (Number.isFinite(video.duration) && video.duration > 0) {
      video.currentTime = ratio * video.duration;
    }
  });

  // Touch swipe & wheel episode switch (Shortizle / TikTok)
  stage.addEventListener('touchstart', (e) => {
    touchStartY = e.touches?.[0]?.clientY || 0;
  }, { passive: true });
  stage.addEventListener('touchend', (e) => {
    if (drawer.classList.contains('is-open')) return;
    const endY = e.changedTouches?.[0]?.clientY || 0;
    const diff = touchStartY - endY;
    if (Math.abs(diff) > 65) stepEpisode(diff > 0 ? 1 : -1);
  }, { passive: true });

  const onWheel = (e) => {
    if (drawer.classList.contains('is-open')) return;
    const now = Date.now();
    if (now < wheelLockUntil) return;
    if (Math.abs(e.deltaY) > 40) {
      wheelLockUntil = now + 700;
      stepEpisode(e.deltaY > 0 ? 1 : -1);
    }
  };
  stage.addEventListener('wheel', onWheel, { passive: true });

  const onKeyDown = (e) => {
    if (e.key === 'Escape') closeVerticalDramaPlayer();
    else if (e.key === 'ArrowDown') { e.preventDefault(); stepEpisode(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); stepEpisode(-1); }
    else if (e.key === ' ') {
      e.preventDefault();
      if (video.paused) video.play().catch(() => {});
      else video.pause();
    }
  };
  window.addEventListener('keydown', onKeyDown);

  root.addEventListener('click', (e) => {
    const langBtn = e.target.closest('[data-lang]');
    if (langBtn) {
      currentCategory = langBtn.dataset.lang;
      updateLangPills();
      playStreamAt(0);
      return;
    }
    const epBtn = e.target.closest('.vd-ep-cell');
    if (epBtn) {
      drawer.classList.remove('is-open');
      loadEpisode(Number(epBtn.dataset.s), Number(epBtn.dataset.e));
      return;
    }
    const actBtn = e.target.closest('[data-act]');
    if (!actBtn) return;
    const act = actBtn.dataset.act;
    if (act === 'close') closeVerticalDramaPlayer();
    else if (act === 'prev') stepEpisode(-1);
    else if (act === 'next') stepEpisode(1);
    else if (act === 'episodes') drawer.classList.toggle('is-open');
    else if (act === 'closeDrawer') drawer.classList.remove('is-open');
    else if (act === 'source') playStreamAt(currentSourceIdx + 1);
    else if (act === 'speed') {
      currentSpeedIdx = (currentSpeedIdx + 1) % speeds.length;
      video.playbackRate = speeds[currentSpeedIdx];
      speedBadge.textContent = `${speeds[currentSpeedIdx]}x`;
    } else if (act === 'mute') {
      video.muted = !video.muted;
      muteBadge.textContent = video.muted ? '🔇' : '🔊';
    }
  });

  activeCleanup = () => {
    playAttemptId += 1;
    if (abortCtrl) { try { abortCtrl.abort(); } catch (_) {} }
    destroyHls();
    clearSubtitleTracks();
    window.removeEventListener('keydown', onKeyDown);
    document.body.style.overflow = prevOverflow;
    root.remove();
  };

  loadEpisode(currentSeason, currentEpisode);
}
