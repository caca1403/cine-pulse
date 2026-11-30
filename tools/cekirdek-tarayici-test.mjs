#!/usr/bin/env node
/* Çekirdek doğrulama tezgâhı — TARAYICI TAŞIMASI (browser sınıfı)
   --------------------------------------------------------------------------
   cekirdek-test.mjs'in sürümlü hali: /api/<rota> çevirisi aynen yapılır, ancak
   son ham fetch bu makinedeki GERÇEK Chrome'un bir sayfası içinde çalışır
   (CDP Runtime.evaluate). Yani CF challenge gerçek tarayıcı motoruyla geçilir,
   cf_clearance çerezleri sayfada birikir — EXE'deki ghost BrowserWindow'ün
   Node karşılığı. Kullanıcıya sayfa ASLA gösterilmez (gizli profil penceresi).

   Kullanım: node tools/cekirdek-tarayici-test.mjs <cekirdek> <kimlik> <tur> [sez] [bol]
   Örn:      node tools/cekirdek-tarayici-test.mjs darkseid.js 550 movie        */
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROTALAR = JSON.parse(readFileSync(path.join(KOK, 'android/app/src/main/assets/native-routes.json'), 'utf8'));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const CHROME = process.env.CP_CHROME
  || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const PORT = 9347;
const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
let dumpSayac = 0;

