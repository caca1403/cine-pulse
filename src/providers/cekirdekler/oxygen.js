/* ==========================================================================
   CinePulse — "Oxygen" çekirdeği (8. element) — Anime (Dizi + Film)
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca doğrudan oynatılabilir .mp4 / .m3u8 akışları
   döndürür; gömülü oynatıcı veya iframe URL'si ASLA üretmez.

   Zincir:
     1) GET /secure/search/<başlık>?limit=20  (yedek: /secure/titles?query=…)
        → tmdb_id birebir eşleşmesi ile kesin yapım seçimi (sıfır yanlış eşleşme)
     2) TV  : GET /secure/titles/<id>?seasonNumber=S&episodeNumber=E
              (Sezon > 1 boş dönerse TMDB sezon uzunluklarıyla mutlak bölüm
              numarası hesaplanıp seasonNumber=1&episodeNumber=<mutlak> denenir;
              One Piece gibi tek sezonda tutulan animeler için)
        Film: GET /secure/titles/<id>?titleId=<id>
     3) Her Tau Video kaynağı için paralel GET <origin>/api/video/<vid>
        → tüm kaliteler (1080p / 720p / 480p / …) doğrudan .mp4 / .m3u8 olarak
        çıkarılır; `extra` alanından Türkçe Dublaj / Türkçe Altyazı ayrımı yapılır.
        Tau Video yoksa Sibnet doğrudan MP4 çözücüsü yedek olarak devreye girer.
   ========================================================================== */

import { adayBasliklar, tmdbBilgi, sadeles, zamanAsimi } from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Oxygen';
const VARSAYILAN_KOK = 'https://animecix.tv';
const TMDB_ANAHTAR = '4e44d9029b1270a757cddc766a1bcb63';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';
const X_E_H = 'j1stzlcwDgXT9tI0aHTBsxwdzIrlwd4vKobLjbI2Naax99OELIaH.s1SoKBwGcVH5EX2R2';

function kokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli) return String(canli).replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
}

function apiBasliklari(kok) {
  return {
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'tr-TR,tr;q=0.9,en;q=0.8',
    Cookie: 'theme=Dark; null_cookie_notice=1;',
    'User-Agent': UA,
    'x-e-h': X_E_H,
    Referer: `${kok}/`,
    Origin: kok,
  };
}

async function jsonIstek(adres, headers, ms = 10000) {
  try {
    const yanit = await fetch(adres, {
      headers,
      signal: zamanAsimi(ms),
    });
    if (!yanit || !yanit.ok) return null;
    const metin = await yanit.text();
    if (!metin) return null;
    try { return JSON.parse(metin); } catch (_) { return null; }
  } catch (_) {
    return null;
  }
}

const norm = (s) => sadeles(String(s || '')).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

const KALITE_DEGER = {
  '4k': 2160,
  '2160p': 2160,
  '1440p': 1440,
  '1080p': 1080,
  '720p': 720,
  '480p': 480,
  '360p': 360,
};

function kaliteSayisi(etiket) {
  const s = String(etiket || '').toLowerCase().trim();
  for (const [k, v] of Object.entries(KALITE_DEGER)) {
    if (s.includes(k)) return v;
  }
  const m = s.match(/(\d{3,4})p?/);
  return m ? parseInt(m[1], 10) : 0;
}

function kaliteEtiketi(etiket) {
  const n = kaliteSayisi(etiket);
  if (n >= 2160) return '2160p';
  if (n > 0) return `${n}p`;
  const temiz = String(etiket || '').trim();
  return temiz || '1080p';
}

function turUygunMu(item, isTv) {
  const tip = String(item?.type || '').toLowerCase();
  const titleType = String(item?.title_type || '').toLowerCase();
  if (isTv) {
    if (tip === 'movie' || titleType === 'movie') return false;
    return true;
  }
  if (tip === 'series') return false;
  return titleType === 'movie' || tip === 'movie' || !tip;
}

function enIyiEslesme(liste, hedefTmdb, adaylarNorm, hedefYil, isTv) {
  if (!Array.isArray(liste) || !liste.length) return null;

  // 1) Kesin TMDB ID eşleşmesi
  if (hedefTmdb) {
    const tmdbEslesenler = liste.filter((x) => x && Number(x.tmdb_id) === hedefTmdb);
    if (tmdbEslesenler.length) {
      return tmdbEslesenler.find((x) => turUygunMu(x, isTv)) || tmdbEslesenler[0];
    }
  }

  // 2) Yedek: birebir normalize başlık + tür + yıl uyumu
  for (const x of liste) {
    if (!x || !x.id || !turUygunMu(x, isTv)) continue;
    const adlar = [x.name, x.name_english, x.name_romanji].map(norm).filter(Boolean);
    if (!adlar.some((a) => adaylarNorm.includes(a))) continue;
    const yil = Number(x.year || String(x.release_date || '').slice(0, 4) || 0);
    if (hedefYil && yil && Math.abs(yil - hedefYil) > 1) continue;
    return x;
  }
  return null;
}

