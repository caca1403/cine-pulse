import { apiUrl } from '../altyapi/apiOrigin.js';

/* ==========================================================================
   CinePulse Studio - Offline Media Download Manager
   - Client-side offline downloads using CacheStorage + IndexedDB
   - Progress tracking, storage management, and offline video stream playback
   - Seamlessly plays downloaded movies/episodes without internet connection
   ========================================================================== */

const DB_NAME = 'cinepulse_offline_db';
const DB_VERSION = 1;
const STORE_NAME = 'downloads';
const CACHE_NAME = 'cinepulse-offline-media-v1';

let dbInstance = null;
let activeOfflineObjectUrls = [];
const activeOfflinePosterUrls = new Map();
const pendingOfflinePosterJobs = new Map();
const activeDownloads = new Map();
const activeDownloadControllers = new Map();
let lastProgressEmitAt = 0;

function serializeDownloadEntry(entry) {
  if (!entry) return null;
  const { abortController, ...rest } = entry;
  return { ...rest };
}

function emitOfflineProgress(entry, force = false) {
  if (typeof window === 'undefined') return;
  const now = Date.now();
  if (!force && now - lastProgressEmitAt < 120) return;
  lastProgressEmitAt = now;
  window.dispatchEvent(new CustomEvent('cinepulse_offline_progress', {
    detail: { key: entry?.key || '', entry: serializeDownloadEntry(entry) }
  }));
}

export function getActiveOfflineDownloads() {
  return Array.from(activeDownloads.values())
    .map(serializeDownloadEntry)
    .sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0));
}

export function cancelOfflineDownload(key) {
  const ctrl = activeDownloadControllers.get(String(key || ''));
  if (ctrl) {
    try { ctrl.abort(); } catch (_) {}
    return true;
  }
  return false;
}

export function dismissOfflineDownloadEntry(key) {
  const k = String(key || '');
  const entry = activeDownloads.get(k);
  if (!entry || entry.state === 'downloading') return false;
  activeDownloads.delete(k);
  activeDownloadControllers.delete(k);
  emitOfflineProgress({ key: k, state: 'dismissed' }, true);
  return true;
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 120000) {
  const controller = new AbortController();
  const parentSignal = options.signal;
  const abortFromParent = () => controller.abort();
  if (parentSignal?.aborted) throw new Error('İndirme iptal edildi');
  parentSignal?.addEventListener('abort', abortFromParent, { once: true });
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err) {
    if (parentSignal?.aborted) throw new Error('İndirme iptal edildi');
    if (timedOut) throw new Error('Yayın kaynağı yanıt vermedi. İndirme durduruldu.');
    throw err;
  } finally {
    clearTimeout(timer);
    parentSignal?.removeEventListener('abort', abortFromParent);
  }
}

function getRecord(key) {
  return openDB().then(db => new Promise((resolve, reject) => {
    const req = db.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  }));
}

function hasDesktopOfflineStore() {
  return typeof window !== 'undefined'
    && typeof window.CinePulseDesktop?.offlinePut === 'function'
    && typeof window.CinePulseDesktop?.offlineGet === 'function'
    && typeof window.CinePulseDesktop?.offlineDelete === 'function';
}

function canUseCacheStorage() {
  return typeof window !== 'undefined' && 'caches' in window && /^https?:/i.test(window.location?.protocol || '');
}

function cacheRequest(key, index) {
  return new Request(new URL(`/__cinepulse_offline__/${encodeURIComponent(key)}/${index}`, location.origin));
}

function posterCacheRequest(key) {
  return new Request(new URL(`/__cinepulse_offline_posters__/${encodeURIComponent(key)}`, location.origin));
}

async function storeOfflineBlob({ cache = null, legacyRequest = null, key, name, blob, contentType = 'application/octet-stream' }) {
  if (hasDesktopOfflineStore()) {
    const ab = await blob.arrayBuffer();
    const res = await window.CinePulseDesktop.offlinePut({
      key,
      name,
      data: new Uint8Array(ab),
      contentType
    });
    if (!res?.ok) throw new Error(res?.error || 'Dosya diske yazılamadı.');
    return blob.size;
  }
  const targetCache = cache || (canUseCacheStorage() ? await caches.open(CACHE_NAME) : null);
  if (!targetCache || !legacyRequest) throw new Error('Çevrimdışı depolama alanı açılamadı.');
  await targetCache.put(legacyRequest, new Response(blob, {
    headers: {
      'Content-Type': contentType || 'application/octet-stream',
      'Content-Length': String(blob.size)
    }
  }));
  return blob.size;
}

async function readOfflineBlob({ cache = null, legacyRequest = null, key, name, mimeType = 'application/octet-stream' }) {
  if (hasDesktopOfflineStore()) {
    const res = await window.CinePulseDesktop.offlineGet({ key, name });
    if (!res?.ok || !res.data) return null;
    return new Blob([res.data], { type: mimeType });
  }
  const targetCache = cache || (canUseCacheStorage() ? await caches.open(CACHE_NAME) : null);
  if (!targetCache || !legacyRequest) return null;
  const matched = await targetCache.match(legacyRequest);
  return matched ? await matched.blob() : null;
}

