/* ==========================================================================
   CinePulse V4 — Birlesik Canli Eklenti Motoru (Dizi Motoru + Film Motoru)
   --------------------------------------------------------------------------
   Hic sabit HTML scraper yazmadan, aktif acik kaynak Nuvio/Anthology JS
   eklentilerini GitHub'dan canli yukler, izole sandbox icinde CORS'suz
   fetch + saf JS cheerio ile calistirir ve opsiyonel ucretsiz Hugging Face
   Spaces Docker sunucusuyla hibrit onbellek kullanir.

   - Dizi Motoru: dizibox, diziyou, dizimom, dizibal, dizigom (+ hdfc.nl)
   - Film Motoru: fullhdfilmizlesene, dizibal, setfilmizle, hdfilmizle (+ hdfc.nl)
   ========================================================================== */

import * as cheerioNS from 'cheerio-without-node-native';
import {
  cizgimaxGetStreams,
  belgeselxGetStreams,
  roketdiziGetStreams,
  animlandGetStreams,
  dizirollGetStreams,
  sezonlukdiziGetStreams,
  vixolityGetStreams,
  diziyouGetStreams,
  dizimomGetStreams,
  superfilmizleGetStreams,
  dizibalGetStreams,
  hdfilmizlebestGetStreams,
  dizikoreaGetStreams,
  cloverGetStreams,
  dizilabGetStreams,
  hdfilmcehennemi2GetStreams,
  diziizle3GetStreams,
  webteizleGetStreams,
} from './ozelKaynakMotoru.js';
const cheerio = cheerioNS?.default || cheerioNS;
const NUVIO_TMDB_KEY = '500330721680edb6d5f7f12ba7cd9023';

const REAL_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const PLUGIN_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 saat
const STREAM_CACHE_TTL_MS = 10 * 60 * 1000;     // 10 dakika

// Canli dogrulanmis aktif Dizi + Cizgi Dizi + Anime + Belgesel kaynaklari (+ paralel Pulse Prime / hdfilmcehennemi.nl)
// Not: sinemacx yalnizca film sitesidir (dizilerde yanlis film eslestiriyordu), Dizi Motoru'ndan cikarildi.
export const DIZI_MOTORU_KAYNAKLARI = [
  // Birinci sinif canli dogrulanmis Cift Ses / Turkce Dublaj + Altyazi kaynaklari
  {
    id: 'sezonlukdizi',
    kod: 'Pulse Sezon',
    builtin: 'sezonlukdizi',
  },
  {
    id: 'dizilab',
    kod: 'Pulse Atlas',
    builtin: 'dizilab',
  },
  {
    id: 'hdfilmcehennemi2',
    kod: 'Pulse Alfa',
    builtin: 'hdfilmcehennemi2',
  },
  {
    id: 'diziizle3',
    kod: 'Pulse Dalga',
    builtin: 'diziizle3',
  },
  {
    id: 'diziroll',
    kod: 'Pulse Roll',
    builtin: 'diziroll',
  },
  {
    id: 'roketdizi',
    kod: 'Pulse Roket',
    builtin: 'roketdizi',
  },
  {
    id: 'vixolity',
    kod: 'Pulse Vix+',
    builtin: 'vixolity',
    defaultSubOnly: true,
  },
  {
    id: 'joyboy',
    kod: 'Pulse Zirve',
    url: 'https://izlelan.com/providers/joyboy.js',
  },
  {
    id: 'clover',
    kod: 'Pulse Mavi',
    builtin: 'clover',
  },
  {
    id: 'imu',
    kod: 'Pulse Vix',
    url: 'https://izlelan.com/providers/imu.js',
  },
  {
    id: 'ace',
    kod: 'Pulse As',
    url: 'https://izlelan.com/providers/ace.js',
    defaultSubOnly: true,
  },
  {
    id: 'dragon',
    kod: 'Pulse Ejder',
    url: 'https://izlelan.com/providers/dragon.js',
    defaultSubOnly: true,
  },
  {
    id: 'katakuri',
    kod: 'Pulse Aura',
    url: 'https://izlelan.com/providers/katakuri.js',
    defaultSubOnly: true,
  },
  {
    id: 'teach',
    kod: 'Pulse Kaptan',
    url: 'https://izlelan.com/providers/teach.js',
    defaultSubOnly: true,
  },
  {
    id: 'shiki',
    kod: 'Pulse Yıldız',
    url: 'https://izlelan.com/providers/shiki.js',
    defaultSubOnly: true,
  },
  // DiziPal, DiziBol, DiziGom, DiziBox, DiziYou+, Filmizyon
  // (Altyazi agirlikli olanlar defaultSubOnly: true -> yalniz acik dublaj etiketi veya manifestte gercek TR ses kanali varsa Dublaj olur!)
  {
    id: 'dizikorea',
    kod: 'Pulse Kore',
    builtin: 'dizikorea',
    defaultSubOnly: true,
  },
  {
    id: 'dizipalhub',
    kod: 'Pulse Pal',
    url: 'https://raw.githubusercontent.com/onrcvndev/nuvio-plugin-tr/main/providers/dizipalhub.js',
    defaultSubOnly: true,
  },
  {
    id: 'dizibol',
    kod: 'Pulse Bol',
    url: 'https://raw.githubusercontent.com/onrcvndev/nuvio-plugin-tr/main/providers/dizibol.js',
    defaultSubOnly: true,
  },
  {
    id: 'dizigom_tr',
    kod: 'Pulse Gom',
    url: 'https://raw.githubusercontent.com/onrcvndev/nuvio-plugin-tr/main/providers/dizigom.js',
    defaultSubOnly: true,
  },
  {
    id: 'dizibox_pro',
    kod: 'Pulse Box',
    url: 'https://raw.githubusercontent.com/onrcvndev/nuvio-plugin-tr/main/providers/dizibox.js',
    defaultSubOnly: true,
  },
  {
    id: 'filmizyon',
    kod: 'Pulse Vizyon+',
    url: 'https://raw.githubusercontent.com/Wiojelt/Nuvio-Addons/main/providers/wiosinema-filmizyon.js',
    defaultSubOnly: true,
  },
  {
    id: 'vidmody',
    kod: 'Pulse Ultra',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/vidmody.js',
  },
  {
    id: 'dizifilm',
    kod: 'Pulse Akım',
    url: 'https://raw.githubusercontent.com/fmustafayaman/turkish-nuvio/main/providers/dizifilm.js',
  },
  {
    id: 'dizibal',
    kod: 'Pulse Çift',
    builtin: 'dizibal',
  },
  {
    id: 'dizimom',
    kod: 'Pulse Ekran',
    builtin: 'dizimom',
  },
  {
    id: 'superfilmizle',
    kod: 'Pulse Süper',
    builtin: 'superfilmizle',
  },
  {
    id: 'diziyou',
    kod: 'Pulse Seri',
    builtin: 'diziyou',
  },
  {
    id: 'ddizibox',
    kod: 'Pulse Kutu',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/ddizibox.js',
    defaultSubOnly: true,
  },
  {
    id: 'dizipod',
    kod: 'Pulse Pod',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/dizipod.js',
    defaultSubOnly: true,
  },
  {
    id: 'dizibak',
    kod: 'Pulse Bak',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/dizibak.js',
    defaultSubOnly: true,
  },
  // Cizgi Dizi & Anime & Belgesel ozel kaynaklari
  {
    id: 'animecix',
    kod: 'Pulse Toon',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/animecix.js',
    defaultSubOnly: true,
  },
  {
    id: 'animecix_tr',
    kod: 'Pulse Toon+',
    url: 'https://raw.githubusercontent.com/fmustafayaman/turkish-nuvio/main/providers/animecix.js',
    defaultSubOnly: true,
  },
  {
    id: 'sonanime',
    kod: 'Pulse Anime',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/sonanime.js',
    defaultSubOnly: true,
  },
  {
    id: 'animom',
    kod: 'Pulse Çizgi',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/animom.js',
    defaultSubOnly: true,
  },
  {
    id: 'anizm',
    kod: 'Pulse Anizm',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/anizm.js',
    defaultSubOnly: true,
  },
  {
    id: 'cizgimax',
    kod: 'Pulse Kids',
    builtin: 'cizgimax',
  },
  {
    id: 'animland',
    kod: 'Pulse Land',
    builtin: 'animland',
  },
  {
    id: 'belgeselx',
    kod: 'Pulse Belgesel',
    builtin: 'belgeselx',
  },
  {
    id: 'liderfilmizle',
    kod: 'Pulse Lider',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/liderfilmizle.js',
  },
  {
    id: 'dexterpw',
    kod: 'Pulse Dexter',
    url: 'https://raw.githubusercontent.com/manitux-app/nuvio-plugins/main/providers/dexterpw.js',
  },
  // Yuksek kapsamli Orijinal + Altyazili canli kaynaklar (asla Dublaj sekmesine sizmaz)
  {
    id: 'rayleigh',
    kod: 'Pulse Rota',
    url: 'https://izlelan.com/providers/rayleigh.js',
    defaultSubOnly: true,
  },
  {
    id: 'marco',
    kod: 'Pulse Orijinal',
    url: 'https://izlelan.com/providers/marco.js',
    defaultSubOnly: true,
  },
  {
    id: 'loki',
    kod: 'Pulse Kuzey',
    url: 'https://izlelan.com/providers/loki.js',
    defaultSubOnly: true,
  },
  {
    id: 'hancock',
    kod: 'Pulse Akış+',
    url: 'https://izlelan.com/providers/hancock.js',
    defaultSubOnly: true,
  },
  {
    id: 'jinbe',
    kod: 'Pulse Derin',
    url: 'https://izlelan.com/providers/jinbe.js',
    defaultSubOnly: true,
  },
];

