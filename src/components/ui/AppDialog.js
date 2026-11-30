import { renderIcons } from '../../services/kabuk/icons.js';

let activeDialogRoot = null;

function ensureAppDialogStyles() {
  if (typeof document === 'undefined' || document.getElementById('cp-app-dialog-styles')) return;
  const style = document.createElement('style');
  style.id = 'cp-app-dialog-styles';
  style.textContent = `
    .cp-app-dialog-backdrop {
      position: fixed;
      inset: 0;
      z-index: 10120;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      background: rgba(5, 7, 11, 0.82);
      box-sizing: border-box;
    }
    .cp-app-dialog-card {
      width: min(420px, 100%);
      background: #0d1016;
      color: #f3f6f8;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 18px;
      box-shadow: 0 24px 70px rgba(0, 0, 0, 0.72);
      padding: 22px;
      display: flex;
      flex-direction: column;
      gap: 14px;
      box-sizing: border-box;
      animation: cpAppDialogIn 150ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    @keyframes cpAppDialogIn {
      from { opacity: 0; transform: translateY(6px) scale(0.98); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    .cp-app-dialog-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
    }
    .cp-app-dialog-title-wrap {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }
    .cp-app-dialog-icon {
      width: 34px;
      height: 34px;
      border-radius: 10px;
      display: grid;
      place-items: center;
      flex-shrink: 0;
      background: rgba(223, 255, 118, 0.12);
      color: #dfff76;
    }
    .cp-app-dialog-icon.is-danger {
      background: rgba(239, 68, 68, 0.14);
      color: #f87171;
    }
    .cp-app-dialog-icon svg {
      width: 17px;
      height: 17px;
    }
    .cp-app-dialog-title {
      margin: 0;
      font-size: 16px;
      font-weight: 750;
      color: #f8fafc;
      line-height: 1.3;
    }
    .cp-app-dialog-message {
      margin: 0;
      font-size: 13px;
      line-height: 1.55;
      color: #9ba6b5;
    }
    .cp-app-dialog-input {
      width: 100%;
      min-height: 44px;
      padding: 0 13px;
      border-radius: 10px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      background: #141923;
      color: #f8fafc;
      font-family: inherit;
      font-size: 15px;
      box-sizing: border-box;
    }
    .cp-app-dialog-input:focus {
      outline: 2px solid rgba(223, 255, 118, 0.2);
      border-color: rgba(223, 255, 118, 0.6);
    }
    .cp-app-dialog-actions {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 10px;
      margin-top: 4px;
    }
    .cp-app-dialog-btn {
      min-height: 40px;
      padding: 0 16px;
      border-radius: 10px;
      font-family: inherit;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
    }
    .cp-app-dialog-btn.is-cancel {
      border: 1px solid rgba(255, 255, 255, 0.12);
      background: transparent;
      color: #cbd5e1;
    }
    .cp-app-dialog-btn.is-cancel:hover {
      background: rgba(255, 255, 255, 0.06);
      color: #ffffff;
    }
    .cp-app-dialog-btn.is-primary {
      border: 1px solid #dfff76;
      background: #dfff76;
      color: #0b0d12;
    }
    .cp-app-dialog-btn.is-primary:hover {
      background: #e9ff9b;
    }
    .cp-app-dialog-btn.is-danger {
      border: 1px solid #ef4444;
      background: #ef4444;
      color: #ffffff;
    }
    .cp-app-dialog-btn.is-danger:hover {
      background: #f87171;
      border-color: #f87171;
    }
    @media (max-width: 480px) {
      .cp-app-dialog-backdrop {
        padding: 16px;
      }
      .cp-app-dialog-card {
        padding: 18px;
      }
      .cp-app-dialog-actions {
        flex-direction: column-reverse;
        align-items: stretch;
      }
    }
  `;
  document.head.appendChild(style);
}

function escapeDialogText(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[ch]));
}

