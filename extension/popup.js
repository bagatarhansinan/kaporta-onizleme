const controls = [...document.querySelectorAll('input[type="checkbox"]')];
const status = document.querySelector('#settings-status');
const compareLink = document.querySelector('a[href="compare.html"]');

async function updateCompareCount() {
  if (!compareLink) return;
  const store = chrome.storage.local;
  const keys = store.getKeys ? await store.getKeys() : Object.keys(await store.get(null));
  const count = keys.filter(key => key.startsWith('vehicle:')).length;
  compareLink.textContent = count
    ? `Seçilen araçları karşılaştır (${count}) ↗`
    : 'Seçilen araçları karşılaştır ↗';
}

async function initialize() {
  await updateCompareCount();
  const values = await chrome.storage.local.get(controls.map(input => input.id));
  for (const input of controls) {
    input.checked = values[input.id] !== false;
    input.disabled = false;
    input.addEventListener('change', async () => {
      input.disabled = true;
      try {
        await chrome.storage.local.set({ [input.id]: input.checked });
        status.textContent = '';
      } catch {
        input.checked = !input.checked;
        status.textContent = 'Ayar kaydedilemedi.';
      } finally {
        input.disabled = false;
      }
    });
  }
}
initialize().catch(() => { status.textContent = 'Ayarlar okunamadı.'; });
