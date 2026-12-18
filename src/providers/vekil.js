/* ==========================================================================
   CinePulse Studio — sağlayıcı VEKİLİ (adapter)
   --------------------------------------------------------------------------
   Çekirdekler kendi yayın alan adını çalışma anında ister ve `fetch()` ile
   kendi isteklerini yapar. Bu katman üç işi görür:

     1) FETCH KÖPRÜSÜ — tarayıcı/WebView'da çapraz kökenli istekler CORS'a
        takılır. Çekirdeklerin `fetch` çağrıları `/api/proxy` üzerinden
        geçirilir (Vercel yönlendirici + masaüstü sidecar bunu zaten
        uygular). Alan listesi isteği ise `alanlar.js` sabit haritasından
        yanıtlanır — uzak listeye bağımlılık kalmaz. Böylece çekirdek
        dosyalarına DOKUNULMAZ.

     2) TİKLİ MEKANİZMA — her çekirdek kendini `globalThis.getStreams`
        üzerinden kaydeder. 43 çekirdek birbirinin üzerine yazmasın diye
        "yükle → yakala → eski haline koy" adımı TEK KUŞAKTA (seri)
        yapılır; asıl tarama paraleldir.

     3) SÖZLEŞME — ham `{name,title,url,quality,format,headers}` dizisi,
        CinePulse'in `{id,displayName,streamUrl,quality,headers,source}`
        biçimine çevrilir ve PROJE KURALLARI uygulanır:
          - gerçek site adı ASLA görünmez (yalnız yıldız kod adı)
          - yalnız DOĞRUDAN yayın (m3u8/mp4/mkv/webm/m4s/mpd); iframe elenir
          - tek sağlayıcı 30 sn bütçeyi AŞAMAZ
   ========================================================================== */

import { KAYIT, turDestekler, durumAyarla, TEK_KAYNAK_MODU } from './kayit.js';
import {
  alanYaniti, alanListesiIstegiMi, canliAlanlariYenile,
  gerektigindeYenile, alanYedekAdresleri, alanYedekOnayla, ALAN_OMUR_MS,
} from './alanlar.js';
import { otaPaketiGerektigindeYenile } from './uzakPaket.js';
import { ensureChallengeCookies, fetchTextWithSession, looksLikeChallenge } from '../services/platform/androidChallengeSolver.js';

/* CANLI ALAN ADI TAZELEME (nuvioaddons dersi): domain'ler koda gömülü
   kalmasın; ortak listeden çekilip üzerine yazılsın. Site taşındığında
   uygulama kendini düzeltir. Ağ yoksa sessizce sabit harita kalır.

   DAYANIKLILIK (2026-11-13, kullanıcı: "site tamamen çökmediği sürece
   kaynaklar asla bozulmasın"): açılışta TEK tazeleme yetmiyordu — uygulama
   saatlerce açık kalıyor ve aynalar gece değişebiliyor. (a) 6 saatte bir
   periyodik tazeleme, (b) köprü art arda ağ hatası görünce on-demand tazeleme
   (alanlar.js gerektigindeYenile: tek uçuş + 5 dk cooldown), (c) çevrimdışı
   başlangıçta localStorage'daki son iyi harita zaten uygulanıyor. */
if (KAYIT.size > 0 && typeof fetch === 'function' && typeof window !== 'undefined') {
  // ÖLÇÜLEN SESSİZLİK (D, 2026-10-29): tazeleme hatası tamamıyla yutuluyordu;
  // alan adı taşındığında uygulamanın kendini düzeltip düzeltmediği hiç
  // bilinmiyordu. Yumuşak sinyal: tek satır uyarı, taramayı etkilemez.
  setTimeout(() => {
    try { canliAlanlariYenile(undefined, { aktifKodlar: new Set(KAYIT.keys()) }); } catch (h) { console.warn('[kahraman] canlı alan adı tazeleme çağrısı başarısız —', String(h?.message || h).slice(0, 120)); }
    try { otaPaketiGerektigindeYenile({ minAralikMs: ALAN_OMUR_MS, onAlanGuncelle: (kod, bilgi) => { if (bilgi?.primary) alanYedekOnayla(kod, bilgi.primary); } }); } catch (_) {}
  }, 1500);
  try {
    const zamanlayici = setInterval(() => {
      try { gerektigindeYenile(undefined, { minAralikMs: ALAN_OMUR_MS, aktifKodlar: new Set(KAYIT.keys()) }); }
      catch (h) { console.warn('[kahraman] periyodik alan tazeleme başarısız —', String(h?.message || h).slice(0, 120)); }
    }, ALAN_OMUR_MS);
    // Node testlerine sızmayı önle: tarayıcıda interval uygulama ömrü boyunca kalır.
    if (zamanlayici && typeof zamanlayici.unref === 'function') zamanlayici.unref();
  } catch (_) { /* zamanlayıcı yok → periyodik tazeleme devre dışı */ }
}
import { apiUrl, publicApiUrl, isNativeCapacitor } from '../services/altyapi/apiOrigin.js';

/**
 * Toplam tarama bütçesi.
 *
 * Cihaz ölçümü (40 kayıt, gerçek ağ, CORS köprüsü üzerinden): gerçek bir kazı
 * sağlayıcı başına 10-40 sn sürüyor (çok adımlı: IMDb id → alan adı → sayfa →
 * yayın). Eski 30 sn'lik tavan, 40 kayıttan yalnız ~12'sinin bitmesine
 * yetiyordu → her içerikte 7-8 kaynak görünüyor, KALAN 31 KAYIT HİÇ
 * DENEMEDEN kesiliyordu. Yani "kaynak az" sorunu kaynakların bozuk olması
 * değil, bizim süre tanımımızdı.
 *
 * Tarama İLERLEMELİDİR (`izleyici` geri çağrısı): ilk kaynaklar birkaç saniyede
 * listeye düşer, uzun bütçe kullanıcıyı bekletmez; liste arka planda büyür.
 */
// BÜTÇE YOK (kullanıcı 2026-10-29: "bütçe falan koyma, gelen gelsin"):
// tarama bittiği yerde biter, süre kesmesi yok. "Gelen gelsin" = hiçbir
// sağlayıcı süre dolduğu için atlanmaz.
export const BUTCE_MS = 600_000; // setTimeout 2^31 sınırı: MAX_SAFE_INTEGER anında tetiklenip taramayı öldürüyordu

/**
 * Eşzamanlı sağlayıcı üst sınırı (Nuvio'nun sabit thread havuzunun karşılığı).
 *
 * Neden havuz: 43 çekirdeği aynı anda ateşlemek masaüstünde çalışıyor ama
 * telefonda aynı WebView yığınına 43 ağır modül + 43'lük ağ isteği birden
 * biniyor (ölçülen tepe: 60 → 379 MB) ve arayüz buton beklerken kilitli kalıyor.
 * Havuz hem bellek zirvesini hem eşzamanlı istek sayısını sabit tutar; sırayla
 * yüklemekten farkı, işlerin SÜRDÜRÜLEN bir sınır içinde akmasıdır.
 */
export const HAVUZ_BOYU = 10;

/**
 * Sabit boyutlu iş havuzu. `gorevler` dizisini en fazla `boy` eşzamanlı çalıştırır;
 * bir görevin hatası diğerlerini durdurmaz, `biraktı()` doğrulursa kalan görevler
 * başlatılmadan çıkılır. Sonuç, girdi sırasını koruyan bir dizidir.
 *
 * @param {Array<() => Promise<any>>} gorevler
 * @param {number} [boy]
 * @param {() => boolean} [birakti]
 */
export async function havuzIslet(gorevler, boy = HAVUZ_BOYU, birakti = () => false) {
  const liste = Array.isArray(gorevler) ? gorevler : [];
  const sonuclar = new Array(liste.length);
  let sira = 0;
  const isci = async () => {
    while (sira < liste.length) {
      if (birakti()) return;
      const i = sira++;
      try {
        sonuclar[i] = { tamam: true, deger: await liste[i]() };
      } catch (hata) {
        sonuclar[i] = { tamam: false, hata };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(boy || 1, liste.length)) }, isci));
  return sonuclar;
}

