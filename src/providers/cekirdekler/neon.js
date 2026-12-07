/* ==========================================================================
   CinePulse — "Neon" çekirdeği (birinci taraf, bağımlılıksız) — FİLM + DİZİ
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca canlı doğrulanmış doğrudan akış (.m3u8 / .mp4)
   üretir; gömülü oynatıcı veya iframe ASLA döndürmez.
     • Arama: GET {kok}/api/search?q=<metin> → JSON { results:[...] }
       (başlık + yıl + content_type doğrulamalı puanlama).
     • Film: GET {kok}/film/{slug} RSC/HTML içinden `parts` ve
       `embed_player_url_1..3` adresleri çıkarılır.
     • Dizi: GET {kok}/api/series/{slug}/details → `seasonsWithEpisodes`
       (yedek: GET {kok}/dizi/{slug}/sezon-{S}/bolum-{E}).
     • Oynatıcı çözümü:
       - bePlayer (CryptoJS OpenSSL AES-256-CBC / EVP_BytesToKey MD5)
         → doğrudan HLS (`video_location`) + harici VTT altyazılar (`strSubtitles`).
       - Genel yedek: `sifreCoz` / `rplayerPaketiCoz` / düz .m3u8-.mp4.
     • Canlı doğrulama: HLS manifest (#EXTM3U) veya MP4 Range yoklanır;
       `#EXT-X-MEDIA:TYPE=AUDIO` ses rayları okunur, ölü yayın elenir.
   ========================================================================== */

import {
  metinAl,
  jsonAl,
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugPuani,
  yilUyar,
  m3u8eCevir,
  kaliteEtiket,
  ilki,
  rplayerPaketiCoz,
  m3u8AudioSatiriTrMi,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';
import { sifreCoz } from '../kodCozler.js';
import {
  resolvePageInNativeWebView,
  hasNativeWebViewResolver,
} from '../../services/platform/androidWebViewResolver.js';

const AD = 'Neon';
const VARSAYILAN_KOK = 'https://dizifilmizle.to';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const norm = (s) => sadeles(String(s || ''))
  .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
  .replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&quot;/g, '"')
  .replace(/[^a-z0-9 ]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const kacisCoz = (s) => String(s || '')
  .replace(/\\u0026/gi, '&')
  .replace(/\\u002f/gi, '/')
  .replace(/\\u003d/gi, '=')
  .replace(/\\\//g, '/')
  .replace(/&amp;/g, '&');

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
  const kucuk = s.slice(0, 6000).toLowerCase();
  if (/^\s*[[{]/.test(kucuk) || kucuk.startsWith('#extm3u')) return false;
  if (/^\s*(access denied|404 not found)\s*$/i.test(kucuk)) return true;
  return [
    'just a moment', 'attention required', 'checking your browser',
    'enable javascript and cookies', 'verifying you are human',
    'cf-chl', 'cf_chl_', 'you have been blocked', 'ddos-guard',
    'error 1020', 'error 1015', 'too many requests',
  ].some((i) => kucuk.includes(i));
}

async function sayfaAc(adres, { ref = '', ms = 9000, json = false } = {}) {
  const govde = await metinAl(adres, {
    ref: ref || undefined,
    ms,
    basliklar: {
      'User-Agent': UA,
      Accept: json ? 'application/json, text/plain, */*' : 'text/html,application/xhtml+xml,*/*',
    },
  });
  if (!engelMi(govde)) return govde;
  if (!hasNativeWebViewResolver()) return '';
  try {
    const cozum = await resolvePageInNativeWebView(adres, { timeoutMs: 20000, media: false, referer: ref });
    if (!cozum?.ok) return '';
    let ham = /^\s*[[{]/.test(String(cozum.text || '')) ? String(cozum.text) : String(cozum.html || '');
    if (json && !/^\s*[[{]/.test(ham)) {
      const pre = ham.match(/<pre\b[^>]*>([\s\S]*?)<\/pre>/i)?.[1];
      if (pre) ham = pre.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#0?39;/g, "'");
    }
    return engelMi(ham) ? '' : ham;
  } catch (_) {
    return '';
  }
}

/* ── Saf JS MD5 + EVP_BytesToKey + AES-256-CBC (WebCrypto + saf JS yedek) ─ */

const MD5_S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];
const MD5_K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 0x100000000) >>> 0);

function md5Bayt(girdi) {
  const len = girdi.length;
  const padLen = ((len + 8) >>> 6 << 6) + 64;
  const buf = new Uint8Array(padLen);
  buf.set(girdi);
  buf[len] = 0x80;
  const bitLen = len * 8;
  buf[padLen - 8] = bitLen & 0xff;
  buf[padLen - 7] = (bitLen >>> 8) & 0xff;
  buf[padLen - 6] = (bitLen >>> 16) & 0xff;
  buf[padLen - 5] = (bitLen >>> 24) & 0xff;
  buf[padLen - 4] = Math.floor(bitLen / 0x100000000) & 0xff;

  let a0 = 0x67452301;
  let b0 = 0xefcdab89;
  let c0 = 0x98badcfe;
  let d0 = 0x10325476;
  const M = new Uint32Array(16);

  for (let off = 0; off < padLen; off += 64) {
    for (let j = 0; j < 16; j += 1) {
      const k = off + j * 4;
      M[j] = buf[k] | (buf[k + 1] << 8) | (buf[k + 2] << 16) | (buf[k + 3] << 24);
    }
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i += 1) {
      let F, g;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) & 15; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) & 15; }
      else { F = C ^ (B | ~D); g = (7 * i) & 15; }
      const sum = (A + F + MD5_K[i] + M[g]) >>> 0;
      const rot = (sum << MD5_S[i]) | (sum >>> (32 - MD5_S[i]));
      A = D; D = C; C = B; B = (B + rot) >>> 0;
    }
    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }
  const out = new Uint8Array(16);
  [a0, b0, c0, d0].forEach((v, idx) => {
    out[idx * 4] = v & 0xff;
    out[idx * 4 + 1] = (v >>> 8) & 0xff;
    out[idx * 4 + 2] = (v >>> 16) & 0xff;
    out[idx * 4 + 3] = (v >>> 24) & 0xff;
  });
  return out;
}

