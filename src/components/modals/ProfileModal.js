import { renderSiteLogo, getProfileAccent } from '../ui/BrandLogo.js';
import { renderIcons } from '../../services/kabuk/icons.js';
import { showAppConfirm } from '../ui/AppDialog.js';
import { searchMulti } from '../../services/icerik/tmdbApi.js';
/* ==========================================================================
   CinePulse Studio - "Kim İzliyor?" Çoklu Profil Yönetimi Modal
   Reeltu-style clean profile switcher, photo/cult character avatars,
   kids mode + age tier, and PIN lock.
   ========================================================================== */

import {
  getProfiles,
  getActiveProfile,
  setActiveProfile,
  addProfile,
  deleteProfile,
  saveProfiles,
  setProfileYasKademesi,
  getProfileYasKademesi,
  pinBelirle,
  pinKaldir,
  profilAc
} from '../../services/altyapi/storage.js';
import {
  pinGecerliMi,
  pinNormalize,
  pinAktifMi,
  pinKilitDurumu,
  PIN_HATA_ESIGI,
  PIN_KILIT_MS,
  YAS_KADEMELERI
} from '../../services/altyapi/profil-pin.js';
import { showToast } from '../ui/Toast.js';
import { openAppearanceModal } from './AppearanceModal.js';

let activeProfileModal = null;
let profileEvents;
let previousProfileFocus;
// PIN deneme sayacı bellekte tutulur (localStorage'a YAZMAZ).
let pinHataSayisi = 0;
let pinKilitBitis = 0;
let pinSayacTimer = null;

const AVATAR_CHOICES = ['smile', 'user', 'clapperboard', 'film', 'sparkles', 'tv'];
const COLOR_CHOICES = ['#dfff76', '#38bdf8', '#ec4899', '#10b981', '#a855f7', '#ef4444'];

const CULT_AVATAR_CATALOG = {
  film_dizi: [
    { title: 'Breaking Bad', query: 'Breaking Bad' },
    { title: 'Peaky Blinders', query: 'Peaky Blinders' },
    { title: 'Wednesday', query: 'Wednesday' },
    { title: 'Stranger Things', query: 'Stranger Things' },
    { title: 'Game of Thrones', query: 'Game of Thrones' },
    { title: 'The Dark Knight', query: 'The Dark Knight' },
    { title: 'Interstellar', query: 'Interstellar' },
    { title: 'Inception', query: 'Inception' },
    { title: 'Fight Club', query: 'Fight Club' },
    { title: 'Deadpool', query: 'Deadpool' },
    { title: 'The Last of Us', query: 'The Last of Us' },
    { title: 'Dexter', query: 'Dexter' }
  ],
  anime: [
    { title: 'Attack on Titan', query: 'Attack on Titan' },
    { title: 'Naruto Shippuden', query: 'Naruto Shippuden' },
    { title: 'One Piece', query: 'One Piece' },
    { title: 'Demon Slayer', query: 'Demon Slayer Kimetsu no Yaiba' },
    { title: 'Jujutsu Kaisen', query: 'Jujutsu Kaisen' },
    { title: 'Death Note', query: 'Death Note' },
    { title: 'Dragon Ball Z', query: 'Dragon Ball Z' },
    { title: 'Cyberpunk: Edgerunners', query: 'Cyberpunk: Edgerunners' }
  ],
  cizgi_dizi: [
    { title: 'Arcane', query: 'Arcane' },
    { title: 'Rick and Morty', query: 'Rick and Morty' },
    { title: 'Spider-Verse', query: 'Spider-Man: Across the Spider-Verse' },
    { title: 'Avatar', query: 'Avatar: The Last Airbender' },
    { title: 'Sürekli Dizi', query: 'Regular Show' },
    { title: 'Adventure Time', query: 'Adventure Time' },
    { title: 'Gravity Falls', query: 'Gravity Falls' },
    { title: 'SpongeBob', query: 'SpongeBob SquarePants' }
  ]
};

const CULT_CACHE_KEY = 'cp_cult_avatars_v2';
const CULT_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
let cultMemoryCache = null;

const escapeProfileText = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));

export function isValidAvatarImageUrl(url) {
  return typeof url === 'string' && (url.startsWith('data:image/') || url.startsWith('https://image.tmdb.org/'));
}

async function fetchMediaArtworkAvatar(entry, category) {
  try {
    const results = await searchMulti(entry.query);
    const match = (Array.isArray(results) ? results : []).find(
      (item) => (item?.media_type === 'movie' || item?.media_type === 'tv') && (item.poster_path || item.backdrop_path)
    );
    if (!match) return null;
    const path = match.poster_path || match.backdrop_path;
    const imageUrl = `https://image.tmdb.org/t/p/w342${path}`;
    if (!isValidAvatarImageUrl(imageUrl)) return null;
    return {
      title: entry.title,
      subtitle: match.media_type === 'tv' ? 'Dizi' : 'Film',
      category,
      imageUrl
    };
  } catch {
    return null;
  }
}

async function loadCultCharacterAvatars() {
  if (Array.isArray(cultMemoryCache) && cultMemoryCache.length) return cultMemoryCache;

  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CULT_CACHE_KEY) : null;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.items) && parsed.items.length && Date.now() - (parsed.ts || 0) < CULT_CACHE_TTL_MS) {
        cultMemoryCache = parsed.items;
        return cultMemoryCache;
      }
    }
  } catch {}

  const tasks = [
    ...CULT_AVATAR_CATALOG.film_dizi.map((e) => fetchMediaArtworkAvatar(e, 'film_dizi')),
    ...CULT_AVATAR_CATALOG.anime.map((e) => fetchMediaArtworkAvatar(e, 'anime')),
    ...CULT_AVATAR_CATALOG.cizgi_dizi.map((e) => fetchMediaArtworkAvatar(e, 'cizgi_dizi'))
  ];
  const resolved = await Promise.all(tasks);
  const valid = resolved.filter((item) => item && isValidAvatarImageUrl(item.imageUrl));

  if (valid.length) {
    cultMemoryCache = valid;
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(CULT_CACHE_KEY, JSON.stringify({ ts: Date.now(), items: valid }));
      }
    } catch {}
  }
  return valid;
}

