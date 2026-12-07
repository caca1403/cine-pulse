import test from 'node:test';
import assert from 'node:assert/strict';

import {
  gercekAkisUrl,
  belgeselxDosyaCikar,
  dogusAkisSec,
  getStreams,
} from '../src/providers/cekirdekler/rhodium2.js';

test('Rhodium2: gercekAkisUrl loopback proxy sızıntısını engeller', () => {
  const hedef = 'https://cdn.example.com/belgesel/master.m3u8';
  assert.equal(gercekAkisUrl('http://127.0.0.1:4123/api/proxy?url=abc', hedef), hedef);
  assert.equal(gercekAkisUrl('http://localhost:3000/api/hls_proxy?url=abc', hedef), hedef);
  assert.equal(gercekAkisUrl('https://cdn2.example.com/final.m3u8', hedef), 'https://cdn2.example.com/final.m3u8');
});

test('Rhodium2: belgeselxDosyaCikar boş cid stublarını eler ve gerçek URL çıkarır', () => {
  const html = `
    [{ file: "https://belgeselx.com/video/belgeselx.php?cid=", label: "480p" },
     { file: "https:\\/\\/www.googleapis.com\\/drive\\/v3\\/files\\/ABC123?alt=media&key=K", label: "HD" }]
  `;
  assert.deepEqual(belgeselxDosyaCikar(html), [
    'https://www.googleapis.com/drive/v3/files/ABC123?alt=media&key=K',
  ]);
});

test('Rhodium2: dogusAkisSec geoblock akışını eler, gerçek HLS akışını seçer', () => {
  assert.equal(
    dogusAkisSec({ video: { data: { flavors: { hls: 'https://creative-p3.mncdn.com/smil:geoblock1_smil.smil/playlist.m3u8' } } } }),
    ''
  );
  assert.equal(
    dogusAkisSec({ video: { data: { flavors: { hls: 'https://dmax-vod.mncdn.com/altin/master.m3u8' } } } }),
    'https://dmax-vod.mncdn.com/altin/master.m3u8'
  );
});

test('Rhodium2: BelgeselX + DMAX + TLC birleşik akışlarını anonim Rhodium2 adıyla üretir', async () => {
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('belgeselx.com/ajax_search.php')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          results: [{ title: 'Cosmos Bir Uzay Serüveni', url: 'https://belgeselx.com/belgeseldizi/cosmos-bir-uzay-seruveni' }],
        }),
      };
    }
    if (u.includes('/belgeseldizi/cosmos-bir-uzay-seruveni')) {
      return { ok: true, status: 200, text: async () => '<a href="https://belgeselx.com/belgesel/cosmos-bir-uzay-seruveni?bolum=998">B1</a>' };
    }
    if (u.includes('/belgesel/cosmos-bir-uzay-seruveni?bolum=998')) {
      return { ok: true, status: 200, text: async () => 'bolumId: 998' };
    }
    if (u.includes('/video/data/new6.php?id=998')) {
      return { ok: true, status: 200, text: async () => 'file: "https:\\/\\/www.googleapis.com\\/drive\\/v3\\/files\\/X1?alt=media&key=K"' };
    }
    if (u.includes('googleapis.com/drive/v3/files/X1')) {
      return { ok: true, status: 206, url: u, headers: new Headers({ 'content-type': 'video/mp4' }) };
    }
    if (u.includes('dmax.com.tr/cosmos/1-sezon-1-bolum')) {
      return { ok: true, status: 200, url: u, text: async () => '<div data-video-code="EHD_111"></div>' };
    }
    if (u.includes('dmax.com.tr/player/info?referenceId=EHD_111')) {
      return { ok: true, status: 200, json: async () => ({ video: { data: { flavors: { hls: 'https://dmax-vod.mncdn.com/cosmos/master.m3u8' } } } }) };
    }
    if (u.includes('dmax-vod.mncdn.com/cosmos/master.m3u8')) {
      return { ok: true, status: 200, url: u, text: async () => '#EXTM3U\n#EXT-X-STREAM-INF:RESOLUTION=1920x1080\n1080.m3u8' };
    }
    return { ok: false, status: 404, url: u, text: async () => '', json: async () => ({}) };
  };

  const streams = await getStreams('Cosmos', 'tv', 1, 1, { fetchFn: mockFetch });
  assert.equal(streams.length, 2);
  assert.ok(streams.every((s) => s.name === 'Rhodium2' && s.trSes === true && s.dilDurumu === 'dublaj'));
  assert.ok(streams.every((s) => !/belgeselx|dmax|tlc/i.test(s.title)));
});
