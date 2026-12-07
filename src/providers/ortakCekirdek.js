/* ==========================================================================
   CinePulse — birinci taraf çekirdekler için ORTAK yardımcılar
   --------------------------------------------------------------------------
   Bu dosya yalnız bizim elle yazdığımız çekirdeklerindir (vendor çekirdekleri
   kendi başına yaşar). Kural: gerçek site adı burada DA YOK — istekler rota
   kodu üzerinden atılır (`/api/<kod>/...`); adres haritası yapılandırma
   dosyalarındadır (cihazda native-routes.json, webde worker).

   Vekil sözleşmesi (bkz. vekil.js SÖZLEŞME): çekirdekler `fetch`i köprülenmiş
   halde bulur; biz yalnız göreli `/api/...` veya mutlak adres isteriz.
   ========================================================================== */

/* TMDB anahtarı: uygulamanın her yerinde gömülüdür (PlayerModal, traktService
   aynı deseni kullanır). Başlık eşleştirme için tr-TR diliyle okunur. */
const TMDB_ANAHTAR = '4e44d9029b1270a757cddc766a1bcb63';

export function zamanAsimi(ms) {
  try {
    return typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(ms)
      : undefined;
  } catch (_) {
    return undefined;
  }
}

function basliklariKur(varsayilanAccept, { ref = '', ua = '', govde = null, varsayilanCt = '', basliklar = {} } = {}) {
  const out = { Accept: varsayilanAccept };
  if (govde != null && varsayilanCt) out['Content-Type'] = varsayilanCt;
  Object.assign(out, basliklar || {});
  if (ua && !out['User-Agent'] && !out['user-agent']) out['User-Agent'] = ua;
  if (ref && !out.Referer && !out.referer) out.Referer = ref;
  return out;
}

