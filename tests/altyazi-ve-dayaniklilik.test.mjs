import test from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';

import { normalizeEt } from '../src/providers/vekil.js';
import {
  kaynakAltyaziAdaylari,
  altyaziVttMetni,
  altyaziAdaylari,
  altyaziOnbelleginiTemizle,
} from '../src/services/icerik/altyaziServisi.js';
import { canliAlanlariYenile, alanlariSifirla, alanYaniti } from '../src/providers/alanlar.js';
import { metinAl, jsonAl } from '../src/providers/ortakCekirdek.js';
import handler from '../api/[...all].js';
import { durumSiniflandir } from '../tools/saglayici-nobetci.mjs';

function sahteApiRes() {
  const res = new PassThrough();
  const chunks = [];
  res.on('data', (c) => chunks.push(Buffer.from(c)));
  res.headers = {};
  res.statusCode = 200;
  res.body = null;
  res.setHeader = (k, v) => { res.headers[String(k).toLowerCase()] = v; };
  res.status = (c) => { res.statusCode = c; return res; };
  res.send = (v) => { res.body = v; res.end(); return res; };
  res.json = (v) => { res.body = v; res.end(); return res; };
  res.bodyText = () => (res.body != null ? String(res.body) : Buffer.concat(chunks).toString('utf8'));
  return res;
}

test('vekil: oynatilabilirAltyazi url/src/file kabul eder, headers ve lang korur; kalite alani okunur', () => {
  const kayit = { onek: 'sp_nickel_', kodAdi: 'Nickel' };
  const norm = normalizeEt({
    url: 'https://cdn.example/master.m3u8',
    kalite: '4K',
    format: 'm3u8',
    subtitles: [
      { url: 'https://cdn.example/sub_tr.srt', label: 'Türkçe', lang: 'tr', headers: { Referer: 'https://site.example/', Host: 'evil.example' } },
      { file: 'https://cdn.example/sub_en.vtt', name: 'English', language: 'en' },
    ],
  }, kayit);

  assert.ok(norm);
  assert.equal(norm.quality, '4K');
  assert.equal(norm.subtitles.length, 2);
  assert.equal(norm.subtitles[0].src, 'https://cdn.example/sub_tr.srt');
  assert.equal(norm.subtitles[0].lang, 'tr');
  assert.deepEqual(norm.subtitles[0].headers, { Referer: 'https://site.example/' });
  assert.equal(norm.subtitles[1].src, 'https://cdn.example/sub_en.vtt');
  assert.equal(norm.subtitles[1].label, 'English');
  assert.equal(norm.subtitles[1].lang, 'en');
});

test('altyaziServisi: kaynakAltyaziAdaylari url+headers+lang okur; windows-1254 SRT VTT olur; Subsource cagrilmaz', async () => {
  const adaylar = kaynakAltyaziAdaylari({
    headers: { Referer: 'https://kaynak.example/' },
    subtitles: [
      { url: 'https://cdn.example/tr.srt', label: 'Türkçe', lang: 'tr' },
      { src: 'https://cdn.example/en.vtt', label: 'İngilizce', lang: 'en' },
    ],
  });
  assert.equal(adaylar.length, 2);
  assert.equal(adaylar[0].url, 'https://cdn.example/tr.srt');
  assert.equal(adaylar[0].dil, 'tr');
  assert.deepEqual(adaylar[0].headers, { Referer: 'https://kaynak.example/' });
  assert.equal(adaylar[1].dil, 'en');

  // Windows-1254 Turkce karakterler: ğ(F0) ü(FC) ş(FE) ö(F6) ç(E7) ı(FD) İ(DD)
  const win1254Prefix = Buffer.from('1\n00:00:01,000 --> 00:00:03,500\n', 'ascii');
  const win1254Tr = Buffer.from([0xF0, 0xFC, 0xFE, 0xF6, 0xE7, 0xFD, 0xDD, 0x0A]);
  const fullBytes = Buffer.concat([win1254Prefix, win1254Tr]);

  const oncekiFetch = globalThis.fetch;
  const istenenler = [];
  altyaziOnbelleginiTemizle();
  globalThis.fetch = async (u) => {
    const s = String(u);
    istenenler.push(s);
    if (s.includes('/api/proxy')) {
      return {
        ok: true,
        arrayBuffer: async () => fullBytes.buffer.slice(fullBytes.byteOffset, fullBytes.byteOffset + fullBytes.byteLength),
      };
    }
    if (s.includes('opensubtitles-v3.strem.io')) {
      return { ok: true, json: async () => ({ subtitles: [] }) };
    }
    if (s.includes('/api/subtitles')) {
      return { ok: true, json: async () => ({ altyazilar: [] }) };
    }
    return { ok: false, status: 404, json: async () => [] };
  };

  try {
    const vtt = await altyaziVttMetni(adaylar[0], 3000);
    assert.ok(vtt && vtt.startsWith('WEBVTT'));
    assert.match(vtt, /00:00:01\.000 --> 00:00:03\.500/);
    assert.match(vtt, /ğüşöçıİ/);
    assert.ok(istenenler.some((u) => u.includes('/api/proxy') && u.includes(encodeURIComponent('https://kaynak.example/'))));

    await altyaziAdaylari({ imdbId: 'tt0137523', title: 'Fight Club', type: 'movie' }, 2500);
    assert.equal(istenenler.some((u) => u.includes('subsource.net')), false, 'olu subsource cagrilmamali');
  } finally {
    altyaziOnbelleginiTemizle();
    globalThis.fetch = oncekiFetch;
  }
});