/** Kahraman kodu biçimi: 'Spider-Man' gibi — tire ve kesme izinli. */
export const KOD_ADI = /^[A-Z][A-Za-z0-9'\u2019-]{1,30}$/;

/** Tek bir kaydın aşamayacağı süre. Toplam bütçeden AYRI tutulur: eskiden
 *  her kayda toplam bütçe (30 sn) veriliyordu, bu yüzden tek ağır kazıcı
 *  tüm taramanın payını yiyebiliyordu. */
// SAĞLAYICI TAVANI: 35 sn — çok adımlı çekirdeklere yeter, ama takılan
// tek çekirdek tüm işçi slotunu 2 dakika kilitleyip diğerlerini engellemez.
export const SAĞLAYICI_TAVANI_MS = 35_000;

/* YAVAŞ AĞ (2026-10-18): ağ çok yavaşken (RTT 1.4–4 sn) sabit 15 sn tavan ve
   4 sn'lik çekirdek istekleri yetmiyordu → kaynak sayısı 30'dan 5'e düşüyordu.
   Yavaş modda tavanlar büyür (agHizi.js `window.__cpYavasAg` işaretini kurar). */
function yavasAgda() {
  try { return typeof window !== 'undefined' && window.__cpYavasAg === true; } catch (_) { return false; }
}
export function saglayiciTavani() { return yavasAgda() ? 45_000 : SAĞLAYICI_TAVANI_MS; }
// Yavaş ağda TOPLAM bütçe KÜÇÜLTÜLMEZ (kullanıcı 2026-10-29: "bütçe falan
// koyma, gelen gelsin"): eskiden yavaş mod 180 sn'ye iniyordu — yani yavaş
// ağ, hızlı ağdan (600 sn) DAHA AZ pay alıyordu; 2026-10-18 düzeltmesinin
// (yavaşta tavanlar büyür) tersiydi. Yavaş ağı telafi eden şey kayıt başına
// tavandır (45 sn), toplam kesinti değil.
export function taramaButcesi() { return BUTCE_MS; }

/** Doğrudan yayın deseni — iframe/gömülü oynatıcı bu desene uymaz. */
export const DOGRUDAN_YAYIN = /\.(m3u8|mp4|mkv|webm|m4s|mpd)([?&#]|$)/i;

/* WebView'in (Chromium) çözemediği yayınlar: HEVC/H.265. Ölçülen hata:
 * video.error.code 4 "MEDIA_ELEMENT_ERROR: Format error". Yayın listede
 * görünüp oynatılamadığı için kökten elenir. */
export const COZDECEZ_BILINMEYEN = /(?:^|[/_.\-])h?(?:265|evc|hevc)(?:[/_.\-]|$)|hvc1|hev1|dvh1/i;

/* ── 1) FETCH KÖPRÜSÜ ────────────────────────────────────────────────── */

/** Köprüden geçmemesi gerekenler: kendi origin'imiz, data:, blob:. */
function kendiOriginiMi(url) {
  if (!/^https?:\/\//i.test(url)) return true; // göreli/data:/blob: → kendi bağlamımız
  try {
    const taban = apiUrl('');
    // ÖLÇÜLEN HATA (2026-10-16, cihaz): "yol /api/ ile başlıyor" kuralı
    // UZAK sunucuların kendi API'sini de "bizim API'miz" sanıyordu
    // (ör. vidlink.pro/api/b/tv/...). Sonuç: çekirdek köprüye GİRMEDİ, ham
    // gitti ve WebView CORS'ta öldürdü → 45/45 sağlayıcı 0 yayın. Node'da
    // CORS olmadığı için aynı kod çalışıyordu, ölçüm yanıltmıştı.
    // Doğru kural: HOST eşleşmeli; yol aynı olsa bile başka host bizim
    // origin'imiz olamaz ve köprüye girmelidir.
    if (taban) {
      try {
        const t = new URL(taban);
        if (new URL(url).origin === t.origin) return true;
      } catch (_) {
        if (url.startsWith(taban)) return true;
      }
    }
    return false;
  } catch (_) {
    return false;
  }
}

/**
 * ZATEN köprüden geçmiş bir adres mi?
 * Bu kontrol olmadan kopruFetch, kendi ürettiği `/api/proxy?url=…` adresini
 * ikinci kez sarar; her turda `url=` parametresi URL-kodlandığı için adres
 * katlanarak şişer ve belleği bitirir (ölçülen: 4 GB heap, WebView çökmesi).
 */
export function zatenKoprudeMi(url) {
  if (!url || typeof url !== 'string') return false;
  try {
    const tam = /^https?:\/\//i.test(url) ? new URL(url) : null;
    const yol = tam ? tam.pathname : url.split('?')[0];
    const sorgu = tam ? tam.search : (url.includes('?') ? url.slice(url.indexOf('?')) : '');
    return /\/api\/proxy\/?$/i.test(yol) && /[?&]url=/.test(sorgu);
  } catch (_) {
    return false;
  }
}

/** Uzak adresi `/api/proxy` üzerinden geçirir (CORS köprüsü).
 *
 *  Çekirdeğin özel başlıkları (`Cf-Control`, `language`, `site`, `device`,
 *  `Cookie` …) `headers` JSON parametresiyle TAŞINIR; gerçek HTTP başlığı
 *  olarak gönderilmez.
 *
 *  ÖLÇÜLEN HATA (2026-10-16, anizium/Nightwing): Android ağ geçidi
 *  (`NativeMediaGateway`) yalnız `Content-Type,Range,Accept,X-Requested-With`
 *  başlıklarına izin veriyordu. Çekirdek `Cf-Control` gibi özel başlıklar
 *  gönderince tarayıcı CORS ÖN KONTROLÜ (OPTIONS) yapıyor, ön kontrol
 *  düşüyor ve istek HİÇ GÖNDERİLMİYORDU → çekirdek sessizce 0 kaynak
 *  dönüyordu ("Eşleşen anime bulunamadı"). Başlıkları sorgu parametresine
 *  taşımak ön kontrolü tamamen kaldırır; sunucu/ağ geçidi bunları hedefe
 *  gerçek başlık olarak yazar. */
/* ── KATMAN DÜŞÜŞÜ (Eylül 6baa792 paritesi, 2026-11-17) ──────────────────
   Ölçülen sorun: uzaktan istekler TEK katman (`/api/proxy`) gidiyordu. Yerel/
   cihaz köprüsü ya da genel proxy çökünce çekirdek HİÇ yanıt alamıyordu →
   "hiçbir kaynak açılmıyor". Eski kazıyıcılar sırayla 4 katman deniyordu;
   aynı dayanıklılık buraya, TEK yerde taşınır:
     1) yerel/cihaz köprüsü veya mevcut rota (bugünkü davranış, korunur)
     2) doğrudan fetch (yalnız tarayıcıda, cihaz/masaüstü köprüsü yokken)
     3) genel `/api/proxy?url=..&ref=..` (cihazda yerel köprüden FARKLI origin)
     4) CF worker yedeği `?url=` (Eylül adresi, env/global ile ezilebilir)
   Kurallar: her katman ~9 sn, toplam ~20 sn; 4xx yanıtı "uzak gerçekten ölü"
   sayılır ve OLDUĞU GİBİ döner (sonraki katman denenmez); yalnız ağ hatası /
   5xx / zaman aşımı / CORS hatasında sonraki katmana geçilir. Hiçbiri
   başarılı olmazsa throw YOK — boş 502 yanıtı döner. */
export const KATMAN_ZAMAN_ASIMI_MS = 9_000;
export const KOPRU_TOPLAM_BUTCE_MS = 20_000;

/** Eylül 2026'daki çalışan CF worker adresi — tek sabit, ezilebilir. */
const CF_WORKER_VARSAYILAN = 'https://wild-credit-e1ae.cagatayca07.workers.dev';

function cfWorkerTaban() {
  let taban = '';
  try {
    const ortam = typeof import.meta !== 'undefined' ? import.meta.env : null;
    taban = ortam?.VITE_CF_WORKER_PROXY || ortam?.VITE_PROXY_WORKER || '';
  } catch (_) { /* import.meta.env yok (Node) */ }
  if (!taban) {
    try {
      taban = (typeof globalThis !== 'undefined' && globalThis.__CP_CF_WORKER_PROXY) || '';
    } catch (_) { /* global yok */ }
  }
  return String(taban || CF_WORKER_VARSAYILAN).replace(/\/+$/, '');
}

/**
 * Doğrudan katman yalnız CORS'un anlamlı olduğu düz tarayıcıda denenir.
 * Cihaz (Capacitor) ve masaüstünde yerel köprü yetkilidir: doğrudan istek
 * CORS'ta ölürse boşuna gecikme ekler. Node/testte de köprü sözleşmesi korunur.
 */
function dogrudanDenenebilirMi(url) {
  if (!/^https?:\/\//i.test(String(url || ''))) return false;
  if (typeof window === 'undefined') return false;
  try {
    if (window.CinePulseDesktop?.isDesktop === true) return false;
    if (isNativeCapacitor()) return false;
  } catch (_) { return false; }
  // Aynı köken zaten yukarıdaki erken dönüşte ele alındı; burada çapraz köken
  // kalır. Tarayıcı CORS'a izin veriyorsa yanıt gelir, vermiyorsa hızla düşer.
  return true;
}

function kopruYolu(uzakUrl, referer, ekBasliklar) {
  let yol = `/api/proxy?url=${encodeURIComponent(uzakUrl)}`;
  if (referer) yol += `&ref=${encodeURIComponent(referer)}`;
  if (ekBasliklar && Object.keys(ekBasliklar).length) {
    yol += `&headers=${encodeURIComponent(JSON.stringify(ekBasliklar))}`;
  }
  return yol;
}

function kopruAdresi(uzakUrl, referer, ekBasliklar) {
  return apiUrl(kopruYolu(uzakUrl, referer, ekBasliklar));
}

/** Hiçbir katman yanıt veremediğinde dönen boş/hata yanıtı (asla throw yok). */
function bosKopruYaniti() {
  try {
    return new Response('', { status: 502, statusText: 'Kopru katmanlari tukendi' });
  } catch (_) {
    try {
      return {
        ok: false,
        status: 502,
        statusText: 'Kopru katmanlari tukendi',
        headers: new Headers(),
        text: async () => '',
        json: async () => ({}),
      };
    } catch (_) {
      return null;
    }
  }
}

/** 4xx: uzak gerçekten ölü olabilir → zinciri KIR, yanıtı olduğu gibi döndür. */
function kesinYanitMi(cevap) {
  return Boolean(cevap && typeof cevap.status === 'number'
    && cevap.status >= 400 && cevap.status < 500);
}

/** 2xx/3xx: başarılı say, zinciri bitir. */
function basariliYanitMi(cevap) {
  return Boolean(cevap && typeof cevap.status === 'number' && cevap.status < 400);
}

/**
 * Vendor çekirdeklerin kullandığı fetch. Davranış:
 *  - kendi origin'imiz / yerel adresler → dokunulmadan geçer
 *  - çapraz köken → `/api/proxy` üzerinden sunucudan geçer
 *  - `Referer` proxy'ye taşınır (başlık kaynağı olarak); `Origin` düşer
 *    (bazı yayın sunucuları Origin başlığıyla 403 döner)
 */
/**
 * GERÇEK fetch. Modül yüklenirken bir kez bağlanır.
 * Şart: `kaynakCoz`, çekirdek çalışırken `globalThis.fetch`'i köprünün
 * kendisiyle değiştirir. Köprü içinde çıpa `fetch(...)` çağırmak, o anda
 * `kopruFetch`'i çağırmak demektir → sonsuz özyineleme → RangeError → çekirdeğin
 * kendi try/catch'i hatayı yutar → 0 kaynak, 0 ağ isteği, ~1 ms. Belirti olarak
 * "her sağlayıcı boş ama hata da yok"tu.
 */
const YEREL_FETCH = typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function'
  ? globalThis.fetch.bind(globalThis)
  : null;

/* Çağrı anındaki global fetch köprünün kendisi DEĞİLSE onu kullan (test
   sahteleri / başka sarmalayıcılar çalışsın); köprünün kendisiyse modül
   yüklenirken bağladığımız yerel fetch'e düş — aksi hâlde özyineleme olur. */
function gercekFetch() {
  const mevcut = typeof globalThis !== 'undefined' ? globalThis.fetch : null;
  if (typeof mevcut === 'function' && mevcut !== kopruFetch) return mevcut;
  return YEREL_FETCH;
}

/* ── CF challenge köprüsü (2026-10-25) ─────────────────────────────────
   Gömülü çekirdeklerin hedef sayfa/iframe host'ları (Pichive/Dplayer/HDFC…)
   Cloudflare "just a moment" veriyor; androidChallengeSolver bundan sonra
   hiçbir katmana bağlanmamıştı (öksüz) — çekirdek 403'ü yakalayıp 0 dönerdi.
   Burada: yanıt CF işaretliyse çözücü devreye girer ve clearance Cookie ile
   istek CIHAZDAN (CapacitorHttp) bir kez daha yapılır. Native olmayan ortamda
   çözücü sessizce null döner → davranış değişmez (test/ölçüm güvenli). */
const CF_KODLARI = new Set([403, 429, 503]);

const CF_COOKIE_JAR = new Map();
const CF_COOKIE_TTL_MS = 25 * 60 * 1000;

function cfJarAl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    const rec = CF_COOKIE_JAR.get(host);
    if (!rec) return '';
    if (Date.now() - rec.ts > CF_COOKIE_TTL_MS) { CF_COOKIE_JAR.delete(host); return ''; }
    return rec.cookie || '';
  } catch (_) { return ''; }
}

function cfJarKaydet(url, cookie) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    const val = String(cookie || '').trim();
    if (!host || !val) return;
    CF_COOKIE_JAR.set(host, { cookie: val, ts: Date.now() });
    if (CF_COOKIE_JAR.size > 150) CF_COOKIE_JAR.delete(CF_COOKIE_JAR.keys().next().value);
  } catch (_) {}
}

async function cfGerekirseDüzelt(istek, { hamUrl, opts, istekBasliklari, ekBasliklar, referer, fetchImpl }) {
  let cevap = null;
  try { cevap = await istek; } catch (e) { throw e; }
  try {
    /* 2026-11-23 ÖLÇÜM: Node geçidi CF'li sayfalarda 403 değil BOŞ GÖVDELİ 404
       de dönebiliyor (hdfilmcehennemi .mobi embed: Node 404/0 byte, Chromium
       200/32 KB). 404 yalnız masaüstünde kurtarılır; gerçek 404 yine 404 döner. */
    const masaustu = typeof window !== 'undefined' ? window.CinePulseDesktop : null;
    const masaustuKurtarabilir = masaustu?.isDesktop === true && typeof masaustu.netFetch === 'function';
    if (!cevap || typeof cevap.clone !== 'function'
      || (!CF_KODLARI.has(cevap.status) && !(masaustuKurtarabilir && cevap.status === 404))) return cevap;
    /* Masaüstü: önce Electron'un Chromium ağıyla dene (Node proxy'nin TLS'i CF'ye
       takılıyor; Chromium ~150 ms'de 200 alıyor). Tutmazsa ghost pencereye düş. */
    if (masaustu?.isDesktop === true && typeof masaustu.netFetch === 'function') {
      try {
        const basliklar = { ...Object.fromEntries(istekBasliklari.entries()), ...ekBasliklar };
        if (referer && !basliklar.Referer && !basliklar.referer) basliklar.Referer = referer;
        const n = await masaustu.netFetch(hamUrl, {
          method: (opts && opts.method) || 'GET',
          headers: basliklar,
          body: opts && typeof opts.body === 'string' ? opts.body : undefined,
          timeoutMs: 12000,
        });
        if (n && n.status > 0 && n.status < 400 && !looksLikeChallenge(n.text || '') && !/^\s*access denied\s*$/i.test(n.text || '')) {
          return new Response(n.text || '', {
            status: n.status,
            headers: { 'content-type': n.contentType || 'text/html; charset=utf-8' },
          });
        }
      } catch (_) { /* ghost yoluna düş */ }
    }
    const metin = await cevap.clone().text().catch(() => '');
    const masaustuEngel = masaustuKurtarabilir && (
      cevap.status === 404
      || /^\s*(access denied|404 not found)\s*$/i.test(metin)
      || metin.trim().length < 200
    );
    if (!looksLikeChallenge(metin) && !masaustuEngel) return cevap;
    let origin = '';
    try { origin = new URL(hamUrl).origin; } catch (_) { return cevap; }
    if (typeof window !== 'undefined' && window.CinePulseDesktop?.isDesktop === true) {
      try {
        const { resolvePageInNativeWebView, looksBlocked: desktopLooksBlocked } =
          await import('../services/platform/androidWebViewResolver.js');
        const resolved = await resolvePageInNativeWebView(hamUrl, {
          timeoutMs: 24000,
          media: false,
          referer: referer || `${origin}/`
        });
        if (!resolved || desktopLooksBlocked(resolved)) return cevap;

        const host = new URL(hamUrl).hostname.toLowerCase();
        const cookies = (Array.isArray(resolved.cookies) ? resolved.cookies : [])
          .filter((cookie) => {
            const domain = String(cookie.domain || '').replace(/^\./, '').toLowerCase();
            return cookie.name && domain && (host === domain || host.endsWith(`.${domain}`));
          })
          .map((cookie) => `${cookie.name}=${cookie.value}`);
        // Cerez yoksa ve ghost pencere HTML'i zaten aldiysa Node proxy'ye
        // gereksiz tur atmadan dogrudan don; cerez varsa proxy uzerinden dene.
        if (!cookies.length && resolved.html) {
          return new Response(resolved.html, {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          });
        }
        const forwardedHeaders = {
          ...Object.fromEntries(istekBasliklari.entries()),
          ...ekBasliklar
        };
        if (cookies.length) {
          const existingCookie = forwardedHeaders.Cookie || forwardedHeaders.cookie || '';
          forwardedHeaders.Cookie = [existingCookie, ...cookies].filter(Boolean).join('; ');
          delete forwardedHeaders.cookie;
          cfJarKaydet(hamUrl, forwardedHeaders.Cookie);
        }

        const retryUrl = kopruAdresi(hamUrl, referer, forwardedHeaders);
        const retry = await (fetchImpl || gercekFetch())(retryUrl, {
          ...opts,
          headers: istekBasliklari,
          method: opts.method || 'GET'
        });
        if (retry.ok) return retry;
        if (resolved.html) {
          return new Response(resolved.html, {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          });
        }
        console.warn(`[ProviderBridge] Desktop challenge retry returned HTTP ${retry.status}: ${new URL(hamUrl).origin}`);
        return cevap;
      } catch (error) {
        console.warn('[ProviderBridge] Desktop challenge retry failed:', error);
        return cevap;
      }
    }
    if (isNativeCapacitor() && String((opts && opts.method) || 'GET').toUpperCase() === 'GET') {
      try {
        const { resolvePageInNativeWebView, looksBlocked: androidLooksBlocked } =
          await import('../services/platform/androidWebViewResolver.js');
        const wvHeaders = { ...Object.fromEntries(istekBasliklari.entries()), ...ekBasliklar };
        const resolved = await resolvePageInNativeWebView(hamUrl, {
          timeoutMs: 22000,
          media: false,
          referer: referer || `${origin}/`,
          headers: Object.keys(wvHeaders).length ? wvHeaders : undefined
        });
        if (resolved && !androidLooksBlocked(resolved) && (resolved.html || resolved.text)) {
          const trimmed = String(resolved.text || '').trim();
          let isValidJson = false;
          if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            try { JSON.parse(trimmed); isValidJson = true; } catch (_) {}
          }
          return new Response(isValidJson ? trimmed : (resolved.html || resolved.text), {
            status: 200,
            headers: { 'content-type': isValidJson ? 'application/json; charset=utf-8' : 'text/html; charset=utf-8' },
          });
        }
      } catch (_) { /* session cookie yoluna düş */ }
    }
    const kurabiyeler = await ensureChallengeCookies(origin, { timeoutMs: 20000 });
    if (!kurabiyeler) return cevap;
    const oturum = await fetchTextWithSession(hamUrl, {
      method: (opts && opts.method) || 'GET',
      body: opts && 'body' in opts ? opts.body : null,
      headers: { ...istekBasliklari && Object.fromEntries(istekBasliklari.entries()), ...ekBasliklar },
      referer,
      timeoutMs: 20000,
    });
    if (!oturum || !oturum.text) return cevap; // çözülemedi → mevcut 403/503 döner
    return new Response(oturum.text, { status: oturum.status || 200, headers: { 'content-type': 'text/html; charset=utf-8' } });
  } catch (_) {
    return cevap;
  }
}

