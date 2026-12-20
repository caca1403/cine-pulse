/* ==========================================================================
   CinePulse — Tam Klavye Navigasyonu (2D Spatial Focus + Kısayollar)
   Masaüstü (Electron EXE) ve Web için baştan aşağı faresiz kontrol.
   ========================================================================== */

import '../../styles/keyboard-nav.css';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '.media-card',
  '.episode-card',
  '.ep-src-card',
  '.nav-link',
  '.aura-nav-item',
  '.season-tab',
  '.detail-tab-btn',
].join(',');

let initialized = false;
let currentFocusedEl = null;

function isPlayerOpen() {
  const pm = document.getElementById('player-modal');
  return Boolean(pm && !pm.classList.contains('hidden') && pm.offsetParent !== null);
}

function isEditable(el) {
  if (!el) return false;
  const tag = String(el.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') return true;
  return Boolean(el.isContentEditable);
}

function getActiveScope() {
  const modalSelectors = [
    '.cp-kb-help-overlay',
    '.app-dialog-backdrop',
    '.decision-room-backdrop',
    '.modal-backdrop:not(.hidden)',
    '[role="dialog"]:not(.hidden)',
  ];
  for (const sel of modalSelectors) {
    const list = Array.from(document.querySelectorAll(sel)).filter(isElementVisible);
    if (list.length) return list[list.length - 1];
  }
  return document.body;
}

function isElementVisible(el) {
  if (!el || !el.isConnected) return false;
  if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return false;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 2 && rect.height > 2;
}

function collectFocusable(scope) {
  const nodes = Array.from(scope.querySelectorAll(FOCUSABLE_SELECTOR));
  const out = [];
  for (const el of nodes) {
    if (!isElementVisible(el)) continue;
    if (el.closest('.hidden,[hidden]')) continue;
    if (el.closest('#player-modal') && !isPlayerOpen()) continue;
    // Kart içindeki küçük aksiyon butonları da odaklanabilir; gizli olanlar elenir
    if (!el.hasAttribute('tabindex') && !/^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) {
      el.setAttribute('tabindex', '0');
    }
    out.push(el);
  }
  return out;
}

function setKbFocus(el) {
  if (!el || !el.isConnected) return;
  if (currentFocusedEl && currentFocusedEl !== el) {
    currentFocusedEl.classList.remove('cp-kb-focus');
  }
  currentFocusedEl = el;
  document.documentElement.classList.add('cp-kb-mode');
  el.classList.add('cp-kb-focus');
  try {
    el.focus({ preventScroll: true });
  } catch (_) {
    try { el.focus(); } catch (_) {}
  }
  try {
    el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
  } catch (_) {}
}

function findNextSpatial(current, dir, candidates) {
  if (!candidates.length) return null;
  if (!current || !candidates.includes(current)) {
    return candidates[0];
  }
  const cur = current.getBoundingClientRect();
  const cx = cur.left + cur.width / 2;
  const cy = cur.top + cur.height / 2;

  let best = null;
  let bestScore = Infinity;

  for (const el of candidates) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const ex = r.left + r.width / 2;
    const ey = r.top + r.height / 2;
    const dx = ex - cx;
    const dy = ey - cy;

    let primary = 0;
    let secondary = 0;
    if (dir === 'ArrowRight') {
      if (dx <= 6) continue;
      primary = dx;
      secondary = Math.abs(dy);
    } else if (dir === 'ArrowLeft') {
      if (dx >= -6) continue;
      primary = -dx;
      secondary = Math.abs(dy);
    } else if (dir === 'ArrowDown') {
      if (dy <= 6) continue;
      primary = dy;
      secondary = Math.abs(dx);
    } else if (dir === 'ArrowUp') {
      if (dy >= -6) continue;
      primary = -dy;
      secondary = Math.abs(dx);
    }

    // Aynı eksendeki öğeleri güçlü biçimde önceliklendir
    const score = primary + secondary * 2.6;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

function toggleHelpOverlay() {
  const existing = document.querySelector('.cp-kb-help-overlay');
  if (existing) {
    existing.remove();
    return;
  }
  const overlay = document.createElement('div');
  overlay.className = 'cp-kb-help-overlay';
  overlay.innerHTML = `
    <div class="cp-kb-help-card" role="dialog" aria-modal="true" aria-label="Klavye Kısayolları">
      <h3><span>Klavye Kısayolları</span><kbd>ESC</kbd></h3>
      <div class="cp-kb-help-grid">
        <div class="cp-kb-help-row"><span>Gezinme</span><kbd>↑ ↓ ← →</kbd></div>
        <div class="cp-kb-help-row"><span>Seç / Aç</span><kbd>Enter</kbd></div>
        <div class="cp-kb-help-row"><span>Geri / Kapat</span><kbd>Esc / Backspace</kbd></div>
        <div class="cp-kb-help-row"><span>Arama</span><kbd>/ veya Ctrl+K</kbd></div>
        <div class="cp-kb-help-row"><span>Ana Sayfa</span><kbd>1 veya H</kbd></div>
        <div class="cp-kb-help-row"><span>Filmler / Diziler</span><kbd>2 / 3</kbd></div>
        <div class="cp-kb-help-row"><span>Canlı TV</span><kbd>4</kbd></div>
        <div class="cp-kb-help-row"><span>Kütüphane / İndirilen</span><kbd>5 / 6</kbd></div>
        <div class="cp-kb-help-row"><span>Oynatıcı İleri/Geri</span><kbd>← / →</kbd></div>
        <div class="cp-kb-help-row"><span>Oynat / Tam Ekran</span><kbd>Space / F</kbd></div>
      </div>
    </div>
  `;
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) overlay.remove();
  });
  document.body.appendChild(overlay);
}

