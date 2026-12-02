#!/usr/bin/env node
/**
 * CinePulse Sağlayıcı Nöbetçisi — 23 element çekirdeği + global altyazı sağlığı.
 * Amaç: Site şeması değiştiğinde, domain düştüğünde, CF Access/WAF engeli
 * çıktığında veya altyazı servisi kırıldığında GitHub Actions / CLI üzerinden
 * erken uyarı üretmek.
 *
 * Kullanım:
 *   node tools/saglayici-nobetci.mjs [--only=Magnesium,Nickel] [--json-out=health.json] [--md-out=health.md] [--strict]
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { KAYIT } from '../src/providers/kayit.js';
import { ALANLAR } from '../src/providers/alanlar.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KOK = path.resolve(__dirname, '..');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';

const VARSAYILAN_TESTLER = {
  Lithium: [{ tur: 'tv', kimlik: '1396', s: 1, b: 1, etiket: 'Breaking Bad S1E1' }],
  Boron: [{ tur: 'movie', kimlik: '550', s: 1, b: 1, etiket: 'Fight Club' }],
  Nitrogen: [{ tur: 'tv', kimlik: '1396', s: 1, b: 1, etiket: 'Breaking Bad S1E1' }],
  Oxygen: [{ tur: 'tv', kimlik: '13916', s: 1, b: 1, etiket: 'Death Note S1E1' }],
  Fluorine: [{ tur: 'tv', kimlik: 'Aşk', s: 1, b: 1, etiket: 'Kısa Drama Arama (Aşk)' }],
  Neon: [{ tur: 'movie', kimlik: '550', s: 1, b: 1, etiket: 'Fight Club' }],
  Sodium: [{ tur: 'tv', kimlik: '1396', s: 1, b: 1, etiket: 'Breaking Bad S1E1' }],
  Magnesium: [
    { tur: 'tv', kimlik: '245914', s: 1, b: 1, etiket: 'Bahar S1E1' },
    { tur: 'tv', kimlik: '95603', s: 1, b: 165, etiket: 'Kuruluş Osman S1E165' },
  ],
  Aluminum: [{ tur: 'tv', kimlik: '1396', s: 1, b: 1, etiket: 'Breaking Bad S1E1' }],
  Silicon: [{ tur: 'movie', kimlik: '550', s: 1, b: 1, etiket: 'Fight Club' }],
  Sulfur: [{ tur: 'movie', kimlik: '550', s: 1, b: 1, etiket: 'Fight Club' }],
  Argon: [{ tur: 'movie', kimlik: '550', s: 1, b: 1, etiket: 'Fight Club' }],
  Potassium: [{ tur: 'movie', kimlik: '550', s: 1, b: 1, etiket: 'Fight Club' }],
  Calcium: [{ tur: 'movie', kimlik: '550', s: 1, b: 1, etiket: 'Fight Club' }],
  Scandium: [{ tur: 'tv', kimlik: '1396', s: 1, b: 1, etiket: 'Breaking Bad S1E1' }],
  Titanium: [{ tur: 'movie', kimlik: '550', s: 1, b: 1, etiket: 'Fight Club' }],
  Chromium: [{ tur: 'movie', kimlik: '550', s: 1, b: 1, etiket: 'Fight Club' }],
  Manganese: [{ tur: 'movie', kimlik: '550', s: 1, b: 1, etiket: 'Fight Club' }],
  Iron: [{ tur: 'movie', kimlik: '550', s: 1, b: 1, etiket: 'Fight Club' }],
  Cobalt: [{ tur: 'tv', kimlik: '15260', s: 1, b: 1, etiket: 'Adventure Time S1E1' }],
  Nickel: [{ tur: 'tv', kimlik: '1429', s: 1, b: 1, etiket: 'Attack on Titan S1E1' }],
  Copper: [{ tur: 'tv', kimlik: '1396', s: 1, b: 1, etiket: 'Breaking Bad S1E1' }],
  Zinc: [{ tur: 'tv', kimlik: '1396', s: 1, b: 1, etiket: 'Breaking Bad S1E1' }],
};

/**
 * Sağlayıcı yoklama sonucunu kesin durum koduna indirger (saf, test edilebilir).
 * @param {object} girdi
 * @returns {'OK'|'DEGRADED_SUBTITLE'|'CF_CHALLENGE'|'CF_ACCESS'|'DOMAIN_DEAD'|'UPSTREAM_403'|'SCHEMA_DRIFT'}
 */
