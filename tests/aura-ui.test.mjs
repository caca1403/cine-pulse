import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  slimSnapshotItem,
  readBrowseSnapshot,
  writeBrowseSnapshot
} from '../src/services/kabuk/browseSnapshot.js';
import { subsourceSonucAyikla } from '../src/services/icerik/altyaziServisi.js';
import { getUserSettings, clearStorageCache } from '../src/services/altyapi/storage.js';

function createMockStorage() {
  const store = new Map();
  return {
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
    clear() { store.clear(); },
    _store: store
  };
}

test('slimSnapshotItem: keeps compact card fields and drops null/id-less inputs', () => {
  assert.equal(slimSnapshotItem(null), null);
  assert.equal(slimSnapshotItem({}), null);

  const full = {
    id: 101,
    title: 'Inception',
    name: undefined,
    original_title: 'Inception',
    original_name: undefined,
    poster_path: '/poster.jpg',
    backdrop_path: '/backdrop.jpg',
    vote_average: 8.8,
    release_date: '2010-07-16',
    first_air_date: undefined,
    genre_ids: [28, 878],
    original_language: 'en',
    media_type: 'movie',
    type: 'movie',
    isAnime: false,
    isSeries: false,
    overview: 'Should be stripped out',
    popularity: 999
  };

  const slim = slimSnapshotItem(full);
  assert.equal(slim.id, 101);
  assert.equal(slim.title, 'Inception');
  assert.equal(slim.poster_path, '/poster.jpg');
  assert.equal(slim.vote_average, 8.8);
  assert.deepEqual(slim.genre_ids, [28, 878]);
  assert.equal('overview' in slim, false);
  assert.equal('popularity' in slim, false);
});

test('writeBrowseSnapshot & readBrowseSnapshot: fresh, stale, expired, and invalid JSON', () => {
  const originalDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const mockLS = createMockStorage();
  Object.defineProperty(globalThis, 'localStorage', {
    value: mockLS,
    writable: true,
    configurable: true
  });

  try {
    // Missing key returns null
    assert.equal(readBrowseSnapshot('movie'), null);

    // Write 50 items -> capped at 40 and read back fresh
    const items = Array.from({ length: 50 }, (_, i) => ({
      id: i + 1,
      title: `Film ${i + 1}`,
      poster_path: `/p${i + 1}.jpg`,
      overview: 'Heavy text'
    }));
    const ok = writeBrowseSnapshot('movie', items);
    assert.equal(ok, true);

    const fresh = readBrowseSnapshot('movie', { maxAgeMs: 60_000, freshMs: 10_000 });
    assert.ok(fresh);
    assert.equal(fresh.items.length, 40);
    assert.equal(fresh.isFresh, true);
    assert.equal(typeof fresh.savedAt, 'number');
    assert.equal('overview' in fresh.items[0], false);

    // Stale (older than freshMs, within maxAgeMs)
    const staleEntry = {
      items: [{ id: 1, title: 'Old' }],
      savedAt: Date.now() - 20_000
    };
    mockLS.setItem('cp_browse_snap_v1_tv', JSON.stringify(staleEntry));
    const stale = readBrowseSnapshot('tv', { maxAgeMs: 60_000, freshMs: 10_000 });
    assert.ok(stale);
    assert.equal(stale.isFresh, false);
    assert.equal(stale.items.length, 1);

    // Expired (older than maxAgeMs)
    const expiredEntry = {
      items: [{ id: 2, title: 'Expired' }],
      savedAt: Date.now() - 120_000
    };
    mockLS.setItem('cp_browse_snap_v1_anime', JSON.stringify(expiredEntry));
    assert.equal(readBrowseSnapshot('anime', { maxAgeMs: 60_000, freshMs: 10_000 }), null);

    // Invalid JSON
    mockLS.setItem('cp_browse_snap_v1_corrupt', '{not-valid-json');
    assert.equal(readBrowseSnapshot('corrupt'), null);
  } finally {
    if (originalDesc) Object.defineProperty(globalThis, 'localStorage', originalDesc);
    else delete globalThis.localStorage;
  }
});

test('subsourceSonucAyikla: filters TR/EN, ranks by rating/downloads, caps at 2, handles invalid input', () => {
  assert.deepEqual(subsourceSonucAyikla(null, 'tr'), []);
  assert.deepEqual(subsourceSonucAyikla({}, 'tr'), []);
  assert.deepEqual(subsourceSonucAyikla({ subs: [] }, 'en'), []);

  const payload = {
    subs: [
      { lang: 'Turkish', url: 'https://subsource.net/dl/tr-low', rating: 3, downloads: 500 },
      { lang: 'tr', url: 'https://subsource.net/dl/tr-top', rating: 9, downloads: 120 },
      { lang: 'tur', url: 'https://subsource.net/dl/tr-mid', rating: 5, downloads: 900 },
      { lang: 'French', url: 'https://subsource.net/dl/fr', rating: 10, downloads: 9999 },
      { lang: 'English', url: 'https://subsource.net/dl/en-1', rating: 8, downloads: 200 },
      { lang: 'eng', url: 'https://subsource.net/dl/en-2', rating: 8, downloads: 800 },
      { lang: 'en', url: 'https://subsource.net/dl/en-3', rating: 4, downloads: 1000 },
      { lang: 'turkish', rating: 10, downloads: 9999 } // missing url -> skipped
    ]
  };

  const tr = subsourceSonucAyikla(payload, 'tr');
  assert.equal(tr.length, 2);
  assert.deepEqual(tr[0], {
    dil: 'tr',
    etiket: 'Subsource · Türkçe',
    url: 'https://subsource.net/dl/tr-top',
    ikili: true
  });
  assert.equal(tr[1].url, 'https://subsource.net/dl/tr-mid');

  const en = subsourceSonucAyikla({ subtitles: payload.subs }, 'en');
  assert.equal(en.length, 2);
  assert.deepEqual(en[0], {
    dil: 'en',
    etiket: 'Subsource · İngilizce',
    url: 'https://subsource.net/dl/en-2',
    ikili: true
  });
  assert.equal(en[1].url, 'https://subsource.net/dl/en-1');
});

test('getUserSettings: exposes Aura UI defaults', () => {
  clearStorageCache();
  const settings = getUserSettings();
  assert.ok(settings && typeof settings === 'object');
  assert.ok('posterBadgePos' in settings, 'posterBadgePos default should exist');
  assert.ok('showPosterRating' in settings, 'showPosterRating default should exist');
  assert.ok('showPosterType' in settings, 'showPosterType default should exist');
  assert.ok(Array.isArray(settings.navMenuOrder), 'navMenuOrder default should be an array');
  assert.ok(Array.isArray(settings.navMenuHidden), 'navMenuHidden default should be an array');
  assert.equal(settings.navLayout, 'auto', 'navLayout default should be auto');
});
