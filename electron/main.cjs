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

const { app, BrowserWindow, ipcMain, dialog, shell, webFrameMain, WebContentsView } = require('electron');
const { installPlayerFrameLayout } = require('./playerFrame.cjs');
const { registerVerificationPlayer } = require('./verificationPlayer.cjs');
const { fetchUpdateManifest } = require('./updateManifest.cjs');
const path = require('path');
const fs = require('fs');
const http = require('http');
const https = require('https');
const os = require('os');
const crypto = require('crypto');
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

function startSidecar() {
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
      startSidecar();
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
      if (h[ozel]) {
        h[gercek] = gercek === 'Cookie' && h.Cookie ? `${h.Cookie}; ${h[ozel]}` : h[ozel];
        delete h[ozel];
      }
    }
    cb({ requestHeaders: h });
  });
  return netOturumu;
}

ipcMain.handle('cinepulse:net-fetch', async (_e, url, opts = {}) => {
  try {
    if (!url || !/^https?:\/\//i.test(url)) return { ok: false, status: 0, error: 'bad-url' };
    const headers = { 'User-Agent': REAL_UA };
    for (const [k, v] of Object.entries(opts.headers || {})) {
      const kucuk = k.toLowerCase();
      if (kucuk === 'referer') headers['X-CP-Referer'] = String(v);
      else if (kucuk === 'cookie') headers['X-CP-Cookie'] = String(v);
      else if (kucuk === 'origin') headers['X-CP-Origin'] = String(v);
      else if (!['host', 'content-length', 'connection'].includes(kucuk)) headers[k] = String(v);
    }
    const ctrl = new AbortController();
    const zaman = setTimeout(() => ctrl.abort(), Math.max(3000, Math.min(20000, opts.timeoutMs || 12000)));
    try {
      const r = await netSession().fetch(url, {
        method: opts.method || 'GET',
        headers,
        body: typeof opts.body === 'string' ? opts.body : undefined,
        signal: ctrl.signal,
      });
      const text = await r.text();
      return { ok: r.ok, status: r.status, url: r.url, contentType: r.headers.get('content-type') || '', text };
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

/* ---- Genel Ag Yakalama Cozucusu (sniffStream) ---- */
const SNIFF_AD_TRACKER_RE = /(?:^|[./_-])(doubleclick\.net|googlesyndication\.com|google-analytics\.com|googletagmanager\.com|yandex\.ru|histats\.com|popads\.net|popcash\.net|exoclick\.com|juicyads\.com|propellerads\.com|adsterra\.com|trafficjunky\.net|adnxs\.com|taboola\.com|outbrain\.com|wargamings\.net|recaptcha|gstatic\.com\/recaptcha|videosample|preroll)(?:[/?#.]|$)|\/ads?\//i;
const SNIFF_MEDIA_RE = /(?:\.(m3u8|mpd|mp4|m4s)(?:[?#].*)?$|\/(?:master\.txt|txt\/master|playlist\.txt)(?:[?#].*)?$)/i;
const sniffWins = new Set();
const sniffHandlers = new Map(); // webContentsId -> { onRequestHeaders, referer, extraHeaders }
let sniffHooksInstalled = false;

function isSniffMediaUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  if (!/^https?:\/\//i.test(rawUrl)) return false;
  if (SNIFF_AD_TRACKER_RE.test(rawUrl)) return false;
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
    if (!sniffHandlers.has(details.webContentsId)) return cb({});
    const u = String(details.url || '');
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
    try {
      if (isSniffMediaUrl(details.url)) {
        entry.onMatch(details.url, reqHeaders);
      }
    } catch (_) {}
    cb({ requestHeaders: reqHeaders });
  });
}

async function sniffStream(targetUrl, opts = {}) {
  if (!targetUrl || !/^https?:\/\//i.test(targetUrl)) {
    return { ok: false, error: 'bad-url' };
  }
  const timeoutMs = Math.max(4000, Math.min(35000, Number(opts.timeoutMs || opts.timeout) || 15000));
  const referer = String(opts.referer || '');
  const userAgent = String(opts.userAgent || REAL_UA);
  const extraHeaders = (opts.headers && typeof opts.headers === 'object') ? opts.headers : null;

  return new Promise((resolve) => {
    let settled = false;
    let timer = null;
    let nudgeTimer = null;
    let win = null;
    let wcId = null;

    const cleanup = () => {
      if (timer) { clearTimeout(timer); timer = null; }
      if (nudgeTimer) { clearTimeout(nudgeTimer); nudgeTimer = null; }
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

      sniffHandlers.set(wcId, {
        referer,
        extraHeaders,
        onMatch: async (matchedUrl, reqHeaders) => {
          if (settled) return;
          const headers = {};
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
          finish({
            ok: true,
            streamUrl: matchedUrl,
            format: detectSniffFormat(matchedUrl),
            headers,
            embedUrl: targetUrl
          });
        }
      });

      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.on('closed', () => finish({ ok: false, error: 'sniff-closed' }));
      win.webContents.on('render-process-gone', () => finish({ ok: false, error: 'sniff-renderer-gone' }));
      win.webContents.on('did-finish-load', () => {
        if (settled || !win || win.isDestroyed()) return;
        nudgeTimer = setTimeout(() => {
          if (settled || !win || win.isDestroyed()) return;
          win.webContents.executeJavaScript(
            `(function(){try{var s=document.querySelectorAll('.vjs-big-play-button,.plyr__control--overlaid,.play-btn,.play-button,#play,#playBtn,[aria-label*="Play" i],[aria-label*="Oynat" i]');for(var i=0;i<s.length&&i<3;i++){s[i].click();}}catch(_){}})()`,
            true
          ).catch(() => {});
        }, 900);
      });

      timer = setTimeout(() => finish({ ok: false, error: 'sniff-timeout' }), timeoutMs);

      const loadOpts = {};
      if (referer) loadOpts.httpReferrer = referer;
      if (userAgent) loadOpts.userAgent = userAgent;
      win.loadURL(targetUrl, loadOpts).catch(() => {
        // loadURL may reject if window was already destroyed on early match
        if (!settled) finish({ ok: false, error: 'sniff-load-failed' });
      });
    } catch (err) {
      finish({ ok: false, error: String((err && err.message) || err).slice(0, 200) });
    }
  });
}

ipcMain.handle('cinepulse:sniff-stream', async (_e, url, opts) => {
  try {
    return await sniffStream(url, opts || {});
  } catch (err) {
    return { ok: false, error: String((err && err.message) || err).slice(0, 200) };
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
  startSidecar();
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
  if (!(await sidecarAlive())) startSidecar();
  let up = await waitForSidecar();
  if (!up) {
    // Otomatik onarim: zombie temizle + bir kez daha dene, kullaniciya sorma.
    logSidecar('sidecar ilk denemede ayaga kalkmadi, otomatik temizlik deneniyor');
    try { if (sidecarProc) { sidecarProc.kill(); sidecarProc = null; } } catch (_) { }
    startSidecar();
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
  try {
    if (sidecarLogFd) fs.closeSync(sidecarLogFd);
  } catch (_) { }
});
