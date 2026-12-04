(() => {
  if (!/^\/ilan\/vasita-(otomobil|arazi-suv-pickup)-[^/]+\/detay\/?$/.test(location.pathname)) return;
  const heading = document.querySelector('.classifiedDetailTitle h1, .classifiedDetailTitle');
  if (!heading) return;

  let listingFields = {};
  function field(name) {
    if (listingFields[name]) return listingFields[name];
    const rows = document.querySelectorAll('.classifiedInfoList li, .classifiedInfoList tr');
    for (const row of rows) {
      const label = row.querySelector('strong, th');
      if (label?.textContent.replace(/:/g, '').trim() !== name) continue;
      return (label.matches('th') ? row.querySelector('td')?.textContent.trim() : '') ||
        row.textContent.slice(row.textContent.indexOf(label.textContent) + label.textContent.length)
          .replace(/^\s*:/, '').trim();
    }
    return '';
  }

  function decodeSegment(segment) {
    try {
      return decodeURIComponent(segment);
    } catch {
      return segment;
    }
  }

  function categoryVehicle() {
    const links = document.querySelectorAll('.category-path a[href], .breadcrumb a[href], #breadCrumb a[href], a[itemprop="item"][href]');
    let vehicle = {};
    let depth = 0;
    for (const link of links) {
      const url = URL.parse(link.href, location.href);
      if (!url || url.origin !== location.origin) continue;
      const segments = url.pathname.split('/').filter(Boolean);
      const category = segments.findIndex(part => /^(otomobil|arazi-suv-pickup)$/.test(part));
      if (category < 0) continue;
      const path = segments.slice(category + 1);
      if (!path.length || path.length < depth) continue;
      depth = path.length;
      vehicle = {
        brand: decodeSegment(path[0]).replace(/-/g, ' '),
        model: path.length >= 2 ? link.textContent.trim() ||
          decodeSegment(path.at(-1)).replace(/-/g, ' ') : ''
      };
    }
    return vehicle;
  }

  const controls = document.createElement('div');
  controls.className = 'kp-review-controls';
  const button = document.createElement('button');
  button.type = 'button';
  button.classList.add('kp-video-toggle');
  button.textContent = 'Videolu incelemeyi gör';
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  const yearInput = document.createElement('input');
  yearInput.type = 'text';
  yearInput.inputMode = 'numeric';
  yearInput.maxLength = 4;
  yearInput.size = 5;
  yearInput.placeholder = 'Yıl';
  yearInput.setAttribute('aria-label', 'Aracın model yılı');
  yearInput.hidden = true;
  controls.append(button, yearInput, status);
  heading.after(controls);

  const aiButton = document.createElement('button');
  aiButton.type = 'button';
  aiButton.classList.add('kp-ai-toggle');
  aiButton.textContent = 'Yapay zekâ ile yorumla';
  button.after(aiButton);
  const aiPanel = document.createElement('section');
  aiPanel.className = 'kp-ai';
  aiPanel.hidden = true;
  controls.after(aiPanel);
  aiPanel.setAttribute('aria-live', 'polite');
  aiPanel.id = 'kp-gemini-result';
  aiButton.setAttribute('aria-controls', aiPanel.id);
  aiButton.setAttribute('aria-expanded', 'false');
  let completed = false;

  function addLine(tag, value) {
    const line = document.createElement(tag);
    line.textContent = value;
    aiPanel.append(line);
    return line;
  }

  function displayReview(review) {
    const lines = review.replace(/\*\*([^*\n]{1,90}:)\*\*/g, '\n#$1\n')
      .replace(/(?:^|\s)(\d+[.)])\s+/g, '\n$1 ')
      .replace(/\s+\*\s+/g, '\n• ').split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      const heading = /^#|^\*\*[^*]+\*\*:?$/.test(line);
      addLine(heading ? 'h4' : 'p', line.replace(/^#+\s*/, '').replace(/\*\*/g, '')
        .replace(/^[-*]\s+/, '• '));
    }
  }

  function parseEngineCc(electric) {
    if (electric) return { cc: 0, source: '' };
    const raw = field('Motor Hacmi').replace(/(\d)\.(?=\d{3}\b)/g, '$1').trim();
    const rangeMatch = raw.match(/(\d{3,5})\s*[-–]\s*(\d{3,5})/);
    if (rangeMatch) return { cc: Number(rangeMatch[2]), source: 'aralık üst sınırı' };
    const singleMatch = raw.match(/(\d{3,5})\s*(?:cm[³3]|cc)?/i);
    if (singleMatch) return { cc: Number(singleMatch[1]), source: 'ilan beyanı' };
    const literMatch = raw.match(/\b([0-6][.,]\d)\b/);
    if (literMatch) return { cc: Math.round(Number(literMatch[1].replace(',', '.')) * 1000), source: 'ilan beyanı' };
    const modelText = [field('Seri'), field('Model'), (heading.querySelector('h1') || heading).textContent].join(' ');
    const modelLiter = modelText.match(/\b([0-5][.,]\d)\b/);
    if (modelLiter) return { cc: Math.round(Number(modelLiter[1].replace(',', '.')) * 1000), source: 'model adından tahmin' };
    return { cc: 0, source: '' };
  }

  aiButton.addEventListener('click', async () => {
    aiPanel.hidden = !aiPanel.hidden;
    aiButton.setAttribute('aria-expanded', String(!aiPanel.hidden));
    aiButton.textContent = aiPanel.hidden ? 'Yapay zekâ ile yorumla' : 'Yorumu kapat';
    if (aiPanel.hidden || completed) return;
    aiButton.disabled = true;
    aiPanel.replaceChildren();
    addLine('h3', 'Gemini araç incelemesi');
    const loadingLine = addLine('p', 'İlan bilgileri değerlendiriliyor…');
    try {
      listingFields = comparisonFields.collect(document, null, { includeDiagram: false });
      const facts = ['Marka', 'Seri', 'Model', 'Yıl', 'KM', 'Motor Hacmi', 'Yakıt Tipi', 'Vites', 'Ağır Hasar Kayıtlı']
        .map(key => [key, field(key)]).filter(([, value]) => value)
        .map(([key, value]) => key + ': ' + value);
      const damage = document.querySelector('.car-damage-info-list')?.innerText.trim();
      if (damage) facts.push('Kaporta beyanı: ' + damage.slice(0, 1500));
      const descriptionNode = document.querySelector('#classifiedDescription') ||
        document.querySelector('.classifiedDescription, [itemprop="description"]:not(meta)');
      const description = (descriptionNode?.innerText || descriptionNode?.textContent || '')
        .replace(/\s+/g, ' ').trim()
        .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[e-posta]')
        .replace(/(?:\+?90[\s.-]*)?0?\(?5\d{2}\)?[\s.-]*\d{3}[\s.-]*\d{2}[\s.-]*\d{2}\b/g, '[telefon]');
      facts.unshift('İlan başlığı: ' + (heading.querySelector('h1') || heading).textContent.trim());
      const summaryInput = facts.join('\n').slice(0, 3500) + '\nSatıcı açıklaması: ' +
        (description.slice(0, 4000) || 'Okunamadı.') +
        (description.length > 4000 ? ' [Açıklama kısaltıldı.]' : '');
      const [result, ratesReply] = await Promise.all([
        chrome.runtime.sendMessage({ type: 'gemini-review', facts: summaryInput }),
        chrome.runtime.sendMessage({ type: 'get-rates' }).catch(() => ({ rates: null }))
      ]);
      loadingLine.remove();
      if (!result?.review) throw new Error(result?.error || 'İnceleme servisine ulaşılamadı.');
      displayReview(result.review);
      showAnnualCosts(ratesReply?.rates || null);
      if (Number.isInteger(result.remaining)) addLine('footer', 'Kalan günlük hak: ' + result.remaining);
      completed = true;
    } catch (error) {
      aiPanel.replaceChildren();
      addLine('h3', 'Gemini araç incelemesi');
      addLine('p', chrome.runtime?.id
        ? (error?.message || 'İnceleme tamamlanamadı. Tekrar dene.')
        : 'Uzantı yeniden yüklendi. Bu ilan sekmesini yenileyip tekrar dene.');
    } finally {
      aiButton.disabled = false;
    }
  });

  function showAnnualCosts(remoteRates) {
    const tariffYear = 2026;
    const rates = remoteRates || {
      year: 2026,
      updatedAt: 'Kasım 2026 · kayıtlı referans',
      trafficInsurance: 19893,
      fuel: { petrol: 68.4, diesel: 84.6, lpg: 50.7 }
    };
    const money = n => Math.round(n).toLocaleString('tr-TR') + ' TL';
    const range = ([a, b]) => a === b ? money(a) : money(a) + ' – ' + money(b);
    const year = Number(field('Yıl') || field('Model Yılı'));
    const fuel = field('Yakıt Tipi').toLocaleLowerCase('tr');
    const petrol = fuel.includes('benzin'), diesel = fuel.includes('dizel');
    const lpg = fuel.includes('lpg');
    const electric = fuel === 'elektrik' || fuel === 'elektrikli';
    const { cc, source: ccSource } = parseEngineCc(electric);
    // GİB 2026: pre-2018 tariff, then minimum and maximum acquisition-value bands.
    const bands = [
      [1300,[5750,4010,2238,1689,593],[5750,4010,2238,1689,593],[6902,4807,2693,2032,706]],
      [1600,[10016,7510,4354,3077,1181],[10016,7510,4354,3077,1181],[12028,9012,5220,3685,1408]],
      [1800,[17705,13829,8145,4957,1917],[19472,15226,8948,5458,2113],[21251,16600,9775,5964,2307]],
      [2000,[27898,21478,12624,7510,2958],[30679,23625,13886,8264,3248],[33474,25784,15147,9012,3547]],
      [2500,[41840,30372,18977,11333,4479],[46027,33413,20874,12465,4930],[50217,36448,22768,13606,5378]],
      [3000,[58347,50754,31704,17044,6255],[64175,55837,34878,18758,6875],[70018,60905,38053,20466,7503]],
      [3500,[88859,79955,48158,24031,8813],[97744,87954,52976,26443,9684],[106641,95940,57791,28839,10578]],
      [4000,[139721,120647,71048,31704,12624],[153684,132712,78152,34878,13886],[167671,144770,85271,38053,15147]],
      [Infinity,[228681,171485,101555,45632,17705],[251554,188627,111714,50206,19472],[274415,205781,121873,54769,21251]]
    ];
    const age = tariffYear - year + 1;
    const column = [3, 6, 11, 15, Infinity].findIndex(limit => age <= limit);
    const band = bands.find(([max]) => cc <= max);
    const mtv = cc && year >= 1900 && age >= 1 && !electric && /vasita-otomobil-/.test(location.pathname)
      ? (year < 2018 ? [band[1][column], band[1][column]] : [band[2][column], band[3][column]]) : null;
    const priceText = document.querySelector('.classifiedInfo h3, .classified-price-wrapper')?.textContent || '';
    const price = Number(priceText.match(/([\d.]+)(?:,\d+)?\s*TL/i)?.[1].replaceAll('.', '') || 0);
    const insurance = rates.trafficInsurance;
    const casco = price * 0.02;
    const reported = field('Ortalama Yakıt Tüketimi').trim().match(/^(\d{1,2}(?:[.,]\d+)?)\s*(?:lt?|litre)?(?:\s*\/\s*100\s*km)?$/i);
    const reportedRate = reported ? Number(reported[1].replace(',', '.')) : 0;
    const consumption = (petrol || diesel || lpg) && reportedRate > 0 ? reportedRate :
      lpg ? 10 : diesel ? 6 : petrol ? 7.5 : 0;
    const unitPrice = lpg ? rates.fuel.lpg : diesel ? rates.fuel.diesel : rates.fuel.petrol;
    const liters = consumption * 150;
    const fuelCost = liters * unitPrice;
    addLine('h4', 'Yıllık gider tahmini');
    addLine('p', 'MTV: ' + (mtv ? `${range(mtv)} (ilk tescil model yılı varsayımı, ${cc} cc · ${ccSource}, GİB 2026 tarifesi).` :
      'Ruhsattaki araç sınıfı, ilk tescil ve motor bilgileriyle hesaplanmalı.'));
    addLine('p', `Trafik sigortası: ${money(insurance)} · İstanbul, 4. basamak otomobil tavan primi (${rates.updatedAt}).`);
    addLine('p', 'Kasko: ' + (casco ? money(casco) + ' · bütçe varsayımı: ilan fiyatının %2’si; kişisel teklif değişebilir.' :
      'Araç fiyatı okunamadı; kişisel teklif gerekli.'));
    addLine('p', 'Yakıt: ' + (consumption ? consumption.toLocaleString('tr-TR') + ' L/100 km (' +
      (reportedRate ? 'ilan beyanı' : 'yakıt türüne göre varsayım') + '), 15.000 km/yıl ≈ ' +
      liters.toLocaleString('tr-TR') + ' L · ' + unitPrice.toLocaleString('tr-TR') + ' TL/L ≈ ' + money(fuelCost) + `/yıl (${rates.updatedAt}).` :
      electric ? 'Şarj tarifesi ve kWh/100 km tüketimi gerekli.' : 'Yakıt türü için tüketim verisi gerekli.'));
    const subtotal = insurance + casco + fuelCost;
    addLine('p', (mtv && casco && fuelCost ? 'Dört kalemin yıllık toplamı: ' : 'Hesaplanabilen kalemlerin yıllık toplamı: ') +
      range((mtv || [0, 0]).map(value => value + subtotal)));
  }

  let player;
  button.addEventListener('click', async () => {
    if (player) {
      player.remove();
      player = null;
      button.textContent = 'Videolu incelemeyi gör';
      button.setAttribute('aria-expanded', 'false');
      status.textContent = '';
      return;
    }
    listingFields = comparisonFields.collect(document, null, { includeDiagram: false });
    const category = categoryVehicle();
    const brand = field('Marka') || category.brand;
    const model = [field('Seri'), field('Model') || category.model].filter(Boolean).join(' ');
    const slug = location.pathname.split('/')[2].replace(/-\d+$/, '');
    const years = [...new Set((heading.textContent + ' ' + slug).match(/\b(?:19|20)\d{2}\b/g) || [])];
    const yearField = field('Yıl') || field('Model Yılı');
    let rowYear;
    try {
      rowYear = JSON.parse(localStorage.getItem('kp-recent-years') || '{}')[location.pathname];
    } catch { /* The title and detail fields remain available. */ }
    const year = yearInput.value.trim() || yearField.match(/\b(?:19|20)\d{2}\b/)?.[0] ||
      (/^(19|20)\d{2}$/.test(rowYear || '') ? rowYear : '') ||
      (years.length === 1 ? years[0] : '');
    if (!/^(19|20)\d{2}$/.test(year)) {
      yearInput.hidden = false;
      yearInput.focus();
      status.textContent = 'Model yılını girip incelemeyi açabilirsin.';
      return;
    }
    yearInput.hidden = true;
    button.disabled = true;
    status.textContent = 'İnceleme aranıyor…';
    try {
      const result = await chrome.runtime.sendMessage({
        type: 'find-review', brand: brand || '', model: model || '', year, slug
      });
      if (!result || result.error) throw new Error();
      if (result.url) {
        const watch = new URL(result.url);
        const id = watch.searchParams.get('v') || '';
        if (watch.origin !== 'https://www.youtube.com' || !/^[\w-]{11}$/.test(id)) throw new Error();
        const embed = new URL('https://www.youtube.com/embed/' + id);
        const start = watch.searchParams.get('t') || '';
        if (/^\d+$/.test(start)) embed.searchParams.set('start', start);

        const frame = document.createElement('iframe');
        frame.src = embed.href;
        frame.title = 'And Çetin araç incelemesi';
        frame.referrerPolicy = 'strict-origin-when-cross-origin';
        frame.allow = 'encrypted-media; picture-in-picture; fullscreen';
        const fallback = document.createElement('a');
        fallback.href = watch.href;
        fallback.target = '_blank';
        fallback.rel = 'noopener noreferrer';
        fallback.textContent = 'YouTube’da aç';
        player = document.createElement('section');
        player.className = 'kp-review-player';
        player.id = 'kp-review-player';
        player.append(frame, fallback);
        controls.after(player);
        button.textContent = 'Videolu incelemeyi kapat';
        button.setAttribute('aria-expanded', 'true');
        status.textContent = result.caption;
        return;
      }
      yearInput.hidden = false;
      status.textContent = 'Eşleşen inceleme bulunamadı. Model yılını değiştirip tekrar deneyebilirsin.';
    } catch {
      status.textContent = chrome.runtime?.id
        ? 'İnceleme arşivi şu anda açılamadı. Tekrar dene.'
        : 'Uzantı yeniden yüklendi. Bu ilan sekmesini yenileyip tekrar dene.';
    } finally {
      button.disabled = false;
    }
  });
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', 'kp-review-player');
})();
