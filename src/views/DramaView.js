/* ==========================================================================
   CinePulse V4 — Kısa Diziler Sinematik Hub + Netflix Bölüm Kartlı Detay
   - Tam genişlik sinematik hero banner + çizgili kategori sekmeleri
   - Trend Kısa Diziler yatay raf (< > okları) + Tüm Kısa Diziler SONSUZ KAYDIRMA
   - Netflix 3 sütunlu thumbnail bölüm kartları + 20'şerli aralık sekmeleri
   - 5 kısa dizi kaynağı (Starfire/shortizle.com, Rhea, Dora, Nova, Vega)
   ========================================================================== */

import '../styles/kisa-dizi-v4.css';
import {
  fetchTrendingDramas,
  fetchDramaCatalog,
  fetchDramaDetails
} from '../services/kaynak/dramaDizilerimScraper.js';
import { fetchDramalarDetails } from '../services/kaynak/dramalarScraper.js';
import { searchDramaPlus, fetchDramaPlusDetails } from '../services/kaynak/dramaplusScraper.js';
import { searchDramaIzlesene, fetchDramaIzleseneDetails } from '../services/kaynak/dramaIzleseneScraper.js';
import { fetchShortizleCatalog, fetchShortizleCategory, searchShortizle, fetchShortizleDetails } from '../services/kaynak/shortizleScraper.js';
import { getStreamingServersProgressive } from '../services/kaynak/providerAggregator.js';
import { openVerticalDramaPlayer } from '../components/player/VerticalDramaPlayer.js';
import { showToast } from '../components/ui/Toast.js';
import { getUnifiedContinueWatching } from '../services/altyapi/storage.js';
import { renderIcons } from '../services/kabuk/icons.js';

const KISA_ONEK = /^(ddz_|dml_|sz_|dp_|diz_|mdz_)/;

const KATEGORILER = [
  { id: 'all', label: 'Popüler', catSlug: 'dram', query: '' },
  { id: 'dublaj', label: 'Türkçe Dublaj', catSlug: '', query: 'dublaj' },
  { id: 'ask', label: 'Aşk & Romantik', catSlug: 'ask', query: '' },
  { id: 'intikam', label: 'İntikam', catSlug: 'intikam', query: '' },
  { id: 'milyarder', label: 'Milyarder & CEO', catSlug: 'milyarder-ceo', query: '' },
  { id: 'gizem', label: 'Gerilim & Gizem', catSlug: 'gerilim-gizem', query: '' },
  { id: 'mafya', label: 'Mafya & Suç', catSlug: 'mafya-suc', query: '' },
  { id: 'patron', label: 'Patron & Ofis', catSlug: 'ofis-meslek', query: '' },
  { id: 'aksiyon', label: 'Aksiyon', catSlug: 'aksiyon', query: '' },
];

