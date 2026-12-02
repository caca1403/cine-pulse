/* ==========================================================================
   CinePulse — "Aluminum" çekirdeği (birinci taraf, bağımlılıksız) — YALNIZ TV
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca canlı doğrulanan doğrudan akış (.m3u8 / .mp4)
   üretir; gömülü oynatıcı veya iframe ASLA döndürmez.
     • Varsayılan kök Cloudflare JS challenge arkasındadır: önce hızlı düz
       HTTP (+ erişim çerezleri) denenir, engel görülürse `hydrogen.js` /
       `boron.js` gibi `hasNativeWebViewResolver()` / `resolvePageInNativeWebView`
       katmanına düşer.
     • Arama: GET {kok}/?s=<metin> → `article.detailed-article` (`h3 a`) kartları.
     • Dizi → Sezon → Bölüm: `div#seasons-list a` → `article.grid-box`
       (`div.post-title a`, "S.Sezon B.Bölüm").
     • Bölüm → Oynatıcılar (Dublaj + Altyazı): `div#video-area iframe` ve
       `div.video-toolbar option[value]` alternatif sayfaları.
     • Oynatıcı çözücüler:
         - `/player/king/king.php` → `div#Player iframe` → `CryptoJS.AES.decrypt`
         - `/player/moly/moly.php` & `/player/haydi.php` → `unescape` + Base64 →
           `div#Player iframe` → VidMoly / OK.RU / genel çözücüler
         - `ok.ru/videoembed/` → `data-options` JSON (`hlsManifestUrl` / MP4)
         - `vidmoly` / `sifreCoz` / `rplayerPaketiCoz` / `sayfaKoduCoz` / WebView medya
   ========================================================================== */

import {
  metinAl,
  sadeles,
  adayBasliklar,
  tmdbBilgi,
  slugla,
  slugPuani,
  yilUyar,
  m3u8eCevir,
  kaliteEtiket,
  ilki,
  rplayerPaketiCoz,
  sayfaKoduCoz,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';
import { b64Kaydir, paketCoz, sifreCoz } from '../kodCozler.js';
import CryptoJS from '../../vendor/crypto-js.js';
import {
  resolvePageInNativeWebView,
  hasNativeWebViewResolver,
} from '../../services/platform/androidWebViewResolver.js';

const AD = 'Aluminum';
const VARSAYILAN_KOK = 'https://www.dizibox.live';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const OKHTTP_UA = 'okhttp/4.9.2';
const DBX_CEREZ = 'LockUser=true; isTrustedUser=true; dbxu=1722403730363';

const entityCoz = (s) => String(s || '')
  .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
  .replace(/&(ccedil|ouml|uuml|scedil|gbreve|Ouml|Uuml|Ccedil|Scedil|Gbreve|amp|quot|nbsp|#0?39|apos);?/g, (_, e) => ({
    ccedil: 'ç', ouml: 'ö', uuml: 'ü', scedil: 'ş', gbreve: 'ğ',
    Ouml: 'Ö', Uuml: 'Ü', Ccedil: 'Ç', Scedil: 'Ş', Gbreve: 'Ğ',
    amp: '&', quot: '"', nbsp: ' ', '#039': "'", '#39': "'", apos: "'",
  })[e] || '');

const norm = (s) => sadeles(entityCoz(String(s || '')))
  .replace(/[^a-z0-9 ]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const kacisCoz = (s) => String(s || '')
  .replace(/\\u0026/gi, '&')
  .replace(/\\u002f/gi, '/')
  .replace(/\\\//g, '/')
  .replace(/&amp;/g, '&')
  .trim();

function kokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli) return canli.replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
}

