import { renderIcons } from '../../services/kabuk/icons.js';
import {
  getUserSettings,
  saveUserSettings,
  DEFAULT_USER_SETTINGS,
  normalizeBufferMb,
  normalizePreferredCategory,
  resumeEnabled
} from '../../services/altyapi/storage.js';
import {
  isAppPlatform,
  isDesktopApp,
  isNativeAndroidApp,
  checkForAppUpdates
} from '../../services/platform/platformBridge.js';
import { openTraktModal } from './TraktModal.js';
import { openDataManagerModal } from './DataManagerModal.js';
import {
  openAndroidPermissionsModal,
  getAndroidPermissionState,
  countMissingAndroidPermissions
} from './AndroidPermissionsModal.js';
import { showToast } from '../ui/Toast.js';
import pkg from '../../../package.json';

let activeModal = null;
let keydownHandler = null;
let previousFocus = null;

const SETTINGS_CATEGORIES = [
  { id: 'appearance', label: 'Görünüm & Menü', icon: 'sliders-horizontal' },
  { id: 'playback', label: 'Oynatma & Dil', icon: 'play-circle' },
  { id: 'data', label: 'Veri & Uygulama', icon: 'database' }
];

const NAV_META = {
  home: { label: 'Ana Sayfa', icon: 'home', pinned: true },
  movies: { label: 'Filmler', icon: 'film' },
  series: { label: 'Diziler', icon: 'tv' },
  anime: { label: 'Anime', icon: 'swords' },
  dramas: { label: 'Kısa Diziler', icon: 'zap' },
  discover: { label: 'Keşfet', icon: 'compass' },
  library: { label: 'Listem', icon: 'bookmark' },
  downloads: { label: 'İndirilenler', icon: 'download' },
  kanalim: { label: 'Öneri Merkezi', icon: 'wand-2', optional: true },
  cartoons: { label: 'Çizgi Diziler', icon: 'palette', optional: true },
  documentary: { label: 'Belgesel', icon: 'globe', optional: true }
};

const BADGE_POSITIONS = [
  { value: 'top-left', label: 'Sol Üst' },
  { value: 'top-right', label: 'Sağ Üst' },
  { value: 'bottom-left', label: 'Sol Alt' },
  { value: 'bottom-right', label: 'Sağ Alt' },
  { value: 'off', label: 'Kapalı' }
];

const NAV_LAYOUT_OPTIONS = [
  { value: 'auto', label: 'Otomatik', hint: 'Ekran boyutuna göre' },
  { value: 'rail', label: 'Sol Yan Menü', hint: 'Masaüstü / TV' },
  { value: 'bottom', label: 'Alt Bar', hint: 'Telefon' },
  { value: 'top', label: 'Üst Bar', hint: 'Klasik' }
];

const AUDIO_OPTIONS = [
  { value: 'dubbed', label: 'Türkçe Dublaj' },
  { value: 'subtitled', label: 'Altyazılı (Orijinal)' }
];

const SUB_LANG_OPTIONS = [
  { value: 'tr', label: 'Türkçe' },
  { value: 'en', label: 'İngilizce' },
  { value: 'off', label: 'Kapalı' }
];

const BUFFER_OPTIONS = [
  { value: 128, label: '128 MB', hint: 'Hafif' },
  { value: 300, label: '300 MB', hint: 'Dengeli' },
  { value: 512, label: '512 MB', hint: 'Yüksek' }
];

