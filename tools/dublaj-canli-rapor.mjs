#!/usr/bin/env node
/* ==========================================================================
   CinePulse — 23 Element Çekirdeği Canlı Türkçe Dublaj + Segment Doğrulama
   --------------------------------------------------------------------------
   Kullanım:
     node tools/dublaj-canli-rapor.mjs
     node tools/dublaj-canli-rapor.mjs --paralel 4 --ms 45000
     node tools/dublaj-canli-rapor.mjs --isci Zinc 46786 tv 1 1
   ========================================================================== */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
require('node:dns').setDefaultResultOrder('ipv4first');

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROTALAR = JSON.parse(readFileSync(path.join(KOK, 'android/app/src/main/assets/native-routes.json'), 'utf8'));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const ISARET = '__DUBLAJ_RAPOR__';

const TEST_ICERIKLERI = [
  { ad: 'Bates Motel', kisa: 'Bates', kimlik: '46786', imdb: 'tt2188671', tur: 'tv', sezon: 1, bolum: 1 },
  { ad: 'Endeavour', kisa: 'Endeavour', kimlik: '44264', imdb: 'tt2701582', tur: 'tv', sezon: 1, bolum: 1 },
  { ad: 'Breaking Bad', kisa: 'BreakingBad', kimlik: '1396', imdb: 'tt0903747', tur: 'tv', sezon: 1, bolum: 1 },
  { ad: 'Bahar', kisa: 'Bahar', kimlik: '245914', imdb: '', tur: 'tv', sezon: 1, bolum: 1 },
  { ad: 'Fight Club', kisa: 'FightClub', kimlik: '550', imdb: 'tt0137523', tur: 'movie', sezon: 1, bolum: 1 },
  { ad: 'Inception', kisa: 'Inception', kimlik: '27205', imdb: 'tt1375666', tur: 'movie', sezon: 1, bolum: 1 },
];

function arg(ad, varsayilan = null) {
  const i = process.argv.indexOf(ad);
  return i > -1 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : varsayilan;
}

function xSpUret(spSeed) {
  const n = Math.floor(Date.now() / 1000);
  const r = Math.floor(2176782336 * Math.random()).toString(36);
  const str = `${spSeed}|${n}|${r}`;
  let t = 2166136261;
  for (let i = 0; i < str.length; i++) {
    t ^= str.charCodeAt(i);
    t = Math.imul(t, 16777619) >>> 0;
  }
  return `${n}.${r}.${t.toString(16)}`;
}

function akisBasliklariniHazirla(hamBasliklar, hedefUrl) {
  const out = { 'User-Agent': UA };
  let spSeed = '';
  for (const [k, v] of Object.entries(hamBasliklar || {})) {
    if (!k || v == null) continue;
    const lower = k.toLowerCase();
    if (lower === 'x-cp-sp-seed') {
      spSeed = String(v).trim();
      continue;
    }
    if (lower === 'host' || lower === 'content-length' || lower === 'connection') continue;
    out[k] = String(v);
  }
  let pathname = '';
  try { pathname = new URL(hedefUrl).pathname; } catch (_) {}
  if (spSeed && (pathname.includes('/manifests/') || pathname.includes('manifest.php'))) {
    out['X-Sp'] = xSpUret(spSeed);
  }
  return out;
}

async function guvenliFetch(url, secenekler = {}, ms = 10000) {
  for (let i = 0; i < 2; i++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), ms);
    try {
      return await fetch(url, { ...secenekler, signal: ac.signal, redirect: 'follow' });
    } catch (e) {
      if (i === 1) throw e;
      await new Promise((r) => setTimeout(r, 200));
    } finally {
      clearTimeout(timer);
    }
  }
}

function ilkSatirUrl(m3u8Metin, temelUrl) {
  const satirlar = String(m3u8Metin || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  for (const s of satirlar) {
    if (s.startsWith('#EXT-X-MAP:')) {
      const m = s.match(/URI="([^"]+)"/i);
      if (m) {
        try { return new URL(m[1], temelUrl).toString(); } catch (_) {}
      }
    }
    if (!s.startsWith('#')) {
      try { return new URL(s, temelUrl).toString(); } catch (_) {}
    }
  }
  return '';
}