function evpBytesToKey(parolaBayt, tuzBayt, keyLen = 32, ivLen = 16) {
  const parcalar = [];
  let toplam = 0;
  let onceki = new Uint8Array(0);
  while (toplam < keyLen + ivLen) {
    const blok = new Uint8Array(onceki.length + parolaBayt.length + (tuzBayt ? tuzBayt.length : 0));
    blok.set(onceki, 0);
    blok.set(parolaBayt, onceki.length);
    if (tuzBayt) blok.set(tuzBayt, onceki.length + parolaBayt.length);
    onceki = md5Bayt(blok);
    parcalar.push(onceki);
    toplam += onceki.length;
  }
  const hepsi = new Uint8Array(toplam);
  let p = 0;
  for (const parca of parcalar) { hepsi.set(parca, p); p += parca.length; }
  return { key: hepsi.slice(0, keyLen), iv: hepsi.slice(keyLen, keyLen + ivLen) };
}

const hexToBayt = (hex) => {
  const h = String(hex || '').replace(/[^0-9a-f]/gi, '');
  const out = new Uint8Array(h.length >> 1);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
};

const b64ToBayt = (b64) => {
  const s = String(b64 || '').replace(/[\r\n\s]/g, '');
  if (typeof atob === 'function') {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  }
  return Uint8Array.from(Buffer.from(s, 'base64'));
};

async function cryptoJsAesCoz(jsonStr, parola) {
  let j;
  try { j = JSON.parse(jsonStr); } catch (_) { return null; }
  if (!j?.ct || !parola) return null;

  const ct = b64ToBayt(j.ct);
  const tuz = j.s ? hexToBayt(j.s) : null;
  const parolaBayt = new TextEncoder().encode(parola);
  const { key, iv: turetilenIv } = evpBytesToKey(parolaBayt, tuz, 32, 16);
  const iv = j.iv ? hexToBayt(j.iv) : turetilenIv;

  if (typeof crypto !== 'undefined' && crypto.subtle) {
    try {
      const k = await crypto.subtle.importKey('raw', key, { name: 'AES-CBC' }, false, ['decrypt']);
      const duz = await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, k, ct);
      return JSON.parse(new TextDecoder().decode(duz));
    } catch (_) {
      return null;
    }
  }
  return null;
}

