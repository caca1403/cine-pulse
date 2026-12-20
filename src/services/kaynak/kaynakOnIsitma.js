/* KAYNAK ISITMA — "hemen oynasın, bekleme olmasın" (kullanıcı 2026-11-23:
 * "çıkmıyor işte hemen çıkmalı oynatılmalı bekleme olmamalı").
 *
 * NEDEN: Oynatıcı ilk kez açıldığında kaynak taraması SIFIRDAN koşuyordu;
 * kullanıcı "Türkçe Dublaj Yayınlar Aranıyor..." perdesinde 5-15 sn bekliyordu.
 *
 * ÇÖZÜM: Detay sayfası AÇILIR açılmaz tarama arka planda başlatılır
 * (kullanıcı özeti/oyuncuları okurken). Tarama bittiğinde sonuç
 * providerAggregator'ın kendi oturum önbelleğine (streamServersCache) yazar.
 * Oynatıcı açıldığında aynı anahtarla tarama çağırır, önbellekten TAZE
 * (2 dk'dan genç) sonucu ANINDA alır ve ilk kareyi beklemeden basar;
 * arkasından canlı tarama yine koşar (imza tazeleme + yeni hatlar).
 *
 * KURALLAR:
 *  - Aynı içerik+bölüm için 2 dk içinde TEK tarama; istek çakışması yok.
 *  - Isıtma hatası ASLA yüzeye çıkmaz (oynatıcı kendi taramasını yapar).
 *  - Bellek: en çok 12 kayıt (LRU), uygulama kapanınca biter.
 */
import { getStreamingServersProgressive } from './providerAggregator.js';

const TAZE_MS = 120000;   // 2 dk: imzalı HLS adresleri bu süre içinde geçerli
const MAX_KAYIT = 12;

const kayitlar = new Map(); // anahtar -> { zaman, promesa }

function isitmaTuruNormalize(type) {
  const raw = String(type || 'movie').toLowerCase();
  if (raw === 'movie') return 'movie';
  if (raw === 'short-drama') return 'short-drama';
  return 'tv';
}

function isitmaAnahtari({ type, tmdbId, title, season, episode }) {
  return `${isitmaTuruNormalize(type)}|${tmdbId || title || ''}|s${Number(season) || 1}e${Number(episode) || 1}`;
}

/**
 * İçeriğin kaynaklarını arka planda ısıtır (idempotent).
 * Aynı içerik 2 dk içinde yeniden istenirse YENİ tarama başlatmaz.
 * @returns {Promise<object|null>|null} süren/bitecek tarama; parametre eksikse null
 */
export function kaynaklariIsit(sorgu = {}) {
  const {
    type = 'movie',
    tmdbId = null,
    imdbId = '',
    title = '',
    originalTitle = '',
    year = '',
    season = 1,
    episode = 1
  } = sorgu || {};
  if (!tmdbId && !title) return null;

  const normType = isitmaTuruNormalize(type);
  const anahtar = isitmaAnahtari({ type: normType, tmdbId, title, season, episode });
  const eski = kayitlar.get(anahtar);
  if (eski && Date.now() - eski.zaman < TAZE_MS) return eski.promesa;

  let promesa = null;
  promesa = (async () => {
    try {
      const sonuc = await getStreamingServersProgressive({
        type: normType,
        tmdbId,
        imdbId: imdbId || '',
        title,
        originalTitle: originalTitle || '',
        seriesTitle: title,
        year: year || '',
        season,
        episode,
        isPrewarm: true
      });
      if (!sonuc || !(Number(sonuc.totalServers) > 0)) {
        if (kayitlar.get(anahtar)?.promesa === promesa) kayitlar.delete(anahtar);
      }
      return sonuc;
    } catch (hata) {
      if (kayitlar.get(anahtar)?.promesa === promesa) kayitlar.delete(anahtar);
      console.debug('[ısıtma] tarama başarısız (oynatıcı kendi taramasını yapar) —', String(hata?.message || hata).slice(0, 120));
      return null;
    }
  })();

  kayitlar.set(anahtar, { zaman: Date.now(), promesa });
  while (kayitlar.size > MAX_KAYIT) kayitlar.delete(kayitlar.keys().next().value);
  return promesa;
}

/** Test/teşhis: ısıtma kayıtlarını boşaltır. */
export function _isitmaBosalt() { kayitlar.clear(); }
