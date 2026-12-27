# Marmara Pulse — Sismik Çekirdek Paketi

Bu paket, Marmara Pulse için özel tasarlanmış duyarlı web arayüzünü ve istasyon/dalga işleme çekirdeğini birlikte içerir. Arayüz, mevcut API ve modül kimliklerini koruyarak yeniden düzenlenmiştir; mobil ve masaüstü kullanımına uyumludur.

## Arayüz ve kullanıcı deneyimi
- `index.html`: Marmara Pulse kontrol merkezi; canlı katalog, bölgesel deprem haritası, uyarı merkezi, laboratuvar, zemin/bina, katalog ve hesap alanları. İstasyon dalga/harita arayüzü kullanıcıya kapalıdır.
- `UI_KULLANIM_TR.md`: ekranlar, renkler, ses ve bildirim davranışları.
- Üst kontrol kartı katalog ve sistem durumlarını gösterir; istasyon paket sayıları kullanıcıya canlı veri/uyarı kanıtı olarak sunulmaz.
- İstasyon çekirdeği sunucu tarafında arka planda kalır; envanter kaydı canlı veri erişimi veya istasyonun çalıştığı anlamına gelmez.
- Ses deseni seçimi, ses seviyesi, manuel test sesi ve titreşim testi vardır. Otomatik katalog sesi ve bildirim titreşimi varsayılan olarak kapalıdır; kullanıcı isterse açar.
- Gerçek istasyon tetik adayları otomatik siren veya kamu uyarısı başlatmaz.

## Korunan modüller
- `server.js`: HTTP/WebSocket istasyon köprüsü ve servis uçları
- `seedlink-client.js`, `seedlink-channel.js`, `station-bridge.js`: SeedLink bağlantı/kanal/köprü
- `station-core.js`: kalibre ivme örnek doğrulama ve STA/LTA çoklu istasyon aday motoru
- `station-calibration.js`, `stationxml-node.js`, `evalresp-client.js`: StationXML ve alet yanıtı
- `seedlink-metrics.js`: örnek zamanından gecikme ölçümü ve performans sınıfları
- `early-warning-readiness.js`: 15 saniyelik canlılık penceresi; arşiv verisini canlı akıştan ayırır
- `fdsn-fetch.js`, `catalog-store.js`, `async-cache.js`: FDSN ve katalog yardımcıları

## 9 Aralık güncellemesi
Gecikmiş SeedLink paketleri arşiv/inceleme amacıyla kabul edilir; örnek bitiş zamanı 15 saniyeden eskiyse canlı STA/LTA tetiklerine sokulmaz. 5 saniye, veri kabul sınırı değil performans hedefidir.

## Faz algılama kapsamı
Bu arşivdeki JS çekirdeğinde STA/LTA enerji tetikleme ve çoklu istasyon aday kümeleme vardır. Ayrı, doğrulanmış bir P-fazı picker/varış zamanı algoritması bulunmuyor; kodda `pPhaseDetected` false kalır ve erken uyarı kilidi kapalıdır. Bu nedenle bu paket P-fazı doğrulandı veya operasyonel erken uyarı sağlar iddiasında bulunmaz.

## İznik ve istasyon envanteri
`ISTASYON_KAYNAKLARI.md` konum envanteridir; konum kaydı canlı akış garantisi değildir. ADVT, Abdülvahap/İznik KOERI sismik istasyon kaydıdır. IZN ise İznik Manyetik Gözlemevi kodudur ve sismometre değildir. Envanterde İznik'te ikinci bir sismik istasyon doğrulanmış değildir.

## Arayüz kontrolleri
Arayüzün ilk açılış görünümü Marmara odaklıdır. İstasyon kullanıcı ekranı, Node tarafındaki veri akışı gerçek kanallarda kalibre edilmiş ve süreklilik testlerinden geçene kadar kapalıdır. Ses ayarları cihazda yerel olarak saklanır; varsayılan sessizdir.

## Kurulum
Node.js 18+ gerekir. Gizli tokenları `.env`/Render ortam değişkenlerinde tutun; gerçek `.env` dosyasını depoya koymayın.
```bash
npm install
npm test
npm start
```
