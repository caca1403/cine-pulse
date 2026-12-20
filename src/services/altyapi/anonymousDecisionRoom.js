/* ==========================================================================
   CinePulse — Anonymous Decision Room transport
   Rooms use WebRTC data channels. A public WebTorrent tracker only exchanges
   connection offers; room messages travel directly between browsers and are
   kept in memory for the lifetime of the open room.
   ========================================================================== */

import TrackerClient from 'bittorrent-tracker/client';
import { Buffer as BrowserBuffer } from 'buffer';
import browserProcess from 'process/browser';

// bittorrent-tracker tarayıcı sürümü, kimlik paketlerini üretirken Buffer'ın
// global olarak bulunacağını varsayıyor. Vite Node global'lerini eklemediği
// için bu uyumluluğu yalnız oda modülü yüklendiğinde sağlıyoruz.
if (!globalThis.Buffer) globalThis.Buffer = BrowserBuffer;
if (!globalThis.process) globalThis.process = browserProcess;

const TRACKERS = [
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.btorrent.xyz',
  'wss://tracker.webtorrent.dev',
  'wss://tracker.files.fm:7073/announce',
  'wss://spacetrackr.link:443/announce',
  'wss://tracker.fastcast.nz:443/announce'
];

const MAX_RECENT_MESSAGES = 160;
const ROOM_OWNER_KEY_PREFIX = 'cinepulse.decision-room.owner.';
export const DECISION_ROOM_AUTOPLAY_KEY = 'cinepulse.decision-room.autoplay';

function randomHex(byteLength = 12) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
}

function safeRoomCode(value = '') {
  const code = String(value).replace(/\D/g, '');
  return code.length === 6 ? code : '';
}

function openSharedContent(card, roomCode = '', initialSync = null) {
  if (!card?.id) return;
  const type = card.type === 'tv' ? 'tv' : 'movie';
  try {
    sessionStorage.setItem(DECISION_ROOM_AUTOPLAY_KEY, JSON.stringify({
      id: String(card.id),
      type,
      roomCode: safeRoomCode(roomCode),
      season: type === 'tv' ? Math.max(1, Number(card.season) || 1) : null,
      episode: type === 'tv' ? Math.max(1, Number(card.episode) || 1) : null,
      initialSync: initialSync || null,
      createdAt: Date.now()
    }));
  } catch (_) {}
  // Oda penceresi, detay ekranı ve oynatıcı arasında üst üste kalmamalı.
  // Bu olay hem moderatörün hem de katılımcının kendi penceresini kapatır.
  window.dispatchEvent(new CustomEvent('cinepulse:decision-room-open'));
  const targetHash = `#detail?type=${type}&id=${card.id}`;
  // Aynı dizinin farklı bölümü seçildiğinde hash değişmez. Bu durumda router
  // doğal hashchange üretmez ve katılımcıdaki tek kullanımlık oda komutu
  // tüketilmeden kalır; rotayı kendimiz yeniden çalıştırıyoruz.
  if (window.location.hash === targetHash) {
    window.dispatchEvent(new Event('hashchange'));
  } else {
    window.location.hash = targetHash;
  }
}

async function roomInfoHash(roomCode) {
  const input = new TextEncoder().encode(`cinepulse-decision-room-v1:${roomCode}`);
  const digest = await crypto.subtle.digest('SHA-256', input);
  return Array.from(new Uint8Array(digest).slice(0, 20), byte => byte.toString(16).padStart(2, '0')).join('');
}

export function createRoomCode() {
  const value = new Uint32Array(1);
  crypto.getRandomValues(value);
  return String(100000 + (value[0] % 900000));
}

export function rememberRoomOwner(roomCode) {
  const safeCode = safeRoomCode(roomCode);
  if (!safeCode) return;
  try { sessionStorage.setItem(`${ROOM_OWNER_KEY_PREFIX}${safeCode}`, '1'); } catch (_) {}
}

export function isRememberedRoomOwner(roomCode) {
  const safeCode = safeRoomCode(roomCode);
  if (!safeCode) return false;
  try { return sessionStorage.getItem(`${ROOM_OWNER_KEY_PREFIX}${safeCode}`) === '1'; } catch (_) { return false; }
}

export function getRoomCodeFromUrl() {
  try {
    return safeRoomCode(new URL(window.location.href).searchParams.get('oda') || '');
  } catch (_) {
    return '';
  }
}

export function buildRoomUrl(roomCode) {
  const url = new URL(window.location.href);
  url.searchParams.set('oda', safeRoomCode(roomCode));
  return url.toString();
}

export function removeRoomCodeFromUrl() {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('oda');
    history.replaceState(history.state, '', url.toString());
  } catch (_) {}
}

export function createAnonymousNickname() {
  const labels = ['Sinemasever', 'Gece Kuşu', 'Patlamış Mısır', 'Film Avcısı', 'Koltuğunda'];
  const suffix = randomHex(2).toUpperCase();
  return `${labels[Math.floor(Math.random() * labels.length)]} ${suffix}`;
}