export async function kopruFetch(girdi, secenek = {}) {
  /* KURAL (kullanıcı 2026-11-17 / Eylül 6baa792 paritesi): köprü ASLA throw
     etmez. Katmanlar tükendiğinde boş 502 döner; çekirdek `if (!yanit.ok)`
     ile mevcut boş davranışını korur. Beklenmeyen hata da yutulur ve loglanır. */
  try {
    return await kopruFetchIc(girdi, secenek);
  } catch (hata) {
    console.warn(`[vekil] köprü beklenmeyen hata — ${String(hata?.message || hata).slice(0, 160)}`);
    return bosKopruYaniti();
  }
}

async function kopruFetchIc(girdi, secenek = {}) {
  const opts = secenek || {};
  const hamUrl = typeof girdi === 'string' ? girdi : girdi?.url;

  const tabii = gercekFetch();
  if (!tabii) throw new Error('fetch ortamda yok — köprü kullanılamaz');

  // Alan listesi isteği: yerel sabit haritadan yanıtlanır. Böylece çekirdek
  // uzak bir alan adı listesine bağımlı kalmaz (baskı/kesinti riski biter).
  if (hamUrl && alanListesiIstegiMi(hamUrl)) {
    return new Response(JSON.stringify(alanYaniti()), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }

  // Çekirdeğin ROTA isteği (/api/<kod>/...): göreli adres burada "bizim API"
  // demektir; apiUrl ortamın gerçek adresine çevirir (cihaz: yerel ağ geçidi +
  // token, EXE: sidecar, web: worker). Node'da (window yok) GÖRELİ kalır —
  // test kılıfı kök tablosunu kendi çevirir. Ölçülen hata (2026-10-18, cihaz):
  // göreli /api/dzs... ham fetch'e düşünce https://localhost'ta 404 → 6 yeni
  // çekirdek cihazda 0 kaynak dönüyordu (Node'da görünmezdi).
  if (hamUrl && /^\/api\//i.test(hamUrl) && typeof window !== 'undefined' && !zatenKoprudeMi(hamUrl)) {
    /* Yerel köprü rota tablosunda olmayan kodlarda 501 döner; site aynası
       düştüğünde 5xx gelebilir. Her iki durumda genel worker aynı rota
       tablosunu (ve yedek origin'leri) çözer — mobilde tek nokta arıza kalmasın. */
    let yerel = null;
    try { yerel = await tabii(apiUrl(hamUrl), opts); }
    catch (_) {
      try { return await tabii(publicApiUrl(hamUrl), opts); }
      catch (_) { return tabii(girdi, opts); }
    }
    if (yerel && yerel.status !== 501 && yerel.status < 500) return yerel;
    try {
      const genel = await tabii(publicApiUrl(hamUrl), opts);
      if (genel && genel.ok) return genel;
    } catch (_) { /* genel worker da yok → yerel yanıt */ }
    return yerel || tabii(girdi, opts);
  }

  // EKLENTİ (Stremio-tarzı) ROTALARI KÖPRÜ DIŞI — (ölçüm D, kullanıcı 2026-10-28:
  // "sağlayıcılar sessizce düşüyor" şikâyetinin Torrentio ayağı). Neden:
  // kaynakListesi.tara() sağlayıcı taraması ile eklentilerdeAra'yı AYNI ANDA
  // başlatır; tarama boyunca globalThis.fetch geçici olarak kopruFetch'tir
  // (yukarıdaki `oncekiFetch` değiş tokuşu). Eklentinin düz `fetch(...)` çağrısı
  // bu yüzden köprüye düşer, /api/proxy üzerinden dolanır; eklentiServisi'nin
  // kendi 10 sn zaman aşımı (eklentiServisi.js:274) ekstra atlamayı karşılamayınca
  // satırlar `if (!yanit.ok) return` ile SESSİZCE düşer ve Torrentio'nun 12 satırı
  // 12'nin altına kayardı. Bu rotalar Stremio API sözleşmesidir (ACAO:*, tarayıcı
  // doğrudan yutar) — tarama dışındaki davranışla birebir aynı ham çıkmalı.
  // grep denetimi (2026-10-29): hiçbir çekirdek /stream/<tur>/<id>.json veya
  // manifest.json rotası kullanmıyor; koruma yalnız eklenti akışını etkiler.
  if (hamUrl && !zatenKoprudeMi(hamUrl)
      && (/\/stream\/[^/]+\/[^/]+\.json$/i.test(hamUrl) || /\/manifest(\.json)?$/i.test(hamUrl))) {
    return tabii(girdi, opts);
  }

  // Zaten köprülü bir adresi ASLA yeniden sarmalama (özyineleme koruması).
  if (!hamUrl || kendiOriginiMi(hamUrl) || zatenKoprudeMi(hamUrl)) return tabii(girdi, opts);
  if (!/^https?:\/\//i.test(hamUrl)) return tabii(girdi, opts);

  // Düz nesne başlıklarını `new Headers(...)` içinden geçirmeden oku: tarayıcı ve
  // Android WebView'da `new Headers()` Referer/Origin/Cookie/User-Agent/Sec-Fetch-*
  // başlıklarını "yasaklı başlık" sayıp sessizce siler.
  const ciftler = [];
  const hamBasliklar = opts.headers;
  if (hamBasliklar) {
    if (typeof hamBasliklar.forEach === 'function') {
      hamBasliklar.forEach((deger, ad) => ciftler.push([ad, deger]));
    } else if (Array.isArray(hamBasliklar)) {
      for (const item of hamBasliklar) if (Array.isArray(item) && item.length >= 2) ciftler.push([item[0], item[1]]);
    } else if (typeof hamBasliklar === 'object') {
      for (const [ad, deger] of Object.entries(hamBasliklar)) ciftler.push([ad, deger]);
    }
  }

  let referer;
  let kurabiye = '';
  const istekBasliklari = new Headers();
  const ekBasliklar = {};
  for (const [ad, deger] of ciftler) {
    if (deger == null) continue;
    const strDeger = String(deger);
    const kucuk = String(ad).toLowerCase();
    if (kucuk === 'referer') {
      referer = strDeger;
      continue;
    }
    if (kucuk === 'cookie') {
      kurabiye = strDeger;
      continue;
    }
    if (
      kucuk === 'content-type' ||
      kucuk === 'accept' ||
      kucuk === 'accept-language' ||
      kucuk === 'content-language' ||
      kucuk === 'range'
    ) {
      istekBasliklari.set(ad, strDeger);
    } else {
      ekBasliklar[ad] = strDeger;
    }
  }
  if (kurabiye) ekBasliklar.Cookie = kurabiye;
  const jarKurabiye = cfJarAl(hamUrl);
  if (jarKurabiye && !/cf_clearance=/i.test(String(ekBasliklar.Cookie || ''))) {
    ekBasliklar.Cookie = [ekBasliklar.Cookie, jarKurabiye].filter(Boolean).join('; ');
  }

  const tekIstek = (adres, siny) => tabii(kopruAdresi(adres, referer, ekBasliklar), {
    ...opts,
    headers: istekBasliklari,
    ...(siny ? { signal: siny } : {}),
  });

  /* ── KATMAN ZİNCİRİ ────────────────────────────────────────────────────
     Her katman kendi zaman aşımıyla denenir; yanıt `ok` değilse (ağ hatası,
     5xx, zaman aşımı, CORS) sıradakine düşülür. 4xx zinciri KIRAR: uzak
     gerçekten ölü olabilir, çekirdek HTML'i görüp kendi kararını vermeli. */
  const bitis = Date.now() + KOPRU_TOPLAM_BUTCE_MS;
  let sonYanit = null;

  const katmanDene = async (etiket, islev) => {
    const kalan = bitis - Date.now();
    if (kalan <= 0) {
      console.warn(`[vekil] ${etiket} atlandı — toplam köprü bütçesi doldu`);
      return { cevap: null, durdu: false, iptal: false };
    }
    const ms = Math.min(KATMAN_ZAMAN_ASIMI_MS, kalan);
    const { signal: siny, birak } = iptalSinyali(opts.signal, ms);
    try {
      const cevap = await yarisla(
        Promise.resolve().then(() => islev(siny)),
        ms + 50,
        'katman-asim',
        opts.signal
      );
      if (!cevap) {
        console.warn(`[vekil] ${etiket} boş yanıt — sonraki katman`);
        return { cevap: null, durdu: false, iptal: false };
      }
      if (kesinYanitMi(cevap)) return { cevap, durdu: true, iptal: false };
      if (basariliYanitMi(cevap)) return { cevap, durdu: true, iptal: false };
      console.warn(`[vekil] ${etiket} HTTP ${cevap.status} — sonraki katman`);
      return { cevap, durdu: false, iptal: false };
    } catch (hata) {
      const mesaj = String(hata?.message || hata);
      console.warn(`[vekil] ${etiket} başarısız — ${mesaj.slice(0, 140)}`);
      return { cevap: null, durdu: false, iptal: mesaj === 'iptal-edildi' };
    } finally {
      birak();
    }
  };

  /* 1) Yerel/cihaz köprüsü veya mevcut rota — BUGÜNKÜ DAVRANIŞ AYNEN.
     Cihazda `apiUrl` yerel ağ geçidine, web'de mevcut `/api/proxy` yoluna
     çevirir. Yedek alan (ayna) denemesi de bu katmanın parçasıdır. */
  const birincilKatman = async (siny) => {
    let cevap = null;
    try { cevap = await tekIstek(hamUrl, siny); }
    catch (hata) { throw hata; }
    const yedekler = alanYedekAdresleri(hamUrl);
    if (yedekler.length === 0 && cevap && (cevap.status === 500 || cevap.status === 502 || cevap.status === 503 || cevap.status === 504)) {
      await new Promise((r) => setTimeout(r, 350));
      if (!siny?.aborted) {
        try {
          const tekrar = await tekIstek(hamUrl, siny);
          if (tekrar) cevap = tekrar;
        } catch (_) {}
      }
    }
    if (!cevap || cevap.status >= 500 || cevap.status === 403 || cevap.status === 429) {
      /* YEDEK ALAN (2026-11-13): birincil hat düştüyse veya CF/rate-limit aldıysa
         aynı yolu aynı ailenin ölçülmüş aynasında dene; çalışan hat alanlar.js'te
         öne alınır. 403/429'da en fazla 1 ayna denenir (3 ayna seri bekleme yapmasın). */
      const maxYedek = (cevap && (cevap.status === 403 || cevap.status === 429)) ? 1 : 3;
      for (const yedek of yedekler.slice(0, maxYedek)) {
        try {
          const yedekCevap = await tekIstek(yedek.url, siny);
          if (yedekCevap && yedekCevap.status >= 200 && yedekCevap.status < 400) {
            alanYedekOnayla(yedek.kod, yedek.url);
            return yedekCevap;
          }
        } catch (_) { /* sıradaki aday */ }
      }
    }
    return cevap;
  };

  const k1 = await katmanDene('yerel/rota köprüsü', birincilKatman);
  const masaustu404 = typeof window !== 'undefined'
    && window.CinePulseDesktop?.isDesktop === true
    && k1.cevap?.status === 404;
  if (k1.cevap && (CF_KODLARI.has(k1.cevap.status) || masaustu404)) {
    k1.cevap = await cfGerekirseDüzelt(Promise.resolve(k1.cevap), {
      hamUrl, opts, istekBasliklari, ekBasliklar, referer, fetchImpl: tabii,
    });
  }
  if (k1.cevap) sonYanit = k1.cevap;
  if (k1.durdu || (k1.cevap && basariliYanitMi(k1.cevap))) { kopruBasarisi(); return k1.cevap; }
  if (k1.iptal) { kopruHatasi(); return bosKopruYaniti(); }

  /* 2) Doğrudan fetch — yalnız düz tarayıcıda (cihaz/masaüstü köprüsü yetkili).
     CORS izinliyse döner; değilse istek hızla reddedilir ve 3. katmana düşer. */
  if (dogrudanDenenebilirMi(hamUrl)) {
    const k2 = await katmanDene('doğrudan fetch', (siny) => tabii(hamUrl, {
      ...opts,
      headers: istekBasliklari,
      signal: siny,
    }));
    if (k2.cevap) sonYanit = k2.cevap;
    if (k2.durdu) { kopruBasarisi(); return k2.cevap; }
    if (k2.iptal) { kopruHatasi(); return bosKopruYaniti(); }
  }

  /* 3) Genel `/api/proxy?url=..&ref=..` — cihazda yerel köprüden FARKLI
     origin'dir (publicApiUrl); web'de 1. katmanla aynı adrestir, tekrar
     edilmez. Aynı adresi iki kez denemek zaman aşımı bütçesini boşa yakar. */
  const yerelProxyAdresi = kopruAdresi(hamUrl, referer, ekBasliklar);
  const genelProxyAdresi = publicApiUrl(kopruYolu(hamUrl, referer, ekBasliklar));
  if (genelProxyAdresi !== yerelProxyAdresi) {
    const k3 = await katmanDene('genel proxy', (siny) => tabii(genelProxyAdresi, {
      ...opts,
      headers: istekBasliklari,
      signal: siny,
    }));
    if (k3.cevap) sonYanit = k3.cevap;
    if (k3.durdu) { kopruBasarisi(); return k3.cevap; }
    if (k3.iptal) { kopruHatasi(); return bosKopruYaniti(); }
  }

  /* 4) CF worker yedeği (Eylül 6baa792). Yalnız `?url=` taşır: worker CORS'a
     açıktır; çekirdeğin özel başlıkları burada gönderilmez (ön kontrolü
     düşürürdü). Yalnızca `Cookie` başlığı gereken isteklerde atlanır
     (sadece `Referer` yüzünden tamamen devre dışı kalmaz). */
  const cookieBasligiVar = Object.keys(ekBasliklar).some((k) => k.toLowerCase() === 'cookie');
  if (!cookieBasligiVar) {
    const k4 = await katmanDene('CF worker', (siny) => tabii(
      `${cfWorkerTaban()}?url=${encodeURIComponent(hamUrl)}`,
      { method: opts.method || 'GET', signal: siny }
    ));
    if (k4.cevap) sonYanit = k4.cevap;
    if (k4.durdu) { kopruBasarisi(); return k4.cevap; }
  }

  kopruHatasi();
  return sonYanit || bosKopruYaniti();
}

/* ── ON-DEMAND TAZELEME SAYACI (2026-11-13) ───────────────────────────────
   Art arda ARDISIK_HATA_ESIGI başarısız/tükenmiş istek görülünce alan
   listeleri yenilenir (site aynası değişmiş olabilir). Sayaç başarıda sıfırlanır. */
const ARDISIK_HATA_ESIGI = 4;
let ardisikKopruHatasi = 0;

function kopruBasarisi() {
  ardisikKopruHatasi = 0;
}

function kopruHatasi() {
  ardisikKopruHatasi += 1;
  if (ardisikKopruHatasi < ARDISIK_HATA_ESIGI) return;
  ardisikKopruHatasi = 0;
  // Ağ yokken her hatada tazeleme denemesi yapma: gerektigindeYenile ve otaPaketiGerektigindeYenile cooldown'lu.
  if (typeof window === 'undefined') return;
  try { gerektigindeYenile(undefined, { aktifKodlar: new Set(KAYIT.keys()) }); } catch (_) { /* sessiz: tarama devam eder */ }
  try { otaPaketiGerektigindeYenile({ zorla: true, onAlanGuncelle: (kod, bilgi) => { if (bilgi?.primary) alanYedekOnayla(kod, bilgi.primary); } }); } catch (_) {}
}

/* ── kayıt erişimi (test kancası) ─────────────────────────────────────── */

/* Kuyruk: çekirdek yüklemeleri TEK KUŞAKTA olmalı (global izleyici paylaşımı).
   Kuyruk, kancayla değiştirilen harita için de geçerlidir. */
let kuyruk = Promise.resolve();

let KANCA = null;

/** Çekirdek yükleme teşhisi (ad → { durum, mesaj }); üretimde yalnız log/yönetim. */
const YUKLEME_BILGISI = new Map();

/**
 * ÇEKİRDEK HAFIZASI (ad → kayıt).
 *
 * Neden şart: çekirdekler kendini `globalThis.getStreams` ÜZERİNDEN kaydediyor
 * ve ES modülleri bir kez değerlendirilir. Globali iş bitiminde geri alırsak
 * ikinci `import()` gövdayı yeniden çalıştırmaz → getStreams bir daha dolmaz →
 * her çekirdek "cekirdek-yok" olur (kısa ömürlü test süreçlerinde görünmezdi,
 * uzun ömürlü uygulamada tüm kaynaklar sıfıra düşerdi).
 * Yakalanan işlev burada SÜREKLİ tutulur; yükleme yalnız bir kez yapılır.
 */
const CEKIRDEK_HAFIZASI = new Map();

/** Test/eklenti kancası: `harita` verilirse kayıtlar ondan okunur.
 *  `null` verilerek gerçek KAYIT'e dönülür. (Üretimde hep null.) */
export function kayitKancasi(harita) {
  KANCA = harita || null;
  return KANCA;
}

const HARITA = () => KANCA || KAYIT;
const kayitGetir = id => HARITA().get(id);

/** Kayıtları türe göre süz (deterministik sıra: kod adı). */
function kayitListesi(tur) {
  return [...HARITA().entries()]
    .filter(([ad, k]) => turDestekler(k, tur) && KOD_ADI.test(ad))
    .sort((a, b) => a[0].localeCompare(b[0], 'en'));
}

/**
 * Tarama sırası: daha önce YAYIN VERMİŞ kayıtlar önce denenir.
 *
 * Neden: bütçe sınırlı. Kaynak başına 10-40 sn sürerken alphabet sırası
 * kullanılırsa ilk dalgayı "bu içerikte olmayan" kayıtlar tüketiyor ve
 * oynatıcıya hiç yayın düşmeden süre dolabiliyordu. Canlılar öne geçince
 * ilk kaynaklar saniyeler içinde listeye düşer; bütçe biterse kesilenler
 * zaten en verimsizler olur.
 *
 * Sıra kararlıdır: canli → bilinmiyor → (ölçülmüş ama boş) → kapalı.
 */
export function onerilenSira(hedefler) {
  const rütbe = (kayıt) => {
    const d = kayıt?.durum;
    if (d === 'canli') return 0;
    if (d === 'bilinmiyor' || d == null) return 1;
    if (d === 'kapali') return 3;
    return 2;
  };
  return [...hedefler].sort(
    (a, b) => rütbe(a[1]) - rütbe(b[1]) || String(a[0]).localeCompare(String(b[0]), 'en')
  );
}

/* ── Canlılık sicili ─────────────────────────────────────────────────────
   Hangi kaydının gerçekten yayın ürettiği kalıcı olarak tutulur: uygulama
   her açıldığında "hepsi ölçülmemiş" sıfırdan başlamasın, bütçe verimliden
   başlasın. Yerel depalama yoksa (Node/test) sessizce bellek içi kalır. */
const CANLI_ANAHTAR = 'cp_sag_canli_v1';
const CANLILAR = new Set();

function canlıKaydet(kod) {
  if (TEK_KAYNAK_MODU && kod !== TEK_KAYNAK_MODU) return;
  if (CANLILAR.has(kod)) return;
  CANLILAR.add(kod);
  durumAyarla(kod, 'canli');
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CANLI_ANAHTAR, JSON.stringify([...CANLILAR]));
    }
  } catch (_) { /* kota/özel mod: sicilsiz de çalışır */ }
}

