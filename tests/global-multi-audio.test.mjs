import test from 'node:test';
import assert from 'node:assert/strict';

import { getStreams as getGermaniumStreams } from '../src/providers/cekirdekler/germanium.js';
import { getStreams as getArsenicStreams } from '../src/providers/cekirdekler/arsenic.js';

test('Germanium (VidMody): çevrimdışı film akışında TR Dublaj + TR Altyazı + 206 segment doğrular', async () => {
  const master = [
    '#EXTM3U',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud0",NAME="Türkçe",LANGUAGE="tr",DEFAULT=YES,URI="tr.m3u8"',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud0",NAME="English",LANGUAGE="en",DEFAULT=NO,URI="en.m3u8"',
    '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="sub0",NAME="Türkçe",LANGUAGE="tr",URI="tr.vtt.m3u8"',
    '#EXT-X-STREAM-INF:BANDWIDTH=4200000,RESOLUTION=1920x1080,AUDIO="aud0"',
    '1080p.m3u8',
  ].join('\n');
  const child = ['#EXTM3U', '#EXTINF:4.0,', 'seg0.ts'].join('\n');

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const u = String(input);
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
    const streams = await getGermaniumStreams('tt0137523', 'movie', 1, 1);
    assert.equal(streams.length, 1);
    const s = streams[0];
    assert.equal(s.name, 'Germanium');
    assert.equal(s.format, 'm3u8');
    assert.equal(s.isHls, true);
    assert.equal(s.trSes, true);
    assert.equal(s.trAltyazi, true);
    assert.equal(s.dilDurumu, 'dublaj');
    assert.equal(s.quality, '1080p');
    assert.equal(s.headers.Referer, 'https://ha.vixolity.com/');
    assert.equal(s.headers.Origin, 'https://ha.vixolity.com');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Arsenic (VixSrc): çevrimdışı dizi akışında /api/tv -> /embed -> masterPlaylist + TR Altyazı doğrular', async () => {
  const embedHtml = `
    <script>
      window.masterPlaylist = {
        params: { 'token': 'tok123', 'expires': '1900000000', 'asn': '' },
        url: 'https://vixsrc.to/playlist/742750'
      };
      window.canPlayFHD = true;
    </script>
  `;
  const master = [
    '#EXTM3U',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="English",LANGUAGE="eng",URI="eng.m3u8"',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="Italian",LANGUAGE="ita",URI="ita.m3u8"',
    '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="sub",NAME="Turkish",LANGUAGE="tur",URI="tur.m3u8"',
    '#EXT-X-STREAM-INF:BANDWIDTH=3500000,RESOLUTION=1920x1080,AUDIO="aud"',
    'variant.m3u8',
  ].join('\n');
  const child = ['#EXTM3U', '#EXTINF:4.0,', 'seg0.ts'].join('\n');

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const u = String(input);
    if (u === 'https://vixsrc.to/api/tv/46786/1/1') {
      return new Response(JSON.stringify({ src: '/embed/742750?token=abc' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (u === 'https://vixsrc.to/embed/742750?token=abc') {
      return new Response(embedHtml, { status: 200, headers: { 'content-type': 'text/html' } });
    }
    if (u.startsWith('https://vixsrc.to/playlist/742750?')) {
      assert.match(u, /token=tok123/);
      assert.match(u, /h=1/);
      return new Response(master, { status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl' } });
    }
    if (u === 'https://vixsrc.to/playlist/variant.m3u8') {
      return new Response(child, { status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl' } });
    }
    if (u === 'https://vixsrc.to/playlist/seg0.ts') {
      return new Response(new Uint8Array(64).fill(0x47), { status: 206, headers: { 'content-type': 'video/mp2t' } });
    }
    return new Response('not found', { status: 404 });
  };

  try {
    const streams = await getArsenicStreams('46786', 'tv', 1, 1);
    assert.equal(streams.length, 1);
    const s = streams[0];
    assert.equal(s.name, 'Arsenic');
    assert.equal(s.format, 'm3u8');
    assert.equal(s.isHls, true);
    assert.equal(s.trSes, false);
    assert.equal(s.trAltyazi, true);
    assert.equal(s.dilDurumu, 'altyazi');
    assert.equal(s.quality, '1080p');
    assert.equal(s.headers.Origin, 'https://vixsrc.to');
  } finally {
    globalThis.fetch = origFetch;
  }
});
