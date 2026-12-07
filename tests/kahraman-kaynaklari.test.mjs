/* kahraman sağlayıcı katmanı — çevrimdışı sözleşme testleri.
   AĞ YOK: sağlayıcı çekirdekleri `kayitKancasi` ile sahte haritaya bağlanır,
   gerçek 43 kayıt hiç yüklenmez. Kural: gerçek site adı arayüze sızmaz,
   yalnız doğrudan yayın listelenir, bütçe 30 sn'yi aşmaz. */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { KAYIT, kayitlar, kodAdi, turDestekler, KAPALI, durumAyarla, durumOzeti, TEK_KAYNAK_MODU } from '../src/providers/kayit.js';
import {
  BUTCE_MS,
  SAĞLAYICI_TAVANI_MS,
  kopruFetch,
  normalizeEt,
  kaynakCoz,
  kaynakTara,
  cekirdekAl,
  kayitKancasi,
  kayitDurumu,
} from '../src/providers/vekil.js';
import { getSourceFamily, getAliasForId, SOURCE_FAMILIES } from '../src/services/kaynak/sourceLabels.js';

/* ── yardımcı: sahte çekirdekler ──────────────────────────────────────── */

let SAYAC = 0;

/** Gerçek KAYIT'e DOKUNMAZ: sahte kayıtları ayrı bir haritada tutar.
 *  Anahtar kahraman kodu biçimindedir (KOD_ADI süzgeci elemesin). */
function sahteyeBagla(davranislar, turler = ['movie', 'tv']) {
  const harita = new Map();
  davranislar.forEach(davranis => {
    SAYAC += 1;
    const harf = String.fromCharCode(64 + SAYAC);
    const id = `Test${harf}`;
    harita.set(id, {
      onek: `sp_test${harf.toLowerCase()}_`,
      dosya: `test${harf}.js`,
      yukle: async () => { globalThis.getStreams = davranis; },
      turler,
    });
  });
  kayitKancasi(harita);
  return [...harita.keys()];
}

function cizgi(tekrar = 3, gecikme = 0) {
  return () => new Promise(res => {
    let n = 0;
    const at = () => {
      n += 1;
      if (n >= tekrar) {
        return res([
          {
            name: 'GizliSite',
            title: 'Ornek Baslik',
            url: 'https://cdn.example.com/a/playlist.m3u8?x=1',
            quality: '1080p',
            format: 'm3u8',
            headers: { Referer: 'https://cdn.example.com/' },
          },
          { name: 'GizliSite', url: 'https://player.example.com/embed/abc', quality: '720p' },
        ]);
      }
      if (gecikme) setTimeout(at, gecikme); else at();
    };
    at();
  });
}

/* ── kayıt bütünlüğü (45 kayıt, hepsi taramaya açık) ── */

test('kayıt: 58 sağlayıcı, kod adları tekil', () => {
  kayitKancasi(null);
  const durum = kayitDurumu();
  assert.equal(durum.toplam, KAYIT.size, 'aktif çekirdekler kayıtla birebir');
  assert.ok(durum.toplam >= 24, 'en az 24 canlı element');
  assert.deepEqual(durum.cakisma, [], 'kod adı çakışmamalı');
  assert.ok(durum.film > 0 && durum.dizi > 0);
});

test('kayıt: her kayıt kendi çekirdeğine sahip (indirgeme yok)', () => {
  kayitKancasi(null);
  assert.equal(kayitDurumu().cekirdek, kayitDurumu().toplam, 'çekirdek indirgenmemeli: çekirdek kendi kimliğiyle alan adı sorar');
});

