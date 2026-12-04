(() => {
  const titleSelector = 'a.classifiedTitle, .searchResultsTitleValue a';
  const { readDetails, createLegend, createCanvas } = vehicleDiagram;
  const normalize = value => value.trim().toLocaleLowerCase('tr').replace(/\s+/g, ' ');
  const cache = new Map();
  let active;
  let panel;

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

  function render(data, message) {
    const text = document.createElement('p');
    text.textContent = message || 'İlandaki kaporta bilgisi';
    panel.replaceChildren(text);
    if (data?.parts.size) {
      panel.replaceChildren();
      const diagram = createCanvas(data.parts);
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
    if (active !== request) return;
    if (!request.link.isConnected || !chrome.runtime?.id || kaportaSettings.disabled('preview')) {
      close();
      return;
    }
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
        const html = await response.text();
        if (active !== request) return;
        data = readDetails(new DOMParser().parseFromString(html, 'text/html'));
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
    if (!chrome.runtime?.id || kaportaSettings.disabled('preview')) {
      close();
      return;
    }
    const link = event.target.closest?.(titleSelector);
    if (!link || active?.link === link) return;
    const url = URL.parse(link.href, location.href);
    if (!url || url.origin !== location.origin ||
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
  initVehicleComparison().catch(error => {
    if (chrome.runtime?.id) console.warn('Karşılaştırma düğmeleri yüklenemedi.', error);
  });
})();
