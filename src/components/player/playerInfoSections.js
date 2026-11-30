/**
 * Oynatıcı alt/yan bilgi panelleri: kadro, benzer yapımlar, sıradaki bölümler
 * kenar çubuğu, bölüm özeti çevirisi ve önceki bölüm recap kartı.
 */
import { translateToTurkish, fetchEpisodeDetails } from '../../services/icerik/tmdbApi.js';
import { recapKararVer, recapGorulduMu, recapGorulduIsaretle } from '../../services/icerik/recapKarti.js';

export function createPlayerInfoRenderer(ctx) {
  function ytThumb(url, title) {
    if (url) return `<img src="${url}" alt="${(title || '').replace(/"/g, '')}" loading="lazy" />`;
    const initial = String(title || '?').trim().charAt(0).toUpperCase() || '?';
    return `<span class="yt-thumb-fallback">${initial}</span>`;
  }

  async function renderYtSidebar() {
    const upnextEl = document.getElementById('yt-upnext-list');
    if (!upnextEl) return;

    let episodesHtml = '';
    if (ctx.isSeries) {
      const listSeason = ctx.getDrawerSeason() || ctx.getCurrentSeason();
      let eps = ctx.drawerEpisodesCache.get(listSeason) || [];
      if (!eps.length && ctx.tmdbId && !ctx.isOfflinePlayback) {
        eps = await ctx.fetchSeasonEpisodes(listSeason);
        if (ctx.isClosed()) return;
      }
      const count = ctx.getSeasonEpisodeCount(listSeason)
        || eps.length
        || (listSeason === ctx.getCurrentSeason() ? ctx.getCurrentMaxEpisodes() : 0)
        || 0;
      const total = eps.length || count;
      if (total > 0) {
        const rows = [];
        const limit = Math.min(total, 30);
        const curSeason = ctx.getCurrentSeason();
        const curEpisode = ctx.getCurrentEpisode();
        const backdropPath = ctx.getBackdropPath();
        for (let n = 1; n <= limit; n++) {
          const ep = eps.find((e) => e.episode_number === n);
          const isCurrent = listSeason === curSeason && n === curEpisode;
          const still = ep?.still_path
            ? `https://image.tmdb.org/t/p/w342${ep.still_path}`
            : (backdropPath ? (backdropPath.startsWith('http') ? backdropPath : `https://image.tmdb.org/t/p/w342${backdropPath}`) : '');
          const epTitle = ep?.name ? `${n}. Bölüm · ${ep.name}` : `${n}. Bölüm`;
          const meta = `Sezon ${listSeason} · Bölüm ${n}${ep?.air_date ? ` · ${String(ep.air_date).substring(0, 4)}` : ''}`;
          rows.push(`
            <button type="button" class="yt-card ${isCurrent ? 'is-current' : ''}" data-yt-season="${listSeason}" data-yt-episode="${n}">
              <span class="yt-thumb">${ytThumb(still, epTitle)}${isCurrent ? '<b class="yt-now">OYNATILIYOR</b>' : ''}</span>
              <span class="yt-meta"><strong>${epTitle}</strong><small>${ctx.cleanSeriesName}</small><small>${meta}</small></span>
            </button>`);
        }
        episodesHtml = `<p class="yt-section-title">Sıradaki Bölümler · S${listSeason}</p><div class="yt-rows" data-yt-group="episodes">${rows.join('')}</div>`;
      }
    }

    upnextEl.innerHTML = episodesHtml;
    upnextEl.querySelectorAll('[data-yt-season]').forEach((btn) => {
      btn.onclick = (e) => {
        e.preventDefault();
        const s = Number(btn.getAttribute('data-yt-season')) || ctx.getCurrentSeason();
        const ep = Number(btn.getAttribute('data-yt-episode')) || 1;
        if (s === ctx.getCurrentSeason() && ep === ctx.getCurrentEpisode()) return;
        ctx.switchEpisodeInPlayer(s, ep);
      };
    });
  }

  function renderCastHTML(castList) {
    if (!castList || !castList.length) return '';
    return castList.map((actor) => {
      const profileImg = actor.profile_path
        ? `https://image.tmdb.org/t/p/w185${actor.profile_path}`
        : 'https://image.tmdb.org/t/p/w185/null';
      return `
        <div class="player-movie-cast-chip" title="${actor.name} (${actor.character || ''})">
          <img src="${profileImg}" alt="${actor.name}" class="player-cast-avatar" onerror="this.onerror=null; this.style.display='none';" />
          <div class="player-cast-meta">
            <span class="player-cast-name">${actor.name}</span>
            ${actor.character ? `<span class="player-cast-role">${actor.character}</span>` : ''}
          </div>
        </div>
      `;
    }).join('');
  }

  function renderSeriesSimilarSection() {
    const similarContainer = document.getElementById('dizisol-similar-section');
    if (!similarContainer) return;

    const s = ctx.getSeriesData();
    const movieSimilar = ctx.getMovieSimilar();
    const castHTML = renderCastHTML(s.seriesCast);

    const similarHTML = (movieSimilar && movieSimilar.length > 0)
      ? movieSimilar.map((sim) => {
          const poster = sim.poster_path ? `https://image.tmdb.org/t/p/w342${sim.poster_path}` : '';
          const rating = sim.vote_average ? sim.vote_average.toFixed(1) : '';
          const year = (sim.first_air_date || sim.release_date || '').substring(0, 4);
          const title = sim.name || sim.title || '';
          return `
            <div class="player-sim-card" data-sim-id="${sim.id}" data-sim-type="tv" data-sim-title="${title}" title="${title} • İncele / İzle">
              <div class="player-sim-poster-box">
                ${poster ? `<img src="${poster}" alt="${title}" class="player-sim-poster" loading="lazy" />` : ''}
                <div class="player-sim-play-hover">
                  <i data-lucide="play" style="width:24px;height:24px;fill:#dfff76;color:#dfff76;"></i>
                </div>
                ${rating ? `<span class="player-sim-badge">★ ${rating}</span>` : ''}
              </div>
              <div class="player-sim-info">
                <span class="player-sim-title">${title}</span>
                ${year ? `<span class="player-sim-year">${year}</span>` : ''}
              </div>
            </div>
          `;
        }).join('')
      : '';

    if (!castHTML && !similarHTML && !s.seriesFirstAirYear && !s.seriesVoteAverage) {
      similarContainer.innerHTML = '';
      return;
    }

    similarContainer.innerHTML = `
      <div class="player-movie-meta-bar">
        ${s.seriesCreators ? `
          <div class="player-movie-director-tag">
            <span class="meta-tag-label">YARATICI:</span>
            <span class="meta-tag-val">${s.seriesCreators}</span>
          </div>
        ` : ''}
        ${s.seriesFirstAirYear ? `
          <div class="player-movie-pill">
            <i data-lucide="calendar" style="width:13px;height:13px;color:#60a5fa"></i>
            <span>${s.seriesFirstAirYear}</span>
          </div>
        ` : ''}
        ${s.seriesVoteAverage > 0 ? `
          <div class="player-movie-pill highlight">
            <i data-lucide="star" style="width:13px;height:13px;color:#cbe768;fill:#cbe768"></i>
            <span>${s.seriesVoteAverage} / 10</span>
          </div>
        ` : ''}
        ${s.seriesSeasonCount > 0 ? `
          <div class="player-movie-pill">
            <i data-lucide="layers" style="width:13px;height:13px;color:#dfff76"></i>
            <span>${s.seriesSeasonCount} Sezon</span>
          </div>
        ` : ''}
        ${s.seriesEpisodeCount > 0 ? `
          <div class="player-movie-pill">
            <i data-lucide="list-video" style="width:13px;height:13px;color:#dfff76"></i>
            <span>${s.seriesEpisodeCount} Bölüm</span>
          </div>
        ` : ''}
        ${s.seriesStatus ? `
          <div class="player-movie-pill">
            <i data-lucide="activity" style="width:13px;height:13px;color:#10b981"></i>
            <span>${s.seriesStatus}</span>
          </div>
        ` : ''}
        ${s.seriesNetwork ? `
          <div class="player-movie-pill">
            <i data-lucide="tv" style="width:13px;height:13px;color:#a78bfa"></i>
            <span>${s.seriesNetwork}</span>
          </div>
        ` : ''}
      </div>

      ${castHTML ? `
        <div class="player-movie-block">
          <div class="player-movie-block-header">
            <h4>OYUNCULAR & EKİP</h4>
          </div>
          <div class="player-movie-cast-rail">
            ${castHTML}
          </div>
        </div>
      ` : ''}

      ${similarHTML ? `
        <div class="player-movie-block">
          <div class="player-movie-block-header">
            <h4>BENZER DİZİLER & ÖNERİLER</h4>
            <span class="player-sim-count">${movieSimilar.length} Yapım</span>
          </div>
          <div class="player-sim-carousel">
            ${similarHTML}
          </div>
        </div>
      ` : ''}
    `;

    ctx.renderPlayerIcons(similarContainer);

    similarContainer.querySelectorAll('.player-sim-card').forEach((card) => {
      card.addEventListener('click', (e) => {
        e.preventDefault();
        const simId = card.getAttribute('data-sim-id');
        const simType = card.getAttribute('data-sim-type') || 'tv';
        if (simId) {
          window.location.hash = `#/${simType}/${simId}`;
        }
      });
    });
    renderYtSidebar();
  }

  function renderMovieInfoSection() {
    if (ctx.isSeries) {
      renderSeriesSimilarSection();
      return;
    }
    const movieSection = document.getElementById('dizisol-movie-section');
    if (!movieSection) return;

    const m = ctx.getMovieData();
    const movieSimilar = ctx.getMovieSimilar();
    const runtimeFormatted = m.movieRuntime ? `${Math.floor(m.movieRuntime / 60)} sa ${m.movieRuntime % 60} dk` : '';
    const castHTML = renderCastHTML(m.movieCast);

    const similarHTML = (movieSimilar && movieSimilar.length > 0)
      ? movieSimilar.map((sim) => {
          const poster = sim.poster_path ? `https://image.tmdb.org/t/p/w342${sim.poster_path}` : '';
          const rating = sim.vote_average ? sim.vote_average.toFixed(1) : '';
          const year = (sim.release_date || '').substring(0, 4);
          return `
            <div class="player-sim-card" data-sim-id="${sim.id}" data-sim-title="${sim.title || ''}" title="${sim.title || ''} • İzle">
              <div class="player-sim-poster-box">
                ${poster ? `<img src="${poster}" alt="${sim.title || ''}" class="player-sim-poster" loading="lazy" />` : ''}
                <div class="player-sim-play-hover">
                  <i data-lucide="play" style="width:24px;height:24px;fill:#fff;color:#fff;"></i>
                </div>
                ${rating ? `<span class="player-sim-badge">★ ${rating}</span>` : ''}
              </div>
              <div class="player-sim-info">
                <span class="player-sim-title">${sim.title || ''}</span>
                ${year ? `<span class="player-sim-year">${year}</span>` : ''}
              </div>
            </div>
          `;
        }).join('')
      : '';

    movieSection.innerHTML = `
      <div class="player-movie-meta-bar">
        ${m.movieDirector ? `
          <div class="player-movie-director-tag">
            <span class="meta-tag-label">YÖNETMEN:</span>
            <span class="meta-tag-val">${m.movieDirector}</span>
          </div>
        ` : ''}
        ${runtimeFormatted ? `
          <div class="player-movie-pill">
            <i data-lucide="clock" style="width:13px;height:13px;color:#dfff76"></i>
            <span>${runtimeFormatted}</span>
          </div>
        ` : ''}
        ${m.movieVoteAverage > 0 ? `
          <div class="player-movie-pill highlight">
            <i data-lucide="star" style="width:13px;height:13px;color:#cbe768;fill:#cbe768"></i>
            <span>${m.movieVoteAverage} / 10</span>
          </div>
        ` : ''}
        ${m.movieReleaseYear ? `
          <div class="player-movie-pill">
            <i data-lucide="calendar" style="width:13px;height:13px;color:#60a5fa"></i>
            <span>${m.movieReleaseYear}</span>
          </div>
        ` : ''}
      </div>

      ${castHTML ? `
        <div class="player-movie-block">
          <div class="player-movie-block-header">
            <h4>OYUNCULAR & EKİP</h4>
          </div>
          <div class="player-movie-cast-rail">
            ${castHTML}
          </div>
        </div>
      ` : ''}

      ${similarHTML ? `
        <div class="player-movie-block">
          <div class="player-movie-block-header">
            <h4>BENZER FİLMLER & ÖNERİLER</h4>
            <span class="player-sim-count">${movieSimilar.length} Film</span>
          </div>
          <div class="player-sim-carousel">
            ${similarHTML}
          </div>
        </div>
      ` : ''}
    `;

    movieSection.querySelectorAll('.player-sim-card').forEach((card) => {
      card.addEventListener('click', () => {
        const nextId = card.getAttribute('data-sim-id');
        const nextTitle = card.getAttribute('data-sim-title');
        if (nextId) {
          ctx.openPlayerModal({
            type: 'movie',
            tmdbId: parseInt(nextId, 10),
            title: nextTitle,
            currentTime: 0,
          });
        }
      });
    });

    ctx.renderPlayerIcons(movieSection);
    renderYtSidebar();
  }

  async function updateEpisodeOverview(seasonNum, epNum) {
    if (ctx.playerVariant === 'short-drama') return;
    if (!ctx.isSeries || !ctx.tmdbId) return;
    const overviewEl = document.getElementById('dizisol-overview');

    let episodes = ctx.drawerEpisodesCache.get(seasonNum);
    if (!episodes || episodes.length === 0) {
      episodes = await ctx.fetchSeasonEpisodes(seasonNum);
    }

    if (ctx.isClosed() || seasonNum !== ctx.getCurrentSeason() || epNum !== ctx.getCurrentEpisode()) return;
    const ep = episodes ? episodes.find((e) => e.episode_number === epNum) : null;

    if (ep && ep.overview && ep.overview.trim().length > 0) {
      ctx.setEpisodeOverview(ep.overview.trim());
      if (overviewEl) overviewEl.textContent = ep.overview.trim();
      return;
    }

    try {
      const enRes = await fetch(`https://api.themoviedb.org/3/tv/${ctx.tmdbId}/season/${seasonNum}/episode/${epNum}?api_key=${ctx.TMDB_API_KEY}&language=en-US`);
      if (enRes && enRes.ok) {
        const enData = await enRes.json();
        if (enData && enData.overview && enData.overview.trim().length > 0) {
          const translated = await translateToTurkish(enData.overview.trim());
          if (ctx.isClosed() || seasonNum !== ctx.getCurrentSeason() || epNum !== ctx.getCurrentEpisode()) return;
          if (translated && translated.trim()) {
            ctx.setEpisodeOverview(translated.trim());
            if (overviewEl) overviewEl.textContent = translated.trim();
            return;
          }
        }
      }
    } catch (_) {}

    const mediaOverview = ctx.getMediaOverview();
    if (ep && ep.name && !ep.name.toLowerCase().includes('bölüm')) {
      if (overviewEl) overviewEl.textContent = `${ep.name} - Bölüm özeti hazırlanıyor...`;
    } else if (mediaOverview) {
      if (overviewEl) overviewEl.textContent = mediaOverview;
    }
  }

  async function gosterRecapKarti(season, episode) {
    if (!ctx.tmdbId || !ctx.isSeries || ctx.isOfflinePlayback) return;
    if (season < 1 || episode < 1) return;

    let oncekiSezon = season;
    let oncekiBolum = episode - 1;
    if (oncekiBolum < 1) {
      oncekiSezon = season - 1;
      oncekiBolum = 1;
    }

    const curS = ctx.getCurrentSeason();
    const curE = ctx.getCurrentEpisode();
    const gosterildi = recapGorulduMu(ctx.tmdbId, curS, curE);
    if (gosterildi) return;

    try {
      const { overview: oncekiOverview } = await fetchEpisodeDetails(ctx.tmdbId, oncekiSezon, oncekiBolum);
      const { goster, baslik, metin } = recapKararVer({
        sezon: curS,
        bolum: curE,
        oncekiOverview,
        ad: ctx.cleanSeriesName,
      }, { gosterildiMi: gosterildi });

      if (!goster || !metin) return;

      const overlay = document.createElement('div');
      overlay.className = 'recap-overlay';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-labelledby', 'recap-title');
      overlay.innerHTML = `
        <div class="recap-card">
          <header class="recap-header">
            <h2 id="recap-title" class="recap-title">${baslik}</h2>
            <button type="button" class="recap-close" aria-label="Kapat">&times;</button>
          </header>
          <div class="recap-body">
            <p class="recap-text">${metin}</p>
          </div>
        </div>
      `;

      const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!prefersReducedMotion) overlay.style.animation = 'recap-fade-in 0.3s ease-out';

      let autoCloseTimer = null;
      const escHandler = (e) => {
        if (e.key === 'Escape') kapat();
      };
      const kapat = () => {
        clearTimeout(autoCloseTimer);
        document.removeEventListener('keydown', escHandler);
        if (!prefersReducedMotion) {
          overlay.style.animation = 'recap-fade-out 0.2s ease-in';
          setTimeout(() => overlay.remove(), 200);
        } else {
          overlay.remove();
        }
      };

      document.addEventListener('keydown', escHandler);
      overlay.addEventListener('click', (e) => { if (e.target === overlay) kapat(); });
      overlay.querySelector('.recap-close')?.addEventListener('click', kapat);
      autoCloseTimer = setTimeout(kapat, 6000);

      const cinemaBox = ctx.modalContainer.querySelector('#cinema-modal-box') || ctx.modalContainer;
      cinemaBox.appendChild(overlay);
      recapGorulduIsaretle(ctx.tmdbId, curS, curE);
    } catch (_) {}
  }

  return {
    renderSeriesSimilarSection,
    renderMovieInfoSection,
    renderYtSidebar,
    updateEpisodeOverview,
    gosterRecapKarti,
  };
}

