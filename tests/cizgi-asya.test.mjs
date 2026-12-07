import test from 'node:test';
import assert from 'node:assert/strict';

import {
  gercekAkisUrl as telluriumGercekAkisUrl,
  katalogAyristir,
  bolumYollariAyristir,
  medyaAdaylariAyristir,
  getStreams as getTelluriumStreams,
} from '../src/providers/cekirdekler/tellurium.js';

import {
  gercekAkisUrl as lanthanumGercekAkisUrl,
  firePlayerHashCikar,
  iframeCikar,
  eslesmeBul,
  getStreams as getLanthanumStreams,
} from '../src/providers/cekirdekler/lanthanum.js';

test('Tellurium: gercekAkisUrl loopback proxy sızıntısını engeller', () => {
  const hedef = 'https://cdn.example.com/vms/video_1080p.mp4';
  assert.equal(telluriumGercekAkisUrl('http://127.0.0.1:4123/api/proxy?url=abc', hedef), hedef);
  assert.equal(telluriumGercekAkisUrl('http://localhost:3000/api/hls_proxy?url=abc', hedef), hedef);
  assert.equal(telluriumGercekAkisUrl('https://cdn2.example.com/final.mp4', hedef), 'https://cdn2.example.com/final.mp4');
});

test('Tellurium: katalogAyristir metin ve alt-etiketli çocuk programlarını çıkarır', () => {
  const html = `
    <a href="/programlar/akinci"><span>Ak&#305;nc&#305;</span></a>
    <a href="https://www.minikacocuk.com.tr/programlar/harika-kanatlar"><img src="x.jpg" alt="Harika Kanatlar" /></a>
  `;
  const list = katalogAyristir(html, 'https://www.minikacocuk.com.tr');
  assert.equal(list.length, 2);
  assert.equal(list[0].slug, 'akinci');
  assert.equal(list[0].title, 'Akıncı');
  assert.equal(list[1].slug, 'harika-kanatlar');
  assert.equal(list[1].title, 'Harika Kanatlar');
});

test('Tellurium: medyaAdaylariAyristir fragmanları eler ve 1080p MP4 önceliklendirir', () => {
  const html = `
    https://cdn.example.com/fragman_1080p.mp4
    https://cdn.example.com/bolum_720p.m3u8
    https://cdn.example.com/bolum_1080p.mp4
  `;
  const adaylar = medyaAdaylariAyristir(html);
  assert.deepEqual(adaylar, [
    'https://cdn.example.com/bolum_1080p.mp4',
    'https://cdn.example.com/bolum_720p.m3u8',
  ]);
  assert.deepEqual(
    bolumYollariAyristir('<a href="/webtv/harika-kanatlar/bolum/harika-kanatlar-1-bolum">B1</a>', 'harika-kanatlar'),
    ['/webtv/harika-kanatlar/bolum/harika-kanatlar-1-bolum']
  );
});

test('Tellurium: /webtv boşsa /programlar üzerinden 206 MP4 akışı anonim Tellurium adıyla döner', async () => {
  const mockFetch = async (url) => {
    const u = String(url);
    if (u === 'https://www.minikago.com.tr/programlar') {
      return { ok: true, status: 200, text: async () => '' };
    }
    if (u === 'https://www.minikacocuk.com.tr/programlar') {
      return {
        ok: true,
        status: 200,
        text: async () => '<a href="/programlar/harika-kanatlar"><img alt="Harika Kanatlar" /></a>',
      };
    }
    if (u === 'https://www.minikacocuk.com.tr/webtv/harika-kanatlar') {
      return { ok: true, status: 200, text: async () => '<div>Henüz bölüm yok</div>' };
    }
    if (u === 'https://www.minikacocuk.com.tr/programlar/harika-kanatlar') {
      return {
        ok: true,
        status: 200,
        text: async () => '<a href="/webtv/harika-kanatlar/bolum/harika-kanatlar-1-bolum">1. Bölüm</a>',
      };
    }
    if (u === 'https://www.minikacocuk.com.tr/webtv/harika-kanatlar/bolum/harika-kanatlar-1-bolum') {
      return {
        ok: true,
        status: 200,
        text: async () => '<source src="https://cdn.example.com/harika_1080p.mp4" />',
      };
    }
    if (u === 'https://cdn.example.com/harika_1080p.mp4') {
      return { ok: true, status: 206, url: u, headers: new Headers({ 'content-type': 'video/mp4' }) };
    }
    return { ok: false, status: 404, url: u, text: async () => '' };
  };

  const streams = await getTelluriumStreams('Harika Kanatlar', 'tv', 1, 1, { fetchFn: mockFetch });
  assert.equal(streams.length, 1);
  assert.equal(streams[0].name, 'Tellurium');
  assert.equal(streams[0].format, 'mp4');
  assert.equal(streams[0].quality, '1080p');
  assert.equal(streams[0].trSes, true);
  assert.ok(!/minikago|minikacocuk/i.test(streams[0].title));
  assert.ok(!/minikago|minikacocuk/i.test(streams[0].displayName));
});

