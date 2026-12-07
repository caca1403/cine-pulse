/* ==========================================================================
   CinePulse — "Zinc" çekirdeği (birinci taraf, bağımlılıksız) — ÇİZGİ DİZİ / DİZİ / FİLM
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca canlı doğrulanmış doğrudan HLS (.m3u8) veya MP4
   akışları üretir; gömülü oynatıcı veya iframe URL'si ASLA döndürmez.
   ========================================================================== */

import {
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugPuani,
  yilUyar,
  kaliteEtiket,
  zamanAsimi,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Zinc';
const VARSAYILAN_KOK = 'https://a.psrectv80.xyz';
const SW_KEY = '4F5A9C3D9A86FA54EACEDDD635185/c3c5bd17-e37b-4b94-a944-8a3688a30452';
const HMAC_KEY = '3508611138826751fdf77beaa6f93eb93fd27e6a5acb910e7aad22665513dd6e';
const APP_VER = '110';
const CLIENT_ID = 'rectv-android';
const AKIS_BASLIK = { 'User-Agent': 'googleusercontent', Referer: 'https://twitter.com/' };

let _nonceCache = { token: '', ts: 0 };

function kokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli) return String(canli).replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
}

const norm = (s) => sadeles(String(s || ''))
  .replace(/[^a-z0-9 ]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

function baslikParcalari(ham) {
  const s = String(ham || '').trim();
  const parcalar = [s];
  for (const sep of [' - ', ' | ', ' / ', ': ']) {
    if (s.includes(sep)) {
      for (const p of s.split(sep)) {
        const t = p.trim();
        if (t.length >= 2) parcalar.push(t);
      }
    }
  }
  const parantezsiz = s.replace(/\(\d{4}\)/g, '').trim();
  if (parantezsiz && parantezsiz !== s) parcalar.push(parantezsiz);
  return [...new Set(parcalar.map(norm).filter((x) => x.length >= 2))];
}

function hexOf(buf) {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(metin) {
  const bytes = new TextEncoder().encode(String(metin || ''));
  return hexOf(await crypto.subtle.digest('SHA-256', bytes));
}

async function hmacSha256Hex(anahtar, mesaj) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(anahtar),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(mesaj));
  return hexOf(sig);
}

