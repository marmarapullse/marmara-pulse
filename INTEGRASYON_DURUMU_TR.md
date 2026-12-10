# Marmara Pulse — Entegrasyon durumu (10 Aralık 2026)

Bu not, eski sürümlerdeki kodların ana pakette nerede bulunduğunu ve gerçek kullanım için hangi parçaların hâlâ eksik olduğunu açıkça ayırır.

## Ana pakete alınmış çalışan yazılım bileşenleri

- `server.js`: AFAD/EMSC olay kataloğu, EMSC gerçek zamanlı WebSocket, SeedLink v4 WSS bağlantı/HELLO/komut el sıkışması, MiniSEED paket çözümleme, dikey kanal seçimi, StationXML/Evalresp yanıt düzeltmesi, gerçek örnek zaman damgası ve istasyon bazlı gecikme ölçümü.
- `station-core.js`: kalibre edilmiş fiziksel ivme paketlerini doğrular; istasyon başına STA/LTA ve PGA hesaplar; zaman/mesafe penceresinde çoklu istasyon `station_candidate` üretir.
- `station-bridge.js`, `seedlink-client.js`, `seedlink-channel.js`, `seedlink-metrics.js`, `station-calibration.js`, `stationxml-node.js`, `evalresp-client.js`: akış, kanal, kalibrasyon ve ölçüm bileşenleri.
- `index.html`: 1.5/1.6 sürümlerindeki istasyon dalga işleme, dalga çizimi, tetik kümesi, katalog, laboratuvar ve diğer arayüz bölümlerinin mevcut ana arayüzle birleştirilmiş hali.
- `/station-health`, `/early-warning-health`, `/ws/stations`, `/ws/kandilli-live` ve `/station-ingest` uçları ana sunucuda yer alır.

## Bu güncellemede eklenen düzeltmeler

- Tarayıcı tarafında SeedLink canlı tetik analizi, yalnızca gerçek son örnek zamanı 15 saniyeden yeni olan ve `delayed` olarak işaretlenmemiş paketlerle sınırlandı. Gecikmeli arşiv paketi canlı tetik gibi işlenmez.
- İstasyon canlılık hesabı paket başlangıcı yerine son örnek zamanını kullanır.
- Siren için ayrı kullanıcı tercihi, manuel siren ses testi ve sıkı uyarı paketi doğrulaması eklendi. `station_candidate` siren başlatamaz.
- Siren yalnızca `validated`, `publicWarningAuthorized`, `pPhaseDetected`, `eventLocationVerified`, dört veya daha fazla benzersiz istasyon, kaynak, algoritma sürümü, olay kimliği ve geçerli konum alanlarını taşıyan `warning` paketiyle tetiklenebilir.

## Henüz operasyonel olduğu söylenemeyecek parçalar

- Doğrulanmış P-fazı picker mevcut değil. STA/LTA tetikleyicisi P-fazı seçicisi değildir.
- P-varış zamanlarından bilimsel hız modeliyle olay konumu/derinliği çözümü mevcut değil.
- Bu iki aşamayı geçen ve saha verisiyle kalibre edilmiş kamu uyarısı üreticisi mevcut değil. Bu nedenle sunucunun erken uyarı kapısı kapalıdır; siren zinciri şu anda yalnızca sıkı doğrulama koşullu bir istemci yolu ve manuel ses testidir.
- Tarayıcı tabanlı ses, kullanıcı izni/etkileşimi olmadan ve uygulama arka plandayken garanti edilemez. Kamuya açık acil durum sireni için web sayfası tek başına yeterli altyapı değildir.
- SeedLink kodunun bulunması canlı istasyon verisinin geldiğini kanıtlamaz. Gerçek akış ancak dağıtım sonrasında `/station-health` içindeki gerçek paket/istasyon/örnek yaşı ölçümleriyle doğrulanır.

## Kaynak sürüm uzlaştırma notu

`RECOVERY_NOTES_TR.md` içinde belirtildiği gibi, 2.2.3 kurtarma paketi Render'da daha sonra dağıtılmış bazı commitlerin birebir kopyası değildir. Bu pakette 2.2.3 SeedLink el sıkışması ve örnek zamanı ölçüm iyileştirmeleri bulunur; ancak eski askıya alınmış GitHub deposundaki sonraki commitlerin kaynak kodu bu arşivden çıkarılamamıştır. Yeni depoya yüklemeden önce eldeki son kaynak/commit ile ayrıca karşılaştırılmalıdır. Eski çalışan servis ve depoya bu çalışma sırasında yazma yapılmadı.

## Test kapsamı

- Bu güncellemeden sonra seçili yerel birim/regresyon testleri: 64 geçti.
- StationXML parser testi, çalışma ortamında `@xmldom/xmldom` kurulmadığı için çalıştırılamadı. Tam entegrasyon testi bu nedenle tamamlanmış sayılmaz.
- Sentetik testler, gerçek istasyon akışı veya deprem olayı doğrulaması değildir.
