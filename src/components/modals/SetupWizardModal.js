/* ==========================================================================
   CinePulse Studio - İlk Kurulum & Optimizasyon Sihirbazı (Setup Wizard)
   Aura obsidian (#0b0d12) + lime (#dfff76) minimalist tasarım.
   Sistem tanılaması, menü/görünüm düzeni ve oynatma tercihlerini yapılandırır.
   ========================================================================== */

import { renderIcons } from '../../services/kabuk/icons.js';
import { showToast } from '../ui/Toast.js';
import {
  getUserSettings,
  saveUserSettings,
  normalizeBufferMb,
  normalizePreferredCategory,
  resumeEnabled
} from '../../services/altyapi/storage.js';
import { isDesktopApp } from '../../services/platform/platformBridge.js';
import { canUseDesktopSetup } from '../../services/kabuk/desktopSetupPolicy.js';
import { apiUrl } from '../../services/altyapi/apiOrigin.js';

let currentStep = 1;
const TOTAL_STEPS = 3;

let diagState = {
  python: { ok: false, version: 'Kontrol ediliyor…', path: '' },
  sidecar: { ok: false, port: null, latency: 0 },
  gpu: { ok: false, renderer: 'Kontrol ediliyor…' },
  network: { ok: false, ping: 0 },
  checking: false
};

