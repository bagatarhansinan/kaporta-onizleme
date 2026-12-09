const storage = chrome.storage.local;
const prefix = 'housing:';
const view = document.querySelector('#view');
const sort = document.querySelector('#sort');
const diff = document.querySelector('#diff');
const aiButton = document.querySelector('#compare-ai');
const aiStatus = document.querySelector('#ai-status');
const editor = document.querySelector('#editor');
const form = document.querySelector('#housing-form');
const formError = document.querySelector('#form-error');
const status = document.querySelector('#status');
const table = document.querySelector('#homes');
const tableWrap = document.querySelector('#table-wrap');
const empty = document.querySelector('#empty');
const save = document.querySelector('#save');
const cancel = document.querySelector('#cancel');
const moneyFormat = new Intl.NumberFormat('tr-TR', {
  style: 'currency', currency: 'TRY', minimumFractionDigits: 0, maximumFractionDigits: 2
});
const areaFormat = new Intl.NumberFormat('tr-TR', { maximumFractionDigits: 2 });
const textFields = ['title', 'location', 'rooms', 'age', 'floor', 'heating', 'elevator', 'parking', 'balcony'];
const numericFields = ['price', 'area', 'grossArea', 'dues', 'deposit', 'fee'];
let editingKey;
let renderVersion = 0;
let currentComparison;
let aiResult;
let aiPending = false;
const aiLimit = 6;

function money(value) {
  return Number.isFinite(value) ? moneyFormat.format(value) : 'Belirtilmemiş';
}

function area(value) {
  return Number.isFinite(value) ? areaFormat.format(value) + ' m²' : 'Belirtilmemiş';
}

function unitPrice(home, field) {
  return Number.isFinite(home.price) && home.price > 0 && home[field] > 0 ? home.price / home[field] : null;
}

function entryCost(home) {
  const amounts = [home.price, home.deposit, home.fee];
  return amounts.every(Number.isFinite) ? amounts.reduce((sum, amount) => sum + amount, 0) : null;
}

function sortHomes(entries) {
  const options = {
    price: home => home.price,
    unit: home => unitPrice(home, 'grossArea'),
    area: home => Number.isFinite(home.area) ? -home.area : null,
    entry: entryCost
  };
  const read = options[sort.value];
  return read ? [...entries].sort(([, a], [, b]) => {
    const first = read(a), second = read(b);
    return (Number.isFinite(first) ? first : Infinity) - (Number.isFinite(second) ? second : Infinity);
  }) : entries;
}

function makeComparison(entries, type) {
  const ids = entries.map(([key]) => key);
  const homes = entries.map(([, home]) => Object.fromEntries(numericFields
    .filter(field => Number.isFinite(home[field])).map(field => [field, home[field]])));
  return { ids, homes, type, key: JSON.stringify([ids, homes, type]) };
}

function addScore(cell, score) {
  const details = document.createElement('details');
  details.className = 'home-score';
  const summary = document.createElement('summary');
  summary.textContent = score.score + '/10';
  summary.title = 'Puanın gerekçesini göster';
  const reason = document.createElement('p');
  reason.textContent = score.reason;
  details.append(summary, reason);
  cell.append(details);
}

function updateEditorType() {
  const renting = form.elements.type.value === 'rent';
  const fields = document.querySelector('#rent-fields');
  fields.hidden = !renting;
  fields.disabled = !renting;
  document.querySelector('#price-label').textContent = renting ? 'Aylık kira (TL)' : 'Satış fiyatı (TL)';
}

function openEditor(key, home) {
  editingKey = key;
  form.reset();
  formError.textContent = '';
  for (const name of [...textFields, ...numericFields, 'url']) {
    form.elements[name].value = home?.[name] ?? '';
  }
  form.elements.type.value = home?.type ?? view.value;
  document.querySelector('#editor-title').textContent = key ? 'Konut bilgilerini düzenle' : 'Konut ekle';
  updateEditorType();
  editor.showModal();
  form.elements.title.focus();
}

function header(row, label, scope) {
  const cell = document.createElement('th');
  cell.scope = scope;
  cell.textContent = label;
  row.append(cell);
  return cell;
}

function button(text, action) {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = text;
  element.addEventListener('click', action);
  return element;
}

function httpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
  } catch {
    return '';
  }
}

