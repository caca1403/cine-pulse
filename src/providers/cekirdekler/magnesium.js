/* ==========================================================================
   CinePulse — "Magnesium" çekirdeği (birinci taraf, bağımlılıksız) — YALNIZ TV
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca canlı doğrulanan doğrudan akış (.m3u8 / .mp4)
   üretir; gömülü oynatıcı veya iframe ASLA döndürmez.
     • Arama ucu: POST {kok}/search?qr=<metin> (X-Requested-With: XMLHttpRequest)
       → JSON { success, data } içinden `href="dizi/<slug>"` kartları.
     • Dizi sayfası: `{kok}/dizi/<slug>` → `#sea-{S}` sezon sekmesi altından
       `itemprop="episodeNumber" content="{E}"` bölüm bağlantısı (yoksa slug
       yedekleri).
     • Bölüm sayfası: `<button data-hhs="...">` oynatıcı uçları (veya
       `#tv-spoox[data-spoox]` → POST `/ajax/service` `type=get_stream`).
     • Oynatıcı HTML'i: `sources: [{ file: "..." }]` doğrudan akış adresi
       (streambox `master.txt` uzantısı korunur — `.m3u8` çevirisi 404 verir).
     • Canlı doğrulama: `#EXTM3U` / video akışı Chrome UA + Referer ile yoklanır.
   ========================================================================== */