function ensureWizardStyles() {
  if (typeof document === 'undefined' || document.getElementById('cp-setup-wizard-styles')) return;
  const style = document.createElement('style');
  style.id = 'cp-setup-wizard-styles';
  style.textContent = `
    #setup-wizard-modal.modal-backdrop {
      position: fixed;
      inset: 0;
      z-index: 10060;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px;
      background: rgba(5, 7, 11, 0.86);
      box-sizing: border-box;
    }
    #setup-wizard-modal.hidden {
      display: none !important;
    }
    .cp-wizard-shell {
      width: min(680px, 100%);
      max-height: min(90dvh, 760px);
      background: #0b0d12;
      color: #f3f6f8;
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 22px;
      box-shadow: 0 28px 80px rgba(0, 0, 0, 0.78);
      display: flex;
      flex-direction: column;
      overflow: hidden;
      animation: cpWizardIn 200ms cubic-bezier(0.22, 1, 0.36, 1);
    }
    @keyframes cpWizardIn {
      from { opacity: 0; transform: translateY(10px) scale(0.985); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
    .cp-wizard-header {
      padding: 22px 26px 18px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
    }
    .cp-wizard-brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .cp-wizard-brand-icon {
      width: 40px;
      height: 40px;
      border-radius: 12px;
      background: rgba(223, 255, 118, 0.12);
      border: 1px solid rgba(223, 255, 118, 0.25);
      color: #dfff76;
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .cp-wizard-brand-icon svg {
      width: 20px;
      height: 20px;
    }
    .cp-wizard-title {
      font-size: 18px;
      font-weight: 800;
      letter-spacing: -0.4px;
      color: #f8fafc;
    }
    .cp-wizard-subtitle {
      font-size: 12.5px;
      color: #8f9aa8;
      margin-top: 2px;
    }
    .cp-wizard-close {
      width: 34px;
      height: 34px;
      border-radius: 50%;
      border: 1px solid rgba(255, 255, 255, 0.08);
      background: rgba(255, 255, 255, 0.04);
      color: #9ba7b7;
      display: grid;
      place-items: center;
      cursor: pointer;
      flex-shrink: 0;
    }
    .cp-wizard-close:hover {
      background: rgba(255, 255, 255, 0.1);
      color: #ffffff;
    }
    .cp-wizard-steps {
      padding: 14px 26px;
      background: rgba(255, 255, 255, 0.015);
      border-bottom: 1px solid rgba(255, 255, 255, 0.07);
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 12.5px;
    }
    .cp-wizard-step-tab {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      color: #64748b;
      font-weight: 600;
      white-space: nowrap;
      transition: color 160ms ease;
    }
    .cp-wizard-step-tab.is-active {
      color: #dfff76;
      font-weight: 700;
    }
    .cp-wizard-step-tab.is-done {
      color: #34d399;
    }
    .cp-wizard-step-dot {
      width: 22px;
      height: 22px;
      border-radius: 50%;
      background: rgba(255, 255, 255, 0.08);
      color: #cbd5e1;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 11px;
      font-weight: 800;
    }
    .cp-wizard-step-tab.is-active .cp-wizard-step-dot {
      background: #dfff76;
      color: #0b0d12;
    }
    .cp-wizard-step-tab.is-done .cp-wizard-step-dot {
      background: #10b981;
      color: #0b0d12;
    }
    .cp-wizard-step-line {
      flex: 1;
      height: 2px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.08);
      transition: background-color 160ms ease;
    }
    .cp-wizard-step-line.is-done {
      background: #10b981;
    }
    .cp-wizard-body {
      padding: 24px 26px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 18px;
    }
    .cp-wizard-section-head h3 {
      margin: 0 0 4px;
      font-size: 16px;
      font-weight: 750;
      color: #f8fafc;
    }
    .cp-wizard-section-head p {
      margin: 0;
      font-size: 13px;
      color: #8f9aa8;
      line-height: 1.5;
    }
    .cp-wizard-diag-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .cp-wizard-card {
      background: #11151e;
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 14px;
      padding: 14px 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .cp-wizard-card-col {
      background: #11151e;
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 14px;
      padding: 14px 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .cp-wizard-card-left {
      display: flex;
      align-items: center;
      gap: 12px;
      min-width: 0;
    }
    .cp-wizard-diag-icon {
      width: 36px;
      height: 36px;
      border-radius: 10px;
      display: grid;
      place-items: center;
      flex-shrink: 0;
    }
    .cp-wizard-diag-icon svg {
      width: 18px;
      height: 18px;
    }
    .cp-wizard-card-title {
      font-size: 13.5px;
      font-weight: 650;
      color: #f1f5f9;
    }
    .cp-wizard-card-sub {
      font-size: 12px;
      color: #8f9aa8;
      margin-top: 2px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .cp-wizard-badge {
      font-size: 11.5px;
      font-weight: 650;
      padding: 4px 10px;
      border-radius: 999px;
      white-space: nowrap;
    }
    .cp-wizard-pill-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .cp-wizard-pill {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 8px 13px;
      border-radius: 10px;
      border: 1px solid rgba(255, 255, 255, 0.1);
      background: #161b26;
      color: #cbd5e1;
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      transition: border-color 140ms ease, background-color 140ms ease, color 140ms ease;
    }
    .cp-wizard-pill:hover {
      border-color: rgba(255, 255, 255, 0.25);
      color: #ffffff;
    }
    .cp-wizard-pill.active {
      border-color: rgba(223, 255, 118, 0.65);
      background: rgba(223, 255, 118, 0.14);
      color: #dfff76;
    }
    .cp-wizard-toggle-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }
    .cp-wizard-toggle-item {
      background: #11151e;
      border: 1px solid rgba(255, 255, 255, 0.08);
      border-radius: 12px;
      padding: 12px 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      cursor: pointer;
    }
    .cp-wizard-toggle-item span {
      font-size: 12.5px;
      font-weight: 600;
      color: #e2e8f0;
    }
    .cp-wizard-toggle-item input[type="checkbox"] {
      width: 17px;
      height: 17px;
      accent-color: #dfff76;
      cursor: pointer;
    }
    .cp-wizard-select {
      background: #161b26;
      color: #f8fafc;
      border: 1px solid rgba(255, 255, 255, 0.12);
      border-radius: 9px;
      padding: 7px 12px;
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
    }
    .cp-wizard-footer {
      padding: 16px 26px;
      border-top: 1px solid rgba(255, 255, 255, 0.08);
      background: #090b10;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .cp-wizard-btn-ghost {
      padding: 10px 16px;
      border-radius: 10px;
      background: transparent;
      border: 1px solid rgba(255, 255, 255, 0.12);
      color: #cbd5e1;
      font-family: inherit;
      font-size: 13px;
      font-weight: 650;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 7px;
    }
    .cp-wizard-btn-ghost:hover {
      background: rgba(255, 255, 255, 0.06);
      color: #ffffff;
    }
    .cp-wizard-btn-primary {
      padding: 10px 22px;
      border-radius: 10px;
      background: #dfff76;
      border: 1px solid #dfff76;
      color: #0b0d12;
      font-family: inherit;
      font-size: 13px;
      font-weight: 800;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 7px;
      margin-left: auto;
    }
    .cp-wizard-btn-primary:hover {
      background: #e9ff9b;
    }
    .cp-wizard-finish-box {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 18px;
      padding: 12px 0;
    }
    .cp-wizard-finish-check {
      width: 64px;
      height: 64px;
      border-radius: 50%;
      background: rgba(223, 255, 118, 0.14);
      border: 1px solid rgba(223, 255, 118, 0.45);
      color: #dfff76;
      display: grid;
      place-items: center;
    }
    .cp-wizard-finish-check svg {
      width: 30px;
      height: 30px;
    }
    .cp-wizard-summary-strip {
      width: 100%;
      max-width: 480px;
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
      padding: 14px;
      border-radius: 14px;
      background: #11151e;
      border: 1px solid rgba(255, 255, 255, 0.08);
    }
    .cp-wizard-summary-cell strong {
      display: block;
      font-size: 14px;
      color: #dfff76;
    }
    .cp-wizard-summary-cell span {
      display: block;
      font-size: 11.5px;
      color: #8f9aa8;
      margin-top: 2px;
    }
    @media (max-width: 620px) {
      #setup-wizard-modal.modal-backdrop {
        padding: 12px;
      }
      .cp-wizard-header,
      .cp-wizard-steps,
      .cp-wizard-body,
      .cp-wizard-footer {
        padding-left: 16px;
        padding-right: 16px;
      }
      .cp-wizard-toggle-grid {
        grid-template-columns: 1fr;
      }
      .cp-wizard-summary-strip {
        grid-template-columns: 1fr;
      }
    }
  `;
  document.head.appendChild(style);
}