function siciliOku() {
  try {
    if (typeof localStorage === 'undefined') return;
    const ham = localStorage.getItem(CANLI_ANAHTAR);
    if (!ham) return;
    const liste = JSON.parse(ham);
    if (!Array.isArray(liste)) return;
    for (const kod of liste) {
      if (typeof kod === 'string' && KAYIT.has(kod)) {
        if (TEK_KAYNAK_MODU && kod !== TEK_KAYNAK_MODU) continue;
        CANLILAR.add(kod);
        durumAyarla(kod, 'canli');
      }
    }
  } catch (_) { /* bozuk kayıt: yok say */ }
}
siciliOku();

/** Sicil özeti (ölçüm/tanılama yüzeyi). */
export function canlıSicili() {
  return [...CANLILAR].sort((a, b) => a.localeCompare(b, 'en'));
}


/* ── 2) TİKLİ MEKANİZMA ─────────────────────────────────────────────── */

/** Çekirdekler global'i kirlettiği için yükleme TEK KUŞAKTA olmalı. */
function seri(is) {
  const sonuc = kuyruk.then(is, is);
  kuyruk = sonuc.then(() => {}, () => {});
  return sonuc;
}

/**
 * Çekirdeği yükler, `globalThis.getStreams` yakalar ve global'i eski haline
 * döndürür. Modül yüklemesi başarısız olursa yakalanmış fonksiyon `null`
 * döner — çağıran taraf bunu "kapalı" diye yorumlar.
 */
export async function cekirdekAl(id) {
  const kayit = kayitGetir(id);
  if (!kayit) {
    YUKLEME_BILGISI.set(id, { durum: 'kayit-yok', mesaj: 'kayıt bulunamadı' });
    return null;
  }

  // Kalıcı hafıza: modül zaten bir kez değerlendirildi, gövde yeniden çalışmaz.
  const hazir = CEKIRDEK_HAFIZASI.get(id);
  if (hazir?.getStreams) return hazir.getStreams;

  return await seri(async () => {
    // Kuyrukta beklerken başka bir kuşak yüklemiş olabilir.
    const bekler = CEKIRDEK_HAFIZASI.get(id);
    if (bekler?.getStreams) return bekler.getStreams;

    const oncekiYukle = globalThis.getStreams;
    const oncekiAlt = globalThis.getSubtitles;
    try {
      await kayit.yukle();
      const yakalanan = typeof globalThis.getStreams === 'function' ? globalThis.getStreams : null;
      const yardimci = typeof globalThis.getSubtitles === 'function' ? globalThis.getSubtitles : null;
      if (yakalanan) {
        // Kalıcı bağla: sonraki taramalar yeniden yüklemeye çalışmaz.
        CEKIRDEK_HAFIZASI.set(id, { getStreams: yakalanan, getSubtitles: yardimci });
        YUKLEME_BILGISI.set(id, { durum: 'yuklendi', mesaj: '' });
      } else {
        // Çekirdek değerlendirildi ama getStreams bırakmadı: sessiz ölü çekirdek.
        YUKLEME_BILGISI.set(id, { durum: 'kayit-birakmadi', mesaj: 'getStreams tanımlanmadı' });
        console.warn(`[kahraman] ${id}: çekirdek yüklendi ama getStreams bırakmadı`);
      }
      return yakalanan;
    } catch (hata) {
      // Eskiden burada hata yutuluyordu; bozuk çekirdekler bu yüzden görünmezdi.
      YUKLEME_BILGISI.set(id, {
        durum: 'yuklenmedi',
        mesaj: `${hata?.name || 'Hata'}: ${String(hata?.message || hata).slice(0, 160)}`
      });
      console.warn(`[kahraman] ${id}: çekirdek yüklenemedi — ${YUKLEME_BILGISI.get(id).mesaj}`);
      return null;
    } finally {
      // Globali geri al: başka çekirdeğin kaydıyla karışmasın. Kalıcı bağlama
      // yukarıda CEKIRDEK_HAFIZASI ile yapıldı, buraya bağımlı değil.
      globalThis.getStreams = oncekiYukle;
      globalThis.getSubtitles = oncekiAlt;
    }
  });
}