async function yapimBul(kok, headers, sorgular, hedefTmdb, adaylarNorm, hedefYil, isTv) {
  // Önce hızlı arama (/secure/search/…)
  for (const sorgu of sorgular) {
    const j = await jsonIstek(`${kok}/secure/search/${encodeURIComponent(sorgu)}?limit=20`, headers, 9000);
    const es = enIyiEslesme(j?.results || [], hedefTmdb, adaylarNorm, hedefYil, isTv);
    if (es) return es;
  }
  // Yedek katalog araması (/secure/titles?query=…)
  for (const sorgu of sorgular) {
    const j = await jsonIstek(`${kok}/secure/titles?query=${encodeURIComponent(sorgu)}`, headers, 9000);
    const liste = j?.pagination?.data || j?.results || [];
    const es = enIyiEslesme(liste, hedefTmdb, adaylarNorm, hedefYil, isTv);
    if (es) return es;
  }
  return null;
}

/** TMDB sezon bölüm sayılarını toplayarak (sezon, bolum) → mutlak bölüm numarası hesaplar. */
async function mutlakBolumHesapla(hedefTmdb, sezon, bolum) {
  if (!hedefTmdb || sezon <= 1) return null;
  const detay = await jsonIstek(
    `https://api.themoviedb.org/3/tv/${hedefTmdb}?api_key=${TMDB_ANAHTAR}`,
    { Accept: 'application/json', 'User-Agent': UA },
    7000
  );
  const sezonlar = Array.isArray(detay?.seasons) ? detay.seasons : [];
  let toplam = 0;
  for (const s of sezonlar) {
    const sn = Number(s?.season_number);
    const adet = Number(s?.episode_count || 0);
    if (sn >= 1 && sn < sezon && adet > 0) toplam += adet;
  }
  return toplam > 0 ? toplam + bolum : null;
}

async function bolumVideolariAl(kok, headers, titleId, isTv, sezon, bolum) {
  const url = isTv
    ? `${kok}/secure/titles/${titleId}?seasonNumber=${sezon}&episodeNumber=${bolum}`
    : `${kok}/secure/titles/${titleId}?titleId=${titleId}`;
  const j = await jsonIstek(url, headers, 10000);
  const tum = Array.isArray(j?.title?.videos) ? j.title.videos : [];
  if (!tum.length) return [];

  if (!isTv) {
    // Filmlerde fragman/teaser yerine tam video kayıtlarını al.
    const tamlar = tum.filter((v) => !v?.category || String(v.category).toLowerCase() === 'full');
    return tamlar.length ? tamlar : tum;
  }

  return tum.filter((v) => {
    const ep = Number(v?.episode_num ?? v?.episode_number ?? v?.episode ?? bolum);
    const sn = v?.season_num != null ? Number(v.season_num) : sezon;
    return ep === bolum && sn === sezon;
  });
}

function dilSiniflandir(video) {
  const ham = `${video?.extra || ''} ${video?.name || ''}`.toLowerCase();
  const yabanciDub = /\b(english|ingilizce|en|eng|de|fr|es|ru)\s*dub/i.test(ham) || /\bendub\b/i.test(ham);
  if (yabanciDub) {
    return {
      dilDurumu: 'yabanci',
      trSes: false,
      trAltyazi: false,
      diller: ['en'],
      etiket: 'Yabancı Dublaj',
    };
  }
  const trDub = /t[uü]rk[cç]e\s*dublaj|\bdublaj\b|\btr\s*dub\b|t[uü]rk[cç]e\s*ses/i.test(ham);
  if (trDub) {
    return {
      dilDurumu: 'dublaj',
      trSes: true,
      trAltyazi: false,
      diller: ['tr'],
      etiket: 'Türkçe Dublaj',
    };
  }
  return {
    dilDurumu: 'altyazi',
    trSes: false,
    trAltyazi: true,
    diller: ['altyazi'],
    etiket: 'Türkçe Altyazı',
  };
}

function altyazilariCoz(video) {
  const ham = Array.isArray(video?.captions) ? video.captions : [];
  return ham
    .filter((c) => c && (c.url || c.src))
    .map((c) => ({
      label: String(c.name || c.label || c.language || 'Altyazı'),
      src: String(c.url || c.src),
      lang: String(c.language || c.lang || 'tr').toLowerCase(),
    }));
}

