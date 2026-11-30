import { renderIcons } from '../../services/kabuk/icons.js';
import { showToast } from '../ui/Toast.js';
import { isNativeAndroidApp } from '../../services/platform/platformBridge.js';

const PERM_SEEN_KEY = 'cp_android_perms_seen_v1';
let activePermModal = null;

export function getAndroidPermissionState() {
  try {
    const raw = window.CinePulseNative?.getPermissionStatus?.();
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        sdkInt: Number(parsed.sdkInt) || 0,
        notifications: parsed.notifications !== false,
        canInstallApk: parsed.canInstallApk !== false,
        available: true
      };
    }
  } catch (_) {}
  return {
    sdkInt: 0,
    notifications: true,
    canInstallApk: true,
    available: false
  };
}

export function countMissingAndroidPermissions(state = getAndroidPermissionState()) {
  if (!state.available) return 0;
  let missing = 0;
  if (!state.notifications) missing += 1;
  if (!state.canInstallApk) missing += 1;
  return missing;
}

function ensurePermissionModalStyles() {
  if (document.getElementById('cp-android-perms-styles')) return;
  const style = document.createElement('style');
  style.id = 'cp-android-perms-styles';
  style.textContent = `
    .cp-perm-overlay {
      position: fixed;
      inset: 0;
      z-index: 999990;
      background: rgba(7, 9, 14, 0.88);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 18px;
    }
    .cp-perm-card {
      width: min(480px, 100%);
      max-height: calc(100vh - 36px);
      overflow-y: auto;
      background: #0d1018;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 20px;
      padding: 22px;
      color: #f1f5f9;
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.65);
    }
    .cp-perm-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 14px;
    }
    .cp-perm-title-wrap {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .cp-perm-badge-icon {
      width: 42px;
      height: 42px;
      border-radius: 12px;
      background: rgba(223, 255, 118, 0.12);
      border: 1px solid rgba(223, 255, 118, 0.3);
      color: #dfff76;
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .cp-perm-title-wrap h2 {
      margin: 0;
      font-size: 17px;
      font-weight: 750;
      color: #f8fafc;
    }
    .cp-perm-title-wrap p {
      margin: 3px 0 0;
      font-size: 12.5px;
      color: #94a3b8;
      line-height: 1.4;
    }
    .cp-perm-close {
      width: 34px;
      height: 34px;
      border-radius: 10px;
      border: 1px solid rgba(255, 255, 255, 0.1);
      background: rgba(255, 255, 255, 0.04);
      color: #94a3b8;
      display: grid;
      place-items: center;
      cursor: pointer;
      flex-shrink: 0;
    }
    .cp-perm-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
      margin: 14px 0 18px;
    }
    .cp-perm-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 13px 14px;
      border-radius: 14px;
      background: #131722;
      border: 1px solid rgba(255, 255, 255, 0.08);
    }
    .cp-perm-item-copy {
      min-width: 0;
      flex: 1;
    }
    .cp-perm-item-head {
      display: flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 4px;
    }
    .cp-perm-item-head strong {
      font-size: 13.5px;
      font-weight: 700;
      color: #f8fafc;
    }
    .cp-perm-status {
      font-size: 11px;
      font-weight: 700;
      padding: 2px 8px;
      border-radius: 999px;
      letter-spacing: 0.02em;
    }
    .cp-perm-status.is-ok {
      background: rgba(16, 185, 129, 0.16);
      color: #34d399;
      border: 1px solid rgba(16, 185, 129, 0.3);
    }
    .cp-perm-status.is-pending {
      background: rgba(245, 158, 11, 0.14);
      color: #fbbf24;
      border: 1px solid rgba(245, 158, 11, 0.28);
    }
    .cp-perm-item-copy p {
      margin: 0;
      font-size: 12px;
      color: #94a3b8;
      line-height: 1.42;
    }
    .cp-perm-grant-btn {
      padding: 8px 13px;
      border-radius: 10px;
      border: 1px solid rgba(223, 255, 118, 0.35);
      background: rgba(223, 255, 118, 0.12);
      color: #dfff76;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
      flex-shrink: 0;
      white-space: nowrap;
    }
    .cp-perm-grant-btn.is-granted {
      border-color: rgba(16, 185, 129, 0.3);
      background: rgba(16, 185, 129, 0.12);
      color: #34d399;
      cursor: default;
    }
    .cp-perm-footer {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 10px;
      padding-top: 4px;
    }
    .cp-perm-btn-skip {
      padding: 9px 14px;
      border-radius: 11px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      background: transparent;
      color: #94a3b8;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .cp-perm-btn-done {
      padding: 9px 18px;
      border-radius: 11px;
      border: 0;
      background: #dfff76;
      color: #0b0e14;
      font-size: 13px;
      font-weight: 750;
      cursor: pointer;
    }
  `;
  document.head.appendChild(style);
}

