/* ==========================================================================
   CinePulse — "Copper" çekirdeği (birinci taraf, bağımlılıksız) — TV / Çizgi Dizi
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca canlı doğrulanmış doğrudan HLS (.m3u8) veya MP4
   akışları üretir; gömülü oynatıcı veya iframe URL'si ASLA döndürmez.

   Akış:
     • Bölüm sorgusu: GET {kok}/wp-json/wp/v2/posts?slug={slug}-{S}-sezon-{E}-bolum
     • İçerikteki oynatıcı embed adreslerinden eval-sız sözlük çözücü ile
       doğrudan .m3u8 adreslerini çıkarır (trSes / trAltyazi).
     • Canlı doğrulama: master + (varsa) ilk medya listesi + ilk segment (200/206).
   ========================================================================== */

import {
  metinAl,
  jsonAl,
  tmdbBilgi,
  adayBasliklar,
  slugla,
  kaliteEtiket,
  zamanAsimi,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Copper';
const VARSAYILAN_KOK = 'https://dizibak.net';
const PLAYER_REF = 'https://player.dizibak.net/';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function kokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli) return String(canli).replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
}

function sozlukCoz(html) {
  const m = String(html || '').match(/\}\('((?:\\.|[^'\\])*)',\s*(\d+),\s*(\d+),\s*'((?:\\.|[^'\\])*)'\.split\('\|'\)/);
  if (!m || m[1].length > 60000 || Number(m[2]) !== 10 || Number(m[3]) > 1500) return '';
  const lit = (s) => s.replace(/\\'/g, "'").replace(/\\\\/g, '\\');
  const words = lit(m[4]).split('|');
  return lit(m[1]).replace(/\b\d+\b/g, (n) => words[Number(n)] || n);
}

async function hlsDogrula(m3u8Url, headers) {
  try {
    const mr = await fetch(m3u8Url, { headers, signal: zamanAsimi(7000) });
    if (!mr.ok) return null;
    const master = await mr.text();
    if (!/#EXTM3U/.test(master.slice(0, 300))) return null;

    let medyaUrl = mr.url || m3u8Url;
    let medyaPl = master;
    if (/#EXT-X-STREAM-INF/i.test(master)) {
      const alt = master.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
      if (!alt) return null;
      medyaUrl = new URL(alt, medyaUrl).href;
      const cr = await fetch(medyaUrl, { headers, signal: zamanAsimi(7000) });
      if (!cr.ok) return null;
      medyaPl = await cr.text();
      if (!/#EXTM3U/.test(medyaPl.slice(0, 300))) return null;
    }

    const ilkParca = medyaPl.split(/\r?\n/).map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
    if (!ilkParca) return null;
    const segUrl = new URL(ilkParca, medyaUrl).href;
    const sr = await fetch(segUrl, {
      headers: { ...headers, Range: 'bytes=0-1023' },
      signal: zamanAsimi(7000),
    });
    if (!sr.ok && sr.status !== 206) return null;
    const ct = String(sr.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) return null;

    return {
      url: mr.url || m3u8Url,
      kalite: kaliteEtiket(master) || '720p',
    };
  } catch (_) {
    return null;
  }
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1) {
  if (String(tur || '').toLowerCase() !== 'tv') return [];
  const bilgi = await tmdbBilgi(kimlik, 'tv');
  const basliklar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '')];
  const sluglar = [...new Set(basliklar.map(slugla).filter((s) => s.length >= 2))].slice(0, 4);
  if (!sluglar.length) return [];

  const kok = kokAl();
  const sNo = +sezon || 1;
  const bNo = +bolum || 1;

  let post = null;
  for (const sl of sluglar) {
    const apiUrl = `${kok}/wp-json/wp/v2/posts?slug=${encodeURIComponent(`${sl}-${sNo}-sezon-${bNo}-bolum`)}&_fields=id,slug,title,content,link`;
    const rows = await jsonAl(apiUrl, { ref: `${kok}/`, ms: 7000, basliklar: { 'User-Agent': UA } });
    if (Array.isArray(rows) && rows[0]?.content?.rendered && rows[0]?.content?.protected !== true) {
      post = rows[0];
      break;
    }
  }
  if (!post) return [];

  const html = String(post.content.rendered || '');
  const embedler = [...new Set(
    [...html.matchAll(/<iframe[^>]+src=["']([^"']+)["']/gi)]
      .map((m) => (m[1].startsWith('//') ? `https:${m[1]}` : m[1]))
      .filter((u) => /^https?:\/\//i.test(u))
  )].slice(0, 4);
  if (!embedler.length) return [];

  const headers = { 'User-Agent': UA, Referer: PLAYER_REF };
  const sonuc = [];
  const gorulen = new Set();

  for (const embedUrl of embedler) {
    const ph = await metinAl(embedUrl, { ref: `${kok}/`, ms: 7000, basliklar: { 'User-Agent': UA } });
    if (!ph) continue;
    const dec = sozlukCoz(ph) || ph;
    const temiz = dec.replace(/\\\//g, '/');
    const m3u8ler = [...new Set(temiz.match(/https?:\/\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/gi) || [])];
    for (const m3u8 of m3u8ler) {
      if (gorulen.has(m3u8)) continue;
      const res = await hlsDogrula(m3u8, headers);
      if (!res) continue;
      gorulen.add(m3u8);
      const dublaj = /dublaj/i.test(embedUrl + ' ' + dec) && !/altyaz/i.test(embedUrl);
      sonuc.push({
        name: AD,
        title: `${AD} Sunucu ${sonuc.length + 1} · ${res.kalite} · ${dublaj ? 'Türkçe Dublaj' : 'Türkçe Altyazı'}`,
        url: res.url,
        quality: res.kalite,
        format: 'm3u8',
        isHls: true,
        isDirectVideo: true,
        oncedenDogrulandi: true,
        etiketler: ['cizgifilm', 'tv'],
        diller: dublaj ? ['dublaj'] : ['altyazi'],
        trSes: dublaj,
        trAltyazi: !dublaj,
        dilDurumu: dublaj ? 'dublaj' : 'altyazi',
        headers,
        subtitles: [],
      });
      if (sonuc.length >= 3) break;
    }
    if (sonuc.length >= 3) break;
  }

  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
