import { renderIcons } from '../services/kabuk/icons.js';
import { renderSiteLogo } from '../components/ui/BrandLogo.js';
import { getReleaseInfo } from '../services/kabuk/releaseManifests.js';
import pkg from '../../package.json';
import '../styles/showcase.css';

const RELEASES = 'https://github.com/caca1403/cine-pulse/releases';
const base = import.meta.env.BASE_URL;
const icon = name => `<i data-lucide="${name}" aria-hidden="true"></i>`;

let stageRaf = 0;

function detectUserPlatform() {
  try {
    const ua = (navigator.userAgent || '').toLowerCase();
    const plat = (navigator.platform || '').toLowerCase();
    if (/android/.test(ua)) {
      return { key: 'android', guide: 'android', label: 'Android APK İndir', short: 'Android', file: 'cinepulse.apk', icon: 'smartphone' };
    }
    if (/win/.test(plat) || /windows/.test(ua)) {
      return { key: 'windows', guide: 'windows', label: 'Windows için İndir', short: 'Windows', file: 'CinePulse-Setup.exe', icon: 'monitor' };
    }
    if (/linux/.test(plat) || (/linux/.test(ua) && !/android/.test(ua))) {
      return { key: 'deb', guide: 'linux', label: 'Linux DEB İndir', short: 'Linux', file: 'CinePulse.deb', icon: 'terminal' };
    }
  } catch (_) {}
  return { key: null, guide: 'windows', label: 'Ücretsiz İndir', short: 'Tüm Platformlar', file: null, icon: 'download' };
}

const installGuides = {
  windows: {
    label: 'Windows EXE',
    icon: 'monitor',
    file: 'CinePulse-Setup.exe',
    steps: [
      { num: '01', title: 'EXE Paketini İndir', desc: 'CinePulse-Setup.exe dosyasını GitHub Releases üzerinden doğrudan indir.' },
      { num: '02', title: 'Kurulumu Onayla', desc: 'Sihirbazı çalıştır; tek tıkla Masaüstü ve Başlat Menüsü kısayolu hazır.' },
      { num: '03', title: 'Aura Masaüstü Açılır', desc: '16 aktif element çekirdeği, hover önizleme ve yerel medya anında aktif.' }
    ],
    visual: {
      badge: 'WINDOWS 10 / 11 · X64',
      step1: 'CinePulse-Setup.exe indiriliyor…',
      step2: 'Kurulum Sihirbazı · Hızlı Kurulum Tamamlandı',
      step3: 'CinePulse Studio v' + pkg.version + ' Başlatıldı'
    }
  },
  android: {
    label: 'Android APK',
    icon: 'smartphone',
    file: 'cinepulse.apk',
    steps: [
      { num: '01', title: 'APK Dosyasını İndir', desc: 'Kalıcı release anahtarıyla imzalı cinepulse.apk paketini telefonuna indir.' },
      { num: '02', title: 'Yüklemeye İzin Ver', desc: 'Dosyaya dokun ve "Yükle" de — güncellemelerde verilerin silinmez.' },
      { num: '03', title: 'Mobil Sinema Hazır', desc: 'Bölüm kapsül çubuğu, çevrimdışı indirme ve yerel libtorrent cebinde.' }
    ],
    visual: {
      badge: 'ANDROID 8.0+ · KALICI İMZA',
      step1: 'cinepulse.apk (versionCode ' + pkg.versionCode + ')',
      step2: 'Paket Yükleyici · Güncelleme Doğrulandı ✓',
      step3: 'CinePulse Mobile Hazır · Çevrimdışı & P2P'
    }
  },
  linux: {
    label: 'Linux DEB / Flatpak',
    icon: 'terminal',
    file: 'CinePulse.deb',
    steps: [
      { num: '01', title: 'DEB veya Flatpak Seç', desc: 'Ubuntu/Debian için .deb, Fedora ve diğer dağıtımlar için .flatpak indir.' },
      { num: '02', title: 'Tek Komutla Kur', desc: 'sudo apt install ./CinePulse.deb veya flatpak install CinePulse.flatpak' },
      { num: '03', title: 'Masaüstünde İzle', desc: 'Sistem menüsünden başlat; donanım hızlandırmalı oynatıcıyla keyfini çıkar.' }
    ],
    visual: {
      badge: 'DEBIAN · UBUNTU · FEDORA',
      step1: 'CinePulse.deb / CinePulse.flatpak alındı',
      step2: '$ sudo apt install ./CinePulse.deb [OK]',
      step3: 'CinePulse Studio · Donanım Hızlandırma Aktif'
    }
  }
};

const featureVideos = [
  {
    id: 'elements',
    cat: 'oynatma',
    badge: '01 · ÇEKİRDEK & SES',
    title: '16 Aktif Element & Çift Dil',
    desc: '16 çekirdek paralel taranır; en hızlı 4K akış seçilir ve 🎙️ Dublaj ↔ 💬 Altyazı anında değişir.'
  },
  {
    id: 'subtitles',
    cat: 'oynatma',
    badge: '02 · ALTYAZI MOTORU',
    title: 'OpenSubtitles + Subsource Altyazı',
    desc: 'Çok katmanlı otomatik TR/EN altyazı arama, anlık senkron kaydırma ve stil/boyut özelleştirmesi.'
  },
  {
    id: 'recommend',
    cat: 'kesif',
    badge: '03 · ÖNERİ MERKEZİ',
    title: 'Netflix Düzeyinde Öneri Merkezi',
    desc: 'BPR + işbirlikçi sıralama ile gerçek % Eşleşme skorları, Zevk DNA’sı ve ruh haline göre filtreleme.'
  },
  {
    id: 'search',
    cat: 'kesif',
    badge: '04 · AKILLI ARAMA',
    title: 'Doğal Dil Arama & Detaylı Keşif',
    desc: '“2020 sonrası aksiyon” gibi doğal aramalar, tür/yıl/puan filtreleri ve Ctrl+K hızlı erişim.'
  },
  {
    id: 'customize',
    cat: 'kesif',
    badge: '05 · ARAYÜZ MİMARİSİ',
    title: '3 Menü Düzeni & Tam Özelleştirme',
    desc: 'Sol Yan Menü, Alt Bar veya Üst Bar; Menü Düzenleyici, Poster Rozetleri ve Dikey/Yatay kartlar.'
  },
  {
    id: 'party',
    cat: 'sosyal',
    badge: '06 · SOSYAL KEŞİF',
    title: 'Birlikte İzleme & Şanslı Çark',
    desc: 'Arkadaşlarınla senkron P2P oda, sessiz karar oylaması ve kararsız anlar için Şanslı Çark.'
  },
  {
    id: 'spoiler',
    cat: 'sosyal',
    badge: '07 · TAKİP & YEDEK',
    title: 'Kaldığın Yerden, Spoilersız Keşif & Trakt/JSON',
    desc: 'İzleme ilerlemesi, recap kartı, spoiler koruması ve Trakt.tv + tek tıkla JSON yedekleme.'
  },
  {
    id: 'offline',
    cat: 'oynatma',
    badge: '08 · HER YERDE',
    title: 'Çevrimdışı İndirme & Kısa Diziler',
    desc: 'Bölümleri indirip internetsiz izle; 50+ bölümlü CP ÖZEL dikey kısa dizilerde kaydırarak devam et.'
  },
  {
    id: 'profiles',
    cat: 'sosyal',
    badge: '09 · AİLE & PROFİL',
    title: 'Çoklu Profil, Çocuk Modu & Kült Avatarlar',
    desc: 'PIN kilidi, yaş kademesi, Film/Dizi/Anime/Çizgi Dizi avatarları ve kişisel fotoğraf yükleme.'
  }
];

