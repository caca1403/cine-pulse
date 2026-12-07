import test from 'node:test';
import assert from 'node:assert/strict';

import { tmdbBilgiTohumla } from '../src/providers/ortakCekirdek.js';
import {
  numaraliAdaylarUret,
  canliKokBul,
  kokOnbellekSifirla,
  getStreams as getPalladiumStreams,
} from '../src/providers/cekirdekler/palladium.js';
import { getStreams as getZirconiumStreams } from '../src/providers/cekirdekler/zirconium.js';
import { getStreams as getRhodiumStreams } from '../src/providers/cekirdekler/rhodium.js';

test('Palladium: numaraliAdaylarUret ileriye doğru hdfilmdelisi1..5.com + .one adayları üretir', () => {
  const adaylar = numaraliAdaylarUret('https://hdfilmdelisi1.com', 4);
  assert.deepEqual(adaylar, [
    'https://hdfilmdelisi1.com',
    'https://hdfilmdelisi2.com',
    'https://hdfilmdelisi3.com',
    'https://hdfilmdelisi4.com',
    'https://hdfilmdelisi5.com',
    'https://hdfilmdelisi.one',
  ]);
});

test('Palladium: numaralı domain rotasyonu ölü 1/2 atlar, 3. domaini seçer ve 127.0.0.1 proxy URL sızdırmaz', async () => {
  kokOnbellekSifirla();
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const u = String(input);
    if (u === 'https://hdfilmdelisi1.com/') return new Response('down', { status: 503 });
    if (u === 'https://hdfilmdelisi2.com/') return new Response('<title>Just a moment...</title>', { status: 403 });
    if (u === 'https://hdfilmdelisi3.com/') {
      const resp = new Response('<html><title>HDFilmDelisi</title>' + 'x'.repeat(1200) + '</html>', { status: 200 });
      Object.defineProperty(resp, 'url', { value: 'http://127.0.0.1:41234/api/proxy?url=https%3A%2F%2Fhdfilmdelisi3.com%2F' });
      return resp;
    }
    return new Response('not found', { status: 404 });
  };

  try {
    const kok = await canliKokBul(true);
    assert.equal(kok, 'https://hdfilmdelisi3.com');
  } finally {
    kokOnbellekSifirla();
    globalThis.fetch = origFetch;
  }
});