test('Lanthanum: gercekAkisUrl, firePlayerHashCikar ve iframeCikar yardımcıları doğru çalışır', () => {
  const hedef = 'https://cdn.example.com/hls/master.m3u8';
  assert.equal(lanthanumGercekAkisUrl('http://127.0.0.1:9000/api/proxy?u=1', hedef), hedef);
  assert.equal(
    firePlayerHashCikar('https://playerdkorea.xyz/player/index.php?data=aba54c23d97bf1321a4275e21d615112'),
    'aba54c23d97bf1321a4275e21d615112'
  );
  assert.equal(
    firePlayerHashCikar('https://dtpasn.asia/video/42fed7994ef3b051fc3e98315edd836f'),
    '42fed7994ef3b051fc3e98315edd836f'
  );
  const iframes = iframeCikar(`
    <iframe src="https://www.youtube.com/embed/abc"></iframe>
    <iframe data-src="https://playerdkorea.xyz/player/index.php?data=aba54c23d97bf1321a4275e21d615112"></iframe>
  `);
  assert.deepEqual(iframes, ['https://playerdkorea.xyz/player/index.php?data=aba54c23d97bf1321a4275e21d615112']);
  assert.deepEqual(
    eslesmeBul('<a href="https://asyafanatikleri.vip/film/train-to-busan-izlex">Train to Busan</a>', 'https://asyafanatikleri.vip', ['train to busan'], 'movie'),
    ['https://asyafanatikleri.vip/film/train-to-busan-izlex']
  );
});

test('Lanthanum: Asya dizisi akışlarını anonim Lanthanum adıyla ve 0-iframe ile üretir', async () => {
  const mockFetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('webdramaturkey2.com/arama/')) {
      return { ok: true, status: 200, text: async () => '<a href="https://webdramaturkey2.com/dizi/hidden-love">Hidden Love</a>' };
    }
    if (u === 'https://webdramaturkey2.com/dizi/hidden-love/1-sezon/1-bolum') {
      return { ok: true, status: 200, text: async () => '<button data-embed="101">Türkçe Altyazı</button>' };
    }
    if (u === 'https://webdramaturkey2.com/ajax/embed' && opts?.method === 'POST') {
      return { ok: true, status: 200, text: async () => '<iframe src="https://dtpasn.asia/video/42fed7994ef3b051fc3e98315edd836f"></iframe>' };
    }
    if (u.includes('dtpasn.asia/player/index.php?data=42fed7994ef3b051fc3e98315edd836f&do=getVideo')) {
      return { ok: true, status: 200, json: async () => ({ hls: true, videoSource: 'https://dtpasn.asia/cdn/hls/42fed799/master.txt' }) };
    }
    if (u === 'https://dtpasn.asia/cdn/hls/42fed799/master.txt') {
      return { ok: true, status: 200, url: u, text: async () => '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1000000\n720.m3u8' };
    }
    if (u.includes('asyafanatikleri.vip/?s=')) {
      return { ok: true, status: 200, text: async () => '<a href="https://asyafanatikleri.vip/dizi/hidden-love-izle">Hidden Love</a>' };
    }
    if (u === 'https://asyafanatikleri.vip/dizi/hidden-love-izle/sezon-1/bolum-1') {
      return { ok: true, status: 200, text: async () => '<iframe src="https://playerdkorea.xyz/player/index.php?data=aba54c23d97bf1321a4275e21d615112"></iframe>' };
    }
    if (u.includes('playerdkorea.xyz/player/index.php?data=aba54c23d97bf1321a4275e21d615112&do=getVideo')) {
      return { ok: true, status: 200, json: async () => ({ hls: true, videoSource: 'https://playerdkorea.xyz/cdn/hls/dead/master.txt' }) };
    }
    return { ok: false, status: 404, url: u, text: async () => '', json: async () => ({}) };
  };

  const streams = await getLanthanumStreams('Hidden Love', 'tv', 1, 1, { fetchFn: mockFetch });
  assert.equal(streams.length, 1);
  assert.equal(streams[0].name, 'Lanthanum');
  assert.equal(streams[0].format, 'm3u8');
  assert.equal(streams[0].isHls, true);
  assert.equal(streams[0].trAltyazi, true);
  assert.ok(!/webdrama|asyafanatik|asyawatch/i.test(streams[0].title));
  assert.ok(!/webdrama|asyafanatik|asyawatch/i.test(streams[0].displayName));
});

test('Lanthanum: Asya filmi (/film/) akışını anonim Lanthanum adıyla çözer', async () => {
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('asyafanatikleri.vip/?s=')) {
      return { ok: true, status: 200, text: async () => '<a href="https://asyafanatikleri.vip/film/train-to-busan-izlex">Train to Busan</a>' };
    }
    if (u === 'https://asyafanatikleri.vip/film/train-to-busan-izlex') {
      return { ok: true, status: 200, text: async () => '<iframe src="https://playerdkorea.xyz/video/0102678d1922799cf9122b3f103975f1"></iframe>' };
    }
    if (u.includes('playerdkorea.xyz/player/index.php?data=0102678d1922799cf9122b3f103975f1&do=getVideo')) {
      return { ok: true, status: 200, json: async () => ({ hls: true, videoSource: 'https://playerdkorea.xyz/cdn/hls/busan/master.txt' }) };
    }
    if (u === 'https://playerdkorea.xyz/cdn/hls/busan/master.txt') {
      return { ok: true, status: 200, url: u, text: async () => '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000\n1080.m3u8' };
    }
    return { ok: false, status: 404, url: u, text: async () => '', json: async () => ({}) };
  };

  const streams = await getLanthanumStreams('Train to Busan', 'movie', 1, 1, { fetchFn: mockFetch });
  assert.equal(streams.length, 1);
  assert.equal(streams[0].name, 'Lanthanum');
  assert.deepEqual(streams[0].etiketler, ['asya', 'film', 'movie']);
});