const sharedCoreFeatures = [
  '16 Aktif Element Motoru',
  'Çift Dil & Subsource Altyazı',
  'Netflix Öneri Merkezi',
  'Birlikte İzleme & Şanslı Çark',
  'Kısa Diziler',
  '3 Menü Düzeni & Profiller',
  'Trakt.tv & JSON Yedek'
];

const platformSpotlights = [
  {
    icon: 'monitor',
    title: 'Masaüstü',
    sub: 'Windows 10/11 & Linux (DEB / Flatpak)',
    items: [
      'Geniş ekran 3 menü düzeni (Sol Yan Menü / Alt Bar / Üst Bar)',
      'Ctrl+K hızlı arama ve klavye kısayolları',
      'Fare hover aksiyonları ve önizleme',
      'Yerel medya geçidi ve uygulama içi doğrulama',
      'Otomatik masaüstü güncelleme kontrolü'
    ]
  },
  {
    icon: 'smartphone',
    title: 'Android',
    sub: 'Telefon & Tablet (Kalıcı İmzalı APK)',
    featured: true,
    items: [
      'Native Media3 / ExoPlayer (donanımsal HEVC & 4K)',
      'Dokunmatik parlaklık/ses jestleri ve ekran kilidi',
      'Üst kapsül bölüm seçici (⏮ | S1·B1 | ⏭)',
      'Çevrimdışı indirme ve yerel kütüphane',
      'Kalıcı release imzalı sorunsuz APK güncelleme'
    ]
  }
];

const faqs = [
  ['Siteye girmek için uygulama indirmem gerekiyor mu?', 'Web sayfası CinePulse\'ın resmi tanıtım, galeri ve indirme merkezidir. Tam keşif, 16 aktif element çekirdeği taraması, çevrimdışı indirme ve yerel medya deneyimi için platformuna uygun uygulamayı kurabilirsin.'],
  ['Peki masaüstü ile Android uygulaması arasındaki fark ne?', 'Her iki platformda da keşif, kişisel öneri motoru, Karar Odası, dublaj/altyazı seçimi ve eklenti ekosistemi bulunur. Masaüstünde hover önizleme ve geniş ekran Aura sahnesi; Android\'de ise yerel libtorrent motoru, bölüm kapsül çubuğu ve mobil çevrimdışı arşiv öne çıkar.'],
  ['Uygulamada bütün yayınlar kesin çalışıyor mu?', 'Hayır. 16 aktif element çekirdeği ve yerel doğrulama alanı her içerik için en sağlıklı alternatifleri öne çıkarır; yine de bir yayın kaldırılmış veya geçici olarak erişime kapalı olabilir. Böyle bir durumda oynatıcı içinden diğer alternatife anında geçebilirsin.'],
  ['Hesap açmam veya giriş yapmam şart mı?', 'Hayır. Hesap yok, kayıt yok, reklam yok. Kurduğun anda kullanmaya başlayabilirsin. İstersen izleme geçmişini eşitlemek için isteğe bağlı Trakt.tv veya AniList bağlantısını açabilirsin.'],
  ['Listelerim başka cihazda da görünür mü?', 'Yerel listelerin ve izleme ilerlemen gizlilik gereği cihazında saklanır. Profildeki JSON yedekleme/aktarım aracıyla saniyeler içinde taşıyabilir veya Trakt / AniList ile eşitleyebilirsin.'],
  ['Android, EXE, DEB ve Flatpak arasından hangisini seçmeliyim?', 'Android telefon veya tablet için APK; Windows 10/11 için EXE; Debian / Ubuntu tabanlı Linux için DEB; Fedora ve diğer dağıtımlar için Flatpak paketini seç.'],
  ['Yeni sürümü nasıl alırım?', 'Tüm kurulum dosyaları resmî GitHub Releases sayfasında yayımlanır. Uygulama içi güncelleme denetimi yeni sürümü otomatik bildirir. Android APK her sürümde aynı kalıcı anahtarla imzalanır — üzerine kurulum verilerini silmez.'],
  ['Bir yayın açılmadığında ne yapmalıyım?', 'Oynatıcı içindeki kaynak seçiciden aynı dildeki başka bir alternatife geç ve internet bağlantını kontrol et. Doğrulama isteyen destekli masaüstü yayınlarında onayı kendin tamamlayabilirsin.']
];

