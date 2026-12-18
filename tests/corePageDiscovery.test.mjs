import test from 'node:test';
import assert from 'node:assert/strict';
import {
  baslikEslesirMi,
  cekirdekSayfalariKesfet,
  warmBrowserAdaylari,
} from '../src/services/kaynak/corePageDiscovery.js';

function okJson(obj) {
  return { ok: true, status: 200, text: async () => JSON.stringify(obj) };
}

function okHtml(html) {
  return { ok: true, status: 200, text: async () => html };
}

test('baslikEslesirMi tam/bulanık eşleşmeleri kabul eder, yanlış başlık ve yıl uyumsuzluğunu reddeder', () => {
  assert.equal(baslikEslesirMi('Nightcrawler (2014)', { title: 'Gece Vurgunu', originalTitle: 'Nightcrawler', year: 2014, candidateYear: 2014 }), true);
  assert.equal(baslikEslesirMi('Gece Vurgunu', { title: 'Gece Vurgunu', originalTitle: 'Nightcrawler', year: 2014 }), true);
  assert.equal(baslikEslesirMi('Bates Motel Türkçe Dublaj İzle', { title: 'Bates Motel', year: 2013, candidateYear: 2013 }), true);

  // False-positive rejection
  assert.equal(baslikEslesirMi('Prisoners of the Ghostland', { title: 'Tutsak', originalTitle: 'Prisoners', year: 2013, candidateYear: 2021 }), false);
  assert.equal(baslikEslesirMi('Prisoners of the Ghostland', { title: 'Prisoners', year: 2013 }), false);
  assert.equal(baslikEslesirMi('Psycho', { title: 'Bates Motel', year: 2013, candidateYear: 1960 }), false);
  assert.equal(baslikEslesirMi('Sicario', { title: 'Sicario', year: 2015, candidateYear: 2022 }), false);
});

test('cekirdekSayfalariKesfet film için 3 HTTP çekirdeğini keşfeder ve roketdizi.life atlanır', async () => {
  const calls = [];
  const streamed = [];

  const mockFetch = async (url, opts = {}) => {
    calls.push({ url, method: opts.method || 'GET', body: opts.body || '' });

    if (url.includes('hdfilmizle.live/search/')) {
      assert.equal(opts.method, 'POST');
      assert.match(String(opts.body), /query=Nightcrawler/);
      return okJson([
        { id: 16496, name: 'Gece Vurgunu', year: 2014, slug: 'gece-vurgunu-izle', lang: 'dual', type: 'film' },
      ]);
    }

    if (url.includes('setfilmizle.ltd/wp-admin/admin-ajax.php')) {
      // IMDb-first sorgusuna sonuç döndür
      if (url.includes('keyword=tt2872718')) {
        return okJson({
          17: {
            title: 'Gece Vurgunu',
            url: 'https://www.setfilmizle.ltd/film/gece-vurgunu/',
            extra: { date: '2014', dil: 'Dublaj & Altyazı' },
          },
        });
      }
      return okJson({ error: 'no_posts' });
    }

    if (url.includes('hdfilmcehennemi.land/wp-json/stmovie/search/')) {
      if (url.includes('keyword=tt2872718')) return okJson({ error: 'no_posts' });
      // Başlık yedeği çalışmalı
      return okJson({
        17824: {
          title: 'Gece Vurgunu',
          url: 'https://www.hdfilmcehennemi.land/film/gece-vurgunu/',
          extra: { date: '2014', sdil: 'Dublaj & Altyazı' },
        },
      });
    }

    if (url.includes('roketdizi.life')) {
      assert.fail('roketdizi.life film aramasında çağrılmamalı');
    }

    return { ok: false, status: 404, text: async () => '' };
  };

  const results = await cekirdekSayfalariKesfet({
    title: 'Gece Vurgunu',
    originalTitle: 'Nightcrawler',
    year: 2014,
    imdbId: 'tt2872718',
    type: 'movie',
    fetchImpl: mockFetch,
    onCandidate: (item) => streamed.push(item),
  });

  assert.equal(results.length, 3);
  assert.equal(streamed.length, 3);
  assert.ok(results.some((r) => r.url === 'https://www.hdfilmizle.live/gece-vurgunu-izle/' && r.dublajHint === true));
  assert.ok(results.some((r) => r.url === 'https://www.setfilmizle.ltd/film/gece-vurgunu/' && r.core === 'Potassium'));
  assert.ok(results.some((r) => r.url === 'https://www.hdfilmcehennemi.land/film/gece-vurgunu/' && r.core === 'Vanadium'));
  assert.equal(calls.some((c) => c.url.includes('roketdizi.life')), false);
});

