#!/usr/bin/env node
/* ==========================================================================
   CinePulse — Uzak Manifest OTA Paket Üreticisi
   --------------------------------------------------------------------------
   Güncel `public/alanlar.json` ve `public/nuvio-builtin/providers/*.js`
   dosyalarından SHA-256 bütünlük özetli `public/uzak-paket/manifest.json`
   üretir.
   Kullanım:
     node tools/uzak-paket-uret.mjs
   ========================================================================== */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kanonikJson } from '../src/providers/uzakPaket.js';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALANLAR_YOL = path.join(KOK, 'public', 'alanlar.json');
const NUVIO_DIR = path.join(KOK, 'public', 'nuvio-builtin', 'providers');
const CIKTI_DIR = path.join(KOK, 'public', 'uzak-paket');
const CIKTI_YOL = path.join(CIKTI_DIR, 'manifest.json');

const sha256 = (metin) => createHash('sha256').update(Buffer.from(String(metin), 'utf8')).digest('hex');

const alanlarVeri = JSON.parse(readFileSync(ALANLAR_YOL, 'utf8'));
const domains = alanlarVeri?.domains || {};
const domainsSha256 = sha256(kanonikJson(domains));

const providers = [];
if (existsSync(NUVIO_DIR)) {
  const dosyalar = readdirSync(NUVIO_DIR).filter((f) => f.endsWith('.js')).sort();
  for (const dosya of dosyalar) {
    const tamYol = path.join(NUVIO_DIR, dosya);
    const icerik = readFileSync(tamYol, 'utf8');
    const temelAd = dosya.replace(/\.js$/i, '');
    const gorunenAd = temelAd.charAt(0).toUpperCase() + temelAd.slice(1);
    providers.push({
      id: `ota-${temelAd.toLowerCase()}`,
      name: gorunenAd,
      filename: `providers/${dosya}`,
      sha256: sha256(icerik),
      bytes: Buffer.byteLength(icerik, 'utf8'),
      supportedTypes: ['movie', 'tv'],
      contentLanguage: ['en', 'tr'],
      enabled: true,
    });
  }
}

const manifest = {
  schemaVersion: 1,
  generatedAt: new Date().toISOString(),
  providerBaseUrl: 'https://raw.githubusercontent.com/caca1403/cine-pulse/main/public/nuvio-builtin',
  domainsSha256,
  domains,
  providers,
};

mkdirSync(CIKTI_DIR, { recursive: true });
writeFileSync(CIKTI_YOL, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
console.log(`[uzak-paket-uret] Yazıldı: ${path.relative(KOK, CIKTI_YOL)} (${Object.keys(domains).length} alan, ${providers.length} sağlayıcı, domainsSha256=${domainsSha256.slice(0, 12)}…)`);
