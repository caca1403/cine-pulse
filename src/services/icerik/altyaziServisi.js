/* ==========================================================================
   CinePulse Studio — ALTYAZI SERVİSİ (OpenSubtitles, çok katmanlı)
   --------------------------------------------------------------------------
   HEDEF (kullanıcı 2026-10-30: "tüm kaynaklara OpenSubtitles"): HERhangi bir
   sağlayıcının satırı oynatılırken — Stremio/Nuvio/CloudStream eklentisi,
   yerli çekirdek, drama hattı, imdb'siz başlık-only içerik — altyazı katmanı
   aynı çalışır. Sağlayıcıdan bağımsız, içerik KİMLİĞİYLE çözülür.

   KATMANLAR (öncelik sırası):
     0) Kaynağın KENDİ sunduğu altyazı (srv.altyaziUrl / srv.subtitles —
        ör. dizisol subtitleTr). Sunucu vekilinden geçirilip WebVTT'ye çevrilir.
     1) strem.io OpenSubtitles v3 — imdb ister, UTF-8 hazır, en hızlı.
     2) Bizim sunucu ucu `/api/subtitles?mod=ara` — imdb YOKKEN de çalışır
        (TMDB external_ids + başlık sorgusu + rest.opensubtitles.org yedeği).
        Android'de yerel geçit bu rotayı tanımadığı için HERKese açık kökten
        çekilir (publicApiUrl).

   ETİKET DÜRÜSTLÜĞÜ (kullanıcı kuralı): "İngilizce" etiketi yalnız EN içerik
   GERÇEKTEN bulunursa atılır (ara modu `bulundu:true` döndürür); doğrulanama-
   yan dil listeye hiç girmez. Seçim sırası: kaynak → Türkçe → İngilizce.

   NEDEN TARAYICIDAN (ölçülen, 2026-10-17): altyazı yalnız sunucu yoluna
   bağlıydı; ANDROID'deki cihaz içi ağ geçidi `/api/subtitles` rotasını
   tanımıyor → 501. OpenSubtitles v3 CORS'a açıktır; ara modu da CORS'ludur.
   SRT→WebVTT dönüşümü burada yapılır; metin native oynatıcıya olduğu gibi
   verilir (cihaz dosyaya yazıp yükler). Aynı kod masaüstünde de çalışır.
   ========================================================================== */

import { apiUrl, publicApiUrl } from '../altyapi/apiOrigin.js';

const OS_V3 = 'https://opensubtitles-v3.strem.io';
/* Aynı içerik için tekrar tekrar uca gitmeyelim: kaynak listesi önbelleği. */
const kaynakOnbellek = new Map();
const metinOnbellek = new Map();

function proxyHedefUrl(hedef, api = apiUrl, headers = null) {
  const endpoint = api('/api/proxy');
  const ayirac = endpoint.includes('?') ? '&' : '?';
  let url = `${endpoint}${ayirac}url=${encodeURIComponent(hedef)}`;
  if (headers && typeof headers === 'object') {
    const yasak = new Set(['host', 'connection', 'content-length', 'accept-encoding']);
    const temiz = {};
    let ref = '';
    for (const [k, v] of Object.entries(headers)) {
      if (!k || typeof v !== 'string' || !v) continue;
      const lower = k.toLowerCase();
      if (yasak.has(lower)) continue;
      if (lower === 'referer') ref = v;
      temiz[k] = v;
    }
    if (ref) url += `&ref=${encodeURIComponent(ref)}`;
    if (Object.keys(temiz).length) url += `&headers=${encodeURIComponent(JSON.stringify(temiz))}`;
  }
  return url;
}

/** "tt1234567" ya da gömülü imdb kimliğini ayıklar. */
export function imdbKimligi(deger) {
  const m = String(deger || '').match(/tt\d{6,9}/i);
  return m ? m[0].toLowerCase() : '';
}

/**
 * SRT → WebVTT. Native oynatıcı (Media3) WebVTT'yi her sürümde çözer; SRT
 * için ayrı çözücü sınıfının derlemede olması gerekir. Dönüştürmek riski
 * tamamen kaldırır.
 */