function detectGpuInfo() {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
    if (!gl) return { ok: false, renderer: 'WebGL Desteklenmiyor' };
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    if (!debugInfo) return { ok: true, renderer: 'Standart Donanım Hızlandırıcı' };
    const renderer = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || 'Etkin Donanım';
    return { ok: true, renderer };
  } catch (_) {
    return { ok: false, renderer: 'GPU Bilgisi Alınamadı' };
  }
}

async function runSystemDiagnostics() {
  diagState.checking = true;
  diagState.gpu = detectGpuInfo();

  const t0 = performance.now();
  let sidecarPort = null;
  try {
    const healthUrl = apiUrl('/health');
    sidecarPort = Number(new URL(healthUrl).port) || null;
    const res = await fetch(healthUrl, { signal: AbortSignal.timeout(3000) });
    const t1 = performance.now();
    diagState.sidecar = res.ok
      ? { ok: true, port: sidecarPort, latency: Math.round(t1 - t0) }
      : { ok: false, port: sidecarPort, latency: 0 };
  } catch (error) {
    console.warn('[SetupWizard] Yerel medya ağ geçidi denetlenemedi:', error);
    diagState.sidecar = { ok: false, port: sidecarPort, latency: 0 };
  }

  if (typeof window !== 'undefined' && window.CinePulseDesktop?.getSystemInfo) {
    try {
      const info = await window.CinePulseDesktop.getSystemInfo();
      if (info && info.python) {
        diagState.python = {
          ok: info.python.available,
          version: info.python.version || (info.python.available ? 'Python 3 Hazır' : 'Bulunamadı'),
          path: info.python.bin || ''
        };
      }
      if (info && info.sidecar) {
        diagState.sidecar.ok = info.sidecar.alive;
      }
    } catch (_) {
      diagState.python = { ok: false, version: 'Sorgulanamadı', path: '' };
    }
  } else {
    diagState.python = {
      ok: diagState.sidecar.ok,
      version: diagState.sidecar.ok ? 'Yerel Servis Üzerinden Hazır' : 'Yerel Servis Bekleniyor',
      path: 'Sistem Yolu'
    };
  }

  const pingStart = performance.now();
  try {
    await fetch('https://api.themoviedb.org/3/configuration?api_key=4e44d9029b1270a757cddc766a1bcb63', {
      method: 'HEAD',
      signal: AbortSignal.timeout(4000)
    });
    diagState.network = { ok: true, ping: Math.round(performance.now() - pingStart) };
  } catch (_) {
    diagState.network = { ok: navigator.onLine, ping: 0 };
  }

  diagState.checking = false;
}

