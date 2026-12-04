const comparisonFields = (() => {
  const aliases = {
    'Yıl': ['Model Yılı', 'Model Yıl'],
    'Marka': [],
    'Seri': [],
    'Model': [],
    'Fiyat': [],
    'KM': ['Kilometre', 'Kilometresi', 'Araç KM', 'Km Bilgisi'],
    'Yakıt Tipi': ['Yakıt', 'Yakıt Türü', 'Yakıt / Motor Tipi'],
    'Vites': ['Vites Tipi', 'Şanzıman'],
    'Motor Gücü': ['Motor Gücü (HP)', 'Motor Gücü (BG)'],
    'Motor Hacmi': ['Motor Hacmi (cc)', 'Silindir Hacmi'],
    'Çekiş': ['Çekiş Tipi'],
    'Kimden': ['Satıcı Tipi'],
    'Ağır Hasar Kayıtlı': ['Ağır Hasar Kaydı', 'Ağır Hasar Kayıtlı mı', 'Ağır Hasar Kaydı Var mı'],
    'Servis Garantisi': ['Servis Garantili', 'Yetkili Servis Garantisi'],
    'Garanti': ['Garantili', 'Garanti Durumu'],
    'Kaporta': []
  };
  const normalize = text => text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i').replace(/[^a-z0-9]/g, '');
  const names = Object.keys(aliases);
  const lookup = new Map(names.flatMap(name => [name, ...aliases[name]].map(alias => [normalize(alias), name])));
  function collect(doc, row, { includeDiagram = true } = {}) {
    const fields = {};
    function add(label, text) {
      const name = lookup.get(normalize(label));
      const value = text?.replace(/\s+/g, ' ').replace(/^\s*:\s*/, '').trim();
      if (!name || !value || /^(?:[-–—]|belirtilmemiş|bilgi yok)$/i.test(value)) return;
      if (name === 'Yıl' && !/^(?:19|20)\d{2}$/.test(value)) return;
      if (name === 'KM' && !/^\d[\d., ]*(?:km)?$/i.test(value)) return;
      fields[name] = value;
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
    // Detail layouts use different container classes. Locate the facts block
    // from the listing-number label and read label/value siblings within it.
    const candidates = doc.querySelectorAll('strong, th, dt, label, span, b, div, td');
    for (const candidate of candidates) {
      if (candidate.childElementCount || normalize(candidate.textContent) !== 'ilanno') continue;
      let block = candidate.parentElement;
      while (block && block !== doc.body && block.textContent.length < 18000) {
        const text = block.textContent;
        if (/Marka/i.test(text) && /Model/i.test(text) && /Vites|Yakıt/i.test(text)) break;
        block = block.parentElement;
      }
      if (!block || block === doc.body || block.textContent.length >= 18000) continue;
      for (const label of block.querySelectorAll('*')) {
        if (label.childElementCount || !lookup.has(normalize(label.textContent))) continue;
        let node = label;
        while (node && node !== block) {
          let sibling = node.nextSibling;
          while (sibling && !sibling.textContent.trim().replace(/^:$/, '')) sibling = sibling.nextSibling;
          if (sibling) {
            add(label.textContent, sibling.textContent);
            break;
          }
          node = node.parentElement;
        }
      }
      break;
    }
    for (const item of doc.querySelectorAll('.classifiedInfoList li, .classifiedInfoList tr, .classifiedInfo li, .classifiedInfo tr')) {
      const label = item.querySelector('strong, th, td:first-child, label') || item.firstElementChild;
      if (!label) continue;
      const text = item.textContent;
      add(label.textContent, text.slice(text.indexOf(label.textContent) + label.textContent.length));
    }
    if (doc.defaultView && doc.body) {
      const lines = doc.body.innerText.split(/\n/).map(line => line.trim()).filter(Boolean);
      const start = lines.findIndex(line => normalize(line) === 'ilanno');
      if (start >= 0) {
        for (let i = start + 1; i < Math.min(lines.length - 1, start + 100); i++) {
          if (/^(Takas|İlan ile İlgili Şikayetim Var|İlan Detayları)$/i.test(lines[i])) break;
          if (lookup.has(normalize(lines[i])) && !lookup.has(normalize(lines[i + 1]))) {
            add(lines[i], lines[i + 1]);
          }
        }
      }
    }
    const price = doc.querySelector('.classifiedInfo h3, .classified-price-wrapper')?.textContent.match(/[\d.]+(?:,\d+)?\s*TL/i);
    if (price) fields.Fiyat = price[0];
    if (!includeDiagram) return fields;
    const parts = vehicleDiagram.readDetails(doc).parts;
    if (parts.size) fields.Kaporta = [...parts].map(([part,status]) => part + ' · ' + status[1]).join('\n');
    return fields;
  }
  function hasDetails(fields = {}) {
    const required = ['Yıl', 'Marka', 'Seri', 'Model', 'KM', 'Vites', 'Yakıt Tipi',
      'Motor Gücü', 'Motor Hacmi', 'Çekiş', 'Kimden', 'Ağır Hasar Kayıtlı'];
    return required.every(name => fields?.[name]) && Boolean(fields['Servis Garantisi'] || fields.Garanti);
  }
  async function fetchDetail(href) {
    const response = await fetch(href, {
      credentials: 'include',
      redirect: 'error',
      signal: AbortSignal.timeout(8000)
    });
    if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) {
      throw new Error('İlan detayı okunamadı.');
    }
    return new DOMParser().parseFromString(await response.text(), 'text/html');
  }
  return { names, collect, hasDetails, fetchDetail };
})();
