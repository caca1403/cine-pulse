import test from 'node:test';
import assert from 'node:assert/strict';

import { fetchDramalarDetails } from '../src/services/kaynak/dramalarScraper.js';
import { fetchDramaDetails } from '../src/services/kaynak/dramaDizilerimScraper.js';
import { fetchDramaIzleseneDetails } from '../src/services/kaynak/dramaizleseneScraper.js';
import { searchShortizle } from '../src/services/kaynak/shortizleScraper.js';

test('kısa dizi kazıyıcıları Android APK ortamında apiUrl ile yerel ağ geçidine yönlenir', async (t) => {
  const origWindow = globalThis.window;
  const origFetch = globalThis.fetch;
  const gateway = 'http://127.0.0.1:45678/cp-tok';
  const calls = [];

  t.after(() => {
    globalThis.window = origWindow;
    globalThis.fetch = origFetch;
  });

  globalThis.window = {
    location: { hostname: 'localhost', protocol: 'https:' },
    Capacitor: { isNativePlatform: () => true },
    CinePulseNative: { getApiOrigin: () => gateway },
  };
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    return new Response('<html><title>Test</title></html>', {
      status: 200,
      headers: { 'Content-Type': 'text/html' },
    });
  };

  await fetchDramalarDetails('test-dizi').catch(() => null);
  await fetchDramaDetails('test-dizi').catch(() => null);
  await fetchDramaIzleseneDetails('test-dizi').catch(() => null);
  await searchShortizle('test-dizi', 1).catch(() => null);

  assert.ok(calls.some((u) => u.startsWith(`${gateway}/api/dml/`)), `dml APK geçidine gitmeli: ${calls}`);
  assert.ok(calls.some((u) => u.startsWith(`${gateway}/api/ddz/`)), `ddz APK geçidine gitmeli: ${calls}`);
  assert.ok(calls.some((u) => u.startsWith(`${gateway}/api/diz/`)), `diz APK geçidine gitmeli: ${calls}`);
  assert.ok(calls.some((u) => u.startsWith(`${gateway}/api/sz/`)), `sz APK geçidine gitmeli: ${calls}`);
});
