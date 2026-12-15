(() => {
  const listing = /^\/ilan\/emlak-konut-(satilik|kiralik)-[^/]+-(\d+)\/detay\/?$/.exec(location.pathname);
  if (!listing) return;
  mountListingReview(heading => setupHousingReview(heading, listing));
})();

function readHousingFields(listing) {
  const names = new Map([
    ['m² (brüt)', 'Brüt alan'], ['brüt m²', 'Brüt alan'],
    ['m² (net)', 'Net alan'], ['net m²', 'Net alan'],
    ['oda sayısı', 'Oda sayısı'], ['bina yaşı', 'Bina yaşı'],
    ['bulunduğu kat', 'Kat'], ['kat sayısı', 'Kat sayısı'],
    ['ısıtma', 'Isıtma'], ['aidat (tl)', 'Aidat'], ['aidat', 'Aidat'],
    ['depozito', 'Depozito'], ['depozito (tl)', 'Depozito'],
    ['asansör', 'Asansör'], ['otopark', 'Otopark'], ['balkon', 'Balkon']
  ]);

  const fields = { 'İlan türü': listing[1] === 'kiralik' ? 'Kiralık' : 'Satılık' };
  for (const row of document.querySelectorAll('.classifiedInfoList li, .classifiedInfoList tr, .classifiedInfoList .classifiedInfoItem, .classifiedInfoList dt')) {
    const label = row.matches('dt') ? row : row.querySelector('strong, th, dt, td:first-child, label');
    if (!label) continue;
    const name = names.get(label.textContent.trim().replace(/\s*:\s*$/, '').toLocaleLowerCase('tr')
      .replace(/m2/g, 'm²').replace(/\s+/g, ' ').replace(/m²\s*\(/, 'm² ('));
    const value = ((row.matches('dt') && row.nextElementSibling?.matches('dd') ? row.nextElementSibling.textContent : null) ??
      row.querySelector('dd')?.textContent ??
      row.textContent.slice(row.textContent.indexOf(label.textContent) + label.textContent.length))
      .replace(/^\s*:?\s*/, '').replace(/\s+/g, ' ').trim();
    if (name && value && !/^(?:belirtilmemiş|bilgi yok|[-–—])$/i.test(value) && value.length <= 80) fields[name] = value;
  }
  const price = document.querySelector('.classifiedInfo h3, .classified-price-wrapper')?.textContent
    .match(/\d[\d.]*(?:,\d+)?\s*(?:TL|₺)/i)?.[0];
  if (price) fields.Fiyat = price;
  return fields;
}

function setupHousingReview(heading, listing) {
  const collectFields = () => readHousingFields(listing);
  const controls = document.createElement('div');
  controls.className = 'kp-review-controls';
  const storage = chrome.storage.local;
  const key = 'housing:listing:' + listing[2];
  const compare = document.createElement('button');
  compare.type = 'button';
  compare.textContent = '+ Karşılaştır';
  compare.setAttribute('aria-pressed', 'false');

  function detailValues() {
    const input = collectFields();
    const values = {};
    for (const [field, name] of Object.entries({
      rooms: 'Oda sayısı', age: 'Bina yaşı', floor: 'Kat', heating: 'Isıtma',
      balcony: 'Balkon', parking: 'Otopark', elevator: 'Asansör'
    })) {
      if (input[name]) values[field] = input[name];
    }
    for (const [field, name] of Object.entries({
      price: 'Fiyat', area: 'Net alan', grossArea: 'Brüt alan', dues: 'Aidat', deposit: 'Depozito'
    })) {
      const raw = input[name]?.match(/^\s*(\d+(?:\.\d{3})*(?:,\d+)?)(?:\s*(?:TL|₺|m²|m2))?\s*$/iu)?.[1];
      if (raw) values[field] = Number(raw.replaceAll('.', '').replace(',', '.'));
    }
    const region = listing[1] === 'satilik' && kaportaHousingIndex.breadcrumbRegion();
    if (region) values.indexRegion = kaportaHousingIndex.regionKey(region.city, region.district);
    return values;
  }

  function updateCompare(home) {
    compare.textContent = home ? 'Listeden çıkar' : '+ Karşılaştır';
    compare.setAttribute('aria-pressed', String(Boolean(home)));
  }

  storage.get(key).then(async entries => {
    const home = entries[key];
    updateCompare(home);
    if (!home) return;
    const missing = Object.entries(detailValues()).filter(([field]) => home[field] == null || home[field] === '');
    const check = kaportaSettings.disabled('checks') ? null : listingCheck.snapshot(collectFields());
    if (missing.length || JSON.stringify(check) !== JSON.stringify(home.check)) {
      await storage.set({ [key]: { ...home, check, ...Object.fromEntries(missing) } });
    }
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[key]) updateCompare(changes[key].newValue);
  });
  compare.addEventListener('click', async () => {
    compare.disabled = true;
    try {
      if ((await storage.get(key))[key]) {
        await storage.remove(key);
        updateCompare(null);
      } else {
        const home = {
          title: listingTitle(heading),
          type: listing[1] === 'kiralik' ? 'rent' : 'sale',
          url: location.origin + location.pathname,
          check: kaportaSettings.disabled('checks') ? null : listingCheck.snapshot(collectFields()),
          ...detailValues()
        };
        await storage.set({ [key]: home });
        updateCompare(home);
      }
    } catch {
      compare.textContent = chrome.runtime?.id ? 'Tekrar dene' : 'Sayfayı yenile';
    } finally {
      compare.disabled = false;
    }
  });
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'kp-ai-toggle';
  button.textContent = 'Gemini ile incele';
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', 'kp-housing-review');
  const panel = document.createElement('section');
  panel.className = 'kp-ai';
  panel.id = 'kp-housing-review';
  panel.hidden = true;
  panel.setAttribute('aria-live', 'polite');
  controls.append(compare, button);

  function addLine(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    panel.append(node);
  }

  let completed = false;
  button.addEventListener('click', async () => {
    panel.hidden = !panel.hidden;
    button.setAttribute('aria-expanded', String(!panel.hidden));
    button.textContent = panel.hidden ? 'Gemini ile incele' : 'Değerlendirmeyi kapat';
    if (panel.hidden || completed) return;

    panel.replaceChildren();
    addLine('h3', 'Yapay zekâ konut değerlendirmesi');
    button.disabled = true;
    try {
      const fields = collectFields();
      if (Object.keys(fields).length < 2) throw new Error('Değerlendirme için yeterli ilan bilgisi okunamadı.');
      addLine('p', 'İlan özellikleri değerlendiriliyor…');
      const result = await chrome.runtime.sendMessage({ type: 'gemini-housing-review', fields });
      if (!result?.review) throw new Error(result?.error || 'Değerlendirme servisine ulaşılamadı.');
      panel.lastElementChild.remove();
      for (const raw of result.review.split(/\r?\n/)) {
        const line = raw.trim();
        if (!line) continue;
        const isHeading = /^#{1,6}\s|^\*\*[^*]+\*\*:?$/.test(line);
        addLine(isHeading ? 'h4' : 'p', line.replace(/^#+\s*/, '').replace(/\*\*/g, ''));
      }
      completed = true;
    } catch (error) {
      panel.replaceChildren();
      addLine('h3', 'Yapay zekâ konut değerlendirmesi');
      addLine('p', chrome.runtime?.id ? error.message : 'Uzantı yeniden yüklendi. İlan sekmesini yenileyip tekrar dene.');
    } finally {
      button.disabled = false;
    }
  });
  return [controls, panel];
}
