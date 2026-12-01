const table = document.querySelector('#cars');
const differences = document.querySelector('#diff');
const diagrams = new Map();
function showValue(cell, name, value, key) {
  if (!value) {
    cell.className = 'missing';
    cell.textContent = 'Belirtilmemiş';
    return;
  }
  if (name === 'Kaporta') {
    const cached = diagrams.get(key);
    if (cached?.value === value) {
      cell.append(cached.element);
      return;
    }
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
      diagrams.set(key, { value, element: diagram });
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
  for (const key of diagrams.keys()) {
    if (!entries.some(([id]) => id === key)) diagrams.delete(key);
  }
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
    values.forEach((value, index) => showValue(row.insertCell(), name, value, entries[index][0]));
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
    try {
      const [openTab] = await chrome.tabs.query({ url: car.href });
      let fields = openTab && await chrome.tabs.sendMessage(openTab.id, {
        type: 'readComparisonDetails', key
      }).catch(() => null);
      if (!fields || !comparisonFields.hasDetails({ ...car.fields, ...fields })) {
        try {
          const downloaded = comparisonFields.collect(await comparisonFields.fetchDetail(car.href));
          fields = { ...downloaded, ...fields };
        } catch (error) {
          if (!fields) throw error;
        }
      }
      const latest = (await chrome.storage.local.get(key))[key];
      if (latest && fields && Object.keys(fields).length) {
        const merged = { ...latest.fields, ...fields };
        if (Object.keys(fields).some(name => latest.fields[name] !== fields[name])) {
          await chrome.storage.local.set({ [key]: { ...latest, fields: merged } });
        }
        if (!comparisonFields.hasDetails(merged)) {
          refreshState.set(key, 'Bazı bilgiler eksik.');
        } else {
          refreshState.delete(key);
        }
      } else {
        throw new Error();
      }
    } catch {
      refreshState.set(key, 'Detay okunamadı. İlanı açarak güncelle.');
    }
  }
  await render();
}

differences.onchange = render;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && Object.keys(changes).some(key => key.startsWith('vehicle:'))) render();
});
render().then(refreshSavedListings);
