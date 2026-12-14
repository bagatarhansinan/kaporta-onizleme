# Katkı rehberi

Depoyu çatalla, kendi dalında değişiklik yap ve bir çekme isteği aç. Değişikliğin amacını ve nasıl sınadığını belirt. Hata bildirimlerine tarayıcı sürümünü ve sorunu yeniden oluşturma adımlarını ekle. Gerçek ilan sahibinin bilgilerini, kişisel kayıtları veya API anahtarlarını paylaşma.

Uzantı için `extension` klasörünü paketlenmemiş olarak yükle. Depo kökünde PowerShell ile kontrolleri çalıştır.

```powershell
Get-ChildItem extension/*.js, service/*.mjs | ForEach-Object { node --check $_.FullName }
node --test service/server.test.mjs
git diff --check
```

Araç ve konut ilanlarında karşılaştırmayı, anahtarsız kullanımda Gemini kurulum ekranını ve değişen özellikleri dene. Dağıtım paketine yalnızca uzantı dosyalarını ekle. MIT lisans bildirimini dağıttığın kopyalarda koru.
