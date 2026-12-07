import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/* Ağsız sahte localStorage + fetch yönlendiricisi */
const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

let aktifFetch = async () => { throw new Error('testte ağ kapalı'); };
globalThis.fetch = (g, o) => aktifFetch(g, o);

const { KAYIT } = await import('../src/providers/kayit.js');
const { kopruFetch, kaynakTara, kaynakCoz, devreKesiciDurumu, devreKesiciSifirla } = await import('../src/providers/vekil.js');
const { kapiAnahtari, sicildeMi, oluKaydet, siciliSifirla } = await import('../src/services/kaynak/kaynakKapisi.js');

const LOKAL = 'http://127.0.0.1:45999';
const GENEL = 'https://cinepulse.cinepulse.workers.dev';
const CF_WORKER = 'https://wild-credit-e1ae.cagatayca07.workers.dev';

function cihazKur() {
  globalThis.window = {
    Capacitor: { isNativePlatform: () => true },
    CinePulseNative: { getApiOrigin: () => LOKAL },
  };
}
function cihazKaldir() {
  try { delete globalThis.window; } catch (_) {}
}

test('Tier-1 / Tier-2 ayrımı: hızlı çekirdekler tier:1, yavaş/CF çekirdekler tier:2', () => {
  const tier1Beklenen = [
    'Zinc', 'Potassium', 'Titanium', 'Vanadium', 'Gallium', 'Argon', 'Scandium', 'Calcium', 'Silicon',
    'Sulfur', 'Nitrogen', 'Oxygen', 'Iron', 'Chromium', 'Manganese',
    'Neon', 'Lithium', 'Sodium', 'Magnesium', 'Nickel', 'Cobalt',
  ];
  const tier2Beklenen = ['Boron', 'Aluminum', 'Fluorine', 'Copper'];

  for (const ad of tier1Beklenen) {
    const k = KAYIT.get(ad);
    assert.ok(k, `${ad} KAYIT içinde olmalı`);
    assert.equal(k.tier, 1, `${ad} tier: 1 olmalı`);
  }
  for (const ad of tier2Beklenen) {
    const k = KAYIT.get(ad);
    assert.ok(k, `${ad} KAYIT içinde olmalı`);
    assert.equal(k.tier, 2, `${ad} tier: 2 olmalı`);
  }
  for (const [ad, k] of KAYIT) {
    assert.ok(k.tier === 1 || k.tier === 2, `${ad} geçerli tier (1 veya 2) taşımalı`);
  }
  assert.ok(KAYIT.size >= tier1Beklenen.length + tier2Beklenen.length);
});

test('kaynakTara: Tier-1 çekirdekleri Tier-2 çekirdeklerden önce sıralayıp başlatır', () => {
  const vekilKaynak = readFileSync(new URL('../src/providers/vekil.js', import.meta.url), 'utf8');
  assert.match(vekilKaynak, /tier === 2 \? 1 : 0/, 'kaynakTara hedefleri tier:1 önce olacak şekilde sıralamalı');
  assert.equal(typeof kaynakTara, 'function');
});

test('vekil.js: 403/429 ayna denemesi en fazla 1 yedekle sınırlıdır', async () => {
  cihazKur();
  const vekilKaynak = readFileSync(new URL('../src/providers/vekil.js', import.meta.url), 'utf8');
  assert.match(
    vekilKaynak,
    /cevap\.status === 403 \|\| cevap\.status === 429\)\)\s*\?\s*1\s*:\s*3/,
    '403/429 durumunda slice(0, 1) uygulanmalı'
  );
  // Gerçek 403 akışında CF_KODLARI üzerinden solver devreye girmeden düz 403 dönen senaryo:
  let istekSayisi = 0;
  aktifFetch = async (girdi) => {
    istekSayisi += 1;
    const u = String(girdi);
    if (u.startsWith(LOKAL)) return new Response('forbidden', { status: 403 });
    return new Response('ok', { status: 200 });
  };
  try {
    const yanit = await kopruFetch('https://bilinmeyen-alan.example/test');
    assert.equal(yanit.status, 403);
    assert.ok(istekSayisi <= 2, `403 tekrarı aşırı istek atmamalı (gelen: ${istekSayisi})`);
  } finally {
    cihazKaldir();
  }
});

