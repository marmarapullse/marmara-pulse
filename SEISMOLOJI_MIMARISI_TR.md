# Marmara Pulse — bölgesel sismik veri mimarisi

## Kapsam
İstasyon verisi yalnızca **Sakarya, Düzce ve Bolu** için toplanır. Bölge dışındaki istasyonlar dalga işleme ve istasyon ekranına alınmaz. Katalog haritasının daha geniş Marmara kapsamı ayrı bir üründür.

İlk doğrulama listesi: KO.SAUV, KO.UVEZ, KO.BOLI, KO.GOYN, KO.MDUB, KO.YUVA, KO.RUZG ve KO.GERE. Envanter koordinatları ve örnekleme hızı, o an canlı paket geldiğini kanıtlamaz.

## Dünyadaki sistemlerden çıkarılan tasarım kararları

- **SeisComP 7.x**: gerçek zamanlı veri toplama, kalite kontrol, arşivleme, olay işleme ve ağ izleme için bütünleşik açık kaynak platform. Marmara Pulse'ın mevcut Node uygulamasını bir anda silip taşımak yerine, SeisComP'nin veri kalitesi ve işletim yaklaşımını örnek almak; ileride dış collector/processing hizmeti gerektiğinde SeisComP 7.x'i değerlendirmek daha güvenli.
- **SeedLink v4 + MiniSEED**: hâlâ yaygın gerçek zamanlı sismik aktarım protokolü. Protokol eskimiş olduğu için değil, doğru istasyon akışına ve yedek sağlayıcıya ulaşamadığımız için daha iyi veri alamıyoruz. İlk sürümde yalnızca KO istasyonları için tekil abonelikler kullanılacak.
- **ringserver**: SeedLink/DataLink/HTTP/WebSocket istemcilerine veri sunabilen halka tamponu ve arşiv köprüsü. Uzun süreli paket tamponlama ve kopma sonrası tamamlamayı ayrı bir collector olarak değerlendirmek için uygun; bir deprem istasyonu veya yeni veri kaynağı değildir.
- **CAPS**: kurumsal sağlayıcı tarafında gerçek zamanlı + arşiv veri toplama ve yeniden iletim altyapısı. İstasyon işletmecisi bu hizmeti sağlamıyorsa, istemci tarafında CAPS kurmak yeni bir dalga akışı yaratmaz.
- **ShakeAlert / Earthworm / ActiveMQ**: çoklu coğrafi veri merkezleri, yedek işleme zincirleri ve kurumsal veri bağlantıları. Kamuya açık, anonim ve sınırsız bir dalga API'si gibi düşünülmemeli.
- **NIED Hi-net / Japonya**: sürekli veri, GPS zaman damgası ve güvenilir kurumsal ağ üzerinden 7/24 merkeze aktarım. Gerçek kaliteyi protokol ismi değil, istasyon erişim hakkı, ağ sürekliliği, saat senkronizasyonu ve ölçülen veri boşlukları belirler.

## Canlı sağlayıcı sırası ve otomatik geçiş

Varsayılan SeedLink sırası:
1. ORFEUS Data Center public SeedLink WebSocket: `wss://eida.orfeus-eu.org:18000`
2. EarthScope SeedLink WebSocket: `wss://rtserve.earthscope.org/seedlink`

ORFEUS'un kendi canlı dalga sayfası, bu sunucunun yalnızca sunduğu istasyonları gösterdiğini ve gerçek zamanlı akış için WebSocket bağlantısı kullandığını açıklıyor. Marmara Pulse, her sağlayıcının `INFO STATIONS KO_*` cevabını alır, sonra sadece bölgesel allowlist'teki istasyonları ve tam StationXML yanıtı bulunan kanalları seçer. Hedef istasyon yoksa/abonelik başarısızsa diğer sağlayıcıya geçer. El sıkışma tamamlandığı halde 30 saniye gerçek, kalibre edilmiş dalga örneği gelmezse de o oturum kapatılarak sıradaki sağlayıcı denenir. Aktif kaynak ve geçiş sayısı sağlık API'sinde görünür.

Mevcut `SEEDLINK_URL` ayarı ilk sırada korunur ve diğer varsayılan sağlayıcılar yedek olarak eklenir. `SEEDLINK_URLS` virgülle ayrılmış özel sıralama verildiğinde varsayılanlar devre dışı kalır. Gerçek paket akışı görülmeden hiçbir sağlayıcıya “kesintisiz” etiketi verilmez.

## Marmara Pulse uygulama ilkeleri
1. SeedLink taşıma bağlantısı, protokol el sıkışması, gerçek MiniSEED paket, kalibrasyon ve son örnek zamanı ayrı sağlık sinyalleridir.
2. Yalnızca allowlist'teki sekiz KO istasyonu kabul edilir. İstasyon metaverisi aktif, canlı dalga akışı ise henüz doğrulanmamış olabilir.
3. Her istasyonda örnekleme hızı, son örnek zamanı, veri yaşı, upstream gecikmesi, sunucu işlem süresi ve ardışık örnek boşluğu ayrı gösterilir. 100 Hz, saniyede 100 örnektir; ağ gecikmesi değildir.
4. Dalga grafiği sadece gerçek, kalibre edilmiş SeedLink örneklerini çizer. Gecikmeli FDSN arşiv paketi varsa canlı grafiğe karıştırılmaz.
5. Bu modül araştırma ve kalite izleme içindir; P-fazı seçici, yerel doğrulama ve yanlış alarm/kaçırma testleri olmadan otomatik kamu uyarısı üretmez.

## Makine öğrenmesi yol haritası
PhaseNet/SeisBench, PhaseNeXt, SeismoDual ve SCMLPick gibi yöntemler P/S faz seçimi için araştırılmaya değer. Ancak 2026'daki bölgesel çalışma ve yayınlar da önceden eğitilmiş modellerin her bölgede aynı başarıyı göstermediğini vurguluyor. Önce Sakarya–Düzce–Bolu arşivinden uzman işaretli olaylar hazırlanmalı; eğitim ve test kümeleri ayrılmalı; sonuçlar elle işaretlenmiş AFAD/KRDAE varış zamanlarıyla karşılaştırılmalı. Model çıktısı, mevcut kataloğun yerine geçmemeli.

## 60 dakikalık istasyon dayanıklılık testi
`npm run test:station-soak` komutu `BASE_URL` değişkeni verilen dağıtımı 60 dakika boyunca her 5 saniyede sorgular. Her istasyon için gerçek örnek zamanının ilerlemesini, canlılık oranını, ölçülen gecikmeyi ve örnek süreklilik boşluklarını JSON raporuna yazar. Bu dosyanın eklenmesi testi çalıştırmış sayılmaz; gerçek rapor, komutun dağıtım üzerinde tamamlanmasından sonra elde edilir.

## Kaynak başlangıç noktaları
- SeisComP dokümantasyonu: https://docs.seiscomp.de/
- EarthScope SeedLink servisi: https://docs.earthscope.org/service/seedlink
- EarthScope ringserver: https://github.com/EarthScope/ringserver
- Gempa CAPS: https://www.gempa.de/products/caps/
- USGS ShakeAlert: https://www.usgs.gov/programs/earthquake-hazards/science/shakealert
- NIED Hi-net: https://www.hinet.bosai.go.jp/
- SeisBench: https://seisbench.readthedocs.io/
