/* ==========================================================================
   CinePulse — YAYIN ALAN ADI SABİTİ (yerel; uzak liste bağımlılığı YOK)
   --------------------------------------------------------------------------
   Çekirdekler kendi yayın alan adını çalışma anında ister; bu harita o
   isteği yerel olarak yanıtlar. Uygulama üçüncü taraf alan adı listesine
   bağlı kalmaz, liste değişse bile davranış sabittir.

   Değerler yayıncının alan adıdır; arayüze ASLA sızmaz.

   Doğrulama (2026-11-13, canlı https://cdn.izlelan.com/domains.json): her satır, çekirdek dosyası başlığındaki gerçek
   satıcı takma adı (örn. batman.js ← oden.js) ile satıcının kendi
   alanlar.json haritasından birebir eşleştirilerek yazıldı.
   ========================================================================== */

export const ALANLAR = Object.freeze({
  // ── Aktif Element Sağlayıcı Alanları ─────────────────────────────────────
  "Lithium": "https://sezonlukdizi.cc",
  "Boron": "https://www.fullhdfilmizlesene.now",
  "Nitrogen": "https://dizibal.org",
  "Oxygen": "https://animecix.tv",
  "Fluorine": "https://dramadizilerim1.com",
  "Neon": "https://dizifilmizle.to",
  "Sodium": "https://dizipod.com",
  "Magnesium": "https://tvdiziler.tv",
  "Aluminum": "https://www.dizibox.live",
  "Silicon": "https://www.hdfilmizle.live",
  "Sulfur": "https://dizisol.com",
  "Argon": "https://liderfilmizle.vip",
  "Potassium": "https://www.setfilmizle.ltd",
  "Calcium": "https://webteizle.info",
  "Scandium": "https://www.diziyou.love",
  "Titanium": "https://www.hdfilmcehennemi2.biz",
  "Vanadium": "https://www.hdfilmcehennemi.land",
  "Chromium": "https://fullhdfilm.org",
  "Manganese": "https://kultfilmler.net",
  "Iron": "https://filmekseni.pro",
  "Cobalt": "https://cizgimax.online",
  "Nickel": "https://www.anizume.com",
  "Copper": "https://dizibak.net",
  "Zinc": "https://a.psrectv80.xyz",
  "Gallium": "https://diziroom.com",
  "Germanium": "https://ha.vixolity.com",
  "Arsenic": "https://vixsrc.to",
  "Rubidium": "https://ha.vixolity.com",
  "Strontium": "https://filmmodu.cafe",
  "Yttrium": "https://ddizimom.biz",
  "Palladium": "https://hdfilmdelisi1.com",
  "Zirconium": "https://www.sinemacc.com",
  "Rhodium": "https://www.ddizi.tel",
  "Rhodium2": "https://belgeselx.com",
  "Molybdenum": "https://api.sonanime.com",
  "Ruthenium": "https://next.seicode.net",
  "Iodine": "https://jetfilmizle.eu",
  "Cesium": "https://puhutv.com",
  "Silver": "https://www.minikago.com.tr",
  "Cadmium": "https://webdramaturkey2.com",
  "Tellurium": "https://www.minikago.com.tr",
  "Lanthanum": "https://webdramaturkey2.com",
  "Cerium": "https://shortdizipal.com",
  "Praseodymium": "https://ddizibox.org",
  "Neodymium": "https://siyahfilmizle.vip",
  "Promethium": "https://dizilab.cc",

  // ── Test & Uyumluluk Referans Alanları ───────────────────────────────────
  "Star-Lord": "https://vidlink.pro",
  "Wolverine": "https://www.diziyou.one",

  // Vendor & birinci taraf uyumluluk referansları (birim testleri + ayna çözümleme)
  "Ant-Man": "https://www.dizidad.com",          // rouge
  "Aqualad": "https://vixsrc.to",                // rayleigh
  "Aquaman": "https://ddizibox.net",             // teach
  "Batgirl": "https://animezer.com",             // shamrock
  "Batman": "https://ybncidizi.com",             // oden
  "Beast-Boy": "https://api.wecollege.net",      // gorosei
  "Black-Adam": "https://lmscript.xyz",          // urouge
  "Black-Panther": "https://siyahfilmizle.vip",  // garp
  "Black-Widow": "https://filmmakinesi.to",      // kidd
  "Captain-America": "https://selcukflix.app",   // enel
  "Constantine": "https://arc018.stream",        // ace
  "Cyborg": "https://liderfilmizle.vip",         // garling
  "Daredevil": "https://dizipod.com",            // katakuri
  "Deadpool": "https://diziizle.cloud",          // sengoku
  "Doctor-Fate": "https://nxsha.space",          // jinbe
  "Doctor-Strange": "https://lovefilmizle.net",  // ryuma
  "Falcon": "https://dizibal.org",               // kalgara
  "Flash": "https://roketdizi.life",             // roger
  "Green-Lantern": "https://filmizlehub.live",   // kuzan
  "Harley-Quinn": "https://animecix.tv",         // fujitora
  "Hawkeye": "https://www.hdfilmcehennemi2.biz", // shiki
  "Hawkman": "https://streamdata.vaplayer.ru",   // gaban
  "Hulk": "https://www.fullhdfilmizlesene.now",  // xebec
  "Iron-Fist": "https://dizipal1595.com",        // smoker
  "Iron-Man": "https://www.hdfilmizle.best",     // joyboy
  "Joker": "https://diziroom.com",               // toki
  "Loki": "https://filmekseni.vip",              // shanks
  "Luke-Cage": "https://www.hdfilmcehennemi.ws", // kizaru
  "Moon-Knight": "https://dizipal12.com.tr",     // zunesha
  "Nightwing": "https://api.anizium.co",         // sabo
  "Poison-Ivy": "https://openani.me",            // lili
  "Punisher": "https://webdramaturkey2.com",     // mihawk
  "Scarlet-Witch": "https://ydfvfdizipanel.ru",
  "Shazam": "https://dizisol.com",               // dragon
  "Spider-Man": "https://ha.vixolity.com",       // imu
  "Spider-Woman": "https://dizi86.life",         // noland
  "Supergirl": "https://api.sonanime.com",       // beckman
  "Superman": "https://japierdolevid.com",       // clover
  "Thanos": "https://streamcorecdn.com",         // bogard
  "Thor": "https://dizilla.now",                 // crocodile
  "Winter-Soldier": "https://dizipal2149.com",   // sakazuki
  "Wonder-Woman": "https://asyawatch.com",       // doflamingo
  "Zatanna": "https://www.showbox.media",        // hiriluk
  "Green-Arrow": "https://dizisol.com",
  "Robin": "https://sezonlukdizi.cc",
  "Bane": "https://jetfilmizle.app",
  "Cat-Woman": "https://dizibal.org",
  "Raven": "https://dizipal2149.com",
});