async function render() {
  const version = ++renderVersion;
  let records;
  try {
    records = await storage.get(null);
  } catch {
    if (version === renderVersion) status.textContent = 'Kayıtlı konutlar yüklenemedi. Sayfayı yenileyip tekrar dene.';
    return;
  }
  if (version !== renderVersion) return;
  const type = view.value;
  const renting = type === 'rent';
  sort.querySelector('[value="entry"]').disabled = !renting;
  if (!renting && sort.value === 'entry') sort.value = '';
  const saved = Object.entries(records).filter(([key, home]) => key.startsWith(prefix) && home?.type === type);
  const entries = sortHomes(saved);
  currentComparison = makeComparison(saved, type);
  const scores = aiResult?.key === currentComparison.key ? aiResult.scores : null;
  const aiAvailable = entries.length >= 2 && entries.length <= aiLimit &&
    currentComparison.homes.every(home => home.price > 0);
  aiButton.disabled = aiPending || !aiAvailable || Boolean(scores);
  if (!aiPending) {
    aiStatus.textContent = scores ? aiResult.summary : entries.length > aiLimit
      ? 'Yapay zekâ ile en fazla 6 konut karşılaştırılabilir.'
      : entries.length >= 2 && !aiAvailable ? 'Yapay zekâ karşılaştırması için her konuta fiyat gir.' : '';
  }
  diff.disabled = entries.length < 2;
  sort.disabled = entries.length < 2;
  table.replaceChildren();
  tableWrap.hidden = !entries.length;
  empty.hidden = Boolean(entries.length);
  if (!entries.length) return;

  const heading = table.createTHead().insertRow();
  header(heading, 'Özellik', 'col');
  for (const [key, home] of entries) {
    const cell = header(heading, '', 'col');
    const url = httpsUrl(home.url);
    const name = document.createElement(url ? 'a' : 'span');
    name.className = 'home-name';
    name.textContent = home.title;
    if (url) {
      name.href = url;
      name.target = '_blank';
      name.rel = 'noopener noreferrer';
    }
    const actions = document.createElement('div');
    actions.className = 'home-actions';
    const edit = button('Düzenle', () => openEditor(key, home));
    edit.setAttribute('aria-label', home.title + ' kaydını düzenle');
    const remove = button('Listeden çıkar', async () => {
      remove.disabled = true;
      try {
        await storage.remove(key);
        status.textContent = home.title + ' listeden çıkarıldı.';
        document.querySelector('#add').focus();
      } catch {
        status.textContent = 'Konut listeden çıkarılamadı.';
        remove.disabled = false;
      }
    });
    remove.setAttribute('aria-label', home.title + ' kaydını listeden çıkar');
    actions.append(edit, remove);
    cell.append(name, actions);
    const score = scores?.get(key);
    if (score) addScore(cell, score);
  }

  const body = table.createTBody();
  function addRow(label, value, { metric = false, hint, link, rank, goal = 'min' } = {}) {
    const values = entries.map((entry) => value(entry[1], entry[0]) || 'Belirtilmemiş');
    const notes = entries.map((entry) => hint?.(entry[1], entry[0]) || '');
    const links = entries.map((entry) => link?.(entry[1]));
    if (diff.checked && entries.length > 1 &&
        !links.some(Boolean) && values.every((text, index) => text === values[0] && notes[index] === notes[0])) return;
    const rankings = entries.map(([, home]) => rank?.(home));
    const known = rankings.filter(Number.isFinite);
    const best = new Set(known).size > 1 ? (goal === 'max' ? Math.max(...known) : Math.min(...known)) : null;
    const row = body.insertRow();
    if (metric) row.className = 'metric';
    header(row, label, 'row');
    for (const [index, text] of values.entries()) {
      const cell = row.insertCell();
      cell.textContent = text;
      if (best !== null && rankings[index] === best) {
        cell.classList.add('best-value');
        const tag = document.createElement('small');
        tag.textContent = goal === 'max' ? 'En büyük' : 'En düşük';
        cell.append(tag);
      }
      const note = notes[index];
      if (note) {
        const detail = document.createElement('p');
        detail.className = 'hint';
        detail.textContent = note;
        cell.append(detail);
      }
      const action = links[index];
      if (action) {
        const anchor = document.createElement('a');
        anchor.href = action.href;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.textContent = 'Endeksi oku';
        cell.append(' ', anchor);
      }
    }
  }

  addRow(renting ? 'Aylık kira' : 'Satış fiyatı', home => money(home.price), { rank: home => home.price });
  addRow('Brüt m² fiyatı', home => {
    const value = unitPrice(home, 'grossArea');
    return Number.isFinite(value) ? money(value) + '/m²' + (renting ? '/ay' : '') : 'Hesaplanamadı';
  }, { metric: true, rank: home => unitPrice(home, 'grossArea') });
  addRow('Net m² fiyatı', home => {
    const value = unitPrice(home, 'area');
    return Number.isFinite(value) ? money(value) + '/m²' + (renting ? '/ay' : '') : 'Hesaplanamadı';
  }, { metric: true, rank: home => unitPrice(home, 'area') });
  if (!renting) {
    const assessment = home => {
      const listing = kaportaHousingIndex.listingUrl(home.url);
      return listing && kaportaHousingIndex.compare(unitPrice(home, 'grossArea'), records[kaportaHousingIndex.prefix + listing.id]);
    };
    addRow('Emlak Endeksi', home => assessment(home)?.label ||
      (unitPrice(home, 'grossArea') ? 'Endeks bekleniyor' : 'Brüt alan ve fiyat gerekli'), {
      hint: home => assessment(home)?.description,
      link: home => !assessment(home) && kaportaHousingIndex.listingUrl(home.url)
    });
  }
  if (renting) {
    addRow('Giriş maliyeti', home => {
      const total = entryCost(home);
      return Number.isFinite(total) ? money(total) : 'Eksik bilgi';
    }, { metric: true, rank: entryCost, hint: home => {
      const missing = [];
      if (!Number.isFinite(home.deposit)) missing.push('depozito');
      if (!Number.isFinite(home.fee)) missing.push('emlakçı ücreti');
      return missing.length ? 'Eksik kalem: ' + missing.join(', ') + '.' : 'İlk kira + depozito + emlakçı ücreti';
    } });
    addRow('Depozito', home => money(home.deposit));
    addRow('Emlakçı ücreti', home => money(home.fee));
  }
  addRow('Net alan', home => area(home.area), { rank: home => home.area, goal: 'max' });
  addRow('Brüt alan', home => area(home.grossArea), { rank: home => home.grossArea, goal: 'max' });
  addRow('İlçe / Mahalle', home => home.location);
  addRow('Oda sayısı', home => home.rooms);
  addRow('Bina yaşı', home => home.age);
  addRow('Kat', home => home.floor);
  addRow('Isınma', home => home.heating);
  addRow('Asansör', home => home.elevator);
  addRow('Otopark', home => home.parking);
  addRow('Balkon', home => home.balcony);
  addRow('Aidat / ay', home => money(home.dues), { rank: home => home.dues });
}

