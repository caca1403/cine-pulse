/* ==========================================================================
   CinePulse V4 — Ucretsiz Hugging Face Spaces Docker Sunucusu (Port 7860)
   --------------------------------------------------------------------------
   Cloudflare gerektirmez, kredi karti gerektirmez (2 vCPU, 16 GB RAM).
   Ayni Dizi Motoru + Film Motoru canli GitHub eklenti mantigini sunucuda
   calistirir ve cozulmus akislari bellekte + diskte (/tmp) onbellekler.

   Uclar:
     GET /health
     GET /api/dizi-motoru?tmdb=...&imdb=...&title=...&originalTitle=...&season=1&episode=1
     GET /api/film-motoru?tmdb=...&imdb=...&title=...&originalTitle=...&year=...
   ========================================================================== */

import http from 'node:http';
import fs from 'node:fs';
import * as cheerioNS from 'cheerio-without-node-native';
const cheerio = cheerioNS?.default || cheerioNS;
const NUVIO_TMDB_KEY = process.env.TMDB_API_KEY || '500330721680edb6d5f7f12ba7cd9023';

const PORT = Number(process.env.PORT || 7860);
const REAL_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const PLUGIN_TTL_MS = 6 * 60 * 60 * 1000;
const STREAM_TTL_MS = 30 * 60 * 1000;
const CACHE_FILE = '/tmp/cinepulse-motor-cache.json';

