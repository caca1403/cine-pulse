/* ==========================================================================
   CinePulse V4 — Cihazlar Arası Canlı Eşitleme Modalı (Karekod + P2P Kod)
   Hesap veya harici bulut olmadan, karekod okutarak veya 8 haneli kodla
   iki cihazı doğrudan birbirine bağlar ve koparana kadar anlık eşitler.
   ========================================================================== */

import { renderIcons } from '../../services/kabuk/icons.js';
import { showToast } from '../ui/Toast.js';
import {
  getDeviceSyncStatus,
  generatePairCode,
  normalizePairCode,
  buildPairQrSvg,
  startDeviceSync,
  triggerManualDeviceSync,
  disconnectDeviceSync,
} from '../../services/altyapi/deviceSyncService.js';
import { getWatchHistory, getFavorites, getWatchlist } from '../../services/altyapi/storage.js';

function ensureStyles() {
  if (document.getElementById('cp-dsync-styles')) return;
  const st = document.createElement('style');
  st.id = 'cp-dsync-styles';
  st.textContent = `
    .dsync-backdrop {
      position: fixed; inset: 0; z-index: 12500;
      display: flex; align-items: center; justify-content: center; padding: 20px;
      background: rgba(5, 7, 11, 0.84); backdrop-filter: blur(18px);
    }
    .dsync-dialog {
      position: relative; width: min(760px, 100%); max-height: 90vh; overflow-y: auto;
      border-radius: 22px; padding: 26px 28px; color: #f3f6fb;
      background: linear-gradient(180deg, rgba(16, 19, 27, 0.98), rgba(10, 12, 18, 0.99));
      border: 1px solid rgba(255, 255, 255, 0.12);
      box-shadow: 0 32px 90px rgba(0, 0, 0, 0.88);
    }
    .dsync-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 18px; }
    .dsync-head h2 { margin: 0; font-size: 1.4rem; font-weight: 800; color: #fff; }
    .dsync-head p { margin: 4px 0 0; font-size: 13px; color: rgba(226, 232, 240, 0.62); }
    .dsync-close {
      width: 36px; height: 36px; border-radius: 999px; border: 1px solid rgba(255,255,255,0.14);
      background: rgba(255,255,255,0.06); color: #e2e8f0; cursor: pointer;
      display: inline-flex; align-items: center; justify-content: center;
    }
    .dsync-close:hover { background: rgba(255,255,255,0.16); }
    .dsync-status-banner {
      display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap;
      padding: 13px 16px; border-radius: 14px; margin-bottom: 18px;
      background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.09);
    }
    .dsync-status-banner.is-live { background: rgba(74, 222, 128, 0.1); border-color: rgba(74, 222, 128, 0.35); }
    .dsync-dot { width: 9px; height: 9px; border-radius: 999px; display: inline-block; margin-right: 8px; background: #94a3b8; }
    .dsync-status-banner.is-live .dsync-dot { background: #4ade80; box-shadow: 0 0 10px #4ade80; }
    .dsync-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; }
    .dsync-card {
      padding: 18px; border-radius: 16px; background: rgba(255,255,255,0.03);
      border: 1px solid rgba(255,255,255,0.08); display: flex; flex-direction: column; gap: 12px;
    }
    .dsync-card h3 { margin: 0; font-size: 14.5px; font-weight: 800; color: #fff; }
    .dsync-qr-box {
      width: 176px; height: 176px; margin: 4px auto; padding: 10px; border-radius: 14px;
      background: #ffffff; display: flex; align-items: center; justify-content: center;
    }
    .dsync-qr-box svg { width: 100%; height: 100%; display: block; }
    .dsync-code-pill {
      text-align: center; padding: 10px 14px; border-radius: 12px; cursor: pointer;
      background: rgba(223, 255, 118, 0.12); border: 1px solid rgba(223, 255, 118, 0.35);
      color: #dfff76; font-size: 1.35rem; font-weight: 900; letter-spacing: 0.12em;
    }
    .dsync-input {
      width: 100%; padding: 12px 14px; border-radius: 12px; text-transform: uppercase;
      border: 1px solid rgba(255,255,255,0.16); background: rgba(0,0,0,0.35);
      color: #fff; font-size: 16px; font-weight: 800; letter-spacing: 0.1em; text-align: center;
      box-sizing: border-box;
    }
    .dsync-btn {
      padding: 11px 16px; border-radius: 12px; border: 0; font-size: 13.5px; font-weight: 800;
      cursor: pointer; display: inline-flex; align-items: center; justify-content: center; gap: 8px;
    }
    .dsync-btn-lime { background: #dfff76; color: #090b10; }
    .dsync-btn-ghost { background: rgba(255,255,255,0.08); color: #f8fafc; border: 1px solid rgba(255,255,255,0.14); }
    .dsync-btn-danger { background: rgba(239, 68, 68, 0.16); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.35); }
    .dsync-stats { display: flex; gap: 10px; font-size: 12px; color: rgba(226,232,240,0.72); flex-wrap: wrap; }
    @media (max-width: 680px) { .dsync-grid { grid-template-columns: 1fr; } }
  `;
  document.head.appendChild(st);
}