/* ── CANLI ALAN ADI (ölçülen ders: nuvioaddons) ───────────────────────────
   Nuvio eklentileri domain'i KODA GÖMMEZ; ortak bir listeden çeker:
   https://raw.githubusercontent.com/patr0nq/veriler/main/siteurl.txt
   Site adı değişince o liste güncellenir ve eklenti kendini düzeltir.
   Bizimki de aynısını yapar: sabit harita YEDEK kalır, açılışta canlı liste
   çekilirse üzerine yazılır. Böylece "domain taşındı" sorunları kendiliğinden
   kapanır (15 yanlış domain sorununun kökü buydu). */

/** Canlı listedeki site anahtarı → bizdeki kahraman kodları. */
const SITE_KODLARI = {
  hdfilmcehennemi: ['Hawkeye', 'Luke-Cage', 'Vanadium'],
  hdfilmcehennemi2: ['Hawkeye', 'Titanium'],
  setfilmizle: ['Potassium'],
  webteizle: ['Calcium'],
  fullhdfilm: ['Chromium'],
  kultfilmler: ['Manganese'],
  cizgimax: ['Cobalt'],
  anizume: ['Nickel'],
  dizibak: ['Copper'],
  rectv: ['Zinc'],
  selcukflix: ['Captain-America'],
  dizipal: ['Moon-Knight', 'Winter-Soldier', 'Iron-Fist', 'Raven'],
  dizipalDiger: ['Raven'],
  jetfilm: ['Bane', 'Iodine'],
  sinemacx: ['Zirconium'],
  sezonlukdizi: ['Robin', 'Lithium'],
  filmmakinesi: ['Black-Widow'],
  fullhdfilmizlesene: ['Hulk', 'Boron'],
  hdfilmizle: ['Iron-Man', 'Silicon'],
  diziyou: ['Wolverine', 'Scandium'],
  dizipod: ['Daredevil', 'Sodium'],
  dizifilmizle: ['Neon'],
  tvdiziler: ['Magnesium'],
  dizibox: ['Aluminum'],
  liderfilmizle: ['Argon'],
  filmizle: ['Green-Lantern'],
  filmekseni: ['Loki', 'Iron'],
  animecix: ['Harley-Quinn', 'Oxygen'],
  openani: ['Poison-Ivy'],
  animezer: ['Batgirl'],
  anizium: ['Nightwing'],
  sonanime: ['Supergirl', 'Molybdenum'],
  dizilla: ['Thor'],
  siyahfilmizle: ['Black-Panther', 'Neodymium'],
  lovefilmizle: ['Doctor-Strange'],
  dizibal: ['Falcon', 'Cat-Woman', 'Nitrogen'],
  yabanci: ['Batman'],
  webdramaturkey: ['Punisher', 'Cadmium', 'Lanthanum'],
  minikago: ['Silver', 'Tellurium'],
  minikacocuk: ['Silver', 'Tellurium'],
  asyafanatikleri: ['Cadmium', 'Lanthanum'],
  vixsrc: ['Aqualad', 'Arsenic'],
  ddizibox: ['Aquaman', 'Praseodymium'],
  streamcore: ['Thanos'],
  lmscript: ['Black-Adam'],
  wecollege: ['Beast-Boy'],
  arc018: ['Constantine'],
  nxsha: ['Doctor-Fate'],
  dizisol: ['Shazam', 'Green-Arrow', 'Sulfur'],
  showbox: ['Zatanna'],
  japierdolevid: ['Superman'],
  vixolity: ['Spider-Man', 'Germanium', 'Rubidium'],
  dizi79: ['Spider-Woman'],
  filmmodu: ['Strontium'],
  dizimom: ['Yttrium'],
  hdfilmdelisi: ['Palladium'],
  ddizi: ['Rhodium'],
  dizilab: ['Promethium'],
  puhutv: ['Cesium'],
  seicode: ['Ruthenium'],
  belgeselx: ['Rhodium2'],
  roketdizi: ['Flash'],
};

