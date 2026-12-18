import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  alanAdaylari,
  alanlariSifirla,
  alanYaniti,
  canliAlanlariYenile,
} from '../src/providers/alanlar.js';
import { KAYIT } from '../src/providers/kayit.js';
import { alanlarJsonGuncelle, argOku } from '../tools/saglayici-nobetci.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const KOK = path.resolve(__dirname, '..');

test('public/alanlar.json: 23 elementin tamamını geçerli şema ile içerir (Fluorine dahil)', () => {
  const raw = readFileSync(path.join(KOK, 'public/alanlar.json'), 'utf8');
  const veri = JSON.parse(raw);

  assert.equal(typeof veri.updatedAt, 'string');
  assert.ok(veri.updatedAt.length > 0);
  assert.equal(typeof veri.domains, 'object');

  const beklenenElementler = Object.keys(veri.domains);
  assert.ok(beklenenElementler.length >= 24);

  for (const el of beklenenElementler) {
    const kayit = veri.domains[el];
    assert.ok(kayit && typeof kayit === 'object', `${el} eksik`);
    assert.match(kayit.primary, /^https?:\/\/[^/]+$/, `${el}.primary geçerli origin olmalı`);
    assert.ok(Array.isArray(kayit.mirrors), `${el}.mirrors dizi olmalı`);
    for (const m of kayit.mirrors) {
      assert.match(m, /^https?:\/\/[^/]+$/, `${el} mirror geçerli origin olmalı`);
    }
  }

  assert.equal(veri.domains.Fluorine.primary, 'https://dramadizilerim1.com');
  assert.ok(veri.domains.Fluorine.mirrors.includes('https://dramadizilerim.com'));
});

test('canliAlanlariYenile: GitHub Raw alanlar.json en öncelikli kaynaktır ve ölü alanı iyileştirir', async () => {
  alanlariSifirla();
  try {
    const sahteFetch = async (u) => {
      const s = String(u);
      if (s.includes('raw.githubusercontent.com/caca1403/cine-pulse/main/public/alanlar.json')) {
        return {
          ok: true,
          json: async () => ({
            updatedAt: '2026-12-03T00:00:00.000Z',
            domains: {
              Lithium: {
                primary: 'https://sezonlukdizi99.com',
                mirrors: ['https://sezonlukdizi.cc'],
              },
            },
          }),
        };
      }
      if (s.includes('patr0nq')) {
        return { ok: true, text: async () => 'sezonlukdizi:https://sezonlukdizi-bayat.com' };
      }
      if (s.includes('/api/proxy?url=')) {
        const hedef = decodeURIComponent(s.split('url=')[1].split('&')[0] || '');
        if (hedef.startsWith('https://sezonlukdizi.cc')) return { status: 503, text: async () => 'down' };
        if (hedef.startsWith('https://sezonlukdizi99.com')) return { status: 200, text: async () => '<html>OK</html>' };
        if (hedef.startsWith('https://sezonlukdizi-bayat.com')) return { status: 200, text: async () => '<html>OK</html>' };
      }
      return { ok: false, status: 404 };
    };

    const n = await canliAlanlariYenile(sahteFetch);
    assert.ok(n >= 1);
    assert.equal(alanYaniti().domains.Lithium, 'https://sezonlukdizi99.com');
    assert.ok(alanAdaylari('Lithium').includes('https://sezonlukdizi.cc'));
  } finally {
    alanlariSifirla();
  }
});

test('canliAlanlariYenile: GitHub Raw kapalıysa yerel /alanlar.json yedeğinden iyileştirir', async () => {
  alanlariSifirla();
  try {
    const sahteFetch = async (u) => {
      const s = String(u);
      if (s === '/alanlar.json') {
        return {
          ok: true,
          json: async () => ({
            domains: {
              Fluorine: {
                primary: 'https://dramadizilerim2.com',
                mirrors: ['https://dramadizilerim1.com'],
              },
            },
          }),
        };
      }
      if (s.includes('/api/proxy?url=')) {
        const hedef = decodeURIComponent(s.split('url=')[1].split('&')[0] || '');
        if (hedef.startsWith('https://dramadizilerim1.com')) return { status: 503, text: async () => 'down' };
        if (hedef.startsWith('https://dramadizilerim2.com')) return { status: 200, text: async () => '<html>OK</html>' };
      }
      return { ok: false, status: 404 };
    };

    const n = await canliAlanlariYenile(sahteFetch);
    assert.equal(n, 1);
    assert.equal(alanYaniti().domains.Fluorine, 'https://dramadizilerim2.com');
  } finally {
    alanlariSifirla();
  }
});