function trAudioAnaliz(m3u8Metin, temelUrl) {
  const satirlar = String(m3u8Metin || '').split(/\r?\n/);
  const sesler = [];
  for (const satir of satirlar) {
    if (!/^#EXT-X-MEDIA:/i.test(satir) || !/TYPE=AUDIO/i.test(satir)) continue;
    const lang = (satir.match(/LANGUAGE="([^"]*)"/i)?.[1] || '').trim();
    const name = (satir.match(/NAME="([^"]*)"/i)?.[1] || '').trim();
    const uri = (satir.match(/URI="([^"]*)"/i)?.[1] || '').trim();
    const def = /DEFAULT=YES/i.test(satir);
    let absUri = '';
    if (uri) {
      try { absUri = new URL(uri, temelUrl).toString(); } catch (_) {}
    }
    const trMi = /^(tr|tur|turk|trk)$/i.test(lang)
      || /\b(turk|türk|turkish|dublaj|tr)\b/i.test(name);
    sesler.push({ lang, name, uri: absUri, def, trMi });
  }
  return sesler;
}

async function akisiDogrula(akis) {
  const url = String(akis?.url || '').trim();
  if (!url || !/^https?:\/\//i.test(url)) {
    return { ok: false, neden: 'gecersiz-url' };
  }

  const baslikStr = `${akis?.title || ''} ${akis?.name || ''}`;
  const metaDublaj = akis?.dilDurumu === 'dublaj'
    || akis?.trSes === true
    || (/\bdublaj\b/i.test(baslikStr) && !/\baltyaz[ıi]\b/i.test(baslikStr))
    || /\b(?:çift|cift)\s*ses\b/i.test(baslikStr);

  const isMp4Hint = akis?.format === 'mp4' || /\.mp4(\?|#|$)/i.test(url);
  const reqHeaders = akisBasliklariniHazirla(akis?.headers, url);

  try {
    if (isMp4Hint) {
      const r = await guvenliFetch(url, {
        method: 'GET',
        headers: { ...reqHeaders, Range: 'bytes=0-65535' },
      }, 10000);
      if (r.status !== 200 && r.status !== 206) {
        return { ok: false, status: r.status, neden: `mp4-http-${r.status}` };
      }
      const ct = (r.headers.get('content-type') || '').toLowerCase();
      const buf = new Uint8Array(await r.arrayBuffer().catch(() => new ArrayBuffer(0)));
      const headTxt = Buffer.from(buf.slice(0, 64)).toString('utf8');
      if (headTxt.includes('#EXTM3U')) {
        // Bazen .mp4 uzantılı değil ama m3u8 dönüyor; devam et
      } else if (buf.length < 16 || (!ct.includes('video') && !ct.includes('octet-stream') && !headTxt.includes('ftyp'))) {
        return { ok: false, status: r.status, neden: `mp4-gecersiz-icerik(${ct})` };
      } else {
        return {
          ok: true,
          status: r.status,
          tip: 'mp4',
          segmentStatus: r.status,
          trKanit: metaDublaj ? 'tek-ses-dublaj' : 'bilinmiyor',
          trDetay: metaDublaj ? `meta:${akis?.dilDurumu || ''}/trSes=${akis?.trSes}` : 'mp4-tek-ses',
        };
      }
    }

    const r = await guvenliFetch(url, { method: 'GET', headers: reqHeaders }, 10000);
    if (!r.ok) {
      return { ok: false, status: r.status, neden: `m3u8-http-${r.status}` };
    }
    const text = await r.text();
    if (!text.includes('#EXTM3U')) {
      return { ok: false, status: r.status, neden: 'extm3u-yok' };
    }

    const masterMi = /#EXT-X-STREAM-INF:/i.test(text) || /#EXT-X-MEDIA:/i.test(text);
    const audioTracks = trAudioAnaliz(text, url);
    const trTracks = audioTracks.filter((a) => a.trMi);

    let altPlaylistUrl = '';
    let altPlaylistStatus = null;
    let segmentUrl = '';
    let segmentStatus = null;

    if (masterMi) {
      // Önce TR audio track URI varsa onu veya ilk video alt playlist'i kontrol et
      const trAudioUri = trTracks.find((t) => t.uri)?.uri || '';
      const videoAltUrl = ilkSatirUrl(text, url);
      altPlaylistUrl = videoAltUrl || trAudioUri;

      if (!altPlaylistUrl) {
        return { ok: false, status: r.status, neden: 'master-alt-url-yok' };
      }

      const altHeaders = akisBasliklariniHazirla(akis?.headers, altPlaylistUrl);
      const ar = await guvenliFetch(altPlaylistUrl, { method: 'GET', headers: altHeaders }, 10000);
      altPlaylistStatus = ar.status;
      if (!ar.ok) {
        return { ok: false, status: r.status, altPlaylistStatus, neden: `alt-playlist-http-${ar.status}` };
      }
      const altText = await ar.text();
      if (!altText.includes('#EXTM3U')) {
        return { ok: false, status: r.status, altPlaylistStatus, neden: 'alt-extm3u-yok' };
      }
      segmentUrl = ilkSatirUrl(altText, altPlaylistUrl);

      // Eğer ayrı bir TR audio track URI varsa onu da doğrula
      if (trAudioUri && trAudioUri !== altPlaylistUrl) {
        try {
          const audR = await guvenliFetch(trAudioUri, {
            method: 'GET',
            headers: akisBasliklariniHazirla(akis?.headers, trAudioUri),
          }, 8000);
          if (audR.ok) {
            const audTxt = await audR.text();
            const audSeg = ilkSatirUrl(audTxt, trAudioUri);
            if (audSeg && !segmentUrl) segmentUrl = audSeg;
          }
        } catch (_) {}
      }
    } else {
      segmentUrl = ilkSatirUrl(text, url);
    }

    if (!segmentUrl) {
      return { ok: false, status: r.status, altPlaylistStatus, neden: 'segment-url-yok' };
    }

    const segHeaders = akisBasliklariniHazirla(akis?.headers, segmentUrl);
    const sr = await guvenliFetch(segmentUrl, {
      method: 'GET',
      headers: { ...segHeaders, Range: 'bytes=0-65535' },
    }, 10000);
    segmentStatus = sr.status;
    try { await sr.body?.cancel(); } catch (_) {}
    if (segmentStatus !== 200 && segmentStatus !== 206) {
      return { ok: false, status: r.status, altPlaylistStatus, segmentStatus, neden: `segment-http-${segmentStatus}` };
    }

    let trKanit = 'yok';
    let trDetay = '';
    if (trTracks.length > 0) {
      trKanit = 'hls-multi-audio-tr';
      trDetay = trTracks.map((t) => `${t.name || '?'}(${t.lang || '?'})`).join(', ');
    } else if (audioTracks.length > 0 && metaDublaj) {
      // Master'da audio track var ama TR etiketli değil; yine de meta dublaj diyor → şüpheli/yabancı
      trKanit = 'supheli-audio-etiketsiz';
      trDetay = audioTracks.map((t) => `${t.name || '?'}(${t.lang || '?'})`).join(', ');
    } else if (metaDublaj) {
      trKanit = 'tek-ses-dublaj';
      trDetay = `dilDurumu=${akis?.dilDurumu || ''},trSes=${akis?.trSes}`;
    } else if (akis?.dilDurumu === 'altyazi' || /\baltyaz[ıi]\b/i.test(baslikStr)) {
      trKanit = 'altyazi-only';
      trDetay = `dilDurumu=${akis?.dilDurumu || 'altyazi'}`;
    } else {
      trKanit = 'bilinmiyor';
      trDetay = `audioTracks=${audioTracks.length}`;
    }

    return {
      ok: true,
      status: r.status,
      tip: masterMi ? 'hls-master' : 'hls-media',
      altPlaylistStatus,
      segmentStatus,
      trKanit,
      trDetay,
      audioTracks: audioTracks.map((a) => `${a.name || '?'}:${a.lang || '?'}`).slice(0, 6),
    };
  } catch (err) {
    const code = err?.cause?.code || err?.code || '';
    const msg = err?.name === 'AbortError' ? 'timeout' : (code || String(err?.message || err).slice(0, 60));
    return { ok: false, neden: `hata:${msg}` };
  }
}

/* ── İşçi Modu (--isci) ───────────────────────────────────────────────────── */
async function isciCalistir(elementAdi, dosyaAdi, kimlik, tur, sezon, bolum) {
  const loglar = [];
  const gercekFetch = globalThis.fetch;

  globalThis.fetch = async (girdi, secenekler = {}) => {
    let hedef = String((girdi && girdi.url) || girdi);
    const basliklar = { 'User-Agent': UA, ...(secenekler.headers || {}) };
    const es = hedef.match(/^\/api\/([a-zA-Z0-9_-]+)(\/[^?]*)?(\?.*)?$/);
    if (es && es[1] !== 'proxy' && ROTALAR[es[1]]) {
      const konf = ROTALAR[es[1]];
      const adaylar = [konf.base, ...(Array.isArray(konf.mirrors) ? konf.mirrors : [])]
        .filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u));
      hedef = (adaylar[0] || konf.base) + (es[2] || '') + (es[3] || '');
      if (konf.referer) basliklar.Referer = konf.referer;
      Object.assign(basliklar, konf.headers || {});
    }
    try {
      const yanit = await gercekFetch(hedef, { ...secenekler, headers: basliklar, redirect: 'follow' });
      if (!hedef.includes('themoviedb.org')) {
        loglar.push({ url: hedef.slice(0, 100), status: yanit.status, finalUrl: yanit.url?.slice(0, 100) });
      }
      return yanit;
    } catch (e) {
      if (!hedef.includes('themoviedb.org')) {
        loglar.push({ url: hedef.slice(0, 100), err: e?.name === 'AbortError' ? 'timeout' : String(e?.cause?.code || e?.message || e).slice(0, 50) });
      }
      throw e;
    }
  };

  const dosyaYolu = path.join(KOK, 'src/providers/cekirdekler', dosyaAdi);
  if (!existsSync(dosyaYolu)) {
    console.log(ISARET + JSON.stringify({ element: elementAdi, ok: false, neden: 'dosya-yok' }));
    return;
  }

  const t0 = Date.now();
  try {
    const mod = await import(pathToFileURL(dosyaYolu).href);
    const fn = mod.getStreams
      || (typeof mod.default === 'function' ? mod.default : mod.default?.getStreams)
      || (typeof globalThis.getStreams === 'function' ? globalThis.getStreams : null);

    if (typeof fn !== 'function') {
      console.log(ISARET + JSON.stringify({ element: elementAdi, ok: false, neden: 'getStreams-yok' }));
      return;
    }

    const hamSonuc = await fn(kimlik, tur, Number(sezon), Number(bolum));
    const liste = Array.isArray(hamSonuc) ? hamSonuc : [];

    // İstek izlemeyi kapat, doğrulama fetch'leri logları kirletmesin
    globalThis.fetch = gercekFetch;

    const dogrulanmis = [];
    for (const akis of liste.slice(0, 12)) {
      const d = await akisiDogrula(akis);
      dogrulanmis.push({
        title: akis?.title || akis?.name || '',
        dilDurumu: akis?.dilDurumu || '',
        trSes: akis?.trSes ?? null,
        trAltyazi: akis?.trAltyazi ?? null,
        url: String(akis?.url || '').slice(0, 140),
        ...d,
      });
    }

    const trCalisan = dogrulanmis.filter(
      (x) => x.ok && (x.trKanit === 'hls-multi-audio-tr' || x.trKanit === 'tek-ses-dublaj')
    );
    const herhangiCalisan = dogrulanmis.filter((x) => x.ok);

    // Somut hata teşhisi
    let tani = '';
    if (trCalisan.length > 0) {
      tani = `OK(${trCalisan.length} TR dublaj)`;
    } else if (herhangiCalisan.length > 0) {
      tani = `calisan-var-tr-yok(${herhangiCalisan.map((x) => x.trKanit).join(',')})`;
    } else if (liste.length > 0) {
      tani = `akis-dogrulama-basarisiz(${dogrulanmis.map((x) => x.neden).slice(0, 3).join(',')})`;
    } else {
      const hatalar = loglar.filter((l) => l.err || (l.status && l.status >= 400));
      if (hatalar.length > 0) {
        const son = hatalar[hatalar.length - 1];
        tani = son.err ? `ag-hatasi:${son.err}(${son.url})` : `http-${son.status}(${son.url})`;
      } else if (loglar.length === 0) {
        tani = 'istek-atmadi';
      } else {
        tani = `0-sonuc(${loglar.length}-istek-200-arama-veya-regex-bos)`;
      }
    }

    console.log(ISARET + JSON.stringify({
      element: elementAdi,
      sureMs: Date.now() - t0,
      hamAdet: liste.length,
      herhangiCalisan: herhangiCalisan.length,
      trCalisan: trCalisan.length,
      tani,
      akislar: dogrulanmis,
    }));
  } catch (err) {
    console.log(ISARET + JSON.stringify({
      element: elementAdi,
      sureMs: Date.now() - t0,
      hamAdet: 0,
      herhangiCalisan: 0,
      trCalisan: 0,
      tani: `istisna:${String(err?.message || err).slice(0, 100)}`,
      akislar: [],
    }));
  }
}

