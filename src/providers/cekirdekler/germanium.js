/* ==========================================================================
   CinePulse — "Germanium" çekirdeği (birinci taraf, bağımlılıksız) — FİLM + DİZİ
   --------------------------------------------------------------------------
   VidMody (ha.vixolity.com) çoklu-sesli global HLS sağlayıcısı.
   0-iframe kuralı: yalnızca canlı doğrulanmış (#EXTM3U + alt liste + ilk
   segment HTTP 200/206) doğrudan HLS akışı üretir; iframe ASLA döndürmez.

   Akış:
     • TMDB ID → IMDb ID (tt...) çözümü (tmdbBilgi + /external_ids yedeği)
     • Film: GET {kok}/vs/{imdbId}
     • Dizi: GET {kok}/vs/{imdbId}/s{sezon}/e{bolum_2hane} (yedek: tek hane)
     • Master HLS içinden #EXT-X-MEDIA TYPE=AUDIO (Türkçe / English) ve
       TYPE=SUBTITLES (Türkçe / English) tespiti
     • Canlı doğrulama: master + alt liste + ilk segment HTTP 200/206 (>= 16B)
   ========================================================================== */

import {
  jsonAl,
  tmdbBilgi,
  m3u8AudioSatiriTrMi,
} from '../ortakCekirdek.js';
import { alanYaniti, alanAdaylari } from '../alanlar.js';
import { hlsDogrula } from '../extractors/ortak.js';

const AD = 'Germanium';
const VARSAYILAN_KOK = 'https://ha.vixolity.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';
const TMDB_ANAHTARLAR = [
  '4e44d9029b1270a757cddc766a1bcb63',
  '844dba0bfd8f3a4f3799f6130ef9e335',
];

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

async function imdbIdBul(kimlik, tip) {
  const s = String(kimlik || '').trim();
  if (/^tt\d{5,10}$/i.test(s)) return s;

  const bilgi = await tmdbBilgi(s, tip);
  if (bilgi?.imdbId && /^tt\d{5,10}$/i.test(bilgi.imdbId)) return bilgi.imdbId;

  if (/^\d+$/.test(s)) {
    for (const key of TMDB_ANAHTARLAR) {
      const ext = await jsonAl(
        `https://api.themoviedb.org/3/${tip}/${s}/external_ids?api_key=${key}`,
        { ms: 6000, basliklar: { 'User-Agent': UA } },
      );
      if (ext?.imdb_id && /^tt\d{5,10}$/i.test(ext.imdb_id)) return ext.imdb_id;
    }
  }
  return '';
}

function ilkAltAdres(plMetin, temelUrl) {
  const satirlar = String(plMetin || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const l of satirlar) {
    if (!l.startsWith('#')) {
      try { return new URL(l, temelUrl).toString(); } catch (_) { return ''; }
    }
  }
  return '';
}

function dilBilgisiCikar(pl) {
  const sesSatirlari = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
  const altSatirlari = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=SUBTITLES[^\n]*/gi) || [];

  const diller = [];
  for (const s of sesSatirlari) {
    const ad = (s.match(/NAME="([^"]+)"/i) || [])[1] || (s.match(/LANGUAGE="([^"]+)"/i) || [])[1];
    if (ad && !diller.includes(ad)) diller.push(ad);
  }

  const trSes = sesSatirlari.some(
    m3u8AudioSatiriTrMi,
  );
  const trAltyazi = altSatirlari.some(
    (s) => /LANGUAGE="?(?:tr|tur)"?/i.test(s) || /NAME="[^"]*(?:turk|türk)[^"]*"/i.test(s),
  );
  const ciftSes = sesSatirlari.length > 1;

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

  return { trSes, trAltyazi, dilDurumu, diller, dilEtiketi };
}

export async function getStreams(kimlik, tur = 'movie', sezon = 1, bolum = 1) {
  const tip = String(tur || '').toLowerCase() === 'tv' ? 'tv' : 'movie';
  const kok = kokAl();
  const imdbId = await imdbIdBul(kimlik, tip);
  if (!imdbId) return [];

  const sNo = +sezon || 1;
  const bNo = +bolum || 1;
  const bPad = String(bNo).padStart(2, '0');
  const adayUrller = tip === 'tv'
    ? [
      `${kok}/vs/${imdbId}/s${sNo}/e${bPad}`,
      ...(bPad !== String(bNo) ? [`${kok}/vs/${imdbId}/s${sNo}/e${bNo}`] : []),
    ]
    : [`${kok}/vs/${imdbId}`];

  const headers = {
    'User-Agent': UA,
    Referer: `${kok}/`,
    Origin: kok,
    Accept: '*/*',
  };

  for (const m3u8Url of adayUrller) {
    const dogrulama = await hlsDogrula(m3u8Url, headers, { ms: 8000, parcaKontrol: true });
    if (!dogrulama) continue;

    const dil = dilBilgisiCikar(dogrulama.pl);
    const kalite = dogrulama.kalite || '1080p';
    return [{
      name: AD,
      title: `${AD} · ${kalite} · ${dil.dilEtiketi}`,
      url: m3u8Url,
      quality: kalite,
      format: 'm3u8',
      isHls: true,
      isDirectVideo: true,
      oncedenDogrulandi: true,
      diller: dil.diller,
      trSes: dil.trSes,
      trAltyazi: dil.trAltyazi,
      dilDurumu: dil.dilDurumu,
      headers,
    }];
  }

  return [];
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
