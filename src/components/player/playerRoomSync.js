/**
 * Birlikte İzle (Watch Party / Decision Room) oynatma senkronizasyonu,
 * sohbet, tepkiler, bitiş oylaması, HUD ve tam ekran eşgüdüm denetleyicisi.
 */
import { nativeHiz, nativeSes, nativeOdaHud, nativeOdaTepki } from '../../services/platform/nativePlayer.js';
import { showToast } from '../ui/Toast.js';

export function createRoomSyncController(ctx) {
  const { roomSync, modalContainer, modalScope } = ctx;

  let applyingRoomSync = false;
  let pendingRoomPlayback = null;
  let lastRoomSyncIssuedAt = 0;
  let hasTriedSmoothInitialAlignment = false;
  let roomSyncMode = 'smooth';
  let roomPausedForParticipants = false;
  let roomCheckpointPause = false;
  let roomRemoteCheckpointPause = false;
  let suppressRoomSyncUntil = 0;
  const roomParticipantHealth = new Map();
  const roomParticipantProgress = new Map();
  const roomHeldParticipants = new Map();
  const roomRhythmLastSent = new Map();
  let latestRoomSummary = null;
  let activeRoomFinish = null;

  const roomPlaybackSettings = { brightness: 100, speed: 1 };
  let roomUnreadMessages = 0;
  const roomChatHistory = [];
  let roomHandshakeState = null;
  let roomHandshakeApprovedOnce = Boolean(roomSync?.initialSync?.source);
  let roomSourcePanelManualOpen = false;
  let roomSourcePanelDismissed = Boolean(roomSync?.initialSync?.source);
  let lastAutoStartedKey = '';

  function updateRoomChatBadge() {
    const badge = modalContainer.querySelector('#room-chat-unread');
    const cloudBadge = modalContainer.querySelector('#room-chat-unread-cloud');
    const hasUnread = roomUnreadMessages >= 1;
    const countText = roomUnreadMessages > 9 ? '9+' : String(roomUnreadMessages);
    if (badge) {
      badge.hidden = !hasUnread;
      badge.textContent = countText;
    }
    if (cloudBadge) {
      cloudBadge.hidden = !hasUnread;
      cloudBadge.textContent = countText;
    }
  }

  function appendRoomChatMessage(message, mine = false) {
    if (!message?.text) return;
    const fingerprint = message.id || `${message.senderId || (mine ? 'self' : 'guest')}:${message.sentAt || ''}:${message.text}`;
    if (!roomChatHistory.some((item) => item.fingerprint === fingerprint)) roomChatHistory.push({ ...message, fingerprint, mine });
    const list = modalContainer.querySelector('#room-chat-messages');
    if (!list || Array.from(list.children).some((item) => item.dataset?.roomChatId === fingerprint)) return;
    list.querySelector('p')?.remove();
    const row = document.createElement('div');
    row.className = `room-chat-message${mine ? ' mine' : ''}`;
    row.dataset.roomChatId = fingerprint;
    const who = document.createElement('strong');
    who.textContent = mine ? 'Sen' : (message.nickname || 'Misafir');
    const text = document.createElement('span');
    text.textContent = String(message.text).slice(0, 240);
    row.append(who, text);
    list.appendChild(row);
    while (list.children.length > 60) list.firstElementChild?.remove();
    list.scrollTop = list.scrollHeight;
  }

  function toggleRoomChatPanel(force) {
    if (!roomSync) return;
    let panel = modalContainer.querySelector('#room-chat-panel');
    let created = false;
    if (!panel) {
      created = true;
      panel = document.createElement('aside');
      panel.id = 'room-chat-panel';
      panel.className = 'room-chat-panel';
      panel.innerHTML = `<header><strong>Oda sohbeti</strong><button type="button" aria-label="Kapat">×</button></header><div id="room-chat-messages" class="room-chat-messages"><p>Oda sohbeti yalnızca bu oturumda kalır.</p></div><form><input maxlength="240" autocomplete="off" placeholder="Mesaj yaz…" /><button type="submit">Gönder</button></form>`;
      panel.querySelector('header button').onclick = () => toggleRoomChatPanel(false);
      panel.querySelector('form').onsubmit = (event) => {
        event.preventDefault();
        const input = panel.querySelector('input');
        const text = input.value.trim();
        if (!text) return;
        const sentAt = Date.now();
        const id = `chat-${sentAt}-${Math.random().toString(36).slice(2, 8)}`;
        const selfId = window.__cinepulseDecisionRoomPresence?.selfId || 'self';
        const at = Number(modalContainer.querySelector('#hls-video-player')?.currentTime) || 0;
        appendRoomChatMessage({ id, text, senderId: selfId, nickname: 'Sen', sentAt, at }, true);
        window.dispatchEvent(new CustomEvent('cinepulse:room-chat-send', { detail: { roomCode: roomSync.roomCode, id, sentAt, at, text } }));
        input.value = '';
      };
      (modalContainer.querySelector('#cinema-modal-box') || modalContainer).appendChild(panel);
      roomChatHistory.forEach((item) => appendRoomChatMessage(item, item.mine));
    }
    const open = typeof force === 'boolean' ? force : (created || panel.classList.contains('hidden'));
    panel.classList.toggle('hidden', !open);
    if (open) {
      roomUnreadMessages = 0;
      updateRoomChatBadge();
      panel.querySelector('input')?.focus();
    }
  }

  function showRoomReaction(reaction) {
    if (!roomSync || reaction?.roomCode !== roomSync.roomCode) return;
    if (ctx.isNativeActive()) {
      nativeOdaTepki(reaction.emoji);
      return;
    }
    if (document.fullscreenElement?.id === 'hls-video-player') return;
    const stage = modalContainer.querySelector('#player-iframe-wrapper');
    if (!stage) return;
    const burst = document.createElement('span');
    burst.className = 'room-reaction-burst';
    burst.textContent = reaction.emoji;
    burst.style.left = `${22 + Math.random() * 56}%`;
    stage.appendChild(burst);
    window.setTimeout(() => burst.remove(), 1800);
  }

  function renderRoomReactionDock() {
    if (!roomSync) return;
    if (ctx.isNativeActive()) {
      const count = window.__cinepulseDecisionRoomPresence?.participants?.length || 1;
      nativeOdaHud(true, `Birlikte İzle · ${count} kişi`);
      return;
    }
    const stage = modalContainer.querySelector('#player-iframe-wrapper');
    if (!stage || stage.querySelector('#room-reaction-dock')) return;
    const dock = document.createElement('div');
    dock.id = 'room-reaction-dock';
    dock.className = 'room-reaction-dock';
    dock.innerHTML = ['🎬', '😂', '😱', '❤️'].map((emoji) =>
      `<button type="button" aria-label="${emoji} tepki gönder">${emoji}</button>`,
    ).join('');
    dock.querySelectorAll('button').forEach((button) => {
      button.onclick = (event) => {
        event.stopPropagation();
        const reaction = {
          roomCode: roomSync.roomCode,
          emoji: button.textContent,
          mediaId: roomSync.mediaId,
          type: roomSync.type,
          at: Number(modalContainer.querySelector('#hls-video-player')?.currentTime) || 0,
        };
        showRoomReaction(reaction);
        window.dispatchEvent(new CustomEvent('cinepulse:room-reaction', { detail: reaction }));
      };
    });
    stage.appendChild(dock);
  }

  function getRoomFinishOptions() {
    const curS = ctx.getCurrentSeason();
    const curE = ctx.getCurrentEpisode();
    const currentSeasonsList = ctx.getCurrentSeasonsList();
    let next = null;
    if (ctx.isSeries) {
      const count = ctx.getSeasonEpisodeCount(curS);
      if (count && curE < count) {
        next = { id: ctx.tmdbId, type: 'tv', season: curS, episode: curE + 1, title: `Sonraki bölüm · S${curS} B${curE + 1}` };
      } else if (currentSeasonsList.some((item) => item.season_number === curS + 1)) {
        next = { id: ctx.tmdbId, type: 'tv', season: curS + 1, episode: 1, title: `Sonraki sezon · S${curS + 1} B1` };
      }
    }
    if (!next) {
      next = { id: ctx.tmdbId, type: ctx.isSeries ? 'tv' : 'movie', season: curS, episode: curE, title: ctx.isSeries ? 'Bu bölümü yeniden izle' : 'Filmi yeniden izle' };
    }
    const suggested = ctx.getMovieSimilar()[0];
    const similar = suggested
      ? { id: suggested.id, type: ctx.isSeries ? 'tv' : 'movie', season: 1, episode: 1, title: suggested.title || suggested.name || 'Benzer yapım' }
      : { ...next, title: 'Benzer yapım hazırlanıyor' };
    return [
      { id: 'next', icon: '⏭', label: next.title, card: next },
      { id: 'similar', icon: '✨', label: similar.title, card: similar },
      { id: 'close', icon: '👋', label: 'Odayı kapat', card: null },
    ];
  }

  function renderRoomFinishOverlay(finish) {
    if (!roomSync || !finish || finish.roomCode !== roomSync.roomCode) return;
    const stage = modalContainer.querySelector('#player-iframe-wrapper');
    if (!stage) return;
    stage.querySelector('#room-finish-overlay')?.remove();
    const votes = finish.votes || {};
    const voteCount = (optionId) => Object.values(votes).filter((value) => value === optionId).length;
    const moderator = ctx.isRoomModerator();
    activeRoomFinish = finish;
    const summary = latestRoomSummary && String(latestRoomSummary.mediaId) === String(roomSync.mediaId)
      ? latestRoomSummary : null;
    const minuteLabel = (seconds) => `${Math.floor(Math.max(0, Math.floor(Number(seconds) || 0)) / 60)} dk`;
    const momentLabel = (seconds) => {
      if (!Number.isFinite(Number(seconds))) return '—';
      const total = Math.max(0, Math.floor(Number(seconds)));
      return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
    };
    const overlay = document.createElement('section');
    overlay.id = 'room-finish-overlay';
    overlay.className = 'room-finish-overlay';
    overlay.innerHTML = `
      <div class="room-finish-panel">
        <span class="room-finish-kicker">BİRLİKTE SEÇ</span>
        <h3>${ctx.isSeries ? 'Bölüm bitti. Sırada ne var?' : 'Film bitti. Sırada ne var?'}</h3>
        <p>${moderator ? 'Bir seçeneğe dokun; herkeste aynı anda açılacak.' : 'Seçimini oylayabilirsin. Moderatör herkese açar.'}</p>
        ${summary ? `<section class="room-watch-summary"><strong><i data-lucide="sparkles"></i> Oda özeti</strong><span><b>${summary.participants || 1} kişi</b><small>${minuteLabel(summary.watchedSeconds)} birlikte</small></span><span><b>${summary.topReaction ? `${summary.topReaction.emoji} ${summary.topReaction.count}` : '—'}</b><small>en çok tepki</small></span><span><b>${momentLabel(summary.topTalkSecond)}</b><small>en çok konuşulan an</small></span></section>` : ''}
        <div class="room-finish-options">
          ${(finish.options || []).map((option) => `<button type="button" class="room-finish-option" data-option="${option.id}">
            <b>${option.icon}</b><span>${option.label}</span><small>${moderator ? 'Herkese aç' : `${voteCount(option.id)} oy`}</small>
          </button>`).join('')}
        </div>
      </div>`;
    overlay.querySelectorAll('[data-option]').forEach((button) => {
      button.onclick = (event) => {
        event.stopPropagation();
        const option = (finish.options || []).find((item) => item.id === button.dataset.option);
        if (!option) return;
        if (moderator) {
          window.dispatchEvent(new CustomEvent('cinepulse:room-finish-choice', {
            detail: { roomCode: roomSync.roomCode, action: option.id === 'close' ? 'close' : 'open', card: option.card },
          }));
        } else {
          window.dispatchEvent(new CustomEvent('cinepulse:room-finish-vote', {
            detail: { roomCode: roomSync.roomCode, finishId: finish.id, optionId: option.id },
          }));
          button.classList.add('voted');
        }
      };
    });
    stage.appendChild(overlay);
  }

  function startRoomFinishDecision() {
    if (!roomSync || !ctx.isRoomModerator()) return;
    const finish = {
      id: `${roomSync.mediaId}-${Date.now()}`,
      roomCode: roomSync.roomCode,
      options: getRoomFinishOptions(),
      votes: {},
    };
    const video = modalContainer.querySelector('#hls-video-player');
    window.dispatchEvent(new CustomEvent('cinepulse:room-summary', {
      detail: { roomCode: roomSync.roomCode, mediaId: roomSync.mediaId, type: roomSync.type, seconds: video?.duration || video?.currentTime || 0 },
    }));
    renderRoomFinishOverlay(finish);
    window.dispatchEvent(new CustomEvent('cinepulse:room-finish', { detail: finish }));
  }

  function showRemoteFullscreenRequest() {
    if (!roomSync || ctx.isRoomModerator()) return;
    modalContainer.querySelector('#room-fullscreen-invite')?.remove();
    const invite = document.createElement('button');
    invite.id = 'room-fullscreen-invite';
    invite.className = 'room-fullscreen-invite';
    invite.type = 'button';
    invite.textContent = 'Moderatör tam ekran önerdi · Aç';
    invite.onclick = () => {
      const video = modalContainer.querySelector('#hls-video-player');
      const iframe = modalContainer.querySelector('#video-iframe');
      const wrapper = modalContainer.querySelector('#direct-video-wrapper');
      const target = wrapper || iframe || video || modalContainer.querySelector('#cinema-modal-box');
      target?.requestFullscreen?.().catch(() => target?.webkitRequestFullscreen?.());
      invite.remove();
    };
    modalContainer.appendChild(invite);
    window.setTimeout(() => invite.remove(), 9000);
  }

  function requestRoomFullscreen() {
    if (!roomSync?.roomCode || !ctx.isRoomModerator()) return;
    window.dispatchEvent(new CustomEvent('cinepulse:player-sync', {
      detail: {
        roomCode: roomSync.roomCode,
        mediaId: roomSync.mediaId,
        type: roomSync.type,
        season: ctx.getCurrentSeason(),
        episode: ctx.getCurrentEpisode(),
        action: 'fullscreen-request',
        requestFullscreen: true,
        issuedAt: Date.now(),
      },
    }));
  }

  function applyRemoteRoomPlayback(sync) {
    if (!roomSync || !sync || sync.roomCode !== roomSync.roomCode || String(sync.mediaId) !== String(roomSync.mediaId) || sync.type !== roomSync.type) return;
    if (sync.action === 'fullscreen-request' || sync.requestFullscreen) {
      showRemoteFullscreenRequest();
      return;
    }
    const issuedAt = Number(sync.issuedAt) || 0;
    if (issuedAt && issuedAt < lastRoomSyncIssuedAt) return;
    const srcKey = (d) => d ? `${d.id || ''}|${d.name || ''}|${d.streamUrl || ''}|${d.category || ''}` : '';
    const sourceChanged0 = Boolean(sync.source) && srcKey(sync.source) !== srcKey(ctx.getRequiredRoomSource());
    if (sync.source && (sync.action !== 'state' || !ctx.getRequiredRoomSource() || sourceChanged0)) {
      ctx.setRequiredRoomSource(sync.source);
      const sourceChanged = ctx.applyRequiredRoomSource();
      if (sourceChanged || !ctx.hasRequiredRoomSource()) {
        pendingRoomPlayback = sync;
        return;
      }
    }
    if (sync.type === 'tv' && (Number(sync.season) !== ctx.getCurrentSeason() || Number(sync.episode) !== ctx.getCurrentEpisode())) {
      pendingRoomPlayback = sync;
      applyingRoomSync = true;
      ctx.switchEpisodeInPlayer(Number(sync.season) || 1, Number(sync.episode) || 1)
        .finally(() => { applyingRoomSync = false; });
      return;
    }

    const video = modalContainer.querySelector('#hls-video-player');
    const nativeAktif = ctx.isNativeActive();
    if (!video && !nativeAktif) {
      pendingRoomPlayback = sync;
      return;
    }

    const isHeartbeat = sync.action === 'state';
    const targetTime = Number(sync.time);
    const drift = Number.isFinite(targetTime) ? targetTime - ctx.oynatmaKonum() : 0;
    const isTargetBuffered = () => {
      if (nativeAktif || !video) return true;
      try {
        for (let index = 0; index < video.buffered.length; index += 1) {
          if (video.buffered.start(index) <= targetTime + 0.15 && video.buffered.end(index) >= targetTime + 1) return true;
        }
      } catch (_) {}
      return false;
    };
    const isSmoothRoom = roomSyncMode === 'smooth';
    const isFirstSmoothHeartbeat = isSmoothRoom && !hasTriedSmoothInitialAlignment && isHeartbeat;
    const canAlignOnJoin = isFirstSmoothHeartbeat && Number.isFinite(targetTime) && Math.abs(drift) <= 120;
    if (isSmoothRoom && isHeartbeat) hasTriedSmoothInitialAlignment = true;
    const isExplicitModAction = sync.action === 'play' || sync.action === 'pause' || sync.action === 'seek';
    const isParticipant = !ctx.isRoomModerator();
    const shouldSeek = isSmoothRoom
      ? ((canAlignOnJoin && Math.abs(drift) > 0.25)
        || (isExplicitModAction && Number.isFinite(targetTime) && Math.abs(drift) > 1.2))
      : (!isHeartbeat && Number.isFinite(targetTime) && Math.abs(drift) > 0.25
        || (isHeartbeat && Math.abs(drift) > 18 && (nativeAktif || (video && video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA)) && isTargetBuffered()));
    const shouldPlaybackChange = typeof sync.playing === 'boolean' && sync.playing === !ctx.oynatmaOynuyor()
      && ((!isHeartbeat && (!isSmoothRoom || isExplicitModAction))
        || isFirstSmoothHeartbeat
        || (isParticipant && sync.playing === true && !ctx.oynatmaOynuyor()));
    const shouldApplySettings = Boolean(sync.settings) && !isHeartbeat && !isSmoothRoom;
    const shouldApplyAudio = Boolean(sync.audioTrack && video && typeof video._setAudioTrack === 'function') && !isHeartbeat && !isSmoothRoom;
    if (!shouldSeek && !shouldPlaybackChange && !shouldApplySettings && !shouldApplyAudio) {
      if (issuedAt) lastRoomSyncIssuedAt = Math.max(lastRoomSyncIssuedAt, issuedAt);
      return;
    }

    applyingRoomSync = true;
    if (shouldSeek) ctx.oynatmaSarmala(Math.max(0, targetTime));
    if (shouldApplySettings) {
      roomPlaybackSettings.brightness = Math.max(30, Math.min(150, Number(sync.settings.brightness) || 100));
      roomPlaybackSettings.speed = Math.max(0.5, Math.min(2, Number(sync.settings.speed) || 1));
      if (video) {
        video.style.filter = `brightness(${roomPlaybackSettings.brightness / 100})`;
        video.playbackRate = roomPlaybackSettings.speed;
        if (Number.isFinite(Number(sync.settings.volume))) video.volume = Math.max(0, Math.min(1, Number(sync.settings.volume)));
        if (typeof sync.settings.muted === 'boolean') video.muted = sync.settings.muted;
      }
      if (nativeAktif) {
        nativeHiz(roomPlaybackSettings.speed);
        if (Number.isFinite(Number(sync.settings.volume))) {
          nativeSes(sync.settings.muted ? 0 : roomPlaybackSettings.volume ?? Number(sync.settings.volume));
        } else if (typeof sync.settings.muted === 'boolean') {
          nativeSes(sync.settings.muted ? 0 : 1);
        }
      }
    }
    if (shouldApplyAudio && video) video._setAudioTrack(sync.audioTrack, true);
    if (shouldPlaybackChange) {
      if (sync.playing) {
        if (!nativeAktif && video && video.readyState < 2) {
          const resumeWhenReady = () => {
            if (video.paused && !ctx.isRoomModerator()) {
              video.play?.().catch(() => {});
            }
          };
          video.addEventListener('canplay', resumeWhenReady, { once: true });
          video.addEventListener('loadeddata', resumeWhenReady, { once: true });
          pendingRoomPlayback = sync;
        }
        ctx.oynatmaBaslat();
      } else {
        ctx.oynatmaDurdur();
      }
    }
    if (issuedAt) lastRoomSyncIssuedAt = Math.max(lastRoomSyncIssuedAt, issuedAt);
    window.setTimeout(() => { applyingRoomSync = false; }, 350);
  }

  function renderRoomPlayerHud(presence = window.__cinepulseDecisionRoomPresence) {
    if (!roomSync || !presence || presence.roomCode !== roomSync.roomCode) return;
    roomSyncMode = presence.syncMode === 'strict' ? 'strict' : 'smooth';
    if (roomSyncMode !== 'strict' && roomPausedForParticipants) {
      roomPausedForParticipants = false;
      roomParticipantHealth.clear();
      modalContainer.querySelector('#hls-video-player')?.play?.().catch(() => {});
    }
    if (roomSyncMode !== 'smooth' && roomCheckpointPause) {
      roomCheckpointPause = false;
      roomParticipantProgress.clear();
      suppressRoomSyncUntil = Date.now() + 2500;
      modalContainer.querySelector('#hls-video-player')?.play?.().catch(() => {});
    }
    if (roomSyncMode !== 'smooth') roomHeldParticipants.clear();
    if (roomSyncMode !== 'smooth' && roomRemoteCheckpointPause) {
      roomRemoteCheckpointPause = false;
      suppressRoomSyncUntil = Date.now() + 2500;
      modalContainer.querySelector('#hls-video-player')?.play?.().catch(() => {});
    }
    if (Array.isArray(presence.chatMessages)) {
      presence.chatMessages
        .filter((message) => message?.senderId !== presence.selfId)
        .forEach((message) => appendRoomChatMessage(message));
    }
    const status = modalContainer.querySelector('#room-player-status');
    const members = modalContainer.querySelector('#room-player-members');
    const episode = modalContainer.querySelector('#room-player-episode');
    const source = modalContainer.querySelector('#room-player-source');
    const memberBadge = modalContainer.querySelector('#room-cloud-member-badge');
    const modeLabel = roomSyncMode === 'strict' ? 'Herkesle senkron' : 'Akıcı mod';
    if (status) status.textContent = `${presence.participants.length} kişi bağlı · ${modeLabel}`;
    if (memberBadge) memberBadge.textContent = String(presence.participants.length || 1);
    if (ctx.isNativeActive()) {
      nativeOdaHud(true, `Birlikte İzle · ${presence.participants.length || 1} kişi`);
    }
    if (members) {
      members.innerHTML = presence.participants.slice(0, 4)
        .map((person) => `<span title="${person.nickname}">${person.role === 'moderator' ? '♛' : '●'} ${person.nickname}</span>`)
        .join('');
    }
    if (episode) episode.textContent = ctx.isSeries ? `S${ctx.getCurrentSeason()} · B${ctx.getCurrentEpisode()}` : 'Film';
    if (source) {
      const descriptor = ctx.getRoomSourceDescriptor();
      source.textContent = descriptor?.name ? `Ortak kaynak: ${descriptor.name}` : 'Ortak kaynak aranıyor…';
    }
  }

  function setupRoomCloudPopover() {
    const toggleBtn = modalContainer.querySelector('#btn-room-cloud-toggle');
    const popover = modalContainer.querySelector('#room-cloud-popover');
    const closeBtn = modalContainer.querySelector('#btn-room-cloud-close');
    if (!toggleBtn || !popover) return;
    if (!popover.querySelector('#btn-room-open-handshake')) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.id = 'btn-room-open-handshake';
      btn.className = 'cp-room-open-handshake-btn';
      btn.textContent = 'Ortak Kaynak & Onay';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        popover.hidden = true;
        toggleBtn.classList.remove('active');
        roomSourcePanelManualOpen = true;
        roomSourcePanelDismissed = false;
        renderRoomSourceApprovalPanel(roomHandshakeState || window.__cinepulseDecisionRoomPresence);
      });
      popover.appendChild(btn);
    }

    const setOpen = (open) => {
      popover.hidden = !open;
      toggleBtn.setAttribute('aria-expanded', String(open));
      toggleBtn.classList.toggle('active', open);
      if (open) ctx.renderPlayerIcons(popover);
    };

    toggleBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      setOpen(popover.hidden);
    });
    closeBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      setOpen(false);
    });
    modalScope.on(document, 'click', (e) => {
      if (!popover.hidden && !popover.contains(e.target) && !toggleBtn.contains(e.target)) setOpen(false);
    });
    modalScope.on(document, 'keydown', (e) => {
      if (e.key === 'Escape' && !popover.hidden) { setOpen(false); e.stopPropagation(); }
    });
  }

  const escRoomHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);

  function shouldShowRoomHandshakePanel(state) {
    if (!roomSync) return false;
    if (roomSourcePanelManualOpen) return true;
    if (roomSourcePanelDismissed || roomHandshakeApprovedOnce) return false;
    const count = Math.max(
      Array.isArray(state?.participants) ? state.participants.length : 0,
      Number(state?.peerCount || 0) + 1
    );
    return count >= 2;
  }

  function renderRoomSourceApprovalPanel(state) {
    if (!roomSync) return;
    const hostEl = modalContainer.querySelector('#cinema-modal-box') || modalContainer;
    if (!hostEl) return;
    let panel = hostEl.querySelector('#cp-room-handshake');
    if (!shouldShowRoomHandshakePanel(state)) {
      if (panel) panel.remove();
      return;
    }
    if (!panel) {
      panel = document.createElement('div');
      panel.id = 'cp-room-handshake';
      panel.className = 'cp-room-handshake';
      hostEl.appendChild(panel);
    }
    const isHost = ctx.isRoomModerator();
    const selfId = state?.selfId || window.__cinepulseDecisionRoomPresence?.selfId || '';
    const participants = Array.isArray(state?.participants) ? state.participants : [];
    const readyPeers = state?.readyPeers || {};
    const commonSources = Array.isArray(state?.commonSources) ? state.commonSources : [];
    const hostSources = Array.isArray(state?.hostSources) ? state.hostSources : [];
    const selected = state?.selectedRoomSource || null;
    const selectedKey = state?.selectedRoomSourceKey || '';
    const myReady = Boolean(selfId && readyPeers[selfId]);
    const listToShow = commonSources.length ? commonSources : hostSources;
    const commonMode = commonSources.length > 0;
    const isSameSel = (s) => {
      if (!selected || !s) return false;
      if (s.id && selected.id && s.id === selected.id) return true;
      if (s.streamUrl && selected.streamUrl && s.streamUrl.split('?')[0] === selected.streamUrl.split('?')[0]) return true;
      return String(s.name || '').toLowerCase() === String(selected.name || '').toLowerCase()
        && String(s.category || '') === String(selected.category || '');
    };
    const kisaKalite = (q) => {
      const m = String(q || '').match(/(4K|2160p|1440p|1080p|720p|480p|360p)/i);
      return m ? m[1] : 'HD';
    };
    const qualRank = (q) => {
      const u = String(q || '').toUpperCase();
      if (u.includes('4K') || u.includes('2160')) return 5;
      if (u.includes('1440')) return 4;
      if (u.includes('1080')) return 3;
      if (u.includes('720')) return 2;
      return 1;
    };
    const sorted = [...listToShow].sort((a, b) => {
      const catD = (a.category === 'dubbed' ? 0 : 1) - (b.category === 'dubbed' ? 0 : 1);
      if (catD !== 0) return catD;
      const pD = (/prime/i.test(a.name || a.provider || '') ? 0 : 1) - (/prime/i.test(b.name || b.provider || '') ? 0 : 1);
      if (pD !== 0) return pD;
      return qualRank(b.quality) - qualRank(a.quality);
    });

    const peersHtml = participants.map((p) => {
      const ok = Boolean(readyPeers[p.id]);
      const role = p.role === 'moderator' ? '★ ' : '';
      return `<span class="cp-rh-peer ${ok ? 'is-ready' : ''}">${role}${escRoomHtml(p.nickname || 'İzleyici')} · ${ok ? 'Hazır' : 'Bekleniyor'}</span>`;
    }).join('');

    const cardsHtml = sorted.length
      ? sorted.slice(0, 24).map((s, idx) => {
        const isSel = isSameSel(s);
        const isDub = s.category !== 'subtitled';
        const q = escRoomHtml(kisaKalite(s.quality || 'HD'));
        const nm = escRoomHtml(String(s.name || s.provider || 'Pulse').replace(/\s*[·•].*$/, '').trim());
        const subLbl = `${isDub ? 'Dublaj' : 'Altyazılı'}${commonMode ? ' · Ortak' : ''}`;
        return `<button type="button" class="ep-src-card cp-rh-ep-card ${isSel ? 'is-selected' : ''} ${isDub ? 'is-dub' : ''} ${/4k|2160|1080/i.test(q) ? 'is-hd' : ''}" data-rh-idx="${idx}" ${isHost ? '' : 'disabled'}>
          <span class="ep-src-qual">${q}</span>
          <span class="ep-src-name">${nm}</span>
          <span class="ep-src-lang">${subLbl}</span>
        </button>`;
      }).join('')
      : `<div class="cp-rh-empty">Kaynaklar eşleştiriliyor… (Diğer cihazın kaynak listesi bekleniyor)</div>`;

    const selSummary = selected
      ? `Seçili: <b>${escRoomHtml(String(selected.name || selected.provider || 'Kaynak').replace(/\s*[·•].*$/, '').trim())}</b> · ${escRoomHtml(kisaKalite(selected.quality || 'HD'))} · ${selected.category === 'subtitled' ? 'Altyazılı' : 'Dublaj'}`
      : (isHost ? 'Herkesin izleyeceği ortak bir kaynak seç.' : 'Moderatörün ortak kaynak seçmesi bekleniyor…');

    panel.innerHTML = `
      <div class="cp-rh-card" role="dialog" aria-label="Ortak Kaynak Onayı">
        <div class="cp-rh-head">
          <div>
            <h3>Kaynaklar</h3>
            <p>${commonMode ? `✓ ${commonSources.length} ortak kaynak her iki cihazda hazır` : 'Ortak kaynaklar taranıyor…'}</p>
          </div>
          <button type="button" class="cp-rh-close" data-rh-close aria-label="Kapat">×</button>
        </div>
        <div class="cp-rh-peers">${peersHtml}</div>
        <div class="ep-src-grid cp-rh-ep-grid">${cardsHtml}</div>
        <div class="cp-rh-foot">
          <div class="cp-rh-sel">${selSummary}</div>
          <div class="cp-rh-actions">
            ${selected ? `<button type="button" class="cp-rh-approve ${myReady ? 'is-ready' : ''}" data-rh-approve>${myReady ? '✓ Onaylandı' : 'Kaynağı Onayla'}</button>` : ''}
          </div>
        </div>
      </div>
    `;

    panel.querySelector('[data-rh-close]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      roomSourcePanelManualOpen = false;
      roomSourcePanelDismissed = true;
      panel.remove();
    });

    if (isHost) {
      panel.querySelectorAll('[data-rh-idx]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const chosen = sorted[Number(btn.dataset.rhIdx)];
          if (!chosen) return;
          ctx.setRequiredRoomSource(chosen);
          ctx.applyRequiredRoomSource();
          window.dispatchEvent(new CustomEvent('cinepulse:room-source-select', {
            detail: { roomCode: roomSync.roomCode, source: chosen, hostReady: true, autoStart: false }
          }));
        });
      });
    }

    panel.querySelector('[data-rh-approve]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!selected) return;
      ctx.setRequiredRoomSource(selected);
      ctx.applyRequiredRoomSource();
      window.dispatchEvent(new CustomEvent('cinepulse:room-source-ready', {
        detail: { roomCode: roomSync.roomCode, sourceKey: selectedKey, ready: true }
      }));
    });
  }

  if (roomSync) {
    modalScope.on(window, 'cinepulse:player-sync-remote', (event) => applyRemoteRoomPlayback(event.detail));
    if (roomSync.initialSync) {
      window.setTimeout(() => applyRemoteRoomPlayback(roomSync.initialSync), 0);
    }
    modalScope.on(window, 'cinepulse:room-source-handshake', (event) => {
      const detail = event.detail;
      if (!detail || detail.roomCode !== roomSync.roomCode) return;
      roomHandshakeState = detail;
      const sel = detail.selectedRoomSource;
      const selKey = detail.selectedRoomSourceKey || '';

      if (sel && (detail.selectedChanged || detail.autoStart)) {
        ctx.setRequiredRoomSource(sel);
        ctx.applyRequiredRoomSource();
        if (!detail.autoStart && !detail.roomAllReady) {
          roomHandshakeApprovedOnce = false;
          roomSourcePanelDismissed = false;
        }
      }

      if (sel && (detail.roomAllReady || detail.autoStart) && selKey && selKey !== lastAutoStartedKey) {
        lastAutoStartedKey = selKey;
        roomHandshakeApprovedOnce = true;
        roomSourcePanelManualOpen = false;
        roomSourcePanelDismissed = true;
        ctx.setRequiredRoomSource(sel);
        ctx.applyRequiredRoomSource();
        if (detail.roomAllReady) {
          applyingRoomSync = true;
          try {
            if (!detail.autoStart) ctx.oynatmaSarmala(0);
            ctx.oynatmaBaslat();
          } catch (_) {}
          window.setTimeout(() => { applyingRoomSync = false; }, 450);
          showToast('Herkes onayladı — ortak yayın başlatılıyor!', 'success');
        }
      }
      renderRoomSourceApprovalPanel(detail);
    });
    modalScope.on(window, 'cinepulse:decision-room-presence', (event) => {
      const p = event.detail;
      if (!p || p.roomCode !== roomSync.roomCode) return;
      roomHandshakeState = p;
      renderRoomSourceApprovalPanel(p);
    });
    modalScope.on(window, 'cinepulse:room-finish-remote', (event) => renderRoomFinishOverlay(event.detail));
    modalScope.on(window, 'cinepulse:room-finish-vote-remote', (event) => renderRoomFinishOverlay(event.detail));
    modalScope.on(window, 'cinepulse:room-reaction-remote', (event) => showRoomReaction(event.detail));
    modalScope.on(window, 'cp-native-room-reaction', (event) => {
      const emoji = String(event?.detail || '').trim();
      if (!emoji) return;
      const reaction = { roomCode: roomSync.roomCode, emoji, at: ctx.oynatmaKonum() };
      window.dispatchEvent(new CustomEvent('cinepulse:room-reaction-send', { detail: reaction }));
    });
    modalScope.add(() => { try { nativeOdaHud(false, ''); } catch (_) {} });
    modalScope.on(window, 'cinepulse:room-summary-remote', (event) => {
      const summary = event.detail;
      if (!summary || summary.roomCode !== roomSync.roomCode || String(summary.mediaId) !== String(roomSync.mediaId)) return;
      latestRoomSummary = summary;
      if (activeRoomFinish) renderRoomFinishOverlay(activeRoomFinish);
    });
    modalScope.on(window, 'cinepulse:room-chat-remote', (event) => {
      const message = event.detail;
      const mine = message?.senderId === window.__cinepulseDecisionRoomPresence?.selfId;
      appendRoomChatMessage(message, mine);
      const panel = modalContainer.querySelector('#room-chat-panel');
      if (!mine && (!panel || panel.classList.contains('hidden'))) {
        roomUnreadMessages += 1;
        updateRoomChatBadge();
      }
    });
    modalScope.on(window, 'cinepulse:room-playback-health-remote', (event) => {
      const health = event.detail;
      if (!health || health.roomCode !== roomSync.roomCode || !ctx.isRoomModerator() || roomSyncMode !== 'strict') return;
      roomParticipantHealth.set(health.senderId, health.status);
      const video = modalContainer.querySelector('#hls-video-player');
      const someoneBuffering = Array.from(roomParticipantHealth.values()).includes('buffering');
      if (someoneBuffering && video && !video.paused) {
        roomPausedForParticipants = true;
        video.pause();
      } else if (!someoneBuffering && roomPausedForParticipants && video?.paused) {
        roomPausedForParticipants = false;
        video.play().catch(() => {});
      }
    });
    modalScope.on(window, 'cinepulse:room-playback-progress-remote', (event) => {
      const progress = event.detail;
      if (!progress || progress.roomCode !== roomSync.roomCode || !ctx.isRoomModerator() || roomSyncMode !== 'smooth') return;
      roomParticipantProgress.set(progress.senderId, progress);
      const video = modalContainer.querySelector('#hls-video-player');
      if (!video || !Number.isFinite(video.currentTime)) return;
      const fresh = Array.from(roomParticipantProgress.values()).filter((item) => Date.now() - item.reportedAt < 25000);
      const maximumLag = fresh.reduce((largest, item) => Math.max(largest, video.currentTime - item.time), 0);
      const participantLead = progress.time - video.currentTime;
      fresh.forEach((item) => {
        const drift = video.currentTime - item.time;
        if (Math.abs(drift) < 45) return;
        const lastSent = roomRhythmLastSent.get(item.senderId) || 0;
        if (Date.now() - lastSent < 12000) return;
        roomRhythmLastSent.set(item.senderId, Date.now());
        window.dispatchEvent(new CustomEvent('cinepulse:room-rhythm', {
          detail: { roomCode: roomSync.roomCode, targetId: item.senderId, mediaId: roomSync.mediaId, type: roomSync.type, drift },
        }));
      });
      if (maximumLag >= 90 && !roomCheckpointPause && !video.paused) {
        roomCheckpointPause = true;
        suppressRoomSyncUntil = Date.now() + 2500;
        video.pause();
        showToast(`${progress.nickname || 'Katılımcı'} geride kaldı; fark büyümesin diye kısa süre bekleniyor.`, 'info');
      } else if (roomCheckpointPause && maximumLag <= 12 && video.paused) {
        roomCheckpointPause = false;
        suppressRoomSyncUntil = Date.now() + 2500;
        video.play().catch(() => {});
        showToast('Katılımcı yakaladı; akıcı izleme devam ediyor.', 'success');
      }
      if (participantLead >= 90 && !roomHeldParticipants.has(progress.senderId)) {
        roomHeldParticipants.set(progress.senderId, progress.time);
        window.dispatchEvent(new CustomEvent('cinepulse:room-playback-checkpoint', {
          detail: { roomCode: roomSync.roomCode, targetId: progress.senderId, action: 'hold', mediaId: roomSync.mediaId, type: roomSync.type },
        }));
      }
    });
    modalScope.on(window, 'cinepulse:room-playback-checkpoint-remote', (event) => {
      const checkpoint = event.detail;
      const selfId = window.__cinepulseDecisionRoomPresence?.selfId;
      if (!checkpoint || roomSyncMode !== 'smooth' || checkpoint.roomCode !== roomSync.roomCode
        || checkpoint.targetId !== selfId || String(checkpoint.mediaId) !== String(roomSync.mediaId) || checkpoint.type !== roomSync.type) return;
      const video = modalContainer.querySelector('#hls-video-player');
      if (!video) return;
      suppressRoomSyncUntil = Date.now() + 2500;
      if (checkpoint.action === 'hold' && !video.paused) {
        roomRemoteCheckpointPause = true;
        video.pause();
        showToast('Moderatör geride kaldı; sana yaklaşana kadar kısa süre bekleniyor.', 'info');
      } else if (checkpoint.action === 'resume' && roomRemoteCheckpointPause && video.paused) {
        roomRemoteCheckpointPause = false;
        video.play().catch(() => {});
        showToast('Moderatör yakaladı; akıcı izleme devam ediyor.', 'success');
      }
    });
    modalScope.on(window, 'cinepulse:room-rhythm-remote', (event) => {
      const rhythm = event.detail;
      const selfId = window.__cinepulseDecisionRoomPresence?.selfId;
      if (!rhythm || rhythm.roomCode !== roomSync.roomCode || rhythm.targetId !== selfId
        || String(rhythm.mediaId) !== String(roomSync.mediaId) || rhythm.type !== roomSync.type) return;
      const stage = modalContainer.querySelector('#player-iframe-wrapper');
      if (!stage) return;
      stage.querySelector('#room-rhythm-card')?.remove();
      const seconds = Math.round(Math.abs(Number(rhythm.drift) || 0));
      const card = document.createElement('aside');
      card.id = 'room-rhythm-card';
      card.className = 'room-rhythm-card';
      card.innerHTML = Number(rhythm.drift) > 0
        ? `<i data-lucide="clock-3"></i><span><b>${Math.ceil(seconds / 60)} dk geridesin</b><small>Akıcı izlemeye devam et; oda seni bekliyor.</small></span>`
        : `<i data-lucide="clock-3"></i><span><b>Öndesin</b><small>Diğer izleyici sana yaklaşıyor.</small></span>`;
      stage.appendChild(card);
      ctx.renderPlayerIcons(card);
      window.setTimeout(() => card.remove(), 8500);
    });
    modalScope.on(window, 'cinepulse:room-playback-finished-remote', (event) => {
      const finished = event.detail;
      if (!finished || roomSyncMode !== 'smooth' || finished.roomCode !== roomSync.roomCode
        || String(finished.mediaId) !== String(roomSync.mediaId) || finished.type !== roomSync.type) return;
      const episodeLabel = finished.type === 'tv' ? `S${finished.season} B${finished.episode}` : 'filmi';
      showToast(`🎬 ${finished.nickname || 'Bir katılımcı'} ${episodeLabel} bitirdi. Sen akıcı izlemeye devam ediyorsun.`, 'info');
    });
  }

  return {
    applyRemoteRoomPlayback,
    toggleRoomChatPanel,
    renderRoomReactionDock,
    startRoomFinishDecision,
    requestRoomFullscreen,
    renderRoomPlayerHud,
    setupRoomCloudPopover,
    getApplyingRoomSync: () => applyingRoomSync,
    getPendingRoomPlayback: () => pendingRoomPlayback,
    setPendingRoomPlayback: (v) => { pendingRoomPlayback = v; },
    getRoomSyncMode: () => roomSyncMode,
    getSuppressRoomSyncUntil: () => suppressRoomSyncUntil,
    getRoomPausedForParticipants: () => roomPausedForParticipants,
    hasHeldParticipants: () => roomHeldParticipants.size > 0,
    getHeldParticipants: () => roomHeldParticipants,
    getRoomPlaybackSettings: () => roomPlaybackSettings,
    isHandshakeWaiting: () => shouldShowRoomHandshakePanel(roomHandshakeState || window.__cinepulseDecisionRoomPresence),
    openSourceHandshake: () => {
      roomSourcePanelManualOpen = true;
      roomSourcePanelDismissed = false;
      renderRoomSourceApprovalPanel(roomHandshakeState || window.__cinepulseDecisionRoomPresence);
    },
  };
}

