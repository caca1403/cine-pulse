/* CinePulse Desktop preload — renderer'a minimal, guvenli kopru.
 * platformBridge.js buradaki window.CinePulseDesktop bayragini gorur. */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('CinePulseDesktop', {
  isDesktop: true,
  versions: {
    chrome: process.versions.chrome || '',
    electron: process.versions.electron || '',
    node: process.versions.node || ''
  },
  getApiConfig: () => ipcRenderer.sendSync('cinepulse:get-api-config'),
  // Gizli WebView cozumu: Cloudflare'li sayfayi ghost window'da acar,
  // cozulmus HTML + cookie'leri dondurur.
  ghostResolve: (url, opts) =>
    ipcRenderer.invoke('cinepulse:ghost-resolve', url, opts || {}),
  // Genel ag yakalama cozucusu: gizli pencerede m3u8/mpd/mp4 + basliklari yakalar.
  sniffStream: (url, opts) =>
    ipcRenderer.invoke('cinepulse:sniff-stream', url, opts || {}),
  // Domain-bagimsiz evrensel arama: gizli pencerede canli sayfa URL'lerini bulur.
  searchPages: (query, opts) =>
    ipcRenderer.invoke('cinepulse:search-pages', query, opts || {}),
  // Birincil hdfilmcehennemi cozucusu: tek sicak oturumda arama + CloseLoad & Rapidrame yakalar.
  resolveHdfcDomain: (opts) =>
    ipcRenderer.invoke('cinepulse:resolve-hdfc-domain', opts || {}),
  resolveHdfcNl: (opts) =>
    ipcRenderer.invoke('cinepulse:resolve-hdfc-nl', opts || {}),
  presearchHdfcNl: (opts) =>
    ipcRenderer.invoke('cinepulse:presearch-hdfc-nl', opts || {}),
  cancelHdfcNl: (requestId) =>
    ipcRenderer.invoke('cinepulse:cancel-hdfc-nl', requestId),
  onHdfcStream: (cb) => {
    const fn = (_e, data) => { try { cb(data); } catch (_) {} };
    ipcRenderer.on('cinepulse:hdfc-stream', fn);
    return () => ipcRenderer.removeListener('cinepulse:hdfc-stream', fn);
  },
  // Chromium ag yigini ile fetch (Node proxy CF 403 aldiginda).
  netFetch: (url, opts) =>
    ipcRenderer.invoke('cinepulse:net-fetch', url, opts || {}),
  // Canli eklenti motoru icin dogrudan Node fetch (adblock/CORS/forbidden-header engeli sifir).
  motorFetch: (url, opts) =>
    ipcRenderer.invoke('cinepulse:motor-fetch', url, opts || {}),
  // Kalici magaza: eklenti ac/kapa, pencere disi ayarlar (userData'da durur).
  storeGet: (key, fallback = null) =>
    ipcRenderer.invoke('cinepulse:store-get', key, fallback),
  storeSet: (key, value) => ipcRenderer.invoke('cinepulse:store-set', key, value),
  // Sistem tanılaması & servis kontrolü (Kurulum sihirbazı)
  getSystemInfo: () => ipcRenderer.invoke('cinepulse:get-system-info'),
  restartSidecar: () => ipcRenderer.invoke('cinepulse:restart-sidecar'),
  // Kurulum penceresi köprüsü (eksik bağımlılıklar için)
  setupOnProgress: (cb) => {
    const h = (_e, data) => { try { cb(data); } catch (_) {} };
    ipcRenderer.on('cinepulse:setup-progress', h);
    return () => ipcRenderer.removeListener('cinepulse:setup-progress', h);
  },
  setupAction: (action) => ipcRenderer.invoke('cinepulse:setup-action', action),
  // Masaüstü otomatik güncelleme (APK akışıyla aynı version.json)
  checkDesktopUpdate: (manual) => ipcRenderer.invoke('cinepulse:check-desktop-update', manual !== false),
  fetchUpdateManifest: () => ipcRenderer.invoke('cinepulse:fetch-update-manifest'),
  downloadAndInstallUpdate: (payload) => ipcRenderer.invoke('cinepulse:download-and-install-update', payload || {}),
  onUpdateProgress: (cb) => {
    const h = (_e, data) => { try { cb(data); } catch (_) {} };
    ipcRenderer.on('cinepulse:update-progress', h);
    return () => ipcRenderer.removeListener('cinepulse:update-progress', h);
  },
  onDesktopUpdateAvailable: (cb) => {
    const h = (_e, data) => { try { cb(data); } catch (_) {} };
    ipcRenderer.on('cinepulse:desktop-update-available', h);
    return () => ipcRenderer.removeListener('cinepulse:desktop-update-available', h);
  },
  // Masaüstü çevrimdışı disk depolaması & doğrudan indirme
  offlinePut: (payload) => ipcRenderer.invoke('cinepulse:offline-put', payload || {}),
  offlineGet: (payload) => ipcRenderer.invoke('cinepulse:offline-get', payload || {}),
  offlineDelete: (payload) => ipcRenderer.invoke('cinepulse:offline-delete', payload || {}),
  getDiskStorageInfo: () => ipcRenderer.invoke('cinepulse:get-disk-storage'),
  openOfflineFolder: () => ipcRenderer.invoke('cinepulse:open-offline-folder'),
  saveDirectDownload: (payload) => ipcRenderer.invoke('cinepulse:save-direct-download', payload || {}),
  onDirectDownloadProgress: (cb) => {
    const h = (_e, data) => { try { cb(data); } catch (_) {} };
    ipcRenderer.on('cinepulse:direct-download-progress', h);
    return () => ipcRenderer.removeListener('cinepulse:direct-download-progress', h);
  },
  openReleasePage: () => ipcRenderer.invoke('cinepulse:open-release-page'),
  openExternalPlayer: (url, opts) => ipcRenderer.invoke('cinepulse:open-external-player', url, opts || {}),
  openVerificationPlayer: (options) => ipcRenderer.invoke('cinepulse:verification-player-open', options),
  positionVerificationPlayer: (options) => ipcRenderer.invoke('cinepulse:verification-player-bounds', options),
  closeVerificationPlayer: (requestId) => ipcRenderer.invoke('cinepulse:verification-player-close', requestId),
  onVerificationPlayerResolved: (callback) => {
    const handler = (_event, result) => callback(result);
    ipcRenderer.on('cinepulse:verification-player-resolved', handler);
    return () => ipcRenderer.removeListener('cinepulse:verification-player-resolved', handler);
  }
});