test('setfilmizle.ltd IMDb sonucu boşsa başlık yedeğine düşer ve yanlış filmi eler', async () => {
  const seenKeywords = [];
  const mockFetch = async (url) => {
    if (url.includes('setfilmizle.ltd/wp-admin/admin-ajax.php')) {
      const kw = new URL(url).searchParams.get('keyword');
      seenKeywords.push(kw);
      if (kw === 'tt1392214') return okJson({ error: 'no_posts' });
      return okJson({
        bad: { title: 'Prisoners of the Ghostland', url: 'https://www.setfilmizle.ltd/film/hayalet-ulkenin-tutsaklari/', extra: { date: '2021', dil: 'Altyazı' } },
        good: { title: 'Tutsak', url: 'https://www.setfilmizle.ltd/film/tutsak-2013/', extra: { date: '2013', dil: 'Dublaj & Altyazı' } },
      });
    }
    return { ok: false, status: 404, text: async () => '' };
  };

  const results = await cekirdekSayfalariKesfet({
    title: 'Tutsak',
    originalTitle: 'Prisoners',
    year: 2013,
    imdbId: 'tt1392214',
    type: 'movie',
    fetchImpl: mockFetch,
  });

  assert.deepEqual(seenKeywords.slice(0, 2), ['tt1392214', 'Prisoners']);
  assert.equal(results.length, 1);
  assert.equal(results[0].url, 'https://www.setfilmizle.ltd/film/tutsak-2013/');
});

test('cekirdekSayfalariKesfet dizi S01E01 için tüm 4 HTTP çekirdeğini çözer ve hızlı adayları bekletmeden akıtır', async () => {
  const events = [];
  const t0 = Date.now();

  const mockFetch = async (url) => {
    if (url.includes('hdfilmizle.live/search/')) {
      return okJson([{ id: 503967, name: 'Bates Motel', year: 2013, slug: 'bates-motel', lang: 'dual', type: 'dizi' }]);
    }
    if (url.includes('roketdizi.life/arama-yap')) {
      return okHtml(`
        <a href="/dizi/bates-motel" aria-label="Bates Motel, 2013, Dram">
          <span>Bates Motel</span><span>Türkçe Dublaj</span>
        </a>
      `);
    }
    if (url.includes('setfilmizle.ltd/wp-admin/admin-ajax.php')) {
      return okJson({
        1: { title: 'Bates Motel', url: 'https://www.setfilmizle.ltd/dizi/bates-motel/', extra: { date: '2013', dil: 'Türkçe Dublaj' } },
      });
    }
    if (url.includes('setfilmizle.ltd/dizi/bates-motel/')) {
      return okHtml('<a href="https://www.setfilmizle.ltd/bolum/bates-motel-1-sezon-1-bolum/">1x1</a>');
    }
    if (url.includes('hdfilmcehennemi.land/wp-json/stmovie/search/')) {
      // Yavaş çekirdek simülasyonu — hızlılar önce onCandidate ile akmalı
      await new Promise((r) => setTimeout(r, 120));
      return okJson({
        9: { title: 'Bates Motel', url: 'https://www.hdfilmcehennemi.land/dizi/bates-motel/', extra: { date: '2013' } },
      });
    }
    if (url.includes('hdfilmcehennemi.land/dizi/bates-motel/')) {
      return okHtml('<a href="/bolum/bates-motel-1-sezon-1-bolum/">1x1</a>');
    }
    return { ok: false, status: 404, text: async () => '' };
  };

  const results = await cekirdekSayfalariKesfet({
    title: 'Bates Motel',
    originalTitle: 'Bates Motel',
    year: 2013,
    imdbId: 'tt2188671',
    type: 'tv',
    season: 1,
    episode: 1,
    fetchImpl: mockFetch,
    onCandidate: (c) => events.push({ core: c.core, url: c.url, elapsed: Date.now() - t0 }),
  });

  assert.equal(results.length, 4);
  assert.ok(results.some((r) => r.url === 'https://www.hdfilmizle.live/dizi/bates-motel/sezon-1/bolum-1/'));
  assert.ok(results.some((r) => r.url === 'https://roketdizi.life/dizi/bates-motel/sezon-1/bolum-1' && r.core === 'Flash'));
  assert.ok(results.some((r) => r.url === 'https://www.setfilmizle.ltd/bolum/bates-motel-1-sezon-1-bolum/' && r.core === 'Potassium'));
  assert.ok(results.some((r) => r.url === 'https://www.hdfilmcehennemi.land/bolum/bates-motel-1-sezon-1-bolum/' && r.core === 'Vanadium'));

  const fastIdx = events.findIndex((e) => e.core === 'hdfilmizle-live' || e.core === 'Flash');
  const slowIdx = events.findIndex((e) => e.core === 'Vanadium');
  assert.ok(fastIdx >= 0 && slowIdx > fastIdx, 'Hızlı çekirdekler yavaş Vanadium bitmeden onCandidate ile akmalı');
});

