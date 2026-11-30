/* ==========================================================================
   CinePulse Studio - In-App Auto-Update & Version Center (Android & PC)
   Checks remote release version and provides unified in-app Update UI
   with live progress and direct APK / Desktop installer execution.
   ========================================================================== */

import { showToast } from '../../components/ui/Toast.js';
import { renderIcons } from './icons.js';
import { App } from '@capacitor/app';
import pkg from '../../../package.json';
import { shouldOfferUpdate } from './updatePolicy.js';
import { isNativeAndroidApp, isDesktopApp } from '../platform/platformBridge.js';

export const CURRENT_APP_VERSION = pkg.version;
export const CURRENT_VERSION_CODE = pkg.versionCode;
export { isNativeAndroidApp };

const REMOTE_VERSION_URL = 'https://github.com/caca1403/cine-pulse/releases/latest/download/version.json';
const FALLBACK_APK_URL = 'https://github.com/caca1403/cine-pulse/releases/latest/download/cinepulse.apk';
const UPDATE_CHECK_COOLDOWN_MS = 60_000;

let updateCheckPromise = null;
let lastSuccessfulUpdateCheck = 0;
let automaticChecksInitialized = false;

function escapeText(str = '') {
  return String(str).replace(/[&<>'"]/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;'
  }[c]));
}