export function closeSetupWizardModal() {
  const container = document.getElementById('setup-wizard-modal');
  if (container) {
    container.classList.add('hidden');
    container.innerHTML = '';
  }
}

export async function openSetupWizardModal() {
  if (!canUseDesktopSetup(window.CinePulseDesktop, window.Capacitor)) {
    closeSetupWizardModal();
    return { opened: false, reason: 'desktop-only' };
  }
  ensureWizardStyles();

  let container = document.getElementById('setup-wizard-modal');
  if (!container) {
    container = document.createElement('div');
    container.id = 'setup-wizard-modal';
    container.className = 'modal-backdrop hidden';
    document.body.appendChild(container);
  }

  currentStep = 1;
  container.classList.remove('hidden');

  renderWizardShell();
  await runSystemDiagnostics();
  renderStepContent();
}

function renderWizardShell() {
  const container = document.getElementById('setup-wizard-modal');
  if (!container) return;

  container.innerHTML = `
    <div class="cp-wizard-shell" role="dialog" aria-modal="true" aria-label="CinePulse İlk Kurulum">
      <div class="cp-wizard-header">
        <div class="cp-wizard-brand">
          <div class="cp-wizard-brand-icon">
            <i data-lucide="sparkles" aria-hidden="true"></i>
          </div>
          <div>
            <div class="cp-wizard-title">CinePulse Aura Kurulumu</div>
            <div class="cp-wizard-subtitle">Sistem tanılaması, arayüz yerleşimi ve oynatma tercihleri</div>
          </div>
        </div>
        <button type="button" id="btn-wizard-close" class="cp-wizard-close" title="Kapat" aria-label="Kapat">
          <i data-lucide="x" aria-hidden="true"></i>
        </button>
      </div>

      <div class="cp-wizard-steps">
        <div class="cp-wizard-step-tab is-active" data-step="1">
          <span class="cp-wizard-step-dot">1</span>
          <span>Sistem</span>
        </div>
        <div class="cp-wizard-step-line" id="step-line-1"></div>
        <div class="cp-wizard-step-tab" data-step="2">
          <span class="cp-wizard-step-dot">2</span>
          <span>Görünüm &amp; Oynatma</span>
        </div>
        <div class="cp-wizard-step-line" id="step-line-2"></div>
        <div class="cp-wizard-step-tab" data-step="3">
          <span class="cp-wizard-step-dot">3</span>
          <span>Tamamla</span>
        </div>
      </div>

      <div id="wizard-step-body" class="cp-wizard-body"></div>

      <div class="cp-wizard-footer">
        <button type="button" id="btn-wizard-prev" class="cp-wizard-btn-ghost" style="display: none;">
          <i data-lucide="arrow-left" aria-hidden="true" style="width:15px;height:15px;"></i>
          <span>Geri</span>
        </button>
        <button type="button" id="btn-wizard-next" class="cp-wizard-btn-primary">
          <span>İleri</span>
          <i data-lucide="arrow-right" aria-hidden="true" style="width:15px;height:15px;"></i>
        </button>
      </div>
    </div>
  `;

  attachShellEvents();
  renderIcons(container);
}

function renderStepContent() {
  const body = document.getElementById('wizard-step-body');
  const prevBtn = document.getElementById('btn-wizard-prev');
  const nextBtn = document.getElementById('btn-wizard-next');
  if (!body) return;

  for (let s = 1; s <= TOTAL_STEPS; s++) {
    const tab = document.querySelector(`.cp-wizard-step-tab[data-step="${s}"]`);
    const line = document.getElementById(`step-line-${s}`);
    if (tab) {
      const circle = tab.querySelector('.cp-wizard-step-dot');
      tab.classList.toggle('is-done', s < currentStep);
      tab.classList.toggle('is-active', s === currentStep);
      if (circle) {
        circle.textContent = s < currentStep ? '✓' : String(s);
      }
    }
    if (line) {
      line.classList.toggle('is-done', s < currentStep);
    }
  }

  if (prevBtn) prevBtn.style.display = currentStep > 1 ? 'inline-flex' : 'none';
  if (nextBtn) {
    if (currentStep === TOTAL_STEPS) {
      nextBtn.innerHTML = `<i data-lucide="check" aria-hidden="true" style="width:15px;height:15px;"></i><span>Kurulumu Tamamla</span>`;
    } else {
      nextBtn.innerHTML = `<span>İleri</span><i data-lucide="arrow-right" aria-hidden="true" style="width:15px;height:15px;"></i>`;
    }
  }

  if (currentStep === 1) {
    body.innerHTML = renderStep1Requirements();
    attachStep1Events();
  } else if (currentStep === 2) {
    body.innerHTML = renderStep2Player();
    attachStep2PlayerEvents();
  } else {
    body.innerHTML = renderStep3Finish();
  }

  renderIcons(body.closest('.cp-wizard-shell') || document);
}