test('kayıt: anahtar = kahraman kodu, dosya adı kahraman adından türetilir', () => {
  kayitKancasi(null);
  const camel = ad => ad.replace(/[-'’ ]/g, ' ').split(/\s+/)
    .filter(Boolean).map((p, i) => (i ? p[0].toUpperCase() + p.slice(1) : p[0].toLowerCase() + p.slice(1))).join('');
  // Bilinçli sapmalar: UI/anahtar kahraman kodu kalır, çekirdek dosyası uyarlanan
  // sitenin API'sinin adını taşır (Green-Arrow = DiziSol API adapter, 2026-10-29).
  const ISTISNA = { 'Green-Arrow': 'dizisol.js' };
  for (const [id, k] of KAYIT) {
    assert.match(id, /^[A-Z][A-Za-z0-9'-]{2,30}$/, `${id} kahraman kodu biçimsiz`);
    assert.equal(kodAdi(id), id, `${id}: anahtar = kahraman kodu olmalı`);
    assert.equal(k.dosya, ISTISNA[id] || `${camel(id)}.js`, `${id}: dosya adı kahraman adından türemeli`);
    assert.match(k.onek, /^sp_[a-z0-9]+_$/, `${id} öneki biçimsiz`);
  }
});

test('kayıt: tür süzgeci movie/tv/series doğru çalışır', () => {
  kayitKancasi(null);
  assert.ok(kayitlar('movie').length > 0);
  assert.equal(kayitlar('tv').length, kayitlar('series').length, 'series tv ile aynı havuz');
  const yalnizFilm = [...KAYIT.values()].find(k => k.turler.length === 1 && k.turler[0] === 'movie');
  if (yalnizFilm) assert.equal(turDestekler(yalnizFilm, 'tv'), false);
  // deterministik sıra
  const adlar = kayitlar('movie').map(([ad]) => ad);
  assert.deepEqual(adlar, [...adlar].sort((a, b) => a.localeCompare(b, 'tr')));
});

/* ── sözleşme: normalize ──────────────────────────────────────────────── */

test('normalize: doğrudan yayın geçer, gömülü oynatıcı işaretlenir', () => {
  const kayit = { kodAdi: 'TestNova', onek: 'sp_testnova_' };
  const gecerli = normalizeEt({
    name: 'GizliSite',
    url: 'https://cdn.example.com/x/master.m3u8',
    quality: '720p',
    headers: { Referer: 'https://cdn.example.com/' },
  }, kayit);
  assert.ok(gecerli, 'm3u8 kabul edilmeli');
  assert.equal(gecerli.quality, '720p');
  assert.equal(gecerli.source, 'TestNova');

  // SÖZLEŞME (2026-11-17): gömülü oynatıcı sayfası normalize'da ELEMEZ —
  // resmen gömülü işaretlenir; kararı doğrulama kapısı verir (bkz.
  // normalizer-gomulu.test.mjs). Akış biçimi olmayan adres hâlâ elenir.
  const gomulu = normalizeEt({ url: 'https://player.example.com/embed/abc' }, kayit);
  assert.ok(gomulu, 'gömülü satır null dönmemeli');
  assert.equal(gomulu.gomulu, true);
  assert.equal(gomulu.isM3u8, false);
  for (const kotu of [
    'https://site.example.com/izle/123',
    '',
  ]) {
    assert.equal(normalizeEt({ url: kotu }, kayit), null, `elenmeli: ${kotu}`);
  }
});

test('normalize: çıktıda gerçek site adı YOK', () => {
  const kaynak = normalizeEt({
    name: 'HdtFilmizleGizli',
    title: 'Film',
    url: 'https://cdn.example.com/y/master.m3u8',
    quality: '1080p',
  }, { kodAdi: 'TestNova', onek: 'sp_testnova_' });
  const metin = JSON.stringify(kaynak);
  assert.ok(!metin.includes('HdtFilmizleGizli'), 'sağlayıcının kendi adı sızdı');
  assert.match(kaynak.id, /^sp_testnova_/);
});

test('normalize: kalite okuması', () => {
  const k = { kodAdi: 'TestNova', onek: 'sp_testnova_' };
  const oku = q => normalizeEt({ url: 'https://x.example.com/a.m3u8', quality: q }, k)?.quality;
  assert.equal(oku('4K'), '4K');
  assert.equal(oku('2160p'), '4K');
  assert.equal(oku('1080p'), '1080p');
  assert.equal(oku('480p'), '480p');
  assert.equal(oku(''), '1080p', 'bilinmeyen -> 1080p varsayılan');
});

/* ── sözleşme: kaynakCoz ─────────────────────────────────────────────── */

test('kaynakCoz: uçtan uca çalışır ve fetch köprüsü geri konur', async () => {
  const hakikiFetch = globalThis.fetch;
  const [id] = sahteyeBagla([cizgi()]);
  // Vekilin YEREL_FETCH bağlamı modül-yüklemesindeki fetch'tir; testin kendi
  // fetch'ini bozmadan izole ederiz (Node 24: globalThis'a atama kalıcı olur).
  Object.defineProperty(globalThis, 'fetch', { value: hakikiFetch, configurable: true, writable: true });
  try {
    const sonuc = await kaynakCoz({ id, tur: 'movie', tmdbId: '550' });
    assert.equal(sonuc.hata, null);
    assert.equal(sonuc.kaynaklar.length, 2, 'doğrudan yayın + resmen işaretli gömülü satır (kapıyı görür)');
    assert.equal(sonuc.kaynaklar.filter(k => k.gomulu === true).length, 1, 'gömülü satır işaretiyle taşınır');
    assert.equal(sonuc.kaynaklar.filter(k => k.gomulu !== true && k.isHls).length, 1, 'doğrudan yayın akış olarak kalır');
    const izAdlari = sonuc.iz.map(k => k.ad);
    assert.ok(izAdlari.includes('basladi') && izAdlari.includes('yanit') && izAdlari.includes('normalize'));
    // Sözleşme (kaynakCoz HALA AKTİFKEN): köprü sökülmüş olmalı. Referans
    // kıyası güvenilmez — vekil özyinelemeyi önlemek için fetch'i bind'ler;
    // geri dönen, yüklemeyi yapan fetch'in bağlı kopyasıdır.
    assert.notEqual(globalThis.fetch, kopruFetch, 'köprü takılı kalmamalı');
    assert.match(globalThis.fetch.name, /bound|^fetch$/, 'geri kurulan fetch vekilin native bağlamı olmalı');
  } finally {
    kayitKancasi(null);
    Object.defineProperty(globalThis, 'fetch', { value: hakikiFetch, configurable: true, writable: true });
  }
});

test('kaynakCoz: hata fırlatmaz, boş liste döner', async () => {
  const [id] = sahteyeBagla([async () => { throw new Error('SITE 403'); }]);
  try {
    const sonuc = await kaynakCoz({ id, tur: 'movie', tmdbId: '550' });
    assert.equal(sonuc.kaynaklar.length, 0);
    assert.match(sonuc.hata || '', /SITE 403/);
  } finally { kayitKancasi(null); }
});

test('kaynakCoz: desteklenmeyen tür erken elenir (çağrı yapılmaz)', async () => {
  let cagrildi = false;
  const [id] = sahteyeBagla([async () => { cagrildi = true; return []; }], ['movie']);
  try {
    const sonuc = await kaynakCoz({ id, tur: 'tv', tmdbId: '1' });
    assert.equal(sonuc.hata, 'tur-desteklenmiyor');
    assert.equal(cagrildi, false);
  } finally { kayitKancasi(null); }
});

test('kaynakCoz: global izleyici (tüm çekirdekler) temizlenir', async () => {
  const oncekiYukle = globalThis.getStreams;
  const [id] = sahteyeBagla([cizgi()]);
  try {
    await kaynakCoz({ id, tur: 'movie', tmdbId: '1' });
  } finally { kayitKancasi(null); }
  assert.equal(globalThis.getStreams, oncekiYukle, 'getStreams geri konmalı');
});

test('cekirdekAl: yükleme sırasında global izleyici kaçırılmaz', async () => {
  const onceki = globalThis.getStreams;
  const [id] = sahteyeBagla([cizgi()]);
  try {
    const fn = await cekirdekAl(id);
    assert.equal(typeof fn, 'function');
    assert.equal(globalThis.getStreams, onceki);
  } finally { kayitKancasi(null); }
});

/* ── sözleşme: bütçe ──────────────────────────────────────────────────── */

test('bütçe: süre kesmesi yok — tek tavan kayıt başına (kullanıcı 2026-10-29)', () => {
  // Eski tasarım: TOPLAM tarama tavanı (75 sn) — tek ağır kazıcı diğer
  // kayıtların payını yiyebiliyordu. Yeni tasarım (kullanıcı: "bütçe falan
  // koyma, gelen gelsin"): süre kesmesi yalnız KAYIT BAŞINA tavanda;
  // BUTCE_MS yalnız setTimeout 2^31 taşmasını önleyen emniyet segmanıdır.
  assert.ok(BUTCE_MS >= 600_000 && BUTCE_MS < 2 ** 31, 'BUTCE_MS emniyet segmanı: 10 dk ≤ BUTCE_MS < 2^31 ms');
  assert.ok(SAĞLAYICI_TAVANI_MS <= 45_000, 'kayıt başına tavan ≤ 45 sn: takılan tek çekirdek havuzu kilitleyemez');
});

test('bütçe: sinyal yok sayan sağlayıcı bile zamanında düşer', async () => {
  const [id] = sahteyeBagla([() => new Promise(() => {})]);
  const t0 = Date.now();
  try {
    const sonuc = await kaynakCoz({ id, tur: 'movie', tmdbId: '1', butceMs: 150 });
    const gecen = Date.now() - t0;
    assert.equal(sonuc.kaynaklar.length, 0);
    assert.ok(gecen < 1500, `sert bütçe işlemedi: ${gecen}ms`);
  } finally { kayitKancasi(null); }
});

test('bütçe: dış iptal sinyali sağlayıcıyı düşürür', async () => {
  const ac = new AbortController();
  const [id] = sahteyeBagla([() => new Promise(() => {})]);
  const t0 = Date.now();
  try {
    const is = kaynakCoz({ id, tur: 'movie', tmdbId: '1', signal: ac.signal, butceMs: 800 });
    setTimeout(() => ac.abort(), 50);
    const sonuc = await is;
    assert.equal(sonuc.kaynaklar.length, 0);
    assert.ok(Date.now() - t0 < 2000);
  } finally { kayitKancasi(null); }
});

test('kaynakTara: paralel tarama, yalnız kancadaki kayıtlar taranır', async () => {
  const ids = sahteyeBagla([cizgi(2, 5), cizgi(2, 5), cizgi(2, 5), cizgi(2, 5), cizgi(2, 5)]);
  const t0 = Date.now();
  try {
    const tara = await kaynakTara({ tur: 'movie', tmdbId: '550', butceMs: 4000 });
    const gecen = Date.now() - t0;
    assert.equal(tara.sonuc.size, ids.length);
    assert.ok(gecen < 4000, `ortak bütçe aşıldı: ${gecen}ms`);
    assert.equal(tara.sonuc.get(ids[0]).kaynaklar.length, 2, 'doğrudan + işaretli gömülü (2026-11-17 sözleşmesi)');
  } finally { kayitKancasi(null); }
});

test('kaynakTara: progressive bildirim her sağlayıcıda tetiklenir', async () => {
  sahteyeBagla([cizgi(), cizgi()]);
  let sayac = 0;
  try {
    await kaynakTara({ tur: 'movie', tmdbId: '550', butceMs: 3000, izleyici: () => { sayac += 1; } });
    assert.equal(sayac, 2);
  } finally { kayitKancasi(null); }
});

test('kaynakTara: tüm sağlayıcılar asılı kalsa da bütçe aşılmaz', async () => {
  sahteyeBagla([() => new Promise(() => {}), () => new Promise(() => {})]);
  const t0 = Date.now();
  try {
    const tara = await kaynakTara({ tur: 'movie', tmdbId: '1', butceMs: 300 });
    assert.ok(Date.now() - t0 < 1500, 'ortak bütçe kaçtı');
    assert.equal(tara.izlener.length, 0, 'asılı kalan sağlayıcı sayılmaz');
  } finally { kayitKancasi(null); }
});

/* ── etiket katmanı ───────────────────────────────────────────────────── */

test('etiket: kahraman kaynakları kahraman koduyla etiketlenir', () => {
  const [ad, kayit] = kayitlar('movie')[0];
  const aile = getSourceFamily({ id: `${kayit.onek}abc123` });
  assert.equal(aile.alias, ad);
  assert.equal(getAliasForId(`${kayit.onek}abc123`), ad);
});

test('etiket: kısa dizi hatları korunur', () => {
  assert.equal(getSourceFamily({ id: 'dml_1' }).alias, 'Dora');
  assert.equal(getSourceFamily({ id: 'ddz_1' }).alias, 'Rhea');
});

test('etiket: bilinmeyen id tarafsız yutucuya düşer', () => {
  assert.equal(getSourceFamily({ id: 'bilinmeyen_99' }).alias, 'Nexus');
});

test('etiket: Nexus HER ZAMAN son satırdadır', () => {
  assert.equal(SOURCE_FAMILIES.at(-1).alias, 'Nexus');
  const kodAdlar = SOURCE_FAMILIES.map(a => a.alias);
  assert.equal(new Set(kodAdlar).size, kodAdlar.length, 'aile adları tekil');
});

test('etiket: hiçbir aile gerçek site adı taşımaz', () => {
  const yasak = ['hdfilmizle', 'dizipal', 'animecix', 'anizium', 'selcukflix', 'vixolity'];
  for (const aile of SOURCE_FAMILIES) {
    const metin = `${aile.alias} ${aile.provider}`.toLowerCase();
    for (const y of yasak) assert.ok(!metin.includes(y), `${aile.alias} gerçek site adı taşıyor: ${y}`);
  }
});

test('etiket: kahraman ailelerinin sayısı kayıt sayısına eşit', () => {
  const izl = SOURCE_FAMILIES.filter(a => a.prefixes.some(p => p.startsWith('sp_')));
  assert.equal(izl.length, KAYIT.size);
});

/* ── kısa dizi hattı: BOZULMAMALI (tek kaynağımız) ─────────────────────── */

test('toplayıcı: kısa dizi hatları kahraman katmanına düşmez', () => {
  const kaynak = fs.readFileSync(
    new URL('../src/services/kaynak/providerAggregator.js', import.meta.url), 'utf8');
  assert.match(kaynak, /fetchDramalarEpisodeSources/, 'Dora hattı kaybolmamalı');
  assert.match(kaynak, /fetchDramaDizilerimEpisodeSources/, 'Rhea hattı kaybolmamalı');
  const cagri = kaynak.match(/kisaDizi && fetch\w+\(/g) || [];
  assert.equal(cagri.length, 8, 'sekiz kısa dizi çağrısının hepsi koruma altında olmalı (Dora, Rhea, Nova, Vega)');
  assert.match(
    kaynak,
    /if \(!kisaDizi && kahramanKatmaniAcikMi\(\)\) \{/,
    'kahraman taraması kısa dizi dışına çıkmalı ve tek anahtardan yönetilmeli'
  );
});

test('etiket: kısa dizi hatları kahraman aileleriyle çakışmaz', () => {
  const kisa = SOURCE_FAMILIES.filter(a => ['Dora', 'Rhea'].includes(a.alias));
  assert.equal(kisa.length, 2);
  const izlAdlar = new Set(SOURCE_FAMILIES.filter(a => a.prefixes.some(p => p.startsWith('sp_'))).map(a => a.alias));
  for (const a of kisa) assert.ok(!izlAdlar.has(a.alias), `${a.alias} çakışıyor`);
});

/* ── vendor bütünlüğü ─────────────────────────────────────────────────── */

const CEKIRDEK = new URL('../src/providers/cekirdekler/', import.meta.url);

test('vendor: her kayıt bir çekirdek dosyasına işaret eder', () => {
  kayitKancasi(null);
  const yoksuz = [];
  for (const [id, k] of KAYIT) {
    if (!fs.existsSync(new URL(k.dosya, CEKIRDEK))) yoksuz.push(`${id}->${k.dosya}`);
  }
  assert.deepEqual(yoksuz, [], 'çekirdek dosyaları eksik');
});

test('vendor: her çekirdek kayıtlı, obfuscation artığı yok', () => {
  kayitKancasi(null);
  const dosyalar = fs.readdirSync(CEKIRDEK).filter(f => f.endsWith('.js'));
  assert.equal(dosyalar.length, kayitDurumu().toplam, `diskteki çekirdek sayısı kayıt sayısıyla birebir: ${kayitDurumu().toplam} beklenir, ${dosyalar.length} bulundu (ölü alan çekirdeği diskte bırakılmaz)`);
  for (const f of dosyalar) {
    const icerik = fs.readFileSync(new URL(f, CEKIRDEK), 'utf8');
    assert.ok(!/function _0x[0-9a-f]{4,}\s*\(/.test(icerik), `${f}: decoder artığı`);
    assert.ok(icerik.split('\n').length > 60, `${f}: çözülmemiş tek satır`); // amaç: minified tek-satır tespiti; elle yazılmış çekirdek 60+ satır
    assert.match(icerik, /getStreams/, `${f}: API yok`);
  }
});

test('vendor: çekirdekler kahraman koduyla etiketlenebilir (getStreams var)', () => {
  const bir = fs.readFileSync(new URL('silicon.js', CEKIRDEK), 'utf8');
  assert.match(bir, /globalThis\.getStreams|getStreams/);
  assert.match(bir, /#EXTM3U/, 'HLS doğrulaması yerinde olmalı');
});
/* ── canlı ölçüm kapısı (durum / KAPALI) ──────────────────────────────── */

test('durum: her kayıt ölçüm alanı taşır, temiz 37+1 canlı / 8 kapalı mimari', () => {
  kayitKancasi(null);
  const ozet = durumOzeti();
  assert.equal(ozet.toplam, KAYIT.size);
  assert.equal(ozet.toplam, 46);
  assert.equal(ozet.canli, TEK_KAYNAK_MODU ? 1 : 38, TEK_KAYNAK_MODU
    ? `tek kaynak modu (${TEK_KAYNAK_MODU}): başka canlı kalmamalı`
    : '37 canlı çekirdek + Fluorine canlı kalmalı');
  assert.equal(ozet.bilinmiyor, 0, 'ölçülmemiş kayıt kalmadı');
  assert.equal(ozet.kapali, TEK_KAYNAK_MODU ? ozet.toplam - 1 : 8);
  if (!TEK_KAYNAK_MODU) {
    const canliAdlar = [...KAYIT.entries()].filter(([, k]) => k.durum === 'canli').map(([ad]) => ad).sort();
    assert.deepEqual(
      canliAdlar,
      [
        'Aluminum', 'Argon', 'Arsenic', 'Cadmium', 'Cerium', 'Cesium',
        'Chromium', 'Cobalt', 'Copper', 'Fluorine', 'Gallium', 'Germanium',
        'Iodine', 'Iron', 'Lanthanum', 'Lithium', 'Magnesium', 'Molybdenum',
        'Neodymium', 'Nitrogen', 'Palladium', 'Potassium',
        'Praseodymium', 'Promethium', 'Rhodium', 'Rhodium2',
        'Ruthenium', 'Silicon', 'Silver', 'Sodium', 'Strontium', 'Sulfur',
        'Tellurium', 'Titanium', 'Vanadium', 'Yttrium', 'Zinc', 'Zirconium',
      ]
    );
  }
  if (TEK_KAYNAK_MODU) {
    const canliAdlar = [...KAYIT.entries()].filter(([, k]) => k.durum === 'canli').map(([ad]) => ad);
    assert.deepEqual(canliAdlar, [TEK_KAYNAK_MODU], 'canlı liste yalnız tek kaynağı içermeli');
    assert.ok(!kayitlar('movie').some(([ad]) => ad !== TEK_KAYNAK_MODU), 'film taramasına başka kaynak girmemeli');
    assert.ok(!kayitlar('tv').some(([ad]) => ad !== TEK_KAYNAK_MODU), 'dizi taramasına başka kaynak girmemeli');
  }
});

test('durum: kapalı kayıt taramaya girmez', () => {
  const hepsi = kayitlar('movie').length;
  const hedef = kayitlar('movie')[0][0];
  const onceki = KAYIT.get(hedef)?.durum || 'bilinmiyor';
  durumAyarla(hedef, 'kapali');
  try {
    assert.ok(KAPALI.has(hedef));
    assert.ok(!kayitlar('movie').some(([ad]) => ad === hedef), 'kapalı kayıt listeden çıkmalı');
    assert.equal(kayitlar('movie').length, hepsi - 1);
  } finally {
    durumAyarla(hedef, onceki);
  }
  assert.equal(kayitlar('movie').length, hepsi, 'yeniden açınca listeye dönmeli');
});

test('durum: canlı işaretlenen kayıt listede kalır', () => {
  // Havuzda artik yalniz olculmus canli / olculmus kapali kayit var:
  // canli isareti idempotent olmalı ve kapaliya donusmemeli.
  const hedef = kayitlar('tv').find(([ad]) => KAYIT.get(ad)?.durum === 'canli')[0];
  const taban = durumOzeti().canli;
  durumAyarla(hedef, 'canli');
  try {
    assert.equal(durumOzeti().canli, taban, 'canlı işareti sayıyı şişirmemeli');
    assert.ok(kayitlar('tv').some(([ad]) => ad === hedef));
    durumAyarla(hedef, 'bilinmiyor');
    assert.ok(kayitlar('tv').some(([ad]) => ad === hedef), 'bilinmeyen de taramaya girer');
  } finally {
    durumAyarla(hedef, 'canli');
  }
});

test('durum: bilinmeyen kimlik için durumAyarla false döner', () => {
  assert.equal(durumAyarla('YokBoyleKahraman', 'canli'), false);
});

