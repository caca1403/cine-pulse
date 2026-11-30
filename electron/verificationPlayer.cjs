const path = require('node:path');
const { isEpisodeFrame, installPlayerFrameLayout, PLAYER_ONLY_CSS } = require('./playerFrame.cjs');

function pixelPlayerUrl(value) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'pixeldrain.com' || parsed.port || parsed.username || parsed.password || !/^\/u\/[A-Za-z0-9]{8}$/.test(parsed.pathname)) return null;
    parsed.searchParams.set('embed', '');
    return parsed.href;
  } catch (_) { return null; }
}

function pixelDirectStreamUrl(value) {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'pixeldrain.com' || parsed.port || parsed.username || parsed.password) return null;
    const m = parsed.pathname.match(/^\/(?:u|e|l)\/([A-Za-z0-9_-]{6,20})$/);
    if (!m) return null;
    return {
      streamUrl: `https://pixeldrain.com/api/file/${m[1]}`,
      format: 'mp4',
      headers: { Referer: 'https://pixeldrain.com/' },
    };
  } catch (_) { return null; }
}

function isDirectMediaUrl(value) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    if (/reCAPTCHADATA|recaptcha|google\.com|gstatic\.com|cloudflare\.com|doubleclick|googlesyndication|videosample/i.test(u.href)) return false;
    if (/\.(m3u8|mp4|m4v)(\?|$)/i.test(u.pathname)) return true;
    if (/pixeldrain\.com\/api\/file\//i.test(u.href)) return true;
    return false;
  } catch (_) { return false; }
}

