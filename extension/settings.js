const kaportaSettings = (() => {
  const keys = ['preview', 'video', 'ai', 'checks'];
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

function listingHeading() {
  return document.querySelector('.classifiedDetailTitle') ||
    document.querySelector('#classifiedDetail h1, .classifiedDetail h1, main h1, h1[itemprop="name"]') ||
    (document.querySelector('.classifiedInfoList') && document.querySelector('h1'));
}

function listingTitle(fallback) {
  const heading = listingHeading() || fallback;
  return (heading.querySelector('h1') || heading).textContent.trim();
}

function mountListingReview(setup) {
  const path = location.pathname;
  let controls, panel;
  function mount() {
    if (location.pathname !== path || (controls?.isConnected && panel?.isConnected)) return;
    const title = listingHeading();
    if (!title) return;
    if (!controls) [controls, panel] = setup(title);
    title.after(controls, panel);
  }
  mount();
  const observer = new MutationObserver(mount);
  observer.observe(document.body, { childList: true, subtree: true });
  setTimeout(() => observer.disconnect(), 30000);
}

function parseKaportaUrl(value) {
  try {
    return new URL(value, location.href);
  } catch {
    return null;
  }
}
