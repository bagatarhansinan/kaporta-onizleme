const kaportaHousingIndex = (() => {
  const prefix = 'housing-index:';
  const format = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
  const expiry = 30 * 24 * 60 * 60 * 1000;
  const heading = 'satılık konut metrekare fiyatı';
  const readHash = '#ssahibinden-emlak-endeksi';
  const detailPath = /^\/ilan\/emlak-konut-satilik-[^/]+-(\d+)\/detay\/?$/;

  function listingUrl(href) {
    try {
      const url = new URL(href);
      const id = detailPath.exec(url.pathname)?.[1];
      if (id && url.protocol === 'https:' && /^(?:www\.)?sahibinden\.com$/.test(url.hostname) &&
          !url.username && !url.password && !url.port) {
        url.hash = readHash;
        return { id, href: url.href };
      }
    } catch { /* The record may not have a listing URL. */ }
    return null;
  }

  function compare(value, reference) {
    if (!(value > 0) || !(reference?.price > 0) || Date.now() - reference.savedAt > expiry) return null;
    const ratio = value / reference.price;
    return {
      label: ratio < .85 ? 'Ucuz' : ratio > 1.15 ? 'Pahalı' : 'Normal',
      description: 'Emlak Endeksi · ' + reference.period + ' · ' + format.format(reference.price) + ' TL/m² (±%15)'
    };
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
      if (!nominalTL) return;
      const title = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"],strong')].find(element =>
        element.getClientRects().length && element.textContent.trim().toLocaleLowerCase('tr') === heading);
      const result = title && readCard(title);
      if (!result?.price) return;
      const signature = result.period + '|' + result.price;
      if (signature === previous) return;
      previous = signature;
      chrome.storage.local.set({ [prefix + listingId]: { ...result, savedAt: Date.now() } })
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
      clearTimeout(readTimer);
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
    new MutationObserver(schedule).observe(document.body, {
      subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ['hidden', 'aria-hidden', 'class', 'style']
    });
    function openIndex() {
      if (location.hash === readHash) document.querySelector('#realEstateTab')?.click();
    }
    window.addEventListener('hashchange', openIndex);
    openIndex();
    read();
  }

  return { prefix, compare, listingUrl };
})();