test('alanlar: erisilebilirMi 403/0-byte/CF challenge/CF Access reddeder, gercek 200 kabul eder', async () => {
  alanlariSifirla();
  try {
    const sahteFetch = async (u) => {
      const s = String(u);
      if (s.includes('izlelan.com')) {
        return {
          ok: true,
          json: async () => ({
            data: {
              domains: {
                sabot: 'https://noland-cf-access.example',
                noland: 'https://noland-403.example',
              },
              disabled: {},
            },
          }),
        };
      }
      if (s.includes('patr0nq')) {
        return {
          ok: true,
          text: async () => [
            'dizi79:https://noland-empty.example',
            'dizi79:https://noland-chl.example',
          ].join('\n'),
        };
      }
      if (s.includes('/api/proxy?url=')) {
        const hedef = decodeURIComponent(s.split('url=')[1].split('&')[0] || '');
        if (hedef.startsWith('https://dizi86.life')) return { status: 503, text: async () => 'down' };
        if (hedef.startsWith('https://noland-403')) return { status: 403, text: async () => 'forbidden' };
        if (hedef.startsWith('https://noland-empty')) return { status: 200, text: async () => '' };
        if (hedef.startsWith('https://noland-chl')) return { status: 200, text: async () => '<html>Just a moment...</html>' };
        if (hedef.startsWith('https://noland-cf-access')) {
          return { status: 200, url: 'https://x.cloudflareaccess.com/cdn-cgi/access/login', text: async () => 'Sign in' };
        }
      }
      return { ok: false, status: 404 };
    };

    const n = await canliAlanlariYenile(sahteFetch);
    assert.equal(n, 0, '403, 0-byte, CF challenge ve CF Access adaylari kabul edilmemeli');
    assert.equal(alanYaniti().domains['Spider-Woman'], 'https://dizi86.life');

    // Gecerli 200 aday gelirse guncellenmeli
    const gecerliFetch = async (u) => {
      const s = String(u);
      if (s.includes('patr0nq')) return { ok: true, text: async () => 'dizi79:https://dizi95.life' };
      if (s.includes('izlelan.com')) return { ok: false, status: 404 };
      if (s.includes('/api/proxy?url=')) {
        const hedef = decodeURIComponent(s.split('url=')[1].split('&')[0] || '');
        if (hedef.startsWith('https://dizi86.life')) return { status: 503, text: async () => 'down' };
        if (hedef.startsWith('https://dizi95.life')) return { status: 200, text: async () => '<html><body>OK</body></html>' };
      }
      return { ok: false, status: 404 };
    };
    const n2 = await canliAlanlariYenile(gecerliFetch);
    assert.equal(n2, 1);
    assert.equal(alanYaniti().domains['Spider-Woman'], 'https://dizi95.life');
  } finally {
    alanlariSifirla();
  }
});

