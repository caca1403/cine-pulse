/* ==========================================================================
   CinePulse — "Argon" çekirdeği (birinci taraf, bağımlılıksız) — FİLM + DİZİ
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca canlı doğrulanmış doğrudan akış (.m3u8 / .mp4)
   üretir; gömülü oynatıcı veya iframe ASLA döndürmez.

   Akış:
     • Arama: GET {kok}/api/search.php?q=<metin>
       → JSON { results:[{id,title,original_title,slug,year,type}] }
     • Sayfa: film için {kok}/{slug}, dizi için {kok}/dizi/{slug}/sezon-{S}/bolum-{E}
     • Kaynak: `window._vs` Base64 JSON dizisi (fragmanlar elenir)
       → oynatıcı ara sayfasındaki `#embed-frame` (veya doğrudan akış)
       → `/dl?op=get_stream&view_id=...&hash=...` JSON { url } + VTT altyazılar
     • Canlı doğrulama: HLS manifesti (#EXTM3U) veya MP4 Range yoklanır;
       #EXT-X-MEDIA ses raylarından ve altyazılardan dil durumu çıkarılır.
   ========================================================================== */

import {
  metinAl,
  tmdbBilgi,
  adayBasliklar,
  sadeles,
  slugla,
  slugPuani,
  yilUyar,
  m3u8eCevir,
  kaliteEtiket,
  ilki,
  sayfaKoduCoz,
  m3u8AudioSatiriTrMi,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';
import { sifreCoz } from '../kodCozler.js';
import {
  resolvePageInNativeWebView,
  hasNativeWebViewResolver,
} from '../../services/platform/androidWebViewResolver.js';

const AD = 'Argon';
const VARSAYILAN_KOK = 'https://liderfilmizle.vip';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const norm = (s) => sadeles(String(s || ''))
  .replace(/[^a-z0-9 ]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const kacisCoz = (s) => String(s || '')
  .replace(/\\u0026/gi, '&')
  .replace(/\\u002f/gi, '/')
  .replace(/\\\//g, '/')
  .replace(/&amp;/g, '&');

function kokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli) return canli.replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
}

function base64Coz(b64) {
  const temiz = String(b64 || '').replace(/\s+/g, '');
  if (!temiz) return '';
  try {
    if (typeof atob === 'function') {
      const bin = atob(temiz);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      return new TextDecoder('utf-8').decode(bytes);
    }
  } catch (_) {}
  try {
    if (typeof Buffer !== 'undefined') return Buffer.from(temiz, 'base64').toString('utf8');
  } catch (_) {}
  return '';
}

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

async function sayfaAc(adres, { ref = '', ms = 9000, json = false, webview = true } = {}) {
  const govde = await metinAl(adres, {
    ref: ref || undefined,
    ms,
    basliklar: {
      'User-Agent': UA,
      Accept: json ? 'application/json, text/plain, */*' : 'text/html,application/xhtml+xml,*/*',
      ...(json ? { 'X-Requested-With': 'XMLHttpRequest' } : {}),
    },
  });
  if (!engelMi(govde)) return govde;
  if (!webview || !hasNativeWebViewResolver()) return '';
  try {
    const cozum = await resolvePageInNativeWebView(adres, { timeoutMs: 20000, media: false, referer: ref });
    if (!cozum?.ok) return '';
    const ham = /^\s*[[{]/.test(String(cozum.text || '')) ? String(cozum.text) : String(cozum.html || '');
    return engelMi(ham) ? '' : ham;
  } catch (_) {
    return '';
  }
}

/* Reklam/tuzak yayınlarını eler. */
function yayinKabulMi(url) {
  const u = String(url || '').trim();
  if (!/^https?:\/\//i.test(u)) return false;
  if (/diziroom\.com|hitbet|betoffice|videosample/i.test(u)) return false;
  return /\.(m3u8|mp4|txt)(\?|#|$)/i.test(u) || /\/hls\d*\//i.test(u) || /master\.(?:m3u8|txt)/i.test(u);
}

/* Canlı HLS manifestini indirir (#EXTM3U şart) ve ses/kalite bilgisini okur. */
async function hlsDogrula(url, origin, ua = UA) {
  const metin = await metinAl(url, {
    ms: 8000,
    basliklar: { 'User-Agent': ua, Accept: '*/*', Referer: `${origin}/` },
  });
  if (!/#EXTM3U/.test(String(metin).slice(0, 300))) return null;
  const kalite = kaliteEtiket(metin) || '1080p';
  const sesSatirlari = String(metin).match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
  const diller = [];
  for (const s of sesSatirlari) {
    const ad = (s.match(/NAME="([^"]+)"/i) || [])[1];
    const kod = (s.match(/LANGUAGE="?([^",\s]+)"?/i) || [])[1];
    const etiket = ad || kod;
    if (etiket && !diller.includes(etiket)) diller.push(etiket);
  }
  const trSes = sesSatirlari.some(
    m3u8AudioSatiriTrMi,
  );
  return { kalite, diller, trSes, sesSayisi: sesSatirlari.length };
}

/* Canlı MP4 bağlantısını küçük aralık isteğiyle doğrular. */
async function mp4Dogrula(url, origin) {
  try {
    const probe = await fetch(url, {
      headers: { 'User-Agent': UA, Referer: `${origin}/`, Range: 'bytes=0-1023' },
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(7000) : undefined,
    });
    if (!probe.ok) return false;
    const ct = String(probe.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('text/plain') || ct.includes('application/json')) return false;
    return ct.includes('video/') || ct.includes('octet-stream') || probe.status === 206;
  } catch (_) {
    return false;
  }
}

/* PlayerJS `subtitle` dizesini harici VTT listesine ayrıştırır. */
function altyaziAyristir(subStr, origin) {
  const cikti = [];
  if (!subStr) return cikti;
  for (const parca of String(subStr).split(',')) {
    const temiz = parca.trim();
    if (!temiz) continue;
    const m = temiz.match(/^\[([^\]]+)\](.+)$/);
    const hamEtiket = m ? m[1].trim() : 'Altyazı';
    const hamYol = kacisCoz(m ? m[2].trim() : temiz);
    if (!hamYol || /\.(jpg|jpeg|png|webp)(\?|$)/i.test(hamYol)) continue;
    const tamUrl = /^https?:\/\//i.test(hamYol)
      ? hamYol
      : `${origin}${hamYol.startsWith('/') ? '' : '/'}${hamYol}`;
    const dusuk = sadeles(hamEtiket);
    const lang = /turk|tr/.test(dusuk) ? 'tr' : (/ing|eng|en/.test(dusuk) ? 'en' : 'und');
    const label = lang === 'tr' ? 'Türkçe Altyazı' : (lang === 'en' ? 'İngilizce Altyazı' : hamEtiket);
    cikti.push({
      id: `sub_${lang}_${cikti.length}`,
      label,
      lang,
      language: lang,
      title: label,
      name: label,
      url: tamUrl,
    });
  }
  return cikti;
}

/* Arama API'si ile en iyi eşleşen içerik yolunu seçer. */
async function icerikBul(adaylar, hedefYil, tur, kok) {
  const normAdaylar = [...new Set(adaylar.map(norm).filter((t) => t.length >= 2))];
  const adayMap = new Map();
  const beklenenTip = tur === 'tv' ? 'series' : 'movie';

  for (const soru of adaylar.slice(0, 3)) {
    const ham = await sayfaAc(`${kok}/api/search.php?q=${encodeURIComponent(soru)}`, {
      ref: `${kok}/`,
      ms: 7000,
      json: true,
    });
    if (!ham) continue;
    let veri = null;
    try { veri = JSON.parse(ham); } catch (_) { veri = null; }
    const sonuclar = Array.isArray(veri?.results) ? veri.results : [];

    for (const r of sonuclar) {
      const slug = String(r?.slug || '').trim().replace(/^\/+/, '');
      if (!slug) continue;
      const tip = String(r?.type || '').toLowerCase();
      if (tip && tip !== beklenenTip) continue;

      const kartYil = parseInt(String(r?.year || ''), 10) || null;
      if (hedefYil && kartYil && Math.abs(kartYil - hedefYil) > 2) continue;

      const basliklar = [r?.original_title, r?.title].map((x) => String(x || '').trim()).filter(Boolean);
      let enPuan = 0;
      for (const b of basliklar) {
        const sp = slugPuani(b, adaylar);
        const tam = normAdaylar.includes(norm(b));
        const p = tam ? 10 : (sp === 3 ? 9 : (sp === 2 ? 6 : (sp === 1 ? 3 : 0)));
        if (p > enPuan) enPuan = p;
      }
      if (enPuan === 0) continue;
      if (hedefYil && kartYil && yilUyar(kartYil, hedefYil)) enPuan += 2;

      const yol = tip === 'series' ? `${kok}/dizi/${slug}` : `${kok}/${slug}`;
      const onceki = adayMap.get(yol);
      if (!onceki || enPuan > onceki.puan) {
        adayMap.set(yol, { url: yol, puan: enPuan });
      }
    }

    const enYuksek = Math.max(0, ...[...adayMap.values()].map((x) => x.puan));
    if (enYuksek >= 10) break;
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
    if (sl) yedekler.push(tur === 'tv' ? `${kok}/dizi/${sl}` : `${kok}/${sl}`);
  }
  return [...new Set(yedekler)].slice(0, 2);
}

/* Sayfa HTML'inden window._vs kaynaklarını ve sekme etiketlerini çıkarır. */
function kaynaklariAyristir(html) {
  const etiketMap = new Map();
  for (const m of String(html || '').matchAll(/<button\b([^>]*)>([\s\S]{0,200}?)<\/button>/gi)) {
    const sid = ilki(m[1], /data-source-id=["']([^"']+)["']/i);
    if (sid) etiketMap.set(sid, m[2].replace(/<[^>]+>/g, ' ').trim());
  }

  const kaynaklar = [];
  const vsHam = ilki(html, /window\._vs\s*=\s*['"]([^'"]+)['"]/i);
  if (vsHam) {
    try {
      const cozulmus = base64Coz(vsHam);
      const liste = JSON.parse(cozulmus);
      if (Array.isArray(liste)) {
        for (const item of liste) {
          const id = String(item?.id || '').trim();
          const url = kacisCoz(item?.url || '').trim();
          if (!url || id === 'trailer' || /youtube\.com|youtu\.be/i.test(url)) continue;
          kaynaklar.push({ id, url, etiket: etiketMap.get(id) || '' });
        }
      }
    } catch (_) {}
  }
  return kaynaklar;
}

/* Gömülü oynatıcıyı canlı doğrudan akışa (.m3u8 / .mp4) çözer. */
async function oynaticiCoz(embedUrl, sayfaRef, etiketIpucu = '') {
  let hedefUrl = embedUrl.startsWith('//') ? `https:${embedUrl}` : embedUrl;
  if (!/^https?:\/\//i.test(hedefUrl)) return null;

  let ref = sayfaRef;
  let html = await sayfaAc(hedefUrl, { ref, ms: 9000 });
  if (!html) return null;

  // Ara sarmalayıcı (#embed-frame) varsa iç embed'e geç
  const icIframe = ilki(html, /<iframe\b[^>]*id=["']embed-frame["'][^>]*src=["']([^"']+)["']/i)
    || ilki(html, /<iframe\b[^>]*src=["'](https?:\/\/[^"']*\/embed-[^"']+)["']/i);
  if (icIframe) {
    try { ref = `${new URL(hedefUrl).origin}/`; } catch (_) {}
    hedefUrl = icIframe.startsWith('//') ? `https:${icIframe}` : icIframe;
    html = await sayfaAc(hedefUrl, { ref, ms: 9000 });
    if (!html) return null;
  }

  let origin = '';
  try { origin = new URL(hedefUrl).origin; } catch (_) { return null; }

  // Çerezleri topla ($.cookie('k','v'))
  const cerezler = [];
  for (const m of html.matchAll(/\$\.cookie\(\s*['"]([^'"]+)['"]\s*,\s*['"]([^'"]*)['"]/g)) {
    cerezler.push(`${m[1]}=${m[2]}`);
  }

  // 1) /dl?op=get_stream... JSON ucu
  let akisUrl = '';
  const streamPath = ilki(html, /fetch\(\s*['"]([^'"]*\/dl\?op=get_stream[^'"]*)['"]/i);
  if (streamPath) {
    const apiUrl = /^https?:\/\//i.test(streamPath) ? streamPath : `${origin}${streamPath.startsWith('/') ? '' : '/'}${streamPath}`;
    try {
      const yanit = await fetch(apiUrl, {
        headers: {
          'User-Agent': UA,
          Accept: '*/*',
          Referer: hedefUrl,
          Origin: origin,
          'X-Requested-With': 'XMLHttpRequest',
          'Sec-Fetch-Site': 'same-origin',
          'Sec-Fetch-Mode': 'cors',
          ...(cerezler.length ? { Cookie: cerezler.join('; ') } : {}),
        },
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
      });
      if (yanit.ok) {
        const j = await yanit.json();
        if (j?.url) akisUrl = kacisCoz(j.url);
      }
    } catch (_) {}
  }

  // 2) Yedek: şifreli/packer veya doğrudan akış URL'si
  if (!akisUrl) {
    const aday = sayfaKoduCoz(html, { kok: hedefUrl })
      || sifreCoz(html)
      || (html.replace(/\\\//g, '/').match(/https?:\/\/[^"'\s<>\\]+\.(?:m3u8|mp4)[^"'\s<>\\]*/gi) || [])
        .find((u) => yayinKabulMi(u))
      || '';
    akisUrl = aday;
  }

  if (!akisUrl) return null;
  if (akisUrl.startsWith('//')) akisUrl = `https:${akisUrl}`;
  else if (akisUrl.startsWith('/')) akisUrl = `${origin}${akisUrl}`;
  akisUrl = m3u8eCevir(akisUrl);
  if (!yayinKabulMi(akisUrl)) return null;

  // Harici VTT altyazılar
  const subStr = ilki(html, /["']subtitle["']\s*:\s*["']([^"']+)["']/i);
  const subtitles = altyaziAyristir(subStr, origin);

  const mp4Mu = /\.mp4(\?|$)/i.test(akisUrl);
  let kalite = '1080p';
  let hlsBilgi = null;
  if (mp4Mu) {
    if (!(await mp4Dogrula(akisUrl, origin))) return null;
  } else {
    hlsBilgi = await hlsDogrula(akisUrl, origin, UA);
    if (!hlsBilgi) return null;
    kalite = hlsBilgi.kalite || '1080p';
  }

  const ipucu = sadeles(`${etiketIpucu} ${ilki(html, /\btitle\s*:\s*["']([^"']+)["']/i)}`);
  const trSes = hlsBilgi && hlsBilgi.sesSayisi > 0
    ? Boolean(hlsBilgi.trSes)
    : Boolean(hlsBilgi?.trSes) || /dublaj|\bdual\b/.test(ipucu);
  const trAltyazi = subtitles.some((s) => s.lang === 'tr') || /altyaz/.test(ipucu);
  const ciftSes = (hlsBilgi?.sesSayisi || 0) > 1 || /\bdual\b/.test(ipucu);

  const diller = hlsBilgi?.diller?.length ? [...hlsBilgi.diller] : [];
  if (!diller.length) {
    if (trSes) diller.push('tr');
    if (trAltyazi) diller.push('altyazi');
    if (!diller.length) diller.push('orijinal');
  }

  const dilDurumu = trSes ? 'dublaj' : (trAltyazi ? 'altyazi' : 'orijinal');
  let dilEtiketi = 'Orijinal';
  if (trSes && ciftSes && trAltyazi) dilEtiketi = 'Çift Ses (Dublaj + Altyazı)';
  else if (trSes && ciftSes) dilEtiketi = 'Çift Ses (Türkçe Dublaj)';
  else if (trSes && trAltyazi) dilEtiketi = 'Türkçe Dublaj + Altyazı';
  else if (trSes) dilEtiketi = 'Türkçe Dublaj';
  else if (trAltyazi) dilEtiketi = 'Türkçe Altyazı';

  return {
    url: akisUrl,
    origin,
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

export async function getStreams(kimlik, tur = 'movie', sezon = 1, bolum = 1) {
  const tip = tur === 'tv' ? 'tv' : 'movie';
  const bilgi = await tmdbBilgi(kimlik, tip);
  const adaylar = bilgi ? adayBasliklar(bilgi) : [String(kimlik || '').trim()];
  if (!adaylar.length) return [];

  const kok = kokAl();
  const sNo = +sezon || 1;
  const bNo = +bolum || 1;

  const icerikler = await icerikBul(adaylar, bilgi?.yil || null, tip, kok);
  if (!icerikler.length) return [];

  const sonuc = [];
  const gorulen = new Set();

  for (const icerik of icerikler) {
    let sayfaUrl = tip === 'tv' ? `${icerik}/sezon-${sNo}/bolum-${bNo}` : icerik;
    let html = await sayfaAc(sayfaUrl, { ref: `${kok}/`, ms: 9000 });
    let kaynaklar = kaynaklariAyristir(html);

    if (tip === 'tv' && !kaynaklar.length) {
      const diziHtml = await sayfaAc(icerik, { ref: `${kok}/`, ms: 8000 });
      const epYol = ilki(
        diziHtml,
        new RegExp(`href=["']([^"']*/sezon-${sNo}/bolum-${bNo}/?)["']`, 'i'),
      );
      if (epYol) {
        sayfaUrl = epYol.startsWith('http') ? epYol : `${kok}${epYol.startsWith('/') ? '' : '/'}${epYol}`;
        html = await sayfaAc(sayfaUrl, { ref: icerik, ms: 9000 });
        kaynaklar = kaynaklariAyristir(html);
      }
    }

    if (!kaynaklar.length) continue;

    const cozumler = await Promise.all(
      kaynaklar.slice(0, 6).map((k) => oynaticiCoz(k.url, sayfaUrl, k.etiket).catch(() => null)),
    );

    for (const c of cozumler) {
      if (!c || !c.url || gorulen.has(c.url)) continue;
      gorulen.add(c.url);
      const format = c.format || 'm3u8';
      sonuc.push({
        name: AD,
        title: `${AD} Sunucu ${sonuc.length + 1} · ${c.kalite} · ${c.dilEtiketi}`,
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
          Referer: `${c.origin}/`,
          Origin: c.origin,
          'User-Agent': UA,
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
