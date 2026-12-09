const kaportaHousingIndex = (() => {
  const prefix = 'housing-index:';
  const format = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 0 });
  const expiry = 30 * 24 * 60 * 60 * 1000;
  const heading = 'satılık konut metrekare fiyatı';

  function compare(value, reference) {
    if (!(value > 0) || !(reference?.price > 0) || Date.now() - reference.savedAt > expiry) return null;
    const ratio = value / reference.price;
    return {
      label: ratio < .85 ? 'Ucuz' : ratio > 1.15 ? 'Pahalı' : 'Normal',
      description: 'Emlak Endeksi · ' + reference.period + ' · ' + format.format(reference.price) + ' TL/m² (±%15)'
    };
  }

  function readCard(title) {
    for (let section = title.parentElement; section && section !== document.body; section = section.parentElement) {
      if (section.querySelector('.classifiedInfoList')) break;
      const text = section.innerText;
      if (!text || text.length > 12000) break;
      const match = /((?:ocak|şubat|mart|nisan|mayıs|haziran|temmuz|ağustos|eylül|ekim|kasım|aralık)\s+20\d{2})\s+ortalaması\s+(\d+(?:\.\d{3})*(?:,\d{1,2})?)\s*(?:tl|₺)(?:\s|$)/u.exec(text.toLocaleLowerCase('tr'));
      if (!match) continue;
      const period = match[1][0].toLocaleUpperCase('tr') + match[1].slice(1);
      return { period, price: Number(match[2].replaceAll('.', '').replace(',', '.')) };
    }
    return null;
  }

  const listingId = /^\/ilan\/emlak-konut-satilik-[^/]+-(\d+)\/detay\/?$/.exec(location.pathname)?.[1];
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
        .catch(() => { if (previous === signature) previous = ''; });
    }
    function schedule() {
      clearTimeout(readTimer);
      readTimer = setTimeout(read, 50);
    }
    document.addEventListener('click', event => {
      const control = event.target.closest?.('button,a,[role="button"],label');
      const label = control?.textContent.trim();
      if (!['TL', 'TL Reel Fiyat', 'TL Reel Fiyat Endeksi', 'USD', 'EUR'].includes(label)) return;
      nominalTL = label === 'TL';
      if (nominalTL) schedule();
    }, true);
    new MutationObserver(schedule).observe(document.body, {
      subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: ['hidden', 'aria-hidden', 'class', 'style']
    });
    read();
  }

  return { prefix, compare };
})();