function formatMb(bytes) {
  const n = Number(bytes || 0);
  if (!n || n <= 0) return '0 MB';
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export async function installedAppVersion() {
  try {
    if (isDesktopApp() && window.CinePulseDesktop?.fetchUpdateManifest) {
      return {
        version: CURRENT_APP_VERSION,
        versionCode: CURRENT_VERSION_CODE
      };
    }
    const value = window.CinePulseNative?.getInstalledVersion?.();
    if (value) {
      const parsed = JSON.parse(value);
      if (Number(parsed.versionCode) > 0) return parsed;
    }
    if (isNativeAndroidApp()) {
      const info = await App.getInfo();
      return { version: info.version, versionCode: Number(info.build) };
    }
  } catch (_) {}
  return { version: CURRENT_APP_VERSION, versionCode: CURRENT_VERSION_CODE };
}

function readAndroidCanInstall() {
  try {
    const raw = window.CinePulseNative?.getPermissionStatus?.();
    if (raw) {
      const parsed = JSON.parse(raw);
      return parsed.canInstallApk !== false;
    }
  } catch (_) {}
  return true;
}

function ensureUpdateModalStyles() {
  if (document.getElementById('cp-update-center-styles')) return;
  const style = document.createElement('style');
  style.id = 'cp-update-center-styles';
  style.textContent = `
    .cp-upd-overlay {
      position: fixed;
      inset: 0;
      z-index: 999999;
      background: rgba(6, 9, 14, 0.88);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 18px;
    }
    .cp-upd-card {
      width: min(470px, 100%);
      max-height: calc(100vh - 36px);
      overflow-y: auto;
      background: #0d1018;
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 22px;
      padding: 24px 22px 20px;
      color: #f8fafc;
      box-shadow: 0 24px 72px rgba(0, 0, 0, 0.72);
    }
    .cp-upd-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 14px;
    }
    .cp-upd-platform-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-radius: 999px;
      background: rgba(223, 255, 118, 0.12);
      border: 1px solid rgba(223, 255, 118, 0.28);
      color: #dfff76;
      font-size: 11px;
      font-weight: 750;
      letter-spacing: 0.05em;
      text-transform: uppercase;
    }
    .cp-upd-close {
      width: 34px;
      height: 34px;
      border-radius: 10px;
      border: 1px solid rgba(255, 255, 255, 0.1);
      background: rgba(255, 255, 255, 0.04);
      color: #94a3b8;
      display: grid;
      place-items: center;
      cursor: pointer;
    }
    .cp-upd-title {
      margin: 0 0 6px;
      font-size: 20px;
      font-weight: 800;
      letter-spacing: -0.02em;
      color: #ffffff;
    }
    .cp-upd-subtitle {
      margin: 0 0 14px;
      font-size: 13px;
      color: #94a3b8;
      line-height: 1.45;
    }
    .cp-upd-versions {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      margin-bottom: 14px;
    }
    .cp-upd-ver-pill {
      font-size: 12px;
      font-weight: 700;
      padding: 5px 10px;
      border-radius: 9px;
      background: #141925;
      border: 1px solid rgba(255, 255, 255, 0.08);
      color: #cbd5e1;
    }
    .cp-upd-ver-pill.is-new {
      background: rgba(16, 185, 129, 0.14);
      border-color: rgba(16, 185, 129, 0.35);
      color: #34d399;
    }
    .cp-upd-notes {
      background: #111520;
      border: 1px solid rgba(255, 255, 255, 0.07);
      border-radius: 14px;
      padding: 12px 14px;
      margin-bottom: 14px;
      max-height: 150px;
      overflow-y: auto;
    }
    .cp-upd-notes-label {
      font-size: 11px;
      font-weight: 700;
      color: #94a3b8;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      margin-bottom: 6px;
    }
    .cp-upd-notes ul {
      margin: 0;
      padding-left: 16px;
      font-size: 12.5px;
      color: #cbd5e1;
      line-height: 1.5;
    }
    .cp-upd-notes li + li {
      margin-top: 4px;
    }
    .cp-upd-perm-warn {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 11px 13px;
      border-radius: 13px;
      background: rgba(245, 158, 11, 0.1);
      border: 1px solid rgba(245, 158, 11, 0.28);
      color: #fde68a;
      font-size: 12px;
      line-height: 1.4;
      margin-bottom: 14px;
    }
    .cp-upd-perm-warn button {
      padding: 7px 11px;
      border-radius: 9px;
      border: 1px solid rgba(245, 158, 11, 0.45);
      background: rgba(245, 158, 11, 0.18);
      color: #fbbf24;
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .cp-upd-progress {
      padding: 12px 14px;
      border-radius: 13px;
      background: #131824;
      border: 1px solid rgba(223, 255, 118, 0.22);
      margin-bottom: 14px;
    }
    .cp-upd-progress-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      font-size: 12.5px;
      font-weight: 700;
      color: #f1f5f9;
      margin-bottom: 8px;
    }
    .cp-upd-progress-track {
      height: 8px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
      overflow: hidden;
    }
    .cp-upd-progress-fill {
      height: 100%;
      width: 0%;
      border-radius: 999px;
      background: linear-gradient(90deg, #a3e635, #dfff76);
      transition: width 180ms ease;
    }
    .cp-upd-actions {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .cp-upd-btn-primary {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      width: 100%;
      padding: 12px 16px;
      border-radius: 13px;
      border: 0;
      background: #dfff76;
      color: #0b0e14;
      font-size: 14px;
      font-weight: 800;
      cursor: pointer;
      text-decoration: none;
    }
    .cp-upd-btn-primary:disabled {
      opacity: 0.6;
      cursor: default;
    }
    .cp-upd-btn-secondary {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 7px;
      width: 100%;
      padding: 10px 14px;
      border-radius: 12px;
      border: 1px solid rgba(255, 255, 255, 0.12);
      background: rgba(255, 255, 255, 0.04);
      color: #cbd5e1;
      font-size: 13px;
      font-weight: 650;
      cursor: pointer;
      text-decoration: none;
    }
    .cp-upd-btn-ghost {
      background: transparent;
      border: 0;
      color: #7c8798;
      font-size: 12.5px;
      font-weight: 600;
      padding: 6px;
      cursor: pointer;
    }
  `;
  document.head.appendChild(style);
}

/**
 * Unified Sürüm & Güncelleme Merkezi Modal (Android APK + PC Desktop)
 */
export function showUpdateModal(updateInfo = {}, options = {}) {
  const {
    isUpToDate = false,
    installed = null,
    desktopMeta = null,
    checkError = ''
  } = options;

  const existing = document.getElementById('cinepulse-update-modal');
  if (existing) existing.remove();

  ensureUpdateModalStyles();

  const isAndroid = isNativeAndroidApp();
  const isDesktop = isDesktopApp();
  const platformLabel = isAndroid
    ? 'Android APK'
    : isDesktop
      ? (desktopMeta?.platform === 'win32' ? 'Windows Masaüstü' : 'Linux Masaüstü')
      : 'CinePulse Sürümü';

  const currentVersion = installed?.version || CURRENT_APP_VERSION;
  const targetVersion = updateInfo?.version || currentVersion;
  const directApkUrl = updateInfo?.githubDownloadUrl || updateInfo?.downloadUrl || FALLBACK_APK_URL;
  const releaseNotes = String(updateInfo?.releaseNotes || '').trim();

  const notesHTML = releaseNotes
    ? releaseNotes
      .split('\n')
      .filter(Boolean)
      .map((line) => `<li>${escapeText(line.replace(/^[•\-\*]\s*/, ''))}</li>`)
      .join('')
    : '<li>Performans iyileştirmeleri, yeni akış kaynakları ve kararlılık güncellemeleri.</li>';

  const modal = document.createElement('div');
  modal.id = 'cinepulse-update-modal';
  modal.className = 'cp-upd-overlay';

  let canInstallApk = isAndroid ? readAndroidCanInstall() : true;
  let desktopProgressUnsub = null;

  const cleanup = () => {
    try { desktopProgressUnsub?.(); } catch (_) {}
    desktopProgressUnsub = null;
    if (window.__cpActiveApkUpdateProgress === onProgressEvent) {
      window.__cpActiveApkUpdateProgress = null;
    }
    if (window.__cpActiveUpdatePermRefresh === onPermRefresh) {
      window.__cpActiveUpdatePermRefresh = null;
    }
    modal.remove();
  };

  modal.innerHTML = `
    <div class="cp-upd-card" role="dialog" aria-modal="true" aria-labelledby="cp-upd-heading">
      <div class="cp-upd-top">
        <span class="cp-upd-platform-pill">
          <i data-lucide="${isAndroid ? 'smartphone' : 'monitor'}" style="width:13px;height:13px;"></i>
          <span>${escapeText(platformLabel)}</span>
        </span>
        <button type="button" class="cp-upd-close" id="btn-upd-close" aria-label="Kapat">
          <i data-lucide="x" style="width:16px;height:16px;"></i>
        </button>
      </div>

      <h2 class="cp-upd-title" id="cp-upd-heading">
        ${checkError
          ? 'Sürüm Kontrol Edilemedi'
          : isUpToDate
            ? 'CinePulse Güncel'
            : escapeText(updateInfo?.title || `CinePulse v${targetVersion} Hazır`)}
      </h2>

      <p class="cp-upd-subtitle">
        ${checkError
          ? escapeText(checkError)
          : isUpToDate
            ? 'Şu anda en güncel sürümü kullanıyorsunuz. İsterseniz yeniden denetleyebilirsiniz.'
            : isAndroid
              ? 'Yeni sürüm uygulama içinden indirilir ve bittiğinde APK kurulum ekranı doğrudan açılır.'
              : 'Yeni masaüstü kurulum paketi SHA-256 doğrulamasıyla indirilir ve kurucu başlatılır.'}
      </p>

      <div class="cp-upd-versions">
        <span class="cp-upd-ver-pill">Mevcut: v${escapeText(currentVersion)}</span>
        ${!isUpToDate && !checkError ? `
          <span class="cp-upd-ver-pill is-new">Yeni: v${escapeText(targetVersion)}</span>
        ` : ''}
      </div>

      ${(!isUpToDate && !checkError) || releaseNotes ? `
        <div class="cp-upd-notes">
          <div class="cp-upd-notes-label">Sürüm Notları</div>
          <ul>${notesHTML}</ul>
        </div>
      ` : ''}

      <div class="cp-upd-perm-warn" id="cp-upd-apk-perm-warn" ${isAndroid && !isUpToDate && !canInstallApk ? '' : 'hidden'}>
        <span>APK kurulumunu otomatik açmak için bilinmeyen kaynak yükleme izni gerekiyor.</span>
        <button type="button" id="btn-upd-grant-install">İzni Aç</button>
      </div>

      <div class="cp-upd-progress" id="cp-upd-progress-wrap" hidden>
        <div class="cp-upd-progress-head">
          <span id="cp-upd-progress-status">Hazırlanıyor...</span>
          <span id="cp-upd-progress-meta">%0</span>
        </div>
        <div class="cp-upd-progress-track">
          <div class="cp-upd-progress-fill" id="cp-upd-progress-fill"></div>
        </div>
      </div>

      <div class="cp-upd-actions">
        ${!isUpToDate && !checkError ? `
          <button type="button" class="cp-upd-btn-primary" id="btn-update-download">
            <i data-lucide="download" style="width:17px;height:17px;"></i>
            <span>${isAndroid ? 'İndir ve Kur (APK)' : isDesktop ? 'İndir ve Kur (Masaüstü)' : 'Sürümü İndir'}</span>
          </button>
          <button type="button" class="cp-upd-btn-primary" id="btn-update-open-apk" hidden>
            <i data-lucide="package-check" style="width:17px;height:17px;"></i>
            <span>APK Kurulumunu Aç</span>
          </button>
          ${isDesktop ? `
            <button type="button" class="cp-upd-btn-secondary" id="btn-update-release-page">
              <i data-lucide="external-link" style="width:15px;height:15px;"></i>
              <span>GitHub Sürüm Sayfasını Aç</span>
            </button>
          ` : `
            <a class="cp-upd-btn-secondary" id="btn-update-github" href="${escapeText(directApkUrl)}" target="_blank" rel="noopener noreferrer">
              <i data-lucide="external-link" style="width:15px;height:15px;"></i>
              <span>Tarayıcı ile İndir (Yedek)</span>
            </a>
          `}
          ${!updateInfo?.mandatory ? `
            <button type="button" class="cp-upd-btn-ghost" id="btn-update-later">Daha Sonra Hatırlat</button>
          ` : ''}
        ` : `
          <button type="button" class="cp-upd-btn-primary" id="btn-update-recheck">
            <i data-lucide="refresh-cw" style="width:16px;height:16px;"></i>
            <span>Yeniden Denetle</span>
          </button>
          ${isDesktop ? `
            <button type="button" class="cp-upd-btn-secondary" id="btn-update-release-page">
              <i data-lucide="external-link" style="width:15px;height:15px;"></i>
              <span>GitHub Sürüm Sayfası</span>
            </button>
          ` : ''}
        `}
      </div>
    </div>
  `;

  document.body.appendChild(modal);
  renderIcons(modal);

  const progressWrap = modal.querySelector('#cp-upd-progress-wrap');
  const progressStatus = modal.querySelector('#cp-upd-progress-status');
  const progressMeta = modal.querySelector('#cp-upd-progress-meta');
  const progressFill = modal.querySelector('#cp-upd-progress-fill');
  const downloadBtn = modal.querySelector('#btn-update-download');
  const openApkBtn = modal.querySelector('#btn-update-open-apk');
  const permWarn = modal.querySelector('#cp-upd-apk-perm-warn');

  function applyProgress(raw) {
    let p = raw;
    if (typeof raw === 'string') {
      try { p = JSON.parse(raw); } catch (_) { return; }
    }
    if (!p || !modal.isConnected) return;
    if (progressWrap) progressWrap.hidden = false;
    const pct = Math.max(0, Math.min(100, Number(p.percent) || 0));
    if (progressFill) progressFill.style.width = `${pct}%`;
    if (progressStatus) progressStatus.textContent = p.message || 'İndiriliyor...';
    if (progressMeta) {
      progressMeta.textContent = Number(p.totalBytes) > 0
        ? `${formatMb(p.downloadedBytes)} / ${formatMb(p.totalBytes)} · %${pct}`
        : `%${pct}`;
    }

    if (p.status === 'ready' || p.status === 'needs-permission') {
      if (isAndroid && openApkBtn) {
        openApkBtn.hidden = false;
      }
      if (downloadBtn) {
        downloadBtn.disabled = false;
        downloadBtn.hidden = isAndroid;
      }
    } else if (p.status === 'error') {
      if (downloadBtn) downloadBtn.disabled = false;
    }
  }

  function onProgressEvent(payload) {
    applyProgress(payload);
  }

  function onPermRefresh() {
    if (!isAndroid || !modal.isConnected) return;
    canInstallApk = readAndroidCanInstall();
    if (permWarn) permWarn.hidden = isUpToDate || canInstallApk;
  }

  window.__cpActiveApkUpdateProgress = onProgressEvent;
  if (!window.__cpApkUpdateProgressBound) {
    window.__cpApkUpdateProgressBound = true;
    window.__cpApkUpdateProgress = (payload) => {
      try { window.__cpActiveApkUpdateProgress?.(payload); } catch (_) {}
    };
  }

  window.__cpActiveUpdatePermRefresh = onPermRefresh;
  if (!window.__cpPermBridgeBound) {
    window.__cpPermBridgeBound = true;
    window.__cpPermissionsChanged = () => {
      try { window.__cpActivePermListener?.(); } catch (_) {}
      try { window.__cpActiveUpdatePermRefresh?.(); } catch (_) {}
    };
  } else {
    const prevChanged = window.__cpPermissionsChanged;
    window.__cpPermissionsChanged = () => {
      try { prevChanged?.(); } catch (_) {}
      try { window.__cpActiveUpdatePermRefresh?.(); } catch (_) {}
    };
  }

  if (isDesktop && typeof window.CinePulseDesktop?.onUpdateProgress === 'function') {
    desktopProgressUnsub = window.CinePulseDesktop.onUpdateProgress(onProgressEvent);
  }

  modal.querySelector('#btn-upd-close')?.addEventListener('click', cleanup);
  modal.querySelector('#btn-update-later')?.addEventListener('click', cleanup);
  modal.addEventListener('click', (e) => {
    if (e.target === modal && !updateInfo?.mandatory) cleanup();
  });

  modal.querySelector('#btn-upd-grant-install')?.addEventListener('click', () => {
    try { window.CinePulseNative?.requestInstallPermission?.(); } catch (_) {}
  });

  openApkBtn?.addEventListener('click', () => {
    const opened = window.CinePulseNative?.openPendingApkInstall?.();
    if (!opened) {
      showToast('Kurulum izni onaylandıktan sonra tekrar dokunun.', 'info');
    }
  });

  modal.querySelector('#btn-update-release-page')?.addEventListener('click', () => {
    try { window.CinePulseDesktop?.openReleasePage?.(); } catch (_) {}
  });

  modal.querySelector('#btn-update-recheck')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    cleanup();
    await checkForAppUpdates({ manual: true });
  });

  downloadBtn?.addEventListener('click', async () => {
    if (isAndroid) {
      downloadBtn.disabled = true;
      applyProgress({ status: 'downloading', percent: 2, downloadedBytes: 0, totalBytes: 0, message: 'APK indiriliyor...' });
      if (window.CinePulseNative?.downloadApkYeni || window.CinePulseNative?.downloadApk) {
        try {
          const res = window.CinePulseNative.downloadApkYeni
            ? window.CinePulseNative.downloadApkYeni(directApkUrl, 'cinepulse.apk')
            : window.CinePulseNative.downloadApk(directApkUrl);
          if (typeof res === 'string' && res.startsWith('ERR:')) {
            throw new Error(res.slice(4) || 'APK indirilemedi');
          }
          showToast('APK indiriliyor; tamamlanınca kurulum açılır.', 'info');
          return;
        } catch (err) {
          applyProgress({ status: 'error', percent: 0, downloadedBytes: 0, totalBytes: 0, message: err?.message || 'İndirme başarısız.' });
          showToast(err?.message || 'APK indirilemedi.', 'error');
          return;
        }
      }
      window.open(directApkUrl, '_system');
      return;
    }

    if (isDesktop && window.CinePulseDesktop?.downloadAndInstallUpdate) {
      if (!desktopMeta?.platformUrl || !desktopMeta?.expectedSha) {
        showToast('Bu sürüm için otomatik masaüstü kurulum paketi tanımlı değil; sürüm sayfasını açabilirsiniz.', 'info');
        return;
      }
      downloadBtn.disabled = true;
      applyProgress({ status: 'downloading', percent: 2, downloadedBytes: 0, totalBytes: 0, message: 'Kurulum paketi indiriliyor...' });
      const res = await window.CinePulseDesktop.downloadAndInstallUpdate({
        url: desktopMeta.platformUrl,
        expectedSha: desktopMeta.expectedSha,
        version: targetVersion
      });
      if (!res?.ok) {
        applyProgress({ status: 'error', percent: 0, downloadedBytes: 0, totalBytes: 0, message: res?.error || 'Kurulum başarısız.' });
        showToast(res?.error || 'Güncelleme indirilemedi.', 'error');
        return;
      }
      if (res.state === 'installing') {
        showToast('Kurulum başlatılıyor...', 'success');
      } else {
        showToast('Güncelleme paketi indirildi.', 'success');
        cleanup();
      }
      return;
    }

    window.location.assign(directApkUrl);
  });

  modal.querySelector('#btn-update-github')?.addEventListener('click', (e) => {
    if (isAndroid) {
      e.preventDefault();
      try {
        window.open(directApkUrl, '_system');
      } catch (_) {
        window.location.href = directApkUrl;
      }
    }
  });
}

