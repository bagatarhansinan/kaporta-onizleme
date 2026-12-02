const table = document.querySelector('#cars');
const tableWrap = document.querySelector('#table-wrap');
const emptyState = document.querySelector('#empty-state');
const differences = document.querySelector('#diff');
const sortSelect = document.querySelector('#sort');
const clearAllBtn = document.querySelector('#clear-all');
const aiButton = document.querySelector('#ai-compare');
const aiPanel = document.querySelector('#ai-result');
const diagrams = new Map();
const refreshState = new Map();
let latestEntries = [];
let lastCompareFacts = '';
let compareCompleted = false;

const SESSION_KEY = 'kp-last-ai-compare';

function parseNumber(text) {
  if (!text) return NaN;
  const cleaned = String(text).replace(/[^\d.,]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.');
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : NaN;
}

function parseHp(text) {
  if (!text) return NaN;
  const m = String(text).match(/(\d{2,4})/);
  return m ? Number(m[1]) : NaN;
}

function sortEntries(entries, mode) {
  if (mode === 'added') return entries;
  return [...entries].sort(([, a], [, b]) => {
    if (mode === 'price') {
      const pa = parseNumber(a.fields?.Fiyat), pb = parseNumber(b.fields?.Fiyat);
      return (Number.isFinite(pa) ? pa : Infinity) - (Number.isFinite(pb) ? pb : Infinity);
    }
    if (mode === 'km') {
      const ka = parseNumber(a.fields?.KM), kb = parseNumber(b.fields?.KM);
      return (Number.isFinite(ka) ? ka : Infinity) - (Number.isFinite(kb) ? kb : Infinity);
    }
    if (mode === 'year') {
      const ya = Number(a.fields?.['Yıl']) || 0, yb = Number(b.fields?.['Yıl']) || 0;
      return yb - ya;
    }
    return 0;
  });
}

function computeBestIndices(entries) {
  const best = {};
  if (entries.length < 2) return best;

  const pick = (name, extractor, direction) => {
    const vals = entries.map(([, car]) => extractor(car.fields?.[name]));
    const finite = vals.filter(Number.isFinite);
    if (finite.length < 2 || new Set(finite).size === 1) return;
    const target = direction === 'min' ? Math.min(...finite) : Math.max(...finite);
    best[name] = new Set(vals.map((v, i) => v === target ? i : -1).filter(i => i >= 0));
  };

  pick('Fiyat', parseNumber, 'min');
  pick('KM', parseNumber, 'min');
  pick('Yıl', v => Number(v) || NaN, 'max');
  pick('Motor Gücü', parseHp, 'max');
  return best;
}

function createKaportaSummary(parts) {
  const counts = { replaced: 0, painted: 0, local: 0, original: 0 };
  for (const [, status] of parts) {
    if (counts[status[0]] !== undefined) counts[status[0]]++;
  }
  const wrap = document.createElement('div');
  wrap.className = 'kaporta-summary';
  const addPill = (text, cls) => {
    const s = document.createElement('span');
    s.className = 'badge ' + cls;
    s.textContent = text;
    wrap.append(s);
  };
  if (!counts.replaced && !counts.painted && !counts.local) {
    addPill('Hatasız / Boyasız', 'good');
  } else {
    if (counts.replaced) addPill(`${counts.replaced} Değişen`, 'risk');
    if (counts.painted) addPill(`${counts.painted} Boyalı`, 'warn');
    if (counts.local) addPill(`${counts.local} Lokal`, 'warn');
  }
  return wrap;
}

const BEST_LABELS = {
  Fiyat: 'En uygun',
  KM: 'En düşük',
  'Yıl': 'En yeni',
  'Motor Gücü': 'En güçlü'
};

function showValue(cell, name, value, key, isBest) {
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
      const wrap = document.createElement('div');
      wrap.className = 'diagram-wrap';
      const diagram = document.createElement('div');
      diagram.className = 'diagram';
      diagram.append(vehicleDiagram.createCanvas(parts), vehicleDiagram.createLegend());
      wrap.append(diagram, createKaportaSummary(parts));
      diagrams.set(key, { value, element: wrap });
      cell.append(wrap);
      return;
    }
  }
  const normalized = value.toLocaleLowerCase('tr');
  if (['evet', 'hayır', 'var', 'yok'].includes(normalized)) {
    const yes = ['evet', 'var'].includes(normalized);
    const badge = document.createElement('span');
    const favorable = name === 'Ağır Hasar Kayıtlı' ? !yes : yes;
    badge.className = 'badge ' + (favorable ? 'good' : 'risk');
    badge.textContent = yes ? '✓ Evet' : '× Hayır';
    cell.append(badge);
    return;
  }
  cell.textContent = value;
  if (isBest) {
    cell.classList.add('best-cell');
    const tag = document.createElement('span');
    tag.className = 'best-tag';
    tag.textContent = BEST_LABELS[name] || 'En iyi';
    cell.append(tag);
  }
}

