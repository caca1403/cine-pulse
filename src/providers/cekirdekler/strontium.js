/* ==========================================================================
   CinePulse — "Strontium" çekirdeği (FilmModu) — FİLM + DİZİ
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
  zamanAsimi,
} from '../ortakCekirdek.js';
import { alanAdaylari, alanYaniti } from '../alanlar.js';
import { pilavyerCoz } from '../extractors/pilavyer.js';

const AD = 'Strontium';
const VARSAYILAN_KOK = 'https://filmmodu.cafe';
const VARSAYILAN_OYNATICI = 'https://play2.pilavyerplay.top';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const norm = (s) => sadeles(String(s || ''))
  .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
  .replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&quot;/g, '"')
  .replace(/[^a-z0-9 ]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

function kokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli) return String(canli).replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
}

async function bilgiAl(kimlik, tip) {
  let bilgi = await tmdbBilgi(kimlik, tip);
  if (!bilgi && /^\d+$/.test(String(kimlik || '').trim())) {
    try {
      const r = await fetch(
        `https://api.themoviedb.org/3/${tip}/${String(kimlik).trim()}?api_key=4e44d9029b1270a757cddc766a1bcb63&language=tr-TR`,
        { signal: zamanAsimi(7000) }
      );
      if (r.ok) {
        const v = await r.json().catch(() => null);
        if (v && (v.title || v.name || v.original_title || v.original_name)) {
          bilgi = {
            baslik: String(v.title || v.name || '').trim(),
            orijinal: String(v.original_title || v.original_name || '').trim(),
            yil: parseInt(String(v.release_date || v.first_air_date || '').slice(0, 4), 10) || null,
            tmdbId: v.id || Number(kimlik),
          };
        }
      }
    } catch (_) {}
  }
  return bilgi;
}

function aramaSonucSec(html, tip, adaylar, kok) {
  const hedefPref = tip === 'tv' ? '/dizi/' : '/film/';
  const normAdaylar = [...new Set(adaylar.map(norm).filter((x) => x.length >= 2))];
  const adaylarMap = new Map();

  const str = String(html || '');
  const re = /<a\b[^>]*href=["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = re.exec(str)) !== null) {
    const hamHref = m[1];
    if (!hamHref.includes(hedefPref) || hamHref.includes('/sezon-') || hamHref.includes('/bolum-')) continue;
    let tamUrl = '';
    try {
      tamUrl = new URL(hamHref, kok).toString().replace(/\/+$/, '');
    } catch (_) { continue; }
    if (!tamUrl.startsWith(kok)) continue;

    const parca = str.slice(m.index, m.index + 1600);
    const kapanis = parca.indexOf('</a>');
    const ic = kapanis > -1 ? parca.slice(m[0].length, kapanis) : parca.slice(m[0].length);
    const metin = ic.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const slug = tamUrl.split(hedefPref)[1]?.split('/')[0] || '';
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

function dilSiniflandir(hlsBilgi, subtitles) {
  const trSes = Boolean(hlsBilgi?.trSes);
  const trAltyazi = subtitles.some((s) => s.lang === 'tr');
  const ciftSes = (hlsBilgi?.sesSayisi || 0) > 1;
  const diller = hlsBilgi?.diller?.length ? [...hlsBilgi.diller] : [];
  if (!diller.length) {
    if (trSes) diller.push('tr');
    if (trAltyazi) diller.push('altyazi');
    if (!diller.length) diller.push('orijinal');
  }
  const dilDurumu = trSes ? 'dublaj' : (trAltyazi ? 'altyazi' : 'orijinal');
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
  const bilgi = await bilgiAl(kimlik, tip);
  const adaylar = bilgi
    ? adayBasliklar(bilgi)
    : (/^\d+$/.test(String(kimlik || '').trim()) ? [] : [String(kimlik || '').trim()]);
  if (!adaylar.length) return [];

  const adayKokler = alanAdaylari(AD);
  const kokler = adayKokler.length ? adayKokler : [kokAl()];
  const sNo = +sezon || 1;
  const bNo = +bolum || 1;

  for (const kok of kokler) {
    const sonuc = await tekKokTara(kok, tip, adaylar, sNo, bNo);
    if (sonuc.length) return sonuc;
  }
  return [];
}

async function tekKokTara(kok, tip, adaylar, sNo, bNo) {
  let eslesenUrller = [];
  for (const q of adaylar.slice(0, 3)) {
    const araHtml = await metinAl(`${kok}/ara?q=${encodeURIComponent(q)}`, {
      ref: `${kok}/`,
      ms: 8000,
      basliklar: { 'User-Agent': UA },
    });
    if (!araHtml) continue;
    eslesenUrller = aramaSonucSec(araHtml, tip, adaylar, kok);
    if (eslesenUrller.length) break;
  }
  if (!eslesenUrller.length) return [];

  const sonuc = [];
  for (const basePageUrl of eslesenUrller) {
    const hedefSayfa = tip === 'tv'
      ? `${basePageUrl}/sezon-${sNo}/bolum-${bNo}`
      : basePageUrl;
    const html = await metinAl(hedefSayfa, {
      ref: `${kok}/`,
      ms: 8000,
      basliklar: { 'User-Agent': UA },
    });
    if (!html) continue;

    const pv = ilki(html, /data-pv=["']([^"']+)["']/i);
    if (!pv) continue;

    const hostM = html.match(/https?:\/\/([^"'/\s<>]*pilavyer[^"'/\s<>]*)/i);
    const playerOrigin = hostM ? `https://${hostM[1]}` : VARSAYILAN_OYNATICI;
    const pvSonuc = await pilavyerCoz(pv, {
      playerOrigin,
      referer: `${kok}/`,
      ua: UA,
      ms: 8000,
      parcaKontrol: true,
    });
    if (!pvSonuc) continue;

    const subtitles = pvSonuc.subtitles || [];
    const dil = dilSiniflandir(
      { kalite: pvSonuc.quality, diller: pvSonuc.diller, trSes: pvSonuc.trSes, sesSayisi: pvSonuc.sesSayisi },
      subtitles,
    );
    sonuc.push({
      name: AD,
      title: `${AD} Sunucu ${sonuc.length + 1} · ${pvSonuc.quality} · ${dil.dilEtiketi}`,
      url: pvSonuc.url,
      quality: pvSonuc.quality,
      format: 'm3u8',
      isHls: true,
      isDirectVideo: true,
      oncedenDogrulandi: true,
      diller: dil.diller,
      trSes: dil.trSes,
      trAltyazi: dil.trAltyazi,
      dilDurumu: dil.dilDurumu,
      headers: pvSonuc.headers,
      ...(subtitles.length ? { subtitles } : {}),
    });
    if (sonuc.length) break;
  }

  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