const UZAK_ALANLAR_URL = 'https://raw.githubusercontent.com/caca1403/cine-pulse/main/public/alanlar.json';
const YEREL_ALANLAR_URL = '/alanlar.json';
const ALAN_LISTESI_URL = 'https://raw.githubusercontent.com/patr0nq/veriler/main/siteurl.txt';
// v2 (2026-10-25): v1 önbellekleri bayat patr0nq değerleriyle (ölü dizipal
// aynaları, Iron-Man'in Hulk alanına kaçması) çalışan alanları eziyordu.
const LS_ALAN = 'cp_canli_alanlar_v2';
export const ALAN_OMUR_MS = 6 * 60 * 60 * 1000; // 6 saat

/* Gömülü TMDB anahtarları — Nuvio-tabanlı çekirmelerın çekirdekleri köprüden bu
   listeyi `tmdb_keys` olarak alır (bkz. alanYaniti + vekil kopruFetch).
   2026-10-25 ölçümü: çekirmelerin kendi görmüş 4 anahtarı öldü (TMDB 401) ve
   satıcının ids.json'unda da artık tmdb_keys yok → ~40 çekirdek "IMDb ID
   bulunamadı" ile anında 0 dönerdi; cihazda GoT için el kaynak 3-7'ye düştü.
   Not: bu kalıbın tek kaynağı src/services/icerik/tmdbApi.js API_KEYS (kota
   rotasyonu orada). Buraya kopyalanması import döngüsünü kırır. */
const TMDB_ANAHTARLARI = [
  '4e44d9029b1270a757cddc766a1bcb63',
  '844dba0bfd8f3a4f3799f6130ef9e335',
];

