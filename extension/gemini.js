const input = document.querySelector('#key');
const save = document.querySelector('#save');
const remove = document.querySelector('#remove');
const result = document.querySelector('#result');

function show(message, error = false) {
  result.textContent = message;
  result.classList.toggle('error', error);
}

async function refresh() {
  const { geminiKey } = await chrome.storage.session.get('geminiKey');
  remove.disabled = !geminiKey;
  input.placeholder = geminiKey ? 'Değiştirmek için yeni anahtarı yapıştır' : 'Anahtarını buraya yapıştır';
  show(geminiKey ? 'Bu oturumda anahtar kayıtlı.' : 'Henüz anahtar eklenmedi.');
}

save.addEventListener('click', async () => {
  const key = input.value.trim();
  if (!/^[A-Za-z0-9._-]{20,512}$/.test(key)) return show('Anahtarın tamamını yapıştır.', true);
  save.disabled = input.disabled = remove.disabled = true;
  show('Google bağlantısı kontrol ediliyor…');
  try {
    const reply = await chrome.runtime.sendMessage({ type: 'test-gemini-key', key });
    if (!reply?.ok) return show(reply?.error || 'Anahtar doğrulanamadı.', true);
    await chrome.storage.local.set({ ai: true });
    await chrome.storage.session.set({ geminiKey: key });
    input.value = '';
    show('Gemini etkinleştirildi. İlan detayında “Gemini ile incele”ye tıkla. Düğme görünmezse ilanı yenile.');
  } catch {
    show('Anahtar kaydedilemedi. Sayfayı yenileyip tekrar dene.', true);
  } finally {
    save.disabled = input.disabled = false;
    remove.disabled = !(await chrome.storage.session.get('geminiKey')).geminiKey;
  }
});

remove.addEventListener('click', async () => {
  try {
    await chrome.storage.session.remove('geminiKey');
    input.value = '';
    await refresh();
    show('Anahtar bu oturumdan silindi.');
  } catch {
    show('Anahtar silinemedi. Tekrar dene.', true);
  }
});

refresh().catch(() => show('Oturum bilgisi okunamadı.', true));
