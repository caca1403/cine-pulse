/* ==========================================================================
   CinePulse — "Chromium" çekirdeği (birinci taraf, bağımlılıksız) — FİLM
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca canlı doğrulanmış (#EXTM3U + alt liste + ilk
   segment HTTP 200/206) doğrudan HLS akışı üretir; iframe ASLA döndürmez.
   ========================================================================== */

import {
  metinAl,
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugPuani,
  yilUyar,
  kaliteEtiket,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Chromium';
const VARSAYILAN_KOK = 'https://fullhdfilm.org';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function kokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli) return canli.replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
}

function zamanAsimi(ms) {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  const c = new AbortController();
  setTimeout(() => c.abort(), ms);
  return c.signal;
}

function entityCoz(s) {
  return String(s || '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)));
}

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

function aramaKartlariCikar(html, kok) {
  const kartlar = new Map();
  const re = /<a\b[^>]*class=["'][^"']*tv-afis[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  for (const m of String(html || '').matchAll(re)) {
    const tamTag = m[0];
    const url = m[1].startsWith('http') ? m[1] : `${kok}${m[1].startsWith('/') ? '' : '/'}${m[1]}`;
    if (!/\/film\//i.test(url) || kartlar.has(url)) continue;
    const titleAttr = tamTag.match(/\btitle=["']([^"']+)["']/i)?.[1] || '';
    const altTitle = m[2].match(/<strong[^>]*class=["'][^"']*ad[^"']*["'][^>]*>([\s\S]*?)<\/strong>/i)?.[1] || '';
    const baslik = entityCoz((titleAttr || altTitle).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (!baslik) continue;
    const metin = entityCoz(m[2].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    const yilM = metin.match(/\b((?:19|20)\d{2})\b/);
    const yil = yilM ? Number(yilM[1]) : null;
    kartlar.set(url, { url, baslik, yil });
  }
  return [...kartlar.values()];
}

async function fetchDenemeli(url, secenekler = {}, { deneme = 2, ms = 9000 } = {}) {
  for (let i = 0; i < deneme; i++) {
    try {
      return await fetch(url, { ...secenekler, signal: zamanAsimi(ms) });
    } catch (_) {
      if (i < deneme - 1) await new Promise((r) => setTimeout(r, 200 * (i + 1)));
    }
  }
  return null;
}

async function hlsDogrula(m3u8Url, headers) {
  try {
    const mr = await fetchDenemeli(m3u8Url, { headers }, { deneme: 2, ms: 9000 });
    if (!mr || !mr.ok) return null;
    const master = await mr.text();
    if (!/#EXTM3U/.test(master.slice(0, 300))) return null;

    const sesSatirlari = master.match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
    const trSes = sesSatirlari.some(
      (s) => /LANGUAGE="?(?:tr|tur)"?/i.test(s) || /NAME="[^"]*(?:türk|turk|dublaj|turkish)[^"]*"/i.test(s),
    );
    const hasOrigAudio = sesSatirlari.some(
      (s) => /LANGUAGE="?(?:en|eng|orj|orig)"?/i.test(s) || /NAME="[^"]*(?:ing|eng|orijinal|original)[^"]*"/i.test(s),
    );
    const kalite = kaliteEtiket(master) || '1080p';

    let childUrl = m3u8Url;
    let mediaPlaylist = master;
    if (/#EXT-X-STREAM-INF/i.test(master)) {
      const childRel = master.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
      if (!childRel) return null;
      childUrl = new URL(childRel, mr.url || m3u8Url).href;
      const cr = await fetchDenemeli(childUrl, { headers }, { deneme: 2, ms: 9000 });
      if (!cr || !cr.ok) return null;
      mediaPlaylist = await cr.text();
      if (!/#EXTM3U/.test(mediaPlaylist.slice(0, 300))) return null;
    }

    const segRel = mediaPlaylist.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
    if (!segRel) return null;
    const segUrl = new URL(segRel, childUrl).href;
    const sr = await fetchDenemeli(segUrl, { headers: { ...headers, Range: 'bytes=0-1023' } }, { deneme: 2, ms: 9000 });
    if (!sr || (!sr.ok && sr.status !== 206)) return null;

    return { kalite, trSes, hasOrigAudio };
  } catch (_) {
    return null;
  }
}

export async function getStreams(kimlik, tur = 'movie', _sezon = 1, _bolum = 1) {
  if (String(tur || 'movie').toLowerCase() !== 'movie') return [];

  let bilgi = await tmdbBilgi(kimlik, 'movie');
  if (!bilgi && /^\d+$/.test(String(kimlik || '').trim())) {
    bilgi = await tmdbBilgi(kimlik, 'movie');
  }
  const adaylar = bilgi ? adayBasliklar(bilgi) : (/^\d+$/.test(String(kimlik || '').trim()) ? [] : [String(kimlik || '').trim()]);
  if (!adaylar.length) return [];

  const kok = kokAl();
  const adayMap = new Map();
  for (const soru of adaylar.slice(0, 2)) {
    const html = await metinAl(`${kok}/?s=${encodeURIComponent(soru)}`, {
      ref: `${kok}/`,
      ms: 9000,
      deneme: 3,
      basliklar: { 'User-Agent': UA },
    });
    if (!html || engelMi(html)) continue;
    for (const k of aramaKartlariCikar(html, kok)) {
      const sp = slugPuani(k.baslik, adaylar);
      if (sp <= 0) continue;
      if (bilgi?.yil && k.yil && !yilUyar(k.yil, bilgi.yil)) continue;
      let puan = sp * 3;
      if (bilgi?.yil && k.yil && yilUyar(k.yil, bilgi.yil)) puan += 2;
      const onceki = adayMap.get(k.url);
      if (!onceki || puan > onceki.puan) adayMap.set(k.url, { ...k, puan });
    }
    if (adayMap.size > 0) break;
  }

  const enIyi = [...adayMap.values()].sort((a, b) => b.puan - a.puan).slice(0, 2);
  if (!enIyi.length) return [];

  const sonuc = [];
  const gorulenUrl = new Set();

  for (const aday of enIyi) {
    const sayfa = await metinAl(aday.url, {
      ref: `${kok}/`,
      ms: 9000,
      basliklar: { 'User-Agent': UA },
    });
    if (!sayfa || engelMi(sayfa)) continue;

    if (bilgi?.yil && !aday.yil) {
      const sayfaYilM = sayfa.match(/<title>[^<]*?\b((?:19|20)\d{2})\b/i);
      const sayfaYil = sayfaYilM ? Number(sayfaYilM[1]) : null;
      if (sayfaYil && Math.abs(sayfaYil - bilgi.yil) > 2) continue;
    }

    const rawDs = sayfa.match(/data-sources=["']([^"']+)["']/i)?.[1];
    if (!rawDs) continue;

    let kaynaklar = [];
    try {
      kaynaklar = JSON.parse(entityCoz(rawDs));
    } catch (_) {
      kaynaklar = [];
    }
    if (!Array.isArray(kaynaklar) || !kaynaklar.length) continue;

    for (const k of kaynaklar) {
      const val = String(k?.value || '').trim();
      if (!val) continue;
      let directUrl = val;
      let ref = aday.url;
      try {
        const parsed = new URL(val, kok);
        const uParam = parsed.searchParams.get('url');
        const refParam = parsed.searchParams.get('ref');
        if (uParam) directUrl = uParam;
        if (refParam) ref = refParam;
      } catch (_) {}

      if (!/^https?:\/\//i.test(directUrl) || gorulenUrl.has(directUrl)) continue;
      gorulenUrl.add(directUrl);

      let origin = kok;
      try { origin = new URL(ref).origin; } catch (_) {}
      const hdrs = {
        Referer: ref.endsWith('/') ? ref : `${origin}/`,
        Origin: origin,
        'User-Agent': UA,
        Accept: '*/*',
      };

      const dogrulama = await hlsDogrula(directUrl, hdrs);
      if (!dogrulama) continue;

      const labelText = sadeles(`${k?.label || ''} ${k?.lang || ''} ${k?.flag || ''}`);
      const flagDub = labelText.includes('dublaj');
      const trSes = dogrulama.trSes || flagDub;
      const trAltyazi = labelText.includes('altyaz') || dogrulama.hasOrigAudio || !flagDub;
      const isDual = trSes && (dogrulama.hasOrigAudio || trAltyazi);
      const dilDurumu = isDual ? 'cift' : (trSes ? 'dublaj' : 'altyazi');
      const dilEtiketi = isDual
        ? 'Çift Ses (Dublaj + Altyazı)'
        : (trSes ? 'Türkçe Dublaj' : 'Türkçe Altyazılı');

      sonuc.push({
        name: AD,
        title: `${AD} · ${dogrulama.kalite} · ${dilEtiketi}`,
        url: directUrl,
        quality: dogrulama.kalite,
        format: 'm3u8',
        isHls: true,
        isDirectVideo: true,
        oncedenDogrulandi: true,
        trSes,
        isDual,
        trAltyazi,
        dilDurumu,
        diller: trSes ? (isDual ? ['tr', 'en'] : ['tr']) : ['en'],
        headers: hdrs,
      });
    }

    if (sonuc.length) break;
  }

  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
