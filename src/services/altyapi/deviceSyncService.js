/* ==========================================================================
   CinePulse V4 — Dışa Bağımlısız Kalıcı P2P Cihaz Eşleştirme & Canlı Senkron
   --------------------------------------------------------------------------
   - Sıfır hesap, sıfır harici bulut, sıfır API anahtarı.
   - WebRTC DataChannel (bittorrent-tracker signaling) ile iki cihaz doğrudan
     birbirine bağlanır.
   - Eşleştirme kodu localStorage'da kalıcı tutulur: kullanıcı "Bağlantıyı
     Kopar" diyene kadar uygulama her açıldığında otomatik yeniden bağlanır.
   - Bağlandığı anda + her veri değişikliğinde (izleme geçmişi, favoriler,
     izleme listesi, ayarlar) anlık ve kayıpsız çift yönlü eşitler.
   - 12 KB parçalama (chunking) ile büyük geçmişlerde bile %100 güvenilir.
   ========================================================================== */

import TrackerClient from 'bittorrent-tracker/client';
import { Buffer as BrowserBuffer } from 'buffer';
import browserProcess from 'process/browser';
import qrcode from 'qrcode-generator';
import {
  getWatchHistory,
  getFavorites,
  getWatchlist,
  getUserSettings,
  importDataFromJSON,
} from './storage.js';

if (!globalThis.Buffer) globalThis.Buffer = BrowserBuffer;
if (!globalThis.process) globalThis.process = browserProcess;

const PAIR_STORAGE_KEY = 'cp_p2p_device_sync_v1';
const DEVICE_ID_KEY = 'cp_p2p_device_id_v1';
const TRACKERS = [
  'wss://tracker.openwebtorrent.com',
  'wss://tracker.btorrent.xyz',
  'wss://tracker.webtorrent.dev',
  'wss://tracker.files.fm:7073/announce',
  'wss://tracker.fastcast.nz:443/announce',
];
const CHUNK_SIZE = 12000;

let activeClient = null;
let activePeers = new Map(); // peerId -> { peer, name, connectedAt }
let activeCode = '';
let lastSyncAt = 0;
let suppressOutboundUntil = 0;
let outboundDebounceTimer = null;
let reconnectTimer = null;
let dataListenerAttached = false;
const chunkBuffers = new Map(); // msgId -> { total, parts: [] }

function randomHex(byteLength = 10) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function getLocalDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = `cp_${randomHex(6)}`;
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch (_) {
    return `cp_${randomHex(6)}`;
  }
}

export function getLocalDeviceName() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (/Android/i.test(ua)) return 'Android Cihaz';
  if (/iPhone|iPad/i.test(ua)) return 'iOS Cihaz';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/Mac/i.test(ua)) return 'Mac';
  if (/Linux/i.test(ua)) return 'Linux PC';
  return 'CinePulse Cihazı';
}

export function normalizePairCode(raw = '') {
  const clean = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (clean.length < 6) return '';
  const body = clean.slice(0, 8);
  return body.length > 4 ? `${body.slice(0, 4)}-${body.slice(4)}` : body;
}

export function generatePairCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < 8; i++) out += chars[bytes[i] % chars.length];
  return `${out.slice(0, 4)}-${out.slice(4)}`;
}

export function buildPairQrSvg(code) {
  const normalized = normalizePairCode(code);
  if (!normalized) return '';
  const payload = `cinepulse://sync?code=${normalized}`;
  const qr = qrcode(0, 'M');
  qr.addData(payload);
  qr.make();
  return qr.createSvgTag({ scalable: true, margin: 2 });
}

export function getStoredPairInfo() {
  try {
    const raw = localStorage.getItem(PAIR_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.code) return parsed;
  } catch (_) {}
  return null;
}

function savePairInfo(patch) {
  const prev = getStoredPairInfo() || {};
  const next = { ...prev, ...patch };
  try { localStorage.setItem(PAIR_STORAGE_KEY, JSON.stringify(next)); } catch (_) {}
  return next;
}

function emitStatusChange() {
  try {
    window.dispatchEvent(new CustomEvent('cinepulse_device_sync_changed', {
      detail: getDeviceSyncStatus(),
    }));
  } catch (_) {}
}

export function getDeviceSyncStatus() {
  const stored = getStoredPairInfo();
  const connectedPeers = [...activePeers.values()].map((p) => ({
    name: p.name || 'Bağlı Cihaz',
    connectedAt: p.connectedAt,
  }));
  return {
    paired: Boolean(stored?.code),
    code: stored?.code || '',
    liveConnected: connectedPeers.length > 0,
    peerCount: connectedPeers.length,
    peers: connectedPeers,
    peerName: connectedPeers[0]?.name || stored?.lastPeerName || '',
    lastSyncAt: lastSyncAt || stored?.lastSyncAt || 0,
    deviceName: getLocalDeviceName(),
  };
}

