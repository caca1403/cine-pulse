/* ==========================================================================
   CinePulse — "Yttrium" çekirdeği (DiziMom) — DİZİ
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca canlı doğrulanmış doğrudan HLS (.m3u8) akışı
   üretir; gömülü oynatıcı veya iframe URL'si ASLA döndürmez.
   ========================================================================== */

import {
  metinAl,
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugPuani,
  ilki,
  kaliteEtiket,
  zamanAsimi,
  m3u8AudioSatiriTrMi,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Yttrium';
const VARSAYILAN_KOK = 'https://ddizimom.biz';
const VARSAYILAN_OYNATICI = 'https://pilavyerplay.top';
const VARSAYILAN_REF = 'https://ddizimom.net/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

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
    if (canli) return String(canli).replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
}

function gercekAkisUrl(yanitUrl, orijinalUrl) {
  const aday = String(yanitUrl || '').trim();
  if (!aday || !/^https?:\/\//i.test(aday)) return orijinalUrl;
  if (/\/api\/(?:proxy|hls_proxy)|^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?/i.test(aday)) {
    return orijinalUrl;
  }
  return aday;
}

function ilkAltAdres(plMetin, temelUrl) {
  const satirlar = String(plMetin || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  for (const s of satirlar) {
    if (!s.startsWith('#')) {
      try { return new URL(s, temelUrl).toString(); } catch (_) { return ''; }
    }
  }
  return '';
}

async function bilgiAl(kimlik) {
  let bilgi = await tmdbBilgi(kimlik, 'tv');
  if (!bilgi && /^\d+$/.test(String(kimlik || '').trim())) {
    try {
      const r = await fetch(
        `https://api.themoviedb.org/3/tv/${String(kimlik).trim()}?api_key=4e44d9029b1270a757cddc766a1bcb63&language=tr-TR`,
        { signal: zamanAsimi(7000) }
      );
      if (r.ok) {
        const v = await r.json().catch(() => null);
        if (v && (v.name || v.original_name)) {
          bilgi = {
            baslik: String(v.name || '').trim(),
            orijinal: String(v.original_name || '').trim(),
            yil: parseInt(String(v.first_air_date || '').slice(0, 4), 10) || null,
            tmdbId: v.id || Number(kimlik),
          };
        }
      }
    } catch (_) {}
  }
  return bilgi;
}

function diziSec(html, adaylar, kok) {
  const normAdaylar = [...new Set(adaylar.map(norm).filter((x) => x.length >= 2))];
  const adaylarMap = new Map();

  const str = String(html || '');
  const re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(str)) !== null) {
    const hamHref = m[1];
    if (!hamHref.includes('/dizi/') || hamHref.includes('/sezon-') || hamHref.includes('/bolum-')) continue;
    let tamUrl = '';
    try {
      tamUrl = new URL(hamHref, kok).toString().replace(/\/+$/, '');
    } catch (_) { continue; }
    if (!tamUrl.startsWith(kok)) continue;

    const parca = str.slice(m.index, m.index + 1600);
    const kapanis = parca.indexOf('</a>');
    const ic = kapanis > -1 ? parca.slice(m[0].length, kapanis) : parca.slice(m[0].length);
    const metin = ic.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const slug = tamUrl.split('/dizi/')[1]?.split('/')[0] || '';
    const adayMetinler = [metin, slug.replace(/-/g, ' ')].filter(Boolean);

    let enYuksek = 0;
    for (const am of adayMetinler) {
      const na = norm(am);
      if (!na) continue;
      const tam = normAdaylar.includes(na);
      const sp = slugPuani(am, adaylar);
      const p = tam ? 10 : sp === 3 ? 9 : sp === 2 ? 6 : sp === 1 ? 3 : 0;
      if (p > enYuksek) enYuksek = p;
    }
    if (enYuksek <= 0) continue;

    const onceki = adaylarMap.get(tamUrl) || 0;
    if (enYuksek > onceki) adaylarMap.set(tamUrl, enYuksek);
  }

  return [...adaylarMap.entries()]
    .filter(([, p]) => p >= 4)
    .sort((a, b) => b[1] - a[1])
    .map(([u]) => u)
    .slice(0, 2);
}