export function srtToVtt(ham) {
  let metin = String(ham || '').replace(/^\uFEFF/, '');
  if (/^\s*WEBVTT/i.test(metin)) return metin;
  metin = metin.replace(/\r\n|\r/g, '\n');
  // Zaman damgası: 00:00:46,920 → 00:00:46.920 (saat eksikse ekle)
  const satirlar = metin.split('\n');
  const cikti = [];
  let zamanSayaci = 0;
  for (let i = 0; i < satirlar.length; i++) {
    const satir = satirlar[i];
    const zaman = satir.match(/^\s*(\d{1,2}:)?(\d{2}):(\d{2})[,.](\d{1,3})\s*-->\s*(\d{1,2}:)?(\d{2}):(\d{2})[,.](\d{1,3})(.*)$/);
    if (zaman) {
      // Saat tek haneliyse (0:02:05) VTT için '00:'e tamamla —ExoPlayer ve
      // Chromium tek haneli saati reddebilir.
      const saat = s => (s || '00:').padStart(3, '0');
      const bas = `${saat(zaman[1])}${zaman[2]}:${zaman[3]}.${(zaman[4] + '00').slice(0, 3)}`;
      const son = `${saat(zaman[5])}${zaman[6]}:${zaman[7]}.${(zaman[8] + '00').slice(0, 3)}`;
      cikti.push(`${zamanSayaci++}`);
      cikti.push(`${bas} --> ${son}${zaman[9] || ''}`);
      continue;
    }
    // SRT sıra numarası: içeriğin kendisiyle karışmasın diye sadece
    // zaman damgasından hemen önce gelen boş-satır sırası atılır.
    if (/^\s*\d+\s*$/.test(satir) && /^\s*\d{1,2}:?\d{0,2}:?\d{2}[,.]\d{1,3}\s*-->/.test(satirlar[i + 1] || '')) continue;
    // OpenSubtitles reklam satırları: sunucu ucundaki ile aynı süzgeç —
    // "Support us / VIP" altyazı olarak görünmez (kullanıcı: gürültü yok).
    if (/(?:OpenSubtitles|osdb\.link|ai\.OpenSubtitles|VIP\s*üyelik|Support us and become)/i.test(satir)) continue;
    cikti.push(satir.replace(/\{\\?an\d+\}/gi, '').replace(/<\/?font[^>]*>/gi, ''));
  }
  return `WEBVTT\n\n${cikti.join('\n')}`;
}

function dilEtiketi(kod, sira) {
  if (kod === 'tr') return sira === 0 ? 'Türkçe' : `Türkçe (${sira + 1})`;
  if (kod === 'en') return sira === 0 ? 'İngilizce (normal)' : `İngilizce (${sira + 1})`;
  return kod;
}

