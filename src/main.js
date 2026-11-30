import { renderSiteLogo } from './components/ui/BrandLogo.js';
import { resolveEntryHash } from './services/kabuk/entryRoute.js';
import { applyPerfMode } from './services/kabuk/performanceMode.js';
import { agHiziIzle } from './services/kabuk/agHizi.js';
// Ilk boyamadan once agir efektleri kis (yazilimsal cizimde kasmayi onler).
applyPerfMode();
// Yavaş ağ modu: sağlayıcı istek zaman aşımı tabanını ölçüme göre ayarla.
agHiziIzle();
import './styles/navigation.css';
import './styles/aura-shell.css';
import './styles/collection.css';
import './styles/profile.css';
import { renderIcons } from './services/kabuk/icons.js';
/* ==========================================================================
   CinePulse Pro - Main Application Router & Entry Point
   ========================================================================== */

import { renderNavbar, attachNavbarEvents } from './components/ui/Navbar.js';
import { closeCardPreview } from './components/ui/MediaCard.js';
import { renderHomeView, clearHomeCache, cleanupHomeView } from './views/HomeView.js';
// Non-home views and first-run modals are loaded on demand (code splitting).
const loadView = {
  detail: () => import('./views/DetailView.js'),
  library: () => import('./views/LibraryView.js'),
  downloads: () => import('./views/DownloadsView.js'),
  discover: () => import('./views/DiscoverView.js'),
  popular: () => import('./views/PopularListView.js'),
  showcase: () => import('./views/ShowcaseView.js'),
  livetv: () => import('./views/LiveTvView.js'),
  drama: () => import('./views/DramaView.js'),
  kanalim: () => import('./views/ChannelView.js')
};
import { trackScrollState, flushScrollState, restoreAllScrollState } from './services/kabuk/scrollManager.js';
import { schedulePageWarmup } from './services/kabuk/browseSnapshot.js';
import { getUserSettings, isKidProfileActive, getWatchHistory, saveWatchProgress, saveBatchWatchProgress } from './services/altyapi/storage.js';
import {
  fetchPopularMovies,
  fetchPopularSeries,
  fetchPopularAnime,
  fetchKidsPopularMovies,
  fetchKidsPopularSeries,
  fetchKidsAnime
} from './services/icerik/tmdbApi.js';
import { openDecisionRoomModal } from './components/modals/DecisionRoomModal.js';
import { initTraktAutoSync } from './services/icerik/traktService.js';
import { initPlatformBridge, isNativeAndroidApp, isNativeAndroid, isAppPlatform, isDesktopApp, isWebPlatform } from './services/platform/platformBridge.js';

// Platform Köprüsünü Çalıştır:
// Ortam tespitine göre Web, Android veya Desktop modüllerini dinamik yükler.
const platformReady = initPlatformBridge();

// Disable browser default scroll jump on SPA hash changes
if ('scrollRestoration' in history) {
  history.scrollRestoration = 'manual';
}

const app = document.getElementById('app');
document.body.classList.add('cine-discovery-theme');
const initialSettings = getUserSettings();
document.documentElement.classList.toggle('cards-landscape', initialSettings.cardLayout === 'landscape');
document.documentElement.dataset.navLayout = initialSettings.navLayout || 'auto';

if (isAppPlatform() && typeof navigator !== 'undefined' && navigator.onLine === false && window.location.hash !== '#downloads') {
  window.location.hash = '#downloads';
}

// Record scroll position continuously
window.addEventListener('scroll', () => {
  trackScrollState();
}, { passive: true });
window.addEventListener('pagehide', flushScrollState);

/* ==========================================================================
   CP-QUALITY-PACK — Route iskeleti, geçiş animasyonu ve detay yapışkan CTA
   ========================================================================== */

/* Route iskeleti: soğuk açılışta spinner yerine gerçek düzenin iskeleti basılır.
   Saf dizedir; DOM/gözlemci maliyeti yoktur. CSS: main.css (cp-skeleton). */
function cpSkelKart() {
  return '<div class="cp-sk-card"><div class="cp-sk-poster cp-shimmer"></div><div class="cp-sk-line cp-shimmer"></div><div class="cp-sk-line short cp-shimmer"></div></div>';
}

function cpSkelRay() {
  return `<section class="cp-sk-rail container"><div class="cp-sk-line title cp-shimmer"></div><div class="cp-sk-row">${cpSkelKart().repeat(6)}</div></section>`;
}

