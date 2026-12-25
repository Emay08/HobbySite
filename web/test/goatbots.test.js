const test = require('node:test');
const assert = require('node:assert');
const { parseCardPage, livePriceShapes, cardUrl, _cache, _resetQueue } = require('../lib/goatbots');

// Same structure as a GoatBots card page (Dec 2026), with made-up shapes
const sym = (id, d) => `<symbol id="${id}" viewBox="0 0 4628 1000"><path d="${d}" fill="currentColor"></path></symbol>`;
const row = (label, hover, foil, buy, sell, stock = '<div class="stock col6 high" data-hover="All Bots"><svg></svg></div>') => `<li data-item="x" ${foil ? 'data-foil="1"' : ''}><a href="#">
  <div class="img" data-img="force-of-will-123"></div>
  <div class="name col5">${label}</div>
  <div class="rarity col4 rare" data-hover="${hover}"><svg class="set-icon"><use href="/img/sprites.svg#cardset"></use></svg></div>
  <div class="wide buy col4">${buy}</div><div class="wide sell col4">${sell}</div>${stock}</a></li>`;
const use = (id) => `<svg><use href="#${id}"></use></svg>`;
const PAGE = `<html><body><svg style="display:none"><defs>
  ${sym('price-0', 'M10 10L20 20Z')}${sym('price-1', 'M1 1Q2 2 3 3Z')}
  <symbol id="price-2" viewBox="0 0 10 10" onload="alert(1)"><path d="M0 0L1 1" onclick="alert(2)"/><script>alert(3)</script></symbol>
  <symbol id="price-3" viewBox="0 0 10 10"><path d="M0 0&quot; onmouseover=&quot;x"/></symbol>
</defs></svg>
<ul class="price-list col7 card selectable"><li class="header"><a><div class="name col5">Version</div></a></li>
  ${row('Foil  (Vintage Masters)', 'Vintage Masters Rare (VMA)', true, use('price-0'), use('price-1'))}
  ${row('Japanese (SOS Mystical Archive)', 'Secrets of Strixhaven Mystical Archive Mythic (SOA)', false, use('price-2'), use('price-3'))}
  ${row('Regular (SOS Mystical Archive)', 'Secrets of Strixhaven Mystical Archive Mythic (SOA)', false, '-', use('price-0'), '<div class="stock col6 low" data-hover="Most Bots"></div>')}
</ul></body></html>`;

test('GoatBots: copies each version\'s price shapes unchanged, nothing else', () => {
  const rows = parseCardPage(PAGE);
  assert.deepStrictEqual(rows.map((r) => [r.variant, r.set, r.foil]), [['Foil', 'VMA', true], ['Japanese', 'SOA', false], ['Regular', 'SOA', false]]);
  assert.strictEqual(rows[0].buy.svg, '<svg class="gb-price" viewBox="0 0 4628 1000" aria-hidden="true" focusable="false"><path d="M10 10L20 20Z" fill="currentColor"/></svg>');
  // only path outlines survive: no event handlers, scripts or other markup
  assert.strictEqual(rows[1].buy.svg, '<svg class="gb-price" viewBox="0 0 10 10" aria-hidden="true" focusable="false"><path d="M0 0L1 1" fill="currentColor"/></svg>');
  assert.strictEqual(rows[1].sell.svg, null); // a path with anything but drawing commands is dropped
  assert.deepStrictEqual([rows[2].buy.svg, rows[2].buy.text], [null, '-']);
  // stock is plain markup: level and how widely it's stocked; and GoatBots' own image of the version
  assert.deepStrictEqual(rows[0].stock, { level: 'high', bots: 'All Bots' });
  assert.deepStrictEqual(rows[2].stock, { level: 'low', bots: 'Most Bots' });
  assert.strictEqual(rows[0].img, 'https://www.goatbots.com/img/cards/force-of-will-123.jpg');
});