/* ── Katman 1: strem.io OpenSubtitles v3 (imdb gerekir) ─────────────────── */
async function v3Adaylari({ imdb, type = 'movie', season = 1, episode = 1, timeoutMs = 4200 }) {
  if (!imdb) return [];
  const istek = type === 'tv'
    ? `${OS_V3}/subtitles/series/${imdb}:${season}:${episode}.json`
    : `${OS_V3}/subtitles/movie/${imdb}.json`;
  try {
    const res = await fetch(istek, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return [];
    const veri = await res.json();
    const hepsi = Array.isArray(veri?.subtitles) ? veri.subtitles.filter(s => s?.url) : [];
    if (!hepsi.length) return [];
    // Aynı dilde en çok indirilen (g) önce; bunlar genelde daha doğru zamanlı.
    const sirali = kod => hepsi
      .filter(s => String(s.lang || '').toLowerCase() === kod)
      .sort((a, b) => (Number(b.g || 0) - Number(a.g || 0)) || (Number(b.id || 0) - Number(a.id || 0)));
    return [
      ...sirali('tur').slice(0, 3).map((s, i) => ({ etiket: `OpenSubtitles · ${dilEtiketi('tr', i)}`, dil: 'tr', url: s.url })),
      ...sirali('eng').slice(0, 2).map((s, i) => ({ etiket: `OpenSubtitles · ${dilEtiketi('en', i)}`, dil: 'en', url: s.url }))
    ];
  } catch (_) {
    return [];
  }
}

/* ── Katman 2: bizim sunucu ucu (imdb'siz/TMDB-only/başlık-only çalışır) ── */

/** Sunucu ara modu adresi — saf, test edilebilir. */
export function sunucuAraUrl({ imdbId, tmdbId, title, type = 'movie', season = 1, episode = 1, dil = '', temelAdres } = {}) {
  const p = new URLSearchParams();
  const imdb = imdbKimligi(imdbId);
  if (imdb) p.set('imdbId', imdb);
  else if (tmdbId) p.set('tmdbId', String(tmdbId));
  if (title) p.set('title', String(title));
  if (String(type) === 'tv') {
    p.set('season', String(season || 1));
    p.set('episode', String(episode || 1));
  }
  p.set('type', String(type) === 'tv' ? 'tv' : 'movie');
  if (dil) p.set('dil', dil);
  else p.set('mod', 'ara');
  return `${temelAdres || publicApiUrl('/api/subtitles')}?${p.toString()}`;
}

/** ara modu JSON'unu aday listesine çevirir — saf, test edilebilir. */
export function araJsonAdaylari(json) {
  const liste = Array.isArray(json?.altyazilar) ? json.altyazilar : [];
  return liste
    // Yalnız sunucunun GERÇEKTEN bulduğu satırlar (etiket dürüstlüğü).
    .filter(a => a && a.vttUrl && a.bulundu !== false)
    .map(a => ({
      dil: a.dil === 'en' ? 'en' : 'tr',
      etiket: a.etiket || `OpenSubtitles (${a.dil === 'en' ? 'İngilizce' : 'Türkçe'})`,
      url: String(a.vttUrl)
    }));
}

/** Yalnız url tekilliği — sıra korunur (kaynak + OS satırları üst üste). */
export function altyaziTekille(liste) {
  const out = [];
  const gorulen = new Set();
  for (const a of liste || []) {
    if (!a?.url || gorulen.has(a.url)) continue;
    gorulen.add(a.url);
    out.push(a);
  }
  return out;
}

/**
 * İki aday listesini birleştirir — saf, test edilebilir.
 * Kurallar: url başına tek satır; yedek listeden bir dil YALNIZ ana listede
 * o dil hiç yoksa eklenir (aynı dilin çift kopyası kullanıcıya gösterilmez —
 * yedekten o dili temsil eden ilk satır gelir). Görünen sıra daima TR önce.
 */
export function altyaziBirlestir(ana, yedek) {
  const dilKodu = a => (a.dil === 'en' ? 'en' : (a.dil === 'tr' ? 'tr' : 'other'));
  const dilSira = (d) => (d === 'tr' ? 0 : d === 'en' ? 1 : 2);
  const gorulen = new Set();
  const dilSay = { tr: 0, en: 0, other: 0 };
  const out = [];
  const ekle = (a) => {
    if (!a?.url || gorulen.has(a.url)) return;
    gorulen.add(a.url);
    out.push(a);
    dilSay[dilKodu(a)] += 1;
  };
  for (const a of ana || []) ekle(a);
  for (const a of yedek || []) {
    if (dilSay[dilKodu(a)] === 0) ekle(a);
  }
  return out.sort((x, y) => dilSira(dilKodu(x)) - dilSira(dilKodu(y)));
}

/* ── Katman 2b: rest.opensubtitles.org DOĞRUDAN (deploy beklenmez) ────────
   Ölçülen (2026-10-30): worker'daki `/api/proxy` canlısı rest API'nin JSON'unu
   sorunsuz geçiriyor (TR+EN). Böylece imdb'siz/başlık-only çözüm ve EN yedeği
   worker'da yeni kod DAHİ yayınlamadan her cihazda çalışır. İndirme de
   köprülü: SubDownloadLink gzip SRT verir; DecompressionStream ile açılır. */

/** rest.arama adresi — saf, test edilebilir. */
export function restAramaUrl({ imdbId, title, season, episode, dil = 'tr' }) {
  const lang = dil === 'en' ? 'eng' : 'tur';
  const parca = [];
  const imdb = imdbKimligi(imdbId);
  const cleanQ = String(title || '').replace(/[^\w\s]/gi, ' ').trim().toLowerCase().replace(/\s+/g, '+');
  if (imdb) parca.push(`imdbid-${imdb.replace(/^tt/, '')}`);
  else if (cleanQ) parca.push(`query-${cleanQ}`);
  else return '';
  if (Number(season) > 0 && Number(episode) > 0) {
    parca.push(`season-${Number(season)}`, `episode-${Number(episode)}`);
  }
  parca.push(`sublanguageid-${lang}`);
  return `https://rest.opensubtitles.org/search/${parca.join('/')}`;
}

/** rest.arama JSON'unu sıralar ve üst `limit` adayı OpenSubtitles satırına çevirir — saf. */
export function restSirala(liste, dil) {
  const kod = dil === 'en' ? 'en' : 'tr';
  const etiket = kod === 'en' ? 'OpenSubtitles · İngilizce (normal)' : 'OpenSubtitles · Türkçe';
  const gecerli = (Array.isArray(liste) ? liste : []).filter(c => c && c.SubDownloadLink);
  const puan = c => {
    const srt = String(c.SubFormat || '').toLowerCase() === 'srt' ? 25 : 0;
    const forced = c.SubForeignPartsOnly === '1' ? -40 : 0; // yalnız-yabancı-dialog: eksik altyazı
    const cd = /cd\s*[2-9]/i.test(c.SubFileName || '') ? -20 : 0; // parçalı disk
    const dl = Math.min(parseInt(c.SubDownloadsCnt || '0', 10) / 500, 15);
    return srt + forced + cd + dl;
  };
  return gecerli
    .sort((a, b) => puan(b) - puan(a))
    .slice(0, 2)
    .map(c => ({ dil: kod, etiket, url: String(c.SubDownloadLink), ikili: true }));
}

async function restIstek(uzakUrl, timeoutMs) {
  // rest API CORS'suz → her ortamda çalışan generic vekilden geçir.
  const hedef = proxyHedefUrl(uzakUrl, publicApiUrl);
  const res = await fetch(hedef, {
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Accept: 'application/json' }
  });
  if (!res.ok) return [];
  const veri = await res.json();
  return Array.isArray(veri) ? veri : [];
}

