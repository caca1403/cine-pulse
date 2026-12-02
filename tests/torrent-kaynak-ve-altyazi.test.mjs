import test from 'node:test';
import assert from 'node:assert/strict';

import {
  torrentKaynaklariBul,
  magnetOlustur,
  PUBLIC_TRACKERS,
} from '../src/services/kaynak/torrentKaynak.js';
import {
  altyaziAdaylari,
  altyaziOnbelleginiTemizle,
  wyzieSonucAyikla,
  subdlSonucAyikla,
} from '../src/services/icerik/altyaziServisi.js';

test('magnetOlustur: gecerli BTIH ve public tracker listesi ile magnet URI uretir', () => {
  const hash = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2';
  const magnet = magnetOlustur(hash, 'Inception (1080p)');
  assert.ok(magnet.startsWith(`magnet:?xt=urn:btih:${hash.toUpperCase()}`));
  assert.ok(magnet.includes('&dn=Inception%20(1080p)'));
  assert.ok(magnet.includes(`&tr=${encodeURIComponent(PUBLIC_TRACKERS[0])}`));
  assert.equal(magnetOlustur('gecersiz'), '');
});

test('torrentKaynaklariBul: film icin YTS + apibay cagirir, magnet ve subtitled havuzu alanlarini uretir', async () => {
  const istenenler = [];
  const sahteFetch = async (url) => {
    const s = String(url);
    istenenler.push(s);
    if (s.includes('yts.mx/api/v2/list_movies.json')) {
      return {
        ok: true,
        json: async () => ({
          data: {
            movies: [{
              imdb_code: 'tt1375666',
              title: 'Inception',
              torrents: [
                { hash: '1111111111111111111111111111111111111111', quality: '720p', seeds: 80, size: '1.1 GB' },
                { hash: '2222222222222222222222222222222222222222', quality: '1080p', seeds: 250, size: '2.4 GB' },
                { hash: '3333333333333333333333333333333333333333', quality: '2160p', seeds: 140, size: '5.8 GB' },
                { hash: '4444444444444444444444444444444444444444', quality: '1080p', seeds: 0, size: '2.0 GB' },
              ],
            }],
          },
        }),
      };
    }
    if (s.includes('apibay.org/q.php')) {
      return {
        ok: true,
        json: async () => ([
          // Ayni hash YTS'den geldiyse tekillenmeli
          { id: '1', name: 'Inception 1080p', info_hash: '2222222222222222222222222222222222222222', seeders: '999', size: '2576980377' },
          // Farkli hash yedek olarak eklenmeli
          { id: '2', name: 'Inception.2010.1080p.BluRay', info_hash: '5555555555555555555555555555555555555555', seeders: '45', size: '3221225472' },
          // 0 seed elenmeli
          { id: '3', name: 'Inception.Dead', info_hash: '6666666666666666666666666666666666666666', seeders: '0', size: '1000000' },
        ]),
      };
    }
    return { ok: false, status: 404 };
  };

  const sonuc = await torrentKaynaklariBul({
    type: 'movie',
    imdbId: 'tt1375666',
    title: 'Inception',
    fetchFn: sahteFetch,
  });

  assert.ok(istenenler.some(u => u.includes('yts.mx/api/v2/list_movies.json?query_term=tt1375666')));
  assert.ok(istenenler.some(u => u.includes('apibay.org/q.php?q=tt1375666')));
  assert.equal(sonuc.length, 4);
  // Seed'e gore azalan sira: 250 -> 140 -> 80 -> 45
  assert.deepEqual(sonuc.map(x => x.seeds), [250, 140, 80, 45]);

  for (const item of sonuc) {
    assert.equal(item.category, 'subtitled');
    assert.equal(item.isTorrent, true);
    assert.equal(item.source, 'torrent');
    assert.equal(item.dilDurumu, 'orijinal');
    assert.equal(item.oncedenDogrulandi, true);
    assert.ok(item.url.startsWith('magnet:?xt=urn:btih:'));
    assert.equal(item.streamUrl, item.url);
    assert.ok(item.id && item.name && item.displayName);
  }
});