/* ── CDP kurulumu ─────────────────────────────────────────────────────── */
const profil = mkdtempSync(path.join(tmpdir(), 'cp-bench-'));
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=${profil}`,
  '--no-first-run', '--no-default-browser-check', '--disable-session-crashed-bubble',
  '--window-position=4000,4000', // masaüstü dışında (gizli ama gerçek pencere)
  'about:blank',
], { stdio: 'ignore' });

async function wsUrlBul() {
  for (let i = 0; i < 60; i += 1) {
    try {
      // Sayfa hedefi gerekir (browser hedefinde Page.enable yok).
      const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
      if (r.ok) {
        const liste = await r.json();
        const hedef = liste.find((t) => t.type === 'page');
        if (hedef?.webSocketDebuggerUrl) return hedef.webSocketDebuggerUrl;
      }
    } catch { /* henüz hazır değil */ }
    await bekle(500);
  }
  throw new Error('CDP açılmadı');
}

function cdpBaglan(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const bekleyen = new Map();
    ws.onopen = () => resolve({
      send(method, params = {}) {
        id += 1;
        ws.send(JSON.stringify({ id, method, params }));
        return new Promise((res, rej) => { bekleyen.set(id, { res, rej }); });
      },
      kapat: () => ws.close(),
    });
    ws.onerror = reject;
    ws.onmessage = (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && bekleyen.has(m.id)) {
        const { res, rej } = bekleyen.get(m.id);
        bekleyen.delete(m.id);
        m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result);
      }
    };
  });
}

const wsUrl = await wsUrlBul();
const sayfa = await cdpBaglan(wsUrl);
await sayfa.send('Page.enable');
await sayfa.send('Runtime.enable');

/* ── Host hazırlandırma: o köke bir kez gir, challenge geçsin ─────────── */
const hazir = new Map();
let aktifKok = '';
async function hostHazirla(kok) {
  /* Sayfa-içi fetch yalnız aynı origin'de çalışır (CORS): sayfa her istekte
     hedefin kökünde durmalı. Challenge çerezleri zaten profilde — ikinci
     geçişte başlık anında açılır. */
  if (aktifKok === kok && hazir.get(kok)) return;
  await sayfa.send('Page.navigate', { url: kok });
  aktifKok = kok;
  const oncedenGecmis = Boolean(hazir.get(kok));
  const tur = oncedenGecmis ? 6 : 30; // çerezli geçiş çok daha hızlı
  let baslik = '';
  for (let i = 0; i < tur; i += 1) {
    await bekle(1000);
    try {
      const s = await sayfa.send('Runtime.evaluate', {
        expression: oncedenGecmis
          ? '(document.readyState === "complete" ? 1 : 0) + "|" + (document.title || "")'
          : 'document.title || ""',
      });
      const v = s?.result?.value || '';
      baslik = oncedenGecmis ? String(v).split('|').slice(1).join('|') : v;
      if (oncedenGecmis && String(v).startsWith('1')) break;
    } catch { continue; }
    if (baslik && !/Bir dakika|Just a moment|Attention Required|Güvenlik doğrulaması|Checking your browser/i.test(baslik)) break;
  }
  hazir.set(kok, baslik);
}

/* Sayfa içinde fetch: aynı origin, gerçek çerezler, özel başlıklar. */
const gercekFetch = globalThis.fetch;

async function sayfaIciFetch(adres, basliklar) {
  const url = new URL(adres, 'http://x').href;
  const kok = `${new URL(url).protocol}//${new URL(url).host}`;
  await hostHazirla(kok);
  const ifade = `(async () => {
    try {
      const r = await fetch(${JSON.stringify(url)}, {
        headers: ${JSON.stringify(basliklar)},
        redirect: 'follow',
        credentials: 'include',
      });
      const text = await r.text();
      return JSON.stringify({ status: r.status, ok: r.ok, text, url: r.url });
    } catch (e) { return JSON.stringify({ status: 0, ok: false, text: '', hata: String(e) }); }
  })()`;
  const s = await sayfa.send('Runtime.evaluate', { expression: ifade, awaitPromise: true, returnByValue: true });
  const ham = s?.result?.value;
  const j = typeof ham === 'string' ? JSON.parse(ham) : (ham || { status: 0, ok: false, text: '' });
  const govde = j.text || '';
  if (process.env.CP_VERBOSE) {
    console.error(`[tarayici] ${j.status} len=${govde.length} ${url} :: ${govde.slice(0, 90).replace(/\s+/g, ' ')}`);
  }
  if (process.env.CP_DUMP && govde.length > 500) {
    try {
      mkdirSync(process.env.CP_DUMP, { recursive: true });
      dumpSayac += 1;
      const ad = `${String(dumpSayac).padStart(3, '0')}-${new URL(url).host}${new URL(url).pathname.replace(/[^\w.-]+/g, '_')}.txt`;
      writeFileSync(path.join(process.env.CP_DUMP, ad), govde);
    } catch (e) { console.error('dump hatası:', e.message); }
  }
  const yanit = new Response(govde, { status: j.status || 599 });
  return { yanit, govde, finalUrl: j.url || url };
}