function ensureSettingsStyles() {
  if (typeof document === 'undefined' || document.getElementById('cp-settings-modal-styles')) return;
  const style = document.createElement('style');
  style.id = 'cp-settings-modal-styles';
  style.textContent = `
    .cp-appearance-dialog.cp-settings-shell {
      width: min(760px, 100%);
      max-height: min(88dvh, 720px);
      background: #0b0d12;
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 22px;
    }
    .cp-settings-layout {
      display: grid;
      grid-template-columns: 206px minmax(0, 1fr);
      flex: 1 1 auto;
      min-height: 0;
      overflow: hidden;
    }
    .cp-settings-sidebar {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 16px 12px;
      border-right: 1px solid rgba(255, 255, 255, 0.07);
      background: rgba(255, 255, 255, 0.015);
    }
    .cp-settings-tab-btn {
      display: flex;
      align-items: center;
      gap: 10px;
      width: 100%;
      padding: 10px 12px;
      border-radius: 11px;
      border: 1px solid transparent;
      background: transparent;
      color: #9aa4b4;
      font-family: inherit;
      font-size: 13px;
      font-weight: 600;
      text-align: left;
      cursor: pointer;
      transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
    }
    .cp-settings-tab-btn svg {
      width: 16px;
      height: 16px;
      flex-shrink: 0;
    }
    .cp-settings-tab-btn:hover {
      background: rgba(255, 255, 255, 0.05);
      color: #eef2f6;
    }
    .cp-settings-tab-btn.active {
      background: rgba(223, 255, 118, 0.1);
      border-color: rgba(223, 255, 118, 0.28);
      color: #dfff76;
    }
    .cp-settings-panel {
      padding: 20px 24px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .cp-settings-toggle-card {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      padding: 13px 15px;
      border-radius: 13px;
      background: #121620;
      border: 1px solid rgba(255, 255, 255, 0.08);
      cursor: pointer;
    }
    .cp-settings-toggle-copy {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .cp-settings-toggle-title {
      font-size: 13.5px;
      font-weight: 650;
      color: #f1f5f9;
    }
    .cp-settings-toggle-sub {
      font-size: 12px;
      color: #8f98a6;
      line-height: 1.4;
    }
    .cp-settings-toggle-card input[type="checkbox"] {
      width: 18px;
      height: 18px;
      accent-color: #dfff76;
      flex-shrink: 0;
      cursor: pointer;
    }
    .cp-settings-action-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .cp-settings-action-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      width: 100%;
      padding: 13px 15px;
      border-radius: 13px;
      border: 1px solid rgba(255, 255, 255, 0.08);
      background: #121620;
      color: #f1f5f9;
      font-family: inherit;
      text-align: left;
      cursor: pointer;
      transition: border-color 140ms ease, background-color 140ms ease;
    }
    .cp-settings-action-row:hover {
      background: #171c28;
      border-color: rgba(223, 255, 118, 0.3);
    }
    .cp-settings-action-left {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }
    .cp-settings-action-icon {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.07);
      display: grid;
      place-items: center;
      color: #dfff76;
      flex-shrink: 0;
    }
    .cp-settings-action-icon svg {
      width: 17px;
      height: 17px;
    }
    .cp-settings-action-title {
      display: block;
      font-size: 13.5px;
      font-weight: 650;
      color: #f8fafc;
    }
    .cp-settings-action-sub {
      display: block;
      font-size: 12px;
      color: #8f98a6;
      margin-top: 2px;
    }
    .cp-settings-action-chevron {
      width: 16px;
      height: 16px;
      color: #7c8798;
      flex-shrink: 0;
    }
    .cp-settings-version-box {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 14px 15px;
      border-radius: 13px;
      background: #10141d;
      border: 1px solid rgba(255, 255, 255, 0.08);
    }
    .cp-settings-version-meta {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .cp-settings-version-meta strong {
      font-size: 13px;
      color: #f1f5f9;
    }
    .cp-settings-version-meta span {
      font-size: 12px;
      color: #8f98a6;
    }
    @media (max-width: 680px) {
      .cp-settings-layout {
        grid-template-columns: 1fr;
        grid-template-rows: auto minmax(0, 1fr);
      }
      .cp-settings-sidebar {
        flex-direction: row;
        overflow-x: auto;
        padding: 10px 14px;
        border-right: 0;
        border-bottom: 1px solid rgba(255, 255, 255, 0.07);
        scrollbar-width: none;
      }
      .cp-settings-sidebar::-webkit-scrollbar {
        display: none;
      }
      .cp-settings-tab-btn {
        width: auto;
        white-space: nowrap;
        padding: 8px 12px;
        border-radius: 999px;
        font-size: 12.5px;
      }
      .cp-settings-panel {
        padding: 16px;
      }
    }
  `;
  document.head.appendChild(style);
}

function getEditableKeys() {
  const base = ['movies', 'series', 'anime', 'dramas', 'discover', 'library', 'kanalim', 'cartoons', 'documentary'];
  if (isAppPlatform()) base.push('downloads');
  return base;
}

function normalizeOrder(savedOrder, editableKeys) {
  const allowed = new Set(editableKeys);
  const ordered = [];
  if (Array.isArray(savedOrder)) {
    for (const key of savedOrder) {
      if (key !== 'home' && allowed.has(key) && !ordered.includes(key)) {
        ordered.push(key);
      }
    }
  }
  for (const key of editableKeys) {
    if (!ordered.includes(key)) ordered.push(key);
  }
  return ordered;
}

function readLocal(key, fallback = null) {
  try {
    const val = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    return val ?? fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key, value) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(key, String(value));
  } catch {}
}

