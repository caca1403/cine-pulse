/* ==========================================================================
   CinePulse — "Vanadium" çekirdeği (birinci taraf, bağımlılıksız) — FİLM + DİZİ
   --------------------------------------------------------------------------
   HDFilmCehennemi canlı ayna sağlayıcısı (film + dizi, Türkçe Dublaj & Altyazı).
   0-iframe kuralı: yalnızca canlı doğrulanmış (#EXTM3U + alt liste + ilk
   segment HTTP 200/206 veya doğrudan MP4 200/206) akış üretir; iframe ASLA
   döndürmez.

   Akış:
     • Canlı alan adı keşfi: alanAdaylari('Vanadium') + yedek aynalar (CF yoklamalı)
     • Arama: GET {kok}/wp-json/stmovie/search/?keyword=... (IMDb ID + başlıklar)
       ve yedek HTML arama GET {kok}/?s=...
     • Dizi ise /dizi/{slug}/ sayfasından hedef S{sezon} B{bolum} /bolum/... bağlantısı
     • Sayfa HTML'inden `videoAjax.nonce`, `data-post-id`, `data-player-name`
       ve `data-part-key` (turkcedublaj / turkcealtyazi) seçenekleri
     • POST {kok}/wp-admin/admin-ajax.php (action=get_video_url) → oynatıcı köprüsü
     • SetPlay / FastPlay (SPG.cerceve XOR + window.SPG_A + FSP.stream/src + X-Sp)
       veya genel gömülü oynatıcıdan doğrudan m3u8/mp4 çıkarımı
     • Canlı doğrulama: master + alt liste + ilk segment HTTP 200/206 (>= 16 bayt)
   ========================================================================== */

import {
  metinAl,
  jsonAl,
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugPuani,
  yilUyar,
  kaliteEtiket,
  zamanAsimi,
  sayfaKoduCoz,
  m3u8AudioSatiriTrMi,
} from '../ortakCekirdek.js';
import { alanYaniti, alanAdaylari } from '../alanlar.js';

const AD = 'Vanadium';
const VARSAYILAN_KOKLER = [
  'https://www.hdfilmcehennemi.land',
];
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const norm = (s) => sadeles(String(s || '')).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

let onbellekKok = '';
let onbellekZaman = 0;
const KOK_OMUR_MS = 10 * 60 * 1000;

function engelMi(govde) {
  const s = String(govde || '');
  if (!s) return true;
  const kucuk = s.slice(0, 6000).toLowerCase();
  return [
    'cf-turnstile',
    'just a moment',
    'challenge-platform',
    'checking your browser',
    'verifying you are human',
    'ddos-guard',
  ].some((k) => kucuk.includes(k));
}