async function hlsDogrula(url, ref, origin) {
  const baslik = { 'User-Agent': UA, Referer: ref, Origin: origin, Accept: '*/*' };
  const pl = await metinAl(url, { ref, ms: 9000, basliklar: baslik });
  if (!/#EXTM3U/.test(String(pl).slice(0, 400))) return null;

  let medyaUrl = url;
  let medyaPl = pl;
  if (/#EXT-X-STREAM-INF/i.test(pl)) {
    const alt = ilkAltAdres(pl, url);
    if (!alt) return null;
    const altPl = await metinAl(alt, { ref, ms: 8000, basliklar: baslik });
    if (!/#EXTM3U/.test(String(altPl).slice(0, 400))) return null;
    medyaUrl = alt;
    medyaPl = altPl;
  }

  const ilkParca = ilkAltAdres(medyaPl, medyaUrl);
  if (!ilkParca) return null;
  try {
    const r = await fetch(ilkParca, {
      headers: { ...baslik, Range: 'bytes=0-1023' },
      signal: zamanAsimi(8000),
    });
    if (!r.ok && r.status !== 206) return null;
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length < 16) return null;
  } catch (_) {
    return null;
  }

  const sesSatirlari = pl.match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
  const diller = [];
  for (const s of sesSatirlari) {
    const ad = (s.match(/NAME="([^"]+)"/i) || [])[1] || (s.match(/LANGUAGE="?([^",\s]+)"?/i) || [])[1];
    if (ad && !diller.includes(ad)) diller.push(ad);
  }
  const trSes = sesSatirlari.some(
    m3u8AudioSatiriTrMi
  );
  return {
    kalite: kaliteEtiket(pl) || '720p',
    diller,
    trSes,
    sesSayisi: sesSatirlari.length,
  };
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1) {
  if (String(tur || 'tv').toLowerCase() === 'movie') return [];
  const bilgi = await bilgiAl(kimlik);
  const adaylar = bilgi
    ? adayBasliklar(bilgi)
    : (/^\d+$/.test(String(kimlik || '').trim()) ? [] : [String(kimlik || '').trim()]);
  if (!adaylar.length) return [];

  const kok = kokAl();
  const sNo = +sezon || 1;
  const bNo = +bolum || 1;

  let eslesenUrller = [];
  for (const q of adaylar.slice(0, 3)) {
    const araHtml = await metinAl(`${kok}/ara?q=${encodeURIComponent(q)}`, {
      ref: `${kok}/`,
      ms: 8000,
      basliklar: { 'User-Agent': UA },
    });
    if (!araHtml) continue;
    eslesenUrller = diziSec(araHtml, adaylar, kok);
    if (eslesenUrller.length) break;
  }
  if (!eslesenUrller.length) return [];

  const sonuc = [];
  for (const diziUrl of eslesenUrller) {
    const epUrl = `${diziUrl}/sezon-${sNo}/bolum-${bNo}`;
    const epHtml = await metinAl(epUrl, {
      ref: `${kok}/`,
      ms: 8000,
      basliklar: { 'User-Agent': UA },
    });
    if (!epHtml) continue;

    const pv = ilki(epHtml, /data-pv=["']([^"']+)["']/i);
    if (!pv) continue;

    const hostM = epHtml.match(/https?:\/\/([^"'/\s<>]*pilavyer[^"'/\s<>]*)/i);
    const playerOrigin = hostM ? `https://${hostM[1]}` : VARSAYILAN_OYNATICI;

    let sHtml = await metinAl(`${playerOrigin}/assets/js/s.php?s=${encodeURIComponent(pv)}`, {
      ref: VARSAYILAN_REF,
      ms: 8000,
      basliklar: { 'User-Agent': UA },
    });
    if (!sHtml) {
      sHtml = await metinAl(`${playerOrigin}/assets/js/s.php?s=${encodeURIComponent(pv)}`, {
        ref: `${kok}/`,
        ms: 8000,
        basliklar: { 'User-Agent': UA },
      });
    }
    if (!sHtml) continue;

    const pMatch = sHtml.match(/window\.__PLAYER__\s*=\s*(\{[\s\S]*?\});/);
    if (!pMatch) continue;
    let pData = null;
    try { pData = JSON.parse(pMatch[1]); } catch (_) { continue; }
    const hamStream = kacisCoz(pData?.stream || '').trim();
    if (!/^https?:\/\//i.test(hamStream)) continue;

    const streamUrl = gercekAkisUrl(hamStream, hamStream);
    const playRef = `${playerOrigin}/`;
    const hlsBilgi = await hlsDogrula(streamUrl, playRef, playerOrigin);
    if (!hlsBilgi) continue;

    const subtitles = [];
    for (const s of Array.isArray(pData?.subs) ? pData.subs : []) {
      const u = kacisCoz(s?.src || s?.url || '').trim();
      if (!/^https?:\/\//i.test(u)) continue;
      const lang = String(s?.lang || 'tr').toLowerCase().startsWith('tr') ? 'tr' : 'en';
      const label = String(s?.label || (lang === 'tr' ? 'Türkçe Altyazı' : 'İngilizce Altyazı'));
      subtitles.push({ id: `sub_${lang}_${subtitles.length}`, label, lang, language: lang, title: label, name: label, url: u });
    }

    const trSes = Boolean(hlsBilgi.trSes);
    const trAltyazi = subtitles.some((s) => s.lang === 'tr');
    const ciftSes = hlsBilgi.sesSayisi > 1;
    const diller = hlsBilgi.diller.length ? [...hlsBilgi.diller] : [trAltyazi ? 'altyazi' : 'orijinal'];
    const dilDurumu = trSes ? 'dublaj' : (trAltyazi ? 'altyazi' : 'orijinal');
    let dilEtiketi = 'Orijinal';
    if (trSes && ciftSes) dilEtiketi = 'Çift Ses (Türkçe Dublaj)';
    else if (trSes) dilEtiketi = 'Türkçe Dublaj';
    else if (trAltyazi) dilEtiketi = 'Türkçe Altyazı';

    sonuc.push({
      name: AD,
      title: `${AD} Sunucu ${sonuc.length + 1} · ${hlsBilgi.kalite} · ${dilEtiketi}`,
      url: streamUrl,
      quality: hlsBilgi.kalite,
      format: 'm3u8',
      isHls: true,
      isDirectVideo: true,
      oncedenDogrulandi: true,
      diller,
      trSes,
      trAltyazi,
      dilDurumu,
      headers: {
        'User-Agent': UA,
        Referer: playRef,
        Origin: playerOrigin,
      },
      ...(subtitles.length ? { subtitles } : {}),
    });
    if (sonuc.length) break;
  }

  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