// Canli dogrulanmis aktif Film + Belgesel kaynaklari (+ paralel Pulse Prime / hdfilmcehennemi.nl)
export const FILM_MOTORU_KAYNAKLARI = [
  {
    id: 'joyboy',
    kod: 'Pulse Zirve',
    url: 'https://izlelan.com/providers/joyboy.js',
  },
  {
    id: 'clover',
    kod: 'Pulse Mavi',
    builtin: 'clover',
  },
  {
    id: 'imu',
    kod: 'Pulse Vix',
    url: 'https://izlelan.com/providers/imu.js',
  },
  {
    id: 'dragon',
    kod: 'Pulse Ejder',
    url: 'https://izlelan.com/providers/dragon.js',
  },
  {
    id: 'katakuri',
    kod: 'Pulse Aura',
    url: 'https://izlelan.com/providers/katakuri.js',
  },
  {
    id: 'teach',
    kod: 'Pulse Kaptan',
    url: 'https://izlelan.com/providers/teach.js',
  },
  {
    id: 'shiki',
    kod: 'Pulse Yıldız',
    url: 'https://izlelan.com/providers/shiki.js',
  },
  {
    id: 'hdfilmcehennemi2',
    kod: 'Pulse Alfa',
    builtin: 'hdfilmcehennemi2',
  },
  {
    id: 'hdfilmizlebest',
    kod: 'Pulse Best',
    builtin: 'hdfilmizlebest',
  },
  {
    id: 'superfilmizle',
    kod: 'Pulse Süper',
    builtin: 'superfilmizle',
  },
  {
    id: 'hdfilmcehennemi',
    kod: 'Pulse Prime HD',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/hdfilmcehennemi.js',
  },
  {
    id: 'vidmody',
    kod: 'Pulse Ultra',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/vidmody.js',
  },
  {
    id: 'dizifilm',
    kod: 'Pulse Akım',
    url: 'https://raw.githubusercontent.com/fmustafayaman/turkish-nuvio/main/providers/dizifilm.js',
  },
  {
    id: 'hdfilmdelisi',
    kod: 'Pulse Kasa',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/hdfilmdelisi.js',
  },
  {
    id: 'dizibal',
    kod: 'Pulse Çift',
    builtin: 'dizibal',
  },
  {
    id: 'kultfilmler',
    kod: 'Pulse Klasik',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/kultfilmler.js',
  },
  {
    id: 'sinemacx',
    kod: 'Pulse Sahne',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/sinemacx.js',
  },
  {
    id: 'ddizibox',
    kod: 'Pulse Kutu',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/ddizibox.js',
  },
  {
    id: 'setfilmizle',
    kod: 'Pulse Sinema',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/setfilmizle.js',
  },
  {
    id: 'hdfilmizle',
    kod: 'Pulse Vizyon',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/hdfilmizle.js',
  },
  {
    id: 'filmmodu',
    kod: 'Pulse Mod',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/filmmodu.js',
  },
  {
    id: 'webteizle',
    kod: 'Pulse Web',
    builtin: 'webteizle',
  },
  {
    id: 'belgeselx',
    kod: 'Pulse Belgesel',
    builtin: 'belgeselx',
  },
  {
    id: 'animland',
    kod: 'Pulse Land',
    builtin: 'animland',
  },
  {
    id: 'liderfilmizle',
    kod: 'Pulse Lider',
    url: 'https://raw.githubusercontent.com/falsisdev/anthology/main/providers/liderfilmizle.js',
  },
  {
    id: 'dexterpw',
    kod: 'Pulse Dexter',
    url: 'https://raw.githubusercontent.com/manitux-app/nuvio-plugins/main/providers/dexterpw.js',
  },
  {
    id: 'rayleigh',
    kod: 'Pulse Rota',
    url: 'https://izlelan.com/providers/rayleigh.js',
    defaultSubOnly: true,
  },
  {
    id: 'marco',
    kod: 'Pulse Orijinal',
    url: 'https://izlelan.com/providers/marco.js',
    defaultSubOnly: true,
  },
  {
    id: 'loki',
    kod: 'Pulse Kuzey',
    url: 'https://izlelan.com/providers/loki.js',
    defaultSubOnly: true,
  },
  {
    id: 'hancock',
    kod: 'Pulse Akış+',
    url: 'https://izlelan.com/providers/hancock.js',
    defaultSubOnly: true,
  },
];

