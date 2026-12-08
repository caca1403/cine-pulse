/* ==========================================================================
   CinePulse — Merkezi Video Çıkarıcı (Extractor) Havuzu & Yönlendiricisi
   --------------------------------------------------------------------------
   Tekrarlanan video barındırıcı çözücülerini (Pilavyer, FirePlayer/VidPapi,
   VidMoly/Vixolity, OK.ru, Sibnet, PixelDrain, Dzen) tek yerde toplar. Bir
   barındırıcı değişince yalnızca ilgili çıkarıcı güncellenir; tüm çekirdekler
   buradan yararlanır.
   ========================================================================== */

import { dzenCoz, dzenEslesir } from './dzen.js';
import { firePlayerCoz, firePlayerEslesir, firePlayerHashCikar } from './fireplayer.js';
import { okRuCoz, okRuEslesir } from './okru.js';
import { pilavyerCoz, pilavyerEslesir } from './pilavyer.js';
import { pixeldrainCoz, pixeldrainEslesir } from './pixeldrain.js';
import { sibnetCoz, sibnetEslesir } from './sibnet.js';
import { vidmolyCoz, vidmolyEslesir } from './vidmoly.js';

export const EXTRACTOR_KAYIT = Object.freeze([
  { id: 'pilavyer', eslesir: pilavyerEslesir, coz: pilavyerCoz },
  { id: 'fireplayer', eslesir: firePlayerEslesir, coz: firePlayerCoz },
  { id: 'vidmoly', eslesir: vidmolyEslesir, coz: vidmolyCoz },
  { id: 'okru', eslesir: okRuEslesir, coz: okRuCoz },
  { id: 'sibnet', eslesir: sibnetEslesir, coz: sibnetCoz },
  { id: 'pixeldrain', eslesir: pixeldrainEslesir, coz: pixeldrainCoz },
  { id: 'dzen', eslesir: dzenEslesir, coz: dzenCoz },
]);

/** Verilen embed URL'si ile eşleşen merkezi çıkarıcı kaydını döndürür. */
export function extractorBul(url) {
  const s = String(url || '').trim();
  if (!s) return null;
  return EXTRACTOR_KAYIT.find((e) => e.eslesir(s)) || null;
}

/**
 * Verilen embed URL'sini uygun merkezi çıkarıcıyla çözer.
 * Eşleşen çıkarıcı yoksa veya çözüm başarısızsa null döner.
 */
export async function embedCoz(url, opts = {}) {
  const kayit = extractorBul(url);
  if (!kayit) return null;
  return kayit.coz(url, opts);
}

export {
  dzenCoz,
  dzenEslesir,
  firePlayerCoz,
  firePlayerEslesir,
  firePlayerHashCikar,
  okRuCoz,
  okRuEslesir,
  pilavyerCoz,
  pilavyerEslesir,
  pixeldrainCoz,
  pixeldrainEslesir,
  sibnetCoz,
  sibnetEslesir,
  vidmolyCoz,
  vidmolyEslesir,
};
