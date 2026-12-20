/* CinePulse Desktop (EXE) — Electron main process.
 * Hibrit model: Chromium UI (dist/) + private local media gateway
 * + gizli WebView (ghost window) Cloudflare/403 cozumu icin.
 *
 * Nuvio'dan alinanlar (native his): splash, pencere hafizasi, tek ornek,
 * GPU hizlandirma, userData'da kalici magaza.
 * Cloudstream'den alinanlar (eklenti sistemi): provider ac/kapa + oncelik
 * kalici olarak saklanir; eksikligi (sessiz bozulma) gidermek icin sidecar
 * saglik kontrolu vardir.
 *
 * Ilk acilis akisi (geleneksel kurulum sayfasi):
 *   acilis -> gereksinim denetimi (Python 3 + cryptography, opsiyonel ffmpeg)
 *   eksik varsa kurulum penceresi acilir, "Otomatik Kur" ile eksikler
 *   kurulur ("otomatik kuruluyor..." canli log), bitince ana pencere acilir.
 *   Kullanicilar Atla derse eski uyari gosterilip uygulama yine acilir. */

const { app, BrowserWindow, ipcMain, dialog, shell, webFrameMain, WebContentsView, net } = require('electron');
const { installPlayerFrameLayout } = require('./playerFrame.cjs');
const { registerVerificationPlayer } = require('./verificationPlayer.cjs');
const { fetchUpdateManifest } = require('./updateManifest.cjs');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const crypto = require('crypto');
const { Readable } = require('stream');
const { spawn, execFile } = require('child_process');
const { createStore } = require('./store.cjs');

const ROOT = path.join(__dirname, '..');
ipcMain.handle('cinepulse:open-release-page', () =>
  shell.openExternal('https://github.com/caca1403/cine-pulse/releases')
);
const REAL_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

// Nuvio "native player daha akici" ilkesi: Chromium'un kendi GPU secimini
// kullan. Agresif flag'ler (ignore-gpu-blocklist vb.) GPU'suz sistemlerde
// bos gri pencereye yol actigindan bilerek EKLENMEDI.
// ANCAK GPU dongude cokerse (error 1002) pencere hic acilmaz ("acilmiyor").
// Asagidaki bekci 3. cokuste otomatik yazilim-render ile yeniden baslar;
// kullanici bayrakla ugrasmaz.
const SOFTWARE_GL_FLAG = (() => {
  try { return process.argv.includes('--cinepulse-software-gl'); } catch (_) { return false; }
})();
if (SOFTWARE_GL_FLAG) {
  try { app.disableHardwareAcceleration(); } catch (_) { }
}
let gpuCrashCount = 0;
try {
  app.on('child-process-gone', (_e, details) => {
    try {
      if (!details || details.type !== 'GPU' || SOFTWARE_GL_FLAG || isQuitting) return;
      gpuCrashCount += 1;
      logSidecar(`gpu crash #${gpuCrashCount} reason=${details.reason || 'unknown'}`);
      if (gpuCrashCount >= 3) {
        logSidecar('gpu dongusu: yazilim-render ile otomatik yeniden baslatiliyor');
        isQuitting = true;
        app.relaunch({ args: process.argv.slice(1).concat(['--cinepulse-software-gl']) });
        app.quit();
      }
    } catch (_) { }
  });
} catch (_) { }

if (process.env.CP_DEBUG_PORT) {
  try { app.commandLine.appendSwitch('remote-debugging-port', String(process.env.CP_DEBUG_PORT)); } catch (_) {}
}

// Tek ornek: ikinci tiklamada mevcut pencere one gelir (native davranis).
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  return;
}

let mainWin = null;
let splashWin = null;
let ghostWin = null;
let sidecarProc = null;
let sidecarLogFd = null;
let sidecarPort = 0;
let sidecarAuthToken = '';
let chromiumBridgeServer = null;
let chromiumBridgePort = 0;
let chromiumBridgeToken = '';
let chromiumBridgePromise = null;
let store = null;
let isQuitting = false;
let sidecarRestarts = 0;
const verificationPlayer = registerVerificationPlayer({ ipcMain, WebContentsView, webFrameMain, getWindow: () => mainWin });

ipcMain.on('cinepulse:get-api-config', (event) => {
  if (!mainWin || event.sender !== mainWin.webContents || !sidecarPort || !sidecarAuthToken) {
    event.returnValue = null;
    return;
  }
  event.returnValue = {
    origin: `http://127.0.0.1:${sidecarPort}`,
    token: sidecarAuthToken
  };
});

function sidecarAlive() {
  if (!sidecarPort) return Promise.resolve(false);
  return new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${sidecarPort}/health`, { timeout: 2000 }, (res) => {
      res.resume();
      resolve(res.statusCode === 200);
    });
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
  });
}

async function waitForSidecar(tries = 45) {
  for (let i = 0; i < tries; i++) {
    if (await sidecarAlive()) return true;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

function appRoot() {
  // Paketli EXE'de asar kapali: hersey resources/app altinda duz dosya
  // (Python .py'lari ve Node require'lari arsiv icinden okuyamaz).
  if (app.isPackaged) return path.join(process.resourcesPath, 'app');
  return ROOT;
}

function sidecarLogPath() {
  try {
    return path.join(app.getPath('userData'), 'logs', 'sidecar.log');
  } catch (_) {
    return path.join(ROOT, 'sidecar.log');
  }
}

function logSidecar(msg) {
  try {
    const dir = path.dirname(sidecarLogPath());
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(
      sidecarLogPath(),
      `[${new Date().toISOString()}] ${msg}\n`
    );
  } catch (_) { }
}

function mediaDirPath() {
  // DEB (/opt/CinePulse) root'a ait, AppImage squashfs'e RO bagliyor:
  // sidecar'in yanina medya yazmak EACCES veriyordu. Her zaman kullanici
  // yazilabilir dizini ver (userData). Eski kurulumlarda yanındaki klasör
  // kullanılıyordu; eski içerik kaybolmasin diye veri taşıyoruz.
  let target = null;
  try {
    target = path.join(app.getPath('userData'), 'media_storage');
  } catch (_) { }
  if (!target) {
    const base = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
    target = path.join(base, 'CinePulse', 'media_storage');
  }
  try {
    fs.mkdirSync(target, { recursive: true });
  } catch (_) { }
  return target;
}

// Eski sürümlerden kalan içerik varsa tek seferlik taşı (dosya taşınmaz, işaret
// dosyası bırakılır: kullanıcının güncelleme öncesi listesi kaybolmasın).
function migrateLegacyMedia(target) {
  const legacy = path.join(appRoot(), 'media_storage');
  if (legacy === target) return;
  try {
    if (!fs.existsSync(legacy)) return;
    const names = fs.readdirSync(legacy);
    if (!names.length) return;
    for (const name of names) {
      const from = path.join(legacy, name);
      const to = path.join(target, name);
      try {
        if (fs.existsSync(to)) continue;
        fs.cpSync(from, to, { recursive: true, force: false });
      } catch (_) { }
    }
    logSidecar(`legacy media migrated -> ${target}`);
  } catch (_) { }
}

const BRIDGE_ALLOWED_UPSTREAM_HEADERS = {
  'user-agent': 'User-Agent',
  'referer': 'Referer',
  'origin': 'Origin',
  'cookie': 'Cookie',
  'range': 'Range',
  'accept': 'Accept',
  'accept-language': 'Accept-Language',
  'x-requested-with': 'X-Requested-With',
};

function closeChromiumFetchBridge() {
  const srv = chromiumBridgeServer;
  chromiumBridgeServer = null;
  chromiumBridgePort = 0;
  chromiumBridgePromise = null;
  if (srv) {
    try { srv.closeAllConnections?.(); } catch (_) { }
    try { srv.close(); } catch (_) { }
  }
}

function startChromiumFetchBridge() {
  if (chromiumBridgeServer && chromiumBridgePort) {
    return Promise.resolve({ port: chromiumBridgePort, token: chromiumBridgeToken });
  }
  if (chromiumBridgePromise) return chromiumBridgePromise;

  chromiumBridgePromise = new Promise((resolve, reject) => {
    if (!chromiumBridgeToken) {
      chromiumBridgeToken = crypto.randomBytes(32).toString('hex');
    }
    const server = http.createServer(async (req, res) => {
      let ctrl = null;
      let timer = null;
      const clearTimer = () => {
        if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      };
      try {
        const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
        if (reqUrl.pathname !== '/chromium-fetch') {
          res.writeHead(404, { 'Content-Type': 'text/plain' });
          res.end('Not Found');
          return;
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.writeHead(405, { 'Content-Type': 'text/plain' });
          res.end('Method Not Allowed');
          return;
        }
        const rawToken = req.headers['x-cp-bridge-token'];
        const providedToken = Array.isArray(rawToken) ? rawToken[0] : rawToken;
        if (!chromiumBridgeToken || typeof providedToken !== 'string' || providedToken !== chromiumBridgeToken) {
          res.writeHead(403, { 'Content-Type': 'text/plain' });
          res.end('Forbidden');
          return;
        }
        const targetUrl = String(reqUrl.searchParams.get('url') || '').trim();
        if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
          res.writeHead(400, { 'Content-Type': 'text/plain' });
          res.end('Bad URL');
          return;
        }

        const upHeaders = { 'User-Agent': REAL_UA };
        const rawUpHeaders = req.headers['x-cp-upstream-headers'];
        const upHeaderStr = Array.isArray(rawUpHeaders) ? rawUpHeaders[0] : rawUpHeaders;
        if (typeof upHeaderStr === 'string' && upHeaderStr.trim()) {
          try {
            const parsed = JSON.parse(upHeaderStr);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
              for (const [k, v] of Object.entries(parsed)) {
                if (typeof v !== 'string' && typeof v !== 'number') continue;
                const canonical = BRIDGE_ALLOWED_UPSTREAM_HEADERS[String(k).toLowerCase()];
                if (!canonical) continue;
                const val = String(v).trim();
                if (!val) continue;
                upHeaders[canonical] = val;
              }
            }
          } catch (_) { }
        }

        ctrl = new AbortController();
        timer = setTimeout(() => {
          try { ctrl.abort(); } catch (_) { }
        }, 25000);
        req.on('close', () => {
          if (!res.writableEnded) {
            try { ctrl.abort(); } catch (_) { }
          }
        });

        const r = await netSession().fetch(targetUrl, {
          method: req.method === 'HEAD' ? 'HEAD' : 'GET',
          headers: upHeaders,
          redirect: 'follow',
          signal: ctrl.signal,
        });

        const outHdrs = {
          'x-cp-final-url': r.url || targetUrl,
        };
        for (const hk of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
          const hv = r.headers.get(hk);
          if (hv) outHdrs[hk] = hv;
        }

        if (res.writableEnded || res.destroyed) {
          clearTimer();
          try {
            if (r.body && typeof r.body.cancel === 'function') r.body.cancel().catch(() => {});
          } catch (_) { }
          return;
        }

        res.writeHead(r.status, outHdrs);
        if (req.method === 'HEAD' || !r.body) {
          clearTimer();
          res.end();
          return;
        }

        const stream = Readable.fromWeb(r.body);
        const abortAndDestroy = () => {
          clearTimer();
          try { ctrl.abort(); } catch (_) { }
          try { stream.destroy(); } catch (_) { }
        };
        stream.on('error', () => {
          clearTimer();
          if (!res.writableEnded) {
            try { res.end(); } catch (_) { }
          }
        });
        stream.on('end', clearTimer);
        res.on('error', abortAndDestroy);
        res.on('close', () => {
          clearTimer();
          if (!res.writableEnded) abortAndDestroy();
        });
        res.on('finish', clearTimer);
        stream.pipe(res);
      } catch (err) {
        clearTimer();
        if (!res.writableEnded && !res.headersSent) {
          const status = err && err.name === 'AbortError' ? 504 : 502;
          res.writeHead(status, { 'Content-Type': 'text/plain' });
          res.end(String((err && err.message) || err || 'Bridge fetch error').slice(0, 200));
        } else if (!res.writableEnded) {
          try { res.end(); } catch (_) { }
        }
      }
    });

    server.on('error', (err) => {
      logSidecar(`chromium bridge error: ${(err && err.message) || err}`);
      if (chromiumBridgeServer === server) {
        chromiumBridgeServer = null;
        chromiumBridgePort = 0;
      }
      chromiumBridgePromise = null;
      reject(err);
    });

    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      chromiumBridgeServer = server;
      chromiumBridgePort = addr && typeof addr === 'object' ? addr.port : 0;
      logSidecar(`chromium bridge listening on 127.0.0.1:${chromiumBridgePort}`);
      resolve({ port: chromiumBridgePort, token: chromiumBridgeToken });
    });
  });

  return chromiumBridgePromise;
}

async function startSidecar() {
  try {
    await startChromiumFetchBridge();
  } catch (err) {
    logSidecar(`chromium bridge pre-start failed: ${(err && err.message) || err}`);
  }
  const entry = path.join(appRoot(), 'server', 'mediaServer.js');
  sidecarPort = 0;
  sidecarAuthToken = crypto.randomBytes(32).toString('hex');
  logSidecar(`starting: ${entry}`);
  try {
    const dir = path.dirname(sidecarLogPath());
    fs.mkdirSync(dir, { recursive: true });
    if (sidecarLogFd) {
      try { fs.closeSync(sidecarLogFd); } catch (_) { }
    }
    sidecarLogFd = fs.openSync(sidecarLogPath(), 'a');
  } catch (_) {
    sidecarLogFd = null;
  }
  const mediaDir = mediaDirPath();
  migrateLegacyMedia(mediaDir);
  const userDataDir = app.getPath('userData');
  const storeTraktSecret = String(store?.get?.('traktClientSecret', '') || '').trim();
  const storeTraktId = String(store?.get?.('traktClientId', '') || '').trim();
  // Electron binary'sini duz Node gibi calistir (ayri node kurulumu gerekmez).
  const proc = spawn(process.execPath, [entry], {
    cwd: appRoot(),
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      CINEPULSE_PORT: '0',
      CINEPULSE_GATEWAY_TOKEN: sidecarAuthToken,
      CINEPULSE_CHROMIUM_BRIDGE_URL: chromiumBridgePort ? `http://127.0.0.1:${chromiumBridgePort}` : '',
      CINEPULSE_CHROMIUM_BRIDGE_TOKEN: chromiumBridgeToken || '',
      PYTHON_BIN: resolvePythonBin(),
      CINEPULSE_MEDIA_DIR: mediaDir,
      CINEPULSE_USER_DATA: userDataDir,
      ...(!process.env.TRAKT_CLIENT_SECRET && storeTraktSecret ? { TRAKT_CLIENT_SECRET: storeTraktSecret } : {}),
      ...(!process.env.TRAKT_CLIENT_ID && storeTraktId ? { TRAKT_CLIENT_ID: storeTraktId } : {}),
    },
    stdio: ['ignore', 'pipe', sidecarLogFd || 'ignore'],
    windowsHide: true
  });
  sidecarProc = proc;
  let stdoutBuffer = '';
  proc.stdout.on('data', (chunk) => {
    stdoutBuffer += chunk.toString('utf8');
    const lines = stdoutBuffer.split(/\r?\n/);
    stdoutBuffer = lines.pop() || '';
    for (const line of lines) {
      const ready = line.match(/^CINEPULSE_READY:(\{.*\})$/);
      if (ready) {
        try {
          const payload = JSON.parse(ready[1]);
          const port = Number(payload.port);
          if (Number.isInteger(port) && port > 0 && port <= 65535) {
            sidecarPort = port;
            logSidecar(`gateway ready on 127.0.0.1:${port}`);
          }
        } catch (err) {
          logSidecar(`invalid gateway ready message: ${err.message}`);
        }
      } else if (line) {
        logSidecar(`[stdout] ${line}`);
      }
    }
    if (stdoutBuffer.length > 8192) {
      logSidecar(`[stdout] ${stdoutBuffer.slice(-8192)}`);
      stdoutBuffer = '';
    }
  });
  proc.on('error', (err) => {
    logSidecar(`spawn error: ${(err && err.message) || err}`);
  });
  proc.on('exit', async (code, signal) => {
    logSidecar(`exit code=${code} signal=${signal}`);
    if (sidecarProc === proc) {
      sidecarProc = null;
      sidecarPort = 0;
      sidecarAuthToken = '';
    }
    if (sidecarProc && sidecarProc !== proc) return;
    if (isQuitting) return; // Kapanista bilerek olduruldu: uyari gosterme.
    if (!mainWin || mainWin.isDestroyed()) return;
    // Beklenmedik olum: bir kez otomatik yeniden baslat (Cloudstream'in
    // sessiz bozulma eksikligine karsi kendini iyilestiren servis).
    if (sidecarRestarts < 1) {
      sidecarRestarts += 1;
      logSidecar('auto-restart #1');
      await startSidecar();
      if (await waitForSidecar(20)) return;
    }
    dialog.showErrorBox(
      'CinePulse Servis Durdu',
      `Yerel medya servisi kapandi (kod ${code}). HDFC/SetFilm gibi Python cozucu kaynaklar calismaz. Detay: ${sidecarLogPath()}`
    );
  });
}

function resolvePythonBin() {
  if (process.env.PYTHON_BIN) return process.env.PYTHON_BIN;
  /* GOMULU PYTHON (2026-11-18): python-embed/ paketlemede EXE ile tasınır;
     cryptography kurulu gelir. Yukaridaki siraya girmeden once kullanilir —
     kullanici makinesinde Python olmasa bile HDFC/SetFilm/SezonlukDizi/
     SelcukFlix/Dizilla cozuculeri calisir, kurulum sihirbazi acilmaz. */
  try {
    const gomulu = path.join(appRoot(), 'python-embed', process.platform === 'win32' ? 'python.exe' : 'python3');
    if (fs.existsSync(gomulu)) return gomulu;
  } catch (_) { }
  try {
    const saved = store && store.get('pythonBin', null);
    if (saved) return saved;
  } catch (_) { }
  return process.platform === 'win32' ? 'python' : 'python3';
}

function runBin(cmd, args, { timeout = 15000, shell = false } = {}) {
  return new Promise((resolve) => {
    let child;
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      resolve(result);
    };
    // Killing cmd.exe alone may leave a winget child holding its pipes open.
    // Resolve at the deadline independently, and terminate the Windows tree.
    const deadline = setTimeout(() => {
      finish({ ok: false, out: '', err: `Timed out after ${timeout}ms` });
      if (process.platform === 'win32' && child?.pid) {
        const killer = spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
        killer.on('error', () => { try { child.kill(); } catch (_) { } });
      } else { try { child?.kill('SIGKILL'); } catch (_) { } }
    }, timeout);
    try {
      child = execFile(cmd, args, { timeout, windowsHide: true, shell }, (err, stdout, stderr) => {
        finish({ ok: !err, out: String(stdout || stderr || '').trim(), err: err ? String(err.message || err) : '' });
      });
    } catch (e) {
      finish({ ok: false, out: '', err: String(e.message || e) });
    }
  });
}

function rememberPythonBin(bin) {
  try {
    if (store && bin) store.set('pythonBin', bin);
  } catch (_) { }
  try {
    if (bin) process.env.PYTHON_BIN = bin;
  } catch (_) { }
}

async function probePython() {
  const cands = [];
  /* GOMULU PYTHON ONCELIKLI: paketlemede resources/app/python-embed ile
     tasınır ve cryptography kurulu gelir. Sistemde Python olmasa bile
     denetim burada tamamlanir — kurulum sihirbazi hic acilmaz. */
  try {
    const gomulu = path.join(appRoot(), 'python-embed', process.platform === 'win32' ? 'python.exe' : 'python3');
    if (fs.existsSync(gomulu)) cands.push({ cmd: gomulu, args: ['--version'], gomulu: true });
  } catch (_) { }
  try {
    const saved = store && store.get('pythonBin', null);
    if (saved) cands.push({ cmd: saved, args: ['--version'] });
  } catch (_) { }
  if (process.platform === 'win32') {
    cands.push({ cmd: 'python', args: ['--version'] });
    cands.push({ cmd: 'py', args: ['-3', '--version'] });
    const ld = process.env.LOCALAPPDATA || '';
    for (const v of ['313', '312', '311', '310']) {
      if (ld) cands.push({ cmd: path.join(ld, 'Programs', 'Python', `Python${v}`, 'python.exe'), args: ['--version'] });
      cands.push({ cmd: `C:\\Python${v}\\python.exe`, args: ['--version'] });
    }
  } else {
    cands.push({ cmd: 'python3', args: ['--version'] });
    cands.push({ cmd: 'python', args: ['--version'] });
  }
  for (const c of cands) {
    const r = await runBin(c.cmd, c.args, { timeout: 8000 });
    if (r.ok && /python\s+3/i.test(r.out)) {
      const bin = c.cmd === 'py' ? 'py' : c.cmd;
      try { rememberPythonBin(bin); } catch (_) { }
      return { ok: true, bin, version: r.out.split('\n')[0].trim() };
    }
  }
  return { ok: false, bin: cands.length ? cands[0].cmd : 'python', version: '' };
}

async function probeCrypto(pyBin) {
  const r = await runBin(pyBin, ['-c', 'import cryptography; print(cryptography.__version__)'], { timeout: 10000 });
  return { ok: r.ok, version: r.ok ? r.out.split('\n')[0].trim() : '' };
}

async function probeFfmpeg() {
  const cmd = process.platform === 'win32' ? 'ffmpeg' : 'ffmpeg';
  const r = await runBin(cmd, ['-version'], { timeout: 8000 });
  const m = /ffmpeg\s+version\s+([^\s]+)/i.exec(r.out);
  return { ok: r.ok, version: m ? m[1] : '' };
}

async function checkRequirements() {
  const [py, ff] = await Promise.all([probePython(), probeFfmpeg()]);
  const crypto = py.ok ? await probeCrypto(py.bin) : { ok: false, version: '' };
  return { python: py, crypto, ffmpeg: ff };
}

function downloadFile(url, dest, timeout = 300000, expectedSha256 = '', onProgress = null, extraHeaders = null) {
  return new Promise((resolve) => {
    try {
      const parsed = new URL(url);
      const client = parsed.protocol === 'http:' ? http : https;
      const out = fs.createWriteStream(dest);
      let finished = false;
      const done = (resObj) => {
        if (finished) return;
        finished = true;
        resolve(resObj);
      };
      const headers = { 'User-Agent': 'CinePulse-Setup', ...(extraHeaders || {}) };
      if (parsed.hostname === '127.0.0.1' && sidecarAuthToken && !headers['X-Cp-Gateway-Token']) {
        headers['X-Cp-Gateway-Token'] = sidecarAuthToken;
      }
      const req = client.get(url, { headers, timeout }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          out.close();
          try { fs.unlinkSync(dest); } catch (_) { }
          const nextUrl = new URL(res.headers.location, url).toString();
          downloadFile(nextUrl, dest, timeout, expectedSha256, onProgress, extraHeaders).then(done);
          return;
        }
        if (res.statusCode !== 200) {
          out.close();
          try { fs.unlinkSync(dest); } catch (_) { }
          done({ ok: false, err: `HTTP ${res.statusCode}` });
          return;
        }
        const totalBytes = Number(res.headers['content-length'] || 0);
        let downloadedBytes = 0;
        let lastProgressAt = 0;
        if (typeof onProgress === 'function') {
          res.on('data', (chunk) => {
            downloadedBytes += chunk.length;
            const now = Date.now();
            if (now - lastProgressAt >= 200 || (totalBytes > 0 && downloadedBytes >= totalBytes)) {
              lastProgressAt = now;
              const percent = totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
              try { onProgress({ downloadedBytes, totalBytes, percent }); } catch (_) { }
            }
          });
        }
        res.pipe(out);
        out.on('finish', () => {
          // Güvenlik: kurulmadan önce indirilen dosyanın bütünlüğü,
          // manifestteki sha256 ile karşılaştırılır. Uyuşmazsa dosya silinir.
          if (!expectedSha256) return done({ ok: true, sizeBytes: downloadedBytes });
          try {
            const digest = crypto.createHash('sha256').update(fs.readFileSync(dest)).digest('hex');
            if (digest === String(expectedSha256).toLowerCase()) return done({ ok: true, sizeBytes: downloadedBytes });
            try { fs.unlinkSync(dest); } catch (_) { }
            done({ ok: false, err: 'hash-mismatch' });
          } catch (e) {
            done({ ok: false, err: String((e && e.message) || e) });
          }
        });
        out.on('error', (e) => {
          try { fs.unlinkSync(dest); } catch (_) { }
          done({ ok: false, err: String((e && e.message) || e) });
        });
      });
      req.on('error', (e) => {
        try { out.close(); } catch (_) { }
        try { fs.unlinkSync(dest); } catch (_) { }
        done({ ok: false, err: String((e && e.message) || e) });
      });
      req.on('timeout', () => {
        try { req.destroy(); } catch (_) { }
        try { out.close(); } catch (_) { }
        try { fs.unlinkSync(dest); } catch (_) { }
        done({ ok: false, err: 'timeout' });
      });
    } catch (e) {
      resolve({ ok: false, err: String((e && e.message) || e) });
    }
  });
}