async function render() {
  const rawEntries = Object.entries(await chrome.storage.local.get(null))
    .filter(([key]) => key.startsWith('vehicle:'));
  const entries = sortEntries(rawEntries, sortSelect?.value || 'added');
  latestEntries = entries;

  for (const key of diagrams.keys()) {
    if (!entries.some(([id]) => id === key)) diagrams.delete(key);
  }

  table.replaceChildren();
  const count = entries.length;
  document.querySelector('#summary').textContent = count
    ? `${count} araç karşılaştırılıyor.`
    : 'Karşılaştırma listesi boş.';

  differences.disabled = count < 2;
  sortSelect.disabled = count < 2;
  aiButton.disabled = count < 2;
  clearAllBtn.disabled = count === 0;
  emptyState.hidden = count > 0;
  tableWrap.hidden = count === 0;

  if (!count) {
    aiPanel.hidden = true;
    aiButton.setAttribute('aria-expanded', 'false');
    aiButton.textContent = 'Yapay zekâ ile karşılaştır (1–10 puan)';
    return;
  }

  const bestMap = computeBestIndices(entries);
  const head = table.createTHead().insertRow();
  function header(row, text, scope) {
    const th = document.createElement('th');
    th.scope = scope;
    th.textContent = text;
    row.append(th);
    return th;
  }

  header(head, 'Özellik', 'col');
  for (const [key, car] of entries) {
    const th = header(head, '', 'col');
    const link = document.createElement('a');
    link.className = 'car-head-title';
    link.href = car.href;
    link.textContent = car.title;
    link.target = '_blank';
    link.rel = 'noopener';
    th.append(link);

    if (car.fields?.Fiyat) {
      const price = document.createElement('span');
      price.className = 'car-head-price';
      price.textContent = car.fields.Fiyat;
      th.append(price);
    }

    const actions = document.createElement('div');
    actions.className = 'car-head-actions';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn-remove';
    remove.textContent = 'Listeden çıkar';
    remove.onclick = () => chrome.storage.local.remove(key);
    actions.append(remove);
    th.append(actions);

    if (refreshState.has(key)) {
      const status = document.createElement('small');
      status.className = 'car-status';
      status.textContent = refreshState.get(key);
      th.append(status);
    }
  }

  const body = table.createTBody();
  for (const name of comparisonFields.names) {
    const values = entries.map(([, car]) => car.fields[name] || '');
    if (name === 'Garanti' && values.every(value => !value)) continue;
    if (count > 1 && differences.checked && new Set(values).size === 1) continue;
    const row = body.insertRow();
    header(row, name, 'row');
    values.forEach((value, index) =>
      showValue(row.insertCell(), name, value, entries[index][0], Boolean(bestMap[name]?.has(index)))
    );
  }
}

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

function scoreClass(num) {
  if (num >= 8) return 'score-high';
  if (num >= 6) return 'score-mid';
  return 'score-low';
}