export function renderShowcaseView() {
  const son = `${RELEASES}/latest/download`;
  const detected = detectUserPlatform();

  const packages = [
    ['monitor', 'Windows', 'Windows 10 / 11 için EXE kurulum sihirbazı', `${son}/CinePulse-Setup.exe`, 'EXE İndir', 'windows'],
    ['smartphone', 'Android', 'Telefon ve tablet için kalıcı imzalı APK', `${son}/cinepulse.apk`, 'APK İndir', 'android'],
    ['package', 'Linux · DEB', 'Debian, Ubuntu, Mint ve Pop!_OS paketi', `${son}/CinePulse.deb`, 'DEB İndir', 'deb'],
    ['layers', 'Linux · Flatpak', 'Fedora, Arch, elementaryOS ve tüm dağıtımlar', `${son}/CinePulse.flatpak`, 'Flatpak İndir', 'flatpak']
  ];

  const primaryCtaHtml = detected.key
    ? `<a class="cp-landing-button cp-landing-primary" data-hero-download="${detected.key}" href="${son}/${detected.file}" target="_blank" rel="noopener noreferrer">${icon(detected.icon)}<span>${detected.label}</span></a>`
    : `<button class="cp-landing-button cp-landing-primary" data-landing-section="landing-downloads">${icon('download')}<span>Paketleri İndir</span></button>`;

  const activeGuideKey = detected.guide || 'windows';

  return {
    html: `<div class="cp-landing">
      <div class="cp-landing-ambient" aria-hidden="true"></div>

      <header class="cp-landing-nav">
        <div class="cp-landing-nav-inner">
          <a class="cp-landing-brand" href="#showcase" aria-label="CinePulse Studio ana sayfa">
            ${renderSiteLogo('cp-landing-logo')}
            <span>Cine<span>Pulse</span></span>
          </a>
          <nav aria-label="Tanıtım bölümleri">
            <button data-landing-section="landing-spotlight">Deneyim</button>
            <button data-landing-section="landing-downloads">İndir &amp; Kurulum</button>
            <button data-landing-section="landing-features">Özellikler</button>
            <button data-landing-section="landing-compare">Platformlar</button>
            <button data-landing-section="landing-license">Lisans</button>
            <button data-landing-section="landing-faq">SSS</button>
          </nav>
          <button class="cp-landing-button cp-landing-primary cp-landing-nav-cta" data-landing-section="landing-downloads">
            ${icon('download')}<span>Ücretsiz İndir</span>
          </button>
        </div>
      </header>

      <main>
        <!-- HERO -->
        <section class="cp-landing-hero cp-landing-shell" aria-labelledby="landing-title">
          <div class="cp-landing-hero-copy">
            <a class="cp-landing-version" href="${RELEASES}" target="_blank" rel="noopener noreferrer">
              <span class="cp-landing-pulse-dot"></span>
              <span>CINEPULSE STUDIO</span>
              <b>v${pkg.version}</b>
              ${icon('arrow-up-right')}
            </a>
            <h1 id="landing-title">Film, dizi, anime ve kısa diziler.<br><em>Tek sinema sahnesinde.</em></h1>
            <p class="cp-landing-lead">16 aktif element çekirdeği, çift dil &amp; Subsource altyazı senkronu, Netflix düzeyinde öneri merkezi ve sıfır takip. Windows, Linux ve Android’de tamamen ücretsiz.</p>
            <div class="cp-landing-actions">
              ${primaryCtaHtml}
              <button class="cp-landing-button cp-landing-secondary" data-landing-section="landing-features">
                ${icon('play')}<span>Özellikleri İzle</span>
              </button>
            </div>
            <ul class="cp-landing-platform-chips" aria-label="Desteklenen platformlar">
              <li><button data-landing-section="landing-downloads">${icon('monitor')}Windows</button></li>
              <li><button data-landing-section="landing-downloads">${icon('smartphone')}Android</button></li>
              <li><button data-landing-section="landing-downloads">${icon('package')}Linux DEB</button></li>
              <li><button data-landing-section="landing-downloads">${icon('layers')}Flatpak</button></li>
            </ul>
            <p class="cp-landing-hero-trust">${icon('shield-check')}<span>Hesap yok. Kayıt yok. Reklam yok. Sunucusuz gizlilik.</span></p>
          </div>

          <!-- CINEMATIC 60FPS ANIMATED FILM STAGE -->
          <div id="landing-stage" class="cp-stage-wrap" aria-label="CinePulse canlı arayüz tanıtım filmi">
            <div class="cp-stage-glow" aria-hidden="true"></div>
            <div class="cp-stage-frame" data-stage-frame data-scene="0">
              <div class="cp-stage-chrome">
                <span class="cp-stage-dots" aria-hidden="true"><i></i><i></i><i></i></span>
                <span class="cp-stage-chrome-title" data-stage-chrome-title>CINEPULSE STUDIO · AURA MASAÜSTÜ</span>
                <span class="cp-stage-live-badge"><i aria-hidden="true"></i>60 FPS CANLI SAHNE</span>
              </div>

              <div class="cp-stage-viewport">
                <!-- Animated Demo Cursor -->
                <div class="cp-stage-cursor" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none"><path d="M5 3l14 8-6.2 1.8L10 19z" fill="#dfff76" stroke="#07080c" stroke-width="1.6" stroke-linejoin="round"/></svg>
                  <span class="cp-cursor-ripple"></span>
                </div>

                <!-- SCENE 1: Real PC Desktop EXE + Floating Android APK -->
                <div class="cp-scene cp-scene-aura is-active" data-scene-panel="0" aria-hidden="false">
                  <div class="cp-real-desktop-stage">
                    <div class="cp-real-win-frame">
                      <img src="${base}images/gallery/desktop-home.jpg" alt="CinePulse Windows Masaüstü Uygulaması" loading="eager">
                      <div class="cp-real-win-scrim"></div>
                      <div class="cp-real-callout is-top-left">
                        <span class="cp-mock-chip is-lime">WINDOWS · LINUX EXE/DEB</span>
                        <span class="cp-mock-chip">16 Aktif Element</span>
                      </div>
                    </div>
                    <div class="cp-real-float-phone" aria-hidden="true">
                      <div class="cp-mock-phone-notch"></div>
                      <img src="${base}images/gallery/android-aura.png" alt="CinePulse Android APK Arayüzü" loading="eager">
                    </div>
                  </div>
                </div>

                <!-- SCENE 2: Real Desktop Menu + Discover & Dual-Audio -->
                <div class="cp-scene cp-scene-sources" data-scene-panel="1" aria-hidden="true">
                  <div class="cp-mock-src-bg">
                    <img src="${base}images/gallery/desktop-menu.jpg" alt="" loading="lazy">
                    <div class="cp-mock-src-scrim"></div>
                  </div>
                  <div class="cp-mock-src-layout">
                    <div class="cp-mock-src-panel cp-real-src-shot">
                      <img src="${base}images/gallery/desktop-menu.jpg" alt="CinePulse Masaüstü Üst Menü ve Keşif" loading="lazy">
                      <div class="cp-real-src-overlay">
                        <span class="cp-mock-eyebrow">${icon('cpu')} 16 AKTİF ELEMENT ÇEKİRDEĞİ</span>
                        <h4>Anında Kaynak &amp; Menü Akışı</h4>
                      </div>
                    </div>

                    <div class="cp-mock-audio-card">
                      <span class="cp-mock-eyebrow">${icon('languages')} ÇİFT DİL GEÇİŞİ</span>
                      <div class="cp-mock-dual-switch" aria-hidden="true">
                        <span class="cp-mock-switch-thumb"></span>
                        <span class="cp-mock-switch-opt is-dub">🎙️ Dublaj</span>
                        <span class="cp-mock-switch-opt is-sub">💬 Altyazılı</span>
                      </div>
                      <div class="cp-mock-wave" aria-hidden="true">
                        <i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>
                      </div>
                      <div class="cp-mock-sub-preview">
                        <span class="cp-mock-sub-line cp-mock-sub-dub">Türkçe Dublaj · 5.1 Stüdyo Sesi Aktif</span>
                        <span class="cp-mock-sub-line cp-mock-sub-tr">Subsource Altyazı · Otomatik Senkron</span>
                      </div>
                    </div>
                  </div>
                </div>

                <!-- SCENE 3: Real Android APK Episodes + Episode Capsule -->
                <div class="cp-scene cp-scene-mobile" data-scene-panel="2" aria-hidden="true">
                  <div class="cp-mock-mobile-stage">
                    <div class="cp-mock-mobile-side">
                      <span class="cp-mock-eyebrow">${icon('smartphone')} GERÇEK ANDROID APK DENEYİMİ</span>
                      <h3>Cebinde saf sinema.<br><span>Tek dokunuşla sıradaki bölüm.</span></h3>
                      <ul class="cp-mock-mobile-bullets">
                        <li>${icon('check')}Bölüm kapsül çubuğu: <strong>⏮ | S1 · B1 | ⏭</strong></li>
                        <li>${icon('check')}Yerel libtorrent &amp; uyarlanabilir HLS motoru</li>
                        <li>${icon('check')}Çevrimdışı indirme &amp; kalıcı imzalı APK</li>
                      </ul>
                      <div class="cp-mock-ep-capsule cp-capsule-inline">
                        <span class="cp-ep-btn">⏮</span>
                        <span class="cp-ep-sep"></span>
                        <span class="cp-ep-code">
                          <b class="cp-ep-a">S1 · B1</b>
                          <b class="cp-ep-b">S1 · B2</b>
                        </span>
                        <span class="cp-ep-sep"></span>
                        <span class="cp-ep-btn is-next">⏭</span>
                      </div>
                    </div>

                    <div class="cp-mock-phone-wrap">
                      <div class="cp-mock-phone">
                        <div class="cp-mock-phone-notch"></div>
                        <div class="cp-mock-player-screen cp-real-phone-screen">
                          <img src="${base}images/gallery/episodes.webp" alt="CinePulse Android Bölüm Takibi" loading="lazy">
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <!-- INTERACTIVE STAGE CONTROLS -->
              <div class="cp-stage-controls">
                <button class="cp-stage-playbtn" type="button" data-stage-toggle aria-label="Oynatmayı duraklat" aria-pressed="false">
                  <span class="cp-stage-icon-pause">${icon('pause')}</span>
                  <span class="cp-stage-icon-play">${icon('play')}</span>
                </button>
                <div class="cp-stage-pills" role="tablist" aria-label="Tanıtım sahneleri">
                  <button class="cp-stage-pill is-active" type="button" role="tab" aria-selected="true" data-stage-goto="0">
                    <span class="cp-stage-pill-label"><b>01</b> Aura Masaüstü</span>
                    <span class="cp-stage-pill-bar"><i data-stage-bar="0"></i></span>
                  </button>
                  <button class="cp-stage-pill" type="button" role="tab" aria-selected="false" data-stage-goto="1">
                    <span class="cp-stage-pill-label"><b>02</b> Kaynak &amp; Çift Dil</span>
                    <span class="cp-stage-pill-bar"><i data-stage-bar="1"></i></span>
                  </button>
                  <button class="cp-stage-pill" type="button" role="tab" aria-selected="false" data-stage-goto="2">
                    <span class="cp-stage-pill-label"><b>03</b> Android Oynatıcı</span>
                    <span class="cp-stage-pill-bar"><i data-stage-bar="2"></i></span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>

        <!-- MOTION-DRIVEN EDITORIAL FEATURE ROWS -->
        <section id="landing-spotlight" class="cp-landing-section cp-landing-shell" aria-labelledby="landing-spotlight-title">
          <div class="cp-landing-section-heading">
            <span class="cp-landing-eyebrow">CANLI DENEYİM AKIŞI</span>
            <h2 id="landing-spotlight-title">Sadece anlatmıyoruz.<br><span>Her özelliği canlı izle.</span></h2>
            <p>CinePulse’ın dört temel motoru — durgun kutular değil, gerçek zamanlı çalışan akışlar.</p>
          </div>

          <div class="cp-editorial-rows">
            <!-- ROW 1: 16 Aktif Element & Çift Dil -->
            <article class="cp-ed-row">
              <div class="cp-ed-copy">
                <span class="cp-ed-num">01 · ÇEKİRDEK MOTOR &amp; SES</span>
                <h3>16 aktif element motoru.<br><span>Anında dublaj &amp; altyazı.</span></h3>
                <p>Bir yapımı açtığın anda 16 aktif element çekirdeği paralel taranır. En yüksek çözünürlüklü ve en düşük gecikmeli yayın öne çıkarılır; tek dokunuşla Türkçe dublaj ve Subsource senkronlu altyazı arasında geçiş yaparsın.</p>
                <div class="cp-ed-chips">
                  <span>4K HDR · 16 ms</span>
                  <span>🎙️ TR Dublaj</span>
                  <span>💬 Subsource Senkron</span>
                </div>
              </div>
              <div class="cp-ed-stage" aria-label="16 aktif element ve çift dil gerçek ekran önizlemesi">
                <div class="cp-real-feature-frame">
                  <img src="${base}images/gallery/desktop-menu.jpg" alt="CinePulse Masaüstü Menü ve 16 Element Akışı" loading="lazy">
                  <div class="cp-real-feature-scrim"></div>
                  <div class="cp-real-feature-hud">
                    <span class="cp-demo-el-lock">16 AKTİF ELEMENT · 4K HDR</span>
                    <div class="cp-demo-el-switch">
                      <span class="cp-demo-el-thumb"></span>
                      <span>🎙️ Dublaj</span>
                      <span>💬 Altyazı</span>
                    </div>
                  </div>
                </div>
              </div>
            </article>

            <!-- ROW 2: Netflix-grade Recommendation Center -->
            <article class="cp-ed-row is-reversed">
              <div class="cp-ed-copy">
                <span class="cp-ed-num">02 · ÖNERİ MERKEZİ</span>
                <h3>%96 eşleşme ile<br><span>senin zevkine özel vitrin.</span></h3>
                <p>İzlediğin yapımlardan öğrenen BPR + işbirlikçi öneri motoru. Moduna göre anlık filtrele, beğendiklerini öne çıkar ve sana uymayanları tek tıkla gizle.</p>
                <div class="cp-ed-chips">
                  <span>%96 Eşleşme Skoru</span>
                  <span>Mod Filtreleri</span>
                  <span>İzlediğin İçin</span>
                </div>
              </div>
              <div class="cp-ed-stage" aria-label="Öneri merkezi gerçek ekran önizlemesi">
                <div class="cp-real-feature-frame">
                  <img src="${base}images/gallery/desktop-home.jpg" alt="CinePulse Masaüstü Ana Sayfa ve Öneri Vitrini" loading="lazy">
                  <div class="cp-real-feature-scrim"></div>
                  <div class="cp-real-feature-hud is-split">
                    <span class="cp-rec-match">%96 Eşleşme</span>
                    <div class="cp-demo-rec-moods">
                      <span class="cp-mood-a">Bilim-Kurgu</span>
                      <span class="cp-mood-b">Gerilim</span>
                      <span class="cp-mood-c">Anime</span>
                    </div>
                  </div>
                </div>
              </div>
            </article>

            <!-- ROW 3: Watch Party & Lucky Wheel -->
            <article class="cp-ed-row">
              <div class="cp-ed-copy">
                <span class="cp-ed-num">03 · BİRLİKTE İZLEME &amp; ŞANSLI ÇARK</span>
                <h3>Ortak karar ver,<br><span>kararsız kalınca çarkı çevir.</span></h3>
                <p>Arkadaşlarınla sunucusuz P2P Karar Odası açıp sessiz oylama yap. Ne izleyeceğinize karar veremediğinizde Şanslı Çark sizin için en iyi seçeneği döndürsün.</p>
                <div class="cp-ed-chips">
                  <span>P2P Karar Odası</span>
                  <span>Sessiz Oylama</span>
                  <span>Şanslı Çark</span>
                </div>
              </div>
              <div class="cp-ed-stage" aria-label="Birlikte izleme ve şanslı çark gerçek ekran önizlemesi">
                <div class="cp-demo-party">
                  <div class="cp-real-mini-phone">
                    <img src="${base}images/gallery/android-aura.png" alt="CinePulse Android Birlikte İzleme ve NavRail" loading="lazy">
                  </div>
                  <div class="cp-demo-party-right">
                    <div class="cp-demo-wheel-wrap">
                      <div class="cp-demo-wheel-pointer"></div>
                      <div class="cp-demo-wheel">
                        <span>Bilim-Kurgu</span>
                        <span>Aksiyon</span>
                        <span>Anime</span>
                        <span>Komedi</span>
                      </div>
                      <div class="cp-demo-wheel-hub">CP</div>
                    </div>
                    <div class="cp-demo-room">
                      <span class="cp-room-live"><i></i> P2P ODA · 2/2 BAĞLI</span>
                      <strong>Herkes İzlemek İstiyor!</strong>
                    </div>
                  </div>
                </div>
              </div>
            </article>

            <!-- ROW 4: Offline Downloads & Short Series -->
            <article class="cp-ed-row is-reversed">
              <div class="cp-ed-copy">
                <span class="cp-ed-num">04 · ÇEVRİMDIŞI &amp; KISA DİZİLER</span>
                <h3>İnternetsiz arşiv.<br><span>Dakikalık dikey kısa diziler.</span></h3>
                <p>Desteklenen film ve bölümleri cihazına indirip uçakta ya da yolda izle. CP ÖZEL vitrinindeki dikey kısa dizilerle tek kaydırmada bir sonraki bölüme geç.</p>
                <div class="cp-ed-chips">
                  <span>Çevrimdışı Kütüphane</span>
                  <span>CP ÖZEL 9:16</span>
                  <span>Otomatik Geçiş</span>
                </div>
              </div>
              <div class="cp-ed-stage" aria-label="Çevrimdışı indirme ve kısa dizi önizlemesi">
                <div class="cp-demo-offline">
                  <div class="cp-offline-queue-card">
                    <div class="cp-oq-head">
                      <span>${icon('wifi-off')} ÇEVRİMDIŞI KÜTÜPHANE</span>
                      <div class="cp-ring-wrap">
                        <svg class="cp-dl-ring" width="52" height="52" viewBox="0 0 52 52" aria-hidden="true">
                          <circle class="cp-dl-ring-bg" cx="26" cy="26" r="21"/>
                          <circle class="cp-dl-ring-fg" cx="26" cy="26" r="21"/>
                        </svg>
                        <span>%100</span>
                      </div>
                    </div>
                    <div class="cp-oq-list">
                      <div class="cp-oq-item is-done">
                        <div><strong>Karanlık Sinyal · S1 B1</strong><small>✓ 1080p · Çevrimdışı Hazır</small></div>
                        <span class="cp-oq-check">${icon('check')}</span>
                      </div>
                      <div class="cp-oq-item is-done">
                        <div><strong>Kozmik Yankı (Film)</strong><small>✓ 4K HDR · Çevrimdışı Hazır</small></div>
                        <span class="cp-oq-check">${icon('check')}</span>
                      </div>
                      <div class="cp-oq-item is-active">
                        <div class="cp-oq-active-top"><strong>Karanlık Sinyal · S1 B2</strong><small>İndiriliyor…</small></div>
                        <div class="cp-oq-bar"><span></span></div>
                      </div>
                    </div>
                  </div>
                  <div class="cp-real-mini-phone is-accent">
                    <img src="${base}images/gallery/short-series.webp" alt="CinePulse CP ÖZEL Kısa Diziler" loading="lazy">
                    <span class="cp-demo-reel-tag">CP ÖZEL · 9:16</span>
                  </div>
                </div>
              </div>
            </article>
          </div>
        </section>

        <!-- INTERACTIVE ANIMATED DOWNLOAD & INSTALL GUIDE -->
        <section id="landing-downloads" class="cp-landing-section cp-landing-shell" aria-labelledby="landing-downloads-title">
          <div class="cp-landing-section-heading">
            <span class="cp-landing-eyebrow">İNDİRME &amp; KURULUM ANLATICISI · v${pkg.version}</span>
            <h2 id="landing-downloads-title">Cihazını seç,<br><span>üç adımda izlemeye başla.</span></h2>
            <p>Platformunu seçerek canlı kurulum anlatıcısını incele ve doğrudan resmî GitHub Releases üzerinden indir.</p>
          </div>

          <!-- Animated Install Walkthrough -->
          <div class="cp-install-guide" data-install-guide data-active-guide="${activeGuideKey}">
            <div class="cp-install-tabs" role="tablist" aria-label="Kurulum anlatıcısı platformları">
              ${Object.entries(installGuides).map(([key, g]) => `
                <button class="cp-install-tab ${key === activeGuideKey ? 'is-active' : ''}" type="button" role="tab" aria-selected="${key === activeGuideKey}" data-guide-tab="${key}">
                  ${icon(g.icon)}<span>${g.label}</span>
                </button>
              `).join('')}
            </div>

            <div class="cp-install-panels">
              ${Object.entries(installGuides).map(([key, g]) => `
                <div class="cp-install-panel ${key === activeGuideKey ? 'is-active' : ''}" data-guide-panel="${key}">
                  <ol class="cp-install-steps">
                    ${g.steps.map((s, idx) => `
                      <li class="cp-install-step cp-istep-${idx + 1}">
                        <span class="cp-install-num">${s.num}</span>
                        <div>
                          <strong>${s.title}</strong>
                          <p>${s.desc}</p>
                        </div>
                      </li>
                    `).join('')}
                  </ol>
                  <div class="cp-install-visual">
                    <div class="cp-iv-badge">${g.visual.badge}</div>
                    <div class="cp-iv-preview">
                      <img src="${base}images/gallery/${key === 'android' ? 'android-aura.png' : 'desktop-home.jpg'}" alt="${g.label} kurulum sonrası gerçek ekran" loading="lazy">
                      <div class="cp-iv-preview-scrim"></div>
                      <span class="cp-iv-preview-tag">${icon('check-circle-2')} Kurulum Sonrası Hazır Arayüz</span>
                    </div>
                    <div class="cp-iv-track">
                      <div class="cp-iv-card cp-iv-1">${icon('download')}<span>${g.visual.step1}</span></div>
                      <div class="cp-iv-card cp-iv-2">${icon('shield-check')}<span>${g.visual.step2}</span></div>
                      <div class="cp-iv-card cp-iv-3">${icon('play')}<span>${g.visual.step3}</span></div>
                    </div>
                  </div>
                </div>
              `).join('')}
            </div>
          </div>

          <!-- Download Cards (Preserved Contracts) -->
          <div class="cp-landing-downloads">
            ${packages.map(([symbol, title, detail, url, label, platform]) => `
              <article class="${detected.key === platform ? 'is-detected' : ''}" data-platform-download="${platform}">
                <div class="cp-dl-head">
                  <span class="cp-dl-icon">${icon(symbol)}</span>
                  <small class="cp-landing-pkgver" data-pkgver>v${pkg.version}</small>
                </div>
                ${detected.key === platform ? '<span class="cp-dl-rec">Cihazın için önerilen</span>' : ''}
                <h3>${title}</h3>
                <p>${detail}</p>
                <a class="cp-landing-button ${detected.key === platform ? 'cp-landing-primary' : 'cp-landing-secondary'}" href="${url}" target="_blank" rel="noopener noreferrer" data-pkgurl>
                  <span>${label}</span>${icon('arrow-down-to-line')}
                </a>
              </article>
            `).join('')}
          </div>
          <div class="cp-landing-download-footer">
            <span>Android kalıcı release imzası (versionCode ${pkg.versionCode}) · Windows 10+ · Debian/Ubuntu · Flatpak</span>
            <a href="${RELEASES}" target="_blank" rel="noopener noreferrer">Sürüm notları ve tüm dosyalar ${icon('arrow-up-right')}</a>
          </div>
        </section>

        <!-- MOTION-VIDEO FEATURE CARDS -->
        <section id="landing-features" class="cp-landing-section cp-landing-shell" aria-labelledby="landing-features-title">
          <div class="cp-landing-section-heading">
            <span class="cp-landing-eyebrow">VİDEOLU ÖZELLİK VİTRİNİ</span>
            <h2 id="landing-features-title">Daha az arayış.<br><span>Her özellik canlı akışta.</span></h2>
            <p>Keşiften kişisel öneri motoruna, birlikte izlemeden çocuk moduna kadar her özelliği canlı önizlemesiyle gör.</p>
          </div>
          <div class="cp-landing-tabs" role="tablist" aria-label="Özellik kategorileri">
            <button class="cp-landing-pill is-active" data-feature-filter="all" role="tab" aria-selected="true">Tümü (9)</button>
            <button class="cp-landing-pill" data-feature-filter="kesif" role="tab" aria-selected="false">Keşif &amp; Öneri</button>
            <button class="cp-landing-pill" data-feature-filter="oynatma" role="tab" aria-selected="false">Oynatma &amp; Dublaj</button>
            <button class="cp-landing-pill" data-feature-filter="sosyal" role="tab" aria-selected="false">Kütüphane &amp; Sosyal</button>
          </div>
          <div class="cp-fvideo-grid">
            ${featureVideos.map(f => {
              let screen = '';
              if (f.id === 'elements') {
                screen = `<div class="cp-fv-stage cp-fv-elements">
                  <div class="cp-fv-el-pills">${['#01', '#04 · 4K', '#09', '#12', '#16'].map((t, i) => `<i class="${i === 1 ? 'is-hot' : ''}">${t}</i>`).join('')}</div>
                  <div class="cp-demo-el-switch"><span class="cp-demo-el-thumb"></span><span>🎙️ Dublaj</span><span>💬 Altyazı</span></div>
                </div>`;
              } else if (f.id === 'subtitles') {
                screen = `<div class="cp-fv-stage cp-fv-subtitles">
                  <div class="cp-fv-sub-badges"><span>OpenSubtitles</span><span>Subsource</span></div>
                  <div class="cp-fv-sub-sample">“Bu sahne için Türkçe altyazı senkronlandı.”</div>
                  <div class="cp-fv-sub-meta"><span>TR / EN</span><span>+0.0s Senkron</span><span>Boyut: Orta</span></div>
                </div>`;
              } else if (f.id === 'recommend') {
                screen = `<div class="cp-fv-stage cp-fv-rec">
                  <img src="${base}images/discovery/movies.webp" alt="" loading="lazy">
                  <div class="cp-fv-scrim"></div>
                  <span class="cp-fv-match">%96 Eşleşme · Zevk DNA</span>
                  <div class="cp-fv-moods"><span>Bilim-Kurgu</span><span>Gerilim</span></div>
                </div>`;
              } else if (f.id === 'search') {
                screen = `<div class="cp-fv-stage cp-fv-search">
                  <div class="cp-fv-search-bar">${icon('search')}<span>2020 sonrası aksiyon</span><kbd>Ctrl+K</kbd></div>
                  <div class="cp-fv-moods"><span>IMDb 7.5+</span><span>4K HDR</span><span>Film · Dizi</span></div>
                </div>`;
              } else if (f.id === 'customize') {
                screen = `<div class="cp-fv-stage cp-fv-custom">
                  <div class="cp-fv-layout-pills"><span class="is-on">Sol Yan</span><span>Alt Bar</span><span>Üst Bar</span></div>
                  <div class="cp-fv-sub-meta"><span>Menü Sırası</span><span>Köşe Rozetleri</span><span>Dikey / Yatay</span></div>
                </div>`;
              } else if (f.id === 'party') {
                screen = `<div class="cp-fv-stage cp-fv-party">
                  <div class="cp-fv-mini-wheel"><i></i></div>
                  <div class="cp-fv-room-badge"><span class="cp-room-live"><i></i> P2P ODA · 2/2</span><strong>Herkes İzlemek İstiyor!</strong></div>
                </div>`;
              } else if (f.id === 'spoiler') {
                screen = `<div class="cp-fv-stage cp-fv-spoiler">
                  <div class="cp-fv-prog-row"><span>S1 · B4 · Trakt &amp; JSON Senkron</span><b>%68</b></div>
                  <div class="cp-fv-prog-track"><span></span></div>
                  <div class="cp-fv-lock-row">${icon('lock')}<span>B5 Spoiler Korumalı</span><em>Recap Hazır</em></div>
                </div>`;
              } else if (f.id === 'offline') {
                screen = `<div class="cp-fv-stage cp-fv-offline">
                  <div class="cp-fv-dl-box">
                    <div class="cp-fv-dl-top">${icon('wifi-off')}<span>S1 · B1 İndiriliyor</span></div>
                    <div class="cp-oq-bar"><span></span></div>
                    <small>✓ Çevrimdışı Hazır · İnternetsiz İzle</small>
                  </div>
                  <div class="cp-fv-reel-pill"><img src="${base}images/gallery/short-series.webp" alt="CP ÖZEL Kısa Dizi" loading="lazy"><span>CP ÖZEL · 9:16</span></div>
                </div>`;
              } else {
                screen = `<div class="cp-fv-stage cp-fv-profiles">
                  <div class="cp-fv-avatar-row">
                    <span class="cp-fv-av is-a">🎬<b>Film</b></span>
                    <span class="cp-fv-av is-b">🧸<b>Çocuk</b></span>
                    <span class="cp-fv-av is-c">⚡<b>Anime</b></span>
                  </div>
                  <div class="cp-fv-pin">${icon('shield-check')}<span>PIN Kilidi · Kişisel Fotoğraf Avatarı</span></div>
                </div>`;
              }
              return `<article class="cp-fvideo-card" data-feature-cat="${f.cat}">
                <div class="cp-fvideo-screen">
                  <span class="cp-fvideo-badge">${f.badge}</span>
                  ${screen}
                </div>
                <div class="cp-fvideo-body">
                  <h3>${f.title}</h3>
                  <p>${f.desc}</p>
                </div>
              </article>`;
            }).join('')}
          </div>
        </section>

        <!-- RELEASE FOCUS -->
        <section class="cp-landing-release cp-landing-shell" aria-labelledby="landing-release-title">
          <div>
            <span class="cp-landing-eyebrow">v${pkg.version} · SÜRÜM ODAĞI</span>
            <h2 id="landing-release-title">16 aktif element çekirdeği<br><span>ve doğrulama yenilendi.</span></h2>
            <a href="${RELEASES}" target="_blank" rel="noopener noreferrer">Sürüm notlarını gör ${icon('arrow-up-right')}</a>
          </div>
          <ul>
            <li>${icon('sparkles')}<div><strong>Genişletilmiş 16 Element Taraması</strong><p>16 aktif element çekirdeği her içerik için daha fazla yüksek kaliteli yayın alternatifi toplar; başarısız bağlantılar akıllıca elenir.</p></div></li>
            <li>${icon('shield-check')}<div><strong>Android WebView &amp; Masaüstü Doğrulama</strong><p>Taşıyıcı başlık (header) koruması ve çoklu kaynak taramasıyla doğrulama isteyen bağlantılar kararlı şekilde çözülür.</p></div></li>
            <li>${icon('download')}<div><strong>Tüm Platformlar Senkron (v${pkg.version})</strong><p>Windows EXE, Android APK (aynı kalıcı release anahtarıyla imzalı), Linux DEB ve Flatpak doğrudan GitHub Releases’te.</p></div></li>
          </ul>
        </section>

        <!-- COMPARISON -->
        <section id="landing-compare" class="cp-landing-section cp-landing-shell" aria-labelledby="landing-compare-title">
          <div class="cp-landing-compare-intro">
            <div>
              <span class="cp-landing-eyebrow">PLATFORM KARŞILAŞTIRMASI</span>
              <h2 id="landing-compare-title">Masaüstünde ne var?<br><span>Android’de ne açılıyor?</span></h2>
            </div>
            <p>Aynı CinePulse çekirdeği; her platformun kendi donanım ve ekran ergonomisine göre özelleşmiş güçlü yanlarıyla.</p>
          </div>

          <div class="cp-compare-shared" aria-label="Her iki platformda ortak özellikler">
            <span class="cp-compare-shared-label">${icon('layers')} HER İKİ PLATFORMDA ORTAK</span>
            <div class="cp-compare-shared-pills">
              ${sharedCoreFeatures.map(f => `<span>${icon('check')}${f}</span>`).join('')}
            </div>
          </div>

          <div class="cp-compare-cards">
            ${platformSpotlights.map(p => `
              <article class="cp-compare-card ${p.featured ? 'is-featured' : ''}">
                <div class="cp-compare-card-head">
                  <span class="cp-compare-card-icon">${icon(p.icon)}</span>
                  <div>
                    <h3>${p.title}</h3>
                    <small>${p.sub}</small>
                  </div>
                </div>
                <ul>
                  ${p.items.map(item => `<li>${icon('check')}<span>${item}</span></li>`).join('')}
                </ul>
              </article>
            `).join('')}
          </div>

          <div class="cp-landing-web-note">
            ${icon('info')}
            <p><strong>Web sitesi yalnızca tanıtım ve indirme merkezidir;</strong> 16 aktif element taraması ve oynatma tam deneyim için kurulum paketlerinde çalışır.</p>
          </div>
        </section>

        <!-- LICENSE -->
        <section id="landing-license" class="cp-landing-section cp-landing-shell" aria-labelledby="landing-license-title">
          <div class="cp-landing-section-heading">
            <span class="cp-landing-eyebrow">YASAL GÜVENCE VE TELİF HAKKI</span>
            <h2 id="landing-license-title">Telif Hakkı ve<br><span>Özel Lisans Bildirimi.</span></h2>
            <p>CinePulse Studio, özgün arayüz mimarisi, marka kimliği ve tescilli kaynak kodlarıyla yasal koruma altındadır.</p>
          </div>
          <div class="cp-landing-license-box">
            <div class="cp-landing-license-icon">${icon('shield-alert')}</div>
            <div class="cp-landing-license-content">
              <div class="cp-landing-license-meta">
                <span class="cp-landing-license-tag lime">PROPRIETARY</span>
                <span class="cp-landing-license-tag">ALL RIGHTS RESERVED</span>
                <span class="cp-landing-license-tag">v${pkg.version}</span>
              </div>
              <h3>Copyright (c) 2024–2026 Çağatay (caca1403)</h3>
              <p>Bu proje ve tüm kaynak kodları özel mülkiyete tabi (Proprietary and Confidential) olup tüm yasal hakları saklıdır. Yazarın açık yazılı izni olmaksızın kaynak kodunun, arayüz bileşenlerinin veya mimarisinin herhangi bir ortamda kısmen veya tamamen kopyalanması, üçüncü şahıslara aktarılması, yetkisiz fork edilmesi, çoğaltılması veya dağıtılması kesinlikle yasaktır.</p>
              <a class="cp-landing-license-link" href="https://github.com/caca1403/cine-pulse/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">${icon('file-text')}Resmi LICENSE Sözleşmesini İncele ${icon('arrow-up-right')}</a>
            </div>
          </div>
        </section>

        <!-- FAQ -->
        <section id="landing-faq" class="cp-landing-section cp-landing-shell cp-landing-faq" aria-labelledby="landing-faq-title">
          <div>
            <span class="cp-landing-eyebrow">AKLINDA KALMASIN</span>
            <h2 id="landing-faq-title">Sık sorulan<br><span>sorular.</span></h2>
            <p>Başlamadan önce neyin nerede çalıştığını bil.</p>
            <div class="cp-landing-faq-actions">
              <button class="cp-landing-pill" data-faq-toggle-all="closed">Tümünü Aç</button>
            </div>
          </div>
          <div class="cp-landing-questions">
            ${faqs.map(([question, answer]) => `<details><summary>${question}${icon('plus')}</summary><p>${answer}</p></details>`).join('')}
          </div>
        </section>

        <!-- FINAL CTA -->
        <section class="cp-landing-final cp-landing-shell">
          <span class="cp-landing-eyebrow">ŞİMDİ SIRA SENDE</span>
          <h2>İndir, kur.<br><span>Bu akşamın hikâyesini bul.</span></h2>
          <p>İşletim sistemine uygun paketi indir ve saniyeler içinde izlemeye başla.</p>
          <div class="cp-landing-final-actions">
            ${primaryCtaHtml}
            <button class="cp-landing-button cp-landing-secondary" data-landing-section="landing-downloads">${icon('layers')}Tüm Paketler</button>
          </div>
          <a class="cp-landing-final-link" href="${RELEASES}" target="_blank" rel="noopener noreferrer">Sürüm notları ve tüm dosyalar ${icon('arrow-right')}</a>
        </section>
      </main>

      <!-- FOOTER -->
      <footer class="cp-landing-footer cp-landing-shell">
        <div class="cp-landing-footer-main">
          <a class="cp-landing-brand" href="#showcase">${renderSiteLogo('cp-landing-logo')}<span>Cine<span>Pulse</span></span></a>
          <span class="cp-landing-footer-slogan">Senin ekranın. Senin akışın.</span>
        </div>
        <div class="cp-landing-footer-meta">
          <span class="cp-landing-copyright">© 2024–2026 Çağatay (caca1403) · Tüm Hakları Saklıdır (Proprietary)</span>
          <div class="cp-landing-footer-links">
            <a href="https://github.com/caca1403/cine-pulse/blob/main/LICENSE" target="_blank" rel="noopener noreferrer">Lisans ${icon('file-text')}</a>
            <a href="${RELEASES}" target="_blank" rel="noopener noreferrer">GitHub Releases (v${pkg.version}) ${icon('arrow-up-right')}</a>
          </div>
        </div>
      </footer>
    </div>`,

    init(container) {
      const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const scrollBehavior = reducedMotion ? 'auto' : 'smooth';

      // Smooth section scrolling
      container.querySelectorAll('[data-landing-section]').forEach(button => {
        button.addEventListener('click', () => {
          container.querySelector(`#${button.dataset.landingSection}`)?.scrollIntoView({ behavior: scrollBehavior, block: 'start' });
        });
      });

      // ---- 60FPS CINEMATIC MOTION STAGE ----
      if (stageRaf) {
        cancelAnimationFrame(stageRaf);
        stageRaf = 0;
      }
      const stageFrame = container.querySelector('[data-stage-frame]');
      const stagePanels = [...container.querySelectorAll('[data-scene-panel]')];
      const stagePills = [...container.querySelectorAll('[data-stage-goto]')];
      const stageBars = [...container.querySelectorAll('[data-stage-bar]')];
      const stageToggle = container.querySelector('[data-stage-toggle]');
      const stageChromeTitle = container.querySelector('[data-stage-chrome-title]');
      const sceneTitles = [
        'CINEPULSE STUDIO · AURA MASAÜSTÜ',
        'CINEPULSE STUDIO · KAYNAK & ÇİFT DİL',
        'CINEPULSE STUDIO · ANDROID OYNATICI'
      ];

      if (stageFrame && stagePanels.length) {
        const SCENE_DURATION = 6200;
        let currentScene = 0;
        let isPlaying = !reducedMotion;
        let elapsed = 0;
        let lastTs = 0;

        const syncPlayState = () => {
          stageFrame.classList.toggle('is-paused', !isPlaying);
          if (stageToggle) {
            stageToggle.setAttribute('aria-pressed', String(!isPlaying));
            stageToggle.setAttribute('aria-label', isPlaying ? 'Oynatmayı duraklat' : 'Oynatmayı başlat');
          }
        };

        const setScene = (idx, resetElapsed = true) => {
          currentScene = ((idx % stagePanels.length) + stagePanels.length) % stagePanels.length;
          if (resetElapsed) elapsed = 0;
          stageFrame.dataset.scene = String(currentScene);
          if (stageChromeTitle) stageChromeTitle.textContent = sceneTitles[currentScene] || sceneTitles[0];

          stagePanels.forEach((panel, i) => {
            const active = i === currentScene;
            panel.classList.toggle('is-active', active);
            panel.setAttribute('aria-hidden', String(!active));
          });
          stagePills.forEach((pill, i) => {
            const active = i === currentScene;
            pill.classList.toggle('is-active', active);
            pill.setAttribute('aria-selected', String(active));
          });
          stageBars.forEach((bar, i) => {
            bar.style.transform = i < currentScene ? 'scaleX(1)' : 'scaleX(0)';
          });
        };

        const tick = (ts) => {
          if (!container.isConnected) {
            stageRaf = 0;
            return;
          }
          if (!lastTs) lastTs = ts;
          const dt = Math.min(ts - lastTs, 100);
          lastTs = ts;

          if (isPlaying) {
            elapsed += dt;
            if (elapsed >= SCENE_DURATION) {
              setScene(currentScene + 1, true);
            }
            const progress = Math.min(1, elapsed / SCENE_DURATION);
            const activeBar = stageBars[currentScene];
            if (activeBar) activeBar.style.transform = `scaleX(${progress.toFixed(4)})`;
          }
          stageRaf = requestAnimationFrame(tick);
        };

        stagePills.forEach(pill => {
          pill.addEventListener('click', () => {
            const idx = Number(pill.dataset.stageGoto) || 0;
            setScene(idx, true);
            lastTs = 0;
          });
        });

        stageToggle?.addEventListener('click', () => {
          isPlaying = !isPlaying;
          lastTs = 0;
          syncPlayState();
        });

        container.querySelector('[data-watch-demo]')?.addEventListener('click', () => {
          isPlaying = true;
          syncPlayState();
          setScene(0, true);
          lastTs = 0;
          container.querySelector('#landing-stage')?.scrollIntoView({ behavior: scrollBehavior, block: 'center' });
        });

        setScene(0, true);
        syncPlayState();
        stageRaf = requestAnimationFrame(tick);
      }

      // Interactive Install Walkthrough Tabs
      const guideRoot = container.querySelector('[data-install-guide]');
      const guideTabs = [...container.querySelectorAll('[data-guide-tab]')];
      const guidePanels = [...container.querySelectorAll('[data-guide-panel]')];
      guideTabs.forEach(tab => {
        tab.addEventListener('click', () => {
          const target = tab.dataset.guideTab;
          if (guideRoot) guideRoot.dataset.activeGuide = target;
          guideTabs.forEach(t => {
            const active = t === tab;
            t.classList.toggle('is-active', active);
            t.setAttribute('aria-selected', String(active));
          });
          guidePanels.forEach(p => {
            p.classList.toggle('is-active', p.dataset.guidePanel === target);
          });
        });
      });

      // Etkilesimli ozellik filtresi
      const featurePills = container.querySelectorAll('[data-feature-filter]');
      const featureCards = container.querySelectorAll('[data-feature-cat]');
      featurePills.forEach(pill => {
        pill.addEventListener('click', () => {
          const cat = pill.dataset.featureFilter;
          featurePills.forEach(p => {
            const active = p === pill;
            p.classList.toggle('is-active', active);
            p.setAttribute('aria-selected', String(active));
          });
          featureCards.forEach(card => {
            card.classList.toggle('is-hidden', cat !== 'all' && card.dataset.featureCat !== cat);
          });
        });
      });

      // SSS tumunu ac/kapat
      const faqToggleAll = container.querySelector('[data-faq-toggle-all]');
      const faqItems = container.querySelectorAll('#landing-faq details');
      faqToggleAll?.addEventListener('click', () => {
        const open = faqToggleAll.dataset.faqToggleAll !== 'open';
        faqItems.forEach(d => { d.open = open; });
        faqToggleAll.dataset.faqToggleAll = open ? 'open' : 'closed';
        faqToggleAll.textContent = open ? 'Tümünü Kapat' : 'Tümünü Aç';
      });

      // Canli surumler: her platform kendi manifestinden
      getReleaseInfo({
        version: pkg.version, versionCode: pkg.versionCode,
        apkUrl: `${RELEASES}/latest/download/cinepulse.apk`,
        desktopVersion: pkg.version, desktopVersionCode: pkg.versionCode,
        windowsUrl: '', debUrl: '', appImageUrl: ''
      }).then((info) => {
        if (!container.isConnected) return;
        const urlMap = {
          android: { url: info.apk.url, ver: info.apk.version },
          windows: { url: info.desktop.windows, ver: info.desktop.version },
          deb: { url: info.desktop.deb, ver: info.desktop.version },
          flatpak: { url: info.desktop.flatpak, ver: info.desktop.version }
        };
        Object.entries(urlMap).forEach(([platform, { url, ver }]) => {
          const card = container.querySelector(`[data-platform-download="${platform}"]`);
          if (card) {
            const link = card.querySelector('[data-pkgurl]');
            const tag = card.querySelector('[data-pkgver]');
            if (link && url) link.href = url;
            if (tag && ver) tag.textContent = `v${ver}`;
          }
          container.querySelectorAll(`[data-hero-download="${platform}"]`).forEach(heroLink => {
            if (url) heroLink.href = url;
          });
        });
      }).catch(() => {});

      // Subtle scroll-reveal for sections
      const root = container.querySelector('.cp-landing');
      if (root && !reducedMotion && 'IntersectionObserver' in window) {
        root.querySelectorAll('main > section:not(.cp-landing-hero)').forEach(section => {
          section.classList.add('cp-reveal');
        });
        const io = new IntersectionObserver(entries => {
          entries.forEach(entry => {
            if (!entry.isIntersecting) return;
            entry.target.classList.add('is-revealed');
            io.unobserve(entry.target);
          });
        }, { threshold: 0.05, rootMargin: '0px 0px -40px 0px' });
        root.querySelectorAll('.cp-reveal').forEach(el => io.observe(el));
      }

      // Canli TV web block notice (preserved contract)
      try {
        if (sessionStorage.getItem('cp_livetv_web_block') === '1') {
          sessionStorage.removeItem('cp_livetv_web_block');
          const note = document.createElement('p');
          note.className = 'cp-landing-live-notice';
          note.textContent = 'Canlı TV, masaüstü ve Android uygulamasında kullanılabilir. Aşağıdan platformunu seçebilirsin.';
          container.querySelector('.cp-landing-hero-copy')?.append(note);
        }
      } catch (_) {}

      renderIcons(container);
    }
  };
}