const pluginMemCache = new Map();
const streamMemCache = new Map();
const inFlightMotorJobs = new Map();
let pluginsPreheated = false;
let cachedDizigomOrigin = '';

function isBrowserEnv() {
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

function getMotorServerUrl() {
  try {
    if (typeof localStorage !== 'undefined') {
      const custom = localStorage.getItem('cp_motor_server');
      if (custom && /^https?:\/\//i.test(custom)) return custom.replace(/\/+$/, '');
    }
  } catch (_) {}
  try {
    const envUrl = import.meta?.env?.VITE_MOTOR_SERVER_URL;
    if (envUrl && /^https?:\/\//i.test(envUrl)) return String(envUrl).replace(/\/+$/, '');
  } catch (_) {}
  return '';
}

function makeResponseLike({ ok, status = 200, url = '', text = '', contentType = 'text/html', headers = null, setCookie = [] }) {
  const bodyStr = String(text || '');
  const hdrs = new Map([['content-type', contentType]]);
  if (headers && typeof headers === 'object') {
    for (const [k, v] of Object.entries(headers)) hdrs.set(String(k).toLowerCase(), String(v));
  }
  const cookiesArr = Array.isArray(setCookie) ? setCookie : [];
  return {
    ok: Boolean(ok),
    status: Number(status) || 0,
    url: String(url || ''),
    headers: {
      get: (k) => hdrs.get(String(k || '').toLowerCase()) || null,
      has: (k) => hdrs.has(String(k || '').toLowerCase()),
      forEach: (cb) => hdrs.forEach(cb),
      getSetCookie: () => cookiesArr,
    },
    text: async () => bodyStr,
    json: async () => JSON.parse(bodyStr),
  };
}

/**
 * Ortama gore CORS'suz fetch:
 * 1. Electron Desktop: CinePulseDesktop.netFetch (Chromium net.fetch + Referer/Origin)
 * 2. Android Capacitor: CapacitorHttp
 * 3. Node.js / Docker Sunucu: dogrudan globalThis.fetch
 * 4. Duz Web: dogrudan fetch, CORS hatasinda /api/proxy
 */
export async function motorFetch(url, init = {}) {
  const target = String(url || '');
  if (!/^https?:\/\//i.test(target)) {
    throw new Error('motorFetch: gecersiz url');
  }
  const method = String(init?.method || 'GET').toUpperCase();
  const rawHeaders = init?.headers instanceof Headers
    ? Object.fromEntries(init.headers.entries())
    : (init?.headers || {});
  const headers = { 'User-Agent': REAL_UA, ...rawHeaders };
  const body = typeof init?.body === 'string'
    ? init.body
    : (typeof URLSearchParams !== 'undefined' && init?.body instanceof URLSearchParams
      ? init.body.toString()
      : undefined);
  const timeoutMs = Number(init?.timeoutMs) || 12000;

  // 1) Electron Desktop — dogrudan Node fetch (adblock/CORS/Referer engeli sifir, Node testiyle %100 ayni)
  if (typeof window !== 'undefined' && typeof window.CinePulseDesktop?.motorFetch === 'function') {
    const res = await window.CinePulseDesktop.motorFetch(target, { method, headers, body, timeoutMs, redirect: init?.redirect });
    return makeResponseLike({
      ok: res?.ok,
      status: res?.status || 0,
      url: res?.url || target,
      text: res?.text || '',
      contentType: res?.contentType || 'text/html',
      headers: res?.headers || null,
      setCookie: res?.setCookie || [],
    });
  }
  if (typeof window !== 'undefined' && typeof window.CinePulseDesktop?.netFetch === 'function') {
    const res = await window.CinePulseDesktop.netFetch(target, { method, headers, body, timeoutMs });
    return makeResponseLike({
      ok: res?.ok,
      status: res?.status || 0,
      url: res?.url || target,
      text: res?.text || '',
      contentType: res?.contentType || 'text/html',
    });
  }

  // 2) Android Capacitor — EXE motorFetch ile %100 ayni response/header/cookie davranisi
  const capHttp = typeof window !== 'undefined' && window.Capacitor?.Plugins?.CapacitorHttp;
  if (capHttp && typeof capHttp.request === 'function') {
    const r = await capHttp.request({
      url: target,
      method,
      headers,
      data: body,
      responseType: 'text',
      disableRedirects: init?.redirect === 'manual',
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
    });
    const text = typeof r.data === 'string' ? r.data : JSON.stringify(r.data ?? '');
    const st = Number(r.status) || 0;
    const rawRespHdrs = r.headers && typeof r.headers === 'object' ? r.headers : {};
    const setCookieVal = rawRespHdrs['set-cookie'] || rawRespHdrs['Set-Cookie'];
    const setCookie = Array.isArray(setCookieVal)
      ? setCookieVal
      : (typeof setCookieVal === 'string' && setCookieVal ? [setCookieVal] : []);
    return makeResponseLike({
      ok: st >= 200 && st < 300,
      status: st,
      url: r.url || target,
      text,
      contentType: rawRespHdrs['content-type'] || rawRespHdrs['Content-Type'] || 'text/html',
      headers: rawRespHdrs,
      setCookie,
    });
  }

  // 3) Node.js / Docker Sunucu (tarayici degilse)
  if (!isBrowserEnv()) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await fetch(target, {
        method,
        headers,
        body,
        redirect: 'follow',
        signal: init?.signal || ctrl.signal,
      });
    } finally {
      clearTimeout(t);
    }
  }

  // 4) Duz Web tarayici
  try {
    return await fetch(target, { method, headers, body, signal: init?.signal });
  } catch (_) {
    const proxied = `/api/proxy?url=${encodeURIComponent(target)}`;
    return await fetch(proxied, { method, body, signal: init?.signal });
  }
}

function readLsCache(key) {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.code && Date.now() - parsed.at < PLUGIN_CACHE_TTL_MS) {
      return parsed.code;
    }
  } catch (_) {}
  return null;
}

