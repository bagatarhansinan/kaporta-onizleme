const table = document.querySelector('#cars');
const differences = document.querySelector('#diff');
const aiButton = document.querySelector('#ai-compare');
const aiPanel = document.querySelector('#ai-result');
const diagrams = new Map();
let latestEntries = [];
let lastCompareFacts = '';
let compareCompleted = false;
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
  latestEntries = entries;
  for (const key of diagrams.keys()) {
    if (!entries.some(([id]) => id === key)) diagrams.delete(key);
  }
  table.replaceChildren();
  document.querySelector('#summary').textContent = entries.length ? entries.length + ' araç seçildi.' :
    'Araç eklemek için ilan başlığının yanındaki + Karşılaştır düğmesini kullan.';
  differences.disabled = entries.length < 2;
  if (aiButton) aiButton.disabled = entries.length < 2;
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

function buildCompareFacts(entries) {
  return entries.map(([, car], index) => {
    const lines = [`--- İLAN ${index + 1}: ${car.title} ---`];
    for (const name of comparisonFields.names) {
      const value = car.fields?.[name];
      if (!value) continue;
      lines.push(`${name}: ${String(value).replace(/\s*\n\s*/g, ', ')}`);
    }
    return lines.join('\n');
  }).join('\n\n').slice(0, 15500);
}

function addAiLine(tag, value) {
  const line = document.createElement(tag);
  const scoreMatch = tag === 'h4' && value.match(/(\b(?:10|[1-9](?:[.,]\d)?)\s*\/\s*10\b)/);
  if (scoreMatch) {
    const idx = scoreMatch.index;
    line.append(document.createTextNode(value.slice(0, idx)));
    const badge = document.createElement('span');
    badge.className = 'kp-score-badge';
    badge.textContent = scoreMatch[1].replace(/\s+/g, '');
    line.append(badge, document.createTextNode(value.slice(idx + scoreMatch[1].length)));
  } else {
    line.textContent = value;
  }
  aiPanel.append(line);
  return line;
}

function displayComparison(text) {
  const lines = text.replace(/\*\*([^*\n]{1,100}:?)\*\*/g, '\n#$1\n')
    .replace(/\s+\*\s+/g, '\n• ').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const heading = /^#/.test(line);
    addAiLine(heading ? 'h4' : 'p', line.replace(/^#+\s*/, '').replace(/\*\*/g, '')
      .replace(/^[-*]\s+/, '• '));
  }
}

aiButton?.addEventListener('click', async () => {
  if (latestEntries.length < 2) return;
  const facts = buildCompareFacts(latestEntries);
  const changed = facts !== lastCompareFacts;
  if (!aiPanel.hidden && compareCompleted && !changed) {
    aiPanel.hidden = true;
    aiButton.setAttribute('aria-expanded', 'false');
    aiButton.textContent = 'Yapay zekâ ile karşılaştır (1–10 puan)';
    return;
  }
  aiPanel.hidden = false;
  aiButton.setAttribute('aria-expanded', 'true');
  aiButton.textContent = 'Karşılaştırmayı kapat';
  if (compareCompleted && !changed) return;

  aiButton.disabled = true;
  aiPanel.replaceChildren();
  addAiLine('h3', 'Gemini ilan karşılaştırması');
  const loadingLine = addAiLine('p', 'Seçili ilanlar 1–10 arasında puanlanıyor ve kıyaslanıyor…');
  try {
    const response = await fetch('https://arac-api.bagatarhan.com.tr/compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ facts }),
      signal: AbortSignal.timeout(35000)
    });
    const result = await response.json().catch(() => null);
    loadingLine.remove();
    if (!response.ok || !result?.review) {
      throw new Error(result?.error || `Karşılaştırma servisi hata verdi (HTTP ${response.status}).`);
    }
    displayComparison(result.review);
    if (Number.isInteger(result.remaining)) addAiLine('footer', 'Kalan günlük hak: ' + result.remaining);
    lastCompareFacts = facts;
    compareCompleted = true;
  } catch (error) {
    aiPanel.replaceChildren();
    addAiLine('h3', 'Gemini ilan karşılaştırması');
    addAiLine('p', error?.name === 'TimeoutError' ? 'Karşılaştırma isteği zaman aşımına uğradı.' : (error?.message || 'Karşılaştırma servisine ulaşılamadı.'));
  } finally {
    aiButton.disabled = latestEntries.length < 2;
  }
});

differences.onchange = render;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && Object.keys(changes).some(key => key.startsWith('vehicle:'))) render();
});
render().then(refreshSavedListings);
