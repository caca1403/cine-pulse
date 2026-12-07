import { renderIcons } from '../../services/kabuk/icons.js';
import { showToast } from '../ui/Toast.js';
import { showAppConfirm, showAppPrompt } from '../ui/AppDialog.js';
import * as traktService from '../../services/icerik/traktService.js';
import * as anilistService from '../../services/icerik/anilistService.js';
import {
  getWatchHistory,
  saveWatchProgress,
  saveBatchWatchProgress,
  getWatchlist,
  toggleWatchlist,
  isWatchlist,
  cleanTraktImportedHistory
} from '../../services/altyapi/storage.js';

let activeEscListener = null;

export function openTraktModal() {
  let modalContainer = document.getElementById('trakt-modal');
  if (!modalContainer) {
    modalContainer = document.createElement('div');
    modalContainer.id = 'trakt-modal';
    modalContainer.className = 'modal-backdrop';
    document.body.appendChild(modalContainer);
  }

  const previousFocus = document.activeElement;

  const render = (viewState = 'main', stateData = {}) => {
    const isConnected = traktService.isTraktConnected();
    const user = traktService.getStoredUser();
    const settings = traktService.getTraktSettings();
    const lastSyncTime = traktService.getLastSyncTime();
    const anilist = anilistService.anilistKimligi();

    let lastSyncStr = 'Henüz yapılmadı';
    if (lastSyncTime) {
      const d = new Date(lastSyncTime);
      lastSyncStr = `${d.toLocaleDateString('tr-TR')} ${d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}`;
    }

    if (viewState === 'connecting') {
      const { userCode, verificationUrl, expiresIn } = stateData;
      modalContainer.innerHTML = `
        <div class="data-modal-content trakt-dialog">
          <div class="data-modal-header" style="border-bottom: 1px solid rgba(237, 28, 36, 0.2);">
            <div style="display: flex; align-items: center; gap: 10px;">
              <div class="trakt-logo-badge">
                <i data-lucide="tv" style="width: 18px; height: 18px; color: #ed1c24;"></i>
              </div>
              <h2 class="data-modal-title" style="color: #fff;">Trakt.tv Cihaz Aktivasyonu</h2>
            </div>
            <button id="trakt-close-btn" class="btn-modal-close" title="Kapat (ESC)">
              <i data-lucide="x" style="width: 18px; height: 18px;"></i>
            </button>
          </div>

          <div class="data-modal-body" style="text-align: center; padding: 2rem 1.5rem;">
            <div class="trakt-pulse-loader">
              <div class="trakt-pulse-circle"></div>
              <i data-lucide="smartphone" style="width: 32px; height: 32px; color: #ed1c24;"></i>
            </div>

            <h3 style="font-size: 1.25rem; font-weight: 700; color: #fff; margin: 1rem 0 0.5rem;">
              Aktivasyon Kodunuz
            </h3>
            <p style="font-size: 0.88rem; color: #94a3b8; max-width: 380px; margin: 0 auto 1.5rem;">
              Aşağıdaki kodu kopyalayıp Trakt onay sayfasında girerek CinePulse'ı yetkilendirin:
            </p>

            <div class="trakt-code-display" id="btn-copy-trakt-code" title="Kodu Kopyala">
              <span class="trakt-code-text">${userCode || '---- ----'}</span>
              <button class="trakt-code-copy-icon">
                <i data-lucide="copy" style="width: 16px; height: 16px;"></i>
              </button>
            </div>

            <div style="display: flex; gap: 0.8rem; justify-content: center; margin-top: 1.8rem; flex-wrap: wrap;">
              <a href="${verificationUrl || 'https://trakt.tv/activate'}" target="_blank" rel="noopener noreferrer" class="btn-primary trakt-btn-glow" style="padding: 0.75rem 1.6rem; text-decoration: none; display: inline-flex; align-items: center; gap: 8px;">
                <i data-lucide="external-link" style="width: 16px; height: 16px;"></i>
                <span>trakt.tv/activate Sayfasını Aç</span>
              </a>
              <button id="btn-cancel-trakt-poll" class="btn-secondary" style="padding: 0.75rem 1.4rem;">
                İptal Et
              </button>
            </div>

            <div class="trakt-waiting-status" style="margin-top: 1.8rem; font-size: 0.82rem; color: #64748b; display: flex; align-items: center; justify-content: center; gap: 6px;">
              <span class="trakt-dot-ping"></span>
              <span id="trakt-poll-status-text">Trakt onayınız bekleniyor...</span>
            </div>
          </div>
        </div>
      `;
    } else {
      // Main View
      modalContainer.innerHTML = `
        <div class="data-modal-content trakt-dialog">
          <div class="data-modal-header" style="border-bottom: 1px solid rgba(237, 28, 36, 0.2);">
            <div style="display: flex; align-items: center; gap: 10px;">
              <div class="trakt-logo-badge">
                <i data-lucide="tv" style="width: 18px; height: 18px; color: #ed1c24;"></i>
              </div>
              <h2 class="data-modal-title" style="color: #fff;">Trakt.tv Entegrasyonu</h2>
            </div>
            <button id="trakt-close-btn" class="btn-modal-close" title="Kapat (ESC)">
              <i data-lucide="x" style="width: 18px; height: 18px;"></i>
            </button>
          </div>

          <div class="data-modal-body" style="padding: 1.5rem; display: flex; flex-direction: column; gap: 1.25rem;">
            ${!isConnected ? `
              <!-- Not Connected Hero -->
              <div class="trakt-hero-banner">
                <div class="trakt-hero-info">
                  <span class="trakt-pill-tag">Buluşma Noktası</span>
                  <h3 class="trakt-hero-title">İzlediklerini Trakt ile Otomatik Eşitle</h3>
                  <p class="trakt-hero-sub">
                    CinePulse üzerinden izlediğin dizi ve filmler anında Trakt profiline işlensin.
                    Watchlist ve izleme geçmişin tüm cihazlarında senkron kalsın.
                  </p>
                </div>
              </div>

              <!-- Feature Grid -->
              <div class="trakt-features-grid">
                <div class="trakt-feature-item">
                  <div class="trakt-feat-icon" style="background: rgba(237, 28, 36, 0.15); color: #ed1c24;">
                    <i data-lucide="play-circle" style="width: 20px; height: 20px;"></i>
                  </div>
                  <div>
                    <div class="trakt-feat-title">Canlı Scrobble</div>
                    <div class="trakt-feat-desc">İzlediğin içerik oynatılırken anında Trakt'ta görünür.</div>
                  </div>
                </div>

                <div class="trakt-feature-item">
                  <div class="trakt-feat-icon" style="background: rgba(56, 189, 248, 0.15); color: #38bdf8;">
                    <i data-lucide="refresh-cw" style="width: 20px; height: 20px;"></i>
                  </div>
                  <div>
                    <div class="trakt-feat-title">Çift Yönlü Senkron</div>
                    <div class="trakt-feat-desc">Trakt izleme listen ve geçmişin CinePulse ile eşitlenir.</div>
                  </div>
                </div>

                <div class="trakt-feature-item">
                  <div class="trakt-feat-icon" style="background: rgba(34, 197, 94, 0.15); color: #22c55e;">
                    <i data-lucide="shield-check" style="width: 20px; height: 20px;"></i>
                  </div>
                  <div>
                    <div class="trakt-feat-title">Şifresiz Güvenli Bağlantı</div>
                    <div class="trakt-feat-desc">Aktivasyon koduyla resmi Trakt sayfasından tek tıkla bağlanın.</div>
                  </div>
                </div>
              </div>

              <!-- Connect Button -->
              <button id="btn-start-trakt-connect" class="btn-primary trakt-btn-glow" style="margin-top: 0.5rem; justify-content: center; padding: 0.85rem 1.5rem; font-size: 0.95rem;">
                <i data-lucide="link" style="width: 18px; height: 18px;"></i>
                <span>Trakt.tv Hesabını Bağla</span>
              </button>

              <details id="trakt-custom-app-details" style="margin-top: 0.25rem; background: rgba(255,255,255,0.03); border: 1px solid rgba(255,255,255,0.08); border-radius: 10px; padding: 0.75rem 0.9rem;">
                <summary style="cursor: pointer; font-size: 0.82rem; color: #cbd5e1; font-weight: 600;">Özel Trakt Uygulama Anahtarı (İsteğe Bağlı / Sunucusuz)</summary>
                <p style="font-size: 0.76rem; color: #94a3b8; margin: 0.5rem 0 0.6rem; line-height: 1.45;">
                  Varsayılan köprü sunucusunda gizli anahtar yoksa veya doğrudan kendi Trakt uygulamanla bağlanmak istiyorsan <strong>trakt.tv/oauth/applications</strong> üzerinden oluşturduğun Client ID ve Client Secret bilgilerini girebilirsin.
                </p>
                <div style="display: flex; flex-direction: column; gap: 0.5rem;">
                  <input id="trakt-custom-client-id" type="text" placeholder="Client ID (boşsa varsayılan kullanılır)" value="${(localStorage.getItem('cinepulse_trakt_custom_client_id') || '').replace(/"/g, '&quot;')}" style="width: 100%; padding: 0.55rem 0.7rem; border-radius: 8px; border: 1px solid rgba(255,255,255,0.14); background: rgba(0,0,0,0.28); color: #fff; font-size: 0.82rem;" />
                  <input id="trakt-custom-client-secret" type="password" placeholder="Client Secret (doğrudan bağlantı için)" value="${(localStorage.getItem('cinepulse_trakt_custom_client_secret') || '').replace(/"/g, '&quot;')}" style="width: 100%; padding: 0.55rem 0.7rem; border-radius: 8px; border: 1px solid rgba(255,255,255,0.14); background: rgba(0,0,0,0.28); color: #fff; font-size: 0.82rem;" />
                  <div style="display: flex; gap: 0.5rem; justify-content: flex-end;">
                    <button type="button" id="btn-save-trakt-custom" class="btn-secondary" style="padding: 0.4rem 0.8rem; font-size: 0.78rem;">Anahtarları Kaydet</button>
                  </div>
                </div>
              </details>
            ` : `
              <!-- Connected Profile Card -->
              <div class="trakt-profile-card">
                <div class="trakt-profile-avatar-wrap">
                  ${user?.images?.avatar?.full ? `
                    <img src="${user.images.avatar.full}" class="trakt-avatar-img" alt="${user.username}" />
                  ` : `
                    <div class="trakt-avatar-placeholder">
                      <i data-lucide="user" style="width: 26px; height: 26px; color: #ed1c24;"></i>
                    </div>
                  `}
                  <div class="trakt-status-dot-active" title="Bağlı"></div>
                </div>

                <div class="trakt-profile-details">
                  <div class="trakt-profile-header-row">
                    <span class="trakt-username">${user?.name || user?.username || 'Trakt Kullanıcısı'}</span>
                    ${user?.vip ? `<span class="trakt-vip-badge">VIP</span>` : ''}
                    <span class="trakt-connected-badge">BAĞLI</span>
                  </div>
                  <div class="trakt-profile-meta">
                    <span>@${user?.username || 'trakt'}</span>
                    <span>•</span>
                    <span>Son Eşitleme: <strong>${lastSyncStr}</strong></span>
                  </div>
                </div>
              </div>

              <!-- Action & Sync Panel -->
              <div class="backup-card" style="border: 1px solid rgba(237, 28, 36, 0.2); background: rgba(237, 28, 36, 0.04);">
                <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.75rem;">
                  <h3 class="backup-card-title" style="color: #fff; margin: 0; font-size: 0.95rem;">
                    <i data-lucide="refresh-cw" style="color: #ed1c24;"></i>
                    <span>Karşılıklı Senkronizasyon (İki Yönlü)</span>
                  </h3>
                  <button id="btn-trakt-sync-now" class="btn-primary trakt-btn-glow" style="padding: 0.5rem 1rem; font-size: 0.85rem;">
                    <i data-lucide="refresh-cw" id="trakt-sync-icon" style="width: 14px; height: 14px;"></i>
                    <span>Şimdi Eşitle</span>
                  </button>
                </div>
                <p style="font-size: 0.82rem; color: #94a3b8; margin: 0; line-height: 1.5;">
                  CinePulse'daki geçmişi Trakt'a yükler ve Trakt'ta izlediğin veya yarım bıraktığın içerikleri doğrudan CinePulse kütüphanene aktarır.
                </p>
                <div id="trakt-sync-result" style="display: none; margin-top: 0.8rem; padding: 0.6rem 0.8rem; border-radius: 8px; font-size: 0.8rem; background: rgba(34, 197, 94, 0.15); border: 1px solid rgba(34, 197, 94, 0.3); color: #4ade80;"></div>
              </div>

              <!-- Clean corrupted Trakt imports Panel -->
              <div class="backup-card" style="border: 1px solid rgba(239, 68, 68, 0.25); background: rgba(239, 68, 68, 0.05); display: flex; align-items: center; justify-content: space-between; padding: 0.75rem 1rem; gap: 10px;">
                <div>
                  <div style="font-size: 0.85rem; font-weight: 600; color: #f87171;">Hatalı Trakt Kayıtlarını Temizle</div>
                  <div style="font-size: 0.75rem; color: #94a3b8; margin-top: 2px;">Önceki aktarımda CinePulse'a giren sahte/bozuk kayıtları tek tıkla kaldırır.</div>
                </div>
                <button id="btn-clean-trakt-history" class="btn-secondary" style="color: #f87171; border-color: rgba(239, 68, 68, 0.4); padding: 0.45rem 0.9rem; font-size: 0.8rem; flex-shrink: 0; display: inline-flex; align-items: center; gap: 6px;">
                  <i data-lucide="trash-2" style="width: 14px; height: 14px;"></i>
                  <span>Temizle</span>
                </button>
              </div>

              <!-- Wipe Remote Trakt History Panel -->
              <div class="backup-card" style="border: 1px solid rgba(223, 255, 118, 0.25); background: rgba(223, 255, 118, 0.05); display: flex; align-items: center; justify-content: space-between; padding: 0.75rem 1rem; gap: 10px;">
                <div>
                  <div style="font-size: 0.85rem; font-weight: 600; color: #dfff76;">Trakt.tv Geçmişini Tamamen Sıfırla</div>
                  <div style="font-size: 0.75rem; color: #94a3b8; margin-top: 2px;">Trakt hesabındaki tüm eski ve karışmış izleme kayıtlarını tamamen siler (temiz sayfa).</div>
                </div>
                <button id="btn-wipe-trakt-history" class="btn-secondary" style="color: #dfff76; border-color: rgba(223, 255, 118, 0.4); padding: 0.45rem 0.9rem; font-size: 0.8rem; flex-shrink: 0; display: inline-flex; align-items: center; gap: 6px;">
                  <i data-lucide="eraser" style="width: 14px; height: 14px;"></i>
                  <span>Trakt'ı Sıfırla</span>
                </button>
              </div>

              <!-- AniList (anime) satırı — Trakt deseninde bağlan/durum -->
              <div class="backup-card" style="border: 1px solid rgba(2, 169, 255, 0.25); background: rgba(2, 169, 250, 0.05); display: flex; align-items: center; justify-content: space-between; padding: 0.75rem 1rem; gap: 10px;">
                <div>
                  <div style="font-size: 0.85rem; font-weight: 600; color: #38bdf8;">
                    AniList — Anime İzleme Senkronu
                    ${anilist.bagli ? '<span class="trakt-connected-badge">BAĞLI</span>' : ''}
                  </div>
                  <div style="font-size: 0.75rem; color: #94a3b8; margin-top: 2px;">
                    ${anilist.bagli
                      ? 'Anime oynatıcıda ilerleme otomatik olarak AniList liste girişine işleniyor.'
                      : 'Anime oynatıcıda izledikçe ilerlemeyi AniList profilinize işlemek için bağlanın.'}
                  </div>
                </div>
                ${anilist.bagli
                  ? `<button id="btn-anilist-disconnect" class="btn-secondary" style="color: #ef4444; border-color: rgba(239, 68, 68, 0.4); padding: 0.45rem 0.9rem; font-size: 0.8rem; flex-shrink: 0; display: inline-flex; align-items: center; gap: 6px;">
                      <i data-lucide="log-out" style="width: 14px; height: 14px;"></i>
                      <span>Kes</span>
                    </button>`
                  : `<button id="btn-anilist-connect" class="btn-secondary" style="color: #38bdf8; border-color: rgba(2, 169, 255, 0.4); padding: 0.45rem 0.9rem; font-size: 0.8rem; flex-shrink: 0; display: inline-flex; align-items: center; gap: 6px;">
                      <i data-lucide="link" style="width: 14px; height: 14px;"></i>
                      <span>Bağlan</span>
                    </button>`}
              </div>

              <!-- Settings Controls -->
              <div class="trakt-settings-list">
                <div class="trakt-setting-row">
                  <div>
                    <div class="trakt-setting-title">Otomatik Eşitle</div>
                    <div class="trakt-setting-sub">CinePulse açıldığında, Trakt bağlandığında ve uygulamaya döndüğünde geçmişi arka planda eşitler.</div>
                  </div>
                  <label class="switch-toggle">
                    <input type="checkbox" id="trakt-toggle-autosync" ${settings.autoSyncOnLaunch ? 'checked' : ''} />
                    <span class="slider-round"></span>
                  </label>
                </div>
                <div class="trakt-setting-row">
                  <div>
                    <div class="trakt-setting-title">Otomatik Scrobble (Canlı Takip)</div>
                    <div class="trakt-setting-sub">Oynatıcı açıkken içeriğin izleme durumunu Trakt'a anlık bildirir.</div>
                  </div>
                  <label class="switch-toggle">
                    <input type="checkbox" id="trakt-toggle-scrobble" ${settings.autoScrobble ? 'checked' : ''} />
                    <span class="slider-round"></span>
                  </label>
                </div>
              </div>

              <!-- Footer Actions -->
              <div style="display: flex; justify-content: space-between; align-items: center; margin-top: auto; padding-top: 0.75rem; border-top: 1px solid rgba(255, 255, 255, 0.08);">
                <button id="btn-trakt-disconnect" style="color: #ef4444; background: none; border: none; font-size: 0.85rem; font-weight: 600; cursor: pointer; display: flex; align-items: center; gap: 6px; padding: 0.4rem 0;">
                  <i data-lucide="log-out" style="width: 15px; height: 15px;"></i>
                  <span>Trakt Bağlantısını Kes</span>
                </button>

                <button id="trakt-close-footer-btn" class="btn-secondary" style="padding: 0.5rem 1.2rem; font-size: 0.85rem;">
                  Tamam
                </button>
              </div>
            `}
          </div>
        </div>
      `;
    }

    modalContainer.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
    renderIcons(modalContainer);
    bindEvents(viewState, stateData);
  };

  const closeModal = () => {
    traktService.cancelDeviceAuth();
    modalContainer.classList.add('hidden');
    modalContainer.innerHTML = '';
    document.body.style.overflow = '';
    try { previousFocus?.focus(); } catch (_) {}
    if (activeEscListener) {
      window.removeEventListener('keydown', activeEscListener);
      activeEscListener = null;
    }
  };

  const bindEvents = (viewState) => {
    const closeBtn = document.getElementById('trakt-close-btn');
    const closeFooterBtn = document.getElementById('trakt-close-footer-btn');

    if (closeBtn) closeBtn.onclick = closeModal;
    if (closeFooterBtn) closeFooterBtn.onclick = closeModal;

    modalContainer.onclick = (e) => {
      if (e.target === modalContainer) closeModal();
    };

    if (activeEscListener) window.removeEventListener('keydown', activeEscListener);
    activeEscListener = (e) => {
      if (e.key === 'Escape') closeModal();
    };
    window.addEventListener('keydown', activeEscListener);

    if (viewState === 'connecting') {
      const copyBtn = document.getElementById('btn-copy-trakt-code');
      if (copyBtn) {
        copyBtn.onclick = () => {
          const code = copyBtn.querySelector('.trakt-code-text')?.textContent;
          if (code) {
            navigator.clipboard.writeText(code).then(() => {
              showToast('Aktivasyon kodu kopyalandı!', 'success');
            }).catch(() => {
              showToast(`Kod: ${code}`, 'info');
            });
          }
        };
      }

      const cancelBtn = document.getElementById('btn-cancel-trakt-poll');
      if (cancelBtn) {
        cancelBtn.onclick = () => {
          traktService.cancelDeviceAuth();
          render('main');
        };
      }
    } else {
      const saveCustomBtn = document.getElementById('btn-save-trakt-custom');
      const saveCustomCredentials = (silent = false) => {
        const cid = document.getElementById('trakt-custom-client-id')?.value?.trim() || '';
        const csec = document.getElementById('trakt-custom-client-secret')?.value?.trim() || '';
        if (cid) localStorage.setItem('cinepulse_trakt_custom_client_id', cid);
        else localStorage.removeItem('cinepulse_trakt_custom_client_id');
        if (csec) localStorage.setItem('cinepulse_trakt_custom_client_secret', csec);
        else localStorage.removeItem('cinepulse_trakt_custom_client_secret');
        try {
          if (window.CinePulseDesktop?.storeSet) {
            window.CinePulseDesktop.storeSet('traktClientId', cid);
            window.CinePulseDesktop.storeSet('traktClientSecret', csec);
          }
        } catch (_) {}
        if (!silent) showToast('Özel Trakt uygulama anahtarları kaydedildi.', 'success');
      };
      if (saveCustomBtn) saveCustomBtn.onclick = () => saveCustomCredentials(false);

      // Connect Button
      const connectBtn = document.getElementById('btn-start-trakt-connect');
      if (connectBtn) {
        connectBtn.onclick = async () => {
          saveCustomCredentials(true);
          connectBtn.disabled = true;
          connectBtn.innerHTML = `<span>Kod alınıyor...</span>`;
          try {
            const data = await traktService.getDeviceCode();
            render('connecting', {
              userCode: data.user_code,
              verificationUrl: data.verification_url,
              expiresIn: data.expires_in
            });

            // Start polling
            traktService.pollDeviceToken(data.device_code, data.interval, (statusUpdate) => {
              const statusEl = document.getElementById('trakt-poll-status-text');
              if (statusEl) statusEl.textContent = statusUpdate.message;
            }).then(() => {
              showToast('Trakt.tv başarıyla bağlandı!', 'success');
              render('main');
            }).catch(err => {
              if (err.message !== 'Auth polling cancelled') {
                showToast(`Bağlantı hatası: ${err.message}`, 'error');
                render('main');
                if (/TRAKT_CLIENT_SECRET|köprü/i.test(err.message)) {
                  const det = document.getElementById('trakt-custom-app-details');
                  if (det) det.open = true;
                }
              }
            });

          } catch (err) {
            showToast(`Trakt bağlantı başlatılamadı: ${err.message}`, 'error');
            render('main');
          }
        };
      }

      // Push to Trakt Button
      const syncBtn = document.getElementById('btn-trakt-sync-now');
      if (syncBtn) {
        syncBtn.onclick = async () => {
          const icon = document.getElementById('trakt-sync-icon');
          const resultBox = document.getElementById('trakt-sync-result');
          syncBtn.disabled = true;
          if (icon) icon.classList.add('trakt-spin');

          try {
            const res = await traktService.performFullSync({
              getWatchHistory,
              saveWatchProgress,
              saveBatchWatchProgress
            });

            if (resultBox) {
              resultBox.style.display = 'block';
              resultBox.innerHTML = `
                <strong>${res.errors.length ? 'Senkronizasyon kısmen tamamlandı' : '✓ Karşılıklı senkronizasyon tamamlandı!'}</strong><br/>
                • ${res.pushedMoviesCount} film, ${res.pushedEpisodesCount} dizi ve ${res.pushedPlaybackCount || 0} devam eden içerik Trakt'a yüklendi<br/>
                • ${res.importedPlaybackCount} yarım kalan & ${res.importedHistoryCount} izlenen Trakt'tan CinePulse'a aktarıldı
              `;
            }
            if (res.errors.length) {
              showToast(`Trakt senkronizasyon uyarısı: ${res.errors.join('; ')}`, 'error');
            } else {
              showToast('CinePulse ve Trakt başarıyla karşılıklı eşitlendi!', 'success');
              setTimeout(() => render('main'), 2500);
            }
          } catch (err) {
            showToast(`Aktarım hatası: ${err.message}`, 'error');
          } finally {
            syncBtn.disabled = false;
            if (icon) icon.classList.remove('trakt-spin');
          }
        };
      }

      // Clean Corrupted Trakt Records Button
      const cleanBtn = document.getElementById('btn-clean-trakt-history');
      if (cleanBtn) {
        cleanBtn.onclick = () => {
          const removed = cleanTraktImportedHistory();
          showToast(`${removed} adet hatalı Trakt kaydı geçmişten temizlendi!`, 'success');
          render('main');
        };
      }

      // Wipe Remote Trakt Account History Button
      const wipeTraktBtn = document.getElementById('btn-wipe-trakt-history');
      if (wipeTraktBtn) {
        wipeTraktBtn.onclick = async () => {
          const confirmed = await showAppConfirm({
            title: 'Trakt Geçmişini Sıfırla',
            message: 'Trakt.tv hesabınızdaki tüm izleme geçmişini silmek istediğinize emin misiniz? Bu işlem geri alınamaz.',
            confirmText: 'Geçmişi Sil',
            cancelText: 'Vazgeç',
            danger: true
          });
          if (!confirmed) return;
          wipeTraktBtn.disabled = true;
          wipeTraktBtn.innerHTML = `<span>Sıfırlanıyor...</span>`;
          try {
            const count = await traktService.clearTraktRemoteHistory();
            showToast(`Trakt hesabından ${count} adet kayıt tamamen silindi!`, 'success');
            render('main');
          } catch (err) {
            showToast(`Hata: ${err.message}`, 'error');
            wipeTraktBtn.disabled = false;
            render('main');
          }
        };
      }

      // AniList bağlan / kes (anime izleme senkronu)
      const anilistConnectBtn = document.getElementById('btn-anilist-connect');
      if (anilistConnectBtn) {
        anilistConnectBtn.onclick = async () => {
          let clientId = anilistService.anilistClientIdGetir();
          if (!clientId) {
            const entered = await showAppPrompt({
              title: 'AniList İstemci Numarası',
              message: 'developer.anilist.co uygulamanızdaki Client ID değerini girin.',
              placeholder: 'Örn: 12345',
              confirmText: 'Devam Et',
              maxLength: 64
            });
            clientId = entered ? entered.trim() : '';
            if (!clientId) return;
            localStorage.setItem('cp_anilist_custom_client_id', clientId);
          }
          const secretInput = await showAppPrompt({
            title: 'AniList İstemci Secret (İsteğe Bağlı)',
            message: 'Girilirse code akışı kullanılır; boş bırakırsanız token akışıyla devam edilir.',
            placeholder: 'İsteğe bağlı',
            confirmText: 'Bağlan',
            maxLength: 128
          });
          if (secretInput === null) return;
          const secret = secretInput.trim();
          if (secret) localStorage.setItem('cp_anilist_custom_client_secret', secret);
          window.open(anilistService.anilistAuthUrl(clientId), '_blank', 'noopener');
          showToast('Onaydan sonra uygulamaya geri dönüşte token otomatik alınır', 'info');
          render('main');
        };
      }
      const anilistDisconnectBtn = document.getElementById('btn-anilist-disconnect');
      if (anilistDisconnectBtn) {
        anilistDisconnectBtn.onclick = () => {
          anilistService.anilistBaglantiyiKes();
          showToast('AniList bağlantısı kesildi', 'info');
          render('main');
        };
      }

      // Auto-Sync Toggle
      const autoSyncToggle = document.getElementById('trakt-toggle-autosync');
      if (autoSyncToggle) {
        autoSyncToggle.onchange = (e) => {
          traktService.saveTraktSettings({ autoSyncOnLaunch: e.target.checked });
          showToast(e.target.checked ? 'Açılışta otomatik eşitleme açıldı' : 'Açılışta otomatik eşitleme kapatıldı', 'info');
        };
      }

      // Scrobble Toggle
      const scrobbleToggle = document.getElementById('trakt-toggle-scrobble');
      if (scrobbleToggle) {
        scrobbleToggle.onchange = (e) => {
          traktService.saveTraktSettings({ autoScrobble: e.target.checked });
          showToast(e.target.checked ? 'Otomatik Scrobble açıldı' : 'Otomatik Scrobble kapatıldı', 'info');
        };
      }

      // Disconnect Button
      const disconnectBtn = document.getElementById('btn-trakt-disconnect');
      if (disconnectBtn) {
        disconnectBtn.onclick = async () => {
          const ok = await showAppConfirm({
            title: 'Trakt Bağlantısını Kes',
            message: 'Trakt.tv bağlantısını kesmek istediğinize emin misiniz?',
            confirmText: 'Bağlantıyı Kes',
            cancelText: 'Vazgeç',
            danger: true
          });
          if (ok) {
            traktService.disconnectTrakt();
            showToast('Trakt.tv bağlantısı kesildi', 'info');
            render('main');
          }
        };
      }
    }
  };

  // AniList redirect'i (token/kod) modal açılışında toplandığında satır güncellenir.
  anilistService.anilistGeriDonusKontrolu().then((kimlik) => {
    if (kimlik?.degisti) render('main');
  }).catch(() => {});

  render('main');
}
