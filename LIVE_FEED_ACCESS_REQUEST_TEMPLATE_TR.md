# Canlı sismik veri erişimi — kurum başvuru taslağı

> Bu metin gönderime hazır bir taslaktır. Göndermeden önce öğrenci/okul danışmanı ve kurum iletişim bilgileri doldurulmalı; kurumun veri paylaşım ve yetkilendirme koşulları takip edilmelidir. Bu dosya herhangi bir erişim izni verildiği anlamına gelmez.

**Konu:** TÜBİTAK öğrenci araştırma projesi kapsamında Sakarya–Düzce–Bolu KO istasyonları için yetkili, salt-okunur gerçek zamanlı dalga biçimi erişimi talebi

Sayın Yetkili,

[Okul adı] bünyesinde, [danışman öğretmen adı] danışmanlığında yürütülen TÜBİTAK öğrenci araştırma projesi **Marmara Pulse** kapsamında, Sakarya, Düzce ve Bolu çevresindeki sismik gözlemlerin gerçek zamanlı olarak incelenmesine yönelik bir mühendislik/doğrulama çalışması yürütüyoruz.

Çalışmanın amacı deprem tahmini yapmak veya yetkili kurumların resmî uyarı sistemlerinin yerine geçmek değildir. Amaç; deprem başladıktan sonra yetkili istasyonlardan alınan sismik dalgaların veri yaşı, bütünlüğü ve alet yanıtı bakımından doğrulanması, araştırma ortamında işlenmesi ve erken tespit yaklaşımlarının bilimsel olarak değerlendirilmesidir. Proje şu aşamada deneysel niteliktedir; kamuya otomatik deprem alarmı yayımlamamaktadır.

Yalnızca aşağıdaki KO istasyonları için, kurumunuzun uygun gördüğü kapsamda **yetkili ve salt-okunur** bir erişim seçeneği hakkında bilgi ve mümkünse sınırlı bir deneme erişimi rica ediyoruz:

- Sakarya: KO.SAUV
- Düzce: KO.UVEZ
- Bolu: KO.BOLI, KO.GOYN, KO.MDUB, KO.YUVA, KO.RUZG, KO.GERE

Aşağıdaki teknik seçeneklerden kurumunuzun politikalarına uygun olanı değerlendirebilir misiniz?

1. SeedLink v4 WebSocket veya TLS/TCP üzerinden salt-okunur gerçek zamanlı akış;
2. Uygun görülürse belirli istasyon/kanallar için kısıtlı süreli pilot akış;
3. Gerçek zamanlı aktarım mümkün değilse, eğitim/araştırma kullanımına izin verilen kısa süreli sürekli MiniSEED örnekleri ve bunlarla eşleşen tam StationXML Inventory/Response metaverisi;
4. Sağlanan verinin izin verilen kullanım kapsamı, yeniden dağıtım, saklama ve atıf koşulları.

Kalibrasyon ve bilimsel değerlendirme için mümkün olduğu ölçüde aşağıdaki metaveriye ihtiyaç duyuyoruz:

- Ağ, istasyon, lokasyon ve kanal kodları;
- Kanalın üç bileşen bilgisi ve örnekleme hızı;
- Tam StationXML alet yanıtı (tüm response stage'leri, sensitivity ve fiziksel birimler);
- Örnek zaman damgaları ve zaman standardı;
- Akışın canlı/gecikmeli/arşiv niteliği, veri yaşı ve varsa kesinti/sequence bilgisi;
- Bağlantı protokolü, adres/port, kimlik doğrulama yöntemi, eşzamanlı bağlantı ve kullanım sınırları.

Güvenlik bakımından yalnızca kurumunuzun verdiği erişim yöntemini kullanacağız. Kimlik bilgilerini kaynak koduna koymayacak; erişimi sunucu tarafında, en az yetki ilkesiyle koruyacağız. Kurumunuzun izni olmadan veriyi üçüncü taraflara dağıtmayacak veya resmî veri kaynağı gibi sunmayacağız. İstenen kapsam kurumunuzun politikalarıyla uyumlu değilse, uygun gördüğünüz daha sınırlı bir eğitim verisi veya araştırma alternatifi bizim için değerlidir.

Proje hakkında kısa teknik mimari, istasyon allowlist'i, veri işleme ve kalibrasyon kontrolleri ile test ölçütlerini talep edilmesi hâlinde paylaşabiliriz.

Değerlendirmeniz ve yönlendirmeniz için teşekkür ederiz.

Saygılarımızla,

[Öğrenci adı ve soyadı]  
[Okul / sınıf]  
[Danışman öğretmen adı ve kurumsal iletişim]  
[TÜBİTAK proje numarası varsa]  
[İletişim e-postası]

---

## Başvuru eki olarak paylaşılabilecek teknik kapsam

- Yalnızca sekiz istasyonluk Sakarya–Düzce–Bolu allowlist'i.
- Salt-okunur veri alımı; kurumsal ağa geri komut/işlem gönderilmez.
- SeedLink paket çerçevesi ve MiniSEED kayıtlarının ayrı doğrulanması.
- Gerçek örnek zaman damgası, alım zamanı, veri yaşı, örnekleme hızı, kanal ve sequence takibi.
- Tam StationXML response eşleştirmesi ve Evalresp tabanlı yanıt giderme.
- Gecikmiş/arşiv verisinin canlı erken tespit yolundan ayrılması.
- Test raporu, erişim logları ve kurumun belirlediği saklama/atıf politikalarına uyum.

**Talep edilen erişim, kurumun açık iznine bağlıdır.** Bu taslak herhangi bir veri akışının mevcut olduğunu veya erişimin onaylandığını iddia etmez.
