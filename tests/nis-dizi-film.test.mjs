import test from 'node:test';
import assert from 'node:assert/strict';

import CryptoJS from '../src/vendor/crypto-js.js';
import praseodymium, { getStreams as prGetStreams } from '../src/providers/cekirdekler/praseodymium.js';
import neodymium, { getStreams as neGetStreams } from '../src/providers/cekirdekler/neodymium.js';
import promethium, { getStreams as pmGetStreams } from '../src/providers/cekirdekler/promethium.js';

function jsonRes(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function textRes(body, status = 200, url = '') {
  const r = new Response(body, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  if (url) Object.defineProperty(r, 'url', { value: url });
  return r;
}

test('sözleşme: Praseodymium, Neodymium ve Promethium default + named getStreams dışa aktarır', () => {
  assert.equal(typeof praseodymium, 'function');
  assert.equal(typeof prGetStreams, 'function');
  assert.equal(typeof neodymium, 'function');
  assert.equal(typeof neGetStreams, 'function');
  assert.equal(typeof promethium, 'function');
  assert.equal(typeof pmGetStreams, 'function');
});

test('Praseodymium: Hat A (/ara/oneri + data-pv + s.php) ve Hat B (CryptoJS AES) canlı doğrulamalı akış üretir, site adı sızdırmaz', async () => {
  const origFetch = globalThis.fetch;
  const parola = 'testKey1234567890';
  const icHtml = '<script>var src="https://cdn.ornek-yayin.test/v1/master.m3u8?aztsdxdevfqwea";</script>';
  const sifreliB64 = CryptoJS.AES.encrypt(icHtml, parola).toString();
  const ters = (s) => s.split('').reverse().join('');
  const hatBPlayerHtml = `<!doctype html><html><body><script>
    var _a = ("${ters(Buffer.from(sifreliB64, 'utf8').toString('base64'))}");
    var _0x1a2b = _746fefd0("${ters(Buffer.from(parola, 'utf8').toString('base64'))}");
  </script></body></html>`;

  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s.includes('api.themoviedb.org/3/tv/46786')) {
      return jsonRes({ name: 'Bates Motel', original_name: 'Bates Motel', first_air_date: '2013-03-18' });
    }
    if (s.includes('ddizibox.org/ara/oneri')) {
      return jsonRes({
        series: [{ title: 'Bates Motel', url: 'https://ddizibox.org/dizi/bates-motel' }],
      });
    }
    if (s === 'https://ddizibox.org/dizi/bates-motel/sezon-2/bolum-3') {
      return textRes('<div data-pv="pv123"></div><script src="https://pilav.test/assets/js/core.js"></script>');
    }
    if (s.startsWith('https://pilav.test/assets/js/s.php')) {
      const cfg = {
        stream: 'https://pilav.test/api/stream.php?v=abc',
        subs: [{ lang: 'tr', label: 'Türkçe Altyazı', src: 'https://pilav.test/api/sub.php?v=abc' }],
        audios: [{ lang: 'en', label: 'İngilizce' }],
      };
      return textRes(`<script>window.__PLAYER__ = ${JSON.stringify(cfg)};</script>`);
    }
    if (s === 'https://pilav.test/api/stream.php?v=abc') {
      return textRes('#EXTM3U\n#EXTINF:6.0,\nhttps://pilav.test/seg0.ts\n');
    }
    if (s === 'https://pilav.test/seg0.ts') {
      return new Response('TS', { status: 206 });
    }
    if (s === 'https://dizi89.life/dizi/bates-motel/sezon/2/bolum/3') {
      return textRes('<iframe src="https://oynatici.test/player/xyz123"></iframe>');
    }
    if (s === 'https://oynatici.test/player/xyz123') {
      return textRes(hatBPlayerHtml);
    }
    if (s === 'https://cdn.ornek-yayin.test/v1/master.m3u8') {
      return textRes('#EXTM3U\n#EXT-X-MEDIA:TYPE=SUBTITLES,LANGUAGE="tr",NAME="Türkçe"\n#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1280x720\n720p.m3u8\n');
    }
    if (s === 'https://cdn.ornek-yayin.test/v1/720p.m3u8') {
      return textRes('#EXTM3U\n#EXTINF:5.0,\nseg0.ts\n');
    }
    if (s === 'https://cdn.ornek-yayin.test/v1/seg0.ts') {
      return new Response('TS', { status: 206 });
    }
    return new Response('Not Found', { status: 404 });
  };

  try {
    const streams = await praseodymium('46786', 'tv', 2, 3);
    assert.equal(streams.length, 2);
    for (const st of streams) {
      assert.equal(st.name, 'Praseodymium');
      assert.ok(st.title.startsWith('Praseodymium ·'));
      assert.doesNotMatch(st.title, /dizibox|diziizle|dizi89|pilav/i);
      assert.equal(st.format, 'm3u8');
      assert.equal(st.isHls, true);
      assert.equal(st.isDirectVideo, true);
      assert.equal(st.oncedenDogrulandi, true);
    }
    assert.equal(streams[0].subtitles?.length, 1);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Praseodymium: Cloudflare engeli algılandığında sessizce atlar (bypass yok)', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s.includes('api.themoviedb.org/3/tv/46786')) {
      return jsonRes({ name: 'Bates Motel', original_name: 'Bates Motel' });
    }
    return textRes('<html><title>Just a moment...</title></html>', 403);
  };
  try {
    const streams = await praseodymium('46786', 'tv', 2, 3);
    assert.deepEqual(streams, []);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Neodymium: çoklu parça (Dublaj + Altyazı) ve yıl uyumlu klasik film akışı üretir, tv isteğini reddeder', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s.includes('api.themoviedb.org/3/movie/389')) {
      return jsonRes({ title: '12 Öfkeli Adam', original_title: '12 Angry Men', release_date: '1957-04-10' });
    }
    if (s.startsWith('https://siyahfilmizle.vip/?s=')) {
      return textRes('<div class="moviebox-item"><a href="https://siyahfilmizle.vip/12-kizgin-adam-izle/" title="12 Kızgın Adam 1957"></a></div>');
    }
    if (s === 'https://siyahfilmizle.vip/12-kizgin-adam-izle/') {
      return textRes('<a class="active">Türkçe Dublaj</a><a href="https://siyahfilmizle.vip/12-kizgin-adam-izle/2/">Part 2</a><iframe data-litespeed-src="//vidmoly.net/embed-aaa111.html"></iframe>');
    }
    if (s === 'https://siyahfilmizle.vip/12-kizgin-adam-izle/2/') {
      return textRes('<a class="active">Türkçe Altyazı</a><iframe data-litespeed-src="//vidmoly.net/embed-bbb222.html"></iframe>');
    }
    if (s === 'https://vidmoly.net/embed-aaa111.html') {
      return textRes('sources: [{file:"https://cdn.vm.test/dub/master.m3u8"}]');
    }
    if (s === 'https://vidmoly.net/embed-bbb222.html') {
      return textRes('sources: [{file:"https://cdn.vm.test/sub/master.m3u8"}]');
    }
    if (s.endsWith('master.m3u8')) {
      return textRes('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1500000,RESOLUTION=1280x720\nindex.m3u8\n');
    }
    if (s.endsWith('index.m3u8')) {
      return textRes('#EXTM3U\n#EXTINF:10.0,\nseg1.ts\n');
    }
    if (s.endsWith('seg1.ts')) {
      return new Response('TS', { status: 206 });
    }
    return new Response('Not Found', { status: 404 });
  };

  try {
    assert.deepEqual(await neodymium('46786', 'tv'), []);
    const streams = await neodymium('389', 'movie');
    assert.equal(streams.length, 2);
    assert.equal(streams[0].name, 'Neodymium');
    assert.equal(streams[0].trSes, true);
    assert.equal(streams[1].trAltyazi, true);
    for (const st of streams) {
      assert.doesNotMatch(st.title, /siyahfilm|vidmoly/i);
      assert.equal(st.isDirectVideo, true);
      assert.equal(st.oncedenDogrulandi, true);
    }
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Promethium: Çift Ses (LANGUAGE="tur") HLS akışı üretir, movie isteğini reddeder, site adı sızdırmaz', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s.includes('api.themoviedb.org/3/tv/1399')) {
      return jsonRes({ name: 'Game of Thrones', original_name: 'Game of Thrones', first_air_date: '2011-04-17' });
    }
    if (s.startsWith('https://dizilab.cc/?s=')) {
      return textRes('<a href="https://dizilab.cc/dizi/game-of-thrones-jc60-3145/" title="Game of Thrones"></a>');
    }
    if (s === 'https://dizilab.cc/dizi/game-of-thrones-jc60-3145/') {
      return textRes('<a href="https://dizilab.cc/bolum/game-of-thrones-1-sezon-1-bolum-lb1f-21117/">1. Bölüm</a>');
    }
    if (s === 'https://dizilab.cc/bolum/game-of-thrones-1-sezon-1-bolum-lb1f-21117/') {
      return textRes('<iframe src="https://ksdpictures.site/dzembed.php?id=uuid1"></iframe>');
    }
    if (s === 'https://ksdpictures.site/dzembed.php?id=uuid1') {
      return textRes('var file = "https://ksdpictures.site/dserv/uploads/1/master.m3u8";');
    }
    if (s === 'https://ksdpictures.site/dserv/uploads/1/master.m3u8') {
      return textRes('#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",LANGUAGE="tur",NAME="Turkish",URI="dub.m3u8"\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",LANGUAGE="eng",NAME="English",URI="orig.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=2048000,RESOLUTION=1280x720\n720p.m3u8\n');
    }
    if (s === 'https://ksdpictures.site/dserv/uploads/1/720p.m3u8') {
      return textRes('#EXTM3U\n#EXTINF:6.0,\nseg0.ts\n');
    }
    if (s === 'https://ksdpictures.site/dserv/uploads/1/seg0.ts') {
      return new Response('TS', { status: 206 });
    }
    return new Response('Not Found', { status: 404 });
  };

  try {
    assert.deepEqual(await promethium('1399', 'movie'), []);
    const streams = await promethium('1399', 'tv', 1, 1);
    assert.equal(streams.length, 1);
    assert.equal(streams[0].name, 'Promethium');
    assert.equal(streams[0].trSes, true);
    assert.equal(streams[0].dilDurumu, 'dublaj');
    assert.equal(streams[0].isDirectVideo, true);
    assert.equal(streams[0].oncedenDogrulandi, true);
    assert.doesNotMatch(streams[0].title, /dizilab|ksdpictures|yabancidizim/i);
  } finally {
    globalThis.fetch = origFetch;
  }
});
