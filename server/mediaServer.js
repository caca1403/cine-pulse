import dns from 'dns';
import https from 'https';
import crypto from 'crypto';
try { dns.setDefaultResultOrder('ipv4first'); } catch (_) {}
import { resolveCanliChannel } from '../api/_canlitv.js';
/**
 * CinePulse Autonomous Media Server
 * Converts torrents into direct HTTP video streams via WebTorrent.
 * Also provides a proxy endpoint for external streaming APIs.
 *
 * Endpoints:
 *   GET /torrent/:infoHash   → Streams the largest video file from the torrent
 *   GET /torrent-check/:hash → Check torrent download status
 *   GET /api/list            → Lists local videos in media_storage
 *   GET /stream/:filename    → Streams local files with Range support
 *   GET /health              → Health check
 */

import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { Readable, PassThrough } from 'stream';
import { fileURLToPath } from 'url';
import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import { createRequire } from 'module';
import { fetchLiveSourceChannels, fetchAllLiveSources, listLiveSources, isLiveSourceId } from '../api/_liveSources.js';
import { traktTokenKopru } from '../api/_traktToken.js';
import { xtreamPanelsFromEnv } from '../api/_xtreamPanels.js';
import { ariaKeyPayload } from '../api/_ariaKey.js';
import { saglayiciRotaCoz, saglayiciBasliklari, saglayiciIstekDene } from './saglayiciKopru.js';

let resolveWebteizleStreams = async () => {
  throw new Error('Webteizle resolver is not included in this desktop build');
};
let isSzdEpisodePath = () => false;
let injectSzdPlayerFrame = (html) => html;
try {
  const [webteizle, playerFrame] = await Promise.all([
    import('./webteizleExtractor.js'),
    import('./playerFrameInject.js')
  ]);
  resolveWebteizleStreams = webteizle.resolveWebteizleStreams;
  isSzdEpisodePath = playerFrame.isSzdEpisodePath;
  injectSzdPlayerFrame = playerFrame.injectSzdPlayerFrame;
} catch (error) {
  if (
    error?.code !== 'ERR_MODULE_NOT_FOUND' ||
    !/webteizleExtractor\.js|playerFrameInject\.js/.test(error.message || '')
  ) {
    throw error;
  }
  console.error(`[MediaServer] optional resolver modules unavailable: ${error.message}`);
}

const execFileAsync = promisify(execFile);

// Windows'ta `python3` genelde yoktur (`python` vardir). EXE sidecar PYTHON_BIN
// env'iyle gelir; yoksa platforma gore varsayilan secilir.
const PYTHON_BIN =
  process.env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3');

async function fetchTextSafe(url, headers = {}) {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(5000) });
    if (res.ok) return await res.text();
  } catch (_) {}
  try {
    const args = ['-s', '-L', '-4', '--connect-timeout', '4', '--max-time', '8', '--tlsv1.2'];
    if (headers['User-Agent']) args.push('-A', headers['User-Agent']);
    if (headers['Referer']) args.push('-e', headers['Referer']);
    args.push(url);
    const { stdout } = await execFileAsync('curl', args, { timeout: 10000, maxBuffer: 5 * 1024 * 1024 });
    return stdout || '';
  } catch (_) {
    return '';
  }
}

// ffmpeg yolu: önce paketlenmiş ikili, yoksa sistem ffmpeg'i.
// NOT: @ffmpeg-installer/ffmpeg package.json dependencies arasında DEĞİL
// (66 MB'lik bir paket; DEB zaten 128 MB). Bu yüzden paketlenmiş sürümde
// ilk blok her zaman başarısız olur ve sisteme düşeriz — kurulum sihirbazı
// ffmpeg'i paket yöneticisiyle kuruyor. /api/mkv_stream ffmpeg yoksa 503
// döner, diğer uç noktalar etkilenmez.
let _ffmpegBin = null;
try {
  const require = createRequire(import.meta.url);
  _ffmpegBin = require('@ffmpeg-installer/ffmpeg').path;
} catch (_) {}
if (!_ffmpegBin) {
  try {
    const { execFileSync } = await import('child_process');
    const cmd = process.platform === 'win32' ? 'where' : 'which';
    const found = execFileSync(cmd, ['ffmpeg'], { timeout: 4000 })
      .toString()
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean) || '';
    // which/where bulunamadıysa '' döner; boş yol _ffmpegBin'i "bulundu" saymasın.
    _ffmpegBin = found || null;
  } catch (_) {
    _ffmpegBin = null;
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Yerel .env ve masaüstü kalıcı mağazasındaki env sırlarını (ör. TRAKT_CLIENT_SECRET)
// yalnızca process.env'de eksikse yükler; hiçbir sırrı loglamaz.
function loadLocalEnvAndStore() {
  const applyIfUnset = (key, value) => {
    const k = String(key || '').trim();
    const v = String(value || '').trim();
    if (!k || !v) return;
    if (!String(process.env[k] || '').trim()) process.env[k] = v;
  };
  const envCandidates = [
    path.join(__dirname, '..', '.env'),
    path.join(process.cwd(), '.env'),
    process.env.CINEPULSE_USER_DATA ? path.join(process.env.CINEPULSE_USER_DATA, '.env') : '',
    process.env.CINEPULSE_MEDIA_DIR ? path.join(process.env.CINEPULSE_MEDIA_DIR, '.env') : '',
  ].filter(Boolean);
  for (const envPath of [...new Set(envCandidates)]) {
    try {
      if (!fs.existsSync(envPath)) continue;
      const raw = fs.readFileSync(envPath, 'utf8');
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eq = trimmed.indexOf('=');
        if (eq <= 0) continue;
        const key = trimmed.slice(0, eq).trim();
        let val = trimmed.slice(eq + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        applyIfUnset(key, val);
      }
    } catch (_) {}
  }
  const storeCandidates = [
    process.env.CINEPULSE_USER_DATA ? path.join(process.env.CINEPULSE_USER_DATA, 'cinepulse-store.json') : '',
    process.env.CINEPULSE_MEDIA_DIR ? path.join(path.dirname(process.env.CINEPULSE_MEDIA_DIR), 'cinepulse-store.json') : '',
  ].filter(Boolean);
  for (const storePath of [...new Set(storeCandidates)]) {
    try {
      if (!fs.existsSync(storePath)) continue;
      const storeJson = JSON.parse(fs.readFileSync(storePath, 'utf8') || '{}');
      applyIfUnset('TRAKT_CLIENT_SECRET', storeJson?.traktClientSecret);
      applyIfUnset('TRAKT_CLIENT_ID', storeJson?.traktClientId);
    } catch (_) {}
  }
}
loadLocalEnvAndStore();

const _dohCache = new Map();
const _cfCookieJar = new Map();
const CF_COOKIE_TTL_MS = 25 * 60 * 1000;

function isPrivateIpv4(ip) {
  const m = String(ip || '').trim().match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return true;
  const [a, b] = [Number(m[1]), Number(m[2])];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a >= 224) return true;
  return false;
}

async function dohCoz(hostname) {
  const host = String(hostname || '').trim().toLowerCase();
  if (!host || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return '';
  const cached = _dohCache.get(host);
  if (cached && Date.now() - cached.zaman < 600000) return cached.ip;
  for (const tpl of [
    `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(host)}&type=A`,
    `https://dns.google/resolve?name=${encodeURIComponent(host)}&type=A`
  ]) {
    try {
      const r = await fetch(tpl, { headers: { Accept: 'application/dns-json' }, signal: AbortSignal.timeout(5000) });
      if (!r.ok) continue;
      const j = await r.json().catch(() => null);
      const kayit = (j && Array.isArray(j.Answer) ? j.Answer : []).find((a) => a.type === 1 && a.data && !isPrivateIpv4(a.data));
      if (kayit) {
        _dohCache.set(host, { ip: kayit.data, zaman: Date.now() });
        if (_dohCache.size > 200) _dohCache.delete(_dohCache.keys().next().value);
        return kayit.data;
      }
    } catch (_) {}
  }
  return '';
}

function jarCookieAl(urlStr) {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    const rec = _cfCookieJar.get(host);
    if (!rec) return '';
    if (Date.now() - rec.ts > CF_COOKIE_TTL_MS) {
      _cfCookieJar.delete(host);
      return '';
    }
    return rec.cookie || '';
  } catch (_) { return ''; }
}

function jarCookieKaydet(urlStr, cookieHeader) {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    const val = String(cookieHeader || '').trim();
    if (!host || !val) return;
    _cfCookieJar.set(host, { cookie: val, ts: Date.now() });
    if (_cfCookieJar.size > 150) _cfCookieJar.delete(_cfCookieJar.keys().next().value);
  } catch (_) {}
}

function jarSetCookieYakala(urlStr, headers) {
  try {
    const setCookies = typeof headers?.getSetCookie === 'function'
      ? headers.getSetCookie()
      : (headers?.get?.('set-cookie') ? [headers.get('set-cookie')] : []);
    const cfPairs = [];
    for (const raw of setCookies) {
      const pair = String(raw || '').split(';')[0].trim();
      if (/^cf_clearance=/i.test(pair) || /^__cf_bm=/i.test(pair)) cfPairs.push(pair);
    }
    if (cfPairs.length) jarCookieKaydet(urlStr, cfPairs.join('; '));
  } catch (_) {}
}

function sniResponseOlustur(status, rawHeaders, bodyBuf) {
  const hdrs = new Headers();
  for (const [k, v] of Object.entries(rawHeaders || {})) {
    if (Array.isArray(v)) {
      for (const item of v) if (item != null) hdrs.append(k, String(item));
    } else if (v != null) {
      hdrs.set(k, String(v));
    }
  }
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: hdrs,
    arrayBuffer: async () => bodyBuf.buffer.slice(bodyBuf.byteOffset, bodyBuf.byteOffset + bodyBuf.byteLength),
    text: async () => bodyBuf.toString('utf8'),
  };
}

const sniHttpsAgent = new https.Agent({
  keepAlive: true,
  maxSockets: 64,
  keepAliveMsecs: 15000,
});

async function sniHttpsFetch(url, secenek = {}, timeoutMs = 10000, ip = '') {
  const u = new URL(url);
  if (u.protocol !== 'https:') throw new Error('sni-yalniz-https');
  const hedefIp = ip || await dohCoz(u.hostname);
  if (!hedefIp || isPrivateIpv4(hedefIp)) throw new Error('doh-cozulemedi');
  return new Promise((resolve, reject) => {
    const req = https.request({
      host: hedefIp,
      port: u.port ? Number(u.port) : 443,
      path: `${u.pathname}${u.search}`,
      method: secenek.method || 'GET',
      servername: u.hostname,
      agent: sniHttpsAgent,
      headers: { ...(secenek.headers || {}), Host: u.host },
      timeout: timeoutMs,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(sniResponseOlustur(res.statusCode || 502, res.headers, Buffer.concat(chunks))));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('sni-timeout')));
    req.on('error', reject);
    if (secenek.body) req.write(secenek.body);
    req.end();
  });
}

async function curlFallbackFetch(url, secenek = {}, timeoutMs = 10000, resolveIp = '') {
  const u = new URL(url);
  const method = String(secenek.method || 'GET').toUpperCase();
  const maxSec = Math.max(4, Math.ceil(timeoutMs / 1000));
  const args = ['-sS', '-L', '-4', '--connect-timeout', '5', '--max-time', String(maxSec), '--tlsv1.2', '--compressed', '-i'];
  if (method === 'HEAD') args.push('-I');
  else if (method !== 'GET') args.push('-X', method);
  if (resolveIp && !isPrivateIpv4(resolveIp)) {
    const port = u.port || (u.protocol === 'https:' ? '443' : '80');
    args.push('--resolve', `${u.hostname}:${port}:${resolveIp}`);
  }
  const hdrs = secenek.headers || {};
  for (const [k, v] of Object.entries(hdrs)) {
    const low = k.toLowerCase();
    if (low === 'host' || low === 'content-length' || low === 'connection' || low === 'accept-encoding') continue;
    args.push('-H', `${k}: ${v}`);
  }
  if (secenek.body && method !== 'GET' && method !== 'HEAD') {
    args.push('--data-binary', typeof secenek.body === 'string' ? secenek.body : Buffer.from(secenek.body).toString('utf8'));
  }
  args.push(url);
  const { stdout } = await execFileAsync('curl', args, { timeout: timeoutMs + 2000, encoding: 'buffer', maxBuffer: 12 * 1024 * 1024 });
  const raw = Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout || '');
  // Split final HTTP response headers from body (handle 3xx redirect header blocks)
  let offset = 0;
  let finalStatus = 200;
  let finalHeaders = {};
  let bodyStart = 0;
  while (offset < raw.length) {
    let sep = raw.indexOf('\r\n\r\n', offset);
    let sepLen = 4;
    if (sep < 0) { sep = raw.indexOf('\n\n', offset); sepLen = 2; }
    if (sep < 0) break;
    const headStr = raw.subarray(offset, sep).toString('latin1');
    if (!/^HTTP\/\d/i.test(headStr)) break;
    const lines = headStr.split(/\r?\n/);
    const statusMatch = lines[0].match(/^HTTP\/\S+\s+(\d{3})/);
    finalStatus = statusMatch ? Number(statusMatch[1]) : 200;
    const parsedH = {};
    for (let i = 1; i < lines.length; i++) {
      const idx = lines[i].indexOf(':');
      if (idx > 0) parsedH[lines[i].slice(0, idx).trim()] = lines[i].slice(idx + 1).trim();
    }
    finalHeaders = parsedH;
    bodyStart = sep + sepLen;
    if (finalStatus >= 300 && finalStatus < 400 && raw.subarray(bodyStart, bodyStart + 5).toString('latin1').startsWith('HTTP/')) {
      offset = bodyStart;
      continue;
    }
    break;
  }
  const bodyBuf = raw.subarray(bodyStart);
  return sniResponseOlustur(finalStatus, finalHeaders, bodyBuf);
}

/* Geçici ağ hatalarında yeniden deneyen fetch (+ DoH/SNI + curl TLS yedeği). */
async function dayanikliFetch(url, secenek = {}, ayar = {}) {
  const deneme = Math.max(1, ayar.deneme || 3);
  const timeoutMs = ayar.timeoutMs || 12000;
  let sonHata;
  for (let i = 0; i < deneme; i++) {
    try {
      const kontrol = new AbortController();
      const zaman = setTimeout(() => kontrol.abort(), timeoutMs);
      let disAbort = null;
      if (secenek.signal) {
        if (secenek.signal.aborted) kontrol.abort();
        else {
          disAbort = () => kontrol.abort();
          secenek.signal.addEventListener('abort', disAbort, { once: true });
        }
      }
      try {
        const res = await fetch(url, { ...secenek, signal: kontrol.signal });
        if (ayar.curlFallback && (res.status === 403 || res.status === 503)) {
          const ct = String(res.headers.get('content-type') || '').toLowerCase();
          if (ct.includes('text/html')) {
            const buf = Buffer.from(await res.arrayBuffer());
            const low = buf.subarray(0, 4096).toString('utf8').toLowerCase();
            if (low.includes('just a moment') || low.includes('challenge-platform') || low.includes('cf-chl')) {
              try {
                const curlRes = await curlFallbackFetch(url, secenek, timeoutMs);
                if (curlRes && curlRes.status < 400) return curlRes;
              } catch (_) {}
            }
            return sniResponseOlustur(res.status, Object.fromEntries(res.headers.entries()), buf);
          }
        }
        return res;
      } finally {
        clearTimeout(zaman);
        if (secenek.signal && disAbort) {
          try { secenek.signal.removeEventListener('abort', disAbort); } catch (_) {}
        }
      }
    } catch (hata) {
      sonHata = hata;
      const kod = hata?.cause?.code || hata?.code || '';
      if (ayar.dohFallback && (kod === 'ENOTFOUND' || kod === 'EAI_AGAIN' || /getaddrinfo/i.test(String(hata?.message || '')))) {
        try {
          const host = new URL(url).hostname;
          const ip = await dohCoz(host);
          if (ip) {
            try { return await sniHttpsFetch(url, secenek, timeoutMs, ip); } catch (_) {}
            if (ayar.curlFallback) {
              try { return await curlFallbackFetch(url, secenek, timeoutMs, ip); } catch (_) {}
            }
          }
        } catch (_) {}
      }
      const gecici = ['ECONNRESET', 'ECONNREFUSED', 'EAI_AGAIN', 'ETIMEDOUT', 'EPIPE', 'UND_ERR_SOCKET', 'ABORT_ERR'].includes(kod)
        || /fetch failed|socket hang up|network/i.test(String(hata?.message || ''));
      if (!gecici || i === deneme - 1) {
        if (ayar.curlFallback) {
          try { return await curlFallbackFetch(url, secenek, timeoutMs); } catch (_) {}
        }
        throw hata;
      }
      await new Promise((r) => setTimeout(r, 120 * (i + 1)));
    }
  }
  throw sonHata;
}

async function fetchViaChromiumBridge(fetchUrl, method, upstreamHeaders, timeoutMs) {
  const bridgeUrl = String(process.env.CINEPULSE_CHROMIUM_BRIDGE_URL || '').trim().replace(/\/+$/, '');
  const token = String(process.env.CINEPULSE_CHROMIUM_BRIDGE_TOKEN || '').trim();
  if (!bridgeUrl || !token) return null;
  const target = `${bridgeUrl}/chromium-fetch?url=${encodeURIComponent(fetchUrl)}`;
  return await fetch(target, {
    method: method === 'HEAD' ? 'HEAD' : 'GET',
    headers: {
      'x-cp-bridge-token': token,
      'x-cp-upstream-headers': JSON.stringify(upstreamHeaders || {})
    },
    signal: AbortSignal.timeout(timeoutMs)
  });
}

/** Açılışta TMDB bağlantılarını ısıtır: ilk köprü isteği 15+ sn beklemesin. */
async function baglantilariIsit() {
  const hedefler = [
    'https://api.themoviedb.org/3/configuration?api_key=4e44d9029b1270a757cddc766a1bcb63',
    'https://image.tmdb.org/t/p/w92/6pObznbCoxVpY1lPQwJxETd7Phe.png'
  ];
  for (const h of hedefler) {
    try { await dayanikliFetch(h, {}, { deneme: 3, timeoutMs: 12000 }); } catch (_) {}
  }
  console.log('🔥 Baglanti isindi');
}

const configuredPort = Number(process.env.CINEPULSE_PORT);
const PORT = Number.isInteger(configuredPort) && configuredPort >= 0 && configuredPort <= 65535
  ? configuredPort
  : 4000;
