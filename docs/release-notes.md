## CinePulse v2.5.7 (versionCode 257)

### Detay Sayfası Kaynak Çekmecesi (EXE ve APK)
- **Yinelenen Dinleyici Koruması (`src/views/DetailView.js`):**
  - `#main-content` kapsayıcısına eklenen `click` (`.btn-ep-sources`), `cp:bolum-kaynak-ac` ve `cp:kaynak-bolum` dinleyicileri `detailTemizlikKaydet(...)` ile temizlenerek ardışık içerik açılışlarında çekmecenin aynı tıklamada açılıp kapanması giderildi.
- **Tam Kaynak Listesi ve Hızlı Tohumlama (`src/views/DetailView.js`):**
  - Proxy URL'lerinin ilk 72 karakteri üzerinden yapılan hatalı tekilleştirme kaldırıldı; `&ref=` / `?token=` öncesi URL sonu ve `item.id` kullanılarak aynı sağlayıcıdan gelen farklı akışların elenmesi önlendi.
  - `sessionStorage` (`cp_streams_*`) önbelleğinden 0 ms tohumlama eklendi; boş/ara `onUpdate` yanıtlarının mevcut sonuçları ezmesi engellendi ve üst zaman aşımı `44 sn` olarak `providerAggregator` penceresiyle eşitlendi.

### Çevrimdışı İndirme ve Canlı Kuyruk (EXE ve APK)
- **Canlı İndirme Kayıt Defteri ve Hata Düzeltmesi (`src/services/kabuk/offlineManager.js`):**
  - Aktif indirmeler bellek içi `activeDownloads` haritasında izlenir; `getActiveOfflineDownloads()`, `cancelOfflineDownload(key)` ve `dismissOfflineDownloadEntry(key)` dışa aktarıldı.
  - `getOfflineFetchUrl` ve `resolvePlaylistUrl` önbellekten veya eski porttan gelen `/api/hls_proxy?...` adreslerini güncel ağ geçidi origin'i, `__cp_token` ve başlıklarla yeniden oluşturacak şekilde düzeltilerek `Failed to fetch` hatası giderildi.
  - `downloadHlsBundle` ilerleme yayını `0` yerine gerçek parça yüzdesi (`%5`–`%98`) ile güncellendi.
- **İndirilenler Ekranı (`src/views/DownloadsView.js`, `src/styles/downloads-premium.css`):**
  - Aktif/Kayıtlı/Arşiv KPI şeridi, animasyonlu depolama çubuğu, yerinde güncellenen **Şu Anda İndiriliyor** canlı kuyruk bölümü (yüzde, boyut, hız, iptal/kaldırma) ve tek sezonlu dizileri açık getiren kayıtlı içerik görünümü eklendi.

### Arayüz ve Yönlendirme Düzeltmeleri (EXE ve APK)
- **Şanslı Çark Detay Rotası (`src/components/modals/RandomPickerModal.js`):**
  - `#lw3d-detail` yönlendirmesi `#/${mediaType}/${item.id}` yerine `#detail?type=${mediaType}&id=${item.id}` olarak düzeltildi.
- **Mobil/Dokunmatik Izgara Kart Genişlemesi (`src/components/ui/MediaCard.js`, `src/styles/card-polish.css`):**
  - Dokunmatik uzun basış (`220 ms`) ve görünür genişletme düğmesi `.card-rail` dışındaki tüm ızgara kapsayıcılarına (`.media-grid`, `.discover-grid`, `.popular-grid`, `.library-grid`) yayıldı; `16:9` yüzen önizleme ve `::before` yer tutucusu eklendi.

### Derleme ve Paket Bilgileri
- `version`: `2.5.7`, `versionCode`: `257`
- Android APK mevcut kalıcı imza anahtarıyla imzalanır; önceki resmî sürümlerin üzerine doğrudan güncellenir.
- Dağıtım paketleri: Android APK, Windows NSIS EXE, Linux DEB, Linux Flatpak.