test('ortakCekirdek: metinAl ve jsonAl ua iletir ve ag hatasinda 1 kez yeniden dener', async () => {
  const oncekiFetch = globalThis.fetch;
  let deneme = 0;
  let gorulenUa = '';
  globalThis.fetch = async (_, opts = {}) => {
    deneme += 1;
    gorulenUa = opts.headers?.['User-Agent'] || '';
    if (deneme === 1) throw new TypeError('fetch failed');
    if (deneme === 2) return new Response('<html>tamam</html>', { status: 200 });
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  try {
    const html = await metinAl('https://ornek.example/sayfa', { ua: 'CustomUA/2.5' });
    assert.equal(html, '<html>tamam</html>');
    assert.equal(deneme, 2);
    assert.equal(gorulenUa, 'CustomUA/2.5');

    const j = await jsonAl('https://ornek.example/api', { ua: 'CustomUA/2.5' });
    assert.deepEqual(j, { ok: true });
    assert.equal(gorulenUa, 'CustomUA/2.5');
  } finally {
    globalThis.fetch = oncekiFetch;
  }
});

test('api/[...all].js: hls_proxy X-Cp-Sp-Seed -> X-Sp uretir, % URIError firlatmaz, subtitles ref ile VTT doner', async () => {
  const oncekiFetch = globalThis.fetch;
  const giden = [];
  globalThis.fetch = async (url, opts = {}) => {
    const s = String(url);
    giden.push({ url: s, headers: opts.headers || {} });
    if (s.includes('/manifests/')) {
      return new Response('#EXTM3U\n#EXTINF:5,\nseg1.ts\n', { status: 200, headers: { 'content-type': 'application/vnd.apple.mpegurl' } });
    }
    if (s.includes('/sub_tr.srt')) {
      return new Response('1\n00:00:02,000 --> 00:00:04,000\nSelam\n', { status: 200, headers: { 'content-type': 'text/plain' } });
    }
    return new Response('ok', { status: 200, headers: { 'content-type': 'text/plain' } });
  };

  try {
    const hlsReq = {
      url: `/api/hls_proxy?url=${encodeURIComponent('https://fastplay.example/manifests/abc.m3u8')}&headers=${encodeURIComponent(JSON.stringify({ 'X-Cp-Sp-Seed': 'seed123' }))}`,
      method: 'GET',
      headers: { host: 'cinepulse.workers.dev', 'user-agent': 'Mozilla/5.0 Chrome/124.0.0.0' },
      socket: { remoteAddress: '10.0.0.2' },
    };
    const hlsRes = sahteApiRes();
    await handler(hlsReq, hlsRes);
    assert.equal(hlsRes.statusCode, 200);
    assert.match(giden[0].headers['X-Sp'], /^\d+\.[a-z0-9]+\.[0-9a-f]+$/);
    assert.equal(giden[0].headers['X-Cp-Sp-Seed'], undefined);

    const pctReq = {
      url: '/api/proxy?url=https%3A%2F%2Fornek.example%2F100%25valid',
      method: 'GET',
      headers: { host: 'cinepulse.workers.dev', 'user-agent': 'Mozilla/5.0 Chrome/124.0.0.0' },
      socket: { remoteAddress: '10.0.0.2' },
    };
    const pctRes = sahteApiRes();
    await handler(pctReq, pctRes);
    assert.equal(pctRes.statusCode, 200);
    assert.equal(pctRes.bodyText(), 'ok');

    const subReq = {
      url: `/api/subtitles?url=${encodeURIComponent('https://cdn.example/sub_tr.srt')}&ref=${encodeURIComponent('https://ref.example/')}`,
      method: 'GET',
      headers: { host: 'cinepulse.workers.dev', 'user-agent': 'Mozilla/5.0 Chrome/124.0.0.0' },
      socket: { remoteAddress: '10.0.0.2' },
    };
    const subRes = sahteApiRes();
    await handler(subReq, subRes);
    assert.equal(subRes.statusCode, 200);
    assert.match(subRes.body, /^WEBVTT/);
    assert.match(subRes.body, /00:00:02\.000 --> 00:00:04\.000/);
    const subCall = giden.find((g) => g.url.includes('/sub_tr.srt'));
    assert.equal(subCall.headers.Referer, 'https://ref.example/');
  } finally {
    globalThis.fetch = oncekiFetch;
  }
});

test('saglayici-nobetci: durumSiniflandir tum 7 durumu dogru ayirir', () => {
  assert.equal(durumSiniflandir({ kokDurum: 200, akisAdeti: 2 }), 'OK');
  assert.equal(durumSiniflandir({ kokDurum: 200, akisAdeti: 1, altyaziHata: true }), 'DEGRADED_SUBTITLE');
  assert.equal(durumSiniflandir({ kokDurum: 200, akisAdeti: 0 }), 'SCHEMA_DRIFT');
  assert.equal(durumSiniflandir({ kokDurum: 403, akisAdeti: 0, kokEngelTipi: 'CF_CHALLENGE' }), 'CF_CHALLENGE');
  assert.equal(durumSiniflandir({ kokDurum: 200, akisAdeti: 0, kokEngelTipi: 'CF_ACCESS' }), 'CF_ACCESS');
  assert.equal(durumSiniflandir({ kokDurum: 0, akisAdeti: 0 }), 'DOMAIN_DEAD');
  assert.equal(durumSiniflandir({ kokDurum: 200, akisAdeti: 0, kokEngelTipi: 'EMPTY_BODY' }), 'DOMAIN_DEAD');
  assert.equal(durumSiniflandir({ kokDurum: 200, akisAdeti: 0, ustAkis403: true }), 'UPSTREAM_403');
});
