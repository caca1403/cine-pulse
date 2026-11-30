import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  eslesmePuaniHesapla,
  modFiltrele,
  reddedilenleriAyikla,
  tohumlariSec,
  eslesmeNedeniMetni
} from '../src/services/kisisel/oneriSkor.js';
import { profilKur } from '../src/services/kisisel/zevkProfili.js';

const SAMPLE_PROFILE = profilKur({
  favoriler: [
    { id: 101, title: 'Dune', genre_ids: [878, 12], addedAt: Date.now() },
    { id: 102, title: 'Sicario', genre_ids: [80, 53], addedAt: Date.now() }
  ]
});

test('eslesmePuaniHesapla computes deterministic 65-99 match scores from real affinity and confidence', () => {
  const strongMatch = {
    id: 201,
    title: 'Arrival',
    genre_ids: [878, 53],
    vote_average: 8.1,
    vote_count: 18000,
    release_date: '2024-03-01'
  };
  const weakMatch = {
    id: 202,
    title: 'Random Comedy',
    genre_ids: [35],
    vote_average: 5.5,
    vote_count: 40,
    release_date: '2005-01-01'
  };

  const scoreStrong = eslesmePuaniHesapla(strongMatch, SAMPLE_PROFILE, { seedMatch: true });
  const scoreStrongAgain = eslesmePuaniHesapla(strongMatch, SAMPLE_PROFILE, { seedMatch: true });
  const scoreWeak = eslesmePuaniHesapla(weakMatch, SAMPLE_PROFILE);
  const scorePenalized = eslesmePuaniHesapla(strongMatch, SAMPLE_PROFILE, { dismissedGenres: [878, 53] });

  assert.equal(scoreStrong, scoreStrongAgain, 'match score must be deterministic');
  assert.ok(scoreStrong >= 65 && scoreStrong <= 99);
  assert.ok(scoreWeak >= 65 && scoreWeak <= 99);
  assert.ok(scoreStrong > scoreWeak, 'affinity + high rating should score higher');
  assert.ok(scorePenalized < scoreStrong, 'dismissed genres should apply a penalty');
});

test('modFiltrele supports all mood filters accurately', () => {
  const items = [
    { id: 1, media_type: 'movie', vote_average: 8.4, popularity: 140, release_date: '2024-05-01' },
    { id: 2, media_type: 'tv', vote_average: 7.9, popularity: 45, first_air_date: '2021-09-10' },
    { id: 3, media_type: 'movie', vote_average: 6.9, popularity: 95, release_date: '2025-01-15' },
    { id: 4, media_type: 'tv', vote_average: 7.5, popularity: 30, first_air_date: '2023-11-02' }
  ];

  assert.equal(modFiltrele(items, 'all').length, 4);
  assert.deepEqual(modFiltrele(items, 'high_rated').map((x) => x.id), [1, 2]);
  assert.deepEqual(modFiltrele(items, 'series').map((x) => x.id), [2, 4]);
  assert.deepEqual(modFiltrele(items, 'movies').map((x) => x.id), [1, 3]);
  assert.deepEqual(modFiltrele(items, 'fresh').map((x) => x.id), [1, 3, 4]);
  assert.deepEqual(modFiltrele(items, 'hidden_gems').map((x) => x.id), [2, 4]);
});

test('reddedilenleriAyikla removes dismissed items by media key or raw id', () => {
  const items = [
    { id: 10, media_type: 'movie', title: 'Movie A' },
    { id: 20, media_type: 'tv', name: 'Series B' },
    { id: 30, media_type: 'movie', title: 'Movie C' }
  ];

  const filtered = reddedilenleriAyikla(items, ['movie:10', '20']);
  assert.deepEqual(filtered.map((x) => x.id), [30]);
});

test('tohumlariSec and eslesmeNedeniMetni produce transparent seed reasons', () => {
  const seeds = tohumlariSec({
    favoriler: [{ id: 55, title: 'Breaking Bad', media_type: 'tv', addedAt: 2000 }],
    tamamlanan: [{ id: 56, title: 'Dark', media_type: 'tv', lastWatchedAt: 1000 }]
  }, 2);
  assert.equal(seeds.length, 2);
  assert.equal(seeds[0].title, 'Breaking Bad');

  assert.equal(
    eslesmeNedeniMetni({ id: 99, genre_ids: [878] }, SAMPLE_PROFILE, 'Breaking Bad'),
    'Breaking Bad izlediğin için'
  );
  assert.match(
    eslesmeNedeniMetni({ id: 99, genre_ids: [878, 53] }, SAMPLE_PROFILE),
    /zevkine göre$/
  );
});

test('Öneri Merkezi icon uses wand-2 (present in bundled lucide.min.js) instead of missing wand-sparkles', () => {
  const navbar = fs.readFileSync(new URL('../src/components/ui/Navbar.js', import.meta.url), 'utf8');
  const appearance = fs.readFileSync(new URL('../src/components/modals/AppearanceModal.js', import.meta.url), 'utf8');
  const lucide = fs.readFileSync(new URL('../public/lucide.min.js', import.meta.url), 'utf8');

  assert.equal(navbar.includes('wand-sparkles'), false);
  assert.equal(appearance.includes('wand-sparkles'), false);
  assert.ok(navbar.includes("'wand-2'"));
  assert.ok(appearance.includes("'wand-2'"));
  assert.ok(lucide.includes('Wand2'));
});