/* ── Ana Süreç ────────────────────────────────────────────────────────────── */
function cocukCalistir(element, dosya, icerik, timeoutMs) {
  return new Promise((resolve) => {
    const args = [
      fileURLToPath(import.meta.url),
      '--isci', element, dosya, icerik.kimlik, icerik.tur, String(icerik.sezon), String(icerik.bolum),
    ];
    const child = spawn(process.execPath, args, { cwd: KOK, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let bitti = false;

    const timer = setTimeout(() => {
      if (bitti) return;
      bitti = true;
      try { child.kill('SIGKILL'); } catch (_) {}
      resolve({ element, icerik: icerik.kisa, hamAdet: 0, herhangiCalisan: 0, trCalisan: 0, tani: `timeout-${timeoutMs}ms`, akislar: [] });
    }, timeoutMs);

    child.stdout.on('data', (d) => { stdout += d.toString(); });
    child.stderr.on('data', (d) => { stderr += d.toString(); });
    child.on('close', () => {
      if (bitti) return;
      bitti = true;
      clearTimeout(timer);
      const satir = stdout.split(/\r?\n/).find((s) => s.startsWith(ISARET));
      if (satir) {
        try {
          const j = JSON.parse(satir.slice(ISARET.length));
          resolve({ ...j, icerik: icerik.kisa });
          return;
        } catch (_) {}
      }
      resolve({
        element,
        icerik: icerik.kisa,
        hamAdet: 0,
        herhangiCalisan: 0,
        trCalisan: 0,
        tani: `cikti-yok:${stderr.slice(0, 120)}`,
        akislar: [],
      });
    });
  });
}

async function havuzCalistir(gorevler, paralel) {
  const sonuclar = new Array(gorevler.length);
  let idx = 0;
  async function isci() {
    while (idx < gorevler.length) {
      const i = idx++;
      sonuclar[i] = await gorevler[i]();
    }
  }
  await Promise.all(Array.from({ length: Math.min(paralel, gorevler.length) }, isci));
  return sonuclar;
}

if (process.argv.includes('--isci')) {
  const i = process.argv.indexOf('--isci');
  const [element, dosya, kimlik, tur, sezon, bolum] = process.argv.slice(i + 1);
  await isciCalistir(element, dosya, kimlik, tur, sezon, bolum);
  process.exit(0);
}

// Ana koordinasyon
const { KAYIT, turDestekler } = await import(pathToFileURL(path.join(KOK, 'src/providers/kayit.js')).href);
const paralel = Number(arg('--paralel', '5')) || 5;
const timeoutMs = Number(arg('--ms', '45000')) || 45000;
const filtre = arg('--cekirdekler', '');
const secili = filtre ? new Set(filtre.split(',').map((s) => s.trim().toLowerCase())) : null;

const cekirdekler = [...KAYIT.entries()].filter(([ad]) => !secili || secili.has(ad.toLowerCase()));
const gorevler = [];
for (const [ad, kayit] of cekirdekler) {
  for (const icerik of TEST_ICERIKLERI) {
    if (!turDestekler(kayit, icerik.tur)) continue;
    gorevler.push(() => cocukCalistir(ad, kayit.dosya, icerik, timeoutMs));
  }
}

console.error(`[dublaj-canli-rapor] ${cekirdekler.length} çekirdek, ${gorevler.length} görev başlatılıyor (paralel=${paralel}, timeout=${timeoutMs}ms)...`);
const t0 = Date.now();
const hamSonuclar = await havuzCalistir(gorevler, paralel);
const sureSn = ((Date.now() - t0) / 1000).toFixed(1);

// Özet matris oluştur
const matris = new Map();
for (const [ad, kayit] of cekirdekler) {
  matris.set(ad, { element: ad, turler: kayit.turler, sonuclar: {} });
}
for (const s of hamSonuclar) {
  matris.get(s.element).sonuclar[s.icerik] = s;
}

const rapor = {
  tarih: new Date().toISOString(),
  sureSn: Number(sureSn),
  icerikler: TEST_ICERIKLERI,
  ozet: {},
  cekirdekler: [...matris.values()],
};

const batesTr = [];
const endeavourTr = [];
const breakingBadTr = [];
const baharTr = [];
const filmTr = [];
const benzersizTr = new Set();

for (const c of rapor.cekirdekler) {
  const b = c.sonuclar.Bates;
  const e = c.sonuclar.Endeavour;
  const bb = c.sonuclar.BreakingBad;
  const bh = c.sonuclar.Bahar;
  const f1 = c.sonuclar.FightClub;
  const f2 = c.sonuclar.Inception;
  if (b?.trCalisan > 0) { batesTr.push(c.element); benzersizTr.add(c.element); }
  if (e?.trCalisan > 0) { endeavourTr.push(c.element); benzersizTr.add(c.element); }
  if (bb?.trCalisan > 0) { breakingBadTr.push(c.element); benzersizTr.add(c.element); }
  if (bh?.trCalisan > 0) { baharTr.push(c.element); benzersizTr.add(c.element); }
  if ((f1?.trCalisan > 0) || (f2?.trCalisan > 0)) { filmTr.push(c.element); benzersizTr.add(c.element); }
}

rapor.ozet = {
  batesTrSayi: batesTr.length,
  batesTr,
  endeavourTrSayi: endeavourTr.length,
  endeavourTr,
  breakingBadTrSayi: breakingBadTr.length,
  breakingBadTr,
  baharTrSayi: baharTr.length,
  baharTr,
  filmTrSayi: filmTr.length,
  filmTr,
  benzersizTrSayi: benzersizTr.size,
  benzersizTr: [...benzersizTr],
};

const ciktiYolu = arg('--cikti', '');
if (ciktiYolu) {
  writeFileSync(path.resolve(KOK, ciktiYolu), JSON.stringify(rapor, null, 2), 'utf8');
}

console.log(`\n=== CANLI TR DUBLAJ RAPORU (${sureSn}s) ===`);
console.log(`Bates Motel TR Dublaj (${batesTr.length}): ${batesTr.join(', ') || 'YOK'}`);
console.log(`Endeavour TR Dublaj   (${endeavourTr.length}): ${endeavourTr.join(', ') || 'YOK'}`);
console.log(`Breaking Bad TR Dublaj(${breakingBadTr.length}): ${breakingBadTr.join(', ') || 'YOK'}`);
console.log(`Bahar TR Dublaj       (${baharTr.length}): ${baharTr.join(', ') || 'YOK'}`);
console.log(`Filmler TR Dublaj     (${filmTr.length}): ${filmTr.join(', ') || 'YOK'}`);
console.log(`BENZERSİZ TOPLAM      (${benzersizTr.size}): ${[...benzersizTr].join(', ') || 'YOK'}\n`);

for (const c of rapor.cekirdekler) {
  const parcalar = TEST_ICERIKLERI.map((ic) => {
    const s = c.sonuclar[ic.kisa];
    if (!s) return `${ic.kisa}: N/A`;
    return `${ic.kisa}: TR=${s.trCalisan}/${s.herhangiCalisan}/${s.hamAdet} [${s.tani}]`;
  });
  console.log(`- ${c.element.padEnd(11)} | ${parcalar.join(' | ')}`);
}
