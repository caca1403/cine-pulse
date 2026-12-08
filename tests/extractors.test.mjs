import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EXTRACTOR_KAYIT,
  extractorBul,
  embedCoz,
  vidmolyCoz,
  firePlayerCoz,
  firePlayerHashCikar,
  pilavyerCoz,
  okRuCoz,
  sibnetCoz,
  pixeldrainCoz,
  dzenCoz,
} from '../src/providers/extractors/index.js';
import { evalPaketCoz, hlsDogrula } from '../src/providers/extractors/ortak.js';

function textRes(body, status = 200, url = '', ct = 'text/html; charset=utf-8') {
  const r = new Response(body, { status, headers: { 'Content-Type': ct } });
  if (url) Object.defineProperty(r, 'url', { value: url });
  return r;
}

function jsonRes(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('extractorBul: bilinen 7 barındırıcıyı eşleştirir, bilinmeyene null döner', () => {
  assert.equal(EXTRACTOR_KAYIT.length, 7);
  assert.equal(extractorBul('https://pilavyerplay.top/assets/js/s.php?s=abc')?.id, 'pilavyer');
  assert.equal(extractorBul('https://dtpasn.com/video/abcdef0123456789abcdef0123456789')?.id, 'fireplayer');
  assert.equal(extractorBul('https://vidpapi.xyz/player/index.php?data=deadbeef1234')?.id, 'fireplayer');
  assert.equal(extractorBul('https://vidmoly.biz/embed-rfbmfppwdcke.html')?.id, 'vidmoly');
  assert.equal(extractorBul('https://siyah.test/bemoly/bemoly.php?url=https://vidmoly.net/embed-x.html')?.id, 'vidmoly');
  assert.equal(extractorBul('https://ok.ru/videoembed/4106650585647')?.id, 'okru');
  assert.equal(extractorBul('https://video.sibnet.ru/shell.php?videoid=12345')?.id, 'sibnet');
  assert.equal(extractorBul('https://pixeldrain.com/u/AbCdEf12')?.id, 'pixeldrain');
  assert.equal(extractorBul('https://dzen.ru/embed/v12345')?.id, 'dzen');
  assert.equal(extractorBul('https://bilinmeyen-site.example/embed/1'), null);
});

test('vidmolyCoz: doğrudan m3u8, Dean Edwards paket, cp-kn-adres, altyazı ve CF engel reddi', async (t) => {
  const origFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = origFetch; });

  const masterPl = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="Türkçe Dublaj",LANGUAGE="tr",URI="tr.m3u8"
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="İngilizce Dublaj",LANGUAGE="en",URI="en.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=2000000,RESOLUTION=1920x1080,AUDIO="aud"
v1.m3u8`;
  const varPl = `#EXTM3U
#EXTINF:4.0,
seg0.ts`;

  // 1) Packed JS + subtitle track + bemoly wrapper
  const packed = `eval(function(p,a,c,k,e,d){while(c--)if(k[c])p=p.replace(new RegExp('\\\\b'+c.toString(a)+'\\\\b','g'),k[c]);return p}('0:[{1:"2://3.4/5/6.7"}],8:[{1:"2://3.4/9.a",b:"Türkçe"}]',12,12,'sources|file|https|cdn|vidmoly|v1|master|m3u8|tracks|sub|vtt|label'.split('|'),0,{}))`;
  assert.match(evalPaketCoz(packed), /https:\/\/cdn\.vidmoly\/v1\/master\.m3u8/);

  globalThis.fetch = async (url) => {
    const s = String(url);
    if (s.includes('vidmoly.net/embed-packed.html')) return textRes(`<script>${packed}</script>`);
    if (s.includes('vidmoly.net/embed-meta.html')) {
      return textRes(`<meta name="cp-kn-adres" content="https://cdn.vidmoly/v1/master.m3u8">`);
    }
    if (s.includes('vidmoly.net/embed-cf.html')) {
      return textRes('<title>Just a moment...</title>');
    }
    if (s.endsWith('/master.m3u8')) return textRes(masterPl, 200, s, 'application/vnd.apple.mpegurl');
    if (s.endsWith('/v1.m3u8')) return textRes(varPl, 200, s, 'application/vnd.apple.mpegurl');
    if (s.endsWith('/seg0.ts')) return new Response(new Uint8Array([0x47, 0x40, 0x00, 0x10]), { status: 206 });
    return textRes('', 404);
  };

  const r1 = await vidmolyCoz('https://site.test/bemoly/bemoly.php?url=https://vidmoly.net/embed-packed.html', {
    referer: 'https://site.test/',
  });
  assert.ok(r1);
  assert.equal(r1.extractor, 'vidmoly');
  assert.equal(r1.url, 'https://cdn.vidmoly/v1/master.m3u8');
  assert.equal(r1.quality, '1080p');
  assert.equal(r1.trSes, true);
  assert.equal(r1.sesSayisi, 2);
  assert.equal(r1.subtitles.length, 1);

  const r2 = await vidmolyCoz('https://vidmoly.net/embed-meta.html');
  assert.equal(r2?.url, 'https://cdn.vidmoly/v1/master.m3u8');

  const r3 = await vidmolyCoz('https://vidmoly.net/embed-cf.html');
  assert.equal(r3, null);
});

test('hlsDogrula: "İngilizce Dublaj" etiketini trSes olarak işaretlemez', async () => {
  const pl = `#EXTM3U
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="aud",NAME="İngilizce Dublaj",LANGUAGE="en",URI="en.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=1000000,RESOLUTION=1280x720,AUDIO="aud"
v.m3u8`;
  const fakeFetch = async () => textRes(pl, 200, 'https://cdn.test/master.m3u8', 'application/vnd.apple.mpegurl');
  const hls = await hlsDogrula('https://cdn.test/master.m3u8', {}, { parcaKontrol: false, fetchFn: fakeFetch });
  assert.ok(hls);
  assert.equal(hls.trSes, false);
  assert.equal(hls.kalite, '720p');
});

test('firePlayerCoz: HLS ve MP4 JSON yanıtlarını çözer, hash yoksa null döner', async () => {
  assert.equal(firePlayerHashCikar('https://vidpapi.xyz/player/index.php?data=abc1234567'), 'abc1234567');
  assert.equal(firePlayerHashCikar('https://dtpasn.com/video/0123456789abcdef0123'), '0123456789abcdef0123');
  assert.equal(firePlayerHashCikar('https://vidpapi.xyz/player/index.php'), '');

  const fakeFetch = async (url, init) => {
    const s = String(url);
    if (s.includes('do=getVideo') && init?.method === 'POST') {
      if (s.includes('data=hls12345678')) {
        return jsonRes({
          hls: true,
          videoSource: 'https://cdn.fire.test/master.txt',
          subtitles: [{ file: '/subs/tr.vtt', label: 'Türkçe', lang: 'tr' }],
        });
      }
      if (s.includes('data=mp412345678')) {
        return jsonRes({ hls: false, videoSource: 'https://cdn.fire.test/video.mp4' });
      }
    }
    if (s.endsWith('/master.txt')) return textRes('#EXTM3U\n#EXTINF:5,\nseg.ts', 200, s, 'application/vnd.apple.mpegurl');
    if (s.endsWith('/video.mp4')) return new Response(new Uint8Array([0, 0, 0, 20, 0x66, 0x74, 0x79, 0x70]), { status: 206, headers: { 'Content-Type': 'video/mp4' } });
    return textRes('', 404);
  };

  const rHls = await firePlayerCoz('https://vidpapi.xyz/player/index.php?data=hls12345678', {
    referer: 'https://site.test/',
    fetchFn: fakeFetch,
  });
  assert.equal(rHls?.format, 'm3u8');
  assert.equal(rHls?.isHls, true);
  assert.equal(rHls?.subtitles[0]?.lang, 'tr');

  const rMp4 = await firePlayerCoz('https://dtpasn.com/video/mp412345678', { fetchFn: fakeFetch });
  assert.equal(rMp4?.format, 'mp4');
  assert.equal(rMp4?.isHls, false);

  const rBad = await firePlayerCoz('https://vidpapi.xyz/player/index.php', { fetchFn: fakeFetch });
  assert.equal(rBad, null);
});

test('pilavyerCoz: token ve URL girişi, fallbackReferer ve altyazıları çözer', async (t) => {
  const origFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = origFetch; });

  globalThis.fetch = async (url, init = {}) => {
    const s = String(url);
    if (s.includes('/assets/js/s.php?s=pvTok')) {
      const ref = init?.headers?.Referer || init?.headers?.referer || '';
      if (ref.includes('ddizimom.net')) return textRes('', 403);
      return textRes(`window.__PLAYER__ = ${JSON.stringify({
        stream: 'https:\\/\\/cdn.pilavyer.test\\/v\\/master.m3u8',
        subs: [{ src: 'https://cdn.pilavyer.test/tr.vtt', lang: 'tr', label: 'Türkçe' }],
      })};`);
    }
    if (s.endsWith('/master.m3u8')) {
      return textRes('#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,NAME="Türkçe",LANGUAGE="tr"\n#EXTINF:4,\nseg.ts', 200, s, 'application/vnd.apple.mpegurl');
    }
    if (s.endsWith('/seg.ts')) return new Response(new Uint8Array(32), { status: 206 });
    return textRes('', 404);
  };

  const res = await pilavyerCoz('pvTok', {
    playerOrigin: 'https://pilavyerplay.top',
    referer: 'https://ddizimom.net/',
    fallbackReferer: 'https://ddizimom.biz/',
  });
  assert.ok(res);
  assert.equal(res.extractor, 'pilavyer');
  assert.equal(res.url, 'https://cdn.pilavyer.test/v/master.m3u8');
  assert.equal(res.trSes, true);
  assert.equal(res.subtitles.length, 1);

  const fromUrl = await embedCoz('https://pilavyerplay.top/assets/js/s.php?s=pvTok', {
    referer: 'https://ddizimom.biz/',
  });
  assert.equal(fromUrl?.url, 'https://cdn.pilavyer.test/v/master.m3u8');
});

test('okRuCoz ve sibnetCoz: metadata/HLS/MP4 ve göreli src çözümler', async () => {
  const hlsMeta = JSON.stringify({
    flashvars: {
      metadata: JSON.stringify({
        hlsMasterPlaylistUrl: 'https://vd1.okcdn.ru/video.m3u8',
        videos: [{ name: 'sd', url: 'https://vd1.okcdn.ru/sd.mp4' }],
      }),
    },
  }).replace(/"/g, '&quot;');

  const mp4Meta = JSON.stringify({
    flashvars: {
      metadata: {
        videos: [
          { name: 'low', url: 'https://vd1.okcdn.ru/low.mp4' },
          { name: 'full', url: 'https://vd1.okcdn.ru/full.mp4' },
          { name: 'hd', url: 'https://vd1.okcdn.ru/hd.mp4' },
        ],
      },
    },
  }).replace(/"/g, '&quot;');

  const fakeFetch = async (url) => {
    const s = String(url);
    if (s.includes('/videoembed/111')) return textRes(`<div data-options="${hlsMeta}"></div>`);
    if (s.includes('/videoembed/222')) return textRes(`<div data-options="${mp4Meta}"></div>`);
    if (s.includes('sibnet.ru/shell.php')) {
      return textRes(`<script>player.src([{ src: "/v/abc/video.mp4", type: "video/mp4" }]);</script>`);
    }
    if (s.endsWith('/v/abc/video.mp4')) {
      return new Response(new Uint8Array(64), { status: 206, headers: { 'Content-Type': 'video/mp4' } });
    }
    return textRes('', 404);
  };

  const okHls = await okRuCoz('https://ok.ru/videoembed/111', { fetchFn: fakeFetch });
  assert.equal(okHls?.format, 'm3u8');
  assert.equal(okHls?.url, 'https://vd1.okcdn.ru/video.m3u8');

  const okMp4 = await okRuCoz('https://ok.ru/videoembed/222', { fetchFn: fakeFetch });
  assert.equal(okMp4?.format, 'mp4');
  assert.equal(okMp4?.quality, '1080p');
  assert.equal(okMp4?.url, 'https://vd1.okcdn.ru/full.mp4');

  const sib = await sibnetCoz('https://video.sibnet.ru/shell.php?videoid=99', { fetchFn: fakeFetch });
  assert.equal(sib?.extractor, 'sibnet');
  assert.equal(sib?.url, 'https://video.sibnet.ru/v/abc/video.mp4');
});

test('pixeldrainCoz ve dzenCoz: /api/file ile dzen HLS/MP4 çözümler', async () => {
  const pd = await pixeldrainCoz('https://pixeldrain.com/u/TestId42', { dogrula: false });
  assert.equal(pd?.extractor, 'pixeldrain');
  assert.equal(pd?.url, 'https://pixeldrain.com/api/file/TestId42');
  assert.equal(pd?.format, 'mp4');

  const dzHls = await dzenCoz('https://dzen.ru/embed/xyz', {
    html: '<script>var s = "https:\\/\\/cdn.dzen.test\\/master.m3u8";</script>',
    dogrula: false,
  });
  assert.equal(dzHls?.extractor, 'dzen');
  assert.equal(dzHls?.format, 'm3u8');
  assert.equal(dzHls?.url, 'https://cdn.dzen.test/master.m3u8');

  const dzMp4 = await dzenCoz('https://dzen.ru/embed/xyz2', {
    html: '<script>var s = "https://cdn.dzen.test/video.mp4";</script>',
    dogrula: false,
  });
  assert.equal(dzMp4?.format, 'mp4');
  assert.equal(dzMp4?.url, 'https://cdn.dzen.test/video.mp4');
});