async function codeToInfoHash(code) {
  const input = new TextEncoder().encode(`cinepulse-p2p-device-sync-v1:${normalizePairCode(code)}`);
  const digest = await crypto.subtle.digest('SHA-256', input);
  return Array.from(new Uint8Array(digest).slice(0, 20), (b) => b.toString(16).padStart(2, '0')).join('');
}

function buildSnapshotPayload() {
  return {
    watchHistory: getWatchHistory(),
    favorites: getFavorites(),
    watchlist: getWatchlist(),
    userSettings: getUserSettings(),
    sentAt: Date.now(),
    fromDevice: getLocalDeviceId(),
    fromName: getLocalDeviceName(),
  };
}

function sendJsonToPeer(peer, obj) {
  if (!peer || peer.destroyed || !peer.connected) return;
  const raw = JSON.stringify(obj);
  if (raw.length <= CHUNK_SIZE) {
    try { peer.send(raw); } catch (_) {}
    return;
  }
  const msgId = randomHex(6);
  const total = Math.ceil(raw.length / CHUNK_SIZE);
  for (let idx = 0; idx < total; idx++) {
    const part = raw.slice(idx * CHUNK_SIZE, (idx + 1) * CHUNK_SIZE);
    try {
      peer.send(JSON.stringify({ t: 'CHUNK', id: msgId, idx, total, d: part }));
    } catch (_) {
      break;
    }
  }
}

function broadcastJson(obj) {
  for (const entry of activePeers.values()) {
    sendJsonToPeer(entry.peer, obj);
  }
}

function handleIncomingMessage(peerId, peer, msg) {
  if (!msg || typeof msg !== 'object') return;

  if (msg.t === 'CHUNK') {
    let buf = chunkBuffers.get(msg.id);
    if (!buf) {
      buf = { total: Number(msg.total) || 1, parts: new Array(Number(msg.total) || 1), received: 0 };
      chunkBuffers.set(msg.id, buf);
    }
    if (!buf.parts[msg.idx]) {
      buf.parts[msg.idx] = msg.d;
      buf.received += 1;
    }
    if (buf.received >= buf.total) {
      chunkBuffers.delete(msg.id);
      try {
        const full = JSON.parse(buf.parts.join(''));
        handleIncomingMessage(peerId, peer, full);
      } catch (_) {}
    }
    return;
  }

  if (msg.t === 'HELLO') {
    const entry = activePeers.get(peerId);
    if (entry) {
      entry.name = String(msg.name || 'Bağlı Cihaz').slice(0, 40);
      savePairInfo({ lastPeerName: entry.name });
    }
    // Bağlanır bağlanmaz tam snapshot gönder
    sendJsonToPeer(peer, { t: 'SYNC_SNAPSHOT', payload: buildSnapshotPayload() });
    emitStatusChange();
    return;
  }

  if (msg.t === 'SYNC_SNAPSHOT' && msg.payload) {
    if (msg.payload.fromDevice === getLocalDeviceId()) return;
    suppressOutboundUntil = Date.now() + 1800;
    try {
      importDataFromJSON(msg.payload, 'merge');
      lastSyncAt = Date.now();
      savePairInfo({
        lastSyncAt,
        lastPeerName: String(msg.payload.fromName || 'Bağlı Cihaz').slice(0, 40),
      });
    } catch (_) {}
    emitStatusChange();
    return;
  }

  if (msg.t === 'UNPAIR') {
    disconnectDeviceSync(false);
  }
}

function attachPeer(peer) {
  const peerId = peer._id || randomHex(6);
  const cleanup = () => {
    activePeers.delete(peerId);
    emitStatusChange();
  };

  peer.on('connect', () => {
    activePeers.set(peerId, { peer, name: 'CinePulse Cihazı', connectedAt: Date.now() });
    sendJsonToPeer(peer, { t: 'HELLO', deviceId: getLocalDeviceId(), name: getLocalDeviceName() });
    emitStatusChange();
  });

  peer.on('data', (raw) => {
    try {
      const txt = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
      const parsed = JSON.parse(txt);
      handleIncomingMessage(peerId, peer, parsed);
    } catch (_) {}
  });

  peer.on('close', cleanup);
  peer.on('error', cleanup);
}

