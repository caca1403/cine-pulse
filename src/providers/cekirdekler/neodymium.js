/* ==========================================================================
   CinePulse — "Neodymium" çekirdeği (birinci taraf, bağımlılıksız) — FİLM
   --------------------------------------------------------------------------
   Klasik ve niş filmler için sıfır-CF Türkçe Dublaj + Altyazı doğrudan HLS
   çekirdeği. 0-iframe kuralı: yalnızca canlı HTTP 200/206 (#EXTM3U + alt
   liste + ilk parça) doğrulamalı doğrudan akışlar döndürür.

   Akış:
     • TMDB ID → tmdbBilgi() → adayBasliklar() ile /?s=<sorgu> araması
     • slugPuani() ile en iyi film sayfası seçimi + /2/, /3/ parça bağlantıları
     • VidMoly gömülü oynatıcı → master.m3u8 → alt liste + ilk parça HTTP 200/206
   ========================================================================== */

import {
  metinAl,
  tmdbBilgi,
  adayBasliklar,
  slugPuani,
  kaliteEtiket,
  zamanAsimi,
} from '../ortakCekirdek.js';
import { alanYaniti, alanAdaylari } from '../alanlar.js';

const AD = 'Neodymium';
const VARSAYILAN_KOK = 'https://siyahfilmizle.vip';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';

function cfEngelliMi(metin) {
  return /Just a moment|Attention Required|challenges\.cloudflare\.com/i.test(String(metin || '').slice(0, 3000));
}

function kokAdaylari() {
  const out = [];
  try {
    const canli = alanYaniti()?.domains?.[AD];
    if (canli) out.push(String(canli).replace(/\/+$/, ''));
  } catch (_) {}
  try {
    for (const a of alanAdaylari(AD) || []) {
      const s = String(a || '').replace(/\/+$/, '');
      if (s && !out.includes(s)) out.push(s);
    }
  } catch (_) {}
  if (!out.includes(VARSAYILAN_KOK)) out.push(VARSAYILAN_KOK);
  return out;
}

function ilkMedyaSatiri(pl, temelUrl) {
  const satirlar = String(pl || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const l of satirlar) {
    if (!l.startsWith('#')) {
      try { return new URL(l, temelUrl).toString(); } catch (_) { return ''; }
    }
  }
  return '';
}

