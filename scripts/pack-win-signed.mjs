/* IMZALI WINDOWS PAKETLEME (kullanıcı 2026-11-18: "exeyi de push et, kurdur,
   yani kendi anahtarı ile").
   Kendi kendine imzalı kod imza sertifikasını (certs/) kullanır:
     certs/cinepulse-codesign.pfx  + certs/password.txt   (.gitignore'da)
   Sertifika yoksa imzasız ilerler ve net uyarı basar — derleme asla sessiz
   yarım kalmaz. electron-builder standart CSC_LINK / CSC_KEY_PASSWORD
   ortam değişkenlerini okur. */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PFX = path.join(KOK, 'certs', 'cinepulse-codesign.pfx');
const PAROLA = path.join(KOK, 'certs', 'password.txt');

const calistir = (komut, args, env) => {
  console.log(`> ${komut} ${args.join(' ')}`);
  const r = spawnSync(komut, args, { cwd: KOK, stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...(env || {}) } });
  if (r.status !== 0) { console.error(`KOMUT BASARISIZ (${komut}, kod ${r.status})`); process.exit(r.status || 1); }
};

let env = {};
if (fs.existsSync(PFX) && fs.existsSync(PAROLA)) {
  env = {
    CSC_LINK: PFX,
    CSC_KEY_PASSWORD: fs.readFileSync(PAROLA, 'utf8').trim(),
    WIN_CSC_LINK: PFX,
    WIN_CSC_KEY_PASSWORD: fs.readFileSync(PAROLA, 'utf8').trim(),
  };
  console.log(`[imza] sertifika: ${PFX}`);
} else {
  console.warn('[imza] UYARI: certs/cinepulse-codesign.pfx veya password.txt yok — kurulum IMZASIZ uretilecek.');
  console.warn('[imza] Olusturmak icin: New-SelfSignedCertificate -Type CodeSigningCert -Subject "CN=CinePulse Studio" -CertStoreLocation Cert:\\CurrentUser\\My');
  console.warn('[imza]                sonra Export-PfxCertificate ile certs/cinepulse-codesign.pfx + certs/password.txt.');
}

calistir('node', ['node_modules/vite/bin/vite.js', 'build']);
calistir('node', ['node_modules/electron-builder/cli.js', '--win', 'nsis'], env);

/* imza dogrulamasi: release/*Setup*.exe üzerinde Get-AuthenticodeSignature */
const release = path.join(KOK, 'release');
if (fs.existsSync(release)) {
  const kurulum = fs.readdirSync(release).filter((f) => /Setup.*\.exe$/i.test(f))
    .map((f) => ({ f, t: fs.statSync(path.join(release, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t)[0];
  if (kurulum) {
    const yol = path.join(release, kurulum.f);
    const kontrol = spawnSync('powershell', ['-NoProfile', '-Command',
      `(Get-AuthenticodeSignature '${yol}') | ForEach-Object { "$($_.Status) | $($_.SignerCertificate.Subject)" }`],
    { encoding: 'utf8' });
    console.log(`[imza kontrol] ${kurulum.f}: ${(kontrol.stdout || '').trim() || '(imza yok)'}`);
  }
}
console.log('[bitti] release/ altindaki kurulum hazir.');