async function searchAvatarsOnTmdb(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const media = await searchMulti(q);
  const out = [];
  const seen = new Set();

  for (const m of (Array.isArray(media) ? media : []).slice(0, 16)) {
    if (!m || (m.media_type !== 'movie' && m.media_type !== 'tv')) continue;
    const path = m.poster_path || m.backdrop_path;
    if (!path) continue;
    const imageUrl = `https://image.tmdb.org/t/p/w342${path}`;
    if (isValidAvatarImageUrl(imageUrl) && !seen.has(imageUrl)) {
      seen.add(imageUrl);
      out.push({
        title: m.title || m.name || q,
        subtitle: m.media_type === 'tv' ? 'Dizi' : 'Film',
        imageUrl
      });
    }
  }
  return out;
}

function cropAndResizeImageFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Dosya okunamadı.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Geçersiz görsel dosyası.'));
      img.onload = () => {
        const size = 160;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas başlatılamadı.'));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function renderAvatarPickerSection({ avatarImage, avatarIcon, color }) {
  const hasPhoto = isValidAvatarImageUrl(avatarImage);
  const accent = getProfileAccent(color);
  return `
    <div class="cp-avatar-picker-block">
      <div class="cp-avatar-preview-bar">
        <div class="cp-avatar-preview-tile" id="cp-avatar-preview-tile" style="--profile-accent: ${accent};">
          ${hasPhoto
            ? `<img src="${escapeProfileText(avatarImage)}" alt="Profil fotoğrafı" class="cp-avatar-photo-img" />`
            : `<i data-lucide="${escapeProfileText(avatarIcon || 'user')}" aria-hidden="true"></i>`}
        </div>
        <div class="cp-avatar-preview-meta">
          <strong>Profil Görseli</strong>
          <span>${hasPhoto ? 'Özel fotoğraf veya karakter seçili' : 'Varsayılan simge kullanılıyor'}</span>
          ${hasPhoto ? `
            <button type="button" class="cp-avatar-clear-btn" id="btn-clear-avatar-photo">
              <i data-lucide="x" aria-hidden="true"></i><span>Fotoğrafı Kaldır</span>
            </button>
          ` : ''}
        </div>
      </div>

      <div class="cp-avatar-tabs" role="tablist" aria-label="Avatar kaynağı">
        <button type="button" class="cp-avatar-tab-btn active" data-avatar-tab="cult" role="tab" aria-selected="true">Kült Avatarlar</button>
        <button type="button" class="cp-avatar-tab-btn" data-avatar-tab="search" role="tab" aria-selected="false">Ara (TMDB)</button>
        <button type="button" class="cp-avatar-tab-btn" data-avatar-tab="upload" role="tab" aria-selected="false">Kendi Fotoğrafım</button>
      </div>

      <div class="cp-avatar-tab-panel" id="cp-avatar-panel-cult">
        <div class="cp-avatar-filter-chips" role="group" aria-label="Kategori filtresi">
          <button type="button" class="cp-avatar-chip active" data-cult-cat="all">Tümü</button>
          <button type="button" class="cp-avatar-chip" data-cult-cat="film_dizi">Kült Film &amp; Dizi</button>
          <button type="button" class="cp-avatar-chip" data-cult-cat="anime">Anime</button>
          <button type="button" class="cp-avatar-chip" data-cult-cat="cizgi_dizi">Çizgi Dizi</button>
        </div>
        <div class="cp-avatar-gallery-grid" id="cp-cult-gallery-grid">
          <div class="cp-avatar-loading">Avatarlar yükleniyor...</div>
        </div>
      </div>

      <div class="cp-avatar-tab-panel hidden" id="cp-avatar-panel-search">
        <div class="cp-avatar-search-row">
          <input type="search" id="cp-avatar-tmdb-search" placeholder="Film, dizi, anime veya çizgi dizi ara…" autocomplete="off" />
          <button type="button" class="cp-profile-mini-btn" id="btn-avatar-tmdb-go">Ara</button>
        </div>
        <div class="cp-avatar-gallery-grid" id="cp-search-gallery-grid">
          <div class="cp-avatar-loading">Aramak için bir yapım adı yazın.</div>
        </div>
      </div>

      <div class="cp-avatar-tab-panel hidden" id="cp-avatar-panel-upload">
        <label class="cp-avatar-upload-dropzone" for="cp-avatar-file-input">
          <i data-lucide="image-plus" aria-hidden="true"></i>
          <span>Cihazdan Fotoğraf Seç</span>
          <small>Otomatik olarak 160×160 kare kırpılır (JPEG)</small>
          <input type="file" id="cp-avatar-file-input" accept="image/*" hidden />
        </label>
      </div>

      <div class="cp-avatar-fallback-icons">
        <span class="cp-avatar-fallback-label">Veya simge seç:</span>
        <div class="cp-avatar-icon-row">
          ${AVATAR_CHOICES.map((av) => `
            <button type="button" class="cp-profile-mini-btn ${!hasPhoto && avatarIcon === av ? 'is-active' : ''}" data-pick-icon="${av}" aria-label="Simge ${av}">
              <i data-lucide="${av}" aria-hidden="true"></i>
            </button>
          `).join('')}
        </div>
      </div>
    </div>
  `;
}

