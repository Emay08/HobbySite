const test = require('node:test');
const assert = require('node:assert');
const { parseIdentifiers, cardhoarderPrices, csvLine } = require('../src/lib/mtgjson');

test('MTGJSON: CSV lines with quotes', () => {
  assert.deepStrictEqual(csvLine('a,"b,c",,"d ""e"""'), ['a', 'b,c', '', 'd "e"']);
});

test('MTGJSON: Cardhoarder sell prices by MTGO id', () => {
  const ids = parseIdentifiers('uuid,mtgoId,mtgoFoilId,other\r\nu1,100,101,x\r\nu2,,,y\r\nu3,300,,"q,r"\r\n');
  assert.deepStrictEqual([...ids], [['u1', { normal: '100', foil: '101' }], ['u3', { normal: '300', foil: '' }]]);
  const prices = cardhoarderPrices(
    { data: {
      u1: { mtgo: { cardhoarder: { buylist: {}, retail: { normal: { '2026-12-07': 1, '2026-12-08': 1.25 }, foil: { '2026-12-08': 4 } } } } },
      u2: { mtgo: { cardhoarder: { retail: { normal: { '2026-12-08': 9 } } } } }, // not on MTGO per the identifiers
      u3: { paper: { tcgplayer: { retail: { normal: { '2026-12-08': 2 } } } } },
    } },
    ids
  );
  assert.deepStrictEqual([...prices], [['100', { sell: 1.25, date: '2026-12-08' }], ['101', { sell: 4, date: '2026-12-08' }]]);
});
