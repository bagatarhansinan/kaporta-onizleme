# Katkı rehberi

Depoyu çatalla, kendi dalında değişiklik yap ve bir çekme isteği aç. Değişikliğin amacını ve nasıl sınadığını belirt. Hata bildirimlerine tarayıcı sürümünü ve sorunu yeniden oluşturma adımlarını ekle. Gerçek ilan sahibinin bilgilerini, kişisel kayıtları veya API anahtarlarını paylaşma.

Uzantı için `extension` klasörünü paketlenmemiş olarak yükle. Otomatik testler için Node.js 24 veya üstünü kullan. Test bağımlılıkları yalnızca `tests` klasörüne kurulur. Depo kökünde PowerShell ile kontrolleri çalıştır.

```powershell
npm ci --prefix tests --ignore-scripts
Get-ChildItem extension/*.js, service/*.mjs, tests/*.cjs | ForEach-Object { node --check $_.FullName }
node --test service/server.test.mjs tests/extension.test.cjs tests/worker.test.cjs
git diff --check
```

Araç ve konut ilanlarında karşılaştırmayı, anahtarsız kullanımda Gemini kurulum ekranını ve değişen özellikleri dene. Dağıtım paketine yalnızca uzantı dosyalarını ekle. MIT lisans bildirimini dağıttığın kopyalarda koru.