const GATEWAY_TOKEN = String(process.env.CINEPULSE_GATEWAY_TOKEN || '');
const dramaPageCache = new Map();
const dramalarPageCache = new Map();
const dramalarPageRequests = new Map();

function isAuthorizedGatewayRequest(reqUrl, req) {
  if (!GATEWAY_TOKEN) return true;
  const provided = String(reqUrl.searchParams.get('__cp_token') || req.headers['x-cinepulse-token'] || '');
  const expectedBuffer = Buffer.from(GATEWAY_TOKEN);
  const providedBuffer = Buffer.from(provided);
  return expectedBuffer.length === providedBuffer.length &&
    crypto.timingSafeEqual(expectedBuffer, providedBuffer);
}

function gatewayTokenQuery() {
  return GATEWAY_TOKEN ? `&__cp_token=${encodeURIComponent(GATEWAY_TOKEN)}` : '';
}

// ---- Yazılabilir medya dizini (DEB kalıcı düzeltme) --------------------
// Paketlenmiş sürümde yanındaki media_storage/ düz `path.join(__dirname,..)`
// ile çözülüyordu. DEB kurulumu /opt/CinePulse altına root'a ait gelir ve
// AppImage de squashfs'e RO bağlanır → normal kullanıcı mkdir ile EACCES
// alıyor, sidecar ölüyor, uygulama "CinePulse Servis Başlatılamadı" diye
// kalıcı uyarı veriyordu. Electron main artık CINEPULSE_MEDIA_DIR ile
// kullanıcı yazılabilir dizini (userData) gönderiyor; sırayla:
//   1) env (Electron) → 2) bundle yanı (geliştirme/taşınabilir) →
//   3) XDG_DATA_HOME → 4) geçici dizin.
// HİBİR ADIM CRASH ETMEMELİ: sidecar ölürse uygulamanın tamamı düşüyor.
function resolveMediaDir() {
  const candidates = [];
  const fromEnv = String(process.env.CINEPULSE_MEDIA_DIR || '').trim();
  if (fromEnv) candidates.push(fromEnv);
  candidates.push(path.join(__dirname, '..', 'media_storage'));
  try {
    const base = process.env.XDG_DATA_HOME || path.join(os.homedir() || '.', '.local', 'share');
    candidates.push(path.join(base, 'CinePulse', 'media_storage'));
  } catch (_) {}
  try {
    candidates.push(path.join(os.tmpdir(), 'cinepulse-media'));
  } catch (_) {}
  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      return dir;
    } catch (_) {}
  }
  return os.tmpdir();
}

const MEDIA_DIR = resolveMediaDir();
const requestBuckets = new Map();

function isSafePublicUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl));
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (!['http:', 'https:'].includes(parsed.protocol)) return false;
    if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) return false;
    if (host.includes('moolightlabel') || host.includes('moonlightlabel') || host.includes('vidsrc.in') || host.includes('adsterra') || host.includes('popads') || host.includes('cricketpivot') || host.includes('bohemo') || host.includes('newsboydurance')) return false;
    if (host === 'metadata.google.internal' || host === '169.254.169.254') return false;
    const ipv4 = host.split('.').map(Number);
    if (ipv4.length === 4 && ipv4.every(value => Number.isInteger(value) && value >= 0 && value <= 255)) {
      if (ipv4[0] === 0 || ipv4[0] === 10 || ipv4[0] === 127
        || (ipv4[0] === 169 && ipv4[1] === 254)
        || (ipv4[0] === 172 && ipv4[1] >= 16 && ipv4[1] <= 31)
        || (ipv4[0] === 192 && ipv4[1] === 168)
        || (ipv4[0] === 100 && ipv4[1] >= 64 && ipv4[1] <= 127)) return false;
    }
    if (host === '::1' || host === '::' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('fe80:')) return false;
    return true;
  } catch (_) {
    return false;
  }
}

/** Sağlayıcı köprüsü için istek gövdesini (küçük API POST'ları) toplar. */
function saglayiciGovdesiniOku(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve) => {
    const parcalar = [];
    let boyut = 0;
    req.on('data', (parca) => {
      boyut += parca.length;
      if (boyut <= limit) parcalar.push(parca);
    });
    req.on('end', () => resolve(Buffer.concat(parcalar)));
    req.on('error', () => resolve(Buffer.alloc(0)));
  });
}

function exceedsRateLimit(req, limit = 1200) {
  const ip = req.socket?.remoteAddress || 'local';
  const now = Date.now();
  const current = requestBuckets.get(ip);
  if (!current || current.resetAt <= now) {
    requestBuckets.set(ip, { count: 1, resetAt: now + 60_000 });
    return false;
  }
  current.count += 1;
  return current.count > limit;
}

// MEDIA_DIR resolveMediaDir() icinde zaten olusturulup yazilabilirligi
// dogrulandi; buradaki mkdir patlarsa servis cokmus olurdu.

const MIME_TYPES = {
  '.mp4': 'video/mp4',
  '.mkv': 'video/x-matroska',
  '.webm': 'video/webm',
  '.avi': 'video/x-msvideo',
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.ts': 'video/mp2t',
  '.vtt': 'text/vtt',
  '.srt': 'text/plain',
  '.json': 'application/json'
};

// ============ WebTorrent Streaming Engine ============

let WebTorrent = null;
let wtClient = null;

async function getWTClient() {
  if (wtClient) return wtClient;
  try {
    let WebTorrentClass = null;

    // Try ESM import first (webtorrent v3+)
    try {
      const mod = await import('webtorrent');
      WebTorrentClass = mod.default || mod;
    } catch (esmErr) {
      console.warn('[MediaServer] ESM import failed, trying CJS require:', esmErr.message);
      // Fallback to CJS require (webtorrent v1.x)
      try {
        const { createRequire } = await import('module');
        const require = createRequire(import.meta.url);
        WebTorrentClass = require('webtorrent');
      } catch (cjsErr) {
        console.error('[MediaServer] CJS require also failed:', cjsErr.message);
        return null;
      }
    }

    if (!WebTorrentClass) return null;

    WebTorrent = WebTorrentClass;
    wtClient = new WebTorrent({
      maxConns: 250,        // More peer connections = faster metadata
      dht: {
        bootstrap: [
          'router.bittorrent.com:6881',
          'dht.transmissionbt.com:6881',
          'router.utorrent.com:6881'
        ]
      },
      utp: true,
      lsd: true,
      tracker: {
        announce: [
          'wss://tracker.openwebtorrent.com',
          'wss://tracker.btorrent.xyz',
          'http://tracker.opentrackr.org:1337/announce'
        ]
      }
    });

    wtClient.on('error', (err) => {
      console.error('[WebTorrent] Client error:', err.message);
    });

    console.log('[MediaServer] WebTorrent engine initialized successfully');
    return wtClient;
  } catch (err) {
    console.error('[MediaServer] WebTorrent load failed:', err.message);
    return null;
  }
}

// Pre-initialize WebTorrent on startup
getWTClient().catch(() => {});

// Active torrent cache: infoHash -> { torrent, lastAccess }
const torrentCache = new Map();
const pendingTorrents = new Map();
const torrentErrors = new Map(); // infoHash -> { error, ts }
const torrentMeta = new Map(); // infoHash -> { startedAt }
const TORRENT_TIMEOUT_MS = 30 * 60 * 1000;
const TORRENT_PEERS_STALL_MS = 14_000;
const TORRENT_ERROR_TTL_MS = 25_000;

/* ── TORRENT ÖNBELLEK TAVANI (ölçüldü 2026-11-13) ─────────────────────────
   Masaüstü uygulamasında bir torrent hattı oynarken önbellek ~15 dakikada
   8.9 GB'a ulaşıp diski doldurdu (uygulama ENOSPC ile yazamaz hâle geliyor,
   kullanıcının diski de sessizce doluyor). Zaman tabanlı temizlik (30 dk
   boşta) yetmiyor: AKTİF akış önbelleği büyütmeye devam ediyor. Bu yüzden
   BOYUT TAVANI eklendi. Tavan aşılırsa en eski ÖLÜ torrentler parçalarıyla
   birlikte diskten silinir; son TORRENT_AKTIF_MS içinde erişilen akış korunur
   (izleyen kullanıcının tamponu bozulmaz). Tavan: CINEPULSE_TORRENT_CACHE_MB,
   varsayılan 6144 MB; hedef tavanın %80'i (histerezis — sürekli tetiklenmesin). */
const TORRENT_CACHE_TAVAN_BAYT = (() => {
  const mb = Number(process.env.CINEPULSE_TORRENT_CACHE_MB);
  return (Number.isFinite(mb) && mb > 0 ? mb : 6144) * 1024 * 1024;
})();
const TORRENT_AKTIF_MS = 5 * 60 * 1000;
const TORRENT_CACHE_DIZIN = path.join(MEDIA_DIR, 'torrent_cache');
let torrentTemizlikSuruyor = false;

/** Dizin boyutunu (bayt) ölçer; hata durumunda 0 döner (temizlik asla akışı bozmaz). */
function dizinBoyutu(dir) {
  let toplam = 0;
  try {
    const yigin = [dir];
    while (yigin.length) {
      const kok = yigin.pop();
      let girdiler;
      try { girdiler = fs.readdirSync(kok, { withFileTypes: true }); } catch (_) { continue; }
      for (const girdi of girdiler) {
        const tam = path.join(kok, girdi.name);
        try {
          if (girdi.isDirectory()) yigin.push(tam);
          else if (girdi.isFile()) toplam += fs.statSync(tam).size;
        } catch (_) { /* değişen dosya: atla */ }
      }
    }
  } catch (_) { return 0; }
  return toplam;
}

/** Bir torrent girdisinin disk yolu (parçalarıyla birlikte silmek için). */
function torrentDiskYolu(torrent) {
  try {
    if (torrent?.path) return torrent.path;
    const ilk = torrent?.files?.[0];
    if (ilk?.path) return path.dirname(ilk.path);
    const ad = torrent?.name;
    if (ad) return path.join(TORRENT_CACHE_DIZIN, ad);
  } catch (_) { /* yol çözülemedi */ }
  return '';
}

function diziniSil(yol) {
  if (!yol) return;
  const kok = path.resolve(TORRENT_CACHE_DIZIN);
  const hedef = path.resolve(yol);
  // GÜVENLİK: yalnız önbellek dizini içindeki yollar silinir.
  if (!hedef.startsWith(kok + path.sep) && hedef !== kok) return;
  try { fs.rmSync(hedef, { recursive: true, force: true }); } catch (_) {}
}

/** Tavan aşıldıysa en eski ölü torrentleri tahliye eder. Aktif akış korunur. */
function torrentOnbelleginiSinirla() {
  if (torrentTemizlikSuruyor) return;
  torrentTemizlikSuruyor = true;
  try {
    const boyut = dizinBoyutu(TORRENT_CACHE_DIZIN);
    if (boyut <= TORRENT_CACHE_TAVAN_BAYT) return;
    const hedef = Math.round(TORRENT_CACHE_TAVAN_BAYT * 0.8);
    const simdi = Date.now();
    console.log(`[MediaServer] Torrent önbelleği ${(boyut / 1073741824).toFixed(2)} GB > tavan ${(TORRENT_CACHE_TAVAN_BAYT / 1073741824).toFixed(2)} GB — tahliye başlıyor`);
    // En yeni erişilen = muhtemelen izlenen akış; onu koru.
    const enYeniHash = [...torrentCache.entries()]
      .sort((a, b) => (b[1].lastAccess || 0) - (a[1].lastAccess || 0))[0]?.[0] || '';
    const adaylar = [...torrentCache.entries()]
      .filter(([hash, entry]) => hash !== enYeniHash && (simdi - (entry.lastAccess || 0)) >= TORRENT_AKTIF_MS)
      .sort((a, b) => (a[1].lastAccess || 0) - (b[1].lastAccess || 0));
    let kalan = boyut;
    for (const [hash, entry] of adaylar) {
      if (kalan <= hedef) break;
      const yol = torrentDiskYolu(entry.torrent);
      try { entry.torrent?.destroy?.(); } catch (_) {}
      torrentCache.delete(hash);
      const tahmini = Math.max(0, Number(entry.torrent?.length) || 0);
      diziniSil(yol);
      kalan -= tahmini;
      console.log(`[MediaServer] Torrent tahliye edildi: ${hash.substring(0, 10)}… (${(tahmini / 1073741824).toFixed(2)} GB)`);
    }
    // Girdi boyutları eksikse kalanı dosya sistemi ölçümüyle doğrula.
    if (dizinBoyutu(TORRENT_CACHE_DIZIN) > TORRENT_CACHE_TAVAN_BAYT) {
      try {
        for (const girdi of fs.readdirSync(TORRENT_CACHE_DIZIN, { withFileTypes: true })) {
          if (!girdi.isDirectory()) continue;
          const tam = path.join(TORRENT_CACHE_DIZIN, girdi.name);
          const hashli = [...torrentCache.keys()].some(h => tam.includes(h));
          if (!hashli) diziniSil(tam);
        }
      } catch (_) {}
    }
  } catch (hata) {
    console.warn('[MediaServer] Torrent önbellek sınırlama hatası:', hata?.message || hata);
  } finally {
    torrentTemizlikSuruyor = false;
  }
}

process.on('unhandledRejection', (reason) => {
  console.warn('[MediaServer] Handled unhandled rejection:', reason?.message || reason);
});

setInterval(() => {
  const now = Date.now();
  for (const [hash, entry] of torrentCache) {
    if (now - entry.lastAccess > TORRENT_TIMEOUT_MS) {
      console.log(`[MediaServer] Cleaning up idle torrent: ${hash.substring(0, 10)}...`);
      const yol = torrentDiskYolu(entry.torrent);
      try { entry.torrent.destroy(); } catch (_) {}
      torrentCache.delete(hash);
      // Boşta kalan torrent'in parçaları da diskte kalmasın (disk şişmesi).
      diziniSil(yol);
    }
  }
  torrentOnbelleginiSinirla();
}, 5 * 60 * 1000);

function getLargestVideoFile(torrent, fileIdx = -1) {
  if (!torrent || !torrent.files || torrent.files.length === 0) return null;
  const videoExts = ['.mp4', '.mkv', '.avi', '.webm', '.m4v', '.mov'];
  if (Number.isInteger(fileIdx) && fileIdx >= 0 && fileIdx < torrent.files.length) {
    const explicit = torrent.files[fileIdx];
    if (explicit && videoExts.includes(path.extname(explicit.name).toLowerCase())) {
      return explicit;
    }
  }
  const videoFiles = torrent.files.filter(f => {
    const ext = path.extname(f.name).toLowerCase();
    return videoExts.includes(ext);
  });
  if (videoFiles.length === 0) return null;

  // Prefer web-native MP4 and WEBM first (plays natively in all browsers)
  const webNative = videoFiles.filter(f => ['.mp4', '.webm', '.m4v'].includes(path.extname(f.name).toLowerCase()));
  if (webNative.length > 0) {
    webNative.sort((a, b) => b.length - a.length);
    return webNative[0];
  }

  videoFiles.sort((a, b) => b.length - a.length);
  return videoFiles[0];
}

function isWebPlayableTorrentFile(fileName = '') {
  const s = String(fileName || '');
  return /\.(mp4|m4v|webm|mov)$/i.test(s) && !/(?:^|[._\-\s])(?:h\.?265|hevc|x265|dvh1|hev1)(?:$|[._\-\s])/i.test(s);
}