function linuxPkgManager() {
  const bins = [
    ['apt-get', ['install', '-y']],
    ['dnf', ['install', '-y']],
    ['pacman', ['-S', '--noconfirm']],
    ['zypper', ['install', '-y']]
  ];
  for (const [bin, args] of bins) {
    try {
      const p = require('child_process').execFileSync('which', [bin], { timeout: 4000 }).toString().trim();
      if (p) return { bin: p, args };
    } catch (_) { }
  }
  return null;
}

async function pkexecAvailable() {
  const r = await runBin('which', ['pkexec'], { timeout: 4000 });
  return r.ok && Boolean(r.out);
}

/* ---- Kurulum penceresi (geleneksel sihirbaz) ---- */
let setupWin = null;
let setupResolve = null;

const SETUP_HTML = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8">
<title>CinePulse Kurulum</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0d0f17;color:#e8ecf3;font-family:'Segoe UI',system-ui,sans-serif}
.wrap{max-width:520px;margin:0 auto;padding:26px 26px 20px}
.brand{font-size:26px;font-weight:800}.brand b{color:#e11d48}
.sub{color:#94a3b8;font-size:13px;margin:4px 0 18px}
.item{display:flex;align-items:center;gap:12px;background:#141824;border:1px solid rgba(255,255,255,.08);border-radius:12px;padding:11px 14px;margin-bottom:10px}
.dot{width:11px;height:11px;border-radius:50%;background:#64748b;flex:none}
.dot.ok{background:#10b981;box-shadow:0 0 8px #10b981}.dot.missing{background:#ef4444}
.dot.working{background:#f59e0b;box-shadow:0 0 8px #f59e0b;animation:bl 1s infinite alternate}
.dot.skip{background:#64748b}.dot.optional{background:#38bdf8}
@keyframes bl{to{opacity:.4}}
.info{min-width:0;flex:1}.name{font-weight:700;font-size:14px}.desc{color:#94a3b8;font-size:12px;margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.state{font-size:12px;font-weight:700;flex:none}
.st-ok{color:#10b981}.st-missing{color:#ef4444}.st-working{color:#f59e0b}.st-skip{color:#94a3b8}
.log{background:#080a10;border:1px solid rgba(255,255,255,.08);border-radius:12px;height:150px;overflow-y:auto;padding:10px 12px;font-family:Consolas,monospace;font-size:11.5px;line-height:1.55;color:#b6c2d2;margin:6px 0 12px}
.log .t{color:#38bdf8}.log .ok{color:#10b981}.log .err{color:#f87171}
.bar{height:8px;background:#1c2230;border-radius:99px;overflow:hidden;margin-bottom:14px}
.bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#e11d48,#f59e0b);transition:width .3s}
.btns{display:flex;gap:10px;justify-content:flex-end}
button{border:0;border-radius:9px;padding:9px 18px;font-size:13.5px;font-weight:700;cursor:pointer}
.primary{background:#e11d48;color:#fff}.primary:disabled{opacity:.5;cursor:default}
.ghost{background:transparent;color:#94a3b8;border:1px solid rgba(255,255,255,.15)}
.note{color:#64748b;font-size:11.5px;margin-top:10px;text-align:center}
</style></head><body><div class="wrap">
<div class="brand">Cine<span style="color:#e11d48">Pulse</span> Kurulum</div>
<div class="sub">Gerekli uygulamalar denetleniyor. Eksikler <b>otomatik kuruluyor</b>, bitince uygulama açılıyor.</div>
<div id="items"></div>
<div class="log" id="log"></div>
<div class="bar"><i id="bar"></i></div>
<div class="btns">
<button class="ghost" id="btnSkip">Atla ve Aç</button>
<button class="primary" id="btnRetry" disabled>Tekrar Dene</button>
</div>
<div class="note" id="note"></div>
</div><script>
const api = window.CinePulseDesktop;
const itemsEl = document.getElementById('items');
const logEl = document.getElementById('log');
const barEl = document.getElementById('bar');
const btnSkip = document.getElementById('btnSkip');
const btnRetry = document.getElementById('btnRetry');
const noteEl = document.getElementById('note');
function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
function logRaw(html, cls){const d=document.createElement('div');if(cls)d.className=cls;d.innerHTML=html;logEl.appendChild(d);logEl.scrollTop=logEl.scrollHeight;}
function renderItems(items){
  itemsEl.innerHTML = items.map(function(it){
    const st = it.state === 'ok' ? '<span class="st-ok">Hazır</span>'
      : it.state === 'working' ? '<span class="st-working">Kuruluyor…</span>'
      : it.state === 'error' ? '<span class="st-missing">Hata</span>'
      : it.state === 'skip' ? '<span class="st-skip">Atlandı</span>'
      : it.state === 'optional' ? '<span class="st-skip">İsteğe bağlı</span>'
      : '<span class="st-missing">Eksik</span>';
    return '<div class="item"><span class="dot ' + it.state + '"></span>' +
      '<div class="info"><div class="name">' + esc(it.label) + '</div>' +
      '<div class="desc">' + esc(it.detail || '') + '</div></div>' +
      '<div class="state">' + st + '</div></div>';
  }).join('');
}
if (api && api.setupOnProgress) {
  api.setupOnProgress(function (msg) {
    if (!msg) return;
    if (msg.type === 'status') renderItems(msg.items || []);
    else if (msg.type === 'log') logRaw(msg.html || esc(msg.line || ''));
    else if (msg.type === 'progress') barEl.style.width = Math.max(0, Math.min(100, msg.value || 0)) + '%';
    else if (msg.type === 'note') noteEl.textContent = msg.text || '';
    else if (msg.type === 'done') {
      btnRetry.disabled = false;
      barEl.style.width = '100%';
      if (msg.ok) { noteEl.textContent = 'Tamamlandı, uygulama açılıyor…'; }
      else { noteEl.textContent = 'Bazı kurulumlar tamamlanamadı. Tekrar deneyebilir ya da atlayabilirsin.'; }
    }
  });
}
btnSkip.onclick = function () { if (api && api.setupAction) api.setupAction('skip'); };
btnRetry.onclick = function () { btnRetry.disabled = true; if (api && api.setupAction) api.setupAction('install'); };
if (api && api.setupAction) { setTimeout(function () { api.setupAction('install'); }, 700); }
</script></body></html>`;

function setupSend(msg) {
  try {
    if (setupWin && !setupWin.isDestroyed()) setupWin.webContents.send('cinepulse:setup-progress', msg);
  } catch (_) { }
}

function setupItemsFromReq(req) {
  const items = [];
  items.push({
    id: 'python',
    label: 'Python 3',
    detail: req.python.ok ? req.python.version : 'HDFC / SetFilm / SezonlukDizi / SelcukFlix / Dizilla çözücüler için gerekli',
    state: req.python.ok ? 'ok' : 'missing'
  });
  items.push({
    id: 'crypto',
    label: 'Python cryptography paketi',
    detail: req.crypto.ok ? ('v' + req.crypto.version) : 'SelcukFlix ve Dizilla şifre çözümü için gerekli',
    state: req.crypto.ok ? 'ok' : 'missing'
  });
  items.push({
    id: 'ffmpeg',
    label: 'FFmpeg (isteğe bağlı)',
    detail: req.ffmpeg.ok ? req.ffmpeg.version : 'Yalnızca MKV dönüştürme için; yokluğu engel değil',
    state: req.ffmpeg.ok ? 'ok' : 'optional'
  });
  return items;
}

async function installPythonWindows() {
  // Wine usually has no AppX winget alias. Check before invoking it.
  const available = await runBin('cmd.exe', ['/d', '/s', '/c', 'where winget'], { timeout: 3000 });
  if (available.ok) {
    setupSend({ type: 'log', line: '[python] winget deneniyor (en fazla 45 saniye)…' });
    const wing = await runBin('cmd.exe', ['/d', '/s', '/c', 'winget install -e --id Python.Python.3.12 --silent --accept-package-agreements --accept-source-agreements'], { timeout: 45000 });
    setupSend({ type: 'log', line: `[python] winget: ${wing.ok ? 'tamamlandı' : 'başarısız; doğrudan kurucuya geçiliyor'}` });
  } else {
    setupSend({ type: 'log', line: '[python] winget yok; python.org kurucusuna geçiliyor.' });
  }
  let probe = await probePython();
  if (probe.ok) {
    rememberPythonBin(probe.bin);
    setupSend({ type: 'log', html: '<span class="ok">[python]</span> ' + probe.version });
    return true;
  }
  // 2) yedek: python.org kurucusu, sessiz, kullaniciya ozel + PATH
  try {
    const url = 'https://www.python.org/ftp/python/3.12.8/python-3.12.8-amd64.exe';
    const dest = path.join(os.tmpdir(), 'cinepulse-python-setup.exe');
    setupSend({ type: 'log', line: '[python] python.org kurucusu indiriliyor… (bu biraz sürebilir)' });
    const dl = await downloadFile(url, dest, 600000);
    if (!dl.ok) {
      setupSend({ type: 'log', html: '<span class="err">[python]</span> indirilemedi: ' + dl.err });
      return false;
    }
    setupSend({ type: 'log', line: '[python] sessiz kurulum çalışıyor…' });
    await runBin(dest, ['/quiet', 'InstallAllUsers=0', 'PrependPath=1', 'Include_pip=1'], { timeout: 600000 });
    try { fs.unlinkSync(dest); } catch (_) { }
  } catch (e) {
    setupSend({ type: 'log', html: '<span class="err">[python]</span> ' + String((e && e.message) || e) });
    return false;
  }
  probe = await probePython();
  if (probe.ok) {
    rememberPythonBin(probe.bin);
    setupSend({ type: 'log', html: '<span class="ok">[python]</span> ' + probe.version });
    return true;
  }
  setupSend({ type: 'log', html: '<span class="err">[python]</span> kuruldu ama bulunamadı; bilgisayarı yeniden başlatıp tekrar dene.' });
  return false;
}

async function installPythonLinux() {
  const pm = linuxPkgManager();
  if (!pm) {
    setupSend({ type: 'log', html: '<span class="err">[python]</span> paket yöneticisi bulunamadı; lütfen python3 paketini el ile kur.' });
    return false;
  }
  if (!(await pkexecAvailable())) {
    setupSend({ type: 'log', html: '<span class="err">[python]</span> pkexec yok; uçbirimde şunu çalıştır: <b>' + pm.bin + ' ' + pm.args.join(' ') + ' python3</b>' });
    return false;
  }
  setupSend({ type: 'log', line: `[python] yönetici izni isteniyor (${pm.bin})…` });
  const r = await runBin('pkexec', [pm.bin, ...pm.args, 'python3'], { timeout: 600000 });
  const probe = await probePython();
  if (probe.ok) {
    rememberPythonBin(probe.bin);
    setupSend({ type: 'log', html: '<span class="ok">[python]</span> ' + probe.version });
    return true;
  }
  setupSend({ type: 'log', html: '<span class="err">[python]</span> ' + (r.err || 'kurulum başarısız') });
  return false;
}

async function installCrypto(pyBin) {
  setupSend({ type: 'log', line: '[cryptography] pip denetleniyor…' });
  let pip = await runBin(pyBin, ['-m', 'pip', '--version'], { timeout: 30000 });
  if (!pip.ok) {
    setupSend({ type: 'log', line: '[cryptography] ensurepip çalışıyor…' });
    await runBin(pyBin, ['-m', 'ensurepip', '--upgrade'], { timeout: 120000 });
    pip = await runBin(pyBin, ['-m', 'pip', '--version'], { timeout: 30000 });
  }
  if (!pip.ok) {
    setupSend({ type: 'log', html: '<span class="err">[cryptography]</span> pip yok; cryptography kurulamadı.' });
    return false;
  }
  setupSend({ type: 'log', line: '[cryptography] indirilip kuruluyor… (ilk seferde sürebilir)' });
  let inst = await runBin(pyBin, ['-m', 'pip', 'install', '--disable-pip-version-check', 'cryptography'], { timeout: 300000 });
  if (!inst.ok) {
    setupSend({ type: 'log', line: '[cryptography] kullanıcı dizinine deneniyor…' });
    inst = await runBin(pyBin, ['-m', 'pip', 'install', '--user', '--disable-pip-version-check', 'cryptography'], { timeout: 300000 });
  }
  const probe = await probeCrypto(pyBin);
  setupSend({ type: 'log', html: probe.ok ? `<span class="ok">[cryptography]</span> v${probe.version}` : '<span class="err">[cryptography]</span> kurulamadı.' });
  return probe.ok;
}

async function installFfmpegBestEffort() {
  try {
    if (process.platform === 'win32') {
      const available = await runBin('cmd.exe', ['/d', '/s', '/c', 'where winget'], { timeout: 3000 });
      if (!available.ok) return false;
      const r = await runBin('cmd.exe', ['/d', '/s', '/c', 'winget install -e --id Gyan.FFmpeg --silent --accept-package-agreements --accept-source-agreements'], { timeout: 45000 });
      return r.ok;
    }
    const pm = linuxPkgManager();
    if (pm && (await pkexecAvailable())) {
      const r = await runBin('pkexec', [pm.bin, ...pm.args, 'ffmpeg'], { timeout: 600000 });
      return r.ok;
    }
  } catch (_) { }
  return false;
}

async function runSetupInstall() {
  setupSend({ type: 'progress', value: 5 });
  let req = await checkRequirements();
  setupSend({ type: 'status', items: setupItemsFromReq(req) });
  const needPython = !req.python.ok;
  const needCrypto = !req.crypto.ok;
  const needFfmpeg = !req.ffmpeg.ok;

  if (!needPython && !needCrypto && !needFfmpeg) {
    setupSend({ type: 'done', ok: true });
    setTimeout(() => finishSetup(true), 600);
    return;
  }

  const markWorking = (id) => {
    req = { ...req };
    setupSend({
      type: 'status',
      items: setupItemsFromReq({
        python: needPython && id === 'python' ? { ok: false, version: '' } : req.python,
        crypto: needCrypto && id === 'crypto' ? { ok: false, version: '' } : req.crypto,
        ffmpeg: needFfmpeg && id === 'ffmpeg' ? { ok: false, version: '' } : req.ffmpeg
      }).map((it) => (it.id === id && it.state === 'missing' ? { ...it, state: 'working', detail: 'Otomatik kuruluyor…' } : it))
    });
  };

  if (needPython) {
    markWorking('python');
    const ok = process.platform === 'win32' ? await installPythonWindows() : await installPythonLinux();
    setupSend({ type: 'progress', value: 40 });
    if (!ok) {
      setupSend({ type: 'done', ok: false });
      return;
    }
  }
  if (needCrypto || needPython) {
    const probe = await probePython();
    const pyBin = probe.ok ? probe.bin : resolvePythonBin();
    if (probe.ok) rememberPythonBin(pyBin);
    markWorking('crypto');
    const ok = probe.ok ? await installCrypto(pyBin) : false;
    setupSend({ type: 'progress', value: 75 });
    if (!ok) {
      setupSend({ type: 'done', ok: false });
      return;
    }
  }
  if (needFfmpeg) {
    markWorking('ffmpeg');
    const ok = await installFfmpegBestEffort();
    setupSend({ type: 'log', line: ok ? '[ffmpeg] kuruldu.' : '[ffmpeg] atlandı (isteğe bağlı).' });
    setupSend({ type: 'progress', value: 90 });
  }

  req = await checkRequirements();
  setupSend({ type: 'status', items: setupItemsFromReq(req) });
  setupSend({ type: 'progress', value: 100 });
  const ok = req.python.ok && req.crypto.ok;
  setupSend({ type: 'done', ok });
  setTimeout(() => finishSetup(ok), ok ? 900 : 400);
}

function finishSetup(ok) {
  try {
    if (setupWin && !setupWin.isDestroyed()) setupWin.close();
  } catch (_) { }
  setupWin = null;
  if (setupResolve) {
    const r = setupResolve;
    setupResolve = null;
    r(ok ? 'ready' : 'failed');
  }
}

function openSetupWindow() {
  return new Promise((resolve) => {
    setupResolve = resolve;
    setupWin = new BrowserWindow({
      width: 560,
      height: 660,
      resizable: false,
      minimizable: false,
      maximizable: false,
      autoHideMenuBar: true,
      backgroundColor: '#0d0f17',
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false
      }
    });
    setupWin.once('ready-to-show', () => {
      try {
        if (!setupWin.isDestroyed()) setupWin.show();
      } catch (_) { }
    });
    setupWin.on('closed', () => {
      setupWin = null;
      if (setupResolve) {
        const r = setupResolve;
        setupResolve = null;
        r('skip');
      }
    });
    setupWin.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(SETUP_HTML)}`);
  });
}

/* ---- Gizli WebView: origin basina kalici Cloudflare + cookie cozucu ----
   Tek pencere .nl <-> .mobi arasinda ping-pong yapinca her filmde 15-20 sn
   kaybediyordu; origin basina ayri gizli pencere (en fazla 4) sayesinde
   Rapidrame (.nl) ve Closeload (.mobi) paralel ve ~1-2 sn'de cozulur. */
const ghostWins = new Map(); // origin -> BrowserWindow
const ghostIds = new Set();
let ghostFilterInstalled = false;

function ensureGhost(originKey = 'default') {
  const key = String(originKey || 'default');
  const existing = ghostWins.get(key);
  if (existing && !existing.isDestroyed()) {
    ghostWin = existing;
    return existing;
  }
  while (ghostWins.size >= 12) {
    const oldestKey = ghostWins.keys().next().value;
    const oldest = ghostWins.get(oldestKey);
    ghostWins.delete(oldestKey);
    try { if (oldest && !oldest.isDestroyed()) { ghostIds.delete(oldest.webContents.id); oldest.destroy(); } } catch (_) {}
  }
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 800,
    webPreferences: {
      // Ana pencereyle ayni session: cozulen cookie tum uygulamaya yarar.
      partition: 'persist:cinepulse',
      images: false,
      javascript: true
    }
  });
  win.webContents.setUserAgent(REAL_UA);
  const wcId = win.webContents.id;
  ghostIds.add(wcId);
  win.on('closed', () => {
    ghostIds.delete(wcId);
    if (ghostWins.get(key) === win) ghostWins.delete(key);
  });
  if (!ghostFilterInstalled) {
    ghostFilterInstalled = true;
    // Medya, YouTube iframe'i ve analitik yukunu engelle (CF challenge subFrame kullandigi icin genel subFrame engellenmez!).
    win.webContents.session.webRequest.onBeforeRequest((details, cb) => {
      if (!ghostIds.has(details.webContentsId)) return cb({});
      const u = (details.url || '').toLowerCase();
      if (['media', 'image', 'stylesheet', 'font'].includes(details.resourceType)
        || /\.(mp4|m3u8|mpd|ts|webm|vtt|png|jpe?g|gif|webp|svg|woff2?|css)(\?|$)/.test(u)
        || /youtube\.com|youtu\.be|vimeo\.com|googletagmanager\.com|google-analytics\.com|wargamings\.net|yandex\.ru|doubleclick\.net|histats\.com/.test(u)) {
        return cb({ cancel: true });
      }
      cb({});
    });
  }
  ghostWins.set(key, win);
  ghostWin = win;
  return win;
}

function destroyAllGhosts() {
  for (const [, w] of ghostWins) {
    try { if (w && !w.isDestroyed()) w.destroy(); } catch (_) {}
  }
  ghostWins.clear();
  ghostIds.clear();
  ghostWin = null;
}

function isChallengeHtml(title, html) {
  const t = (title || '').toLowerCase();
  const h = (html || '').toLowerCase().slice(0, 4000);
  if (t.includes('attention required')) return false;
  return (
    t.includes('just a moment') ||
    t.includes('bir dakika') ||
    h.includes('cf-challenge') ||
    (h.includes('challenge-platform') && (t.includes('just a moment') || h.includes('cf-chl'))) ||
    h.includes('verifying you are human')
  );
}

async function ghostResolve(targetUrl, { timeout = 30000, waitAfterLoad = 400, referer = '' } = {}) {
  let originKey = 'default';
  try { originKey = new URL(targetUrl).origin; } catch (_) {}
  const win = ensureGhost(originKey);
  const alive = () => Boolean(win && !win.isDestroyed() && win.webContents && !win.webContents.isDestroyed());
  const emptyResult = () => ({ ok: false, url: targetUrl, html: '', cookies: [] });
  // executeJavaScript asla sonsuza kadar asili kalmasin (aksinde resolver kuyrugu kilitlenir).
  const jsCalistir = (kod, ms = 4000) => {
    if (!alive()) return Promise.resolve(null);
    return new Promise((resolve) => {
      let done = false;
      const finish = (val) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(val);
      };
      const timer = setTimeout(() => finish(null), ms);
      try {
        win.webContents.executeJavaScript(kod, true).then(finish, () => finish(null));
      } catch (_) {
        finish(null);
      }
    });
  };
  const domBekle = (ms) => new Promise((resolve) => {
    if (!alive()) return resolve();
    let done = false;
    let timer = null;
    const bitir = () => {
      if (done) return;
      done = true;
      if (timer) clearTimeout(timer);
      try {
        if (win && !win.isDestroyed()) {
          win.removeListener('closed', bitir);
          if (win.webContents && !win.webContents.isDestroyed()) {
            win.webContents.removeListener('dom-ready', bitir);
            win.webContents.removeListener('did-fail-load', bitir);
          }
        }
      } catch (_) {}
      resolve();
    };
    win.once('closed', bitir);
    win.webContents.once('dom-ready', bitir);
    win.webContents.once('did-fail-load', bitir);
    timer = setTimeout(bitir, ms);
  });
  const sayfaIciAl = async (adres) => {
    try {
      const isXhrEndpoint = /\/(?:search|ajax)\/|\/video\/(?!embed)/i.test(adres);
      const r = await jsCalistir(
        `(async () => {
          try {
            const c = new AbortController();
            const z = setTimeout(() => c.abort(), 7000);
            const hdrs = ${isXhrEndpoint ? `{ 'X-Requested-With': 'XMLHttpRequest' }` : `{ 'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' }`};
            const r = await fetch(${JSON.stringify(adres)}, {
              credentials: 'include',
              headers: hdrs,
              signal: c.signal
            });
            clearTimeout(z);
            const t = await r.text();
            return { ok: r.ok, status: r.status, text: t };
          } catch (e) { return { ok: false, status: 0, text: '' }; }
        })()`,
        9000
      );
      if (r?.ok && r.text && !isChallengeHtml('', r.text) && !/^\s*access denied\s*$/i.test(r.text)) {
        return r.text;
      }
    } catch (_) { }
    return '';
  };

  // 1) Hizli yol (olcum 2026-11-23: ~150-500 ms): hedefin origin'ine gir + ayni-origin
  //    sayfa ici fetch at (hem /rplayer/ hem /video/embed/ boylece 200 + 37KB doner).
  //    NOT: filmmakinesi.to ana site sayfalari (/film/, /dizi/, /arama/) fetch()
  //    (Sec-Fetch-Dest: empty) gordugunde sahte/honeypot embed basiyor; o yuzden
  //    filmmakinesi.to ana domain'i dogrudan 2. yoldan (loadURL document) yuklenir.
  try {
    const tgtUrlObj = new URL(targetUrl);
    const tgtOrigin = tgtUrlObj.origin;
    const anaFmSayfasi = /^(?:www\.)?filmmakinesi\.to$/i.test(tgtUrlObj.hostname);
    if (!alive()) return emptyResult();
    let curOrigin = 'null';
    try { curOrigin = new URL(win.webContents.getURL() || 'about:blank').origin; } catch (_) { }
    if (tgtOrigin !== 'null' && !anaFmSayfasi) {
      if (curOrigin !== tgtOrigin) {
        const hazir = domBekle(Math.min(timeout, 6000));
        if (!alive()) return emptyResult();
        win.webContents.loadURL(`${tgtOrigin}/`, { userAgent: REAL_UA }).catch(() => { });
        await hazir;
        if (!alive()) return emptyResult();
        // Origin CF challenge verdiyse gecmesini bekle.
        const chBitis = Date.now() + Math.min(timeout, 10000);
        while (Date.now() < chBitis && alive()) {
          const st = await jsCalistir(
            `({ t: document.title || '', h: document.documentElement ? document.documentElement.outerHTML.slice(0, 4000) : '' })`,
            2500
          );
          if (st && !isChallengeHtml(st.t, st.h)) break;
          await new Promise((r) => setTimeout(r, 600));
        }
      }
      if (!alive()) return emptyResult();
      let hizli = await sayfaIciAl(targetUrl);
      if (hizli) {
        // Closeload (.mobi/video/embed/): gercek m3u8'i async POST /kn/ ile
        // window.knAdres'e yazar (statik HTML'deki i76a 90 sn'lik videosamplemp4 tuzagi).
        // Ayni origin'de (tgtOrigin) belgeyi yazip gercek Chromium'da git() -> /kn/ calistir.
        let knAdres = '';
        let knT = [];
        if (/window\.knKapi\s*=\s*1/i.test(hizli)) {
          try {
            await jsCalistir(
              `(() => { window.knAdres = undefined; window.knT = []; document.open(); document.write(${JSON.stringify(hizli)}); document.close(); return true; })()`,
              3000
            );
            const knBitis = Date.now() + 3500;
            while (Date.now() < knBitis && alive()) {
              const kn = await jsCalistir(
                `({ adres: typeof window.knAdres === 'string' ? window.knAdres : '', t: Array.isArray(window.knT) ? window.knT : [] })`,
                1500
              );
              if (kn?.adres && /^https?:\/\//i.test(kn.adres)) {
                knAdres = kn.adres;
                knT = kn.t || [];
                break;
              }
              await new Promise((r) => setTimeout(r, 120));
            }
            // Closeload betiklerinin arka planda zamanlayici/XHR birakip ghostWin'i
            // kilitlemesini onlemek icin sayfayi temizle.
            await jsCalistir(`(() => { try { window.stop(); document.open(); document.write('<!doctype html><html><body></body></html>'); document.close(); } catch (_) {} return true; })()`, 1500);
          } catch (_) { }
          if (knAdres) {
            hizli = `<meta name="cp-kn-adres" content="${knAdres.replace(/"/g, '&quot;')}">\n${hizli}`;
          }
        }
        if (!alive()) return emptyResult();
        const cookieRows = await win.webContents.session.cookies.get({ url: targetUrl }).catch(() => []);
        return {
          ok: true,
          url: targetUrl,
          html: hizli,
          ...(knAdres ? { knAdres, knT } : {}),
          cookies: cookieRows.map((c) => ({ name: c.name, value: c.value, domain: c.domain })),
        };
      }
    }
  } catch (_) { }

  if (!alive()) return emptyResult();
  // 2) Yedek yol: tam sayfa yukle + challenge bekle.
  const loadOptions = { userAgent: REAL_UA };
  try {
    const refererUrl = new URL(String(referer || ''));
    if (refererUrl.protocol === 'http:' || refererUrl.protocol === 'https:') {
      loadOptions.extraHeaders = `Referer: ${refererUrl.href}\r\n`;
    }
  } catch (_) { }
  const domHazir = domBekle(Math.min(timeout, 4500));
  if (!alive()) return emptyResult();
  win.webContents.loadURL(targetUrl, loadOptions).catch(() => { });
  await domHazir;
  if (!alive()) return emptyResult();
  const deadline = Date.now() + timeout;
  let html = '';
  let ilk = true;
  // Challenge cozumu icin bekle: sayfa basligi normallesene kadar yokla.
  while (Date.now() < deadline && alive()) {
    if (!ilk) await new Promise((r) => setTimeout(r, 700));
    ilk = false;
    const state = await jsCalistir(
      `({ t: document.title || '', h: document.documentElement ? document.documentElement.outerHTML.slice(0, 6000) : '' })`,
      2500
    );
    if (!state) continue;
    html = state.h || '';
    if (!isChallengeHtml(state.t, html)) break;
  }
  if (!alive()) return emptyResult();
  await new Promise((r) => setTimeout(r, Math.min(waitAfterLoad, 200)));
  if (!alive()) return emptyResult();
  // Closeload (.mobi/video/embed/) gercek m3u8 adresini async POST /kn/ ile
  // window.knAdres'e yazar (statik HTML'deki i76a 90 sn'lik videosamplemp4 tuzagi).
  let knAdres = '';
  let knT = [];
  if (/\/video\/embed\//i.test(targetUrl)) {
    const knBitis = Math.min(deadline, Date.now() + 5000);
    while (Date.now() < knBitis && alive()) {
      try {
        const kn = await win.webContents.executeJavaScript(
          `({ kapi: !!window.knKapi, adres: typeof window.knAdres === 'string' ? window.knAdres : '', t: Array.isArray(window.knT) ? window.knT : [] })`,
          true
        );
        if (kn?.adres && /^https?:\/\//i.test(kn.adres)) {
          knAdres = kn.adres;
          knT = kn.t || [];
          break;
        }
        if (!kn?.kapi) break;
      } catch (_) { break; }
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  if (!alive()) return emptyResult();
  try {
    html = await win.webContents.executeJavaScript(
      `document.documentElement ? document.documentElement.outerHTML : ''`,
      true
    );
  } catch (_) { }
  if (knAdres && html) {
    const meta = `<meta name="cp-kn-adres" content="${knAdres.replace(/"/g, '&quot;')}">`;
    html = `${meta}\n${html}`;
  }
  if (!alive()) return emptyResult();
  const finalUrl = win.webContents.getURL();
  const cookieUrls = new Set([targetUrl, finalUrl].filter(Boolean));
  const cookieRows = await Promise.all([...cookieUrls].map((url) =>
    win.webContents.session.cookies.get({ url }).catch((error) => {
      logSidecar(`ghost cookie read failed for ${new URL(url).origin}: ${error.message}`);
      return [];
    })
  ));
  const cookies = [...new Map(cookieRows.flat().map((cookie) => [
    `${cookie.domain}:${cookie.name}`,
    cookie
  ])).values()];
  return {
    ok: true,
    url: finalUrl,
    html: html || '',
    ...(knAdres ? { knAdres, knT } : {}),
    cookies: cookies.map((c) => ({ name: c.name, value: c.value, domain: c.domain }))
  };
}

/* ---- Chromium ag yigini ile fetch (Node proxy'nin CF 403'u icin) ----
   Olcum 2026-11-23: hdfc /video/<id>/ Node proxy'den 403, Chromium'dan 200 (138 ms).
   Chromium Referer/Cookie/Origin basliklarini elle kabul etmez (ERR_BLOCKED_BY_CLIENT);
   X-CP-* olarak gonderilir, onBeforeSendHeaders gercek basliga cevirir. */
let netOturumu = null;
function netSession() {
  if (netOturumu) return netOturumu;
  const { session } = require('electron');
  netOturumu = session.fromPartition('persist:cinepulse');
  netOturumu.webRequest.onBeforeSendHeaders((details, cb) => {
    const h = details.requestHeaders || {};
    for (const [ozel, gercek] of [['X-CP-Referer', 'Referer'], ['X-CP-Cookie', 'Cookie'], ['X-CP-Origin', 'Origin']]) {
      const eslesen = Object.keys(h).find((k) => k.toLowerCase() === ozel.toLowerCase());
      if (eslesen && h[eslesen]) {
        const val = h[eslesen];
        if (gercek === 'Cookie') {
          const cookieKey = Object.keys(h).find((k) => k.toLowerCase() === 'cookie');
          const existingCookie = cookieKey ? h[cookieKey] : '';
          if (cookieKey && cookieKey !== 'Cookie') delete h[cookieKey];
          h.Cookie = existingCookie ? `${existingCookie}; ${val}` : val;
        } else {
          h[gercek] = val;
        }
        delete h[eslesen];
      }
    }
    // Electron file:// origin'i yuzunden YouTube embed Error 153 / 152-4 vermesin.
    // KRITIK: Sadece /embed/ belge yuklemesinde Referer verilir; youtubei/v1/player
    // gibi ic API isteklerinin Origin/Referer basliklarina ASLA dokunulmaz (aksi halde siyah ekran olur).
    if (/^https?:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\//i.test(details.url || '')) {
      const refKey = Object.keys(h).find((k) => k.toLowerCase() === 'referer');
      const refVal = refKey ? h[refKey] : '';
      if (!refVal || /^file:|^null$/i.test(String(refVal))) {
        h.Referer = 'https://cinepulse.app/';
      }
    }
    cb({ requestHeaders: h });
  });
  return netOturumu;
}

ipcMain.handle('cinepulse:motor-fetch', async (_e, url, opts = {}) => {
  try {
    if (!url || !/^https?:\/\//i.test(url)) return { ok: false, status: 0, error: 'bad-url' };
    const headers = { 'User-Agent': REAL_UA, ...(opts.headers || {}) };
    const ctrl = new AbortController();
    const zaman = setTimeout(() => ctrl.abort(), Math.max(3000, Math.min(25000, opts.timeoutMs || 14000)));
    try {
      const r = await fetch(url, {
        method: opts.method || 'GET',
        headers,
        body: typeof opts.body === 'string' ? opts.body : undefined,
        redirect: opts.redirect || 'follow',
        signal: ctrl.signal,
      });
      const text = await r.text();
      const respHeaders = {};
      try { r.headers.forEach((v, k) => { respHeaders[k.toLowerCase()] = v; }); } catch (_) {}
      const setCookie = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [];
      return { ok: r.ok, status: r.status, url: r.url, contentType: respHeaders['content-type'] || '', headers: respHeaders, setCookie, text };
    } finally { clearTimeout(zaman); }
  } catch (err) {
    return { ok: false, status: 0, error: String((err && err.message) || err).slice(0, 200) };
  }
});

ipcMain.handle('cinepulse:net-fetch', async (_e, url, opts = {}) => {
  try {
    if (!url || !/^https?:\/\//i.test(url)) return { ok: false, status: 0, error: 'bad-url' };
    const headers = { 'User-Agent': REAL_UA };
    for (const [k, v] of Object.entries(opts.headers || {})) {
      if (v === undefined || v === null) continue;
      const kucuk = k.toLowerCase();
      if (['host', 'content-length', 'connection'].includes(kucuk)) continue;
      if (kucuk === 'user-agent') {
        headers['User-Agent'] = String(v);
      } else {
        headers[k] = String(v);
      }
    }
    const ctrl = new AbortController();
    const zaman = setTimeout(() => ctrl.abort(), Math.max(3000, Math.min(25000, opts.timeoutMs || 12000)));
    try {
      const r = await netSession().fetch(url, {
        method: opts.method || 'GET',
        headers,
        body: typeof opts.body === 'string' ? opts.body : undefined,
        redirect: opts.redirect || 'follow',
        signal: ctrl.signal,
      });
      const text = await r.text();
      const respHeaders = {};
      try { r.headers.forEach((v, k) => { respHeaders[k.toLowerCase()] = v; }); } catch (_) {}
      const setCookie = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [];
      return { ok: r.ok, status: r.status, url: r.url, contentType: respHeaders['content-type'] || '', headers: respHeaders, setCookie, text };
    } finally { clearTimeout(zaman); }
  } catch (err) {
    return { ok: false, status: 0, error: String((err && err.message) || err).slice(0, 200) };
  }
});

ipcMain.handle('cinepulse:ghost-resolve', async (_e, url, opts) => {
  try {
    if (!url || !/^https?:\/\//i.test(url)) return { ok: false, error: 'bad-url' };
    const limitMs = Math.max(8000, Math.min(45000, Number(opts?.timeout) || 22000)) + 3000;
    let zamanlayici = null;
    try {
      return await Promise.race([
        ghostResolve(url, opts || {}),
        new Promise((resolve) => {
          zamanlayici = setTimeout(() => {
            try { if (ghostWin && !ghostWin.isDestroyed()) ghostWin.destroy(); } catch (_) { }
            ghostWin = null;
            resolve({ ok: false, error: 'ghost-timeout' });
          }, limitMs);
        }),
      ]);
    } finally {
      if (zamanlayici) clearTimeout(zamanlayici);
    }
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err).slice(0, 200) };
  }
});

/* ---- Genel Ag Yakalama Cozucusu (sniffStream) & Evrensel Arama (searchPages) ---- */
const SNIFF_AD_TRACKER_RE = /(?:^|[./_-])(doubleclick\.net|googlesyndication\.com|google-analytics\.com|googletagmanager\.com|mc\.yandex\.ru|histats\.com|popads\.net|popcash\.net|exoclick\.com|juicyads\.com|propellerads\.com|adsterra\.com|trafficjunky\.net|adnxs\.com|taboola\.com|outbrain\.com|wargamings\.net|recaptcha|gstatic\.com\/recaptcha|videosample|preroll|vast|1xbet|mostbet|winbet|bahis|casino)(?:[/?#.]|$)|\/ads?\//i;
const SNIFF_MEDIA_RE = /(?:\.(m3u8|mpd|mp4|m4s)(?:[?#].*)?$|\/(?:master\.txt|txt\/master|playlist\.txt|manifest\.php)(?:[?#].*)?$)/i;
const SNIFF_SUBLIST_RE = /\/sublist_[^/]*\.txt(?:[?#].*)?$|\/chunklist[^/]*\.m3u8(?:[?#].*)?$|\/index-[^/]*\.m3u8(?:[?#].*)?$/i;
const SNIFF_CT_RE = /(?:application\/vnd\.apple\.mpegurl|application\/x-mpegurl|audio\/mpegurl|application\/dash\+xml|video\/mp4)/i;
const SEARCH_BLACKLIST_RE = /youtube\.com|youtu\.be|wikipedia\.org|imdb\.com|eksisozluk|sinemalar\.com|beyazperde\.com|boxofficeturkiye|netflix\.com|disneyplus|primevideo|apple\.com|tv\.apple|facebook\.com|instagram\.com|twitter\.com|x\.com|tiktok\.com|reddit\.com|pinterest|bing\.com|microsoft\.com|google\.com|duckduckgo\.com|yandex\.|brave\.com|haberturk|milliyet|hurriyet|sabah\.com|sozcu\.com|ensonhaber|donanimhaber|technopat|webtekno|shiftdelete|turkcealtyazi|opensubtitles|subdl|tmdb\.org|themoviedb\.org|justwatch\.com|rottentomatoes|metacritic|letterboxd|tureng\.com|dictionary\.cambridge|wiktionary\.org|wordreference\.com|nedirnedemek|tvplus\.com\.tr|blutv\.com|exxen\.com|gain\.tv|todtv\.com\.tr|tabii\.com|mubi\.com|puhutv\.com/i;
const SEARCH_CATEGORY_URL_RE = /\/(kategori|category|etiket|tag|tur|genre|yil|year|oyuncu|actor|yonetmen|director|en-cok-begenilen|turkce-dublaj-filmler|turkce-dublaj-diziler|turkce-altyazili-filmler|turkce-altyazili-diziler|turkce-dublaj-bolumler|filmizle\/turkce|dizi-izle\/?$|filmler\/?$|diziler\/?$|filmleri-izle|dizileri-izle)/i;
const SEARCH_POSITIVE_RE = /(izle|film|dizi|bolum|bölüm|sezon|dublaj|sinema|hd|watch|play)/i;
const sniffWins = new Set();
const sniffHandlers = new Map(); // webContentsId -> { onRequestHeaders, referer, extraHeaders }
let sniffHooksInstalled = false;

const DUBLAJ_NUDGE_JS = `(function(){try{
  // 1) Lazy-load / IntersectionObserver uyandirma (hdfilmcehennemi vb.)
  if(!window.__cpScrolled){window.__cpScrolled=true;try{window.scrollTo(0,280);}catch(_){}}

  var isNavOrCat=function(el){
    if(!el)return true;
    var cls=String(el.className||'');
    if(el.getAttribute&&(el.getAttribute('data-video')||el.getAttribute('data-video_url')||el.getAttribute('data-embed')||el.getAttribute('data-part-key')||/alternative-link|language-link/i.test(cls)))return false;
    if(el.closest&&el.closest('header,nav,footer,aside,.navbar,.menu,.menu-item,.sidebar,.breadcrumb,.pagination,.related,.similar,#header,#footer,#menu'))return true;
    var tag=(el.tagName||'').toUpperCase();
    if(tag==='A'){
      var h=(el.getAttribute('href')||'').trim();
      if(h&&h!=='#'&&!/^javascript:/i.test(h)){
        if(/\\/(kategori|category|etiket|tag|turkce-dublaj-filmler|turkce-dublaj-diziler|turkce-altyazili|filmizle\\/turkce|filmler|diziler|bolumler)/i.test(h))return true;
        // Sayfadan baska bir URL'ye goturen normal linke (data-video* yoksa) tiklama!
        if(!el.getAttribute('data-video')&&!el.getAttribute('data-video_url')&&!el.getAttribute('data-embed')&&!el.getAttribute('data-src')&&!el.getAttribute('data-id')&&!el.getAttribute('onclick')&&!/#/.test(h))return true;
      }
    }
    var txt=(el.innerText||el.textContent||'').trim();
    if(/fragman|trailer|yorum|be[gğ]en|payla[sş]|listeye|giri[sş]|kay[ıi]t|sorun/i.test(txt))return true;
    return false;
  };

  // 1b) Dil sekmesi varsa (or. hdfilmcehennemi .nav-tabs / [data-bs-toggle="tab"] / #hdf-lang / .language-link) once Turkce Dublaj sekmesine gec
  if(!window.__cpLangTabClicked){
    var tabs=Array.from(document.querySelectorAll('[data-bs-toggle="tab"],[data-toggle="tab"],.nav-tabs button,.nav-tabs a,.lang-tabs button,.lang-tabs a,#hdf-lang button,#hdf-lang a,.language-link,[data-part-key*="dublaj" i],[data-part-key="turkcedublaj" i]'));
    for(var ti=0;ti<tabs.length;ti++){
      var tb=tabs[ti];
      if(isNavOrCat(tb))continue;
      if(tb.classList&&tb.classList.contains('active'))continue;
      var ttxt=(tb.innerText||tb.textContent||tb.getAttribute('data-part-key')||tb.getAttribute('data-lang')||'').trim();
      if(/t[uü]rk[cç]e\\s*dublaj|\\bdublaj\\b|turkcedublaj|çift\\s*ses|\\bdual\\b|^tr$/i.test(ttxt)&&!/altyaz/i.test(ttxt)){
        window.__cpLangTabClicked=true;
        try{tb.click();}catch(_){}
        break;
      }
    }
  }

  // 2) Gercek oynatici kaynak/dil butonlarini bul (language-link disinda yalniz gercek video kaynak dugmeleri!)
  var srcSelectors='.video-parts a,.video-parts button,.alternative-link[data-video],.alternative-link,.alternative-links button,.alternative-links a,.player-tabs button,.player-tabs a,.parts a,.parts li,.part-list a,.part-list li,[data-part-key*="dublaj" i],[data-part-key="turkcedublaj" i],[data-video_url],[data-video],[data-embed],[data-source],[data-part],[data-dil],[data-player]';
  var srcEls=Array.from(document.querySelectorAll(srcSelectors)).filter(function(el){
    if(isNavOrCat(el))return false;
    var cls=String(el.className||'');
    if(/language-link|lang-btn/i.test(cls)&&!el.getAttribute('data-video')&&!el.getAttribute('data-video_url')&&!el.getAttribute('data-embed'))return false;
    var r=el.getBoundingClientRect();
    return r.width>10&&r.height>10&&r.top>=0&&r.top<1600;
  });

  var dubScore=function(el){
    var pkey=(el.getAttribute('data-part-key')||'').toLowerCase();
    var dlang=(el.getAttribute('data-lang')||'').toLowerCase();
    var txt=(el.innerText||el.textContent||el.getAttribute('title')||dlang||pkey||el.getAttribute('data-type')||'').toLowerCase();
    var vurl=(el.getAttribute('data-video_url')||el.getAttribute('data-embed')||el.getAttribute('data-src')||'').toLowerCase();
    if(/youtube\\.com|youtu\\.be|vimeo\\.com/.test(vurl))return -100;
    if(pkey.indexOf('dublaj')!==-1||dlang==='tr'||/t[uü]rk[cç]e\\s*dublaj|\\btr\\s*dublaj\\b|\\bdublaj\\b|çift\\s*ses|cift\\s*ses|\\bdual\\b/.test(txt))return 100;
    if(/vidmoly|closeload|rapid|fastplay|setplay|vixolity|hdfilm|fullhd|player|kaynak|sunucu|alternatif/.test(txt)&&!/altyaz/.test(txt))return 60;
    if(/altyaz/.test(txt))return 10;
    return 30;
  };

  srcEls.sort(function(a,b){return dubScore(b)-dubScore(a);});

  // Farklı sağlayıcı türlerini (örn. Close + Rapidrame) öne diz ki aynı türden 2 buton arka arkaya gelmesin
  if(srcEls.length>1){
    var firstPass=[];var restPass=[];var seenFamily={};
    for(var si=0;si<srcEls.length;si++){
      var st=(srcEls[si].innerText||srcEls[si].textContent||'').toLowerCase().replace(/[^a-z]+/g,'');
      var fk=/close/.test(st)?'close':/rapid/.test(st)?'rapid':/vidmoly/.test(st)?'vidmoly':/fastplay/.test(st)?'fastplay':/setplay/.test(st)?'setplay':st.slice(0,8)||('i'+si);
      if(!seenFamily[fk]){seenFamily[fk]=1;firstPass.push(srcEls[si]);}
      else{restPass.push(srcEls[si]);}
    }
    srcEls=firstPass.concat(restPass);
  }

  window.__cpSrcIdx=window.__cpSrcIdx||0;
  var nowTs=Date.now();
  var canAdvance=window.__cpSrcIdx===0||window.__cpWantNextSource===true||!window.__cpLastSrcClickAt||(nowTs-window.__cpLastSrcClickAt>=2600);
  if(!window.__cpHdfcMounted&&srcEls.length>0&&canAdvance&&window.__cpSrcIdx<Math.min(srcEls.length,4)){
    window.__cpWantNextSource=false;
    window.__cpLastSrcClickAt=nowTs;
    var chosen=srcEls[window.__cpSrcIdx];
    if(dubScore(chosen)>0){
      window.__cpSrcIdx++;
      var directEmbed=chosen.getAttribute('data-video_url')||chosen.getAttribute('data-embed')||chosen.getAttribute('data-src');
      try{chosen.click();}catch(_){}
      if(directEmbed&&/^https?:\\/\\//i.test(directEmbed)&&!/youtube\\.com|youtu\\.be|vimeo\\.com/i.test(directEmbed)){
        var targetIf=Array.from(document.querySelectorAll('iframe')).find(function(f){
          var s=(f.src||f.getAttribute('data-src')||'').toLowerCase();
          return !/youtube\\.com|youtu\\.be|google|facebook|twitter|doubleclick/.test(s);
        });
        if(targetIf&&targetIf.src!==directEmbed){try{targetIf.src=directEmbed;}catch(_){}}
      }
    }
  } else if(srcEls.length===0&&!window.__cpDubClicked){
    // Genel yedek: buton/tab icinde gercek dublaj/dual sekmesi
    var nodes=Array.from(document.querySelectorAll('button,[role="button"],.tab,.part,li'));
    for(var i=0;i<nodes.length;i++){
      var el=nodes[i];
      if(isNavOrCat(el)||el.children.length>3)continue;
      var txt=(el.innerText||el.textContent||'').trim();
      if(!txt||txt.length>38)continue;
      if(/t[uü]rk[cç]e\\s*dublaj|\\btr\\s*dublaj\\b|^dublaj$|çift\\s*ses|cift\\s*ses|\\bdual\\b/i.test(txt)&&!/altyaz/i.test(txt)){
        var r=el.getBoundingClientRect();
        if(r.width>10&&r.height>10&&r.top>=0&&r.top<1400){window.__cpDubClicked=true;try{el.click();}catch(_){}break;}
      }
    }
  }

  // 3) YouTube/reklam OLMAYAN lazy iframe'leri uyandir
  var iframes=Array.from(document.querySelectorAll('iframe'));
  var center=null;
  var tapCandidates=[];
  for(var j=0;j<iframes.length;j++){
    var f=iframes[j];
    var dsrc=f.getAttribute('data-src')||f.getAttribute('data-litespeed-src')||f.getAttribute('data-lazy-src')||f.getAttribute('data-url');
    if(dsrc&&/^https?:\\/\\//i.test(dsrc)&&!/youtube\\.com|youtu\\.be|vimeo\\.com|google|facebook|doubleclick/i.test(dsrc)&&(!f.src||f.src==='about:blank')){
      try{f.src=dsrc;}catch(_){}
    }
    var curSrc=(f.src||dsrc||'').toLowerCase();
    if(/youtube\\.com|youtu\\.be|google|facebook|doubleclick|cloudflare/.test(curSrc))continue;
    var fr=f.getBoundingClientRect();
    if(fr.width>=240&&fr.height>=150&&fr.top>=0&&fr.top<1200){
      tapCandidates.push({x:Math.round(fr.left+fr.width/2),y:Math.round(fr.top+fr.height/2)});
    }
  }
  if(tapCandidates.length){
    window.__cpTapIdx=((window.__cpTapIdx||0)+1)%tapCandidates.length;
    center=tapCandidates[window.__cpTapIdx];
  }

  // 4) Oynatici icindeki play butonlarini tetikle
  var plays=document.querySelectorAll('.vjs-big-play-button,.plyr__control--overlaid,.jw-icon-display,.jw-display-icon-container,.play-btn,.play-button,#play,#playBtn,.player-overlay,.video-play-button,[aria-label*="Play" i],[aria-label*="Oynat" i],video');
  for(var k=0;k<plays.length&&k<4;k++){
    try{plays[k].click();}catch(_){}
    if(!center){
      var pr=plays[k].getBoundingClientRect();
      if(pr.width>20&&pr.height>20&&pr.top>=0&&pr.top<1200)center={x:Math.round(pr.left+pr.width/2),y:Math.round(pr.top+pr.height/2)};
    }
  }
  return center;
}catch(_){return null;}})()`;

function decodeBingRedirectUrl(href) {
  try {
    const u = new URL(href);
    const p = u.searchParams.get('u');
    if (p && p.startsWith('a1')) {
      let b64 = p.slice(2).replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      return Buffer.from(b64, 'base64').toString('utf8');
    }
  } catch (_) {}
  return href;
}

function searchBrandKey(hostname) {
  const parts = String(hostname || '').toLowerCase().replace(/^www\./, '').split('.');
  if (parts.length >= 2) return parts[parts.length - 2].replace(/\d+$/, '');
  return hostname;
}

async function searchPages(query, opts = {}) {
  const q = String(query || '').trim();
  if (!q) return { ok: false, results: [], error: 'empty-query' };
  const maxHosts = Math.max(2, Math.min(10, Number(opts.maxHosts) || 8));
  const perEngineMs = Math.max(3000, Math.min(9000, Number(opts.timeoutMs) || 4800));

  const primaryEngines = [
    {
      name: 'yandex',
      url: `https://yandex.com.tr/search/?text=${encodeURIComponent(q)}`,
      extract: `(() => Array.from(document.querySelectorAll('a.OrganicTitle-Link, li.serp-item a.Link, h2 a[href^="http"]')).map(a => ({ href: a.href, text: (a.innerText || '').slice(0, 90) })))()`,
    },
    {
      name: 'bing',
      url: `https://www.bing.com/search?q=${encodeURIComponent(q)}&cc=TR&setlang=tr`,
      extract: `(() => Array.from(document.querySelectorAll('li.b_algo h2 a, li.b_algo a[href^="http"]')).map(a => ({ href: a.href, text: (a.innerText || '').slice(0, 90) })))()`,
    },
  ];
  const fallbackEngines = [
    {
      name: 'ddg',
      url: `https://duckduckgo.com/?q=${encodeURIComponent(q)}&kl=tr-tr`,
      extract: `(() => Array.from(document.querySelectorAll('a[data-testid="result-title-a"], .result__a, article a[href^="http"]')).map(a => ({ href: a.href, text: (a.innerText || '').slice(0, 90) })))()`,
    },
    {
      name: 'google',
      url: `https://www.google.com/search?q=${encodeURIComponent(q)}&hl=tr&gl=tr`,
      extract: `(() => Array.from(document.querySelectorAll('#search a[href^="http"]')).filter(a => a.querySelector('h3')).map(a => ({ href: a.href, text: (a.querySelector('h3')?.innerText || '').slice(0, 90) })))()`,
    },
  ];

  const runEngine = (eng) => new Promise((resolve) => {
    let done = false;
    let win = null;
    let timer = null;
    const finish = (arr) => {
      if (done) return;
      done = true;
      if (timer) { clearTimeout(timer); timer = null; }
      if (win) {
        sniffWins.delete(win);
        try { if (!win.isDestroyed()) win.destroy(); } catch (_) {}
        win = null;
      }
      resolve({ eng: eng.name, links: arr });
    };
    try {
      win = new BrowserWindow({
        show: false, width: 1280, height: 800,
        webPreferences: {
          partition: 'cinepulse-search-ephemeral',
          contextIsolation: true, sandbox: true, nodeIntegration: false, javascript: true,
        },
      });
      sniffWins.add(win);
      win.webContents.setAudioMuted(true);
      win.webContents.setUserAgent(REAL_UA);
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      timer = setTimeout(() => finish([]), perEngineMs);
      win.webContents.on('did-finish-load', () => {
        let tries = 0;
        const poll = async () => {
          if (done || !win || win.isDestroyed()) return;
          tries += 1;
          try {
            const curUrl = win.webContents.getURL() || '';
            if (/showcaptcha|\/captcha/i.test(curUrl)) { finish([]); return; }
            const raw = await win.webContents.executeJavaScript(eng.extract, true);
            if (Array.isArray(raw) && raw.length > 0) { finish(raw); return; }
          } catch (_) {}
          if (tries < 5) setTimeout(poll, 400);
          else finish([]);
        };
        setTimeout(poll, 300);
      });
      win.on('closed', () => finish([]));
      win.loadURL(eng.url).catch(() => finish([]));
    } catch (_) {
      finish([]);
    }
  });

  const seenHosts = new Set();
  const brandCount = new Map();
  const results = [];
  const collect = (engName, links) => {
    for (const item of (links || [])) {
      const u = decodeBingRedirectUrl(item.href || '');
      if (!/^https?:\/\//i.test(u)) continue;
      if (SEARCH_BLACKLIST_RE.test(u)) continue;
      if (SEARCH_CATEGORY_URL_RE.test(u)) continue;
      let host = '';
      try { host = new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch (_) { continue; }
      if (!host || seenHosts.has(host)) continue;
      const combined = `${u} ${item.text || ''}`.toLowerCase();
      if (!SEARCH_POSITIVE_RE.test(combined)) continue;
      const brand = searchBrandKey(host);
      const count = brandCount.get(brand) || 0;
      if (count >= 2) continue;
      seenHosts.add(host);
      brandCount.set(brand, count + 1);
      results.push({ url: u, host, title: String(item.text || '').trim(), engine: engName });
      if (results.length >= maxHosts) break;
    }
  };

  // Yandex + Bing ayni anda paralel (1.5-3.5 sn); yetersizse DDG + Google paralel yedegi
  const primaryRuns = await Promise.all(primaryEngines.map(runEngine));
  for (const r of primaryRuns) collect(r.eng, r.links);

  if (results.length < 4) {
    const fbRuns = await Promise.all(fallbackEngines.map(runEngine));
    for (const r of fbRuns) collect(r.eng, r.links);
  }

  return { ok: results.length > 0, results };
}

function isSniffMediaUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  if (!/^https?:\/\//i.test(rawUrl)) return false;
  if (SNIFF_AD_TRACKER_RE.test(rawUrl)) return false;
  if (SNIFF_SUBLIST_RE.test(rawUrl)) return false;
  return SNIFF_MEDIA_RE.test(rawUrl);
}

function detectSniffFormat(rawUrl) {
  const u = String(rawUrl || '').toLowerCase();
  if (/\.mpd(?:[?#].*)?$/.test(u)) return 'mpd';
  if (/\.m4s(?:[?#].*)?$/.test(u)) return 'm4s';
  if (/\.mp4(?:[?#].*)?$/.test(u)) return 'mp4';
  if (/\.m3u8(?:[?#].*)?$|\/(?:master\.txt|txt\/master|playlist\.txt)(?:[?#].*)?$/.test(u)) return 'm3u8';
  return 'm3u8';
}

function ensureSniffSessionHooks(ses) {
  if (sniffHooksInstalled || !ses?.webRequest) return;
  sniffHooksInstalled = true;
  ses.webRequest.onBeforeRequest((details, cb) => {
    const u = String(details.url || '');
    const isHdfcHost = hdfcHostWin && !hdfcHostWin.isDestroyed() && details.webContentsId === hdfcHostWin.webContents.id;
    if (isHdfcHost) {
      if (SNIFF_AD_TRACKER_RE.test(u) || details.resourceType === 'font' || (details.resourceType === 'image' && /hdfilmcehennemi\.nl/i.test(u))) {
        return cb({ cancel: true });
      }
      if (/\/__hdc\//i.test(u) && !sniffHandlers.has(details.webContentsId)) {
        return cb({ cancel: true });
      }
      return cb({});
    }
    if (!sniffHandlers.has(details.webContentsId)) return cb({});
    if (SNIFF_AD_TRACKER_RE.test(u) || details.resourceType === 'font') {
      return cb({ cancel: true });
    }
    cb({});
  });
  ses.webRequest.onBeforeSendHeaders((details, cb) => {
    const entry = sniffHandlers.get(details.webContentsId);
    if (!entry) return cb({ requestHeaders: details.requestHeaders });
    const reqHeaders = { ...(details.requestHeaders || {}) };
    if (details.resourceType === 'mainFrame' && entry.referer && !reqHeaders.Referer && !reqHeaders.referer) {
      reqHeaders.Referer = entry.referer;
    }
    if (details.resourceType === 'mainFrame' && entry.extraHeaders) {
      for (const [k, v] of Object.entries(entry.extraHeaders)) {
        const lk = k.toLowerCase();
        if (!['host', 'content-length', 'connection'].includes(lk) && v) {
          reqHeaders[k] = String(v);
        }
      }
    }
    if (entry.reqHeaderMap && details.url) {
      entry.reqHeaderMap.set(details.url, reqHeaders);
      if (entry.reqHeaderMap.size > 120) {
        const firstK = entry.reqHeaderMap.keys().next().value;
        if (firstK) entry.reqHeaderMap.delete(firstK);
      }
    }
    try {
      if (isSniffMediaUrl(details.url)) {
        entry.onMatch(details.url, reqHeaders);
      }
    } catch (_) {}
    cb({ requestHeaders: reqHeaders });
  });
  ses.webRequest.onHeadersReceived((details, cb) => {
    const entry = sniffHandlers.get(details.webContentsId);
    const u = String(details.url || '');
    if (entry && details.statusCode === 429 && /\/__hdc\/|hdfilmcehennemi\.|closeload|rapidrame|playmix|rplayer/i.test(u)) {
      try { entry.onRateLimit?.(u); } catch (_) {}
    }
    if (entry && details.statusCode === 404 && /\/rplayer\/|\/video\/embed\//i.test(u)) {
      try { entry.onEmbedDead?.(u); } catch (_) {}
    }
    if (entry && (details.statusCode === 200 || details.statusCode === 206)) {
      if (/^https?:\/\//i.test(u) && !SNIFF_AD_TRACKER_RE.test(u) && !SNIFF_SUBLIST_RE.test(u)) {
        const rh = details.responseHeaders || {};
        const ctVal = String((rh['content-type'] || rh['Content-Type'] || [''])[0] || '');
        if (SNIFF_CT_RE.test(ctVal)) {
          const savedHdrs = (entry.reqHeaderMap && entry.reqHeaderMap.get(u)) || {};
          const fmt = /mp4/i.test(ctVal) ? 'mp4' : /dash\+xml/i.test(ctVal) ? 'mpd' : 'm3u8';
          try { entry.onMatch(u, savedHdrs, fmt); } catch (_) {}
        }
      }
    }
    cb({});
  });
}

function buildEpisodeJumpJs(season, episode) {
  const s = Math.max(1, Number(season) || 0);
  const e = Math.max(1, Number(episode) || 0);
  if (!s || !e) return '';
  return `(function(){try{
    if(window.__cpEpJumped)return false;
    var u=String(location.href||'').toLowerCase();
    var epRe=/(?:sezon[-_./]?0?${s}[-_./]+bolum[-_./]?0?${e}|0?${s}[-_.]?sezon[-_.]?0?${e}[-_.]?bolum|s0?${s}e0?${e})(?:[^0-9]|$)/i;
    if(epRe.test(u))return false;
    var links=Array.from(document.querySelectorAll('a[href]'));
    for(var i=0;i<links.length;i++){
      var h=String(links[i].href||'');
      if(!/^https?:\\/\\//i.test(h))continue;
      var txt=(links[i].innerText||links[i].textContent||'').trim();
      if(epRe.test(h.toLowerCase())||new RegExp('(?:^|\\\\D)${s}\\\\.?\\\\s*sezon\\\\s*${e}\\\\.?\\\\s*b[oö]l[uü]m','i').test(txt)){
        window.__cpEpJumped=true;location.href=h;return true;
      }
    }
    if(!window.__cpSeasonTabClicked){
      var stabs=Array.from(document.querySelectorAll('button,a,li,span,div[role="button"],[data-season]'));
      for(var j=0;j<stabs.length;j++){
        var el=stabs[j];
        var ds=el.getAttribute('data-season');
        var st=(el.innerText||el.textContent||'').trim();
        if(ds===String(${s})||new RegExp('^(?:${s}\\\\.?\\\\s*sezon|sezon\\\\s*${s})$','i').test(st)){
          window.__cpSeasonTabClicked=true;try{el.click();}catch(_){}return false;
        }
      }
    }
    return false;
  }catch(_){return false;}})()`;
}

function buildHdfcSelfRecoverJs(searchQueries, { season = 0, episode = 0, year = 0 } = {}) {
  const qs = (Array.isArray(searchQueries) ? searchQueries : []).map((q) => String(q || '').trim()).filter(Boolean).slice(0, 3);
  if (!qs.length) return '';
  const isTv = season > 0 && episode > 0;
  return `(async function(){try{
    if(window.__cpHdfcRecovered)return false;
    var host=String(location.hostname||'').toLowerCase();
    if(host.indexOf('hdfilmcehennemi')===-1)return false;
    var titleTxt=String(document.title||'');
    if(/just a moment|bir dakika|checking your browser|attention required/i.test(titleTxt)||document.getElementById('challenge-running')||document.querySelector('.cf-browser-verification,#challenge-stage')){return false;}
    var h1Txt=String((document.querySelector('h1')&&document.querySelector('h1').innerText)||'');
    var hasPlayer=Boolean(document.querySelector('.alternative-link[data-video],iframe[data-src*="__hdc"],iframe[src*="__hdc"],iframe[data-src*="closeload"],iframe[src*="closeload"],iframe[src*="rapidrame"]'));
    var is404=/\\b404\\b|sayfa bulunamad|not found|arad[ıi][ğg][ıi]n[ıi]z sayfa/i.test(titleTxt+' '+h1Txt);
    var isHome=String(location.pathname||'/')==='/';
    if(hasPlayer&&!is404&&!isHome)return false;
    if(!is404&&!isHome&&document.body&&document.body.innerText&&document.body.innerText.length>2500)return false;
    window.__cpHdfcRecovered=true;
    var queries=${JSON.stringify(qs)};
    var isTv=${isTv ? 'true' : 'false'};
    var targetYear=${Number(year) || 0};
    var s=${Math.max(1, Number(season) || 1)};
    var e=${Math.max(1, Number(episode) || 1)};
    var norm=function(t){return String(t||'').toLowerCase().replace(/\\(\\s*(?:19|20)\\d{2}\\s*\\)/g,' ').replace(/ç/g,'c').replace(/ğ/g,'g').replace(/ı/g,'i').replace(/İ/g,'i').replace(/ö/g,'o').replace(/ş/g,'s').replace(/ü/g,'u').replace(/[^a-z0-9]+/g,' ').replace(/\\s+/g,' ').trim();};
    var dice=function(a,b){var wa=a.split(' ').filter(Boolean);var wb=b.split(' ').filter(Boolean);if(!wa.length||!wb.length)return 0;var sa={};for(var x=0;x<wa.length;x++)sa[wa[x]]=1;var hit=0;for(var y=0;y<wb.length;y++)if(sa[wb[y]])hit++;return (2*hit)/(wa.length+wb.length);};
    var normQs=queries.filter(function(q){return !/^tt\\d+$/i.test(q);}).map(norm).filter(Boolean);
    var imdbQ=queries.find(function(q){return /^tt\\d+$/i.test(q);})||'';
    for(var qi=0;qi<queries.length;qi++){
      var q=queries[qi];
      try{
        var r=await fetch('/search/?q='+encodeURIComponent(q),{headers:{'X-Requested-With':'fetch','Accept':'application/json'}});
        if(!r||!r.ok)continue;
        var j=await r.json();
        var cards=Array.isArray(j&&j.results)?j.results:[];
        var bestHref='';var bestScore=-1;
        for(var ci=0;ci<cards.length;ci++){
          var ham=String(cards[ci]||'');
          var hm=ham.match(/href=["']([^"']+)["']/i);
          if(!hm)continue;
          var href=hm[1];
          var alt=(ham.match(/alt=["']([^"']*)["']/i)||[])[1]||'';
          var h4=(ham.match(/class=["']title["'][^>]*>([\\s\\S]*?)<\\/h4>/i)||[])[1]||'';
          var plain=(h4+' - '+alt).replace(/<[^>]+>/g,' ');
          var tur=((ham.match(/class=["']type["'][^>]*>([\\s\\S]*?)<\\/span>/i)||[])[1]||'').toLowerCase();
          var cardIsTv=/dizi/.test(tur)||/\\/dizi\\//.test(href);
          if(isTv!==cardIsTv)continue;
          var ym=ham.match(/\\b(19\\d{2}|20\\d{2})\\b/);
          var cy=ym?Number(ym[1]):0;
          if(targetYear&&cy&&Math.abs(targetYear-cy)>1)continue;
          var segs=plain.split(/\\s[-:|]\\s/).map(norm).filter(Boolean);
          segs.push(norm(h4.replace(/<[^>]+>/g,'')));segs.push(norm(alt));
          var sc=0;
          if(imdbQ&&ham.indexOf(imdbQ)!==-1)sc+=300;
          var titleMatched=false;
          for(var k=0;k<normQs.length;k++){
            var nq=normQs[k];
            for(var si=0;si<segs.length;si++){
              if(!segs[si])continue;
              if(segs[si]===nq){sc=Math.max(sc,150+(imdbQ&&ham.indexOf(imdbQ)!==-1?300:0));titleMatched=true;}
              else{var dc=dice(segs[si],nq);if(dc>=0.80){sc=Math.max(sc,Math.round(dc*120)+(imdbQ&&ham.indexOf(imdbQ)!==-1?300:0));titleMatched=true;}}
            }
          }
          if(!titleMatched&&!(imdbQ&&ham.indexOf(imdbQ)!==-1))continue;
          if(/dublaj|dual/i.test(ham))sc+=20;
          if(sc>bestScore&&sc>=95){bestScore=sc;bestHref=href;}
        }
        if(bestHref){
          var dest=bestHref.indexOf('http')===0?bestHref:(location.origin+(bestHref.charAt(0)==='/'?'':'/')+bestHref);
          if(isTv&&!/\\/sezon-\\d+\\/bolum-\\d+/i.test(dest)){dest=dest.replace(/\\/+$/,'')+'/sezon-'+s+'/bolum-'+e+'/';}
          if(dest!==location.href){location.href=dest;return true;}
        }
      }catch(_){}
    }
    return false;
  }catch(_){return false;}})()`;
}

function buildHdfcDualMountJs(maxMatches = 2) {
  const limit = Math.max(1, Math.min(3, Number(maxMatches) || 1));
  return `(async function(){try{
    if(window.__cpHdfcMounting||window.__cpHdfcMounted)return false;
    var host=String(location.hostname||'').toLowerCase();
    if(host.indexOf('hdfilmcehennemi')===-1)return false;
    var titleTxt=String(document.title||'');
    if(/just a moment|bir dakika|checking your browser|attention required/i.test(titleTxt)||document.getElementById('challenge-running')||document.querySelector('.cf-browser-verification,#challenge-stage'))return false;
    if(/\\b404\\b|sayfa bulunamad|not found/i.test(titleTxt)||String(location.pathname||'/')==='/')return false;
    var tabs=Array.from(document.querySelectorAll('.language-link,[data-bs-toggle="tab"],.nav-tabs a,.nav-tabs button'));
    if(tabs.length>1){
      for(var ti=0;ti<tabs.length;ti++){
        var tb=tabs[ti];
        var tt=(tb.innerText||tb.textContent||'').trim();
        if(/t[uü]rk[cç]e\\s*dublaj|\\bdublaj\\b|çift\\s*ses|\\bdual\\b/i.test(tt)&&!/^altyaz/i.test(tt)&&!(tb.classList&&tb.classList.contains('active'))){
          try{tb.click();}catch(_){}
          await new Promise(function(r){setTimeout(r,80);});
          break;
        }
      }
    }
    var allBtns=Array.from(document.querySelectorAll('.alternative-link[data-video]')).filter(function(el){
      if(el.closest&&el.closest('.tab-pane:not(.active)'))return false;
      var r=el.getBoundingClientRect();
      return r.width>10&&r.height>10&&r.top>=-10;
    });
    if(!allBtns.length){
      allBtns=Array.from(document.querySelectorAll('.alternative-link[data-video]')).filter(function(el){
        var r=el.getBoundingClientRect();
        return r.width>10&&r.height>10;
      });
    }
    if(!allBtns.length)return false;
    window.__cpHdfcMounting=true;
    var firstPass=[];var restPass=[];var seenFam={};var seenId={};
    for(var bi=0;bi<allBtns.length;bi++){
      var b=allBtns[bi];
      var vid=String(b.getAttribute('data-video')||'').trim();
      if(!vid||seenId[vid])continue;
      seenId[vid]=1;
      var txt=(b.innerText||b.textContent||'').toLowerCase();
      var fam=/close/.test(txt)?'close':/rapid/.test(txt)?'rapid':/vidmoly/.test(txt)?'vidmoly':txt.replace(/[^a-z]+/g,'').slice(0,8)||('b'+bi);
      if(!seenFam[fam]){seenFam[fam]=1;firstPass.push({vid:vid,fam:fam});}
      else{restPass.push({vid:vid,fam:fam});}
    }
    var picks=firstPass.concat(restPass).slice(0,${limit});
    var resList=await Promise.all(picks.map(function(pk){
      var ac=typeof AbortController!=='undefined'?new AbortController():null;
      var tm=ac?setTimeout(function(){try{ac.abort();}catch(_){}},3500):null;
      return fetch('/video/'+encodeURIComponent(pk.vid)+'/',{headers:{'X-Requested-With':'fetch','Accept':'application/json'},...(ac?{signal:ac.signal}:{})})
        .then(function(r){return r&&r.ok?r.json():null;})
        .then(function(j){
          var html=String(j&&j.data&&j.data.html||'');
          var m=html.match(/(?:data-src|src)=["']([^"']+)["']/i);
          return m?m[1]:'';
        }).catch(function(){return '';})
        .finally(function(){if(tm)clearTimeout(tm);});
    }));
    var idx=0;
    for(var ri=0;ri<resList.length;ri++){
      var u=String(resList[ri]||'').trim();
      if(!u||!/^https?:\\/\\//i.test(u)&&u.charAt(0)!=='/')continue;
      if(u.charAt(0)==='/')u=location.origin+u;
      if(document.querySelector('iframe[data-cp-mount="'+u+'"]'))continue;
      var ifr=document.createElement('iframe');
      ifr.setAttribute('data-cp-mount',u);
      ifr.setAttribute('allow','autoplay; fullscreen; encrypted-media');
      ifr.style.cssText='position:fixed;top:0;left:'+(idx*640)+'px;width:640px;height:360px;z-index:999999;border:0;background:#000;';
      ifr.src=u;
      (document.body||document.documentElement).appendChild(ifr);
      idx++;
    }
    window.__cpHdfcMounting=false;
    if(idx>0)window.__cpHdfcMounted=true;
    return idx;
  }catch(_){window.__cpHdfcMounting=false;return false;}})()`;
}

async function sniffStream(targetUrl, opts = {}) {
  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
    return { ok: false, error: 'bad-url' };
  }
  const timeoutMs = Math.max(4000, Math.min(35000, Number(opts.timeoutMs || opts.timeout) || 15000));
  const referer = String(opts.referer || '');
  const userAgent = String(opts.userAgent || REAL_UA);
  const extraHeaders = (opts.headers && typeof opts.headers === 'object') ? opts.headers : null;
  const dublajModu = opts.dublajModu === true;
  const maxMatches = Math.max(1, Math.min(4, Number(opts.maxMatches) || 1));
  const targetSeason = Math.max(0, Number(opts.season) || 0);
  const targetEpisode = Math.max(0, Number(opts.episode) || 0);
  const episodeJumpJs = (targetSeason && targetEpisode) ? buildEpisodeJumpJs(targetSeason, targetEpisode) : '';
  const epUrlRe = (targetSeason && targetEpisode)
    ? new RegExp(`(?:sezon[-_./]?0?${targetSeason}[-_./]+bolum[-_./]?0?${targetEpisode}|0?${targetSeason}[-_.]?sezon[-_.]?0?${targetEpisode}[-_.]?bolum|s0?${targetSeason}e0?${targetEpisode})(?:[^0-9]|$)`, 'i')
    : null;
  const sniffStartedAt = Date.now();
  const hdfcRecoverJs = buildHdfcSelfRecoverJs(opts.searchQueries, {
    season: targetSeason,
    episode: targetEpisode,
    year: opts.year || 0
  });
  const hdfcDualMountJs = buildHdfcDualMountJs(maxMatches);

  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    let graceTimer = null;
    let nudgeTimer = null;
    let nudgeInterval = null;
    let win = null;
    let wcId = null;
    const matches = [];
    const seenMatchKeys = new Set();

    const cleanup = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      if (graceTimer) { clearTimeout(graceTimer); graceTimer = null; }
      if (nudgeTimer) { clearTimeout(nudgeTimer); nudgeTimer = null; }
      if (nudgeInterval) { clearInterval(nudgeInterval); nudgeInterval = null; }
      if (wcId !== null) sniffHandlers.delete(wcId);
      if (win) {
        sniffWins.delete(win);
        try { if (!win.isDestroyed()) win.destroy(); } catch (_) {}
        win = null;
      }
    };

    const finish = (payload) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(payload);
    };

    const finishWithCollected = () => {
      if (!matches.length) return;
      finish({
        ok: true,
        streamUrl: matches[0].streamUrl,
        format: matches[0].format,
        headers: matches[0].headers,
        embedUrl: targetUrl,
        finalUrl: matches[0].finalUrl || targetUrl,
        streams: matches.slice(),
      });
    };

    try {
      win = new BrowserWindow({
        show: false,
        width: 1280,
        height: 800,
        webPreferences: {
          partition: 'persist:cinepulse-sniff',
          contextIsolation: true,
          sandbox: true,
          nodeIntegration: false,
          javascript: true,
          autoplayPolicy: 'no-user-gesture-required'
        }
      });
      sniffWins.add(win);
      win.webContents.setAudioMuted(true);
      win.webContents.setUserAgent(userAgent);
      wcId = win.webContents.id;

      const ses = win.webContents.session;
      ensureSniffSessionHooks(ses);

      let lastTapAt = 0;
      const runNudge = () => {
        if (settled || !win || win.isDestroyed()) return;
        if (dublajModu) {
          try {
            if (hdfcRecoverJs) {
              win.webContents.executeJavaScript(hdfcRecoverJs, true).catch(() => {});
            }
            if (hdfcDualMountJs) {
              win.webContents.executeJavaScript(hdfcDualMountJs, true).catch(() => {});
            }
            if (episodeJumpJs) {
              win.webContents.executeJavaScript(episodeJumpJs, true).catch(() => {});
            }
            const frames = win.webContents.mainFrame?.framesInSubtree || [win.webContents.mainFrame];
            for (const fr of frames) {
              if (!fr || fr.isDestroyed?.()) continue;
              fr.executeJavaScript(DUBLAJ_NUDGE_JS, true).then((pt) => {
                const nowTap = Date.now();
                if (pt && typeof pt.x === 'number' && typeof pt.y === 'number' && (nowTap - lastTapAt >= 1100) && win && !win.isDestroyed()) {
                  lastTapAt = nowTap;
                  try {
                    win.webContents.sendInputEvent({ type: 'mouseDown', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
                    win.webContents.sendInputEvent({ type: 'mouseUp', x: pt.x, y: pt.y, button: 'left', clickCount: 1 });
                  } catch (_) {}
                }
              }).catch(() => {});
            }
          } catch (_) {}
        } else {
          win.webContents.executeJavaScript(
            `(function(){try{var s=document.querySelectorAll('.vjs-big-play-button,.plyr__control--overlaid,.play-btn,.play-button,#play,#playBtn,[aria-label*="Play" i],[aria-label*="Oynat" i]');for(var i=0;i<s.length&&i<3;i++){s[i].click();}}catch(_){}})()`,
            true
          ).catch(() => {});
        }
      };

      sniffHandlers.set(wcId, {
        referer,
        extraHeaders,
        reqHeaderMap: new Map(),
        onMatch: async (matchedUrl, reqHeaders, forcedFormat = '') => {
          if (settled || matches.length >= maxMatches) return;
          if (epUrlRe && win && !win.isDestroyed()) {
            const curPageUrl = String(win.webContents.getURL() || targetUrl || '').toLowerCase();
            if (!epUrlRe.test(curPageUrl) && (Date.now() - sniffStartedAt) < 2200) {
              return;
            }
          }
          let mKey = String(matchedUrl || '').toLowerCase();
          try {
            const mu = new URL(matchedUrl);
            mKey = `${mu.origin}${mu.pathname}`;
          } catch (_) {}
          if (seenMatchKeys.has(mKey)) return;
          seenMatchKeys.add(mKey);

          const headers = {};
          const blockedHdrs = new Set(['host', 'content-length', 'connection', 'accept-encoding', 'sec-fetch-dest', 'sec-fetch-mode', 'sec-fetch-site', 'sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform']);
          for (const [k, v] of Object.entries(reqHeaders || {})) {
            if (!k || v == null || v === '') continue;
            if (blockedHdrs.has(k.toLowerCase())) continue;
            headers[k] = String(v);
          }
          const ref = reqHeaders.Referer || reqHeaders.referer || referer || targetUrl;
          if (ref) headers.Referer = String(ref);
          const ua = reqHeaders['User-Agent'] || reqHeaders['user-agent'] || userAgent;
          if (ua) headers['User-Agent'] = String(ua);
          const origin = reqHeaders.Origin || reqHeaders.origin || '';
          if (origin) headers.Origin = String(origin);
          let cookie = reqHeaders.Cookie || reqHeaders.cookie || '';
          if (!cookie && ses?.cookies?.get) {
            try {
              const list = await ses.cookies.get({ url: matchedUrl });
              if (Array.isArray(list) && list.length) {
                cookie = list.map((c) => `${c.name}=${c.value}`).join('; ');
              }
            } catch (_) {}
          }
          if (cookie) headers.Cookie = String(cookie);
          const finalUrl = (win && !win.isDestroyed()) ? String(win.webContents.getURL() || targetUrl) : targetUrl;
          matches.push({
            streamUrl: matchedUrl,
            format: forcedFormat || detectSniffFormat(matchedUrl),
            headers,
            embedUrl: targetUrl,
            finalUrl,
          });
          if (settled) return;
          if (matches.length >= maxMatches) {
            finishWithCollected();
            return;
          }
          if (!graceTimer && maxMatches > 1) {
            graceTimer = setTimeout(() => finishWithCollected(), 2200);
          }
          if (win && !win.isDestroyed()) {
            win.webContents.executeJavaScript('window.__cpWantNextSource=true;', true).catch(() => {});
            setTimeout(runNudge, 80);
          }
        }
      });

      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.on('closed', () => (matches.length ? finishWithCollected() : finish({ ok: false, error: 'sniff-closed' })));
      win.webContents.on('render-process-gone', () => (matches.length ? finishWithCollected() : finish({ ok: false, error: 'sniff-renderer-gone' })));
      win.webContents.on('did-navigate', () => { lastTapAt = 0; });
      const scheduleNudges = (initialDelayMs) => {
        if (settled || !win || win.isDestroyed()) return;
        if (!nudgeTimer) {
          nudgeTimer = setTimeout(() => {
            nudgeTimer = null;
            runNudge();
          }, initialDelayMs);
        }
        if (dublajModu && !nudgeInterval) {
          nudgeInterval = setInterval(runNudge, 1300);
        }
      };
      win.webContents.on('dom-ready', () => scheduleNudges(450));
      win.webContents.on('did-finish-load', () => scheduleNudges(150));

      timer = setTimeout(() => {
        if (matches.length) finishWithCollected();
        else finish({ ok: false, error: 'sniff-timeout' });
      }, timeoutMs);

      const loadOpts = {};
      if (referer) loadOpts.httpReferrer = referer;
      if (userAgent) loadOpts.userAgent = userAgent;
      win.loadURL(targetUrl, loadOpts).catch(() => {});
    } catch (err) {
      finish({ ok: false, error: String((err && err.message) || err).slice(0, 200) });
    }
  });
}

/* ---- Birincil hdfilmcehennemi Oturum Cozucusu + Otomatik Domain Kesif Motoru ---- */
const HDFC_DEFAULT_ORIGIN = 'https://www.hdfilmcehennemi.is';
const HDFC_HOST_RE = /(^|\.)hdfilmcehennemi\.[a-z]{2,8}$/i;
const HDFC_COMMUNITY_FEEDS = [
  'https://cdn.izlelan.com/domains.json',
  'https://raw.githubusercontent.com/patr0nq/veriler/main/siteurl.txt',
  'https://raw.githubusercontent.com/keyiflerolsun/Kekik-cloudstream/master/HDFilmCehennemi/src/main/kotlin/com/keyiflerolsun/HDFilmCehennemi.kt',
  'https://raw.githubusercontent.com/caca1403/cine-pulse/main/public/alanlar.json',
];
const HDFC_TLD_PRIORITY = [
  'is', 'ws', 'nl', 'lol', 'pw', 'cx', 'life', 'to', 'cc', 'co', 'tv',
  'net', 'org', 'com', 'dev', 'pro', 'vip', 'fun', 'one', 'top',
  'live', 'club', 'site', 'online', 'xyz', 'io', 'me', 'sh', 'gg',
  'la', 'biz', 'info',
];

let hdfcLiveOriginMem = '';
let hdfcLiveVerifiedAt = 0;
let hdfcDiscoverPromise = null;

const HDFC_EXCLUDED_CLONE_HOSTS = new Set([
  'hdfilmcehennemi.land',
  'www.hdfilmcehennemi.land',
  'hdfilmcehennemi.vip',
  'www.hdfilmcehennemi.vip',
  'hdfilmcehennemi.net',
  'www.hdfilmcehennemi.net',
]);

function normalizeHdfcOrigin(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (!HDFC_HOST_RE.test(u.hostname)) return '';
    if (HDFC_EXCLUDED_CLONE_HOSTS.has(u.hostname.toLowerCase())) return '';
    const host = u.hostname.startsWith('www.') ? u.hostname : `www.${u.hostname}`;
    return `https://${host}`;
  } catch (_) {
    return '';
  }
}

function hdfcDomainStateFile() {
  try {
    return path.join(app.getPath('userData'), 'hdfc-live-domain.json');
  } catch (_) {
    return '';
  }
}

function getLiveHdfcOrigin() {
  if (hdfcLiveOriginMem) return hdfcLiveOriginMem;
  try {
    const f = hdfcDomainStateFile();
    if (f && fs.existsSync(f)) {
      const parsed = JSON.parse(fs.readFileSync(f, 'utf8'));
      const norm = normalizeHdfcOrigin(parsed?.origin);
      if (norm) {
        hdfcLiveOriginMem = norm;
        hdfcLiveVerifiedAt = Number(parsed?.verifiedAt) || 0;
        return norm;
      }
    }
  } catch (_) {}
  return HDFC_DEFAULT_ORIGIN;
}

function saveLiveHdfcOrigin(urlOrOrigin, source = 'auto') {
  const norm = normalizeHdfcOrigin(urlOrOrigin);
  if (!norm) return getLiveHdfcOrigin();
  const changed = hdfcLiveOriginMem && hdfcLiveOriginMem !== norm;
  hdfcLiveOriginMem = norm;
  hdfcLiveVerifiedAt = Date.now();
  if (changed) {
    // Domain degistiyse eski kanonik/embed onbellegini yeni origin'e temizle
    try { hdfcCanonicalCache.clear(); } catch (_) {}
  }
  try {
    const f = hdfcDomainStateFile();
    if (f) {
      fs.writeFileSync(f, JSON.stringify({ origin: norm, verifiedAt: hdfcLiveVerifiedAt, source }, null, 2), 'utf8');
    }
  } catch (_) {}
  return norm;
}

function rewriteHdfcUrl(rawUrl, targetOrigin = '') {
  const s = String(rawUrl || '').trim();
  if (!s || !/^https?:\/\//i.test(s)) return s;
  try {
    const u = new URL(s);
    if (!HDFC_HOST_RE.test(u.hostname)) return s;
    const live = normalizeHdfcOrigin(targetOrigin) || getLiveHdfcOrigin();
    if (!live) return s;
    const lu = new URL(live);
    u.protocol = lu.protocol;
    u.hostname = lu.hostname;
    u.port = '';
    return u.toString();
  } catch (_) {
    return s;
  }
}

function isRealHdfcHtml(html) {
  const txt = String(html || '');
  if (txt.length < 1500) return false;
  if (/just a moment|bir dakika|attention required|erişime engellenmiştir|5651 sayılı|btk\.gov\.tr/i.test(txt)) {
    return false;
  }
  if (/wp-content\/|wp-includes\/|wp-json|hdfvip_session|name=["']csrf-token["']/i.test(txt)) return false;
  const m = txt.match(/<title[^>]*>([^<]+)<\/title>/i);
  const title = m ? m[1] : '';
  return /hdfilmcehennemi/i.test(title) && (/images\/(?:list|thumb)\/poster\//i.test(txt) || /class=["'][^"']*poster/i.test(txt));
}

async function probeHdfcOriginHttp(origin, timeoutMs = 4500) {
  const norm = normalizeHdfcOrigin(origin);
  if (!norm) return null;
  const ac = new AbortController();
  const tm = setTimeout(() => { try { ac.abort(); } catch (_) {} }, timeoutMs);
  try {
    const r = await fetch(`${norm}/`, {
      method: 'GET',
      redirect: 'follow',
      signal: ac.signal,
      headers: {
        'User-Agent': REAL_UA,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'tr-TR,tr;q=0.9',
      },
    });
    const finalNorm = normalizeHdfcOrigin(r?.url || norm) || norm;
    if (r && r.status >= 200 && r.status < 400) {
      const html = await r.text().catch(() => '');
      if (isRealHdfcHtml(html)) {
        return { origin: finalNorm, status: r.status, verified: true };
      }
    }
    return null;
  } catch (_) {
    return null;
  } finally {
    clearTimeout(tm);
  }
}

async function discoverLiveHdfcOrigin(opts = {}) {
  const force = Boolean(opts.force);
  const current = normalizeHdfcOrigin(opts.startOrigin) || getLiveHdfcOrigin();
  if (!force && hdfcLiveOriginMem && (Date.now() - hdfcLiveVerifiedAt) < 6 * 60 * 60 * 1000) {
    return { ok: true, origin: hdfcLiveOriginMem, cached: true };
  }
  if (hdfcDiscoverPromise) return hdfcDiscoverPromise;

  hdfcDiscoverPromise = (async () => {
    // 1) Mevcut origin'i dogrula (yonlendirme varsa otomatik yakala)
    const curHit = await probeHdfcOriginHttp(current, 4000);
    if (curHit?.verified) {
      const saved = saveLiveHdfcOrigin(curHit.origin, curHit.origin === current ? 'current-verified' : 'redirect');
      return { ok: true, origin: saved, source: curHit.origin === current ? 'current-verified' : 'redirect' };
    }

    // 2) Topluluk listelerinden aday topla
    const seen = new Set([current]);
    const candidates = [];
    await Promise.allSettled(HDFC_COMMUNITY_FEEDS.map(async (feedUrl) => {
      const ac = new AbortController();
      const tm = setTimeout(() => { try { ac.abort(); } catch (_) {} }, 3500);
      try {
        const r = await fetch(feedUrl, { signal: ac.signal, headers: { 'User-Agent': REAL_UA } });
        if (!r || !r.ok) return;
        const txt = await r.text();
        const ms = txt.match(/https?:\/\/(?:www\.)?hdfilmcehennemi\.[a-z]{2,8}/gi) || [];
        for (const m of ms) {
          const n = normalizeHdfcOrigin(m);
          if (n && !seen.has(n)) {
            seen.add(n);
            candidates.push({ origin: n, source: 'community' });
          }
        }
      } catch (_) {
      } finally {
        clearTimeout(tm);
      }
    }));

    // 3) Oncelikli TLD matrisini ekle
    for (const tld of HDFC_TLD_PRIORITY) {
      const o = `https://www.hdfilmcehennemi.${tld}`;
      if (!seen.has(o)) {
        seen.add(o);
        candidates.push({ origin: o, source: 'tld-scan' });
      }
    }

    // 4) 6'li paralel gruplarla canli dogrula
    const BATCH = 6;
    for (let i = 0; i < candidates.length; i += BATCH) {
      const slice = candidates.slice(i, i + BATCH);
      const hits = await Promise.all(slice.map(async (item) => {
        const res = await probeHdfcOriginHttp(item.origin, 4000);
        return res?.verified ? { origin: res.origin, source: item.source } : null;
      }));
      const winner = hits.find(Boolean);
      if (winner) {
        const saved = saveLiveHdfcOrigin(winner.origin, winner.source);
        return { ok: true, origin: saved, source: winner.source };
      }
    }

    return { ok: false, origin: current, error: 'not-found' };
  })().finally(() => {
    hdfcDiscoverPromise = null;
  });

  return hdfcDiscoverPromise;
}

let hdfcHostWin = null;
let hdfcWarmPromise = null;
let hdfcQueuePromise = Promise.resolve();
let hdfcJobSeq = 0;
let hdfcActiveCancel = null;
let hdfcActiveEntry = null;
const hdfcInFlight = new Map(); // jobKey -> { promise, seq, requestIds: Set }
const hdfcCanonicalCache = new Map(); // key -> { canonical, ts }
const HDFC_CANONICAL_TTL_MS = 15 * 60 * 1000;

function hdfcCanonicalKeys(opts = {}, isTv = false) {
  const norm = (v) => String(v || '').toLowerCase().trim().replace(/\s+/g, ' ');
  const y = Number(opts.year) || 0;
  const pref = isTv ? 'tv' : 'movie';
  return [...new Set([opts.imdbId, opts.originalTitle, opts.title].map(norm).filter(Boolean))]
    .map((id) => `${pref}|${id}|${y}`);
}

function getHdfcCanonicalCache(opts = {}, isTv = false) {
  const now = Date.now();
  for (const k of hdfcCanonicalKeys(opts, isTv)) {
    const hit = hdfcCanonicalCache.get(k);
    if (hit && hit.canonical && now - hit.ts < HDFC_CANONICAL_TTL_MS) return hit.canonical;
  }
  return '';
}

function setHdfcCanonicalCache(opts = {}, isTv = false, canonical = '') {
  if (!canonical) return;
  const entry = { canonical, ts: Date.now() };
  for (const k of hdfcCanonicalKeys(opts, isTv)) {
    hdfcCanonicalCache.set(k, entry);
  }
  while (hdfcCanonicalCache.size > 80) {
    const oldest = hdfcCanonicalCache.keys().next().value;
    if (!oldest) break;
    hdfcCanonicalCache.delete(oldest);
  }
}

async function searchHdfcCanonicalInHost(win, { queries = [], isTv = false, year = 0 } = {}) {
  if (!win || win.isDestroyed() || !queries.length) return { ok: false, error: 'bad-args' };
  return win.webContents.executeJavaScript(`(async function(){try{
    var t=String(document.title||'');
    if(/just a moment|bir dakika|checking|attention required/i.test(t)||document.getElementById('challenge-running'))return {ok:false,error:'cf-challenge'};
    var norm=function(s){return String(s||'').toLowerCase().replace(/\\(\\s*(?:19|20)\\d{2}\\s*\\)/g,' ').replace(/ç/g,'c').replace(/ğ/g,'g').replace(/ı/g,'i').replace(/İ/g,'i').replace(/ö/g,'o').replace(/ş/g,'s').replace(/ü/g,'u').replace(/[^a-z0-9]+/g,' ').replace(/\\s+/g,' ').trim();};
    var stripArt=function(s){return String(s||'').replace(/^(?:the|a|an)\\s+/i,'').trim();};
    var cleanTail=function(s){return String(s||'').replace(/\\b(?:turkce|dublaj|altyazili|full|hd|izle|film|dizi|1080p|720p|4k|fragman)\\b/gi,' ').replace(/\\s+/g,' ').trim();};
    var dice=function(a,b){var wa=a.split(' ').filter(Boolean),wb=b.split(' ').filter(Boolean);if(!wa.length||!wb.length)return 0;var sa=new Set(wa),h=0;for(var i=0;i<wb.length;i++)if(sa.has(wb[i]))h++;return (2*h)/(wa.length+wb.length);};
    var containsAllWords=function(needle,hay){var wn=needle.split(' ').filter(Boolean),wh=new Set(hay.split(' ').filter(Boolean));if(wn.length<2)return false;for(var i=0;i<wn.length;i++)if(!wh.has(wn[i]))return false;return true;};
    var rawQueries=${JSON.stringify(queries)};
    var queries=[];
    for(var rqi=0;rqi<rawQueries.length;rqi++){
      var rq=String(rawQueries[rqi]||'').trim();
      if(rq&&queries.indexOf(rq)===-1)queries.push(rq);
      var rqClean=rq.replace(/[:!?;,–—-]+/g,' ').replace(/\\s+/g,' ').trim();
      if(rqClean&&rqClean!==rq&&!/^tt\\d+$/i.test(rqClean)&&queries.indexOf(rqClean)===-1)queries.push(rqClean);
    }
    var isTv=${isTv ? 'true' : 'false'};
    var targetYear=${Number(year) || 0};
    var imdbQ=queries.find(function(q){return /^tt\\d+$/i.test(q);})||'';
    var normQs=queries.filter(function(q){return !/^tt\\d+$/i.test(q);}).map(norm).filter(Boolean);
    var best='',bestSc=-1;
    for(var si=0;si<queries.length;si++){
      var q=queries[si];
      var ac=typeof AbortController!=='undefined'?new AbortController():null;
      var tm=ac?setTimeout(function(){try{ac.abort();}catch(_){}},7500):null;
      var sr=await fetch('/search/?q='+encodeURIComponent(q),{headers:{'X-Requested-With':'fetch',Accept:'application/json'},...(ac?{signal:ac.signal}:{})})
        .then(function(r){return r&&r.ok?r.json():null;}).catch(function(){return null;})
        .finally(function(){if(tm)clearTimeout(tm);});
      var cards=(sr&&Array.isArray(sr.results))?sr.results:[];
      for(var ci=0;ci<cards.length;ci++){
        var ham=String(cards[ci]||'');
        var hm=ham.match(/href=["']([^"']+)["']/i);
        if(!hm)continue;
        var href=hm[1];
        var alt=(ham.match(/alt=["']([^"']*)["']/i)||[])[1]||'';
        var h4=(ham.match(/class=["']title["'][^>]*>([\\s\\S]*?)<\\/h4>/i)||[])[1]||'';
        var tur=((ham.match(/class=["']type["'][^>]*>([\\s\\S]*?)<\\/span>/i)||[])[1]||'').toLowerCase();
        var cardIsTv=/dizi/.test(tur)||/\\/dizi\\//.test(href);
        if(isTv!==cardIsTv)continue;
        var cy=Number((ham.match(/\\b(19\\d{2}|20\\d{2})\\b/)||[])[1]||0);
        var imdbHit=imdbQ&&(ham.indexOf(imdbQ)!==-1||(si===0&&queries[0]===imdbQ));
        var maxYearDiff=isTv?12:2;
        if(!imdbHit&&targetYear&&cy&&Math.abs(targetYear-cy)>maxYearDiff)continue;
        var slugPart=href.replace(/^https?:\\/\\/[^/]+/i,'').replace(/\\/+$/,'').split('/').filter(Boolean).pop()||'';
        slugPart=slugPart.replace(/-(?:izle|hd\\d*)$/i,'').replace(/-/g,' ');
        var plain=(h4+' - '+alt).replace(/<[^>]+>/g,' ');
        var segs=plain.split(/\\s[-:|]\\s/).concat([h4.replace(/<[^>]+>/g,''),alt,slugPart]).map(norm).filter(Boolean);
        var sc=imdbHit?300:0;
        var titleOk=sc>0;
        for(var k=0;k<normQs.length;k++){
          var qv=[normQs[k],stripArt(normQs[k])].filter(Boolean);
          for(var gi=0;gi<segs.length;gi++){
            var sv=[segs[gi],stripArt(segs[gi]),cleanTail(segs[gi]),stripArt(cleanTail(segs[gi]))].filter(Boolean);
            for(var qi=0;qi<qv.length;qi++)for(var vi=0;vi<sv.length;vi++){
              if(sv[vi]===qv[qi]){sc=Math.max(sc,150+(imdbQ&&ham.indexOf(imdbQ)!==-1?300:0));titleOk=true;}
              else if(containsAllWords(qv[qi],sv[vi])){sc=Math.max(sc,130+(imdbQ&&ham.indexOf(imdbQ)!==-1?300:0));titleOk=true;}
              else{var dc=dice(sv[vi],qv[qi]);if(dc>=0.75){sc=Math.max(sc,Math.round(dc*120)+(imdbQ&&ham.indexOf(imdbQ)!==-1?300:0));titleOk=true;}}
            }
          }
        }
        if(!titleOk)continue;
        if(/dublaj|dual/i.test(ham))sc+=20;
        if(sc>bestSc&&sc>=93){bestSc=sc;best=href;}
      }
      if(best)break;
    }
    if(!best)return {ok:false,error:'not-found'};
    return {ok:true,canonical:best.indexOf('http')===0?best:(location.origin+(best.charAt(0)==='/'?'':'/')+best)};
  }catch(err){return {ok:false,error:String(err&&err.message||err)};}})()`, true).catch((err) => ({ ok: false, error: String(err?.message || err) }));
}

async function presearchHdfcNl(opts = {}) {
  const isTv = opts.type === 'tv' || opts.type === 'series';
  const hit = getHdfcCanonicalCache(opts, isTv);
  if (hit) return { ok: true, canonical: hit, cached: true };
  if (!hdfcHostWin || hdfcHostWin.isDestroyed() || hdfcActiveCancel) return { ok: false, skipped: true };
  const curUrl = String(hdfcHostWin.webContents.getURL() || '');
  if (!/hdfilmcehennemi\.[a-z]{2,6}/i.test(curUrl)) return { ok: false, skipped: true };
  const queries = [...new Set([opts.imdbId, opts.originalTitle, opts.title].map((v) => String(v || '').trim()).filter(Boolean))].slice(0, 3);
  if (!queries.length) return { ok: false, error: 'bad-args' };
  const res = await searchHdfcCanonicalInHost(hdfcHostWin, { queries, isTv, year: Number(opts.year) || 0 });
  if (res && res.ok && res.canonical) {
    setHdfcCanonicalCache(opts, isTv, res.canonical);
  }
  return res;
}

async function ensureHdfcWarmHost() {
  if (hdfcHostWin && !hdfcHostWin.isDestroyed()) {
    const cur = String(hdfcHostWin.webContents.getURL() || '');
    if (/hdfilmcehennemi\.[a-z]{2,6}/i.test(cur)) {
      const alive = await hdfcHostWin.webContents.executeJavaScript(
        '({ ok: /hdfilmcehennemi\\.[a-z]{2,6}/i.test(location.hostname || "") && !/just a moment|bir dakika|checking|attention required/i.test(document.title || "") && Boolean(document.body && document.body.children.length > 0) })'
      ).catch(() => ({ ok: false }));
      if (alive && alive.ok) return hdfcHostWin;
    }
  }
  if (hdfcWarmPromise) return hdfcWarmPromise;
  hdfcWarmPromise = (async () => {
    try {
      if (!hdfcHostWin || hdfcHostWin.isDestroyed()) {
        hdfcHostWin = new BrowserWindow({
          show: false,
          width: 1320,
          height: 800,
          webPreferences: {
            partition: 'persist:cinepulse-sniff',
            contextIsolation: true,
            sandbox: true,
            nodeIntegration: false,
            javascript: true,
            autoplayPolicy: 'no-user-gesture-required'
          }
        });
        sniffWins.add(hdfcHostWin);
        hdfcHostWin.webContents.setAudioMuted(true);
        hdfcHostWin.webContents.setUserAgent(REAL_UA);
        hdfcHostWin.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
        hdfcHostWin.on('closed', () => { hdfcHostWin = null; });
        ensureSniffSessionHooks(hdfcHostWin.webContents.session);
      }
      const startOrigin = getLiveHdfcOrigin();
      const navFirst = await loadHdfcPage(hdfcHostWin, `${startOrigin}/`, 10000).catch(() => ({ ok: false }));
      const checkWarmReady = async (loops = 10) => {
        for (let i = 0; i < loops; i++) {
          if (!hdfcHostWin || hdfcHostWin.isDestroyed()) return { ready: false };
          const info = await hdfcHostWin.webContents.executeJavaScript(
            '({ t: document.title || "", origin: location.origin || "", okOrigin: /hdfilmcehennemi\\.[a-z]{2,8}/i.test(location.hostname || ""), cf: Boolean(document.getElementById("challenge-running") || document.querySelector(".cf-browser-verification,#challenge-stage,.cf-turnstile")) })'
          ).catch(() => ({ t: '', origin: '', okOrigin: false, cf: false }));
          if (info.okOrigin && info.t && /hdfilmcehennemi/i.test(info.t) && !/just a moment|bir dakika|checking|attention required/i.test(info.t)) {
            if (info.origin) saveLiveHdfcOrigin(info.origin, 'warm-nav');
            return { ready: true, origin: info.origin };
          }
          await new Promise((r) => setTimeout(r, 550));
        }
        return { ready: false };
      };
      const firstReady = navFirst && navFirst.ok ? await checkWarmReady(10) : { ready: false };
      if (firstReady.ready) return hdfcHostWin;
      // Mevcut domain BTK engelli / olu / degismis ise otomatik yeni canli domaini kesfet ve ac
      const disc = await discoverLiveHdfcOrigin({ force: true, startOrigin }).catch(() => null);
      if (disc && disc.ok && disc.origin && disc.origin !== startOrigin && hdfcHostWin && !hdfcHostWin.isDestroyed()) {
        await loadHdfcPage(hdfcHostWin, `${disc.origin}/`, 10000).catch(() => {});
        await checkWarmReady(10);
      }
      return hdfcHostWin && !hdfcHostWin.isDestroyed() ? hdfcHostWin : null;
    } finally {
      hdfcWarmPromise = null;
    }
  })();
  return hdfcWarmPromise;
}

function loadHdfcPage(win, targetUrl, timeoutMs = 14000) {
  return new Promise((resolve) => {
    if (!win || win.isDestroyed()) return resolve({ ok: false, error: 'win-destroyed' });
    let done = false;
    const onDomReady = () => finish({ ok: true });
    const finish = (res) => {
      if (done) return;
      done = true;
      clearTimeout(tm);
      try { if (win && !win.isDestroyed()) win.webContents.removeListener('dom-ready', onDomReady); } catch (_) {}
      resolve(res);
    };
    const tm = setTimeout(() => finish({ ok: false, error: 'nav-timeout' }), Math.max(3000, timeoutMs));
    win.webContents.once('dom-ready', onDomReady);
    win.loadURL(targetUrl).then(() => finish({ ok: true })).catch((err) => {
      const msg = String((err && err.message) || err);
      if (/ERR_ABORTED|-3\b/.test(msg)) finish({ ok: true });
      else finish({ ok: false, error: msg });
    });
  });
}

async function resolveHdfcNl(opts = {}) {
  const isTvEarly = opts.type === 'tv' || opts.type === 'series' || (!opts.type && Number(opts.season) > 0 && Number(opts.episode) > 0);
  const normKeyPart = (v) => String(v || '').toLowerCase().trim().replace(/\s+/g, ' ');
  // DetailView prewarm (imdbId bos olabilir) ile PlayerModal (imdbId dolu) ayni icerigi
  // birbirini iptal etmeden (preempt etmeden) paylassin diye baslik/pageUrl tabanli tek anahtar.
  const keyId = normKeyPart(opts.originalTitle || opts.title || opts.pageUrl || opts.cachedUrl || opts.imdbId);
  const jobKey = keyId ? `${isTvEarly ? 'tv' : 'movie'}|${keyId}|s${isTvEarly ? (Number(opts.season) || 1) : 0}e${isTvEarly ? (Number(opts.episode) || 1) : 0}` : '';
  const reqId = String(opts.requestId || `anon-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);

  if (jobKey && hdfcInFlight.has(jobKey)) {
    const existing = hdfcInFlight.get(jobKey);
    existing.requestIds.add(reqId);
    return existing.promise;
  }

  const mySeq = ++hdfcJobSeq;
  if (hdfcActiveCancel) {
    try { hdfcActiveCancel(); } catch (_) {}
  }

  const requestIds = new Set([reqId]);
  const runJob = async () => {
    if (mySeq !== hdfcJobSeq) {
      return { ok: false, error: 'preempted', streams: [], hdcs: [] };
    }
    const timeoutMs = Math.max(4000, Math.min(42000, Number(opts.timeoutMs) || 38000));
    const maxMatches = Math.max(1, Math.min(4, Number(opts.maxMatches) || 4));
    const isTv = opts.type === 'tv' || opts.type === 'series' || (!opts.type && Number(opts.season) > 0 && Number(opts.episode) > 0);
    const s = Math.max(1, Number(opts.season) || 1);
    const e = Math.max(1, Number(opts.episode) || 1);
    const year = Number(opts.year) || 0;
    const pageUrl = rewriteHdfcUrl(String(opts.pageUrl || opts.cachedUrl || '').trim());
    const cachedRootUrl = rewriteHdfcUrl(String(opts.cachedRootUrl || '').trim());
    const cachedHdcs = Array.isArray(opts.cachedHdcs)
      ? opts.cachedHdcs.filter((u) => /^https?:\/\//i.test(String(u || ''))).map((u) => rewriteHdfcUrl(u))
      : [];
    const queries = [...new Set([opts.imdbId, opts.originalTitle, opts.title].map((v) => String(v || '').trim()).filter(Boolean))].slice(0, 3);
    const DECOY_CL_HASH = '52c80cd425813121fbd5307b0a4c60ef4b64a9b3d476e1ea0a4a18e3308fe352';
    const allowBalestra = /balestra/i.test(`${opts.title || ''} ${opts.originalTitle || ''}`);
    if (!cachedHdcs.length && !pageUrl && !cachedRootUrl && !queries.length) return { ok: false, error: 'bad-args', streams: [], hdcs: [] };

    const win = await ensureHdfcWarmHost();
    if (mySeq !== hdfcJobSeq) return { ok: false, error: 'preempted', streams: [], hdcs: [] };
    if (!win || win.isDestroyed()) return { ok: false, error: 'warm-host-failed', streams: [], hdcs: [] };
    const wcId = win.webContents.id;
    const ses = win.webContents.session;
    const t0 = Date.now();
    const matches = [];
    const seenKeys = new Set();
    const seenFamilies = new Set();
    let graceTimer = null;
    let rlTimer = null;
    let rlRetries = 0;
    let saw429 = false;
    let rateLimited = false;
    let deadEmbedCount = 0;
    const seenDeadUrls = new Set();
    let resolveDone = null;
    let cancelled = false;
    const donePromise = new Promise((r) => { resolveDone = r; });

    let chosenHdcs = [];
    let finalEpUrl = pageUrl || '';
    let expectedCount = maxMatches;
    const finishNow = () => {
      if (graceTimer) { clearTimeout(graceTimer); graceTimer = null; }
      if (rlTimer) { clearTimeout(rlTimer); rlTimer = null; }
      if (resolveDone) { const r = resolveDone; resolveDone = null; r(); }
    };
    const cancelThis = () => {
      cancelled = true;
      finishNow();
      try { if (win && !win.isDestroyed()) win.webContents.stop(); } catch (_) {}
    };
    hdfcActiveCancel = cancelThis;
    hdfcActiveEntry = hdfcInFlight.get(jobKey) || { seq: mySeq, requestIds };

    const mountChosenHdcs = (urls) => win.webContents.executeJavaScript(`(function(){
      document.querySelectorAll('iframe[data-cp-mount]').forEach(function(el){el.remove();});
      var urls=${JSON.stringify(urls)};
      urls.forEach(function(u,ci){
        var mountOne=function(){
          var ifr=document.createElement('iframe');
          ifr.setAttribute('data-cp-mount',u);
          ifr.setAttribute('allow','autoplay; fullscreen; encrypted-media');
          ifr.style.cssText='position:fixed;top:0;left:'+(ci*340)+'px;width:340px;height:240px;z-index:999999;border:0;background:#000;';
          ifr.src=u;
          (document.body||document.documentElement).appendChild(ifr);
        };
        if(ci===0)mountOne();else setTimeout(mountOne,ci*650);
      });
    })()`, true).catch(() => {});

    const getActiveHdfcOrigin = () => {
      try {
        const u = new URL(String(finalEpUrl || (win && !win.isDestroyed() ? win.webContents.getURL() : '') || `${getLiveHdfcOrigin()}/`));
        if (HDFC_HOST_RE.test(u.hostname)) return `${u.origin}/`;
      } catch (_) {}
      return `${getLiveHdfcOrigin()}/`;
    };

    const armSniffHandler = () => sniffHandlers.set(wcId, {
      referer: getActiveHdfcOrigin(),
      extraHeaders: null,
      reqHeaderMap: new Map(),
      onRateLimit: () => {
        saw429 = true;
        if (cancelled || !resolveDone || matches.length > 0 || !chosenHdcs.length) return;
        if (rlRetries < 2 && !rlTimer) {
          rlRetries += 1;
          const delayMs = rlRetries === 1 ? 4000 : 6500;
          rlTimer = setTimeout(() => {
            rlTimer = null;
            if (!cancelled && resolveDone && matches.length === 0 && win && !win.isDestroyed()) {
              mountChosenHdcs(chosenHdcs);
            }
          }, delayMs);
        } else if (rlRetries >= 2 && !rlTimer) {
          rateLimited = true;
          if (!graceTimer) {
            graceTimer = setTimeout(() => {
              if (!matches.length) finishNow();
            }, 2000);
          }
        }
      },
      onEmbedDead: (deadUrl) => {
        const key = String(deadUrl || '').split('?')[0].toLowerCase();
        if (!key || seenDeadUrls.has(key)) return;
        seenDeadUrls.add(key);
        deadEmbedCount += 1;
        if (cancelled || !resolveDone || matches.length > 0 || rlTimer || !chosenHdcs.length) return;
        if (deadEmbedCount >= chosenHdcs.length && !graceTimer) {
          graceTimer = setTimeout(() => {
            if (!matches.length) finishNow();
          }, 1500);
        }
      },
      onMatch: async (matchedUrl, reqHeaders, forcedFormat = '') => {
        if (!resolveDone || matches.length >= expectedCount) return;
        if (!allowBalestra && /balestra-2024/i.test(String(matchedUrl || ''))) return;
        let mKey = String(matchedUrl || '').toLowerCase();
        let famKey = mKey;
        try {
          const mu = new URL(matchedUrl);
          mKey = `${mu.origin}${mu.pathname}`;
          famKey = /playmix\.uno|closeload/i.test(mu.hostname) ? 'closeload' : /rapidrame/i.test(mu.hostname) ? 'rapidrame' : mu.hostname;
        } catch (_) {}
        if (seenKeys.has(mKey)) return;
        // Ayni URL (mKey) haricinde birden fazla Close/Rapidrame dublaj alternatifine izin ver
        seenKeys.add(mKey);
        seenFamilies.add(famKey);

        const headers = {};
        const blocked = new Set(['host', 'content-length', 'connection', 'accept-encoding', 'sec-fetch-dest', 'sec-fetch-mode', 'sec-fetch-site', 'sec-ch-ua', 'sec-ch-ua-mobile', 'sec-ch-ua-platform']);
        for (const [k, v] of Object.entries(reqHeaders || {})) {
          if (!k || v == null || v === '' || blocked.has(k.toLowerCase())) continue;
          headers[k] = String(v);
        }
        headers.Referer = String(reqHeaders.Referer || reqHeaders.referer || getActiveHdfcOrigin());
        headers['User-Agent'] = String(reqHeaders['User-Agent'] || reqHeaders['user-agent'] || REAL_UA);
        if (reqHeaders.Origin || reqHeaders.origin) headers.Origin = String(reqHeaders.Origin || reqHeaders.origin);
        let cookie = reqHeaders.Cookie || reqHeaders.cookie || '';
        if (!cookie && ses?.cookies?.get) {
          try {
            const list = await ses.cookies.get({ url: matchedUrl });
            if (Array.isArray(list) && list.length) cookie = list.map((c) => `${c.name}=${c.value}`).join('; ');
          } catch (_) {}
        }
        if (cookie) headers.Cookie = String(cookie);
        const matchItem = {
          streamUrl: matchedUrl,
          format: forcedFormat || detectSniffFormat(matchedUrl),
          headers,
          embedUrl: getActiveHdfcOrigin(),
        };
        matches.push(matchItem);
        try { opts.onStream?.(matchItem, finalEpUrl); } catch (_) {}
        if (matches.length >= expectedCount) {
          finishNow();
        } else if (!graceTimer) {
          graceTimer = setTimeout(finishNow, 5500);
        }
      }
    });

    try {
      if (cachedHdcs.length > 0) {
        chosenHdcs = cachedHdcs.slice(0, maxMatches);
        armSniffHandler();
        await mountChosenHdcs(chosenHdcs);
      } else {
        // 1) In-page search (use canonical pre-search cache if available)
        let canonical = rewriteHdfcUrl(pageUrl || cachedRootUrl || getHdfcCanonicalCache(opts, isTv));
        if (!canonical) {
          const searchRes = await searchHdfcCanonicalInHost(win, { queries, isTv, year });

          if (cancelled || mySeq !== hdfcJobSeq) return { ok: false, error: 'preempted', streams: [], hdcs: [] };
          if (!searchRes || !searchRes.ok || !searchRes.canonical) {
            return { ok: false, error: searchRes?.error || 'not-found', streams: [], hdcs: [] };
          }
          canonical = searchRes.canonical;
          setHdfcCanonicalCache(opts, isTv, canonical);
        }

        // 2) Real loadURL navigation (syncs server _hdv/CF session so /video/{id}/ does not return decoy)
        let epUrl = canonical;
        const epRegex = new RegExp(`/sezon-0?${s}/bolum-0?${e}(?:-[a-z0-9-]+)?/?$`, 'i');

        if (!isTv || epRegex.test(canonical)) {
          const nav = await loadHdfcPage(win, epUrl, 14000);
          if (cancelled || mySeq !== hdfcJobSeq) return { ok: false, error: 'preempted', streams: [], hdcs: [] };
          if (!nav.ok) return { ok: false, error: nav.error || 'ep-nav-failed', finalUrl: epUrl, streams: [], hdcs: [] };
        } else {
          // Dizi: /dizi/{slug}/ HTML'ini tek sefer cekip gercek -hd1..-hd4 bolum URL'sini al, yoksa /sezon-s/bolum-e/ dene
          const rootHtml = await win.webContents.executeJavaScript(`(async function(){
            var ac=typeof AbortController!=='undefined'?new AbortController():null;
            var tm=ac?setTimeout(function(){try{ac.abort();}catch(_){}},10000):null;
            return await fetch(${JSON.stringify(canonical)},ac?{signal:ac.signal}:undefined).then(function(r){return r&&r.ok?r.text():'';}).catch(function(){return '';}).finally(function(){if(tm)clearTimeout(tm);});
          })()`, true).catch(() => '');
          if (cancelled || mySeq !== hdfcJobSeq) return { ok: false, error: 'preempted', streams: [], hdcs: [] };
          let exactEp = '';
          if (rootHtml) {
            const exactRe = new RegExp(`href=["']([^"']*\\/sezon-0?${s}\\/bolum-0?${e}(?:-hd\\d+)?\\/?)["']`, 'i');
            const flexRe = new RegExp(`href=["']([^"']*\\/sezon-0?${s}\\/bolum-0?${e}(?:-[a-z0-9-]+)?\\/?)["']`, 'i');
            const epM = (rootHtml.match(exactRe) || rootHtml.match(flexRe) || [])[1] || '';
            if (epM) exactEp = epM.startsWith('http') ? epM : (new URL(canonical).origin + (epM.startsWith('/') ? '' : '/') + epM);
          }
          epUrl = exactEp || `${canonical.replace(/\/+$/, '')}/sezon-${s}/bolum-${e}/`;
          const navExact = await loadHdfcPage(win, epUrl, 14000);
          if (cancelled || mySeq !== hdfcJobSeq) return { ok: false, error: 'preempted', streams: [], hdcs: [] };
          if (!navExact.ok) return { ok: false, error: navExact.error || 'ep-nav-failed', finalUrl: epUrl, streams: [], hdcs: [] };
        }
        finalEpUrl = epUrl;
        await new Promise((r) => setTimeout(r, 350));
        if (cancelled || mySeq !== hdfcJobSeq) return { ok: false, error: 'preempted', streams: [], hdcs: [] };

        // 3) Extract clean Dublaj/DUAL buttons directly from live document + parallel /video/{id}/ (without mounting yet)
        const prep = await win.webContents.executeJavaScript(`(async function(){try{
          document.querySelectorAll('iframe[data-cp-mount]').forEach(function(el){el.remove();});
          var t=String(document.title||'');
          if(/just a moment|bir dakika|checking|attention required/i.test(t)||document.getElementById('challenge-running'))return {ok:false,error:'cf-challenge'};
          var langBlocks=Array.from(document.querySelectorAll('.video-alternatives'));
          var dubButtons=[];var allCleanButtons=[];
          var collectFrom=function(root,target){
            Array.from(root.querySelectorAll('.alternative-link[data-video]')).forEach(function(b){
              var vid=String(b.getAttribute('data-video')||'').trim();
              if(!vid||vid==='961439')return;
              var cls=String(b.className||'').trim();
              var extraCls=cls.split(/\\s+/).filter(function(c){return c&&!/^(alternative-link|active|selected|current|focused|loaded|show|btn|button|primary|secondary|default)$/i.test(c);});
              if(extraCls.some(function(c){return /^[a-z0-9]{5,8}$/i.test(c);}))return;
              target.push({vid:vid,txt:(b.textContent||'').trim()});
            });
          };
          if(langBlocks.length>0){
            for(var li=0;li<langBlocks.length;li++){
              var blk=langBlocks[li];
              var links=Array.from(blk.querySelectorAll('.language-link'));
              var hdrs=links.length?links:Array.from(blk.querySelectorAll('.language-tab'));
              var panes=Array.from(blk.querySelectorAll('.alternative-tab'));
              if(panes.length>1){
                for(var pi=0;pi<panes.length;pi++){
                  var pid=panes[pi].getAttribute('id')||'';
                  var pairedHdr=pid?blk.querySelector('[data-target="#'+pid+'"],[data-bs-target="#'+pid+'"],[href="#'+pid+'"]'):null;
                  var hdrEl=pairedHdr||hdrs[pi];
                  var lt=String((hdrEl&&hdrEl.textContent)||'').toLowerCase();
                  if(/dublaj|\\bdual\\b/.test(lt)){collectFrom(panes[pi],dubButtons);}
                }
              }else{
                var lt=String((hdrs[0]&&hdrs[0].textContent)||'').toLowerCase();
                if(/dublaj|\\bdual\\b/.test(lt)){collectFrom(panes[0]||blk,dubButtons);}
              }
            }
          }
          if(!dubButtons.length){
            var panes=Array.from(document.querySelectorAll('.tab-pane'));
            for(var pi=0;pi<panes.length;pi++){
              var pid=panes[pi].getAttribute('id')||'';
              var tabEl=pid?document.querySelector('[data-bs-target="#'+pid+'"],[href="#'+pid+'"]'):null;
              var tt=String((tabEl&&tabEl.textContent)||'').toLowerCase();
              if(/dublaj|\\bdual\\b/.test(tt))collectFrom(panes[pi],dubButtons);
            }
          }
          if(!dubButtons.length){
            var hasAltyaziOnlyTab=Array.from(document.querySelectorAll('.language-tab,.language-link,.nav-tabs a,.nav-tabs button')).some(function(el){
              var lt=String(el.textContent||'').toLowerCase();
              return /altyaz/.test(lt)&&!/dublaj|\\bdual\\b/.test(lt);
            });
            var hasAnyDubTab=Array.from(document.querySelectorAll('.language-tab,.language-link,.nav-tabs a,.nav-tabs button')).some(function(el){
              return /dublaj|\\bdual\\b/.test(String(el.textContent||'').toLowerCase());
            });
            if(hasAltyaziOnlyTab&&!hasAnyDubTab)return {ok:false,error:'no-dublaj'};
            collectFrom(document,allCleanButtons);
          }
          var pool=dubButtons.length?dubButtons:allCleanButtons;
          var seenVid={};var picks=[];
          for(var pki=0;pki<pool.length;pki++){
            if(seenVid[pool[pki].vid])continue;
            seenVid[pool[pki].vid]=1;picks.push(pool[pki]);
          }
          if(!picks.length)return {ok:false,error:'no-video-buttons'};

          var hdcs=[];var seenHdc={};
          var allowBalestra=${allowBalestra ? 'true' : 'false'};
          var DECOY_CL=${JSON.stringify(DECOY_CL_HASH)};
          var activeLang=String((document.querySelector('.language-link.active,.language-tab.active')&&document.querySelector('.language-link.active,.language-tab.active').textContent)||'').toLowerCase();
          var activeSafe=!activeLang||/dublaj|\\bdual\\b/.test(activeLang);
          if(activeSafe){
            Array.from(document.querySelectorAll('iframe[data-src*="/__hdc/"],iframe[src*="/__hdc/"]')).forEach(function(df){
              var du=String(df.getAttribute('data-src')||df.getAttribute('src')||'').trim();
              if(!du||seenHdc[du]||(!allowBalestra&&du.indexOf(DECOY_CL)!==-1))return;
              seenHdc[du]=1;
              var dfam=/\\/__hdc\\/c\\//i.test(du)?'close':/\\/__hdc\\/r\\//i.test(du)?'rapid':'other';
              hdcs.push({url:du.indexOf('http')===0?du:(location.origin+(du.charAt(0)==='/'?'':'/')+du),fam:dfam});
            });
          }
          var hasActiveClose=hdcs.some(function(h){return h.fam==='close';});
          var hasActiveRapid=hdcs.some(function(h){return h.fam==='rapid';});
          var sortedPicks=picks.slice().sort(function(a,b){
            var ra=/close/i.test(a.txt)?0:/rapid/i.test(a.txt)?1:2;
            var rb=/close/i.test(b.txt)?0:/rapid/i.test(b.txt)?1:2;
            return ra-rb;
          });
          var toFetch=sortedPicks.filter(function(pk){
            if(hasActiveClose&&/close/i.test(pk.txt))return false;
            if(hasActiveRapid&&/rapid/i.test(pk.txt))return false;
            return true;
          }).slice(0,3);

          var fetchVideo=function(pk){
            var acV=typeof AbortController!=='undefined'?new AbortController():null;
            var tmV=acV?setTimeout(function(){try{acV.abort();}catch(_){}},14000):null;
            return fetch('/video/'+encodeURIComponent(pk.vid)+'/',{headers:{'X-Requested-With':'fetch','Content-Type':'application/json',Accept:'*/*'},...(acV?{signal:acV.signal}:{})})
              .then(function(r){return r&&r.ok?r.json():null;})
              .then(function(j){
                var h=String(j&&j.data&&j.data.html||'');
                var m=h.match(/(?:data-src|src)=["']([^"']+)["']/i);
                return m?{vid:pk.vid,txt:pk.txt,hdc:m[1]}:null;
              }).catch(function(){return null;}).finally(function(){if(tmV)clearTimeout(tmV);});
          };
          var vResults=await Promise.all(toFetch.map(fetchVideo));
          for(var ri=0;ri<toFetch.length;ri++){
            var curV=vResults[ri];
            var badCur=!curV||!curV.hdc||(!allowBalestra&&curV.hdc.indexOf(DECOY_CL)!==-1);
            if(badCur){
              await new Promise(function(r){setTimeout(r,600);});
              var retried=await fetchVideo(toFetch[ri]);
              if(retried&&retried.hdc&&(allowBalestra||retried.hdc.indexOf(DECOY_CL)===-1)){
                vResults[ri]=retried;
              }
            }
          }

          for(var vi=0;vi<vResults.length;vi++){
            var vr=vResults[vi];
            if(!vr||!vr.hdc||seenHdc[vr.hdc])continue;
            if(!allowBalestra&&vr.hdc.indexOf(DECOY_CL)!==-1)continue;
            seenHdc[vr.hdc]=1;
            var fam=/\\/__hdc\\/c\\//i.test(vr.hdc)?'close':/\\/__hdc\\/r\\//i.test(vr.hdc)?'rapid':'other';
            hdcs.push({url:vr.hdc.indexOf('http')===0?vr.hdc:(location.origin+(vr.hdc.charAt(0)==='/'?'':'/')+vr.hdc),fam:fam});
          }
          hdcs.sort(function(a,b){var o={close:0,rapid:1,other:2};return (o[a.fam]??2)-(o[b.fam]??2);});
          var firstFam=[];var restFam=[];var seenF={};
          for(var fi=0;fi<hdcs.length;fi++){
            if(!seenF[hdcs[fi].fam]){seenF[hdcs[fi].fam]=1;firstFam.push(hdcs[fi]);}
            else restFam.push(hdcs[fi]);
          }
          var chosen=firstFam.concat(restFam).slice(0,${maxMatches});
          if(!chosen.length)return {ok:false,error:'no-hdc'};
          // Eski sayfa oynatici iframe'lerini kaldir ki yalniz chosenHdcs mount edildikten sonra temiz yakalama yapilsin
          document.querySelectorAll('iframe').forEach(function(el){el.remove();});
          return {ok:true,hdcs:chosen.map(function(c){return c.url;})};
        }catch(err){return {ok:false,error:String(err&&err.message||err)};}})()`, true).catch((err) => ({ ok: false, error: String(err?.message || err) }));

        if (cancelled || mySeq !== hdfcJobSeq) return { ok: false, error: 'preempted', streams: [], hdcs: [] };
        if (!prep || !prep.ok || !Array.isArray(prep.hdcs) || !prep.hdcs.length) {
          return { ok: false, error: prep?.error || 'prep-failed', finalUrl: finalEpUrl, streams: [], hdcs: [] };
        }
        chosenHdcs = prep.hdcs;
        armSniffHandler();
        await mountChosenHdcs(chosenHdcs);
      }

      expectedCount = Math.min(maxMatches, chosenHdcs.length);
      const remainingMs = Math.max(16000, timeoutMs - (Date.now() - t0));
      const hardTimer = setTimeout(finishNow, remainingMs);
      const nudgeTimer = setInterval(() => {
        if (!win || win.isDestroyed() || !resolveDone) return;
        const frames = win.webContents.mainFrame?.framesInSubtree || [];
        for (const fr of frames) {
          if (!fr || fr === win.webContents.mainFrame || fr.isDestroyed?.()) continue;
          fr.executeJavaScript(`(function(){try{document.querySelectorAll('video').forEach(function(v){v.muted=true;v.play&&v.play().catch(function(){});});document.querySelectorAll('.vjs-big-play-button,.plyr__control--overlaid,.jw-icon-display,.jw-display-icon-container,.play-btn,.play-button,#play,#playBtn,[aria-label*="Play" i],[aria-label*="Oynat" i]').forEach(function(b){b.click();});}catch(_){}})()`, true).catch(() => {});
        }
      }, 320);

      try {
        await donePromise;
      } finally {
        clearTimeout(hardTimer);
        clearInterval(nudgeTimer);
      }

      if (cancelled || mySeq !== hdfcJobSeq) {
        return { ok: false, error: 'preempted', finalUrl: finalEpUrl, streams: [], hdcs: [] };
      }
      if (!matches.length) {
        const errCode = (rateLimited || saw429) ? 'rate-limited-429' : (deadEmbedCount >= chosenHdcs.length && chosenHdcs.length > 0 ? 'embed-dead-404' : 'hdfc-sniff-timeout');
        return { ok: false, error: errCode, finalUrl: finalEpUrl, streams: [], hdcs: chosenHdcs };
      }
      return {
        ok: true,
        streamUrl: matches[0].streamUrl,
        format: matches[0].format,
        headers: matches[0].headers,
        finalUrl: finalEpUrl,
        streams: matches.slice(),
        hdcs: chosenHdcs,
      };
    } finally {
      if (hdfcActiveCancel === cancelThis) hdfcActiveCancel = null;
      if (hdfcActiveEntry?.seq === mySeq) hdfcActiveEntry = null;
      if (jobKey && hdfcInFlight.get(jobKey)?.seq === mySeq) hdfcInFlight.delete(jobKey);
      sniffHandlers.delete(wcId);
      if (graceTimer) clearTimeout(graceTimer);
      if (rlTimer) clearTimeout(rlTimer);
      if (win && !win.isDestroyed()) {
        win.webContents.executeJavaScript(`try{document.querySelectorAll('iframe[data-cp-mount]').forEach(function(el){el.remove();});}catch(_){}`).catch(() => {});
      }
    }
  };

  const p = hdfcQueuePromise.then(runJob, runJob);
  hdfcQueuePromise = p.catch(() => {});
  if (jobKey) {
    hdfcInFlight.set(jobKey, { promise: p, seq: mySeq, requestIds });
    p.finally(() => {
      if (hdfcInFlight.get(jobKey)?.seq === mySeq) hdfcInFlight.delete(jobKey);
    });
  }
  return p;
}

ipcMain.handle('cinepulse:sniff-stream', async (_e, url, opts) => {
  try {
    return await sniffStream(url, opts || {});
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err).slice(0, 200) };
  }
});

ipcMain.handle('cinepulse:resolve-hdfc-domain', async (_e, opts) => {
  try {
    return await discoverLiveHdfcOrigin(opts || {});
  } catch (err) {
    return { ok: false, origin: getLiveHdfcOrigin(), error: String((err && err.message) || err).slice(0, 200) };
  }
});

ipcMain.handle('cinepulse:resolve-hdfc-nl', async (event, opts) => {
  try {
    const cleanOpts = { ...(opts || {}) };
    const reqId = String(cleanOpts.requestId || '');
    cleanOpts.onStream = (st, finalUrl) => {
      try {
        if (event?.sender && !event.sender.isDestroyed()) {
          event.sender.send('cinepulse:hdfc-stream', { requestId: reqId, stream: st, finalUrl });
        }
      } catch (_) {}
    };
    return await resolveHdfcNl(cleanOpts);
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err).slice(0, 200), streams: [] };
  }
});

ipcMain.handle('cinepulse:presearch-hdfc-nl', async (_e, opts) => {
  try {
    return await presearchHdfcNl(opts || {});
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err).slice(0, 200) };
  }
});

ipcMain.handle('cinepulse:cancel-hdfc-nl', async (_e, requestId) => {
  try {
    const rid = String(requestId || '');
    if (!rid) return { ok: false };
    if (hdfcActiveEntry && hdfcActiveEntry.requestIds) {
      if (!hdfcActiveEntry.requestIds.has(rid)) return { ok: false };
      hdfcActiveEntry.requestIds.delete(rid);
      if (hdfcActiveEntry.requestIds.size === 0 && hdfcActiveCancel) {
        hdfcActiveCancel();
        return { ok: true, cancelled: true };
      }
      return { ok: true, cancelled: false };
    }
    return { ok: false };
  } catch (_) {
    return { ok: false };
  }
});

ipcMain.handle('cinepulse:search-pages', async (_e, query, opts) => {
  try {
    return await searchPages(query, opts || {});
  } catch (err) {
    return { ok: false, results: [], error: String((err && err.message) || err).slice(0, 200) };
  }
});

// Kalici magaza IPC (ayarlar + eklenti ac/kapa durumlari).
ipcMain.handle('cinepulse:store-get', (_e, key, fallback = null) => {
  try {
    return store ? store.get(key, fallback) : fallback;
  } catch (_) {
    return fallback;
  }
});
ipcMain.handle('cinepulse:store-set', (_e, key, value) => {
  try {
    if (store) store.set(key, value);
    return true;
  } catch (_) {
    return false;
  }
});

// Sistem tanılaması & gereksinim kontrolü (Kurulum Sihirbazı için)
ipcMain.handle('cinepulse:get-system-info', async () => {
  const bin = resolvePythonBin();
  let pyVersion = '';
  let pyOk = false;
  try {
    const stdout = await new Promise((resolve, reject) => {
      execFile(bin, ['--version'], { timeout: 6000 }, (err, out, errOut) => {
        if (err) return reject(err);
        resolve(String(out || errOut || '').trim());
      });
    });
    pyVersion = stdout;
    pyOk = true;
  } catch (_) {
    pyOk = false;
  }
  const sidecarOk = await sidecarAlive();
  return {
    platform: process.platform,
    arch: process.arch,
    python: { available: pyOk, bin, version: pyVersion },
    sidecar: {
      alive: sidecarOk,
      url: sidecarPort ? `http://127.0.0.1:${sidecarPort}` : '',
      port: sidecarPort || null
    },
    electronVersion: process.versions.electron,
    chromeVersion: process.versions.chrome
  };
});

/* ---- Masaüstü otomatik güncelleme (kendi manifestini okur, APK'nınkiyle ezilmez) ---- */
const DESKTOP_UPDATE_URL = 'https://github.com/caca1403/cine-pulse/releases/latest/download/desktop-version.json';
// Güvenlik: kurulum dosyası yalnız bu deponun Release varlıklarından inebilir.
// Manifest ele geçse bile keyfî bir EXE adresi verilmesini engeller.
const DESKTOP_RELEASES_BASE = 'https://github.com/caca1403/cine-pulse/releases/';
let desktopUpdateBusy = false;

/* ---- Harici oynatıcıda OYNATMA (#9): mpv/VLC bul, URL ile spawn ---------
   Güvenlik: yalnız http(s) URL; spawn dizi-args (kabuk yok); oynatıcılar
   sabit beyaz listeden. Başlangıç konumu/referer oynatıcı bayraklarıyla. */
function hariciOynaticiBul() {
  const adaylar = process.platform === 'win32'
    ? [
      { ad: 'mpv', yol: 'C:\\Program Files\\mpv\\mpv.exe' },
      { ad: 'mpv', yol: 'C:\\Program Files (x86)\\mpv\\mpv.exe' },
      { ad: 'vlc', yol: 'C:\\Program Files\\VideoLAN\\VLC\\vlc.exe' },
      { ad: 'vlc', yol: 'C:\\Program Files (x86)\\VideoLAN\\VLC\\vlc.exe' }
    ]
    : [
      { ad: 'mpv', yol: '/usr/bin/mpv' },
      { ad: 'mpv', yol: '/usr/local/bin/mpv' },
      { ad: 'vlc', yol: '/usr/bin/vlc' },
      { ad: 'vlc', yol: '/snap/bin/vlc' }
    ];
  for (const a of adaylar) {
    try { if (fs.existsSync(a.yol)) return a; } catch (_) { }
  }
  // PATH'te de olabilir (win32'de spawn ad ile çalışır).
  return { ad: 'mpv', yol: 'mpv', pathli: true };
}

function hariciOynaticiAc(url, opts = {}) {
  const u = String(url || '');
  if (!u.startsWith('http://') && !u.startsWith('https://')) return Promise.resolve({ ok: false, err: 'gecersiz-url' });
  const sn = Math.max(0, Number(opts.baslangicSn) || 0);
  const oynatici = hariciOynaticiBul();
  const args = [u];
  if (oynatici.ad === 'mpv') {
    args.push('--force-window', '--no-terminal');
    if (opts.tamEkran === true) args.push('--fullscreen');
    if (sn > 0) args.push(`--start=+${Math.floor(sn)}`);
    if (opts.referer) args.push('--referrer', String(opts.referer));
    if (opts.ua) args.push('--user-agent', String(opts.ua));
    const disBasliklar = new Set(['host', 'connection', 'content-length', 'accept-encoding', 'referer', 'user-agent']);
    const alanlar = Object.entries(opts.headers && typeof opts.headers === 'object' ? opts.headers : {})
      .filter(([name, value]) => /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)
        && !disBasliklar.has(name.toLowerCase())
        && typeof value === 'string'
        && !/[\r\n]/.test(value));
    if (alanlar.length) args.push(`--http-header-fields=${alanlar.map(([name, value]) => `${name}: ${value}`).join(',')}`);
  } else {
    if (sn > 0) args.push(`--start-time=${Math.floor(sn)}`);
    if (opts.referer) args.push(`--http-referrer=${String(opts.referer)}`);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };
    try {
      const child = spawn(oynatici.yol, args, { detached: true, stdio: 'ignore', shell: false });
      child.once('spawn', () => {
        child.unref();
        finish({ ok: true, oynatici: oynatici.ad });
      });
      child.once('error', (error) => finish({ ok: false, err: String(error?.message || error) }));
    } catch (error) {
      finish({ ok: false, err: String((error && error.message) || error) });
    }
  });
}

ipcMain.handle('cinepulse:open-external-player', (_e, url, opts) => hariciOynaticiAc(url, opts || {}));

function localVersionCode() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(appRoot(), 'package.json'), 'utf-8'));
    const c = Number(pkg.versionCode || 0);
    if (c > 0) return c;
  } catch (_) { }
  const m = /(\d+)\.(\d+)\.(\d+)/.exec(app.getVersion() || '');
  if (m) return Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3]);
  return 0;
}

function fetchRemoteManifest() {
  return fetchUpdateManifest(`${DESKTOP_UPDATE_URL}?_t=${Date.now()}`);
}

// ---- DEB kurulum yardımcıları (polkit'e bağımlı olmayan akış) ----------
const TERMINAL_CANDIDATES = [
  { bin: 'gnome-terminal', args: (cmd) => ['--', 'bash', '-lc', cmd] },
  { bin: 'konsole', args: (cmd) => ['-e', 'bash', '-lc', cmd] },
  { bin: 'xfce4-terminal', args: (cmd) => ['--command', `bash -lc ${JSON.stringify(cmd)}`] },
  { bin: 'mate-terminal', args: (cmd) => ['--execute', 'bash', '-lc', cmd] },
  { bin: 'lxterminal', args: (cmd) => ['-e', `bash -lc ${JSON.stringify(cmd)}`] },
  { bin: 'x-terminal-emulator', args: (cmd) => ['-e', 'bash', '-lc', cmd] },
  { bin: 'xterm', args: (cmd) => ['-e', 'bash', '-lc', cmd] }
];

// Gerçek bir terminal aç ve komutu onun içinde çalıştır. sudo burada kendi
// TTY'sinde sorar → polkit/pkexec'in masaüstünden açılan diyaloğuna takılmaz.
async function openTerminalWithCommand(cmd) {
  for (const t of TERMINAL_CANDIDATES) {
    const found = await runBin('which', [t.bin], { timeout: 3000 });
    if (!found.ok) continue;
    try {
      const child = spawn(t.bin, t.args(cmd), { detached: true, stdio: 'ignore' });
      child.on('error', () => { });
      child.unref();
      return true;
    } catch (_) { }
  }
  return false;
}

function debInstallCommand(dest) {
  return `sudo dpkg -i ${JSON.stringify(dest)} || sudo apt-get install -f -y`;
}

// Çalışan uygulama kendi paketinin dosyalarının üstünde olduğu için dpkg
// "text file busy" verebilir. Kurulumu uygulama kapandıktan sonraya planla.
function scheduleDebInstallAfterQuit(dest) {
  const sh = `sleep 3; ${debInstallCommand(dest)}; read -n1 -s -r -p $'\\nKurulum bitti. Enter... '`;
  const spawned = spawn('sh', ['-c', sh], { detached: true, stdio: 'ignore' });
  spawned.on('error', () => { });
  spawned.unref();
}

async function installDebPackage(dest, installedVersion = '') {
  // app.getVersion() CALISAN surumu verir; kullaniciya gosterilecek olan
  // KURULAN yeni surumdur (aksi halde "1.1.59 kuruldu" yazardi).
  const newVersionLabel = installedVersion ? `v${installedVersion}` : '';
  const fail = async (state, extra) => {
    if (mainWin && !mainWin.isDestroyed()) {
      await dialog.showMessageBox(mainWin, {
        type: 'info',
        title: 'Güncelleme kurulmadı',
        message: `CinePulse v${app.getVersion()} paketi indirildi:\n${dest}`,
        detail: extra || `Elle kurulum:\n  ${debInstallCommand(dest)}`,
        buttons: ['Uçbirimde Kur', 'Kapat']
      }).then(async (r) => {
        if (r && r.response === 0 && await openTerminalWithCommand(debInstallCommand(dest))) {
          isQuitting = true;
          try { if (sidecarProc) sidecarProc.kill(); } catch (_) { }
          app.quit();
        }
      });
    }
    return { ok: false, state };
  };

  // 1) pkexec + polkit (klasik yol). -f ile bağımlılık hatalarını da geç.
  if (await pkexecAvailable()) {
    const r = await runBin('pkexec', ['dpkg', '-i', '-f', dest], { timeout: 600000 });
    if (r.ok) {
      // Kurulum bitti ama calisan surecler ESKI kod. Kullaniciya tek tikla
      // yeniden baslatma sunuyoruz (eski surumde sadece "yeniden baslatin"
      // yaziyordu, kullanici ne yapacagini bilmiyordu).
      let restartNow = false;
      if (mainWin && !mainWin.isDestroyed()) {
        const res = await dialog.showMessageBox(mainWin, {
          type: 'info',
          title: 'Kuruldu',
          message: newVersionLabel ? `CinePulse ${newVersionLabel} kuruldu.` : `CinePulse ${ver} kuruldu.`,
          detail: 'Yeni sürümün tamamı için uygulama yeniden başlatılmalı.',
          buttons: ['Şimdi Yeniden Başlat', 'Sonra'],
          defaultId: 0,
          cancelId: 1
        });
        restartNow = !!(res && res.response === 0);
      }
      if (restartNow) {
        isQuitting = true;
        try { if (sidecarProc) sidecarProc.kill(); } catch (_) { }
        app.relaunch();
        app.quit();
      }
      return { ok: true, state: 'installed' };
    }
    logSidecar(`pkexec dpkg failed: ${(r.err || '').slice(0, 300)}`);
  }

  // 2) Polkit çalışmıyorsa doğrudan sudo (kullanıcı zaten sudo isteyebiliyorsa).
  const sudoable = await runBin('sudo', ['-n', 'true'], { timeout: 5000 });
  if (sudoable.ok) {
    scheduleDebInstallAfterQuit(dest);
    if (mainWin && !mainWin.isDestroyed()) {
      await dialog.showMessageBox(mainWin, {
        type: 'info',
        title: 'Kuruluyor',
        message: 'CinePulse güncelleniyor…',
        detail: 'Uygulama kapanıp yeni sürüm kurulacak. Açılınca yeniden aç.'
      });
    }
    isQuitting = true;
    try { if (sidecarProc) sidecarProc.kill(); } catch (_) { }
    app.quit();
    return { ok: true, state: 'installing' };
  }

  // 3) Terminal aç, kullanıcı orada şifrelesin (her zaman çalışır).
  const opened = await openTerminalWithCommand(debInstallCommand(dest));
  if (opened) {
    if (mainWin && !mainWin.isDestroyed()) {
      await dialog.showMessageBox(mainWin, {
        type: 'info',
        title: 'Kuruluyor',
        message: 'Terminal açıldı.',
        detail: 'Yeni sürümü kurmak için terminaldeki komutu onayla, sonra uygulamayı yeniden başlat.'
      });
    }
    return { ok: true, state: 'installing' };
  }

  return fail('downloaded');
}

async function checkDesktopUpdate({ manual = false } = {}) {
  if (desktopUpdateBusy) return { ok: false, state: 'busy' };
  desktopUpdateBusy = true;
  try {
    const manifest = await fetchRemoteManifest();
    if (!manifest || !Number(manifest.versionCode)) {
      if (manual && mainWin && !mainWin.isDestroyed()) {
        dialog.showMessageBox(mainWin, { type: 'warning', title: 'Güncelleme', message: 'Sürüm bilgisi alınamadı. İnternet bağlantını denetle.' });
      }
      return { ok: false, state: 'fetch-failed' };
    }
    const remote = Number(manifest.versionCode);
    const local = localVersionCode();
    if (!(remote > local)) {
      if (manual && mainWin && !mainWin.isDestroyed()) {
        dialog.showMessageBox(mainWin, { type: 'info', title: 'Güncelleme', message: `CinePulse güncel (v${app.getVersion()}).` });
      }
      return { ok: true, state: 'up-to-date' };
    }
    const notes = String(manifest.releaseNotes || '').slice(0, 900);
    const platformUrl = process.platform === 'win32'
      ? (manifest.windowsSetupUrl || '')
      : (process.env.APPIMAGE ? (manifest.linuxAppImageUrl || '') : (manifest.linuxDebUrl || ''));
    const ver = manifest.version || String(remote);
    if (!platformUrl) {
      if (manual && mainWin && !mainWin.isDestroyed()) {
        dialog.showMessageBox(mainWin, { type: 'info', title: 'Yeni Sürüm', message: `Yeni sürüm bulundu: v${ver}\n\n${notes}\n\nBu platform için indirme adresi tanımlı değil.` });
      }
      return { ok: false, state: 'no-asset' };
    }
    // Güvenlik: (1) indirme adresi bu deponun Release önekine sabitlenir,
    // (2) manifestte sha256 özeti ZORUNLUDUR — özet yoksa hiçbir şey kurulmaz.
    if (!String(platformUrl).startsWith(DESKTOP_RELEASES_BASE)) {
      logSidecar(`update blocked: non-release URL ${String(platformUrl).slice(0, 120)}`);
      if (manual && mainWin && !mainWin.isDestroyed()) {
        dialog.showMessageBox(mainWin, { type: 'error', title: 'Güncelleme Reddedildi', message: 'Güncelleme adresi bu uygulamanın resmî deposuna ait değil. Kurulum iptal edildi.' });
      }
      return { ok: false, state: 'blocked-url' };
    }
    const shaField = process.platform === 'win32'
      ? 'windowsSetupSha256'
      : (process.env.APPIMAGE ? 'linuxAppImageSha256' : 'linuxDebSha256');
    const expectedSha = String(manifest[shaField] || '').toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(expectedSha)) {
      if (manual && mainWin && !mainWin.isDestroyed()) {
        dialog.showMessageBox(mainWin, { type: 'error', title: 'Güncelleme Doğrulanamadı', message: 'Yeni sürümün bütünlük özeti (sha256) eksik. Güvenlik nedeniyle kurulum iptal edildi.\n\nEl ile indirme: github.com/caca1403/cine-pulse/releases' });
      }
      return { ok: false, state: 'no-hash' };
    }
    // Otomatik kontroller (acilis + 20sn sonra) MODAL SORMAZ. Kullanici
    // uygulamayi ilk kez aciyor, kurulum sihirbazinda ya da izlemedeyken
    // karsisina "Yeni Surum Mevcut" penceresi hic cikmamali (onceki surumde
    // oldugu gibi sihirbazin uzerine biniyordu). Otomatik kontrolde yalnizca
    // bilgi birakilir; kullanici menu uzerinden "Guncelleme kontrol et" ile
    // sorar, o zaman sorulur.
    let choice = 0;
    if (manual && mainWin && !mainWin.isDestroyed()) {
      const r = await dialog.showMessageBox(mainWin, {
        type: 'question',
        title: 'Yeni Sürüm Mevcut',
        message: `CinePulse v${ver} yayında (kurulu: v${app.getVersion()}).`,
        detail: notes ? `Yenilikler:\n${notes}` : undefined,
        buttons: ['İndir ve Kur', 'Sonra'],
        defaultId: 0,
        cancelId: 1
      });
      choice = r.response;
    }
    if (!manual) {
      logSidecar(`update available v${ver} (auto-check, no prompt)`);
      return { ok: false, state: 'available', version: ver, releaseNotes: notes };
    }
    if (choice !== 0) return { ok: true, state: 'postponed' };
    const fname = platformUrl.split('/').pop().split('?')[0] || (process.platform === 'win32' ? 'CinePulse-Setup.exe' : 'CinePulse-update.bin');
    const dest = path.join(os.tmpdir(), fname);
    try { fs.unlinkSync(dest); } catch (_) { }
    const dl = await downloadFile(platformUrl, dest, 900000, expectedSha);
    if (!dl.ok) {
      if (mainWin && !mainWin.isDestroyed()) {
        dialog.showMessageBox(mainWin, {
          type: 'error',
          title: dl.err === 'hash-mismatch' ? 'Bütünlük Doğrulaması Başarısız' : 'İndirme Başarısız',
          message: dl.err === 'hash-mismatch'
            ? 'İndirilen kurulum dosyasının sha256 özeti manifestle uyuşmadı. Dosya silindi, kurulum iptal edildi.'
            : `Kurulum dosyası indirilemedi (${dl.err || 'ağ hatası'}).`
        });
      }
      return { ok: false, state: dl.err === 'hash-mismatch' ? 'hash-mismatch' : 'download-failed' };
    }
    if (process.platform === 'win32') {
      // Geleneksel kurulum: uygulamayi kapat, kurucuyu one cikar.
      try {
        const child = spawn(dest, [], { detached: true, stdio: 'ignore', windowsHide: false });
        child.unref();
      } catch (_) { }
      isQuitting = true;
      try { if (sidecarProc) sidecarProc.kill(); } catch (_) { }
      closeChromiumFetchBridge();
      app.quit();
      return { ok: true, state: 'installing' };
    }
    if (process.env.APPIMAGE) {
      try { fs.chmodSync(dest, 0o755); } catch (_) { }
      if (mainWin && !mainWin.isDestroyed()) {
        dialog.showMessageBox(mainWin, { type: 'info', title: 'İndirildi', message: `Yeni AppImage indirildi:\n${dest}\n\nEskisinin yerine koyup yeniden başlat.` });
      }
      try { if (process.platform === 'linux') spawn('xdg-open', [path.dirname(dest)], { detached: true, stdio: 'ignore' }).unref(); } catch (_) { }
      return { ok: true, state: 'downloaded' };
    }
    // DEB kurulumu.
    // Sorun: pkexec polkit diyalogunu masaüstünden açınca GNOME/masaüstü
    // ortamında "Request dismissed" ile düşüyor (parola kutusu hiç açılmıyor
    // ya da kullanıcı kapatıyor) ve kullanıcı ham hata mesajını görüyordu.
    // Kalıcı çözüm: 3 kademeli akış — dpkg'yi -f (force) ile dene, olmazsa
    // gerçek bir terminal aç (sudo kendi TTY'sinde çalışır, polkit'e takılmaz),
    // o da yoksa kullanıcıya tek satır komut ver. Hepsi başarısızsa hata
    // değil bilgilendirme gösterilir.
    const inst = await installDebPackage(dest, ver);
    return inst;
  } finally {
    desktopUpdateBusy = false;
  }
}

ipcMain.handle('cinepulse:check-desktop-update', async (_e, manual) => {
  try {
    return await checkDesktopUpdate({ manual: manual !== false });
  } catch (_) {
    return { ok: false, state: 'error' };
  }
});

function emitUpdateProgress(payload) {
  try {
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send('cinepulse:update-progress', payload);
    }
  } catch (_) { }
}

ipcMain.handle('cinepulse:fetch-update-manifest', async () => {
  try {
    const manifest = await fetchRemoteManifest();
    const local = localVersionCode();
    const installed = { version: app.getVersion(), versionCode: local };
    if (!manifest || !Number(manifest.versionCode)) {
      return { ok: false, error: 'Sürüm sunucusundan yanıt alınamadı.', installed, platform: process.platform };
    }
    const remote = Number(manifest.versionCode);
    const platformUrl = process.platform === 'win32'
      ? (manifest.windowsSetupUrl || '')
      : (process.env.APPIMAGE ? (manifest.linuxAppImageUrl || '') : (manifest.linuxDebUrl || ''));
    const shaField = process.platform === 'win32'
      ? 'windowsSetupSha256'
      : (process.env.APPIMAGE ? 'linuxAppImageSha256' : 'linuxDebSha256');
    const expectedSha = String(manifest[shaField] || '').toLowerCase();
    return {
      ok: true,
      manifest,
      installed,
      platform: process.platform,
      isAppImage: Boolean(process.env.APPIMAGE),
      platformUrl,
      expectedSha,
      updateAvailable: remote > local
    };
  } catch (e) {
    return {
      ok: false,
      error: String((e && e.message) || e),
      installed: { version: app.getVersion(), versionCode: localVersionCode() },
      platform: process.platform
    };
  }
});

ipcMain.handle('cinepulse:download-and-install-update', async (_e, { url, expectedSha = '', version = '' } = {}) => {
  if (desktopUpdateBusy) return { ok: false, error: 'Güncelleme zaten devam ediyor.' };
  const targetUrl = String(url || '').trim();
  if (!targetUrl.startsWith(DESKTOP_RELEASES_BASE)) {
    return { ok: false, error: 'Güncelleme adresi resmi CinePulse deposuna ait değil.' };
  }
  const sha = String(expectedSha || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha)) {
    return { ok: false, error: 'Kurulum dosyasının SHA-256 doğrulama özeti eksik.' };
  }
  desktopUpdateBusy = true;
  try {
    const fname = targetUrl.split('/').pop().split('?')[0] || (process.platform === 'win32' ? 'CinePulse-Setup.exe' : 'CinePulse-update.bin');
    const dest = path.join(os.tmpdir(), fname);
    try { fs.unlinkSync(dest); } catch (_) { }
    emitUpdateProgress({ status: 'downloading', percent: 0, downloadedBytes: 0, totalBytes: 0, message: 'Kurulum paketi indiriliyor...' });
    const dl = await downloadFile(targetUrl, dest, 900000, sha, (p) => {
      emitUpdateProgress({
        status: 'downloading',
        percent: p.percent,
        downloadedBytes: p.downloadedBytes,
        totalBytes: p.totalBytes,
        message: p.totalBytes > 0 ? `%${p.percent} indiriliyor...` : 'İndiriliyor...'
      });
    });
    if (!dl.ok) {
      const msg = dl.err === 'hash-mismatch'
        ? 'İndirilen kurulum dosyasının SHA-256 doğrulaması uyuşmadı.'
        : `Kurulum paketi indirilemedi (${dl.err || 'ağ hatası'}).`;
      emitUpdateProgress({ status: 'error', percent: 0, downloadedBytes: 0, totalBytes: 0, message: msg });
      return { ok: false, error: msg };
    }
    emitUpdateProgress({ status: 'ready', percent: 100, downloadedBytes: dl.sizeBytes || 0, totalBytes: dl.sizeBytes || 0, message: 'Kurulum başlatılıyor...' });
    if (process.platform === 'win32') {
      const child = spawn(dest, [], { detached: true, stdio: 'ignore', windowsHide: false });
      child.unref();
      isQuitting = true;
      try { if (sidecarProc) sidecarProc.kill(); } catch (_) { }
      setTimeout(() => app.quit(), 450);
      return { ok: true, state: 'installing', filePath: dest };
    }
    if (process.env.APPIMAGE) {
      try { fs.chmodSync(dest, 0o755); } catch (_) { }
      try { if (process.platform === 'linux') spawn('xdg-open', [path.dirname(dest)], { detached: true, stdio: 'ignore' }).unref(); } catch (_) { }
      return { ok: true, state: 'downloaded', filePath: dest };
    }
    const inst = await installDebPackage(dest, version);
    return { ...inst, filePath: dest };
  } catch (e) {
    const msg = String((e && e.message) || e);
    emitUpdateProgress({ status: 'error', percent: 0, downloadedBytes: 0, totalBytes: 0, message: msg });
    return { ok: false, error: msg };
  } finally {
    desktopUpdateBusy = false;
  }
});

/* ---- PC Masaüstü Çevrimdışı Disk Depolaması (mediaDirPath/offline) ---- */
function safeOfflineSegment(val) {
  return String(val || 'item').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'item';
}

function offlineDirPath(key) {
  const dir = path.join(mediaDirPath(), 'offline', safeOfflineSegment(key));
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

ipcMain.handle('cinepulse:offline-put', async (_e, { key, name, data }) => {
  try {
    const dir = offlineDirPath(key);
    const file = path.join(dir, safeOfflineSegment(name));
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    await fs.promises.writeFile(file, buf);
    return { ok: true, size: buf.length };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
});

ipcMain.handle('cinepulse:offline-get', async (_e, { key, name }) => {
  try {
    const file = path.join(offlineDirPath(key), safeOfflineSegment(name));
    if (!fs.existsSync(file)) return { ok: false };
    const buf = await fs.promises.readFile(file);
    return { ok: true, data: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
});

ipcMain.handle('cinepulse:offline-delete', async (_e, { key, name } = {}) => {
  try {
    const dir = path.join(mediaDirPath(), 'offline', safeOfflineSegment(key));
    if (name) {
      const file = path.join(dir, safeOfflineSegment(name));
      await fs.promises.rm(file, { force: true });
    } else {
      await fs.promises.rm(dir, { recursive: true, force: true });
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
});

ipcMain.handle('cinepulse:get-disk-storage', async () => {
  try {
    const target = mediaDirPath();
    const st = typeof fs.statfsSync === 'function' ? fs.statfsSync(target) : null;
    if (st && st.bsize && st.blocks) {
      return {
        total: Number(st.blocks) * Number(st.bsize),
        free: Number(st.bavail) * Number(st.bsize)
      };
    }
  } catch (_) { }
  return { total: 0, free: 0 };
});

ipcMain.handle('cinepulse:open-offline-folder', async () => {
  try {
    const rootDir = path.join(mediaDirPath(), 'offline');
    fs.mkdirSync(rootDir, { recursive: true });
    const err = await shell.openPath(rootDir);
    return { ok: !err, path: rootDir, error: err || '' };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
});

function isHlsTargetUrl(rawUrl) {
  try {
    const s = String(rawUrl || '');
    if (/\.m3u8(?:[?#]|$)/i.test(s)) return true;
    const u = new URL(s);
    const inner = u.searchParams.get('url');
    if (inner && /\.m3u8(?:[?#]|$)/i.test(inner)) return true;
  } catch (_) { }
  return false;
}

ipcMain.handle('cinepulse:save-direct-download', async (_e, { url, filename = 'CinePulse_Video.mp4' } = {}) => {
  try {
    const targetUrl = String(url || '').trim();
    if (!/^https?:\/\//i.test(targetUrl)) {
      return { ok: false, error: 'Geçersiz indirme bağlantısı.' };
    }
    if (isHlsTargetUrl(targetUrl)) {
      return {
        ok: false,
        error: 'Bu yayın HLS (.m3u8) parçalı akıştır. Tek MP4 yerine "Uygulama İçi İndir" ile bilgisayara kaydedebilirsiniz.'
      };
    }
    const downloadsDir = app.getPath('downloads');
    fs.mkdirSync(downloadsDir, { recursive: true });
    const cleanName = String(filename || 'CinePulse_Video.mp4').replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').slice(0, 140) || 'CinePulse_Video.mp4';
    const parsedName = path.parse(cleanName);
    let dest = path.join(downloadsDir, cleanName);
    let counter = 1;
    while (fs.existsSync(dest) && counter < 100) {
      dest = path.join(downloadsDir, `${parsedName.name} (${counter})${parsedName.ext || '.mp4'}`);
      counter += 1;
    }
    const res = await downloadFile(targetUrl, dest, 1800000, '', (p) => {
      try {
        if (mainWin && !mainWin.isDestroyed()) {
          mainWin.webContents.send('cinepulse:direct-download-progress', { ...p, filePath: dest });
        }
      } catch (_) { }
    });
    if (!res.ok) {
      return { ok: false, error: `Dosya indirilemedi (${res.err || 'ağ hatası'}).` };
    }
    try { shell.showItemInFolder(dest); } catch (_) { }
    return { ok: true, filePath: dest, sizeBytes: res.sizeBytes || 0 };
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
});

function scheduleDesktopUpdateCheck() {
  setTimeout(async () => {
    if (isQuitting) return;
    try {
      const res = await checkDesktopUpdate({ manual: false });
      if (res && res.state === 'available' && mainWin && !mainWin.isDestroyed()) {
        mainWin.webContents.send('cinepulse:desktop-update-available', res);
      }
    } catch (_) { }
  }, 20000);
}

ipcMain.handle('cinepulse:restart-sidecar', async () => {
  try {
    if (sidecarProc) {
      sidecarProc.kill();
      sidecarProc = null;
    }
  } catch (_) { }
  await startSidecar();
  const up = await waitForSidecar(15);
  return { ok: up };
});

// Kurulum penceresi eylemleri: install (otomatik kur), skip (atla ve ac).
ipcMain.handle('cinepulse:setup-action', async (_e, action) => {
  try {
    if (action === 'install') {
      runSetupInstall().catch(() => {
        setupSend({ type: 'done', ok: false });
      });
      return { ok: true };
    }
    if (action === 'skip') {
      finishSetup(false);
      return { ok: true };
    }
  } catch (_) { }
  return { ok: false };
});

function createSplash() {
  splashWin = new BrowserWindow({
    width: 420,
    height: 300,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true }
  });
  splashWin.loadURL(
    `data:text/html;charset=utf-8,${encodeURIComponent(`
      <body style="margin:0;background:#0d0f17;color:#fff;font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;border-radius:16px;">
        <div style="font-size:28px;font-weight:800;">Cine<span style="color:#e11d48;">Pulse</span></div>
        <div style="margin-top:12px;font-size:13px;opacity:.7;">Yerel servis baslatiliyor…</div>
      </body>`)}`
  );
}

function createMainWindow() {
  const saved = store ? store.get('window', null) : null;
  netSession();
  mainWin = new BrowserWindow({
    width: (saved && saved.width) || 1366,
    height: (saved && saved.height) || 850,
    x: saved && saved.x,
    y: saved && saved.y,
    minWidth: 1024,
    minHeight: 640,
    autoHideMenuBar: true,
    backgroundColor: '#0d0f17',
    show: false,
    webPreferences: {
      partition: 'persist:cinepulse',
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  if (saved && saved.maximized) mainWin.maximize();
  // Keep Chromium's actual OS/version for interactive provider verification.
  mainWin.webContents.setUserAgent(mainWin.webContents.getUserAgent().replace(/\sElectron\/[^\s]+/g, '').replace(/\sCinePulse[^\s]*\/[^\s]+/gi, ''));
  installPlayerFrameLayout(mainWin.webContents, webFrameMain);

  // Pencere durumunu hatirla (Nuvio tarzi).
  const persistWindow = () => {
    try {
      if (!mainWin || mainWin.isDestroyed() || !store) return;
      const b = mainWin.getBounds();
      store.set('window', { ...b, maximized: mainWin.isMaximized() });
    } catch (_) { }
  };
  mainWin.on('close', persistWindow);
  mainWin.on('closed', () => {
    mainWin = null;
    if (process.platform !== 'darwin') {
      isQuitting = true;
      try { verificationPlayer.close(); } catch (_) { }
      try { destroyAllGhosts(); } catch (_) { }
      try { if (splashWin && !splashWin.isDestroyed()) splashWin.destroy(); } catch (_) { }
      try { if (sidecarProc) sidecarProc.kill(); } catch (_) { }
      closeChromiumFetchBridge();
      app.quit();
    }
  });

  const devUrl = process.env.ELEC_START_URL || '';
  if (devUrl) {
    mainWin.loadURL(devUrl);
  } else {
    const indexHtml = path.join(appRoot(), 'dist', 'index.html');
    if (!fs.existsSync(indexHtml)) {
      dialog.showErrorBox(
        'CinePulse',
        `dist/index.html bulunamadi.\n\nOnce "npm run build" calistirin, sonra uygulamayi paketleyin.`
      );
    }
    mainWin.loadFile(indexHtml, { query: { desktopApp: '1' } });
  }
  mainWin.once('ready-to-show', () => {
    try {
      if (splashWin && !splashWin.isDestroyed()) splashWin.close();
    } catch (_) { }
    splashWin = null;
    mainWin.show();
  });
  // Renderer cokerse gri ekranda kalma: sebebini goster ve logla.
  mainWin.webContents.on('render-process-gone', (_e, details) => {
    const reason = `${(details && details.reason) || 'unknown'}`;
    logSidecar(`renderer gone: ${reason}`);
    if (!isQuitting && mainWin && !mainWin.isDestroyed()) {
      dialog.showErrorBox(
        'CinePulse Arayuzu Coktu',
        `Arayuz islemi kapandi (sebep: ${reason}). Pencere yeniden yukleniyor.`
      );
      try {
        mainWin.reload();
      } catch (_) { }
    }
  });
  mainWin.on('closed', () => {
    verificationPlayer.close();
    mainWin = null;
  });
}

app.whenReady().then(async () => {
  app.setAppUserModelId('com.cinepulse.studio');
  try {
    app.configureHostResolver({
      enableBuiltInResolver: true,
      secureDnsMode: 'secure',
      secureDnsServers: ['https://dns.google/dns-query', 'https://1.1.1.1/dns-query']
    });
  } catch (err) {
    logSidecar(`configureHostResolver skipped: ${(err && err.message) || err}`);
  }
  store = createStore(app.getPath('userData'));
  createSplash();
  // Ilk acilis denetimi: eksik varsa geleneksel kurulum sayfasi acilir,
  // otomatik kurulum bitince (veya atlaninca) normal acilisa devam edilir.
  let skippedSetup = false;
  try {
    const req = await checkRequirements();
    if (!(req.python.ok && req.crypto.ok)) {
      const decision = await openSetupWindow();
      if (decision !== 'ready') skippedSetup = true;
    }
  } catch (_) { }
  try {
    await startChromiumFetchBridge();
  } catch (err) {
    logSidecar(`chromium bridge start error: ${(err && err.message) || err}`);
  }
  if (!(await sidecarAlive())) await startSidecar();
  let up = await waitForSidecar();
  if (!up) {
    // Otomatik onarim: zombie temizle + bir kez daha dene, kullaniciya sorma.
    logSidecar('sidecar ilk denemede ayaga kalkmadi, otomatik temizlik deneniyor');
    try { if (sidecarProc) { sidecarProc.kill(); sidecarProc = null; } } catch (_) { }
    await startSidecar();
    up = await waitForSidecar(20);
  }
  if (!up) {
    try {
      if (splashWin && !splashWin.isDestroyed()) splashWin.close();
    } catch (_) { }
    splashWin = null;
    dialog.showErrorBox(
      'CinePulse Servis Baslatilamadi',
      `Uygulama içi yerel medya ağ geçidi başlatılamadı. Otomatik yeniden denendi.\n\nDetay: ${sidecarLogPath()}`
    );
  }
  createMainWindow();
  setTimeout(() => {
    ensureHdfcWarmHost().catch(() => {});
    const goldenHosts = [
      'https://www.hdfilmizle.live/',
      'https://www.setfilmizle.ltd/',
      'https://sezonlukdizi.cc/',
      'https://www.diziyou.love/',
      'https://animecix.tv/',
      'https://cizgimax.online/',
      'https://belgeselx.com/',
    ];
    Promise.allSettled(goldenHosts.map((u) => {
      const ac = new AbortController();
      const tm = setTimeout(() => { try { ac.abort(); } catch (_) {} }, 4000);
      return net.fetch(u, { method: 'HEAD', headers: { 'User-Agent': REAL_UA }, signal: ac.signal })
        .catch(() => {})
        .finally(() => clearTimeout(tm));
    }));
  }, 1500);
  if (skippedSetup && mainWin && !mainWin.isDestroyed()) {
    dialog.showMessageBox(mainWin, {
      type: 'warning',
      title: 'Eksik Bilesen',
      message:
        `Bazi bilesenler kurulmadan devam ediliyor (${resolvePythonBin()}). HDFC / SetFilm / SezonlukDizi / SelcukFlix / Dizilla cozuculer calismayabilir.`
    });
  }
  // APK'daki gibi otomatik guncelleme denetimi (sessiz; varsa sorar).
  scheduleDesktopUpdateCheck();
  // #13/#15 şema kaydı: magnet (P2P) ve cinepulse (derin bağlantı).
  // Yalnız tek-örnek kilidi bizdeyse kaydediyoruz — aksi halde yarış olur.
  try { if (gotLock) { app.setAsDefaultProtocolClient('magnet'); app.setAsDefaultProtocolClient('cinepulse'); } } catch (_) { }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('second-instance', (_e, argv) => {
  try {
    if (mainWin && !mainWin.isDestroyed()) {
      if (mainWin.isMinimized()) mainWin.restore();
      mainWin.focus();
    }
    // #13/#15 şema yakalama — ikinci örnek magnet:/cinepulse: bağlantısıyla
    // açıldıysa (Windows protokol kaydı) ana pencereye yönlendir.
    const hedef = Array.isArray(argv) ? argv.find((a) => /^(magnet|cinepulse):/.test(String(a))) : '';
    if (hedef && mainWin && !mainWin.isDestroyed()) {
      const kanca = String(hedef).startsWith('magnet:') ? '__cpMagnetGeldi' : '__cpDerinBaglanti';
      const kacak = String(hedef).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      mainWin.webContents.executeJavaScript(`window.${kanca} && window.${kanca}('${kacak}')`).catch(() => { });
    }
  } catch (_) { }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

app.on('before-quit', () => {
  isQuitting = true;
  verificationPlayer.close();
  for (const sw of Array.from(sniffWins)) {
    try { if (sw && !sw.isDestroyed()) sw.destroy(); } catch (_) { }
  }
  sniffWins.clear();
  sniffHandlers.clear();
  try {
    if (ghostWin && !ghostWin.isDestroyed()) ghostWin.destroy();
  } catch (_) { }
  try {
    if (sidecarProc) sidecarProc.kill();
  } catch (_) { }
  closeChromiumFetchBridge();
  try {
    if (sidecarLogFd) fs.closeSync(sidecarLogFd);
  } catch (_) { }
});