async function restAdaylari(params, timeoutMs = 4000) {
  const trUrl = restAramaUrl({ ...params, dil: 'tr' });
  const enUrl = restAramaUrl({ ...params, dil: 'en' });
  if (!trUrl && !enUrl) return [];
  const ara = async (u, dil) => {
    if (!u) return [];
    try {
      let l = await restIstek(u, timeoutMs);
      // TR tek seferlik yeniden dene: ölçüldü, TR sorgusu EN'den yavaş gelebiliyor.
      if (!l.length && dil === 'tr') l = await restIstek(u, Math.max(1800, timeoutMs - 1500)).catch(() => []);
      // TR hâlâ boşsa ve imdb kullanıldıysa BAŞLIK sorgusuyla ara — imdb-id araması
      // eksik eşleşebilir; TR içerik OpenSubtitles'ta vardır, bulamamak bizim eksiğimiz.
      if (!l.length && dil === 'tr' && /^imdbid-/u.test(decodeURIComponent(u).split('/search/')[1] || '') && params.title) {
        const qUrl = restAramaUrl({ imdbId: '', title: params.title, season: params.season, episode: params.episode, dil: 'tr' });
        if (qUrl) l = await restIstek(qUrl, Math.max(1800, timeoutMs - 1500)).catch(() => []);
      }
      return l;
    } catch (_) { return []; }
  };
  const [tr, en] = await Promise.all([ara(trUrl, 'tr'), ara(enUrl, 'en')]);
  return [...restSirala(tr, 'tr'), ...restSirala(en, 'en')];
}

/* ── Katman 2c: Subsource yedeği (TR bulunamadığında paralel) ──────────── */

/**
 * Subsource altyazı listesi JSON'unu ayrıştırır — saf, test edilebilir.
 * { subs | subtitles | results } alanlarını okur, dili (tr/en) süzer,
 * puan/indirme sayısına göre sıralayıp en fazla 2 aday döndürür.
 */
export function subsourceSonucAyikla(json, dil = 'tr') {
  const kod = dil === 'en' ? 'en' : 'tr';
  const etiket = kod === 'tr' ? 'Subsource · Türkçe' : 'Subsource · İngilizce';
  const hamListe = Array.isArray(json)
    ? json
    : (json?.subs || json?.subtitles || json?.results);
  if (!Array.isArray(hamListe) || hamListe.length === 0) return [];

  const hedefDiller = kod === 'tr'
    ? new Set(['turkish', 'tr', 'tur'])
    : new Set(['english', 'en', 'eng']);

  const dilEslesir = (s) => {
    const raw = String(s?.lang ?? s?.language ?? s?.langName ?? s?.languageName ?? s?.iso639 ?? '')
      .trim()
      .toLowerCase();
    return hedefDiller.has(raw);
  };

  const urlAl = (s) => {
    const u = String(s?.url ?? s?.downloadUrl ?? s?.download_url ?? s?.link ?? '').trim();
    if (!u) return '';
    return u.startsWith('/') ? `https://api.subsource.net${u}` : u;
  };

  const puanAl = (s) => Number(s?.rating ?? s?.score ?? 0) || 0;
  const indirmeAl = (s) => Number(s?.downloads ?? s?.downloadCount ?? s?.download_count ?? 0) || 0;

  return hamListe
    .filter(s => s && typeof s === 'object' && dilEslesir(s) && Boolean(urlAl(s)))
    .sort((a, b) => (puanAl(b) - puanAl(a)) || (indirmeAl(b) - indirmeAl(a)))
    .slice(0, 2)
    .map(s => ({
      dil: kod,
      etiket,
      url: urlAl(s),
      ikili: true
    }));
}

async function subsourceAdaylari({ imdbId, title, type = 'movie', season = 1, episode = 1 } = {}, timeoutMs = 3000) {
  try {
    const imdb = imdbKimligi(imdbId);
    const q = imdb || String(title || '').trim();
    if (!q) return [];
    const params = new URLSearchParams();
    if (imdb) params.set('imdb', imdb);
    else params.set('query', q);
    if (String(type) === 'tv') {
      params.set('type', 'tvseries');
      params.set('season', `season-${Number(season) || 1}`);
      if (Number(episode) > 0) params.set('episode', String(Number(episode)));
    } else {
      params.set('type', 'movie');
    }
    const hedef = proxyHedefUrl(`https://api.subsource.net/api/getMovie?${params.toString()}`, publicApiUrl);
    const res = await fetch(hedef, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) return [];
    const veri = await res.json();
    return [
      ...subsourceSonucAyikla(veri, 'tr'),
      ...subsourceSonucAyikla(veri, 'en')
    ];
  } catch (_) {
    return [];
  }
}

/* ── Katman 2d: Wyzie Subs (anahtarsız) & SubDL (isteğe bağlı anahtar) ─── */

export function wyzieSonucAyikla(json, dil = 'tr') {
  const kod = dil === 'en' ? 'en' : 'tr';
  const etiket = kod === 'tr' ? 'Wyzie · Türkçe' : 'Wyzie · İngilizce';
  const liste = Array.isArray(json) ? json : (Array.isArray(json?.subtitles) ? json.subtitles : []);
  if (!liste.length) return [];

  const hedef = kod === 'tr'
    ? new Set(['tr', 'tur', 'turkish', 'türkçe', 'turkce'])
    : new Set(['en', 'eng', 'english', 'ingilizce']);

  return liste
    .filter((s) => {
      if (!s || typeof s !== 'object' || !s.url) return false;
      const raw = String(s.language || s.lang || s.display || '').trim().toLowerCase();
      return hedef.has(raw);
    })
    .slice(0, 2)
    .map((s) => ({
      dil: kod,
      etiket,
      url: String(s.url).trim(),
    }));
}