const DIZI_SOURCES = [
  { id: 'diziyou', kod: 'Dizi Motoru · A', url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/diziyou.js', backupUrl: 'https://raw.githubusercontent.com/manitux-app/nuvio-plugins/main/providers/diziyou.js' },
  { id: 'dizimom', kod: 'Dizi Motoru · B', url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/dizimom.js' },
  { id: 'dizibox', kod: 'Dizi Motoru · C', url: 'https://raw.githubusercontent.com/manitux-app/nuvio-plugins/main/providers/dizibox.js', backupUrl: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/ddizibox.js' },
  { id: 'dizibal', kod: 'Dizi Motoru · D', url: 'https://raw.githubusercontent.com/manitux-app/nuvio-plugins/main/providers/dizibal.js', backupUrl: 'https://raw.githubusercontent.com/fmustafayaman/turkish-nuvio/main/providers/dizibal.js' },
];

const FILM_SOURCES = [
  { id: 'setfilmizle', kod: 'Film Motoru · A', url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/setfilmizle.js' },
  { id: 'hdfilmizle', kod: 'Film Motoru · B', url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/hdfilmizle.js' },
  { id: 'fullhdfilmizlesene', kod: 'Film Motoru · C', url: 'https://raw.githubusercontent.com/fmustafayaman/turkish-nuvio/main/providers/fullhdfilm.js' },
  { id: 'dizibal', kod: 'Film Motoru · D', url: 'https://raw.githubusercontent.com/manitux-app/nuvio-plugins/main/providers/dizibal.js', backupUrl: 'https://raw.githubusercontent.com/fmustafayaman/turkish-nuvio/main/providers/dizibal.js' },
];

const pluginCache = new Map();
const streamCache = new Map();

try {
  if (fs.existsSync(CACHE_FILE)) {
    const saved = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
    for (const [k, v] of Object.entries(saved || {})) {
      if (v && Array.isArray(v.streams) && Date.now() - v.at < STREAM_TTL_MS) {
        streamCache.set(k, v);
      }
    }
  }
} catch (_) {}

function persistCache() {
  try {
    const obj = {};
    for (const [k, v] of streamCache.entries()) {
      if (Date.now() - v.at < STREAM_TTL_MS) obj[k] = v;
    }
    fs.writeFileSync(CACHE_FILE, JSON.stringify(obj));
  } catch (_) {}
}

async function serverFetch(url, init = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), Number(init?.timeoutMs) || 12000);
  try {
    return await fetch(url, {
      ...init,
      headers: { 'User-Agent': REAL_UA, ...(init?.headers || {}) },
      redirect: 'follow',
      signal: init?.signal || ctrl.signal,
    });
  } finally {
    clearTimeout(t);
  }
}

function compilePlugin(code) {
  if (!globalThis.TMDB_API_KEY) globalThis.TMDB_API_KEY = NUVIO_TMDB_KEY;
  const mod = { exports: {} };
  const safeRequire = (name) => {
    const n = String(name || '').toLowerCase();
    if (n === 'cheerio' || n === 'cheerio-without-node-native') return cheerio;
    if (n === 'fs') return { existsSync: () => false, readFileSync: () => '' };
    if (n === 'path') return { join: (...p) => p.join('/'), resolve: (...p) => p.join('/') };
    return {};
  };
  const silent = { log: () => {}, info: () => {}, warn: () => {}, error: () => {}, debug: () => {} };
  const fn = new Function(
    'module', 'exports', 'require', 'fetch', 'console', 'TMDB_API_KEY',
    `${code}\n;return (module.exports && typeof module.exports.getStreams === 'function') ? module.exports : (typeof getStreams === 'function' ? { getStreams } : module.exports);`
  );
  const out = fn(mod, mod.exports, safeRequire, serverFetch, silent, NUVIO_TMDB_KEY);
  return out && typeof out.getStreams === 'function' ? out : null;
}

async function loadPlugin(src) {
  const hit = pluginCache.get(src.id);
  if (hit && Date.now() - hit.at < PLUGIN_TTL_MS) return hit.mod;
  for (const u of [src.url, src.backupUrl].filter(Boolean)) {
    try {
      const r = await serverFetch(u, { timeoutMs: 10000 });
      if (!r.ok) continue;
      const code = await r.text();
      const mod = compilePlugin(code);
      if (mod) {
        pluginCache.set(src.id, { at: Date.now(), mod });
        return mod;
      }
    } catch (_) {}
  }
  return null;
}

function normalize(raw, src, motorTipi, idx) {
  const url = String(raw?.url || raw?.streamUrl || '').trim();
  if (!url || !/^https?:\/\//i.test(url)) return null;
  if (/doubleclick|googlesyndication|adserver|\.html?($|\?)/i.test(url)) return null;
  const titleTxt = String(raw?.title || raw?.name || raw?.label || '').trim();
  const qMatch = titleTxt.match(/\b(2160p|4K|1080p|720p|480p|360p)\b/i);
  const quality = String(raw?.quality || (qMatch ? qMatch[1] : '1080p')).toUpperCase().replace('P', 'p');
  const isDual = /çift\s*ses|cift\s*ses|dual|dublaj\s*\+\s*altyaz/i.test(titleTxt);
  const isDub = isDual || /dublaj|tr\s*dub|türkçe\s*ses/i.test(titleTxt);
  const format = /\.mp4(\?|$)/i.test(url) ? 'mp4' : /\.mpd(\?|$)/i.test(url) ? 'mpd' : 'm3u8';
  const displayName = `${src.kod}${idx > 0 ? ` #${idx + 1}` : ''} · ${quality}`;
  return {
    id: `hf_${motorTipi}_${src.id}_${idx}`,
    name: displayName,
    displayName,
    title: `${displayName} · ${isDual ? 'Çift Ses (Dublaj + Altyazı)' : isDub ? 'Türkçe Dublaj' : 'Türkçe Altyazı'}`,
    provider: src.kod,
    motor: motorTipi,
    streamUrl: url,
    url,
    format,
    isHls: format === 'm3u8',
    isDirectVideo: true,
    quality,
    language: isDub ? 'tr-dub' : 'tr-sub',
    dilDurumu: isDual ? 'cift' : isDub ? 'dublaj' : 'altyazi',
    trSes: isDub,
    trAltyazi: isDual || !isDub,
    isDub,
    headers: raw?.headers || { 'User-Agent': REAL_UA },
    subtitles: Array.isArray(raw?.subtitles) ? raw.subtitles : [],
  };
}

async function resolveMotor(motorTipi, sources, { tmdb, season, episode }) {
  const key = `${motorTipi}:${tmdb}:${season}:${episode}`;
  const cached = streamCache.get(key);
  if (cached && Date.now() - cached.at < STREAM_TTL_MS) {
    return { cached: true, streams: cached.streams };
  }
  const seen = new Set();
  const out = [];
  await Promise.all(
    sources.map(async (src) => {
      try {
        const mod = await loadPlugin(src);
        if (!mod) return;
        const raw = await Promise.race([
          mod.getStreams(String(tmdb), motorTipi === 'dizi' ? 'tv' : 'movie', motorTipi === 'dizi' ? Number(season) : undefined, motorTipi === 'dizi' ? Number(episode) : undefined),
          new Promise((r) => setTimeout(() => r([]), 15000)),
        ]);
        for (let i = 0; i < (Array.isArray(raw) ? raw.length : 0); i++) {
          const st = normalize(raw[i], src, motorTipi, i);
          if (st && !seen.has(st.streamUrl)) {
            seen.add(st.streamUrl);
            out.push(st);
          }
        }
      } catch (_) {}
    })
  );
  out.sort((a, b) => (b.isDub ? 1 : 0) - (a.isDub ? 1 : 0));
  if (out.length) {
    streamCache.set(key, { at: Date.now(), streams: out });
    persistCache();
  }
  return { cached: false, streams: out };
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
  });
  res.end(JSON.stringify(data));
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return sendJson(res, 204, {});
  const u = new URL(req.url || '/', `http://localhost:${PORT}`);

  if (u.pathname === '/' || u.pathname === '/health') {
    return sendJson(res, 200, {
      ok: true,
      service: 'cinepulse-hf-motor-server',
      cachedEntries: streamCache.size,
      loadedPlugins: pluginCache.size,
    });
  }

  if (u.pathname === '/api/dizi-motoru' || u.pathname === '/api/film-motoru') {
    const motorTipi = u.pathname === '/api/dizi-motoru' ? 'dizi' : 'film';
    const tmdb = u.searchParams.get('tmdb') || '';
    const season = Number(u.searchParams.get('season') || 1);
    const episode = Number(u.searchParams.get('episode') || 1);
    if (!tmdb) return sendJson(res, 400, { ok: false, error: 'tmdb gerekli' });
    const t0 = Date.now();
    const result = await resolveMotor(motorTipi, motorTipi === 'dizi' ? DIZI_SOURCES : FILM_SOURCES, { tmdb, season, episode });
    return sendJson(res, 200, {
      ok: true,
      motor: motorTipi,
      cached: result.cached,
      ms: Date.now() - t0,
      count: result.streams.length,
      streams: result.streams,
    });
  }

  sendJson(res, 404, { ok: false, error: 'not-found' });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[cinepulse-hf-motor] listening on 0.0.0.0:${PORT}`);
});