test('GoatBots: stock spot samples, unchanged readings within 6 hours stored once', async () => {
  const { recordStock } = require('../lib/goatbots');
  const store = [];
  const coll = {
    find: (q) => ({ sort: () => ({ limit: () => ({ next: async () => store.filter((d) => d.nameLower === q.nameLower && d.set === q.set && d.foil === q.foil && d.variant === q.variant).sort((a, b) => b.at - a.at)[0] || null }) }) }),
    insertMany: async (docs) => store.push(...docs),
  };
  const db = { collection: () => coll };
  const rows = parseCardPage(PAGE);
  const t0 = new Date('2026-12-25T10:00:00Z');
  assert.strictEqual(await recordStock(db, 'Force of Will', rows, t0), 3);
  assert.strictEqual(await recordStock(db, 'Force of Will', rows, new Date(t0.getTime() + 3600000)), 0); // same, 1 h later
  rows[0].stock = { level: 'medium', bots: 'Most Bots' };
  assert.strictEqual(await recordStock(db, 'Force of Will', rows, new Date(t0.getTime() + 7200000)), 1); // changed
  assert.strictEqual(await recordStock(db, 'Force of Will', rows, new Date(t0.getTime() + 7 * 3600000)), 2); // 6 h passed for the two unchanged ones (the changed one was read 5 h ago)
  assert.deepStrictEqual(Object.keys(store[0]).sort(), ['at', 'bots', 'foil', 'level', 'name', 'nameLower', 'set', 'variant']);
});

test('GoatBots: card URLs, 3 seconds between requests, 10-minute reuse', async () => {
  assert.strictEqual(cardUrl("Council's Judgment"), 'https://www.goatbots.com/card/councils-judgment');
  assert.strictEqual(cardUrl('Fire // Ice'), 'https://www.goatbots.com/card/fire-ice');
  _cache.clear();
  _resetQueue();
  const at = [];
  const f = async () => (at.push(Date.now()), new Response(PAGE, { status: 200 }));
  const a = await livePriceShapes('Force of Will', { fetchImpl: f });
  const b = await livePriceShapes('Mox Opal', { fetchImpl: f });
  assert.ok(a.ok && b.ok);
  assert.ok(at[1] - at[0] >= 2900, `second request after ${at[1] - at[0]} ms`);
  const c = await livePriceShapes('Force of Will', { fetchImpl: f });
  assert.strictEqual(c.cached, true);
  assert.strictEqual(at.length, 2);
  const bad = await livePriceShapes('Nope', { fetchImpl: async () => new Response('x', { status: 403 }), now: Date.now() + 1 });
  assert.deepStrictEqual([bad.ok, bad.error], [false, 'GoatBots answered HTTP 403']);
  _cache.clear();
  _resetQueue();
});

test("GoatBots image for a printing Scryfall lacks: the variant version, remembered", async () => {
  const { imageFor, _cache, _resetQueue } = require('../lib/goatbots');
  _cache.clear();
  _resetQueue();
  const store = {};
  const db = {
    collection: (name) => ({
      findOne: async (q) => (name === 'cards' ? { '9': { name: 'Force of Will', set: 'SOA', foil: false }, '10': { name: 'Force of Will', set: 'VMA', foil: true } }[q._id] || null : store[q._id] || null),
      updateOne: async (q, u) => (store[q._id] = { ...(store[q._id] || {}), ...u.$set }),
      find: () => ({ sort: () => ({ limit: () => ({ next: async () => null }) }) }),
      insertMany: async () => {},
    }),
  };
  let fetches = 0;
  const f = async () => (fetches++, new Response(PAGE, { status: 200 }));
  // SOA non-foil: "Japanese" and "Regular" on GoatBots → the variant (Japanese) one
  assert.strictEqual(await imageFor(db, '9', { fetchImpl: f }), 'https://www.goatbots.com/img/cards/force-of-will-123.jpg');
  assert.strictEqual(store['9'].url, 'https://www.goatbots.com/img/cards/force-of-will-123.jpg');
  await imageFor(db, '9', { fetchImpl: f });
  assert.strictEqual(fetches, 1); // remembered
  assert.strictEqual(await imageFor(db, '404', { fetchImpl: f }), null); // not a known card
  _cache.clear();
  _resetQueue();
});
