async function initVehicleComparison() {
  const vehicle = /^\/ilan\/vasita-(?:otomobil|arazi-suv-pickup)-[^/]+-(\d+)\/detay\/?$/;
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message?.type !== 'readComparisonDetails' || sender.id !== chrome.runtime.id) return;
    const match = vehicle.exec(location.pathname);
    if (!match || message.key !== 'vehicle:' + match[1]) return;
    reply(comparisonFields.collect(document));
  });
  const selected = new Set();
  const buttons = new Map();
  function refresh(key) {
    const button = buttons.get(key);
    if (button) {
      button.textContent = selected.has(key) ? 'Listeden çıkar' : '+ Karşılaştır';
      button.setAttribute('aria-pressed', String(selected.has(key)));
    }
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, change] of Object.entries(changes)) {
      if (!key.startsWith('vehicle:')) continue;
      if (change.newValue) selected.add(key); else selected.delete(key);
      refresh(key);
    }
  });
  for (const key of Object.keys(await chrome.storage.local.get(null))) selected.add(key);

  function place(anchor, url, detail) {
    const match = vehicle.exec(url.pathname);
    if (!match || url.origin !== location.origin) return;
    const key = 'vehicle:' + match[1];
    if (buttons.get(key)?.isConnected) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'kp-compare-add';
    buttons.set(key, button);
    refresh(key);
    anchor.after(button);
    button.onclick = async event => {
      event.stopPropagation();
      button.disabled = true;
      try {
        if (selected.has(key)) {
          await chrome.storage.local.remove(key);
          return;
        }
        const title = anchor.textContent.trim();
        const href = url.origin + url.pathname;
        const row = anchor.closest('tr');
        let doc = detail ? document : null;
        if (!doc) {
          button.textContent = 'Ekleniyor…';
          try {
            doc = await comparisonFields.fetchDetail(href);
          } catch { /* Search row fields can still be compared. */ }
        }
        const fields = comparisonFields.collect(doc, row);
        await chrome.storage.local.set({[key]:{ title, href, fields }});
      } catch {
        button.textContent = chrome.runtime?.id ? 'Tekrar dene' : 'Sayfayı yenile';
      }
      finally { button.disabled = false; }
    };
  }
  const heading = document.querySelector('.classifiedDetailTitle h1');
  if (heading) {
    const url = new URL(location.href);
    place(heading, url, true);
    const match = vehicle.exec(url.pathname);
    const key = match && 'vehicle:' + match[1];
    if (selected.has(key)) {
      const saved = (await chrome.storage.local.get(key))[key];
      if (saved) {
        const fields = { ...saved.fields, ...comparisonFields.collect(document) };
        await chrome.storage.local.set({ [key]: { ...saved, fields } });
      }
    }
  }
  if (heading) return;

  function scan(root) {
    const selector = 'a.classifiedTitle[href], .searchResultsTitleValue a[href]';
    const scanLink = link => {
      const url = URL.parse(link.href, location.href);
      if (url) place(link, url, false);
    };
    if (root.matches?.(selector)) scanLink(root);
    root.querySelectorAll?.(selector).forEach(scanLink);
  }
  scan(document);
  new MutationObserver(records => {
    if (records.some(record => record.removedNodes.length)) {
      for (const [key, button] of buttons) {
        if (!button.isConnected) buttons.delete(key);
      }
    }
    for (const record of records) for (const node of record.addedNodes) if (node.nodeType === 1) scan(node);
  }).observe(document.body,{childList:true,subtree:true});
}
