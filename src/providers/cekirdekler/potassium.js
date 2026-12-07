/* ==========================================================================
   CinePulse — "Potassium" çekirdeği (birinci taraf, bağımlılıksız) — film + TV
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca canlı doğrulanmış doğrudan akış (.m3u8) üretir;
   gömülü oynatıcı veya iframe URL'si ASLA döndürmez.

   Akış:
     • Arama: GET {kok}/wp-admin/admin-ajax.php?action=stf_live_search&keyword=...
       (IMDb ID ve başlık aramasını destekler)
     • Dizi ise /dizi/{slug}/ sayfasından S{sezon} B{bolum} /bolum/... bağlantısı
     • Sayfa HTML'inden `nonces.video`, `postid-{id}`, `data-player-name`
     • POST {kok}/wp-admin/admin-ajax.php (action=get_video_url) → setplay köprüsü
     • Köprüdeki SPG.cerceve XOR çözümlenir → fastplay manifest + SPG_A (X-Sp)
     • Canlı doğrulama: master + ilk medya listesi + ilk segment (200/206)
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
  m3u8AudioSatiriTrMi,
} from '../ortakCekirdek.js';
import { alanAdaylari, alanYaniti } from '../alanlar.js';

const AD = 'Potassium';
const VARSAYILAN_KOK = 'https://www.setfilmizle.ltd';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const norm = (s) => sadeles(String(s || '')).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

function kokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli) return String(canli).replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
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

/* Canlı arama ile en uygun film/dizi sayfasını bulur. */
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
  let enIyiDil = '';
  let enYuksek = 0;

  for (const q of adaylar) {
    const araUrl = `${kok}/wp-admin/admin-ajax.php?action=stf_live_search&keyword=${encodeURIComponent(q)}`;
    const veri = await jsonAl(araUrl, { ref: `${kok}/`, ms: 6000, basliklar: { 'User-Agent': UA } });
    if (!veri || typeof veri !== 'object' || veri.error) continue;

    for (const item of Object.values(veri)) {
      const url = String(item?.url || '');
      if (!url.includes(hedefTur)) continue;
      const dil = String(item?.extra?.dil || '');

      if (/^tt\d+$/i.test(q)) {
        return { url, dilNotu: dil };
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
        enIyiDil = dil;
      }
    }
    if (enYuksek >= 9) break;
  }

  return enYuksek >= 4 ? { url: enIyiUrl, dilNotu: enIyiDil } : null;
}

/* Dizi ana sayfasından hedef sezon & bölüm URL'sini bulur. */
async function bolumUrlBul(kok, diziUrl, sezon, bolum) {
  const html = await metinAl(diziUrl, { ref: `${kok}/`, ms: 7000, basliklar: { 'User-Agent': UA } });
  if (!html) return '';
  const re = new RegExp(`href=["'](https?://[^"']*/bolum/[^"']*-${sezon}-sezon-${bolum}-bolum/?)["']`, 'i');
  const m = html.match(re);
  if (m?.[1]) return m[1];
  const rel = new RegExp(`href=["'](/bolum/[^"']*-${sezon}-sezon-${bolum}-bolum/?)["']`, 'i');
  const rm = html.match(rel);
  return rm?.[1] ? `${kok}${rm[1]}` : '';
}

