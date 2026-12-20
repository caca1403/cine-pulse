/* ==========================================================================
   CinePulse — Global Apple Glassmorphic Select Enhancer
   Sayfadaki tüm <select> elementlerini otomatik olarak özel cam menüye
   dönüştürür; orijinal <select> value ve change olaylarını birebir korur.
   ========================================================================== */

import '../../styles/custom-select.css';

let activeMenu = null;
let activeTrigger = null;
let initialized = false;

function closeActiveMenu() {
  if (activeMenu) {
    activeMenu.remove();
    activeMenu = null;
  }
  if (activeTrigger) {
    activeTrigger.classList.remove('is-open');
    activeTrigger.setAttribute('aria-expanded', 'false');
    activeTrigger = null;
  }
}

function getSelectedLabel(selectEl) {
  const opt = selectEl.options[selectEl.selectedIndex];
  return opt ? opt.textContent.trim() : '';
}

function openMenuFor(selectEl, triggerBtn) {
  const wasSame = activeTrigger === triggerBtn;
  closeActiveMenu();
  if (wasSame) return;

  const menu = document.createElement('div');
  menu.className = 'cp-select-menu';
  menu.setAttribute('role', 'listbox');

  const options = Array.from(selectEl.options);
  options.forEach((opt, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cp-select-option${idx === selectEl.selectedIndex ? ' is-selected' : ''}`;
    btn.setAttribute('role', 'option');
    btn.setAttribute('aria-selected', String(idx === selectEl.selectedIndex));
    btn.disabled = Boolean(opt.disabled);
    const labelSpan = document.createElement('span');
    labelSpan.textContent = opt.textContent.trim();
    btn.appendChild(labelSpan);
    if (idx === selectEl.selectedIndex) {
      const check = document.createElement('span');
      check.className = 'cp-select-check';
      check.textContent = '✓';
      btn.appendChild(check);
    }
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (selectEl.selectedIndex !== idx) {
        selectEl.selectedIndex = idx;
        selectEl.value = opt.value;
        selectEl.dispatchEvent(new Event('input', { bubbles: true }));
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const txtEl = triggerBtn.querySelector('.cp-select-trigger-text');
      if (txtEl) txtEl.textContent = opt.textContent.trim();
      closeActiveMenu();
      triggerBtn.focus();
    });
    menu.appendChild(btn);
  });

  document.body.appendChild(menu);

  const rect = triggerBtn.getBoundingClientRect();
  const menuW = Math.max(rect.width, 190);
  menu.style.width = `${Math.min(menuW, window.innerWidth - 20)}px`;

  const menuRect = menu.getBoundingClientRect();
  let left = rect.left;
  if (left + menuRect.width > window.innerWidth - 10) {
    left = Math.max(10, window.innerWidth - menuRect.width - 10);
  }
  const spaceBelow = window.innerHeight - rect.bottom - 12;
  let top = rect.bottom + 6;
  if (spaceBelow < Math.min(menuRect.height, 220) && rect.top > spaceBelow) {
    top = Math.max(10, rect.top - menuRect.height - 6);
  }
  menu.style.left = `${Math.round(left)}px`;
  menu.style.top = `${Math.round(top)}px`;

  triggerBtn.classList.add('is-open');
  triggerBtn.setAttribute('aria-expanded', 'true');
  activeMenu = menu;
  activeTrigger = triggerBtn;

  const selectedEl = menu.querySelector('.cp-select-option.is-selected');
  if (selectedEl) {
    try { selectedEl.scrollIntoView({ block: 'nearest' }); } catch (_) {}
  }
}

function enhanceSelect(selectEl) {
  if (!selectEl || selectEl.dataset.cpSelectEnhanced === '1') return;
  if (selectEl.multiple || Number(selectEl.size) > 1) return;
  if (selectEl.closest('.cp-select-wrap')) return;
  selectEl.dataset.cpSelectEnhanced = '1';

  const wrap = document.createElement('div');
  wrap.className = 'cp-select-wrap';
  selectEl.parentNode?.insertBefore(wrap, selectEl);
  wrap.appendChild(selectEl);
  selectEl.classList.add('cp-native-select-hidden');
  selectEl.tabIndex = -1;

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'cp-select-trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  trigger.innerHTML = `
    <span class="cp-select-trigger-text"></span>
    <svg class="cp-select-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
  `;
  const textSpan = trigger.querySelector('.cp-select-trigger-text');
  const syncLabel = () => {
    if (textSpan) textSpan.textContent = getSelectedLabel(selectEl);
    trigger.disabled = Boolean(selectEl.disabled);
  };
  syncLabel();

  trigger.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openMenuFor(selectEl, trigger);
  });

  selectEl.addEventListener('change', syncLabel);
  const optObserver = new MutationObserver(syncLabel);
  optObserver.observe(selectEl, { childList: true, subtree: true, attributes: true });

  wrap.appendChild(trigger);
}

function scanSelects(root = document) {
  if (!root || typeof root.querySelectorAll !== 'function') return;
  root.querySelectorAll('select:not([data-cp-select-enhanced="1"])').forEach(enhanceSelect);
}

export function initCustomSelects() {
  if (initialized || typeof window === 'undefined' || typeof document === 'undefined') return;
  initialized = true;

  scanSelects(document);

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType !== 1) continue;
        if (node.tagName === 'SELECT') enhanceSelect(node);
        else if (node.querySelectorAll) scanSelects(node);
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });

  document.addEventListener('click', (e) => {
    if (!activeMenu) return;
    if (activeMenu.contains(e.target) || activeTrigger?.contains(e.target)) return;
    closeActiveMenu();
  }, true);

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeMenu) {
      e.preventDefault();
      e.stopPropagation();
      const t = activeTrigger;
      closeActiveMenu();
      t?.focus();
    }
  }, true);

  window.addEventListener('resize', closeActiveMenu, { passive: true });
  window.addEventListener('scroll', (e) => {
    if (activeMenu && e.target !== activeMenu) closeActiveMenu();
  }, { passive: true, capture: true });
}