export function durumSiniflandir({
  kokDurum = 0,
  akisAdeti = 0,
  kokEngelTipi = '',
  ustAkis403 = false,
  ustCfEngel = false,
  altyaziHata = false,
} = {}) {
  if (kokEngelTipi === 'CF_ACCESS') return 'CF_ACCESS';
  if (kokEngelTipi === 'CF_CHALLENGE') return 'CF_CHALLENGE';
  if (akisAdeti > 0) {
    return altyaziHata ? 'DEGRADED_SUBTITLE' : 'OK';
  }
  if (kokDurum === 403 || kokDurum === 503) {
    return kokEngelTipi === 'UPSTREAM_403' ? 'UPSTREAM_403' : 'CF_CHALLENGE';
  }
  if (kokDurum === 0 || kokDurum >= 500 || kokDurum === 404 || kokEngelTipi === 'EMPTY_BODY') {
    return 'DOMAIN_DEAD';
  }
  if (ustCfEngel) return 'CF_CHALLENGE';
  if (ustAkis403) return 'UPSTREAM_403';
  if (kokDurum >= 200 && kokDurum < 400) return 'SCHEMA_DRIFT';
  return 'DOMAIN_DEAD';
}

function engelTuruTespit(status, headers, bodyText, finalUrl) {
  const urlStr = String(finalUrl || '');
  const lowBody = String(bodyText || '').slice(0, 6000).toLowerCase();
  if (/cloudflareaccess\.com/i.test(urlStr) || /cloudflareaccess\.com/i.test(lowBody)) {
    return 'CF_ACCESS';
  }
  const cfMit = String(headers?.get?.('cf-mitigated') || '').toLowerCase();
  if (
    cfMit.includes('challenge')
    || lowBody.includes('just a moment')
    || lowBody.includes('challenge-platform')
    || lowBody.includes('cf-chl')
    || lowBody.includes('verifying you are human')
  ) {
    return 'CF_CHALLENGE';
  }
  if (status >= 200 && status < 400 && !String(bodyText || '').trim().length) {
    return 'EMPTY_BODY';
  }
  if (status === 403) return 'UPSTREAM_403';
  return '';
}

export function argOku(argv) {
  const out = { only: null, jsonOut: '', mdOut: '', strict: false, writeDomains: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--only=')) {
      const list = a.slice(7).split(',').map((x) => x.trim()).filter(Boolean);
      if (list.length) out.only = new Set(list.map((x) => x.toLowerCase()));
    } else if (a.startsWith('--json-out=')) {
      out.jsonOut = a.slice('--json-out='.length).trim();
    } else if (a.startsWith('--md-out=')) {
      out.mdOut = a.slice('--md-out='.length).trim();
    } else if (a.startsWith('--write-domains=')) {
      out.writeDomains = a.slice('--write-domains='.length).trim();
    } else if (a === '--write-domains' && argv[i + 1]) {
      out.writeDomains = String(argv[++i]).trim();
    } else if (a === '--strict') {
      out.strict = true;
    }
  }
  return out;
}

function originCikar(url) {
  try {
    const u = new URL(String(url || '').trim());
    return (u.protocol === 'http:' || u.protocol === 'https:') ? u.origin : '';
  } catch (_) {
    return '';
  }
}

/**
 * Canlı taramada sağlıklı bir redirect ile origin'i değişen sağlayıcıları
 * alanlar.json şemasına işler. Değişiklik yoksa mevcut veriyi olduğu gibi
 * döndürür (updatedAt bile değiştirilmez → gereksiz git commit oluşmaz).
 */
