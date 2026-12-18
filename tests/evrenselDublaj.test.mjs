import test from 'node:test';
import assert from 'node:assert/strict';
import { evrenselHdfcCoz } from '../src/providers/genelCozucu.js';
import {
  evrenselDublajSorgusuOlustur,
  evrenselOnbellekAnahtari,
  evrenselDublajTara,
  evrenselOnbellekTemizle,
  evrenselTarayiciVarMi,
  diziBolumSkoru,
} from '../src/services/kaynak/evrenselDublaj.js';

test('diziBolumSkoru gerçek bölüm sayfasını dizi ana sayfasından ve yanlış bölümden ayırır', () => {
  assert.equal(diziBolumSkoru('https://www.hdfilmcehennemi.nl/dizi/bates-motel/sezon-1/bolum-1-hd1/', '', 1, 1), 100);
  assert.equal(diziBolumSkoru('https://www.setfilmizle.ltd/bolum/bates-motel-1-sezon-1-bolum/', '', 1, 1), 100);
  assert.equal(diziBolumSkoru('https://ddizipal.biz/dizi/bates-motel', 'Bates Motel İzle', 1, 1), 0);
  assert.equal(diziBolumSkoru('https://site.com/dizi/bates-motel/sezon-2/bolum-3/', '', 1, 1), -10);
});

test('evrenselDublajSorgusuOlustur film ve dizi sorgularını temiz üretir', () => {
  assert.equal(
    evrenselDublajSorgusuOlustur({ title: 'Fight Club', type: 'movie' }),
    'Fight Club türkçe dublaj izle',
  );
  assert.equal(
    evrenselDublajSorgusuOlustur({ originalTitle: 'Breaking Bad:', type: 'tv', season: 1, episode: 2 }),
    'Breaking Bad 1. sezon 2. bölüm türkçe dublaj izle',
  );
});

test('evrenselOnbellekAnahtari güvenli film/dizi anahtarı üretir', () => {
  assert.equal(evrenselOnbellekAnahtari({ tmdbId: '550', type: 'movie' }), 'movie:550');
  assert.equal(evrenselOnbellekAnahtari({ tmdbId: '1396', type: 'tv', season: 2, episode: 5 }), 'tv:1396:2:5');
  assert.equal(evrenselOnbellekAnahtari({ tmdbId: '', type: 'movie' }), '');
});

test('evrenselTarayiciVarMi yalnızca Electron veya Android köprüsünde true döner', () => {
  assert.equal(evrenselTarayiciVarMi({}), false);
  assert.equal(evrenselTarayiciVarMi({ CinePulseDesktop: { searchPages() {}, sniffStream() {} } }), true);
  assert.equal(evrenselTarayiciVarMi({ CinePulseWebView: { searchPages() {}, sniffStream() {} } }), true);
});

test('evrenselDublajTara 4 kaynağa ulaşınca durur, anonim etiketler ve önbelleğe yazar', async () => {
  evrenselOnbellekTemizle();
  const posted = [];
  const streamed = [];
  let sniffCalls = 0;

  const mockFetch = async (url, opts = {}) => {
    if (opts.method === 'POST') {
      posted.push(JSON.parse(opts.body));
      return { ok: true, json: async () => ({ ok: true }) };
    }
    return { ok: true, json: async () => ({ ok: true, hit: false, pages: [] }) };
  };

  const pages = [1, 2, 3, 4, 5, 6].map((n) => ({
    url: `https://site${n}.example.com/breaking-bad-1-sezon-1-bolum`,
    host: `site${n}.example.com`,
  }));

  const res = await evrenselDublajTara({
    tmdbId: '1396',
    type: 'tv',
    title: 'Breaking Bad',
    season: 1,
    episode: 1,
    maxStreams: 4,
    onFound: (items) => streamed.push(...items),
    deps: {
      fetchImpl: mockFetch,
      concurrency: 2,
      searchPages: async () => pages,
      sniffStream: async (pageUrl, opts) => {
        sniffCalls += 1;
        assert.equal(opts.dublajModu, true);
        if (pageUrl.includes('site2')) return null; // 1 kırık site atlanmalı
        return {
          streamUrl: `https://cdn.example.net/${sniffCalls}/master.m3u8`,
          format: 'm3u8',
          headers: { Referer: pageUrl, 'X-Sp': 'sig123' },
        };
      },
    },
  });

  assert.equal(res.length, 4);
  assert.equal(streamed.length, 4);
  assert.equal(res[0].id, 'sp_evrensel_1');
  assert.equal(res[0].name, 'Evrensel #1');
  assert.equal(res[0].dublaj, true);
  assert.equal(res[0].headers['X-Sp'], 'sig123');
  assert.ok(!res[0].label.includes('site1'), 'Gerçek site adı arayüze sızmamalı');
  assert.ok(posted.some((p) => p.key === 'tv:1396:1:1' && p.pages.length === 4));
  assert.ok(posted.some((p) => p.key === 'tv-root:1396' && p.pages.length >= 1));
});