import {
  metinAl,
  sadeles,
  adayBasliklar,
  tmdbBilgi,
  slugPuani,
  yilUyar,
  kaliteEtiket,
  ilki,
  sayfaKoduCoz,
  rplayerPaketiCoz,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';
import { sifreCoz } from '../kodCozler.js';
import {
  resolvePageInNativeWebView,
  hasNativeWebViewResolver,
} from '../../services/platform/androidWebViewResolver.js';

const AD = 'Magnesium';
const VARSAYILAN_KOK = 'https://tvdiziler.tv';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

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

const baslikTemizle = (s) => entityCoz(String(s || ''))
  .replace(/\s+(?:son\s+b[oö]l[uü]m|full|hd|t[uü]rk[cç]e\s+dublaj|altyaz[ıi]l[ıi]|izle)+\s*$/gi, '')
  .replace(/\s+izle\s*$/i, '')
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

function mutlakUrl(yol, kok) {
  const ham = kacisCoz(yol);
  if (!ham) return '';
  if (/^https?:\/\//i.test(ham)) return ham;
  if (ham.startsWith('//')) return `https:${ham}`;
  return `${kok}${ham.startsWith('/') ? '' : '/'}${ham}`;
}

async function sayfaAc(adres, { ref = '', ms = 9000, json = false, webview = true } = {}) {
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
  if (!webview || !hasNativeWebViewResolver()) return '';

  try {
    const cozum = await resolvePageInNativeWebView(adres, { timeoutMs: 20000, media: false, referer: ref });
    if (!cozum?.ok) return '';
    let ham = /^\s*[[{]/.test(String(cozum.text || '')) ? String(cozum.text) : String(cozum.html || '');
    if (json && !/^\s*[[{]/.test(ham)) {
      const pre = ham.match(/<pre\b[^>]*>([\s\S]*?)<\/pre>/i)?.[1];
      if (pre) ham = entityCoz(pre).replace(/&lt;/g, '<').replace(/&gt;/g, '>');
    }
    return engelMi(ham) ? '' : ham;
  } catch (_) {
    return '';
  }
}

async function postJson(adres, { body = '', ref = '', ms = 6000, deneme = 2 } = {}) {
  for (let i = 0; i < deneme; i++) {
    try {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const t = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
      try {
        const yanit = await fetch(adres, {
          method: 'POST',
          headers: {
            'User-Agent': UA,
            Accept: 'application/json, text/plain, */*',
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'X-Requested-With': 'XMLHttpRequest',
            ...(ref ? { Referer: ref } : {}),
          },
          body,
          signal: ctrl ? ctrl.signal : undefined,
        });
        if (!yanit.ok) {
          if (yanit.status >= 500 && i < deneme - 1) continue;
          return null;
        }
        return await yanit.json();
      } finally {
        if (t) clearTimeout(t);
      }
    } catch (_) {
      if (i === deneme - 1) return null;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  return null;
}

function aramaKartlariAyristir(html, kok) {
  const bolum = String(html || '').match(/<div class="series-list-box">([\s\S]*?)(?:<div class="movie-list-box">|$)/i)?.[1] || String(html || '');
  const kartlar = [];
  const gorulen = new Set();

  for (const m of bolum.matchAll(/<a\b[^>]*href=["']([^"']*dizi\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const href = m[1].trim();
    const url = mutlakUrl(href, kok);
    if (!url || gorulen.has(url) || /\/dizi\/tur\//i.test(url)) continue;
    gorulen.add(url);

    const icerik = m[2];
    const hamBaslik = ilki(icerik, /<h\d[^>]*>([^<]+)<\/h\d>/i)
      || ilki(icerik, /alt=["']([^"']+)["']/i)
      || href.replace(/^.*dizi\//i, '').replace(/-\d+$/, '').replace(/-/g, ' ');
    const temiz = baslikTemizle(hamBaslik);
    if (!temiz) continue;
    kartlar.push({ url, baslik: temiz, hamBaslik: entityCoz(hamBaslik).trim() });
  }
  return kartlar;
}

async function icerikBul(adaylar, kok) {
  const adayMap = new Map();
  const normAdaylar = [...new Set(adaylar.map(norm).filter((t) => t.length >= 2))];

  for (const soru of adaylar.slice(0, 3)) {
    const veri = await postJson(`${kok}/search?qr=${encodeURIComponent(soru)}`, {
      ref: `${kok}/`,
      ms: 6000,
    });
    if (!veri?.success || !veri?.data) continue;

    const kartlar = aramaKartlariAyristir(veri.data, kok);
    for (const k of kartlar) {
      const sp = slugPuani(k.baslik, adaylar);
      const tam = normAdaylar.includes(norm(k.baslik));
      const puan = tam ? 10 : sp === 3 ? 9 : sp === 2 ? 6 : sp === 1 ? 3 : 0;
      if (puan === 0) continue;

      const onceki = adayMap.get(k.url);
      if (!onceki || puan > onceki.puan) {
        adayMap.set(k.url, { url: k.url, puan });
      }
    }

    const enYuksek = Math.max(0, ...[...adayMap.values()].map((x) => x.puan));
    if (enYuksek >= 9) break;
  }

  return [...adayMap.values()]
    .filter((x) => x.puan >= 4)
    .sort((a, b) => b.puan - a.puan)
    .map((x) => x.url)
    .slice(0, 2);
}

function bolumYoluBul(diziHtml, sNo, bNo, kok) {
  const s = String(diziHtml || '');
  const sezonBlokRe = new RegExp(`<div[^>]*id=["']sea-${sNo}["'][^>]*>([\\s\\S]*?)(?=<div[^>]*id=["']sea-\\d+["']|<\\/div>\\s*<\\/div>\\s*<\\/div>\\s*<div class=["']series-profile-|$)`, 'i');
  const sezonBlok = s.match(sezonBlokRe)?.[1] || '';

  if (sezonBlok) {
    for (const li of sezonBlok.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)) {
      const satir = li[1];
      const epNo = satir.match(/itemprop=["']episodeNumber["'][^>]*content=["'](\d+)["']/i)?.[1]
        || satir.match(/<data[^>]*>\s*(\d+)\s*<\/data>/i)?.[1];
      if (Number(epNo) === bNo) {
        const href = satir.match(/href=["']([^"']+)["']/i)?.[1];
        if (href && !/^javascript/i.test(href)) return mutlakUrl(href, kok);
      }
    }
  }

  const kalip1 = new RegExp(`href=["']([^"']*-${sNo}-sezon-${bNo}-bolum[^"']*)["']`, 'i');
  const m1 = s.match(kalip1)?.[1];
  if (m1) return mutlakUrl(m1, kok);

  if (sNo === 1) {
    const kalip2 = new RegExp(`href=["']([^"']*-${bNo}-bolum[^"']*)["']`, 'i');
    const m2 = s.match(kalip2)?.[1];
    if (m2) return mutlakUrl(m2, kok);
  }
  return '';
}

function kapatGitCoz(url, kok) {
  const s = String(url || '');
  if (!/\/vid\/kapat\//i.test(s)) return s;
  try {
    const u = new URL(s, kok);
    const git = u.searchParams.get('git') || '';
    if (!git) return s;
    const parcalar = git.split(',').map((p) => p.trim()).filter(Boolean);
    const gercek = parcalar.find((p) => !/^(?:https?:)?\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\b/i.test(p))
      || parcalar[parcalar.length - 1];
    return gercek ? mutlakUrl(gercek, kok) : s;
  } catch (_) {
    return s;
  }
}

async function oynaticiAdaylari(epHtml, epUrl, kok) {
  const adaylar = [];
  const gorulen = new Set();

  const tabEtiketleri = new Map();
  for (const m of String(epHtml || '').matchAll(/<li[^>]*data-number=["']([^"']+)["'][^>]*>([\s\S]*?)<\/li>/gi)) {
    const etiket = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (etiket) tabEtiketleri.set(m[1], etiket);
  }

  for (const m of String(epHtml || '').matchAll(/<button\b([^>]*)>([\s\S]{0,120}?)<\/button>/gi)) {
    const attr = m[1];
    const hhs = ilki(attr, /data-hhs=["']([^"']+)["']/i);
    if (!hhs) continue;
    const rawUrl = mutlakUrl(hhs, kok);
    const url = kapatGitCoz(rawUrl, kok);
    if (!url || gorulen.has(url)) continue;
    gorulen.add(url);
    const baslik = ilki(attr, /title=["']([^"']+)["']/i) || m[2].replace(/<[^>]+>/g, ' ').trim();
    adaylar.push({ url, etiket: baslik });
  }

  if (!adaylar.length) {
    const vid = ilki(epHtml, /data-spoox=["']([^"']+)["']/i);
    const room = ilki(epHtml, /data-room=["']([^"']+)["']/i) || '';
    const egId = ilki(epHtml, /class=["'][^"']*tab-active[^"']*["'][^>]*data-eg=["']([^"']+)["']/i) || '';
    if (vid) {
      const veri = await postJson(`${kok}/ajax/service`, {
        ref: epUrl,
        ms: 7000,
        body: new URLSearchParams({ vid, eg_id: egId, room, type: 'get_stream' }).toString(),
      });
      if (veri?.success && veri?.uri) {
        const url = kapatGitCoz(mutlakUrl(veri.uri, kok), kok);
        if (url && !gorulen.has(url)) adaylar.push({ url, etiket: 'Tek Part' });
      }
    }
  }

  return adaylar.slice(0, 5);
}

function tracksTopla(html, kok) {
  const subs = [];
  const gorulen = new Set();
  const ekle = (u, etiket) => {
    const subUrl = mutlakUrl(u, kok);
    if (!subUrl || !/\.vtt(\?|$)/i.test(subUrl) || /thumbs\.vtt/i.test(subUrl) || gorulen.has(subUrl)) return;
    gorulen.add(subUrl);
    const low = sadeles(`${etiket} ${subUrl}`);
    const trMi = low.includes('turk') || low.includes('tr');
    const lang = trMi ? 'tr' : low.includes('eng') || low.includes('en') ? 'en' : 'tr';
    const label = String(etiket || (lang === 'tr' ? 'Türkçe Altyazı' : 'Altyazı')).trim();
    subs.push({
      id: `sub_${lang}_${subs.length}`,
      label,
      name: label,
      lang,
      language: lang,
      title: label,
      url: subUrl,
      src: subUrl,
    });
  };

  const tracksM = String(html || '').match(/tracks\s*:\s*(\[[\s\S]*?\])/i);
  if (tracksM) {
    for (const tm of tracksM[1].matchAll(/(?:file|src)\s*:\s*["']([^"']+\.vtt[^"']*)["'](?:[\s\S]{0,120}?label\s*:\s*["']([^"']*)["'])?/gi)) {
      ekle(tm[1], tm[2] || 'Türkçe Altyazı');
    }
  }
  return subs;
}

async function akisDogrula(akisUrl, ref, mp4Ipucu = false) {
  const mp4Mu = mp4Ipucu
    || /\.mp4(\?|$)/i.test(akisUrl)
    || /[?&]mime=video\/mp4/i.test(akisUrl)
    || /googlevideo\.com\/videoplayback/i.test(akisUrl);
  if (!mp4Mu) {
    const pl = await metinAl(akisUrl, {
      ref,
      ms: 8000,
      basliklar: { 'User-Agent': UA, Accept: '*/*' },
    });
    if (!/#EXTM3U/.test(String(pl).slice(0, 300))) return null;
    return { mp4Mu: false, pl };
  }
  try {
    const r = await fetch(akisUrl, {
      method: 'HEAD',
      headers: { 'User-Agent': UA, Referer: ref, Accept: '*/*' },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(7000) : undefined,
    });
    if (r.ok || r.status === 206) return { mp4Mu: true, pl: '' };
  } catch (_) {}
  try {
    const r2 = await fetch(akisUrl, {
      headers: { 'User-Agent': UA, Referer: ref, Range: 'bytes=0-15', Accept: '*/*' },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(7000) : undefined,
    });
    if (r2.ok || r2.status === 206) return { mp4Mu: true, pl: '' };
  } catch (_) {}
  return null;
}

async function oynaticiCoz(aday, epUrl, epHtml, ulke, kok) {
  const hedefUrl = kapatGitCoz(aday.url, kok);
  const ham = await sayfaAc(hedefUrl, { ref: epUrl, ms: 9000 });
  if (!ham) return null;

  // Harici YouTube vb. doğrudan akış üretmeyen gömülüleri ele
  if (/youtube\.com\/embed\//i.test(ham)) return null;

  let akisUrl = kacisCoz(
    ilki(ham, /sources\s*:\s*\[\s*\{\s*file\s*:\s*["']([^"']+)["']/i)
    || ilki(ham, /\bfile\s*:\s*["'](https?:\/\/[^"']+(?:\.m3u8|\.mp4|\/master\.txt|videoplayback)[^"']*)["']/i)
    || ilki(ham, /<source[^>]+src=["']([^"']+)["']/i)
  );
  if (!akisUrl) akisUrl = sifreCoz(ham) || rplayerPaketiCoz(ham, hedefUrl) || sayfaKoduCoz(ham, { kok: hedefUrl }) || '';
  if (!akisUrl) return null;

  akisUrl = mutlakUrl(akisUrl, kok);
  if (!/^https?:\/\//i.test(akisUrl)) return null;

  // streambox.xyz master.txt URL'si master.m3u8'e çevrilince 404 veriyor; olduğu gibi doğrula.
  let origin = kok;
  try { origin = new URL(hedefUrl).origin; } catch (_) {}
  const referer = `${kok}/`;
  const mp4Ipucu = /sources\s*:\s*\[\s*\{\s*file\s*:[^}]+type\s*:\s*["']mp4["']/i.test(ham);

  const dogrulanan = await akisDogrula(akisUrl, referer, mp4Ipucu);
  if (!dogrulanan) return null;

  const hamEtiket = ilki(ham, /sources\s*:\s*\[\s*\{[^}]*label\s*:\s*["'](\d{3,4}p|4k)["']/i);
  const kalite = dogrulanan.mp4Mu ? (hamEtiket || '1080p') : (kaliteEtiket(dogrulanan.pl) || hamEtiket || '1080p');
  const subtitles = tracksTopla(ham, origin);

  const seslerM3u8 = String(dogrulanan.pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
  const trSesM3u8 = seslerM3u8.some(
    (s) => /LANGUAGE="?(?:tr|tur)"?/i.test(s) || /NAME="[^"]*(?:turk|dublaj|türk)[^"]*"/i.test(s),
  );

  const baglam = sadeles(`${aday.etiket} ${ilki(epHtml, /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i)} ${ilki(epHtml, /<title>([^<]+)<\/title>/i)}`);
  const yerliMi = String(ulke || '').trim().toUpperCase() === 'TR';
  const dublajBelirtisi = /dublaj/.test(baglam);
  const altyaziBelirtisi = /altyaz/.test(baglam) || subtitles.some((s) => s.lang === 'tr');

  const trSes = yerliMi || dublajBelirtisi || trSesM3u8 || (!altyaziBelirtisi);
  const trAltyazi = altyaziBelirtisi;
  const dilDurumu = trSes ? 'dublaj' : trAltyazi ? 'altyazi' : 'orijinal';
  const diller = [];
  if (trSes) diller.push('tr');
  if (trAltyazi) diller.push('altyazi');
  if (!diller.length) diller.push('orijinal');

  const dilEtiketi = trSes && trAltyazi
    ? 'Türkçe Dublaj + Altyazı'
    : trSes
      ? (yerliMi ? 'Türkçe' : 'Türkçe Dublaj')
      : trAltyazi
        ? 'Türkçe Altyazı'
        : 'Orijinal';

  return {
    url: akisUrl,
    origin,
    referer,
    kalite,
    format: dogrulanan.mp4Mu ? 'mp4' : 'm3u8',
    trSes,
    trAltyazi,
    dilDurumu,
    diller,
    dilEtiketi,
    subtitles,
  };
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1) {
  if (tur === 'movie') return [];

  const bilgi = await tmdbBilgi(kimlik, 'tv');
  const adaylar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '').trim()];
  if (!adaylar.length) return [];

  const kok = kokAl();
  const sNo = Math.max(1, parseInt(sezon, 10) || 1);
  const bNo = Math.max(1, parseInt(bolum, 10) || 1);

  const icerikler = await icerikBul(adaylar, kok);
  if (!icerikler.length) return [];

  const sonuc = [];
  const gorulen = new Set();

  for (const diziUrl of icerikler) {
    const diziHtml = await sayfaAc(diziUrl, { ref: `${kok}/`, ms: 9000 });
    if (!diziHtml) continue;

    const diziYil = parseInt(ilki(diziHtml, /Yap[ıi]m\s*y[ıi]l[ıi]\s*<\/span>\s*<p>(\d{4})<\/p>/i), 10) || null;
    if (bilgi?.yil && diziYil && !yilUyar(diziYil, bilgi.yil) && Math.abs(diziYil - bilgi.yil) > 2) continue;

    const ulke = ilki(diziHtml, /[ÜU]lke\s*<\/span>\s*<p>([^<]+)<\/p>/i);
    const bolumUrl = bolumYoluBul(diziHtml, sNo, bNo, kok);
    if (!bolumUrl) continue;

    const epHtml = await sayfaAc(bolumUrl, { ref: diziUrl, ms: 9000 });
    if (!epHtml) continue;

    const oynaticilar = await oynaticiAdaylari(epHtml, bolumUrl, kok);
    if (!oynaticilar.length) continue;

    const cozulmusler = await Promise.all(
      oynaticilar.map((o) => oynaticiCoz(o, bolumUrl, epHtml, ulke, kok).catch(() => null)),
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
          Origin: kok,
          'User-Agent': UA,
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