/**
 * Fetches latest version and opens the Update Center modal when needed
 */
export async function checkForAppUpdates({ manual = false } = {}) {
  if (updateCheckPromise) return updateCheckPromise;
  if (!manual && Date.now() - lastSuccessfulUpdateCheck < UPDATE_CHECK_COOLDOWN_MS) return null;

  updateCheckPromise = performUpdateCheck({ manual }).finally(() => {
    updateCheckPromise = null;
  });
  return updateCheckPromise;
}

async function performUpdateCheck({ manual }) {
  try {
    if (isDesktopApp() && window.CinePulseDesktop?.fetchUpdateManifest) {
      const res = await window.CinePulseDesktop.fetchUpdateManifest();
      if (!res?.ok || !res.manifest) {
        if (manual) {
          showUpdateModal({}, {
            isUpToDate: true,
            installed: res?.installed || { version: CURRENT_APP_VERSION, versionCode: CURRENT_VERSION_CODE },
            desktopMeta: { platform: res?.platform || 'win32' },
            checkError: res?.error || 'Güncelleme sunucusuna şu anda ulaşılamıyor.'
          });
        }
        return null;
      }
      lastSuccessfulUpdateCheck = Date.now();
      const desktopMeta = {
        platform: res.platform,
        isAppImage: res.isAppImage,
        platformUrl: res.platformUrl,
        expectedSha: res.expectedSha
      };
      if (res.updateAvailable) {
        if (manual) {
          showUpdateModal(res.manifest, { isUpToDate: false, installed: res.installed, desktopMeta });
        } else {
          showToast(`Yeni masaüstü sürümü hazır: v${res.manifest.version}`, 'info');
        }
        return res.manifest;
      }
      if (manual) {
        showUpdateModal(res.manifest, { isUpToDate: true, installed: res.installed, desktopMeta });
      }
      return null;
    }

    const res = await fetch(`${REMOTE_VERSION_URL}?_t=${Date.now()}`, {
      signal: AbortSignal.timeout(6000),
      cache: 'no-store'
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data?.version) throw new Error('Sürüm bilgisi eksik');
    lastSuccessfulUpdateCheck = Date.now();

    const installed = await installedAppVersion();
    if (shouldOfferUpdate(data, installed)) {
      showUpdateModal(data, { isUpToDate: false, installed });
      return data;
    }
    if (manual) {
      showUpdateModal(data, { isUpToDate: true, installed });
    }
    return null;
  } catch (err) {
    if (manual) {
      const installed = await installedAppVersion();
      showUpdateModal({}, {
        isUpToDate: true,
        installed,
        checkError: 'Güncelleme sunucusuna erişilemedi. İnternet bağlantınızı kontrol edin.'
      });
    }
    return null;
  }
}

/**
 * Initializes automatic background update checks on app launch
 */
export function initAppUpdater() {
  if (typeof window === 'undefined' || automaticChecksInitialized) return;
  automaticChecksInitialized = true;

  let retryTimer = null;
  let retryIndex = 0;
  const retryDelays = [0, 5000, 15000, 30000];
  const runCheck = async () => {
    if (lastSuccessfulUpdateCheck && Date.now() - lastSuccessfulUpdateCheck < UPDATE_CHECK_COOLDOWN_MS) return;
    const previousSuccess = lastSuccessfulUpdateCheck;
    await checkForAppUpdates({ manual: false });
    if (!lastSuccessfulUpdateCheck || lastSuccessfulUpdateCheck === previousSuccess) {
      if (retryIndex < retryDelays.length) {
        retryTimer = window.setTimeout(runCheck, retryDelays[retryIndex++]);
      }
    } else {
      retryIndex = retryDelays.length;
    }
  };

  retryTimer = window.setTimeout(runCheck, 2500);

  try {
    App.addListener('appStateChange', ({ isActive }) => {
      if (!isActive) return;
      if (retryTimer) window.clearTimeout(retryTimer);
      retryIndex = 0;
      retryTimer = window.setTimeout(runCheck, 1200);
    });
  } catch (_) {}

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (retryTimer) window.clearTimeout(retryTimer);
    retryIndex = 0;
    retryTimer = window.setTimeout(runCheck, 1200);
  });
}
