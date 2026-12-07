/* ==========================================================================
   CinePulse — "Silver" çekirdeği (birinci taraf, bağımlılıksız) — ÇİZGİ FİLM / TV
   --------------------------------------------------------------------------
   0-iframe kuralı: MinikaGO ve MinikaCocuk /programlar + /webtv kataloglarından
   yalnızca canlı Range-doğrulamalı doğrudan MP4/HLS akışları üretir.
   ========================================================================== */

import {
  metinAl,
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugPuani,
  slugla,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Silver';
const VARSAYILAN_GO = 'https://www.minikago.com.tr';
const VARSAYILAN_COCUK = 'https://www.minikacocuk.com.tr';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const KATALOG_TTL_MS = 30 * 60 * 1000;

let katalogCache = null;
let katalogCacheAt = 0;

function kokler() {
  const listed = [VARSAYILAN_GO, VARSAYILAN_COCUK];
  try {
    const canli = alanYaniti().domains[AD];
    if (canli && !listed.includes(canli.replace(/\/+$/, ''))) {
      listed.unshift(canli.replace(/\/+$/, ''));
    }
  } catch (_) {}
  return [...new Set(listed)];
}

function htmlTemizle(s) {
  return String(s || '')
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(+d))
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const norm = (s) => sadeles(htmlTemizle(s))
  .replace(/[^a-z0-9 ]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

function slugInsan(slug) {
  return String(slug || '').replace(/[-_]+/g, ' ').trim();
}

async function katalogYukle() {
  if (katalogCache && Date.now() - katalogCacheAt < KATALOG_TTL_MS && katalogCache.length > 0) {
    return katalogCache;
  }
  const liste = [];
  const gorulen = new Set();
  await Promise.all(kokler().map(async (origin) => {
    const html = await metinAl(`${origin}/programlar`, { ref: `${origin}/`, ua: UA, ms: 9000 }).catch(() => '');
    if (!html) return;
    const re = /<a\b[^>]*href=["'](?:https?:\/\/[^"'/]+)?(\/programlar\/([a-z0-9-]+))["'][^>]*>([\s\S]{0,600}?)<\/a>/gi;
    let m;
    while ((m = re.exec(html)) !== null) {
      const slug = m[2];
      const inner = m[3] || '';
      const alt = inner.match(/alt=["']([^"']+)["']/i)?.[1] || '';
      const title = htmlTemizle(inner) || htmlTemizle(alt) || slugInsan(slug);
      const key = `${origin}|${slug}`;
      if (gorulen.has(key)) continue;
      gorulen.add(key);
      liste.push({
        origin,
        slug,
        title,
        normTitle: norm(title),
        normSlug: norm(slugInsan(slug)),
        kanal: origin.includes('minikacocuk') ? 'MinikaÇocuk' : 'MinikaGO',
      });
    }
  }));
  if (liste.length > 0) {
    katalogCache = liste;
    katalogCacheAt = Date.now();
  }
  return liste;
}

async function mp4Dogrula(mp4Url, headers) {
  try {
    const r = await fetch(mp4Url, {
      headers: { ...headers, Range: 'bytes=0-1023' },
      signal: AbortSignal.timeout(7000),
    });
    if (!r.ok && r.status !== 206) return false;
    const ct = String(r.headers.get('content-type') || '').toLowerCase();
    return !ct.includes('text/html') && !ct.includes('application/json');
  } catch (_) {
    return false;
  }
}

async function m3u8Dogrula(m3u8Url, headers) {
  try {
    const r = await fetch(m3u8Url, { headers, signal: AbortSignal.timeout(7000) });
    if (!r.ok) return false;
    const body = await r.text().catch(() => '');
    return /#EXTM3U/.test(body.slice(0, 128));
  } catch (_) {
    return false;
  }
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1) {
  if (String(tur || '').toLowerCase() === 'movie') return [];

  const ham = String(kimlik || '').trim();
  if (!ham) return [];

  const bilgi = await tmdbBilgi(ham, 'tv').catch(() => null);
  const hamBasliklar = bilgi ? adayBasliklar(bilgi) : [ham];
  const normAdaylar = [...new Set(hamBasliklar.map(norm).filter((s) => s.length >= 2))];
  const slugAdaylari = [...new Set(hamBasliklar.map(slugla).filter((s) => s.length >= 2))];
  if (!normAdaylar.length && !slugAdaylari.length) return [];

  const bNo = Math.max(1, parseInt(bolum, 10) || 1);
  const katalog = await katalogYukle();
  if (!katalog.length) return [];

  // En iyi eşleşen programları bul (tam eşleşme öncelikli)
  const adayProgramlar = [];
  for (const prog of katalog) {
    let puan = 0;
    if (normAdaylar.includes(prog.normTitle) || normAdaylar.includes(prog.normSlug) || slugAdaylari.includes(prog.slug)) {
      puan = 10;
    } else {
      const s = Math.max(slugPuani(prog.normTitle, normAdaylar), slugPuani(prog.normSlug, normAdaylar));
      if (s >= 3) puan = s;
    }
    if (puan > 0) adayProgramlar.push({ ...prog, puan });
  }
  adayProgramlar.sort((a, b) => b.puan - a.puan);
  const secilenler = adayProgramlar.slice(0, 2);
  if (!secilenler.length) return [];

  const cikti = [];
  const gorulenUrl = new Set();

  for (const prog of secilenler) {
    const webtvUrl = `${prog.origin}/webtv/${prog.slug}`;
    let listeHtml = await metinAl(webtvUrl, { ref: `${prog.origin}/programlar/${prog.slug}`, ua: UA, ms: 8000 }).catch(() => '');
    if (!listeHtml || !listeHtml.includes('/bolum/')) {
      listeHtml = await metinAl(`${prog.origin}/programlar/${prog.slug}`, { ref: `${prog.origin}/programlar`, ua: UA, ms: 8000 }).catch(() => '');
    }
    if (!listeHtml) continue;

    const epRe = new RegExp(`href=["'](?:https?:\\/\\/[^"'/]+)?(\\/webtv\\/${prog.slug}\\/bolum\\/[a-z0-9-]+)["']`, 'gi');
    const epYollar = [];
    let em;
    while ((em = epRe.exec(listeHtml)) !== null) {
      if (!epYollar.includes(em[1])) epYollar.push(em[1]);
    }
    if (!epYollar.length) continue;

    // Bölüm seçimi: ad/slug içinde bölüm numarası ara, yoksa bNo-1 veya ilk bölüm
    const bolumRegex = new RegExp(`(?:^|[-_])${bNo}(?:$|[-_]|-bolum|bolum)`, 'i');
    const hedefYol = epYollar.find((y) => bolumRegex.test(y)) || epYollar[bNo - 1] || epYollar[0];
    const epUrl = `${prog.origin}${hedefYol}`;
    const epHtml = await metinAl(epUrl, { ref: webtvUrl, ua: UA, ms: 8000 }).catch(() => '');
    if (!epHtml) continue;

    const medyaAdaylari = [...new Set([
      ...(epHtml.match(/https?:\/\/[^"'\s\\<>]+(?:\.mp4|\.m3u8)[^"'\s\\<>]*/gi) || [])
    ])].filter((u) => !/fragman|tanitim|reklam/i.test(u));

    // 1080p / mp4 öncelikli
    medyaAdaylari.sort((a, b) => {
      const pa = (/\.mp4/i.test(a) ? 2 : 1) + (/1080p/i.test(a) ? 2 : 0);
      const pb = (/\.mp4/i.test(b) ? 2 : 1) + (/1080p/i.test(b) ? 2 : 0);
      return pb - pa;
    });

    const headers = { 'User-Agent': UA, Referer: `${prog.origin}/` };
    for (const url of medyaAdaylari.slice(0, 3)) {
      if (gorulenUrl.has(url)) continue;
      const isHls = /\.m3u8(?:\?|$)/i.test(url);
      const ok = isHls ? await m3u8Dogrula(url, headers) : await mp4Dogrula(url, headers);
      if (!ok) continue;
      gorulenUrl.add(url);
      cikti.push({
        name: AD,
        title: `${AD} Sunucu ${cikti.length + 1} · 1080p · Türkçe Dublaj`,
        displayName: `${AD} Sunucu ${cikti.length + 1} · 1080p · Türkçe Dublaj`,
        url,
        quality: '1080p',
        format: isHls ? 'm3u8' : 'mp4',
        isHls,
        isDirectVideo: true,
        oncedenDogrulandi: true,
        proxyGerekmez: true,
        etiketler: ['cizgifilm', 'tv'],
        diller: ['dublaj'],
        trSes: true,
        trAltyazi: false,
        dilDurumu: 'dublaj',
        headers,
        subtitles: [],
      });
      break;
    }
  }

  return cikti;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;

export default { name: AD, getStreams };
