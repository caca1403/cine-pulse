/* ==========================================================================
   CinePulse V4 — Özel Yerleşik Belgesel & Çizgi Dizi Eklentileri
   --------------------------------------------------------------------------
   - Pulse Kids     (cizgimax.online — Türkçe Dublaj Çizgi Dizi & Anime)
   - Pulse Belgesel (belgeselx.com   — Türkçe Dublaj Belgesel)

   Sıkı başlık eşleştirmesi kullanır: ilgisiz içerik ASLA döndürülmez.
   Tüm ağ istekleri Electron'da Node-native motorFetch üzerinden gider
   (sıfır CORS, sıfır adblock engeli).
   ========================================================================== */

import { motorFetch } from './canliEklentiMotoru.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

function normTitle(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's')
    .replace(/ı/g, 'i').replace(/İ/g, 'i').replace(/ö/g, 'o').replace(/ç/g, 'c')
    .replace(/\bii\b/g, '2').replace(/\biii\b/g, '3').replace(/\biv\b/g, '4')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function slugify(s) {
  return normTitle(s).replace(/\s+/g, '-');
}

function isStrictTitleMatch(candidateTitle, wantedTitles) {
  const cand = normTitle(candidateTitle);
  if (!cand || cand.length < 2) return false;
  for (const w of wantedTitles) {
    const target = normTitle(w);
    if (!target || target.length < 2) continue;
    if (cand === target) return true;
    const tWords = target.split(' ').filter((x) => x.length >= 2);
    const cWords = cand.split(' ').filter((x) => x.length >= 2);
    if (!tWords.length || !cWords.length) continue;
    const matched = tWords.filter((tw) => cWords.includes(tw)).length;
    if (matched === tWords.length && Math.abs(cWords.length - tWords.length) <= 2) return true;
  }
  return false;
}

function decodeBase64Utf8(b64) {
  if (typeof Buffer !== 'undefined') return Buffer.from(b64, 'base64').toString('utf8');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder('utf-8').decode(bytes);
}