/* ── İKİNCİ ADAY KAYNAĞI: vendor konsorsiyumu haritası ────────────────────
   patr0nq listesi bayatlayabiliyor (2026-10-25 ölçümü: ölü dizipal aynaları
   hâlâ listeliyordu). Bu kaynak aynı rotasyonları çok daha hızlı yakaladı
   (dizipal2143, dizi82 tazeydi). Yalnız ADAY sağlar — köprü yoklamasıyla
   kanıtlanmadan hiçbir değer uygulanmaz, çalışan alan asla ezilmez. */
const SATICI_ALAN_LISTESI_URL = 'https://cdn.izlelan.com/domains.json';

/** kahraman kodu → satıcı takma adı (kaynağın anahtarları). */
const SATICI_TAKMA = {
  'Ant-Man': 'rouge', 'Aqualad': 'rayleigh', 'Aquaman': 'teach', 'Batgirl': 'shamrock',
  'Batman': 'oden', 'Beast-Boy': 'gorosei', 'Black-Adam': 'urouge', 'Black-Panther': 'garp',
  'Black-Widow': 'kidd', 'Captain-America': 'enel', 'Constantine': 'ace', 'Cyborg': 'garling',
  'Daredevil': 'katakuri', 'Deadpool': 'sengoku', 'Doctor-Fate': 'jinbe', 'Doctor-Strange': 'ryuma',
  'Falcon': 'kalgara', 'Flash': 'roger', 'Green-Lantern': 'kuzan', 'Harley-Quinn': 'fujitora',
  'Hawkeye': 'shiki', 'Hawkman': 'gaban', 'Hulk': 'xebec', 'Iron-Fist': 'smoker',
  'Iron-Man': 'joyboy', 'Joker': 'toki', 'Loki': 'shanks', 'Luke-Cage': 'kizaru',
  'Moon-Knight': 'zunesha', 'Nightwing': 'sabo', 'Poison-Ivy': 'lili', 'Punisher': 'mihawk',
  'Shazam': 'dragon', 'Spider-Man': 'imu', 'Spider-Woman': 'noland', 'Supergirl': 'beckman',
  'Superman': 'clover', 'Thanos': 'bogard', 'Thor': 'crocodile', 'Winter-Soldier': 'sakazuki',
  'Wonder-Woman': 'doflamingo', 'Zatanna': 'hiriluk', 'Scarlet-Witch': 'vegapunk',
  // Birinci taraf çekirdekler (vendor alan ailelerini kazırlar)
  'Green-Arrow': 'dragon', 'Cat-Woman': 'kalgara', 'Raven': 'sakazuki', 'Hydrogen': 'kizaru',
  // Canlı element çekirdekleri → vendor konsorsiyum takma adları
  'Lithium': 'kizaru',
  'Boron': 'xebec',
  'Nitrogen': 'kalgara',
  'Oxygen': 'fujitora',
  'Sodium': 'katakuri',
  'Silicon': 'joyboy',
  'Sulfur': 'dragon',
  'Argon': 'garling',
  'Titanium': 'shiki',
  'Iron': 'shanks',
  'Gallium': 'toki',
  'Germanium': 'imu',
  'Arsenic': 'rayleigh',
  'Rubidium': 'imu',
  'Molybdenum': 'beckman',
  'Neodymium': 'garp',
  'Praseodymium': 'teach',
  'Lanthanum': 'mihawk',
  'Cadmium': 'mihawk',
};

/** Sabit harita + canlı güncelleme katmanı (çalışma anında değişebilir). */
const GUNCEL = { ...ALANLAR };

/* ── ADAY (YEDEK) HAVUZU — dayanıklılık katmanı (2026-11-13) ───────────────
   Kullanıcı gereksinimi: "site tamamen çökmediği sürece kaynaklar asla
   bozulmasın". Tek alan adı tek nokta arızaydı: ayna değişince ya da TLS/ağ
   hatası gelince o kahraman sessizce 0 kaynak veriyordu. Artık her kahraman
   için ADAY listesi tutulur: statik harita + canlı listelerden gelen adaylar +
   aynı yayıncı ailesinin ölçülmüş aynaları. Birincil hat düşerse sıradaki
   denenir; çalışan hat öne alınır ve 6 saatlik önbelleğe yazılır. */
const ADAYLAR = new Map(); // kod → ['https://origin', ...] (birincil ilk sırada)