function resolveOfflinePosterUrl(poster) {
  if (!poster || poster === 'null' || poster === 'undefined' || poster.startsWith('data:')) return '';
  if (/^https?:\/\//i.test(poster)) return poster;
  if (poster.startsWith('/api/')) return apiUrl(poster);
  return `https://image.tmdb.org/t/p/w342/${poster.replace(/^\/+/, '')}`;
}

async function cachePosterImage(cacheKey, poster) {
  if (!cacheKey || !poster || poster.startsWith('data:')) return false;
  if (pendingOfflinePosterJobs.has(cacheKey)) return pendingOfflinePosterJobs.get(cacheKey);
  const job = (async () => {
    if (hasDesktopOfflineStore()) {
      const existing = await window.CinePulseDesktop.offlineGet({ key: '_posters', name: `${cacheKey}.img` }).catch(() => null);
      if (existing?.ok && existing.data) return true;
    } else if (canUseCacheStorage()) {
      const cache = await caches.open(CACHE_NAME);
      const request = posterCacheRequest(cacheKey);
      if (await cache.match(request)) return true;
    } else {
      return false;
    }

    const imageUrl = resolveOfflinePosterUrl(poster);
    if (!imageUrl) return false;
    const attempts = [imageUrl];
    if (!imageUrl.startsWith(apiUrl('/'))) {
      attempts.push(apiUrl(`/api/img_proxy?url=${encodeURIComponent(imageUrl)}`));
    }
    for (const url of attempts) {
      try {
        const response = await fetchWithTimeout(url, { cache: 'no-store' }, 12000);
        const type = response.headers.get('content-type') || '';
        if (!response.ok || !type.startsWith('image/')) continue;
        if (hasDesktopOfflineStore()) {
          const blob = await response.blob();
          const ab = await blob.arrayBuffer();
          const put = await window.CinePulseDesktop.offlinePut({
            key: '_posters',
            name: `${cacheKey}.img`,
            data: new Uint8Array(ab),
            contentType: type
          });
          if (put?.ok) return true;
        } else {
          const cache = await caches.open(CACHE_NAME);
          await cache.put(posterCacheRequest(cacheKey), response.clone());
          return true;
        }
      } catch (_) {}
    }
    return false;
  })().finally(() => pendingOfflinePosterJobs.delete(cacheKey));
  pendingOfflinePosterJobs.set(cacheKey, job);
  return job;
}

export async function getOfflinePosterUrl(cacheKey, poster = '') {
  if (!cacheKey) return '';
  const activeUrl = activeOfflinePosterUrls.get(cacheKey);
  if (activeUrl) return activeUrl;
  try {
    if (hasDesktopOfflineStore()) {
      let res = await window.CinePulseDesktop.offlineGet({ key: '_posters', name: `${cacheKey}.img` });
      if ((!res?.ok || !res.data) && poster && navigator.onLine !== false) {
        await cachePosterImage(cacheKey, poster);
        res = await window.CinePulseDesktop.offlineGet({ key: '_posters', name: `${cacheKey}.img` });
      }
      if (!res?.ok || !res.data) return '';
      const url = URL.createObjectURL(new Blob([res.data], { type: 'image/jpeg' }));
      activeOfflinePosterUrls.set(cacheKey, url);
      return url;
    }
    if (!canUseCacheStorage()) return '';
    const cache = await caches.open(CACHE_NAME);
    let response = await cache.match(posterCacheRequest(cacheKey));
    if (!response && poster && navigator.onLine !== false) {
      await cachePosterImage(cacheKey, poster);
      response = await cache.match(posterCacheRequest(cacheKey));
    }
    if (!response) return '';
    const url = URL.createObjectURL(await response.blob());
    activeOfflinePosterUrls.set(cacheKey, url);
    return url;
  } catch (_) {
    return '';
  }
}

export function extractTargetAndRef(urlStr) {
  if (!urlStr || typeof urlStr !== 'string') return { target: null, ref: null };
  try {
    const raw = urlStr.startsWith('http') ? urlStr : `http://localhost${urlStr.startsWith('/') ? '' : '/'}${urlStr}`;
    const u = new URL(raw);
    const target = u.searchParams.get('url');
    const ref = u.searchParams.get('ref');
    return {
      // URLSearchParams already percent-decodes values. Decoding again corrupts
      // signed CDN URLs that contain encoded query parameters.
      target: target || null,
      ref: ref || null,
      ua: u.searchParams.get('ua') || null,
      origin: u.searchParams.get('origin') || null,
      headers: u.searchParams.get('headers') || null,
      token: u.searchParams.get('__cp_token') || null,
    };
  } catch (_) {
    return { target: null, ref: null };
  }
}

function buildProxyUrl(targetUrl, { ref = null, ua = null, origin = null, headers = null } = {}, download = false) {
  const parts = [`url=${encodeURIComponent(targetUrl)}`];
  if (ref) parts.push(`ref=${encodeURIComponent(ref)}`);
  if (ua) parts.push(`ua=${encodeURIComponent(ua)}`);
  if (origin) parts.push(`origin=${encodeURIComponent(origin)}`);
  if (headers) parts.push(`headers=${encodeURIComponent(headers)}`);
  if (download) parts.push('download=1');
  return apiUrl(`/api/hls_proxy?${parts.join('&')}`);
}

// Android WebView's StorageManager/StatFs bridge reports real device storage.
// Browsers intentionally expose only origin quota, so use that as a fallback.
export async function getDeviceStorageInfo() {
  try {
    const nativeInfo = window.CinePulseNative?.getDeviceStorageInfo?.();
    if (nativeInfo) {
      const parsed = JSON.parse(nativeInfo);
      if (Number.isFinite(parsed.total) && Number.isFinite(parsed.free)) return parsed;
    }
  } catch (_) {}
  try {
    const deskInfo = await window.CinePulseDesktop?.getDiskStorageInfo?.();
    if (deskInfo && Number.isFinite(deskInfo.total) && Number.isFinite(deskInfo.free) && deskInfo.total > 0) {
      return deskInfo;
    }
  } catch (_) {}
  try {
    const { quota = 0, usage = 0 } = await navigator.storage.estimate();
    return { total: quota, free: Math.max(0, quota - usage), isOriginQuota: true };
  } catch (_) {
    return { total: 0, free: 0, isOriginQuota: true };
  }
}

export function resolvePlaylistUrl(uri, baseUrl) {
  const cleanUri = (uri || '').trim();
  if (!cleanUri) return '';
  if (cleanUri.startsWith('/api/hls_proxy?')) return apiUrl(cleanUri);
  if (/^https?:\/\//i.test(cleanUri) && cleanUri.includes('/api/hls_proxy?')) return cleanUri;
  try {
    const parsed = extractTargetAndRef(baseUrl);
    const resolvedUpstream = new URL(cleanUri, parsed.target || baseUrl).href;
    if (resolvedUpstream.includes('/api/hls_proxy?')) {
      const inner = extractTargetAndRef(resolvedUpstream);
      if (inner.target) return buildProxyUrl(inner.target, inner);
      return apiUrl(new URL(resolvedUpstream).pathname + new URL(resolvedUpstream).search);
    }
    return buildProxyUrl(resolvedUpstream, parsed);
  } catch (_) {
    return cleanUri;
  }
}

function getOfflineFetchUrl(streamUrl, customHeaders = null) {
  if (!streamUrl || typeof streamUrl !== 'string') return streamUrl;
  if (streamUrl.startsWith('/api/hls_proxy?')) {
    const inner = extractTargetAndRef(streamUrl);
    if (inner.target) return buildProxyUrl(inner.target, inner);
    return apiUrl(streamUrl);
  }
  if (streamUrl.startsWith('/api/')) return apiUrl(streamUrl);
  if (!/^https?:\/\//i.test(streamUrl)) return streamUrl;
  const parsed = extractTargetAndRef(streamUrl);
  if (customHeaders && typeof customHeaders === 'object') {
    const ref = customHeaders.Referer || customHeaders.referer || null;
    const ua = customHeaders['User-Agent'] || customHeaders['user-agent'] || null;
    const origin = customHeaders.Origin || customHeaders.origin || null;
    if (ref && !parsed.ref) parsed.ref = ref;
    if (ua && !parsed.ua) parsed.ua = ua;
    if (origin && !parsed.origin) parsed.origin = origin;
    const extraKeys = Object.keys(customHeaders).filter(k => !/^(referer|user-agent|origin)$/i.test(k));
    if (extraKeys.length && !parsed.headers) {
      const extra = {};
      extraKeys.forEach(k => { extra[k] = customHeaders[k]; });
      parsed.headers = JSON.stringify(extra);
    }
  }
  const targetUrl = parsed.target || streamUrl;
  const isHls = /\.m3u8(?:[?#]|$)/i.test(targetUrl);
  return buildProxyUrl(targetUrl, parsed, !isHls);
}

/**
 * Triggers native download on Android device (via DownloadListener / 1DM / ADM / Browser)
 */
export function triggerNativeDeviceDownload(streamUrl, filename = 'video.mp4') {
  if (!streamUrl) return false;
  
  const downloadUrl = typeof streamUrl === 'string' && streamUrl.startsWith('/api/')
    ? apiUrl(streamUrl)
    : streamUrl;

  try {
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.setAttribute('download', filename);
    a.setAttribute('target', '_blank');
    a.rel = 'noopener noreferrer';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { try { a.remove(); } catch (_) {} }, 1000);
    return true;
  } catch (_) {
    try {
      window.open(downloadUrl, '_system');
      return true;
    } catch (_) {
      window.location.href = downloadUrl;
      return true;
    }
  }
}

async function saveHlsResource(cache, key, index, url, onProgress, progress, signal = null) {
  if (signal?.aborted) throw new Error('İndirme iptal edildi');
  let response = null;
  const parsedProxy = extractTargetAndRef(url);
  const attempts = [];

  // Go through CinePulse's same-origin API relay so provider CORS restrictions
  // cannot send users out of the app or prevent saving segments offline.
  const fullUrl = url.startsWith('/api/') ? apiUrl(url) : url;
  attempts.push(fullUrl);
  if (parsedProxy.target && /^https?:\/\//i.test(parsedProxy.target)) {
    attempts.push(buildProxyUrl(parsedProxy.target, parsedProxy));
  } else if (!url.includes('/api/hls_proxy')) {
    attempts.push(getOfflineFetchUrl(url));
  }

  let lastError = null;
  for (let attempt = 0; attempt < attempts.length; attempt++) {
    if (signal?.aborted) throw new Error('İndirme iptal edildi');
    const targetUrl = attempts[attempt];
    try {
      response = await fetchWithTimeout(targetUrl, { cache: 'no-store', signal });
      if (response && response.ok) break;
    } catch (err) {
      if (err.name === 'AbortError' || signal?.aborted) throw new Error('İndirme iptal edildi');
      lastError = err;
      if (attempt < attempts.length - 1) {
        await new Promise(r => setTimeout(r, 250 * (attempt + 1)));
      }
    }
  }
  if (!response || !response.ok) {
    throw new Error(`Bölüm parçası indirilemedi (HTTP ${response?.status || lastError?.message || 'ağ hatası'})`);
  }
  const blob = await response.blob();
  await storeOfflineBlob({
    cache,
    legacyRequest: hasDesktopOfflineStore() ? null : cacheRequest(key, index),
    key,
    name: `res_${index}.bin`,
    blob,
    contentType: response.headers.get('content-type') || 'application/octet-stream'
  });
  progress.loaded += blob.size;
  progress.done += 1;
  const livePct = progress.count > 0 ? Math.min(98, Math.max(5, Math.round((progress.done / progress.count) * 100))) : 0;
  onProgress({ percent: livePct, loaded: progress.loaded, total: 0, done: progress.done, count: progress.count, status: `${progress.done}/${progress.count} parça alındı` });
  return blob.size;
}

function pickMasterAudioVariant(text, baseUrl, preferredGroupId = '') {
  const lines = text.split(/\r?\n/);
  const audios = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith('#EXT-X-MEDIA:') || !/TYPE=AUDIO/i.test(line)) continue;
    const uriM = line.match(/URI="([^"]+)"/i);
    if (!uriM) continue;
    const groupM = line.match(/GROUP-ID="([^"]+)"/i);
    const groupId = groupM ? groupM[1] : '';
    if (preferredGroupId && groupId && groupId !== preferredGroupId) continue;
    const langM = line.match(/LANGUAGE="([^"]+)"/i);
    const nameM = line.match(/NAME="([^"]+)"/i);
    const lang = (langM ? langM[1] : '').toLowerCase();
    const name = (nameM ? nameM[1] : '').toLowerCase();
    const isDefault = /DEFAULT=YES/i.test(line);
    const isTr = /^(tr|tur)/.test(lang) || /t[uü]rk|dublaj|\btr\b/.test(name);
    audios.push({
      url: resolvePlaylistUrl(uriM[1].trim(), baseUrl),
      groupId: groupId || 'aud',
      lang: lang || (isTr ? 'tr' : 'und'),
      name: nameM ? nameM[1] : (isTr ? 'Türkçe' : 'Ses'),
      isDefault,
      isTr
    });
  }
  if (!audios.length) return null;
  audios.sort((a, b) => {
    if (a.isTr !== b.isTr) return a.isTr ? -1 : 1;
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return 0;
  });
  return audios[0];
}