/* ── rota çevirisi (cekirdek-test ile aynı üretim sırası) ─────────────── */
const tarayiciFetch = async (adres, secenekler = {}) => {
  let hedef = String(adres);
  const basliklar = { 'User-Agent': UA, ...(secenekler.headers || {}) };
  const es = hedef.match(/^\/api\/([a-zA-Z0-9_-]+)(\/[^?]*)?(\?.*)?$/);
  if (es && es[1] !== 'proxy' && ROTALAR[es[1]]) {
    const konf = ROTALAR[es[1]];
    const adaylar = [konf.base, ...(Array.isArray(konf.mirrors) ? konf.mirrors : [])]
      .filter(u => typeof u === 'string' && /^https?:\/\//i.test(u));
    hedef = (adaylar[0] || konf.base) + (es[2] || '') + (es[3] || '');
    if (konf.referer) basliklar.Referer = konf.referer;
    Object.assign(basliklar, konf.headers || {});
  }
  const { yanit, govde } = await sayfaIciFetch(hedef, basliklar);
  /* Sayfa-içi fetch CORS/ağ hatasında 0 döner (ör. TMDB gibi çapraz-origin
     uçlar) — o zaman doğrudan Node fetch'e düş (challenge gerekmez). */
  if ((yanit.status === 0 || yanit.status >= 599) && !govde) {
    return gercekFetch(hedef, { ...secenekler, headers: basliklar, redirect: 'follow' });
  }
  return yanit;
};
globalThis.fetch = tarayiciFetch;

/* ── çekirdeği çalıştır ───────────────────────────────────────────────── */
const [dosya, kimlik, tur = 'movie', sezon = '1', bolum = '1'] = process.argv.slice(2);
if (!dosya || !kimlik) { console.error('kullanım: cekirdek-tarayici-test.mjs <dosya> <kimlik> <tur> [sez] [bol]'); process.exit(2); }

let cikis = 1;
try {
  const { existsSync } = await import('node:fs');
  const taban = ['cekirdekler', 'arsiv'].map((k) => path.join(KOK, 'src/providers', k, dosya))
    .find((p) => existsSync(p)) || path.join(KOK, 'src/providers/arsiv', dosya);
  const mod = await import(pathToFileURL(taban).href);
  const fn =
    mod.getStreams ||
    (typeof mod.default === 'function' ? mod.default : mod.default?.getStreams) ||
    (typeof globalThis.getStreams === 'function' ? globalThis.getStreams : null);
  if (typeof fn !== 'function') { console.error('getStreams yok'); process.exit(2); }

  const t0 = Date.now();
  const sonuc = await fn(kimlik, tur, Number(sezon), Number(bolum));
  const liste = Array.isArray(sonuc) ? sonuc : [];

  /* CP_PROBE=1 → oynatma kanıtı: akışı gerçek başlıklarıyla indir, ilk
     varyantın ilk segmentini çek. Kanıtsız "çalışıyor" yok (AGENTS kuralı 1). */
  const kanit = [];
  if (process.env.CP_PROBE && liste.length) {
    for (const a of liste.slice(0, 3)) {
      const k = { ad: a.title || a.name || '', ust: 0, ses: [], varyant: 0, segment: 0, segmentB: 0 };
      try {
        const m = await sayfaIciFetch(a.url, a.headers);
        k.ust = m.yanit.status;
        k.m3u8 = /#EXTM3U/.test(m.govde || '');
        k.ses = [...String(m.govde).matchAll(/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO[^\n]*/gi)]
          .map((x) => (x[0].match(/NAME="([^"]+)"/) || [])[1]).filter(Boolean);
        const varyant = (String(m.govde).split('\n').find((l) => l && !l.startsWith('#')) || '').trim();
        if (varyant) {
          const vu = new URL(varyant, a.url).href;
          const v = await sayfaIciFetch(vu, a.headers);
          k.varyant = v.yanit.status;
          const parca = (String(v.govde).split('\n').find((l) => l && !l.startsWith('#')) || '').trim();
          if (parca) {
            const p = await sayfaIciFetch(new URL(parca, vu).href, a.headers);
            k.segment = p.yanit.status;
            k.segmentB = (p.govde || '').length;
          }
        }
      } catch (h) { k.hata = String(h?.message || h).slice(0, 80); }
      kanit.push(k);
    }
  }

  console.log(JSON.stringify({
    tezgah: 'tarayici', cekirdek: dosya, kimlik, tur, sezon, bolum,
    sureMs: Date.now() - t0,
    adet: liste.length,
    oynatmaKanit: kanit.length ? kanit : undefined,
    ornekler: liste.slice(0, 6).map(x => ({
      ad: x.title || x.name || '', url: String(x.url || '').slice(0, 110),
      kalite: x.quality || '', format: x.format || x.type || '',
      baslikSayisi: x.headers ? Object.keys(x.headers).length : 0,
      altyazi: (x.subtitles || []).length,
    })),
  }, null, 1));
  cikis = liste.length ? 0 : 1;
} finally {
  try { sayfa.kapat(); } catch { /* yoksay */ }
  try { chrome.kill(); } catch { /* yoksay */ }
}
process.exit(cikis);
