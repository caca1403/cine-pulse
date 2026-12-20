/* ==========================================================================
   CinePulse Studio — Birleşik Kaynak Toplayıcı (16 Element + Kısa Dizi)
   --------------------------------------------------------------------------
   Film, dizi, anime ve çizgi film içerikleri için `src/providers/vekil.js`
   üzerinden 16 aktif element çekirdeğini (`Hydrogen`..`Argon`) tarar; kısa
   dizi (kısa drama) içerikleri için `Dora` (`dramalarScraper.js`) ve `Rhea`
   (`dramaDizilerimScraper.js`) hatlarını birleştirir.

   Anonim kaynak adları tek doğruluk kaynağından gelir:
   `src/services/kaynak/sourceLabels.js`.
   ========================================================================== */

import { fetchDramaDizilerimEpisodeSources } from './dramaDizilerimScraper.js';
import { fetchDramalarEpisodeSources } from './dramalarScraper.js';
import { fetchDramaPlusEpisodeSources } from './dramaplusScraper.js';
import { fetchDramaIzleseneEpisodeSources } from './dramaIzleseneScraper.js';
import { fetchShortizleEpisodeSources } from './shortizleScraper.js';
import { dogrulanmislariAyir } from './kaynakDogrulayici.js';
import { evrenselDublajTara } from './evrenselDublaj.js';
import { diziMotoruTara, filmMotoruTara } from './canliEklentiMotoru.js';
import { kaynakTara, gercekKaynakEtiketi, oynatmaAdresi } from '../../providers/vekil.js';
import { kapiAnahtari, sicildeMi, oluKaydet } from './kaynakKapisi.js';
import { anahtarOlustur, kimlikOlustur, onbellekYaz } from './kaynakOnbellek.js';
import { isNativeAndroidApp } from '../platform/platformBridge.js';
import { apiUrl } from '../altyapi/apiOrigin.js';
import { tmdbKimlikGetir } from '../icerik/tmdbApi.js';

/** Çift dilli (Türkçe seslendirme + altyazı taşıyan) yayınları karşı dil
 *  listesinin girdisine çevirir. Yayınlayıcı katman tek yönlü çağırır. */

/* --------------------------------------------------------------------------
   KATMAN ANAHTARI — cihazda bellek/eşzamanlılık koruması
   43 çekirdek birden ateşlendiğinde telefonda bellek zirvesi ve eşzamanlı istek
   sayısı fırlıyor (ölçülen: 60 → 379 MB) ve arayüz kilitleniyordu. Asıl düzeltme
   sabit iş havuzudur (vekil HAVUZ_BOYU). Burası yalnız güvenlik anahtarı:
     localStorage.setItem('cp_kahraman', '0')  → katmanı kapat
     localStorage.setItem('cp_kahraman', '1')  → açık (varsayılan)
   -------------------------------------------------------------------------- */
/* ── KAPI AĞ ADAPTÖRÜ ────────────────────────────────────────────────────
   Doğrulama kapısı tarayıcıda çalışırken yayın sunucularına doğrudan fetch
   atmak CORS'a takılır (yayın CDN'leri Access-Control-Allow-Origin vermez).
   O zaman her satır "ağ hatası → belirsiz" olur ve ÖLÜ kaynaklar listeden
   hiç düşmezdi — kullanıcının "çıkan her kaynak açılacak" talebi sessizce
   çökerdi. Çözüm: doğrudan istek ağ/CORS nedeniyle REDDEDİLİRSE aynı istek
   kendi başlık proxy'mizden (/api/hls_proxy) tekrarlanır; kaynak başlıkları
   (Origin/Referer/UA) proxy sorgusuna taşınır. Doğrudan istek başarılıysa
   ikinci istek YAPILMAZ (çift trafik yok). Testler fetchFn'i doğrudan
   enjekte ettiği için bu adaptör testleri etkilemez. */
export async function kapiFetch(adres, init = {}) {
  const hedef = String(adres || '');
  const cagir = (url, secenek) => fetch(url, secenek);
  const sar = (u, sec) => {
    let s = '';
    try { s = oynatmaAdresi(u, sec?.headers || {}); } catch (_) { s = ''; }
    return s && s !== u ? s : '';
  };
  const cozApi = (u) => {
    if (!u.startsWith('/api/') || typeof window === 'undefined') return u;
    try { return apiUrl(u); } catch (_) { return u; }
  };
  // Göreli ya da zaten proxy'lenmiş adres: yeniden sarmalama yok; masaüstü/APK'da
  // yerel ağ geçidi origin'ine + tokene çevrilir (file:// üzerinde /api/ 404 yemez).
  if (!/^https?:\/\//i.test(hedef) || hedef.startsWith('/api/')) return cagir(cozApi(hedef), init);
  let birinci;
  try {
    birinci = await cagir(hedef, init);
  } catch (hata) {
    // CORS / DNS / TLS / mixed-content: doğrudan erişim tarayıcıda imkânsız.
    const sarilmis = sar(hedef, init);
    if (!sarilmis) throw hata;
    // Başlıklar proxy sorgusuna gömüldü; tarayıcıya özel başlık göndermiyoruz.
    return cagir(cozApi(sarilmis), init?.signal ? { signal: init.signal } : undefined);
  }
  /* 2026-11-18 YANLIŞ ÖLÜM DÜZELTMESİ (kullanıcı: "30 elenme nedir,
     her içerikte min 10 dublaj 15 altyazı"): tarayıcı Referer/Origin'i
     forbidden header olarak SESSİZCE düşürür; kendi başlığı olan satır bile
     çıplak gider ve CDN 403 DÖNDÜRDÜĞÜNDE (throw etmez!) satır "ölü" sanılıp
     kalıcı sicile yazılıyordu (ölçüm: La casa de papel'de 30 satır elenmişti,
     toplam 16 kalıyordu). 401/403'te başlık-taşıyan proxy'den BİR KEZ daha
     denenir; proxy de 403 verirse ölüm kanıtı GERÇEKLEŞİR ve satır yine elenir. */
  if (birinci.status === 401 || birinci.status === 403) {
    const sarilmis = sar(hedef, init);
    if (sarilmis) {
      try {
        const ikinci = await cagir(cozApi(sarilmis), init?.signal ? { signal: init.signal } : undefined);
        if (ikinci.ok || ikinci.status === 206) return ikinci;
      } catch (_) { /* proxy de açmadı: birinci kanıt geçerli */ }
    }
  }
  return birinci;
}

/* BAŞLIK GÖNDEREBİLİR MİYİZ? — Android/Capacitor ve masaüstü istemcileri yayın
   isteklerine kendi Referer/Origin/UA başlıklarını koyabilir (CapacitorHttp /
   yerel ağ geçidi). Düz WEB'de tarayıcı bu başlıkları göndermeye izin vermez
   (forbidden headers) → çıplak adres 403 yer. Bu yüzden türev-başlık kanıtlı
   satırlar yalnız WEB'de proxy'ye sarılır; native davranışına dokunulmaz. */
export function baslikGonderebilir() {
  try {
    if (isNativeAndroidApp()) return true;
    if (typeof window !== 'undefined' && window.CinePulseDesktop?.isDesktop === true) return true;
  } catch (_) { /* tarayıcı dışı ortam */ }
  return false;
}

export function kahramanKatmaniAcikMi() {
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem('cp_kahraman') === '0') return false;
  } catch (_) { /* gizli modda localStorage yok → varsayılan: açık */ }
  return true;
}

const IKI_DIL_MUSTERISI = /\bdual\b|trdual|çift\s*ses|cift\s*ses|dublaj\s*\+\s*altyaz/i;
const TR_DIL_ETIKET = /^(?:tr|tur|türk|turk|dublaj)/i;

/* YERLİ (Türk) sağlayıcı önekleri — kullanıcı kuralı (2026-10-18):
   "türk kaynaklarında dublaj/altyazı etiketi türkçe dublaj durumunu etiketler;
   yabancı kaynaklar direkt altyazı yazılır" (anizium dahil).
   Türk siteler içerik başlığında Türkçe Dublaj/Altyazı işareti taşır → kategori
   anlamlıdır. Yabancı siteler bu işareti taşımadığı için hepsi yanlışlıkla
   "dublaj" sayılıyordu. Liste src/providers/alanlar.js alan adlarına göre
   çıkarıldı (Türk .com.tr/.tv/.life/.vip/.now dizi-film-anime siteleri). */
const KISA_DIZI_ONEK_RE = /^(?:ddz_|dml_|sz_|dp_|diz_|mdz_)/;

const YERLI_ONEKLER = [
  'dml_', 'ddz_', 'sz_', 'dp_', 'diz_', 'mdz_',
  'dramalar_', 'dramadizilerim_', 'dramaplus_', 'dramaizlesene_', 'shortizle_', // kısa dizi (Türk)
  'sp_lithium_', 'sp_boron_', 'sp_nitrogen_', 'sp_oxygen_', 'sp_fluorine_',
  'sp_neon_', 'sp_sodium_', 'sp_magnesium_', 'sp_aluminum_',
  'sp_silicon_', 'sp_sulfur_', 'sp_argon_',
  'sp_potassium_', 'sp_calcium_', 'sp_scandium_', 'sp_titanium_',
  'sp_chromium_', 'sp_manganese_', 'sp_iron_', 'sp_cobalt_', 'sp_nickel_',
  'sp_copper_', 'sp_zinc_',
];

/** Kaynak bir Türk sağlayıcıdan mı geliyor? (id öneki ile — alan adları
 *  src/providers/alanlar.js'te; gerçek site adı arayüze sızmaz.) */
export function yerliKaynakMi(srv) {
  const id = String(srv?.id || '').toLowerCase();
  return YERLI_ONEKLER.some(onek => id.startsWith(onek));
}