/** Çekirdeğin yardımcı kaydı (altyazı çözücü vb.) — kalıcı hafızadan okunur. */
export function cekirdekYardimcisi(id, ad = 'getSubtitles') {
  return CEKIRDEK_HAFIZASI.get(id)?.[ad] || null;
}

/** Çekirdek yükleme teşhisi: ad → { durum, mesaj }. Sessiz ölü çekirdeği görünür kılar. */
export function yuklemeOzeti() {
  const ozet = { yuklendi: 0, yuklenmedi: 0, kayitBirakmadi: 0, kayitYok: 0 };
  const detay = {};
  for (const [ad, b] of YUKLEME_BILGISI) {
    if (b.durum === 'yuklendi') ozet.yuklendi++;
    else if (b.durum === 'yuklenmedi') ozet.yuklenmedi++;
    else if (b.durum === 'kayit-birakmadi') ozet.kayitBirakmadi++;
    else ozet.kayitYok++;
    detay[ad] = b;
  }
  return { ...ozet, detay };
}

/* ── 3) SÖZLEŞME ─────────────────────────────────────────────────────── */

function izleyiciDefteri() {
  const kayit = [];
  return {
    kayit,
    koy(ad, veri = {}) {
      kayit.push({ ad, t: Date.now(), ...veri });
      return veri;
    },
    ozet: () => kayit,
  };
}

/** İptal + zaman aşımı birleşimi (AbortSignal.any yoksa elle). */
function iptalSinyali(signal, ms) {
  const zamanAsimi = typeof AbortSignal !== 'undefined'
    && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(Math.max(1, ms))
    : null;
  if (!signal) return { signal: zamanAsimi || undefined, birak() {} };
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
    return {
      signal: zamanAsimi ? AbortSignal.any([signal, zamanAsimi]) : signal,
      birak() {},
    };
  }
  const ac = new AbortController();
  const vur = () => { try { ac.abort(); } catch (_) { /* yoksay */ } };
  if (signal.aborted) vur();
  else signal.addEventListener('abort', vur, { once: true });
  // setTimeout üst sınırı 2^31-1; daha büyük değer ANINDA tetiklenir. Bütçe
  // "sınırsız" (MAX_SAFE_INTEGER) verildiğinde zamanlayıcı hiç kurulmaz.
  const sureGecerli = Number.isFinite(ms) && ms > 0 && ms < 2 ** 31 - 1;
  const zamanlayici = sureGecerli ? setTimeout(vur, Math.max(1, ms)) : null;
  return { signal: ac.signal, birak() { clearTimeout(zamanlayici); signal.removeEventListener('abort', vur); } };
}

function kaliteOku(deger = '') {
  const hay = String(deger).toLowerCase();
  if (/\b(?:4k|2160p)\b/.test(hay)) return '4K';
  if (/\b1080p\b/.test(hay)) return '1080p';
  if (/\b720p\b/.test(hay)) return '720p';
  if (/\b480p\b|\b360p\b/.test(hay)) return '480p';
  return '1080p';
}

function urlOzu(url) {
  let h = 0;
  for (let i = 0; i < url.length; i++) h = (h * 31 + url.charCodeAt(i)) >>> 0;
  return h.toString(36).slice(0, 6);
}

/**
 * Ham vendor öğesini CinePulse biçimine çevirir.
 * DÖNÜŞ: geçersizse `null` (iframe/gömülü oynatıcı ve doğrudan olmayan adres elenir).
 */
/** Çekirdeğin kendisi bildirirse biçim kabul edilir (aşağıya bak). */
const BICIM_SOZLUK = /^(m3u8|hls|mp4|webm|mkv|m4s|mpd|ts)$/i;

/** Gömülü oynatıcı/dosyasız sayfalar — doğrudan yayın olarak KABUL EDİLMEZ. */
const GOMULU_OYNATICI = /\/(embed|iframe|player|watch|play|oynat|media)(?:[?/]|$)/i;
/** Uzantısız ama kimliği sorgu parametresinden alan oynatıcı sayfaları. */
const GOMULU_SORGU = /[?&](?:id|v|hash|video|src)=/i;
const GOMULU_BICIM = /^(?:embed|iframe|sayfa|page)$/i;

/**
 * Yayın mı yoksa oynatıcı SAYFASI mı? (ölçüldü 2026-11-17)
 * Eskiden böyle adresler `normalizeEt` içinde `null`lanıp atılıyordu; çekirdek
 * onlara `format:'m3u8'` YAZDIĞINDA ise "1080p HLS" diye listeleniyor ve
 * oynatıcıda (web + APK) ölü satır oluyordu — Green-Arrow'un ölüm sebebi.
 * Doğru davranış: sayfayı ELEMEK değil, RESMEN gömülü olarak işaretlemek;
 * doğrulama katmanı (kaynakDogrulayıcı + embedCozucu) iç akışı çözer,
 * çözülemezse KAPI eler. Böylece listeden hiçbir satır yalan olmaz.
 */