test('vekil.js: Katman-4 (CF worker) Referer/UA ile çalışır, yalnızca Cookie varsa atlanır', async () => {
  cihazKur();
  const gorulen = [];
  aktifFetch = async (girdi) => {
    const u = String(girdi);
    gorulen.push(u);
    if (u.startsWith(LOKAL)) return new Response('down', { status: 500 });
    if (u.startsWith(`${GENEL}/api/proxy`)) return new Response('upstream down', { status: 502 });
    if (u.startsWith(CF_WORKER)) return new Response('KATMAN4_OK', { status: 200 });
    throw new Error(`beklenmeyen adres: ${u}`);
  };

  try {
    // Referer + User-Agent varsa Katman-4 DEVRE DIŞI KALMAMALI
    gorulen.length = 0;
    const r1 = await kopruFetch('https://hedef.example/sayfa', {
      headers: { Referer: 'https://hedef.example/', 'User-Agent': 'Mozilla/5.0' },
    });
    assert.equal(r1.status, 200);
    assert.equal(await r1.text(), 'KATMAN4_OK');
    assert.ok(gorulen.some((u) => u.startsWith(CF_WORKER)), 'Referer varken CF worker denenmeli');

    // Cookie başlığı varsa Katman-4 ATLANMALI
    gorulen.length = 0;
    const r2 = await kopruFetch('https://hedef.example/sayfa', {
      headers: { Cookie: 'cf_clearance=abc123' },
    });
    assert.equal(r2.status, 502);
    assert.equal(gorulen.some((u) => u.startsWith(CF_WORKER)), false, 'Cookie varken CF worker atlanmalı');
  } finally {
    cihazKaldir();
  }
});

test('kaynakKapisi: kalıcı localStorage silme yok; yalnızca oturum içi yumuşak sicil', () => {
  store.clear();
  siciliSifirla();
  const item = { streamUrl: 'https://cdn.example/video/master.m3u8?token=123' };
  oluKaydet(kapiAnahtari(item));
  assert.equal(sicildeMi(item), true, 'oturum içinde sicilde görünür');
  assert.equal(store.has('cp_kaynak_kapisi_v2'), false, 'localStorage kalıcı sicile yazılmamalı');
  siciliSifirla();
  assert.equal(sicildeMi(item), false);
});

