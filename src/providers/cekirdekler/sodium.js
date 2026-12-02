/* ==========================================================================
   CinePulse — "Sodium" çekirdeği (birinci taraf, bağımlılıksız) — YALNIZ DİZİ
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca canlı doğrulanmış doğrudan akış (.m3u8 / .mp4)
   üretir; gömülü oynatıcı veya iframe ASLA döndürmez.
     • Arama: POST {kok}/wp/wp-admin/admin-ajax.php (action=dp_live_search)
       → JSON { success, data: { series: [{ id, title, url }] } }
       (yedek: GET {kok}/?s=<metin> ve deterministik slug).
     • Dizi sayfası: yapım yılı doğrulaması + {S}-sezon-{E}-bolum bağlantısı.
     • Bölüm sayfası: `#episode-player-container[data-post-id]` →
       GET {kok}/wp/wp-admin/admin-ajax.php?action=get_episode_player&post_id=...
       → gömülü oynatıcı adresi alınır.
     • Oynatıcı çözümü: saf JS Dean Edwards packer çözücü + `sifreCoz` /
       `rplayerPaketiCoz` → doğrudan HLS (.m3u8) / MP4 + varsa VTT altyazılar.
     • Canlı doğrulama: HLS manifest (#EXTM3U) veya MP4 Range yoklanır;
       `#EXT-X-MEDIA:TYPE=AUDIO` + sayfa dil etiketiyle Dublaj/Altyazı belirlenir.
   ========================================================================== */

