# SSahibinden (Chrome Eklentisi)

Sahibinden.com araç ve konut ilanları için karşılaştırma ve yapay zekâ destekli değerlendirme sunan Chrome eklentisi.

Uzantı ve bağımsız veri servisi [MIT lisanslıdır](LICENSE). Uzantı doğrudan kaynak klasöründen çalışır. Derleme, geliştirici hesabı veya ortak API anahtarı gerekmez. [Kendi veri servisini çalıştır](service/README.md) · [Katkı rehberi](CONTRIBUTING.md)

## Özellikler
- **İlan kontrolü:** İlan detayında uzantı simgesine tıkla. Araçlarda kilometre ve kaporta, konutlarda net/brüt alan ve bina yaşı için açıklamadaki belirgin ifadeler teknik alanlarla karşılaştırılır. İşlem tarayıcıda çalışır, Gemini anahtarı gerekmez. Uyarıya tıklayarak farkları inceleyebilir ve satıcıya soracağın soruları kopyalayabilirsin. Otomatik mesaj gönderilmez. Bu kontrol her ifadeyi tanımaz ve ilanı doğrulamaz. Ayarlardan kapatabilirsin.
- **Kaporta önizleme:** Arama sonuçlarında ilan başlığının üzerine gelince kaporta şeması, renk göstergesi (`B / LB / D`) ve ağır hasar kaydını gösterir.
- **Konut karşılaştırması:** Satılık ve kiralık konutları yan yana gösterir. Satılık konutun brüt metrekare fiyatını, açılan ilanın **Emlak Endeksi** sekmesinden okunan TL ortalamasıyla karşılaştırır.
- **Videolu inceleme:** İlan detayında araç marka, model ve yılına göre eşleşen And Çetin YouTube incelemesini açar.
- **Yapay zekâ incelemesi ve gider tahmini:** İlan teknik alanlarını ve satıcı açıklamasını özetler; MTV, trafik sigortası, kasko ve yakıt için yıllık gider tahmini sunar.

## Adım Adım Kurulum (Chrome / Edge / Brave)

1. **İndir:** Bu sayfanın sağ üstündeki yeşil **`<> Code`** butonuna tıkla ve **`Download ZIP`** seçeneğiyle projeyi indir.
2. **Klasöre çıkar:** İndirdiğin `kaporta-onizleme-main.zip` dosyasına sağ tıkla ve **Tümünü Ayıkla (Extract All)** diyerek kalıcı bir klasöre çıkar (örneğin `Belgelerim\kaporta-onizleme`).
   > Kurulumdan sonra bu klasörü silme; tarayıcı eklentiyi bu klasörden çalıştırır.
3. **Uzantılar sayfasını aç:** Tarayıcının adres çubuğuna aşağıdakini yazıp Enter'a bas:
   - Chrome / Brave: `chrome://extensions`
   - Edge: `edge://extensions`
4. **Geliştirici modunu aç:** Sağ üstteki **Geliştirici modu (Developer mode)** anahtarını aç.
   > Sol üstte **Paketlenmemiş öğe yükle** butonu görünmezse sayfayı `F5` ile yenile veya Geliştirici modunu kapatıp tekrar aç.
5. **Eklentiyi yükle:** Sol üstteki **Paketlenmemiş öğe yükle (Load unpacked)** butonuna tıkla (**Uzantı paketle** değil).
6. **`extension` klasörünü seç:** Çıkardığın klasörün içindeki **`extension`** alt klasörünü (içinde `manifest.json` bulunan klasör) seçip **Klasör Seç** de.
   > Üst klasörü (`kaporta-onizleme-main`) veya `.zip` dosyasını seçersen *"Manifest dosyası eksik veya okunamıyor"* hatası alırsın. Mutlaka içindeki **`extension`** klasörünü seç.
