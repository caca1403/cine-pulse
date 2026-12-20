import { renderSiteLogo } from './BrandLogo.js';
import { renderIcons } from '../../services/kabuk/icons.js';
import {
  searchMulti,
  getImageUrl,
  TMDB_IMAGE_SIZES,
  fetchDiscoverMedia
} from '../../services/icerik/tmdbApi.js';
import { parseDilArama } from '../../services/kesif/dilArama.js';
import { openProfileModal } from '../modals/ProfileModal.js';
import { openRandomPickerModal } from '../modals/RandomPickerModal.js';
import { getActiveProfile, getUserSettings, DEFAULT_USER_SETTINGS } from '../../services/altyapi/storage.js';
import { openNotificationCenterModal, getUnreadNotificationCount } from '../modals/NotificationCenterModal.js';
import { openDecisionRoomModal } from '../modals/DecisionRoomModal.js';
import { openAppearanceModal } from '../modals/AppearanceModal.js';
import { isAppPlatform } from '../../services/platform/platformBridge.js';

const icon = name => `<i data-lucide="${name}" aria-hidden="true"></i>`;
const escapeText = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);

export async function kesfetKategoriGorselleriniYukle() {}

function getOrderedNavItems(isKid, app) {
  const settings = getUserSettings();
  const catalog = {
    home: { id: 'home', label: 'Ana Sayfa', icon: 'home', href: '#home' },
    movies: { id: 'movies', label: isKid ? 'Animasyonlar' : 'Filmler', icon: 'film', href: '#movies' },
    series: { id: 'series', label: isKid ? 'Çizgi Diziler' : 'Diziler', icon: 'tv', href: '#series' },
    anime: { id: 'anime', label: 'Anime', icon: 'swords', href: '#anime' },
    dramas: { id: 'dramas', label: 'Kısa Diziler', icon: 'zap', href: '#dramas' },
    discover: { id: 'discover', label: 'Keşfet', icon: 'compass', href: '#discover' },
    library: { id: 'library', label: 'Kitaplık', icon: 'bookmark', href: '#library' },
    downloads: { id: 'downloads', label: 'İndirilenler', icon: 'download', href: '#downloads' },
    kanalim: { id: 'kanalim', label: 'Öneri Merkezi', icon: 'wand-2', href: '#kanalim' },
    cartoons: { id: 'cartoons', label: 'Çizgi Diziler', icon: 'palette', href: '#cartoons' },
    documentary: { id: 'documentary', label: 'Belgesel', icon: 'globe', href: '#documentary' }
  };
  const hiddenSet = new Set(Array.isArray(settings.navMenuHidden) ? settings.navMenuHidden : []);
  hiddenSet.delete('home');
  const rawOrder = Array.isArray(settings.navMenuOrder) && settings.navMenuOrder.length
    ? settings.navMenuOrder
    : DEFAULT_USER_SETTINGS.navMenuOrder;
  const seen = new Set(['home']);
  const keys = ['home'];
  for (const k of rawOrder) {
    if (catalog[k] && !seen.has(k)) {
      seen.add(k);
      keys.push(k);
    }
  }
  for (const k of DEFAULT_USER_SETTINGS.navMenuOrder) {
    if (catalog[k] && !seen.has(k)) {
      seen.add(k);
      keys.push(k);
    }
  }
  return keys
    .filter(k => {
      if (k === 'home') return true;
      if (hiddenSet.has(k)) return false;
      if (k === 'downloads' && !app) return false;
      if (isKid && (k === 'dramas' || k === 'discover' || k === 'kanalim')) return false;
      return true;
    })
    .map(k => catalog[k]);
}

