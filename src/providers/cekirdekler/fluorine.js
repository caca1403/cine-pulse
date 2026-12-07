/* ==========================================================================
   CinePulse — "Fluorine" çekirdeği (birinci taraf, bağımlılıksız) — YALNIZ TV
   --------------------------------------------------------------------------
   Kısa dizi (short-drama) doğrudan akış çekirdeği — 0 iframe kuralı.
   Yalnızca canlı doğrulanan doğrudan .m3u8 (HLS) veya .mp4 akışları döndürür;
   gömülü oynatıcı / iframe ASLA üretmez.

   Kapsanan çalışan kaynak hatları (2026-11 canlı doğrulama):
     • Hat A (ddz): /search?q= + /izle/{slug}?s=S&e=E → data-episode-id →
       /api/playback?episodeId= (Sec-Fetch-Site: same-origin ile 200) →
       doğrudan .mp4 / .m3u8 (+ varsa doğrulanmış WebVTT altyazı).
     • Hat B (sz): /search?q= (<h3> başlık + strict kimlik kapısı) →
       /watch/{slug}/{S}/{E} (oturum çerezi) → externalSources.dublaj &
       externalSources.altyazi → doğrudan CDN veya /media/... çözümleme →
       #EXTM3U canlı doğrulamalı .m3u8 (+ doğrulanmış WebVTT altyazı).
     • Not: dramalar.com canlı taramada zaman aşımına düştüğü (erişilemez)
       için bilinçli olarak dışlandı — gereksiz gecikme üretmez.
   ========================================================================== */

import { adayBasliklar, tmdbBilgi } from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';
import { apiUrl } from '../../services/altyapi/apiOrigin.js';
import {
  resolvePageInNativeWebView,
  hasNativeWebViewResolver,
  looksBlocked,
} from '../../services/platform/androidWebViewResolver.js';

const AD = 'Fluorine';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const VARSAYILAN_KOK_A = 'https://dramadizilerim1.com';
const KOK_B = 'https://shortizle.net';

