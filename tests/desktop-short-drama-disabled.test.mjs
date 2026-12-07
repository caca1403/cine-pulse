import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

test('Desktop short-drama playback is unlocked and metadata versions stay aligned', () => {
  const dramaView = fs.readFileSync(path.join(repoRoot, 'src/views/DramaView.js'), 'utf8');
  assert.ok(dramaView.includes('const desktopPlaybackUnavailable = false;'));
  assert.doesNotMatch(dramaView, /const desktopPlaybackUnavailable = isDesktopApp\(\);/);
  const detailAction = dramaView.match(/<button class="kd-card-action kd-card-action-detail"[\s\S]*?<\/button>/)?.[0];
  assert.ok(detailAction);
  assert.ok(!detailAction.includes('desktopPlaybackUnavailable'));

  const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
  const version = JSON.parse(fs.readFileSync(path.join(repoRoot, 'public/version.json'), 'utf8'));
  const desktopVersion = JSON.parse(fs.readFileSync(path.join(repoRoot, 'public/desktop-version.json'), 'utf8'));
  /* Sürüm çıplak sayıyla sabitlemez: sürüm bump'larında kırılmasın.
     Bunun yerine versionCode'un semver ile tutarlılığını ve üç dosyanın
     kendi aralarında TUTARLI olduğunu doğrular (ör. 2.0.7 -> 207). */
  const [buyuk, kucuk, yama] = String(pkg.version).split('.').map(Number);
  assert.ok(Number.isInteger(buyuk) && Number.isInteger(kucuk) && Number.isInteger(yama), `package.json sürümü semver olmalı: ${pkg.version}`);
  assert.equal(pkg.versionCode, buyuk * 100 + kucuk * 10 + yama);
  assert.equal(version.version, pkg.version);
  assert.equal(version.versionCode, pkg.versionCode);
  assert.equal(desktopVersion.version, pkg.version);
  assert.equal(desktopVersion.versionCode, pkg.versionCode);
});
