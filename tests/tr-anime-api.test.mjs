import test from 'node:test';
import assert from 'node:assert/strict';

import { getStreams as molybdenumStreams } from '../src/providers/cekirdekler/molybdenum.js';
import { getStreams as rutheniumStreams } from '../src/providers/cekirdekler/ruthenium.js';

test('molybdenum (SonAnime): JSON API üzerinden 1080p/720p MP4 akışlarını çözer ve 206 ile doğrular', async () => {
  const sahteFetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('api.themoviedb.org')) {
      return new Response(JSON.stringify({ id: 1429, name: 'Attack on Titan', original_name: 'Shingeki no Kyojin', first_air_date: '2013-04-07' }), { status: 200 });
    }
    if (u.includes('/api/anime/search')) {
      return new Response(JSON.stringify([{ anime_id: 11896, anime_name: 'Attack on Titan', anime_year: '2013', anime_link: 'shingeki-no-kyojin' }]), { status: 200 });
    }
    if (u.includes('/api/anime/link/shingeki-no-kyojin')) {
      return new Response(JSON.stringify({
        tmdb_id: 1429,
        episodes: [{
          anime_season: 1,
          episode_number: 1,
          episode_link_1080: 'https://video.example/aot-1080.mp4',
          episode_link_720: 'https://video.example/aot-720.mp4',
          subtitles: [{ url: 'https://sub.example/tr.vtt', lang: 'tr', label: 'Türkçe' }],
        }],
      }), { status: 200 });
    }
    if (u.startsWith('https://video.example/')) {
      assert.equal(opts.headers?.Range, 'bytes=0-63');
      return new Response(new Uint8Array([0x00, 0x00, 0x00, 0x18]), { status: 206, headers: { 'content-type': 'video/mp4' } });
    }
    return new Response('404', { status: 404 });
  };

  const res = await molybdenumStreams('1429', 'tv', 1, 1, { fetchFn: sahteFetch });
  assert.equal(res.length, 2);
  assert.equal(res[0].name, 'Molybdenum');
  assert.equal(res[0].quality, '1080p');
  assert.equal(res[0].format, 'mp4');
  assert.equal(res[0].trAltyazi, true);
  assert.equal(res[0].dilDurumu, 'altyazi');
  assert.equal(res[0].subtitles?.[0]?.url, 'https://sub.example/tr.vtt');
});

test('ruthenium (SeiCode): JSON API + tau-video üzerinden MP4 akışını çözer ve HTML hatasını eler', async () => {
  const sahteFetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('api.themoviedb.org')) {
      return new Response(JSON.stringify({ id: 85937, name: 'Demon Slayer', original_name: 'Kimetsu no Yaiba', first_air_date: '2019-04-06' }), { status: 200 });
    }
    if (u.includes('/anime/search')) {
      return new Response(JSON.stringify([{ slug: 'demon-slayer-kimetsu-no-yaiba', english: 'Demon Slayer: Kimetsu no Yaiba', tmdbID: 85937 }]), { status: 200 });
    }
    if (u.endsWith('/anime/demon-slayer-kimetsu-no-yaiba')) {
      return new Response(JSON.stringify({
        seasons: [{
          season_number: 1,
          episodes: [{
            episode_number: 1,
            video_links: { 'tau-video.xyz': 'https://tau-video.xyz/embed/abc123' },
          }],
        }],
      }), { status: 200 });
    }
    if (u === 'https://tau-video.xyz/api/video/abc123') {
      return new Response(JSON.stringify({
        urls: [
          { label: '720p', url: 'https://cdn.example/720.mp4' },
          { label: '1080p', url: 'https://cdn.example/1080.mp4' },
        ],
      }), { status: 200 });
    }
    if (u === 'https://cdn.example/1080.mp4') {
      assert.equal(opts.headers?.Range, 'bytes=0-63');
      return new Response(new Uint8Array([0x00, 0x00]), { status: 206, headers: { 'content-type': 'video/mp4' } });
    }
    if (u === 'https://cdn.example/720.mp4') {
      return new Response('<html>blocked</html>', { status: 200, headers: { 'content-type': 'text/html' } });
    }
    return new Response('404', { status: 404 });
  };

  const res = await rutheniumStreams('85937', 'tv', 1, 1, { fetchFn: sahteFetch });
  assert.equal(res.length, 1);
  assert.equal(res[0].name, 'Ruthenium');
  assert.equal(res[0].quality, '1080p');
  assert.equal(res[0].url, 'https://cdn.example/1080.mp4');
  assert.equal(res[0].trAltyazi, true);
  assert.equal(res[0].dilDurumu, 'altyazi');
});
