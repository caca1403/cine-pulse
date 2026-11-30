/**
 * Android yerli oynatıcı (Media3 / ExoPlayer) DOM sahne ve alt çekmece denetleyicisi.
 * WebView içinde yalnızca sahne kapak/seekbar/iz/hız/ölçek alt sayfasını yönetir.
 */
import {
  nativeDurum,
  nativeIzler,
  nativeIzSec,
  nativeHiz,
  nativeOran,
  nativeSarmala,
  nativeAtla,
} from '../../services/platform/nativePlayer.js';

export function createNativeStageController(ctx) {
  let nativeSahneSayaci = null;
  let nativeSahneSayfa = '';
  let nativeHizSecim = 1;
  let nativeOlcekSecim = 'contain';

  function nativeSaatMetni(saniye) {
    const sn = Math.max(0, Math.floor(Number(saniye) || 0));
    const iki = (n) => String(n).padStart(2, '0');
    const saat = Math.floor(sn / 3600);
    const dakika = Math.floor((sn % 3600) / 60);
    const kalanSn = sn % 60;
    return saat > 0
      ? `${iki(saat)}:${iki(dakika)}:${iki(kalanSn)}`
      : `${iki(dakika)}:${iki(kalanSn)}`;
  }

  function nativeSahneDurdur() {
    if (nativeSahneSayaci) { clearInterval(nativeSahneSayaci); nativeSahneSayaci = null; }
  }

  function nativeSahneCip(metin, secili, tiklama) {
    const cip = document.createElement('button');
    cip.type = 'button';
    cip.className = 'native-cip cp-press';
    cip.textContent = metin;
    cip.setAttribute('aria-pressed', secili ? 'true' : 'false');
    cip.addEventListener('click', tiklama);
    return cip;
  }

  function nativeSahneSheetCiz(sayfa) {
    const baslik = document.getElementById('native-sheet-baslik');
    const govde = document.getElementById('native-sheet-govde');
    if (!govde || !baslik) return;
    govde.textContent = '';

    if (sayfa === 'altyazi' || sayfa === 'ses') {
      const sesMi = sayfa === 'ses';
      baslik.textContent = sesMi ? 'Ses Parçaları' : 'Altyazılar';
      const izler = nativeIzler().filter((iz) => iz.tur === (sesMi ? 'ses' : 'altyazi'));
      if (!izler.length) {
        const bos = document.createElement('p');
        bos.className = 'native-sheet-bos';
        bos.textContent = sesMi
          ? 'Bu yayında ses parçası listesi alınamadı.'
          : 'Bu yayında altyazı izi bulunamadı.';
        govde.appendChild(bos);
        return;
      }
      izler.forEach((iz) => {
        const satir = document.createElement('button');
        satir.type = 'button';
        satir.className = 'native-sheet-satir cp-press';
        satir.setAttribute('aria-pressed', iz.secili ? 'true' : 'false');
        const ad = document.createElement('span');
        ad.textContent = iz.etiket;
        const im = document.createElement('i');
        im.setAttribute('data-lucide', iz.secili ? 'check' : 'circle');
        satir.append(ad, im);
        satir.addEventListener('click', () => {
          if (nativeIzSec(iz.tur, iz.indeks)) nativeSahneSheetCiz(sayfa);
          else ctx.showToast('Bu oynatıcıda iz seçimi desteklenmiyor.', 'info');
        });
        govde.appendChild(satir);
      });
      ctx.renderPlayerIcons(govde);
      return;
    }

    if (sayfa === 'hiz') {
      baslik.textContent = 'Oynatma Hızı';
      const grup = document.createElement('div');
      grup.className = 'native-cip-grup';
      const hizlar = [0.5, 0.75, 1, 1.25, 1.5, 2];
      const durum = nativeDurum();
      nativeHizSecim = durum.hiz || nativeHizSecim;
      hizlar.forEach((hiz) => {
        grup.appendChild(nativeSahneCip(`${hiz}x`, Math.abs(nativeHizSecim - hiz) < 0.01, () => {
          nativeHiz(hiz);
          nativeHizSecim = hiz;
          nativeSahneSheetCiz('hiz');
        }));
      });
      govde.appendChild(grup);
      return;
    }

    if (sayfa === 'olcek') {
      baslik.textContent = 'Video Ölçekleme';
      const grup = document.createElement('div');
      grup.className = 'native-cip-grup';
      [
        { mod: 'contain', ad: 'Sığdır (contain)' },
        { mod: 'zoom', ad: 'Yükseklik (zoom)' },
        { mod: 'fill', ad: 'Dolgu (fill)' },
      ].forEach((secenek) => {
        grup.appendChild(nativeSahneCip(secenek.ad, nativeOlcekSecim === secenek.mod, () => {
          if (!nativeOran(secenek.mod)) {
            ctx.showToast('Bu oynatıcıda ölçekleme yok.', 'info');
            return;
          }
          nativeOlcekSecim = secenek.mod;
          nativeSahneSheetCiz('olcek');
        }));
      });
      govde.appendChild(grup);
      return;
    }

    // Oynatıcı: bilgi paneli — oynatma komutu yok, hangi oynatıcı açık.
    baslik.textContent = 'Oynatıcı';
    const durum = nativeDurum();
    const bilgi = document.createElement('div');
    bilgi.className = 'native-bilgi';
    const poker = document.createElement('strong');
    poker.textContent = 'Cihaz oynatıcısı (Media3 / ExoPlayer)';
    const aciklama = document.createElement('span');
    aciklama.textContent = 'Görüntü ve ses, cihazın donanım çözücüsünde oynatılıyor. WebView oynatıcısı bu cihazda kullanılmaz.';
    const ozet = document.createElement('span');
    ozet.textContent = `Hız: ${nativeHizSecim}x · Ses: %${Math.round(durum.ses * 100)} · Konum: ${nativeSaatMetni(durum.konum)} / ${nativeSaatMetni(durum.sure)}`;
    bilgi.append(poker, aciklama, ozet);
    govde.appendChild(bilgi);
  }

  function nativeSahneSheetKapat() {
    const sheet = document.getElementById('native-sheet');
    if (sheet) sheet.classList.add('hidden');
    document.querySelector('.native-sahne')?.classList.remove('sheet-acik');
    nativeSahneSayfa = '';
    document.querySelectorAll('.native-menu-seg').forEach((b) => b.setAttribute('aria-selected', 'false'));
  }

  function nativeSahneSheetAc(sayfa) {
    const sheet = document.getElementById('native-sheet');
    if (!sheet) return;
    if (nativeSahneSayfa === sayfa && !sheet.classList.contains('hidden')) {
      nativeSahneSheetKapat();
      return;
    }
    nativeSahneSayfa = sayfa;
    sheet.classList.remove('hidden');
    document.querySelector('.native-sahne')?.classList.add('sheet-acik');
    document.querySelectorAll('.native-menu-seg').forEach((b) => {
      b.setAttribute('aria-selected', String(b.dataset.sayfa === sayfa));
    });
    nativeSahneSheetCiz(sayfa);
  }

  function nativeSahneBaglan() {
    nativeSahneDurdur();
    nativeSahneSayfa = '';
    const sahne = document.querySelector('.native-sahne');
    // Sahne sınıfı YALNIZ native sahne DOM'dayken: kaynak bulunamadı /
    // tarama ekranları normal (kaydırılabilir) düzende kalır.
    ctx.modalContainer.classList.toggle('cinema-sahne-native', Boolean(sahne));
    if (!sahne) return;

    const cubuk = document.getElementById('native-zaman-cubugu');
    const simdi = document.getElementById('native-sure-simdi');
    const toplam = document.getElementById('native-sure-toplam');
    let surukluyor = false;
    let sure = 0;

    const boya = (yuzde) => cubuk?.style.setProperty('--dolan', `${Math.min(100, Math.max(0, yuzde))}%`);
    const bitir = () => {
      if (!surukluyor) return;
      surukluyor = false;
      if (cubuk && sure > 0) nativeSarmala((Number(cubuk.value) / 1000) * sure);
    };

    document.getElementById('native-btn-geri10')?.addEventListener('click', () => { nativeAtla(-10); ctx.cpDokun('light'); });
    document.getElementById('native-btn-ileri10')?.addEventListener('click', () => { nativeAtla(10); ctx.cpDokun('light'); });
    const durdurBtn = document.getElementById('native-btn-durdur');
    durdurBtn?.addEventListener('click', () => {
      ctx.cpDokun('light');
      if (ctx.oynatmaOynuyor()) {
        ctx.oynatmaDurdur();
        durdurBtn.querySelector('i')?.replaceChildren();
        durdurBtn.innerHTML = '<span class="native-seek-daire native-seek-daire--buyuk"><i data-lucide="play"></i></span>';
      } else {
        ctx.oynatmaBaslat();
        durdurBtn.innerHTML = '<span class="native-seek-daire native-seek-daire--buyuk"><i data-lucide="pause"></i></span>';
      }
      ctx.renderIcons(document.body);
    });

    if (cubuk) {
      cubuk.addEventListener('pointerdown', () => { surukluyor = true; });
      cubuk.addEventListener('pointerup', bitir);
      cubuk.addEventListener('pointercancel', bitir);
      cubuk.addEventListener('change', bitir);
      cubuk.addEventListener('input', () => {
        const yuzde = Number(cubuk.value) / 10;
        boya(yuzde);
        if (simdi) simdi.textContent = nativeSaatMetni(sure > 0 ? (yuzde / 100) * sure : 0);
      });
    }

    document.getElementById('native-sheet-kapat')?.addEventListener('click', nativeSahneSheetKapat);
    sahne.querySelectorAll('.native-menu-seg').forEach((btn) => {
      btn.addEventListener('click', () => nativeSahneSheetAc(btn.dataset.sayfa));
    });

    const guncelle = () => {
      if (!document.body.contains(sahne)) { nativeSahneDurdur(); return; }
      const durum = nativeDurum();
      sure = durum.sure;
      if (durum.konum > 0 || durum.sure > 0) {
        sahne.classList.add('native-hazir');
        ctx.nativeHazirIlkKare();
      }
      if (durum.hiz > 0) nativeHizSecim = durum.hiz;
      if (!surukluyor && cubuk) {
        const yuzde = sure > 0 ? Math.min(100, Math.max(0, (durum.konum / sure) * 100)) : 0;
        cubuk.value = String(Math.round(yuzde * 10));
        boya(yuzde);
        if (simdi) simdi.textContent = nativeSaatMetni(durum.konum);
      }
      if (toplam) toplam.textContent = sure > 0 ? nativeSaatMetni(sure) : '00:00';
    };
    guncelle();
    nativeSahneSayaci = setInterval(guncelle, 250);
    try { ctx.getPlaybackScope()?.add?.(nativeSahneDurdur); } catch (_) { }
  }

  return {
    nativeSaatMetni,
    nativeSahneDurdur,
    nativeSahneBaglan,
  };
}

