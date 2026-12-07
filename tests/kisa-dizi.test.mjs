import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import fluorine, {
  baslikTemizle as flBaslikTemizle,
  kimlikAnahtari as flKimlikAnahtari,
  kimlikEslesirMi as flKimlikEslesirMi,
} from '../src/providers/cekirdekler/fluorine.js';
import cerium, {
  baslikTemizle as ceBaslikTemizle,
  kimlikEslesirMi as ceKimlikEslesirMi,
} from '../src/providers/cekirdekler/cerium.js';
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

test('baslikTemizle & cleanShortizleQuery: Dublaj/Altyazılı eklerini temizler', () => {
  for (const fn of [flBaslikTemizle, ceBaslikTemizle, cleanShortizleQuery]) {
    assert.equal(fn('Yanlış Adama Çattın (Dublaj)'), 'Yanlış Adama Çattın');
    assert.equal(fn('Yanlış Adama Çattın Türkçe Dublaj'), 'Yanlış Adama Çattın');
    assert.equal(fn('(Dublajlı) Ya Abim Kızarsa?'), 'Ya Abim Kızarsa?');
    assert.equal(fn('Kralın Gelini - Türkçe Dublajlı İzle'), 'Kralın Gelini');
    assert.equal(fn('Milyarder Koca Altyazılı'), 'Milyarder Koca');
    assert.equal(fn('Yerine Gelin · 95 Bölüm'), 'Yerine Gelin');
  }
});

test('kimlikEslesirMi: Dublaj/Altyazılı varyantlarını eşleştirir, kısmi eşleşmeyi reddeder', () => {
  assert.equal(flKimlikAnahtari('Yanlış Adama Çattın (Dublaj)'), 'yanlis adama cattin');
  assert.equal(flKimlikEslesirMi('Yanlış Adama Çattın', ['Yanlış Adama Çattın (Dublaj)']), true);
  assert.equal(flKimlikEslesirMi('Kraliçenin Kanı', ['Kral']), false);
  assert.equal(flKimlikEslesirMi('Lulu 2020', ['Lulu'], 2024), false);
  assert.equal(ceKimlikEslesirMi('(Dublajlı) Ya Abim Kızarsa?', ['Ya Abim Kızarsa? (Dublaj)']), true);
});

test('fluorine.getStreams: film türünde boş döner', async () => {
  const res = await fluorine('Yanlış Adama Çattın', 'movie', 1, 1);
  assert.deepEqual(res, []);
});