function closeTopOverlayOrBack() {
  const help = document.querySelector('.cp-kb-help-overlay');
  if (help) { help.remove(); return true; }

  const closeBtn = document.querySelector(
    '.app-dialog-backdrop .app-dialog-cancel, '
    + '.decision-room-backdrop #btn-close-decision-room, '
    + '.modal-backdrop:not(.hidden) .modal-close, '
    + '.modal-backdrop:not(.hidden) [aria-label="Kapat"]'
  );
  if (closeBtn && isElementVisible(closeBtn)) {
    closeBtn.click();
    return true;
  }

  const openDrawer = document.querySelector('.ep-sources-drawer');
  if (openDrawer) {
    openDrawer.remove();
    document.querySelectorAll('.btn-ep-sources.is-open').forEach((b) => b.classList.remove('is-open'));
    return true;
  }

  if (window.location.hash && window.location.hash !== '#home') {
    window.history.back();
    return true;
  }
  return false;
}

export function initKeyboardNavigation() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  // Fare hareket edince klavye odak halkasını temizle
  window.addEventListener('pointerdown', () => {
    document.documentElement.classList.remove('cp-kb-mode');
    if (currentFocusedEl) {
      currentFocusedEl.classList.remove('cp-kb-focus');
      currentFocusedEl = null;
    }
  }, { passive: true });

  window.addEventListener('keydown', (e) => {
    if (isPlayerOpen()) return;
    const active = document.activeElement;
    const editing = isEditable(active);

    // Ctrl+K veya / → Arama kutusuna odaklan
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      const searchInput = document.querySelector('#global-search-input, .search-input, input[type="search"]');
      if (searchInput && isElementVisible(searchInput)) {
        e.preventDefault();
        searchInput.focus();
        searchInput.select?.();
      }
      return;
    }

    if (e.key === 'Escape') {
      if (editing) {
        active.blur();
        e.preventDefault();
        return;
      }
      if (closeTopOverlayOrBack()) {
        e.preventDefault();
      }
      return;
    }

    if (editing) return;

    if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const searchInput = document.querySelector('#global-search-input, .search-input, input[type="search"]');
      if (searchInput && isElementVisible(searchInput)) {
        e.preventDefault();
        searchInput.focus();
      }
      return;
    }

    if (e.key === 'F1' || (e.key === '?' && !e.ctrlKey && !e.metaKey)) {
      e.preventDefault();
      toggleHelpOverlay();
      return;
    }

    if (e.key === 'Backspace' && !e.ctrlKey && !e.metaKey && !e.altKey) {
      if (closeTopOverlayOrBack()) {
        e.preventDefault();
      }
      return;
    }

    // Hızlı sayfa kısayolları (modal açık değilken)
    if (!e.ctrlKey && !e.metaKey && !e.altKey && getActiveScope() === document.body) {
      const quickRoutes = {
        '1': '#home',
        'h': '#home',
        '2': '#movies',
        '3': '#series',
        '4': '#livetv',
        '5': '#library',
        '6': '#downloads',
      };
      const targetHash = quickRoutes[e.key.toLowerCase()];
      if (targetHash) {
        e.preventDefault();
        if (window.location.hash !== targetHash) window.location.hash = targetHash;
        return;
      }
    }

    // 2D Yön tuşları
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const scope = getActiveScope();
      const candidates = collectFocusable(scope);
      if (!candidates.length) return;
      const startEl = (currentFocusedEl && candidates.includes(currentFocusedEl))
        ? currentFocusedEl
        : (active && candidates.includes(active) ? active : null);
      const next = findNextSpatial(startEl, e.key, candidates);
      if (next) {
        e.preventDefault();
        setKbFocus(next);
      }
      return;
    }

    // Enter / Space ile odaklı kart/öğe aktivasyonu
    if ((e.key === 'Enter' || e.key === ' ') && currentFocusedEl && document.documentElement.classList.contains('cp-kb-mode')) {
      const tag = String(currentFocusedEl.tagName || '').toLowerCase();
      if (tag !== 'button' && tag !== 'a') {
        e.preventDefault();
        currentFocusedEl.click();
      }
    }
  });
}
