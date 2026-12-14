let catalog;
let cachedRates;
let cachedRatesAt = 0;
const RATES_TTL_MS = 6 * 60 * 60 * 1000;
const SAHIBINDEN_DETAIL_RE = /^https:\/\/(?:www\.)?sahibinden\.com\/ilan\/vasita-/;

function isTrustedListingSender(sender) {
  return sender?.frameId === 0 && SAHIBINDEN_DETAIL_RE.test(sender.url || '');
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type !== 'get-housing-index') return;
  const trusted = sender?.id === chrome.runtime.id && sender.frameId === 0 &&
    (/^https:\/\/(?:www\.)?sahibinden\.com\//.test(sender.url || '') || sender.url === chrome.runtime.getURL('housing.html'));
  const regions = message.regions;
  if (!trusted || !Array.isArray(regions) || !regions.length || regions.length > 50 ||
      regions.some(place => !Array.isArray(place) || place.length !== 2 ||
        place.some(name => typeof name !== 'string' || name.length > 60))) return;
  fetch('https://arac-api.bagatarhan.com.tr/housing-index', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ regions }), signal: AbortSignal.timeout(8000)
  }).then(async response => reply(response.ok ? await response.json() : null))
    .catch(() => reply(null));
  return true;
});

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  let path;
  let payload;
  if (msg?.type === 'gemini-review' && isTrustedListingSender(sender) &&
      typeof msg.facts === 'string' && msg.facts.length <= 8000) {
    path = '/review';
    payload = { facts: msg.facts };
  } else if (msg?.type === 'gemini-housing-review' && sender?.frameId === 0 &&
      /^https:\/\/(?:www\.)?sahibinden\.com\/ilan\/emlak-konut-(?:satilik|kiralik)-[^/?#]+\/detay\/?(?:[?#]|$)/.test(sender.url || '') &&
      msg.fields && typeof msg.fields === 'object' && !Array.isArray(msg.fields)) {
    path = '/housing-review';
    payload = { fields: msg.fields };
  } else {
    return;
  }
  fetch('https://arac-api.bagatarhan.com.tr' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(29000)
  }).then(async r => {
    const data = await r.json().catch(() => null);
    if (!r.ok) {
      return reply({
        error: data?.error || `İnceleme servisi hata verdi (HTTP ${r.status}).`,
        remaining: data?.remaining
      });
    }
    reply(data || { error: 'İnceleme servisinden geçersiz yanıt alındı.' });
  }).catch(error => reply({
    error: error?.name === 'TimeoutError'
      ? 'Gemini zamanında yanıt vermedi. Biraz sonra tekrar dene.'
      : 'İnceleme servisine ulaşılamadı.'
  }));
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
    if (typeof data?.updatedAt === 'string' && data.updatedAt.trim() &&
        [data.trafficInsurance, data.fuel?.petrol, data.fuel?.diesel, data.fuel?.lpg]
          .every(value => Number.isFinite(value) && value > 0)) {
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

const BRAND_ALIASES = {
  volkswagen: 'vw',
  'mercedes benz': 'mercedes',
  'ds automobiles': 'ds',
  renaut: 'renault',
  kgm: 'ssangyong',
  'kg mobility': 'ssangyong',
  'range rover': 'land rover'
};

function normalize(text) {
  return String(text || '').toLowerCase().normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/ı/g, 'i').replace(/[^a-z0-9]+/g, ' ').trim();
}

function normalizeBrand(text) {
  const value = normalize(text);
  return BRAND_ALIASES[value] || value;
}

function baseModel(rowModel) {
  let value = normalize(rowModel);
  const cut = value.match(/^(.*?)\s+\d\s+\d\b/);
  if (cut && cut[1].trim().length >= 2) value = cut[1].trim();
  value = value.replace(/\s+(?:tdi|tsi|etsi|e tsi|tfsi|fsi|mpi|gdi|tgdi|t gdi|dci|tce|sce|hdi|bluehdi|puretech|multijet|jtd|cdti|crdi|vtec|vvt|vvti|hybrid|hibrit|phev|electric|elektrik|ev|4matic|xdrive|quattro|dsg|dct|eat8|eat6|s tronic|tiptronic|sd4|si4|td4|d4d|skyactiv|ecoboost|ecoblue|fire|firefly|etorq|e torq)\b.*$/i, '').trim();
  return value;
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
    const brand = normalizeBrand(request.brand);
    const model = normalize(request.model);
    const slug = normalize(request.slug);
    const haystack = ' ' + model + ' ' + slug + ' ';
    const hayTokens = new Set((model + ' ' + slug).split(' ').filter(Boolean));
    const matches = [];
    for (const row of rows) {
      const candidate = normalizeBrand(row.brand);
      const delta = Math.abs(Number(row.year) - Number(request.year));
      if (!Number.isFinite(delta) || delta > 4 || /\bvs\.?\b/i.test(row.model)) continue;
      if (brand) {
        if (brand !== candidate) continue;
      } else {
        const rawCandidate = normalize(row.brand);
        if (!haystack.includes(' ' + rawCandidate + ' ') &&
            !haystack.includes(' ' + candidate + ' ') &&
            !(candidate === 'vw' && haystack.includes(' volkswagen '))) continue;
      }
      const full = normalize(row.model);
      const base = baseModel(row.model);
      if (!base || /^\d$/.test(base)) continue;
      const compactBase = base.replace(/\s+/g, '');
      const fullMatch = full === model || haystack.includes(' ' + full + ' ');
      const baseMatch = haystack.includes(' ' + base + ' ') ||
        (base.includes(' ') && compactBase.length >= 3 && haystack.includes(' ' + compactBase + ' '));
      if (!fullMatch && !baseMatch) continue;
      const url = videoLink(row.link);
      if (!url) continue;
      const overlap = full.split(' ').filter(token => hayTokens.has(token)).length;
      matches.push({ row, url, delta, fullMatch, baseLen: base.length, overlap });
    }
    matches.sort((a, b) =>
      Number(b.fullMatch) - Number(a.fullMatch) ||
      b.baseLen - a.baseLen ||
      b.overlap - a.overlap ||
      a.delta - b.delta
    );
    const best = matches[0];
    reply(best ? {
      url: best.url,
      caption: (best.delta ? 'Yakın model yılı' : 'İnceleme') + ' · ' +
        [best.row.year, best.row.brand, best.row.model].join(' ')
    } : { url: null });
  }).catch(() => reply({ error: true }));
  return true;
});