function writeLsCache(key, code) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify({ at: Date.now(), code }));
  } catch (_) {}
}

function compileSandboxedPlugin(code) {
  if (typeof globalThis !== 'undefined' && !globalThis.TMDB_API_KEY) {
    globalThis.TMDB_API_KEY = NUVIO_TMDB_KEY;
  }
  // Kritik yamalar:
  // 1) diziyou vb. eklentilerde once orijinal baslik (The Magicians), sonra Turkce (Sihirbazlar) aransin.
  // 2) diziyou'daki kor fallback (tam eslesme yoksa ilk sonucu korlemesine alma -> Harry Potter!) tamamen kapatilsin.
  // 3) dizimom vb. eklentilerde [info.title, info.origTitle] sirasi [info.origTitle, info.title] yapilsin.
  let patchedCode = String(code || '')
    .replace(
      /const\s+searchCandidates\s*=\s*\[\s*trTitle\s*\];\s*if\s*\(\s*orgTitle\s*&&\s*orgTitle\s*!==\s*trTitle\s*\)\s*searchCandidates\.push\(\s*orgTitle\s*\);/g,
      'const searchCandidates = []; if (orgTitle) searchCandidates.push(orgTitle); if (trTitle && trTitle !== orgTitle) searchCandidates.push(trTitle);'
    )
    .replace(
      /if\s*\(\s*!foundLink\s*&&\s*results\.length\s*>\s*0\s*&&\s*results\.length\s*<\s*5\s*\)\s*\{[\s\S]*?break;\s*\}/g,
      '/* blind first-result fallback disabled */'
    )
    .replace(
      /var\s+queries\s*=\s*\[\s*info\.title\s*,\s*info\.origTitle\s*\]\.filter\(Boolean\)/g,
      'var queries = [info.origTitle, info.title].filter(Boolean)'
    );
  const mod = { exports: {} };
  const safeRequire = (name) => {
    const n = String(name || '').toLowerCase();
    if (n === 'cheerio' || n === 'cheerio-without-node-native') return cheerio;
    if (n === 'fs') return { existsSync: () => false, readFileSync: () => '' };
    if (n === 'path') return { join: (...p) => p.join('/'), resolve: (...p) => p.join('/') };
    return {};
  };
  const silentConsole = {
    log: () => {},
    info: () => {},
    warn: () => {},
    error: () => {},
    debug: () => {},
  };
  const realSetTimeout = globalThis.setTimeout.bind(globalThis);
  const realClearTimeout = globalThis.clearTimeout.bind(globalThis);
  const realURL = globalThis.URL;
  const realURLSearchParams = globalThis.URLSearchParams;
  const realHeaders = globalThis.Headers;
  const realRequest = globalThis.Request;
  const realResponse = globalThis.Response;
  const realAbortController = globalThis.AbortController;
  const realTextEncoder = globalThis.TextEncoder;
  const realTextDecoder = globalThis.TextDecoder;
  const sandboxGlobal = Object.create(null);
  sandboxGlobal.TMDB_API_KEY = NUVIO_TMDB_KEY;
  sandboxGlobal.fetch = motorFetch;
  sandboxGlobal.setTimeout = (fn, ms, ...a) => realSetTimeout(fn, ms, ...a);
  sandboxGlobal.clearTimeout = (id) => realClearTimeout(id);
  sandboxGlobal.console = silentConsole;
  sandboxGlobal.URL = realURL;
  sandboxGlobal.URLSearchParams = realURLSearchParams;
  sandboxGlobal.Headers = realHeaders;
  sandboxGlobal.Request = realRequest;
  sandboxGlobal.Response = realResponse;
  sandboxGlobal.AbortController = realAbortController;
  sandboxGlobal.TextEncoder = realTextEncoder;
  sandboxGlobal.TextDecoder = realTextDecoder;
  sandboxGlobal.globalThis = sandboxGlobal;
  sandboxGlobal.global = sandboxGlobal;
  sandboxGlobal.window = sandboxGlobal;
  sandboxGlobal.self = sandboxGlobal;
  const wrapped = new Function(
    'module',
    'exports',
    'require',
    'fetch',
    'console',
    'TMDB_API_KEY',
    'setTimeout',
    'clearTimeout',
    'URL',
    'URLSearchParams',
    'Headers',
    'Request',
    'Response',
    'AbortController',
    'TextEncoder',
    'TextDecoder',
    'global',
    'globalThis',
    'window',
    'self',
    `${patchedCode}\n;return (module.exports && typeof module.exports.getStreams === 'function') ? module.exports : (typeof getStreams === 'function' ? { getStreams } : module.exports);`
  );
  const exported = wrapped(
    mod,
    mod.exports,
    safeRequire,
    motorFetch,
    silentConsole,
    NUVIO_TMDB_KEY,
    sandboxGlobal.setTimeout,
    sandboxGlobal.clearTimeout,
    realURL,
    realURLSearchParams,
    realHeaders,
    realRequest,
    realResponse,
    realAbortController,
    realTextEncoder,
    realTextDecoder,
    sandboxGlobal,
    sandboxGlobal,
    sandboxGlobal,
    sandboxGlobal
  );
  if (exported && typeof exported.getStreams === 'function') return exported;
  if (mod.exports && typeof mod.exports.getStreams === 'function') return mod.exports;
  return null;
}

