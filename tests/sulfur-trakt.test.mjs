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