function esc(v) {
  return String(v || '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
}

function cleanTitle(raw) {
  return String(raw || '')
    .replace(/&amp;/g, '&').replace(/&#0*39;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/\s*(?:İzle|Izle)?\s*[—–\-|]\s*(?:Türkçe\s*)?(?:Altyazılı|Dublaj|Dublajlı)?[\s\S]*$/i, '')
    .replace(/\s*[·•|\-–—]\s*\d+\s*Bölüm[\s\S]*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanDesc(raw) {
  return String(raw || '')
    .replace(/&amp;/g, '&').replace(/&#0*39;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/^.*?Beğendim.*?Konu:?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function prefixOf(item) {
  const s = String(item?.id || item?.slug || '');
  const m = s.match(KISA_ONEK);
  if (m) return m[1];
  if (item?.source === 'Starfire') return 'sz_';
  if (item?.source === 'Nova') return 'dp_';
  if (item?.source === 'Vega') return 'diz_';
  if (item?.source === 'Dora') return 'dml_';
  return 'ddz_';
}

function rawSlugOf(item) {
  return String(item?.slug || item?.id || '').replace(KISA_ONEK, '').trim();
}

async function resolveDramaFullDetails(item) {
  const onek = prefixOf(item);
  const slug = rawSlugOf(item);
  let detail = null;
  try {
    if (onek === 'sz_') detail = await fetchShortizleDetails(slug);
    else if (onek === 'dp_') detail = await fetchDramaPlusDetails(slug);
    else if (onek === 'diz_') detail = await fetchDramaIzleseneDetails(slug);
    else if (onek === 'dml_') detail = await fetchDramalarDetails(slug);
    else detail = await fetchDramaDetails(slug);
  } catch (_) {}

  const episodes = Array.isArray(detail?.episodes) && detail.episodes.length
    ? detail.episodes.map((ep, idx) => ({
        season: Number(ep.season) || 1,
        episode: Number(ep.episode || ep.num) || (idx + 1),
        thumb: ep.thumb || detail?.poster || item.poster || '',
      }))
    : Array.from({ length: Math.max(1, Number(detail?.episodeCount || item.episodeCount || 60)) }, (_, i) => ({
        season: 1,
        episode: i + 1,
        thumb: detail?.poster || item.poster || '',
      }));

  return {
    onek,
    slug,
    title: cleanTitle(detail?.title || item.title || 'Kısa Dizi'),
    description: cleanDesc(detail?.description || item.description || '9:16 dikey kısa dizi deneyimi.'),
    poster: detail?.poster || item.poster || '',
    isDubbed: Boolean(detail?.isDubbed || item.isDubbed || /dublaj/i.test(`${detail?.title || ''} ${item.title || ''} ${slug}`)),
    episodes,
  };
}

function prewarmShortDramaEpisode(item, season = 1, epNum = 1) {
  if (!item) return;
  const onek = item.onek || prefixOf(item);
  const slug = item.onek ? String(item.slug || '').replace(KISA_ONEK, '').trim() : rawSlugOf(item);
  const tmdbId = `${onek}${slug}`;
  const title = cleanTitle(item.title || slug || 'Kısa Dizi');
  if (!slug && !title) return;
  try {
    getStreamingServersProgressive({
      tmdbId,
      type: 'tv',
      title,
      originalTitle: title,
      season: Number(season) || 1,
      episode: Number(epNum) || 1,
      isPrewarm: true,
      onUpdate: () => {},
    }).catch(() => {});
  } catch (_) {}
}

async function launchShortDramaEpisode(itemOrFull, season = 1, episode = 1, resumeSec = 0) {
  const onek = itemOrFull?.onek || prefixOf(itemOrFull);
  const slug = itemOrFull?.onek
    ? String(itemOrFull.slug || '').replace(KISA_ONEK, '').trim()
    : rawSlugOf(itemOrFull);
  const title = cleanTitle(itemOrFull?.title || slug || 'Kısa Dizi');
  const poster = itemOrFull?.poster || '';
  const description = cleanDesc(itemOrFull?.description || '9:16 dikey kısa dizi deneyimi.');
  const episodes = Array.isArray(itemOrFull?.episodes) && itemOrFull.episodes.length
    ? itemOrFull.episodes
    : Array.from({ length: Math.max(1, Number(itemOrFull?.episodeCount || itemOrFull?.totalEpisodes) || 60) }, (_, i) => ({
        season: 1,
        episode: i + 1,
        thumb: poster,
      }));

  await openVerticalDramaPlayer({
    type: 'tv',
    tmdbId: `${onek}${slug}`,
    title: `${title} - B${episode}`,
    seriesTitle: title,
    season,
    episode,
    currentTime: Number(resumeSec) || 0,
    posterPath: poster,
    backdropPath: poster,
    playerVariant: 'short-drama',
    seriesOverview: description,
    shortDramaEpisodes: episodes,
    maxEpisodes: episodes.length,
  });
}

function openShortDramaDetailModal(item) {
  const existing = document.querySelector('.kd4-detail-backdrop');
  if (existing) existing.remove();

  const t = cleanTitle(item.title);
  const isDubInit = Boolean(item.isDubbed || /dublaj/i.test(`${item.title || ''} ${item.slug || ''}`));
  const initOnek = prefixOf(item);
  const initSlug = rawSlugOf(item);
  const initHist = (getUnifiedContinueWatching() || []).find((x) => String(x.id || '') === `${initOnek}${initSlug}`);
  const initEpNum = Number(initHist?.episode) || 1;
  prewarmShortDramaEpisode(item, 1, initEpNum);

  const overlay = document.createElement('div');
  overlay.className = 'kd4-detail-backdrop';
  overlay.innerHTML = `
    <div class="kd4-detail-sheet">
      <div class="kd4-detail-top-actions">
        <button class="kd4-icon-circle" data-act="share" title="Paylaş" aria-label="Paylaş">
          <i data-lucide="share-2" style="width:16px;height:16px"></i>
        </button>
        <button class="kd4-icon-circle" data-act="close" title="Kapat" aria-label="Kapat">
          <i data-lucide="x" style="width:16px;height:16px"></i>
        </button>
      </div>
      <div class="kd4-detail-hero">
        <div class="kd4-detail-hero-bg" style="background-image:url('${esc(item.poster)}')"></div>
        <div class="kd4-detail-poster">
          <img src="${esc(item.poster)}" alt="${esc(t)}" />
        </div>
        <div class="kd4-detail-body">
          <span class="kd4-eyebrow kd4-eyebrow--lime">KISA DİZİ · 9:16 DİKEY</span>
          <h2 class="kd4-detail-title">${esc(t)}</h2>
          <div class="kd4-detail-pills">
            <span class="kd4-pill-meta ${isDubInit ? 'is-dub' : ''}" data-role="langPill">${isDubInit ? 'Türkçe Dublaj' : 'TR Altyazı'}</span>
            <span class="kd4-pill-meta" data-role="epMeta">Bölümler yükleniyor…</span>
          </div>
          <p class="kd4-hero-desc" data-role="desc">${esc(cleanDesc(item.description) || 'Detaylar yükleniyor…')}</p>
          <div class="kd4-hero-actions">
            <button class="kd4-btn-lime" data-act="playFirst">▶ 1. Bölümü Dikey İzle</button>
          </div>
        </div>
      </div>
      <div class="kd4-detail-episodes">
        <div class="kd4-detail-ep-head">
          <strong>Bölümler</strong>
          <span style="font-size:12.5px;color:rgba(226,232,240,0.58)" data-role="epCount">…</span>
        </div>
        <div class="kd4-ep-range-bar">
          <div class="kd4-range-pills" data-role="rangePills"></div>
          <div class="kd4-section-tools">
            <button class="kd4-range-pill" data-act="showAll">Tümünü Gör</button>
          </div>
        </div>
        <div class="kd4-ep-cards-grid" data-role="epGrid"></div>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  renderIcons(overlay);

  const close = () => overlay.remove();
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay || e.target.closest('[data-act="close"]')) close();
  });

  overlay.querySelector('[data-act="playFirst"]').onclick = () => {
    close();
    launchShortDramaEpisode(item, 1, initEpNum, Number(initHist?.currentTime) || 0);
  };

  resolveDramaFullDetails(item).then((full) => {
    if (!document.body.contains(overlay)) return;
    const total = full.episodes.length;
    overlay.querySelector('[data-role="epMeta"]').textContent = `${total} Bölüm`;
    overlay.querySelector('[data-role="epCount"]').textContent = `${total} bölüm hazır`;
    overlay.querySelector('[data-role="desc"]').textContent = full.description;
    if (full.isDubbed) {
      const lp = overlay.querySelector('[data-role="langPill"]');
      lp.textContent = 'Türkçe Dublaj';
      lp.classList.add('is-dub');
    }

    const hist = (getUnifiedContinueWatching() || []).find((x) => String(x.id || '') === `${full.onek}${full.slug}`);
    const currentEpNum = Number(hist?.episode) || 1;

    const rangeSize = 20;
    const ranges = [];
    for (let start = 1; start <= total; start += rangeSize) {
      ranges.push({ start, end: Math.min(total, start + rangeSize - 1) });
    }
    let activeRangeIdx = Math.max(0, Math.floor((currentEpNum - 1) / rangeSize));
    let showAllMode = false;

    const pillsWrap = overlay.querySelector('[data-role="rangePills"]');
    const grid = overlay.querySelector('[data-role="epGrid"]');

    const renderRangePills = () => {
      pillsWrap.innerHTML = ranges.map((r, i) => `
        <button class="kd4-range-pill ${!showAllMode && i === activeRangeIdx ? 'is-active' : ''}" data-range-idx="${i}">
          ${r.start} - ${r.end}
        </button>
      `).join('');
    };

    const renderEpCards = () => {
      const r = ranges[activeRangeIdx] || { start: 1, end: total };
      const slice = showAllMode ? full.episodes : full.episodes.slice(r.start - 1, r.end);
      grid.innerHTML = slice.map((ep) => {
        const isCur = ep.episode === currentEpNum;
        const pct = isCur ? 45 : (ep.episode < currentEpNum ? 100 : 0);
        return `
          <button class="kd4-ep-card ${isCur ? 'is-current' : ''}" data-s="${ep.season}" data-e="${ep.episode}">
            ${isCur ? '<span class="kd4-ep-now-pill">Şimdi İzle</span>' : ''}
            <div class="kd4-ep-thumb">
              <img src="${esc(ep.thumb || full.poster)}" alt="" loading="lazy" />
              <span class="kd4-ep-play-ico">▶</span>
            </div>
            <div class="kd4-ep-info">
              <span class="kd4-ep-name">${ep.episode}. Bölüm</span>
              ${isCur ? '<span class="kd4-ep-status">● İzleniyor</span>' : ''}
              <div class="kd4-ep-bar"><div class="kd4-ep-bar-fill" style="width:${pct}%"></div></div>
            </div>
          </button>
        `;
      }).join('');
    };

    renderRangePills();
    renderEpCards();

    pillsWrap.addEventListener('click', (e) => {
      const b = e.target.closest('[data-range-idx]');
      if (!b) return;
      showAllMode = false;
      activeRangeIdx = Number(b.dataset.rangeIdx);
      renderRangePills();
      renderEpCards();
    });

    overlay.querySelector('[data-act="showAll"]').onclick = () => {
      showAllMode = !showAllMode;
      renderRangePills();
      renderEpCards();
    };

    overlay.querySelector('[data-act="share"]').onclick = () => {
      try { navigator.clipboard?.writeText(`${full.title} — CinePulse`); } catch (_) {}
      showToast('Kısa dizi bilgisi kopyalandı.', 'success');
    };

    overlay.querySelector('[data-act="playFirst"]').onclick = () => {
      close();
      launchShortDramaEpisode(full, 1, currentEpNum, Number(hist?.currentTime) || 0);
    };

    grid.addEventListener('click', (e) => {
      const btn = e.target.closest('.kd4-ep-card');
      if (!btn) return;
      close();
      launchShortDramaEpisode(full, Number(btn.dataset.s), Number(btn.dataset.e), 0);
    });
  }).catch(() => {
    showToast('Kısa dizi detayları yüklenemedi.', 'error');
  });
}

function renderCardMarkup(it, idx, poolName) {
  const t = cleanTitle(it.title);
  const isDub = Boolean(it.isDubbed || /dublaj/i.test(`${it.title || ''} ${it.slug || ''}`));
  return `
    <article class="kd4-card" data-pool="${poolName}" data-idx="${idx}" tabindex="0">
      <img src="${esc(it.poster)}" alt="${esc(t)}" loading="lazy" />
      <span class="kd4-card-badge ${isDub ? 'is-dub' : ''}">${isDub ? 'Dublaj' : 'Altyazı'}</span>
      <div class="kd4-card-foot">
        <div class="kd4-card-title">${esc(t)}</div>
      </div>
    </article>
  `;
}

export async function renderDramaView(initialSlug = null, initialQuery = '', initialPlayback = null) {
  const html = `
    <div class="kd4-page" id="kd4-root">
      <div id="kd4-hero-slot"></div>

      <div class="kd4-nav-bar">
        <div class="kd4-tabs" id="kd4-tabs">
          ${KATEGORILER.map((c, idx) => `<button class="kd4-tab ${idx === 0 ? 'is-active' : ''}" data-cat="${c.id}">${c.label}</button>`).join('')}
        </div>
        <input type="search" class="kd4-search-input" id="kd4-search" placeholder="Kısa dizi ara..." value="${esc(initialQuery)}" />
      </div>

      <section class="kd4-section" id="kd4-trend-section">
        <div class="kd4-section-head">
          <h2 class="kd4-section-title">Trend Kısa Diziler</h2>
          <div class="kd4-section-tools">
            <span id="kd4-trend-count">Yükleniyor…</span>
            <button class="kd4-arrow-btn" id="kd4-rail-prev" aria-label="Önceki">‹</button>
            <button class="kd4-arrow-btn" id="kd4-rail-next" aria-label="Sonraki">›</button>
          </div>
        </div>
        <div class="kd4-rail" id="kd4-trend-rail"></div>
      </section>

      <section class="kd4-section">
        <div class="kd4-section-head">
          <h2 class="kd4-section-title" id="kd4-grid-title">Tüm Kısa Diziler</h2>
          <div class="kd4-section-tools">
            <span id="kd4-grid-count">Yükleniyor…</span>
          </div>
        </div>
        <div class="kd4-grid" id="kd4-grid"></div>
        <div class="kd4-sentinel" id="kd4-sentinel">Daha fazla kısa dizi yükleniyor…</div>
      </section>
    </div>
  `;

  return {
    html,
    init: async (container) => {
      const root = (container && container.querySelector('#kd4-root')) || document.querySelector('#kd4-root');
      if (!root) return;

      const heroSlot = root.querySelector('#kd4-hero-slot');
      const trendSection = root.querySelector('#kd4-trend-section');
      const trendRail = root.querySelector('#kd4-trend-rail');
      const trendCount = root.querySelector('#kd4-trend-count');
      const gridEl = root.querySelector('#kd4-grid');
      const gridTitle = root.querySelector('#kd4-grid-title');
      const gridCount = root.querySelector('#kd4-grid-count');
      const sentinel = root.querySelector('#kd4-sentinel');
      const searchInput = root.querySelector('#kd4-search');

      let trendItems = [];
      let gridItems = [];
      const seenKeys = new Set();
      let currentQuery = initialQuery || '';
      let currentCatSlug = initialQuery ? '' : 'dram';
      let currentPage = 1;
      let loadingMore = false;
      let hasMore = true;

      function dedupAdd(targetArr, incoming) {
        const added = [];
        for (const it of (incoming || [])) {
          if (!it || !it.title) continue;
          const k = cleanTitle(it.title).toLowerCase();
          if (!k || seenKeys.has(k)) continue;
          seenKeys.add(k);
          targetArr.push(it);
          added.push(it);
        }
        return added;
      }

      function renderHero(item) {
        if (!item) return;
        const t = cleanTitle(item.title);
        const isDub = Boolean(item.isDubbed || /dublaj/i.test(`${item.title || ''} ${item.slug || ''}`));
        const epCount = Number(item.episodeCount) || 60;
        heroSlot.innerHTML = `
          <section class="kd4-hero">
            <div class="kd4-hero-bg" style="background-image:url('${esc(item.poster)}')"></div>
            <div class="kd4-hero-scrim"></div>
            <div class="kd4-hero-copy">
              <span class="kd4-eyebrow">KISA DİZİ • 9:16 DİKEY</span>
              <h1 class="kd4-hero-title">${esc(t)}</h1>
              <div class="kd4-hero-meta">
                <span>2026</span><span>•</span>
                <span>${isDub ? 'Türkçe Dublaj' : 'Türkçe Altyazı'}</span><span>•</span>
                <span>${epCount} Bölüm</span>
              </div>
              <p class="kd4-hero-desc">${esc(cleanDesc(item.description) || 'Saniyeler içinde bir sonraki bölüme geçebileceğin seçkin 9:16 dikey kısa dizi.')}</p>
              <div class="kd4-hero-actions">
                <button class="kd4-btn-white" data-act="heroPlay">▶ 1. Bölümü İzle</button>
                <button class="kd4-btn-ghost" data-act="heroDetail">Bölümler &amp; Detay</button>
              </div>
            </div>
          </section>
        `;
        heroSlot.querySelector('[data-act="heroPlay"]').onclick = () => {
          launchShortDramaEpisode(item, 1, 1, 0);
        };
        heroSlot.querySelector('[data-act="heroDetail"]').onclick = () => openShortDramaDetailModal(item);
        prewarmShortDramaEpisode(item, 1, 1);
      }

      const CACHE_KEY = 'cp_kd4_cache_v1';
      let loadGen = 0;

      function readCache() {
        try {
          const raw = localStorage.getItem(CACHE_KEY);
          if (!raw) return null;
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.items) && parsed.items.length && Date.now() - parsed.at < 20 * 60 * 1000) {
            return parsed.items;
          }
        } catch (_) {}
        return null;
      }

      function writeCache(items) {
        try {
          if (Array.isArray(items) && items.length) {
            localStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), items: items.slice(0, 60) }));
          }
        } catch (_) {}
      }

      function withTimeout(promise, ms = 6000) {
        return Promise.race([
          promise.catch(() => []),
          new Promise((resolve) => setTimeout(() => resolve([]), ms)),
        ]);
      }

      function appendBatch(batch, gen, asTrend = false) {
        if (gen !== loadGen || !Array.isArray(batch) || !batch.length) return;
        if (asTrend && !currentQuery) {
          const prevLen = trendItems.length;
          for (const it of batch) {
            if (!it || !it.title) continue;
            const k = cleanTitle(it.title).toLowerCase();
            if (trendItems.some((x) => cleanTitle(x.title).toLowerCase() === k)) continue;
            trendItems.push(it);
            if (trendItems.length >= 24) break;
          }
          if (trendItems.length && !heroSlot.querySelector('.kd4-hero')) {
            renderHero(trendItems[0]);
          }
          if (trendItems.length > prevLen) {
            trendCount.textContent = `${trendItems.length} kısa dizi`;
            trendRail.insertAdjacentHTML(
              'beforeend',
              trendItems.slice(prevLen).map((it, i) => renderCardMarkup(it, prevLen + i, 'trend')).join('')
            );
          }
        }
        const startIdx = gridItems.length;
        const added = dedupAdd(gridItems, batch);
        if (added.length) {
          if (startIdx === 0) gridEl.innerHTML = '';
          gridEl.insertAdjacentHTML('beforeend', added.map((it, i) => renderCardMarkup(it, startIdx + i, 'grid')).join(''));
          gridCount.textContent = `${gridItems.length} kısa dizi`;
          if (!currentQuery) writeCache(gridItems);
        }
      }

      async function loadPage(reset = false, label = 'Tüm Kısa Diziler') {
        if (loadingMore && !reset) return;
        if (!reset && !hasMore) return;
        loadingMore = true;

        if (reset) {
          loadGen += 1;
          currentPage = 1;
          hasMore = true;
          gridItems = [];
          trendItems = [];
          seenKeys.clear();
          gridEl.innerHTML = '';
          trendRail.innerHTML = '';
          gridTitle.textContent = label;
          gridCount.textContent = 'Yükleniyor…';
          sentinel.textContent = 'Yükleniyor…';
          trendSection.style.display = currentQuery ? 'none' : '';
        }
        const myGen = loadGen;

        try {
          if (!currentQuery) {
            const activeSlug = currentCatSlug || 'dram';
            const isPopularHome = activeSlug === 'dram' && !root.querySelector('.kd4-tab.is-active[data-cat]:not([data-cat="all"])');
            if (currentPage === 1) {
              if (isPopularHome) {
                const cached = readCache();
                if (cached && cached.length) appendBatch(cached, myGen, true);
              }
              currentPage = 2;
              const jobs = [
                withTimeout(fetchShortizleCategory(activeSlug, 1), 6500).then((res) => {
                  if (res?.items?.length) appendBatch(res.items, myGen, isPopularHome);
                  if (res && res.hasMore === false) hasMore = false;
                }),
              ];
              if (isPopularHome) {
                jobs.push(
                  withTimeout(fetchShortizleCatalog(), 5500).then((r) => appendBatch(r, myGen, true)),
                  withTimeout(fetchTrendingDramas(), 6500).then((r) => appendBatch(r, myGen, true)),
                );
              }
              await Promise.allSettled(jobs);
            } else {
              const res = await withTimeout(fetchShortizleCategory(activeSlug, currentPage), 7000);
              const extra = isPopularHome ? await withTimeout(fetchDramaCatalog({ page: currentPage }), 5500) : [];
              currentPage += 1;
              if (res?.items?.length) appendBatch(res.items, myGen, false);
              if (Array.isArray(extra) && extra.length) appendBatch(extra, myGen, false);
              if ((!res || !res.hasMore) && (!extra || !extra.length)) hasMore = false;
            }
          } else {
            if (currentPage === 1) {
              currentPage = 2;
              const jobs = [
                withTimeout(searchShortizle(currentQuery, 1), 5500).then((r) => appendBatch(r, myGen, false)),
                withTimeout(fetchDramaCatalog({ page: 1, query: currentQuery }), 6500).then((r) => appendBatch(r, myGen, false)),
                withTimeout(searchDramaPlus(currentQuery), 6500).then((r) => appendBatch(r, myGen, false)),
                withTimeout(searchDramaIzlesene(currentQuery), 6500).then((r) => appendBatch(r, myGen, false)),
              ];
              await Promise.allSettled(jobs);
            } else {
              const prevCount = gridItems.length;
              const jobs = [
                withTimeout(searchShortizle(currentQuery, currentPage), 5500).then((r) => appendBatch(r, myGen, false)),
                withTimeout(fetchDramaCatalog({ page: currentPage, query: currentQuery }), 6500).then((r) => appendBatch(r, myGen, false)),
              ];
              currentPage += 1;
              await Promise.allSettled(jobs);
              if (gridItems.length === prevCount) hasMore = false;
            }
          }

          if (myGen !== loadGen) return;
          gridCount.textContent = `${gridItems.length} kısa dizi`;
          if (!gridItems.length) {
            gridEl.innerHTML = `<div style="grid-column:1/-1;padding:3rem;text-align:center;color:rgba(255,255,255,0.55)">Sonuç bulunamadı.</div>`;
            sentinel.textContent = '';
          } else {
            sentinel.textContent = hasMore ? 'Aşağı kaydırdıkça yeni kısa diziler yüklenir…' : 'Tüm kısa diziler yüklendi.';
          }
        } catch (_) {
          sentinel.textContent = '';
        } finally {
          if (myGen === loadGen) loadingMore = false;
        }
      }

      // Yatay raf okları
      root.querySelector('#kd4-rail-prev').onclick = () => trendRail.scrollBy({ left: -620, behavior: 'smooth' });
      root.querySelector('#kd4-rail-next').onclick = () => trendRail.scrollBy({ left: 620, behavior: 'smooth' });

      // Kart tıklama
      root.addEventListener('click', (e) => {
        const card = e.target.closest('.kd4-card');
        if (!card) return;
        const idx = Number(card.dataset.idx);
        const list = card.dataset.pool === 'trend' ? trendItems : gridItems;
        const it = list[idx];
        if (it) openShortDramaDetailModal(it);
      });

      // Kategori sekmeleri
      root.querySelector('#kd4-tabs').addEventListener('click', (e) => {
        const btn = e.target.closest('.kd4-tab');
        if (!btn) return;
        root.querySelectorAll('.kd4-tab').forEach((b) => b.classList.toggle('is-active', b === btn));
        const cat = KATEGORILER.find((c) => c.id === btn.dataset.cat) || KATEGORILER[0];
        searchInput.value = '';
        currentQuery = cat.query || '';
        currentCatSlug = cat.catSlug || '';
        trendSection.style.display = cat.id === 'all' ? '' : 'none';
        loadPage(true, cat.id === 'all' ? 'Tüm Kısa Diziler' : cat.label);
      });

      // Arama
      let searchTimer = null;
      searchInput.addEventListener('input', () => {
        clearTimeout(searchTimer);
        searchTimer = setTimeout(() => {
          currentQuery = searchInput.value.trim();
          currentCatSlug = currentQuery ? '' : 'dram';
          loadPage(true, currentQuery ? `"${currentQuery}" araması` : 'Tüm Kısa Diziler');
        }, 350);
      });

      // Sonsuz kaydırma (IntersectionObserver + scroll fallback + temizlik)
      try { window.__dramaViewCleanup?.(); } catch (_) {}
      let io = null;
      const appScrollEl = document.getElementById('app') || document.querySelector('.main-content');
      let cleanedUp = false;
      const cleanupDramaListeners = () => {
        if (cleanedUp) return;
        cleanedUp = true;
        clearTimeout(searchTimer);
        if (io) { try { io.disconnect(); } catch (_) {} io = null; }
        window.removeEventListener('scroll', triggerMoreIfNearBottom, { capture: true });
        if (appScrollEl) appScrollEl.removeEventListener('scroll', triggerMoreIfNearBottom);
        window.removeEventListener('hashchange', onRouteChange);
        if (window.__dramaViewCleanup === cleanupDramaListeners) {
          window.__dramaViewCleanup = null;
        }
      };
      const onRouteChange = () => {
        if (!root.isConnected || !String(window.location?.hash || '').startsWith('#dramas')) {
          cleanupDramaListeners();
        }
      };
      function triggerMoreIfNearBottom() {
        if (!root.isConnected) { cleanupDramaListeners(); return; }
        if (!hasMore || loadingMore) return;
        const rect = sentinel.getBoundingClientRect();
        if (rect.top <= window.innerHeight + 650) {
          loadPage(false, gridTitle.textContent);
        }
      }
      if (typeof IntersectionObserver !== 'undefined') {
        io = new IntersectionObserver((entries) => {
          if (!root.isConnected) { cleanupDramaListeners(); return; }
          if (entries.some((en) => en.isIntersecting) && hasMore && !loadingMore) {
            loadPage(false, gridTitle.textContent);
          }
        }, { rootMargin: '650px' });
        io.observe(sentinel);
      }
      window.addEventListener('scroll', triggerMoreIfNearBottom, { capture: true, passive: true });
      if (appScrollEl) appScrollEl.addEventListener('scroll', triggerMoreIfNearBottom, { passive: true });
      window.addEventListener('hashchange', onRouteChange);
      window.__dramaViewCleanup = cleanupDramaListeners;

      await loadPage(true, currentQuery ? `"${currentQuery}" araması` : 'Tüm Kısa Diziler');

      if (initialSlug) {
        const cleanSlug = String(initialSlug).replace(KISA_ONEK, '');
        const matched = [...trendItems, ...gridItems].find((x) => rawSlugOf(x) === cleanSlug)
          || { id: initialSlug, slug: cleanSlug, title: cleanSlug, poster: '' };
        if (initialPlayback && (initialPlayback.season || initialPlayback.episode)) {
          const full = await resolveDramaFullDetails(matched);
          launchShortDramaEpisode(full, Number(initialPlayback.season) || 1, Number(initialPlayback.episode) || 1, Number(initialPlayback.currentTime) || 0);
        } else {
          openShortDramaDetailModal(matched);
        }
      }
    },
  };
}