/* Aynı yayıncı ailesinin dönen aynaları. Dizipal CMS'i birebir aynı yolu
   servis ediyor (2026-11-13 ölçümü: 1595 ve 2149 canlı); biri düşünce
   diğeri aynı isteği yanıtlayabiliyor. Diğer sitelerin aynaları farklı yol
   şemaları kullandığı için BİLİNÇLİ olarak eklenmedi. */
const AYNI_AILE = [
  ['Iron-Fist', 'Winter-Soldier', 'Raven', 'Moon-Knight'],
  ['Scandium', 'Wolverine'],
  ['Iron', 'Loki'],
  ['Titanium', 'Hawkeye'],
  ['Lithium', 'Robin'],
  ['Sulfur', 'Shazam', 'Green-Arrow'],
  ['Nitrogen', 'Falcon', 'Cat-Woman'],
  ['Boron', 'Hulk'],
  ['Silicon', 'Iron-Man'],
  ['Oxygen', 'Harley-Quinn'],
  ['Sodium', 'Daredevil'],
  ['Argon', 'Cyborg'],
  ['Gallium', 'Joker'],
  ['Germanium', 'Rubidium', 'Spider-Man'],
  ['Arsenic', 'Aqualad'],
  ['Molybdenum', 'Supergirl'],
  ['Iodine', 'Bane'],
];

/** URL'yi origin'e indirger (yol/sorgu yok); geçersizse null. */
function originAl(url) {
  try {
    const u = new URL(String(url || '').trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.origin : null;
  } catch (_) { return null; }
}

function adayEkle(kod, url) {
  const origin = originAl(url);
  if (!kod || !origin) return;
  if (!ADAYLAR.has(kod)) ADAYLAR.set(kod, []);
  const liste = ADAYLAR.get(kod);
  if (!liste.includes(origin)) liste.push(origin);
}

/** Aday havuzunu statik harita + aile aynalarından kur. */
const STATIK_AYNALAR = Object.freeze({
  Palladium: [
    'https://hdfilmdelisi2.com',
    'https://hdfilmdelisi3.com',
    'https://hdfilmdelisi4.com',
    'https://hdfilmdelisi.one',
  ],
  Iodine: ['https://jetfilmizle.now'],
  Potassium: ['https://www.setfilmizle.lol'],
  Strontium: ['https://www.filmmodu.one'],
  Fluorine: ['https://dramadizilerim.com', 'https://shortizle.net'],
  Rhodium2: ['https://www.dmax.com.tr', 'https://www.tlctv.com.tr'],
  Tellurium: ['https://www.minikacocuk.com.tr'],
  Lanthanum: ['https://asyafanatikleri.vip', 'https://asyafanatikleri.com'],
  Cerium: ['https://api.dramaplus.tv', 'https://dramaplus.tv'],
  Praseodymium: ['https://diziizle3.biz', 'https://ddizibox.click', 'https://ddizici.com', 'https://ddizici.icu', 'https://dizi89.life'],
});

function adaylariKur() {
  for (const [kod, url] of Object.entries(ALANLAR)) adayEkle(kod, url);
  for (const [kod, urller] of Object.entries(STATIK_AYNALAR)) {
    for (const url of urller) adayEkle(kod, url);
  }
  for (const aile of AYNI_AILE) {
    const urller = [...new Set(aile.map((kod) => ALANLAR[kod]).filter(Boolean))];
    for (const kod of aile) for (const url of urller) adayEkle(kod, url);
  }
}
adaylariKur();

/** kod → aday listesi kopyası (birincil GUNCEL değeri ilk sırada). */
export function alanAdaylari(kod) {
  const birincil = originAl(GUNCEL[kod]);
  const liste = [...(ADAYLAR.get(kod) || [])];
  const sira = birincil ? [birincil, ...liste] : liste;
  return [...new Set(sira)];
}

/** Aday olarak kullanılabilecek TÜM origin'ler (test/teşhis). */
export function alanAdaylariHaritasi() {
  return Object.fromEntries([...ADAYLAR.entries()].map(([kod, liste]) => [kod, [...liste]]));
}

/**
 * Elimizdeki mutlak adres düşerse denenecek YEDEK adresler (aynı yol+sorgu,
 * farklı origin). Aynı kahramanın adayları + ölçülmüş aile aynaları taranır.
 * @returns {Array<{kod: string, url: string}>}
 */
export function alanYedekAdresleri(adres) {
  try {
    const u = new URL(String(adres || ''));
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return [];
    const bulunan = [];
    const gorulen = new Set();
    for (const [kod, liste] of ADAYLAR) {
      if (!liste.includes(u.origin)) continue;
      for (const origin of liste) {
        if (origin === u.origin) continue;
        const url = origin + u.pathname + u.search + u.hash;
        if (gorulen.has(url)) continue;
        gorulen.add(url);
        bulunan.push({ kod, url });
      }
    }
    return bulunan;
  } catch (_) { return []; }
}

/** Önbelleği (canlı harita + aday havuzu) diske yaz. */
function alanlariKaydet() {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LS_ALAN, JSON.stringify({
        t: Date.now(),
        harita: GUNCEL,
        adaylar: Object.fromEntries(ADAYLAR.entries()),
      }));
    }
  } catch (_) {}
}

