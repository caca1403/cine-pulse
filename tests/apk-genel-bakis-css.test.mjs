import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const readCss = (rel) => fs.readFileSync(path.join(root, 'src', 'styles', rel), 'utf8');

test('DetailView Genel Bakış ızgara ve metin kapsayıcıları sağdan taşma korumasına sahip', () => {
  const mainCss = readCss('main.css');
  const detayUiCss = readCss('detay-ui.css');
  const detailStremioCss = readCss('detail-stremio.css');
  const detayNetflixCss = readCss('detay-netflix.css');

  // Grid kolonları minmax(0, ...) kullanmalı (1fr tek başına min-width:auto ile taşar)
  assert.match(mainCss, /\.netflix-overview-pane-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*2fr\)\s+minmax\(0,\s*1fr\)/s);
  assert.match(mainCss, /@media\s*\(max-width:\s*850px\)\s*\{\s*\.netflix-overview-pane-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/s);

  // Grid çocukları min-width: 0 ve max-width: 100% taşımalı
  assert.match(mainCss, /\.netflix-overview-main-col,\s*\.netflix-overview-specs-col\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s);

  // Genel bakış özet metni satır kırma ve genişlik sınırına sahip olmalı
  assert.match(mainCss, /\.netflix-full-overview\s*\{[^}]*max-width:\s*100%;[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere;[^}]*word-break:\s*break-word;/s);

  // Kadro yatay şeridi üst grid sütununu genişletmemeli
  assert.match(detayUiCss, /\.dt-kadro-chipleri\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s);
  assert.match(detailStremioCss, /\.cps-kisi-grup\s*\{[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/s);
  assert.match(detailStremioCss, /\.cps-kisi-serit\s*\{[^}]*max-width:\s*100%;[^}]*min-width:\s*0;/s);

  // Hero özet ve künye dar ekranda taşmamalı
  assert.match(detayUiCss, /\.dt-sayfa\s*\{[^}]*max-width:\s*100%;[^}]*overflow-x:\s*clip;/s);
  assert.match(detayUiCss, /\.dt-bilgi\s*\{[^}]*max-width:\s*100%;\s*min-width:\s*0;/s);
  assert.match(detayUiCss, /\.dt-sayfa\s+\.detail-storyline\s*\{[^}]*max-width:\s*100%;[^}]*overflow-wrap:\s*anywhere;[^}]*word-break:\s*break-word;/s);
  assert.match(detailStremioCss, /\.cps-ozet\s+\.detail-storyline\s*\{[^}]*max-width:\s*100%;[^}]*overflow-wrap:\s*anywhere;[^}]*word-break:\s*break-word;/s);
  assert.match(detayNetflixCss, /\.dt-kunye\s*\{[^}]*max-width:\s*100%;\s*min-width:\s*0;\s*overflow-wrap:\s*anywhere;/s);
});

test('PlayerModal #dizisol-overview ve dizi hakkında metinleri taşma korumasına sahip', () => {
  const mainCss = readCss('main.css');

  assert.match(mainCss, /\.player-story-block\s*\{[^}]*min-width:\s*0;[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\);/s);
  assert.match(mainCss, /\.dizisol-overview\s*\{[^}]*max-width:\s*100%;[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere;[^}]*word-break:\s*break-word;/s);
  assert.match(mainCss, /#player-modal\s+\.dizisol-overview\s*\{[^}]*max-width:\s*min\(900px,\s*100%\);[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere;[^}]*word-break:\s*break-word;/s);
  assert.match(mainCss, /\.dizisol-series-about-text\s*\{[^}]*max-width:\s*100%;\s*min-width:\s*0;\s*overflow-wrap:\s*anywhere;\s*word-break:\s*break-word;/s);
});

test('Android APK (.cp-android-exoplayer / html.native-android) ve mobil (@media max-width: 768px) kuralları mevcut', () => {
  const mainCss = readCss('main.css');

  assert.match(mainCss, /html\.cp-android-exoplayer\s+#cps-genel-bakis/);
  assert.match(mainCss, /html\.cp-android-exoplayer\s+#dizisol-overview/);
  assert.match(mainCss, /html\.native-android\s+\.netflix-full-overview/);
  assert.match(mainCss, /html\.native-android\s+\.dizisol-overview/);
  assert.match(mainCss, /@media\s*\(max-width:\s*768px\)\s*\{[^}]*#cps-genel-bakis[^}]*\.netflix-full-overview[^}]*#dizisol-overview[^}]*overflow-wrap:\s*anywhere/s);
});