function renderStep1Requirements() {
  const py = diagState.python;
  const side = diagState.sidecar;
  const gpu = diagState.gpu;

  return `
    <div class="cp-wizard-section-head">
      <h3>1. Sistem &amp; Motor Tanılaması</h3>
      <p>Yerel medya köprüsü ve donanım hızlandırma durumu aşağıda doğrulanır.</p>
    </div>

    <div class="cp-wizard-diag-list">
      <div class="cp-wizard-card">
        <div class="cp-wizard-card-left">
          <div class="cp-wizard-diag-icon" style="background: ${side.ok ? 'rgba(16,185,129,0.14)' : 'rgba(239,68,68,0.14)'}; color: ${side.ok ? '#34d399' : '#f87171'};">
            <i data-lucide="${side.ok ? 'server' : 'server-off'}" aria-hidden="true"></i>
          </div>
          <div>
            <div class="cp-wizard-card-title">Medya Motoru (Port 4000)</div>
            <div class="cp-wizard-card-sub">HLS akış köprüsü &amp; yerel medya geçidi</div>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <span class="cp-wizard-badge" style="background:${side.ok ? 'rgba(16,185,129,0.14)' : 'rgba(239,68,68,0.14)'}; color:${side.ok ? '#34d399' : '#f87171'};">
            ${side.ok ? `Aktif (${side.latency}ms)` : 'Servis Kapalı'}
          </span>
          ${!side.ok && isDesktopApp() ? `<button type="button" id="btn-restart-sidecar" class="cp-wizard-btn-ghost" style="padding:5px 10px;font-size:11.5px;">Başlat</button>` : ''}
        </div>
      </div>

      <div class="cp-wizard-card">
        <div class="cp-wizard-card-left">
          <div class="cp-wizard-diag-icon" style="background: ${py.ok ? 'rgba(56,189,248,0.14)' : 'rgba(223,255,118,0.14)'}; color: ${py.ok ? '#38bdf8' : '#dfff76'};">
            <i data-lucide="code" aria-hidden="true"></i>
          </div>
          <div>
            <div class="cp-wizard-card-title">Python 3 Çözücü Çekirdeği</div>
            <div class="cp-wizard-card-sub">${py.version || 'Python tabanlı ayrıştırıcı çekirdeği'}</div>
          </div>
        </div>
        <span class="cp-wizard-badge" style="background:${py.ok ? 'rgba(16,185,129,0.14)' : 'rgba(223,255,118,0.14)'}; color:${py.ok ? '#34d399' : '#dfff76'};">
          ${py.ok ? 'Hazır' : 'Opsiyonel'}
        </span>
      </div>

      <div class="cp-wizard-card">
        <div class="cp-wizard-card-left" style="max-width:72%;">
          <div class="cp-wizard-diag-icon" style="background: ${gpu.ok ? 'rgba(168,85,247,0.14)' : 'rgba(100,116,139,0.14)'}; color: ${gpu.ok ? '#c084fc' : '#94a3b8'};">
            <i data-lucide="cpu" aria-hidden="true"></i>
          </div>
          <div style="min-width:0;">
            <div class="cp-wizard-card-title">Donanım &amp; GPU Hızlandırma</div>
            <div class="cp-wizard-card-sub">${gpu.renderer}</div>
          </div>
        </div>
        <span class="cp-wizard-badge" style="background:${gpu.ok ? 'rgba(16,185,129,0.14)' : 'rgba(100,116,139,0.14)'}; color:${gpu.ok ? '#34d399' : '#cbd5e1'};">
          ${gpu.ok ? 'Donanım İvmeli' : 'Yazılımsal'}
        </span>
      </div>

      <div class="cp-wizard-card">
        <div class="cp-wizard-card-left">
          <div class="cp-wizard-diag-icon" style="background: rgba(16,185,129,0.14); color: #34d399;">
            <i data-lucide="shield-check" aria-hidden="true"></i>
          </div>
          <div>
            <div class="cp-wizard-card-title">Uygulama İçi Doğrulama</div>
            <div class="cp-wizard-card-sub">Destekli kaynaklarda otomatik akış çözümleme</div>
          </div>
        </div>
        <span class="cp-wizard-badge" style="background:rgba(16,185,129,0.14); color:#34d399;">Hazır</span>
      </div>
    </div>

    <div style="display:flex;justify-content:flex-end;">
      <button type="button" id="btn-retest-diag" class="cp-wizard-btn-ghost" style="padding:7px 14px;font-size:12px;">
        <i data-lucide="refresh-cw" aria-hidden="true" style="width:13px;height:13px;"></i>
        <span>Yeniden Test Et</span>
      </button>
    </div>
  `;
}

