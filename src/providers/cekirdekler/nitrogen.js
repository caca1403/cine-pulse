/* ==========================================================================
   CinePulse — "Nitrogen" çekirdeği (birinci taraf, bağımlılıksız) — YALNIZ TV
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca doğrudan akış (.m3u8 / .mp4) üretir; gömülü
   oynatıcı veya iframe ASLA döndürmez.
     • Arama ucu: GET {kok}/ara/oneri?q=<metin> → JSON { series:[{title,url,meta}] }
     • Bölüm adresi: {içerik}/season/{S}/episode/{E} (tutmazsa sezon listesinden)
     • Bölüm sayfasında `data-pv="<slug>"` + oynatıcı kökü (pilavyer* ailesi)
     • GET {oynatıcı}/assets/js/s.php?s=<slug> (Referer = bölüm sayfası)
       → `window.__PLAYER__` JSON içinde doğrudan HLS akışı (`stream`),
         ses rayları (`audios`) ve harici VTT altyazılar (`subs`).
     • Canlı doğrulama: HLS manifest (#EXTM3U) yoklanır; ölü yayın elenir.
     • Cloudflare/bot engeli görülürse gizli WebView çözücüsüne (sayfaAc) düşer.
   ========================================================================== */

import {
  metinAl,
  sadeles,
  adayBasliklar,
  tmdbBilgi,
  slugla,
  slugPuani,
  yilUyar,
  m3u8eCevir,
  ilki,
  trSesAdiMi,
  m3u8AudioSatiriTrMi,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';
import { pilavyerCoz } from '../extractors/pilavyer.js';
import { hlsDogrula } from '../extractors/ortak.js';
import {
  resolvePageInNativeWebView,
  hasNativeWebViewResolver,
} from '../../services/platform/androidWebViewResolver.js';

const AD = 'Nitrogen';
const VARSAYILAN_KOK = 'https://dizibal.org';
const VARSAYILAN_OYNATICI = 'https://pilavyerplay.top';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const YAYIN_UA = 'okhttp/4.9.2';

const norm = (s) => sadeles(String(s || '')).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

function kokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli) return canli.replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
}

