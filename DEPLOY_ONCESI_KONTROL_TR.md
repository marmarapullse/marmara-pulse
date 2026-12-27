# Marmara Pulse — canlıya geçiş kontrolü

## Dağıtım
- Render Blueprint: `render.yaml`
- Bölge: Frankfurt
- Çalıştırma: `npm install --no-audit --no-fund` ardından `npm start`
- Sağlık yolu: `/health`
- Node.js: 18 veya üzeri
- `starter` planı ücretlidir; Render tarafında kaynak oluşturma/ücret başlatma adımı kullanıcı onayı gerektirir.

## Canlıya çıkış kapıları
1. AFAD/EMSC katalog akışı ile ham istasyon waveform akışını ayrı ayrı doğrula.
2. SeedLink bağlantısı, istasyon kimliği, kanal, örnek zaman damgası ve veri tazeliğini gerçek akış üzerinde doğrula.
3. StationXML yanıtı ve fiziksel birim kalibrasyonunu istasyon bazında doğrula.
4. STA/LTA aday tetiklerini P-fazı doğrulamasıyla karıştırma. Mevcut paket, P-fazı picker'ını doğrulanmış/operasyonel olarak sunmaz.
5. Çoklu istasyon korelasyonu ve yanlış alarm testleri tamamlanmadan otomatik kamu alarmı/sirenini etkinleştirme.
6. Ses/titreşim tercihlerinin kullanıcı onayına bağlı olduğunu koru; siren ve genel bildirimleri ayrı yetki/kanal olarak tasarla.
7. Uçtan uca testleri gerçek veriyle kaydet; simülasyon sonuçlarını canlı doğrulama olarak raporlama.

## Önemli
Bu Blueprint yalnızca Node web servisini tarif eder. Harici SeedLink sağlayıcısı erişimi, ağ/istasyon izinleri, kimlik bilgileri ve alarm dağıtım kanalları ayrıca doğrulanmalıdır. Bu dosya tek başına canlı waveform erişimi veya erken uyarı hizmeti sağlamaz.

## 10 Aralık ek entegrasyon kontrolleri
- Tarayıcı istasyon işlemcisi SeedLink paketinin son örnek zamanını esas alır; 15 saniyeden eski veya `delayed:true` işaretli SeedLink paketleri canlı tetik analizine sokulmaz.
- Siren için ayrı kullanıcı tercihi ve manuel ses testi eklendi. Araştırma tetik adayları sireni çalıştırmaz.
- Kamu uyarısı paketi için P-fazı, olay konumu, dört farklı istasyon ve yetkili kapı alanları zorunludur. Sunucudaki P-fazı ve konum aşamaları henüz uygulanmadığı için otomatik siren zinciri operasyonel kabul edilmez.


## Güncel kullanıcı arayüzü sınırı (27 Aralık 2026)
- İstasyon Ağının dalga grafiği, istasyon haritası, canlı bağlantı ve örnek yaşı ekranları kullanıcıya açık değildir. Teknik veri yalnızca sunucu tarafında işlenir ve denetlenir.
- SeedLink taşıma bağlantısı/HELLO, ham paket, kalibrasyon, üç bileşen hizalaması ve beş saniye tazelik ayrı kabul kapılarıdır. Birinin geçmesi diğerlerinin geçtiğini göstermez.
- Node uygulamasının aynı canlı KO.MDUB akışında kalibre edilmiş ve hizalanmış E/N/Z penceresi ürettiği zorunlu CI testi geçmeden PR birleştirilmemelidir.
- En az 60 dakikalık beş saniye/istasyon sürekliliği testi gerçek dağıtım adayı üzerinde çalıştırılmadan uzun süreli canlılık iddiası yapılmamalıdır.