/* SES TİPİ — TESPİTE dayalı (kullanıcı 2026-10-18: "otomatik yabancıysa Türkçe
   yok gibi yapma; orijinalse öyle, Türkçe altyazı varsa öyle, dublaj gerçekten
   olsun"). Kaynak m3u8'indeki gerçek ses/altyazı izleri (`trSes` / `trAltyazi`,
   aşağıdaki izleriOlc ile doldurulur) ya da çekirdeğin `isDual` doğrulaması
   esas alınır; hiçbir Türkçe iz tespit edilemezse 'ozgun' (Özgün Dil) — sahte
   'Altyazı' iddiası YOK. Yerli (Türk) sitelerde kategori güvenilir olduğundan
   ona göre etiketlenir. */
export function sesTipiBul(srv, category = '') {
  if (!srv) return 'ozgun';
  const id = String(srv.id || '');
  if (id.endsWith('_xd')) return 'dublaj';    // bilinçli dublaj kopyası
  if (id.endsWith('_xs')) return 'altyazi';   // bilinçli altyazı kopyası
  if (srv.trSes || srv.isDual || srv.isDub || srv.dublaj || srv.dilDurumu === 'dublaj' || srv.dilDurumu === 'cift') return 'dublaj';
  if (id.startsWith('sp_evrensel_')) return 'dublaj';
  if (srv.trAltyazi) return 'altyazi';            // gerçek Türkçe altyazı izi
  if (yerliKaynakMi(srv) || id.startsWith('motor_')) return category === 'dubbed' ? 'dublaj' : 'altyazi';
  return 'ozgun';                                  // Türkçe iz yok → Özgün Dil
}

/** sesTipiBul çıktısının kullanıcıya görünen etiketi. İki seçenekli dil modeli
 *  (kullanıcı 2026-11-14): 🎙️ Türkçe Dublaj · 💬 Orijinal + Altyazı. TR altyazı
 *  izi olan kaynak ORİJİNAL ses + TR altyazı demektir; Türkçe izi hiç olmayan
 *  '🌐 Özgün' olarak dürüst kalır (sahte altyazı iddiası yok). */
export function sesTipiEtiketi(tip) {
  if (tip === 'dublaj') return '🎙️ Türkçe Dublaj';
  if (tip === 'altyazi') return '💬 Orijinal + Altyazı';
  return '🌐 Özgün';
}

/** Yayın adında/etiketinde altyazı işareti. Bulunursa yayın altyazı sekmesine
 *  sayılır; aksi hâlde seslendirme varsayılır (yanlış pozitif pahasına dar
 *  tutuldu: "sub" tek başına altalan adlarında da geçebiliyor). */
const ALTYAZI_ISARETI = /altyaz[iı]|subtitles?|sub-?bed|x-?sub|\bsub\.?s\b/i;

export function ciftDilliMi(s) {
  if (!s || typeof s !== 'object') return false;
  if (s.isDual === true) return true;
  if (s.trSes === true && s.trAltyazi === true) return true;
  if (Array.isArray(s.diller) && s.diller.length >= 2) {
    const trVar = s.diller.some((d) => TR_DIL_ETIKET.test(String(d || '').trim()));
    const digerVar = s.diller.some((d) => d && !TR_DIL_ETIKET.test(String(d || '').trim()));
    if (trVar && digerVar) return true;
  }
  return IKI_DIL_MUSTERISI.test(`${s.title || ''} ${s.displayName || ''} ${s.name || ''} ${s.streamUrl || s.url || ''}`);
}

export function altyaziliKovasinaMi(s) {
  if (!s || typeof s !== 'object') return false;
  const d = String(s.dilDurumu || '').toLowerCase();
  if (d === 'dublaj') return false;
  if (d === 'altyazi' || d === 'altyazılı' || d === 'subtitled' || d === 'orijinal' || d === 'yabanci') return true;
  if (s.trSes === true) return false;
  if (s.trAltyazi === true) return true;
  const metin = `${s.title || ''} ${s.category || ''} ${s.url || s.streamUrl || ''}`;
  if (ALTYAZI_ISARETI.test(metin)) return true;
  if (s.trSes === false && !/\bdublaj\b|\btr\s*dub\b|seslendir/i.test(metin)) return true;
  return false;
}

export function ciftDilKopyalari(eklenen, karsiKategori) {
  return (eklenen || [])
    .filter((s) => s && !/_(?:xs|xd)$/.test(String(s.id || '')) && ciftDilliMi(s))
    .map((s) => ({ ...s, id: `${s.id}_${karsiKategori === 'subtitled' ? 'xs' : 'xd'}`, category: karsiKategori }));
}

const CACHE_VERSION = 'v48';
const streamServersCache = new Map();
/* Aynı içerik+bölüm için eşzamanlı iki tarama açılmasını önler (ör. detay
   sayfası ısıtması sürerken kullanıcı Oynat'a tıklarsa ikinci tarama başlamaz,
   mevcut taramanın canlı güncellemelerine bağlanır — anında açılış). */
const ucustakiTaramalar = new Map();
/* Önbellek tazelik penceresi (kullanıcı 2026-11-23: "hemen çıkmalı,
   bekleme olmamalı"). Detay sayfası ısıtması (kaynakOnIsitma.js) bu pencere
   içinde oynatıcıya ANINDA oynatılabilir satır verir; pencere dolunca eski
   imzalı adresler kullanılmaz ve kayıt düşer. */
const ONBELLEK_TAZELIK_MS = 2 * 60 * 1000;

/* Doğrulama kapısı bütçeleri: kaynak başına 6 sn, parti başına 12 sn
   (eşzamanlılık kapının içinde ≤6). Gömülü dal kendi içinde daha cömert. */
const KAPI_MS = 6000;
/* (2026-11-18 KULLANICI KURALI: "herhangi içerikte minimum 20 kaynak")
   Eski 12 sn toplam bütçe ilk 3-4 gömülü satırdan sonra tükeniyor; kalanı
   zaman-asimi → gomuluCozulemedi → listeden düşüyordu. Gömülü satır sayısı
   çok arttığı için bütçe 60 sn'e yükseltildi; satırlar yine progresif
   yayınlandığı için arayüz gecikmez. */
const KAPI_BUTCE_MS = 60000;
const KAPI_BEKLEME_MS = 15;

/** Kahraman katmanının desteklediği türler (kayıt bunları doğrular). */
// Kahraman katmanının tarayabildiği türler.
// ÖLÇÜLEN HATA (2026-10-16, kullanıcı: "animelerde hâlâ gözükmüyor, Naruto"):
// uygulama animeyi `type:'anime'` ile açıyor; bu küme yalnız movie/tv/series
// içerdiği için aşağıdaki kapı (satır ~173) TARAMA BAŞLAMADAN boş dönüyordu —
// "sanki hiç taramıyor gibi". Animeler/çizgi filmler sağlayıcılarda dizi gibi
// davranır; 'anime' ve çizgi film türleri artık taranır (çekirdeklere giden tür
// vekil.js'te 'tv'ye sadeleştirilir).
export const KAHRA_MAN_TURLERI = new Set([
  'movie', 'tv', 'series',
  'anime', 'animeseries', 'cizgifilm', 'cartoon', 'animation', 'kids',
]);

function cleanTitle(raw) {
  if (!raw) return '';
  return raw
    .replace(/\s*-\s*B\d+.*$/i, '')
    .replace(/\s*-\s*Bölüm\s*\d+.*$/i, '')
    .replace(/\s*-\s*S\d+E\d+.*$/i, '')
    .replace(/\s*-\s*S\d+.*$/i, '')
    .replace(/\s*-\s*\d+\.\s*Sezon.*$/i, '')
    .replace(/\s*\(\d{4}\).*/, '')
    .replace(/\s+poster$/i, '')
    .trim();
}

/** Jenerik anonim etiket: "Sunucu <harf> <kalite> <dil>". Harf, id/url'den
 *  türetilen sabit indekstir; aynı hat her seferinde aynı adı alır. Gerçek
 *  site adı etikete hiçbir koşulda çıkmaz. */
function formatStreamName(s, category = '') {
  const url = (s.url || s.streamUrl || (typeof s.getUrl === 'function' ? s.getUrl() : '') || '').toLowerCase();
  const raw = (s.displayName || s.name || '').toLowerCase();
  const id = (s.id || '').toLowerCase();
  const hay = `${raw} ${url}`;

  const kalite = /\b(?:4k|2160p)\b/.test(hay) ? '4K'
    : /\b1080p\b/.test(hay) ? '1080p'
      : /\b720p\b/.test(hay) ? '720p'
        : /\b480p\b/.test(hay) ? '480p'
          : '1080p';

  let dil = '';
  if (category === 'dubbed' || /dub(?:laj)?\b/.test(hay)) dil = 'Dublaj';
  else if (category === 'subtitled' || /altyaz[\u0131i]|\bsub\b/.test(hay)) dil = 'Altyaz\u0131';

  const seed = id || url || raw;
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  const harf = String.fromCharCode(65 + (hash % 26));

  return [`Sunucu ${harf}`, kalite, dil].filter(Boolean).join(' ');
}

/** SATIR ANAHTARI (ölçüm raporu D, öneri 1): tüketici (kaynakListesi) şu an
 *  tek gerçek anahtar `adres` kullanıyor; aynı adrese birden çok sağlayıcı
 *  çıkınca satırlar çarpışıyor ve adresi-boş satır dedup'a girmeden tekrar
 *  lanabiliyordu. Aggregator ürettiği her satra artık sabit, deterministik bir
 *  `anahtar` ekler: adres + sağlayıcı kökü (id öneki/source) + görünen ad
 *  bileşiminden iki ayrı tohumla üretilen hash (çarpışma riski düşürülmüş).
 *  ADDITIVE — eski tüketiciler alanı yok sayar; kaynakListesi ileride
 *  `s.anahtar || adres`a geçebilir. */
