let catalog;
let cachedRates;
let cachedRatesAt = 0;
const RATES_TTL_MS = 6 * 60 * 60 * 1000;
const SAHIBINDEN_DETAIL_RE = /^https:\/\/(?:www\.)?sahibinden\.com\/ilan\/vasita-/;

function isTrustedListingSender(sender) {
  return sender?.frameId === 0 && SAHIBINDEN_DETAIL_RE.test(sender.url || '');
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'gemini-review' || !isTrustedListingSender(sender) ||
      typeof msg.facts !== 'string' || msg.facts.length > 8000) return;
  fetch('https://arac-api.bagatarhan.com.tr/review', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ facts: msg.facts }),
    signal: AbortSignal.timeout(35000)
  }).then(async r => {
    const data = await r.json().catch(() => null);
    if (!r.ok) {
      return reply({
        error: data?.error || `İnceleme servisi hata verdi (HTTP ${r.status}).`,
        remaining: data?.remaining
      });
    }
    reply(data || { error: 'İnceleme servisinden geçersiz yanıt alındı.' });
  }).catch(() => reply({ error: 'İnceleme servisine ulaşılamadı.' }));
  return true;
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg?.type !== 'get-rates' || !isTrustedListingSender(sender)) return;
  if (cachedRates && Date.now() - cachedRatesAt < RATES_TTL_MS) {
    reply({ rates: cachedRates });
    return;
  }
  fetch('https://arac-api.bagatarhan.com.tr/rates', {
    signal: AbortSignal.timeout(8000)
  }).then(async r => {
    if (!r.ok) return reply({ rates: null });
    const data = await r.json().catch(() => null);
    if (data && typeof data === 'object' && data.fuel && typeof data.trafficInsurance === 'number') {
      cachedRates = data;
      cachedRatesAt = Date.now();
      return reply({ rates: data });
    }
    reply({ rates: null });
  }).catch(() => reply({ rates: null }));
  return true;
});

async function loadCatalog() {
  const response = await fetch('https://andcetin.com/', {
    credentials: 'omit',
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) throw new Error('İnceleme arşivi okunamadı.');
  const html = await response.text();
  const raw = html.match(/const carData\s*=\s*JSON\.parse\('((?:\\.|[^'\\])*)'\)/)?.[1];
  if (!raw) throw new Error('İnceleme listesi bulunamadı.');
  const unescaped = raw
    .replace(/\\'/g, "'")
    .replace(/\\u([a-f\d]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  const parsed = JSON.parse(unescaped);
  if (!Array.isArray(parsed)) throw new Error('İnceleme listesi geçersiz.');
  return parsed.filter(row =>
    row && typeof row === 'object' &&
    typeof row.brand === 'string' &&
    typeof row.model === 'string' &&
    typeof row.link === 'string' &&
    Number.isFinite(Number(row.year))
  );
}

function normalize(text) {
  return text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/ı/g, 'i').replace(/[^a-z0-9]+/g, ' ').trim()
    .replace(/^volkswagen$/, 'vw');
}

function videoLink(value) {
  try {
    const source = new URL(value);
    const id = source.pathname.match(/^\/embed\/([\w-]{11})$/)?.[1];
    if (source.origin !== 'https://www.youtube.com' || !id) return null;
    const target = new URL('https://www.youtube.com/watch');
    target.searchParams.set('v', id);
    const start = source.searchParams.get('start');
    if (/^\d+$/.test(start || '')) target.searchParams.set('t', start);
    return target.href;
  } catch {
    return null;
  }
}

chrome.runtime.onMessage.addListener((request, sender, reply) => {
  if (request?.type !== 'find-review' ||
      !isTrustedListingSender(sender) ||
      !['brand', 'model', 'year'].every(key =>
        typeof request[key] === 'string' && request[key].length <= 150) ||
      typeof request.slug !== 'string' || request.slug.length > 500) return;

  catalog ??= loadCatalog().catch(error => {
    catalog = undefined;
    throw error;
  });
  catalog.then(rows => {
    const brand = normalize(request.brand);
    const model = normalize(request.model);
    const slug = ' ' + normalize(request.slug) + ' ';
    const matches = [];
    for (const row of rows) {
      const candidate = normalize(row.brand);
      const delta = Math.abs(Number(row.year) - Number(request.year));
      if (!Number.isFinite(delta) || delta > 2 || /\bvs\b/i.test(row.model)) continue;
      if (brand ? brand !== candidate : !(slug.includes(' ' + candidate + ' ') ||
          (candidate === 'vw' && slug.includes(' volkswagen ')))) continue;
      const key = normalize(row.model);
      if (!key || /^\d$/.test(key)) continue;
      const exact = key === model;
      if (!exact && !(' ' + model + ' ').includes(' ' + key + ' ') &&
          !slug.includes(' ' + key + ' ')) continue;
      const url = videoLink(row.link);
      if (url) matches.push({ row, url, delta, exact, length: key.length });
    }
    matches.sort((a, b) => Number(b.exact) - Number(a.exact) ||
      b.length - a.length || a.delta - b.delta);
    const best = matches[0];
    reply(best ? {
      url: best.url,
      caption: (best.delta ? 'Yakın model yılı' : 'İnceleme') + ' · ' +
        [best.row.year, best.row.brand, best.row.model].join(' ')
    } : { url: null });
  }).catch(() => reply({ error: true }));
  return true;
});