test('evrenselDublajTara paylaşımlı önbellek doluyken arama motorunu atlar', async () => {
  evrenselOnbellekTemizle();
  let searchCalled = false;

  const mockFetch = async (_url, opts = {}) => {
    if (opts.method === 'POST') return { ok: true, json: async () => ({ ok: true }) };
    return {
      ok: true,
      json: async () => ({
        ok: true,
        hit: true,
        pages: [
          { url: 'https://cached1.example.com/film', host: 'cached1.example.com' },
          { url: 'https://cached2.example.com/film', host: 'cached2.example.com' },
        ],
      }),
    };
  };

  const res = await evrenselDublajTara({
    tmdbId: '550',
    type: 'movie',
    title: 'Fight Club',
    maxStreams: 2,
    deps: {
      fetchImpl: mockFetch,
      searchPages: async () => { searchCalled = true; return []; },
      sniffStream: async (u) => ({ streamUrl: `${u}/index.m3u8`, format: 'm3u8', headers: { Referer: u } }),
    },
  });

  assert.equal(searchCalled, false);
  assert.equal(res.length, 2);
});

test('sharedApiUrl Electron ve Android üzerinde PUBLIC_API_ORIGIN döner; Web üzerinde göreli yol kullanır', async () => {
  const { sharedApiUrl, publicApiUrl } = await import('../src/services/altyapi/apiOrigin.js');
  const prevWin = globalThis.window;

  try {
    // Electron Desktop
    globalThis.window = {
      CinePulseDesktop: {
        isDesktop: true,
        getApiConfig: () => ({ origin: 'http://127.0.0.1:49123', token: 'tok' }),
      },
    };
    assert.equal(sharedApiUrl('/api/evrensel-cache'), 'https://cinepulse.cinepulse.workers.dev/api/evrensel-cache');
    assert.match(publicApiUrl('/api/evrensel-cache'), /^http:\/\/127\.0\.0\.1:49123/);

    // Android Capacitor
    globalThis.window = {
      Capacitor: { isNativePlatform: () => true },
      CinePulseNative: { getApiOrigin: () => 'http://127.0.0.1:48080' },
    };
    assert.equal(sharedApiUrl('/api/evrensel-cache'), 'https://cinepulse.cinepulse.workers.dev/api/evrensel-cache');

    // Web
    globalThis.window = { location: { hostname: 'cinepulse.example.com', protocol: 'https:' } };
    assert.equal(sharedApiUrl('/api/evrensel-cache'), '/api/evrensel-cache');
  } finally {
    if (prevWin === undefined) delete globalThis.window;
    else globalThis.window = prevWin;
  }
});

test('evrenselDublajTara TV için vixolityHizliFilm (/vs/{imdbId}/s{s}/e{ePad}) hızlı yolunu çalıştırır', async () => {
  evrenselOnbellekTemizle();
  const seenFetchUrls = [];
  const mockFetch = async (url, opts = {}) => {
    seenFetchUrls.push(String(url));
    if (String(url).includes('/vs/tt0903747/s1/e01')) {
      return {
        ok: true,
        text: async () => [
          '#EXTM3U',
          '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",LANGUAGE="tr",NAME="Türkçe",URI="tr.m3u8"',
          '#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1920x1080,AUDIO="aud"',
          '1080p.m3u8',
        ].join('\n'),
      };
    }
    if (opts.method === 'POST') return { ok: true, json: async () => ({ ok: true }) };
    return { ok: true, json: async () => ({ ok: true, hit: false, pages: [] }) };
  };

  const res = await evrenselDublajTara({
    tmdbId: '1396',
    imdbId: 'tt0903747',
    type: 'tv',
    title: 'Breaking Bad',
    season: 1,
    episode: 1,
    maxStreams: 1,
    deps: {
      fetchImpl: mockFetch,
      searchPages: async () => [],
      sniffStream: async () => null,
    },
  });

  assert.ok(seenFetchUrls.some((u) => u.endsWith('/vs/tt0903747/s1/e01')));
  assert.equal(res.length, 1);
  assert.equal(res[0].id, 'sp_evrensel_1');
  assert.equal(res[0].ciftDil, true);
  assert.equal(res[0].dublaj, true);
});

