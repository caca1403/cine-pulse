/* ==========================================================================
   CinePulse — Uzak Manifest OTA (uzakPaket.js) Birim Testleri (Ağsız)
   ========================================================================== */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  kanonikJson,
  sha256Hex,
  manifestDogrula,
  uzakPaketiYukle,
  uzakSaglayiciKayitlari,
  uzakSaglayicilariTohumla,
  paketDurumu,
  uzakPaketSifirla,
  paketiKaydet,
  otaPaketiGerektigindeYenile,
} from '../src/providers/uzakPaket.js';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function ornekManifest(domains, providers = []) {
  return {
    schemaVersion: 1,
    generatedAt: '2026-12-03T19:00:00.000Z',
    providerBaseUrl: 'https://cdn.example/nuvio',
    domainsSha256: await sha256Hex(kanonikJson(domains)),
    domains,
    providers,
  };
}

test('public/uzak-paket/manifest.json: geçerli şema, SHA-256 ve public/alanlar.json eşleşmesi', async () => {
  const manifest = JSON.parse(readFileSync(path.join(KOK, 'public/uzak-paket/manifest.json'), 'utf8'));
  const alanlar = JSON.parse(readFileSync(path.join(KOK, 'public/alanlar.json'), 'utf8'));

  const dogrula = await manifestDogrula(manifest);
  assert.equal(dogrula.ok, true, `manifest geçersiz: ${dogrula.neden}`);
  assert.equal(Object.keys(manifest.domains).length, Object.keys(alanlar.domains).length);

  for (const p of manifest.providers) {
    const icerik = readFileSync(path.join(KOK, 'public/nuvio-builtin', p.filename), 'utf8');
    const hash = await sha256Hex(icerik);
    assert.equal(hash, p.sha256, `${p.filename} SHA-256 uyuşmalı`);
  }
});

test('manifestDogrula: kurcalanmış domains hash uyuşmazlığını reddeder', async () => {
  const m = await ornekManifest({ Gallium: { primary: 'https://diziroom.com', mirrors: [] } });
  m.domains.Gallium.primary = 'https://evil.example';
  const r = await manifestDogrula(m);
  assert.equal(r.ok, false);
  assert.equal(r.neden, 'domains-hash-uyusmazligi');
});

test('uzakSaglayicilariTohumla: yalnız SHA-256 doğrulanan modülü tohumlar, kurcalananı reddeder', async () => {
  const iyiKod = 'module.exports.getStreams = async () => [];';
  const iyiHash = await sha256Hex(iyiKod);
  const kotuHash = await sha256Hex('beklenen orijinal kod');

  const manifest = await ornekManifest(
    { Gallium: { primary: 'https://diziroom.com', mirrors: [] } },
    [
      { id: 'ota-iyi', name: 'Iyi', filename: 'providers/iyi.js', sha256: iyiHash, enabled: true },
      { id: 'ota-kotu', name: 'Kotu', filename: 'providers/kotu.js', sha256: kotuHash, enabled: true },
    ],
  );

  const tohumlar = new Map();
  const sahteMotor = { kodTohumla: (url, kod) => tohumlar.set(url, kod) };
  const sahteFetch = async (url) => ({
    ok: true,
    status: 200,
    text: async () => (url.includes('iyi.js') ? iyiKod : 'KURCALANMIS_KOD'),
  });

  const res = await uzakSaglayicilariTohumla(manifest, { fetchFn: sahteFetch, motor: sahteMotor });
  assert.equal(res.tohumlanan, 1);
  assert.equal(res.reddedilen.length, 1);
  assert.equal(res.reddedilen[0].id, 'ota-kotu');
  assert.equal(res.reddedilen[0].neden, 'sha256-uyusmazligi');
  assert.equal(tohumlar.size, 1);
});