function renderStep2Player() {
  const settings = getUserSettings();
  const navLayout = ['auto', 'rail', 'bottom', 'top'].includes(settings.navLayout) ? settings.navLayout : 'auto';
  const cardLayout = settings.cardLayout === 'landscape' ? 'landscape' : 'portrait';
  const preferredCat = (() => {
    try { return normalizePreferredCategory(localStorage.getItem('cp_preferred_category')); } catch (_) { return 'dubbed'; }
  })();
  const currentBufferSizeMb = (() => {
    try { return String(normalizeBufferMb(localStorage.getItem('cp_buffer_size_mb'), 300)); } catch (_) { return '300'; }
  })();
  const currentSubLang = (() => {
    try { return localStorage.getItem('cp_default_sub_lang') || 'tr'; } catch (_) { return 'tr'; }
  })();
  const isResumeOn = (() => {
    try { return resumeEnabled(localStorage.getItem('cp_resume_playback')); } catch (_) { return true; }
  })();
  const playerMode = (() => {
    try { return localStorage.getItem('cp_player_mode') || 'internal'; } catch (_) { return 'internal'; }
  })();

  return `
    <div class="cp-wizard-section-head">
      <h3>2. Görünüm &amp; Oynatma Tercihleri</h3>
      <p>Navigasyon düzeni, ses dili ve oynatıcı davranışını kişiselleştirin.</p>
    </div>

    <div class="cp-wizard-card-col">
      <div class="cp-wizard-card-title">Menü Düzeni</div>
      <div class="cp-wizard-pill-grid" role="radiogroup" aria-label="Menü düzeni">
        <button type="button" class="cp-wizard-pill ${navLayout === 'auto' ? 'active' : ''}" data-wiz-nav="auto">Otomatik</button>
        <button type="button" class="cp-wizard-pill ${navLayout === 'rail' ? 'active' : ''}" data-wiz-nav="rail">Sol Yan Menü</button>
        <button type="button" class="cp-wizard-pill ${navLayout === 'bottom' ? 'active' : ''}" data-wiz-nav="bottom">Alt Bar</button>
        <button type="button" class="cp-wizard-pill ${navLayout === 'top' ? 'active' : ''}" data-wiz-nav="top">Üst Bar</button>
      </div>
    </div>

    <div class="cp-wizard-toggle-grid">
      <div class="cp-wizard-card-col">
        <div class="cp-wizard-card-title">Varsayılan Ses Dili</div>
        <div class="cp-wizard-pill-grid" role="radiogroup" aria-label="Varsayılan ses dili">
          <button type="button" class="cp-wizard-pill ${preferredCat === 'dubbed' ? 'active' : ''}" data-wiz-audio="dubbed">Dublaj</button>
          <button type="button" class="cp-wizard-pill ${preferredCat === 'subtitled' ? 'active' : ''}" data-wiz-audio="subtitled">Altyazılı</button>
        </div>
      </div>

      <div class="cp-wizard-card-col">
        <div class="cp-wizard-card-title">Kart Görünümü</div>
        <div class="cp-wizard-pill-grid" role="radiogroup" aria-label="Kart görünümü">
          <button type="button" class="cp-wizard-pill ${cardLayout === 'portrait' ? 'active' : ''}" data-wiz-card="portrait">Dikey</button>
          <button type="button" class="cp-wizard-pill ${cardLayout === 'landscape' ? 'active' : ''}" data-wiz-card="landscape">Yatay</button>
        </div>
      </div>
    </div>

    <div class="cp-wizard-card">
      <div>
        <div class="cp-wizard-card-title">Varsayılan Oynatıcı Motoru</div>
        <div class="cp-wizard-card-sub">Dahili HLS.js veya harici sistem oynatıcısı</div>
      </div>
      <select id="opt_player_mode" class="cp-wizard-select">
        <option value="internal" ${playerMode !== 'external' ? 'selected' : ''}>Dahili Oynatıcı (Önerilen)</option>
        <option value="external" ${playerMode === 'external' ? 'selected' : ''}>Harici (MPV / VLC)</option>
      </select>
    </div>

    <div class="cp-wizard-card">
      <div>
        <div class="cp-wizard-card-title">Önbellek &amp; Tampon Boyutu</div>
        <div class="cp-wizard-card-sub">Takılmayı önleyen RAM akış tamponu</div>
      </div>
      <select id="opt_buffer_size" class="cp-wizard-select">
        <option value="128" ${currentBufferSizeMb === '128' ? 'selected' : ''}>128 MB (Hafif)</option>
        <option value="300" ${currentBufferSizeMb === '300' || !['128', '512'].includes(currentBufferSizeMb) ? 'selected' : ''}>300 MB (Dengeli)</option>
        <option value="512" ${currentBufferSizeMb === '512' ? 'selected' : ''}>512 MB (Yüksek)</option>
      </select>
    </div>

    <div class="cp-wizard-card">
      <div>
        <div class="cp-wizard-card-title">Varsayılan Altyazı Dili</div>
        <div class="cp-wizard-card-sub">Altyazılı içeriklerde otomatik seçilir</div>
      </div>
      <select id="opt_sub_lang" class="cp-wizard-select">
        <option value="tr" ${currentSubLang === 'tr' ? 'selected' : ''}>Türkçe</option>
        <option value="en" ${currentSubLang === 'en' ? 'selected' : ''}>İngilizce</option>
        <option value="off" ${currentSubLang === 'off' ? 'selected' : ''}>Kapalı</option>
      </select>
    </div>

    <div class="cp-wizard-toggle-grid">
      <label class="cp-wizard-toggle-item">
        <span>Otomatik Sonraki Bölüm</span>
        <input type="checkbox" id="opt_auto_next" ${settings.autoplayNext !== false ? 'checked' : ''} />
      </label>
      <label class="cp-wizard-toggle-item">
        <span>Kaldığı Yerden Devam</span>
        <input type="checkbox" id="opt_resume" ${isResumeOn ? 'checked' : ''} />
      </label>
    </div>

    <label class="cp-wizard-toggle-item">
      <span>Masaüstünde kartların üzerinde fragman önizlemesi</span>
      <input type="checkbox" id="opt_hover_previews" ${settings.hoverPreviewsEnabled === true ? 'checked' : ''} />
    </label>
  `;
}