function clearAppCaches() {
  let removed = 0;
  try {
    if (typeof localStorage !== 'undefined') {
      const keys = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k && (k.startsWith('cinepulse_home_fast_') || k.startsWith('cp_browse_snap_v1_'))) {
          keys.push(k);
        }
      }
      for (const k of keys) {
        localStorage.removeItem(k);
        removed += 1;
      }
    }
  } catch {}
  return removed;
}

export function closeAppearanceModal() {
  if (keydownHandler) {
    document.removeEventListener('keydown', keydownHandler);
    keydownHandler = null;
  }
  if (activeModal) {
    activeModal.remove();
    activeModal = null;
  }
  if (previousFocus && typeof previousFocus.focus === 'function') {
    try {
      previousFocus.focus();
    } catch (_) {}
  }
  previousFocus = null;
}

export function openAppearanceModal(initialTab = 'appearance') {
  if (typeof document === 'undefined') return;
  closeAppearanceModal();
  ensureSettingsStyles();

  const settings = getUserSettings();
  const editableKeys = getEditableKeys();
  const validTab = SETTINGS_CATEGORIES.some((c) => c.id === initialTab) ? initialTab : 'appearance';

  const rawBuffer = normalizeBufferMb(readLocal('cp_buffer_size_mb', null), 300);
  const nearestBuffer = BUFFER_OPTIONS.reduce(
    (best, opt) => (Math.abs(opt.value - rawBuffer) < Math.abs(best - rawBuffer) ? opt.value : best),
    300
  );

  const savedOrderSet = new Set(Array.isArray(settings.navMenuOrder) ? settings.navMenuOrder : []);
  const initialHidden = new Set(Array.isArray(settings.navMenuHidden) ? settings.navMenuHidden.filter((k) => k !== 'home') : []);
  for (const key of ['kanalim', 'cartoons', 'documentary']) {
    if (!savedOrderSet.has(key)) initialHidden.add(key);
  }

  const state = {
    activeTab: validTab,
    order: normalizeOrder(settings.navMenuOrder, editableKeys),
    hidden: initialHidden,
    navLayout: ['auto', 'rail', 'bottom', 'top'].includes(settings.navLayout) ? settings.navLayout : 'auto',
    posterBadgePos: settings.posterBadgePos || 'top-right',
    showPosterRating: settings.showPosterRating !== false,
    showPosterType: Boolean(settings.showPosterType),
    cardLayout: settings.cardLayout === 'landscape' ? 'landscape' : 'portrait',
    preferredCategory: normalizePreferredCategory(readLocal('cp_preferred_category', 'dubbed')),
    autoplayNext: settings.autoplayNext !== false,
    resumePlayback: resumeEnabled(readLocal('cp_resume_playback', null)),
    defaultSubLang: ['tr', 'en', 'off'].includes(readLocal('cp_default_sub_lang', 'tr'))
      ? readLocal('cp_default_sub_lang', 'tr')
      : 'tr',
    bufferSizeMb: nearestBuffer
  };

  previousFocus = document.activeElement;
  const root = document.createElement('div');
  root.id = 'appearance-modal-root';
  root.className = 'cp-appearance-backdrop';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'cp-appearance-title');

  function renderMenuRows() {
    const homeRow = `
      <div class="cp-menu-edit-row is-pinned">
        <div class="cp-menu-edit-info">
          <i data-lucide="${NAV_META.home.icon}" aria-hidden="true"></i>
          <span>${NAV_META.home.label}</span>
          <span class="cp-menu-pin-tag">Sabit</span>
        </div>
        <div class="cp-menu-edit-controls">
          <span class="cp-menu-lock-icon" title="Ana Sayfa her zaman ilk sırada"><i data-lucide="lock" aria-hidden="true"></i></span>
        </div>
      </div>`;

    const dynamicRows = state.order
      .map((key, idx) => {
        const meta = NAV_META[key];
        if (!meta) return '';
        const isHidden = state.hidden.has(key);
        return `
        <div class="cp-menu-edit-row ${isHidden ? 'is-hidden' : ''}" data-menu-key="${key}">
          <div class="cp-menu-edit-info">
            <i data-lucide="${meta.icon}" aria-hidden="true"></i>
            <span>${meta.label}</span>
          </div>
          <div class="cp-menu-edit-controls">
            <button type="button" class="cp-menu-step-btn" data-move="up" data-key="${key}" ${idx === 0 ? 'disabled' : ''} aria-label="${meta.label} yukarı taşı" title="Yukarı taşı">↑</button>
            <button type="button" class="cp-menu-step-btn" data-move="down" data-key="${key}" ${idx === state.order.length - 1 ? 'disabled' : ''} aria-label="${meta.label} aşağı taşı" title="Aşağı taşı">↓</button>
            <button type="button" class="cp-menu-vis-btn ${isHidden ? 'is-off' : 'is-on'}" data-toggle-vis="${key}" aria-pressed="${!isHidden}" title="${isHidden ? 'Menüde göster' : 'Menüden gizle'}">
              <i data-lucide="${isHidden ? 'eye-off' : 'eye'}" aria-hidden="true"></i>
              <span>${isHidden ? 'Gizli' : 'Görünür'}</span>
            </button>
          </div>
        </div>`;
      })
      .join('');

    return homeRow + dynamicRows;
  }

  function renderAppearanceTab() {
    return `
      <section class="cp-appearance-section">
        <h3>Menü Düzenleyici</h3>
        <p class="cp-appearance-hint">Sol ray ve mobil alt çubuk sırasını değiştir, istemediklerini gizle.</p>
        <div class="cp-menu-edit-list" id="cp-menu-edit-list">
          ${renderMenuRows()}
        </div>
      </section>

      <section class="cp-appearance-section">
        <h3>Poster Köşe Rozetleri</h3>
        <p class="cp-appearance-hint">Afiş köşesinde puan ve tür etiketlerinin konumunu belirle.</p>
        <div class="cp-pill-group" role="radiogroup" aria-label="Poster köşe rozeti konumu">
          ${BADGE_POSITIONS.map(
            (pos) => `
            <button type="button" class="cp-choice-pill ${state.posterBadgePos === pos.value ? 'active' : ''}" data-badge-pos="${pos.value}" aria-pressed="${state.posterBadgePos === pos.value}">
              ${pos.label}
            </button>`
          ).join('')}
        </div>
        <div class="cp-check-row">
          <label class="cp-check-label">
            <input type="checkbox" id="chk-poster-rating" ${state.showPosterRating ? 'checked' : ''} />
            <span>Puan Rozeti (★)</span>
          </label>
          <label class="cp-check-label">
            <input type="checkbox" id="chk-poster-type" ${state.showPosterType ? 'checked' : ''} />
            <span>Tür Etiketi</span>
          </label>
        </div>
      </section>

      <section class="cp-appearance-section">
        <h3>Menü Düzeni</h3>
        <p class="cp-appearance-hint">Gezinme çubuğunun ekranındaki yerleşimini seç.</p>
        <div class="cp-pill-group" role="radiogroup" aria-label="Menü düzeni">
          ${NAV_LAYOUT_OPTIONS.map(
            (opt) => `
            <button type="button" class="cp-choice-pill ${state.navLayout === opt.value ? 'active' : ''}" data-nav-layout="${opt.value}" aria-pressed="${state.navLayout === opt.value}" title="${opt.hint}">
              <span>${opt.label}</span>
              <span style="opacity:0.65;font-weight:500;">· ${opt.hint}</span>
            </button>`
          ).join('')}
        </div>
      </section>

      <section class="cp-appearance-section">
        <h3>Kart Görünümü</h3>
        <div class="cp-pill-group" role="radiogroup" aria-label="Kart görünümü">
          <button type="button" class="cp-choice-pill ${state.cardLayout === 'portrait' ? 'active' : ''}" data-card-layout="portrait" aria-pressed="${state.cardLayout === 'portrait'}">
            <i data-lucide="rectangle-vertical" aria-hidden="true"></i><span>Dikey</span>
          </button>
          <button type="button" class="cp-choice-pill ${state.cardLayout === 'landscape' ? 'active' : ''}" data-card-layout="landscape" aria-pressed="${state.cardLayout === 'landscape'}">
            <i data-lucide="rectangle-horizontal" aria-hidden="true"></i><span>Yatay</span>
          </button>
        </div>
      </section>`;
  }

  function renderPlaybackTab() {
    return `
      <section class="cp-appearance-section">
        <h3>Varsayılan Ses Dili</h3>
        <p class="cp-appearance-hint">Video açıldığında öncelikli olarak seçilecek ses kategorisi.</p>
        <div class="cp-pill-group" role="radiogroup" aria-label="Varsayılan ses dili">
          ${AUDIO_OPTIONS.map(
            (opt) => `
            <button type="button" class="cp-choice-pill ${state.preferredCategory === opt.value ? 'active' : ''}" data-audio-cat="${opt.value}" aria-pressed="${state.preferredCategory === opt.value}">
              ${opt.label}
            </button>`
          ).join('')}
        </div>
      </section>

      <section class="cp-appearance-section">
        <h3>Varsayılan Altyazı Dili</h3>
        <p class="cp-appearance-hint">Altyazılı içeriklerde otomatik seçilecek altyazı dili.</p>
        <div class="cp-pill-group" role="radiogroup" aria-label="Varsayılan altyazı dili">
          ${SUB_LANG_OPTIONS.map(
            (opt) => `
            <button type="button" class="cp-choice-pill ${state.defaultSubLang === opt.value ? 'active' : ''}" data-sub-lang="${opt.value}" aria-pressed="${state.defaultSubLang === opt.value}">
              ${opt.label}
            </button>`
          ).join('')}
        </div>
      </section>

      <section class="cp-appearance-section">
        <h3>Oynatma Davranışı</h3>
        <div class="cp-settings-action-list">
          <label class="cp-settings-toggle-card">
            <div class="cp-settings-toggle-copy">
              <span class="cp-settings-toggle-title">Otomatik Sonraki Bölüm</span>
              <span class="cp-settings-toggle-sub">Bölüm bitiminde sıradaki bölümü otomatik başlatır.</span>
            </div>
            <input type="checkbox" id="chk-autoplay-next" ${state.autoplayNext ? 'checked' : ''} />
          </label>
          <label class="cp-settings-toggle-card">
            <div class="cp-settings-toggle-copy">
              <span class="cp-settings-toggle-title">Kaldığın Yerden Devam Et</span>
              <span class="cp-settings-toggle-sub">Yarım bıraktığın film ve dizileri son saniyeden açar.</span>
            </div>
            <input type="checkbox" id="chk-resume-playback" ${state.resumePlayback ? 'checked' : ''} />
          </label>
        </div>
      </section>

      <section class="cp-appearance-section">
        <h3>Tampon Boyutu</h3>
        <p class="cp-appearance-hint">Akış ön yükleme belleği. Bir sonraki oynatmada geçerli olur.</p>
        <div class="cp-pill-group" role="radiogroup" aria-label="Tampon boyutu">
          ${BUFFER_OPTIONS.map(
            (opt) => `
            <button type="button" class="cp-choice-pill ${state.bufferSizeMb === opt.value ? 'active' : ''}" data-buffer-mb="${opt.value}" aria-pressed="${state.bufferSizeMb === opt.value}">
              <span>${opt.label}</span>
              <span style="opacity:0.65;font-weight:500;">· ${opt.hint}</span>
            </button>`
          ).join('')}
        </div>
      </section>`;
  }

  function renderDataTab() {
    const isAndroid = isNativeAndroidApp();
    const isDesktop = isDesktopApp();
    const appPlatformLabel = isAndroid
      ? 'CinePulse Android APK'
      : isDesktop
        ? 'CinePulse Masaüstü'
        : 'CinePulse Web';
    const appVersion = pkg?.version || '1.0.0';
    const hasReleasePage = typeof window !== 'undefined' && typeof window.CinePulseDesktop?.openReleasePage === 'function';
    const electronVer = typeof window !== 'undefined' ? (window.CinePulseDesktop?.versions?.electron || '') : '';
    const permState = isAndroid ? getAndroidPermissionState() : null;
    const missingPerms = isAndroid ? countMissingAndroidPermissions(permState) : 0;

    return `
      <section class="cp-appearance-section">
        <h3>Eşitleme &amp; Yedekleme</h3>
        <p class="cp-appearance-hint">İzleme geçmişini eşitle veya tüm profil verilerini JSON olarak dışa/içe aktar.</p>
        <div class="cp-settings-action-list">
          <button type="button" class="cp-settings-action-row" id="btn-settings-trakt">
            <span class="cp-settings-action-left">
              <span class="cp-settings-action-icon"><i data-lucide="tv" aria-hidden="true"></i></span>
              <span>
                <span class="cp-settings-action-title">Trakt.tv Senkronizasyonu</span>
                <span class="cp-settings-action-sub">İzleme geçmişi ve listeni Trakt hesabınla eşitle.</span>
              </span>
            </span>
            <i data-lucide="chevron-right" class="cp-settings-action-chevron" aria-hidden="true"></i>
          </button>

          <button type="button" class="cp-settings-action-row" id="btn-settings-backup">
            <span class="cp-settings-action-left">
              <span class="cp-settings-action-icon"><i data-lucide="hard-drive-download" aria-hidden="true"></i></span>
              <span>
                <span class="cp-settings-action-title">JSON Yedekleme &amp; Aktarım</span>
                <span class="cp-settings-action-sub">Profilleri, listeleri ve geçmişi yedekle veya geri yükle.</span>
              </span>
            </span>
            <i data-lucide="chevron-right" class="cp-settings-action-chevron" aria-hidden="true"></i>
          </button>

          <button type="button" class="cp-settings-action-row" id="btn-settings-clear-cache">
            <span class="cp-settings-action-left">
              <span class="cp-settings-action-icon"><i data-lucide="trash-2" aria-hidden="true"></i></span>
              <span>
                <span class="cp-settings-action-title">Önbelleği Temizle</span>
                <span class="cp-settings-action-sub">Ana sayfa ve katalog anlık görüntü önbelleğini sıfırla.</span>
              </span>
            </span>
            <i data-lucide="chevron-right" class="cp-settings-action-chevron" aria-hidden="true"></i>
          </button>
        </div>
      </section>

      ${isAndroid ? `
        <section class="cp-appearance-section">
          <h3>Android Cihaz &amp; İzinler</h3>
          <p class="cp-appearance-hint">Bildirim ve uygulama içi APK güncelleme izinlerini yönet.</p>
          <div class="cp-settings-action-list">
            <button type="button" class="cp-settings-action-row" id="btn-settings-android-perms">
              <span class="cp-settings-action-left">
                <span class="cp-settings-action-icon"><i data-lucide="shield-check" aria-hidden="true"></i></span>
                <span>
                  <span class="cp-settings-action-title">Android Sistem İzinleri</span>
                  <span class="cp-settings-action-sub">${missingPerms === 0 ? 'Bildirim ve uygulama içi APK kurulum izinleri aktif.' : `${missingPerms} izin onay bekliyor — dokunarak yönetin.`}</span>
                </span>
              </span>
              <i data-lucide="chevron-right" class="cp-settings-action-chevron" aria-hidden="true"></i>
            </button>
          </div>
        </section>
      ` : ''}

      ${isDesktop ? `
        <section class="cp-appearance-section">
          <h3>Masaüstü Araçları</h3>
          <p class="cp-appearance-hint">Bilgisayarındaki çevrimdışı indirme klasörü ve yerel medya ağ geçidi yönetimi.</p>
          <div class="cp-settings-action-list">
            <button type="button" class="cp-settings-action-row" id="btn-settings-open-offline-dir">
              <span class="cp-settings-action-left">
                <span class="cp-settings-action-icon"><i data-lucide="folder-open" aria-hidden="true"></i></span>
                <span>
                  <span class="cp-settings-action-title">Çevrimdışı Klasörünü Aç</span>
                  <span class="cp-settings-action-sub">Diskteki çevrimdışı indirilen bölüm ve afiş dizinini aç.</span>
                </span>
              </span>
              <i data-lucide="chevron-right" class="cp-settings-action-chevron" aria-hidden="true"></i>
            </button>

            <button type="button" class="cp-settings-action-row" id="btn-settings-restart-sidecar">
              <span class="cp-settings-action-left">
                <span class="cp-settings-action-icon"><i data-lucide="cpu" aria-hidden="true"></i></span>
                <span>
                  <span class="cp-settings-action-title">Yerel Medya Ağ Geçidini Yenile</span>
                  <span class="cp-settings-action-sub">Akış ve proxy sunucusunu kesinti yaşarsanız yeniden başlatır.</span>
                </span>
              </span>
              <i data-lucide="chevron-right" class="cp-settings-action-chevron" aria-hidden="true"></i>
            </button>
          </div>
        </section>
      ` : ''}

      <section class="cp-appearance-section">
        <h3>Uygulama &amp; Sürüm</h3>
        <div class="cp-settings-version-box">
          <div class="cp-settings-version-meta">
            <strong>${appPlatformLabel}</strong>
            <span>Sürüm v${appVersion}${isAndroid && permState?.sdkInt ? ` · Android API ${permState.sdkInt}` : ''}${isDesktop && electronVer ? ` · Electron ${electronVer}` : ''}</span>
          </div>
          <div class="cp-appearance-footer-right">
            ${hasReleasePage ? `
              <button type="button" class="cp-appearance-btn-ghost" id="btn-settings-release-page">
                <i data-lucide="external-link" aria-hidden="true"></i><span>Sürüm Sayfası</span>
              </button>
            ` : ''}
            <button type="button" class="cp-appearance-btn-ghost" id="btn-settings-check-update">
              <i data-lucide="refresh-cw" aria-hidden="true"></i><span>Sürüm &amp; Güncelleme</span>
            </button>
          </div>
        </div>
      </section>`;
  }

  function render() {
    const activePanelHtml =
      state.activeTab === 'playback'
        ? renderPlaybackTab()
        : state.activeTab === 'data'
          ? renderDataTab()
          : renderAppearanceTab();

    root.innerHTML = `
      <div class="cp-appearance-dialog cp-settings-shell">
        <div class="cp-appearance-header">
          <div class="cp-appearance-heading">
            <span class="cp-appearance-icon"><i data-lucide="settings-2" aria-hidden="true"></i></span>
            <div>
              <h2 id="cp-appearance-title">Ayarlar</h2>
              <p>Görünüm, oynatma tercihleri ve uygulama verilerini yönet.</p>
            </div>
          </div>
          <button type="button" class="cp-appearance-close" id="btn-close-appearance" aria-label="Kapat">
            <i data-lucide="x" aria-hidden="true"></i>
          </button>
        </div>

        <div class="cp-settings-layout">
          <nav class="cp-settings-sidebar" aria-label="Ayar kategorileri">
            ${SETTINGS_CATEGORIES.map(
              (cat) => `
              <button type="button" class="cp-settings-tab-btn ${state.activeTab === cat.id ? 'active' : ''}" data-settings-tab="${cat.id}" aria-current="${state.activeTab === cat.id ? 'page' : 'false'}">
                <i data-lucide="${cat.icon}" aria-hidden="true"></i>
                <span>${cat.label}</span>
              </button>`
            ).join('')}
          </nav>

          <div class="cp-settings-panel">
            ${activePanelHtml}
          </div>
        </div>

        <div class="cp-appearance-footer">
          <button type="button" class="cp-appearance-btn-ghost" id="btn-appearance-reset">
            <i data-lucide="rotate-ccw" aria-hidden="true"></i><span>Varsayılan</span>
          </button>
          <div class="cp-appearance-footer-right">
            <button type="button" class="cp-appearance-btn-ghost" id="btn-appearance-cancel">Vazgeç</button>
            <button type="button" class="cp-appearance-btn-primary" id="btn-appearance-save">
              <i data-lucide="check" aria-hidden="true"></i><span>Kaydet</span>
            </button>
          </div>
        </div>
      </div>`;

    renderIcons(root);
    bindEvents();
  }

  function bindEvents() {
    root.querySelector('#btn-close-appearance')?.addEventListener('click', closeAppearanceModal);
    root.querySelector('#btn-appearance-cancel')?.addEventListener('click', closeAppearanceModal);

    root.querySelectorAll('[data-settings-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.getAttribute('data-settings-tab');
        if (nextTab && nextTab !== state.activeTab) {
          state.activeTab = nextTab;
          render();
        }
      });
    });

    // Appearance tab events
    root.querySelectorAll('[data-move]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-key');
        const dir = btn.getAttribute('data-move');
        const idx = state.order.indexOf(key);
        if (idx < 0) return;
        const nextIdx = dir === 'up' ? idx - 1 : idx + 1;
        if (nextIdx < 0 || nextIdx >= state.order.length) return;
        [state.order[idx], state.order[nextIdx]] = [state.order[nextIdx], state.order[idx]];
        render();
      });
    });

    root.querySelectorAll('[data-toggle-vis]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-toggle-vis');
        if (state.hidden.has(key)) state.hidden.delete(key);
        else state.hidden.add(key);
        render();
      });
    });

    root.querySelectorAll('[data-badge-pos]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.posterBadgePos = btn.getAttribute('data-badge-pos') || 'top-right';
        render();
      });
    });

    root.querySelector('#chk-poster-rating')?.addEventListener('change', (e) => {
      state.showPosterRating = Boolean(e.target.checked);
    });
    root.querySelector('#chk-poster-type')?.addEventListener('change', (e) => {
      state.showPosterType = Boolean(e.target.checked);
    });

    root.querySelectorAll('[data-card-layout]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.cardLayout = btn.getAttribute('data-card-layout') === 'landscape' ? 'landscape' : 'portrait';
        render();
      });
    });

    root.querySelectorAll('[data-nav-layout]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-nav-layout');
        if (['auto', 'rail', 'bottom', 'top'].includes(val)) {
          state.navLayout = val;
          render();
        }
      });
    });

    // Playback tab events
    root.querySelectorAll('[data-audio-cat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.preferredCategory = normalizePreferredCategory(btn.getAttribute('data-audio-cat'));
        render();
      });
    });

    root.querySelectorAll('[data-sub-lang]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const lang = btn.getAttribute('data-sub-lang');
        if (['tr', 'en', 'off'].includes(lang)) {
          state.defaultSubLang = lang;
          render();
        }
      });
    });

    root.querySelector('#chk-autoplay-next')?.addEventListener('change', (e) => {
      state.autoplayNext = Boolean(e.target.checked);
    });

    root.querySelector('#chk-resume-playback')?.addEventListener('change', (e) => {
      state.resumePlayback = Boolean(e.target.checked);
    });

    root.querySelectorAll('[data-buffer-mb]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.bufferSizeMb = normalizeBufferMb(btn.getAttribute('data-buffer-mb'), 300);
        render();
      });
    });

    // Data & App tab events
    root.querySelector('#btn-settings-trakt')?.addEventListener('click', () => {
      closeAppearanceModal();
      openTraktModal();
    });

    root.querySelector('#btn-settings-backup')?.addEventListener('click', () => {
      closeAppearanceModal();
      openDataManagerModal();
    });

    root.querySelector('#btn-settings-clear-cache')?.addEventListener('click', () => {
      const count = clearAppCaches();
      showToast(
        count > 0 ? `Önbellek temizlendi (${count} kayıt silindi).` : 'Önbellek zaten temiz.',
        'info'
      );
    });

    root.querySelector('#btn-settings-check-update')?.addEventListener('click', () => {
      checkForAppUpdates({ manual: true });
    });

    root.querySelector('#btn-settings-android-perms')?.addEventListener('click', () => {
      closeAppearanceModal();
      openAndroidPermissionsModal({ force: true });
    });

    root.querySelector('#btn-settings-open-offline-dir')?.addEventListener('click', async () => {
      const res = await window.CinePulseDesktop?.openOfflineFolder?.();
      if (res && !res.ok) showToast(res.error || 'Klasör açılamadı.', 'error');
    });

    root.querySelector('#btn-settings-restart-sidecar')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      showToast('Yerel medya ağ geçidi yenileniyor...', 'info');
      try {
        const res = await window.CinePulseDesktop?.restartSidecar?.();
        showToast(res?.ok ? 'Yerel medya ağ geçidi yeniden başlatıldı.' : 'Yeniden başlatılamadı.', res?.ok ? 'success' : 'error');
      } finally {
        btn.disabled = false;
      }
    });

    root.querySelector('#btn-settings-release-page')?.addEventListener('click', () => {
      try {
        window.CinePulseDesktop?.openReleasePage?.();
      } catch (_) {}
    });

    // Footer Reset & Save
    root.querySelector('#btn-appearance-reset')?.addEventListener('click', () => {
      state.order = normalizeOrder(DEFAULT_USER_SETTINGS.navMenuOrder, editableKeys);
      state.hidden = new Set();
      state.navLayout = DEFAULT_USER_SETTINGS.navLayout || 'auto';
      state.posterBadgePos = DEFAULT_USER_SETTINGS.posterBadgePos;
      state.showPosterRating = DEFAULT_USER_SETTINGS.showPosterRating;
      state.showPosterType = DEFAULT_USER_SETTINGS.showPosterType;
      state.cardLayout = DEFAULT_USER_SETTINGS.cardLayout;
      state.preferredCategory = 'dubbed';
      state.autoplayNext = DEFAULT_USER_SETTINGS.autoplayNext;
      state.resumePlayback = true;
      state.defaultSubLang = 'tr';
      state.bufferSizeMb = 300;
      render();
    });

    root.querySelector('#btn-appearance-save')?.addEventListener('click', () => {
      const fullOrder = ['home', ...state.order];
      if (!isAppPlatform() && !fullOrder.includes('downloads')) {
        fullOrder.push('downloads');
      }
      document.documentElement.classList.toggle('cards-landscape', state.cardLayout === 'landscape');
      document.documentElement.dataset.navLayout = state.navLayout;
      writeLocal('cp_preferred_category', state.preferredCategory);
      writeLocal('cp_resume_playback', state.resumePlayback ? 'true' : 'false');
      writeLocal('cp_default_sub_lang', state.defaultSubLang);
      writeLocal('cp_buffer_size_mb', String(state.bufferSizeMb));

      saveUserSettings({
        navMenuOrder: fullOrder,
        navMenuHidden: Array.from(state.hidden),
        navLayout: state.navLayout,
        posterBadgePos: state.posterBadgePos,
        showPosterRating: state.showPosterRating,
        showPosterType: state.showPosterType,
        cardLayout: state.cardLayout,
        autoplayNext: state.autoplayNext
      });
      showToast('Ayarlar kaydedildi.', 'info');
      closeAppearanceModal();
    });
  }

  root.addEventListener('click', (e) => {
    if (e.target === root) closeAppearanceModal();
  });

  keydownHandler = (e) => {
    if (e.key === 'Escape') closeAppearanceModal();
  };
  document.addEventListener('keydown', keydownHandler);

  document.body.appendChild(root);
  activeModal = root;
  render();
}

export const openSettingsModal = openAppearanceModal;
