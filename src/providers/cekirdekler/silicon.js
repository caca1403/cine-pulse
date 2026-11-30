/* ==========================================================================
   CinePulse — "Silicon" çekirdeği (birinci taraf, bağımlılıksız) — film + TV
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca canlı doğrulanmış (#EXTM3U) doğrudan HLS akışı
   üretir; gömülü oynatıcı veya iframe ASLA döndürmez.

   Akış:
     • Arama: GET {kok}/ajax/autocomplete/?s=<metin>&lang=tr (JSON)
              ve yedek GET {kok}/?s=<metin> (HTML kartlar).
              IMDb kimliği (tt...) veya başlık + yıl puanlaması ile eşler.
     • Dizi bölümü: /dizi/<slug>/ sayfasından /bolum/... bağlantısı
              (yedek: {kok}/bolum/<slug>-<S>-sezon-<E>-bolum/).
     • Oynatıcı verisi: sayfadan `data-post` + `_hdfNonce_` + `_hdfLang_`
              okunur; POST {kok}/ajax/videosrc/?id=<id>&lang=<lang>&mr=<0|1>
              → doğrudan master `.m3u8` + harici `.vtt` altyazı rayları.
     • Canlı doğrulama: master HLS manifesti (#EXTM3U) okunur; çoklu ses
              rayları (`#EXT-X-MEDIA:TYPE=AUDIO`) ve VTT altyazılar işlenir.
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
  kaliteEtiket,
  ilki,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';
import {
  resolvePageInNativeWebView,
  hasNativeWebViewResolver,
} from '../../services/platform/androidWebViewResolver.js';

const AD = 'Silicon';
const VARSAYILAN_KOK = 'https://www.hdfilmizle.best';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const YAYIN_UA = 'okhttp/4.9.2';

function htmlEntityCoz(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
    .replace(/&(ccedil|ouml|uuml|scedil|gbreve|Ouml|Uuml|Ccedil|Scedil|Gbreve|amp|quot|nbsp|#0?39|apos|lt|gt);?/g, (_, e) => ({
      ccedil: 'ç', ouml: 'ö', uuml: 'ü', scedil: 'ş', gbreve: 'ğ',
      Ouml: 'Ö', Uuml: 'Ü', Ccedil: 'Ç', Scedil: 'Ş', Gbreve: 'Ğ',
      amp: '&', quot: '"', nbsp: ' ', '#039': "'", '#39': "'", apos: "'", lt: '<', gt: '>',
    })[e] || '');
}

const norm = (s) => sadeles(htmlEntityCoz(String(s || '')))
  .replace(/[^a-z0-9 ]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const slugMetni = (url) => {
  const parca = String(url || '').replace(/\/+$/, '').split('/').pop() || '';
  return norm(parca.replace(/-(?:19|20)\d{2}$/, '').replace(/-/g, ' '));
};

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
  return [
    'just a moment',
    'attention required',
    'checking your browser',
    'enable javascript and cookies',
    'verifying you are human',
    'cf-chl',
    'cf_chl_',
    'you have been blocked',
    'ddos-guard',
    'error 1020',
    'error 1015',
    'too many requests',
  ].some((i) => kucuk.includes(i));
}

async function sayfaAc(adres, { ref = '', ms = 9000, json = false } = {}) {
  const govde = await metinAl(adres, {
    ref: ref || undefined,
    ms,
    basliklar: {
      'User-Agent': UA,
      Accept: json ? 'application/json, text/plain, */*' : 'text/html,application/xhtml+xml,*/*',
      ...(json ? { 'X-Requested-With': 'XMLHttpRequest' } : {}),
    },
  });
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

/* Autocomplete JSON kayitlar HTML'inden ve ?s= arama HTML'inden aday kartlar çıkarır. */
function aramaKartlariAyristir(html, tur) {
  const hedefSegment = tur === 'tv' ? '/dizi/' : '/film/';
  const kartlar = new Map();

  const ekle = (url, baslik, yil) => {
    const tamUrl = String(url || '').trim().replace(/\\\//g, '/');
    if (!tamUrl.includes(hedefSegment)) return;
    const temizUrl = tamUrl.endsWith('/') ? tamUrl : `${tamUrl}/`;
    const mevcut = kartlar.get(temizUrl);
    const y = parseInt(String(yil || ''), 10) || null;
    const ad = htmlEntityCoz(String(baslik || '').replace(/<[^>]+>/g, ' ').trim());
    if (!mevcut) {
      kartlar.set(temizUrl, { url: temizUrl, ad, yil: y });
    } else {
      if (!mevcut.ad && ad) mevcut.ad = ad;
      if (!mevcut.yil && y) mevcut.yil = y;
    }
  };

  // 1) Autocomplete blokları: <a href="...">...<div class="title">...</div>...<span class="meta">1999</span></a>
  for (const m of String(html).matchAll(/<a\b[^>]*href=["'](https?:\/\/[^"']+)["'][^>]*role=["']option["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const blok = m[2];
    const ad = ilki(blok, /<div[^>]*class=["'][^"']*title[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const yil = ilki(blok, /<span[^>]*class=["'][^"']*meta[^"']*["'][^>]*>\s*((?:19|20)\d{2})\s*<\/span>/i);
    ekle(m[1], ad, yil);
  }

  // 2) ?s= arama sonuçları: <a class="item" ... data-title="..." href="...">...<span>1999</span>...</a>
  for (const m of String(html).matchAll(/<a\b([^>]*class=["'][^"']*\bitem\b[^"']*["'][^>]*)>([\s\S]*?)<\/a>/gi)) {
    const nitelik = m[1];
    const blok = m[2];
    const url = ilki(nitelik, /href=["']([^"']+)["']/i);
    const ad = ilki(nitelik, /data-title=["']([^"']+)["']/i)
      || ilki(blok, /<div[^>]*class=["'][^"']*title[^"']*["'][^>]*>([\s\S]*?)<\/div>/i);
    const yil = ilki(blok, /<div[^>]*class=["'][^"']*info[^"']*["'][^>]*>\s*<span>\s*((?:19|20)\d{2})\s*<\/span>/i)
      || ilki(url, /-(19\d{2}|20\d{2})\/?$/);
    ekle(url, ad, yil);
  }

  return [...kartlar.values()];
}

function adayPuanla(kartlar, adaylar, normAdaylar, hedefYil, imdbEslesme) {
  const sirali = [];
  for (const k of kartlar) {
    if (hedefYil && k.yil && Math.abs(k.yil - hedefYil) > 2) continue;

    const adNorm = norm(k.ad);
    const slugNorm = slugMetni(k.url);
    const tamAd = adNorm && normAdaylar.includes(adNorm);
    const tamSlug = slugNorm && normAdaylar.includes(slugNorm);

    const spAd = k.ad ? slugPuani(k.ad, adaylar) : 0;
    const spSlug = slugNorm ? slugPuani(slugNorm, adaylar) : 0;
    const enIyiSp = Math.max(spAd, spSlug);

    let puan = 0;
    if (tamAd || tamSlug) puan = 10;
    else if (enIyiSp === 3) puan = 9;
    else if (enIyiSp === 2) puan = 6;
    else if (enIyiSp === 1) puan = 3;
    else if (imdbEslesme) puan = 8;
    if (puan === 0) continue;

    if (hedefYil && k.yil && yilUyar(k.yil, hedefYil)) puan += 2;
    sirali.push({ url: k.url, puan });
  }
  return sirali
    .filter((x) => x.puan >= 4)
    .sort((a, b) => b.puan - a.puan)
    .map((x) => x.url);
}

async function icerikBul(adaylar, bilgi, kimlik, tur, kok) {
  const normAdaylar = [...new Set(adaylar.map(norm).filter((s) => s.length >= 2))];
  const hedefYil = bilgi?.yil || null;
  const imdbId = bilgi?.imdbId || (/^tt\d{5,10}$/i.test(String(kimlik || '')) ? String(kimlik).trim() : '');

  const sorgular = [];
  if (imdbId) sorgular.push({ q: imdbId, imdb: true });
  for (const b of adaylar.slice(0, 3)) {
    const pushQ = (q) => {
      const t = String(q || '').trim();
      if (t && !sorgular.some((x) => x.q.toLowerCase() === t.toLowerCase())) {
        sorgular.push({ q: t, imdb: false });
      }
    };
    pushQ(b);
    if (/^the\s+/i.test(b) && b.length > 6) pushQ(b.replace(/^the\s+/i, ''));
  }

  for (const { q, imdb } of sorgular) {
    // Hızlı JSON autocomplete
    const ac = await jsonAl(`${kok}/ajax/autocomplete/?s=${encodeURIComponent(q)}&lang=tr`, {
      ref: `${kok}/`,
      ms: 6000,
      basliklar: { 'User-Agent': UA, 'X-Requested-With': 'XMLHttpRequest' },
    });
    if (ac?.sonuc_kodu === '1' && ac.kayitlar) {
      const kartlar = aramaKartlariAyristir(ac.kayitlar, tur);
      const bulunan = adayPuanla(kartlar, adaylar, normAdaylar, hedefYil, imdb);
      if (bulunan.length) return bulunan.slice(0, 2);
    }

    // Yedek tam HTML arama (?s=)
    const html = await sayfaAc(`${kok}/?s=${encodeURIComponent(q)}`, { ref: `${kok}/`, ms: 8000 });
    if (html) {
      const kartlar = aramaKartlariAyristir(html, tur);
      const bulunan = adayPuanla(kartlar, adaylar, normAdaylar, hedefYil, imdb);
      if (bulunan.length) return bulunan.slice(0, 2);
    }
  }

  // Son çare: deterministik slug yolu
  const yolTip = tur === 'tv' ? 'dizi' : 'film';
  const yedekler = [];
  for (const b of adaylar.slice(0, 2)) {
    const sl = slugla(b);
    if (sl) yedekler.push(`${kok}/${yolTip}/${sl}/`);
  }
  return [...new Set(yedekler)].slice(0, 2);
}

/* Dizi ana sayfasından hedef sezon/bölüm bağlantısını çıkarır. */
async function bolumSayfasiBul(diziUrl, sNo, bNo, kok) {
  const html = await sayfaAc(diziUrl, { ref: `${kok}/`, ms: 9000 });
  if (html) {
    const kalip = new RegExp(`href=["']([^"']*/bolum/[^"']*-${sNo}-sezon-${bNo}-bolum/?)["']`, 'i');
    const eslesen = ilki(html, kalip);
    if (eslesen) {
      return eslesen.startsWith('http') ? eslesen : `${kok}${eslesen.startsWith('/') ? '' : '/'}${eslesen}`;
    }
  }
  const diziSlug = String(diziUrl).replace(/\/+$/, '').split('/').pop() || '';
  return diziSlug ? `${kok}/bolum/${diziSlug}-${sNo}-sezon-${bNo}-bolum/` : '';
}

/* Harici WebVTT altyazılarını çıkarır (zorunlu/forced olanlar hariç). */
function altyazilariAyikla(tracks) {
  if (!Array.isArray(tracks)) return [];
  const sonuc = [];
  const gorulen = new Set();
  for (const t of tracks) {
    if (!t || t.forced || t.sign || (t.suffix && String(t.suffix) !== '')) continue;
    const url = String(t.src || '').trim().replace(/\\\//g, '/');
    if (!/^https?:\/\//i.test(url) || gorulen.has(url)) continue;
    gorulen.add(url);
    const lang = String(t.srclang || 'tr').toLowerCase();
    const label = String(t.label || (lang.startsWith('tr') ? 'Türkçe' : lang.toUpperCase())).trim();
    sonuc.push({
      id: `sub_${lang}_${sonuc.length}`,
      label,
      lang,
      language: lang,
      title: label,
      name: label,
      url,
    });
  }
  // Türkçe ve İngilizce altyazılar başa gelsin
  sonuc.sort((a, b) => {
    const sira = (l) => (l === 'tr' ? 0 : (l === 'en' ? 1 : 2));
    return sira(a.lang) - sira(b.lang);
  });
  return sonuc;
}

/* Master M3U8 metninden ses raylarını, dilleri ve kaliteyi ayıklar. */
function m3u8AnalizEt(pl, subtitles) {
  const sesSatirlari = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
  const trSes = sesSatirlari.some(
    (s) => /LANGUAGE="?(?:tr|tur)"?/i.test(s) || /NAME="[^"]*(?:türk|turk|dublaj)[^"]*"/i.test(s),
  );
  const trAltyazi = subtitles.some((s) => s.lang === 'tr' || s.lang.startsWith('tr-') || /türk|turk/i.test(s.label));
  const ciftSes = sesSatirlari.length > 1;

  const diller = [];
  for (const s of sesSatirlari) {
    const ad = ilki(s, /NAME="([^"]+)"/i).replace(/\s*\[Original\]\s*$/i, '').trim();
    if (ad && !diller.includes(ad)) diller.push(ad);
  }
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

  let kalite = kaliteEtiket(pl);
  if (!kalite) {
    const bw = Math.max(0, ...[...String(pl).matchAll(/BANDWIDTH=(\d+)/gi)].map((m) => Number(m[1]) || 0));
    kalite = bw >= 4000000 ? '1080p' : bw >= 1800000 ? '1080p' : bw >= 900000 ? '720p' : '1080p';
  }

  return { kalite, trSes, trAltyazi, diller, dilDurumu, dilEtiketi };
}

/* Sayfadan data-post + _hdfNonce_ ile doğrudan HLS akışlarını çözer ve doğrular. */
async function sayfadanAkislariCoz(sayfaUrl, kok) {
  const html = await sayfaAc(sayfaUrl, { ref: `${kok}/`, ms: 9000 });
  if (!html) return [];

  const postId = ilki(html, /class=["'][^"']*hdf-pjs[^"']*["'][^>]*data-post=["'](\d+)["']/i)
    || ilki(html, /data-post=["'](\d+)["']/i)
    || ilki(html, /postid-(\d+)/i);
  if (!postId) return [];

  const nonce = ilki(html, /_hdfNonce_\s*=\s*["']([^"']+)["']/);
  const lang = ilki(html, /_hdfLang_\s*=\s*["']([^"']+)["']/) || 'tr';

  const cozumler = [];
  const gorulen = new Set();

  for (const mr of [0, 1]) {
    const veri = await jsonAl(`${kok}/ajax/videosrc/?id=${encodeURIComponent(postId)}&lang=${encodeURIComponent(lang)}&mr=${mr}`, {
      ref: sayfaUrl,
      ms: 8000,
      govde: '',
      basliklar: {
        'User-Agent': UA,
        Origin: kok,
        ...(nonce ? { 'X-HDF-Nonce': nonce } : {}),
      },
    });
    if (!veri || veri.sonuc !== 'ok' || !veri.src) continue;

    const akisUrl = String(veri.src).trim().replace(/\\\//g, '/');
    if (!/^https?:\/\//i.test(akisUrl) || gorulen.has(akisUrl)) continue;

    const pl = await metinAl(akisUrl, {
      ref: `${kok}/`,
      ms: 7000,
      basliklar: { 'User-Agent': YAYIN_UA, Accept: '*/*', Origin: kok },
    });
    if (!/#EXTM3U/.test(String(pl).slice(0, 300))) continue;

    // Aynı video alt-oynatma listesi kimliğini (p=video) tekrar eklememek için kontrol
    const videoUri = ilki(pl, /#EXT-X-STREAM-INF:[^\n]*\n([^\n]+)/i).trim();
    const imza = videoUri ? videoUri.replace(/&_=\d+/, '').replace(/&mr=\d+/, '') : akisUrl;
    if (mr > 0 && gorulen.has(imza)) continue;
    gorulen.add(akisUrl);
    gorulen.add(imza);

    const subtitles = altyazilariAyikla(veri.tracks);
    const bilgi = m3u8AnalizEt(pl, subtitles);

    cozumler.push({
      url: akisUrl,
      kalite: bilgi.kalite,
      format: 'm3u8',
      trSes: bilgi.trSes,
      trAltyazi: bilgi.trAltyazi,
      dilDurumu: bilgi.dilDurumu,
      diller: bilgi.diller,
      dilEtiketi: bilgi.dilEtiketi,
      subtitles,
    });
  }

  return cozumler;
}

export async function getStreams(kimlik, tur = 'movie', sezon = 1, bolum = 1) {
  const tip = tur === 'tv' ? 'tv' : 'movie';
  const bilgi = await tmdbBilgi(kimlik, tip);
  const adaylar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '').trim()];
  if (!adaylar.length) return [];

  const kok = kokAl();
  const sNo = +sezon || 1;
  const bNo = +bolum || 1;

  const icerikler = await icerikBul(adaylar, bilgi, kimlik, tip, kok);
  if (!icerikler.length) return [];

  const sonuc = [];
  const gorulenUrl = new Set();

  for (const icerik of icerikler) {
    const hedefSayfa = tip === 'tv'
      ? await bolumSayfasiBul(icerik, sNo, bNo, kok)
      : icerik;
    if (!hedefSayfa) continue;

    const akislar = await sayfadanAkislariCoz(hedefSayfa, kok);
    for (const c of akislar) {
      if (!c?.url || gorulenUrl.has(c.url)) continue;
      gorulenUrl.add(c.url);
      sonuc.push({
        name: AD,
        title: `${AD} Sunucu ${sonuc.length + 1} · ${c.kalite} · ${c.dilEtiketi}`,
        url: c.url,
        quality: c.kalite || '1080p',
        format: 'm3u8',
        isHls: true,
        isDirectVideo: true,
        oncedenDogrulandi: true,
        diller: c.diller,
        trSes: c.trSes,
        trAltyazi: c.trAltyazi,
        dilDurumu: c.dilDurumu,
        headers: {
          Referer: `${kok}/`,
          Origin: kok,
          'User-Agent': YAYIN_UA,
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