/* Cloudflare/bot sayfası mı? (JSON ve #EXTM3U asla engel sayılmaz.) */
function engelMi(govde) {
  const s = String(govde || '');
  if (!s) return true;
  const kucuk = s.slice(0, 8000).toLowerCase();
  if (/^\s*[[{]/.test(kucuk) || kucuk.startsWith('#extm3u')) return false;
  if (/^\s*(access denied|404 not found)\s*$/i.test(kucuk)) return true;
  return [
    'just a moment',
    'attention required',
    'checking your browser',
    'enable javascript and cookies',
    'verifying you are human',
    'cf-chl',
    'cf_chl_',
    'you have been blocked',
    'ddos-guard',
    'error 1020',
    'error 1015',
    'too many requests',
  ].some((i) => kucuk.includes(i));
}

/* Sayfayı getir: önce hızlı düz HTTP, engel görülürse cihaz/masaüstü WebView. */
async function sayfaAc(adres, { ref = '', ms = 9000, json = false, webview = true } = {}) {
  const govdeAl = () => metinAl(adres, {
    ref: ref || undefined,
    ms,
    basliklar: {
      'User-Agent': UA,
      Accept: json ? 'application/json, text/plain, */*' : 'text/html,application/xhtml+xml,*/*',
      ...(json ? { 'X-Requested-With': 'XMLHttpRequest' } : {}),
    },
  });

  const govde = await govdeAl();
  if (!engelMi(govde)) return govde;
  if (!webview || !hasNativeWebViewResolver()) return '';

  try {
    const cozum = await resolvePageInNativeWebView(adres, { timeoutMs: 20000, media: false, referer: ref });
    if (!cozum?.ok) return '';
    let ham = /^\s*[[{]/.test(String(cozum.text || '')) ? String(cozum.text) : String(cozum.html || '');
    if (json && !/^\s*[[{]/.test(ham)) {
      const pre = ham.match(/<pre\b[^>]*>([\s\S]*?)<\/pre>/i)?.[1];
      if (pre) {
        ham = pre
          .replace(/&quot;/g, '"')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&amp;/g, '&')
          .replace(/&#0?39;/g, "'");
      }
    }
    return engelMi(ham) ? '' : ham;
  } catch (_) {
    return '';
  }
}

/* Öneri aramasından en iyi eşleşen dizi URL'lerini puanlayarak seçer. */
async function icerikBul(adaylar, hedefYil, kok) {
  const adayMap = new Map();
  const normAdaylar = [...new Set(adaylar.map(norm).filter((t) => t.length >= 2))];

  for (const soru of adaylar.slice(0, 3)) {
    const ham = await sayfaAc(`${kok}/ara/oneri?q=${encodeURIComponent(soru)}`, {
      ref: `${kok}/`,
      ms: 7000,
      json: true,
    });
    if (!ham) continue;
    let veri = null;
    try { veri = JSON.parse(ham); } catch (_) { veri = null; }
    const kartlar = Array.isArray(veri?.series) ? veri.series : [];

    for (const k of kartlar) {
      const url = String(k?.url || '').replace(/\/+$/, '');
      const baslik = String(k?.title || '').trim();
      if (!url || !baslik) continue;

      const kartYil = parseInt(String(k?.meta || '').match(/\b(19|20)\d{2}\b/)?.[0] || '', 10) || null;
      if (hedefYil && kartYil && Math.abs(kartYil - hedefYil) > 2) continue;

      const sp = slugPuani(baslik, adaylar);
      const tam = normAdaylar.includes(norm(baslik));
      let puan = tam ? 10 : sp === 3 ? 9 : sp === 2 ? 6 : sp === 1 ? 3 : 0;
      if (puan === 0) continue;

      if (hedefYil && kartYil && yilUyar(kartYil, hedefYil)) puan += 2;
      if (/\/series\//i.test(url)) puan += 1;

      const onceki = adayMap.get(url);
      if (!onceki || puan > onceki.puan) {
        adayMap.set(url, { url, puan });
      }
    }

    const enYuksek = Math.max(0, ...[...adayMap.values()].map((x) => x.puan));
    if (enYuksek >= 9) break;
  }

  const sirali = [...adayMap.values()]
    .filter((x) => x.puan >= 4)
    .sort((a, b) => b.puan - a.puan)
    .map((x) => x.url);

  if (sirali.length) return sirali.slice(0, 2);

  // Yedek: deterministik slug yolu
  const yedekler = [];
  for (const b of adaylar.slice(0, 2)) {
    const sl = slugla(b);
    if (sl) yedekler.push(`${kok}/series/${sl}`);
  }
  return [...new Set(yedekler)].slice(0, 2);
}

/* Bölüm HTML'inden data-pv işaretlerini ve pilavyer oynatıcı kökünü çıkarır. */
function oynaticiAdaylari(ham) {
  const isaretler = [...new Set([...String(ham || '').matchAll(/data-pv=["']([^"']+)["']/gi)].map((m) => m[1]))].slice(0, 3);
  if (!isaretler.length) return [];
  const hostlar = [...new Set(
    [...String(ham || '').matchAll(/https:\/\/(?:[a-z0-9-]+\.)*pilavyer[a-z0-9.-]*\.(?:top|com|net|org|io|xyz)/gi)].map((m) => m[0]),
  )];
  const host = hostlar.find((h) => /pilavyerplay\./i.test(h)) || hostlar[0] || VARSAYILAN_OYNATICI;
  return isaretler.map((slug) => ({ slug, host: host.replace(/\/+$/, '') }));
}

/* Bir data-pv işaretini canlı doğrudan HLS/MP4 akışına çözer; ölü ise null. */
async function oynaticiCoz(slug, host, referer) {
  const pvRes = await pilavyerCoz(slug, {
    playerOrigin: host,
    referer,
    ua: UA,
    dogrula: false,
    ms: 9000,
    sayfaAl: (u, o) => sayfaAc(u, { ref: o.ref, ms: o.ms }),
  });
  if (!pvRes?.url) return null;

  const akisUrl = m3u8eCevir(pvRes.url);
  const mp4Mu = /\.mp4(\?|$)/i.test(akisUrl);

  let pl = '';
  let kalite = '1080p';
  if (!mp4Mu) {
    const hls = await hlsDogrula(
      akisUrl,
      { 'User-Agent': YAYIN_UA, Referer: `${host}/`, Accept: '*/*' },
      { ms: 7000, parcaKontrol: false },
    );
    if (!hls) return null;
    pl = hls.pl || '';
    kalite = hls.kalite || '1080p';
  }

  const subtitles = (pvRes.subtitles || []).map((s) => ({
    ...s,
    label: s.label || (s.lang?.startsWith('tr') ? 'Türkçe Altyazı' : 'Altyazı'),
    name: s.name || s.label || (s.lang?.startsWith('tr') ? 'Türkçe Altyazı' : 'Altyazı'),
    title: s.title || s.label || (s.lang?.startsWith('tr') ? 'Türkçe Altyazı' : 'Altyazı'),
  }));

  // Ses rayı ve dil tespiti (window.__PLAYER__.audios + #EXT-X-MEDIA doğrulaması)
  const seslerJson = Array.isArray(pvRes.audios) ? pvRes.audios : [];
  const seslerM3u8 = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];

  const trSesJson = seslerJson.some((a) => trSesAdiMi(a?.label || '', a?.lang || ''));
  const trSesM3u8 = seslerM3u8.some(m3u8AudioSatiriTrMi);
  const trSes = trSesJson || trSesM3u8;

  const trAltyazi = subtitles.some((s) => s.lang.startsWith('tr') || /türk|turk/i.test(s.label));
  const sesSayisi = Math.max(seslerJson.length, seslerM3u8.length);
  const ciftSes = sesSayisi > 1;

  const diller = [];
  if (seslerJson.length) {
    for (const a of seslerJson) {
      const etiket = String(a?.label || a?.lang || '').trim();
      if (etiket && !diller.includes(etiket)) diller.push(etiket);
    }
  }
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

  return {
    url: akisUrl,
    host,
    kalite,
    format: mp4Mu ? 'mp4' : 'm3u8',
    trSes,
    trAltyazi,
    dilDurumu,
    diller,
    dilEtiketi,
    subtitles,
  };
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1) {
  if (tur === 'movie') return [];

  const bilgi = await tmdbBilgi(kimlik, 'tv');
  const adaylar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '').trim()];
  if (!adaylar.length) return [];

  const kok = kokAl();
  const sNo = +sezon || 1;
  const bNo = +bolum || 1;

  const icerikler = await icerikBul(adaylar, bilgi?.yil || null, kok);
  if (!icerikler.length) return [];

  const sonuc = [];
  const gorulen = new Set();

  for (const icerik of icerikler) {
    let adres = `${icerik}/season/${sNo}/episode/${bNo}`;
    let ham = await sayfaAc(adres, { ref: `${kok}/`, ms: 9000 });
    let oynaticilar = oynaticiAdaylari(ham);

    if (!oynaticilar.length) {
      const altAdres = `${icerik}/sezon-${sNo}/bolum-${bNo}`;
      const altHam = await sayfaAc(altAdres, { ref: `${kok}/`, ms: 8000 });
      const altOyn = oynaticiAdaylari(altHam);
      if (altOyn.length) {
        adres = altAdres;
        ham = altHam;
        oynaticilar = altOyn;
      }
    }

    if (!oynaticilar.length) {
      const liste = await sayfaAc(`${icerik}?sezon=${sNo}`, { ref: `${kok}/`, ms: 8000 });
      const yol = ilki(
        liste,
        new RegExp(`href=["']([^"']*/(?:season/${sNo}/episode/${bNo}|sezon-${sNo}/bolum-${bNo})/?)["']`, 'i'),
      );
      if (yol) {
        adres = yol.startsWith('http') ? yol : `${kok}${yol.startsWith('/') ? '' : '/'}${yol}`;
        ham = await sayfaAc(adres, { ref: icerik, ms: 9000 });
        oynaticilar = oynaticiAdaylari(ham);
      }
    }

    if (!oynaticilar.length) continue;

    const cozulmusler = await Promise.all(
      oynaticilar.map((o) => oynaticiCoz(o.slug, o.host, adres).catch(() => null)),
    );

    for (const c of cozulmusler) {
      if (!c || !c.url || gorulen.has(c.url)) continue;
      gorulen.add(c.url);
      const format = c.format || 'm3u8';
      sonuc.push({
        name: AD,
        title: `${AD} Sunucu ${sonuc.length + 1} · ${c.dilEtiketi}`,
        url: c.url,
        quality: c.kalite || '1080p',
        format,
        isHls: format === 'm3u8',
        isDirectVideo: true,
        oncedenDogrulandi: true,
        diller: c.diller,
        trSes: c.trSes,
        trAltyazi: c.trAltyazi,
        dilDurumu: c.dilDurumu,
        headers: {
          Referer: `${c.host}/`,
          Origin: c.host,
          'User-Agent': YAYIN_UA,
          Accept: '*/*',
        },
        ...(c.subtitles.length ? { subtitles: c.subtitles } : {}),
      });
    }

    if (sonuc.length) break;
  }

  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