/* #EXT-X-MEDIA ses rayları + harici altyazılardan dil/altyazı alanlarını kurar. */
function dilVeAltyaziKur(pl, rawSubs = [], sayfaDilNotu = '') {
  const subtitles = [];
  for (const s of rawSubs) {
    const url = String(s?.file || s?.url || '');
    if (!/^https?:\/\//i.test(url) || s?.kind === 'thumbnails') continue;
    const rawLang = String(s?.lang || '').toLowerCase();
    const lang = rawLang.startsWith('tur') || rawLang === 'tr' ? 'tr' : (rawLang.startsWith('eng') || rawLang === 'en' ? 'en' : rawLang);
    if (lang !== 'tr' && lang !== 'en') continue;
    const label = s?.label || (lang === 'tr' ? 'Türkçe Altyazı' : 'İngilizce Altyazı');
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

  const trSes = sesler.some(
    m3u8AudioSatiriTrMi,
  ) || (sesler.length === 0 && /dublaj/i.test(String(sayfaDilNotu || '')) && !/altyaz/i.test(String(sayfaDilNotu || '')));
  const trAltyazi = subtitles.some((s) => s.lang === 'tr')
    || /#EXT-X-MEDIA:[^\n]*TYPE=SUBTITLES[^\n]*LANGUAGE="?(?:tr|tur)"?/i.test(String(pl || ''));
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

/* SetPlay köprüsünü ve fastplay manifest + ilk segmentini doğrular. */
async function setplayCoz(bridgeUrl, pageUrl, sayfaDilNotu = '') {
  const bh = await metinAl(bridgeUrl, { ref: pageUrl, ms: 7000, basliklar: { 'User-Agent': UA } });
  if (!bh) return null;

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
  } else if (/window\.SPG_A\s*=/.test(bh) && /src\s*:\s*"[^"]+"/.test(bh)) {
    // Doğrudan setplay.sbs/player/stfplay.php içinde gömülü STF_KOPRU + SPG_A durumu
    fastplayUrl = bridgeUrl;
    fh = bh;
  }
  if (!fh) return null;

  let fastOrigin = '';
  try { fastOrigin = new URL(fastplayUrl).origin; } catch (_) {}

  const spgM = fh.match(/window\.SPG_A\s*=\s*(\{[^;]+\});/);
  const srcM = fh.match(/src:\s*"([^"]+)"/);
  if (!spgM || !srcM) return null;

  let spg;
  try { spg = JSON.parse(spgM[1]); } catch (_) { return null; }
  if (!spg?.sp) return null;

  let manifestUrl = '';
  try { manifestUrl = new URL(srcM[1], fastplayUrl).toString(); } catch (_) { return null; }

  let rawSubs = [];
  const subsM = fh.match(/subtitles:\s*(\[[\s\S]*?\]),\s*\n/);
  if (subsM) {
    try { rawSubs = JSON.parse(subsM[1]); } catch (_) {}
  }

  const ref = fastOrigin ? `${fastOrigin}/` : 'https://fastplay.mom/';
  const xsp1 = xSpUret(spg.sp, spg.spT);
  const pl = await metinAl(manifestUrl, {
    ref,
    ms: 7000,
    basliklar: { Accept: '*/*', 'User-Agent': UA, 'X-Sp': xsp1 },
  });
  if (!/#EXTM3U/.test(String(pl).slice(0, 300))) return null;

  // İlk medya listesi + ilk segment doğrulaması (fresh X-Sp)
  let medyaUrl = manifestUrl;
  let medyaPl = pl;
  if (/#EXT-X-STREAM-INF/i.test(pl)) {
    const alt = ilkAltAdres(pl, manifestUrl);
    if (!alt) return null;
    const altPl = await metinAl(alt, {
      ref,
      ms: 6000,
      basliklar: { Accept: '*/*', 'User-Agent': UA, 'X-Sp': xSpUret(spg.sp, spg.spT) },
    });
    if (!/#EXTM3U/.test(String(altPl).slice(0, 300))) return null;
    medyaUrl = alt;
    medyaPl = altPl;
  }

  const ilkParca = ilkAltAdres(medyaPl, medyaUrl);
  if (!ilkParca) return null;
  try {
    const r = await fetch(ilkParca, {
      headers: { 'User-Agent': UA, Referer: ref, Range: 'bytes=0-1023' },
      signal: zamanAsimi(6000),
    });
    if (!r.ok && r.status !== 206) return null;
    const ct = String(r.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) return null;
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length < 16) return null;
  } catch (_) {
    return null;
  }

  const meta = dilVeAltyaziKur(pl, rawSubs, sayfaDilNotu);
  return {
    url: manifestUrl,
    kalite: kaliteEtiket(pl) || '1080p',
    headers: {
      Referer: ref,
      'User-Agent': UA,
      'X-Cp-Sp-Seed': spg.sp,
      Accept: '*/*',
    },
    ...meta,
  };
}

export async function getStreams(kimlik, tur = 'movie', sezon = 1, bolum = 1) {
  const tip = String(tur || '').toLowerCase() === 'tv' ? 'tv' : 'movie';
  const adaylar = alanAdaylari(AD);
  const kokler = adaylar.length ? adaylar : [kokAl()];
  const sNo = +sezon || 1;
  const bNo = +bolum || 1;

  const bilgi = await tmdbBilgi(kimlik, tip);
  for (const kok of kokler) {
    const sonuc = await tekKokTara(kok, tip, bilgi, kimlik, sNo, bNo);
    if (sonuc.length) return sonuc;
  }
  return [];
}

async function tekKokTara(kok, tip, bilgi, kimlik, sNo, bNo) {
  const bulunan = await sayfaBul(kok, tip, bilgi, kimlik);
  if (!bulunan?.url) return [];

  const targetUrl = tip === 'tv'
    ? await bolumUrlBul(kok, bulunan.url, sNo, bNo)
    : bulunan.url;
  if (!targetUrl) return [];

  const pageHtml = await metinAl(targetUrl, { ref: `${kok}/`, ms: 7000, basliklar: { 'User-Agent': UA } });
  if (!pageHtml) return [];
  const sayfaDilNotu = bulunan.dilNotu || (
    /türkçe dublaj/i.test(pageHtml) && !/türkçe altyazı/i.test(pageHtml) ? 'Türkçe Dublaj' : ''
  );

  const nonce = pageHtml.match(/nonces:\s*\{[^}]*video:\s*"([^"]+)"/)?.[1];
  const postId = pageHtml.match(/postid-(\d+)/)?.[1] || pageHtml.match(/data-id="(\d+)"/)?.[1];
  if (!nonce || !postId) return [];

  const players = [...pageHtml.matchAll(/data-player-name="([^"]+)"[^>]*data-part-key="([^"]*)"/gi)]
    .map((m) => ({ name: m[1], part: m[2] || '' }));
  if (!players.length) players.push({ name: 'SetPlay', part: '' });

  const sonuc = [];
  for (const p of players.slice(0, 4)) {
    try {
      const ar = await fetch(`${kok}/wp-admin/admin-ajax.php`, {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          Referer: targetUrl,
          Origin: kok,
        },
        body: new URLSearchParams({
          action: 'get_video_url',
          nonce,
          post_id: postId,
          player_name: p.name,
          part_key: p.part,
        }),
        signal: zamanAsimi(7000),
      });
      if (!ar.ok) continue;
      const aj = await ar.json().catch(() => null);
      const bridgeUrl = aj?.data?.stream?.url;
      if (!bridgeUrl) continue;

      const cozum = await setplayCoz(bridgeUrl, targetUrl, sayfaDilNotu);
      if (!cozum?.url) continue;

      sonuc.push({
        name: AD,
        title: `${AD} Sunucu ${sonuc.length + 1} · ${cozum.kalite} · ${cozum.dilEtiketi}`,
        url: cozum.url,
        quality: cozum.kalite,
        format: 'm3u8',
        isHls: true,
        isDirectVideo: true,
        oncedenDogrulandi: true,
        diller: cozum.diller,
        trSes: cozum.trSes,
        trAltyazi: cozum.trAltyazi,
        dilDurumu: cozum.dilDurumu,
        headers: cozum.headers,
        ...(cozum.subtitles.length ? { subtitles: cozum.subtitles } : {}),
      });
    } catch (_) {}
  }

  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
