import test from 'node:test';
import assert from 'node:assert/strict';

import { KAYIT } from '../src/providers/kayit.js';
import { ALANLAR, alanAdaylari } from '../src/providers/alanlar.js';
import { tmdbBilgiTohumla } from '../src/providers/ortakCekirdek.js';
import { getStreams } from '../src/providers/cekirdekler/vanadium.js';

function xorEncode(text, key) {
  let out = '';
  for (let i = 0; i < text.length; i++) {
    out += String.fromCharCode(text.charCodeAt(i) ^ key.charCodeAt(i % key.length));
  }
  return Buffer.from(out, 'latin1').toString('base64');
}

test('Vanadium: KAYIT ve ALANLAR sözleşmesine uygun kayıtlıdır', () => {
  const k = KAYIT.get('Vanadium');
  assert.ok(k, 'Vanadium KAYIT içinde olmalı');
  assert.equal(k.onek, 'sp_vanadium_');
  assert.equal(k.dosya, 'vanadium.js');
  assert.deepEqual(k.turler, ['movie', 'tv']);
  assert.equal(k.durum, 'canli');
  assert.equal(ALANLAR.Vanadium, 'https://www.hdfilmcehennemi.land');
  assert.ok(alanAdaylari('Vanadium').includes('https://www.hdfilmcehennemi.land'));
});

test('Vanadium: çevrimdışı TV dizi + SetPlay/FastPlay akışını TR Dublaj + VTT ile çözer', async () => {
  tmdbBilgiTohumla({
    tmdbId: '999001',
    imdbId: 'tt9990001',
    baslik: 'Ornek Dizi',
    orijinal: 'Example Show',
    yil: 2024,
    tur: 'tv',
  });

  const fastUrl = 'https://fastplay.mom/video/TestVid01';
  const key = 'secretkey';
  const payloadB64 = xorEncode(`${fastUrl}|extra`, key);
  const keyB64 = Buffer.from(key, 'latin1').toString('base64');

  const masterM3u8 = [
    '#EXTM3U',
    '#EXT-X-VERSION:4',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="İngilizce (Orijinal)",LANGUAGE="eng",DEFAULT=NO,URI="eng.txt"',
    '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="Türkçe",LANGUAGE="tur",DEFAULT=YES,URI="tur.txt"',
    '#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1920x1080,AUDIO="aud"',
    'video.m3u8',
  ].join('\n');

  const childM3u8 = [
    '#EXTM3U',
    '#EXTINF:4.0,',
    'seg0.ts',
  ].join('\n');

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const u = String(input);
    if (u === 'https://www.hdfilmcehennemi.land/') {
      return new Response('<html><title>HDFilmcehennemi</title>' + 'a'.repeat(1200) + '</html>', { status: 200 });
    }
    if (u.includes('/wp-json/stmovie/search/?keyword=Example%20Show') || u.includes('/wp-json/stmovie/search/?keyword=tt9990001')) {
      return new Response(JSON.stringify({
        101: {
          title: 'Example Show',
          url: 'https://www.hdfilmcehennemi.land/dizi/example-show-izle/',
          extra: { date: '2024' },
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u === 'https://www.hdfilmcehennemi.land/dizi/example-show-izle/') {
      return new Response(
        '<html><a href="https://www.hdfilmcehennemi.land/bolum/example-show-1-sezon-1-bolum-izle-2/">1x1</a></html>',
        { status: 200 },
      );
    }
    if (u === 'https://www.hdfilmcehennemi.land/bolum/example-show-1-sezon-1-bolum-izle-2/') {
      return new Response(
        `<script>window.videoAjax = { nonce: 'abc123' };</script>
         <a class="options2" data-post-id="555" data-player-name="SetPlay" data-part-key="turkcedublaj">SetPlay</a>`,
        { status: 200 },
      );
    }
    if (u === 'https://www.hdfilmcehennemi.land/wp-admin/admin-ajax.php') {
      assert.equal(init.method, 'POST');
      return new Response(JSON.stringify({
        success: true,
        data: { url: 'https://setplay.sbs/player/?t=tok123' },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (u === 'https://setplay.sbs/player/?t=tok123') {
      return new Response(`<script>SPG.cerceve("b2", "${payloadB64}", "${keyB64}");</script>`, { status: 200 });
    }
    if (u === fastUrl) {
      return new Response(
        `<script>window.SPG_A={"sp":"deadbeef1234","spT":1796320000};</script>
         <script>window.FSP={stream:"/manifests/TestVid01/master.txt",tracks:[{"file":"https://cdn.example.com/tr.vtt","label":"Türkçe","lang":"tur","kind":"captions"}],id:"TestVid01"};</script>`,
        { status: 200 },
      );
    }
    if (u === 'https://fastplay.mom/manifests/TestVid01/master.txt') {
      assert.ok(init.headers?.['X-Sp'], 'X-Sp başlığı gönderilmeli');
      return new Response(masterM3u8, { status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl' } });
    }
    if (u === 'https://fastplay.mom/manifests/TestVid01/video.m3u8') {
      return new Response(childM3u8, { status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl' } });
    }
    if (u === 'https://fastplay.mom/manifests/TestVid01/seg0.ts') {
      return new Response(new Uint8Array(64).fill(0x47), { status: 206, headers: { 'content-type': 'video/mp2t' } });
    }
    return new Response('not found', { status: 404 });
  };

  try {
    const streams = await getStreams('999001', 'tv', 1, 1);
    assert.equal(streams.length, 1);
    const s = streams[0];
    assert.equal(s.name, 'Vanadium');
    assert.equal(s.format, 'm3u8');
    assert.equal(s.isHls, true);
    assert.equal(s.trSes, true);
    assert.equal(s.trAltyazi, true);
    assert.equal(s.dilDurumu, 'dublaj');
    assert.equal(s.headers['X-Cp-Sp-Seed'], 'deadbeef1234');
    assert.equal(s.headers.Referer, 'https://fastplay.mom/');
    assert.equal(s.headers.Origin, 'https://fastplay.mom');
    assert.equal(s.subtitles.length, 1);
    assert.equal(s.subtitles[0].lang, 'tr');
  } finally {
    globalThis.fetch = origFetch;
  }
});
