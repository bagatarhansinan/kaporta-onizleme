(() => {
  const listing = /^\/ilan\/emlak-konut-(satilik|kiralik)-[^/]+\/detay\/?$/.exec(location.pathname);
  if (!listing) return;
  const heading = document.querySelector('.classifiedDetailTitle h1, .classifiedDetailTitle');
  if (!heading) return;

  const names = new Map([
    ['m² (brüt)', 'Brüt alan'], ['brüt m²', 'Brüt alan'],
    ['m² (net)', 'Net alan'], ['net m²', 'Net alan'],
    ['oda sayısı', 'Oda sayısı'], ['bina yaşı', 'Bina yaşı'],
    ['bulunduğu kat', 'Kat'], ['kat sayısı', 'Kat sayısı'],
    ['ısıtma', 'Isıtma'], ['aidat (tl)', 'Aidat'], ['aidat', 'Aidat'],
    ['depozito', 'Depozito'], ['depozito (tl)', 'Depozito'],
    ['asansör', 'Asansör'], ['otopark', 'Otopark'], ['balkon', 'Balkon']
  ]);

  function collectFields() {
    const fields = { 'İlan türü': listing[1] === 'kiralik' ? 'Kiralık' : 'Satılık' };
    for (const row of document.querySelectorAll('.classifiedInfoList li, .classifiedInfoList tr')) {
      const label = row.querySelector('strong, th');
      if (!label) continue;
      const name = names.get(label.textContent.trim().replace(/\s*:\s*$/, '').toLocaleLowerCase('tr'));
      const value = row.textContent.slice(row.textContent.indexOf(label.textContent) + label.textContent.length)
        .replace(/^\s*:?\s*/, '').trim();
      if (name && value && value.length <= 80) fields[name] = value;
    }
    const price = document.querySelector('.classifiedInfo h3, .classified-price-wrapper')?.textContent
      .match(/\d[\d.]*(?:,\d+)?\s*(?:TL|₺)/i)?.[0];
    if (price) fields.Fiyat = price;
    return fields;
  }

  const controls = document.createElement('div');
  controls.className = 'kp-review-controls';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'kp-ai-toggle';
  button.textContent = 'Yapay zekâ ile değerlendir';
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-controls', 'kp-housing-review');
  const panel = document.createElement('section');
  panel.className = 'kp-ai';
  panel.id = 'kp-housing-review';
  panel.hidden = true;
  panel.setAttribute('aria-live', 'polite');
  controls.append(button);
  heading.after(controls, panel);

  function addLine(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    panel.append(node);
  }

  let completed = false;
  button.addEventListener('click', async () => {
    panel.hidden = !panel.hidden;
    button.setAttribute('aria-expanded', String(!panel.hidden));
    button.textContent = panel.hidden ? 'Yapay zekâ ile değerlendir' : 'Değerlendirmeyi kapat';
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
      if (Number.isInteger(result.remaining)) addLine('footer', 'Kalan günlük hak: ' + result.remaining);
      completed = true;
    } catch (error) {
      panel.replaceChildren();
      addLine('h3', 'Yapay zekâ konut değerlendirmesi');
      addLine('p', chrome.runtime?.id ? error.message : 'Uzantı yeniden yüklendi. İlan sekmesini yenileyip tekrar dene.');
    } finally {
      button.disabled = false;
    }
  });
})();
