/* ==========================================================================
   CinePulse Studio - DramaDizilerim Scraper (Kısa Dizi / Short Drama VIP)
   Extracts Turkish Dubbed & Subtitled Short Dramas (FlexTV, NetShort, DramaBox, etc.)
   Features 100% CORS-Free Direct 1080p HLS Streams & Multi-audio support.
   ========================================================================== */

import { apiUrl } from '../altyapi/apiOrigin.js';
import { resolvePageInNativeWebView, looksBlocked } from '../platform/androidWebViewResolver.js';

const BASE_URL = 'https://dramadizilerim1.com';
const PLAYER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

function toTurkishSlug(title) {
  if (!title) return '';
  return title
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
    .replace(/-+/g, '-');
}

/* ── Kimlik kapısı ("2000 se 2000") ─────────────────────────────────────────
   Kısa dizi markaları kısa adlar taşır (Kral, Aşk, Bad, Lulu…); aramanın
   kırpık/İÇEREN (substring) eşleşmeleri NORMAL dizi sorgularında başka
   yapımın bölümlerini döndürüyordu (canlı ölçüm 2026-10: q=Kral → 48 kart:
   "Kraliçenin Kanı", "Kralın Hekim Gelini"… → "Kral" hedefinde yanlış
   eşleşme). YIL KAPISI: canlı ölçümde kart/search HTML'inde hiçbir yıl
   alanı yok (ld+json genel şablon; year|yayın tarihi 0 isabet), alt yazı
   enjeksiyonu da içermiyor → kaynak yıl taşımıyorsa tek güvenli kapı
   birebir başlıktır. Substring/inner eşleşme her halükârda YETERLİ değildir. */

const IDENTITY_NOISE = new Set([
  'hd', 'full', 'vip', 'izle', 'seyret', 'film', 'dizi', 'anime', 'turkce',
  'dublaj', 'dublajli', 'dublaji', 'altyazili', 'altyazi', 'sezon', 'bolum',
  'fragman', 'filmi', 'dizisi'
]);

/** Türkçe karakter duyarsız, noktalama→boşluk, çoklu boşluk→tek, gürültü
 *  kelimeler atılmış tam eşleştirme anahtarı. */