/* ── Canlı yayın doğrulama ve dil çıkarımı ─────────────────────────────── */

async function hlsDogrula(url, referer) {
  const pl = await metinAl(url, {
    ms: 8000,
    basliklar: { 'User-Agent': UA, Accept: '*/*', Referer: referer },
  });
  if (!/#EXTM3U/.test(String(pl).slice(0, 300))) return null;
  const kalite = kaliteEtiket(pl) || '1080p';
  const sesSatirlari = String(pl).match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
  const diller = sesSatirlari
    .map((s) => (s.match(/NAME="([^"]+)"/i) || s.match(/LANGUAGE="([^"]+)"/i) || [])[1])
    .filter(Boolean);
  const trSes = sesSatirlari.some(
    m3u8AudioSatiriTrMi,
  );
  return { kalite, diller: [...new Set(diller)], trSes, sesSayisi: sesSatirlari.length };
}

async function mp4Dogrula(url, referer) {
  try {
    const r = await fetch(url, {
      headers: { 'User-Agent': UA, Referer: referer, Range: 'bytes=0-1023' },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(7000) : undefined,
    });
    if (!r.ok) return false;
    const ct = String(r.headers.get('content-type') || '').toLowerCase();
    return !ct.includes('text/html') && !ct.includes('text/plain') && !ct.includes('application/json');
  } catch (_) {
    return false;
  }
}

function dilSiniflandir(hlsBilgi, altVar, siteDilNotu) {
  const not = sadeles(siteDilNotu || '');
  const trSes = Boolean(hlsBilgi?.trSes || (hlsBilgi?.sesSayisi === 0 && not.includes('dublaj') && !not.includes('altyaz')));
  const trAltyazi = Boolean(altVar || not.includes('altyaz'));
  const ciftSes = (hlsBilgi?.sesSayisi || 0) > 1;

  const diller = [...(hlsBilgi?.diller || [])];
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

  return { dilDurumu, trSes, trAltyazi, diller, dilEtiketi };
}

/* ── İçerik arama ve eşleştirme ────────────────────────────────────────── */

async function icerikBul(adaylar, tur, hedefYil, kok) {
  const hedefTip = tur === 'tv' ? 'series' : 'movie';
  const normAdaylar = [...new Set(adaylar.map(norm).filter((t) => t.length >= 2))];
  const adayMap = new Map();

  for (const soru of adaylar.slice(0, 3)) {
    const veri = await jsonAl(`${kok}/api/search?q=${encodeURIComponent(soru)}`, {
      ref: `${kok}/`,
      ms: 7000,
      basliklar: { 'User-Agent': UA },
    });
    const liste = Array.isArray(veri?.results) ? veri.results : [];
    for (const k of liste) {
      if (k?.content_type && k.content_type !== hedefTip) continue;
      const slug = String(k?.slug || '').trim();
      if (!slug) continue;

      const yil = parseInt(String(k?.year || k?.start_year || ''), 10) || null;
      if (hedefYil && yil && Math.abs(yil - hedefYil) > 2) continue;

      const basliklar = [k?.original_title, k?.title].filter(Boolean);
      let enYuksekPuan = 0;
      for (const b of basliklar) {
        const nb = norm(b);
        const sp = slugPuani(b, adaylar);
        const tam = normAdaylar.includes(nb);
        const p = tam ? 10 : sp === 3 ? 9 : sp === 2 ? 6 : sp === 1 ? 3 : 0;
        if (p > enYuksekPuan) enYuksekPuan = p;
      }
      if (enYuksekPuan === 0) continue;
      if (hedefYil && yil && yilUyar(yil, hedefYil)) enYuksekPuan += 2;

      const onceki = adayMap.get(slug);
      if (!onceki || enYuksekPuan > onceki.puan) {
        adayMap.set(slug, {
          slug,
          puan: enYuksekPuan,
          dilNotu: String(k?.language_type || ''),
        });
      }
    }
    const maxP = Math.max(0, ...[...adayMap.values()].map((x) => x.puan));
    if (maxP >= 10) break;
  }

  return [...adayMap.values()]
    .filter((x) => x.puan >= 4)
    .sort((a, b) => b.puan - a.puan)
    .slice(0, 2);
}

/* ── Film ve dizi bölümünden oynatıcı adaylarını çıkarma ─────────────────── */

function filmOynaticilariAyikla(html, varsayilanDil) {
  const temiz = kacisCoz(html).replace(/\\"/g, '"');
  const adaylar = [];
  const gorulen = new Set();
  const ekle = (url, dil = '') => {
    const u = kacisCoz(url).trim();
    if (!/^https?:\/\//i.test(u) || gorulen.has(u)) return;
    gorulen.add(u);
    adaylar.push({ url: u, dil: dil || varsayilanDil });
  };

  // RSC/JSON içindeki `parts` dizisi
  const partsHam = ilki(temiz, /"parts"\s*:\s*(\[[\s\S]*?\])/);
  if (partsHam) {
    try {
      const parts = JSON.parse(partsHam);
      for (const p of Array.isArray(parts) ? parts : []) {
        if (p?.url) ekle(p.url, p.language || varsayilanDil);
      }
    } catch (_) {}
  }

  for (const m of temiz.matchAll(/"embed_player_url_\d"\s*:\s*"(https?:\/\/[^"]+)"/gi)) {
    ekle(m[1], varsayilanDil);
  }
  for (const m of temiz.matchAll(/https?:\/\/(?:[a-z0-9-]+\.)*vidmixi\.[a-z]+\/embed\/[a-zA-Z0-9_-]+/gi)) {
    ekle(m[0], varsayilanDil);
  }
  return adaylar;
}

async function bolumOynaticilari(slug, sNo, bNo, varsayilanDil, kok) {
  const adaylar = [];
  const gorulen = new Set();
  const ekle = (url) => {
    const u = kacisCoz(url).trim();
    if (!/^https?:\/\//i.test(u) || gorulen.has(u)) return;
    gorulen.add(u);
    adaylar.push({ url: u, dil: varsayilanDil });
  };

  const detay = await jsonAl(`${kok}/api/series/${encodeURIComponent(slug)}/details`, {
    ref: `${kok}/dizi/${slug}`,
    ms: 8000,
    basliklar: { 'User-Agent': UA },
  });
  const sezonlar = Array.isArray(detay?.data?.seasonsWithEpisodes) ? detay.data.seasonsWithEpisodes : [];
  const sezonObj = sezonlar.find((s) => Number(s?.season_number) === sNo);
  const bolumler = Array.isArray(sezonObj?.episodes) ? sezonObj.episodes : [];
  const bolumObj = bolumler.find((e) => Number(e?.episode_number) === bNo);

  if (bolumObj) {
    for (const k of ['embed_player_url_1', 'embed_player_url_2', 'embed_player_url_3']) {
      if (bolumObj[k]) ekle(bolumObj[k]);
    }
    if (Array.isArray(bolumObj.parts)) {
      for (const p of bolumObj.parts) if (p?.url) ekle(p.url);
    }
  }

  if (!adaylar.length) {
    const html = await sayfaAc(`${kok}/dizi/${slug}/sezon-${sNo}/bolum-${bNo}`, { ref: `${kok}/`, ms: 9000 });
    const temiz = kacisCoz(html);
    for (const m of temiz.matchAll(/"embed_player_url_\d"\s*:\s*"(https?:\/\/[^"]+)"/gi)) {
      ekle(m[1]);
    }
  }

  return adaylar;
}

/* ── Gömülü oynatıcıyı doğrulanmış doğrudan yayına çözme ───────────────── */

async function oynaticiCoz(embedUrl, siteRef, siteDilNotu) {
  const temizUrl = String(embedUrl || '').trim();
  if (!/^https?:\/\//i.test(temizUrl)) return null;

  let origin = 'https://vidmixi.com';
  try { origin = new URL(temizUrl).origin; } catch (_) {}

  const html = await sayfaAc(temizUrl, { ref: siteRef, ms: 9000 });
  if (!html) return null;

  // 0) dosyaload.com / bepeak <script id="dl-player-options" type="application/json">
  const dlOptM = html.match(/<script[^>]+id=["']dl-player-options["'][^>]*>([\s\S]*?)<\/script>/i);
  if (dlOptM) {
    try {
      const dlOpt = JSON.parse(dlOptM[1].trim());
      const hamKaynak = kacisCoz(dlOpt?.source || '').trim();
      if (hamKaynak) {
        const tamVideo = /^https?:\/\//i.test(hamKaynak)
          ? hamKaynak
          : `${origin}${hamKaynak.startsWith('/') ? '' : '/'}${hamKaynak}`;
        const akisUrl = m3u8eCevir(tamVideo);
        const subtitles = [];
        for (const t of Array.isArray(dlOpt?.tracks) ? dlOpt.tracks : []) {
          const dosya = kacisCoz(t?.file || '').trim();
          if (!dosya) continue;
          const subUrl = /^https?:\/\//i.test(dosya)
            ? dosya
            : `${origin}${dosya.startsWith('/') ? '' : '/'}${dosya}`;
          const lang = String(t?.language || 'tr').toLowerCase();
          const label = String(t?.label || (lang.startsWith('tr') ? 'Türkçe Altyazı' : 'Altyazı')).trim();
          subtitles.push({
            id: `sub_${lang}_${subtitles.length}`,
            label,
            lang,
            language: lang,
            title: label,
            name: label,
            url: subUrl,
          });
        }
        const altVar = subtitles.some((s) => s.lang.startsWith('tr') || /türk|turk|turkish/i.test(s.label));
        const ref = `${origin}/`;
        const hlsBilgi = await hlsDogrula(akisUrl, ref);
        if (hlsBilgi) {
          const dil = dilSiniflandir(hlsBilgi, altVar, siteDilNotu);
          return {
            url: akisUrl,
            format: 'm3u8',
            kalite: hlsBilgi.kalite,
            headers: { Referer: ref, Origin: origin, 'User-Agent': UA, Accept: '*/*' },
            subtitles,
            ...dil,
          };
        }
      }
    } catch (_) {}
  }

  // 1) bePlayer('<parola>', '<json>') (CryptoJS OpenSSL AES-256-CBC)
  const bp = html.match(/bePlayer\(\s*['"]([^'"]+)['"]\s*,\s*['"](\{[\s\S]*?\})['"]\s*(?:,|\))/);
  if (bp) {
    const cozulmus = await cryptoJsAesCoz(bp[2], bp[1]);
    const hamVideo = kacisCoz(cozulmus?.video_location || '');
    if (hamVideo) {
      const tamVideo = /^https?:\/\//i.test(hamVideo)
        ? hamVideo
        : `${origin}${hamVideo.startsWith('/') ? '' : '/'}${hamVideo}`;
      const akisUrl = m3u8eCevir(tamVideo);
      const mp4Mu = /\.mp4(\?|$)/i.test(akisUrl);

      const subtitles = [];
      if (Array.isArray(cozulmus?.strSubtitles)) {
        for (const s of cozulmus.strSubtitles) {
          const dosya = kacisCoz(s?.file || '').trim();
          if (!dosya) continue;
          const subUrl = /^https?:\/\//i.test(dosya)
            ? dosya
            : `${origin}${dosya.startsWith('/') ? '' : '/'}${dosya}`;
          const lang = String(s?.language || 'tr').toLowerCase();
          const label = String(s?.label || (lang.startsWith('tr') ? 'Türkçe Altyazı' : 'Altyazı')).trim();
          subtitles.push({
            id: `sub_${lang}_${subtitles.length}`,
            label,
            lang,
            language: lang,
            title: label,
            name: label,
            url: subUrl,
          });
        }
      }

      const altVar = subtitles.some((s) => s.lang.startsWith('tr') || /türk|turk|turkish/i.test(s.label));
      const ref = `${origin}/`;

      if (mp4Mu) {
        if (!(await mp4Dogrula(akisUrl, ref))) return null;
        const dil = dilSiniflandir(null, altVar, siteDilNotu);
        return {
          url: akisUrl,
          format: 'mp4',
          kalite: '1080p',
          headers: { Referer: ref, Origin: origin, 'User-Agent': UA, Accept: '*/*' },
          subtitles,
          ...dil,
        };
      }

      const hlsBilgi = await hlsDogrula(akisUrl, ref);
      if (!hlsBilgi) return null;
      const dil = dilSiniflandir(hlsBilgi, altVar, siteDilNotu);
      return {
        url: akisUrl,
        format: 'm3u8',
        kalite: hlsBilgi.kalite,
        headers: { Referer: ref, Origin: origin, 'User-Agent': UA, Accept: '*/*' },
        subtitles,
        ...dil,
      };
    }
  }

  // 2) Genel yedek çözücü (sifreCoz / rplayerPaketiCoz / düz m3u8)
  const temizHtml = kacisCoz(html);
  const yedekUrl = sifreCoz(html)
    || rplayerPaketiCoz(html, temizUrl)
    || (temizHtml.match(/https?:\/\/[^"'\s<>\\]+\.m3u8[^"'\s<>\\]*/i)?.[0] || '');
  if (!yedekUrl) return null;
  const akisUrl = m3u8eCevir(yedekUrl);
  const ref = `${origin}/`;
  const hlsBilgi = await hlsDogrula(akisUrl, ref);
  if (!hlsBilgi) return null;
  const dil = dilSiniflandir(hlsBilgi, false, siteDilNotu);
  return {
    url: akisUrl,
    format: 'm3u8',
    kalite: hlsBilgi.kalite,
    headers: { Referer: ref, Origin: origin, 'User-Agent': UA, Accept: '*/*' },
    subtitles: [],
    ...dil,
  };
}

/* ── Ana giriş noktası ──────────────────────────────────────────────────── */

export async function getStreams(kimlik, tur = 'movie', sezon = 1, bolum = 1) {
  const tip = tur === 'tv' ? 'tv' : 'movie';
  const bilgi = await tmdbBilgi(kimlik, tip);
  const adaylar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '').trim()];
  if (!adaylar.length) return [];

  const kok = kokAl();
  const sNo = +sezon || 1;
  const bNo = +bolum || 1;

  const icerikler = await icerikBul(adaylar, tip, bilgi?.yil || null, kok);
  if (!icerikler.length) return [];

  const sonuc = [];
  const gorulenUrl = new Set();

  for (const icerik of icerikler) {
    const sayfaRef = tip === 'tv'
      ? `${kok}/dizi/${icerik.slug}/sezon-${sNo}/bolum-${bNo}`
      : `${kok}/film/${icerik.slug}`;

    let oynaticilar = [];
    if (tip === 'tv') {
      oynaticilar = await bolumOynaticilari(icerik.slug, sNo, bNo, icerik.dilNotu, kok);
    } else {
      const fHtml = await sayfaAc(sayfaRef, { ref: `${kok}/`, ms: 9000 });
      if (fHtml) oynaticilar = filmOynaticilariAyikla(fHtml, icerik.dilNotu);
    }

    if (!oynaticilar.length) continue;

    const cozumler = await Promise.all(
      oynaticilar.slice(0, 6).map((o) => oynaticiCoz(o.url, sayfaRef, o.dil).catch(() => null)),
    );

    for (const c of cozumler) {
      if (!c?.url || gorulenUrl.has(c.url)) continue;
      gorulenUrl.add(c.url);
      const format = c.format || 'm3u8';
      const kalite = c.kalite || '1080p';
      sonuc.push({
        name: AD,
        title: `${AD} Sunucu ${sonuc.length + 1} · ${kalite} · ${c.dilEtiketi}`,
        url: c.url,
        quality: kalite,
        format,
        isHls: format === 'm3u8',
        isDirectVideo: true,
        oncedenDogrulandi: true,
        diller: c.diller,
        trSes: c.trSes,
        trAltyazi: c.trAltyazi,
        dilDurumu: c.dilDurumu,
        headers: c.headers,
        ...(c.subtitles?.length ? { subtitles: c.subtitles } : {}),
      });
    }

    if (sonuc.length) break;
  }

  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
