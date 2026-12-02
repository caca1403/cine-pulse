/* ==========================================================================
   CinePulse — "Boron" çekirdeği (birinci taraf, bağımlılıksız) — YALNIZ FİLM
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca doğrudan akış (.m3u8 / .mp4) üretir; gömülü
   oynatıcı veya iframe ASLA döndürmez.
     • Arama: /autocomplete/q.php?q=<imdbId|başlık> (yedek: /arama/<sorgu>)
     • Film sayfası: `scx = {...};` içindeki ROT13 + Base64 kodlu oynatıcı
       kaynakları çözülür (tüm çalışan sunucular, Dublaj + Altyazı).
     • Oynatıcı çözücüler (doğrudan akış):
         - Rapidvid / Rapidrame (K9L + ters + Base64, _p/_qv/av, tracks/VTT)
         - Vidmoxy (EE.dd, iç içe packer, hex kaçış, VTT)
         - Kod çözücü köprüsü (sifreCoz / rplayerPaketiCoz / düz m3u8-mp4)
     • Cloudflare kapısı: önce düz HTTP denenir; düşerse cihazın gizli
       WebView'ı (resolvePageInNativeWebView) devreye girer.
   ========================================================================== */

import { metinAl, sadeles, adayBasliklar, tmdbBilgi, m3u8eCevir, kaliteEtiket, rplayerPaketiCoz, slugPuani } from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';
import { b64Kaydir, paketCoz, sifreCoz } from '../kodCozler.js';
import { resolvePageInNativeWebView, hasNativeWebViewResolver } from '../../services/platform/androidWebViewResolver.js';

const AD = 'Boron';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const OKHTTP_UA = 'okhttp/4.9.2';
const YEDEK_KOKLER = ['https://www.fullhdfilmizlesene.now'];

const norm = (s) => sadeles(entitySoy(String(s || ''))).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

function entitySoy(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
    .replace(/&(ccedil|ouml|uuml|scedil|gbreve|Ouml|Uuml|Ccedil|Scedil|Gbreve|amp|quot|nbsp|#0?39|apos);?/g, (_, e) => ({
      ccedil: 'ç', ouml: 'ö', uuml: 'ü', scedil: 'ş', gbreve: 'ğ',
      Ouml: 'Ö', Uuml: 'Ü', Ccedil: 'Ç', Scedil: 'Ş', Gbreve: 'Ğ',
      amp: '&', quot: '"', nbsp: ' ', '#039': "'", '#39': "'", apos: "'",
    })[e] || '');
}

function kokler() {
  let canli = '';
  try { canli = alanYaniti().domains[AD] || ''; } catch (_) {}
  return [...new Set([canli, ...YEDEK_KOKLER].filter(Boolean).map((u) => u.replace(/\/+$/, '')))];
}