async function getTorrentVideoFile(infoHashOrMagnet, fileIdx = -1) {
  const client = await getWTClient();
  if (!client) throw new Error('WebTorrent not available');

  const infoHash = infoHashOrMagnet.startsWith('magnet:')
    ? infoHashOrMagnet.match(/btih:([a-fA-F0-9]+)/)?.[1]?.toLowerCase()
    : infoHashOrMagnet.toLowerCase();

  if (!infoHash) throw new Error('Invalid infoHash');

  const errRec = torrentErrors.get(infoHash);
  if (errRec && Date.now() - errRec.ts < TORRENT_ERROR_TTL_MS) {
    throw new Error(errRec.error);
  }
  if (errRec) torrentErrors.delete(infoHash);

  // Check ready cache
  if (torrentCache.has(infoHash)) {
    const entry = torrentCache.get(infoHash);
    entry.lastAccess = Date.now();
    const videoFile = getLargestVideoFile(entry.torrent, fileIdx);
    if (videoFile) {
      entry.torrent.files.forEach(f => f.deselect());
      videoFile.select();
      return { torrent: entry.torrent, file: videoFile };
    }
  }

  // Deduplicate concurrent requests for the same torrent
  if (pendingTorrents.has(infoHash)) {
    return pendingTorrents.get(infoHash);
  }

  // Check if client already has this torrent
  const existing = client.get(infoHash);
  if (existing) {
    if (existing.files && existing.files.length > 0) {
      torrentCache.set(infoHash, { torrent: existing, lastAccess: Date.now() });
      const videoFile = getLargestVideoFile(existing, fileIdx);
      if (videoFile) {
        existing.files.forEach(f => f.deselect());
        videoFile.select();
        return { torrent: existing, file: videoFile };
      }
    }
    // Existing torrent whose metadata hasn't loaded yet - wait for it
    const existingPromise = new Promise((resolve, reject) => {
      const startedAt = torrentMeta.get(infoHash)?.startedAt || Date.now();
      torrentMeta.set(infoHash, { startedAt });
      let done = false;
      const failWith = (msg) => {
        if (done) return;
        done = true;
        clearTimeout(timeout);
        clearInterval(stallWatch);
        torrentErrors.set(infoHash, { error: msg, ts: Date.now() });
        try {
          if (existing && (!existing.files || existing.files.length === 0)) existing.destroy();
        } catch (_) {}
        reject(new Error(msg));
      };
      const stallWatch = setInterval(() => {
        if (done) return;
        const elapsed = Date.now() - startedAt;
        const peers = existing?.numPeers || 0;
        if (elapsed >= TORRENT_PEERS_STALL_MS && peers <= 1 && (!existing.files || existing.files.length === 0)) {
          failWith(`Torrent eşleri bulunamadığı için hata (${peers} peer, ${Math.round(elapsed / 1000)}s)`);
        }
      }, 2000);
      const timeout = setTimeout(() => {
        failWith('Torrent metadata timeout (45s) - no peers found');
      }, 45000);
      existing.once('metadata', () => {
        if (done) return;
        done = true;
        clearTimeout(timeout);
        clearInterval(stallWatch);
        torrentErrors.delete(infoHash);
        torrentCache.set(infoHash, { torrent: existing, lastAccess: Date.now() });
        const videoFile = getLargestVideoFile(existing, fileIdx);
        if (videoFile) {
          existing.files.forEach(f => f.deselect());
          videoFile.select();
          resolve({ torrent: existing, file: videoFile });
        } else {
          reject(new Error('No video file found in torrent'));
        }
      });
      existing.once('error', (err) => {
        failWith(err?.message || 'Torrent error');
      });
    });
    pendingTorrents.set(infoHash, existingPromise);
    existingPromise.catch(() => {}).finally(() => pendingTorrents.delete(infoHash));
    return existingPromise;
  }

  // Best public trackers for fast metadata resolution (WSS & HTTP first for speed)
  const trackers = [
    // === WSS TRACKERS (WebSocket - fast, reliable, bypasses ISP UDP filtering) ===
    'wss://tracker.openwebtorrent.com',
    'wss://tracker.btorrent.xyz',
    'wss://tracker.files.fm:7073/announce',
    'wss://spacetrackr.link:443/announce',
    'wss://tracker.fastcast.nz:443/announce',
    // === HTTP / HTTPS TRACKERS ===
    'http://tracker.opentrackr.org:1337/announce',
    'http://tracker.openbittorrent.com:80/announce',
    'http://open.acgnxtracker.com:80/announce',
    'http://bt.endpot.com:80/announce',
    'https://tracker.tamersunion.org:443/announce',
    'https://tracker.nanoha.org:443/announce',
    // === UDP TRACKERS (High capacity swarm) ===
    'udp://tracker.opentrackr.org:1337/announce',
    'udp://open.stealth.si:80/announce',
    'udp://tracker.openbittorrent.com:6969/announce',
    'udp://open.demonii.com:1337/announce',
    'udp://exodus.desync.com:6969/announce',
    'udp://tracker.torrent.eu.org:451/announce',
    'udp://tracker.moeking.me:6969/announce',
    'udp://explodie.org:6969/announce',
    'udp://tracker1.bt.moack.co.kr:80/announce',
    'udp://tracker.theoks.net:6969/announce',
    'udp://tracker.tiny-vps.com:6969/announce',
    'udp://tracker.auctor.tv:6969/announce',
    'udp://tracker.bittor.pw:1337/announce',
    'udp://retracker01-msk-virt.corbina.net:80/announce',
    'udp://tracker.dler.org:6969/announce',
    'udp://tracker.leechershaven.org:6969/announce',
    'udp://tracker2.dler.org:80/announce'
  ];

  const trQuery = trackers.map(t => '&tr=' + encodeURIComponent(t)).join('');
  const magnet = `magnet:?xt=urn:btih:${infoHash}${trQuery}`;

  const loadPromise = new Promise((resolve, reject) => {
    const startedAt = Date.now();
    torrentMeta.set(infoHash, { startedAt });
    let done = false;
    let stallWatch = null;
    const failWith = (msg) => {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      if (stallWatch) clearInterval(stallWatch);
      torrentErrors.set(infoHash, { error: msg, ts: Date.now() });
      try {
        const tor = client.get(infoHash);
        if (tor && (!tor.files || tor.files.length === 0)) tor.destroy();
      } catch (_) {}
      reject(new Error(msg));
    };

    // 45 second timeout for metadata (public torrents/DHT may take 15-35s)
    const timeout = setTimeout(() => {
      failWith('Torrent metadata timeout (45s) - no peers found');
    }, 45000);

    console.log(`[MediaServer] Adding torrent: ${infoHash.substring(0, 10)}... with ${trackers.length} trackers`);

    try {
      const tor = client.add(magnet, {
        path: path.join(MEDIA_DIR, 'torrent_cache'),
        announce: trackers,
        maxWebConns: 50,
        skipVerification: true
      }, (torrent) => {
        if (done) return;
        done = true;
        clearTimeout(timeout);
        if (stallWatch) clearInterval(stallWatch);
        torrentErrors.delete(infoHash);
        console.log(`[MediaServer] Torrent ready: ${torrent.name} (${torrent.files.length} files)`);

        torrentCache.set(infoHash, { torrent, lastAccess: Date.now() });
        // Yeni akış eklendi: önbellek tavanı aşıldıysa eski ölüleri hemen tahliye et.
        setTimeout(() => { try { torrentOnbelleginiSinirla(); } catch (_) {} }, 5000);

        const videoFile = getLargestVideoFile(torrent, fileIdx);
        if (!videoFile) {
          reject(new Error('No video file found in torrent'));
          return;
        }

        // Prioritize the video file, deselect others
        torrent.files.forEach(f => f.deselect());
        videoFile.select();

        console.log(`[MediaServer] Streaming: ${videoFile.name} (${(videoFile.length / 1024 / 1024).toFixed(1)} MB)`);
        resolve({ torrent, file: videoFile });
      });
      stallWatch = setInterval(() => {
        if (done) return;
        const elapsed = Date.now() - startedAt;
        const cur = client.get(infoHash) || tor;
        const peers = cur?.numPeers || 0;
        if (elapsed >= TORRENT_PEERS_STALL_MS && peers <= 1 && (!cur?.files || cur.files.length === 0)) {
          failWith(`Torrent eşleri bulunamadığı için hata (${peers} peer, ${Math.round(elapsed / 1000)}s)`);
        }
      }, 2000);
    } catch (addErr) {
      failWith('Failed to add torrent: ' + addErr.message);
    }
  });

  pendingTorrents.set(infoHash, loadPromise);
  loadPromise.catch(() => {}).finally(() => pendingTorrents.delete(infoHash));
  return loadPromise;
}

// ============ Dizisol IP-by-DoH yardımcısı ============
// Operatör DNS'i dizisol.com'u çözemeyince (ölçüldü: cihazda ERR_NAME_NOT_RESOLVED,
// node'da getaddrinfo ENOTFOUND) adresi DoH'dan al, TLS'i o IP'ye servername=gerçek
// ad ile kur — sertifika yine gerçek ada karşı doğrulanır (Node bunu sunucudaki SNI
// ile yapar). Yalnız GET JSON uçları için; m3u8/video akışı bu yoldan geçirilmez.
async function dzsTemizIp() {
  return dohCoz('dizisol.com');
}

function dzsIpGetir(pathWithQuery, basliklar) {
  return new Promise(async (resolve) => {
    try {
      const res = await sniHttpsFetch(`https://dizisol.com${pathWithQuery}`, { method: 'GET', headers: basliklar }, 9000);
      if (!res) return resolve(null);
      return resolve({ durum: res.status, govde: await res.text(), tip: res.headers.get('content-type') || 'application/json' });
    } catch (_) { resolve(null); }
  });
}

// ============ HTTP Server ============