test('fluorine.getStreams: Dublaj başlıklı aramada temiz sorgu + dublajlı slug tercih eder, loopback reddeder', async () => {
  const seenUrls = [];
  await withMockFetch(async (url, opts = {}) => {
    const u = String(url);
    seenUrls.push(`${opts.method || 'GET'} ${u}`);

    if (opts.method === 'HEAD' && u.includes('/izle/dublajli-yanlis-adama-cattin')) {
      return new Response('', { status: 200 });
    }
    if (opts.method === 'HEAD') {
      return new Response('', { status: 404 });
    }
    if (u.includes('dramadizilerim1.com/izle/dublajli-yanlis-adama-cattin')) {
      return new Response(
        '<title>Yanlış Adama Çattın 1. Bölüm Türkçe Dublaj İzle | Drama Dizilerim</title><div data-episode-id="ep-123"></div>',
        { status: 200, headers: { 'Content-Type': 'text/html' } }
      );
    }
    if (u.includes('dramadizilerim1.com/api/playback?episodeId=ep-123')) {
      return new Response(JSON.stringify({
        kind: 'mp4',
        url: 'http://127.0.0.1:4193/api/proxy?url=bad',
        fallbackUrls: ['https://cdn.example.com/yanlis-adama-cattin-dub.mp4'],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (u === 'https://cdn.example.com/yanlis-adama-cattin-dub.mp4') {
      return new Response('mp4bytes', { status: 206, headers: { 'Content-Type': 'video/mp4' } });
    }
    if (u.includes('shortizle.net/arama/')) {
      return new Response('<html></html>', { status: 200, headers: { 'Content-Type': 'text/html' } });
    }
    return new Response('', { status: 404 });
  }, async () => {
    const res = await fluorine('Yanlış Adama Çattın (Dublaj)', 'tv', 1, 1);
    assert.equal(res.length, 1);
    assert.equal(res[0].name, 'Fluorine');
    assert.equal(res[0].url, 'https://cdn.example.com/yanlis-adama-cattin-dub.mp4');
    assert.equal(res[0].trSes, true);
    assert.equal(res[0].dilDurumu, 'dublaj');
    assert.equal(res[0].isDirectVideo, true);
    assert.ok(!seenUrls.some((s) => s.includes('shortizle.net/arama/?q=') && s.includes('Dublaj')));
  });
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

test('cerium.getStreams: film türünde boş döner, SDP + DramaPlus kaynaklarını doğrular ve CF/loopback dışlar', async () => {
  assert.deepEqual(await cerium('Ya Abim Kızarsa?', 'movie', 1, 1), []);

  await withMockFetch(async (url) => {
    const u = String(url);
    if (u === 'https://shortdizipal.com/api/titles') {
      return new Response(JSON.stringify([
        { id: 4429, name: '(Dublajlı) Ya Abim Kızarsa?', aliases: [], year: null, genre: 'Romantik' },
        { id: 9999, name: 'Test CF Drama', aliases: [], year: null, genre: 'Drama' },
      ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (u === 'https://shortdizipal.com/api/titles/4429') {
      return new Response(JSON.stringify({
        id: 4429,
        name: '(Dublajlı) Ya Abim Kızarsa?',
        episodes: [{
          number: 1,
          season: 1,
          episode_number: 1,
          sources: [{ provider: 'dramaboxv3', audio: 'tr', external: 'ref_abc' }],
        }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (u.startsWith('https://shortdizipal.com/api/play/4429/1?')) {
      return new Response(JSON.stringify({
        format: 'mp4',
        url: '/api/media/signed-token-123',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (u === 'https://shortdizipal.com/api/media/signed-token-123') {
      return new Response('mp4data', { status: 206, headers: { 'Content-Type': 'video/mp4' } });
    }
    if (u === 'https://api.dramaplus.tv/api/catalog') {
      return new Response(JSON.stringify([
        { id: 'ya-abim-kizarsa', title: 'Ya Abim Kızarsa?', lang: 'altyazi', badge: 'ALTYAZI' },
      ]), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (u === 'https://api.dramaplus.tv/api/series?id=ya-abim-kizarsa') {
      return new Response(JSON.stringify({
        series: {
          id: 'ya-abim-kizarsa',
          title: 'Ya Abim Kızarsa?',
          lang: 'altyazi',
          episodes: [{ num: 1, url: 'https://dizikisa.com/hls/ya-abim-kizarsa/1/index.m3u8' }],
        },
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (u === 'https://dizikisa.com/hls/ya-abim-kizarsa/1/index.m3u8') {
      return new Response('#EXTM3U\n#EXT-X-VERSION:3\n', {
        status: 200,
        headers: { 'Content-Type': 'application/vnd.apple.mpegurl' },
      });
    }
    return new Response('', { status: 404 });
  }, async () => {
    const res = await cerium('Ya Abim Kızarsa? (Dublaj)', 'tv', 1, 1);
    assert.equal(res.length, 2);
    assert.equal(res[0].name, 'Cerium');
    assert.equal(res[0].url, 'https://shortdizipal.com/api/media/signed-token-123');
    assert.equal(res[0].format, 'mp4');
    assert.equal(res[0].trSes, true);
    assert.equal(res[1].url, 'https://dizikisa.com/hls/ya-abim-kizarsa/1/index.m3u8');
    assert.equal(res[1].format, 'm3u8');
    assert.equal(res[1].trAltyazi, true);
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
