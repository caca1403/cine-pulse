/* ==========================================================================
   CinePulse — "Titanium" çekirdeği (birinci taraf, bağımlılıksız) — FİLM + DİZİ
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca canlı doğrulanmış (#EXTM3U + alt liste + ilk
   segment HTTP 200/206) doğrudan HLS akışı üretir; iframe ASLA döndürmez.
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
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';
import { vidmolyCoz as merkeziVidmolyCoz } from '../extractors/vidmoly.js';

const AD = 'Titanium';
const VARSAYILAN_KOK = 'https://www.hdfilmcehennemi2.biz';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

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

function base64Decode(b64) {
  try {
    if (typeof Buffer !== 'undefined') return Buffer.from(String(b64), 'base64').toString('utf8');
    if (typeof atob === 'function') return atob(String(b64));
  } catch (_) {}
  return '';
}

async function hlsDogrula(m3u8Url, headers) {
  try {
    const mr = await fetch(m3u8Url, { headers, signal: zamanAsimi(7000) });
    if (!mr.ok) return null;
    const master = await mr.text();
    if (!/#EXTM3U/.test(master.slice(0, 300))) return null;

    let childUrl = m3u8Url;
    let childTxt = master;
    if (/#EXT-X-STREAM-INF/i.test(master)) {
      const childRel = master.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
      if (!childRel) return null;
      childUrl = new URL(childRel, m3u8Url).href;
      const cr = await fetch(childUrl, { headers, signal: zamanAsimi(7000) });
      if (!cr.ok) return null;
      childTxt = await cr.text();
      if (!/#EXTM3U/.test(childTxt.slice(0, 300))) return null;
    }

    const segRel = childTxt.split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('#'));
    if (!segRel) return null;
    const segUrl = new URL(segRel, childUrl).href;
    const sr = await fetch(segUrl, {
      headers: { ...headers, Range: 'bytes=0-1023' },
      signal: zamanAsimi(7000),
    });
    if (!sr.ok && sr.status !== 206) return null;
    const ct = String(sr.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) return null;

    const audioLines = master.match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
    const hasTrAudio = audioLines.some((l) => /LANGUAGE="tur"|NAME="Türkçe"/i.test(l));
    const hasEnAudio = audioLines.some((l) => /LANGUAGE="eng"|NAME="İngilizce"/i.test(l));

    return {
      kalite: kaliteEtiket(master) || '1080p',
      hasTrAudio,
      hasEnAudio,
    };
  } catch (_) {
    return null;
  }
}

function dilDurumuBelirle(langKey, dogrulama, subtitles) {
  const key = String(langKey || '').toLowerCase();
  const hasTrSub = subtitles.some((s) => /tr|türkçe/i.test(`${s.lang} ${s.label}`));
  const trSes = Boolean(dogrulama?.hasTrAudio || key === 'dual' || key === 'tr' || key === 'dublaj');
  const trAltyazi = Boolean(hasTrSub || key === 'dual' || key === 'en' || key === 'altyazi');
  const diller = [];
  if (trSes) diller.push('Türkçe Dublaj');
  if (trAltyazi) diller.push('Türkçe Altyazı');
  let dilDurumu = 'yabanci';
  if (trSes && trAltyazi) dilDurumu = 'cift';
  else if (trSes) dilDurumu = 'dublaj';
  else if (trAltyazi) dilDurumu = 'altyazi';
  return { trSes, trAltyazi, dilDurumu, diller };
}

async function vidloadCoz(embedUrl, kok, langKey, qualityHint) {
  try {
    const html = await metinAl(embedUrl, {
      ref: `${kok}/`,
      ms: 8000,
      basliklar: { 'User-Agent': UA },
    });
    if (!html || engelMi(html)) return null;

    const m = html.match(/setup\(JSON\.parse\((['"])([\s\S]*?)\1\)\)/);
    if (!m) return null;
    const decoded = JSON.parse(`"${m[2]}"`);
    const cfg = JSON.parse(decoded);
    const m3u8 = cfg?.file;
    if (!m3u8 || !/^https?:\/\//i.test(m3u8)) return null;

    const origin = new URL(embedUrl).origin;
    const headers = {
      'User-Agent': UA,
      Referer: `${origin}/`,
      Origin: origin,
    };
    const dogrulama = await hlsDogrula(m3u8, headers);
    if (!dogrulama) return null;

    const subtitles = (Array.isArray(cfg?.tracks) ? cfg.tracks : [])
      .filter((t) => t?.file && t?.kind === 'captions')
      .map((t) => {
        const lbl = String(t.label || 'Altyazı');
        const lang = /türkçe/i.test(lbl) ? 'tr' : /ingilizce|english/i.test(lbl) ? 'en' : 'und';
        return { url: t.file, lang, label: lbl };
      });

    const dil = dilDurumuBelirle(langKey, dogrulama, subtitles);
    const kalite = qualityHint || dogrulama.kalite || '1080p';
    return {
      name: AD,
      title: `${AD} · ${dil.diller.join(' / ') || 'HD'} · ${kalite}`,
      url: m3u8,
      format: 'm3u8',
      quality: kalite,
      headers,
      subtitles,
      ...dil,
      oncedenDogrulandi: true,
    };
  } catch (_) {
    return null;
  }
}

async function vidmolyCoz(embedUrl, kok, langKey, qualityHint) {
  try {
    const vm = await merkeziVidmolyCoz(embedUrl, { referer: `${kok}/`, ua: UA, ms: 8000, parcaKontrol: true });
    if (!vm?.url) return null;

    const audioLines = String(vm.pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
    const dogrulama = {
      kalite: vm.quality || '1080p',
      hasTrAudio: audioLines.some((l) => /LANGUAGE="tur"|NAME="Türkçe"/i.test(l)),
      hasEnAudio: audioLines.some((l) => /LANGUAGE="eng"|NAME="İngilizce"/i.test(l)),
    };
    const dil = dilDurumuBelirle(langKey, dogrulama, []);
    const kalite = qualityHint || dogrulama.kalite || '1080p';
    return {
      name: AD,
      title: `${AD} · ${dil.diller.join(' / ') || 'HD'} · ${kalite}`,
      url: vm.url,
      format: 'm3u8',
      quality: kalite,
      headers: {
        'User-Agent': UA,
        Referer: vm.headers?.Referer,
        Origin: vm.headers?.Origin,
      },
      subtitles: [],
      ...dil,
      oncedenDogrulandi: true,
    };
  } catch (_) {
    return null;
  }
}

export async function getStreams(tmdbId, mediaType = 'movie', season = 1, episode = 1) {
  const kok = kokAl();
  const tur = mediaType === 'tv' ? 'tv' : 'movie';
  const bilgi = await tmdbBilgi(tmdbId, tur);
  const adaylar = adayBasliklar(bilgi);
  if (!adaylar.length) return [];

  let enIyi = null;
  for (const sorgu of adaylar.slice(0, 2)) {
    const res = await jsonAl(`${kok}/api/search?q=${encodeURIComponent(sorgu)}`, {
      ref: `${kok}/`,
      ms: 8000,
      basliklar: { 'User-Agent': UA, 'X-Requested-With': 'XMLHttpRequest' },
    });
    const liste = Array.isArray(res?.data) ? res.data : [];
    for (const item of liste) {
      const tipUygun = tur === 'tv'
        ? /TVSeries|Series/i.test(String(item?.contentableType || '')) || String(item?.slug || '').startsWith('dizi/')
        : /Movie/i.test(String(item?.contentableType || '')) && !String(item?.slug || '').startsWith('dizi/');
      if (!tipUygun || !item?.slug) continue;

      const ad = sadeles(item.title || '');
      const skor = Math.max(...adaylar.map((a) => slugPuani(a, ad)))
        + (yilUyar(item.releaseYear, bilgi?.yil) ? 0.15 : 0);
      if (!enIyi || skor > enIyi.skor) {
        enIyi = { ...item, skor };
      }
    }
    if (enIyi && enIyi.skor >= 0.7) break;
  }

  if (!enIyi || enIyi.skor < 0.45) return [];

  const sayfaUrl = tur === 'tv'
    ? `${kok}/${enIyi.slug.replace(/^\/+/, '')}/sezon-${season}/bolum-${episode}`
    : `${kok}/${enIyi.slug.replace(/^\/+/, '')}`;

  const sayfaHtml = await metinAl(sayfaUrl, {
    ref: `${kok}/`,
    ms: 8000,
    basliklar: { 'User-Agent': UA },
  });
  if (!sayfaHtml || engelMi(sayfaHtml)) return [];

  const m = sayfaHtml.match(/videoPlayerData\(JSON\.parse\((['"])([\s\S]*?)\1\)/);
  if (!m) return [];

  let videoMap = null;
  try {
    videoMap = JSON.parse(JSON.parse(`"${m[2]}"`));
  } catch (_) {
    return [];
  }
  if (!videoMap || typeof videoMap !== 'object') return [];

  const gorevler = [];
  for (const [langKey, entries] of Object.entries(videoMap)) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      if (!entry?.link || !entry?.template) continue;
      const tpl = base64Decode(entry.template);
      const srcTpl = (tpl.match(/data-src=["']([^"']+)["']/i) || tpl.match(/src=["']([^"']+)["']/i) || [])[1];
      if (!srcTpl) continue;
      const embedUrl = (srcTpl.startsWith('//') ? `https:${srcTpl}` : srcTpl).replace('{url}', entry.link);
      const slug = String(entry.service_slug || '').toLowerCase();

      if (slug === 'vip' || /vidload\.top/i.test(embedUrl)) {
        gorevler.push(() => vidloadCoz(embedUrl, kok, langKey, entry.quality));
      } else if (slug === 'moly' || /vidmoly\./i.test(embedUrl)) {
        gorevler.push(() => vidmolyCoz(embedUrl, kok, langKey, entry.quality));
      }
    }
  }

  const cozumler = await Promise.all(gorevler.map((fn) => fn()));
  const gorulen = new Set();
  return cozumler.filter((s) => {
    if (!s || !s.url || gorulen.has(s.url)) return false;
    gorulen.add(s.url);
    return true;
  });
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