export async function eklentiYukle(kaynak) {
  const cacheKey = `cp_live_plugin_v3_${kaynak.id}`;
  const mem = pluginMemCache.get(cacheKey);
  if (mem && Date.now() - mem.at < PLUGIN_CACHE_TTL_MS) return mem.mod;

  let code = readLsCache(cacheKey);
  if (!code) {
    const urls = [kaynak.url, kaynak.backupUrl].filter(Boolean);
    for (const u of urls) {
      try {
        const r = await motorFetch(u, { timeoutMs: 10000 });
        if (r.ok) {
          const txt = await r.text();
          if (txt && txt.length > 500 && /getStreams/.test(txt)) {
            code = txt;
            writeLsCache(cacheKey, code);
            break;
          }
        }
      } catch (_) {}
    }
  }
  if (!code) return null;

  try {
    const compiled = compileSandboxedPlugin(code);
    if (compiled) {
      pluginMemCache.set(cacheKey, { at: Date.now(), mod: compiled });
      return compiled;
    }
  } catch (_) {}
  return null;
}

/**
 * Dizigom otomatik domain rotasyonlu yerleşik hafif çözücü (105..112).
 */
async function resolveDizigomOrigin() {
  if (cachedDizigomOrigin) return cachedDizigomOrigin;
  for (let n = 105; n <= 112; n++) {
    const candidate = `https://dizigom${n}.com`;
    try {
      const r = await motorFetch(`${candidate}/`, { timeoutMs: 5000 });
      if (r.ok) {
        const html = await r.text();
        if (html && /dizigom/i.test(html) && !/alliance4creativity/i.test(r.url || '')) {
          cachedDizigomOrigin = candidate;
          return candidate;
        }
      }
    } catch (_) {}
  }
  return 'https://dizigom105.com';
}

function slugifyTitle(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[çc]/g, 'c').replace(/[ğg]/g, 'g').replace(/[ıiİ]/g, 'i')
    .replace(/[öo]/g, 'o').replace(/[şs]/g, 's').replace(/[üu]/g, 'u')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

