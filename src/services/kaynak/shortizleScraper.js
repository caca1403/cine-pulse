/**
 * Starfire — Kısa dizi alternatif kaynak scraper (kahraman hat)
 * Kullanıcı 2026-10-31: "drama dizilerimden sonra alternatif olarak bunu ekle"
 *
 * CANLI ANALİZ (2026-10-31, node probe'ları ile doğrulanmış yapı):
 *   - Watch: /watch/{slug}/{sezon}/{bolum}  (/watch/{slug} = 1/1)
 *   - Sayfa, içine gömülü kaçışlı JSON taşır: externalSources{"dublaj":[...],"altyazi":[...]}
 *     her kaynak: { "type":"hls", "url":"https://...m3u8" (doğrudan) VEYA
 *     "resolve_url":"/media/...?expires&viewer&signature" (oturum çerezli çözümleme),
 *     "subtitle_url":"/hk/{id}/s?expires&signature", "primary":bool }
 *   - Doğrudan CDN URL'leri (b-cdn.net vb.) Referer: shortizle.com ile 200 verir.
 *   - resolve_url uçları XSRF-TOKEN çerezi ile {type:'hls',url} JSON'u döner; çerezsiz 403.
 *   - Bölüm bağlantıları: /watch/{slug}/{s}/{e} (tüm HTML'e dağılmış, <a> şart değil).
 *   - Poster: kaçışlı JSON "thumbnailUrl":["https://.../storage/posters/....jpg"]
 *   - Arama: /search?q= (kart bağlantıları /icerik/{slug})
 *
 * KURAL (kullanıcı 2026-10-31): arayüzde gerçek site adı asla görünmez — kaynak
 * satırları 'Starfire' kahraman kod adıyla üretilir (sourceLabels: source
 * 'Shortizle' → alias 'Starfire').
 */
import { apiUrl } from '../altyapi/apiOrigin.js';

const BASE_URL = 'https://shortizle.net';

