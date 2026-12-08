/* ==========================================================================
   CinePulse — "Zirconium" çekirdeği (birinci taraf, bağımlılıksız) — FİLM
   --------------------------------------------------------------------------
   SinemaCC / SinemaCX (sinemacc.com + player.filmizle.in) doğrudan HLS
   sağlayıcısı.
   0-iframe kuralı: yalnızca canlı doğrulanmış (#EXTM3U + alt liste + ilk
   segment HTTP 200/206) doğrudan HLS akışı üretir; iframe ASLA döndürmez.

   Akış:
     • Doğrudan slug denemesi: GET {kok}/film/{slug}/ (TR + orijinal başlıklar)
       ve yedek HTML arama GET {kok}/?s=...
     • Sayfa içi <iframe data-vsrc / src> (base64 veya düz) → player.filmizle.in
     • POST https://player.filmizle.in/player/index.php?data={id}&do=getVideo
       (hash={id}, r={sayfaUrl}) → securedLink (master HLS)
     • Canlı doğrulama: master + alt liste + ilk segment HTTP 200/206 (>= 16B)
   ========================================================================== */

import {
  metinAl,
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugla,
  slugPuani,
  m3u8AudioSatiriTrMi,
} from '../ortakCekirdek.js';
import { alanYaniti, alanAdaylari } from '../alanlar.js';
import { firePlayerCoz } from '../extractors/fireplayer.js';

const AD = 'Zirconium';
const VARSAYILAN_KOK = 'https://www.sinemacc.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';

const norm = (s) => sadeles(String(s || '')).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

function kokAl() {
  try {
    const canli = alanYaniti()?.domains?.[AD];
    if (canli) return String(canli).replace(/\/+$/, '');
  } catch (_) {}
  try {
    const aday = (alanAdaylari(AD) || [])[0];
    if (aday) return String(aday).replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
}

function base64Coz(metin) {
  try {
    if (typeof Buffer !== 'undefined') return Buffer.from(String(metin), 'base64').toString('utf8');
    if (typeof atob === 'function') return atob(String(metin));
  } catch (_) {}
  return '';
}

function dilDurumuKur(pl, iframeUrl, sayfaHtml) {
  const sesSatirlari = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
  const altSatirlari = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=SUBTITLES[^\n]*/gi) || [];

  const diller = [];
  for (const s of sesSatirlari) {
    const ad = (s.match(/NAME="([^"]+)"/i) || [])[1] || (s.match(/LANGUAGE="([^"]+)"/i) || [])[1];
    if (ad && !diller.includes(ad)) diller.push(ad);
  }

  const trSesManifest = sesSatirlari.some(
    m3u8AudioSatiriTrMi,
  );
  const trUrlIpucu = /[?&]lng=(?:tur|tr)\b/i.test(iframeUrl);
  const sayfaKucuk = String(sayfaHtml || '').toLowerCase();
  const trSes = Boolean(trSesManifest || trUrlIpucu || (sesSatirlari.length === 0 && sayfaKucuk.includes('türkçe dublaj')));
  const trAltyazi = Boolean(
    altSatirlari.some((s) => /LANGUAGE="?(?:tr|tur)"?/i.test(s) || /NAME="[^"]*(?:turk|türk)[^"]*"/i.test(s))
    || (!trSes && sayfaKucuk.includes('türkçe altyazı')),
  );

  if (!diller.length) {
    if (trSes) diller.push('tr');
    if (trAltyazi) diller.push('altyazi');
    if (!diller.length) diller.push('orijinal');
  }

  const dilDurumu = trSes ? 'dublaj' : trAltyazi ? 'altyazi' : 'orijinal';
  let dilEtiketi = 'Orijinal';
  if (trSes && trAltyazi) dilEtiketi = 'Türkçe Dublaj + Altyazı';
  else if (trSes) dilEtiketi = 'Türkçe Dublaj';
  else if (trAltyazi) dilEtiketi = 'Türkçe Altyazı';

  return { trSes, trAltyazi, dilDurumu, diller, dilEtiketi };
}

