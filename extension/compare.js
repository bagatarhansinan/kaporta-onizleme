const table = document.querySelector('#cars');
const differences = document.querySelector('#diff');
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
  }
  const body = table.createTBody();
  for (const name of Object.keys(entries[0][1].fields)) {
    const values = entries.map(([,car])=> car.fields[name] || 'Bilgi yok');
    if (entries.length > 1 && differences.checked && new Set(values).size === 1) continue;
    const row = body.insertRow();
    header(row,name,'row');
    for (const value of values) row.insertCell().textContent = value;
  }
}
differences.onchange = render;
chrome.storage.onChanged.addListener(render);
render();