test('torrentKaynaklariBul: dizi icin EZTV (tt-siz id) ve apibay SxxExx eslestirir, en yuksek 3 seed secer', async () => {
  const istenenler = [];
  const sahteFetch = async (url) => {
    const s = String(url);
    istenenler.push(s);
    if (s.includes('eztv.re/api/get-torrents')) {
      return {
        ok: true,
        json: async () => ({
          torrents: [
            { season: '2', episode: '5', seeds: 12, size_bytes: 524288000, title: 'Show.S02E05.720p', magnet_url: 'magnet:?xt=urn:btih:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
            { season: '2', episode: '5', seeds: 310, size_bytes: 1610612736, title: 'Show.S02E05.1080p', magnet_url: 'magnet:?xt=urn:btih:BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' },
            { season: '2', episode: '5', seeds: 95, size_bytes: 838860800, title: 'Show.S02E05.720p.x265', magnet_url: 'magnet:?xt=urn:btih:CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC' },
            { season: '2', episode: '5', seeds: 180, size_bytes: 3221225472, title: 'Show.S02E05.2160p', magnet_url: 'magnet:?xt=urn:btih:DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD' },
            // Yanlis bolum elenmeli
            { season: '2', episode: '6', seeds: 999, size_bytes: 1000000000, title: 'Show.S02E06.1080p', magnet_url: 'magnet:?xt=urn:btih:EEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE' },
          ],
        }),
      };
    }
    if (s.includes('apibay.org/q.php')) {
      return {
        ok: true,
        json: async () => ([
          { id: '10', name: 'Show.S02E05.1080p.WEB', info_hash: '7777777777777777777777777777777777777777', seeders: '60', size: '1200000000' },
          { id: '11', name: 'Show.S02E06.1080p.WEB', info_hash: '8888888888888888888888888888888888888888', seeders: '500', size: '1200000000' },
          { id: '0', name: 'No results returned', info_hash: '0000000000000000000000000000000000000000', seeders: '0', size: '0' },
        ]),
      };
    }
    return { ok: false, status: 404 };
  };

  const sonuc = await torrentKaynaklariBul({
    type: 'tv',
    imdbId: 'tt0944947',
    title: 'Game of Thrones',
    season: 2,
    episode: 5,
    fetchFn: sahteFetch,
  });

  assert.ok(istenenler.some(u => u.includes('eztv.re/api/get-torrents?imdb_id=0944947')));
  // EZTV'den en yuksek 3 (310, 180, 95) + apibay'dan S02E05 (60); S02E06 ve 12 seed EZTV elenmeli
  assert.deepEqual(sonuc.map(x => x.seeds), [310, 180, 95, 60]);
  assert.equal(sonuc[1].quality, '2160p');
});

test('torrentKaynaklariBul: imdbId yokken baslik ile YTS ve apibay arar', async () => {
  const istenenler = [];
  const sahteFetch = async (url) => {
    const s = String(url);
    istenenler.push(s);
    if (s.includes('yts.mx/api/v2/list_movies.json')) return { ok: false, status: 503 };
    if (s.includes('yts.lt/api/v2/list_movies.json')) {
      return {
        ok: true,
        json: async () => ({
          data: {
            movies: [{
              title: 'Interstellar',
              torrents: [{ hash: '9999999999999999999999999999999999999999', quality: '1080p', seeds: 120, size: '2.1 GB' }],
            }],
          },
        }),
      };
    }
    if (s.includes('apibay.org/q.php')) {
      return { ok: true, json: async () => [] };
    }
    return { ok: false, status: 404 };
  };
  const sonuc = await torrentKaynaklariBul({ type: 'movie', imdbId: '', title: 'Interstellar', fetchFn: sahteFetch });
  assert.ok(istenenler.some(u => u.includes('yts.lt/api/v2/list_movies.json?query_term=Interstellar')));
  assert.ok(istenenler.some(u => u.includes('apibay.org/q.php?q=Interstellar')));
  assert.equal(sonuc.length, 1);
  assert.equal(sonuc[0].seeds, 120);
});

test('torrentKaynaklariBul: ag hatasi veya bos yanitta sessizce [] doner', async () => {
  const kirikFetch = async () => {
    throw new Error('network down');
  };
  const sonuc = await torrentKaynaklariBul({
    type: 'movie',
    imdbId: 'tt0137523',
    fetchFn: kirikFetch,
  });
  assert.deepEqual(sonuc, []);
});

test('altyaziServisi: Wyzie Subs ve SubDL ayiklayicilari ile fallback sirasi', async () => {
  const wyzieTr = wyzieSonucAyikla([
    { language: 'tr', url: 'https://sub.wyzie.ru/c/tr1.srt' },
    { language: 'en', url: 'https://sub.wyzie.ru/c/en1.srt' },
  ], 'tr');
  assert.equal(wyzieTr.length, 1);
  assert.equal(wyzieTr[0].dil, 'tr');
  assert.equal(wyzieTr[0].url, 'https://sub.wyzie.ru/c/tr1.srt');

  const subdlEn = subdlSonucAyikla({
    status: true,
    subtitles: [
      { lang: 'english', url: '/subtitle/999.srt' },
      { lang: 'french', url: '/subtitle/888.srt' },
    ],
  }, 'en');
  assert.equal(subdlEn.length, 1);
  assert.equal(subdlEn[0].dil, 'en');
  assert.equal(subdlEn[0].url, 'https://dl.subdl.com/subtitle/999.srt');

  // Entegrasyon: OpenSubtitles bos donerse Wyzie + SubDL (anahtar varken) yedekten doldurur
  const oncekiFetch = globalThis.fetch;
  const oncekiKey = globalThis.SUBDL_API_KEY;
  const cagrilar = [];
  altyaziOnbelleginiTemizle();
  globalThis.SUBDL_API_KEY = 'test-subdl-key';
  globalThis.fetch = async (u) => {
    const s = String(u);
    cagrilar.push(s);
    if (s.includes('opensubtitles-v3.strem.io')) return { ok: true, json: async () => ({ subtitles: [] }) };
    if (s.includes('/api/subtitles')) return { ok: true, json: async () => ({ altyazilar: [] }) };
    if (s.includes('/api/proxy')) return { ok: true, json: async () => [] };
    if (s.includes('sub.wyzie.ru/search')) {
      return {
        ok: true,
        json: async () => ([{ language: 'tr', url: 'https://sub.wyzie.ru/c/fight-tr.srt' }]),
      };
    }
    if (s.includes('api.subdl.com/api/v1/subtitles')) {
      return {
        ok: true,
        json: async () => ({
          status: true,
          subtitles: [{ lang: 'en', url: '/subtitle/fight-en.srt' }],
        }),
      };
    }
    return { ok: false, status: 404 };
  };

  try {
    const adaylar = await altyaziAdaylari({ imdbId: 'tt0137523', title: 'Fight Club', type: 'movie' }, 3000);
    assert.ok(cagrilar.some(u => u.includes('sub.wyzie.ru/search')));
    assert.ok(cagrilar.some(u => u.includes('api.subdl.com/api/v1/subtitles') && u.includes('api_key=test-subdl-key')));
    assert.equal(adaylar.length, 2);
    assert.equal(adaylar[0].dil, 'tr');
    assert.equal(adaylar[0].url, 'https://sub.wyzie.ru/c/fight-tr.srt');
    assert.equal(adaylar[1].dil, 'en');
    assert.equal(adaylar[1].url, 'https://dl.subdl.com/subtitle/fight-en.srt');
  } finally {
    altyaziOnbelleginiTemizle();
    globalThis.fetch = oncekiFetch;
    if (oncekiKey === undefined) delete globalThis.SUBDL_API_KEY;
    else globalThis.SUBDL_API_KEY = oncekiKey;
  }
});