test('Palladium: çevrimdışı /api/search + /api/films + HLS 206 segment ile TR Dublaj çözer', async () => {
  kokOnbellekSifirla();
  tmdbBilgiTohumla({ tmdbId: '550', baslik: 'Dövüş Kulübü', orijinal: 'Fight Club', yil: 1999, tur: 'movie' });

  const master = [
    '#EXTM3U',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a0",NAME="Türkçe",LANGUAGE="tr",DEFAULT=YES,URI="tr.m3u8"',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a0",NAME="English",LANGUAGE="en",URI="en.m3u8"',
    '#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1920x1080,AUDIO="a0"',
    '1080p.m3u8',
  ].join('\n');
  const child = ['#EXTM3U', '#EXTINF:4.0,', 'seg0.ts'].join('\n');

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const u = String(input);
    if (u === 'https://hdfilmdelisi1.com/') {
      return new Response('<html><title>HDFilmDelisi</title>' + 'a'.repeat(1200) + '</html>', { status: 200 });
    }
    if (u.startsWith('https://hdfilmdelisi1.com/api/search?q=')) {
      return new Response(JSON.stringify({
        results: [{ slug: 'dovus-kulubu', baslik: 'Dövüş Kulübü', orijinalBaslik: 'Fight Club', yil: 1999 }],
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u === 'https://hdfilmdelisi1.com/api/films/dovus-kulubu') {
      return new Response(JSON.stringify({ slug: 'dovus-kulubu', imdbId: 'tt0137523' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (u === 'https://ha.vixolity.com/vs/tt0137523') {
      return new Response(master, { status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl' } });
    }
    if (u === 'https://ha.vixolity.com/vs/1080p.m3u8') {
      return new Response(child, { status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl' } });
    }
    if (u === 'https://ha.vixolity.com/vs/seg0.ts') {
      return new Response(new Uint8Array(64).fill(0x47), { status: 206, headers: { 'content-type': 'video/mp2t' } });
    }
    return new Response('not found', { status: 404 });
  };

  try {
    const streams = await getPalladiumStreams('550', 'movie', 1, 1);
    assert.equal(streams.length, 1);
    assert.equal(streams[0].name, 'Palladium');
    assert.equal(streams[0].trSes, true);
    assert.equal(streams[0].dilDurumu, 'dublaj');
    assert.equal(streams[0].isHls, true);
  } finally {
    kokOnbellekSifirla();
    globalThis.fetch = origFetch;
  }
});

test('Zirconium (SinemaCC): base64 data-vsrc -> player.filmizle.in securedLink -> 206 segment doğrular', async () => {
  tmdbBilgiTohumla({ tmdbId: '27205', baslik: 'Başlangıç', orijinal: 'Inception', yil: 2010, tur: 'movie' });

  const b64Iframe = Buffer.from('https://player.filmizle.in/video/abc123?lng=tur', 'utf8').toString('base64');
  const master = ['#EXTM3U', '#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1920x1080', 'v.m3u8'].join('\n');
  const child = ['#EXTM3U', '#EXTINF:4.0,', 's0.ts'].join('\n');

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const u = String(input);
    if (u === 'https://www.sinemacc.com/film/baslangic/') {
      return new Response(`<html><body>Türkçe Dublaj<iframe data-vsrc="${b64Iframe}"></iframe></body></html>`, { status: 200 });
    }
    if (u === 'https://player.filmizle.in/player/index.php?data=abc123&do=getVideo') {
      assert.equal(init.method, 'POST');
      return new Response(JSON.stringify({ securedLink: 'https://player.filmizle.in/cdn/hls/xyz/master.txt' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (u === 'https://player.filmizle.in/cdn/hls/xyz/master.txt') {
      return new Response(master, { status: 200 });
    }
    if (u === 'https://player.filmizle.in/cdn/hls/xyz/v.m3u8') {
      return new Response(child, { status: 200 });
    }
    if (u === 'https://player.filmizle.in/cdn/hls/xyz/s0.ts') {
      return new Response(new Uint8Array(64).fill(0x47), { status: 206 });
    }
    return new Response('not found', { status: 404 });
  };

  try {
    const streams = await getZirconiumStreams('27205', 'movie');
    assert.equal(streams.length, 1);
    assert.equal(streams[0].name, 'Zirconium');
    assert.equal(streams[0].trSes, true);
    assert.equal(streams[0].dilDurumu, 'dublaj');
    assert.equal(streams[0].headers.Referer, 'https://player.filmizle.in/');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Rhodium (DDizi): POST /arama/ -> /diziler/ -> /izle/ -> youtubei MP4 206 doğrular', async () => {
  tmdbBilgiTohumla({ tmdbId: '245914', baslik: 'Bahar', orijinal: 'Bahar', yil: 2024, tur: 'tv' });

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const u = String(input);
    if (u === 'https://www.ddizi.tel/arama/') {
      return new Response(
        '<div class="left_sidebar"><a href="/diziler/2037/bahar">Bahar</a></div><div class="right_sidebar"></div>',
        { status: 200 },
      );
    }
    if (u === 'https://www.ddizi.tel/diziler/2037/bahar') {
      return new Response(
        '<div class="left_sidebar"><a href="/izle/90001/bahar-1-bolum-izle.htm">Bahar 1. Bölüm</a></div>',
        { status: 200 },
      );
    }
    if (u === 'https://www.ddizi.tel/izle/90001/bahar-1-bolum-izle.htm') {
      return new Response(
        '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>',
        { status: 200 },
      );
    }
    if (u.startsWith('https://www.youtube.com/youtubei/v1/player')) {
      return new Response(JSON.stringify({
        streamingData: {
          formats: [{ url: 'https://rr1.googlevideo.com/videoplayback?id=1', mimeType: 'video/mp4', height: 720, qualityLabel: '720p' }],
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.startsWith('https://rr1.googlevideo.com/videoplayback')) {
      return new Response(new Uint8Array(64).fill(0x00), { status: 206, headers: { 'content-type': 'video/mp4' } });
    }
    return new Response('not found', { status: 404 });
  };

  try {
    const streams = await getRhodiumStreams('245914', 'tv', 1, 1);
    assert.equal(streams.length, 1);
    assert.equal(streams[0].name, 'Rhodium');
    assert.equal(streams[0].format, 'mp4');
    assert.equal(streams[0].trSes, true);
    assert.equal(streams[0].dilDurumu, 'dublaj');
    assert.equal(streams[0].quality, '720p');
  } finally {
    globalThis.fetch = origFetch;
  }
});