const server = http.createServer(async (req, res) => {
  const requestOrigin = req.headers.origin || '*';
  res.setHeader('Access-Control-Allow-Origin', requestOrigin === 'null' ? '*' : requestOrigin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, PATCH, OPTIONS');
  // X-Requested-With: XMLHttpRequest, sinemacc/FirePlayer gibi AJAX uçlarının
  // JSON döndürmesi için şart; ön kontrolde izin verilmezse tarayıcı isteği
  // hiç göndermeden engelliyor.
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Authorization, X-Requested-With, X-Proxy-Referer');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');

  if (exceedsRateLimit(req)) {
    res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '60' });
    res.end(JSON.stringify({ error: 'Too many requests' }));
    return;
  }

  if (req.method === 'OPTIONS') {
    res.writeHead(200);
    res.end();
    return;
  }

  const reqUrl = new URL(req.url, `http://localhost:${PORT}`);
  if (reqUrl.pathname !== '/health' && !isAuthorizedGatewayRequest(reqUrl, req)) {
    res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Unauthorized local gateway request' }));
    return;
  }

  // ============ Trakt OAuth köprüsü (client_secret env'de) ==============
  if (reqUrl.pathname === '/trakt_token' || reqUrl.pathname === '/api/trakt_token') {
    let govde = {};
    try {
      const parcalar = [];
      for await (const c of req) parcalar.push(c);
      govde = JSON.parse(Buffer.concat(parcalar).toString('utf-8') || '{}');
    } catch (_) {}
    await traktTokenKopru(req, res, govde);
    return;
  }

  // ============ Xtream panel listesi (env'den; repoda düz metin yok) ====
  if (reqUrl.pathname === '/xtream_panels' || reqUrl.pathname === '/api/xtream_panels') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600'
    });
    res.end(JSON.stringify(xtreamPanelsFromEnv() || { host: '', panels: [] }));
    return;
  }

  // ============ Aria (Nightwing) Cf-Control anahtarı (env'de) ===========
  if (reqUrl.pathname === '/aria_key' || reqUrl.pathname === '/api/aria_key') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=3600'
    });
    res.end(JSON.stringify(ariaKeyPayload()));
    return;
  }

  // ============ Canli TV kaynaklari (Kral M3U / Turhan TV) ==============
  // Vercel'deki /api/live_sources'in aynisi. Masaustunde cozumleme kullanici-
  // nin kendi IP'siyle yapildigi icin Turk yayinlarindaki bolge kilidi ve
  // Cloudflare engeli (datacenter IP'lerine acik) tasmaz — bu yuzden yayin
  // adresleri de buradan cikarilip /api/hls_proxy uzerinden oynatilir.
  if (reqUrl.pathname === '/api/live_sources') {
    const src = String(reqUrl.searchParams.get('src') || 'all').toLowerCase();
    const wantAll = !src || src === 'all';
    if (!wantAll && !isLiveSourceId(src)) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Bilinmeyen kaynak', sources: listLiveSources() }));
      return;
    }
    try {
      const results = wantAll ? await fetchAllLiveSources() : [await fetchLiveSourceChannels(src)];
      const payload = {
        savedAt: Date.now(),
        sources: (results || []).map((r) => ({
          id: r.id,
          label: r.label,
          ok: r.ok !== false,
          count: r.count || (r.channels || []).length,
          error: r.error || '',
          channels: r.channels || []
        }))
      };
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=900, s-maxage=1800, stale-while-revalidate=86400'
      });
      res.end(JSON.stringify(payload));
    } catch (error) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: String((error && error.message) || error), sources: [] }));
    }
    return;
  }

  // ============ Host CF Cookie Jar Update ============
  if (reqUrl.pathname === '/api/cf_cookie' && req.method === 'POST') {
    try {
      const bodyStr = await new Promise((resolve) => {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', () => resolve(''));
      });
      const parsed = JSON.parse(bodyStr || '{}');
      if (parsed?.url && parsed?.cookie) jarCookieKaydet(String(parsed.url), String(parsed.cookie));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    } catch (_) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end('{"ok":false}');
    }
    return;
  }

  // ============ Health Check ============
  if (reqUrl.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'ok',
      webtorrent: !!wtClient,
      activeTorrents: torrentCache.size,
      // Disk sağlığı: kullanıcı/CI önbelleğin tavanı aşıp aşmadığını görebilsin.
      torrentCacheBytes: dizinBoyutu(TORRENT_CACHE_DIZIN),
      torrentCacheLimitBytes: TORRENT_CACHE_TAVAN_BAYT
    }));
    return;
  }

  // Packaged desktop counterpart to the Vite-only DramaDizilerim proxy.
  if (reqUrl.pathname === '/api/ddz' || reqUrl.pathname.startsWith('/api/ddz/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }
    const sourcePath = reqUrl.pathname.replace(/^\/api\/ddz/, '') || '/';
    const sourceQuery = new URLSearchParams(reqUrl.searchParams);
    sourceQuery.delete('__cp_token');
    const sourceQueryText = sourceQuery.toString();
    const sourceUrl = new URL('https://dramadizilerim1.com');
    sourceUrl.pathname = sourcePath.startsWith('/') ? sourcePath : `/${sourcePath}`;
    sourceUrl.search = sourceQueryText;
    const cached = dramaPageCache.get(sourceUrl.href);
    try {
      let result = cached && Date.now() - cached.savedAt < 120_000 ? cached : null;
      if (!result) {
        const upstream = await fetch(sourceUrl, {
          headers: {
            'User-Agent': req.headers['user-agent'] || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Referer': 'https://dramadizilerim1.com/',
            'Origin': 'https://dramadizilerim1.com',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
          },
          redirect: 'follow',
          signal: AbortSignal.timeout(12_000)
        });
        const body = Buffer.from(await upstream.arrayBuffer());
        result = {
          status: upstream.status,
          type: upstream.headers.get('content-type') || 'text/html; charset=utf-8',
          body,
          savedAt: Date.now()
        };
        if (upstream.ok) {
          dramaPageCache.set(sourceUrl.href, result);
          if (dramaPageCache.size > 120) dramaPageCache.delete(dramaPageCache.keys().next().value);
        }
      }
      res.writeHead(result.status, {
        'Content-Type': result.type,
        'Cache-Control': result.status >= 400 ? 'no-store' : 'private, max-age=60'
      });
      res.end(req.method === 'HEAD' ? undefined : result.body);
    } catch (error) {
      console.error('[Drama desktop proxy]', error.message);
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Drama source temporarily unavailable' }));
    }
    return;
  }

  // Packaged desktop counterpart to the Vite-only Dramalar (Dora) proxy.
  if (reqUrl.pathname === '/api/dml' || reqUrl.pathname.startsWith('/api/dml/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }
    const sourcePath = reqUrl.pathname.replace(/^\/api\/dml/, '') || '/';
    const sourceQuery = new URLSearchParams(reqUrl.searchParams);
    sourceQuery.delete('__cp_token');
    const sourceUrl = new URL(`https://dramalar.com${sourcePath.startsWith('/') ? sourcePath : `/${sourcePath}`}`);
    sourceUrl.search = sourceQuery.toString();
    const cached = dramalarPageCache.get(sourceUrl.href);
    try {
      let result = cached && Date.now() - cached.savedAt < 120_000 ? cached : null;
      if (!result) {
        let pending = dramalarPageRequests.get(sourceUrl.href);
        if (!pending) {
          pending = fetch(sourceUrl, {
            headers: {
              'User-Agent': req.headers['user-agent'] || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
              Referer: 'https://dramalar.com/',
              Origin: 'https://dramalar.com',
              Accept: 'text/html,application/xhtml+xml,application/json,*/*'
            },
            redirect: 'follow',
            signal: AbortSignal.timeout(12_000)
          }).then(async (upstream) => ({
            status: upstream.status,
            type: upstream.headers.get('content-type') || 'text/html; charset=utf-8',
            body: Buffer.from(await upstream.arrayBuffer()),
            savedAt: Date.now()
          })).finally(() => dramalarPageRequests.delete(sourceUrl.href));
          dramalarPageRequests.set(sourceUrl.href, pending);
        }
        result = await pending;
        if (result.status >= 200 && result.status < 300) {
          dramalarPageCache.set(sourceUrl.href, result);
          if (dramalarPageCache.size > 120) dramalarPageCache.delete(dramalarPageCache.keys().next().value);
        }
      }
      res.writeHead(result.status, {
        'Content-Type': result.type,
        'Cache-Control': result.status >= 400 ? 'no-store' : 'private, max-age=60'
      });
      res.end(req.method === 'HEAD' ? undefined : result.body);
    } catch (error) {
      console.error('[Dramalar desktop proxy]', error.message);
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Dramalar source temporarily unavailable' }));
    }
    return;
  }

  // Packaged desktop counterpart for Shortizle (shortizle.net)
  if (reqUrl.pathname === '/api/sz' || reqUrl.pathname.startsWith('/api/sz/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }
    const sourcePath = reqUrl.pathname.replace(/^\/api\/sz/, '') || '/';
    const sourceQuery = new URLSearchParams(reqUrl.searchParams);
    sourceQuery.delete('__cp_token');
    const sourceUrl = new URL(`https://shortizle.net${sourcePath.startsWith('/') ? sourcePath : `/${sourcePath}`}`);
    sourceUrl.search = sourceQuery.toString();
    try {
      const upstream = await fetch(sourceUrl, {
        headers: {
          'User-Agent': req.headers['user-agent'] || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          Referer: 'https://shortizle.net/',
          Origin: 'https://shortizle.net',
          Accept: 'text/html,application/xhtml+xml,application/json,*/*'
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(12_000)
      });
      const body = Buffer.from(await upstream.arrayBuffer());
      res.writeHead(upstream.status, {
        'Content-Type': upstream.headers.get('content-type') || 'text/html; charset=utf-8',
        'Cache-Control': upstream.status >= 400 ? 'no-store' : 'private, max-age=60'
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch (error) {
      console.error('[Shortizle desktop proxy]', error.message);
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'Shortizle source temporarily unavailable' }));
    }
    return;
  }

  // Packaged desktop counterpart for DramaIzlesene (dramaizlesene.com)
  if (reqUrl.pathname === '/api/diz' || reqUrl.pathname.startsWith('/api/diz/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' });
      res.end();
      return;
    }
    const sourcePath = reqUrl.pathname.replace(/^\/api\/diz/, '') || '/';
    const sourceQuery = new URLSearchParams(reqUrl.searchParams);
    sourceQuery.delete('__cp_token');
    const sourceUrl = new URL(`https://dramaizlesene.com${sourcePath.startsWith('/') ? sourcePath : `/${sourcePath}`}`);
    sourceUrl.search = sourceQuery.toString();
    try {
      const upstream = await fetch(sourceUrl, {
        headers: {
          'User-Agent': req.headers['user-agent'] || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Referer: 'https://dramaizlesene.com/',
          Origin: 'https://dramaizlesene.com',
          Accept: 'text/html,application/xhtml+xml,application/json,*/*'
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(12_000)
      });
      const body = Buffer.from(await upstream.arrayBuffer());
      res.writeHead(upstream.status, {
        'Content-Type': upstream.headers.get('content-type') || 'text/html; charset=utf-8',
        'Cache-Control': upstream.status >= 400 ? 'no-store' : 'private, max-age=60'
      });
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch (error) {
      console.error('[DramaIzlesene desktop proxy]', error.message);
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: 'DramaIzlesene source temporarily unavailable' }));
    }
    return;
  }

  // ============ General HTML/API Proxy (Bypasses browser CORS & worker dropouts) ============
  if (reqUrl.pathname === '/proxy' || reqUrl.pathname === '/api/proxy') {
    const rawTarget = reqUrl.searchParams.get('url');
    if (!rawTarget) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('Missing url param');
      return;
    }
    try {
      const decodedTarget = rawTarget;
      if (!isSafePublicUrl(decodedTarget)) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Target blocked');
        return;
      }
      let targetOrigin = '';
      try { targetOrigin = new URL(decodedTarget).origin + '/'; } catch (_) {}

      const isJsonApi = /(?:yts\.mx|yts\.lt|eztv\.re|apibay\.org|themoviedb\.org|sub\.wyzie\.ru|api\.subdl\.com)/i.test(decodedTarget);
      let ref = reqUrl.searchParams.get('ref') || req.headers['x-proxy-referer'];
      if (!ref && !isJsonApi) {
        if (decodedTarget.includes('ag2m4') || decodedTarget.includes('dizibal')) {
          ref = 'https://dizibal.org/';
        } else if (decodedTarget.includes('vidmoly')) {
          ref = 'https://vidmoly.net/';
        } else if (decodedTarget.includes('sibnet.ru')) {
          ref = 'https://video.sibnet.ru/';
        } else if (decodedTarget.includes('cizgimax')) {
          ref = 'https://cizgimax.online/';
        } else {
          ref = targetOrigin;
        }
      }

      const customHeaders = {
        'User-Agent': req.headers['user-agent'] || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept': req.headers['accept'] || (isJsonApi ? 'application/json, text/plain, */*' : 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8')
      };
      if (ref) customHeaders['Referer'] = ref;
      if (req.headers['range']) customHeaders['Range'] = req.headers['range'];
      if (targetOrigin && req.method !== 'GET' && req.method !== 'HEAD') customHeaders['Origin'] = new URL(decodedTarget).origin;
      if (req.headers['x-hdf-nonce']) customHeaders['X-HDF-Nonce'] = req.headers['x-hdf-nonce'];
      if (req.headers['x-requested-with']) customHeaders['X-Requested-With'] = req.headers['x-requested-with'];

      // Çekirdeğin ÖZEL başlıkları (Cf-Control/language/site/device/Cookie…)
      // `headers` JSON parametresiyle taşınır: gerçek HTTP başlığı olarak
      // gönderilirse tarayıcı CORS ön kontrolü tetikler ve ağ geçidi reddeder
      // (ölçülen: tüm sınıf-2 çekirdekler 0 kaynak dönüyordu).
      const ekHam = reqUrl.searchParams.get('headers');
      if (ekHam) {
        try {
          const ek = JSON.parse(ekHam);
          const yasak = new Set(['host', 'content-length', 'connection', 'accept-encoding']);
          for (const [ad, deger] of Object.entries(ek || {})) {
            if (!ad || typeof deger !== 'string' || yasak.has(ad.toLowerCase())) continue;
            if (ad.toLowerCase() === 'cookie') customHeaders['Cookie'] = deger;
            else customHeaders[ad] = deger;
          }
        } catch (_) {}
      }

      // POST gövdesi iletilmeli. Bazı kaynakların AJAX uçları (orn. sinemacc
      // / FirePlayer getVideo) yalnızca POST ile JSON döner; gövde düşerse
      // HTML sayfası gelir ve çözümleme sessizce boş döner.
      let body;
      if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
        body = await new Promise((resolve) => {
          const chunks = [];
          req.on('data', (c) => chunks.push(c));
          req.on('end', () => resolve(Buffer.concat(chunks)));
          req.on('error', () => resolve(null));
        });
        const ct = req.headers['content-type'];
        if (ct) customHeaders['Content-Type'] = ct;
        if (!customHeaders['Content-Length']) {
          customHeaders['Content-Length'] = String(body ? body.length : 0);
        }
      }

      if (!customHeaders['Cookie'] || !/cf_clearance=/i.test(customHeaders['Cookie'])) {
        const jarC = jarCookieAl(decodedTarget);
        if (jarC) customHeaders['Cookie'] = [customHeaders['Cookie'], jarC].filter(Boolean).join('; ');
      }
      if (customHeaders['Cookie'] && /cf_clearance=/i.test(customHeaders['Cookie'])) {
        jarCookieKaydet(decodedTarget, customHeaders['Cookie']);
      }

      const istemciIptal = new AbortController();
      const iptalDinle = () => {
        if (!res.writableEnded) {
          try { istemciIptal.abort(); } catch (_) {}
        }
      };
      req.on('close', iptalDinle);
      try {
        const upstreamRes = await dayanikliFetch(decodedTarget, {
          method: req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' ? req.method : 'GET',
          headers: customHeaders,
          body: body && body.length ? body : undefined,
          signal: istemciIptal.signal,
        }, { deneme: 2, timeoutMs: 12000, dohFallback: true, curlFallback: false });
        jarSetCookieYakala(decodedTarget, upstreamRes.headers);
        res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, POST, PUT, PATCH, OPTIONS');
        const arrayBuf = await upstreamRes.arrayBuffer();
        if (!res.headersSent) {
          res.writeHead(upstreamRes.status, {
            'Content-Type': upstreamRes.headers.get('content-type') || 'text/html; charset=utf-8'
          });
        }
        res.end(Buffer.from(arrayBuf));
      } finally {
        req.removeListener('close', iptalDinle);
      }
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
      }
      res.end(`Proxy Error: ${err.message}`);
    }
    return;
  }

  // ============ WebVTT Subtitle Proxy & Auto-Converter ============
  if (reqUrl.pathname === '/subtitles' || reqUrl.pathname === '/api/subtitles') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Content-Type', 'text/vtt; charset=utf-8');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const subUrl = reqUrl.searchParams.get('url');
    const subRef = reqUrl.searchParams.get('ref') || '';
    const subHeadersRaw = reqUrl.searchParams.get('headers') || '';
    const imdbId = reqUrl.searchParams.get('imdbId');
    const tmdbId = reqUrl.searchParams.get('tmdbId');
    const titleParam = reqUrl.searchParams.get('title') || reqUrl.searchParams.get('q');
    const season = reqUrl.searchParams.get('season');
    const episode = reqUrl.searchParams.get('episode');
    const mediaType = reqUrl.searchParams.get('type') || (season ? 'tv' : 'movie');
    // dil=tr|en — api/[...all].js ile aynı sözleşme (etiket dürüstlüğü: EN
    // track'i gerçek EN içeriğe bağlanır, boş Türkçe VTT'ye değil).
    const dilKodu = String(reqUrl.searchParams.get('dil') || 'tr').toLowerCase() === 'en' ? 'eng' : 'tur';

    let targetUrl = null;
    if (subUrl) {
      try { targetUrl = decodeURIComponent(subUrl); } catch (_) { targetUrl = subUrl; }
    }
    let explicitEncoding = null;

    function secToVttTime(seconds) {
      if (isNaN(seconds) || seconds < 0) seconds = 0;
      const h = Math.floor(seconds / 3600);
      const m = Math.floor((seconds % 3600) / 60);
      const s = Math.floor(seconds % 60);
      const ms = Math.floor((seconds % 1) * 1000);
      const pad = (num, size = 2) => String(num).padStart(size, '0');
      return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(ms, 3)}`;
    }

    function microDvdToVtt(subText) {
      const lines = subText.split(/\r?\n/);
      let fps = 23.976;
      const cues = [];

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        const fpsMatch = trimmed.match(/^\{(\d+)\}\{(\d+)\}([0-9.]+)$/);
        if (fpsMatch && Number(fpsMatch[3]) > 10 && Number(fpsMatch[3]) < 120) {
          fps = parseFloat(fpsMatch[3]);
          continue;
        }

        const match = trimmed.match(/^\{(\d+)\}\{(\d+)\}(.*)$/);
        if (match) {
          const startFrame = parseInt(match[1], 10);
          const endFrame = parseInt(match[2], 10);
          let cueText = match[3];

          cueText = cueText
            .replace(/\{Y:i\}/gi, '<i>')
            .replace(/\{\/Y:i\}/gi, '</i>')
            .replace(/\{Y:b\}/gi, '<b>')
            .replace(/\{\/Y:b\}/gi, '</b>')
            .replace(/\{[^}]+\}/g, '')
            .replace(/<\/?c[^>]*>/gi, '')
            .replace(/\|/g, '\n')
            .trim();

          if (!cueText) continue;

          const startTime = secToVttTime(startFrame / fps);
          const endTime = secToVttTime(endFrame / fps);
          cues.push(`${startTime} --> ${endTime}\n${cueText}`);
        }
      }

      return 'WEBVTT\n\n' + cues.join('\n\n') + '\n';
    }

    function convertToWebVtt(rawText) {
      let text = (rawText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
      if (text.startsWith('WEBVTT')) return text;
      if (/^\{\d+\}\{\d+\}/m.test(text)) {
        return microDvdToVtt(text);
      }
      text = text.replace(/.*(?:OpenSubtitles|osdb\.link|ai\.OpenSubtitles|VIP\s*üyelik).*\n?/gi, '');
      text = text.replace(/(\d{1,2}:\d{2}:\d{2})[,.](\d{3})/g, '$1.$2');
      text = text.replace(/(?:^|\n)(\d):(\d{2}:\d{2}\.\d{3})/g, '\n0$1:$2');
      return 'WEBVTT\n\n' + text.trim() + '\n';
    }

    try {
      if (!targetUrl && (imdbId || tmdbId || titleParam)) {
        let resolvedImdb = imdbId && String(imdbId).startsWith('tt') ? imdbId : null;
        let resolvedTitle = titleParam ? decodeURIComponent(titleParam) : null;

        // 1. Resolve TMDB ID -> IMDB ID & Title if needed
        const rawTmdb = tmdbId || (!String(imdbId).startsWith('tt') ? imdbId : null);
        if (rawTmdb && (!resolvedImdb || !resolvedTitle)) {
          const TMDB_KEYS = ['4e44d9029b1270a757cddc766a1bcb63', '844dba0bfd8f3a4f3799f6130ef9e335'];
          for (const key of TMDB_KEYS) {
            try {
              if (!resolvedImdb) {
                const extRes = await fetch(
                  `https://api.themoviedb.org/3/${mediaType}/${rawTmdb}/external_ids?api_key=${key}`,
                  { signal: AbortSignal.timeout(3000) }
                );
                if (extRes.ok) {
                  const extData = await extRes.json();
                  if (extData.imdb_id) resolvedImdb = extData.imdb_id;
                }
              }
              if (!resolvedTitle) {
                const detRes = await fetch(
                  `https://api.themoviedb.org/3/${mediaType}/${rawTmdb}?api_key=${key}`,
                  { signal: AbortSignal.timeout(3000) }
                );
                if (detRes.ok) {
                  const detData = await detRes.json();
                  resolvedTitle = detData.name || detData.title || detData.original_name || detData.original_title;
                }
              }
              if (resolvedImdb) break;
            } catch (_) {}
          }
        }

        // Step A: Try Stremio OpenSubtitles v3 (Fastest, pre-converted UTF-8 SRT)
        if (resolvedImdb) {
          try {
            const stremioUrl = (season && episode)
              ? `https://opensubtitles-v3.strem.io/subtitles/series/${resolvedImdb}:${season}:${episode}.json`
              : `https://opensubtitles-v3.strem.io/subtitles/movie/${resolvedImdb}.json`;
            
            const sRes = await fetch(stremioUrl, { signal: AbortSignal.timeout(4000) });
            if (sRes.ok) {
              const sData = await sRes.json();
              const trSubs = (sData.subtitles || []).filter(s => s && s.lang === dilKodu && s.url);
              if (trSubs.length > 0) {
                trSubs.sort((a, b) => {
                  const aSrt = (a.subtitleFileName || '').endsWith('.srt') ? 10 : 0;
                  const bSrt = (b.subtitleFileName || '').endsWith('.srt') ? 10 : 0;
                  return bSrt - aSrt;
                });
                targetUrl = trSubs[0].url;
                explicitEncoding = trSubs[0].SubEncoding || 'UTF-8';
              }
            }
          } catch (_) {}
        }

        // Step B: Fallback to rest.opensubtitles.org (with safe redirect and ranking)
        if (!targetUrl) {
          const cleanImdb = resolvedImdb ? String(resolvedImdb).replace(/^tt/, '') : null;
          let osCandidates = [];

          async function fetchOs(url) {
            let curr = url;
            for (let attempt = 0; attempt < 3; attempt++) {
              const r = await fetch(curr, {
                // rest.opensubtitles.org 'TemporaryUserAgent' placeholder'ını
                // 403 ile reddediyor (ölçüldü 2026-10-30); gerçek kimlik şart.
                headers: { 'User-Agent': 'CinePulseStudio v1.1 (https://cinepulse.app)', 'Accept': 'application/json' },
                redirect: 'manual',
                signal: AbortSignal.timeout(4500)
              });
              if (r.status >= 300 && r.status < 400) {
                let loc = r.headers.get('location');
                if (loc) {
                  if (loc.startsWith('https://_/')) loc = loc.replace('https://_/', 'https://rest.opensubtitles.org/');
                  else if (loc.startsWith('/')) loc = 'https://rest.opensubtitles.org' + loc;
                  curr = loc;
                  continue;
                }
              }
              if (r.ok) {
                // Anubis anti-bot challenge HTML'i JSON sanılıp altyazı diye
                // servis edilmesin (ölçüldü 2026-10-30).
                const metin = await r.text();
                if (/^\s*[\[{]/.test(metin)) { try { return JSON.parse(metin); } catch (_) {} }
                return null;
              }
              return null;
            }
          }

          // B1. Try IMDB ID search
          if (cleanImdb && !cleanImdb.match(/^[0-9]{1,4}$/)) {
            const osUrl = (season && episode)
              ? `https://rest.opensubtitles.org/search/episode-${episode}/imdbid-${cleanImdb}/season-${season}/sublanguageid-${dilKodu}`
              : `https://rest.opensubtitles.org/search/imdbid-${cleanImdb}/sublanguageid-${dilKodu}`;
            try {
              const list = await fetchOs(osUrl);
              if (Array.isArray(list) && list.length > 0) osCandidates.push(...list);
            } catch (_) {}
          }

          // B2. Try title query search if no candidates
          if (osCandidates.length === 0 && resolvedTitle) {
            const cleanQ = encodeURIComponent(resolvedTitle.replace(/[^\w\s]/gi, ' ').trim().toLowerCase()).replace(/%20/g, '+');
            if (cleanQ) {
              const qUrl = (season && episode)
                ? `https://rest.opensubtitles.org/search/episode-${episode}/query-${cleanQ}/season-${season}/sublanguageid-${dilKodu}`
                : `https://rest.opensubtitles.org/search/query-${cleanQ}/sublanguageid-${dilKodu}`;
              try {
                const list = await fetchOs(qUrl);
                if (Array.isArray(list) && list.length > 0) osCandidates.push(...list);
              } catch (_) {}
            }
          }

          // Score & rank candidates
          const validCandidates = osCandidates.filter(c => c && c.SubDownloadLink);
          if (validCandidates.length > 0) {
            validCandidates.sort((a, b) => {
              const aSrt = (a.SubFormat || '').toLowerCase() === 'srt' ? 25 : 0;
              const bSrt = (b.SubFormat || '').toLowerCase() === 'srt' ? 25 : 0;
              const aForced = a.SubForeignPartsOnly === '1' ? -40 : 0;
              const bForced = b.SubForeignPartsOnly === '1' ? -40 : 0;
              const aCD = /cd\s*[2-9]/i.test(a.SubFileName || '') ? -20 : 0;
              const bCD = /cd\s*[2-9]/i.test(b.SubFileName || '') ? -20 : 0;
              const aDl = parseInt(a.SubDownloadsCnt || 0, 10);
              const bDl = parseInt(b.SubDownloadsCnt || 0, 10);
              return (bSrt + bForced + bCD + Math.min(bDl / 500, 15)) - (aSrt + aForced + aCD + Math.min(aDl / 500, 15));
            });
            targetUrl = validCandidates[0].SubDownloadLink;
            explicitEncoding = validCandidates[0].SubEncoding;
          }
        }
      }

      if (!targetUrl) {
        res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/vtt; charset=utf-8' });
        res.end('WEBVTT\n\n');
        return;
      }

      if (!isSafePublicUrl(targetUrl)) {
        res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/vtt; charset=utf-8' });
        res.end('WEBVTT\n\n');
        return;
      }

      const subHeaders = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
      };
      if (subHeadersRaw) {
        try {
          const parsedH = JSON.parse(subHeadersRaw);
          const yasak = new Set(['host', 'connection', 'content-length', 'accept-encoding']);
          for (const [k, v] of Object.entries(parsedH || {})) {
            if (!k || typeof v !== 'string' || !v || yasak.has(k.toLowerCase())) continue;
            subHeaders[k] = v;
          }
        } catch (_) {}
      }
      if (subRef) {
        subHeaders['Referer'] = subRef;
      } else if (!subHeaders['Referer'] && !subHeaders['referer']) {
        try { subHeaders['Referer'] = new URL(targetUrl).origin + '/'; } catch (_) { subHeaders['Referer'] = targetUrl; }
      }

      const subRes = await dayanikliFetch(targetUrl, {
        headers: subHeaders
      }, { deneme: 2, timeoutMs: 8000 });

      if (!subRes.ok) {
        res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/vtt; charset=utf-8' });
        res.end('WEBVTT\n\n');
        return;
      }

      const arrayBuf = await subRes.arrayBuffer();
      let rawBuffer = Buffer.from(arrayBuf);

      // Gunzip if gzip compressed
      if (rawBuffer.length > 2 && rawBuffer[0] === 0x1f && rawBuffer[1] === 0x8b) {
        try {
          rawBuffer = zlib.gunzipSync(rawBuffer);
        } catch (_) {}
      }

      // Check encoding: If invalid UTF-8 bytes are detected (\uFFFD), decode as windows-1254 (Turkish ANSI)
      let text = '';
      const utf8Candidate = rawBuffer.toString('utf-8');
      if (utf8Candidate.includes('\uFFFD')) {
        try {
          text = new TextDecoder('windows-1254').decode(rawBuffer);
        } catch (_) {
          text = utf8Candidate;
        }
      } else {
        text = utf8Candidate;
      }

      const vttOutput = convertToWebVtt(text);

      res.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Content-Type': 'text/vtt; charset=utf-8',
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=86400'
      });
      res.end(vttOutput);
    } catch (err) {
      res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/vtt; charset=utf-8' });
      res.end('WEBVTT\n\n');
    }
    return;
  }

  // ============ HDFilmCehennemi Direct Stream & Subtitle Resolver ============
  if (reqUrl.pathname === '/hdfc_stream' || reqUrl.pathname === '/api/hdfc_stream') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const query = reqUrl.searchParams.get('query') || reqUrl.searchParams.get('title') || '';
    const originalTitle = reqUrl.searchParams.get('originalTitle') || '';

    if (!query && !originalTitle) {
      res.writeHead(400);
      res.end(JSON.stringify({ success: false, error: 'Query or title required' }));
      return;
    }

    const season = reqUrl.searchParams.get('season') || '1';
    const episode = reqUrl.searchParams.get('episode') || '1';
    const type = reqUrl.searchParams.get('type') || '';
    const cacheKey = `${query.toLowerCase().trim()}__${originalTitle.toLowerCase().trim()}__s${season}e${episode}__${type}`;
    if (globalThis._hdfcCache && globalThis._hdfcCache.has(cacheKey)) {
      const cached = globalThis._hdfcCache.get(cacheKey);
      if (Date.now() - cached.time < 30 * 60 * 1000) {
        res.writeHead(200);
        res.end(JSON.stringify(cached.data));
        return;
      }
    }

    const scriptPath = path.join(__dirname, 'hdfc_extractor.py');
    const args = [scriptPath, query, originalTitle, season, episode, type];

    execFile(PYTHON_BIN, args, { timeout: 10500 }, (err, stdout, stderr) => {
      // Basarisizlikta bayat cache'i don (24s): site kissa bile liste bos kalmaz
      const serveStale = () => {
        const cached = globalThis._hdfcCache?.get(cacheKey);
        if (cached?.data?.streamUrl && Date.now() - cached.time < 24 * 3600 * 1000) {
          res.writeHead(200);
          res.end(JSON.stringify({ ...cached.data, stale: true }));
          return true;
        }
        return false;
      };
      if (err || !stdout) {
        if (!serveStale()) {
          res.writeHead(200);
          res.end(JSON.stringify({ success: false, error: err?.message || 'Extraction failed' }));
        }
        return;
      }
      try {
        const data = JSON.parse(stdout.trim());
        if (data.success && data.streamUrl) {
          // Extractor ciktisi zaten /api/hls_proxy ile per-provider ref icerir
          // (CloseLoad -> mobi, Rapidrame -> nl). Oldugu gibi geçir.
          const resultData = {
            success: true,
            streamUrl: data.streamUrl,
            rawStreamUrl: data.rawStreamUrl || data.streamUrl,
            movieUrl: data.movieUrl,
            embedUrl: data.embedUrl,
            subtitles: data.subtitles || [],
            streams: Array.isArray(data.streams) ? data.streams : []
          };
          if (!globalThis._hdfcCache) globalThis._hdfcCache = new Map();
          globalThis._hdfcCache.set(cacheKey, { time: Date.now(), data: resultData });
          // Bayat yedekler sisme yapmasin: 200 kaydi gecince en eskileri at
          if (globalThis._hdfcCache.size > 200) {
            const first = globalThis._hdfcCache.keys().next().value;
            globalThis._hdfcCache.delete(first);
          }
          res.writeHead(200);
          res.end(JSON.stringify(resultData));
        } else if (!serveStale()) {
          res.writeHead(200);
          res.end(JSON.stringify({ success: false, message: data.message || 'Stream not found' }));
        }
      } catch (parseErr) {
        if (!serveStale()) {
          res.writeHead(200);
          res.end(JSON.stringify({ success: false, error: 'Invalid JSON output from extractor' }));
        }
      }
    });
    return;
  }

  // ============ Webteizle VIP Stream Resolver ============
  if (reqUrl.pathname === '/webteizle_stream' || reqUrl.pathname === '/api/webteizle_stream') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const title = reqUrl.searchParams.get('title') || reqUrl.searchParams.get('query') || '';
    const originalTitle = reqUrl.searchParams.get('originalTitle') || '';
    const type = reqUrl.searchParams.get('type') || 'movie';
    const season = parseInt(reqUrl.searchParams.get('season') || '1', 10);
    const episode = parseInt(reqUrl.searchParams.get('episode') || '1', 10);
    const isDub = reqUrl.searchParams.get('isDub') === 'true' || reqUrl.searchParams.get('dub') === '1';

    const cacheKey = `wtz_${title}_${originalTitle}_${type}_s${season}e${episode}_dub${isDub}`;
    if (globalThis._webteizleCache && globalThis._webteizleCache.has(cacheKey)) {
      const cached = globalThis._webteizleCache.get(cacheKey);
      if (Date.now() - cached.time < 15 * 60 * 1000) {
        res.writeHead(200);
        res.end(JSON.stringify({ success: true, streams: cached.data }));
        return;
      }
    }

    try {
      const streams = await resolveWebteizleStreams({
        title,
        originalTitle,
        type,
        season,
        episode,
        isDub
      });

      if (!globalThis._webteizleCache) globalThis._webteizleCache = new Map();
      globalThis._webteizleCache.set(cacheKey, { time: Date.now(), data: streams });

      res.writeHead(200);
      res.end(JSON.stringify({ success: true, streams }));
    } catch (err) {
      res.writeHead(200);
      res.end(JSON.stringify({ success: false, error: err?.message || 'Resolution failed', streams: [] }));
    }
    return;
  }

  // ============ SezonlukDizi Proxy (sayfa + AJAX POST, cookie'li) ============
  if (reqUrl.pathname.startsWith('/api/szd') || reqUrl.pathname.startsWith('/szd')) {
    const pathParam = reqUrl.searchParams.get('path');
    const subPath = pathParam
      ? (pathParam.startsWith('/') ? pathParam : `/${pathParam}`)
      : reqUrl.pathname.replace(/^(\/api)?\/szd/, '');
    const cleanSearch = reqUrl.search ? reqUrl.search.replace(/[?&]path=[^&]*/g, '').replace(/^&/, '?') : '';
    const targetUrl = `https://sezonlukdizi.cc${subPath}${cleanSearch}`;
    try {
      const fwdHeaders = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Referer': 'https://sezonlukdizi.cc/',
        'Origin': 'https://sezonlukdizi.cc',
        'X-Requested-With': 'XMLHttpRequest'
      };
      let body;
      if (req.method === 'POST') {
        fwdHeaders['Content-Type'] = 'application/x-www-form-urlencoded; charset=UTF-8';
        body = await new Promise((resolve) => {
          const chunks = [];
          req.on('data', (c) => chunks.push(c));
          req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
          req.on('error', () => resolve(''));
        });
        // AJAX uclari bolum sayfasinin session cookie'sini ister
        const incomingCookie = req.headers.cookie;
        if (incomingCookie) {
          fwdHeaders['Cookie'] = incomingCookie;
        } else {
          try {
            const sessionRes = await fetch('https://sezonlukdizi.cc/', {
              headers: { 'User-Agent': fwdHeaders['User-Agent'] },
              signal: AbortSignal.timeout(5000)
            });
            const setCookie = sessionRes.headers.get('set-cookie');
            if (setCookie) fwdHeaders['Cookie'] = setCookie.split(';')[0];
          } catch (_) {}
        }
      }
      const upstreamRes = await fetch(targetUrl, {
        method: req.method,
        headers: fwdHeaders,
        body: body || undefined,
        signal: AbortSignal.timeout(10000)
      });
      const setCookie = upstreamRes.headers.get('set-cookie');
      const outHeaders = {
        'Content-Type': upstreamRes.headers.get('content-type') || 'text/html; charset=utf-8',
        'Access-Control-Allow-Origin': '*'
      };
      if (setCookie) outHeaders['Set-Cookie'] = setCookie;
      let data = await upstreamRes.text();
      // Masaustu oynatici cercevesi: bolum sayfasi frame=1 ile istenirse
      // oynatici-alan HTML gomulur (bizim kaynak -> tam izolasyon).
      try {
        const ct = String(upstreamRes.headers.get('content-type') || '');
        if (req.method === 'GET' && ct.includes('text/html') && isSzdEpisodePath(subPath)
            && reqUrl.searchParams.get('frame') === '1' && data && data.length > 500) {
          data = injectSzdPlayerFrame(data, {
            alternativeId: reqUrl.searchParams.get('cpAlternative') || '',
            language: reqUrl.searchParams.get('cpLanguage') || ''
          });
        }
      } catch (_) {}
      res.writeHead(upstreamRes.status, outHeaders);
      res.end(data);
      return;
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
      return;
    }
  }

  // ============ Image Proxy (logo/hotlink safe, edge cached) ============
  if (reqUrl.pathname === '/img_proxy' || reqUrl.pathname === '/api/img_proxy') {
    const rawTarget = reqUrl.searchParams.get('url') || '';
    if (!rawTarget) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('Missing url param');
      return;
    }
    try {
      const imgRes = await fetch(rawTarget, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept': 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8'
        },
        signal: AbortSignal.timeout(10000)
      });
      if (!imgRes.ok) throw new Error(`Upstream ${imgRes.status}`);
      const buf = Buffer.from(await imgRes.arrayBuffer());
      res.writeHead(200, {
        'Content-Type': imgRes.headers.get('content-type') || 'image/png',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=86400, stale-while-revalidate=86400'
      });
      res.end(buf);
      return;
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'text/plain' });
      res.end('Image fetch failed');
      return;
    }
  }

  // ============ Unified Provider Resolver (hdfc/dzs/snx/szd) ============
  if (reqUrl.pathname === '/resolve' || reqUrl.pathname === '/api/resolve') {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const get = (k, d = '') => reqUrl.searchParams.get(k) ?? d;
    const scriptPath = path.join(__dirname, '..', 'api', 'resolve.py');
    const args = [
      scriptPath,
      get('provider'), get('title') || get('query'), get('originalTitle'),
      get('season', '1'), get('episode', '1'), get('type', 'movie'),
      get('tmdbId') || 'null', get('imdbId') || 'null', get('isDub') || 'null',
      get('slug') || 'null'
    ];
    const envTitles = [];
    for (let i = 0; i < 6; i++) {
      const t = reqUrl.searchParams.get(`t${i}`);
      if (t) envTitles.push(t);
    }

    execFile(PYTHON_BIN, args, {
      timeout: get('provider') === 'ctv' ? 60000 : 45000,
      env: { ...process.env, CP_TITLES: JSON.stringify(envTitles) }
    }, (err, stdout) => {
      if (err || !stdout) {
        res.writeHead(200);
        res.end(JSON.stringify({ success: false, error: err?.message || 'Resolution failed' }));
        return;
      }
      try {
        const data = JSON.parse(stdout.trim());
        res.writeHead(200);
        res.end(JSON.stringify(data));
      } catch (_) {
        res.writeHead(200);
        res.end(JSON.stringify({ success: false, error: 'Invalid resolver output' }));
      }
    });
    return;
  }

  // ============ Dizisol API Proxy ============
  if (reqUrl.pathname.startsWith('/api/dzs') || reqUrl.pathname.startsWith('/dzs')) {
    const subPath = reqUrl.pathname.replace(/^(\/api)?\/dzs/, '') || '/';
    const targetUrl = `https://dizisol.com/api${subPath}${reqUrl.search}`;
    try {
      const hedef = new URL(targetUrl);
      const basliklar = {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Referer': 'https://dizisol.com/',
        'Accept': 'application/json, text/plain, */*'
      };
      let durum = 0, govde = '', tip = 'application/json';
      try {
        const upstreamRes = await fetch(targetUrl, { method: req.method, headers: basliklar });
        govde = await upstreamRes.text();
        durum = upstreamRes.status;
        tip = upstreamRes.headers.get('content-type') || 'application/json';
      } catch (_) { /* DNS/ağ hatası → aşağıdaki IP yoluna düş */ }
      // DNS düzeyinde engel çözümü (ölçüldü 2026-10): operatör DNS'i dizisol.com'u
      // çözemiyor (tarayıcı güvenli DNS ile açar, sistem/node açamıyor). JSON
      // alınamadıysa adresi DoH'dan al, TLS'i IP'ye servername=gerçek ad ile kur
      // — sertifika yine gerçek ada karşı doğrulanır.
      const jsonMu = govde && (govde.trimStart()[0] === '{' || govde.trimStart()[0] === '[');
      if (!jsonMu && req.method === 'GET') {
        try {
          const r2 = await dzsIpGetir(hedef.pathname + hedef.search, basliklar);
          const ilk = (r2?.govde || '').trimStart()[0];
          if (r2 && (ilk === '{' || ilk === '[')) { durum = r2.durum; govde = r2.govde; tip = r2.tip; }
        } catch (_) { /* ne geldiğiyle devam et */ }
      }
      res.writeHead(durum || 502, {
        'Content-Type': tip,
        'Access-Control-Allow-Origin': '*'
      });
      res.end(govde || JSON.stringify({ error: 'dizisol-ag' }));
      return;
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
      return;
    }
  }

  // ============ DiziBal AlphaStream Extractor ============
  if (reqUrl.pathname === '/dzb_stream' || reqUrl.pathname === '/api/dzb_stream') {
    const srcCode = reqUrl.searchParams.get('code') || '';
    if (!srcCode) {
      res.writeHead(400, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({ error: 'Missing code param' }));
      return;
    }

    try {
      const embedUrl = `https://x.ag2m4.cfd/embed-${srcCode}.html`;
      const embedRes = await fetch(embedUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Referer': 'https://dizibal.org/',
          'Origin': 'https://dizibal.org'
        },
        signal: AbortSignal.timeout(7000)
      });

      if (!embedRes.ok) {
        res.writeHead(embedRes.status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ error: 'Embed fetch failed' }));
        return;
      }

      const html = await embedRes.text();

      // Extract cookies from HTML
      const cookieMatches = [...html.matchAll(/\$\.cookie\(['"]([^'"]+)['"],\s*['"]([^'"]+)['"]/g)];
      const cookieHeader = cookieMatches.map(m => `${m[1]}=${m[2]}`).join('; ');

      const dlMatch = html.match(/fetch\(['"](\/dl\?op=get_stream[^'"]+)['"]\)/i);
      if (!dlMatch) {
        res.writeHead(404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ error: 'Stream endpoint not found in embed' }));
        return;
      }

      const dlUrl = `https://x.ag2m4.cfd${dlMatch[1]}`;
      const dlRes = await fetch(dlUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Referer': embedUrl,
          'Origin': 'https://x.ag2m4.cfd',
          'Cookie': cookieHeader,
          'X-Requested-With': 'XMLHttpRequest',
          'Accept': '*/*'
        },
        signal: AbortSignal.timeout(7000)
      });

      if (!dlRes.ok) {
        res.writeHead(dlRes.status, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ error: 'DL request failed' }));
        return;
      }

      const dlJson = await dlRes.json().catch(() => null);
      if (!dlJson || !dlJson.url) {
        res.writeHead(404, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ error: 'No stream URL returned' }));
        return;
      }

      let m3u8Url = dlJson.url;
      if (m3u8Url.startsWith('//')) m3u8Url = `https:${m3u8Url}`;

      const proxiedUrl = `/api/hls_proxy?url=${encodeURIComponent(m3u8Url)}&ref=${encodeURIComponent('https://x.ag2m4.cfd/')}${gatewayTokenQuery()}`;

      // Extract subtitles if present
      const subtitles = [];
      const subMatch = html.match(/"subtitle"\s*:\s*"([^"]+)"/i);
      if (subMatch && subMatch[1]) {
        const parts = subMatch[1].split(',');
        for (const p of parts) {
          const langMatch = p.match(/\[(.*?)\](.*)/);
          if (langMatch) {
            subtitles.push({ label: langMatch[1], src: langMatch[2] });
          }
        }
      }

      res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({
        success: true,
        streamUrl: proxiedUrl,
        rawUrl: m3u8Url,
        isHls: true,
        subtitles
      }));
      return;
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({ error: err.message }));
      return;
    }
  }

  // ============ DiziBal API Proxy ============
  if (
    reqUrl.pathname === '/api/dzb' || reqUrl.pathname.startsWith('/api/dzb/') ||
    reqUrl.pathname === '/dzb' || reqUrl.pathname.startsWith('/dzb/') ||
    reqUrl.pathname === '/api/dbl' || reqUrl.pathname.startsWith('/api/dbl/') ||
    reqUrl.pathname === '/dbl' || reqUrl.pathname.startsWith('/dbl/')
  ) {
    const subPath = reqUrl.pathname.replace(/^(\/api)?\/(dzb|dbl)/, '') || '/';
    const targetUrl = `https://dizibal.org/api${subPath}${reqUrl.search}`;
    try {
      const upstreamRes = await fetch(targetUrl, {
        method: req.method,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Referer': 'https://dizibal.org/',
          'Accept': 'application/json, text/plain, */*'
        }
      });
      const data = await upstreamRes.text();
      res.writeHead(upstreamRes.status, {
        'Content-Type': upstreamRes.headers.get('content-type') || 'application/json',
        'Access-Control-Allow-Origin': '*'
      });
      res.end(data);
      return;
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
      return;
    }
  }

  // ============ Sinewix API Proxy ============
  if (reqUrl.pathname.startsWith('/api/snx') || reqUrl.pathname.startsWith('/snx')) {
    const pathParam = reqUrl.searchParams.get('path');
    const subPath = pathParam ? (pathParam.startsWith('/') ? pathParam : '/' + pathParam) : reqUrl.pathname.replace(/^(\/api)?\/snx/, '');
    const cleanSearch = reqUrl.search ? reqUrl.search.replace(/[?&]path=[^&]*/g, '').replace(/^&/, '?') : '';
    const targetUrl = `https://ydfvfdizipanel.ru/public/api${subPath}${cleanSearch}`;
    try {
      const headers = {
        'hash256': '711bff4afeb47f07ab08a0b07e85d3835e739295e8a6361db77eebd93d96306b',
        'signature': '3082058830820370a00302010202145bbfbba9791db758ad12295636e094ab4b07dc24300d06092a864886f70d01010b05003074310b3009060355040613025553311330110603550408130a43616c69666f726e6961311630140603550407130d4d6f756e7461696e205669657731143012060355040a130b476f6f676c6520496e632e3110300e060355040b1307416e64726f69643110300e06035504031307416e64726f69643020170d3231313231353232303433335a180f32303531313231353232303433335a3074310b3009060355040613025553311330110603550408130a43616c69666f726e6961311630140603550407130d4d6f756e7461696e205669657731143012060355040a130b476f6f676c6520496e632e3110300e060355040b1307416e64726f69643110300e06035504031307416e64726f696430820222300d06092a864886f70d01010105000382020f003082020a0282020100a5106a24bb3f9c0aaf3a2b228f794b5eaf1757ba758b19736a39d1bdc73fc983a7237b8d5ca5156cfa999c1dab3418bbc2be0920e0ee001c8aa4812d1dae75d080f09e91e0abda83ff9a76e8384a4429f4849248069a59505b12ac2c14ba2e4d1a13afcdaf54e508697ff928a9f738e6f4a6fc27409c55329eb149b5ff89c5a2d7c06bf9e62086f955cad17d7be2623ee9d5ec56068eadc23cb0965a13ff97d49fe10ef41afc6eeca36b4ace9582097faff89f590bc831cdb3a69eec5d15b67c3f2cad49e37ed053733e3d2d400c47755b932bdbe15d749fd6ad1dce30ba5e66094dfb6ee6f64cafb807e11b19a990c5d078c6d6701cda0bdeb21e99404ff166074f4c89b04c418f4e7940db5c78647c475bcfb85d4c4e836ee7d7c1d53e9e736b5d96d4b4d8b98209064b729ac6a682d55a6a930e518d849898bb28329ca0aaa133b5e5270a9d5940cac6af4802a57fd971efda91abb602882dd6aa6ce2b236b57b52ee2481498f0cacbcc2c36c238bc84becad7eaaf1125b9a1ca9ded6c79f3f283a52050377809b2a9995d66e1636b0ed426fdd8685c47cb18e82077f4aefcc07887e1dc58b4d64be1632f0e7b4625da6f40c65a8512a6454a4b96963e7f876136e6c0069a519a79ad632078ed965aa12482458060c030ed50db706d854f88cb004630b49285d8af8b471ff8f6070687826412287b50049bcb7d1b6b62ef90203010001a310300e300c0603551d13040530030101ff300d06092a864886f70d01010b0500038202010051c0b7bd793181dc29ca777d3773f928a366c8469ecf2fa3cfb076e8831970d19bb2b96e44e8ccc647cf0696bb824ac61c23d958525d283cab26037b04d58aa79bf92192db843adf5c26a980f081d2f0e14f759fc5ff4c5bb3dce0860299bfe7b349a8155a2efaf731ba25ce796a80c1442c7bf80f8c1a7912ff0b6f6592264315337251a846460194fa594f81f38f9e5233a63201e931ad9cab5bf119f24025613f307194eaa6eb39a83f3c05a49ba34455b1aff7c6839bbb657d9392ffdf397432af6e56ba9534a8b07d7060fe09691c6cf07cb5324f67b3cc0871a8c621d81fe71d71085c55206a4f57e25f774fd4b979b299e8bb076b50fca42fa57da2d519fd35a4a7c0137babaed4345f8031b63b6a71f5e8268f709d658ccd7c2a58849379d25bfa598c3f4a2c3d9b7d89285fefeb7f0ec65137d38b08ce432a15688b624a179e6a4a505ebc3bcdfbc4d4330508ee2d8d0f016924dcec21a6838ef7d834c6f43bde4a5201ed0b3bb4e9bd377b470e36bcf5bc3d56169dbd8e39567aa7dce4d1a8a8a54a5e1aa6fb1a8aab0062669a966f96e15ccce6fe12ea5e6a8b8c8823bdc94988ca39759fd1cc8fd8ae5c3d74db50b174cf7d77655016c075c91d439ed01cc0a9f695c99fad3b5495fb6cb1e01a5fa020cc6022a85c07ec55f9eba89719f86e49d34ab5bd208c5f70cced2b7b7963c014f8404432979b506de29e',
        'packagename': 'com.sinewix',
        'User-Agent': 'EasyPlex (Android 14; SM-A546B; Samsung Galaxy A54 5G; tr)',
        'Accept': 'application/json'
      };
      let upstreamRes = await fetch(targetUrl, {
        method: req.method,
        headers,
        signal: AbortSignal.timeout(5000)
      }).catch(() => null);

      const isBlocked = !upstreamRes || !upstreamRes.ok || (upstreamRes.headers.get('content-type') || '').includes('text/html');
      if (isBlocked) {
        const workerUrl = `https://wild-credit-e1ae.cagatayca07.workers.dev?url=${encodeURIComponent(targetUrl)}`;
        const workerRes = await fetch(workerUrl, {
          method: req.method,
          headers,
          signal: AbortSignal.timeout(6000)
        }).catch(() => null);
        if (workerRes && workerRes.ok) {
          upstreamRes = workerRes;
        }
      }

      if (!upstreamRes) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Failed to reach upstream Sinewix API' }));
        return;
      }

      const data = await upstreamRes.text();
      res.writeHead(upstreamRes.status, {
        'Content-Type': upstreamRes.headers.get('content-type') || 'application/json',
        'Access-Control-Allow-Origin': '*'
      });
      res.end(data);
      return;
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
      return;
    }
  }

  // ============ Live TV Dynamic Stream Resolver (DMAX, TLC) ============
  if (reqUrl.pathname === '/live_tv_stream' || reqUrl.pathname === '/api/live_tv_stream') {
    const channel = (reqUrl.searchParams.get('channel') || '').toLowerCase();
    // CanliTV (canlitv.you): channel=ctv:<slug> -> taze imzali m3u8'e 302
    if (channel.startsWith('ctv:')) {
      const slug = channel.slice(4).replace(/[^a-z0-9-]/g, '');
      if (!slug) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Missing slug' }));
        return;
      }
      try {
        const result = await resolveCanliChannel(slug, reqUrl.searchParams.get('playerId'), reqUrl.searchParams.get('refresh') === '1');
        res.setHeader('Cache-Control', 'no-store');
        if (reqUrl.searchParams.get('json') === '1') {
          res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          res.end(JSON.stringify(result));
        } else {
          res.writeHead(302, { Location: result.proxiedUrl || result.embedUrl || result.externalUrl });
          res.end();
        }
        return;
      } catch (e) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: e.message }));
        return;
      }
    }
    try {
      let pageUrl = '';
      let refUrl = '';
      if (channel === 'dmax') {
        pageUrl = 'https://www.dmax.com.tr/canli-izle';
        refUrl = 'https://www.dmax.com.tr/';
      } else if (channel === 'tlc') {
        pageUrl = 'https://www.tlctv.com.tr/canli-izle';
        refUrl = 'https://www.tlctv.com.tr/';
      } else {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Unsupported channel' }));
        return;
      }

      const now = Date.now();
      if (globalThis._liveTvCache && globalThis._liveTvCache[channel] && globalThis._liveTvCache[channel].exp > now) {
        if (reqUrl.searchParams.get('json') === '1') {
          res.setHeader('Cache-Control', 'no-store');
          res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
          res.end(JSON.stringify({ success: true, proxiedUrl: globalThis._liveTvCache[channel].url, streamUrl: globalThis._liveTvCache[channel].url }));
        } else {
          res.writeHead(302, { 'Location': globalThis._liveTvCache[channel].url });
          res.end();
        }
        return;
      }

      const html = await fetchTextSafe(pageUrl, {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Referer': refUrl
      });
      const m = html.match(/daionUrl\s*:\s*['"]([^'"]+)['"]/);
      if (!m || !m[1]) {
        res.writeHead(502, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ error: 'Failed to extract live stream URL' }));
        return;
      }
      const daionUrl = m[1];
      const proxiedUrl = `/api/hls_proxy?url=${encodeURIComponent(daionUrl)}&ref=${encodeURIComponent(refUrl)}${gatewayTokenQuery()}`;

      if (!globalThis._liveTvCache) globalThis._liveTvCache = {};
      globalThis._liveTvCache[channel] = {
        url: proxiedUrl,
        exp: now + 45 * 1000
      };

      if (reqUrl.searchParams.get('json') === '1') {
        res.setHeader('Cache-Control', 'no-store');
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ success: true, proxiedUrl, streamUrl: proxiedUrl, rawUrl: daionUrl }));
      } else {
        res.writeHead(302, { 'Location': proxiedUrl });
        res.end();
      }
      return;
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({ error: e.message }));
      return;
    }
  }

  // ============ HLS & Video Proxy Endpoint (Bypasses Referer & Origin Blocks) ============
  // ── Çevrimdışı dosya akışı (0 MB RAM, Range destekli, 2 GB+ güvenli) ──────
  if (reqUrl.pathname.startsWith('/api/offline_file/')) {
    try {
      const parts = reqUrl.pathname.slice('/api/offline_file/'.length).split('/').filter(Boolean).map(p => {
        try { return decodeURIComponent(p); } catch (_) { return p; }
      });
      if (parts.length !== 2) {
        res.writeHead(400, { 'Content-Type': 'text/plain' });
        res.end('Invalid offline path');
        return;
      }
      const safeKey = parts[0].replace(/[^a-zA-Z0-9_.-]/g, '_');
      const safeName = parts[1].replace(/[^a-zA-Z0-9_.-]/g, '_');
      if (!safeKey || !safeName || safeKey.includes('..') || safeName.includes('..')) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Forbidden');
        return;
      }
      const filePath = path.join(MEDIA_DIR, 'offline', safeKey, safeName);
      if (!fs.existsSync(filePath)) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Offline file not found');
        return;
      }
      const stat = fs.statSync(filePath);
      const total = stat.size;
      const range = req.headers.range;
      let contentType = 'application/octet-stream';
      if (/\.m3u8$/i.test(safeName)) contentType = 'application/vnd.apple.mpegurl';
      else if (/\.mp4$/i.test(safeName) || safeName === 'media.bin') contentType = 'video/mp4';
      else if (/\.bin$/i.test(safeName)) {
        // MPEG-TS (0x47) ise video/mp2t, AES anahtari (16 bayt) ise octet-stream
        contentType = total === 16 ? 'application/octet-stream' : 'video/mp2t';
      }
      const baseHeaders = {
        'Content-Type': contentType,
        'Accept-Ranges': 'bytes',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
        'Cache-Control': 'no-store'
      };
      if (range) {
        const m = String(range).match(/bytes=(\d*)-(\d*)/);
        if (m) {
          const start = m[1] ? Math.max(0, parseInt(m[1], 10)) : 0;
          const end = m[2] ? Math.min(total - 1, parseInt(m[2], 10)) : total - 1;
          if (start >= total || start > end) {
            res.writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${total}` });
            res.end();
            return;
          }
          res.writeHead(206, {
            ...baseHeaders,
            'Content-Range': `bytes ${start}-${end}/${total}`,
            'Content-Length': String(end - start + 1)
          });
          if (req.method === 'HEAD') { res.end(); return; }
          fs.createReadStream(filePath, { start, end }).pipe(res);
          return;
        }
      }
      res.writeHead(200, { ...baseHeaders, 'Content-Length': String(total) });
      if (req.method === 'HEAD') { res.end(); return; }
      fs.createReadStream(filePath).pipe(res);
      return;
    } catch (err) {
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end(String(err?.message || err));
      return;
    }
  }

  if (reqUrl.pathname === '/hls_proxy' || reqUrl.pathname === '/api/hls_proxy') {
    const rawTarget = reqUrl.searchParams.get('url') || '';
    const rawRef = reqUrl.searchParams.get('ref') || '';
    const rawXSp = reqUrl.searchParams.get('xsp') || '';
    if (!rawTarget) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('Missing url param');
      return;
    }

    try {
      const decodedTarget = rawTarget;
      if (!isSafePublicUrl(decodedTarget)) {
        res.writeHead(403, { 'Content-Type': 'text/plain' });
        res.end('Target blocked');
        return;
      }

      let ref = rawRef;
      if (!ref) {
        if (decodedTarget.includes('dizisol.com')) {
          ref = 'https://dizisol.com/';
        } else if (decodedTarget.includes('ag2m4') || decodedTarget.includes('uk-traffic-076') || decodedTarget.includes('dizibal')) {
          ref = 'https://x.ag2m4.cfd/';
        } else if (decodedTarget.includes('prectv') || decodedTarget.includes('mariuannastluisborg') || decodedTarget.includes('moveonjoy')) {
          ref = 'https://a.prectv70.lol/';
        } else if (decodedTarget.includes('hdfilmcehennemi')) {
          ref = 'https://hdfilmcehennemi.mobi/';
        } else if (decodedTarget.includes('fastplay.mom') || decodedTarget.includes('fastplay.')) {
          ref = 'https://fastplay.mom/';
        } else if (decodedTarget.includes('meatort') || decodedTarget.includes('lookmovie')) {
          ref = 'https://lookmovie2.la/';
        } else if (decodedTarget.includes('molystream.') || /\/sheila_\d+\.(?:png|jpe?g|ts|m4s)/i.test(decodedTarget)) {
          ref = 'https://dbx.molystream.org/';
        } else if (decodedTarget.includes('d1iz-b0ok') || decodedTarget.includes('dizibak') || /\/player-\d+\.jpe?g(?:[?#]|$)/i.test(decodedTarget)) {
          ref = 'https://player.dizibak.net/';
        } else if (decodedTarget.includes('.xyz') || decodedTarget.includes('/file/snw') || decodedTarget.includes('4astras') || decodedTarget.includes('saf45sfa') || decodedTarget.includes('4sa') || decodedTarget.includes('7862564') || decodedTarget.includes('959565') || decodedTarget.includes('45464654')) {
          ref = '';
        }
      }

      let targetOrigin = '';
      try {
        if (ref) targetOrigin = new URL(ref).origin;
      } catch (_) {}

      const isRecTv = decodedTarget.includes('prectv') || 
                      decodedTarget.includes('mariuannastluisborg') || 
                      decodedTarget.includes('moveonjoy') || 
                      (ref && ref.includes('prectv'));
      // M3U listelerindeki #EXTVLCOPT:http-user-agent degerleri kanalla gelir
      // (?ua=). Tarayici hls.js/mpegts.js User-Agent i degistiremez (forbidden
      // header) -> proxy tarafinda uygulanmasi gerekir. Origin yalnizca kaynak
      // bunu acikca verdiyse iletilir; bazi CDN'ler Origin ile 403 dondurur.
      const forcedUa = String(reqUrl.searchParams.get('ua') || '').slice(0, 400);
      const forcedOrigin = String(reqUrl.searchParams.get('origin') || '').slice(0, 400);
      const rawHeadersParam = reqUrl.searchParams.get('headers') || '';
      let spSeed = String(req.headers['x-cp-sp-seed'] || '').trim();
      const extraHeaders = {};
      if (rawHeadersParam) {
        try {
          const parsedH = JSON.parse(rawHeadersParam);
          const forbidden = new Set(['host', 'content-length', 'connection', 'accept-encoding', 'x-cp-sp-seed', 'x-sp']);
          for (const [k, v] of Object.entries(parsedH || {})) {
            if (!k || typeof v !== 'string') continue;
            const lower = k.toLowerCase();
            if (lower === 'x-cp-sp-seed' && !spSeed) {
              spSeed = v.trim();
              continue;
            }
            if (forbidden.has(lower)) continue;
            extraHeaders[k] = v;
          }
        } catch (_) {}
      }

      if (!ref && (extraHeaders['Referer'] || extraHeaders['referer'])) {
        ref = extraHeaders['Referer'] || extraHeaders['referer'];
      }
      const clientUa = String(req.headers['user-agent'] || '').trim();
      const browserClientUa = /^Mozilla\/5\.0/i.test(clientUa) ? clientUa : '';
      const ua = forcedUa
        || extraHeaders['User-Agent']
        || extraHeaders['user-agent']
        || (isRecTv ? 'okhttp/4.12.0' : (browserClientUa || 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'));

      const upstreamHeaders = {
        ...extraHeaders,
        'User-Agent': ua
      };
      if (forcedOrigin) upstreamHeaders['Origin'] = forcedOrigin;

      let targetPathname = '';
      try { targetPathname = new URL(decodedTarget).pathname; } catch (_) {}
      const isManifestReq = targetPathname.includes('/manifests/');
      let effectiveXSp = '';
      if (spSeed && isManifestReq) {
        const n = Math.floor(Date.now() / 1000);
        const r = Math.floor(2176782336 * Math.random()).toString(36);
        const str = `${spSeed}|${n}|${r}`;
        let t = 2166136261;
        for (let i = 0; i < str.length; i++) {
          t ^= str.charCodeAt(i);
          t = Math.imul(t, 16777619) >>> 0;
        }
        effectiveXSp = `${n}.${r}.${t.toString(16)}`;
        upstreamHeaders['X-Sp'] = effectiveXSp;
      } else if (rawXSp && !spSeed) {
        effectiveXSp = rawXSp;
        upstreamHeaders['X-Sp'] = rawXSp;
      }
      delete upstreamHeaders['X-Cp-Sp-Seed'];
      delete upstreamHeaders['x-cp-sp-seed'];

      if (req.headers.range) {
        upstreamHeaders['Range'] = req.headers.range;
      }

      if (ref) {
        upstreamHeaders['Referer'] = ref;
      }

      let fetchUrl = decodedTarget;
      try {
        fetchUrl = new URL(decodedTarget).href;
      } catch (_) {
        fetchUrl = encodeURI(decodedTarget);
      }

      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type, Authorization, X-Sp');
      res.setHeader('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');

      const isNumericTxtSegment = /(?:\/\d{3,}|\/seg-\d[^/]*)\.txt(?:[?#]|$)/i.test(decodedTarget);
      const isMolystreamPlaylist = /molystream\.[^/]+\/embed\/(?:sheila\/|[^/?#]+\/q\/\d+)/i.test(decodedTarget);
      const isPlaylist = decodedTarget.includes('.m3u8') || isMolystreamPlaylist || (decodedTarget.includes('.txt') && !isNumericTxtSegment) || /\/(?:master|index|playlist|hls|list)(?:[/?#]|$)|\/[ml]\.php(?:[?#]|$)|\/api\/v2\/media\//i.test(decodedTarget);
      const isDirectSegmentUrl = !isPlaylist && (
        isNumericTxtSegment
        || /\/process\/|\/ts\/|\/seg-|\/sheila_\d+\.|\.(?:ts|m4s|mp4|webm|mkv|png|jpe?g|webp|gif|bmp|bin|woff2?|css|js)(?:[?#]|$)/i.test(fetchUrl)
      );
      let upstreamRes = null;
      let text = '';
      let rawBodyBuffer = null;
      let isHls = false;
      let contentType = '';
      let upstreamStatus = 200;
      let finalUpstreamUrl = fetchUrl;

      // 1. Doğrudan Node fetch / DoH+SNI (Windows curl.exe TLS blokajı kaldırıldı)
      // 2. Fallback to native fetch.
      // DIKKAT: text() govdeyi tuketir ve ikili video parcalarini (ornegin
      // text/plain donen MPEG-TS veya .txt uzantili AES segmentleri) UTF-8
      // EF BF BD ile bozar. Bu yuzden ham bayt arrayBuffer olarak okunur ve
      // yalnizca ilk 64 baytta #EXTM3U gorulurse liste sayilir.
      let bodyConsumed = false;
      if (!upstreamHeaders['Cookie'] || !/cf_clearance=/i.test(upstreamHeaders['Cookie'])) {
        const jarC = jarCookieAl(fetchUrl);
        if (jarC) upstreamHeaders['Cookie'] = [upstreamHeaders['Cookie'], jarC].filter(Boolean).join('; ');
      }
      if (!isHls) {
        const clientAbort = new AbortController();
        const onClientClose = () => {
          if (!res.writableEnded) {
            try { clientAbort.abort(); } catch (_) {}
          }
        };
        res.once('close', onClientClose);
        try {
          const fetchTimeoutMs = isDirectSegmentUrl ? 25000 : 12000;
          const reqMethod = req.method === 'HEAD' ? 'HEAD' : 'GET';
          const preferChromiumBridge = Boolean(process.env.CINEPULSE_CHROMIUM_BRIDGE_URL) && (/pichive\.online/i.test(fetchUrl) || /pichive\.online/i.test(ref));

          if (preferChromiumBridge) {
            upstreamRes = await fetchViaChromiumBridge(fetchUrl, reqMethod, upstreamHeaders, fetchTimeoutMs);
            if (!upstreamRes) {
              upstreamRes = await dayanikliFetch(fetchUrl, {
                method: reqMethod,
                headers: upstreamHeaders,
                signal: clientAbort.signal
              }, { deneme: 2, timeoutMs: fetchTimeoutMs, dohFallback: true, curlFallback: false });
            }
          } else {
            try {
              upstreamRes = await dayanikliFetch(fetchUrl, {
                method: reqMethod,
                headers: upstreamHeaders,
                signal: clientAbort.signal
              }, { deneme: 2, timeoutMs: fetchTimeoutMs, dohFallback: true, curlFallback: false });
            } catch (_) {
              upstreamRes = null;
            }
            if ((!upstreamRes || upstreamRes.status === 403 || upstreamRes.status === 503) && process.env.CINEPULSE_CHROMIUM_BRIDGE_URL) {
              try {
                const bridgeRes = await fetchViaChromiumBridge(fetchUrl, reqMethod, upstreamHeaders, fetchTimeoutMs);
                if (bridgeRes) {
                  try {
                    if (upstreamRes?.body && typeof upstreamRes.body.cancel === 'function') {
                      upstreamRes.body.cancel().catch(() => {});
                    }
                  } catch (_) {}
                  upstreamRes = bridgeRes;
                }
              } catch (_) {}
            }
          }

          if (upstreamRes) {
            upstreamStatus = upstreamRes.status;
            contentType = upstreamRes.headers.get('content-type') || '';
            const rawFinalUrl = upstreamRes.headers.get('x-cp-final-url') || upstreamRes.url || '';
            finalUpstreamUrl = /^https?:\/\//i.test(rawFinalUrl) ? rawFinalUrl : fetchUrl;

            const ctLower = contentType.toLowerCase();
            if (isPlaylist || (!isDirectSegmentUrl && (ctLower.includes('mpegurl') || ctLower.includes('text/plain')))) {
              rawBodyBuffer = Buffer.from(await upstreamRes.arrayBuffer());
              bodyConsumed = true;
              const prefix = rawBodyBuffer.subarray(0, 64).toString('utf8').replace(/^\uFEFF/, '').trimStart();
              if (prefix.startsWith('#EXTM3U')) {
                text = rawBodyBuffer.toString('utf8');
                isHls = true;
                rawBodyBuffer = null;
              }
            }
          }
        } catch (_) {
          upstreamRes = null;
        }
      }

      // 3. Handle HLS playlist rewriting
      if (isHls) {
        const forceProxyAll = reqUrl.searchParams.get('live') === '1';
        const prewarmHosts = new Set();
        const rewritten = text.split('\n').map(line => {
          let currentLine = line;
          const trimmed = currentLine.trim();
          if (!trimmed) return line;

          if (trimmed.includes('URI="')) {
            currentLine = currentLine.replace(/URI="([^"]+)"/g, (m, u) => {
              let fullU;
              try { fullU = new URL(u, finalUpstreamUrl).href; } catch (_) { return m; }
              const childRef = fullU.includes('dizisol.com') ? 'https://dizisol.com/' : (fullU.includes('ag2m4') || fullU.includes('uk-traffic-076') ? 'https://x.ag2m4.cfd/' : (fullU.includes('fastplay.mom') ? 'https://fastplay.mom/' : ref));
              const xspParam = rawXSp ? `&xsp=${encodeURIComponent(rawXSp)}` : '';
              const originParam = forcedOrigin ? `&origin=${encodeURIComponent(forcedOrigin)}` : '';
              const uaParam = forcedUa ? `&ua=${encodeURIComponent(forcedUa)}` : '';
              const headersParam = rawHeadersParam ? `&headers=${encodeURIComponent(rawHeadersParam)}` : '';
              return `URI="/api/hls_proxy?url=${encodeURIComponent(fullU)}&ref=${encodeURIComponent(childRef)}${forceProxyAll ? '&live=1' : ''}${xspParam}${originParam}${uaParam}${headersParam}${gatewayTokenQuery()}"`;
            });
          }

          if (trimmed.startsWith('#')) return currentLine;

          let fullLineUrl;
          try {
            const parsedLineUrl = new URL(trimmed, finalUpstreamUrl);
            fullLineUrl = parsedLineUrl.href;
            if (prewarmHosts.size < 30 && parsedLineUrl.hostname) prewarmHosts.add(parsedLineUrl.hostname);
          } catch (_) { return line; }

          const isDizisolPlaylist = fullLineUrl.includes('dizisol.com') &&
            !fullLineUrl.includes('/ts?') && !fullLineUrl.includes('/ts/');
          const isDramalarCdn = /^https?:\/\/cdn\.dramalar\.com(?:[/:?#]|$)/i.test(fullLineUrl);
          const needsProxy = forceProxyAll || Boolean(ref) || Boolean(forcedUa) || Boolean(forcedOrigin) || Boolean(rawHeadersParam) || isDizisolPlaylist || isDramalarCdn || /(?:prectv|hdfilmcehennemi|filmmakinesi|closeload|rapidrame|byse|filemoon|daioncdn|ercdn|fastplay\.mom|pichive\.online|pichive)/i.test(ref) || /(?:uk-traffic-076|ag2m4|playmix|hdfilmcehennemi|filmmakinesi|closeload|rapidrame|byse|filemoon|sprintcdn|edgeon|mariuannastluisborg|moveonjoy|daioncdn|ercdn|pichive\.online|pichive)/i.test(fullLineUrl);
          if (
            !needsProxy &&
            (
            /\.(ts|jpg|jpeg|png|m4s|mp4)($|\?)/i.test(fullLineUrl) ||
            fullLineUrl.includes('dizisol.com/ts') ||
            fullLineUrl.includes('/ts?') ||
            fullLineUrl.includes('/ts/') ||
            fullLineUrl.includes('?seg=') ||
            fullLineUrl.includes('&seg=') ||
            fullLineUrl.includes('/seg-') ||
            fullLineUrl.includes('/thumbnail-') ||
            fullLineUrl.includes('nodedatastream.top') ||
            fullLineUrl.includes('storagegridlink.top') ||
            (
              !fullLineUrl.includes('uk-traffic-076.com') &&
              !fullLineUrl.includes('ag2m4') &&
              (
                fullLineUrl.includes('superadjacentsoddenly.xyz') ||
                fullLineUrl.includes('cdnimages') ||
                fullLineUrl.includes('vidmixi.com/m3u') ||
                fullLineUrl.includes('pics/hls2')
              )
            ))
          ) {
            return fullLineUrl;
          }

          const childRef = fullLineUrl.includes('dizisol.com') ? 'https://dizisol.com/' : (fullLineUrl.includes('ag2m4') || fullLineUrl.includes('uk-traffic-076') ? 'https://x.ag2m4.cfd/' : (fullLineUrl.includes('fastplay.mom') ? 'https://fastplay.mom/' : ref));
          const xspParam = rawXSp ? `&xsp=${encodeURIComponent(rawXSp)}` : '';
          const originParam = forcedOrigin ? `&origin=${encodeURIComponent(forcedOrigin)}` : '';
          const uaParam = forcedUa ? `&ua=${encodeURIComponent(forcedUa)}` : '';
          const headersParam = rawHeadersParam ? `&headers=${encodeURIComponent(rawHeadersParam)}` : '';
          return `/api/hls_proxy?url=${encodeURIComponent(fullLineUrl)}&ref=${encodeURIComponent(childRef)}${forceProxyAll ? '&live=1' : ''}${xspParam}${originParam}${uaParam}${headersParam}${gatewayTokenQuery()}`;
        }).join('\n');

        // Pre-warm DNS for rotating multi-host segment CDNs (e.g. Pulse Box db*.xyz)
        if (prewarmHosts.size > 1) {
          for (const h of prewarmHosts) {
            try { dns.lookup(h, { family: 4 }, () => {}); } catch (_) {}
          }
        }

        if (/blueflix\.top/i.test(finalUpstreamUrl)) {
          // blueflix.top master listelerinde 1080p segment start_time (1.483s) audio_tur (1.400s)
          // ile kaydigi icin tek karede donma yapiyor; 720p (1.400s) one alinir ve bastaki
          // gereksiz #EXT-X-DISCONTINUITY kaldirilir.
          const linesOut = rewritten.split('\n');
          const streamBlocks = [];
          const otherLines = [];
          for (let li = 0; li < linesOut.length; li++) {
            const lt = linesOut[li].trim();
            if (lt.startsWith('#EXT-X-STREAM-INF') && li + 1 < linesOut.length && !linesOut[li + 1].trim().startsWith('#')) {
              streamBlocks.push([linesOut[li], linesOut[li + 1]]);
              li += 1;
            } else if (lt === '#EXT-X-DISCONTINUITY' && otherLines.filter((x) => x.trim() && !x.trim().startsWith('#')).length === 0) {
              // ilk segment oncesi bos discontinuity etiketini atla
            } else {
              otherLines.push(linesOut[li]);
            }
          }
          if (streamBlocks.length >= 2) {
            streamBlocks.sort((a, b) => {
              const a720 = /720/.test(a[0]) ? 0 : 1;
              const b720 = /720/.test(b[0]) ? 0 : 1;
              return a720 - b720;
            });
            const finalText = [...otherLines, ...streamBlocks.flat()].join('\n');
            res.writeHead(upstreamStatus || 200, {
              'Content-Type': 'application/vnd.apple.mpegurl',
              'Access-Control-Allow-Origin': '*',
              'Cache-Control': 'no-cache'
            });
            res.end(finalText);
            return;
          }
          res.writeHead(upstreamStatus || 200, {
            'Content-Type': 'application/vnd.apple.mpegurl',
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'no-cache'
          });
          res.end(otherLines.join('\n'));
          return;
        }

        res.writeHead(upstreamStatus || 200, {
          'Content-Type': 'application/vnd.apple.mpegurl',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-cache'
        });
        res.end(rewritten);
        return;
      }

      // 4. Handle binary streaming (video segments: .ts, .m4s, etc.)
      if (rawBodyBuffer) {
        if (!res.writableEnded && !res.headersSent) {
          let outContentType = contentType || 'application/octet-stream';
          const outCtLow = outContentType.toLowerCase();
          if ((rawBodyBuffer.length >= 188 && rawBodyBuffer[0] === 0x47 && (outCtLow.includes('text/plain') || outCtLow.includes('mpegurl') || outCtLow.startsWith('image/'))) || isNumericTxtSegment) {
            outContentType = 'video/mp2t';
          }
          const outHeaders = {
            'Content-Type': outContentType,
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
            'Accept-Ranges': upstreamRes?.headers?.get('accept-ranges') || 'bytes',
            'Cache-Control': upstreamStatus >= 400 ? 'no-store' : (isDirectSegmentUrl ? 'public, max-age=86400, immutable' : 'no-cache'),
            'Content-Length': String(rawBodyBuffer.length)
          };
          const contentRange = upstreamRes?.headers?.get('content-range');
          if (contentRange) outHeaders['Content-Range'] = contentRange;
          res.writeHead(upstreamStatus || 200, outHeaders);
        }
        if (!res.writableEnded) res.end(req.method === 'HEAD' ? undefined : rawBodyBuffer);
        return;
      }
      if (upstreamRes && !bodyConsumed && (upstreamRes.body || req.method === 'HEAD')) {
        const isMkv = contentType.includes('matroska') || decodedTarget.includes('.mkv');
        const ctLow = contentType.toLowerCase();
        const isSpoofedSeg = isDirectSegmentUrl && (ctLow.includes('text/plain') || ctLow.includes('mpegurl') || ctLow.startsWith('image/'));
        const finalContentType = isMkv ? 'video/mp4' : (isSpoofedSeg ? 'video/mp2t' : (contentType || 'video/mp2t'));
        const headers = {
          'Content-Type': finalContentType,
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Headers': 'Range, Content-Type, Authorization',
          'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
          'Accept-Ranges': upstreamRes.headers.get('accept-ranges') || 'bytes',
          'Cache-Control': upstreamRes.status >= 400 ? 'no-store' : 'public, max-age=86400, immutable'
        };
        const contentEncoding = upstreamRes.headers.get('content-encoding');
        const contentLength = upstreamRes.headers.get('content-length');
        if (contentLength && !contentEncoding) headers['Content-Length'] = contentLength;
        const contentRange = upstreamRes.headers.get('content-range');
        if (contentRange) headers['Content-Range'] = contentRange;

        try {
          if (!res.headersSent) res.writeHead(upstreamRes.status, headers);
          if (req.method === 'HEAD' || !upstreamRes.body) {
            res.end();
            return;
          }
          const stream = Readable.fromWeb(upstreamRes.body);
          stream.on('error', () => { if (!res.writableEnded) res.end(); });
          res.once('close', () => { if (!res.writableEnded) { try { stream.destroy(); } catch (_) {} } });
          stream.pipe(res);
        } catch (_) {
          if (!res.writableEnded) res.end();
        }
        return;
      }

      // 5. Fallback: stream binary segment via curl spawn (bypasses ECONNRESET on HTTP/2-only CDNs)
      const curlArgs = ['-s', '--fail', '-L', '-4', '--connect-timeout', '8', '--max-time', '25', '--tlsv1.2'];
      if (ua) curlArgs.push('-A', ua);
      if (ref) curlArgs.push('-e', ref);
      if (forcedOrigin) curlArgs.push('-H', `Origin: ${forcedOrigin}`);
      if (upstreamHeaders['Cookie']) curlArgs.push('-H', `Cookie: ${upstreamHeaders['Cookie']}`);
      if (req.headers.range) curlArgs.push('-H', `Range: ${req.headers.range}`);
      curlArgs.push(fetchUrl);

      // Wait for output before claiming success: Wine may have no curl.exe.
      const curlProc = spawn('curl', curlArgs);
      let started = false;
      const fail = (message) => {
        console.warn('[MediaServer] curl fallback:', message);
        if (res.writableEnded || res.destroyed) return;
        if (started) { res.destroy(new Error(message)); return; }
        res.writeHead(502, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ error: 'Media transport failed', detail: message }));
      };
      curlProc.stdout.once('data', (chunk) => {
        started = true;
        res.writeHead(200, {
          'Content-Type': 'video/mp2t',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store'
        });
        res.write(chunk);
        curlProc.stdout.pipe(res);
      });
      curlProc.on('error', (err) => fail(err.code === 'ENOENT'
        ? 'curl is unavailable. Install curl or choose another source.' : err.message));
      curlProc.on('close', (code) => {
        if (code !== 0 || !started) fail(`curl exited without playable media (code ${code})`);
      });
      res.on('close', () => curlProc.kill());
      return;
    } catch (err) {
      console.error('[MediaServer] HLS Proxy error:', err.message);
      if (!res.writableEnded && !res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end(`HLS Proxy Error: ${err.message}`);
      } else if (!res.writableEnded) {
        try { res.end(); } catch (_) {}
      }
    }
    return;
  }

  // ============ MKV → MP4 Remux Streaming Endpoint ============
  // Remuxes Matroska (MKV) files to fragmented MP4 on-the-fly using ffmpeg copy
  // codecs (no re-encoding). This allows Chromium to play H.264 streams that are
  // wrapped in an MKV container, which Chromium cannot natively open.
  if (reqUrl.pathname === '/mkv_stream' || reqUrl.pathname === '/api/mkv_stream') {
    const rawTarget = reqUrl.searchParams.get('url') || '';
    const rawRef = reqUrl.searchParams.get('ref') || '';

    if (!rawTarget) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('Missing url param');
      return;
    }

    if (!_ffmpegBin) {
      res.writeHead(503, { 'Content-Type': 'text/plain' });
      res.end('ffmpeg not available');
      return;
    }

    let decodedTarget;
    try { decodedTarget = decodeURIComponent(rawTarget); } catch (_) { decodedTarget = rawTarget; }

    if (!isSafePublicUrl(decodedTarget)) {
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('Target blocked');
      return;
    }

    try {
      const ffArgs = [
        '-hide_banner', '-loglevel', 'error',
        '-headers', rawRef ? `Referer: ${rawRef}\r\nUser-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36\r\n` : 'User-Agent: Mozilla/5.0\r\n',
        '-i', decodedTarget,
        '-c', 'copy',
        '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
        '-f', 'mp4',
        'pipe:1'
      ];

      res.setHeader('Content-Type', 'video/mp4');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Transfer-Encoding', 'chunked');
      res.setHeader('Cache-Control', 'no-cache');
      res.writeHead(200);

      const ffProc = spawn(_ffmpegBin, ffArgs, { stdio: ['ignore', 'pipe', 'ignore'] });
      ffProc.stdout.pipe(res);

      req.on('close', () => {
        try { ffProc.kill('SIGTERM'); } catch (_) {}
      });
      res.on('close', () => {
        try { ffProc.kill('SIGTERM'); } catch (_) {}
      });

      ffProc.on('error', (err) => {
        console.error('[mkv_stream] ffmpeg error:', err.message);
        if (!res.writableEnded) res.end();
      });
      ffProc.on('exit', () => {
        if (!res.writableEnded) res.end();
      });
    } catch (err) {
      console.error('[mkv_stream] Error:', err.message);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
      }
      if (!res.writableEnded) res.end(`Error: ${err.message}`);
    }
    return;
  }

  // ============ Torrent Streaming Endpoint ============
  if (reqUrl.pathname.startsWith('/torrent/')) {
    const infoHash = decodeURIComponent(reqUrl.pathname.replace('/torrent/', '')).trim().toLowerCase();
    if (!infoHash || infoHash.length < 10) {
      res.writeHead(400, { 'Content-Type': 'text/plain' });
      res.end('Invalid infoHash');
      return;
    }
    const rawFi = reqUrl.searchParams.get('fi');
    const fileIdx = rawFi !== null && /^\d+$/.test(rawFi) ? Number(rawFi) : -1;
    const wantTranscode = reqUrl.searchParams.get('transcode') === '1';

    try {
      const { file } = await getTorrentVideoFile(infoHash, fileIdx);
      const fileSize = file.length;
      const ext = path.extname(file.name).toLowerCase();
      const webPlayable = isWebPlayableTorrentFile(file.name);

      if ((wantTranscode || !webPlayable) && _ffmpegBin) {
        const isHevc = /(?:h\.?265|hevc|x265|dvh1|hev1)/i.test(file.name);
        try { file.select(); } catch (_) {}
        const srcStream = file.createReadStream();
        const ffArgs = [
          '-hide_banner', '-loglevel', 'error',
          '-fflags', '+nobuffer+genpts',
          '-analyzeduration', '1500000',
          '-probesize', '1500000',
          '-i', 'pipe:0',
          ...(isHevc ? ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '24'] : ['-c:v', 'copy']),
          '-c:a', 'aac', '-b:a', '128k',
          '-flush_packets', '1',
          '-movflags', 'frag_keyframe+empty_moov+default_base_moof',
          '-f', 'mp4',
          'pipe:1'
        ];
        const ffProc = spawn(_ffmpegBin, ffArgs, { stdio: ['pipe', 'pipe', 'pipe'] });
        let started = false;
        let finished = false;
        let stderrTail = '';
        let lastChunkAt = Date.now();
        ffProc.stderr.on('data', (chunk) => {
          stderrTail = (stderrTail + chunk.toString('utf8')).slice(-512);
        });
        const cleanup = () => {
          clearInterval(stallGuard);
          try { srcStream.destroy(); } catch (_) {}
          try { ffProc.kill('SIGTERM'); } catch (_) {}
        };
        const failBeforeStart = (statusCode, reason) => {
          if (finished) return;
          finished = true;
          cleanup();
          if (!res.headersSent && !res.writableEnded) {
            res.writeHead(statusCode, {
              'Content-Type': 'application/json',
              'Access-Control-Allow-Origin': '*',
              'Cache-Control': 'no-store'
            });
            res.end(JSON.stringify({ error: reason, detail: stderrTail.trim() || undefined }));
          } else if (!res.writableEnded) {
            try { res.end(); } catch (_) {}
          }
        };
        const stallGuard = setInterval(() => {
          const limit = started ? 20_000 : 45_000;
          if (Date.now() - lastChunkAt > limit) {
            failBeforeStart(504, 'Torrent akışı zaman aşımına uğradı veya dönüştürülemedi');
          }
        }, 3000);
        srcStream.on('data', () => { lastChunkAt = Date.now(); });
        srcStream.pipe(ffProc.stdin);
        ffProc.stdout.once('data', (firstChunk) => {
          if (finished || res.writableEnded || res.destroyed) return;
          started = true;
          lastChunkAt = Date.now();
          res.writeHead(200, {
            'Access-Control-Allow-Origin': '*',
            'Content-Type': 'video/mp4',
            'Accept-Ranges': 'none',
            'Transfer-Encoding': 'chunked',
            'Cache-Control': 'no-cache'
          });
          res.write(firstChunk);
          ffProc.stdout.pipe(res);
        });
        req.on('close', () => { finished = true; cleanup(); });
        res.on('close', () => { finished = true; cleanup(); });
        srcStream.on('error', (err) => {
          if (!started) failBeforeStart(502, `Torrent okuma hatası: ${err.message}`);
          else { cleanup(); if (!res.writableEnded) res.end(); }
        });
        ffProc.stdin.on('error', () => {});
        ffProc.on('error', (err) => failBeforeStart(502, `ffmpeg başlatılamadı: ${err.message}`));
        ffProc.on('exit', (code) => {
          if (!started) {
            failBeforeStart(504, `Torrent dönüştürme başarısız oldu (kod ${code ?? '?'})`);
          } else {
            finished = true;
            clearInterval(stallGuard);
            if (!res.writableEnded) res.end();
          }
        });
        return;
      }

      if (!webPlayable && wantTranscode && !_ffmpegBin) {
        res.writeHead(415, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify({ error: 'ffmpeg unavailable for MKV/HEVC torrent stream' }));
        return;
      }

      const contentType = MIME_TYPES[ext] || 'video/mp4';
      const range = req.headers.range;
      const attachReadStallWatch = (stream) => {
        let lastChunkAt = Date.now();
        const timer = setInterval(() => {
          if (Date.now() - lastChunkAt > 20_000) {
            clearInterval(timer);
            try { stream.destroy(new Error('Torrent read stall (20s)')); } catch (_) {}
          }
        }, 3000);
        stream.on('data', () => { lastChunkAt = Date.now(); });
        stream.on('close', () => clearInterval(timer));
        stream.on('end', () => clearInterval(timer));
        stream.on('error', () => clearInterval(timer));
        return timer;
      };

      if (range) {
        const parts = range.replace(/bytes=/, '').split('-');
        const start = parts[0] ? parseInt(parts[0], 10) : 0;
        const rawEnd = parts[1] ? parseInt(parts[1], 10) : Math.min(start + 5 * 1024 * 1024, fileSize - 1);
        const end = Math.min(Number.isFinite(rawEnd) ? rawEnd : fileSize - 1, fileSize - 1);

        if (!Number.isFinite(start) || start < 0 || start >= fileSize || end < start) {
          res.writeHead(416, {
            'Access-Control-Allow-Origin': '*',
            'Content-Range': `bytes */${fileSize}`
          });
          res.end();
          return;
        }

        const chunksize = (end - start) + 1;
        const stream = file.createReadStream({ start, end });
        attachReadStallWatch(stream);

        res.writeHead(206, {
          'Access-Control-Allow-Origin': '*',
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': chunksize,
          'Content-Type': contentType
        });

        req.on('close', () => { try { stream.destroy(); } catch (_) {} });
        stream.pipe(res);
        stream.on('error', (err) => {
          console.error('[MediaServer] Stream error:', err.message);
          if (!res.headersSent) res.writeHead(500);
          res.end();
        });
      } else {
        res.writeHead(200, {
          'Access-Control-Allow-Origin': '*',
          'Content-Length': fileSize,
          'Accept-Ranges': 'bytes',
          'Content-Type': contentType
        });
        const stream = file.createReadStream();
        attachReadStallWatch(stream);
        req.on('close', () => { try { stream.destroy(); } catch (_) {} });
        stream.pipe(res);
        stream.on('error', (err) => {
          console.error('[MediaServer] Stream error:', err.message);
          res.end();
        });
      }
    } catch (err) {
      console.error('[MediaServer] Torrent error:', err.message);
      res.writeHead(500, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // ============ Torrent Status Check (Non-Blocking) ============
  if (reqUrl.pathname.startsWith('/torrent-check/')) {
    const infoHash = decodeURIComponent(reqUrl.pathname.replace('/torrent-check/', '')).trim().toLowerCase();
    if (!infoHash || infoHash.length < 10) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ready: false, error: 'Invalid infoHash' }));
      return;
    }
    const rawFi = reqUrl.searchParams.get('fi');
    const fileIdx = rawFi !== null && /^\d+$/.test(rawFi) ? Number(rawFi) : -1;

    const cachedErr = torrentErrors.get(infoHash);
    if (cachedErr && Date.now() - cachedErr.ts < TORRENT_ERROR_TTL_MS) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ready: false, error: cachedErr.error }));
      return;
    }

    // If already in cache and ready, return immediately
    if (torrentCache.has(infoHash)) {
      const entry = torrentCache.get(infoHash);
      entry.lastAccess = Date.now();
      const videoFile = getLargestVideoFile(entry.torrent, fileIdx);
      if (videoFile) {
        const playable = isWebPlayableTorrentFile(videoFile.name);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          ready: true,
          name: entry.torrent.name,
          videoFile: videoFile.name,
          sizeMb: (videoFile.length / 1024 / 1024).toFixed(1),
          progress: (entry.torrent.progress * 100).toFixed(1) + '%',
          downloadSpeed: Math.round(entry.torrent.downloadSpeed / 1024) + ' KB/s',
          peers: entry.torrent.numPeers,
          playable,
          needsTranscode: !playable,
          ffmpegAvailable: Boolean(_ffmpegBin)
        }));
        return;
      }
    }

    // Not ready yet - check if client is currently fetching peers
    const existing = wtClient ? wtClient.get(infoHash) : null;
    const currentPeers = existing ? (existing.numPeers || 0) : 0;
    const existingVideo = (existing && existing.files && existing.files.length > 0)
      ? getLargestVideoFile(existing, fileIdx)
      : null;

    if (existingVideo) {
      torrentErrors.delete(infoHash);
      torrentCache.set(infoHash, { torrent: existing, lastAccess: Date.now() });
      const playable = isWebPlayableTorrentFile(existingVideo.name);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ready: true,
        name: existing.name,
        videoFile: existingVideo.name,
        sizeMb: (existingVideo.length / 1024 / 1024).toFixed(1),
        progress: (existing.progress * 100).toFixed(1) + '%',
        downloadSpeed: Math.round(existing.downloadSpeed / 1024) + ' KB/s',
        peers: currentPeers,
        playable,
        needsTranscode: !playable,
        ffmpegAvailable: Boolean(_ffmpegBin)
      }));
      return;
    }

    if (existing) {
      const meta = torrentMeta.get(infoHash);
      const elapsed = meta ? Date.now() - meta.startedAt : 0;
      if (elapsed >= TORRENT_PEERS_STALL_MS && currentPeers <= 1 && (!existing.files || existing.files.length === 0)) {
        const msg = `Torrent eşleri bulunamadığı için hata (${currentPeers} peer, ${Math.round(elapsed / 1000)}s)`;
        torrentErrors.set(infoHash, { error: msg, ts: Date.now() });
        try { existing.destroy(); } catch (_) {}
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ready: false, error: msg }));
        return;
      }
    }

    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      ready: false,
      starting: true,
      peers: currentPeers,
      message: currentPeers > 0 ? `${currentPeers} peer ile bağlanılıyor...` : 'Torrent başlatılıyor...'
    }));

    // Start loading in background (fire and forget - cache will be populated)
    getTorrentVideoFile(infoHash, fileIdx).catch(err => {
      torrentErrors.set(infoHash, { error: err?.message || 'Torrent başlatılamadı', ts: Date.now() });
      console.log(`[MediaServer] Background torrent load: ${err.message}`);
    });
    return;
  }

  // ============ Local File Listing ============
  if (reqUrl.pathname === '/api/list') {
    try {
      const files = fs.readdirSync(MEDIA_DIR);
      const videoFiles = files.filter(f => /\.(mp4|mkv|webm|m3u8)$/i.test(f)).map(name => {
        const stats = fs.statSync(path.join(MEDIA_DIR, name));
        return { name, sizeMb: (stats.size / (1024 * 1024)).toFixed(2), url: `/stream/${encodeURIComponent(name)}` };
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ count: videoFiles.length, videos: videoFiles }));
    } catch (e) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: e.message }));
    }
    return;
  }

  // ============ Local File Streaming ============
  if (reqUrl.pathname.startsWith('/stream/')) {
    const filename = decodeURIComponent(reqUrl.pathname.replace('/stream/', ''));
    const filePath = path.resolve(MEDIA_DIR, filename);
    const mediaRoot = path.resolve(MEDIA_DIR) + path.sep;

    if (!filePath.startsWith(mediaRoot) || !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Video not found on server');
      return;
    }

    const stat = fs.statSync(filePath);
    const fileSize = stat.size;
    const range = req.headers.range;
    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    if (range) {
      const parts = range.replace(/bytes=/, '').split('-');
      const start = parseInt(parts[0], 10);
      const end = parts[1] ? parseInt(parts[1], 10) : fileSize - 1;
      if (start >= fileSize) { res.writeHead(416, { 'Content-Range': `bytes */${fileSize}` }); res.end(); return; }
      const chunksize = (end - start) + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes', 'Content-Length': chunksize, 'Content-Type': contentType
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { 'Content-Length': fileSize, 'Accept-Ranges': 'bytes', 'Content-Type': contentType });
      fs.createReadStream(filePath).pipe(res);
    }
    return;
  }

  // ============ Health Check ============
  if (reqUrl.pathname === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', webtorrent: !!wtClient }));
    return;
  }

  // ============ Servis Dizini (yalnızca kök yollar) ============
  // Bilinmeyen her yola 200 + sahte "ok" gövdesi dönmek hatayı gizliyordu:
  // epgService /api/epg isteyince 200 alıyor, "data.channels" olmadığı için
  // sessizce boş kalıyor ve /epg-data.json yedeğine DÜŞMÜYORDU (yedek yalnızca
  // !res.ok'da tetikleniyor). fanartService de boşuna istek atıyordu.
  // Doğru davranış: bilinmeyen yol -> 404.
  if (reqUrl.pathname === '/' || reqUrl.pathname === '/api' || reqUrl.pathname === '/api/') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'ok',
      name: 'CinePulse Autonomous Media Server',
      webtorrent: !!wtClient,
      endpoints: {
        '/torrent/:infoHash': 'Stream torrent as HTTP video',
        '/torrent-check/:infoHash': 'Check torrent download status',
        '/health': 'Health check',
        '/api/list': 'List local videos',
        '/stream/:filename': 'Stream local files',
        '/api/hls_proxy': 'HLS/MPEG-TS proxy (?url=&ref=&ua=&live=1)',
        '/api/live_sources': 'Canli TV kaynak listesi (?src=kral|turhan|all)',
        '/api/proxy': 'Genel amacli upstream proxy'
      }
    }));
    return;
  }

  /* ── SAĞLAYICI ROTA KÖPRÜSÜ (masaüstü ↔ web/mobil parite) ────────────────
     Çekirdeklerin `/api/<kod>/...` göreli isteklerini native-routes.json
     tablosundan hedef siteye taşır. Web'de cf/provider-routes.js, Android'de
     NativeMediaGateway aynı tabloyu kullanır; masaüstünde bu handler eksik
     olduğu için aynı çekirdek 404 alıp 0 kaynak dönüyordu (inceleme #2).
     Medya akışı buradan geçmez; yalnız API/HTML yanıtları taşınır. */
  if (reqUrl.pathname.startsWith('/api/')) {
    const hedef = saglayiciRotaCoz(reqUrl.pathname, reqUrl.search);
    if (hedef) {
      try {
        // Yerel gateway jetonu upstream'e SIZMAZ.
        const sorgu = new URLSearchParams(hedef.sorgu || '');
        sorgu.delete('__cp_token');
        const temizSorgu = sorgu.toString() ? `?${sorgu.toString()}` : '';
        let govde;
        if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
          govde = await saglayiciGovdesiniOku(req);
        }
        const basliklar = saglayiciBasliklari(hedef.konf, {
          'content-type': req.headers['content-type'],
          'x-requested-with': req.headers['x-requested-with'],
          'cf-control': req.headers['cf-control'],
          language: req.headers['language'],
          site: req.headers['site'],
          device: req.headers['device'],
        });
        const { cevap, hata } = await saglayiciIstekDene({
          adaylar: hedef.adaylar,
          yol: hedef.yol,
          sorgu: temizSorgu,
          method: req.method === 'HEAD' ? 'GET' : req.method,
          basliklar,
          govde,
        });
        if (!cevap) {
          res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({
            success: false,
            error: 'upstream-unreachable',
            detail: String((hata && hata.message) || hata || 'tüm alan adları düştü').slice(0, 120)
          }));
          return;
        }
        const icerikTipi = cevap.headers.get('content-type') || 'application/octet-stream';
        const govdeTamponu = req.method === 'HEAD' ? null : Buffer.from(await cevap.arrayBuffer());
        res.writeHead(cevap.status, {
          'Content-Type': icerikTipi,
          ...(govdeTamponu ? { 'Content-Length': govdeTamponu.length } : {}),
          'X-Upstream-URL': String(cevap.url || '').slice(0, 300),
        });
        res.end(govdeTamponu || undefined);
        return;
      } catch (hata) {
        res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ success: false, error: 'provider-bridge-error', detail: String(hata && hata.message || hata).slice(0, 120) }));
        return;
      }
    }
  }

  // Bilinmeyen yol -> 404 (istemcinin yedek zincirini çalıştırması için şart)
  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found', path: reqUrl.pathname }));
});

server.on('error', (err) => {
  // Kullanici portla ugrasmasin: EADDRINUSE ozel ele alinir.
  // Saglikli baska ornek varsa sessizce ona birak (main reuse eder);
  // degilse anlasilir logla cik, main otomatik temizleyip retry eder.
  if (err && err.code === 'EADDRINUSE') {
    console.error(`[MediaServer] ❌ Port ${PORT} dolu. /health yoklaniyor...`);
    const probe = http.get(`http://127.0.0.1:${PORT}/health`, { timeout: 2000 }, (res) => {
      res.resume();
      if (res.statusCode === 200) {
        console.error('[MediaServer] Saglikli baska ornek var, bu kopya kapaniyor (reuse).');
        process.exit(0);
      } else {
        console.error(`[MediaServer] Port dolu ama sagliksiz (HTTP ${res.statusCode}). Zombie olabilir.`);
        process.exit(3);
      }
    });
    probe.on('error', () => {
      console.error('[MediaServer] Port dolu ve /health cevap vermiyor (zombie/oldurulmemis surec). Exit 3.');
      process.exit(3);
    });
    probe.on('timeout', () => {
      try { probe.destroy(); } catch (_) {}
      console.error('[MediaServer] Port dolu ve /health zaman asimi. Exit 3.');
      process.exit(3);
    });
    return;
  }
  console.error('[MediaServer] fatal server error:', err);
  process.exit(1);
});

server.keepAliveTimeout = 65_000;
server.headersTimeout = 66_000;

server.listen(PORT, '127.0.0.1', () => {
  const activePort = server.address().port;
  console.log(`CINEPULSE_READY:${JSON.stringify({ port: activePort })}`);
  console.log(`[MediaServer] ✅ Active on http://127.0.0.1:${activePort}`);
  console.log(`[MediaServer] 🎬 Torrent streaming: http://127.0.0.1:${activePort}/torrent/<infoHash>`);
  console.log(`[MediaServer] 📁 Local media: ${MEDIA_DIR}`);
  // Bağlantı ısıtma: ilk köprü isteği ~15 sn asılıp düşmesin.
  baglantilariIsit().catch(() => {});
});
