// UI aliases only. Provider IDs and URLs remain available to the resolver.
// ONEK KURALI: bir kaynağın id'si kazıyıcının ürettiği önektir (`dml_`, `ddz_`,
// `sp_<slug>_`). Her önek TEK aileye düşer. Listenin SON SATIRI tarafsız
// yutucudur (Nexus): tanınmayan kaynak böylece gerçek bir sitenin kod adını
// üstlenmez.
import { KAYIT as TUM_KAYIT } from '../../providers/kayit.js';

// Kısa dizi hatları (elle yazılmış)
const ELLE_AILER = [
  { alias: 'Dora', provider: 'Dramalar', prefixes: ['dml_', 'dramalar_'], sources: ['Dramalar'] },
  { alias: 'Rhea', provider: 'DramaDizilerim', prefixes: ['ddz_', 'dramadizilerim_'], sources: ['DramaDizilerim'] },
  { alias: 'Starfire', provider: '', prefixes: ['sz_', 'shortizle_'], sources: ['Shortizle', 'Starfire'] },
  { alias: 'Nova', provider: '', prefixes: ['dp_', 'dramaplus_'], sources: ['Nova'] },
  { alias: 'Vega', provider: '', prefixes: ['diz_', 'dramaizlesene_'], sources: ['Vega'] },
];

// Kahraman sağlayıcıları — tek doğruluk kaynağı KAYIT'tir, kod adları oradan gelir.
// Arayüz bu tabloyu görür; gerçek site adı hiçbir zaman buraya girmez.
const KAHRAMAN_AILER = [...TUM_KAYIT.entries()]
  .map(([ad, k]) => ({ alias: ad, provider: '', prefixes: [k.onek], sources: [] }))
  .sort((a, b) => a.alias.localeCompare(b.alias, 'en'));