import {
  metinAl,
  jsonAl,
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugla,
  slugPuani,
  yilUyar,
  m3u8eCevir,
  kaliteEtiket,
  ilki,
  rplayerPaketiCoz,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';
import { sifreCoz } from '../kodCozler.js';
import {
  resolvePageInNativeWebView,
  hasNativeWebViewResolver,
} from '../../services/platform/androidWebViewResolver.js';

const AD = 'Sodium';
const VARSAYILAN_KOK = 'https://dizipod.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const norm = (s) => sadeles(String(s || ''))
  .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
  .replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&quot;/g, '"')
  .replace(/[^a-z0-9 ]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const kacisCoz = (s) => String(s || '')
  .replace(/\\u0026/gi, '&')
  .replace(/\\u002f/gi, '/')
  .replace(/\\\//g, '/')
  .replace(/&amp;/g, '&');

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
  const kucuk = s.slice(0, 6000).toLowerCase();
  if (/^\s*[[{]/.test(kucuk) || kucuk.startsWith('#extm3u')) return false;
  if (/^\s*(access denied|404 not found)\s*$/i.test(kucuk)) return true;
  return [
    'just a moment', 'attention required', 'checking your browser',
    'enable javascript and cookies', 'verifying you are human',
    'cf-chl', 'cf_chl_', 'you have been blocked', 'ddos-guard',
    'error 1020', 'error 1015', 'too many requests',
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

async function sayfaAc(adres, { ref = '', ms = 9000 } = {}) {
  let govde = await metinAl(adres, {
    ref: ref || undefined,
    ms,
    basliklar: { 'User-Agent': UA },
  });
  if (engelMi(govde) && !hasNativeWebViewResolver()) {
    const curlGovde = await nodeCurlAl(adres, { ref, ms, ua: UA });
    if (!engelMi(curlGovde)) govde = curlGovde;
  }
  if (!engelMi(govde)) return govde;
  if (!hasNativeWebViewResolver()) return '';
  try {
    const cozum = await resolvePageInNativeWebView(adres, { timeoutMs: 20000, media: false, referer: ref });
    if (!cozum?.ok) return '';
    const ham = String(cozum.html || cozum.text || '');
    return engelMi(ham) ? '' : ham;
  } catch (_) {
    return '';
  }
}

/* ── Saf JS Dean Edwards (p,a,c,k,e,d) paket çözücü (taban 10/36/62 uyumlu) ─ */

function paketAcSaf(metin) {
  const s = String(metin || '');
  const bas = s.indexOf('eval(function(p,a,c,k,e,d)');
  if (bas === -1) return '';
  const bit = s.indexOf(".split('|')", bas) !== -1
    ? s.indexOf(".split('|')", bas)
    : s.indexOf('.split("|")', bas);
  if (bit === -1) return '';
  const blok = s.slice(bas, bit + 40);
  const m = blok.match(/\}\(\s*'((?:\\.|[^'\\])*)'\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*'((?:\\.|[^'\\])*)'\.split\('\|'\)/)
    || blok.match(/\}\(\s*"((?:\\.|[^"\\])*)"\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*"((?:\\.|[^"\\])*)"\.split\("\|"\)/);
  if (!m) return '';

  let p = m[1]
    .replace(/\\'/g, "'")
    .replace(/\\"/g, '"')
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\\\/g, '\\');
  const a = parseInt(m[2], 10);
  let c = parseInt(m[3], 10);
  const k = m[4].split('|');

  const kod = (n) => (a <= 10
    ? String(n)
    : (n < a ? '' : kod(Math.floor(n / a))) + ((n %= a) > 35 ? String.fromCharCode(n + 29) : n.toString(36)));

  while (c--) {
    if (k[c]) {
      p = p.replace(new RegExp(`\\b${kod(c)}\\b`, 'g'), () => k[c]);
    }
  }
  return p;
}

/* ── Canlı yayın doğrulama ve dil çıkarımı ─────────────────────────────── */

async function hlsDogrula(url, referer) {
  let pl = await metinAl(url, {
    ms: 8000,
    basliklar: { 'User-Agent': UA, Accept: '*/*', Referer: referer },
  });
  if (!/#EXTM3U/.test(String(pl).slice(0, 300))) {
    pl = await nodeCurlAl(url, {
      ref: referer,
      ms: 8000,
      ua: UA,
      basliklar: { Accept: '*/*' },
    });
  }
  if (!/#EXTM3U/.test(String(pl).slice(0, 300))) return null;
  const kalite = kaliteEtiket(pl) || '720p';
  const sesSatirlari = String(pl).match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
  const diller = sesSatirlari
    .map((s) => (s.match(/NAME="([^"]+)"/i) || s.match(/LANGUAGE="([^"]+)"/i) || [])[1])
    .filter(Boolean);
  const trSes = sesSatirlari.some(
    (s) => /LANGUAGE="?(?:tr|tur)"?/i.test(s) || /NAME="[^"]*(?:turk|dublaj|türk|turkish)[^"]*"/i.test(s),
  );
  return { kalite, diller: [...new Set(diller)], trSes, sesSayisi: sesSatirlari.length };
}

async function mp4Dogrula(url, referer) {
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': UA, Referer: referer, Range: 'bytes=0-1023' },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(7000) : undefined,
    });
    if (!r.ok) return false;
    const ct = String(r.headers.get('content-type') || '').toLowerCase();
    return !ct.includes('text/html') && !ct.includes('text/plain') && !ct.includes('application/json');
  } catch (_) {
    return false;
  }
}

function dilSiniflandir(hlsBilgi, altVar, sayfaMetni) {
  const baslik = sadeles(sayfaMetni || '');
  const sayfaDublaj = /t[uü]rk[cç]e\s*dublaj/i.test(baslik);
  const sayfaAltyazi = /t[uü]rk[cç]e\s*altyaz/i.test(baslik);
  const trSes = Boolean(hlsBilgi?.trSes || (hlsBilgi?.sesSayisi === 0 && sayfaDublaj && !sayfaAltyazi));
  const trAltyazi = Boolean(altVar || sayfaAltyazi);
  const ciftSes = (hlsBilgi?.sesSayisi || 0) > 1;

  const diller = [...(hlsBilgi?.diller || [])];
  if (!diller.length) {
    if (trSes) diller.push('tr');
    if (trAltyazi) diller.push('altyazi');
    if (!diller.length) diller.push('orijinal');
  }

  const dilDurumu = trSes ? 'dublaj' : trAltyazi ? 'altyazi' : 'orijinal';

  let dilEtiketi = 'Orijinal';
  if (trSes && ciftSes && trAltyazi) dilEtiketi = 'Çift Ses (Dublaj + Altyazı)';
  else if (trSes && ciftSes) dilEtiketi = 'Çift Ses (Türkçe Dublaj)';
  else if (trSes && trAltyazi) dilEtiketi = 'Türkçe Dublaj + Altyazı';
  else if (trSes) dilEtiketi = 'Türkçe Dublaj';
  else if (trAltyazi) dilEtiketi = 'Türkçe Altyazı';

  return { dilDurumu, trSes, trAltyazi, diller, dilEtiketi };
}

/* ── Dizi arama (AJAX live search + ?s= yedeği) ────────────────────────── */

async function diziBul(adaylar, kok) {
  const normAdaylar = [...new Set(adaylar.map(norm).filter((t) => t.length >= 2))];
  const adayMap = new Map();

  const puanlaEkle = (url, title) => {
    const u = kacisCoz(url).trim();
    const b = String(title || '').trim();
    if (!u || !b || !/\/(?:dizi|diziler)\//i.test(u)) return;
    const nb = norm(b);
    const sp = slugPuani(b, adaylar);
    const tam = normAdaylar.includes(nb);
    const puan = tam ? 10 : sp === 3 ? 9 : sp === 2 ? 6 : sp === 1 ? 3 : 0;
    if (puan === 0) return;
    const onceki = adayMap.get(u);
    if (!onceki || puan > onceki.puan) adayMap.set(u, { url: u, puan });
  };

  for (const soru of adaylar.slice(0, 3)) {
    try {
      const r = await fetch(`${kok}/wp/wp-admin/admin-ajax.php`, {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Referer: `${kok}/`,
        },
        body: new URLSearchParams({ action: 'dp_live_search', q: soru }).toString(),
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(7000) : undefined,
      });
      if (r.ok) {
        const j = await r.json().catch(() => null);
        const liste = Array.isArray(j?.data?.series) ? j.data.series : [];
        for (const item of liste) puanlaEkle(item?.url, item?.title);
      }
    } catch (_) {}

    const maxP = Math.max(0, ...[...adayMap.values()].map((x) => x.puan));
    if (maxP >= 10) break;
  }

  // Yedek: WordPress ?s= araması
  if (!adayMap.size) {
    const html = await sayfaAc(`${kok}/?s=${encodeURIComponent(adaylar[0])}`, { ref: `${kok}/`, ms: 8000 });
    for (const m of String(html).matchAll(/<a[^>]*href=["'](https?:\/\/[^"']*\/(?:dizi|diziler)\/[a-z0-9-]+\/?)["'][^>]*>([\s\S]{0,250}?)<\/a>/gi)) {
      const baslik = m[2].replace(/<[^>]+>/g, ' ').trim();
      if (baslik) puanlaEkle(m[1], baslik);
    }
  }

  const sirali = [...adayMap.values()]
    .filter((x) => x.puan >= 4)
    .sort((a, b) => b.puan - a.puan)
    .map((x) => x.url);

  if (sirali.length) return sirali.slice(0, 3);

  const ilkAday = String(adaylar[0] || '').trim();
  const yedek = /^\d+$/.test(ilkAday) ? '' : slugla(ilkAday);
  return yedek ? [`${kok}/dizi/${yedek}/`, `${kok}/diziler/${yedek}/`] : [];
}

/* ── Gömülü oynatıcı HTML'inden doğrulanmış yayın çıkarma ──────────────── */

async function oynaticiCoz(iframeUrl, sayfaRef, dilBaglami) {
  const hamIframe = kacisCoz(iframeUrl).trim();
  const tamIframe = hamIframe.startsWith('//') ? `https:${hamIframe}` : hamIframe;
  if (!/^https?:\/\//i.test(tamIframe)) return null;

  let origin = 'https://player.dizipod.com';
  try { origin = new URL(tamIframe).origin; } catch (_) {}

  const pHtml = await sayfaAc(tamIframe, { ref: sayfaRef, ms: 9000 });
  if (!pHtml) return null;

  const acilmis = paketAcSaf(pHtml) || '';
  const adayMetin = acilmis ? `${acilmis}\n${pHtml}` : pHtml;
  const temiz = kacisCoz(adayMetin);

  let akisUrl = sifreCoz(adayMetin)
    || rplayerPaketiCoz(adayMetin, tamIframe)
    || ilki(temiz, /sources\s*:\s*\[\s*\{\s*["']?file["']?\s*:\s*["'](https?:\/\/[^"']+)["']/i)
    || ilki(temiz, /["']?file["']?\s*:\s*["'](https?:\/\/[^"']+\.(?:m3u8|mp4)[^"']*)["']/i)
    || (temiz.match(/https?:\/\/[^"'\s<>\\]+\.(?:m3u8|mp4)[^"'\s<>\\]*/i)?.[0] || '');

  if (!akisUrl) return null;
  akisUrl = m3u8eCevir(akisUrl);
  const mp4Mu = /\.mp4(\?|$)/i.test(akisUrl);

  // Varsa harici altyazılar
  const subtitles = [];
  const tracksHam = ilki(temiz, /tracks\s*:\s*(\[[\s\S]*?\])/i);
  if (tracksHam) {
    try {
      const tracks = JSON.parse(tracksHam.replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":'));
      for (const t of Array.isArray(tracks) ? tracks : []) {
        const u = kacisCoz(t?.file || t?.src || '').trim();
        if (!u || !/^https?:\/\//i.test(u)) continue;
        const lang = String(t?.language || t?.lang || 'tr').toLowerCase();
        const label = String(t?.label || 'Türkçe Altyazı').trim();
        subtitles.push({
          id: `sub_${lang}_${subtitles.length}`,
          label,
          lang,
          language: lang,
          title: label,
          name: label,
          url: u,
        });
      }
    } catch (_) {}
  }

  const altVar = subtitles.some((s) => s.lang.startsWith('tr') || /türk|turk|turkish/i.test(s.label));
  const ref = `${origin}/`;

  if (mp4Mu) {
    if (!(await mp4Dogrula(akisUrl, ref))) return null;
    const dil = dilSiniflandir(null, altVar, dilBaglami);
    return {
      url: akisUrl,
      format: 'mp4',
      kalite: ilki(temiz, /"label"\s*:\s*"(\d{3,4}p)"/i) || '720p',
      headers: { Referer: ref, Origin: origin, 'User-Agent': UA, Accept: '*/*' },
      subtitles,
      ...dil,
    };
  }

  const hlsBilgi = await hlsDogrula(akisUrl, ref);
  if (!hlsBilgi) return null;
  const etiketKalite = ilki(temiz, /"label"\s*:\s*"(\d{3,4}p)"/i);
  const kalite = hlsBilgi.kalite && hlsBilgi.kalite !== '720p' ? hlsBilgi.kalite : (etiketKalite || hlsBilgi.kalite || '720p');
  const dil = dilSiniflandir(hlsBilgi, altVar, dilBaglami);
  return {
    url: akisUrl,
    format: 'm3u8',
    kalite,
    headers: { Referer: ref, Origin: origin, 'User-Agent': UA, Accept: '*/*' },
    subtitles,
    ...dil,
  };
}

/* ── Ana giriş noktası ──────────────────────────────────────────────────── */

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1) {
  if (tur === 'movie') return [];

  const bilgi = await tmdbBilgi(kimlik, 'tv');
  const adaylar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '').trim()];
  if (!adaylar.length) return [];

  const kok = kokAl();
  const sNo = +sezon || 1;
  const bNo = +bolum || 1;
  const hedefYil = bilgi?.yil || null;

  const diziSayfalari = await diziBul(adaylar, kok);
  if (!diziSayfalari.length) return [];

  const sonuc = [];
  const gorulenUrl = new Set();

  for (const diziUrl of diziSayfalari) {
    const diziHtml = await sayfaAc(diziUrl, { ref: `${kok}/`, ms: 9000 });
    if (!diziHtml) continue;

    // Yıl doğrulaması (aynı isimli farklı yıl dizilerini ele)
    const sayfaYil = parseInt(
      ilki(diziHtml, /Yap[ıi]m\s*Y[ıi]l[ıi]<\/td>\s*<td>[\s\S]{0,120}?\b((?:19|20)\d{2})\b/i)
      || ilki(diziHtml, /"datePublished"\s*:\s*"((?:19|20)\d{2})-/i),
      10,
    ) || null;
    if (hedefYil && sayfaYil && !yilUyar(sayfaYil, hedefYil)) continue;

    const diziBaslik = ilki(diziHtml, /<title>([^<]+)<\/title>/i);
    const bolumKalip = new RegExp(`href=["']([^"']*?-${sNo}-sezon-${bNo}-bolum/?)["']`, 'i');
    let bolumUrl = ilki(diziHtml, bolumKalip);
    if (!bolumUrl) {
      const sezonLinkKalip = new RegExp(`href=["']([^"']*?-${sNo}-sezon/?)["']`, 'i');
      const sezonLink = ilki(diziHtml, sezonLinkKalip);
      if (sezonLink) {
        const tamSezon = sezonLink.startsWith('http') ? sezonLink : `${kok}${sezonLink.startsWith('/') ? '' : '/'}${sezonLink}`;
        const sezonHtml = await sayfaAc(tamSezon, { ref: diziUrl, ms: 8000 });
        if (sezonHtml) bolumUrl = ilki(sezonHtml, bolumKalip);
      }
    }
    if (!bolumUrl) {
      const diziSlug = ilki(diziUrl, /\/(?:dizi|diziler)\/([^/]+)/i);
      if (diziSlug) bolumUrl = `${kok}/${diziSlug}-${sNo}-sezon-${bNo}-bolum/`;
    }
    if (!bolumUrl) continue;

    const bolumHtml = await sayfaAc(bolumUrl, { ref: diziUrl, ms: 9000 });
    if (!bolumHtml) continue;

    const bolumBaslik = ilki(bolumHtml, /<title>([^<]+)<\/title>/i);
    const postId = ilki(bolumHtml, /id=["']episode-player-container["'][^>]*data-post-id=["'](\d+)["']/i)
      || ilki(bolumHtml, /data-post-id=["'](\d+)["']/i);
    if (!postId) continue;

    const ajaxVeri = await jsonAl(
      `${kok}/wp/wp-admin/admin-ajax.php?action=get_episode_player&post_id=${encodeURIComponent(postId)}`,
      { ref: bolumUrl, ms: 8000, basliklar: { 'User-Agent': UA } },
    );
    const playerHtml = String(ajaxVeri?.data || '');
    const iframeler = [...new Set([...playerHtml.matchAll(/<iframe\b[^>]*src=["']([^"']+)["']/gi)].map((m) => m[1]))];
    if (!iframeler.length) continue;

    const cozumler = await Promise.all(
      iframeler.slice(0, 4).map((ifr) => oynaticiCoz(ifr, `${kok}/`, `${diziBaslik} ${bolumBaslik}`).catch(() => null)),
    );

    for (const c of cozumler) {
      if (!c?.url || gorulenUrl.has(c.url)) continue;
      gorulenUrl.add(c.url);
      const format = c.format || 'm3u8';
      const kalite = c.kalite || '720p';
      sonuc.push({
        name: AD,
        title: `${AD} Sunucu ${sonuc.length + 1} · ${kalite} · ${c.dilEtiketi}`,
        url: c.url,
        quality: kalite,
        format,
        isHls: format === 'm3u8',
        isDirectVideo: true,
        oncedenDogrulandi: true,
        diller: c.diller,
        trSes: c.trSes,
        trAltyazi: c.trAltyazi,
        dilDurumu: c.dilDurumu,
        headers: c.headers,
        ...(c.subtitles?.length ? { subtitles: c.subtitles } : {}),
      });
    }

    if (sonuc.length) break;
  }

  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