test('evrenselDublajTara .nl TV başarısında tv-root:{tmdbId} yazar ve sonraki bölümde okur', async () => {
  evrenselOnbellekTemizle();
  const kvStore = new Map();
  const sniffedUrls = [];

  const mockFetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('/api/evrensel-cache')) {
      if (opts.method === 'POST') {
        const body = JSON.parse(opts.body);
        kvStore.set(body.key, body.pages);
        return { ok: true, json: async () => ({ ok: true }) };
      }
      const key = new URL(u, 'https://cinepulse.cinepulse.workers.dev').searchParams.get('key');
      const pages = kvStore.get(key) || [];
      return { ok: true, json: async () => ({ ok: true, hit: pages.length > 0, pages }) };
    }
    return { ok: false, status: 404, text: async () => '' };
  };

  // 1) İlk bölümde .nl sayfalarından biri sniff edilir -> tv-root:46786 yazılmalı
  const res1 = await evrenselDublajTara({
    tmdbId: '46786',
    type: 'tv',
    title: 'Bates Motel',
    season: 1,
    episode: 1,
    maxStreams: 1,
    deps: {
      fetchImpl: mockFetch,
      skipVixolity: true,
      concurrency: 1,
      searchPages: async () => [
        { url: 'https://www.hdfilmcehennemi.nl/dizi/bates-motel-izle/sezon-1/bolum-1/', host: 'hdfilmcehennemi.nl' },
      ],
      sniffStream: async (pageUrl) => {
        if (pageUrl.includes('/dizi/bates-motel-izle/')) {
          return {
            streamUrl: 'https://cdn.example.net/ep1/master.m3u8',
            format: 'm3u8',
            headers: { Referer: pageUrl },
          };
        }
        return null;
      },
    },
  });

  assert.equal(res1.length, 1);
  assert.ok(kvStore.has('tv:46786:1:1'));
  assert.ok(kvStore.has('tv-root:46786'));
  assert.equal(kvStore.get('tv-root:46786')[0].url, 'https://www.hdfilmcehennemi.nl/dizi/bates-motel-izle/');

  // 2) Yerel belleği temizleyip S01E02 istendiğinde tv-root:46786 üzerinden doğrudan sezon-1/bolum-2/ üretilmeli
  evrenselOnbellekTemizle();
  const res2 = await evrenselDublajTara({
    tmdbId: '46786',
    type: 'tv',
    title: 'Bates Motel',
    season: 1,
    episode: 2,
    maxStreams: 1,
    deps: {
      fetchImpl: mockFetch,
      skipVixolity: true,
      concurrency: 1,
      searchPages: async () => [],
      sniffStream: async (pageUrl) => {
        sniffedUrls.push(pageUrl);
        if (pageUrl === 'https://www.hdfilmcehennemi.nl/dizi/bates-motel-izle/sezon-1/bolum-2/') {
          return { streamUrl: 'https://cdn.example.net/ep2/master.m3u8', format: 'm3u8', headers: { Referer: pageUrl } };
        }
        return null;
      },
    },
  });

  assert.equal(res2.length, 1);
  assert.equal(sniffedUrls[0], 'https://www.hdfilmcehennemi.nl/dizi/bates-motel-izle/sezon-1/bolum-2/');
});

