const comparisonFields = (() => {
  const aliases = {
    'Yıl': ['Model Yılı', 'Model Yıl'],
    'Fiyat': [],
    'KM': ['Kilometre', 'Kilometresi', 'Araç KM', 'Km Bilgisi'],
    'Yakıt Tipi': ['Yakıt', 'Yakıt Türü'],
    'Vites': ['Vites Tipi', 'Şanzıman'],
    'Ağır Hasar Kayıtlı': ['Ağır Hasar Kaydı', 'Ağır Hasar Kayıtlı mı', 'Ağır Hasar Kaydı Var mı'],
    'Servis Garantisi': ['Servis Garantili', 'Yetkili Servis Garantisi'],
    'Garanti': ['Garantili', 'Garanti Durumu'],
    'Kaporta': []
  };
  const normalize = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i').replace(/[^a-z0-9]/g, '');
  const names = Object.keys(aliases);
  const lookup = new Map(names.flatMap(name => [name, ...aliases[name]].map(alias => [normalize(alias), name])));
  function collect(doc, row) {
    const fields = {};
    function add(label, text) {
      const name = lookup.get(normalize(label));
      const value = text?.replace(/\s+/g, ' ').replace(/^\s*:\s*/, '').trim();
      if (name && value && value !== '-') fields[name] = value;
    }
    if (row) {
      let index = 0;
      const headers = row.closest('table')?.querySelectorAll('thead tr:last-child > *') || [];
      for (const th of headers) {
        add(th.textContent.trim(), row.cells[index]?.textContent);
        index += th.colSpan || 1;
      }
    }
    if (!doc) return fields;
    for (const item of doc.querySelectorAll('.classifiedInfoList li, .classifiedInfoList tr')) {
      const label = item.querySelector('strong, th, td:first-child, label');
      if (!label) continue;
      const text = item.textContent;
      add(label.textContent, text.slice(text.indexOf(label.textContent) + label.textContent.length));
    }
    const price = doc.querySelector('.classifiedInfo h3, .classified-price-wrapper')?.textContent.match(/[\d.]+(?:,\d+)?\s*TL/i);
    if (price) fields.Fiyat = price[0];
    const parts = vehicleDiagram.readDetails(doc).parts;
    if (parts.size) fields.Kaporta = [...parts].map(([part,status]) => part + ' · ' + status[1]).join('\n');
    return fields;
  }
  return { names, collect };
})();