async function denemeliFetch(adres, { method = 'GET', headers = {}, body = undefined, ms = 10000, deneme = 2 } = {}) {
  for (let i = 0; i < Math.max(1, deneme); i++) {
    try {
      const yanit = await fetch(adres, {
        method,
        headers,
        ...(body !== undefined ? { body } : {}),
        signal: zamanAsimi(ms),
      });
      if (yanit && yanit.status >= 502 && i < deneme - 1 && (method === 'GET' || method === 'HEAD')) {
        await new Promise((r) => setTimeout(r, 150));
        continue;
      }
      return yanit;
    } catch (hata) {
      if (i >= deneme - 1 || hata?.name === 'AbortError' || (method !== 'GET' && method !== 'HEAD')) {
        return null;
      }
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  return null;
}

/** Basit düz-metin GET; hata boş string döner (çekirdekler denemeye devam eder). */
export async function metinAl(adres, { ref = '', ua = '', ms = 10000, basliklar = {}, deneme = 2 } = {}) {
  try {
    const yanit = await denemeliFetch(adres, {
      method: 'GET',
      headers: basliklariKur('text/html,application/xhtml+xml,*/*', { ref, ua, basliklar }),
      ms,
      deneme,
    });
    if (!yanit || !yanit.ok) return '';
    return await yanit.text();
  } catch (_) {
    return '';
  }
}

export async function jsonAl(adres, { ref = '', ua = '', ms = 10000, govde = null, basliklar = {}, deneme = 2 } = {}) {
  try {
    const yanit = await denemeliFetch(adres, {
      method: govde == null ? 'GET' : 'POST',
      headers: basliklariKur('application/json, text/plain, */*', {
        ref,
        ua,
        govde,
        varsayilanCt: 'application/json',
        basliklar,
      }),
      body: govde == null ? undefined : (typeof govde === 'string' ? govde : JSON.stringify(govde)),
      ms,
      deneme,
    });
    if (!yanit || !yanit.ok) return null;
    return await yanit.json();
  } catch (_) {
    return null;
  }
}

/** CP-1254 gibi eski kodlamalı JSON'lar için bayt tabanlı okuma; UTF-8 bozuksa
 *  windows-1254 → latin1 ile tekrar çözer. */
export async function jsonBayt(adres, { ref = '', ua = '', ms = 10000, govde = null, basliklar = {}, deneme = 2 } = {}) {
  try {
    const yanit = await denemeliFetch(adres, {
      method: govde == null ? 'GET' : 'POST',
      headers: basliklariKur('application/json, text/plain, */*', {
        ref,
        ua,
        govde,
        varsayilanCt: 'application/x-www-form-urlencoded; charset=UTF-8',
        basliklar,
      }),
      body: govde == null ? undefined : govde,
      ms,
      deneme,
    });
    if (!yanit || !yanit.ok) return null;
    const bayt = new Uint8Array(await yanit.arrayBuffer());
    let metin;
    try {
      metin = new TextDecoder('utf-8', { fatal: true }).decode(bayt);
    } catch (_) {
      try { metin = new TextDecoder('windows-1254').decode(bayt); }
      catch (_) { metin = new TextDecoder('latin1').decode(bayt); }
    }
    return JSON.parse(metin);
  } catch (_) {
    return null;
  }
}

/**
 * Rota yolu kurar: rotaYol('hdfc', '/dizi/x', { s: 1 }) → '/api/hdfc/dizi/x?s=1'.
 * Cihazda WebView bu göreli isteği yerel vekile çevirir; webde worker karşılar.
 */
export function rotaYol(kod, yol = '', paramlar = null) {
  let u = `/api/${kod}${yol && !yol.startsWith('/') ? '/' : ''}${yol}`;
  if (paramlar && Object.keys(paramlar).length) {
    const q = Object.entries(paramlar)
      .filter(([, d]) => d !== undefined && d !== null && d !== '')
      .map(([a, d]) => `${encodeURIComponent(a)}=${encodeURIComponent(d)}`)
      .join('&');
    if (q) u += (u.includes('?') ? '&' : '?') + q;
  }
  return u;
}

const TMDB_ONBELLEK = new Map();
const TMDB_UCUSTA = new Map();

/**
 * TMDB bilgi önbelleğini eldeki kart/detay verisiyle önceden doldurur;
 * böylece çok sayıda çekirdek aynı anda TMDB API'sine yığılmaz.
 */
export function tmdbBilgiTohumla({ tmdbId = '', imdbId = '', baslik = '', orijinal = '', yil = null, tur = 'movie' } = {}) {
  const tip = String(tur || '').toLowerCase() === 'tv' ? 'tv' : 'movie';
  const b = String(baslik || '').trim();
  const o = String(orijinal || '').trim();
  if (!b && !o) return;
  const tid = String(tmdbId || '').replace(/^(ddz_|dml_)/, '').trim();
  const iid = String(imdbId || '').trim();
  const parsedYil = parseInt(String(yil || ''), 10) || null;
  const numTid = /^\d+$/.test(tid) ? Number(tid) : null;
  const keys = [];
  if (tid) keys.push(`${tip}:${tid}`);
  if (/^tt\d{5,10}$/i.test(iid)) keys.push(`${tip}:${iid}`);
  for (const k of keys) {
    const mevcut = TMDB_ONBELLEK.get(k);
    TMDB_ONBELLEK.set(k, {
      baslik: b || mevcut?.baslik || o,
      orijinal: o || mevcut?.orijinal || b,
      yil: parsedYil || mevcut?.yil || null,
      tmdbId: numTid || mevcut?.tmdbId || null,
    });
  }
}

async function unifiedCacheYedekOku(no) {
  try {
    const cache = globalThis?.__NUVIO_TMDB_UNIFIED_CACHE__;
    if (!cache || typeof cache !== 'object') return null;
    for (const [k, rawVal] of Object.entries(cache)) {
      if (!k.includes(String(no))) continue;
      const val = await Promise.resolve(rawVal).catch(() => null);
      if (val && Array.isArray(val.titles) && val.titles.length > 0) {
        return {
          baslik: String(val.titles[0] || '').trim(),
          orijinal: String(val.titles[1] || val.titles[0] || '').trim(),
          yil: null,
          tmdbId: /^\d+$/.test(String(no)) ? Number(no) : null,
        };
      }
    }
  } catch (_) { }
  return null;
}

/**
 * TMDB kimliğini içerik bilgisine çevirir: sayısal TMDB no veya tt… numarası.
 * → { baslik, orijinal, yil, tmdbId } | null
 */
export async function tmdbBilgi(kimlik, tur = 'movie', ms = 9000) {
  const no = String(kimlik || '').trim();
  if (!no && no !== 0) return null;
  const tip = tur === 'tv' ? 'tv' : 'movie';
  const anahtar = `${tip}:${no}`;
  if (TMDB_ONBELLEK.has(anahtar)) {
    return TMDB_ONBELLEK.get(anahtar);
  }
  if (TMDB_UCUSTA.has(anahtar)) {
    return TMDB_UCUSTA.get(anahtar);
  }

  const istek = (async () => {
    let veri = null;
    if (/^tt\d{5,10}$/.test(no)) {
      veri = await jsonAl(
        `https://api.themoviedb.org/3/find/${no}?api_key=${TMDB_ANAHTAR}&language=tr-TR&external_source=imdb_id`,
        { ms }
      );
      const ilk = veri && (tip === 'tv' ? veri.tv_results : veri.movie_results)?.[0];
      veri = ilk || null;
    } else if (/^\d+$/.test(no)) {
      veri = await jsonAl(
        `https://api.themoviedb.org/3/${tip}/${no}?api_key=${TMDB_ANAHTAR}&language=tr-TR`,
        { ms }
      );
    }
    if (!veri) {
      return await unifiedCacheYedekOku(no);
    }
    const yilKaynagi = veri.release_date || veri.first_air_date || veri.production_year || '';
    const sonuc = {
      baslik: String(veri.title || veri.name || '').trim(),
      orijinal: String(veri.original_title || veri.original_name || '').trim(),
      yil: parseInt(String(yilKaynagi).slice(0, 4), 10) || null,
      tmdbId: veri.id || (tip === 'tv' ? veri.tv_results?.[0]?.id : null) || (/^\d+$/.test(no) ? Number(no) : null),
      imdbId: String(veri.imdb_id || veri.external_ids?.imdb_id || (/^tt\d{5,10}$/.test(no) ? no : '')).trim() || null,
    };
    if (sonuc.baslik || sonuc.orijinal) {
      TMDB_ONBELLEK.set(anahtar, sonuc);
      if (sonuc.tmdbId) TMDB_ONBELLEK.set(`${tip}:${sonuc.tmdbId}`, sonuc);
      return sonuc;
    }
    return null;
  })().finally(() => {
    TMDB_UCUSTA.delete(anahtar);
  });

  TMDB_UCUSTA.set(anahtar, istek);
  return istek;
}

/* ── Türkçe başlık/slug yardımcıları ───────────────────────────────────── */

const HARITA = { ı: 'i', İ: 'i', ğ: 'g', Ģ: 'g', ü: 'u', ş: 's', Ş: 's', ö: 'o', ç: 'c', Ç: 'c', â: 'a', î: 'i', û: 'u' };

/** Türkçe harfleri sadeleştirir; bölük-pörçük işareti atar; çok boşluğu tekler. */
export function sadeles(s) {
  return String(s || '')
    .replace(/[ıİğĞüÜşŞöÖçÇâîû]/g, h => HARITA[h] || h.toLowerCase())
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** TMDB başlıklarından arama adayları: orijinal önce (TR siteler de orijinal
    adla indexler), sonra TR ad, sonra iki nokta/parantez temizlenmişi. */
export function adayBasliklar(bilgi) {
  const ham = [bilgi?.orijinal, bilgi?.baslik].filter(Boolean);
  const ek = [];
  for (const h of ham) {
    const temiz = String(h).trim();
    if (!temiz) continue;
    ek.push(temiz);
    const camel = temiz.replace(/([a-zçğıöşü])([A-ZÇĞIİÖŞÜ])/g, '$1 $2').replace(/\s+/g, ' ').trim();
    if (camel !== temiz) ek.push(camel);
    ek.push(temiz.replace(/[:\-–—!?.]/g, ' ').replace(/\s+/g, ' ').trim());
    ek.push(temiz.replace(/\s*\(\d{4}\)\s*$/, '').trim());
    if (/^the\s+/i.test(temiz)) {
      const thesiz = temiz.replace(/^the\s+/i, '').trim();
      if (thesiz.length >= 4) ek.push(thesiz);
    }
    const ikiNokta = temiz.split(':')[0].trim();
    if (ikiNokta && ikiNokta !== temiz && ikiNokta.length >= 4) ek.push(ikiNokta);
    const iyelik = temiz.match(/^([A-Za-z0-9ÇĞIİÖŞÜçğıiöşü]+)['’](?:ın|in|un|ün|nın|nin|nun|nün|s)\b/i)?.[1];
    if (iyelik && iyelik.length >= 4) ek.push(iyelik);
    const ilkKelime = camel.split(/\s+/)[0];
    if (ilkKelime && ilkKelime.length >= 6 && camel.split(/\s+/).length >= 2) {
      ek.push(ilkKelime);
    }
  }
  return [...new Set(ek.filter(t => t && t.length >= 2))];
}

/** Site slug'ına çevirir: "The Office (US)" → "the-office-us". Siteden siteye
    küçük fark olur; çekirdek gerekirse kendi kalıbını uygular. */
export function slugla(s) {
  return sadeles(s)
    .replace(/&/g, ' and ')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Yıl-uyumu: site sonucu ile TMDB yılı ±1 içinde uyuşur mu? Yıl yoksa geç. */
export function yilUyar(sozYil, hedefYil) {
  if (!hedefYil) return true;
  const s = parseInt(String(sozYil || '').match(/\d{4}/)?.[0] || '', 10);
  return !s || Math.abs(s - hedefYil) <= 1;
}

/* ── Slug/başlık uyuşma PUANI ────────────────────────────────────────────
   ÖLÇÜLEN HATA (2026-11-16): diziyou "stranger things" aramasında doğru
   dizinin yanısıra türevini de döndürüyor —
     /stranger-things/                  → oynatıcı 40901 (GERÇEK, ~49 dk)
     /stranger-things-tales-from-85/    → oynatıcı 155901 (animasyon, ~31 dk)
   Çekirdekler "içerir" mantığıyla ikisini aynı görüp türevi seçiyordu ve
   kullanıcı ekranda BAŞKA bir yapıt izliyordu. "İçerir" yeterli değil;
   uyuşma puanlanır ve en yüksek puanlı aday denenir. */

/** Rakam/yıl/sezon-bölüm-dönüm gibi "aynı eserin eki" sayılan kelime mi?
    Harf içeren her ek ("tales", "85" hariç) türev işaretidir. */
function ekGurultuMu(kelime) {
  return /^\d+$/.test(kelime)
    || /^(sezon|season|sezonu|part|kisim|bolum|bolumu|episode|ep|film|filmi|movie|dizi|dizisi|ozel|ozelbolum|final|finale|special|bonus|extra|v2|ii|iii|iv)$/.test(kelime);
}

/** Kelimelere ayırır: Türkçe harfleri sadeleştirir, HTML öğelerini çözer,
    rakam yığınlarını ayırır ("breaking-bad2" → breaking bad 2), ayraçları
    tek boşluğa indirger. */
export function kelimeListesi(metin) {
  return sadeles(String(metin || '')
    .replace(/&amp;/g, '&').replace(/&#0?39;/g, "'").replace(/&quot;/g, '"'))
    .replace(/[_\-/.]/g, ' ')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
}

/** Kelimeleri ünsüz iskeletine indirir: TR sitelerinde "Aşk" hem "ask" hem
    "asik" yazılabiliyor; ünlü farkı AYNI ESER engeli değildir. Yalnız kısa
    olmayan kelimelerde kullanılır (yanlış eşleşme üretmesin diye). */
const iskelet = (kelime) => kelime.replace(/[aeıioöuü]/g, '');
const iskeletUyar = (x, y) => x.length >= 3 && y.length >= 3 && iskelet(x) === iskelet(y);

/** (gövde veya başlık, aday başlıklar[]) → 0..3
      3 tam uyuşma, 2 yalnız rakam/yıl/sezon eki farkı, 1 türev/ek ad
      (birinin devamı), 0 alaka yok. Türev, tam uyuşma VARKEN asla seçilmez;
      ama tek aday oyorsa kaynak tamamen kaybolmasın diye 1 ile hayatta kalır. */
export function slugPuani(govde, arananlar) {
  const a = kelimeListesi(govde);
  if (!a.length) return 0;
  const sorular = (Array.isArray(arananlar) ? arananlar : [arananlar]).map(kelimeListesi).filter(x => x.length);
  let eniyi = 0;
  for (const b of sorular) {
    const uzun = Math.min(a.length, b.length);
    const on = a.slice(0, uzun).join(' ') === b.slice(0, uzun).join(' ');
    if (a.length === b.length && on) { eniyi = Math.max(eniyi, 3); continue; }
    const [uzunTaraf, kisaTaraf] = a.length >= b.length ? [a, b] : [b, a];
    if (on) {
      const ekstralar = uzunTaraf.slice(kisaTaraf.length);
      if (ekstralar.length && ekstralar.every(ekGurultuMu)) { eniyi = Math.max(eniyi, 2); continue; }
    }
    // Aynı kelime sayısı ama ünlü yazımı farklı ("kiralik asik" ~ "kiralik ask").
    if (a.length === b.length && a.every((k, i) => k === b[i] || iskeletUyar(k, b[i]))) {
      eniyi = Math.max(eniyi, 2);
      continue;
    }
    const dizideMi = (kisa, uzunT) => {
      for (let i = 0; i + kisa.length <= uzunT.length; i += 1) {
        if (uzunT.slice(i, i + kisa.length).join(' ') === kisa.join(' ')) return true;
      }
      return false;
    };
    if (a.length >= b.length ? dizideMi(b, a) : dizideMi(a, b)) eniyi = Math.max(eniyi, 1);
  }
  return eniyi;
}

/* ── HTML yardımcılarının en küçüğü ────────────────────────────────────── */

/* ── Yayın adresi yardımcıları ─────────────────────────────────────────── */

/** Bazı sunucular master'ı .txt olarak sunar; oynatıcı .m3u8 bekler. */
export function m3u8eCevir(url) {
  return String(url || '')
    .replace(/\/txt\/master\.txt/i, '/master.m3u8')
    .replace(/\/master\.txt/i, '/master.m3u8')
    .replace(/\.txt(?=[?#]|$)/i, '.m3u8');
}

/** Master metninden kalite etiketi: "1080p" yazısı veya RESOLUTION=..xYükseklik. */
export function kaliteEtiket(metin) {
  const p = [...String(metin || '').matchAll(/(\d{3,4})p/gi)].map(m => +m[1]);
  const r = [...String(metin || '').matchAll(/RESOLUTION=\d+x(\d{3,4})/gi)].map(m => +m[1]);
  const en = Math.max(0, ...p, ...r);
  return en >= 2160 ? '4K' : en >= 1080 ? '1080p' : en >= 720 ? '720p' : en >= 480 ? '480p' : en ? '360p' : '';
}

/** Regex'in ilk eşleşmesindeki grubu döner (yoksa ''). */
export function ilki(html, kalip, grup = 1) {
  const m = String(html || '').match(kalip);
  return m && m[grup] != null ? m[grup] : '';
}

export function hepsi(html, kalip, grup = 1) {
  return [...String(html || '').matchAll(new RegExp(kalip, kalip.flags.includes('g') ? kalip.flags : kalip.flags + 'g'))]
    .map(m => (m[grup] != null ? m[grup] : ''))
    .filter(Boolean);
}

/** HTML5 veri özniteliği okur (text/html içindeki &quot; vb. kaçışları çözer). */
export function veriOznitelik(html, ad) {
  const ham = ilki(html, new RegExp(`${ad}\\s*=\\s*"([^"]*)"|${ad}\\s*=\\s*'([^']*)'`, 'i'));
  return ham ? ham.replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>') : '';
}

/* ── Otomatik Next.js API keşfi & enc/k oynatıcı çözücü ─────────────────── */
const NEXT_API_ONBELLEK = new Map();

/** Next.js sitelerinin değişen `/api/...` arama ucunu chunk JS'lerden otomatik bulur. */
export async function otomatikNextAramaApi(origin, ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36') {
  const kok = String(origin || '').replace(/\/+$/, '');
  if (!kok) return '/api/mj';
  const hazir = NEXT_API_ONBELLEK.get(kok);
  if (hazir && Date.now() - hazir.t < 6 * 3600 * 1000) return hazir.yol;
  let bulunan = '';
  try {
    const html = await (await fetch(`${kok}/`, { headers: { 'User-Agent': ua }, signal: zamanAsimi(5000) })).text();
    const chunks = [...new Set(html.match(/\/_next\/static\/chunks\/[^"'\s]+\.js/g) || [])].slice(0, 16);
    await Promise.all(chunks.map(async (c) => {
      if (bulunan) return;
      try {
        const js = await (await fetch(`${kok}${c}`, { headers: { 'User-Agent': ua }, signal: zamanAsimi(4000) })).text();
        if (!/searchContent|getBrowseTitles/i.test(js)) return;
        const m = js.match(/fetch\(\s*["'](\/api\/[a-zA-Z0-9_-]+)["']/) || js.match(/["'](\/api\/(?:mj|bg\/searchContent|[a-z0-9]{2,12}))["']/i);
        if (m && m[1]) bulunan = m[1];
      } catch (_) { }
    }));
  } catch (_) { }
  const yol = bulunan || '/api/mj';
  NEXT_API_ONBELLEK.set(kok, { t: Date.now(), yol });
  return yol;
}

/** Next.js App Router `{enc:{ciphertext,iv,salt}, k}` oynatıcı zarflarını çözer. */
export async function nextPlayerEncCoz(html) {
  if (typeof crypto === 'undefined' || !crypto.subtle) return [];
  const temiz = String(html || '').replace(/\\"/g, '"').replace(/\\\//g, '/');
  const hexBayt = (h) => new Uint8Array((h.match(/.{2}/g) || []).map((b) => parseInt(b, 16)));
  const sonuc = [];
  for (const m of temiz.matchAll(/"enc"\s*:\s*(\{"ciphertext"\s*:\s*"[^"]+"\s*,\s*"iv"\s*:\s*"[^"]+"\s*,\s*"salt"\s*:\s*"[^"]+"\})/g)) {
    const blok = temiz.slice(m.index, m.index + 1200);
    const k = (blok.match(/"k"\s*:\s*"([^"]+)"/) || [])[1];
    if (!k) continue;
    try {
      const enc = JSON.parse(m[1]);
      const ham = await crypto.subtle.importKey('raw', new TextEncoder().encode(k), 'PBKDF2', false, ['deriveKey']);
      const aes = await crypto.subtle.deriveKey(
        { name: 'PBKDF2', hash: 'SHA-512', salt: hexBayt(enc.salt), iterations: 999 },
        ham,
        { name: 'AES-CBC', length: 256 },
        false,
        ['decrypt'],
      );
      const b64 = Uint8Array.from(atob(enc.ciphertext), (c) => c.charCodeAt(0));
      const duz = await crypto.subtle.decrypt({ name: 'AES-CBC', iv: hexBayt(enc.iv) }, aes, b64);
      let url = new TextDecoder().decode(duz).trim();
      if (url.startsWith('//')) url = `https:${url}`;
      if (/^https?:\/\//i.test(url)) sonuc.push(url);
    } catch (_) { }
  }
  return sonuc;
}

/* ── "Sayfanın kendi kodunu çalıştır" genel çözücü (2026-11-21) ───────────
   hdfc ailesi şifreleme yöntemini düzenli olarak değiştiriyor (vnb74 →
   uhin → peqac + #pk[data-v] → …). Sabit şema kopyası HER DEĞİŞİKLİKTE
   ölüyor. Bu köprü şemayı bilmez: sayfadaki TÜM <script> bloklarını,
   sayfanın kendi HTML'indeki elemanları (`#pk[data-v]`, `#pwf7[data-dl0]`)
   taklit eden bir DOM stub'uyla çalıştırır ve `sources:[{file: …}]`
   ifadesini sayfanın kendi değişkenlerinden okur. Şema değişse bile aynı
   kalır — yalnız sayfa bozulursa (kod çöpü) boş döner.
   Ölçüm: rplayer (rapidrame) ✓, close/closeload embed ✓ — aynı köprü. */

/* Dean Edwards "p,a,c,k,e,d" paketleyicisi sayfanın kendi `eval`'iyle çözülür
   (bkz. aşağıdaki sarmalayıcı): `eval` gölgelenmez, doğrudan eval sandbox
   fonksiyon scope'unda `peqac`/`file_link` tanımlar. Elle ön-çözüm denendi ve
   KALDIRILDI: çözülen metindeki `\'` kaçışları `new Function`'da parse hatası
   veriyor; sayfanın kendi eval'i doğru sonucu üretiyor. */

export function sayfaKoduCoz(html, { kok = '' } = {}) {
  const s = String(html || '');
  if (!s || s.length < 200) return '';

  /* `sources: [{file: <ifade>}]` ifadesini denge tarayıcısıyla yakala
     (parantez/quotes derinliği; yorum satırındaki sahte eşleşmeleri atla).
     KRİTİK: ifade çoğu zaman bir IIFE'nin İÇİNDE tanımlı (rplayer:
     `(() => { … var peqac = …; sources:[{file: (function(){…})()}] })()`) —
     dışarıdan evaluate edilemez. Bu yüzden ifade YERİNDE sarılır:
     `file: (__cpK((()=>{try{return (EXPR)}catch(e){return ''}})()))` —
     closure değişkenleri görünür kalır, sonucu köprü toplar. */
  const adaylar = [];
  for (const m of s.matchAll(/sources\s*:\s*\[\s*\{\s*file\s*:\s*/g)) {
    const oncesi = s.slice(Math.max(0, m.index - 4), m.index);
    if (/\/\*$|\/\/\s*$/.test(oncesi)) continue; // yorum içi
    const bas = m.index + m[0].length;
    let i = bas;
    let derinlik = 0; let tirnak = '';
    for (; i < s.length; i += 1) {
      const c = s[i];
      if (tirnak) {
        if (c === tirnak && s[i - 1] !== '\\') tirnak = '';
        continue;
      }
      if (c === '"' || c === "'" || c === '`') { tirnak = c; continue; }
      if (c === '(' || c === '[' || c === '{') { derinlik += 1; continue; }
      if (c === ')' || c === ']' || c === '}') { if (derinlik === 0) break; derinlik -= 1; continue; }
      if (c === ',' && derinlik === 0) break;
    }
    const ifade = s.slice(bas, i).trim();
    if (ifade && ifade.length <= 4000) adaylar.push({ bas, bit: i, ifade });
  }
  if (!adaylar.length) return '';

  /* Sonuç kapısı: yalnız oynatılabilir akış adresleri kabul (altyazı .vtt,
     görsel .jpg vs. asla değil). */
  const akisMi = (u) => {
    if (typeof u !== 'string' || u.length <= 15 || !/^https?:\/\//i.test(u)) return false;
    if (/\.(vtt|srt|jpe?g|png|gif|css|woff2?)(\?|$)/i.test(u)) return false;
    return /\.(m3u8|mp4|mpd|txt)(\?|$)/i.test(u) || /urlset|\/hls\/|\/master\./i.test(u);
  };

  /* Adayları yerinde sar (sondan başa: indeksler bozulmasın). */
  let donusum = s;
  for (let k = adaylar.length - 1; k >= 0; k -= 1) {
    const a = adaylar[k];
    const sarma = `(__cpK((()=>{try{return (${a.ifade})}catch(__e){return ''}})()))`;
    donusum = donusum.slice(0, a.bas) + sarma + donusum.slice(a.bit);
  }

  /* DOM stub'u: sayfanın KENDİ HTML'inden okur. Ölçüm 2026-11-22: site
     doğrulaması farklı seçiciler kullanıyor (#pk[data-v], [data-v], [data-jq4md]…)
     ve farklı varyantlar location.host/pathname, document.location, jwplayer vb.
     okuyor. Stub eksik kalırsa script patlar, adres kaybolur — bu yüzden geniş. */
  const noop = () => { };
  const ETİKETLER = [...s.matchAll(/<([a-zA-Z][\w:-]*)\b([^>]*)>/g)].map((m) => ({
    ad: m[1], ham: m[0], nitelikler: m[2],
  }));
  const nitelikBul = (ham, ad) => (ham.match(new RegExp(`\\b${ad}="([^"]*)"`, 'i')) || [])[1] ?? null;
  const elemanYap = (ham, ad) => ({
    tagName: String(ad || 'div').toUpperCase(),
    getAttribute: (a) => nitelikBul(ham || '', a),
    hasAttribute: (a) => new RegExp(`\\b${a}\\b`, 'i').test(ham || ''),
    setAttribute: noop, appendChild: noop, remove: noop, removeChild: noop,
    insertBefore: noop, replaceChild: noop, cloneNode: () => elemanYap(ham, ad),
    style: {}, dataset: {},
    classList: { contains: () => false, add: noop, remove: noop, toggle: () => false },
    addEventListener: noop, removeEventListener: noop,
    innerHTML: '', textContent: '', value: '', children: [], childNodes: [],
    parentNode: null, parentElement: null,
  });
  const sec = (ifade) => {
    const sifre = String(ifade || '').trim();
    let m;
    if ((m = sifre.match(/^#([\w-]+)$/))) {
      const e = ETİKETLER.find((x) => nitelikBul(x.nitelikler, 'id') === m[1]);
      return e ? [elemanYap(e.ham, e.ad)] : [];
    }
    if ((m = sifre.match(/^\[([\w-]+)(?:=["']?([^\]"']*)["']?)?\]$/))) {
      const [, ad, deger] = m;
      return ETİKETLER.filter((x) => (deger === undefined
        ? nitelikBul(x.nitelikler, ad) !== null
        : nitelikBul(x.nitelikler, ad) === deger)).map((e) => elemanYap(e.ham, e.ad));
    }
    if ((m = sifre.match(/^\.([\w-]+)$/))) {
      return ETİKETLER.filter((x) => (nitelikBul(x.nitelikler, 'class') || '')
        .split(/\s+/).includes(m[1])).map((e) => elemanYap(e.ham, e.ad));
    }
    if ((m = sifre.match(/^([a-zA-Z][\w-]*)$/))) {
      return ETİKETLER.filter((x) => x.ad.toLowerCase() === m[1].toLowerCase())
        .map((e) => elemanYap(e.ham, e.ad));
    }
    const parca = sifre.match(/\[([\w-]+)(?:=["']?([^\]"']*)["']?)?\]|#([\w-]+)/);
    if (parca) {
      if (parca[3]) return sec(`#${parca[3]}`);
      return sec(`[${parca[1]}${parca[2] !== undefined ? `="${parca[2]}"` : ''}]`);
    }
    return [];
  };

  /* Script'leri güvenli stub ortamında çalıştır. jwplayer/$/videojs stub'ları
       adresi setup()'tan yakalar; yerinde sarma IIFE içi closure'ları okur;
       ikinci geçiş üst-scope var'ları dener. Hiçbiri patlamazsa literal tarama
       son ağdır. */
  let kokUrl = null;
  try { kokUrl = new URL(kok || 'https://x/'); } catch (_) { kokUrl = null; }
  const konum = {
    href: kok || 'https://x/', host: kokUrl ? kokUrl.host : 'x',
    hostname: kokUrl ? kokUrl.hostname : 'x', port: kokUrl ? kokUrl.port : '',
    protocol: kokUrl ? kokUrl.protocol : 'https:',
    pathname: kokUrl ? kokUrl.pathname : '/', search: '', hash: '',
    origin: kokUrl ? kokUrl.origin : 'https://x', reload: noop, assign: noop, replace: noop,
    toString: () => (kok || 'https://x/'),
  };

  const belge = {
    getElementById: (id) => sec(`#${id}`)[0] || null,
    querySelectorAll: (q) => sec(q),
    querySelector: (q) => sec(q)[0] || null,
    getElementsByClassName: (c) => sec(`.${c}`),
    getElementsByTagName: (t) => sec(t),
    createElement: (t) => elemanYap(`<${t}>`, t),
    createTextNode: (t) => ({ nodeValue: String(t) }),
    addEventListener: noop, removeEventListener: noop,
    documentElement: {
      style: {}, setAttribute: noop, getAttribute: () => null,
      classList: { contains: () => false, add: noop, remove: noop, toggle: () => false }
    },
    head: { appendChild: noop, style: {}, children: [] },
    body: {
      appendChild: noop, style: {}, children: [],
      classList: { contains: () => false, add: noop, remove: noop, toggle: () => false }
    },
    location: konum, cookie: '', referrer: kok, URL: kok, title: '',
    hidden: false, visibilityState: 'visible', readyState: 'complete',
  };

  const pencere = {
    document: belge, location: konum, navigator: {
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
      language: 'tr-TR', languages: ['tr-TR', 'tr', 'en'], platform: 'Win32',
      vendor: 'Google Inc.', plugins: [], mimeTypes: [], cookieEnabled: true,
    },
    screen: { width: 1920, height: 1080, availWidth: 1920, availHeight: 1040 },
    addEventListener: noop, removeEventListener: noop,
    atob: (x) => b64CozYerel(x), btoa: (x) => b64KodlaYerel(x),
    setTimeout: () => 0, clearTimeout: noop, setInterval: () => 0, clearInterval: noop,
    requestAnimationFrame: () => 0, cancelAnimationFrame: noop,
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop, clear: noop },
    sessionStorage: { getItem: () => null, setItem: noop, removeItem: noop, clear: noop },
    jwplayer: Object.assign(() => ({ setup: () => ({}), on: noop, load: noop, play: noop }), { setup: () => ({}) }),
    $: Object.assign(() => ({ ready: noop, on: noop, html: noop, append: noop }), { ready: noop, ajax: noop }),
    jQuery: Object.assign(() => ({ ready: noop, on: noop, html: noop, append: noop }), { ready: noop, ajax: noop }),
    videojs: Object.assign(() => ({ ready: noop, on: noop, src: noop, play: noop }), { setup: noop }),
    Clappr: { Player: class { constructor() { } configure() { } on() { } load() { } } },
    console: { log: noop, warn: noop, error: noop, info: noop, debug: noop },
    performance: { now: () => 0, timeOrigin: 0 },
  };
  pencere.window = pencere; pencere.self = pencere;
  pencere.top = pencere; pencere.parent = pencere;

  let yakalanan = '';
  const __cpK = (u) => {
    const us = String(u || '');
    if (!yakalanan && akisMi(us)) yakalanan = us;
    return u;
  };
  /* KRİTİK: `eval` PARAMETRE OLARAK GEÇİLMEZ. Site kendi Dean Edwards
     paketleyicisini `eval(function(p,a,c,k,e,d){…}(…))` ile çözüyor; `eval`
     gölgelenirse paket içindeki `peqac`/`file_link` sandbox scope'una
     yazılamıyor ve adres kayboluyor (ölçüm 2026-11-22). Global eval bırakılır:
     doğrudan eval → sandbox fonksiyon scope'u → sonraki ifadeler değişkeni görür. */
  const govde = [
    ...scriptlerAl(donusum),
    ...adaylar.map((a) => `try { __cpK((${a.ifade})); } catch (__e) {}`),
    ';return "";',
  ].join('\n');

  try {
    const kur = new Function(
      'document', 'window', 'navigator', 'location', 'self', 'top', 'parent',
      'atob', 'btoa', 'setInterval', 'setTimeout', 'clearInterval', 'clearTimeout',
      'requestAnimationFrame', 'cancelAnimationFrame', 'addEventListener',
      'jwplayer', '$', 'jQuery', 'videojs', 'Clappr', 'console', 'performance', '__cpK',
      govde,
    );
    kur(
      belge, pencere, pencere.navigator, pencere.location, pencere, pencere, pencere,
      (x) => b64CozYerel(x), (x) => b64KodlaYerel(x),
      () => 0, () => 0, noop, noop,
      () => 0, noop, noop,
      pencere.jwplayer, pencere.$, pencere.jQuery, pencere.videojs, pencere.Clappr,
      pencere.console, pencere.performance, __cpK,
    );
  } catch (_) { /* script hatası: yakalanan varsa yine de döner */ }

  /* Son ağ: script metninde doğrudan görünen akış URL'si (çözülmüş/çıplak). */
  if (!yakalanan) {
    const hamlar = [s, donusum];
    for (const metin of hamlar) {
      for (const m of metin.matchAll(/https?:\/\/[^"'\s<>\\]+/g)) {
        const u = m[0].replace(/\\/g, '/');
        if (akisMi(u)) { yakalanan = u; break; }
      }
      if (yakalanan) break;
    }
  }
  return yakalanan;
}

/* script bloklarını sırayla topla (tip="application/ld+json gibi veri
   blokları JS değil, atla). */
function scriptlerAl(html) {
  const cikti = [];
  for (const m of String(html).matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/gi)) {
    const ozellik = m[1] || '';
    if (/type\s*=\s*["'](?!text\/javascript|application\/javascript)/i.test(ozellik)) continue;
    if (/src\s*=/i.test(ozellik)) continue;
    const govde = m[2];
    if (!govde || !govde.trim()) continue;
    cikti.push(`try {\n${govde}\n} catch (__e) {}`);
  }
  return cikti;
}

/* Hiç fırlatmayan base64 (Node atob'u sayfanın ara dizilerinde patlıyor —
   2026-11-21 ölçüm). */
const B64_TABLO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function b64CozYerel(girdi) {
  const s = String(girdi).replace(/[^A-Za-z0-9+/]/g, '');
  let cikti = '';
  for (let i = 0; i < s.length; i += 4) {
    const a = B64_TABLO.indexOf(s[i]); const b = B64_TABLO.indexOf(s[i + 1]);
    const c = i + 2 < s.length ? B64_TABLO.indexOf(s[i + 2]) : -1;
    const d = i + 3 < s.length ? B64_TABLO.indexOf(s[i + 3]) : -1;
    const n = (a << 18) | (b << 12) | ((c < 0 ? 0 : c) << 6) | (d < 0 ? 0 : d);
    cikti += String.fromCharCode((n >> 16) & 255);
    if (c >= 0) cikti += String.fromCharCode((n >> 8) & 255);
    if (d >= 0) cikti += String.fromCharCode(n & 255);
  }
  return cikti;
}
function b64KodlaYerel(ham) {
  const s = String(ham);
  let cikti = '';
  for (let i = 0; i < s.length; i += 3) {
    const a = s.charCodeAt(i); const b = i + 1 < s.length ? s.charCodeAt(i + 1) : 0;
    const c = i + 2 < s.length ? s.charCodeAt(i + 2) : 0;
    const n = (a << 16) | (b << 8) | c;
    cikti += B64_TABLO[(n >> 18) & 63] + B64_TABLO[(n >> 12) & 63]
      + (i + 1 < s.length ? B64_TABLO[(n >> 6) & 63] : '=')
      + (i + 2 < s.length ? B64_TABLO[n & 63] : '=');
  }
  return cikti;
}

/* Eski ad: rplayer için — artık genel köprüye bağlı (şema değişse de aynı). */
export function rplayerPaketiCoz(html, kok = '') {
  return sayfaKoduCoz(html, { kok });
}

const YABANCI_DIL_RE = /\b(?:ingilizce|english|ing|eng|almanca|german|fransizca|french|ispanyolca|spanish|italyanca|italian|rusca|russian|japonca|japanese|korece|korean|arapca|arabic|portekizce|portuguese|cince|chinese|hintce|hindi|orijinal|original)\b/i;
const TR_DIL_KOD_RE = /^(?:tr|tur|turk|trk)(?:[-_]?tr)?$/i;
const YABANCI_DIL_KOD_RE = /^(?:en|eng|ing|de|deu|ger|fr|fra|fre|es|spa|ru|rus|ja|jpn|ko|kor|ar|ara|it|ita|pt|por|zh|chi|hi|hin|nl|nld|pl|pol|sv|swe|und)$/i;
const TR_SES_AD_RE = /\b(?:turk|turkce|turkish|tr[\s_-]?dub(?:laj)?)\b/i;

/** Ses izi adı ve dil kodunun gerçekten Türkçe ses olup olmadığını doğrular.
 *  "İngilizce Dublaj" gibi yabancı dil + "dublaj" ifadelerini reddeder. */
export function trSesAdiMi(ad = '', lang = '') {
  const temizAd = sadeles(String(ad || '').trim());
  const temizLang = sadeles(String(lang || '').trim());
  const yabanciAd = YABANCI_DIL_RE.test(temizAd);
  const acikTrAd = TR_SES_AD_RE.test(temizAd);

  if (temizLang) {
    if (TR_DIL_KOD_RE.test(temizLang) && !yabanciAd) return true;
    if (YABANCI_DIL_KOD_RE.test(temizLang) && !acikTrAd) return false;
  }
  if (yabanciAd && !acikTrAd) return false;
  if (acikTrAd) return true;
  return /\bdublaj\b/i.test(temizAd);
}

/** #EXT-X-MEDIA:TYPE=AUDIO satırında gerçek Türkçe ses rayı olup olmadığını kontrol eder. */
export function m3u8AudioSatiriTrMi(satir = '') {
  const s = String(satir || '');
  const lang = (s.match(/LANGUAGE="?([^",\s]+)"?/i) || [])[1] || '';
  const name = (s.match(/NAME="([^"]+)"/i) || [])[1] || '';
  return trSesAdiMi(name, lang);
}

/** HLS master playlist içinde en az bir gerçek Türkçe ses rayı var mı? */
export function m3u8TrSesVarMi(pl = '') {
  const sesler = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
  return sesler.some(m3u8AudioSatiriTrMi);
}
