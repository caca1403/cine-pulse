import { getAnonymousSourceLabel, getSourceFamily, SOURCE_FAMILIES } from '../../services/kaynak/sourceLabels.js';
import { tmdbBilgiTohumla } from '../../providers/ortakCekirdek.js';
import { nativeOynaticiVar, nativeOynat, nativeKapat, nativeModAc, nativeKonumSaniye, nativeSureSaniye, nativeOynuyorMu, nativeSarmala, nativeAtla, nativeDevam, nativeDuraklat, nativeDurumDegistir, nativeHiz, nativeSes, nativeBackdrop, nativeKaynakDurumuGonder, nativeDurum, nativeIzler, nativeIzSec, nativeOran, nativeDondur, androidDogrulamaKopru } from '../../services/platform/nativePlayer.js';
import { motorVar as torrentMotorVar, motorBaslat as torrentMotorBaslat, motorDurdur as torrentMotorDurdur } from '../../services/platform/torrentYerel.js';
import { extractInfoHash, buildPlayUrl, pollTorrentStatus, isP2pAvailable } from '../../services/dogrudan/p2pService.js';
import { nativeAltyazilariHazirla } from '../../services/icerik/altyaziServisi.js';
import { hibritTrDublajBagla } from '../../services/dogrudan/multiDubEndgame.js';
import { yayinSesBilgisi, sesEtiketi, dilAlgila } from '../../services/icerik/sesIzleyici.js';
import { kaliteUyar, kaliteFiltrele, normalizeKaliteTercihi } from '../../services/icerik/kaliteFiltre.js';
import { createPlayerScope, renderPlayerIcons } from './playerLifecycle.js';
import { createNativeStageController } from './playerNativeStage.js';
import { createPlayerInfoRenderer } from './playerInfoSections.js';
import { createOfflineDownloadController } from './playerOfflineDownload.js';
import { createRoomSyncController } from './playerRoomSync.js';
import { baslikLogosu, isimleBaslikLogosu } from '../../services/icerik/fanartService.js';
/* ==========================================================================
   CinePulse Studio - Ultra-Luxury Cinematic Video Player Modal Component
   Exceeds Netflix, Amazon Prime & Apple TV+ Standards.
   Features:
   - Ambient Glow Aura Backdrop & Glassmorphism Floating Top Bar
   - Sliding Dubbed (🎙️) / Subtitled (💬) Segmented Switcher
   - Live VIP Server Selector Chips with Ping Dots & Glow Highlights
   - Netflix-Style In-Player Season & Episode Selector Drawer
   - Seamless In-Place Episode Switching with 0ms Reload
   - Desktop Pro Keyboard Shortcuts (F, N, P, E, M, Space, Arrows, Esc)
   - Mobile-First 100dvh Edge-to-Edge Responsive Touch Ergonomics
   - Real Browser Fullscreen & Theater Cinema Mode
   - Watched & Halfway Progress Bookmarking with Auto-Sync
   ========================================================================== */

import { getStreamingServers, getStreamingServersProgressive, sesTipiBul, sesTipiEtiketi } from '../../services/kaynak/providerAggregator.js';
import { icerikOnIsit } from '../../services/kaynak/canliEklentiMotoru.js';
if (typeof window !== 'undefined') {
  import('../../styles/player-cinema.css').catch(() => {});
}
import { kaynakCoz } from '../../providers/vekil.js';

/* ── Eklenti/sağlayıcı katmanı söküldü ──────────────────────────────────────
   Kaynak keşfi yalnız kısa dizi sağlayıcılarına indi (providerAggregator).
   Kaldırılan öğrenme/sıralama/cözümleme yardımcıları burada etkisiz
   karşılıklarıyla durur: arayüz kodu değişmez, hiçbir kaynak cezalandırılmaz,
   sıralama geldiği sıra ile kalır, "çalışıyor" kaydı tutulmaz. */
const fetchPulsarCatalogRows = async () => [];
const fetchDizisolEpisodeSources = async ({ tmdbId, season, episode, isDub = true, seriesTitle = '', originalTitle = '' } = {}) => {
  if (!tmdbId || !Number.isFinite(Number(season)) || !Number.isFinite(Number(episode))) return [];
  try {
    const res = await getStreamingServers({
      type: 'tv',
      tmdbId: String(tmdbId).replace(/^tmdb:/i, ''),
      title: seriesTitle || originalTitle || '',
      originalTitle: originalTitle || seriesTitle || '',
      season: Number(season),
      episode: Number(episode),
    });
    const primary = isDub ? (res?.dubbed || []) : (res?.subtitled || []);
    const fallback = isDub ? (res?.subtitled || []) : (res?.dubbed || []);
    return primary.length ? primary : fallback;
  } catch (_) {
    return [];
  }
};
const resolveDirectStream = async (s) => s;
const rankSourcesForDevice = (list) => (Array.isArray(list) ? list.slice() : []);
/* TR DUBLAJ ZEKÂSI — oynatma geri bildirimi (kendini onarma).
   ÖLÇÜM (2026-11-14): bu iki kanca boş stub'dı; "hangi kaynak gerçekten
   oynadı" bilgisi hiçbir yere yazılmıyordu. Artık oynatma sonucu kalıcı
   TR dublaj siciline işlenir: başarılı kaynak yükselir, hata alan kaynak
   düşer (silinmez — geçici ağ hatası olabilir). Modül yüklenemezse sessiz
   geçilir; oynatma akışı hiçbir koşulda etkilenmez. */
const dublajIcerikAnahtari = (tip, kimlik, sezon, bolum) => {
  const t = String(tip || 'movie');
  const s = sezon == null ? '' : sezon;
  const b = bolum == null ? '' : bolum;
  return `${t}|${kimlik ?? ''}|${s}|${b}`;
};
const rememberWorkingSource = ({ contentKey, category, source } = {}) => {
  try {
    if (!source) return;
    import('../../services/kaynak/dublajZekasi.js')
      .then(({ oynatmaGeriBildir }) => {
        // contentKey "<tür>:<kimlik>:s<sezon>:e<bölüm>" biçiminde gelir.
        const m = String(contentKey || '').match(/^([^:]+):([^:]+):s([^:]*):e([^:]*)$/);
        const icerik = m
          ? dublajIcerikAnahtari(m[1], m[2], m[3], m[4])
          : dublajIcerikAnahtari(String(contentKey || '').split(':')[0], String(contentKey || '').split(':')[1]);
        oynatmaGeriBildir({ basarili: true, icerik, kaynak: source });
      })
      .catch(() => { });
  } catch (_) { /* dublaj zekâsı isteğe bağlı */ }
};
const rememberFailedSource = ({ contentKey, category, source } = {}) => {
  try {
    if (!source) return;
    import('../../services/kaynak/dublajZekasi.js')
      .then(({ oynatmaGeriBildir }) => {
        const m = String(contentKey || '').match(/^([^:]+):([^:]+):s([^:]*):e([^:]*)$/);
        const icerik = m
          ? dublajIcerikAnahtari(m[1], m[2], m[3], m[4])
          : dublajIcerikAnahtari(String(contentKey || '').split(':')[0], String(contentKey || '').split(':')[1]);
        oynatmaGeriBildir({ basarili: false, icerik, kaynak: source });
      })
      .catch(() => { });
  } catch (_) { /* dublaj zekâsı isteğe bağlı */ }
};
const sourceReliabilityMatchesDescriptor = () => false;
const zekaGuven = () => 0;
import {
  saveWatchProgress,
  getMediaProgress,
  formatSecondsToTime,
  isMediaWatched,
  toggleEpisodeWatched,
  markSeasonEpisodesWatched,
  isSeasonFullyWatched,
  markEpisodeWatched,
  markMediaWatched,
  registerAnimeId,
  unregisterAnimeId,
  isRegisteredAnimeId,
  isAnimeRecord,
  getUserSettings,
  saveUserSettings,
  pickDefaultSubIndex,
  normalizeBufferMb,
  normalizePreferredCategory,
  resumeEnabled
} from '../../services/altyapi/storage.js';
import { evaluateNextEpisode } from '../../services/icerik/nextEpisodePolicy.js';
import { getFlowPilotTercih, setFlowPilotTercih, getCodecTercih, setCodecTercih, getSesTercih, setSesTercih } from '../../services/altyapi/storage.js';
import { akışOtopilotu, aileKodu, nedenMetni } from '../../services/altyapi/flowPilot.js';
import { showToast } from '../ui/Toast.js';
import { returnToDecisionRoomModal } from '../modals/DecisionRoomModal.js';
import * as anilistService from '../../services/icerik/anilistService.js';
import { hariciOynaticiModuAcik, hariciOynaticidaAc } from '../../services/oynatici/hariciOynatici.js';
import { jenerikDurumKur } from '../../services/oynatici/jenerikAtla.js';
import { eklentilerdeAra } from '../../services/dogrudan/eklentiServisi.js';
import { satiriDinle } from '../../services/dogrudan/dublajKestirme.js';
// ORTAK ÖNBELLEK (kullanıcı 2026-10-29): tohumlama kodu 8400'de bu yardımı
// çağırıyordu ama import hiç yoktu — ReferenceError catch(_) içinde sessizce
// ölüyor, oynatıcı tohumlaması HİÇ koşmuyordu. Import eklendi; sessiz ölüm
// olmasın diye tohum bloğu artık konsol uyarısı bırakıyor.
import { anahtarOlustur, satirKimligi, onbellekten } from '../../services/kaynak/kaynakOnbellek.js';
import Hls from 'hls.js';
import {
  startOfflineDownload,
  getDownloadedPlaybackUrl,
  releaseDownloadedPlaybackUrls,
  getDownloadedMediaList,
  formatBytes
} from '../../services/kabuk/offlineManager.js';
import { apiUrl, mediaPlaybackProxyUrl } from '../../services/altyapi/apiOrigin.js';
import { frameUrlFor, sandboxFor, isPageEmbed, desktopFrameUrl } from '../../services/oynatici/playerFrame.js';
import { genelAkisCoz } from '../../providers/genelCozucu.js';
import { isNativeAndroidApp, isAppPlatform, isDesktopApp } from '../../services/platform/platformBridge.js';
import '../../styles/player-polish.css';
import '../../styles/player-shine.css';
import '../../styles/player-cinema.css';

const TMDB_API_KEY = '4e44d9029b1270a757cddc766a1bcb63';

/* ── Haptik yardımcı (G1 cpDokun) — main.js'te yoksa lokal kopya ───────────── */
function cpDokun(tip = 'light') {
  try {
    const ms = tip === 'heavy' ? 16 : tip === 'medium' ? 12 : 8;
    navigator.vibrate?.(ms);
  } catch (_) { /* destek yoksa sessiz */ }
}

let activeModalClose = null;
/* Bölüm geçişinde openPlayerModal önce eski modalı kapatır (nativeKapat
   ASİKRON); NativePlayerView.release()'in dispatch ettiği 'cp-native-kapat'
   yeni instance'ın dinleyicisine ulaşıp YENİ modalı 15ms içinde kapatıyordu
   (ölçüldü 2026-10-31: "sonraki bölüme geçiş olmuyor"). Yeniden-açılış
   penceresinde bu olay yok sayılır; gerçek kullanıcı kapanışı (geri tuşu/✕)
   pencere kapandıktan sonra gelir ve etkilenmez. */
let nativeKapatYoksayTa = 0;
let activeProgressInterval = null;
let originalWindowOpen = null;
let activeHlsInstance = null;
let activeAudioHlsInstance = null;

/* ── SAF KLAVYE EŞLEME (modül düzeyi, bağımlılıksız) ─────────────────────
   Bölüm navigasyonu kısayollarının tek doğruluk kaynağı. Modül grafiği CSS
   öykünmeleri (player-polish/shine.css) içerdiği için test bunu import
   EDEMEZ; kaynak kesiminden izole edip doğrular
   (tests/oynatici-bolum-nav.test.mjs). Kesim pazarlığı: bu GöVDEDE
   yorum/string içinde köşeli parantez karakteri kullanma.
   hedef: girisOgesiIcinde, isSeries, isOfflinePlayback
   DÖNÜŞ: bolum-sonraki | bolum-onceki | bolum-listesi |
          tam-ekran-degistir | sesi-degistir | ileri-sar | geri-sar | null */
export function kisaYolEylemi(tus, hedef) {
  const tusStr = typeof tus === 'string' ? tus : String(tus ?? '');
  if (tusStr === '') return null;
  const secenekler = hedef && typeof hedef === 'object' ? hedef : {};
  if (secenekler.girisOgesiIcinde === true) return null;
  const diziMi = secenekler.isSeries === true;
  const cevrimdisi = secenekler.isOfflinePlayback === true;
  if (tusStr === 'n' || tusStr === 'N') {
    return diziMi && !cevrimdisi ? 'bolum-sonraki' : null;
  }
  if (tusStr === 'p' || tusStr === 'P') {
    return diziMi && !cevrimdisi ? 'bolum-onceki' : null;
  }
  if (tusStr === 's' || tusStr === 'S') {
    return diziMi && !cevrimdisi ? 'bolum-listesi' : null;
  }
  if (tusStr === 'f' || tusStr === 'F') return 'tam-ekran-degistir';
  if (tusStr === 'm' || tusStr === 'M') return 'sesi-degistir';
  if (tusStr === 'ArrowRight') return 'ileri-sar';
  if (tusStr === 'ArrowLeft') return 'geri-sar';
  return null;
}

/* ==========================================================================
    Bölümler seçicisinin saf planlayıcısı (acBolumSecici overlay'i besler).
    Sezon sayısı bilinmiyorsa en az mevcut sezona kadar çip üretir; bölüm
    sayısı bilinmiyorsa 24 varsayar (TMDB suskunsa kullanıcı yine seçebilsin).
    Aynı kesim pazarlığı: GÖVDEDE yorum/string içinde köşeli parantez yok
    (tests/oynatici-bolum-nav.test.mjs küme sayımıyla izole çalıştırır).
    DÖNÜŞ: sezonlar, aktifSezon, aktifBolum, bolumler, sezonEtiketleri      */
export function bolumSeciciPlan(girdi) {
  const g = girdi && typeof girdi === 'object' ? girdi : {};
  const mevcutSezon = Math.max(1, Number(g.mevcutSezon) || 1);
  const sezonSayisi = Math.max(mevcutSezon, Number(g.sezonSayisi) || 0);
  const sezonlar = [];
  for (let s = 1; s <= sezonSayisi; s++) sezonlar.push(s);
  const sayilar = g.sezonBolumSayilari && typeof g.sezonBolumSayilari === 'object' ? g.sezonBolumSayilari : {};
  const bilinen = Number(sayilar[mevcutSezon]) || 0;
  const bolumSayisi = bilinen > 0 ? bilinen : 24;
  const bolumler = [];
  for (let b = 1; b <= bolumSayisi; b++) bolumler.push(b);
  return {
    sezonlar,
    aktifSezon: mevcutSezon,
    aktifBolum: Math.max(1, Number(g.mevcutBolum) || 1),
    bolumler,
    sezonEtiketleri: g.sezonEtiketleri && typeof g.sezonEtiketleri === 'object' ? g.sezonEtiketleri : {}
  };
}

export async function openPlayerModal({
  type = 'movie',
  isAnime = false,
  isSeries: initialIsSeries = null,
  tmdbId,
  imdbId = '',
  title = '',
  seriesTitle = '',
  originalTitle = '',
  year = '',
  season = 1,
  episode = 1,
  posterPath = '',
  backdropPath = '',
  playerVariant = '',
  seriesOverview = '',
  episodeArtworkPath = '',
  shortDramaEpisodes = [],
  offlinePlaybackUrl = '',
  offlineMediaKind = 'file',
  directPlaybackUrl = '',
  directMediaKind = 'file',
  directMediaLabel = '',
  currentTime = 0,
  duration = 0,
  seasonsList = [],
  maxEpisodes = 0,
  roomSync = null,
  // Detay sayfası hazır havuzu: verilirse tarama YAPILMAZ (regresyon yok —
  // verilmediğinde aşağıdaki akış aynen bugünkü gibi çalışır).
  hazirKaynaklar = null,
  secilenKaynak = null,
  // "İzlemeye devam et" / bölüm geçişi sürekliliği: kullanıcının bu yapıt
  // için EN SON oynattığı sağlayıcı ailesi. Verilmezse izleme kaydındaki
  // preferredSource alanından okunur (aşağıda) — çağıranların çoğu bu yüzden
  // ek parametre geçmek zorunda değildir.
  preferredSource = null
}, taramaKarti = null) {
  // Madde 1 sözleşmesi (kullanıcı 2026-10-28): openPlayer.js 2. opsiyonel
  // argümanı aynen iletir — {baslik, posterUrl, altBaslik, kaynakSayisi} | null.
  // null'sa hiçbir davranış değişmez; verilirse native perdenin üstüne TEK
  // DOM kartı çizilir (HomeView/oda/detail çağrı yolları eskisi gibi).
  const modalContainer = document.getElementById('player-modal');
  if (!modalContainer) return;
  // KULLANICI KURALI (2026-10-25): WebView yalnız uygulama KABUĞUDUR, oynatıcı
  // DEĞİLDİR. Android'de <video> kalıcı görünmez — kod ne yaparsa yapsın o
  // siyah 00:00 kutusu ekrana gelmez; tüm oynatma ExoPlayer'da. Bu sınıf bir
  // daha KALDIRILMAZ (native hata/temizlikte bile kalır).
  if (nativeOynaticiVar()) document.documentElement.classList.add('cp-android-exoplayer');
  let offlineSavedItem = null;
  // Madde 2 (2026-10-28) ARTIK ÖLÜ (kullanıcı 2026-11-14): KAYNAKLAR sekmesi
  // kaldırıldı, hiçbir çağıran hazır havuz geçirmiyor. Değişmez false →
  // megamenu (Yayınlar/Kalite/Dil) HER zaman çizilir; kaynak/dil yönetimi
  // yalnız oynatıcı içindedir. Eski dal geri gelmemeli.
  const hazirHavuzMu = false;
  void hazirKaynaklar;

  /* ── Tarama kartı (madde 1, kullanıcı 2026-10-28) ─────────────────────────
     Verildiğinde native perdenin üstüne TEK seferlik DOM kartı çizilir:
     poster + başlık (tek satır ellipsize) + alt başlık + kaynak sayacı.
     KURAL: kart yeniden render EDİLMEZ; sayaç satırı yalnız textContent ile
     güncellenir — poster asla titremez. Kalkış: cp:native-hazir (ilk kare),
     cp-native-hata veya 12 sn üst sınırı; dinleyici disposePlayback'de silinir. */
  let taramaKartiCizildi = false;
  let taramaSayacDinleyici = null;
  let nativeHazirOlayiGonderildi = false;
  // Madde 3c dinleyicisinin bağlama fonksiyonu — tanımlama aşağıdadır,
  // updatePlayerContainer TDZ'siz erişsin diye burada declare edildi.
  let cpIndirIstekDinle = null;
  const taramaKartiKaldir = () => {
    if (taramaSayacDinleyici) {
      window.removeEventListener('cp:kaynak-sayac', taramaSayacDinleyici);
      taramaSayacDinleyici = null;
    }
    document.getElementById('tarama-karti')?.remove();
  };
  // İlk kare: DetailView'ın 500 ms'lik .native-hazir yoklaması bu sınıfı
  // arar; ayrıca window'a CP:NATIVE-HAZIR ek olayı dispatch edilir (mevcut
  // polling'i bozmaz, ileride kullanılır) ve kart kalkar.
  const nativeHazirIlkKare = () => {
    if (nativeHazirOlayiGonderildi) return;
    nativeHazirOlayiGonderildi = true;
    try { window.dispatchEvent(new CustomEvent('cp:native-hazir')); } catch (_) { }
    taramaKartiKaldir();
  };
  const taramaKartiCiz = (kart) => {
    if (taramaKartiCizildi || !kart) return;
    const kok = modalContainer.querySelector('.player-stage-wrapper');
    if (!kok) return;
    taramaKartiCizildi = true;
    const esc = (v) => String(v ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    const el = document.createElement('div');
    el.className = 'tarama-karti';
    el.id = 'tarama-karti';
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = `
      ${kart.posterUrl ? `<img src="${esc(kart.posterUrl)}" alt="" />` : ''}
      <div class="tarama-karti-bilgi">
        <div class="tarama-karti-baslik">${esc(kart.baslik || '')}</div>
        ${kart.altBaslik ? `<div class="tarama-karti-altbaslik">${esc(kart.altBaslik)}</div>` : ''}
        <div class="tarama-karti-sayac">${Number.isFinite(Number(kart.kaynakSayisi)) ? `${Math.max(0, Math.round(Number(kart.kaynakSayisi)))} kaynak bulundu` : 'Kaynaklar hazırlanıyor…'}</div>
      </div>`;
    kok.appendChild(el);
    const sayac = el.querySelector('.tarama-karti-sayac');
    // Sayaç SADECE textContent güncellenir — innerHTML yeniden render yok.
    taramaSayacDinleyici = (e) => {
      const adet = Number(e?.detail?.adet);
      if (!document.body.contains(el) || !sayac || !Number.isFinite(adet)) return;
      sayac.textContent = `${Math.max(0, Math.round(adet))} kaynak bulundu`;
    };
    window.addEventListener('cp:kaynak-sayac', taramaSayacDinleyici);
    // disposePlayback → playbackScope.dispose() dinleyiciyi ve kartı kaldırır.
    try { playbackScope?.add?.(taramaKartiKaldir); } catch (_) { }
    const hataDinleyici = () => taramaKartiKaldir();
    window.addEventListener('cp-native-hata', hataDinleyici, { once: true });
    try { playbackScope?.add?.(() => window.removeEventListener('cp-native-hata', hataDinleyici)); } catch (_) { }
    // 12 sn zorunlu kalkış koruması (DetailView sayaç üst sınırıyla aynı).
    setTimeout(taramaKartiKaldir, 12000);
  };

  // Make offline playback the default for a saved episode regardless of which
  // screen launched it. Some entry points still call openPlayerModal directly.
  if (isNativeAndroidApp() && !offlinePlaybackUrl && tmdbId && season !== null && episode !== null && season !== undefined && episode !== undefined) {
    try {
      offlineSavedItem = (await getDownloadedMediaList()).find(item =>
        String(item.tmdbId) === String(tmdbId) && Number(item.season) === Number(season) && Number(item.episode) === Number(episode)
      );
    } catch (error) {
      console.warn('[PlayerModal] Downloaded episode lookup failed; continuing online.', error);
    }
  }

  modalContainer.classList.toggle('player-variant-short-drama', playerVariant === 'short-drama');

  nativeKapatYoksayTa = Date.now() + 1500;
  activeModalClose?.({ yonlendirme: false });

  // Closing a previous player releases all cached blob URLs. Create the new
  // playback URL only after that cleanup so the downloaded source stays alive.
  if (offlineSavedItem || offlinePlaybackUrl) {
    let localUrl = offlinePlaybackUrl;
    if (!localUrl || offlineSavedItem) {
      releaseDownloadedPlaybackUrls();
      localUrl = await getDownloadedPlaybackUrl(tmdbId, season, episode);
    }
    if (!localUrl) {
      showToast('İndirilen video bulunamadı. İndirilenler listesini yenileyin.', 'error');
      return;
    }
    offlinePlaybackUrl = localUrl;
    if (offlineSavedItem) {
      const seriesName = String(offlineSavedItem.seriesTitle || seriesTitle || title || offlineSavedItem.title || '')
        .replace(/\s*[·-]\s*\d+\.\s*Sezon\s+\d+\.\s*Bölüm.*$/i, '')
        .trim();
      offlineMediaKind = offlineSavedItem.mediaKind || 'file';
      initialIsSeries = true;
      type = offlineSavedItem.type === 'anime' ? 'anime' : 'tv';
      isAnime = offlineSavedItem.type === 'anime' || isAnime;
      title = seriesName;
      seriesTitle = seriesName;
      originalTitle = originalTitle || seriesName;
      posterPath = posterPath || offlineSavedItem.poster || '';
      backdropPath = backdropPath || offlineSavedItem.backdrop || '';
      currentTime = 0;
      duration = 0;
      roomSync = null;
    }
  }
  // Doğrudan satır (masaüstü P2P ve benzeri yerel akışlar): URL çağıran tarafın.
  // İndirme aramasından GEÇMEZ — keşif de yapılmaz, tek sunucu bu URL'dir.
  if (directPlaybackUrl && !offlinePlaybackUrl) {
    offlinePlaybackUrl = directPlaybackUrl;
    offlineMediaKind = directMediaKind || 'file';
    roomSync = null;
    currentTime = 0;
    duration = 0;
  }
  const isOfflinePlayback = Boolean(offlinePlaybackUrl);
  const isNativeOfflinePlayback = isOfflinePlayback && isNativeAndroidApp();
  modalContainer.classList.toggle('player-offline-playback', isNativeOfflinePlayback);
  let closed = false;
  let discoveryGeneration = 0;
  let discoveryAbortController = null;
  let playbackGeneration = 0;
  let playbackScope = createPlayerScope();
  const subtitleObjectUrls = new Set();
  const modalScope = createPlayerScope();
  const { setTimeout, clearTimeout, setInterval, clearInterval } = modalScope;
  /* ── Vizyona-tarzı Logo İlerlemeli Yükleme Perdesi (Masaüstü/Web) ──────────
     Saf siyah zemin, sol üst başlık + Sx By / Film, ortada aşağıdan yukarıya
     dolan saydam TMDB logosu (clip-path: inset), altında canlı 1..15 sn sayaç
     + kaynak rumuzu + ESC / tıkla kaynak atlama. Android native modda aynı
     sözleşme NativePlayerView.java'da çizilir. */
  let resolvedLogoUrl = '';
  let vSplashActive = false;
  let vSplashStartedAt = 0;
  let vSplashTimerId = null;
  let vSplashRafId = null;
  let vSplashFadeTimerId = null;
  let vSplashTimedOutRun = -1;
  let vSplashSourceRef = null;
  const VSPLASH_TIMEOUT_MS = 15000;
  const escapeSplashHtml = (v) => String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const stopVizyonaSplashTimers = () => {
    if (vSplashTimerId) { globalThis.clearInterval(vSplashTimerId); vSplashTimerId = null; }
    if (vSplashRafId) { try { cancelAnimationFrame(vSplashRafId); } catch (_) { } vSplashRafId = null; }
    if (vSplashFadeTimerId) { globalThis.clearTimeout(vSplashFadeTimerId); vSplashFadeTimerId = null; }
  };
  const countUntriedAlternativeSources = (currentSrv = activeServers[currentServerIndex]) => {
    try {
      const seen = new Set();
      const lists = [
        Array.isArray(activeServers) ? activeServers : [],
        Array.isArray(categorizedServers?.dubbed) ? categorizedServers.dubbed : [],
        Array.isArray(categorizedServers?.subtitled) ? categorizedServers.subtitled : []
      ];
      for (const list of lists) {
        for (const s of list) {
          if (!s || s === currentSrv || s.failed || s.autoPlayable === false) continue;
          seen.add(s);
        }
      }
      return seen.size;
    } catch (_) {
      return 0;
    }
  };
  const hasAlternativeUntriedSource = (currentSrv = activeServers[currentServerIndex]) => (
    !isOfflinePlayback && countUntriedAlternativeSources(currentSrv) > 0
  );
  const buildVizyonaSplashStatusText = (srv, elapsedSec) => {
    const sec = Math.max(1, Math.min(15, elapsedSec));
    if (!srv) {
      const dubN = Array.isArray(categorizedServers?.dubbed) ? categorizedServers.dubbed.length : 0;
      const subN = Array.isArray(categorizedServers?.subtitled) ? categorizedServers.subtitled.length : 0;
      const found = dubN + subN;
      return found > 0 ? `Kaynaklar taranıyor · ${found} kaynak bulundu` : 'Kaynaklar taranıyor…';
    }
    const alias = getSourceLabel(srv) || 'Yayın';
    const canSkip = hasAlternativeUntriedSource(srv);
    const skipHint = nativeOynaticiVar() ? 'Geri tuşu' : 'ESC';
    return canSkip
      ? `"${alias}" açılıyor · ${sec}/15 sn · ${skipHint} başka kaynağa geçer`
      : `"${alias}" açılıyor · ${sec}/15 sn`;
  };
  const applyVizyonaSplashFill = (el, progress01) => {
    if (!el) return;
    const clamped = Math.max(0, Math.min(1, progress01));
    const topInset = ((1 - clamped) * 100).toFixed(2);
    el.style.clipPath = `inset(${topInset}% 0 0 0)`;
    el.style.webkitClipPath = `inset(${topInset}% 0 0 0)`;
  };
  const getCurrentVizyonaProgress = () => {
    if (!vSplashStartedAt) return 0;
    return Math.max(0, Math.min(1, (Date.now() - vSplashStartedAt) / VSPLASH_TIMEOUT_MS));
  };
  const renderVizyonaSplashLogoInner = (logoUrl) => {
    const safeTitle = escapeSplashHtml(cleanSeriesName);
    // CSS animasyonu JS zamanlayıcısından bağımsız çalışır (APK WebView'da rAF kısılsa bile dolar);
    // negatif gecikme logo sonradan değişse de dolguyu kaldığı yerden sürdürür.
    const delayMs = Math.round(getCurrentVizyonaProgress() * VSPLASH_TIMEOUT_MS);
    const animStyle = `clip-path: inset(100% 0 0 0); animation-delay: -${delayMs}ms;`;
    if (logoUrl && /^https?:\/\//i.test(logoUrl)) {
      const safeUrl = escapeSplashHtml(logoUrl);
      return `
        <img class="cp-vsplash-logo-img cp-vsplash-logo-dim" src="${safeUrl}" alt="" draggable="false" />
        <img class="cp-vsplash-logo-img cp-vsplash-logo-fill" id="cp-vsplash-logo-fill" src="${safeUrl}" alt="${safeTitle}" draggable="false" style="${animStyle}" />`;
    }
    return `
      <span class="cp-vsplash-title-fallback cp-vsplash-logo-dim" aria-hidden="true">${safeTitle}</span>
      <span class="cp-vsplash-title-fallback cp-vsplash-logo-fill" id="cp-vsplash-logo-fill" style="${animStyle}">${safeTitle}</span>`;
  };
  const bindVizyonaLogoFallback = (wrap) => {
    if (!wrap) return;
    const imgs = wrap.querySelectorAll('img.cp-vsplash-logo-img');
    imgs.forEach((img) => {
      img.addEventListener('error', () => {
        if (!wrap.isConnected) return;
        const pct = getCurrentVizyonaProgress();
        wrap.classList.remove('has-logo');
        wrap.classList.add('is-text-fallback');
        wrap.innerHTML = renderVizyonaSplashLogoInner('');
        applyVizyonaSplashFill(wrap.querySelector('#cp-vsplash-logo-fill'), pct);
      }, { once: true });
    });
  };
  const updateVizyonaSplashLogo = (logoUrl) => {
    if (!logoUrl || !/^https?:\/\//i.test(logoUrl)) return;
    const wrap = modalContainer.querySelector('#cp-vsplash-logo-wrap');
    if (!wrap || !wrap.isConnected) return;
    if (wrap.dataset.logoUrl === logoUrl) return;
    const pct = getCurrentVizyonaProgress();
    wrap.dataset.logoUrl = logoUrl;
    wrap.classList.add('has-logo');
    wrap.classList.remove('is-text-fallback');
    wrap.innerHTML = renderVizyonaSplashLogoInner(logoUrl);
    applyVizyonaSplashFill(wrap.querySelector('#cp-vsplash-logo-fill'), pct);
    bindVizyonaLogoFallback(wrap);
  };
  const renderVizyonaSplashHTML = (srv = null) => {
    const safeTitle = escapeSplashHtml(cleanSeriesName);
    const epBadge = isSeries ? `S${currentSeason} B${currentEpisode}` : 'Film';
    const hasLogo = Boolean(resolvedLogoUrl && /^https?:\/\//i.test(resolvedLogoUrl));
    const canSkip = Boolean(srv && hasAlternativeUntriedSource(srv));
    const statusText = buildVizyonaSplashStatusText(srv, 1);
    return `
      <div class="cp-vsplash" id="cp-vsplash" role="status" aria-live="polite">
        <div class="cp-vsplash-top">
          <div class="cp-vsplash-title">${safeTitle}</div>
          <div class="cp-vsplash-ep">${escapeSplashHtml(epBadge)}</div>
        </div>
        <div class="cp-vsplash-center">
          <div class="cp-vsplash-logo-wrap${hasLogo ? ' has-logo' : ' is-text-fallback'}" id="cp-vsplash-logo-wrap"${hasLogo ? ` data-logo-url="${escapeSplashHtml(resolvedLogoUrl)}"` : ''}>
            ${renderVizyonaSplashLogoInner(hasLogo ? resolvedLogoUrl : '')}
          </div>
          <div class="cp-vsplash-status" id="cp-vsplash-status">${escapeSplashHtml(statusText)}</div>
          <button type="button" class="cp-vsplash-skip-btn${canSkip ? '' : ' hidden'}" id="cp-vsplash-skip-btn">Başka kaynağa geç</button>
        </div>
      </div>
    `;
  };
  const dismissVizyonaSplash = (immediate = false) => {
    vSplashActive = false;
    vSplashSourceRef = null;
    stopVizyonaSplashTimers();
    const el = modalContainer.querySelector('#cp-vsplash');
    if (!el) return;
    if (immediate) {
      try { el.remove(); } catch (_) { }
      return;
    }
    el.classList.add('is-hiding');
    vSplashFadeTimerId = globalThis.setTimeout(() => {
      try { el.remove(); } catch (_) { }
      vSplashFadeTimerId = null;
    }, 280);
  };
  const refreshVizyonaSplashStatus = () => {
    if (!vSplashActive) return;
    const el = modalContainer.querySelector('#cp-vsplash');
    if (!el) return;
    const elapsedMs = Math.max(0, Date.now() - vSplashStartedAt);
    const elapsedSec = Math.max(1, Math.min(15, Math.floor(elapsedMs / 1000) + 1));
    const srv = vSplashSourceRef || activeServers[currentServerIndex] || null;
    const statusEl = el.querySelector('#cp-vsplash-status');
    if (statusEl) statusEl.textContent = buildVizyonaSplashStatusText(srv, elapsedSec);
    const skipBtn = el.querySelector('#cp-vsplash-skip-btn');
    if (skipBtn) skipBtn.classList.toggle('hidden', !(srv && hasAlternativeUntriedSource(srv)));
  };
  const skipCurrentSource = (reason = 'atlandı') => {
    if (closed || isOfflinePlayback) return false;
    if (roomSync && !isRoomModerator()) {
      showToast('Moderatör alternatif yayına geçiyor…', 'info');
      return false;
    }
    const currentSrv = activeServers[currentServerIndex] || null;
    if (!hasAlternativeUntriedSource(currentSrv)) return false;

    const currentLabel = currentSrv ? getSourceLabel(currentSrv) : 'Kaynak';
    try {
      const konak = nativeOynatma.aktif ? oynatmaKonum() : Number(videoElemani()?.currentTime);
      if (Number.isFinite(konak) && konak > 5) {
        initialTime = konak;
        simulatedCurrentTime = konak;
      }
    } catch (_) { }

    if (currentSrv) {
      currentSrv.failed = true;
      currentSrv.failReason = reason;
      rememberFailedSource({ contentKey: getSourceContentKey(), category: currentCategory, source: currentSrv });
    }

    if (nativeOynatma.aktif) {
      nativeOynatma.aktif = false;
      nativeBekcisiniDurdur();
    }

    // 1) Önce aktif listedeki denenmemiş sonraki kaynak (doğrudan oynarken torrent'i atla).
    const isCurrentDirect = Boolean(currentSrv && !currentSrv.isTorrent && (currentSrv.isDirectVideo || currentSrv.isHls || currentSrv.isMkv));
    let nextIndex = -1;
    for (let offset = 1; offset < activeServers.length; offset++) {
      const idx = (currentServerIndex + offset) % activeServers.length;
      const s = activeServers[idx];
      if (!s || s === currentSrv || s.failed || s.autoPlayable === false) continue;
      if (isCurrentDirect) {
        const isTor = s.isTorrent || s.id?.includes('torrent') || s.streamUrl?.startsWith('magnet:') || s.streamUrl?.includes('/torrent/');
        if (isTor) continue;
      }
      nextIndex = idx;
      break;
    }
    if (nextIndex === -1) {
      for (let offset = 1; offset < activeServers.length; offset++) {
        const idx = (currentServerIndex + offset) % activeServers.length;
        const s = activeServers[idx];
        if (!s || s === currentSrv || s.failed || s.autoPlayable === false) continue;
        nextIndex = idx;
        break;
      }
    }
    if (nextIndex !== -1) {
      currentServerIndex = nextIndex;
      showToast(`"${currentLabel}" atlandı — başka kaynağa geçiliyor`, 'info');
      updateActiveSourceLabel();
      updatePlayerContainer();
      return true;
    }

    // 2) Aktif dil havuzunda başka denenmemiş yoksa karşı dil havuzuna geç.
    const dilKarsi = currentCategory === 'dubbed' ? 'subtitled' : 'dubbed';
    const dilHavuz = categorizedServers?.[dilKarsi] || [];
    const dilUygun = dilHavuz.find(s => s && s !== currentSrv && !s.failed && s.autoPlayable !== false);
    if (dilUygun) {
      currentCategory = dilKarsi;
      activeServers = birlestirilmisKaynaklar();
      currentServerIndex = Math.max(0, activeServers.indexOf(dilUygun));
      hasPlayerStartedPlaying = true;
      failoverCountInSession = 0;
      showToast(`"${currentLabel}" atlandı — başka kaynağa geçiliyor`, 'info');
      updateActiveSourceLabel();
      updatePlayerContainer();
      return true;
    }
    return false;
  };
  const mountVizyonaSplash = (srv = null, runToken = playbackGeneration) => {
    const el = modalContainer.querySelector('#cp-vsplash');
    if (!el) return;
    stopVizyonaSplashTimers();
    vSplashActive = true;
    vSplashSourceRef = srv;
    vSplashStartedAt = Date.now();
    el.classList.remove('is-hiding');
    const wrap = el.querySelector('#cp-vsplash-logo-wrap');
    if (resolvedLogoUrl && wrap && wrap.dataset.logoUrl !== resolvedLogoUrl) {
      updateVizyonaSplashLogo(resolvedLogoUrl);
    } else if (wrap) {
      bindVizyonaLogoFallback(wrap);
    }
    const skipBtn = el.querySelector('#cp-vsplash-skip-btn');
    if (skipBtn && !skipBtn.dataset.bound) {
      skipBtn.dataset.bound = '1';
      skipBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        skipCurrentSource('atlandı');
      });
    }
    refreshVizyonaSplashStatus();
    const tickRaf = () => {
      if (closed || !vSplashActive || runToken !== playbackGeneration) return;
      const fillEl = modalContainer.querySelector('#cp-vsplash-logo-fill');
      const pct = getCurrentVizyonaProgress();
      applyVizyonaSplashFill(fillEl, pct);
      if (pct < 1) {
        vSplashRafId = requestAnimationFrame(tickRaf);
      } else {
        vSplashRafId = null;
      }
    };
    vSplashRafId = requestAnimationFrame(tickRaf);
    vSplashTimerId = globalThis.setInterval(() => {
      if (closed || !vSplashActive || runToken !== playbackGeneration) {
        stopVizyonaSplashTimers();
        return;
      }
      refreshVizyonaSplashStatus();
      const elapsedMs = Date.now() - vSplashStartedAt;
      if (elapsedMs >= VSPLASH_TIMEOUT_MS) {
        const activeSrv = vSplashSourceRef || activeServers[currentServerIndex] || null;
        if (activeSrv && !isOfflinePlayback && vSplashTimedOutRun !== runToken && hasAlternativeUntriedSource(activeSrv)) {
          vSplashTimedOutRun = runToken;
          skipCurrentSource('15 sn içinde yanıt vermedi');
        } else {
          stopVizyonaSplashTimers();
        }
      }
    }, 1000);
  };
  // Modal düzeyinde uyku zamanlayıcısı durumu: kaynak/bölüm değişiminde
  // hayatta kalır, yalnızca modal kapanırken modalScope ile temizlenir.
  const sleepState = {
    mode: null, // null | 'duration' | 'end-of-episode'
    label: 'Kapalı',
    deadlineMs: 0,
    timeoutId: null,
    tickId: null,
    curtainActive: false
  };
  // Tek noktadan medya temizliği (Android WebView ses sızıntısı düzeltmesi).
  // hls.js 1.6.x yeni Chromium/WebView'da ManagedMediaSource'u media elementine
  // `srcObject` olarak bağlar. `removeAttribute('src')` bunu TEMİZLEMEZ; ardından
  // çağrılan load(), srcObject hâlâ dolu olduğu için kaynağı yeniden bağlar ve
  // eski kaynağın sesi MediaSource buffer'ından birkaç saniye daha akar.
  // Sıra önemli: önce medyayı durdur ve boşalt (pause → srcObject/src → load),
  // SONRA hls örneklerini destroy et, en son elementi DOM'dan kaldır
  // (WebView'da DOM'dan düşmüş ama bağlı kalan media sesi sürdürebilir).
  function releaseMediaElement(media, hlsInstances = []) {
    if (!media) return;
    try { media.pause(); } catch (_) { }
    try { media.muted = true; } catch (_) { }
    try { media.srcObject = null; } catch (_) { }
    try { media.removeAttribute('src'); } catch (_) { }
    try { while (media.firstChild) media.removeChild(media.firstChild); } catch (_) { }
    try { media.load(); } catch (_) { }
    for (const instance of hlsInstances) {
      try { instance?.destroy(); } catch (_) { }
    }
    try { media.remove(); } catch (_) { }
  }

  function disposePlayback() {
    playbackGeneration++;
    stopVizyonaSplashTimers();
    vSplashActive = false;
    vSplashSourceRef = null;
    for (const url of subtitleObjectUrls) {
      try { URL.revokeObjectURL(url); } catch (_) { }
    }
    subtitleObjectUrls.clear();
    try { document.documentElement.classList.remove('cp-offline-blob-active'); } catch (_) { }
    nativeSahneDurdur();
    const video = modalContainer.querySelector('#hls-video-player');
    const isVidPaused = video ? video.paused : true;
    if (nativeOynatma.aktif) {
      // Native oynatmada WebView'in <video>'su HİÇ oynamaz; currentTime = 0.
      // Eski yol video.currentTime'ı (0) yazıp resume noktasını siliyordu —
      // gerçek konumu native köprüden oku (kullanıcı 2026-10-18).
      const k = oynatmaKonum();
      const s = oynatmaSure();
      if (k > 0) persistCurrentProgress(k, s > 0 ? s : estimatedDuration, null, true, true);
    } else if (video && typeof video._persistProgress === 'function') {
      if (video.currentTime > 0 || simulatedCurrentTime > 0) {
        video._persistProgress(true, isVidPaused);
      }
    } else if (simulatedCurrentTime > 0) {
      persistCurrentProgress(simulatedCurrentTime, estimatedDuration, null, true, true);
    }
    playbackScope.dispose();
    playbackScope = createPlayerScope();
    const hlsInstances = [activeHlsInstance, activeAudioHlsInstance].filter(Boolean);
    activeHlsInstance = activeAudioHlsInstance = null;
    try { destroyTorrentStream(); } catch (_) { }
    // Eski medya önce anında durdurulup boşaltılır, hls örnekleri medya
    // boşaldıktan sonra helper içinde destroy edilir, element DOM'dan kalkar.
    const mediaEls = Array.from(modalContainer.querySelectorAll('video, audio'));
    mediaEls.forEach((media, i) => releaseMediaElement(media, i === 0 ? hlsInstances : []));
    // Medya elementi yoksa (ör. iframe kaynağı) ama örnekler yaşıyorsa destroy et.
    if (!mediaEls.length) {
      for (const instance of hlsInstances) {
        try { instance?.destroy(); } catch (_) { }
      }
    }
    modalContainer.querySelectorAll('iframe').forEach(iframe => {
      try {
        iframe.src = 'about:blank';
        iframe.remove();
      } catch (_) { }
    });
  }

  // Intercept Pop-Up, Tab hijacks & Gambling Ads in Parent Window
  if (!originalWindowOpen) originalWindowOpen = window.open;
  window.open = function (url, target, features) {
    if (typeof url === 'string') {
      const allowed = ['api.themoviedb.org', 'image.tmdb.org'];
      if (allowed.some(a => url.startsWith(a))) {
        return originalWindowOpen.call(window, url, target, features);
      }
    }
    console.warn('CinePulse Anti-Ad Shield: Engellendi ->', url);
    return {
      closed: true,
      focus: () => { },
      blur: () => { },
      close: () => { },
      location: { href: '' }
    };
  };

  // Prevent embedded malicious iframes from redirecting the parent window
  window.onbeforeunload = function (e) {
    if (document.getElementById('player-modal') && !document.getElementById('player-modal').classList.contains('hidden')) {
      // If user is actively watching, prevent unwanted iframe page unloads/redirects
      return;
    }
  };

  let currentSeason = Number(season) || 1;
  let currentEpisode = Number(episode) || 1;
  let currentSeasonsList = Array.isArray(seasonsList) ? seasonsList : [];
  let currentMaxEpisodes = Number(maxEpisodes) || 0;
  let drawerSeason = currentSeason;
  let drawerEpisodesCache = new Map();
  let isDrawerOpen = false;
  let isShortcutsOpen = false;

  let effectiveIsAnime = Boolean(
    isAnime ||
    type === 'anime' ||
    (tmdbId && isRegisteredAnimeId(tmdbId)) ||
    isAnimeRecord({ id: tmdbId, title, seriesTitle, originalTitle })
  );
  if (effectiveIsAnime && tmdbId) {
    if (!isOfflinePlayback) registerAnimeId(tmdbId);
  }

  const isSeries = typeof initialIsSeries === 'boolean'
    ? initialIsSeries
    : (type === 'tv' || (type !== 'movie' && (
      (Array.isArray(seasonsList) && seasonsList.length > 0) ||
      (season && Number(season) > 1) ||
      (episode && Number(episode) > 1)
    )));

  const rawSeries = seriesTitle || title || '';
  const cleanSeriesName = rawSeries
    .replace(/\s*-\s*S\d+E\d+.*$/i, '')
    .replace(/\s*-\s*S\d+.*$/i, '')
    .replace(/\s*[·-]\s*\d+\.\s*Sezon.*$/i, '')
    .replace(/\s*\(\d{4}\).*/, '')
    .trim();
  const previousDocumentTitle = document.title;

  try {
    if (tmdbId && !isOfflinePlayback && !/^(?:ddz_|dml_|sz_|dp_|diz_|mdz_)/.test(String(tmdbId))) {
      tmdbBilgiTohumla({
        tmdbId,
        imdbId: String(imdbId || '').trim(),
        baslik: cleanSeriesName,
        orijinal: originalTitle || cleanSeriesName,
        yil: year || null,
        tur: isSeries ? 'tv' : 'movie'
      });
    }
  } catch (_) { }

  // Resmi saydam TMDB logosu (fanartService önbellek + isimle arama yedeği).
  if (!isOfflinePlayback) {
    const cleanTmdbLogoId = String(tmdbId || '').replace(/^tmdb:/i, '').trim();
    const logoMediaType = isSeries ? 'tv' : 'movie';
    const logoCandidates = [cleanSeriesName, originalTitle].filter(Boolean);
    const logoPromise = /^\d+$/.test(cleanTmdbLogoId)
      ? baslikLogosu(cleanTmdbLogoId, logoMediaType, logoCandidates)
      : isimleBaslikLogosu(logoCandidates, logoMediaType);
    Promise.resolve(logoPromise).then((url) => {
      if (closed || !url || !/^https?:\/\//i.test(String(url))) return;
      resolvedLogoUrl = String(url);
      updateVizyonaSplashLogo(resolvedLogoUrl);
      if (nativeOynaticiVar()) {
        try { window.CinePulsePlayer?.nativeLogo?.(resolvedLogoUrl); } catch (_) { }
        syncNativeKaynakDurumu();
      }
    }).catch(() => { });
  }

  let mediaOverview = seriesOverview || '';
  let currentEpisodeOverview = '';
  let mediaGenres = [];
  let movieDirector = '';
  let movieCast = [];
  let movieRuntime = 0;
  let movieReleaseYear = '';
  let movieVoteAverage = 0;
  let movieSimilar = [];
  let seriesCast = [];
  let seriesFirstAirYear = '';
  let seriesVoteAverage = 0;
  let seriesSeasonCount = 0;
  let seriesEpisodeCount = 0;
  let seriesStatus = '';
  let seriesCreators = '';
  let seriesNetwork = '';
  let isSourcesPopoverOpen = false;

  // Async fetch TMDB metadata (seasons, missing poster/backdrop, movie details & cast/similar)
  if (tmdbId && !isOfflinePlayback) {
    const isMovie = (!isSeries && type === 'movie');
    const tmdbEndpoint = isMovie
      ? `https://api.themoviedb.org/3/movie/${tmdbId}?append_to_response=credits,similar,recommendations&api_key=${TMDB_API_KEY}&language=tr-TR`
      : `https://api.themoviedb.org/3/tv/${tmdbId}?append_to_response=credits,similar,recommendations,external_ids&api_key=${TMDB_API_KEY}&language=tr-TR`;

    fetch(tmdbEndpoint)
      .then(res => res.json())
      .then(data => {
        if (!closed && data) {
          // currentImdbId hiç atanmıyordu (ölü yorum, 817) — Pulsar kataloğu ve
          // altyazı API'si sessizce bekliyordu; TMDB detayından çözülür.
          const imdb = data.imdb_id || data.external_ids?.imdb_id || '';
          try {
            tmdbBilgiTohumla({
              tmdbId,
              imdbId: imdb,
              baslik: data.title || data.name || cleanSeriesName,
              orijinal: data.original_title || data.original_name || originalTitle || cleanSeriesName,
              yil: (data.release_date || data.first_air_date || '').substring(0, 4) || year || null,
              tur: isSeries ? 'tv' : 'movie'
            });
          } catch (_) { }
          // imdb canlı TMDB yanıtı kazanır: boş değilse ata; addon satırları
          // yanlış imdb ile alınmışsa temizleyip yeniden tara (Oppenheimer
          // sızması 2026-10-26 cihazda ölçüldü).
          if (imdb && imdb !== currentImdbId) {
            currentImdbId = imdb;
            addonOnek = { anahtar: '', satirlar: [], aranıyor: false }; // imdb değişti → eski tarama geçersiz
            addonTara(); // imdb hazır → eklenti satırlarını doğru anahtarla iste
            renderSmartSourcesBar(); // imdb'ye bağlı bölümler canlı açılsın
            // IMDb kimliği oynatma başladıktan sonra çözüldüyse ve masaüstünde
            // henüz doğrulanmış Türkçe altyazı izi yoksa OpenSubtitles aramasını yenile.
            if (window.CinePulseDesktop?.isDesktop === true) {
              const activeVid = document.getElementById('hls-video-player');
              const activeSrv = activeServers[currentServerIndex];
              const hasTrTrack = activeVid
                ? Array.from(activeVid.querySelectorAll('track')).some(t => t.srclang === 'tr')
                : false;
              if (activeVid && activeVid.isConnected && activeVid.dataset.cpSubtitleSearch !== 'pending' && !hasTrTrack) {
                attachSubtitleControls(activeVid, activeSrv, playbackGeneration);
              }
            }
          }
          if (!posterPath && data.poster_path) posterPath = data.poster_path;
          if (!backdropPath && data.backdrop_path) backdropPath = data.backdrop_path;
          syncMediaPresentation();
          if (data.overview) mediaOverview = data.overview;
          if (Array.isArray(data.genres)) mediaGenres = data.genres.map(g => g.name);

          if (isMovie) {
            if (data.runtime) movieRuntime = data.runtime;
            if (data.release_date) movieReleaseYear = data.release_date.substring(0, 4);
            if (data.vote_average) movieVoteAverage = Number(data.vote_average.toFixed(1));

            // Extract director
            if (data.credits && Array.isArray(data.credits.crew)) {
              const dir = data.credits.crew.find(c => c.job === 'Director');
              if (dir) movieDirector = dir.name;
            }
            // Extract cast
            if (data.credits && Array.isArray(data.credits.cast)) {
              movieCast = data.credits.cast.slice(0, 10);
            }
            // Extract similar or recommendations
            const recs = (data.recommendations?.results?.length > 0)
              ? data.recommendations.results
              : (data.similar?.results || []);
            movieSimilar = recs.filter(m => m.poster_path).slice(0, 12);

            renderMovieInfoSection();
          }

          const recs = (data.recommendations?.results?.length > 0)
            ? data.recommendations.results
            : (data.similar?.results || []);
          if (recs.length > 0) {
            movieSimilar = recs.filter(item => item.poster_path).slice(0, 12);
            if (isSeries) {
              renderSeriesSimilarSection();
            }
          }

          if (isSeries) {
            if (data.first_air_date) seriesFirstAirYear = data.first_air_date.substring(0, 4);
            if (data.vote_average) seriesVoteAverage = Number(data.vote_average.toFixed(1));
            if (data.number_of_seasons) seriesSeasonCount = data.number_of_seasons;
            if (data.number_of_episodes) seriesEpisodeCount = data.number_of_episodes;
            if (data.status) {
              const statusMap = { 'Returning Series': 'Devam Ediyor', 'Ended': 'Tamamlandı', 'Canceled': 'İptal Edildi' };
              seriesStatus = statusMap[data.status] || data.status;
            }
            if (Array.isArray(data.created_by) && data.created_by.length > 0) {
              seriesCreators = data.created_by.map(c => c.name).filter(Boolean).slice(0, 2).join(', ');
            }
            if (Array.isArray(data.networks) && data.networks.length > 0) {
              seriesNetwork = data.networks[0].name || '';
            }
            if (data.credits && Array.isArray(data.credits.cast)) {
              seriesCast = data.credits.cast.slice(0, 10);
            }
            renderSeriesSimilarSection();
          }

          updateHeroMetaUI();

          const isJp = data.original_language === 'ja' || (Array.isArray(data.origin_country) && data.origin_country.includes('JP'));
          const hasAnim = Array.isArray(data.genres) && data.genres.some(g => g.id === 16 || /anim/i.test(g.name));
          if (isJp && hasAnim) {
            effectiveIsAnime = true;
            registerAnimeId(tmdbId);
          } else if (Array.isArray(data.genres) && data.genres.length > 0 && (!isJp || !hasAnim)) {
            effectiveIsAnime = false;
            unregisterAnimeId(tmdbId);
          }
          if (isSeries && Array.isArray(data.seasons) && data.seasons.length > 0) {
            // Always refresh from the complete TMDB season list. Partial lists
            // passed by launch cards can otherwise hide later seasons.
            currentSeasonsList = data.seasons.filter(s => s.season_number > 0);
            updateNavButtons();
            if (isDrawerOpen || isSeries) renderDrawerContent();
          }
        }
      })
      .catch(() => { });
  }

  const existingRecord = isOfflinePlayback ? null : getMediaProgress(tmdbId, currentSeason, currentEpisode);
  /* ── KAYNAK SÜREKLİLİĞİ (kullanıcı 2026-11-13) ──────────────────────────
     Şikâyetler: (a) "İzlemeye devam et" ilgili yapıtın ilgili kaynağını
     değil ilk bulduğu kaynağı açıyor, (b) oynatıcı açıkken yan listeden
     bölüm seçince kaynak-seç moduna düşüyor. Ortak kök neden: her açılış/
     bölüm geçişi keşfi SIFIRDAN koşup ilk bulunan hattı seçiyordu; son
     kullanılan sağlayıcı hiç hatırlanmıyordu. Artık son kullanılan kaynağın
     kimliği (id + sağlayıcı + aile + kategori) ilerleme kaydına yazılır ve
     yeni keşif önce AYNI aileyi arar; bulursa otomatik oynatır. */
  let tercihliKaynak = (() => {
    const aday = preferredSource || (!isOfflinePlayback && existingRecord?.preferredSource) || null;
    if (!aday || typeof aday !== 'object') return null;
    const aktifAileler = new Set(SOURCE_FAMILIES.map(f => f.alias).filter(a => a && a !== 'Nexus'));
    if (aday.aile && !aktifAileler.has(aday.aile)) return null;
    return aday;
  })();
  /* Eski kayıtlarda preferredSource yoksa son başarılı kaynak listesi
     önbelleğinden sağlayıcı ailesi türetilir (ilk-açılan-kaynak davranışını
     mevcut kullanıcılar için de düzeltir). Yalnız kimlik okunur; önbellekteki
     imzalı URL'ler oynatma için KULLANILMAZ. */
  if (!tercihliKaynak && !isOfflinePlayback && tmdbId) {
    try {
      const ob = onbellekten(anahtarOlustur({
        tur: isSeries ? 'tv' : type,
        tmdbId,
        baslik: cleanSeriesName,
        sezon: currentSeason,
        bolum: currentEpisode
      }));
      const ilk = (ob?.girisler || []).find(g => g?.ham && g.tip !== 'eklenti' && g.ham.autoPlayable !== false);
      if (ilk?.ham) {
        tercihliKaynak = kaynakTercihTarifi(ilk.ham, ilk.kategori === 'subtitled' ? 'subtitled' : (ilk.ham.trSes || ilk.ham.isDual ? 'dubbed' : 'subtitled'));
      }
    } catch (_) { /* önbellek yoksa sessiz geç */ }
  }
  // Kısa dizide oynatıcı kapanınca bölümlü detay sayfasına dönülür (aşağıda
  // closeModal); bölüm geçişi/yeniden açılış bu yönlendirmeyi bastırır.
  const kisaDiziDetayinaDon = playerVariant === 'short-drama';
  // Açılış anındaki rota: kullanıcı oynatma sırasında kendi gezinmesini
  // (geri tuşu vb.) yaptıysa kapanışta onun rotasını EZMEYİZ.
  const acilisRotaHash = (() => { try { return window.location.hash; } catch (_) { return ''; } })();
  // Sihirbaz "Kaldığı Yerden Devam" (cp_resume_playback): kapalıysa otomatik
  // sarma yapılmaz (kullanıcının açık seçimiyle verilen currentTime hariç).
  const otomatikDevamAçık = resumeEnabled((() => { try { return localStorage.getItem('cp_resume_playback'); } catch (_) { return null; } })());
  let initialTime = currentTime || (otomatikDevamAçık && existingRecord ? existingRecord.currentTime : 0);
  // Kullanıcı isteği (2026-10-17): oynatma sessizce kaydedilen saniyeden
  // başlıyordu; "kaldığın yerden devam" bilgisi hiç görünmüyordu.
  if (otomatikDevamAçık && existingRecord && existingRecord.currentTime > 30) {
    const dk = Math.floor(existingRecord.currentTime / 60);
    const sn = String(Math.floor(existingRecord.currentTime % 60)).padStart(2, '0');
    setTimeout(() => {
      if (!closed) showToast(`Kaldığın yerden devam: ${dk}:${sn}`, 'info');
    }, 900);
  }
  let isWatched = !isOfflinePlayback && isMediaWatched(tmdbId, currentSeason, currentEpisode);
  /* Kullanıcı (2026-10-17): "otomatik sonraki bölüm" oynatıcıda GÖRÜNÜR bir
     anahtar olsun; ayarlar ekranına girmeden tek dokunuşla değişsin.
     BULUNAN HATA: sıradaki-bölüm politikası getUserSettings() çağırıyordu ama
     bu modülde import YOKTU → dizi bölümü biterken ReferenceError fırlıyor,
     otomatik geçiş hiç çalışmıyordu (sessiz seda). Artık import edilmiyor değil,
     import edildi + arayüzde de görünüyor. */
  let otoSonrakiAçık = getUserSettings().autoplayNext !== false;
  const estimatedDuration = duration > 0 ? duration : (type === 'movie' ? 6600 : 3000);
  let simulatedCurrentTime = initialTime;
  let isSwitchingEpisode = false;

  // Oynatıcı açılır açılmaz (Detay sayfası, kısa dizi veya başka giriş noktası)
  // ilgili bölümü/filmi hemen "İzlemeye Devam Et" geçmişine kaydet.
  // Böylece 15 sn dolmadan, iframe/native konum gelmeden veya hemen çıkıldığında bile
  // seçilen yeni sezon/bölüm kaybolmaz ve eski bölümün kapanış kaydı önüne geçemez.
  if (!isOfflinePlayback && tmdbId) {
    saveWatchProgress({
      id: tmdbId,
      title: cleanSeriesName,
      posterPath,
      backdropPath,
      type: effectiveIsAnime ? 'anime' : (isSeries ? 'tv' : 'movie'),
      isAnime: effectiveIsAnime,
      isSeries: isSeries,
      season: isSeries ? currentSeason : 1,
      episode: isSeries ? currentEpisode : 1,
      currentTime: Math.max(0, Math.round(Number(initialTime) || 0)),
      duration: estimatedDuration,
      completed: Boolean(isWatched),
      ...(isSeries ? { explicitEpisode: true } : {}),
      ...(tercihliKaynak ? { preferredSource: tercihliKaynak } : {})
    });
    try {
      window.dispatchEvent(new CustomEvent('cinepulse_data_changed', {
        detail: { action: 'player_open', id: tmdbId, season: currentSeason, episode: currentEpisode }
      }));
      window.dispatchEvent(new CustomEvent('sineflix_data_changed', {
        detail: { action: 'player_open', id: tmdbId, season: currentSeason, episode: currentEpisode }
      }));
    } catch (_) { }
  }

  const updateWatchedUI = (watched) => {
    [document.getElementById('btn-toggle-watched-player'), document.getElementById('btn-toggle-watched-mobile')].forEach(btn => {
      if (!btn) return;
      const span = btn.querySelector('span');
      const icon = btn.querySelector('[data-lucide]');
      if (span) span.textContent = watched ? 'İzlendi' : 'İzlendi olarak işaretle';
      btn.setAttribute('aria-pressed', String(watched));
      btn.title = watched ? 'İzlendi işaretini kaldır' : 'Bu bölümü izlendi olarak işaretle';
      if (icon) icon.setAttribute('data-lucide', watched ? 'check-circle-2' : 'check');
      if (watched) btn.classList.add('watched-active');
      else btn.classList.remove('watched-active');
    });

    const btnToggleList = document.getElementById('btn-toggle-list');
    if (btnToggleList) {
      const span = btnToggleList.querySelector('#list-action-label');
      const icon = btnToggleList.querySelector('[data-lucide]');
      if (span) span.textContent = watched ? 'İzlendi' : 'Listeme Ekle';
      if (icon) icon.setAttribute('data-lucide', watched ? 'check-circle-2' : 'plus');
      if (watched) btnToggleList.classList.add('watched-active');
      else btnToggleList.classList.remove('watched-active');
    }

    if (isSeries) {
      const carouselContainer = document.getElementById('dizisol-episodes-carousel');
      if (carouselContainer) {
        const card = carouselContainer.querySelector(`.dizisol-ep-card[data-season="${currentSeason}"][data-episode="${currentEpisode}"]`);
        if (card) {
          card.classList.toggle('is-watched-card', watched);
          const watchBtn = card.querySelector('.dizisol-ep-watch-toggle');
          if (watchBtn) {
            watchBtn.classList.toggle('is-watched', watched);
            watchBtn.setAttribute('title', watched ? 'İzlendi (Kaldırmak için tıkla)' : 'İzlendi Olarak İşaretle');
            watchBtn.innerHTML = `
              <i data-lucide="${watched ? 'check-circle-2' : 'eye'}" style="width: 13px; height: 13px;"></i>
              <span class="ep-watch-text">${watched ? 'İzlendi' : 'İşaretle'}</span>
            `;
          }
          const titleEl = card.querySelector('.dizisol-ep-title');
          if (titleEl) {
            const baseTitle = titleEl.getAttribute('data-base-title') || titleEl.textContent.replace(/\s*✓.*$/, '');
            titleEl.textContent = `${baseTitle}${watched ? ' ✓' : ''}`;
          }
        }
      }
    }
    const btnList = document.getElementById('btn-toggle-list');
    if (btnList) renderPlayerIcons(btnList);
  };

  let lastProgressSaveTimestamp = 0;

  /* ── NATIVE OYNATMA ORTAK DURUMU ─────────────────────────────────────────
     Native modda (APK) oynatmayı Media3/ExoPlayer yapar; WebView'deki
     `<video>` hiç oynamaz. İlerleme kaydı ve "Birlikte izle" senkronu
     tamamen `<video>` olaylarına bakıyordu → native oynatmada "İzlemeye devam
     et" hiç dolmuyor, oda senkronu hiç çalışmıyordu (ölçülen 2026-10-17).
     Aşağıdaki erişimciler tek kaynaktan okur: native aktifse köprüden,
     değilse <video>'dan. */
  const nativeOynatma = { aktif: false, sesBilgisi: null, sesEtiketi: null, bitisBildirildi: false };
  const videoElemani = () => document.getElementById('hls-video-player');
  const oynatmaKonum = () => {
    if (nativeOynatma.aktif) { const s = nativeKonumSaniye(); if (s !== null) return s; }
    const v = videoElemani();
    return v && Number.isFinite(v.currentTime) ? v.currentTime : 0;
  };
  const oynatmaSure = () => {
    if (nativeOynatma.aktif) { const s = nativeSureSaniye(); if (s > 0) return s; }
    const v = videoElemani();
    return v && Number.isFinite(v.duration) ? v.duration : 0;
  };
  const oynatmaOynuyor = () => nativeOynatma.aktif ? nativeOynuyorMu() : !(videoElemani()?.paused ?? true);
  const oynatmaSarmala = (saniye) => {
    if (nativeOynatma.aktif) { nativeSarmala(saniye); return; }
    const v = videoElemani();
    if (v) { try { v.currentTime = Math.max(0, Number(saniye) || 0); } catch (_) { } }
  };
  const oynatmaBaslat = () => {
    if (nativeOynatma.aktif) { nativeDevam(); return; }
    videoElemani()?.play?.().catch(() => { });
  };
  const oynatmaDurdur = () => {
    if (nativeOynatma.aktif) { nativeDuraklat(); return; }
    try { videoElemani()?.pause?.(); } catch (_) { }
  };

  /* ── NATIVE BEKÇİ ────────────────────────────────────────────────────────
     Native oynatmada WebView'in `<video>` olayları (timeupdate/play/pause/
     seeking) HİÇ çalışmaz. İlerleme kaydı, ekran saati ve oda senkronu
     tamamen bu olaylara bağlıydı → "İzlemeye devam et" dolmuyor ve "Birlikte
     izle" senkronu hiç akmıyordu. Bekçi, native köprüden konumu okur ve aynı
     işleri 1 saniyelik adımlarla yapar. */
  let nativeBekci = null;
  function nativeBekcisiniDurdur() {
    if (nativeBekci) { clearInterval(nativeBekci); nativeBekci = null; }
  }
  function nativeBekcisiniBaslat() {
    if (nativeBekci) return;
    let oncekiKonum = null;
    let oncekiOynuyor = null;
    let sonRapor = 0;
    let sonSaglik = 0;
    let bittiSayaci = 0;
    // Ölü bağlantı koruması: ExoPlayer hata VERMEDEN asılırsa (sunucu sessiz,
    // timeout yok) 0/0'da ebediyen kalınıyordu (ölçüldü 2026-10-25). 35 sn
    // hiçbir sinyal yoksa kaynak ölü sayılır → sıradaki hatta geç.
    let akilliSn = 0;
    let bilinenKonum = 0;
    let bilinenSure = 0;
    let sonAkisIlerlemesi = Date.now();
    let oncekiAkisKonumu = null;
    /* RESUME (kaldığın yerden devam) — EVRENSEL düzeltme (kullanıcı 2026-10-18:
       "tüm kaynaklarda aynı sorun, süre baştan başlatıyor"). Native oynatıcı
       0'dan açılır; HEDEFE ULAŞANA dek her tick ileri sarılır. Tek atımlık sarma
       yetmiyordu: oynatıcı hazır değilken yapılan tek seek kaybolup bir daha
       denenmiyordu → her kaynakta 0'dan başlıyordu. */
    const resumeHedef = Number(initialTime) || 0;
    let resumeTamam = !(resumeHedef > 5);   // hedef yoksa sarma gerekmez
    let resumeDeneme = 0;
    nativeBekci = setInterval(() => {
      if (closed || !nativeOynatma.aktif || !nativeOynaticiVar()) { nativeBekcisiniDurdur(); return; }
      const konum = oynatmaKonum();
      const sure = oynatmaSure();
      if (konum === null || !Number.isFinite(konum)) return;
      const akimDurumu = nativeDurum();
      if (oncekiAkisKonumu === null || konum > oncekiAkisKonumu + 0.25) {
        sonAkisIlerlemesi = Date.now();
      }
      oncekiAkisKonumu = konum;
      // ExoPlayer bazı HLS/CDN arızalarında hata üretmeden BUFFERING'de
      // kalabiliyor. Yalnız oynatma isteği açıkken ve konum 20 sn ilerlemediyse
      // hattı ölü say; normal kullanıcı duraklatması bu kola girmez.
      if (akimDurumu.buffering && Date.now() - sonAkisIlerlemesi >= 20_000) {
        const devamNoktasi = bilinenKonum > 0 ? bilinenKonum : (Number(initialTime) || 0);
        if (devamNoktasi > 0) {
          initialTime = Math.max(0, devamNoktasi - 8);
          simulatedCurrentTime = initialTime;
        }
        nativeOynatma.aktif = false;
        nativeBekcisiniDurdur();
        triggerAutoFailover('Akış 20 saniyedir ilerlemiyor (HLS tamponu takıldı)');
        return;
      }

      // OYNATICI KAPANDI: Media3 son karedeyken kendini kapatır ve köprü 0/0
      // döner. Bu, kullanıcı 0. saniyeye sardı sanılmamalı; ayrıca son
      // konum yazılmadan bekçi susarsa ilerleme kaybolurdu.
      if (!(sure > 0) && !(konum > 0)) {
        if (bilinenSure > 0) {
          if (bilinenKonum >= bilinenSure - 5) {
            persistCurrentProgress(bilinenSure, bilinenSure, true, true, true);
            if (roomSync?.roomCode && isRoomModerator() && !nativeOynatma.bitisBildirildi) {
              try { startRoomFinishDecision(); } catch (_) { }
              nativeOynatma.bitisBildirildi = true;
            }
          } else {
            persistCurrentProgress(bilinenKonum, bilinenSure, null, true, false);
          }
          nativeOynatma.aktif = false;
          nativeBekcisiniDurdur();
        } else if (++akilliSn >= (torrentCanli ? 120 : (playerVariant === 'short-drama' ? 45 : 35))) {
          /* Torrent akışı ExoPlayer'a bağlandığında ilk parçalar (mkv Cues
             dosya sonunda) inmeden süre 0 kalır; 35 sn "sinyal yok" failover'ı
             torrent'u her seferinde oynatamadan atıyordu (ölçüldü 2026-10-25).
             Motor hattı canlıyken sabır 120 sn'ye uzar. */
          nativeOynatma.aktif = false;
          nativeBekcisiniDurdur();
          try { nativeKapat(); } catch (_) { }
          triggerAutoFailover('Kaynak 0. saniyede yanıt vermedi [kalici]');
        }
        return;
      }
      if (sure > 0) bilinenSure = sure;
      if (konum > 0) bilinenKonum = konum;
      // İlk kare geldi: perde kartı kalkar, cp:native-hazir dispatch edilir.
      if (sure > 0 || konum > 0) nativeHazirIlkKare();

      /* RESUME: oynatıcı CANLI olduğu sürece ve hedefe ULAŞANA dek her tick ileri
         sar. Hedefe yaklaşınca durur; 8 denemede ulaşılamazsa vazgeçer (sonsuza
         dek sarmaz). Hedefe ulaşılana dek ilerleme YAZILMAZ (aşağıda), yoksa 0–x
         konumu kayıtlı resume noktasının üstüne biner. */
      let buTickSarmalandi = false;
      let resumeBekliyor = false;
      if (!resumeTamam && (konum > 0 || sure > 0)) {
        if (konum >= resumeHedef - 3) {
          resumeTamam = true;
        } else if (resumeDeneme < 8) {
          resumeDeneme += 1;
          nativeSarmala(resumeHedef);
          simulatedCurrentTime = Math.round(resumeHedef);
          buTickSarmalandi = true;
          resumeBekliyor = true;
        } else {
          resumeTamam = true;
        }
      }

      const oynuyor = oynatmaOynuyor();
      const oynuyorDegisti = oncekiOynuyor !== null && oncekiOynuyor !== oynuyor;
      const atlandi = oncekiKonum !== null && Math.abs(konum - oncekiKonum) > 2.5;
      simulatedCurrentTime = Math.round(konum);

      // 1) İLERLEME: "İzlemeye devam et" listesi bu kayıttan beslenir.
      // 1) İLERLEME: "İzlemeye devam et" listesi bu kayıttan beslenir.
      // Sarılan tick'te yazmayız (yoksa başlangıç konumu resume noktasını silerdi).
      // SÜRE BİLİNMESE BİLE yaz: bazı kısa dizi HLS hatları süreyi geç bildirir;
      // eski "sure>0" kapısı yüzünden konum hiç kaydedilmiyor ve içerik
      // "İzlemeye devam et"e düşmüyordu (kullanıcı 2026-10-18).
      if (konum > 0 && !buTickSarmalandi && !resumeBekliyor) {
        persistCurrentProgress(konum, bilinenSure > 0 ? bilinenSure : sure, null, oynuyorDegisti || atlandi, !oynuyor);
      }

      // 2) GÖRÜNÜR SAAT VE ÇUBUK (uygulamanın kendi katmanı)
      try {
        const saat = document.querySelector('#custom-time-display');
        if (saat) saat.textContent = `${formatSecondsToTime(konum)} / ${formatSecondsToTime(sure)}`;
        const suresi = document.querySelector('#custom-time-duration');
        if (suresi) suresi.textContent = sure > 0 ? formatSecondsToTime(sure) : '00:00';
        const kalan = document.querySelector('#custom-time-remaining');
        if (kalan) kalan.textContent = sure > 0 ? `-${formatSecondsToTime(Math.max(0, sure - konum))}` : '0:00';
        if (sure > 0) {
          const yuzde = Math.min(100, Math.max(0, (konum / sure) * 100));
          const dolan = document.querySelector('#custom-timeline-played');
          if (dolan) dolan.style.width = `${yuzde}%`;
          const bas = document.querySelector('#custom-timeline-thumb');
          if (bas) bas.style.left = `${yuzde}%`;
          const tampon = document.querySelector('#custom-timeline-buffered');
          if (tampon) tampon.style.width = `${yuzde}%`;
        }
      } catch (_) { }

      // 3) ODA SENKRONU (Birlikte izle)
      if (roomSync?.roomCode && !roomCtrl.getApplyingRoomSync() && Date.now() >= roomCtrl.getSuppressRoomSyncUntil()) {
        const nabiz = oynuyorDegisti || atlandi || (Date.now() - sonRapor > 2000);
        if (nabiz) {
          sonRapor = Date.now();
          window.dispatchEvent(new CustomEvent('cinepulse:player-sync', {
            detail: {
              roomCode: roomSync.roomCode,
              mediaId: roomSync.mediaId,
              type: roomSync.type,
              season: currentSeason,
              episode: currentEpisode,
              action: oynuyorDegisti ? (oynuyor ? 'play' : 'pause') : (atlandi ? 'seek' : 'state'),
              source: getRoomSourceDescriptor(),
              audioTrack: null,
              settings: { brightness: 100, speed: 1, volume: 1, muted: false },
              time: konum,
              playing: oynuyor,
              issuedAt: Date.now()
            }
          }));
        }
        // Katılımcı: akıcı modda ilerleme, katı modda sağlık bildirimi.
        const syncMode = roomCtrl.getRoomSyncMode();
        if (!isRoomModerator() && syncMode === 'smooth' && Date.now() - sonSaglik > 5000) {
          sonSaglik = Date.now();
          window.dispatchEvent(new CustomEvent('cinepulse:room-playback-progress', {
            detail: { roomCode: roomSync.roomCode, time: konum, playing: oynuyor, buffering: false }
          }));
        } else if (!isRoomModerator() && syncMode === 'strict' && Date.now() - sonSaglik > 10000) {
          sonSaglik = Date.now();
          window.dispatchEvent(new CustomEvent('cinepulse:room-playback-health', {
            detail: { roomCode: roomSync.roomCode, status: oynuyor ? 'playing' : 'paused', bufferedAhead: 30 }
          }));
        }
        if (roomSync && isRoomModerator() && !nativeOynatma.bitisBildirildi) reportNativeRoomFinishCheck(konum, sure, oynuyor);
      }

      // 4) BİTİŞ: ilerleme "izlendi" olarak kapanır.
      if (sure > 0 && konum >= sure - 1.5 && !oynuyor) {
        bittiSayaci += 1;
        if (bittiSayaci === 3) persistCurrentProgress(sure, sure, true, true, true);
      } else {
        bittiSayaci = 0;
      }

      oncekiKonum = konum;
      oncekiOynuyor = oynuyor;
    }, 1000);
    try { playbackScope?.add?.(nativeBekcisiniDurdur); } catch (_) { }
  }

  /* ── NATIVE SAHNE ŞERİDİ (Stremio düzeni) ───────────────────────────────
     Görüntüyü native oynatıcı verir; buradaki DOM yalnız şeridi çizer:
     ortada 10 sn dokunma alanları, altta ince ilerleme ve beş bölümlü menü.
     Değerler 250 ms'lik tek okumayla `nativeDurum()` köprüsünden gelir. */
  const nativeStage = createNativeStageController({
    modalContainer,
    getPlaybackScope: () => playbackScope,
    showToast,
    cpDokun,
    renderIcons: renderPlayerIcons,
    renderPlayerIcons,
    nativeHazirIlkKare,
    oynatmaOynuyor,
    oynatmaBaslat,
    oynatmaDurdur,
  });
  const { nativeSaatMetni, nativeSahneDurdur, nativeSahneBaglan } = nativeStage;

  /** Oda moderatörü için bitiş anını oda kararına taşır (native yol). */  function reportNativeRoomFinishCheck(konum, sure, oynuyor) {
    if (!roomSync?.roomCode) return;
    if (!(sure > 0) || oynuyor || konum < sure - 1.5) return;
    try { startRoomFinishDecision(); } catch (_) { }
    nativeOynatma.bitisBildirildi = true;
  }
  const persistCurrentProgress = (curTime, durTime, forceCompleted = null, immediate = false, isPaused = false) => {
    if (!tmdbId || isOfflinePlayback) return;
    const cur = Math.max(0, Math.round(curTime ?? simulatedCurrentTime ?? 0));
    const dur = Math.max(0, Math.round(durTime || estimatedDuration || 0));
    simulatedCurrentTime = cur;

    const now = Date.now();
    // Throttle progress saves to localStorage to at most once per 15s during playback
    if (!immediate && (now - lastProgressSaveTimestamp < 15000)) return;
    lastProgressSaveTimestamp = now;

    const progressPercent = dur > 0 ? Math.min(100, Math.round((cur / dur) * 100)) : 0;
    const completedStatus = (forceCompleted !== null) ? forceCompleted : (isWatched || progressPercent >= 90);
    if (completedStatus && !isWatched) {
      isWatched = true;
      updateWatchedUI(true);
    }

    const kaynakTarifi = kaynakTercihTarifi(activeServers[currentServerIndex]) || tercihliKaynak || null;
    saveWatchProgress({
      id: tmdbId,
      title: cleanSeriesName,
      posterPath,
      backdropPath,
      type: effectiveIsAnime ? 'anime' : (isSeries ? 'tv' : 'movie'),
      isAnime: effectiveIsAnime,
      isSeries: isSeries,
      season: isSeries ? currentSeason : undefined,
      episode: isSeries ? currentEpisode : undefined,
      currentTime: cur,
      duration: dur > 0 ? dur : estimatedDuration,
      completed: completedStatus,
      // "İzlemeye devam et" aynı sağlayıcıyı açsın: kaynak kimliği ilerlemeyle
      // birlikte saklanır (saveWatchProgress ...rest'i kayda yazar).
      ...(kaynakTarifi ? { preferredSource: kaynakTarifi } : {})
    });

    // Anime izlemeleri AniList'e işlenir; genel cihazlar arası senkron P2P deviceSyncService tarafından otomatik yapılır.
    try {
      const mediaPayload = {
        tmdbId,
        seriesTitle: isSeries ? (originalTitle || cleanSeriesName) : undefined,
        title: originalTitle || cleanSeriesName,
        isSeries: Boolean(isSeries),
        isAnime: Boolean(effectiveIsAnime),
        type: isSeries ? 'tv' : 'movie',
        season: isSeries ? currentSeason : undefined,
        episode: isSeries ? currentEpisode : undefined
      };
      anilistService.anilistScroble(mediaPayload, completedStatus, isPaused);
    } catch (_) { }
  };

  function startWatchProgressLoop() {
    if (activeProgressInterval) clearInterval(activeProgressInterval);
    activeProgressInterval = setInterval(() => {
      const videoEl = document.getElementById('hls-video-player');
      if (videoEl && !isNaN(videoEl.currentTime)) {
        if (!videoEl.paused && !videoEl.seeking) {
          persistCurrentProgress(videoEl.currentTime, videoEl.duration, null, false);
        }
      } else {
        if (document.visibilityState === 'visible' && hasPlayerStartedPlaying) {
          simulatedCurrentTime += 15;
          persistCurrentProgress(simulatedCurrentTime, estimatedDuration, null, false);
        }
      }
    }, 15000);
  }

  const handleGlobalPageUnload = () => {
    const videoEl = document.getElementById('hls-video-player');
    if (videoEl && typeof videoEl._persistProgress === 'function') {
      videoEl._persistProgress(true, true);
    } else {
      persistCurrentProgress(simulatedCurrentTime, estimatedDuration, null, true, true);
    }
  };
  window.addEventListener('pagehide', handleGlobalPageUnload);
  window.addEventListener('beforeunload', handleGlobalPageUnload);

  // Sihirbaz/son seçim (cp_preferred_category): kullanıcıya ait kategori tercihi
  // açılışta varsayılan sekme/kaynak önceliği olarak uygulanır; bilinmeyen değer
  // görülürse bugünkü davranış (dublaj) korunur.
  let currentCategory = (() => {
    try { return normalizePreferredCategory(localStorage.getItem('cp_preferred_category')); }
    catch (_) { return 'dubbed'; }
  })();
  /* Kaynak listesi SES TİPİ görünümü (kullanıcı isteği 2026-10-17):
     'all' | 'dublaj' | 'dual' | 'altyazi'. Kategori (currentCategory) ile
     KARIŞMAZ: kategori hangi havuzun oynatıldığını, filtre ise listeyi neyin
     gösterdiğini belirler. Sekme değişince oynatma bozulmaz. */
  let kaynakDilFiltresi = 'all';
  // Kalite filtresi (parite #11): yalnız KAYNAK LİSTESİ'ni süzer; oynatma
  // indeksi bozulmaz. preferredResolution bu değeri canlıya bağlar.
  let kaliteFiltreDegeri = 'hepsi';
  let activeServers = [];
  // Boş-durum rehberi: son taramanın başlangıcı — providerRuntime olay kayıtları
  // (denendi/hata/boş) yalnız bu andan sonrakiler için geçerlidir.
  let lastDiscoveryStartedAt = 0;
  // Erken ağ sinyali (A tasarım kararı): tarama ~9 sn boş geçerse jenerik uyarı
  // + tarama 0 ile biterse TEK otomatik yenileme. Metin bilinçli olarak genel —
  // hangi kod adının ne yaptığı ASLA yazılmaz (sağlık/davranış ifşası yasağı).
  let agNudgesiGosterildi = false;
  let otomatikYenilemeYapildi = false;
  let currentServerIndex = 0;
  const getSourceContentKey = () => `${type}:${tmdbId || cleanSeriesName}:s${currentSeason}:e${currentEpisode}`;
  let categorizedServers = { dubbed: [], subtitled: [] };
  let hariciTrSes = null; // { url, name, isHls, headers, isBlob }
  const hibritSesUygula = (srvObj) => {
    if (!srvObj || typeof srvObj !== 'object') return;
    const havuz = [
      ...(Array.isArray(categorizedServers?.dubbed) ? categorizedServers.dubbed : []),
      ...(Array.isArray(activeServers) ? activeServers : []),
    ];
    hibritTrDublajBagla(
      srvObj,
      havuz,
      hariciTrSes
        ? {
          hariciSesUrl: hariciTrSes.url,
          hariciSesAdi: hariciTrSes.name,
          hariciSesIsHls: hariciTrSes.isHls,
          hariciSesHeaders: hariciTrSes.headers || null,
        }
        : {},
    );
  };
  let isSearching = true;
  let hasPlayerStartedPlaying = false;
  let currentImdbId = String(imdbId || '').trim() || null; // Resolved asynchronously when available
  const roomCtrl = createRoomSyncController({
    roomSync,
    modalContainer,
    modalScope,
    tmdbId,
    isSeries,
    cleanSeriesName,
    getCurrentSeason: () => currentSeason,
    getCurrentEpisode: () => currentEpisode,
    getMovieSimilar: () => movieSimilar,
    getCurrentSeasonsList: () => currentSeasonsList,
    getSeasonEpisodeCount: (s) => getSeasonEpisodeCount(s),
    isRoomModerator: () => isRoomModerator(),
    getRoomSourceDescriptor: () => getRoomSourceDescriptor(),
    getRequiredRoomSource: () => requiredRoomSource,
    setRequiredRoomSource: (v) => { requiredRoomSource = v; },
    applyRequiredRoomSource: () => applyRequiredRoomSource(),
    hasRequiredRoomSource: () => hasRequiredRoomSource(),
    switchEpisodeInPlayer: (s, b) => switchEpisodeInPlayer(s, b),
    oynatmaKonum,
    oynatmaOynuyor,
    oynatmaSarmala,
    oynatmaBaslat,
    oynatmaDurdur,
    isNativeActive: () => nativeOynatma.aktif,
    renderPlayerIcons,
  });
  const {
    applyRemoteRoomPlayback,
    toggleRoomChatPanel,
    renderRoomReactionDock,
    startRoomFinishDecision,
    requestRoomFullscreen,
    renderRoomPlayerHud,
    setupRoomCloudPopover,
  } = roomCtrl;

  function syncMediaPresentation(videoEl = null) {
    const title = getDisplayTitle();
    document.title = title;
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    const artworkPath = posterPath || backdropPath;
    const artworkUrl = artworkPath ? (artworkPath.startsWith('http') ? artworkPath : `https://image.tmdb.org/t/p/w780${artworkPath}`) : '';
    navigator.mediaSession.metadata = new MediaMetadata({
      title,
      artist: isSeries ? `${cleanSeriesName} · Sezon ${currentSeason}, Bölüm ${currentEpisode}` : 'Film',
      album: '',
      artwork: artworkUrl ? [
        { src: artworkUrl, sizes: '342x513', type: 'image/jpeg' },
        { src: artworkUrl, sizes: '780x1170', type: 'image/jpeg' }
      ] : []
    });
    if (videoEl) navigator.mediaSession.playbackState = videoEl.paused ? 'paused' : 'playing';
  }

  function configureMediaSession(videoEl) {
    if (!videoEl || !('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    syncMediaPresentation(videoEl);
    const applyPosition = () => {
      const duration = Number(videoEl.duration);
      const position = Number(videoEl.currentTime);
      if (Number.isFinite(duration) && duration > 0 && Number.isFinite(position)) {
        try { navigator.mediaSession.setPositionState({ duration, position: Math.min(position, duration), playbackRate: videoEl.playbackRate || 1 }); } catch (_) { }
      }
    };
    ['play', 'pause', 'seeked', 'loadedmetadata'].forEach(event => videoEl.addEventListener(event, () => {
      navigator.mediaSession.playbackState = videoEl.paused ? 'paused' : 'playing';
      applyPosition();
    }));
    const bind = (action, handler) => { try { navigator.mediaSession.setActionHandler(action, handler); } catch (_) { } };
    bind('play', () => videoEl.play().catch(() => { }));
    bind('pause', () => videoEl.pause());
    bind('seekbackward', details => { videoEl.currentTime = Math.max(0, videoEl.currentTime - (details.seekOffset || 10)); });
    bind('seekforward', details => { videoEl.currentTime = Math.min(videoEl.duration || Infinity, videoEl.currentTime + (details.seekOffset || 10)); });
    bind('seekto', details => { if (Number.isFinite(details.seekTime)) videoEl.currentTime = details.seekTime; });
    applyPosition();
  }

  syncMediaPresentation();

  if (roomSync) {
    modalScope.on(window, 'cinepulse:decision-room-close-player', event => {
      if (event.detail?.roomCode === roomSync.roomCode) activeModalClose?.({ yonlendirme: false });
    });
  }

  function getSeasonEpisodeCount(sNum) {
    const sObj = currentSeasonsList.find(s => s.season_number === sNum);
    if (sObj && sObj.episode_count) return sObj.episode_count;
    if (currentMaxEpisodes > 0 && sNum === currentSeason) return currentMaxEpisodes;
    return 0;
  }

  function getDisplayTitle() {
    return isSeries
      ? `${cleanSeriesName} • S${currentSeason} B${currentEpisode}`
      : cleanSeriesName;
  }

  function getStreamSafeUrl(srv) {
    if (!srv) return '';
    const toPlayableUrl = (url) => typeof url === 'string' && url.startsWith('/api/')
      ? apiUrl(url)
      : (url || '');
    // DiziSol's native URLs can be extensionless HLS (`/play?id=...`). Route
    // those through the device-local HLS gateway too: it sets the playlist
    // MIME type and rewrites child playlist/segment URLs with required headers.
    if (srv.proxyStreamUrl) return toPlayableUrl(srv.proxyStreamUrl);
    if (typeof srv.getUrl === 'function') {
      try {
        const u = srv.getUrl();
        if (u) return toPlayableUrl(u);
      } catch (_) { }
    }
    return toPlayableUrl(srv.streamUrl || srv.url || srv.originalEmbedUrl || '');
  }

  // Oda üyeleri aynı yayın hattını kullanır. URL'yi paylaşmıyoruz: bazı
  // sağlayıcılar kısa ömürlü veya cihaza bağlı adres üretebiliyor. Bunun yerine
  // sağlayıcı kimliğini gönderip her tarayıcının kendi taramasından aynı hattı
  // seçiyoruz.
  let requiredRoomSource = null;
  function isRoomControllableServer(srv) {
    const streamUrl = getStreamSafeUrl(srv);
    return Boolean(
      srv?.isDirectVideo ||
      srv?.isHls ||
      (streamUrl && !streamUrl.startsWith('magnet:')
        && (streamUrl.includes('.m3u8') || streamUrl.includes('.txt')
          || streamUrl.includes('.mp4') || streamUrl.includes('.mkv')
          || streamUrl.includes('mkv_stream')
          || streamUrl.includes('/torrent/')))
    );
  }

  function getRoomPreferredServerIndex(servers) {
    if (!Array.isArray(servers) || servers.length === 0) return 0;
    // Kalite filtresi varsa otomatik seçim ona göre kayar (liste zaten kalite
    // sıralı olduğundan ilk eşleşen en yüksek kalitedir); ama filtreyle uygun
    // kaynak yoksa oynatma ASLA kırılmasın diye filtresiz geri düşülür.
    const uygun = (s) => kaliteUyar(s, kaliteFiltreDegeri);
    if (!roomSync) {
      const verified = servers.findIndex(s => s.autoPlayable !== false && uygun(s));
      if (verified >= 0) return verified;
      const anyPlayable = servers.findIndex(s => s.autoPlayable !== false);
      return anyPlayable >= 0 ? anyPlayable : 0;
    }
    const directIndex = servers.findIndex(s => isRoomControllableServer(s) && uygun(s));
    if (directIndex >= 0) return directIndex;
    const anyDirect = servers.findIndex(isRoomControllableServer);
    return anyDirect >= 0 ? anyDirect : 0;
  }

  function isRoomModerator() {
    const presence = window.__cinepulseDecisionRoomPresence;
    return !roomSync || !presence || presence.roomCode !== roomSync.roomCode || presence.isHost !== false;
  }

  function requireRoomModerator() {
    if (isRoomModerator()) return true;
    showToast('Bu odada kaynak ve bölüm kontrolü moderatörde.', 'info');
    return false;
  }

  function getRoomSourceDescriptor(srv = activeServers[currentServerIndex]) {
    if (!srv) return null;
    // Moderatörün gerçek yayın adresi de odaya yayınlanır: katılımcının kendi taraması bu
    // kaynağı bulamasa bile (APK ↔ EXE farklı tarama sonucu) doğrudan o adresten oynatır.
    let rawStream = String(srv.rawUrl || srv.originalStreamUrl || srv.streamUrl || srv.url || '').trim();
    let extractedHeaders = null;
    if (/\/api\/(?:hls_proxy|proxy|stream_proxy)\?/i.test(rawStream)) {
      try {
        const parsed = new URL(rawStream, 'http://127.0.0.1');
        const innerUrl = parsed.searchParams.get('url');
        if (innerUrl && /^https?:\/\//i.test(innerUrl)) {
          rawStream = innerUrl.trim();
        }
        const rawHdr = parsed.searchParams.get('headers');
        if (rawHdr) {
          try {
            const parsedHdr = JSON.parse(rawHdr);
            if (parsedHdr && typeof parsedHdr === 'object') extractedHeaders = parsedHdr;
          } catch (_) {}
        }
        const refParam = parsed.searchParams.get('referer');
        if (refParam) {
          extractedHeaders = { ...(extractedHeaders || {}), Referer: refParam };
        }
      } catch (_) {}
    }
    const shareable = /^https?:\/\//i.test(rawStream)
      && !/^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\]|10\.0\.2\.2)/i.test(rawStream)
      && !/\/api\/(?:hls_proxy|proxy|stream_proxy)/i.test(rawStream);
    const mergedHeaders = (srv.headers && typeof srv.headers === 'object')
      ? { ...(extractedHeaders || {}), ...srv.headers }
      : extractedHeaders;
    return {
      category: currentCategory,
      id: String(srv.id || ''),
      provider: String(srv.source || ''),
      name: String(srv.displayName || srv.name || ''),
      quality: String(srv.quality || ''),
      ...(shareable ? {
        streamUrl: rawStream,
        format: String(srv.format || (/\.mp4(\?|$)/i.test(rawStream) ? 'mp4' : 'm3u8')),
        ...(mergedHeaders && Object.keys(mergedHeaders).length ? { headers: mergedHeaders } : {})
      } : {})
    };
  }

  function sourceMatchesRoomDescriptor(srv, descriptor) {
    if (!srv || !descriptor) return false;
    const normalized = value => String(value || '').trim().toLocaleLowerCase('tr-TR');
    // 1) Paylaşılan akış URL'si birebir eşleşiyorsa kesin doğru kaynaktır (Pulse Zirve A ≠ C)
    if (descriptor.streamUrl) {
      const targetBase = String(descriptor.streamUrl).split('?')[0];
      const srvRaw = String(srv.rawUrl || srv.originalStreamUrl || srv.streamUrl || srv.url || '').split('?')[0];
      if (targetBase && srvRaw && targetBase === srvRaw) return true;
    }
    const srvId = normalized(srv.id);
    const targetId = normalized(descriptor.id);
    if (srvId && targetId && srvId === targetId) return true;
    if (srv._fromRoom && descriptor.name && normalized(srv.name) === normalized(descriptor.name)) return true;
    if (sourceReliabilityMatchesDescriptor(srv, descriptor)) return true;
    const srvProvider = normalized(srv.source);
    const targetProvider = normalized(descriptor.provider);
    const srvName = normalized(srv.displayName || srv.name);
    const targetName = normalized(descriptor.name);
    // Aynı sağlayıcının A / B / C gibi farklı akışlarını karıştırma:
    // yalnız ad + sağlayıcı BİREBİR eşleşirse kabul et.
    if (srvName && targetName && srvName === targetName && (!srvProvider || !targetProvider || srvProvider === targetProvider)) {
      return true;
    }
    return false;
  }

  /* ── KAYNAK SÜREKLİLİĞİ YARDIMCILARI ─────────────────────────────────────
     Tercih tarifi, izleme kaydına yazılabilecek kadar KÜÇÜK ve kalıcı
     kimlik taşır: stream id'si (imzalı URL değil), sağlayıcı kodu ve
     kaynak ailesi kod adı. Eşleştirme sırası: aynı id → aynı aile →
     aynı sağlayıcı adı. Böylece "Devam Et" ve bölüm geçişi aynı sağlayıcıyı
     otomatik açar; sağlayıcı o bölümde yoksa mevcut ilk-kaynak davranışı
     aynen korunur (kaynak seç ekranına düşülmez). */
  function kaynakTercihTarifi(srv, kategori = currentCategory) {
    if (!srv) return null;
    let aile = '';
    try { aile = getSourceFamily(srv).alias || ''; } catch (_) { aile = ''; }
    return {
      id: String(srv.id || ''),
      provider: String(srv.source || ''),
      name: String(srv.displayName || srv.name || ''),
      category: kategori === 'subtitled' ? 'subtitled' : 'dubbed',
      aile,
      at: Date.now()
    };
  }

  function kaynakTerciheUyar(srv, tercih) {
    if (!srv || !tercih) return false;
    const normalized = value => String(value || '').trim().toLocaleLowerCase('tr-TR');
    const srvId = normalized(srv.id);
    const targetId = normalized(tercih.id);
    if (srvId && targetId && srvId === targetId) return true;
    let srvAile = '';
    try { srvAile = getSourceFamily(srv).alias || ''; } catch (_) { srvAile = ''; }
    // 'Nexus' tarafsız yutucudur: tanınmayan kaynakları eşleştirmez.
    if (srvAile && tercih.aile && srvAile === tercih.aile && srvAile !== 'Nexus') return true;
    const srvProvider = normalized(srv.source);
    const targetProvider = normalized(tercih.provider);
    if (srvProvider && targetProvider && srvProvider === targetProvider) {
      const srvName = normalized(srv.displayName || srv.name);
      const targetName = normalized(tercih.name);
      return !targetName || !srvName || srvName === targetName;
    }
    return false;
  }

  /** Keşif listesinde tercih edilen sağlayıcıyı arar (önce mevcut kategori). */
  function tercihliKaynakBul() {
    if (!tercihliKaynak) return null;
    const dubbed = categorizedServers.dubbed || [];
    const subtitled = categorizedServers.subtitled || [];
    const sira = currentCategory === 'subtitled'
      ? [['subtitled', subtitled], ['dubbed', dubbed]]
      : [['dubbed', dubbed], ['subtitled', subtitled]];
    for (const [kategori, liste] of sira) {
      for (const srv of liste) {
        if (!srv || srv.autoPlayable === false) continue;
        if (kaynakTerciheUyar(srv, tercihliKaynak)) return { kategori, srv };
      }
    }
    return null;
  }

  /** Tercihli kaynak bulunduysa onu oynatır; bulunamazsa false döner. */
  function tercihliKaynagiBaslat() {
    const bulunan = tercihliKaynakBul();
    if (!bulunan) return false;
    currentCategory = bulunan.kategori;
    activeServers = birlestirilmisKaynaklar();
    const ix = activeServers.indexOf(bulunan.srv);
    currentServerIndex = ix >= 0 ? ix : 0;
    document.getElementById('tab-dubbed')?.classList.toggle('active', currentCategory === 'dubbed');
    document.getElementById('tab-subtitled')?.classList.toggle('active', currentCategory === 'subtitled');
    hasPlayerStartedPlaying = true;
    isSearching = false;
    updateServerPillsEvents();
    updateActiveSourceLabel();
    renderSourcesPopoverList();
    updatePlayerContainer();
    return true;
  }

  /** Tercih bekleme penceresi dolduğunda devreye giren "son çare": mevcut
   *  kategoride (yoksa diğerinde) ilk oynatılabilir hattı başlatır. */
  function ilkUygunKaynagiBaslat() {
    if (hasPlayerStartedPlaying || closed) return false;
    const kategoriler = [currentCategory, currentCategory === 'dubbed' ? 'subtitled' : 'dubbed'];
    for (const kategori of kategoriler) {
      const liste = categorizedServers[kategori] || [];
      const uygun = liste.find(s => s && s.autoPlayable !== false);
      if (!uygun) continue;
      currentCategory = kategori;
      activeServers = birlestirilmisKaynaklar();
      currentServerIndex = Math.max(0, activeServers.indexOf(uygun));
      document.getElementById('tab-dubbed')?.classList.toggle('active', currentCategory === 'dubbed');
      document.getElementById('tab-subtitled')?.classList.toggle('active', currentCategory === 'subtitled');
      hasPlayerStartedPlaying = true;
      isSearching = false;
      updateServerPillsEvents();
      updateActiveSourceLabel();
      renderSourcesPopoverList();
      updatePlayerContainer();
      return true;
    }
    return false;
  }

  function reportRoomSourcesCatalog() {
    if (!roomSync?.roomCode) return;
    const allItems = [];
    const pushList = (list, cat) => {
      for (const s of (list || [])) {
        if (!s || s.failed || s._failed || s._fromRoom) continue;
        const d = getRoomSourceDescriptor(s);
        if (!d) continue;
        allItems.push({ ...d, category: cat });
      }
    };
    pushList(categorizedServers?.dubbed, 'dubbed');
    pushList(categorizedServers?.subtitled, 'subtitled');
    window.dispatchEvent(new CustomEvent('cinepulse:room-sources-report', {
      detail: {
        roomCode: roomSync.roomCode,
        mediaId: roomSync.mediaId,
        mediaType: roomSync.type,
        season: currentSeason,
        episode: currentEpisode,
        sources: allItems.slice(0, 60)
      }
    }));
  }

  function broadcastRoomSource() {
    const source = getRoomSourceDescriptor();
    if (!roomSync?.roomCode || !source) return;
    const video = modalContainer.querySelector('#hls-video-player');
    if (isRoomModerator()) {
      window.dispatchEvent(new CustomEvent('cinepulse:room-source-select', {
        detail: {
          roomCode: roomSync.roomCode,
          source,
          hostReady: true,
          autoStart: true
        }
      }));
    }
    window.dispatchEvent(new CustomEvent('cinepulse:player-sync', {
      detail: {
        roomCode: roomSync.roomCode,
        mediaId: roomSync.mediaId,
        type: roomSync.type,
        season: currentSeason,
        episode: currentEpisode,
        action: 'source',
        source,
        audioTrack: video?._currentAudioTrack || null,
        settings: { ...roomCtrl.getRoomPlaybackSettings(), volume: video?.volume ?? 1, muted: Boolean(video?.muted) },
        time: Number.isFinite(video?.currentTime) ? video.currentTime : 0,
        playing: Boolean(video && !video.paused),
        issuedAt: Date.now()
      }
    }));
  }

  /** Tüm kaynaklar TEK listede (dublaj + altyazılı birlikte, kendi
   *  etiketleriyle). Ölçülen hata: iki ayrı sekme/liste vardı, sayaçlar
   *  tutmuyordu (3/11) ve listeler örtüşüyordu. Artık tek liste, tek sayaç,
   *  kaynak başında gerçek etiket (kalite • Dublaj/Altyazılı). */
  function birlestirilmisKaynaklar() {
    const d = categorizedServers.dubbed || [];
    const s = categorizedServers.subtitled || [];
    // Kullanıcının dil tercihi ÖNCE gelir (kusursuz dil deneyimi): otomatik
    // seçim pilotu ilk önce seçili dilin havuzunu tarar; tercih edilen dilde
    // uygun hat yoksa diğer dile kendiliğinden kayar.
    return currentCategory === 'subtitled' ? [...s, ...d] : [...d, ...s];
  }

  function applyRequiredRoomSource() {
    if (!roomSync || !requiredRoomSource) return false;
    // Yerel taramada eşleşme yoksa moderatörün paylaştığı doğrudan adresten sentetik kaynak üret.
    if (requiredRoomSource.streamUrl && !hasRequiredRoomSource()) {
      const cat = requiredRoomSource.category === 'subtitled' ? 'subtitled' : 'dubbed';
      const fmt = requiredRoomSource.format || 'm3u8';
      const synth = {
        id: requiredRoomSource.id || `room_${Date.now()}`,
        name: requiredRoomSource.name || 'Moderatör Kaynağı',
        displayName: requiredRoomSource.name || 'Moderatör Kaynağı',
        source: requiredRoomSource.provider || 'Pulse',
        quality: requiredRoomSource.quality || 'HD',
        url: requiredRoomSource.streamUrl,
        streamUrl: requiredRoomSource.streamUrl,
        rawUrl: requiredRoomSource.streamUrl,
        format: fmt,
        isHls: fmt !== 'mp4',
        isDirectVideo: true,
        direct: true,
        oncedenDogrulandi: true,
        autoPlayable: true,
        headers: requiredRoomSource.headers || {},
        requestHeaders: requiredRoomSource.headers || {},
        dublaj: cat === 'dubbed',
        isDub: cat === 'dubbed',
        _fromRoom: true
      };
      categorizedServers = {
        dubbed: (categorizedServers.dubbed || []).filter(s => !(s && s._fromRoom)),
        subtitled: (categorizedServers.subtitled || []).filter(s => !(s && s._fromRoom)),
      };
      categorizedServers[cat] = [synth, ...(categorizedServers[cat] || [])];
    }
    const categories = [requiredRoomSource.category, 'dubbed', 'subtitled']
      .filter((category, index, all) => (category === 'dubbed' || category === 'subtitled') && all.indexOf(category) === index);
    for (const category of categories) {
      const servers = categorizedServers[category] || [];
      const index = servers.findIndex(server => server && !server.failed && !server._failed && sourceMatchesRoomDescriptor(server, requiredRoomSource));
      if (index < 0) continue;
      const matchedServer = servers[index];
      const curSrv = activeServers[currentServerIndex];
      const hasChanged = currentCategory !== category
        || !curSrv
        || Boolean(curSrv.failed || curSrv._failed)
        || !sourceMatchesRoomDescriptor(curSrv, requiredRoomSource)
        || (Boolean(matchedServer._fromRoom) && curSrv !== matchedServer);
      currentCategory = category;
      activeServers = birlestirilmisKaynaklar();
      currentServerIndex = Math.max(0, activeServers.indexOf(matchedServer));
      hasPlayerStartedPlaying = true;
      document.getElementById('tab-dubbed')?.classList.toggle('active', category === 'dubbed');
      document.getElementById('tab-subtitled')?.classList.toggle('active', category === 'subtitled');
      updateServerPillsEvents();
      updateActiveSourceLabel();
      renderSourcesPopoverList();
      if (hasChanged) updatePlayerContainer();
      return hasChanged;
    }
    return false;
  }

  function hasRequiredRoomSource() {
    if (!requiredRoomSource) return false;
    return ['dubbed', 'subtitled'].some(category =>
      (categorizedServers[category] || []).some(server => server && !server.failed && sourceMatchesRoomDescriptor(server, requiredRoomSource))
    );
  }

  function updateHeroMetaUI() {
    const genresEl = document.getElementById('dizisol-genre-chips');
    if (genresEl && Array.isArray(mediaGenres) && mediaGenres.length > 0) {
      genresEl.innerHTML = mediaGenres.map(g => `<span class="dizisol-genre-chip">${g}</span>`).join('');
    }
    const overviewEl = document.getElementById('dizisol-overview');
    if (overviewEl) {
      if (isSeries) {
        if (currentEpisodeOverview) {
          overviewEl.textContent = currentEpisodeOverview;
        }
        // Dizi genel ozeti ayri blokta gosterilir (bolum ozeti kisa olunca kolon bos kalmasin).
        const seriesAboutText = document.getElementById('dizisol-series-about-text');
        if (seriesAboutText && mediaOverview) {
          seriesAboutText.textContent = mediaOverview;
        }
      } else if (mediaOverview) {
        overviewEl.textContent = mediaOverview;
      }
    }
    const epBadge = document.querySelector('.dizisol-ep-badge');
    if (epBadge) {
      if (isSeries) {
        epBadge.textContent = `Sezon ${currentSeason} • Bölüm ${currentEpisode}`;
      } else {
        const runtimeText = movieRuntime ? `${Math.floor(movieRuntime / 60)}s ${movieRuntime % 60}dk` : '';
        const yearText = movieReleaseYear || '';
        epBadge.textContent = ['Film', yearText, runtimeText].filter(Boolean).join(' • ');
      }
    }
  }

  const infoRenderer = createPlayerInfoRenderer({
    isSeries,
    tmdbId,
    cleanSeriesName,
    isOfflinePlayback,
    playerVariant,
    TMDB_API_KEY,
    modalContainer,
    drawerEpisodesCache,
    getCurrentSeason: () => currentSeason,
    getCurrentEpisode: () => currentEpisode,
    getDrawerSeason: () => drawerSeason,
    getBackdropPath: () => backdropPath,
    getCurrentMaxEpisodes: () => currentMaxEpisodes,
    isClosed: () => closed,
    getSeasonEpisodeCount: (s) => getSeasonEpisodeCount(s),
    fetchSeasonEpisodes: (s) => fetchSeasonEpisodes(s),
    switchEpisodeInPlayer: (s, e) => switchEpisodeInPlayer(s, e),
    openPlayerModal,
    renderPlayerIcons,
    getSeriesData: () => ({
      seriesCreators, seriesFirstAirYear, seriesVoteAverage,
      seriesSeasonCount, seriesEpisodeCount, seriesStatus, seriesNetwork, seriesCast,
    }),
    getMovieData: () => ({
      movieDirector, movieRuntime, movieVoteAverage, movieReleaseYear, movieCast,
    }),
    getMovieSimilar: () => movieSimilar,
    getMediaOverview: () => mediaOverview,
    setEpisodeOverview: (v) => { currentEpisodeOverview = v; },
  });
  const {
    renderSeriesSimilarSection,
    renderMovieInfoSection,
    renderYtSidebar,
    updateEpisodeOverview,
    gosterRecapKarti,
  } = infoRenderer;

  function getSourceLabel(srv, index = activeServers.indexOf(srv)) {
    return getAnonymousSourceLabel(srv, activeServers);
  }

  function getActiveServerName() {
    const srv = activeServers[currentServerIndex];
    if (!srv) return isSearching ? 'Kaynak aranıyor...' : 'Kaynak Bulunamadı';
    return getSourceLabel(srv);
  }

  /* Tarama satırları akarken activeServers yeniden kurulur; torrent oynarken
     liste yenilenirse akış kaynaktan kopuyordu (+35 sn'de invalid-handle,
     2026-10-26) → index'i torrent satırına geri çeker. */
  function torrentIndexeYapis(liste) {
    if (!torrentCanli) return -1;
    const ix = liste.findIndex(x => x.streamUrl === torrentCanli.url);
    if (ix >= 0) currentServerIndex = ix;
    return ix;
  }

  const nativeSeasonFetchInFlight = new Set();
  let lastNativeSyncSig = '';

  function syncNativeKaynakDurumu() {
    if (closed || !nativeOynaticiVar()) return;
    try {
      const dubbedList = Array.isArray(categorizedServers?.dubbed) ? categorizedServers.dubbed : [];
      const subtitledList = Array.isArray(categorizedServers?.subtitled) ? categorizedServers.subtitled : [];
      const aktifSrv = activeServers[currentServerIndex] || null;
      const aktifKaynak = aktifSrv ? getSourceLabel(aktifSrv, currentServerIndex) : '';
      const bastaMi = !isSeries || isOfflinePlayback || (currentSeason <= 1 && currentEpisode <= 1);
      const bolumSayisi = isSeries ? getSeasonEpisodeCount(currentSeason) : 0;
      const sonrakiSezon = isSeries && currentSeasonsList.some(x => Number(x.season_number) === currentSeason + 1);
      const sondaMi = !isSeries || isOfflinePlayback || (bolumSayisi > 0 && currentEpisode >= bolumSayisi && !sonrakiSezon);
      const kaynaklar = [];
      dubbedList.forEach((s, idx) => {
        if (!s) return;
        kaynaklar.push({
          index: idx,
          kategori: 'dubbed',
          ad: getSourceLabel(s, idx),
          kalite: String(s.quality || s.kalite || ''),
          aktif: Boolean(aktifSrv && (s === aktifSrv || (currentCategory === 'dubbed' && idx === currentServerIndex)))
        });
      });
      subtitledList.forEach((s, idx) => {
        if (!s) return;
        kaynaklar.push({
          index: idx,
          kategori: 'subtitled',
          ad: getSourceLabel(s, idx),
          kalite: String(s.quality || s.kalite || ''),
          aktif: Boolean(aktifSrv && (s === aktifSrv || (currentCategory === 'subtitled' && idx === currentServerIndex)))
        });
      });
      if (!kaynaklar.length && Array.isArray(activeServers) && activeServers.length) {
        const yedekKat = currentCategory === 'subtitled' ? 'subtitled' : 'dubbed';
        activeServers.forEach((s, idx) => {
          if (!s) return;
          kaynaklar.push({
            index: idx,
            kategori: yedekKat,
            ad: getSourceLabel(s, idx),
            kalite: String(s.quality || s.kalite || ''),
            aktif: idx === currentServerIndex
          });
        });
      }
      const dubAdet = dubbedList.length || kaynaklar.filter(k => k.kategori === 'dubbed').length;
      const subAdet = subtitledList.length || kaynaklar.filter(k => k.kategori === 'subtitled').length;
      const sezonNo = Math.max(1, Number(currentSeason) || 1);
      const bolumNo = Math.max(1, Number(currentEpisode) || 1);
      const sezonlar = isSeries
        ? (Array.isArray(currentSeasonsList) ? currentSeasonsList : [])
          .filter(x => Number(x?.season_number) > 0)
          .map(x => ({
            sezon: Number(x.season_number),
            bolumSayisi: Math.max(1, Number(x.episode_count) || getSeasonEpisodeCount(x.season_number) || 12)
          }))
        : [];
      if (isSeries && !sezonlar.length) {
        sezonlar.push({
          sezon: sezonNo,
          bolumSayisi: Math.max(bolumNo, getSeasonEpisodeCount(sezonNo) || 12)
        });
      }
      const izlenenBolumler = [];
      const bolumDetay = {};
      if (isSeries && tmdbId) {
        for (const sInfo of sezonlar) {
          const sNo = sInfo.sezon;
          const maxB = Math.min(sInfo.bolumSayisi, 200);
          for (let bNo = 1; bNo <= maxB; bNo++) {
            if (isMediaWatched(tmdbId, sNo, bNo)) {
              izlenenBolumler.push(`${sNo}_${bNo}`);
            }
          }
          const cachedEps = drawerEpisodesCache.get(sNo);
          if (Array.isArray(cachedEps)) {
            for (const ep of cachedEps) {
              const eNo = Number(ep?.episode_number);
              if (!eNo) continue;
              const ad = String(ep?.name || '').trim();
              const sure = Number(ep?.runtime) || 0;
              if (ad || sure > 0) {
                bolumDetay[`${sNo}_${eNo}`] = { ad, sure };
              }
            }
          }
        }
        if (!isOfflinePlayback && !drawerEpisodesCache.has(sezonNo) && !nativeSeasonFetchInFlight.has(sezonNo)) {
          nativeSeasonFetchInFlight.add(sezonNo);
          fetchSeasonEpisodes(sezonNo).then(() => {
            if (!closed) syncNativeKaynakDurumu();
          }).catch(() => {});
        }
      }
      const payload = {
        kategori: currentCategory === 'subtitled' ? 'subtitled' : 'dubbed',
        dublajAdet: dubAdet,
        altyaziAdet: subAdet,
        aktifKaynak,
        aktifKalite: String(aktifSrv?.quality || aktifSrv?.kalite || ''),
        aktifIndex: currentServerIndex,
        dizi: Boolean(isSeries),
        sezon: sezonNo,
        bolum: bolumNo,
        sezonlar,
        mevcutIzlendi: Boolean(isWatched),
        izlenenBolumler,
        bolumDetay,
        oncekiVar: !bastaMi,
        sonrakiVar: !sondaMi,
        kaynaklar,
        baslik: cleanSeriesName,
        logoUrl: resolvedLogoUrl || '',
        kalanKaynakAdet: countUntriedAlternativeSources(aktifSrv)
      };
      const sig = JSON.stringify(payload);
      if (sig === lastNativeSyncSig) return;
      lastNativeSyncSig = sig;
      nativeKaynakDurumuGonder(payload);
    } catch (_) { }
  }

  function updateActiveSourceLabel() {
    // Yerel torrent motoru yalnız Torrent satırı oynarken çalışsın; kullanıcı
    // başka kaynağa geçerse indirme arka planda boşuna sürmesin.
    // KANCA (2026-10-26): liste yeniden kuran noktalar akışı torrent'te kalıyorsa
    // index'i torrent satırına çekiyor (torrentIndexeYapis); burada yalnız
    // LISTEDEN TAMAMEN DÜŞEN torrent'in motoru durdurulur.
    if (torrentCanli && !activeServers.some(x => x.streamUrl === torrentCanli.url)) {
      torrentCanli = null;
      torrentMotorDurdur();
    }
    // Tek kaynak sistemi: üst chips rail + akıllı bar aynı state'i paylaşır.
    // Ayrı "Kaynak:" butonu ve popover kaldırıldı — etiket senkronu gerekmez.
    renderCinemaSourcesRail();
    renderDesktopSourcePicker();
    updateServerPillsEvents();
    if (roomSync) renderRoomPlayerHud();
    refreshOfflineDownloadButton();
    updateSourceEmptyGuide();
    refreshVizyonaSplashStatus();
    syncNativeKaynakDurumu();
  }

  // ── Boş durum rehberi ─────────────────────────────────────────────────
  // Kaynak taraması yalnız kısa dizi sağlayıcılarını çözer; başka türde arayüz
  // boş kalır. METİNDE GERÇEK SİTE ADI GEÇMEZ — yalnız kod adları (Dora/Rhea).
  function getSourceEmptyGuideHtml() {
    const kisaDizi = playerVariant === 'short-drama';
    const lines = [kisaDizi
      ? 'Dora ve Rhea bu bölüm için oynatılabilir hat vermedi.'
      : 'Bu içerik türü için kaynak taraması kaldırıldı; yalnız kısa diziler oynatılır.'];
    if (kisaDizi) lines.push('Bölüm numarasını kontrol edip yeniden deneyebilirsin.');
    return `
      <div style="font-weight:700;color:#fbbf24;margin-bottom:.35rem;">Bu içerik için kaynak yanıt vermedi</div>
      <ul style="margin:0 0 .6rem;padding-left:1.1rem;color:#94a3b8;font-size:.76rem;line-height:1.5;text-align:left;">
        ${lines.map((l) => `<li>${l}</li>`).join('')}
      </ul>
      <div style="display:flex;gap:.5rem;justify-content:center;flex-wrap:wrap;">
        <button type="button" id="btn-empty-retry" style="padding:.4rem .9rem;border-radius:.6rem;border:1px solid rgba(148,163,184,.35);background:rgba(148,163,184,.08);color:#cbd5e1;font-size:.76rem;font-weight:700;cursor:pointer;">Tekrar dene</button>
      </div>`;
  }

  function updateSourceEmptyGuide() {
    let el = null;
    try { el = document.getElementById('source-empty-guide'); } catch (_) { }
    if (!el) return;
    // Yalnız tarama tamamen bittiğinde ve HİÇBİR dil kategorisinde kaynak
    // yoksa görünür; aksi halde dil-seçili boş metni (dropdown) yeterlidir.
    const total = (categorizedServers.dubbed || []).length + (categorizedServers.subtitled || []).length;
    const show = !closed && !isSearching && !isDiscoveryActive && total === 0;
    if (!show) {
      if (!el.classList.contains('hidden')) { el.classList.add('hidden'); el.innerHTML = ''; }
      return;
    }
    el.innerHTML = getSourceEmptyGuideHtml();
    el.classList.remove('hidden');
    const retryBtn = el.querySelector('#btn-empty-retry');
    if (retryBtn) retryBtn.onclick = () => { try { startServerDiscovery(); } catch (_) { } };
    // TEK otomatik yenileme (A kararı): modal oturumunun taraması 0 kaynakla
    // bittiyse kullanıcıya dokunmadan 3 sn sonra bir kez daha dene — 503 gibi
    // kısa kesintilerde liste kendiliğinden dolar. İkicial 0'da rehber kalır,
    // DÖNGÜ YOK (bayrak bir daha izin vermez; elle "Tekrar dene" her zaman serbest).
    if (!otomatikYenilemeYapildi) {
      otomatikYenilemeYapildi = true;
      el.insertAdjacentHTML('beforeend', '<div style="font-size:.8rem;opacity:.75;margin-top:.4rem;">🔄 Tek otomatik deneme yapılıyor…</div>');
      setTimeout(() => {
        if (closed) return;
        try { startServerDiscovery(); } catch (_) { }
      }, 3000);
    }
  }

  const offlineDownload = createOfflineDownloadController({
    modalContainer,
    tmdbId,
    cleanSeriesName,
    seriesTitle,
    originalTitle,
    posterPath,
    isSeries,
    getBackdropPath: () => backdropPath,
    getCurrentSeason: () => currentSeason,
    getCurrentEpisode: () => currentEpisode,
    getCurrentCategory: () => currentCategory,
    getActiveServers: () => activeServers,
    getCurrentServerIndex: () => currentServerIndex,
    getCategorizedServers: () => categorizedServers,
    isClosed: () => closed,
    getDisplayTitle,
    getStreamSafeUrl,
    renderPlayerIcons,
    fetchDizisolEpisodeSources,
    resolveDirectStream,
    openPlayerModal,
    videoElemani,
  });
  const {
    refreshOfflineDownloadButton,
    openDownloadModal,
    downloadCurrentMediaDirectly,
  } = offlineDownload;

  function updateCategoryCounts() {
    // Her ses kategorisinin GERÇEK havuz büyüklüğü gösterilir. Eskiden ikisi de
    // "toplam"a eşitleniyordu → kullanıcı "Dublaj 28 / Altyazı 28" görüyor,
    // hangi dilde kaç kaynak olduğunu anlayamıyordu (2026-11-16).
    const dubAdet = categorizedServers.dubbed?.length || 0;
    const subAdet = categorizedServers.subtitled?.length || 0;
    const toplam = dubAdet + subAdet;
    const dubCount = document.getElementById('tab-dubbed-count');
    const subCount = document.getElementById('tab-subtitled-count');
    if (dubCount) dubCount.textContent = String(dubAdet);
    if (subCount) subCount.textContent = String(subAdet);
    const smartAll = document.getElementById('smart-cat-all-count');
    if (smartAll) smartAll.textContent = `(${toplam})`;
    // Detay sayfasındaki kaynak paneli kaldırıldı (kullanıcı 2026-11-14):
    // tarama kartı sayacını artık oynatıcının kendisi besler — açılış
    // perdesindeki "N kaynak bulundu" canlı güncellenir.
    try {
      window.dispatchEvent(new CustomEvent('cp:kaynak-sayac', {
        detail: { adet: toplam, kaynakMi: true }
      }));
    } catch (_) { /* olay kanalı yoksa sessiz */ }
    syncNativeKaynakDurumu();
  }

  // TEK KAYNAK SİSTEMİ: ayrı popover yok. Tüm seçimler akıllı bar + üst chips
  // rail üzerinden yapılır. Eski popover çağrıları akıllı dropdown'a yönlenir.
  function openSmartSourcesDropdown() {
    const dropdown = document.getElementById('smart-sources-dropdown');
    const trigger = document.getElementById('smart-source-trigger');
    const bar = document.getElementById('player-smart-sources-bar');
    if (!dropdown) return;
    renderSmartSourcesBar();
    dropdown.classList.remove('hidden');
    trigger?.classList.add('is-open');
    bar?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function toggleSourcesPopover(forceState) {
    const dropdown = document.getElementById('smart-sources-dropdown');
    if (!dropdown) return;
    const shouldOpen = typeof forceState === 'boolean' ? forceState : dropdown.classList.contains('hidden');
    if (shouldOpen) openSmartSourcesDropdown();
    else {
      dropdown.classList.add('hidden');
      document.getElementById('smart-source-trigger')?.classList.remove('is-open');
    }
    isSourcesPopoverOpen = shouldOpen;
  }

  function switchSourceCategory(nextCategory) {
    if (currentCategory === nextCategory) return;
    if (!requireRoomModerator()) return;
    // BOŞ HAVUZ KORUMASI (kusursuz dil deneyimi): hedef dilde hiç kaynak yoksa
    // oynatma ASLA boş havuza taşınmaz; dürüst uyarı verilir, mevcut yayın
    // akmaya devam eder. (Otomatik düşüş triggerAutoFailover'da zaten var.)
    const hedefHavuz = categorizedServers[nextCategory] || [];
    if (hedefHavuz.length === 0) {
      showToast(nextCategory === 'dubbed'
        ? 'Bu içerikte Türkçe Dublaj yayın bulunamadı — mevcut yayınla devam ediliyor.'
        : 'Bu içerikte Orijinal + Altyazı yayın bulunamadı — mevcut yayınla devam ediliyor.', 'info');
      return;
    }
    currentCategory = nextCategory;
    failoverCountInSession = 0;
    try { localStorage.setItem('cp_preferred_category', nextCategory); } catch (_) { }
    document.getElementById('tab-dubbed')?.classList.toggle('active', nextCategory === 'dubbed');
    document.getElementById('tab-subtitled')?.classList.toggle('active', nextCategory === 'subtitled');
    // KUSURSUZ DİL GEÇİŞİ (kullanıcı 2026-11-14): havuz değişimi yayını BAŞA
    // SARMASIN — mevcut konaklama anını yakala, yeni hattın ilk karesi orada
    // açılsın (hdfilmcehennemi hissi: dil değişir, izlenen yer kaybolmaz).
    try {
      const konak = nativeOynatma.aktif ? oynatmaKonum() : Number(videoElemani()?.currentTime);
      if (Number.isFinite(konak) && konak > 5) {
        initialTime = konak;
        simulatedCurrentTime = konak;
      }
    } catch (_) { /* konum okunamazsa akış yine baştan güvenle açılır */ }
    disposePlayback();
    activeServers = birlestirilmisKaynaklar();
    currentServerIndex = getRoomPreferredServerIndex(activeServers);
    hasPlayerStartedPlaying = activeServers.length > 0;
    updateActiveSourceLabel();
    updatePlayerContainer();
    showToast(nextCategory === 'dubbed' ? '🎙️ Türkçe Dublaj yayınlarına geçildi.' : '💬 Orijinal + Altyazı yayınlarına geçildi.', 'info');
  }

  /* ── DİL DEĞİŞTİR — KUSURSUZ SÜRÜM (kullanıcı 2026-11-14: "dil seçimi
     kusursuz olmalı, hdfilmcehennemi'ye rakip olacağız") ────────────────────
     Sıra hassastır:
       1) Aktif hat ÇİFT SESLİ ise (HLS çoklu ses izleti ya da senkron dublaj
          sesi) dil YERİNDE değişir — video hiç durmaz, reload olmaz;
          hdfilmcehennemi'nin anında dil geçişi hissi buradan gelir.
       2) Değilse hedef dilin havuzuna geçilir ve EN İYİ hat otomatik oynatılır.
       3) Boş havuz koruması switchSourceCategory'dedir; oynatma kırılmaz. */
  function dilDegistir(kat) {
    if (kat !== 'dubbed' && kat !== 'subtitled') return;
    if (kat === currentCategory) return;
    // K1-SCOPE DÜZELTMESİ (2026-11-16 doğrulaması): bu kapanışta `videoEl`
    // BAĞLANTISI YOK (eskiden bare `videoEl` okumaları ReferenceError verip
    // try/catch'e düşüyordu → konak koruması ve 1b dalı hiç çalışmıyordu).
    // Canlı element her zaman videoElemani() ile okunur.
    const vid = videoElemani();
    // 1) HLS çoklu ses izleti: aynı video, anında kanal değişimi.
    try {
      const izler = activeHlsInstance?.audioTracks;
      if (activeHlsInstance && Array.isArray(izler) && izler.length > 1) {
        // TR izi tespiti GERÇEK iz metadata'sından: lang birincil (ISO 'tr'),
        // ad yalnız 'türk/tr/dublaj' sözcükleriyle (Country/Enter gibi yanlış
        // pozitiflere düşülmez).
        const trIdx = izler.findIndex(t => /^tr(-|_|$)/i.test(String(t.lang || ''))
          || /\bt[üu]rk(ç|çe)?\b|\bdublaj\b|^tr$/i.test(String(t.name || '')));
        const hedefIdx = kat === 'dubbed'
          ? trIdx
          : (trIdx >= 0 ? izler.findIndex((t, i) => i !== trIdx) : -1);
        if (hedefIdx >= 0) {
          if (activeHlsInstance.audioTrack === hedefIdx) {
            // Zaten hedef kanaldadır: kanal dokunuşu gereksiz — kategori
            // etiketini eşitle ve bitir (eskiden buradan düşüp boşuna havuz
            // değiştirip yayını yeniden yüklerdi).
            currentCategory = kat;
            try { localStorage.setItem('cp_preferred_category', kat); } catch (_) { }
            document.getElementById('tab-dubbed')?.classList.toggle('active', kat === 'dubbed');
            document.getElementById('tab-subtitled')?.classList.toggle('active', kat === 'subtitled');
            updateActiveSourceLabel();
            return;
          }
          activeHlsInstance.audioTrack = hedefIdx;
          currentCategory = kat;
          try { localStorage.setItem('cp_preferred_category', kat); } catch (_) { }
          document.getElementById('tab-dubbed')?.classList.toggle('active', kat === 'dubbed');
          document.getElementById('tab-subtitled')?.classList.toggle('active', kat === 'subtitled');
          updateActiveSourceLabel();
          showToast(kat === 'dubbed' ? '🎙️ Türkçe Dublaj sesine geçildi.' : '💬 Orijinal sese geçildi.', 'success');
          return;
        }
      }
    } catch (_) { /* izlet okunamadı → havuz yoluna düş */ }
    // 1b) Senkron çift-ses motoru (ayrı dublaj sesi): yerinde geçiş. Motor
    // yalnız ÇİFT SESLİ kaynakta kuruludur (L9012 koşulu) — canlı elementte
    // kanca varsa hat gerçekten çift seslidir.
    try {
      if (vid && typeof vid._setAudioTrack === 'function') {
        vid._setAudioTrack(kat === 'dubbed' ? 'dubbed' : 'original');
        currentCategory = kat;
        try { localStorage.setItem('cp_preferred_category', kat); } catch (_) { }
        document.getElementById('tab-dubbed')?.classList.toggle('active', kat === 'dubbed');
        document.getElementById('tab-subtitled')?.classList.toggle('active', kat === 'subtitled');
        updateActiveSourceLabel();
        showToast(kat === 'dubbed' ? '🎙️ Türkçe Dublaj sesine geçildi.' : '💬 Orijinal sese geçildi.', 'success');
        return;
      }
    } catch (_) { /* motor yok → havuz yoluna düş */ }
    // 2) Tek sesli hat: hedef dilin havuzuna geç, en iyi hat otomatik açılır.
    switchSourceCategory(kat);
  }

  function renderSourcesPopoverList() {
    // Geriye dönük uyumluluk: eski popover listesi artık akıllı bar'dır.
    renderSmartSourcesBar();
  }

  // Alias to prevent any ReferenceError
  const renderSourcesPopoverContent = renderSourcesPopoverList;

  // ── Pulsar: salt-okunur P2P kataloğu (ölçüm: torrent raporu 2026-10-15) ─────
  // Satırlar OYNATILABİLİR kaynak değildir (streamUrl boş). activeServers'a ASLA
  // karışmaz; ayrı bölümde listelenir ve dokunma uygulama içi oynatmadır:
  // masaüstünde uygulama-içi WebTorrent ağ geçidi, Android'de gömülü libtorrent motoru → ExoPlayer.
  // Tarayıcı/tabanlı torrent penceresi kaldırıldı (kullanıcı kuralı 2026-10-25).
  // 🇹🇷 bayrağı altyazı dilidir — "TR Dublaj" diye sunulmaz (satır şablonu öyle gelir).
  const pulsarBosla = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let pulsarOnek = { anahtar: '', satirlar: null };

  // OYNATICI DURUM KATMANI: Android'de WebView <video> asla görünmez (kalıcı
  // gizli). Kaynak bağlanırken/yanmazken ekranda siyah 00:00 kutusu yerine bu
  // dürüst durum yazısı olur — kullanıcı "eski oynatıcı açıldı" sanmasın.
  const playerDurumGoster = (ana, alt = '') => {
    const w = document.getElementById('player-iframe-wrapper');
    if (!w) return;
    let kat = document.getElementById('cp-oyun-durum');
    if (!kat) {
      kat = document.createElement('div');
      kat.id = 'cp-oyun-durum';
      kat.style.cssText = 'position:absolute;inset:0;z-index:60;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:.6rem;background:#020617;color:#e2e8f0;text-align:center;padding:2rem;';
      w.appendChild(kat);
    }
    kat.innerHTML = `<div style="font-size:2rem;">⏳</div><div style="font-weight:700;font-size:1.05rem;">${pulsarBosla(ana)}</div>${alt ? `<div style="font-size:.82rem;color:#94a3b8;max-width:340px;">${pulsarBosla(alt)}</div>` : ''}`;
  };
  const playerDurumGizle = () => { const k = document.getElementById('cp-oyun-durum'); if (k) k.remove(); };

  // Android gömülü motor (libtorrent — gömülü servis modeli):
  // magnet → yerel motorda açılır, yayın 127.0.0.1'den akınca ANA OYNATICIDA
  // (ExoPlayer) sıradan bir satır gibi oynar. Tarayıcı/WebTorrent penceresi
  // Android'de ASLA açılmaz — kullanıcı kuralı.
  var torrentCanli = null; // { magnet, url } — akış bağlanınca dolar (var: updateActiveSourceLabel daha erken çağrılabilir)
  let torrentMasaustuAbort = null;

  const torrentSatiraGec = (url, zorla = false) => {
    const idx = activeServers.findIndex(x => x.streamUrl === url);
    if (idx < 0 || (!zorla && currentServerIndex === idx && hasPlayerStartedPlaying)) return;
    currentServerIndex = idx;
    failoverCountInSession = 0;
    updateActiveSourceLabel();
    renderSmartSourcesBar();
    updatePlayerContainer();
    playerDurumGizle();
  };

  const torrentYedekAc = (magnet, neden = 'Bağlanamadı.', hedefSrv = null) => {
    // KULLANICI KURALI (2026-10-25): tarayıcı/tabanlı torrent penceresi bu
    // uygulamanın HİÇBİR platformunda açılmaz — eski oynatıcı tamamen silindi.
    // Motor yoksa ya da bağlanamadıysa (örn. 1 peer takılması) satır
    // başarısız işaretlenir ve diğer canlı kaynağa otomatik düşülür.
    void magnet;
    if (torrentMasaustuAbort) {
      try { torrentMasaustuAbort.abort(); } catch (_) { }
      torrentMasaustuAbort = null;
    }
    torrentCanli = null;
    try { torrentMotorDurdur(); } catch (_) { }
    const hedef = hedefSrv || activeServers[currentServerIndex];
    if (hedef) {
      hedef.failed = true;
      hedef.failReason = neden;
      if (!isOfflinePlayback) {
        try { rememberFailedSource({ contentKey: getSourceContentKey(), category: currentCategory, source: hedef }); } catch (_) { }
      }
    }
    const ayniDilKalan = (activeServers || []).some((s) => s && s !== hedef && !s.failed && s.autoPlayable !== false);
    const karsiDil = currentCategory === 'dubbed' ? 'subtitled' : 'dubbed';
    const karsiDilKalan = (categorizedServers?.[karsiDil] || []).some((s) => s && s !== hedef && !s.failed && s.autoPlayable !== false);
    if (ayniDilKalan || karsiDilKalan) {
      playerDurumGoster('Torrent eşleri bulunamadığı için hata', `${neden} Sonraki oynatılabilir kaynağa geçiliyor…`);
      showToast('Torrent eşleri bulunamadığı için hata — sonraki kaynağa geçiliyor.', 'error');
      triggerAutoFailover(neden);
      return;
    }
    playerDurumGoster('Torrent eşleri bulunamadığı için hata', `${neden} Başka bir kaynak dene.`);
    showToast('Torrent eşleri bulunamadığı için hata', 'error');
  };

  const torrentMasaustuOynat = async (magnet, hedefSrv = null) => {
    const parsed = extractInfoHash(magnet);
    if (!parsed.ok) {
      torrentYedekAc(magnet, parsed.reason, hedefSrv);
      return;
    }
    if (torrentMasaustuAbort) {
      try { torrentMasaustuAbort.abort(); } catch (_) { }
    }
    const ctrl = new AbortController();
    torrentMasaustuAbort = ctrl;
    playbackScope.add(() => { try { ctrl.abort(); } catch (_) { } });

    torrentCanli = null;
    playerDurumGoster('Torrent bağlanıyor', 'Eşler aranıyor; yayın hazır olunca oynatıcıda başlar…');
    showToast('⏳ Torrent eşleri aranıyor — hazır olunca yayın başlayacak.', 'info');

    let final;
    try {
      final = await pollTorrentStatus(parsed.hash, {
        fileIdx: parsed.fileIdx,
        timeoutMs: 25000,
        stallTimeoutMs: 14000,
        intervalMs: 1500,
        signal: ctrl.signal,
        onUpdate: (st) => {
          if (closed || ctrl.signal.aborted) return;
          playerDurumGoster('Torrent bağlanıyor', `${st.message || 'Eşler aranıyor…'} (${st.peers || 0} eş)`);
        },
      });
    } catch (err) {
      if (!closed && !ctrl.signal.aborted) {
        torrentYedekAc(magnet, err?.message || 'Yerel torrent sunucusuna bağlanılamadı.', hedefSrv);
      }
      return;
    }

    if (closed || ctrl.signal.aborted || final.state === 'cancelled') return;
    if (final.state === 'ready') {
      if (final.playable === false && !final.ffmpegAvailable) {
        torrentYedekAc(magnet, 'Tarayıcı bu torrent biçimini (MKV/HEVC) desteklemiyor.', hedefSrv);
        return;
      }
      let playUrl = '';
      try {
        playUrl = buildPlayUrl(parsed.hash, parsed.fileIdx, {
          transcode: Boolean(final.playable === false && final.ffmpegAvailable),
        });
      } catch (err) {
        torrentYedekAc(magnet, err?.message || 'Yerel akış adresi oluşturulamadı.', hedefSrv);
        return;
      }
      torrentCanli = { magnet, url: playUrl };
      if (hedefSrv) {
        hedefSrv.streamUrl = playUrl;
        hedefSrv.url = playUrl;
        hedefSrv.isDirectVideo = true;
        hedefSrv.isTorrent = true;
        if (final.videoFile) hedefSrv.baslik = final.videoFile;
      } else if (!activeServers.some(x => x.streamUrl === playUrl)) {
        activeServers.push({
          streamUrl: playUrl,
          url: playUrl,
          isDirectVideo: true,
          isTorrent: true,
          kalite: 'auto',
          source: 'Torrent',
          eklentiAdi: 'Torrent',
          baslik: final.videoFile || final.name || 'Torrent yayını',
        });
      }
      const hedefTorrentSrv = hedefSrv || activeServers.find(x => x.streamUrl === playUrl);
      hibritSesUygula(hedefTorrentSrv);
      torrentSatiraGec(playUrl, true);
      showToast(`🔽 Torrent bağlı: ${final.videoFile || final.name || 'yayın'}`, 'success');
      return;
    }
    torrentYedekAc(magnet, final.message || 'Torrent eşleri bulunamadığı için hata', hedefSrv);
  };

  const torrentYerelOynat = (magnet, hedefSrv = null) => {
    torrentCanli = null; // yeni tarama: eski akışın durdurma koruması devre dışı
    let yayindaGeldi = false;
    let ilkDusukPeerZamani = null;
    // YEREL HAT (2026-10-26): kullanıcı torrent'i seçince mevcut normal kanal
    // akmaya devam ediyordu → kullanıcı "yanıt yok" sanıp normal kanala
    // dönüyordu. Tap'la mevcut oynatmayı duraklat; sayfanın görünür durumu
    // yalnız torrent bağlantısına kalsın.
    try { nativeDuraklat(); } catch (_) { }
    playerDurumGoster('Torrent bağlanıyor', 'Parçalar indiriliyor; yayın hazır olunca ExoPlayer ile başlar. (~10-30 sn)');
    showToast('⏳ Torrent motoru açılıyor — parçalar inince yayın bağlanacak.', 'info');
    // Sessiz asılı kalma koruması: 35 sn'de yayın bağlanmazsa sıradaki kaynağa geç.
    const zamanAsimi = setTimeout(() => {
      if (closed || yayindaGeldi || torrentCanli) return;
      torrentYedekAc(magnet, 'Torrent 35 saniyede bağlanamadı (peer bulunamadı).', hedefSrv);
    }, 35000);
    const basladi = torrentMotorBaslat(magnet, (o) => {
      if (closed) return;
      if (o.durum === 'yayinda') {
        if (yayindaGeldi && torrentCanli && torrentCanli.url === o.url) return;
        yayindaGeldi = true;
        clearTimeout(zamanAsimi);
        torrentCanli = { magnet, url: o.url };
        if (hedefSrv) {
          hedefSrv.streamUrl = o.url;
          hedefSrv.url = o.url;
          hedefSrv.isDirectVideo = true;
          hedefSrv.isTorrent = true;
          if (o.ad) hedefSrv.baslik = o.ad;
        } else if (!activeServers.some(x => x.streamUrl === o.url)) {
          activeServers.push({
            streamUrl: o.url,
            url: o.url,
            isDirectVideo: true,
            isTorrent: true,
            kalite: 'auto',
            source: 'Torrent',
            eklentiAdi: 'Torrent',
            baslik: o.ad || 'Torrent yayını'
          });
        }
        const hedefAndroidTorrent = hedefSrv || activeServers.find(x => x.streamUrl === o.url);
        hibritSesUygula(hedefAndroidTorrent);
        torrentSatiraGec(o.url, true);
        showToast(`🔽 Torrent bağlı: ${o.ad || 'dosya'} — ExoPlayer ile oynuyor.`, 'success');
      } else if (o.durum === 'durum' && !yayindaGeldi && !torrentCanli) {
        const peerSayisi = Number(o.peer) || 0;
        const ilerle = Number(o.ilerle) || 0;
        if (peerSayisi <= 1 && ilerle === 0) {
          if (ilkDusukPeerZamani === null) ilkDusukPeerZamani = Date.now();
          else if (Date.now() - ilkDusukPeerZamani >= 18000) {
            clearTimeout(zamanAsimi);
            torrentYedekAc(magnet, `Yeterli eş bulunamadı (${peerSayisi} peer takılması).`, hedefSrv);
          }
        } else {
          ilkDusukPeerZamani = null;
        }
      } else if (o.durum === 'hata' && !torrentCanli) {
        clearTimeout(zamanAsimi);
        torrentYedekAc(magnet, o.mesaj, hedefSrv);
      }
      // 'durum' olayı (hb/peer/ilerle): oynatıcı tamponlaması gösterge için yeterli.
    });
    if (!basladi) { clearTimeout(zamanAsimi); torrentYedekAc(magnet, 'Torrent motoru bu cihazda başlatılamadı.', hedefSrv); }
  };

  const pulsarMagnetAc = (magnet, hedefSrv = null) => {
    const m = String(magnet || '');
    if (!m.startsWith('magnet:')) return;
    if (isP2pAvailable()) {
      if (torrentCanli && torrentCanli.magnet === m) {
        if (hedefSrv) {
          hedefSrv.streamUrl = torrentCanli.url;
          hedefSrv.url = torrentCanli.url;
          hedefSrv.isDirectVideo = true;
        }
        torrentSatiraGec(torrentCanli.url, true);
        return;
      }
      torrentMasaustuOynat(m, hedefSrv);
      return;
    }
    if (torrentMotorVar()) {
      // Aynı torrent zaten akıyor → motoru yeniden başlatmadan satırına geç.
      if (torrentCanli && torrentCanli.magnet === m) {
        if (hedefSrv) {
          hedefSrv.streamUrl = torrentCanli.url;
          hedefSrv.url = torrentCanli.url;
          hedefSrv.isDirectVideo = true;
        }
        torrentSatiraGec(torrentCanli.url, true);
        return;
      }
      torrentYerelOynat(m, hedefSrv);
      return;
    }
    // Mobil/web (motor yok): dürüst mesaj göster ve varsa diğer kaynağa geç.
    torrentYedekAc(m, 'Torrent motoru bu platformda kullanılamıyor (masaüstü veya Android uygulaması gerekir).', hedefSrv);
  };

  const pulsarSatirlariEkle = (listEl) => {
    if (!listEl || !currentImdbId) return; // kimliksiz (imdb'siz) katalog sorulmaz
    const anahtar = `${currentImdbId}|${isSeries ? 'tv' : 'movie'}|${currentSeason}|${currentEpisode}`;
    const sira = (listEl._pulsarSira = (listEl._pulsarSira || 0) + 1);
    const guncelMi = () => listEl._pulsarSira === sira; // dropdown yeniden kurulduysa eski yanıt basılmaz
    const baslikEkle = (metin) => {
      const d = document.createElement('div');
      d.style.cssText = 'padding:0.5rem 0.75rem 0.25rem;font-size:0.68rem;color:#8b93a7;text-transform:uppercase;letter-spacing:0.06em;';
      d.textContent = metin;
      listEl.appendChild(d);
      return d;
    };
    const yaz = (satirlar) => {
      for (const s of satirlar) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'smart-dropdown-item';
        b.innerHTML = `
          <div class="smart-dropdown-item-left">
            <span class="smart-source-dot" style="background:#a78bfa"></span>
            <span class="smart-dropdown-item-name">${pulsarBosla(s.ad)}</span>
          </div>
          <div class="smart-dropdown-item-right"><span class="smart-dropdown-playing">${pulsarBosla(s.aciklama)}</span></div>`;
        b.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          pulsarMagnetAc(s.magnet);
        });
        listEl.appendChild(b);
      }
    };
    if (pulsarOnek.anahtar === anahtar && pulsarOnek.satirlar) {
      if (pulsarOnek.satirlar.length) {
        baslikEkle('⚡ P2P Kataloğu · uygulama içi oynatılır');
        yaz(pulsarOnek.satirlar);
      }
      return;
    }
    const bekleme = baslikEkle('⚡ P2P kataloğu hazırlanıyor…');
    fetchPulsarCatalogRows({ imdbId: currentImdbId, type: isSeries ? 'tv' : 'movie', season: currentSeason, episode: currentEpisode })
      .then((satirlar) => {
        pulsarOnek = { anahtar, satirlar };
        if (!guncelMi()) return;
        bekleme.remove();
        if (!satirlar.length) return; // TR işaretli satır yok → boş bölüm bırakılmaz
        baslikEkle('⚡ P2P Kataloğu · uygulama içi oynatılır');
        yaz(satirlar);
      })
      .catch(() => { if (guncelMi()) bekleme.remove(); });
  };

  // ── Eklenti satırları ──────────────────────────────────────────────────────
  // Sağlayıcı havuzundan ayrık: dropdown'da kendi başlığı altında, satırda
  // EKLENTİNİN ADI görünür. Oynatılabilir satır cihaz oynatıcısında açılır;
  // magnet satırı yerel torrent motorundan ExoPlayer'a bağlanır.
  let addonOnek = { anahtar: '', satirlar: [], aranıyor: false };

  const addonTara = (onbellekSatirlari = []) => {
    // Kimlik anahtarı IMDb'yi de içerir (yol A): ilk tarama currentImdbId
    // çözülmeden önce tmdb ile başlar; TMDB detay yanıtı IMDb'yi getirince
    // (yukarıdaki yeniden-ateşleme) anahtar değişir ve Stremio satırları doğru
    // tt…:S:E anahtarıyla İKİNCİ KEZ istenir — eski 'imdb'siz anahtar' bir daha
    // havuzdan satır sızdırmaz. Nuvio/CloudStream dalları kimlik kapısında
    // zaten tmdb/başlık kullanır, yinelenen TMDB external_ids vuruşu olmaz.
    const anahtar = `${tmdbId}|${isSeries ? 'tv' : 'movie'}|${currentSeason}|${currentEpisode}|${currentImdbId || ''}`;
    if (addonOnek.anahtar === anahtar && (addonOnek.aranıyor || addonOnek.satirlar.length)) return;
    // Önbellek tohumu: tarama yine koşar; gelen satırlar streamUrl dedup'una
    // takılır — önbellekten olanlar ÜST ÜSTE EKLENMEZ (kullanıcı 2026-10-29).
    addonOnek = { anahtar, satirlar: (Array.isArray(onbellekSatirlari) ? onbellekSatirlari : []).slice(0, 40), aranıyor: true };
    eklentilerdeAra(
      { tur: isSeries ? 'series' : 'movie', imdbId: currentImdbId || '', tmdbId, sezon: currentSeason, bolum: currentEpisode, baslik: seriesTitle || title || '' },
      (satir) => {
        if (closed || addonOnek.anahtar !== anahtar) return;
        // ADİL DAĞITIM (kullanıcı 2026-10-29: "breaking bad'de gözükmüyor"):
        // düz 40'lık toplam sınırda Comet saniyeler içinde yerleri doldurup
        // yavaş gelen PopWatch/VidBolt satırlarını kapıdan geri çeviriyordu.
        // artık eklenti başına en fazla 12, toplamda 80 satır — her kaynak
        // kendi başlığıyla listede yer bulur.
        if (addonOnek.satirlar.length >= 80) return;
        const _adi = String(satir.eklentiAdi || 'Eklenti');
        let _kac = 0;
        for (const x of addonOnek.satirlar) if (String(x.eklentiAdi || 'Eklenti') === _adi) _kac++;
        if (_kac >= 12) return;
        // KARARLI kimlik: imzalı eklenti URL'leri her taramada yenilenir
        // (`?tok=` döner) — tam streamUrl kıyası tohumdaki satırı yeni sanıp
        // ÜST ÜSTE EKLERDİ (kullanıcı 2026-10-29 şikâyeti). satirKimligi
        // sorguyu soyar; aynı kaynak iki kez giremez.
        if (!addonOnek.satirlar.some(x => satirKimligi(x) === satirKimligi(satir))) {
          addonOnek.satirlar.push(satir);
          renderSmartSourcesBar(); // bölümü canlı tazele (satır satır gelsin)
          // DİL DOĞRULAMA: master okunur; 🇹🇷/ORİJİNAL gerçek duruma göre
          // netleşir, liste yeniden çizilir (kullanıcı 2026-10-29).
          satiriDinle(satir, { oncelik: true }).then((dokum) => {
            if (dokum && !closed && addonOnek.anahtar === anahtar) renderSmartSourcesBar();
          }).catch(() => { });
        }
      }
    ).catch(() => { /* eklenti hataları sessiz: liste kullanıcı denetiminde */ })
      .finally(() => {
        if (addonOnek.anahtar === anahtar) {
          addonOnek.aranıyor = false;
          if (!closed) renderSmartSourcesBar();
        }
      });
  };

  const addonSatirSec = (satir) => {
    if (satir.streamUrl.startsWith('magnet:')) { pulsarMagnetAc(satir.streamUrl); return; }
    let idx = activeServers.findIndex(x => x === satir);
    if (idx < 0) { activeServers.push(satir); idx = activeServers.length - 1; }
    if (currentServerIndex === idx && hasPlayerStartedPlaying) return;
    currentServerIndex = idx;
    failoverCountInSession = 0;
    updateActiveSourceLabel();
    renderSmartSourcesBar();
    updatePlayerContainer();
    showToast(`🔌 ${satir.eklentiAdi} yayınına geçildi.`, 'info');
  };

  const addonSatirlariEkle = (listEl) => {
    if (!listEl) return;
    // addonTara'nın anahtar formülüyle BİREBİR aynı olmalı (imdb dahil) —
    // farklılık olursa bölüm hiç çizilmez (sessiz ölüm).
    const anahtar = `${tmdbId}|${isSeries ? 'tv' : 'movie'}|${currentSeason}|${currentEpisode}|${currentImdbId || ''}`;
    if (addonOnek.anahtar !== anahtar) return; // tarama bu içerik için başlamamış
    if (!addonOnek.aranıyor && !addonOnek.satirlar.length) return; // eklenti yok/boş → başlık bile açılmaz
    const b = document.createElement('div');
    b.style.cssText = 'padding:0.5rem 0.75rem 0.25rem;font-size:0.68rem;color:#8b93a7;text-transform:uppercase;letter-spacing:0.06em;';
    b.textContent = addonOnek.aranıyor && !addonOnek.satirlar.length
      ? '🔌 Eklentiler aranıyor…'
      : `🔌 Eklentiler (${addonOnek.satirlar.length})`;
    listEl.appendChild(b);
    // DUBLAJ ÖNCE (kullanıcı 2026-10-29): kısayol 15'lik dilimde Türkçe
    // dublajlı satırlar başta; geliş sırası kararlı kalır.
    const dublajMi = (x) => (Array.isArray(x.diller) && (x.diller.includes('tr') || x.diller.includes('dual'))) || x.trSes || x.isDual;
    for (const s of [...addonOnek.satirlar].sort((a, b) => (dublajMi(a) ? 0 : 1) - (dublajMi(b) ? 0 : 1)).slice(0, 15)) { // shortcut: ilk 15; liste uzarsa gruplama/arama eklenir
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'smart-dropdown-item';
      const sag = s.streamUrl.startsWith('magnet:') ? 'torrent' : (s.kalite !== 'auto' ? s.kalite : 'yayın');
      btn.innerHTML = `
        <div class="smart-dropdown-item-left">
          <span class="smart-source-dot" style="background:${s.streamUrl.startsWith('magnet:') ? '#a78bfa' : '#22c55e'}"></span>
          <span class="smart-dropdown-item-name">${pulsarBosla(s.eklentiAdi)}</span>
        </div>
        <div class="smart-dropdown-item-right"><span class="smart-dropdown-playing" title="${pulsarBosla(s.baslik)}">${pulsarBosla(sag)}${s.baslik ? ` · ${pulsarBosla(s.baslik.slice(0, 34))}` : ''}</span></div>`;
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        addonSatirSec(s);
      });
      listEl.appendChild(btn);
    }
  };

  /* Kalite çip grubu: her çip o filtrenin göstereceği kaynak sayısını taşır.
     Tıklama → tercihi preferredResolution'a yaz (canlı) + listeyi yeniden çiz. */
  function renderKaliteFiltreCipleri(sayimlar, toplam) {
    const wrap = document.getElementById('kalite-filtre-cipler');
    if (!wrap) return;
    const s = sayimlar || {};
    const cum = {
      hepsi: toplam,
      '4k': (s['4k'] || 0),
      '1080': (s['1080'] || 0) + (s['4k'] || 0),
      '720': (s['720'] || 0) + (s['1080'] || 0) + (s['4k'] || 0)
    };
    const etiket = { hepsi: 'Tümü', '4k': '2160p+', '1080': '1080p+', '720': '720p+' };
    const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    wrap.innerHTML = ['hepsi', '4k', '1080', '720'].map(k => {
      const aktif = kaliteFiltreDegeri === k;
      const n = cum[k] || 0;
      return `<button type="button" class="smart-cat-tab cp-press ${aktif ? 'active' : ''}" data-kalite="${k}" ${n === 0 && k !== 'hepsi' ? 'disabled style="opacity:.4;"' : ''}>
        <span>${etiket[k]}</span>
        <span class="smart-cat-count">${n ? `(${n})` : ''}</span>
      </button>`;
    }).join('');
    wrap.querySelectorAll('.smart-cat-tab[data-kalite]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const k = btn.getAttribute('data-kalite');
        kaliteFiltreDegeri = k;
        try { saveUserSettings({ preferredResolution: k === 'hepsi' ? 'auto' : k }); } catch (_) { }
        renderSmartSourcesBar();
      });
    });
  }

  let desktopSourceListenersBound = false;

  function renderDesktopSourcePicker() {
    const btn = document.getElementById('btn-desktop-source-picker');
    const labelEl = document.getElementById('desktop-source-label');
    const popover = document.getElementById('desktop-source-popover');
    const countEl = document.getElementById('desktop-source-count');
    const listEl = document.getElementById('desktop-source-list');
    if (!btn || !popover || !listEl) return;

    const safeServers = Array.isArray(activeServers) ? activeServers : [];
    const currentSrv = safeServers[currentServerIndex];
    const srvName = currentSrv ? getSourceLabel(currentSrv, currentServerIndex) : (isSearching ? 'Aranıyor…' : 'Kaynak');
    if (labelEl) labelEl.textContent = srvName;
    if (countEl) countEl.textContent = `${safeServers.length} kaynak`;

    const esc = (v) => String(v ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');

    const closePopover = () => {
      popover.classList.add('hidden');
      btn.setAttribute('aria-expanded', 'false');
    };

    if (!safeServers.length) {
      listEl.innerHTML = `<div style="padding:0.75rem;text-align:center;color:#94a3b8;font-size:0.76rem;">${isSearching ? 'Kaynaklar taranıyor…' : 'Bu dilde yayın bulunamadı.'}</div>`;
    } else {
      listEl.innerHTML = safeServers.map((srv, idx) => {
        const isActive = idx === currentServerIndex;
        const isFailed = Boolean(srv?.failed);
        const label = getSourceLabel(srv, idx);
        const meta = sesTipiEtiketi(sesTipiBul(srv, currentCategory)) || String(srv?.quality || srv?.kalite || '').trim();
        return `<button type="button" class="desktop-source-item${isActive ? ' is-active' : ''}${isFailed ? ' is-failed' : ''}" data-desktop-srv-idx="${idx}" role="option" aria-selected="${isActive}">
          <span class="desktop-source-item-main">
            <span class="desktop-source-dot"></span>
            <span class="desktop-source-item-name">${esc(label)}</span>
          </span>
          <span class="desktop-source-item-meta">${esc(meta)}</span>
        </button>`;
      }).join('');

      listEl.querySelectorAll('[data-desktop-srv-idx]').forEach((item) => {
        item.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          closePopover();
          const idx = Number(item.getAttribute('data-desktop-srv-idx'));
          if (!Number.isInteger(idx) || idx < 0 || idx >= safeServers.length || idx === currentServerIndex) return;
          if (!requireRoomModerator()) return;
          if (roomSync && !isRoomControllableServer(activeServers[idx])) {
            showToast('Birlikte izleme için senkronlanabilir doğrudan bir yayın hattı seçin.', 'info');
            return;
          }
          const curT = Number(videoElemani()?.currentTime || 0);
          if (Number.isFinite(curT) && curT > 3) initialTime = curT;
          currentServerIndex = idx;
          failoverCountInSession = 0;
          updateActiveSourceLabel();
          if (hariciOynaticiModuAcik() && await hariciOynaticidaAc(activeServers[idx], { baslangicSn: curT || 0 })) {
            showToast(`${getSourceLabel(activeServers[idx], idx)} harici oynatıcıda açıldı.`, 'info');
            return;
          }
          updatePlayerContainer();
          showToast(`${getSourceLabel(activeServers[idx], idx)} yayınına geçildi.`, 'info');
        });
      });
    }

    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const willOpen = popover.classList.contains('hidden');
      if (willOpen) {
        renderDesktopSourcePicker();
        popover.classList.remove('hidden');
        btn.setAttribute('aria-expanded', 'true');
      } else {
        closePopover();
      }
    };

    if (!desktopSourceListenersBound) {
      desktopSourceListenersBound = true;
      modalScope.on(document, 'click', (e) => {
        const p = document.getElementById('desktop-source-popover');
        const b = document.getElementById('btn-desktop-source-picker');
        if (!p || p.classList.contains('hidden')) return;
        if (!p.contains(e.target) && (!b || !b.contains(e.target))) {
          p.classList.add('hidden');
          b?.setAttribute('aria-expanded', 'false');
        }
      });
      modalScope.on(document, 'keydown', (e) => {
        if (e.key !== 'Escape') return;
        const p = document.getElementById('desktop-source-popover');
        const b = document.getElementById('btn-desktop-source-picker');
        if (p && !p.classList.contains('hidden')) {
          p.classList.add('hidden');
          b?.setAttribute('aria-expanded', 'false');
        }
      });
    }
  }

  function renderSmartSourcesBar() {
    renderDesktopSourcePicker();
    const bar = document.getElementById('player-smart-sources-bar');
    if (!bar) return;

    /* Alternatif hat seçicisi kısa dizi oynatımında da sürekli görünür;
       tarama ilerledikçe dublaj/altyazı havuzlarının ikisi de seçilebilir. */
    bar.style.display = 'flex';

    const closeSmartDropdown = () => {
      const dropdown = document.getElementById('smart-sources-dropdown');
      const trigger = document.getElementById('smart-source-trigger');
      if (dropdown) dropdown.classList.add('hidden');
      if (trigger) trigger.classList.remove('is-open');
      isSourcesPopoverOpen = false;
    };

    const trigger = document.getElementById('smart-source-trigger');
    const nameEl = document.getElementById('smart-source-name');
    const dotEl = document.getElementById('smart-source-dot');
    const prevBtn = document.getElementById('btn-smart-source-prev');
    const nextBtn = document.getElementById('btn-smart-source-next');
    const dropdown = document.getElementById('smart-sources-dropdown');
    const dropdownList = document.getElementById('smart-sources-dropdown-list');
    const dropdownCount = document.getElementById('smart-sources-dropdown-count');

    const currentSrv = activeServers && activeServers[currentServerIndex];
    const srvName = currentSrv ? getSourceLabel(currentSrv) : (isSearching ? 'Aranıyor...' : 'Kaynak Yok');
    const isFailed = Boolean(currentSrv?.failed);

    if (nameEl) nameEl.textContent = srvName;
    if (dotEl) {
      dotEl.className = 'smart-source-dot ' + (currentSrv ? (isFailed ? 'dot-failed' : 'dot-active') : 'dot-ready');
    }

    // Sayaç ve liste AYNI temiz diziden beslenir: bozuk girdi ikisini de
    // aynı anda etkiler, "sayı var ama liste boş" hali oluşamaz.
    const safeServers = Array.isArray(activeServers) ? activeServers : [];
    const escHtml = (v) => String(v ?? '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
    const totalServers = safeServers.length;

    /* ── TÜM KAYNAKLAR AYNI ANDA (kullanıcı isteği, 2026-10-17) ────────────
       Liste artık yalnız seçili kategoriyi değil, Türkçe Dublaj + Türkçe
       Altyazılı havuzunun TAMAMINI tek listede gösterir. Önceden kullanıcı
       "diğer sekmede kaynak var" uyarısını bulup sekmeyi değiştirmek zorunda
       kalıyordu; oysa hangi hattın dublaj hangisinin altyazılı olduğunu
       görmek istiyor. Her satır kendi kategorisiyle işaretlenir. */
    const digerKategori = currentCategory === 'dubbed' ? 'subtitled' : 'dubbed';
    const digerKaynaklar = categorizedServers?.[digerKategori] || [];
    /* SES TİPİ GÖRÜNÜMÜ (kullanıcı isteği 2026-10-17): her satır -dublaj /
       dual / altyazı olarak sınıflanır ve üstteki sekmeler yalnız bu görünümü
       süzer. Dual hatlar iki kategoriye de kopyalandığı için (ciftDilKopyalari)
       aynı hat listede İKİ KEZ görünmesin diye taban kimliğe göre tekilleştirilir;
       oynatma indeksi kendi kategorisinde kaldığı için geçiş bozulmaz. */
    const tabanKimlik = (srv) => String(srv?.id || '').replace(/_(?:xs|xd)$/, '');
    const gorulenIkili = new Set();
    const gorulenObje = new Set();
    const kombineListe = [];
    for (const [kategori, liste] of [[currentCategory, safeServers], [digerKategori, digerKaynaklar]]) {
      (liste || []).forEach((srv, idx) => {
        if (!srv || gorulenObje.has(srv)) return;
        gorulenObje.add(srv);
        const gercekKategori = (srv.category === 'dubbed' || srv.category === 'subtitled') ? srv.category : kategori;
        const baseId = tabanKimlik(srv);
        const hasTwin = (categorizedServers?.dubbed || []).some(s => tabanKimlik(s) === baseId)
          && (categorizedServers?.subtitled || []).some(s => tabanKimlik(s) === baseId);
        // Çift kopyalar (dual) tekilleştirilir — aynı hat iki kez listelenmesin.
        if (hasTwin) {
          const anahtar = `dual|${baseId}`;
          if (gorulenIkili.has(anahtar)) return;
          gorulenIkili.add(anahtar);
        }
        const gercekIdx = safeServers.includes(srv) ? safeServers.indexOf(srv) : idx;
        // Satır DİLİ kaynak nesnesinin kendi kategorisinden okunur (birleşik
        // havuzda etiket çemberi yanlış dili gösterebiliyordu — kusursuz dil
        // deneyimi: ne yazıyorsa O çalar).
        kombineListe.push({ srv, idx: gercekIdx, kategori: gercekKategori, tip: sesTipiBul(srv, gercekKategori) });
      });
    }

    /* ── KALİTE FİLTRESİ (parite #11) ─────────────────────────────────────
       Çipler mevcut seviye sayaçlarını gösterir; tıklama listeyi süzer ve
       tercihi preferredResolution'a yazar. Filtre YALNIZCA görünen listeyi
       etkiler — oynatma indeksi (activeServers) ve otomatik seçim bozulmaz. */
    const hamBoyut = kombineListe.length;
    const { sayimlar } = kaliteFiltrele(kombineListe.map(e => e.srv), 'hepsi');
    renderKaliteFiltreCipleri(sayimlar, hamBoyut);
    const filtreBos = kaliteFiltreDegeri !== 'hepsi' && hamBoyut > 0
      && !kombineListe.some(e => kaliteUyar(e.srv, kaliteFiltreDegeri));
    if (kaliteFiltreDegeri !== 'hepsi') {
      for (let i = kombineListe.length - 1; i >= 0; i--) {
        if (!kaliteUyar(kombineListe[i].srv, kaliteFiltreDegeri)) kombineListe.splice(i, 1);
      }
    }

    if (dropdownCount) dropdownCount.textContent = `${kombineListe.length} Kaynak`;
    const allCountEl = document.getElementById('smart-cat-all-count');
    if (allCountEl) allCountEl.textContent = kombineListe.length ? `(${kombineListe.length})` : '';

    const switchToSmartSource = async (idx) => {
      if (idx === currentServerIndex) return; if (!requireRoomModerator()) return;
      if (roomSync && !isRoomControllableServer(activeServers[idx])) {
        showToast('Birlikte izleme için senkronlanabilir doğrudan bir yayın hattı seçin.', 'info');
        return;
      }
      currentServerIndex = idx;
      failoverCountInSession = 0;
      updateActiveSourceLabel();
      // Harici oynatıcı modu (sihirbaz opt_player_mode): iç oynatıcı yerine
      // sistem oynatıcısında aç. shortcut: ilk otomatik oynatma bu yoldan
      // geçmez — açılışta iç oynatıcı başlar, kullanıcı kaynak değiştirince
      // hariciye geçer.
      if (hariciOynaticiModuAcik() && await hariciOynaticidaAc(activeServers[idx], { baslangicSn: videoElemani()?.currentTime || 0 })) {
        showToast(`📺 ${getSourceLabel(activeServers[idx], idx)} harici oynatıcıda açıldı.`, 'info');
        return;
      }
      updatePlayerContainer();
      showToast(`⚡ ${getSourceLabel(activeServers[idx], idx)} yayınına geçildi.`, 'info');
    };

    /* GÖMÜLÜ HAT ATLAMA (kullanıcı 2026-11-24: iframe yasak). renderPlayerContent
       gömülü hatta "iframe yok" ekranı çizer; bu olay sıradaki doğrudan video
       hattına geçer. Tek seferlik dinleyici — her çizimde yenilenir. */
    try {
      if (!modalContainer.__cpEmbedSkipBound) {
        modalContainer.__cpEmbedSkipBound = true;
        modalContainer.addEventListener('cp-skip-embed', () => {
          const toplam = (activeServers || []).length;
          if (toplam > 1) switchToSmartSource((currentServerIndex + 1) % toplam);
        });
      }
    } catch (_) { }

    const hasMultiple = totalServers > 1 || digerKaynaklar.length > 0;
    // Kombine listede BAŞKA kategoriden bir hatta dokunulursa kategori de
    // onunla birlikte değişir; aksi halde `switchToSmartSource` eski
    // activeServers uzayında yanlış hattı açardı.
    const switchToSmartSourceCross = async (idx, kategori) => {
      if (kategori === currentCategory && activeServers[idx]) { switchToSmartSource(idx); return; }
      if (!requireRoomModerator()) return;
      const secilenSrv = activeServers[idx] || (categorizedServers?.[kategori] || [])[idx];
      if (!secilenSrv) return;
      currentCategory = kategori;
      try { localStorage.setItem('cp_preferred_category', kategori); } catch (_) { }
      activeServers = birlestirilmisKaynaklar();
      const yeniIdx = activeServers.indexOf(secilenSrv);
      currentServerIndex = yeniIdx >= 0 ? yeniIdx : 0;
      failoverCountInSession = 0;
      hasPlayerStartedPlaying = true;
      updateActiveSourceLabel();
      if (hariciOynaticiModuAcik() && await hariciOynaticidaAc(activeServers[currentServerIndex], { baslangicSn: videoElemani()?.currentTime || 0 })) {
        showToast(`📺 ${getSourceLabel(activeServers[currentServerIndex], currentServerIndex)} harici oynatıcıda açıldı.`, 'info');
        return;
      }
      updatePlayerContainer();
      showToast(`${kategori === 'dubbed' ? '🎙️ Türkçe Dublaj' : '💬 Orijinal + Altyazı'} · ${getSourceLabel(activeServers[currentServerIndex], currentServerIndex)} yayınına geçildi.`, 'info');
    };
    if (prevBtn) {
      prevBtn.disabled = !hasMultiple;
      prevBtn.style.opacity = hasMultiple ? '1' : '0.4';
      prevBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!hasMultiple) return;
        const prevIdx = (currentServerIndex - 1 + totalServers) % totalServers;
        switchToSmartSource(prevIdx);
      };
    }

    if (nextBtn) {
      nextBtn.disabled = !hasMultiple;
      nextBtn.style.opacity = hasMultiple ? '1' : '0.4';
      nextBtn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!hasMultiple) return;
        const nextIdx = (currentServerIndex + 1) % totalServers;
        switchToSmartSource(nextIdx);
      };
    }

    if (trigger) {
      trigger.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!dropdown) return;
        const willOpen = dropdown.classList.contains('hidden');
        if (willOpen) {
          // Her açışta güncel veriden yeniden çiz: eski anlık görüntü
          // "sayı var liste boş" takılması yaşatmaz.
          renderSmartSourcesBar();
          dropdown.classList.remove('hidden');
          trigger.classList.add('is-open');
          isSourcesPopoverOpen = true;
        } else {
          closeSmartDropdown();
          isSourcesPopoverOpen = false;
        }
      };
    }

    if (dropdownList) {
      const prevListScroll = dropdownList.scrollTop || 0;
      let fpHedefIdx = -1; // Akış Otopilotu hedefi — activeServers uzayında indeks

      /* ── DİL MENÜSÜ (kullanıcı 2026-11-14: "kullanıcı kaynak seçmekle
         uğraşmamalı; iki seçenek olacak: Türkçe Dublaj / Orijinal ve Altyazı")
         Kaynak seçimi kullanıcıya BIRAKILMAZ: oynatıcı en iyi hattı kendisi
         seçer, takılan hat sessizce sıradakine devreder. Kullanıcının gördüğü
         tek karar dili seçmektir — aşağıdaki iki düğme. Liste altta bilgidir;
         dokunmak zorunda değildir. */
      const dubSayisi = (categorizedServers?.dubbed || []).length;
      const subSayisi = (categorizedServers?.subtitled || []).length;
      const dilDugmesi = (kat, etiket, adet) => `
        <button type="button" data-dil-sec="${kat}" aria-pressed="${currentCategory === kat}"
          style="cursor:pointer;border-radius:999px;padding:0.3rem 0.75rem;font-size:0.72rem;font-weight:600;border:1px solid ${currentCategory === kat ? 'rgba(223,255,118,0.6)' : 'rgba(148,163,184,0.35)'};background:${currentCategory === kat ? 'rgba(223,255,118,0.12)' : 'transparent'};color:${currentCategory === kat ? '#dfff76' : '#94a3b8'};">${etiket}${adet > 0 ? ` <span style="opacity:.75;">(${adet})</span>` : ''}</button>`;
      const dilSatiri = `
        <div style="padding:0.55rem 0.75rem;border-bottom:1px solid rgba(148,163,184,0.15);display:flex;flex-wrap:wrap;gap:0.4rem;align-items:center;">
          <span style="color:#94a3b8;font-size:0.68rem;">Ses:</span>
          ${dilDugmesi('dubbed', '🎙️ Türkçe Dublaj', dubSayisi)}
          ${dilDugmesi('subtitled', '💬 Orijinal + Altyazı', subSayisi)}
          <span style="color:#64748b;font-size:0.62rem;flex:1 1 100%;">Kaynak seçimi otomatiktir — bozulursa sıradaki hatta kendisi geçer.</span>
        </div>`;

      if (kombineListe.length === 0) {
        const otherCat = currentCategory === 'dubbed' ? 'subtitled' : 'dubbed';
        const otherCount = categorizedServers?.[otherCat]?.length || 0;
        const filtreMesaj = (typeof filtreBos !== 'undefined' && filtreBos)
          ? 'Seçili kalite filtresiyle eşleşen kaynak yok.'
          : (isSearching ? 'Yayın kaynakları taranıyor...' : 'Bu dilde kaynak bulunamadı.');
        dropdownList.innerHTML = dilSatiri + `
          <div style="padding: 0.75rem; text-align: center; color: #94a3b8; font-size: 0.76rem;">
            ${filtreMesaj}
            ${(typeof filtreBos !== 'undefined' && filtreBos) ? `
              <button type="button" class="smart-dropdown-item" id="btn-kalite-temizle" style="margin-top: 0.5rem; justify-content: center; width: 100%; border: 1px solid rgba(223, 255, 118,0.3); color: #dfff76;">
                Kalite filtresini temizle (Tümü)
              </button>
            ` : ''}
            ${otherCount > 0 ? `
              <button type="button" class="smart-dropdown-item" id="btn-smart-fallback-cat" style="margin-top: 0.5rem; justify-content: center; width: 100%; border: 1px solid rgba(223, 255, 118,0.3); color: #dfff76;">
                ${otherCat === 'dubbed' ? '🎙️ Türkçe Dublaj hatlarına geç' : '💬 Orijinal + Altyazı hatlarına geç'} (${otherCount})
              </button>
            ` : ''}
          </div>
        `;
        const kTemizle = dropdownList.querySelector('#btn-kalite-temizle');
        if (kTemizle) {
          kTemizle.onclick = (e) => {
            e.preventDefault();
            kaliteFiltreDegeri = 'hepsi';
            try { saveUserSettings({ preferredResolution: 'auto' }); } catch (_) { }
            renderSmartSourcesBar();
          };
        }
        const fbBtn = dropdownList.querySelector('#btn-smart-fallback-cat');
        if (fbBtn) {
          fbBtn.onclick = (e) => {
            e.preventDefault();
            closeSmartDropdown();
            switchSourceCategory(otherCat);
          };
        }
      } else {
        let itemsHtml = '';
        try {
          itemsHtml = kombineListe.map(({ srv, idx, kategori, tip }) => {
            const s = (srv && typeof srv === 'object') ? srv : {};
            const ayniKategori = kategori === currentCategory;
            const isActive = ayniKategori && idx === currentServerIndex;
            const sourceLabel = getSourceLabel(s, idx);
            const srvFailed = Boolean(s.failed);
            const dotClass = isActive ? 'dot-active' : srvFailed ? 'dot-failed' : 'dot-ready';
            // Ses tipi: yerli kaynakta Türkçe dublaj durumu, yabancıda altyazı.
            const kategoriEtiketi = sesTipiEtiketi(tip);
            return `
            <button type="button" class="smart-dropdown-item ${isActive ? 'active' : ''} ${srvFailed ? 'failed' : ''}" data-server-idx="${idx}" data-server-cat="${kategori}">
              <div class="smart-dropdown-item-left">
                <span class="smart-source-dot ${dotClass}"></span>
                <span class="smart-dropdown-item-name">${escHtml(sourceLabel)}</span>
              </div>
              <div class="smart-dropdown-item-right">
                <span class="smart-dropdown-cat ${ayniKategori ? 'is-current' : ''}">${kategoriEtiketi}</span>
                ${isActive ? '<span class="smart-dropdown-playing">Aktif</span>' : ''}
              </div>
            </button>
          `;
          }).join('');
        } catch (_) {
          itemsHtml = '';
        }
        if (!itemsHtml) {
          dropdownList.innerHTML = `
          <div style="padding: 0.75rem; text-align: center; color: #94a3b8; font-size: 0.76rem;">
            Liste hazırlanırken bir sorun oluştu. Kapatıp tekrar açın.
          </div>
        `;
        } else {
          // ⚡ Akış Otopilotu — Netflix tarzı öneri satırı, listenin en üstü.
          // Saf çekirdek (flowPilot.js) burada enjekte edilen sinyallerle
          // koşar: cihaz sıralaması + aile geçmişi + kullanıcı tercihi +
          // gece kuşağı. Catalog satırları activeServers'a hiç karışmaz.
          let otopilotSatiri = '';
          try {
            const fpHavuz = [];
            safeServers.forEach((s, i) => { if (s && !s.failed && !s.isCatalogOnly) fpHavuz.push({ srv: s, i }); });
            if (fpHavuz.length >= 2) {
              const fpDuz = fpHavuz.map(x => x.srv);
              const fpSirali = rankSourcesForDevice(fpDuz, { contentKey: getSourceContentKey(), category: currentCategory || '' });
              const fpN = fpSirali.length;
              const fpSkor = {};
              fpSirali.forEach((s, pos) => {
                const p = fpDuz.indexOf(s);
                if (p >= 0) fpSkor[p] = Math.round(((fpN - 1 - pos) / Math.max(1, fpN - 1)) * 100);
              });
              const fpGuven = {};
              fpDuz.forEach(s => { const a = aileKodu(String((s && s.id) || '')); if (!(a in fpGuven)) fpGuven[a] = zekaGuven(a); });
              const fpSaat = new Date().getHours();
              const fpKarar = akışOtopilotu({
                kaynaklar: fpDuz,
                cihazSkorlari: fpSkor,
                aileGuveni: fpGuven,
                tercih: getFlowPilotTercih(),
                geceKoveti: (fpSaat >= 23 || fpSaat < 7),
                kodekTercih: getCodecTercih(),
                sesTercih: getSesTercih()
              });
              if (fpKarar && fpHavuz[fpKarar.idx]) {
                fpHedefIdx = fpHavuz[fpKarar.idx].i;
                const fpEtiket = getSourceLabel(fpHavuz[fpKarar.idx].srv, fpHedefIdx);
                const fpTercih = getFlowPilotTercih();
                const fpChip = (v, lbl) => `<button type="button" data-fp-tercih="${v}" style="cursor:pointer;border:1px solid ${fpTercih === v ? 'rgba(223,255,118,0.6)' : 'rgba(148,163,184,0.35)'};background:${fpTercih === v ? 'rgba(223,255,118,0.12)' : 'transparent'};color:${fpTercih === v ? '#dfff76' : '#94a3b8'};border-radius:999px;padding:0.1rem 0.5rem;font-size:0.64rem;">${lbl}</button>`;
                // #4: codec/ses tercih çipleri (aynı satırda, aynı desenle).
                const kodekChip = (v, lbl) => `<button type="button" data-fp-kodek="${v}" style="cursor:pointer;border:1px solid ${getCodecTercih() === v ? 'rgba(223,255,118,0.6)' : 'rgba(148,163,184,0.35)'};background:${getCodecTercih() === v ? 'rgba(223,255,118,0.12)' : 'transparent'};color:${getCodecTercih() === v ? '#dfff76' : '#94a3b8'};border-radius:999px;padding:0.1rem 0.5rem;font-size:0.64rem;">${lbl}</button>`;
                const sesChip = (v, lbl) => `<button type="button" data-fp-ses="${v}" style="cursor:pointer;border:1px solid ${getSesTercih() === v ? 'rgba(223,255,118,0.6)' : 'rgba(148,163,184,0.35)'};background:${getSesTercih() === v ? 'rgba(223,255,118,0.12)' : 'transparent'};color:${getSesTercih() === v ? '#dfff76' : '#94a3b8'};border-radius:999px;padding:0.1rem 0.5rem;font-size:0.64rem;">${lbl}</button>`;
                otopilotSatiri = `
                  <div style="padding:0.55rem 0.75rem;border-bottom:1px solid rgba(148,163,184,0.15);display:flex;flex-wrap:wrap;gap:0.45rem;align-items:center;font-size:0.74rem;">
                    <span style="color:#dfff76;font-weight:700;">⚡ Önerilen</span>
                    <span style="color:#e2e8f0;font-weight:600;">${escHtml(fpEtiket)}</span>
                    <span style="color:#94a3b8;flex:1 1 100%;">${escHtml(nedenMetni(fpKarar.nedenler))}</span>
                    <button type="button" id="fp-sec" style="cursor:pointer;border:1px solid rgba(223,255,118,0.5);background:rgba(223,255,118,0.1);color:#dfff76;border-radius:8px;padding:0.2rem 0.6rem;font-size:0.68rem;">Şimdi oynat</button>
                    <details class="cp-adv-sources">
                      <summary>Gelişmiş tercihler</summary>
                      <div class="cp-adv-sources-row">
                        ${fpChip('dub', '🎧 Dublaj')}
                        ${fpChip('altyazi', '💬 Altyazı')}
                        ${fpChip('farketmez', 'Kararsız')}
                        ${kodekChip('h264', '🎬 H.264')}
                        ${kodekChip('hevc', '🎬 H.265')}
                        ${sesChip('51', '🔊 5.1')}
                      </div>
                    </details>
                  </div>`;
              }
            }
          } catch { /* öneri satırı opsiyoneldir — kaynak listesi asla kırılmaz */ }
          dropdownList.innerHTML = dilSatiri + otopilotSatiri + itemsHtml;
        }

        // DİL DÜĞMELERİ: tek dokunuşla ses dili değişir — çift sesli hatlarda
        // YERİNDE (video durmadan), diğerlerinde havuzun en iyi hattı otomatik
        // oynatılır. Kullanıcı kaynakla hiç uğraşmaz (kullanıcı 2026-11-14).
        dropdownList.querySelectorAll('[data-dil-sec]').forEach(dugme => {
          dugme.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const kat = dugme.getAttribute('data-dil-sec');
            if (kat === currentCategory) return;
            closeSmartDropdown();
            dilDegistir(kat);
          });
        });

        dropdownList.querySelectorAll('.smart-dropdown-item[data-server-idx]').forEach(item => {
          item.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            closeSmartDropdown();
            const idx = parseInt(item.getAttribute('data-server-idx'), 10);
            const kategori = item.getAttribute('data-server-cat') || currentCategory;
            switchToSmartSourceCross(idx, kategori);
          });
        });
        // ⚡ Akış Otopilotu bağları: "Şimdi oynat" + tercih çipleri.
        const fpOynatBtn = dropdownList.querySelector('#fp-sec');
        if (fpOynatBtn) {
          fpOynatBtn.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            closeSmartDropdown();
            if (fpHedefIdx >= 0) switchToSmartSource(fpHedefIdx);
          };
        }
        dropdownList.querySelectorAll('[data-fp-tercih]').forEach(chip => {
          chip.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            setFlowPilotTercih(chip.getAttribute('data-fp-tercih'));
            renderSmartSourcesBar(); // satırı yeni tercihle anında yeniden kur
          };
        });
        // #4: codec/ses çipleri — aynı davranış (tercihi yaz, satırı yenile).
        dropdownList.querySelectorAll('[data-fp-kodek]').forEach(chip => {
          chip.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            setCodecTercih(chip.getAttribute('data-fp-kodek'));
            renderSmartSourcesBar();
          };
        });
        dropdownList.querySelectorAll('[data-fp-ses]').forEach(chip => {
          chip.onclick = (e) => {
            e.preventDefault();
            e.stopPropagation();
            setSesTercih(chip.getAttribute('data-fp-ses'));
            renderSmartSourcesBar();
          };
        });
      }
      // Salt-katalog şeridi: gerçek kaynak listesinin altına, ayrı bölüm olarak.
      pulsarSatirlariEkle(dropdownList);
      addonSatirlariEkle(dropdownList);
      dropdownList.scrollTop = prevListScroll;
    }

    if (!bar._hasOutsideClickListener) {
      bar._hasOutsideClickListener = true;
      document.addEventListener('click', (e) => {
        if (!bar.contains(e.target)) {
          closeSmartDropdown();
        }
      });
    }

    renderPlayerIcons(bar);
  }

  const renderCinemaSourcesRail = renderSmartSourcesBar;

  let failoverCountInSession = 0;

  function showInPlayerError(reason = 'Yayın yanıt vermedi') {
    dismissVizyonaSplash(true);
    const wrapper = document.getElementById('player-iframe-wrapper');
    if (!wrapper) return;

    if (activeHlsInstance) {
      try { activeHlsInstance.destroy(); } catch (_) { }
      activeHlsInstance = null;
    }
    if (activeAudioHlsInstance) {
      try { activeAudioHlsInstance.destroy(); } catch (_) { }
      activeAudioHlsInstance = null;
    }
    const currentSrv = activeServers[currentServerIndex];
    if (currentSrv) currentSrv.failed = true;
    let nextIndex = activeServers.findIndex((s, idx) => idx > currentServerIndex && !s.failed);
    if (nextIndex === -1) nextIndex = activeServers.findIndex((s, idx) => idx !== currentServerIndex && !s.failed);
    const hasNext = nextIndex !== -1;
    // Birlikte İzle: moderatör ölü kaynakta asla takılı kalmaz; sıradaki hatta kendiliğinden geçer
    // (yeni kaynak odaya yayınlanır, katılımcılar da otomatik ona geçer).
    if (roomSync && isRoomModerator() && hasNext) {
      window.setTimeout(() => {
        if (closed || activeServers[currentServerIndex] !== currentSrv) return;
        failoverCountInSession = 0;
        currentServerIndex = nextIndex;
        updateActiveSourceLabel();
        updatePlayerContainer();
        showToast('Kaynak yanıt vermedi — sıradaki yayına geçildi.', 'info');
      }, 900);
    }
    const hasSubtitled = currentCategory === 'dubbed' && (categorizedServers.subtitled?.length > 0);

    wrapper.innerHTML = `
      <div class="player-error-view" style="display:flex;align-items:center;justify-content:center;height:100%;text-align:center;padding:2rem;">
        <div class="player-error-card" style="background:rgba(20,24,35,0.94);padding:2rem;border-radius:16px;border:1px solid rgba(255,255,255,0.12);max-width:460px;box-shadow:0 20px 40px rgba(0,0,0,0.6);">
          <i data-lucide="alert-circle" style="width:44px;height:44px;color:#dfff76;margin-bottom:1rem;"></i>
          <h3 style="color:#fff;font-size:1.15rem;margin-bottom:0.5rem;">${getSourceLabel(currentSrv)} Yanıt Vermedi</h3>
          <p style="color:#94a3b8;font-size:0.85rem;line-height:1.5;margin-bottom:1.25rem;">
            ${reason}. Alternatif yayın hatlarından birine geçiş yapabilir veya diğer dildeki kaynakları deneyebilirsiniz.
          </p>
          <div style="display:flex;gap:0.75rem;justify-content:center;flex-wrap:wrap;">
            ${hasNext ? `<button class="btn-primary" id="btn-err-try-next" style="padding:0.55rem 1.1rem;font-size:0.85rem;display:inline-flex;align-items:center;gap:0.4rem;"><i data-lucide="skip-forward" style="width:14px;height:14px"></i> Sıradaki Kaynağa Geç (${getSourceLabel(activeServers[nextIndex], nextIndex)})</button>` : ''}
            <button class="btn-secondary" id="btn-err-open-sources" style="padding:0.55rem 1.1rem;font-size:0.85rem;display:inline-flex;align-items:center;gap:0.4rem;"><i data-lucide="layers" style="width:14px;height:14px"></i> Tüm Kaynaklar (${activeServers.length})</button>
            ${hasSubtitled ? `<button class="btn-secondary" id="btn-err-switch-sub" style="padding:0.55rem 1.1rem;font-size:0.85rem;display:inline-flex;align-items:center;gap:0.4rem;color:#dfff76;"><i data-lucide="message-square" style="width:14px;height:14px"></i> Altyazılıya Geç</button>` : ''}
          </div>
        </div>
      </div>
    `;
    renderPlayerIcons(wrapper);

    document.getElementById('btn-err-try-next')?.addEventListener('click', () => {
      if (hasNext) {
        failoverCountInSession = 0;
        currentServerIndex = nextIndex;
        updateActiveSourceLabel();
        updatePlayerContainer();
      }
    });

    document.getElementById('btn-err-open-sources')?.addEventListener('click', () => {
      openSmartSourcesDropdown();
    });

    document.getElementById('btn-err-switch-sub')?.addEventListener('click', () => {
      failoverCountInSession = 0;
      switchSourceCategory('subtitled');
    });
  }

  function triggerAutoFailover(reason = 'Bağlantı yanıt vermedi') {
    try { (window.__cpLog = window.__cpLog || []).push([Date.now() % 100000, 'FAILOVER', String(reason).slice(0, 70), (activeServers[currentServerIndex]?.displayName || activeServers[currentServerIndex]?.name || '?')]); } catch (_) { }
    if (closed) return;
    // Detay ekranındaki hazır kaynak havuzunda da aynı otomatik yedekleme
    // uygulanır. Eski özel durum yalnızca seçili hattı işaretleyip burada
    // duruyordu; kullanıcı kaynaklar sekmesine dönmeden yedek hatlara geçemiyordu.
    // Zaman aşımı (timeout) kaynaklı otomatik kaynak atlamaları devre dışı
    if (roomSync && !isRoomModerator()) {
      // Katılımcı kendi başına başka hatta ayrılmaz; moderatörün yeni seçimi
      // kısa süre içinde odaya yayılır ve herkes aynı hatta kalır.
      showToast('Moderatör alternatif yayına geçiyor…', 'info');
      return;
    }

    // Kaynak hataları art arda 2,5 sn'den kısa sürede gelebilir (özellikle
    // oynatıcı yükleme aşamasında). Eski zaman kilidi bu durumda mevcut hattı
    // işaretlemeden fonksiyondan çıkıyor ve oynatıcı siyah/yükleniyor ekranda
    // kalıyordu. Her oynatma nesli yalnız bir hata dinleyicisi taşır; HLS
    // hatalarında da aktif instance kontrolü var. Bu yüzden tekrar korumasını
    // zamana değil kaynak durumuna bırakıp her gerçek hatada sıradaki hatta geç.
    // Media3 HTTP hataları "Response code: 503" biçiminde geldiğinden bunlar da
    // artık sessizce bekletilmez.

    const currentSrv = activeServers[currentServerIndex];
    if (!isOfflinePlayback && currentSrv && !currentSrv._genelCozumDenendi && !currentSrv.isTorrent && !currentSrv.requiresVerification) {
      const embedAday = currentSrv.originalEmbedUrl || currentSrv.embedUrl || (!currentSrv.isDirectVideo && !currentSrv.isHls ? currentSrv.url : '');
      if (embedAday && /^https?:\/\//i.test(String(embedAday))) {
        currentSrv._genelCozumDenendi = true;
        genelAkisCoz(String(embedAday), {
          referer: currentSrv.referer || '',
          headers: currentSrv.headers || undefined,
          cache: false,
          timeoutMs: playerVariant === 'short-drama' ? 20000 : 12000
        }).then((cozuldu) => {
          if (closed || activeServers[currentServerIndex] !== currentSrv) return;
          if (cozuldu?.streamUrl) {
            currentSrv.failed = false;
            currentSrv.originalEmbedUrl = currentSrv.originalEmbedUrl || String(embedAday);
            currentSrv.url = cozuldu.streamUrl;
            currentSrv.streamUrl = cozuldu.streamUrl;
            currentSrv.format = cozuldu.format || 'm3u8';
            currentSrv.isHls = currentSrv.format === 'm3u8';
            currentSrv.isDirectVideo = true;
            currentSrv.isIframe = false;
            currentSrv.gomulu = false;
            currentSrv.isPageEmbed = false;
            currentSrv.genelCozuldu = true;
            if (cozuldu.headers && Object.keys(cozuldu.headers).length) {
              currentSrv.headers = { ...(currentSrv.headers || {}), ...cozuldu.headers };
            }
            updateActiveSourceLabel();
            updatePlayerContainer();
            return;
          }
          triggerAutoFailover(reason);
        }).catch(() => {
          if (!closed && activeServers[currentServerIndex] === currentSrv) {
            triggerAutoFailover(reason);
          }
        });
        return;
      }
    }
    if (currentSrv) {
      currentSrv.failed = true;
      currentSrv.failReason = reason;
      if (!isOfflinePlayback) rememberFailedSource({ contentKey: getSourceContentKey(), category: currentCategory, source: currentSrv });
      console.warn(`[PlayerModal] Server failed: ${currentSrv.name} (${reason})`);
    }

    // Allow trying alternative non-failed servers up to 3 times or until activeServers exhausted
    failoverCountInSession++;

    /* ── DİL SINIRINI AŞAN OTOMATİK GEÇİŞ (kullanıcı 2026-11-14) ─────────
       Mevcut dil havuzundaki hatlar tükendiyse diğer dilde (Dublaj ↔
       Orijinal+Altyazı) oynatılabilir hat varsa SESSİZCE oraya geçilir.
       Kullanıcıya soru sorulmaz; yalnız kısa bilgi toast'ı gösterilir.
       Tercih (cp_preferred_category) geri alınabilir olduğu için BURADA
       kalıcılaştırılmaz — geçici düşüş, kullanıcı tercihi değil. */
    const aktifDilHavuzu = categorizedServers?.[currentCategory] || [];
    const anlikHavuzTukendi = !aktifDilHavuzu.some((s) => s && s !== currentSrv && !s.failed && s.autoPlayable !== false);
    if (anlikHavuzTukendi) {
      const dilKarsi = currentCategory === 'dubbed' ? 'subtitled' : 'dubbed';
      const dilHavuz = categorizedServers?.[dilKarsi] || [];
      const dilUygun = dilHavuz.findIndex(s => s && !s.failed && s.autoPlayable !== false);
      if (dilUygun !== -1) {
        currentCategory = dilKarsi;
        activeServers = birlestirilmisKaynaklar();
        currentServerIndex = Math.max(0, activeServers.indexOf(dilHavuz[dilUygun]));
        hasPlayerStartedPlaying = true;
        failoverCountInSession = 0; // yeni dilin kendi bütçesi olsun
        // Konum koruması: dil havuzu düşüşü de izlenen yeri sıfırlamasın.
        try {
          const konak = Number(videoElemani()?.currentTime);
          if (Number.isFinite(konak) && konak > 5) {
            initialTime = konak;
            simulatedCurrentTime = konak;
          }
        } catch (_) { /* okunamazsa baştan açılır */ }
        updateActiveSourceLabel();
        updatePlayerContainer();
        showToast(dilKarsi === 'subtitled'
          ? '⚠️ Dublaj hatları yanıt vermedi — 💬 Orijinal + Altyazı yayınına geçildi.'
          : '⚠️ Altyazı hatları yanıt vermedi — 🎙️ Türkçe Dublaj yayınına geçildi.', 'warning');
        return;
      }
    }

    const maxFailovers = Math.max(3, activeServers.length - 1);
    if (failoverCountInSession > maxFailovers) {
      console.warn('[PlayerModal] Max automatic failover reached. Showing in-player options.');
      showInPlayerError(reason);
      return;
    }

    // Find the next available non-failed server in active category. Sources
    // are priority-sorted, so a manually selected low-priority source may be
    // the last item; wrap to the beginning instead of stranding the viewer on
    // an error screen.
    const isCurrentDirect = Boolean(currentSrv && !currentSrv.isTorrent && (currentSrv.isDirectVideo || currentSrv.isHls || currentSrv.isMkv));
    let nextIndex = -1;
    for (let offset = 1; offset < activeServers.length; offset++) {
      const idx = (currentServerIndex + offset) % activeServers.length;
      const s = activeServers[idx];
      if (!s || s.failed) continue;
      if (isCurrentDirect) {
        const isTor = s.isTorrent || s.id?.includes('torrent') || s.streamUrl?.startsWith('magnet:') || s.streamUrl?.includes('/torrent/');
        if (isTor) continue;
      }
      nextIndex = idx;
      break;
    }
    if (nextIndex !== -1) {
      const nextSrv = activeServers[nextIndex];
      showToast(`⚠️ ${getSourceLabel(currentSrv)} yanıt vermedi. ${getSourceLabel(nextSrv)} deneniyor...`, 'warning');
      currentServerIndex = nextIndex;
      updateActiveSourceLabel();
      updatePlayerContainer();
      return;
    }

    // If no next server yet, but discovery is still actively searching:
    if (isDiscoveryActive) {
      console.log('[PlayerModal] Active server failed but discovery is still running; waiting for incoming streams...');
      if (currentSrv) showToast('⚠️ Seçili hat yanıt vermedi, alternatif hatlar taranıyor...', 'info');
      const wrapper = document.getElementById('player-iframe-wrapper');
      if (wrapper) {
        wrapper.innerHTML = renderVizyonaSplashHTML(null);
        mountVizyonaSplash(null, playbackGeneration);
      }
      // 25 sn içinde yeni hat bağlanmazsa sonsuz spinner yerine hatalı ekran
      // gösterilir (kullanıcı 2026-11-16: dizi bölümlerinde takılı kalıyordu).
      failoverBeklemeKur(reason);
      return;
    }

    // No next server in current category -> show in-player error (do NOT auto-switch tabs silently!)
    showInPlayerError(reason);
  }

  function renderServerPills() {
    if (!activeServers || activeServers.length === 0) {
      return '<div class="server-toolbar-empty" style="color: #64748b; font-size: 0.78rem; padding: 0.2rem 0.6rem; display: inline-flex; align-items: center; gap: 0.4rem;"><span class="server-status-dot dot-amber"></span> Yayın hatları taranıyor...</div>';
    }

    return activeServers.map((srv, idx) => {
      const isActive = idx === currentServerIndex;
      const isFailed = Boolean(srv.failed);
      let statusDot = 'dot-amber';
      if (isFailed) statusDot = 'dot-red';
      else if (isActive) statusDot = 'dot-green';

      const cleanLabel = getSourceLabel(srv, idx);
      const isWebPlatform = !isNativeAndroidApp();
      const isStream = /\.(m3u8|mp4|ts|webm)(\?|$)/i.test(srv.url || '');
      const isEmbed = Boolean(srv.url && !isStream);
      let webBadge = '';
      if (isWebPlatform) {
        if (isEmbed) {
          webBadge = '<span class="server-chip-badge web-ok" title="Webde ve Bridge ile doğrudan açılır">WEB</span>';
        } else {
          webBadge = '<span class="server-chip-badge bridge-req" title="Web Bridge veya doğrudan oynatıcı gerektirebilir">HLS</span>';
        }
      }

      return `
        <button class="server-btn ${isActive ? 'active' : ''} ${isFailed ? 'failed' : ''}" 
                data-index="${idx}" 
                type="button" 
                role="tab" 
                aria-selected="${isActive ? 'true' : 'false'}" 
                title="${cleanLabel}">
          <span class="server-status-dot ${statusDot}"></span>
          <span class="server-name">${cleanLabel}</span>
          ${webBadge}
          <span class="server-quality">${srv.quality || 'Auto'}</span>
        </button>
      `;
    }).join('');
  }

  function altyaziProxyYolu(rawUrl, headers = null) {
    const u = String(rawUrl || '').trim();
    if (!/^https?:\/\//i.test(u)) return u;
    let yol = `/api/subtitles?url=${encodeURIComponent(u)}`;
    if (headers && typeof headers === 'object') {
      const yasak = new Set(['host', 'connection', 'content-length', 'accept-encoding']);
      const temiz = {};
      let ref = '';
      for (const [k, v] of Object.entries(headers)) {
        if (!k || typeof v !== 'string' || !v) continue;
        const lower = k.toLowerCase();
        if (yasak.has(lower)) continue;
        if (lower === 'referer') ref = v;
        temiz[k] = v;
      }
      if (ref) yol += `&ref=${encodeURIComponent(ref)}`;
      if (Object.keys(temiz).length) yol += `&headers=${encodeURIComponent(JSON.stringify(temiz))}`;
    }
    return yol;
  }

  function formatSubtitleTrackSrc(rawSrc, headers = null) {
    let safeSrc = String(rawSrc || '').trim();
    if (!safeSrc) return '';
    if (/^https?:\/\//i.test(safeSrc)) {
      safeSrc = altyaziProxyYolu(safeSrc, headers);
    }
    if (safeSrc.startsWith('/api/')) {
      safeSrc = apiUrl(safeSrc);
    }
    return safeSrc;
  }

  function resolveEffectiveSubtitles(srv) {
    const list = [];
    const isDesktop = window.CinePulseDesktop?.isDesktop === true;
    // Masaüstünde tüm altyazılar (sağlayıcı + OpenSubtitles) attachSubtitleControls
    // içinde nativeAltyazilariHazirla tarafından indirilir, windows-1254 çözülüp
    // WebVTT Blob olarak takılır; ham /api/proxy <track> elemanı bağlanmaz.
    if (isDesktop) return list;

    const kaynakEkle = (sub, fallbackHeaders = null) => {
      const raw = String(sub?.src || sub?.url || sub?.file || '').trim();
      if (!raw) return;
      const lbl = String(sub?.label || sub?.name || sub?.title || 'Altyazı').trim();
      if (/opensubtitles/i.test(lbl) && !/\/api\/subtitles/i.test(raw)) return;
      const proxied = /^https?:\/\//i.test(raw)
        ? altyaziProxyYolu(raw, sub?.headers || fallbackHeaders)
        : raw;
      if (!list.some((x) => x.src === proxied || (x.label && x.label === lbl))) {
        list.push({
          label: lbl || 'Altyazı',
          src: proxied,
          ...(sub?.lang || sub?.language ? { lang: sub.lang || sub.language } : {}),
        });
      }
    };

    // KATMAN 0 — kaynağın KENDİ altyazısı (srv.altyaziUrl / srv.subtitles).
    // /api/subtitles üzerinden başlıkları taşıyıp windows-1254 → UTF-8 ve
    // SRT → WebVTT dönüşümü yapar.
    if (srv?.altyaziUrl && /^https?:\/\//i.test(String(srv.altyaziUrl))) {
      kaynakEkle({ label: 'Kaynak altyazısı (Türkçe)', src: String(srv.altyaziUrl), lang: 'tr' }, srv?.headers || null);
    }
    if (Array.isArray(srv?.subtitles) && srv.subtitles.length > 0) {
      srv.subtitles.forEach((sub) => kaynakEkle(sub, srv?.headers || null));
    }
    const pool = [...(activeServers || []), ...(categorizedServers?.subtitled || []), ...(categorizedServers?.dubbed || [])];
    for (const s of pool) {
      if (Array.isArray(s?.subtitles) && s.subtitles.length > 0) {
        s.subtitles.forEach((sub) => kaynakEkle(sub, s?.headers || null));
      }
    }

    // Always provide OpenSubtitles Turkish WebVTT support for dubbed and direct streams.
    // DİKKAT: Sağlayıcının kendi altyazısı da `/api/subtitles?url=...` proxy'sinden
    // geçer; bu yüzden `url=` taşıyan proxy satırları OpenSubtitles sanılmamalı!
    const cleanMediaTitle = seriesTitle || title || originalTitle || '';
    const subUrl = (type === 'movie')
      ? `/api/subtitles?tmdbId=${tmdbId || ''}&imdbId=${currentImdbId || ''}&title=${encodeURIComponent(cleanMediaTitle)}&type=movie`
      : `/api/subtitles?tmdbId=${tmdbId || ''}&imdbId=${currentImdbId || ''}&title=${encodeURIComponent(cleanMediaTitle)}&season=${currentSeason}&episode=${currentEpisode}&type=tv`;

    const isOpenSubQueryUrl = (src) => {
      const s = String(src || '');
      return s.includes('/api/subtitles') && !/[?&]url=/i.test(s);
    };
    const hasOpenSubTr = list.some(s =>
      ((s.label || '').toLowerCase().includes('opensubtitles') || isOpenSubQueryUrl(s.src)) &&
      !/(?:[?&]dil=en\b|ingiliz|\benglish\b)/i.test(`${s.src || ''} ${s.label || ''}`)
    );
    if (!hasOpenSubTr) {
      list.push({ label: 'OpenSubtitles (Türkçe)', src: subUrl, lang: 'tr' });
    }
    // EN yedeği yalnız gerçek bir OpenSubtitles EN sorgu ucu yoksa eklenir.
    const hasOsEn = list.some(s =>
      ((s.label || '').toLowerCase().includes('opensubtitles') || isOpenSubQueryUrl(s.src)) &&
      /(?:[?&]dil=en\b|ingiliz|\benglish\b)/i.test(`${s.src || ''} ${s.label || ''}`)
    );
    if (!hasOsEn) {
      list.push({ label: 'OpenSubtitles (İngilizce)', src: `${subUrl}&dil=en`, lang: 'en' });
    }

    return list;
  }

  function attachSubtitleControls(videoEl, srv, playbackRun) {
    if (!videoEl) return;

    const subs = resolveEffectiveSubtitles(srv);
    // Sihirbaz "Varsayılan Altyazı Dili" (cp_default_sub_lang): kayıtlı dil varsa
    // eşleşen iz seçilir; eşleşme/ayar yoksa bugünkü davranış aynen (subtitled→0).
    const kayitliDil = (() => { try { return localStorage.getItem('cp_default_sub_lang'); } catch (_) { return null; } })();
    const defaultSubIdx = pickDefaultSubIndex(kayitliDil, subs, currentCategory);

    const initSubtitles = () => {
      try {
        const textTracks = videoEl.textTracks;
        if (textTracks && textTracks.length > 0) {
          for (let i = 0; i < textTracks.length; i++) {
            if (defaultSubIdx >= 0 && i === defaultSubIdx) {
              textTracks[i].mode = 'showing';
            } else {
              textTracks[i].mode = 'disabled';
            }
          }
        }
      } catch (_) { }
    };

    if (videoEl.readyState >= 1) {
      initSubtitles();
    } else {
      videoEl.addEventListener('loadedmetadata', initSubtitles, { once: true });
      videoEl.addEventListener('canplay', initSubtitles, { once: true });
    }

    if (window.CinePulseDesktop?.isDesktop !== true) return;
    videoEl.dataset.cpSubtitleSearch = 'pending';
    nativeAltyazilariHazirla({
      imdbId: currentImdbId,
      tmdbId,
      title: seriesTitle || title || originalTitle || '',
      type: isSeries ? 'tv' : 'movie',
      season: currentSeason,
      episode: currentEpisode
    }, { enFazla: 3, timeoutMs: 6500, srv }).then((altyazilar) => {
      if (
        closed ||
        playbackRun !== playbackGeneration ||
        !videoEl.isConnected ||
        videoEl !== document.getElementById('hls-video-player')
      ) return;

      const tercih = (() => {
        try { return localStorage.getItem('cp_default_sub_lang'); } catch (_) { return null; }
      })();
      const varsayilan = pickDefaultSubIndex(tercih, altyazilar, currentCategory);
      const varsayilanAday = varsayilan >= 0 ? altyazilar[varsayilan] : null;
      const mevcutEtiketler = new Set(
        Array.from(videoEl.querySelectorAll('track')).map((track) => track.label)
      );
      let eklenen = 0;
      for (const [index, altyazi] of altyazilar.entries()) {
        if (!altyazi?.vtt || mevcutEtiketler.has(altyazi.etiket)) continue;
        const url = URL.createObjectURL(new Blob([altyazi.vtt], { type: 'text/vtt;charset=utf-8' }));
        subtitleObjectUrls.add(url);
        const track = document.createElement('track');
        track.kind = 'subtitles';
        track.label = altyazi.etiket || `OpenSubtitles ${altyazi.dil}`;
        track.srclang = altyazi.dil === 'en' ? 'en' : (altyazi.dil === 'tr' ? 'tr' : 'und');
        track.src = url;
        const shouldShow = Boolean(
          varsayilanAday &&
          (altyazi === varsayilanAday || altyazi.etiket === varsayilanAday.etiket)
        );
        if (shouldShow) track.default = true;
        videoEl.appendChild(track);
        try { track.track.mode = shouldShow ? 'showing' : 'disabled'; } catch (_) { }
        eklenen++;
      }
      videoEl.dataset.cpSubtitleSearch = 'done';
      videoEl.dispatchEvent(new CustomEvent('cp-subtitles-ready', { detail: { count: eklenen } }));
      if (!altyazilar.length) {
        showToast('OpenSubtitles altyazısı bulunamadı veya şu an erişilemiyor.', 'info');
      } else if (eklenen > 0) {
        showToast(`${eklenen} OpenSubtitles/kaynak altyazısı hazır.`, 'success');
      }
    }).catch((error) => {
      if (closed || playbackRun !== playbackGeneration) return;
      videoEl.dataset.cpSubtitleSearch = 'error';
      videoEl.dispatchEvent(new CustomEvent('cp-subtitles-ready', { detail: { count: 0 } }));
      console.warn('[PlayerModal] Masaüstü altyazıları yüklenemedi:', error);
    });
  }

  function syncSubtitlesToActivePlayer() {
    const videoEl = document.getElementById('hls-video-player');
    if (!videoEl) return;

    const srv = activeServers[currentServerIndex];
    if (!srv) return;

    const subs = resolveEffectiveSubtitles(srv);
    if (!subs || subs.length === 0) return;

    // Check if tracks are already mounted
    if (videoEl.querySelectorAll('track').length === 0) {
      subs.forEach((sub, idx) => {
        const safeSrc = formatSubtitleTrackSrc(sub.src || sub.url || sub.file, sub.headers || srv?.headers || null);
        if (!safeSrc) return;
        const track = document.createElement('track');
        track.kind = 'subtitles';
        track.label = sub.label || 'Altyazı';
        track.src = safeSrc;
        track.srclang = sub.lang === 'en' ? 'en' : ((sub.label || '').toLowerCase().includes('türk') ? 'tr' : (sub.lang || 'tr'));
        if (currentCategory === 'subtitled' && idx === pickDefaultSubIndex(localStorage.getItem('cp_default_sub_lang'), subs, currentCategory)) track.default = true;
        videoEl.appendChild(track);
      });
    }

    attachSubtitleControls(videoEl, srv, playbackGeneration);
  }

  function renderPlayerContent() {
    if ((isSearching || isDiscoveryActive) && (!activeServers || activeServers.length === 0)) {
      return renderVizyonaSplashHTML(null);
    }

    if (currentCategory === 'dubbed' && (!activeServers || activeServers.length === 0)) {
      return `
        <div class="player-not-found-container">
          <div class="not-found-icon-wrap">
            <i data-lucide="volume-x" style="width: 38px; height: 38px; color: #dfff76;"></i>
          </div>
          <h3>Türkçe Dublaj Henüz Mevcut Değil</h3>
          <p>
            "${cleanSeriesName}" yapımı için resmi veya aktif Türkçe Dublaj akışı bulunamadı. Türkçe Altyazılı yüksek kaliteli (1080p / 4K) kaynaklardan hemen izleyebilirsiniz.
          </p>
          <div style="display: flex; gap: 0.75rem; flex-wrap: wrap; justify-content: center;">
            <button id="btn-switch-subtitled-fallback" class="btn-primary btn-switch-category-fallback">
              <i data-lucide="repeat" style="width: 16px; height: 16px;"></i>
              <span>💬 Orijinal + Altyazı hatlarını aç (${categorizedServers.subtitled?.length || 0} Hat Aktif)</span>
            </button>
            <button id="btn-retry-discovery" class="btn-secondary" style="padding: 0.55rem 1.1rem; border-radius: var(--radius-full); display: inline-flex; align-items: center; gap: 0.4rem;">
              <i data-lucide="refresh-cw" style="width: 14px; height: 14px;"></i>
              <span>Yeniden Tara</span>
            </button>
          </div>
        </div>
      `;
    }

    if (!activeServers || activeServers.length === 0) {
      return `
        <div class="player-not-found-container">
          <div class="not-found-icon-wrap">
            <i data-lucide="video-off" style="width: 38px; height: 38px; color: #ef4444;"></i>
          </div>
          <h3>Aktif Yayın Kaynağı Bulunamadı</h3>
          <p>
            "${cleanSeriesName}" içeriği için seçili sunucularda anlık sinyal alınamadı.
          </p>
          <div style="display: flex; gap: 0.75rem; flex-wrap: wrap; justify-content: center;">
            <button id="btn-retry-discovery" class="btn-primary" style="padding: 0.55rem 1.2rem; border-radius: var(--radius-full); display: inline-flex; align-items: center; gap: 0.4rem;">
              <i data-lucide="refresh-cw" style="width: 15px; height: 15px;"></i>
              <span>Tekrar Tara</span>
            </button>
            <button id="btn-switch-subtitled-fallback" class="btn-secondary" style="padding: 0.55rem 1.1rem; border-radius: var(--radius-full); display: inline-flex; align-items: center; gap: 0.4rem;">
              <i data-lucide="repeat" style="width: 14px; height: 14px;"></i>
              <span>${currentCategory === 'dubbed' ? 'Altyazılıya Geç' : 'Dublaja Geç'}</span>
            </button>
          </div>
        </div>
      `;
    }

    const srv = activeServers[currentServerIndex];
    if (!srv || srv.notFound) {
      return `
        <div class="player-not-found-container">
          <div class="not-found-icon-wrap">
            <i data-lucide="video-off" style="width: 38px; height: 38px; color: #ef4444;"></i>
          </div>
          <h3>${currentCategory === 'dubbed' ? 'Dublaj Sunucularda Bulunamadı' : 'Altyazılı Sunucularda Bulunamadı'}</h3>
          <p>
            "${cleanSeriesName}" içeriği seçili kategorideki aktif depolarda yer almamaktadır.
          </p>
          <div style="display: flex; gap: 0.75rem; flex-wrap: wrap; justify-content: center;">
            <button id="btn-switch-subtitled-fallback" class="btn-primary btn-switch-category-fallback">
              <i data-lucide="repeat" style="width: 16px; height: 16px;"></i>
              <span>${currentCategory === 'dubbed' ? '💬 Türkçe Altyazılı VidAPI & VIP Sunuculara Geç' : '🎙️ Türkçe Dublaj Sunucularına Geç'}</span>
            </button>
            <button id="btn-retry-discovery" class="btn-secondary" style="padding: 0.55rem 1.1rem; border-radius: var(--radius-full); display: inline-flex; align-items: center; gap: 0.4rem;">
              <i data-lucide="refresh-cw" style="width: 14px; height: 14px;"></i>
              <span>Yeniden Tara</span>
            </button>
          </div>
        </div>
      `;
    }

    const isDirectPlayable = Boolean(
      srv.isDirectVideo ||
      srv.isHls ||
      (srv.streamUrl && !srv.streamUrl.startsWith('magnet:') && (
        srv.streamUrl.includes('.m3u8') ||
        srv.streamUrl.includes('.mp4') ||
        srv.streamUrl.includes('.mkv') ||
        srv.streamUrl.includes('/torrent/') ||
        /^https?:\/\/(?:127\.0\.0\.1|localhost):\d+\/(?:f|torrent\/)/i.test(srv.streamUrl)
      ))
    );

    if (isDirectPlayable) {
      hibritSesUygula(srv);
      const streamUrl = getStreamSafeUrl(srv);

      // Dual-Audio Toggle Bar (shown when hybrid dubbed audio is available or torrent stream can attach external TR audio)
      const isSameStream = srv.dubbedAudioUrl && (streamUrl === srv.dubbedAudioUrl);
      const hasDubbedAudio = srv.dubbedAudioUrl && srv.dubbedAudioUrl.length > 5 && !isSameStream;
      const showDualAudioBar = hasDubbedAudio || Boolean(srv.isTorrent && !isNativeAndroidApp());
      const dualAudioBarHTML = showDualAudioBar ? `
        <div class="dual-audio-bar" id="dual-audio-bar">
          <div class="dual-audio-label">
            <i data-lucide="headphones" style="width: 14px; height: 14px; color: #dfff76;"></i>
            <span>Ses Kaynağı:</span>
          </div>
          <div class="dual-audio-toggle">
            <button id="btn-audio-original" class="dual-audio-btn ${(!hasDubbedAudio || currentCategory === 'subtitled') ? 'active' : ''}" title="Orijinal Ses">
              <span>🇬🇧 Orijinal</span>
            </button>
            ${hasDubbedAudio ? `
            <button id="btn-audio-dubbed" class="dual-audio-btn ${currentCategory === 'dubbed' ? 'active' : ''}" title="Türkçe Dublaj Sesi">
              <span>🎙️ TR Dublaj</span>
            </button>` : ''}
            <button id="btn-external-tr-audio" class="dual-audio-btn" title="Harici Türkçe ses dosyası seç">
              <span>📂 Harici TR Ses</span>
            </button>
            <input type="file" id="cp-external-tr-audio-input" accept="audio/*,.mp3,.m4a,.aac,.ogg,.wav,.opus,.m3u8" style="display:none;" />
          </div>
          <span class="dual-audio-source-name" title="${srv.dubbedAudioName || ''}">
            ${hasDubbedAudio ? `Ses: ${srv.dubbedAudioName || 'TR Dublaj'}` : 'Harici TR ses bağlanabilir'}
          </span>
        </div>
      ` : '';

      // Resolve effective subtitles (check current srv, then fallback to any available subtitles in active servers)
      const effectiveSubtitles = resolveEffectiveSubtitles(srv);

      // Default active subtitle index: sihirbaz dil tercihi eşleşirse o iz,
      // eşleşme yoksa bugünkü davranış (subtitled→0 / dubbed→ -1).
      const defaultSubIndex = pickDefaultSubIndex(
        localStorage.getItem('cp_default_sub_lang'),
        effectiveSubtitles,
        currentCategory
      );

      const tracksHTML = effectiveSubtitles.map((sub, idx) => {
        const safeSrc = formatSubtitleTrackSrc(sub.src || sub.url || sub.file, sub.headers || srv?.headers || null);
        if (!safeSrc) return '';
        const isEn = sub.lang === 'en' || /ingiliz|\benglish\b/i.test(sub.label || '');
        return `
          <track 
            kind="subtitles" 
            label="${sub.label || 'Altyazı'}" 
            src="${safeSrc}" 
            srclang="${isEn ? 'en' : 'tr'}" 
            ${idx === defaultSubIndex ? 'default' : ''}>
        `;
      }).join('');

      // Hidden dubbed audio element for dual-audio sync (offscreen, not display:none to allow playback)
      const dubbedAudioHTML = hasDubbedAudio ? `
        <video id="dubbed-audio-source" style="position: absolute; left: -9999px; top: -9999px; width: 1px; height: 1px; opacity: 0; pointer-events: none;" preload="auto"></video>
      ` : '';

      // ANDROID KULLANICI KURALI (2026-10-25, KALICI): cihaz oynatıcı varken
      // WebView oynatıcı DOM'A BİLE GİRMEZ — <video>, alt yazı track'leri, çift
      // ses elemanı ve eski kontrol katmanı hiçbir koşulda çizilmez. Sahne
      // Stremio düzeninde: görüntü native, şerit/ilerleme/menü WebView'de.
      return `
        <div class="direct-video-wrapper" id="direct-video-wrapper">
          <!-- Cinema Ambient Glow Layer (YouTube Style) -->
          <div class="player-ambient-glow" id="player-ambient-glow">
            <canvas id="player-ambient-canvas" class="player-ambient-canvas"></canvas>
          </div>

          ${!nativeOynaticiVar() ? renderVizyonaSplashHTML(srv) : ''}

          ${dualAudioBarHTML}
          <video 
            id="hls-video-player" 
            autoplay 
            playsinline
            webkit-playsinline
            crossorigin="anonymous"
            preload="auto">
            ${tracksHTML}
          </video>
          ${dubbedAudioHTML}
          <!-- Screen Lock / Unlock Overlay Buttons -->
          <button class="custom-screen-lock-btn" id="custom-btn-screen-lock" title="Ekranı Kilitle">
            <i data-lucide="unlock" style="width: 16px; height: 16px;"></i>
          </button>
          <button class="custom-screen-unlock-badge hidden" id="custom-btn-screen-unlock" title="Kilidi Aç">
            <i data-lucide="lock" style="width: 15px; height: 15px; color: #dfff76;"></i>
            <span>Ekran Kilitli • Dokunarak Aç</span>
          </button>

          <!-- Center Click Ripple Animation -->
          <div class="custom-center-play-indicator" id="custom-center-play-indicator">
            <i data-lucide="play" style="width: 32px; height: 32px;"></i>
          </div>

          <!-- Mobile Gesture HUD (Brightness / Volume Visualizer) -->
          <div class="custom-gesture-hud hidden" id="custom-gesture-hud">
            <div class="gesture-hud-icon-wrap" id="gesture-hud-icon-wrap">
              <i data-lucide="sun" id="gesture-hud-icon" style="width: 24px; height: 24px;"></i>
            </div>
            <span class="gesture-hud-text" id="gesture-hud-text">%100</span>
            <div class="gesture-hud-bar">
              <div class="gesture-hud-fill" id="gesture-hud-fill" style="height: 100%;"></div>
            </div>
          </div>

          <!-- Sleep Curtain (Active when sleep timer fires) -->
          <div class="custom-sleep-curtain hidden" id="custom-sleep-curtain">
            <div class="sleep-curtain-box">
              <i data-lucide="moon" style="width: 44px; height: 44px; color: #c084fc;"></i>
              <h3>Uyku Modu Aktif 🌙</h3>
              <p>Zamanlayıcı süresi doldu ve yayın duraklatıldı. Devam etmek için ekrana dokunun.</p>
            </div>
          </div>

          <!-- Skip Intro Button (Appears around 0:10 - 1:30) -->
          <button class="custom-skip-intro-btn hidden" id="custom-btn-skip-intro" title="Jeneriği Atla">
            <i data-lucide="fast-forward" style="width: 15px; height: 15px;"></i>
            <span>İntroyu Atla</span>
          </button>

          <!-- Auto Next Episode Binge Countdown Card (Netflix-Style) -->
          <div class="custom-binge-card hidden" id="custom-binge-card">
            <div class="binge-card-body">
              <span class="binge-card-tag">SONRAKİ BÖLÜM</span>
              <span class="binge-card-title" id="binge-card-title">${cleanSeriesName} • Bölüm ${currentEpisode + 1}</span>
              <span class="binge-card-sub"><b id="binge-sec-num">5</b> saniye içinde başlıyor...</span>
            </div>
            <button class="binge-card-jump-btn" id="binge-card-jump-btn">
              <i data-lucide="play" style="width: 14px; height: 14px;"></i>
              <span>Hemen Geç</span>
            </button>
            <button class="binge-card-close-btn" id="binge-card-close-btn" title="Kapat">
              <i data-lucide="x" style="width: 13px; height: 13px;"></i>
            </button>
          </div>

          <!-- Center Transport Controls Overlay: Rewind 10, Play/Pause, Forward 10 -->
          <div class="custom-center-transport-overlay" id="custom-center-transport">
          </div>

          <!-- Bottom Custom Control Bar: Floating Capsule Player -->
          <div class="custom-player-controls" id="custom-player-controls">
            <!-- Timeline Scrubber -->
            <div class="custom-timeline-container" id="custom-timeline-container">
              <div class="custom-timeline-bg">
                <div class="custom-timeline-buffered" id="custom-timeline-buffered"></div>
                <div class="custom-timeline-played" id="custom-timeline-played"></div>
              </div>
              <div class="custom-timeline-thumb" id="custom-timeline-thumb"></div>
              <div class="custom-timeline-tooltip" id="custom-timeline-tooltip">0:00</div>
            </div>

            <!-- Player tools sit on their own row directly below the timeline. -->
            <div class="custom-controls-row">
              <div class="custom-controls-left-stack">
                <div class="custom-controls-left-time" aria-label="Oynatma süresi">
                  <span class="custom-time-current" id="custom-time-current">00:00</span>
                  <span class="custom-time-separator">/</span>
                  <span class="custom-time-duration" id="custom-time-duration">${nativeOynaticiVar() ? '⏳' : '00:00'}</span>
                </div>
                <div class="custom-controls-transport-row" aria-label="Oynatma kontrolleri">
                  <button class="compact-transport-btn center-transport-btn cp-press" id="custom-btn-rewind-10" title="10 Saniye Geri (←)">
                    <i data-lucide="rotate-ccw" style="width: 13px; height: 13px;"></i><span>10</span>
                  </button>
                  <button class="compact-transport-btn compact-play-btn center-play-pause-btn cp-press" id="custom-btn-play" title="Oynat / Duraklat (Space)">
                    <i data-lucide="pause" id="center-play-icon" style="width: 14px; height: 14px;"></i>
                  </button>
                  <button class="compact-transport-btn center-transport-btn cp-press" id="custom-btn-forward-10" title="10 Saniye İleri (→)">
                    <i data-lucide="rotate-cw" style="width: 13px; height: 13px;"></i><span>10</span>
                  </button>
                </div>
              </div>
              <!-- Center: Glassmorphic Floating Pill Bar -->
              <div class="custom-floating-pill-bar" id="custom-floating-pill-bar">
                <button type="button" class="pill-bar-btn cp-press" id="pill-btn-speed" title="Oynatma Hızı">
                  <i data-lucide="gauge" style="width: 14px; height: 14px;"></i>
                  <span id="pill-speed-label">1x</span>
                </button>
                <button type="button" class="pill-bar-btn cp-press" id="pill-btn-subs" title="Altyazı Seçenekleri">
                  <i data-lucide="captions" style="width: 14px; height: 14px;"></i>
                  <span>Altyazı</span>
                </button>
                <button type="button" class="pill-bar-btn cp-press" id="pill-btn-audio" title="Ses Kanalı (Dublaj / Orijinal)">
                  <i data-lucide="headphones" style="width: 14px; height: 14px;"></i>
                  <span>Ses</span>
                </button>
              </div>

              <!-- Times and playback actions stay on the lower row. -->
              <div class="custom-controls-right-actions">
                <div class="custom-player-time-remaining hidden" id="custom-time-remaining">-00:00</div>
                <div class="custom-time-display hidden" id="custom-time-display">${nativeOynaticiVar() ? '⏳ Cihaz oynatıcıda açılıyor…' : '0:00 / 0:00'}</div>

                <!-- Volume Wrap (Vertical Popover Upwards) -->
                <div class="custom-slider-popup-wrap custom-volume-wrap" id="custom-volume-wrap" title="Ses Seviyesi">
                  <button class="custom-ctrl-btn cp-press" id="custom-btn-volume" title="Ses">
                    <i data-lucide="volume-2" style="width: 20px; height: 20px;"></i>
                  </button>
                  <div class="custom-vertical-slider-popover" id="custom-volume-popover">
                    <span class="custom-slider-val-badge" id="custom-volume-badge">%100</span>
                    <div class="custom-vertical-track-wrap">
                      <input type="range" class="custom-vertical-slider" id="custom-volume-slider" min="0" max="1" step="0.05" value="1" />
                    </div>
                  </div>
                </div>

                <!-- Brightness Wrap (Vertical Popover Upwards) -->
                <div class="custom-slider-popup-wrap custom-brightness-wrap" id="custom-brightness-wrap" title="Parlaklık">
                  <button class="custom-ctrl-btn cp-press" id="custom-btn-brightness" title="Parlaklık">
                    <i data-lucide="sun" style="width: 20px; height: 20px;"></i>
                  </button>
                  <div class="custom-vertical-slider-popover" id="custom-brightness-popover">
                    <span class="custom-slider-val-badge" id="custom-brightness-badge">%100</span>
                    <div class="custom-vertical-track-wrap">
                      <input type="range" class="custom-vertical-slider" id="custom-brightness-slider" min="30" max="150" step="1" value="100" />
                    </div>
                  </div>
                </div>

                <!-- Hidden proxy for subtitles/audio menu trigger -->
                <button class="custom-ctrl-btn hidden" id="custom-btn-subtitles-audio" title="Ses ve Altyazı" style="display:none !important;">
                  <i data-lucide="message-square" style="width: 20px; height: 20px;"></i>
                </button>

                <!-- Fullscreen Button -->
                <button class="custom-ctrl-btn cp-press" id="custom-btn-fullscreen" title="Tam Ekran (F)">
                  <i data-lucide="maximize" style="width: 20px; height: 20px;"></i>
                </button>

                <!-- Three-Dots / Extra Settings Button (⋮) -->
                <button class="custom-ctrl-btn cp-press" id="custom-btn-more" title="Diğer Seçenekler">
                  <i data-lucide="more-vertical" style="width: 18px; height: 18px;"></i>
                </button>
              </div>
            </div>
          </div>

          <!-- Three-Dots Context Menu -->
          <div class="custom-player-menu hidden" id="custom-player-menu">
            <!-- Main View -->
            <div class="custom-menu-view" id="custom-menu-main">
              <!-- Item 1: Oynatma hızı -->
              <div class="custom-menu-item cp-press" id="custom-menu-item-speed">
                <div class="custom-menu-item-icon">
                  <i data-lucide="gauge" style="width: 17px; height: 17px; color: #dfff76;"></i>
                </div>
                <div class="custom-menu-item-body">
                  <span class="custom-menu-item-title">Oynatma Hızı</span>
                  <span class="custom-menu-item-sub" id="custom-menu-active-speed">Normal</span>
                </div>
                <i data-lucide="chevron-right" style="width: 15px; height: 15px; color: #94a3b8;"></i>
              </div>

              <!-- Item 2: Uygulama Zamanlayıcısı -->
              <div class="custom-menu-item cp-press" id="custom-menu-item-sleep-menu">
                <div class="custom-menu-item-icon">
                  <i data-lucide="timer" style="width: 17px; height: 17px; color: #dfff76;"></i>
                </div>
                <div class="custom-menu-item-body">
                  <span class="custom-menu-item-title">Uygulama Zamanlayıcısı</span>
                  <span class="custom-menu-item-sub" id="custom-menu-active-sleep">Kapalı</span>
                </div>
                <i data-lucide="chevron-right" style="width: 15px; height: 15px; color: #94a3b8;"></i>
              </div>

              <!-- Item 3: Pencere içinde pencere -->
              <div class="custom-menu-item cp-press" id="custom-menu-item-pip">
                <div class="custom-menu-item-icon">
                  <i data-lucide="picture-in-picture-2" style="width: 17px; height: 17px; color: #34d399;"></i>
                </div>
                <div class="custom-menu-item-body">
                  <span class="custom-menu-item-title">Pencere içinde pencere</span>
                </div>
              </div>

              <!-- Item 4: Altyazı Stili & Ayarları -->
              <div class="custom-menu-item cp-press" id="custom-menu-item-sub-style">
                <div class="custom-menu-item-icon">
                  <i data-lucide="palette" style="width: 17px; height: 17px; color: #ec4899;"></i>
                </div>
                <div class="custom-menu-item-body">
                  <span class="custom-menu-item-title">Altyazı Stili & Ayarları</span>
                  <span class="custom-menu-item-sub" id="custom-menu-active-sub-style">Özelleştir</span>
                </div>
                <i data-lucide="chevron-right" style="width: 15px; height: 15px; color: #94a3b8;"></i>
              </div>

            </div>

            <!-- Submenu View -->
            <div class="custom-menu-view hidden" id="custom-menu-subview">
              <div class="custom-menu-back-header cp-press" id="custom-menu-back-btn">
                <i data-lucide="chevron-left" style="width: 15px; height: 15px;"></i>
                <span id="custom-menu-subview-title">Geri</span>
              </div>
              <div class="custom-menu-options-list" id="custom-menu-options-list"></div>
            </div>
          </div>

          <!-- Dedicated Audio & Subtitle Popover Modal (Floating directly above Pill Bar) -->
          <div class="custom-audio-sub-popover hidden" id="custom-audio-sub-popover">
            <div class="audio-sub-popover-header">
              <div class="audio-sub-tab-group">
                <button type="button" class="audio-sub-tab-btn cp-press active" id="audio-sub-tab-audio">
                  <i data-lucide="headphones" style="width: 13px; height: 13px;"></i>
                  <span>Dublaj & Ses</span>
                </button>
                <button type="button" class="audio-sub-tab-btn cp-press" id="audio-sub-tab-subs">
                  <i data-lucide="captions" style="width: 13px; height: 13px;"></i>
                  <span>Altyazı</span>
                </button>
              </div>
              <button type="button" class="audio-sub-close-btn cp-press" id="audio-sub-close-btn" title="Kapat">
                <i data-lucide="x" style="width: 14px; height: 14px;"></i>
              </button>
            </div>

            <!-- Content Pane for Audio & Dubbing -->
            <div class="audio-sub-pane" id="audio-sub-pane-audio">
              <div class="audio-sub-section-head">
                <span>YAYIN DİLİ & KANALLAR</span>
              </div>
              <div class="audio-sub-options-list" id="audio-sub-options-audio"></div>
            </div>

            <!-- Content Pane for Subtitles -->
            <div class="audio-sub-pane hidden" id="audio-sub-pane-subs">
              <div class="audio-sub-section-head">
                <span>ALTYAZI SEÇENEKLERİ</span>
              </div>
              <div class="audio-sub-options-list" id="audio-sub-options-subs"></div>
            </div>
          </div>
        </div>
      `;
    }

    const dogrulamaKoprusu = window.CinePulseDesktop?.openVerificationPlayer ? window.CinePulseDesktop : androidDogrulamaKopru();
    if (srv.requiresVerification && dogrulamaKoprusu) {
      return '<div class="native-verification-placeholder" role="status" style="display:grid;place-items:center;height:100%;color:var(--text-muted)">Doğrulama alanı açılıyor…</div>';
    }
    if (srv && !srv.requiresVerification && !srv._genelCozumDenendi && !srv.isTorrent && /^https?:\/\//i.test(srv.url || srv.streamUrl || srv.originalEmbedUrl || '')) {
      return `
        <div class="player-loading-overlay" id="cp-genel-cozucu-loading">
          <div class="player-loader-text" style="text-align:center;max-width:420px;">
            <div class="spinner" style="margin:0 auto .8rem;"></div>
            <h3 style="margin:0 0 .35rem;">Yayın akışı yakalanıyor…</h3>
            <p class="player-loader-sub" style="margin:0;">Oynatıcı akışı ağ trafiğinden çözülüyor</p>
          </div>
        </div>`;
    }
    // ANDROID KULLANICI KURALI (2026-10-25): cihaz oynatıcı (ExoPlayer) varken
    // site sayfası / tarayıcı oynatıcı (iframe·srcdoc) ASLA gösterilmez. Dürüst
    // durum yazılır; sıradaki kaynağa geçiş updatePlayerContainer'daki kapıdan olur.
    if (nativeOynaticiVar()) {
      return `
        <div class="player-loading-overlay">
          <div class="player-loader-text" style="text-align:center;">
            <h3>Bu kaynak cihaz oynatıcısında açılamıyor</h3>
            <p class="player-loader-sub">Site içi (tarayıcı) oynatıcı bu uygulamada kapalı — sıradaki yayın hatına geçiliyor…</p>
          </div>
        </div>`;
    }
    /* IFRAME/SİTE OYNATICI YASAĞI (kullanıcı 2026-11-24: "sadece bizim
       playerımız kullanılmalıydı; iframe var, olmaz böyle — sadece video
       çekilecek"). Tarayıcı içi oynatıcı katmanı artık HİÇ çizilmez: kaynak
       çözülemediyse kullanıcıya dürüst mesaj gösterilir ve otomatik olarak
       sıradaki (doğrudan video) hatta geçilir. */
    return `
      <div class="player-loading-overlay" id="cp-embed-blocked">
        <div class="player-loader-text" style="text-align:center;max-width:420px;">
          <h3 style="margin:0 0 .4rem;">Bu hat gömülü oynatıcı kullanıyor</h3>
          <p class="player-loader-sub" style="margin:0;">CinePulse yalnızca kendi oynatıcısını kullanır — doğrudan video hattına geçiliyor…</p>
        </div>
      </div>
    `;
  }

  function renderFooterNavButtonsHTML() {
    if (!isSeries) return '';

    const currentSeasonEpCount = getSeasonEpisodeCount(currentSeason);
    const hasNextSeason = currentSeasonsList.some(s => s.season_number === currentSeason + 1);

    let nextBtnHTML = '';
    if (currentSeasonEpCount > 0) {
      if (currentEpisode < currentSeasonEpCount) {
        nextBtnHTML = `
          <button id="btn-next-episode" class="btn-primary btn-nav-episode btn-nav-next" data-action="next-ep">
            <span>Sonraki Bölüm (B${currentEpisode + 1})</span>
            <i data-lucide="chevron-right" style="width: 15px; height: 15px;"></i>
          </button>
        `;
      } else if (hasNextSeason) {
        nextBtnHTML = `
          <button id="btn-next-episode" class="btn-primary btn-nav-episode btn-nav-next-season" data-action="next-season">
            <span>Sonraki Sezon (S${currentSeason + 1} B1)</span>
            <i data-lucide="fast-forward" style="width: 15px; height: 15px;"></i>
          </button>
        `;
      } else {
        nextBtnHTML = `
          <span class="badge-series-finished">
            <i data-lucide="check-check" style="width: 14px; height: 14px;"></i>
            <span>Dizi Tamamlandı</span>
          </span>
        `;
      }
    } else {
      // Bölüm sayısı belirsiz (TMDB episode_count 0 / sezon verisi yok):
      // "Dizi Tamamlandı" demek yerine şeffaf bir geçiş düğmesi göster;
      // sonraki bölüm no mevcut numaradan +1 ile hesaplanır. Kaynak
      // bulunamazsa switchEpisodeInPlayer akışı mevcut hata balonuyla
      // toparlanır — oynatıcı kapanmaz.
      if (hasNextSeason) {
        nextBtnHTML = `
          <button id="btn-next-episode" class="btn-primary btn-nav-episode btn-nav-next-season" data-action="next-season">
            <span>Sonraki Sezon (S${currentSeason + 1} B1)</span>
            <i data-lucide="fast-forward" style="width: 15px; height: 15px;"></i>
          </button>
        `;
      } else {
        nextBtnHTML = `
          <button id="btn-next-episode" class="btn-primary btn-nav-episode btn-nav-next" data-action="next-ep" title="Bölüm sayısı belirsiz">
            <span>Sonraki Bölüm (B${currentEpisode + 1})</span>
            <i data-lucide="chevron-right" style="width: 15px; height: 15px;"></i>
          </button>
        `;
      }
    }

    let prevBtnHTML = '';
    let episodesBtnHTML = '';
    if (currentEpisode > 1) {
      prevBtnHTML = `
        <button id="btn-prev-episode" class="btn-secondary btn-nav-episode btn-nav-prev" data-action="prev-ep">
          <i data-lucide="chevron-left" style="width: 15px; height: 15px;"></i>
          <span>Önceki Bölüm (B${currentEpisode - 1})</span>
        </button>
      `;
    } else if (currentSeason > 1) {
      const prevSeasonCount = getSeasonEpisodeCount(currentSeason - 1) || 1;
      prevBtnHTML = `
        <button id="btn-prev-episode" class="btn-secondary btn-nav-episode btn-nav-prev-season" data-action="prev-season" data-prev-season="${currentSeason - 1}" data-prev-ep="${prevSeasonCount}">
          <i data-lucide="rewind" style="width: 15px; height: 15px;"></i>
          <span>Önceki Sezon (S${currentSeason - 1} B${prevSeasonCount})</span>
        </button>
      `;
    }

    // Bölüm listesi düğmesi: mevcut seçici UI'ı (sağ sidebar /
    // "player-episode-drawer" varsa drawer) kullanıcıya görünür kılar.
    episodesBtnHTML = `
      <button id="btn-open-episodes" class="btn-secondary btn-nav-episode btn-nav-episodes" data-action="episodes" title="Bölüm listesini aç (S)">
        <i data-lucide="list" style="width: 15px; height: 15px;"></i>
        <span>Bölümler</span>
      </button>
    `;

    return `${prevBtnHTML} ${nextBtnHTML} ${episodesBtnHTML}`;
  }

  function updateNavButtons() {
    try { if (typeof refreshHeaderEpNav === 'function') refreshHeaderEpNav(); } catch (_) { }
    const navGroup = document.getElementById('player-nav-btn-group');
    if (navGroup) {
      navGroup.innerHTML = renderFooterNavButtonsHTML();
      attachFooterNavEvents();

      /* ── BAŞLIK ÇUBUĞU BÖLÜM GEÇİŞİ (kullanıcı 2026-11-13) ──────────────────
         Sinema sahnesinde yan panel ve alt çubuk `display:none` olduğundan bölüm
         değiştirmenin GÖRÜNÜR yolu kalmıyordu (DOM'da vardı, ekranda yoktu).
         Bu üç kontrol her zaman görünür: önceki / bölüm listesi / sonraki. */
      function refreshHeaderEpNav() {
        const label = document.getElementById('player-ep-nav-label');
        if (label) label.textContent = `S${currentSeason} · B${currentEpisode}`;
        const prev = document.getElementById('btn-ep-prev');
        const next = document.getElementById('btn-ep-next');
        if (prev) {
          const bastaMi = currentSeason <= 1 && currentEpisode <= 1;
          prev.toggleAttribute('disabled', bastaMi);
          prev.setAttribute('aria-disabled', String(bastaMi));
        }
        if (next) {
          const bolumSayisi = getSeasonEpisodeCount(currentSeason);
          const sonrakiSezon = currentSeasonsList.some(x => Number(x.season_number) === currentSeason + 1);
          const sondaMi = bolumSayisi > 0 && currentEpisode >= bolumSayisi && !sonrakiSezon;
          next.toggleAttribute('disabled', sondaMi);
          next.setAttribute('aria-disabled', String(sondaMi));
        }
      }

      const headerPrev = document.getElementById('btn-ep-prev');
      if (headerPrev) {
        headerPrev.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (currentEpisode > 1) switchEpisodeInPlayer(currentSeason, currentEpisode - 1);
          else if (currentSeason > 1) switchEpisodeInPlayer(currentSeason - 1, getSeasonEpisodeCount(currentSeason - 1) || 1);
        });
      }
      const headerNext = document.getElementById('btn-ep-next');
      if (headerNext) {
        headerNext.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const bolumSayisi = getSeasonEpisodeCount(currentSeason);
          if (bolumSayisi > 0 && currentEpisode >= bolumSayisi) {
            if (currentSeasonsList.some(x => Number(x.season_number) === currentSeason + 1)) switchEpisodeInPlayer(currentSeason + 1, 1);
          } else {
            switchEpisodeInPlayer(currentSeason, currentEpisode + 1);
          }
        });
      }
      const headerOpen = document.getElementById('btn-ep-open');
      if (headerOpen) {
        headerOpen.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          acBolumSecici();
        });
      }
      refreshHeaderEpNav();
      // Bölüm verisi geç geldiyse (TMDB) buton durumları güncellenir.
      setTimeout(() => { if (!closed) refreshHeaderEpNav(); }, 2500);
      renderPlayerIcons(modalContainer);
    }
  }

  // --- RENDER COMPLETE DIZISOL-STYLE CINEMA MODAL SHELL ---
  // Recap kartı CSS'i (tek seferde enjekte et)
  if (!document.getElementById('cinepulse-recap-style')) {
    const recapStyle = document.createElement('style');
    recapStyle.id = 'cinepulse-recap-style';
    recapStyle.textContent = `
      .recap-overlay {
        position: fixed;
        inset: 0;
        z-index: 10000;
        display: flex;
        align-items: center;
        justify-content: center;
        background: rgba(0, 0, 0, 0.84);
        padding: 1rem;
        animation: recap-fade-in 0.3s ease-out;
      }
      @keyframes recap-fade-in {
        from { opacity: 0; }
        to { opacity: 1; }
      }
      @keyframes recap-fade-out {
        from { opacity: 1; }
        to { opacity: 0; }
      }
      .recap-card {
        width: 100%;
        max-width: 520px;
        background: linear-gradient(135deg, rgba(15, 23, 42, 0.98), rgba(30, 41, 59, 0.95));
        border: 1px solid rgba(251, 191, 36, 0.3);
        border-radius: 1rem;
        box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(251, 191, 36, 0.1), inset 0 1px 0 rgba(251, 191, 36, 0.05);
        overflow: hidden;
        transform: translateY(0);
        animation: recap-slide-up 0.4s cubic-bezier(0.16, 1, 0.3, 1);
      }
      @keyframes recap-slide-up {
        from { opacity: 0; transform: translateY(20px) scale(0.98); }
        to { opacity: 1; transform: translateY(0) scale(1); }
      }
      .recap-overlay[style*="fade-out"] .recap-card {
        animation: recap-slide-down 0.2s ease-in forwards;
      }
      @keyframes recap-slide-down {
        to { opacity: 0; transform: translateY(10px) scale(0.98); }
      }
      .recap-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 1rem 1.25rem;
        border-bottom: 1px solid rgba(148, 163, 184, 0.15);
        background: rgba(251, 191, 36, 0.08);
      }
      .recap-title {
        margin: 0;
        font-size: 1rem;
        font-weight: 700;
        color: #fbbf24;
        letter-spacing: 0.02em;
        text-transform: uppercase;
      }
      .recap-close {
        background: none;
        border: none;
        color: #94a3b8;
        font-size: 1.5rem;
        line-height: 1;
        cursor: pointer;
        padding: 0.25rem;
        border-radius: 0.375rem;
        transition: color 0.15s, background 0.15s;
      }
      .recap-close:hover, .recap-close:focus {
        color: #fbbf24;
        background: rgba(251, 191, 36, 0.15);
        outline: none;
      }
      .recap-close:focus-visible {
        outline: 2px solid #fbbf24;
        outline-offset: 2px;
      }
      .recap-body {
        padding: 1.25rem;
      }
      .recap-text {
        margin: 0;
        font-size: 0.95rem;
        line-height: 1.6;
        color: #e2e8f0;
        word-wrap: break-word;
      }
      @media (prefers-reduced-motion: reduce) {
        .recap-overlay, .recap-card {
          animation: none !important;
        }
      }
      @media (max-width: 480px) {
        .recap-card { max-width: 100%; border-radius: 0.75rem; }
        .recap-header { padding: 0.875rem 1rem; }
        .recap-title { font-size: 0.875rem; }
        .recap-body { padding: 1rem; }
        .recap-text { font-size: 0.875rem; }
      }
    `;
    document.head.appendChild(recapStyle);
  }

  modalContainer.innerHTML = `
    <!-- Ambient Backdrop Aura Glow -->
    <div class="player-ambient-backdrop" ${backdropPath ? `style="background-image: url('${backdropPath}');"` : ''}></div>

    <div class="modal-content player-modal-content${isNativeOfflinePlayback ? ' player-offline-mode' : ''}" id="cinema-modal-box">
      ${roomSync ? `<aside id="room-player-hud" class="room-player-hud room-player-cloud-hud" aria-live="polite">
        <!-- Açılır Bulut Butonu (Cloud Floating Trigger) -->
        <button id="btn-room-cloud-toggle" class="room-cloud-pill-btn" type="button" aria-expanded="false" aria-label="Birlikte İzleme ve Sohbet Bulutu" title="Birlikte İzleme Menüsü">
          <span class="room-player-live-dot"></span>
          <span class="room-cloud-icon-wrap"><i data-lucide="cloud"></i></span>
          <span class="room-cloud-title">Birlikte İzleme</span>
          <span id="room-cloud-member-badge" class="room-cloud-member-badge" title="Bağlı Kişi Sayısı">1</span>
          <b id="room-chat-unread-cloud" class="room-chat-unread-badge" hidden>0</b>
          <i data-lucide="chevron-up" class="room-cloud-chevron"></i>
        </button>

        <!-- Açılan Bulut Kartı / Popover (Cloud Bubble Panel) -->
        <div id="room-cloud-popover" class="room-cloud-popover" hidden>
          <div class="room-cloud-header">
            <div class="room-cloud-header-left">
              <span class="room-player-live-dot"></span>
              <strong>Birlikte İzleme</strong>
            </div>
            <button id="btn-room-cloud-close" class="room-cloud-close" type="button" title="Kapat" aria-label="Kapat">
              <i data-lucide="x"></i>
            </button>
          </div>

          <div class="room-cloud-body">
            <div class="room-cloud-info-grid">
              <div class="room-cloud-info-row">
                <i data-lucide="activity"></i>
                <small id="room-player-status">Oda eşitleniyor…</small>
              </div>
              <div class="room-cloud-info-row">
                <i data-lucide="film"></i>
                <small id="room-player-episode">${isSeries ? `S${currentSeason} · B${currentEpisode}` : 'Film'}</small>
              </div>
              <div class="room-cloud-info-row">
                <i data-lucide="radio"></i>
                <small id="room-player-source">Ortak kaynak aranıyor…</small>
              </div>
            </div>

            <div class="room-cloud-members-section">
              <div id="room-player-members" class="room-player-members"></div>
            </div>
          </div>

          <div class="room-player-actions room-cloud-actions">
            <button id="btn-room-return" class="room-player-return" type="button"><i data-lucide="users-round"></i><span>Odaya dön</span></button>
            <button id="btn-room-chat" class="room-player-chat" type="button" aria-label="Oda sohbeti"><i data-lucide="message-circle"></i><span class="room-chat-label">Sohbet</span><b id="room-chat-unread" hidden>0</b></button>
          </div>
        </div>
      </aside>` : ''}
      
      <!-- Top Cinematic Glassmorphism Bar -->
      <div class="player-cinema-bar">
        
        <!-- Left: Close Button, Title & Indicators -->
        <div class="player-header-left">
          <button id="player-close-btn" class="btn-player-close cp-press" title="Geri Dön / Kapat (ESC)">
            <i data-lucide="chevron-left" style="width: 22px; height: 22px;"></i>
          </button>
          
          <div class="player-title-box">
            <span id="player-modal-title" class="player-header-title">${isNativeOfflinePlayback && isSeries ? `${cleanSeriesName} · S${currentSeason} B${currentEpisode}` : cleanSeriesName}</span>
            ${isSeries ? `<span class="player-header-ep-badge">S${currentSeason} B${currentEpisode}</span>` : ''}
            ${initialTime > 5 ? `
              <span id="player-resume-time-badge" class="player-resume-badge" title="Kaldığın Süre">
                <i data-lucide="clock" style="width: 11px; height: 11px;"></i>
                <span>${formatSecondsToTime(initialTime)}</span>
              </span>
            ` : ''}
          </div>
        </div>

        <!-- Ses dili seçici (kullanıcı 2026-11-16: "Türkçe dublaj / altyazı arasında
             seçme seçeneği vermiyor"). Bu ikili GÖRÜNÜR olmalı: kullanıcının tek
             kararı sestir; kaynak seçimi otomatiktir. Sayaçlar gerçek havuz
             uzunluğundan gelir (updateCategoryCounts). -->
        <div class="player-header-toggle" role="group" aria-label="Ses dili">
          <button id="tab-dubbed" class="cinema-tab-btn cp-press ${currentCategory === 'dubbed' ? 'active' : ''}">
            <span class="tab-flag"><i data-lucide="mic" style="width:14px;height:14px;"></i></span>
            <span>Dublaj</span>
            <span class="tab-source-count" id="tab-dubbed-count">0</span>
          </button>
          <button id="tab-subtitled" class="cinema-tab-btn cp-press ${currentCategory === 'subtitled' ? 'active' : ''}">
            <span class="tab-flag"><i data-lucide="subtitles" style="width:14px;height:14px;"></i></span>
            <span>Altyazılı</span>
            <span class="tab-source-count" id="tab-subtitled-count">0</span>
          </button>
        </div>

        <!-- Right: Action Icons (Shortcuts, Fullscreen) -->
        <div class="player-header-right">
          ${isSeries && !isOfflinePlayback ? `
          <!-- BÖLÜM GEÇİŞİ HER ZAMAN GÖRÜNÜR (kullanıcı 2026-11-13: "player
               yanında bölüm geçişi sekmesi yok, eskisinde gibi değil").
               Sinema sahnesi yan paneli/alt çubuğu gizlediği için bölüm
               kontrolleri başlık çubuğuna taşındı: ◀ | S1·B3 / Bölümler | ▶ -->
          <div class="player-ep-nav" id="player-ep-nav" role="group" aria-label="Bölüm geçişi">
            <button id="btn-ep-prev" class="btn-player-tool cp-press" title="Önceki Bölüm (P)" aria-label="Önceki Bölüm">
              <i data-lucide="skip-back" style="width: 15px; height: 15px;"></i>
            </button>
            <button id="btn-ep-open" class="btn-player-tool cp-press player-ep-nav-open" title="Bölüm Listesi (S)" aria-label="Bölüm Listesi">
              <i data-lucide="list-video" style="width: 15px; height: 15px;"></i>
              <span id="player-ep-nav-label">S${currentSeason} · B${currentEpisode}</span>
            </button>
            <button id="btn-ep-next" class="btn-player-tool cp-press" title="Sonraki Bölüm (N)" aria-label="Sonraki Bölüm">
              <i data-lucide="skip-forward" style="width: 15px; height: 15px;"></i>
            </button>
          </div>` : ''}
          ${nativeOynaticiVar() ? `
          <button id="btn-native-dondur" class="btn-player-tool cp-press btn-native-dondur" title="Ekranı Döndür" aria-label="Ekranı Döndür">
            <i data-lucide="rotate-cw" style="width: 16px; height: 16px;"></i>
            <span class="btn-native-dondur-etiket">Ekranı Döndür</span>
          </button>` : ''}
          ${!isOfflinePlayback && !nativeOynaticiVar() ? `
          <div class="desktop-source-wrap" id="desktop-source-wrap">
            <button id="btn-desktop-source-picker" class="btn-player-tool cp-press desktop-source-trigger" type="button" title="Kaynağı İsteğe Bağlı Değiştir" aria-haspopup="listbox" aria-expanded="false">
              <i data-lucide="layers" style="width: 15px; height: 15px;"></i>
              <span id="desktop-source-label">Kaynak</span>
              <i data-lucide="chevron-down" style="width: 13px; height: 13px; opacity: 0.75;"></i>
            </button>
            <div class="desktop-source-popover hidden" id="desktop-source-popover" role="listbox" aria-label="Yayın kaynakları">
              <div class="desktop-source-popover-head">
                <span>Yayın Kaynağı</span>
                <span id="desktop-source-count">0</span>
              </div>
              <div class="desktop-source-list" id="desktop-source-list"></div>
            </div>
          </div>` : ''}
          <button id="btn-player-shortcuts" class="btn-player-tool cp-press desktop-only-tool" title="Klavye Kısayolları (?)">
            <i data-lucide="keyboard" style="width: 16px; height: 16px;"></i>
          </button>

          <button id="btn-player-fullscreen" class="btn-player-tool cp-press" title="Tam Ekran / Sinema Modu (F)">
            <i data-lucide="maximize-2" style="width: 16px; height: 16px;"></i>
          </button>
        </div>
      </div>

      <!-- YouTube tarzı 2 kolon: sol ana video + bilgi, sağ sıradakiler -->
      <div class="player-yt-layout ${playerVariant === 'short-drama' ? 'short-drama-mode' : ''}">
      <div class="player-yt-main">
      <!-- Center Player Video Container -->
      <div class="player-stage-wrapper">
        <div class="player-iframe-container" id="player-iframe-wrapper">
          ${renderPlayerContent()}
        </div>

        <!-- Keyboard Shortcuts Help Popover -->
        <div class="shortcuts-popover hidden" id="player-shortcuts-popover">
          <div class="shortcuts-header">
            <h4><i data-lucide="keyboard" style="width: 16px; height: 16px; color: var(--primary);"></i> Klavye Kısayolları</h4>
            <button id="btn-close-shortcuts" class="btn-close-drawer"><i data-lucide="x" style="width: 14px; height: 14px;"></i></button>
          </div>
          <div class="shortcuts-grid">
            <div class="shortcut-item"><kbd>F</kbd><span>Tam Ekran / Sinema Modu</span></div>
            <div class="shortcut-item"><kbd>Space</kbd> / <kbd>K</kbd><span>Oynat / Duraklat</span></div>
            <div class="shortcut-item"><kbd>→</kbd> / <kbd>←</kbd><span>5 Saniye İleri / Geri</span></div>
            <div class="shortcut-item"><kbd>N</kbd><span>Sonraki Bölüm</span></div>
            <div class="shortcut-item"><kbd>P</kbd><span>Önceki Bölüm</span></div>
            <div class="shortcut-item"><kbd>S</kbd><span>Bölüm Listesi</span></div>
            <div class="shortcut-item"><kbd>M</kbd><span>Sesi Aç / Kapat</span></div>
            <div class="shortcut-item"><kbd>ESC</kbd><span>Oynatıcıyı Kapat</span></div>
          </div>
        </div>
      </div>

      ${playerVariant === 'short-drama' && (episodeArtworkPath || backdropPath || posterPath) ? `
      <section class="short-drama-artwork" aria-label="${cleanSeriesName} kapak görseli">
        <img src="${(episodeArtworkPath || backdropPath || posterPath).startsWith('http') ? (episodeArtworkPath || backdropPath || posterPath) : `https://image.tmdb.org/t/p/w1280${episodeArtworkPath || backdropPath || posterPath}`}" alt="${cleanSeriesName}" />
        <div class="short-drama-artwork-shade"></div>
        <div class="short-drama-artwork-copy"><span>KISA DİZİ · MİNİ SERİ · ${currentEpisode}. BÖLÜM</span><strong>${cleanSeriesName}</strong></div>
      </section>` : ''}

      <!-- Cinema Body (Title, Genres, Overview & Carousel) -->
      <div class="dizisol-cinema-body">
        <section class="player-editorial-header" aria-label="İçerik bilgisi">
          <div class="player-editorial-copy">
            <div class="player-title-row">
              <h1 class="dizisol-title">${cleanSeriesName}</h1>
            </div>
            <div class="player-meta-pills">
              ${playerVariant === 'short-drama'
      ? `<span class="dizisol-ep-badge">${currentEpisode}. Bölüm${maxEpisodes ? ` · ${maxEpisodes} bölüm` : ''}</span>`
      : `<span class="dizisol-ep-badge">${isSeries ? `Sezon ${currentSeason} · Bölüm ${currentEpisode}` : 'Film'}</span>
                   <span class="player-meta-dot">HD akış</span>
                   <span class="player-meta-dot">Kaldığın yer kaydedilir</span>`}
            </div>
          </div>

          <div class="player-action-cluster" aria-label="Oynatıcı seçenekleri">
            ${isSeries ? `<button id="btn-toggle-watched-player" type="button" class="player-utility-action player-watched-action ${isWatched ? 'watched-active' : ''}" aria-pressed="${isWatched}" title="${isWatched ? 'İzlendi işaretini kaldır' : 'Bu bölümü izlendi olarak işaretle'}"><i data-lucide="${isWatched ? 'check-circle-2' : 'check'}"></i><span>${isWatched ? 'İzlendi' : 'İzlendi olarak işaretle'}</span></button>` : ''}
            <details class="player-status-menu">
              <summary class="player-status-trigger" title="İzleme durumu"><i data-lucide="bookmark"></i><span id="list-action-label">${isWatched ? 'İzlendi' : 'Listeme ekle'}</span><i data-lucide="chevron-down"></i></summary>
              <div class="player-status-options">
                <button type="button" data-watch-state="toggle"><i data-lucide="check-circle-2"></i>${isWatched ? 'İzlenmedi olarak işaretle' : 'İzlendi olarak işaretle'}</button>
                <button type="button" data-watch-state="later"><i data-lucide="clock-3"></i>Daha sonra izle</button>
              </div>
            </details>
            <div class="player-feedback-group" aria-label="Yayın geri bildirimi">
              <button id="btn-report-issue" class="player-icon-action" type="button" title="Kaynakta sorun bildir"><i data-lucide="flag"></i></button>
            </div>
          <div class="player-utility-group">
            ${isAppPlatform() && !offlinePlaybackUrl ? `<button id="btn-player-download" class="player-utility-action cp-press" type="button" title="Çevrimdışı indir"><i data-lucide="download"></i><span>İndir</span></button>` : ''}
            <button id="btn-player-theater" class="player-utility-action cp-press" title="Sinema Modu (Genişlet)"><i data-lucide="scan-line"></i><span>Sinema</span></button>
            ${isSeries ? `<button id="btn-player-auto-next" class="player-utility-action player-auto-next-action cp-press${otoSonrakiAçık ? ' active' : ''}" type="button" role="switch" aria-checked="${otoSonrakiAçık ? 'true' : 'false'}" title="Bölüm bitince otomatik olarak sonrakine geç"><i data-lucide="${otoSonrakiAçık ? 'skip-forward' : 'pause-circle'}"></i><span>${otoSonrakiAçık ? 'Otomatik sonraki' : 'Otomatik kapalı'}</span></button>` : ''}
              <button id="btn-player-share" class="player-icon-action cp-press" type="button" title="Paylaş"><i data-lucide="share-2"></i></button>
            </div>
            ${isAppPlatform() && !offlinePlaybackUrl ? `<div id="player-download-progress" class="player-download-progress" hidden aria-live="polite"><div class="player-download-progress-head"><span data-download-status>İndirme başlatılıyor…</span><strong data-download-amount>0 B alındı</strong></div><div class="player-download-progress-track"><span data-download-bar></span></div><div class="player-download-progress-foot"><span>CinePulse İndirilenler’e kaydediliyor</span><span data-download-speed>Hız hesaplanıyor…</span></div></div>` : ''}
          </div>
        </section>

        <div class="dizisol-genre-chips" id="dizisol-genre-chips">
          ${mediaGenres.map(g => `<span class="dizisol-genre-chip">${g}</span>`).join('')}
        </div>

          <div class="player-story-block ${playerVariant === 'short-drama' ? 'short-drama-story' : ''}">
            ${playerVariant === 'short-drama' ? '<h2 class="short-drama-story-heading">DİZİ HAKKINDA</h2>' : ''}
            <p class="dizisol-overview" id="dizisol-overview">
            ${playerVariant === 'short-drama' ? (seriesOverview || 'Bu kısa dizi için henüz özet girilmedi.') : (isSeries ? (currentEpisodeOverview || 'Bölüm özeti hazırlanıyor...') : (mediaOverview || 'İçerik bilgileri hazırlanıyor...'))}
            </p>
            ${isSeries && playerVariant !== 'short-drama' ? `
            <div class="dizisol-series-about" id="dizisol-series-about">
              <h4 class="dizisol-series-about-title">DİZİ HAKKINDA</h4>
              <p class="dizisol-series-about-text" id="dizisol-series-about-text">${mediaOverview || 'Dizi özeti yükleniyor...'}</p>
            </div>
            ` : ''}
          </div>

        <!-- SEZONLAR SECTION (Only for TV Series) -->
        ${isSeries && playerVariant === 'short-drama' ? `
          <section class="dizisol-seasons-section short-drama-episodes">
            <div class="dizisol-seasons-header"><h4>BÖLÜMLER</h4><span class="dizisol-episodes-count">${shortDramaEpisodes.length || maxEpisodes} Bölüm</span></div>
            <div class="short-drama-episode-rail">
              ${shortDramaEpisodes.map(ep => `
                <button class="short-drama-episode-card ${Number(ep.episode) === Number(currentEpisode) ? 'is-current' : ''}" type="button" data-drama-season="${ep.season}" data-drama-episode="${ep.episode}">
                  <span class="short-drama-episode-image">${ep.thumb ? `<img loading="lazy" src="${ep.thumb}" alt="${ep.title}" />` : `<span>${ep.episode}</span>`}<b>${Number(ep.episode) === Number(currentEpisode) ? 'ŞİMDİ OYNUYOR' : `${ep.episode}. BÖLÜM`}</b></span>
                  <span class="short-drama-episode-name">${ep.title}</span>
                </button>`).join('')}
            </div>
          </section>
        ` : ''}
      </div>
      </div><!-- /player-yt-main -->
      <aside class="player-yt-sidebar" aria-label="Sıradakiler ve öneriler">
        <div class="yt-sticky-top" id="yt-sticky-top">
        ${(hazirHavuzMu && playerVariant !== 'short-drama' ? `
        <!-- Madde 2 (kullanıcı 2026-10-28): Detay'dan gelen hazır havuz dolu →
             megamenu (Yayınlar/Kalite/Yayın) çizilmez; kaynak yönetimi detayın
             KAYNAKLAR sekmesine devredilir. Buton KALDIRILMAZ: player'ı kapatır,
             router hash ile detayın KAYNAKLAR sekmesine yönlendirir. -->
        <section class="yt-source-panel yt-hazir-havuz-paneli" aria-label="Kaynaklar">
          <div class="yt-hazir-havuz-satiri">
            <span class="yt-hazir-havuz-bilgi">${hazirKaynaklar.length} kaynak hazır — hat değişimi detaydan.</span>
            <button type="button" class="smart-source-trigger cp-press" id="btn-kaynaklari-goster" title="Detay sayfasındaki KAYNAKLAR sekmesine git">
              <i data-lucide="list" style="width:14px;height:14px;"></i>
              <span class="smart-source-name">Kaynakları göster</span>
            </button>
          </div>
        </section>
        ` : `
        <section class="yt-source-panel" id="yt-source-panel" aria-label="Yayın kaynakları">
          <div class="player-smart-sources-bar" id="player-smart-sources-bar">
            <div class="smart-sources-lang-group">
              <span class="smart-sources-label">Yayınlar:</span>
              <div class="smart-sources-cat-tabs" id="smart-sources-cat-tabs">
                <button type="button" class="smart-cat-tab cp-press active" data-cat="all" id="smart-tab-all">
                  <span>Tümü</span>
                  <span class="smart-cat-count" id="smart-cat-all-count"></span>
                </button>
              </div>
            </div>
            <div class="smart-sources-lang-group kalite-filtre-grubu">
              <span class="smart-sources-label">Kalite:</span>
              <div class="smart-sources-cat-tabs" id="kalite-filtre-cipler"></div>
            </div>
            <div class="smart-sources-picker-wrap">
              <span class="smart-sources-label">Yayın:</span>
              <div class="smart-sources-picker-controls">
                <button type="button" class="smart-source-nav-btn cp-press" id="btn-smart-source-prev" title="Önceki Kaynak (1 tıkla geç)">
                  <i data-lucide="chevron-left" style="width:14px;height:14px;"></i>
                </button>
                <button type="button" class="smart-source-trigger cp-press" id="smart-source-trigger" title="Yayın Kaynağını Değiştir">
                  <span class="smart-source-dot dot-active" id="smart-source-dot"></span>
                  <span class="smart-source-name" id="smart-source-name">${getActiveServerName()}</span>
                  <i data-lucide="chevron-down" class="smart-source-arrow" id="smart-source-arrow" style="width:13px;height:13px;"></i>
                </button>
                <button type="button" class="smart-source-nav-btn cp-press" id="btn-smart-source-next" title="Sonraki Kaynak (1 tıkla geç)">
                  <i data-lucide="chevron-right" style="width:14px;height:14px;"></i>
                </button>
              </div>
              <div class="smart-sources-dropdown hidden" id="smart-sources-dropdown">
                <div class="smart-sources-dropdown-header">
                  <span>Tüm Yayın Sunucuları</span>
                  <span id="smart-sources-dropdown-count">0 Kaynak</span>
                </div>
                <div class="smart-sources-dropdown-list" id="smart-sources-dropdown-list"></div>
              </div>
            </div>
          </div>
          <!-- Boş-durum rehberi: tarama 0 kaynakla bittiğinde görünür (kod adı özeti). -->
          <div id="source-empty-guide" class="hidden" style="margin-top:.6rem;padding:.7rem .8rem;border:1px solid rgba(251,191,36,.25);border-radius:.7rem;background:rgba(251,191,36,.06);text-align:center;"></div>
        </section>
        `)}
        </div>
        ${!isSeries ? `
        <!-- FILM BILGI, EKIP VE BENZER FILMLER — filmlerde yan panelde -->
        <section class="yt-side-reco" aria-label="Film detayları ve öneriler">
          <button type="button" class="player-reco-toggle" id="btn-player-reco-toggle">
            <i data-lucide="sparkles"></i>
            <span>Film Detayları &amp; Öneriler</span>
            <i data-lucide="chevron-down" class="chevron-icon"></i>
          </button>
          <div class="player-reco-panel" id="player-reco-panel">
            <div class="player-reco-panel-inner">
              <div class="dizisol-movie-section" id="dizisol-movie-section">
                <div class="drawer-loading" style="display:flex;align-items:center;gap:0.75rem;padding:1.5rem;color:#9ca3af;">
                  <div class="drawer-spinner" style="width:20px;height:20px;border:2px solid rgba(223, 255, 118,0.2);border-top-color:#dfff76;border-radius:50%;animation:spin 0.8s linear infinite;"></div>
                  <p style="margin:0;font-size:0.85rem;">Film detayları ve benzer öneriler hazırlanıyor...</p>
                </div>
              </div>
            </div>
          </div>
        </section>
        ` : (isSeries && playerVariant !== 'short-drama' ? `
        <!-- DIZI BILGI, EKIP VE BENZER DIZILER — dizilerde yan panelde (bolumler hemen altinda) -->
        <section class="yt-side-reco" aria-label="Dizi detayları ve öneriler">
          <button type="button" class="player-reco-toggle" id="btn-player-reco-toggle">
            <i data-lucide="sparkles"></i>
            <span>Dizi Detayları &amp; Öneriler</span>
            <i data-lucide="chevron-down" class="chevron-icon"></i>
          </button>
          <div class="player-reco-panel" id="player-reco-panel">
            <div class="player-reco-panel-inner">
              <div class="dizisol-similar-section" id="dizisol-similar-section"></div>
            </div>
          </div>
        </section>
        ` : '')}
        ${isSeries && playerVariant !== 'short-drama' ? `<div class="yt-season-tabs" id="yt-season-tabs" role="tablist" aria-label="Sezon seçimi"></div>` : ''}
        <div class="yt-upnext-list" id="yt-upnext-list">
          <div class="yt-sidebar-loading"><div class="drawer-spinner"></div><p>Sıradakiler hazırlanıyor...</p></div>
        </div>
      </aside>
      </div><!-- /player-yt-layout -->

      <!-- Modern Footer Action Bar -->
      <div class="player-footer-bar">
        <div class="player-footer-left">
          <button id="btn-halfway-player" class="btn-footer-pill" title="Kaldığım Yeri Kaydet (20. dk)">
            <i data-lucide="clock" style="width: 14px; height: 14px; color: #dfff76;"></i>
            <span>⏳ Yarıda Bırak</span>
          </button>
          <span class="player-status-badge">
            <i data-lucide="shield-check" style="width: 13px; height: 13px; color: #10b981;"></i>
            <span>Akıllı Güven Koruması Aktif</span>
          </span>
        </div>
        <div id="player-nav-btn-group" class="player-footer-right player-nav-btn-row">
          ${renderFooterNavButtonsHTML()}
        </div>
      </div>
    </div>

    ${isNativeAndroidApp() ? `<!-- Floating Glassmorphism Download Hub Modal -->
    <div class="player-download-popover hidden" id="player-download-popover">
      <div class="download-popover-backdrop" id="download-popover-backdrop"></div>
      <div class="download-popover-content">
        <div class="download-popover-header">
          <div class="download-header-title">
            <i data-lucide="download" style="width:18px;height:18px;color:#10b981"></i>
            <h4 id="download-popover-heading">İndirme Merkezi</h4>
          </div>
          <button class="btn-close-popover" id="btn-close-download-popover" type="button" title="Kapat">
            <i data-lucide="x" style="width:16px;height:16px"></i>
          </button>
        </div>
        <div class="download-popover-body" id="download-popover-body">
          <!-- Rendered dynamically by openDownloadModal -->
        </div>
      </div>
    </div>
    ` : ''}
  `;

  // Offline playback is deliberately a separate surface. Remove online series
  // details from the DOM so stale CSS or WebView style ordering cannot expose
  // the online episode list underneath the downloaded video.
  if (isNativeOfflinePlayback) {
    modalContainer.classList.add('player-offline-playback');
    modalContainer.querySelector('.dizisol-cinema-body')?.remove();
    modalContainer.querySelector('.player-yt-sidebar')?.remove();
    modalContainer.querySelector('.player-footer-bar')?.remove();
    modalContainer.querySelector('.player-header-toggle')?.remove();
    modalContainer.querySelector('.short-drama-artwork')?.remove();
  }
  document.body.classList.remove('cp-landscape-gecis');
  modalContainer.classList.remove('hidden');
  document.body.style.overflow = 'hidden';
  renderPlayerIcons(modalContainer);
  if (modalContainer.querySelector('#cp-vsplash')) {
    mountVizyonaSplash(activeServers[currentServerIndex] || null, playbackGeneration);
  }
  /* Gömülü hat ekranı çizildiyse 1.2 sn sonra otomatik atla (iframe yasak). */
  if (modalContainer.querySelector('#cp-embed-blocked')) {
    setTimeout(() => {
      try { modalContainer.dispatchEvent(new CustomEvent('cp-skip-embed')); } catch (_) { }
    }, 1200);
  }
  nativeSahneBaglan();
  renderRoomReactionDock();
  refreshOfflineDownloadButton();

  if (roomSync) {
    renderRoomPlayerHud();
    setupRoomCloudPopover();
    modalContainer.querySelector('#btn-room-return')?.addEventListener('click', () => {
      closeModal({ yonlendirme: false });
      window.setTimeout(() => returnToDecisionRoomModal(), 0);
    });
    modalContainer.querySelector('#btn-room-chat')?.addEventListener('click', () => {
      const popover = modalContainer.querySelector('#room-cloud-popover');
      if (popover && !popover.hidden) {
        popover.hidden = true;
        modalContainer.querySelector('#btn-room-cloud-toggle')?.setAttribute('aria-expanded', 'false');
        modalContainer.querySelector('#btn-room-cloud-toggle')?.classList.remove('active');
      }
      toggleRoomChatPanel();
    });
    modalScope.on(window, 'cinepulse:decision-room-presence', event => renderRoomPlayerHud(event.detail));
  }

  // --- DRAWER CONTROLS & SEASON EPISODE FETCHING ---
  async function fetchSeasonEpisodes(sNum) {
    if (drawerEpisodesCache.has(sNum)) {
      return drawerEpisodesCache.get(sNum);
    }
    if (!tmdbId) return [];

    try {
      const res = await fetch(`https://api.themoviedb.org/3/tv/${tmdbId}/season/${sNum}?api_key=${TMDB_API_KEY}&language=tr-TR`);
      if (res && res.ok) {
        const data = await res.json();
        const eps = data.episodes || [];
        drawerEpisodesCache.set(sNum, eps);
        return eps;
      }
    } catch (e) { }
    return [];
  }

  // Sidebar: kompakt sezon sekmeleri + dikey bölüm listesi (tek bölüm UI)
  async function renderDrawerContent() {
    const tabsEl = document.getElementById('yt-season-tabs');
    const seasons = Array.isArray(currentSeasonsList) ? currentSeasonsList.filter(s => s.season_number > 0) : [];
    if (tabsEl) {
      if (seasons.length > 1) {
        tabsEl.style.display = 'flex';
        tabsEl.innerHTML = seasons.map(s => `
          <button type="button" role="tab" aria-selected="${s.season_number === drawerSeason}" class="yt-season-tab ${s.season_number === drawerSeason ? 'active' : ''}" data-season="${s.season_number}">
            <span>S${s.season_number}</span>
          </button>`).join('');
        tabsEl.querySelectorAll('.yt-season-tab').forEach(btn => {
          btn.onclick = (e) => {
            e.preventDefault();
            drawerSeason = Number(btn.getAttribute('data-season')) || currentSeason;
            renderDrawerContent();
          };
        });
      } else {
        tabsEl.style.display = 'none';
        tabsEl.innerHTML = '';
      }
    }
    if (isSeries && tmdbId && !isOfflinePlayback) {
      await fetchSeasonEpisodes(drawerSeason);
      if (closed) return;
    }
    renderYtSidebar();
    refreshOfflineDownloadButton();
  }

  // Trigger initial drawer & mobile episode rail rendering for TV & Anime series, or movie info section
  if (isSeries && !isOfflinePlayback) {
    renderDrawerContent();
    updateEpisodeOverview(currentSeason, currentEpisode);
  } else if (!isOfflinePlayback) {
    renderMovieInfoSection();
  }

  if (playerVariant === 'short-drama') {
    modalContainer.querySelectorAll('.short-drama-episode-card').forEach(card => {
      card.addEventListener('click', async () => {
        const nextSeason = Number(card.dataset.dramaSeason) || 1;
        const nextEpisode = Number(card.dataset.dramaEpisode) || 1;
        if (nextEpisode === Number(currentEpisode) && nextSeason === Number(currentSeason)) return;
        const next = shortDramaEpisodes.find(ep => Number(ep.season) === nextSeason && Number(ep.episode) === nextEpisode);
        try {
          const tercih = kaynakTercihTarifi(activeServers[currentServerIndex], currentCategory) || tercihliKaynak;
          await openPlayerModal({
            type: 'tv', tmdbId, title: `${cleanSeriesName} - B${nextEpisode}`, seriesTitle: cleanSeriesName,
            season: nextSeason, episode: nextEpisode, posterPath, backdropPath, playerVariant,
            seriesOverview, episodeArtworkPath: next?.thumb || posterPath, shortDramaEpisodes, maxEpisodes,
            seasonsList: [{ season_number: nextSeason, episode_count: maxEpisodes }],
            preferredSource: tercih
          });
        } catch (err) {
          console.error('[PlayerModal] Kısa dizi bölüm geçiş hatası:', err);
          showToast('Bölüm açılırken bir sorun oluştu.', 'error');
        }
      });
    });
  }
  async function renderQuickEpisodesRail() {
    const rail = document.getElementById('player-quick-episodes-rail');
    const countText = document.getElementById('quick-ep-count-text');
    if (!rail) return;

    rail.innerHTML = `
      <div class="quick-ep-loading">
        <div class="quick-ep-spinner"></div>
        <span>Bölümler yükleniyor...</span>
      </div>
    `;

    const requestedSeason = currentSeason;
    const episodes = await fetchSeasonEpisodes(requestedSeason);
    if (closed || requestedSeason !== currentSeason) return;
    const count = (episodes && episodes.length > 0) ? episodes.length : (getSeasonEpisodeCount(currentSeason) || 12);
    if (countText) countText.textContent = `${count} Bölüm`;

    if (!episodes || episodes.length === 0) {
      rail.innerHTML = Array.from({ length: count }, (_, i) => i + 1).map(epNum => {
        const isCurrent = epNum === currentEpisode;
        const epWatched = isMediaWatched(tmdbId, currentSeason, epNum);
        return `
          <div class="quick-ep-card ${isCurrent ? 'active' : ''}" data-season="${currentSeason}" data-episode="${epNum}">
            <div class="quick-ep-pill">
              <span class="quick-ep-num">B${epNum}</span>
              ${isCurrent ? '<span class="quick-ep-now">Oynatılıyor</span>' : ''}
              ${epWatched && !isCurrent ? '<i data-lucide="check" class="quick-ep-watched"></i>' : ''}
            </div>
          </div>
        `;
      }).join('');
    } else {
      rail.innerHTML = episodes.map(ep => {
        const epNum = ep.episode_number;
        const isCurrent = epNum === currentEpisode;
        const epWatched = isMediaWatched(tmdbId, currentSeason, epNum);
        const stillUrl = ep.still_path ? `https://image.tmdb.org/t/p/w200${ep.still_path}` : '';
        return `
          <div class="quick-ep-card ${isCurrent ? 'active' : ''}" data-season="${currentSeason}" data-episode="${epNum}">
            ${stillUrl ? `<div class="quick-ep-thumb"><img src="${stillUrl}" alt="B${epNum}" loading="lazy" /></div>` : ''}
            <div class="quick-ep-info">
              <div class="quick-ep-title-row">
                <span class="quick-ep-num">B${epNum}</span>
                <span class="quick-ep-name">${ep.name || `${epNum}. Bölüm`}</span>
              </div>
              ${isCurrent ? '<span class="quick-ep-now">Oynatılıyor</span>' : (epWatched ? '<span class="quick-ep-watched-label">İzlendi</span>' : '')}
            </div>
          </div>
        `;
      }).join('');
    }

    rail.querySelectorAll('.quick-ep-card').forEach(card => {
      card.addEventListener('click', () => {
        const s = parseInt(card.getAttribute('data-season'), 10);
        const e = parseInt(card.getAttribute('data-episode'), 10);
        if (s === currentSeason && e === currentEpisode) return;
        switchEpisodeInPlayer(s, e);
      });
    });

    renderPlayerIcons(modalContainer);

    // Auto-scroll active card into view
    const activeCard = rail.querySelector('.quick-ep-card.active');
    if (activeCard) {
      setTimeout(() => {
        activeCard.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }, 100);
    }
  }

  function toggleDrawer(forceState) {
    const drawer = document.getElementById('player-episode-drawer');
    if (!drawer) return;
    isDrawerOpen = (typeof forceState === 'boolean') ? forceState : !isDrawerOpen;
    if (isDrawerOpen) {
      drawer.classList.remove('hidden');
      drawerSeason = currentSeason;
      renderDrawerContent();
    } else {
      drawer.classList.add('hidden');
    }
  }

  /* Bölüm seçiciyi aç / odakla. Çizili çift modlu drawer varsa onu aç,
     yoksa canlı seçici olan sağ sidebar'a kaydırıp vurgula. Yeni bir
     bölüm-değiştirme mantığı YAZILMAZ; aktif bölüm değişimi
     switchEpisodeInPlayer üzerinden döner. */
  function acBolumSecici() {
    const drawer = document.getElementById('player-episode-drawer');
    if (drawer) {
      toggleDrawer(true);
      return;
    }
    const sidebar = document.querySelector('.player-yt-sidebar');
    if (sidebar && sidebar.offsetHeight > 0) {
      sidebar.scrollIntoView({ behavior: 'smooth', block: 'start' });
      sidebar.classList.remove('bolum-liste-odak');
      // Tekrar tetiklenebilsin diye reflow sonrasında sınıf yeniden eklenir.
      void sidebar.offsetWidth;
      sidebar.classList.add('bolum-liste-odak');
      setTimeout(() => sidebar.classList.remove('bolum-liste-odak'), 2400);
      return;
    }
    // Kaynak modunda sidebar CSS gereği gizli (display:none) — eskiden burada
    // kullanıcıya hiçbir şey görünmüyordu (örbük kanıt 2026-11-10: offsetHeight
    // 0, içerik yalnız "hat değişimi detaydan" uyarısı). Artık oynatıcı içi
    // sezon/bölüm ızgarası açılır; seçim mevcut switchEpisodeInPlayer'dan döner.
    acBolumIzgaraOverlay();
  }

  function bolumSeciciKartlariHtml({ plan, seciliSezon, filtre, sezonBolumSayilari, sezonEtiketleri, epMetaMap }) {
    const kac = (d) => String(d ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const gosterim = seciliSezon === plan.aktifSezon
      ? plan
      : bolumSeciciPlan({
        sezonSayisi: plan.sezonlar.length,
        mevcutSezon: seciliSezon,
        mevcutBolum: 0,
        sezonBolumSayilari,
        sezonEtiketleri
      });
    const q = String(filtre || '').trim().toLowerCase();
    const satirlar = gosterim.bolumler.filter((b) => {
      if (!q) return true;
      const meta = epMetaMap.get(b);
      const ad = String(meta?.name || '').toLowerCase();
      return String(b).includes(q) || `b${b}`.includes(q) || `${b}. bölüm`.includes(q) || ad.includes(q);
    });
    if (!satirlar.length) return { count: gosterim.bolumler.length, html: '<div class="bolum-secici-bos">Aranan bölüm bulunamadı.</div>' };
    const html = satirlar.map((b) => {
      const aktif = seciliSezon === plan.aktifSezon && b === plan.aktifBolum;
      const meta = epMetaMap.get(b);
      const rawAd = String(meta?.name || '').trim();
      const temizAd = rawAd && !/^Bölüm\s*\d+$/i.test(rawAd) ? rawAd : `${b}. Bölüm`;
      const sure = meta?.runtime ? `${meta.runtime} dk` : '';
      const prog = getMediaProgress(tmdbId, seciliSezon, b);
      const yuzde = prog ? Math.round(Number(prog.progressPercent) || 0) : 0;
      const izlendi = prog ? (prog.completed || yuzde >= 90) : false;
      const durum = aktif
        ? '<span class="bolum-secici-durum is-now">Oynuyor</span>'
        : (izlendi ? '<span class="bolum-secici-durum is-done">İzlendi</span>' : (yuzde > 3 ? `<span class="bolum-secici-durum is-prog">%${yuzde}</span>` : ''));
      return `<button type="button" class="bolum-secici-kart${aktif ? ' aktif' : ''}" data-bolum="${b}"><span class="bolum-secici-no">${String(b).padStart(2, '0')}</span><span class="bolum-secici-meta"><strong>${kac(temizAd)}</strong>${sure ? `<small>${kac(sure)}</small>` : ''}</span>${durum}</button>`;
    }).join('');
    return { count: gosterim.bolumler.length, html };
  }

  function bolumSeciciModalIcerikHtml({ kac, cleanSeriesName, currentSeason, currentEpisode, seciliSezon, filtre, plan, sezonBolumSayilari, kartlarRes }) {
    const chips = plan.sezonlar.map((s) => `<button type="button" class="bolum-secici-sezon${s === seciliSezon ? ' aktif' : ''}" data-sezon="${s}">${kac((plan.sezonEtiketleri[s] || `${s}. Sezon`) + (sezonBolumSayilari[s] ? ` (${sezonBolumSayilari[s]})` : ''))}</button>`).join('');
    const oncekiDisabled = currentEpisode <= 1 && currentSeason <= 1;
    const sonrakiDisabled = currentSeason >= plan.sezonlar.length && currentEpisode >= (getSeasonEpisodeCount(currentSeason) || kartlarRes.count);
    return `<div class="bolum-secici-kutu"><div class="bolum-secici-baslik"><div class="bolum-secici-baslik-bilgi"><span>${kac(cleanSeriesName)}</span><small>S${currentSeason} · B${currentEpisode}</small></div><button type="button" class="bolum-secici-kapat" aria-label="Kapat">✕</button></div><div class="bolum-secici-hizli"><button type="button" class="bolum-secici-hizli-btn" data-nav="prev" ${oncekiDisabled ? 'disabled' : ''}>Önceki Bölüm</button><button type="button" class="bolum-secici-hizli-btn" data-nav="next" ${sonrakiDisabled ? 'disabled' : ''}>Sonraki Bölüm</button></div>${plan.sezonlar.length > 1 ? `<div class="bolum-secici-sezonlar" aria-label="Sezonlar">${chips}</div>` : ''}${kartlarRes.count > 10 ? `<div class="bolum-secici-ara"><input type="search" class="bolum-secici-ara-input" placeholder="Bölüm no veya adıyla ara..." value="${kac(filtre)}" /></div>` : ''}<div class="bolum-secici-izgara" aria-label="Bölümler">${kartlarRes.html}</div></div>`;
  }

  function bolumSeciciSezonHazirla() {
    const sezonBolumSayilari = {};
    const sezonEtiketleri = {};
    for (const s of (Array.isArray(currentSeasonsList) ? currentSeasonsList : [])) {
      if (s && s.season_number > 0) {
        sezonBolumSayilari[s.season_number] = s.episode_count || getSeasonEpisodeCount(s.season_number) || 0;
        if (s.name) sezonEtiketleri[s.season_number] = s.name;
      }
    }
    const plan = bolumSeciciPlan({
      sezonSayisi: seriesSeasonCount || (Array.isArray(currentSeasonsList) ? currentSeasonsList.length : 0),
      mevcutSezon: currentSeason,
      mevcutBolum: currentEpisode,
      sezonBolumSayilari,
      sezonEtiketleri
    });
    return { sezonBolumSayilari, plan };
  }

  function acBolumIzgaraOverlay() {
    const mevcutOverlay = document.getElementById('bolum-secici-overlay');
    if (mevcutOverlay) { mevcutOverlay.remove(); return; }
    const kac = (d) => String(d ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const { sezonBolumSayilari, plan } = bolumSeciciSezonHazirla();
    let seciliSezon = plan.aktifSezon;
    let filtre = '';
    const overlay = document.createElement('div');
    overlay.id = 'bolum-secici-overlay';
    overlay.className = 'bolum-secici-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Bölüm seçici');
    overlay.tabIndex = -1;

    const kartlariCiz = () => {
      const izgara = overlay.querySelector('.bolum-secici-izgara');
      if (!izgara) return;
      const epMetaMap = new Map((drawerEpisodesCache.get(seciliSezon) || []).map((ep) => [Number(ep.episode_number), ep]));
      const res = bolumSeciciKartlariHtml({ plan, seciliSezon, filtre, sezonBolumSayilari, sezonEtiketleri: plan.sezonEtiketleri, epMetaMap });
      izgara.innerHTML = res.html;
      const aktifEl = izgara.querySelector('.bolum-secici-kart.aktif');
      if (aktifEl) setTimeout(() => aktifEl.scrollIntoView({ block: 'nearest' }), 30);
    };

    const ciz = () => {
      const epMetaMap = new Map((drawerEpisodesCache.get(seciliSezon) || []).map((ep) => [Number(ep.episode_number), ep]));
      const kartlarRes = bolumSeciciKartlariHtml({ plan, seciliSezon, filtre, sezonBolumSayilari, sezonEtiketleri: plan.sezonEtiketleri, epMetaMap });
      overlay.innerHTML = bolumSeciciModalIcerikHtml({ kac, cleanSeriesName, currentSeason, currentEpisode, seciliSezon, filtre, plan, sezonBolumSayilari, kartlarRes });
      overlay.querySelector('.bolum-secici-ara-input')?.addEventListener('input', (ev) => { filtre = ev.target.value || ''; kartlariCiz(); });
      overlay.querySelector('.bolum-secici-sezon.aktif')?.scrollIntoView({ inline: 'center', block: 'nearest' });
      const aktifEl = overlay.querySelector('.bolum-secici-kart.aktif');
      if (aktifEl) setTimeout(() => aktifEl.scrollIntoView({ block: 'nearest' }), 30);
      const yuklenenSezon = seciliSezon;
      if (tmdbId && !isOfflinePlayback && !drawerEpisodesCache.has(yuklenenSezon)) {
        fetchSeasonEpisodes(yuklenenSezon).then(() => { if (overlay.isConnected && seciliSezon === yuklenenSezon) kartlariCiz(); }).catch(() => {});
      }
    };
    ciz();
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay || e.target.closest('.bolum-secici-kapat')) { overlay.remove(); return; }
      const navBtn = e.target.closest('.bolum-secici-hizli-btn');
      if (navBtn) {
        const yon = navBtn.dataset.nav;
        overlay.remove();
        if (yon === 'next') switchEpisodeInPlayer(currentSeason, currentEpisode + 1);
        else if (yon === 'prev' && currentEpisode > 1) switchEpisodeInPlayer(currentSeason, currentEpisode - 1);
        else if (yon === 'prev' && currentSeason > 1) switchEpisodeInPlayer(currentSeason - 1, getSeasonEpisodeCount(currentSeason - 1) || 1);
        return;
      }
      const sezonBtn = e.target.closest('.bolum-secici-sezon');
      if (sezonBtn) { seciliSezon = Number(sezonBtn.dataset.sezon) || 1; filtre = ''; ciz(); return; }
      const bolumBtn = e.target.closest('.bolum-secici-kart');
      if (bolumBtn) {
        const b = Number(bolumBtn.dataset.bolum) || 1;
        overlay.remove();
        if (seciliSezon === currentSeason && b === currentEpisode) return;
        switchEpisodeInPlayer(seciliSezon, b);
      }
    });
    overlay.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); overlay.remove(); } });
    (document.getElementById('player-modal') || document.body).appendChild(overlay);
    overlay.focus();
  }

  const btnToggleDrawer = document.getElementById('btn-toggle-drawer');
  const btnCloseDrawer = document.getElementById('btn-close-drawer');
  const btnDrawerMobile = document.getElementById('btn-drawer-trigger-mobile');
  if (btnToggleDrawer) btnToggleDrawer.addEventListener('click', () => toggleDrawer());
  if (btnCloseDrawer) btnCloseDrawer.addEventListener('click', () => toggleDrawer(false));
  if (btnDrawerMobile) btnDrawerMobile.addEventListener('click', () => toggleDrawer());

  // --- SHORTCUTS POPOVER ---
  function toggleShortcuts(forceState) {
    const pop = document.getElementById('player-shortcuts-popover');
    if (!pop) return;
    isShortcutsOpen = (typeof forceState === 'boolean') ? forceState : !isShortcutsOpen;
    if (isShortcutsOpen) {
      pop.classList.remove('hidden');
    } else {
      pop.classList.add('hidden');
    }
  }

  const btnShortcuts = document.getElementById('btn-player-shortcuts');
  const btnCloseShortcuts = document.getElementById('btn-close-shortcuts');
  if (btnShortcuts) btnShortcuts.addEventListener('click', () => toggleShortcuts());
  if (btnCloseShortcuts) btnCloseShortcuts.addEventListener('click', () => toggleShortcuts(false));

  // --- FULLSCREEN TOGGLE ---
  const btnFullscreen = document.getElementById('btn-player-fullscreen');
  if (btnFullscreen) {
    btnFullscreen.addEventListener('click', () => {
      requestRoomFullscreen();
      const modalBox = document.getElementById('cinema-modal-box') || document.documentElement;
      const iframeEl = document.getElementById('video-iframe');
      const videoEl = document.getElementById('hls-video-player');
      const wrapper = document.getElementById('direct-video-wrapper');
      const target = wrapper || iframeEl || videoEl || modalBox;
      if (!document.fullscreenElement) {
        if (target && target.requestFullscreen) {
          target.requestFullscreen().catch(() => modalBox.requestFullscreen().catch(() => { }));
        } else if (target && target.webkitRequestFullscreen) {
          target.webkitRequestFullscreen();
        } else if (modalBox.requestFullscreen) {
          modalBox.requestFullscreen().catch(() => { });
        }
      } else {
        if (document.exitFullscreen) document.exitFullscreen().catch(() => { });
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      }
    });
  }

  // --- EKRANI DÖNDÜR (native) ---
  // Köprü metodu bu agent'ın alanı değil; yoksa nativePlayer.nativeDondur
  // telemetri bırakır ve arayüz dürüst uyarı verir.
  const btnNativeDondur = document.getElementById('btn-native-dondur');
  if (btnNativeDondur) {
    btnNativeDondur.addEventListener('click', () => {
      if (!nativeDondur()) showToast('Ekran döndürme bu cihazda kullanılamıyor.', 'info');
    });
  }

  function attachFooterNavEvents() {
    const prevEpBtn = document.getElementById('btn-prev-episode');
    if (prevEpBtn) {
      prevEpBtn.addEventListener('click', (e) => {
        e.preventDefault();
        const action = prevEpBtn.getAttribute('data-action');
        if (action === 'prev-ep' && currentEpisode > 1) {
          switchEpisodeInPlayer(currentSeason, currentEpisode - 1);
        } else if (action === 'prev-season') {
          const prevS = parseInt(prevEpBtn.getAttribute('data-prev-season'), 10) || 1;
          const prevE = parseInt(prevEpBtn.getAttribute('data-prev-ep'), 10) || 1;
          switchEpisodeInPlayer(prevS, prevE);
        }
      });
    }

    const nextEpBtn = document.getElementById('btn-next-episode');
    if (nextEpBtn) {
      nextEpBtn.addEventListener('click', (e) => {
        e.preventDefault();
        if (isOfflinePlayback) return;
        markEpisodeWatched(tmdbId, currentSeason, currentEpisode, true, {
          title: cleanSeriesName,
          posterPath,
          backdropPath,
          type: effectiveIsAnime ? 'anime' : (isSeries ? 'tv' : 'movie'),
          isAnime: effectiveIsAnime,
          duration: estimatedDuration
        });
        const action = nextEpBtn.getAttribute('data-action');
        if (action === 'next-season') {
          switchEpisodeInPlayer(currentSeason + 1, 1);
        } else {
          switchEpisodeInPlayer(currentSeason, currentEpisode + 1);
        }
      });
    }

    const episodesBtn = document.getElementById('btn-open-episodes');
    if (episodesBtn) {
      episodesBtn.addEventListener('click', (e) => {
        e.preventDefault();
        acBolumSecici();
      });
    }
  }

  attachFooterNavEvents();

  const handleToggleWatched = () => {
    if (isOfflinePlayback) return;
    isWatched = !isWatched;
    if (isSeries) {
      markEpisodeWatched(tmdbId, currentSeason, currentEpisode, isWatched, {
        title: cleanSeriesName,
        posterPath,
        backdropPath,
        type: effectiveIsAnime ? 'anime' : 'tv',
        isAnime: effectiveIsAnime,
        duration: estimatedDuration
      });
    } else {
      markMediaWatched(tmdbId, isWatched, {
        title: cleanSeriesName,
        posterPath,
        backdropPath,
        type: effectiveIsAnime ? 'anime' : 'movie',
        isAnime: effectiveIsAnime,
        duration: estimatedDuration
      });
    }

    updateWatchedUI(isWatched);
    const watchOption = modalContainer.querySelector('[data-watch-state="toggle"]');
    if (watchOption) watchOption.innerHTML = `<i data-lucide="check-circle-2"></i>${isWatched ? 'İzlenmedi olarak işaretle' : 'İzlendi olarak işaretle'}`;

    showToast(isWatched ? '✓ İzlendi olarak işaretlendi.' : 'İzlendi işareti kaldırıldı.', 'success');
    if (isSeries) renderDrawerContent();
    syncNativeKaynakDurumu();
    renderPlayerIcons(modalContainer);
  };

  const handleHalfway = () => {
    if (isOfflinePlayback) return;
    saveWatchProgress({
      id: tmdbId,
      title: cleanSeriesName,
      posterPath,
      backdropPath,
      type: effectiveIsAnime ? 'anime' : (isSeries ? 'tv' : 'movie'),
      isAnime: effectiveIsAnime,
      isSeries: isSeries,
      season: currentSeason,
      episode: currentEpisode,
      currentTime: 1200,
      duration: estimatedDuration
    });
    showToast('⏳ 20. dakikada yarıda bırakıldı olarak kaydedildi.', 'info');
  };

  const btnWatchedDesktop = document.getElementById('btn-toggle-watched-player');
  const btnWatchedMobile = document.getElementById('btn-toggle-watched-mobile');
  if (btnWatchedDesktop) btnWatchedDesktop.addEventListener('click', handleToggleWatched);
  if (btnWatchedMobile) btnWatchedMobile.addEventListener('click', handleToggleWatched);

  const btnHalfwayDesktop = document.getElementById('btn-halfway-player');
  const btnHalfwayMobile = document.getElementById('btn-halfway-mobile');
  if (btnHalfwayDesktop) btnHalfwayDesktop.addEventListener('click', handleHalfway);
  if (btnHalfwayMobile) btnHalfwayMobile.addEventListener('click', handleHalfway);

  function updateServerPillsEvents() {
    const toolbar = document.getElementById('player-server-toolbar');
    if (!toolbar) return;
    toolbar.innerHTML = renderServerPills();

    // Enable Horizontal Mouse Wheel Scroll & Touch Drag Support
    if (!toolbar.dataset.scrollAttached) {
      toolbar.dataset.scrollAttached = 'true';

      toolbar.addEventListener('wheel', (e) => {
        if (e.deltaY !== 0) {
          e.preventDefault();
          toolbar.scrollLeft += e.deltaY * 1.5;
        }
      }, { passive: false });

      // Mouse drag-to-scroll
      let isDown = false;
      let startX;
      let scrollLeft;

      toolbar.addEventListener('mousedown', (e) => {
        isDown = true;
        startX = e.pageX - toolbar.offsetLeft;
        scrollLeft = toolbar.scrollLeft;
      });
      toolbar.addEventListener('mouseleave', () => {
        isDown = false;
      });
      toolbar.addEventListener('mouseup', () => {
        isDown = false;
      });
      toolbar.addEventListener('mousemove', (e) => {
        if (!isDown) return;
        e.preventDefault();
        const x = e.pageX - toolbar.offsetLeft;
        const walk = (x - startX) * 2;
        toolbar.scrollLeft = scrollLeft - walk;
      });
    }

    toolbar.querySelectorAll('.server-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        const idx = parseInt(btn.getAttribute('data-index'), 10);
        if (idx === currentServerIndex) return;
        if (!requireRoomModerator()) return;
        if (roomSync && !isRoomControllableServer(activeServers[idx])) {
          showToast('Birlikte izleme için senkronlanabilir doğrudan bir yayın hattı seçin.', 'info');
          return;
        }

        currentServerIndex = idx;
        failoverCountInSession = 0;
        // Tek sistem: chips + akilli bar ayni anda senkron olur.
        renderSmartSourcesBar();
        toolbar.querySelectorAll('.server-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        // Scroll active button into view smoothly
        btn.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });

        updatePlayerContainer();
        showToast(`⚡ ${getSourceLabel(activeServers[idx], idx)} yayınına geçildi.`, 'info');
      });
    });
  }

  function initCustomPlayerControls(videoEl, srv) {
    if (!videoEl) return;
    const wrapper = document.getElementById('direct-video-wrapper') || videoEl.closest('.direct-video-wrapper');
    if (!wrapper) return;

    const { on, setTimeout, clearTimeout, setInterval, clearInterval } = playbackScope;

    const playBtn = wrapper.querySelector('#custom-btn-play');
    const controlsBar = wrapper.querySelector('#custom-player-controls');
    const timeDisplay = wrapper.querySelector('#custom-time-display');
    const timelineContainer = wrapper.querySelector('#custom-timeline-container');
    const playedBar = wrapper.querySelector('#custom-timeline-played');
    const bufferedBar = wrapper.querySelector('#custom-timeline-buffered');
    const thumb = wrapper.querySelector('#custom-timeline-thumb');
    const tooltip = wrapper.querySelector('#custom-timeline-tooltip');
    const volWrap = wrapper.querySelector('#custom-volume-wrap');
    const volBtn = wrapper.querySelector('#custom-btn-volume');
    const volSlider = wrapper.querySelector('#custom-volume-slider');
    const volBadge = wrapper.querySelector('#custom-volume-badge');
    const volPopover = wrapper.querySelector('#custom-volume-popover');

    const fsBtn = wrapper.querySelector('#custom-btn-fullscreen');
    const moreBtn = wrapper.querySelector('#custom-btn-more');
    const menu = wrapper.querySelector('#custom-player-menu');
    const mainView = wrapper.querySelector('#custom-menu-main');
    const subview = wrapper.querySelector('#custom-menu-subview');
    const subviewTitle = wrapper.querySelector('#custom-menu-subview-title');
    const subviewList = wrapper.querySelector('#custom-menu-options-list');
    const backBtn = wrapper.querySelector('#custom-menu-back-btn');
    const centerIndicator = wrapper.querySelector('#custom-center-play-indicator');
    const floatingPillBar = wrapper.querySelector('#custom-floating-pill-bar');

    // Keep desktop tools visible; compact screens use the overflow menu.
    if (floatingPillBar && mainView && window.matchMedia('(max-width: 1024px)').matches) mainView.prepend(floatingPillBar);

    const centerTransport = wrapper.querySelector('#custom-center-transport');
    const transportRow = wrapper.querySelector('.custom-controls-transport-row');
    if (centerTransport && transportRow) centerTransport.appendChild(transportRow);

    const audioSubPopover = wrapper.querySelector('#custom-audio-sub-popover');
    const tabAudioBtn = wrapper.querySelector('#audio-sub-tab-audio');
    const tabSubsBtn = wrapper.querySelector('#audio-sub-tab-subs');
    const paneAudio = wrapper.querySelector('#audio-sub-pane-audio');
    const paneSubs = wrapper.querySelector('#audio-sub-pane-subs');
    const listAudio = wrapper.querySelector('#audio-sub-options-audio');
    const listSubs = wrapper.querySelector('#audio-sub-options-subs');
    const closeAudioSubBtn = wrapper.querySelector('#audio-sub-close-btn');

    const rewindBtn = wrapper.querySelector('#custom-btn-rewind-10');
    const forwardBtn = wrapper.querySelector('#custom-btn-forward-10');

    const brightWrap = wrapper.querySelector('#custom-brightness-wrap');
    const brightBtn = wrapper.querySelector('#custom-btn-brightness');
    const brightSlider = wrapper.querySelector('#custom-brightness-slider');
    const brightBadge = wrapper.querySelector('#custom-brightness-badge');
    const brightPopover = wrapper.querySelector('#custom-brightness-popover');

    // Katılımcı kendi ekranındaki görüntü ve ses konforunu değiştirebilir;
    // akışı, zaman çizgisini, kaynakları ve bölüm seçimini yalnız moderatör
    // yönetir. Video alanına dokunmak kontrolleri göstermeye devam eder;
    // yalnız oynatma veya çift tıkla 10 saniye sarma çalışmaz.
    if (roomSync && !isRoomModerator()) {
      wrapper.classList.add('room-participant-locked');
      let lastLockNotice = 0;
      const isLocalOnlyControl = target => Boolean(target.closest(
        '#custom-volume-wrap, #custom-brightness-wrap, #custom-btn-fullscreen'
      ));
      // pointerdown is intentionally NOT intercepted here – on mobile it is the
      // event that drives throttledResetTimer (showing/hiding the controls overlay),
      // which is a purely local UX action that participants must always be able to trigger.
      // Actual playback mutations (play/pause, seek) happen on click / dblclick,
      // both of which are already guarded per-handler by isRoomModerator() and
      // additionally caught by the listeners below.
      const preventParticipantPlaybackControl = event => {
        if (isLocalOnlyControl(event.target)) return;
        // Allow single taps on the video element — videoEl.onclick already returns
        // early for non-moderators, so no playback mutation occurs. Blocking here
        // would also swallow the pointerdown→click pair needed to show controls.
        if (event.target.closest('video') && event.type === 'click') return;
        if (!event.target.closest('button, input, .custom-timeline-container, .custom-player-menu, .custom-binge-card, .dual-audio-bar')) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        if (Date.now() - lastLockNotice > 1800) {
          lastLockNotice = Date.now();
          showToast('Oynatma kontrolü moderatörde. Ses, parlaklık ve tam ekran sana açık.', 'info');
        }
      };
      wrapper.addEventListener('click', preventParticipantPlaybackControl, true);
      wrapper.addEventListener('dblclick', preventParticipantPlaybackControl, true);
    }

    // Faz 2 Elements
    const lockBtn = wrapper.querySelector('#custom-btn-screen-lock');
    const unlockBadge = wrapper.querySelector('#custom-btn-screen-unlock');
    const skipIntroBtn = wrapper.querySelector('#custom-btn-skip-intro');
    const bingeCard = wrapper.querySelector('#custom-binge-card');
    const bingeSecNum = wrapper.querySelector('#binge-sec-num');
    const bingeJumpBtn = wrapper.querySelector('#binge-card-jump-btn');
    const bingeCloseBtn = wrapper.querySelector('#binge-card-close-btn');
    const sleepBtn = wrapper.querySelector('#custom-btn-sleep');
    const itemSleepMenu = wrapper.querySelector('#custom-menu-item-sleep-menu');
    const activeSleepBadge = wrapper.querySelector('#custom-menu-active-sleep');
    const sleepCurtain = wrapper.querySelector('#custom-sleep-curtain');
    const gestureHud = wrapper.querySelector('#custom-gesture-hud');
    let gestureIcon = wrapper.querySelector('#gesture-hud-icon');
    const gestureText = wrapper.querySelector('#gesture-hud-text');
    const gestureFill = wrapper.querySelector('#gesture-hud-fill');

    // Cinema Ambient Mode Glow (Pure CSS GPU-free smooth ambient glow)
    const ambientBox = wrapper.querySelector('#player-ambient-glow');
    const ambientCanvas = wrapper.querySelector('#player-ambient-canvas');
    if (ambientCanvas) ambientCanvas.style.display = 'none';
    if (ambientBox) ambientBox.style.background = 'radial-gradient(circle at center, rgba(223, 255, 118, 0.16) 0%, rgba(20, 184, 166, 0.08) 50%, transparent 75%)';

    // Screen Lock State
    let isScreenLocked = false;
    if (lockBtn) {
      lockBtn.onclick = (e) => {
        e.stopPropagation();
        isScreenLocked = true;
        wrapper.classList.add('is-screen-locked');
        if (unlockBadge) unlockBadge.classList.remove('hidden');
        closeOpenControlPopovers();
        wrapper.classList.add('hide-controls');
        showToast('🔒 Ekran kilitlendi. Dokunmalar korumalı.', 'info');
      };
    }

    if (unlockBadge) {
      unlockBadge.onclick = (e) => {
        e.stopPropagation();
        isScreenLocked = false;
        wrapper.classList.remove('is-screen-locked');
        unlockBadge.classList.add('hidden');
        resetHideTimer();
        showToast('🔓 Ekran kilidi açıldı.', 'success');
      };
    }

    // Skip Intro State
    let hasSkippedIntro = false;
    if (skipIntroBtn) {
      skipIntroBtn.onclick = (e) => {
        e.stopPropagation();
        hasSkippedIntro = true;
        skipIntroBtn.classList.add('hidden');
        const cur = videoEl.currentTime || 0;
        const target = Math.max(cur + 80, 85);
        videoEl.currentTime = Math.min(videoEl.duration || target, target);
        showToast('⚡ İntro başarıyla atlandı!', 'success');
      };
    }

    // Binge Next Episode Countdown State
    let bingeTimer = null;
    let bingeDismissed = false;
    let bingeCountdown = 5;

    const resolveNextEpisodeTarget = () => {
      const epCount = getSeasonEpisodeCount(currentSeason);
      if (epCount > 0 && currentEpisode >= epCount) {
        if (currentSeasonsList.some(s => Number(s.season_number) === Number(currentSeason) + 1)) {
          return { season: Number(currentSeason) + 1, episode: 1 };
        }
        return null;
      }
      return { season: Number(currentSeason), episode: Number(currentEpisode) + 1 };
    };

    const triggerNextEpisode = () => {
      if (bingeTimer) {
        clearInterval(bingeTimer);
        bingeTimer = null;
      }
      if (bingeCard) bingeCard.classList.add('hidden');
      const target = resolveNextEpisodeTarget();
      if (target) {
        showToast(`S${target.season} · B${target.episode} açılıyor...`, 'info');
        switchEpisodeInPlayer(target.season, target.episode);
      }
    };

    // Bölüm bittiğinde detaya atmadan doğrudan oynatıcı içinde 5 sn geri sayım
    // ("Şimdi Geç" = anında geç, "İptal" = oynatıcıyı kapatıp detay sayfasına dön).
    const showPostPlayCard = (finalBolumMu) => {
      if (bingeCard) bingeCard.classList.add('hidden');
      const existingCard = wrapper.querySelector('#custom-post-play-card');
      if (existingCard) existingCard.remove();
      const target = finalBolumMu ? null : resolveNextEpisodeTarget();
      const isFinal = !target;
      let kalan = 5;
      const baslik = isFinal
        ? 'Sezon tamamlandı'
        : `Bölüm bitti · S${target.season} B${target.episode} başlıyor`;
      const aciklama = isFinal
        ? 'İzlediğin için teşekkürler.'
        : `<span id="post-play-countdown">${kalan}</span> saniye içinde sonraki bölüme geçiliyor...`;
      const cardHtml = `
        <div id="custom-post-play-card" class="post-play-card" role="dialog" aria-labelledby="post-play-title">
          <div class="post-play-body">
            <span class="post-play-tag">${isFinal ? 'Final' : 'Sonraki Bölüm'}</span>
            <h3 class="post-play-title" id="post-play-title">${baslik}</h3>
            <p class="post-play-sub">${aciklama}</p>
          </div>
          <div class="post-play-actions">
            <button id="post-play-resume" class="post-play-main-btn" type="button">${isFinal ? 'Detaya Dön' : 'Şimdi Geç'}</button>
            <button id="post-play-cancel" class="post-play-cancel-btn" type="button">İptal</button>
          </div>
        </div>
      `;
      wrapper.insertAdjacentHTML('beforeend', cardHtml);
      const card = wrapper.querySelector('#custom-post-play-card');
      if (!card) return;
      let kapandi = false;
      let tickInterval = null;
      const removeCard = () => {
        if (kapandi) return;
        kapandi = true;
        if (tickInterval) { clearInterval(tickInterval); tickInterval = null; }
        card.remove();
      };
      if (!isFinal) {
        tickInterval = setInterval(() => {
          kalan -= 1;
          const el = card.querySelector('#post-play-countdown');
          if (el) el.textContent = String(Math.max(0, kalan));
          if (kalan <= 0) {
            removeCard();
            switchEpisodeInPlayer(target.season, target.episode);
          }
        }, 1000);
      }
      card.addEventListener('click', (e) => e.stopPropagation());
      card.querySelector('#post-play-resume')?.addEventListener('click', (e) => {
        e.stopPropagation();
        removeCard();
        if (isFinal) closeModal();
        else switchEpisodeInPlayer(target.season, target.episode);
      });
      card.querySelector('#post-play-cancel')?.addEventListener('click', (e) => {
        e.stopPropagation();
        removeCard();
        closeModal();
      });
    };

    if (bingeJumpBtn) {
      bingeJumpBtn.onclick = (e) => {
        e.stopPropagation();
        triggerNextEpisode();
      };
    }

    if (bingeCloseBtn) {
      bingeCloseBtn.onclick = (e) => {
        e.stopPropagation();
        bingeDismissed = true;
        if (bingeTimer) {
          clearInterval(bingeTimer);
          bingeTimer = null;
        }
        if (bingeCard) bingeCard.classList.add('hidden');
      };
    }

    // 1. Play / Pause & Skip Control
    const updatePlayState = () => {
      const isPaused = videoEl.paused;
      if (playBtn && playBtn.dataset.paused !== String(isPaused)) {
        playBtn.dataset.paused = String(isPaused);
        playBtn.innerHTML = `<i data-lucide="${isPaused ? 'play' : 'pause'}" style="width: 20px; height: 20px;"></i>`;
        renderPlayerIcons(playBtn);
      }
      if (isPaused) {
        wrapper.classList.remove('hide-controls');
      }
    };

    const togglePlay = () => {
      if (videoEl.paused) {
        videoEl.play().catch(() => { });
        showCenterAnimation('play');
      } else {
        videoEl.pause();
        showCenterAnimation('pause');
      }
      cpDokun('light');
    };

    const skipTime = (seconds) => {
      const cur = videoEl.currentTime || 0;
      const dur = videoEl.duration || Infinity;
      const target = Math.max(0, Math.min(dur, cur + seconds));
      videoEl.currentTime = target;
      // seeked olayı bazı HLS kaynaklarında geç düşer; hedef zamanı anında
      // odaya ilet ki diğer oynatıcı beklemesin.
      emitRoomSync?.('seek', { time: target });
      showCenterAnimation(seconds > 0 ? 'rotate-cw' : 'rotate-ccw');
      showToast(seconds > 0 ? '⏩ +10 saniye' : '⏪ -10 saniye', 'info');
      cpDokun('light');
    };

    // Delegate compact transport clicks from the controls layer. This keeps
    // them responsive even when the icon subtree is re-rendered by Lucide.
    if (centerTransport) on(centerTransport, 'click', (e) => {
      const button = e.target.closest('#custom-btn-play, #custom-btn-rewind-10, #custom-btn-forward-10');
      if (!button) return;
      e.preventDefault();
      e.stopPropagation();
      if (button.id === 'custom-btn-play') togglePlay();
      else if (button.id === 'custom-btn-rewind-10') skipTime(-10);
      else skipTime(10);
    }, true);

    // Brightness Control
    let currentBrightness = roomCtrl.getRoomPlaybackSettings().brightness;
    const setBrightness = (pct, publish = true) => {
      currentBrightness = Math.max(30, Math.min(150, pct));
      roomCtrl.getRoomPlaybackSettings().brightness = currentBrightness;
      videoEl.style.filter = `brightness(${currentBrightness / 100})`;
      if (brightSlider) brightSlider.value = currentBrightness;
      if (brightBadge) brightBadge.textContent = `%${currentBrightness}`;
      const brightMenuSub = wrapper.querySelector('#custom-menu-active-brightness');
      if (brightMenuSub) brightMenuSub.textContent = `%${currentBrightness}`;
      if (publish && typeof emitRoomSync === 'function') emitRoomSync('settings');
    };

    if (brightPopover) {
      brightPopover.onclick = (e) => e.stopPropagation();
      brightPopover.ontouchstart = (e) => e.stopPropagation();
    }

    if (brightSlider) {
      brightSlider.oninput = (e) => {
        e.stopPropagation();
        resetPopoverHideTimer();
        setBrightness(parseInt(brightSlider.value, 10));
      };
    }
    if (brightBtn) {
      brightBtn.onclick = (e) => {
        e.stopPropagation();
        if (brightWrap) {
          const isOpen = brightWrap.classList.contains('is-open');
          if (volWrap) volWrap.classList.remove('is-open');
          if (isOpen) {
            brightWrap.classList.remove('is-open');
            resetHideTimer();
          } else {
            brightWrap.classList.add('is-open');
            resetPopoverHideTimer();
          }
        }
      };
    }

    const showCenterAnimation = (iconName) => {
      if (!centerIndicator) return;
      centerIndicator.innerHTML = `<i data-lucide="${iconName}" style="width: 32px; height: 32px;"></i>`;
      renderPlayerIcons(centerIndicator);
      centerIndicator.classList.add('animate');
      setTimeout(() => centerIndicator.classList.remove('animate'), 350);
    };

    let lastRoomSyncHeartbeat = 0;
    let lastRoomProgressReport = 0;
    let roomHealthTimer = null;
    const reportSmoothRoomProgress = () => {
      if (!roomSync?.roomCode || isRoomModerator() || roomCtrl.getRoomSyncMode() !== 'smooth') return;
      const now = Date.now();
      if (now - lastRoomProgressReport < 5000) return;
      lastRoomProgressReport = now;
      window.dispatchEvent(new CustomEvent('cinepulse:room-playback-progress', {
        detail: {
          roomCode: roomSync.roomCode,
          time: oynatmaKonum(),
          playing: oynatmaOynuyor(),
          buffering: !nativeOynatma.aktif && !videoEl.paused && videoEl.readyState < HTMLMediaElement.HAVE_FUTURE_DATA
        }
      }));
    };
    const reportRoomPlaybackHealth = status => {
      if (!roomSync?.roomCode || isRoomModerator() || roomCtrl.getRoomSyncMode() !== 'strict') return;
      let bufferedAhead = 0;
      if (nativeOynatma.aktif) {
        // Native tampon WebView'den okunamaz; oynatıcı sağlıklı sayılır.
        bufferedAhead = 30;
      } else {
        try {
          for (let index = 0; index < videoEl.buffered.length; index += 1) {
            if (videoEl.buffered.start(index) <= videoEl.currentTime && videoEl.buffered.end(index) >= videoEl.currentTime) {
              bufferedAhead = Math.max(0, videoEl.buffered.end(index) - videoEl.currentTime);
              break;
            }
          }
        } catch (_) { }
      }
      window.dispatchEvent(new CustomEvent('cinepulse:room-playback-health', {
        detail: { roomCode: roomSync.roomCode, status, bufferedAhead }
      }));
    };
    const emitRoomSync = (action, overrides = {}) => {
      if (!roomSync?.roomCode || roomCtrl.getApplyingRoomSync() || Date.now() < roomCtrl.getSuppressRoomSyncUntil() || !Number.isFinite(oynatmaKonum())) return;
      window.dispatchEvent(new CustomEvent('cinepulse:player-sync', {
        detail: {
          roomCode: roomSync.roomCode,
          mediaId: roomSync.mediaId,
          type: roomSync.type,
          season: currentSeason,
          episode: currentEpisode,
          action,
          source: getRoomSourceDescriptor(),
          audioTrack: nativeOynatma.aktif ? null : (videoEl._currentAudioTrack || null),
          settings: { ...roomCtrl.getRoomPlaybackSettings(), volume: videoEl.volume, muted: videoEl.muted },
          time: Number.isFinite(overrides.time) ? overrides.time : oynatmaKonum(),
          playing: typeof overrides.playing === 'boolean' ? overrides.playing : oynatmaOynuyor(),
          issuedAt: Date.now()
        }
      }));
    };

    const initRoomSettings = roomCtrl.getRoomPlaybackSettings();
    videoEl.playbackRate = initRoomSettings.speed;
    setBrightness(initRoomSettings.brightness, false);

    // Oda komutu video hazır olmadan gelirse, kaynak kurulunca aynen uygula.
    const queuedRoomPlayback = roomCtrl.getPendingRoomPlayback();
    if (queuedRoomPlayback) {
      roomCtrl.setPendingRoomPlayback(null);
      window.setTimeout(() => applyRemoteRoomPlayback(queuedRoomPlayback), 0);
    }
    if (playBtn) playBtn.onclick = (e) => { e.stopPropagation(); togglePlay(); };
    videoEl.onclick = (e) => {
      if (isScreenLocked) return;
      if (roomSync && !isRoomModerator()) return;
      const hadOpen = (brightWrap && brightWrap.classList.contains('is-open')) ||
        (volWrap && volWrap.classList.contains('is-open')) ||
        (menu && !menu.classList.contains('hidden'));
      if (hadOpen) {
        closeOpenControlPopovers();
        return;
      }
      // A tap on the video reveals controls through pointerdown. Pausing here
      // made every ordinary mobile tap look like playback had frozen.
      if (e.pointerType === 'touch' || window.matchMedia('(pointer: coarse)').matches) return;
      togglePlay();
    };

    on(videoEl, 'play', () => {
      updatePlayState();
      resetHideTimer();
      emitRoomSync('play');
    });
    on(videoEl, 'playing', () => resetHideTimer());
    on(videoEl, 'playing', () => {
      if (roomHealthTimer) clearTimeout(roomHealthTimer);
      reportRoomPlaybackHealth('ready');
    });
    on(videoEl, 'canplay', () => {
      if (roomHealthTimer) clearTimeout(roomHealthTimer);
      reportRoomPlaybackHealth('ready');
    });
    on(videoEl, 'waiting', () => {
      if (roomHealthTimer) clearTimeout(roomHealthTimer);
      roomHealthTimer = setTimeout(() => reportRoomPlaybackHealth('buffering'), 900);
    });
    on(videoEl, 'stalled', () => {
      if (roomHealthTimer) clearTimeout(roomHealthTimer);
      roomHealthTimer = setTimeout(() => reportRoomPlaybackHealth('buffering'), 900);
    });
    on(videoEl, 'pause', () => {
      updatePlayState();
      handleVideoProgressUpdate(true);
      emitRoomSync('pause');
    });
    on(videoEl, 'ended', () => {
      cpDokun('light');
      updatePlayState();
      persistCurrentProgress(videoEl.duration || videoEl.currentTime, videoEl.duration, true, true);
      if (roomSync?.roomCode && roomCtrl.getRoomSyncMode() === 'smooth') {
        window.dispatchEvent(new CustomEvent('cinepulse:room-playback-finished', {
          detail: { roomCode: roomSync.roomCode, mediaId: roomSync.mediaId, type: roomSync.type, season: currentSeason, episode: currentEpisode }
        }));
      }
      // Uyku zamanlayıcısı "Bölüm Bitince" seçiliyse otomatik sonraki bölüme geçme.
      if (sleepState.mode === 'end-of-episode') {
        if (typeof videoEl._triggerSleepMode === 'function') videoEl._triggerSleepMode();
        return;
      }
      // Bölüm bittiğinde detaya atma: doğrudan 5 sn geri sayımla sonraki bölüme geç
      // (kullanıcı İptal derse oynatıcı kapanıp detaya döner).
      if (isSeries) {
        const currentSeasonEpCount = getSeasonEpisodeCount(currentSeason);
        const hasNextSeason = currentSeasonsList.some(s => Number(s.season_number) === Number(currentSeason) + 1);
        const finalBolumMu = currentSeasonEpCount > 0 && currentEpisode >= currentSeasonEpCount && !hasNextSeason;
        showPostPlayCard(finalBolumMu);
      }
      startRoomFinishDecision();
    });
    on(videoEl, 'seeking', () => emitRoomSync('seek'));
    on(videoEl, 'seeked', () => {
      handleVideoProgressUpdate(true);
      emitRoomSync('seek');
    });
    on(videoEl, 'ratechange', () => {
      roomCtrl.getRoomPlaybackSettings().speed = videoEl.playbackRate || 1;
      emitRoomSync('settings');
    });
    on(videoEl, 'volumechange', () => emitRoomSync('settings'));
    // `timeupdate` stops while a weak connection is buffering. Keep sending
    // progress in that state as well, otherwise the moderator never learns
    // that the difference has crossed the safety threshold.
    playbackScope.setInterval(reportSmoothRoomProgress, 5000);

    const handleVideoProgressUpdate = (force = false, isPaused = null) => {
      if (!videoEl) return;
      const cur = videoEl.currentTime;
      const dur = videoEl.duration;
      if (isNaN(cur) || cur < 0) return;
      const pausedState = (isPaused !== null) ? isPaused : videoEl.paused;
      persistCurrentProgress(cur, dur, null, force, pausedState);
    };
    videoEl._persistProgress = handleVideoProgressUpdate;

    playbackScope.on(videoEl, 'pause', () => {
      handleVideoProgressUpdate(true, true);
    });
    playbackScope.on(videoEl, 'play', () => {
      handleVideoProgressUpdate(true, false);
    });

    // 2. Timeline and Time Update
    const updateTimeAndTimeline = () => {
      const cur = videoEl.currentTime || 0;
      const dur = videoEl.duration || 0;
      simulatedCurrentTime = Math.round(cur);

      if (timeDisplay) {
        timeDisplay.textContent = `${formatSecondsToTime(cur)} / ${formatSecondsToTime(dur)}`;
      }
      const curDisplay = wrapper.querySelector('#custom-time-current');
      if (curDisplay) {
        curDisplay.textContent = formatSecondsToTime(cur);
      }
      const durDisplay = wrapper.querySelector('#custom-time-duration');
      if (durDisplay) {
        durDisplay.textContent = dur > 0 ? formatSecondsToTime(dur) : '00:00';
      }
      const remainingDisplay = wrapper.querySelector('#custom-time-remaining');
      if (remainingDisplay) {
        const remaining = Math.max(0, dur - cur);
        remainingDisplay.textContent = dur > 0 ? `-${formatSecondsToTime(remaining)}` : '0:00';
      }
      if (dur > 0) {
        const pct = Math.min(100, Math.max(0, (cur / dur) * 100));
        if (playedBar) playedBar.style.width = `${pct}%`;
        if (thumb) thumb.style.left = `${pct}%`;

        if (videoEl.buffered && videoEl.buffered.length > 0) {
          for (let i = videoEl.buffered.length - 1; i >= 0; i--) {
            if (videoEl.buffered.start(i) <= cur) {
              const bufEnd = videoEl.buffered.end(i);
              const bufPct = Math.min(100, (bufEnd / dur) * 100);
              if (bufferedBar) bufferedBar.style.width = `${bufPct}%`;
              break;
            }
          }
        }
      }

      // Skip intro trigger
      if (skipIntroBtn) {
        if (cur >= 10 && cur <= 90 && !hasSkippedIntro) {
          skipIntroBtn.classList.remove('hidden');
        } else {
          skipIntroBtn.classList.add('hidden');
        }
      }

      // Binge Watch Next Episode countdown trigger
      // "Bölüm Bitince" uyku zamanlayıcısı aktifken erken sonraki bölüme atlama yapma.
      if (bingeCard && isSeries && dur > 70 && sleepState.mode !== 'end-of-episode') {
        const remaining = dur - cur;
        if (remaining <= 40 && remaining > 3 && !bingeDismissed && !bingeTimer) {
          bingeCard.classList.remove('hidden');
          renderPlayerIcons(bingeCard);
          bingeCountdown = 5;
          if (bingeSecNum) bingeSecNum.textContent = bingeCountdown;
          bingeTimer = setInterval(() => {
            bingeCountdown--;
            if (bingeSecNum) bingeSecNum.textContent = bingeCountdown;
            if (bingeCountdown <= 0) {
              clearInterval(bingeTimer);
              bingeTimer = null;
              triggerNextEpisode();
            }
          }, 1000);
        }
      }
    };

    on(videoEl, 'timeupdate', updateTimeAndTimeline);
    playbackScope.on(videoEl, 'timeupdate', () => {
      const now = Date.now();
      if (now - lastRoomSyncHeartbeat > 2000) {
        lastRoomSyncHeartbeat = now;
        emitRoomSync('state');
      }
      reportSmoothRoomProgress();
      if (roomSync?.roomCode && isRoomModerator() && roomCtrl.getRoomSyncMode() === 'smooth' && roomCtrl.hasHeldParticipants()) {
        const heldMap = roomCtrl.getHeldParticipants();
        heldMap.forEach((heldTime, participantId) => {
          if (videoEl.currentTime >= heldTime - 20) {
            heldMap.delete(participantId);
            window.dispatchEvent(new CustomEvent('cinepulse:room-playback-checkpoint', {
              detail: { roomCode: roomSync.roomCode, targetId: participantId, action: 'resume', mediaId: roomSync.mediaId, type: roomSync.type }
            }));
          }
        });
      }
    });
    on(videoEl, 'durationchange', updateTimeAndTimeline);
    on(videoEl, 'loadedmetadata', updateTimeAndTimeline);
    on(videoEl, 'canplay', updateTimeAndTimeline);
    on(videoEl, 'progress', updateTimeAndTimeline);
    // Some HLS/native WebView combinations throttle `timeupdate` for long
    // stretches. Keep the visible clock and seek bar in sync with currentTime
    // while playback is active, without polling while paused.
    const timelineRefreshTimer = setInterval(() => {
      if (!videoEl.paused && !videoEl.ended) updateTimeAndTimeline();
    }, 300);

    // Commit one seek per drag, avoiding a decoder/network restart per mousemove.
    if (timelineContainer) {
      let pendingSeek = null;
      const previewSeek = (e) => {
        const rect = timelineContainer.getBoundingClientRect();
        if (!rect.width || !Number.isFinite(videoEl.duration) || videoEl.duration <= 0) return;
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        pendingSeek = ratio * videoEl.duration;
        if (thumb) thumb.style.left = `${ratio * 100}%`;
        if (playedBar) playedBar.style.width = `${ratio * 100}%`;
      };
      on(timelineContainer, 'pointerdown', (e) => {
        if (e.button !== 0 || isScreenLocked) return;
        e.preventDefault();
        timelineContainer.setPointerCapture(e.pointerId);
        previewSeek(e);
      });
      on(timelineContainer, 'pointermove', (e) => {
        if (timelineContainer.hasPointerCapture(e.pointerId)) previewSeek(e);
        if (!tooltip) return;
        const rect = timelineContainer.getBoundingClientRect();
        if (!rect.width) return;
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        tooltip.textContent = formatSecondsToTime(ratio * (videoEl.duration || 0));
        tooltip.style.left = `${ratio * 100}%`;
      });
      on(timelineContainer, 'pointerup', (e) => {
        const committedSeek = pendingSeek;
        if (committedSeek !== null) {
          videoEl.currentTime = committedSeek;
          emitRoomSync('seek', { time: committedSeek });
        }
        pendingSeek = null;
        if (timelineContainer.hasPointerCapture(e.pointerId)) timelineContainer.releasePointerCapture(e.pointerId);
        resetHideTimer();
      });
      on(timelineContainer, 'pointercancel', () => {
        pendingSeek = null;
        updateTimeAndTimeline();
        resetHideTimer();
      });
    }

    // 3. Volume Control
    const updateVolumeUI = () => {
      const vol = videoEl.muted ? 0 : videoEl.volume;
      if (volSlider) volSlider.value = vol;
      if (volBadge) volBadge.textContent = videoEl.muted ? '%0' : `%${Math.round(vol * 100)}`;
      if (volBtn) {
        let iconName = 'volume-2';
        if (videoEl.muted || vol === 0) iconName = 'volume-x';
        else if (vol < 0.5) iconName = 'volume-1';
        volBtn.innerHTML = `<i data-lucide="${iconName}" style="width: 20px; height: 20px;"></i>`;
        renderPlayerIcons(volBtn);
      }
    };

    if (volPopover) {
      volPopover.onclick = (e) => e.stopPropagation();
      volPopover.ontouchstart = (e) => e.stopPropagation();
    }

    if (volBtn) {
      volBtn.onclick = (e) => {
        e.stopPropagation();
        if (volWrap) {
          const isOpen = volWrap.classList.contains('is-open');
          if (brightWrap) brightWrap.classList.remove('is-open');
          const isTouch = window.matchMedia('(pointer: coarse)').matches;
          if (isTouch) {
            if (isOpen) {
              volWrap.classList.remove('is-open');
              resetHideTimer();
            } else {
              volWrap.classList.add('is-open');
              resetPopoverHideTimer();
            }
          } else {
            videoEl.muted = !videoEl.muted;
            updateVolumeUI();
          }
        } else {
          videoEl.muted = !videoEl.muted;
          updateVolumeUI();
        }
      };
    }

    if (volSlider) {
      volSlider.oninput = (e) => {
        e.stopPropagation();
        resetPopoverHideTimer();
        videoEl.volume = parseFloat(volSlider.value);
        videoEl.muted = false;
        updateVolumeUI();
      };
    }

    // 4. Fullscreen & Video Gestures (Double click left: -10s, right: +10s, middle: fullscreen)
    const toggleFullscreen = () => {
      if (!document.fullscreenElement) {
        // Tek tam ekran hedefi özel player kabıdır. Böylece dokunmatik jestler,
        // kilit, parlaklık, ses ve özel zaman çizgisi mobilde de korunur.
        if (wrapper.requestFullscreen) wrapper.requestFullscreen();
        else if (wrapper.webkitRequestFullscreen) wrapper.webkitRequestFullscreen();
        else if (videoEl.requestFullscreen) videoEl.requestFullscreen().catch(() => { });
        else if (wrapper.webkitRequestFullscreen) wrapper.webkitRequestFullscreen();
      } else {
        if (document.exitFullscreen) document.exitFullscreen();
        else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
      }
    };

    if (fsBtn) fsBtn.onclick = (e) => { e.stopPropagation(); requestRoomFullscreen(); toggleFullscreen(); };
    videoEl.ondblclick = (e) => {
      e.stopPropagation();
      const rect = videoEl.getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      if (clickX < rect.width * 0.35) {
        skipTime(-10);
      } else if (clickX > rect.width * 0.65) {
        skipTime(10);
      } else {
        toggleFullscreen();
      }
    };

    on(document, 'fullscreenchange', () => {
      resetHideTimer();
      const isFs = !!document.fullscreenElement;
      if (fsBtn) {
        fsBtn.innerHTML = `<i data-lucide="${isFs ? 'minimize' : 'maximize'}" style="width: 20px; height: 20px;"></i>`;
        renderPlayerIcons(fsBtn);
      }
    });

    // 5. Inactivity Auto-hide Controls & Popovers
    let hideTimeout = null;
    let popoverHideTimeout = null;

    const closeOpenControlPopovers = (restart = true) => {
      if (brightWrap) brightWrap.classList.remove('is-open');
      if (volWrap) volWrap.classList.remove('is-open');
      if (menu) menu.classList.add('hidden');
      if (audioSubPopover) audioSubPopover.classList.add('hidden');
      if (popoverHideTimeout) {
        clearTimeout(popoverHideTimeout);
        popoverHideTimeout = null;
      }
      if (restart) resetHideTimer();
    };

    const resetPopoverHideTimer = () => {
      resetHideTimer();
      if (hideTimeout) clearTimeout(hideTimeout);
      if (popoverHideTimeout) clearTimeout(popoverHideTimeout);
      popoverHideTimeout = setTimeout(() => {
        closeOpenControlPopovers();
      }, 3500);
    };

    const modalBox = document.getElementById('cinema-modal-box');

    const resetHideTimer = () => {
      if (isScreenLocked) {
        wrapper.classList.add('hide-controls');
        if (modalBox) modalBox.classList.add('hide-controls');
        return;
      }
      wrapper.classList.remove('hide-controls');
      if (modalBox) modalBox.classList.remove('hide-controls');
      if (hideTimeout) clearTimeout(hideTimeout);
      if (!videoEl.paused && !videoEl.ended) {
        hideTimeout = setTimeout(() => {
          if (!videoEl.paused) {
            wrapper.classList.add('hide-controls');
            if (modalBox) modalBox.classList.add('hide-controls');
            closeOpenControlPopovers(false);
          }
        }, 3000);
      }
    };

    let lastPointerReset = 0;
    const throttledResetTimer = () => {
      const now = Date.now();
      if (now - lastPointerReset < 300) return;
      lastPointerReset = now;
      resetHideTimer();
    };
    on(wrapper, 'pointerenter', (e) => {
      if (e.pointerType === 'mouse') throttledResetTimer();
    });
    on(wrapper, 'pointerdown', throttledResetTimer);
    on(modalContainer, 'focusin', resetHideTimer);
    on(wrapper, 'mouseleave', () => {
      if (!videoEl.paused) {
        wrapper.classList.add('hide-controls');
        if (modalBox) modalBox.classList.add('hide-controls');
        closeOpenControlPopovers(false);
      }
    });

    // 6. Three-Dots Menu Toggle & Navigation
    if (moreBtn && menu) {
      moreBtn.onclick = (e) => {
        e.stopPropagation();
        const willOpen = menu.classList.contains('hidden');
        if (willOpen) {
          showMainMenu();
          menu.classList.remove('hidden');
          wrapper.classList.remove('hide-controls');
          resetPopoverHideTimer();
        } else {
          closeOpenControlPopovers();
        }
      };

      on(document, 'click', (e) => {
        if (!wrapper.contains(e.target) || (!menu.contains(e.target) && !moreBtn.contains(e.target))) {
          menu.classList.add('hidden');
        }
        if (brightWrap && !brightWrap.contains(e.target)) {
          brightWrap.classList.remove('is-open');
        }
        if (volWrap && !volWrap.contains(e.target)) {
          volWrap.classList.remove('is-open');
        }
      });

      const subAudioBtn = wrapper.querySelector('#custom-btn-subtitles-audio');
      if (subAudioBtn && menu) {
        subAudioBtn.onclick = (e) => {
          e.stopPropagation();
          const willOpen = menu.classList.contains('hidden');
          if (willOpen) {
            showMainMenu();
            const subsItem = wrapper.querySelector('#custom-menu-item-subs');
            if (subsItem) subsItem.click();
            menu.classList.remove('hidden');
            wrapper.classList.remove('hide-controls');
            resetPopoverHideTimer();
          } else {
            closeOpenControlPopovers();
          }
        };
      }

      // --- Floating Pill Bar Controls ---
      // 1. Sığdır (Fit / Cover / Contain / Fill)
      const pillFitBtn = wrapper.querySelector('#pill-btn-fit');
      const pillFitLabel = wrapper.querySelector('#pill-fit-label');
      let currentFitMode = 'contain';
      if (pillFitBtn) {
        pillFitBtn.onclick = (e) => {
          e.stopPropagation();
          if (currentFitMode === 'contain') {
            currentFitMode = 'cover';
            videoEl.style.objectFit = 'cover';
            if (pillFitLabel) pillFitLabel.textContent = 'Kapla';
            pillFitBtn.classList.add('active');
            showToast('⛶ Görüntü: Ekranı Kapla (Cover)', 'info');
          } else if (currentFitMode === 'cover') {
            currentFitMode = 'fill';
            videoEl.style.objectFit = 'fill';
            if (pillFitLabel) pillFitLabel.textContent = 'Yay';
            pillFitBtn.classList.add('active');
            showToast('⛶ Görüntü: Ekrana Yay (Fill)', 'info');
          } else {
            currentFitMode = 'contain';
            videoEl.style.objectFit = 'contain';
            if (pillFitLabel) pillFitLabel.textContent = 'Sığdır';
            pillFitBtn.classList.remove('active');
            showToast('⛶ Görüntü: Orijinal Oran (Contain)', 'info');
          }
        };
      }

      // 2. Oynatma Hızı (Playback Speed: 1x, 1.25x, 1.5x, 2x, 0.75x)
      const pillSpeedBtn = wrapper.querySelector('#pill-btn-speed');
      const pillSpeedLabel = wrapper.querySelector('#pill-speed-label');
      const speedOptions = [1, 1.25, 1.5, 2, 0.75];
      let speedIdx = 0;
      if (pillSpeedBtn) {
        pillSpeedBtn.onclick = (e) => {
          e.stopPropagation();
          speedIdx = (speedIdx + 1) % speedOptions.length;
          const targetSpeed = speedOptions[speedIdx];
          videoEl.playbackRate = targetSpeed;
          if (pillSpeedLabel) pillSpeedLabel.textContent = `${targetSpeed}x`;
          pillSpeedBtn.classList.toggle('active', targetSpeed !== 1);
          showToast(`⏱ Oynatma Hızı: ${targetSpeed}x`, 'info');
        };
      }

      // 3. Altyazı (Subtitles Trigger directly into Subtitles Submenu)
      const pillSubsBtn = wrapper.querySelector('#pill-btn-subs');
      if (pillSubsBtn && menu) {
        pillSubsBtn.onclick = (e) => {
          e.stopPropagation();
          const isCurrentOpen = !menu.classList.contains('hidden') && subviewTitle?.textContent === 'Altyazılar';
          if (isCurrentOpen) {
            menu.classList.add('hidden');
            return;
          }
          renderSubsSubmenu();
          menu.classList.remove('hidden');
          wrapper.classList.remove('hide-controls');
          resetPopoverHideTimer();
        };
      }

      // 4. Ses (Audio / Dubbing Selection directly into Audio Submenu)
      const pillAudioBtn = wrapper.querySelector('#pill-btn-audio');
      if (pillAudioBtn && menu) {
        pillAudioBtn.onclick = (e) => {
          e.stopPropagation();
          const isCurrentOpen = !menu.classList.contains('hidden') && subviewTitle?.textContent === 'Ses Kanalları';
          if (isCurrentOpen) {
            menu.classList.add('hidden');
            return;
          }
          renderAudioSubmenu();
          menu.classList.remove('hidden');
          wrapper.classList.remove('hide-controls');
          resetPopoverHideTimer();
        };
      }

      // 5. Kaynaklar (Sources / Streaming Servers Modal Trigger)
      const pillSourcesBtn = wrapper.querySelector('#pill-btn-sources');
      if (pillSourcesBtn) {
        pillSourcesBtn.onclick = (e) => {
          e.stopPropagation();
          toggleSourcesPopover(true);
        };
      }

      const scrollToSectionWithGlow = (targetSec, toastMsg) => {
        if (!targetSec) return;
        if (document.fullscreenElement) {
          try { document.exitFullscreen?.(); } catch (_) { }
        }
        const modalContent = modalContainer.querySelector('.player-modal-content') || modalContainer.querySelector('.cinema-modal-box') || document.querySelector('.cinema-modal-box');
        if (modalContent) {
          const contentRect = modalContent.getBoundingClientRect();
          const targetRect = targetSec.getBoundingClientRect();
          const scrollTarget = modalContent.scrollTop + (targetRect.top - contentRect.top) - 18;
          modalContent.scrollTo({ top: Math.max(0, scrollTarget), behavior: 'smooth' });
        } else {
          targetSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
        targetSec.classList.remove('section-interaction-highlight');
        void targetSec.offsetWidth; // trigger reflow
        targetSec.classList.add('section-interaction-highlight');
        setTimeout(() => {
          targetSec.classList.remove('section-interaction-highlight');
        }, 2200);
        if (toastMsg) showToast(toastMsg, 'info');
      };

      // 6. Bölümler (Episodes list smooth scroll + highlight glow)
      const pillEpisodesBtn = wrapper.querySelector('#pill-btn-episodes') || wrapper.querySelector('#player-link-episodes');
      if (pillEpisodesBtn) {
        pillEpisodesBtn.onclick = (e) => {
          e.stopPropagation();
          const seasonsSec = modalContainer.querySelector('.dizisol-seasons-section') || modalContainer.querySelector('#dizisol-seasons-section');
          scrollToSectionWithGlow(seasonsSec, 'Bölümler listesine gidildi');
        };
      }

      // 7. Benzerleri (Similar titles smooth scroll + highlight glow)
      const pillSimilarBtn = wrapper.querySelector('#pill-btn-similar') || wrapper.querySelector('#player-link-similar');
      if (pillSimilarBtn) {
        pillSimilarBtn.onclick = (e) => {
          e.stopPropagation();
          const targetSec = modalContainer.querySelector('#dizisol-similar-section') || modalContainer.querySelector('#dizisol-movie-section') || modalContainer.querySelector('.dizisol-seasons-section');
          scrollToSectionWithGlow(targetSec, 'Benzer yapımlar bölümüne gidildi');
        };
      }
    }

    const showMainMenu = () => {
      if (mainView) mainView.classList.remove('hidden');
      if (subview) subview.classList.add('hidden');
      updateMenuLabels();
    };

    const showSubView = (title, itemsHtml) => {
      if (mainView) mainView.classList.add('hidden');
      if (subview) subview.classList.remove('hidden');
      if (subviewTitle) subviewTitle.textContent = title;
      if (subviewList) {
        subviewList.innerHTML = itemsHtml;
        renderPlayerIcons(subviewList);
      }
      renderPlayerIcons(backBtn);
    };

    if (backBtn) {
      backBtn.onclick = (e) => {
        e.stopPropagation();
        showMainMenu();
      };
    }

    const updateMenuLabels = () => {
      const audioSub = wrapper.querySelector('#custom-menu-active-audio');
      if (audioSub) {
        if (activeHlsInstance && activeHlsInstance.audioTracks && activeHlsInstance.audioTracks.length > 1) {
          const act = activeHlsInstance.audioTracks[activeHlsInstance.audioTrack];
          let label = act ? (act.name || act.lang || `Ses ${activeHlsInstance.audioTrack + 1}`) : 'Otomatik';
          if (/tr|turk/i.test(label)) label = 'Türkçe Dublaj';
          else if (/en|eng|orig/i.test(label)) label = 'Orijinal (İngilizce)';
          audioSub.textContent = label;
        } else if (videoEl._currentAudioTrack) {
          audioSub.textContent = videoEl._currentAudioTrack === 'dubbed' ? 'Türkçe Dublaj' : 'Orijinal Ses';
        } else {
          audioSub.textContent = currentCategory === 'dubbed' ? 'Türkçe Dublaj' : 'Orijinal Ses';
        }
      }

      const subLabelEl = wrapper.querySelector('#custom-menu-active-sub');
      if (subLabelEl) {
        let activeSub = 'Kapalı';
        const tracks = videoEl.textTracks;
        if (tracks && tracks.length > 0) {
          for (let i = 0; i < tracks.length; i++) {
            if (tracks[i].mode === 'showing') {
              activeSub = tracks[i].label || 'Türkçe';
              break;
            }
          }
        }
        subLabelEl.textContent = activeSub;
      }

      const subStyleLabelEl = wrapper.querySelector('#custom-menu-active-sub-style');
      if (subStyleLabelEl) {
        const sizeNames = { small: 'Küçük', medium: 'Normal', large: 'Büyük', xlarge: 'Çok Büyük' };
        subStyleLabelEl.textContent = sizeNames[currentSubStyle?.fontSize] || 'Özelleştir';
      }

      const speedLabelEl = wrapper.querySelector('#custom-menu-active-speed');
      if (speedLabelEl) {
        const rate = videoEl.playbackRate || 1;
        speedLabelEl.textContent = rate === 1 ? 'Normal' : `${rate}x`;
      }

      const brightLabelEl = wrapper.querySelector('#custom-menu-active-brightness');
      if (brightLabelEl) {
        brightLabelEl.textContent = `%${currentBrightness}`;
      }
    };

    // ITEM 1: SES KANALLARI CLICK (STRICTLY VIDEO AUDIO TRACKS ONLY)
    const itemAudio = wrapper.querySelector('#custom-menu-item-audio');
    if (itemAudio) {
      itemAudio.onclick = (e) => {
        e.stopPropagation();
        renderAudioSubmenu();
      };
    }

    function renderAudioSubmenu() {
      let html = '';

      // Mode A: HLS Multi-Audio Track inside the active stream
      if (activeHlsInstance && activeHlsInstance.audioTracks && activeHlsInstance.audioTracks.length > 1) {
        html += `<p style="color:#94a3b8;font-size:10.5px;font-weight:700;text-transform:uppercase;margin:2px 0 6px 6px;">VİDEO SES KANALLARI</p>`;
        activeHlsInstance.audioTracks.forEach((t, idx) => {
          const isAct = activeHlsInstance.audioTrack === idx;
          let label = t.name || t.lang || `Kanal ${idx + 1}`;
          if (/tr|turk/i.test(label) || /tr|turk/i.test(t.lang || '')) {
            label = '🎙️ Türkçe Dublaj';
          } else if (/en|eng|orig/i.test(label) || /en|eng/i.test(t.lang || '')) {
            label = '🇬🇧 Orijinal (İngilizce)';
          }
          html += `
            <div class="custom-menu-opt-row ${isAct ? 'active' : ''}" data-hls-track="${idx}">
              <span>${label}</span>
              ${isAct ? '<i data-lucide="check" style="width:14px;height:14px;color:#10b981;"></i>' : ''}
            </div>
          `;
        });
      } else if (videoEl._setAudioTrack) {
        // Mode B: Dual-Audio Synchronized Stream (Dubbed audio channel + Original video sound)
        const cur = videoEl._currentAudioTrack || 'dubbed';
        html += `<p style="color:#94a3b8;font-size:10.5px;font-weight:700;text-transform:uppercase;margin:2px 0 6px 6px;">VİDEO SES KANALLARI</p>`;
        html += `
          <div class="custom-menu-opt-row ${cur === 'dubbed' ? 'active' : ''}" data-dual-track="dubbed">
            <span>🎙️ Türkçe Dublaj</span>
            ${cur === 'dubbed' ? '<i data-lucide="check" style="width:14px;height:14px;color:#10b981;"></i>' : ''}
          </div>
          <div class="custom-menu-opt-row ${cur === 'original' ? 'active' : ''}" data-dual-track="original">
            <span>🇬🇧 Orijinal Ses</span>
            ${cur === 'original' ? '<i data-lucide="check" style="width:14px;height:14px;color:#10b981;"></i>' : ''}
          </div>
        `;
      } else {
        // Mode C: Single Audio Channel on this video
        html += `<p style="color:#94a3b8;font-size:10.5px;font-weight:700;text-transform:uppercase;margin:2px 0 6px 6px;">VİDEO SES KANALLARI</p>`;
        html += `
          <div class="custom-menu-opt-row active" style="cursor:default;">
            <span>${currentCategory === 'dubbed' ? '🎙️ Türkçe Dublaj (Tek Kanal)' : '🇬🇧 Orijinal Ses (Tek Kanal)'}</span>
            <i data-lucide="check" style="width:14px;height:14px;color:#10b981;"></i>
          </div>
          <p style="color:#64748b;font-size:11px;margin:6px 6px 4px;line-height:1.4;">
            Bu hatta tek bir ses kanalı mevcut.
          </p>
        `;
      }

      // HIZLI DİL GEÇİŞİ (Dublaj ↔ Orijinal + Altyazı) — dilDegistir çift
      // sesli hatlarda kanalı YERİNDE değiştirir, tek sesliyse havuza geçer.
      const otherCat = currentCategory === 'dubbed' ? 'subtitled' : 'dubbed';
      const otherCount = categorizedServers?.[otherCat]?.length || 0;
      html += `
        <div class="custom-menu-opt-row" id="quick-audio-switch-cat-btn" style="border: 1px solid rgba(223, 255, 118,0.35); background: rgba(223,255,118,0.1); margin-top: 10px; border-radius: 8px;">
          <span>${otherCat === 'dubbed' ? '🎙️ Türkçe Dublaj yayınlarına geç' : '💬 Orijinal + Altyazı yayınlarına geç'} ${otherCount > 0 ? `(${otherCount})` : ''}</span>
          <i data-lucide="arrow-right-left" style="width:14px;height:14px;color:#dfff76;"></i>
        </div>
      `;

      showSubView('Ses Kanalları', html);

      if (subviewList) {
        // Switch HLS audio track directly
        subviewList.querySelectorAll('[data-hls-track]').forEach(el => {
          el.onclick = (ev) => {
            ev.stopPropagation();
            const trackIdx = parseInt(el.getAttribute('data-hls-track'), 10);
            if (activeHlsInstance) {
              activeHlsInstance.audioTrack = trackIdx;
              const track = activeHlsInstance.audioTracks[trackIdx];
              const name = track?.name || track?.lang || `Kanal ${trackIdx + 1}`;
              showToast(`✓ Ses kanalı değiştirildi: ${name}`, 'success');
            }
            menu.classList.add('hidden');
          };
        });

        // Switch dual-audio track directly
        subviewList.querySelectorAll('[data-dual-track]').forEach(el => {
          el.onclick = (ev) => {
            ev.stopPropagation();
            const track = el.getAttribute('data-dual-track');
            if (videoEl._setAudioTrack) {
              videoEl._setAudioTrack(track);
            }
            menu.classList.add('hidden');
          };
        });

        // Quick Category Switch
        const catSwitchBtn = subviewList.querySelector('#quick-audio-switch-cat-btn');
        if (catSwitchBtn) {
          catSwitchBtn.onclick = (ev) => {
            ev.stopPropagation();
            menu.classList.add('hidden');
            // Kusursuz dil geçişi: yerinde kanal değişimi ya da havuz geçişi.
            dilDegistir(otherCat);
            renderSourcesPopoverList();
          };
        }
      }
    }

    // ITEM 2: ALTYAZILAR CLICK
    const itemSubs = wrapper.querySelector('#custom-menu-item-subs');
    if (itemSubs) {
      itemSubs.onclick = (e) => {
        e.stopPropagation();
        renderSubsSubmenu();
      };
    }

    function renderSubsSubmenu() {
      const tracks = videoEl.textTracks;
      let activeIdx = -1;
      if (tracks) {
        for (let i = 0; i < tracks.length; i++) {
          if (tracks[i].mode === 'showing') {
            activeIdx = i;
            break;
          }
        }
      }

      let html = `
        <div class="custom-menu-opt-row ${activeIdx === -1 ? 'active' : ''}" data-sub-idx="-1">
          <span>Kapalı</span>
          ${activeIdx === -1 ? '<i data-lucide="check" style="width:14px;height:14px;color:#10b981;"></i>' : ''}
        </div>
      `;

      if ((!tracks || tracks.length === 0) && videoEl.dataset.cpSubtitleSearch === 'pending') {
        html += '<div class="custom-menu-opt-row" role="status"><span>OpenSubtitles aranıyor…</span></div>';
      } else if ((!tracks || tracks.length === 0) && videoEl.dataset.cpSubtitleSearch === 'error') {
        html += '<div class="custom-menu-opt-row" role="status"><span>Altyazılar yüklenemedi.</span></div>';
      }

      if (tracks && tracks.length > 0) {
        for (let i = 0; i < tracks.length; i++) {
          const t = tracks[i];
          const isAct = activeIdx === i;
          html += `
            <div class="custom-menu-opt-row ${isAct ? 'active' : ''}" data-sub-idx="${i}">
              <span>${t.label || `Altyazı ${i + 1}`}</span>
              ${isAct ? '<i data-lucide="check" style="width:14px;height:14px;color:#10b981;"></i>' : ''}
            </div>
          `;
        }
      }

      html += `
        <div class="custom-menu-opt-row" id="subs-switch-to-sub-sources-btn" style="border: 1px solid rgba(96,165,250,0.35); background: rgba(96,165,250,0.1); margin-top: 10px; border-radius: 8px;">
          <span>💬 Türkçe Altyazılı Yayın Hatlarını Aç</span>
          <i data-lucide="layers" style="width:14px;height:14px;color:#60a5fa;"></i>
        </div>
      `;

      showSubView('Altyazılar', html);

      if (subviewList) {
        subviewList.querySelectorAll('[data-sub-idx]').forEach(el => {
          el.onclick = (ev) => {
            ev.stopPropagation();
            const idx = parseInt(el.getAttribute('data-sub-idx'), 10);
            if (tracks) {
              for (let i = 0; i < tracks.length; i++) {
                tracks[i].mode = (i === idx) ? 'showing' : 'disabled';
              }
            }
            showToast(idx === -1 ? 'Altyazı kapatıldı' : `✓ Altyazı: ${tracks[idx]?.label || 'Açık'}`, 'info');
            const activeSubSpan = wrapper.querySelector('#custom-menu-active-sub');
            if (activeSubSpan) {
              activeSubSpan.textContent = idx === -1 ? 'Kapalı' : (tracks[idx]?.label || 'Açık');
            }
            menu.classList.add('hidden');
          };
        });

        const openSubSourcesBtn = subviewList.querySelector('#subs-switch-to-sub-sources-btn');
        if (openSubSourcesBtn) {
          openSubSourcesBtn.onclick = (ev) => {
            ev.stopPropagation();
            menu.classList.add('hidden');
            switchSourceCategory('subtitled');
            openSmartSourcesDropdown();
          };
        }
      }
    }

    playbackScope.on(videoEl, 'cp-subtitles-ready', () => {
      if (menu && !menu.classList.contains('hidden') && subviewTitle?.textContent === 'Altyazılar') {
        renderSubsSubmenu();
      }
    });

    // =========================================================================
    // SUBTITLE CUSTOMIZATION & PERSISTENCE (Fonts, Sizes, Colors, Opacity, Position)
    // =========================================================================
    const DEFAULT_SUB_STYLE = {
      fontSize: 'medium', // small | medium | large | xlarge
      color: '#ffffff',   // #ffffff | #dfff76 | #4ade80 | #38bdf8
      fontFamily: 'sans', // sans | serif | mono
      bg: 'semi',         // trans | semi | solid
      position: 'bottom', // bottom | middle | top
      bottomOffset: 25    // px from bottom (0 to 150)
    };

    let currentSubStyle = { ...DEFAULT_SUB_STYLE };
    try {
      const savedSubStyle = localStorage.getItem('cinepulse_subtitle_style');
      if (savedSubStyle) {
        currentSubStyle = { ...DEFAULT_SUB_STYLE, ...JSON.parse(savedSubStyle) };
      }
    } catch (_) { }

    const applySubtitleStyle = (style = currentSubStyle) => {
      let styleEl = document.getElementById('cinepulse-sub-custom-style');
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = 'cinepulse-sub-custom-style';
        document.head.appendChild(styleEl);
      }

      const fontSizes = {
        small: '14px',
        medium: '19px',
        large: '25px',
        xlarge: '33px'
      };

      const fontFamilies = {
        sans: 'Inter, system-ui, -apple-system, sans-serif',
        serif: 'Georgia, Cambria, serif',
        mono: '"JetBrains Mono", Consolas, monospace'
      };

      const backgrounds = {
        trans: 'transparent',
        semi: 'rgba(0, 0, 0, 0.75)',
        solid: 'rgba(0, 0, 0, 0.95)'
      };

      const textShadow = style.bg === 'trans'
        ? '0 0 4px #000, 0 0 6px #000, 2px 2px 2px #000, -2px -2px 2px #000'
        : '0 2px 4px rgba(0,0,0,0.85)';

      const bOffset = typeof style.bottomOffset === 'number' ? style.bottomOffset : 25;

      styleEl.textContent = `
        video::cue {
          font-family: ${fontFamilies[style.fontFamily] || fontFamilies.sans} !important;
          font-size: ${fontSizes[style.fontSize] || fontSizes.medium} !important;
          color: ${style.color || '#ffffff'} !important;
          background-color: ${backgrounds[style.bg] || backgrounds.semi} !important;
          text-shadow: ${textShadow} !important;
          line-height: 1.35 !important;
          transform: translateY(-${bOffset}px) !important;
        }
        #custom-html5-video::cue {
          font-family: ${fontFamilies[style.fontFamily] || fontFamilies.sans} !important;
          font-size: ${fontSizes[style.fontSize] || fontSizes.medium} !important;
          color: ${style.color || '#ffffff'} !important;
          background-color: ${backgrounds[style.bg] || backgrounds.semi} !important;
          text-shadow: ${textShadow} !important;
          line-height: 1.35 !important;
          transform: translateY(-${bOffset}px) !important;
        }
      `;

      if (videoEl && videoEl.textTracks) {
        try {
          const numLine = style.position === 'top' ? 2 : style.position === 'middle' ? 8 : -Math.max(1, Math.round(bOffset / 18) + 1);
          for (let i = 0; i < videoEl.textTracks.length; i++) {
            const track = videoEl.textTracks[i];
            if (track.cues) {
              for (let j = 0; j < track.cues.length; j++) {
                track.cues[j].line = numLine;
              }
            }
          }
        } catch (_) { }
      }
    };

    // Apply subtitle style immediately on player load
    applySubtitleStyle(currentSubStyle);

    // ITEM 2.5: ALTYAZI STİLİ VE AYARLARI CLICK
    const itemSubStyle = wrapper.querySelector('#custom-menu-item-sub-style');
    if (itemSubStyle) {
      itemSubStyle.onclick = (e) => {
        e.stopPropagation();
        renderSubsStyleSubmenu();
      };
    }

    const renderSubsStyleSubmenu = () => {
      const getPreviewStyle = () => {
        const fontFamilies = {
          sans: 'Inter, sans-serif',
          serif: 'Georgia, serif',
          mono: 'monospace'
        };
        const fontSizes = {
          small: '12px',
          medium: '15px',
          large: '18px',
          xlarge: '22px'
        };
        const backgrounds = {
          trans: 'transparent',
          semi: 'rgba(0, 0, 0, 0.75)',
          solid: 'rgba(0, 0, 0, 0.95)'
        };
        const shadow = currentSubStyle.bg === 'trans'
          ? '0 0 3px #000, 1px 1px 1px #000'
          : '0 1px 3px rgba(0,0,0,0.8)';

        return `
          font-family: ${fontFamilies[currentSubStyle.fontFamily]};
          font-size: ${fontSizes[currentSubStyle.fontSize]};
          color: ${currentSubStyle.color};
          background-color: ${backgrounds[currentSubStyle.bg]};
          text-shadow: ${shadow};
          padding: 4px 8px;
          border-radius: 4px;
          display: inline-block;
          transition: all 0.15s ease;
        `;
      };

      const html = `
        <div class="custom-sub-settings-panel">
          <!-- Canlı Önizleme -->
          <div class="sub-preview-box">
            <span id="sub-preview-text" style="${getPreviewStyle()}">
              Örnek Altyazı Metni
            </span>
          </div>

          <!-- 1. Yazı Boyutu -->
          <div>
            <div class="sub-style-group-label">Yazı Boyutu</div>
            <div class="sub-style-btn-grid">
              <button class="sub-style-btn ${currentSubStyle.fontSize === 'small' ? 'active' : ''}" data-sub-key="fontSize" data-sub-val="small">Küçük</button>
              <button class="sub-style-btn ${currentSubStyle.fontSize === 'medium' ? 'active' : ''}" data-sub-key="fontSize" data-sub-val="medium">Normal</button>
              <button class="sub-style-btn ${currentSubStyle.fontSize === 'large' ? 'active' : ''}" data-sub-key="fontSize" data-sub-val="large">Büyük</button>
              <button class="sub-style-btn ${currentSubStyle.fontSize === 'xlarge' ? 'active' : ''}" data-sub-key="fontSize" data-sub-val="xlarge">Çok Büyük</button>
            </div>
          </div>

          <!-- 2. Yazı Rengi -->
          <div>
            <div class="sub-style-group-label">Yazı Rengi</div>
            <div class="sub-style-btn-grid">
              <button class="sub-style-btn ${currentSubStyle.color === '#ffffff' ? 'active' : ''}" data-sub-key="color" data-sub-val="#ffffff">
                <span style="display:inline-block;width:9px;height:9px;background:#ffffff;border-radius:50%;"></span> Beyaz
              </button>
              <button class="sub-style-btn ${currentSubStyle.color === '#dfff76' ? 'active' : ''}" data-sub-key="color" data-sub-val="#dfff76">
                <span style="display:inline-block;width:9px;height:9px;background:#dfff76;border-radius:50%;"></span> Sarı
              </button>
              <button class="sub-style-btn ${currentSubStyle.color === '#4ade80' ? 'active' : ''}" data-sub-key="color" data-sub-val="#4ade80">
                <span style="display:inline-block;width:9px;height:9px;background:#4ade80;border-radius:50%;"></span> Yeşil
              </button>
              <button class="sub-style-btn ${currentSubStyle.color === '#38bdf8' ? 'active' : ''}" data-sub-key="color" data-sub-val="#38bdf8">
                <span style="display:inline-block;width:9px;height:9px;background:#38bdf8;border-radius:50%;"></span> Mavi
              </button>
            </div>
          </div>

          <!-- 3. Yazı Tipi -->
          <div>
            <div class="sub-style-group-label">Yazı Tipi</div>
            <div class="sub-style-btn-grid" style="grid-template-columns: repeat(3, 1fr);">
              <button class="sub-style-btn ${currentSubStyle.fontFamily === 'sans' ? 'active' : ''}" data-sub-key="fontFamily" data-sub-val="sans">Sans-Serif</button>
              <button class="sub-style-btn ${currentSubStyle.fontFamily === 'serif' ? 'active' : ''}" data-sub-key="fontFamily" data-sub-val="serif">Serif</button>
              <button class="sub-style-btn ${currentSubStyle.fontFamily === 'mono' ? 'active' : ''}" data-sub-key="fontFamily" data-sub-val="mono">Monospace</button>
            </div>
          </div>

          <!-- 4. Arka Plan Opaklığı -->
          <div>
            <div class="sub-style-group-label">Arka Plan Opaklığı</div>
            <div class="sub-style-btn-grid" style="grid-template-columns: repeat(3, 1fr);">
              <button class="sub-style-btn ${currentSubStyle.bg === 'trans' ? 'active' : ''}" data-sub-key="bg" data-sub-val="trans">Saydam</button>
              <button class="sub-style-btn ${currentSubStyle.bg === 'semi' ? 'active' : ''}" data-sub-key="bg" data-sub-val="semi">Yarı Saydam</button>
              <button class="sub-style-btn ${currentSubStyle.bg === 'solid' ? 'active' : ''}" data-sub-key="bg" data-sub-val="solid">Katı Siyah</button>
            </div>
          </div>

          <!-- 5. Dikey Konum -->
          <div>
            <div class="sub-style-group-label">Dikey Konum</div>
            <div class="sub-style-btn-grid" style="grid-template-columns: repeat(3, 1fr);">
              <button class="sub-style-btn ${currentSubStyle.position === 'bottom' ? 'active' : ''}" data-sub-key="position" data-sub-val="bottom">Alt (Standart)</button>
              <button class="sub-style-btn ${currentSubStyle.position === 'middle' ? 'active' : ''}" data-sub-key="position" data-sub-val="middle">Orta</button>
              <button class="sub-style-btn ${currentSubStyle.position === 'top' ? 'active' : ''}" data-sub-key="position" data-sub-val="top">Üst</button>
            </div>
          </div>

          <!-- 6. Manuel Yükseklik / Alt Boşluk (Height Adjustment) -->
          <div>
            <div class="sub-style-group-label" style="display:flex;justify-content:space-between;align-items:center;">
              <span>Altyazı Yüksekliği (Alt Mesafe)</span>
              <span id="sub-bottom-offset-display" style="color:#60a5fa;font-weight:600;font-size:0.85rem;">${currentSubStyle.bottomOffset || 25}px</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;margin-top:6px;">
              <button id="btn-sub-offset-dec" class="sub-style-btn" style="padding:4px 10px;font-size:1.1rem;font-weight:bold;line-height:1;min-width:32px;">-</button>
              <input type="range" id="sub-offset-slider" min="0" max="150" step="5" value="${currentSubStyle.bottomOffset || 25}" style="flex:1;accent-color:#3b82f6;cursor:pointer;height:6px;border-radius:3px;">
              <button id="btn-sub-offset-inc" class="sub-style-btn" style="padding:4px 10px;font-size:1.1rem;font-weight:bold;line-height:1;min-width:32px;">+</button>
            </div>
          </div>

          <!-- Sıfırla Butonu -->
          <button id="sub-style-reset-btn" class="sub-style-btn" style="width:100%;margin-top:8px;color:#f87171;border-color:rgba(248,113,113,0.3);background:rgba(239,68,68,0.1);">
            <i data-lucide="rotate-ccw" style="width:13px;height:13px;"></i> Varsayılan Ayarlara Sıfırla
          </button>
        </div>
      `;

      showSubView('Altyazı Stili & Ayarları', html);

      if (subviewList) {
        subviewList.querySelectorAll('.sub-style-btn[data-sub-key]').forEach(btn => {
          btn.onclick = (ev) => {
            ev.stopPropagation();
            const key = btn.getAttribute('data-sub-key');
            const val = btn.getAttribute('data-sub-val');
            currentSubStyle[key] = val;
            try {
              localStorage.setItem('cinepulse_subtitle_style', JSON.stringify(currentSubStyle));
            } catch (_) { }
            applySubtitleStyle(currentSubStyle);

            // Update active states in button group
            btn.parentElement.querySelectorAll('.sub-style-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');

            // Update live preview
            const previewEl = subviewList.querySelector('#sub-preview-text');
            if (previewEl) {
              previewEl.style.cssText = getPreviewStyle();
            }
          };
        });

        // Subtitle Bottom Offset (Height) Slider & Buttons
        const offsetSlider = subviewList.querySelector('#sub-offset-slider');
        const offsetDisplay = subviewList.querySelector('#sub-bottom-offset-display');
        const btnDec = subviewList.querySelector('#btn-sub-offset-dec');
        const btnInc = subviewList.querySelector('#btn-sub-offset-inc');

        const updateOffset = (newVal) => {
          const val = Math.max(0, Math.min(150, parseInt(newVal, 10) || 25));
          currentSubStyle.bottomOffset = val;
          if (offsetSlider) offsetSlider.value = val;
          if (offsetDisplay) offsetDisplay.textContent = `${val}px`;
          try {
            localStorage.setItem('cinepulse_subtitle_style', JSON.stringify(currentSubStyle));
          } catch (_) { }
          applySubtitleStyle(currentSubStyle);
        };

        if (offsetSlider) {
          offsetSlider.oninput = (ev) => {
            ev.stopPropagation();
            updateOffset(ev.target.value);
          };
        }
        if (btnDec) {
          btnDec.onclick = (ev) => {
            ev.stopPropagation();
            updateOffset((currentSubStyle.bottomOffset || 25) - 5);
          };
        }
        if (btnInc) {
          btnInc.onclick = (ev) => {
            ev.stopPropagation();
            updateOffset((currentSubStyle.bottomOffset || 25) + 5);
          };
        }

        const resetBtn = subviewList.querySelector('#sub-style-reset-btn');
        if (resetBtn) {
          resetBtn.onclick = (ev) => {
            ev.stopPropagation();
            currentSubStyle = { ...DEFAULT_SUB_STYLE };
            try {
              localStorage.setItem('cinepulse_subtitle_style', JSON.stringify(currentSubStyle));
            } catch (_) { }
            applySubtitleStyle(currentSubStyle);
            renderSubsStyleSubmenu();
            showToast('Altyazı stili varsayılana sıfırlandı', 'info');
          };
        }
      }
    };

    // ITEM 3: OYNATMA HIZI CLICK
    const itemSpeed = wrapper.querySelector('#custom-menu-item-speed');
    if (itemSpeed) {
      itemSpeed.onclick = (e) => {
        e.stopPropagation();
        renderSpeedSubmenu();
      };
    }

    const renderSpeedSubmenu = () => {
      const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
      const curSpeed = videoEl.playbackRate || 1;
      let html = '';
      speeds.forEach(sp => {
        const isAct = curSpeed === sp;
        html += `
          <div class="custom-menu-opt-row ${isAct ? 'active' : ''}" data-speed="${sp}">
            <span>${sp === 1 ? 'Normal (1x)' : `${sp}x`}</span>
            ${isAct ? '<i data-lucide="check" style="width:14px;height:14px;color:#10b981;"></i>' : ''}
          </div>
        `;
      });

      showSubView('Oynatma hızı', html);

      if (subviewList) {
        subviewList.querySelectorAll('[data-speed]').forEach(el => {
          el.onclick = (ev) => {
            ev.stopPropagation();
            const sp = parseFloat(el.getAttribute('data-speed'));
            videoEl.playbackRate = sp;
            roomCtrl.getRoomPlaybackSettings().speed = sp;
            emitRoomSync('settings');
            showToast(`Oynatma Hızı: ${sp === 1 ? 'Normal' : `${sp}x`}`, 'info');
            showMainMenu();
          };
        });
      }
    };

    // ITEM 4: PARLAKLIK CLICK
    const itemBrightnessMenu = wrapper.querySelector('#custom-menu-item-brightness-menu');
    if (itemBrightnessMenu) {
      itemBrightnessMenu.onclick = (e) => {
        e.stopPropagation();
        renderBrightnessSubmenu();
      };
    }

    const renderBrightnessSubmenu = () => {
      const presets = [
        { label: '%50 (Gece Modu)', val: 50 },
        { label: '%75 (Kısık)', val: 75 },
        { label: '%100 (Normal)', val: 100 },
        { label: '%125 (Canlı)', val: 125 },
        { label: '%150 (Maksimum)', val: 150 }
      ];
      let html = '';
      presets.forEach(p => {
        const isAct = currentBrightness === p.val;
        html += `
          <div class="custom-menu-opt-row ${isAct ? 'active' : ''}" data-brightness="${p.val}">
            <span>${p.label}</span>
            ${isAct ? '<i data-lucide="check" style="width:14px;height:14px;color:#10b981;"></i>' : ''}
          </div>
        `;
      });

      showSubView('Parlaklık', html);

      if (subviewList) {
        subviewList.querySelectorAll('[data-brightness]').forEach(el => {
          el.onclick = (ev) => {
            ev.stopPropagation();
            const val = parseInt(el.getAttribute('data-brightness'), 10);
            setBrightness(val);
            showToast(`Parlaklık: %${val}`, 'info');
            showMainMenu();
          };
        });
      }
    };

    // ITEM 5: PENCERE İÇİNDE PENCERE CLICK
    const itemPip = wrapper.querySelector('#custom-menu-item-pip');
    if (itemPip) {
      itemPip.onclick = async (e) => {
        e.stopPropagation();
        menu.classList.add('hidden');
        try {
          if (document.pictureInPictureElement) {
            await document.exitPictureInPicture();
          } else if (videoEl.requestPictureInPicture) {
            await videoEl.requestPictureInPicture();
          }
        } catch (_) {
          showToast('Pencere içinde pencere desteklenmiyor.', 'error');
        }
      };
    }

    // ITEM 6: UYKU ZAMANLAYICISI (SLEEP TIMER) — Android NativePlayerView ile birebir
    const formatSleepRemaining = (ms) => {
      const totalSec = Math.max(0, Math.ceil(ms / 1000));
      const mins = Math.floor(totalSec / 60);
      const secs = totalSec % 60;
      return `${mins}:${String(secs).padStart(2, '0')}`;
    };

    const emitSleepState = (active, remainingMs = 0) => {
      try {
        window.dispatchEvent(new CustomEvent('cp-sleep-timer-change', {
          detail: { active: Boolean(active), mode: sleepState.mode, label: sleepState.label, remainingMs }
        }));
      } catch (_) { }
    };

    const updateSleepUI = () => {
      const badgeEl = wrapper.querySelector('#custom-menu-active-sleep');
      const btnEl = wrapper.querySelector('#custom-btn-sleep');
      if (!sleepState.mode) {
        if (badgeEl) badgeEl.textContent = 'Kapalı';
        if (btnEl) {
          btnEl.style.color = '#c084fc';
          btnEl.title = 'Uyku Zamanlayıcısı';
        }
        return;
      }
      if (sleepState.mode === 'end-of-episode') {
        if (badgeEl) badgeEl.textContent = 'Bölüm sonu';
        if (btnEl) {
          btnEl.style.color = '#a855f7';
          btnEl.title = 'Uyku Zamanlayıcısı: Bölüm sonu';
        }
        return;
      }
      const rem = Math.max(0, sleepState.deadlineMs - Date.now());
      const remText = formatSleepRemaining(rem);
      if (badgeEl) badgeEl.textContent = remText;
      if (btnEl) {
        btnEl.style.color = '#a855f7';
        btnEl.title = `Uyku Zamanlayıcısı: ${remText}`;
      }
    };

    const clearSleepTimer = (silent = false) => {
      if (sleepState.timeoutId) {
        modalScope.clearTimeout(sleepState.timeoutId);
        sleepState.timeoutId = null;
      }
      if (sleepState.tickId) {
        modalScope.clearInterval(sleepState.tickId);
        sleepState.tickId = null;
      }
      sleepState.mode = null;
      sleepState.label = 'Kapalı';
      sleepState.deadlineMs = 0;
      updateSleepUI();
      if (!silent) emitSleepState(false, 0);
    };

    const triggerSleepMode = () => {
      clearSleepTimer(true);
      sleepState.curtainActive = true;
      try { videoEl.pause(); } catch (_) { }
      if (nativeOynatma.aktif) {
        try { nativeDuraklat(); } catch (_) { }
      }
      try {
        if (Number.isFinite(videoEl.currentTime) && videoEl.currentTime > 0) {
          persistCurrentProgress(videoEl.currentTime, videoEl.duration, null, true, true);
        }
      } catch (_) { }
      const curtainEl = wrapper.querySelector('#custom-sleep-curtain');
      if (curtainEl) {
        curtainEl.classList.remove('hidden');
        renderPlayerIcons(curtainEl);
      }
      showToast('🌙 Uyku Modu: Süre doldu, yayın duraklatıldı.', 'info');
      emitSleepState(false, 0);
    };
    videoEl._triggerSleepMode = triggerSleepMode;

    const startSleepTickLoop = () => {
      if (sleepState.tickId) {
        modalScope.clearInterval(sleepState.tickId);
        sleepState.tickId = null;
      }
      sleepState.tickId = modalScope.setInterval(() => {
        if (closed || sleepState.mode !== 'duration') {
          if (sleepState.tickId) { modalScope.clearInterval(sleepState.tickId); sleepState.tickId = null; }
          return;
        }
        const rem = sleepState.deadlineMs - Date.now();
        if (rem <= 0) {
          triggerSleepMode();
          return;
        }
        updateSleepUI();
      }, 1000);
    };

    const setSleepTimer = (minutes, label) => {
      clearSleepTimer(true);
      sleepState.curtainActive = false;

      if (minutes === 'end-of-episode') {
        sleepState.mode = 'end-of-episode';
        sleepState.label = 'Bölüm sonu';
        sleepState.deadlineMs = 0;
        updateSleepUI();
        showToast('🌙 Uyku Zamanlayıcısı: Bölüm bitince yayın durdurulacak.', 'info');
        emitSleepState(true, 0);
        return;
      }

      const totalMs = Math.max(1, Number(minutes) || 15) * 60 * 1000;
      sleepState.mode = 'duration';
      sleepState.label = label;
      sleepState.deadlineMs = Date.now() + totalMs;
      updateSleepUI();
      showToast(`🌙 Uyku Zamanlayıcısı: ${label} sonra kapatılacak.`, 'success');
      emitSleepState(true, totalMs);

      sleepState.timeoutId = modalScope.setTimeout(() => {
        triggerSleepMode();
      }, totalMs);
      startSleepTickLoop();
    };

    // Kaynak veya bölüm değişiminde aktif uyku zamanlayıcısını UI'da senkron tut.
    if (sleepState.mode === 'duration') {
      if (sleepState.deadlineMs <= Date.now()) {
        triggerSleepMode();
      } else {
        updateSleepUI();
        startSleepTickLoop();
      }
    } else if (sleepState.mode === 'end-of-episode') {
      updateSleepUI();
    } else {
      updateSleepUI();
    }

    if (sleepCurtain) {
      if (sleepState.curtainActive) {
        sleepCurtain.classList.remove('hidden');
        renderPlayerIcons(sleepCurtain);
      }
      sleepCurtain.onclick = (e) => {
        e.stopPropagation();
        sleepState.curtainActive = false;
        sleepCurtain.classList.add('hidden');
        if (nativeOynatma.aktif) {
          try { nativeDevam(); } catch (_) { }
        } else {
          videoEl.play().catch(() => { });
        }
      };
    }

    const renderSleepSubmenu = () => {
      const presets = [
        { label: 'Kapalı (İptal Et)', val: 0 },
        { label: '15 dk', val: 15 },
        { label: '30 dk', val: 30 },
        { label: '45 dk', val: 45 },
        { label: '60 dk', val: 60 },
        { label: 'Bölüm sonu', val: 'end-of-episode' }
      ];

      let html = '';
      if (sleepState.mode) {
        const statusText = sleepState.mode === 'end-of-episode'
          ? 'Etkin: Bölüm sonunda duraklat'
          : `Kalan süre: ${formatSleepRemaining(sleepState.deadlineMs - Date.now())}`;
        html += `<div class="custom-menu-opt-row" role="status" style="opacity:0.85;cursor:default;"><span>${statusText}</span></div>`;
      }
      presets.forEach(p => {
        const isAct = (p.val === 0 && !sleepState.mode)
          || (p.val === 'end-of-episode' && sleepState.mode === 'end-of-episode')
          || (sleepState.mode === 'duration' && sleepState.label === p.label);
        html += `
          <div class="custom-menu-opt-row ${isAct ? 'active' : ''}" data-sleep-val="${p.val}" data-sleep-label="${p.label}">
            <span>${p.label}</span>
            ${isAct ? '<i data-lucide="check" style="width:14px;height:14px;color:#10b981;"></i>' : ''}
          </div>
        `;
      });

      showSubView('Uyku Zamanlayıcısı', html);

      if (subviewList) {
        subviewList.querySelectorAll('[data-sleep-val]').forEach(el => {
          el.onclick = (ev) => {
            ev.stopPropagation();
            const val = el.getAttribute('data-sleep-val');
            const lbl = el.getAttribute('data-sleep-label');
            if (val === '0') {
              clearSleepTimer();
              showToast('Uyku zamanlayıcısı kapatıldı', 'info');
            } else if (val === 'end-of-episode') {
              setSleepTimer('end-of-episode', 'Bölüm sonu');
            } else {
              setSleepTimer(parseInt(val, 10), lbl);
            }
            showMainMenu();
          };
        });
      }
    };

    if (itemSleepMenu) {
      itemSleepMenu.onclick = (e) => {
        e.stopPropagation();
        renderSleepSubmenu();
      };
    }

    if (sleepBtn) {
      sleepBtn.onclick = (e) => {
        e.stopPropagation();
        if (menu.classList.contains('hidden')) {
          closeOpenControlPopovers();
          menu.classList.remove('hidden');
          renderSleepSubmenu();
        } else {
          closeOpenControlPopovers();
        }
      };
    }

    // 7. Touch Gestures on Mobile / Tablet (Brightness, Volume, Double-Tap Skip)
    const gestureWrap = wrapper.querySelector('#gesture-hud-icon-wrap');
    let currentHudIcon = '';
    let gestureHideTimeout = null;
    const showGestureHud = (iconName, text, fillPct) => {
      if (!gestureHud) return;
      if (gestureWrap && currentHudIcon !== iconName) {
        currentHudIcon = iconName;
        gestureWrap.innerHTML = `<i data-lucide="${iconName}" style="width: 24px; height: 24px;"></i>`;
        renderPlayerIcons(gestureWrap);
      }
      if (gestureText) gestureText.textContent = text;
      if (gestureFill) gestureFill.style.height = `${Math.max(0, Math.min(100, fillPct))}%`;

      gestureHud.classList.remove('hidden');
      if (gestureHideTimeout) clearTimeout(gestureHideTimeout);
      gestureHideTimeout = setTimeout(() => {
        gestureHud.classList.add('hidden');
      }, 700);
    };

    let touchStartX = 0;
    let touchStartY = 0;
    let activeSwipeType = null; // 'brightness' | 'volume' | null
    let swipeInitialVal = 0;
    let lastTapTimestamp = 0;

    function showSeekRipple(side, seconds) {
      try {
        let ripple = wrapper.querySelector(`.seek-ripple-${side}`);
        if (!ripple) {
          ripple = document.createElement('div');
          ripple.className = `custom-seek-ripple seek-ripple-${side}`;
          ripple.innerHTML = `
            <div class="seek-ripple-content">
              <i data-lucide="${side === 'left' ? 'rotate-ccw' : 'rotate-cw'}" style="width: 32px; height: 32px;"></i>
              <span>${Math.abs(seconds)} saniye</span>
            </div>
          `;
          wrapper.appendChild(ripple);
          renderPlayerIcons(ripple);
        }
        ripple.classList.remove('animating');
        void ripple.offsetWidth;
        ripple.classList.add('animating');
        setTimeout(() => {
          ripple.classList.remove('animating');
        }, 650);
      } catch (_) { }
    }

    on(wrapper, 'touchstart', (e) => {
      if (isScreenLocked) return;
      if (e.touches.length !== 1) return;
      const target = e.target;
      if (target.closest('.custom-player-controls') || target.closest('.custom-player-menu') || target.closest('.custom-skip-intro-btn') || target.closest('.custom-binge-card') || target.closest('.custom-screen-lock-btn') || target.closest('.custom-screen-unlock-badge') || target.closest('.custom-sleep-curtain')) {
        return;
      }

      const touch = e.touches[0];
      const rect = wrapper.getBoundingClientRect();
      const relativeX = touch.clientX - rect.left;
      const now = Date.now();

      // Double-tap skip detection (YouTube / Netflix style)
      if (now - lastTapTimestamp < 320) {
        lastTapTimestamp = 0;
        e.preventDefault();
        if (relativeX < rect.width * 0.4) {
          skipTime(-10);
          showSeekRipple('left', -10);
        } else if (relativeX > rect.width * 0.6) {
          skipTime(10);
          showSeekRipple('right', 10);
        } else {
          togglePlay();
        }
        activeSwipeType = null;
        resetHideTimer();
        return;
      }
      lastTapTimestamp = now;

      // On mobile tap, if controls were hidden, show them immediately
      resetHideTimer();

      touchStartX = touch.clientX;
      touchStartY = touch.clientY;
      activeSwipeType = null;
    }, { passive: false });

    on(wrapper, 'touchmove', (e) => {
      if (isScreenLocked) return;
      if (e.touches.length !== 1) return;
      const target = e.target;
      if (target.closest('.custom-player-controls') || target.closest('.custom-player-menu') || target.closest('.custom-skip-intro-btn') || target.closest('.custom-binge-card') || target.closest('.custom-screen-lock-btn') || target.closest('.custom-screen-unlock-badge')) {
        return;
      }

      const touch = e.touches[0];
      const deltaX = touch.clientX - touchStartX;
      const deltaY = touchStartY - touch.clientY; // positive = swipe up
      const rect = wrapper.getBoundingClientRect();

      // Vertical swipe detection
      if (!activeSwipeType && Math.abs(deltaY) > 12 && Math.abs(deltaY) > Math.abs(deltaX) * 1.2) {
        const relativeX = touchStartX - rect.left;
        if (relativeX < rect.width * 0.5) {
          activeSwipeType = 'brightness';
          swipeInitialVal = currentBrightness;
        } else {
          activeSwipeType = 'volume';
          swipeInitialVal = videoEl.muted ? 0 : videoEl.volume;
        }
      }

      if (activeSwipeType) {
        e.preventDefault();
        const sensitivity = 0.8;
        const progressDelta = (deltaY / (rect.height * sensitivity));

        if (activeSwipeType === 'brightness') {
          const newBright = Math.max(30, Math.min(150, Math.round(swipeInitialVal + progressDelta * 100)));
          setBrightness(newBright);
          showGestureHud('sun', `%${newBright}`, ((newBright - 30) / 120) * 100);
        } else if (activeSwipeType === 'volume') {
          const newVol = Math.max(0, Math.min(1, swipeInitialVal + progressDelta));
          videoEl.volume = newVol;
          videoEl.muted = false;
          updateVolumeUI();
          showGestureHud(newVol === 0 ? 'volume-x' : (newVol < 0.5 ? 'volume-1' : 'volume-2'), `%${Math.round(newVol * 100)}`, newVol * 100);
        }
      }
    }, { passive: false });

    on(wrapper, 'touchend', () => {
      activeSwipeType = null;
    }, { passive: true });

    // Keyboard controls handler
    const handleKeydown = (e) => {
      if (isScreenLocked) return;
      if (document.activeElement && (document.activeElement.tagName === 'INPUT' || document.activeElement.tagName === 'TEXTAREA')) return;
      if (!modalContainer || modalContainer.classList.contains('hidden')) return;

      if (e.code === 'ArrowUp') {
        e.preventDefault();
        videoEl.volume = Math.min(1, videoEl.volume + 0.1);
        videoEl.muted = false;
        updateVolumeUI();
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        videoEl.volume = Math.max(0, videoEl.volume - 0.1);
        updateVolumeUI();
      }
    };

    on(window, 'keydown', handleKeydown);

    // Initial UI state setup
    updatePlayState();
    resetHideTimer();
    updateVolumeUI();
    updateTimeAndTimeline();
    updateMenuLabels();
    renderPlayerIcons(wrapper);
  }

  // Dogrulama sonrasi cihaz cozumleyicisi oynaticiyi getirdiğinde oynatici
  // alanini yerinde yenile (kaynak degismis sayilmaz, ilerleme korunur).
  function handleSourceRefresh(event) {
    if (closed) return;
    const id = event?.detail?.id;
    const current = activeServers[currentServerIndex];
    if (!id || !current || current.id !== id) return;
    if (!current.verified) return;
    try { updatePlayerContainer(); } catch (_) { }
  }
  window.addEventListener('cinepulse_source_refresh', handleSourceRefresh);

  async function updatePlayerContainer() {
    if (closed) return;
    const wrapper0 = document.getElementById('player-iframe-wrapper');
    // Dogrulama sonrasi cihaz cozumleyicisi oynaticiyi getirdi: cerceveyi
    // yalnizca yerinde yenile (diger her sey ayni kalsin).
    try {
      const current = activeServers[currentServerIndex];
      if (current?.isSrcdoc && current?.verified && wrapper0) {
        const frame = wrapper0.querySelector('#video-iframe');
        const have = frame?.getAttribute('srcdoc') || '';
        if (have !== current.srcdoc) {
          wrapper0.innerHTML = renderPlayerContent();
          renderPlayerIcons(wrapper0);
          nativeSahneBaglan();
          updateActiveSourceLabel();
          return;
        }
      }
    } catch (_) { }
    disposePlayback();
    // disposePlayback playbackScope'u boşalttı → cp-indir-istek dinleyicisini
    // yeni scope'a yeniden bağla (madde 3c; her oynatma tek giriş garantisi).
    try { cpIndirIstekDinle?.(); } catch (_) { }
    const playbackRun = playbackGeneration;
    const wrapper = document.getElementById('player-iframe-wrapper');
    if (!wrapper) return;

    if (activeHlsInstance) {
      try { activeHlsInstance.destroy(); } catch (_) { }
      activeHlsInstance = null;
    }

    let srv = activeServers[currentServerIndex];
    const hamTorrentUrl = String(srv?.streamUrl || srv?.url || '').trim();
    if (srv && (srv.isTorrent || hamTorrentUrl.startsWith('magnet:')) && hamTorrentUrl.startsWith('magnet:')) {
      pulsarMagnetAc(hamTorrentUrl, srv);
      return;
    }
    /* TEŞHİS (2026-11-13): "Devam Et" kaynak sürekliliğinin canlı E2E'de
       doğrulanabilmesi için seçilen ilk kaynak ailesi kaydedilir. Üretim
       davranışını etkilemez; yalnız pencere üzerinde küçük bir geçmiş tutar. */
    try {
      if (srv) {
        const secim = {
          kaynak: getSourceLabel(srv),
          aile: getSourceFamily(srv).alias,
          kategori: currentCategory,
          tercih: tercihliKaynak && tercihliKaynak.aile ? tercihliKaynak.aile : null,
          zaman: Date.now()
        };
        window.__cpKaynakSecimGecmisi = window.__cpKaynakSecimGecmisi || [];
        window.__cpKaynakSecimGecmisi.push(secim);
        if (window.__cpKaynakSecimGecmisi.length > 30) window.__cpKaynakSecimGecmisi.shift();
        window.__cpKaynakSecim = secim;
      }
    } catch (_) { }
    // Döngü koruması 2: aynı iframe kaynağı tekrar basılmaz. Cozulmus
    // challenge/video bastan baslardi ("onaylandi -> basa sar" dongusu).
    // Kaynak degisimi (farkli URL) veya dogrudan video her zaman calisir.
    try {
      const existingFrame = wrapper.querySelector('#video-iframe');
      if (existingFrame && existingFrame.dataset.loaded === '1' && srv && !srv.isDirectVideo && !srv.isHls) {
        const wantRaw = getStreamSafeUrl(srv) || '';
        let want = '';
        try { want = frameUrlFor(wantRaw || srv); } catch (_) { want = wantRaw; }
        try {
          if (isDesktopApp() && isPageEmbed(srv)) want = desktopFrameUrl(srv);
        } catch (_) { }
        const have = existingFrame.getAttribute('src') || '';
        if (want && have && (have === want || have.split('#')[0] === String(want).split('#')[0])) return;
      }
    } catch (_) { }
    // Note: DiziBal streams are resolved by the clean Nero provider (providers/nero.js).
    // No client-side resolveDirectStream needed here

    // İlk seçilen hat, kullanıcı el ile kaynak değiştirdiğinde ve otomatik
    // failover sonrasında moderatör tarafından diğer odaya bildirilir.
    broadcastRoomSource();

    wrapper.innerHTML = renderPlayerContent();
    renderPlayerIcons(wrapper);
    if (wrapper.querySelector('#cp-vsplash')) {
      mountVizyonaSplash(srv || null, playbackRun);
    }
    // Kaynak değişimi oynatıcı alanını yeniden oluşturur; oda tepkileri de
    // her yeni alana tekrar takılmalı.
    renderRoomReactionDock();
    refreshOfflineDownloadButton();
    updateServerPillsEvents();
    updateActiveSourceLabel();
    nativeSahneBaglan();

    const dogrulamaKoprusu = window.CinePulseDesktop?.openVerificationPlayer ? window.CinePulseDesktop : androidDogrulamaKopru();
    if (srv?.requiresVerification && dogrulamaKoprusu) {
      const bridge = dogrulamaKoprusu;
      const requestId = `luna-${Date.now()}-${playbackRun}`;
      let disposed = false;
      const bounds = () => {
        const rect = wrapper.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      };
      const position = () => {
        if (!disposed) bridge.positionVerificationPlayer({ requestId, bounds: bounds() }).catch(() => { });
      };
      const observer = new ResizeObserver(position);
      observer.observe(wrapper);
      playbackScope.on(window, 'resize', position);
      playbackScope.on(window, 'scroll', position, true);
      playbackScope.add(() => {
        disposed = true;
        observer.disconnect();
        bridge.closeVerificationPlayer(requestId).catch(() => { });
      });
      const unsubscribe = bridge.onVerificationPlayerResolved(({ requestId: resolvedId, url, streamUrl, format, headers }) => {
        if (disposed || closed || resolvedId !== requestId || playbackRun !== playbackGeneration) return;
        disposed = true;
        observer.disconnect();
        bridge.closeVerificationPlayer(requestId).catch(() => { });
        const directUrl = streamUrl || url;
        if (!directUrl) return;
        const fmt = format || (/\.mp4(\?|$)|pixeldrain\.com\/api\/file\//i.test(directUrl) ? 'mp4' : 'm3u8');
        srv.url = directUrl;
        srv.streamUrl = directUrl;
        srv.format = fmt;
        srv.isHls = fmt === 'm3u8';
        srv.isDirectVideo = true;
        srv.isIframe = false;
        srv.gomulu = false;
        srv.isPageEmbed = false;
        srv.requiresVerification = false;
        srv.verificationCompleted = true;
        if (headers && Object.keys(headers).length) {
          srv.headers = { ...(srv.headers || {}), ...headers };
        }
        updateActiveSourceLabel();
        updatePlayerContainer();
      });
      playbackScope.add(unsubscribe);
      try {
        await bridge.openVerificationPlayer({ requestId, url: srv.url || srv.streamUrl, bounds: bounds() });
        if (disposed) bridge.closeVerificationPlayer(requestId).catch(() => { });
      } catch (error) {
        if (!disposed) wrapper.innerHTML = '<div role="alert" style="padding:2rem">Doğrulama alanı açılamadı. Başka bir kaynak seçip yeniden deneyebilirsin.</div>';
        console.warn('[Luna] Verification view:', error);
      }
      return;
    }

    const switchVipDirectBtn = document.getElementById('btn-switch-vip-direct');
    if (switchVipDirectBtn) {
      switchVipDirectBtn.addEventListener('click', () => {
        // Find first non-torrent direct stream
        const directIdx = activeServers.findIndex(s => s && (s.isDirectVideo || s.isHls || (s.streamUrl && !s.streamUrl.startsWith('magnet:')) && !s.isTorrent));
        if (directIdx !== -1 && directIdx !== currentServerIndex) {
          currentServerIndex = directIdx;
          failoverCountInSession = 0;
          updateActiveSourceLabel();
          updatePlayerContainer();
        } else {
          const tabDub = document.getElementById('tab-dubbed');
          if (tabDub) tabDub.click();
        }
      });
    }

    const fallbackBtn = document.getElementById('btn-switch-subtitled-fallback');
    if (fallbackBtn) {
      fallbackBtn.addEventListener('click', () => {
        if (currentCategory === 'dubbed') {
          const tabSub = document.getElementById('tab-subtitled');
          if (tabSub) tabSub.click();
        } else {
          const tabDub = document.getElementById('tab-dubbed');
          if (tabDub) tabDub.click();
        }
      });
    }

    const retryBtn = document.getElementById('btn-retry-discovery');
    if (retryBtn) {
      retryBtn.addEventListener('click', () => {
        startServerDiscovery();
      });
    }

    const isDirectPlayable = Boolean(
      srv?.isDirectVideo ||
      srv?.isHls ||
      (srv?.streamUrl && !srv.streamUrl.startsWith('magnet:') && (
        srv.streamUrl.includes('.m3u8') ||
        srv.streamUrl.includes('.txt') ||
        srv.streamUrl.includes('.mp4') ||
        srv.streamUrl.includes('.mkv') ||
        srv.streamUrl.includes('/torrent/') ||
        /^https?:\/\/(?:127\.0\.0\.1|localhost):\d+\/(?:f|torrent\/)/i.test(srv.streamUrl)
      ))
    );
    // GEÇİCİ TANI (2026-10-25): halka tampon — CDP ile okunur.
    try { (window.__cpLog = window.__cpLog || []).push([Date.now() % 100000, 'GIRIS', (srv?.displayName || srv?.name || '?'), isDirectPlayable ? 'D' : 'E', String(srv?.streamUrl || srv?.url || '').slice(0, 90)]); if (window.__cpLog.length > 120) window.__cpLog.shift(); } catch (_) { }

    if (isDirectPlayable) {
      if (activeHlsInstance) {
        try { activeHlsInstance.destroy(); } catch (_) { }
        activeHlsInstance = null;
      }
      if (activeAudioHlsInstance) {
        try { activeAudioHlsInstance.destroy(); } catch (_) { }
        activeAudioHlsInstance = null;
      }

      const videoEl = document.getElementById('hls-video-player');
      const streamUrl = getStreamSafeUrl(srv);

      // #1 Jenerik atlama: bölüm/medya değiştiyse AniSkip aralıklarını tazelen.
      jenerikDurumKur(videoEl, { tur: isSeries ? 'tv' : 'movie', tmdbId, sezon: currentSeason, bolum: currentEpisode, sezonlarListesi: currentSeasonsList });

      const isBlobOrOffline = isOfflinePlayback || /^(blob:|data:)/i.test(String(streamUrl || '').trim());
      const useNativePlayer = nativeOynaticiVar() && !isBlobOrOffline;
      if (isBlobOrOffline && nativeOynaticiVar()) {
        nativeOynatma.aktif = false;
        nativeBekcisiniDurdur();
        try { nativeKapat(); } catch (_) { }
        try { document.documentElement.classList.add('cp-offline-blob-active'); } catch (_) { }
      } else {
        try { document.documentElement.classList.remove('cp-offline-blob-active'); } catch (_) { }
      }

      // ANDROID: WebView <video> artık DOM'da yok (yukarıdaki kalıcı kapı) —
      // native dallar videoEl'i ZORUNLU saymaz; köprü yeter.
      if (streamUrl && (videoEl || useNativePlayer)) {
        // OYNATMA APK İÇİNDEKİ NATIVE OYNATICIYA DEVREDİLİR (Android).
        // ÖLÇÜLEN GERÇEK: WebView (Chromium) bu kaynakların çoğunu açmıyor;
        // APK içindeki Media3/ExoPlayer ile GoT oynadı (video.currentTime
        // ilerledi, ekran görüntüsüyle doğrulandı). Cihazın donanım çözücüsü
        // kullanılır, H.264/H.265/HLS hepsi çözülür. WebView oynatıcı yalnız
        // native oynatıcı yoksa veya çevrimdışı blob oynatılıyorsa devreye girer.
        if (useNativePlayer) {
          /* ── İÇERİK BAŞLAMADAN HEMEN ÖNCEKİ HAZIRLIK ─────────────────────
             1) SES: yayının manifestindeki ses parçaları okunur. Türkçe ses
                parçası VARSA yayın gerçekten DUBLAJ'dır; yoksa özgün ses +
                altyazı gerekir. Etiket böylece sağlayıcı adına değil ÖLÇÜLEN
                sese göre yazılır (kullanıcı bunu istedi).
             2) ALTYAZI: OpenSubtitles v3'ten Türkçe (yoksa İngilizce/normal)
                indirilip WebVTT'ye çevrilir ve PLAY ANINDA native oynatıcıya
                verilir — ExoPlayer'da oynatma başladıktan sonra altyazı
                EKLENEMEZ, bu yüzden liste oynatmayla birlikte taşınır.
             İkisi PARALEL çalışır; toplam bekleme en fazla ~4 sn, tipik ~1 sn. */
          const altyaziGirdisi = {
            imdbId: currentImdbId,
            tmdbId,
            title: seriesTitle || title || originalTitle || '',
            type: isSeries ? 'tv' : 'movie',
            season: currentSeason,
            episode: currentEpisode
          };
          const isLocalLoopbackTorrent = Boolean(
            srv?.isTorrent || /^https?:\/\/(?:127\.0\.0\.1|localhost):\d+\//i.test(String(streamUrl || ''))
          );
          const [sesBilgi, altyazilar] = await Promise.all([
            isLocalLoopbackTorrent
              ? Promise.resolve(null)
              : Promise.race([
                yayinSesBilgisi(streamUrl).catch(() => null),
                new Promise((cozum) => setTimeout(() => cozum(null), 2500))
              ]),
            Promise.race([
              nativeAltyazilariHazirla(altyaziGirdisi, { enFazla: 3, srv }).catch(() => []),
              new Promise((cozum) => setTimeout(() => cozum([]), 9500))
            ])
          ]);
          if (closed || playbackRun !== playbackGeneration) return;
          nativeOynatma.sesBilgisi = sesBilgi || null;
          nativeOynatma.sesEtiketi = sesEtiketi(sesBilgi);
          if (nativeOynatma.sesEtiketi) {
            const altyaziNotu = altyazilar.length
              ? ` · ${altyazilar[0].etiket} altyazı hazır`
              : ' · altyazı bulunamadı';
            showToast(`Bu yayın: ${nativeOynatma.sesEtiketi}${altyaziNotu}`, 'info');
          } else if (altyazilar.length) {
            showToast(`${altyazilar[0].etiket} altyazı açıldı.`, 'success');
          }
          // Stremio tarzı perde: video açılana kadar arkada blurlu yatay backdrop.
          if (backdropPath) {
            const backdropUrl = backdropPath.startsWith('http') ? backdropPath : `https://image.tmdb.org/t/p/w780${backdropPath}`;
            nativeBackdrop(backdropUrl);
          }
          try { window.CinePulsePlayer?.nativeLogo?.(resolvedLogoUrl || ''); } catch (_) { }
          let kaynakMetni = String(srv?.displayName || srv?.name || '');
          try { kaynakMetni = getSourceLabel(srv) + ' ' + kaynakMetni; } catch (_) { }
          let dilTahmini = dilAlgila({
            kaynakAdi: kaynakMetni,
            url: streamUrl, bilgi: sesBilgi, altyaziVar: altyazilar.length > 0
          });
          if (currentCategory === 'dubbed' && (srv?.trSes === true || srv?.dilDurumu === 'dublaj' || sesBilgi?.turkceVar)) {
            dilTahmini = 'dublaj';
          }
          try { (window.__cpLog = window.__cpLog || []).push([Date.now() % 100000, 'DIL', dilTahmini || '-', kaynakMetni.slice(0, 40)]); } catch (_) { }
          syncNativeKaynakDurumu();
          if (nativeOynat(streamUrl, srv?.headers || null, altyazilar, initialTime, dilTahmini, resolvedLogoUrl)) {
            dismissVizyonaSplash(true);
            // Sonraki bölümü 8 sn sonra arka planda sessizce ısıt (akıcı bölüm geçişi)
            if (isSeries && tmdbId && !isOfflinePlayback) {
              playbackScope.setTimeout(() => {
                if (closed) return;
                import('../../services/kaynak/kaynakOnIsitma.js').then(({ kaynaklariIsit }) => {
                  kaynaklariIsit({
                    type: 'tv',
                    tmdbId,
                    imdbId: currentImdbId || imdbId || '',
                    title: cleanSeriesName,
                    originalTitle: originalTitle || cleanSeriesName,
                    year,
                    season: currentSeason,
                    episode: currentEpisode + 1,
                  });
                }).catch(() => {});
              }, 8000);
            }
            try { (window.__cpLog = window.__cpLog || []).push([Date.now() % 100000, 'NATIVE-OK', String(streamUrl).slice(0, 80)]); } catch (_) { }
            nativeOynatma.aktif = true;
            nativeOynatma.bitisBildirildi = false;
            // Native oynatıcı kaynağı çözemezse bekçi durmalı; yoksa ölü
            // oynatıcıdan okunan konum yanlış ilerleme yazardı.
            const hataJetonu = playbackRun;
            window.addEventListener('cp-native-hata', (ev) => {
              if (hataJetonu !== playbackRun) return;
              // Resume konumu kaynaklar arasında birebir aynı segment/seek
              // noktasına takılabiliyor. Hata anındaki konumu koru; konum
              // okunamıyorsa kayıtlı resume noktasından 8 sn geri sarıp diğer
              // sağlayıcıya geç. Böylece aynı bozuk HLS parçasına tekrar
              // atlayarak yedek hattı da anında düşürmeyiz.
              const hataKonumu = oynatmaKonum();
              const devamNoktasi = hataKonumu > 0 ? hataKonumu : Number(initialTime) || 0;
              if (devamNoktasi > 0) {
                initialTime = Math.max(0, devamNoktasi - 8);
                simulatedCurrentTime = initialTime;
              }
              nativeOynatma.aktif = false;
              nativeBekcisiniDurdur();
              // ÖLÇÜLEN HATA (2026-10-17, kullanıcı: "kısa dizilerde
              // kaynaklarda oynatılmıyor"): native oynatıcı kaynağı
              // çözemezse hiçbir şey olmuyordu — oynatma sessizce ölüyordu
              // (ne hata, ne kaynak atlama). Artık sıradaki kaynağa geçilir;
              // hepsi biterse mevcut kaynak rehberi görünür.
              const mesaj = (ev && ev.detail) || 'Kaynak cihazda açılamadı';
              triggerAutoFailover(mesaj);
            }, { once: true });
            // İlerleme + oda senkronu WebView'in <video> olaylarından değil,
            // bu bekçiden beslenir (native modda <video> hiç oynamaz).
            nativeBekcisiniBaslat();
            nativeModAc();
            syncNativeKaynakDurumu();
            playbackScope.setTimeout(syncNativeKaynakDurumu, 350);
            return;
          }
        }
        // KULLANICI KURALI (2026-10-25): cihaz oynatıcı varken WebView oynatıcısına
        // (hls.js / <video>) DÜŞÜLMEZ. nativeOynat açamadıysa sıradaki hat devreye
        // girer; eski "tarayıcı oynatıcı üste çıkıyor" davranışı bilinçli olarak yok.
        if (useNativePlayer) {
          triggerAutoFailover('Cihaz oynatıcı bu kaynağı açamadı [kalici]');
          return;
        }
        if (useNativePlayer) {
          /* ── İÇERİK BAŞLAMADAN HEMEN ÖNCEKİ HAZIRLIK ─────────────────────
             1) SES: yayının manifestindeki ses parçaları okunur. Türkçe ses
                parçası VARSA yayın gerçekten DUBLAJ'dır; yoksa özgün ses +
                altyazı gerekir. Etiket böylece sağlayıcı adına değil ÖLÇÜLEN
                sese göre yazılır (kullanıcı bunu istedi).
             2) ALTYAZI: OpenSubtitles v3'ten Türkçe (yoksa İngilizce/normal)
                indirilip WebVTT'ye çevrilir ve PLAY ANINDA native oynatıcıya
                verilir — ExoPlayer'da oynatma başladıktan sonra altyazı
                EKLENEMEZ, bu yüzden liste oynatmayla birlikte taşınır.
             İkisi PARALEL çalışır; toplam bekleme en fazla ~4 sn, tipik ~1 sn. */
          const altyaziGirdisi = {
            imdbId: currentImdbId,
            tmdbId,
            title: seriesTitle || title || originalTitle || '',
            type: isSeries ? 'tv' : 'movie',
            season: currentSeason,
            episode: currentEpisode
          };
          const isLocalLoopbackTorrent = Boolean(
            srv?.isTorrent || /^https?:\/\/(?:127\.0\.0\.1|localhost):\d+\//i.test(String(streamUrl || ''))
          );
          const [sesBilgi, altyazilar] = await Promise.all([
            isLocalLoopbackTorrent
              ? Promise.resolve(null)
              : Promise.race([
                yayinSesBilgisi(streamUrl).catch(() => null),
                new Promise((cozum) => setTimeout(() => cozum(null), 2500))
              ]),
            Promise.race([
              nativeAltyazilariHazirla(altyaziGirdisi, { enFazla: 3, srv }).catch(() => []),
              new Promise((cozum) => setTimeout(() => cozum([]), 9500))
            ])
          ]);
          if (closed || playbackRun !== playbackGeneration) return;
          nativeOynatma.sesBilgisi = sesBilgi || null;
          nativeOynatma.sesEtiketi = sesEtiketi(sesBilgi);
          if (nativeOynatma.sesEtiketi) {
            const altyaziNotu = altyazilar.length
              ? ` · ${altyazilar[0].etiket} altyazı hazır`
              : ' · altyazı bulunamadı';
            showToast(`Bu yayın: ${nativeOynatma.sesEtiketi}${altyaziNotu}`, 'info');
          } else if (altyazilar.length) {
            showToast(`${altyazilar[0].etiket} altyazı açıldı.`, 'success');
          }
          let kaynakMetni = String(srv?.displayName || srv?.name || '');
          try { kaynakMetni = getSourceLabel(srv) + ' ' + kaynakMetni; } catch (_) { }
          let dilTahmini = dilAlgila({
            kaynakAdi: kaynakMetni,
            url: streamUrl, bilgi: sesBilgi, altyaziVar: altyazilar.length > 0
          });
          if (currentCategory === 'dubbed' && (srv?.trSes === true || srv?.dilDurumu === 'dublaj' || sesBilgi?.turkceVar)) {
            dilTahmini = 'dublaj';
          }
          try { (window.__cpLog = window.__cpLog || []).push([Date.now() % 100000, 'DIL', dilTahmini || '-', kaynakMetni.slice(0, 40)]); } catch (_) { }
          syncNativeKaynakDurumu();
          if (nativeOynat(streamUrl, srv?.headers || null, altyazilar, initialTime, dilTahmini, resolvedLogoUrl)) {
            dismissVizyonaSplash(true);
            // Sonraki bölümü 8 sn sonra arka planda sessizce ısıt (akıcı bölüm geçişi)
            if (isSeries && tmdbId && !isOfflinePlayback) {
              playbackScope.setTimeout(() => {
                if (closed) return;
                import('../../services/kaynak/kaynakOnIsitma.js').then(({ kaynaklariIsit }) => {
                  kaynaklariIsit({
                    type: 'tv',
                    tmdbId,
                    imdbId: currentImdbId || imdbId || '',
                    title: cleanSeriesName,
                    originalTitle: originalTitle || cleanSeriesName,
                    year,
                    season: currentSeason,
                    episode: currentEpisode + 1,
                  });
                }).catch(() => {});
              }, 8000);
            }
            nativeOynatma.aktif = true;
            nativeOynatma.bitisBildirildi = false;
            // Native oynatıcı kaynağı çözemezse bekçi durmalı; yoksa ölü
            // oynatıcıdan okunan konum yanlış ilerleme yazardı.
            const hataJetonu = playbackRun;
            window.addEventListener('cp-native-hata', (ev) => {
              if (hataJetonu !== playbackRun) return;
              const hataKonumu = oynatmaKonum();
              const devamNoktasi = hataKonumu > 0 ? hataKonumu : Number(initialTime) || 0;
              if (devamNoktasi > 0) {
                initialTime = Math.max(0, devamNoktasi - 8);
                simulatedCurrentTime = initialTime;
              }
              nativeOynatma.aktif = false;
              nativeBekcisiniDurdur();
              // ÖLÇÜLEN HATA (2026-10-17, kullanıcı: "kısa dizilerde
              // kaynaklarda oynatılmıyor"): native oynatıcı kaynağı
              // çözemezse hiçbir şey olmuyordu — oynatma sessizce ölüyordu
              // (ne hata, ne kaynak atlama). Artık sıradaki kaynağa geçilir;
              // hepsi biterse mevcut kaynak rehberi görünür.
              const mesaj = (ev && ev.detail) || 'Kaynak cihazda açılamadı';
              triggerAutoFailover(mesaj);
            }, { once: true });
            // İlerleme + oda senkronu WebView'in <video> olaylarından değil,
            // bu bekçiden beslenir (native modda <video> hiç oynamaz).
            nativeBekcisiniBaslat();
            nativeModAc();
            syncNativeKaynakDurumu();
            playbackScope.setTimeout(syncNativeKaynakDurumu, 350);
            return;
          }
        }
        let isHlsStream = streamUrl.includes('.m3u8') || streamUrl.includes('.txt') || srv.isHls;
        const isDesktopDirectVideo = isDesktopApp() && Boolean(srv?.isDirectVideo);

        // Desktop'a gelen doğrudan MP4'ler de proxylenmeli: bazı sağlayıcılar
        // CORS başlığı göndermez ve video elementi crossorigin=anonymous kullanır.
        if (!isNativeAndroidApp() && (isHlsStream || isDesktopDirectVideo) && /^https?:\/\//i.test(streamUrl)) {
          try {
            const parsed = new URL(streamUrl);
            if (
              parsed.origin !== window.location.origin &&
              parsed.hostname !== '127.0.0.1' &&
              parsed.hostname !== 'localhost' &&
              !streamUrl.includes('/torrent/') &&
              !streamUrl.includes('/api/stream-proxy') &&
              !streamUrl.includes('/api/hls_proxy')
            ) {
              const customRef = (srv?.headers && (srv.headers.Referer || srv.headers.referer)) || `${parsed.origin}/`;
              const customOrigin = srv?.headers?.Origin || srv?.headers?.origin || '';
              streamUrl = mediaPlaybackProxyUrl(streamUrl, customRef, customOrigin, srv?.headers || null);
            }
          } catch (_) { }
        }
        const isDizisolFilmMakinesi = srv?.source === 'DS' && /filmmakinesi/i.test([
          srv?.id,
          srv?.name,
          srv?.displayName,
          srv?.provider
        ].filter(Boolean).join(' '));
        // Tüm DS kaynakları için: imagestoo, pal-vds, hdfilmdelisi, vidmixi, vb.
        const isDizisolSource = srv?.source === 'DS';

        if (isHlsStream && Hls.isSupported()) {
          // Sihirbaz "Önbellek & Arabellek Boyutu" (cp_buffer_size_mb) → hls.js'in
          // kendi maxBufferSize (bayt) alanına dürüst bağlanır; ayar yoksa bugünkü 300MB.
          const tamponMb = normalizeBufferMb(
            (() => { try { return localStorage.getItem('cp_buffer_size_mb'); } catch (_) { return null; } })()
          );
          const hls = new Hls({
            // Electron'da AES-128 sifreli .txt/.ts akislarinda (orn. pilavyer / Pulse Cift)
            // progressive + worker bilesimi kismi paket/sifre cozme takilmasina yol acabiliyor.
            enableWorker: !isDesktopApp(),
            lowLatencyMode: false,
            startFragPrefetch: true,
            progressive: false,
            backBufferLength: 30,
            maxBufferLength: 30,
            maxMaxBufferLength: 600,
            maxBufferSize: tamponMb * 1024 * 1024,
            maxBufferHole: 0.5,
            highBufferWatchdogPeriod: 2,
            nudgeOffset: 0.2,
            nudgeMaxRetry: 6,
            abrEwmaDefaultEstimate: 5000000,
            abrEwmaFastVoD: 3,
            abrBandWidthFactor: 0.92,
            // DS kaynakları s2k proxy latency yüzünden yavaş olabilir;
            // kısa timeout + retry ile HLS.js kendi kendine recover edebilir.
            fragLoadingTimeOut: isDizisolFilmMakinesi ? 8000 : (isDizisolSource ? 12000 : 20000),
            manifestLoadingTimeOut: 15000,
            levelLoadingTimeOut: 15000,
            fragLoadingMaxRetry: isDizisolFilmMakinesi ? 1 : (isDizisolSource ? 3 : 6),
            manifestLoadingMaxRetry: 4,
            levelLoadingMaxRetry: 4,
            xhrSetup: (xhr) => {
              try { xhr.referrerPolicy = 'no-referrer'; } catch (_) { }
            }
          });
          activeHlsInstance = hls;

          const applySafeSeek = () => {
            if (initialTime > 0) {
              const dur = videoEl.duration;
              if (dur && isFinite(dur) && dur > 10) {
                if (initialTime >= dur - 15) {
                  videoEl.currentTime = 0;
                  return;
                }
              }
              videoEl.currentTime = initialTime;
            }
          };

          hls.loadSource(streamUrl);
          hls.attachMedia(videoEl);
          // A playlist can load successfully while its protected segments never
          // deliver a decodable frame. Do not leave a manually selected HLS
          // source spinning forever in that state.
          const expectedStartTime = initialTime > 0 ? initialTime : 0;
          let hlsClockAdvanced = false;
          let lastHlsPosition = expectedStartTime;
          let lastHlsProgressAt = Date.now();
          playbackScope.on(videoEl, 'timeupdate', () => {
            if (videoEl.currentTime > expectedStartTime + 0.25) hlsClockAdvanced = true;
            if (Math.abs(videoEl.currentTime - lastHlsPosition) > 0.1) {
              lastHlsPosition = videoEl.currentTime;
              lastHlsProgressAt = Date.now();
            }
          });
          /* ── EVRENSEL OYNATMA PİLOTU (2026-11-14, kullanıcı talebi: "kaynak
             seçimini tamamen otomatikleştir") ─────────────────────────────
             Eski bekçiler yalnız belli aileler (Dizisol/HDF/FilmMakinesi)
             için vardı; diğer 50+ kaynakta akış 0. saniyede takılınca ekran
             siyah kalıyor, kullanıcı elle başka kaynak seçmek zorunda
             kalıyordu. Artık HER kaynakta aynı pilot koşar:
               • İLK VERİ: kaynağın yüklenmesinden sonra 16 sn içinde hiç
                 kare gösterilmediyse (0:00 takılma) sıradaki kaynağa geç.
               • İLERLEME: kare gösterildikten sonra duraklatma/arama olma-
                 dan 20 sn ilerlemeyen akış ölü sayılır, sıradaki kaynağa geç.
             triggerAutoFailover başarısız kaynağı hatırlar, öncelik sırasın-
             daki canlı kaynağı sessizce açar; tüm hatlar biterse bilgilendir-
             me kartı gösterir. Kullanıcı hiçbir karar vermez. */
          playbackScope.on(videoEl, 'seeking', () => { lastHlsProgressAt = Date.now(); });
          let hlsYenidenPlay = false; // "hiç başlamadı" → tek seferlik play() kurtarması
          playbackScope.setInterval(() => {
            if (closed || playbackRun !== playbackGeneration || activeHlsInstance !== hls) return;
            if (videoEl.ended) return;
            const sessizSüre = Date.now() - lastHlsProgressAt;
            if (!hlsClockAdvanced) {
              // YAYIN HİÇ BAŞLAMADI: play() reddedilmiş ya da kaynak 0:00'da
              // sessizce durmuş olabilir. Eskiden paused'da pilot "atlıyordu"
              // ve ekran siyah kalıyordu. Artık: 4 sn'de bir play() kurtarması
              // (sessiz yedekli), 16 sn'de sıradaki kaynağa SESSİZ düşüş.
              if (videoEl.paused && !hlsYenidenPlay && sessizSüre > 4000) {
                hlsYenidenPlay = true;
                const p = videoEl.play();
                if (p && p.catch) p.catch(() => { videoEl.muted = true; videoEl.play().catch(() => { }); });
              }
              if (sessizSüre > 16000) {
                try { hls.destroy(); } catch (_) { }
                if (activeHlsInstance === hls) activeHlsInstance = null;
                triggerAutoFailover('Yayın ilk veriyi vermedi (otomatik yedek)');
              }
              return;
            }
            // Video en az bir kez aktı: paused artık kullanıcının kendi duraklatması
            // — dokunulmaz; yalnız akış takıldıysa (20 sn) düş.
            if (videoEl.paused) return;
            if (sessizSüre > 20000) {
              try { hls.destroy(); } catch (_) { }
              if (activeHlsInstance === hls) activeHlsInstance = null;
              triggerAutoFailover('Yayın akışı durdu (otomatik yedek)');
            }
          }, 3000);
          const hlsTrSesMi = (t) => /t[üu]rk|dublaj|\b(?:tr|tur|trk)\b/i.test(String(t?.name || ''))
            || /^(?:tr|tur|trk)(?:[-_]|$)/i.test(String(t?.lang || '').trim());
          const hlsSesIziniUygula = () => {
            if (!hls.audioTracks || hls.audioTracks.length <= 1) return;
            const trIdx = hls.audioTracks.findIndex(hlsTrSesMi);
            if (currentCategory === 'subtitled') {
              const origIdx = hls.audioTracks.findIndex((t) => !hlsTrSesMi(t));
              if (origIdx !== -1 && hls.audioTrack !== origIdx) {
                hls.audioTrack = origIdx;
              }
            } else if (trIdx !== -1 && hls.audioTrack !== trIdx) {
              hls.audioTrack = trIdx;
            }
          };
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            // Çift sesli HLS akışlarında aktif sekmeye göre ses izi seç:
            // Dublaj sekmesinde Türkçe ses, Altyazılı sekmesinde özgün/yabancı ses.
            hlsSesIziniUygula();
            applySafeSeek();
            const playPromise = videoEl.play();
            if (playPromise !== undefined) {
              playPromise.catch(() => {
                videoEl.muted = true;
                videoEl.play().catch(() => { });
              });
            }
          });
          hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, () => {
            hlsSesIziniUygula();
            const audioSub = document.querySelector('#custom-menu-active-audio');
            if (audioSub && hls.audioTracks && hls.audioTracks.length > 1) {
              const act = hls.audioTracks[hls.audioTrack];
              let label = act ? (act.name || act.lang || `Ses ${hls.audioTrack + 1}`) : 'Otomatik';
              if (hlsTrSesMi(act)) label = 'Türkçe Dublaj';
              else if (/en|eng|orig/i.test(label)) label = 'Orijinal (İngilizce)';
              audioSub.textContent = label;
            }
          });
          playbackScope.on(videoEl, 'loadedmetadata', applySafeSeek, { once: true });

          let networkErrorCount = 0;
          let mediaErrorCount = 0;
          hls.on(Hls.Events.ERROR, (event, data) => {
            if (closed || playbackRun !== playbackGeneration || activeHlsInstance !== hls) return;
            if (data.fatal) {
              if (data.response && data.response.code >= 400) {
                try { hls.destroy(); } catch (_) { }
                activeHlsInstance = null;
                triggerAutoFailover(`Sunucu Hatası (HTTP ${data.response.code})`);
                return;
              }
              switch (data.type) {
                case Hls.ErrorTypes.NETWORK_ERROR:
                  networkErrorCount++;
                  if (networkErrorCount > 2) {
                    try { hls.destroy(); } catch (_) { }
                    activeHlsInstance = null;
                    triggerAutoFailover('Ağ Hatası (Bağlantı koptu)');
                  } else {
                    hls.startLoad();
                  }
                  break;
                case Hls.ErrorTypes.MEDIA_ERROR:
                  mediaErrorCount++;
                  console.warn('[PlayerModal] Hls Media Error, recovering...', mediaErrorCount, data);
                  if (mediaErrorCount <= 2) {
                    hls.recoverMediaError();
                  } else if (mediaErrorCount <= 4) {
                    try { hls.swapAudioCodec(); } catch (_) { }
                    hls.recoverMediaError();
                  } else {
                    try { hls.destroy(); } catch (_) { }
                    activeHlsInstance = null;
                    triggerAutoFailover('Medya Çözümleme Hatası');
                  }
                  break;
                default:
                  try { hls.destroy(); } catch (_) { }
                  activeHlsInstance = null;
                  triggerAutoFailover('Oynatma Hatası');
                  break;
              }
            }
          });
        } else if (isHlsStream && videoEl.canPlayType('application/vnd.apple.mpegurl')) {
          // Native HLS fallback (primarily Safari/WebKit).
          videoEl.src = streamUrl;
          const startIosPlayback = () => {
            if (initialTime > 0) {
              const dur = videoEl.duration;
              if (dur && isFinite(dur) && dur > 10 && initialTime >= dur - 15) {
                videoEl.currentTime = 0;
              } else {
                videoEl.currentTime = initialTime;
              }
            }
            const pp = videoEl.play();
            if (pp !== undefined) {
              pp.catch(() => {
                videoEl.muted = true;
                videoEl.play().catch(() => { });
              });
            }
          };
          playbackScope.on(videoEl, 'loadedmetadata', startIosPlayback, { once: true });
          playbackScope.on(videoEl, 'canplay', startIosPlayback, { once: true });
          startIosPlayback();
          playbackScope.on(videoEl, 'error', () => {
            if (closed || playbackRun !== playbackGeneration) return;
            triggerAutoFailover('Yerel HLS oynatıcı hatası');
          });

          // EVRENSEL OYNATMA PİLOTU — native HLS yedeği (Safari/WebKit):
          // hls.js yolu ile aynı ilk-veri (16 sn) + ilerleme (20 sn) kuralları.
          const expectedStartTime = initialTime > 0 ? initialTime : 0;
          let nativeClockAdvanced = false;
          let lastNativePosition = expectedStartTime;
          let lastNativeProgressAt = Date.now();
          playbackScope.on(videoEl, 'timeupdate', () => {
            if (videoEl.currentTime > expectedStartTime + 0.25) nativeClockAdvanced = true;
            if (Math.abs(videoEl.currentTime - lastNativePosition) > 0.1) {
              lastNativePosition = videoEl.currentTime;
              lastNativeProgressAt = Date.now();
            }
          });
          playbackScope.on(videoEl, 'seeking', () => { lastNativeProgressAt = Date.now(); });
          let nativeYenidenPlay = false; // "hiç başlamadı" → tek seferlik play() kurtarması
          playbackScope.setInterval(() => {
            if (closed || playbackRun !== playbackGeneration) return;
            if (videoEl.ended) return;
            const sessizSüre = Date.now() - lastNativeProgressAt;
            if (!nativeClockAdvanced) {
              // Yayın hiç başlamadıysa pilot DURMAZ: 4 sn'de play() kurtarması,
              // 16 sn'de sıradaki hat sessiz açılır (bkz. HLS yolundaki pilot).
              if (videoEl.paused && !nativeYenidenPlay && sessizSüre > 4000) {
                nativeYenidenPlay = true;
                const p = videoEl.play();
                if (p && p.catch) p.catch(() => { videoEl.muted = true; videoEl.play().catch(() => { }); });
              }
              if (sessizSüre > 16000) {
                triggerAutoFailover('Yayın ilk veriyi vermedi (otomatik yedek)');
                return;
              }
              return;
            }
            if (videoEl.paused) return; // kullanıcı kendi duraklattı — dokunma
            if (sessizSüre > 20000) {
              triggerAutoFailover('Yayın akışı durdu (otomatik yedek)');
            }
          }, 3000);
        } else {
          videoEl.src = streamUrl;

          const startDirectPlayback = () => {
            if (initialTime > 0) {
              const dur = videoEl.duration;
              if (dur && isFinite(dur) && dur > 10 && initialTime >= dur - 15) {
                videoEl.currentTime = 0;
              } else {
                videoEl.currentTime = initialTime;
              }
            }
            const playPromise = videoEl.play();
            if (playPromise !== undefined) {
              playPromise.catch(() => {
                // If browser autoplay policy blocks audio, start muted so video plays immediately
                videoEl.muted = true;
                videoEl.play().catch(() => { });
              });
            }
          };

          playbackScope.on(videoEl, 'loadedmetadata', startDirectPlayback, { once: true });
          playbackScope.on(videoEl, 'canplay', startDirectPlayback, { once: true });
          startDirectPlayback();

          playbackScope.on(videoEl, 'error', () => {
            if (closed || playbackRun !== playbackGeneration) return;
            triggerAutoFailover('Video Oynatma Hatası');
          });

          // EVRENSEL OYNATMA PİLOTU — doğrudan (MP4/MKV) yol: hata EVENT'İ
          // gelmeyen "sessiz ölüm" durumlarını yakalar (sunucu bozuk dosya
          // döner ya da indirme hiç başlamazsa video hata vermez, sadece
          // 0:00'da asılı kalır). Aynı kurallar: 16 sn ilk veri, 20 sn ilerleme.
          const expectedStartTime = initialTime > 0 ? initialTime : 0;
          let directClockAdvanced = false;
          let lastDirectPosition = expectedStartTime;
          let lastDirectProgressAt = Date.now();
          playbackScope.on(videoEl, 'timeupdate', () => {
            if (videoEl.currentTime > expectedStartTime + 0.25) directClockAdvanced = true;
            if (Math.abs(videoEl.currentTime - lastDirectPosition) > 0.1) {
              lastDirectPosition = videoEl.currentTime;
              lastDirectProgressAt = Date.now();
            }
          });
          playbackScope.on(videoEl, 'seeking', () => { lastDirectProgressAt = Date.now(); });
          let directYenidenPlay = false; // "hiç başlamadı" → tek seferlik play() kurtarması
          playbackScope.setInterval(() => {
            if (closed || playbackRun !== playbackGeneration) return;
            if (videoEl.ended) return;
            const sessizSüre = Date.now() - lastDirectProgressAt;
            if (!directClockAdvanced) {
              // Yayın hiç başlamadıysa pilot DURMAZ: 4 sn'de play() kurtarması,
              // 16 sn'de sıradaki hat sessiz açılır (bkz. HLS yolundaki pilot).
              if (videoEl.paused && !directYenidenPlay && sessizSüre > 4000) {
                directYenidenPlay = true;
                const p = videoEl.play();
                if (p && p.catch) p.catch(() => { videoEl.muted = true; videoEl.play().catch(() => { }); });
              }
              if (sessizSüre > 16000) {
                triggerAutoFailover('Yayın ilk veriyi vermedi (otomatik yedek)');
                return;
              }
              return;
            }
            if (videoEl.paused) return; // kullanıcı kendi duraklattı — dokunma
            if (sessizSüre > 20000) {
              triggerAutoFailover('Yayın akışı durdu (otomatik yedek)');
            }
          }, 3000);
        }

        // Unmute on first user interaction if muted by browser autoplay policy
        const unmuteOnUserInteraction = () => {
          if (videoEl && videoEl.muted) {
            videoEl.muted = false;
          }
        };
        playbackScope.on(videoEl, 'click', unmuteOnUserInteraction, { once: true });
        const controlsBar = document.getElementById('custom-player-controls');
        if (controlsBar) playbackScope.on(controlsBar, 'click', unmuteOnUserInteraction, { once: true });

        // ============ Dual-Audio Synchronization Engine ============
        const dubbedAudioEl = document.getElementById('dubbed-audio-source');
        const btnOriginal = document.getElementById('btn-audio-original');
        const btnDubbed = document.getElementById('btn-audio-dubbed');

        const btnExtTrAudio = document.getElementById('btn-external-tr-audio');
        const extTrAudioInput = document.getElementById('cp-external-tr-audio-input');
        if (btnExtTrAudio && extTrAudioInput) {
          btnExtTrAudio.onclick = (e) => {
            e.stopPropagation();
            extTrAudioInput.click();
          };
          extTrAudioInput.onchange = (e) => {
            const file = e.target?.files?.[0];
            if (!file) return;
            try {
              if (hariciTrSes?.isBlob && hariciTrSes.url) URL.revokeObjectURL(hariciTrSes.url);
            } catch (_) { }
            const blobUrl = URL.createObjectURL(file);
            hariciTrSes = {
              url: blobUrl,
              name: file.name || 'Harici TR Ses',
              isHls: /\.m3u8$/i.test(file.name || ''),
              headers: null,
              isBlob: true,
            };
            hibritSesUygula(srv);
            showToast(`🎙️ Harici TR ses bağlandı: ${hariciTrSes.name}`, 'success');
            updatePlayerContainer();
          };
        }

        if (dubbedAudioEl && srv.dubbedAudioUrl) {
          let currentAudioTrack = currentCategory === 'dubbed' ? 'dubbed' : 'original';
          let audioHlsInitialized = false;

          const ensureDubbedAudioLoaded = () => {
            if (audioHlsInitialized || !dubbedAudioEl || !srv.dubbedAudioUrl) return;
            audioHlsInitialized = true;
            let dubbedUrl = srv.dubbedAudioUrl;
            const isAudioHls = dubbedUrl.includes('.m3u8') || srv.dubbedAudioIsHls;
            if (!isNativeAndroidApp() && /^https?:\/\//i.test(dubbedUrl)) {
              try {
                const parsedDub = new URL(dubbedUrl);
                if (
                  parsedDub.origin !== window.location.origin &&
                  parsedDub.hostname !== '127.0.0.1' &&
                  parsedDub.hostname !== 'localhost' &&
                  !dubbedUrl.includes('/api/stream-proxy') &&
                  !dubbedUrl.includes('/api/hls_proxy')
                ) {
                  const dubRef = (srv?.dubbedAudioHeaders && (srv.dubbedAudioHeaders.Referer || srv.dubbedAudioHeaders.referer)) || `${parsedDub.origin}/`;
                  const dubOrigin = srv?.dubbedAudioHeaders?.Origin || srv?.dubbedAudioHeaders?.origin || '';
                  dubbedUrl = mediaPlaybackProxyUrl(dubbedUrl, dubRef, dubOrigin, srv?.dubbedAudioHeaders || null);
                }
              } catch (_) { }
            }

            if (isAudioHls && Hls.isSupported()) {
              const audioHls = new Hls({
                enableWorker: !isDesktopApp(),
                lowLatencyMode: false,
                backBufferLength: 30,
                maxBufferLength: 30,
                maxMaxBufferLength: 60,
                maxBufferSize: 30 * 1000 * 1000,
                fragLoadingTimeOut: 25000
              });
              activeAudioHlsInstance = audioHls;
              const dubTrSesMi = (t) => /t[üu]rk|dublaj|\b(?:tr|tur|trk)\b/i.test(String(t?.name || ''))
                || /^(?:tr|tur|trk)(?:[-_]|$)/i.test(String(t?.lang || '').trim());
              const dubSesSec = () => {
                if (audioHls.audioTracks && audioHls.audioTracks.length > 1) {
                  const trIdx = audioHls.audioTracks.findIndex(dubTrSesMi);
                  if (trIdx !== -1 && audioHls.audioTrack !== trIdx) audioHls.audioTrack = trIdx;
                }
              };
              audioHls.on(Hls.Events.MANIFEST_PARSED, dubSesSec);
              audioHls.on(Hls.Events.AUDIO_TRACKS_UPDATED, dubSesSec);
              audioHls.loadSource(dubbedUrl);
              audioHls.attachMedia(dubbedAudioEl);
            } else {
              dubbedAudioEl.src = dubbedUrl;
            }
          };

          const setAudioTrack = (track, silent = false) => {
            currentAudioTrack = track;
            videoEl._currentAudioTrack = track;
            if (track === 'dubbed') {
              if (btnDubbed) btnDubbed.classList.add('active');
              if (btnOriginal) btnOriginal.classList.remove('active');

              // If the main video itself is already the dubbed stream, just unmute videoEl!
              if (!dubbedAudioEl || (srv.streamUrl === srv.dubbedAudioUrl)) {
                videoEl.muted = false;
                if (!silent) {
                  broadcastRoomSource();
                  showToast('🎙️ Türkçe Dublaj sesi aktif.', 'success');
                }
                return;
              }

              ensureDubbedAudioLoaded();
              videoEl.muted = true;
              dubbedAudioEl.muted = false;
              dubbedAudioEl.volume = videoEl.volume;
              if (videoEl.currentTime > 0 && Math.abs(dubbedAudioEl.currentTime - videoEl.currentTime) > 0.3) {
                try { dubbedAudioEl.currentTime = videoEl.currentTime; } catch (_) { }
              }
              if (!videoEl.paused) {
                dubbedAudioEl.play().catch(() => {
                  videoEl.muted = false;
                });
              }
              if (!silent) {
                broadcastRoomSource();
                showToast('🎙️ Türkçe Dublaj sesi aktif edildi.', 'success');
              }
            } else {
              if (btnOriginal) btnOriginal.classList.add('active');
              if (btnDubbed) btnDubbed.classList.remove('active');
              videoEl.muted = false;
              if (dubbedAudioEl) {
                dubbedAudioEl.muted = true;
                try { dubbedAudioEl.pause(); } catch (_) { }
              }
              if (!silent) {
                broadcastRoomSource();
                showToast('🇬🇧 Orijinal ses aktif edildi.', 'info');
              }
            }
          };

          videoEl._setAudioTrack = setAudioTrack;
          videoEl._currentAudioTrack = currentAudioTrack;

          if (btnOriginal) {
            btnOriginal.onclick = (e) => { e.stopPropagation(); setAudioTrack('original'); };
          }
          if (btnDubbed) {
            btnDubbed.onclick = (e) => { e.stopPropagation(); setAudioTrack('dubbed'); };
          }

          // Initial track setting matching the user's active category
          const initialTrack = currentCategory === 'dubbed' ? 'dubbed' : 'original';
          setAudioTrack(initialTrack, true);

          playbackScope.on(videoEl, 'canplay', () => {
            if (currentAudioTrack === 'dubbed') {
              if (Math.abs(dubbedAudioEl.currentTime - videoEl.currentTime) > 0.3) {
                try { dubbedAudioEl.currentTime = videoEl.currentTime; } catch (_) { }
              }
              if (!videoEl.paused) dubbedAudioEl.play().catch(() => { });
            }
          }, { once: true });

          playbackScope.on(videoEl, 'play', () => {
            if (currentAudioTrack === 'dubbed') {
              dubbedAudioEl.currentTime = videoEl.currentTime;
              dubbedAudioEl.play().catch(() => { });
            }
          });

          playbackScope.on(videoEl, 'pause', () => {
            if (currentAudioTrack === 'dubbed') {
              dubbedAudioEl.pause();
            }
          });

          playbackScope.on(videoEl, 'seeking', () => {
            if (currentAudioTrack === 'dubbed') {
              dubbedAudioEl.currentTime = videoEl.currentTime;
            }
          });

          playbackScope.on(videoEl, 'seeked', () => {
            if (currentAudioTrack === 'dubbed') {
              dubbedAudioEl.currentTime = videoEl.currentTime;
              if (!videoEl.paused) dubbedAudioEl.play().catch(() => { });
            }
          });

          playbackScope.on(videoEl, 'waiting', () => {
            if (currentAudioTrack === 'dubbed') {
              dubbedAudioEl.pause();
            }
          });

          playbackScope.on(videoEl, 'playing', () => {
            if (currentAudioTrack === 'dubbed') {
              if (Math.abs(dubbedAudioEl.currentTime - videoEl.currentTime) > 0.25) {
                dubbedAudioEl.currentTime = videoEl.currentTime;
              }
              dubbedAudioEl.play().catch(() => { });
            }
          });

          playbackScope.on(videoEl, 'volumechange', () => {
            if (currentAudioTrack === 'dubbed') {
              dubbedAudioEl.volume = videoEl.volume;
              dubbedAudioEl.muted = videoEl.volume === 0;
            }
          });

          playbackScope.on(videoEl, 'ratechange', () => {
            if (currentAudioTrack === 'dubbed') {
              try { dubbedAudioEl.playbackRate = videoEl.playbackRate; } catch (_) { }
            }
          });

          playbackScope.on(videoEl, 'timeupdate', () => {
            if (currentAudioTrack === 'dubbed' && !videoEl.paused) {
              const diff = Math.abs(dubbedAudioEl.currentTime - videoEl.currentTime);
              if (diff > 0.3) {
                dubbedAudioEl.currentTime = videoEl.currentTime;
              }
            }
          });
        }

        // A source is healthy only after actual frames start flowing. This avoids
        // probing every URL (which would consume mobile data and trigger CORS).
        let hasRecordedWorkingSource = false;
        const markSourceWorking = () => {
          dismissVizyonaSplash();
          if (isOfflinePlayback || hasRecordedWorkingSource || closed || playbackRun !== playbackGeneration) return;
          hasRecordedWorkingSource = true;
          rememberWorkingSource({ contentKey: getSourceContentKey(), category: currentCategory, source: srv });
        };
        playbackScope.on(videoEl, 'loadeddata', () => {
          if (closed || playbackRun !== playbackGeneration) return;
          if (videoEl.readyState >= 2) dismissVizyonaSplash();
        }, { once: true });
        playbackScope.on(videoEl, 'playing', markSourceWorking);
        playbackScope.on(videoEl, 'timeupdate', markSourceWorking);
        playbackScope.on(videoEl, 'error', () => {
          if (isOfflinePlayback) return;
          rememberFailedSource({ contentKey: getSourceContentKey(), category: currentCategory, source: srv });
        });

        // ============ Subtitle Control Engine for Torrent, Sinewix & Direct Streams ============
        attachSubtitleControls(videoEl, srv, playbackRun);
        initCustomPlayerControls(videoEl, srv);
        configureMediaSession(videoEl);
      }
    } else if (srv && !srv.requiresVerification && !srv._genelCozumDenendi && !srv.isTorrent && /^https?:\/\//i.test(srv.url || srv.streamUrl || srv.originalEmbedUrl || '')) {
      srv._genelCozumDenendi = true;
      const targetEmbed = srv.originalEmbedUrl || srv.url || srv.streamUrl;
      try {
        const cozuldu = await genelAkisCoz(targetEmbed, {
          referer: srv.referer || '',
          headers: srv.headers || undefined,
          timeoutMs: 14000
        });
        if (closed || playbackRun !== playbackGeneration) return;
        if (cozuldu?.streamUrl) {
          srv.originalEmbedUrl = srv.originalEmbedUrl || targetEmbed;
          srv.url = cozuldu.streamUrl;
          srv.streamUrl = cozuldu.streamUrl;
          srv.format = cozuldu.format || 'm3u8';
          srv.isHls = srv.format === 'm3u8';
          srv.isDirectVideo = true;
          srv.isIframe = false;
          srv.gomulu = false;
          srv.isPageEmbed = false;
          srv.genelCozuldu = true;
          if (cozuldu.headers && Object.keys(cozuldu.headers).length) {
            srv.headers = { ...(srv.headers || {}), ...cozuldu.headers };
          }
          updateActiveSourceLabel();
          updatePlayerContainer();
          return;
        }
      } catch (_) { }
      if (closed || playbackRun !== playbackGeneration) return;
      updatePlayerContainer();
      return;
    } else if (nativeOynaticiVar() && srv) {
      // KULLANICI KURALI (2026-10-25): oynatılabilir olmayan (embed) kaynak Android'de
      // tarayıcıda açılmaz — dürüst durum renderPlayerContent'te yazılır, geçiş burada.
      triggerAutoFailover('Bu kaynak cihaz oynatıcısında açılamıyor [kalici]');
    } else if (wrapper.querySelector('#cp-embed-blocked')) {
      playbackScope.setTimeout(() => triggerAutoFailover('Gömülü oynatıcı desteklenmiyor (doğrudan hatta geçiliyor)'), 600);
    }
  }

  function showDubbedFoundBanner(stream) {
    if (document.getElementById('dubbed-found-banner')) return;
    const wrapper = document.getElementById('player-iframe-wrapper');
    if (!wrapper) return;

    const banner = document.createElement('div');
    banner.id = 'dubbed-found-banner';
    banner.className = 'dubbed-found-banner';
    banner.innerHTML = `
      <div class="dubbed-found-text">
        <i data-lucide="sparkles" style="width: 15px; height: 15px; color: #dfff76;"></i>
        <span>🎙️ Türkçe Dublaj Yayını Bulundu! (${getSourceLabel(stream)})</span>
      </div>
      <button class="dubbed-found-btn" id="btn-switch-to-new-dubbed">
        <span>Dublaja Geç</span>
        <i data-lucide="arrow-right" style="width: 13px; height: 13px;"></i>
      </button>
      <button class="dubbed-found-close" id="btn-close-dubbed-banner" title="Kapat">
        <i data-lucide="x" style="width: 14px; height: 14px;"></i>
      </button>
    `;

    wrapper.appendChild(banner);
    renderPlayerIcons(banner);

    document.getElementById('btn-switch-to-new-dubbed')?.addEventListener('click', (e) => {
      e.stopPropagation();
      banner.remove();
      const tabDub = document.getElementById('tab-dubbed');
      if (tabDub) tabDub.click();
    });

    document.getElementById('btn-close-dubbed-banner')?.addEventListener('click', (e) => {
      e.stopPropagation();
      banner.remove();
    });
  }

  let isDiscoveryActive = false;
  let hasShownDubbedAlert = false;
  /* FAILOVER BEKLEME SINIRI (kullanıcı 2026-11-16): hat yanıt vermediğinde ve
     sıradaki hat yokken keşif "hâlâ çalışıyor" sayılıp sınırsız bekleniyordu;
     keşif askıda kaldıysa spinner sonsuza dek dönüyordu. Artık bekleme 25 sn
     ile sınırlı: süre dolunca oynatma başlamadıysa gösterilebilir hata açılır
     (Sıradaki Kaynak / Altyazıya Geç düğmeleriyle). Oynatma başlayınca, tarama
     bitince ve modal kapanınca zamanlayıcı iptal edilir. */
  let failoverBeklemeSaati = null;
  const failoverBeklemeyiIptalEt = () => {
    if (failoverBeklemeSaati) { clearTimeout(failoverBeklemeSaati); failoverBeklemeSaati = null; }
  };
  const failoverBeklemeKur = (reason) => {
    failoverBeklemeyiIptalEt();
    const generation = discoveryGeneration;
    failoverBeklemeSaati = setTimeout(() => {
      failoverBeklemeSaati = null;
      if (closed || generation !== discoveryGeneration) return;
      if (hasPlayerStartedPlaying) return;
      const oynatilabilir = (activeServers || []).some((s, i) => i !== currentServerIndex && s && !s.failed);
      if (oynatilabilir) return;
      showInPlayerError(reason);
    }, 25000);
  };

  function startServerDiscovery({ isEpisodeSwitch = false } = {}) {
    try { discoveryAbortController?.abort(); } catch (_) { }
    discoveryAbortController = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const generation = ++discoveryGeneration;
    const discoveryStartTime = Date.now();
    lastDiscoveryStartedAt = discoveryStartTime;
    let sourceRefreshFrame = 0;
    /* ── İLK OYNATMA KARARI (kullanıcı 2026-11-13) ────────────────────────
       Önceki hâlde "tercih bekleniyor" dalları bazı durumlarda hiç sonuç
       üretmiyordu: bölüm değişince kategori boş kalıyor, ekranda "kaynak yok"
       görünüyor ve bir daha denenmiyordu (ölçüldü: S1B1→S1B2'de video yok).
       Artık TEK karar noktası var ve KESİN bir son tarihi var:
         1) son izlenen sağlayıcı ailesi (kaynak sürekliliği),
         2) mevcut kategoride ilk oynatılabilir hat,
         3) diğer kategoride ilk oynatılabilir hat.
       Tercih için kısa bekleme; son tarihte (ILK_KARAR_SON_MS) ne olursa olsun
       karar verilir — sonsuz "Aranıyor..." durumu oluşamaz. */
    const TERCIH_BEKLEME_MS = 900;
    const ILK_KARAR_SON_MS = 2500;
    let ilkKararZamanlayici = null;
    const ilkOynatmaKarariVer = (zorla) => {
      if (closed || hasPlayerStartedPlaying) return true;
      if (tercihliKaynagiBaslat()) return true;
      if (!zorla && isDiscoveryActive && tercihliKaynak && (Date.now() - discoveryStartTime) < TERCIH_BEKLEME_MS) return false;
      return ilkUygunKaynagiBaslat();
    };
    let ilkKararDeneme = 0;
    const ilkKarariPlanla = () => {
      if (ilkKararZamanlayici) clearTimeout(ilkKararZamanlayici);
      const kalan = Math.max(0, ILK_KARAR_SON_MS - (Date.now() - discoveryStartTime));
      ilkKararZamanlayici = setTimeout(() => {
        ilkKararZamanlayici = null;
        if (closed || generation !== discoveryGeneration || hasPlayerStartedPlaying) return;
        if (ilkOynatmaKarariVer(true)) return;
        /* 12 sn doldu ama henüz oynatılabilir hat YOK (tarama sürüyor).
           Kararı bırakmıyoruz: kısa aralıklarla yeniden dene; tarama
           bittiğinde tek deneme kalırsa kesin karar verilir. Aksi hâlde
           "Aranıyor..." ekranda sonsuza kadar kalıyordu (ölçüldü 2026-11-13). */
        ilkKararDeneme += 1;
        const maxKararDeneme = playerVariant === 'short-drama' ? 20 : 16;
        if (ilkKararDeneme <= maxKararDeneme) {
          ilkKararZamanlayici = setTimeout(() => { if (!closed) ilkKarariPlanla(); }, 2500);
        }
      }, kalan);
    };
    ilkKarariPlanla();
    isSearching = true;
    isDiscoveryActive = true;
    hasPlayerStartedPlaying = false;
    hasShownDubbedAlert = false;
    failoverCountInSession = 0;
    categorizedServers = { dubbed: [], subtitled: [] };
    activeServers = [];
    // Kalite tercihi modal açılışında remembered değerden başlar (canlı).
    try { kaliteFiltreDegeri = normalizeKaliteTercihi(getUserSettings().preferredResolution); } catch (_) { kaliteFiltreDegeri = 'hepsi'; }

    updateServerPillsEvents();
    updatePlayerContainer();

    // Erken ağ sinyali: normal içerikte ~9 sn, kısa dizilerde (Dora/Rhea/Cerium/Fluorine)
    // +9 sn ek toleransla ~18 sn hiçbir kaynak akmadıysa bilgi satırı göster (bilgi yalnız; taramayı KESMEZ).
    const agNudgeGecikmeMs = playerVariant === 'short-drama' ? 18000 : 9000;
    setTimeout(() => {
      if (closed || generation !== discoveryGeneration || !isDiscoveryActive) return;
      const toplam = (categorizedServers.dubbed || []).length + (categorizedServers.subtitled || []).length;
      if (toplam > 0 || agNudgesiGosterildi) return;
      agNudgesiGosterildi = true;
      const el = document.getElementById('source-empty-guide');
      if (el && el.classList.contains('hidden')) {
        el.innerHTML = '<div style="font-size:.85rem;opacity:.9;">Kaynaklar şu an yanıt vermiyor — ağ/bölge engeli olabilir. Tarama sürüyor; bulununca listeler otomatik dolacak.</div>';
        el.classList.remove('hidden');
      }
    }, agNudgeGecikmeMs);

    // Fast 1.8s fallback: if user's category has 0 streams but alternative has ready streams, start immediately
    /* 1.8 sn'lik erken deneme: karar noktası tek yerde (ilkOynatmaKarariVer).
       Tercih bekleniyorsa erken karar VERİLMEZ; son tarih zamanlayıcısı ve
       onUpdate kararı garanti eder. */
    const preheatNextEpisode = () => {
      if (!isSeries || !tmdbId || isOfflinePlayback || closed) return;
      const epCnt = getSeasonEpisodeCount(currentSeason);
      let nextS = Number(currentSeason);
      let nextE = Number(currentEpisode) + 1;
      if (epCnt > 0 && currentEpisode >= epCnt) {
        if (currentSeasonsList.some(s => Number(s.season_number) === Number(currentSeason) + 1)) {
          nextS = Number(currentSeason) + 1;
          nextE = 1;
        } else {
          return;
        }
      }
      const snapS = Number(currentSeason);
      const snapE = Number(currentEpisode);
      setTimeout(() => {
        if (closed || Number(currentSeason) !== snapS || Number(currentEpisode) !== snapE) return;
        icerikOnIsit({
          type: 'tv',
          tmdbId: String(tmdbId),
          imdbId: String(currentImdbId || ''),
          title: cleanSeriesName,
          originalTitle: originalTitle || cleanSeriesName,
          year: year || '',
          season: nextS,
          episode: nextE,
        });
      }, 2200);
    };
    preheatNextEpisode();

    const fastPlaybackTimer = setTimeout(() => {
      if (closed || generation !== discoveryGeneration || hasPlayerStartedPlaying) return;
      const toplam = (categorizedServers.dubbed || []).length + (categorizedServers.subtitled || []).length;
      if (toplam > 0) ilkOynatmaKarariVer(true);
    }, 950);

    // Eklenti satırları — sağlayıcı havuzuna KARIŞMAZ; dropdown'da kendi
    // bölümünde, eklenti adıyla listelenir. Tarama provider taramasına
    // paralel koşar; geldikçe bölüm yenilenir.
    // ORTAK ÖNBELLEK TOHUMU (kullanıcı 2026-10-29): detay sayfasının aynı
    // bölüm için buldukları ANINDA gösterilir (tarama yine paralel koşar,
    // gelen birleşir; önbellekten gelenler yeniden eklenmez). Tohumla
    // otomatik OYNATMA başlatılmaz — tohumdaki HLS imzaları bayat olabilir;
    // ilk canlı onUpdate normal akışı tetikler.
    let csTohumSatirlari = [];
    try {
      const obGirisler = onbellekten(anahtarOlustur({ tur: type, tmdbId, baslik: cleanSeriesName, sezon: currentSeason, bolum: currentEpisode }))?.girisler || [];
      const dd = [], st = [];
      for (const g of obGirisler) {
        if (!g || !g.ham) continue;
        if (g.tip === 'eklenti') { csTohumSatirlari.push(g.ham); continue; }
        (g.kategori === 'subtitled' ? st : dd).push(g.ham);
      }
      if (dd.length || st.length) {
        categorizedServers = {
          dubbed: rankSourcesForDevice(dd, { contentKey: getSourceContentKey(), category: 'dubbed' }),
          subtitled: rankSourcesForDevice(st, { contentKey: getSourceContentKey(), category: 'subtitled' })
        };
        activeServers = birlestirilmisKaynaklar();
        updateCategoryCounts();
        updateServerPillsEvents();
        updateActiveSourceLabel();
        renderSourcesPopoverList();
        ilkOynatmaKarariVer(false);
      }
    } catch (hata) { console.warn('[tohum] önbellek tohumlaması başarısız:', hata?.message || hata); /* tarama zaten kendi yolunda */ }
    addonTara(csTohumSatirlari);

    getStreamingServersProgressive({
      type,
      tmdbId,
      // IMDb numarasi kayitlari TMDB kota dugumunden kurtarir: cekirdekler
      // kendi goumlu (kota yemis) TMDB anahtarlariyla kimlik cozmek zorunda
      // kalmiyor. Bkz. vekil.js -> kaynakCoz KIMLIK blogu.
      imdbId: currentImdbId || '',
      title: cleanSeriesName,
      seriesTitle: cleanSeriesName,
      originalTitle,
      year: year || '',
      season: currentSeason,
      episode: currentEpisode,
      signal: discoveryAbortController?.signal || null,
      onUpdate: ({ dubbed = [], subtitled = [], isComplete = false, newStream = null, isDubbedStream = false, fromCache = false, cachedAt = 0 }) => {
        if (closed || generation !== discoveryGeneration) return;
        const prevRoomDub = (categorizedServers?.dubbed || []).filter(s => s && s._fromRoom && !s.failed);
        const prevRoomSub = (categorizedServers?.subtitled || []).filter(s => s && s._fromRoom && !s.failed);
        categorizedServers = {
          dubbed: [...prevRoomDub, ...rankSourcesForDevice(dubbed, { contentKey: getSourceContentKey(), category: 'dubbed' })],
          subtitled: [...prevRoomSub, ...rankSourcesForDevice(subtitled, { contentKey: getSourceContentKey(), category: 'subtitled' })]
        };
        isDiscoveryActive = !isComplete;
        const currentPlayingSrv = activeServers[currentServerIndex];
        activeServers = birlestirilmisKaynaklar();
        torrentIndexeYapis(activeServers);
        if (currentPlayingSrv && hasPlayerStartedPlaying) {
          const reIndex = activeServers.findIndex(s => (s.id && s.id === currentPlayingSrv.id) || (s.url && s.url === currentPlayingSrv.url));
          if (reIndex !== -1) {
            currentServerIndex = reIndex;
          }
        }
        updateCategoryCounts();
        refreshOfflineDownloadButton();
        if (roomSync?.roomCode) {
          reportRoomSourcesCatalog();
        }

        // Bayat onbellek (5dk+): listeyi goster ama oynatmayi baslatma.
        // Sureli HLS baglantilari son kullanmali olur; eski URL ile
        // baslamak "bir hata veriyor bir vermiyor" davranisi yapar.
        // Taze tarama sonucu gelince normal akis otomatik baslatir.
        const staleCache = fromCache && cachedAt && (Date.now() - cachedAt > 5 * 60 * 1000);
        if (staleCache && !hasPlayerStartedPlaying) {
          updateServerPillsEvents();
          updateActiveSourceLabel();
          renderSourcesPopoverList();
          return;
        }

        // Katılımcı, moderatörün hattı kendi taramasında görünene kadar
        // yerel öncelik sırasından başka bir sunucuyu başlatmaz. Eşleşen
        // sağlayıcı görünür görünmez aynı kategori ve kaynak seçilir.
        if (requiredRoomSource) {
          const sourceChanged = applyRequiredRoomSource();
          if (sourceChanged) return;
          if (!hasRequiredRoomSource()) {
            if (isComplete) {
              isSearching = false;
              updateServerPillsEvents();
              updateActiveSourceLabel();
              showInPlayerError(`${requiredRoomSource.name || 'Moderatörün seçtiği kaynak'} bu cihazda bulunamadı`);
            }
            return;
          }
        }

        // One-time non-intrusive alert if user is watching subtitled and a dubbed stream is discovered
        if (currentCategory === 'subtitled' && isDubbedStream && newStream && !hasShownDubbedAlert && hasPlayerStartedPlaying) {
          hasShownDubbedAlert = true;
          showDubbedFoundBanner(newStream);
        }

        // İLK OYNATMA KARARI: tek nokta, kesin son tarih.
        if (!hasPlayerStartedPlaying) {
          if (roomSync?.roomCode && roomCtrl.isHandshakeWaiting?.()) {
            if (isComplete) isSearching = false;
            updateCategoryCounts();
            updateServerPillsEvents();
            updateActiveSourceLabel();
            renderSourcesPopoverList();
            return;
          }
          if (ilkOynatmaKarariVer(false)) { clearTimeout(fastPlaybackTimer); return; }
          // Henüz karar verilmedi (tercih bekleniyor): sayaç/etiketleri tazele.
          if (isComplete) isSearching = false;
          updateCategoryCounts();
          updateServerPillsEvents();
          updateActiveSourceLabel();
          renderSourcesPopoverList();
          if (isComplete) updatePlayerContainer();
          return;
        }

        // Bekleme durumunda kaynak geldiyse: karar noktasına devret.
        if (!hasPlayerStartedPlaying && activeServers.some(s => s.autoPlayable !== false)) {
          if (!ilkOynatmaKarariVer(isComplete === true)) return;
          if (hasPlayerStartedPlaying) return;
          hasPlayerStartedPlaying = true;
          isSearching = false;
          currentServerIndex = getRoomPreferredServerIndex(activeServers);
          updateServerPillsEvents();
          updateActiveSourceLabel();
          renderSourcesPopoverList();
          updatePlayerContainer();
          return;
        }
        // Tarama bitti ve hâlâ oynatma başlamadıysa liste/boş rehber çizilir.
        if (!hasPlayerStartedPlaying && isComplete) {
          isSearching = false;
          updateCategoryCounts();
          updateServerPillsEvents();
          updateActiveSourceLabel();
          renderSourcesPopoverList();
          updatePlayerContainer();
          return;
        }

        // If error view or loader is visible and non-failed streams are now available:
        // IFRAME ISTISNASI: cozumu oturum tasiyan sayfa-embed oynatilirken
        // otomatik kaynak degisimi YOK ("onaylandi -> basa sar" dongusu).
        // Iframe ancak basarisiz isaretlendiyse veya kullanici degistirirse yenilenir.
        const isErrorOrWaiting = Boolean(document.querySelector('.player-error-view') || document.querySelector('.player-loading-overlay'));
        if (isErrorOrWaiting && activeServers.length > 0) {
          const currentIsEmbed = Boolean(currentPlayingSrv && (currentPlayingSrv.isIframe || currentPlayingSrv.isPageEmbed || (!currentPlayingSrv.isDirectVideo && !currentPlayingSrv.isHls)));
          const currentFailed = Boolean(activeServers[currentServerIndex]?.failed);
          if (currentIsEmbed && !currentFailed) {
            if (!sourceRefreshFrame) {
              sourceRefreshFrame = requestAnimationFrame(() => {
                sourceRefreshFrame = 0;
                if (closed || generation !== discoveryGeneration) return;
                updateActiveSourceLabel();
                renderSourcesPopoverList();
                syncSubtitlesToActivePlayer();
              });
            }
            return;
          }
          const freshIdx = activeServers.findIndex(s => !s.failed);
          if (freshIdx !== -1 && (freshIdx !== currentServerIndex || activeServers[currentServerIndex]?.failed)) {
            console.log('[PlayerModal] Resuming playback from newly arrived server:', activeServers[freshIdx].name);
            currentServerIndex = freshIdx;
            failoverCountInSession = 0;
            updateServerPillsEvents();
            updateActiveSourceLabel();
            renderSourcesPopoverList();
            updatePlayerContainer();
            return;
          }
        }

        if (!sourceRefreshFrame) {
          sourceRefreshFrame = requestAnimationFrame(() => {
            sourceRefreshFrame = 0;
            if (closed || generation !== discoveryGeneration) return;
            updateActiveSourceLabel();
            renderSourcesPopoverList();
            syncSubtitlesToActivePlayer();
          });
        }
      }
    });
  }

  // Native offline entries bypass discovery and play the device cache directly.
  if (offlinePlaybackUrl) {
    const offlineLabel = directMediaLabel || 'Cihaza indirilen';
    const offlineServer = { source: 'OFFLINE', name: offlineLabel, displayName: offlineLabel, streamUrl: offlinePlaybackUrl, isDirectVideo: offlineMediaKind !== 'hls', isHls: offlineMediaKind === 'hls' };
    categorizedServers = { dubbed: [offlineServer], subtitled: [] };
    activeServers = categorizedServers.dubbed;
    currentServerIndex = 0;
    isSearching = false;
    hasPlayerStartedPlaying = true;
    updateServerPillsEvents();
    updatePlayerContainer();
  } else if (Array.isArray(hazirKaynaklar) && hazirKaynaklar.length) {
    // Detay sayfasından gelen hazır havuz: TARAMA YOK. Kaynaklar kategorilere
    // ayrılır, seçilen satır aktif olur; seçim magnet ise yerel torrent motoru
    // devreye girer (oynatıcı içi eklenti satırıyla aynı yol).
    const havuz = hazirKaynaklar.filter(Boolean);
    // Satırın kendi kategorisi varsa o; yoksa ses işaretlerinden türetilir.
    const kategori = (s) => (s.category === 'dubbed' || s.category === 'subtitled')
      ? s.category
      : ((s.trSes || s.isDual) ? 'dubbed' : 'subtitled');
    categorizedServers = {
      dubbed: havuz.filter(s => kategori(s) === 'dubbed'),
      subtitled: havuz.filter(s => kategori(s) === 'subtitled')
    };
    if (secilenKaynak) {
      const secilenKategori = kategori(secilenKaynak);
      if ((categorizedServers[secilenKategori] || []).some(s => s === secilenKaynak)) currentCategory = secilenKategori;
    }
    activeServers = birlestirilmisKaynaklar();
    const secilenIndex = secilenKaynak
      ? activeServers.findIndex(s => s === secilenKaynak
        || (s.id && secilenKaynak.id && s.id === secilenKaynak.id)
        || (s.streamUrl && secilenKaynak.streamUrl && s.streamUrl === secilenKaynak.streamUrl))
      : -1;
    currentServerIndex = secilenIndex >= 0 ? secilenIndex : 0;
    // Seçilen hat bundan sonraki bölüm geçişleri için tercih edilen kaynaktır.
    const secilenTercih = kaynakTercihTarifi(activeServers[currentServerIndex], currentCategory);
    if (secilenTercih) tercihliKaynak = secilenTercih;
    isSearching = false;
    isDiscoveryActive = false;
    hasPlayerStartedPlaying = true;
    kaliteFiltreDegeri = 'hepsi';
    updateCategoryCounts();
    updateServerPillsEvents();
    updateActiveSourceLabel();
    renderSourcesPopoverList();
    refreshOfflineDownloadButton();
    if (String(activeServers[currentServerIndex]?.streamUrl || '').startsWith('magnet:')) {
      pulsarMagnetAc(activeServers[currentServerIndex].streamUrl);
    } else {
      updatePlayerContainer();
    }
  } else {
    startServerDiscovery();
  }
  // Logo-dolma splash (cp-vsplash) her platformda tarama süresince gösterilir;
  // eski posterli tarama kartı artık üstüne binmez.
  if (isSeries && !isOfflinePlayback) renderDrawerContent();

  // Initial load recap kartı (ilk açılışta)
  if (isSeries && tmdbId && !isOfflinePlayback) {
    gosterRecapKarti(currentSeason, currentEpisode);
  }

  startWatchProgressLoop();

  // Recap kartı gösterimi `infoRenderer.gosterRecapKarti` tarafından sağlanır.

  // In-Place Episode Switching
  async function switchEpisodeInPlayer(newSeason, newEpisode) {
    if (isOfflinePlayback) return;
    if (isSwitchingEpisode) return;
    if (roomSync && !roomCtrl.getApplyingRoomSync() && !requireRoomModerator()) return;
    isSwitchingEpisode = true;

    try {
      /* Kısa dizi (mini dizi) geçişi: bölüm listesi açılışta elde tutulur
         (shortDramaEpisodes) ve geçiş yalnız bu listeyle anlamlıdır. Oynatıcıyı
         keşif akışına düşürmek yerine aynı sağlayıcı tercihiyle yeniden aç —
         kullanıcı 2026-11-13: "bölüm seçince kaynak seç moduna düşüyor". */
      if (playerVariant === 'short-drama') {
        const siradaki = shortDramaEpisodes.find(
          ep => Number(ep.season) === Number(newSeason) && Number(ep.episode) === Number(newEpisode)
        );
        const tercih = kaynakTercihTarifi(activeServers[currentServerIndex], currentCategory) || tercihliKaynak;
        await openPlayerModal({
          type: 'tv',
          tmdbId,
          title: `${cleanSeriesName} - B${newEpisode}`,
          seriesTitle: cleanSeriesName,
          season: newSeason,
          episode: newEpisode,
          posterPath,
          backdropPath,
          playerVariant,
          seriesOverview,
          episodeArtworkPath: siradaki?.thumb || posterPath,
          shortDramaEpisodes,
          maxEpisodes,
          seasonsList: [{ season_number: newSeason, episode_count: maxEpisodes }],
          preferredSource: tercih
        });
        return;
      }
      // Son oynatılan sağlayıcıyı geçişe taşı: yeni bölüm keşfi önce AYNI
      // aileyi arar (kaynak seç ekranına düşmeden otomatik oynatma).
      const oncekiKaynak = kaynakTercihTarifi(activeServers[currentServerIndex], currentCategory);
      if (oncekiKaynak) tercihliKaynak = oncekiKaynak;
      disposePlayback();
      const prevSeason = currentSeason;
      const prevEpisode = currentEpisode;
      currentSeason = newSeason;
      currentEpisode = newEpisode;
      drawerSeason = newSeason;
      renderRoomPlayerHud();
      if (roomSync?.roomCode) {
        window.dispatchEvent(new CustomEvent('cinepulse:player-sync', {
          detail: {
            roomCode: roomSync.roomCode,
            mediaId: roomSync.mediaId,
            type: roomSync.type,
            season: currentSeason,
            episode: currentEpisode,
            action: 'episode',
            source: getRoomSourceDescriptor(),
            audioTrack: modalContainer.querySelector('#hls-video-player')?._currentAudioTrack || null,
            time: 0,
            playing: true,
            issuedAt: Date.now()
          }
        }));
      }

      const titleEl = document.getElementById('player-modal-title');
      if (titleEl) titleEl.textContent = getDisplayTitle();
      try { document.title = `${cleanSeriesName} • S${currentSeason} B${currentEpisode}`; } catch (_) {}
      const epLabelEl = document.getElementById('player-ep-nav-label');
      if (epLabelEl) epLabelEl.textContent = `S${currentSeason} · B${currentEpisode}`;
      modalContainer.querySelectorAll('[data-ep-badge], .player-ep-badge, .cp-player-ep-label').forEach((el) => {
        el.textContent = `S${currentSeason} · B${currentEpisode}`;
      });
      try { refreshHeaderEpNav(); } catch (_) { }

      const resumeBadge = document.getElementById('player-resume-time-badge');
      if (resumeBadge) resumeBadge.remove();

      const wrapper = document.getElementById('player-iframe-wrapper');
      if (wrapper) {
        wrapper.innerHTML = renderVizyonaSplashHTML(null);
        mountVizyonaSplash(null, playbackGeneration);
      }

      const newRecord = getMediaProgress(tmdbId, currentSeason, currentEpisode);
      initialTime = newRecord ? newRecord.currentTime : 0;
      isWatched = isMediaWatched(tmdbId, currentSeason, currentEpisode);
      simulatedCurrentTime = initialTime;
      lastProgressSaveTimestamp = 0;
      // Kaynak taramasını HEMEN başlat; recap kartı taramayı bekletmesin.
      startServerDiscovery({ isEpisodeSwitch: true });

      // Player içinden bölüm değiştirildiğinde yeni bölümü hemen "İzlemeye Devam Et"
      // listesine yaz; kaynak geç açılsa veya kullanıcı hemen çıksa bile bölüm düşsün.
      if (!isOfflinePlayback && tmdbId) {
        const kaynakTarifi = kaynakTercihTarifi(activeServers[currentServerIndex]) || tercihliKaynak || null;
        saveWatchProgress({
          id: tmdbId,
          title: cleanSeriesName,
          posterPath,
          backdropPath,
          type: effectiveIsAnime ? 'anime' : 'tv',
          isAnime: effectiveIsAnime,
          isSeries: true,
          season: currentSeason,
          episode: currentEpisode,
          currentTime: Math.max(0, Math.round(Number(initialTime) || 0)),
          duration: estimatedDuration,
          completed: Boolean(isWatched),
          explicitEpisode: true,
          ...(kaynakTarifi ? { preferredSource: kaynakTarifi } : {})
        });
        try {
          window.dispatchEvent(new CustomEvent('cinepulse_data_changed', {
            detail: { action: 'episode_switch', id: tmdbId, season: currentSeason, episode: currentEpisode }
          }));
          window.dispatchEvent(new CustomEvent('sineflix_data_changed', {
            detail: { action: 'episode_switch', id: tmdbId, season: currentSeason, episode: currentEpisode }
          }));
        } catch (_) {}
      }

      // Recap kartı: önceki bölüm özeti (tarama arka planda sürerken)
      if (isSeries && tmdbId && !isOfflinePlayback) {
        gosterRecapKarti(currentSeason, currentEpisode).catch(() => { });
      }

      updateWatchedUI(isWatched);
      updateNavButtons();
      if (isSeries) {
        // Keep all episode metadata in sync with the newly selected stream.
        updateHeroMetaUI();
        renderDrawerContent();
        updateEpisodeOverview(newSeason, newEpisode);
        renderQuickEpisodesRail();
        renderYtSidebar();
      }

      startWatchProgressLoop();
      renderPlayerIcons(modalContainer);
    } catch (err) {
      console.error('[PlayerModal] switchEpisodeInPlayer error:', err);
      showToast('Bölüm değiştirilirken bir sorun oluştu.', 'error');
    } finally {
      isSwitchingEpisode = false;
    }
  }

  // Dubbed / Subtitled Segmented Toggle Click Handlers
  const tabDubbed = document.getElementById('tab-dubbed');
  const tabSubtitled = document.getElementById('tab-subtitled');

  if (tabDubbed) {
    tabDubbed.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dilDegistir('dubbed');
    });
  }

  if (tabSubtitled) {
    tabSubtitled.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      dilDegistir('subtitled');
    });
  }

  // Dizisol Cinema Action Buttons Event Listeners (tek kaynak sistemi: popover yok)

  // Player Download Button Listener (Open Download Hub)
  const btnPlayerDownload = modalContainer.querySelector('#btn-player-download');
  if (btnPlayerDownload) {
    btnPlayerDownload.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      downloadCurrentMediaDirectly();
    });
  }

  /* Madde 2 (kullanıcı 2026-10-28): hazır havuz modunda megamenu yerine çizilen
     "Kaynakları göster" — oynatıcıyı kapatır, router hash ile detaya döner ve
     KAYNAKLAR sekmesini etkinleştirir (DetailView'a dokunmadan: sekmeye tıklanır,
     jenerik data-tab mekanizması + IntersectionObserver taramayı kendisi başlatır). */
  const btnKaynaklariGoster = modalContainer.querySelector('#btn-kaynaklari-goster');
  if (btnKaynaklariGoster) {
    btnKaynaklariGoster.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeModal({ yonlendirme: false });
      window.location.hash = `#detail?type=${isSeries ? (isAnime ? 'anime' : 'tv') : 'movie'}&id=${tmdbId}`;
      // Detay mount edildikten sonra KAYNAKLAR sekmesine geç (~3 sn yoklama).
      // DİKKAT: closeModal modalScope'u senkron dispose etti → scope'lu
      // setInterval artık null döner ve hiç tetiklenmez. Yoklama modaldan
      // SONRA yaşamak zorunda: bilinçli ham globalThis + 20 tik üst sınırı.
      let deneme = 0;
      const sekmeAra = globalThis.setInterval(() => {
        if (++deneme > 20) { globalThis.clearInterval(sekmeAra); return; }
        const sekme = document.querySelector('.cps-sekme[data-tab="sources"]');
        if (sekme) { globalThis.clearInterval(sekmeAra); sekme.click(); }
      }, 150);
    });
  }

  /* Madde 3c (kullanıcı 2026-10-28): native sheet'in 'İndir' segmenti
     (NativePlayerView.sheetIndir) window'a 'cp-indir-istek' dispatch eder.
     TEK GİRİŞ: startOfflineDownload — SeasonSelector'daki örnek çağrının
     aynısı, o anki medya verisiyle. Dinleyici playbackScope'a kayıtlıdır:
     disposePlayback'de MUTLAKA kaldırılır (updatePlayerContainer her oynatma
     başlangıcında disposePlayback + yeniden bağlama yapar — sızıntı yok). */
  let cpIndirIstekDinleyici = null;
  const cpIndirIstekIsle = async () => {
    if (closed) return;
    if (offlineDownload.isDownloading()) { showToast('Bir indirme zaten devam ediyor.', 'info'); return; }
    const srv = activeServers[currentServerIndex];
    const aktifUrl = String(srv?.streamUrl || '');
    const hedef = (!aktifUrl.startsWith('magnet:') && aktifUrl)
      ? { streamUrl: aktifUrl }
      : offlineDownload.findDownloadableStream();
    if (!hedef?.streamUrl || String(hedef.streamUrl).startsWith('magnet:')) {
      showToast('Bu yayın için indirilebilir hat bulunamadı.', 'warning');
      return;
    }
    const season = isSeries ? currentSeason : null;
    const episode = isSeries ? currentEpisode : null;
    showToast('İndirme kuyruğa alındı — kaynak aranıyor…', 'info');
    let sonToastAni = 0;
    try {
      await startOfflineDownload({
        tmdbId,
        type: isSeries ? 'tv' : 'movie',
        title: isSeries ? `${cleanSeriesName} · ${season}. Sezon ${episode}. Bölüm` : cleanSeriesName,
        seriesTitle: isSeries ? cleanSeriesName : '',
        poster: posterPath,
        backdrop: backdropPath,
        season,
        episode,
        streamUrl: hedef.streamUrl
      }, (ilerleme) => {
        // Progress toast'u boğmasın: en sık 2.5 sn'de bir.
        const simdi = Date.now();
        if (simdi - sonToastAni < 2500) return;
        sonToastAni = simdi;
        const yuzde = Math.floor(Number(ilerleme?.percent) || 0);
        const toplam = Number(ilerleme?.total) || 0;
        showToast(toplam > 0
          ? `⬇️ İndiriliyor · %${yuzde} · ${formatBytes(ilerleme.loaded)} / ${formatBytes(toplam)}`
          : `⬇️ İndiriliyor · ${formatBytes(ilerleme?.loaded || 0)} alındı`, 'info', 2400);
      }, null);
      showToast('İndirildi — İndirilenler\'den internetsiz izleyebilirsin.', 'success');
    } catch (err) {
      showToast(err?.message ? `İndirme başarısız: ${err.message}` : 'İndirme başarısız.', 'error');
    }
  };
  const cpIndirIstekDinleAta = () => {
    if (cpIndirIstekDinleyici || closed) return;
    cpIndirIstekDinleyici = cpIndirIstekIsle;
    window.addEventListener('cp-indir-istek', cpIndirIstekDinleyici);
    /* Native kapanış (geri tuşu / chrome ✕ / hata yolu): NativePlayerView.release()
       'cp-native-kapat' dispatch eder — JS modalı siyah sahne üstünde açık
       kalmasın, doğrudan detaya dön (kullanıcı 2026-10-28). closeModal aynı
       kapsamda sonra tanımlanıyor; olay yalnız açık oynatmada ateşlendiği için
       TDZ riski yok. */
    const cpNativeKapatDinleyici = () => {
      // Geçiş/yeniden-açılış sırasında native release'in geç gelen olayı
      // YENİ modalı kapatmasın (yenidenAcilis penceresi — bkz. satır 114).
      if (Date.now() < nativeKapatYoksayTa) return;
      /* Kısa dizide native'den çıkış: kullanıcı OYNATICIDAN ÇIKAR ve
         BÖLÜMLÜ DETAY SAYFASINA (#dramas?slug=...) döner — bölüm geçişi ve
         dizi özeti orada (kullanıcı 2026-10-31: "çıkınca kısa dizilerde o
         UI'a atsın; bölümler arası geçiş olan detay sayfası olsun").
         Modal KAPATILIR: cp-android-exoplayer kalıcı olduğu için modal
         açık kalırsa wrapper siyah kutu olarak ekranda kalır (ölçüldü
         2026-10-31: "simsiyah ekrana atıyor"). Modal kapanıp hash
         değiştirilince DramaView perde/bölüm ekranı çizilir. */
      if (playerVariant === 'short-drama') {
        try { closeModal({ yonlendirme: false }); } catch (_) { }
        const kdSlug = String(tmdbId || '').replace(/^dml_/, 'dml_');
        if (kdSlug) window.location.hash = `#dramas?slug=${encodeURIComponent(kdSlug)}`;
        return;
      }
      try { closeModal({ yonlendirme: false }); } catch (_) { }
      // Yönlendirme closed beklemeksizin yapılır: JS bekçisi modalı olaydan
      // önce kapatmış olabilir; hash ataması idempotent'tir.
      try {
        window.location.hash = `#detail?type=${isSeries ? (isAnime ? 'anime' : 'tv') : 'movie'}&id=${tmdbId}`;
        // cp-native-kapat closeModal'i çağırdığı için modalScope zaten disposed;
        // scope'lu setInterval dönerdi null — ham globalThis gerekir (madde 7).
        let deneme = 0;
        const sekmeAra = globalThis.setInterval(() => {
          if (++deneme > 20) { globalThis.clearInterval(sekmeAra); return; }
          const sekme = document.querySelector('.cps-sekme[data-tab="sources"]');
          if (sekme) { globalThis.clearInterval(sekmeAra); sekme.click(); }
        }, 150);
      } catch (_) { }
    };
    const cpNativeKategoriDinleyici = (ev) => {
      if (closed) return;
      const kat = ev?.detail === 'subtitled' ? 'subtitled' : 'dubbed';
      switchSourceCategory(kat);
    };
    const cpNativeKaynakSecDinleyici = (ev) => {
      if (closed) return;
      if (!requireRoomModerator()) return;
      let det = ev?.detail;
      if (typeof det === 'string') {
        try { det = JSON.parse(det); } catch (_) { det = {}; }
      }
      if (!det || typeof det !== 'object') return;
      const kat = det.kategori === 'subtitled' ? 'subtitled' : (det.kategori === 'dubbed' ? 'dubbed' : currentCategory);
      const rawIdx = Number(det.index);
      const hedefListe = categorizedServers?.[kat] || [];
      const secilenSrv = Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < hedefListe.length
        ? hedefListe[rawIdx]
        : (Number.isInteger(rawIdx) && rawIdx >= 0 && rawIdx < activeServers.length ? activeServers[rawIdx] : null);
      if (!secilenSrv) return;
      if (roomSync && !isRoomControllableServer(secilenSrv)) {
        showToast('Birlikte izleme için senkronlanabilir doğrudan bir yayın hattı seçin.', 'info');
        return;
      }
      try {
        const konak = nativeOynatma.aktif ? oynatmaKonum() : Number(videoElemani()?.currentTime);
        if (Number.isFinite(konak) && konak > 5) {
          initialTime = konak;
          simulatedCurrentTime = konak;
        }
      } catch (_) { }
      if (currentCategory !== kat) {
        currentCategory = kat;
        try { localStorage.setItem('cp_preferred_category', kat); } catch (_) { }
        document.getElementById('tab-dubbed')?.classList.toggle('active', kat === 'dubbed');
        document.getElementById('tab-subtitled')?.classList.toggle('active', kat === 'subtitled');
      }
      activeServers = birlestirilmisKaynaklar();
      const yeniIdx = activeServers.indexOf(secilenSrv);
      currentServerIndex = yeniIdx >= 0 ? yeniIdx : 0;
      failoverCountInSession = 0;
      hasPlayerStartedPlaying = true;
      updateActiveSourceLabel();
      updatePlayerContainer();
    };
    const cpNativeBolumDinleyici = (ev) => {
      if (closed || !isSeries || isOfflinePlayback) return;
      const yon = Number(ev?.detail);
      if (yon < 0) {
        const btn = document.getElementById('btn-ep-prev') || document.getElementById('btn-header-prev-ep');
        if (btn && !btn.disabled) { btn.click(); return; }
        if (currentEpisode > 1) switchEpisodeInPlayer(currentSeason, currentEpisode - 1);
        else if (currentSeason > 1) switchEpisodeInPlayer(currentSeason - 1, getSeasonEpisodeCount(currentSeason - 1) || 1);
      } else if (yon > 0) {
        const btn = document.getElementById('btn-ep-next') || document.getElementById('btn-header-next-ep');
        if (btn && !btn.disabled) { btn.click(); return; }
        const bolumSayisi = getSeasonEpisodeCount(currentSeason);
        if (bolumSayisi > 0 && currentEpisode >= bolumSayisi) {
          if (currentSeasonsList.some(x => Number(x.season_number) === currentSeason + 1)) {
            switchEpisodeInPlayer(currentSeason + 1, 1);
          }
        } else {
          switchEpisodeInPlayer(currentSeason, currentEpisode + 1);
        }
      }
    };
    const cpNativeBolumSecDinleyici = (ev) => {
      if (closed || !isSeries || isOfflinePlayback) return;
      const s = Number(ev?.detail?.sezon);
      const b = Number(ev?.detail?.bolum);
      if (s > 0 && b > 0 && (s !== Number(currentSeason) || b !== Number(currentEpisode))) {
        switchEpisodeInPlayer(s, b);
      }
    };
    const cpNativeBolumIzlendiDinleyici = (ev) => {
      if (closed || !isSeries || !tmdbId) return;
      const s = Math.max(1, Number(ev?.detail?.sezon) || Number(currentSeason) || 1);
      const b = Math.max(1, Number(ev?.detail?.bolum) || Number(currentEpisode) || 1);
      const effectiveIsAnime = Boolean(isAnime || type === 'anime' || isRegisteredAnimeId(tmdbId));
      const res = toggleEpisodeWatched(tmdbId, s, b, {
        title: cleanSeriesName,
        posterPath,
        backdropPath,
        type: effectiveIsAnime ? 'anime' : 'tv',
        isAnime: effectiveIsAnime,
        duration: estimatedDuration
      });
      if (s === Number(currentSeason) && b === Number(currentEpisode)) {
        isWatched = Boolean(res?.completed);
        updateWatchedUI(isWatched);
      }
      renderDrawerContent();
      syncNativeKaynakDurumu();
      showToast(res?.completed ? `S${s} B${b} izlendi olarak işaretlendi.` : `S${s} B${b} izlendi işareti kaldırıldı.`, 'success');
    };
    const cpNativeSezonIzlendiDinleyici = (ev) => {
      if (closed || !isSeries || !tmdbId) return;
      const s = Math.max(1, Number(ev?.detail?.sezon) || Number(currentSeason) || 1);
      const maxB = Math.max(1, Number(ev?.detail?.bolumSayisi) || getSeasonEpisodeCount(s) || 12);
      const completed = !isSeasonFullyWatched(tmdbId, s, maxB);
      const effectiveIsAnime = Boolean(isAnime || type === 'anime' || isRegisteredAnimeId(tmdbId));
      markSeasonEpisodesWatched(tmdbId, s, maxB, completed, {
        title: cleanSeriesName,
        posterPath,
        backdropPath,
        type: effectiveIsAnime ? 'anime' : 'tv',
        isAnime: effectiveIsAnime,
        duration: estimatedDuration
      });
      if (s === Number(currentSeason)) {
        isWatched = completed;
        updateWatchedUI(isWatched);
      }
      renderDrawerContent();
      syncNativeKaynakDurumu();
      showToast(completed ? `${s}. sezon izlendi olarak işaretlendi.` : `${s}. sezon izlendi işareti kaldırıldı.`, 'success');
    };
    const cpNativeSezonDetayDinleyici = (ev) => {
      if (closed || !isSeries || !tmdbId || isOfflinePlayback) return;
      const s = Math.max(1, Number(ev?.detail?.sezon) || 1);
      if (drawerEpisodesCache.has(s) || nativeSeasonFetchInFlight.has(s)) return;
      nativeSeasonFetchInFlight.add(s);
      fetchSeasonEpisodes(s).then(() => {
        if (!closed) syncNativeKaynakDurumu();
      }).catch(() => {});
    };
    const cpNativeSonrakiKaynakDinleyici = () => {
      if (closed || isOfflinePlayback) return;
      if (roomSync && !isRoomModerator()) return;
      skipCurrentSource('atlandı');
    };
    window.addEventListener('cp-native-kapat', cpNativeKapatDinleyici);
    window.addEventListener('cp-native-kategori', cpNativeKategoriDinleyici);
    window.addEventListener('cp-native-kaynak-sec', cpNativeKaynakSecDinleyici);
    window.addEventListener('cp-native-bolum', cpNativeBolumDinleyici);
    window.addEventListener('cp-native-bolum-sec', cpNativeBolumSecDinleyici);
    window.addEventListener('cp-native-bolum-izlendi', cpNativeBolumIzlendiDinleyici);
    window.addEventListener('cp-native-sezon-izlendi', cpNativeSezonIzlendiDinleyici);
    window.addEventListener('cp-native-sezon-detay-iste', cpNativeSezonDetayDinleyici);
    window.addEventListener('cp-native-sonraki-kaynak', cpNativeSonrakiKaynakDinleyici);
    try { playbackScope?.add?.(() => window.removeEventListener('cp-native-kapat', cpNativeKapatDinleyici)); } catch (_) { }
    try { playbackScope?.add?.(() => window.removeEventListener('cp-native-kategori', cpNativeKategoriDinleyici)); } catch (_) { }
    try { playbackScope?.add?.(() => window.removeEventListener('cp-native-kaynak-sec', cpNativeKaynakSecDinleyici)); } catch (_) { }
    try { playbackScope?.add?.(() => window.removeEventListener('cp-native-bolum', cpNativeBolumDinleyici)); } catch (_) { }
    try { playbackScope?.add?.(() => window.removeEventListener('cp-native-bolum-sec', cpNativeBolumSecDinleyici)); } catch (_) { }
    try { playbackScope?.add?.(() => window.removeEventListener('cp-native-bolum-izlendi', cpNativeBolumIzlendiDinleyici)); } catch (_) { }
    try { playbackScope?.add?.(() => window.removeEventListener('cp-native-sezon-izlendi', cpNativeSezonIzlendiDinleyici)); } catch (_) { }
    try { playbackScope?.add?.(() => window.removeEventListener('cp-native-sezon-detay-iste', cpNativeSezonDetayDinleyici)); } catch (_) { }
    try { playbackScope?.add?.(() => window.removeEventListener('cp-native-sonraki-kaynak', cpNativeSonrakiKaynakDinleyici)); } catch (_) { }
    // Temizlik disposePlayback'e devredilir (playbackScope.dispose).
    try {
      playbackScope?.add?.(() => {
        if (cpIndirIstekDinleyici) {
          window.removeEventListener('cp-indir-istek', cpIndirIstekDinleyici);
          cpIndirIstekDinleyici = null;
        }
      });
    } catch (_) { }
  };
  cpIndirIstekDinle = cpIndirIstekDinleAta;
  cpIndirIstekDinleAta();

  const btnCloseDownload = modalContainer.querySelector('#btn-close-download-popover');
  const backdropDownload = modalContainer.querySelector('#download-popover-backdrop');
  if (btnCloseDownload) {
    btnCloseDownload.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      modalContainer.querySelector('#player-download-popover')?.classList.add('hidden');
    });
  }
  if (backdropDownload) {
    backdropDownload.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      modalContainer.querySelector('#player-download-popover')?.classList.add('hidden');
    });
  }

  const btnTheater = document.getElementById('btn-player-theater');
  if (btnTheater) {
    btnTheater.addEventListener('click', () => {
      const box = document.getElementById('cinema-modal-box');
      if (box) {
        box.classList.toggle('theater-mode');
        btnTheater.classList.toggle('active');
        const isTheater = box.classList.contains('theater-mode');
        const span = btnTheater.querySelector('span');
        const icon = btnTheater.querySelector('[data-lucide]');
        if (span) span.textContent = isTheater ? 'Genişletildi' : 'Sinema';
        if (icon) icon.setAttribute('data-lucide', isTheater ? 'minimize-2' : 'tv');
        renderPlayerIcons(modalContainer);

        if (isTheater) {
          const stage = document.querySelector('.player-stage-wrapper');
          if (stage) stage.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }

        showToast(isTheater ? '🎥 Sinema Modu (Genişletilmiş Sahne) Aktif Edildi.' : 'Normal Görünüme Dönüldü.', 'info');
      }
    });
  }

  /* "Otomatik sonraki bölüm" anahtarı — oynatıcıda GÖRÜNÜR (kullanıcı isteği).
     Tercih kaydırıcıyla AYNI anahtarı yazar (autoplayNext), böylece sıradaki
     bölüm politikası ve ayarlar ekranı tek gerçeği paylaşır. */
  const btnAutoNext = document.getElementById('btn-player-auto-next');
  if (btnAutoNext) {
    btnAutoNext.addEventListener('click', () => {
      otoSonrakiAçık = !otoSonrakiAçık;
      saveUserSettings({ autoplayNext: otoSonrakiAçık });
      btnAutoNext.classList.toggle('active', otoSonrakiAçık);
      btnAutoNext.setAttribute('aria-checked', otoSonrakiAçık ? 'true' : 'false');
      btnAutoNext.title = otoSonrakiAçık
        ? 'Otomatik geçiş AÇIK — kapatmak için dokun'
        : 'Otomatik geçiş KAPALI — açmak için dokun';
      const otoSpan = btnAutoNext.querySelector('span');
      if (otoSpan) otoSpan.textContent = otoSonrakiAçık ? 'Otomatik sonraki' : 'Otomatik kapalı';
      const otoIcon = btnAutoNext.querySelector('[data-lucide]');
      if (otoIcon) otoIcon.setAttribute('data-lucide', otoSonrakiAçık ? 'skip-forward' : 'pause-circle');
      renderPlayerIcons(modalContainer);
      showToast(
        otoSonrakiAçık ? 'Bölüm bitince sıradaki otomatik başlayacak.' : 'Otomatik geçiş kapalı — bölümü kendin seçebilirsin.',
        'info'
      );
    });
  }

  // Recommendations / Similar toggle
  const btnRecoToggle = document.getElementById('btn-player-reco-toggle');
  const recoPanel = document.getElementById('player-reco-panel');
  if (btnRecoToggle && recoPanel) {
    btnRecoToggle.addEventListener('click', () => {
      const isOpen = recoPanel.classList.toggle('is-open');
      btnRecoToggle.classList.toggle('is-open', isOpen);
      const spanEl = btnRecoToggle.querySelector('span');
      if (isSeries) {
        if (spanEl) spanEl.textContent = isOpen ? 'Dizi Detayları & Öneriler (Kapat)' : 'Dizi Detayları & Öneriler';
      } else {
        if (spanEl) spanEl.textContent = isOpen ? 'Film Detayları & Öneriler (Kapat)' : 'Film Detayları & Öneriler';
      }
    });
  }

  const overviewEl = document.getElementById('dizisol-overview');
  if (overviewEl) {
    overviewEl.addEventListener('click', () => {
      overviewEl.classList.toggle('expanded');
    });
  }

  const btnReportIssue = document.getElementById('btn-report-issue');
  if (btnReportIssue) {
    btnReportIssue.addEventListener('click', () => {
      const cur = activeServers[currentServerIndex];
      showToast(`✅ Bildirim alındı: ${cur?.name || 'Yayın'} için sistem hata kaydı oluşturuldu. Sıradaki kaynağa geçiliyor...`, 'success');
      triggerAutoFailover('Kullanıcı hata bildirdi');
    });
  }

  modalContainer.querySelectorAll('[data-watch-state]').forEach(option => {
    option.addEventListener('click', () => {
      const state = option.getAttribute('data-watch-state');
      if (state === 'toggle') {
        handleToggleWatched();
      } else {
        persistCurrentProgress(simulatedCurrentTime, estimatedDuration, false, true);
        showToast('Daha sonra izlemek için listenize kaydedildi.', 'success');
      }
      option.closest('details')?.removeAttribute('open');
    });
  });
  modalContainer.querySelector('#btn-player-share')?.addEventListener('click', async () => {
    const shareData = { title: cleanSeriesName, text: `${cleanSeriesName} CinePulse'ta izleniyor.`, url: window.location.href };
    try {
      if (navigator.share) await navigator.share(shareData);
      else { await navigator.clipboard?.writeText(window.location.href); showToast('Bağlantı kopyalandı.', 'success'); }
    } catch (_) { }
  });

  // Close Modal Cleanly
  const closeBtn = document.getElementById('player-close-btn');
  const closeModal = (secenekler = {}) => {
    try { discoveryAbortController?.abort(); } catch (_) { }
    discoveryAbortController = null;
    if (closed) return;
    closed = true;
    stopVizyonaSplashTimers();
    vSplashActive = false;
    vSplashSourceRef = null;
    discoveryGeneration++;
    offlineDownload.abortDownload();
    torrentMotorDurdur(); // yarım kalan torrent indirmesi kapanışta temizlenir
    torrentCanli = null;
    if (!modalContainer.querySelector('#hls-video-player') && simulatedCurrentTime > 0 && !isSwitchingEpisode) {
      persistCurrentProgress(simulatedCurrentTime, estimatedDuration, null, true);
    }
    disposePlayback();
    // Native oynatma açıksa son konum HEMEN yazılır ("İzlemeye devam et"
    // listesinin asıl kaynağı bu kayıttır) ve bekçi durdurulur.
    if (nativeOynatma.aktif) {
      const sonKonum = oynatmaKonum();
      const sonSure = oynatmaSure();
      if (sonSure > 0 && sonKonum > 0) persistCurrentProgress(sonKonum, sonSure, null, true, true);
      nativeOynatma.aktif = false;
    }
    nativeBekcisiniDurdur();
    // Native oynatıcı (Android) açıksa kapat: WebView oynatıcı kapandı ama
    // tam ekran player ekranda kalmasın.
    nativeKapat();
    document.documentElement.classList.remove('cp-native-video');
    modalScope.dispose();
    activeModalClose = null;
    document.title = previousDocumentTitle;
    clearInterval(activeProgressInterval);

    window.removeEventListener('pagehide', handleGlobalPageUnload);
    window.removeEventListener('beforeunload', handleGlobalPageUnload);
    window.removeEventListener('cinepulse_source_refresh', handleSourceRefresh);
    if (activeHlsInstance) {
      try { activeHlsInstance.destroy(); } catch (_) { }
      activeHlsInstance = null;
    }
    if (activeAudioHlsInstance) {
      try { activeAudioHlsInstance.destroy(); } catch (_) { }
      activeAudioHlsInstance = null;
    }
    releaseDownloadedPlaybackUrls();
    if (originalWindowOpen) {
      window.open = originalWindowOpen;
      originalWindowOpen = null;
    }

    // Stop and mute all video & audio elements inside modal immediately
    try {
      modalContainer.querySelectorAll('video, audio').forEach(m => releaseMediaElement(m));
    } catch (_) { }

    // Clean up iframes
    const iframes = modalContainer.querySelectorAll('iframe');
    iframes.forEach(f => {
      try {
        f.src = 'about:blank';
        f.remove();
      } catch (_) { }
    });

    modalContainer.classList.add('hidden');
    modalContainer.classList.remove('player-offline-playback');
    modalContainer.innerHTML = '';
    document.body.style.overflow = '';
    try { window.screen?.orientation?.unlock?.(); } catch (_) { }
    document.removeEventListener('keydown', handleKeydown);

    /* KULLANICI ŞİKÂYETİ (2026-11-13): "Kısa dizilerde bölüm bitince ve
       oynatıcı kapanınca detay sayfası açılmıyor; illa kısa diziler
       sayfasına girmek gerekiyor." Kısa dizide kullanıcı kapatınca artık
       doğrudan o dizinin BÖLÜMLÜ DETAY sayfasına (#dramas?slug=...) dönülür
       — bölüm geçişi ve dizi özeti orada. Bölüm geçişi/yeniden açılış
       ({yonlendirme:false}) bu yönlendirmeyi bastırır. */
    if (kisaDiziDetayinaDon && secenekler.yonlendirme !== false) {
      const slug = String(tmdbId || '');
      const rotaDegismedi = !acilisRotaHash || window.location.hash === acilisRotaHash;
      if (slug && rotaDegismedi) {
        const hedef = `#dramas?slug=${encodeURIComponent(slug)}`;
        if (window.location.hash !== hedef) {
          try { window.location.hash = hedef; } catch (_) { }
        }
      }
    }
  };

  activeModalClose = closeModal;
  if (closeBtn) {
    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
    });
  }

  modalContainer.onclick = (e) => {
    if (e.target === modalContainer) closeModal();
  };

  // Keyboard Shortcuts Handler
  const handleKeydown = (e) => {
    // Ignore keydown if user is typing in an input
    if (document.activeElement?.isContentEditable || ['input', 'textarea', 'select'].includes(document.activeElement?.tagName?.toLowerCase())) {
      return;
    }

    if (document.activeElement?.tagName === 'BUTTON' && (e.code === 'Space' || e.key === 'Enter')) return;
    if (modalContainer.querySelector('.is-screen-locked') && e.key !== 'Escape') return;
    if (roomSync && !isRoomModerator()) {
      const localOnlyKeys = ['Escape', 'f', 'F', 'm', 'M'];
      if (!localOnlyKeys.includes(e.key)) {
        e.preventDefault();
        return;
      }
    }
    if (e.key === 'Escape') {
      if (isSourcesPopoverOpen) {
        toggleSourcesPopover(false);
      } else if (isShortcutsOpen) {
        toggleShortcuts(false);
      } else if (isDrawerOpen) {
        toggleDrawer(false);
      } else if (vSplashActive && !isOfflinePlayback && !nativeOynatma.aktif && hasAlternativeUntriedSource()) {
        e.preventDefault();
        skipCurrentSource('atlandı');
      } else {
        closeModal();
      }
    } else if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      const modalBox = document.getElementById('cinema-modal-box') || document.documentElement;
      if (!document.fullscreenElement) {
        modalBox.requestFullscreen().catch(() => { });
      } else {
        document.exitFullscreen().catch(() => { });
      }
    } else if (e.key === 'e' || e.key === 'E' || e.key === 'b' || e.key === 'B') {
      if (isSeries) {
        e.preventDefault();
        toggleDrawer();
      }
    } else if (e.key === '?' || e.key === '/') {
      e.preventDefault();
      toggleShortcuts();
    } else if (e.key === 'n' || e.key === 'N') {
      const nextBtn = document.getElementById('btn-next-episode');
      if (nextBtn) nextBtn.click();
    } else if (e.key === 'p' || e.key === 'P') {
      const prevBtn = document.getElementById('btn-prev-episode');
      if (prevBtn) prevBtn.click();
    } else if (e.key === 's' || e.key === 'S') {
      // Bölüm listesi/ seçiciyi aç — kisaYolEylemi eşlemesindeki 'bolum-listesi'.
      if (isSeries && !isOfflinePlayback) {
        e.preventDefault();
        acBolumSecici();
      }
    } else if (e.code === 'Space' || e.key === 'k' || e.key === 'K') {
      const videoEl = document.getElementById('hls-video-player');
      if (videoEl) {
        e.preventDefault();
        if (videoEl.paused) videoEl.play().catch(() => { });
        else videoEl.pause();
      }
    } else if (e.key === 'ArrowRight') {
      const videoEl = document.getElementById('hls-video-player');
      if (videoEl) {
        e.preventDefault();
        videoEl.currentTime = Math.min(videoEl.duration || 99999, videoEl.currentTime + 5);
      }
    } else if (e.key === 'ArrowLeft') {
      const videoEl = document.getElementById('hls-video-player');
      if (videoEl) {
        e.preventDefault();
        videoEl.currentTime = Math.max(0, videoEl.currentTime - 5);
      }
    } else if (e.key === 'm' || e.key === 'M') {
      const videoEl = document.getElementById('hls-video-player');
      if (videoEl) {
        e.preventDefault();
        videoEl.muted = !videoEl.muted;
        showToast(videoEl.muted ? '🔇 Ses kapatıldı' : '🔊 Ses açıldı', 'info');
      }
    }
  };

  document.addEventListener('keydown', handleKeydown);
}
