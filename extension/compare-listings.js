async function initVehicleComparison() {
  const vehicle = /^\/ilan\/vasita-(?:otomobil|arazi-suv-pickup)-[^/]+-(\d+)\/detay\/?$/;
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (message?.type !== 'readComparisonDetails' || sender.id !== chrome.runtime.id) return;
    const match = vehicle.exec(location.pathname);
    if (!match || message.key !== 'vehicle:' + match[1]) return;
    reply(comparisonFields.collect(document));
  });
  const detailMatch = vehicle.exec(location.pathname);
  if (!detailMatch && location.pathname.startsWith('/ilan/')) return;
  const selected = new Set();
  const changedDuringLoad = new Set();
  let loading = true;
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
      if (loading) changedDuringLoad.add(key);
      if (change.newValue) selected.add(key); else selected.delete(key);
      refresh(key);
    }
  });
  const store = chrome.storage.local;
  const keys = store.getKeys ? await store.getKeys() : Object.keys(await store.get(null));
  for (const key of keys) if (key.startsWith('vehicle:') && !changedDuringLoad.has(key)) selected.add(key);
  loading = false;
  changedDuringLoad.clear();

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
          selected.delete(key);
          refresh(key);
          return;
        }
        const title = detail ? listingTitle(anchor) : anchor.textContent.trim();
        const href = url.origin + url.pathname;
        const row = anchor.closest('tr');
        const fields = comparisonFields.collect(detail ? document : null, row);
        const check = detail && !kaportaSettings.disabled('checks') ? listingCheck.snapshot(fields) : null;
        await chrome.storage.local.set({[key]:{ title, href, fields, check }});
        selected.add(key);
        refresh(key);
      } catch {
        button.textContent = chrome.runtime?.id ? 'Tekrar dene' : 'Sayfayı yenile';
      }
      finally { button.disabled = false; }
    };
  }
  if (detailMatch) {
    const key = 'vehicle:' + detailMatch[1];
    const url = new URL(location.href);
    function mount() {
      if (buttons.get(key)?.isConnected || location.pathname !== url.pathname) return;
      const heading = listingHeading();
      if (heading) place(heading.querySelector('h1') || heading, url, true);
    }
    mount();
    const observer = new MutationObserver(mount);
    observer.observe(document.body, { childList: true, subtree: true });
    setTimeout(() => observer.disconnect(), 30000);
    if (selected.has(key)) {
      const saved = (await store.get(key))[key];
      if (saved && selected.has(key)) {
        const details = comparisonFields.collect(document);
        const check = kaportaSettings.disabled('checks') ? null : listingCheck.snapshot(details);
        if (JSON.stringify(check) !== JSON.stringify(saved.check) || Object.keys(details).some(name => saved.fields?.[name] !== details[name])) {
          await store.set({ [key]: { ...saved, check, fields: { ...saved.fields, ...details } } });
        }
      }
    }
    return;
  }

  function scan(root) {
    const selector = 'a.classifiedTitle[href*="/ilan/vasita-"], .searchResultsTitleValue a[href*="/ilan/vasita-"]';
    const scanLink = link => {
      const url = parseKaportaUrl(link.href);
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