function adayKokler() {
  const liste = [];
  try {
    const canli = alanYaniti()?.domains?.[AD];
    if (canli) liste.push(String(canli).replace(/\/+$/, ''));
  } catch (_) {}
  try {
    for (const a of alanAdaylari(AD) || []) {
      if (a) liste.push(String(a).replace(/\/+$/, ''));
    }
  } catch (_) {}
  for (const v of VARSAYILAN_KOKLER) liste.push(v.replace(/\/+$/, ''));
  return [...new Set(liste.filter((u) => /^https?:\/\//i.test(u)))];
}

/** Canlı, CF-engelsiz HDFilmCehennemi kök adresini bulur (10 dk önbellekli). */
export async function canliKokBul(zorla = false) {
  if (!zorla && onbellekKok && Date.now() - onbellekZaman < KOK_OMUR_MS) {
    return onbellekKok;
  }
  const adaylar = adayKokler();
  for (const kok of adaylar) {
    try {
      const r = await fetch(`${kok}/`, {
        headers: { 'User-Agent': UA, Accept: 'text/html,*/*' },
        redirect: 'follow',
        signal: zamanAsimi(6000),
      });
      if (!r.ok) continue;
      const html = await r.text();
      if (html.length < 1000 || engelMi(html)) continue;
      let origin = kok;
      try {
        if (r.url && !/\/api\/(?:proxy|hls_proxy)|^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?/i.test(r.url)) {
          origin = new URL(r.url).origin;
        }
      } catch (_) {}
      onbellekKok = origin.replace(/\/+$/, '');
      onbellekZaman = Date.now();
      return onbellekKok;
    } catch (_) {}
  }
  return adaylar[0] || VARSAYILAN_KOKLER[0];
}

function xorCoz(b64Payload, b64Key) {
  try {
    const p = atob(String(b64Payload || '').replace(/\\\//g, '/'));
    const k = atob(String(b64Key || '').replace(/\\\//g, '/'));
    if (!p || !k) return [];
    let out = '';
    for (let i = 0; i < p.length; i++) {
      out += String.fromCharCode(p.charCodeAt(i) ^ k.charCodeAt(i % k.length));
    }
    return out.split('|');
  } catch (_) {
    return [];
  }
}

function xSpUret(sp, spT) {
  const n = Number(spT) || Math.floor(Date.now() / 1000);
  const r = Math.floor(2176782336 * Math.random()).toString(36);
  const str = `${sp}|${n}|${r}`;
  let t = 2166136261;
  for (let i = 0; i < str.length; i++) {
    t ^= str.charCodeAt(i);
    t = Math.imul(t, 16777619) >>> 0;
  }
  return `${n}.${r}.${t.toString(16)}`;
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

function dilVeAltyaziKur(pl, rawSubs = [], partHint = '') {
  const subtitles = [];
  for (const s of rawSubs) {
    const url = String(s?.file || s?.url || '');
    if (!/^https?:\/\//i.test(url) || s?.kind === 'thumbnails') continue;
    const rawLang = String(s?.lang || s?.language || '').toLowerCase();
    const rawLabel = String(s?.label || '');
    const lang = rawLang.startsWith('tur') || rawLang === 'tr' || /türkçe|turkish/i.test(rawLabel)
      ? 'tr'
      : (rawLang.startsWith('eng') || rawLang === 'en' || /ingilizce|english/i.test(rawLabel) ? 'en' : rawLang || 'und');
    if (lang !== 'tr' && lang !== 'en') continue;
    const label = rawLabel || (lang === 'tr' ? 'Türkçe Altyazı' : 'İngilizce Altyazı');
    subtitles.push({
      id: `sub_${lang}_${subtitles.length}`,
      label,
      lang,
      language: lang,
      title: label,
      name: label,
      url,
      src: url,
    });
  }

  const sesler = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
  const diller = [];
  for (const s of sesler) {
    const ad = (s.match(/NAME="([^"]+)"/i) || [])[1] || (s.match(/LANGUAGE="([^"]+)"/i) || [])[1];
    if (ad && !diller.includes(ad)) diller.push(ad);
  }

  const ipucu = String(partHint || '').toLowerCase();
  const trSesManifest = sesler.some(
    m3u8AudioSatiriTrMi,
  );
  const trSes = Boolean(trSesManifest || (sesler.length === 0 && /dublaj/.test(ipucu)));
  const trAltyazi = Boolean(
    subtitles.some((s) => s.lang === 'tr')
    || /#EXT-X-MEDIA:[^\n]*TYPE=SUBTITLES[^\n]*LANGUAGE="?(?:tr|tur)"?/i.test(String(pl || ''))
    || /altyazi/.test(ipucu),
  );
  const ciftSes = sesler.length > 1;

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

  return { trSes, trAltyazi, dilDurumu, diller, dilEtiketi, subtitles };
}

/* Canlı arama ile en uygun film/dizi sayfasını bulur (wp-json + HTML yedek). */
async function sayfaBul(kok, tip, bilgi, kimlik) {
  const sorgular = [];
  if (bilgi?.imdbId) sorgular.push(bilgi.imdbId);
  if (bilgi) sorgular.push(...adayBasliklar(bilgi));
  else if (kimlik) sorgular.push(String(kimlik));

  const adaylar = [...new Set(sorgular.map((s) => String(s || '').trim()).filter(Boolean))].slice(0, 4);
  const hedefTur = tip === 'tv' ? '/dizi/' : '/film/';
  const baslikAdaylari = bilgi ? adayBasliklar(bilgi) : adaylar;
  const normAdaylar = [...new Set(baslikAdaylari.map(norm).filter((t) => t.length >= 2))];

  let enIyiUrl = '';
  let enYuksek = 0;

  for (const q of adaylar) {
    const araUrl = `${kok}/wp-json/stmovie/search/?keyword=${encodeURIComponent(q)}`;
    const veri = await jsonAl(araUrl, { ref: `${kok}/`, ms: 7000, basliklar: { 'User-Agent': UA } });
    if (!veri || typeof veri !== 'object' || veri.error) continue;

    for (const item of Object.values(veri)) {
      const url = String(item?.url || '');
      if (!url.includes(hedefTur)) continue;

      if (/^tt\d+$/i.test(q)) {
        return url;
      }

      const baslik = String(item?.title || '');
      const sp = slugPuani(baslik, baslikAdaylari);
      const tam = normAdaylar.includes(norm(baslik));
      let puan = tam ? 10 : sp === 3 ? 9 : sp === 2 ? 6 : sp === 1 ? 3 : 0;
      if (puan === 0) continue;
      if (bilgi?.yil && item?.extra?.date && yilUyar(item.extra.date, bilgi.yil)) puan += 2;
      if (puan > enYuksek) {
        enYuksek = puan;
        enIyiUrl = url;
      }
    }
    if (enYuksek >= 9) break;
  }

  if (enYuksek >= 4 && enIyiUrl) return enIyiUrl;

  // Yedek: HTML arama sayfası (/?s=...)
  for (const q of adaylar.filter((s) => !/^tt\d+$/i.test(s)).slice(0, 2)) {
    const html = await metinAl(`${kok}/?s=${encodeURIComponent(q)}`, {
      ref: `${kok}/`,
      ms: 7000,
      basliklar: { 'User-Agent': UA },
    });
    if (!html || engelMi(html)) continue;
    const eslesmeler = [...html.matchAll(/<a[^>]+href=["'](https?:\/\/[^"']+\/(?:film|dizi)\/[^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)];
    for (const m of eslesmeler) {
      const url = m[1];
      if (!url.includes(hedefTur)) continue;
      const metin = m[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const baslik = metin || url.split('/').filter(Boolean).pop() || '';
      const sp = slugPuani(baslik, baslikAdaylari);
      const tam = normAdaylar.includes(norm(baslik));
      const puan = tam ? 10 : sp === 3 ? 9 : sp === 2 ? 6 : sp === 1 ? 3 : 0;
      if (puan > enYuksek) {
        enYuksek = puan;
        enIyiUrl = url;
      }
    }
    if (enYuksek >= 9) break;
  }

  return enYuksek >= 4 ? enIyiUrl : '';
}

/* Dizi ana sayfasından hedef sezon & bölüm URL'sini bulur. */
async function bolumUrlBul(kok, diziUrl, sezon, bolum) {
  const html = await metinAl(diziUrl, { ref: `${kok}/`, ms: 8000, basliklar: { 'User-Agent': UA } });
  if (!html || engelMi(html)) return '';

  const kaliplar = [
    new RegExp(`href=["'](https?://[^"']*/bolum/[^"']*-${sezon}-sezon-${bolum}-bolum(?:-[^"']*)?/?)["']`, 'i'),
    new RegExp(`href=["'](/bolum/[^"']*-${sezon}-sezon-${bolum}-bolum(?:-[^"']*)?/?)["']`, 'i'),
    new RegExp(`href=["'](https?://[^"']*/[^"']*sezon-${sezon}[^"']*bolum-${bolum}[^"']*)["']`, 'i'),
  ];
  for (const re of kaliplar) {
    const m = html.match(re);
    if (m?.[1]) {
      return m[1].startsWith('http') ? m[1] : `${kok}${m[1]}`;
    }
  }
  return '';
}

async function hlsDogrula(m3u8Url, headers, xSpFn = null) {
  try {
    const h1 = xSpFn ? { ...headers, 'X-Sp': xSpFn() } : headers;
    const pl = await metinAl(m3u8Url, {
      ref: headers.Referer || '',
      ms: 7000,
      basliklar: h1,
    });
    if (!/#EXTM3U/.test(String(pl || '').slice(0, 300))) return null;

    let medyaUrl = m3u8Url;
    let medyaPl = pl;
    if (/#EXT-X-STREAM-INF/i.test(pl)) {
      const alt = ilkAltAdres(pl, m3u8Url);
      if (!alt) return null;
      const h2 = xSpFn ? { ...headers, 'X-Sp': xSpFn() } : headers;
      const altPl = await metinAl(alt, {
        ref: headers.Referer || '',
        ms: 6000,
        basliklar: h2,
      });
      if (!/#EXTM3U/.test(String(altPl || '').slice(0, 300))) return null;
      medyaUrl = alt;
      medyaPl = altPl;
    }

    const ilkParca = ilkAltAdres(medyaPl, medyaUrl);
    if (!ilkParca) return null;
    const segHeaders = { ...headers, Range: 'bytes=0-1023' };
    delete segHeaders['X-Cp-Sp-Seed'];
    const r = await fetch(ilkParca, {
      headers: segHeaders,
      signal: zamanAsimi(7000),
    });
    if (!r.ok && r.status !== 206) return null;
    const ct = String(r.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) return null;
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length < 16) return null;

    return { pl, kalite: kaliteEtiket(pl) || '1080p' };
  } catch (_) {
    return null;
  }
}

async function mp4Dogrula(mp4Url, headers) {
  try {
    const r = await fetch(mp4Url, {
      headers: { ...headers, Range: 'bytes=0-1023' },
      signal: zamanAsimi(7000),
    });
    if (!r.ok && r.status !== 206) return false;
    const ct = String(r.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) return false;
    const buf = new Uint8Array(await r.arrayBuffer());
    return buf.length >= 16;
  } catch (_) {
    return false;
  }
}

/* SetPlay / FastPlay köprüsünü ve canlı manifest + ilk segmentini doğrular. */
async function setplayCoz(bridgeUrl, pageUrl, partHint = '') {
  const bh = await metinAl(bridgeUrl, { ref: pageUrl, ms: 8000, basliklar: { 'User-Agent': UA } });
  if (!bh || engelMi(bh)) return null;

  let origin = '';
  try { origin = new URL(bridgeUrl).origin; } catch (_) {}

  const cerceveM = bh.match(/SPG\.cerceve\("b2",\s*"([^"]+)",\s*"([^"]+)"\)/);
  let fastplayUrl = cerceveM ? xorCoz(cerceveM[1], cerceveM[2])[0] : '';
  let fh = '';
  if (fastplayUrl && /^https?:\/\//i.test(fastplayUrl)) {
    fh = await metinAl(fastplayUrl, {
      ref: origin ? `${origin}/` : pageUrl,
      ms: 9000,
      basliklar: { 'User-Agent': UA },
    });
  } else if (/window\.SPG_A\s*=/.test(bh) && /(?:stream|src)\s*:\s*["'][^"']+["']/.test(bh)) {
    fastplayUrl = bridgeUrl;
    fh = bh;
  }
  if (!fh || engelMi(fh)) return null;

  let fastOrigin = '';
  try { fastOrigin = new URL(fastplayUrl).origin; } catch (_) {}

  const spgM = fh.match(/window\.SPG_A\s*=\s*(\{[^;]+\});/);
  const srcM = fh.match(/stream\s*:\s*"([^"]+)"/) || fh.match(/src\s*:\s*"([^"]+)"/);
  if (!spgM || !srcM) return null;

  let spg;
  try { spg = JSON.parse(spgM[1]); } catch (_) { return null; }
  if (!spg?.sp) return null;

  let manifestUrl = '';
  try { manifestUrl = new URL(srcM[1], fastplayUrl).toString(); } catch (_) { return null; }

  let rawSubs = [];
  const tracksM = fh.match(/tracks\s*:\s*(\[[\s\S]*?\]),/) || fh.match(/subtitles\s*:\s*(\[[\s\S]*?\]),\s*\n/);
  if (tracksM) {
    try { rawSubs = JSON.parse(tracksM[1]); } catch (_) {}
  }

  const ref = fastOrigin ? `${fastOrigin}/` : 'https://fastplay.mom/';
  const baseHeaders = {
    Accept: '*/*',
    'User-Agent': UA,
    Referer: ref,
    Origin: fastOrigin || 'https://fastplay.mom',
  };
  const dogrulama = await hlsDogrula(manifestUrl, baseHeaders, () => xSpUret(spg.sp, spg.spT));
  if (!dogrulama) return null;

  const meta = dilVeAltyaziKur(dogrulama.pl, rawSubs, partHint);
  return {
    url: manifestUrl,
    format: 'm3u8',
    kalite: dogrulama.kalite,
    headers: {
      Referer: ref,
      Origin: fastOrigin || 'https://fastplay.mom',
      'User-Agent': UA,
      'X-Cp-Sp-Seed': spg.sp,
      Accept: '*/*',
    },
    ...meta,
  };
}

/* SetPlay dışındaki genel gömülü oynatıcılar için doğrudan m3u8/mp4 çıkarımı. */
async function genelEmbedCoz(embedUrl, pageUrl, partHint = '') {
  const html = await metinAl(embedUrl, { ref: pageUrl, ms: 8000, basliklar: { 'User-Agent': UA } });
  if (!html || engelMi(html)) return null;

  let origin = '';
  try { origin = new URL(embedUrl).origin; } catch (_) {}
  const headers = {
    'User-Agent': UA,
    Referer: origin ? `${origin}/` : pageUrl,
    Origin: origin || new URL(pageUrl).origin,
    Accept: '*/*',
  };

  let adayUrl = (html.match(/https?:\/\/[^"'\s\\]+\.m3u8[^"'\s\\]*/i) || [])[0] || '';
  if (!adayUrl) {
    const cozulmus = sayfaKoduCoz(html, { kok: origin });
    if (cozulmus?.url) adayUrl = cozulmus.url;
  }
  if (!adayUrl) {
    adayUrl = (html.match(/https?:\/\/[^"'\s\\]+\.mp4[^"'\s\\]*/i) || [])[0] || '';
  }
  if (!adayUrl || !/^https?:\/\//i.test(adayUrl)) return null;

  if (/\.m3u8/i.test(adayUrl)) {
    const dogrulama = await hlsDogrula(adayUrl, headers);
    if (!dogrulama) return null;
    const meta = dilVeAltyaziKur(dogrulama.pl, [], partHint);
    return { url: adayUrl, format: 'm3u8', kalite: dogrulama.kalite, headers, ...meta };
  }

  const ok = await mp4Dogrula(adayUrl, headers);
  if (!ok) return null;
  const meta = dilVeAltyaziKur('', [], partHint);
  return { url: adayUrl, format: 'mp4', kalite: '1080p', headers, ...meta };
}

function oynaticiSecenekleriCikar(pageHtml) {
  const secenekler = [];
  const gorulen = new Set();

  const varsayilanPostId = pageHtml.match(/postid-(\d+)/)?.[1]
    || pageHtml.match(/data-post-id=["'](\d+)["']/i)?.[1]
    || pageHtml.match(/data-id=["'](\d+)["']/i)?.[1]
    || '';

  for (const m of pageHtml.matchAll(/<a[^>]*data-player-name=["']([^"']+)["'][^>]*>/gi)) {
    const tag = m[0];
    const postId = (tag.match(/data-post-id=["'](\d+)["']/i) || [])[1] || varsayilanPostId;
    const name = m[1];
    const part = (tag.match(/data-part(?:-key)?=["']([^"']*)["']/i) || [])[1] || '';
    const anahtar = `${postId}|${name}|${part}`;
    if (!postId || gorulen.has(anahtar)) continue;
    gorulen.add(anahtar);
    secenekler.push({ postId, name, part });
  }

  if (!secenekler.length && varsayilanPostId) {
    secenekler.push({ postId: varsayilanPostId, name: 'SetPlay', part: '' });
  }
  return secenekler;
}

export async function getStreams(kimlik, tur = 'movie', sezon = 1, bolum = 1) {
  const tip = String(tur || '').toLowerCase() === 'tv' ? 'tv' : 'movie';
  const kok = await canliKokBul();
  const sNo = +sezon || 1;
  const bNo = +bolum || 1;

  const bilgi = await tmdbBilgi(kimlik, tip);
  const bulunanUrl = await sayfaBul(kok, tip, bilgi, kimlik);
  if (!bulunanUrl) return [];

  const targetUrl = tip === 'tv'
    ? await bolumUrlBul(kok, bulunanUrl, sNo, bNo)
    : bulunanUrl;
  if (!targetUrl) return [];

  const pageHtml = await metinAl(targetUrl, { ref: `${kok}/`, ms: 8000, basliklar: { 'User-Agent': UA } });
  if (!pageHtml || engelMi(pageHtml)) return [];

  const nonce = pageHtml.match(/videoAjax\s*=\s*\{[^}]*nonce['"]?\s*:\s*['"]([^'"]+)['"]/)?.[1]
    || pageHtml.match(/nonces:\s*\{[^}]*video:\s*"([^"]+)"/)?.[1];
  if (!nonce) return [];

  const players = oynaticiSecenekleriCikar(pageHtml);
  if (!players.length) return [];

  const sonuc = [];
  const gorulenUrl = new Set();

  for (const p of players.slice(0, 6)) {
    try {
      const ar = await fetch(`${kok}/wp-admin/admin-ajax.php`, {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: targetUrl,
          Origin: kok,
        },
        body: new URLSearchParams({
          action: 'get_video_url',
          nonce,
          post_id: p.postId,
          player_name: p.name,
          part_key: p.part,
        }).toString(),
        signal: zamanAsimi(8000),
      });
      if (!ar.ok) continue;
      const aj = await ar.json().catch(() => null);
      const bridgeUrl = aj?.data?.url || aj?.data?.stream?.url || '';
      if (!bridgeUrl || !/^https?:\/\//i.test(bridgeUrl)) continue;

      const cozum = /setplay|fastplay/i.test(bridgeUrl) || /setplay/i.test(p.name)
        ? await setplayCoz(bridgeUrl, targetUrl, p.part)
        : await genelEmbedCoz(bridgeUrl, targetUrl, p.part);

      if (!cozum?.url || gorulenUrl.has(cozum.url)) continue;
      gorulenUrl.add(cozum.url);

      sonuc.push({
        name: AD,
        title: `${AD} Sunucu ${sonuc.length + 1} · ${cozum.kalite} · ${cozum.dilEtiketi}`,
        url: cozum.url,
        quality: cozum.kalite,
        format: cozum.format,
        isHls: cozum.format === 'm3u8',
        isDirectVideo: true,
        oncedenDogrulandi: true,
        diller: cozum.diller,
        trSes: cozum.trSes,
        trAltyazi: cozum.trAltyazi,
        dilDurumu: cozum.dilDurumu,
        headers: cozum.headers,
        ...(cozum.subtitles?.length ? { subtitles: cozum.subtitles } : {}),
      });
    } catch (_) {}
  }

  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