function pickMasterSubtitleVariant(text, baseUrl) {
  const lines = text.split(/\r?\n/);
  const subs = [];
  for (const raw of lines) {
    const line = raw.trim();
    if (!line.startsWith('#EXT-X-MEDIA:') || !/TYPE=SUBTITLES/i.test(line)) continue;
    const uriM = line.match(/URI="([^"]+)"/i);
    if (!uriM) continue;
    const groupM = line.match(/GROUP-ID="([^"]+)"/i);
    const langM = line.match(/LANGUAGE="([^"]+)"/i);
    const nameM = line.match(/NAME="([^"]+)"/i);
    const lang = (langM ? langM[1] : '').toLowerCase();
    const name = (nameM ? nameM[1] : '').toLowerCase();
    const isTr = /^(tr|tur)/.test(lang) || /t[uü]rk|\btr\b/.test(name);
    const isDefault = /DEFAULT=YES/i.test(line);
    subs.push({
      url: resolvePlaylistUrl(uriM[1].trim(), baseUrl),
      groupId: groupM ? groupM[1] : 'subs',
      lang: lang || (isTr ? 'tr' : 'und'),
      name: nameM ? nameM[1] : (isTr ? 'Türkçe' : 'Altyazı'),
      isTr,
      isDefault
    });
  }
  if (!subs.length) return null;
  subs.sort((a, b) => {
    if (a.isTr !== b.isTr) return a.isTr ? -1 : 1;
    if (a.isDefault !== b.isDefault) return a.isDefault ? -1 : 1;
    return 0;
  });
  return subs[0];
}