export function alanlarJsonGuncelle(mevcutVeri, sonuclar) {
  const temel = (mevcutVeri && typeof mevcutVeri === 'object') ? mevcutVeri : {};
  const eskiDomains = (temel.domains && typeof temel.domains === 'object') ? temel.domains : {};
  const yeniDomains = {};
  for (const [k, v] of Object.entries(eskiDomains)) {
    yeniDomains[k] = {
      primary: v?.primary || '',
      mirrors: Array.isArray(v?.mirrors) ? [...v.mirrors] : [],
    };
  }

  const degisenler = [];
  for (const s of (sonuclar || [])) {
    if (!s || !s.id) continue;
    if (s.durum !== 'OK' && s.durum !== 'DEGRADED_SUBTITLE') continue;
    if (typeof s.kokDurum !== 'number' || s.kokDurum < 200 || s.kokDurum >= 400) continue;
    if (s.kokEngelTipi) continue;

    const eskiOrigin = originCikar(s.alanAdi);
    const yeniOrigin = originCikar(s.sonUrl);
    if (!eskiOrigin || !yeniOrigin || eskiOrigin === yeniOrigin) continue;

    const mevcutKayit = yeniDomains[s.id] || { primary: eskiOrigin, mirrors: [] };
    const aynalar = [...new Set([eskiOrigin, ...(mevcutKayit.mirrors || [])])]
      .filter((u) => originCikar(u) && originCikar(u) !== yeniOrigin);
    yeniDomains[s.id] = { primary: yeniOrigin, mirrors: aynalar };
    degisenler.push({ id: s.id, eski: eskiOrigin, yeni: yeniOrigin });
  }

  if (degisenler.length === 0) {
    return { degisti: false, degisenler: [], veri: mevcutVeri };
  }

  return {
    degisti: true,
    degisenler,
    veri: {
      updatedAt: new Date().toISOString(),
      domains: yeniDomains,
    },
  };
}

const KOK_YOL_HARITASI = {
  Zinc: '/api/attest/nonce',
};

