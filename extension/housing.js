const storage = chrome.storage.local;
const prefix = 'housing:';
const view = document.querySelector('#view');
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
const textFields = ['title', 'location', 'rooms', 'age', 'floor', 'heating'];
const numericFields = ['price', 'area', 'grossArea', 'dues', 'deposit', 'fee'];
let editingKey;
let renderVersion = 0;

function money(value) {
  return Number.isFinite(value) ? moneyFormat.format(value) : 'Belirtilmemiş';
}

function area(value) {
  return Number.isFinite(value) ? areaFormat.format(value) + ' m²' : 'Belirtilmemiş';
}

function netUnitPrice(home) {
  return Number.isFinite(home.area) && home.area > 0 ? home.price / home.area : null;
}

function entryCost(home) {
  const amounts = [home.price, home.deposit, home.fee];
  return amounts.every(Number.isFinite) ? amounts.reduce((sum, amount) => sum + amount, 0) : null;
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
  const entries = Object.entries(records).filter(([key, home]) => key.startsWith(prefix) && home?.type === type);
  const renting = type === 'rent';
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
  }

  const body = table.createTBody();
  function addRow(label, value, { metric = false, hint } = {}) {
    const row = body.insertRow();
    if (metric) row.className = 'metric';
    header(row, label, 'row');
    for (const [, home] of entries) {
      const cell = row.insertCell();
      cell.textContent = value(home) || 'Belirtilmemiş';
      const note = hint?.(home);
      if (note) {
        const detail = document.createElement('p');
        detail.className = 'hint';
        detail.textContent = note;
        cell.append(detail);
      }
    }
  }

  addRow(renting ? 'Aylık kira' : 'Satış fiyatı', home => money(home.price));
  addRow('Net m² fiyatı', home => {
    const value = netUnitPrice(home);
    return Number.isFinite(value) ? money(value) + '/m²' + (renting ? '/ay' : '') : 'Hesaplanamadı';
  }, { metric: true, hint: home => Number.isFinite(home.area) ? '' : 'Net alan gerekli.' });
  if (renting) {
    addRow('Giriş maliyeti', home => {
      const total = entryCost(home);
      return Number.isFinite(total) ? money(total) : 'Eksik bilgi';
    }, { metric: true, hint: home => {
      const missing = [];
      if (!Number.isFinite(home.deposit)) missing.push('depozito');
      if (!Number.isFinite(home.fee)) missing.push('emlakçı ücreti');
      return missing.length ? 'Eksik kalem: ' + missing.join(', ') + '.' : 'İlk kira + depozito + emlakçı ücreti';
    } });
    addRow('Depozito', home => money(home.deposit));
    addRow('Emlakçı ücreti', home => money(home.fee));
  }
  addRow('Net alan', home => area(home.area));
  addRow('Brüt alan', home => area(home.grossArea));
  addRow('İlçe / Mahalle', home => home.location);
  addRow('Oda sayısı', home => home.rooms);
  addRow('Bina yaşı', home => home.age);
  addRow('Kat', home => home.floor);
  addRow('Isınma', home => home.heating);
  addRow('Aidat / ay', home => money(home.dues));
}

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
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === 'local' && Object.keys(changes).some(key => key.startsWith(prefix))) render();
});
render();