function getMasterVariant(text, baseUrl) {
  const lines = text.split(/\r?\n/);
  const variants = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i].startsWith('#EXT-X-STREAM-INF:')) continue;
    const line = lines[i];
    const bandwidth = Number(line.match(/(?:AVERAGE-)?BANDWIDTH=(\d+)/)?.[1]) || 0;
    const audioGroupM = line.match(/AUDIO="([^"]+)"/i);
    const resM = line.match(/RESOLUTION=(\d+x\d+)/i);
    const codecsM = line.match(/CODECS="([^"]+)"/i);
    const uri = lines.slice(i + 1).find(l => l && !l.startsWith('#'));
    if (uri) {
      variants.push({
        bandwidth,
        audioGroup: audioGroupM ? audioGroupM[1] : '',
        resolution: resM ? resM[1] : '',
        codecs: codecsM ? codecsM[1] : '',
        url: resolvePlaylistUrl(uri.trim(), baseUrl)
      });
    }
  }
  if (!variants.length) return null;
  variants.sort((a, b) => {
    const targetBw = 2200000;
    return Math.abs(a.bandwidth - targetBw) - Math.abs(b.bandwidth - targetBw);
  });
  return variants[0] || null;
}

async function downloadHlsBundle(cache, key, response, firstText, onProgress, signal = null) {
  let playlistUrl = response.url || response.url;
  let playlistText = firstText;
  let selectedVariant = getMasterVariant(playlistText, playlistUrl);
  let selectedAudio = selectedVariant ? pickMasterAudioVariant(playlistText, playlistUrl, selectedVariant.audioGroup) : null;
  let selectedSub = pickMasterSubtitleVariant(playlistText, playlistUrl);
  let mediaUrl = selectedVariant?.url || null;
  let depth = 0;
  while (mediaUrl && depth < 3) {
    if (signal?.aborted) throw new Error('İndirme iptal edildi');
    depth++;
    const mediaResponse = await fetchWithTimeout(mediaUrl, { cache: 'no-store', signal });
    if (!mediaResponse.ok) throw new Error(`Bölüm listesi alınamadı (HTTP ${mediaResponse.status})`);
    playlistUrl = mediaResponse.url || mediaUrl;
    playlistText = await mediaResponse.text();
    const nextVariant = getMasterVariant(playlistText, playlistUrl);
    if (nextVariant) {
      selectedVariant = nextVariant;
      if (!selectedAudio) selectedAudio = pickMasterAudioVariant(playlistText, playlistUrl, nextVariant.audioGroup);
      mediaUrl = nextVariant.url;
    } else {
      mediaUrl = null;
    }
  }
  if (!playlistText.includes('#EXT-X-ENDLIST')) {
    playlistText += '\n#EXT-X-ENDLIST\n';
  }
  if (playlistText.includes('#EXT-X-BYTERANGE')) throw new Error('Bu kaynak parçalı byte aralığı kullanıyor; başka bir yayın hattı seçin.');

  let audioPlaylistUrl = '';
  let audioPlaylistText = '';
  if (selectedAudio?.url) {
    try {
      const audRes = await fetchWithTimeout(selectedAudio.url, { cache: 'no-store', signal });
      if (audRes.ok) {
        const audTxt = await audRes.text();
        if (audTxt.includes('#EXTM3U') && !audTxt.includes('#EXT-X-BYTERANGE')) {
          audioPlaylistUrl = audRes.url || selectedAudio.url;
          audioPlaylistText = audTxt.includes('#EXT-X-ENDLIST') ? audTxt : `${audTxt}\n#EXT-X-ENDLIST\n`;
        }
      }
    } catch (_) {}
  }

  let subPlaylistUrl = '';
  let subPlaylistText = '';
  if (selectedSub?.url) {
    try {
      const subRes = await fetchWithTimeout(selectedSub.url, { cache: 'no-store', signal });
      if (subRes.ok) {
        const subTxt = await subRes.text();
        if (subTxt.includes('#EXTM3U') && !subTxt.includes('#EXT-X-BYTERANGE')) {
          subPlaylistUrl = subRes.url || selectedSub.url;
          subPlaylistText = subTxt.includes('#EXT-X-ENDLIST') ? subTxt : `${subTxt}\n#EXT-X-ENDLIST\n`;
        }
      }
    } catch (_) {}
  }

  const itemsToFetch = [];
  let resourceIndex = 0;
  const rewriteMedia = (rawText, baseUrl) => {
    const out = [];
    for (const line of rawText.split(/\r?\n/)) {
      if (!line) { out.push(line); continue; }
      if (line.startsWith('#EXT-X-BYTERANGE')) throw new Error('Bu kaynak parçalı byte aralığı kullanıyor; başka bir yayın hattı seçin.');
      if (line.startsWith('#EXT-X-KEY:') || line.startsWith('#EXT-X-MAP:')) {
        const match = line.match(/URI="([^"]+)"/);
        if (match) {
          const idx = resourceIndex++;
          itemsToFetch.push({ index: idx, url: resolvePlaylistUrl(match[1], baseUrl) });
          out.push(line.replace(match[0], `URI="__CP_OFFLINE_RESOURCE_${idx}__"`));
        } else {
          out.push(line);
        }
        continue;
      }
      if (!line.startsWith('#')) {
        const idx = resourceIndex++;
        itemsToFetch.push({ index: idx, url: resolvePlaylistUrl(line.trim(), baseUrl) });
        out.push(`__CP_OFFLINE_RESOURCE_${idx}__`);
      } else {
        out.push(line);
      }
    }
    return out.join('\n');
  };

  const rewrittenVideo = rewriteMedia(playlistText, playlistUrl);
  let finalPlaylistTemplate = rewrittenVideo;
  const extraKeys = [];

  // Ayrı ses ve/veya altyazı akışı varsa (Pulse Prime / Zirve / Çift vb.) hepsini indirip
  // yerel master #EXTM3U içine bağla ki indirilen dosya ASLA sessiz veya altyazısız kalmasın.
  if ((audioPlaylistText && selectedAudio) || (subPlaylistText && selectedSub)) {
    const vIdx = resourceIndex++;
    await storeOfflineBlob({
      cache,
      legacyRequest: hasDesktopOfflineStore() ? null : cacheRequest(key, vIdx),
      key,
      name: `res_${vIdx}.bin`,
      blob: new Blob([rewrittenVideo], { type: 'application/vnd.apple.mpegurl' }),
      contentType: 'application/vnd.apple.mpegurl'
    });
    extraKeys.push(vIdx);

    const masterLines = ['#EXTM3U', '#EXT-X-VERSION:3'];
    const attrs = [`BANDWIDTH=${Math.max(100000, selectedVariant?.bandwidth || 2200000)}`];

    if (audioPlaylistText && selectedAudio) {
      const rewrittenAudio = rewriteMedia(audioPlaylistText, audioPlaylistUrl);
      const aIdx = resourceIndex++;
      await storeOfflineBlob({
        cache,
        legacyRequest: hasDesktopOfflineStore() ? null : cacheRequest(key, aIdx),
        key,
        name: `res_${aIdx}.bin`,
        blob: new Blob([rewrittenAudio], { type: 'application/vnd.apple.mpegurl' }),
        contentType: 'application/vnd.apple.mpegurl'
      });
      extraKeys.push(aIdx);
      const safeGrp = String(selectedAudio.groupId || 'aud').replace(/"/g, '');
      const safeLang = String(selectedAudio.lang || 'tr').replace(/"/g, '');
      const safeName = String(selectedAudio.name || 'Ses').replace(/"/g, '');
      masterLines.push(`#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="${safeGrp}",NAME="${safeName}",LANGUAGE="${safeLang}",DEFAULT=YES,AUTOSELECT=YES,URI="__CP_OFFLINE_RESOURCE_${aIdx}__"`);
      attrs.push(`AUDIO="${safeGrp}"`);
    }

    if (subPlaylistText && selectedSub) {
      const rewrittenSub = rewriteMedia(subPlaylistText, subPlaylistUrl);
      const sIdx = resourceIndex++;
      await storeOfflineBlob({
        cache,
        legacyRequest: hasDesktopOfflineStore() ? null : cacheRequest(key, sIdx),
        key,
        name: `res_${sIdx}.bin`,
        blob: new Blob([rewrittenSub], { type: 'application/vnd.apple.mpegurl' }),
        contentType: 'application/vnd.apple.mpegurl'
      });
      extraKeys.push(sIdx);
      const safeSubGrp = String(selectedSub.groupId || 'subs').replace(/"/g, '');
      const safeSubLang = String(selectedSub.lang || 'tr').replace(/"/g, '');
      const safeSubName = String(selectedSub.name || 'Altyazı').replace(/"/g, '');
      masterLines.push(`#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="${safeSubGrp}",NAME="${safeSubName}",LANGUAGE="${safeSubLang}",DEFAULT=YES,AUTOSELECT=YES,URI="__CP_OFFLINE_RESOURCE_${sIdx}__"`);
      attrs.push(`SUBTITLES="${safeSubGrp}"`);
    }

    if (selectedVariant?.resolution) attrs.push(`RESOLUTION=${selectedVariant.resolution}`);
    if (selectedVariant?.codecs) attrs.push(`CODECS="${selectedVariant.codecs}"`);
    masterLines.push(`#EXT-X-STREAM-INF:${attrs.join(',')}`, `__CP_OFFLINE_RESOURCE_${vIdx}__`);
    finalPlaylistTemplate = masterLines.join('\n');
  }

  const resourceCount = itemsToFetch.length;
  if (!resourceCount) throw new Error('Bu bölümde indirilebilir video parçası bulunamadı.');

  const progress = { done: 0, count: resourceCount, loaded: 0 };
  const resourceKeys = [...itemsToFetch.map(item => item.index), ...extraKeys];
  onProgress({ percent: 5, loaded: 0, total: 0, done: 0, count: resourceCount, status: audioPlaylistText ? `Video + ses indiriliyor (${resourceCount} parça)…` : `${resourceCount} parça indiriliyor…` });

  // Parallel pool with 4 concurrent workers
  const CONCURRENCY = 4;
  let cursor = 0;
  async function worker() {
    while (cursor < itemsToFetch.length) {
      if (signal?.aborted) throw new Error('İndirme iptal edildi');
      const current = itemsToFetch[cursor++];
      if (!current) break;
      await saveHlsResource(cache, key, current.index, current.url, onProgress, progress, signal);
    }
  }

  const workers = Array.from({ length: Math.min(CONCURRENCY, itemsToFetch.length) }, () => worker());
  await Promise.all(workers);

  return { playlistTemplate: finalPlaylistTemplate, resourceKeys, sizeBytes: progress.loaded };
}

function openDB() {
  if (dbInstance) return Promise.resolve(dbInstance);
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        store.createIndex('tmdbId', 'tmdbId', { unique: false });
        store.createIndex('downloadedAt', 'downloadedAt', { unique: false });
      }
    };
    request.onsuccess = () => {
      dbInstance = request.result;
      resolve(dbInstance);
    };
    request.onerror = () => reject(request.error);
  });
}

function getItemKey(tmdbId, season = null, episode = null) {
  if (season !== null && episode !== null && season !== undefined && episode !== undefined) {
    return `${tmdbId}_s${season}_e${episode}`;
  }
  return String(tmdbId);
}

/**
 * Get list of all offline downloaded media
 */
export async function getDownloadedMediaList() {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = req.result || [];
        items.sort((a, b) => (b.downloadedAt || 0) - (a.downloadedAt || 0));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.error('getDownloadedMediaList error:', err);
    return [];
  }
}