aiButton.addEventListener('click', async () => {
  const request = currentComparison;
  if (!request || aiButton.disabled || aiResult?.key === request.key) return;
  aiPending = true;
  aiButton.disabled = true;
  aiStatus.textContent = 'Konutlar değerlendiriliyor…';
  let message = '';
  try {
    const response = await fetch('https://arac-api.bagatarhan.com.tr/housing-compare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: request.type, homes: request.homes }),
      signal: AbortSignal.timeout(35000)
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !Array.isArray(result?.scores)) {
      throw new Error(result?.error || 'Konut karşılaştırması şu anda yapılamıyor.');
    }
    aiResult = {
      key: request.key,
      scores: new Map(result.scores.map(item => [request.ids[item.index - 1], item])),
      summary: [result.summary, Number.isInteger(result.remaining) ? 'Kalan günlük hak: ' + result.remaining : ''].filter(Boolean).join(' ')
    };
  } catch (error) {
    message = error.name === 'TimeoutError' ? 'Karşılaştırma zaman aşımına uğradı. Tekrar dene.' : error.message;
  } finally {
    aiPending = false;
    await render();
    if (message && currentComparison?.key === request.key) aiStatus.textContent = message;
  }
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (save.disabled) return;
  formError.textContent = '';
  const data = new FormData(form);
  const home = { type: data.get('type') };
  for (const name of textFields) home[name] = data.get(name).trim();
  for (const name of numericFields) {
    const value = data.get(name);
    home[name] = value ? Number(value) : null;
  }
  if (!home.title) {
    formError.textContent = 'Konut adını gir.';
    form.elements.title.focus();
    return;
  }
  const url = data.get('url').trim();
  home.url = url ? httpsUrl(url) : '';
  if (url && !home.url) {
    formError.textContent = 'İlan bağlantısı https:// ile başlamalı ve kullanıcı bilgisi içermemeli.';
    form.elements.url.focus();
    return;
  }

  save.disabled = true;
  cancel.disabled = true;
  try {
    const key = editingKey ?? prefix + crypto.randomUUID();
    await storage.set({ [key]: home });
    view.value = home.type;
    editor.close();
    status.textContent = home.title + ' kaydedildi.';
    await render();
  } catch {
    formError.textContent = 'Konut kaydedilemedi. Tekrar dene.';
  } finally {
    save.disabled = false;
    cancel.disabled = false;
  }
});

document.querySelector('#add').addEventListener('click', () => openEditor());
cancel.addEventListener('click', () => editor.close());
editor.addEventListener('cancel', event => {
  if (save.disabled) event.preventDefault();
});
form.elements.type.addEventListener('change', updateEditorType);
view.addEventListener('change', render);
sort.addEventListener('change', render);
diff.addEventListener('change', render);
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'local' && Object.keys(changes).some(key => key.startsWith(prefix) ||
      key.startsWith(kaportaHousingIndex.prefix))) render();
});
render();