function formatTime(ts) {
  if (!ts) return 'Henüz yok';
  try {
    return new Date(ts).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch (_) {
    return 'Az önce';
  }
}

export function openDeviceSyncModal() {
  ensureStyles();
  const existing = document.getElementById('device-sync-modal');
  if (existing) existing.remove();

  let draftCode = getDeviceSyncStatus().code || generatePairCode();

  const overlay = document.createElement('div');
  overlay.id = 'device-sync-modal';
  overlay.className = 'dsync-backdrop';
  document.body.appendChild(overlay);

  const close = () => {
    window.removeEventListener('cinepulse_device_sync_changed', render);
    window.removeEventListener('keydown', onKey);
    overlay.remove();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  window.addEventListener('keydown', onKey);

  const render = () => {
    if (!document.body.contains(overlay)) return;
    const st = getDeviceSyncStatus();
    const activeCode = st.code || draftCode;
    const qrSvg = buildPairQrSvg(activeCode);
    const histCount = getWatchHistory().length;
    const favCount = getFavorites().length;
    const wlCount = getWatchlist().length;

    const statusText = st.liveConnected
      ? `Canlı Bağlı · ${st.peerName || 'Diğer Cihaz'} (${st.peerCount} cihaz)`
      : st.paired
        ? `Eşleşmiş (${st.code}) · Diğer cihaz açıldığında otomatik bağlanır`
        : 'Henüz başka bir cihazla eşleşmedi';

    overlay.innerHTML = `
      <div class="dsync-dialog">
        <div class="dsync-head">
          <div>
            <h2>Cihazlar Arası Canlı Eşitleme</h2>
            <p>Hesap yok, harici bulut yok. Karekod okut veya kodu gir — koparana kadar iki cihaz anlık eşitlensin.</p>
          </div>
          <button class="dsync-close" data-act="close" aria-label="Kapat">
            <i data-lucide="x" style="width:18px;height:18px"></i>
          </button>
        </div>

        <div class="dsync-status-banner ${st.liveConnected ? 'is-live' : ''}">
          <div>
            <span class="dsync-dot"></span>
            <strong style="font-size:13.5px">${statusText}</strong>
          </div>
          <div style="font-size:12px;color:rgba(226,232,240,0.68)">
            Son eşitleme: <strong>${formatTime(st.lastSyncAt)}</strong>
          </div>
        </div>

        <div class="dsync-grid">
          <div class="dsync-card">
            <h3>1. Bu Cihazın Karekodu (${st.deviceName})</h3>
            <div class="dsync-qr-box">${qrSvg}</div>
            <div class="dsync-code-pill" data-act="copyCode" title="Kopyalamak için tıkla">${activeCode}</div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              ${!st.paired ? `<button class="dsync-btn dsync-btn-lime" style="flex:1" data-act="hostStart">Bu Kodla Bekle</button>` : ''}
              ${st.paired ? `<button class="dsync-btn dsync-btn-lime" style="flex:1" data-act="syncNow">Şimdi Eşitle</button>` : ''}
              <button class="dsync-btn dsync-btn-ghost" data-act="regenCode" title="Yeni Kod">Yeni Kod</button>
            </div>
          </div>

          <div class="dsync-card">
            <h3>2. Başka Bir Cihaza Bağlan</h3>
            <p style="margin:0;font-size:12.5px;line-height:1.5;color:rgba(226,232,240,0.68)">
              Diğer cihazdaki 8 haneli kodu buraya gir veya karekodu okut. İki cihaz P2P üzerinden doğrudan eşleşir; izleme geçmişi, favoriler ve listeler anlık senkron olur.
            </p>
            <input type="text" class="dsync-input" id="dsync-join-input" placeholder="ÖRN: AB12-CD34" maxlength="9" value="${st.paired ? st.code : ''}" />
            <button class="dsync-btn dsync-btn-lime" data-act="joinConnect">Eşleştir &amp; Canlı Bağlan</button>

            <div class="dsync-stats">
              <span>📺 ${histCount} geçmiş</span>
              <span>❤️ ${favCount} favori</span>
              <span>🔖 ${wlCount} liste</span>
            </div>

            ${st.paired ? `
              <button class="dsync-btn dsync-btn-danger" data-act="unpair" style="margin-top:auto">
                Bağlantıyı Kopar
              </button>
            ` : ''}
          </div>
        </div>
      </div>
    `;
    renderIcons(overlay);

    overlay.querySelector('[data-act="close"]')?.addEventListener('click', close);
    overlay.querySelector('[data-act="copyCode"]')?.addEventListener('click', () => {
      try { navigator.clipboard?.writeText(activeCode); } catch (_) {}
      showToast(`Eşleştirme kodu kopyalandı: ${activeCode}`, 'success');
    });
    overlay.querySelector('[data-act="regenCode"]')?.addEventListener('click', () => {
      if (st.paired) disconnectDeviceSync(true);
      draftCode = generatePairCode();
      render();
    });
    overlay.querySelector('[data-act="hostStart"]')?.addEventListener('click', async () => {
      await startDeviceSync(activeCode);
      showToast(`Diğer cihaz ${activeCode} koduyla bekleniyor...`, 'info');
      render();
    });
    overlay.querySelector('[data-act="syncNow"]')?.addEventListener('click', () => {
      const ok = triggerManualDeviceSync();
      showToast(ok ? 'Anlık eşitleme gönderildi.' : 'Diğer cihaz çevrimiçi olduğunda otomatik eşitlenecek.', ok ? 'success' : 'info');
    });
    overlay.querySelector('[data-act="joinConnect"]')?.addEventListener('click', async () => {
      const raw = overlay.querySelector('#dsync-join-input')?.value || '';
      const norm = normalizePairCode(raw);
      if (!norm) {
        showToast('Lütfen geçerli 8 haneli eşleştirme kodunu girin.', 'error');
        return;
      }
      await startDeviceSync(norm);
      showToast(`${norm} odasına canlı bağlanılıyor...`, 'success');
      render();
    });
    overlay.querySelector('[data-act="unpair"]')?.addEventListener('click', () => {
      disconnectDeviceSync(true);
      draftCode = generatePairCode();
      showToast('Cihaz eşleşmesi koparıldı.', 'info');
      render();
    });
  };

  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) close();
  });

  window.addEventListener('cinepulse_device_sync_changed', render);

  // Modal açıldığında zaten eşleşme yoksa otomatik host başlat ki kullanıcı sadece karekodu okutup geçsin!
  if (!getDeviceSyncStatus().paired) {
    startDeviceSync(draftCode).catch(() => {});
  }
  render();
}
