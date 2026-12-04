const kaportaSettings = (() => {
  const keys = ['preview', 'video', 'ai'];
  function apply(key, enabled) {
    document.documentElement.toggleAttribute('data-kp-no-' + key, enabled === false);
  }
  chrome.storage.local.get(keys).then(values => {
    for (const key of keys) apply(key, values[key]);
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const key of keys) if (changes[key]) apply(key, changes[key].newValue);
  });
  return { disabled: key => document.documentElement.hasAttribute('data-kp-no-' + key) };
})();

function parseKaportaUrl(value) {
  try {
    return new URL(value, location.href);
  } catch {
    return null;
  }
}
