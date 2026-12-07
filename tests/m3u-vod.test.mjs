import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getStreams,
  m3uAyristir,
  m3uOnbelleginiTemizle,
} from '../src/providers/cekirdekler/rubidium.js';

const ORNEK_M3U = `#EXTM3U
#EXTINF:0 type="video" group-title="✨IMDb Top Rated✨",🌟8.8-Dövüş Kulübü:Fight Club-Dram(1999)
https://ha.vixolity.com/vs/tt0137523/
#EXTINF:0 type="video" group-title="✨YABANCI✨",Ölü Kaynak (1999)
https://dead.example/vs/tt0137523/
#EXTINF:0 type="video" tvg-language="TR" group-title="⚡DİZİ⚡",Örnek Dizi S01E01 Türkçe Dublaj
https://cdn.example/ornek-s1e1-tr.m3u8
#EXTINF:0 type="video" tvg-language="EN" group-title="⚡DİZİ⚡",Örnek Dizi S01E02 Türkçe Altyazı
https://cdn.example/ornek-s1e2-sub.m3u8
`;

test('m3uAyristir: IMDb, yıl ve SxxExx bilgisini doğru çıkarır', () => {
  const kayitlar = m3uAyristir(ORNEK_M3U);
  assert.equal(kayitlar.length, 4);
  assert.equal(kayitlar[0].imdbId, 'tt0137523');
  assert.equal(kayitlar[0].yil, 1999);
  assert.equal(kayitlar[2].sezon, 1);
  assert.equal(kayitlar[2].bolum, 1);
  assert.equal(kayitlar[3].sezon, 1);
  assert.equal(kayitlar[3].bolum, 2);
});

test('rubidium: ölü linki eler, canlı çoklu-ses TR dublajı döndürür ve TTL önbelleği kullanır', async () => {
  m3uOnbelleginiTemizle();
  let m3uFetchSayisi = 0;

  const sahteFetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.endsWith('/liste.m3u')) {
      m3uFetchSayisi += 1;
      return new Response(ORNEK_M3U, { status: 200 });
    }
    if (u === 'https://dead.example/vs/tt0137523/') {
      return new Response('<html>Website Access Blocked</html>', { status: 403 });
    }
    if (u === 'https://ha.vixolity.com/vs/tt0137523/') {
      return new Response([
        '#EXTM3U',
        '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a0",NAME="Türkçe",LANGUAGE="tr",URI="https://ha.vixolity.com/a1.m3u8"',
        '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a0",NAME="English",LANGUAGE="en",URI="https://ha.vixolity.com/a2.m3u8"',
        '#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1920x1080',
        'https://ha.vixolity.com/v1.m3u8',
      ].join('\n'), { status: 200 });
    }
    if (u === 'https://ha.vixolity.com/v1.m3u8') {
      return new Response('#EXTM3U\n#EXTINF:4,\nhttps://ha.vixolity.com/seg0.ts\n', { status: 200 });
    }
    if (u === 'https://ha.vixolity.com/seg0.ts') {
      assert.equal(opts.headers?.Range, 'bytes=0-1023');
      return new Response(new Uint8Array([0x47, 0x40, 0x00, 0x10]), {
        status: 206,
        headers: { 'content-type': 'video/mp2t' },
      });
    }
    return new Response('not found', { status: 404 });
  };

  const kaynaklar = [{ ad: 'test', url: 'https://raw.example/liste.m3u', tur: 'all' }];
  const res1 = await getStreams('tt0137523', 'movie', 1, 1, { fetchFn: sahteFetch, kaynaklar, title: 'Fight Club', yil: 1999 });
  assert.equal(res1.length, 1);
  assert.equal(res1[0].name, 'Rubidium');
  assert.equal(res1[0].url, 'https://ha.vixolity.com/vs/tt0137523/');
  assert.equal(res1[0].trSes, true);
  assert.equal(res1[0].dilDurumu, 'dublaj');
  assert.deepEqual(res1[0].diller, ['tr', 'en']);
  assert.equal(res1[0].quality, '1080p');

  // İkinci çağrıda TTL önbelleğinden gelmeli (liste yeniden çekilmemeli)
  const res2 = await getStreams('tt0137523', 'movie', 1, 1, { fetchFn: sahteFetch, kaynaklar, title: 'Fight Club', yil: 1999 });
  assert.equal(res2.length, 1);
  assert.equal(m3uFetchSayisi, 1);
  m3uOnbelleginiTemizle();
});

test('rubidium: dizi sezon/bölüm eşlemesi ve dublaj/altyazı ayrımı', async () => {
  m3uOnbelleginiTemizle();
  const sahteFetch = async (url) => {
    const u = String(url);
    if (u.endsWith('/liste.m3u')) return new Response(ORNEK_M3U, { status: 200 });
    if (u === 'https://cdn.example/ornek-s1e1-tr.m3u8' || u === 'https://cdn.example/ornek-s1e2-sub.m3u8') {
      return new Response('#EXTM3U\n#EXTINF:4,\nhttps://cdn.example/seg.ts\n', { status: 200 });
    }
    if (u === 'https://cdn.example/seg.ts') {
      return new Response(new Uint8Array([0x47]), { status: 206, headers: { 'content-type': 'video/mp2t' } });
    }
    return new Response('404', { status: 404 });
  };

  const kaynaklar = [{ ad: 'test', url: 'https://raw.example/liste.m3u', tur: 'tv' }];
  const s1e1 = await getStreams('tt9999999', 'tv', 1, 1, { fetchFn: sahteFetch, kaynaklar, title: 'Örnek Dizi' });
  assert.equal(s1e1.length, 1);
  assert.equal(s1e1[0].trSes, true);
  assert.equal(s1e1[0].dilDurumu, 'dublaj');

  const s1e2 = await getStreams('tt9999999', 'tv', 1, 2, { fetchFn: sahteFetch, kaynaklar, title: 'Örnek Dizi' });
  assert.equal(s1e2.length, 1);
  assert.equal(s1e2[0].trSes, false);
  assert.equal(s1e2[0].trAltyazi, true);
  assert.equal(s1e2[0].dilDurumu, 'altyazi');
  m3uOnbelleginiTemizle();
});
