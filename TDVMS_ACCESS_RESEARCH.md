# TDVMS ve yerel kurum istasyonları — erişim araştırması

Güncelleme: 2026-12-27

## 1. Doğrulanmış resmî bilgiler

AFAD'ın TDVMS ana sayfası, Türkiye'deki deprem istasyonu verilerini tek merkezde birleştirip araştırmacılarla paylaştığını bildirir. Açıkça listelenen veri sağlayıcıları arasında:
- AFAD Deprem Dairesi
- Kandilli Rasathanesi
- Sakarya Belediyesi
- Düzce Belediyesi
- Kocaeli Belediyesi ve Kocaeli Üniversitesi
- Eskişehir Teknik Üniversitesi
- TÜBİTAK MAM
- diğer üniversite ve araştırma merkezleri

Resmî portal: https://tdvms.afad.gov.tr/

## 2. TDVMS Continuous Seismic Data sayfası ne sağlıyor?

Resmî sayfa: https://tdvms.afad.gov.tr/continuous_data

Görülebilen kullanıcı akışı:
- UTC başlangıç/bitiş zamanı ve e-posta giriliyor.
- MiniSEED, FullSEED veya Inventory XML seçilebiliyor.
- KO, TK, TU ve diğer ağ kodları seçilebiliyor.
- Harita üzerinden istasyon/bölge seçimi yapılıyor.
- Arama sonrası veri talebi gönderiliyor.

Bu, araştırma ve arşiv/olay sonrası waveform edinimi için kullanışlıdır. Sayfanın herkese açık arayüzü tek başına sürekli, düşük gecikmeli, push tabanlı canlı akış API'si olduğunu kanıtlamaz. Marmara Pulse bunu gerçek zamanlı SeedLink kaynağı olarak varsaymamalıdır.

## 3. İstasyon seçimi ve doğrulama

Resmî istasyon seçme sayfası: https://tdvms.afad.gov.tr/select-from-station

Bu arayüz ağ, sensör türü, istasyon kodu, aktif/pasif durumu, il/ilçe ve koordinat aralıklarıyla istasyon araması sunar.

Bu akşam yapılacak ilk envanter işi:
1. Sakarya, Düzce ve Bolu için KO, TK ve TU ağlarını ayrı ayrı sorgula.
2. Her kaydı ağ.kod, il/ilçe, koordinat, sensör tipi, aktiflik, kanal ve örnekleme hızıyla kaydet.
3. Aynı fiziksel istasyonun birden fazla katalogda tekrarlanmasını tek istasyon kimliğinde birleştir.
4. Öncelik olarak Sakarya Belediyesi ve Düzce Belediyesi sağlayıcı kayıtlarını incele.
5. Her istasyon için canlı veri yolunu ayrıca doğrula; katalogda görünmek canlı akışın açık olduğu anlamına gelmez.

## 4. TDVMS için önerilen kullanım

- TDVMS MiniSEED/FullSEED: geçmiş veriyi inceleme, istasyon yanıtı/kalibrasyon ve olay sonrası kalite kontrolü.
- SeedLink/EarthScope veya istasyon operatörünün yetkilendirdiği canlı akış: gerçek zamanlı veri alımı.
- TDVMS StationXML/Inventory: cihaz yanıtı ve istasyon meta verisini doğrulamak için.
- Kurumsal erişim talebi: Sakarya Belediyesi, Düzce Belediyesi, AFAD ve Kandilli'den Sakarya–Düzce–Bolu istasyonları için düşük gecikmeli gerçek zamanlı akış adresi, protokol, erişim izni, kanal listesi, telemetri gecikmesi ve kesinti/yeniden gönderim politikası istenmeli.

## 5. Geliştirici notu: topluluk istemcisi

Açık kaynak `rdno/tdvms_py` aracı, TDVMS sürekli veri talebini otomatikleştirmeye yardımcı olur. README, taleplerin e-posta ile gönderildiğini ve servis kısıtlarını önlemek için isteklerin elle onaylanmasını önerir. Bu nedenle bu istemci canlı akış istemcisi değildir; arşiv veri indirme ve araştırma iş akışına uygundur.

Kaynak: https://github.com/rdno/tdvms_py

## 6. Marmara Pulse güvenlik kuralı

TDVMS kataloğunda görünme, aktif kayıt, 100 Hz örnekleme hızı veya geçmiş MiniSEED indirme başarısı hiçbir zaman tek başına canlı veri kabul kriteri olamaz. Canlı kabul için gerçek zamanlı paketlerin zaman damgaları, paket ilerlemesi, gecikmesi, örnekleme sürekliliği, StationXML yanıtı ve fiziksel birime dönüşümü ayrı ayrı doğrulanmalıdır.

## Kaynaklar
- AFAD TDVMS ana sayfa: https://tdvms.afad.gov.tr/
- TDVMS Continuous Seismic Data: https://tdvms.afad.gov.tr/continuous_data
- TDVMS Station Seismic Data: https://tdvms.afad.gov.tr/select-from-station
- AFAD Deprem Dairesi kurumsal açıklama: https://deprem.afad.gov.tr/content/87
- TDVMS Python istemcisi: https://github.com/rdno/tdvms_py