export function renderNavbar(currentView = 'home') {
  const profile = getActiveProfile();
  const isKid = profile.isKid;
  const unread = getUnreadNotificationCount();
  const app = isAppPlatform();
  const offline = app;
  const discoveryActive = ['anime', 'cartoons', 'documentary', 'discover', 'dramas'].includes(currentView);
  const shortcut = (typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || '')) ? '⌘ K' : 'Ctrl K';
  const navLink = (view, label) => `<a href="#${view}" class="cp-nav-link ${currentView === view ? 'active' : ''}" ${currentView === view ? 'aria-current="page"' : ''}>${label}</a>`;
  const visibleItems = getOrderedNavItems(isKid, app);
  const avatarImage = typeof profile.avatarImage === 'string'
    && (profile.avatarImage.startsWith('data:image/') || profile.avatarImage.startsWith('https://image.tmdb.org/'))
    ? profile.avatarImage
    : '';
  const bottomBarItems = visibleItems.slice(0, 4);
  const overflowItems = visibleItems.slice(4);
  const bottomMoreActive = overflowItems.some(i => i.id === currentView);
  const topBarItems = visibleItems.slice(0, 5);
  const topMoreActive = visibleItems.slice(5).some(i => i.id === currentView);
  const hasMoreSheet = overflowItems.length > 0 || !isKid;

  return `
    <aside class="cp-nav-rail" id="cp-nav-rail" aria-label="Yan gezinme">
      <a href="#home" class="cp-rail-brand" aria-label="CinePulse Ana Sayfa">${renderSiteLogo()}<span class="cp-rail-label">CinePulse</span></a>
      <nav class="cp-rail-nav" aria-label="Kategoriler">
        ${visibleItems.map(item => `
          <a href="${item.href}" class="cp-rail-item ${currentView === item.id ? 'active' : ''}" ${currentView === item.id ? 'aria-current="page"' : ''} title="${item.label}">
            ${icon(item.icon)}<span class="cp-rail-label">${item.label}</span>
          </a>`).join('')}
        ${!isKid ? `
          <div class="cp-rail-divider" role="separator" aria-hidden="true"></div>
          <button type="button" class="cp-rail-item" data-open-decision-room title="Birlikte İzle" aria-label="Birlikte İzle">
            ${icon('users-round')}<span class="cp-rail-label">Birlikte</span>
          </button>
          <button type="button" id="btn-rail-random-spin" class="cp-rail-item" title="Şanslı Çark" aria-label="Şanslı Çark">
            ${icon('dices')}<span class="cp-rail-label">Şanslı Çark</span>
          </button>
          ${!visibleItems.some(i => i.id === 'kanalim') ? `
            <a href="#kanalim" class="cp-rail-item ${currentView === 'kanalim' ? 'active' : ''}" ${currentView === 'kanalim' ? 'aria-current="page"' : ''} title="Öneri Merkezi">
              ${icon('wand-2')}<span class="cp-rail-label">Öneri Merkezi</span>
            </a>` : ''}
        ` : ''}
      </nav>
      <div class="cp-rail-footer">
        <button type="button" id="btn-nav-appearance" class="cp-rail-item" data-open-appearance title="Görünüm & Menü" aria-label="Görünüm ve Menü">
          ${icon('sliders-horizontal')}<span class="cp-rail-label">Görünüm &amp; Menü</span>
        </button>
      </div>
    </aside>
    <nav class="cp-navbar" id="main-navbar" aria-label="Ana gezinme">
      <div class="cp-nav-shell">
        <a href="#home" class="cp-brand" aria-label="CinePulse Ana Sayfa">${renderSiteLogo()}CinePulse</a>
        <div class="cp-primary">
          ${topBarItems.map(item => navLink(item.id, item.label)).join('')}
          ${(visibleItems.length > 5 || !isKid) ? `<button type="button" id="btn-top-more" class="cp-nav-link cp-top-more-btn ${topMoreActive ? 'active' : ''}" aria-expanded="false" aria-controls="cp-more-sheet">${icon('layout-grid')}<span>Diğer</span></button>` : ''}
        </div>
        <div class="cp-search search-box">
          ${icon('search')}<input id="nav-search-input" type="search" class="cp-search-input" placeholder="Film, dizi, oyuncu ara…" aria-label="Film, dizi veya oyuncu ara" autocomplete="off" />
          <kbd>${shortcut}</kbd><a href="#discover" class="cp-search-filter" aria-label="Detaylı keşif filtreleri">${icon('sliders-horizontal')}</a>
          <div id="search-overlay" class="search-results-overlay glass-panel hidden"></div>
        </div>
        <div class="cp-nav-actions">
          ${window.CinePulseDesktop?.isDesktop ? `<button type="button" id="btn-desktop-update" class="cp-icon-button" title="GitHub sürüm sayfasını aç" aria-label="GitHub sürüm sayfasını aç">${icon('refresh-cw')}</button>` : ''}
          ${!isAppPlatform() ? `<a href="#showcase" class="cp-nav-action" title="Uygulama İndir / Tanıtım" aria-label="Tanıtım">${icon('sparkles')}<span>Tanıtım</span></a>` : ''}
          <button type="button" class="cp-icon-button" data-open-appearance title="Görünüm & Menü" aria-label="Görünüm ve menü ayarları">${icon('sliders-horizontal')}</button>
          <button type="button" id="btn-nav-notifications" class="cp-icon-button cp-bell" aria-label="Bildirimler${unread ? `, ${unread} okunmamış` : ''}" title="Bildirimler">${icon('bell')}<span id="nav-notif-badge" class="cp-notification-dot ${unread ? '' : 'hidden'}">${unread}</span></button>
          <button type="button" id="btn-nav-profile" class="cp-profile ${avatarImage ? 'has-photo' : ''}" aria-label="Profil: ${escapeText(profile.name)}" title="Profili yönet">${avatarImage ? `<img class="cp-profile-avatar-img" src="${escapeText(avatarImage)}" alt="" />` : icon(profile.avatar || (isKid ? 'smile' : 'user'))}</button>
        </div>
      </div>
    </nav>
    <nav class="cp-mobile-bottom-nav" id="cp-mobile-bottom-nav" aria-label="Alt gezinme">
      ${bottomBarItems.map(item => `
        <a href="${item.href}" class="cp-mobile-nav-item ${currentView === item.id ? 'active' : ''}" ${currentView === item.id ? 'aria-current="page"' : ''}>
          ${icon(item.icon)}<span>${item.label}</span>
        </a>`).join('')}
      ${hasMoreSheet ? `
        <button type="button" id="btn-bottom-more" class="cp-mobile-nav-item ${bottomMoreActive ? 'active' : ''}" aria-expanded="false" aria-controls="cp-more-sheet">
          ${icon('layout-grid')}<span>Diğer</span>
        </button>` : ''}
    </nav>
    ${hasMoreSheet ? `
      <div class="cp-more-backdrop" id="cp-more-backdrop" hidden></div>
      <div class="cp-more-sheet" id="cp-more-sheet" role="dialog" aria-label="Diğer sayfalar ve araçlar" hidden>
        ${overflowItems.length ? `
          <div class="cp-more-grid">
            ${overflowItems.map((item, idx) => `
              <a href="${item.href}" class="cp-more-tile ${idx === 0 ? 'cp-more-fifth' : ''} ${currentView === item.id ? 'active' : ''}" ${currentView === item.id ? 'aria-current="page"' : ''}>
                ${icon(item.icon)}<span>${item.label}</span>
              </a>`).join('')}
          </div>` : ''}
        ${!isKid ? `
          <div class="cp-more-tools">
            <button type="button" class="cp-more-tile" data-open-decision-room>
              ${icon('users-round')}<span>Birlikte</span>
            </button>
            <button type="button" class="cp-more-tile" id="btn-more-random-spin">
              ${icon('dices')}<span>Şanslı Çark</span>
            </button>
          </div>` : ''}
      </div>` : ''}
`;
}

