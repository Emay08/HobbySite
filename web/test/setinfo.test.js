const test = require('node:test');
const assert = require('node:assert');
const setinfo = require('../lib/setinfo');

const fakeDb = (cards, meta = {}) => ({
  collection: (name) =>
    name === 'cards'
      ? { find: () => ({ toArray: async () => cards }) }
      : { findOne: async (q) => meta[q._id] || null, updateOne: async (q, u) => (meta[q._id] = { ...(meta[q._id] || {}), ...u.$set }) },
});

test('set codes: rarity colour and set name on hover, by MTGO ID or by name + set', async () => {
  const db = fakeDb(
    [{ _id: '123', name: 'Jeweled Lotus', set: 'CMR', rarity: 'Mythic' }, { _id: '7', name: 'Opt', set: 'XLN', rarity: 'Common' }],
    { scryfallSets: { at: new Date(), names: { CMR: 'Commander Legends', XLN: 'Ixalan' } } }
  );
  await setinfo.reload(db);
  assert.strictEqual(setinfo.setTag('CMR', { id: 123 }), '<span class="setcode rarity-mythic" data-tip="Commander Legends · Mythic rare" aria-label="Commander Legends">CMR</span>');
  assert.match(setinfo.setTag('XLN', { name: 'Opt' }), /class="setcode rarity-common" data-tip="Ixalan · Common"/);
  assert.match(setinfo.setTag('M21', { rarity: 'Uncommon' }), /rarity-uncommon" data-tip="M21 · Uncommon"/); // unknown set: the code
  assert.match(setinfo.setTag('ZZZ'), /class="setcode rarity-other" data-tip="ZZZ"/);
  assert.match(setinfo.setTag('A<b'), />A&lt;b<\/span>$/);
});

test('set names: Scryfall\'s list, MTGO codes preferred, kept a week', async () => {
  const meta = {};
  const db = fakeDb([], meta);
  const prev = process.env.SCRYFALL_DISABLED;
  delete process.env.SCRYFALL_DISABLED;
  let calls = 0;
  const f = async () => (calls++, new Response(JSON.stringify({ data: [{ code: 'dom', mtgo_code: 'dar', name: 'Dominaria' }, { code: 'cmm', name: 'Commander Masters' }] })));
  try {
    const names = await setinfo.loadSetNames(db, f);
    assert.deepStrictEqual(names, { DOM: 'Dominaria', DAR: 'Dominaria', CMM: 'Commander Masters' });
    await setinfo.loadSetNames(db, f);
    assert.strictEqual(calls, 1);
  } finally {
    if (prev !== undefined) process.env.SCRYFALL_DISABLED = prev;
  }
});
