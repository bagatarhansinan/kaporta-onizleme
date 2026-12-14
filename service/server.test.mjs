import test from 'node:test';
import assert from 'node:assert/strict';
import { createDataServer } from './server.mjs';

test('Yerel servis yalnızca istenen bölgeleri döndürür', async t => {
  const rates = { updatedAt: 'Test', trafficInsurance: 10, fuel: { petrol: 2, diesel: 3, lpg: 1 } };
  const server = createDataServer({ rates, index: {
    period: '2026-01', unit: 'TRY/gross-m2', source: 'Test',
    rows: [{ city: 'İzmir', district: 'Çiğli', price: 1 }, { city: 'Ankara', district: 'Çankaya', price: 2 }]
  } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const url = 'http://127.0.0.1:' + server.address().port;
  const post = regions => fetch(url + '/housing-index', { method: 'POST', body: JSON.stringify({ regions }) });
  const place = ['izmir', 'çiğli'];
  assert.deepEqual(await (await post([place])).json(), { rows: [{ place, price: 1, period: '2026-01', source: 'Test' }] });
  assert.equal((await post([[]])).status, 400);
  assert.deepEqual(await (await fetch(url + '/rates')).json(), rates);
  assert.equal((await fetch(url + '/review')).status, 404);
});
