import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { traktTokenKopru } from '../api/_traktToken.js';

function sahteReq(method = 'POST', env = null) {
  return { method, headers: {}, ...(env ? { env } : {}) };
}

function sahteRes() {
  const headers = new Map();
  let govde = '';
  return {
    statusCode: 200,
    setHeader(k, v) { headers.set(String(k).toLowerCase(), String(v)); },
    getHeader(k) { return headers.get(String(k).toLowerCase()); },
    end(chunk) { if (chunk !== undefined) govde += String(chunk); },
    get body() { return govde; },
  };
}

test('Sulfur: gömülü oynatıcı (/play, /embed, /api/proxy) ve desteklenmeyen protokoller asla döndürülmez', async () => {
  const eskiFetch = globalThis.fetch;
  const istenenUrller = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    istenenUrller.push(u);
    if (u.includes('api.themoviedb.org')) {
      return new Response(JSON.stringify({ id: 27205, title: 'Inception', release_date: '2010-07-16' }), { status: 200 });
    }
    if (u.includes('/api/movies/by-tmdb/27205')) {
      return new Response(JSON.stringify({
        id: 113,
        m3u8Url: 'setfilmizle::aHR0cHM6Ly9leGFtcGxlLmNvbQ==',
        sources: [
          { id: 1, provider: 'vidrame', isActive: true, m3u8Url: 'https://s6.dizisol.com/play?id=abc' },
          { id: 2, provider: 'imagestoo', isActive: true, m3u8Url: 'https://s8.dizisol.com/play?id=def' },
          { id: 3, provider: 'hdfilmizle', isActive: true, m3u8Url: '/api/proxy/hdfilmizle/play/3975' },
          { id: 4, provider: 'unknown', isActive: true, m3u8Url: 'https://example.com/embed/999' },
        ],
      }), { status: 200 });
    }
    if (u.includes('/api/playback/load-mixi/config')) {
      return new Response(JSON.stringify({ origins: [], providers: {}, ipBindingOrigins: [] }), { status: 200 });
    }
    return new Response('<html>embed</html>', { status: 200, headers: { 'content-type': 'text/html' } });
  };

  try {
    const { getStreams } = await import('../src/providers/cekirdekler/sulfur.js');
    const sonuc = await getStreams('27205', 'movie');
    assert.deepEqual(sonuc, []);
    assert.equal(istenenUrller.some((u) => u.includes('s6.dizisol.com')), false);
    assert.equal(istenenUrller.some((u) => u.includes('s8.dizisol.com')), false);
    assert.equal(istenenUrller.some((u) => u.includes('/api/proxy/hdfilmizle/play')), false);
    assert.equal(istenenUrller.some((u) => u.includes('example.com/embed')), false);
  } finally {
    globalThis.fetch = eskiFetch;
  }
});