export class AnonymousDecisionRoom {
  constructor({ roomCode, nickname = createAnonymousNickname(), isHost = false }) {
    this.roomCode = safeRoomCode(roomCode);
    this.nickname = String(nickname || createAnonymousNickname()).slice(0, 30);
    this.isHost = Boolean(isHost);
    this.selfId = randomHex(10);
    this.client = null;
    this.peers = new Map();
    this.peerParticipantIds = new WeakMap();
    this.trackerPeerCount = 1;
    this.announceTimer = null;
    this.participants = new Map([[this.selfId, {
      id: this.selfId,
      nickname: this.nickname,
      role: this.isHost ? 'moderator' : 'participant'
    }]]);
    this.listeners = new Set();
    this.receivedIds = new Set();
    this.cards = [];
    this.votes = {};
    this.ratings = {};
    this.suggestions = [];
    this.syncMode = 'smooth';
    this.silentVoting = false;
    this.sharedPlayback = null;
    this.stagingCard = null;
    this.lastPlayerSync = null;
    this.roomFinish = null;
    this.chatMessages = [];
    this.roomSummary = null;
    this.playbackStartedAt = 0;
    this.roomActivity = { reactions: [], chats: [] };
    this.roomSourcesByPeer = new Map();
    this.roomSelectedSource = null;
    this.roomReadyByPeer = new Map();
    this.roomHandshakeSeq = 0;
    this.onRoomSourcesReport = event => {
      const detail = event.detail;
      if (!detail || safeRoomCode(detail.roomCode) !== this.roomCode) return;
      const compact = (Array.isArray(detail.sources) ? detail.sources.slice(0, 45) : []).map(s => ({
        id: String(s?.id || '').slice(0, 64),
        name: String(s?.name || s?.provider || 'Pulse').slice(0, 48),
        provider: String(s?.provider || s?.name || '').slice(0, 40),
        quality: String(s?.quality || 'HD').slice(0, 12),
        category: s?.category === 'subtitled' ? 'subtitled' : 'dubbed',
        matchKey: String(s?.matchKey || '').slice(0, 48),
        streamUrl: s?.streamUrl ? String(s.streamUrl).split('?')[0].slice(0, 120) : ''
      }));
      this.roomSourcesByPeer.set(this.selfId, compact);
      this.broadcast({
        type: 'room-sources',
        senderId: this.selfId,
        mediaId: String(detail.mediaId || this.sharedPlayback?.id || this.stagingCard?.id || ''),
        mediaType: (detail.mediaType || this.stagingCard?.type || this.sharedPlayback?.type) === 'tv' ? 'tv' : 'movie',
        season: Number(detail.season || this.stagingCard?.season || this.sharedPlayback?.season) || 1,
        episode: Number(detail.episode || this.stagingCard?.episode || this.sharedPlayback?.episode) || 1,
        sources: compact
      });
      this.emitSourceHandshake();
    };
    this.onRoomSourceSelect = event => {
      const detail = event.detail;
      if (!this.isHost || !detail || safeRoomCode(detail.roomCode) !== this.roomCode || !detail.source) return;
      this.roomSelectedSource = detail.source;
      this.roomHandshakeSeq += 1;
      const autoStart = Boolean(detail.autoStart);
      this.roomReadyByPeer.clear();
      if (detail.hostReady !== false) {
        this.roomReadyByPeer.set(this.selfId, {
          sourceKey: this.roomSourceKey(detail.source),
          ready: true
        });
      }
      this.broadcast({
        type: 'room-source-select',
        senderId: this.selfId,
        seq: this.roomHandshakeSeq,
        source: detail.source,
        autoStart,
        hostReady: detail.hostReady !== false
      });
      this.emitSourceHandshake({ autoStart, selectedChanged: true });
    };
    this.onRoomSourceReady = event => {
      const detail = event.detail;
      if (!detail || safeRoomCode(detail.roomCode) !== this.roomCode) return;
      const sourceKey = String(detail.sourceKey || (this.roomSelectedSource ? this.roomSourceKey(this.roomSelectedSource) : ''));
      const ready = detail.ready !== false;
      this.roomReadyByPeer.set(this.selfId, { sourceKey, ready });
      this.broadcast({
        type: 'room-source-ready',
        senderId: this.selfId,
        sourceKey,
        ready
      });
      this.emitSourceHandshake();
    };
    window.addEventListener('cinepulse:room-sources-report', this.onRoomSourcesReport);
    window.addEventListener('cinepulse:room-source-select', this.onRoomSourceSelect);
    window.addEventListener('cinepulse:room-source-ready', this.onRoomSourceReady);
    this.onPlayerSync = event => {
      const sync = event.detail;
      if (!this.isHost || !sync || safeRoomCode(sync.roomCode) !== this.roomCode || !this.sharedPlayback) return;
      if (String(sync.mediaId) !== String(this.sharedPlayback.id) || sync.type !== this.sharedPlayback.type) return;
      this.lastPlayerSync = sync;
      this.broadcast({ type: 'player-sync', sync });
    };
    window.addEventListener('cinepulse:player-sync', this.onPlayerSync);
    this.onRoomFinish = event => {
      const finish = event.detail;
      if (!this.isHost || !finish || safeRoomCode(finish.roomCode) !== this.roomCode) return;
      this.roomFinish = finish;
      this.broadcast({ type: 'room-finish', finish });
    };
    this.onRoomFinishVote = event => {
      const vote = event.detail;
      if (!vote || safeRoomCode(vote.roomCode) !== this.roomCode || !vote.optionId) return;
      this.broadcast({ type: 'room-finish-vote', vote });
    };
    this.onRoomFinishChoice = event => {
      const choice = event.detail;
      if (!this.isHost || !choice || safeRoomCode(choice.roomCode) !== this.roomCode) return;
      this.broadcast({ type: 'room-finish-choice', choice });
      this.applyRoomFinishChoice(choice);
    };
    this.onRoomReaction = event => {
      const reaction = event.detail;
      if (!reaction || safeRoomCode(reaction.roomCode) !== this.roomCode || !reaction.emoji) return;
      const enriched = { ...reaction, senderId: this.selfId, sentAt: Date.now() };
      this.recordRoomReaction(enriched);
      this.broadcast({ type: 'room-reaction', reaction: enriched });
    };
    window.addEventListener('cinepulse:room-finish', this.onRoomFinish);
    window.addEventListener('cinepulse:room-finish-vote', this.onRoomFinishVote);
    window.addEventListener('cinepulse:room-finish-choice', this.onRoomFinishChoice);
    window.addEventListener('cinepulse:room-reaction', this.onRoomReaction);
    this.onRoomChatSend = event => {
      const message = event.detail;
      const text = String(message?.text || '').trim().slice(0, 240);
      if (!message || safeRoomCode(message.roomCode) !== this.roomCode || !text) return;
      const chat = {
        id: String(message.id || `chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`),
        text,
        nickname: this.nickname,
        senderId: this.selfId,
        sentAt: Number(message.sentAt) || Date.now(),
        at: Math.max(0, Number(message.at) || 0)
      };
      this.chatMessages = [...this.chatMessages, chat].slice(-60);
      this.recordRoomChat(chat);
      this.broadcast({ type: 'room-chat', chat });
    };
    window.addEventListener('cinepulse:room-chat-send', this.onRoomChatSend);
    this.onRoomPlaybackHealth = event => {
      const health = event.detail;
      if (!health || safeRoomCode(health.roomCode) !== this.roomCode || health.senderId === this.selfId) return;
      this.broadcast({ type: 'playback-health', health: {
        senderId: this.selfId,
        status: health.status === 'buffering' ? 'buffering' : 'ready',
        bufferedAhead: Math.max(0, Number(health.bufferedAhead) || 0),
        reportedAt: Date.now()
      }});
    };
    window.addEventListener('cinepulse:room-playback-health', this.onRoomPlaybackHealth);
    this.onRoomPlaybackProgress = event => {
      const progress = event.detail;
      if (!progress || safeRoomCode(progress.roomCode) !== this.roomCode) return;
      this.broadcast({ type: 'playback-progress', progress: {
        senderId: this.selfId,
        nickname: this.nickname,
        time: Math.max(0, Number(progress.time) || 0),
        playing: Boolean(progress.playing),
        buffering: Boolean(progress.buffering),
        reportedAt: Date.now()
      }});
    };
    window.addEventListener('cinepulse:room-playback-progress', this.onRoomPlaybackProgress);
    this.onRoomPlaybackCheckpoint = event => {
      const checkpoint = event.detail;
      if (!this.isHost || !checkpoint || safeRoomCode(checkpoint.roomCode) !== this.roomCode || !checkpoint.targetId) return;
      this.broadcast({ type: 'playback-checkpoint', checkpoint: {
        targetId: checkpoint.targetId,
        action: checkpoint.action === 'resume' ? 'resume' : 'hold',
        mediaId: String(checkpoint.mediaId || ''),
        type: checkpoint.type === 'tv' ? 'tv' : 'movie'
      }});
    };
    window.addEventListener('cinepulse:room-playback-checkpoint', this.onRoomPlaybackCheckpoint);
    this.onRoomPlaybackFinished = event => {
      const finished = event.detail;
      if (!finished || safeRoomCode(finished.roomCode) !== this.roomCode) return;
      this.broadcast({ type: 'playback-finished', finished: {
        mediaId: String(finished.mediaId || ''),
        type: finished.type === 'tv' ? 'tv' : 'movie',
        season: Math.max(1, Number(finished.season) || 1),
        episode: Math.max(1, Number(finished.episode) || 1),
        nickname: this.nickname
      }});
    };
    window.addEventListener('cinepulse:room-playback-finished', this.onRoomPlaybackFinished);
    this.onRoomSummary = event => {
      const details = event.detail;
      if (!this.isHost || !details || safeRoomCode(details.roomCode) !== this.roomCode) return;
      const reactionCounts = new Map();
      this.roomActivity.reactions.forEach(item => reactionCounts.set(item.emoji, (reactionCounts.get(item.emoji) || 0) + 1));
      const topReaction = Array.from(reactionCounts.entries()).sort((a, b) => b[1] - a[1])[0] || null;
      const talkBuckets = new Map();
      this.roomActivity.chats.forEach(item => {
        const bucket = Math.floor(Math.max(0, Number(item.at) || 0) / 60) * 60;
        talkBuckets.set(bucket, (talkBuckets.get(bucket) || 0) + 1);
      });
      const topTalk = Array.from(talkBuckets.entries()).sort((a, b) => b[1] - a[1])[0] || null;
      this.roomSummary = {
        roomCode: this.roomCode,
        mediaId: String(details.mediaId || this.sharedPlayback?.id || ''),
        type: details.type === 'tv' ? 'tv' : 'movie',
        participants: this.participants.size,
        watchedSeconds: Math.max(0, Number(details.seconds) || 0),
        topReaction: topReaction ? { emoji: topReaction[0], count: topReaction[1] } : null,
        topTalkSecond: topTalk ? topTalk[0] : null,
        chatCount: this.roomActivity.chats.length
      };
      this.broadcast({ type: 'room-summary', summary: this.roomSummary });
      window.dispatchEvent(new CustomEvent('cinepulse:room-summary-remote', { detail: this.roomSummary }));
    };
    this.onRoomRhythm = event => {
      const rhythm = event.detail;
      if (!this.isHost || !rhythm || safeRoomCode(rhythm.roomCode) !== this.roomCode || !rhythm.targetId) return;
      this.broadcast({ type: 'room-rhythm', rhythm });
    };
    window.addEventListener('cinepulse:room-summary', this.onRoomSummary);
    window.addEventListener('cinepulse:room-rhythm', this.onRoomRhythm);
    this.destroyed = false;
  }