export const SOURCE_FAMILIES = [
  ...ELLE_AILER,
  ...KAHRAMAN_AILER,
  // Eklenti satırları: kullanıcı kendi eklentisini getirir; kod adı
  // tarafsız "Eklenti"dir (harfi sonradan kardeş sırası belirler).
  { alias: 'Eklenti', provider: '', prefixes: ['eklenti:'], sources: [] },
  // Yerel torrent motoru hattı: kaynak etiketi 'Torrent' → anonim kod adı da
  // 'Torrent' ('Nexus' yutucusuna düşürülmesin — kullanıcı motor satırını
  // eklenti satırından ayırt edebilsin, 2026-10-26).
  { alias: 'Torrent', provider: '', prefixes: [], sources: ['Torrent'] },
  // Birleşik Canlı Eklenti Motoru — CinePulse markalı anonim kod adları
  { alias: 'Pulse Zirve', provider: '', prefixes: ['motor_film_joyboy_', 'motor_dizi_joyboy_'], sources: ['Pulse Zirve'] },
  { alias: 'Pulse Mavi', provider: '', prefixes: ['motor_film_clover_', 'motor_dizi_clover_'], sources: ['Pulse Mavi'] },
  { alias: 'Pulse Vix', provider: '', prefixes: ['motor_film_imu_', 'motor_dizi_imu_'], sources: ['Pulse Vix'] },
  { alias: 'Pulse As', provider: '', prefixes: ['motor_film_ace_', 'motor_dizi_ace_'], sources: ['Pulse As'] },
  { alias: 'Pulse Ejder', provider: '', prefixes: ['motor_film_dragon_', 'motor_dizi_dragon_'], sources: ['Pulse Ejder'] },
  { alias: 'Pulse Aura', provider: '', prefixes: ['motor_film_katakuri_', 'motor_dizi_katakuri_'], sources: ['Pulse Aura'] },
  { alias: 'Pulse Kaptan', provider: '', prefixes: ['motor_film_teach_', 'motor_dizi_teach_'], sources: ['Pulse Kaptan'] },
  { alias: 'Pulse Yıldız', provider: '', prefixes: ['motor_film_shiki_', 'motor_dizi_shiki_'], sources: ['Pulse Yıldız'] },
  { alias: 'Pulse Rota', provider: '', prefixes: ['motor_film_rayleigh_', 'motor_dizi_rayleigh_'], sources: ['Pulse Rota'] },
  { alias: 'Pulse Orijinal', provider: '', prefixes: ['motor_film_marco_', 'motor_dizi_marco_'], sources: ['Pulse Orijinal'] },
  { alias: 'Pulse Kuzey', provider: '', prefixes: ['motor_film_loki_', 'motor_dizi_loki_'], sources: ['Pulse Kuzey'] },
  { alias: 'Pulse Akış+', provider: '', prefixes: ['motor_film_hancock_', 'motor_dizi_hancock_'], sources: ['Pulse Akış+'] },
  { alias: 'Pulse Derin', provider: '', prefixes: ['motor_film_jinbe_', 'motor_dizi_jinbe_'], sources: ['Pulse Derin'] },
  { alias: 'Pulse Kore', provider: '', prefixes: ['motor_dizi_dizikorea_'], sources: ['Pulse Kore'] },
  { alias: 'Pulse Best', provider: '', prefixes: ['motor_film_hdfilmizlebest_'], sources: ['Pulse Best'] },
  { alias: 'Pulse Süper', provider: '', prefixes: ['motor_film_superfilmizle_'], sources: ['Pulse Süper'] },
  { alias: 'Pulse Pal', provider: '', prefixes: ['motor_dizi_dizipalhub_'], sources: ['Pulse Pal'] },
  { alias: 'Pulse Bol', provider: '', prefixes: ['motor_dizi_dizibol_'], sources: ['Pulse Bol'] },
  { alias: 'Pulse Gom', provider: '', prefixes: ['motor_dizi_dizigom_tr_'], sources: ['Pulse Gom'] },
  { alias: 'Pulse Box', provider: '', prefixes: ['motor_dizi_dizibox_pro_'], sources: ['Pulse Box'] },
  { alias: 'Pulse Seri+', provider: '', prefixes: ['motor_dizi_patrondiziyou_'], sources: ['Pulse Seri+'] },
  { alias: 'Pulse Vizyon+', provider: '', prefixes: ['motor_dizi_filmizyon_', 'motor_film_filmizyon_'], sources: ['Pulse Vizyon+'] },
  { alias: 'Pulse Prime HD', provider: '', prefixes: ['motor_film_hdfilmcehennemi_', 'motor_dizi_hdfilmcehennemi_'], sources: ['Pulse Prime HD'] },
  { alias: 'Pulse Ultra', provider: '', prefixes: ['motor_film_vidmody_', 'motor_dizi_vidmody_'], sources: ['Pulse Ultra'] },
  { alias: 'Pulse Akım', provider: '', prefixes: ['motor_film_dizifilm_', 'motor_dizi_dizifilm_'], sources: ['Pulse Akım'] },
  { alias: 'Pulse Sahne', provider: '', prefixes: ['motor_film_sinemacx_', 'motor_dizi_sinemacx_'], sources: ['Pulse Sahne'] },
  { alias: 'Pulse Klasik', provider: '', prefixes: ['motor_film_kultfilmler_'], sources: ['Pulse Klasik'] },
  { alias: 'Pulse Neo', provider: '', prefixes: ['motor_film_sinewix_', 'motor_dizi_sinewix_'], sources: ['Pulse Neo'] },
  { alias: 'Pulse Sinema', provider: '', prefixes: ['motor_film_setfilmizle_'], sources: ['Pulse Sinema', 'Film Motoru · A'] },
  { alias: 'Pulse Vizyon', provider: '', prefixes: ['motor_film_hdfilmizle_'], sources: ['Pulse Vizyon', 'Film Motoru · B'] },
  { alias: 'Pulse Mod', provider: '', prefixes: ['motor_film_filmmodu_'], sources: ['Pulse Mod'] },
  { alias: 'Pulse Web', provider: '', prefixes: ['motor_film_webteizle_'], sources: ['Pulse Web'] },
  { alias: 'Pulse Kasa', provider: '', prefixes: ['motor_film_hdfilmdelisi_'], sources: ['Pulse Kasa'] },
  { alias: 'Pulse Makine', provider: '', prefixes: ['motor_film_filmmakinesi_'], sources: ['Pulse Makine'] },
  { alias: 'Pulse HD', provider: '', prefixes: ['motor_film_fullhdfilmizlesene_'], sources: ['Pulse HD', 'Film Motoru · C'] },
  { alias: 'Pulse Çift', provider: '', prefixes: ['motor_film_dizibal_', 'motor_dizi_dizibal_'], sources: ['Pulse Çift', 'Film Motoru · D', 'Dizi Motoru · D'] },
  { alias: 'Pulse Seri', provider: '', prefixes: ['motor_dizi_diziyou_'], sources: ['Pulse Seri', 'Dizi Motoru · A'] },
  { alias: 'Pulse Ekran', provider: '', prefixes: ['motor_dizi_dizimom_'], sources: ['Pulse Ekran', 'Dizi Motoru · B'] },
  { alias: 'Pulse Kutu', provider: '', prefixes: ['motor_dizi_dizibox_', 'motor_dizi_ddizibox_', 'motor_film_ddizibox_'], sources: ['Pulse Kutu', 'Dizi Motoru · C'] },
  { alias: 'Pulse Global', provider: '', prefixes: ['motor_dizi_yabancidizi_', 'motor_dizi_vidlink_', 'motor_film_vidlink_'], sources: ['Pulse Global'] },
  { alias: 'Pulse Toon', provider: '', prefixes: ['motor_dizi_animecix_', 'motor_film_animecix_'], sources: ['Pulse Toon'] },
  { alias: 'Pulse Toon+', provider: '', prefixes: ['motor_dizi_animecix_tr_'], sources: ['Pulse Toon+'] },
  { alias: 'Pulse Anime', provider: '', prefixes: ['motor_dizi_sonanime_', 'motor_film_sonanime_'], sources: ['Pulse Anime'] },
  { alias: 'Pulse Çizgi', provider: '', prefixes: ['motor_dizi_animom_'], sources: ['Pulse Çizgi'] },
  { alias: 'Pulse Anizm', provider: '', prefixes: ['motor_dizi_anizm_'], sources: ['Pulse Anizm'] },
  { alias: 'Pulse Kids', provider: '', prefixes: ['motor_dizi_cizgimax_'], sources: ['Pulse Kids'] },
  { alias: 'Pulse Land', provider: '', prefixes: ['motor_dizi_animland_', 'motor_film_animland_'], sources: ['Pulse Land'] },
  { alias: 'Pulse Belgesel', provider: '', prefixes: ['motor_dizi_belgeselx_', 'motor_film_belgeselx_'], sources: ['Pulse Belgesel'] },
  { alias: 'Pulse Roket', provider: '', prefixes: ['motor_dizi_roketdizi_'], sources: ['Pulse Roket'] },
  { alias: 'Pulse Vix+', provider: '', prefixes: ['motor_dizi_vixolity_'], sources: ['Pulse Vix+'] },
  { alias: 'Pulse Sezon', provider: '', prefixes: ['motor_dizi_sezonlukdizi_', 'motor_film_sezonlukdizi_'], sources: ['Pulse Sezon'] },
  { alias: 'Pulse Roll', provider: '', prefixes: ['motor_dizi_diziroll_', 'motor_film_diziroll_'], sources: ['Pulse Roll'] },
  { alias: 'Pulse Lider', provider: '', prefixes: ['motor_dizi_liderfilmizle_', 'motor_film_liderfilmizle_'], sources: ['Pulse Lider'] },
  { alias: 'Pulse Dexter', provider: '', prefixes: ['motor_dizi_dexterpw_', 'motor_film_dexterpw_'], sources: ['Pulse Dexter'] },
  { alias: 'Pulse Pod', provider: '', prefixes: ['motor_dizi_dizipod_'], sources: ['Pulse Pod'] },
  { alias: 'Pulse Bak', provider: '', prefixes: ['motor_dizi_dizibak_'], sources: ['Pulse Bak'] },
  { alias: 'Pulse Atlas', provider: '', prefixes: ['motor_dizi_dizilab_'], sources: ['Pulse Atlas'] },
  { alias: 'Pulse Alfa', provider: '', prefixes: ['motor_film_hdfilmcehennemi2_', 'motor_dizi_hdfilmcehennemi2_'], sources: ['Pulse Alfa'] },
  { alias: 'Pulse Dalga', provider: '', prefixes: ['motor_dizi_diziizle3_'], sources: ['Pulse Dalga'] },
  { alias: 'Pulse Akış', provider: '', prefixes: ['motor_dizi_dizigom_', 'motor_'], sources: ['Pulse Akış', 'Dizi Motoru · E'] },
  // Evrensel domain-bağımsız Türkçe Dublaj sniffer katmanı (gerçek site adı sızmaz)
  { alias: 'Pulse Prime', provider: '', prefixes: ['sp_evrensel_'], sources: ['Pulse Prime', 'Evrensel'] },
  // Tarafsız yutucu (SON SATIR olmalı): tanınmayan id gerçek bir sitenin
  // kod adını almaz, kullanıcıyı yanıltmaz. Boşluklar hiçbir id/esme eşleşmez.
  { alias: 'Nexus', provider: '', prefixes: [], sources: [] },
];