function rastgeleUuid() {
  try {
    if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
  } catch (_) {}
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

async function fetchDenemeli(url, secenekler = {}, { deneme = 3, ms = 9000 } = {}) {
  for (let i = 0; i < deneme; i++) {
    try {
      return await fetch(url, { ...secenekler, signal: zamanAsimi(ms) });
    } catch (_) {
      if (i < deneme - 1) await new Promise((r) => setTimeout(r, 150 * (i + 1)));
    }
  }
  return null;
}

async function nonceAl(kok) {
  const r = await fetchDenemeli(`${kok}/api/attest/nonce`, {
    headers: { 'User-Agent': 'googleusercontent' },
  }, { deneme: 3, ms: 6000 });
  if (!r || !r.ok) return '';
  const j = await r.json().catch(() => null);
  return j?.nonce ? String(j.nonce) : '';
}

async function imzaliJson(kok, path) {
  if (typeof crypto === 'undefined' || !crypto.subtle) return null;
  for (let i = 0; i < 3; i++) {
    try {
      const [authNonce, bodyHash] = await Promise.all([nonceAl(kok), sha256Hex('')]);
      const ts = String(Math.floor(Date.now() / 1000));
      const reqNonce = rastgeleUuid();
      const sig = await hmacSha256Hex(HMAC_KEY, `GET\n${path}\n${ts}\n${reqNonce}\n${bodyHash}`);
      const r = await fetchDenemeli(`${kok}${path}`, {
        headers: {
          'User-Agent': 'googleusercontent',
          Referer: 'https://twitter.com/',
          'X-Timestamp': ts,
          'X-Nonce': reqNonce,
          'X-Signature': sig,
          'X-App-Version': APP_VER,
          'X-Client-Id': CLIENT_ID,
          Accept: 'application/json',
          ...(authNonce ? { Authorization: `Bearer ${authNonce}` } : {}),
        },
      }, { deneme: 2, ms: 9000 });
      if (!r) continue;
      if (r.status === 403 && i < 2) {
        await new Promise((r2) => setTimeout(r2, 150));
        continue;
      }
      if (!r.ok) return null;
      return await r.json().catch(() => null);
    } catch (_) {
      if (i < 2) await new Promise((r2) => setTimeout(r2, 150));
    }
  }
  return null;
}

function posterPuanla(poster, adaylarNorm, tur, hedefYil) {
  if (!poster || !poster.id) return -1;
  const pt = String(poster.type || '').toLowerCase();
  if (tur === 'tv' && pt !== 'serie' && pt !== 'tv') return -1;
  if (tur === 'movie' && pt !== 'movie') return -1;

  const parcalar = baslikParcalari(poster.title);
  if (!parcalar.length) return -1;

  const tamEslesme = parcalar.some((p) => adaylarNorm.includes(p));
  let maxSlug = 0;
  for (const p of parcalar) {
    const s = slugPuani(p, adaylarNorm);
    if (s > maxSlug) maxSlug = s;
  }
  if (!tamEslesme && maxSlug < 3) return -1;

  const pYil = Number(poster.year || 0);
  if (hedefYil && pYil && !yilUyar(pYil, hedefYil)) {
    if (!tamEslesme || Math.abs(pYil - hedefYil) > 2) return -1;
  }

  let skor = tamEslesme ? 100 : maxSlug * 10;
  if (norm(poster.title) === adaylarNorm[0] || parcalar[0] === adaylarNorm[0]) skor += 25;
  if (hedefYil && pYil && Math.abs(pYil - hedefYil) <= 1) skor += 15;
  // Tek parça tam ad ("Adventure Time") yan/devam ("Adventure Time: Distant Lands") önüne geçsin.
  if (parcalar.length === 1 && tamEslesme) skor += 10;
  return skor;
}

function sezonSayisi(baslik) {
  const s = String(baslik || '');
  const m = s.match(/(?:sezon|season)\s*(\d+)/i) || s.match(/(\d+)\s*\.\s*(?:s|sez)/i) || s.match(/\b(\d+)\b/);
  return m ? Number(m[1]) : 0;
}

function bolumSec(episodes, bNo) {
  if (!Array.isArray(episodes) || !episodes.length) return null;
  const tam = episodes.find((ep) => {
    const t = String(ep?.title || '');
    const m = t.match(/(?:b[oö]l[uü]m|episode|ep\.?)\s*(\d+)/i) || t.match(/^\s*(\d+)\b/);
    return m && Number(m[1]) === bNo;
  });
  return tam || episodes[bNo - 1] || null;
}

function dilMeta(etiket) {
  const s = String(etiket || '');
  const altyazi = /altyaz|sub/i.test(s) && !/dublaj/i.test(s);
  return altyazi
    ? { dilDurumu: 'altyazi', trSes: false, trAltyazi: true, diller: ['altyazi'], ek: 'Türkçe Altyazı' }
    : { dilDurumu: 'dublaj', trSes: true, trAltyazi: false, diller: ['dublaj'], ek: 'Türkçe Dublaj' };
}

function kaliteCikar(src, master = '') {
  const birlesik = `${master} ${src?.quality || ''} ${src?.size || ''}`;
  const m = kaliteEtiket(birlesik);
  if (m) return m;
  if (/\bfhd\b|1080/i.test(birlesik)) return '1080p';
  if (/\bhd\b|720/i.test(birlesik)) return '720p';
  return '720p';
}

function gercekAkisUrl(yanitUrl, hamUrl) {
  const u = String(yanitUrl || '').trim();
  if (!u) return hamUrl;
  if (/\/api\/(?:proxy|hls_proxy)|^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\/api\//i.test(u)) {
    return hamUrl;
  }
  return u;
}

async function kaynakDogrula(src, meta) {
  const url = String(src?.url || '').trim();
  if (!/^https?:\/\//i.test(url)) return null;
  const tip = String(src?.type || '').toLowerCase();
  const hls = tip === 'm3u8' || /\.m3u8(?:[?&#]|$)/i.test(url);

  try {
    if (hls) {
      const r = await fetchDenemeli(url, { headers: AKIS_BASLIK }, { deneme: 2, ms: 8000 });
      if (!r || !r.ok) return null;
      const body = await r.text();
      if (!/#EXTM3U/.test(body.slice(0, 400))) return null;
      const kal = kaliteCikar(src, body);
      return {
        name: AD,
        title: `${AD} ${kal} · ${meta.ek}`,
        displayName: `${AD} ${kal} · ${meta.ek}`,
        url: gercekAkisUrl(r.url, url),
        quality: kal,
        format: 'm3u8',
        isHls: true,
        isDirectVideo: true,
        oncedenDogrulandi: true,
        etiketler: ['cizgifilm', 'tv', 'film'],
        diller: meta.diller,
        trSes: meta.trSes,
        trAltyazi: meta.trAltyazi,
        dilDurumu: meta.dilDurumu,
        headers: AKIS_BASLIK,
        subtitles: [],
      };
    }

    if (tip === 'mp4' || /\.mp4(?:[?&#]|$)/i.test(url)) {
      const r = await fetchDenemeli(url, {
        headers: { ...AKIS_BASLIK, Range: 'bytes=0-1023' },
      }, { deneme: 2, ms: 8000 });
      if (!r || (!r.ok && r.status !== 206)) return null;
      const ct = String(r.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html') || ct.includes('application/json')) return null;
      const kal = kaliteCikar(src);
      return {
        name: AD,
        title: `${AD} ${kal} · ${meta.ek}`,
        displayName: `${AD} ${kal} · ${meta.ek}`,
        url: gercekAkisUrl(r.url, url),
        quality: kal,
        format: 'mp4',
        isHls: false,
        isDirectVideo: true,
        oncedenDogrulandi: true,
        etiketler: ['cizgifilm', 'tv', 'film'],
        diller: meta.diller,
        trSes: meta.trSes,
        trAltyazi: meta.trAltyazi,
        dilDurumu: meta.dilDurumu,
        headers: AKIS_BASLIK,
        subtitles: [],
      };
    }
  } catch (_) {}
  return null;
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1) {
  const normTur = String(tur || 'tv').toLowerCase() === 'movie' ? 'movie' : 'tv';
  let bilgi = await tmdbBilgi(kimlik, normTur);
  if (!bilgi && /^\d+$/.test(String(kimlik || '').trim())) {
    bilgi = await tmdbBilgi(kimlik, normTur);
  }
  const hamBasliklar = bilgi ? adayBasliklar(bilgi) : (/^\d+$/.test(String(kimlik || '').trim()) ? [] : [String(kimlik || '')]);
  const adaylarNorm = [...new Set(hamBasliklar.map(norm).filter((s) => s.length >= 2))];
  if (!adaylarNorm.length) return [];

  const kok = kokAl();
  const sorgular = [...new Set([bilgi?.orijinal, bilgi?.baslik, ...hamBasliklar].map((s) => String(s || '').trim()).filter((s) => s.length >= 2))].slice(0, 4);

  let enIyi = null;
  let enIyiSkor = -1;
  for (const q of sorgular) {
    const veri = await imzaliJson(kok, `/api/search/${encodeURIComponent(q)}/${SW_KEY}/`);
    const posters = Array.isArray(veri?.posters) ? veri.posters : [];
    for (const p of posters) {
      const sk = posterPuanla(p, adaylarNorm, normTur, bilgi?.yil);
      if (sk > enIyiSkor) {
        enIyiSkor = sk;
        enIyi = p;
      }
    }
    if (enIyiSkor >= 120) break;
  }
  if (!enIyi) return [];

  const adayKaynaklar = [];
  const gorulenUrl = new Set();
  const ekle = (src, sezonEtiket = '') => {
    const u = String(src?.url || '').trim();
    if (!u || gorulenUrl.has(u)) return;
    gorulenUrl.add(u);
    adayKaynaklar.push({
      src,
      meta: dilMeta(`${sezonEtiket} ${src?.title || ''}`),
    });
  };

  if (normTur === 'movie') {
    let kaynakListesi = Array.isArray(enIyi.sources) && enIyi.sources.length ? enIyi.sources : null;
    if (!kaynakListesi) {
      const detay = await imzaliJson(kok, `/api/movie/by/${enIyi.id}/${SW_KEY}/`);
      kaynakListesi = Array.isArray(detay?.sources) ? detay.sources : [];
    }
    for (const src of kaynakListesi.slice(0, 6)) {
      ekle(src, enIyi.title || '');
    }
  } else {
    const sezonlar = await imzaliJson(kok, `/api/season/by/serie/${enIyi.id}/${SW_KEY}/`);
    if (!Array.isArray(sezonlar) || !sezonlar.length) return [];
    const sNo = +sezon || 1;
    const bNo = +bolum || 1;
    let eslesenSezonlar = sezonlar.filter((sz) => sezonSayisi(sz?.title) === sNo);
    if (!eslesenSezonlar.length && sNo === 1 && !sezonlar.some((sz) => sezonSayisi(sz?.title) > 0)) {
      eslesenSezonlar = [sezonlar[0]];
    }
    for (const sz of eslesenSezonlar.slice(0, 4)) {
      const ep = bolumSec(sz?.episodes, bNo);
      if (!ep) continue;
      for (const src of (Array.isArray(ep.sources) ? ep.sources : []).slice(0, 4)) {
        ekle(src, `${sz.title || ''} ${ep.title || ''}`);
      }
    }
  }

  if (!adayKaynaklar.length) return [];
  const sonuc = (await Promise.all(adayKaynaklar.slice(0, 6).map(({ src, meta }) => kaynakDogrula(src, meta)))).filter(Boolean);
  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
