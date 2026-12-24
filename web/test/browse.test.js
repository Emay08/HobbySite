const test = require('node:test');
const assert = require('node:assert');
const { parseBrowse, browseUrl, hasFilters, isFiltered } = require('../lib/browse');

test('browse: defaults, and an address that leaves them out', () => {
  const q = parseBrowse({});
  assert.deepStrictEqual([q.sort, q.dir, q.page, hasFilters(q)], ['value', 'desc', 1, false]);
  assert.strictEqual(browseUrl(q), '/mtgo/collection#browse');
  assert.strictEqual(browseUrl(q, { sort: 'value', dir: 'asc' }), '/mtgo/collection?sort=value&dir=asc#browse');
});

test('browse: an address survives the round trip', () => {
  const params = { q: 'bolt', set: 'MH2,EMA,-', rarity: 'Rare,Mythic', qtyMin: '4', priceMin: '0.05', priceMax: '20', sort: 'price', dir: 'asc', page: '3' };
  const q = parseBrowse(params);
  assert.deepStrictEqual(q.set, ['MH2', 'EMA', '-']);
  assert.deepStrictEqual(q.ranges, { qty: { min: 4, max: null }, price: { min: 0.05, max: 20 }, value: { min: null, max: null } });
  assert.deepStrictEqual([isFiltered(q, 'qty'), isFiltered(q, 'value'), isFiltered(q, 'set')], [true, false, true]);
  const back = Object.fromEntries(new URL(browseUrl(q), 'http://x').searchParams);
  assert.deepStrictEqual(back, params);
});

test('browse: bad input is ignored, and old links keep working', () => {
  const q = parseBrowse({ q: ['a', 'b'], set: 'mh2', priceMin: 'abc', priceMax: '-1', qtyMin: '', qtyMax: 'Infinity', sort: '$where', dir: 'up', page: '-4' });
  assert.deepStrictEqual([q.q, q.set, q.sort, q.dir, q.page], ['', ['MH2'], 'value', 'desc', 1]);
  assert.ok(Object.values(q.ranges).every((r) => r.min === null && r.max === null));
  assert.strictEqual(parseBrowse({ sort: 'name' }).dir, 'asc');
});
