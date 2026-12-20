import {
  cancelOfflineDownload,
  deleteOfflineMedia,
  dismissOfflineDownloadEntry,
  formatBytes,
  getActiveOfflineDownloads,
  getDeviceStorageInfo,
  getDownloadedMediaList,
  getDownloadedPlaybackUrl,
  getOfflinePosterUrl
} from '../services/kabuk/offlineManager.js';
import { openPlayerModal } from '../components/player/openPlayer.js';
import { renderIcons } from '../services/kabuk/icons.js';
import { showToast } from '../components/ui/Toast.js';
import { showAppConfirm } from '../components/ui/AppDialog.js';
import { getImageUrl, SINEFLIX_POSTER_FALLBACK, TMDB_IMAGE_SIZES } from '../services/icerik/tmdbApi.js';
import '../styles/downloads-premium.css';

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const episodeOrder = (a, b) => (Number(a.season) - Number(b.season)) || (Number(a.episode) - Number(b.episode));
const getSeriesName = item => String(item?.seriesTitle || item?.title || '')
  .replace(/\s*[·-]\s*\d+\.\s*Sezon\s+\d+\.\s*Bölüm.*$/i, '')
  .replace(/\s*-\s*S\d+E\d+.*$/i, '')
  .trim();

export function renderDownloadsView() {
  return {
    html: `
      <section class="downloads-page" id="downloads-page">
        <header class="dl-hero">
          <div class="dl-hero-left">
            <div class="dl-hero-icon"><i data-lucide="download-cloud"></i></div>
            <div>
              <span class="dl-kicker">ÇEVRİMDIŞI KÜTÜPHANE</span>
              <h1>İndirilenler</h1>
              <p>Anlık indirme kuyruğunu takip et ve kayıtlı içerikleri internetsiz izle.</p>
            </div>
          </div>
          <div class="dl-hero-actions">
            <div class="dl-kpi-strip">
              <div class="dl-kpi is-live"><small>Aktif</small><strong id="dl-kpi-active">0</strong></div>
              <div class="dl-kpi"><small>Kayıtlı</small><strong id="dl-kpi-files">0</strong></div>
              <div class="dl-kpi"><small>Arşiv</small><strong id="dl-kpi-size">0 B</strong></div>
            </div>
            ${typeof window !== 'undefined' && typeof window.CinePulseDesktop?.openOfflineFolder === 'function' ? `
              <button type="button" class="dl-folder-btn" id="btn-downloads-open-folder">
                <i data-lucide="folder-open"></i>
                <span>Klasörü Aç</span>
              </button>
            ` : ''}
          </div>
        </header>

        <div class="dl-storage-card">
          <div class="dl-storage-top">
            <span>Yerel Depolama</span>
            <strong id="downloads-storage-text">Hesaplanıyor…</strong>
          </div>
          <div class="dl-storage-track"><span class="dl-storage-fill" id="downloads-storage-fill"></span></div>
          <div class="dl-storage-foot">
            <small id="downloads-storage-note">İndirilen dosyalar yalnızca bu cihazda saklanır.</small>
            <small id="downloads-storage-pct">%0</small>
          </div>
        </div>

        <section class="dl-active-section" id="dl-active-section" hidden>
          <div class="dl-section-head">
            <h2><span class="dl-live-dot" aria-hidden="true"></span> Şu Anda İndiriliyor</h2>
            <span class="dl-section-count" id="dl-active-count">0 işlem</span>
          </div>
          <div class="dl-active-list" id="dl-active-list"></div>
        </section>

        <div class="dl-section-head">
          <h2>Kaydedilenler</h2>
          <span class="dl-section-count" id="downloads-total">0 içerik</span>
        </div>
        <div class="downloads-list" id="downloads-list">
          <div class="downloads-loading"><i data-lucide="loader-2" class="spin-loader"></i><span>İndirilenler yükleniyor…</span></div>
        </div>
      </section>`,
    init: container => {
      const page = container.querySelector('#downloads-page');
      const list = page?.querySelector('#downloads-list');
      const activeSection = page?.querySelector('#dl-active-section');
      const activeList = page?.querySelector('#dl-active-list');
      if (!page || !list || !activeSection || !activeList) return;

      const updateStorage = async () => {
        try {
          const { total = 0, free = 0, isOriginQuota = false } = await getDeviceStorageInfo();
          if (!page.isConnected) return;
          const used = Math.max(0, total - free);
          const pct = total ? Math.min(100, Math.round((used / total) * 100)) : 0;
          page.querySelector('#downloads-storage-text').textContent = total
            ? `${formatBytes(free)} boş · ${formatBytes(total)} toplam${isOriginQuota ? ' (uygulama alanı)' : ''}`
            : 'Depolama bilgisi alınamadı';
          page.querySelector('#downloads-storage-fill').style.width = `${pct}%`;
          const pctEl = page.querySelector('#downloads-storage-pct');
          if (pctEl) pctEl.textContent = `%${pct} dolu`;
        } catch (_) {
          if (page.isConnected) page.querySelector('#downloads-storage-text').textContent = 'Depolama bilgisi alınamadı';
        }
      };

      const renderActiveQueue = () => {
        if (!page.isConnected) return;
        const queue = getActiveOfflineDownloads();
        const activeCount = queue.filter(q => q.state === 'downloading').length;
        const kpiActive = page.querySelector('#dl-kpi-active');
        if (kpiActive) kpiActive.textContent = String(activeCount);
        const countEl = page.querySelector('#dl-active-count');
        if (countEl) countEl.textContent = `${queue.length} işlem`;

        if (!queue.length) {
          activeSection.hidden = true;
          activeList.innerHTML = '';
          return;
        }
        activeSection.hidden = false;

        // Mevcut kartları yeniden oluşturmadan yerinde güncelle (sıfır titreme)
        const existingKeys = new Set(Array.from(activeList.querySelectorAll('[data-dl-key]')).map(el => el.dataset.dlKey));
        const incomingKeys = new Set(queue.map(q => String(q.key)));
        for (const oldKey of existingKeys) {
          if (!incomingKeys.has(oldKey)) {
            activeList.querySelector(`[data-dl-key="${CSS.escape(oldKey)}"]`)?.remove();
          }
        }

        for (const entry of queue) {
          const isErr = entry.state === 'error';
          const pct = Math.max(0, Math.min(100, Math.round(Number(entry.percent) || 0)));
          const sizeTxt = entry.total > 0
            ? `${formatBytes(entry.loaded)} / ${formatBytes(entry.total)}`
            : (entry.loaded > 0 ? formatBytes(entry.loaded) : 'Hazırlanıyor…');
          const speedTxt = !isErr && entry.speedBps > 0 ? `${formatBytes(entry.speedBps)}/sn` : '';
          const typePill = entry.season !== null && entry.episode !== null
            ? `S${entry.season} · B${entry.episode}`
            : 'Film';

          let card = activeList.querySelector(`[data-dl-key="${CSS.escape(String(entry.key))}"]`);
          if (!card) {
            card = document.createElement('article');
            card.className = `dl-active-card ${isErr ? 'is-error' : ''}`;
            card.dataset.dlKey = String(entry.key);
            const posterUrl = escapeHtml(getImageUrl(entry.poster || '', TMDB_IMAGE_SIZES.POSTER_SMALL) || entry.poster || SINEFLIX_POSTER_FALLBACK);
            card.innerHTML = `
              <div class="dl-active-poster"><img src="${posterUrl}" onerror="this.onerror=null;this.src='${SINEFLIX_POSTER_FALLBACK}'" alt="" /></div>
              <div class="dl-active-body">
                <div class="dl-active-title-row">
                  <strong data-role="title">${escapeHtml(entry.title || 'İçerik')}</strong>
                  <span class="dl-active-pct" data-role="pct">${isErr ? 'Hata' : `%${pct}`}</span>
                </div>
                <div class="dl-active-meta">
                  <span class="dl-pill">${escapeHtml(typePill)}</span>
                  <span data-role="size">${escapeHtml(sizeTxt)}</span>
                  <span data-role="speed">${escapeHtml(speedTxt)}</span>
                </div>
                <div class="dl-active-bar"><span data-role="fill" style="width:${isErr ? 100 : pct}%"></span></div>
                <div class="dl-active-status">
                  <span data-role="status">${escapeHtml(entry.status || (isErr ? 'İndirme başarısız.' : 'İndiriliyor…'))}</span>
                </div>
              </div>
              <button type="button" class="dl-active-btn" data-role="action" title="${isErr ? 'Kaldır' : 'İptal Et'}" aria-label="${isErr ? 'Kaldır' : 'İptal Et'}">
                <i data-lucide="${isErr ? 'x' : 'square'}"></i>
              </button>
            `;
            card.querySelector('[data-role="action"]')?.addEventListener('click', () => {
              const cur = getActiveOfflineDownloads().find(x => String(x.key) === String(entry.key));
              if (cur && cur.state === 'downloading') {
                cancelOfflineDownload(entry.key);
                showToast('İndirme iptal edildi.', 'info');
              } else {
                dismissOfflineDownloadEntry(entry.key);
              }
              renderActiveQueue();
            });
            activeList.prepend(card);
            renderIcons(card);
          } else {
            card.classList.toggle('is-error', isErr);
            const pctEl = card.querySelector('[data-role="pct"]');
            const sizeEl = card.querySelector('[data-role="size"]');
            const speedEl = card.querySelector('[data-role="speed"]');
            const fillEl = card.querySelector('[data-role="fill"]');
            const statusEl = card.querySelector('[data-role="status"]');
            if (pctEl) pctEl.textContent = isErr ? 'Hata' : `%${pct}`;
            if (sizeEl) sizeEl.textContent = sizeTxt;
            if (speedEl) speedEl.textContent = speedTxt;
            if (fillEl) fillEl.style.width = `${isErr ? 100 : pct}%`;
            if (statusEl) statusEl.textContent = entry.status || (isErr ? 'İndirme başarısız.' : 'İndiriliyor…');
            if (isErr) {
              const actBtn = card.querySelector('[data-role="action"]');
              if (actBtn) {
                actBtn.title = 'Kaldır';
                actBtn.innerHTML = '<i data-lucide="x"></i>';
                renderIcons(actBtn);
              }
            }
          }
        }
      };

      const play = async (item, button) => {
        button.disabled = true;
        try {
          const offlinePlaybackUrl = await getDownloadedPlaybackUrl(item.tmdbId, item.season, item.episode);
          if (!offlinePlaybackUrl) throw new Error('İndirilen video bulunamadı.');
          const isEpisode = item.season !== null && item.episode !== null;
          const seriesTitle = getSeriesName(item);
          await openPlayerModal({
            type: item.type === 'movie' ? 'movie' : 'tv', isSeries: isEpisode, isAnime: item.type === 'anime',
            tmdbId: item.tmdbId, title: isEpisode ? seriesTitle : item.title, seriesTitle: isEpisode ? seriesTitle : '',
            season: item.season || 1, episode: item.episode || 1,
            posterPath: item.poster || '', backdropPath: item.backdrop || '', offlinePlaybackUrl,
            offlineMediaKind: item.mediaKind || 'file'
          });
        } catch (error) { showToast(error?.message || 'İndirilen içerik açılamadı.', 'error'); }
        finally { button.disabled = false; }
      };

      const remove = async item => {
        const label = item.season !== null ? `${item.title} · S${item.season} B${item.episode}` : item.title;
        const ok = await showAppConfirm({
          title: 'İndirilen İçeriği Sil',
          message: `“${label}” cihazdan silinsin mi?`,
          confirmText: 'Sil',
          cancelText: 'Vazgeç',
          danger: true
        });
        if (!ok) return;
        await deleteOfflineMedia(item.tmdbId, item.season, item.episode);
        await render();
        await updateStorage();
        showToast('İndirilen içerik silindi.', 'success');
      };

      const render = async () => {
        const items = await getDownloadedMediaList();
        if (!page.isConnected) return;
        const totalBytes = items.reduce((sum, item) => sum + (Number(item.sizeBytes) || 0), 0);
        const kpiFiles = page.querySelector('#dl-kpi-files');
        const kpiSize = page.querySelector('#dl-kpi-size');
        if (kpiFiles) kpiFiles.textContent = String(items.length);
        if (kpiSize) kpiSize.textContent = formatBytes(totalBytes);

        const seriesGroups = new Map();
        const movies = [];
        for (const item of items) {
          if (item.season !== null && item.episode !== null) {
            const groupKey = String(item.tmdbId);
            if (!seriesGroups.has(groupKey)) seriesGroups.set(groupKey, []);
            seriesGroups.get(groupKey).push(item);
          } else movies.push(item);
        }
        const groups = [...seriesGroups.values()].map(episodes => ({
          title: getSeriesName(episodes[0]), tmdbId: episodes[0].tmdbId, poster: episodes.find(ep => ep.poster)?.poster || '',
          posterCacheKey: episodes.find(ep => ep.posterCacheKey)?.posterCacheKey || `series_${episodes[0].tmdbId}`,
          backdrop: episodes.find(ep => ep.backdrop)?.backdrop || '', episodes: episodes.sort(episodeOrder),
          latest: Math.max(...episodes.map(ep => ep.downloadedAt || 0)), type: 'series'
        }));
        const content = [...groups, ...movies.map(item => ({ ...item, type: 'movie-card' }))]
          .sort((a, b) => (b.latest || b.downloadedAt || 0) - (a.latest || a.downloadedAt || 0));
        page.querySelector('#downloads-total').textContent = `${content.length} içerik · ${items.length} dosya`;

        if (!content.length) {
          list.innerHTML = `<div class="downloads-empty"><i data-lucide="download-cloud"></i><h3>Henüz kayıtlı içerik yok</h3><p>Film veya dizi detay sayfasındaki <b>İndir</b> düğmesinden kaynak seçerek indirebilir, canlı ilerlemeyi bu ekranda takip edebilirsin.</p><a href="#home" class="downloads-browse-btn"><i data-lucide="compass"></i> İçeriklere göz at</a></div>`;
          renderIcons(list);
          return;
        }
        list.innerHTML = content.map((entry, index) => {
          const poster = escapeHtml(getImageUrl(entry.poster || '', TMDB_IMAGE_SIZES.POSTER_MEDIUM));
          const posterSource = escapeHtml(entry.poster || '');
          const posterCacheKey = escapeHtml(entry.posterCacheKey || (entry.type === 'movie-card' ? `media_${entry.key}` : ''));
          if (entry.type === 'series') {
            const downloadedBytes = entry.episodes.reduce((sum, ep) => sum + (Number(ep.sizeBytes) || 0), 0);
            const seasons = [...new Set(entry.episodes.map(ep => Number(ep.season)))].sort((a, b) => a - b);
            return `<article class="download-series-card" data-group="${index}">
              <button type="button" class="download-series-open" aria-expanded="false">
                <span class="download-series-poster"><img src="${poster || SINEFLIX_POSTER_FALLBACK}" data-offline-poster-key="${posterCacheKey}" data-offline-poster-source="${posterSource}" onerror="this.onerror=null;this.src='${SINEFLIX_POSTER_FALLBACK}'" alt="${escapeHtml(entry.title)} afişi" loading="lazy"></span>
                <span class="download-series-info"><strong>${escapeHtml(entry.title)}</strong><span>${entry.episodes.length} bölüm · ${seasons.length} sezon</span><small>${formatBytes(downloadedBytes)} · İnternetsiz izlenebilir</small><span class="download-ready-inline"><i data-lucide="check"></i> İNDİRİLDİ</span></span>
                <span class="download-series-chevron"><i data-lucide="chevron-down"></i></span>
              </button>
              <div class="download-episodes" hidden>${seasons.map(season => {
                const seasonEpisodes = entry.episodes.filter(ep => Number(ep.season) === season);
                return `<details class="download-season" ${seasons.length === 1 ? 'open' : ''}><summary>Sezon ${season}<small>${seasonEpisodes.length} bölüm</small></summary><div class="download-season-list">${seasonEpisodes.map(ep => `<article class="download-episode-row" data-item-key="${escapeHtml(ep.key)}"><span class="download-episode-number">${String(ep.episode).padStart(2, '0')}</span><span class="download-episode-info"><strong>${escapeHtml(ep.title)}</strong><small>Bölüm ${ep.episode} · ${formatBytes(ep.sizeBytes)} · ${new Date(ep.downloadedAt || Date.now()).toLocaleDateString('tr-TR')}</small></span><button class="download-episode-play" type="button" aria-label="Bölüm ${ep.episode} oynat"><i data-lucide="play"></i></button><button class="download-episode-delete" type="button" aria-label="Bölüm ${ep.episode} sil"><i data-lucide="trash-2"></i></button></article>`).join('')}</div></details>`;
              }).join('')}</div>
            </article>`;
          }
          return `<article class="download-movie-card" data-item-key="${escapeHtml(entry.key)}">
            <span class="download-series-poster"><img src="${poster || SINEFLIX_POSTER_FALLBACK}" data-offline-poster-key="${posterCacheKey}" data-offline-poster-source="${posterSource}" onerror="this.onerror=null;this.src='${SINEFLIX_POSTER_FALLBACK}'" alt="${escapeHtml(entry.title)} afişi" loading="lazy"></span>
            <div class="download-series-info"><strong>${escapeHtml(entry.title)}</strong><span>Film</span><small>${formatBytes(entry.sizeBytes)} · İnternetsiz izlenebilir</small><span class="download-ready-inline"><i data-lucide="check"></i> İNDİRİLDİ</span></div>
            <div class="download-movie-actions"><button class="download-movie-play" type="button"><i data-lucide="play"></i> Oynat</button><button class="download-episode-delete" type="button" aria-label="Filmi sil"><i data-lucide="trash-2"></i></button></div>
          </article>`;
        }).join('');
        renderIcons(list);
        list.querySelectorAll('img[data-offline-poster-key]').forEach(image => {
          void (async () => {
            const cachedPoster = await getOfflinePosterUrl(image.dataset.offlinePosterKey, image.dataset.offlinePosterSource || '');
            if (cachedPoster && image.isConnected) {
              image.onerror = null;
              image.src = cachedPoster;
            }
          })().catch(() => {});
        });
        list.querySelectorAll('.download-series-card').forEach((card, index) => {
          const entry = content.filter(item => item.type === 'series')[index];
          const trigger = card.querySelector('.download-series-open');
          const episodes = card.querySelector('.download-episodes');
          trigger.addEventListener('click', () => {
            const open = trigger.getAttribute('aria-expanded') !== 'true';
            if (open) {
              list.querySelectorAll('.download-series-open[aria-expanded="true"]').forEach(other => {
                if (other !== trigger) {
                  other.setAttribute('aria-expanded', 'false');
                  other.closest('.download-series-card')?.querySelector('.download-episodes')?.setAttribute('hidden', '');
                }
              });
            }
            trigger.setAttribute('aria-expanded', String(open));
            episodes.hidden = !open;
          });
          card.querySelectorAll('.download-episode-row').forEach(row => {
            const episode = entry.episodes.find(ep => String(ep.key) === row.dataset.itemKey);
            row.querySelector('.download-episode-play').addEventListener('click', event => play(episode, event.currentTarget));
            row.querySelector('.download-episode-delete').addEventListener('click', () => remove(episode));
          });
        });
        list.querySelectorAll('.download-movie-card').forEach(card => {
          const movie = movies.find(item => String(item.key) === card.dataset.itemKey);
          card.querySelector('.download-movie-play').addEventListener('click', event => play(movie, event.currentTarget));
          card.querySelector('.download-episode-delete').addEventListener('click', () => remove(movie));
        });
      };

      page.querySelector('#btn-downloads-open-folder')?.addEventListener('click', () => {
        window.CinePulseDesktop?.openOfflineFolder?.();
      });

      const onOfflineChanged = () => {
        if (!page.isConnected) {
          window.removeEventListener('cinepulse_offline_changed', onOfflineChanged);
          return;
        }
        renderActiveQueue();
        render();
        updateStorage();
      };
      const onOfflineProgress = () => {
        if (!page.isConnected) {
          window.removeEventListener('cinepulse_offline_progress', onOfflineProgress);
          return;
        }
        renderActiveQueue();
      };

      window.addEventListener('cinepulse_offline_changed', onOfflineChanged);
      window.addEventListener('cinepulse_offline_progress', onOfflineProgress);

      updateStorage();
      renderActiveQueue();
      render();
      renderIcons(page);
    }
  };
}
