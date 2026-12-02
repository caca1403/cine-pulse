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
const { kopruFetch, kaynakTara } = await import('../src/providers/vekil.js');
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

test('Tier-1 / Tier-2 ayrımı: 18 hızlı çekirdek tier:1, 5 yavaş/CF çekirdek tier:2', () => {
  const tier1Beklenen = [
    'Zinc', 'Potassium', 'Titanium', 'Scandium', 'Calcium', 'Silicon',
    'Sulfur', 'Nitrogen', 'Oxygen', 'Iron', 'Chromium', 'Manganese',
    'Neon', 'Lithium', 'Sodium', 'Magnesium', 'Nickel', 'Cobalt',
  ];
  const tier2Beklenen = ['Boron', 'Aluminum', 'Argon', 'Fluorine', 'Copper'];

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
  assert.equal(KAYIT.size, tier1Beklenen.length + tier2Beklenen.length);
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