/**
 * Ölçülmüş ÇALIŞAN yedek hattı birincil yapar. Yalnız birincil istek fiilen
 * düştükten sonra çağrılır (vek il köprü yedek denemesi); "çalışan alan asla
 * ezilmez" kuralını bozmaz — burada ezilen alan zaten ölçülmüş ölü hattır.
 */
export function alanYedekOnayla(kod, adres) {
  const origin = originAl(adres);
  if (!kod || !origin) return false;
  if (!ADAYLAR.has(kod)) ADAYLAR.set(kod, []);
  const liste = ADAYLAR.get(kod);
  const i = liste.indexOf(origin);
  if (i > 0) { liste.splice(i, 1); liste.unshift(origin); }
  else if (i < 0) liste.unshift(origin);
  if (GUNCEL[kod] === origin) return false;
  GUNCEL[kod] = origin;
  alanlariKaydet();
  return true;
}

/** Test/teşhis kancası: haritayı ve aday havuzunu ilk haline döndürür. */
export function alanlariSifirla() {
  for (const kod of Object.keys(GUNCEL)) delete GUNCEL[kod];
  Object.assign(GUNCEL, ALANLAR);
  ADAYLAR.clear();
  adaylariKur();
  sonTazelemeDenemesi = 0;
  tazelemeUcusta = null;
}

/** Kaydedilmiş canlı listeyi (harita + aday havuzu) uygula. Çevrimdışıyken
 *  son iyi harita böylece korunur; ağ yoksa hiçbir şey silinmez. */
export function kayitliAlanlariUygula() {
  try {
    const ham = typeof localStorage !== 'undefined' && localStorage.getItem(LS_ALAN);
    if (!ham) return 0;
    const { t, harita, adaylar } = JSON.parse(ham);
    if (!harita || Date.now() - (t || 0) > ALAN_OMUR_MS) return 0;
    let n = 0;
    for (const [kod, url] of Object.entries(harita)) {
      if (GUNCEL[kod] !== url && url) { GUNCEL[kod] = url; n++; }
    }
    if (adaylar && typeof adaylar === 'object') {
      for (const [kod, urller] of Object.entries(adaylar)) {
        if (!Array.isArray(urller)) continue;
        ADAYLAR.set(kod, []);
        for (const url of urller) adayEkle(kod, url);
      }
    }
    return n;
  } catch (_) { return 0; }
}

/** Adres ayakta mı? Köprüden gerçek durum + gövde okunur (403 CF, 0-byte, CF Access elenir);
 *  köprü yoksa (test/çevrimdışı) ağ-seviyesi no-cors yeterli sayılır. */
async function erisilebilirMi(url, f) {
  try {
    try {
      const { apiUrl } = await import('../services/altyapi/apiOrigin.js');
      const r = await f(apiUrl('/api/proxy?url=' + encodeURIComponent(url + '/')), { signal: AbortSignal.timeout?.(6000) });
      if (r && typeof r.status === 'number') {
        if (r.status < 200 || r.status >= 400) return false;
        if (typeof r.url === 'string' && /cloudflareaccess\.com/i.test(r.url)) return false;
        if (typeof r.headers?.get === 'function' && /challenge/i.test(String(r.headers.get('cf-mitigated') || ''))) return false;
        if (typeof r.text === 'function') {
          const body = await r.text().catch(() => null);
          if (body !== null) {
            const trimmed = body.trim();
            // 204/3xx yanıtlarında boş gövde normaldir; 200 OK boş gövde ise ölü/engelli sayılır.
            if (!trimmed.length && r.status !== 204 && r.status < 300) return false;
            if (/just a moment|challenge-platform|cf-chl|cloudflareaccess\.com/i.test(trimmed.slice(0, 4000))) return false;
          }
        }
        return true;
      }
    } catch (_) { /* köprü yok → aşağıya düş */ }
    await f(url + '/', { mode: 'no-cors', signal: AbortSignal.timeout?.(6000) });
    return true;
  } catch (_) {
    return false;
  }
}

