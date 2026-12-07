/* ==========================================================================
   CinePulse — "Sulfur" çekirdeği (birinci taraf, bağımlılıksız) — film + TV
   --------------------------------------------------------------------------
   0-iframe kuralı: yalnızca canlı doğrulanmış doğrudan akış (.m3u8 / .mp4)
   üretir; gömülü oynatıcı veya iframe URL'si ASLA döndürmez.

   Akış:
     • İçerik sorgusu: GET {kok}/api/movies/by-tmdb/{tmdbId}?type=movie
       veya ?season={S}&episode={E}&type=tv (yedek: /api/movies/search?q=...)
     • Oynatıcı yapılandırması: POST {kok}/api/playback/load-mixi/config
       → origin → playback sağlayıcı eşlemesi ve IP-bağlı origin listesi
     • Biletli kaynaklar için:
       1) GET {origin}/viewer-proof (Origin + Referer = {kok}) → proof
       2) POST {kok}/api/playback/{saglayici} → imzalı m3u8 + altyazılar
     • Canlı doğrulama: HLS (#EXTM3U) veya MP4 (Range 0-1023 + video Content-Type)
       yerinde doğrulanır; #EXT-X-MEDIA ses rayları ve altyazılar ayrıştırılır.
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
  m3u8eCevir,
  zamanAsimi,
  m3u8AudioSatiriTrMi,
} from '../ortakCekirdek.js';
import { alanYaniti } from '../alanlar.js';

const AD = 'Sulfur';
const VARSAYILAN_KOK = 'https://dizisol.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const CONFIG_TTL_MS = 5 * 60 * 1000;

const norm = (s) => sadeles(String(s || '')).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

let configOnbellek = { t: 0, kok: '', originMap: new Map(), ipOrigins: new Set() };

function kokAl() {
  try {
    const canli = alanYaniti().domains[AD];
    if (canli) return String(canli).replace(/\/+$/, '');
  } catch (_) {}
  return VARSAYILAN_KOK;
}

function tamAdres(url, kok) {
  const u = String(url || '').trim();
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) return u;
  if (u.startsWith('//')) return `https:${u}`;
  if (u.startsWith('/')) return `${kok}${u}`;
  return `${kok}/${u}`;
}

/* Playback yapılandırmasını çeker ve origin → sağlayıcı haritası kurar. */
async function playbackYapilandirmaAl(kok) {
  if (
    configOnbellek.kok === kok
    && configOnbellek.originMap.size > 0
    && Date.now() - configOnbellek.t < CONFIG_TTL_MS
  ) {
    return configOnbellek;
  }

  const originMap = new Map();
  const ipOrigins = new Set();

  try {
    const res = await fetch(`${kok}/api/playback/load-mixi/config`, {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        Accept: 'application/json, text/plain, */*',
        Origin: kok,
        Referer: `${kok}/`,
      },
      signal: zamanAsimi(8000),
    });
    if (res.ok) {
      const data = await res.json();
      for (const o of data?.origins || []) originMap.set(o, 'load-mixi');
      for (const o of data?.cortinaOrigins || []) originMap.set(o, 'cortina');
      const prov = data?.providers || {};
      for (const [saglayici, liste] of Object.entries(prov)) {
        if (!Array.isArray(liste)) continue;
        for (const o of liste) {
          if (!originMap.has(o)) originMap.set(o, saglayici);
        }
      }
      for (const o of data?.ipBindingOrigins || []) ipOrigins.add(o);
    }
  } catch (_) {}

  if (originMap.size > 0) {
    configOnbellek = { t: Date.now(), kok, originMap, ipOrigins };
  }
  return { kok, originMap, ipOrigins };
}

/* Kaynak sağlayıcı adını playback API adına çevirir. */
function playbackSaglayiciBul(playUrl, sourceProvider, originMap) {
  try {
    const origin = new URL(playUrl).origin;
    if (originMap.has(origin)) return originMap.get(origin);
    const host = new URL(playUrl).hostname.toLowerCase();
    if (host.startsWith('load-mixi.')) return 'load-mixi';
    if (host.startsWith('cortina.')) return 'cortina';
    if (host.startsWith('rapid.')) return 'rapidrame';
    if (host.startsWith('eksen.')) return 'filmekseni';
    if (host.startsWith('pal.')) return 'dizipal3008';
    if (host.startsWith('four.')) return 'dizilla';
    if (host.startsWith('dizi14.')) return 'canlidizi14';
    if (host.startsWith('videoplays.')) return 'videoplays';
    if (host.startsWith('closeload.')) return 'closeload';
    if (host.startsWith('ytb.')) return 'ytb';
    if (host.startsWith('vidara.')) return 'vidara';
    if (host.startsWith('dizisol-media-')) return 'tgmedia';
  } catch (_) {}

  const p = String(sourceProvider || '').toLowerCase();
  if (p === 'vidmixi' || p === 'dosyaload') return 'load-mixi';
  if (p === 'roketdizi') return 'dizilla';
  if ([
    'rapidrame', 'cortina', 'filmekseni', 'dizipal3008',
    'dizilla', 'canlidizi14', 'videoplays', 'closeload', 'ydx',
    'ytb', 'tgmedia', 'vidara',
  ].includes(p)) {
    return p;
  }
  return '';
}