/** Verilen bir embed/player sayfasından doğrudan .m3u8 veya .mp4 akışı çeker. */
async function extractDirectMediaFromEmbed(embedUrl, referer) {
  if (!embedUrl || !/^https?:\/\//i.test(embedUrl)) return null;
  // Google Drive / YouTube gibi doğrudan HLS vermeyen iframe'leri atla
  if (/drive\.google\.com|youtube\.com|youtu\.be/i.test(embedUrl)) return null;
  try {
    const r = await motorFetch(embedUrl, {
      headers: { 'User-Agent': UA, Referer: referer || embedUrl },
      timeoutMs: 8000,
    });
    if (!r || !r.ok) return null;
    const html = await r.text();
    const m3u8 = html.match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/i);
    if (m3u8 && m3u8[0]) {
      return { url: m3u8[0].replace(/\\\//g, '/'), format: 'm3u8', referer: embedUrl };
    }
    const mp4 = html.match(/https?:\/\/[^"'\s<>\\]+\.mp4[^"'\s<>\\]*/i);
    if (mp4 && mp4[0] && !/trailer|fragman|reklam/i.test(mp4[0])) {
      return { url: mp4[0].replace(/\\\//g, '/'), format: 'mp4', referer: embedUrl };
    }
  } catch (_) {}
  return null;
}

/* ── 1) Pulse Kids (cizgimax.online — Türkçe Dublaj Çizgi Dizi & Anime) ─── */
export async function cizgimaxGetStreams({ title = '', originalTitle = '', season = 1, episode = 1 } = {}) {
  const candidates = [...new Set([originalTitle, title].filter((x) => x && x.trim().length >= 2))];
  if (!candidates.length) return [];

  const slugs = [...new Set(candidates.map(slugify).filter(Boolean))];
  let epHtml = '';
  let epUrl = '';

  for (const sl of slugs) {
    const tryUrl = `https://cizgimax.online/${sl}-${season}-sezon-${episode}-bolum-izle/`;
    try {
      const r = await motorFetch(tryUrl, { headers: { 'User-Agent': UA, Referer: 'https://cizgimax.online/' }, timeoutMs: 8000 });
      if (r && r.ok) {
        const html = await r.text();
        if (html && /var\s+servers\s*=\s*JSON\.parse\(atob\(/i.test(html)) {
          epHtml = html;
          epUrl = tryUrl;
          break;
        }
      }
    } catch (_) {}
  }

  // Direct slug tutmadiysa /ara/?q= uzerinden gercek dizi slug'ini bul (SungerBob, Esrarengiz Kasaba, Gumball vb.)
  if (!epHtml) {
    const queries = [...new Set([
      ...candidates,
      ...candidates.map((c) => c.split(/[:\-–(]/)[0].trim()).filter((x) => x.length >= 3),
    ])].slice(0, 3);
    for (const q of queries) {
      if (epHtml) break;
      try {
        const sr = await motorFetch(`https://cizgimax.online/ara/?q=${encodeURIComponent(q)}`, {
          headers: { 'User-Agent': UA, Referer: 'https://cizgimax.online/' },
          timeoutMs: 7000,
        });
        if (!sr || !sr.ok) continue;
        const sh = await sr.text();
        const itemRe = /data-anime-name="([^"]+)"[\s\S]{0,300}?href="\/diziler\/([a-z0-9-]+?)(?:-izle)?\/"/gi;
        let mItem;
        let foundSlug = '';
        while ((mItem = itemRe.exec(sh)) !== null) {
          const candName = mItem[1];
          const candSlug = mItem[2];
          if (isStrictTitleMatch(candName, candidates) || isStrictTitleMatch(candSlug.replace(/-/g, ' '), candidates)) {
            foundSlug = candSlug;
            break;
          }
          // Ilk kelime eslesmesi (orn: "SüngerBob KareŞort" vs "SüngerBob KarePantolon")
          const cn = normTitle(candName).split(' ')[0];
          if (cn && cn.length >= 5 && candidates.some((w) => normTitle(w).startsWith(cn))) {
            foundSlug = candSlug;
            break;
          }
        }
        if (!foundSlug) continue;
        const tryUrl = `https://cizgimax.online/${foundSlug}-${season}-sezon-${episode}-bolum-izle/`;
        const er = await motorFetch(tryUrl, { headers: { 'User-Agent': UA, Referer: 'https://cizgimax.online/' }, timeoutMs: 8000 });
        if (er && er.ok) {
          const html = await er.text();
          if (html && /var\s+servers\s*=\s*JSON\.parse\(atob\(/i.test(html)) {
            epHtml = html;
            epUrl = tryUrl;
            break;
          }
        }
      } catch (_) {}
    }
  }

  if (!epHtml) return [];

  const m = epHtml.match(/var\s+servers\s*=\s*JSON\.parse\(atob\("([^"]+)"\)\)/);
  if (!m || !m[1]) return [];

  let servers = [];
  try {
    servers = JSON.parse(decodeBase64Utf8(m[1]));
  } catch (_) {
    return [];
  }
  if (!Array.isArray(servers) || !servers.length) return [];

  const out = [];
  const seen = new Set();

  await Promise.all(servers.slice(0, 6).map(async (srv) => {
    const langRaw = String(srv?.lang || '').toLowerCase();
    const isDub = /dub|tr/i.test(langRaw) || !/sub|alt/i.test(langRaw);
    const dilLabel = isDub ? 'Türkçe Dublaj' : 'Türkçe Altyazı';

    // 1) Doğrudan streamUrl (/api/stream/media/?t=...)
    if (srv.streamUrl) {
      const u = srv.streamUrl.startsWith('http') ? srv.streamUrl : `https://cizgimax.online${srv.streamUrl}`;
      try {
        const rr = await motorFetch(u, { headers: { 'User-Agent': UA, Referer: epUrl }, timeoutMs: 7000 });
        if (rr && rr.ok) {
          const ct = String(rr.headers?.get?.('content-type') || '');
          const txt = await rr.text();
          if (/mpegurl|video/i.test(ct) || txt.includes('#EXTM3U')) {
            if (!seen.has(u)) {
              seen.add(u);
              out.push({
                url: u,
                title: `${dilLabel} · 1080p`,
                quality: '1080p',
                headers: { Referer: epUrl, Origin: 'https://cizgimax.online', 'User-Agent': UA },
              });
              return;
            }
          }
        }
      } catch (_) {}
    }

    // 2) Fallback oynat yönlendirmesi (/oynat/?t=...) -> 302 hedefinden direkt medya çöz
    const p = srv.fallbackSrc || srv.src;
    if (p) {
      const oynatUrl = p.startsWith('http') ? p : `https://cizgimax.online${p}`;
      try {
        const rr = await motorFetch(oynatUrl, {
          headers: { 'User-Agent': UA, Referer: epUrl },
          redirect: 'manual',
          timeoutMs: 6000,
        });
        const loc = rr?.headers?.get?.('location') || '';
        if (loc && /^https?:\/\//i.test(loc)) {
          const direct = await extractDirectMediaFromEmbed(loc, epUrl);
          if (direct && direct.url && !seen.has(direct.url)) {
            seen.add(direct.url);
            out.push({
              url: direct.url,
              title: `${dilLabel} · 1080p`,
              quality: '1080p',
              headers: { Referer: direct.referer, 'User-Agent': UA },
            });
          }
        }
      } catch (_) {}
    }
  }));

  return out;
}

/* ── 2) Pulse Belgesel (belgeselx.com — Türkçe Dublaj Belgesel) ────────── */
export async function belgeselxGetStreams({ title = '', originalTitle = '', episode = 1 } = {}) {
  const candidates = [...new Set([originalTitle, title].filter((x) => x && x.trim().length >= 3))];
  if (!candidates.length) return [];

  let matchedPageUrl = '';
  for (const q of candidates.slice(0, 2)) {
    try {
      const r = await motorFetch(`https://belgeselx.com/arama?q=${encodeURIComponent(q)}`, {
        headers: { 'User-Agent': UA, Referer: 'https://belgeselx.com/' },
        timeoutMs: 7000,
      });
      if (!r || !r.ok) continue;
      const html = await r.text();
      const linkRe = /<a[^>]+href="(https?:\/\/belgeselx\.com\/belgesel\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      let m;
      while ((m = linkRe.exec(html)) !== null) {
        const href = m[1];
        const inner = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
        const slugText = href.split('/belgesel/')[1]?.split('?')[0]?.replace(/-/g, ' ') || '';
        if (isStrictTitleMatch(inner, candidates) || isStrictTitleMatch(slugText, candidates)) {
          matchedPageUrl = href;
          break;
        }
      }
      if (matchedPageUrl) break;
    } catch (_) {}
  }

  if (!matchedPageUrl) return [];

  try {
    const pr = await motorFetch(matchedPageUrl, {
      headers: { 'User-Agent': UA, Referer: 'https://belgeselx.com/' },
      timeoutMs: 8000,
    });
    if (!pr || !pr.ok) return [];
    const html = await pr.text();

    // Bölüm ID'sini bul (bolum=... parametresi veya sayfadaki bölüm listesi)
    let bolumId = '';
    const bm = matchedPageUrl.match(/[?&]bolum=(\d+)/);
    if (bm) bolumId = bm[1];
    if (!bolumId) {
      const em = html.match(/embedUrl["']?\s*:\s*["'][^"']*id=(\d+)/i);
      if (em) bolumId = em[1];
    }
    if (!bolumId) return [];

    // Birden fazla bölüm varsa istenen sıradaki bölümü seç
    if (Number(episode) > 1) {
      const epIds = [...new Set([...html.matchAll(/[?&]bolum=(\d+)/g)].map((x) => x[1]))];
      if (epIds[Number(episode) - 1]) bolumId = epIds[Number(episode) - 1];
    }

    const out = [];
    const seen = new Set();
    const dataFiles = ['new4', 'new5', 'new1', 'new2', 'new3', 'new6'];

    await Promise.all(dataFiles.map(async (f) => {
      try {
        const vr = await motorFetch(`https://belgeselx.com/video/data/${f}.php?id=${bolumId}&sira=1`, {
          headers: { 'User-Agent': UA, Referer: matchedPageUrl },
          timeoutMs: 7000,
        });
        if (!vr || !vr.ok) return;
        const vh = await vr.text();

        // Doğrudan .m3u8 / .mp4 (Yandex Disk / CDN vb.)
        const directMatches = [...vh.matchAll(/https?:\/\/[^"'\s<>\\]+(?:\.m3u8|\.mp4)[^"'\s<>\\]*/gi)]
          .map((x) => x[0].replace(/\\\//g, '/'))
          .filter((u) => !/reklam|ads|fragman/i.test(u));
        for (const u of directMatches) {
          if (seen.has(u)) continue;
          seen.add(u);
          out.push({
            url: u,
            title: 'Türkçe Dublaj · Belgesel HD',
            quality: '1080p',
            headers: { Referer: 'https://belgeselx.com/', 'User-Agent': UA },
          });
        }

        // Eğer doğrudan medya yoksa embed iframe'den çöz (ok.ru / mail.ru / dailymotion)
        if (!directMatches.length) {
          const ifr = vh.match(/<iframe[^>]+src=["']([^"']+)["']/i);
          if (ifr && ifr[1] && /^https?:\/\//i.test(ifr[1])) {
            const direct = await extractDirectMediaFromEmbed(ifr[1], matchedPageUrl);
            if (direct && direct.url && !seen.has(direct.url)) {
              seen.add(direct.url);
              out.push({
                url: direct.url,
                title: 'Türkçe Dublaj · Belgesel HD',
                quality: '1080p',
                headers: { Referer: direct.referer, 'User-Agent': UA },
              });
            }
          }
        }
      } catch (_) {}
    }));

    return out;
  } catch (_) {
    return [];
  }
}

/* ── 3) Pulse Roket (roketdizi.life — Çizgi Dizi + Belgesel + Niş Dizi) ─── */
function hexToBytes(hex) {
  const clean = String(hex || '').trim();
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length * 2; i += 2) {
    out[i / 2] = parseInt(clean.slice(i, i + 2), 16);
  }
  return out;
}

function b64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function decryptRoketEnc(k, enc) {
  if (!k || !enc?.ciphertext || !enc?.iv || !enc?.salt) return '';
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return '';
  const keyMat = await subtle.importKey('raw', new TextEncoder().encode(k), 'PBKDF2', false, ['deriveKey']);
  const aesKey = await subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-512', salt: hexToBytes(enc.salt), iterations: 999 },
    keyMat,
    { name: 'AES-CBC', length: 256 },
    false,
    ['decrypt']
  );
  const plain = await subtle.decrypt({ name: 'AES-CBC', iv: hexToBytes(enc.iv) }, aesKey, b64ToBytes(enc.ciphertext));
  return new TextDecoder().decode(plain).trim();
}

function mergeCookieHeader(prevCookie, setCookies) {
  const map = new Map();
  const addPair = (pair) => {
    const idx = pair.indexOf('=');
    if (idx <= 0) return;
    const name = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    if (name) map.set(name, val);
  };
  if (prevCookie) {
    for (const part of String(prevCookie).split(';')) {
      const p = part.trim();
      if (p) addPair(p);
    }
  }
  const list = Array.isArray(setCookies) ? setCookies : (setCookies ? [setCookies] : []);
  for (const raw of list) {
    const chunks = String(raw || '').split(/,(?=\s*[^;,=\s]+=[^;,]*)/);
    for (const ch of chunks) {
      const first = ch.split(';')[0]?.trim();
      if (first) addPair(first);
    }
  }
  return [...map.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
}

function toCrossSafeReferer(refererUrl, targetOrigin) {
  if (!refererUrl) return `${targetOrigin}/`;
  try {
    const u = new URL(refererUrl);
    if (u.origin === targetOrigin) return refererUrl;
    return `${u.origin}/`;
  } catch (_) {
    return `${targetOrigin}/`;
  }
}

export async function pichiveFetch(url, opts = {}) {
  const target = String(url || '').trim();
  if (!/^https?:\/\//i.test(target)) {
    return { ok: false, status: 0, url: target, contentType: '', text: '', setCookie: [] };
  }
  const method = String(opts?.method || 'GET').toUpperCase();
  const headers = { 'User-Agent': UA, ...(opts?.headers || {}) };
  const timeoutMs = Number(opts?.timeoutMs) || 12000;

  if (typeof window !== 'undefined' && typeof window.CinePulseDesktop?.netFetch === 'function') {
    try {
      const r = await window.CinePulseDesktop.netFetch(target, {
        method,
        headers,
        body: opts?.body,
        timeoutMs,
      });
      return {
        ok: Boolean(r?.ok),
        status: Number(r?.status) || 0,
        url: String(r?.url || target),
        contentType: String(r?.contentType || ''),
        text: String(r?.text || ''),
        setCookie: Array.isArray(r?.setCookie) ? r.setCookie : [],
      };
    } catch (_) {}
  }

  try {
    const r = await motorFetch(target, {
      method,
      headers,
      body: opts?.body,
      timeoutMs,
      redirect: opts?.redirect,
    });
    const text = r ? await r.text().catch(() => '') : '';
    let setCookie = [];
    try {
      if (typeof r?.headers?.getSetCookie === 'function') {
        setCookie = r.headers.getSetCookie() || [];
      } else {
        const sc = r?.headers?.get?.('set-cookie');
        if (sc) setCookie = [sc];
      }
    } catch (_) {}
    return {
      ok: Boolean(r?.ok),
      status: Number(r?.status) || 0,
      url: String(r?.url || target),
      contentType: String(r?.headers?.get?.('content-type') || ''),
      text,
      setCookie,
    };
  } catch (_) {
    return { ok: false, status: 0, url: target, contentType: '', text: '', setCookie: [] };
  }
}

function extractQualityFromLabel(...parts) {
  const joined = parts.filter(Boolean).join(' ');
  const m = joined.match(/\b(2160p|4K|1080p|720p|480p|360p)\b/i);
  return m ? m[1].toUpperCase().replace('P', 'p') : '';
}

/**
 * Pichive HLS zincirinin (`m.php` -> alt playlist `l.php` -> ilk medya segmenti)
 * gerçekten canlı (200/206, HTML 404 olmayan) olduğunu doğrular.
 * Ölü CDN segmentlerini (örn. `lkm-viujlj.*.com/.../*.jpg?v=1` -> 404) oynatıcıya
 * vermeden önce eler; böylece oynatıcı readyState: 0'da takılmaz.
 */
async function probePichivePlayable(playlistUrl, headers = {}) {
  if (!playlistUrl || !/^https?:\/\//i.test(playlistUrl)) return false;
  const isHtmlError = (res) => {
    const ct = String(res?.contentType || '').toLowerCase();
    const head = String(res?.text || '').slice(0, 240);
    return ct.includes('text/html') && /<html|<!doctype|404\s+not\s+found|502\s+bad|503\s+service/i.test(head);
  };
  const firstNonCommentLine = (txt) =>
    String(txt || '').split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#')) || '';

  try {
    const masterRes = await pichiveFetch(playlistUrl, { headers, timeoutMs: 5000 });
    if (!masterRes || !masterRes.ok || !masterRes.text || !masterRes.text.includes('#EXTM3U')) {
      return false;
    }
    const masterBase = /^https?:\/\//i.test(masterRes.url) ? masterRes.url : playlistUrl;
    const isMaster = /#EXT-X-STREAM-INF/i.test(masterRes.text);
    const nextLine = firstNonCommentLine(masterRes.text);
    if (!nextLine) return false;

    let targetUrl;
    try { targetUrl = new URL(nextLine, masterBase).href; } catch (_) { return false; }

    let segUrl = targetUrl;
    if (isMaster || /\/[ml]\.php(?:[?#]|$)|\.m3u8(?:[?#]|$)/i.test(targetUrl)) {
      const childRes = await pichiveFetch(targetUrl, { headers, timeoutMs: 5000 });
      if (!childRes || !childRes.ok || !childRes.text || !childRes.text.includes('#EXTM3U')) {
        return false;
      }
      const childBase = /^https?:\/\//i.test(childRes.url) ? childRes.url : targetUrl;
      const segLine = firstNonCommentLine(childRes.text);
      if (!segLine) return false;
      try { segUrl = new URL(segLine, childBase).href; } catch (_) { return false; }
    }

    const segRes = await pichiveFetch(segUrl, {
      headers: { ...headers, Range: 'bytes=0-15' },
      timeoutMs: 5000,
    });
    if (!segRes || (segRes.status !== 200 && segRes.status !== 206)) return false;
    if (isHtmlError(segRes)) return false;
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Pichive (`pichive.online/multiplayer.php?v=...` / `iframe.php?v=...`) ve benzeri
 * embed sayfalarından doğrudan `source2.php` JSON veya inline `.m3u8` / `file:` akışı çözer.
 */
export async function resolvePichiveEmbed(embedUrl, refererUrl, opts = {}) {
  let normUrl = String(embedUrl || '').trim();
  if (!normUrl) return [];
  if (normUrl.startsWith('//')) normUrl = `https:${normUrl}`;
  if (!/^https?:\/\//i.test(normUrl)) return [];
  if (/drive\.google\.com|youtube\.com|youtu\.be/i.test(normUrl)) return [];

  let uo;
  try {
    uo = new URL(normUrl);
  } catch (_) {
    return [];
  }
  const embedHost = uo.host;
  const embedOrigin = uo.origin;
  const isPichiveHost = /(?:^|\.)pichive\.online$/i.test(embedHost);
  const safeReferer = toCrossSafeReferer(refererUrl, embedOrigin);

  const pageRes = await pichiveFetch(normUrl, {
    headers: {
      Referer: safeReferer,
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
    timeoutMs: 12000,
  });
  if (!pageRes || !pageRes.ok || !pageRes.text) return [];

  const html = pageRes.text;
  const opMatch = html.match(/openPlayer\s*\(\s*['"]([^'"]+)['"]/i);
  if (opMatch && opMatch[1]) {
    const playList = opMatch[1];
    const cookieHeader = mergeCookieHeader('', pageRes.setCookie);
    const sourceUrl = `https://${embedHost}/source2.php?v=${encodeURIComponent(playList)}`;
    const srcRes = await pichiveFetch(sourceUrl, {
      headers: {
        Referer: normUrl,
        Origin: embedOrigin,
        'X-Requested-With': 'XMLHttpRequest',
        Accept: 'application/json, text/javascript, */*; q=0.01',
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
      timeoutMs: 9000,
    });
    if (srcRes && srcRes.ok && srcRes.text) {
      let data = null;
      try {
        data = JSON.parse(srcRes.text);
      } catch (_) {}
      if (data?.state && Array.isArray(data?.playlist)) {
        const candidates = [];
        const seen = new Set();
        for (const item of data.playlist) {
          const sources = Array.isArray(item?.sources) ? item.sources : [];
          for (const src of sources) {
            let fileUrl = String(src?.file || '').trim();
            if (!fileUrl) continue;
            if (fileUrl.startsWith('//')) fileUrl = `https:${fileUrl}`;
            else if (fileUrl.startsWith('/')) fileUrl = `${embedOrigin}${fileUrl}`;
            if (!/^https?:\/\//i.test(fileUrl) || seen.has(fileUrl)) continue;
            seen.add(fileUrl);
            const titleText = String(src?.title || src?.label || '').trim() || 'Türkçe Dublaj';
            const labelText = String(src?.label || '').trim();
            const streamHeaders = {
              Referer: `${embedOrigin}/`,
              Origin: embedOrigin,
              'User-Agent': UA,
              ...(cookieHeader ? { Cookie: cookieHeader } : {}),
            };
            candidates.push({
              file: fileUrl,
              url: fileUrl,
              title: titleText,
              label: labelText || titleText,
              type: String(src?.type || 'hls'),
              headers: streamHeaders,
              pichiveVerified: true,
            });
          }
        }
        if (candidates.length) {
          const checked = await Promise.all(
            candidates.slice(0, 4).map(async (c) => {
              const alive = isPichiveHost
                ? await probePichivePlayable(c.file, c.headers)
                : true;
              return alive ? c : null;
            })
          );
          const liveStreams = checked.filter(Boolean);
          if (!liveStreams.length && typeof opts?.onAllDead === 'function') {
            try { opts.onAllDead(); } catch (_) {}
          }
          return liveStreams;
        }
      }
    }
  }

  // PoW kapısı (`NP_GATE`) bulunan sayfalarda hesaplama yapılmaz; yalnız doğrudan medya regex fallback çalışır.
  if (isPichiveHost && /NP_GATE\s*=/.test(html)) {
    return [];
  }

  const m3 = html.match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/i)
    || html.match(/file\s*:\s*["'](https?:\/\/[^"']+)["']/i);
  const direct = m3 && (m3[1] || m3[0]) ? (m3[1] || m3[0]).replace(/\\\//g, '/') : '';
  if (!direct || /trailer|fragman|reklam|doubleclick/i.test(direct)) return [];

  return [{
    file: direct,
    url: direct,
    title: '',
    label: '',
    type: /\.mp4(\?|$)/i.test(direct) ? 'mp4' : 'hls',
    headers: {
      Referer: `${embedOrigin}/`,
      Origin: embedOrigin,
      'User-Agent': UA,
    },
    pichiveVerified: false,
  }];
}

async function fetchRoketEmbedHtml(embedUrl, referer) {
  // Electron'da Chromium TLS (netFetch) Cloudflare'li embed hostlarinda 200 verir
  if (typeof window !== 'undefined' && typeof window.CinePulseDesktop?.netFetch === 'function') {
    try {
      const r = await window.CinePulseDesktop.netFetch(embedUrl, {
        headers: { 'User-Agent': UA, Referer: referer, Origin: 'https://roketdizi.life' },
        timeoutMs: 9000,
      });
      if (r && r.ok && r.text) return r.text;
    } catch (_) {}
  }
  try {
    const r = await motorFetch(embedUrl, {
      headers: { 'User-Agent': UA, Referer: referer, Origin: 'https://roketdizi.life' },
      timeoutMs: 8000,
    });
    if (r && r.ok) return await r.text();
  } catch (_) {}
  return '';
}

export async function roketdiziGetStreams({ title = '', originalTitle = '', season = 1, episode = 1 } = {}) {
  const candidates = [...new Set([originalTitle, title].filter((x) => x && x.trim().length >= 2))];
  if (!candidates.length) return [];

  const slugs = [...new Set(candidates.map(slugify).filter(Boolean))];
  let basePageUrl = '';
  let baseHtml = '';

  for (const sl of slugs) {
    const tryUrl = `https://roketdizi.life/dizi/${sl}/sezon-${season}/bolum-${episode}`;
    try {
      const r = await motorFetch(tryUrl, { headers: { 'User-Agent': UA, Referer: 'https://roketdizi.life/' }, timeoutMs: 8000 });
      if (r && r.ok) {
        const html = await r.text();
        if (html && html.includes('\\"enc\\":')) {
          basePageUrl = tryUrl;
          baseHtml = html;
          break;
        }
      }
    } catch (_) {}
  }

  if (!baseHtml) return [];

  // Sayfadaki aktif sekmenin gercek dublaj durumunu oku (sayfanin baska yerinde dub:true gecmesi yaniltmasin)
  const activeTabM = baseHtml.match(/\\"on\\":true,\\"dub\\":(true|false)/);
  const baseIsDub = activeTabM ? activeTabM[1] === 'true' : false;
  const pageVariants = [{ url: basePageUrl, html: baseHtml, isDub: baseIsDub }];
  const hrefRe = /\\"label\\":\\"([^"\\]+)\\",\\"quality\\":\\"[^"\\]*\\",\\"href\\":\\"(\/dizi\/[^"\\]+)\\",\\"on\\":false,\\"dub\\":(true|false)/g;
  const extraTargets = [];
  let hm;
  while ((hm = hrefRe.exec(baseHtml)) !== null) {
    const u = `https://roketdizi.life${hm[2]}`;
    const dub = hm[3] === 'true';
    if (!extraTargets.some((x) => x.url === u)) extraTargets.push({ url: u, isDub: dub });
  }
  // Dublaj sekmelerini en basa al (hedef: her dizide once gercek Turkce Dublaj!)
  extraTargets.sort((a, b) => Number(b.isDub) - Number(a.isDub));

  await Promise.all(extraTargets.slice(0, 3).map(async (t) => {
    try {
      const r = await motorFetch(t.url, { headers: { 'User-Agent': UA, Referer: basePageUrl }, timeoutMs: 8000 });
      if (r && r.ok) {
        const html = await r.text();
        if (html && html.includes('\\"enc\\":')) pageVariants.push({ url: t.url, html, isDub: t.isDub });
      }
    } catch (_) {}
  }));

  // Dublaj varyantlari once islensin
  pageVariants.sort((a, b) => Number(b.isDub) - Number(a.isDub));

  const out = [];
  const seen = new Set();

  // Electron veya Android native gizli tarayici ile pichive.online gibi JS/CF korumali embedleri coz
  const nativeSniff = async (embedUrl, referer) => {
    try {
      if (typeof window !== 'undefined' && typeof window.CinePulseDesktop?.sniffStream === 'function') {
        const sn = await window.CinePulseDesktop.sniffStream(embedUrl, { referer, timeoutMs: 10500, maxMatches: 1 });
        const hit = sn?.streamUrl ? sn : (Array.isArray(sn?.streams) ? sn.streams[0] : null);
        if (hit && hit.streamUrl) {
          return { url: hit.streamUrl, headers: hit.headers || { Referer: embedUrl, 'User-Agent': UA } };
        }
      }
      if (typeof window !== 'undefined' && typeof window.CinePulseWebView?.sniffStream === 'function') {
        const sn = await window.CinePulseWebView.sniffStream(embedUrl, { referer, timeoutMs: 10500 });
        if (sn && sn.streamUrl) {
          return { url: sn.streamUrl, headers: sn.headers || { Referer: embedUrl, 'User-Agent': UA } };
        }
      }
    } catch (_) {}
    return null;
  };

  await Promise.all(pageVariants.slice(0, 4).map(async (pv) => {
    const mEnc = pv.html.match(/\\"enc\\":\{\\"ciphertext\\":\\"([^"\\]+)\\",\\"iv\\":\\"([0-9a-f]+)\\",\\"salt\\":\\"([0-9a-f]+)\\"\},\\"k\\":\\"([^"\\]+)\\"/);
    if (!mEnc) return;
    try {
      let embedUrl = await decryptRoketEnc(mEnc[4], { ciphertext: mEnc[1], iv: mEnc[2], salt: mEnc[3] });
      if (!embedUrl) return;
      if (embedUrl.startsWith('//')) embedUrl = `https:${embedUrl}`;

      let resolvedStreams = [];
      let isPoWGated = false;
      let pichiveAllDead = false;

      if (/pichive\.online/i.test(embedUrl)) {
        resolvedStreams = await resolvePichiveEmbed(embedUrl, pv.url, {
          onAllDead: () => { pichiveAllDead = true; },
        });
        isPoWGated = !resolvedStreams.length && /four\.pichive\.online/i.test(embedUrl);
      } else {
        const eh = await fetchRoketEmbedHtml(embedUrl, pv.url);
        if (eh) {
          const m3 = eh.match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/i)
            || eh.match(/file\s*:\s*["'](https?:\/\/[^"']+)["']/i);
          const inlineUrl = (m3 && (m3[1] || m3[0])) ? (m3[1] || m3[0]).replace(/\\\//g, '/') : '';
          if (inlineUrl) {
            resolvedStreams = [{
              url: inlineUrl,
              title: '',
              headers: { Referer: embedUrl, 'User-Agent': UA },
              pichiveVerified: false,
            }];
          }
        }
        if (!resolvedStreams.length) {
          resolvedStreams = await resolvePichiveEmbed(embedUrl, pv.url, {
            onAllDead: () => { pichiveAllDead = true; },
          });
        }
      }

      // pichive.online gibi JS/Cloudflare korumali embedlerde (ozellikle Dublaj sekmelerinde) native sniffer devreye girer
      // Anca source2.php zaten tum adaylarin olu (404) oldugunu kanitladiysa hidden browser acilmaz.
      if (!resolvedStreams.length && pv.isDub && !isPoWGated && !pichiveAllDead) {
        const sniffed = await nativeSniff(embedUrl, pv.url);
        if (sniffed && sniffed.url) {
          const isSniffedPichive = /pichive\.online/i.test(sniffed.url);
          const sniffAlive = isSniffedPichive
            ? await probePichivePlayable(sniffed.url, sniffed.headers)
            : true;
          if (sniffAlive) {
            resolvedStreams = [{
              url: sniffed.url,
              title: '',
              headers: sniffed.headers,
              pichiveVerified: isSniffedPichive,
            }];
          }
        }
      }

      for (const s of resolvedStreams) {
        const streamUrl = String(s?.file || s?.url || '').trim();
        if (!streamUrl || seen.has(streamUrl)) continue;
        seen.add(streamUrl);
        const sTitle = String(s?.title || s?.label || '').trim();
        const isDub = pv.isDub || /dublaj|tr\s*dub|türkçe\s*ses|turkce\s*ses/i.test(sTitle);
        const dilLabel = isDub ? 'Türkçe Dublaj' : 'Türkçe Altyazı';
        const q = extractQualityFromLabel(sTitle, s?.label) || '1080p';
        out.push({
          url: streamUrl,
          title: `${dilLabel} · ${q}`,
          quality: q,
          headers: s?.headers || { Referer: embedUrl, 'User-Agent': UA },
          pichiveVerified: Boolean(s?.pichiveVerified),
        });
      }
    } catch (_) {}
  }));

  out.sort((a, b) => Number(/dublaj/i.test(b.title)) - Number(/dublaj/i.test(a.title)));
  return out;
}

/* ── 3b) Pulse Roll (diziroll.club — Türkçe Dublaj & Altyazılı Yabancı Dizi) ─ */
function isRealDizirollEpisodeHtml(html) {
  return Boolean(
    html
    && /<iframe[^>]+(?:data-src|src)=["'](?:https?:)?\/\/[^"']+["']/i.test(html)
    && /series-watch-player/i.test(html)
  );
}

function extractDizirollIframeUrls(html) {
  const urls = [];
  const seen = new Set();
  const re = /<iframe[^>]+(?:data-src|src)=["']((?:https?:)?\/\/[^"']+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    let u = String(m[1] || '').trim();
    if (!u) continue;
    if (u.startsWith('//')) u = `https:${u}`;
    if (!/^https?:\/\//i.test(u)) continue;
    if (/googletagmanager|doubleclick|googlesyndication|facebook\.com|google\.com\/recaptcha/i.test(u)) continue;
    if (!seen.has(u)) {
      seen.add(u);
      urls.push(u);
    }
  }
  return urls;
}

export async function dizirollGetStreams({ title = '', originalTitle = '', season = 1, episode = 1 } = {}) {
  const candidates = [...new Set([originalTitle, title].filter((x) => x && x.trim().length >= 2))];
  if (!candidates.length) return [];

  const sNum = Math.max(1, Number(season) || 1);
  const eNum = Math.max(1, Number(episode) || 1);

  const slugs = [...new Set(
    candidates.flatMap((c) => [slugify(c), slugify(String(c).replace(/['’]/g, ''))]).filter(Boolean)
  )];

  const probeDizirollSlug = async (slug) => {
    const targets = [
      { url: `https://diziroll.club/dizi/${slug}-turkce-dublaj/sezon-${sNum}/bolum-${eNum}`, isDubHint: true },
      { url: `https://diziroll.club/dizi/${slug}/sezon-${sNum}/bolum-${eNum}`, isDubHint: false },
    ];
    const results = await Promise.all(targets.map(async (t) => {
      try {
        const r = await motorFetch(t.url, {
          headers: { 'User-Agent': UA, Referer: 'https://diziroll.club/' },
          timeoutMs: 12000,
        });
        if (!r || !r.ok) return null;
        const html = await r.text();
        if (!isRealDizirollEpisodeHtml(html)) return null;
        return { url: t.url, html, isDubHint: t.isDubHint };
      } catch (_) {
        return null;
      }
    }));
    return results.filter(Boolean);
  };

  let epPages = [];
  for (const sl of slugs) {
    const found = await probeDizirollSlug(sl);
    if (found.length) {
      epPages.push(...found);
      break;
    }
  }

  // Doğrudan slug tutmadıysa /bg/searchcontent ile gerçek dizi slug'ını ara
  if (!epPages.length) {
    const queries = [...new Set([
      ...candidates,
      ...candidates.map((c) => c.split(/[:\-–(]/)[0].trim()).filter((x) => x.length >= 3),
    ])].slice(0, 2);

    let matchedSlug = '';
    for (const q of queries) {
      if (matchedSlug) break;
      try {
        const sr = await motorFetch('https://diziroll.club/bg/searchcontent', {
          method: 'POST',
          headers: {
            'User-Agent': UA,
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest',
            Origin: 'https://diziroll.club',
            Referer: 'https://diziroll.club/',
          },
          body: `searchterm=${encodeURIComponent(q)}`,
          timeoutMs: 7000,
        });
        if (!sr || !sr.ok) continue;
        let rawBody = await sr.text();
        try {
          const parsed = JSON.parse(rawBody);
          if (parsed?.data?.html) rawBody = String(parsed.data.html);
        } catch (_) {}
        const unescaped = rawBody.replace(/\\\//g, '/');
        const linkRe = /<a[^>]+href=["'](?:https?:\/\/diziroll\.club)?\/dizi\/([a-z0-9-]+?)(?:-turkce-dublaj)?\/?(?:["'#?][^>]*)>([\s\S]*?)<\/a>/gi;
        let lm;
        while ((lm = linkRe.exec(unescaped)) !== null) {
          const candSlug = lm[1];
          const candText = lm[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
          const titleAttr = lm[0].match(/\btitle=["']([^"']+)["']/i)?.[1] || '';
          if (
            isStrictTitleMatch(candText, candidates)
            || isStrictTitleMatch(titleAttr, candidates)
            || isStrictTitleMatch(candSlug.replace(/-/g, ' '), candidates)
          ) {
            matchedSlug = candSlug;
            break;
          }
        }
      } catch (_) {}
    }

    if (matchedSlug) {
      epPages = await probeDizirollSlug(matchedSlug);
    }
  }

  if (!epPages.length) return [];

  const embedJobs = [];
  const seenEmbed = new Set();

  await Promise.all(epPages.map(async (ep) => {
    const htmlVariants = [ep.html];
    // ?player=2 (ve yoksa ?player=1) bağlantısı varsa paralel çek
    const p2Match = ep.html.match(/href=["']([^"']*[?&]player=2(?:&[^"']*)?)["']/i)
      || ep.html.match(/href=["']([^"']*[?&]player=1(?:&[^"']*)?)["']/i);
    if (p2Match && p2Match[1]) {
      const pUrl = p2Match[1].startsWith('http') ? p2Match[1] : `https://diziroll.club${p2Match[1].startsWith('/') ? '' : '/'}${p2Match[1]}`;
      if (pUrl !== ep.url) {
        try {
          const pr = await motorFetch(pUrl, {
            headers: { 'User-Agent': UA, Referer: ep.url },
            timeoutMs: 7000,
          });
          if (pr && pr.ok) {
            const pHtml = await pr.text();
            if (isRealDizirollEpisodeHtml(pHtml)) htmlVariants.push(pHtml);
          }
        } catch (_) {}
      }
    }

    for (const hv of htmlVariants) {
      for (const embedUrl of extractDizirollIframeUrls(hv)) {
        const key = `${ep.isDubHint ? 'dub' : 'sub'}:${embedUrl}`;
        if (seenEmbed.has(key)) continue;
        seenEmbed.add(key);
        embedJobs.push({ embedUrl, refererUrl: ep.url, isDubHint: ep.isDubHint });
      }
    }
  }));

  if (!embedJobs.length) return [];

  const out = [];
  const seenStream = new Set();

  await Promise.all(embedJobs.map(async (job) => {
    try {
      const resolved = await resolvePichiveEmbed(job.embedUrl, job.refererUrl);
      for (const s of resolved) {
        const streamUrl = String(s?.file || s?.url || '').trim();
        if (!streamUrl || seenStream.has(streamUrl)) continue;
        seenStream.add(streamUrl);
        const sTitle = String(s?.title || s?.label || '').trim();
        const isDub = job.isDubHint || /dublaj|tr\s*dub|türkçe\s*ses|turkce\s*ses/i.test(sTitle);
        const dilLabel = isDub ? 'Türkçe Dublaj' : 'Türkçe Altyazı';
        const q = extractQualityFromLabel(sTitle, s?.label) || '1080p';
        out.push({
          url: streamUrl,
          title: `${dilLabel} · ${q}`,
          quality: q,
          headers: s?.headers || { Referer: job.embedUrl, 'User-Agent': UA },
          pichiveVerified: Boolean(s?.pichiveVerified || /pichive\.online/i.test(job.embedUrl)),
        });
      }
    } catch (_) {}
  }));

  out.sort((a, b) => Number(/dublaj/i.test(b.title)) - Number(/dublaj/i.test(a.title)));
  return out;
}

/* ── 4) Pulse Land (animland.net — Türkçe Dublaj & Altyazılı Anime / Çizgi Dizi) ─ */
export async function animlandGetStreams({ tmdbId = '', title = '', originalTitle = '', season = 1, episode = 1 } = {}) {
  const candidates = [...new Set([originalTitle, title].filter((x) => x && x.trim().length >= 2))];
  if (!candidates.length) return [];

  const apiHeaders = {
    'User-Agent': UA,
    Origin: 'https://www.animland.net',
    Referer: 'https://www.animland.net/',
  };

  let matched = null;
  for (const q of candidates.slice(0, 2)) {
    try {
      const r = await motorFetch(`https://api.animland.net/page/search?value=${encodeURIComponent(q)}`, {
        headers: apiHeaders,
        timeoutMs: 7000,
      });
      if (!r || !r.ok) continue;
      const j = await r.json().catch(() => null);
      const list = j?.page?.data;
      if (!Array.isArray(list) || !list.length) continue;

      if (tmdbId) {
        matched = list.find((item) => String(item?.tmdb_id || '') === String(tmdbId));
      }
      if (!matched) {
        matched = list.find((item) => isStrictTitleMatch(item?.name || item?.name_tr || '', candidates));
      }
      if (matched) break;
    } catch (_) {}
  }

  if (!matched || !matched.ID) return [];

  const out = [];
  const seen = new Set();
  const sNum = Math.max(1, Number(season) || 1);
  const eNum = Math.max(1, Number(episode) || 1);

  for (const server of ['2', '1']) {
    try {
      const r = await motorFetch(
        `https://api.animland.net/anime/source?id=${encodeURIComponent(matched.ID)}&season=${sNum}&episode=${eNum}&server=${server}`,
        { headers: apiHeaders, timeoutMs: 7000 }
      );
      if (!r || !r.ok) continue;
      const j = await r.json().catch(() => null);
      if (!j || !j.success || !Array.isArray(j.groups) || !j.groups.length) continue;

      const subs = Array.isArray(j.subtitles)
        ? j.subtitles
            .map((s) => ({
              src: s?.url || s?.link || s?.src || '',
              url: s?.url || s?.link || s?.src || '',
              label: s?.label || s?.name || s?.lang || 'Türkçe',
              lang: /tr|türk/i.test(String(s?.lang || s?.label || '')) ? 'tr' : (s?.lang || 'tr'),
            }))
            .filter((s) => s.src)
        : [];

      for (const grp of j.groups) {
        const gName = String(grp?.name || grp?.group || '').toLowerCase();
        const isDub = /dublaj|türkçe\s*ses|turkce\s*ses|\btr\b.*dub/i.test(gName);
        const dilLabel = isDub ? 'Türkçe Dublaj' : 'Türkçe Altyazı';
        const items = Array.isArray(grp?.items) ? grp.items : [];
        const sorted = [...items].sort((a, b) => (Number(b?.quality) || 0) - (Number(a?.quality) || 0));
        for (const it of sorted.slice(0, 2)) {
          const link = String(it?.link || '').trim();
          if (!link || seen.has(link)) continue;
          seen.add(link);
          const q = it?.quality ? `${it.quality}p` : '720p';
          out.push({
            url: link,
            title: `${dilLabel} · ${q}`,
            quality: q,
            headers: { Referer: 'https://www.animland.net/', 'User-Agent': UA },
            ...(subs.length ? { subtitles: subs } : {}),
          });
        }
      }
      if (out.length) break;
    } catch (_) {}
  }

  return out;
}

/* ── 5) Pulse Sezon (sezonlukdizi.cc — Türkçe Dublaj & Altyazılı Dizi Motoru) ─ */
export async function sezonlukdiziGetStreams({ title = '', originalTitle = '', season = 1, episode = 1 } = {}) {
  const origin = 'https://sezonlukdizi.cc';
  const candidates = [...new Set([originalTitle, title].filter((x) => x && x.trim().length >= 2))];
  if (!candidates.length) return [];

  const szdHeaders = {
    'User-Agent': UA,
    Referer: `${origin}/`,
    Origin: origin,
    'X-Requested-With': 'XMLHttpRequest',
  };

  let seriesPath = '';
  for (const q of candidates.slice(0, 2)) {
    try {
      const r = await motorFetch(`${origin}/ajax/arama.asp`, {
        method: 'POST',
        headers: { ...szdHeaders, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
        body: `q=${encodeURIComponent(q)}`,
        timeoutMs: 7000,
      });
      if (!r || !r.ok) continue;
      const j = await r.json().catch(() => null);
      const list = j?.results?.diziler?.results;
      if (!Array.isArray(list) || !list.length) continue;
      const hit = list.find((it) => isStrictTitleMatch(String(it?.title || '').replace(/\(\d{4}\)/g, '').trim(), candidates))
        || list.find((it) => {
          const slug = String(it?.url || '').match(/\/diziler\/([^/]+?)(?:-izle)?\.html/i)?.[1] || '';
          return slug && isStrictTitleMatch(slug.replace(/-/g, ' '), candidates);
        });
      if (hit?.url) {
        seriesPath = String(hit.url).trim();
        break;
      }
    } catch (_) {}
  }

  if (!seriesPath) return [];
  const slugMatch = seriesPath.match(/\/diziler\/([^/]+?)\.html/i);
  if (!slugMatch || !slugMatch[1]) return [];
  const slug = slugMatch[1];

  const sNum = Math.max(1, Number(season) || 1);
  const eNum = Math.max(1, Number(episode) || 1);
  const epUrl = `${origin}/${slug}/${sNum}-sezon-${eNum}-bolum.html`;

  let epHtml = '';
  try {
    const r = await motorFetch(epUrl, {
      headers: { 'User-Agent': UA, Referer: `${origin}/` },
      timeoutMs: 8000,
    });
    if (!r || !r.ok) return [];
    epHtml = await r.text();
  } catch (_) {
    return [];
  }
  if (!epHtml) return [];

  const bidMatch = epHtml.match(/\bbid=["'](\d+)["']/i) || epHtml.match(/id=["']dilsec["'][^>]*data-id=["'](\d+)["']/i);
  if (!bidMatch || !bidMatch[1]) return [];
  const bid = bidMatch[1];

  const nativeSniff = async (embedUrl, referer) => {
    try {
      if (typeof window !== 'undefined' && typeof window.CinePulseDesktop?.sniffStream === 'function') {
        const sn = await window.CinePulseDesktop.sniffStream(embedUrl, { referer, timeoutMs: 11000, maxMatches: 1 });
        const hit = sn?.streamUrl ? sn : (Array.isArray(sn?.streams) ? sn.streams[0] : null);
        if (hit && hit.streamUrl) {
          return { url: hit.streamUrl, headers: hit.headers || { Referer: embedUrl, 'User-Agent': UA } };
        }
      }
      if (typeof window !== 'undefined' && typeof window.CinePulseWebView?.sniffStream === 'function') {
        const sn = await window.CinePulseWebView.sniffStream(embedUrl, { referer, timeoutMs: 11000 });
        if (sn && sn.streamUrl) {
          return { url: sn.streamUrl, headers: sn.headers || { Referer: embedUrl, 'User-Agent': UA } };
        }
      }
    } catch (_) {}
    return null;
  };

  const out = [];
  const seen = new Set();
  let rateLimited = false;

  // dil=0 -> Türkçe Dublaj, dil=1 -> Türkçe Altyazı (sıralı — Cloudflare 1015 rate-limit koruması)
  for (const { dil, isDub } of [{ dil: 0, isDub: true }, { dil: 1, isDub: false }]) {
    if (rateLimited) break;
    try {
      const ar = await motorFetch(`${origin}/ajax/dataAlternatif22.asp`, {
        method: 'POST',
        headers: {
          ...szdHeaders,
          Referer: epUrl,
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        },
        body: `bid=${encodeURIComponent(bid)}&dil=${dil}`,
        timeoutMs: 7000,
      });
      if (!ar || !ar.ok) {
        if (ar && ar.status === 429) rateLimited = true;
        continue;
      }
      const aj = await ar.json().catch(() => null);
      const alts = Array.isArray(aj?.data) ? aj.data : [];
      if (!alts.length) continue;

      // CAPTCHA istemeyen Filemoon/Okru/Sibnet benzeri alternatifleri once dene
      const sorted = [...alts].sort((a, b) => {
        const score = (x) => (/filemoon|byse|ok\.?ru|sibnet/i.test(String(x?.baslik || '')) ? 0 : 1);
        return score(a) - score(b);
      });

      for (const alt of sorted.slice(0, 3)) {
        if (rateLimited) break;
        if (!alt?.id) continue;
        try {
          const er = await motorFetch(`${origin}/ajax/dataEmbed22.asp`, {
            method: 'POST',
            headers: {
              ...szdHeaders,
              Referer: epUrl,
              'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            },
            body: `id=${encodeURIComponent(alt.id)}`,
            timeoutMs: 7000,
          });
          if (!er || !er.ok) {
            if (er && er.status === 429) rateLimited = true;
            continue;
          }
          const eHtml = await er.text();
          // Cloudflare Error 1015 rate-limit -> hemen dur
          if (/error\s*1015|you are being rate limited/i.test(eHtml)) {
            rateLimited = true;
            break;
          }
          // CAPTCHA kapili kaynaklari (/ajax/reCAPTCHADATA.asp) kesinlikle atla
          if (!eHtml || /reCAPTCHADATA|recaptcha|captcha/i.test(eHtml)) continue;
          const iframeM = eHtml.match(/<iframe[^>]+src=["']([^"']+)["']/i);
          if (!iframeM || !iframeM[1]) continue;
          let embedUrl = iframeM[1].trim();
          if (embedUrl.startsWith('//')) embedUrl = `https:${embedUrl}`;
          if (!/^https?:\/\//i.test(embedUrl)) continue;

          let resolvedUrl = '';
          let resolvedHeaders = { Referer: embedUrl, 'User-Agent': UA };

          // Byse/Filemoon JSON settings (captcha_required kontrolü) + details -> embed_frame_url -> sniffStream
          const byseM = embedUrl.match(/^(https?:\/\/[^/]+)\/e\/([a-z0-9_-]+)/i);
          if (byseM) {
            let targetFrame = embedUrl;
            let captchaRequired = false;
            try {
              const dr = await motorFetch(`${byseM[1]}/api/videos/${encodeURIComponent(byseM[2])}/embed/details`, {
                headers: { 'User-Agent': UA, Referer: `${origin}/`, Origin: origin },
                timeoutMs: 6500,
              });
              if (dr && dr.ok) {
                const dj = await dr.json().catch(() => null);
                if (dj?.embed_frame_url && /^https?:\/\//i.test(dj.embed_frame_url)) {
                  targetFrame = dj.embed_frame_url;
                }
              }
            } catch (_) {}
            try {
              const frameOrigin = new URL(targetFrame).origin;
              const sr = await motorFetch(`${frameOrigin}/api/videos/${encodeURIComponent(byseM[2])}/embed/settings`, {
                headers: {
                  'User-Agent': UA,
                  Referer: targetFrame,
                  Origin: frameOrigin,
                  'X-Embed-Origin': origin,
                  'X-Embed-Referer': `${origin}/`,
                  'X-Embed-Parent': embedUrl,
                },
                timeoutMs: 5000,
              });
              if (sr && sr.ok) {
                const sj = await sr.json().catch(() => null);
                if (sj && sj.captcha_required === true) captchaRequired = true;
              }
            } catch (_) {}
            // Byse/Filemoon captcha_required=true ise sniffStream'de zaman kaybetmeden atla
            if (captchaRequired) continue;
            const sn = await nativeSniff(targetFrame, `${byseM[1]}/`);
            if (sn?.url) {
              resolvedUrl = sn.url;
              resolvedHeaders = sn.headers;
            }
          } else {
            // Standart embed: once dogrudan .m3u8/file regex dene, yoksa native sniff
            const eh = await motorFetch(embedUrl, { headers: { 'User-Agent': UA, Referer: epUrl }, timeoutMs: 6500 })
              .then((x) => (x && x.ok ? x.text() : '')).catch(() => '');
            if (eh) {
              const m3 = eh.match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/i)
                || eh.match(/file\s*:\s*["'](https?:\/\/[^"']+)["']/i);
              if (m3 && (m3[1] || m3[0])) {
                resolvedUrl = (m3[1] || m3[0]).replace(/\\\//g, '/');
              }
            }
            if (!resolvedUrl) {
              const sn = await nativeSniff(embedUrl, epUrl);
              if (sn?.url) {
                resolvedUrl = sn.url;
                resolvedHeaders = sn.headers;
              }
            }
          }

          if (!resolvedUrl || seen.has(resolvedUrl)) continue;
          seen.add(resolvedUrl);
          const dilLabel = isDub ? 'Türkçe Dublaj' : 'Türkçe Altyazı';
          const q = Number(alt.kalite) >= 4 ? '1080p' : '720p';
          out.push({
            url: resolvedUrl,
            title: `${dilLabel} · ${q}`,
            quality: q,
            headers: resolvedHeaders,
          });
          // Bu dilde geçerli bir yayın bulunduysa diğer alternatifleri gereksiz sorgulama (rate-limit koruması)
          break;
        } catch (_) {}
      }
    } catch (_) {}
  }

  return out;
}


/* ── 6) Pulse Vix+ (ha.vixolity.com — Doğrudan Çoklu Ses / TR Dublaj HLS) ─ */
const VIXOLITY_TMDB_KEY = '500330721680edb6d5f7f12ba7cd9023';

export async function vixolityGetStreams({ tmdbId = '', imdbId = '', season = 1, episode = 1 } = {}) {
  let imdb = String(imdbId || '').trim();
  if (!/^tt\d+$/i.test(imdb) && tmdbId) {
    try {
      const er = await motorFetch(
        `https://api.themoviedb.org/3/tv/${encodeURIComponent(tmdbId)}/external_ids?api_key=${VIXOLITY_TMDB_KEY}`,
        { headers: { 'User-Agent': UA, Accept: 'application/json' }, timeoutMs: 5500 }
      );
      if (er && er.ok) {
        const ej = await er.json().catch(() => null);
        if (ej?.imdb_id && /^tt\d+$/i.test(String(ej.imdb_id))) {
          imdb = String(ej.imdb_id).trim();
        }
      }
    } catch (_) {}
  }
  if (!/^tt\d+$/i.test(imdb)) return [];

  const sNum = Math.max(1, Number(season) || 1);
  const eNum = Math.max(1, Number(episode) || 1);
  const ePad = String(eNum).padStart(2, '0');
  const masterUrl = `https://ha.vixolity.com/vs/${imdb}/s${sNum}/e${ePad}`;
  const reqHeaders = { 'User-Agent': UA, Accept: '*/*' };

  try {
    const r = await motorFetch(masterUrl, { headers: reqHeaders, timeoutMs: 6500 });
    if (!r || !r.ok) return [];
    const text = await r.text();
    if (!text || !text.includes('#EXTM3U')) return [];

    // Gerçek ses ve altyazı kanallarını master playlist'ten dürüstçe oku
    const audioLines = text.match(/#EXT-X-MEDIA:TYPE=AUDIO[^\n]*/gi) || [];
    const subLines = text.match(/#EXT-X-MEDIA:TYPE=SUBTITLES[^\n]*/gi) || [];
    const hasTrAudio = audioLines.some((l) => /LANGUAGE="(?:tr|tur)[^"]*"|NAME="[^"]*(?:türk|turk|dublaj|\btr\b)/i.test(l));
    const hasForeignAudio = audioLines.some((l) => /LANGUAGE="(?:en|eng|it|ita|de|fr|es|ja|ko|ru)[^"]*"|NAME="[^"]*(?:eng|ingiliz|orig)/i.test(l));
    const hasTrSub = subLines.some((l) => /LANGUAGE="(?:tr|tur)[^"]*"|NAME="[^"]*(?:türk|turk|\btr\b)/i.test(l));

    // En yüksek çözünürlüğü çıkar
    let quality = '720p';
    if (/RESOLUTION=\d+x1080\b|main_1080p/i.test(text)) quality = '1080p';
    else if (/RESOLUTION=1920x\d+/i.test(text)) quality = '1080p';
    else if (/RESOLUTION=1280x\d+/i.test(text)) quality = '720p';
    else if (/RESOLUTION=854x\d+/i.test(text)) quality = '480p';

    // İlk video variant playlist + segmentini canlılık için doğrula
    const firstVariantLine = text.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
    if (!firstVariantLine) return [];
    const variantUrl = new URL(firstVariantLine, masterUrl).href;
    const vr = await motorFetch(variantUrl, { headers: reqHeaders, timeoutMs: 5000 });
    if (!vr || !vr.ok) return [];
    const vText = await vr.text();
    if (!vText || !vText.includes('#EXTM3U')) return [];
    const firstSegLine = vText.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
    if (!firstSegLine) return [];
    const segUrl = new URL(firstSegLine, variantUrl).href;
    const sr = await motorFetch(segUrl, { headers: { ...reqHeaders, Range: 'bytes=0-15' }, timeoutMs: 5000 });
    if (!sr || (sr.status !== 200 && sr.status !== 206)) return [];

    // Türkçe ses kanalı varsa onun ilk segmentini de doğrula
    let verifiedTrAudio = false;
    if (hasTrAudio) {
      const trAudioLine = audioLines.find((l) => /LANGUAGE="(?:tr|tur)[^"]*"|NAME="[^"]*(?:türk|turk|dublaj|\btr\b)/i.test(l));
      const trUriM = trAudioLine?.match(/URI="([^"]+)"/i);
      if (trUriM && trUriM[1]) {
        try {
          const trPlUrl = new URL(trUriM[1], masterUrl).href;
          const ar = await motorFetch(trPlUrl, { headers: reqHeaders, timeoutMs: 5000 });
          if (ar && ar.ok) {
            const aText = await ar.text();
            const aSegLine = aText.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
            if (aSegLine) {
              const aSegUrl = new URL(aSegLine, trPlUrl).href;
              const asr = await motorFetch(aSegUrl, { headers: { ...reqHeaders, Range: 'bytes=0-15' }, timeoutMs: 5000 });
              if (asr && (asr.status === 200 || asr.status === 206)) verifiedTrAudio = true;
            }
          }
        } catch (_) {}
      }
    }

    const isDub = verifiedTrAudio;
    const isDual = isDub && (hasForeignAudio || hasTrSub);
    const dilDurumu = isDual ? 'cift' : (isDub ? 'dublaj' : (hasTrSub ? 'altyazi' : 'orijinal'));
    const dilLabel = isDual
      ? 'Türkçe Dublaj · Çift Ses'
      : (isDub ? 'Türkçe Dublaj' : (hasTrSub ? 'Türkçe Altyazı' : 'Orijinal Ses'));

    return [{
      url: masterUrl,
      title: `${dilLabel} · ${quality}`,
      quality,
      headers: { 'User-Agent': UA },
      isDub,
      dublaj: isDub,
      isDual,
      ciftDil: isDual,
      trSes: isDub,
      trAltyazi: hasTrSub,
      dilDurumu,
      diller: isDual ? ['dublaj', 'altyazi'] : (isDub ? ['dublaj'] : (hasTrSub ? ['altyazi'] : [])),
      language: isDub ? 'tr-dub' : 'tr-sub',
    }];
  } catch (_) {
    return [];
  }
}

/* ── 6) Pulse Seri (diziyou.love — Doğrudan Türkçe Dublaj + Altyazı HLS) ────── */
export async function diziyouGetStreams({ title = '', originalTitle = '', season = 1, episode = 1 } = {}) {
  const origin = 'https://www.diziyou.love';
  const storageOrigin = 'https://storage.diziyou.love';
  const candidates = [...new Set([originalTitle, title].filter((x) => x && x.trim().length >= 2))];
  if (!candidates.length) return [];

  const sNum = Math.max(1, Number(season) || 1);
  const eNum = Math.max(1, Number(episode) || 1);
  const reqHeaders = { 'User-Agent': UA, Referer: `${origin}/` };

  const tryEpisodeUrl = async (slug) => {
    const clean = String(slug || '').replace(/^\/+|\/+$/g, '');
    if (!clean) return '';
    const epUrl = `${origin}/${clean}-${sNum}-sezon-${eNum}-bolum/`;
    try {
      const r = await motorFetch(epUrl, { headers: reqHeaders, timeoutMs: 7000 });
      if (!r || !r.ok) return '';
      const html = await r.text();
      if (!html || html.length < 2000) return '';
      const pidM = html.match(/<iframe[^>]+(?:src|data-src)=["'][^"']*\/player\/(\d+)\.html/i)
        || html.match(/\/player\/(\d+)\.html/i)
        || html.match(/\/episodes\/(\d+)/i);
      return pidM && pidM[1] ? pidM[1] : '';
    } catch (_) {
      return '';
    }
  };

  let pid = '';
  const directSlugs = [...new Set(candidates.map(slugify).filter(Boolean))];
  for (const sl of directSlugs) {
    pid = await tryEpisodeUrl(sl);
    if (pid) break;
  }

  // Doğrudan slug tutmadıysa site araması (?s=) ile kesin eşleşen dizi slug'ını bul
  if (!pid) {
    for (const q of candidates.slice(0, 2)) {
      try {
        const sr = await motorFetch(`${origin}/?s=${encodeURIComponent(q)}`, { headers: reqHeaders, timeoutMs: 7000 });
        if (!sr || !sr.ok) continue;
        const html = await sr.text();
        if (!html) continue;
        const linkRe = /<a[^>]+href=["'](https?:\/\/(?:www\.)?diziyou\.[^/"']+\/([a-z0-9-]+)\/)["'][^>]*>([\s\S]{0,400}?)<\/a>/gi;
        const seenSlug = new Set();
        let m;
        let matchedSlug = '';
        while ((m = linkRe.exec(html)) !== null) {
          const sl = m[2];
          if (!sl || seenSlug.has(sl) || /^(?:category|tag|page|wp-|iletisim|hakkimizda|arsiv|takvim|oyuncu|feed)/i.test(sl)) continue;
          seenSlug.add(sl);
          const text = m[3].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
          const titleAttr = m[0].match(/\btitle=["']([^"']+)["']/i)?.[1] || '';
          if (
            isStrictTitleMatch(sl.replace(/-/g, ' '), candidates)
            || isStrictTitleMatch(titleAttr, candidates)
            || isStrictTitleMatch(text, candidates)
          ) {
            matchedSlug = sl;
            break;
          }
        }
        if (matchedSlug) {
          pid = await tryEpisodeUrl(matchedSlug);
          if (pid) break;
        }
      } catch (_) {}
    }
  }

  if (!pid) return [];

  const streamHeaders = { 'User-Agent': UA, Referer: `${origin}/`, Origin: origin };
  const probePlay = async (path, isDub) => {
    const playUrl = `${storageOrigin}/episodes/${path}/play.m3u8`;
    try {
      const r = await motorFetch(playUrl, { headers: streamHeaders, timeoutMs: 5500 });
      if (!r || !r.ok) return null;
      const body = await r.text();
      if (!/#EXTM3U/.test(String(body || '').slice(0, 128))) return null;
      const dilLabel = isDub ? 'Türkçe Dublaj' : 'Türkçe Altyazı';
      return {
        url: playUrl,
        title: `${dilLabel} · 1080p`,
        quality: '1080p',
        headers: streamHeaders,
        isDub,
        dublaj: isDub,
        isDual: false,
        ciftDil: false,
        trSes: isDub,
        trAltyazi: !isDub,
        dilDurumu: isDub ? 'dublaj' : 'altyazi',
        diller: [isDub ? 'dublaj' : 'altyazi'],
        language: isDub ? 'tr-dub' : 'tr-sub',
      };
    } catch (_) {
      return null;
    }
  };

  const results = await Promise.all([
    probePlay(`${pid}_tr`, true),
    probePlay(`${pid}`, false),
  ]);
  return results.filter(Boolean);
}

/* ── Paylaşılan Yardımcılar (izlelan domains.json + Pilavyer + #EXTM3U Ses Doğrulama) ── */
let _izlelanDomainsCache = null;
let _izlelanDomainsAt = 0;

async function getIzlelanDomain(key, fallback) {
  const now = Date.now();
  if (!_izlelanDomainsCache || now - _izlelanDomainsAt > 30 * 60 * 1000) {
    try {
      const r = await motorFetch('https://cdn.izlelan.com/domains.json', {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        timeoutMs: 4500,
      });
      if (r && r.ok) {
        const j = await r.json();
        const d = j?.data?.domains || j?.domains || j;
        if (d && typeof d === 'object') {
          _izlelanDomainsCache = d;
          _izlelanDomainsAt = now;
        }
      }
    } catch (_) {}
  }
  const v = _izlelanDomainsCache?.[key];
  if (typeof v === 'string' && /^https?:\/\//i.test(v)) return v.replace(/\/+$/, '');
  return String(fallback || '').replace(/\/+$/, '');
}

function decodeHtmlEntities(s) {
  return String(s || '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#039;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(parseInt(d, 10)));
}

function asciiFoldSimple(s) {
  return String(s || '')
    .replace(/[ıİ]/g, 'i').replace(/[şŞ]/g, 's').replace(/[ğĞ]/g, 'g')
    .replace(/[üÜ]/g, 'u').replace(/[öÖ]/g, 'o').replace(/[çÇ]/g, 'c')
    .replace(/[âîûê]/gi, (c) => ({ a: 'a', â: 'a', î: 'i', û: 'u', ê: 'e' }[c.toLowerCase()] || c))
    .toLowerCase();
}

function absUrl(u, base) {
  const s = String(u || '').trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (s.startsWith('//')) return `https:${s}`;
  try {
    return new URL(s, base).href;
  } catch (_) {
    return '';
  }
}

function extractBalancedJson(text, marker) {
  const idx = text.indexOf(marker);
  if (idx < 0) return null;
  let i = text.indexOf('=', idx);
  if (i < 0) return null;
  i += 1;
  while (i < text.length && /\s/.test(text[i])) i += 1;
  if (text[i] !== '{') return null;
  const start = i;
  let depth = 0;
  let inStr = false;
  let esc = false;
  while (i < text.length) {
    const c = text[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === '\\') esc = true;
      else if (c === '"') inStr = false;
    } else {
      if (c === '"') inStr = true;
      else if (c === '{') depth += 1;
      else if (c === '}') {
        depth -= 1;
        if (depth === 0) {
          i += 1;
          break;
        }
      }
    }
    i += 1;
  }
  try {
    return JSON.parse(text.slice(start, i));
  } catch (_) {
    return null;
  }
}

async function probeMasterAudioAndQuality(masterUrl, reqHeaders) {
  try {
    const r = await motorFetch(masterUrl, { headers: reqHeaders, timeoutMs: 5500 });
    if (!r || !r.ok) return { ok: false, quality: 'auto', hasTrAudio: false, hasForeignAudio: false, hasTrSub: false };
    const text = await r.text();
    if (!/#EXTM3U/.test(text.slice(0, 128))) {
      return { ok: false, quality: 'auto', hasTrAudio: false, hasForeignAudio: false, hasTrSub: false };
    }
    let bestH = 0;
    const resRe = /RESOLUTION=(\d+)x(\d+)/g;
    let m;
    while ((m = resRe.exec(text)) !== null) {
      const h = parseInt(m[2], 10);
      if (h > bestH) bestH = h;
    }
    const quality = bestH >= 2000 ? '2160p' : bestH >= 1000 ? '1080p' : bestH >= 700 ? '720p' : bestH >= 480 ? `${bestH}p` : 'auto';
    const audioLines = text.match(/#EXT-X-MEDIA:TYPE=AUDIO[^\n]*/g) || [];
    const subLines = text.match(/#EXT-X-MEDIA:TYPE=SUBTITLES[^\n]*/g) || [];
    const hasTrAudio = audioLines.some((l) => /LANGUAGE="(?:tr|tur)[^"]*"|NAME="[^"]*(?:türk|turk|dublaj|\btr\b)/i.test(l));
    const hasForeignAudio = audioLines.some((l) => /LANGUAGE="(?:en|eng|it|ita|de|fr|es|ja|ko|ru)[^"]*"|NAME="[^"]*(?:eng|ingiliz|orig|ital|japan|korea)/i.test(l));
    const hasTrSub = subLines.some((l) => /LANGUAGE="(?:tr|tur)[^"]*"|NAME="[^"]*(?:türk|turk|\btr\b)/i.test(l));
    return { ok: true, quality, hasTrAudio, hasForeignAudio, hasTrSub, audioLineCount: audioLines.length };
  } catch (_) {
    return { ok: false, quality: 'auto', hasTrAudio: false, hasForeignAudio: false, hasTrSub: false };
  }
}

function buildStreamMeta({ url, quality, headers, subtitles = [], isDub = false, isDual = false, hasTrSub = true, labelPrefix = '' }) {
  const dilDurumu = isDual ? 'cift' : (isDub ? 'dublaj' : (hasTrSub ? 'altyazi' : 'orijinal'));
  const dilLabel = isDual
    ? 'Türkçe Dublaj · Çift Ses'
    : (isDub ? 'Türkçe Dublaj' : (hasTrSub ? 'Türkçe Altyazı' : 'Orijinal Ses'));
  const prefix = labelPrefix ? `${labelPrefix} · ` : '';
  return {
    url,
    title: `${prefix}${dilLabel} · ${quality || '1080p'}`,
    quality: quality || '1080p',
    format: 'm3u8',
    isHls: true,
    headers,
    subtitles,
    isDub,
    dublaj: isDub,
    isDual,
    ciftDil: isDual,
    trSes: isDub,
    trAltyazi: hasTrSub,
    dilDurumu,
    diller: isDual ? ['dublaj', 'altyazi'] : (isDub ? ['dublaj'] : (hasTrSub ? ['altyazi'] : [])),
    language: isDub ? 'tr-dub' : 'tr-sub',
  };
}

function inferPilavyerAudio(audios) {
  if (!Array.isArray(audios) || !audios.length) return { hasTr: null, hasForeign: null };
  const hasTr = audios.some((a) => {
    const lang = String(a?.lang || '').toLowerCase();
    const label = String(a?.label || '').toLowerCase();
    return lang === 'tr' || lang === 'tur' || /türk|turk|dublaj/i.test(label);
  });
  const hasForeign = audios.some((a) => {
    const lang = String(a?.lang || '').toLowerCase();
    const label = String(a?.label || '').toLowerCase();
    return (lang && lang !== 'tr' && lang !== 'tur') || /orijinal|english|ingiliz/i.test(label);
  });
  return { hasTr, hasForeign };
}

async function resolvePilavyerFromPage(pageHtml, pageUrl, siteOrigin, labelPrefix = '') {
  if (!pageHtml) return [];
  const coreHosts = [];
  const coreRe = /src=["'](https?:\/\/[^/?'"]+)\/(?:e\/c|assets\/js\/core)\.js/gi;
  let m;
  while ((m = coreRe.exec(pageHtml)) !== null) {
    if (!coreHosts.includes(m[1])) coreHosts.push(m[1]);
  }
  if (!coreHosts.length) coreHosts.push('https://pilavyerplay.top');

  const candidates = [];
  const seen = new Set();
  const pvRe = /\bdata-pv=["']([^"']+)["']/gi;
  while ((m = pvRe.exec(pageHtml)) !== null) {
    const slug = m[1];
    if (!slug || slug.length > 512) continue;
    for (const host of coreHosts) {
      const u = `${host}/assets/js/s.php?s=${encodeURIComponent(slug)}`;
      if (!seen.has(u)) {
        seen.add(u);
        candidates.push({ url: u, host });
      }
    }
  }
  const embedRe = /<iframe[^>]+src=["'](https?:\/\/[^"']+\/embed\/[^"']+)["']/gi;
  while ((m = embedRe.exec(pageHtml)) !== null) {
    const src = m[1];
    if (/youtube\.com|youtu\.be/i.test(src)) continue;
    try {
      const uo = new URL(src);
      const slug = uo.pathname.split('/').filter(Boolean).pop();
      if (slug) {
        const alt = `${uo.origin}/assets/js/s.php?s=${encodeURIComponent(slug)}`;
        if (!seen.has(alt)) {
          seen.add(alt);
          candidates.push({ url: alt, host: uo.origin });
        }
      }
    } catch (_) {}
    if (!seen.has(src)) {
      seen.add(src);
      let h = siteOrigin;
      try { h = new URL(src).origin; } catch (_) {}
      candidates.push({ url: src, host: h });
    }
  }

  if (!candidates.length) return [];

  const results = [];
  const seenStreamUrls = new Set();
  const resolved = await Promise.all(candidates.slice(0, 4).map(async (cand) => {
    try {
      const pr = await motorFetch(cand.url, {
        headers: { 'User-Agent': UA, Referer: `${siteOrigin}/`, Origin: siteOrigin },
        timeoutMs: 6500,
      });
      if (!pr || !pr.ok) return null;
      const pHtml = await pr.text();
      const pData = extractBalancedJson(pHtml, 'window.__PLAYER__');
      let streamUrl = pData?.stream ? absUrl(pData.stream, cand.url) : '';
      if (!streamUrl) {
        const dm = pHtml.match(/https?:\/\/[^"'\s<>]+\.m3u8[^"'\s<>]*/i);
        if (dm) streamUrl = dm[0];
      }
      if (!streamUrl) return null;
      return { streamUrl, pData, playerHost: cand.host };
    } catch (_) {
      return null;
    }
  }));

  for (const item of resolved) {
    if (!item || seenStreamUrls.has(item.streamUrl)) continue;
    seenStreamUrls.add(item.streamUrl);
    const streamHeaders = { 'User-Agent': UA, Referer: `${item.playerHost}/`, Origin: item.playerHost };
    let probe = await probeMasterAudioAndQuality(item.streamUrl, streamHeaders);
    let activeHeaders = streamHeaders;
    if (!probe.ok) {
      const altHeaders = { 'User-Agent': UA, Referer: `${siteOrigin}/`, Origin: siteOrigin };
      const altProbe = await probeMasterAudioAndQuality(item.streamUrl, altHeaders);
      if (altProbe.ok) {
        probe = altProbe;
        activeHeaders = altHeaders;
      }
    }
    if (!probe.ok) continue;

    const rawSubs = Array.isArray(item.pData?.subs) ? item.pData.subs : [];
    const subtitles = rawSubs
      .map((s) => {
        const subUrl = absUrl(s?.src, item.streamUrl);
        if (!subUrl) return null;
        const lang = String(s?.lang || 'tr').toLowerCase();
        return {
          id: lang,
          lang: lang === 'tr' ? 'tur' : lang === 'en' ? 'eng' : lang,
          language: lang,
          label: s?.label || (lang === 'tr' ? 'Türkçe' : 'İngilizce'),
          url: subUrl,
          format: 'vtt',
          type: 'text/vtt',
          headers: activeHeaders,
        };
      })
      .filter(Boolean);

    const pAudio = inferPilavyerAudio(item.pData?.audios);
    const hasTr = probe.audioLineCount > 0 ? probe.hasTrAudio : Boolean(pAudio.hasTr);
    const hasForeign = probe.audioLineCount > 0 ? probe.hasForeignAudio : Boolean(pAudio.hasForeign);
    const hasTrSub = probe.hasTrSub || subtitles.some((s) => s.language === 'tr' || s.lang === 'tur') || !hasTr;
    const isDub = Boolean(hasTr);
    const isDual = Boolean(hasTr && hasForeign);

    results.push(buildStreamMeta({
      url: item.streamUrl,
      quality: probe.quality === 'auto' ? '1080p' : probe.quality,
      headers: activeHeaders,
      subtitles,
      isDub,
      isDual,
      hasTrSub,
      labelPrefix,
    }));
  }

  return results;
}

/* ── 7) Pulse Ekran (ddizimom.biz — Yerleşik Pilavyer HLS) ──────────────────── */
export async function dizimomGetStreams({ title = '', originalTitle = '', season = 1, episode = 1 } = {}) {
  const origin = 'https://ddizimom.biz';
  const candidates = [...new Set([title, originalTitle].filter((x) => x && x.trim().length >= 2))];
  if (!candidates.length) return [];
  const sNum = Math.max(1, Number(season) || 1);
  const eNum = Math.max(1, Number(episode) || 1);
  const reqHeaders = { 'User-Agent': UA, Referer: `${origin}/` };

  const trySlug = async (slug) => {
    const clean = String(slug || '').replace(/^\/+|\/+$/g, '');
    if (!clean) return [];
    const epUrl = `${origin}/dizi/${clean}/sezon-${sNum}/bolum-${eNum}`;
    try {
      const er = await motorFetch(epUrl, { headers: reqHeaders, timeoutMs: 7000 });
      if (!er || !er.ok) return [];
      const epHtml = await er.text();
      return await resolvePilavyerFromPage(epHtml, epUrl, origin);
    } catch (_) {
      return [];
    }
  };

  // 1) Önce doğrudan slug dene (tek istek, en hızlısı)
  const directSlugs = [...new Set(candidates.map(slugify).filter(Boolean))];
  for (const sl of directSlugs) {
    const streams = await trySlug(sl);
    if (streams.length) return streams;
  }

  // 2) Arama fallback (<a class="group block"> kartı 400 karakterden uzun olduğu için tam bloğu al)
  const seenSlug = new Set(directSlugs);
  for (const q of candidates) {
    try {
      const sr = await motorFetch(`${origin}/ara?q=${encodeURIComponent(q)}`, { headers: reqHeaders, timeoutMs: 7000 });
      if (!sr || !sr.ok) continue;
      const html = await sr.text();
      const linkRe = /<a[^>]+href=["']([^"']*\/dizi\/([a-z0-9-]+)\/?)["'][^>]*>([\s\S]*?)<\/a>/gi;
      const matched = [];
      let m;
      while ((m = linkRe.exec(html)) !== null) {
        const slug = m[2];
        if (!slug || /sezon-/i.test(m[1]) || seenSlug.has(slug)) continue;
        const h3M = m[3].match(/<h3[^>]*>([^<]+)<\/h3>/i);
        const rawText = h3M ? h3M[1] : m[3].replace(/<[^>]+>/g, ' ');
        const text = decodeHtmlEntities(rawText).replace(/^Dizi\s+HD\s+(?:\d+\.\d+\s+)?/i, '').replace(/\s+\d{4}\s*$/, '').replace(/\s+/g, ' ').trim();
        if (isStrictTitleMatch(text, candidates) || isStrictTitleMatch(slug.replace(/-/g, ' '), candidates)) {
          seenSlug.add(slug);
          matched.push(slug);
        }
      }
      for (const slug of matched.slice(0, 2)) {
        const streams = await trySlug(slug);
        if (streams.length) return streams;
      }
    } catch (_) {}
  }
  return [];
}

/* ── 8) Pulse Süper (superfilmizle2.icu — Yerleşik Pilavyer HLS, Film + Dizi) ─ */
export async function superfilmizleGetStreams({ title = '', originalTitle = '', year = '', type = 'movie', season = 1, episode = 1 } = {}) {
  const origin = 'https://superfilmizle2.icu';
  const isTv = type === 'tv' || type === 'series';
  const candidates = [...new Set([originalTitle, title].filter((x) => x && x.trim().length >= 2))];
  if (!candidates.length) return [];
  const targetYear = parseInt(String(year || ''), 10) || 0;
  const sNum = Math.max(1, Number(season) || 1);
  const eNum = Math.max(1, Number(episode) || 1);
  const reqHeaders = { 'User-Agent': UA, Referer: `${origin}/` };

  const parseSuperCards = (html) => {
    const out = [];
    const seen = new Set();
    const re = /<a[^>]+href="(https?:\/\/[^"]+)"[^>]*class="group block"[^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
      const url = m[1];
      if (!url.startsWith(origin) || seen.has(url)) continue;
      seen.add(url);
      const block = m[2];
      const tm = block.match(/<h3[^>]*>([^<]+)<\/h3>/i);
      if (!tm) continue;
      const ym = block.match(/text-xs text-content-muted">([^<]+)</i);
      const cardYear = ym ? (parseInt(ym[1].trim(), 10) || 0) : 0;
      out.push({ url, title: decodeHtmlEntities(tm[1].trim()), year: cardYear });
    }
    return out;
  };

  const searchVariants = [];
  for (const q of candidates) {
    searchVariants.push(q);
    const folded = asciiFoldSimple(q);
    if (folded && folded !== q.toLowerCase()) searchVariants.push(folded);
    const sl = folded.trim().replace(/\s+/g, '-');
    if (sl && sl !== folded) searchVariants.push(sl);
  }

  const seenCards = new Set();
  for (const q of [...new Set(searchVariants)].slice(0, 4)) {
    try {
      const sr = await motorFetch(`${origin}/ara?q=${encodeURIComponent(q)}`, { headers: reqHeaders, timeoutMs: 7000 });
      if (!sr || !sr.ok) continue;
      const cards = parseSuperCards(await sr.text());
      for (const card of cards) {
        if (seenCards.has(card.url)) continue;
        if (!isStrictTitleMatch(card.title, candidates)) continue;
        if (targetYear && card.year && Math.abs(card.year - targetYear) > 1) continue;
        seenCards.add(card.url);

        let watchUrl = card.url;
        if (isTv) {
          const slug = card.url.replace(origin, '').replace(/^\/+|\/+$/g, '').split('/').pop();
          const seriesRes = await motorFetch(card.url, { headers: reqHeaders, timeoutMs: 6500 });
          if (seriesRes && seriesRes.ok) {
            const sHtml = await seriesRes.text();
            const epMatch = sHtml.match(new RegExp(`href="(${origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^"]*(?:sezon-${sNum}/bolum-${eNum}|-${sNum}-sezon-${eNum}-bolum)[^"]*)"`, 'i'));
            if (epMatch && epMatch[1]) watchUrl = epMatch[1];
            else if (sNum > 1) {
              const sep = card.url.includes('?') ? '&' : '?';
              const s2Res = await motorFetch(`${card.url}${sep}sezon=${sNum}`, { headers: reqHeaders, timeoutMs: 6500 });
              if (s2Res && s2Res.ok) {
                const s2Html = await s2Res.text();
                const ep2 = s2Html.match(new RegExp(`href="(${origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^"]*(?:sezon-${sNum}/bolum-${eNum}|-${sNum}-sezon-${eNum}-bolum)[^"]*)"`, 'i'));
                if (ep2 && ep2[1]) watchUrl = ep2[1];
                else continue;
              } else continue;
            } else if (slug) {
              continue;
            }
          }
        }

        const wr = await motorFetch(watchUrl, { headers: reqHeaders, timeoutMs: 7000 });
        if (!wr || !wr.ok) continue;
        let wHtml = await wr.text();
        let streams = await resolvePilavyerFromPage(wHtml, watchUrl, origin);
        if (!streams.length && !isTv) {
          const izleUrl = `${watchUrl.replace(/\/+$/, '')}/izle/`;
          const ir = await motorFetch(izleUrl, { headers: reqHeaders, timeoutMs: 7000 });
          if (ir && ir.ok) {
            wHtml = await ir.text();
            streams = await resolvePilavyerFromPage(wHtml, izleUrl, origin);
          }
        }
        if (streams.length) return streams;
      }
    } catch (_) {}
  }
  return [];
}

/* ── 9) Pulse Çift (dizibal.org — Yerleşik JSON Arama + Pilavyer HLS) ──────── */
export async function dizibalGetStreams({ title = '', originalTitle = '', year = '', type = 'movie', season = 1, episode = 1 } = {}) {
  const origin = await getIzlelanDomain('kalgara', 'https://dizibal.org');
  const isTv = type === 'tv' || type === 'series';
  const candidates = [...new Set([title, originalTitle].filter((x) => x && x.trim().length >= 2))];
  if (!candidates.length) return [];
  const targetYear = parseInt(String(year || ''), 10) || 0;
  const sNum = Math.max(1, Number(season) || 1);
  const eNum = Math.max(1, Number(episode) || 1);
  const reqHeaders = { 'User-Agent': UA, Referer: `${origin}/`, Accept: 'application/json' };

  const seenUrl = new Set();
  for (const q of candidates.slice(0, 2)) {
    try {
      const sr = await motorFetch(`${origin}/ara/oneri?q=${encodeURIComponent(q)}`, { headers: reqHeaders, timeoutMs: 6500 });
      if (!sr || !sr.ok) continue;
      const data = await sr.json();
      const bucket = isTv ? (Array.isArray(data?.series) ? data.series : []) : (Array.isArray(data?.movies) ? data.movies : []);
      for (const item of bucket) {
        const itemUrl = absUrl(item?.url, origin);
        const itemTitle = String(item?.title || '').trim();
        const itemYear = parseInt(String(item?.year || ''), 10) || 0;
        if (!itemUrl || seenUrl.has(itemUrl)) continue;
        if (!isStrictTitleMatch(itemTitle, candidates)) continue;
        if (targetYear && itemYear && Math.abs(itemYear - targetYear) > 1) continue;
        seenUrl.add(itemUrl);

        const targetUrl = isTv ? `${itemUrl.replace(/\/+$/, '')}/season/${sNum}/episode/${eNum}` : itemUrl;
        const pr = await motorFetch(targetUrl, { headers: { 'User-Agent': UA, Referer: `${origin}/` }, timeoutMs: 7000 });
        if (!pr || !pr.ok) continue;
        const pHtml = await pr.text();
        if (/data-player-type=["']none["']/i.test(pHtml)) continue;
        const streams = await resolvePilavyerFromPage(pHtml, targetUrl, origin);
        if (streams.length) return streams;
      }
    } catch (_) {}
  }
  return [];
}

/* ── 10) Pulse Best (hdfilmizle.best — Yerleşik AJAX HLS + VTT Altyazı) ────── */
export async function hdfilmizlebestGetStreams({ title = '', originalTitle = '', year = '', type = 'movie', season = 1, episode = 1 } = {}) {
  const origin = await getIzlelanDomain('joyboy', 'https://www.hdfilmizle.best');
  const isTv = type === 'tv' || type === 'series';
  const candidates = [...new Set([originalTitle, title].filter((x) => x && x.trim().length >= 2))];
  if (!candidates.length) return [];
  const targetYear = parseInt(String(year || ''), 10) || 0;
  const sNum = Math.max(1, Number(season) || 1);
  const eNum = Math.max(1, Number(episode) || 1);
  const reqHeaders = { 'User-Agent': UA, Referer: `${origin}/` };

  const seenUrl = new Set();
  const findTargetUrl = async () => {
    // Önce doğrudan slug dene (en hızlısı)
    const pathBase = isTv ? 'dizi' : 'film';
    for (const c of candidates) {
      const sl = slugify(c);
      if (!sl) continue;
      const direct = isTv ? `${origin}/${pathBase}/${sl}/sezon-${sNum}/bolum-${eNum}/` : `${origin}/${pathBase}/${sl}/`;
      if (seenUrl.has(direct)) continue;
      seenUrl.add(direct);
      try {
        const r = await motorFetch(direct, { headers: reqHeaders, timeoutMs: 5500 });
        if (r && r.ok) {
          const html = await r.text();
          if (/data-id="\d+"|post_id="\d+"/i.test(html)) return { url: direct, html };
        }
      } catch (_) {}
    }
    // Arama fallback
    for (const q of candidates.slice(0, 2)) {
      try {
        const sr = await motorFetch(`${origin}/?s=${encodeURIComponent(q)}`, { headers: reqHeaders, timeoutMs: 6500 });
        if (!sr || !sr.ok) continue;
        const html = await sr.text();
        const re = new RegExp(`<a[^>]+href=["'](${origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/${pathBase}/([a-z0-9-]+)/?)["'][^>]*>([\\s\\S]{0,400}?)</a>`, 'gi');
        let m;
        while ((m = re.exec(html)) !== null) {
          const u = m[1];
          const sl = m[2];
          const txt = decodeHtmlEntities(m[3].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
          const yearM = txt.match(/\b(19|20)\d{2}\b/);
          const cYear = yearM ? parseInt(yearM[0], 10) : 0;
          if (targetYear && cYear && Math.abs(cYear - targetYear) > 1) continue;
          if (!isStrictTitleMatch(sl.replace(/-/g, ' '), candidates) && !isStrictTitleMatch(txt, candidates)) continue;
          const target = isTv ? `${u.replace(/\/+$/, '')}/sezon-${sNum}/bolum-${eNum}/` : u;
          if (seenUrl.has(target)) continue;
          seenUrl.add(target);
          const pr = await motorFetch(target, { headers: reqHeaders, timeoutMs: 6500 });
          if (pr && pr.ok) {
            const pHtml = await pr.text();
            if (/data-id="\d+"|post_id="\d+"/i.test(pHtml)) return { url: target, html: pHtml };
          }
        }
      } catch (_) {}
    }
    return null;
  };

  const found = await findTargetUrl();
  if (!found) return [];

  const idM = found.html.match(/data-id="(\d+)"/i) || found.html.match(/post_id="(\d+)"/i);
  if (!idM || !idM[1]) return [];
  const postId = idM[1];
  const refHeaders = { 'User-Agent': UA, Referer: found.url, Origin: origin };

  try {
    const vr = await motorFetch(`${origin}/ajax/videosrc/?id=${postId}&lang=tr&mr=0`, {
      method: 'POST',
      headers: { ...refHeaders, 'X-Requested-With': 'XMLHttpRequest' },
      timeoutMs: 6500,
    });
    if (!vr || !vr.ok) return [];
    const vj = await vr.json();
    if (!vj || vj.sonuc !== 'ok') return [];

    const masterUrl = `${origin}/ajax/master/?id=${postId}&lang=tr&e=.m3u8&mr=0&_=${Math.floor(Date.now() / 1000)}`;
    const probe = await probeMasterAudioAndQuality(masterUrl, refHeaders);
    if (!probe.ok) return [];

    const subtitles = (Array.isArray(vj.tracks) ? vj.tracks : [])
      .map((t) => {
        const subUrl = absUrl(t?.src, found.url);
        if (!subUrl) return null;
        const lang = String(t?.srclang || 'tr').toLowerCase();
        return {
          id: lang,
          lang: lang === 'tr' ? 'tur' : lang === 'en' ? 'eng' : lang,
          language: lang,
          label: t?.label || (lang === 'tr' ? 'Türkçe' : 'İngilizce'),
          url: subUrl,
          format: 'vtt',
          type: 'text/vtt',
          headers: refHeaders,
        };
      })
      .filter(Boolean);

    const isDub = Boolean(probe.hasTrAudio);
    const isDual = Boolean(probe.hasTrAudio && probe.hasForeignAudio);
    const hasTrSub = probe.hasTrSub || subtitles.some((s) => s.language === 'tr' || s.lang === 'tur');

    return [buildStreamMeta({
      url: masterUrl,
      quality: probe.quality === 'auto' ? '1080p' : probe.quality,
      headers: refHeaders,
      subtitles,
      isDub,
      isDual,
      hasTrSub,
    })];
  } catch (_) {
    return [];
  }
}

/* ── 11) Pulse Kore (dizikorea3.com — Yerleşik JSON Arama + Vidmoly HLS) ────── */
export async function dizikoreaGetStreams({ title = '', originalTitle = '', year = '', season = 1, episode = 1 } = {}) {
  const origin = 'https://dizikorea3.com';
  const candidates = [...new Set([originalTitle, title].filter((x) => x && x.trim().length >= 2))];
  if (!candidates.length) return [];
  const targetYear = parseInt(String(year || ''), 10) || 0;
  const sNum = Math.max(1, Number(season) || 1);
  const eNum = Math.max(1, Number(episode) || 1);
  const reqHeaders = { 'User-Agent': UA, Referer: `${origin}/` };

  const seenSlug = new Set();
  for (const q of candidates.slice(0, 2)) {
    try {
      const sr = await motorFetch(`${origin}/ara?q=${encodeURIComponent(q)}`, { headers: { ...reqHeaders, Accept: 'application/json' }, timeoutMs: 6500 });
      if (!sr || !sr.ok) continue;
      const data = await sr.json();
      const items = Array.isArray(data?.items) ? data.items : [];
      for (const item of items) {
        if (item?.type && item.type !== 'series') continue;
        const slug = String(item?.slug || '').trim();
        const itemTitle = String(item?.title || '').trim();
        const itemYear = parseInt(String(item?.year || ''), 10) || 0;
        if (!slug || seenSlug.has(slug)) continue;
        if (!isStrictTitleMatch(itemTitle, candidates)) continue;
        if (targetYear && itemYear && Math.abs(itemYear - targetYear) > 1) continue;
        seenSlug.add(slug);

        const epUrl = `${origin}/dizi/${slug}/sezon-${sNum}/bolum-${eNum}`;
        const er = await motorFetch(epUrl, { headers: reqHeaders, timeoutMs: 6500 });
        if (!er || !er.ok) continue;
        const epHtml = await er.text();
        const vmMatches = [...new Set(epHtml.match(/https?:\/\/vidmoly\.[a-z]+\/embed-[a-z0-9]+\.html/gi) || [])];
        for (const vmUrl of vmMatches.slice(0, 2)) {
          let vmOrigin = 'https://vidmoly.biz';
          try { vmOrigin = new URL(vmUrl).origin; } catch (_) {}
          const vr = await motorFetch(vmUrl, { headers: { 'User-Agent': UA, Referer: `${origin}/` }, timeoutMs: 6500 });
          if (!vr || !vr.ok) continue;
          const vt = await vr.text();
          const m3u8M = vt.match(/https?:\/\/[^"'\s<>]+\.m3u8[^"'\s<>]*/i);
          if (!m3u8M || !m3u8M[0]) continue;
          const vmHeaders = { 'User-Agent': UA, Referer: `${vmOrigin}/`, Origin: vmOrigin };
          const probe = await probeMasterAudioAndQuality(m3u8M[0], vmHeaders);
          if (!probe.ok) continue;
          return [buildStreamMeta({
            url: m3u8M[0],
            quality: probe.quality === 'auto' ? '1080p' : probe.quality,
            headers: vmHeaders,
            isDub: false,
            isDual: false,
            hasTrSub: true,
          })];
        }
      }
    } catch (_) {}
  }
  return [];
}

/* ── 12) Pulse Mavi (japierdolevid.com — Yerleşik WebCrypto Çift Ses HLS) ──── */
function cloverExtractCr(script) {
  // Pattern A: reverse two strings
  const revM = script.match(/var\s+\w+='([0-9a-f]+)';var\s+\w+='([0-9a-f]+)';var\s+\w+=function\(s\)\{return\s+s\.split\(''\)\.reverse\(\)\.join\(''\)\}/i);
  if (revM) {
    const rev = (s) => s.split('').reverse().join('');
    return rev(revM[1]) + rev(revM[2]);
  }
  // Pattern B: XOR byte arrays
  const xorM = script.match(/var\s+\w+=\[([0-9,\s]+)\];var\s+\w+=\[([0-9,\s]+)\];var\s+\w+='';for\([^)]+\)\w+\+=String\.fromCharCode/i);
  if (xorM) {
    const a = xorM[1].split(',').map((x) => parseInt(x.trim(), 10));
    const b = xorM[2].split(',').map((x) => parseInt(x.trim(), 10));
    let out = '';
    for (let i = 0; i < a.length; i++) out += String.fromCharCode(a[i] ^ b[i % b.length]);
    return out;
  }
  // Pattern C: direct hex literal
  const directM = script.match(/var\s+_cr\s*=\s*'([0-9a-f]{12,64})'/i);
  if (directM) return directM[1];
  // Pattern D: charCode array
  const ccM = script.match(/var\s+_cr\s*=\s*String\.fromCharCode\(([0-9,\s]+)\)/i);
  if (ccM) return ccM[1].split(',').map((x) => String.fromCharCode(parseInt(x.trim(), 10))).join('');
  return '';
}

function cloverHexXor(enc, key) {
  let r = '';
  for (let i = 0; i < enc.length; i++) {
    r += (parseInt(enc[i], 16) ^ parseInt(key[i % key.length], 16)).toString(16);
  }
  return r;
}

function cloverHexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

function cloverB64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function cloverBytesToHex(buf) {
  const bytes = new Uint8Array(buf);
  let out = '';
  for (let i = 0; i < bytes.length; i++) out += (bytes[i] < 16 ? '0' : '') + bytes[i].toString(16);
  return out;
}

function cloverRandHex(len) {
  let r = '';
  const chars = '0123456789abcdef';
  for (let i = 0; i < len; i++) r += chars[Math.floor(Math.random() * 16)];
  return r;
}

async function cloverSubtleSha256(str) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  return subtle.digest('SHA-256', new TextEncoder().encode(str));
}

async function cloverDecryptAesCbc(b64Cipher, ivHex, rawKeyBytes) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const key = await subtle.importKey('raw', rawKeyBytes, { name: 'AES-CBC' }, false, ['decrypt']);
  const plain = await subtle.decrypt({ name: 'AES-CBC', iv: cloverHexToBytes(ivHex) }, key, cloverB64ToBytes(b64Cipher));
  return new TextDecoder('utf-8').decode(plain);
}

export async function cloverGetStreams({ tmdbId = '', type = 'movie', season = 1, episode = 1 } = {}) {
  const cleanId = String(tmdbId || '').replace(/[^\d]/g, '');
  if (!cleanId || !globalThis.crypto?.subtle) return [];
  const isTv = type === 'tv' || type === 'series';
  const base = await getIzlelanDomain('clover', 'https://japierdolevid.com');
  const sNum = Math.max(1, Number(season) || 1);
  const eNum = Math.max(1, Number(episode) || 1);
  const embedUrl = isTv
    ? `${base}/embed/tv?tmdb=${cleanId}&season=${sNum}&episode=${eNum}&ds_lang=tr`
    : `${base}/embed/movie?tmdb=${cleanId}&ds_lang=tr`;

  try {
    const r = await motorFetch(embedUrl, {
      headers: { 'User-Agent': UA, Referer: `${base}/`, Accept: 'text/html,application/xhtml+xml' },
      timeoutMs: 8000,
    });
    if (!r || !r.ok) return [];
    const html = await r.text();
    const scripts = html.match(/<script[\s\S]*?<\/script>/gi) || [];
    const sc = scripts.find((s) => s.includes('_ept') && s.includes('_ws'));
    if (!sc) return [];

    const eptM = sc.match(/var\s+_ept\s*=\s*'([0-9a-f]+)'/i);
    const wsM = sc.match(/var\s+_ws\s*=\s*'([0-9a-f]+)'/i);
    const cr = cloverExtractCr(sc);
    if (!eptM || !wsM || !cr) return [];

    const pt = cloverHexXor(eptM[1], cr);
    const wcBuf = await cloverSubtleSha256(wsM[1] + cr);
    if (!wcBuf) return [];
    const wc = cloverBytesToHex(wcBuf).slice(0, 16);

    const finalUrl = r.url || embedUrl;
    let pathname = '/embed/tv';
    try { pathname = new URL(finalUrl).pathname; } catch (_) {}
    const streamEndpoint = `${base}${pathname.endsWith('/') ? pathname : `${pathname}/`}stream`;

    const sig = cloverRandHex(64);
    const refStr = typeof btoa === 'function' ? btoa(finalUrl) : Buffer.from(finalUrl).toString('base64');
    const payload = {
      _sig: sig,
      _nonce: cloverRandHex(32),
      _ts2: Date.now() - 250,
      _v: '2.4.12',
      _sid: cloverRandHex(24),
      _ref: refStr.slice(0, 32),
      _enc: 'x25519',
      _mode: 'ofb',
      _iter: 2400,
      _salt: cloverRandHex(16),
      _hmac: cloverRandHex(40),
      _pad: 'ansix923',
      _cmp: 'none',
      _fmt: 2,
      _fl: 3,
      pt,
      cr,
      wc,
      bs: { ts: Date.now(), sw: 1920, sh: 1080, plt: 180, tz: -180, lang: 'tr-TR', pl: 'Win32', ct: 8, dm: 24, td: 0, cv: 1, wg: 1 },
      _x: sig.slice(0, 8),
    };

    const pr = await motorFetch(streamEndpoint, {
      method: 'POST',
      headers: { 'User-Agent': UA, 'Content-Type': 'application/json', Referer: finalUrl, Origin: base },
      body: JSON.stringify(payload),
      timeoutMs: 8000,
    });
    if (!pr || !pr.ok) return [];
    const res = await pr.json();
    if (!res?.s || !res?.d || !res?.x || !res?.v) return [];

    const seed = `${res.p1 || ''}${res.p2 || ''}${res.p3 || ''}${res.p4 || ''}`;
    const keyBuf = await cloverSubtleSha256(seed + cr + res.x);
    if (!keyBuf) return [];
    const decrypted = await cloverDecryptAesCbc(res.d, res.v, keyBuf);
    if (!decrypted) return [];

    const data = JSON.parse(decrypted);
    let innerHtml = data?.processed_template || '';
    if (!innerHtml && data?.encrypted_player_data?.ct) {
      const epd = data.encrypted_player_data;
      innerHtml = await cloverDecryptAesCbc(epd.ct, epd.iv, cloverHexToBytes(`${epd.k1 || ''}${epd.k2 || ''}${epd.k3 || ''}${epd.k4 || ''}`)) || '';
    }
    if (!innerHtml) return [];

    const m3u8M = innerHtml.match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/i);
    if (!m3u8M || !m3u8M[0]) return [];
    const masterUrl = m3u8M[0].replace(/\\\//g, '/');
    const streamHeaders = { 'User-Agent': UA, Referer: `${base}/`, Origin: base };
    const probe = await probeMasterAudioAndQuality(masterUrl, streamHeaders);
    if (!probe.ok) return [];

    const subMatches = [...new Set(innerHtml.match(/https?:\/\/[^"'\s<>\\]+\.vtt[^"'\s<>\\]*/gi) || [])];
    const subtitles = subMatches.map((rawUrl) => {
      const subUrl = rawUrl.replace(/\\\//g, '/');
      const isTr = /(?:tur|tr_|_tr|turkish)/i.test(subUrl);
      const isEn = /(?:eng|en_|_en|english)/i.test(subUrl);
      const lang = isTr ? 'tr' : (isEn ? 'en' : 'tr');
      return {
        id: lang,
        lang: isTr ? 'tur' : (isEn ? 'eng' : 'tur'),
        language: lang,
        label: isTr ? 'Türkçe' : (isEn ? 'İngilizce' : 'Altyazı'),
        url: subUrl,
        format: 'vtt',
        type: 'text/vtt',
        headers: { 'User-Agent': UA, Referer: `${base}/` },
      };
    });

    const isDub = Boolean(probe.hasTrAudio);
    const isDual = Boolean(probe.hasTrAudio && probe.hasForeignAudio);
    const hasTrSub = probe.hasTrSub || subtitles.some((s) => s.language === 'tr' || s.lang === 'tur');

    return [buildStreamMeta({
      url: masterUrl,
      quality: probe.quality === 'auto' ? '1080p' : probe.quality,
      headers: streamHeaders,
      subtitles,
      isDub,
      isDual,
      hasTrSub,
    })];
  } catch (_) {
    return [];
  }
}

/* ── Paylaşılan VidMoly & Gömülü JSON Yardımcıları ─────────────────────────── */
function decodeJsSingleQuotedJson(raw) {
  const s = String(raw || '').replace(/\\u([0-9a-fA-F]{4})|\\(.)/g, (_, hex, ch) => {
    if (hex) return String.fromCharCode(parseInt(hex, 16));
    if (ch === "'") return "'";
    if (ch === '/') return '/';
    if (ch === 'n') return '\n';
    if (ch === 'r') return '\r';
    if (ch === 't') return '\t';
    return ch;
  });
  return JSON.parse(s);
}

async function resolveVidmolyEmbed(embedUrl, refererUrl) {
  let target = String(embedUrl || '').trim();
  if (!target) return null;
  if (target.startsWith('//')) target = `https:${target}`;
  if (!/^https?:\/\//i.test(target)) return null;

  const candidates = [target];
  const codeM = target.match(/embed-([a-z0-9]+)\.html/i);
  if (codeM && codeM[1]) {
    const bizAlt = `https://vidmoly.biz/embed-${codeM[1]}.html`;
    const netAlt = `https://vidmoly.net/embed-${codeM[1]}.html`;
    if (!candidates.includes(bizAlt)) candidates.push(bizAlt);
    if (!candidates.includes(netAlt)) candidates.push(netAlt);
  }

  for (const cand of candidates) {
    try {
      let vmOrigin = 'https://vidmoly.biz';
      try { vmOrigin = new URL(cand).origin; } catch (_) {}
      const vr = await motorFetch(cand, {
        headers: { 'User-Agent': UA, Referer: refererUrl || `${vmOrigin}/` },
        timeoutMs: 7000,
      });
      if (!vr || !vr.ok) continue;
      const vt = await vr.text();
      const m3 = vt.match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/i);
      if (!m3 || !m3[0]) continue;
      const m3u8Url = m3[0].replace(/\\\//g, '/');
      const vmHeaders = { 'User-Agent': UA, Referer: `${vmOrigin}/`, Origin: vmOrigin };
      const probe = await probeMasterAudioAndQuality(m3u8Url, vmHeaders);
      if (!probe.ok) continue;
      return { url: m3u8Url, probe, headers: vmHeaders };
    } catch (_) {}
  }
  return null;
}

/* ── 13) Pulse Atlas (dizilab.cc — Çift Ses TR/EN + VTT Altyazılı Dizi) ───── */
export async function dizilabGetStreams({ title = '', originalTitle = '', season = 1, episode = 1 } = {}) {
  const origin = await getIzlelanDomain('saul', 'https://dizilab.cc');
  const candidates = [...new Set([originalTitle, title].filter((x) => x && x.trim().length >= 2))];
  if (!candidates.length) return [];

  const sNum = Math.max(1, Number(season) || 1);
  const eNum = Math.max(1, Number(episode) || 1);
  const reqHeaders = { 'User-Agent': UA, Referer: `${origin}/` };

  let seriesUrl = '';
  const seenSeries = new Set();

  for (const q of candidates.slice(0, 2)) {
    try {
      const sr = await motorFetch(`${origin}/?s=${encodeURIComponent(q)}`, { headers: reqHeaders, timeoutMs: 7000 });
      if (!sr || !sr.ok) continue;
      const html = await sr.text();
      const linkRe = /<a[^>]+href=["'](https?:\/\/[^"']*\/dizi\/([a-z0-9-]+?)(?:-[a-z0-9]{2,5}-\d+)?\/?)["'][^>]*>([\s\S]{0,600}?)<\/a>/gi;
      let m;
      while ((m = linkRe.exec(html)) !== null) {
        const href = absUrl(m[1], origin);
        const slugClean = String(m[2] || '').replace(/-[a-z0-9]{2,5}-\d+$/i, '');
        if (!href || seenSeries.has(href)) continue;
        seenSeries.add(href);
        const titleAttr = m[0].match(/\btitle=["']([^"']+)["']/i)?.[1] || '';
        const innerText = decodeHtmlEntities(m[3].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
        if (
          isStrictTitleMatch(slugClean.replace(/-/g, ' '), candidates)
          || isStrictTitleMatch(titleAttr, candidates)
          || isStrictTitleMatch(innerText, candidates)
        ) {
          seriesUrl = href;
          break;
        }
      }
      if (seriesUrl) break;
    } catch (_) {}
  }

  if (!seriesUrl) return [];

  try {
    const serRes = await motorFetch(seriesUrl, { headers: reqHeaders, timeoutMs: 7500 });
    if (!serRes || !serRes.ok) return [];
    const serHtml = await serRes.text();

    const epPattern = new RegExp(`href=["'](https?:\\/\\/[^"']*\\/${`[^"'/]*`}-${sNum}-sezon-${eNum}-bolum(?:-[a-z0-9-]+)?\\/?)["']`, 'i');
    const epM = serHtml.match(epPattern);
    if (!epM || !epM[1]) return [];
    const epUrl = absUrl(epM[1], origin);

    const epRes = await motorFetch(epUrl, { headers: { ...reqHeaders, Referer: seriesUrl }, timeoutMs: 7500 });
    if (!epRes || !epRes.ok) return [];
    const epHtml = await epRes.text();

    const ifrM = epHtml.match(/<iframe[^>]+src=["'](https?:\/\/[^"']*dzembed\.php\?id=[^"']+)["']/i)
      || epHtml.match(/<iframe[^>]+src=["'](https?:\/\/[^"']*ksdpictures\.[^"']+)["']/i);
    if (!ifrM || !ifrM[1]) return [];

    const embedUrl = absUrl(ifrM[1], epUrl);
    let embedOrigin = origin;
    try { embedOrigin = new URL(embedUrl).origin; } catch (_) {}

    const embRes = await motorFetch(embedUrl, { headers: { 'User-Agent': UA, Referer: `${origin}/` }, timeoutMs: 7500 });
    if (!embRes || !embRes.ok) return [];
    const embHtml = await embRes.text();

    const m3M = embHtml.match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/i);
    if (!m3M || !m3M[0]) return [];
    const masterUrl = m3M[0].replace(/\\\//g, '/');

    const streamHeaders = { 'User-Agent': UA, Referer: `${embedOrigin}/`, Origin: embedOrigin };
    const probe = await probeMasterAudioAndQuality(masterUrl, streamHeaders);
    if (!probe.ok) return [];

    const subtitles = [];
    const subArrM = embHtml.match(/"subtitles"\s*:\s*(\[[\s\S]*?\])/i);
    if (subArrM && subArrM[1]) {
      try {
        const parsedSubs = JSON.parse(subArrM[1].replace(/\\\//g, '/'));
        if (Array.isArray(parsedSubs)) {
          for (const s of parsedSubs) {
            const subUrl = absUrl(s?.url || s?.src, embedUrl);
            if (!subUrl) continue;
            const lang = String(s?.lang || 'tr').toLowerCase();
            subtitles.push({
              id: lang,
              lang: lang === 'tr' ? 'tur' : lang === 'en' ? 'eng' : lang,
              language: lang,
              label: s?.label || (lang === 'tr' ? 'Türkçe' : 'İngilizce'),
              url: subUrl,
              format: 'vtt',
              type: 'text/vtt',
              headers: streamHeaders,
            });
          }
        }
      } catch (_) {}
    }

    const isDub = Boolean(probe.hasTrAudio);
    const isDual = Boolean(probe.hasTrAudio && probe.hasForeignAudio);
    const hasTrSub = probe.hasTrSub || subtitles.some((s) => s.language === 'tr' || s.lang === 'tur') || !isDub;

    return [buildStreamMeta({
      url: masterUrl,
      quality: probe.quality === 'auto' ? '1080p' : probe.quality,
      headers: streamHeaders,
      subtitles,
      isDub,
      isDual,
      hasTrSub,
    })];
  } catch (_) {
    return [];
  }
}

/* ── 14) Pulse Alfa (hdfilmcehennemi2.biz — Çift Ses Film + Dizi HLS) ──────── */
export async function hdfilmcehennemi2GetStreams({ title = '', originalTitle = '', year = '', type = 'movie', season = 1, episode = 1 } = {}) {
  const origin = await getIzlelanDomain('shiki', 'https://www.hdfilmcehennemi2.biz');
  const isTv = type === 'tv' || type === 'series';
  const candidates = [...new Set([originalTitle, title].filter((x) => x && x.trim().length >= 2))];
  if (!candidates.length) return [];

  const targetYear = parseInt(String(year || ''), 10) || 0;
  const sNum = Math.max(1, Number(season) || 1);
  const eNum = Math.max(1, Number(episode) || 1);
  const reqHeaders = { 'User-Agent': UA, Referer: `${origin}/` };

  let matchedSlug = '';
  const seenSlug = new Set();

  for (const q of candidates.slice(0, 2)) {
    try {
      const sr = await motorFetch(`${origin}/api/search?q=${encodeURIComponent(q)}`, {
        headers: { ...reqHeaders, Accept: 'application/json' },
        timeoutMs: 7000,
      });
      if (!sr || !sr.ok) continue;
      const json = await sr.json().catch(() => null);
      const list = Array.isArray(json?.data) ? json.data : [];
      for (const item of list) {
        const slug = String(item?.slug || '').replace(/^\/+|\/+$/g, '');
        if (!slug || seenSlug.has(slug)) continue;
        const cType = String(item?.contentableType || '');
        if (isTv && cType && !/TVSeries|Series/i.test(cType)) continue;
        if (!isTv && cType && !/Movie/i.test(cType)) continue;
        const itemYear = parseInt(String(item?.releaseYear || ''), 10) || 0;
        if (targetYear && itemYear && Math.abs(itemYear - targetYear) > 1) continue;
        const itemTitle = String(item?.title || '').trim();
        const slugWords = slug.split('/').pop().replace(/-(?:filmi-)?izle(?:-\d+)?$/i, '').replace(/-/g, ' ');
        if (isStrictTitleMatch(itemTitle, candidates) || isStrictTitleMatch(slugWords, candidates)) {
          seenSlug.add(slug);
          matchedSlug = slug;
          break;
        }
      }
      if (matchedSlug) break;
    } catch (_) {}
  }

  if (!matchedSlug) return [];

  try {
    const watchUrl = isTv
      ? `${origin}/${matchedSlug}/sezon-${sNum}/bolum-${eNum}`
      : `${origin}/${matchedSlug}/`;
    const pr = await motorFetch(watchUrl, { headers: reqHeaders, timeoutMs: 8000 });
    if (!pr || !pr.ok) return [];
    const html = await pr.text();

    const dataM = html.match(/videoPlayerData\(JSON\.parse\('([^']+)'\)/i);
    if (!dataM || !dataM[1]) return [];
    const playerData = decodeJsSingleQuotedJson(dataM[1]);
    if (!playerData || typeof playerData !== 'object') return [];

    const jobs = [];
    for (const [langKey, items] of Object.entries(playerData)) {
      if (!Array.isArray(items)) continue;
      for (const it of items) {
        if (!it?.link || !it?.template) continue;
        const slug = String(it.service_slug || '').toLowerCase();
        if (slug !== 'moly' && !/moly/i.test(String(it.service_name || ''))) continue;
        try {
          const tpl = decodeBase64Utf8(String(it.template));
          const srcM = tpl.match(/(?:data-src|src)=["']([^"']+)["']/i);
          if (!srcM || !srcM[1]) continue;
          const embedUrl = absUrl(srcM[1].replace('{url}', String(it.link)), origin);
          if (!embedUrl || !/vidmoly/i.test(embedUrl)) continue;
          jobs.push({
            embedUrl,
            langKey: String(langKey || '').toLowerCase(),
            quality: extractQualityFromLabel(it.quality) || '1080p',
          });
        } catch (_) {}
      }
    }

    if (!jobs.length) return [];

    const out = [];
    const seenUrls = new Set();
    await Promise.all(jobs.slice(0, 4).map(async (job) => {
      const resolved = await resolveVidmolyEmbed(job.embedUrl, watchUrl);
      if (!resolved || seenUrls.has(resolved.url)) return;
      seenUrls.add(resolved.url);
      const { probe } = resolved;
      const hintDual = job.langKey === 'dual';
      const hintDub = job.langKey === 'tr' || job.langKey === 'dublaj';
      const isDub = probe.audioLineCount > 0 ? Boolean(probe.hasTrAudio) : (hintDual || hintDub);
      const isDual = probe.audioLineCount > 0
        ? Boolean(probe.hasTrAudio && probe.hasForeignAudio)
        : hintDual;
      const hasTrSub = probe.hasTrSub || !isDub || isDual || job.langKey === 'en';
      out.push(buildStreamMeta({
        url: resolved.url,
        quality: probe.quality === 'auto' ? job.quality : probe.quality,
        headers: resolved.headers,
        isDub,
        isDual,
        hasTrSub,
      }));
    }));

    out.sort((a, b) => Number(b.isDual) - Number(a.isDual) || Number(b.isDub) - Number(a.isDub));
    return out;
  } catch (_) {
    return [];
  }
}

/* ── 15) Pulse Dalga (diziizle3.biz — Yerleşik Pilavyer HLS Dizi) ──────────── */
export async function diziizle3GetStreams({ title = '', originalTitle = '', season = 1, episode = 1 } = {}) {
  const origin = await getIzlelanDomain('sengoku', 'https://diziizle3.biz');
  const candidates = [...new Set([originalTitle, title].filter((x) => x && x.trim().length >= 2))];
  if (!candidates.length) return [];

  const sNum = Math.max(1, Number(season) || 1);
  const eNum = Math.max(1, Number(episode) || 1);
  const reqHeaders = { 'User-Agent': UA, Referer: `${origin}/` };

  const trySlug = async (slug) => {
    const clean = String(slug || '').replace(/^\/+|\/+$/g, '');
    if (!clean) return [];
    const epUrl = `${origin}/dizi/${clean}/sezon-${sNum}/bolum-${eNum}`;
    try {
      const er = await motorFetch(epUrl, { headers: reqHeaders, timeoutMs: 7000 });
      if (!er || !er.ok) return [];
      const epHtml = await er.text();
      return await resolvePilavyerFromPage(epHtml, epUrl, origin);
    } catch (_) {
      return [];
    }
  };

  // 1) Doğrudan slug (tek istek, en hızlı yol)
  const directSlugs = [...new Set(candidates.map(slugify).filter(Boolean))];
  for (const sl of directSlugs) {
    const streams = await trySlug(sl);
    if (streams.length) return streams;
  }

  // 2) Arama fallback
  const seenSlug = new Set(directSlugs);
  for (const q of candidates.slice(0, 2)) {
    try {
      const sr = await motorFetch(`${origin}/ara?q=${encodeURIComponent(q)}`, { headers: reqHeaders, timeoutMs: 7000 });
      if (!sr || !sr.ok) continue;
      const html = await sr.text();
      const linkRe = /<a[^>]+href=["']([^"']*\/dizi\/([a-z0-9-]+)\/?)["'][^>]*>([\s\S]{0,600}?)<\/a>/gi;
      const matched = [];
      let m;
      while ((m = linkRe.exec(html)) !== null) {
        const slug = m[2];
        if (!slug || /sezon-/i.test(m[1]) || seenSlug.has(slug)) continue;
        const h3M = m[3].match(/<h3[^>]*>([^<]+)<\/h3>/i);
        const titleAttr = m[0].match(/\btitle=["']([^"']+)["']/i)?.[1] || '';
        const rawText = h3M ? h3M[1] : (titleAttr || m[3].replace(/<[^>]+>/g, ' '));
        const cleanText = decodeHtmlEntities(rawText).replace(/\s+/g, ' ').trim();
        if (isStrictTitleMatch(slug.replace(/-/g, ' '), candidates) || isStrictTitleMatch(cleanText, candidates)) {
          seenSlug.add(slug);
          matched.push(slug);
        }
      }
      for (const slug of matched.slice(0, 2)) {
        const streams = await trySlug(slug);
        if (streams.length) return streams;
      }
    } catch (_) {}
  }
  return [];
}

/* ── 16) Pulse Web (webteizle.info — Yerleşik Dublaj & Altyazı VidMoly HLS) ─ */
export async function webteizleGetStreams({ title = '', originalTitle = '' } = {}) {
  const origin = 'https://webteizle.info';
  const candidates = [...new Set([originalTitle, title].filter((x) => x && x.trim().length >= 2))];
  if (!candidates.length) return [];

  const reqHeaders = { 'User-Agent': UA, Referer: `${origin}/` };
  let movieSlug = '';
  const seenSlug = new Set();

  for (const q of candidates.slice(0, 2)) {
    try {
      const sr = await motorFetch(`${origin}/filtre?a=${encodeURIComponent(q)}`, { headers: reqHeaders, timeoutMs: 7000 });
      if (!sr || !sr.ok) continue;
      const html = await sr.text();
      const linkRe = /<a[^>]+href=["']\/(?:hakkinda|izle\/(?:dublaj|altyazi))\/([a-z0-9-]+)["'][^>]*>([\s\S]{0,400}?)<\/a>/gi;
      let m;
      while ((m = linkRe.exec(html)) !== null) {
        const slug = m[1];
        if (!slug || seenSlug.has(slug)) continue;
        seenSlug.add(slug);
        const titleAttr = m[0].match(/\btitle=["']([^"']+)["']/i)?.[1] || '';
        const inner = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
        if (
          isStrictTitleMatch(slug.replace(/-/g, ' '), candidates)
          || isStrictTitleMatch(titleAttr, candidates)
          || isStrictTitleMatch(inner, candidates)
        ) {
          movieSlug = slug;
          break;
        }
      }
      if (movieSlug) break;
    } catch (_) {}
  }

  if (!movieSlug) return [];

  const fetchDil = async ({ dilPath, dilCode, isDubHint }) => {
    const pageUrl = `${origin}/izle/${dilPath}/${movieSlug}`;
    try {
      const pr = await motorFetch(pageUrl, { headers: reqHeaders, timeoutMs: 7000 });
      if (!pr || !pr.ok) return null;
      const pHtml = await pr.text();
      const idM = pHtml.match(/data-id=["'](\d+)["']/i);
      if (!idM || !idM[1]) return null;

      const ajaxHeaders = {
        ...reqHeaders,
        Referer: pageUrl,
        Origin: origin,
        'X-Requested-With': 'XMLHttpRequest',
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      };
      const ar = await motorFetch(`${origin}/ajax/dataAlternatif3.asp`, {
        method: 'POST',
        headers: ajaxHeaders,
        body: `filmid=${encodeURIComponent(idM[1])}&dil=${dilCode}&s=&b=&bot=0`,
        timeoutMs: 6500,
      });
      if (!ar || !ar.ok) return null;
      const aj = await ar.json().catch(() => null);
      const alts = Array.isArray(aj?.data) ? aj.data : [];
      if (!alts.length) return null;

      // VidMoly (CAPTCHA istemez) öncelikli sıralama
      const sorted = [...alts].sort((a, b) => {
        const score = (x) => (/vidmoly/i.test(String(x?.baslik || '')) ? 0 : 1);
        return score(a) - score(b);
      });

      for (const alt of sorted.slice(0, 3)) {
        if (!alt?.id) continue;
        // Yalnızca VidMoly doğrudan embed'ini çöz; CAPTCHA kapılı kaynaklara dokunma
        if (!/vidmoly/i.test(String(alt?.baslik || ''))) continue;
        const er = await motorFetch(`${origin}/ajax/dataEmbed.asp`, {
          method: 'POST',
          headers: ajaxHeaders,
          body: `id=${encodeURIComponent(alt.id)}`,
          timeoutMs: 6500,
        });
        if (!er || !er.ok) continue;
        const eHtml = await er.text();
        if (!eHtml || /reCAPTCHADATA|recaptcha|captcha/i.test(eHtml)) continue;

        let embedUrl = '';
        const vmCall = eHtml.match(/vidmoly\s*\(\s*['"]([a-z0-9]+)['"]/i);
        if (vmCall && vmCall[1]) {
          embedUrl = `https://vidmoly.biz/embed-${vmCall[1]}.html`;
        } else {
          const ifr = eHtml.match(/<iframe[^>]+src=["'](https?:\/\/[^"']*vidmoly[^"']*)["']/i);
          if (ifr && ifr[1]) embedUrl = ifr[1];
        }
        if (!embedUrl) continue;

        const resolved = await resolveVidmolyEmbed(embedUrl, pageUrl);
        if (!resolved) continue;
        const { probe } = resolved;
        const isDub = probe.audioLineCount > 0 ? Boolean(probe.hasTrAudio) : isDubHint;
        const isDual = probe.audioLineCount > 0 ? Boolean(probe.hasTrAudio && probe.hasForeignAudio) : false;
        const hasTrSub = probe.hasTrSub || !isDub || isDual;
        return buildStreamMeta({
          url: resolved.url,
          quality: probe.quality === 'auto' ? '720p' : probe.quality,
          headers: resolved.headers,
          isDub,
          isDual,
          hasTrSub,
        });
      }
    } catch (_) {}
    return null;
  };

  const results = await Promise.all([
    fetchDil({ dilPath: 'dublaj', dilCode: 0, isDubHint: true }),
    fetchDil({ dilPath: 'altyazi', dilCode: 1, isDubHint: false }),
  ]);

  const seen = new Set();
  const out = [];
  for (const r of results) {
    if (!r || seen.has(r.url)) continue;
    seen.add(r.url);
    out.push(r);
  }
  out.sort((a, b) => Number(b.isDub) - Number(a.isDub));
  return out;
}
