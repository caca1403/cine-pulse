/**
 * Oynatıcı çevrimdışı indirme yöneticisi: indirme modalı, cihaz hafızasına indirme,
 * harici oynatıcı devri ve indirme buton durum senkronizasyonu.
 */
import { getAnonymousSourceLabel } from '../../services/kaynak/sourceLabels.js';
import { showToast } from '../ui/Toast.js';
import { showAppConfirm } from '../ui/AppDialog.js';
import { hariciOynaticiMusaitMi, hariciOynaticidaAc } from '../../services/oynatici/hariciOynatici.js';
import { apiUrl } from '../../services/altyapi/apiOrigin.js';
import { isDesktopApp } from '../../services/platform/platformBridge.js';
import {
  startOfflineDownload,
  isMediaDownloaded,
  getDownloadedPlaybackUrl,
  deleteOfflineMedia,
  formatBytes,
  triggerNativeDeviceDownload,
} from '../../services/kabuk/offlineManager.js';

export function createOfflineDownloadController(ctx) {
  let isDownloadingOffline = false;
  let activeDownloadAbortController = null;
  let activeDownloadTargetKey = null;
  let activeDownloadProgress = { percent: 0, loaded: 0, status: '' };
  let lastNativeDownloadNotificationAt = 0;

  function notifyNativeDownloadStart(title) {
    try { window.CinePulseNative?.startDownloadNotification?.(String(title || 'CinePulse indirmesi')); } catch (_) {}
  }

  function notifyNativeDownloadProgress(title, progress) {
    try {
      const now = Date.now();
      if (now - lastNativeDownloadNotificationAt < 500 && Number(progress?.percent) < 100) return;
      lastNativeDownloadNotificationAt = now;
      window.CinePulseNative?.updateDownloadNotification?.(
        String(title || 'CinePulse indirmesi'), Number(progress?.percent) || 0,
        String(progress?.status || 'İndiriliyor…'), Number(progress?.loaded) || 0, Number(progress?.total) || 0,
      );
    } catch (_) {}
  }

  function notifyNativeDownloadFinished(success, message) {
    try { window.CinePulseNative?.finishDownloadNotification?.(Boolean(success), String(message || '')); } catch (_) {}
  }

  function getItemOfflineKey(season = null, episode = null) {
    if (season !== null && episode !== null && season !== undefined && episode !== undefined) {
      return `${ctx.tmdbId}_s${season}_e${episode}`;
    }
    return String(ctx.tmdbId);
  }

  function isDirectOrHlsStream(srv) {
    if (!srv) return false;
    const u = ctx.getStreamSafeUrl(srv);
    if (!u) return false;
    if (srv.isDirectVideo || srv.isHls || srv.isTorrent) return true;
    if (/\.(?:m3u8|mp4|m4v|webm|mkv)(?:[?#]|$)/i.test(u)) return true;
    if (u.includes('/api/hls_proxy') || u.includes('/api/proxy')) return true;
    return /^https?:\/\//i.test(u) && !/^https?:\/\/[^/]+\/?$/i.test(u);
  }

  function getAllDownloadableStreams() {
    const list = [];
    const seen = new Set();
    const activeServers = ctx.getActiveServers();
    const currentCategory = ctx.getCurrentCategory();
    const categorizedServers = ctx.getCategorizedServers();
    const addSrv = (srv, extraCategory = null) => {
      if (!srv) return;
      const u = ctx.getStreamSafeUrl(srv);
      if (!u || seen.has(u)) return;
      if (!isDirectOrHlsStream(srv)) return;
      seen.add(u);
      list.push({
        server: srv,
        streamUrl: u,
        displayName: getAnonymousSourceLabel(srv, activeServers || [srv]) || 'Yayın Hattı',
        isDirectVideo: Boolean(srv.isDirectVideo || /\.(?:mp4|m4v|webm|mkv)(?:[?#]|$)/i.test(u)),
        isHls: Boolean(srv.isHls || u.includes('.m3u8') || u.includes('/api/hls_proxy')),
        isTorrent: Boolean(srv.isTorrent || u.startsWith('magnet:')),
        category: extraCategory || srv.category || currentCategory,
      });
    };

    addSrv(activeServers[ctx.getCurrentServerIndex()]);
    for (const s of (activeServers || [])) addSrv(s);
    for (const s of (categorizedServers?.dubbed || [])) addSrv(s, 'dubbed');
    for (const s of (categorizedServers?.subtitled || [])) addSrv(s, 'subtitled');
    return list;
  }

  function findDownloadableStream() {
    const streams = getAllDownloadableStreams();
    const directMp4 = streams.find((s) => s.isDirectVideo && !s.isHls);
    return directMp4 || streams[0] || null;
  }

  async function refreshOfflineDownloadButton() {
    const button = ctx.modalContainer.querySelector('#btn-player-download');
    const sCur = ctx.isSeries ? ctx.getCurrentSeason() : null;
    const eCur = ctx.isSeries ? ctx.getCurrentEpisode() : null;
    const currentKey = getItemOfflineKey(sCur, eCur);
    const isCurrentDownloading = isDownloadingOffline && activeDownloadTargetKey === currentKey;

    if (button && isCurrentDownloading) {
      const label = button.querySelector('span');
      const progressPanel = ctx.modalContainer.querySelector('#player-download-progress');
      const progress = activeDownloadProgress;
      const hasKnownTotal = Number(progress.total) > 0;
      const transferPercent = hasKnownTotal ? Math.floor((progress.loaded / progress.total) * 100) : 0;
      const actualPercent = hasKnownTotal
        ? (progress.status === 'Tamamlandı' ? 100 : Math.min(99, transferPercent))
        : 0;
      button.dataset.downloading = 'true';
      button.classList.add('is-downloading');
      button.classList.remove('is-downloaded');
      const progressLabel = hasKnownTotal ? `%${actualPercent}` : (progress.loaded > 0 ? formatBytes(progress.loaded) : '…');
      if (label) label.textContent = progressLabel;
      button.title = progress.status || 'İndirme başlatılıyor…';
      if (progressPanel) {
        progressPanel.hidden = false;
        progressPanel.classList.toggle('is-indeterminate', !hasKnownTotal && progress.loaded > 0);
        const status = progressPanel.querySelector('[data-download-status]');
        const amount = progressPanel.querySelector('[data-download-amount]');
        const speed = progressPanel.querySelector('[data-download-speed]');
        const bar = progressPanel.querySelector('[data-download-bar]');
        if (status) status.textContent = progress.status || 'İndirme başlatılıyor…';
        if (amount) amount.textContent = hasKnownTotal
          ? `${formatBytes(progress.loaded)} / ${formatBytes(progress.total)} · %${actualPercent}`
          : `${formatBytes(progress.loaded)} alındı`;
        if (speed) speed.textContent = progress.speedBytesPerSecond > 0
          ? `${formatBytes(progress.speedBytesPerSecond)}/sn`
          : 'Hız hesaplanıyor…';
        if (bar) bar.style.width = hasKnownTotal ? `${actualPercent}%` : '';
      }
      ctx.renderPlayerIcons(button);
    }

    const downloaded = isCurrentDownloading ? false : await isMediaDownloaded(ctx.tmdbId, sCur, eCur);
    if (ctx.isClosed()) return;

    if (button && !isCurrentDownloading) {
      const progressPanel = ctx.modalContainer.querySelector('#player-download-progress');
      if (progressPanel) progressPanel.hidden = true;
      const label = button.querySelector('span');
      if (downloaded) {
        button.dataset.downloaded = 'true';
        button.classList.add('is-downloaded');
        button.classList.remove('is-downloading');
        button.title = 'Bu bölüm cihaza indirildi (İndirilenler menüsünden internetsiz izleyebilirsiniz)';
        if (label) label.textContent = 'İndirildi';
        const icon = button.querySelector('i');
        if (icon) icon.setAttribute('data-lucide', 'check-circle-2');
      } else {
        delete button.dataset.downloaded;
        delete button.dataset.downloading;
        button.classList.remove('is-downloaded', 'is-downloading');
        button.title = 'Bölümü indir / çevrimdışı kaydet';
        if (label) label.textContent = 'İndir';
        const icon = button.querySelector('i');
        if (icon) icon.setAttribute('data-lucide', 'download');
      }
      ctx.renderPlayerIcons(button);
    }

    const epBtns = ctx.modalContainer.querySelectorAll('.dizisol-ep-download-btn');
    for (const epBtn of epBtns) {
      const s = parseInt(epBtn.getAttribute('data-season'), 10);
      const e = parseInt(epBtn.getAttribute('data-episode'), 10);
      const epKey = getItemOfflineKey(s, e);
      const isDownloaded = await isMediaDownloaded(ctx.tmdbId, s, e);
      if (!epBtn.isConnected) continue;
      if (isDownloadingOffline && activeDownloadTargetKey === epKey) {
        epBtn.classList.add('is-downloading');
        epBtn.classList.remove('is-downloaded');
        epBtn.innerHTML = `<span style="font-size:0.6rem;font-weight:800;color:#38bdf8;">%${activeDownloadProgress.percent}</span>`;
      } else if (isDownloaded) {
        epBtn.classList.add('is-downloaded');
        epBtn.classList.remove('is-downloading');
        epBtn.innerHTML = '<i data-lucide="check-circle-2" style="width:13px;height:13px;color:#fff;"></i>';
      } else {
        epBtn.classList.remove('is-downloaded', 'is-downloading');
        epBtn.innerHTML = '<i data-lucide="download" style="width:13px;height:13px;"></i>';
      }
      ctx.renderPlayerIcons(epBtn);
    }
  }

  async function openDownloadModal(targetSeason = null, targetEpisode = null) {
    const curS = ctx.getCurrentSeason();
    const curE = ctx.getCurrentEpisode();
    const currentCategory = ctx.getCurrentCategory();
    const isTargetSeries = ctx.isSeries && (targetSeason !== null || targetEpisode !== null || curS !== null);
    const sNum = isTargetSeries ? (targetSeason !== null ? targetSeason : curS) : null;
    const epNum = isTargetSeries ? (targetEpisode !== null ? targetEpisode : curE) : null;
    const downloadKey = getItemOfflineKey(sNum, epNum);

    const popover = ctx.modalContainer.querySelector('#player-download-popover');
    const body = ctx.modalContainer.querySelector('#download-popover-body');
    if (!popover || !body) return;

    popover.classList.remove('hidden');

    const isCurrentEp = (!isTargetSeries) || (sNum === curS && epNum === curE);
    const streams = isCurrentEp ? getAllDownloadableStreams() : [];

    if (!isCurrentEp || streams.length === 0) {
      body.innerHTML = `
        <div class="drawer-loading" style="padding: 2.5rem 1rem; text-align: center;">
          <div class="drawer-spinner" style="margin: 0 auto 1rem;"></div>
          <p style="color:#94a3b8; font-size:0.9rem;">${sNum}. Sezon ${epNum}. Bölüm için indirme kaynakları taranıyor...</p>
        </div>
      `;
      try {
        const episodeSources = await ctx.fetchDizisolEpisodeSources({
          titles: [ctx.cleanSeriesName, ctx.seriesTitle, ctx.originalTitle].filter(Boolean),
          seriesTitle: ctx.cleanSeriesName,
          originalTitle: ctx.originalTitle,
          season: sNum,
          episode: epNum,
          tmdbId: ctx.tmdbId,
          isDub: currentCategory === 'dubbed',
        });
        if (Array.isArray(episodeSources) && episodeSources.length > 0) {
          const extraStreams = episodeSources.map((srv) => ({
            server: srv,
            streamUrl: ctx.getStreamSafeUrl(srv),
            displayName: srv.displayName || srv.name || 'Atlas 1080p',
            isDirectVideo: Boolean(srv.isDirectVideo),
            isHls: Boolean(srv.isHls),
            category: currentCategory,
          })).filter((s) => s.streamUrl);
          const knownUrls = new Set(streams.map((s) => s.streamUrl));
          streams.push(...extraStreams.filter((s) => !knownUrls.has(s.streamUrl)));
        }
      } catch (_) {}
    }

    if (streams.length === 0 && isCurrentEp) {
      const fallbackTarget = findDownloadableStream();
      if (fallbackTarget) streams.push(fallbackTarget);
    }

    const downloaded = await isMediaDownloaded(ctx.tmdbId, sNum, epNum);
    const displayTitle = isTargetSeries
      ? `${ctx.cleanSeriesName} · ${sNum}. Sezon ${epNum}. Bölüm`
      : ctx.cleanSeriesName;
    const filename = isTargetSeries
      ? `${ctx.cleanSeriesName}_S${String(sNum).padStart(2, '0')}E${String(epNum).padStart(2, '0')}.mp4`
      : `${ctx.cleanSeriesName}.mp4`;

    let selectedStreamIndex = 0;

    const renderDownloadBody = () => {
      const selectedStream = streams[selectedStreamIndex] || streams[0];
      const isCurrentlyDownloading = isDownloadingOffline && activeDownloadTargetKey === downloadKey;
      const backdropPath = ctx.getBackdropPath();
      const posterPath = ctx.posterPath;

      const isDesktop = isDesktopApp();
      const iconSave = isDesktop ? 'monitor' : 'smartphone';
      body.innerHTML = `
        <div class="dl-modal-header-card">
          <div class="dl-modal-art">
            ${backdropPath || posterPath ? `<img src="${backdropPath || posterPath}" alt="${displayTitle}" />` : '<i data-lucide="film"></i>'}
          </div>
          <div class="dl-modal-meta">
            <h4>${displayTitle}</h4>
            <div class="dl-modal-tags">
              <span class="dl-tag-badge dl-badge-res">1080p Full HD</span>
              <span class="dl-tag-badge dl-badge-cat">${currentCategory === 'dubbed' ? 'Türkçe Dublaj' : 'Türkçe Altyazı'}</span>
              ${downloaded ? '<span class="dl-tag-badge dl-badge-ready"><i data-lucide="check-circle-2" style="width:12px;height:12px"></i> İndirildi</span>' : ''}
            </div>
          </div>
        </div>

        ${downloaded ? `
          <div class="dl-downloaded-box">
            <div class="dl-box-icon"><i data-lucide="shield-check" style="width:24px;height:24px;color:#10b981"></i></div>
            <div class="dl-box-text">
              <strong>Bu içerik cihazınızda çevrimdışı kayıtlı!</strong>
              <p>İnternet bağlantınız olmasa dahi kesintisiz olarak izleyebilirsiniz.</p>
            </div>
          </div>
          <div class="dl-card-actions" style="display:grid; grid-template-columns: 1fr 1fr; gap:0.6rem; margin-top: 0.5rem;">
            <button type="button" class="btn-primary dl-btn-play-offline" id="btn-dl-play-offline" style="padding:0.75rem 1rem; border-radius:12px; display:flex; align-items:center; justify-content:center; gap:0.5rem; font-weight:700;">
              <i data-lucide="play" style="width:16px;height:16px;fill:currentColor"></i>
              <span>İnternetsiz Oynat</span>
            </button>
            <button type="button" class="btn-secondary dl-btn-delete-offline" id="btn-dl-delete-offline" style="padding:0.75rem 1rem; border-radius:12px; display:flex; align-items:center; justify-content:center; gap:0.5rem; color:#ef4444; border-color:rgba(239,68,68,0.3); font-weight:700;">
              <i data-lucide="trash-2" style="width:16px;height:16px"></i>
              <span>Cihazdan Sil</span>
            </button>
          </div>
        ` : ''}

        ${streams.length > 1 ? `
          <div class="dl-stream-selector-group">
            <label class="dl-selector-label"><i data-lucide="server" style="width:13px;height:13px"></i> Yayın / İndirme Hattı:</label>
            <div class="dl-stream-chips">
              ${streams.map((s, idx) => `
                <button type="button" class="dl-stream-chip ${idx === selectedStreamIndex ? 'active' : ''}" data-stream-idx="${idx}">
                  ${s.displayName || `Hat ${idx + 1}`}
                  ${s.isDirectVideo ? ' • MP4' : ''}
                </button>
              `).join('')}
            </div>
          </div>
        ` : ''}

        ${!selectedStream && !downloaded ? `
          <div class="dl-no-stream-warning">
            <i data-lucide="alert-circle" style="width:20px;height:20px;color:#dfff76"></i>
            <p>Bu bölüm için şu anda doğrudan indirilebilir hat taranıyor. Lütfen birkaç saniye sonra tekrar deneyin veya oynatıcıdan başka bir hat seçin.</p>
          </div>
        ` : ''}

        ${selectedStream ? `
          <div class="dl-options-container">
            <div class="dl-option-card">
              <div class="dl-card-icon-wrap" style="background:rgba(59,130,246,0.15); color:#60a5fa; border:1px solid rgba(59,130,246,0.3);">
                <i data-lucide="folder-down" style="width:20px;height:20px"></i>
              </div>
              <div class="dl-card-content">
                <h5>${isDesktop ? 'Bilgisayara Kaydet (İndirilenler Klasörü)' : 'Cihaz Hafızasına İndir (/Download)'}</h5>
                <p>${isDesktop
                  ? 'Doğrudan MP4 hatlarını Windows/Linux İndirilenler klasörüne dosya olarak indirir (HLS hatlar için aşağıdaki Uygulama İçi İndir seçeneğini kullanın).'
                  : 'VLC, MX Player, 1DM, ADM veya telefon tarayıcınız ile doğrudan cihaz hafızasına kaydeder.'}</p>
                <div class="dl-card-actions">
                  <button type="button" class="btn-primary dl-btn-native-download" id="btn-dl-native-start" style="padding:0.55rem 1rem; border-radius:10px; display:inline-flex; align-items:center; gap:0.4rem; font-weight:700; background:linear-gradient(135deg,#2563eb,#1d4ed8);">
                    <i data-lucide="download" style="width:14px;height:14px"></i>
                    <span>${isDesktop ? 'Bilgisayara İndir' : 'Cihaza İndir'}</span>
                  </button>
                  <button type="button" class="btn-secondary dl-btn-copy-url" id="btn-dl-copy-link" style="padding:0.55rem 0.85rem; border-radius:10px; display:inline-flex; align-items:center; gap:0.35rem; font-size:0.78rem;">
                    <i data-lucide="copy" style="width:13px;height:13px"></i>
                    <span>Bağlantıyı Kopyala</span>
                  </button>
                  <button type="button" class="btn-secondary dl-btn-external-play" id="btn-dl-external-play" style="padding:0.55rem 0.85rem; border-radius:10px; display:inline-flex; align-items:center; gap:0.35rem; font-size:0.78rem;${hariciOynaticiMusaitMi() ? '' : ' visibility:hidden;'}">
                    <i data-lucide="external-link" style="width:13px;height:13px"></i>
                    <span>Harici Oynatıcıda Aç</span>
                  </button>
                </div>
              </div>
            </div>

            <div class="dl-option-card ${downloaded ? 'is-disabled-card' : ''}">
              <div class="dl-card-icon-wrap" style="background:rgba(16,185,129,0.15); color:#34d399; border:1px solid rgba(16,185,129,0.3);">
                <i data-lucide="download-cloud" style="width:20px;height:20px"></i>
              </div>
              <div class="dl-card-content">
                <h5>Uygulama İçi Çevrimdışı İndir</h5>
                <p>CinePulse diske/hafızaya kaydeder (HLS ve MP4 destekli). İnternetiniz olmadığında 'İndirilenler' sekmesinden izleyebilirsiniz.</p>
                ${isCurrentlyDownloading ? `
                  <div class="dl-progress-box">
                    <div class="dl-progress-info">
                      <span>İndiriliyor: %${activeDownloadProgress.percent}</span>
                      <span>${activeDownloadProgress.loaded > 0 ? formatBytes(activeDownloadProgress.loaded) : ''}</span>
                    </div>
                    <div class="dl-progress-track">
                      <div class="dl-progress-bar" style="width: ${activeDownloadProgress.percent}%;"></div>
                    </div>
                    <button type="button" class="dl-btn-cancel" id="btn-dl-cancel-download">
                      <i data-lucide="x" style="width:13px;height:13px"></i> İndirmeyi İptal Et
                    </button>
                  </div>
                ` : downloaded ? `
                  <span class="dl-status-downloaded-label"><i data-lucide="check" style="width:13px;height:13px"></i> Zaten İndirildi</span>
                ` : `
                  <button type="button" class="btn-primary dl-btn-offline-start" id="btn-dl-offline-start" style="padding:0.55rem 1rem; border-radius:10px; display:inline-flex; align-items:center; gap:0.4rem; font-weight:700; background:linear-gradient(135deg,#059669,#10b981);">
                    <i data-lucide="${iconSave}" style="width:14px;height:14px"></i>
                    <span>Uygulama İçi İndir</span>
                  </button>
                `}
              </div>
            </div>
          </div>
        ` : ''}
      `;

      ctx.renderPlayerIcons(body);

      body.querySelectorAll('.dl-stream-chip').forEach((chip) => {
        chip.addEventListener('click', () => {
          selectedStreamIndex = parseInt(chip.getAttribute('data-stream-idx'), 10) || 0;
          renderDownloadBody();
        });
      });

      body.querySelector('#btn-dl-play-offline')?.addEventListener('click', async () => {
        popover.classList.add('hidden');
        try {
          const offlineUrl = await getDownloadedPlaybackUrl(ctx.tmdbId, sNum, epNum);
          if (!offlineUrl) throw new Error('İndirilen video açılamadı.');
          ctx.openPlayerModal({
            type: isTargetSeries ? 'tv' : 'movie',
            tmdbId: ctx.tmdbId,
            title: displayTitle,
            seriesTitle: ctx.cleanSeriesName,
            season: sNum || 1,
            episode: epNum || 1,
            posterPath: ctx.posterPath,
            backdropPath: ctx.getBackdropPath(),
            offlinePlaybackUrl: offlineUrl,
            offlineMediaKind: 'hls',
          });
        } catch (err) {
          showToast(err?.message || 'İndirilen içerik açılamadı.', 'error');
        }
      });

      body.querySelector('#btn-dl-delete-offline')?.addEventListener('click', async () => {
        const ok = await showAppConfirm({
          title: 'İndirilen İçeriği Sil',
          message: `“${displayTitle}” cihazdan silinsin mi?`,
          confirmText: 'Sil',
          cancelText: 'Vazgeç',
          danger: true
        });
        if (!ok) return;
        await deleteOfflineMedia(ctx.tmdbId, sNum, epNum);
        showToast('İndirilen içerik silindi.', 'success');
        refreshOfflineDownloadButton();
        renderDownloadBody();
      });

      body.querySelector('#btn-dl-native-start')?.addEventListener('click', async () => {
        if (!selectedStream) return;
        const btn = body.querySelector('#btn-dl-native-start');
        try {
          const resolved = await ctx.resolveDirectStream(selectedStream.server || { streamUrl: selectedStream.streamUrl }) || selectedStream.server;
          const downloadUrl = ctx.getStreamSafeUrl(resolved) || selectedStream.streamUrl;
          if (!downloadUrl || downloadUrl.startsWith('magnet:')) throw new Error('Bu kaynak doğrudan dosya indirmeyi desteklemiyor.');
          if (isDesktopApp() && typeof window.CinePulseDesktop?.saveDirectDownload === 'function') {
            if (btn) btn.disabled = true;
            showToast('Dosya indirilenler klasörüne kaydediliyor...', 'info');
            const res = await window.CinePulseDesktop.saveDirectDownload({ url: downloadUrl, filename });
            if (!res?.ok) throw new Error(res?.error || 'Bilgisayara indirme başarısız.');
            showToast('Video İndirilenler klasörüne kaydedildi.', 'success');
            return;
          }
          showToast('İndirme başlatılıyor...', 'info');
          triggerNativeDeviceDownload(downloadUrl, filename);
        } catch (err) {
          showToast(err?.message || 'Kaynak indirme bağlantısına çözümlenemedi.', 'error');
        } finally {
          if (btn) btn.disabled = false;
        }
      });

      body.querySelector('#btn-dl-copy-link')?.addEventListener('click', async () => {
        if (!selectedStream) return;
        try {
          const directUrl = typeof selectedStream.streamUrl === 'string' && selectedStream.streamUrl.startsWith('/api/')
            ? apiUrl(selectedStream.streamUrl)
            : selectedStream.streamUrl;
          await navigator.clipboard.writeText(directUrl);
          showToast('İndirme bağlantısı kopyalandı.', 'success');
        } catch (_) {
          showToast('Bağlantı kopyalanamadı.', 'error');
        }
      });

      body.querySelector('#btn-dl-external-play')?.addEventListener('click', async () => {
        if (!selectedStream) return;
        const ok = await hariciOynaticidaAc(selectedStream, { baslangicSn: ctx.videoElemani()?.currentTime || 0 });
        showToast(
          ok ? 'Harici oynatıcıda açıldı.' : 'Harici oynatıcı bulunamadı (mpv/VLC kurulu mu?).',
          ok ? 'success' : 'error',
        );
      });

      body.querySelector('#btn-dl-offline-start')?.addEventListener('click', async () => {
        if (!selectedStream) return;
        if (isDownloadingOffline) {
          showToast('Şu anda başka bir indirme devam ediyor.', 'info');
          return;
        }

        isDownloadingOffline = true;
        activeDownloadTargetKey = downloadKey;
        activeDownloadAbortController = new AbortController();
        activeDownloadProgress = { percent: 1, loaded: 0, status: 'Başlatılıyor...' };
        notifyNativeDownloadStart(displayTitle);
        refreshOfflineDownloadButton();
        renderDownloadBody();

        showToast(`Çevrimdışı indirme başladı: ${displayTitle}`, 'info');

        try {
          const resolved = await ctx.resolveDirectStream(selectedStream.server || { streamUrl: selectedStream.streamUrl }) || selectedStream.server;
          const downloadUrl = ctx.getStreamSafeUrl(resolved) || selectedStream.streamUrl;
          if (!downloadUrl || downloadUrl.startsWith('magnet:')) throw new Error('Bu kaynak uygulama içi indirme için doğrudan video sunmuyor.');
          await startOfflineDownload({
            tmdbId: ctx.tmdbId,
            type: isTargetSeries ? 'tv' : 'movie',
            title: displayTitle,
            seriesTitle: isTargetSeries ? ctx.cleanSeriesName : '',
            poster: ctx.posterPath,
            backdrop: ctx.getBackdropPath(),
            season: sNum,
            episode: epNum,
            streamUrl: downloadUrl,
          }, (prog) => {
            activeDownloadProgress = prog;
            notifyNativeDownloadProgress(displayTitle, prog);
            const bar = body.querySelector('.dl-progress-bar');
            const infoSpan = body.querySelector('.dl-progress-info span:first-child');
            const sizeSpan = body.querySelector('.dl-progress-info span:last-child');
            if (bar) bar.style.width = `${prog.percent}%`;
            if (infoSpan) infoSpan.textContent = `İndiriliyor: %${prog.percent}`;
            if (sizeSpan && prog.loaded > 0) sizeSpan.textContent = formatBytes(prog.loaded);
            refreshOfflineDownloadButton();
          }, activeDownloadAbortController.signal);

          notifyNativeDownloadFinished(true, 'Çevrimdışı izlemek için hazır');
          showToast(`“${displayTitle}” kaydedildi! İndirilenler sekmesinden internetsiz izleyebilirsiniz.`, 'success');
        } catch (err) {
          notifyNativeDownloadFinished(false, err?.message === 'İndirme iptal edildi' ? 'İndirme iptal edildi' : (err?.message || 'İndirme tamamlanamadı'));
          if (err.message !== 'İndirme iptal edildi') {
            console.error('[Download] Failed:', err);
            showToast(err?.message || 'İndirme tamamlanamadı. Başka bir hat deneyin.', 'error');
          } else {
            showToast('İndirme iptal edildi.', 'info');
          }
        } finally {
          isDownloadingOffline = false;
          activeDownloadTargetKey = null;
          activeDownloadAbortController = null;
          refreshOfflineDownloadButton();
          renderDownloadBody();
        }
      });

      body.querySelector('#btn-dl-cancel-download')?.addEventListener('click', () => {
        if (activeDownloadAbortController) activeDownloadAbortController.abort();
      });
    };

    renderDownloadBody();
  }

  async function downloadCurrentMediaDirectly() {
    const season = ctx.isSeries ? ctx.getCurrentSeason() : null;
    const episode = ctx.isSeries ? ctx.getCurrentEpisode() : null;
    const currentCategory = ctx.getCurrentCategory();
    const downloadKey = getItemOfflineKey(season, episode);
    if (isDownloadingOffline) {
      showToast('Bir indirme zaten devam ediyor.', 'info');
      return;
    }

    isDownloadingOffline = true;
    activeDownloadTargetKey = downloadKey;
    activeDownloadAbortController = new AbortController();
    activeDownloadProgress = { percent: 0, loaded: 0, total: 0, speedBytesPerSecond: 0, updatedAt: Date.now(), status: 'Kaynak aranıyor...' };
    notifyNativeDownloadStart(ctx.getDisplayTitle());
    refreshOfflineDownloadButton();
    showToast(`“${ctx.getDisplayTitle()}” için indirme başlatılıyor…`, 'info');

    let completed = false;
    let lastError = null;
    try {
      let streams = getAllDownloadableStreams();
      if (streams.length === 0 && ctx.isSeries) {
        try {
          const episodeSources = await ctx.fetchDizisolEpisodeSources({
            titles: [ctx.cleanSeriesName, ctx.seriesTitle, ctx.originalTitle].filter(Boolean),
            seriesTitle: ctx.cleanSeriesName,
            originalTitle: ctx.originalTitle,
            season,
            episode,
            tmdbId: ctx.tmdbId,
            isDub: currentCategory === 'dubbed',
          });
          streams = (episodeSources || []).map((server) => ({
            server,
            streamUrl: ctx.getStreamSafeUrl(server),
            displayName: server.displayName || server.name || 'Atlas',
            isDirectVideo: Boolean(server.isDirectVideo),
            isHls: Boolean(server.isHls),
            category: currentCategory,
          })).filter((stream) => stream.streamUrl);
        } catch (_) {}
      }

      const candidates = streams
        .filter((item) => item && !item.isTorrent)
        .filter((item, index, list) => list.findIndex((other) => other.streamUrl === item.streamUrl) === index);
      if (candidates.length === 0) throw new Error('Bu bölüm için indirilebilir yayın bulunamadı.');

      let transferStarted = false;
      const activeServers = ctx.getActiveServers();
      const curPlaying = activeServers[ctx.getCurrentServerIndex()];
      for (const stream of candidates.slice(0, 5)) {
        if (activeDownloadAbortController.signal.aborted) throw new Error('İndirme iptal edildi');
        try {
          activeDownloadProgress = { ...activeDownloadProgress, status: `${getAnonymousSourceLabel(stream.server || {}, candidates.map((c) => c.server).filter(Boolean))} deneniyor...` };
          refreshOfflineDownloadButton();
          const isCurrentPlayingSource = stream.server === curPlaying;
          const resolved = isCurrentPlayingSource
            ? stream.server
            : (await ctx.resolveDirectStream(stream.server || { streamUrl: stream.streamUrl }) || stream.server);
          const downloadUrl = ctx.getStreamSafeUrl(resolved) || stream.streamUrl;
          if (!downloadUrl || downloadUrl.startsWith('magnet:')) throw new Error('Torrent kaynağı doğrudan indirilemez.');
          await startOfflineDownload({
            tmdbId: ctx.tmdbId,
            type: ctx.isSeries ? 'tv' : 'movie',
            title: ctx.isSeries ? `${ctx.cleanSeriesName} · ${season}. Sezon ${episode}. Bölüm` : ctx.cleanSeriesName,
            seriesTitle: ctx.isSeries ? ctx.cleanSeriesName : '',
            poster: ctx.posterPath,
            backdrop: ctx.getBackdropPath(),
            season,
            episode,
            streamUrl: downloadUrl,
          }, (progress) => {
            const previous = activeDownloadProgress;
            const now = Date.now();
            const elapsedSeconds = Math.max(0.1, (now - (previous.updatedAt || now)) / 1000);
            const bytesDelta = Math.max(0, Number(progress.loaded || 0) - Number(previous.loaded || 0));
            const measuredSpeed = bytesDelta / elapsedSeconds;
            activeDownloadProgress = {
              ...progress,
              speedBytesPerSecond: measuredSpeed > 0
                ? (previous.speedBytesPerSecond ? previous.speedBytesPerSecond * 0.65 + measuredSpeed * 0.35 : measuredSpeed)
                : previous.speedBytesPerSecond,
              updatedAt: now,
            };
            notifyNativeDownloadProgress(ctx.getDisplayTitle(), activeDownloadProgress);
            if (Number(progress.loaded) > 0 || Number(progress.percent) > 5) transferStarted = true;
            refreshOfflineDownloadButton();
          }, activeDownloadAbortController.signal);
          completed = true;
          notifyNativeDownloadFinished(true, 'Çevrimdışı izlemek için hazır');
          showToast(`“${ctx.getDisplayTitle()}” indirildi. İndirilenler bölümünden çevrimdışı izleyebilirsin.`, 'success');
          break;
        } catch (err) {
          if (err?.message === 'İndirme iptal edildi') throw err;
          lastError = err;
          console.warn(`[Download] ${stream.displayName || 'Kaynak'} başarısız; sıradaki kaynak deneniyor.`, err);
          if (transferStarted) break;
        }
      }

      if (!completed) throw lastError || new Error('Bu kaynaklardan indirilebilir video alınamadı.');
    } catch (err) {
      notifyNativeDownloadFinished(false, err?.message === 'İndirme iptal edildi' ? 'İndirme iptal edildi' : (err?.message || 'İndirme tamamlanamadı'));
      if (err?.message !== 'İndirme iptal edildi') {
        console.error('[Download] Direct download failed:', err);
        showToast(err?.message || 'İndirme başlatılamadı. Kaynak indirilebilir biçimde değil.', 'error');
      }
    } finally {
      isDownloadingOffline = false;
      activeDownloadTargetKey = null;
      activeDownloadAbortController = null;
      refreshOfflineDownloadButton();
    }
  }

  return {
    getAllDownloadableStreams,
    findDownloadableStream,
    refreshOfflineDownloadButton,
    openDownloadModal,
    downloadCurrentMediaDirectly,
    isDownloading: () => isDownloadingOffline,
    abortDownload: () => { try { activeDownloadAbortController?.abort?.(); } catch (_) {} },
  };
}

