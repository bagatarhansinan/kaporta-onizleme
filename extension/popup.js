const $ = id => document.getElementById(id);
const controls = [...document.querySelectorAll('input[type="checkbox"]')];
let current = 'home';
let originButton;
function show(page) {
  if (current === 'home') originButton = document.activeElement;
  current = page;
  $('home').hidden = page !== 'home';
  $('panel').hidden = page === 'home';
  for (const id of ['details','preferences','message']) $(id).hidden = id !== page;
  $('status').textContent = '';
  if (page === 'home') originButton?.focus();
  else $('back').focus();
}
$('settings').onclick = () => show('preferences');
$('back').onclick = () => show(current === 'message' ? 'details' : 'home');
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && current !== 'home') {
    event.preventDefault();
    $('back').click();
  }
});
$('listing').onclick = $('check').onclick = () => show('details');
$('ask').onclick = () => show('message');
$('copy').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('draft').value);
    $('status').textContent = 'Mesaj kopyalandı.';
  } catch {
    $('draft').select();
    $('status').textContent = 'Seçili mesajı Ctrl + C ile kopyalayabilirsin.';
  }
};

function drawDial(count) {
  const lines = [];
  const end = Math.min(70, count * 11);
  for (let i = 0; i <= 70; i++) {
    const line = document.createElementNS('http://www.w3.org/2000/svg','path');
    line.setAttribute('transform','translate(170 154) rotate(' + (-108 + i * 216 / 70) + ')');
    line.setAttribute('d', i === end && count ? 'M0 -138V-93' : i%5 ? 'M0 -137V-124' : 'M0 -137V-114');
    line.setAttribute('stroke',count && i <= end ? '#ffe153' : '#55595c');
    line.setAttribute('stroke-width',i%5 && i !== end ? 1.6 : 3);
    lines.push(line);
  }
  $('dial').replaceChildren(...lines);
}

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}
function render(data) {
  const {home,detail,title,issues = [], compared = 0} = data;
  const enabled = $('checks').checked;
  const count = issues.length;
  document.body.classList.toggle('housing', !!home);
  $('home-title').textContent = detail ? (data.rent ? 'Kiralık' : 'Satılık') + '\n' + (data.rooms || 'konut') : 'Konut\nilanları';
  $('listing-name').textContent = title || 'Araç veya konut ilanı aç';
  $('listing-name').title = title || '';
  $('check').disabled = $('listing').disabled = !detail || !enabled;
  $('check').classList.toggle('warning',count > 0);
  $('total').textContent = count ? String(count).padStart(home ? 1 : 2,'0') :
    home ? '' : compared ? '✓' : '—';
  $('caption').textContent = !enabled ? 'İlan kontrolü kapalı' : !detail ? 'İlan detayında kontrol et' :
    count ? (home ? 'bilgi uyuşmuyor' : 'Kontrol edilecek bilgi') :
      compared ? 'Uyuşmazlık görülmedi' : 'Karşılaştırılabilir veri yok';
  if (!home) drawDial(count);
  $('subject').textContent = title || '';
  $('report').textContent = count ? count + ' bilgi uyuşmuyor' : compared ? 'Uyuşmazlık görülmedi' : 'Yeterli bilgi yok';
  $('note').textContent = compared ? compared + ' alan kontrol edildi. Eksik bilgiler sayılmadı. İlan beyanlarını satıcıyla doğrula.' :
    'Açıklamada ve teknik bilgilerde karşılaştırılabilecek açık bir ifade bulunamadı.';
  $('evidence').replaceChildren();
  for (const issue of issues) {
    const section = document.createElement('section');
    section.append(element('strong',issue.label));
    for (const [label,value,tag] of [['Açıklama',issue.claim,'mark'],[issue.label === 'Kaporta' ? 'Kaporta şeması' : 'Teknik bilgiler',issue.actual,'b']]) {
      const line = document.createElement('div');
      line.append(element('span',label),element(tag,value));
      section.append(line);
    }
    $('evidence').append(section);
  }
  $('ask').hidden = !count;
  $('draft').value = 'Merhaba, ilanınızla ilgileniyorum.\n\n' + issues.map(issue => issue.question).join('\n');
}

async function inspect() {
  const [tab] = await chrome.tabs.query({active:true,currentWindow:true});
  const data = tab?.id && await chrome.tabs.sendMessage(tab.id, {
    type:'listing-check', enabled:$('checks').checked
  }, {frameId:0}).catch(() => null);
  render(data || {});
  if (!data && /^https:\/\/(?:www\.)?sahibinden\.com\/ilan\//.test(tab?.url || '')) {
    $('caption').textContent = 'İlan sekmesini yenile';
  }
}

async function initialize() {
  const store = chrome.storage.local;
  const values = await store.get(controls.map(input => input.id));
  for (const input of controls) {
    input.checked = values[input.id] !== false;
    input.disabled = false;
    input.onchange = async () => {
      input.disabled = true;
      try {
        await store.set({ [input.id]: input.checked });
        $('status').textContent = '';
      } catch {
        input.checked = !input.checked;
        $('status').textContent = 'Ayar kaydedilemedi.';
      } finally { input.disabled = false; }
      if (input.id === 'checks') await inspect();
    };
  }
  await Promise.all([inspect(), (async () => {
    const keys = store.getKeys ? await store.getKeys() : Object.keys(await store.get(null));
    $('cars').textContent = keys.filter(key => key.startsWith('vehicle:')).length;
    $('homes').textContent = keys.filter(key => key.startsWith('housing:')).length;
  })(), (async () => {
    const ready = !!(await chrome.storage.session.get('geminiKey')).geminiKey;
    $('key-status').textContent = ready ? 'Anahtar kayıtlı' : 'Anahtar ekle';
    $('key-status').classList.toggle('ready',ready);
  })()]);
}
initialize().catch(() => { $('status').textContent = 'Menü yüklenemedi. Uzantıyı tekrar aç.'; });
