## CinePulse v2.5.8 (versionCode 258)

### Çevrimdışı İndirme ve Oynatma (EXE ve APK)
- **Diskten Doğrudan Akış (`server/mediaServer.js`, `src/services/kabuk/offlineManager.js`, `src/components/player/PlayerModal.js`):**
  - Masaüstünde `Range` destekli `/api/offline_file/<key>/<name>` yerel HTTP ucu eklendi.
  - 2 GB üzerindeki HLS ve MP4 indirmelerinin Electron IPC üzerinden RAM'e kopyalanarak hata vermesi giderildi; parçalar doğrudan diskten akıtılır.
  - `PlayerModal.js`, `DownloadsView` tarafından hazırlanan `offlinePlaybackUrl` değerini iptal edip yeniden yüklemeyecek şekilde güncellendi.
- **Çoklu İzli HLS İndirme — Ses ve Altyazı (`src/services/kabuk/offlineManager.js`):**
  - `downloadHlsBundle` artık `#EXT-X-MEDIA:TYPE=AUDIO` ve `#EXT-X-MEDIA:TYPE=SUBTITLES` akışlarını (Türkçe/varsayılan öncelikli) video ile birlikte indirip yerel master `#EXTM3U` listesinde birleştirir.
  - Ayrı ses akışı kullanan kaynakların (ör. `Pulse Prime`, `Pulse Zirve`, `Pulse Çift`) sessiz indirilmesi giderildi.

### CI / Otomasyon Temizliği
- **GitHub Actions (`.github/workflows/provider-health-monitor.yml`):**
  - Zamanlanmış ve başarısız olan `Provider Health & Drift Monitor` iş akışı depodan kaldırıldı.

### Derleme ve Paket Bilgileri
- `version`: `2.5.8`, `versionCode`: `258`
- Android APK mevcut kalıcı imza anahtarıyla imzalanır; önceki resmî sürümlerin üzerine doğrudan güncellenir.
- Dağıtım paketleri: Android APK, Windows NSIS EXE, Linux DEB, Linux Flatpak.