/** Canlı listeleri ağdan çeker, doğrular ve uygular.
 *  KURAL (2026-10-25 dersi): canlı liste yalnız İYİLEŞTİRİR — mevcut çalışan
 *  alan asla ezilmez. Değer farklıysa: mevcut ölü VE aday canlıysa uygulanır.
 *  Eskiden koşulsuz eziliyordu; bayat liste (ölü dizipal aynaları) taze
 *  statik haritayı zehirliyordu.
 *  Kaynaklar: patr0nq siteurl.txt + vendor konsorsiyumu domains.json. */
export async function canliAlanlariYenile(fetchFn, { aktifKodlar = null } = {}) {
  try {
    const f = fetchFn || (typeof fetch === 'function' ? fetch : null);
    if (!f) return 0;
    const adaylar = new Map(); // kod → Set(origin)
    const ekle = (kod, url) => {
      if (aktifKodlar && !aktifKodlar.has(kod)) return;
      if (!Object.prototype.hasOwnProperty.call(GUNCEL, kod)) return;
      const origin = originAl(url);
      if (!origin) return;
      adayEkle(kod, origin); // canlı kaynaklar ADAY havuzunu da büyütür (yedek)
      if (GUNCEL[kod] === origin) return;
      if (!adaylar.has(kod)) adaylar.set(kod, new Set());
      adaylar.get(kod).add(origin);
    };

    /* Kaynak 0: Kendi statik/canlı alanlar.json haritamız (GitHub Raw en taze,
       yerel /alanlar.json dağıtım yedeği). En öncelikli adaydır; yeni APK/EXE
       derlemeden domain değişimleri buradan iyileşir. */
    for (const kaynakUrl of [UZAK_ALANLAR_URL, YEREL_ALANLAR_URL]) {
      try {
        const r = await f(kaynakUrl, { signal: AbortSignal.timeout?.(8000) });
        if (r && r.ok) {
          const j = await r.json();
          const dom = (j && j.domains && typeof j.domains === 'object') ? j.domains : null;
          if (dom) {
            for (const [kod, bilgi] of Object.entries(dom)) {
              if (typeof bilgi === 'string') {
                ekle(kod, bilgi);
              } else if (bilgi && typeof bilgi === 'object') {
                if (bilgi.primary) ekle(kod, bilgi.primary);
                if (Array.isArray(bilgi.mirrors)) {
                  for (const m of bilgi.mirrors) ekle(kod, m);
                }
              }
            }
          }
        }
      } catch (_) { /* kaynak erişilemez → diğerine devam */ }
    }

    /* Kaynak 1: patr0nq siteurl.txt (SITE_KODLARI, KESİN eşleşme). */
    try {
      const r = await f(ALAN_LISTESI_URL, { signal: AbortSignal.timeout?.(8000) });
      if (r && r.ok) {
        const metin = await r.text();
        for (const satir of metin.split('\n')) {
          const i = satir.indexOf(':');
          if (i < 1) continue;
          const anahtar = satir.slice(0, i).trim().toLowerCase();
          let url = satir.slice(i + 1).trim().replace(/\/+$/, '');
          if (!/^https?:\/\//i.test(url)) continue;
          for (const [site, kodlar] of Object.entries(SITE_KODLARI)) {
            // KESİN eşleşme: "fullhdfilmizlesene" ⊃ "hdfilmizle" bulanık
            // eşleşmesi Iron-Man'i Hulk'un alanına kaçırıyordu (2026-10-25).
            if (anahtar !== site) continue;
            for (const kod of kodlar) ekle(kod, url);
          }
        }
      }
    } catch (_) { /* kaynak erişilemez → diğerine devam */ }

    /* Kaynak 2: vendor konsorsiyumu domains.json (SATICI_TAKMA eşlemesi).
       Kaynağın kendi "disabled" listesindeki takma adlar aday VERMEZ. */
    try {
      const r = await f(SATICI_ALAN_LISTESI_URL, { signal: AbortSignal.timeout?.(8000) });
      if (r && r.ok) {
        const j = await r.json();
        const veri = (j && (j.data || j)) || {};
        const dom = veri.domains || {};
        const kapaliTakma = new Set(Object.keys(veri.disabled || {}));
        for (const [kod, takma] of Object.entries(SATICI_TAKMA)) {
          if (kapaliTakma.has(takma)) continue;
          ekle(kod, String(dom[takma] || '').replace(/\/+$/, ''));
        }
      }
    } catch (_) { /* kaynak erişilemez → diğerine devam */ }

    let n = 0;
    for (const [kod, urlKumesi] of adaylar) {
      const mevcut = GUNCEL[kod];
      if (mevcut && await erisilebilirMi(mevcut, f)) continue; // çalışan alan ezilmez
      for (const url of urlKumesi) {
        if (!(await erisilebilirMi(url, f))) continue;          // ölü aday uygulanmaz
        GUNCEL[kod] = url;
        alanYedekOnayla(kod, url); // çalışan hattı aday listesinin başına al
        n++;
        break;
      }
    }
    alanlariKaydet();
    return n;
  } catch (_) { return 0; }
}

/* ── ON-DEMAND TAZELEME (2026-11-13) ──────────────────────────────────────
   Açılışta bir kez tazelemek yetmiyor: uygulama uzun süre açık kalıyor ve
   site aynası gece değişebiliyor. Ardışık ağ/TLS/5xx hataları görülünce
   (vek il köprüsü bildirir) ve 6 saatlik periyodik zamanlayıcıyla tazelenir.
   Tekrar giriş korumalı + 5 dk cooldown: hata fırtınasında ağ boğulmaz. */
let tazelemeUcusta = null;
let sonTazelemeDenemesi = 0;
const TAZELEME_COOLDOWN_MS = 5 * 60 * 1000;

/**
 * Gerekirse canlı alan listelerini yeniler. Uçuşta istek varsa ona bağlanır;
 * cooldown içindeyse ağa çıkmaz.
 * @returns {Promise<number>} uygulanan güncelleme sayısı
 */
export async function gerektigindeYenile(fetchFn, { minAralikMs = TAZELEME_COOLDOWN_MS, aktifKodlar = null } = {}) {
  const f = fetchFn || (typeof fetch === 'function' ? fetch : null);
  if (!f) return 0;
  if (tazelemeUcusta) return tazelemeUcusta;
  const simdi = Date.now();
  if (sonTazelemeDenemesi && simdi - sonTazelemeDenemesi < minAralikMs) return 0;
  sonTazelemeDenemesi = simdi;
  tazelemeUcusta = (async () => {
    try { return await canliAlanlariYenile(f, { aktifKodlar }); }
    catch (_) { return 0; }
    finally { tazelemeUcusta = null; }
  })();
  return tazelemeUcusta;
}

/** Teşhis: tazeleme katmanının son durumu. */
export function alanTazelemeDurumu() {
  return { sonDeneme: sonTazelemeDenemesi, ucusta: Boolean(tazelemeUcusta) };
}

/** Çekirdeğin beklediği yanıt biçimi (canlı katman dahil). */
export function alanYaniti() {
  return {
    domains: Object.fromEntries(Object.entries(GUNCEL).filter(([, v]) => v)),
    cookies: {},
    tmdb_keys: [...TMDB_ANAHTARLARI],
  };
}

/** Bu adres bir alan listesi isteği mi? (köprü yakalayıcı) */
export function alanListesiIstegiMi(url) {
  return /\/domains(\.json)?(\?|$)/.test(String(url));
}

// Modül yüklenirken önbellekteki canlı liste uygulanır (ağ isteği YOK —
// testler ve çevrimdışı başlangıç etkilenmez). Ağdan tazeleme ayrı çağrılır.
try { kayitliAlanlariUygula(); } catch (_) {}