7. **Kullan:** `sahibinden.com` otomobil/SUV arama sonuçlarında ilan başlıklarının üzerine gelerek kaporta önizlemesini, ilan detayında ise **Videolu incelemeyi gör** ve **Gemini ile incele** butonlarını kullanabilirsin.

## Güncelleme
1. Yeni sürümün ZIP dosyasını indirip mevcut klasörün üzerine çıkar.
2. `chrome://extensions` sayfasında **SSahibinden** kartındaki yenile simgesine tıkla.

## Otomatik ilçe endeksi

Cloudflare Worker, lisanslı bir sağlayıcı için `HOUSING_INDEX_FEED_URL` (HTTPS JSON) ve `HOUSING_INDEX_SOURCE` (ekranda gösterilecek kaynak adı) tanımlandığında toplu ilçe sorgularını yanıtlar. Sağlayıcı erişim belirteci gerekiyorsa `HOUSING_INDEX_FEED_TOKEN` Worker secret olarak eklenir.

Veri beslemesi `{"period":"YYYY-MM","unit":"TRY/gross-m2","rows":[{"city":"İl","district":"İlçe","price":12345}]}` yapısında aylık satılık konut referansı vermelidir. Uzantı yalnızca il ve ilçe adlarını gönderir. Sağlayıcı yapılandırılmadığında ilanlardan daha önce okunan referanslar kullanılabilir.

## Gemini kurulumu

Uzantı menüsünde **Gemini API anahtarı** bağlantısını aç. [Google AI Studio](https://aistudio.google.com/apikey) üzerinden kendi anahtarını oluşturup **Test et, kaydet ve etkinleştir** düğmesine bas. Test, ilan göndermeden model erişimini kontrol eder. Ardından ilana veya karşılaştırmaya dönüp işlemi tekrar başlat.

Anahtar yalnızca tarayıcı oturumunda tutulur ve ayarlardan silinebilir. Tarayıcı yeniden başlatıldığında veya uzantı yeniden yüklendiğinde tekrar girilmesi gerekir. Yapay zekâ işlemleri doğrudan Google'a gider. Seçilen ilan alanları ve araç incelemesinde satıcı açıklaması paylaşılır. Kullanıcının Google projesinin kota ve ücretleri geçerlidir. Ortak anahtara otomatik geçiş yoktur. Yıllık gider verileri ve konut endeksi ayrı servisleri kullanmaya devam eder.

## Lisans ve kapsam

Özgün proje kodunu [MIT lisansı](LICENSE) kapsamında kullanabilir, değiştirebilir ve dağıtabilirsin. Kopyalarında telif ve lisans bildirimini koru. Bu izin üçüncü tarafların marka, logo, ilan, video ve veri setleri üzerindeki haklarını kapsamaz. Proje bağımsızdır.

Depoda uzantının kaynak kodu ve isteğe bağlı yerel veri sunucusu bulunur. Üretim sunucusunun özel dağıtım dosyaları, anahtarları ve veri setleri depoda bulunmaz. Gemini için Google'a, video eşleştirmesi için andcetin.com'a ve oynatma için YouTube'a erişim gerekir. İlan özellikleri Sahibinden sayfalarına bağlıdır.

## Karşılaştırma ekranı · 0.3.0

Araç ve konut sekmelerinde **Referans seç** ile fiyat ve özellik farklarını görebilirsin. **Karar özeti** kayıtlı değerleri tarayıcıda karşılaştırır. Eksik tutarlar hesaba katılmaz. Araçlarda **Gider gir** alanına aylık bütçeni yazarsan fiyat ve 12 aylık giderin toplamı gösterilir. Konut çizimleri temsilidir.

Karşılaştırmaya kaydettiğin ilanı açtığında, ilan kontrolü etkinse tespit edilen kısa uyuşmazlıklar yerel kayda eklenir. İlanı listeden çıkardığında bu kayıtlar da silinir. Puanlama isteğe bağlıdır ve Gemini anahtarı gerektirir.
