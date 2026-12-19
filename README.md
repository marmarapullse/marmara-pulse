# Marmara Pulse

**Sakarya · Düzce · Bolu odaklı deprem bilgi ve araştırma platformu.**

Marmara Pulse, Marmara bölgesindeki katalog depremlerini harita üzerinde sunar; günlük gözlem özetinde Sakarya, Düzce ve Bolu'ya odaklanır. Sakarya zemin/bina araştırması, tarihsel Kuzey Anadolu Fay Zonu sekansları ve İznik çevresi istasyon araştırması ayrı modüllerdir.

## Yeni web arayüzü
- index.html — uygulama iskeleti ve erişilebilir navigasyon
- app.js — katalog akışı, harita, günlük gözlem özeti, isteğe bağlı doğrulanmış katalog bildirimleri
- app.css — koyu/açık tema ve mobil/masaüstü tasarım
- sw.js — PWA shell önbelleği; canlı API yanıtları önbelleğe alınmaz
- PROJECT_SCOPE_TR.md — ürün kapsamı, veri ilkeleri ve kaynaklar

## Sunucu ve veri katmanı
Node.js tabanlı server.js, AFAD, Kandilli ve EMSC katalog bağlantılarını, SSE katalog akışını ve health/source durumlarını sunar. İstasyon motoru, SeedLink, kalibrasyon ve FDSN modülleri araştırma altyapısı olarak depoda korunur.

## Bilimsel ve güvenlik sınırları
- Katalog depremi, ham sismik dalga biçimi ve doğrulanmış kamu uyarısı farklı veri türleridir.
- İstasyon handshake'i veri sayılmaz. Örnek zamanları, gecikme, örnekleme hızı ve alet yanıtı doğrulanmalıdır.
- İstasyon modülü bu arayüz sürümünde yapım aşamasındadır; kamuya açık dalga tetiklemesi veya erken uyarı üretmez.
- Bildirimler kullanıcı iznine bağlıdır ve yalnızca sunucunun çoklu kaynakla doğruladığı katalog olayı için uygulama oturumu açıkken çalışır. Web Push arka plan teslimatı bu sürümde yapılandırılmış değildir.
- Günlük kayıt sayısı fay gerilimi veya deprem tahmini değildir.
- Sakarya zemin/bina alanı araştırma arayüzüdür. Doğrulanmış mikrobölgeleme ve bina envanteri olmadan mahalle riski, hasar veya göçme hesabı gösterilmez.

## Yerel çalıştırma
1. Node.js 18+ kurun.
2. npm install
3. Gerekli ortam değişkenlerini güvenli biçimde ayarlayın.
4. npm start

## Kontroller
npm test — katalog normalizasyonu, istasyon/SeedLink motoru, sunucu ve yeni arayüz smoke testleri.

## Yayın notu
Yeni arayüz önce rebuild/2026-12-19-foundation dalında geliştirilir. Ana dal ve Render üretim servisi, açık yayın hedefi doğrulanmadan değiştirilmez.