/**
 * Check if a specific media item is already downloaded
 */
export async function isMediaDownloaded(tmdbId, season = null, episode = null) {
  try {
    const db = await openDB();
    const key = getItemKey(tmdbId, season, episode);
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => resolve(Boolean(req.result));
      req.onerror = () => resolve(false);
    });
  } catch (_) {
    return false;
  }
}

/**
 * Get offline playback URL (blob URL)
 */
export async function getDownloadedPlaybackUrl(tmdbId, season = null, episode = null) {
  try {
    const key = getItemKey(tmdbId, season, episode);
    const record = await getRecord(key);
    const desktopStore = hasDesktopOfflineStore();
    if (!record || (!desktopStore && !canUseCacheStorage())) return null;
    const cache = desktopStore ? null : await caches.open(CACHE_NAME);
    if (record.mediaKind === 'hls') {
      let manifest = record.playlistTemplate || '';
      if (desktopStore) {
        // Masaüstünde 2 GB+ HLS arşivlerini IPC ile RAM'e okumak yerine doğrudan yerel HTTP sidecar'dan akıt (0 MB RAM, anında açılış).
        for (const index of record.resourceKeys || []) {
          const segUrl = apiUrl(`/api/offline_file/${encodeURIComponent(key)}/res_${index}.bin`);
          manifest = manifest.replaceAll(`__CP_OFFLINE_RESOURCE_${index}__`, segUrl);
        }
        const url = URL.createObjectURL(new Blob([manifest], { type: 'application/vnd.apple.mpegurl' }));
        activeOfflineObjectUrls.push(url);
        return url;
      }
      for (const index of record.resourceKeys || []) {
        const blob = await readOfflineBlob({
          cache,
          legacyRequest: desktopStore ? null : cacheRequest(key, index),
          key,
          name: `res_${index}.bin`,
          mimeType: 'application/octet-stream'
        });
        if (!blob) throw new Error('İndirilen bölüm dosyası eksik.');
        const url = URL.createObjectURL(blob);
        activeOfflineObjectUrls.push(url);
        manifest = manifest.replaceAll(`__CP_OFFLINE_RESOURCE_${index}__`, url);
      }
      const url = URL.createObjectURL(new Blob([manifest], { type: 'application/vnd.apple.mpegurl' }));
      activeOfflineObjectUrls.push(url);
      return url;
    }
    if (desktopStore) {
      return apiUrl(`/api/offline_file/${encodeURIComponent(key)}/media.bin`);
    }
    const blob = await readOfflineBlob({
      cache,
      legacyRequest: desktopStore ? null : `/offline/${key}`,
      key,
      name: 'media.bin',
      mimeType: record.mimeType || 'video/mp4'
    });
    if (blob) {
      const url = URL.createObjectURL(blob);
      activeOfflineObjectUrls.push(url);
      return url;
    }
    return null;
  } catch (err) {
    console.error('getDownloadedPlaybackUrl error:', err);
    return null;
  }
}