async function wyzieAdaylari({ imdbId, tmdbId, type = 'movie', season = 1, episode = 1 } = {}, timeoutMs = 3000) {
  try {
    const id = imdbKimligi(imdbId) || (tmdbId ? String(tmdbId).trim() : '');
    if (!id) return [];
    const params = new URLSearchParams({ id, language: 'tr,en' });
    if (String(type) === 'tv' && Number(season) > 0 && Number(episode) > 0) {
      params.set('season', String(Number(season)));
      params.set('episode', String(Number(episode)));
    }
    const res = await fetch(`https://sub.wyzie.ru/search?${params.toString()}`, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const veri = await res.json();
    return [
      ...wyzieSonucAyikla(veri, 'tr'),
      ...wyzieSonucAyikla(veri, 'en'),
    ];
  } catch (_) {
    return [];
  }
}

function subdlApiAnahtari() {
  try {
    if (typeof globalThis?.SUBDL_API_KEY === 'string' && globalThis.SUBDL_API_KEY.trim()) {
      return globalThis.SUBDL_API_KEY.trim();
    }
    if (typeof process !== 'undefined' && process?.env?.SUBDL_API_KEY) {
      return String(process.env.SUBDL_API_KEY).trim();
    }
    if (typeof window !== 'undefined' && typeof window.localStorage?.getItem === 'function') {
      const k = window.localStorage.getItem('cinepulse_subdl_key') || window.localStorage.getItem('subdl_api_key');
      if (k && k.trim()) return k.trim();
    }
  } catch (_) {
    return '';
  }
  return '';
}

export function subdlSonucAyikla(json, dil = 'tr') {
  const kod = dil === 'en' ? 'en' : 'tr';
  const etiket = kod === 'tr' ? 'SubDL · Türkçe' : 'SubDL · İngilizce';
  const liste = Array.isArray(json?.subtitles) ? json.subtitles : [];
  if (!liste.length) return [];

  const hedef = kod === 'tr'
    ? new Set(['tr', 'tur', 'turkish', 'türkçe', 'turkce'])
    : new Set(['en', 'eng', 'english', 'ingilizce']);

  return liste
    .filter((s) => {
      if (!s || typeof s !== 'object' || !s.url) return false;
      const raw = String(s.lang || s.language || '').trim().toLowerCase();
      return hedef.has(raw);
    })
    .slice(0, 2)
    .map((s) => {
      const rawUrl = String(s.url).trim();
      const fullUrl = rawUrl.startsWith('/') ? `https://dl.subdl.com${rawUrl}` : rawUrl;
      return {
        dil: kod,
        etiket,
        url: fullUrl,
        ikili: true,
      };
    });
}

async function subdlAdaylari({ imdbId, title, type = 'movie', season = 1, episode = 1 } = {}, timeoutMs = 3000) {
  try {
    const apiKey = subdlApiAnahtari();
    if (!apiKey) return [];
    const imdb = imdbKimligi(imdbId);
    if (!imdb && !title) return [];
    const params = new URLSearchParams({
      api_key: apiKey,
      languages: 'TR,EN',
      type: String(type) === 'tv' ? 'tv' : 'movie',
    });
    if (imdb) params.set('imdb_id', imdb);
    else params.set('film_name', String(title).trim());
    if (String(type) === 'tv' && Number(season) > 0 && Number(episode) > 0) {
      params.set('season_number', String(Number(season)));
      params.set('episode_number', String(Number(episode)));
    }
    const res = await fetch(`https://api.subdl.com/api/v1/subtitles?${params.toString()}`, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return [];
    const veri = await res.json();
    if (veri?.status === false) return [];
    return [
      ...subdlSonucAyikla(veri, 'tr'),
      ...subdlSonucAyikla(veri, 'en'),
    ];
  } catch (_) {
    return [];
  }
}

async function sunucuAdaylari(params, timeoutMs = 4200) {
  try {
    const res = await fetch(sunucuAraUrl(params), {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) return [];
    const veri = await res.json();
    return araJsonAdaylari(veri);
  } catch (_) {
    return [];
  }
}

/* ── Katman 0: kaynağın kendi altyazısı ─────────────────────────────────── */

/**
 * srv satırındaki sağlayıcı-verimli altyazıları aday listesine çevirir —
 * saf, test edilebilir. Bağıl ve OpenSubtitles-yollu adresler ATLANIR
 * (OS kendi katmanından gelir; bağıl adres native köprüde çözülmez).
 */
function altyaziDiliBelirle(hamDil, etiket = '') {
  const d = String(hamDil || '').trim().toLowerCase();
  if (/^(en|eng|english|ingilizce)([-_]|$)/i.test(d)) return 'en';
  if (/^(tr|tur|turkish|türkçe|turkce)([-_]|$)/i.test(d)) return 'tr';
  const low = String(etiket || '').toLowerCase();
  if (/\b(en|eng|english)\b|ingiliz/.test(low)) return 'en';
  if (/\b(tr|tur|turkish)\b|türkçe|turkce/.test(low)) return 'tr';
  // Bilinmeyen veya TR/EN dışı diller (Arapça, Fransızca, İspanyolca vb.)
  // ASLA 'tr' olarak etiketlenmez — aksi halde OpenSubtitles TR yedeği atlanır.
  return 'other';
}

const YAYGIN_TR_KELIMELER = new Set([
  've', 'bir', 'bu', 'da', 'de', 'ne', 'var', 'yok', 'mi', 'mı', 'mu', 'mü',
  'ben', 'sen', 'biz', 'siz', 'için', 'ile', 'gibi', 'ama', 'çok', 'daha',
  'değil', 'benim', 'senin', 'onun', 'olan', 'oldu', 'olacak', 'evet', 'hayır',
  'tamam', 'nasıl', 'neden', 'nerede', 'şimdi', 'burada', 'sonra', 'önce',
  'sadece', 'bunu', 'şunu', 'beni', 'seni', 'bizi', 'sizi', 'mısın', 'misin',
  'gidelim', 'merhaba', 'teşekkür', 'özür', 'dostum', 'efendim', 'tanrı'
]);

/**
 * İndirilen VTT metninin gerçekten Türkçe olup olmadığını hızlıca doğrular.
 * Sağlayıcının yanlış etiketlediği (ör. Arabic/English ama lang:'tr') kaynak
 * altyazıların OpenSubtitles TR aramasını susturmasını engeller.
 */
export function turkceAltyaziMi(vtt) {
  const metin = String(vtt || '')
    .replace(/^WEBVTT.*$/gim, '')
    .replace(/^\d{2}:\d{2}:\d{2}\.\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}\.\d{3}.*$/gm, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/^\s*\d+\s*$/gm, ' ');
  const ornek = metin.slice(0, 4000).trim();
  if (ornek.length < 24) return false;
  // Arapça, Kiril, İbranice, Yunanca, CJK yoğunluğu varsa Türkçe değildir.
  const yabanciAlfabe = (ornek.match(/[\u0400-\u04FF\u0590-\u06FF\u0750-\u077F\u08A0-\u08FF\u0370-\u03FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/g) || []).length;
  const harfler = (ornek.match(/\p{L}/gu) || []).length;
  if (harfler > 0 && yabanciAlfabe / harfler > 0.15) return false;
  const kelimeler = (ornek.toLocaleLowerCase('tr').match(/[\p{L}]+/gu) || []);
  if (kelimeler.length < 5) return false;
  const ozelTrHarf = (ornek.match(/[ğĞıİşŞçÇöÖüÜ]/g) || []).length;
  let trEslesme = 0;
  for (const k of kelimeler) {
    if (YAYGIN_TR_KELIMELER.has(k)) trEslesme++;
  }
  return ozelTrHarf >= 2 || trEslesme >= 2;
}

export function kaynakAltyaziAdaylari(srv) {
  const liste = [];
  const ekle = (url, etiket, dil = 'tr', headers = null) => {
    const s = String(url || '').trim();
    if (!/^https?:\/\//i.test(s)) return;
    if (/\/api\/subtitles/i.test(s)) return; // OS satırı — çift kopya olmasın
    if (liste.some(x => x.url === s)) return;
    liste.push({
      dil: altyaziDiliBelirle(dil, etiket),
      etiket: etiket || 'Kaynak altyazısı',
      url: s,
      kaynak: true,
      ...(headers && typeof headers === 'object' ? { headers } : {}),
    });
  };
  // dizisol vb. çekirdeklerin TR altyazı alanı — alan ADI TR iddia eder.
  if (srv?.altyaziUrl) ekle(srv.altyaziUrl, 'Kaynak altyazısı (Türkçe)', 'tr', srv?.headers || null);
  for (const s of (Array.isArray(srv?.subtitles) ? srv.subtitles : [])) {
    const subUrl = s?.src || s?.url || s?.file;
    if (!subUrl) continue;
    const lbl = String(s.label || s.name || s.title || '');
    if (/opensubtitles/i.test(lbl)) continue; // OS satırını kendi katmanı besler
    ekle(subUrl, lbl || 'Kaynak altyazısı', s?.lang || s?.language || '', s?.headers || srv?.headers || null);
  }
  return liste;
}

/* ── Ortak: aday listesi (kimliğe göre oturum-önbellekli) ───────────────── */

/**
 * İçerik için TÜM OpenSubtitles adaylarını döndürür (kaynak katmanı hariç).
 * @returns {Promise<Array<{etiket:string,dil:string,url:string}>>}
 */
export async function altyaziAdaylari({ imdbId, tmdbId, title, type = 'movie', season = 1, episode = 1 } = {}, timeoutMs = 4200) {
  const imdb = imdbKimligi(imdbId);
  const anahtar = `v2:${type}:${imdb || ('tmdb' + (tmdbId || ''))}:${String(title || '').toLocaleLowerCase('tr')}:${season}:${episode}`;
  if (kaynakOnbellek.has(anahtar)) return kaynakOnbellek.get(anahtar);

  const adaylar = await v3Adaylari({ imdb, type, season, episode, timeoutMs });
  const trVar = adaylar.some(a => a.dil === 'tr');
  if (trVar) {
    kaynakOnbellek.set(anahtar, adaylar);
    return adaylar;
  }

  // Sunucu/istemci yedeği: imdb hiç yoksa ya da v3 Türkçe/İngilizce'yi
  // bulamadıysa. Sıra: (a) worker ara modu (yeni dağıtım varsa TMDB çözümlemesi
  // de yapar), (b) rest.opensubtitles.org DOĞRUDAN — deployed worker'a yeni kod
  // gerekmez, her cihazda bugün çalışır. Eksik dil öteki kaynaktan tamamlanır.
  if ((!imdb || !trVar || !adaylar.some(a => a.dil === 'en')) && (imdb || tmdbId || title)) {
    const kalan = Math.max(2500, timeoutMs - 1000);
    const isDesktop = typeof window !== 'undefined' && window.CinePulseDesktop?.isDesktop === true;
    const [ara, rest, wyzie, subdl] = await Promise.all([
      isDesktop
        ? Promise.resolve([])
        : sunucuAdaylari({ imdbId: imdb, tmdbId, title, type, season, episode }, Math.min(2500, kalan)),
      restAdaylari({ imdbId: imdb, title, season, episode }, kalan),
      wyzieAdaylari({ imdbId: imdb, tmdbId, type, season, episode }, Math.min(3000, kalan)),
      subdlAdaylari({ imdbId: imdb, title, type, season, episode }, Math.min(3000, kalan))
    ]);
    const yedekler = altyaziBirlestir(
      altyaziBirlestir(ara, rest),
      altyaziBirlestir(wyzie, subdl)
    );
    const birlesik = altyaziBirlestir(adaylar, yedekler);
    if (birlesik.length) kaynakOnbellek.set(anahtar, birlesik);
    return birlesik;
  }
  if (adaylar.length) kaynakOnbellek.set(anahtar, adaylar);
  return adaylar;
}

/** gzip'li baytı (SubDownloadLink) açar; düz gelmişse aynen döner. */
async function acIkili(bayt) {
  if (bayt.length > 2 && bayt[0] === 0x1f && bayt[1] === 0x8b && typeof DecompressionStream === 'function') {
    try {
      const akis = new Blob([bayt]).stream().pipeThrough(new DecompressionStream('gzip'));
      return new Uint8Array(await new Response(akis).arrayBuffer());
    } catch (_) { return null; }
  }
  if (bayt.length > 2 && bayt[0] === 0x50 && bayt[1] === 0x4b) return null; // zip: desteklenmez, uydurma yok
  return bayt;
}

/** UTF-8 geçerliyse UTF-8; değilse windows-1254 (Türkçe ANSI) — çıplak metin asla bırakılmaz. */
function metinCoz(bayt) {
  const utf8 = new TextDecoder('utf-8').decode(bayt);
  if (!utf8.includes('\uFFFD')) return utf8;
  try { return new TextDecoder('windows-1254').decode(bayt); } catch (_) { return utf8; }
}

/** Bir altyazı kaynağını indirir ve WebVTT metnine çevirir. */
export async function altyaziVttMetni(kaynak, timeoutMs = 5000) {
  const url = typeof kaynak === 'string' ? kaynak : (kaynak?.url || kaynak?.src || kaynak?.file);
  if (!url) return null;
  if (metinOnbellek.has(url)) return metinOnbellek.get(url);
  try {
    // Çapraz-kaynak sağlayıcı/OS alt-yazıları CORS'suz olabilir → vekilden geçir.
    const ikili = !!(kaynak && typeof kaynak === 'object' && kaynak.ikili);
    const hdr = kaynak && typeof kaynak === 'object' ? kaynak.headers : null;
    const hedef = (kaynak?.kaynak || ikili || hdr) && /^https?:\/\//i.test(url)
      ? proxyHedefUrl(url, apiUrl, hdr)
      : url;
    const res = await fetch(hedef, { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return null;
    let metin = '';
    if (typeof res.arrayBuffer === 'function') {
      const ham = await acIkili(new Uint8Array(await res.arrayBuffer()));
      if (!ham) return null;
      metin = metinCoz(ham);
    } else if (typeof res.text === 'function') {
      metin = await res.text();
    }
    if (!metin || metin.length < 16) return null;
    if (!ikili && !/WEBVTT|\d{1,2}:\d{2}:\d{2}[,.]\d{2,3}|\{\d+\}\{\d+\}/i.test(metin.slice(0, 2000))) return null;
    const vtt = srtToVtt(metin);
    metinOnbellek.set(url, vtt);
    return vtt;
  } catch (_) {
    return null;
  }
}

/**
 * Native oynatıcıya (ve genel tüketicilere) verilecek altyazı listesi.
 * TR GARANTİSİ (kullanıcı 2026-10-30 kesin kuralı: "OpenSubtitles'ta Türkçe
 * olmaması mümkün değil"): önce TR adayları sırayla ve hızlı yeniden-denemeyle
 * indirilir; EN ancak TR BULUNAMAZSA tam bütçeyle denenir. TR varken EN yalnız
 * indirilmişse listeye girer — oynatma başlangıcı EN için bekletilmez.
 * @param {object} icerik {imdbId,tmdbId,title,type,season,episode}
 * @param {object} [opts] {enFazla, timeoutMs, srv} — srv: oynatılacak satır
 * @returns {Promise<Array<{etiket:string,dil:string,vtt:string}>>}
 */
export async function nativeAltyazilariHazirla(icerik, { enFazla = 3, timeoutMs = 4500, srv = null } = {}) {
  try {
    const kaynak = srv ? kaynakAltyaziAdaylari(srv) : [];
    const adaylar = await altyaziAdaylari(icerik, timeoutMs);
    const hepsi = altyaziTekille([...kaynak, ...adaylar]);
    if (!hepsi.length) return [];

    // Kaynak TR adaylarını ve OpenSubtitles/dış TR adaylarını ayır.
    // Sağlayıcı 2+ bozuk veya yanlış etiketli (ör. Arapça/İngilizce) altyazı
    // döndürdüğünde bile OpenSubtitles TR adayları ASLA liste dışına itilmez.
    const kaynakTrList = hepsi.filter(a => a.kaynak && a.dil === 'tr');
    const osTrList = hepsi.filter(a => !a.kaynak && a.dil === 'tr');
    const enList = hepsi.filter(a => a.dil === 'en');
    const digerList = hepsi.filter(a => a.dil === 'other');

    // İndirme bütçesini aday arama bittikten SONRA başlat (yoksa yavaş yan servisler
    // t0+timeoutMs penceresini tüketip hazır OpenSubtitles TR indirmesini öldürür).
    const now = Date.now();
    const totalBudget = Math.max(3500, timeoutMs);
    const deadline = now + totalBudget;
    // OpenSubtitles TR için ayrılmış taban süre: kaynak URL'ler yavaş/ölü olsa bile
    // OpenSubtitles TR denemesi garanti edilir.
    const kaynakBitis = osTrList.length > 0
      ? now + Math.min(2400, Math.floor(totalBudget * 0.45))
      : deadline;

    const dene = async (liste, bitis, { maxAday = 2, maxDeneme = 2, turkceDogrula = false } = {}) => {
      for (const a of liste.slice(0, maxAday)) {
        for (let deneme = 0; deneme < maxDeneme; deneme++) {
          const kalan = bitis - Date.now();
          if (kalan < 700) return null;
          const vtt = await altyaziVttMetni(a, Math.min(deneme === 0 ? 3000 : 2200, kalan)).catch(() => null);
          if (!vtt) continue;
          if (turkceDogrula && !turkceAltyaziMi(vtt)) break; // yanlış dil etiketi — diğer adaya geç
          return { etiket: a.etiket, dil: a.dil === 'en' ? 'en' : (a.dil === 'tr' ? 'tr' : 'other'), vtt };
        }
      }
      return null;
    };

    const sonuc = [];
    // 1) Önce kaynağın kendi TR altyazısını dene — gerçekten Türkçe olduğu doğrulanırsa kabul et.
    let tr = await dene(kaynakTrList, kaynakBitis, { maxAday: 2, maxDeneme: 1, turkceDogrula: true });
    // 2) Kaynakta doğrulanmış TR yoksa OpenSubtitles/dış TR yedeğini HER ZAMAN çalıştır.
    if (!tr && osTrList.length > 0) {
      const osBitis = Math.max(deadline, Date.now() + 2500);
      tr = await dene(osTrList, osBitis, { maxAday: 3, maxDeneme: 2, turkceDogrula: false });
    }
    if (tr) sonuc.push(tr);

    // 3) İngilizce yedeği (TR varsa hızlı kontrol, yoksa tam bütçe).
    const en = await dene(enList, tr ? Date.now() + 900 : deadline + 800, { maxAday: 2, maxDeneme: 2 });
    if (en) sonuc.push(en);

    // 4) Ek TR varyantları yalnız İNDİRİLMİŞSE eklenir (ekstra bekleme yok).
    const ekTrHavuz = [...osTrList, ...kaynakTrList];
    for (const a of ekTrHavuz) {
      if (sonuc.length >= Math.max(1, enFazla)) break;
      const cached = metinOnbellek.get(a.url);
      if (cached && (!a.kaynak || turkceAltyaziMi(cached)) && !sonuc.some(s => s.vtt === cached)) {
        sonuc.push({ etiket: a.etiket, dil: 'tr', vtt: cached });
      }
    }

    // 5) Ne TR ne EN bulunabildiyse sağlayıcının kendi diğer-dil altyazılarını dene (son çare).
    if (!sonuc.length && digerList.length > 0) {
      const diger = await dene(digerList, Math.max(deadline, Date.now() + 1200), { maxAday: 1, maxDeneme: 1 });
      if (diger) sonuc.push(diger);
    }
    return sonuc;
  } catch (_) {
    return [];
  }
}

/**
 * Geriye-uyum: salt OS adayı listesi (kaynak katmanı olmadan).
 * @deprecated yeni kod nativeAltyazilariHazirla/altyaziAdaylari kullansın.
 */
export async function altyaziKaynaklariniBul(icerik, opts = {}) {
  return altyaziAdaylari(icerik, opts.timeoutMs);
}

export function altyaziOnbelleginiTemizle() {
  kaynakOnbellek.clear();
  metinOnbellek.clear();
}