/* Biletli playback uçlarından imzalı akış + altyazı URL'lerini alır. */
async function biletliCoz(kok, movieId, sourceId, playUrl, provider, ipOrigins) {
  let origin = '';
  try {
    origin = new URL(playUrl).origin;
  } catch (_) {
    return null;
  }

  let proof;
  if (ipOrigins.has(origin) || /\.workers\.dev$/i.test(origin)) {
    try {
      const pPath = provider === 'filmekseni' && origin === kok
        ? '/api/playback/filmekseni/viewer-proof'
        : '/viewer-proof';
      const pr = await fetch(`${origin}${pPath}`, {
        headers: {
          'User-Agent': UA,
          Accept: 'application/json',
          Origin: kok,
          Referer: `${kok}/`,
        },
        signal: zamanAsimi(6000),
      });
      if (pr.ok) {
        const pj = await pr.json().catch(() => null);
        if (typeof pj?.proof === 'string') proof = pj.proof;
      }
    } catch (_) {}
  }

  try {
    const pb = await fetch(`${kok}/api/playback/${provider}`, {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Origin: kok,
        Referer: `${kok}/`,
        'X-Playback-Intent': `${provider}-v1`,
      },
      body: JSON.stringify({
        movieId,
        sourceId,
        playUrl,
        ...(proof ? { networkProof: proof } : {}),
      }),
      signal: zamanAsimi(9000),
    });
    if (!pb.ok) return null;
    const data = await pb.json().catch(() => null);
    if (!data?.playUrl) return null;
    return {
      url: data.playUrl,
      subtitleTr: data.subtitleTr || null,
      subtitleEn: data.subtitleEn || null,
    };
  } catch (_) {
    return null;
  }
}

