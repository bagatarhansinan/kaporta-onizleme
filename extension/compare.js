const table = document.querySelector('#cars');
const differences = document.querySelector('#diff');
function showValue(cell, name, value) {
  if (!value) {
    cell.className = 'missing';
    cell.textContent = 'Belirtilmemiş';
    return;
  }
  if (name === 'Kaporta') {
    const parts = new Map();
    for (const line of value.split('\n')) {
      const [part, label] = line.split(' · ');
      const status = vehicleDiagram.statuses[label?.toLocaleLowerCase('tr')];
      if (status) parts.set(part, status);
    }
    if (parts.size) {
      const diagram = document.createElement('div');
      diagram.className = 'diagram';
      diagram.append(vehicleDiagram.createCanvas(parts), vehicleDiagram.createLegend());
      cell.append(diagram);
      return;
    }
  }
  const normalized = value.toLocaleLowerCase('tr');
  if (['evet','hayır','var','yok'].includes(normalized)) {
    const yes = ['evet','var'].includes(normalized);
    const badge = document.createElement('span');
    const favorable = name === 'Ağır Hasar Kayıtlı' ? !yes : yes;
    badge.className = 'badge ' + (favorable ? 'good' : 'risk');
    badge.textContent = yes ? '✓ Evet' : '× Hayır';
    cell.append(badge);
    return;
  }
  cell.textContent = value;
}
async function render() {
  const entries = Object.entries(await chrome.storage.local.get(null)).filter(([key])=>key.startsWith('vehicle:'));
  table.replaceChildren();
  document.querySelector('#summary').textContent = entries.length ? entries.length + ' araç seçildi.' :
    'Araç eklemek için ilan başlığının yanındaki + Karşılaştır düğmesini kullan.';
  differences.disabled = entries.length < 2;
  if (!entries.length) return;
  const head = table.createTHead().insertRow();
  function header(row, text, scope) {
    const th = document.createElement('th');
    th.scope = scope;
    th.textContent = text;
    row.append(th);
    return th;
  }
  header(head,'İlan','col');
  for (const [key, car] of entries) {
    const th = header(head,'','col');
    const link = document.createElement('a');
    link.href = car.href;
    link.textContent = car.title;
    link.target = '_blank';
    link.rel = 'noopener';
    const remove = document.createElement('button');
    remove.textContent = 'Listeden çıkar';
    remove.onclick = () => chrome.storage.local.remove(key);
    th.append(link,remove);
    if (refreshState.has(key)) {
      const status = document.createElement('small');
      status.textContent = refreshState.get(key);
      th.append(status);
    }
  }
  const body = table.createTBody();
  for (const name of comparisonFields.names) {
    const values = entries.map(([,car])=> car.fields[name] || '');
    if (name === 'Garanti' && values.every(value => !value)) continue;
    if (entries.length > 1 && differences.checked && new Set(values).size === 1) continue;
    const row = body.insertRow();
    header(row,name,'row');
    for (const value of values) showValue(row.insertCell(), name, value);
  }
}
const refreshState = new Map();

async function refreshSavedListings() {
  const saved = await chrome.storage.local.get(null);
  for (const [key, car] of Object.entries(saved)) {
    if (!key.startsWith('vehicle:') || comparisonFields.hasDetails(car.fields)) continue;
    const listing = /^https:\/\/(?:www\.)?sahibinden\.com\/ilan\/vasita-(?:otomobil|arazi-suv-pickup)-[^/?#]+-(\d+)\/detay\/?$/.exec(car.href);
    if (!listing || key !== 'vehicle:' + listing[1]) continue;
    if (!(await chrome.storage.local.get(key))[key]) continue;
    refreshState.set(key, 'İlan okunuyor…');
    await render();
    let tab;
    let usedByUser = false;
    const onActivated = info => { if (info.tabId === tab?.id) usedByUser = true; };
    chrome.tabs.onActivated.addListener(onActivated);
    try {
      tab = await chrome.tabs.create({ url: car.href, active: false });
      let fields;
      for (let attempt = 0; attempt < 24; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 500));
        if ((await chrome.tabs.get(tab.id)).status !== 'complete') continue;
        fields = await chrome.tabs.sendMessage(tab.id, { type: 'readComparisonDetails', key }).catch(() => null);
        if (fields?.Vites && fields?.['Yakıt Tipi']) break;
      }
      const latest = (await chrome.storage.local.get(key))[key];
      if (latest && fields && Object.keys(fields).length) {
        await chrome.storage.local.set({ [key]: { ...latest, fields: { ...latest.fields, ...fields } } });
      }
      if (!fields?.Vites || !fields?.['Yakıt Tipi']) throw new Error();
      refreshState.delete(key);
    } catch {
      refreshState.set(key, 'Detay okunamadı. İlanı açarak güncelle.');
    } finally {
      if (tab && !usedByUser) await chrome.tabs.remove(tab.id).catch(() => {});
      chrome.tabs.onActivated.removeListener(onActivated);
    }
    await render();
  }
}

differences.onchange = render;
chrome.storage.onChanged.addListener(render);
render().then(refreshSavedListings);