async function filmSayfasiBul(kok, bilgi, kimlik) {
  const basliklar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '')];
  const temizler = [...new Set(basliklar.map((b) => String(b || '').trim()).filter(Boolean))].slice(0, 4);

  // 1. Doğrudan /film/{slug}/ denemesi (en hızlı ve en kesin yol)
  const sluglar = [...new Set(temizler.map(slugla).filter(Boolean))];
  for (const s of sluglar) {
    const adayUrl = `${kok}/film/${s}/`;
    const html = await metinAl(adayUrl, { ref: `${kok}/`, ms: 7000, basliklar: { 'User-Agent': UA } });
    if (html && /data-vsrc=|filmizle\.in/i.test(html)) {
      return { url: adayUrl, html };
    }
  }

  // 2. Yedek: HTML arama (/?s=...)
  const normAdaylar = [...new Set(temizler.map(norm).filter((t) => t.length >= 2))];
  for (const q of temizler.slice(0, 2)) {
    const html = await metinAl(`${kok}/?s=${encodeURIComponent(q)}`, {
      ref: `${kok}/`,
      ms: 7000,
      basliklar: { 'User-Agent': UA },
    });
    if (!html) continue;
    const eslesmeler = [...html.matchAll(/<a[^>]+href=["'](https?:\/\/[^"']+\/film\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
    let enIyiUrl = '';
    let enYuksek = 0;
    for (const m of eslesmeler) {
      const url = m[1];
      const metin = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const ad = metin || url.split('/').filter(Boolean).pop() || '';
      const sp = slugPuani(ad, temizler);
      const tam = normAdaylar.includes(norm(ad));
      const p = tam ? 10 : sp === 3 ? 9 : sp === 2 ? 6 : sp === 1 ? 3 : 0;
      if (p > enYuksek) {
        enYuksek = p;
        enIyiUrl = url;
      }
    }
    if (enYuksek >= 4 && enIyiUrl) {
      const sayfaHtml = await metinAl(enIyiUrl, { ref: `${kok}/`, ms: 7000, basliklar: { 'User-Agent': UA } });
      if (sayfaHtml) return { url: enIyiUrl, html: sayfaHtml };
    }
  }

  return null;
}

export async function getStreams(kimlik, tur = 'movie') {
  if (String(tur || '').toLowerCase() === 'tv') return [];
  const kok = kokAl();
  const bilgi = await tmdbBilgi(kimlik, 'movie');
  const bulunan = await filmSayfasiBul(kok, bilgi, kimlik);
  if (!bulunan?.html) return [];

  const hamIframeler = [
    ...bulunan.html.matchAll(/<iframe[^>]+(?:data-vsrc|src)=["']([^"']+)["']/gi),
  ].map((m) => m[1]);

  let iframeUrl = '';
  for (let src of hamIframeler) {
    if (!src) continue;
    if (!/^https?:\/\//i.test(src) && !src.startsWith('//')) {
      src = base64Coz(src);
    }
    if (src.startsWith('//')) src = `https:${src}`;
    if (/player\.filmizle\.in/i.test(src)) {
      iframeUrl = src;
      break;
    }
  }
  if (!iframeUrl) return [];

  const temizIframe = iframeUrl.split('?')[0].replace(/\/+$/, '');
  const fp = await firePlayerCoz(temizIframe, {
    referer: bulunan.url,
    ua: UA,
    ms: 8000,
    parcaKontrol: true,
  });
  if (!fp?.url) return [];

  const kalite = fp.quality || '1080p';
  const dil = dilDurumuKur(fp.pl || '', iframeUrl, bulunan.html);
  return [{
    name: AD,
    title: `${AD} · ${kalite} · ${dil.dilEtiketi}`,
    url: fp.url,
    quality: kalite,
    format: 'm3u8',
    isHls: true,
    isDirectVideo: true,
    oncedenDogrulandi: true,
    diller: dil.diller,
    trSes: dil.trSes,
    trAltyazi: dil.trAltyazi,
    dilDurumu: dil.dilDurumu,
    headers: fp.headers,
  }];
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
