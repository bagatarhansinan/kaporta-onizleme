import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const normalize = parts => JSON.stringify(parts.map(value =>
  value.trim().normalize('NFC').toLocaleLowerCase('tr').replace(/\s+/g, ' ')));
const positive = n => Number.isFinite(n) && n > 0;
const name = value => typeof value === 'string' && value.trim() && value.length <= 60;

export function createDataServer({ rates, index }) {
  const prices = new Map();
  if (index) {
    if (index.unit !== 'TRY/gross-m2' || !/^20\d\d-(0[1-9]|1[0-2])$/.test(index.period) ||
        !name(index.source) || !Array.isArray(index.rows)) throw Error('Endeks biçimi geçersiz.');
    for (const { city, district, price } of index.rows) {
      if (!name(city) || !name(district) || !positive(price)) throw Error('İlçe verisi geçersiz.');
      prices.set(normalize([city, district]), price);
    }
  }
  if (rates && (!name(rates.updatedAt) || ![rates.trafficInsurance, rates.fuel?.petrol,
      rates.fuel?.diesel, rates.fuel?.lpg].every(positive))) throw Error('Gider verisi geçersiz.');

  return createServer(async (req, res) => {
    function send(status, data = {}) {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(data));
    }
    if (req.method === 'GET' && req.url === '/rates') return rates ? send(200, rates) : send(503);
    if (req.method !== 'POST' || req.url !== '/housing-index') return send(404);
    if (!index) return send(503);
    try {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > 32768) return send(413);
        chunks.push(chunk);
      }
      const { regions } = JSON.parse(Buffer.concat(chunks).toString());
      if (!Array.isArray(regions) || !regions.length || regions.length > 50 ||
          regions.some(pair => !Array.isArray(pair) || pair.length !== 2 || !pair.every(name))) return send(400);
      const rows = [];
      for (const place of regions) {
        const price = prices.get(normalize(place));
        if (price) rows.push({ place, price, period: index.period, source: index.source });
      }
      send(200, { rows });
    } catch {
      send(400);
    }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const data = JSON.parse(readFileSync(new URL('./data.json', import.meta.url), 'utf8'));
  createDataServer(data).listen(8787, '127.0.0.1', () => console.log('http://127.0.0.1:8787'));
}