async function dizigomGetStreams({ title, originalTitle, season = 1, episode = 1 }) {
  try {
    const origin = await resolveDizigomOrigin();
    const slugs = [...new Set([slugifyTitle(originalTitle), slugifyTitle(title)].filter(Boolean))];
    for (const sl of slugs) {
      const epUrl = `${origin}/${sl}-${season}-sezon-${episode}-bolum-hd1/`;
      const r = await motorFetch(epUrl, { headers: { Referer: `${origin}/` }, timeoutMs: 8000 });
      if (!r.ok) continue;
      const html = await r.text();
      if (!html || html.length < 1500) continue;
      const m3u8s = [...new Set(html.match(/https?:\/\/[^"'\\s<>]+\.m3u8[^"'\\s<>]*/gi) || [])];
      if (m3u8s.length) {
        return m3u8s.slice(0, 2).map((u, idx) => ({
          url: u,
          title: idx === 0 ? 'Türkçe Dublaj · 1080p' : 'Türkçe Altyazılı · 1080p',
          quality: '1080p',
          headers: { Referer: `${origin}/`, 'User-Agent': REAL_UA },
        }));
      }
    }
  } catch (_) {}
  return [];
}

function normalizeMotorStream(raw, kaynak, motorTipi, idx) {
  const url = String(raw?.url || raw?.streamUrl || '').trim();
  if (!url || !/^https?:\/\//i.test(url)) return null;
  // Reklam veya sahte linkleri ele
  if (/doubleclick|googlesyndication|adserver|\.html?($|\?)/i.test(url)) return null;

  const fullTxt = [raw?.name, raw?.title, raw?.label, raw?.description].filter(Boolean).join(' ').trim();
  const qMatch = fullTxt.match(/\b(2160p|4K|1080p|720p|480p|360p)\b/i);
  const quality = String(raw?.quality || (qMatch ? qMatch[1] : '1080p')).toUpperCase().replace('P', 'p');
  const hasExplicitSub = /altyaz|tr\s*alt|\bsub\b/i.test(fullTxt);
  const hasExplicitDub = /dublaj|tr\s*dub|türkçe\s*ses|turkce\s*ses/i.test(fullTxt);
  const explicitNonDub = raw?.isDub === false || raw?.trSes === false || raw?.dilDurumu === 'orijinal' || /orijinal\s*ses/i.test(fullTxt);
  const isDual = !explicitNonDub && (
    Boolean(raw?.isDual && raw?.isDub && raw?.trSes)
    || (!kaynak.defaultSubOnly && (
      /çift\s*ses|cift\s*ses|dual|dublaj\s*\+\s*altyaz/i.test(fullTxt)
      || (hasExplicitDub && hasExplicitSub)
      || (!hasExplicitDub && !hasExplicitSub)
    ))
  );
  const isDub = !explicitNonDub && (isDual || hasExplicitDub || Boolean(raw?.isDub && raw?.trSes));
  const isSub = isDual || hasExplicitSub || raw?.trAltyazi === true || !isDub;
  const format = /\.mp4(\?|$)/i.test(url) ? 'mp4' : /\.mpd(\?|$)/i.test(url) ? 'mpd' : 'm3u8';
  const hdrs = raw?.headers && typeof raw.headers === 'object' ? raw.headers : { 'User-Agent': REAL_UA };

  const suffix = idx > 0 ? ` #${idx + 1}` : '';
  const dilLabel = isDual ? 'Çift Ses (Dublaj + Altyazı)' : isDub ? 'Türkçe Dublaj' : 'Türkçe Altyazı';
  const displayName = `${kaynak.kod}${suffix} · ${quality}`;

  return {
    id: `motor_${motorTipi}_${kaynak.id}_${idx}_${Math.random().toString(36).slice(2, 7)}`,
    name: displayName,
    displayName,
    title: `${displayName} · ${dilLabel}`,
    provider: kaynak.kod,
    saglayici: kaynak.kod,
    motor: motorTipi,
    streamUrl: url,
    rawStreamUrl: url,
    url,
    format,
    isHls: format === 'm3u8',
    isDirectVideo: true,
    oncedenDogrulandi: true,
    quality,
    language: isDub ? 'tr-dub' : 'tr-sub',
    dilDurumu: isDual ? 'cift' : isDub ? 'dublaj' : 'altyazi',
    isDual,
    ciftDil: isDual,
    dublaj: isDub,
    trSes: isDub,
    trAltyazi: isSub,
    diller: isDual ? ['dublaj', 'altyazi'] : isDub ? ['dublaj'] : ['altyazi'],
    isDub,
    source: kaynak.kod,
    headers: hdrs,
    pichiveVerified: Boolean(raw?.pichiveVerified),
    subtitles: Array.isArray(raw?.subtitles)
      ? raw.subtitles
          .map((sub, si) => {
            const src = String(sub?.src || sub?.url || sub?.file || '').trim();
            if (!src || !/^https?:\/\//i.test(src)) return null;
            const rawLang = String(sub?.label || sub?.lang || sub?.language || 'Türkçe').trim();
            return {
              src,
              url: src,
              label: `${rawLang} (${kaynak.kod}${si > 0 ? ` #${si + 1}` : ''})`,
              lang: String(sub?.lang || sub?.language || 'tr').toLowerCase(),
            };
          })
          .filter(Boolean)
      : [],
  };
}

async function motorSunucuSor({ motorTipi, tmdbId, imdbId, title, originalTitle, year, season, episode, signal }) {
  const base = getMotorServerUrl();
  if (!base) return null;
  const endpoint = motorTipi === 'dizi' ? '/api/dizi-motoru' : '/api/film-motoru';
  const qs = new URLSearchParams({
    tmdb: String(tmdbId || ''),
    imdb: String(imdbId || ''),
    title: String(title || ''),
    originalTitle: String(originalTitle || ''),
    year: String(year || ''),
    season: String(season || 1),
    episode: String(episode || 1),
  });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6500);
  try {
    const r = await fetch(`${base}${endpoint}?${qs.toString()}`, { signal: signal || ctrl.signal });
    if (!r.ok) return null;
    const j = await r.json();
    if (j && Array.isArray(j.streams) && j.streams.length > 0) return j.streams;
  } catch (_) {
  } finally {
    clearTimeout(timer);
  }
  return null;
}

/**
 * Canli Akis Saglik + Gercek Ses Kanali Kalkani:
 * - HTTP 404/410/500/502/503/504 veya HTML hata sayfasi donen olu linkleri
 *   (orn. Pulse Bak 502 Bad Gateway) aninda eler -> oynaticiya ASLA olu hat gitmez.
 * - #EXTM3U manifestinde #EXT-X-MEDIA:TYPE=AUDIO varsa gercek ses dillerine gore
 *   Dublaj / Cift Ses / Altyazi sinifini dogrular (Ingilizce akis Dublaj sekmesine sizmaz).
 */
async function verifyAndRefineStream(stream) {
  if (!stream || !stream.url) return null;
  const isPichive = /pichive\.online/i.test(stream.url);
  const hasDesktopNetFetch = typeof window !== 'undefined' && typeof window.CinePulseDesktop?.netFetch === 'function';
  try {
    const reqHeaders = {
      'User-Agent': REAL_UA,
      ...(stream.headers || {}),
      Range: 'bytes=0-4095',
    };
    let r = null;
    if (isPichive && hasDesktopNetFetch) {
      const nr = await window.CinePulseDesktop.netFetch(stream.url, { headers: reqHeaders, timeoutMs: 4200 });
      r = makeResponseLike({
        ok: nr?.ok,
        status: nr?.status || 0,
        url: nr?.url || stream.url,
        text: nr?.text || '',
        contentType: nr?.contentType || 'text/html',
      });
    } else {
      r = await motorFetch(stream.url, { headers: reqHeaders, timeoutMs: 4200 });
    }
    const st = Number(r?.status) || 0;
    // Plain Node undici TLS 403 verirken pichiveVerified akis dusurulmez; gercek Chromium TLS ile oynatilir
    if (isPichive && !hasDesktopNetFetch && stream.pichiveVerified === true && (st === 403 || st === 0)) {
      return stream;
    }
    // Yalnizca gercekten canli 200/206 donen akislar oynaticiya girer;
    // 403/404/500/502/503 veya ag hatasi veren (orn. Pulse Lider, Pulse Bak) olu linkler ANINDA elenir.
    if (st !== 200 && st !== 206) {
      return null;
    }
    if (st === 200 || st === 206) {
      const ct = String(r.headers?.get?.('content-type') || '').toLowerCase();
      if (/video\/|octet-stream|mp2t/i.test(ct)) {
        return stream;
      }
      const text = await r.text().catch(() => '');
      const head = text.slice(0, 600);
      if (/<!doctype\s+html|<html[\s>]|502\s+bad\s+gateway|503\s+service|404\s+not\s+found|error\s+1020/i.test(head)) {
        return null;
      }
      if (text.includes('#EXT-X-MEDIA:TYPE=AUDIO')) {
        const audioLines = text.match(/#EXT-X-MEDIA:TYPE=AUDIO[^\n]*/g) || [];
        if (audioLines.length > 0) {
          const hasTr = audioLines.some((l) => /LANGUAGE="(?:tr|tur)[^"]*"|NAME="[^"]*(?:türk|turk|dublaj|\btr\b)/i.test(l));
          const hasForeign = audioLines.some((l) => /LANGUAGE="(?:en|eng|it|ita|de|fr|es|ja|ko|ru)[^"]*"|NAME="[^"]*(?:eng|ingiliz|orig|ital|japan)/i.test(l));
          if (hasTr && hasForeign) {
            return {
              ...stream,
              dilDurumu: 'cift',
              isDual: true,
              ciftDil: true,
              isDub: true,
              dublaj: true,
              trSes: true,
              trAltyazi: true,
              diller: ['dublaj', 'altyazi'],
              language: 'tr-dub',
            };
          }
          if (hasForeign && !hasTr) {
            return {
              ...stream,
              dilDurumu: 'altyazi',
              isDual: false,
              ciftDil: false,
              isDub: false,
              dublaj: false,
              trSes: false,
              trAltyazi: true,
              diller: ['altyazi'],
              language: 'tr-sub',
            };
          }
          if (hasTr && !hasForeign) {
            return {
              ...stream,
              dilDurumu: 'dublaj',
              isDual: false,
              ciftDil: false,
              isDub: true,
              dublaj: true,
              trSes: true,
              diller: ['dublaj'],
              language: 'tr-dub',
            };
          }
        }
      }
    }
    return stream;
  } catch (_) {
    if (isPichive && !hasDesktopNetFetch && stream.pichiveVerified === true) {
      return stream;
    }
    // DNS/SSL/baglanti hatasi veren olu akislari (Pulse Lider gibi) kesinlikle ele!
    return null;
  }
}

async function runSingleSource(kaynak, motorTipi, params, timeoutMs = 15000) {
  const run = async () => {
    if (kaynak.builtin === 'diziyou') {
      return await diziyouGetStreams(params);
    }
    if (kaynak.builtin === 'dizimom') {
      return await dizimomGetStreams({ ...params, type: motorTipi === 'dizi' ? 'tv' : 'movie' });
    }
    if (kaynak.builtin === 'superfilmizle') {
      return await superfilmizleGetStreams({ ...params, type: motorTipi === 'dizi' ? 'tv' : 'movie' });
    }
    if (kaynak.builtin === 'dizibal') {
      return await dizibalGetStreams({ ...params, type: motorTipi === 'dizi' ? 'tv' : 'movie' });
    }
    if (kaynak.builtin === 'hdfilmizlebest') {
      return await hdfilmizlebestGetStreams({ ...params, type: motorTipi === 'dizi' ? 'tv' : 'movie' });
    }
    if (kaynak.builtin === 'dizikorea') {
      return await dizikoreaGetStreams(params);
    }
    if (kaynak.builtin === 'clover') {
      return await cloverGetStreams({ ...params, type: motorTipi === 'dizi' ? 'tv' : 'movie' });
    }
    if (kaynak.builtin === 'dizilab') {
      return await dizilabGetStreams(params);
    }
    if (kaynak.builtin === 'hdfilmcehennemi2') {
      return await hdfilmcehennemi2GetStreams({ ...params, type: motorTipi === 'dizi' ? 'tv' : 'movie' });
    }
    if (kaynak.builtin === 'diziizle3') {
      return await diziizle3GetStreams(params);
    }
    if (kaynak.builtin === 'webteizle') {
      return await webteizleGetStreams(params);
    }
    if (kaynak.builtin === 'dizigom') {
      return await dizigomGetStreams(params);
    }
    if (kaynak.builtin === 'cizgimax') {
      return await cizgimaxGetStreams(params);
    }
    if (kaynak.builtin === 'belgeselx') {
      return await belgeselxGetStreams(params);
    }
    if (kaynak.builtin === 'sezonlukdizi') {
      return await sezonlukdiziGetStreams(params);
    }
    if (kaynak.builtin === 'diziroll') {
      return await dizirollGetStreams(params);
    }
    if (kaynak.builtin === 'roketdizi') {
      return await roketdiziGetStreams(params);
    }
    if (kaynak.builtin === 'vixolity') {
      return await vixolityGetStreams(params);
    }
    if (kaynak.builtin === 'animland') {
      return await animlandGetStreams(params);
    }
    const mod = await eklentiYukle(kaynak);
    if (!mod || typeof mod.getStreams !== 'function') return [];
    const mediaType = motorTipi === 'dizi' ? 'tv' : 'movie';
    const raw = await mod.getStreams(
      String(params.tmdbId || ''),
      mediaType,
      motorTipi === 'dizi' ? Number(params.season || 1) : undefined,
      motorTipi === 'dizi' ? Number(params.episode || 1) : undefined
    );
    return Array.isArray(raw) ? raw : [];
  };

  let timer;
  try {
    const rawList = await Promise.race([
      run(),
      new Promise((resolve) => { timer = setTimeout(() => resolve([]), timeoutMs); }),
    ]);
    const normalized = (Array.isArray(rawList) ? rawList : [])
      .map((item, idx) => normalizeMotorStream(item, kaynak, motorTipi, idx))
      .filter(Boolean);
    if (!normalized.length) return [];
    const checked = await Promise.all(normalized.slice(0, 6).map((s) => verifyAndRefineStream(s)));
    return checked.filter(Boolean);
  } catch (_) {
    return [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function motorTara(motorTipi, kaynaklar, params = {}) {
  const {
    tmdbId = '',
    imdbId = '',
    title = '',
    originalTitle = '',
    year = '',
    season = 1,
    episode = 1,
    signal,
    onStream,
    timeoutMs = 24000,
    skipRemoteServer = false,
  } = params;

  if (!tmdbId && !title) return [];
  const cacheKey = `${motorTipi}:${tmdbId || title}:${season}:${episode}`;
  const cached = streamMemCache.get(cacheKey);
  if (cached && cached.streams.length >= 4 && Date.now() - cached.at < STREAM_CACHE_TTL_MS) {
    if (typeof onStream === 'function') {
      for (const s of cached.streams) { try { onStream(s); } catch (_) {} }
    }
    return cached.streams;
  }

  // 1) Opsiyonel Hugging Face Spaces Docker Sunucusu (varsa <300ms onbellek)
  if (!skipRemoteServer) {
    const remoteStreams = await motorSunucuSor({
      motorTipi, tmdbId, imdbId, title, originalTitle, year, season, episode, signal,
    });
    if (remoteStreams && remoteStreams.length) {
      if (remoteStreams.length >= 4) streamMemCache.set(cacheKey, { at: Date.now(), streams: remoteStreams });
      if (typeof onStream === 'function') {
        for (const s of remoteStreams) { try { onStream(s); } catch (_) {} }
      }
      return remoteStreams;
    }
  }

  // 1b) In-flight deduplication: DetailView / hover on-isitmasi zaten calisiyorsa ona katil
  const existingJob = inFlightMotorJobs.get(cacheKey);
  if (existingJob) {
    if (typeof onStream === 'function') {
      for (const s of existingJob.collected) { try { onStream(s); } catch (_) {} }
      existingJob.listeners.add(onStream);
      if (signal) signal.addEventListener('abort', () => existingJob.listeners.delete(onStream), { once: true });
    }
    return existingJob.promise;
  }

  // 2) Canli Eklenti Motoru (Tum kaynaklar paralel; ortak is tek bir abort ile yarim kesilmez!)
  const seenUrls = new Set();
  const collected = [];
  const listeners = new Set();
  if (typeof onStream === 'function') {
    listeners.add(onStream);
    if (signal) signal.addEventListener('abort', () => listeners.delete(onStream), { once: true });
  }

  const jobPromise = (async () => {
    const publishFrom = async (kaynak) => {
      const list = await runSingleSource(
        kaynak,
        motorTipi,
        { tmdbId, imdbId, title, originalTitle, year, season, episode },
        timeoutMs
      );
      for (const st of list) {
        if (seenUrls.has(st.streamUrl)) continue;
        seenUrls.add(st.streamUrl);
        collected.push(st);
        for (const fn of listeners) {
          try { fn(st); } catch (_) {}
        }
      }
    };

    // Yerlesik hizli cozumleyiciler (diziyou, vixolity, diziroll, roketdizi, dizigom, vb.)
    // hicbir 3. parti eklenti kuyrugunu beklemeden aninda paralel baslar.
    const builtins = kaynaklar.filter((k) => Boolean(k.builtin));
    const plugins = kaynaklar.filter((k) => !k.builtin);

    const runPluginPool = async () => {
      let nextIdx = 0;
      const concurrency = Math.min(8, Math.max(1, plugins.length));
      const worker = async () => {
        while (nextIdx < plugins.length) {
          const cur = plugins[nextIdx++];
          await publishFrom(cur);
        }
      };
      await Promise.all(Array.from({ length: concurrency }, worker));
    };

    await Promise.all([
      ...builtins.map((k) => publishFrom(k)),
      runPluginPool(),
    ]);

    // Dublaj oncelikli siralama; yalnizca yeterli (4+) ve tam sonuc onbellege kilitlenir
    collected.sort((a, b) => (b.isDub ? 1 : 0) - (a.isDub ? 1 : 0));
    if (collected.length >= 4) {
      streamMemCache.set(cacheKey, { at: Date.now(), streams: collected });
    }
    return collected;
  })().finally(() => {
    inFlightMotorJobs.delete(cacheKey);
  });

  inFlightMotorJobs.set(cacheKey, { promise: jobPromise, collected, listeners });
  return jobPromise;
}

/** Uygulama acilisinda tum canli eklentileri arka planda indirip derler (ilk tikta 0ms yukleme). */
export function eklentileriOnIsit() {
  if (pluginsPreheated) return;
  pluginsPreheated = true;
  const all = [...DIZI_MOTORU_KAYNAKLARI, ...FILM_MOTORU_KAYNAKLARI].filter((k) => k.url);
  const unique = new Map(all.map((k) => [k.id, k]));
  Promise.allSettled([...unique.values()].map((k) => eklentiYukle(k))).catch(() => {});
}

/** Hover / vitrin / detay ekraninda icerigi sessizce RAM onbellegine alir (<300ms acilis). */
export function icerikOnIsit({ type = 'movie', tmdbId = '', imdbId = '', title = '', originalTitle = '', year = '', season = 1, episode = 1 } = {}) {
  if (!tmdbId && !title) return;
  const fn = type === 'tv' ? diziMotoruTara : filmMotoruTara;
  fn({ tmdbId, imdbId, title, originalTitle, year, season, episode, timeoutMs: 12000 }).catch(() => {});
}

/** Bütünleşik Dizi Motoru: diziyou + dizimom + dizibox + dizibal + dizigom (+ hdfc.nl paralel) */
export function diziMotoruTara(params = {}) {
  return motorTara('dizi', DIZI_MOTORU_KAYNAKLARI, params);
}

/** Bütünleşik Film Motoru: setfilmizle + hdfilmizle + fullhdfilmizlesene + dizibal (+ hdfc.nl paralel) */
export function filmMotoruTara(params = {}) {
  return motorTara('film', FILM_MOTORU_KAYNAKLARI, params);
}

export function canliMotorOnbellekTemizle() {
  streamMemCache.clear();
}