async function tauVideoCoz(video) {
  const embedUrl = String(video?.url || '').trim();
  if (!embedUrl) return [];
  let origin = 'https://tau-video.xyz';
  try { origin = new URL(embedUrl).origin; } catch (_) {}
  const vidId = embedUrl.split('/').pop()?.split('?')[0];
  if (!vidId) return [];

  const j = await jsonIstek(
    `${origin}/api/video/${encodeURIComponent(vidId)}`,
    { 'User-Agent': UA, Referer: embedUrl, Accept: 'application/json, */*' },
    9000
  );
  const urls = Array.isArray(j?.urls) ? j.urls : [];
  if (!urls.length) return [];

  const dil = dilSiniflandir(video);
  const subtitles = altyazilariCoz(video);
  const sirali = [...urls].sort((a, b) => kaliteSayisi(b?.label) - kaliteSayisi(a?.label));
  const satirlar = [];

  for (const item of sirali) {
    const akis = String(item?.url || '').trim();
    if (!/^https?:\/\//i.test(akis)) continue;
    if (/\/embed\b|\.html?(\?|$)/i.test(akis)) continue;
    const hlsMi = /\.m3u8(\?|$)/i.test(akis);
    const mp4Mi = /\.mp4(\?|$)/i.test(akis);
    if (!hlsMi && !mp4Mi) continue;

    satirlar.push({
      url: akis,
      quality: kaliteEtiketi(item?.label),
      format: hlsMi ? 'm3u8' : 'mp4',
      isHls: hlsMi,
      dil,
      subtitles,
      headers: {
        Referer: `${origin}/`,
        Origin: origin,
        'User-Agent': UA,
      },
    });
  }
  return satirlar;
}

/** Yedek çözücü: Tau Video olmayan bölümlerde Sibnet doğrudan .mp4 çıkarır. */
async function sibnetCoz(video) {
  const embedUrl = String(video?.url || '').trim();
  if (!/sibnet\.ru/i.test(embedUrl)) return [];
  try {
    const yanit = await fetch(embedUrl, {
      headers: { 'User-Agent': UA, Referer: 'https://video.sibnet.ru/' },
      signal: zamanAsimi(7000),
    });
    if (!yanit || !yanit.ok) return [];
    const html = await yanit.text();
    const yol = html.match(/player\.src\(\s*\[\s*\{\s*src\s*:\s*["']([^"']+)["']/i)?.[1];
    if (!yol) return [];
    const akis = yol.startsWith('http') ? yol : `https://video.sibnet.ru${yol.startsWith('/') ? '' : '/'}${yol}`;
    const hlsMi = /\.m3u8(\?|$)/i.test(akis);
    return [{
      url: akis,
      quality: '720p',
      format: hlsMi ? 'm3u8' : 'mp4',
      isHls: hlsMi,
      dil: dilSiniflandir(video),
      subtitles: altyazilariCoz(video),
      headers: {
        Referer: embedUrl,
        'User-Agent': UA,
      },
    }];
  } catch (_) {
    return [];
  }
}

async function tmdbIngilizceBaslik(hedefTmdb, isTv) {
  if (!hedefTmdb) return '';
  const j = await jsonIstek(
    `https://api.themoviedb.org/3/${isTv ? 'tv' : 'movie'}/${hedefTmdb}?api_key=${TMDB_ANAHTAR}&language=en-US`,
    { Accept: 'application/json', 'User-Agent': UA },
    6000
  );
  return String(j?.name || j?.title || '').trim();
}

function sorgulariHazirla(hamBasliklar) {
  const latinVar = (s) => /[a-zA-Z]/.test(String(s || ''));
  const adaylar = [];
  for (const s of hamBasliklar) {
    const t = String(s || '').trim();
    if (t.length < 2) continue;
    adaylar.push(t);
    const kisa = t.split(/\s*[:–—]\s*/)[0].trim();
    if (kisa.length >= 2 && kisa !== t) adaylar.push(kisa);
  }
  const benzersiz = [...new Set(adaylar)];
  // Latin harfli başlıkları öne al (animecix.tv Japonca kanji/katakana ile eşleşmez).
  const latin = benzersiz.filter(latinVar);
  return (latin.length ? latin : benzersiz).slice(0, 4);
}

export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1) {
  const hamKimlik = String(kimlik || '').trim();
  if (!hamKimlik) return [];

  const t = String(tur || 'tv').toLowerCase().trim();
  const isTv = ['tv', 'series', 'anime', 'animeseries'].includes(t);
  const isMovie = ['movie', 'film', 'animemovie'].includes(t);
  if (!isTv && !isMovie) return [];

  const sNo = Math.max(1, parseInt(String(sezon || 1), 10) || 1);
  const bNo = Math.max(1, parseInt(String(bolum || 1), 10) || 1);
  const hedefTmdb = Number(hamKimlik.replace(/^tmdb:/i, '').replace(/\D+/g, '')) || 0;

  const bilgi = await tmdbBilgi(hamKimlik, isTv ? 'tv' : 'movie').catch(() => null);
  const hamBasliklar = bilgi ? adayBasliklar(bilgi) : [hamKimlik];
  const adaylarNorm = [...new Set(hamBasliklar.map(norm).filter((s) => s.length > 1))];

  const hedefYil = Number(bilgi?.yil || bilgi?.year || 0) || 0;
  const sorgular = sorgulariHazirla(hamBasliklar);

  const kok = kokAl();
  const headers = apiBasliklari(kok);

  let secilen = sorgular.length
    ? await yapimBul(kok, headers, sorgular, hedefTmdb, adaylarNorm, hedefYil, isTv)
    : null;

  // Türkçe başlık (ör. "Senin Adın" / "Ruhların Kaçışı") eşleşmezse TMDB en-US başlığıyla ara.
  if (!secilen?.id && hedefTmdb) {
    const enBaslik = await tmdbIngilizceBaslik(hedefTmdb, isTv);
    if (enBaslik && !sorgular.some((q) => norm(q) === norm(enBaslik))) {
      const enSorgular = sorgulariHazirla([enBaslik]);
      const genisNorm = [...new Set([...adaylarNorm, norm(enBaslik)].filter((s) => s.length > 1))];
      secilen = await yapimBul(kok, headers, enSorgular, hedefTmdb, genisNorm, hedefYil, isTv);
    }
  }
  if (!secilen?.id) return [];

  let videolar = await bolumVideolariAl(kok, headers, secilen.id, isTv, sNo, bNo);
  if (!videolar.length && isTv && sNo > 1 && hedefTmdb) {
    const mutlak = await mutlakBolumHesapla(hedefTmdb, sNo, bNo);
    if (mutlak) {
      videolar = await bolumVideolariAl(kok, headers, secilen.id, true, 1, mutlak);
    }
  }
  if (!videolar.length) return [];

  const tauAdaylari = videolar.filter(
    (v) => v?.url && (v.name === 'Tau Video' || /tau-video/i.test(String(v.url)))
  );

  let cozulmusGruplar = [];
  if (tauAdaylari.length) {
    cozulmusGruplar = await Promise.all(tauAdaylari.map((v) => tauVideoCoz(v)));
  }

  // Tau Video sonuç vermediyse Sibnet yedek çözücüsünü dene.
  if (!cozulmusGruplar.some((g) => g.length > 0)) {
    const sibnetAdaylari = videolar.filter(
      (v) => v?.url && (/sibnet/i.test(String(v.name || '')) || /sibnet\.ru/i.test(String(v.url)))
    );
    if (sibnetAdaylari.length) {
      cozulmusGruplar = await Promise.all(sibnetAdaylari.slice(0, 3).map((v) => sibnetCoz(v)));
    }
  }

  // Aynı dilde birden fazla kaynak (ör. farklı çeviri/encoder) varsa temiz kaynak numarası ver.
  const dilKaynakSayisi = new Map();
  for (const grup of cozulmusGruplar) {
    if (!grup.length) continue;
    const d = grup[0].dil.dilDurumu;
    dilKaynakSayisi.set(d, (dilKaynakSayisi.get(d) || 0) + 1);
  }

  const dilSirasi = new Map();
  const gorulen = new Set();
  const sonuc = [];

  for (const grup of cozulmusGruplar) {
    if (!grup.length) continue;
    const d = grup[0].dil.dilDurumu;
    const no = (dilSirasi.get(d) || 0) + 1;
    dilSirasi.set(d, no);
    const cokluKaynak = (dilKaynakSayisi.get(d) || 0) > 1;

    for (const s of grup) {
      if (gorulen.has(s.url)) continue;
      gorulen.add(s.url);
      const kaynakEtiket = cokluKaynak ? ` #${no}` : '';
      sonuc.push({
        name: AD,
        title: `${AD}${kaynakEtiket} ${s.quality} · ${s.dil.etiket}`,
        url: s.url,
        quality: s.quality,
        format: s.format,
        isHls: s.isHls,
        isDirectVideo: true,
        oncedenDogrulandi: true,
        dilDurumu: s.dil.dilDurumu,
        trSes: s.dil.trSes,
        trAltyazi: s.dil.trAltyazi,
        diller: s.dil.diller,
        ...(s.subtitles.length ? { subtitles: s.subtitles } : {}),
        headers: s.headers,
      });
    }
  }

  // Önce Dublaj → Altyazı → Yabancı; her grup içinde yüksek kalite önce.
  const dilOncelik = { dublaj: 0, altyazi: 1, orijinal: 2, yabanci: 3 };
  sonuc.sort((a, b) => {
    const da = dilOncelik[a.dilDurumu] ?? 9;
    const db = dilOncelik[b.dilDurumu] ?? 9;
    if (da !== db) return da - db;
    return kaliteSayisi(b.quality) - kaliteSayisi(a.quality);
  });

  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