async function kokKontrol(url, fetchFn, id = '') {
  if (!url) return { kokDurum: 0, gecikmeMs: 0, sonUrl: '', engelTipi: 'EMPTY_BODY', hata: 'Alan adresi yok' };
  const hedef = KOK_YOL_HARITASI[id] ? `${url.replace(/\/+$/, '')}${KOK_YOL_HARITASI[id]}` : url;
  const t0 = Date.now();
  for (let deneme = 0; deneme < 3; deneme++) {
    try {
      const res = await fetchFn(hedef, {
        headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,application/json,*/*' },
        redirect: 'follow',
        signal: AbortSignal.timeout(9000),
      });
      const text = await res.text().catch(() => '');
      const engelTipi = engelTuruTespit(res.status, res.headers, text, res.url || hedef);
      return {
        kokDurum: res.status,
        gecikmeMs: Date.now() - t0,
        sonUrl: res.url || hedef,
        engelTipi,
        bayt: text.length,
        hata: '',
      };
    } catch (e) {
      if (deneme < 2) {
        await new Promise((r) => setTimeout(r, 250 * (deneme + 1)));
        continue;
      }
      return {
        kokDurum: 0,
        gecikmeMs: Date.now() - t0,
        sonUrl: hedef,
        engelTipi: '',
        bayt: 0,
        hata: String(e?.cause?.code || e?.message || 'network-error'),
      };
    }
  }
}

async function altyaziUrlDogrula(sub, akisHeaders, fetchFn) {
  const subUrl = sub?.src || sub?.url || sub?.file || '';
  if (!/^https?:\/\//i.test(subUrl)) return { ok: false, detay: 'Geçersiz altyazı adresi' };
  try {
    const headers = { 'User-Agent': UA, ...(akisHeaders || {}), ...(sub?.headers || {}) };
    if (!headers.Referer && !headers.referer) {
      try { headers.Referer = new URL(subUrl).origin + '/'; } catch (_) {}
    }
    const res = await fetchFn(subUrl, {
      headers,
      redirect: 'follow',
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return { ok: false, detay: `HTTP ${res.status}` };
    const text = await res.text().catch(() => '');
    const gecerli = /WEBVTT|\d{1,2}:\d{2}:\d{2}[,.]\d{2,3}|\{\d+\}\{\d+\}/i.test(text.slice(0, 4000));
    if (!gecerli) return { ok: false, detay: 'Geçersiz VTT/SRT içeriği' };
    return { ok: true, detay: `HTTP ${res.status} (${text.length} B)` };
  } catch (e) {
    return { ok: false, detay: String(e?.message || 'altyazı ağ hatası') };
  }
}

async function globalAltyaziKontrol(fetchFn) {
  const sonuclar = [];
  const uclar = [
    {
      ad: 'OpenSubtitles v3 (Stremio)',
      url: 'https://opensubtitles-v3.strem.io/subtitles/movie/tt0137523.json',
      headers: { 'User-Agent': UA, Accept: 'application/json' },
      gecerliMi: (j) => Array.isArray(j?.subtitles) && j.subtitles.length > 0,
    },
    {
      ad: 'OpenSubtitles REST',
      url: 'https://rest.opensubtitles.org/search/imdbid-0137523/sublanguageid-tur',
      headers: { 'User-Agent': 'CinePulseStudio v2.5 (https://cinepulse.app)', Accept: 'application/json' },
      gecerliMi: (j) => Array.isArray(j) && j.length > 0,
    },
  ];
  for (const uc of uclar) {
    const t0 = Date.now();
    try {
      const r = await fetchFn(uc.url, { headers: uc.headers, signal: AbortSignal.timeout(7000) });
      const raw = await r.text();
      let ok = false;
      if (r.ok && /^\s*[\[{]/.test(raw)) {
        try { ok = uc.gecerliMi(JSON.parse(raw)); } catch (_) {}
      }
      sonuclar.push({ ad: uc.ad, ok, status: r.status, ms: Date.now() - t0 });
    } catch (e) {
      sonuclar.push({ ad: uc.ad, ok: false, status: 0, ms: Date.now() - t0, hata: String(e?.message || 'hata') });
    }
  }
  return sonuclar;
}

async function aynaOnerileriGetir(fetchFn) {
  const oneri = new Map();
  try {
    const r = await fetchFn('https://raw.githubusercontent.com/patr0nq/veriler/main/siteurl.txt', {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(6000),
    });
    if (r.ok) {
      const txt = await r.text();
      for (const line of txt.split('\n')) {
        const i = line.indexOf(':');
        if (i < 1) continue;
        const k = line.slice(0, i).trim().toLowerCase();
        const v = line.slice(i + 1).trim().replace(/\/+$/, '');
        if (/^https?:\/\//i.test(v)) oneri.set(k, v);
      }
    }
  } catch (_) {}
  return oneri;
}

const SITE_ANAHTAR = {
  Lithium: 'sezonlukdizi', Boron: 'fullhdfilmizlesene', Nitrogen: 'dizibal',
  Oxygen: 'animecix', Neon: 'dizifilmizle', Sodium: 'dizipod',
  Magnesium: 'tvdiziler', Aluminum: 'dizibox', Silicon: 'hdfilmizle',
  Sulfur: 'dizisol', Argon: 'liderfilmizle', Potassium: 'setfilmizle',
  Calcium: 'webteizle', Scandium: 'diziyou', Titanium: 'hdfilmcehennemi2',
  Chromium: 'fullhdfilm', Manganese: 'kultfilmler', Iron: 'filmekseni',
  Cobalt: 'cizgimax', Nickel: 'anizume', Copper: 'dizibak', Zinc: 'rectv',
};

function markdownOlustur(rapor) {
  const { tarih, ozet, sonuclar, altyaziServisleri } = rapor;
  const satir = [];
  satir.push(`# CinePulse Sağlayıcı Nöbetçi Raporu`);
  satir.push('');
  satir.push(`- **Tarih:** ${tarih}`);
  satir.push(`- **Özet:** ${ozet.ok}/${ozet.toplam} sağlıklı · ${ozet.uyariAdeti} uyarı/değişim · ${ozet.cfRunnerAdeti} CF/WAF runner engeli`);
  satir.push('');
  satir.push('## Küresel Altyazı Servisleri');
  satir.push('');
  satir.push('| Servis | Durum | HTTP | Gecikme |');
  satir.push('|---|---|---:|---:|');
  for (const a of altyaziServisleri) {
    satir.push(`| ${a.ad} | ${a.ok ? 'OK' : 'HATA'} | ${a.status || a.hata || '-'} | ${a.ms} ms |`);
  }
  satir.push('');

  const acil = sonuclar.filter((s) => ['SCHEMA_DRIFT', 'DOMAIN_DEAD', 'UPSTREAM_403', 'CF_ACCESS', 'DEGRADED_SUBTITLE'].includes(s.durum));
  const cfBlok = sonuclar.filter((s) => s.durum === 'CF_CHALLENGE');

  if (acil.length) {
    satir.push('## Kod / Şema / Site Değişikliği Uyarıları (Müdahale Gerekli)');
    satir.push('');
    for (const s of acil) {
      const ayna = s.aynaOnerisi && s.aynaOnerisi !== s.alanAdi ? ` · Önerilen ayna: \`${s.aynaOnerisi}\`` : '';
      satir.push(`- **${s.id}** (\`${s.dosya}\`, \`${s.alanAdi}\`): **${s.durum}** — kök HTTP ${s.kokDurum}, ${s.akisAdeti} akış (${s.sureMs} ms)${s.detay ? ` — ${s.detay}` : ''}${ayna}`);
    }
    satir.push('');
  }

  if (cfBlok.length) {
    satir.push('## Cloudflare Challenge / Bot Engeli (Runner/IP Duyarlı)');
    satir.push('');
    for (const s of cfBlok) {
      satir.push(`- **${s.id}** (\`${s.alanAdi}\`): **CF_CHALLENGE** (HTTP ${s.kokDurum}, ${s.sureMs} ms)${s.detay ? ` — ${s.detay}` : ''}`);
    }
    satir.push('');
  }

  satir.push('## 23 Sağlayıcı Tam Tablo');
  satir.push('');
  satir.push('| # | Element | Alan Adı | Durum | Kök HTTP | Akış | Altyazı | Süre (ms) | Detay |');
  satir.push('|---:|---|---|---|---:|---:|---|---:|---|');
  sonuclar.forEach((s, idx) => {
    satir.push(`| ${idx + 1} | **${s.id}** | \`${s.alanAdi}\` | \`${s.durum}\` | ${s.kokDurum || 0} | ${s.akisAdeti} | ${s.altyaziDurum} | ${s.sureMs} | ${String(s.detay || '-').replace(/\|/g, '/')} |`);
  });
  return satir.join('\n') + '\n';
}

async function calistir() {
  const args = argOku(process.argv.slice(2));
  const ROTALAR = JSON.parse(readFileSync(path.join(KOK, 'android/app/src/main/assets/native-routes.json'), 'utf8'));
  const gercekFetch = globalThis.fetch.bind(globalThis);
  const als = new AsyncLocalStorage();

  /* Çekirdekleri çalıştıran yerel-köprü benzeri fetch sarmalayıcı + hata izleyici. */
  globalThis.fetch = async (adres, secenekler = {}) => {
    const iz = als.getStore();
    let hedef = String(adres);
    const basliklar = { 'User-Agent': UA, ...(secenekler.headers || {}) };
    const es = hedef.match(/^\/api\/([a-zA-Z0-9_-]+)(\/[^?]*)?(\?.*)?$/);
    if (es && es[1] !== 'proxy' && ROTALAR[es[1]]) {
      const konf = ROTALAR[es[1]];
      const adaylar = [konf.base, ...(Array.isArray(konf.mirrors) ? konf.mirrors : [])]
        .filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u));
      if (konf.referer) basliklar.Referer = konf.referer;
      Object.assign(basliklar, konf.headers || {});
      for (let i = 0; i < adaylar.length; i++) {
        const denemeHedef = adaylar[i] + (es[2] || '') + (es[3] || '');
        try {
          const deneme = await gercekFetch(denemeHedef, { ...secenekler, headers: basliklar, redirect: 'follow' });
          if (deneme.status < 500 || i === adaylar.length - 1) {
            if (iz && (deneme.status === 403 || deneme.status === 503)) {
              const txt = await deneme.clone().text().catch(() => '');
              if (engelTuruTespit(deneme.status, deneme.headers, txt, deneme.url) === 'CF_CHALLENGE') iz.ustCfEngel = true;
              else if (deneme.status === 403) iz.ustAkis403 = true;
            }
            return deneme;
          }
        } catch (e) {
          if (i === adaylar.length - 1) throw e;
        }
      }
      hedef = (adaylar[0] || konf.base) + (es[2] || '') + (es[3] || '');
    }
    const yanit = await gercekFetch(hedef, { ...secenekler, headers: basliklar, redirect: 'follow' });
    if (iz && (yanit.status === 403 || yanit.status === 503)) {
      const txt = await yanit.clone().text().catch(() => '');
      if (engelTuruTespit(yanit.status, yanit.headers, txt, yanit.url) === 'CF_CHALLENGE') iz.ustCfEngel = true;
      else if (yanit.status === 403) iz.ustAkis403 = true;
    }
    return yanit;
  };

  const alanlarYolu = args.writeDomains
    ? (path.isAbsolute(args.writeDomains) ? args.writeDomains : path.join(KOK, args.writeDomains))
    : path.join(KOK, 'public/alanlar.json');
  let mevcutAlanlarVeri = { updatedAt: '', domains: {} };
  if (existsSync(alanlarYolu)) {
    try {
      mevcutAlanlarVeri = JSON.parse(readFileSync(alanlarYolu, 'utf8'));
    } catch (_) {}
  }

  /* 1) Tüm çekirdekleri sırayla yükle (globalThis.getStreams yarışını önler). */
  const hedefler = [];
  for (const [id, kayit] of KAYIT.entries()) {
    if (args.only && !args.only.has(id.toLowerCase())) continue;
    const dosyaYolu = path.join(KOK, 'src/providers/cekirdekler', kayit.dosya);
    const prev = globalThis.getStreams;
    globalThis.getStreams = undefined;
    const mod = await import(pathToFileURL(dosyaYolu).href);
    const fn = mod.getStreams || mod.default?.getStreams || (typeof globalThis.getStreams === 'function' ? globalThis.getStreams : null);
    globalThis.getStreams = prev;
    const guncelAlan = mevcutAlanlarVeri?.domains?.[id]?.primary || ALANLAR[id] || '';
    hedefler.push({ id, kayit, fn, alanAdi: guncelAlan });
  }

  const [altyaziServisleri, aynalar] = await Promise.all([
    globalAltyaziKontrol(gercekFetch),
    aynaOnerileriGetir(gercekFetch),
  ]);

  /* 2) Concurrency=4 ile tüm sağlayıcıları canlı tara. */
  const sonuclar = new Array(hedefler.length);
  let imlec = 0;
  const isci = async () => {
    while (true) {
      const idx = imlec++;
      if (idx >= hedefler.length) break;
      const { id, kayit, fn, alanAdi } = hedefler[idx];
      const t0 = Date.now();
      const kok = await kokKontrol(alanAdi, gercekFetch, id);
      const testler = VARSAYILAN_TESTLER[id] || [{ tur: kayit.turler?.[0] || 'movie', kimlik: kayit.turler?.includes('movie') ? '550' : '1396', s: 1, b: 1, etiket: 'Varsayılan' }];
      const iz = { ustAkis403: false, ustCfEngel: false };
      let akislar = [];
      let calismaHata = '';

      if (typeof fn === 'function' && kok.engelTipi !== 'CF_ACCESS' && kok.engelTipi !== 'CF_CHALLENGE') {
        await als.run(iz, async () => {
          for (const t of testler) {
            try {
              const yarisi = await Promise.race([
                fn(t.kimlik, t.tur, t.s, t.b),
                new Promise((_, rej) => setTimeout(() => rej(new Error('timeout-25s')), 25000)),
              ]);
              if (Array.isArray(yarisi) && yarisi.length > 0) {
                akislar = yarisi;
                break;
              }
            } catch (e) {
              calismaHata = String(e?.message || 'hata');
            }
          }
        });
      }

      let altyaziDurum = '-';
      let altyaziHata = false;
      const ilkSub = akislar.find((a) => Array.isArray(a?.subtitles) && a.subtitles.length > 0);
      if (ilkSub) {
        const kontrol = await altyaziUrlDogrula(ilkSub.subtitles[0], ilkSub.headers, gercekFetch);
        altyaziDurum = kontrol.ok ? `OK (${kontrol.detay})` : `HATA (${kontrol.detay})`;
        if (!kontrol.ok) altyaziHata = true;
      }

      const durum = durumSiniflandir({
        kokDurum: kok.kokDurum,
        akisAdeti: akislar.length,
        kokEngelTipi: kok.engelTipi,
        ustAkis403: iz.ustAkis403,
        ustCfEngel: iz.ustCfEngel,
        altyaziHata,
      });

      const detayParcalar = [];
      if (kok.hata) detayParcalar.push(kok.hata);
      if (kok.sonUrl && alanAdi && !kok.sonUrl.startsWith(alanAdi)) {
        try { detayParcalar.push(`yönlendirme: ${new URL(kok.sonUrl).origin}`); } catch (_) { detayParcalar.push(`yönlendirme: ${kok.sonUrl.slice(0, 80)}`); }
      }
      if (calismaHata) detayParcalar.push(calismaHata);
      if (durum === 'SCHEMA_DRIFT') detayParcalar.push('Kök site 200 ama 0 akış (şema/API değişmiş olabilir)');
      if (durum === 'UPSTREAM_403') detayParcalar.push('Upstream 403 hotlink/origin reddi');
      if (altyaziHata) detayParcalar.push(`Altyazı: ${altyaziDurum}`);

      const siteAnahtar = SITE_ANAHTAR[id];
      const aynaOnerisi = siteAnahtar ? (aynalar.get(siteAnahtar) || '') : '';

      sonuclar[idx] = {
        id,
        dosya: kayit.dosya,
        alanAdi,
        sonUrl: kok.sonUrl,
        kokEngelTipi: kok.engelTipi,
        durum,
        kokDurum: kok.kokDurum,
        akisAdeti: akislar.length,
        altyaziDurum,
        sureMs: Date.now() - t0,
        detay: detayParcalar.join('; ') || (akislar[0]?.title || ''),
        aynaOnerisi,
      };
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, Math.max(1, hedefler.length)) }, () => isci()));

  const uyariKodlari = new Set(['SCHEMA_DRIFT', 'DOMAIN_DEAD', 'UPSTREAM_403', 'CF_ACCESS', 'DEGRADED_SUBTITLE']);
  const rapor = {
    tarih: new Date().toISOString(),
    ozet: {
      toplam: sonuclar.length,
      ok: sonuclar.filter((s) => s.durum === 'OK').length,
      uyariAdeti: sonuclar.filter((s) => uyariKodlari.has(s.durum)).length,
      cfRunnerAdeti: sonuclar.filter((s) => s.durum === 'CF_CHALLENGE').length,
      altyaziServisHatasi: altyaziServisleri.some((a) => !a.ok),
    },
    altyaziServisleri,
    sonuclar,
  };

  if (args.writeDomains) {
    const guncelleme = alanlarJsonGuncelle(mevcutAlanlarVeri, sonuclar);
    if (guncelleme.degisti) {
      mkdirSync(path.dirname(alanlarYolu), { recursive: true });
      writeFileSync(alanlarYolu, JSON.stringify(guncelleme.veri, null, 2) + '\n', 'utf8');
      for (const d of guncelleme.degisenler) {
        process.stderr.write(`[write-domains] ${d.id}: ${d.eski} -> ${d.yeni}\n`);
      }
    }
  }

  const md = markdownOlustur(rapor);
  if (args.jsonOut) writeFileSync(args.jsonOut, JSON.stringify(rapor, null, 2), 'utf8');
  if (args.mdOut) writeFileSync(args.mdOut, md, 'utf8');
  process.stdout.write(md);

  if (args.strict && (rapor.ozet.uyariAdeti > 0 || rapor.ozet.altyaziServisHatasi)) {
    process.exitCode = 1;
  }
}

const calisanDosya = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (calisanDosya === fileURLToPath(import.meta.url)) {
  calistir().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