function wireAvatarPicker({ form, initialAvatarImage, initialAvatarIcon, getColor, onChange }) {
  let currentImage = isValidAvatarImageUrl(initialAvatarImage) ? initialAvatarImage : '';
  let currentIcon = initialAvatarIcon || 'user';

  const updatePreview = () => {
    const tile = form.querySelector('#cp-avatar-preview-tile');
    const meta = form.querySelector('.cp-avatar-preview-meta');
    if (tile) {
      tile.style.setProperty('--profile-accent', getProfileAccent(getColor()));
      tile.innerHTML = isValidAvatarImageUrl(currentImage)
        ? `<img src="${escapeProfileText(currentImage)}" alt="Profil fotoğrafı" class="cp-avatar-photo-img" />`
        : `<i data-lucide="${escapeProfileText(currentIcon)}" aria-hidden="true"></i>`;
    }
    if (meta) {
      const hasPhoto = isValidAvatarImageUrl(currentImage);
      meta.innerHTML = `
        <strong>Profil Görseli</strong>
        <span>${hasPhoto ? 'Özel fotoğraf veya karakter seçili' : 'Varsayılan simge kullanılıyor'}</span>
        ${hasPhoto ? `
          <button type="button" class="cp-avatar-clear-btn" id="btn-clear-avatar-photo">
            <i data-lucide="x" aria-hidden="true"></i><span>Fotoğrafı Kaldır</span>
          </button>
        ` : ''}
      `;
      meta.querySelector('#btn-clear-avatar-photo')?.addEventListener('click', () => {
        currentImage = '';
        onChange({ avatarImage: currentImage, avatar: currentIcon });
        updatePreview();
      });
    }
    form.querySelectorAll('[data-pick-icon]').forEach((btn) => {
      const isSelected = !isValidAvatarImageUrl(currentImage) && btn.getAttribute('data-pick-icon') === currentIcon;
      btn.classList.toggle('is-active', isSelected);
    });
    form.querySelectorAll('.cp-avatar-choice-tile').forEach((tileBtn) => {
      tileBtn.classList.toggle('is-selected', tileBtn.getAttribute('data-avatar-url') === currentImage);
    });
    renderIcons(form);
  };

  const renderGalleryInto = (gridEl, items, emptyText) => {
    if (!gridEl) return;
    if (!items.length) {
      gridEl.innerHTML = `<div class="cp-avatar-loading">${escapeProfileText(emptyText)}</div>`;
      return;
    }
    gridEl.innerHTML = items
      .map(
        (item) => `
        <button type="button" class="cp-avatar-choice-tile ${currentImage === item.imageUrl ? 'is-selected' : ''}" data-avatar-url="${escapeProfileText(item.imageUrl)}" title="${escapeProfileText(item.title)} · ${escapeProfileText(item.subtitle || '')}">
          <img src="${escapeProfileText(item.imageUrl)}" alt="${escapeProfileText(item.title)}" loading="lazy" />
          <span class="cp-avatar-choice-caption">${escapeProfileText(item.title)}</span>
        </button>`
      )
      .join('');

    gridEl.querySelectorAll('.cp-avatar-choice-tile').forEach((btn) => {
      btn.addEventListener('click', () => {
        const url = btn.getAttribute('data-avatar-url') || '';
        if (!isValidAvatarImageUrl(url)) return;
        currentImage = url;
        onChange({ avatarImage: currentImage, avatar: currentIcon });
        updatePreview();
      });
    });
  };

  // Tabs
  form.querySelectorAll('[data-avatar-tab]').forEach((tabBtn) => {
    tabBtn.addEventListener('click', () => {
      const target = tabBtn.getAttribute('data-avatar-tab');
      form.querySelectorAll('[data-avatar-tab]').forEach((b) => {
        const active = b === tabBtn;
        b.classList.toggle('active', active);
        b.setAttribute('aria-selected', String(active));
      });
      ['cult', 'search', 'upload'].forEach((name) => {
        form.querySelector(`#cp-avatar-panel-${name}`)?.classList.toggle('hidden', name !== target);
      });
    });
  });

  // Load cult avatars + category filter chips
  const cultGrid = form.querySelector('#cp-cult-gallery-grid');
  let allCultItems = [];
  let activeCultCat = 'all';

  const renderCultFiltered = () => {
    if (!cultGrid || !cultGrid.isConnected) return;
    const filtered = activeCultCat === 'all'
      ? allCultItems
      : allCultItems.filter((item) => item.category === activeCultCat);
    renderGalleryInto(cultGrid, filtered, 'Bu kategoride görsel yüklenemedi.');
  };

  form.querySelectorAll('[data-cult-cat]').forEach((chip) => {
    chip.addEventListener('click', () => {
      activeCultCat = chip.getAttribute('data-cult-cat') || 'all';
      form.querySelectorAll('[data-cult-cat]').forEach((c) => c.classList.toggle('active', c === chip));
      renderCultFiltered();
    });
  });

  loadCultCharacterAvatars().then((items) => {
    allCultItems = items;
    renderCultFiltered();
  });

  // TMDB Search
  const searchInput = form.querySelector('#cp-avatar-tmdb-search');
  const searchBtn = form.querySelector('#btn-avatar-tmdb-go');
  const searchGrid = form.querySelector('#cp-search-gallery-grid');
  const runSearch = async () => {
    const q = searchInput?.value?.trim();
    if (!q || !searchGrid) return;
    searchGrid.innerHTML = `<div class="cp-avatar-loading">TMDB'de aranıyor...</div>`;
    const results = await searchAvatarsOnTmdb(q);
    if (searchGrid.isConnected) {
      renderGalleryInto(searchGrid, results, 'Sonuç bulunamadı.');
    }
  };
  searchBtn?.addEventListener('click', runSearch);
  searchInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runSearch();
    }
  });

  // File upload
  const fileInput = form.querySelector('#cp-avatar-file-input');
  fileInput?.addEventListener('change', async (e) => {
    const file = e.target?.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await cropAndResizeImageFile(file);
      currentImage = dataUrl;
      onChange({ avatarImage: currentImage, avatar: currentIcon });
      updatePreview();
      showToast('Fotoğraf kırpıldı ve hazırlandı.', 'info');
    } catch (err) {
      showToast(err?.message || 'Fotoğraf yüklenemedi.', 'error');
    }
  });

  // Fallback icon picker
  form.querySelectorAll('[data-pick-icon]').forEach((btn) => {
    btn.addEventListener('click', () => {
      currentIcon = btn.getAttribute('data-pick-icon') || 'user';
      currentImage = '';
      onChange({ avatarImage: '', avatar: currentIcon });
      updatePreview();
    });
  });

  // Initial clear button
  form.querySelector('#btn-clear-avatar-photo')?.addEventListener('click', () => {
    currentImage = '';
    onChange({ avatarImage: '', avatar: currentIcon });
    updatePreview();
  });

  return { updatePreview };
}