test('canliAlanlariYenile: mevcut alan 204 veya 302 (boş gövde) döndürdüğünde yanlışlıkla ezilmez', async () => {
  alanlariSifirla();
  try {
    const sahteFetch = async (u) => {
      const s = String(u);
      if (s === '/alanlar.json') {
        return {
          ok: true,
          json: async () => ({
            domains: {
              Lithium: { primary: 'https://sezonlukdizi77.com', mirrors: [] },
              Boron: { primary: 'https://fullhdfilmizlesene77.com', mirrors: [] },
            },
          }),
        };
      }
      if (s.includes('/api/proxy?url=')) {
        const hedef = decodeURIComponent(s.split('url=')[1].split('&')[0] || '');
        if (hedef.startsWith('https://sezonlukdizi.cc')) return { status: 204, text: async () => '' };
        if (hedef.startsWith('https://www.fullhdfilmizlesene.now')) return { status: 302, text: async () => '' };
        return { status: 200, text: async () => '<html>OK</html>' };
      }
      return { ok: false, status: 404 };
    };

    const n = await canliAlanlariYenile(sahteFetch);
    assert.equal(n, 0);
    assert.equal(alanYaniti().domains.Lithium, 'https://sezonlukdizi.cc');
    assert.equal(alanYaniti().domains.Boron, 'https://www.fullhdfilmizlesene.now');
  } finally {
    alanlariSifirla();
  }
});

test('saglayici-nobetci: argOku --write-domains bayrağını boşluklu ve eşittirli okur', () => {
  assert.equal(argOku(['--write-domains', 'public/alanlar.json']).writeDomains, 'public/alanlar.json');
  assert.equal(argOku(['--write-domains=public/alanlar.json']).writeDomains, 'public/alanlar.json');
  assert.equal(argOku(['--strict']).writeDomains, '');
});

test('saglayici-nobetci: alanlarJsonGuncelle yalnız sağlıklı redirect değişimlerini yazar', () => {
  const baslangic = {
    updatedAt: '2026-12-01T00:00:00.000Z',
    domains: {
      Fluorine: { primary: 'https://dramadizilerim.com', mirrors: [] },
      Lithium: { primary: 'https://sezonlukdizi.cc', mirrors: [] },
      Boron: { primary: 'https://www.fullhdfilmizlesene.now', mirrors: [] },
    },
  };

  // Değişiklik yok → updatedAt korunur
  const ayni = alanlarJsonGuncelle(baslangic, [
    { id: 'Lithium', alanAdi: 'https://sezonlukdizi.cc', sonUrl: 'https://sezonlukdizi.cc/', kokDurum: 200, kokEngelTipi: '', durum: 'OK' },
  ]);
  assert.equal(ayni.degisti, false);
  assert.equal(ayni.veri.updatedAt, '2026-12-01T00:00:00.000Z');

  // Sağlıksız (SCHEMA_DRIFT / CF_CHALLENGE) redirect → yazılmaz
  const sagliksiz = alanlarJsonGuncelle(baslangic, [
    { id: 'Lithium', alanAdi: 'https://sezonlukdizi.cc', sonUrl: 'https://parked.example/', kokDurum: 200, kokEngelTipi: '', durum: 'SCHEMA_DRIFT' },
    { id: 'Boron', alanAdi: 'https://www.fullhdfilmizlesene.now', sonUrl: 'https://cf.example/', kokDurum: 403, kokEngelTipi: 'CF_CHALLENGE', durum: 'CF_CHALLENGE' },
  ]);
  assert.equal(sagliksiz.degisti, false);

  // Sağlıklı redirect → primary güncellenir, eski origin mirrors'a eklenir
  const guncel = alanlarJsonGuncelle(baslangic, [
    { id: 'Fluorine', alanAdi: 'https://dramadizilerim.com', sonUrl: 'https://dramadizilerim1.com/anasayfa', kokDurum: 200, kokEngelTipi: '', durum: 'OK' },
    { id: 'Lithium', alanAdi: 'https://sezonlukdizi.cc', sonUrl: 'https://sezonlukdizi.cc/', kokDurum: 200, kokEngelTipi: '', durum: 'OK' },
  ]);
  assert.equal(guncel.degisti, true);
  assert.equal(guncel.degisenler.length, 1);
  assert.equal(guncel.veri.domains.Fluorine.primary, 'https://dramadizilerim1.com');
  assert.deepEqual(guncel.veri.domains.Fluorine.mirrors, ['https://dramadizilerim.com']);
  assert.equal(guncel.veri.domains.Lithium.primary, 'https://sezonlukdizi.cc');
});

test('workflow: provider-health-monitor.yml contents:write ve koşullu commit içerir', () => {
  const yml = readFileSync(path.join(KOK, '.github/workflows/provider-health-monitor.yml'), 'utf8');
  assert.match(yml, /contents:\s*write/);
  assert.match(yml, /--write-domains\s+public\/alanlar\.json/);
  assert.match(yml, /git status --porcelain -- public\/alanlar\.json/);
  assert.match(yml, /git commit/);
  assert.match(yml, /git push/);
});
