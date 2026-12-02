import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function mockLocalStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
    clear() { store.clear(); },
  };
}

test('PlayerModal loadEpisode: bolum degisiminde saveWatchProgress ve data_changed olayi tetiklenir', () => {
  const src = fs.readFileSync(path.resolve('src/components/player/PlayerModal.js'), 'utf8');
  const idx = src.indexOf('startServerDiscovery({ isEpisodeSwitch: true })');
  assert.ok(idx > 0, 'isEpisodeSwitch blogu bulunamadi');
  const slice = src.slice(idx, idx + 1500);
  assert.match(slice, /saveWatchProgress\s*\(/);
  assert.match(slice, /season:\s*currentSeason/);
  assert.match(slice, /episode:\s*currentEpisode/);
  assert.match(slice, /cinepulse_data_changed/);
});

test('traktService performFullSync: hem izlenenleri (sync/history) hem devam edenleri (scrobble/pause) Trakt a gonderir', async () => {
  const prevStorage = globalThis.localStorage;
  const prevFetch = globalThis.fetch;
  const prevWindow = globalThis.window;

  globalThis.localStorage = mockLocalStorage({
    cinepulse_trakt_token: JSON.stringify({
      access_token: 'tok-123',
      created_at: Math.floor(Date.now() / 1000),
      expires_in: 7200000,
    }),
  });
  globalThis.window = { dispatchEvent: () => true };

  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const s = String(url);
    calls.push({ url: s, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
    if (s.includes('/sync/playback')) return { ok: true, json: async () => [] };
    if (s.includes('/sync/watched/')) return { ok: true, json: async () => [] };
    if (s.includes('/sync/history')) return { ok: true, json: async () => ({ added: { movies: 1, episodes: 1 }, not_found: {} }) };
    if (s.includes('/scrobble/pause')) return { ok: true, json: async () => ({ action: 'pause' }) };
    return { ok: false, status: 404, text: async () => 'not found' };
  };

  try {
    const { performFullSync } = await import('../src/services/icerik/traktService.js');
    const result = await performFullSync({
      getWatchHistory: () => ([
        { id: 550, title: 'Fight Club', type: 'movie', isSeries: false, completed: true, currentTime: 7000, duration: 7000 },
        { id: 1396, title: 'Breaking Bad', type: 'tv', isSeries: true, season: 1, episode: 2, completed: true, currentTime: 2800, duration: 2800 },
        { id: 46786, title: 'Bates Motel', type: 'tv', isSeries: true, season: 1, episode: 3, completed: false, currentTime: 900, duration: 2600 },
      ]),
      saveBatchWatchProgress: () => {},
    });

    assert.equal(result.pushedMoviesCount, 1);
    assert.equal(result.pushedEpisodesCount, 1);
    assert.equal(result.pushedPlaybackCount, 1);

    const historyCall = calls.find((c) => c.url.includes('/sync/history'));
    assert.ok(historyCall, 'sync/history cagrisi yapilmali');
    assert.equal(historyCall.body.movies[0].ids.tmdb, 550);
    assert.equal(historyCall.body.shows[0].seasons[0].episodes[0].number, 2);

    const pauseCall = calls.find((c) => c.url.includes('/scrobble/pause'));
    assert.ok(pauseCall, 'devam edenler icin scrobble/pause cagrisi yapilmali');
    assert.equal(pauseCall.body.show.ids.tmdb, 46786);
    assert.equal(pauseCall.body.episode.season, 1);
    assert.equal(pauseCall.body.episode.number, 3);
    assert.equal(pauseCall.body.progress, 35);
  } finally {
    globalThis.localStorage = prevStorage;
    globalThis.fetch = prevFetch;
    globalThis.window = prevWindow;
  }
});

test('traktService pollDeviceToken: yerel 503te workers.dev fallback dener ve tokeni kaydeder', async () => {
  const prevStorage = globalThis.localStorage;
  const prevFetch = globalThis.fetch;
  const prevWindow = globalThis.window;

  const storage = mockLocalStorage();
  globalThis.localStorage = storage;
  const listeners = new Map();
  globalThis.window = {
    location: { protocol: 'file:', hostname: '' },
    CinePulseDesktop: {
      isDesktop: true,
      getApiConfig: () => ({ origin: 'http://127.0.0.1:4000', token: 'tok-local' }),
    },
    addEventListener: (ev, fn) => listeners.set(ev, fn),
    removeEventListener: (ev) => listeners.delete(ev),
    dispatchEvent: () => true,
  };

  const urls = [];
  globalThis.fetch = async (url) => {
    const s = String(url);
    urls.push(s);
    if (s.startsWith('http://127.0.0.1:4000/api/trakt_token')) {
      return { ok: false, status: 503, text: async () => 'missing secret' };
    }
    if (s.includes('workers.dev/api/trakt_token')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          access_token: 'access-ok',
          refresh_token: 'ref-ok',
          created_at: 1700000000,
          expires_in: 7200000,
        }),
      };
    }
    if (s.includes('/users/me')) {
      return { ok: true, status: 200, json: async () => ({ username: 'cagatay' }) };
    }
    return { ok: false, status: 404, text: async () => '' };
  };

  try {
    const { pollDeviceToken } = await import('../src/services/icerik/traktService.js');
    const p = pollDeviceToken('dev-code-1', 5);
    // Focus donusunu simule ederek 5 sn beklemeden aninda tetikle
    await new Promise((r) => setTimeout(r, 20));
    const onFocus = listeners.get('focus');
    assert.equal(typeof onFocus, 'function');
    onFocus();
    const token = await p;
    assert.equal(token.access_token, 'access-ok');
    assert.ok(urls.some((u) => u.startsWith('http://127.0.0.1:4000/api/trakt_token')));
    assert.ok(urls.some((u) => u.includes('workers.dev/api/trakt_token')));
    assert.equal(JSON.parse(storage.getItem('cinepulse_trakt_token')).access_token, 'access-ok');
    assert.equal(JSON.parse(storage.getItem('cinepulse_trakt_user')).username, 'cagatay');
  } finally {
    globalThis.localStorage = prevStorage;
    globalThis.fetch = prevFetch;
    globalThis.window = prevWindow;
  }
});
