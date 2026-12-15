(function initHousingListings() {
  if (location.pathname.startsWith('/ilan/')) return;
  const marker = 'kp-housing-unit';
  const compareMarker = 'kp-housing-compare';
  const listingPattern = /^\/ilan\/emlak-konut-(satilik|kiralik)-([^-\/]+)-[^/]+-(\d+)\/detay\/?$/;
  const format = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
  const storage = chrome.storage.local;
  const selected = new Set();
  const references = new Map();
  const indexPrefix = kaportaHousingIndex.prefix;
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
    const breadcrumb = kaportaHousingIndex.breadcrumbRegion();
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
        const place = district?.innerText.trim().split(/\s*\/\s*|\n+/).map(part => part.trim()).filter(Boolean) || [];
        const region = !monthly && place.length >= 2 && !neighborhood
          ? kaportaHousingIndex.regionKey(place[0], place[1])
          : !monthly && neighborhood && breadcrumb &&
            kaportaHousingIndex.regionKey(breadcrumb.city, place[0]) ===
              kaportaHousingIndex.regionKey(breadcrumb.city, breadcrumb.district)
            ? kaportaHousingIndex.regionKey(breadcrumb.city, breadcrumb.district) : '';
        const home = {
          title: link.textContent.trim() || 'Konut ilanı',
          type: monthly ? 'rent' : 'sale',
          url: url.origin + url.pathname,
          price: amount > 0 ? amount : null,
          area: netArea,
          grossArea,
          rooms: row.cells[columns.get('rooms')]?.textContent.trim() || '',
          location: districtText,
          indexRegion: region
        };
        listings.push({
          cell, link, basis, value: area > 0 && amount > 0 ? amount / area : null, monthly, id: match[3], home
        });
      }
    }
    return listings;
  }

  function update() {
    const tables = new Set([...document.querySelectorAll(listingLinks)]
      .map(element => element.closest('table')).filter(Boolean));
    const listings = [...tables].flatMap(readTable);
    const active = new Set();
    for (const { cell, link, basis, value, monthly, id, home } of listings) {
      const comparison = monthly ? null : kaportaHousingIndex.compare(value,
        kaportaHousingIndex.referenceFor(key => references.get(key), id, home.indexRegion));
      if (cell) renderUnitPrice(cell, basis, value, monthly, comparison, active);
      renderCompareButton(link, id, home, active);
    }
    for (const element of document.querySelectorAll('.' + marker + ', .' + compareMarker)) {
      if (!active.has(element)) element.remove();
    }
    if (!loadingSelection) {
      kaportaHousingIndex.refreshRegions(listings.map(({ home }) => home.indexRegion), key => references.get(key));
    }
  }

  function renderUnitPrice(cell, basis, value, monthly, comparison, active) {
    const rating = comparison?.label || '';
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
    if (badge.textContent !== rating) badge.textContent = rating;
    badge.hidden = monthly || !rating;
    badge.dataset.rating = rating;
    element.title = monthly ? '' : comparison?.description ||
      'Bu ilanın Emlak Endeksi sekmesini açıp TL cinsinden aylık ortalamayı görüntüle.';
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
  if (!table) {
    const observer = new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node.nodeType !== 1 || !(node.matches(listingLinks) || node.querySelector(listingLinks))) continue;
        if (!document.querySelector('table ' + listingLinks)) continue;
        observer.disconnect();
        initHousingListings();
        return;
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => observer.disconnect(), 30000);
    return;
  }
  const changesSinceLoad = new Set();
  let loadingSelection = true;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !Object.keys(changes).some(key => key.startsWith(indexPrefix) ||
        key.startsWith('housing:listing:') || key === kaportaHousingIndex.cooldownKey)) return;
    for (const [key, change] of Object.entries(changes)) {
      if (key.startsWith(indexPrefix) || key === kaportaHousingIndex.cooldownKey) {
        if (loadingSelection) changesSinceLoad.add(key);
        if (change.newValue) references.set(key, change.newValue);
        else references.delete(key);
        continue;
      }
      if (!key.startsWith('housing:listing:')) continue;
      if (loadingSelection) changesSinceLoad.add(key);
      if (change.newValue) selected.add(key);
      else selected.delete(key);
    }
    scheduleUpdate();
  });
  storage.get(null).then(records => {
    for (const [key, value] of Object.entries(records)) {
      if (changesSinceLoad.has(key)) continue;
      if (key.startsWith('housing:listing:')) selected.add(key);
      if (key.startsWith(indexPrefix) || key === kaportaHousingIndex.cooldownKey) references.set(key, value);
    }
    scheduleUpdate();
  }).catch(() => {}).finally(() => {
    loadingSelection = false;
    changesSinceLoad.clear();
  });
  let updateTimer;
  function scheduleUpdate() {
    if (updateTimer) return;
    updateTimer = setTimeout(() => {
      updateTimer = null;
      update();
    }, 50);
  }
  scheduleUpdate();
  new MutationObserver(records => {
    if (records.every(record => {
      const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
      if (target?.closest('.' + marker + ', .' + compareMarker)) return true;
      return record.type === 'childList' && !record.removedNodes.length &&
        [...record.addedNodes].every(node => node.classList?.contains(marker) || node.classList?.contains(compareMarker));
    })) return;
    scheduleUpdate();
  }).observe(table.parentElement, { childList: true, subtree: true, characterData: true });
})();
