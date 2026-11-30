(() => {
  const titleSelector = 'a.classifiedTitle, .searchResultsTitleValue a';
  const statuses = {
    'orijinal': ['original', 'Orijinal'],
    'lokal boyalı': ['local', 'Lokal boyalı'],
    'boyalı': ['painted', 'Boyalı'],
    'değişen': ['replaced', 'Değişen']
  };
  const parts = [
    'Ön Tampon', 'Motor Kaputu', 'Sol Ön Çamurluk', 'Sağ Ön Çamurluk',
    'Sol Ön Kapı', 'Tavan', 'Sağ Ön Kapı', 'Sol Arka Kapı', 'Sağ Arka Kapı',
    'Sol Arka Çamurluk', 'Bagaj Kapağı', 'Sağ Arka Çamurluk', 'Arka Tampon'
  ];
  const diagramParts = [
    'front-bumper', 'front-hood', 'front-left-mudguard', 'front-right-mudguard',
    'front-left-door', 'roof', 'front-right-door', 'rear-left-door', 'rear-right-door',
    'rear-left-mudguard', 'rear-hood', 'rear-right-mudguard', 'rear-bumper'
  ];
  const diagramStatuses = {
    'local-painted': statuses['lokal boyalı'],
    'locally-painted': statuses['lokal boyalı'],
    'locally-painted-new': statuses['lokal boyalı'],
    'local-painted-new': statuses['lokal boyalı'],
    'painted-new': statuses.boyalı,
    'changed-new': statuses.değişen,
    'original-new': statuses.orijinal,
    'original': statuses.orijinal
  };
  // Interior sample and label coordinates on the 430 × 457 reference.
  const regions = [
    [180,81,195,82], [195,130,195,139], [66,115,74,123], [320,115,315,123],
    [80,195,84,216], [195,285,195,290], [300,200,305,216],
    [79,283,84,295], [315,285,305,295], [76,380,79,371],
    [150,380,195,384], [315,370,315,376], [180,416,195,419]
  ];
  const palette = { original: '#cccccc', painted: '#4684c6', local: '#fa9351',
    replaced: '#fb5a42', unknown: '#aaa8a1' };
  const labels = { original: '', painted: 'B', local: 'LB', replaced: 'D', unknown: '?' };
  let template;
  async function loadTemplate() {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.src = chrome.runtime.getURL('kaporta.png');
    await image.decode();
    const base = document.createElement('canvas');
    base.width = image.naturalWidth;
    base.height = image.naturalHeight;
    const ctx = base.getContext('2d');
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, base.width, base.height).data;
    const visited = new Uint8Array(base.width * base.height);
    // Follow contiguous panel paint so wheels, glass and panel seams stay intact.
    const masks = regions.map(([x,y]) => {
      const seed = y * base.width + x;
      const stack = [seed];
      const path = new Path2D();
      while (stack.length) {
        const i = stack.pop();
        if (visited[i]) continue;
        const diff = Math.max(...[0,1,2].map(c => Math.abs(pixels[4*i+c] - pixels[4*seed+c])));
        if (diff > 6) continue;
        visited[i] = 1;
        const px = i % base.width, py = Math.floor(i / base.width);
        path.rect(px, py, 1, 1);
        if (px > 0) stack.push(i-1);
        if (px+1 < base.width) stack.push(i+1);
        if (py > 0) stack.push(i-base.width);
        if (py+1 < base.height) stack.push(i+base.width);
      }
      return path;
    });
    // Remove the sample paint even on antialiased edges outside the solid masks.
    const neutral = ctx.getImageData(0, 0, base.width, base.height);
    for (let i = 4 * 50 * base.width; i < pixels.length; i += 4) {
      const [r, g, b] = pixels.subarray(i, i + 3);
      if (b <= r && r - g <= 5) continue; // neutral pixels and cream background
      const gray = Math.round((r + g + b) / 3);
      const edge = Math.max(204, Math.min(251, gray));
      neutral.data.fill(edge, i, i + 3);
    }
    ctx.putImageData(neutral, 0, 0);
    return { base, masks };
  }

  const cropTop = 44;
  async function paintDiagram(canvas, values) {
    template ??= loadTemplate().catch(error => { template = null; throw error; });
    const { base, masks } = await template;
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.translate(0, -cropTop);
    ctx.drawImage(base, 0, 0);
    ctx.font = 'bold 12px Arial';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    regions.forEach(([, ,x,y], i) => {
      const style = values.get(parts[i])?.[0] || 'unknown';
      ctx.fillStyle = palette[style];
      ctx.fill(masks[i]);
      // Sample lettering is fully inside each of these small paint areas.
      ctx.fillRect(x-8, y-6, 16, 12);
      ctx.fillStyle = '#fff';
      ctx.fillText(labels[style], x, y);
    });
    ctx.restore();
  }
  const normalize = value => value.trim().toLocaleLowerCase('tr').replace(/\s+/g, ' ');
  const cache = new Map();
  let active;
  let panel;

  function readDetails(doc) {
    const result = new Map();
    for (const group of doc.querySelectorAll('ul, ol')) {
      if (group.closest('#classifiedDescription, .classifiedDescription')) continue;
      const items = [...group.children].filter(node => node.matches('li'));
      const heading = group.previousElementSibling?.textContent || '';
      const candidates = [heading, items[0]?.textContent || ''];
      let status = candidates.map(normalize)
        .map(label => label.replace(/\s*:\s*$/, '').replace(/ parçalar(?:ı)?$/, ''))
        .map(label => Object.hasOwn(statuses, label) ? statuses[label] : null)
        .find(Boolean);
      for (const item of items) {
        const label = normalize(item.textContent);
        if (item.classList.contains('pair-title')) {
          const category = label.replace(/\s*:\s*$/, '').replace(/ parçalar(?:ı)?$/, '');
          status = Object.hasOwn(statuses, category) ? statuses[category] : null;
          continue;
        }
        if (!status) continue;
        const part = parts.find(name => normalize(name) === label)
          || (label === 'ön kaput' ? 'Motor Kaputu' : null);
        if (part) result.set(part, status);
      }
    }
    for (const tile of doc.querySelectorAll('.car-parts > div')) {
      const index = diagramParts.findIndex(key => tile.classList.contains(key));
      const state = Object.keys(diagramStatuses).find(key => tile.classList.contains(key));
      const marker = (tile.textContent || tile.getAttribute('title') || '').trim().toLocaleLowerCase('tr');
      if (index !== -1 && (marker === 'lb' || marker === 'lokal boyalı')) {
        result.set(parts[index], statuses['lokal boyalı']);
        continue;
      }
      if (index !== -1 && state) result.set(parts[index], diagramStatuses[state]);
    }
    const damage = [...doc.querySelectorAll('.classifiedInfoList li')].find(row =>
      normalize(row.querySelector('strong')?.textContent || '').replace(/\s*:$/, '') === 'ağır hasar kayıtlı');
    return { parts: result, damage: damage?.querySelector('span')?.textContent.trim() || '' };
  }

  function close() {
    if (active) {
      clearTimeout(active.timer);
      active.controller.abort();
      const { link, description } = active;
      if (active.nativeTitle !== null) link.setAttribute('title', active.nativeTitle);
      if (description === null) link.removeAttribute('aria-describedby');
      else link.setAttribute('aria-describedby', description);
      active = null;
    }
    panel?.remove();
    panel = null;
  }

  function position(link) {
    const rect = link.getBoundingClientRect();
    const left = Math.max(8, Math.min(rect.left, innerWidth - panel.offsetWidth - 8));
    const below = rect.bottom + 8;
    const top = below + panel.offsetHeight <= innerHeight - 8
      ? below : Math.max(8, rect.top - panel.offsetHeight - 8);
    panel.style.left = left + 'px';
    panel.style.top = top + 'px';
  }

  const legendEntries = [
    ['painted', 'B', 'Boyalı'],
    ['local', 'LB', 'Lokal'],
    ['replaced', 'D', 'Değişen']
  ];

  function createLegend() {
    const legend = document.createElement('div');
    legend.className = 'kp-legend';
    for (const [style, code, label] of legendEntries) {
      const item = document.createElement('span');
      item.className = 'kp-legend-item';
      const swatch = document.createElement('span');
      swatch.className = 'kp-swatch';
      swatch.style.background = palette[style];
      swatch.textContent = code;
      item.append(swatch, document.createTextNode(label));
      legend.append(item);
    }
    return legend;
  }

  function render(data, message) {
    const text = document.createElement('p');
    text.textContent = message || 'İlandaki kaporta bilgisi';
    panel.replaceChildren(text);
    if (data?.parts.size) {
      panel.replaceChildren();
      const diagram = document.createElement('canvas');
      diagram.className = 'kp-car';
      diagram.width = 430;
      diagram.height = 457 - cropTop;
      diagram.setAttribute('role', 'img');
      diagram.setAttribute('aria-label', parts.map(name => name + ': ' +
        (data.parts.get(name)?.[1] || 'Belirtilmemiş')).join(', '));
      paintDiagram(diagram, data.parts).catch(() => {
        diagram.replaceWith(document.createTextNode(diagram.getAttribute('aria-label')));
      });
      panel.append(diagram, createLegend());
    }
    if (data?.damage) {
      const damage = document.createElement('p');
      damage.textContent = 'Ağır hasar kaydı: ' + data.damage;
      panel.append(damage);
    }
    position(active.link);
  }

  async function show(request) {
    if (active !== request || !request.link.isConnected) return;
    panel = document.createElement('div');
    panel.className = 'kp-preview';
    panel.id = 'kaporta-onizleme-panel';
    panel.setAttribute('role', 'tooltip');
    panel.setAttribute('aria-live', 'polite');
    document.body.append(panel);
    request.link.setAttribute('aria-describedby', [request.description, panel.id].filter(Boolean).join(' '));
    render(null, 'Kaporta bilgisi yükleniyor…');
    try {
      let data = cache.get(request.url);
      if (!data) {
        const response = await fetch(request.url, {
          mode: 'same-origin',
          redirect: 'error',
          signal: AbortSignal.any([request.controller.signal, AbortSignal.timeout(7000)])
        });
        if (!response.ok || !response.headers.get('content-type')?.includes('text/html')) throw new Error();
        data = readDetails(new DOMParser().parseFromString(await response.text(), 'text/html'));
        if (data.parts.size || data.damage) {
          if (cache.size >= 40) cache.delete(cache.keys().next().value);
          cache.set(request.url, data);
        }
      }
      if (active !== request) return;
      render(data, data.parts.size ? '' : 'İlanda kaporta şeması bilgisi bulunamadı.');
    } catch {
      if (active === request) render(null, 'İlan detayı şu anda okunamadı.');
    }
  }

  function enter(event) {
    if (kaportaSettings.disabled('preview')) return;
    const link = event.target.closest?.(titleSelector);
    if (!link || active?.link === link) return;
    const url = new URL(link.href, location.href);
    if (url.origin !== location.origin ||
        !/^\/ilan\/vasita-(otomobil|arazi-suv-pickup)-[^/]+\/detay\/?$/.test(url.pathname)) return;
    close();
    rememberYear(link, url.pathname);
    const request = {
      link,
      url: url.origin + url.pathname,
      description: link.getAttribute('aria-describedby'),
      nativeTitle: link.getAttribute('title'),
      controller: new AbortController()
    };
    active = request;
    link.removeAttribute('title');
    request.timer = setTimeout(() => show(request), 300);
  }

  function rememberYear(link, path) {
    const row = link.closest('tr');
    if (!row) return;
    const headers = [...(row.closest('table')?.querySelectorAll('thead tr:last-child th') || [])];
    const column = headers.findIndex(cell => /^(yıl|model yılı)$/i.test(normalize(cell.textContent)));
    const year = row.cells[column]?.textContent.trim() ||
      [...row.querySelectorAll('.searchResultsAttributeValue')].map(cell => cell.textContent.trim())
        .find(value => /^(19|20)\d{2}$/.test(value));
    if (!/^(19|20)\d{2}$/.test(year || '')) return;
    try {
      const recent = JSON.parse(localStorage.getItem('kp-recent-years') || '{}');
      const entries = Object.entries(recent).filter(([key]) => key !== path).slice(-49);
      localStorage.setItem('kp-recent-years', JSON.stringify(Object.fromEntries([...entries, [path, year]])));
    } catch { /* Storage may be disabled. */ }
  }

  function leave(event) {
    const link = active?.link;
    if (link?.contains(event.target) && !link.contains(event.relatedTarget)) close();
  }

  document.addEventListener('pointerover', event => {
    if (event.pointerType !== 'touch') enter(event);
  });
  document.addEventListener('pointerout', leave);
  document.addEventListener('focusin', enter);
  document.addEventListener('focusout', leave);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') close();
  });
  window.addEventListener('scroll', close, { capture: true, passive: true });
  window.addEventListener('resize', close);
  initVehicleComparison(readDetails);
})();
