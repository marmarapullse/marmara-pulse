# Marmara Pulse — yeni temel

- Ana katalog haritası Marmara bölgesini gösterir; odak iller Sakarya, Düzce ve Bolu'dur.
- Günlük özet yalnızca gözlenmiş katalog kayıtlarını sayar. Deprem sayısı fay gerilimi veya yaklaşan deprem tahmini değildir.
- Zemin ve bina modülü yalnızca Sakarya içindir. Akyazı ilk ayrıntılı çalışma ilçesidir. Mahalle/fay/zemin katmanları resmi ve bilimsel veriyle doğrulanmadan risk etiketi gösterilmez.
- İstasyon modülü İznik ve Marmara Denizi çevresine odaklanır; mevcut sürümde dalga alımı ve erken uyarı kamuya açık değildir.
- İstasyon verisinde handshake veri sayılmaz. Gerçek örnekler, zaman damgası, örnekleme hızı, upstream gecikme ve alet yanıtı doğrulanmalıdır. 5 saniye hedefi; 5 saniyeyi aşan veri P-fazı tetik hesabına alınmaz, 10 saniye ve üzeri reddedilir.
- Kullanıcı sensörleri deneysel ve gönüllü olmalıdır; tek cihaz tetiklemesi deprem uyarısı değildir.
- Bina senaryosu mühendislik modeli doğrulanana kadar hasar/göçme/güvenlik yüzdesi üretmez.

## Kaynaklar
- AFAD katalog: https://deprem.afad.gov.tr/
- KRDAE büyük depremler: https://www.koeri.boun.edu.tr/sismo/2/deprem-bilgileri/buyuk-depremler/
- EMSC: https://www.emsc-csem.org/
- MTA Türkiye Diri Fay Gösterimi: https://tdfh.mta.gov.tr/
- AFAD KAFZ / Gerede-Arifiye: https://www.afad.gov.tr/kurumlar/afad.gov.tr/39503/xfiles/fayin_merkezi.pdf
- Sakarya AFAD: https://sakarya.afad.gov.tr/
- Sakarya Büyükşehir Belediyesi: https://www.sakarya.bel.tr/
- KOERI EIDA: https://eida.koeri.boun.edu.tr/

Dağıtım öncesi bağımlılık kurulumu, testler, canlı kaynak doğrulaması, mobil tarayıcı ve Render health check tamamlanmalıdır.
- Tarihsel deprem notları: Bolu İRAP (2021), özellikle 1944 Gerede, 1957 Abant ve 1999 Düzce kayıtları: https://bolu.afad.gov.tr/kurumlar/bolu.afad/il-Planlari/Bolu_irap_01_11_2021.pdf
- KRDAE büyük depremler listesi: https://www.koeri.boun.edu.tr/sismo/2/deprem-bilgileri/buyuk-depremler/
- Sakarya mahalle envanteri için referans (2021 revize plan; güncel belediye teyidi gereklidir): https://webdosya.csb.gov.tr/db/sakarya/duyurular/sakarya-il-sifir-atik-yonetim-sistemi-plani-2021-yili-revize-plan-20210929094459.pdf

- KOERI istasyon metaverisi için ORFEUS StationBook: https://orfeus-eu.org/stationbook/networks/KO/1971/ (KO.ADVT İznik, KO.GEML Gemlik, KO.ARMT Armutlu, KO.GULT Taraklı). Bu, istasyonun canlı dalga akışının şu an erişilebilir olduğunu kanıtlamaz.