export function openProfileModal() {
  closeProfileModal();
  previousProfileFocus = document.activeElement;
  profileEvents = new AbortController();

  const modalContainer = document.createElement('div');
  modalContainer.id = 'profile-modal-root';
  modalContainer.className = 'profile-backdrop';
  modalContainer.setAttribute('role', 'dialog');
  modalContainer.setAttribute('aria-modal', 'true');
  modalContainer.setAttribute('aria-labelledby', 'cp-profile-heading');
  document.body.appendChild(modalContainer);
  activeProfileModal = modalContainer;

  let isManaging = false;

  const renderModalContent = (viewState = 'select', ctx = {}) => {
    const profiles = getProfiles();
    const active = getActiveProfile();

    if (viewState === 'select') {
      modalContainer.innerHTML = `
        <div class="profile-dialog netflix-profile-dialog">
          <button type="button" class="profile-close-btn" id="btn-close-profile-modal" title="Kapat" aria-label="Kapat">
            <i data-lucide="x" aria-hidden="true"></i>
          </button>

          <div class="profile-brand-header">
            ${renderSiteLogo()}
            <span class="brand-name">Cine<span class="brand-highlight">Pulse</span></span>
          </div>

          <div class="profile-top-title">
            <span class="cp-eyebrow">SANA AİT BİR SİNEMA DENEYİMİ</span>
            <h2 class="profile-main-heading" id="cp-profile-heading">Kim izliyor?</h2>
            <p>Profilini seç, kaldığın yerden devam et.</p>
          </div>

          <div class="profile-cards-grid netflix-cards-grid">
            ${profiles.map((p) => {
              const isAct = p.id === active.id;
              const canDelete = p.id !== 'prof_1';
              const pColor = getProfileAccent(p.color);
              const hasPhoto = isValidAvatarImageUrl(p.avatarImage);
              return `
                <div class="profile-card-wrapper">
                  <button type="button" aria-label="${escapeProfileText(p.name)} profilini ${isManaging ? 'düzenle' : 'seç'}" aria-pressed="${isAct}" class="profile-card netflix-card ${isAct ? 'is-active' : ''} ${isManaging ? 'is-managing-mode' : ''}" data-profile-id="${p.id}">
                    <div class="profile-avatar-wrap netflix-avatar-square ${p.isKid ? 'is-kid-square' : ''} ${hasPhoto ? 'has-photo' : ''}" style="--profile-accent: ${pColor};">
                      ${hasPhoto
                        ? `<img src="${escapeProfileText(p.avatarImage)}" alt="${escapeProfileText(p.name)}" class="cp-profile-tile-photo" />`
                        : `<i data-lucide="${p.isKid ? 'smile' : (p.avatar || 'smile')}" class="netflix-smile-icon" aria-hidden="true"></i>`
                      }
                      ${p.isKid ? `<div class="netflix-kids-bottom-banner">ÇOCUK</div>` : ''}

                      ${isAct && !isManaging ? `
                        <div class="profile-active-check" title="Aktif Profil">
                          <i data-lucide="check" aria-hidden="true"></i>
                        </div>
                      ` : ''}

                      ${isManaging ? `
                        <div class="netflix-avatar-manage-overlay">
                          <i data-lucide="pencil" aria-hidden="true"></i>
                        </div>
                      ` : ''}
                    </div>
                    <span class="profile-name netflix-profile-name">
                      ${escapeProfileText(p.name)}${p.pinHash && pinAktifMi() ? ' <i data-lucide="lock" class="cp-profile-lock-badge" aria-label="PIN korumalı"></i>' : ''}
                    </span>
                  </button>

                  ${isManaging ? `
                    <div class="profile-manage-row">
                      ${canDelete ? `
                        <button type="button" class="btn-delete-profile netflix-delete-btn" data-delete-id="${p.id}" title="Profili Sil" aria-label="${escapeProfileText(p.name)} profilini sil">
                          <i data-lucide="trash-2" aria-hidden="true"></i>
                        </button>
                      ` : ''}
                      ${pinAktifMi() ? `
                        <div class="profile-manage-pin-actions">
                          <button type="button" class="cp-profile-mini-btn" data-pin-ayar-id="${p.id}" title="Profil PIN'i belirle veya değiştir">
                            <i data-lucide="${p.pinHash ? 'key-round' : 'lock'}" aria-hidden="true"></i>
                            <span>${p.pinHash ? 'PIN Değiştir' : 'PIN Belirle'}</span>
                          </button>
                          ${p.pinHash ? `
                            <button type="button" class="cp-profile-mini-btn is-danger" data-pin-kaldir-id="${p.id}" title="Profil PIN'ini kaldır">
                              <i data-lucide="lock-open" aria-hidden="true"></i>
                              <span>PIN Kaldır</span>
                            </button>
                          ` : ''}
                        </div>
                      ` : ''}
                      ${p.isKid ? `
                        <div class="profile-age-tier-group" role="group" aria-label="Yaş kademesi">
                          ${YAS_KADEMELERI.map((k) => `
                            <button type="button" class="cp-profile-tier-btn ${getProfileYasKademesi(p) === k ? 'is-active' : ''}" data-kademe="${k}" data-kademe-id="${p.id}" title="${k === 'cocuk' ? 'Yalnız kid-safe içerik' : k === 'genclik' ? 'Süzgeç yok (normal mod)' : 'Süzgeç yok'}">
                              ${k === 'cocuk' ? 'Çocuk' : k === 'genclik' ? 'Gençlik' : 'Yetişkin'}
                            </button>
                          `).join('')}
                        </div>
                      ` : ''}
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')}

            <div class="profile-card-wrapper">
              <button type="button" class="profile-card netflix-card profile-card-add" id="btn-show-add-profile" aria-label="Yeni profil ekle">
                <div class="profile-avatar-wrap netflix-avatar-square netflix-avatar-add">
                  <i data-lucide="plus" aria-hidden="true"></i>
                </div>
                <span class="profile-name netflix-profile-name">Profil Ekle</span>
              </button>
            </div>
          </div>

          <div class="netflix-manage-action-bar">
            <button type="button" class="btn-netflix-manage ${isManaging ? 'is-active-done' : ''}" id="btn-toggle-manage-profiles">
              ${isManaging ? 'Tamamlandı' : 'Profilleri Yönet'}
            </button>
          </div>

          <div class="profile-footer-bar cp-profile-clean-footer">
            <button type="button" class="cp-profile-settings-link" id="btn-modal-open-settings" title="Görünüm, oynatma ve uygulama ayarlarını aç">
              <i data-lucide="sliders-horizontal" aria-hidden="true"></i>
              <span>Uygulama Ayarları</span>
            </button>
          </div>
        </div>
      `;
    } else if (viewState === 'add') {
      modalContainer.innerHTML = `
        <div class="profile-dialog profile-dialog-small">
          <button type="button" class="profile-close-btn" id="btn-cancel-add-profile" title="Geri" aria-label="Geri">
            <i data-lucide="arrow-left" aria-hidden="true"></i>
          </button>

          <div class="profile-top-title">
            <span class="cp-eyebrow">YENİ PROFİL</span>
            <h2 id="cp-profile-heading">Yeni profil oluştur</h2>
            <p>Kendi fotoğrafını veya kült bir karakter seçerek profilini oluştur.</p>
          </div>

          <form id="form-add-profile" class="profile-add-form">
            ${renderAvatarPickerSection({ avatarImage: '', avatarIcon: 'user', color: '#dfff76' })}

            <div class="profile-input-group">
              <label for="new-profile-name">Profil adı</label>
              <input type="text" id="new-profile-name" placeholder="Örn: Ayşe, Sinema Odası" required maxlength="20" autofocus />
            </div>

            <div class="profile-kid-toggle-row">
              <div class="kid-toggle-info">
                <span class="kid-toggle-title">Çocuk Profili</span>
                <span class="kid-toggle-sub">Sadece animasyonlar, çocuk dizileri ve güvenli içerikler gösterilir.</span>
              </div>
              <label class="switch-toggle">
                <input type="checkbox" id="new-profile-kid-check" />
                <span class="slider-round"></span>
              </label>
            </div>

            <div class="profile-color-picker-row" id="new-profile-kademe-row" style="display:none;">
              <label>Yaş Kademesi</label>
              <div class="cp-kademe-radio-group">
                <label class="cp-kademe-radio"><input type="radio" name="new-profile-kademe" value="cocuk" checked /> <span>Çocuk (kid-safe)</span></label>
                <label class="cp-kademe-radio"><input type="radio" name="new-profile-kademe" value="genclik" /> <span>Gençlik (süzgeç yok)</span></label>
                <label class="cp-kademe-radio"><input type="radio" name="new-profile-kademe" value="yetiskin" /> <span>Yetişkin</span></label>
              </div>
            </div>

            <div class="profile-color-picker-row">
              <label>Profil Rengi</label>
              <div class="profile-colors-wrap">
                ${COLOR_CHOICES.map((c, i) => `
                  <button type="button" class="color-dot ${i === 0 ? 'active' : ''}" data-color="${c}" style="background: ${c};" aria-label="Renk ${c}"></button>
                `).join('')}
              </div>
            </div>

            <div class="profile-form-actions">
              <button type="button" class="btn-secondary" id="btn-back-to-profiles">İptal</button>
              <button type="submit" class="btn-primary">Kaydet &amp; Oluştur</button>
            </div>
          </form>
        </div>
      `;
    } else if (viewState === 'edit') {
      const prof = profiles.find((x) => x.id === ctx.profileId);
      if (!prof) {
        renderModalContent('select');
        return;
      }
      const currentAvatar = prof.avatar || (prof.isKid ? 'smile' : 'user');
      const currentAvatarImage = isValidAvatarImageUrl(prof.avatarImage) ? prof.avatarImage : '';
      const currentColor = prof.color || '#dfff76';
      const currentKademe = getProfileYasKademesi(prof);

      modalContainer.innerHTML = `
        <div class="profile-dialog profile-dialog-small">
          <button type="button" class="profile-close-btn" id="btn-cancel-edit-profile" title="Geri" aria-label="Geri">
            <i data-lucide="arrow-left" aria-hidden="true"></i>
          </button>

          <div class="profile-top-title">
            <span class="cp-eyebrow">PROFİLİ DÜZENLE</span>
            <h2 id="cp-profile-heading">${escapeProfileText(prof.name)}</h2>
            <p>Profil adını, fotoğrafını, rengini ve çocuk modu ayarlarını güncelleyin.</p>
          </div>

          <form id="form-edit-profile" class="profile-add-form">
            ${renderAvatarPickerSection({
              avatarImage: currentAvatarImage,
              avatarIcon: currentAvatar,
              color: currentColor
            })}

            <div class="profile-input-group">
              <label for="edit-profile-name">Profil adı</label>
              <input type="text" id="edit-profile-name" value="${escapeProfileText(prof.name)}" required maxlength="20" autofocus />
            </div>

            <div class="profile-kid-toggle-row">
              <div class="kid-toggle-info">
                <span class="kid-toggle-title">Çocuk Profili</span>
                <span class="kid-toggle-sub">Sadece animasyonlar, çocuk dizileri ve güvenli içerikler gösterilir.</span>
              </div>
              <label class="switch-toggle">
                <input type="checkbox" id="edit-profile-kid-check" ${prof.isKid ? 'checked' : ''} />
                <span class="slider-round"></span>
              </label>
            </div>

            <div class="profile-color-picker-row" id="edit-profile-kademe-row" style="${prof.isKid ? '' : 'display:none;'}">
              <label>Yaş Kademesi</label>
              <div class="cp-kademe-radio-group">
                <label class="cp-kademe-radio"><input type="radio" name="edit-profile-kademe" value="cocuk" ${currentKademe === 'cocuk' ? 'checked' : ''} /> <span>Çocuk (kid-safe)</span></label>
                <label class="cp-kademe-radio"><input type="radio" name="edit-profile-kademe" value="genclik" ${currentKademe === 'genclik' ? 'checked' : ''} /> <span>Gençlik (süzgeç yok)</span></label>
                <label class="cp-kademe-radio"><input type="radio" name="edit-profile-kademe" value="yetiskin" ${currentKademe === 'yetiskin' ? 'checked' : ''} /> <span>Yetişkin</span></label>
              </div>
            </div>

            <div class="profile-color-picker-row">
              <label>Profil Rengi</label>
              <div class="profile-colors-wrap">
                ${COLOR_CHOICES.map((c) => `
                  <button type="button" class="color-dot ${currentColor === c ? 'active' : ''}" data-color="${c}" style="background: ${c};" aria-label="Renk ${c}"></button>
                `).join('')}
              </div>
            </div>

            <div class="profile-form-actions">
              <button type="button" class="btn-secondary" id="btn-back-edit-profiles">İptal</button>
              <button type="submit" class="btn-primary">Değişiklikleri Kaydet</button>
            </div>
          </form>
        </div>
      `;
    } else if (viewState === 'pin') {
      const { profile, baslik } = ctx;
      modalContainer.innerHTML = `
        <div class="profile-dialog profile-dialog-small">
          <button type="button" class="profile-close-btn" id="btn-pin-geri" title="Geri" aria-label="Geri">
            <i data-lucide="arrow-left" aria-hidden="true"></i>
          </button>

          <div class="profile-top-title">
            <span class="cp-eyebrow">PROFİL KİLİDİ</span>
            <h2 id="cp-profile-heading">${escapeProfileText(baslik || "Profil PIN'i")}</h2>
            <p>"${escapeProfileText(profile?.name || '')}" — bu, bu cihazdaki yerel bir eşiştir; kriptografik koruma değildir.</p>
          </div>

          <form id="form-pin-gir" class="profile-add-form">
            <div class="profile-input-group">
              <label for="pin-gir-input">4-6 hane PIN</label>
              <input type="password" inputmode="numeric" autocomplete="off" maxlength="6" id="pin-gir-input" placeholder="••••" />
            </div>
            <p id="pin-hata-metni" role="alert" class="cp-pin-error-text"></p>
            <div class="profile-form-actions">
              <button type="button" class="btn-secondary" id="btn-pin-vazgec">Vazgeç</button>
              <button type="submit" class="btn-primary" id="btn-pin-gonder">Aç</button>
            </div>
          </form>
        </div>
      `;
    } else if (viewState === 'pin-ayar') {
      const prof = profiles.find((x) => x.id === ctx.profileId);
      if (!prof) {
        renderModalContent('select');
        return;
      }
      modalContainer.innerHTML = `
        <div class="profile-dialog profile-dialog-small">
          <button type="button" class="profile-close-btn" id="btn-pin-geri" title="Geri" aria-label="Geri">
            <i data-lucide="arrow-left" aria-hidden="true"></i>
          </button>

          <div class="profile-top-title">
            <span class="cp-eyebrow">PROFİL GÜVENLİĞİ</span>
            <h2 id="cp-profile-heading">${prof.pinHash ? 'PIN Değiştir' : "Profil PIN'i Belirle"}</h2>
            <p>"${escapeProfileText(prof.name)}" — bu, bu cihazdaki yerel bir eşiştir; kriptografik koruma değildir.</p>
          </div>

          <form id="form-pin-ayar" class="profile-add-form">
            <div class="profile-input-group">
              <label for="pin-ayar-1">Yeni PIN (4-6 hane)</label>
              <input type="password" inputmode="numeric" autocomplete="off" maxlength="6" id="pin-ayar-1" />
            </div>
            <div class="profile-input-group">
              <label for="pin-ayar-2">PIN'i tekrar girin</label>
              <input type="password" inputmode="numeric" autocomplete="off" maxlength="6" id="pin-ayar-2" />
            </div>
            <p id="pin-ayar-hata" role="alert" class="cp-pin-error-text"></p>
            <div class="profile-form-actions">
              <button type="button" class="btn-secondary" id="btn-pin-ayar-vazgec">İptal</button>
              <button type="submit" class="btn-primary">Kaydet</button>
            </div>
          </form>
        </div>
      `;
    }

    renderIcons(modalContainer);
    (
      modalContainer.querySelector('#new-profile-name') ||
      modalContainer.querySelector('#edit-profile-name') ||
      modalContainer.querySelector('#pin-gir-input') ||
      modalContainer.querySelector('#pin-ayar-1') ||
      modalContainer.querySelector('#btn-close-profile-modal')
    )?.focus();

    // --- SELECT VIEW EVENTS ---
    const closeBtn = modalContainer.querySelector('#btn-close-profile-modal');
    if (closeBtn) closeBtn.onclick = () => closeProfileModal();

    const addCardBtn = modalContainer.querySelector('#btn-show-add-profile');
    if (addCardBtn) addCardBtn.onclick = () => renderModalContent('add');

    const toggleManageBtn = modalContainer.querySelector('#btn-toggle-manage-profiles');
    if (toggleManageBtn) {
      toggleManageBtn.onclick = () => {
        isManaging = !isManaging;
        renderModalContent('select');
      };
    }

    const settingsBtn = modalContainer.querySelector('#btn-modal-open-settings');
    if (settingsBtn) {
      settingsBtn.onclick = () => {
        closeProfileModal();
        openAppearanceModal();
      };
    }

    // Delete profile buttons
    modalContainer.querySelectorAll('.btn-delete-profile').forEach((btn) => {
      btn.onclick = async (e) => {
        e.stopPropagation();
        const deleteId = btn.getAttribute('data-delete-id');
        const profileToDelete = getProfiles().find((p) => p.id === deleteId);
        if (!profileToDelete) return;

        const confirmed = await showAppConfirm({
          title: 'Profili Sil',
          message: `"${profileToDelete.name}" profilini ve bu profile ait yerel izleme geçmişini silmek istediğinize emin misiniz?`,
          confirmText: 'Profili Sil',
          cancelText: 'Vazgeç',
          danger: true
        });
        if (!confirmed) return;

        const success = deleteProfile(deleteId);
        if (success) {
          showToast(`"${profileToDelete.name}" profili silindi.`, 'info');
          renderModalContent('select');
        } else {
          showToast('Bu profil silinemez.', 'error');
        }
      };
    });

    // PIN ayar satırı
    modalContainer.querySelectorAll('[data-pin-ayar-id]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        renderModalContent('pin-ayar', { profileId: btn.getAttribute('data-pin-ayar-id') });
      };
    });
    modalContainer.querySelectorAll('[data-pin-kaldir-id]').forEach((btn) => {
      btn.onclick = async (e) => {
        e.stopPropagation();
        const confirmed = await showAppConfirm({
          title: "PIN'i Kaldır",
          message: "Bu profilin PIN kilidini kaldırmak istediğinize emin misiniz?",
          confirmText: 'PIN Kaldır',
          cancelText: 'Vazgeç',
          danger: true
        });
        if (!confirmed) return;
        pinKaldir(btn.getAttribute('data-pin-kaldir-id'));
        showToast("Profil PIN'i kaldırıldı.", 'info');
        renderModalContent('select');
      };
    });

    // Yaş kademesi seçici (çocuk profilleri)
    modalContainer.querySelectorAll('[data-kademe-id]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const ok = setProfileYasKademesi(btn.getAttribute('data-kademe-id'), btn.getAttribute('data-kademe'));
        if (ok) {
          showToast('Yaş kademesi güncellendi.', 'info');
          renderModalContent('select');
        } else {
          showToast('Geçersiz yaş kademesi.', 'error');
        }
      };
    });

    // --- PIN GATE VIEW EVENTS ---
    const pinForm = modalContainer.querySelector('#form-pin-gir');
    if (pinForm) {
      const geriBtn = () => {
        pinHataSayisi = 0;
        pinKilitBitis = 0;
        renderModalContent('select');
      };
      modalContainer.querySelector('#btn-pin-geri').onclick = geriBtn;
      modalContainer.querySelector('#btn-pin-vazgec').onclick = geriBtn;
      const pinInput = modalContainer.querySelector('#pin-gir-input');
      const hataEl = modalContainer.querySelector('#pin-hata-metni');
      const gonderBtn = modalContainer.querySelector('#btn-pin-gonder');

      const kilitSonlandir = () => {
        clearInterval(pinSayacTimer);
        pinSayacTimer = null;
        pinHataSayisi = 0;
        pinKilitBitis = 0;
        pinInput.disabled = false;
        gonderBtn.disabled = false;
        hataEl.textContent = '';
        pinInput.focus();
      };
      const kilitBaslat = () => {
        pinKilitBitis = Date.now() + PIN_KILIT_MS;
        pinInput.disabled = true;
        gonderBtn.disabled = true;
        clearInterval(pinSayacTimer);
        const tik = () => {
          const { kilitli, kalanMs } = pinKilitDurumu(pinHataSayisi, pinKilitBitis - PIN_KILIT_MS, Date.now());
          if (!kilitli) {
            kilitSonlandir();
            return;
          }
          hataEl.textContent = `Çok fazla hatalı deneme. ${Math.ceil(kalanMs / 1000)} saniye sonra tekrar deneyin.`;
        };
        tik();
        pinSayacTimer = setInterval(tik, 500);
      };

      pinForm.onsubmit = async (e) => {
        e.preventDefault();
        if (Date.now() < pinKilitBitis) return;
        const girilen = pinNormalize(pinInput.value);
        if (!pinGecerliMi(girilen)) {
          hataEl.textContent = 'PIN 4-6 hane olmalıdır.';
          return;
        }
        const ok = await profilAc(ctx.profile.id, girilen);
        if (ok) {
          pinHataSayisi = 0;
          pinKilitBitis = 0;
          clearInterval(pinSayacTimer);
          pinSayacTimer = null;
          const devam = ctx.sonraki;
          ctx.sonraki = null;
          devam?.();
          return;
        }
        pinHataSayisi += 1;
        pinInput.value = '';
        showToast('PIN hatalı.', 'error');
        if (pinHataSayisi >= PIN_HATA_ESIGI) kilitBaslat();
        else hataEl.textContent = `Hatalı PIN. ${PIN_HATA_ESIGI - pinHataSayisi} deneme hakkınız kaldı.`;
      };
    }

    // --- PIN AYAR VIEW EVENTS ---
    const pinAyarForm = modalContainer.querySelector('#form-pin-ayar');
    if (pinAyarForm) {
      const geri = () => renderModalContent('select');
      modalContainer.querySelector('#btn-pin-geri').onclick = geri;
      modalContainer.querySelector('#btn-pin-ayar-vazgec').onclick = geri;
      const hataEl = modalContainer.querySelector('#pin-ayar-hata');
      pinAyarForm.onsubmit = async (e) => {
        e.preventDefault();
        const a = pinNormalize(pinAyarForm.querySelector('#pin-ayar-1').value);
        const b = pinNormalize(pinAyarForm.querySelector('#pin-ayar-2').value);
        if (!pinGecerliMi(a)) {
          hataEl.textContent = 'PIN 4-6 hane olmalıdır.';
          return;
        }
        if (a !== b) {
          hataEl.textContent = "PIN'ler eşleşmiyor.";
          return;
        }
        const ok = await pinBelirle(ctx.profileId, a);
        if (!ok) {
          hataEl.textContent = 'PIN kaydedilemedi.';
          return;
        }
        showToast("Profil PIN'i kaydedildi.", 'info');
        renderModalContent('select');
      };
    }

    // Profile Click Handlers
    modalContainer.querySelectorAll('.profile-card[data-profile-id]').forEach((card) => {
      card.onclick = () => {
        const pId = card.getAttribute('data-profile-id');
        if (!pId) return;

        if (isManaging) {
          renderModalContent('edit', { profileId: pId });
          return;
        }

        const p = getProfiles().find((x) => x.id === pId);
        if (!p) return;
        const aktif = getActiveProfile();
        const gec = () => {
          setActiveProfile(pId);
          closeProfileModal();
          triggerProfileSwitchTransition(p);
        };
        const cikisPinli = pinAktifMi() && aktif && aktif.id !== pId && aktif.pinHash;
        const hedefPinli = pinAktifMi() && p.pinHash && p.id !== aktif?.id;
        if (!cikisPinli && !hedefPinli) {
          gec();
          return;
        }
        renderModalContent('pin', {
          profile: cikisPinli ? aktif : p,
          baslik: cikisPinli ? "Profil Değiştirme PIN'i" : "Profil PIN'i",
          sonraki: cikisPinli && hedefPinli
            ? () => renderModalContent('pin', { profile: p, baslik: "Profil PIN'i", sonraki: gec })
            : gec
        });
      };
    });

    // --- EDIT VIEW EVENTS ---
    const cancelEditBtn = modalContainer.querySelector('#btn-cancel-edit-profile');
    if (cancelEditBtn) cancelEditBtn.onclick = () => renderModalContent('select');
    const backEditBtn = modalContainer.querySelector('#btn-back-edit-profiles');
    if (backEditBtn) backEditBtn.onclick = () => renderModalContent('select');

    const editForm = modalContainer.querySelector('#form-edit-profile');
    if (editForm) {
      const targetProf = getProfiles().find((x) => x.id === ctx.profileId);
      let selectedColor = targetProf?.color || '#dfff76';
      let selectedAvatar = targetProf?.avatar || (targetProf?.isKid ? 'smile' : 'user');
      let selectedAvatarImage = isValidAvatarImageUrl(targetProf?.avatarImage) ? targetProf.avatarImage : '';

      const picker = wireAvatarPicker({
        form: editForm,
        initialAvatarImage: selectedAvatarImage,
        initialAvatarIcon: selectedAvatar,
        getColor: () => selectedColor,
        onChange: ({ avatarImage, avatar }) => {
          selectedAvatarImage = avatarImage;
          selectedAvatar = avatar;
        }
      });

      editForm.querySelectorAll('.color-dot').forEach((dot) => {
        dot.onclick = () => {
          editForm.querySelectorAll('.color-dot').forEach((d) => d.classList.remove('active'));
          dot.classList.add('active');
          selectedColor = dot.getAttribute('data-color');
          picker.updatePreview();
        };
      });

      const editKidCheck = editForm.querySelector('#edit-profile-kid-check');
      const editKademeRow = editForm.querySelector('#edit-profile-kademe-row');
      if (editKidCheck && editKademeRow) {
        editKidCheck.onchange = () => {
          editKademeRow.style.display = editKidCheck.checked ? '' : 'none';
        };
      }

      editForm.onsubmit = (e) => {
        e.preventDefault();
        const nameInput = editForm.querySelector('#edit-profile-name');
        const newName = nameInput ? nameInput.value.trim() : '';
        if (!newName) return;

        const all = getProfiles();
        const p = all.find((x) => x.id === ctx.profileId);
        if (!p) {
          renderModalContent('select');
          return;
        }
        p.name = newName;
        p.color = selectedColor;
        p.isKid = Boolean(editKidCheck?.checked);
        p.avatar = p.isKid && !selectedAvatarImage ? 'smile' : selectedAvatar;
        if (isValidAvatarImageUrl(selectedAvatarImage)) {
          p.avatarImage = selectedAvatarImage;
        } else {
          delete p.avatarImage;
        }
        saveProfiles(all);

        if (p.isKid) {
          const kademe = editForm.querySelector('input[name="edit-profile-kademe"]:checked')?.value;
          if (kademe) setProfileYasKademesi(p.id, kademe);
        }

        if (getActiveProfile()?.id === p.id) {
          window.dispatchEvent(new CustomEvent('sineflix_profile_changed', { detail: { profile: p } }));
        }
        showToast('Profil güncellendi.', 'info');
        renderModalContent('select');
      };
    }

    // --- ADD VIEW EVENTS ---
    const cancelAddBtn = modalContainer.querySelector('#btn-cancel-add-profile');
    if (cancelAddBtn) cancelAddBtn.onclick = () => renderModalContent('select');

    const backBtn = modalContainer.querySelector('#btn-back-to-profiles');
    if (backBtn) backBtn.onclick = () => renderModalContent('select');

    const form = modalContainer.querySelector('#form-add-profile');
    if (form) {
      let selectedColor = '#dfff76';
      let selectedAvatar = 'user';
      let selectedAvatarImage = '';

      const picker = wireAvatarPicker({
        form,
        initialAvatarImage: selectedAvatarImage,
        initialAvatarIcon: selectedAvatar,
        getColor: () => selectedColor,
        onChange: ({ avatarImage, avatar }) => {
          selectedAvatarImage = avatarImage;
          selectedAvatar = avatar;
        }
      });

      form.querySelectorAll('.color-dot').forEach((dot) => {
        dot.onclick = () => {
          form.querySelectorAll('.color-dot').forEach((d) => d.classList.remove('active'));
          dot.classList.add('active');
          selectedColor = dot.getAttribute('data-color');
          picker.updatePreview();
        };
      });

      const kidCheck = form.querySelector('#new-profile-kid-check');
      const kademeRow = form.querySelector('#new-profile-kademe-row');
      if (kidCheck && kademeRow) {
        kidCheck.onchange = () => {
          kademeRow.style.display = kidCheck.checked ? '' : 'none';
        };
      }

      form.onsubmit = (e) => {
        e.preventDefault();
        const nameInput = form.querySelector('#new-profile-name');
        const kidCheckEl = form.querySelector('#new-profile-kid-check');
        const name = nameInput ? nameInput.value.trim() : '';
        const isKid = kidCheckEl ? kidCheckEl.checked : false;

        if (name) {
          const newP = addProfile({
            name,
            isKid,
            avatar: isKid ? 'smile' : selectedAvatar,
            avatarImage: selectedAvatarImage,
            color: selectedColor
          });
          if (isKid) {
            const kademe = form.querySelector('input[name="new-profile-kademe"]:checked')?.value;
            if (kademe) setProfileYasKademesi(newP.id, kademe);
          }
          setActiveProfile(newP.id);
          closeProfileModal();
          triggerProfileSwitchTransition(newP);
        }
      };
    }
  };

  renderModalContent('select');

  modalContainer.onclick = (e) => {
    if (e.target === modalContainer) closeProfileModal();
  };

  const handleKeys = (e) => {
    if (e.key === 'Escape') closeProfileModal();
    if (e.key === 'Tab') {
      const focusable = [...modalContainer.querySelectorAll('button,a[href],input,select')].filter(
        (el) => !el.disabled && el.getClientRects().length
      );
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    }
  };
  window.addEventListener('keydown', handleKeys, { signal: profileEvents.signal });
}