function engelMi(govde) {
  const s = String(govde || '');
  if (!s) return true;
  const kucuk = s.slice(0, 8000).toLowerCase();
  if (/^\s*[[{]/.test(kucuk) || kucuk.startsWith('#extm3u')) return false;
  if (/^\s*(access denied|404 not found)\s*$/i.test(kucuk)) return true;
  if (kucuk.length < 20000 && /<title[^>]*>[^<]*(404|bulunamadı|not found|error)/i.test(kucuk)) return true;
  return [
    'just a moment',
    'attention required',
    'checking your browser',
    'enable javascript and cookies',
    'verifying you are human',
    'güvenlik taramasından geçiriliyorsunuz',
    'cf-chl',
    'cf_chl_',
    'you have been blocked',
    'ddos-guard',
    'error 1020',
    'error 1015',
    'too many requests',
  ].some((i) => kucuk.includes(i));
}

function knMetaEkle(ham, cozum) {
  let out = String(ham || '');
  const streamItem = Array.isArray(cozum?.streams)
    ? cozum.streams.find((u) => {
        const s = typeof u === 'string' ? u : (u && typeof u.url === 'string' ? u.url : '');
        return /^https?:\/\//i.test(s) && !/videosample/i.test(s);
      })
    : null;
  const stream = typeof streamItem === 'string' ? streamItem : (streamItem?.url || '');
  if (stream && !/cp-kn-adres/i.test(out)) {
    const safe = String(stream).replace(/"/g, '&quot;');
    out = `<meta name="cp-kn-adres" content="${safe}">\n` + out;
  }
  return out;
}

function mutlakUrl(yol, kok) {
  const ham = kacisCoz(yol);
  if (!ham) return '';
  if (/^https?:\/\//i.test(ham)) return ham;
  if (ham.startsWith('//')) return `https:${ham}`;
  return `${kok}${ham.startsWith('/') ? '' : '/'}${ham}`;
}

async function nodeCurlAl(adres, { ref = '', ms = 9000, ua = UA, basliklar = {} } = {}) {
  if (typeof process === 'undefined' || !process.versions?.node) return '';
  try {
    const { execFile } = await import('node:child_process');
    const { promisify } = await import('node:util');
    const execFileAsync = promisify(execFile);
    const bin = process.platform === 'win32' ? 'curl.exe' : 'curl';
    const args = ['-sL', '--max-time', String(Math.max(3, Math.ceil(ms / 1000))), '-A', ua];
    if (ref) args.push('-e', ref);
    for (const [k, v] of Object.entries(basliklar || {})) {
      if (!k || v == null || v === '') continue;
      const lk = k.toLowerCase();
      if (lk === 'user-agent' || lk === 'referer') continue;
      args.push('-H', `${k}: ${v}`);
    }
    args.push(adres);
    const { stdout } = await execFileAsync(bin, args, { maxBuffer: 6 * 1024 * 1024, timeout: ms + 2500 });
    return String(stdout || '');
  } catch (_) {
    return '';
  }
}

async function sayfaAc(adres, { ref = '', ms = 10000, webview = true, dogrudanWebview = false, media = false, cerez = false, ua = UA } = {}) {
  const wvHeaders = cerez ? { Cookie: DBX_CEREZ } : undefined;
  if (dogrudanWebview && webview && hasNativeWebViewResolver()) {
    try {
      const cozum = await resolvePageInNativeWebView(adres, { timeoutMs: 22000, media, referer: ref, headers: wvHeaders });
      if (cozum?.ok) {
        const ham = knMetaEkle(String(cozum.html || cozum.text || ''), cozum);
        if (!engelMi(ham)) return ham;
      }
      return '';
    } catch (_) {
      return '';
    }
  }

  const etkinMs = hasNativeWebViewResolver() && webview ? Math.max(ms, 26000) : ms;
  let govde = await metinAl(adres, {
    ref: ref || undefined,
    ms: etkinMs,
    basliklar: {
      'User-Agent': ua,
      Accept: 'text/html,application/xhtml+xml,*/*',
      ...(cerez ? { Cookie: DBX_CEREZ } : {}),
    },
  });
  if (engelMi(govde) && !hasNativeWebViewResolver()) {
    const curlGovde = await nodeCurlAl(adres, {
      ref,
      ms: etkinMs,
      ua,
      basliklar: {
        Accept: 'text/html,application/xhtml+xml,*/*',
        ...(cerez ? { Cookie: DBX_CEREZ } : {}),
      },
    });
    if (!engelMi(curlGovde)) govde = curlGovde;
  }
  if (!engelMi(govde)) return govde;
  if (!webview || !hasNativeWebViewResolver()) return '';

  try {
    const cozum = await resolvePageInNativeWebView(adres, { timeoutMs: 22000, media, referer: ref, headers: wvHeaders });
    if (!cozum?.ok) return '';
    const ham = knMetaEkle(String(cozum.html || cozum.text || ''), cozum);
    return engelMi(ham) ? '' : ham;
  } catch (_) {
    return '';
  }
}

/* ── Arama & Bölüm Çözümleme ──────────────────────────────────────────────── */

function aramaKartlariAyristir(html, kok) {
  const kartlar = [];
  const gorulen = new Set();

  for (const m of String(html || '').matchAll(/<article\b[^>]*class=["'][^"']*detailed-article[^"']*["'][^>]*>([\s\S]*?)<\/article>/gi)) {
    const blok = m[1];
    const linkM = blok.match(/<h3[^>]*>[\s\S]*?<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i)
      || blok.match(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!linkM) continue;
    const url = mutlakUrl(linkM[1], kok);
    const baslik = entityCoz(linkM[2].replace(/<[^>]+>/g, ' ')).trim();
    if (!url || !baslik || gorulen.has(url)) continue;
    gorulen.add(url);
    const yil = parseInt(blok.match(/\b(19|20)\d{2}\b/)?.[0] || '', 10) || null;
    kartlar.push({ url, baslik, yil });
  }

  // Yedek kart biçimi (`single-item`)
  if (!kartlar.length) {
    for (const m of String(html || '').matchAll(/<div\b[^>]*class=["'][^"']*single-item[^"']*["'][^>]*>([\s\S]*?)<\/div>\s*<\/div>/gi)) {
      const blok = m[1];
      const linkM = blok.match(/class=["'][^"']*categorytitle[^"']*["'][^>]*>[\s\S]*?<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
      if (!linkM) continue;
      const url = mutlakUrl(linkM[1], kok);
      const baslik = entityCoz(linkM[2].replace(/<[^>]+>/g, ' ')).trim();
      if (!url || !baslik || gorulen.has(url)) continue;
      gorulen.add(url);
      kartlar.push({ url, baslik, yil: null });
    }
  }

  return kartlar;
}

async function icerikBul(adaylar, hedefYil, kok) {
  const adayMap = new Map();
  const normAdaylar = [...new Set(adaylar.map(norm).filter((t) => t.length >= 2))];

  for (const soru of adaylar.slice(0, 3)) {
    const ham = await sayfaAc(`${kok}/?s=${encodeURIComponent(soru)}`, {
      ref: `${kok}/`,
      ms: 9000,
      cerez: true,
    });
    if (!ham) continue;

    for (const k of aramaKartlariAyristir(ham, kok)) {
      if (hedefYil && k.yil && Math.abs(k.yil - hedefYil) > 2) continue;
      const sp = slugPuani(k.baslik, adaylar);
      const tam = normAdaylar.includes(norm(k.baslik));
      let puan = tam ? 10 : sp === 3 ? 9 : sp === 2 ? 6 : sp === 1 ? 3 : 0;
      if (puan === 0) continue;
      if (hedefYil && k.yil && yilUyar(k.yil, hedefYil)) puan += 2;

      const onceki = adayMap.get(k.url);
      if (!onceki || puan > onceki.puan) adayMap.set(k.url, { url: k.url, puan });
    }

    if (Math.max(0, ...[...adayMap.values()].map((x) => x.puan)) >= 9) break;
  }

  const sirali = [...adayMap.values()]
    .filter((x) => x.puan >= 4)
    .sort((a, b) => b.puan - a.puan)
    .map((x) => x.url);
  if (sirali.length) return sirali.slice(0, 2);

  // Deterministik slug yedeği (sayısal TMDB kimliği ile geçersiz URL üretme)
  const ilkAday = String(adaylar[0] || '').trim();
  const sl = /^\d+$/.test(ilkAday) ? '' : slugla(ilkAday);
  return sl ? [`${kok}/diziler/${sl}/`, `${kok}/${sl}/`] : [];
}

function sezonSayfasindanBolumBul(sezonHtml, sNo, bNo, kok) {
  for (const m of String(sezonHtml || '').matchAll(/<article\b[^>]*class=["'][^"']*grid-box[^"']*["'][^>]*>([\s\S]*?)<\/article>/gi)) {
    const blok = m[1];
    const linkM = blok.match(/<div[^>]*class=["'][^"']*post-title[^"']*["'][^>]*>[\s\S]*?<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i)
      || blok.match(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
    if (!linkM) continue;
    const href = mutlakUrl(linkM[1], kok);
    const baslik = entityCoz(linkM[2].replace(/<[^>]+>/g, ' ')).trim();
    const s = parseInt(baslik.match(/(\d+)\.\s*Sezon/i)?.[1] || href.match(/sezon[-_]?(\d+)/i)?.[1] || '1', 10);
    const b = parseInt(baslik.match(/(\d+)\.\s*B[oö]l[uü]m/i)?.[1] || href.match(/bolum[-_]?(\d+)/i)?.[1] || '', 10);
    if (s === sNo && b === bNo) return href;
  }
  const re = new RegExp(`href=["']([^"']*-(?:${sNo}-sezon-${bNo}-bolum|sezon-${sNo}-bolum-${bNo})[^"']*)["']`, 'i');
  const direkt = String(sezonHtml || '').match(re)?.[1];
  return direkt ? mutlakUrl(direkt, kok) : '';
}

async function bolumUrlBul(diziUrl, diziHtml, sNo, bNo, kok) {
  const sezonBlok = String(diziHtml || '').match(/<div[^>]*id=["']seasons-list["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] || '';
  if (sezonBlok) {
    const sezonLinkleri = [...sezonBlok.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)]
      .map((m) => ({ url: mutlakUrl(m[1], kok), text: entityCoz(m[2].replace(/<[^>]+>/g, ' ')).trim() }));
    const hedefSezon = sezonLinkleri.find((l) => new RegExp(`\\b${sNo}\\b`).test(l.text) || new RegExp(`sezon[-_]?${sNo}(?:\\b|/)`, 'i').test(l.url));
    if (hedefSezon?.url) {
      const sezonHtml = await sayfaAc(hedefSezon.url, { ref: diziUrl, ms: 9000, cerez: true });
      const ep = sezonSayfasindanBolumBul(sezonHtml, sNo, bNo, kok);
      if (ep) return ep;
    }
  }

  const direkt = sezonSayfasindanBolumBul(diziHtml, sNo, bNo, kok);
  if (direkt) return direkt;

  const slug = diziUrl.replace(/\/+$/, '').replace(/^.*\/diziler\//i, '').replace(/^https?:\/\/[^/]+\//i, '');
  return slug ? `${kok}/${slug}-${sNo}-sezon-${bNo}-bolum/` : '';
}

/* ── Oynatıcı & Akış Çözümleyiciler ──────────────────────────────────────── */

function htmlAltYazilar(html, origin) {
  const subs = [];
  const gorulen = new Set();
  const ekle = (u, etiket) => {
    const url = mutlakUrl(u, origin);
    if (!url || !/\.vtt(\?|$)/i.test(url) || /thumbs\.vtt/i.test(url) || gorulen.has(url)) return;
    gorulen.add(url);
    const birlesik = sadeles(`${etiket} ${url}`);
    const lang = birlesik.includes('eng') || birlesik.includes('/en') ? 'en' : 'tr';
    const label = String(etiket || (lang === 'tr' ? 'Türkçe Altyazı' : 'İngilizce')).trim();
    subs.push({ id: `sub_${lang}_${subs.length}`, label, name: label, lang, language: lang, title: label, url });
  };
  const tracksM = String(html || '').match(/tracks\s*:\s*(\[\s*\{[\s\S]*?\}\s*\])/i);
  if (tracksM) {
    for (const tm of tracksM[1].matchAll(/(?:file|src)\s*:\s*["']([^"']+\.vtt[^"']*)["'](?:[\s\S]{0,120}?label\s*:\s*["']([^"']*)["'])?/gi)) {
      ekle(tm[1], tm[2] || 'Türkçe Altyazı');
    }
  }
  for (const m of kacisCoz(html).matchAll(/(https?:\/\/[^\s"'\\<>]+\.vtt[^\s"'\\<>]*)/gi)) {
    ekle(m[1], 'Türkçe Altyazı');
  }
  return subs;
}

function unescapeBase64Ac(html) {
  const m = String(html || '').match(/unescape\(\s*["']([^"']+)["']\s*\)/i);
  if (!m?.[1]) return '';
  try {
    const decodedUri = decodeURIComponent(m[1]);
    return b64Kaydir(decodedUri) || '';
  } catch (_) {
    return '';
  }
}

async function okRuCoz(embedUrl, referer) {
  const url = mutlakUrl(embedUrl, 'https://ok.ru');
  const html = await sayfaAc(url, { ref: referer, ms: 9000 });
  if (!html) return null;
  const optHam = html.match(/data-options=["']([^"']+)["']/i)?.[1];
  if (!optHam) return null;
  try {
    const opt = JSON.parse(optHam.replace(/&quot;/g, '"').replace(/&amp;/g, '&'));
    const rawMeta = opt?.flashvars?.metadata;
    const md = typeof rawMeta === 'string' ? JSON.parse(rawMeta) : rawMeta;
    if (!md) return null;
    const hls = md.hlsMasterPlaylistUrl || md.hlsManifestUrl || '';
    if (hls && /^https?:\/\//i.test(hls)) {
      return { url: hls, referer: 'https://ok.ru/', origin: 'https://ok.ru', ua: UA, subtitles: [] };
    }
    const videos = Array.isArray(md.videos) ? md.videos : [];
    const sira = ['full', 'hd', 'sd', 'low', 'lowest', 'mobile'];
    videos.sort((a, b) => sira.indexOf(a.name) - sira.indexOf(b.name));
    const mp4 = videos.find((v) => /^https?:\/\//i.test(v?.url || ''))?.url || '';
    if (mp4) return { url: mp4, referer: 'https://ok.ru/', origin: 'https://ok.ru', ua: UA, subtitles: [] };
  } catch (_) {}
  return null;
}

async function vidmoxyTarziCoz(embedUrl, referer) {
  const url = mutlakUrl(embedUrl, 'https://vidmoly.to');
  let origin = '';
  try { origin = new URL(url).origin; } catch (_) { return null; }
  const html = await sayfaAc(url, { ref: referer, ms: 8000, media: true, ua: OKHTTP_UA });
  if (!html) return null;

  let akisUrl = html.match(/<meta\s+name="cp-kn-adres"\s+content="([^"]+)"/i)?.[1] || '';

  if (!akisUrl) {
    const paketRe = /eval\s*\(\s*function\s*\(\s*p\s*,\s*a\s*,\s*c\s*,\s*k\s*,\s*e\s*,\s*[dr]\s*\)[\s\S]*?\.split\s*\(\s*['"]\|['"]\s*\)\s*,\s*0\s*,\s*\{\}\s*\)\s*\)/g;
    for (const pm of html.matchAll(paketRe)) {
      let acik = paketCoz(pm[0]);
      if (!acik) continue;
      if (acik.includes('function(p,a,c,k,e,d)')) acik = paketCoz(acik) || acik;
      const temiz = acik.replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\\//g, '/').replace(/\\/g, '');
      const fm = temiz.match(/["']?file["']?\s*:\s*["']([^"']+)["']/i)
        || temiz.match(/(https?:\/\/[^\s"'`<>]+\.(?:m3u8|mp4)[^\s"'`<>]*)/i);
      if (fm) {
        akisUrl = mutlakUrl(fm[1] || fm[0], origin);
        if (akisUrl) break;
      }
    }
  }

  if (!akisUrl) {
    akisUrl = kacisCoz(
      ilki(html, /sources\s*:\s*\[\s*\{\s*file\s*:\s*["']([^"']+)["']/i)
      || ilki(html, /\bfile\s*:\s*["'](https?:\/\/[^"']+(?:\.m3u8|\.mp4)[^"']*)["']/i)
    ) || sifreCoz(html) || rplayerPaketiCoz(html, url) || sayfaKoduCoz(html, { kok: url }) || '';
  }

  if (!akisUrl) return null;
  akisUrl = m3u8eCevir(mutlakUrl(akisUrl, origin));
  if (!/^https?:\/\//i.test(akisUrl)) return null;

  return {
    url: akisUrl,
    referer: `${origin}/`,
    origin,
    ua: OKHTTP_UA,
    subtitles: htmlAltYazilar(html, origin),
  };
}

async function kingCoz(iframeUrl, referer, kok) {
  const hedef = iframeUrl.includes('wmode=opaque') ? iframeUrl : iframeUrl.replace('king.php?v=', 'king.php?wmode=opaque&v=');
  const subHtml = await sayfaAc(hedef, { ref: referer, ms: 9000, cerez: true });
  if (!subHtml) return null;

  const subFrame = ilki(subHtml, /<div[^>]*id=["']Player["'][^>]*>[\s\S]*?<iframe[^>]+src=["']([^"']+)["']/i)
    || ilki(subHtml, /<iframe[^>]+src=["']([^"']+)["']/i);
  if (!subFrame) return null;

  const subUrl = mutlakUrl(subFrame, kok);
  const iDoc = await sayfaAc(subUrl, { ref: `${kok}/`, ms: 9000, media: true });
  if (!iDoc) return null;

  let origin = kok;
  try { origin = new URL(subUrl).origin; } catch (_) {}

  const knMeta = iDoc.match(/<meta\s+name="cp-kn-adres"\s+content="([^"]+)"/i)?.[1];
  if (knMeta && /^https?:\/\//i.test(knMeta)) {
    return { url: m3u8eCevir(knMeta), referer: `${origin}/`, origin, ua: UA, subtitles: htmlAltYazilar(iDoc, origin) };
  }

  const cryptM = iDoc.match(/CryptoJS\.AES\.decrypt\(\s*["']([^"']+)["']\s*,\s*["']([^"']+)["']\s*\)/);
  if (cryptM && CryptoJS?.AES?.decrypt) {
    try {
      const decrypted = CryptoJS.AES.decrypt(cryptM[1], cryptM[2]).toString(CryptoJS.enc.Utf8);
      const vidUrl = kacisCoz(
        ilki(decrypted, /file\s*:\s*['"]([^'"]+)['"]/i)
        || ilki(decrypted, /(https?:\/\/[^\s"'<>]+\.(?:m3u8|mp4)[^\s"'<>]*)/i)
      );
      if (vidUrl && /^https?:\/\//i.test(vidUrl)) {
        return {
          url: m3u8eCevir(vidUrl),
          referer: `${origin}/`,
          origin,
          ua: UA,
          subtitles: htmlAltYazilar(decrypted, origin),
        };
      }
    } catch (_) {}
  }

  const duzFile = kacisCoz(
    ilki(iDoc, /sources\s*:\s*\[\s*\{\s*file\s*:\s*["']([^"']+)["']/i)
    || ilki(iDoc, /\bfile\s*:\s*["'](https?:\/\/[^"']+(?:\.m3u8|\.mp4)[^"']*)["']/i)
  );
  if (duzFile && /^https?:\/\//i.test(duzFile)) {
    return { url: m3u8eCevir(duzFile), referer: `${origin}/`, origin, ua: UA, subtitles: htmlAltYazilar(iDoc, origin) };
  }

  const genel = sifreCoz(iDoc) || rplayerPaketiCoz(iDoc, subUrl) || sayfaKoduCoz(iDoc, { kok: subUrl });
  return genel ? { url: m3u8eCevir(genel), referer: `${origin}/`, origin, ua: UA, subtitles: htmlAltYazilar(iDoc, origin) } : null;
}

async function molyHaydiCoz(iframeUrl, referer, kok) {
  const hedef = iframeUrl
    .replace('moly.php?h=', 'moly.php?wmode=opaque&h=')
    .replace('haydi.php?v=', 'haydi.php?wmode=opaque&v=');
  let subHtml = await sayfaAc(hedef, { ref: referer, ms: 9000, cerez: true });
  if (!subHtml) return null;

  const acik = unescapeBase64Ac(subHtml);
  if (acik) subHtml = acik;

  const subFrame = ilki(subHtml, /<div[^>]*id=["']Player["'][^>]*>[\s\S]*?<iframe[^>]+src=["']([^"']+)["']/i)
    || ilki(subHtml, /<iframe[^>]+src=["']([^"']+)["']/i);
  if (!subFrame) return null;

  const subUrl = mutlakUrl(subFrame, kok);
  if (/ok\.ru|odnok/i.test(subUrl)) return okRuCoz(subUrl, hedef);
  return vidmoxyTarziCoz(subUrl, hedef);
}

async function iframeCoz(iframeUrl, referer, etiket, kok) {
  const url = mutlakUrl(iframeUrl, kok);
  if (!url) return null;

  let hamSonuc = null;
  if (/\/player\/king\/king\.php/i.test(url)) hamSonuc = await kingCoz(url, referer, kok);
  else if (/\/player\/(?:moly\/moly|haydi)\.php/i.test(url)) hamSonuc = await molyHaydiCoz(url, referer, kok);
  else if (/ok\.ru|odnok/i.test(url)) hamSonuc = await okRuCoz(url, referer);
  else hamSonuc = await vidmoxyTarziCoz(url, referer);

  if (!hamSonuc?.url || /videosample/i.test(hamSonuc.url)) return null;

  const akisUrl = hamSonuc.url;
  const mp4Mu = /\.mp4(\?|$)/i.test(akisUrl);
  let pl = '';
  let aktifUa = hamSonuc.ua || UA;

  if (!mp4Mu) {
    pl = await metinAl(akisUrl, {
      ref: hamSonuc.referer || `${kok}/`,
      ms: 8000,
      basliklar: { 'User-Agent': aktifUa, Accept: '*/*' },
    });
    if (!/#EXTM3U/.test(String(pl).slice(0, 300)) && aktifUa !== OKHTTP_UA) {
      aktifUa = OKHTTP_UA;
      pl = await metinAl(akisUrl, {
        ref: hamSonuc.referer || `${kok}/`,
        ms: 8000,
        basliklar: { 'User-Agent': aktifUa, Accept: '*/*' },
      });
    }
    if (!/#EXTM3U/.test(String(pl).slice(0, 300))) {
      const curlPl = await nodeCurlAl(akisUrl, {
        ref: hamSonuc.referer || `${kok}/`,
        ms: 8000,
        ua: aktifUa,
        basliklar: { Accept: '*/*' },
      });
      if (/#EXTM3U/.test(String(curlPl).slice(0, 300))) pl = curlPl;
    }
    if (!/#EXTM3U/.test(String(pl).slice(0, 300))) return null;
  }

  const kalite = mp4Mu ? '1080p' : (kaliteEtiket(pl) || '1080p');
  const seslerM3u8 = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
  const trSesM3u8 = seslerM3u8.some(
    (s) => /LANGUAGE="?(?:tr|tur)"?/i.test(s) || /NAME="[^"]*(?:turk|dublaj|türk)[^"]*"/i.test(s),
  );
  const baglam = sadeles(`${etiket} ${url}`);
  const trSes = /dublaj/.test(baglam) || trSesM3u8;
  const subtitles = Array.isArray(hamSonuc.subtitles) ? hamSonuc.subtitles : [];
  const trAltyazi = /altyaz/.test(baglam) || (!trSes) || subtitles.some((s) => s.lang === 'tr');

  const dilDurumu = trSes ? 'dublaj' : trAltyazi ? 'altyazi' : 'orijinal';
  const diller = [];
  if (trSes) diller.push('tr');
  if (trAltyazi) diller.push('altyazi');
  if (!diller.length) diller.push('orijinal');

  const dilEtiketi = trSes && trAltyazi
    ? 'Türkçe Dublaj + Altyazı'
    : trSes
      ? 'Türkçe Dublaj'
      : trAltyazi
        ? 'Türkçe Altyazı'
        : 'Orijinal';

  return {
    url: akisUrl,
    referer: hamSonuc.referer || `${kok}/`,
    origin: hamSonuc.origin || kok,
    ua: aktifUa,
    kalite,
    format: mp4Mu ? 'mp4' : 'm3u8',
    trSes,
    trAltyazi,
    dilDurumu,
    diller,
    dilEtiketi,
    subtitles,
  };
}

function videoAreaIframe(html, kok) {
  const alan = String(html || '').match(/<div[^>]*id=["']video-area["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] || String(html || '');
  const src = ilki(alan, /<iframe\b[^>]*?(?:data-src|src)=["']([^"']+)["']/i);
  return src ? mutlakUrl(src, kok) : '';
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1) {
  if (tur === 'movie') return [];

  const bilgi = await tmdbBilgi(kimlik, 'tv');
  const adaylar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '').trim()];
  if (!adaylar.length) return [];

  const kok = kokAl();
  const sNo = Math.max(1, parseInt(sezon, 10) || 1);
  const bNo = Math.max(1, parseInt(bolum, 10) || 1);

  const icerikler = await icerikBul(adaylar, bilgi?.yil || null, kok);
  if (!icerikler.length) return [];

  const sonuc = [];
  const gorulen = new Set();

  for (const diziUrl of icerikler) {
    const diziHtml = await sayfaAc(diziUrl, { ref: `${kok}/`, ms: 10000, cerez: true });
    if (!diziHtml) continue;

    const bolumUrl = await bolumUrlBul(diziUrl, diziHtml, sNo, bNo, kok);
    if (!bolumUrl) continue;

    const epHtml = await sayfaAc(bolumUrl, { ref: diziUrl, ms: 10000, cerez: true });
    if (!epHtml) continue;

    const adayKaynaklar = [];
    const gorulenIframe = new Set();

    const ilkEtiket = entityCoz(ilki(epHtml, /<div[^>]*class=["'][^"']*video-toolbar[^"']*["'][^>]*>[\s\S]*?<option[^>]*selected[^>]*>([^<]+)<\/option>/i)
      || ilki(epHtml, /<title>([^<]+)<\/title>/i)).trim();
    const ilkIframe = videoAreaIframe(epHtml, kok);
    if (ilkIframe && !gorulenIframe.has(ilkIframe)) {
      gorulenIframe.add(ilkIframe);
      adayKaynaklar.push({ iframe: ilkIframe, ref: bolumUrl, etiket: ilkEtiket });
    }

    const toolbar = epHtml.match(/<div[^>]*class=["'][^"']*video-toolbar[^"']*["'][^>]*>([\s\S]*?)<\/div>/i)?.[1] || '';
    const altSecenekler = [];
    for (const m of toolbar.matchAll(/<option\b[^>]*value=["']([^"']+)["'][^>]*>([\s\S]*?)<\/option>/gi)) {
      const altUrl = mutlakUrl(m[1], kok);
      const etiket = entityCoz(m[2].replace(/<[^>]+>/g, ' ')).trim();
      if (!altUrl || altUrl === bolumUrl) continue;
      altSecenekler.push({ altUrl, etiket });
    }

    const altSayfalar = await Promise.all(
      altSecenekler.slice(0, 4).map(async (opt) => {
        const altHtml = await sayfaAc(opt.altUrl, { ref: bolumUrl, ms: 9000, cerez: true });
        const iframe = altHtml ? videoAreaIframe(altHtml, kok) : '';
        return iframe ? { iframe, ref: opt.altUrl, etiket: opt.etiket } : null;
      }),
    );
    for (const a of altSayfalar) {
      if (a && !gorulenIframe.has(a.iframe)) {
        gorulenIframe.add(a.iframe);
        adayKaynaklar.push(a);
      }
    }

    if (!adayKaynaklar.length) continue;

    const cozulmusler = await Promise.all(
      adayKaynaklar.map((a) => iframeCoz(a.iframe, a.ref, a.etiket, kok).catch(() => null)),
    );

    for (const c of cozulmusler) {
      if (!c || !c.url || gorulen.has(c.url)) continue;
      gorulen.add(c.url);
      const format = c.format || 'm3u8';
      const etiket = `${AD} Sunucu ${sonuc.length + 1} · ${c.dilEtiketi}`;
      sonuc.push({
        name: AD,
        title: etiket,
        url: c.url,
        quality: c.kalite || '1080p',
        format,
        isHls: format === 'm3u8',
        isDirectVideo: true,
        oncedenDogrulandi: true,
        diller: c.diller,
        trSes: c.trSes,
        trAltyazi: c.trAltyazi,
        dilDurumu: c.dilDurumu,
        headers: {
          Referer: c.referer,
          Origin: c.origin,
          'User-Agent': c.ua,
          Accept: '*/*',
        },
        ...(c.subtitles.length ? { subtitles: c.subtitles } : {}),
      });
    }

    if (sonuc.length) break;
  }

  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
