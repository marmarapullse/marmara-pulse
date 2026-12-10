# Marmara Pulse — Arayüz ve uyarı davranışı

## Ekran düzeni
- **Canlı:** Marmara katalog özeti, sistem durumu, bölgesel harita ve son olay listesi.
- **İstasyon Ağı:** Marmara istasyon envanteri, harita, gerçek dalga örnekleri, bağlantı ve arşiv inceleme araçları.
- **Uyarı Merkezi:** canlı veri tazeliği, kalibrasyon, çoklu istasyon ve P-fazı hazır olma kapısı.
- **Olay Laboratuvarı:** CSV dalga analizi ve açıkça etiketlenmiş sentetik test.
- **Zemin / Katalog / Hesabım:** önceki modüller korunmuştur.

## Ses ve bildirim
- Otomatik ses varsayılan olarak **kapalıdır**.
- Otomatik titreşim varsayılan olarak **kapalıdır**.
- Kullanıcı, Uyarı Merkezi içinden ses desenini ve test ses seviyesini seçebilir.
- Ses ve titreşim manuel test düğmeleriyle ayrı ayrı denenebilir.
- İstenirse katalog temelli yakın-deprem bildirimlerinde ses ve titreşim açılabilir.
- İstasyon STA/LTA tetik adayı, doğrulanmış deprem değildir; bu nedenle siren veya kamuya açık erken uyarı oluşturmaz.
- Bildirim izni, Canlı sekmesindeki tarayıcı bildirim düğmesinden ayrıca verilmelidir.

## Renk ve hareket
- Yeşil: son örneklerle doğrulanmış canlı istasyon verisi.
- Sarı: araştırma tetik adayı; alarm değildir.
- Gri: bağlantı veya canlı örnek doğrulanmamış.
- Hareket azaltma tercihi açık olan cihazlarda animasyonlar azaltılır.

## Siren ve gerçek alarm yolu
- Katalog sesi, titreşim ve doğrulanmış istasyon uyarısı sireni ayrı tercihlerdir; varsayılanları kapalıdır.
- Siren testi yalnızca tarayıcıda özgün test sesini çalar; gerçek alarm veya istasyon algılaması değildir.
- İstasyon tetik adayı (`station_candidate`) sireni başlatmaz.
- Siren yalnızca sunucudan `validated`, `publicWarningAuthorized`, `pPhaseDetected`, `eventLocationVerified`, en az dört benzersiz istasyon, olay kimliği, kaynak ve algoritma sürümü taşıyan `warning` paketi gelirse ve kullanıcı siren iznini açtıysa başlatılabilir.
- Mobil tarayıcılar sesin arka planda veya cihaz sessizde çalmasını garanti etmez. Web uygulaması tek başına kamuya açık acil durum sireni altyapısının yerini tutmaz.