export function closeAndroidPermissionsModal() {
  if (activePermModal) {
    activePermModal.remove();
    activePermModal = null;
  }
  if (window.__cpActivePermListener) {
    window.__cpActivePermListener = null;
  }
}

export function openAndroidPermissionsModal({ force = false } = {}) {
  if (!isNativeAndroidApp()) {
    if (force) showToast('Bu izin ayarları yalnızca Android APK sürümü içindir.', 'info');
    return;
  }
  if (activePermModal) return;
  ensurePermissionModalStyles();

  const overlay = document.createElement('div');
  overlay.className = 'cp-perm-overlay';
  overlay.id = 'cp-android-permissions-modal';
  activePermModal = overlay;

  const markSeenAndClose = () => {
    try { localStorage.setItem(PERM_SEEN_KEY, '1'); } catch (_) {}
    closeAndroidPermissionsModal();
  };

  const render = () => {
    const st = getAndroidPermissionState();
    const missing = countMissingAndroidPermissions(st);

    const rows = [
      {
        id: 'notifications',
        title: 'Bildirim İzni',
        desc: 'İndirme ilerleme çubuğunu ve uygulama güncelleme bildirimlerini görmek için gereklidir.',
        granted: st.notifications,
        action: () => window.CinePulseNative?.requestNotificationPermission?.()
      },
      {
        id: 'install',
        title: 'Uygulama İçi APK Kurulumu',
        desc: 'Yeni CinePulse sürümlerini indirdikten sonra tek dokunuşla doğrudan uygulama içinden kurmanızı sağlar.',
        granted: st.canInstallApk,
        action: () => window.CinePulseNative?.requestInstallPermission?.()
      }
    ];

    overlay.innerHTML = `
      <div class="cp-perm-card" role="dialog" aria-modal="true" aria-labelledby="cp-perm-title">
        <div class="cp-perm-header">
          <div class="cp-perm-title-wrap">
            <span class="cp-perm-badge-icon"><i data-lucide="shield-check" style="width:20px;height:20px;"></i></span>
            <div>
              <h2 id="cp-perm-title">Android Sistem İzinleri</h2>
              <p>${missing === 0 ? 'Tüm önerilen izinler aktif ve hazır.' : `Sorunsuz indirme ve güncelleme için ${missing} izin bekleniyor.`}</p>
            </div>
          </div>
          <button type="button" class="cp-perm-close" id="btn-perm-close" aria-label="Kapat">
            <i data-lucide="x" style="width:16px;height:16px;"></i>
          </button>
        </div>

        <div class="cp-perm-list">
          ${rows.map((row) => `
            <div class="cp-perm-item">
              <div class="cp-perm-item-copy">
                <div class="cp-perm-item-head">
                  <strong>${row.title}</strong>
                  <span class="cp-perm-status ${row.granted ? 'is-ok' : 'is-pending'}">
                    ${row.granted ? 'Verildi' : 'Bekliyor'}
                  </span>
                </div>
                <p>${row.desc}</p>
              </div>
              <button type="button" class="cp-perm-grant-btn ${row.granted ? 'is-granted' : ''}" data-perm-action="${row.id}" ${row.granted ? 'disabled' : ''}>
                ${row.granted ? 'Aktif' : 'İzin Ver'}
              </button>
            </div>
          `).join('')}
        </div>

        <div class="cp-perm-footer">
          <button type="button" class="cp-perm-btn-skip" id="btn-perm-skip">Şimdilik Geç</button>
          <button type="button" class="cp-perm-btn-done" id="btn-perm-done">Tamamla</button>
        </div>
      </div>
    `;

    renderIcons(overlay);

    overlay.querySelector('#btn-perm-close')?.addEventListener('click', markSeenAndClose);
    overlay.querySelector('#btn-perm-skip')?.addEventListener('click', markSeenAndClose);
    overlay.querySelector('#btn-perm-done')?.addEventListener('click', markSeenAndClose);

    rows.forEach((row) => {
      overlay.querySelector(`[data-perm-action="${row.id}"]`)?.addEventListener('click', () => {
        try { row.action(); } catch (_) {}
      });
    });
  };

  window.__cpActivePermListener = render;
  if (!window.__cpPermBridgeBound) {
    window.__cpPermBridgeBound = true;
    window.__cpPermissionsChanged = () => {
      try { window.__cpActivePermListener?.(); } catch (_) {}
    };
  }

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) markSeenAndClose();
  });

  document.body.appendChild(overlay);
  render();
}

export function maybeShowAndroidPermissionsOnStartup() {
  if (!isNativeAndroidApp()) return false;
  try {
    if (localStorage.getItem(PERM_SEEN_KEY) === '1') return false;
  } catch (_) {}
  const st = getAndroidPermissionState();
  if (!st.available || countMissingAndroidPermissions(st) === 0) {
    try { localStorage.setItem(PERM_SEEN_KEY, '1'); } catch (_) {}
    return false;
  }
  openAndroidPermissionsModal();
  return true;
}