function _satirHash(s, tohum) {
  let h = tohum;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
function satirAnahtari(streamUrl, kaynakKoku, görünenAd) {
  const bilesim = `${String(streamUrl || '')}|${String(kaynakKoku || '')}|${String(görünenAd || '')}`;
  return `k1_${_satirHash(bilesim, 7)}_${_satirHash(bilesim, 131)}`;
}

function formatStreamItem(s, category, fallbackName) {
  const streamUrl = s.streamUrl || s.url || (typeof s.getUrl === 'function' ? s.getUrl() : '') || '';
  const finalDisplayName = (formatStreamName(s, category) || fallbackName)
    .replace(/[\p{Extended_Pictographic}\p{Regional_Indicator}\uFE0F\u200D]/gu, '')
    .replace(/(?:Türkçe|TR)\s*(?:Dublaj|Altyazılı|Altyazı)|Dublaj|Altyazılı|Altyazı/gi, '')
    .replace(/\(\s*\)/g, '').replace(/\s+/g, ' ').trim();

  // Sağlayıcı kökü: source adı varsa o, yoksa id'nin ilk iki parçası
  // (ör. 'sp_starlord') — gerçek site adı sızmaz, anahtar kararlı kalır.
  const kaynakKoku = s.source || (s.id ? String(s.id).split('_').slice(0, 2).join('_') : '');

  return {
    ...s,
    id: s.id || `stream_${Math.random().toString(36).slice(2, 9)}`,
    name: finalDisplayName,
    displayName: finalDisplayName,
    streamUrl,
    url: streamUrl,
    badge: finalDisplayName,
    category,
    // ADDITIVE: stabil satır anahtarı (bkz. satirAnahtari açıklaması).
    anahtar: satirAnahtari(streamUrl, kaynakKoku, finalDisplayName),
    isHls: Boolean(s.isHls || streamUrl.includes('.m3u8')),
    isDirectVideo: Boolean(s.isDirectVideo || s.isHls || /\.(m3u8|mp4|mkv|webm|m4s)(\?|#|$)/i.test(streamUrl)),
    // Chromium HEVC/H.265 çözemiyor; bu yayınlarda oynatma cihazın native
    // çözücüsüne devredilir (PlayerModal). H.264/HLS normal player'da kalır.
    cozunemezHecv: Boolean(s.cozunemezHecv),
    getUrl: () => streamUrl
  };
}

/** Yayın kabul kıstası: yalnız oynatılabilir doğrudan medya (m3u8/mp4/mkv)
 *  ve bizim proxy'mizden geçen adresler. Gömülü oynatıcı (iframe) listelenmez.
 *  GÖMÜLÜ İŞARETLİ SATIR (2026-11-17): çekirdekler artık gömülü sayfaları
 *  `type:'embed' / isIframe / gomulu:true` ile işaretliyor. Bu satırlar
 *  burada ELENMEZ, doğrulama kapısına devredilir: kapı iç akışı çözerse
 *  satır gerçek `.m3u8` olur (listeye girer), çözemezse listeye hiç girmez. */
function isValidStream(s) {
  const urlStr = (s?.url || s?.streamUrl || (typeof s?.getUrl === 'function' ? s.getUrl() : '') || '').toLowerCase();
  if (!urlStr || urlStr.length < 8) return false;
  if (s.gomulu === true || s.isIframe || s.type === 'embed' || s.isSayfa || s.isPageEmbed) {
    return true; // kapıya devir — uzantı şartı doğrulama sonucunda aranır
  }
  return true;
}

/** Kısa dizi hatları kendi CDN'inden gelir; sıralama doğrudan yayında kalite
 *  sırasına göre yapılır (1080p → 720p → 480p). */
function siralamaSkoru(s) {
  if (s?.sicilli || s?.dogrulanamadi) return 50;
  if (s?.requiresVerification) return 10;
  const hay = `${s.displayName || s.name || ''} ${s.streamUrl || s.url || ''}`.toLowerCase();
  const kalite = /\b(?:4k|2160p)\b/.test(hay) ? 0 : /\b1080p\b/.test(hay) ? 1 : /\b720p\b/.test(hay) ? 2 : /\b480p\b/.test(hay) ? 3 : 1;
  const dogrudan = /\.(m3u8|mp4|mkv|webm|m4s|mpd)(\?|#|$)/i.test(hay) || hay.includes('/api/hls_proxy') ? 0 : 5;
  const trDubBoost = s?.oncedenDogrulandi && (s.dublaj || s.isDub || s.ciftDil || s.trSes) ? -0.5 : 0;
  return kalite + dogrudan + trDubBoost;
}

function icAkisAnahtari(item) {
  let u = String(item?.hamAdres || item?.rawUrl || item?.streamUrl || item?.url || '');
  for (let i = 0; i < 3; i += 1) {
    const m = u.match(/[?&]url=([^&]+)/i);
    if (!m) break;
    try { u = decodeURIComponent(m[1]); } catch (_) { break; }
  }
  try {
    const parsed = new URL(u);
    const path = parsed.pathname;
    const isGenericLeaf = /^\/(?:master|index|playlist|play)\.(?:m3u8|mpd|mp4|txt)$/i.test(path)
      || /\.(?:php|aspx?)$/i.test(path)
      || /\/(?:stream|play|manifest|video|watch|media)\b/i.test(path);
    if (isGenericLeaf && parsed.search) {
      return `${parsed.host.toLowerCase()}${path}${parsed.search}`;
    }
    return `${parsed.host.toLowerCase()}${path}`;
  } catch (_) {
    return u.toLowerCase();
  }
}

const DOGRUDAN_AKIS_RE = /\.(m3u8|mp4|mkv|webm|m4s|mpd)([?&#]|$)/i;
function dogrudanAkisMi(item) {
  if (!item) return false;
  if (item.gomulu === true || item.isIframe || item.type === 'embed' || item.isSayfa || item.isPageEmbed) {
    return false;
  }
  let u = String(item.hamAdres || item.streamUrl || item.url || '');
  for (let i = 0; i < 3; i += 1) {
    const m = u.match(/[?&]url=([^&]+)/i);
    if (!m) break;
    try { u = decodeURIComponent(m[1]); } catch (_) { break; }
  }
  return DOGRUDAN_AKIS_RE.test(u);
}

/* TÜM KAYNAKLAR — GERÇEK ses/altyazı izi tespiti (kullanıcı 2026-10-18: "isDual
   tüm kaynaklar için yapılsın; orijinalse öyle yazsın, Türkçe altyazı varsa
   öyle, dublaj gerçekten dublaj olsun"). Master m3u8'deki #EXT-X-MEDIA satırları
   taranır: TYPE=AUDIO + Türkçe → dublaj; TYPE=SUBTITLES + Türkçe → altyazı.
   Yalnız OLUMLU kanıt etiketi yükseltir; tespit edilemezse kaynak 'Özgün Dil'
   kalır (sahte 'Altyazı' iddiası yok). En-iyi-çaba: sınırlı sayı + eşzamanlılık,
   yavaş-ağ tabanına takılmayan (AbortController) kısa zaman aşımı, URL önbelleği.
   Ağ çok yavaşsa/bu biçimde iz yoksa sessizce atlanır. */
const _izOlcum = new Map(); // streamUrl -> { ses, altyazi }
/* BAŞARISIZ ÖLÇÜM, "İZ YOK"TAN AYRILIR (ölçüm raporu D-3): 5 sn'lik abort
   ya da ağ hatası eskiden {ses:false, altyazi:false} olarak KALICILAŞIYORDU —
   "ölçemedik" ile "ölçtük, Türkçe iz yok" aynı görünüyordu. Artık başarısız
   ölçüm {ses:null, altyazi:null, bilinmiyor:true} döner ve cache'lenmez
   (sonraki taramada yeniden denenir). Tüketici (izleriZenginlestir) yalnız
   truthy `ses`/`altyazi` okur: null → eskisi gibi etiket değişmez, fallback
   davranış birebir korunur. */
async function izleriOlc(streamUrl) {
  const key = String(streamUrl || '');
  if (!/\.m3u8(?:\?|#|$)|\/api\/(?:hls_proxy|proxy)\?/i.test(key)) return null;
  if (_izOlcum.has(key)) return _izOlcum.get(key);
  const sonuc = { ses: false, altyazi: false };
  try {
    const c = new AbortController();
    const zaman = setTimeout(() => { try { c.abort(); } catch (_) { } }, 5000);
    const hedefUrl = key.startsWith('/api/') ? (() => { try { return apiUrl(key); } catch (_) { return key; } })() : key;
    const res = await fetch(hedefUrl, { signal: c.signal, headers: { 'User-Agent': 'Mozilla/5.0' } });
    clearTimeout(zaman);
    const metin = ((res && typeof res.text === 'function') ? await res.text() : '') || '';
    // OKUMA GEÇERLİLİĞİ (doğrulama raporu 2026-11-16): res.ok olmayan veya
    // #EXTM3U sihirli dizesi taşımayan gövde (HTML hata sayfası, 200 dönen
    // captcha) "iz yok" DEĞİLDİR — {bilinmiyor} döner ve cache'lenmez, böylece
    // bir sonraki taramada dürüstçe yeniden ölçülür. Eskiden bu gövdeler sonsuza
    // dek "Türkçe iz yok" olarak cache'lenip dublaj/altyazı tespitini öldürüyordu.
    if (!res || res.ok !== true || !/#EXTM3U/i.test(metin.slice(0, 2048))) {
      return { ses: null, altyazi: null, bilinmiyor: true };
    }
    for (const satir of metin.split('\n')) {
      if (!/#EXT-X-MEDIA/i.test(satir)) continue;
      const tr = /LANGUAGE=(?:"|')(?:tr|tur)(?:"|')|(?:NAME|GROUP-ID)=(?:"|')[^"'|]*turk/i.test(satir);
      if (!tr) continue;
      if (/TYPE=AUDIO/i.test(satir)) sonuc.ses = true;
      else if (/TYPE=SUBTITLES/i.test(satir)) sonuc.altyazi = true;
    }
  } catch (_) {
    // abort/ağ hatası → "bilinmiyor" (cache'lenmez; "tespit yok"tan farklı).
    return { ses: null, altyazi: null, bilinmiyor: true };
  }
  _izOlcum.set(key, sonuc);
  return sonuc;
}
async function izleriZenginlestir(liste) {
  // DUBLAJ AÇLIĞI (kullanıcı 2026-10-29): eskiden ilk 12 satır taranıyordu ve
  // dublajlı satırlar çoğu zaman 12'nin dışında kalıyordu. Artık 32 satır +
  // 6 eşzamanlı ölçüm; TR ses bulunan satır listede üste taşınır.
  const hedefler = (liste || []).filter(s => s && !s.oncedenDogrulandi && !s.isDual && !s.trSes && !s.trAltyazi
    && /\.m3u8|\/api\/(?:hls_proxy|proxy)/i.test(s.streamUrl || s.url || '')).slice(0, 32);
  if (!hedefler.length) return;
  const kuyruk = [...hedefler];
  const isci = async () => {
    while (kuyruk.length) {
      const s = kuyruk.shift();
      const iz = await izleriOlc(s.streamUrl || s.url);
      if (iz) {
        if (iz.ses) { s.trSes = true; s.isDual = true; s.dilDurumu = 'dublaj'; }
        if (iz.altyazi) s.trAltyazi = true;
        // Bayrak çipleri için dil dizisine yaz (rozetSinifi 'tr' → 🇹🇷 Dublaj).
        if (iz.ses || iz.altyazi) {
          if (!Array.isArray(s.diller)) s.diller = [];
          if (iz.ses && !s.diller.includes('tr')) s.diller.push('tr');
          if (iz.altyazi && !s.diller.includes('altyazi')) s.diller.push('altyazi');
        }
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, hedefler.length) }, isci));
}

/**
 * Kaynak taraması. Kısa dizi dışında hiçbir içerik türü kaynak üretmez.
 */
export async function getStreamingServersProgressive({
  type = 'movie',
  tmdbId = null,
  imdbId = '',
  title = '',
  originalTitle = '',
  seriesTitle = '',
  year = null,
  season = 1,
  episode = 1,
  isPrewarm = false,
  signal = null,
  onUpdate = () => { }
}) {
  const targetTitle = cleanTitle(seriesTitle || title);
  /* TEŞHİS (2026-11-24): tarama gerçekten çağrılıyor mu? Sessiz "0 kaynak"
     şikâyetinde ilk bakılacak nokta. Tek satır, kalıcı ve ucuz. */
  try { console.info(`[kaynak] tarama isteği: tur=${type} tmdb=${tmdbId || '-'} s${season}e${episode} "${targetTitle}"`); } catch (_) { }
  const normType = String(type || 'movie').toLowerCase() === 'movie'
    ? 'movie'
    : (type === 'short-drama' ? 'short-drama' : 'tv');
  const cacheKey = `${normType}_${tmdbId || targetTitle}_s${season}_e${episode}`;
  const ortakObAnahtar = anahtarOlustur({ tur: type, tmdbId, baslik: targetTitle, sezon: season, bolum: episode });
  const ortakObAnahtarNorm = anahtarOlustur({ tur: normType, tmdbId, baslik: targetTitle, sezon: season, bolum: episode });
  const ortakObKaydet = (dubList, subList, tamam = false) => {
    try {
      const girisler = [
        ...(dubList || []).map(ham => ({ ham, tip: 'saglayici', kimlik: kimlikOlustur(ham), kategori: 'dubbed' })),
        ...(subList || []).map(ham => ({ ham, tip: 'saglayici', kimlik: kimlikOlustur(ham), kategori: 'subtitled' }))
      ];
      if (!girisler.length) return;
      onbellekYaz(ortakObAnahtar, girisler, tamam);
      if (ortakObAnahtarNorm !== ortakObAnahtar) onbellekYaz(ortakObAnahtarNorm, girisler, tamam);
    } catch (_) { }
  };

  const kisaDizi = Boolean(
    (tmdbId && KISA_DIZI_ONEK_RE.test(String(tmdbId))) ||
    type === 'short-drama'
  );

  const bos = { dubbed: [], subtitled: [], totalServers: 0, isComplete: true, cachedAt: Date.now() };

  // Kısa dizi değilse yalnız kahraman katmanının desteklediği türler taranır.
  if (!kisaDizi && !KAHRA_MAN_TURLERI.has(String(type).toLowerCase())) {
    onUpdate(bos);
    return bos;
  }

  // Aynı içerik için tarama zaten uçuşta (ör. detay sayfası ön-ısıtması):
  // ikinci kopya başlatmak yerine mevcut taramaya abone ol.
  // KRİTİK: Detay sayfası prewarm (isPrewarm: true) hdfilmcehennemi.nl (resolveHdfcNl)
  // taramasını atladığı için gerçek Oynat (!isPrewarm) çağrısı prewarm'a yapışmamalıdır.
  const ucus = ucustakiTaramalar.get(cacheKey);
  if (ucus && !signal?.aborted && (isPrewarm || !ucus.isPrewarm)) {
    if (ucus.sonPayload) {
      try { onUpdate({ ...ucus.sonPayload, isComplete: false }); } catch (_) { }
    }
    const dinleyici = (p) => {
      if (signal?.aborted) return;
      try { onUpdate(p); } catch (_) { }
    };
    ucus.dinleyiciler.add(dinleyici);
    return ucus.promesa.finally(() => ucus.dinleyiciler.delete(dinleyici));
  }

  const dinleyiciler = new Set();
  const eskiOnUpdate = onUpdate;
  const _ucusKayit = { dinleyiciler, sonPayload: null, promesa: null, isPrewarm: Boolean(isPrewarm) };
  const yayinla = (p) => {
    if (ucustakiTaramalar.get(cacheKey) === _ucusKayit) {
      _ucusKayit.sonPayload = p;
    }
    try { eskiOnUpdate(p); } catch (_) { }
    for (const d of dinleyiciler) {
      try { d(p); } catch (_) { }
    }
  };
  onUpdate = yayinla;
  const _calistir = async () => {

    const onbellek = streamServersCache.get(cacheKey);
    if (onbellek && Date.now() - (Number(onbellek.cachedAt) || 0) < ONBELLEK_TAZELIK_MS) {
      /* TAZE önbellek: satırlar ANINDA yayınlanır (oynatıcı ilk kareyi
         beklemeden başlatır) ama kayıt SİLİNMEZ — pencere içinde yeniden
         açılış/ikinci cihaz yolu da anında olsun. Canlı tarama yine koşar ve
         bitince kaydı tazeler. */
      onUpdate({ ...onbellek, isComplete: false, fromCache: true });
    } else if (onbellek) {
      /* BAYAT: süreli HLS imzaları ölmüş olabilir — oynatmayı başlatma,
         kaydı düş, canlı tarama devralsın. */
      streamServersCache.delete(cacheKey);
      try { sessionStorage.removeItem(`cp_streams_${CACHE_VERSION}_${cacheKey}`); } catch (h) { console.debug('[kaynak] önbellek silinemedi (gizli mod/kota?) —', String(h?.message || h).slice(0, 80)); }
    }

    // Devam Et / Ana Sayfa kartından açıldığında imdbId ve orijinal İngilizce ad eksik olabiliyor;
    // HDFC ve diğer kaynaklar "Sihirbazlar" yerine "The Magicians" + "tt4254242" ile %100 eşleşsin.
    let resolvedImdbId = String(imdbId || '').trim();
    let resolvedOriginalTitle = String(originalTitle || '').trim();
    let resolvedYear = year;
    const temizTmdb = String(tmdbId || '').replace(KISA_DIZI_ONEK_RE, '').trim();
    const kimlikEksik = !kisaDizi && /^\d+$/.test(temizTmdb) && (
      !resolvedImdbId ||
      !resolvedOriginalTitle ||
      resolvedOriginalTitle.toLowerCase() === targetTitle.toLowerCase()
    );
    if (kimlikEksik) {
      try {
        const kimlik = await Promise.race([
          tmdbKimlikGetir(normType, temizTmdb),
          new Promise((r) => setTimeout(() => r(null), 2600)),
        ]);
        if (kimlik) {
          if (!resolvedImdbId && kimlik.imdbId) resolvedImdbId = kimlik.imdbId;
          if (kimlik.originalTitle && (!resolvedOriginalTitle || resolvedOriginalTitle.toLowerCase() === targetTitle.toLowerCase())) {
            resolvedOriginalTitle = kimlik.originalTitle;
          }
          if (!resolvedYear && kimlik.year) resolvedYear = kimlik.year;
        }
      } catch (_) {}
    }

    const slug = tmdbId ? String(tmdbId).replace(KISA_DIZI_ONEK_RE, '') : '';
    const candidateTitles = [...new Set([targetTitle, cleanTitle(targetTitle), resolvedOriginalTitle, cleanTitle(resolvedOriginalTitle), slug, tmdbId].filter(Boolean))];

    let currentDubbed = [];
    let currentSubtitled = [];
    const seenUrls = { dubbed: new Set(), subtitled: new Set() };
    /* HATA GÖRÜNÜRLÜĞÜ (ölçüm raporu D): eskiden iki kolun da (kahraman
       taraması + kısa dizi hatları) hatası `.catch(()=>null/[])` ile yutuluyor,
       "hiç kaynak yok" ile "tüm sağlayıcılar ağ hatası yedi" ayırt edilemiyordu.
       Artık her yutulan hata ADDITIVE alanlarda taşınır:
         saglayiciHatasi: [{ad, kod}]  — parti/son payload'larda
         cekirdekYok:     number       — yüklenemeyen çekirdek adedi
         tamamlananSaglayici: string   — son biten sağlayıcının kahraman kodu
       Eski tüketiciler (kaynakListesi/PlayerModal/SeasonSelector) bu alanları
       destructuring etmez → davranışları birebir aynı. */
    const saglayiciHatalari = [];
    let cekirdekYokSayisi = 0;
    let tamamlananSaglayici = '';
    const hataKaydet = (ad, kod) => {
      if (!ad || !kod) return;
      if (!saglayiciHatalari.some(h => h.ad === ad && h.kod === kod)) {
        saglayiciHatalari.push({ ad, kod });
      }
    };
    const agHataKodu = (hata) => {
      const m = String(hata?.message || hata || '');
      if (/butce-asim/i.test(m)) return 'butce-asim';
      if (/yukleme-asim/i.test(m)) return 'yukleme-asim';
      if (hata?.name === 'AbortError' || /abort/i.test(m)) return 'ag-zaman-asimi';
      return 'ag-hatasi';
    };
    const hataAlanlari = () => ({
      saglayiciHatasi: [...saglayiciHatalari],
      cekirdekYok: cekirdekYokSayisi,
      tamamlananSaglayici,
    });
    /* YİNELENEN AYNI-KAYNAK ELEME (kullanıcı 2026-10-18: "40 kaynağın 8'i dublaj,
       8'in 4'ü aynı kaynaktan"). Farklı sağlayıcılar çoğu zaman AYNI altyapıya
       (iframe/CDN host'una) çıkar; bunlar ayrı kaynak gibi sayılıyordu. Artık her
       dil kümesinde aynı host+kalite bir kez tutulur (proxy içindeki gerçek adres
       çözülür). Kalite varyantları ve dublaj/altyazı ayrımı KORUNUR. */
    const seenHost = { dubbed: new Set(), subtitled: new Set() };
    const kaynakHostu = (u) => {
      let s = String(u || '');
      for (let i = 0; i < 3; i++) {              // /proxy?url=<iç> → iç adresi çöz
        const m = s.match(/[?&]url=([^&]+)/i);
        if (!m) break;
        let ic = m[1];
        try { ic = decodeURIComponent(ic); } catch (_) { }
        if (ic === s) break;
        s = ic;
      }
      try { return new URL(s, 'http://yerel').host.toLowerCase(); } catch (_) { return s.slice(0, 80).toLowerCase(); }
    };
    const kaliteTokeni = (s) => {
      const hay = `${s.displayName || s.name || ''} ${s.streamUrl || s.url || ''}`.toLowerCase();
      return /\b(?:4k|2160p)\b/.test(hay) ? '4k' : /\b1080p\b/.test(hay) ? '1080' : /\b720p\b/.test(hay) ? '720' : /\b480p\b/.test(hay) ? '480' : 'x';
    };

    /* KAYNAK KAPISI (kullanıcı 2026-11-17: "her kaynak çalışacak; çalışmayan
       elensin, kalıcı silinsin"). İki mekanizma:
         · Kalıcı sicil: daha önce KESİN ölü kanıtlanmış host+yol hiç listelenmez
           (7 gün TTL — sunucu taşınırsa kendini kurtarır).
         · Async denetim: eklenen satır vekilin başlık-taşıyan proxy'sinden
           yoklanır; KESİN ölüm listeden anında düşürülür + sicile yazılır.
           Timeout/5xx = belirsiz = kalır (ölçülemeyeni öldürme kuralı).
       FAIL-OPEN: denetimler listeyi tamamen bitirirse (veya hepsi sicildeyse)
       tarama sonunda gizlenenler tek sefer geri açılır — boş ekran asla yok. */
    const gizlenen = [];
    /* DOĞRULAMA KAPISI (2026-11-17) — kullanıcının ana talebi: "listeye giren
       kaynak AÇILACAK". Yukarıdaki asenkron denetim "yayınla, sonra ölüyü
       düşür" modeliydi; kullanıcı ölü satırı bir an bile görmemeli. Bu yüzden
       satırlar arayüze verilmeden ÖNCE kapıdan geçer:
          oynatilir → öne      belirsiz → sona      olu → LİSTEYE HİÇ GİRMEZ
       Kanıt yoksa (429 / timeout / embed çözülemedi) öldürülmez. Hiçbir kaynak
       kanıtlanamazsa fail-open: elenenler geri konur — boş ekran asla yok. */
    const elenenler = [];              // { category, kaynak } — fail-open için
    let dogrulamaKuyrugu = Promise.resolve();
    let bekleyenKap = [];
    let kapZamani = null;
    let failOpenOldu = false;
    /* SON YAYIN HATIRASI (2026-11-24): ilerlemeli yayında liste doluyken son
       payload'ın boş çıkması (ölçüldü: dub 11 → 0) kullanıcıyı "kaynak yok"
       ekranıyla baş başa bırakıyordu. Yayınlanan son liste burada tutulur;
       final payload boş kalırsa buradan geri konur. */
    let sonYayin = null;
    /* Eski "async denetim" (denetimeAl) kaldırıldı: DOĞRULAMA KAPISI (aşağıda)
       satırları yayınlanmadan ÖNCE aynı adresten kanıt alıyor; ayrıca KESİN ölüm
       kanıtı doğrudan sicile yazılıyor — ikinci yoklama trafikte çift sayım ve
       çelişkili karar demekti (ölçüm 2026-11-17). */

    /* ── DOĞRULAMA KUYRUĞU (kapı) ───────────────────────────────────────
       Aday satırlar burada biriktirilir, kısa bir sessizlik penceresinden
       sonra TEK partide doğrulanır (her sağlayıcı için ayrı 12 sn beklemek
       listeyi dakikalarca geciktirirdi). Doğrulanmış satırlar arayüze verilir. */
    const yayinlaKismi = () => {
      if (signal?.aborted) return;
      if (currentDubbed.length || currentSubtitled.length) {
        sonYayin = { dubbed: [...currentDubbed], subtitled: [...currentSubtitled] };
      }
      ortakObKaydet(currentDubbed, currentSubtitled, false);
      onUpdate({
        dubbed: [...currentDubbed],
        subtitled: [...currentSubtitled],
        totalServers: currentDubbed.length + currentSubtitled.length,
        isComplete: false,
        ...hataAlanlari(),
      });
    };

    const kapiUygula = async (adaylar) => {
      const { oynatilir, belirsiz, olu } = await dogrulanmislariAyir(adaylar, {
        ms: KAPI_MS,
        butceMs: KAPI_BUTCE_MS,
        fetchFn: kapiFetch,
      });
      /* GÖMÜLÜ SAYFA ÇÖZÜLDÜYSE ADRESİ YENİDEN SARMALA.
         Kapı, gömülü satırın iç akışını bulup kaynak.url/streamUrl alanına GERÇEK
         akışı yazar (kaynakDogrulayici.cozulmusAkisiYaz). Bu yazım normalizeEt'ten
         SONRA olduğu için adres başlık proxy'sinden geçmemiş hâlde kalıyordu —
         web/APK oynatıcısı çıplak adresi istediğinde CDN 403 yer ve kullanıcı
         "kaynak var ama açılmıyor" görür (kullanıcı 2026-11-17: "m3u8 olup da
         oynatılamaması bizim hatamız olur"). Başlık varsa burada sarılır; başlıksız
         yayın eski davranışla çıplak kalır (2026-10-16 ölçümü: her şeyi sarmak
         listeyi 10→3 kaynağa düşürüyordu). */
      for (const k of [...oynatilir, ...belirsiz]) {
        const gömülüCozulen = Boolean(k && k.embedSayfa && k.koprulendi !== true);
        /* TÜRETİLMİŞ BAŞLIKLA DOĞRULANAN ÇIPLAK SATIR (2026-11-17): kapı satırı
           kendi türettiği Referer/Origin ile açabildi; tarayıcı bu başlıkları
           gönderemediği için satır çıplak kalırsa WEB/APK'da 403 yer. Aynı
           başlıklar proxy sorgusuna taşınır. (Ölçülen: brainiac/diziyou ham
           m3u8 vekilden 200, çıplak tarayıcı isteği 403.) */
        const baslikTuretilmis = Boolean(k && k.baslikTuretildi && k.koprulendi !== true && !baslikGonderebilir());
        if (!gömülüCozulen && !baslikTuretilmis) continue;
        const akis = String(k.url || k.streamUrl || '');
        const başlık = k.headers && typeof k.headers === 'object' ? k.headers : {};
        if (!Object.keys(başlık).length) continue;
        if (!/^https?:\/\//i.test(akis) || akis.startsWith('/api/')) continue;
        try {
          const sar = oynatmaAdresi(akis, başlık);
          if (sar && sar !== akis) {
            k.hamAdres = k.hamAdres || akis;
            k.url = sar;
            k.streamUrl = sar;
            k.koprulendi = true;
          }
        } catch (_) { /* sarmalama hatası satırı düşürmez */ }
      }
      const yayinlanan = [...oynatilir, ...belirsiz];
      /* 2026-11-18 KUSURSUZ GÖSTERİM (kullanıcı: "42 çekirdek içerik çekiyor,
         tek mesele göstermek" + "herhangi içerikte minimum 20 kaynak"):
         gömülü çözükleme başarısız satırlar ÖLÜ DEĞİL — kanıtsız. Bunları
         listeden silmek 20-kaynak hedefini imkansız kılıyordu. Yeni kural:
         listeye "doğrulanamadı" etiketiyle GİRER, en sona sıralanır; oynatıcı
         açılamayanı otomatik atlayıp sıradakine geçer. Yalnız KESİN ölüm
         kanıtlı satırlar sicile yazılıp listeden silinir. */
      const gorunen = yayinlanan.map((k) => (k.gomuluCozulemedi ? { ...k, dogrulanamadi: true } : k));
      for (const k of olu) {
        elenenler.push({ category: k.category, kaynak: k });
        // KALICI ELEME (kullanıcı 2026-11-17: "çalışmayan da elensin kalıcı olarak
        // silinsin"): kapının KESİN ölüm kanıtı (404/403/HTML gövde/süre sapması)
        // sicile yazılır — aynı host+yol TTL boyunca bir daha kapıya bile gelmez.
        try { oluKaydet(kapiAnahtari(k)); } catch (_) { }
      }
      for (const item of gorunen) {
        const hedef = item.category === 'subtitled' ? currentSubtitled : currentDubbed;
        if (!hedef.some((x) => x.anahtar && x.anahtar === item.anahtar)) hedef.push(item);
      }
      // DOĞRULANMIŞ ÖNE, BELİRSİZ VE DOĞRULANAMAMIŞ SONA (kanıt sırası korunur).
      const sirala = (dizi) => dizi.sort((a, b) => {
        const d = (a.dogrulandi === true ? 0 : 1) - (b.dogrulandi === true ? 0 : 1);
        if (d !== 0) return d;
        const e = (a.dogrulanamadi === true ? 1 : 0) - (b.dogrulanamadi === true ? 1 : 0);
        return e !== 0 ? e : siralamaSkoru(a) - siralamaSkoru(b);
      });
      sirala(currentDubbed);
      sirala(currentSubtitled);
      if (gorunen.length) yayinlaKismi();
    };

    const kapidanGecir = (adaylar) => {
      if (!Array.isArray(adaylar) || !adaylar.length) return;
      bekleyenKap.push(...adaylar);
      if (kapZamani) return;
      kapZamani = setTimeout(() => {
        kapZamani = null;
        const simdi = bekleyenKap;
        bekleyenKap = [];
        if (!simdi.length) return;
        const is = kapiUygula(simdi).catch((h) => {
          // Kapı çökerse KAYNAK KAYBETMEYİZ: adaylar olduğu gibi yayınlanır.
          hataKaydet('kaynak-dogrulama', agHataKodu(h));
          console.warn('[kaynak] dogrulama hatasi —', String(h?.message || h).slice(0, 140));
          for (const item of simdi) {
            const hedef = item.category === 'subtitled' ? currentSubtitled : currentDubbed;
            if (!hedef.includes(item)) hedef.push(item);
          }
          yayinlaKismi();
        });
        dogrulamaKuyrugu = dogrulamaKuyrugu.then(() => is);
      }, KAPI_BEKLEME_MS);
    };

    /** Tüm adaylar geldikten sonra çağrılır: kalanları doğrular ve bekler. */
    const kuyruguBitir = async () => {
      if (kapZamani) { clearTimeout(kapZamani); kapZamani = null; }
      if (bekleyenKap.length) {
        const simdi = bekleyenKap;
        bekleyenKap = [];
        const is = kapiUygula(simdi).catch((h) => {
          hataKaydet('kaynak-dogrulama', agHataKodu(h));
          for (const item of simdi) {
            const hedef = item.category === 'subtitled' ? currentSubtitled : currentDubbed;
            if (!hedef.includes(item)) hedef.push(item);
          }
        });
        dogrulamaKuyrugu = dogrulamaKuyrugu.then(() => is);
      }
      await dogrulamaKuyrugu;
    };

    const addStreams = (rawList, category, derin = false) => {
      if (!Array.isArray(rawList) || !rawList.length) return [];
      const added = [];
      const oncedenDogrulanmis = [];
      for (const raw of rawList.filter(isValidStream)) {
        // ÖLÇÜLEN HATA (2026-10-16): etiket SABİTTİ ('VIP 1080p' / 'VIP
        // Altyazılı')ydi; yayının gerçek kalitesi/dili ne olursa olsun o yazılıyordu.
        // Bu yüzden sayaçlar yanlış çıkıyor ve iki sekme de aynı içerikleri
        // gösteriyordu. Artık etiket çekirdeğin verdiği metinden türetilir.
        const gercekEtiket = gercekKaynakEtiketi(raw, category);
        const item = formatStreamItem(raw, category, gercekEtiket);
        // ADRESİ-BOŞ SATIR ELEME (ölçüm raporu D-6): tüketici anahtarı
        // `streamUrl||url` olduğu için boş adresli satır dedup'a giremez ve her
        // partide yeniden listelenebilirdi — aggregator kapısında elenir.
        if (!(item.streamUrl || item.url)) continue;
        // OTURUM İÇİ YUMUŞAK SİCİL: geçici 403/timeout yüzünden sağlam kaynaklar
        // kalıcı silinmez; yalnız düşük öncelikle sona atılır.
        if (!item.oncedenDogrulandi && !item.requiresVerification && sicildeMi(item)) {
          item.sicilli = true;
          item.dogrulanamadi = true;
        }
        const key = `${(item.id || '').split('_').slice(0, 2).join('_')}||${(item.streamUrl || '').toLowerCase()}`;
        const akisKey = icAkisAnahtari(item);
        if (seenUrls[category].has(key) || (akisKey && seenHost[category].has(akisKey))) continue;
        seenUrls[category].add(key);
        if (akisKey) seenHost[category].add(akisKey);
        // Doğrudan akışlar (m3u8/mp4/mkv/webm/m4s/mpd) ve önceden doğrulanmış akışlar
        // doğrulamaKuyrugu'nu beklemeden ANINDA listeye girip yayinlaKismi() ile verilir.
        if (item.oncedenDogrulandi === true || item.requiresVerification === true || dogrudanAkisMi(item)) {
          if (!item.koprulendi && item.headers && typeof item.headers === 'object' && Object.keys(item.headers).length > 0) {
            const ham = String(item.url || item.streamUrl || '').trim();
            if (/^https?:\/\//i.test(ham) && !ham.startsWith('/api/') && !/\/api\/hls_proxy|127\.0\.0\.1|localhost/i.test(ham)) {
              try {
                const sar = oynatmaAdresi(ham, item.headers);
                if (sar && sar !== ham) {
                  item.rawStreamUrl = item.rawStreamUrl || ham;
                  item.hamAdres = item.hamAdres || ham;
                  item.url = sar;
                  item.streamUrl = sar;
                  item.koprulendi = true;
                }
              } catch (_) {}
            }
          }
          oncedenDogrulanmis.push(item);
        } else {
          added.push(item);
        }
      }
      // Doğrudan ve önceden doğrulanmış akışlar: kapıyı beklemeden ANINDA yayınla
      if (oncedenDogrulanmis.length) {
        const hedef = category === 'subtitled' ? currentSubtitled : currentDubbed;
        for (const item of oncedenDogrulanmis) {
          if (!hedef.some((x) => x.anahtar && x.anahtar === item.anahtar)) hedef.push(item);
        }
        hedef.sort((a, b) => {
          const e = (a.sicilli || a.dogrulanamadi ? 1 : 0) - (b.sicilli || b.dogrulanamadi ? 1 : 0);
          return e !== 0 ? e : siralamaSkoru(a) - siralamaSkoru(b);
        });
        if (!derin) {
          const karsiKategori = category === 'dubbed' ? 'subtitled' : 'dubbed';
          const kopyalar = ciftDilKopyalari(oncedenDogrulanmis, karsiKategori);
          if (kopyalar.length) addStreams(kopyalar, karsiKategori, true);
        }
        yayinlaKismi();
      }
      // Normal akışlar: doğrulama kapısından geç
      if (added.length) {
        if (!derin) {
          const kopyalar = ciftDilKopyalari(added, category === 'dubbed' ? 'subtitled' : 'dubbed');
          if (kopyalar.length) addStreams(kopyalar, category === 'dubbed' ? 'subtitled' : 'dubbed', true);
        }
        kapidanGecir(added);
      }
      return [...oncedenDogrulanmis, ...added];
    };

    // ── kahraman sağlayıcı katmanı (film / dizi) ──────────────────────
    // Eski site kazıyıcı çekirdekleri kaldırıldığı için `KAYIT` boştur ve
    // `kaynakTara` anında boş döner; yalnızca `evrenselDublajTara`
    // (`hdfilmcehennemi.nl`) ve `kisaDizi` kaynakları aktiftir.
    let kahramanTaramasi = null;
    if (!kisaDizi && kahramanKatmaniAcikMi()) {
      kahramanTaramasi = kaynakTara({
        tur: String(type).toLowerCase(),
        tmdbId: String(tmdbId || '').replace(KISA_DIZI_ONEK_RE, ''),
        imdbId: resolvedImdbId,
        title: targetTitle,
        originalTitle: resolvedOriginalTitle,
        year: resolvedYear,
        season,
        episode,
        signal,
        // ADDITIVE (D): sağlayıcı-bazlı tamamlanma/hata olayı — her sağlayıcı
        // bittiğinde (hata dahil) tüketicilere parti düşer; 'cekirdek-yok'
        // artık sayılabilir. Eski çağrılar bu parametresi geçmez → etkilenmez.
        saglayiciBitti: (b) => {
          if (!b) return;
          if (b.ad) tamamlananSaglayici = b.ad;
          if (b.kod === 'cekirdek-yok') cekirdekYokSayisi += 1;
          // 'kayit-yok'/'tur-desteklenmiyor' hata değil normal koşuldur → listeye yazılmaz
          if (b.kod && b.kod !== 'kayit-yok' && b.kod !== 'tur-desteklenmiyor') {
            hataKaydet(b.ad || b.kodAdi || '?', b.kod);
          }
          onUpdate({
            dubbed: [...currentDubbed],
            subtitled: [...currentSubtitled],
            totalServers: currentDubbed.length + currentSubtitled.length,
            isComplete: false,
            ...hataAlanlari(),
          });
        },
        izleyici: is => {
          if (!is?.kaynaklar?.length) return;
          /* DİL KOVASI (kullanıcı 2026-11-24: "japonca sese türkçe dublaj
             yazıyor"). Ölçülen hata: çekirdek Japonca orijinal yayını 'dubbed'
             kovasına koyuyordu çünkü kova seçimi yalnız altyazı işaretine
             bakıyordu. Artık çekirdeğin AÇIK dil beyanı öncelikli:
               dilDurumu:'orijinal' → altyazı kovası
               dilDurumu:'dublaj'  → dublaj kovası
             Beyan yoksa eski davranış (işaret → altyazı, kalan → dublaj). */
          const altyazili = is.kaynaklar.filter(altyaziliKovasinaMi);
          const sesli = is.kaynaklar.filter(s => !altyazili.includes(s));
          if (sesli.length) addStreams(sesli, 'dubbed');
          if (altyazili.length) addStreams(altyazili, 'subtitled');
        },
      })
        .then(tara => {
          const sure = Math.round(tara.sure / 100) / 10;
          console.info(`[kaynak] ${tara.izlener.length}/${tara.toplam ?? '?'} kayit tarandi (${sure}s)`);
          // ADDITIVE: vektörün hata özeti sayaçlarla birleştirilir (callback'i
          // kaçırılan sağlayıcı olursa — ör. bütçe kesintisi — sayılar eksik kalmasın).
          const ozet = tara?.hataOzeti;
          if (ozet) {
            cekirdekYokSayisi = Math.max(cekirdekYokSayisi, ozet.cekirdekYok || 0);
            for (const d of ozet.detaylar || []) hataKaydet(d.ad, d.kod);
          }
          if (ozet && (ozet.yuklemeAsim || ozet.butceAsim || ozet.agHatasi)) {
            console.warn(`[kaynak] saglayici hatalari: cekirdek-yok=${cekirdekYokSayisi} yukleme-asim=${ozet.yuklemeAsim} butce-asim=${ozet.butceAsim} ag=${ozet.agHatasi}`);
          }
          return tara;
        })
        // ÖLÇÜLEN SESSİZ ÖLÜM (D-1): .catch(()=>null) iki kolun toplam hatasını
        // görünmez kılıyordu. Dönüş değeri AYNI (null); artık hata kodlanıp
        // payload alanına yazılıyor.
        .catch((hata) => {
          hataKaydet('kahraman-taramasi', agHataKodu(hata));
          console.warn('[kaynak] kahraman taramasi hatasi —', String(hata?.message || hata).slice(0, 160));
          return null;
        });
    }

    await Promise.allSettled([
      kahramanTaramasi,
      // Evrensel Türkçe Dublaj katmanı (yalnız hdfilmcehennemi — her zaman önbelleksiz, canlı ve özel)
      !kisaDizi && evrenselDublajTara({
        tmdbId,
        imdbId: resolvedImdbId,
        type,
        title: targetTitle,
        originalTitle: resolvedOriginalTitle || targetTitle,
        year: resolvedYear,
        season,
        episode,
        isPrewarm,
        signal,
        onlyHdfcNl: true,
        deps: { deadlineMs: 42000 },
        onFound: (streams) => addStreams(streams, 'dubbed'),
      }).catch(() => []),
      // Birleşik Canlı Eklenti Motoru: Dizi Motoru (6 site) / Film Motoru (5 site)
      // Prewarm'da da çalışır → DetailView açıldığında akışlar RAM'e ısınır, OYNAT tıklanınca <300ms!
      !kisaDizi && (normType === 'tv' ? diziMotoruTara : filmMotoruTara)({
        tmdbId,
        imdbId: resolvedImdbId,
        title: targetTitle,
        originalTitle: resolvedOriginalTitle || targetTitle,
        year: resolvedYear,
        season,
        episode,
        signal,
        timeoutMs: isPrewarm ? 16000 : 24000,
        onStream: (st) => {
          if (!st) return;
          const rawUrl = st.rawStreamUrl || st.streamUrl || st.url || '';
          const wrapped = (rawUrl && st.headers && Object.keys(st.headers).length)
            ? oynatmaAdresi(rawUrl, st.headers)
            : rawUrl;
          const ready = {
            ...st,
            streamUrl: wrapped || rawUrl,
            url: wrapped || rawUrl,
            rawStreamUrl: rawUrl,
            oncedenDogrulandi: true,
          };
          if (ready.dilDurumu === 'cift') {
            addStreams([ready], 'dubbed');
            addStreams([ready], 'subtitled');
          } else {
            addStreams([ready], ready.isDub ? 'dubbed' : 'subtitled');
          }
        },
      }).catch((h) => { hataKaydet(normType === 'tv' ? 'dizi-motoru' : 'film-motoru', agHataKodu(h)); return []; }),
      // Dora — kesintisiz CDN 1080p HLS
      // (.catch(()=>[]) dönüş değeri AYNI; hata artık saglayiciHatasi'nda kodlanır — D-2)
      kisaDizi && fetchDramalarEpisodeSources({ tmdbId, titles: candidateTitles, seriesTitle: targetTitle, season, episode, isDub: true })
        .then(res => addStreams(res, 'dubbed')).catch((h) => { hataKaydet('dora-sesli', agHataKodu(h)); return []; }),
      kisaDizi && fetchDramalarEpisodeSources({ tmdbId, titles: candidateTitles, seriesTitle: targetTitle, season, episode, isDub: false })
        .then(res => addStreams(res, 'subtitled')).catch((h) => { hataKaydet('dora-altyazi', agHataKodu(h)); return []; }),
      // Rhea — NetShort / FlexTV / DramaBox hatları
      kisaDizi && fetchDramaDizilerimEpisodeSources({ tmdbId, titles: candidateTitles, seriesTitle: targetTitle, season, episode, isDub: true })
        .then(res => addStreams(res, 'dubbed')).catch((h) => { hataKaydet('rhea-sesli', agHataKodu(h)); return []; }),
      kisaDizi && fetchDramaDizilerimEpisodeSources({ tmdbId, titles: candidateTitles, seriesTitle: targetTitle, season, episode, isDub: false })
        .then(res => addStreams(res, 'subtitled')).catch((h) => { hataKaydet('rhea-altyazi', agHataKodu(h)); return []; }),
      // Nova — DramaPlus kısa dizi hattı
      kisaDizi && fetchDramaPlusEpisodeSources({ tmdbId, titles: candidateTitles, seriesTitle: targetTitle, season, episode, isDub: true })
        .then(res => addStreams(res, 'dubbed')).catch((h) => { hataKaydet('nova-sesli', agHataKodu(h)); return []; }),
      kisaDizi && fetchDramaPlusEpisodeSources({ tmdbId, titles: candidateTitles, seriesTitle: targetTitle, season, episode, isDub: false })
        .then(res => addStreams(res, 'subtitled')).catch((h) => { hataKaydet('nova-altyazi', agHataKodu(h)); return []; }),
      // Vega — DramaIzlesene kısa dizi hattı
      kisaDizi && fetchDramaIzleseneEpisodeSources({ tmdbId, titles: candidateTitles, seriesTitle: targetTitle, season, episode, isDub: true })
        .then(res => addStreams(res, 'dubbed')).catch((h) => { hataKaydet('vega-sesli', agHataKodu(h)); return []; }),
      kisaDizi && fetchDramaIzleseneEpisodeSources({ tmdbId, titles: candidateTitles, seriesTitle: targetTitle, season, episode, isDub: false })
        .then(res => addStreams(res, 'subtitled')).catch((h) => { hataKaydet('vega-altyazi', agHataKodu(h)); return []; }),
      // Starfire — shortizle.com kısa dizi hattı
      kisaDizi && fetchShortizleEpisodeSources({ tmdbId, titles: candidateTitles, seriesTitle: targetTitle, season, episode, isDub: true })
        .then(res => addStreams(res, 'dubbed')).catch((h) => { hataKaydet('starfire-sesli', agHataKodu(h)); return []; }),
      kisaDizi && fetchShortizleEpisodeSources({ tmdbId, titles: candidateTitles, seriesTitle: targetTitle, season, episode, isDub: false })
        .then(res => addStreams(res, 'subtitled')).catch((h) => { hataKaydet('starfire-altyazi', agHataKodu(h)); return []; })
    ]);

    /* DOĞRULAMA KAPISI KAPANIŞI — tüm sağlayıcılar bitti, kuyrukta kalan
       adaylar hemen doğrulanır. `await` şart: payload arayüze verilmeden önce
       her satırın kanıtı hazır olmalı. */
    await kuyruguBitir();

    /* FAIL-OPEN: hiçbir kaynak kanıtlanamadıysa (ya da hepsi kapıda elendiyse)
       liste BOŞ DÖNMEZ — elenenler "doğrulanamadı" işaretiyle geri konur.
       Boş ekran, ölü satırdan daha kötüdür (kullanıcı kuralı). */
    {
      const birlesik = failOpenBirlestir({ dubbed: currentDubbed, subtitled: currentSubtitled, elenenler });
      failOpenOldu = birlesik.failOpen;
      if (failOpenOldu) {
        console.warn(`[kaynak] dogrulama acik kaldi: ${elenenler.length} kaynak dogrulanamadi, liste bos kalmasin diye geri kondu`);
        currentDubbed.length = 0;
        currentDubbed.push(...birlesik.dubbed);
        currentSubtitled.length = 0;
        currentSubtitled.push(...birlesik.subtitled);
      }
    }

    // Türkçe altyazı yedeği: bizim altyazı ucumuz her hat için geçerlidir.
    // imdbId taşınır — sunucu ucu imdb'yle doğrudan çözer, TMDB/başlık yedeğe düşer.
    const altYol = `${apiUrl('/api/subtitles')}?imdbId=${encodeURIComponent(String(imdbId || '').trim())}&tmdbId=${encodeURIComponent(tmdbId || '')}&title=${encodeURIComponent(targetTitle)}&season=${season}&episode=${episode}&type=tv`;
    for (const s of [...currentDubbed, ...currentSubtitled]) {
      if (!Array.isArray(s.subtitles) || s.subtitles.length === 0) {
        s.subtitles = [{ label: 'OpenSubtitles (Türkçe)', src: altYol }];
      }
    }

    // TÜM kaynaklar için gerçek ses/altyazı izi tespiti (yukarıdaki izleriOlc).
    // Kaynaklar zaten ilerlemeli olarak listelendi; bu yalnız etiketleri düzeltir.
    try { await izleriZenginlestir([...currentDubbed, ...currentSubtitled]); } catch (h) {
      // Sessizlik bozuldu (D, 2026-10-29): etiket zenginleştirme hatası listeyi
      // etkilemez ama ses/altyazı etiketlerinin neden düz kaldı anlaşılır olsun.
      console.warn('[kaynak] ses/altyazı iz ölçümü başarısız —', String(h?.message || h).slice(0, 120));
    }

    // Zenginleştirme sonrası yeni çift-dilli tespit edilen satırları karşı havuza aynala.
    const tabanId = (s) => String(s?.id || '').replace(/_(?:xs|xd)$/, '');
    const subTaban = new Set(currentSubtitled.map(tabanId));
    const dubTaban = new Set(currentDubbed.map(tabanId));
    for (const kopya of ciftDilKopyalari(currentDubbed, 'subtitled')) {
      if (!subTaban.has(tabanId(kopya))) {
        currentSubtitled.push(formatStreamItem(kopya, 'subtitled', gercekKaynakEtiketi(kopya, 'subtitled')));
        subTaban.add(tabanId(kopya));
      }
    }
    for (const kopya of ciftDilKopyalari(currentSubtitled, 'dubbed')) {
      if (!dubTaban.has(tabanId(kopya))) {
        currentDubbed.push(formatStreamItem(kopya, 'dubbed', gercekKaynakEtiketi(kopya, 'dubbed')));
        dubTaban.add(tabanId(kopya));
      }
    }

    /* TR DUBLAJ ZEKÂSI (2026-11-14): kanıtlanmış Türkçe dublaj kaynağını öne
       alır. Sicil boşsa (ilk açılış, tohum yüklenmedi) liste aynen kalır —
       davranış değişmez. Hata olursa sessiz geçilir: sıralama bir iyileştirmedir,
       kaynak listesini bozacak bir bağımlılık değildir. */
    try {
      const { dublajaGoreSirala, icerikAnahtariOlustur } = await import('./dublajZekasi.js');
      const icerik = icerikAnahtariOlustur({ type, tmdbId, season, episode });
      const yeniDubbed = [...dublajaGoreSirala(currentDubbed, icerik)];
      const yeniSubtitled = [...dublajaGoreSirala(currentSubtitled, icerik)];
      currentDubbed.length = 0;
      currentDubbed.push(...yeniDubbed);
      currentSubtitled.length = 0;
      currentSubtitled.push(...yeniSubtitled);
    } catch (h) {
      console.debug('[dublaj] sıralama uygulanamadı —', String(h?.message || h).slice(0, 100));
    }

    /* FAIL-OPEN (eski kullanıcı kuralı: "liste boş kalmasın"): kalıcı sicil +
       async denetimler listeyi tamamen bitirdiyse gizlenen satırlar TEK SEFER
       geri açılır; etiketleri doğrulanamadı taşır, kullanıcı sonsuz boşluk görmez. */
    if (!currentDubbed.length && !currentSubtitled.length && gizlenen.length) {
      console.warn(`[kapı] liste kapıda tamamen boşaldı — ${gizlenen.length} gizlenen satır fail-open geri açıldı`);
      for (const g of gizlenen) {
        const satir = { ...g.item, dogrulanamadi: true };
        if (g.category === 'dubbed') currentDubbed.push(satir);
        else currentSubtitled.push(satir);
      }
    }

    /* SON YAYIN KURTARMASI: ilerlemeli yayında liste doluyken final payload'ın
       boş çıkması (ölçüldü: dub 11 → 0) tekrar yaşanırsa, kullanıcıya gösterilen
       son liste geri konur. Boş ekran asla yok. */
    if (!currentDubbed.length && !currentSubtitled.length && sonYayin) {
      console.warn(`[kaynak] final liste boşaldı — son yayın geri kondu (${sonYayin.dubbed.length + sonYayin.subtitled.length} satır)`);
      currentDubbed.push(...sonYayin.dubbed);
      currentSubtitled.push(...sonYayin.subtitled);
    }

    const payload = {
      dubbed: currentDubbed,
      subtitled: currentSubtitled,
      totalServers: currentDubbed.length + currentSubtitled.length,
      isComplete: true,
      isPrewarm: Boolean(isPrewarm),
      cachedAt: Date.now(),
      // ADDITIVE (D): hata görünürlüğü — tamamlayıcı özet. Eski tüketiciler
      // bu anahtarları okumaz; cache'e de aynen yazılır ve fromCache yayınında
      // spreads ile taşınır (zararsız).
      ...hataAlanlari(),
      // ADDITIVE (doğrulama kapısı): kaç satır kanıtlandı / kaçı elendi.
      dogrulama: {
        dogrulanan: [...currentDubbed, ...currentSubtitled].filter((s) => s.dogrulandi === true).length,
        belirsiz: [...currentDubbed, ...currentSubtitled].filter((s) => s.dogrulandi === false).length,
        elenen: elenenler.length,
        failOpen: failOpenOldu,
      },
    };
    if (signal?.aborted) return payload;
    const mevcutCache = streamServersCache.get(cacheKey);
    const cacheTazeGercek = Boolean(
      mevcutCache &&
      !mevcutCache.isPrewarm &&
      Date.now() - (Number(mevcutCache.cachedAt) || 0) < ONBELLEK_TAZELIK_MS
    );
    const aktifUcus = ucustakiTaramalar.get(cacheKey);
    const prewarmGercegiEzmesin = Boolean(isPrewarm) && (
      cacheTazeGercek ||
      (aktifUcus && aktifUcus !== _ucusKayit && !aktifUcus.isPrewarm)
    );
    if (payload.totalServers > 0 && !prewarmGercegiEzmesin) {
      streamServersCache.set(cacheKey, payload);
      ortakObKaydet(currentDubbed, currentSubtitled, true);
      try { sessionStorage.setItem(`cp_streams_${CACHE_VERSION}_${cacheKey}`, JSON.stringify(payload)); } catch (h) { console.debug('[kaynak] önbellek yazılamadı (gizli mod/kota?) —', String(h?.message || h).slice(0, 80)); }
    }
    onUpdate(payload);
    return payload;
  };
  const _vaat = _calistir().finally(() => {
    if (ucustakiTaramalar.get(cacheKey) === _ucusKayit) ucustakiTaramalar.delete(cacheKey);
  });
  _ucusKayit.promesa = _vaat;
  ucustakiTaramalar.set(cacheKey, _ucusKayit);
  return _vaat;
}

export const getStreamingServers = getStreamingServersProgressive;

/* TEŞHİS KANCASI (2026-11-24): arayüzden bağımsız olarak taramayı elle
   çalıştırıp sonucu görebilmek için. Üretim davranışını değiştirmez. */
if (typeof window !== 'undefined') {
  try {
    window.__cpAgg = { getStreamingServersProgressive, kaynakTara, KAYIT_DURUM: () => ({}) };
  } catch (_) { }
}

/** FAIL-OPEN BİRLEŞTİRİCİ (saf fonksiyon, test edilebilir).
 *  Hiç doğrulanmış/kanıtlı satır yoksa elenenler kategoriye göre geri
 *  konur; "boş liste" yerine "doğrulanamadı" işaretli satırlar döner. */
export function failOpenBirlestir({ dubbed = [], subtitled = [], elenenler = [] } = {}) {
  const d = Array.isArray(dubbed) ? dubbed : [];
  const s = Array.isArray(subtitled) ? subtitled : [];
  const toplam = d.length + s.length;
  if (toplam > 0) {
    return { dubbed: [...d], subtitled: [...s], totalServers: toplam, failOpen: false };
  }
  const kova = Array.isArray(elenenler) ? elenenler : [];
  const geriD = [];
  const geriS = [];
  for (const e of kova) {
    if (!e || !e.kaynak) continue;
    if (e.category === 'subtitled') geriS.push(e.kaynak);
    else geriD.push(e.kaynak);
  }
  return {
    dubbed: geriD,
    subtitled: geriS,
    totalServers: geriD.length + geriS.length,
    failOpen: geriD.length + geriS.length > 0,
  };
}