test('uzakPaketiYukle: uzak düşerse yerele düşer, ikisi de bozuksa son çalışan pakete rollback yapar', async () => {
  uzakPaketSifirla();
  const iyiManifest = await ornekManifest({ Gallium: { primary: 'https://diziroom.com', mirrors: [] } });

  // 1) Uzak 503 → yerel 200 fallback
  const guncellenen = {};
  const r1 = await uzakPaketiYukle({
    zorla: true,
    fetchFn: async (url) => {
      if (url.includes('raw.githubusercontent.com')) return { ok: false, status: 503 };
      return { ok: true, status: 200, json: async () => iyiManifest };
    },
    onAlanGuncelle: (kod, bilgi) => { guncellenen[kod] = bilgi.primary; },
  });
  assert.equal(r1.ok, true);
  assert.equal(r1.kaynak, 'yerel');
  assert.equal(guncellenen.Gallium, 'https://diziroom.com');

  // 2) Sonraki zorla yenilemede hem uzak kurcalanmış hem yerel 500 → rollback!
  const bozukManifest = { ...iyiManifest, domains: { Gallium: { primary: 'https://bozuk.test', mirrors: [] } } };
  paketiKaydet(iyiManifest, 'yerel');
  const r2 = await uzakPaketiYukle({
    zorla: true,
    fetchFn: async (url) => {
      if (url.includes('raw.githubusercontent.com')) return { ok: true, status: 200, json: async () => bozukManifest };
      return { ok: false, status: 500 };
    },
  });
  assert.equal(r2.ok, true);
  assert.equal(r2.kaynak, 'rollback');
  assert.equal(r2.manifest.domains.Gallium.primary, 'https://diziroom.com');
  assert.equal(paketDurumu().kaynak, 'rollback');
});

test('uzakSaglayiciKayitlari: nuvio-depo sözleşmesine uygun kayıt üretir', async () => {
  const hash = await sha256Hex('code');
  const m = await ornekManifest({}, [
    { id: 'ota-popwatch', name: 'PopWatch', filename: 'providers/popwatch.js', sha256: hash, supportedTypes: ['movie', 'tv'], contentLanguage: ['tr'], enabled: true },
    { id: 'ota-kapali', name: 'Kapali', filename: 'providers/kapali.js', sha256: hash, enabled: false },
  ]);
  const kayit = uzakSaglayiciKayitlari(m);
  assert.equal(kayit.aile, 'nuvio-depo');
  assert.equal(kayit.scrapers.length, 1);
  assert.equal(kayit.scrapers[0].id, 'ota-popwatch');
});

test('otaPaketiGerektigindeYenile: cooldown içinde ikinci kez ağa çıkmaz ve file:// yerel yolu çözer', async () => {
  uzakPaketSifirla();
  const iyiManifest = await ornekManifest({ Gallium: { primary: 'https://diziroom.com', mirrors: [] } });
  const prevDoc = globalThis.document;
  globalThis.document = { baseURI: 'file:///C:/CinePulse/resources/app/dist/index.html' };

  let cagri = 0;
  const gorulenUrl = [];
  const sahteFetch = async (url) => {
    cagri += 1;
    gorulenUrl.push(String(url));
    if (String(url).includes('raw.githubusercontent.com')) return { ok: false, status: 503 };
    return { ok: true, status: 200, json: async () => iyiManifest };
  };

  try {
    const r1 = await otaPaketiGerektigindeYenile({ zorla: true, fetchFn: sahteFetch });
    assert.equal(r1.ok, true);
    assert.equal(r1.kaynak, 'yerel');
    assert.ok(gorulenUrl.includes('file:///C:/CinePulse/resources/app/dist/uzak-paket/manifest.json'), 'file:// altında göreli uzak-paket yolu çözülmeli');

    const oncekiCagri = cagri;
    const r2 = await otaPaketiGerektigindeYenile({ zorla: true, fetchFn: sahteFetch });
    assert.equal(r2.atlandi, true);
    assert.equal(r2.kaynak, 'cooldown');
    assert.equal(cagri, oncekiCagri, 'cooldown içinde yeni fetch atılmamalı');
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    uzakPaketSifirla();
  }
});
