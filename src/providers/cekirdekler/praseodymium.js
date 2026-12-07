/* ==========================================================================
   CinePulse — "Praseodymium" çekirdeği (birinci taraf, bağımlılıksız) — DİZİ + FİLM
   --------------------------------------------------------------------------
   Niş/klasik yabancı dizi ve film kaynakları için sıfır-CF doğrudan HLS
   çekirdeği. 0-iframe kuralı: yalnızca canlı HTTP 200/206 (#EXTM3U + alt
   liste / ilk parça) doğrulamalı doğrudan akışlar döndürür.

   Hatlar (paralel, CF algılandığında sessizce atlanır):
     1) /ara/oneri?q= JSON + data-pv → s.php?s= → window.__PLAYER__.stream
        (Türkçe altyazı/dublaj + VTT altyazı desteği)
     2) /dizi/{slug}/sezon/{s}/bolum/{e} | /film/{slug} → player iframe →
        ters Base64 + CryptoJS OpenSSL AES-256-CBC → master.m3u8 (çoklu ses/altyazı)
   ========================================================================== */

import CryptoJS from '../../vendor/crypto-js.js';
import {
  metinAl,
  jsonAl,
  tmdbBilgi,
  adayBasliklar,
  slugla,
  slugPuani,
  kaliteEtiket,
  zamanAsimi,
} from '../ortakCekirdek.js';
import { alanYaniti, alanAdaylari } from '../alanlar.js';

const AD = 'Praseodymium';
const VARSAYILAN_AILE_A = [
  'https://ddizibox.org',
  'https://diziizle3.biz',
  'https://ddizibox.click',
  'https://ddizici.com',
  'https://ddizici.icu',
];
const VARSAYILAN_AILE_B = ['https://dizi89.life'];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/137.0.0.0 Safari/537.36';

function cfEngelliMi(metin) {
  return /Just a moment|Attention Required|challenges\.cloudflare\.com/i.test(String(metin || '').slice(0, 3000));
}