function engelMi(govde) {
  const s = String(govde || '');
  if (!s) return true;
  const kucuk = s.slice(0, 8000).toLowerCase();
  if (/^\s*[[{]/.test(kucuk) || kucuk.startsWith('#extm3u')) return false;
  if (/^\s*(access denied|404 not found)\s*$/i.test(kucuk)) return true;
  if (kucuk.length < 20000 && /<title[^>]*>[^<]*(404|bulunamadı|not found|error)/i.test(kucuk)) return true;
  return [
    'just a moment', 'attention required', 'checking your browser',
    'enable javascript and cookies', 'verifying you are human',
    'cf-chl', 'cf_chl_', 'you have been blocked',
    'ddos-guard', 'error 1020', 'error 1015', 'too many requests',
  ].some((i) => kucuk.includes(i));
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

async function sayfaAc(adres, { ref = '', ms = 10000, json = false, webview = true, dogrudanWebview = false, ua = UA } = {}) {
  const wvHeaders = json ? { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json, text/plain, */*' } : undefined;
  if (dogrudanWebview && webview && hasNativeWebViewResolver()) {
    try {
      const cozum = await resolvePageInNativeWebView(adres, { timeoutMs: 22000, media: false, referer: ref, headers: wvHeaders });
      if (cozum?.ok) {
        const ham = String(cozum.html || cozum.text || '');
        if (!engelMi(ham)) return ham;
      }
    } catch (_) {}
  }

  const etkinMs = hasNativeWebViewResolver() && webview ? Math.max(ms, 26000) : ms;
  const govdeAl = () => metinAl(adres, {
    ref: ref || undefined,
    ms: etkinMs,
    basliklar: {
      'User-Agent': ua,
      ...(json ? { 'X-Requested-With': 'XMLHttpRequest' } : {}),
      Accept: json ? 'application/json, text/plain, */*' : 'text/html,application/xhtml+xml,*/*',
    },
  });

  let govde = await govdeAl();
  if (engelMi(govde) && !hasNativeWebViewResolver()) {
    const curlGovde = await nodeCurlAl(adres, {
      ref,
      ms: etkinMs,
      ua,
      basliklar: {
        ...(json ? { 'X-Requested-With': 'XMLHttpRequest' } : {}),
        Accept: json ? 'application/json, text/plain, */*' : 'text/html,application/xhtml+xml,*/*',
      },
    });
    if (!engelMi(curlGovde)) govde = curlGovde;
  }
  if (!engelMi(govde)) return govde;
  if (!webview || !hasNativeWebViewResolver()) return '';

  try {
    const cozum = await resolvePageInNativeWebView(adres, { timeoutMs: 22000, media: false, referer: ref, headers: wvHeaders });
    if (!cozum?.ok) return '';
    let ham = /^\s*[[{]/.test(String(cozum.text || '')) ? String(cozum.text) : String(cozum.html || '');
    if (json && !/^\s*[[{]/.test(ham)) {
      const pre = ham.match(/<pre\b[^>]*>([\s\S]*?)<\/pre>/i)?.[1];
      if (pre) {
        ham = pre
          .replace(/&quot;/g, '"')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&amp;/g, '&')
          .replace(/&#0?39;/g, "'");
      }
    }
    return engelMi(ham) ? '' : ham;
  } catch (_) {
    return '';
  }
}

/* ── Şifre çözücü yardımcılar ───────────────────────────────────────────── */

function rot13(s) {
  return String(s || '').replace(/[a-zA-Z]/g, (c) => {
    const b = c <= 'Z' ? 65 : 97;
    return String.fromCharCode(((c.charCodeAt(0) - b + 13) % 26) + b);
  });
}

function scxUrlCoz(kodlu) {
  try {
    const cozulmus = b64Kaydir(rot13(String(kodlu || '').trim())).trim();
    if (!cozulmus) return '';
    if (cozulmus.startsWith('//')) return `https:${cozulmus}`;
    return /^https?:\/\//i.test(cozulmus) ? cozulmus : '';
  } catch (_) {
    return '';
  }
}

/* Rapidvid / Rapidrame K9L şeması: ters → b64 → charCode - ((K9L[i%3]%5)+1) → b64 */
function rapidK9lCoz(girdi) {
  try {
    const ters = String(girdi || '').split('').reverse().join('');
    const ilk = b64Kaydir(ters);
    if (!ilk) return '';
    const anahtar = 'K9L';
    let ara = '';
    for (let i = 0; i < ilk.length; i += 1) {
      const k = (anahtar.charCodeAt(i % 3) % 5) + 1;
      ara += String.fromCharCode(ilk.charCodeAt(i) - k);
    }
    return b64Kaydir(ara) || '';
  } catch (_) {
    return '';
  }
}

/* Vidmoxy EE.dd şeması: b64 → rot13 → ters */
function vidmoxyEeCoz(girdi) {
  try {
    const ilk = b64Kaydir(String(girdi || '').trim());
    return rot13(ilk).split('').reverse().join('');
  } catch (_) {
    return '';
  }
}

function altyaziOlustur(hamUrl, etiket, origin, sira) {
  if (!hamUrl || typeof hamUrl !== 'string') return null;
  let url = hamUrl.replace(/\\\/|\\/g, '/').trim();
  if (url.startsWith('//')) url = `https:${url}`;
  if (!/^https?:\/\//i.test(url)) return null;
  if (!/\.vtt(\?|$)/i.test(url) || /thumbs\.vtt/i.test(url)) return null;
  const temizEtiket = String(etiket || '').trim();
  const birlesik = sadeles(`${temizEtiket} ${url}`);
  const forced = birlesik.includes('forced') || birlesik.includes('zorunlu');
  let label = 'Türkçe';
  let lang = 'tr';
  let language = 'Turkish';
  if (forced) {
    label = 'Türkçe (Forced)';
  } else if (birlesik.includes('tur') || birlesik.includes('/tr')) {
    label = 'Türkçe';
  } else if (birlesik.includes('eng') || birlesik.includes('ing') || birlesik.includes('/en')) {
    label = 'İngilizce'; lang = 'en'; language = 'English';
  } else if (birlesik.includes('ger') || birlesik.includes('deu') || birlesik.includes('/de')) {
    label = 'Almanca'; lang = 'de'; language = 'German';
  } else if (birlesik.includes('fra') || birlesik.includes('fre') || birlesik.includes('/fr')) {
    label = 'Fransızca'; lang = 'fr'; language = 'French';
  } else if (birlesik.includes('spa') || birlesik.includes('/es')) {
    label = 'İspanyolca'; lang = 'es'; language = 'Spanish';
  } else if (temizEtiket) {
    label = temizEtiket;
  }
  return {
    id: String(sira),
    url,
    label,
    name: label,
    lang,
    language,
    headers: { Referer: `${origin}/`, Origin: origin, 'User-Agent': OKHTTP_UA, Accept: '*/*' },
  };
}

function altyaziSirala(liste) {
  const oncelik = (a) => {
    const n = String(a.label || '').toLowerCase();
    if (n === 'türkçe' || n === 'turkish') return 1;
    if (n.includes('forced')) return 2;
    if (n.includes('ingilizce') || n.includes('english')) return 3;
    return 4;
  };
  return liste.sort((a, b) => oncelik(a) - oncelik(b)).map((a, i) => ({ ...a, id: String(i) }));
}

function vttTopla(html, origin, mevcut = []) {
  const gorulen = new Set(mevcut.map((s) => s.url));
  const sonuc = [...mevcut];
  const ekle = (u, etiket) => {
    const item = altyaziOlustur(u, etiket, origin, sonuc.length);
    if (item && !gorulen.has(item.url)) {
      gorulen.add(item.url);
      sonuc.push(item);
    }
  };
  const tracksM = String(html || '').match(/tracks\s*:\s*(\[\s*\{[\s\S]*?\}\s*\])/i);
  if (tracksM) {
    try {
      const arr = JSON.parse(tracksM[1]);
      if (Array.isArray(arr)) {
        for (const t of arr) ekle(t?.file || t?.src, t?.label || t?.name || 'Türkçe');
      }
    } catch (_) {}
  }
  const temiz = String(html || '').replace(/\\\/|\\/g, '/');
  for (const m of temiz.matchAll(/(https?:\/\/[^\s"'\\<>]+\.vtt[^\s"'\\<>]*)/gi)) {
    ekle(m[1], 'Türkçe');
  }
  return altyaziSirala(sonuc);
}

/* ── Oynatıcı çözücüler ─────────────────────────────────────────────────── */

async function rapidCoz(embedUrl, referer) {
  const url = embedUrl.startsWith('//') ? `https:${embedUrl}` : embedUrl;
  let origin = '';
  try { origin = new URL(url).origin; } catch (_) { return null; }
  const html = await sayfaAc(url, { ref: referer, ms: 7000, ua: OKHTTP_UA });
  if (!html || html.length < 50) return null;

  const altyazilar = [];
  const gorulenSub = new Set();
  const subEkle = (u, etiket) => {
    const item = altyaziOlustur(u, etiket, origin, altyazilar.length);
    if (item && !gorulenSub.has(item.url)) {
      gorulenSub.add(item.url);
      altyazilar.push(item);
    }
  };

  let akisUrl = '';
  const kaliplar = [
    /(?:window\.)?_p\d+\s*=\s*['"]([^'"]+)['"]/,
    /(?:window\.)?_qv\s*=\s*['"]([^'"]+)['"]/,
    /(?:av|_)\s*\(\s*['"]([^'"]+)['"]\s*\)/,
    /file\s*:\s*(?:av|_)\s*\(\s*['"]([^'"]+)['"]\s*\)/,
    /sources\s*:\s*\[\s*\{\s*file\s*:\s*['"]([^'"]+)['"]/,
    /file\s*:\s*['"]([^'"]+)['"]/,
  ];

  for (const re of kaliplar) {
    const m = html.match(re);
    if (!m?.[1]) continue;
    const ham = m[1];
    const cozulmus = /^https?:\/\//i.test(ham) ? ham : rapidK9lCoz(ham);
    if (!cozulmus) continue;
    if (cozulmus.trim().startsWith('{')) {
      try {
        const j = JSON.parse(cozulmus);
        if (!akisUrl) {
          akisUrl = j.cm || j.tm || j.file || j.sources?.[0]?.file || '';
        }
        if (Array.isArray(j.ct)) {
          for (const t of j.ct) subEkle(t?.file || t?.src, t?.label || t?.name || 'Türkçe');
        }
      } catch (_) {}
    } else if (!akisUrl && (/^https?:\/\//i.test(cozulmus) || /\.m3u8|vr1/i.test(cozulmus))) {
      akisUrl = cozulmus;
    }
  }

  if (!akisUrl) akisUrl = sifreCoz(html) || rplayerPaketiCoz(html, url) || '';
  if (!akisUrl) return null;
  if (akisUrl.startsWith('//')) akisUrl = `https:${akisUrl}`;
  akisUrl = m3u8eCevir(akisUrl);
  if (!/^https?:\/\//i.test(akisUrl)) return null;

  const tumSub = vttTopla(html, origin, altyazilar);
  return {
    url: akisUrl,
    format: /\.mp4(\?|$)/i.test(akisUrl) ? 'mp4' : 'm3u8',
    subtitles: tumSub,
    headers: { Referer: `${origin}/`, Origin: origin, 'User-Agent': OKHTTP_UA, Accept: '*/*' },
  };
}

async function vidmoxyCoz(embedUrl, referer) {
  let url = embedUrl.startsWith('//') ? `https:${embedUrl}` : embedUrl;
  if (url.includes('vidmoxy.com')) url = url.replace('vidmoxy.com', 'vidmoxy.net');
  let origin = '';
  try { origin = new URL(url).origin; } catch (_) { return null; }
  const html = await sayfaAc(url, { ref: referer, ms: 7000, ua: OKHTTP_UA });
  if (!html || html.length < 50) return null;

  let akisUrl = '';
  const eeM = html.match(/EE\.dd\s*\(\s*["']([^"']+)["']\s*\)/i);
  if (eeM?.[1]) {
    const u = vidmoxyEeCoz(eeM[1]);
    if (/^https?:\/\//i.test(u)) akisUrl = u;
  }

  if (!akisUrl) {
    const paketRe = /eval\s*\(\s*function\s*\(\s*p\s*,\s*a\s*,\s*c\s*,\s*k\s*,\s*e\s*,\s*[dr]\s*\)[\s\S]*?\.split\s*\(\s*['"]\|['"]\s*\)\s*,\s*0\s*,\s*\{\}\s*\)\s*\)/g;
    for (const pm of html.matchAll(paketRe)) {
      let acik = paketCoz(pm[0]);
      if (!acik) continue;
      if (acik.includes('function(p,a,c,k,e,d)')) acik = paketCoz(acik) || acik;
      const temiz = acik
        .replace(/\\x([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
        .replace(/\\\//g, '/')
        .replace(/\\/g, '');
      const fm = temiz.match(/["']?file["']?\s*:\s*["']([^"']+)["']/i)
        || temiz.match(/(https?:\/\/[^\s"'`<>]+(?:\.m3u8|vr1|\/f[st]\/[^\s"'`<>]+))/i);
      if (fm) {
        let u = fm[1] || fm[0];
        if (u.startsWith('//')) u = `https:${u}`;
        if (/^https?:\/\//i.test(u)) { akisUrl = u; break; }
      }
    }
  }

  if (!akisUrl) {
    akisUrl = html.match(/https?:\/\/[^\s"'`\\<>]+\.(?:m3u8|vr1)(?:\?[^\s"'`\\<>]+)?/i)?.[0]
      || sifreCoz(html)
      || rplayerPaketiCoz(html, url)
      || '';
  }
  if (!akisUrl) return null;
  if (akisUrl.startsWith('//')) akisUrl = `https:${akisUrl}`;
  akisUrl = m3u8eCevir(akisUrl);
  if (!/^https?:\/\//i.test(akisUrl)) return null;

  const tumSub = vttTopla(html, origin);
  return {
    url: akisUrl,
    format: /\.mp4(\?|$)/i.test(akisUrl) ? 'mp4' : 'm3u8',
    subtitles: tumSub,
    headers: { Referer: `${origin}/`, Origin: origin, 'User-Agent': OKHTTP_UA, Accept: '*/*' },
  };
}

async function genelEmbedCoz(embedUrl, referer) {
  const url = embedUrl.startsWith('//') ? `https:${embedUrl}` : embedUrl;
  let origin = '';
  try { origin = new URL(url).origin; } catch (_) { return null; }
  const html = await sayfaAc(url, { ref: referer, ms: 7000, ua: UA });
  if (!html || html.length < 50) return null;

  let akisUrl = sifreCoz(html) || rplayerPaketiCoz(html, url) || '';
  if (!akisUrl) {
    const temiz = html.replace(/\\\//g, '/');
    akisUrl = temiz.match(/https?:\/\/[^\s"'<>\\]+\.m3u8(?:\?[^\s"'<>\\]*)?/i)?.[0]
      || temiz.match(/https?:\/\/[^\s"'<>\\]+\.mp4(?:\?[^\s"'<>\\]*)?/i)?.[0]
      || '';
  }
  if (!akisUrl || !/^https?:\/\//i.test(akisUrl) || /videosample/i.test(akisUrl)) return null;
  akisUrl = m3u8eCevir(akisUrl);

  const tumSub = vttTopla(html, origin);
  return {
    url: akisUrl,
    format: /\.mp4(\?|$)/i.test(akisUrl) ? 'mp4' : 'm3u8',
    subtitles: tumSub,
    headers: { Referer: `${origin}/`, Origin: origin, 'User-Agent': UA, Accept: '*/*' },
  };
}

function m3u8KaliteAl(metin) {
  let en = 0;
  for (const m of String(metin || '').matchAll(/RESOLUTION=(\d{3,4})x(\d{3,4})/gi)) {
    const w = +m[1];
    const h = +m[2];
    const etkin = w >= 3840 ? 2160 : (w >= 1920 ? 1080 : (w >= 1280 ? 720 : h));
    if (etkin > en) en = etkin;
  }
  if (en >= 2160) return '4K';
  if (en >= 1080) return '1080p';
  if (en >= 720) return '720p';
  if (en >= 480) return '480p';
  return kaliteEtiket(metin) || '1080p';
}

/* ── Dil çıkarımı (scx anahtarı + tarz + m3u8 + altyazılar) ─────────────── */

function dilHesapla({ scxAd = '', tarz = '', m3u8 = '', subtitles = [] }) {
  const adKucuk = sadeles(scxAd);
  const tarzKucuk = String(tarz || '').toLowerCase();

  let trSes = false;
  let trAltyazi = false;
  let diller = [];

  if (m3u8 && /#EXTM3U/.test(m3u8)) {
    const sesler = m3u8.match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
    diller = sesler.map((s) => (s.match(/NAME="([^"]+)"/i) || [])[1]).filter(Boolean);
    if (sesler.some((s) => /LANGUAGE="?(?:tr|tur)"?/i.test(s) || /NAME="[^"]*(?:turk|dublaj|türk)[^"]*"/i.test(s))) {
      trSes = true;
    }
    const gomuluSub = m3u8.match(/#EXT-X-MEDIA:[^\n]*TYPE=SUBTITLES[^\n]*/gi) || [];
    if (gomuluSub.some((s) => /LANGUAGE="?(?:tr|tur)"?/i.test(s) || /NAME="[^"]*(?:turk|türk)[^"]*"/i.test(s))) {
      trAltyazi = true;
    }
  }

  if (subtitles.some((s) => s.lang === 'tr' || /türk|turk/i.test(s.label || ''))) {
    trAltyazi = true;
  }

  const scxDub = /\b(tr|dub|dublaj|td|turkce)\b/.test(adKucuk) || /(?:^|[-_])(tr|td|dub)(?:$|[-_])/.test(adKucuk);
  const scxAlt = /\b(en|alt|altyazi|sub|ay|al)\b/.test(adKucuk) || /(?:^|[-_])(en|al|ay|alt|sub)(?:$|[-_])/.test(adKucuk);

  if (scxDub && !scxAlt) {
    trSes = true;
  } else if (scxAlt && !scxDub) {
    trAltyazi = true;
  } else if (tarzKucuk === 'td') {
    trSes = true;
  } else if (tarzKucuk === 'ay') {
    trAltyazi = true;
  } else if (tarzKucuk === 'dual') {
    if (!trSes && !trAltyazi) { trSes = true; trAltyazi = true; }
  }

  let dilDurumu = 'orijinal';
  let etiket = 'Orijinal';
  if (trSes && trAltyazi) {
    dilDurumu = 'dublaj';
    etiket = diller.length > 1 ? `Çift Ses (${diller.join(' + ')})` : 'Türkçe Dublaj / Altyazı';
  } else if (trSes) {
    dilDurumu = 'dublaj';
    etiket = 'Türkçe Dublaj';
  } else if (trAltyazi) {
    dilDurumu = 'altyazi';
    etiket = 'Türkçe Altyazı';
  }

  return {
    dilDurumu,
    trSes,
    trAltyazi,
    diller: diller.length ? diller : (trSes ? (trAltyazi ? ['tr', 'altyazi'] : ['tr']) : (trAltyazi ? ['altyazi'] : [])),
    etiket,
  };
}

/* ── Film arama ─────────────────────────────────────────────────────────── */

function autocompleteCoz(ham) {
  const s = String(ham || '').trim();
  if (!s) return [];
  const ic = s.replace(/^[a-zA-Z0-9_$]+\(([\s\S]*)\)\s*;?$/, '$1').trim();
  try {
    const j = JSON.parse(ic);
    return Array.isArray(j) ? j : [];
  } catch (_) {
    return [];
  }
}

async function filmBul(kok, imdbId, bilgi, adaylar) {
  const sorgular = [];
  if (imdbId) sorgular.push({ q: imdbId, kesin: true });
  for (const b of adaylar.slice(0, 2)) sorgular.push({ q: b, kesin: false });

  for (const { q, kesin } of sorgular) {
    const ham = await sayfaAc(`${kok}/autocomplete/q.php?q=${encodeURIComponent(q)}`, {
      ref: `${kok}/`,
      ms: 6000,
      json: true,
      ua: UA,
    });
    const liste = autocompleteCoz(ham);
    if (!liste.length) continue;

    let secilen = null;
    if (kesin) {
      secilen = liste.find((x) => x && x.dizilink);
    } else {
      const normAdaylar = adaylar.map(norm).filter(Boolean);
      const puanli = liste
        .filter((x) => x && x.dizilink)
        .map((x) => {
          const bNorm = norm(x.baslik || '');
          const yil = parseInt(String(x.yil || '').match(/\d{4}/)?.[0] || '', 10) || null;
          if (bilgi?.yil && yil && Math.abs(yil - bilgi.yil) > 2) return { x, p: 0 };
          let p = normAdaylar.includes(bNorm) ? 8 : slugPuani(bNorm, normAdaylar) * 2;
          if (bilgi?.yil && yil && Math.abs(yil - bilgi.yil) <= 1) p += 2;
          return { x, p };
        })
        .filter((k) => k.p >= 4)
        .sort((a, b) => b.p - a.p);
      secilen = puanli[0]?.x || null;
    }

    if (secilen?.dizilink) {
      const prefix = secilen.prefix || 'film';
      return {
        url: `${kok}/${prefix}/${secilen.dizilink}/`,
        tarz: String(secilen.tarz || '').toLowerCase(),
      };
    }
  }

  /* Yedek: /arama/<imdbId> HTML araması */
  if (imdbId) {
    const html = await sayfaAc(`${kok}/arama/${encodeURIComponent(imdbId)}`, {
      ref: `${kok}/`,
      ms: 7000,
      dogrudanWebview: true,
    });
    if (html) {
      const m = html.match(/<a[^>]+class=["']tt["'][^>]*href=["']([^"']+)["']/i)
        || html.match(/<a[^>]+href=["']([^"']+)["'][^>]*class=["']tt["']/i)
        || html.match(/<li[^>]+class=["']film["'][^>]*>\s*<a[^>]+href=["']([^"']+)["']/i);
      if (m?.[1]) {
        const u = m[1].startsWith('http') ? m[1] : `${kok}${m[1].startsWith('/') ? '' : '/'}${m[1]}`;
        return { url: u, tarz: '' };
      }
    }
  }
  return null;
}

/* ── scx kaynağından oynatıcı listesi çıkar ─────────────────────────────── */

function scxAdaylariCikar(html) {
  const m = String(html || '').match(/scx\s*=\s*(\{[\s\S]*?\});/);
  if (!m?.[1]) return [];
  let parsed = null;
  try { parsed = JSON.parse(m[1]); } catch (_) { return []; }
  const adaylar = [];
  const gorulen = new Set();

  const ekle = (ad, kodlu) => {
    if (typeof kodlu !== 'string' || !kodlu.trim()) return;
    const url = scxUrlCoz(kodlu);
    if (!url || gorulen.has(url)) return;
    gorulen.add(url);
    adaylar.push({ ad, url });
  };

  for (const [ad, val] of Object.entries(parsed)) {
    const t = val?.sx?.t;
    if (!t) continue;
    if (Array.isArray(t)) {
      for (const s of t) ekle(ad, s);
    } else if (typeof t === 'object') {
      for (const [altAd, s] of Object.entries(t)) ekle(`${ad}-${altAd}`, s);
    }
  }
  return adaylar;
}

/* ── Ana giriş ──────────────────────────────────────────────────────────── */

export async function getStreams(kimlik, tur = 'movie', _sezon = 1, _bolum = 1) {
  const tip = String(tur || 'movie').toLowerCase().trim();
  if (tip === 'tv' || tip === 'series' || tip === 'show') return [];

  const temizKimlik = String(kimlik || '').replace(/^tmdb:/i, '').trim();
  if (!temizKimlik) return [];

  const bilgi = await tmdbBilgi(temizKimlik, 'movie');
  const imdbId = bilgi?.imdbId || (/^tt\d{5,10}$/i.test(temizKimlik) ? temizKimlik : '');
  const adaylar = bilgi ? adayBasliklar(bilgi) : [temizKimlik];
  if (!imdbId && !adaylar.length) return [];

  let film = null;
  let base = '';
  for (const kok of kokler()) {
    film = await filmBul(kok, imdbId, bilgi, adaylar);
    if (film?.url) { base = kok; break; }
  }
  if (!film?.url) return [];

  const filmHtml = await sayfaAc(film.url, { ref: `${base}/`, ms: 10000, dogrudanWebview: true });
  if (!filmHtml) return [];

  const scxAdaylar = scxAdaylariCikar(filmHtml);
  if (!scxAdaylar.length) return [];

  const oncelik = (u) => {
    if (/rapidvid|rapidrame/i.test(u)) return 1;
    if (/vidmoxy/i.test(u)) return 2;
    return 3;
  };
  scxAdaylar.sort((a, b) => oncelik(a.url) - oncelik(b.url));

  const cozulmusler = await Promise.all(scxAdaylar.slice(0, 8).map(async (aday) => {
    let cozum = null;
    if (/rapidvid|rapidrame/i.test(aday.url)) {
      cozum = await rapidCoz(aday.url, film.url);
    } else if (/vidmoxy/i.test(aday.url)) {
      cozum = await vidmoxyCoz(aday.url, film.url);
    } else {
      cozum = await genelEmbedCoz(aday.url, film.url);
    }
    if (!cozum?.url) return null;

    let m3u8Metin = '';
    let dogrulandi = false;
    if (cozum.format === 'm3u8' || /\.m3u8|master\.|vr1/i.test(cozum.url)) {
      try {
        m3u8Metin = await metinAl(cozum.url, {
          ref: cozum.headers?.Referer || `${base}/`,
          ms: 6000,
          basliklar: { 'User-Agent': cozum.headers?.['User-Agent'] || OKHTTP_UA, Accept: '*/*' },
        }) || '';
      } catch (_) { m3u8Metin = ''; }
      if (!/#EXTM3U/.test(m3u8Metin)) {
        m3u8Metin = await nodeCurlAl(cozum.url, {
          ref: cozum.headers?.Referer || `${base}/`,
          ms: 6000,
          ua: cozum.headers?.['User-Agent'] || OKHTTP_UA,
          basliklar: { Accept: '*/*' },
        }) || m3u8Metin;
      }
      if (/#EXTM3U/.test(m3u8Metin)) dogrulandi = true;
      else return null; // ölü/geçersiz HLS akışını ele
    } else {
      dogrulandi = true;
    }

    const kalite = m3u8KaliteAl(m3u8Metin);
    const dil = dilHesapla({ scxAd: aday.ad, tarz: film.tarz, m3u8: m3u8Metin, subtitles: cozum.subtitles });
    return {
      url: cozum.url,
      format: cozum.format || 'm3u8',
      kalite,
      headers: cozum.headers,
      subtitles: cozum.subtitles || [],
      dogrulandi,
      dil,
      oncelik: oncelik(aday.url),
    };
  }));

  const sonuc = [];
  const gorulen = new Set();
  for (const c of cozulmusler.filter(Boolean).sort((a, b) => a.oncelik - b.oncelik)) {
    if (gorulen.has(c.url)) continue;
    gorulen.add(c.url);
    const isHls = c.format === 'm3u8';
    sonuc.push({
      name: AD,
      title: `${AD} Sunucu ${sonuc.length + 1} · ${c.dil.etiket}`,
      url: c.url,
      quality: c.kalite,
      format: c.format,
      isHls,
      isDirectVideo: true,
      oncedenDogrulandi: c.dogrulandi,
      diller: c.dil.diller,
      trSes: c.dil.trSes,
      trAltyazi: c.dil.trAltyazi,
      dilDurumu: c.dil.dilDurumu,
      headers: c.headers,
      ...(c.subtitles.length ? { subtitles: c.subtitles } : {}),
    });
  }
  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