  applyRoomFinishChoice(choice) {
    this.roomFinish = null;
    if (choice.action === 'open' && choice.card?.id) {
      this.sharedPlayback = {
        id: choice.card.id,
        type: choice.card.type === 'tv' ? 'tv' : 'movie',
        season: Math.max(1, Number(choice.card.season) || 1),
        episode: Math.max(1, Number(choice.card.episode) || 1)
      };
      this.lastPlayerSync = null;
      this.playbackStartedAt = Date.now();
      this.roomSummary = null;
      this.roomActivity = { reactions: [], chats: [] };
      this.roomSourcesByPeer.clear();
      this.roomSelectedSource = null;
      this.roomReadyByPeer.clear();
      this.emit();
      openSharedContent(choice.card, this.roomCode);
      return;
    }
    if (choice.action === 'close') {
      this.sharedPlayback = null;
      this.lastPlayerSync = null;
      this.roomSourcesByPeer.clear();
      this.roomSelectedSource = null;
      this.roomReadyByPeer.clear();
      window.dispatchEvent(new CustomEvent('cinepulse:decision-room-close-player', { detail: { roomCode: this.roomCode } }));
    }
    this.emit();
  }

  snapshot() {
    return {
      roomCode: this.roomCode,
      nickname: this.nickname,
      selfId: this.selfId,
      isHost: this.isHost,
      peerCount: this.peers.size,
      trackerPeerCount: this.trackerPeerCount,
      participants: Array.from(this.participants.values()),
      cards: this.cards,
      votes: this.votes,
      ratings: this.ratings,
      suggestions: this.suggestions,
      syncMode: this.syncMode,
      silentVoting: this.silentVoting,
      chatMessages: this.chatMessages,
      roomSummary: this.roomSummary,
      stagingCard: this.stagingCard,
      ...this.buildSourceHandshake()
    };
  }