test('producer-consumer: hızlı çekirdek yavaş çekirdeği beklemeden sniff başlatır, >=3 adayda searchPages atlanır, site adı sızmaz', async () => {
  evrenselOnbellekTemizle();
  let searchEngineCalled = false;
  let slowCoreResolved = false;
  let fastSniffStartedBeforeSlowCore = false;
  const streamed = [];

  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes('/api/evrensel-cache')) {
      return { ok: true, json: async () => ({ ok: true, hit: false, pages: [] }) };
    }
    if (u.includes('hdfilmizle.live/search/')) {
      return {
        ok: true,
        text: async () => JSON.stringify([
          { id: 16496, name: 'Nightcrawler', year: 2014, slug: 'gece-vurgunu-izle', lang: 'dual', type: 'film' },
        ]),
      };
    }
    if (u.includes('setfilmizle.ltd/wp-admin/admin-ajax.php')) {
      return {
        ok: true,
        text: async () => JSON.stringify({
          1: { title: 'Nightcrawler', url: 'https://www.setfilmizle.ltd/film/gece-vurgunu/', extra: { date: '2014', dil: 'Dublaj' } },
        }),
      };
    }
    if (u.includes('hdfilmcehennemi.land/wp-json/stmovie/search/')) {
      // Yavaş çekirdek — hızlılar çoktan sniff başlatmış olmalı
      await new Promise((r) => setTimeout(r, 150));
      slowCoreResolved = true;
      return {
        ok: true,
        text: async () => JSON.stringify({
          1: { title: 'Nightcrawler', url: 'https://www.hdfilmcehennemi.land/film/gece-vurgunu/', extra: { date: '2014' } },
        }),
      };
    }
    return { ok: false, status: 404, text: async () => '' };
  };

  const res = await evrenselDublajTara({
    tmdbId: '242582',
    imdbId: 'tt2872718',
    type: 'movie',
    title: 'Nightcrawler',
    year: 2014,
    maxStreams: 3,
    onFound: (items) => streamed.push(...items),
    deps: {
      fetchImpl: mockFetch,
      skipVixolity: true,
      concurrency: 2,
      searchPages: async () => { searchEngineCalled = true; return []; },
      sniffStream: async (pageUrl) => {
        if (pageUrl.includes('hdfilmizle.live') && !slowCoreResolved) {
          fastSniffStartedBeforeSlowCore = true;
        }
        return {
          streamUrl: `https://cdn.example.org/${encodeURIComponent(new URL(pageUrl).hostname)}/master.m3u8`,
          format: 'm3u8',
          headers: { Referer: pageUrl },
        };
      },
    },
  });

  assert.equal(fastSniffStartedBeforeSlowCore, true);
  assert.equal(searchEngineCalled, false);
  assert.equal(res.length, 3);
  assert.equal(streamed.length, 3);
  for (const s of res) {
    const visibleText = `${s.id} ${s.name} ${s.label} ${s.source} ${s.provider}`.toLowerCase();
    assert.ok(!/hdfilmizle|setfilmizle|hdfilmcehennemi|roketdizi|filmmakinesi|vixolity/.test(visibleText), `Site adı sızmamalı: ${visibleText}`);
  }
});

test('hdfilmcehennemi.nl t=0 öncelikli açılır, maxMatches=2 ile CloseLoad + Rapidrame çoklu akış ve finalUrl önbelleğe yazar', async () => {
  evrenselOnbellekTemizle();
  const sniffCalls = [];
  const posted = [];
  const mockFetch = async (_url, opts = {}) => {
    if (opts.method === 'POST') {
      posted.push(JSON.parse(opts.body));
      return { ok: true, json: async () => ({ ok: true }) };
    }
    return { ok: true, json: async () => ({ ok: true, hit: false, pages: [] }) };
  };

  const res = await evrenselDublajTara({
    tmdbId: '242582',
    imdbId: 'tt2872718',
    type: 'movie',
    title: 'Gece Vurgunu',
    originalTitle: 'Nightcrawler',
    year: 2014,
    maxStreams: 4,
    deps: {
      fetchImpl: mockFetch,
      skipVixolity: true,
      concurrency: 1,
      searchPages: async () => [],
      sniffStream: async (pageUrl, opts) => {
        sniffCalls.push({ pageUrl, maxMatches: opts.maxMatches, searchQueries: opts.searchQueries });
        if (pageUrl.includes('hdfilmcehennemi.nl')) {
          const finalUrl = 'https://www.hdfilmcehennemi.nl/gece-vurgunu-hd-izle-hdf-hdf-5/';
          return {
            streamUrl: 'https://closeload-cdn.example.net/c1/master.m3u8',
            format: 'm3u8',
            finalUrl,
            streams: [
              { streamUrl: 'https://closeload-cdn.example.net/c1/master.m3u8', format: 'm3u8', headers: { Referer: finalUrl }, finalUrl },
              { streamUrl: 'https://rapid-cdn.example.net/r1/master.m3u8', format: 'm3u8', headers: { Referer: finalUrl }, finalUrl },
            ],
          };
        }
        return null;
      },
    },
  });

  assert.equal(sniffCalls[0].pageUrl, 'https://www.hdfilmcehennemi.nl/nightcrawler-izle/');
  assert.equal(sniffCalls[0].maxMatches, 2);
  assert.ok(sniffCalls[0].searchQueries.includes('Gece Vurgunu'));
  assert.equal(res.length, 2);
  assert.equal(res[0].id, 'sp_evrensel_1');
  assert.equal(res[1].id, 'sp_evrensel_2');
  assert.ok(!res[0].label.toLowerCase().includes('cehennem') && !res[1].label.toLowerCase().includes('cehennem'));
  assert.equal(posted[0].pages[0].url, 'https://www.hdfilmcehennemi.nl/gece-vurgunu-hd-izle-hdf-hdf-5/');
});