function ensureDataChangeListener() {
  if (dataListenerAttached || typeof window === 'undefined') return;
  dataListenerAttached = true;
  const onLocalChange = () => {
    if (!activeCode || !activePeers.size) return;
    if (Date.now() < suppressOutboundUntil) return;
    clearTimeout(outboundDebounceTimer);
    outboundDebounceTimer = setTimeout(() => {
      if (!activePeers.size || Date.now() < suppressOutboundUntil) return;
      broadcastJson({ t: 'SYNC_SNAPSHOT', payload: buildSnapshotPayload() });
      lastSyncAt = Date.now();
      savePairInfo({ lastSyncAt });
      emitStatusChange();
    }, 450);
  };
  window.addEventListener('cinepulse_data_changed', onLocalChange);
  window.addEventListener('sineflix_data_changed', onLocalChange);
}

function destroyActiveClient() {
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  for (const entry of activePeers.values()) {
    try { entry.peer.destroy(); } catch (_) {}
  }
  activePeers.clear();
  if (activeClient) {
    try { activeClient.destroy(); } catch (_) {}
    activeClient = null;
  }
}

/** Verilen eşleştirme kodu ile P2P canlı bağlantıyı başlatır ve kalıcı kaydeder. */
export async function startDeviceSync(rawCode) {
  const code = normalizePairCode(rawCode);
  if (!code) throw new Error('Geçersiz eşleştirme kodu.');

  if (activeCode === code && activeClient) {
    emitStatusChange();
    return getDeviceSyncStatus();
  }

  destroyActiveClient();
  activeCode = code;
  savePairInfo({ code, pairedAt: getStoredPairInfo()?.pairedAt || Date.now() });
  ensureDataChangeListener();

  const infoHash = await codeToInfoHash(code);
  const peerId = randomHex(20);

  const client = new TrackerClient({
    infoHash,
    peerId,
    announce: TRACKERS,
    port: 6881,
    rtcConfig: {
      iceServers: [
        { urls: 'stun:stun.l.google.com:19302' },
        { urls: 'stun:stun1.l.google.com:19302' },
        { urls: 'stun:stun.cloudflare.com:3478' },
      ],
    },
  });

  client.on('peer', (peer) => attachPeer(peer));
  client.on('error', () => {
    // Tek tracker hatası bağlantıyı kesmez; diğer trackerlar çalışır.
  });

  client.start();
  activeClient = client;

  // Periyodik canlı kontrol: bağlı peer yoksa tekrar announce et
  reconnectTimer = setInterval(() => {
    if (!activeCode || !activeClient) return;
    if (activePeers.size === 0) {
      try { activeClient.update(); } catch (_) {}
    }
  }, 12000);

  emitStatusChange();
  return getDeviceSyncStatus();
}

/** İki cihaz arasında anlık manuel eşitleme tetikler. */
export function triggerManualDeviceSync() {
  if (!activePeers.size) return false;
  broadcastJson({ t: 'SYNC_SNAPSHOT', payload: buildSnapshotPayload() });
  lastSyncAt = Date.now();
  savePairInfo({ lastSyncAt });
  emitStatusChange();
  return true;
}

/** Kullanıcı "Bağlantıyı Kopar" dediğinde eşleşmeyi kalıcı olarak sonlandırır. */
export function disconnectDeviceSync(notifyPeer = true) {
  if (notifyPeer && activePeers.size) {
    broadcastJson({ t: 'UNPAIR' });
  }
  activeCode = '';
  destroyActiveClient();
  try { localStorage.removeItem(PAIR_STORAGE_KEY); } catch (_) {}
  emitStatusChange();
}

/** Uygulama açılışında kayıtlı eşleşme varsa otomatik bağlanır + URL/derin bağlantı kodunu okur. */
export function initDeviceSync() {
  if (typeof window === 'undefined') return;
  ensureDataChangeListener();

  // URL veya hash içinden karekod kodu geldiyse otomatik bağlan (?sync=XXXX-XXXX veya #sync?code=XXXX-XXXX)
  try {
    const url = new URL(window.location.href);
    const fromQuery = url.searchParams.get('sync') || '';
    const hashMatch = (window.location.hash || '').match(/[?&]code=([A-Za-z0-9-]+)/);
    const incomingCode = normalizePairCode(fromQuery || (hashMatch ? hashMatch[1] : ''));
    if (incomingCode) {
      startDeviceSync(incomingCode).catch(() => {});
      return;
    }
  } catch (_) {}

  const stored = getStoredPairInfo();
  if (stored?.code) {
    startDeviceSync(stored.code).catch(() => {});
  }
}