function extractDirectFromHtml(html, embedUrl) {
  const temiz = String(html || '').replace(/\\u002F/gi, '/').replace(/\\\//g, '/');
  let ref = 'https://sezonlukdizi.cc/';
  try { ref = `${new URL(embedUrl).origin}/`; } catch (_) {}

  if (/sibnet\.ru/i.test(embedUrl)) {
    const sib = temiz.match(/player\.src\(\[\{\s*src:\s*["']([^"']+)["']/i)?.[1];
    if (sib) {
      const tam = sib.startsWith('http') ? sib : `https://video.sibnet.ru${sib}`;
      return { streamUrl: tam, format: 'mp4', headers: { Referer: 'https://video.sibnet.ru/' } };
    }
  }
  if (/ok\.ru|odnoklassniki/i.test(embedUrl)) {
    const optsRaw = html.match(/data-options=["']([^"']+)["']/i)?.[1];
    if (optsRaw) {
      try {
        const decoded = optsRaw.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#0?39;|&apos;/g, "'");
        const opts = JSON.parse(decoded);
        const meta = typeof opts?.flashvars?.metadata === 'string'
          ? JSON.parse(opts.flashvars.metadata)
          : opts?.flashvars?.metadata;
        const hls = meta?.hlsManifestUrl || meta?.hlsMasterPlaylistUrl || '';
        if (hls && /^https?:\/\//i.test(hls)) {
          return { streamUrl: hls, format: 'm3u8', headers: { Referer: 'https://ok.ru/' } };
        }
        const vid = (meta?.videos || []).find(v => v?.url && /^https?:\/\//i.test(v.url));
        if (vid) return { streamUrl: vid.url, format: 'mp4', headers: { Referer: 'https://ok.ru/' } };
      } catch (_) {}
    }
  }
  const m3u8 = temiz.match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/i)?.[0];
  if (m3u8 && isDirectMediaUrl(m3u8)) return { streamUrl: m3u8, format: 'm3u8', headers: { Referer: ref } };
  const mp4 = temiz.match(/https?:\/\/[^"'\s<>\\]+\.mp4(?:\?[^"'\s<>\\]*)?/i)?.[0];
  if (mp4 && isDirectMediaUrl(mp4)) return { streamUrl: mp4, format: 'mp4', headers: { Referer: ref } };
  return null;
}

function registerVerificationPlayer({ ipcMain, WebContentsView, webFrameMain, getWindow, scheduler = { setInterval, clearInterval } }) {
  let current = null;
  const close = () => {
    if (!current) return;
    const { window, view, timer, cleanupNet } = current;
    current = null;
    scheduler.clearInterval(timer);
    try { if (typeof cleanupNet === 'function') cleanupNet(); } catch (_) {}
    try { window.contentView.removeChildView(view); } catch (_) {}
    try { view.webContents.close(); } catch (_) {}
  };
  const owner = event => {
    const window = getWindow();
    return window && !window.isDestroyed() && event.sender === window.webContents ? window : null;
  };
  const normalizeBounds = (window, bounds) => {
    const [width, height] = window.getContentSize();
    const numbers = ['x', 'y', 'width', 'height'].map(key => Number(bounds?.[key]));
    if (!numbers.every(Number.isFinite)) throw new Error('Invalid player bounds');
    const x = Math.max(0, Math.min(width, Math.round(numbers[0])));
    const y = Math.max(0, Math.min(height, Math.round(numbers[1])));
    return { x, y, width: Math.max(0, Math.min(width - x, Math.round(numbers[2]))), height: Math.max(0, Math.min(height - y, Math.round(numbers[3]))) };
  };
  ipcMain.handle('cinepulse:verification-player-open', (event, { url, bounds, requestId } = {}) => {
    const window = owner(event);
    if (!window || !isEpisodeFrame(url)) throw new Error('Unsupported verification page');
    const initialBounds = normalizeBounds(window, bounds);
    close();
    const view = new WebContentsView({ webPreferences: {
      partition: 'persist:cinepulse-verification', contextIsolation: true, sandbox: true, nodeIntegration: false,
      preload: path.join(__dirname, 'verificationPreload.cjs'),
      additionalArguments: [`--cinepulse-player-css=${Buffer.from(PLAYER_ONLY_CSS).toString('base64')}`]
    } });
    const contents = view.webContents;
    view.setVisible(true);
    const state = { window, view, requestId, checking: false, timer: null, handedOff: false, resolvedUrl: '', cleanupNet: null };
    current = state;

    const handoffDirectStream = ({ streamUrl, format, headers, embedUrl }) => {
      if (current !== state || state.handedOff || !streamUrl) return;
      state.handedOff = true;
      const fmt = format || (/\.mp4(\?|$)|pixeldrain\.com\/api\/file\//i.test(streamUrl) ? 'mp4' : 'm3u8');
      window.webContents.send('cinepulse:verification-player-resolved', {
        requestId,
        url: embedUrl || streamUrl,
        streamUrl,
        format: fmt,
        headers: headers || {},
      });
      // Immediately close the verification view — playback happens in CinePulse's own player (0 iframe).
      close();
    };

    // Observe direct media requests (.m3u8 / .mp4) triggered after the user completes verification.
    const ses = contents.session;
    if (ses?.webRequest?.onBeforeSendHeaders) {
      const onBeforeSendHeaders = (details, callback) => {
        try {
          if (current === state && !state.handedOff && details.webContentsId === contents.id && isDirectMediaUrl(details.url)) {
            const reqHeaders = details.requestHeaders || {};
            const ref = reqHeaders.Referer || reqHeaders.referer || (state.resolvedUrl ? `${new URL(state.resolvedUrl).origin}/` : 'https://sezonlukdizi.cc/');
            const ua = reqHeaders['User-Agent'] || reqHeaders['user-agent'] || contents.getUserAgent();
            handoffDirectStream({
              streamUrl: details.url,
              embedUrl: state.resolvedUrl || details.url,
              headers: { Referer: ref, 'User-Agent': ua, Accept: '*/*' },
            });
          }
        } catch (_) {}
        callback({ requestHeaders: details.requestHeaders });
      };
      ses.webRequest.onBeforeSendHeaders({ urls: ['*://*/*'] }, onBeforeSendHeaders);
      state.cleanupNet = () => {
        try { ses.webRequest.onBeforeSendHeaders(null); } catch (_) {}
      };
    }

    const logBlockedDestination = (kind, destination) => {
      try {
        const parsed = new URL(destination);
        console.info('[Luna navigation]', kind, parsed.origin + parsed.pathname);
      } catch (_) { console.info('[Luna navigation]', kind, 'invalid URL'); }
    };
    const handlePixelOrBlocked = destination => {
      const px = pixelDirectStreamUrl(destination);
      if (px) {
        handoffDirectStream({ ...px, embedUrl: destination });
        return true;
      }
      return false;
    };
    contents.setWindowOpenHandler(({ url: dest }) => {
      if (!handlePixelOrBlocked(dest)) logBlockedDestination('popup blocked', dest);
      return { action: 'deny' };
    });
    contents.on('will-navigate', (navEvent, destination) => {
      if (!isEpisodeFrame(destination)) {
        navEvent.preventDefault();
        if (!handlePixelOrBlocked(destination)) logBlockedDestination('top-level navigation blocked', destination);
      }
    });
    installPlayerFrameLayout(contents, webFrameMain, { includeMainFrame: true, onLayout: () => {
      if (!contents.isDestroyed()) view.setVisible(true);
    } });
    contents.on('console-message', (_event, _level, message) => {
      if (/turnstile|challenge.*error|error.*challenge/i.test(message)) console.warn('[Luna verification]', message.slice(0, 500));
    });
    view.setBounds(initialBounds);
    window.contentView.addChildView(view);
    state.timer = scheduler.setInterval(async () => {
      if (current !== state || state.checking || state.handedOff || contents.isDestroyed()) return;
      state.checking = true;
      try {
        const iframeSrc = await contents.executeJavaScript(`document.querySelector('#embed iframe')?.src || ''`);
        if (current !== state || !iframeSrc) return;
        const px = pixelDirectStreamUrl(iframeSrc);
        if (px) {
          handoffDirectStream({ ...px, embedUrl: iframeSrc });
          return;
        }
        const parsed = new URL(iframeSrc);
        if (parsed.protocol !== 'https:' || parsed.hostname === 'sezonlukdizi.cc' || parsed.hostname.endsWith('.cloudflare.com')) return;
        if (state.resolvedUrl !== parsed.href) {
          state.resolvedUrl = parsed.href;
          // Also fetch the resolved embed page in the same session to extract .m3u8/.mp4 immediately
          // without requiring an extra click inside the third-party player.
          if (ses && typeof ses.fetch === 'function') {
            ses.fetch(parsed.href, { headers: { Referer: 'https://sezonlukdizi.cc/', 'User-Agent': contents.getUserAgent() } })
              .then(r => r.ok ? r.text() : '')
              .then(html => {
                if (current !== state || state.handedOff || !html) return;
                const found = extractDirectFromHtml(html, parsed.href);
                if (found?.streamUrl) {
                  handoffDirectStream({
                    ...found,
                    embedUrl: parsed.href,
                    headers: { ...(found.headers || {}), 'User-Agent': contents.getUserAgent(), Accept: '*/*' },
                  });
                }
              })
              .catch(() => {});
          }
        }
      } catch (_) {
        // Page/frame may be navigating; observe again after it finishes.
      } finally { state.checking = false; }
    }, 500);
    contents.loadURL(url).catch(error => console.warn('[Luna verification] Page load:', error.message));
    return { ok: true };
  });
  ipcMain.handle('cinepulse:verification-player-bounds', (event, { bounds, requestId } = {}) => {
    if (owner(event) && current?.requestId === requestId) current.view.setBounds(normalizeBounds(current.window, bounds));
  });
  ipcMain.handle('cinepulse:verification-player-close', (event, requestId) => {
    if (owner(event) && current?.requestId === requestId) close();
  });
  return { close };
}

module.exports = { registerVerificationPlayer, pixelPlayerUrl, pixelDirectStreamUrl };
