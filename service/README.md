# Kendi veri servisini çalıştır

Bu isteğe bağlı sunucu, uzantının yıllık gider ve ilçe endeksi isteklerini yerel JSON verisiyle yanıtlar. İlan toplamaz ve Gemini anahtarı istemez. Node.js 22 veya üstü yeterlidir.

1. Depo kökünden çalışırken aşağıdaki örneği `service/data.json` olarak kaydet. **Rakamlar test amaçlıdır.** Kendi kullanım iznin olan güncel değerlerle değiştir. Elinde olmayan bölümü (`rates` veya `index`) çıkar. Veri eksikse ilgili uç nokta 503 döndürür.
2. `node service/server.mjs` çalıştır. Sunucu yalnızca bu bilgisayardan erişilebilir. Veri değişince yeniden başlat.
3. `extension/reviews-worker.js` başındaki `DATA_SERVICE` değerini `http://127.0.0.1:8787` yap. `extension/manifest.json` içindeki `host_permissions` listesinde `https://arac-api.bagatarhan.com.tr/*` yerine `http://127.0.0.1/*` kullan. Bağımsız dağıtım için `update_url` ve `key` alanlarını kaldır. Kimlik değişirse eski uzantı kayıtları taşınmaz.
4. Uzantıyı yeniden yükle. `GET /rates` ile gider verileri, `POST /housing-index` ile istenen il ve ilçelerin brüt m² referansları alınır. Örnek istek gövdesi `{"regions":[["İzmir","Çiğli"]]}`.

```json
{
  "rates": {
    "updatedAt": "Test",
    "trafficInsurance": 10,
    "fuel": { "petrol": 2, "diesel": 3, "lpg": 1 }
  },
  "index": {
    "source": "Test",
    "period": "2026-01",
    "unit": "TRY/gross-m2",
    "rows": [{ "city": "İzmir", "district": "Çiğli", "price": 1 }]
  }
}
```

Sigorta yıllık TL, yakıt TL/litre, satılık konut fiyatı TL/brüt m² cinsindendir. Dosyaya gizli bilgi koyma. Gider bölümü istemciye doğrudan iletilir.
