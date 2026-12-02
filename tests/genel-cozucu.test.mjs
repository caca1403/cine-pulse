import test from 'node:test';
import assert from 'node:assert/strict';

import {
  isAdOrTrackerUrl,
  detectStreamFormat,
  isValidMediaStreamUrl,
  packageStreamHeaders,
  detectSniffPlatform,
  clearSniffCache,
  genelAkisCoz
} from '../src/providers/genelCozucu.js';

test('medya URL filtresi gecerli akis formatlarini tanir ve gecersizleri reddeder', () => {
  assert.equal(detectStreamFormat('https://cdn.example.com/hls/master.m3u8?token=123'), 'm3u8');
  assert.equal(detectStreamFormat('https://cdn.example.com/dash/manifest.mpd'), 'mpd');
  assert.equal(detectStreamFormat('https://cdn.example.com/video/720p.mp4?expires=99'), 'mp4');
  assert.equal(detectStreamFormat('https://cdn.example.com/seg/init.m4s'), 'm4s');
  assert.equal(detectStreamFormat('https://cdn.example.com/txt/master'), 'm3u8');
  assert.equal(detectStreamFormat('https://cdn.example.com/embed/12345'), null);

  assert.equal(isValidMediaStreamUrl('https://cdn.example.com/hls/master.m3u8'), true);
  assert.equal(isValidMediaStreamUrl('http://cdn.example.com/video.mp4'), true);
  assert.equal(isValidMediaStreamUrl('ftp://cdn.example.com/video.mp4'), false);
  assert.equal(isValidMediaStreamUrl('https://cdn.example.com/player.html'), false);
  assert.equal(isValidMediaStreamUrl('not-a-url'), false);
});

test('reklam ve izleyici URLleri kesin olarak reddedilir', () => {
  const blockedUrls = [
    'https://googleads.g.doubleclick.net/pagead/ads.mp4',
    'https://pagead2.googlesyndication.com/video/preroll.m3u8',
    'https://www.google-analytics.com/collect.mp4',
    'https://cdn.example.com/ads/preroll.mp4',
    'https://cdn.example.com/vast/banner.m3u8',
    'https://cdn.example.com/videosample.mp4',
    'https://serve.popads.net/stream.mp4',
    'https://mc.yandex.ru/watch/video.mp4'
  ];
  for (const url of blockedUrls) {
    assert.equal(isAdOrTrackerUrl(url), true, `reklam olarak yakalanmali: ${url}`);
    assert.equal(isValidMediaStreamUrl(url), false, `gecerli medya sayilmamali: ${url}`);
  }
});

test('baslik ve cookie paketleme Referer, Origin, User-Agent ve Cookie alanlarini temizler', () => {
  const packaged = packageStreamHeaders(
    {
      referer: 'https://embed.example.com/player/1',
      'user-agent': 'CinePulse-UA/1.0',
      cookie: 'cf_clearance=abc',
      host: 'should-be-dropped.com',
      'content-length': '999',
      connection: 'keep-alive',
      'X-Custom': 'ok'
    },
    {
      embedUrl: 'https://embed.example.com/player/1',
      cookie: 'session=xyz'
    }
  );

  assert.equal(packaged.Referer, 'https://embed.example.com/player/1');
  assert.equal(packaged.Origin, 'https://embed.example.com');
  assert.equal(packaged['User-Agent'], 'CinePulse-UA/1.0');
  assert.equal(packaged.Cookie, 'cf_clearance=abc; session=xyz');
  assert.equal(packaged['X-Custom'], 'ok');
  assert.equal('host' in packaged, false);
  assert.equal('content-length' in packaged, false);
  assert.equal('connection' in packaged, false);
});

test('platform algilama Electron -> Android -> Web sirasini izler', () => {
  const electronWin = { CinePulseDesktop: { isDesktop: true, sniffStream: async () => null } };
  assert.equal(detectSniffPlatform(electronWin), 'electron');

  const androidWin = {
    Capacitor: { isNativePlatform: () => true },
    CinePulseWebView: { sniffStream: () => {} }
  };
  assert.equal(detectSniffPlatform(androidWin), 'android');

  assert.equal(detectSniffPlatform({}), 'web');
});