test('warmBrowserAdaylari hdfilmcehennemi.nl, cachedTvRoots slug override ve filmmakinesi.to üretir', () => {
  const tvAdaylar = warmBrowserAdaylari({
    title: 'Bates Motel',
    type: 'tv',
    season: 2,
    episode: 4,
    cachedTvRoots: [{ url: 'https://www.hdfilmcehennemi.nl/dizi/bates-motel-izle/' }],
  });
  assert.equal(tvAdaylar[0].url, 'https://www.hdfilmcehennemi.nl/dizi/bates-motel-izle/sezon-2/bolum-4/');
  assert.equal(tvAdaylar[0].core, 'warm-cache');
  assert.ok(tvAdaylar.some((a) => a.url === 'https://www.hdfilmcehennemi.nl/dizi/bates-motel/sezon-2/bolum-4/' && a.core === 'warm-nl'));
  assert.equal(tvAdaylar.some((a) => a.host === 'filmmakinesi.to'), false);

  const filmAdaylar = warmBrowserAdaylari({
    title: 'Gece Vurgunu',
    originalTitle: 'Nightcrawler',
    type: 'movie',
  });
  assert.deepEqual(
    filmAdaylar.map((a) => a.url),
    [
      'https://www.hdfilmcehennemi.nl/nightcrawler-izle/',
      'https://filmmakinesi.to/film/nightcrawler-izle/',
    ],
  );
});

test('roketdizi sonekli bolum URL kalibini (-c10 vb.) dizi sayfasindan cikarir', async () => {
  const mockFetch = async (url) => {
    if (url.includes('roketdizi.life/arama-yap')) {
      return okHtml('<a href="/dizi/fargo" aria-label="Fargo, 2014, Suc"><span>Fargo</span><span>Türkçe Dublaj</span></a>');
    }
    if (url === 'https://roketdizi.life/dizi/fargo') {
      return okHtml('<a href="/dizi/fargo/sezon-1/bolum-1-c10">1. Sezon 1. Bölüm</a>');
    }
    return { ok: false, status: 404, text: async () => '' };
  };

  const results = await cekirdekSayfalariKesfet({
    title: 'Fargo',
    originalTitle: 'Fargo',
    year: 2014,
    imdbId: 'tt2802850',
    type: 'tv',
    season: 1,
    episode: 1,
    fetchImpl: mockFetch,
  });

  const flash = results.find((r) => r.core === 'Flash');
  assert.ok(flash, 'Flash (roketdizi) sonekli bolum linkini bulmali');
  assert.equal(flash.url, 'https://roketdizi.life/dizi/fargo/sezon-1/bolum-1-c10');
});
