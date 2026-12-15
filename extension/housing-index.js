const kaportaHousingIndex = (() => {
  const prefix = 'housing-index:';
  const format = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
  const expiry = 30 * 24 * 60 * 60 * 1000;
  const heading = 'satılık konut metrekare fiyatı';
  const regionPrefix = prefix + 'region:';
  const remotePrefix = prefix + 'feed:';
  const requested = new Map();
  const cooldownKey = 'housing-feed-retry-after';
  const detailPath = /^\/ilan\/emlak-konut-satilik-[^/]+-(\d+)\/detay\/?$/;

  function listingUrl(href) {
    try {
      const url = new URL(href);
      const id = detailPath.exec(url.pathname)?.[1];
      if (id && url.protocol === 'https:' && /^(?:www\.)?sahibinden\.com$/.test(url.hostname) &&
          !url.username && !url.password && !url.port) {
        return { id };
      }
    } catch { /* The record may not have a listing URL. */ }
    return null;
  }

  function compare(value, reference) {
    if (!(value > 0) || !(reference?.price > 0) || Date.now() - reference.savedAt > expiry) return null;
    const ratio = value / reference.price;
    return {
      label: ratio < .85 ? 'Ucuz' : ratio > 1.15 ? 'Pahalı' : 'Orta',
      description: (reference.source || 'Emlak Endeksi') + ' · ' + reference.period + ' · ' +
        format.format(reference.price) + ' TL/m² (±%15)'
    };
  }

  function regionKey(city, district) {
    const normalize = name => name?.trim().replace(/\s+/g, ' ').toLocaleLowerCase('tr');
    const place = [normalize(city), normalize(district)];
    return place.every(Boolean) ? regionPrefix + JSON.stringify(place) : '';
  }

  const months = 'ocak şubat mart nisan mayıs haziran temmuz ağustos eylül ekim kasım aralık'.split(' ');
  function periodNumber(reference) {
    const period = String(reference.period).trim().toLocaleLowerCase('tr');
    const iso = /^(20\d\d)-(0[1-9]|1[0-2])$/.exec(period);
    if (iso) return Number(iso[1]) * 12 + Number(iso[2]);
    const [month, year] = period.split(/\s+/);
    const index = months.indexOf(month);
    return index >= 0 && /^20\d\d$/.test(year) ? Number(year) * 12 + index + 1 : 0;
  }

  function referenceFor(read, listingId, region) {
    const validRegion = typeof region === 'string' && region.startsWith(regionPrefix);
    const references = [listingId && read(prefix + listingId), validRegion && read(region),
      validRegion && read(remotePrefix + region.slice(regionPrefix.length))];
    return references.filter(reference => reference && reference.price > 0 &&
      Number.isFinite(reference.savedAt) && Date.now() - reference.savedAt <= expiry)
      .sort((first, second) => periodNumber(second) - periodNumber(first) || second.savedAt - first.savedAt)[0];
  }

  async function refreshRegions(keys, read) {
    const now = Date.now();
    if (read(cooldownKey) > now) return;
    const regions = [];
    for (const key of new Set(keys)) {
      if (typeof key !== 'string' || !key.startsWith(regionPrefix) || requested.get(key) > now) continue;
      const suffix = key.slice(regionPrefix.length);
      if (read(remotePrefix + suffix)?.savedAt > now - 6 * 60 * 60 * 1000) continue;
      let place;
      try { place = JSON.parse(suffix); } catch { continue; }
      if (!Array.isArray(place) || place.length !== 2 ||
          !place.every(name => typeof name === 'string' && /^[\p{L}\p{M} .'-]{1,60}$/u.test(name))) continue;
      requested.set(key, now + 30 * 60 * 1000);
      regions.push(place);
      if (regions.length === 50) break;
    }
    if (!regions.length) return;
    try {
      const response = await chrome.runtime.sendMessage({ type: 'get-housing-index', regions });
      if (!Array.isArray(response?.rows)) {
        await chrome.storage.local.set({ [cooldownKey]: now + 30 * 60 * 1000 });
        return;
      }
      const allowed = new Set(regions.map(place => JSON.stringify(place)));
      const records = {};
      for (const item of response.rows) {
        const suffix = JSON.stringify(item?.place);
        if (!allowed.has(suffix) || !Number.isFinite(item.price) || item.price <= 0 ||
            !/^20\d{2}-(?:0[1-9]|1[0-2])$/.test(item.period) || typeof item.source !== 'string' || !item.source.trim()) continue;
        records[remotePrefix + suffix] = { price: item.price, period: item.period, source: item.source, savedAt: now };
      }
      if (Object.keys(records).length) await chrome.storage.local.set(records);
    } catch {
      // Existing reference values remain available during a network failure.
    }
  }

  function breadcrumbRegion() {
    const links = [...document.querySelectorAll('.search-result-bc a[href]')];
    for (const link of links) {
      const cityPath = link.pathname.replace(/\/$/, '');
      if (!/^\/satilik(?:-[^/]+)?\/[a-z]+$/.test(cityPath)) continue;
      const districtLink = links.find(candidate => {
        const districtPath = candidate.pathname.replace(/\/$/, '');
        return districtPath.startsWith(cityPath + '-') && !districtPath.slice(cityPath.length + 1).includes('/');
      });
      if (districtLink) return { city: link.textContent.trim(), district: districtLink.textContent.trim() };
    }
    return null;
  }

  function readCard(title) {
    const livePanel = title.closest('#realEstateIndexTab');
    const summary = livePanel?.querySelectorAll('.rei-summary-card');
    if (summary?.length) {
      for (const card of summary) {
        const result = parseAverage(card.innerText);
        if (result) return result;
      }
      return null;
    }
    for (let section = title.parentElement; section && section !== document.body; section = section.parentElement) {
      if (section.querySelector('.classifiedInfoList')) break;
      const text = section.innerText;
      if (!text || text.length > 12000) break;
      const result = parseAverage(text);
      if (result) return result;
    }
    return null;
  }

  function parseAverage(text) {
    const match = /((?:ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)\s+20\d{2})\s+ortalaması\s+(\d+(?:\.\d{3})*(?:,\d{1,2})?)\s*(?:tl|₺)(?:\s|$)/u.exec(text.toLocaleLowerCase('tr'));
    if (!match) return null;
    const period = match[1][0].toLocaleUpperCase('tr') + match[1].slice(1);
    return { period, price: Number(match[2].replaceAll('.', '').replace(',', '.')) };
  }

  const listingId = detailPath.exec(location.pathname)?.[1];
  if (listingId) {
    let nominalTL = true;
    let previous = '';
    let readTimer;
    function read() {
      readTimer = null;
      if (!nominalTL || !chrome.runtime?.id || detailPath.exec(location.pathname)?.[1] !== listingId) return;
      const scope = document.getElementById('realEstateIndexTab') || document;
      const title = [...scope.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"],strong')].find(element =>
        element.textContent.trim().toLocaleLowerCase('tr') === heading && element.getClientRects().length);
      const result = title && readCard(title);
      if (!result?.price) return;
      const region = breadcrumbRegion();
      const signature = result.period + '|' + result.price + '|' + JSON.stringify(region);
      if (signature === previous) return;
      previous = signature;
      const reference = { ...result, savedAt: Date.now() };
      const values = { [prefix + listingId]: reference };
      if (region) values[regionKey(region.city, region.district)] = reference;
      chrome.storage.local.set(values)
        .then(() => {
          let status = document.querySelector('#kp-index-status');
          if (!status) {
            status = document.createElement('p');
            status.id = 'kp-index-status';
            status.setAttribute('role', 'status');
            title.after(status);
          }
          status.textContent = 'SSahibinden endeksi kaydetti · ' + result.period + ' · ' +
            format.format(result.price) + ' TL/m²';
        })
        .catch(() => { if (previous === signature) previous = ''; });
    }
    function schedule() {
      if (readTimer || !nominalTL) return;
      readTimer = setTimeout(read, 50);
    }
    document.addEventListener('click', event => {
      if (!event.composedPath().some(node => node.id === 'realEstateIndexTab')) return;
      const values = ['TL', 'TL Reel Fiyat', 'TL Reel Fiyat Endeksi', 'USD', 'EUR'];
      const label = event.composedPath().map(node => node.textContent?.trim()).find(text => values.includes(text));
      if (!label) return;
      nominalTL = label === 'TL';
      if (nominalTL) schedule();
    }, true);
    new MutationObserver(records => {
      if (readTimer || !nominalTL) return;
      const panel = document.getElementById('realEstateIndexTab');
      if (records.some(({ target, type }) => {
        if (panel) return panel.contains(target) || target.contains(panel) ||
          target.parentElement?.closest('.search-result-bc');
        return type !== 'attributes' || target.matches('section, [role="tabpanel"], [id*="Index"]');
      })) schedule();
    }).observe(document.body, {
      subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ['hidden', 'aria-hidden', 'class', 'style']
    });
    read();
  }

  return { prefix, compare, listingUrl, regionKey, breadcrumbRegion, referenceFor, refreshRegions, cooldownKey };
})();