function kokAAl() {
  try {
    const canli = alanYaniti()?.domains?.[AD];
    if (canli && /^https?:\/\//i.test(canli)) return String(canli).replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK_A;
}

const KIMLIK_GURULTU = new Set([
  'hd', 'full', 'vip', 'izle', 'seyret', 'film', 'dizi', 'anime', 'turkce',
  'dublaj', 'dublajli', 'dublaji', 'altyazili', 'altyazi', 'sezon', 'bolum',
  'bolumu', 'bolumler', 'tum', 'fragman', 'filmi', 'dizisi', 'tr', 'dub', 'sub',
  'kisa', 'kisadizi', 'mini', 'ozel', 'sesli', 'seslendirme',
]);

function baslikTemizle(raw) {
  return String(raw || '')
    .replace(/^\s*(?:\(|\[)?\s*(?:t[üu]rk[çc]e\s*)?(?:dublaj(?:l[ıi])?|altyaz[ıi](?:l[ıi])?|tr\s*dublaj|tr\s*altyaz[ıi])\s*(?:\)|\])?\s*[:\-–—|]*\s*/i, '')
    .replace(/\s*(?:\(|\[)\s*(?:t[üu]rk[çc]e\s*)?(?:dublaj(?:l[ıi])?|altyaz[ıi](?:l[ıi])?|tr\s*dublaj|tr\s*altyaz[ıi]|full|hd|1080p)\s*(?:\)|\])\s*$/i, '')
    .replace(/\s*(?:[İI]zle)?\s*[—–\-|]\s*(?:T[üu]rk[çc]e\s*)?(?:Dublaj(?:l[ıi])?|Altyaz[ıi](?:l[ıi])?)(?:\s*[·•|\-–—]\s*\d+\s*B[öo]l[üu]m)?[\s\S]*$/i, '')
    .replace(/\s*[·•|\-–—]\s*\d+\s*B[öo]l[üu]m[\s\S]*$/i, '')
    .replace(/\s+(?:t[üu]rk[çc]e\s+)?(?:dublaj(?:l[ıi])?|altyaz[ıi](?:l[ıi])?|full\s*hd|izle)\s*$/i, '')
    .trim();
}

function htmlTemizle(raw) {
  return String(raw || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .trim();
}

function turkceSlug(baslik) {
  if (!baslik) return '';
  return String(baslik)
    .toLowerCase()
    .trim()
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function slugInsanlastir(slug) {
  return String(slug || '')
    .replace(/^(?:ddz_|dml_|sz_|dp_|sdp_|diz_)/i, '')
    .replace(/^dublajli[-_]/i, '')
    .replace(/-[a-z0-9]{4}$/i, '') // shortizle rastgele 4 karakter soneki
    .replace(/[-_]+/g, ' ')
    .trim();
}

function kimlikAnahtari(deger) {
  if (!deger) return '';
  return String(deger)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[ğüşıöçĞÜŞİÖÇ]/g, (ch) => ({
      ğ: 'g', ü: 'u', ş: 's', ı: 'i', ö: 'o', ç: 'c',
      Ğ: 'g', Ü: 'u', Ş: 's', İ: 'i', Ö: 'o', Ç: 'c',
    }[ch]))
    .replace(/['’ʼ`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w && w.length > 1 && !KIMLIK_GURULTU.has(w) && !/^(?:19|20)\d{2}$/.test(w))
    .join(' ');
}

function yilCikar(deger) {
  const m = String(deger || '').match(/\b(?:19|20)\d{2}\b/);
  return m ? parseInt(m[0], 10) : null;
}

function kimlikEslesirMi(aday, hedefler, hedefYil = null) {
  const adayK = kimlikAnahtari(aday);
  if (!adayK) return false;
  const liste = (Array.isArray(hedefler) ? hedefler : [hedefler]).filter(Boolean);
  const adayYil = yilCikar(aday);
  const bilinenYillar = [Number(hedefYil) || null, ...liste.map(yilCikar)].filter(Boolean);
  if (adayYil && bilinenYillar.length && !bilinenYillar.some((y) => Math.abs(adayYil - y) <= 1)) {
    return false;
  }
  return liste.some((t) => kimlikAnahtari(t) === adayK);
}

function cfEngeliMi(metin) {
  const s = String(metin || '').slice(0, 6000).toLowerCase();
  if (!s) return false;
  if (/^\s*[[{]/.test(s) || s.startsWith('#extm3u')) return false;
  return /just a moment|cf-challenge|challenge-platform|attention required|checking your browser|verifying you are human/i.test(s);
}

function vttSrtMi(metin, contentType = '') {
  if (/text\/html/i.test(String(contentType || ''))) return false;
  const bas = String(metin || '').replace(/^\uFEFF/, '').trimStart().slice(0, 4000);
  if (!bas || /^\s*(?:<!doctype|<html|<\?xml|<script)/i.test(bas)) return false;
  if (/^WEBVTT/i.test(bas)) return true;
  return /\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->/.test(bas);
}

/* ── HTTP Yardımcıları (Tarayıcı/Masaüstü proxy + Node doğrudan + CF WebView) ─ */

async function istekAt(url, { headers = {}, timeout = 18000, method = 'GET', rotaKodu = '', cookieKovasi = null } = {}) {
  const tarayici = typeof window !== 'undefined';
  let hedef = url;

  if (tarayici) {
    if (rotaKodu) {
      try {
        const u = new URL(url);
        hedef = `/api/${rotaKodu}${u.pathname}${u.search}`;
      } catch (_) {
        hedef = url;
      }
      if (window.CinePulseDesktop?.isDesktop === true) hedef = apiUrl(hedef);
    } else if (window.CinePulseDesktop?.isDesktop === true) {
      hedef = apiUrl(`/api/proxy?url=${encodeURIComponent(url)}&ref=${encodeURIComponent(headers.Referer || '')}`);
    }
  }

  const birlesik = { 'User-Agent': UA, ...headers };
  if (cookieKovasi && cookieKovasi.size && !birlesik.Cookie) {
    birlesik.Cookie = [...cookieKovasi.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  for (let deneme = 0; deneme < 2; deneme++) {
    try {
      const res = await fetch(hedef, {
        method,
        headers: birlesik,
        redirect: 'follow',
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeout) : undefined,
      });

      if (res.status >= 502 && deneme === 0 && (method === 'GET' || method === 'HEAD')) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }

      if (cookieKovasi && typeof res.headers?.getSetCookie === 'function') {
        try {
          for (const c of res.headers.getSetCookie()) {
            const parca = String(c).split(';')[0];
            const eq = parca.indexOf('=');
            if (eq > 0) cookieKovasi.set(parca.slice(0, eq).trim(), parca.slice(eq + 1).trim());
          }
        } catch (_) {}
      }

      if (res.ok) {
        if (method === 'GET' && hasNativeWebViewResolver()) {
          const klon = await res.clone().text().catch(() => '');
          if (cfEngeliMi(klon)) {
            const cozum = await resolvePageInNativeWebView(url, { timeoutMs: 18000, media: false, referer: headers.Referer || '' });
            if (cozum?.ok && !looksBlocked(cozum)) {
              return new Response(cozum.html || cozum.text || '', {
                status: 200,
                headers: { 'Content-Type': 'text/html; charset=utf-8' },
              });
            }
            return null;
          }
        }
        return res;
      }

      if ((res.status === 403 || res.status === 503) && method === 'GET' && hasNativeWebViewResolver()) {
        const cozum = await resolvePageInNativeWebView(url, { timeoutMs: 18000, media: false, referer: headers.Referer || '' });
        if (cozum?.ok && !looksBlocked(cozum)) {
          return new Response(cozum.html || cozum.text || '', {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          });
        }
      }
      return null;
    } catch (_) {
      if (deneme === 0 && (method === 'GET' || method === 'HEAD')) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      return null;
    }
  }
  return null;
}

function loopbackProxyMi(url) {
  if (!url) return true;
  return /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//i.test(url) || /\/api\/(?:hls_)?proxy/i.test(url);
}

/* Canlı akış doğrulama: HLS (#EXTM3U) veya MP4 (200/206 + HTML değil). */
async function akisDogrula(url, format, headers) {
  if (!url || !/^https?:\/\//i.test(url) || loopbackProxyMi(url)) return false;
  try {
    if (format === 'm3u8') {
      const r = await fetch(url, {
        headers: { 'User-Agent': UA, ...headers, Accept: '*/*' },
        redirect: 'follow',
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined,
      });
      if (!r.ok) return false;
      const body = await r.text().catch(() => '');
      return /#EXTM3U/.test(body.slice(0, 128));
    }
    const r = await fetch(url, {
      headers: { 'User-Agent': UA, ...headers, Range: 'bytes=0-1023', Accept: '*/*' },
      redirect: 'follow',
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
    });
    if (r.status !== 200 && r.status !== 206) return false;
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) return false;
    return ct.includes('video/') || ct.includes('application/octet-stream') || ct.includes('binary') || !ct;
  } catch (_) {
    return false;
  }
}

async function altyaziDogrula(adaylar) {
  const canli = [];
  const gorulen = new Set();
  for (const t of adaylar || []) {
    if (!t?.url || gorulen.has(t.url)) continue;
    gorulen.add(t.url);
    try {
      const r = await fetch(t.url, {
        headers: { 'User-Agent': UA, ...(t.headers || {}), Accept: '*/*' },
        redirect: 'follow',
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(6000) : undefined,
      });
      if (!r.ok) continue;
      const ct = r.headers.get('content-type') || '';
      const metin = await r.text().catch(() => '');
      if (vttSrtMi(metin, ct)) canli.push(t);
    } catch (_) {}
  }
  return canli;
}

/* ── HAT A: DramaDizilerim (/izle + /api/playback) ─────────────────────────── */

async function hatAGetir({ basliklar, dogrudanSlug = '', yil = null, sezon = 1, bolum = 1, dublajTercihi = false }) {
  const kokA = kokAAl();
  const adaySluglar = [];
  const gorulenSlug = new Set();
  const adayEkle = (s, kartBaslik = '') => {
    if (!s || gorulenSlug.has(s)) return;
    gorulenSlug.add(s);
    adaySluglar.push({ slug: s, kartBaslik });
  };

  if (dogrudanSlug) {
    adayEkle(dogrudanSlug, '');
  } else {
    // 1) Doğrudan slug denemesi (HEAD hızlı kontrol; dublaj tercihi varsa dublajli- öneki önce)
    for (const b of basliklar.slice(0, 3)) {
      const s = turkceSlug(b);
      if (!s) continue;
      const slugDenemeleri = dublajTercihi ? [`dublajli-${s}`, s] : [s];
      for (const denemeSlug of slugDenemeleri) {
        const yol = bolum <= 1 && sezon <= 1 ? `/izle/${denemeSlug}` : `/izle/${denemeSlug}?s=${sezon}&e=${bolum}`;
        const r = await istekAt(`${kokA}${yol}`, {
          method: 'HEAD',
          timeout: 10000,
          rotaKodu: 'ddz',
          headers: { Referer: `${kokA}/` },
        });
        if (r && r.ok) {
          adayEkle(denemeSlug, '');
          break;
        }
      }
      if (adaySluglar.length) break;
    }

    // 2) Arama + strict kimlik kapısı (tüm eşleşen slug'ları topla; dublaj tercihi varsa dublajli- öne al)
    if (!adaySluglar.length) {
      for (const b of basliklar.slice(0, 3)) {
        if (b.length < 2) continue;
        const r = await istekAt(`${kokA}/diziler?q=${encodeURIComponent(b)}`, {
          timeout: 18000,
          rotaKodu: 'ddz',
          headers: { Referer: `${kokA}/` },
        });
        if (!r) continue;
        const html = await r.text().catch(() => '');
        if (!html) continue;

        const bulunanlar = [];
        const kartRe = /<a[^>]+href=["'](?:https?:\/\/dramadizilerim1?\.com)?\/dizi\/([a-zA-Z0-9_-]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
        let m;
        while ((m = kartRe.exec(html)) !== null) {
          const s = m[1];
          const ic = m[2];
          if (!/<img\b/i.test(ic) && !/url\(/i.test(ic)) continue;
          const tM = ic.match(/alt=["']([^"']+)["']/i) || ic.match(/<h[2-6][^>]*>([\s\S]*?)<\/h[2-6]>/i);
          const ad = htmlTemizle(tM ? tM[1] : '')
            .replace(/\s*(?:İzle|Izle)?\s*[—–\-|]\s*(?:Türkçe\s*)?(?:Dublajl?[ıi]|Altyaz[ıi]l?[ıi])(?:\s*[·•|\-–—]\s*\d+\s*Bölüm)?[\s\S]*$/i, '')
            .replace(/\s*[·•|\-–—]\s*\d+\s*Bölüm[\s\S]*$/i, '')
            .replace(/\s+poster$/i, '')
            .replace(/\s*dizi afi[şs]i$/i, '')
            .trim() || slugInsanlastir(s);
          if (kimlikEslesirMi(ad, basliklar, yil) || kimlikEslesirMi(slugInsanlastir(s), basliklar, yil)) {
            bulunanlar.push({ slug: s, kartBaslik: ad, dublaj: /dublaj/i.test(s) });
          }
        }
        if (bulunanlar.length) {
          bulunanlar.sort((a, b2) => (dublajTercihi ? (b2.dublaj - a.dublaj) : (a.dublaj - b2.dublaj)));
          for (const item of bulunanlar.slice(0, 3)) adayEkle(item.slug, item.kartBaslik);
          break;
        }
      }
    }
  }

  if (!adaySluglar.length) return [];

  for (const { slug, kartBaslik } of adaySluglar) {
    // 3) İzleme sayfası
    const izleYol = bolum <= 1 && sezon <= 1 ? `/izle/${slug}` : `/izle/${slug}?s=${sezon}&e=${bolum}`;
    const izleUrl = `${kokA}${izleYol}`;
    const wr = await istekAt(izleUrl, {
      timeout: 10000,
      rotaKodu: 'ddz',
      headers: { Referer: `${kokA}/` },
    });
    if (!wr) continue;
    const html = await wr.text().catch(() => '');
    if (!html) continue;

    // 3b) Sayfa başlığı kimlik kapısı (doğrudan slug verilmediyse)
    const sayfaBaslikHam = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
    const sayfaBaslik = htmlTemizle(sayfaBaslikHam)
      .replace(/\s*\d+\s*\.?\s*(?:b[oö]l[uü]m|sezon)\b[\s\S]*$/i, '')
      .replace(/\s*[|\-–]\s*Drama\s*Dizilerim[\s\S]*$/i, '')
      .trim();
    if (!dogrudanSlug && sayfaBaslik && !kimlikEslesirMi(sayfaBaslik, basliklar, yil)) {
      continue;
    }

    // 4) episodeId → /api/playback (Sec-Fetch-Site: same-origin zorunlu)
    const epId = html.match(/data-episode-id=["']([^"']+)["']/i)?.[1]
      || html.match(/"episodeId":"([^"]+)"/i)?.[1]
      || '';
    if (!epId) continue;

    const pbRes = await istekAt(`${kokA}/api/playback?episodeId=${encodeURIComponent(epId)}`, {
      timeout: 10000,
      rotaKodu: 'ddz',
      headers: {
        Referer: izleUrl,
        Accept: '*/*',
        'Sec-Fetch-Dest': 'empty',
        'Sec-Fetch-Mode': 'cors',
        'Sec-Fetch-Site': 'same-origin',
      },
    });
    if (!pbRes) continue;
    const pb = await pbRes.json().catch(() => null);
    if (!pb || !pb.url) continue;

    const adayUrller = [pb.url, ...(Array.isArray(pb.fallbackUrls) ? pb.fallbackUrls : [])]
      .filter((u) => typeof u === 'string' && u.trim())
      .map((u) => (u.startsWith('/') ? `${kokA}${u}` : u));

    const dublaj = /dublaj/i.test(`${kartBaslik} ${sayfaBaslik} ${slug}`);
    const akisBasliklari = {
      Referer: izleUrl,
      Origin: kokA,
      'User-Agent': UA,
    };

    // Altyazı adayları (varsa)
    const hamAltyazilar = [];
    if (Array.isArray(pb.captions)) {
      for (const c of pb.captions) {
        const cu = typeof c === 'string' ? c : (c?.url || c?.src || '');
        if (!cu) continue;
        const tam = cu.startsWith('/') ? `${kokA}${cu}` : cu;
        hamAltyazilar.push({
          url: tam,
          src: tam,
          label: (typeof c === 'object' && c?.label) || 'Türkçe',
          language: (typeof c === 'object' && (c?.lang || c?.language || c?.locale)) || 'tr',
          headers: { Referer: `${kokA}/`, 'User-Agent': UA },
        });
      }
    }

    for (const streamUrl of adayUrller) {
      const format = (pb.kind === 'hls' || /\.m3u8(\?|$)|mpegurl/i.test(streamUrl)) ? 'm3u8' : 'mp4';
      const dogru = await akisDogrula(streamUrl, format, akisBasliklari);
      if (!dogru) continue;
      const subtitles = hamAltyazilar.length ? await altyaziDogrula(hamAltyazilar) : [];
      return [{
        url: streamUrl,
        format,
        quality: '1080p',
        dublaj,
        subtitles,
        headers: akisBasliklari,
      }];
    }
  }

  return [];
}

/* ── HAT B: Shortizle (/search + /watch/{slug}/{S}/{E}) ────────────────────── */

function kacisliAlan(ad) {
  return new RegExp(`${ad}\\\\*":\\\\*"([^"\\\\]*(?:\\\\.[^"\\\\]*)*)\\\\*"`);
}

function jsonParcaAc(raw) {
  try { return JSON.parse(`"${raw}"`); } catch (_) { return String(raw).replace(/\\\//g, '/'); }
}

function szMutlak(p) {
  if (!p) return '';
  if (/^https?:\/\//i.test(p)) return p;
  if (p.startsWith('//')) return `https:${p}`;
  return `${KOK_B}${p.startsWith('/') ? '' : '/'}${p}`;
}

function szKaynaklariAyikla(html) {
  const cikti = { dublaj: [], altyazi: [], genelAltyazilar: [] };

  // 1) dublaj / altyazi blokları
  const blokRe = /\\?"(dublaj|altyazi|altyazili)\\?":\s*\[([\s\S]*?)\]\s*(?=,|})/g;
  let b;
  while ((b = blokRe.exec(html)) !== null) {
    const anahtar = /dublaj/i.test(b[1]) ? 'dublaj' : 'altyazi';
    const parcalar = b[2].split(/\},\s*\{/);
    for (const ham of parcalar) {
      const it = /^\{/.test(ham) ? ham : `{${ham}}`;
      if (!/hls|mp4/i.test(it)) continue;
      const urlM = it.match(kacisliAlan('url'));
      const resM = it.match(kacisliAlan('resolve_url'));
      const subM = it.match(kacisliAlan('subtitle_url'));
      const direct = urlM ? jsonParcaAc(urlM[1]) : '';
      const resolvePath = resM ? jsonParcaAc(resM[1]) : '';
      if (!/^https?:/.test(direct) && !resolvePath.startsWith('/')) continue;
      cikti[anahtar].push({
        directUrl: /^https?:/.test(direct) ? direct : '',
        resolvePath: resolvePath.startsWith('/') ? resolvePath : '',
        subtitlePath: subM ? jsonParcaAc(subM[1]) : '',
        primary: /primary\\*":\s*\\*?true/.test(it),
      });
    }
  }

  // 2) Sayfa geneli subtitles: [...] dizisi (gerçek .vtt uçları)
  const subBlokRe = /\\?"subtitles\\?":\s*\[([\s\S]*?)\]\s*(?=,|})/g;
  let sb;
  while ((sb = subBlokRe.exec(html)) !== null) {
    const parcalar = sb[1].split(/\},\s*\{/);
    for (const ham of parcalar) {
      const it = /^\{/.test(ham) ? ham : `{${ham}}`;
      const uM = it.match(kacisliAlan('url'));
      if (!uM) continue;
      const u = szMutlak(jsonParcaAc(uM[1]));
      if (!/^https?:\/\//i.test(u)) continue;
      const lM = it.match(kacisliAlan('label'));
      const locM = it.match(kacisliAlan('locale'));
      const rawLabel = lM ? jsonParcaAc(lM[1]) : 'Türkçe';
      // Gerçek site/platform adını sızdırmadan sade etiket
      const temizLabel = /türkçe|turkish|tr/i.test(rawLabel) ? 'Türkçe' : rawLabel.replace(/\([^)]*\)/g, '').trim() || 'Türkçe';
      cikti.genelAltyazilar.push({
        url: u,
        src: u,
        label: temizLabel,
        language: locM ? jsonParcaAc(locM[1]) : 'tr',
        headers: { Referer: `${KOK_B}/`, 'User-Agent': UA },
      });
    }
  }

  return cikti;
}

async function hatBGetir({ basliklar, dogrudanSlug = '', yil = null, sezon = 1, bolum = 1 }) {
  const cookieKovasi = new Map();
  let slug = dogrudanSlug;

  // 1) Arama + strict kimlik kapısı (shortizle.net yeni /{slug}/{bolum}/ ve eski /icerik/)
  if (!slug) {
    for (const b of basliklar.slice(0, 3)) {
      if (b.length < 2) continue;
      const r = await istekAt(`${KOK_B}/arama/?q=${encodeURIComponent(b)}`, {
        timeout: 10000,
        cookieKovasi,
        headers: { Referer: `${KOK_B}/`, 'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8' },
      });
      if (!r) continue;
      const html = await r.text().catch(() => '');
      if (!html) continue;

      for (const lm of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
        try {
          const ld = JSON.parse(lm[1]);
          const items = ld?.mainEntity?.itemListElement || ld?.itemListElement || [];
          for (const it of items) {
            const sM = String(it?.url || '').match(/shortizle\.(?:net|com)\/([a-z0-9-]+)\/?$/i);
            const ad = htmlTemizle(it?.name || '');
            if (sM && (kimlikEslesirMi(ad, basliklar, yil) || kimlikEslesirMi(slugInsanlastir(sM[1]), basliklar, yil))) {
              slug = sM[1];
              break;
            }
          }
          if (slug) break;
        } catch (_) {}
      }
      if (slug) break;

      const kartRe = /<a[^>]+href=["'](?:https?:\/\/shortizle\.(?:net|com))?\/(?:icerik\/)?([a-zA-Z0-9_-]{4,})\/?["'][^>]*>([\s\S]*?)<\/a>/gi;
      let m;
      while ((m = kartRe.exec(html)) !== null) {
        const s = m[1];
        const ic = m[2];
        const hM = ic.match(/<h[2-6][^>]*>([\s\S]*?)<\/h[2-6]>/i);
        const ad = htmlTemizle(hM ? hM[1] : '') || slugInsanlastir(s);
        if (kimlikEslesirMi(ad, basliklar, yil) || kimlikEslesirMi(slugInsanlastir(s), basliklar, yil)) {
          slug = s;
          break;
        }
      }
      if (slug) break;
    }
  }

  if (!slug) return [];

  // 2) Yeni shortizle.net /{slug}/{bolum}/ doğrudan .mp4 dene, yoksa klasik /watch/{slug}/{S}/{E}
  const newWatchUrl = `${KOK_B}/${encodeURIComponent(slug)}/${bolum}/`;
  const newWr = await istekAt(newWatchUrl, {
    timeout: 12000,
    cookieKovasi,
    headers: { Referer: `${KOK_B}/`, 'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8' },
  });
  const newHtml = newWr ? await newWr.text().catch(() => '') : '';
  if (newHtml) {
    const mp4M = newHtml.match(/https?:\/\/[^"'\s\\<>]+(?:\.mp4|\.m3u8)[^"'\s\\<>]*/i);
    if (mp4M && !/trailer|fragman/i.test(mp4M[0])) {
      const format = /\.m3u8/i.test(mp4M[0]) ? 'm3u8' : 'mp4';
      const hdr = { Referer: newWatchUrl, Origin: KOK_B, 'User-Agent': UA };
      if (await akisDogrula(mp4M[0], format, hdr)) {
        const dub = /dublaj/i.test(newHtml.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || slug);
        return [{ url: mp4M[0], format, quality: '1080p', dublaj: dub, subtitles: [], headers: hdr }];
      }
    }
  }

  const watchUrl = `${KOK_B}/watch/${encodeURIComponent(slug)}/${sezon}/${bolum}`;
  const wr = await istekAt(watchUrl, {
    timeout: 12000,
    cookieKovasi,
    headers: { Referer: `${KOK_B}/`, 'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8' },
  });
  if (!wr) return [];
  const html = await wr.text().catch(() => '');
  if (!html) return [];

  const kaynaklar = szKaynaklariAyikla(html);
  const akisBasliklari = {
    Referer: `${KOK_B}/`,
    Origin: KOK_B,
    'User-Agent': UA,
  };

  // Dublaj ve Altyazı havuzlarını ayrı ayrı çöz → her ikisi varsa ikisini de doğru dilDurumu ile döndür
  const havuzCoz = async (adaylar, dublaj) => {
    const sirali = [...adaylar].sort(
      (a, b) => (b.directUrl ? 1 : 0) - (a.directUrl ? 1 : 0) || (b.primary ? 1 : 0) - (a.primary ? 1 : 0)
    );
    for (const src of sirali) {
      let streamUrl = '';
      if (src.directUrl) {
        streamUrl = src.directUrl;
      } else if (src.resolvePath) {
        const rr = await istekAt(szMutlak(src.resolvePath), {
          timeout: 10000,
          cookieKovasi,
          headers: { Referer: watchUrl, Accept: 'application/json, */*' },
        });
        if (!rr) continue;
        const data = await rr.json().catch(() => null);
        const u = data?.url || '';
        if (!/^https?:\/\//i.test(u)) continue;
        streamUrl = u;
      }
      if (!streamUrl) continue;

      const format = /\.mp4(\?|$)/i.test(streamUrl) ? 'mp4' : 'm3u8';
      const canli = await akisDogrula(streamUrl, format, akisBasliklari);
      if (!canli) continue;

      const hamSubs = [];
      if (src.subtitlePath) {
        const su = szMutlak(src.subtitlePath);
        hamSubs.push({ url: su, src: su, label: 'Türkçe', language: 'tr', headers: { Referer: `${KOK_B}/`, 'User-Agent': UA } });
      }
      if (!dublaj && kaynaklar.genelAltyazilar.length) {
        hamSubs.push(...kaynaklar.genelAltyazilar);
      }
      const subtitles = hamSubs.length ? await altyaziDogrula(hamSubs) : [];

      return {
        url: streamUrl,
        format,
        quality: '1080p',
        dublaj,
        subtitles,
        headers: akisBasliklari,
      };
    }
    return null;
  };

  const [dubAkis, altAkis] = await Promise.all([
    kaynaklar.dublaj.length ? havuzCoz(kaynaklar.dublaj, true) : null,
    kaynaklar.altyazi.length ? havuzCoz(kaynaklar.altyazi, false) : null,
  ]);

  return [dubAkis, altAkis].filter(Boolean);
}

/* ── Ana Çekirdek Giriş Noktası ────────────────────────────────────────────── */

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1) {
  if (tur === 'movie') return [];

  const hamKimlik = String(kimlik || '').trim();
  if (!hamKimlik) return [];

  let dogrudanDdzSlug = '';
  let dogrudanSzSlug = '';
  let aramaBasliklari = [];
  let hedefYil = null;
  const dublajTercihi = /dublaj/i.test(hamKimlik);

  if (/^ddz_/i.test(hamKimlik)) {
    dogrudanDdzSlug = hamKimlik.slice(4);
    const insan = slugInsanlastir(dogrudanDdzSlug);
    const arinmis = baslikTemizle(insan);
    aramaBasliklari = [...new Set([arinmis || insan].filter((s) => s.length >= 2))];
  } else if (/^sz_/i.test(hamKimlik)) {
    dogrudanSzSlug = hamKimlik.slice(3);
    const insan = slugInsanlastir(dogrudanSzSlug);
    const arinmis = baslikTemizle(insan);
    aramaBasliklari = [...new Set([arinmis || insan].filter((s) => s.length >= 2))];
  } else {
    const bilgi = await tmdbBilgi(hamKimlik, 'tv');
    if (bilgi) {
      aramaBasliklari = [...new Set(adayBasliklar(bilgi).map((b) => baslikTemizle(b) || b).filter((s) => s.length >= 2))];
      hedefYil = bilgi.yil || null;
    } else {
      const onTemiz = hamKimlik.replace(/^(?:dml_|dp_|sdp_|diz_)/i, '').trim();
      const arinmis = baslikTemizle(onTemiz);
      const insan = baslikTemizle(slugInsanlastir(onTemiz));
      aramaBasliklari = [...new Set([arinmis || onTemiz, insan].filter((s) => s.length >= 2))];
    }
  }

  if (!aramaBasliklari.length && !dogrudanDdzSlug && !dogrudanSzSlug) return [];

  const sNo = Math.max(1, parseInt(sezon, 10) || 1);
  const bNo = Math.max(1, parseInt(bolum, 10) || 1);

  const [hatA, hatB] = await Promise.all([
    hatAGetir({
      basliklar: aramaBasliklari,
      dogrudanSlug: dogrudanDdzSlug,
      yil: hedefYil,
      sezon: sNo,
      bolum: bNo,
      dublajTercihi,
    }).catch(() => []),
    hatBGetir({
      basliklar: aramaBasliklari,
      dogrudanSlug: dogrudanSzSlug,
      yil: hedefYil,
      sezon: sNo,
      bolum: bNo,
    }).catch(() => []),
  ]);

  const tumu = [...hatA, ...hatB];
  const sonuc = [];
  const gorulen = new Set();

  for (const s of tumu) {
    if (!s?.url || gorulen.has(s.url)) continue;
    gorulen.add(s.url);
    const dublaj = s.dublaj === true;
    const format = s.format === 'mp4' ? 'mp4' : 'm3u8';
    const etiket = `${AD} Sunucu ${sonuc.length + 1} · ${dublaj ? 'Türkçe Dublaj' : 'Türkçe Altyazı'}`;
    sonuc.push({
      name: AD,
      title: etiket,
      displayName: etiket,
      url: s.url,
      quality: s.quality || '1080p',
      format,
      isHls: format === 'm3u8',
      isDirectVideo: true,
      oncedenDogrulandi: true,
      diller: dublaj ? ['tr'] : ['altyazi'],
      trSes: dublaj,
      trAltyazi: !dublaj,
      dilDurumu: dublaj ? 'dublaj' : 'altyazi',
      ...(s.subtitles?.length ? { subtitles: s.subtitles } : {}),
      headers: s.headers,
    });
  }

  return sonuc;
}

export { baslikTemizle, kimlikAnahtari, kimlikEslesirMi };
if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
