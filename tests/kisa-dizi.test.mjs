import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  cleanShortizleQuery,
  searchShortizle,
  fetchShortizleStream,
} from '../src/services/kaynak/shortizleScraper.js';

function withMockFetch(handler, fn) {
  const origFetch = globalThis.fetch;
  globalThis.fetch = handler;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      globalThis.fetch = origFetch;
    });
}

test('cleanShortizleQuery: Dublaj/Altyazılı eklerini temizler', () => {
  assert.equal(cleanShortizleQuery('Yanlış Adama Çattın (Dublaj)'), 'Yanlış Adama Çattın');
  assert.equal(cleanShortizleQuery('Yanlış Adama Çattın Türkçe Dublaj'), 'Yanlış Adama Çattın');
  assert.equal(cleanShortizleQuery('(Dublajlı) Ya Abim Kızarsa?'), 'Ya Abim Kızarsa?');
  assert.equal(cleanShortizleQuery('Kralın Gelini - Türkçe Dublajlı İzle'), 'Kralın Gelini');
  assert.equal(cleanShortizleQuery('Milyarder Koca Altyazılı'), 'Milyarder Koca');
  assert.equal(cleanShortizleQuery('Yerine Gelin · 95 Bölüm'), 'Yerine Gelin');
});

test('shortizleScraper: searchShortizle sorgudaki (Dublaj) ekini temizler, fetchShortizleStream MP4 ve HLS doğrular', async () => {
  const queries = [];
  await withMockFetch(async (url) => {
    const u = String(url);
    if (u.includes('shortizle.net/arama/')) {
      queries.push(u);
      return new Response(
        `<a href="https://shortizle.net/mahkum-gelin/"><img src="/p.jpg" alt="p"><h3>Mahkûm Gelin</h3></a>`,
        { status: 200, headers: { 'Content-Type': 'text/html' } }
      );
    }
    if (u.includes('shortizle.net/mahkum-gelin/1/')) {
      return new Response(
        `<html><video src="https://shortizle.net/media/1/ep/1-mahkum-gelin.mp4"></video></html>`,
        { status: 200, headers: { 'Content-Type': 'text/html' } }
      );
    }
    if (u === 'https://shortizle.net/media/1/ep/1-mahkum-gelin.mp4') {
      return new Response('mp4data', { status: 206, headers: { 'Content-Type': 'video/mp4' } });
    }
    return new Response('', { status: 404 });
  }, async () => {
    const list = await searchShortizle('Mahkûm Gelin (Dublaj)');
    assert.equal(list.length, 1);
    assert.equal(list[0].slug, 'mahkum-gelin');
    assert.ok(queries[0].endsWith('/arama/?q=Mahk%C3%BBm%20Gelin'));

    const st = await fetchShortizleStream('sz_mahkum-gelin', 1, 1);
    assert.ok(st);
    assert.equal(st.streamUrl, 'https://shortizle.net/media/1/ep/1-mahkum-gelin.mp4');
    assert.equal(st.isHls, false);
  });
});

test('kısa dizi / Dora "yanıt vermiyor" bekleme penceresi (+8-10s uzatılmış tolerans)', () => {
  const playerSrc = fs.readFileSync(path.resolve('src/components/player/PlayerModal.js'), 'utf8');
  assert.match(playerSrc, /agNudgeGecikmeMs\s*=\s*playerVariant\s*===\s*'short-drama'\s*\?\s*18000\s*:\s*9000/);
  assert.match(playerSrc, /playerVariant\s*===\s*'short-drama'\s*\?\s*45\s*:\s*35/);
  assert.match(playerSrc, /maxKararDeneme\s*=\s*playerVariant\s*===\s*'short-drama'\s*\?\s*20\s*:\s*16/);

  const doraSrc = fs.readFileSync(path.resolve('src/services/kaynak/dramalarScraper.js'), 'utf8');
  assert.match(doraSrc, /options\.timeout\s*\|\|\s*14000/);
});