const PLAYER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function escapedField(name) {
  return new RegExp(`${name}\\\\*":\\\\*"([^"\\\\]*(?:\\\\.[^"\\\\]*)*)\\\\*"`);
}
function unescapeJsonPiece(raw) {
  try { return JSON.parse(`"${raw}"`); } catch (_) { return String(raw).replace(/\\\//g, '/'); }
}

let oturumCerezi = '';

async function fetchSafe(pathOrUrl, opts = {}) {
  const url = pathOrUrl.startsWith('http') ? pathOrUrl : `${BASE_URL}${pathOrUrl.startsWith('/') ? '' : '/'}${pathOrUrl}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeout || 22000);
  const headers = {
    'User-Agent': PLAYER_UA,
    'Accept': 'text/html,application/xhtml+xml,application/json,*/*',
    'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8',
    ...(opts.headers || {})
  };
  if (oturumCerezi && !headers.Cookie) headers.Cookie = oturumCerezi;
  try {
    let requestUrl = url;
    if (typeof window !== 'undefined') {
      try {
        const u = new URL(url);
        if (u.origin === BASE_URL || u.hostname.includes('shortizle')) {
          const proxied = `/api/sz${u.pathname}${u.search}`;
          requestUrl = window.CinePulseDesktop?.isDesktop === true ? apiUrl(proxied) : proxied;
        } else if (window.CinePulseDesktop?.isDesktop === true) {
          requestUrl = apiUrl(`/api/proxy?url=${encodeURIComponent(url)}&ref=${encodeURIComponent(headers.Referer || `${BASE_URL}/`)}`);
        }
      } catch (_) {}
    }
    const res = await fetch(requestUrl, { signal: controller.signal, ...opts, headers });
    // Set-Cookie'yi yakala (yalnız Node tarafında görünür; tarayıcıda şeffaf)
    try {
      const sc = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
      for (const c of sc) {
        const pair = String(c).split(';')[0];
        if (pair.includes('=')) {
          const k = pair.split('=')[0];
          oturumCerezi = oturumCerezi ? oturumCerezi.split('; ').filter(p => p.split('=')[0] !== k).concat(pair).join('; ') : pair;
        }
      }
    } catch (_) {}
    clearTimeout(timeout);
    return res.ok ? res : null;
  } catch (_) {
    clearTimeout(timeout);
    return null;
  }
}

function cleanText(raw) {
  return String(raw || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&#039;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

export function cleanShortizleQuery(raw) {
  return String(raw || '')
    .replace(/^\s*(?:\(|\[)?\s*(?:t[üu]rk[çc]e\s*)?(?:dublaj(?:l[ıi])?|altyaz[ıi](?:l[ıi])?|tr\s*dublaj|tr\s*altyaz[ıi])\s*(?:\)|\])?\s*[:\-–—|]*\s*/i, '')
    .replace(/\s*(?:\(|\[)\s*(?:t[üu]rk[çc]e\s*)?(?:dublaj(?:l[ıi])?|altyaz[ıi](?:l[ıi])?|tr\s*dublaj|tr\s*altyaz[ıi]|full|hd|1080p)\s*(?:\)|\])\s*$/i, '')
    .replace(/\s*(?:[İI]zle)?\s*[—–\-|]\s*(?:T[üu]rk[çc]e\s*)?(?:Dublaj(?:l[ıi])?|Altyaz[ıi](?:l[ıi])?)(?:\s*[·•|\-–—]\s*\d+\s*B[öo]l[üu]m)?[\s\S]*$/i, '')
    .replace(/\s*[·•|\-–—]\s*\d+\s*B[öo]l[üu]m[\s\S]*$/i, '')
    .replace(/\s+(?:t[üu]rk[çc]e\s+)?(?:dublaj(?:l[ıi])?|altyaz[ıi](?:l[ıi])?|full\s*hd|izle)\s*$/i, '')
    .trim();
}

function mutlaklastir(p) {
  if (!p) return '';
  if (/^https?:/i.test(p)) return p;
  if (p.startsWith('//')) return 'https:' + p;
  return `${BASE_URL}${p.startsWith('/') ? '' : '/'}${p}`;
}

/** Poster URL'ini temizle (Next.js /_next/image?url=... → orijinal) */
export function cleanImageUrl(raw) {
  if (!raw) return '';
  let url = String(raw).trim();
  if (url.includes('/_next/image?')) {
    try {
      const m = url.match(/[?&]url=([^&]+)/);
      if (m && m[1]) {
        const decoded = decodeURIComponent(m[1]);
        if (/^https?:\/\//.test(decoded)) return decoded;
      }
    } catch (_) {}
  }
  return mutlaklastir(url);
}

/* ── Arama ──────────────────────────────────────────────────────────────── */
export async function searchShortizle(query, page = 1) {
  const arinmis = cleanShortizleQuery(query);
  const aramaMetni = arinmis.length >= 2 ? arinmis : String(query || '').trim();
  if (!aramaMetni || aramaMetni.length < 2) return [];
  const q = encodeURIComponent(aramaMetni);
  const res = await fetchSafe(`/arama/?q=${q}${page > 1 ? `&page=${page}` : ''}`);
  let html = res ? await res.text().catch(() => '') : '';
  if (!html) {
    const listRes = await fetchSafe('/tum-diziler/');
    html = listRes ? await listRes.text().catch(() => '') : '';
  }
  if (!html) return [];

  const results = [];
  const ekle = (slug, title, poster = '') => {
    const temizSlug = String(slug || '').replace(/^\/+|\/+$/g, '');
    if (!temizSlug || /^(?:arama|tum-diziler|yeni-diziler|en-cok-izlenenler|trend-diziler|turler|kesfet|listem|destek|yasal|gizlilik|iletisim)$/i.test(temizSlug)) return;
    if (results.some(r => r.slug === temizSlug)) return;
    const temizBaslik = cleanText(title) || temizSlug;
    results.push({
      id: `sz_${temizSlug}`,
      slug: temizSlug,
      title: temizBaslik,
      poster,
      isDubbed: /dublaj/i.test(temizBaslik),
      url: `${BASE_URL}/${temizSlug}/`
    });
  };

  // 1) JSON-LD ItemList (shortizle.net Next.js listeleri)
  for (const lm of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const ld = JSON.parse(lm[1]);
      const items = ld?.mainEntity?.itemListElement || ld?.itemListElement || [];
      for (const it of items) {
        const itemUrl = it?.url || it?.item?.['@id'] || '';
        const slugM = String(itemUrl).match(/shortizle\.(?:net|com)\/([a-z0-9-]+)\/?$/i);
        if (slugM) ekle(slugM[1], it?.name || it?.item?.name || slugM[1]);
      }
    } catch (_) {}
  }

  // 2) Klasik /icerik/{slug} ve yeni /{slug}/ kartları
  const cardRegex = /<a[^>]+href=["'](?:https?:\/\/shortizle\.(?:net|com))?\/(?:icerik\/)?([a-zA-Z0-9_-]{4,})\/?["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = cardRegex.exec(html)) !== null) {
    const slug = m[1];
    const inner = m[2];
    const img = inner.match(/<img[^>]+(?:data-src|src)=["']([^"']+)["']/i);
    if (!img && !/<h[2-6]/i.test(inner)) continue;
    const titleM = inner.match(/<h[2-6][^>]*>([\s\S]*?)<\/h[2-6]>/i) || inner.match(/alt=["']([^"']+)["']/i);
    const title = cleanText(titleM ? titleM[1] : '') || slug;
    const poster = img ? cleanImageUrl(img[1].replace(/&amp;/g, '&')) : '';
    ekle(slug, title, poster);
  }
  return results;
}

/* ── Watch sayfası + kaynak ayrıştırma ──────────────────────────────────── */
async function watchSayfaGetir(slug, season = 1, episode = 1) {
  const cleanSlug = String(slug || '').replace(/^sz_/, '').replace(/^\/+|\/+$/g, '');
  const primaryRes = await fetchSafe(`/${encodeURIComponent(cleanSlug)}/${episode}/`);
  if (primaryRes) {
    const html = await primaryRes.text().catch(() => '');
    if (html) return html;
  }
  const legacyRes = await fetchSafe(`/watch/${encodeURIComponent(cleanSlug)}/${season}/${episode}`);
  if (!legacyRes) return null;
  const html = await legacyRes.text().catch(() => '');
  return html || null;
}

/** externalSources bloklarından {dublaj:[], altyazi:[]} kaynak setini çıkarır. */
function kaynaklariAyikla(html) {
  const out = { dublaj: [], altyazi: [] };
  const blokRe = /\\?"(dublaj|altyazi|altyazili|subtitles?)\\?":\s*\[([\s\S]*?)\]\s*(?=,|})/g;
  let b;
  while ((b = blokRe.exec(html)) !== null) {
    const key = /dublaj/i.test(b[1]) ? 'dublaj' : 'altyazi';
    const items = b[2].split(/\},\s*\{/);
    for (const raw of items) {
      const it = /^\{/.test(raw) ? raw : `{${raw}}`;
      if (!/hls|mp4/i.test(it)) continue;
      const urlM = it.match(escapedField('url'));
      const resM = it.match(escapedField('resolve_url'));
      const subM = it.match(escapedField('subtitle_url'));
      const direct = urlM ? unescapeJsonPiece(urlM[1]) : '';
      const resolvePath = resM ? unescapeJsonPiece(resM[1]) : '';
      if (!/^https?:/.test(direct) && !resolvePath.startsWith('/')) continue;
      out[key].push({
        directUrl: /^https?:/.test(direct) ? direct : '',
        resolvePath: resolvePath.startsWith('/') ? resolvePath : '',
        subtitlePath: subM ? unescapeJsonPiece(subM[1]) : '',
        primary: /primary\\*":\s*\\*?true/.test(it)
      });
    }
  }
  return out;
}

/* ── Stream Çıkarma ─────────────────────────────────────────────────────── */
/**
 * Starfire watch sayfasından oynatılabilir HLS bulur.
 * 1) Doğrudan CDN URL'i → Referer: shortizle.com ile oynatılır.
 * 2) resolve_url → oturum çerezli GET → {type:'hls', url}.
 * Her aday #EXTM3U olarak CANLI doğrulanır — ölü adres oynatıcıya gitmez.
 * @returns {{streamUrl:string,isHls:boolean,headers:object,subtitles:Array}|null}
 */
export async function fetchShortizleStream(slug, season = 1, episode = 1, opts = {}) {
  const wantDub = opts.isDub !== false;   // varsayılan: dublaj hattı
  const html = await watchSayfaGetir(slug, season, episode);
  if (!html) return null;

  // 1) Yeni shortizle.net doğrudan MP4/M3U8 medyasını kontrol et (/media/...mp4)
  const cleanSlug = String(slug || '').replace(/^sz_/, '').replace(/^\/+|\/+$/g, '');
  const watchRef = `${BASE_URL}/${cleanSlug}/${episode}/`;
  const directMp4Matches = [...html.matchAll(/https?:\/\/[^"'\s\\<>]+(?:\.mp4|\.m3u8)[^"'\s\\<>]*/gi)]
    .map(m => m[0])
    .filter(u => !/trailer|fragman/i.test(u));
  for (const mediaUrl of directMp4Matches) {
    const isHls = /\.m3u8(?:\?|$)/i.test(mediaUrl);
    const hdr = { Referer: watchRef, Origin: BASE_URL, 'User-Agent': PLAYER_UA };
    if (isHls) {
      const check = await fetchSafe(mediaUrl, { headers: hdr });
      const body = check ? await check.text().catch(() => '') : '';
      if (/#EXTM3U/.test(body.slice(0, 64))) {
        return { streamUrl: mediaUrl, isHls: true, headers: hdr, subtitles: [] };
      }
    } else {
      const check = await fetchSafe(mediaUrl, { headers: { ...hdr, Range: 'bytes=0-1023' } });
      if (check && (check.status === 200 || check.status === 206)) {
        const ct = String(check.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('text/html') && !ct.includes('application/json')) {
          return { streamUrl: mediaUrl, isHls: false, headers: hdr, subtitles: [] };
        }
      }
    }
  }

  const set = kaynaklariAyikla(html);
  const havuz = [...(wantDub ? set.dublaj : set.altyazi), ...(wantDub ? set.altyazi : set.dublaj)];
  // primary önce, sonra doğrudan URL'liler önce
  havuz.sort((a, b) => (b.directUrl ? 1 : 0) - (a.directUrl ? 1 : 0) || (b.primary ? 1 : 0) - (a.primary ? 1 : 0));

  for (const src of havuz) {
    let streamUrl = '';
    if (src.directUrl) {
      streamUrl = src.directUrl;
    } else if (src.resolvePath) {
      const res = await fetchSafe(mutlaklastir(src.resolvePath), { headers: { Referer: `${BASE_URL}/` } });
      if (!res) continue;
      const data = await res.json().catch(() => null);
      const u = data?.url || '';
      if (!/^https?:/.test(u)) continue;   // gateway_bootstrap akışı bilinçli olarak denemez
      streamUrl = u;
    }
    if (!streamUrl) continue;
    if (/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//i.test(streamUrl) || /\/api\/(?:hls_)?proxy/i.test(streamUrl)) continue;

    // Kanıt ilkesi: HLS (#EXTM3U) veya MP4 (200/206 + HTML değil) — ölü adres oynatıcıya gitmez
    const isMp4 = /\.mp4(?:\?|$)/i.test(streamUrl);
    const hdr = { Referer: `${BASE_URL}/`, Origin: BASE_URL, 'User-Agent': PLAYER_UA };
    if (isMp4) {
      const check = await fetchSafe(streamUrl, { headers: { ...hdr, Range: 'bytes=0-1023' } });
      if (!check || (check.status !== 200 && check.status !== 206)) continue;
      const ct = String(check.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html') || ct.includes('application/json')) continue;
    } else {
      const check = await fetchSafe(streamUrl, { headers: hdr });
      if (!check) continue;
      const body = await check.text().catch(() => '');
      if (!/#EXTM3U/.test(body.slice(0, 64))) continue;
    }

    // Altyazı ucu yalnız GERÇEK WebVTT dönerse listelenir (ölü altyazı yok)
    const subtitles = [];
    if (src.subtitlePath) {
      const subRes = await fetchSafe(mutlaklastir(src.subtitlePath), { headers: { Referer: `${BASE_URL}/` } });
      if (subRes) {
        const subBody = await subRes.text().catch(() => '');
        const ct = subRes.headers.get('content-type') || '';
        if (/WEBVTT/i.test(subBody.slice(0, 32)) || /text\/vtt/i.test(ct)) {
          const u = mutlaklastir(src.subtitlePath);
          subtitles.push({ url: u, src: u, label: 'Türkçe', language: 'tr', headers: { Referer: `${BASE_URL}/`, 'User-Agent': PLAYER_UA } });
        }
      }
    }

    return {
      streamUrl,
      isHls: !isMp4,
      headers: hdr,
      subtitles
    };
  }
  return null;
}

/* ── Detay + Bölüm Listesi ──────────────────────────────────────────────── */
export async function fetchShortizleDetails(slug) {
  if (!slug) return null;
  const cleanSlug = String(slug).replace(/^sz_/, '').replace(/^\/+|\/+$/g, '');
  const detRes = await fetchSafe(`/${encodeURIComponent(cleanSlug)}/`);
  const html = (detRes ? await detRes.text().catch(() => '') : '') || await watchSayfaGetir(cleanSlug, 1, 1);
  if (!html) return null;

  const titleMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  let title = cleanText(titleMatch ? titleMatch[1] : '') || cleanSlug;
  title = title.replace(/\s*\d+\s*\.?\s*(?:bölüm|sezon)\b[\s\S]*$/i, '').trim() || title;

  // Poster: kaçışlı JSON thumbnailUrl ya da og:image
  let poster = '';
  const posterM = html.match(escapedField('thumbnailUrl')) ||
                  html.match(/<meta\s+(?:property="og:image"|name="twitter:image")\s+content="([^"]+)"/i);
  if (posterM) poster = cleanImageUrl(unescapeJsonPiece(posterM[1]).split(',')[0].trim());

  // Açıklama: meta og:description (sitede gerçek özet meta'da taşıyor)
  let description = '';
  const metaDesc = html.match(/<meta\s+(?:property=["']og:description["']|name=["']description["'])\s+content=["']([^"']+)["']/i);
  if (metaDesc) description = cleanText(metaDesc[1]);

  // Bölümler: /{slug}/{e}/ veya /watch/{slug}/{s}/{e} desenleri
  const episodes = [];
  const epRe = new RegExp(`(?:href=["'])?(?:https?:\\/\\/shortizle\\.(?:net|com))?\\/${cleanSlug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\/(\\d+)\\/?`, 'gi');
  let em;
  while ((em = epRe.exec(html)) !== null) {
    const e = parseInt(em[1], 10) || 1;
    if (!episodes.some(ep => ep.season === 1 && ep.episode === e)) {
      episodes.push({ season: 1, episode: e, title: `Bölüm ${e}`, thumb: '' });
    }
  }
  const legacyRe = /\/watch\/[a-zA-Z0-9_-]+\/(\d+)\/(\d+)/g;
  while ((em = legacyRe.exec(html)) !== null) {
    const s = parseInt(em[1], 10) || 1;
    const e = parseInt(em[2], 10) || 1;
    if (!episodes.some(ep => ep.season === s && ep.episode === e)) {
      episodes.push({ season: s, episode: e, title: `Bölüm ${e}`, thumb: '' });
    }
  }
  if (episodes.length === 0) episodes.push({ season: 1, episode: 1, title: 'Bölüm 1', thumb: '' });
  episodes.sort((a, b) => (a.season - b.season) || (a.episode - b.episode));

  return {
    id: `sz_${cleanSlug}`,
    slug: `sz_${cleanSlug}`,
    title,
    poster,
    description,
    isDubbed: /dublaj/i.test(title),
    totalEpisodes: episodes.length,
    episodes
  };
}
