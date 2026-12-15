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
const statusCells = new Map();
const vehicles = new Map();
let initializing = true;
const changedDuringLoad = new Set();
let renderTimer;
function setRefreshStatus(key, message) {
  if (message) refreshState.set(key, message);
  else refreshState.delete(key);
  const cell = statusCells.get(key);
  if (cell) {
    cell.hidden = !message;
    cell.textContent = message || '';
  }
}
let latestEntries = [];
let scoresByKey = new Map();
let comparisonPending = false;
let lastComparisonKey = '';
const COMPARE_LABEL = 'Gemini ile karşılaştır';

const SESSION_KEY = 'kp-last-ai-compare';

function parseNumber(text, minimum = 1) {
  if (text == null || text === '') return NaN;
  if (/USD|EUR|[$€]/i.test(String(text))) return NaN;
  const cleaned = String(text).replace(/[^\d.,]/g, '').replace(/\.(?=\d{3}\b)/g, '').replace(',', '.');
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return NaN;
  const num = Number(cleaned);
  return cleaned && Number.isFinite(num) && num >= minimum ? num : NaN;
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
      const ka = parseNumber(a.fields?.KM, 0), kb = parseNumber(b.fields?.KM, 0);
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
  pick('KM', value => parseNumber(value, 0), 'min');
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
    if (counts.original === vehicleDiagram.partCount) addPill('Tüm parçalar orijinal olarak beyan edilmiş', 'good');
    else addPill('Kaporta bilgisi kısmi', 'warn');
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
  clearTimeout(renderTimer);
  renderTimer = null;
  const rawEntries = [...vehicles];
  statusCells.clear();

  latestEntries = rawEntries;
  const currentKey = comparisonKey(rawEntries);
  if (lastComparisonKey && lastComparisonKey !== currentKey) hideComparison();
  const showScores = !aiPanel.hidden && lastComparisonKey === currentKey;

  const entries = comparisonUI.sort(sortEntries(rawEntries, sortSelect.value), showScores && scoresByKey);
  comparisonUI.start(entries, render);
  for (const key of diagrams.keys()) if (!vehicles.has(key)) diagrams.delete(key);

  table.replaceChildren();
  const count = entries.length;
  document.querySelector('#summary').textContent = count
    ? `${count} araç karşılaştırılıyor.`
    : 'Karşılaştırma listesi boş.';

  differences.disabled = count < 2;
  sortSelect.disabled = count < 2;
  aiButton.disabled = comparisonPending || count < 2;
  clearAllBtn.disabled = count === 0;
  emptyState.hidden = count > 0;
  tableWrap.hidden = count === 0;

  if (!count) {
    hideComparison();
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
    const score = showScores && scoresByKey.get(key);
    if (score) th.append(createScoreDetails(score));

    const status = document.createElement('small');
    status.className = 'car-status';
    statusCells.set(key, status);
    setRefreshStatus(key, refreshState.get(key));
    th.append(status);
  }

  const body = table.createTBody();
  for (const name of ['Fiyat', ...comparisonFields.names.filter(name => name !== 'Fiyat')]) {
    const values = entries.map(([, car]) => String(car.fields?.[name] ?? ''));
    if (values.every(value => !value)) continue;
    if (count > 1 && differences.checked && new Set(values).size === 1) continue;
    const row = body.insertRow();
    header(row, name, 'row');
    values.forEach((value, index) =>
      showValue(row.insertCell(), name, value, entries[index][0], Boolean(bestMap[name]?.has(index)))
    );
  }
  comparisonUI.finish(entries);
}

async function refreshSavedListings() {
  for (const [key, car] of latestEntries) {
    if (!key.startsWith('vehicle:') || !car || comparisonFields.hasDetails(car.fields)) continue;
    const listing = /^https:\/\/(?:www\.)?sahibinden\.com\/ilan\/vasita-(?:otomobil|arazi-suv-pickup)-[^/?#]+-(\d+)\/detay\/?$/.exec(car.href);
    if (!listing || key !== 'vehicle:' + listing[1]) continue;
    if (!vehicles.has(key) || comparisonFields.hasDetails(vehicles.get(key).fields)) continue;
    setRefreshStatus(key, 'İlan okunuyor…');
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
        if (Object.keys(fields).some(name => latest.fields?.[name] !== fields[name])) {
          await chrome.storage.local.set({ [key]: { ...latest, fields: merged } });
        }
        if (!comparisonFields.hasDetails(merged)) {
          setRefreshStatus(key, 'Bazı bilgiler eksik.');
        } else {
          setRefreshStatus(key);
        }
      } else {
        throw new Error();
      }
    } catch {
      setRefreshStatus(key, 'Detay okunamadı. İlanı açarak güncelle.');
    }
  }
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
  }).join('\n\n');
}

function comparisonKey(entries, facts = buildCompareFacts(entries)) {
  return JSON.stringify([entries.map(([key]) => key), facts]);
}

function hideComparison() {
  aiPanel.hidden = true;
  aiButton.setAttribute('aria-expanded', 'false');
  aiButton.textContent = COMPARE_LABEL;
}

function scoreClass(num) {
  if (num >= 8) return 'score-high';
  if (num >= 6) return 'score-mid';
  return 'score-low';
}