export function gomuluSayfaMi(oge, url) {
  const u = String(url || oge?.url || oge?.streamUrl || '');
  if (!u || DOGRUDAN_YAYIN.test(u)) return false;
  const bicim = String(oge?.format ?? oge?.type ?? '').trim();
  if (
    oge?.gomulu !== true
    && oge?.isIframe !== true
    && !GOMULU_BICIM.test(bicim)
    && oge?.oncedenDogrulandi === true
    && (oge?.isDirectVideo === true || BICIM_SOZLUK.test(bicim))
  ) {
    return false;
  }
  return oge?.gomulu === true || oge?.isIframe === true
    || GOMULU_BICIM.test(bicim)
    || GOMULU_OYNATICI.test(u)
    || (GOMULU_SORGU.test(u) && !/\.[a-z0-9]{2,5}(?:\?|#|$)/i.test(u.split('?')[0]));
}

/**
 * Yayın adresini BAŞLIK TAŞIYAN proxy'mize sarar: `/api/hls_proxy?url=…&ref=…&ua=…&headers=…`
 *
 * NEDEN (kullanıcı şikâyeti 2026-10-16: "kaynaklar bizim playerımızla açılmıyor"):
 * bir çok yayın sunucusu istekte `Referer`/`Origin`/`User-Agent` ister. Tarayıcı-
 * tabanlı oynatıcının (WebView `<video>` / ExoPlayer HLS) bu başlıkları gönderme
 * imkânı YOK — HLS spesifikasyonu izin vermez. Çekirdeğin döndürdüğü başlıklar
 * bu yüzden çıplak adresle boşa gidiyor ve yayın 403 dönüyordu; başlık
 * istemeyen kaynaklar (ör. tek başına çalışanlar) açılırken başlık isteyenler
 * açılmıyordu.
 *
 * Proxy üç yüzeyde de VAR ve oynatma listesini YENİDEN YAZAR, böylece alt
 * segmentler de aynı başlıkları alır:
 *   · Android  → NativeMediaGateway (`/api/hls_proxy`, `headers` JSON kabul eder)
 *   · Web/MASÜ → server/mediaServer.js ve Cloudflare api/[...all].js
 *
 * @param {string} url        çekirdeğin verdiği doğrudan yayın adresi
 * @param {object} basliklar  çekirdeğin istediği başlıklar (Referer/Origin/UA…)
 * @returns {string} oynatılabilir adres
 */
/**
 * HEVC/H.265 yayın adresi.
 * ÖLÇÜLEN HATA (2026-10-16, cihaz): bu yayınlar WebView'de listeleniyor ama
 * oynatılamıyordu — Chromium HEVC çözemiyor (`video.error.code 4 "Format
 * error"`), cihazın donanım çözücüsü ise destekliyor. Çözüm: APK içindeki
 * native oynatıcı (Media3/ExoPlayer) devreye giriyor. Bu yüzden HEVC yayın
 * ELENMEZ, elden geçmez; yalnız oynatma oynatıcıya devredilir.
 * Buradaki sarmalama yalnız başlık gerektiren yayınlar içindir.
 */
export function hevcAdresi(url, basliklar = {}) {
  if (typeof url !== 'string' || url.startsWith('/api/') || !/^https?:\/\//i.test(url)) {
    return url; // çift sarmalama koruması (bkz. oynatmaAdresi)
  }
  // NOT (2026-10-16): sunucuda H.264 dönüştürme ucu hazır (/api/hevc_proxy)
  // ama varsayılan olarak KULLANILMAZ. Chromium HEVC oynatamıyor; ölçülen
  // davranış: HEVC'li kaynaklar listede görünüyor ama oynatılamıyor —
  // bu, diğer kaynakları bozmaktan iyidir. Dönüştürme açılırsa:
  //   return `/api/hevc_proxy?url=${encodeURIComponent(url)}`;
  return Object.keys(basliklar || {}).length ? oynatmaAdresi(url, basliklar) : url;
}

export function oynatmaAdresi(url, basliklar = {}) {
  // ÇİFT SARMALAMA KORUMASI (ölçülen hata, 2026-10-16): adres zaten
  // köprüden geçmişse (`/api/hls_proxy?...`) veya göreliyse onu YENİDEN
  // sarmıyoruz. Sarılınca sunucu hedefi geçersiz URL sayıp 403
  // "Target blocked" döndürüyordu → TÜM kaynaklar listede görünüp
  // oynamıyordu. Kök neden buydu.
  if (typeof url !== 'string' || url.startsWith('/api/') || !/^https?:\/\//i.test(url)) {
    return url;
  }
  const başlık = basliklar && typeof basliklar === 'object' ? basliklar : {};
  const oku = (...adlar) => {
    for (const ad of adlar) {
      const anahtar = Object.keys(başlık).find(k => k.toLowerCase() === ad);
      if (anahtar && başlık[anahtar]) return String(başlık[anahtar]);
    }
    return '';
  };
  const referer = oku('referer');
  const userAgent = oku('user-agent');

  // Geri kalan başlıklar (Origin vb.) yalnız `headers` parametresiyle taşınır.
  // Proxy katmanlarının bozduğu başlıklar gönderilmez.
  const yasak = new Set(['host', 'connection', 'content-length', 'accept-encoding']);
  const ek = {};
  for (const [ad, deger] of Object.entries(başlık)) {
    if (yasak.has(String(ad).toLowerCase()) || !deger) continue;
    ek[ad] = String(deger);
  }
  // User-Agent HEM `ua` hem `headers` içinde taşınır. Neden: Android ağ geçidinin
  // oynatma-listesi yeniden yazıcısı (MediaPlaylist) alt isteklere yalnız
  // `ref` + `headers` ekliyor, `ua`yı DÜŞÜRÜYOR. UA yalnız `ua`da olursa ilk
  // liste iniyor ama videonun kendisi UA'sız istenip 403 yiyordu — belirti:
  // "kaynak açılıyor, hata vermiyor, oynamıyor" (ölçüldü 2026-10-16).
  if (userAgent) ek['User-Agent'] = userAgent;
  if (referer) ek['Referer'] = referer;

  const parcalar = [`url=${encodeURIComponent(url)}`];
  if (referer) parcalar.push(`ref=${encodeURIComponent(referer)}`);
  if (userAgent) parcalar.push(`ua=${encodeURIComponent(userAgent)}`);
  if (Object.keys(ek).length) parcalar.push(`headers=${encodeURIComponent(JSON.stringify(ek))}`);
  /* PARİTE (2026-11-13): Android ağ geçidi `headers` JSON'undaki Origin'i
     hedefe yazar; Cloudflare worker'ın /api/hls_proxy hattı Origin'i YALNIZ
     `origin` sorgu parametresinden okur. DiziSol/Shazam master'ları Origin
     olmadan 403 ("Çelik Kalkan") döndüğü için Origin web'de sessizce
     kayboluyordu → aynı kaynak mobilde oynayıp web'de oynamıyordu.
     İki taşıma biçimi birlikte gönderilir; mobil taraf fazladan parametreyi yok sayar. */
  const origin = oku('origin');
  if (origin) parcalar.push(`origin=${encodeURIComponent(origin)}`);
  return `/api/hls_proxy?${parcalar.join('&')}`;
}

function temizAltyaziBasliklari(ham) {
  if (!ham || typeof ham !== 'object') return null;
  const yasak = new Set(['host', 'connection', 'content-length', 'accept-encoding']);
  const temiz = {};
  for (const [k, v] of Object.entries(ham)) {
    if (!k || typeof v !== 'string' || !v) continue;
    if (yasak.has(k.toLowerCase())) continue;
    temiz[k] = v;
  }
  return Object.keys(temiz).length ? temiz : null;
}

/** Çekirdeğin getirdiği altyazı parçalarını oynatıcı biçimine ({label, src, lang?, headers?})
 *  indirger; geçersiz/çok uzun listeler yayın akışını etkilemez. */
function oynatilabilirAltyazi(liste) {
  if (!Array.isArray(liste) || !liste.length) return undefined;
  const temiz = [];
  for (const parça of liste) {
    const src = String(parça?.src || parça?.url || parça?.file || '').trim();
    if (!/^https?:\/\//i.test(src)) continue;
    /* Uzantı ZORUNLU DEĞİL (ölçüldü 2026-11-17): dizisol altyazıları uzantısız
       gelir — `/sub?id=…&lang=tr`, `/srs?srt?hash=…`. Eski kural yalnız
       `.srt|.vtt` ile biteni kabul ettiğinden bu altyazılar sessizce kayboluyordu.
       /api/subtitles vekili içeriği koklayıp VTT'ye çevirdiği için uzantısız ama
       altyazı olduğu adresten belli olan URL güvenle taşınır. */
    const uzantili = /\.(srt|vtt)(\?|#|$)/i.test(src);
    const ipucu = /sub|srt|vtt|caption|altyazi|subtitle|lang=/i.test(src);
    if (!uzantili && !ipucu) continue;
    const label = String(parça?.label || parça?.name || parça?.title || 'Altyazı').slice(0, 40);
    const lang = String(parça?.lang || parça?.language || '').trim().toLowerCase();
    const headers = temizAltyaziBasliklari(parça?.headers);
    temiz.push({
      label,
      src,
      ...(lang ? { lang } : {}),
      ...(headers ? { headers } : {}),
    });
    if (temiz.length >= 6) break;
  }
  return temiz.length ? temiz : undefined;
}

/**
 * Yayının GERÇEK etiketi: kalite + dil (Dublaj / Altyazılı).
 * Ölçülen hata (2026-10-16): etiket sabit yazılıyordu ("VIP 1080p" /
 * "VIP Altyazılı"), bu yüzden kaynak listelerinde kalite yanlış görünüyor ve
 * dublaj/altyazı sayaçları tutmuyordu. Burada çekirdeğin verdiği metinden
 * kalite ve dil çıkarılır; bulunamazsa sadece gerçek kalite yazılır.
 */
export function gercekKaynakEtiketi(oge, varsayilanKategori = '') {
  const ham = [oge?.quality, oge?.title, oge?.name, oge?.label, oge?.displayName]
    .filter(Boolean).map(x => String(x)).join(' ');
  const kalite = kaliteOku(ham);
  const dilMetni = `${oge?.title || ''} ${oge?.label || ''} ${ham}`;
  let dil = '';
  if (/\b(türkçe\s*)?dublaj|seslendir/i.test(dilMetni)) dil = 'Dublaj';
  else if (/altyazı|alt\s*yazı|subtitled/i.test(dilMetni)) dil = 'Altyazılı';
  else if (varsayilanKategori === 'dubbed') dil = 'Dublaj';
  else if (varsayilanKategori === 'subtitled') dil = 'Altyazılı';
  return [kalite, dil].filter(Boolean).join(' • ') || kaliteOku(ham);
}

export function ciftDilTespit(oge) {
  if (!oge || typeof oge !== 'object') return false;
  if (oge.isDual === true) return true;
  if (oge.trSes === true && oge.trAltyazi === true) return true;
  if (oge.trSes === true && Array.isArray(oge.diller) && oge.diller.length > 0) {
    const yabanciVar = oge.diller.some(
      (d) => d && !/^(?:tr|tur|türk|turk|dublaj)/i.test(String(d).trim())
    );
    if (yabanciVar) return true;
  }
  return /\bdual\b|trdual|çift\s*ses|cift\s*ses|dublaj\s*\+\s*altyaz/i.test(String(oge.title || ''));
}

export function normalizeEt(oge, kayit) {
  const url = oge?.url || oge?.streamUrl || '';
  // Göreli ya da zaten köprüden geçmiş adresler normalleştirilmez: yeniden
  // sarılırsa sunucu "Target blocked" (403) döndürüyordu (ölçüldü 2026-10-16).
  if (!url || !/^https?:\/\//i.test(url) || url.startsWith('/api/')) return null;

  /* GÖMÜLÜ OYNATICI SAYFASI — ÇÖPE ATILMAZ, İŞARETLENİR (2026-11-17).
     Eskiden bu satırlar ya null'lanıp kayboluyor (kaynak kaybı) ya da çekirdek
     `format:'m3u8'` yazdığı için "1080p HLS" diye listelenip oynatıcıda ölüyordu
     (Green-Arrow; kullanıcının APK'sında doğrulandı). İşaretli geçtiklerinde
     doğrulama katmanı iç akışı çözer (embedCozucu) ve kapı yalnız çözüleni
     listeye alır: "listede görünen her kaynak açılır" garantisi buradan geçer. */
  if (gomuluSayfaMi(oge, url)) {
    const gB = oge.headers && typeof oge.headers === 'object' ? oge.headers : {};
    const dogrulamaOynatici = oge.requiresVerification === true;
    return {
      id: `${kayit?.onek || 'sp_'}${urlOzu(url)}`,
      displayName: `${kayit?.kodAdi || 'Kaynak'} · ${dogrulamaOynatici ? (oge.quality || '1080p') : 'Gömülü hat'}`,
      title: oge.title ? String(oge.title).slice(0, 60) : (kayit?.kodAdi || 'Gömülü hat'),
      streamUrl: url,
      url,
      embedSayfa: url,
      gomulu: true,
      isIframe: true,
      ...(dogrulamaOynatici ? { requiresVerification: true, isSayfa: true, isPageEmbed: true } : {}),
      type: 'embed',
      format: 'embed',
      isM3u8: false,
      quality: dogrulamaOynatici && oge.quality ? kaliteOku(oge.quality) : 'auto',
      headers: gB,
      diller: Array.isArray(oge.diller) ? oge.diller : [],
      ...(typeof oge.trSes === 'boolean' ? { trSes: oge.trSes } : {}),
      ...(ciftDilTespit(oge) ? { isDual: true } : {}),
      ...(oge.trAltyazi === true ? { trAltyazi: true } : {}),
      ...(oge.dilDurumu ? { dilDurumu: String(oge.dilDurumu) } : {}),
      dogrulandi: dogrulamaOynatici,
      dogrulanamadi: !dogrulamaOynatici,
      kaynakAdi: kayit?.kodAdi || '',
    };
  }

  // HEVC/H.265 yayınlar: Chromium WebView bunları çözemiyor ("Format error").
  // ELENMEZ — bunlar /api/hevc_proxy hattına sarılır, orada ffmpeg ile
  // H.264'e dönüştürülür. (Ölçüm 2026-10-16: cihazda Star-Lord kaynağı
  // video.error.code 4 veriyordu; dönüştürme sonrası aynı kaynak oynuyor.)

  // Doğrudan yayın iki yolla anlaşılır:
  //   1) adresin kendisinde yayın uzantısı var (.m3u8 / .mp4 ...)
  //   2) çekirdek biçimi açıkça bildiriyor (format/type: "m3u8" gibi)
  // (2) şarttı: çekirdekler uzantısız meşru HLS adresleri döndürüyor
  // (ör. /vs/abc123) ve uzantı araması geçerli yayınları eliyordu.
  const bildirilen = String(oge.format ?? oge.type ?? '').trim();
  const dogrudan = DOGRUDAN_YAYIN.test(url) || BICIM_SOZLUK.test(bildirilen);
  if (!dogrudan) return null;

  const kalite = kaliteOku(`${oge.quality || oge.kalite || ''} ${oge.title || ''} ${url}`);
  const başlıklar = oge.headers && typeof oge.headers === 'object' ? oge.headers : {};
  const başlıkGerekli = Object.keys(başlıklar).length > 0;
  const hls = /^(m3u8|hls|mpd|ts|m4s)$/i.test(bildirilen) || /\.m3u8([?&#]|$)/i.test(url);
  // HEVC/H.265: WebView çözemiyor (ölçüm: video.error.code 4 "Format error").
  // Bu yayınlar ELENMEZ; sunucudaki /api/hevc_proxy ucuna sarılır ve orada
  // ffmpeg ile H.264'e dönüştürülür. Böylece kaynak hem listede kalır hem oynar.
  const hevc = COZDECEZ_BILINMEYEN.test(url) || /hevc|h\.?265/i.test(bildirilen || '');
  // SARMALAMA YALNIZ BAŞLIK İSTENEN YAYINLARDA.
  // Ölçülen ders (2026-10-16): her yayını /api/hls_proxy hattına sarmak
  // cihazda listeyi 10 kaynaktan 3'e düşürdü — başlıksız kaynaklar da bu
  // hattan geçmek zorunda kaldı ve hat onları kaldıramadı. Başlık isteyen
  // yayın zaten çıplakken 403 yiyordu; yalnız onlar sarmalanır.
  // KÖPRÜSÜZ BAŞLIK (2026-10-29): çekirdek `proxyGerekmez: true` derse adres
  // SARMALANMAZ ama başlıklar korunur. Neden: imzalı/cihaza bağlı CDN
  // adreslerinde köprü sunucu IP'sinden çekince CDN 403 dönüyor ve oynatıcı
  // "seçili hat yanıt vermedi" diyor. Cihaz WebView'ı başlıkları kendisi
  // gönderdiğinde aynı adres oynuyor.
  const kopruGerekmez = oge.proxyGerekmez === true || oge.kopruGerekmez === true;
  const adres = hevc
    ? hevcAdresi(url, başlıklar)
    : (başlıkGerekli && !kopruGerekmez ? oynatmaAdresi(url, başlıklar) : url);
  // Keep source access device-origin when requested, while providing the
  // header-aware playlist proxy URL. On Android apiUrl maps this to the local
  // gateway; on web/desktop it maps to the configured HLS proxy.
  const proxyStreamUrl = oge.proxyStreamGerekli && başlıkGerekli && hls
    ? oynatmaAdresi(url, başlıklar)
    : '';
  return {
    // id onekten türetilir -> gerçek site adı sızmaz
    id: `${kayit.onek || 'sp_'}${urlOzu(url)}`,
    displayName: `${kayit.kodAdi} · ${kalite}`,
    title: oge.title ? String(oge.title).slice(0, 60) : kayit.kodAdi,
    streamUrl: adres,
    url: adres,
    ...(proxyStreamUrl ? { proxyStreamUrl } : {}),
    // Oynatıcı/adres düşüşleri için ham hedef korunur (proxy tıkanırsa yedek).
    hamAdres: url,
    kalite,
    quality: kalite,
    headers: başlıklar,
    koprulendi: başlıkGerekli,
    // HEVC/H.265: WebView/Chromium çözemez. Nuvio'nun web player'ı da
    // böyle yayınlarda oynatmaz (banner gösterir). Bizim farkımız: Android
    // cihazın donanım çözücüsü HEVC'yi çözebildiği için bu yayınlar
    // elenmez, oynatırken cihazın native oynatıcısına devredilir
    // (bkz. PlayerModal: nativeOynaticiVar() + cozunemezHecv).
    cozunemezHecv: hevc,
    // Çekirdeğin getirdiği gerçek altyazı parçaları (.srt/.vtt) oynatıcıya
    // taşınır; PlayerModal `srv.subtitles` listesini okuyor. Biçim: {label, src}.
    subtitles: oynatilabilirAltyazi(oge.subtitles),
    isHls: hls,
    isDirectVideo: true,
    source: kayit.kodAdi,
    // DİL KANITI ÇEKİRDEKTEN TAŞINIR (kullanıcı 2026-10-29): çekirdek master
    // m3u8'in EXT-X-MEDIA satırını okuyup trSes/dilDurumu ürettiğinde bu alanlar
    // BURADA DÜŞÜYORDU → doğrulanmış Türkçe dublaj satırı listede rozetsiz
    // kalıyor (ve "dublaj en üstte" sıralaması çalışmıyordu). Kanıt varsa geçer;
    // yoksa alan eklenmez (uydurma etiket yok).
    ...(Array.isArray(oge.diller) && oge.diller.length ? { diller: oge.diller.slice(0, 12) } : {}),
    ...(oge.oncedenDogrulandi === true ? { oncedenDogrulandi: true, dogrulandi: true } : {}),
    ...(typeof oge.trSes === 'boolean' ? { trSes: oge.trSes } : {}),
    ...(ciftDilTespit(oge) ? { isDual: true } : {}),
    ...(oge.trAltyazi === true ? { trAltyazi: true } : {}),
    ...(oge.dilDurumu ? { dilDurumu: String(oge.dilDurumu) } : {}),
    ...(oge.altyaziUrl ? { altyaziUrl: String(oge.altyaziUrl) } : {}),
  };
}

/**
 * Sert bütçe: sağlayıcı `signal`'ı yok sayabilir (vendor çekirdekleri
 * sinyali kendi fetch'lerine geçirmez). Bu yüzden bütçe YARIŞLA uygulanır —
 * sağlayıcı ne kadar uzun sürerse sürsün adaptör zamanında döner.
 * "Hiçbir sağlayıcı 30 sn aşamaz" kuralının tek güvencesi budur.
 */
function yarisla(vaat, ms, mesaj, signal = null) {
  if (signal?.aborted) return Promise.reject(new Error('iptal-edildi'));
  return new Promise((coz, reddet) => {
    // Sınırsız bütçe: zaman aşımı yok, yalnız vaadin kendisi sonuçlandırır.
    const sureGecerli = Number.isFinite(ms) && ms > 0 && ms < 2 ** 31 - 1;
    let bitti = false;
    let zamanlayici = null;
    const temizle = () => {
      if (zamanlayici) clearTimeout(zamanlayici);
      if (signal && iptalDinleyici) signal.removeEventListener('abort', iptalDinleyici);
    };
    const iptalDinleyici = signal ? () => {
      if (bitti) return;
      bitti = true;
      temizle();
      reddet(new Error('iptal-edildi'));
    } : null;
    if (signal && iptalDinleyici) signal.addEventListener('abort', iptalDinleyici, { once: true });
    zamanlayici = sureGecerli ? setTimeout(() => {
      if (bitti) return;
      bitti = true;
      temizle();
      reddet(new Error(mesaj));
    }, Math.max(1, ms)) : null;
    vaat.then(
      v => { if (bitti) return; bitti = true; temizle(); coz(v); },
      h => { if (bitti) return; bitti = true; temizle(); reddet(h); }
    );
  });
}

let aktifKopruSayaci = 0;
/* Köprü fetch'i kurulurken ÖNCEKİ global fetch saklanır ve sayaç sıfıra
   döndüğünde AYNEN geri konur. Eskiden modül yüklenirken yakalanan
   `YEREL_FETCH` geri yazılıyordu; butik sarmalayıcılar (web fetch shim,
   Capacitor taşıma katmanı) sonradan kurulduysa yanlış katman geri geliyor
   ve SONRAKİ taramalar sessizce 0 kaynak dönüyordu (ölçüldü 2026-11-13:
   aynı sayfada 1. tarama 29 kaynak, sonraki taramalar 0). */
let kopruOncesiFetch = null;

/**
 * Tek sağlayıcıyı çözer.
 * @returns {{kaynaklar: object[], iz: object[], kodAdi: string, sure: number, hata: string|null}}
 */
export const DEVRE_KESICI_SURE_MS = 10 * 60 * 1000; // 10 dk bekleme
export const DEVRE_KESICI_ESIK = 2; // art arda 2 sert hata
const DEVRE_KESICI = new Map();

/** Testler veya kullanıcı yeniden denemesi için oturum içi devre kesiciyi sıfırlar. */
export function devreKesiciSifirla(id = null) {
  if (id) DEVRE_KESICI.delete(id);
  else DEVRE_KESICI.clear();
}

/** Sağlayıcının devre kesici durumunu döndürür. */
export function devreKesiciDurumu(id) {
  const rec = DEVRE_KESICI.get(id);
  if (!rec) return { acik: false, ardisikHata: 0, kalanMs: 0, sonNeden: null };
  const kalan = rec.acikKadar ? Math.max(0, rec.acikKadar - Date.now()) : 0;
  if (rec.acikKadar && kalan <= 0) {
    DEVRE_KESICI.delete(id);
    return { acik: false, ardisikHata: 0, kalanMs: 0, sonNeden: null };
  }
  return {
    acik: Boolean(rec.acikKadar && kalan > 0),
    ardisikHata: rec.ardisikHata,
    kalanMs: kalan,
    sonNeden: rec.sonNeden || null,
  };
}

function sertHataMi(hata) {
  if (!hata) return false;
  const s = String(hata);
  if (s === 'kayit-yok' || s === 'tur-desteklenmiyor' || s === 'devre-kesici-acik') return false;
  return s === 'butce-asim'
    || s === 'yukleme-asim'
    || s === 'ag-zaman-asimi'
    || s === 'ag-hatasi'
    || s === 'cekirdek-yok'
    || /403|ssl|tls|econnreset|etimedout|enotfound|fetch failed|timeout|abort|network|socket|502|503/i.test(s);
}

function devreKesiciKaydet(id, { basarili = false, hata = null, disIptal = false } = {}) {
  if (!id || disIptal) return;
  if (basarili) {
    DEVRE_KESICI.delete(id);
    return;
  }
  if (!hata) {
    // Katalogda yok (404 / boş 200): ceza verilmez, ardışık sert hata sayacı sıfırlanır.
    const mevcut = DEVRE_KESICI.get(id);
    if (mevcut && !mevcut.acikKadar) DEVRE_KESICI.delete(id);
    return;
  }
  if (!sertHataMi(hata)) return;
  const onceki = DEVRE_KESICI.get(id) || { ardisikHata: 0, acikKadar: 0, sonNeden: null };
  const yeniSayac = onceki.ardisikHata + 1;
  const acikKadar = yeniSayac >= DEVRE_KESICI_ESIK ? Date.now() + DEVRE_KESICI_SURE_MS : 0;
  DEVRE_KESICI.set(id, {
    ardisikHata: yeniSayac,
    acikKadar,
    sonNeden: String(hata).slice(0, 120),
  });
  if (acikKadar > 0 && typeof window !== 'undefined') {
    try { gerektigindeYenile(undefined, { aktifKodlar: new Set(KAYIT.keys()) }); } catch (_) {}
    try { otaPaketiGerektigindeYenile({ zorla: true, onAlanGuncelle: (kod, bilgi) => { if (bilgi?.primary) alanYedekOnayla(kod, bilgi.primary); } }); } catch (_) {}
  }
}

export async function kaynakCoz({
  id,
  tur = 'movie',
  tmdbId = '',
  imdbId = '',
  season = 1,
  episode = 1,
  signal,
  butceMs = saglayiciTavani(),
} = {}) {
  const ham = kayitGetir(id);
  // KAYIT anahtarı zaten kahraman kodu; normalizeEt onu okur.
  const kayit = ham ? { ...ham, kodAdi: id } : null;
  const iz = izleyiciDefteri();
  const t0 = Date.now();

  if (!kayit) {
    iz.koy('kayit-yok', { id });
    return { kaynaklar: [], iz: iz.ozet(), kodAdi: null, sure: 0, hata: 'kayit-yok' };
  }
  if (!turDestekler(kayit, tur)) {
    iz.koy('tur-desteklenmiyor', { tur });
    return { kaynaklar: [], iz: iz.ozet(), kodAdi: kayit.kodAdi, sure: 0, hata: 'tur-desteklenmiyor' };
  }
  if (devreKesiciDurumu(id).acik) {
    iz.koy('devre-kesici-acik', {});
    return { kaynaklar: [], iz: iz.ozet(), kodAdi: kayit.kodAdi, sure: 0, hata: 'devre-kesici-acik' };
  }

  const { signal: siny, birak } = iptalSinyali(signal, butceMs);
  // ÇEKİRDEĞE GİDEN TÜR SADELEŞTİRİLİR: çekirdekler yalnız 'tv'/'movie' anlar.
  // `tur:'anime'` doğrudan geçirilince Nightwing gibi çekirdekler içeriği FİLM
  // sanıp "Eşleşen anime bulunamadı" diyordu (ölçülen: tur=anime → 0 kaynak,
  // tur=tv → 10 kaynak). Anime/çizgi film/çocuk içeriği sağlayıcılarda dizi
  // gibi davranır.
  const cekirdekTur = (() => {
    const t = String(tur || '').toLowerCase();
    const diziGibi = ['tv', 'series', 'anime', 'animeseries', 'cizgifilm', 'cartoon', 'animation', 'kids'];
    return diziGibi.includes(t) ? 'tv' : 'movie';
  })();
  if (aktifKopruSayaci === 0 && typeof globalThis.fetch === 'function' && globalThis.fetch !== kopruFetch) {
    kopruOncesiFetch = globalThis.fetch;
  }
  aktifKopruSayaci++;
  globalThis.fetch = kopruFetch;          // köprü paralel çekirdekler bitene kadar açık kalır
  iz.koy('basladi', { kodAdi: kayit.kodAdi, tur, tmdbId, season, episode });

  try {
    const cekirdek = await yarisla(cekirdekAl(id), butceMs, 'yukleme-asim', siny);
    if (!cekirdek) {
      iz.koy('cekirdek-yok', {});
      // ÖLÇÜLEN SESSİZ ÖLÜM (D): çekirdek yüklenemezse boş liste dönüyordu,
      // kullanıcı da arayüz de bunu hiç görmüyordu. Sayılabilir olması için
      // hata kodu zaten `hata:'cekirdek-yok'` ile taşınıyor (üzerden sayılır);
      // buraya yalnız log görünürlüğü eklendi — davranış (boş liste) aynı.
      console.warn(`[kahraman] ${id}: cekirdek-yok — sağlayıcı bu içerikte 0 kaynakla kapandı`);
      devreKesiciKaydet(id, { basarili: false, hata: 'cekirdek-yok', disIptal: Boolean(signal?.aborted) });
      return { kaynaklar: [], iz: iz.ozet(), kodAdi: kayit.kodAdi, sure: Date.now() - t0, hata: 'cekirdek-yok' };
    }
    // ── KİMLİK: IMDb numarası varsa ÖNCE o denenir ───────────────────────
    // Neden (ölçüldü 2026-10-16): çekirdekler eline TMDB id geçtiğinde, kendi
    // gömülü —herkesçe bilinen ve kota YEMİŞ— TMDB anahtarlarıyla IMDb
    // numarası çözmeye çalışıyor. Kota dolunca ("Sayfa yüklenemedi: HTTP 429")
    // daha İLK adımda boş dönüyorlardı: içerik kaynakta VAR olsa bile.
    // Bizde IMDb numarası zaten var; verildiğinde o adım TAMAMEN atlanır.
    // Boş dönerse sayısal TMDB id ile bir kez daha denenir (bazı anime
    // çekirdekleri TMDB id bekliyor).
    const kimlikler = [];
    const tt = /^tt\d{5,10}$/.test(String(imdbId || '').trim()) ? String(imdbId).trim() : '';
    const sayisal = tmdbId ? String(tmdbId) : '';
    // Kayıt `kimlik: 'tmdb'` bildirirse sıra tersine döner: bazı çekirdekler
    // (ör. Star-Lord) IMDb numarasıyla hiç çalışmıyor, sayısal numara istiyor.
    if (kayit.kimlik === 'tmdb') {
      if (sayisal) kimlikler.push(sayisal);
      if (tt) kimlikler.push(tt);
    } else {
      if (tt) kimlikler.push(tt);
      if (sayisal) kimlikler.push(sayisal);
    }
    if (!kimlikler.length) kimlikler.push('');

    let ham = null;
    for (let i = 0; i < kimlikler.length; i++) {
      const kimlik = kimlikler[i];
      const kalan = butceMs - (Date.now() - t0);
      if (i > 0 && kalan < 5000) { iz.koy('kimlik-yedek-dusulmedi', { kalan }); break; }
      // eslint-disable-next-line no-await-in-loop
      ham = await yarisla(
        cekirdek(kimlik, cekirdekTur, Number(season) || 1, Number(episode) || 1),
        Math.max(1, i === 0 ? butceMs : kalan),
        'butce-asim',
        siny
      );
      iz.koy('yanit', {
        kimlik: /^tt/i.test(kimlik) ? 'imdb' : 'tmdb',
        adet: Array.isArray(ham) ? ham.length : 0
      });
      if (Array.isArray(ham) && ham.length > 0) break;
    }

    const kaynaklar = (Array.isArray(ham) ? ham : [])
      .map(oge => normalizeEt(oge, kayit))
      .filter(Boolean);
    iz.koy('normalize', { gecen: kaynaklar.length });
    // Bu kayıt bu içerikte yayın üretti → "canlı". Sıradaki taramalar bunu ÖNCE
    // dener (bütçe sınırlı, verimsiz kayıtlar sona iter). Yayın ÜRETMEME
    // canlılığı düşürmez: birçok kaynakta o içerik sadece yoktur.
    if (kaynaklar.length) canlıKaydet(id);
    devreKesiciKaydet(id, { basarili: kaynaklar.length > 0, hata: null, disIptal: Boolean(signal?.aborted) });
    return { kaynaklar, iz: iz.ozet(), kodAdi: kayit.kodAdi, sure: Date.now() - t0, hata: null };
  } catch (hata) {
    const mesaj = String(hata?.message || hata);
    devreKesiciKaydet(id, { basarili: false, hata: mesaj, disIptal: Boolean(signal?.aborted) });
    iz.koy('hata', { mesaj });
    return {
      kaynaklar: [],
      iz: iz.ozet(),
      kodAdi: kayit.kodAdi,
      sure: Date.now() - t0,
      hata: mesaj,
    };
  } finally {
    aktifKopruSayaci = Math.max(0, aktifKopruSayaci - 1);
    if (aktifKopruSayaci === 0) {
      const geri = kopruOncesiFetch || YEREL_FETCH;
      if (geri) globalThis.fetch = geri;
      kopruOncesiFetch = null;
    }
    birak();
  }
}

/* ── HATA GÖRÜNÜRLÜĞÜ (ölçüm raporu D, 2026-10-28) ──────────────────────
   Ölçülen sessiz ölüm: havuz başına ağ hatası ve 'cekirdek-yok' sonuçları
   tüketiciye hiç ulaşmıyordu ("kaynak az" ile "sağlayıcılar ölü" ayırt
   edilemiyordu). ADDITIVE yüzey:
     - saglayiciBitti(kayıt) geri çağrısı: her sağlayıcı taraması bittiğinde
       {ad, kodAdi, kaynakSayisi, hata, kod, sure} taşır (esnek; eski
       tüketiciler hiç geçirmez).
     - kaynakTara dönüşüne eklenen `hataOzeti`: {cekirdekYok, yuklemeAsim,
       butceAsim, agHatasi, detaylar:[{ad,kod}]}. Mevcut alanlar AYNEN durur.
   Davranış değişikliği YOK: liste, sıra, bütçe, iptal mantığı aynı. */
const BILINEN_HATA_KODLARI = new Set([
  'cekirdek-yok', 'kayit-yok', 'tur-desteklenmiyor', 'butce-asim', 'yukleme-asim', 'devre-kesici-acik',
]);
function hataKodu(hata) {
  if (!hata) return null;
  return BILINEN_HATA_KODLARI.has(hata) ? hata : 'ag-hatasi';
}
function bosHataOzeti() {
  return { cekirdekYok: 0, yuklemeAsim: 0, butceAsim: 0, agHatasi: 0, detaylar: [] };
}
function hataOzetiCikar(sonucHaritasi) {
  const ozet = bosHataOzeti();
  for (const [ad, is] of sonucHaritasi) {
    const h = is?.hata;
    if (!h) continue;
    const kod = hataKodu(h);
    if (kod === 'cekirdek-yok') ozet.cekirdekYok += 1;
    else if (kod === 'yukleme-asim') ozet.yuklemeAsim += 1;
    else if (kod === 'butce-asim') ozet.butceAsim += 1;
    else if (kod === 'ag-hatasi') ozet.agHatasi += 1;
    if (kod !== 'kayit-yok' && kod !== 'tur-desteklenmiyor') {
      ozet.detaylar.push({ ad, kod });
    }
  }
  return ozet;
}

/**
 * Bir tür için TÜM sağlayıcıları tarar: sabit havuz + toplam bütçe.
 * Bütçe dolunca bekleyenler iptal edilir (fırlatmaz), toplanan korunur.
 * Sıra `onerilenSira` ile belirlenir: daha önce yayın verenler önce denenir.
 * @returns {{sonuc: Map<string, object>, sure: number, izlener: string[], hataOzeti: object}}
 */
export async function kaynakTara({
  tur = 'movie',
  tmdbId = '',
  imdbId = '',
  season = 1,
  episode = 1,
  izinliCekirdekler = null,
  signal,
  butceMs = taramaButcesi(),
  izleyici = () => {},
  saglayiciBitti = null, // ADDITIVE: isteğe bağlı sağlayıcı-bazlı tamamlanma olayı
} = {}) {
  const t0 = Date.now();
  // KAPALI kayıtlar (ölçümde doğrulanmış) hiç denenmez; kalanı verim sırasıyla.
  // tavaniMs çekirdekleri (gizli-WebView kullanıcıları) kararlı biçimde SONRA:
  // tek sıralı çözücü kuyruğunda sıra kapmak için ilk hızlı çekirdekler bitince
  // başlasınlar — ölçüm 2026-10-25: arkada kalıp "çözücü meşgul" yüzünden
  // Arcturus sessiz 0 dönüyordu (solo test: 3 kaynak / 14,5 sn).
  const izinliSet = (Array.isArray(izinliCekirdekler) && izinliCekirdekler.length)
    ? new Set(izinliCekirdekler.map((x) => String(x || '').toLowerCase()))
    : null;
  const hedefler0 = onerilenSira(kayitListesi(tur))
    .filter(([ad, kayıt]) => (izinliSet ? izinliSet.has(String(ad || '').toLowerCase()) : kayıt?.durum !== 'kapali'));
  const turKucuk = String(tur || '').toLowerCase();
  const hedefler1 = (turKucuk === 'anime' || turKucuk === 'animeseries')
    ? [...hedefler0].sort((a, b) => (a[1]?.turler?.includes('anime') ? 0 : 1) - (b[1]?.turler?.includes('anime') ? 0 : 1))
    : (turKucuk === 'cizgifilm' || turKucuk === 'cartoon' || turKucuk === 'animation' || turKucuk === 'kids')
      ? [...hedefler0].sort((a, b) => (a[1]?.turler?.includes('cizgifilm') ? 0 : 1) - (b[1]?.turler?.includes('cizgifilm') ? 0 : 1))
      : hedefler0;
  // Tier-1 (hızlı düz HTTP/JSON) çekirdekler önce başlar, Tier-2 (CF/yavaş) arkadan gelir
  const hedefler = [...hedefler1].sort((a, b) => ((a[1]?.tier === 2 ? 1 : 0) - (b[1]?.tier === 2 ? 1 : 0)));
  const sonuc = new Map();
  const izlener = [];
  if (!hedefler.length || !tmdbId) {
    // ÖLÇÜLEN SESSİZ DÜŞÜŞ (D, 2026-10-29): tmdbId boşsa tarama hiç başlamıyor,
    // tüketici "0 kaynak" ile "tarama yapılamadı"nı ayırt edemiyordu. Davranış
    // aynı (boş dönüş); yalnız tek satırlık log sinyali eklendi.
    if (!tmdbId && hedefler.length) console.warn(`[kahraman] tarama başlamadı: tmdbId boş (${hedefler.length} kayıt denemeden düştü)`);
    return { sonuc, sure: 0, izlener, toplam: hedefler.length, hataOzeti: bosHataOzeti() };
  }

  const { signal: siny, birak } = iptalSinyali(signal, butceMs);

  // Kayıt başına süre: TOPLAM bütçe değil, kendi tavanı. Aksi hâlde tek ağır
  // kazıcı tüm payı yiyip kalan kayıtları aç bırakıyordu.
  // Gizli-WebView kullanan kayıtlar (tavaniMs) gerçek tarayıcı çözümlemesi
  // için geniş tavan ister — ölçülen: Turnstile + cfg POST zinciri 15 sn'ye
  // sığmıyor (cihaz 2026-10-18: butce-asim).
  // Sabit boyutlu havuz: aynı anda en fazla HAVUZ_BOYU çekirdek çalışır,
  // biten işin yerine sıradaki girer. Toplam bütçe yine yukarıda bağlanır.
  // Çözücü çekirdekler (tavaniMs) TEK ZİNCİRDE sıralı koşar: gizli-WebView
  // kuyruğu tek sıralı; eşzamanlı girişte kaybedenler "meşgul" ile 0 dönüyor
  // (ölçüm 2026-10-25). Zincir sırası oncelik'e göre: Arcturus hep ilk alır.
  const tekCoz = async ([id, kayıt]) => {
    const tavan = Math.min(butceMs, kayıt?.tavaniMs || saglayiciTavani());
    const is = await kaynakCoz({ id, tur, tmdbId, imdbId, season, episode, signal: siny, butceMs: tavan });
    sonuc.set(id, is);
    izlener.push(id);
    // cihazda progressive dolum: her sağlayıcı bitince haber ver
    if (is.kaynaklar.length) izleyici(is);
    // ADDITIVE (D): sağlayıcı-bazlı tamamlanma/hata olayı — hata olan
    // sağlayıcılar da bildirilir (sessiz ölüm görünür olsun). Tüketici
    // hatası havuzu asla durdurmaz.
    if (typeof saglayiciBitti === 'function') {
      try {
        saglayiciBitti({
          ad: id,
          kodAdi: is?.kodAdi || id,
          kaynakSayisi: is?.kaynaklar?.length || 0,
          hata: is?.hata || null,
          kod: hataKodu(is?.hata),
          sure: is?.sure || 0,
        });
      } catch (_) { /* izleyici hatası taramayı bozmaz */ }
    }
    return is;
  };
  const tumGorevler = hedefler
    .filter(([id]) => !devreKesiciDurumu(id).acik)
    .map((h) => () => tekCoz(h));
  const etkinHavuz = (typeof window !== 'undefined' && window.CinePulseDesktop?.isDesktop) ? 6 : HAVUZ_BOYU;
  const isler = [havuzIslet(tumGorevler, etkinHavuz, () => Boolean(siny?.aborted))];

  try {
    await yarisla(Promise.allSettled(isler), butceMs, 'toplam-butce-asim', siny);
  } catch (_) {
    /* bütçe doldu: bekleyenler düşer, toplananlar korunur */
  }
  birak();
  // SESSİZ DÜŞME ONARIMI (ölçüm raporu D, kullanıcı 2026-10-28: "sağlayıcılar
  // sessizce düşüyor"). Bütçe dolunca havuz `birakti()` ile kuyruğu bırakır,
  // çözücü zinciri `siny.aborted` ile çıkar; HENÜZ ÇALIŞMAMIŞ ya da bitmemiş
  // sağlayıcılar `sonuc`'a hiç girmediği için hataOzeti'nde de görünmüyordu —
  // "51 kayıttan 12'si denendi, 39'u bütçe yedi" bilgisi tüketiciye (aggregator
  // → saglayiciHatasi → tek toplu sinyal) hiç ulaşmıyordu. Deneyemeyen her kayıt
  // artık 'butce-asim' koduyla özetlenir. ADDITIVE: mevcut alanlar aynı.
  const hataOzeti = hataOzetiCikar(sonuc);
  let denemeyen = 0;
  for (const [ad] of hedefler) {
    if (sonuc.has(ad)) continue;
    denemeyen += 1;
    hataOzeti.butceAsim += 1;
    hataOzeti.detaylar.push({ ad, kod: 'butce-asim' });
  }
  if (denemeyen) {
    console.warn(`[kahraman] ${denemeyen}/${hedefler.length} kayıt bütçe yetmediği için hiç denenemedi — hataOzeti'nde 'butce-asim' olarak işaretlendi`);
  }
  return { sonuc, sure: Date.now() - t0, izlener, toplam: hedefler.length, hataOzeti };
}

/* Cihaz doğrulama kancası: kaynak taramasını CDP'den ölçebilmek için yalnız
   yerel köprüsü olan WebView'da (cihaz) tarama işlevini yayınlar. Tarayıcıda
   ve testte tanımsız kalır; arayüz bunu hiç okumaz. */
try {
  if (typeof window !== 'undefined' && window.CinePulseNative?.getApiOrigin) {
    window.__cpKaynakTara = kaynakTara;
    window.__cpKaynakCoz = kaynakCoz; // cihaz teşhisi: tek çekirdeği sıraya almadan ölç
    window.__cpKopruFetch = kopruFetch; // cihaz teşhisi: köprülmüş tek istek
  }
} catch (_) { /* köprü yoksa sessizce geç */ }

/** Test/diagnostic: kayıt bütünlüğü. */
export function kayitDurumu() {
  const kodAdlari = new Set();
  const cakisma = [];
  for (const [ad] of HARITA()) {
    if (kodAdlari.has(ad)) cakisma.push(ad);
    kodAdlari.add(ad);
  }
  const degerler = [...HARITA().values()];
  return {
    toplam: HARITA().size,
    cekirdek: new Set(degerler.map(k => k.dosya).filter(Boolean)).size,
    cakisma,
    film: degerler.filter(k => k.turler.includes('movie')).length,
    dizi: degerler.filter(k => k.turler.includes('tv')).length,
    kapali: degerler.filter(k => k.durum === 'kapali').length,
  };
}