/* Verilen playlist URL'sinden ilk medya çalma listesini veya parça adresini çözer. */
function ilkAltAdres(plMetin, temelUrl) {
  const satirlar = String(plMetin || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  for (const s of satirlar) {
    if (!s.startsWith('#')) {
      try { return new URL(s, temelUrl).toString(); } catch (_) { return ''; }
    }
  }
  const mapEslesme = String(plMetin || '').match(/#EXT-X-MAP:[^\n]*URI="([^"]+)"/i);
  if (mapEslesme?.[1]) {
    try { return new URL(mapEslesme[1], temelUrl).toString(); } catch (_) { return ''; }
  }
  return '';
}

/* Canlı HLS (#EXTM3U + ilk alt liste + ilk segment) veya MP4 doğrulaması yapar. */
async function akisDogrula(url, istekBaslik) {
  const temizUrl = m3u8eCevir(url);
  if (!/^https?:\/\//i.test(temizUrl)) return null;

  if (/\.mp4(\?|#|$)/i.test(temizUrl)) {
    try {
      const r = await fetch(temizUrl, {
        headers: { ...istekBaslik, Range: 'bytes=0-1023' },
        signal: zamanAsimi(8000),
      });
      if (!r.ok && r.status !== 206) return null;
      const ct = String(r.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html') || ct.includes('application/json') || ct.includes('text/plain')) return null;
      return { url: temizUrl, format: 'mp4', kalite: '1080p', pl: '' };
    } catch (_) {
      return null;
    }
  }

  const pl = await metinAl(temizUrl, { ms: 8000, basliklar: istekBaslik });
  if (!/#EXTM3U/.test(String(pl).slice(0, 300))) return null;

  // Master playlist ise ilk medya listesini de çözüp ilk segmenti doğrula
  let medyaUrl = temizUrl;
  let medyaPl = pl;
  if (/#EXT-X-STREAM-INF/i.test(pl)) {
    const alt = ilkAltAdres(pl, temizUrl);
    if (!alt) return null;
    const altMetin = await metinAl(alt, { ms: 7000, basliklar: istekBaslik });
    if (!/#EXTM3U/.test(String(altMetin).slice(0, 300))) return null;
    medyaUrl = alt;
    medyaPl = altMetin;
  }

  const ilkParca = ilkAltAdres(medyaPl, medyaUrl);
  if (!ilkParca) return null;
  let basliksiz = false;
  try {
    let r = await fetch(ilkParca, {
      headers: { ...istekBaslik, Range: 'bytes=0-1023' },
      signal: zamanAsimi(7000),
    });
    if (r.status === 403) {
      let farkliKok = false;
      try { farkliKok = new URL(ilkParca).origin !== new URL(medyaUrl).origin; } catch (_) {}
      if (farkliKok) {
        basliksiz = true;
        r = await fetch(ilkParca, {
          headers: { 'User-Agent': UA, Accept: '*/*', Range: 'bytes=0-1023' },
          signal: zamanAsimi(7000),
        });
      }
    }
    if (!r.ok && r.status !== 206) return null;
    const ct = String(r.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') || ct.includes('application/json')) return null;
    const buf = new Uint8Array(await r.arrayBuffer());
    if (buf.length < 16) return null;
    const onEk = new TextDecoder('utf-8', { fatal: false }).decode(buf.slice(0, 32)).trim().toLowerCase();
    if (onEk.startsWith('<!doc') || onEk.startsWith('<html') || onEk.startsWith('{')) return null;
  } catch (_) {
    return null;
  }

  return {
    url: temizUrl,
    format: 'm3u8',
    kalite: kaliteEtiket(pl) || '1080p',
    pl,
    basliksiz,
  };
}

/* #EXT-X-MEDIA ses rayları + harici altyazılardan dil/altyazı alanlarını kurar. */
function dilVeAltyaziKur(pl, subTr, subEn, kok, hint = '') {
  const subtitles = [];
  const subEkle = (rawUrl, lang, label) => {
    const url = tamAdres(rawUrl, kok);
    if (!/^https?:\/\//i.test(url)) return;
    subtitles.push({
      id: `sub_${lang}_${subtitles.length}`,
      label,
      lang,
      language: lang,
      title: label,
      name: label,
      url,
      src: url,
    });
  };
  if (subTr) subEkle(subTr, 'tr', 'Türkçe Altyazı');
  if (subEn) subEkle(subEn, 'en', 'İngilizce Altyazı');

  const sesler = String(pl || '').match(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi) || [];
  const diller = [];
  for (const s of sesler) {
    const ad = (s.match(/NAME="([^"]+)"/i) || [])[1] || (s.match(/LANGUAGE="([^"]+)"/i) || [])[1];
    if (ad && !diller.includes(ad)) diller.push(ad);
  }

  const trSesM3u8 = sesler.some(
    m3u8AudioSatiriTrMi,
  );
  const trSesHint = /tr-dub|dublaj/i.test(String(hint || ''));
  const trSes = trSesM3u8 || trSesHint;
  const trAltyazi = subtitles.some((s) => s.lang === 'tr') || /tr-sub|altyaz/i.test(String(hint || ''));
  const ciftSes = sesler.length > 1;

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

  return { trSes, trAltyazi, dilDurumu, diller, dilEtiketi, subtitles };
}

/* TMDB kimliği ile bulunamazsa arama API'sinden en iyi tmdbId eşleşmesini bulur. */
async function aramaIleTmdbBul(adaylar, tip, hedefYil, kok) {
  const normAdaylar = [...new Set(adaylar.map(norm).filter((t) => t.length >= 2))];
  let enIyi = null;
  let enYuksek = 0;

  for (const soru of adaylar.slice(0, 3)) {
    const liste = await jsonAl(`${kok}/api/movies/search?q=${encodeURIComponent(soru)}`, {
      ref: `${kok}/`,
      ms: 6000,
      basliklar: { 'User-Agent': UA },
    });
    if (!Array.isArray(liste)) continue;

    for (const k of liste) {
      if (String(k?.type || '').toLowerCase() !== tip) continue;
      if (hedefYil && k?.year && Math.abs(Number(k.year) - hedefYil) > 2) continue;
      const basliklar = [k?.title, k?.titleTr].filter(Boolean);
      let puan = 0;
      for (const b of basliklar) {
        const sp = slugPuani(b, adaylar);
        const tam = normAdaylar.includes(norm(b));
        puan = Math.max(puan, tam ? 10 : sp === 3 ? 9 : sp === 2 ? 6 : sp === 1 ? 3 : 0);
      }
      if (puan === 0) continue;
      if (hedefYil && k?.year && yilUyar(k.year, hedefYil)) puan += 2;
      if (puan > enYuksek) {
        enYuksek = puan;
        enIyi = k.tmdbId;
      }
    }
    if (enYuksek >= 9) break;
  }

  return enYuksek >= 4 ? enIyi : null;
}

/* Bir kaynak kaydını canlı doğrulanmış doğrudan akışa çözer. */
async function kaynakCoz(kaynak, movieId, kok, cfg) {
  const hamUrl = String(kaynak?.m3u8Url || '').trim();
  if (!hamUrl) return null;

  let hedefUrller = [];
  let subTr = kaynak.subtitleTr || null;
  let subEn = kaynak.subtitleEn || null;
  let hint = '';
  let proxyGerekmez = false;
  let headers = {
    Referer: `${kok}/`,
    Origin: kok,
    'User-Agent': UA,
    Accept: '*/*',
  };

  // Özel protokol: diziyou::<epId>::<diller>
  const dyM = hamUrl.match(/^diziyou::(\d+)(?:::([^\s]+))?/i);
  if (dyM) {
    const epId = dyM[1];
    hint = dyM[2] || '';
    // dystream.com Referer: dizisol.com görünce 403 döndürür; CORS ACAO:* açık
    proxyGerekmez = true;
    headers = { 'User-Agent': UA, Accept: '*/*' };
    if (/tr-dub/i.test(hint)) {
      hedefUrller.push(`https://storage.diziyou.love/episodes/${epId}_tr/play.m3u8`);
    }
    hedefUrller.push(`https://storage.diziyou.love/episodes/${epId}/play.m3u8`);
  } else if (hamUrl.startsWith('/') || /^https?:\/\//i.test(hamUrl)) {
    const mutlak = tamAdres(hamUrl, kok);
    const pbSaglayici = playbackSaglayiciBul(mutlak, kaynak.provider, cfg.originMap);

    if (pbSaglayici) {
      const bilet = await biletliCoz(kok, movieId, kaynak.id, mutlak, pbSaglayici, cfg.ipOrigins);
      if (!bilet?.url) return null;
      const cozulmus = tamAdres(bilet.url, kok);
      if (/\/(embed|iframe)(\/|\?|$)/i.test(cozulmus)) return null;
      hedefUrller.push(cozulmus);
      if (bilet.subtitleTr) subTr = bilet.subtitleTr;
      if (bilet.subtitleEn) subEn = bilet.subtitleEn;
    } else {
      // 0-iframe kuralı: biletli sağlayıcı yoksa gömülü oynatıcı/proxy sayfalarını asla doğrudan akış sayma
      if (/\/(play|embed|iframe)(\/|\?|$)/i.test(mutlak) || /\/api\/proxy\//i.test(mutlak)) return null;
      hedefUrller.push(mutlak);
    }
  } else {
    return null;
  }

  for (const adayUrl of hedefUrller) {
    const dogrulanan = await akisDogrula(adayUrl, headers);
    if (!dogrulanan) continue;
    const meta = dilVeAltyaziKur(dogrulanan.pl, subTr, subEn, kok, hint);
    const sonBasliklar = dogrulanan.basliksiz
      ? { 'User-Agent': UA, Accept: '*/*' }
      : headers;
    return {
      url: dogrulanan.url,
      format: dogrulanan.format,
      kalite: dogrulanan.kalite,
      headers: sonBasliklar,
      proxyGerekmez,
      ...meta,
    };
  }
  return null;
}

export async function getStreams(kimlik, tur = 'movie', sezon = 1, bolum = 1) {
  const tip = String(tur || '').toLowerCase() === 'tv' ? 'tv' : 'movie';
  const kok = kokAl();
  const sNo = +sezon || 1;
  const bNo = +bolum || 1;

  const bilgi = await tmdbBilgi(kimlik, tip);
  let tmdbId = bilgi?.tmdbId || (/^\d+$/.test(String(kimlik || '').trim()) ? Number(kimlik) : null);

  if (!tmdbId && bilgi) {
    tmdbId = await aramaIleTmdbBul(adayBasliklar(bilgi), tip, bilgi.yil || null, kok);
  }
  if (!tmdbId && typeof kimlik === 'string' && !/^tt\d+$/i.test(kimlik.trim())) {
    tmdbId = await aramaIleTmdbBul([kimlik.trim()], tip, null, kok);
  }
  if (!tmdbId) return [];

  const endpoint = tip === 'tv'
    ? `${kok}/api/movies/by-tmdb/${tmdbId}?season=${sNo}&episode=${bNo}&type=tv`
    : `${kok}/api/movies/by-tmdb/${tmdbId}?type=movie`;

  let veri = await jsonAl(endpoint, { ref: `${kok}/`, ms: 7000, basliklar: { 'User-Agent': UA } });
  if (!veri?.id && bilgi) {
    const bulunanId = await aramaIleTmdbBul(adayBasliklar(bilgi), tip, bilgi.yil || null, kok);
    if (bulunanId && bulunanId !== tmdbId) {
      const yedekEp = tip === 'tv'
        ? `${kok}/api/movies/by-tmdb/${bulunanId}?season=${sNo}&episode=${bNo}&type=tv`
        : `${kok}/api/movies/by-tmdb/${bulunanId}?type=movie`;
      veri = await jsonAl(yedekEp, { ref: `${kok}/`, ms: 7000, basliklar: { 'User-Agent': UA } });
    }
  }
  if (!veri?.id) return [];

  const cfg = await playbackYapilandirmaAl(kok);

  const adayKaynaklar = [];
  const gorulenHam = new Set();
  const adayEkle = (k) => {
    const ham = String(k?.m3u8Url || '').trim();
    if (!ham || gorulenHam.has(ham)) return;
    // Özel protokollerden yalnız diziyou:: desteklenir; gömülü oynatıcı/proxy sayfaları elenir
    if (!/^diziyou::\d+/i.test(ham) && !ham.startsWith('/') && !/^https?:\/\//i.test(ham)) return;
    const mutlak = ham.startsWith('diziyou::') ? ham : tamAdres(ham, kok);
    if (!ham.startsWith('diziyou::')) {
      const pb = playbackSaglayiciBul(mutlak, k?.provider, cfg.originMap);
      if (!pb && (/\/(play|embed|iframe)(\/|\?|$)/i.test(mutlak) || /\/api\/proxy\//i.test(mutlak))) return;
    }
    gorulenHam.add(ham);
    adayKaynaklar.push(k);
  };
  if (veri.m3u8Url) {
    adayEkle({
      id: 0,
      provider: 'main',
      priority: 0,
      m3u8Url: veri.m3u8Url,
      subtitleTr: veri.subtitleTr || null,
      subtitleEn: veri.subtitleEn || null,
    });
  }
  if (Array.isArray(veri.sources)) {
    const ekstralar = veri.sources
      .filter((s) => s && s.isActive !== false && s.m3u8Url)
      .sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99));
    for (const k of ekstralar) adayEkle(k);
  }
  if (!adayKaynaklar.length) return [];

  const cozumler = await Promise.all(
    adayKaynaklar.slice(0, 8).map((k) => kaynakCoz(k, veri.id, kok, cfg).catch(() => null)),
  );

  const sonuc = [];
  const gorulen = new Set();
  const dedupAnahtar = (u) => {
    try {
      const parsed = new URL(u);
      const id = parsed.searchParams.get('id') || parsed.searchParams.get('hash');
      if (id) return `${parsed.origin}${parsed.pathname}?k=${id}`;
      parsed.searchParams.delete('sid');
      parsed.searchParams.delete('until');
      parsed.searchParams.delete('asig');
      parsed.searchParams.delete('ticket');
      return parsed.toString();
    } catch (_) {
      return String(u || '').replace(/([?&])(sid|until|asig|ticket)=[^&]+&?/g, '$1').replace(/[?&]$/, '');
    }
  };

  for (const c of cozumler) {
    if (!c?.url) continue;
    const dk = dedupAnahtar(c.url);
    if (gorulen.has(dk)) continue;
    gorulen.add(dk);
    sonuc.push({
      name: AD,
      title: `${AD} Sunucu ${sonuc.length + 1} · ${c.kalite} · ${c.dilEtiketi}`,
      url: c.url,
      quality: c.kalite || '1080p',
      format: c.format,
      isHls: c.format === 'm3u8',
      isDirectVideo: true,
      oncedenDogrulandi: true,
      diller: c.diller,
      trSes: c.trSes,
      trAltyazi: c.trAltyazi,
      dilDurumu: c.dilDurumu,
      headers: c.headers,
      ...(c.proxyGerekmez ? { proxyGerekmez: true } : {}),
      ...(c.subtitles.length ? { subtitles: c.subtitles } : {}),
    });
    if (sonuc.length >= 6) break;
  }

  return sonuc;
}

if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;