async function hlsDogrula(m3u8Url, headers) {
  try {
    const r = await fetch(m3u8Url, { headers, signal: zamanAsimi(7000) });
    if (!r.ok) return null;
    const pl = await r.text().catch(() => '');
    if (!/#EXTM3U/.test(pl.slice(0, 128))) return null;

    const finalUrl = r.url || m3u8Url;
    let altPl = pl;
    let altUrl = finalUrl;

    if (/#EXT-X-STREAM-INF/i.test(pl)) {
      const varyant = ilkMedyaSatiri(pl, finalUrl);
      if (!varyant) return null;
      const r2 = await fetch(varyant, { headers, signal: zamanAsimi(6000) });
      if (!r2.ok) return null;
      altPl = await r2.text().catch(() => '');
      if (!/#EXTM3U/.test(altPl.slice(0, 128))) return null;
      altUrl = r2.url || varyant;
    }

    const parca = ilkMedyaSatiri(altPl, altUrl);
    if (parca) {
      const r3 = await fetch(parca, {
        headers: { ...headers, Range: 'bytes=0-1023' },
        signal: zamanAsimi(6000),
      });
      if (!r3.ok && r3.status !== 206) return null;
    } else if (!/#EXTINF/i.test(altPl)) {
      return null;
    }

    return { pl, kalite: kaliteEtiket(pl) || '1080p' };
  } catch (_) {
    return null;
  }
}

function aramaAdaylariCikar(html, kok) {
  const sonuc = [];
  const gorulen = new Set();
  const esc = kok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`href=["'](${esc}\\/[a-z0-9-]+-izle\\/?)["']([^>]*)>`, 'gi');
  let m;
  while ((m = re.exec(html)) !== null) {
    const url = m[1];
    if (/\/(?:yabanci-dizi|turkce-dublaj|turkce-altyazi|vizyon-film|netflix-film|unutulmaz-film|hint-film)-izle/i.test(url)) continue;
    if (gorulen.has(url)) continue;
    gorulen.add(url);
    const titleAttr = m[2]?.match(/title=["']([^"']*)["']/i)?.[1] || '';
    const baslik = titleAttr || url.replace(kok, '').replace(/[-/]/g, ' ');
    sonuc.push({ url, baslik });
  }
  return sonuc;
}

function vidmolyAdresiCikar(html) {
  const bemoly = html.match(/\/bemoly\/bemoly\.php\?url=(https?:\/\/vidmoly\.[^"'&\s]+)/i)?.[1];
  if (bemoly) return bemoly;
  const direkt = html.match(/(?:https?:)?\/\/vidmoly\.(?:net|to)\/embed-[a-z0-9]+\.html/i)?.[0];
  if (!direkt) return '';
  return direkt.startsWith('//') ? `https:${direkt}` : direkt;
}

function parcaDilEtiketi(html, parcaIndex) {
  const aktifBlok = html.match(/class=["'][^"']*active[^"']*["'][^>]*>([\s\S]{0,120})/i)?.[1] || '';
  const metin = `${aktifBlok} ${(html.match(/<h1[^>]*>([\s\S]{0,160})<\/h1>/i)?.[1] || '')}`;
  const dublaj = /dublaj/i.test(metin) && !/altyaz/i.test(aktifBlok);
  const altyazi = /altyaz/i.test(metin) && !/dublaj/i.test(aktifBlok);
  if (dublaj) return { trSes: true, trAltyazi: false, dilDurumu: 'dublaj', dilEtiketi: 'Türkçe Dublaj', diller: ['tr'] };
  if (altyazi) return { trSes: false, trAltyazi: true, dilDurumu: 'altyazi', dilEtiketi: 'Türkçe Altyazı', diller: ['altyazi'] };
  if (parcaIndex === 1) return { trSes: true, trAltyazi: false, dilDurumu: 'dublaj', dilEtiketi: 'Türkçe Dublaj', diller: ['tr'] };
  return { trSes: false, trAltyazi: true, dilDurumu: 'altyazi', dilEtiketi: 'Türkçe Altyazı', diller: ['altyazi'] };
}

async function parcaCoz(sayfaUrl, sayfaHtml, kok, parcaIndex) {
  const vmUrl = vidmolyAdresiCikar(sayfaHtml);
  if (!vmUrl) return null;

  const vmHtml = await metinAl(vmUrl, { ref: sayfaUrl, ua: UA, ms: 8000 });
  if (!vmHtml || cfEngelliMi(vmHtml)) return null;

  const m3u8 = vmHtml.match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/i)?.[0];
  if (!m3u8) return null;

  const vmOrigin = new URL(vmUrl).origin;
  const headers = { 'User-Agent': UA, Referer: `${vmOrigin}/`, Origin: vmOrigin, Accept: '*/*' };
  const dogrulama = await hlsDogrula(m3u8, headers);
  if (!dogrulama) return null;

  const dil = parcaDilEtiketi(sayfaHtml, parcaIndex);
  const sesSatirlari = String(dogrulama.pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
  const ciftSes = sesSatirlari.length > 1;
  if (ciftSes) {
    dil.trSes = true;
    dil.trAltyazi = true;
    dil.dilDurumu = 'dublaj';
    dil.dilEtiketi = 'Çift Ses (Dublaj + Altyazı)';
    dil.diller = ['tr', 'altyazi'];
  }
  return {
    name: AD,
    title: `${AD} · ${dogrulama.kalite} · ${dil.dilEtiketi}`,
    url: m3u8,
    quality: dogrulama.kalite,
    format: 'm3u8',
    isHls: true,
    isDirectVideo: true,
    oncedenDogrulandi: true,
    diller: dil.diller,
    trSes: dil.trSes,
    trAltyazi: dil.trAltyazi,
    dilDurumu: dil.dilDurumu,
    headers,
  };
}

export async function getStreams(kimlik, tur = 'movie') {
  try {
    if (tur === 'tv' || tur === 'series') return [];
    const bilgi = await tmdbBilgi(kimlik, 'movie', 8000);
    if (!bilgi) return [];

    const basliklar = adayBasliklar(bilgi);
    if (!basliklar.length) return [];

    for (const kok of kokAdaylari()) {
      let enIyiUrl = '';
      let enIyiPuan = 0;
      const yedekAdaylar = [];

      for (const q of [...new Set(basliklar.slice(0, 3))]) {
        const html = await metinAl(`${kok}/?s=${encodeURIComponent(q)}`, { ref: `${kok}/`, ua: UA, ms: 8000 });
        if (!html || cfEngelliMi(html)) continue;
        for (const aday of aramaAdaylariCikar(html, kok)) {
          if (!yedekAdaylar.some((x) => x.url === aday.url)) yedekAdaylar.push(aday);
          let p = slugPuani(aday.baslik, basliklar);
          if (bilgi.yil && aday.baslik.includes(String(bilgi.yil))) p += 0.25;
          if (p > enIyiPuan) {
            enIyiPuan = p;
            enIyiUrl = aday.url;
          }
        }
        if (enIyiPuan >= 0.75) break;
      }

      if (enIyiPuan < 0.5 && yedekAdaylar.length) {
        // Türkçe çeviri farklıysa (örn. "12 Kızgın Adam" vs "12 Öfkeli Adam") arama sonucundaki ilk adayın yıl/orijinal adını doğrula
        for (const aday of yedekAdaylar.slice(0, 2)) {
          if (!bilgi.yil || aday.baslik.includes(String(bilgi.yil))) {
            enIyiUrl = aday.url;
            enIyiPuan = 0.6;
            break;
          }
        }
      }

      if (!enIyiUrl || enIyiPuan < 0.5) continue;

      const temelUrl = enIyiUrl.replace(/\/+$/, '') + '/';
      const anaHtml = await metinAl(temelUrl, { ref: `${kok}/`, ua: UA, ms: 8000 });
      if (!anaHtml || cfEngelliMi(anaHtml)) continue;

      const parcaUrls = [temelUrl];
      if (anaHtml.includes(`${temelUrl}2/`)) parcaUrls.push(`${temelUrl}2/`);
      if (anaHtml.includes(`${temelUrl}3/`)) parcaUrls.push(`${temelUrl}3/`);

      const sonuclar = await Promise.all(
        parcaUrls.map(async (u, idx) => {
          const h = idx === 0 ? anaHtml : await metinAl(u, { ref: temelUrl, ua: UA, ms: 7000 });
          if (!h || cfEngelliMi(h)) return null;
          return parcaCoz(u, h, kok, idx + 1);
        }),
      );

      const gorulen = new Set();
      const cikti = [];
      for (const s of sonuclar) {
        if (s?.url && !gorulen.has(s.url)) {
          gorulen.add(s.url);
          cikti.push(s);
        }
      }
      if (cikti.length) return cikti;
    }
    return [];
  } catch (_) {
    return [];
  }
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
