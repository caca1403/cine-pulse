import test from 'node:test';
import assert from 'node:assert/strict';

import { getStreams as zincGetStreams } from '../src/providers/cekirdekler/zinc.js';

test('Zinc (RecTV): kopruFetch /api/proxy r.url sızıntısını engeller (çift proxy oluşmaz)', async () => {
  const gercekFetch = globalThis.fetch;
  const cdnUrl = 'https://load.prectv63.lol/hls/10/cdn32/test.mp4/index.m3u8?expires=1796342400&sig=abc';
  const proxyUrl = `http://127.0.0.1:45985/api/proxy?url=${encodeURIComponent(cdnUrl)}`;

  globalThis.fetch = async (girdi) => {
    const u = String(girdi || '');
    if (u.includes('api.themoviedb.org/3/movie/550')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 550,
          title: 'Dövüş Kulübü',
          original_title: 'Fight Club',
          release_date: '1999-10-15',
        }),
      };
    }
    if (u.includes('/api/attest/nonce')) {
      return { ok: true, status: 200, json: async () => ({ nonce: 'n1' }) };
    }
    if (u.includes('/api/search/')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          posters: [{
            id: 656,
            title: 'Dövüş Kulübü - Fight Club',
            type: 'movie',
            year: 1999,
            sources: [{ id: 1, title: 'Türkçe Dublaj', quality: 'HD', type: 'm3u8', url: cdnUrl }],
          }],
        }),
      };
    }
    if (u === cdnUrl) {
      // Gerçek uygulamada vekil.js kopruFetch Response.url olarak yerel /api/proxy adresini döndürür
      return {
        ok: true,
        status: 206,
        url: proxyUrl,
        headers: { get: () => 'application/vnd.apple.mpegurl' },
        text: async () => '#EXTM3U\n#EXT-X-TARGETDURATION:6\n',
      };
    }
    return { ok: false, status: 404, text: async () => '' };
  };

  try {
    const sonuc = await zincGetStreams('550', 'movie', 1, 1);
    assert.equal(sonuc.length, 1);
    assert.equal(sonuc[0].url, cdnUrl, 'çıktı URLsi /api/proxy yerine ham CDN URLsi olmalı');
    assert.equal(sonuc[0].trSes, true);
    assert.equal(sonuc[0].dilDurumu, 'dublaj');
    assert.equal(sonuc[0].headers['User-Agent'], 'googleusercontent');
  } finally {
    globalThis.fetch = gercekFetch;
  }
});

test('Zinc (RecTV): TV dizisinde /api/season/by/serie üzerinden Türkçe Dublaj akışı çözer', async () => {
  const gercekFetch = globalThis.fetch;
  const cdnUrl = 'https://load.prectv63.lol/hls/10/cdn32/bb_s1e1.mp4/index.m3u8';

  globalThis.fetch = async (girdi) => {
    const u = String(girdi || '');
    if (u.includes('api.themoviedb.org/3/tv/1396')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: 1396,
          name: 'Breaking Bad',
          original_name: 'Breaking Bad',
          first_air_date: '2008-01-20',
        }),
      };
    }
    if (u.includes('/api/attest/nonce')) {
      return { ok: true, status: 200, json: async () => ({ nonce: 'n2' }) };
    }
    if (u.includes('/api/search/')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          posters: [{ id: 183, title: 'Breaking Bad', type: 'serie', year: 2008 }],
        }),
      };
    }
    if (u.includes('/api/season/by/serie/183/')) {
      return {
        ok: true,
        status: 200,
        json: async () => ([{
          title: '1. Sezon',
          episodes: [{
            title: '1. Bölüm',
            sources: [{ id: 5538, title: 'Türkçe Dublaj', type: 'm3u8', url: cdnUrl }],
          }],
        }]),
      };
    }
    if (u === cdnUrl) {
      return {
        ok: true,
        status: 206,
        url: cdnUrl,
        headers: { get: () => 'application/vnd.apple.mpegurl' },
        text: async () => '#EXTM3U\n#EXT-X-TARGETDURATION:6\n',
      };
    }
    return { ok: false, status: 404, text: async () => '' };
  };

  try {
    const sonuc = await zincGetStreams('1396', 'tv', 1, 1);
    assert.equal(sonuc.length, 1);
    assert.equal(sonuc[0].url, cdnUrl);
    assert.equal(sonuc[0].trSes, true);
  } finally {
    globalThis.fetch = gercekFetch;
  }
});
