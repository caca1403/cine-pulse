import test from 'node:test';
import assert from 'node:assert/strict';

import { getStreams as iodineStreams } from '../src/providers/cekirdekler/iodine.js';
import { getStreams as cesiumStreams } from '../src/providers/cekirdekler/cesium.js';

test('iodine (JetFilmizle): arama + /jetplayer + ok.ru HLS çözümünü TR Dublaj olarak döndürür', async () => {
  const sahteFetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('api.themoviedb.org')) {
      return new Response(JSON.stringify({ id: 550, imdb_id: 'tt0137523', title: 'Dövüş Kulübü', original_title: 'Fight Club', release_date: '1999-10-15' }), { status: 200 });
    }
    if (u.includes('/arama?q=')) {
      return new Response('<a href="https://jetfilmizle.eu/film/dovus-kulubu">Dövüş Kulübü (1999)</a>', { status: 200 });
    }
    if (u === 'https://jetfilmizle.eu/film/dovus-kulubu') {
      return new Response(`
        <input type="hidden" name="film_id" value="1276">
        <button class="player-source-btn" data-source-index="0" data-player-type="dublaj">OkRu</button>
      `, { status: 200 });
    }
    if (u === 'https://jetfilmizle.eu/jetplayer') {
      assert.equal(opts.method, 'POST');
      return new Response('<iframe src="//ok.ru/videoembed/4106650585647"></iframe>', { status: 200 });
    }
    if (u === 'https://ok.ru/videoembed/4106650585647') {
      const meta = JSON.stringify({ hlsManifestUrl: 'https://vd1.okcdn.ru/video.m3u8' });
      const dataOpts = JSON.stringify({ flashvars: { metadata: meta } }).replace(/"/g, '&quot;');
      return new Response(`<div data-options="${dataOpts}"></div>`, { status: 200 });
    }
    if (u === 'https://vd1.okcdn.ru/video.m3u8') {
      return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1920x1080\nhd.m3u8\n', { status: 200 });
    }
    return new Response('404', { status: 404 });
  };

  const res = await iodineStreams('550', 'movie', 1, 1, { fetchFn: sahteFetch });
  assert.equal(res.length, 1);
  assert.equal(res[0].name, 'Iodine');
  assert.equal(res[0].trSes, true);
  assert.equal(res[0].dilDurumu, 'dublaj');
  assert.equal(res[0].url, 'https://vd1.okcdn.ru/video.m3u8');
  assert.equal(res[0].quality, '1080p');
});

test('cesium (PuhuTV): __NEXT_DATA__ + DYG video_info API üzerinden doğrulanmış HLS döndürür', async () => {
  const sahteFetch = async (url) => {
    const u = String(url);
    if (u.includes('api.themoviedb.org')) {
      return new Response(JSON.stringify({ id: 71190, name: 'Fi', original_name: 'Fi', first_air_date: '2017-03-31' }), { status: 200 });
    }
    if (u === 'https://puhutv.com/fi-detay') {
      const nextData = {
        props: {
          pageProps: {
            details: {
              data: {
                seasons: [{ season_number: 1, episodes: [{ episode_number: 1, video_id: 'PUHU_TEST_1' }] }],
              },
            },
          },
        },
      };
      return new Response(`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(nextData)}</script>`, { status: 200 });
    }
    if (u.includes('dygvideo.dygdigital.com/api/video_info') && u.includes('PUHU_TEST_1')) {
      return new Response(JSON.stringify({ data: { flavors: { hls: 'https://dyg.example/master.m3u8' } } }), { status: 200 });
    }
    if (u === 'https://dyg.example/master.m3u8') {
      return new Response('#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1920x1080\nhd.m3u8\n', { status: 200 });
    }
    return new Response('404', { status: 404 });
  };

  const res = await cesiumStreams('71036', 'tv', 1, 1, { fetchFn: sahteFetch });
  assert.equal(res.length, 1);
  assert.equal(res[0].name, 'Cesium');
  assert.equal(res[0].trSes, true);
  assert.equal(res[0].dilDurumu, 'dublaj');
  assert.equal(res[0].url, 'https://dyg.example/master.m3u8');
  assert.equal(res[0].quality, '1080p');
});