let navbarController;
export function attachNavbarEvents() {
  navbarController?.abort();
  navbarController = new AbortController();
  const { signal } = navbarController;
  const updateButton = document.getElementById('btn-desktop-update');
  updateButton?.addEventListener('click', async () => {
    updateButton.disabled = true;
    updateButton.setAttribute('aria-busy', 'true');
    try { await window.CinePulseDesktop.openReleasePage(); }
    finally { updateButton.disabled = false; updateButton.removeAttribute('aria-busy'); }
  }, { signal });
  const navbar = document.getElementById('main-navbar');
  const bottomMoreBtn = document.getElementById('btn-bottom-more');
  const topMoreBtn = document.getElementById('btn-top-more');
  const moreSheet = document.getElementById('cp-more-sheet');
  const moreBackdrop = document.getElementById('cp-more-backdrop');
  function setMoreOpen(open) {
    if (!moreSheet) return;
    moreSheet.hidden = !open;
    if (moreBackdrop) moreBackdrop.hidden = !open;
    bottomMoreBtn?.setAttribute('aria-expanded', String(open));
    topMoreBtn?.setAttribute('aria-expanded', String(open));
  }
  function updateHeight() {
    document.documentElement.style.setProperty('--cp-nav-bottom', `${Math.ceil(navbar.getBoundingClientRect().bottom)}px`);
    document.documentElement.style.setProperty('--cp-header-height', `${Math.ceil(navbar.offsetHeight)}px`);
  }
  const observer = new ResizeObserver(updateHeight);
  observer.observe(navbar);
  signal.addEventListener('abort', () => observer.disconnect(), { once: true });
  updateHeight();
  [bottomMoreBtn, topMoreBtn].forEach(button => button?.addEventListener('click', (e) => {
    e.stopPropagation();
    const nextOpen = moreSheet ? moreSheet.hidden : false;
    setMoreOpen(nextOpen);
  }, { signal }));
  moreBackdrop?.addEventListener('click', () => setMoreOpen(false), { signal });
  moreSheet?.querySelectorAll('a, button').forEach(el => el.addEventListener('click', () => setMoreOpen(false), { signal }));
  document.addEventListener('click', e => {
    if (moreSheet && !moreSheet.hidden && !moreSheet.contains(e.target) && !bottomMoreBtn?.contains(e.target) && !topMoreBtn?.contains(e.target)) setMoreOpen(false);
    const overlay = document.getElementById('search-overlay');
    if (!e.target.closest('.cp-search')) overlay?.classList.add('hidden');
  }, { signal });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') setMoreOpen(false);
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      setMoreOpen(false);
      document.getElementById('nav-search-input')?.focus();
    }
  }, { signal });
  document.getElementById('btn-rail-random-spin')?.addEventListener('click', () => { setMoreOpen(false); openRandomPickerModal(); }, { signal });
  document.getElementById('btn-more-random-spin')?.addEventListener('click', () => { setMoreOpen(false); openRandomPickerModal(); }, { signal });
  document.querySelectorAll('[data-open-decision-room]').forEach(button => button.addEventListener('click', () => { setMoreOpen(false); openDecisionRoomModal(); }, { signal }));
  const appearanceTriggers = new Set([
    ...document.querySelectorAll('[data-open-appearance]'),
    ...(document.getElementById('btn-nav-appearance') ? [document.getElementById('btn-nav-appearance')] : [])
  ]);
  appearanceTriggers.forEach(button => button.addEventListener('click', () => {
    setMoreOpen(false);
    openAppearanceModal();
  }, { signal }));
  document.getElementById('btn-nav-notifications')?.addEventListener('click', openNotificationCenterModal, { signal });
  document.getElementById('btn-nav-profile')?.addEventListener('click', openProfileModal, { signal });
  document.getElementById('nav-search-input')?.addEventListener('focus', () => setMoreOpen(false), { signal });
  const onScroll = () => navbar.classList.toggle('scrolled', window.scrollY > 20);
  window.addEventListener('scroll', onScroll, { passive: true, signal });
  window.addEventListener('resize', updateHeight, { passive: true, signal });
  onScroll();
  setupSearchInput('nav-search-input', 'search-overlay', signal);
}
/* ============================================================
   Yerel afiş yedeği (CP-QUALITY-PACK)
   Kırık afiş eskiden via.placeholder.com'a düşüyordu: kapalı/filtreli
   ağda çalışmaz ve gri "N/A" kutusu çıkar. Yerine baş harfli SVG veri
   adresi kullanılır — ağ bağımlılığı yoktur.
============================================================ */
function basHarfAfisi(baslik) {
  const ham = String(baslik || '').trim().charAt(0).toUpperCase() || '?';
  const harf = ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ham] || ham;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="45" height="68" viewBox="0 0 45 68">'
    + '<rect width="45" height="68" rx="4" fill="#1a212b"/>'
    + `<text x="22.5" y="43" text-anchor="middle" font-family="sans-serif" font-size="22" font-weight="700" fill="#8b93a1">${harf}</text></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function yerelAfisYedekleriBagla(kok) {
  kok?.querySelectorAll?.('img.search-item-img').forEach((gorsel) => {
    gorsel.addEventListener('error', () => {
      gorsel.src = basHarfAfisi(gorsel.alt);
    }, { once: true });
  });
}

/* ============================================================
   Doğal-dil arama → TMDB /discover
   Parse başarılıysa keşif isteğiyle birleştirilir; parse null ise
   mevcut searchMulti akışı birebir devam eder.
============================================================ */
async function aramaKesif(dil) {
  return fetchDiscoverMedia({
    type: dil.tur === 'dizi' ? 'tv' : 'movie',
    genreId: dil.turler.length ? dil.turler.join(',') : undefined,
    yearMin: dil.yilMin,
    yearMax: dil.yilMaks
  });
}

function dilAramaCip(dil) {
  const turYazi = dil.tur === 'dizi' ? 'Dizi' : dil.tur === 'film' ? 'Film' : '';
  const yilYazi = dil.yilMin ? `${dil.yilMin}+` : dil.yilMaks ? `${dil.yilMaks}-` : '';
  const metin = ['🎭', ...dil.onayEtiketleri, turYazi, yilYazi].filter(Boolean).join(' · ');
  return `<div class="search-chip" style="display:inline-block;margin:0 0 .6rem 0;padding:.3rem .7rem;border-radius:999px;font-size:.78rem;font-weight:800;border:1px solid rgba(168,85,247,.35);background:rgba(168,85,247,.1);color:#c084fc;">${escapeText(metin)}</div>`;
}

/* ============================================================
   Search Input Handler
============================================================ */
function setupSearchInput(inputId, overlayId, signal) {
  const input = document.getElementById(inputId);
  const overlay = document.getElementById(overlayId);
  let timer = null;
  let searchGeneration = 0;
  signal?.addEventListener('abort', () => { clearTimeout(timer); searchGeneration++; }, { once: true });

  if (!input || !overlay) return;

  input.addEventListener('input', (e) => {
    const query = e.target.value.trim();
    const generation = ++searchGeneration;
    clearTimeout(timer);
    if (query.length < 2) { overlay.classList.add('hidden'); overlay.innerHTML = ''; return; }

    overlay.innerHTML = '<div class="search-no-results" style="display:flex;align-items:center;gap:8px;padding:1rem;color:var(--text-muted);font-size:.85rem;"><span class="tv-loading-spinner" style="width:16px;height:16px;border-width:2px;"></span> Aranıyor...</div>';
    overlay.classList.remove('hidden');

    timer = setTimeout(async () => {
      try {
        const dil = parseDilArama(query);
        let sonuclar;
        let dilCip = null;
        if (dil) {
          try {
            sonuclar = await aramaKesif(dil);
            dilCip = dil;
          } catch (_) {
            // Ağ hatasında sessizce normal aramaya düş
            sonuclar = await searchMulti(query);
          }
        } else {
          sonuclar = await searchMulti(query);
        }
        if (generation !== searchGeneration || signal?.aborted || !input.isConnected) return;
        const results = Array.isArray(sonuclar) ? sonuclar.slice(0, 8) : (sonuclar?.results?.slice(0, 8) || []);

        const dramaRow = `
          <a href="#dramas?q=${encodeURIComponent(query)}" class="search-item search-item-drama" style="background:linear-gradient(135deg,rgba(88,28,135,.35),rgba(30,27,75,.55));border:1px solid rgba(168,85,247,.3);border-radius:10px;margin-top:6px;padding:.6rem .75rem;">
            <div style="width:36px;height:48px;border-radius:6px;background:rgba(168,85,247,.25);display:flex;align-items:center;justify-content:center;flex-shrink:0;">
              <i data-lucide="zap" style="width:18px;height:18px;color:#c084fc;"></i>
            </div>
            <div class="search-item-info">
              <div class="search-item-title" style="color:#f3e8ff;font-weight:750;">Kısa Dizilerde Ara: "${escapeText(query)}"</div>
              <div class="search-item-meta">
                <span class="search-badge" style="background:#a855f7;color:#fff;">Özel Hub</span>
                <span style="color:#c4b5fd;">ReelShort & DramaBox</span>
              </div>
            </div>
          </a>`;

        if (!results.length) {
          overlay.innerHTML = `<div class="search-no-results" style="padding-bottom:.5rem;">TMDB Sonucu Bulunamadı</div>${dramaRow}`;
          overlay.classList.remove('hidden');
          renderIcons(overlay);
          attachClose();
          return;
        }

        const itemsHTML = results.map(item => {
          const isTv = item.media_type === 'tv' || !!item.first_air_date || (!item.release_date && !!item.name);
          const title = escapeText(item.title || item.name || 'İsimsiz');
          const year = (item.release_date || item.first_air_date || '').slice(0, 4);
          const poster = getImageUrl(item.poster_path, TMDB_IMAGE_SIZES.POSTER_SMALL || TMDB_IMAGE_SIZES.POSTER_MEDIUM);
          return `
            <a href="#detail?type=${isTv ? 'tv' : 'movie'}&id=${item.id}" class="search-item">
              <img src="${poster}" alt="${title}" class="search-item-img" loading="lazy" />
              <div class="search-item-info">
                <div class="search-item-title">${title}</div>
                <div class="search-item-meta">
                  <span class="search-badge">${isTv ? 'Dizi' : 'Film'}</span>
                  ${year ? `<span>${year}</span>` : ''}
                  <span class="search-rating">★ ${(item.vote_average || 0).toFixed(1)}</span>
                </div>
              </div>
            </a>`;
        }).join('');

        overlay.innerHTML = (dilCip ? dilAramaCip(dilCip) : '') + itemsHTML + dramaRow;
        yerelAfisYedekleriBagla(overlay);
        overlay.classList.remove('hidden');
        renderIcons(overlay);
        attachClose();

        function attachClose() {
          overlay.querySelectorAll('.search-item').forEach(link => {
            link.addEventListener('click', () => {
              overlay.classList.add('hidden');
              input.value = '';
              document.getElementById('mobile-search-row')?.classList.add('hidden');
            });
          });
        }
      } catch (err) {
        if (generation !== searchGeneration || signal?.aborted) return;
        overlay.innerHTML = '<div class="search-no-results">Arama sırasında bir hata oluştu</div>';
      }
    }, 200);
  }, { signal });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { clearTimeout(timer); searchGeneration++; overlay.classList.add('hidden'); input.blur(); }
  }, { signal });
}