test('providerAggregator: doğrudan akışlar dogrulamaKuyrugu beklemeden yayinlaKismi ile anında verilir ve sicilli satırlar silinmeyip sona atılır', () => {
  const aggKaynak = readFileSync(new URL('../src/services/kaynak/providerAggregator.js', import.meta.url), 'utf8');
  assert.match(aggKaynak, /function dogrudanAkisMi\(item\)/, 'doğrudan akış kontrolü tanımlı olmalı');
  assert.match(aggKaynak, /dogrudanAkisMi\(item\)/, 'addStreams doğrudan akışları anında yayınlama kovasına almalı');
  assert.match(aggKaynak, /item\.sicilli = true/, 'sicildeMi satırları silinmek yerine sicilli işaretlenip sona atılmalı');
  assert.ok(
    !/if \(!item\.oncedenDogrulandi && !item\.requiresVerification && sicildeMi\(item\)\) \{ gizlenen\.push/.test(aggKaynak),
    'sicildeMi satırları kalıcı olarak gizlenmemeli'
  );
  assert.match(aggKaynak, /torrentKaynaklariBul\(/, 'torrentKaynaklariBul aggregator içine bağlanmalı');
});

test('vekil.js: devre kesici art arda 2 sert hatada 10 dk soğumaya alır, boş/katalog-yok sonucunu cezalandırmaz', async () => {
  devreKesiciSifirla();
  const vekilKaynak = readFileSync(new URL('../src/providers/vekil.js', import.meta.url), 'utf8');
  assert.match(vekilKaynak, /DEVRE_KESICI_SURE_MS = 10 \* 60 \* 1000/, '10 dakika soğuma tanımlı olmalı');
  assert.match(vekilKaynak, /DEVRE_KESICI_ESIK = 2/, 'eşik 2 ardışık sert hata olmalı');

  // Katalogda yok (boş dizi, hata yok) -> devre kesici açılmaz
  const testId = 'TestDevre';
  KAYIT.set(testId, {
    onek: 'sp_testdevre_',
    dosya: 'testdevre.js',
    turler: ['movie'],
    durum: 'canli',
    yukle: async () => {
      globalThis.getStreams = (...a) => globalThis.__cpTestFn(...a);
    },
  });
  try {
    globalThis.__cpTestFn = async () => [];
    await kaynakCoz({ id: testId, tur: 'movie', tmdbId: '27205' });
    await kaynakCoz({ id: testId, tur: 'movie', tmdbId: '550' });
    assert.equal(devreKesiciDurumu(testId).acik, false, 'boş sonuç devre kesiciyi açmamalı');

    // Art arda 2 sert hata (network/SSL/403) -> devre kesici açılır
    globalThis.__cpTestFn = async () => { throw new Error('ECONNRESET SSL'); };
    const r1 = await kaynakCoz({ id: testId, tur: 'movie', tmdbId: '27205' });
    assert.ok(r1.hata);
    assert.equal(devreKesiciDurumu(testId).acik, false, 'tek hatada henüz açılmamalı');
    const r2 = await kaynakCoz({ id: testId, tur: 'movie', tmdbId: '550' });
    assert.ok(r2.hata);
    assert.equal(devreKesiciDurumu(testId).acik, true, '2. sert hatada devre kesici açılmalı');

    // Açıkken kaynakCoz anında devre-kesici-acik ile döner
    const r3 = await kaynakCoz({ id: testId, tur: 'movie', tmdbId: '1396' });
    assert.equal(r3.hata, 'devre-kesici-acik');

    // Sıfırlama çalışır
    devreKesiciSifirla(testId);
    assert.equal(devreKesiciDurumu(testId).acik, false);
  } finally {
    KAYIT.delete(testId);
    delete globalThis.__cpTestFn;
    devreKesiciSifirla();
  }
});

test('mediaServer.js: IPv4 önceliği, keepAlive havuzu, istemci iptal iletimi ve 12s /api/proxy tavanı korunuyor', () => {
  const msKaynak = readFileSync(new URL('../server/mediaServer.js', import.meta.url), 'utf8');
  assert.match(msKaynak, /dns\.setDefaultResultOrder\('ipv4first'\)/, 'IPv4 önceliği başlangıçta olmalı');
  assert.match(msKaynak, /keepAlive:\s*true/, 'SNI HTTPS agent keepAlive kullanmalı');
  assert.match(msKaynak, /server\.keepAliveTimeout\s*=\s*65_000/, 'HTTP keepAliveTimeout yükseltilmeli');
  assert.match(msKaynak, /timeoutMs:\s*12000,\s*dohFallback:\s*true/, '/api/proxy 12s zaman aşımı kullanmalı');
  assert.match(msKaynak, /istemciIptal\.abort\(\)/, 'kapanan istemci upstream isteğini iptal etmeli');
});

test('vekil.js: masaüstü etkinHavuz=6 ve 500/502/503/504 geçici hatada 350ms tek tekrar mevcut', async () => {
  const vekilKaynak = readFileSync(new URL('../src/providers/vekil.js', import.meta.url), 'utf8');
  assert.match(vekilKaynak, /isDesktop\)\s*\?\s*6\s*:\s*HAVUZ_BOYU/, 'masaüstü havuzu 6 olmalı');
  assert.match(vekilKaynak, /setTimeout\(r,\s*350\)/, 'geçici 5xx proxy hatasında 350ms retry olmalı');

  cihazKur();
  let cagri = 0;
  aktifFetch = async (girdi) => {
    const u = String(girdi);
    if (u.startsWith(LOKAL)) {
      cagri += 1;
      if (cagri === 1) return new Response('transient', { status: 502 });
      return new Response('RECOVERED', { status: 200 });
    }
    throw new Error(`beklenmeyen adres: ${u}`);
  };
  try {
    const r = await kopruFetch('https://hedef.example/retry-502');
    assert.equal(r.status, 200);
    assert.equal(await r.text(), 'RECOVERED');
    assert.equal(cagri, 2, '502 sonrası bir kez yerel köprüden tekrar denenmeli');
  } finally {
    cihazKaldir();
  }
});

test('saglayici-nobetci & workflow: tüm 38 canlı çekirdek kapsanır ve OTA manifesti birlikte yenilenir', () => {
  const nobetciKaynak = readFileSync(new URL('../tools/saglayici-nobetci.mjs', import.meta.url), 'utf8');
  const workflowKaynak = readFileSync(new URL('../.github/workflows/provider-health-monitor.yml', import.meta.url), 'utf8');
  const vekilKaynak = readFileSync(new URL('../src/providers/vekil.js', import.meta.url), 'utf8');

  for (const [ad, kayit] of KAYIT.entries()) {
    if (kayit.durum !== 'canli') continue;
    assert.match(nobetciKaynak, new RegExp(`\\b${ad}\\s*:`), `${ad} VARSAYILAN_TESTLER/SITE_ANAHTAR içinde olmalı`);
  }
  assert.match(nobetciKaynak, /cdn\.izlelan\.com\/domains\.json/, 'çoklu ayna kaynağı (izlelan) olmalı');
  assert.match(nobetciKaynak, /--include-closed/, 'kapalılar varsayılan olarak atlanmalı (--include-closed ile açılır)');
  assert.match(workflowKaynak, /node tools\/uzak-paket-uret\.mjs/, 'workflow public/alanlar.json değişince manifesti yenilemeli');
  assert.match(workflowKaynak, /public\/uzak-paket\/manifest\.json/, 'workflow manifest.json dosyasını da commit etmeli');
  assert.match(vekilKaynak, /otaPaketiGerektigindeYenile/, 'vekil.js hata/devre-kesici durumunda OTA manifesti tazelemeli');
});