test('Electron adaptoru m3u8 akisi ve basliklari yakalar ve kisa sureli onbellege alir', async () => {
  clearSniffCache();
  let calls = 0;
  const mockWin = {
    CinePulseDesktop: {
      isDesktop: true,
      sniffStream: async (url, opts) => {
        calls += 1;
        return {
          ok: true,
          streamUrl: 'https://edge1.cdn.example/live/index.m3u8?t=1',
          format: 'm3u8',
          headers: {
            Referer: opts.referer || url,
            'User-Agent': 'Electron-Test/1.0',
            Origin: 'https://player.example.com',
            Cookie: 'sid=42'
          },
          embedUrl: url
        };
      }
    }
  };

  const res1 = await genelAkisCoz('https://player.example.com/embed/99', {
    win: mockWin,
    referer: 'https://site.example.com/',
    cacheTtlMs: 60_000
  });
  assert.equal(res1.streamUrl, 'https://edge1.cdn.example/live/index.m3u8?t=1');
  assert.equal(res1.format, 'm3u8');
  assert.equal(res1.headers.Referer, 'https://site.example.com/');
  assert.equal(res1.headers['User-Agent'], 'Electron-Test/1.0');
  assert.equal(res1.headers.Origin, 'https://player.example.com');
  assert.equal(res1.headers.Cookie, 'sid=42');

  const res2 = await genelAkisCoz('https://player.example.com/embed/99', {
    win: mockWin,
    referer: 'https://site.example.com/',
    cacheTtlMs: 60_000
  });
  assert.deepEqual(res2, res1);
  assert.equal(calls, 1);
});

test('Electron adaptoru reklam URL dondururse sonuc elenir ve null doner', async () => {
  clearSniffCache();
  const mockWin = {
    CinePulseDesktop: {
      isDesktop: true,
      sniffStream: async () => ({
        ok: true,
        streamUrl: 'https://doubleclick.net/ads/preroll.mp4',
        format: 'mp4',
        headers: {}
      })
    }
  };

  const res = await genelAkisCoz('https://player.example.com/embed/ad-only', {
    win: mockWin,
    cache: false
  });
  assert.equal(res, null);
});

test('Android WebView koprusu __cinepulseSniffStream uzerinden mp4 + cookie dondurur', async () => {
  clearSniffCache();
  const mockWin = {
    Capacitor: { isNativePlatform: () => true },
    CinePulseWebView: {
      sniffStream: (requestId, url, _timeoutMs, referer) => {
        queueMicrotask(() => {
          mockWin.__cinepulseSniffStream(requestId, JSON.stringify({
            ok: true,
            streamUrl: 'https://media.example.org/stream/720.mp4?k=9',
            format: 'mp4',
            headers: {
              Referer: referer || url,
              'User-Agent': 'Android-WebView/124',
              Cookie: 'cf=ok'
            },
            embedUrl: url
          }));
        });
      }
    }
  };

  const res = await genelAkisCoz('https://embed.example.org/v/12', {
    win: mockWin,
    referer: 'https://embed.example.org/',
    cache: false
  });
  assert.equal(res.streamUrl, 'https://media.example.org/stream/720.mp4?k=9');
  assert.equal(res.format, 'mp4');
  assert.equal(res.headers.Referer, 'https://embed.example.org/');
  assert.equal(res.headers['User-Agent'], 'Android-WebView/124');
  assert.equal(res.headers.Cookie, 'cf=ok');
});

test('Web fallback HTML icinden reklam olmayan ilk medya akisini yakalar', async () => {
  clearSniffCache();
  const fakeFetch = async () => ({
    ok: true,
    text: async () => `
      <script>
        var ad = "https://doubleclick.net/ads/preroll.mp4";
        var src = "https:\\/\\/cdn.video.test\\/hls\\/master.m3u8?auth=1";
      </script>
    `
  });

  const res = await genelAkisCoz('https://web-embed.test/watch/1', {
    win: {},
    fetchImpl: fakeFetch,
    referer: 'https://web-embed.test/',
    cache: false
  });
  assert.equal(res.streamUrl, 'https://cdn.video.test/hls/master.m3u8?auth=1');
  assert.equal(res.format, 'm3u8');
  assert.equal(res.headers.Referer, 'https://web-embed.test/');
});

test('timeout asiminda adaptor asili kalmaz ve null doner', async () => {
  clearSniffCache();
  const slowWin = {
    CinePulseDesktop: {
      isDesktop: true,
      sniffStream: () => new Promise(() => {})
    }
  };

  const started = Date.now();
  const res = await genelAkisCoz('https://slow.example.com/embed/1', {
    win: slowWin,
    timeoutMs: 80,
    cache: false
  });
  const elapsed = Date.now() - started;

  assert.equal(res, null);
  assert.ok(elapsed < 1000, `timeout cok uzun surdu: ${elapsed}ms`);
});
