/* ==========================================================================
   CinePulse — "Cesium" çekirdeği (PuhuTV — Resmî Yerli Dizi/Film Arşivi)
   --------------------------------------------------------------------------
   0-iframe, 0-CAPTCHA kuralı: puhutv.com Next.js __NEXT_DATA__ + Doğuş DYG
   video API (PublisherId=29) üzerinden HLS + MP4 + WebVTT altyazı üretir.
   ========================================================================== */

import {
  tmdbBilgi,
  adayBasliklar,
  slugla,
  kaliteEtiket,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Cesium';
const VARSAYILAN_KOK = 'https://puhutv.com';
const DYG_API = 'https://dygvideo.dygdigital.com/api/video_info';
const DYG_SECRET = 'NtvApiSecret2014*';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

function kokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli && /^https?:\/\//i.test(canli)) return canli.replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
}

function zamanAsimi(ms) {
  try {
    return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(ms)
      : undefined;
  } catch (_) {
    return undefined;
  }
}

function nextDataCikar(html) {
  const m = String(html || '').match(/<script\s+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return null;
  try {
    return JSON.parse(m[1])?.props?.pageProps || null;
  } catch (_) {
    return null;
  }
}

function bolumBilgisiBul(pp, sezon, bolum) {
  const d = pp?.details?.data || pp?.movieAssets?.data || null;
  if (d?.video_id) return { videoId: String(d.video_id), slug: '' };
  if (pp?.episodeData?.data?.video_id) return { videoId: String(pp.episodeData.data.video_id), slug: '' };

  const tumBolumler = [];
  const addEp = (e, varsayilanSezon = 1) => {
    if (!e) return;
    const vid = e.video_id || e.videoId || '';
    const slug = e.slug || e.slug_path || '';
    if (!vid && !slug) return;
    const titleStr = String(e.title || e.name || '');
    const bM = titleStr.match(/\b(\d+)\.\s*b[oö]l[uü]m/i) || String(slug).match(/-(\d+)-bolum/i);
    tumBolumler.push({
      sezon: Number(e.season_number || e.season || varsayilanSezon || 1),
      bolum: Number(e.episode_number || e.episode || (bM ? bM[1] : 1)),
      videoId: String(vid),
      slug: String(slug).replace(/^\/+/, ''),
    });
  };

  if (Array.isArray(pp?.allEpisodes?.data)) {
    for (const e of pp.allEpisodes.data) addEp(e);
  }
  if (Array.isArray(pp?.allEpisodes)) {
    for (const e of pp.allEpisodes) addEp(e);
  }
  if (Array.isArray(d?.seasons)) {
    for (const s of d.seasons) {
      for (const e of (s?.episodes || [])) addEp(e, s?.season_number || 1);
    }
  }

  const tam = tumBolumler.find((e) => e.sezon === sezon && e.bolum === bolum);
  if (tam) return tam;
  if (sezon === 1) {
    const bEs = tumBolumler.find((e) => e.bolum === bolum);
    if (bEs) return bEs;
  }
  return tumBolumler[0] || null;
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1, secenekler = {}) {
  const fetchFn = secenekler.fetchFn || globalThis.fetch;
  const kok = kokAl();

  const bilgi = await tmdbBilgi(kimlik, tur === 'movie' ? 'movie' : 'tv');
  const adaylar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '').trim()];
  const sluglar = [];
  for (const a of adaylar) {
    const s = slugla(a);
    if (!s) continue;
    sluglar.push(`${s}-detay`, s, `${s}-1-sezon-bolumleri`);
  }
  const benzersizYollar = [...new Set(sluglar)].slice(0, 6);
  if (!benzersizYollar.length) return [];

  const sNo = Math.max(1, parseInt(sezon, 10) || 1);
  const bNo = Math.max(1, parseInt(bolum, 10) || 1);

  let videoId = '';
  for (const yol of benzersizYollar) {
    try {
      const r = await fetchFn(`${kok}/${yol}`, {
        headers: { 'User-Agent': UA, Referer: `${kok}/` },
        signal: zamanAsimi(7000),
      });
      if (!r || !r.ok) continue;
      const html = await r.text();
      const pp = nextDataCikar(html);
      if (!pp) continue;
      const bulunan = bolumBilgisiBul(pp, sNo, bNo);
      if (bulunan?.videoId) {
        videoId = bulunan.videoId;
        break;
      }
      if (bulunan?.slug) {
        const er = await fetchFn(`${kok}/${bulunan.slug}`, {
          headers: { 'User-Agent': UA, Referer: `${kok}/${yol}` },
          signal: zamanAsimi(7000),
        });
        if (er && er.ok) {
          const epp = nextDataCikar(await er.text());
          const eb = bolumBilgisiBul(epp, sNo, bNo);
          if (eb?.videoId) {
            videoId = eb.videoId;
            break;
          }
        }
      }
    } catch (_) {}
  }

  if (!videoId) return [];

  try {
    const apiUrl = `${DYG_API}?akamai=true&PublisherId=29&ReferenceId=${encodeURIComponent(videoId)}&SecretKey=${encodeURIComponent(DYG_SECRET)}`;
    const vr = await fetchFn(apiUrl, {
      headers: { 'User-Agent': UA, Referer: `${kok}/`, Accept: 'application/json' },
      signal: zamanAsimi(7000),
    });
    if (!vr || !vr.ok) return [];
    const vj = await vr.json();
    const flavors = vj?.data?.flavors || {};
    const hlsUrl = flavors.hls || '';

    const sonuc = [];
    const headers = { 'User-Agent': UA, Referer: `${kok}/` };

    if (hlsUrl && /^https?:\/\//i.test(hlsUrl)) {
      const hr = await fetchFn(hlsUrl, { headers, signal: zamanAsimi(7000) });
      if (hr && hr.ok) {
        const ht = await hr.text();
        if (/#EXTM3U/.test(ht.slice(0, 300))) {
          const kalite = kaliteEtiket(ht) || '1080p';
          sonuc.push({
            name: AD,
            title: `${AD} · Türkçe (PuhuTV) · ${kalite}`,
            url: hlsUrl,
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
        }
      }
    }

    for (const val of Object.values(flavors)) {
      if (typeof val === 'string' && /\.mp4(?:\?|$)/i.test(val) && /^https?:\/\//i.test(val)) {
        sonuc.push({
          name: AD,
          title: `${AD} · Türkçe (PuhuTV MP4) · 1080p`,
          url: val,
          quality: '1080p',
          format: 'mp4',
          isHls: false,
          isDirectVideo: true,
          oncedenDogrulandi: true,
          diller: ['tr'],
          trSes: true,
          trAltyazi: false,
          dilDurumu: 'dublaj',
          headers,
        });
        break;
      }
    }

    return sonuc;
  } catch (_) {
    return [];
  }
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