function renderRouteSkeleton(viewName) {
  if (viewName === 'detail') {
    return `<div aria-hidden="true">
      <div class="cp-sk-backdrop cp-shimmer"></div>
      <div class="cp-sk-detail-body">
        <div class="cp-sk-line heading cp-shimmer"></div>
        <div class="cp-sk-line cp-shimmer"></div>
        <div class="cp-sk-line short cp-shimmer"></div>
        <div class="cp-sk-pill cp-shimmer"></div>
        <div class="cp-sk-line cp-shimmer"></div>
        <div class="cp-sk-line cp-shimmer"></div>
        <div class="cp-sk-line short cp-shimmer"></div>
      </div>
    </div>`;
  }
  return `<div aria-hidden="true">
    <div class="cp-sk-hero cp-shimmer"></div>
    ${cpSkelRay()}
    ${cpSkelRay()}
  </div>`;
}

/* Detay sayfası mobil yapışkan CTA: "İzle/Devam Et" düğmesini başparmak
   menzilinde tutar. DetailView.js'e dokunmadan ekrandaki gerçek düğmenin
   tıklaması yönlendirilir; düğüm göründüğünde şerit gizlenir. */
let detayCtaGozlemcisi = null;

function kapatDetayYapistirCTA() {
  if (detayCtaGozlemcisi) {
    detayCtaGozlemcisi.disconnect();
    detayCtaGozlemcisi = null;
  }
  document.querySelectorAll('.cp-sticky-cta-wrap').forEach(el => el.remove());
}

function kurDetayYapistirCTA(container) {
  kapatDetayYapistirCTA();
  if (!window.matchMedia('(max-width: 860px)').matches) return;
  const playBtn = container.querySelector('#btn-play-movie, #btn-resume-series');
  if (!playBtn) return;
  const span = playBtn.querySelector('span');
  const etiket = ((span && span.firstChild && span.firstChild.textContent) || 'İzle').trim() || 'İzle';

  const wrap = document.createElement('div');
  wrap.className = 'cp-sticky-cta-wrap';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'cp-sticky-cta';
  btn.innerHTML = '<i data-lucide="play" aria-hidden="true"></i>';
  const etiketEl = document.createElement('span');
  etiketEl.textContent = etiket;
  btn.appendChild(etiketEl);
  wrap.appendChild(btn);
  document.body.appendChild(wrap);
  renderIcons(wrap);

  btn.addEventListener('click', () => playBtn.click());

  if ('IntersectionObserver' in window) {
    detayCtaGozlemcisi = new IntersectionObserver(entries => {
      // Düğüm ekran dışına çıkınca şerit belirir; geri girince çekilir.
      btn.classList.toggle('show', !entries[0].isIntersecting);
    }, { threshold: 0 });
    detayCtaGozlemcisi.observe(playBtn);
  } else {
    btn.classList.add('show');
  }
}