test('Sulfur: biletli dosyaload akışı + çapraz kökenli segment 403 -> referer\'siz 200 doğrulaması geçer', async () => {
  const eskiFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    const hdrs = init.headers || {};
    if (u.includes('api.themoviedb.org')) {
      return new Response(JSON.stringify({ id: 46786, name: 'Bates Motel', first_air_date: '2013-03-18' }), { status: 200 });
    }
    if (u.includes('/api/movies/by-tmdb/46786')) {
      return new Response(JSON.stringify({
        id: 7595,
        sources: [
          { id: 147322, provider: 'dosyaload', isActive: true, m3u8Url: 'https://load-mixi.dizisol24.workers.dev/play?id=92n2mvdf66gt' },
        ],
      }), { status: 200 });
    }
    if (u.includes('/api/playback/load-mixi/config')) {
      return new Response(JSON.stringify({
        origins: ['https://load-mixi.dizisol24.workers.dev'],
        providers: { 'load-mixi': ['https://load-mixi.dizisol24.workers.dev'] },
        ipBindingOrigins: ['https://load-mixi.dizisol24.workers.dev'],
      }), { status: 200 });
    }
    if (u === 'https://load-mixi.dizisol24.workers.dev/viewer-proof') {
      return new Response(JSON.stringify({ proof: 'proof-ok' }), { status: 200 });
    }
    if (u === 'https://dizisol.com/api/playback/load-mixi') {
      return new Response(JSON.stringify({
        playUrl: 'https://dizisol.com/api/dosyaload/master.m3u8?id=92n2mvdf66gt',
        subtitleTr: 'https://dizisol.com/subs/tr.vtt',
      }), { status: 200 });
    }
    if (u === 'https://dizisol.com/api/dosyaload/master.m3u8?id=92n2mvdf66gt') {
      return new Response([
        '#EXTM3U',
        '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",LANGUAGE="tr",NAME="Türkçe Ses",URI="/api/dosyaload/tr"',
        '#EXT-X-STREAM-INF:BANDWIDTH=1500000,RESOLUTION=1280x720',
        '/api/dosyaload/child?id=92n2mvdf66gt',
      ].join('\n'), { status: 200 });
    }
    if (u === 'https://dizisol.com/api/dosyaload/child?id=92n2mvdf66gt') {
      return new Response([
        '#EXTM3U',
        '#EXTINF:6.0,',
        'https://playhls100.pics/process/seg0.ts',
      ].join('\n'), { status: 200 });
    }
    if (u === 'https://playhls100.pics/process/seg0.ts') {
      if (hdrs.Referer || hdrs.Origin) {
        return new Response('<html>403</html>', { status: 403, headers: { 'content-type': 'text/html' } });
      }
      return new Response(new Uint8Array(32).fill(0x47), {
        status: 200,
        headers: { 'content-type': 'video/mp2t' },
      });
    }
    return new Response('', { status: 404 });
  };

  try {
    const { getStreams } = await import('../src/providers/cekirdekler/sulfur.js');
    const sonuc = await getStreams('46786', 'tv', 2, 3);
    assert.equal(sonuc.length, 1);
    assert.equal(sonuc[0].name, 'Sulfur');
    assert.equal(sonuc[0].isHls, true);
    assert.equal(sonuc[0].isDirectVideo, true);
    assert.equal(sonuc[0].oncedenDogrulandi, true);
    assert.equal(sonuc[0].trSes, true);
    assert.equal(sonuc[0].trAltyazi, true);
    assert.equal(sonuc[0].subtitles.length, 1);
    assert.equal(sonuc[0].headers?.Referer, undefined);
    assert.equal(sonuc[0].headers?.Origin, undefined);
    assert.ok(sonuc[0].headers?.['User-Agent']);
  } finally {
    globalThis.fetch = eskiFetch;
  }
});

test('Trakt köprüsü: WAF engeli olmaması için Trakt başlıklarını gönderir ve 404/400 durumunu aynen geçirir', async () => {
  const eskiFetch = globalThis.fetch;
  const istekler = [];
  globalThis.fetch = async (url, init) => {
    istekler.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    return new Response('', { status: 404 });
  };

  try {
    const res = sahteRes();
    await traktTokenKopru(
      sahteReq('POST'),
      res,
      { code: 'bad-code', client_id: 'cid-123' },
      { TRAKT_CLIENT_SECRET: 'cf-secret-xyz' },
    );
    assert.equal(res.statusCode, 404);
    assert.equal(istekler.length, 1);
    assert.equal(istekler[0].headers['trakt-api-version'], '2');
    assert.equal(istekler[0].headers['trakt-api-key'], 'cid-123');
    assert.ok(istekler[0].headers['User-Agent']?.includes('CinePulse'));
    assert.equal(istekler[0].body.client_secret, 'cf-secret-xyz');
  } finally {
    globalThis.fetch = eskiFetch;
  }
});

test('traktService.js istemci paketine TRAKT_CLIENT_SECRET gömmez', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'src/services/icerik/traktService.js'), 'utf8');
  assert.equal(/client_secret\s*[:=]\s*['"][a-f0-9]{16,}['"]/i.test(src), false);
});