function renderStep3Finish() {
  const settings = getUserSettings();
  const preferredCat = (() => {
    try { return normalizePreferredCategory(localStorage.getItem('cp_preferred_category')); } catch (_) { return 'dubbed'; }
  })();
  const layoutLabels = { auto: 'Otomatik', rail: 'Sol Yan Menü', bottom: 'Alt Bar', top: 'Üst Bar' };

  return `
    <div class="cp-wizard-finish-box">
      <div class="cp-wizard-finish-check">
        <i data-lucide="check" aria-hidden="true"></i>
      </div>

      <div>
        <h3 style="margin:0 0 6px;font-size:20px;font-weight:800;color:#f8fafc;">Kurulum Hazır!</h3>
        <p style="margin:0;font-size:13.5px;color:#8f9aa8;max-width:460px;line-height:1.55;">
          CinePulse Aura arayüzü ve medya motoru tercihlerinize göre yapılandırıldı. İstediğiniz zaman Ayarlar menüsünden değiştirebilirsiniz.
        </p>
      </div>

      <div class="cp-wizard-summary-strip">
        <div class="cp-wizard-summary-cell">
          <strong>${layoutLabels[settings.navLayout] || 'Otomatik'}</strong>
          <span>Menü Düzeni</span>
        </div>
        <div class="cp-wizard-summary-cell">
          <strong>${preferredCat === 'subtitled' ? 'Altyazılı' : 'Dublaj'}</strong>
          <span>Ses Tercihi</span>
        </div>
        <div class="cp-wizard-summary-cell">
          <strong>${diagState.gpu.ok ? 'GPU Etkin' : 'Yazılımsal'}</strong>
          <span>Donanım İvmesi</span>
        </div>
      </div>
    </div>
  `;
}