function kokAdaylari() {
  const a = [];
  const b = [];
  try {
    const canli = alanYaniti()?.domains?.[AD];
    if (canli) {
      const s = String(canli).replace(/\/+$/, '');
      if (/dizi8\d\.life/i.test(s)) b.push(s);
      else a.push(s);
    }
  } catch (_) {}
  try {
    for (const aday of alanAdaylari(AD) || []) {
      const s = String(aday || '').replace(/\/+$/, '');
      if (!s) continue;
      if (/dizi8\d\.life/i.test(s)) { if (!b.includes(s)) b.push(s); }
      else { if (!a.includes(s)) a.push(s); }
    }
  } catch (_) {}
  for (const v of VARSAYILAN_AILE_A) if (!a.includes(v)) a.push(v);
  for (const v of VARSAYILAN_AILE_B) if (!b.includes(v)) b.push(v);
  return { aileA: a, aileB: b };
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
    const isMaster = /#EXT-X-STREAM-INF/i.test(pl);
    let altPl = pl;
    let altUrl = finalUrl;

    if (isMaster) {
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

function dilBilgisiCikar(pl, subs = [], audios = []) {
  const sesSatirlari = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
  const altSatirlari = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=SUBTITLES[^\n]*/gi) || [];

  const trSes = sesSatirlari.some((s) => /LANGUAGE="?(?:tr|tur)"?/i.test(s) || (/NAME="[^"]*(?:turk|türk)[^"]*"/i.test(s) && !/altyaz/i.test(s)))
    || audios.some((a) => /^tr/i.test(a?.lang || '') || (/türk|turk/i.test(a?.label || '') && !/altyaz/i.test(a?.label || '')));
  const trAltyazi = altSatirlari.some((s) => /LANGUAGE="?(?:tr|tur)"?/i.test(s) || /NAME="[^"]*(?:turk|türk)[^"]*"/i.test(s))
    || subs.some((s) => /^tr/i.test(s?.lang || '') || /türk|turk/i.test(s?.label || ''));

  const diller = [];
  if (trSes) diller.push('tr');
  if (trAltyazi) diller.push('altyazi');
  if (!diller.length) diller.push('orijinal');

  const dilDurumu = trSes ? 'dublaj' : trAltyazi ? 'altyazi' : 'orijinal';
  let dilEtiketi = 'Orijinal';
  if (trSes && trAltyazi) dilEtiketi = 'Türkçe Dublaj + Altyazı';
  else if (trSes) dilEtiketi = 'Türkçe Dublaj';
  else if (trAltyazi) dilEtiketi = 'Türkçe Altyazı';

  return { diller, trSes, trAltyazi, dilDurumu, dilEtiketi };
}

/* ── Hat 1: /ara/oneri JSON + data-pv + s.php?s= ─────────────────────────── */
async function hatACoz(originler, bilgi, tur, sezon, bolum) {
  const basliklar = adayBasliklar(bilgi);
  if (!basliklar.length) return [];

  const sorgular = [...new Set(basliklar.slice(0, 3))];
  for (const kok of originler) {
    let eslesme = null;
    for (const q of sorgular) {
      const veri = await jsonAl(`${kok}/ara/oneri?q=${encodeURIComponent(q)}`, { ref: `${kok}/`, ua: UA, ms: 7000 });
      if (!veri || typeof veri !== 'object') continue;
      const havuz = tur === 'movie' ? (veri.movies || []) : (veri.series || []);
      let enIyiPuan = 0;
      for (const aday of havuz) {
        const p = slugPuani(`${aday.title || ''} ${aday.alt || ''}`, basliklar);
        if (p > enIyiPuan) {
          enIyiPuan = p;
          eslesme = aday;
        }
      }
      if (eslesme && enIyiPuan >= 0.6) break;
    }
    if (!eslesme?.url) continue;

    let hedefUrl = eslesme.url;
    if (tur === 'tv') {
      const diziKok = hedefUrl.replace(/\/+$/, '');
      hedefUrl = `${diziKok}/sezon-${sezon}/bolum-${bolum}`;
    }

    const html = await metinAl(hedefUrl, { ref: `${kok}/`, ua: UA, ms: 8000 });
    if (!html || cfEngelliMi(html)) continue;

    const pv = html.match(/data-pv=["']([^"']+)["']/i)?.[1];
    const coreSrc = html.match(/src=["'](https?:\/\/[^"']+\/(?:assets\/js\/core|e\/c)\.js[^"']*)["']/i)?.[1];
    if (!pv || !coreSrc) continue;

    const playerBase = coreSrc.replace(/\/(?:assets\/js\/core|e\/c)\.js.*$/, '');
    const playerHtml = await metinAl(`${playerBase}/assets/js/s.php?s=${encodeURIComponent(pv)}`, {
      ref: `${kok}/`,
      ua: UA,
      ms: 8000,
    });
    if (!playerHtml || cfEngelliMi(playerHtml)) continue;

    const cfgMatch = playerHtml.match(/window\.__PLAYER__\s*=\s*(\{[\s\S]*?\});/);
    if (!cfgMatch) continue;

    let cfg;
    try { cfg = JSON.parse(cfgMatch[1]); } catch (_) { continue; }
    if (!cfg?.stream) continue;

    const headers = { 'User-Agent': UA, Referer: `${playerBase}/`, Origin: playerBase, Accept: '*/*' };
    const dogrulama = await hlsDogrula(cfg.stream, headers);
    if (!dogrulama) continue;

    const dil = dilBilgisiCikar(dogrulama.pl, cfg.subs || [], cfg.audios || []);
    const altyazilar = (cfg.subs || [])
      .filter((s) => s?.src)
      .map((s) => ({
        url: s.src,
        lang: s.lang || 'tr',
        label: s.label || 'Türkçe',
        headers,
      }));

    return [{
      name: AD,
      title: `${AD} · ${dogrulama.kalite} · ${dil.dilEtiketi}`,
      url: cfg.stream,
      quality: dogrulama.kalite,
      format: 'm3u8',
      isHls: true,
      isDirectVideo: true,
      oncedenDogrulandi: true,
      diller: dil.diller,
      trSes: dil.trSes,
      trAltyazi: dil.trAltyazi,
      dilDurumu: dil.dilDurumu,
      ...(altyazilar.length ? { subtitles: altyazilar } : {}),
      headers,
    }];
  }
  return [];
}

/* ── Hat 2: /dizi/{slug}/sezon/{s}/bolum/{e} + CryptoJS AES oynatıcı ────── */
function tersBase64Coz(s) {
  try {
    const rev = String(s || '').split('').reverse().join('');
    if (typeof atob === 'function') return atob(rev);
    return Buffer.from(rev, 'base64').toString('utf8');
  } catch (_) {
    return '';
  }
}

async function hatBCoz(originler, bilgi, tur, sezon, bolum) {
  const basliklar = adayBasliklar(bilgi);
  const sluglar = [...new Set(basliklar.map(slugla).filter(Boolean))];
  if (!sluglar.length) return [];

  for (const kok of originler) {
    let sayfaHtml = '';
    let sayfaUrl = '';
    for (const slug of sluglar.slice(0, 3)) {
      const adayUrl = tur === 'tv'
        ? `${kok}/dizi/${slug}/sezon/${sezon}/bolum/${bolum}`
        : `${kok}/film/${slug}`;
      const html = await metinAl(adayUrl, { ref: `${kok}/`, ua: UA, ms: 8000 });
      if (html && !cfEngelliMi(html) && /<iframe/i.test(html)) {
        sayfaHtml = html;
        sayfaUrl = adayUrl;
        break;
      }
    }
    if (!sayfaHtml) continue;

    const iframeSrc = sayfaHtml.match(/<iframe[^>]+src=["'](https?:\/\/[^"']+\/player\/[^"']+)["']/i)?.[1];
    if (!iframeSrc) continue;

    const pHtml = await metinAl(iframeSrc, { ref: sayfaUrl, ua: UA, ms: 8000 });
    if (!pHtml || cfEngelliMi(pHtml)) continue;

    const sifreliTers = pHtml.match(/\("([A-Za-z0-9+/=]{80,})"\)/)?.[1];
    const parolaTers = pHtml.match(/=\s*_[0-9a-f]+\("([^"]{8,64})"\);/)?.[1];
    if (!sifreliTers || !parolaTers || !CryptoJS?.AES?.decrypt) continue;

    const sifreliB64 = tersBase64Coz(sifreliTers);
    const parola = tersBase64Coz(parolaTers);
    if (!sifreliB64 || !parola) continue;

    let cozulmus = '';
    try {
      cozulmus = CryptoJS.AES.decrypt(sifreliB64, parola).toString(CryptoJS.enc.Utf8);
    } catch (_) {
      continue;
    }
    if (!cozulmus) continue;

    const hamM3u8 = cozulmus.match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/i)?.[0];
    if (!hamM3u8) continue;

    // Sayfadaki sahte sorgu ekini (?aztsdxdevfqwea vb.) temizle
    const temizM3u8 = hamM3u8.replace(/\?az[a-z0-9]+$/i, '');
    const pOrigin = new URL(iframeSrc).origin;
    const headers = { 'User-Agent': UA, Referer: `${pOrigin}/`, Origin: pOrigin, Accept: '*/*' };

    const dogrulama = await hlsDogrula(temizM3u8, headers);
    if (!dogrulama) continue;

    const dil = dilBilgisiCikar(dogrulama.pl);
    return [{
      name: AD,
      title: `${AD} · ${dogrulama.kalite} · ${dil.dilEtiketi}`,
      url: temizM3u8,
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
    }];
  }
  return [];
}

export async function getStreams(kimlik, tur = 'movie', sezon = 1, bolum = 1) {
  try {
    const tip = tur === 'tv' || tur === 'series' ? 'tv' : 'movie';
    const bilgi = await tmdbBilgi(kimlik, tip, 8000);
    if (!bilgi) return [];

    const { aileA, aileB } = kokAdaylari();
    const [aSonuc, bSonuc] = await Promise.all([
      hatACoz(aileA, bilgi, tip, sezon, bolum),
      hatBCoz(aileB, bilgi, tip, sezon, bolum),
    ]);

    const gorulen = new Set();
    const cikti = [];
    for (const s of [...aSonuc, ...bSonuc]) {
      if (s?.url && !gorulen.has(s.url)) {
        gorulen.add(s.url);
        cikti.push(s);
      }
    }
    return cikti;
  } catch (_) {
    return [];
  }
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