export function showAppPrompt({
  title = 'Bilgi Girin',
  message = '',
  placeholder = '',
  defaultValue = '',
  confirmText = 'Kaydet',
  cancelText = 'İptal',
  inputType = 'text',
  maxLength = 40
} = {}) {
  if (typeof document === 'undefined') return Promise.resolve(null);
  ensureAppDialogStyles();
  if (activeDialogRoot) {
    try { activeDialogRoot.remove(); } catch (_) {}
    activeDialogRoot = null;
  }

  const previousFocus = document.activeElement;
  return new Promise((resolve) => {
    const root = document.createElement('div');
    root.className = 'cp-app-dialog-backdrop';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'cp-app-dialog-title');

    root.innerHTML = `
      <form class="cp-app-dialog-card" id="cp-app-dialog-form">
        <div class="cp-app-dialog-header">
          <div class="cp-app-dialog-title-wrap">
            <span class="cp-app-dialog-icon"><i data-lucide="pencil" aria-hidden="true"></i></span>
            <h3 class="cp-app-dialog-title" id="cp-app-dialog-title">${escapeDialogText(title)}</h3>
          </div>
        </div>
        ${message ? `<p class="cp-app-dialog-message">${escapeDialogText(message)}</p>` : ''}
        <input
          type="${escapeDialogText(inputType)}"
          class="cp-app-dialog-input"
          id="cp-app-dialog-input"
          placeholder="${escapeDialogText(placeholder)}"
          value="${escapeDialogText(defaultValue)}"
          maxlength="${Number(maxLength) || 40}"
          autocomplete="off"
        />
        <div class="cp-app-dialog-actions">
          <button type="button" class="cp-app-dialog-btn is-cancel" id="cp-app-dialog-cancel">${escapeDialogText(cancelText)}</button>
          <button type="submit" class="cp-app-dialog-btn is-primary" id="cp-app-dialog-confirm">${escapeDialogText(confirmText)}</button>
        </div>
      </form>
    `;

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKeyDown, true);
      try { root.remove(); } catch (_) {}
      if (activeDialogRoot === root) activeDialogRoot = null;
      if (previousFocus && typeof previousFocus.focus === 'function') {
        try { previousFocus.focus(); } catch (_) {}
      }
      resolve(result);
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(null);
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    root.addEventListener('click', (e) => {
      if (e.target === root) finish(null);
    });
    root.querySelector('#cp-app-dialog-cancel')?.addEventListener('click', () => finish(null));
    root.querySelector('#cp-app-dialog-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      const val = root.querySelector('#cp-app-dialog-input')?.value ?? '';
      finish(val);
    });

    document.body.appendChild(root);
    activeDialogRoot = root;
    renderIcons(root);
    const input = root.querySelector('#cp-app-dialog-input');
    if (input) {
      input.focus();
      input.select?.();
    }
  });
}

export function showAppConfirm({
  title = 'Emin misiniz?',
  message = '',
  confirmText = 'Onayla',
  cancelText = 'İptal',
  danger = false
} = {}) {
  if (typeof document === 'undefined') return Promise.resolve(false);
  ensureAppDialogStyles();
  if (activeDialogRoot) {
    try { activeDialogRoot.remove(); } catch (_) {}
    activeDialogRoot = null;
  }

  const previousFocus = document.activeElement;
  return new Promise((resolve) => {
    const root = document.createElement('div');
    root.className = 'cp-app-dialog-backdrop';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'cp-app-dialog-title');

    root.innerHTML = `
      <div class="cp-app-dialog-card">
        <div class="cp-app-dialog-header">
          <div class="cp-app-dialog-title-wrap">
            <span class="cp-app-dialog-icon ${danger ? 'is-danger' : ''}">
              <i data-lucide="${danger ? 'alert-triangle' : 'help-circle'}" aria-hidden="true"></i>
            </span>
            <h3 class="cp-app-dialog-title" id="cp-app-dialog-title">${escapeDialogText(title)}</h3>
          </div>
        </div>
        ${message ? `<p class="cp-app-dialog-message">${escapeDialogText(message)}</p>` : ''}
        <div class="cp-app-dialog-actions">
          <button type="button" class="cp-app-dialog-btn is-cancel" id="cp-app-dialog-cancel">${escapeDialogText(cancelText)}</button>
          <button type="button" class="cp-app-dialog-btn ${danger ? 'is-danger' : 'is-primary'}" id="cp-app-dialog-confirm">${escapeDialogText(confirmText)}</button>
        </div>
      </div>
    `;

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      document.removeEventListener('keydown', onKeyDown, true);
      try { root.remove(); } catch (_) {}
      if (activeDialogRoot === root) activeDialogRoot = null;
      if (previousFocus && typeof previousFocus.focus === 'function') {
        try { previousFocus.focus(); } catch (_) {}
      }
      resolve(result);
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        finish(false);
      } else if (e.key === 'Enter' && document.activeElement?.id !== 'cp-app-dialog-cancel') {
        e.preventDefault();
        e.stopPropagation();
        finish(true);
      }
    };

    document.addEventListener('keydown', onKeyDown, true);
    root.addEventListener('click', (e) => {
      if (e.target === root) finish(false);
    });
    root.querySelector('#cp-app-dialog-cancel')?.addEventListener('click', () => finish(false));
    root.querySelector('#cp-app-dialog-confirm')?.addEventListener('click', () => finish(true));

    document.body.appendChild(root);
    activeDialogRoot = root;
    renderIcons(root);
    root.querySelector('#cp-app-dialog-confirm')?.focus();
  });
}
