import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  torrentKaynaklariBul,
  magnetOlustur,
  torrentDilPuanla,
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

test('PlayerModal ve mediaServer: torrent kaynaklari updatePlayerContainer uzerinden yerel akisa yonlenir', () => {
  const playerSrc = fs.readFileSync(path.resolve('src/components/player/PlayerModal.js'), 'utf8');
  const serverSrc = fs.readFileSync(path.resolve('server/mediaServer.js'), 'utf8');

  // updatePlayerContainer magnet:/isTorrent seciminde pulsarMagnetAc'a yonlendirmeli
  assert.match(playerSrc, /if\s*\(srv\s*&&\s*\(srv\.isTorrent\s*\|\|\s*hamTorrentUrl\.startsWith\('magnet:'\)\)\s*&&\s*hamTorrentUrl\.startsWith\('magnet:'\)\)/);
  // Masaustunde P2pModal yerine dogrudan PlayerModal ici torrentMasaustuOynat kullanilmali
  assert.match(playerSrc, /const torrentMasaustuOynat\s*=/);
  assert.match(playerSrc, /pollTorrentStatus\(/);
  assert.match(playerSrc, /buildPlayUrl\(/);
  // mediaServer metadata zaman asimi >= 45s, 14s es takilma siniri ve Range/CORS korumali olmali
  assert.match(serverSrc, /45000\)/);
  assert.match(serverSrc, /TORRENT_PEERS_STALL_MS = 14_000/);
  assert.match(serverSrc, /Torrent eşleri bulunamadığı için hata/);
  assert.match(serverSrc, /'-probesize', '1500000'/);
  assert.match(serverSrc, /'Access-Control-Allow-Origin': '\*'/);
  assert.match(serverSrc, /req\.on\('close'/);
  assert.match(playerSrc, /stallTimeoutMs:\s*14000/);
  assert.match(playerSrc, /Torrent eşleri bulunamadığı için hata/);
  assert.match(playerSrc, /triggerAutoFailover\(neden\)/);
});

test('Android build.gradle 3 ABI (arm64, arm, x86_64) ve TorrentBridge tracker tamamlama icerir', () => {
  const gradleSrc = fs.readFileSync(path.resolve('android/app/build.gradle'), 'utf8');
  const bridgeSrc = fs.readFileSync(path.resolve('android/app/src/main/java/com/cinepulse/studio/TorrentBridge.java'), 'utf8');

  assert.match(gradleSrc, /libtorrent4j-android-arm64:2\.1\.0-39/);
  assert.match(gradleSrc, /libtorrent4j-android-arm:2\.1\.0-39/);
  assert.match(gradleSrc, /libtorrent4j-android-x86_64:2\.1\.0-39/);
  assert.match(bridgeSrc, /ensureTrackers/);
  assert.match(bridgeSrc, /tracker\.opentrackr\.org/);
});

test('torrentKaynaklariBul: TR dublaj + Dual-Audio tespiti, Torrentio ve hedefli apibay sorgulari', async () => {
  assert.equal(torrentDilPuanla('Fight.Club.1999.TR.Dublaj.1080p').isTrDub, true);
  assert.equal(torrentDilPuanla('Show.S01E01.Dual.Audio.1080p').isDual, true);
  assert.equal(torrentDilPuanla('Inception.2010.1080p.BluRay').isTrDub, false);

  const istenenler = [];
  const sahteFetch = async (url) => {
    const s = String(url);
    istenenler.push(s);
    if (s.includes('torrentio.strem.fun/stream/movie/tt0137523.json')) {
      return {
        ok: true,
        json: async () => ({
          streams: [
            {
              infoHash: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
              fileIdx: 0,
              name: 'Torrentio\n1080p',
              title: 'Fight.Club.1999.1080p.Turkish.Dublaj\n👤 35 💾 2.2 GB',
            },
            {
              infoHash: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
              name: 'Torrentio\n720p',
              title: 'Fight.Club.1999.720p.Dual.Audio\n👤 90 💾 1.3 GB',
            },
          ],
        }),
      };
    }
    if (s.includes('apibay.org/q.php')) {
      return {
        ok: true,
        json: async () => ([
          { id: '1', name: 'Fight.Club.1999.1080p.English', info_hash: 'cccccccccccccccccccccccccccccccccccccccc', seeders: '500', size: '2000000000' },
        ]),
      };
    }
    return { ok: false, status: 404 };
  };

  const sonuc = await torrentKaynaklariBul({
    type: 'movie',
    imdbId: 'tt0137523',
    title: 'Fight Club',
    fetchFn: sahteFetch,
  });

  assert.ok(istenenler.some(u => u.includes('torrentio.strem.fun/stream/movie/tt0137523.json')));
  assert.ok(istenenler.some(u => u.includes('apibay.org/q.php?q=Fight%20Club%20Turkish')));
  assert.ok(istenenler.some(u => u.includes('apibay.org/q.php?q=Fight%20Club%20Dual')));
  assert.ok(istenenler.some(u => u.includes('apibay.org/q.php?q=Fight%20Club%20TR')));

  // Siralama: TR Dublaj (35 seed) -> yuksek seed Ingilizce (500 seed) -> Dual Audio (90 seed)
  assert.equal(sonuc.length, 3);
  assert.equal(sonuc[0].category, 'dubbed');
  assert.equal(sonuc[0].dilDurumu, 'dublaj');
  assert.equal(sonuc[0].trSes, true);
  assert.ok(sonuc[0].url.includes('&fi=0'));
  assert.equal(sonuc[1].category, 'subtitled');
  assert.equal(sonuc[1].seeds, 500);
  assert.equal(sonuc[2].isDual, true);
});

test('torrentDilPuanla R2 regresyon: coklu bayrak, altyazi ve yaniltici Ingilizce dublaj TR dublaj sayilmaz', () => {
  // Coklu bayrak altyazi listeleri
  assert.equal(
    torrentDilPuanla('Fringe S01E01 1080p AMZN WEB-DL H 264-playWEB 🇬🇧 / 🇮🇹 / 🇹🇷').isTrDub,
    false,
  );
  // Altyazi etiketli surumler
  assert.equal(torrentDilPuanla('Fringe.S01E01.DVDSCR.DivX.Sub.TR.avi').isTrDub, false);
  assert.equal(torrentDilPuanla('Show.S01E01.TR.Sub.1080p').isTrDub, false);
  assert.equal(torrentDilPuanla('Show.S01E01.Altyazili.TR').isTrDub, false);
  // Yaniltici Ingilizce dublaj etiketleri
  assert.equal(torrentDilPuanla('Show.S01E01.Ingilizce.Dublaj.TR.Altyazi').isTrDub, false);
  assert.equal(torrentDilPuanla('İngilizce Dublaj').isTrDub, false);
  // Gercek Turkce dublaj surumleri
  assert.equal(torrentDilPuanla('Show.S01E01.TR-EN.1080p').isTrDub, true);
  assert.equal(torrentDilPuanla('Show.S01E01.TURG.1080p').isTrDub, true);
  assert.equal(torrentDilPuanla('Show.S01E01.Dual.Audio.TR.1080p').isTrDub, true);
  assert.equal(torrentDilPuanla('Show.S01E01.Türkçe.Dublaj.1080p').isTrDub, true);
});
