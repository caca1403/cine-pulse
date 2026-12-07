/* ==========================================================================
   CinePulse — "Rhodium2" çekirdeği (BelgeselX + DMAX + TLC Birleşik Belgesel)
   --------------------------------------------------------------------------
   Rhodium (DDizi) kardeş çekirdeği: 0-iframe, 0-CAPTCHA kuralıyla
   BelgeselX (ajax_search + new6/new4), DMAX ve TLC (/ajax/search +
   /player/info) üzerinden doğrudan MP4/MKV/HLS Türkçe belgesel akışı üretir.
   ========================================================================== */

import {
  tmdbBilgi,
  adayBasliklar,
  slugla,
  kaliteEtiket,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Rhodium2';
const BELGESELX_KOK = 'https://belgeselx.com';
const DMAX_KOK = 'https://www.dmax.com.tr';
const TLC_KOK = 'https://www.tlctv.com.tr';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function zamanAsimi(ms) {
  try {
    return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(ms)
      : undefined;
  } catch (_) {
    return undefined;
  }
}

export function gercekAkisUrl(yanitUrl, hedefUrl) {
  const u = String(yanitUrl || '').trim();
  if (!u || /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//i.test(u) || /\/api\/(?:hls_)?proxy\b/i.test(u)) {
    return String(hedefUrl || '').trim();
  }
  return u;
}

function norm(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u')
    .replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function baslikSkoru(hedef, aday) {
  const a = norm(hedef);
  const b = norm(aday);
  if (!a || !b) return 0;
  if (a === b) return 100;
  if (b.includes(a) || a.includes(b)) return 75;
  const kelimeler = a.split(' ').filter((w) => w.length >= 3);
  if (!kelimeler.length) return 0;
  const eslesen = kelimeler.filter((w) => b.includes(w)).length;
  return Math.round((eslesen / kelimeler.length) * 65);
}

export function belgeselxDosyaCikar(phpHtml) {
  const urls = [];
  const rx = /file:\s*["']([^"']+)["']/gi;
  let m;
  while ((m = rx.exec(String(phpHtml || '')))) {
    const raw = String(m[1] || '').replace(/\\\//g, '/').trim();
    if (!/^https?:\/\//i.test(raw)) continue;
    if (/belgeselx\.php\?cid=(?:&|$)/i.test(raw)) continue;
    if (!urls.includes(raw)) urls.push(raw);
  }
  return urls;
}

export function dogusAkisSec(infoJson) {
  const flavors = infoJson?.video?.data?.flavors || infoJson?.video?.flavors || {};
  const adaylar = [
    flavors.hls,
    flavors['0']?.file_url_1,
    ...Object.values(flavors).map((v) => (typeof v === 'string' ? v : v?.file_url_1 || '')),
  ];
  for (const u of adaylar) {
    const s = String(u || '').trim();
    if (!/^https?:\/\//i.test(s)) continue;
    if (/geoblock/i.test(s)) continue;
    return s;
  }
  return '';
}

function belgeselxKokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli && /^https?:\/\//i.test(canli)) return canli.replace(/\/+$/, '');
  } catch (_) {}
  return BELGESELX_KOK;
}

async function belgeselxAra(adaylar, sNo, bNo, fetchFn) {
  const kok = belgeselxKokAl();
  const bulunanlar = [];
  let secilenUrl = '';
  let enIyiSkor = 0;

  for (const sorgu of adaylar.slice(0, 3)) {
    try {
      const r = await fetchFn(`${kok}/ajax_search.php?q=${encodeURIComponent(sorgu)}`, {
        headers: { 'User-Agent': UA, Referer: `${kok}/`, Accept: 'application/json' },
        signal: zamanAsimi(7000),
      });
      if (!r || !r.ok) continue;
      const veri = await r.json();
      const liste = Array.isArray(veri?.results) ? veri.results : [];
      for (const item of liste) {
        const u = String(item?.url || '').replace(/\\\//g, '/').trim();
        if (!/^https?:\/\//i.test(u)) continue;
        const skor = baslikSkoru(sorgu, item?.title || '');
        if (skor > enIyiSkor) {
          enIyiSkor = skor;
          secilenUrl = u;
        }
      }
      if (enIyiSkor >= 75) break;
    } catch (_) {}
  }

  if (!secilenUrl || enIyiSkor < 40) return bulunanlar;

  try {
    let epUrl = secilenUrl;
    const sr = await fetchFn(secilenUrl, {
      headers: { 'User-Agent': UA, Referer: `${kok}/` },
      signal: zamanAsimi(7000),
    });
    if (!sr || !sr.ok) return bulunanlar;
    let html = await sr.text();

    if (/\/belgeseldizi\//i.test(secilenUrl)) {
      const epLinks = [...new Set([...html.matchAll(/href=["'](https?:\/\/[^"']*\/belgesel\/[^"']+)["']/gi)].map((m) => m[1]))];
      if (!epLinks.length) return bulunanlar;
      const idx = Math.max(0, Math.min(epLinks.length - 1, bNo - 1));
      epUrl = epLinks[idx] || epLinks[0];
      const er = await fetchFn(epUrl, {
        headers: { 'User-Agent': UA, Referer: secilenUrl },
        signal: zamanAsimi(7000),
      });
      if (!er || !er.ok) return bulunanlar;
      html = await er.text();
    }

    const bolumId = (epUrl.match(/[?&]bolum=(\d+)/i)?.[1])
      || (html.match(/bolumId:\s*(\d+)/)?.[1])
      || '';
    if (!bolumId) return bulunanlar;

    const adayDosyalar = [];
    for (const php of ['new6', 'new4']) {
      try {
        const pr = await fetchFn(`${kok}/video/data/${php}.php?id=${encodeURIComponent(bolumId)}&sira=1`, {
          headers: { 'User-Agent': UA, Referer: epUrl },
          signal: zamanAsimi(6000),
        });
        if (!pr || !pr.ok) continue;
        for (const u of belgeselxDosyaCikar(await pr.text())) {
          if (!adayDosyalar.includes(u)) adayDosyalar.push(u);
        }
      } catch (_) {}
    }

    for (const dosyaUrl of adayDosyalar.slice(0, 2)) {
      try {
        const vr = await fetchFn(dosyaUrl, {
          headers: { 'User-Agent': UA, Range: 'bytes=0-1023' },
          signal: zamanAsimi(7000),
        });
        if (!vr || !(vr.status === 200 || vr.status === 206)) continue;
        const ct = String(vr.headers?.get?.('content-type') || '').toLowerCase();
        if (ct.includes('text/html')) continue;
        const temizUrl = gercekAkisUrl(vr.url, dosyaUrl);
        const isHls = /\.m3u8(?:\?|$)/i.test(temizUrl) || ct.includes('mpegurl');
        const isMkv = ct.includes('matroska') || /\.mkv(?:\?|$)/i.test(temizUrl);
        bulunanlar.push({
          name: AD,
          title: `${AD} Sunucu ${bulunanlar.length + 1} · Türkçe Dublaj · HD`,
          url: temizUrl,
          quality: 'HD',
          format: isHls ? 'm3u8' : (isMkv ? 'mkv' : 'mp4'),
          isHls,
          isMkv,
          isDirectVideo: true,
          oncedenDogrulandi: true,
          diller: ['tr'],
          trSes: true,
          trAltyazi: false,
          dilDurumu: 'dublaj',
          headers: { 'User-Agent': UA },
        });
        break;
      } catch (_) {}
    }
  } catch (_) {}

  return bulunanlar;
}

async function dogusKanalAra(host, adaylar, sNo, bNo, fetchFn) {
  const bulunanlar = [];
  const programYollari = new Set();

  for (const sorgu of adaylar.slice(0, 2)) {
    const s = slugla(sorgu);
    if (s) programYollari.add(`${host}/${s}`);
    try {
      const sr = await fetchFn(`${host}/ajax/search`, {
        method: 'POST',
        headers: {
          'User-Agent': UA,
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-Requested-With': 'XMLHttpRequest',
          Referer: `${host}/`,
        },
        body: `query=${encodeURIComponent(sorgu)}&q=${encodeURIComponent(sorgu)}`,
        signal: zamanAsimi(6000),
      });
      if (sr && sr.ok) {
        const html = await sr.text();
        const escapedHost = host.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const rx = new RegExp(`href=["'](${escapedHost}/[a-z0-9-]+)["']`, 'gi');
        let m;
        while ((m = rx.exec(html))) {
          const u = m[1];
          if (/\/(?:blog|canli-izle|yayin-akisi|iletisim|kunye)\b/i.test(u)) continue;
          if (baslikSkoru(sorgu, u.split('/').pop().replace(/-/g, ' ')) >= 40) {
            programYollari.add(u);
          }
        }
      }
    } catch (_) {}
  }

  for (const progUrl of [...programYollari].slice(0, 3)) {
    try {
      const epUrl = `${progUrl}/${sNo}-sezon-${bNo}-bolum`;
      const er = await fetchFn(epUrl, {
        headers: { 'User-Agent': UA, Referer: `${host}/` },
        signal: zamanAsimi(7000),
      });
      if (!er || !er.ok) continue;
      const sonUrl = gercekAkisUrl(er.url, epUrl);
      if (sonUrl.replace(/\/+$/, '') === host) continue;
      const html = await er.text();
      const refId = (html.match(/data-video-code=["']([^"']+)["']/i)?.[1])
        || (html.match(/referenceId\s*:\s*["']([^"']+)["']/i)?.[1])
        || '';
      if (!refId) continue;

      const ir = await fetchFn(`${host}/player/info?referenceId=${encodeURIComponent(refId)}`, {
        headers: { 'User-Agent': UA, Referer: epUrl, Accept: 'application/json' },
        signal: zamanAsimi(7000),
      });
      if (!ir || !ir.ok) continue;
      const hlsUrl = dogusAkisSec(await ir.json());
      if (!hlsUrl) continue;

      const headers = { 'User-Agent': UA, Referer: `${host}/` };
      const hr = await fetchFn(hlsUrl, { headers, signal: zamanAsimi(7000) });
      if (!hr || !hr.ok) continue;
      const ht = await hr.text();
      if (!/#EXTM3U/.test(ht.slice(0, 300))) continue;

      const kalite = kaliteEtiket(ht) || '1080p';
      bulunanlar.push({
        name: AD,
        title: `${AD} Sunucu · Türkçe Dublaj · ${kalite}`,
        url: gercekAkisUrl(hr.url, hlsUrl),
        quality: kalite,
        format: 'm3u8',
        isHls: true,
        isDirectVideo: true,
        oncedenDogrulandi: true,
        diller: ['tr'],
        trSes: true,
        trAltyazi: false,
        dilDurumu: 'dublaj',
        headers,
      });
      break;
    } catch (_) {}
  }

  return bulunanlar;
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1, secenekler = {}) {
  const fetchFn = secenekler.fetchFn || globalThis.fetch;
  const bilgi = await tmdbBilgi(kimlik, tur === 'movie' ? 'movie' : 'tv');
  const adaylar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '').trim()].filter(Boolean);
  if (!adaylar.length) return [];

  const sNo = Math.max(1, parseInt(sezon, 10) || 1);
  const bNo = Math.max(1, parseInt(bolum, 10) || 1);

  const [bx, dmax, tlc] = await Promise.all([
    belgeselxAra(adaylar, sNo, bNo, fetchFn).catch(() => []),
    dogusKanalAra(DMAX_KOK, adaylar, sNo, bNo, fetchFn).catch(() => []),
    dogusKanalAra(TLC_KOK, adaylar, sNo, bNo, fetchFn).catch(() => []),
  ]);

  const gorulen = new Set();
  const birlesik = [];
  for (const s of [...bx, ...dmax, ...tlc]) {
    if (!s?.url || gorulen.has(s.url)) continue;
    gorulen.add(s.url);
    birlesik.push({
      ...s,
      title: `${AD} Sunucu ${birlesik.length + 1} · Türkçe Dublaj · ${s.quality || 'HD'}`,
    });
  }
  return birlesik;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