function renderComparisonResult(reviewText, remaining) {
  aiPanel.replaceChildren();

  const head = document.createElement('div');
  head.className = 'ai-head';
  const h3 = document.createElement('h3');
  h3.textContent = 'Gemini ilan karşılaştırması';
  head.append(h3);
  if (Number.isInteger(remaining)) {
    const quota = document.createElement('span');
    quota.className = 'ai-quota';
    quota.textContent = `Kalan günlük hak: ${remaining}`;
    head.append(quota);
  }
  aiPanel.append(head);

  const lines = reviewText
    .replace(/\*\*([^*\n]{1,110}:?)\*\*/g, '\n#$1\n')
    .replace(/\s+\*\s+/g, '\n• ')
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);

  // Extract scores for visual scoreboard
  const scores = [];
  for (const raw of lines) {
    if (!/^#/.test(raw)) continue;
    const clean = raw.replace(/^#+\s*/, '').replace(/\*\*/g, '').trim();
    const m = clean.match(/^(.*?)\s*[—–-]\s*(10|[1-9](?:[.,]\d)?)\s*\/\s*10\b/);
    if (m) {
      const scoreNum = Number(m[2].replace(',', '.'));
      scores.push({ label: m[1].trim(), rawScore: m[2].replace(',', '.') + '/10', num: scoreNum });
    }
  }

  if (scores.length >= 2) {
    const maxScore = Math.max(...scores.map(s => s.num));
    const board = document.createElement('div');
    board.className = 'ai-scoreboard';
    for (const item of scores) {
      const card = document.createElement('div');
      card.className = 'ai-score-card' + (item.num === maxScore ? ' winner' : '');
      const top = document.createElement('div');
      top.className = 'ai-score-top';
      const name = document.createElement('span');
      name.textContent = (item.num === maxScore ? '★ ' : '') + item.label;
      const badge = document.createElement('span');
      badge.className = 'kp-score-badge ' + scoreClass(item.num);
      badge.textContent = item.rawScore;
      top.append(name, badge);
      const bar = document.createElement('div');
      bar.className = 'ai-bar';
      const fill = document.createElement('div');
      fill.className = 'ai-bar-fill';
      fill.style.width = `${Math.min(100, Math.max(0, item.num * 10))}%`;
      bar.append(fill);
      card.append(top, bar);
      board.append(card);
    }
    aiPanel.append(board);
  }

  const body = document.createElement('div');
  body.className = 'ai-body';
  let currentContainer = body;
  let inVerdict = false;

  for (const raw of lines) {
    const isHeading = /^#/.test(raw);
    const clean = raw.replace(/^#+\s*/, '').replace(/\*\*/g, '').replace(/^[-*]\s+/, '• ').trim();
    if (!clean) continue;

    if (isHeading) {
      if (/genel öneri|özet|kazanan/i.test(clean)) {
        const box = document.createElement('div');
        box.className = 'ai-verdict';
        const h4 = document.createElement('h4');
        h4.textContent = clean.replace(/:$/, '');
        box.append(h4);
        body.append(box);
        currentContainer = box;
        inVerdict = true;
        continue;
      }
      inVerdict = false;
      currentContainer = body;
      const h4 = document.createElement('h4');
      const scoreMatch = clean.match(/(\b(?:10|[1-9](?:[.,]\d)?)\s*\/\s*10\b)/);
      if (scoreMatch) {
        const idx = scoreMatch.index;
        const num = Number(scoreMatch[1].split('/')[0].replace(',', '.'));
        h4.append(document.createTextNode(clean.slice(0, idx).replace(/[—–-]\s*$/, '').trim()));
        const badge = document.createElement('span');
        badge.className = 'kp-score-badge ' + scoreClass(num);
        badge.textContent = scoreMatch[1].replace(/\s+/g, '');
        h4.append(badge);
        const tail = clean.slice(idx + scoreMatch[1].length).trim();
        if (tail) h4.append(document.createTextNode(' ' + tail));
      } else {
        h4.textContent = clean.replace(/:$/, '');
      }
      currentContainer.append(h4);
    } else {
      const p = document.createElement('p');
      p.textContent = clean;
      if (!inVerdict) {
        if (/puan kazandıran|artıları/i.test(clean)) p.className = 'ai-pro';
        else if (/puan kıran|eksileri/i.test(clean)) p.className = 'ai-con';
      }
      currentContainer.append(p);
    }
  }
  aiPanel.append(body);
}

aiButton.addEventListener('click', async () => {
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

  // Check session cache first to avoid burning daily quota on refresh
  try {
    const cached = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
    if (cached && cached.facts === facts && cached.review) {
      renderComparisonResult(cached.review, cached.remaining);
      lastCompareFacts = facts;
      compareCompleted = true;
      return;
    }
  } catch { /* Ignore storage errors. */ }

  aiButton.disabled = true;
  aiPanel.replaceChildren();
  const head = document.createElement('div');
  head.className = 'ai-head';
  const h3 = document.createElement('h3');
  h3.textContent = 'Gemini ilan karşılaştırması';
  head.append(h3);
  const loading = document.createElement('p');
  loading.textContent = 'Seçili ilanlar 1–10 arasında puanlanıyor ve kıyaslanıyor…';
  aiPanel.append(head, loading);

  try {
    const response = await fetch('https://arac-api.bagatarhan.com.tr/compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ facts }),
      signal: AbortSignal.timeout(35000)
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.review) {
      throw new Error(result?.error || `Karşılaştırma servisi hata verdi (HTTP ${response.status}).`);
    }
    renderComparisonResult(result.review, result.remaining);
    lastCompareFacts = facts;
    compareCompleted = true;
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({
        facts, review: result.review, remaining: result.remaining
      }));
    } catch { /* Ignore storage errors. */ }
  } catch (error) {
    aiPanel.replaceChildren();
    aiPanel.append(head);
    const errP = document.createElement('p');
    errP.textContent = error?.name === 'TimeoutError'
      ? 'Karşılaştırma isteği zaman aşımına uğradı.'
      : (error?.message || 'Karşılaştırma servisine ulaşılamadı.');
    aiPanel.append(errP);
  } finally {
    aiButton.disabled = latestEntries.length < 2;
  }
});

clearAllBtn.addEventListener('click', async () => {
  if (!latestEntries.length) return;
  const keys = latestEntries.map(([key]) => key);
  await chrome.storage.local.remove(keys);
});

sortSelect.onchange = render;
differences.onchange = render;
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && Object.keys(changes).some(key => key.startsWith('vehicle:'))) render();
});
render().then(refreshSavedListings);