  subscribe(listener) {
    this.listeners.add(listener);
    listener(this.snapshot());
    return () => this.listeners.delete(listener);
  }

  emit() {
    const state = this.snapshot();
    this.listeners.forEach(listener => listener(state));
    if (this.sharedPlayback) {
      const handshake = this.buildSourceHandshake();
      const presence = {
        roomCode: this.roomCode,
        isHost: this.isHost,
        selfId: this.selfId,
        participants: state.participants,
        peerCount: state.peerCount,
        chatMessages: state.chatMessages,
        syncMode: state.syncMode,
        silentVoting: state.silentVoting,
        roomSummary: state.roomSummary,
        ...handshake
      };
      window.__cinepulseDecisionRoomPresence = presence;
      window.dispatchEvent(new CustomEvent('cinepulse:decision-room-presence', { detail: presence }));
    }
  }

  roomSourceKey(src) {
    if (!src) return '';
    const norm = v => String(v || '').toLowerCase().trim().replace(/\s+/g, ' ');
    const cat = src.category === 'subtitled' ? 'subtitled' : 'dubbed';
    const base = norm(src.matchKey || src.provider || src.name || '').replace(/\s+[a-z0-9#]+$/i, '').trim();
    const qual = norm(src.quality || 'hd').replace(/\s+/g, '');
    return `${cat}|${src.id || base}|${qual}`;
  }

  roomCommonKey(src) {
    if (!src) return '';
    const norm = v => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const cat = src.category === 'subtitled' ? 'subtitled' : 'dubbed';
    const prov = norm(String(src.provider || src.name || '').replace(/\s*[·•].*$/, '').replace(/\s+(?:[A-Z]|#\d+)$/, ''));
    const qm = String(src.quality || '').match(/(4k|2160p|1440p|1080p|720p|480p|360p)/i);
    const qual = qm ? qm[1].toLowerCase() : 'hd';
    return `${cat}|${prov}|${qual}`;
  }

  buildSourceHandshake() {
    const activePeerIds = Array.from(this.participants.keys());
    const reportedPeerIds = activePeerIds.filter(pid => this.roomSourcesByPeer.has(pid));
    const mySources = this.roomSourcesByPeer.get(this.selfId) || [];
    const commonSources = [];
    const seenCommon = new Set();

    // Ortak kaynakları bul: tüm raporlayan cihazlarda (en az 2 cihaz varken) mevcut olanlar
    if (reportedPeerIds.length >= 2) {
      const peerKeySets = reportedPeerIds.map(pid => {
        const set = new Set();
        for (const s of (this.roomSourcesByPeer.get(pid) || [])) {
          if (s.streamUrl) set.add(`url:${s.streamUrl.split('?')[0]}`);
          const ck = this.roomCommonKey(s);
          if (ck) set.add(`ck:${ck}`);
        }
        return set;
      });
      for (const s of mySources) {
        const uk = s.streamUrl ? `url:${s.streamUrl.split('?')[0]}` : '';
        const ck = this.roomCommonKey(s);
        const presentEverywhere = peerKeySets.every(ks => (uk && ks.has(uk)) || (ck && ks.has(`ck:${ck}`)));
        const dedup = ck || uk || s.id;
        if (presentEverywhere && dedup && !seenCommon.has(dedup)) {
          seenCommon.add(dedup);
          commonSources.push({ ...s, isCommon: true, commonKey: ck });
        }
      }
    }

    const hostParticipant = Array.from(this.participants.values()).find(p => p.role === 'moderator');
    const hostSources = hostParticipant ? (this.roomSourcesByPeer.get(hostParticipant.id) || []) : (this.isHost ? mySources : []);
    const selectedKey = this.roomSelectedSource ? this.roomSourceKey(this.roomSelectedSource) : '';
    const readyPeers = {};
    for (const pid of activePeerIds) {
      const r = this.roomReadyByPeer.get(pid);
      readyPeers[pid] = Boolean(r && r.ready && (!selectedKey || r.sourceKey === selectedKey));
    }
    const allReady = Boolean(
      this.roomSelectedSource
      && activePeerIds.length >= 1
      && activePeerIds.every(pid => readyPeers[pid] === true)
    );

    return {
      reportedPeerCount: reportedPeerIds.length,
      commonSources,
      hostSources: hostSources.slice(0, 30),
      selectedRoomSource: this.roomSelectedSource,
      selectedRoomSourceKey: selectedKey,
      readyPeers,
      roomAllReady: allReady
    };
  }

  emitSourceHandshake(extra = {}) {
    if (!this.sharedPlayback && !this.stagingCard) return;
    const handshake = this.buildSourceHandshake();
    const detail = {
      roomCode: this.roomCode,
      isHost: this.isHost,
      selfId: this.selfId,
      participants: Array.from(this.participants.values()),
      ...handshake,
      ...extra
    };
    if (window.__cinepulseDecisionRoomPresence && window.__cinepulseDecisionRoomPresence.roomCode === this.roomCode) {
      window.__cinepulseDecisionRoomPresence = {
        ...window.__cinepulseDecisionRoomPresence,
        ...handshake
      };
    }
    if (this.stagingCard) {
      this.listeners.forEach(listener => listener(this.snapshot()));
    }
    window.dispatchEvent(new CustomEvent('cinepulse:room-source-handshake', { detail }));
  }

  async connect() {
    if (!this.roomCode) throw new Error('Geçersiz oda kodu.');
    const infoHash = await roomInfoHash(this.roomCode);
    if (this.destroyed) return;

    this.client = new TrackerClient({
      infoHash,
      peerId: randomHex(20),
      announce: TRACKERS,
      port: 0,
      rtcConfig: {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:global.stun.twilio.com:3478' }
        ]
      }
    });

    this.client.on('peer', peer => this.attachPeer(peer));
    this.client.on('update', data => {
      const announced = Number(data?.complete || 0) + Number(data?.incomplete || 0);
      this.trackerPeerCount = Math.max(1, announced || 1);
      this.emit();
    });
    this.client.on('warning', () => this.emit());
    // Bir tracker hata verdiğinde diğer tracker'ların çalışmasına izin ver.
    this.client.on('error', () => this.emit());
    this.client.start({ numwant: 5, left: 1 });
    // Public tracker'lar uzun duyuru aralığı verebilir. Kısa ömürlü odalarda
    // bu tekrar denemesi, sonradan katılan telefonun hızlı görünmesini sağlar.
    this.announceTimer = window.setInterval(() => {
      try { this.client?.update({ numwant: 5, left: 1 }); } catch (_) {}
    }, 15000);
    this.emit();
  }

  attachPeer(peer) {
    let peerKey = peer.id || randomHex(8);
    const onConnect = () => {
      if (this.destroyed) return;
      peerKey = peer.id || peerKey;
      this.peers.set(peerKey, peer);
      this.sendTo(peer, {
        type: 'hello',
        participant: {
          id: this.selfId,
          nickname: this.nickname,
          role: this.isHost ? 'moderator' : 'participant'
        },
        wantsState: true
      });
      this.emit();
    };
    const onData = data => this.receive(data, peer);
    const onClose = () => {
      this.peers.delete(peerKey);
      const participantId = this.peerParticipantIds.get(peer);
      if (participantId) {
        const hasAnotherConnection = Array.from(this.peers.values())
          .some(connectedPeer => this.peerParticipantIds.get(connectedPeer) === participantId);
        if (!hasAnotherConnection) this.participants.delete(participantId);
      }
      this.emit();
    };
    const onError = () => onClose();

    peer.once('connect', onConnect);
    peer.on('data', onData);
    peer.once('close', onClose);
    peer.once('error', onError);
  }

  sendTo(peer, payload) {
    try {
      if (!peer || peer.destroyed || !peer.connected) return;
      peer.send(JSON.stringify({ ...payload, id: randomHex(10), senderId: this.selfId }));
    } catch (_) {}
  }

  broadcast(payload) {
    const message = { ...payload, id: randomHex(10), senderId: this.selfId };
    this.remember(message.id);
    this.peers.forEach(peer => {
      try {
        if (!peer.destroyed && peer.connected) peer.send(JSON.stringify(message));
      } catch (_) {}
    });
  }

  remember(id) {
    this.receivedIds.add(id);
    if (this.receivedIds.size > MAX_RECENT_MESSAGES) {
      this.receivedIds.delete(this.receivedIds.values().next().value);
    }
  }

  receive(raw, sourcePeer) {
    let message;
    try {
      message = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw));
    } catch (_) {
      return;
    }
    if (!message?.id || this.receivedIds.has(message.id) || message.senderId === this.selfId) return;
    this.remember(message.id);

    if (message.type === 'hello' && message.participant?.id) {
      this.participants.set(message.participant.id, message.participant);
      this.peerParticipantIds.set(sourcePeer, message.participant.id);
      // İlk "hello" karşılıklı olduğu için her hello'ya tekrar hello vermek,
      // iki cihaz arasında sonsuz mesaj döngüsü oluşturuyordu. Bu hem mobilde
      // kasmaya hem de bazı tarayıcılarda bağlantının kopmasına yol açıyordu.
      if (message.wantsState) {
        this.sendTo(sourcePeer, {
          type: 'hello',
          participant: {
            id: this.selfId,
            nickname: this.nickname,
            role: this.isHost ? 'moderator' : 'participant'
          }
        });
        // Listeyi yalnız oda sahibi dağıtır. Katılımcının boş ilk durumu oda
        // sahibinin adaylarını ezmemeli.
        if (this.isHost) {
          this.sendTo(sourcePeer, {
            type: 'state',
            cards: this.cards,
            votes: this.votes,
            ratings: this.ratings,
            suggestions: this.suggestions,
            syncMode: this.syncMode,
            silentVoting: this.silentVoting,
            participants: Array.from(this.participants.values()),
            sharedPlayback: this.sharedPlayback,
            stagingCard: this.stagingCard,
            lastPlayerSync: this.lastPlayerSync,
            roomFinish: this.roomFinish,
            chatMessages: this.chatMessages
          });
        }
      }
      this.emit();
    }

    if (message.type === 'state' && Array.isArray(message.cards) && !this.isHost) {
      this.cards = message.cards.slice(0, 12);
      this.votes = message.votes || {};
      this.ratings = message.ratings || {};
      this.suggestions = Array.isArray(message.suggestions) ? message.suggestions.slice(-20) : [];
      this.syncMode = message.syncMode === 'strict' ? 'strict' : 'smooth';
      this.silentVoting = message.silentVoting === true;
      if (Array.isArray(message.participants)) {
        message.participants.forEach(person => {
          if (person?.id && person?.nickname) this.participants.set(person.id, person);
        });
      }
      if (message.stagingCard?.id && !message.sharedPlayback?.id) {
        this.stagingCard = message.stagingCard;
      }
      if (message.sharedPlayback?.id) {
        this.stagingCard = null;
        const playback = {
          id: message.sharedPlayback.id,
          type: message.sharedPlayback.type === 'tv' ? 'tv' : 'movie',
          season: Math.max(1, Number(message.sharedPlayback.season) || 1),
          episode: Math.max(1, Number(message.sharedPlayback.episode) || 1)
        };
        const shouldOpen = !this.sharedPlayback
          || String(this.sharedPlayback.id) !== String(playback.id)
          || this.sharedPlayback.type !== playback.type
          || Number(this.sharedPlayback.season) !== Number(playback.season)
          || Number(this.sharedPlayback.episode) !== Number(playback.episode);
        this.sharedPlayback = playback;
        this.lastPlayerSync = message.lastPlayerSync || null;
        this.roomFinish = message.roomFinish || null;
        this.chatMessages = Array.isArray(message.chatMessages) ? message.chatMessages.slice(-60) : [];
        if (shouldOpen) {
          openSharedContent(playback, this.roomCode, this.lastPlayerSync);
        } else if (this.lastPlayerSync) {
          // Oynatıcı zaten açıksa yeni durum bilgisi doğrudan uygulanır.
          window.dispatchEvent(new CustomEvent('cinepulse:player-sync-remote', { detail: this.lastPlayerSync }));
        }
      }
      this.emit();
    }

    if (message.type === 'cards' && Array.isArray(message.cards) && !this.isHost) {
      this.cards = message.cards.slice(0, 12);
      this.votes = message.votes || {};
      this.ratings = message.ratings || {};
      this.emit();
    }

    if (message.type === 'suggestions' && Array.isArray(message.suggestions) && !this.isHost) {
      this.suggestions = message.suggestions.slice(-20);
      this.emit();
    }

    if (message.type === 'sync-mode' && !this.isHost) {
      this.syncMode = message.syncMode === 'strict' ? 'strict' : 'smooth';
      this.emit();
    }

    if (message.type === 'silent-voting' && !this.isHost) {
      this.silentVoting = message.enabled === true;
      this.emit();
    }

    if (message.type === 'suggest-card' && this.isHost && message.card?.id) {
      const suggestionId = `${message.senderId}:${message.card.type}:${message.card.id}`;
      const alreadyListed = this.cards.some(card => String(card.id) === String(message.card.id) && card.type === message.card.type);
      if (!alreadyListed && !this.suggestions.some(item => item.id === suggestionId)) {
        const participant = this.participants.get(message.senderId);
        this.suggestions = [...this.suggestions, {
          id: suggestionId,
          card: message.card,
          nickname: participant?.nickname || 'Katılımcı'
        }].slice(-20);
        this.broadcast({ type: 'suggestions', suggestions: this.suggestions });
        this.emit();
      }
    }

    if (message.type === 'playback-health' && this.isHost && message.health?.senderId) {
      window.dispatchEvent(new CustomEvent('cinepulse:room-playback-health-remote', {
        detail: { ...message.health, roomCode: this.roomCode, syncMode: this.syncMode }
      }));
    }

    if (message.type === 'playback-progress' && this.isHost && message.progress?.senderId) {
      window.dispatchEvent(new CustomEvent('cinepulse:room-playback-progress-remote', {
        detail: { ...message.progress, roomCode: this.roomCode }
      }));
    }

    if (message.type === 'playback-checkpoint' && message.checkpoint?.targetId) {
      window.dispatchEvent(new CustomEvent('cinepulse:room-playback-checkpoint-remote', {
        detail: { ...message.checkpoint, roomCode: this.roomCode }
      }));
    }

    if (message.type === 'playback-finished' && message.finished?.mediaId) {
      window.dispatchEvent(new CustomEvent('cinepulse:room-playback-finished-remote', {
        detail: { ...message.finished, roomCode: this.roomCode, senderId: message.senderId }
      }));
    }

    if (message.type === 'vote' && message.cardId && message.senderId) {
      this.votes = { ...this.votes, [message.cardId]: { ...(this.votes[message.cardId] || {}), [message.senderId]: message.vote === 'yes' ? 'yes' : 'no' } };
      this.emit();
    }

    if (message.type === 'rating' && message.cardId && message.senderId) {
      const rating = Math.max(1, Math.min(5, Number(message.rating) || 0));
      if (!rating) return;
      this.ratings = { ...this.ratings, [message.cardId]: { ...(this.ratings[message.cardId] || {}), [message.senderId]: rating } };
      this.emit();
    }

    if (message.type === 'stage-card' && message.card?.id && !this.isHost) {
      this.stagingCard = message.card;
      this.roomSourcesByPeer.clear();
      this.roomSelectedSource = null;
      this.roomReadyByPeer.clear();
      this.emit();
    }

    if (message.type === 'stage-cancel' && !this.isHost) {
      this.stagingCard = null;
      this.roomSourcesByPeer.clear();
      this.roomSelectedSource = null;
      this.roomReadyByPeer.clear();
      this.emit();
    }

    if (message.type === 'open' && message.card?.id) {
      this.stagingCard = null;
      this.sharedPlayback = {
        id: message.card.id,
        type: message.card.type === 'tv' ? 'tv' : 'movie',
        season: Math.max(1, Number(message.card.season) || 1),
        episode: Math.max(1, Number(message.card.episode) || 1)
      };
      this.lastPlayerSync = message.initialSync || null;
      this.emit();
      openSharedContent(message.card, this.roomCode, message.initialSync || null);
    }

    if (message.type === 'player-sync' && message.sync && !this.isHost) {
      const sync = message.sync;
      if (!this.sharedPlayback || String(sync.mediaId) !== String(this.sharedPlayback.id) || sync.type !== this.sharedPlayback.type) return;
      this.lastPlayerSync = sync;
      window.dispatchEvent(new CustomEvent('cinepulse:player-sync-remote', { detail: sync }));
    }

    if (message.type === 'room-sources' && Array.isArray(message.sources) && message.senderId) {
      const prevLen = (this.roomSourcesByPeer.get(message.senderId) || []).length;
      const nextList = message.sources.slice(0, 45);
      this.roomSourcesByPeer.set(message.senderId, nextList);
      // Karşı cihaz yeni liste yolladığında bizim güncel listemizi de geri yolla ki iki taraf aynı anda eşitlensin.
      const myList = this.roomSourcesByPeer.get(this.selfId) || [];
      if (myList.length && (nextList.length !== prevLen || message.echo !== true)) {
        const activeCard = this.stagingCard || this.sharedPlayback;
        this.sendTo(sourcePeer, {
          type: 'room-sources',
          echo: true,
          mediaId: String(activeCard?.id || ''),
          mediaType: activeCard?.type === 'tv' ? 'tv' : 'movie',
          season: Number(activeCard?.season) || 1,
          episode: Number(activeCard?.episode) || 1,
          sources: myList
        });
      }
      this.emitSourceHandshake();
    }

    if (message.type === 'room-source-select' && message.source && !this.isHost) {
      this.roomSelectedSource = message.source;
      this.roomHandshakeSeq = Math.max(this.roomHandshakeSeq, Number(message.seq) || 0);
      this.roomReadyByPeer.clear();
      if (message.hostReady !== false && message.senderId) {
        this.roomReadyByPeer.set(message.senderId, {
          sourceKey: this.roomSourceKey(message.source),
          ready: true
        });
      }
      this.emitSourceHandshake({ autoStart: Boolean(message.autoStart), selectedChanged: true });
    }

    if (message.type === 'room-source-ready' && message.senderId) {
      this.roomReadyByPeer.set(message.senderId, {
        sourceKey: String(message.sourceKey || ''),
        ready: message.ready !== false
      });
      this.emitSourceHandshake();
    }

    if (message.type === 'room-finish' && message.finish && !this.isHost) {
      this.roomFinish = message.finish;
      window.dispatchEvent(new CustomEvent('cinepulse:room-finish-remote', { detail: message.finish }));
      this.emit();
    }

    if (message.type === 'room-finish-vote' && message.vote) {
      const vote = message.vote;
      if (this.roomFinish?.id !== vote.finishId) return;
      this.roomFinish = {
        ...this.roomFinish,
        votes: { ...(this.roomFinish.votes || {}), [message.senderId]: vote.optionId }
      };
      window.dispatchEvent(new CustomEvent('cinepulse:room-finish-vote-remote', { detail: this.roomFinish }));
      this.emit();
    }

    if (message.type === 'room-finish-choice' && message.choice && !this.isHost) {
      this.applyRoomFinishChoice(message.choice);
    }

    if (message.type === 'room-reaction' && message.reaction) {
      this.recordRoomReaction(message.reaction);
      window.dispatchEvent(new CustomEvent('cinepulse:room-reaction-remote', { detail: message.reaction }));
    }

    if (message.type === 'room-chat' && message.chat?.text) {
      const chat = { ...message.chat, senderId: message.senderId || message.chat.senderId };
      this.chatMessages = [...this.chatMessages, chat].slice(-60);
      this.recordRoomChat(chat);
      window.dispatchEvent(new CustomEvent('cinepulse:room-chat-remote', { detail: chat }));
    }

    if (message.type === 'room-summary' && message.summary) {
      this.roomSummary = message.summary;
      window.dispatchEvent(new CustomEvent('cinepulse:room-summary-remote', { detail: message.summary }));
      this.emit();
    }

    if (message.type === 'room-rhythm' && message.rhythm?.targetId) {
      window.dispatchEvent(new CustomEvent('cinepulse:room-rhythm-remote', { detail: { ...message.rhythm, roomCode: this.roomCode } }));
    }
  }

  setCards(cards) {
    if (!this.isHost) return;
    this.cards = Array.isArray(cards) ? cards.slice(0, 12) : [];
    this.votes = {};
    this.ratings = {};
    this.broadcast({ type: 'cards', cards: this.cards, votes: this.votes, ratings: this.ratings });
    this.emit();
  }

  addCard(card) {
    if (!this.isHost || !card?.id || this.cards.length >= 12 || this.cards.some(item => String(item.id) === String(card.id) && item.type === card.type)) return false;
    this.cards = [...this.cards, card];
    this.broadcast({ type: 'cards', cards: this.cards, votes: this.votes, ratings: this.ratings });
    this.emit();
    return true;
  }

  suggest(card) {
    if (this.isHost || !card?.id) return false;
    this.broadcast({ type: 'suggest-card', card });
    return true;
  }

  acceptSuggestion(suggestionId) {
    if (!this.isHost) return false;
    const suggestion = this.suggestions.find(item => item.id === suggestionId);
    if (!suggestion || this.cards.length >= 12) return false;
    this.suggestions = this.suggestions.filter(item => item.id !== suggestionId);
    if (!this.cards.some(card => String(card.id) === String(suggestion.card.id) && card.type === suggestion.card.type)) {
      this.cards = [...this.cards, suggestion.card];
      this.broadcast({ type: 'cards', cards: this.cards, votes: this.votes, ratings: this.ratings });
    }
    this.broadcast({ type: 'suggestions', suggestions: this.suggestions });
    this.emit();
    return true;
  }

  dismissSuggestion(suggestionId) {
    if (!this.isHost) return false;
    const next = this.suggestions.filter(item => item.id !== suggestionId);
    if (next.length === this.suggestions.length) return false;
    this.suggestions = next;
    this.broadcast({ type: 'suggestions', suggestions: this.suggestions });
    this.emit();
    return true;
  }

  setSyncMode(mode) {
    if (!this.isHost) return;
    this.syncMode = mode === 'strict' ? 'strict' : 'smooth';
    this.broadcast({ type: 'sync-mode', syncMode: this.syncMode });
    this.emit();
  }

  setSilentVoting(enabled) {
    if (!this.isHost) return;
    this.silentVoting = enabled === true;
    this.broadcast({ type: 'silent-voting', enabled: this.silentVoting });
    this.emit();
  }

  removeCard(cardId) {
    if (!this.isHost || !cardId) return false;
    const nextCards = this.cards.filter(card => String(card.id) !== String(cardId));
    if (nextCards.length === this.cards.length) return false;
    this.cards = nextCards;
    delete this.votes[cardId];
    delete this.ratings[cardId];
    this.broadcast({ type: 'cards', cards: this.cards, votes: this.votes, ratings: this.ratings });
    this.emit();
    return true;
  }

  vote(cardId, vote) {
    if (!cardId) return;
    this.votes = { ...this.votes, [cardId]: { ...(this.votes[cardId] || {}), [this.selfId]: vote === 'yes' ? 'yes' : 'no' } };
    this.broadcast({ type: 'vote', cardId, vote: vote === 'yes' ? 'yes' : 'no' });
    this.emit();
  }

  rate(cardId, rating) {
    if (!cardId) return;
    const value = Math.max(1, Math.min(5, Number(rating) || 0));
    if (!value) return;
    this.ratings = { ...this.ratings, [cardId]: { ...(this.ratings[cardId] || {}), [this.selfId]: value } };
    this.broadcast({ type: 'rating', cardId, rating: value });
    this.emit();
  }

  stageForEveryone(card) {
    if (!card?.id) return;
    this.stagingCard = card;
    this.roomSourcesByPeer.clear();
    this.roomSelectedSource = null;
    this.roomReadyByPeer.clear();
    this.broadcast({ type: 'stage-card', card });
    this.emit();
  }

  cancelStaging() {
    this.stagingCard = null;
    this.roomSourcesByPeer.clear();
    this.roomSelectedSource = null;
    this.roomReadyByPeer.clear();
    if (this.isHost) this.broadcast({ type: 'stage-cancel' });
    this.emit();
  }

  openForEveryone(card, initialSync = null) {
    if (!card?.id) return;
    this.stagingCard = null;
    this.sharedPlayback = {
      id: card.id,
      type: card.type === 'tv' ? 'tv' : 'movie',
      season: Math.max(1, Number(card.season) || 1),
      episode: Math.max(1, Number(card.episode) || 1)
    };
    this.lastPlayerSync = initialSync || null;
    this.playbackStartedAt = Date.now();
    this.roomSummary = null;
    this.roomActivity = { reactions: [], chats: [] };
    this.emit();
    this.broadcast({ type: 'open', card, initialSync: this.lastPlayerSync });
    // WebRTC data channels can briefly be connected while a peer's first
    // packet is still being negotiated. Repeat the authoritative state so a
    // participant never remains on the room screen if that one `open` packet
    // was lost. Late joiners receive the same state through their hello flow.
    const publishPlaybackState = () => {
      if (this.destroyed || !this.sharedPlayback) return;
      this.broadcast({
        type: 'state',
        cards: this.cards,
        votes: this.votes,
        ratings: this.ratings,
        suggestions: this.suggestions,
        syncMode: this.syncMode,
        silentVoting: this.silentVoting,
        participants: Array.from(this.participants.values()),
        sharedPlayback: this.sharedPlayback,
        stagingCard: null,
        lastPlayerSync: this.lastPlayerSync,
        roomFinish: this.roomFinish,
        chatMessages: this.chatMessages
      });
    };
    window.setTimeout(publishPlaybackState, 350);
    window.setTimeout(publishPlaybackState, 1400);
    openSharedContent(card, this.roomCode, this.lastPlayerSync);
  }

  recordRoomReaction(reaction) {
    if (!reaction?.emoji) return;
    this.roomActivity.reactions = [...this.roomActivity.reactions, {
      emoji: String(reaction.emoji),
      at: Math.max(0, Number(reaction.at) || 0),
      senderId: reaction.senderId || ''
    }].slice(-240);
  }

  recordRoomChat(chat) {
    if (!chat?.text) return;
    this.roomActivity.chats = [...this.roomActivity.chats, {
      at: Math.max(0, Number(chat.at) || 0),
      senderId: chat.senderId || ''
    }].slice(-120);
  }

  destroy() {
    this.destroyed = true;
    window.removeEventListener('cinepulse:player-sync', this.onPlayerSync);
    window.removeEventListener('cinepulse:room-finish', this.onRoomFinish);
    window.removeEventListener('cinepulse:room-finish-vote', this.onRoomFinishVote);
    window.removeEventListener('cinepulse:room-finish-choice', this.onRoomFinishChoice);
    window.removeEventListener('cinepulse:room-reaction', this.onRoomReaction);
    window.removeEventListener('cinepulse:room-chat-send', this.onRoomChatSend);
    window.removeEventListener('cinepulse:room-playback-health', this.onRoomPlaybackHealth);
    window.removeEventListener('cinepulse:room-playback-progress', this.onRoomPlaybackProgress);
    window.removeEventListener('cinepulse:room-playback-checkpoint', this.onRoomPlaybackCheckpoint);
    window.removeEventListener('cinepulse:room-playback-finished', this.onRoomPlaybackFinished);
    window.removeEventListener('cinepulse:room-summary', this.onRoomSummary);
    window.removeEventListener('cinepulse:room-rhythm', this.onRoomRhythm);
    window.removeEventListener('cinepulse:room-sources-report', this.onRoomSourcesReport);
    window.removeEventListener('cinepulse:room-source-select', this.onRoomSourceSelect);
    window.removeEventListener('cinepulse:room-source-ready', this.onRoomSourceReady);
    if (this.announceTimer) window.clearInterval(this.announceTimer);
    this.announceTimer = null;
    this.peers.forEach(peer => {
      try { peer.destroy(); } catch (_) {}
    });
    this.peers.clear();
    try { this.client?.stop(); } catch (_) {}
    try { this.client?.destroy(); } catch (_) {}
    this.listeners.clear();
  }
}