export function closeProfileModal() {
  profileEvents?.abort();
  if (pinSayacTimer) {
    clearInterval(pinSayacTimer);
    pinSayacTimer = null;
  }
  if (activeProfileModal) {
    try {
      activeProfileModal.remove();
    } catch (_) {}
    activeProfileModal = null;
    if (previousProfileFocus?.isConnected) previousProfileFocus.focus();
    previousProfileFocus = null;
  }
}

/**
 * Silky 60fps transition curtain when switching profiles
 */
export function triggerProfileSwitchTransition(profile) {
  const existing = document.getElementById('profile-switch-curtain');
  if (existing) existing.remove();

  const hasPhoto = isValidAvatarImageUrl(profile?.avatarImage);
  const curtain = document.createElement('div');
  curtain.id = 'profile-switch-curtain';
  curtain.className = 'profile-switch-curtain is-entering';
  curtain.innerHTML = `
    <div class="profile-switch-card">
      <div class="profile-switch-avatar" style="border-color: ${getProfileAccent(profile?.color)}; background: ${getProfileAccent(profile?.color)}22; overflow: hidden;">
        ${hasPhoto
          ? `<img src="${escapeProfileText(profile.avatarImage)}" alt="" style="width:100%;height:100%;object-fit:cover;display:block;" />`
          : `<i data-lucide="${profile?.avatar || (profile?.isKid ? 'smile' : 'user')}" style="width: 50px; height: 50px; color: ${getProfileAccent(profile?.color)};"></i>`
        }
      </div>
      <h2 class="profile-switch-name">${escapeProfileText(profile?.name || 'Profil')}</h2>
      <p class="profile-switch-subtitle">
        ${profile?.isKid ? 'Güvenli Çocuk Moduna Geçiliyor...' : 'Profiline Geçiliyor...'}
      </p>
      <div class="profile-switch-progress-bar">
        <div class="profile-switch-progress-fill"></div>
      </div>
    </div>
  `;
  document.body.appendChild(curtain);
  renderIcons(curtain);

  window.dispatchEvent(new CustomEvent('sineflix_profile_changed', { detail: { profile } }));

  setTimeout(() => {
    curtain.classList.remove('is-entering');
    curtain.classList.add('is-leaving');
    setTimeout(() => {
      curtain.remove();
    }, 450);
  }, 600);
}