let routeGeneration = 0;
async function renderRoute() {
  const generation = ++routeGeneration;
  cleanupHomeView();
  // Detay görünümü kendi listener/tarama kayıtlarını bırakır: yeni rotaya
  // geçerken temizle (inceleme 2026-11-13 #4 — kaynak taraması detached DOM'a
  // yazmaya devam ediyordu).
  try { window.__detailCleanup?.(); } catch (_) {}
  window.__detailCleanup = null;
  flushScrollState();
  // CP-QUALITY-PACK: önceki rota'nın önizleme iframe'i ve yapışkan CTA'sı temizlenir.
  closeCardPreview();
  kapatDetayYapistirCTA();
  // '#/detail' gibi leading-slashli girdiler eskiden ana sayfaya düşüyordu
  // (harici paylaşımlar/tarayıcı otomasyonu '#' sonrası '/' ekleyebiliyor).
  const hash = resolveEntryHash(window.location.hash.replace(/^#\/+/, '#'), isAppPlatform(), new URLSearchParams(window.location.search).has('oda'));
  const isLanding = hash === '#showcase';
  if (isLanding && window.location.hash && window.location.hash !== '#showcase') {
    try { window.history.replaceState(null, '', '#showcase'); } catch (_) {}
  }
  document.body.classList.toggle('cp-landing-active', isLanding);
  document.title = isLanding ? 'CinePulse — Keşfet, Seç, Devam Et' : 'CinePulse - Modern Sinema & Dizi Platformu';
  if (isLanding) {
    const { renderShowcaseView } = await loadView.showcase();
    const viewResult = renderShowcaseView();
    if (generation !== routeGeneration) return;
    app.innerHTML = viewResult.html;
    viewResult.init?.(app);
    window.scrollTo(0, 0);
    return;
  }
  let viewName = 'home';
  let params = {};

  if (hash.startsWith('#detail')) {
    viewName = 'detail';
    if (hash.includes('?')) {
      const queryStr = hash.split('?')[1] || '';
      const urlParams = new URLSearchParams(queryStr);
      params.type = urlParams.get('type') || 'tv';
      params.id = urlParams.get('id');
    } else if (hash.includes('/')) {
      const parts = hash.split('/');
      if (parts.length >= 3) {
        params.type = parts[1] || 'tv';
        params.id = parts[2];
      } else if (parts.length === 2) {
        params.type = 'tv';
        params.id = parts[1];
      }
    }
  } else if (hash === '#series') {
    viewName = 'series';
  } else if (hash === '#cartoons') {
    viewName = 'cartoons';
  } else if (hash === '#movies') {
    viewName = 'movies';
  } else if (hash === '#anime') {
    viewName = 'anime';
  } else if (hash === '#documentary') {
    viewName = 'documentary';
  } else if (hash === '#livetv') {
    // Canlı TV geçici olarak TAMAMEN kapalı (2026-10-19) — platformdan bağımsız;
    // yeniden açılana kadar tüm girişler tanıtım/ana ekrana döner.
    try {
      sessionStorage.setItem('cp_livetv_web_block', '1');
    } catch (_) {}
    window.location.replace('#showcase');
    return;
  } else if (hash === '#kanalim') {
    viewName = 'kanalim';
  } else if (hash === '#discover') {
    viewName = 'discover';
  } else if (hash === '#library') {
    viewName = 'library';
  } else if (hash === '#showcase') {
    viewName = 'showcase';
  } else if (hash === '#downloads') {
    if (!isAppPlatform()) {
      window.location.replace('#library');
      return;
    }
    viewName = 'downloads';
  } else if (hash.startsWith('#dramas')) {
    viewName = 'dramas';
    if (hash.includes('?')) {
      const queryStr = hash.split('?')[1] || '';
      const urlParams = new URLSearchParams(queryStr);
      params.slug = urlParams.get('slug');
      params.q = urlParams.get('q');
      params.season = Number(urlParams.get('season')) || 1;
      params.episode = Number(urlParams.get('episode')) || 1;
      params.currentTime = Number(urlParams.get('time')) || 0;
      params.play = urlParams.get('play') === '1';
    }
  }

  // Kısa dizi kimlikleri TMDB id'si değildir; eski/doğrudan detay bağlantıları
  // da normal TMDB ekranında "İçerik bulunamadı" göstermemeli.
  if (viewName === 'detail' && /^(ddz_|dml_)/.test(String(params.id || ''))) {
    viewName = 'dramas';
    params.slug = params.id;
  }

  window.__popularListCleanup?.();
  window.__popularListCleanup = null;
  window.__discoverCleanup?.();
  window.__discoverCleanup = null;

  // Clean up any running live TV stream or video before routing or unmounting DOM
  if (window.__LiveTvController && typeof window.__LiveTvController.cleanup === 'function') {
    window.__LiveTvController.cleanup();
  }
  document.querySelectorAll('video, audio').forEach(el => {
    try {
      el.pause();
      el.removeAttribute('src');
      el.load();
    } catch (_) {}
  });

  // Render Navbar for regular application views
  const navbarHTML = renderNavbar(viewName);

  if (viewName === 'home' || viewName === 'detail') {
    app.innerHTML = `${navbarHTML}<main class="cp-route-skeleton cp-view-enter" aria-busy="true">${renderRouteSkeleton(viewName)}</main>`;
    attachNavbarEvents();
    renderIcons(app);
  }

  let viewResult = null;
  if (viewName === 'home') {
    viewResult = await renderHomeView();
  } else if (viewName === 'detail') {
    const { renderDetailView } = await loadView.detail();
    viewResult = await renderDetailView(params.type, params.id);
  } else if (['series', 'cartoons', 'movies', 'anime', 'documentary'].includes(viewName)) {
    const listTypes = { series: 'tv', cartoons: 'cartoon', movies: 'movie', anime: 'anime', documentary: 'documentary' };
    const { renderPopularListView } = await loadView.popular();
    viewResult = await renderPopularListView(listTypes[viewName]);
  } else if (viewName === 'livetv') {
    const { renderLiveTvView } = await loadView.livetv();
    viewResult = renderLiveTvView();
  } else if (viewName === 'discover') {
    const { renderDiscoverView } = await loadView.discover();
    viewResult = await renderDiscoverView('tv');
  } else if (viewName === 'kanalim') {
    const { renderChannelView } = await loadView.kanalim();
    viewResult = await renderChannelView();
  } else if (viewName === 'library') {
    const { renderLibraryView } = await loadView.library();
    viewResult = renderLibraryView();
  } else if (viewName === 'showcase') {
    const { renderShowcaseView } = await loadView.showcase();
    viewResult = renderShowcaseView();
  } else if (viewName === 'downloads') {
    const { renderDownloadsView } = await loadView.downloads();
    viewResult = renderDownloadsView();
  } else if (viewName === 'dramas') {
    const { renderDramaView } = await loadView.drama();
    viewResult = await renderDramaView(params.slug, params.q, params);
  }

  if (generation !== routeGeneration) return;
  if (isLanding) {
    app.innerHTML = viewResult.html;
    viewResult.init?.(app);
    window.scrollTo(0, 0);
    return;
  }
  app.innerHTML = `
    ${navbarHTML}
    <main class="cp-view-enter" style="min-height: 85vh;">
      ${viewResult ? viewResult.html : '<h2>Sayfa Bulunamadı</h2>'}
    </main>
    
    <footer style="padding: 3rem 0; background: var(--bg-surface); border-top: 1px solid var(--border-color); margin-top: 5rem;">
      <div class="container" style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 1rem;">
        <div style="font-family: var(--font-heading); font-size: 1.3rem; font-weight: 800; display: flex; align-items: center; gap: 0.5rem;">
          ${renderSiteLogo('cp-footer-logo')}
          <span>Cine<span class="brand-highlight">Pulse</span></span>
        </div>
        <div style="font-size: 0.85rem; color: var(--text-muted);">
          Sunucusuz & Üyeliksiz Dizi & Film İzleme Platformu • Yerel Önbellek & JSON Aktarım Destekli
        </div>
      </div>
    </footer>
  `;

  // Attach navbar events
  attachNavbarEvents();

  // Initialize view scripts & icons
  if (viewResult && viewResult.init) {
    viewResult.init(app);
  }

  // CP-QUALITY-PACK: detay sayfasında mobil yapışkan "İzle/Devam Et" şeridi
  if (viewName === 'detail') {
    kurDetayYapistirCTA(app);
  }

  if (window.lucide) {
    renderIcons();
  }

  // Restore horizontal and vertical scroll positions
  restoreAllScrollState(hash);
  scheduleProductGuides();
}

// Router Event Listeners
/** Bir öznitelik değerini güvenli hâle getirir (hata metni DOM'a yazılırken). */
function escapeAttr(deger = '') {
  return String(deger)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

async function route() {
  await platformReady;
  const generation = routeGeneration + 1;
  try {
    await renderRoute();
  } catch (error) {
    if (generation !== routeGeneration) return;
    console.error('[Router] Sayfa yüklenemedi:', error);
    // Sebeb ekranda gösterilmez (kullanıcı için yetersiz ve çirkin), ama hata
    // sayfasının üstüne yazılır: telefondan/uzaktan teşhis mümkün olsun.
    const sebep = String((error && (error.stack || error.message)) || error || '')
      .replace(/\s+/g, ' ').slice(0, 600);
    app.innerHTML = `${renderNavbar('home')}<main class="container" role="alert" style="padding:6rem 1rem" data-route-error="${escapeAttr(sebep)}"><p>Sayfa yüklenemedi. Yeniden deneyebilirsin.</p><button class="btn btn-primary" id="btn-route-retry">Yeniden Dene</button></main>`;
    attachNavbarEvents();
    app.querySelector('#btn-route-retry')?.addEventListener('click', route);
    renderIcons(app);
  }
}

// G1: hash değişiminde kabuğa sinematik fade-up (reduced-motion'da sınıf eklenmez).
let cpRouteAnimHandle = null;
function cpRouteAnim() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (cpRouteAnimHandle) cancelAnimationFrame(cpRouteAnimHandle);
  const target = app.querySelector('main') || app;
  if (target === app) return;
  target.classList.remove('cp-anim-in');
  void target.offsetWidth; // animasyonu yeniden başlatmak için reflow
  cpRouteAnimHandle = requestAnimationFrame(() => target.classList.add('cp-anim-in'));
}

// G1: SAFE haptik yardımcı — coarse-pointer + kullanıcı ayarıyla kapatılabilir.
// ŞİMDİLİK başakta: G4 oynatıcı kullanacak (window.cpDokun).
function cpDokun(us = 'light') {
  try {
    if (!window.matchMedia('(pointer: coarse)').matches) return;
    if (getUserSettings().hapticsEnabled === false) return;
    navigator.vibrate?.(us === 'heavy' ? 16 : 8);
  } catch (_) {}
}
window.cpDokun = cpDokun;

window.addEventListener('hashchange', () => { cpRouteAnim(); route(); });

// Keep saved videos one tap away when connectivity drops. `navigator.onLine`
// is used as a signal; downloaded playback itself remains available locally.
// Module scripts run after parsing, so one initial route is enough.
route();

// Idle warmup for category snapshots (movies / series / anime) so switching
// tabs paints immediately on subsequent visits.
try {
  const isKid = isKidProfileActive();
  schedulePageWarmup({
    isKid,
    fetchers: {
      movie: (page = 1) => (isKid ? fetchKidsPopularMovies(page) : fetchPopularMovies(page)),
      tv: (page = 1) => (isKid ? fetchKidsPopularSeries(page) : fetchPopularSeries(page)),
      anime: (page = 1) => (isKid ? fetchKidsAnime(page) : fetchPopularAnime(page))
    }
  });
} catch (_) {}

// Re-render current route (debounced) when appearance/menu settings change.
const appearanceKey = (s) => JSON.stringify({
  posterBadgePos: s?.posterBadgePos ?? 'top-right',
  showPosterRating: s?.showPosterRating ?? true,
  showPosterType: Boolean(s?.showPosterType),
  navMenuOrder: s?.navMenuOrder || [],
  navMenuHidden: s?.navMenuHidden || [],
  navLayout: s?.navLayout || 'auto',
  cardLayout: s?.cardLayout || 'portrait'
});
let lastAppearanceSig = appearanceKey(getUserSettings());
let settingsRenderTimer = null;
window.addEventListener('cinepulse_settings_changed', (event) => {
  const next = event?.detail || getUserSettings();
  document.documentElement.classList.toggle('cards-landscape', next.cardLayout === 'landscape');
  document.documentElement.dataset.navLayout = next.navLayout || 'auto';
  const nextSig = appearanceKey(next);
  if (nextSig === lastAppearanceSig) return;
  lastAppearanceSig = nextSig;
  if (document.body.classList.contains('cp-landing-active')) return;
  clearTimeout(settingsRenderTimer);
  settingsRenderTimer = setTimeout(() => {
    settingsRenderTimer = null;
    renderRoute();
  }, 80);
});

// A shared room is intentionally ephemeral: the URL only identifies the live
// WebRTC rendezvous and no room record is created on the application server.
setTimeout(async () => {
  try {
    // Do this small URL check before importing the WebRTC code. It keeps the
    // room transport out of every normal page load.
    const roomCode = String(new URL(window.location.href).searchParams.get('oda') || '').replace(/\D/g, '');
    if (!/^\d{6}$/.test(roomCode)) return;
    openDecisionRoomModal({ roomCode });
  } catch (_) {}
}, 700);

// Defer profile setup and the product guide until the visitor enters the app.
let productGuidesScheduled = false;
function scheduleProductGuides() {
  if (productGuidesScheduled) return;
  productGuidesScheduled = true;
  setTimeout(async () => {
    if (document.body.classList.contains('cp-landing-active')) { productGuidesScheduled = false; return; }
    try {
      const { checkAndShowProfileOnboarding } = await import('./components/modals/ProfileOnboardingModal.js');
      if (!document.body.classList.contains('cp-landing-active')) checkAndShowProfileOnboarding();
    } catch (_) {}
  }, 400);
  setTimeout(async () => {
    if (document.body.classList.contains('cp-landing-active')) return;
    try {
      const { checkAndShowProductTour } = await import('./components/ui/ProductTour.js');
      if (!document.body.classList.contains('cp-landing-active')) checkAndShowProductTour();
    } catch (_) {}
  }, 1200);
}

// Keep Trakt synced on launch, after connecting, and when returning to the app.
const traktStorageMethods = { getWatchHistory, saveWatchProgress, saveBatchWatchProgress };
window.addEventListener('cinepulse_trakt_auth_changed', (event) => {
  if (event.detail?.connected) initTraktAutoSync(traktStorageMethods);
});
initTraktAutoSync(traktStorageMethods);

/* TR dublaj zekâsı: paketle gelen kanıt tohumunu yükle (kalıcı sicile yaz).
   Uygulama davranışını DEĞİŞTİRMEZ — yalnız kaynak sıralamasını iyileştirir.
   Ağ/depo hatası sessizce yutulur (bkz. dublajZekasi.js). */
setTimeout(() => {
  import('./services/kaynak/dublajZekasi.js')
    .then(async ({ tohumuYukle, dublajZekaDurumu, onekleriYukle }) => {
      // Sağlayıcı önekleri: kaynak id'si ↔ sicil anahtarı eşleşmesi buna bağlı.
      await onekleriYukle();
      const n = await tohumuYukle();
      if (n > 0) console.info(`[dublaj] kanıt tohumu yüklendi: ${n} kayıt`, dublajZekaDurumu().ozet);
    })
    .catch(() => { /* dublaj zekâsı isteğe bağlı katman */ });
}, 1500);

// Data change event listeners (Only reload whole route when backup data is imported or cleared)
const onExternalDataImport = (e) => {
  if (e && e.detail && (e.detail.action === 'import' || e.detail.cleared)) {
    route();
  }
};
window.addEventListener('sineflix_data_changed', onExternalDataImport);
window.addEventListener('cinepulse_data_changed', onExternalDataImport);

// #13 magnet: şema yakalama — dışarıdan (tarayıcı/dosya yöneticisi) gelen
// magnet: bağlantısı P2P penceresine beslenir. Android: MainActivity
// onNewIntent → __cpMagnetGeldi; masaüstü: Electron ikinci-örnek olayı.
window.__cpMagnetGeldi = (magnet) => {
  const m = String(magnet || '').trim();
  if (!m.startsWith('magnet:')) return false;
  import('./components/modals/P2pModal.js').then(({ openP2pModal }) => {
    openP2pModal({ magnet: m });
  });
  return true;
};

// #15 derin bağlantı: cinepulse://… veya paylaşılan web adresi → rota.
// Android MainActivity semaliVeriYonlendir + Electron protokol/argv buraya verir.
window.__cpDerinBaglanti = (adres) => {
  import('./services/kabuk/derinBaglanti.js').then(({ derinBaglantiUygula }) => {
    derinBaglantiUygula(adres);
  });
  return true;
};

// #12 uygulama kilidi kapanı: kilit açıksa açılışta overlay; Java arka plan
// dönüşünde __cpKilitGoster ile hatırlatır. Web/masaüstünde köprü yok → sessiz.
import('./services/kabuk/uygulamaKilidi.js').then((m) => m.kilidiKur()).catch(() => {});

// Seamless Profile Switch Handler (Zero full page reload)
window.addEventListener('sineflix_profile_changed', async () => {
  clearHomeCache();
  await route();
});
window.addEventListener('storage', (event) => {
  if (event.key !== 'sineflix_user_settings_v1') return;
  const settings = getUserSettings();
  document.documentElement.classList.toggle('cards-landscape', settings.cardLayout === 'landscape');
  clearHomeCache();
  route();
});

/* Cihaz ölçüm kancası — yalnız VITE_DEVICE_SWEEP=1 derlemesinde veya DEV
   sunucuda yüklenir (K1 düzeltmesi 2026-11-16: eskiden yalnız env kapısıydı,
   vite dev'de kanca hiç kurulmuyordu ve yerel E2E ölçümü yapılamıyordu;
   deviceSweep.js içindeki ACIK kapısı DEV'i zaten kapsıyordu ama bu dış kapı
   onu hiç çağırmıyordu). Üretim derlemesi env'sizse dinamik import satırına
   hiç dokunmaz — pakete girmez.
   window.__cpSag / __cpSweep / __cpSaglik → tools/cihaz-cdp.mjs çağırır. */
if (import.meta.env?.VITE_DEVICE_SWEEP === '1' || import.meta.env?.DEV === 'true') {
  import('./devtools/deviceSweep.js')
    .then(m => m.kancayiKur())
    .catch(() => { /* ölçüm kancası yoksa uygulama yine çalışır */ });
}
