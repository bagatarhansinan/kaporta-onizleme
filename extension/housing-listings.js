(() => {
  const marker = 'kp-housing-unit';
  const compareMarker = 'kp-housing-compare';
  const listingPattern = /^\/ilan\/emlak-konut-(satilik|kiralik)-([^-\/]+)-[^/]+-(\d+)\/detay\/?$/;
  const format = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
  const storage = chrome.storage.local;
  const selected = new Set();
  const listingLinks = 'a[href*="/ilan/emlak-konut-"]';
  const titleLinks = 'a.classifiedTitle[href], .searchResultsTitleValue a[href]';
  const normalize = text => text.toLocaleLowerCase('tr').replace(/[^\p{L}\p{N}²]/gu, '');

  function number(text) {
    const value = text.replace(/\s/g, '').match(/^(\d+(?:\.\d{3})*(?:,\d+)?)(?:TL|₺|m²|m2)?$/i)?.[1];
    return value ? Number(value.replaceAll('.', '').replace(',', '.')) : NaN;
  }

  function areaOf(cell) {
    if (!cell) return null;
    const text = [...cell.childNodes].filter(node => !node.classList?.contains(marker))
      .map(node => node.textContent).join('');
    const value = number(text);
    return value > 0 ? value : null;
  }

  function readTable(table) {
    const columns = new Map();
    let index = 0;
    const header = [...(table.tHead?.rows || table.rows)].find(row =>
      [...row.cells].some(cell => normalize(cell.textContent) === 'fiyat'));
    for (const cell of header?.cells || []) {
      const label = normalize(cell.textContent);
      if (/(?:m[²2]|metrekare)/.test(label)) {
        if (label.includes('net')) columns.set('net', index);
        if (label.includes('brüt')) columns.set('gross', index);
      }
      if (label === 'fiyat') columns.set('price', index);
      if (label === 'ililçe') columns.set('district', index);
      if (label === 'semtmahalle') columns.set('neighborhood', index);
      if (label === 'odasayısı') columns.set('rooms', index);
      index += cell.colSpan;
    }
    const listings = [];
    for (const body of table.tBodies) {
      for (const row of body.rows) {
        if (row.closest('table') !== table) continue;
        const link = [...row.querySelectorAll(listingLinks)].find(anchor => anchor.matches(titleLinks)) ||
          row.querySelector(listingLinks);
        const url = link && parseKaportaUrl(link.href);
        const match = url?.origin === location.origin && listingPattern.exec(url.pathname);
        if (!match) continue;
        const monthly = match[1] === 'kiralik';
        const netCell = row.cells[columns.get('net')];
        const grossCell = row.cells[columns.get('gross')];
        const netArea = areaOf(netCell);
        const grossArea = areaOf(grossCell);
        const useNet = monthly && netArea !== null;
        const cell = useNet ? netCell : grossCell || netCell;
        const basis = useNet ? 'Net' : 'Brüt';
        const price = row.cells[columns.get('price')] || row.querySelector('.searchResultsPriceValue');
        const neighborhood = row.cells[columns.get('neighborhood')];
        const district = row.cells[columns.get('district')] || neighborhood || row.querySelector('.searchResultsLocationValue');
        const area = useNet ? netArea : grossArea;
        const amount = price ? number(price.textContent) : NaN;
        const districtText = district?.innerText.trim().replace(/\s+/g, ' ') || '';
        const districtLine = neighborhood?.innerText.trim().split(/\n/)[0]?.trim();
        const locationKey = (neighborhood ? districtLine : districtText)?.toLocaleLowerCase('tr');
        const home = {
          title: link.textContent.trim() || 'Konut ilanı',
          type: monthly ? 'rent' : 'sale',
          url: url.origin + url.pathname,
          price: amount > 0 ? amount : null,
          area: netArea,
          grossArea,
          rooms: row.cells[columns.get('rooms')]?.textContent.trim() || '',
          location: districtText
        };
        listings.push({
          cell, link, basis, value: area > 0 && amount > 0 ? amount / area : null, monthly, id: match[3], home,
          group: !monthly && locationKey ? [match[2], locationKey].join('|') : ''
        });
      }
    }
    return listings;
  }

  function update() {
    const tables = new Set([...document.querySelectorAll(listingLinks)]
      .map(element => element.closest('table')).filter(Boolean));
    const listings = [...tables].flatMap(readTable);
    const groups = new Map();
    const active = new Set();
    for (const listing of listings) {
      if (!listing.group || !Number.isFinite(listing.value)) continue;
      if (!groups.has(listing.group)) groups.set(listing.group, new Map());
      groups.get(listing.group).set(listing.id, listing.value);
    }
    const medians = new Map();
    for (const [group, entries] of groups) {
      if (entries.size < 3) continue;
      const sorted = [...entries.values()].sort((a, b) => a - b);
      medians.set(group, (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2);
    }
    for (const { cell, link, basis, value, monthly, group, id, home } of listings) {
      if (cell) renderUnitPrice(cell, basis, value, monthly, medians.get(group), active);
      renderCompareButton(link, id, home, active);
    }
    for (const element of document.querySelectorAll('.' + marker + ', .' + compareMarker)) {
      if (!active.has(element)) element.remove();
    }
  }

  function renderUnitPrice(cell, basis, value, monthly, median, active) {
    const rating = !median || !Number.isFinite(value) ? '' : value < median * .85 ? 'Ucuz' : value > median * 1.15 ? 'Pahalı' : 'Normal';
    let element = cell.querySelector('.' + marker);
    if (!element) {
      element = document.createElement('div');
      element.className = marker;
      const label = document.createElement('span');
      label.className = 'kp-housing-price';
      const badge = document.createElement('span');
      badge.className = 'kp-housing-rating';
      element.append(label, badge);
      cell.append(element);
    }
    active.add(element);
    const label = element.querySelector('.kp-housing-price');
    const badge = element.querySelector('.kp-housing-rating');
    const text = Number.isFinite(value) ? basis + ' ' + format.format(value) + ' TL/m²' +
      (monthly ? '/ay' : '') : '';
    if (label.textContent !== text) label.textContent = text;
    label.hidden = !text;
    const assessment = rating || 'Yeterli emsal yok';
    if (badge.textContent !== assessment) badge.textContent = assessment;
    badge.hidden = monthly || !text;
    badge.dataset.rating = rating;
    element.title = monthly ? '' : rating
      ? 'Sayfadaki aynı ilçe ve türdeki satılık konutların brüt m² fiyatı medyanı: ' +
        format.format(median) + ' TL/m² (±%15).'
      : 'Fiyat etiketi için sayfada brüt alanı ve fiyatı görünen en az üç benzer satılık konut gerekir.';
  }

  function renderCompareButton(link, id, home, active) {
    let button = link.nextElementSibling;
    if (!button?.classList.contains(compareMarker)) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'kp-compare-add ' + compareMarker;
      link.after(button);
    }
    active.add(button);
    const key = 'housing:listing:' + id;
    const pressed = selected.has(key);
    const caption = pressed ? 'Listeden çıkar' : '+ Karşılaştır';
    if (button.textContent !== caption) button.textContent = caption;
    button.setAttribute('aria-pressed', String(pressed));
    button.onclick = async event => {
      event.stopPropagation();
      button.disabled = true;
      try {
        if (selected.has(key)) await storage.remove(key);
        else await storage.set({ [key]: home });
      } catch {
        button.textContent = 'Tekrar dene';
      } finally {
        button.disabled = false;
      }
    };
  }

  const table = document.querySelector('#searchResultsTable') ||
    [...document.querySelectorAll(listingLinks)].map(link => link.closest('table')).find(Boolean);
  if (!table) return;
  const changesSinceLoad = new Set();
  let loadingSelection = true;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, change] of Object.entries(changes)) {
      if (!key.startsWith('housing:listing:')) continue;
      if (loadingSelection) changesSinceLoad.add(key);
      if (change.newValue) selected.add(key);
      else selected.delete(key);
    }
    scheduleUpdate();
  });
  storage.get(null).then(records => {
    for (const key of Object.keys(records)) {
      if (key.startsWith('housing:listing:') && !changesSinceLoad.has(key)) selected.add(key);
    }
    scheduleUpdate();
  }).catch(() => {}).finally(() => {
    loadingSelection = false;
    changesSinceLoad.clear();
  });
  let frame;
  function scheduleUpdate() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(update);
  }
  update();
  new MutationObserver(records => {
    if (records.every(record => {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      return target?.closest('.' + marker + ', .' + compareMarker);
    })) return;
    scheduleUpdate();
  }).observe(table.parentElement, { childList: true, subtree: true, characterData: true });
})();
