/* Kaynak SES TİPİ — TESPİTE dayalı (kullanıcı 2026-10-18):
   "otomatik yabancıysa Türkçe yok gibi yapma; orijinalse öyle, Türkçe altyazı
   varsa öyle, dublaj gerçekten dublaj olsun." Etiket, kaynak m3u8'inden çıkan
   trSes / trAltyazi bayraklarına (veya çekirdeğin isDual doğrulamasına) göre
   belirlenir; Türkçe iz yoksa 'ozgun' (Özgün Dil). Bu testler kuralı sabitler. */
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  sesTipiBul,
  sesTipiEtiketi,
  yerliKaynakMi,
  ciftDilKopyalari,
  ciftDilliMi,
  altyaziliKovasinaMi,
} from '../src/services/kaynak/providerAggregator.js';
import { normalizeEt } from '../src/providers/vekil.js';

test('yabancı + hiç Türkçe iz yok → Özgün Dil (sahte Altyazı değil)', () => {
  const yabanci = { id: 'sp_spiderman_1', streamUrl: 'https://cdn.example/1.m3u8' };
  assert.equal(yerliKaynakMi(yabanci), false);
  assert.equal(sesTipiBul(yabanci, 'dubbed'), 'ozgun');
  assert.equal(sesTipiBul(yabanci, 'subtitled'), 'ozgun');
});

test('yabancı + çekirdek isDual (Türkçe ses) → Dublaj', () => {
  assert.equal(sesTipiBul({ id: 'sp_x_1', isDual: true }, 'dubbed'), 'dublaj');
});

test('yabancı + trSes bayrağı → Dublaj', () => {
  assert.equal(sesTipiBul({ id: 'sp_x_2', trSes: true }, 'subtitled'), 'dublaj');
});

test('yabancı + trAltyazi bayrağı → Türkçe Altyazı', () => {
  assert.equal(sesTipiBul({ id: 'sp_x_3', trAltyazi: true }, 'ozgun'), 'altyazi');
});

test('ses hem altyazı hem dublaj izliyse dublaj önceliklidir', () => {
  assert.equal(sesTipiBul({ id: 'sp_x_4', trSes: true, trAltyazi: true }, 'dubbed'), 'dublaj');
});

test('bilinçli dublaj/altyazı kopyaları sonekinden belirlenir', () => {
  assert.equal(sesTipiBul({ id: 'sp_x_9_xd' }, 'ozgun'), 'dublaj');
  assert.equal(sesTipiBul({ id: 'sp_x_9_xs' }, 'ozgun'), 'altyazi');
});

test('yerli (Türk) kaynak kategoriye göre etiketlenir', () => {
  assert.equal(sesTipiBul({ id: 'sp_nickel_42', streamUrl: 'https://www.anizume.com/x.mp4' }, 'dubbed'), 'dublaj');
  assert.equal(sesTipiBul({ id: 'sp_nitrogen_7', streamUrl: 'https://dizibal.org/x.m3u8' }, 'subtitled'), 'altyazi');
  assert.equal(sesTipiBul({ id: 'ddz_abc', streamUrl: 'x.m3u8' }, 'dubbed'), 'dublaj');
});

test('etiket metinleri: üç durum, doğru karşılık', () => {
  assert.equal(sesTipiEtiketi('dublaj'), '🎙️ Türkçe Dublaj');
  assert.equal(sesTipiEtiketi('altyazi'), '💬 Orijinal + Altyazı');
  assert.equal(sesTipiEtiketi('ozgun'), '🌐 Özgün');
  assert.equal(sesTipiEtiketi(undefined), '🌐 Özgün');
});

test('eksik/bozuk kaynak çökmez → Özgün Dil', () => {
  assert.equal(sesTipiBul(null, 'dubbed'), 'ozgun');
  assert.equal(sesTipiBul(undefined), 'ozgun');
  assert.equal(yerliKaynakMi({}), false);
});

test('ciftDilKopyalari & ciftDilliMi: çift dilli yayınlar altyazılıya aynalanır, tekil TR dublaj aynalanmaz', () => {
  const ciftBayrak = { id: 'sp_neon_1', streamUrl: 'https://cdn.example/1.m3u8', trSes: true, trAltyazi: true };
  const cokluDiller = { id: 'sp_hydrogen_2', streamUrl: 'https://cdn.example/2.m3u8', trSes: true, diller: ['Türkçe', 'İngilizce'] };
  const baslikCift = { id: 'sp_argon_3', streamUrl: 'https://cdn.example/3.m3u8', title: 'Argon Sunucu 1 · Çift Ses (Türkçe + İngilizce)' };
  const tekDublaj = { id: 'sp_lithium_4', streamUrl: 'https://cdn.example/4.m3u8', trSes: true, trAltyazi: false, diller: ['tr'], title: 'Lithium Sunucu 1 · Türkçe Dublaj' };
  const zatenKopya = { id: 'sp_neon_1_xs', streamUrl: 'https://cdn.example/1.m3u8', isDual: true };

  assert.equal(ciftDilliMi(ciftBayrak), true);
  assert.equal(ciftDilliMi(cokluDiller), true);
  assert.equal(ciftDilliMi(baslikCift), true);
  assert.equal(ciftDilliMi(tekDublaj), false);

  const kopyalar = ciftDilKopyalari([ciftBayrak, cokluDiller, baslikCift, tekDublaj, zatenKopya], 'subtitled');
  assert.deepEqual(
    kopyalar.map((k) => ({ id: k.id, category: k.category })),
    [
      { id: 'sp_neon_1_xs', category: 'subtitled' },
      { id: 'sp_hydrogen_2_xs', category: 'subtitled' },
      { id: 'sp_argon_3_xs', category: 'subtitled' },
    ]
  );
});

test('altyaziliKovasinaMi: trSes=false, orijinal ve altyazı satırları subtitled kovasına girer', () => {
  assert.equal(altyaziliKovasinaMi({ trSes: false, title: 'Hydrogen Sunucu 1', url: 'https://x.example/a.m3u8' }), true);
  assert.equal(altyaziliKovasinaMi({ dilDurumu: 'dublaj', trSes: true, trAltyazi: true }), false);
  assert.equal(altyaziliKovasinaMi({ dilDurumu: 'orijinal' }), true);
  assert.equal(altyaziliKovasinaMi({ dilDurumu: 'altyazi' }), true);
  assert.equal(altyaziliKovasinaMi({ trSes: true, diller: ['tr'] }), false);
});

test('normalizeEt: tekil trSes isDual basmaz; çift sesli veya trAltyazi+trSes isDual taşır', () => {
  const kayit = { kodAdi: 'Hydrogen', onek: 'sp_hydrogen_' };
  const tekDub = normalizeEt({ url: 'https://x.example/dub.m3u8', trSes: true, diller: ['tr'] }, kayit);
  assert.equal(tekDub.trSes, true);
  assert.notEqual(tekDub.isDual, true);

  const ciftBayrak = normalizeEt({ url: 'https://x.example/dual1.m3u8', trSes: true, trAltyazi: true }, kayit);
  assert.equal(ciftBayrak.trSes, true);
  assert.equal(ciftBayrak.isDual, true);

  const cokluSes = normalizeEt({ url: 'https://x.example/dual2.m3u8', trSes: true, diller: ['Türkçe', 'English'] }, kayit);
  assert.equal(cokluSes.isDual, true);

  const duzYabanci = normalizeEt({ url: 'https://x.example/orig.m3u8', trSes: false }, kayit);
  assert.equal(duzYabanci.trSes, false);
});
