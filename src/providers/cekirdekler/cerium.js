/* ==========================================================================   CinePulse — "Cerium" çekirdeği (birinci taraf, bağımlılıksız) — YALNIZ TV   --------------------------------------------------------------------------   Kısa dizi / dikey mini dizi doğrudan akış çekirdeği — 0 iframe kuralı.   Yalnızca canlı doğrulanan doğrudan .m3u8 (HLS) veya .mp4 akışları döndürür;   gömülü oynatıcı / iframe ASLA üretmez; loopback proxy URL'si ASLA döndürmez.   Kapsanan canlı doğrulanmış kaynak hatları (2026-12):     • Hat A (sdp): shortdizipal.com — /api/titles (3000+ dizi, Dublajlı +       Altyazılı) → /api/titles/{id} → /api/play/{id}/{ep}?provider=&external=       → HTTP 206 MP4 / #EXTM3U HLS (sıfır CF/CAPTCHA).     • Hat B (dp): api.dramaplus.tv — /api/catalog (86+ dizi) → /api/series?id=       → doğrudan #EXTM3U HLS / MP4 (cdn.dramatr.com CF kapısı bilinçli dışlanır).   ==========================================================================*/
import { adayBasliklar, tmdbBilgi } from '../ortakCekirdek.js';import { alanYaniti } from '../alanlar.js';
const AD = 'Cerium';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const VARSAYILAN_SDP = 'https://shortdizipal.com';
const VARSAYILAN_DP_API = 'https://api.dramaplus.tv';
const VARSAYILAN_DP_SITE = 'https://dramaplus.tv';
const KATALOG_TTL_MS = 10 * 60 * 1000;
/** Canlı alan haritasını önce okur; yoksa varsayılan sabit kökü kullanır. */function kokAl(anahtar, varsayilan) {  try {    const canli = alanYaniti().domains[anahtar];    if (canli) return String(canli).replace(/\/+$/, '');  } catch (_) {}  return varsayilan;}
const kokSdp = () => kokAl('Cerium', VARSAYILAN_SDP);
const kokDpApi = () => kokAl('CeriumDpApi', VARSAYILAN_DP_API);
const kokDpSite = () => kokAl('CeriumDpSite', VARSAYILAN_DP_SITE);
const KIMLIK_GURULTU = new Set([  'hd', 'full', 'vip', 'izle', 'seyret', 'film', 'dizi', 'anime', 'turkce',  'dublaj', 'dublajli', 'dublaji', 'altyazili', 'altyazi', 'sezon', 'bolum',  'bolumu', 'bolumler', 'tum', 'fragman', 'filmi', 'dizisi', 'tr', 'dub', 'sub',  'kisa', 'kisadizi', 'mini', 'ozel', 'sesli', 'seslendirme',]);
let sdpKatalog = null;
let sdpKatalogAt = 0;
let sdpKatalogUcus = null;
let dpKatalog = null;
let dpKatalogAt = 0;
let dpKatalogUcus = null;
function baslikTemizle(raw) {  return String(raw || '')    .replace(/^\s*(?:\(|\[)?\s*(?:t[üu]rk[çc]e\s*)?(?:dublaj(?:l[ıi])?|altyaz[ıi](?:l[ıi])?|tr\s*dublaj|tr\s*altyaz[ıi])\s*(?:\)|\])?\s*[:\-–—|]*\s*/i, '')    .replace(/\s*(?:\(|\[)\s*(?:t[üu]rk[çc]e\s*)?(?:dublaj(?:l[ıi])?|altyaz[ıi](?:l[ıi])?|tr\s*dublaj|tr\s*altyaz[ıi]|full|hd|1080p)\s*(?:\)|\])\s*$/i, '')    .replace(/\s*(?:[İI]zle)?\s*[—–\-|]\s*(?:T[üu]rk[çc]e\s*)?(?:Dublaj(?:l[ıi])?|Altyaz[ıi](?:l[ıi])?)(?:\s*[·•|\-–—]\s*\d+\s*B[öo]l[üu]m)?[\s\S]*$/i, '')    .replace(/\s*[·•|\-–—]\s*\d+\s*B[öo]l[üu]m[\s\S]*$/i, '')    .replace(/\s+(?:t[üu]rk[çc]e\s+)?(?:dublaj(?:l[ıi])?|altyaz[ıi](?:l[ıi])?|full\s*hd|izle)\s*$/i, '')    .trim();}
function slugInsanlastir(slug) {  return String(slug || '')    .replace(/^(?:ddz_|dml_|sz_|dp_|sdp_|diz_)/i, '')    .replace(/^dublajli[-_]/i, '')    .replace(/-[a-z0-9]{4}$/i, '')    .replace(/[-_]+/g, ' ')    .trim();}
function kimlikAnahtari(deger) {  if (!deger) return '';  return String(deger)    .normalize('NFD')    .replace(/[\u0300-\u036f]/g, '')    .toLowerCase()    .replace(/[ğüşıöçĞÜŞİÖÇ]/g, (ch) => ({      ğ: 'g', ü: 'u', ş: 's', ı: 'i', ö: 'o', ç: 'c',      Ğ: 'g', Ü: 'u', Ş: 's', İ: 'i', Ö: 'o', Ç: 'c',    }[ch]))    .replace(/['’ʼ`]/g, '')    .replace(/[^a-z0-9]+/g, ' ')    .split(' ')    .filter((w) => w && w.length > 1 && !KIMLIK_GURULTU.has(w) && !/^(?:19|20)\d{2}$/.test(w))    .join(' ');}
function yilCikar(deger) {  const m = String(deger || '').match(/\b(?:19|20)\d{2}\b/);  return m ? parseInt(m[0], 10) : null;}
function kimlikEslesirMi(aday, hedefler, hedefYil = null) {  const adayK = kimlikAnahtari(aday);  if (!adayK) return false;
const liste = (Array.isArray(hedefler) ? hedefler : [hedefler]).filter(Boolean);
const adayYil = yilCikar(aday);
const bilinenYillar = [Number(hedefYil) || null, ...liste.map(yilCikar)].filter(Boolean);  if (adayYil && bilinenYillar.length && !bilinenYillar.some((y) => Math.abs(adayYil - y) <= 1)) {    return false;  }  return liste.some((t) => kimlikAnahtari(t) === adayK);}
function loopbackProxyMi(url) {  if (!url) return true;  return /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//i.test(url) || /\/api\/(?:hls_)?proxy/i.test(url);}
function vttSrtMi(metin, contentType = '') {  if (/text\/html/i.test(String(contentType || ''))) return false;
const bas = String(metin || '').replace(/^\uFEFF/, '').trimStart().slice(0, 4000);  if (!bas || /^\s*(?:<!doctype|<html|<\?xml|<script)/i.test(bas)) return false;  if (/^WEBVTT/i.test(bas)) return true;  return /\d{2}:\d{2}:\d{2}[.,]\d{3}\s*-->/.test(bas);}
function zamanAsimi(ms) {  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {    return AbortSignal.timeout(ms);  }
const c = new AbortController();  setTimeout(() => c.abort(), ms);  return c.signal;}
async function jsonGetir(url, { headers = {}, timeout = 17000 } = {}) {  try {    const r = await fetch(url, {      headers: { 'User-Agent': UA, Accept: 'application/json', ...headers },      redirect: 'follow',      signal: zamanAsimi(timeout),    });    if (!r.ok) return null;    return await r.json().catch(() => null);  } catch (_) {    return null;  }}
async function akisDogrula(url, format, headers) {  if (!url || !/^https?:\/\//i.test(url) || loopbackProxyMi(url)) return null;  try {    if (format === 'm3u8') {      const r = await fetch(url, {        headers: { 'User-Agent': UA, ...headers, Accept: '*/*' },        redirect: 'follow',        signal: zamanAsimi(12000),      });      if (!r.ok) return null;
const body = await r.text().catch(() => '');      return /#EXTM3U/.test(body.slice(0, 128)) ? 'm3u8' : null;    }
const r = await fetch(url, {      headers: { 'User-Agent': UA, ...headers, Range: 'bytes=0-1023', Accept: '*/*' },      redirect: 'follow',      signal: zamanAsimi(8000),    });    if (r.status !== 200 && r.status !== 206) return null;
const ct = (r.headers.get('content-type') || '').toLowerCase();    if (ct.includes('text/html') || ct.includes('application/json')) return null;    if (ct.includes('mpegurl') || ct.includes('m3u8')) {      const body = await r.text().catch(() => '');      return /#EXTM3U/.test(body.slice(0, 128)) ? 'm3u8' : null;    }    return (ct.includes('video/') || ct.includes('application/octet-stream') || ct.includes('binary') || !ct) ? 'mp4' : null;  } catch (_) {    return null;  }}
async function altyaziDogrula(adaylar) {  const canli = [];
const gorulen = new Set();  for (const t of adaylar || []) {    if (!t?.url || gorulen.has(t.url) || loopbackProxyMi(t.url)) continue;    gorulen.add(t.url);    try {      const r = await fetch(t.url, {        headers: { 'User-Agent': UA, ...(t.headers || {}), Accept: '*/*' },        redirect: 'follow',        signal: zamanAsimi(6000),      });      if (!r.ok) continue;
const ct = r.headers.get('content-type') || '';
const metin = await r.text().catch(() => '');      if (vttSrtMi(metin, ct)) canli.push(t);    } catch (_) {}  }  return canli;}
/* ── HAT A: ShortDiziPal (shortdizipal.com/api/*) ─────────────────────────── */async function sdpKatalogYukle() {  if (sdpKatalog && Date.now() - sdpKatalogAt < KATALOG_TTL_MS) return sdpKatalog;  if (sdpKatalogUcus) return sdpKatalogUcus;  sdpKatalogUcus = (async () => {    const rows = await jsonGetir(`${kokSdp()}/api/titles`, { timeout: 18000 });    if (Array.isArray(rows) && rows.length) {      sdpKatalog = rows;      sdpKatalogAt = Date.now();    }    sdpKatalogUcus = null;    return sdpKatalog || [];  })();  return sdpKatalogUcus;}
async function hatASdpGetir({ basliklar, dogrudanId = '', yil = null, sezon = 1, bolum = 1, dublajTercihi = false }) {  const adayIdler = [];  if (dogrudanId) {    adayIdler.push({ id: dogrudanId, dublaj: dublajTercihi });  } else {    const rows = await sdpKatalogYukle();    if (!rows.length) return [];
const eslesenler = [];    for (const r of rows) {      const adlar = [r?.name, ...(Array.isArray(r?.aliases) ? r.aliases : [])].filter(Boolean);
const yilDegeri = r?.year ? `${r.name} ${r.year}` : r?.name;      if (adlar.some((a) => kimlikEslesirMi(a, basliklar, yil)) || kimlikEslesirMi(yilDegeri, basliklar, yil)) {        eslesenler.push({          id: r.id,          dublaj: /dublaj/i.test(`${r?.name || ''} ${r?.genre || ''}`),        });      }    }    if (!eslesenler.length) return [];    eslesenler.sort((a, b) => (dublajTercihi ? (b.dublaj - a.dublaj) : (a.dublaj - b.dublaj)));    adayIdler.push(...eslesenler.slice(0, 2));  }
const sonuclar = [];  for (const aday of adayIdler) {    const detay = await jsonGetir(`${kokSdp()}/api/titles/${encodeURIComponent(aday.id)}`, { timeout: 9000 });    if (!detay || !Array.isArray(detay.episodes)) continue;
const ep = detay.episodes.find((e) => Number(e?.season || 1) === sezon && Number(e?.episode_number || e?.number) === bolum)      || detay.episodes.find((e) => Number(e?.episode_number || e?.number) === bolum);    if (!ep || !Array.isArray(ep.sources) || !ep.sources.length) continue;
const refUrl = `${kokSdp()}/izle/${detay.id}`;
const siraliKaynaklar = [...ep.sources].sort((a, b) => {      const aDub = a?.audio === 'tr' ? 1 : 0;
const bDub = b?.audio === 'tr' ? 1 : 0;      return dublajTercihi ? (bDub - aDub) : (aDub - bDub);    });    for (const src of siraliKaynaklar.slice(0, 3)) {      if (!src?.provider || !src?.external) continue;
const qs = new URLSearchParams({ provider: src.provider, external: src.external });
const pb = await jsonGetir(`${kokSdp()}/api/play/${encodeURIComponent(detay.id)}/${encodeURIComponent(ep.number)}?${qs}`, {        timeout: 9000,        headers: { Referer: refUrl },      });      if (!pb?.url) continue;
const streamUrl = pb.url.startsWith('http')        ? pb.url        : `${kokSdp()}${pb.url.startsWith('/') ? '' : '/'}${pb.url}`;
const format = (pb.format === 'hls' || /\.m3u8(\?|$)/i.test(streamUrl)) ? 'm3u8' : 'mp4';
const akisBasliklari = {        Referer: refUrl,        Origin: kokSdp(),        'User-Agent': UA,      };
const dogrulananFormat = await akisDogrula(streamUrl, format, akisBasliklari);      if (!dogrulananFormat) continue;
const hamSubs = [];      if (Array.isArray(pb.subtitles)) {        for (const sub of pb.subtitles) {          const su = typeof sub === 'string' ? sub : (sub?.url || sub?.src || '');          if (!su) continue;
const tam = su.startsWith('http') ? su : `${kokSdp()}${su.startsWith('/') ? '' : '/'}${su}`;          hamSubs.push({            url: tam,            src: tam,            label: sub?.label || 'Türkçe',            language: sub?.lang || sub?.language || 'tr',            headers: akisBasliklari,          });        }      }
const subtitles = hamSubs.length ? await altyaziDogrula(hamSubs) : [];
const dublaj = src.audio === 'tr' || /dublaj/i.test(`${detay.name || ''}`);      sonuclar.push({        url: streamUrl,        format: dogrulananFormat,        quality: '1080p',        dublaj,        subtitles,        headers: akisBasliklari,      });      break;    }  }  return sonuclar;}
/* ── HAT B: DramaPlus (api.dramaplus.tv/api/*) ────────────────────────────── */async function dpKatalogYukle() {  if (dpKatalog && Date.now() - dpKatalogAt < KATALOG_TTL_MS) return dpKatalog;  if (dpKatalogUcus) return dpKatalogUcus;  dpKatalogUcus = (async () => {    const rows = await jsonGetir(`${kokDpApi()}/api/catalog`, { timeout: 18000 });    if (Array.isArray(rows) && rows.length) {      dpKatalog = rows;      dpKatalogAt = Date.now();    }    dpKatalogUcus = null;    return dpKatalog || [];  })();  return dpKatalogUcus;}
async function hatBDpGetir({ basliklar, dogrudanId = '', yil = null, bolum = 1, dublajTercihi = false }) {  let secilenler = [];  if (dogrudanId) {    const d = await jsonGetir(`${kokDpApi()}/api/series?id=${encodeURIComponent(dogrudanId)}`, { timeout: 9000 });    if (d?.series) secilenler.push(d.series);  } else {    const rows = await dpKatalogYukle();    if (!rows.length) return [];
const eslesenler = rows.filter((r) => kimlikEslesirMi(r?.title, basliklar, yil));    if (!eslesenler.length) return [];    eslesenler.sort((a, b) => {      const aDub = /dublaj/i.test(`${a?.lang || ''} ${a?.badge || ''} ${a?.title || ''}`) ? 1 : 0;
const bDub = /dublaj/i.test(`${b?.lang || ''} ${b?.badge || ''} ${b?.title || ''}`) ? 1 : 0;      return dublajTercihi ? (bDub - aDub) : (aDub - bDub);    });    for (const r of eslesenler.slice(0, 2)) {      if (Array.isArray(r.episodes) && r.episodes.length) {        secilenler.push(r);      } else {        const d = await jsonGetir(`${kokDpApi()}/api/series?id=${encodeURIComponent(r.id)}`, { timeout: 9000 });        if (d?.series) secilenler.push(d.series);      }    }  }
const sonuclar = [];  for (const series of secilenler) {    if (!Array.isArray(series?.episodes)) continue;
const ep = series.episodes.find((e) => Number(e?.num) === bolum) || series.episodes[bolum - 1];
let rawUrl = String(ep?.url || '').replace(/^resolve:/i, '').trim();    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) continue;
let host = '';    try { host = new URL(rawUrl).hostname.toLowerCase(); } catch (_) { continue; }    // cdn.dramatr.com Cloudflare challenge döndürdüğü için aşılmaya çalışılmaz    if (host === 'cdn.dramatr.com') continue;
const akisBasliklari = {      Referer: `${kokDpSite()}/`,      Origin: kokDpSite(),      'User-Agent': UA,    };    if (host.endsWith('freedrama.ai')) {      try {        const pr = await fetch(rawUrl, { headers: akisBasliklari, signal: zamanAsimi(7000) });        if (!pr.ok) continue;
const html = await pr.text().catch(() => '');
const mUrl = html.match(/https?:\/\/[^"'\s\\<>]+(?:\.mp4|\.m3u8)[^"'\s\\<>]*/i)?.[0];        if (!mUrl) continue;        rawUrl = mUrl;      } catch (_) {        continue;      }    }
const format = (/\.m3u8(\?|$)|m3u8/i.test(rawUrl) && !/\.mp4(\?|$)/i.test(rawUrl)) ? 'm3u8' : 'mp4';
const dogrulananFormat = await akisDogrula(rawUrl, format, akisBasliklari);    if (!dogrulananFormat) continue;
const hamSubs = [];    if (ep?.sub && /^https?:\/\//i.test(ep.sub) && !/cdn\.dramatr\.com/i.test(ep.sub)) {      hamSubs.push({        url: ep.sub,        src: ep.sub,        label: 'Türkçe',        language: 'tr',        headers: akisBasliklari,      });    }
const subtitles = hamSubs.length ? await altyaziDogrula(hamSubs) : [];
const dublaj = /dublaj/i.test(`${series.lang || ''} ${series.badge || ''} ${series.title || ''}`);    sonuclar.push({      url: rawUrl,      format: dogrulananFormat,      quality: '1080p',      dublaj,      subtitles,      headers: akisBasliklari,    });  }  return sonuclar;}
/* ── Ana Çekirdek Giriş Noktası ────────────────────────────────────────────── */export async function getStreams(kimlik, tur = 'tv', sezon = 1, bolum = 1) {  if (tur === 'movie') return [];
const hamKimlik = String(kimlik || '').trim();  if (!hamKimlik) return [];
let dogrudanSdpId = '';
let dogrudanDpId = '';
let aramaBasliklari = [];
let hedefYil = null;
const dublajTercihi = /dublaj/i.test(hamKimlik);  if (/^sdp_/i.test(hamKimlik)) {    dogrudanSdpId = hamKimlik.slice(4);
const insan = slugInsanlastir(dogrudanSdpId);
const arinmis = baslikTemizle(insan);    aramaBasliklari = [...new Set([arinmis || insan].filter((s) => s.length >= 2))];  } else if (/^dp_/i.test(hamKimlik)) {    dogrudanDpId = hamKimlik.slice(3);
const insan = slugInsanlastir(dogrudanDpId);
const arinmis = baslikTemizle(insan);    aramaBasliklari = [...new Set([arinmis || insan].filter((s) => s.length >= 2))];  } else {    const bilgi = await tmdbBilgi(hamKimlik, 'tv');    if (bilgi) {      aramaBasliklari = [...new Set(adayBasliklar(bilgi).map((b) => baslikTemizle(b) || b).filter((s) => s.length >= 2))];      hedefYil = bilgi.yil || null;    } else {      const onTemiz = hamKimlik.replace(/^(?:ddz_|dml_|sz_|diz_)/i, '').trim();
const arinmis = baslikTemizle(onTemiz);
const insan = baslikTemizle(slugInsanlastir(onTemiz));      aramaBasliklari = [...new Set([arinmis || onTemiz, insan].filter((s) => s.length >= 2))];    }  }  if (!aramaBasliklari.length && !dogrudanSdpId && !dogrudanDpId) return [];
const sNo = Math.max(1, parseInt(sezon, 10) || 1);
const bNo = Math.max(1, parseInt(bolum, 10) || 1);
const [hatA, hatB] = await Promise.all([    hatASdpGetir({      basliklar: aramaBasliklari,      dogrudanId: dogrudanSdpId,      yil: hedefYil,      sezon: sNo,      bolum: bNo,      dublajTercihi,    }).catch(() => []),    hatBDpGetir({      basliklar: aramaBasliklari,      dogrudanId: dogrudanDpId,      yil: hedefYil,      bolum: bNo,      dublajTercihi,    }).catch(() => []),  ]);
const tumu = [...hatA, ...hatB];
const sonuc = [];
const gorulen = new Set();  for (const s of tumu) {    if (!s?.url || gorulen.has(s.url) || loopbackProxyMi(s.url)) continue;    gorulen.add(s.url);
const dublaj = s.dublaj === true;
const format = s.format === 'mp4' ? 'mp4' : 'm3u8';
const etiket = `${AD} Sunucu ${sonuc.length + 1} · ${dublaj ? 'Türkçe Dublaj' : 'Türkçe Altyazı'}`;    sonuc.push({      name: AD,      title: etiket,      displayName: etiket,      url: s.url,      quality: s.quality || '1080p',      format,      isHls: format === 'm3u8',      isDirectVideo: true,      oncedenDogrulandi: true,      diller: dublaj ? ['tr'] : ['altyazi'],      trSes: dublaj,      trAltyazi: !dublaj,      dilDurumu: dublaj ? 'dublaj' : 'altyazi',      ...(s.subtitles?.length ? { subtitles: s.subtitles } : {}),      headers: s.headers,    });  }  return sonuc;}
export { baslikTemizle, kimlikAnahtari, kimlikEslesirMi };
if (typeof globalThis !== 'undefined') globalThis.getStreams = getStreams;
export default getStreams;