export function getSourceFamily(source) {
  const id = String(source?.id || '').toLowerCase();
  const name = String(source?.source || '').toLowerCase();
  // IDs win over shared host names.
  return SOURCE_FAMILIES.find(f => f.prefixes.some(p => id.startsWith(p)))
    || SOURCE_FAMILIES.find(f => f.sources.some(s => name === s.toLowerCase()))
    // Son satırdaki tarafsız yutucuya düşer ('Nexus'); yanlış site adı atamaz.
    || SOURCE_FAMILIES.at(-1);
}

/** Kaynak id'sinden anonim kod adı (Dora, Rhea…). Ham id asla dönmez:
 *  eşleşme yoksa tarafsız yutucu 'Nexus'. */
export function getAliasForId(id) {
  const kimlik = String(id || '');
  if (!kimlik) return 'Nexus';
  return getSourceFamily({ id: `${kimlik}_` }).alias;
}

function letter(index) {
  let out = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) out = String.fromCharCode(65 + (n - 1) % 26) + out;
  return out;
}

export function getAnonymousSourceLabel(source, siblings = []) {
  const family = getSourceFamily(source);
  const peers = siblings.filter(s => getSourceFamily(s).alias === family.alias)
    .sort((a, b) => String(a.id || '').localeCompare(String(b.id || '')));
  const index = peers.findIndex(s => s === source || (s.id && s.id === source?.id));
  // #5: kullanıcı eklentisinin adı anonim kod adıyla taşınır — harf sıralaması
  // gürültü olur (ad zaten ayırt eder). Ad, kullanıcının eklediği eklenti
  // adıdır; gerçek site adı değildir.
  if (source?.eklentiAdi) return `${family.alias} · ${source.eklentiAdi}`;
  const label = peers.length > 1 && index >= 0 ? `${family.alias} ${letter(index)}` : family.alias;
  if (source?.requiresVerification && !source?.verificationCompleted) return `${label} · Doğrulama gerekli`;
  return label;
}
