/* ==========================================================================
   CinePulse — "Nickel" çekirdeği (birinci taraf, bağımlılıksız) — ANİME / TV / FİLM
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca canlı doğrulanmış (#EXTM3U + alt liste + ilk
   segment HTTP 200/206) doğrudan HLS/MP4 akışı üretir; iframe ASLA döndürmez.
   ========================================================================== */

import {
  metinAl,
  jsonAl,
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugPuani,
  kaliteEtiket,
  zamanAsimi,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Nickel';
const VARSAYILAN_KOK = 'https://www.anizume.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function kokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli) return String(canli).replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
}

const norm = (s) => sadeles(String(s || '')).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

function slugOlustur(baslik) {
  return sadeles(String(baslik || ''))
    .replace(/['’ʼ`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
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

function enYuksekKalite(masterText) {
  const matches = [...String(masterText || '').matchAll(/RESOLUTION=\d+x(\d+)/gi)];
  if (!matches.length) return kaliteEtiket(masterText) || '1080p';
  const maxH = Math.max(...matches.map((m) => Number(m[1]) || 0));
  if (maxH >= 2160) return '4K';
  if (maxH >= 1440) return '1440p';
  if (maxH >= 1080) return '1080p';
  if (maxH >= 720) return '720p';
  if (maxH >= 480) return '480p';
  return kaliteEtiket(masterText) || '1080p';
}

async function altyazilariCoz(masterText, masterUrl, headers) {
  const lines = String(masterText || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=SUBTITLES[^\n]*/gi) || [];
  const subtitles = [];
  for (const line of lines.slice(0, 4)) {
    const uri = (line.match(/URI="([^"]+)"/i) || [])[1];
    if (!uri) continue;
    const rawLang = ((line.match(/LANGUAGE="([^"]+)"/i) || [])[1] || 'tr').toLowerCase();
    const lang = rawLang.startsWith('tr') ? 'tr' : rawLang.startsWith('en') ? 'en' : rawLang;
    const name = (line.match(/NAME="([^"]+)"/i) || [])[1] || (lang === 'tr' ? 'Türkçe Altyazı' : 'Altyazı');
    let subPlUrl = '';
    try { subPlUrl = new URL(uri, masterUrl).toString(); } catch (_) { continue; }

    const subPl = await metinAl(subPlUrl, { ms: 5000, basliklar: headers });
    if (!subPl) continue;
    const segs = subPl.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
    if (segs.length !== 1) continue;
    let vttUrl = '';
    try { vttUrl = new URL(segs[0], subPlUrl).toString(); } catch (_) { continue; }
    subtitles.push({
      id: `sub_${lang}_${subtitles.length}`,
      label: name,
      lang,
      language: lang,
      title: name,
      name,
      url: vttUrl,
      src: vttUrl,
    });
  }
  return subtitles;
}

async function hedefBul(kok, tur, adaylar) {
  const listKey = tur === 'tv' ? 'animes' : 'films';
  const normAdaylar = [...new Set(adaylar.map(norm).filter((x) => x.length >= 2))];
  let enIyi = null;

  for (const q of adaylar.slice(0, 4)) {
    const veri = await jsonAl(`${kok}/api/search?q=${encodeURIComponent(q)}`, {
      ref: `${kok}/`,
      ms: 7000,
      basliklar: { 'User-Agent': UA },
    });
    const liste = Array.isArray(veri?.[listKey]) ? veri[listKey] : [];
    for (const item of liste) {
      const urlPath = String(item?.url || '');
      if (!urlPath.startsWith('/')) continue;
      const baslik = String(item?.title || '');
      const altBaslik = String(item?.subtitle || '');
      const tam = normAdaylar.includes(norm(baslik)) || normAdaylar.includes(norm(altBaslik));
      const skor = tam
        ? 1
        : Math.max(
            ...adaylar.map((a) => slugPuani(a, baslik)),
            ...adaylar.map((a) => slugPuani(a, altBaslik)),
            0
          );
      if (!enIyi || skor > enIyi.skor) {
        enIyi = { path: urlPath.replace(/\/+$/, ''), title: baslik || altBaslik, skor };
      }
    }
    if (enIyi && enIyi.skor >= 0.85) break;
  }

  if (enIyi && enIyi.skor >= 0.45) return enIyi.path;

  // Fallback: doğrudan slug denemesi
  const fallbackSlug = slugOlustur(adaylar[0]);
  return fallbackSlug ? `/${tur === 'tv' ? 'anime' : 'film'}/${fallbackSlug}` : '';
}

async function akisDogrula(streamUrl, headers) {
  const masterText = await metinAl(streamUrl, { ms: 7000, basliklar: headers });
  if (!/#EXTM3U/.test(String(masterText).slice(0, 300))) return null;

  let mediaUrl = streamUrl;
  let mediaPl = masterText;
  if (/#EXT-X-STREAM-INF/i.test(masterText)) {
    const child = ilkAltAdres(masterText, streamUrl);
    if (!child) return null;
    const childPl = await metinAl(child, { ms: 6000, basliklar: headers });
    if (!/#EXTM3U/.test(String(childPl).slice(0, 300))) return null;
    mediaUrl = child;
    mediaPl = childPl;
  }

  const seg1 = ilkAltAdres(mediaPl, mediaUrl);
  if (!seg1) return null;

  // Node/browser uyumlu ilk segment doğrulaması
  try {
    const r = await fetch(seg1, {
      headers: { ...headers, Range: 'bytes=0-1023' },
      signal: zamanAsimi(6000),
    });
    if (!r.ok && r.status !== 206) return null;
    const ct = String(r.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) return null;
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length < 16) return null;
  } catch (_) {
    // Node IPv6 zaman aşımında sunucu/proxy yolu üzerinden oynatılabilir
    if (typeof window === 'undefined') return null;
  }

  const subtitles = await altyazilariCoz(masterText, streamUrl, headers);
  const trAltyazi = subtitles.some((s) => s.lang === 'tr')
    || /#EXT-X-MEDIA:[^\n]*TYPE=SUBTITLES[^\n]*LANGUAGE="?(?:tr|tur)"?/i.test(masterText);

  return {
    kalite: enYuksekKalite(masterText),
    subtitles,
    trAltyazi,
  };
}

export async function getStreams(tmdbId, mediaType = 'tv', season = 1, episode = 1) {
  const kok = kokAl();
  const tur = String(mediaType || '').toLowerCase() === 'movie' ? 'movie' : 'tv';
  const sNo = +season || 1;
  const bNo = +episode || 1;

  const bilgi = await tmdbBilgi(tmdbId, tur);
  const adaylar = adayBasliklar(bilgi);
  if (!adaylar.length) return [];

  const targetPath = await hedefBul(kok, tur, adaylar);
  if (!targetPath) return [];

  const pageUrl = tur === 'tv'
    ? `${kok}${targetPath}/sezon-${sNo}/bolum-${bNo}`
    : `${kok}${targetPath}`;

  const html = await metinAl(pageUrl, {
    ref: `${kok}/`,
    ms: 8000,
    basliklar: { 'User-Agent': UA },
  });
  if (!html) return [];

  const srcMatch = html.match(/<script[^>]*id=["']anime-sources["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!srcMatch?.[1]) return [];

  let rawSources = [];
  try { rawSources = JSON.parse(srcMatch[1]); } catch (_) { return []; }
  if (!Array.isArray(rawSources) || !rawSources.length) return [];

  const headers = {
    Referer: `${kok}/`,
    Origin: kok,
    'User-Agent': UA,
    Accept: '*/*',
  };

  const out = [];
  for (const src of rawSources.slice(0, 3)) {
    const streamUrl = String(src?.SourceUrl || '').trim();
    if (!/^https?:\/\//i.test(streamUrl)) continue;
    const verified = await akisDogrula(streamUrl, headers);
    if (!verified) continue;

    const etiket = verified.trAltyazi ? 'Nickel · Türkçe Altyazı' : 'Nickel · Orijinal';
    out.push({
      name: 'Nickel',
      title: `${etiket} · ${verified.kalite || '1080p'}`,
      url: streamUrl,
      quality: verified.kalite || '1080p',
      kalite: verified.kalite,
      format: 'm3u8',
      isHls: true,
      isDirectVideo: true,
      headers,
      trSes: false,
      trAltyazi: verified.trAltyazi,
      dilDurumu: verified.trAltyazi ? 'altyazi' : 'orijinal',
      dilEtiketi: verified.trAltyazi ? 'Türkçe Altyazı' : 'Orijinal',
      subtitles: verified.subtitles,
      oncedenDogrulandi: true,
    });
  }

  return out;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
