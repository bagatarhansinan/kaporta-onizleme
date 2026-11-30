async function initVehicleComparison(readDetails) {
  const vehicle = /^\/ilan\/vasita-(?:otomobil|arazi-suv-pickup)-[^/]+-(\d+)\/detay\/?$/;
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
        const values = {};
        if (row) {
          const headers = row.closest('table')?.querySelectorAll('thead tr:last-child th') || [];
          headers.forEach((th,i) => { values[th.textContent.trim()] = row.cells[i]?.textContent.trim(); });
        }
        let doc = detail ? document : null;
        if (!doc) {
          button.textContent = 'Ekleniyor…';
          try {
            const response = await fetch(href,{mode:'same-origin',redirect:'error',signal:AbortSignal.timeout(6000)});
            if (response.ok) doc = new DOMParser().parseFromString(await response.text(),'text/html');
          } catch { /* Search row fields can still be compared. */ }
        }
        if (doc) {
          for (const li of doc.querySelectorAll('.classifiedInfoList li')) {
            const name = li.querySelector('strong')?.textContent.replace(/:/g,'').trim();
            const value = li.querySelector('span')?.textContent.trim();
            if (name && value) values[name] = value;
          }
          const price = doc.querySelector('.classifiedInfo h3, .classified-price-wrapper')?.textContent.match(/[\d.]+(?:,\d+)?\s*TL/i);
          if (price) values.Fiyat = price[0];
          const data = readDetails(doc);
          values.Kaporta = [...data.parts].map(([part,status]) => part + ' · ' + status[1]).join('\n');
        }
        const fields = {};
        for (const name of ['Fiyat','Yıl','KM','Yakıt Tipi','Vites','Ağır Hasar Kayıtlı','Kaporta']) {
          fields[name] = values[name] || '';
        }
        await chrome.storage.local.set({[key]:{ title, href, fields }});
      } catch { button.textContent = 'Tekrar dene'; }
      finally { button.disabled = false; }
    };
  }
  const heading = document.querySelector('.classifiedDetailTitle h1');
  if (heading) place(heading,new URL(location.href),true);
  function scan(root) {
    const selector = 'a.classifiedTitle, .searchResultsTitleValue a[href]';
    if (root.matches?.(selector)) place(root,new URL(root.href),false);
    root.querySelectorAll?.(selector).forEach(a => place(a,new URL(a.href),false));
  }
  scan(document);
  new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) if (node.nodeType === 1) scan(node);
  }).observe(document.body,{childList:true,subtree:true});
}
