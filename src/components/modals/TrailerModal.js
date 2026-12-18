/* ==========================================================================
   CinePulse V4 — Çerçevesiz Apple Cam Tasarımlı Sinematik Fragman Modalı
   Anlık açılış (preconnect + poster önizleme) ve sıfır üst bar kalabalığı.
   ========================================================================== */

import { renderIcons } from '../../services/kabuk/icons.js';
import { showToast } from '../ui/Toast.js';

let activeEscListener = null;
let preconnectInjected = false;

function ensureYouTubePreconnect() {
  if (preconnectInjected || typeof document === 'undefined') return;
  preconnectInjected = true;
  for (const href of ['https://www.youtube.com', 'https://i.ytimg.com', 'https://s.ytimg.com']) {
    if (document.head.querySelector(`link[rel="preconnect"][href="${href}"]`)) continue;
    const link = document.createElement('link');
    link.rel = 'preconnect';
    link.href = href;
    link.crossOrigin = 'anonymous';
    document.head.appendChild(link);
  }
}

function extractVideoId(rawEmbedUrl) {
  const raw = String(rawEmbedUrl || '').trim();
  const m = raw.match(/(?:embed\/|v=|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  return m ? m[1] : '';
}

function buildSafeEmbedUrl(rawEmbedUrl) {
  const raw = String(rawEmbedUrl || '').trim();
  if (!raw) return '';
  const vid = extractVideoId(raw);
  if (vid) {
    return `https://www.youtube.com/embed/${vid}?autoplay=1&rel=0&modestbranding=1&playsinline=1&iv_load_policy=3`;
  }
  try {
    const u = new URL(raw.replace('www.youtube-nocookie.com', 'www.youtube.com'));
    u.searchParams.set('autoplay', '1');
    u.searchParams.set('rel', '0');
    u.searchParams.set('modestbranding', '1');
    u.searchParams.set('playsinline', '1');
    u.searchParams.delete('origin');
    return u.toString();
  } catch (_) {
    return raw;
  }
}

function ensureGlassStyles() {
  if (document.getElementById('cp-trailer-glass-styles')) return;
  const style = document.createElement('style');
  style.id = 'cp-trailer-glass-styles';
  style.textContent = `
    .cp-trailer-glass-btn {
      background: rgba(255, 255, 255, 0.14);
      backdrop-filter: blur(22px) saturate(180%);
      -webkit-backdrop-filter: blur(22px) saturate(180%);
      border: 1px solid rgba(255, 255, 255, 0.26);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.34), 0 8px 24px rgba(0, 0, 0, 0.42);
      color: rgba(255, 255, 255, 0.96);
      transition: background 180ms ease, border-color 180ms ease, transform 160ms ease, box-shadow 180ms ease;
      cursor: pointer;
      text-decoration: none;
      user-select: none;
    }
    .cp-trailer-glass-btn:hover {
      background: rgba(255, 255, 255, 0.24);
      border-color: rgba(255, 255, 255, 0.42);
      box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.48), 0 10px 28px rgba(0, 0, 0, 0.5);
      transform: translateY(-1px);
    }
    .cp-trailer-glass-btn:active {
      transform: scale(0.96);
    }
  `;
  document.head.appendChild(style);
}

export function openTrailerModal({ title = 'Fragman', trailerInfo, mediaId = null, mediaType = 'movie' }) {
  const modalContainer = document.getElementById('trailer-modal');
  if (!modalContainer) return;

  if (!trailerInfo || !trailerInfo.embedUrl) {
    showToast('Bu yapım için resmi fragman bulunamadı.', 'info');
    return;
  }

  ensureYouTubePreconnect();
  ensureGlassStyles();

  const videoId = extractVideoId(trailerInfo.embedUrl);
  const embedUrl = buildSafeEmbedUrl(trailerInfo.embedUrl);
  const thumbUrl = videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : '';
  const detailUrl = mediaId ? `#detail?type=${encodeURIComponent(mediaType)}&id=${encodeURIComponent(mediaId)}` : null;
  const showDetailBtn = Boolean(detailUrl && !window.location.hash.startsWith('#detail'));

  modalContainer.innerHTML = `
    <div class="trailer-modal-overlay" style="background:rgba(4,6,10,0.84);backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px);">
      <div class="trailer-modal-dialog" style="position:relative;width:min(960px,94vw);aspect-ratio:16/9;border-radius:22px;overflow:hidden;background:#05070b;border:1px solid rgba(255,255,255,0.16);box-shadow:0 36px 100px rgba(0,0,0,0.92);">
        ${thumbUrl ? `
          <div class="trailer-poster-bg" style="position:absolute;inset:0;background:url('${thumbUrl}') center/cover no-repeat;filter:brightness(0.55) blur(2px);transform:scale(1.03);transition:opacity 240ms ease;pointer-events:none;z-index:1;"></div>
        ` : ''}

        <div style="position:absolute;top:14px;right:14px;z-index:10;display:flex;align-items:center;gap:8px;">
          ${showDetailBtn ? `
            <a class="btn-trailer-detail cp-trailer-glass-btn" href="${detailUrl}" style="height:36px;padding:0 15px;border-radius:999px;font-size:12.5px;font-weight:600;letter-spacing:0.01em;display:inline-flex;align-items:center;gap:6px;">
              <span>İçeriğe Git</span>
              <i data-lucide="arrow-up-right" style="width:14px;height:14px;"></i>
            </a>
          ` : ''}
          <button id="btn-close-trailer" class="btn-trailer-close cp-trailer-glass-btn" title="Kapat (ESC)" style="width:36px;height:36px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;padding:0;">
            <i data-lucide="x" style="width:16px;height:16px;"></i>
          </button>
        </div>

        <iframe
          src="${embedUrl}"
          title="${title}"
          referrerpolicy="strict-origin-when-cross-origin"
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowfullscreen
          class="trailer-iframe"
          style="position:relative;z-index:2;width:100%;height:100%;border:0;display:block;background:transparent;"
        ></iframe>
      </div>
    </div>
  `;

  modalContainer.classList.remove('hidden');
  document.body.style.overflow = 'hidden';

  renderIcons(modalContainer);

  const iframe = modalContainer.querySelector('.trailer-iframe');
  const posterBg = modalContainer.querySelector('.trailer-poster-bg');
  if (iframe && posterBg) {
    iframe.addEventListener('load', () => {
      posterBg.style.opacity = '0';
    }, { once: true });
  }

  const closeModal = () => {
    modalContainer.innerHTML = '';
    modalContainer.classList.add('hidden');
    document.body.style.overflow = '';
    if (activeEscListener) {
      window.removeEventListener('keydown', activeEscListener);
      activeEscListener = null;
    }
  };

  modalContainer.querySelector('#btn-close-trailer')?.addEventListener('click', closeModal);
  modalContainer.querySelector('.btn-trailer-detail')?.addEventListener('click', closeModal);
  modalContainer.querySelector('.trailer-modal-overlay')?.addEventListener('click', (e) => {
    if (e.target.classList.contains('trailer-modal-overlay')) closeModal();
  });

  activeEscListener = (e) => {
    if (e.key === 'Escape') closeModal();
  };
  window.addEventListener('keydown', activeEscListener);
}