function attachShellEvents() {
  document.getElementById('btn-wizard-close')?.addEventListener('click', closeSetupWizardModal);

  document.getElementById('btn-wizard-prev')?.addEventListener('click', () => {
    if (currentStep > 1) {
      currentStep--;
      renderStepContent();
    }
  });

  document.getElementById('btn-wizard-next')?.addEventListener('click', () => {
    if (currentStep < TOTAL_STEPS) {
      currentStep++;
      renderStepContent();
    } else {
      try {
        localStorage.setItem('cp_setup_done_v1', 'true');
      } catch (_) {}
      showToast('CinePulse hazır! İyi seyirler.', 'success');
      closeSetupWizardModal();
    }
  });
}

function attachStep1Events() {
  document.getElementById('btn-retest-diag')?.addEventListener('click', async () => {
    showToast('Sistem tanılaması yenileniyor…', 'info');
    await runSystemDiagnostics();
    renderStepContent();
  });

  document.getElementById('btn-restart-sidecar')?.addEventListener('click', async () => {
    if (window.CinePulseDesktop?.restartSidecar) {
      showToast('Yerel servis yeniden başlatılıyor…', 'info');
      await window.CinePulseDesktop.restartSidecar();
      await runSystemDiagnostics();
      renderStepContent();
    }
  });
}

function attachStep2PlayerEvents() {
  document.querySelectorAll('[data-wiz-nav]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.getAttribute('data-wiz-nav') || 'auto';
      saveUserSettings({ navLayout: val });
      document.documentElement.dataset.navLayout = val;
      document.querySelectorAll('[data-wiz-nav]').forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  document.querySelectorAll('[data-wiz-audio]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = normalizePreferredCategory(btn.getAttribute('data-wiz-audio'));
      try { localStorage.setItem('cp_preferred_category', val); } catch (_) {}
      document.querySelectorAll('[data-wiz-audio]').forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  document.querySelectorAll('[data-wiz-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const val = btn.getAttribute('data-wiz-card') === 'landscape' ? 'landscape' : 'portrait';
      saveUserSettings({ cardLayout: val });
      document.documentElement.classList.toggle('cards-landscape', val === 'landscape');
      document.querySelectorAll('[data-wiz-card]').forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  document.getElementById('opt_player_mode')?.addEventListener('change', (e) => {
    try { localStorage.setItem('cp_player_mode', e.target.value === 'external' ? 'external' : 'internal'); } catch (_) {}
  });

  document.getElementById('opt_buffer_size')?.addEventListener('change', (e) => {
    try { localStorage.setItem('cp_buffer_size_mb', e.target.value); } catch (_) {}
  });

  document.getElementById('opt_sub_lang')?.addEventListener('change', (e) => {
    try { localStorage.setItem('cp_default_sub_lang', e.target.value); } catch (_) {}
  });

  document.getElementById('opt_auto_next')?.addEventListener('change', (e) => {
    try { localStorage.removeItem('cp_auto_next_episode'); } catch (_) {}
    saveUserSettings({ autoplayNext: e.target.checked === true });
  });

  document.getElementById('opt_resume')?.addEventListener('change', (e) => {
    try { localStorage.setItem('cp_resume_playback', e.target.checked ? 'true' : 'false'); } catch (_) {}
  });

  document.getElementById('opt_hover_previews')?.addEventListener('change', (e) => {
    saveUserSettings({ hoverPreviewsEnabled: e.target.checked === true });
  });
}