function parseListingScores(reviewText, entries) {
  const scores = new Map();
  let score;
  for (const raw of reviewText.split(/\r?\n/)) {
    const line = raw.replace(/\*\*/g, '').replace(/^\s*(?:#+|[-*])\s*/, '').trim();
    if (!line) continue;
    const heading = /^İlan\s+(\d+)\s*[:—–-]\s*(10|[1-9](?:[.,]\d)?)\s*\/\s*10\b(.*)$/iu.exec(line);
    if (heading) {
      const entry = entries[Number(heading[1]) - 1];
      score = entry && { value: heading[2], reasons: [] };
      if (score) {
        scores.set(entry[0], score);
        const reason = heading[3].replace(/^\s*[:—–-]\s*/, '').trim();
        if (reason) score.reasons.push(reason);
      }
      continue;
    }
    if (/^(?:genel öneri|genel değerlendirme|sonuç|özet|kazanan)\b/iu.test(line)) score = null;
    if (score) score.reasons.push(line);
  }
  return scores;
}

function createScoreDetails(score) {
  const details = document.createElement('details');
  details.className = 'car-score';
  const summary = document.createElement('summary');
  summary.className = 'kp-score-badge ' + scoreClass(Number(score.value.replace(',', '.')));
  summary.textContent = score.value + '/10';
  summary.title = 'Puanın gerekçesini göster';
  details.append(summary);
  for (const reason of score.reasons.length ? score.reasons : ['Bu puan için gerekçe verilmedi.']) {
    const paragraph = document.createElement('p');
    paragraph.textContent = reason;
    details.append(paragraph);
  }
  return details;
}

function renderComparisonResult(reviewText, entries, key) {
  if (key !== comparisonKey(latestEntries)) {
    hideComparison();
    return;
  }
  const scores = parseListingScores(reviewText, entries);
  if (!scores.size) throw new Error('İlan puanları okunamadı. Tekrar deneyebilirsin.');
  scoresByKey = scores;
  lastComparisonKey = key;
  const messages = [];
  if (scores.size < entries.length) messages.push('Bazı ilanlar için puan alınamadı.');
  aiPanel.textContent = messages.join(' ');
  return render();
}

aiButton.addEventListener('click', async () => {
  if (comparisonPending || latestEntries.length < 2) return;
  const entries = latestEntries;
  const facts = buildCompareFacts(entries);
  const key = comparisonKey(entries, facts);
  const changed = key !== lastComparisonKey;

  if (!aiPanel.hidden && !changed) {
    hideComparison();
    await render();
    return;
  }

  aiPanel.hidden = false;
  aiButton.setAttribute('aria-expanded', 'true');
  aiButton.textContent = 'Karşılaştırmayı kapat';
  if (!changed) {
    await render();
    return;
  }

  lastComparisonKey = '';
  if (facts.length > 15500) {
    aiPanel.textContent = 'Karşılaştırma çok uzun. İlan sayısını azaltıp tekrar dene.';
    aiButton.textContent = COMPARE_LABEL;
    return;
  }

  // Check session cache first to avoid burning Gemini quota on refresh
  try {
    const cached = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null');
    if (cached && cached.key === key && cached.review) {
      await renderComparisonResult(cached.review, entries, key);
      return;
    }
  } catch { /* Ignore storage errors. */ }

  comparisonPending = true;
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
    const result = await chrome.runtime.sendMessage({ type: 'gemini-compare', facts });
    if (!result?.review) throw new Error(result?.error || 'Karşılaştırma yapılamadı.');
    await renderComparisonResult(result.review, entries, key);
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({
        key, review: result.review
      }));
    } catch { /* Ignore storage errors. */ }
  } catch (error) {
    if (key !== comparisonKey(latestEntries)) {
      hideComparison();
      return;
    }
    aiButton.textContent = COMPARE_LABEL;
    aiPanel.replaceChildren();
    aiPanel.append(head);
    const errP = document.createElement('p');
    errP.textContent = error?.name === 'TimeoutError'
      ? 'Karşılaştırma isteği zaman aşımına uğradı.'
      : (error?.message || 'Karşılaştırma servisine ulaşılamadı.');
    aiPanel.append(errP);
  } finally {
    comparisonPending = false;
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
  if (area !== 'local') return;
  for (const [key, { newValue }] of Object.entries(changes)) {
    if (!key.startsWith('vehicle:')) continue;
    if (initializing) changedDuringLoad.add(key);
    if (typeof newValue?.href === 'string') vehicles.set(key, newValue);
    else {
      vehicles.delete(key);
      refreshState.delete(key);
    }
    if (!initializing && !renderTimer) renderTimer = setTimeout(render, 30);
  }
});

async function initializeComparison() {
  const saved = await chrome.storage.local.get(null);
  for (const [key, car] of Object.entries(saved)) {
    if (key.startsWith('vehicle:') && typeof car?.href === 'string' && !changedDuringLoad.has(key)) {
      vehicles.set(key, car);
    }
  }
  changedDuringLoad.clear();
  initializing = false;
  await render();
  await refreshSavedListings();
}
initializeComparison().catch(() => {
  document.querySelector('#summary').textContent = 'Araçlar yüklenemedi. Sayfayı yenileyip tekrar dene.';
});