test('onlyHdfcNl: true modunda yalniz resolveHdfcNl bekler, CloseLoad + Rapidrame yayinlar ve diger kaynaklari atlar', async () => {
  evrenselOnbellekTemizle();
  let searchCalled = false;
  let sniffCalled = false;
  let vixCalled = false;
  const mockFetch = async (url) => {
    if (String(url).includes('vixolity')) vixCalled = true;
    return { ok: true, json: async () => ({ ok: true, hit: false, pages: [] }) };
  };

  const res = await evrenselDublajTara({
    tmdbId: '146233',
    imdbId: 'tt1392214',
    type: 'movie',
    title: 'Tutsak',
    originalTitle: 'Prisoners',
    year: 2013,
    maxStreams: 4,
    onlyHdfcNl: true,
    deps: {
      fetchImpl: mockFetch,
      deadlineMs: 5000,
      searchPages: async () => { searchCalled = true; return []; },
      sniffStream: async () => { sniffCalled = true; return null; },
      resolveHdfcNl: async () => {
        await new Promise((r) => setTimeout(r, 80));
        const finalUrl = 'https://www.hdfilmcehennemi.nl/prisoners-hd-hdf3-7/';
        return {
          ok: true,
          finalUrl,
          streams: [
            { streamUrl: 'https://s427.rapidrame.com/hls2/master.m3u8', format: 'm3u8', headers: { Referer: finalUrl }, finalUrl },
            { streamUrl: 'https://balancehls13.playmix.uno/hls/master.txt', format: 'm3u8', headers: { Referer: finalUrl }, finalUrl },
          ],
        };
      },
    },
  });

  assert.equal(searchCalled, false, 'onlyHdfcNl modunda arama motoru cagrilmamali');
  assert.equal(sniffCalled, false, 'resolveHdfcNl varken cift warm-nl sniff yapilmamali');
  assert.equal(vixCalled, false, 'onlyHdfcNl modunda vixolity atlanmali');
  assert.equal(res.length, 2);
  assert.equal(res[0].id, 'sp_evrensel_1');
  assert.equal(res[1].id, 'sp_evrensel_2');
  assert.ok(!/cehennem|rapidrame|playmix/i.test(`${res[0].label} ${res[1].label}`));
});

test('evrenselHdfcCoz film isteginde season/episode degerini asla 1,1 yapmaz (0,0 gonderir)', async () => {
  let received = null;
  const mockWin = {
    CinePulseDesktop: {
      resolveHdfcNl: async (opts) => {
        received = opts;
        return {
          ok: true,
          finalUrl: 'https://www.hdfilmcehennemi.nl/baslangic-izle/',
          streamUrl: 'https://s427.rapidrame.com/hls2/master.m3u8',
          format: 'm3u8',
          streams: [
            { streamUrl: 'https://s427.rapidrame.com/hls2/master.m3u8', format: 'm3u8' },
          ],
        };
      },
    },
  };

  const out = await evrenselHdfcCoz({
    type: 'movie',
    title: 'Başlangıç',
    originalTitle: 'Inception',
    year: 2010,
    imdbId: 'tt1375666',
    season: 0,
    episode: 0,
    win: mockWin,
  });

  assert.equal(received?.type, 'movie');
  assert.equal(received?.season, 0);
  assert.equal(received?.episode, 0);
  assert.ok(out?.streamUrl);
});
