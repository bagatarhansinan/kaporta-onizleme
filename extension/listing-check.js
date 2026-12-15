const listingCheck = (() => {
  const housing = /^\/ilan\/emlak-konut-(satilik|kiralik)-[^/]+-(\d+)\/detay\/?$/.exec(location.pathname);
  const vehicle = /^\/ilan\/vasita-(otomobil|arazi-suv-pickup)-[^/]+\/detay\/?$/.test(location.pathname);
  const nf = new Intl.NumberFormat('tr-TR');
  const number = value => Number(value.replace(/[.\s]/g, '').replace(',', '.'));

  function inspect(text, fields) {
    const issues = [];
    let compared = 0;
    function compare(label, match, stated, actual, display, question) {
      if (!match || !Number.isFinite(stated) || !Number.isFinite(actual) || actual <= 0 || stated <= 0) return;
      compared++;
      if (stated !== actual) issues.push({ label, claim: match[0].trim(), actual: display, question });
    }
    // Skip conflicting claims, service intervals and approximate values.
    function unique(pattern) {
      const matches = [...text.matchAll(pattern)];
      return matches.length === 1 ? matches[0] : null;
    }
    if (housing) {
      for (const [kind, label] of [['net','Net alan'], ['brüt','Brüt alan']]) {
        const match = unique(new RegExp('(?<![\\p{L}\\d])(?:' + kind +
          '\\s*:?\\s*(\\d{1,4}(?:,\\d+)?)\\s*m[²2]|(\\d{1,4}(?:,\\d+)?)\\s*m[²2]\\s*' + kind + ')(?![\\p{L}\\d])','gu'));
        const raw = fields[label]?.match(/^([\d.,]+)\s*(?:m[²2])?$/i);
        if (!match || !raw) continue;
        const stated = number(match[1] || match[2]), actual = number(raw[1]);
        compare(label, match, stated, actual, nf.format(actual) + ' m²',
          'Konutun ' + kind + ' alanı ' + nf.format(stated) + ' m² mi, ' + nf.format(actual) + ' m² mi?');
      }
      const age = unique(/(?<![\d.,-])(\d{1,2})\s*yıllık\s+(?:bina|apartman)/gu);
      const actual = fields['Bina yaşı']?.match(/^(\d{1,2})(?:\s*(?:yaşında|yıl))?$/);
      if (age && actual) compare('Bina yaşı', age, +age[1], +actual[1], actual[1] + ' yıl',
        'Binanın yapım yılını paylaşabilir misiniz?');
    } else {
      const km = unique(/(?<![\d.,-])(\d{1,3}(?:[. ]\d{3})+|\d{1,7})\s*(bin\s*)?km(?![a-z])/gu);
      const raw = fields.KM?.match(/^([\d. ]+)\s*(?:km)?$/i);
      if (km && raw && !/bakım|servis|garanti|triger|yağ |önce|sonra|yaklaşık|yıllık|kadar|lastik|civarı|değişim|[–-]\s*$/u.test(
        text.slice(Math.max(0, km.index - 35), km.index + km[0].length + 32))) {
        const stated = number(km[1]) * (km[2] ? 1000 : 1), actual = number(raw[1]);
        compare('Kilometre', km, stated, actual, nf.format(actual) + ' km',
          'Güncel kilometre ' + nf.format(stated) + ' mi, ' + nf.format(actual) + ' mi?');
      }
      const parts = vehicleDiagram.readDetails(document).parts;
      for (const [phrase, states] of [['boyasız',['painted','local']],['değişensiz',['replaced']]]) {
        const claim = text.match(new RegExp('(?:^|[.!?,;\\n])\\s*((?:(?:araç|aracım|tamamen|komple|hatasız)\\s+)*'+phrase+'(?:dır|dir)?)(?![\\p{L}])','u'));
        if (!claim || !parts.size || /hariç|dışında|değil|haricinde/.test(text)) continue;
        const conflict = [...parts].find(([, status]) => states.includes(status[0]));
        if (conflict || parts.size === vehicleDiagram.partCount) compared++;
        if (conflict) issues.push({ label:'Kaporta', claim:claim[1], actual:conflict[0]+' · '+conflict[1][1],
          question:conflict[0]+' için belirtilen işlem hakkında bilgi verebilir misiniz?' });
      }
    }
    return { issues, compared };
  }

  function snapshot(fields) {
    const desc = document.querySelector('#classifiedDescription, .classifiedDescription, [itemprop="description"]:not(meta)');
    const text = (desc?.innerText || desc?.textContent || '').slice(0,20000).toLocaleLowerCase('tr');
    return inspect(text,fields);
  }

  chrome.runtime.onMessage.addListener((msg,sender,reply) => {
    if (msg?.type !== 'listing-check' || sender.id !== chrome.runtime.id) return;
    const home = !!housing || /^\/(?:satilik|kiralik|emlak-konut)(?:-|\/|$)/.test(location.pathname) ||
      !!document.querySelector('a.classifiedTitle[href*="/ilan/emlak-konut-"]');
    const heading = listingHeading();
    const detail = Boolean((housing || vehicle) && heading);
    const result = { home, detail, title: detail ? listingTitle(heading).slice(0,120) : '',
      rent: housing?.[1] === 'kiralik' || location.pathname.startsWith('/kiralik') };
    const homeFields = detail && housing ? readHousingFields(housing) : null;
    if (homeFields) result.rooms = homeFields['Oda sayısı']?.match(/^\d+\s*\+\s*\d+$/)?.[0];
    if (detail && msg.enabled) {
      const fields = homeFields || comparisonFields.collect(document,null,{includeDiagram:false});
      Object.assign(result, snapshot(fields));
    }
    reply(result);
  });
  return { snapshot };
})();
