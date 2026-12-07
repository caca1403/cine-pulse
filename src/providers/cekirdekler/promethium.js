/* ==========================================================================
   CinePulse — "Promethium" çekirdeği (birinci taraf, bağımlılıksız) — DİZİ
   --------------------------------------------------------------------------
   Yabancı diziler için sıfır-CF Çift Ses (Türkçe Dublaj + Orijinal) ve
   Türkçe Altyazılı doğrudan HLS çekirdeği.
   0-iframe kuralı: yalnızca canlı HTTP 200/206 (#EXTM3U + alt liste + ilk
   parça) doğrulamalı doğrudan akışlar döndürür.

   Akış:
     • TMDB ID → tmdbBilgi() → adayBasliklar() ile /?s=<sorgu> araması
     • Dizi sayfasından /{sezon}-sezon-{bolum}-bolum bağlantısı çıkarımı
     • dzembed.php?id= → master.m3u8 → alt liste + ilk parça HTTP 200/206
     • #EXT-X-MEDIA TYPE=AUDIO (LANGUAGE="tur" / NAME="Turkish") ile TR Dublaj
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

const AD = 'Promethium';
const VARSAYILAN_KOK = 'https://dizilab.cc';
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

    return { pl, kalite: kaliteEtiket(pl) || '720p' };
  } catch (_) {
    return null;
  }
}

function dilBilgisiCikar(pl, sayfaHtml = '') {
  const sesSatirlari = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
  const altSatirlari = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=SUBTITLES[^\n]*/gi) || [];

  const trSes = sesSatirlari.some((s) =>
    /LANGUAGE="?(?:tr|tur)"?/i.test(s) || (/NAME="[^"]*(?:turk|türk)[^"]*"/i.test(s) && !/altyaz/i.test(s)),
  );
  const trAltyazi = altSatirlari.some((s) =>
    /LANGUAGE="?(?:tr|tur)"?/i.test(s) || /NAME="[^"]*(?:turk|türk)[^"]*"/i.test(s),
  ) || /türkçe altyaz|turkce altyaz/i.test(sayfaHtml);

  const ciftSes = sesSatirlari.length > 1;
  const diller = [];
  if (trSes) diller.push('tr');
  if (trAltyazi || !trSes) diller.push('altyazi');

  const dilDurumu = trSes ? 'dublaj' : 'altyazi';
  let dilEtiketi = 'Türkçe Altyazı';
  if (trSes && ciftSes) dilEtiketi = 'Çift Ses (Dublaj + Altyazı)';
  else if (trSes) dilEtiketi = 'Türkçe Dublaj';

  return { diller, trSes, trAltyazi: trAltyazi || !trSes, dilDurumu, dilEtiketi };
}

function diziAdaylariCikar(html, kok) {
  const sonuc = [];
  const gorulen = new Set();
  const esc = kok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`href=["'](${esc}\\/dizi\\/[a-z0-9-]+\\/?)["']([^>]*)>`, 'gi');
  let m;
  while ((m = re.exec(html)) !== null) {
    const url = m[1];
    if (gorulen.has(url)) continue;
    gorulen.add(url);
    const titleAttr = m[2]?.match(/title=["']([^"']*)["']/i)?.[1] || '';
    const slugMetni = url.replace(`${kok}/dizi/`, '').replace(/-[a-z0-9]{4}-\d+\/?$/, '').replace(/[-/]/g, ' ');
    sonuc.push({ url, baslik: titleAttr || slugMetni });
  }
  return sonuc;
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1) {
  try {
    if (tur !== 'tv' && tur !== 'series') return [];
    const bilgi = await tmdbBilgi(kimlik, 'tv', 8000);
    if (!bilgi) return [];

    const basliklar = adayBasliklar(bilgi);
    if (!basliklar.length) return [];

    for (const kok of kokAdaylari()) {
      let enIyiUrl = '';
      let enIyiPuan = 0;

      for (const q of [...new Set(basliklar.slice(0, 3))]) {
        const html = await metinAl(`${kok}/?s=${encodeURIComponent(q)}`, { ref: `${kok}/`, ua: UA, ms: 8000 });
        if (!html || cfEngelliMi(html)) continue;
        for (const aday of diziAdaylariCikar(html, kok)) {
          const p = slugPuani(aday.baslik, basliklar);
          if (p > enIyiPuan) {
            enIyiPuan = p;
            enIyiUrl = aday.url;
          }
        }
        if (enIyiPuan >= 0.7) break;
      }

      if (!enIyiUrl || enIyiPuan < 0.5) continue;

      const diziHtml = await metinAl(enIyiUrl, { ref: `${kok}/`, ua: UA, ms: 8000 });
      if (!diziHtml || cfEngelliMi(diziHtml)) continue;

      const esc = kok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const bolumRe = new RegExp(`href=["'](${esc}\\/bolum\\/[^"']*?-${sezon}-sezon-${bolum}-bolum[^"']*)["']`, 'i');
      const bolumUrl = diziHtml.match(bolumRe)?.[1];
      if (!bolumUrl) continue;

      const bolumHtml = await metinAl(bolumUrl, { ref: enIyiUrl, ua: UA, ms: 8000 });
      if (!bolumHtml || cfEngelliMi(bolumHtml)) continue;

      const embedUrls = [...new Set(
        (bolumHtml.match(/<iframe[^>]+src=["'](https?:\/\/[^"']+)["']/gi) || [])
          .map((tag) => tag.match(/src=["']([^"']+)["']/i)?.[1])
          .filter((u) => u && /dzembed\.php/i.test(u)),
      )];
      if (!embedUrls.length) continue;

      const cikti = [];
      const gorulen = new Set();
      for (const embedUrl of embedUrls) {
        const embedHtml = await metinAl(embedUrl, { ref: `${kok}/`, ua: UA, ms: 8000 });
        if (!embedHtml || cfEngelliMi(embedHtml)) continue;

        const m3u8 = embedHtml.match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/i)?.[0];
        if (!m3u8 || gorulen.has(m3u8)) continue;

        const eOrigin = new URL(embedUrl).origin;
        const headers = { 'User-Agent': UA, Referer: `${eOrigin}/`, Origin: eOrigin, Accept: '*/*' };
        const dogrulama = await hlsDogrula(m3u8, headers);
        if (!dogrulama) continue;

        gorulen.add(m3u8);
        const dil = dilBilgisiCikar(dogrulama.pl, bolumHtml);
        cikti.push({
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
        });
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