export function identityKey(value) {
  if (!value) return '';
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[ğüşıöçĞÜŞİÖÇ]/g, ch => ({
      ğ: 'g', ü: 'u', ş: 's', ı: 'i', ö: 'o', ç: 'c',
      Ğ: 'g', Ü: 'u', Ş: 's', İ: 'i', Ö: 'o', Ç: 'c'
    }[ch]))
    .replace(/['’ʼ`]/g, '')          // kesme işareti kelimeyi bölmez: Kraliçe'nin ≡ Kralicenin
    .replace(/\b\d+\s*bolum\b/gi, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    // Tek harf ek artıkları ("Aşk-ı" → "i") ve yıl süsleri anahtar dışında;
    // yıl doğrulaması ±1 kuralıyla shortDramaIdentityMatch içinde yapılır.
    .filter(w => w && w.length > 1 && !IDENTITY_NOISE.has(w) && !/^(?:19|20)\d{2}$/.test(w))
    .join(' ');
}

/** Başlık/metni içindeki 19xx/20xx yılı (kaynak yıl alanı yaymıyorsa null). */
export function extractYearFromText(value) {
  const m = String(value || '').match(/\b(?:19|20)\d{2}\b/);
  return m ? parseInt(m[0], 10) : null;
}

/** KAPI: normalize TAM eşleşme şart; hedef yılı biliniyorsa adayda yıl
 *  varsa ±1 içinde olmalı (kaynakta yıl alanı olmadığı için adayda yıl
 *  yoksa birebir başlık eşleşmesi tek geçerli kapı olarak kalır). */
export function shortDramaIdentityMatch(candidate, targetTitles, targetYear = null) {
  const candKey = identityKey(candidate);
  if (!candKey) return false;
  const titles = (Array.isArray(targetTitles) ? targetTitles : [targetTitles]).filter(Boolean);
  const candYear = extractYearFromText(candidate);
  // Yıl hedefte bilinuyorsa (parametre veya hedef başlığındaki yıl) adayda
  // yıl varsa ±1 içinde olmalı; adayda yıl yoksa kaynak yıl alanı
  // taşımadığından (canlı ölçüm) birebir başlık tek geçerli kapıdır.
  const knownYears = [Number(targetYear) || null, ...titles.map(extractYearFromText)].filter(Boolean);
  if (candYear && knownYears.length && !knownYears.some(y => Math.abs(candYear - y) <= 1)) return false;
  return titles.some(t => identityKey(t) === candKey);
}

async function fetchSafe(pathUrl, options = {}) {
  const isBrowser = typeof window !== 'undefined';
  let targetUrl = pathUrl;

  if (isBrowser) {
    if (pathUrl.startsWith('http')) {
      try {
        const u = new URL(pathUrl);
        targetUrl = `/api/ddz${u.pathname}${u.search}`;
      } catch (_) {
        targetUrl = pathUrl;
      }
    } else {
      targetUrl = `/api/ddz${pathUrl.startsWith('/') ? '' : '/'}${pathUrl}`;
    }
    if (window.CinePulseDesktop?.isDesktop === true) targetUrl = apiUrl(targetUrl);
  } else {
    if (!targetUrl.startsWith('http')) {
      targetUrl = `${BASE_URL}${targetUrl.startsWith('/') ? '' : '/'}${targetUrl}`;
    }
  }

  try {
    let res = await fetch(targetUrl, {
      ...options,
      headers: {
        'User-Agent': PLAYER_UA,
        'Referer': BASE_URL,
        ...(options.headers || {})
      },
      signal: AbortSignal.timeout(options.timeout || 14000)
    }).catch(() => null);

    if (res && typeof window !== 'undefined' && window.CinePulseDesktop?.isDesktop === true) {
      const body = await res.clone().text().catch(() => '');
      if (/just a moment|cf-challenge|challenge-platform|attention required|checking your browser/i.test(body)) {
        const sourceUrl = /^https?:\/\//i.test(pathUrl) ? pathUrl : new URL(pathUrl, BASE_URL).href;
        const resolved = await resolvePageInNativeWebView(sourceUrl, {
          timeoutMs: 18000,
          referer: BASE_URL
        });
        if (resolved && !looksBlocked(resolved)) {
          return new Response(resolved.html, {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' }
          });
        }
        console.warn('[Drama scraper] Masaüstü gizli tarayıcı doğrulaması başarısız:', sourceUrl);
      }
    }

    if (res && res.ok) return res;
  } catch (_) {}

  return null;
}

/* ── DİSK ÖNBELLEĞİ (kullanıcı 2026-10-18: "normal kısa dizi sayfasında ana
   kartlar yüklenmiyor, netten sanırım"). Ağ yavaş/kısıtlayıcı olduğunda
   satırlar boş kalıyordu; artık son başarılı liste cihazda tutulur, ağ
   gelmezse BAYAT önbellek gösterilir (içerik boş kalmaz). */
function onbellekOku(anahtar) {
  try {
    const raw = localStorage.getItem(anahtar);
    if (!raw) return null;
    const p = JSON.parse(raw);
    return p && Array.isArray(p.v) && p.v.length ? p : null;
  } catch (_) { return null; }
}

function onbellekYaz(anahtar, veri) {
  if (!Array.isArray(veri) || !veri.length) return;
  try { localStorage.setItem(anahtar, JSON.stringify({ t: Date.now(), v: veri })); } catch (_) {}
}

async function cacheliGetir(anahtar, uretici, ttlMs = 6 * 60 * 60 * 1000) {
  const taze = onbellekOku(anahtar);
  if (taze && (Date.now() - taze.t) < ttlMs) return taze.v;
  let veri = null;
  try { veri = await uretici(); } catch (_) { veri = null; }
  if (Array.isArray(veri) && veri.length) { onbellekYaz(anahtar, veri); return veri; }
  return taze ? taze.v : [];   // canlı veri yok → bayat önbellek
}

/* Ağ yoksa bayat önbellek döner → kısa dizi satırları boş kalmaz. */
export async function fetchTrendingDramas() {
  return cacheliGetir('cp_ddz_trend_v1', () => fetchTrendingDramasCanli(), 60 * 60 * 1000);
}

export async function fetchDramaCatalog(opts = {}) {
  const page = Number(opts.page) || 1;
  const sorgu = String(opts.query || '').trim();
  const anahtar = `cp_ddz_cat_v1_${page}_${sorgu.toLowerCase().slice(0, 40)}`;
  return cacheliGetir(anahtar, () => fetchDramaCatalogCanli({ page, query: sorgu }), 6 * 60 * 60 * 1000);
}

export function extractCleanImageUrl(raw) {
  if (!raw) return '';
  let url = String(raw).trim();
  try {
    if (url.includes('image_proxy.php?url=')) {
      const match = url.match(/url=([^&]+)/);
      if (match) url = decodeURIComponent(match[1]);
    }
  } catch (_) {}
  // Next.js /_next/image?url=...&w=...&q=... → orijinal CDN adresini al
  if (url.includes('/_next/image?')) {
    try {
      const m = url.match(/[?&]url=([^&]+)/);
      if (m && m[1]) {
        const decoded = decodeURIComponent(m[1]);
        if (/^https?:\/\//.test(decoded)) return decoded;
      }
    } catch (_) {}
  }
  // Site proxy: /api/images?src=<encoded> → orijinal CDN adresini al
  if (url.includes('/api/images?')) {
    try {
      const m = url.match(/[?&]src=([^&]+)/);
      if (m && m[1]) {
        const decoded = decodeURIComponent(m[1]);
        if (/^https?:\/\//.test(decoded)) return decoded;
      }
    } catch (_) {}
  }
  if (url.startsWith('//')) return 'https:' + url;
  if (url.startsWith('/')) return `${BASE_URL}${url}`;
  return url;
}

function cleanDramaTitle(rawTitle, fallback = '') {
  if (!rawTitle) return humanizeSlug(fallback);
  const cleaned = rawTitle
    .replace(/<[^>]+>/g, '')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/\s*(?:İzle|Izle)?\s*[—–\-|]\s*(?:T[üu]rk[çc]e\s*)?(?:Dublajl?[ıi]|Altyaz[ıi]l?[ıi])(?:\s*[·•|\-–—]\s*\d+\s*B[öo]l[üu]m)?[\s\S]*$/i, '')
    .replace(/\s*[·•|\-–—]\s*\d+\s*B[öo]l[üu]m[\s\S]*$/i, '')
    .replace(/\s*[—–\-|]\s*T[üu]m\s*B[öo]l[üu]mler[\s\S]*$/i, '')
    .replace(/\s+poster$/i, '')
    .replace(/\s*dizi afişi$/i, '')
    .replace(/\s*dizi afi[şs]i$/i, '')
    .trim();
  // Sonuç hâlâ slug görünümündeyse (küçük harf + tire yığını) insanlaştır
  if (cleaned && /^[a-z0-9çğıöşü_-]+$/i.test(cleaned) && cleaned.includes('-') && !cleaned.includes(' ')) {
    return humanizeSlug(cleaned);
  }
  return cleaned || humanizeSlug(fallback);
}

/** "ölümcül-hapishane-kadin-basgardiyanin" → "Ölümcül Hapishane Kadin Basgardiyanin" */
function humanizeSlug(slug) {
  const s = String(slug || '').replace(/[-_]+/g, ' ').trim();
  if (!s) return '';
  return s.replace(/\b\p{L}/gu, c => c.toUpperCase());
}

/**
 * Searches DramaDizilerim for candidate short dramas.
 * The site paginates search results, so `page` selects which result page to read.
 */
export async function searchDramaDizilerim(query, page = 1) {
  if (!query || typeof query !== 'string' || query.trim().length < 2) return [];

  const cleanQuery = query.trim();
  const pageNumber = Math.max(1, Number(page) || 1);
  const searchPath = `/diziler?q=${encodeURIComponent(cleanQuery)}${pageNumber > 1 ? `&page=${pageNumber}` : ''}`;
  // YAVAŞ AĞ (2026-10-18): site TTFB'si 3.3–3.6 sn'ye çıkabiliyor; 6 sn'lik
  // pencere yetmiyor, arama "0 sonuç" dönüyordu (kullanıcı: "kardeşim değilsin
  // çıkmıyor"). Pencere büyütüldü.
  const res = await fetchSafe(searchPath, { timeout: pageNumber > 1 ? 16000 : 12000 });
  if (!res) {
    if (pageNumber > 1) throw new Error(`Arama sonuçları yüklenemedi (sayfa ${pageNumber})`);
    return [];
  }

  const html = await res.text().catch(() => '');
  if (!html) return [];

  const results = [];
  const cardRegex = /<a[^>]+href=["'](?:https:\/\/dramadizilerim1?\.com)?\/dizi\/([a-zA-Z0-9_-]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;

  while ((match = cardRegex.exec(html)) !== null) {
    const card = dramaKartindanCikar(match[2], match[1]);
    if (card && !results.some(r => r.slug === card.slug)) results.push(card);
  }

  return results;
}

/** Kart linkinden poster+başlık çıkarır; görselsiz (SEO/nav) linkleri atlar. */
function dramaKartindanCikar(inner, slug, { badge = false } = {}) {
  const imgMatch = inner.match(/<img[^>]+(?:src|data-src)=["']([^"']+)["']/i) ||
                   inner.match(/style=["'][^"']*url\(['"]?([^"')]+)['"]?/i);
  if (!imgMatch) return null;   // görselsiz link kart değil (SEO ItemList/nav)
  const poster = extractCleanImageUrl(imgMatch[1].replace(/&amp;/g, '&'));
  if (!poster) return null;
  const titleMatch = inner.match(/alt=["']([^"']+)["']/i) || inner.match(/<h[2-6][^>]*>(.*?)<\/h[2-6]>/i);
  const rawTitle = titleMatch ? titleMatch[1] : '';
  const title = cleanDramaTitle(rawTitle, slug);
  const isDubbed = /dublaj/i.test(`${rawTitle} ${slug} ${title}`);
  const card = { slug, title, poster, isDubbed, url: `${BASE_URL}/dizi/${slug}` };
  if (badge) card.badge = isDubbed ? '🇹🇷 DUBLAJ' : 'TR ALTYAZI';
  return card;
}

/**
 * Fetches trending dramas from frontpage
 */
async function fetchTrendingDramasCanli() {
  const res = await fetchSafe('/', { timeout: 12000 });
  if (!res) return [];

  const html = await res.text().catch(() => '');
  if (!html) return [];

  const cards = [];
  const cardRegex = /<a[^>]+href=["'](?:https:\/\/dramadizilerim1?\.com)?\/dizi\/([a-zA-Z0-9_-]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;

  while ((match = cardRegex.exec(html)) !== null) {
    const card = dramaKartindanCikar(match[2], match[1], { badge: true });
    if (card && !cards.some(c => c.slug === card.slug)) cards.push(card);
  }

  return cards;
}

/**
 * Fetches drama catalog with pagination and optional query
 */
async function fetchDramaCatalogCanli({ page = 1, query = '' } = {}) {
  if (query && query.trim().length >= 2) {
    return searchDramaDizilerim(query, page);
  }

  const path = `/dizi?page=${page}`;
  const res = await fetchSafe(path, { timeout: 16000 });
  if (!res) throw new Error(`Kısa dizi kataloğu yüklenemedi (sayfa ${page})`);

  const html = await res.text().catch(() => '');
  if (!html) return [];

  const cards = [];
  const cardRegex = /<a[^>]+href=["'](?:https:\/\/dramadizilerim1?\.com)?\/dizi\/([a-zA-Z0-9_-]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;

  while ((match = cardRegex.exec(html)) !== null) {
    const card = dramaKartindanCikar(match[2], match[1], { badge: true });
    if (card && !cards.some(c => c.slug === card.slug)) cards.push(card);
  }

  return cards;
}

/**
 * Fetches drama detail page, synopsis, and episode list
 */
export async function fetchDramaDetails(slug) {
  if (!slug) return null;

  const res = await fetchSafe(`/dizi/${slug}`);
  if (!res) return null;

  const html = await res.text().catch(() => '');
  if (!html) return null;

  const titleMatch = html.match(/<h1[^>]*>(.*?)<\/h1>/i);
  const rawTitle = titleMatch ? titleMatch[1] : '';
  const title = cleanDramaTitle(rawTitle, slug);
  const detailsIsDubbed = /dublaj/i.test(`${rawTitle} ${slug} ${title}`);

  // Extract complete, untruncated drama synopsis
  let description = '';
  const pMatches = [...html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)];
  const candidateParagraphs = pMatches
    .map(m => m[1].replace(/<[^>]+>/g, '').replace(/&#039;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim())
    .filter(text => {
      if (text.length < 25) return false;
      const lower = text.toLowerCase();
      // Bölüm ızgara metni ("1. bölüm2. bölüm3. bölüm...") asla özet olamaz
      if ((lower.match(/bölüm/g) || []).length >= 3) return false;
      if (
        lower.includes('çerez') ||
        lower.includes('cookie') ||
        lower.includes('reklam') ||
        lower.includes('tüm hakları') ||
        lower.includes('bildirim') ||
        lower.includes('yapay zeka') ||
        lower.includes('bize bildirin') ||
        lower.includes('aradığınız dizi') ||
        lower.includes('popüler platform') ||
        lower.includes('dramabox') ||
        lower.includes('netshort') ||
        lower.includes('reelshort') ||
        lower.includes('telegram') ||
        lower.includes('iletişim') ||
        lower.includes('gizlilik') ||
        lower.includes('kullanım koşul') ||
        lower.includes('izleme listem') ||
        lower.includes('dizi iste') ||
        lower.includes('popüler kategori') ||
        lower.includes('çok dilli') ||
        lower.includes('dramas en') ||
        lower.includes('drama indonesia') ||
        lower.includes('mini dizisinin tüm bölümlerini')
      ) {
        return false;
      }
      return true;
    });

  if (candidateParagraphs.length > 0) {
    // Sort by length to pick the most informative synopsis paragraph
    candidateParagraphs.sort((a, b) => b.length - a.length);
    description = candidateParagraphs[0];
  }

  // JSON-LD description (gerçek konu özeti) — meta SEO fallback'inden ÖNCE
  if (!description || description.length < 25) {
    try {
      const ldBlocks = [...html.matchAll(/<script type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/gi)];
      for (const block of ldBlocks) {
        const data = JSON.parse(block[1].replace(/<\/?script[^>]*>/gi, ''));
        const items = Array.isArray(data) ? data : [data];
        for (const item of items) {
          if (item['@type'] === 'TVSeries' && item.description) {
            const clean = item.description.replace(/<[^>]+>/g, '').replace(/&#039;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim();
            if (clean.length > 15 && !clean.toLowerCase().includes('mini dizisinin tüm bölümlerini')) {
              description = clean;
            }
          }
        }
      }
    } catch (_) {}
  }

  if (!description || description.length < 25) {
    const metaDesc = html.match(/<meta\s+(?:property=["']og:description["']|name=["']description["'])\s+content=["']([^"']+)["']/i) ||
                     html.match(/<meta\s+content=["']([^"']+)["']\s+(?:property=["']og:description["']|name=["']description["'])/i);
    if (metaDesc && metaDesc[1] && metaDesc[1].trim().length > 15) {
      const cleanMeta = metaDesc[1].replace(/<[^>]+>/g, '').replace(/&#039;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim();
      if (!cleanMeta.toLowerCase().includes('aradığınız dizi') && !cleanMeta.toLowerCase().includes('mini dizisinin tüm bölümlerini')) {
        description = cleanMeta;
      }
    }
  }

  if (!description || description.includes('Bu dizi için konu özeti henüz eklenmedi')) {
    description = `${title} - Tüm bölümleri yüksek kalitede, kesintisiz ve donmadan Türkçe dublaj ve altyazı seçenekleriyle CinePulse Kısa Dizi Evreni'nde izleyin.`;
  }

  const posterMatch = html.match(/<div class=["'][^"']*poster[^"']*["'][^>]*>[\s\S]*?<img[^>]+src=["']([^"']+)["']/i) ||
                      html.match(/<img[^>]+class=["'][^"']*spotlight[^"']*["'][^>]+src=["']([^"']+)["']/i);
  const poster = posterMatch ? extractCleanImageUrl(posterMatch[1].replace(/&amp;/g, '&')) : '';

  // Bölümler: yeni HTML yapısı → /izle/slug?s=N&e=M VEYA /izle/slug (1. bölüm)
  const episodes = [];
  const epLinkRegex = /<a[^>]+href=["'](?:\/izle\/|https:\/\/dramadizilerim\.com\/izle\/)([a-zA-Z0-9_-]+)(?:\?s=(\d+)&e=(\d+))?["'][^>]*>([\s\S]*?)<\/a>/gi;
  let epMatch;
  while ((epMatch = epLinkRegex.exec(html)) !== null) {
    const s = parseInt(epMatch[2], 10) || 1;
    const e = parseInt(epMatch[3], 10) || 1;
    const inner = epMatch[4];
    // "1. bölüm", "Bölüm 5" gibi metinlerden bölüm numarasını çek
    const numMatch = inner.match(/(\d+)\.\s*bölüm/i) || inner.match(/Bölüm\s*(\d+)/i);
    const epNum = numMatch ? parseInt(numMatch[1], 10) : e;
    const epTitle = `Bölüm ${epNum}`;
    const thumbMatch = inner.match(/src=["']([^"']+)["']/i);
    const thumb = thumbMatch ? extractCleanImageUrl(thumbMatch[1].replace(/&amp;/g, '&')) : '';
    if (!episodes.some(ep => ep.season === s && ep.episode === epNum)) {
      episodes.push({ season: s, episode: epNum, title: epTitle, thumb });
    }
  }

  // JSON-LD yedeği: schema.org TVSeries → containsSeason → episode[]
  if (episodes.length === 0) {
    try {
      const ldBlocks = [...html.matchAll(/<script type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/gi)];
      for (const block of ldBlocks) {
        const data = JSON.parse(block[1].replace(/<\/?script[^>]*>/gi, ''));
        const items = Array.isArray(data) ? data : [data];
        for (const item of items) {
          if (!item.containsSeason) continue;
          for (const season of item.containsSeason) {
            if (!Array.isArray(season.episode)) continue;
            for (const ep of season.episode) {
              const num = Number(ep.episodeNumber) || 1;
              episodes.push({ season: 1, episode: num, title: ep.name || `Bölüm ${num}`, thumb: '' });
            }
          }
        }
      }
    } catch (_) {}
  }

  // Sort episodes by season and episode number
  episodes.sort((a, b) => (a.season - b.season) || (a.episode - b.episode));

  // JSON-LD numberOfEpisodes fallback: regex 1 bölüm bulduysa ama JSON-LD
  // daha fazla diyorsa, eksik bölümleri tamamla (kullanıcı: "1 bölüm var" ≠ 45)
  let totalEpisodes = episodes.length;
  if (totalEpisodes < 2) {
    try {
      const ldBlocks = [...html.matchAll(/<script type=["']application\/ld\+json["']>([\s\S]*?)<\/script>/gi)];
      for (const block of ldBlocks) {
        const data = JSON.parse(block[1].replace(/<\/?script[^>]*>/gi, ''));
        const items = Array.isArray(data) ? data : [data];
        for (const item of items) {
          if (item['@type'] === 'TVSeries' && item.numberOfEpisodes > totalEpisodes) {
            totalEpisodes = Number(item.numberOfEpisodes) || totalEpisodes;
            // Eksik bölümleri tamamla
            for (let i = episodes.length + 1; i <= totalEpisodes; i++) {
              episodes.push({ season: 1, episode: i, title: `Bölüm ${i}`, thumb: '' });
            }
          }
        }
      }
    } catch (_) {}
  }

  return {
    slug,
    title,
    poster,
    description,
    isDubbed: detailsIsDubbed,
    totalEpisodes,
    episodes
  };
}

/**
 * Directly extracts direct HLS stream for a drama episode
 * Yeni site yapısı: watch sayfasından episodeId → /api/playback → HLS manifest
 */
export async function fetchDramaEpisodeStream(slug, season = 1, episode = 1) {
  const watchPath = episode <= 1 && season <= 1
    ? `/izle/${slug}`
    : `/izle/${slug}?s=${season}&e=${episode}`;
  const watchRes = await fetchSafe(watchPath);
  if (!watchRes) return null;

  const watchHtml = await watchRes.text().catch(() => '');
  if (!watchHtml) return null;

  // 1) episodeId çıkar (data-episode-id="legacy-..." veya RSC payload'ından)
  let episodeId = '';
  const idMatch = watchHtml.match(/data-episode-id="([^"]+)"/i);
  if (idMatch) {
    episodeId = idMatch[1];
  } else {
    // RSC stream chunk'ında "episodeId":"legacy-..." ara
    const rscMatch = watchHtml.match(/"episodeId":"(legacy-[^"]+)"/i);
    if (rscMatch) episodeId = rscMatch[1];
  }
  if (!episodeId) return null;

  // 2) /api/playback?episodeId=... → { kind: "hls", url: "/api/media?ticket=..." }
  const playbackRes = await fetchSafe(`/api/playback?episodeId=${encodeURIComponent(episodeId)}`, {
    headers: { 'Referer': `${BASE_URL}${watchPath}` }
  });
  if (!playbackRes) return null;

  const playback = await playbackRes.json().catch(() => null);
  if (!playback || !playback.url) return null;

  // Göreli URL'yi mutlaklaştır
  let streamUrl = playback.url;
  if (streamUrl.startsWith('/')) streamUrl = `${BASE_URL}${streamUrl}`;

  return {
    streamUrl,
    isHls: playback.kind === 'hls' || streamUrl.includes('.m3u8') || streamUrl.includes('mpegurl')
  };
}

/* ── Altyazı (kit.js "5. Altyazı" sözleşmesiyle birebir aynı şekil) ─────────
   Canlı ölçüm (2026-10, 4 bölüm / 3 marka dramabox+netshort+reelshort): bu
   sitede altyazı kanalının TEK kaynağı embed.php'nin sunucu-tarafı
   `window._captionUrl` enjeksiyonudur; örneklerin tamamında boş kaldı
   (sunucu teşhis yorumu: "[DEBUG-SUB] netshortSubtitles count: 0" /
   "first subtitle url: NONE") ve dönen m3u8'lerde #EXT-X-MEDIA:TYPE=SUBTITLES
   grubu yok — altyazılar videoya gömülü (hardsub). ESKİ ARIZA: scraper hiç
   `subtitles` üretmiyordu; oynatıcı da sahte/ölü bir tek-altyazı şeridi
   gösteriyordu ("altyazılar çalışmıyor"). KURAL: erişilemeyen veya HTML
   dönen altyazı ASLA listelenmez — ya gerçekten WebVTT/SRT dönen uç eklenir
   ya da alan boş bırakılır (ölü kaynak yok). */

/** embed.php HTML'inden `window._captionUrl/_captionLabel/_captionLang`
 *  üçlüsünü kit.js `tracksAltyazilari` sözleşmesiyle çıkarır (url+src+label+
 *  language+headers), göreli adresi mutlaklaştırır. Boş/eksikse []. */
export function extractCaptionTracks(embedHtml) {
  const html = String(embedHtml || '');
  const raw = html.match(/window\._captionUrl\s*=\s*["']([^"']*)["']/);
  if (!raw || !raw[1].trim()) return [];
  let url = raw[1].trim();
  if (url.startsWith('//')) url = 'https:' + url;
  else if (!/^https?:\/\//i.test(url)) url = `${BASE_URL}${url.startsWith('/') ? '' : '/'}${url}`;
  const label = (html.match(/window\._captionLabel\s*=\s*["']([^"']*)["']/) || [])[1] || 'Türkçe';
  const language = (html.match(/window\._captionLang\s*=\s*["']([^"']*)["']/) || [])[1] || 'tr';
  return [{
    url,
    src: url,
    label,
    language,
    headers: { Referer: `${BASE_URL}/`, 'User-Agent': PLAYER_UA, Accept: '*/*' }
  }];
}

/** Gerçek WebVTT/SRT mi? (HTML/XML/kimlik-avı yanıtlarını reddeder.) */
export function looksLikeCaption(text, contentType = '') {
  if (/text\/html/i.test(String(contentType || ''))) return false;
  const head = String(text || '').replace(/^\uFEFF/, '').trimStart().slice(0, 4000);
  if (!head || /^\s*(?:<!doctype|<html|<\?xml|<script)/i.test(head)) return false;
  if (/^WEBVTT/i.test(head)) return true;
  return /\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->/.test(head);
}

/** Canlı doğrulama: yalnız gerçekten VTT/SRT dönen uçları listeler. */
async function verifyCaptionTracks(tracks) {
  const alive = [];
  for (const track of tracks || []) {
    const res = await fetchSafe(track.url, { headers: track.headers, timeout: 7000 }).catch(() => null);
    if (!res || !res.ok) continue;
    const ct = (typeof res.headers?.get === 'function' ? res.headers.get('content-type') : '') || '';
    const body = await res.text().catch(() => '');
    if (looksLikeCaption(body, ct)) alive.push(track);
  }
  return alive;
}

/**
 * Extracts direct HLS / MP4 stream from DramaDizilerim for a given series and episode
 */
export async function fetchDramaDizilerimEpisodeSources({
  titles = [],
  seriesTitle = '',
  title = '',
  originalTitle = '',
  year = null,
  season = 1,
  episode = 1,
  isDub = true
} = {}) {
  const allTitles = [...new Set([...titles, seriesTitle, title, originalTitle])]
    .filter(t => t && typeof t === 'string' && t.trim().length > 1);
  if (allTitles.length === 0) return [];

  const targetYear = Number(year) || null;
  const seasonNum = parseInt(season, 10) || 1;
  const episodeNum = parseInt(episode, 10) || 1;

  let matchedSlug = null;
  let matchedItem = null;

  // 1. Doğrudan ddz_ slug'ı veya başlıktan türetilen slug (+ Türkçe dublaj öneki) ile kontrol
  const slugAdaylari = [];
  const ekleSlug = (s) => {
    const temiz = String(s || '').replace(/^ddz_/, '').replace(/^\/+|\/+$/g, '').toLowerCase();
    if (temiz && !slugAdaylari.includes(temiz)) slugAdaylari.push(temiz);
  };
  for (const t of allTitles) {
    if (t.startsWith('ddz_')) {
      const ham = t.slice(4).trim();
      ekleSlug(ham);
      if (isDub === true && !ham.startsWith('dublajli-')) ekleSlug(`dublajli-${ham}`);
      if (isDub === false && ham.startsWith('dublajli-')) ekleSlug(ham.replace(/^dublajli-/, ''));
    }
  }
  for (const t of allTitles) {
    if (/^(?:ddz_|dml_|sz_)/.test(t)) continue;
    const s = toTurkishSlug(t);
    if (!s) continue;
    if (isDub === true && !s.startsWith('dublajli-')) ekleSlug(`dublajli-${s}`);
    ekleSlug(s);
    if (s.startsWith('dublajli-')) ekleSlug(s.replace(/^dublajli-/, ''));
  }

  for (const s of slugAdaylari) {
    const testPath = `/izle/${s}?s=${seasonNum}&e=${episodeNum}`;
    const headCheck = await fetchSafe(testPath, { method: 'HEAD', timeout: 6000 });
    if (headCheck && headCheck.ok) {
      matchedSlug = s;
      break;
    }
  }

  // 2. Search by titles if direct slug didn't match — KAPI: normalize tam
  //    eşleşme şart. Eski 0.75 benzerlik eşiği ve içeren/içerilen (substring)
  //    yedek eşleştirme kaldırıldı; kısa dizi markaları kısa ad taşıdığı için
  //    substring NORMAL dizi sorgularında başka yapımı döndürüyordu.
  const searchTitles = allTitles.filter(t => !/^(?:ddz_|dml_|sz_)/.test(t));
  if (!matchedSlug) {
    for (const t of searchTitles) {
      const searchResults = await searchDramaDizilerim(t);
      const matching = searchResults.filter(r =>
        shortDramaIdentityMatch(r.title, searchTitles.length ? searchTitles : allTitles, targetYear) ||
        (!!identityKey(r.slug) && allTitles.some(x => identityKey(x.replace(/^ddz_/, '')) === identityKey(r.slug)))
      );
      const best = matching.find(r => Boolean(r.isDubbed) === Boolean(isDub)) || matching[0];
      if (best) {
        matchedSlug = best.slug;
        matchedItem = best;
        break;
      }
    }
  }

  if (!matchedSlug) return [];

  // 3. Fetch watch page
  const watchPath = `/izle/${matchedSlug}?s=${seasonNum}&e=${episodeNum}`;
  const watchRes = await fetchSafe(watchPath);
  if (!watchRes) return [];

  const watchHtml = await watchRes.text().catch(() => '');
  if (!watchHtml) return [];

  // 3b. Kimlik denetimi: izleme sayfasının başlığı ("Ad N. Bölüm Full HD
  //     İzle | Drama Dizilerim") hedefle birebir eşleşmezse tek kaynak bile
  //     listelenmez — "2000 se 2000".
  const watchTitleRaw = (watchHtml.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
  const watchTitle = cleanDramaTitle(watchTitleRaw)
    .replace(/\s*\d+\s*\.?\s*(?:b[oö]l[uü]m|sezon)\b[\s\S]*$/i, '')
    .replace(/\s*[|\-–]\s*Drama\s*Dizilerim[\s\S]*$/i, '')
    .trim();
  const verifyTitles = searchTitles.length ? searchTitles : [matchedSlug.replace(/^dublajli-/, '')];
  if (watchTitle && !shortDramaIdentityMatch(watchTitle, verifyTitles, targetYear) && !allTitles.some(t => t === `ddz_${matchedSlug}`)) {
    return [];
  }

  // 4. Extract episodeId from watch page (yeni site yapısı: /api/playback)
  let episodeId = '';
  const idMatch = watchHtml.match(/data-episode-id="([^"]+)"/i);
  if (idMatch) {
    episodeId = idMatch[1];
  } else {
    const rscMatch = watchHtml.match(/"episodeId":"((?:legacy-|ep-|cm-)?[^"]+)"/i);
    if (rscMatch) episodeId = rscMatch[1];
  }

  const streams = [];

  // 5. /api/playback?episodeId=... → HLS / MP4 stream
  if (episodeId) {
    const playbackRes = await fetchSafe(`/api/playback?episodeId=${encodeURIComponent(episodeId)}`, {
      headers: {
        'Referer': `${BASE_URL}${watchPath}`,
        'Origin': BASE_URL,
        'Sec-Fetch-Site': 'same-origin'
      }
    });
    if (playbackRes) {
      const playback = await playbackRes.json().catch(() => null);
      const adayUrller = [playback?.url, ...(Array.isArray(playback?.fallbackUrls) ? playback.fallbackUrls : [])]
        .filter(u => typeof u === 'string' && u.trim().length > 0);
      for (const rawUrl of adayUrller.slice(0, 2)) {
        let streamUrl = rawUrl.trim();
        if (streamUrl.startsWith('/')) streamUrl = `${BASE_URL}${streamUrl}`;
        const isM3U8 = playback?.kind === 'hls' || /\.m3u8(?:$|\?)/i.test(streamUrl);
        const titleText = `${matchedItem?.title || ''} ${matchedSlug} ${watchTitleRaw}`.toLowerCase();
        const sourceIsDub = titleText.includes('dublaj') || isDub === true;

        const label = sourceIsDub
          ? `🇹🇷 Rhea S${seasonNum}E${episodeNum} (TR Dublaj)`
          : `⚡ Rhea S${seasonNum}E${episodeNum} (TR Altyazı)`;

        const headers = {
          Referer: `${BASE_URL}${watchPath}`,
          Origin: BASE_URL,
          'User-Agent': PLAYER_UA
        };

        streams.push({
          id: `ddz_ep_${matchedSlug}_${seasonNum}_${episodeNum}${streams.length ? `_${streams.length}` : ''}`,
          name: label,
          displayName: label,
          badge: '🎭 Rhea',
          source: 'Rhea',
          url: streamUrl,
          streamUrl,
          rawStreamUrl: streamUrl,
          headers,
          quality: '1080p HD',
          format: isM3U8 ? 'm3u8' : 'mp4',
          isHls: isM3U8,
          isDirectVideo: true,
          oncedenDogrulandi: true,
          diller: [sourceIsDub ? 'dublaj' : 'altyazi'],
          trSes: sourceIsDub,
          trAltyazi: !sourceIsDub,
          dilDurumu: sourceIsDub ? 'dublaj' : 'altyazi',
          priority: 2,
          subtitles: [],
          getUrl: () => streamUrl
        });
      }
    }
  }

  // 6. Kısa Eski: embed.php yedeği (eski bölümler için)
  if (streams.length === 0) {
    const embedMatch = watchHtml.match(/(?:data-src|src)=["']([^"']*embed\.php[^"']*)["']/i);
    if (embedMatch) {
      let embedUrl = embedMatch[1].replace(/&amp;/g, '&');
      if (!embedUrl.startsWith('http')) {
        embedUrl = `${BASE_URL}${embedUrl.startsWith('/') ? '' : '/'}${embedUrl}`;
      }
      const embedRes = await fetchSafe(embedUrl, {
        headers: { 'Referer': `${BASE_URL}${watchPath}` }
      });
      if (embedRes) {
        const embedHtml = await embedRes.text().catch(() => '');
        const sourceMatch = embedHtml.match(/let\s+source\s*=\s*["']([^"']+)["']/);
        let rawUrl = (sourceMatch && sourceMatch[1].startsWith('http')) ? sourceMatch[1] : null;
        if (!rawUrl) {
          const directMedia = embedHtml.match(/https?:\/\/[^"'\s\\]+\.(?:m3u8|mp4)[^"'\s\\]*/);
          if (directMedia) rawUrl = directMedia[0];
        }
        if (rawUrl) {
          const isM3U8 = rawUrl.includes('.m3u8') || rawUrl.includes('mpegurl');
          const titleText = (matchedItem?.title || matchedSlug).toLowerCase();
          const sourceIsDub = titleText.includes('dublaj') || isDub === true;
          const label = sourceIsDub
            ? `🇹🇷 Rhea S${seasonNum}E${episodeNum} (TR Dublaj)`
            : `⚡ Rhea S${seasonNum}E${episodeNum} (TR Altyazı)`;
          const subtitles = await verifyCaptionTracks(extractCaptionTracks(embedHtml));
          const headers = {
            Referer: embedUrl,
            Origin: BASE_URL,
            'User-Agent': PLAYER_UA
          };
          streams.push({
            id: `ddz_ep_${matchedSlug}_${seasonNum}_${episodeNum}`,
            name: label,
            displayName: label,
            badge: '🎭 Rhea',
            source: 'Rhea',
            url: rawUrl,
            streamUrl: rawUrl,
            rawStreamUrl: rawUrl,
            headers,
            quality: '1080p HD',
            isHls: isM3U8,
            isDirectVideo: true,
            priority: 2,
            subtitles,
            getUrl: () => rawUrl
          });
        }
      }
    }
  }

  // 7. Starfire alternatif kaynak (kahraman — kısa dizi hattı)
  // CANLI ANALİZ: shortizle slug'ları rastgele sonek taşır ("son-ak-buyucu-ev0p")
  // → başlıktan slug tahmini/HEAD denemesi anlamsız; TEK doğru yol site araması.
  try {
    const { searchShortizle: szSearch, fetchShortizleStream: szStream } = await import('./shortizleScraper.js');
    // candidateTitles ham slug/tmdbId çöpü taşır ("ddz_olumcul-hapishane..." gibi
    // önekli slug'lar) — site aramasına yalnız insan başlıkları gider.
    const szBasliklar = allTitles
      .map(t => String(t).replace(/^(?:ddz_|dml_|sz_)\w*/, ' ').replace(/_/g, ' ').trim())
      .filter((t, i, arr) => t.length >= 3 && arr.indexOf(t) === i);
    let szSlug = null;
    for (const t of szBasliklar) {
      const results = await szSearch(t);
      const best = results.find(r =>
        shortDramaIdentityMatch(r.title, allTitles, targetYear) ||
        (!!identityKey(r.slug) && allTitles.some(x => identityKey(x) === identityKey(r.slug)))
      );
      if (best) { szSlug = best.slug; break; }
    }
    if (szSlug) {
      const szResult = await szStream(szSlug, seasonNum, episodeNum, { isDub });
      if (szResult && szResult.streamUrl) {
        const label = isDub
          ? `⚡ Starfire S${seasonNum}E${episodeNum} (TR Dublaj)`
          : `⚡ Starfire S${seasonNum}E${episodeNum} (TR Altyazı)`;
        streams.push({
          id: `sz_ep_${szSlug}_${seasonNum}_${episodeNum}`,
          name: label,
          displayName: label,
          badge: '⚡ Starfire',
          source: 'Shortizle',   // sourceLabels: 'Shortizle' → kahraman alias 'Starfire'
          url: szResult.streamUrl,
          streamUrl: szResult.streamUrl,
          rawStreamUrl: szResult.streamUrl,
          headers: szResult.headers || {
            Referer: 'https://shortizle.net/',
            'User-Agent': PLAYER_UA
          },
          quality: '1080p HD',
          format: szResult.isHls ? 'm3u8' : 'mp4',
          isHls: szResult.isHls,
          isDirectVideo: true,
          oncedenDogrulandi: true,
          diller: [isDub ? 'dublaj' : 'altyazi'],
          trSes: Boolean(isDub),
          trAltyazi: !isDub,
          dilDurumu: isDub ? 'dublaj' : 'altyazi',
          priority: 3,
          subtitles: szResult.subtitles || [],
          getUrl: () => szResult.streamUrl
        });
      }
    }
  } catch (_) { /* Starfire yedeği sessizce düşer */ }

  return streams;
}