export function releaseDownloadedPlaybackUrls() {
  activeOfflineObjectUrls.forEach(url => { try { URL.revokeObjectURL(url); } catch (_) {} });
  activeOfflineObjectUrls = [];
}

/**
 * Save / Download video stream for offline viewing with progress callback
 */
export async function startOfflineDownload(mediaData, onProgress = () => {}, signal = null) {
  const { tmdbId, type, title, seriesTitle = '', poster, backdrop, season, episode, streamUrl, headers = null } = mediaData;
  if (!streamUrl) throw new Error('İndirilecek medya bağlantısı bulunamadı.');
  if (/^magnet:/i.test(streamUrl)) throw new Error('Torrent/magnet bağlantıları doğrudan indirilemez.');
  const desktopStore = hasDesktopOfflineStore();
  if (!desktopStore && !canUseCacheStorage()) throw new Error('Bu cihaz çevrimdışı depolamayı desteklemiyor.');

  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) {
    try { await navigator.storage.persist(); } catch (_) {}
  }

  const key = getItemKey(tmdbId, season, episode);
  const internalController = new AbortController();
  if (signal) {
    if (signal.aborted) internalController.abort();
    else signal.addEventListener('abort', () => internalController.abort(), { once: true });
  }
  const effectiveSignal = internalController.signal;
  activeDownloadControllers.set(key, internalController);
  const liveEntry = {
    key,
    tmdbId: String(tmdbId),
    type: type || 'tv',
    title: title || 'İsimsiz İçerik',
    seriesTitle: seriesTitle || '',
    poster: poster || '',
    backdrop: backdrop || '',
    season: season !== null && season !== undefined ? Number(season) : null,
    episode: episode !== null && episode !== undefined ? Number(episode) : null,
    percent: 0,
    loaded: 0,
    total: 0,
    status: 'Başlatılıyor…',
    state: 'downloading',
    error: '',
    startedAt: Date.now(),
    updatedAt: Date.now(),
    speedBps: 0
  };
  activeDownloads.set(key, liveEntry);
  emitOfflineProgress(liveEntry, true);

  let lastSampleAt = Date.now();
  let lastSampleBytes = 0;
  const reportProgress = (info = {}) => {
    const now = Date.now();
    const loaded = Number(info.loaded ?? liveEntry.loaded) || 0;
    const total = Number(info.total ?? liveEntry.total) || 0;
    const pct = Math.max(0, Math.min(100, Math.round(Number(info.percent ?? liveEntry.percent) || 0)));
    const dt = (now - lastSampleAt) / 1000;
    if (dt >= 0.4 && loaded > lastSampleBytes) {
      liveEntry.speedBps = Math.round((loaded - lastSampleBytes) / dt);
      lastSampleAt = now;
      lastSampleBytes = loaded;
    }
    liveEntry.percent = pct;
    liveEntry.loaded = loaded;
    liveEntry.total = total;
    liveEntry.status = info.status || liveEntry.status;
    liveEntry.updatedAt = now;
    emitOfflineProgress(liveEntry, pct === 100 || pct <= 5);
    try { onProgress(info); } catch (_) {}
  };

  const cacheUrl = `/offline/${key}`;
  const posterCacheKey = poster
    ? (type === 'tv' ? `series_${tmdbId}` : `media_${key}`)
    : '';
  const posterSave = posterCacheKey
    ? cachePosterImage(posterCacheKey, poster).catch(() => false)
    : Promise.resolve(false);

  const safeStreamUrl = getOfflineFetchUrl(streamUrl, headers);
  reportProgress({ percent: 5, loaded: 0, total: 0, status: 'Başlatılıyor…' });

  try {
    if (effectiveSignal.aborted) throw new Error('İndirme iptal edildi');
    const response = await fetchWithTimeout(safeStreamUrl, { cache: 'no-store', signal: effectiveSignal });
    if (!response.ok) throw new Error(`İndirme başarısız (${response.status})`);

    const contentType = response.headers.get('content-type') || '';
    const isHls = /mpegurl|vnd\.apple\.mpegurl/i.test(contentType) || /\.m3u8(?:[?#]|$)/i.test(streamUrl) || /\.m3u8(?:[?#]|$)/i.test(safeStreamUrl);
    if (isHls) {
      const firstText = await response.text();
      if (!firstText.includes('#EXTM3U')) throw new Error('Kaynak geçerli HLS video akışı döndürmedi.');
      const cache = desktopStore ? null : await caches.open(CACHE_NAME);
      const bundle = await downloadHlsBundle(cache, key, response, firstText, reportProgress, effectiveSignal);
      if (!bundle || !bundle.sizeBytes || bundle.sizeBytes < 32 * 1024) {
        throw new Error('İndirilen akış boş veya oynatılamaz; başka bir kaynak seçin.');
      }
      if (posterCacheKey) {
        reportProgress({ percent: 99, loaded: bundle.sizeBytes, total: bundle.sizeBytes, status: 'Afiş çevrimdışı kullanıma kaydediliyor…' });
        await posterSave;
      }
      const db = await openDB();
      const itemRecord = {
        key, tmdbId: String(tmdbId), type: type || 'tv', title: title || 'İsimsiz İçerik', seriesTitle: seriesTitle || '', poster: poster || '', backdrop: backdrop || '',
        season: season !== null ? Number(season) : null, episode: episode !== null ? Number(episode) : null,
        sizeBytes: bundle.sizeBytes, downloadedAt: Date.now(), mediaKind: 'hls', posterCacheKey,
        playlistTemplate: bundle.playlistTemplate, resourceKeys: bundle.resourceKeys
      };
      await new Promise((resolve, reject) => {
        const req = db.transaction(STORE_NAME, 'readwrite').objectStore(STORE_NAME).put(itemRecord);
        req.onsuccess = resolve; req.onerror = () => reject(req.error);
      });
      liveEntry.state = 'done';
      reportProgress({ percent: 100, loaded: bundle.sizeBytes, total: bundle.sizeBytes, status: 'Tamamlandı' });
      activeDownloads.delete(key);
      activeDownloadControllers.delete(key);
      window.dispatchEvent(new CustomEvent('cinepulse_offline_changed', { detail: { action: 'add', key } }));
      return true;
    }

    if (/text\/html|application\/json|application\/xhtml|text\/plain/i.test(contentType)) {
      throw new Error('Kaynak video yerine hata/HTML sayfası döndürdü; başka bir kaynak seçin.');
    }
    const contentLength = response.headers.get('content-length');
    const total = contentLength ? parseInt(contentLength, 10) : 0;
    let loaded = 0;

    let blob;
    if (response.body && total > 0) {
      const reader = response.body.getReader();
      const chunks = [];
      while (true) {
        if (effectiveSignal.aborted) throw new Error('İndirme iptal edildi');
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.length;
        const percent = Math.min(99, Math.round((loaded / total) * 100));
        reportProgress({ percent, loaded, total, status: `%${percent} indiriliyor…` });
        if (loaded >= total) {
          reader.cancel().catch(() => {});
          break;
        }
      }
      blob = new Blob(chunks, { type: response.headers.get('content-type') || 'video/mp4' });
    } else if (response.body) {
      const reader = response.body.getReader();
      const chunks = [];
      while (true) {
        if (effectiveSignal.aborted) throw new Error('İndirme iptal edildi');
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        loaded += value.length;
        reportProgress({ percent: 0, loaded, total: 0, status: `${formatBytes(loaded)} alındı` });
      }
      blob = new Blob(chunks, { type: response.headers.get('content-type') || 'video/mp4' });
    } else {
      blob = await response.blob();
      loaded = blob.size;
      reportProgress({ percent: 0, loaded, total: 0, status: `${formatBytes(loaded)} alındı` });
    }

    if (effectiveSignal.aborted) throw new Error('İndirme iptal edildi');
    if (!blob || blob.size < 64 * 1024) {
      throw new Error('İndirilen dosya çok küçük veya geçersiz; başka bir kaynak seçin.');
    }
    try {
      const headBytes = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
      const headAscii = String.fromCharCode(...headBytes).toLowerCase();
      if (headAscii.includes('<!doc') || headAscii.includes('<html') || headAscii.includes('{"err')) {
        throw new Error('Kaynak video yerine HTML/hata içeriği döndürdü; başka bir kaynak seçin.');
      }
    } catch (chkErr) {
      if (chkErr?.message?.includes('HTML/hata')) throw chkErr;
    }
    reportProgress({ percent: 99, loaded: blob.size, total: total || blob.size, status: 'Cihaz depolamasına yazılıyor…' });

    const cache = desktopStore ? null : await caches.open(CACHE_NAME);
    await storeOfflineBlob({
      cache,
      legacyRequest: desktopStore ? null : cacheUrl,
      key,
      name: 'media.bin',
      blob,
      contentType: blob.type || 'video/mp4'
    });
    onProgress({ percent: 99, loaded: blob.size, total: total || blob.size, status: 'Video kaydedildi, İndirilenler listesi güncelleniyor…' });
    if (posterCacheKey) {
      onProgress({ percent: 99, loaded: blob.size, total: total || blob.size, status: 'Afiş çevrimdışı kullanıma kaydediliyor…' });
      await posterSave;
    }

    // Save metadata to IndexedDB
    const db = await openDB();
    const itemRecord = {
      key,
      tmdbId: String(tmdbId),
      type: type || 'movie',
      title: title || 'İsimsiz İçerik',
      seriesTitle: seriesTitle || '',
      poster: poster || '',
      backdrop: backdrop || '',
      season: season !== null ? Number(season) : null,
      episode: episode !== null ? Number(episode) : null,
      sizeBytes: blob.size,
      downloadedAt: Date.now(),
      mimeType: blob.type || 'video/mp4',
      mediaKind: 'file',
      posterCacheKey
    };

    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put(itemRecord);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });

    liveEntry.state = 'done';
    reportProgress({ percent: 100, loaded: blob.size, total: blob.size, status: 'Tamamlandı' });
    activeDownloads.delete(key);
    activeDownloadControllers.delete(key);
    window.dispatchEvent(new CustomEvent('cinepulse_offline_changed', { detail: { action: 'add', key } }));
    return true;
  } catch (err) {
    console.error('Offline download failed:', err);
    activeDownloadControllers.delete(key);
    const isCancel = effectiveSignal.aborted || /iptal/i.test(String(err?.message || ''));
    if (isCancel) {
      activeDownloads.delete(key);
      emitOfflineProgress({ key, state: 'cancelled' }, true);
    } else {
      liveEntry.state = 'error';
      liveEntry.error = err?.message || 'İndirme başarısız.';
      liveEntry.status = liveEntry.error;
      liveEntry.updatedAt = Date.now();
      emitOfflineProgress(liveEntry, true);
    }
    try {
      if (desktopStore) {
        await window.CinePulseDesktop.offlineDelete({ key });
      } else if (canUseCacheStorage()) {
        const cache = await caches.open(CACHE_NAME);
        await cache.delete(cacheUrl);
        const prefix = new URL(`/__cinepulse_offline__/${encodeURIComponent(key)}/`, location.origin).href;
        await Promise.all((await cache.keys()).filter(request => request.url.startsWith(prefix)).map(request => cache.delete(request)));
      }
    } catch (_) {}
    throw err;
  }
}

