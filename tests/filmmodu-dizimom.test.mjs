import test from 'node:test';
import assert from 'node:assert/strict';

import { getStreams as strontiumGetStreams } from '../src/providers/cekirdekler/strontium.js';
import { getStreams as yttriumGetStreams } from '../src/providers/cekirdekler/yttrium.js';

test('Strontium (FilmModu): Çift Ses HLS + VTT altyazı çözer ve çift-proxy sızıntısı yapmaz', async () => {
  const gercekFetch = globalThis.fetch;
  const masterUrl = 'https://play2.pilavyerplay.top/api/stream.php?v=abc123&token=t1';
  const altUrl = 'https://play2.pilavyerplay.top/api/stream.php?v=abc123&p=stream_v720%2Findex.m3u8&token=t1';
  const segUrl = 'https://pilavyer2.top/cdn/abc123/00000.txt?t=t1';

  globalThis.fetch = async (girdi) => {
    const u = String(girdi || '');
    if (u.includes('api.themoviedb.org/3/movie/550')) {
      return new Response(JSON.stringify({
        id: 550,
        title: 'Dövüş Kulübü',
        original_title: 'Fight Club',
        release_date: '1999-10-15',
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.includes('filmmodu.cafe/ara?q=')) {
      return new Response(
        '<a href="https://filmmodu.cafe/film/dovus-kulubu" class="group block"><div><h3>Dövüş Kulübü</h3></div></a>',
        { status: 200, headers: { 'content-type': 'text/html' } }
      );
    }
    if (u === 'https://filmmodu.cafe/film/dovus-kulubu') {
      return new Response(
        '<div data-pv="pv_token_1"></div><script src="https://play2.pilavyerplay.top/assets/js/core.js"></script>',
        { status: 200, headers: { 'content-type': 'text/html' } }
      );
    }
    if (u === 'https://play2.pilavyerplay.top/assets/js/s.php?s=pv_token_1') {
      return new Response(
        `window.__PLAYER__ = ${JSON.stringify({
          v: 'abc123',
          stream: masterUrl,
          subs: [{ lang: 'tr', label: 'Türkçe Altyazı', src: 'https://play2.pilavyerplay.top/subs/tr.vtt' }],
        })};`,
        { status: 200, headers: { 'content-type': 'text/html' } }
      );
    }
    if (u === masterUrl) {
      return new Response(
        '#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="g1",NAME="audio_1",DEFAULT=YES,LANGUAGE="tr",URI="a0.m3u8"\n#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="g1",NAME="audio_2",DEFAULT=NO,LANGUAGE="en",URI="a1.m3u8"\n#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720,AUDIO="g1"\n' + altUrl,
        { status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl' } }
      );
    }
    if (u === altUrl) {
      return new Response(`#EXTM3U\n#EXTINF:6.0,\n${segUrl}\n`, { status: 200 });
    }
    if (u === segUrl) {
      return new Response(new Uint8Array(64), { status: 206 });
    }
    return new Response('', { status: 404 });
  };

  try {
    const res = await strontiumGetStreams('550', 'movie', 1, 1);
    assert.equal(res.length, 1);
    assert.equal(res[0].url, masterUrl);
    assert.equal(res[0].trSes, true);
    assert.equal(res[0].trAltyazi, true);
    assert.equal(res[0].dilDurumu, 'dublaj');
    assert.equal(res[0].subtitles.length, 1);
    assert.equal(res[0].headers.Referer, 'https://play2.pilavyerplay.top/');
  } finally {
    globalThis.fetch = gercekFetch;
  }
});

test('Yttrium (DiziMom): TV dizisi çözer, altyazılı yayında trSes:false verir, movie türünde boş döner', async () => {
  const gercekFetch = globalThis.fetch;
  const mediaUrl = 'https://pilavyerplay.top/api/stream.php?v=bm1&token=t2';
  const segUrl = 'https://pilavyer2.top/cdn/bm1/00000.txt?t=t2';

  globalThis.fetch = async (girdi) => {
    const u = String(girdi || '');
    if (u.includes('api.themoviedb.org/3/tv/46786')) {
      return new Response(JSON.stringify({
        id: 46786,
        name: 'Bates Motel',
        original_name: 'Bates Motel',
        first_air_date: '2013-03-18',
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u.includes('ddizimom.biz/ara?q=')) {
      return new Response(
        '<a href="https://ddizimom.biz/dizi/bates-motel" class="group block"><div><h3>Bates Motel</h3></div></a>',
        { status: 200, headers: { 'content-type': 'text/html' } }
      );
    }
    if (u === 'https://ddizimom.biz/dizi/bates-motel/sezon-1/bolum-1') {
      return new Response('<div data-pv="pv_bates_1"></div>', { status: 200 });
    }
    if (u === 'https://pilavyerplay.top/assets/js/s.php?s=pv_bates_1') {
      return new Response(
        `window.__PLAYER__ = ${JSON.stringify({
          v: 'bm1',
          stream: mediaUrl,
          subs: [{ lang: 'tr', label: 'Türkçe Altyazı', src: 'https://pilavyerplay.top/subs/bm_tr.vtt' }],
        })};`,
        { status: 200 }
      );
    }
    if (u === mediaUrl) {
      return new Response(`#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6.0,\n${segUrl}\n`, { status: 200 });
    }
    if (u === segUrl) {
      return new Response(new Uint8Array(64), { status: 206 });
    }
    return new Response('', { status: 404 });
  };

  try {
    assert.deepEqual(await yttriumGetStreams('550', 'movie', 1, 1), []);
    const res = await yttriumGetStreams('46786', 'tv', 1, 1);
    assert.equal(res.length, 1);
    assert.equal(res[0].url, mediaUrl);
    assert.equal(res[0].trSes, false);
    assert.equal(res[0].trAltyazi, true);
    assert.equal(res[0].dilDurumu, 'altyazi');
    assert.equal(res[0].subtitles.length, 1);
  } finally {
    globalThis.fetch = gercekFetch;
  }
});