/**
 * Delete a downloaded item and release device storage
 */
export async function deleteOfflineMedia(tmdbId, season = null, episode = null) {
  try {
    const key = getItemKey(tmdbId, season, episode);
    const db = await openDB();
    const existing = await getRecord(key);

    // 1. Delete from IndexedDB
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });

    // 2. Delete media blobs
    if (hasDesktopOfflineStore()) {
      await window.CinePulseDesktop.offlineDelete({ key });
      if (existing?.posterCacheKey) {
        const remaining = await getDownloadedMediaList();
        if (!remaining.some(item => item.posterCacheKey === existing.posterCacheKey)) {
          await window.CinePulseDesktop.offlineDelete({ key: '_posters', name: `${existing.posterCacheKey}.img` }).catch(() => {});
          const posterUrl = activeOfflinePosterUrls.get(existing.posterCacheKey);
          if (posterUrl) URL.revokeObjectURL(posterUrl);
          activeOfflinePosterUrls.delete(existing.posterCacheKey);
        }
      }
    } else if (canUseCacheStorage()) {
      const cache = await caches.open(CACHE_NAME);
      await cache.delete(`/offline/${key}`);
      for (const index of existing?.resourceKeys || []) await cache.delete(cacheRequest(key, index));
      if (existing?.posterCacheKey) {
        const remaining = await getDownloadedMediaList();
        if (!remaining.some(item => item.posterCacheKey === existing.posterCacheKey)) {
          await cache.delete(posterCacheRequest(existing.posterCacheKey));
          const posterUrl = activeOfflinePosterUrls.get(existing.posterCacheKey);
          if (posterUrl) URL.revokeObjectURL(posterUrl);
          activeOfflinePosterUrls.delete(existing.posterCacheKey);
        }
      }
    }

    window.dispatchEvent(new CustomEvent('cinepulse_offline_changed', { detail: { action: 'delete', key } }));
    return true;
  } catch (err) {
    console.error('deleteOfflineMedia error:', err);
    return false;
  }
}

/**
 * Format bytes to readable string (e.g., 250 MB, 1.2 GB)
 */
export function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}
