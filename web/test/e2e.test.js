// End-to-end test against a real MongoDB. Skipped unless TEST_MONGODB_URI is set, e.g.
//   TEST_MONGODB_URI="mongodb://127.0.0.1:27017/?directConnection=true" npm test
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { spawn } = require('child_process');
const bcrypt = require('bcryptjs');
const { MongoClient } = require('mongodb');

const URI = process.env.TEST_MONGODB_URI;
const DB = 'mtgo_e2e_test';
const PORT = 3999;
const BASE = `http://127.0.0.1:${PORT}`;
const SYNC_TOKEN = 'e2e-sync-token-0123456789abcdefghij';

const day = (n) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

test('website end to end', { skip: !URI && 'TEST_MONGODB_URI not set' }, async (t) => {
  const client = await new MongoClient(URI).connect();
  const db = client.db(DB);
  await db.dropDatabase();

  // --- seed catalog + prices + history (what the Azure function would write)
  await db.collection('cards').insertMany([
    { _id: '90542', name: 'Ragavan, Nimble Pilferer', nameLower: 'ragavan, nimble pilferer', set: 'MH2', rarity: 'Mythic', foil: false },
    { _id: '90543', name: 'Ragavan, Nimble Pilferer', nameLower: 'ragavan, nimble pilferer', set: 'MH2', rarity: 'Mythic', foil: true },
    { _id: '99001', name: 'Ragavan, Nimble Pilferer', nameLower: 'ragavan, nimble pilferer', set: 'MH2R', rarity: 'Mythic', foil: false },
    { _id: '50000', name: 'Force of Will', nameLower: 'force of will', set: 'EMA', rarity: 'Mythic', foil: false },
  ]);
  await db.collection('prices').insertMany([
    { _id: '90542', price: 41.5, prevPrice: 40 },
    { _id: '90543', price: 60, prevPrice: 61 },
    { _id: '99001', price: 30, prevPrice: 31 },
    { _id: '50000', price: 12.1, prevPrice: 12.1 },
  ]);
  await db.collection('price_history').insertMany(
    [100, 60, 30, 8, 7, 1].map((d, i) => ({ _id: `90542|${day(d)}`, mtgoId: '90542', date: day(d), price: 30 + i * 2 }))
  );

  // --- start the server
  const server = spawn(process.execPath, ['server.js'], {
    cwd: path.join(__dirname, '..'),
    env: {
      ...process.env,
      PORT: String(PORT),
      MONGODB_URI: URI,
      MONGODB_DB: DB,
      ADMIN_USERNAME: 'me',
      ADMIN_PASSWORD_HASH: bcrypt.hashSync('correct horse', 4),
      SESSION_SECRET: 'test-secret',
      NODE_ENV: 'test',
      VENDOR_LIVE_DISABLED: '1',
      SCRYFALL_DISABLED: '1',
      COLLECTION_SYNC_TOKEN: SYNC_TOKEN,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  server.stdout.on('data', (d) => (serverLog += d));
  server.stderr.on('data', (d) => (serverLog += d));
  t.after(async () => {
    server.kill();
    await db.dropDatabase();
    await client.close();
  });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${BASE}/healthz`)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }

  let cookie = '';
  const req = async (p, opts = {}) => {
    const res = await fetch(BASE + p, { redirect: 'manual', ...opts, headers: { cookie, ...(opts.headers || {}) } });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    // Read the whole response before going on: express-session sends the headers before
    // the session is saved, so starting the next request on headers alone can overtake it.
    const body = await res.arrayBuffer();
    return new Response(body, { status: res.status, headers: res.headers });
  };
  const form = (p, data) =>
    req(p, { method: 'POST', body: new URLSearchParams(data), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  const html = async (p) => {
    const r = await req(p);
    assert.strictEqual(r.status, 200, `${p} → ${r.status}\n${serverLog}`);
    return r.text();
  };

  await t.test('login gate', async () => {
    assert.strictEqual((await req('/mtgo/targets')).status, 302);
    assert.strictEqual((await form('/login', { username: 'me', password: 'nope' })).status, 401);
    const ok = await form('/login', { username: 'me', password: 'correct horse' });
    assert.strictEqual(ok.status, 302);
  });

  await t.test('CSV upload', async () => {
    const csv = 'Card Name,Quantity,ID #,Rarity,Set,Collector #,Premium\n"Ragavan, Nimble Pilferer",2,90543,Mythic,MH2,138,Yes\nForce of Will,1,50000,Mythic,EMA,49,No\nEvent Tickets,10,1,,,,No\n';
    const fd = new FormData();
    fd.append('file', new Blob([csv], { type: 'text/csv' }), 'export.csv');
    const r = await req('/mtgo/upload', { method: 'POST', body: fd, headers: { accept: 'application/json' } });
    const j = await r.json();
    assert.strictEqual(r.status, 200, JSON.stringify(j));
    assert.strictEqual(j.uniqueCards, 3);
    assert.strictEqual(Math.round(j.totalValue * 100) / 100, 60 * 2 + 12.1 + 10);
  });

  await t.test('collection sync from the MTGO reader', async () => {
    const header = 'Card Name,Quantity,ID #,Rarity,Set,Collector #,Premium,Sideboarded,Annotation\r\n';
    const ragavan = '"Ragavan, Nimble Pilferer",2,90543,Mythic,MH2,138,Yes,No,0\r\n';
    const tickets = '"Event Tickets",10,1,,,,No,No,0\r\n';
    const force = '"Force of Will",1,50000,Mythic,EMA,49,No,No,0\r\n';
    // no cookie: the key is all the reader has
    const sync = (body, token = SYNC_TOKEN, type = 'text/csv; charset=utf-8') =>
      fetch(`${BASE}/api/sync/collection`, { method: 'POST', body, headers: { authorization: `Bearer ${token}`, 'content-type': type } });

    assert.strictEqual((await sync(header + ragavan, 'wrong')).status, 401);
    assert.strictEqual((await fetch(`${BASE}/api/sync/collection`, { method: 'POST', body: header + ragavan })).status, 401);
    assert.strictEqual((await sync(header + ragavan, SYNC_TOKEN, 'application/json')).status, 400);

    const same = await sync(header + ragavan + force + tickets);
    const j = await same.json();
    assert.strictEqual(same.status, 200, JSON.stringify(j));
    assert.deepStrictEqual([j.uniqueCards, j.diff.added, j.diff.removed, j.diff.changed], [3, 0, 0, 0]);
    assert.strictEqual((await db.collection('uploads').findOne({ filename: 'MTGO reader' })).totalCards, 13);

    const partial = await sync(header + ragavan);
    assert.strictEqual(partial.status, 409);
    assert.match((await partial.json()).error, /Nothing was changed/);
    assert.strictEqual(await db.collection('collection').countDocuments(), 3);
  });

  await t.test('stored prices for the MTGO reader', async () => {
    const prices = (token) => fetch(`${BASE}/api/sync/prices`, { headers: { authorization: `Bearer ${token}` } });
    assert.strictEqual((await prices('wrong')).status, 401);
    await db.collection('meta').insertOne({ _id: 'priceSync', updatedAt: new Date('2026-01-02T10:20:00Z') });
    const j = await (await prices(SYNC_TOKEN)).json();
    await db.collection('meta').deleteOne({ _id: 'priceSync' });
    assert.deepStrictEqual(j, { updatedAt: '2026-01-02T10:20:00.000Z', prices: { 90542: 41.5, 90543: 60, 99001: 30, 50000: 12.1 } });
  });

  await t.test('card search API', async () => {
    const all = await (await req('/mtgo/api/cards?q=raga')).json();
    assert.strictEqual(all.length, 3);
    const owned = await (await req('/mtgo/api/cards?q=raga&owned=1')).json();
    assert.deepStrictEqual(owned.map((c) => c.mtgoId), ['90543']);
    assert.strictEqual(owned[0].owned, 2);
    const printings = await (await req('/mtgo/api/cards?name=' + encodeURIComponent('Ragavan, Nimble Pilferer'))).json();
    assert.strictEqual(printings.length, 3);
  });

  await t.test('watch lists', async () => {
    assert.strictEqual((await form('/mtgo/watch/short', { mtgoId: '90542', alertPct: '10', note: 'zz-test-note' })).status, 303);
    assert.strictEqual((await form('/mtgo/watch/short', { mtgoId: '90542' })).status, 303); // duplicate → flash error
    let page = await html('/mtgo/watch/short');
    assert.match(page, /already on this list/);
    assert.match(page, /Ragavan/);
    assert.match(page, /\+3\.8%/); // 1 day: 40 → 41.5
    assert.match(page, /mini-spark/);
    const id = page.match(/\/mtgo\/watch\/item\/([a-f0-9]{24})\/move/)[1];
    await form(`/mtgo/watch/item/${id}/move`, {});
    page = await html('/mtgo/watch/long');
    assert.match(page, /Ragavan/);
    assert.doesNotMatch(await html('/mtgo/watch/short'), /zz-test-note/);
    await form(`/mtgo/watch/item/${id}/delete`, {});
    assert.match(await html('/mtgo/watch/long'), /Nothing on this list yet/);

    // short list: GoatBots column, newest on top, drag order saved, later additions on top
    const coll = db.collection('watchlist');
    const add = (name, mtgoId, minutesAgo) => coll.insertOne({ list: 'short', name, mtgoId, set: 'MH2', foil: false, addedAt: new Date(Date.now() - minutesAgo * 60000) });
    const a = (await add('Order A', '1', 30)).insertedId;
    const b = (await add('Order B', '2', 20)).insertedId;
    const c = (await add('Order C', '3', 10)).insertedId;
    const order = (p) => ['Order A', 'Order B', 'Order C', 'Order D'].filter((n) => p.includes(n)).sort((x, y) => p.indexOf(x) - p.indexOf(y));
    page = await html('/mtgo/watch/short');
    assert.deepStrictEqual(order(page), ['Order C', 'Order B', 'Order A']);
    assert.match(page, /class="table sortable-watch" data-order-url="\/mtgo\/watch\/short\/order"/);
    assert.match(page, /<td class="drag-handle" draggable="true"/);
    assert.match(page, /data-gb-name="Order A" data-gb-set="MH2" data-gb-foil="0" data-gb-id="[^"]+" data-gb-field="buy"/);
    assert.match(page, /\/static\/watchsort\.js/);
    const saved = await req('/mtgo/watch/short/order', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: [String(a), String(c), String(b)] }) });
    assert.deepStrictEqual(await saved.json(), { ok: true, saved: 3 });
    assert.deepStrictEqual(order(await html('/mtgo/watch/short')), ['Order A', 'Order C', 'Order B']);
    await add('Order D', '4', 0);
    assert.deepStrictEqual(order(await html('/mtgo/watch/short')), ['Order D', 'Order A', 'Order C', 'Order B']);
    assert.strictEqual((await req('/mtgo/watch/short/order', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status, 400);

    // an icon says why a watcher added the card, and stays when the note is edited
    const icons = (p) => [...p.matchAll(/class="why why-(\w+)"/g)].map((m) => m[1]);
    assert.deepStrictEqual(icons(await html('/mtgo/watch/short')), []); // added by hand: none
    await coll.updateOne({ _id: a }, { $set: { autoAdded: true, note: 'Auto-added: Treasure Chest December 9' } });
    await coll.updateOne({ _id: b }, { $set: { autoAdded: true, note: 'Auto-added: in Player Reward Packs' } });
    await coll.updateOne({ _id: c }, { $set: { autoAdded: true, note: 'Auto-added: reprint in Nauctis' } });
    assert.deepStrictEqual(icons(await html('/mtgo/watch/short')), ['chest', 'reprint', 'rewards']);
    await form(`/mtgo/watch/item/${c}/note`, { note: 'sell soon' });
    assert.deepStrictEqual(icons(await html('/mtgo/watch/short')), ['chest', 'reprint', 'rewards']);
    await coll.deleteMany({ name: /^Order / });
  });

  await t.test('price targets', async () => {
    await form('/mtgo/targets', { mtgoId: '50000', direction: 'below', target: '13' }); // hit
    await form('/mtgo/targets', { mtgoId: '90542', direction: 'below', target: '38', nearPct: '10' }); // 9.2% away → near
    await form('/mtgo/targets', { mtgoId: '90543', direction: 'above', target: '200' }); // far
    await form('/mtgo/targets', { mtgoId: '90543', direction: 'above', target: '' }); // invalid
    const page = await html('/mtgo/targets');
    const section = (name) => page.split(`target-${name}`)[1]?.split('</section>')[0] || '';
    assert.match(section('hit'), /Force of Will/);
    assert.match(section('near'), /Ragavan[\s\S]*9\.2% away/);
    assert.match(section('far'), /200\.00 tix/);
    assert.match(page, /Enter a target price/);
  });

  await t.test('version swaps', async () => {
    await form('/mtgo/swaps', { ownedId: '90543', wantedId: '99001', qty: '2' });
    await form('/mtgo/swaps', { ownedId: '90543', wantedId: '99001' });
    assert.match(await html('/mtgo/swaps'), /already on the list/);
    await form('/mtgo/swaps', { ownedId: '90543', wantedId: '90543' });
    let page = await html('/mtgo/swaps');
    assert.match(page, /same printing/);
    assert.match(page, /Swap now/);
    assert.match(page, /save 30\.00 tix/);
    assert.match(page, /60\.00 tix total/);
    const id = page.match(/\/mtgo\/swaps\/([a-f0-9]{24})\/delete/)[1];
    await form(`/mtgo/swaps/${id}`, { margin: '50', qty: '2', note: '' });
    page = await html('/mtgo/swaps');
    assert.match(page, /below min\. 50\.00 tix/);
  });

  await t.test('collection browse: sorting and filters cover the whole collection', async () => {
    const saved = await db.collection('collection').find().toArray();
    const card = (id, name, set, rarity, qty) => ({ _id: id, mtgoId: id, name, set, rarity, qty, foil: false });
    await db.collection('collection').insertMany([
      ...Array.from({ length: 60 }, (_, i) => card(`b${i}`, `Bulk ${String(i).padStart(2, '0')}`, 'BLK', 'Common', 3)),
      card('b-pricey', 'Zeta', 'BLK', 'Rare', 1),
      card('b-none', 'Unpriced Thing', 'BLK', 'Uncommon', 7),
    ]);
    await db.collection('prices').insertMany([...Array.from({ length: 60 }, (_, i) => ({ _id: `b${i}`, price: 0.1 })), { _id: 'b-pricey', price: 500 }]);
    // the names in the list, in order; partial=1 is what browse.js asks for
    const names = async (qs) => {
      const page = await html(`/mtgo/collection?partial=1&${qs}`);
      assert.doesNotMatch(page, /<html/);
      return [...page.matchAll(/class="cardlink"[^>]*>([^<]+)</g)].map((m) => m[1]);
    };
    assert.strictEqual((await names(''))[0], 'Zeta');
    assert.strictEqual((await names('sort=name&dir=desc'))[0], 'Zeta');
    assert.strictEqual((await names('sort=qty&dir=desc'))[0], 'Event Tickets');
    // rarity sorts by rank, and cards without one come last either way
    assert.strictEqual((await names('sort=rarity&dir=asc&page=1'))[0], 'Bulk 00');
    assert.strictEqual((await names('sort=rarity&dir=asc&page=2')).at(-1), 'Event Tickets');
    assert.strictEqual((await names('sort=rarity&dir=desc&page=2')).at(-1), 'Event Tickets');
    assert.strictEqual((await names('sort=price&dir=asc&page=2')).at(-1), 'Unpriced Thing');
    // ties don't repeat or skip cards between pages
    const bulk = [...(await names('set=BLK&rarity=Common')), ...(await names('set=BLK&rarity=Common&page=2'))];
    assert.deepStrictEqual([bulk.length, new Set(bulk).size], [60, 60]);
    // ranges include their ends, and leave out unpriced cards
    assert.strictEqual((await names('valueMin=0.3&valueMax=0.3')).length, 50);
    assert.deepStrictEqual(await names('priceMin=100'), ['Zeta']);
    assert.deepStrictEqual(await names('set=BLK&valueMax=0.2'), []);
    assert.deepStrictEqual(await names('set=BLK&qtyMin=7&qtyMax=7'), ['Unpriced Thing']);
    assert.deepStrictEqual((await names('set=EMA,-&sort=name')), ['Event Tickets', 'Force of Will']);
    assert.deepStrictEqual(await names('q=zet&page=9'), ['Zeta']);
    const page = await html('/mtgo/collection?set=BLK&priceMin=0.05&sort=price&dir=asc');
    assert.match(page, /value="BLK" checked/);
    assert.match(page, /name="priceMin" value="0.05"/);
    assert.match(page, /aria-sort="ascending"/);
    assert.match(page, /Clear all filters/);
    assert.doesNotMatch(page, / style="/); // blocked by the security policy

    await db.collection('collection').deleteMany({});
    await db.collection('collection').insertMany(saved);
    await db.collection('prices').deleteMany({ _id: /^b/ });
  });

  await t.test('card page: versions, owned, watch toggles, trade log, upload changes', async () => {
    let page = await html('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer'));
    // GoatBots' live prices, as GoatBots draws them, for each version (filled in by gbprices.js)
    assert.match(page, /data-gb-name="Ragavan, Nimble Pilferer" data-gb-set="MH2" data-gb-foil="1" data-gb-label="[^"]*" data-gb-id="90543" data-gb-field="buy"/);
    // one Buy / Sell / Stock column each, a sub-row per bot, labelled once
    assert.match(page, /<th class="vendor-names">[\s\S]*?<th class="num">Buy<\/th><th class="num">Sell<\/th><th class="num">Stock<\/th>/);
    assert.match(page, /<td class="vendor-names small muted"><div class="vrow">GoatBots<\/div><div class="vrow">Cardhoarder<\/div><div class="vrow">Dojo<\/div><\/td>/);
    assert.match(page, /<td class="num vstack"><div class="vrow gb-cell" data-gb-name="[^"]+" data-gb-set="MH2" data-gb-foil="[01]" data-gb-label="[^"]*" data-gb-id="\d+" data-gb-field="buy">…<\/div><div class="vrow live" data-vendor="cardhoarder" data-field="buy">…<\/div><div class="vrow live" data-vendor="dojo" data-field="buy">…<\/div><\/td>/);
    assert.match(page, /data-gb-field="stock"/);
    // set code coloured by rarity, set name on hover; no rarity text or "MTGO 123" tag
    assert.match(page, /<span class="setcode rarity-mythic" data-tip="[^"]*Mythic rare"/);
    // the MTGO ID is shown as a bare number (no "MTGO" label), with the collector number when known
    assert.match(page, /<span title="MTGO ID">90542<\/span>/);
    assert.match(page, /\/static\/imgfallback\.js/);
    assert.doesNotMatch(page, /· MTGO \d+/);
    // versions you own first (the 60.00 foil), then cheapest first (30.00 MH2R before 41.50 MH2)
    assert.ok(page.indexOf('data-version="90543"') < page.indexOf('data-version="99001"'), 'owned first');
    assert.ok(page.indexOf('data-version="99001"') < page.indexOf('data-version="90542"'), 'then cheapest first');
    // Scryfall knows nothing here (turned off in tests), so the rows ask for GoatBots' images
    assert.match(page, /data-version="90542"[^>]*data-no-scryfall=1/);
    // the Treasure Chest section sits below the trade history
    assert.ok(page.indexOf('id="trades"') < page.indexOf('id="chest"'), 'chest after trades');
    // the card page uses the normal width now that the price columns are condensed
    assert.doesNotMatch(page, /<body class="wide">/);
    assert.match(page, /\/static\/gbprices\.js/);
    assert.match(page, /<h1>Ragavan, Nimble Pilferer<\/h1>/);
    assert.match(page, /Versions on MTGO<\/span><span class="stat-value">3</);
    assert.match(page, /You own<\/span><span class="stat-value">2</);
    assert.match(page, /goatbots\.com\/card\/ragavan-nimble-pilferer/);
    // Lists link to the card page
    assert.match(await html('/mtgo/collection'), /href="\/mtgo\/card\/Ragavan%2C%20Nimble%20Pilferer"/);
    // Toggle short-term watch on the MH2R version, then off again
    await form('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer') + '/watch', { mtgoId: '99001', list: 'short' });
    page = await html('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer'));
    assert.match(page, /Added Ragavan, Nimble Pilferer \(MH2R\) to the short-term watch list/);
    assert.match(page, /class="pill-btn on"[^>]*>✓ Short/);
    assert.match(await html('/mtgo/watch/short'), /MH2R/);
    await form('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer') + '/watch', { mtgoId: '99001', list: 'short' });
    assert.match(await html('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer')), /Removed Ragavan/);
    // Trade log
    await form('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer') + '/trades', { date: '2026-11-01', direction: 'buy', mtgoId: '90543', qty: '2', price: '55', counterparty: 'GoatBots', note: 'xmas' });
    await form('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer') + '/trades', { date: '2026-11-10', direction: 'sell', qty: '1', price: '62.5', counterparty: 'Cardhoarder' });
    page = await html('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer'));
    assert.match(page, /Bought 2 for 110\.00 tix · sold 1 for 62\.50 tix · net -47\.50 tix/);
    const tradeId = page.match(/\/trades\/([a-f0-9]{24})\/delete/)[1];
    // Edit: the sale was logged without a version; add it later and fix the price
    assert.match(page, new RegExp(`data-edit-trade="${tradeId}"`));
    assert.match(page, new RegExp(`<tr class="trade-edit-row" id="edit-${tradeId}" hidden>`));
    await form('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer') + `/trades/${tradeId}/edit`, { date: '2026-11-11', direction: 'sell', mtgoId: '90543', qty: '1', price: '60', counterparty: 'Cardhoarder', note: 'fixed' });
    page = await html('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer'));
    assert.match(page, /sold 1 for 60\.00 tix/);
    assert.match(page, /2026-11-11/);
    assert.match(page, new RegExp(`id="edit-${tradeId}" hidden>[\\s\\S]*?<option value="90543" selected>`));
    // …but not to another card's version, or one that doesn't exist
    await form('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer') + `/trades/${tradeId}/edit`, { direction: 'sell', mtgoId: '50000', qty: '1', price: '1' });
    assert.match(await html('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer')), /That version is Force of Will[\s\S]*sold 1 for 60\.00 tix/);
    await form('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer') + `/trades/${tradeId}/edit`, { direction: 'sell', mtgoId: '12345678', qty: '1', price: '1' });
    assert.match(await html('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer')), /sold 1 for 60\.00 tix/);
    await form('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer') + `/trades/${tradeId}/delete`, {});
    assert.match(await html('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer')), /Bought 2 for 110\.00 tix · sold 0/);
    // A second CSV upload records per-card changes
    const csv = 'Card Name,Quantity,ID #,Rarity,Set,Collector #,Premium\n"Ragavan, Nimble Pilferer",3,90543,Mythic,MH2,138,Yes\nEvent Tickets,10,1,,,,No\n';
    const fd = new FormData();
    fd.append('file', new Blob([csv], { type: 'text/csv' }), 'export2.csv');
    assert.strictEqual((await req('/mtgo/upload', { method: 'POST', body: fd, headers: { accept: 'application/json' } })).status, 200);
    page = await html('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer'));
    assert.match(page, /<td class="num">2<\/td>\s*<td class="num">3<\/td>\s*<td class="num up">\+1<\/td>/);
    assert.match(await html('/mtgo/card/' + encodeURIComponent('Force of Will')), /<td class="num down">-1<\/td>/);
    // Unknown card
    assert.strictEqual((await req('/mtgo/card/Not%20A%20Card')).status, 404);
    // Live prices endpoint (vendors disabled in tests)
    const live = await (await req('/mtgo/api/live?name=Force%20of%20Will')).json();
    assert.strictEqual(live.disabled, true);
  });

  await t.test('GoatBots trade history import skips duplicates', async () => {
    const hdr = 'timestamp,time_cet,bot,get_value,give_value,credits_before,credits_after,method,itemID,name,cardset,rarity,foil,quantity,price\n';
    const t1 = '1787843359,"2026-08-27 17:09:19",GoatBots1,41.5,42,0.38,0.88,get,90543,"Ragavan, Nimble Pilferer",MH2,Mythic,1,1,41.5\n' +
               '1787843359,"2026-08-27 17:09:19",GoatBots1,41.5,42,0.38,0.88,give,1,"Event Ticket",EVT,Common,0,42,1\n';
    const t2 = '1787801349,"2026-08-27 05:29:09",GoatBots2,0,12.1,0.30,0.38,give,50000,"Force of Will",EMA,Mythic,0,1,12.1\n';
    const send = async (body) => {
      const fd = new FormData();
      fd.append('file', new Blob(['\uFEFF' + body], { type: 'text/csv' }), 'goatbots-trade-history.csv');
      const r = await req('/mtgo/trades/upload', { method: 'POST', body: fd, headers: { accept: 'application/json' } });
      return [r.status, await r.json()];
    };
    let [status, j] = await send(hdr + t1);
    assert.strictEqual(status, 200, JSON.stringify(j));
    assert.deepStrictEqual([j.tradesInFile, j.newTrades, j.newItems], [1, 1, 1]); // Event Tickets aren't a card entry
    [, j] = await send(hdr + t1 + t2); // overlapping download
    assert.deepStrictEqual([j.tradesInFile, j.newTrades, j.duplicateTrades, j.newItems], [2, 1, 1, 1]);
    [status, j] = await send('Card Name,Quantity,ID #,Rarity,Set,Collector #,Premium\n"X",1,2,C,S,1,No\n');
    assert.strictEqual(status, 400);
    assert.match(j.error, /collection export, not a trade history/);
    const page = await html('/mtgo/trades');
    assert.match(page, /2 trades<\/p>/);
    assert.match(page, /42 Event Tickets/);
    const card = await html('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer'));
    assert.match(card, /GoatBots import/);
    assert.match(card, /GoatBots1/);
  });

  await t.test('nav search: suggestions ranked by watch list / collection / all', async () => {
    let r = await (await req('/mtgo/api/suggest?q=rag')).json();
    assert.deepStrictEqual(r[0], { name: 'Ragavan, Nimble Pilferer', tier: 2, label: 'owned' });
    // Put Force of Will on the long-term list → it becomes tier 1
    await form('/mtgo/card/' + encodeURIComponent('Force of Will') + '/watch', { mtgoId: '50000', list: 'long' });
    r = await (await req('/mtgo/api/suggest?q=force')).json();
    assert.deepStrictEqual(r[0], { name: 'Force of Will', tier: 1, label: 'long' });
    const go = await req('/mtgo/go?q=forc');
    assert.strictEqual(go.status, 303);
    assert.strictEqual(go.headers.get('location'), '/mtgo/card/Force%20of%20Will');
    assert.match(await html('/mtgo'), /id="nav-search"/);
  });

  await t.test('collection changes become unconfirmed trades; GoatBots import and manual entry resolve them', async () => {
    // State now: Ragavan foil 90543 ×3, Event Tickets. Upload: Ragavan ×5 (+2), Force of Will EMA ×1 (+1)
    const upload = async (rows, name) => {
      const fd = new FormData();
      fd.append('file', new Blob(['Card Name,Quantity,ID #,Rarity,Set,Collector #,Premium\n' + rows], { type: 'text/csv' }), name);
      const r = await req('/mtgo/upload', { method: 'POST', body: fd, headers: { accept: 'application/json' } });
      return r.json();
    };
    const openCount = async () => Number((await html('/mtgo/trades')).match(/Unconfirmed <span class="muted small">\((\d+)\)/)[1]);
    const start = await openCount(); // earlier tests already left some
    await new Promise((r) => setTimeout(r, 1100)); // so a trade "just now" is after the previous upload
    const before = Math.floor(Date.now() / 1000);
    let u = await upload('"Ragavan, Nimble Pilferer",5,90543,Mythic,MH2,138,Yes\n"Force of Will",1,50000,Mythic,EMA,49,No\nEvent Tickets,3,1,,,,No\n', 'c3.csv');
    assert.deepStrictEqual(u.pending, { created: 2, checked: 2, resolved: 0 });
    assert.strictEqual(await openCount(), start + 2);
    let page;

    // A GoatBots download that includes buying 2 Ragavans inside the window resolves that one
    const hdr = 'timestamp,time_cet,bot,get_value,give_value,credits_before,credits_after,method,itemID,name,cardset,rarity,foil,quantity,price\n';
    const fd = new FormData();
    fd.append('file', new Blob([hdr + `${before},"x",GoatBots3,90,90,0,0,get,90543,"Ragavan, Nimble Pilferer",MH2,Mythic,1,2,45\n`], { type: 'text/csv' }), 'h.csv');
    const j = await (await req('/mtgo/trades/upload', { method: 'POST', body: fd, headers: { accept: 'application/json' } })).json();
    assert.deepStrictEqual([j.newTrades, j.pendingResolved, j.pendingOpen], [1, 1, start + 1]);

    // Fill in the Force of Will purchase by hand (bought from Dojo)
    page = await html('/mtgo/card/' + encodeURIComponent('Force of Will'));
    const ids = [...page.matchAll(/\/mtgo\/trades\/pending\/([a-f0-9]{24})\/resolve/g)].map((m) => m[1]);
    const id = ids[0]; // newest first: this upload's +1
    await form(`/mtgo/trades/pending/${id}/resolve`, { qty: '1', price: '12.5', date: new Date().toISOString().slice(0, 10), counterparty: 'Dojo', back: '/mtgo/trades#unconfirmed' });
    page = await html('/mtgo/trades');
    assert.match(page, /Saved to your trade history/);
    assert.strictEqual(await openCount(), start);
    const fow = await html('/mtgo/card/' + encodeURIComponent('Force of Will'));
    assert.match(fow, /Dojo/);
    assert.match(fow, /12\.50 tix/);

    // Sell 4 Ragavans that no trade explains → shows on the card page; bulk dismiss clears it
    u = await upload('"Ragavan, Nimble Pilferer",1,90543,Mythic,MH2,138,Yes\n"Force of Will",1,50000,Mythic,EMA,49,No\n', 'c4.csv');
    assert.strictEqual(u.pending.created, 1);
    const rag = await html('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer'));
    assert.match(rag, /Unconfirmed changes from collection uploads/);
    assert.match(rag, /−4/);
    const pid = rag.match(/\/mtgo\/trades\/pending\/([a-f0-9]{24})\/resolve/)[1];
    await form('/mtgo/trades/pending/dismiss', { ids: pid, back: '/mtgo/trades#unconfirmed' });
    assert.match(await html('/mtgo/trades'), /Dismissed 1 unconfirmed change\./);
  });

  await t.test('trades from the MTGO reader explain collection changes and give way to GoatBots', async () => {
    const auth = { authorization: `Bearer ${SYNC_TOKEN}` };
    const send = async (trade, headers = auth) => {
      const r = await fetch(`${BASE}/api/sync/trades`, { method: 'POST', body: JSON.stringify(trade), headers: { ...headers, 'content-type': 'application/json' } });
      return [r.status, await r.json()];
    };
    const stored = async () => (await (await fetch(`${BASE}/api/sync/collection`, { headers: auth })).json()).cards;
    const sync = async (ragavans, forces) => {
      const row = (name, qty, id, foil) => `"${name}",${qty},${id},Mythic,S,1,${foil},No,0\r\n`;
      const body = 'Card Name,Quantity,ID #,Rarity,Set,Collector #,Premium,Sideboarded,Annotation\r\n' + row('Ragavan, Nimble Pilferer', ragavans, 90543, 'Yes') + row('Force of Will', forces, 50000, 'No');
      const r = await fetch(`${BASE}/api/sync/collection`, { method: 'POST', body, headers: { ...auth, 'content-type': 'text/csv' } });
      return (await r.json()).pending;
    };
    const trade = (token, items) => ({ token, partner: 'GoatBots7', secondsAgo: 0, items });
    const ragavan = { method: 'get', mtgoId: '90543', name: 'Ragavan, Nimble Pilferer', set: 'mh2', rarity: 'Mythic', foil: true, qty: 3 };
    const tickets = { method: 'give', mtgoId: '1', name: 'Event Ticket', set: '', rarity: '', foil: false, qty: 136 };
    const ponder = { method: 'give', mtgoId: '77777', name: 'Ponder', set: 'LRW', rarity: 'Common', foil: false, qty: 1 };
    const first = trade('11111111-2222-3333-4444-555555555555', [ragavan, tickets]);

    assert.strictEqual((await fetch(`${BASE}/api/sync/collection`)).status, 401);
    assert.strictEqual((await send(first, {}))[0], 401);
    assert.strictEqual((await send(trade('nope', [ragavan])))[0], 400);
    assert.strictEqual((await send(trade(first.token, [{ ...ragavan, qty: 0 }])))[0], 400);
    assert.deepStrictEqual(await stored(), { 90543: 1, 50000: 1 });

    // Trade first, then the collection it changed: nothing left to confirm
    await new Promise((r) => setTimeout(r, 50));
    assert.deepStrictEqual(await send(first), [200, { recorded: true, pendingResolved: 0 }]);
    assert.deepStrictEqual(await send(first), [200, { recorded: false, pendingResolved: 0 }]);
    assert.deepStrictEqual(await sync(4, 1), { created: 1, checked: 1, resolved: 1 });
    assert.deepStrictEqual(await stored(), { 90543: 4, 50000: 1 });
    assert.strictEqual(await db.collection('trades').countDocuments({ source: 'mtgo' }), 1);

    // Collection first (the site was unreachable when the trade finished): resolved when it arrives
    const sold = { ...trade('66666666-2222-3333-4444-555555555555', [ponder]), secondsAgo: 0.2 };
    await db.collection('collection').insertOne({ _id: '77777', mtgoId: '77777', name: 'Ponder', set: 'LRW', foil: false, qty: 1 });
    await new Promise((r) => setTimeout(r, 400));
    assert.strictEqual((await sync(4, 1)).resolved, 0);
    assert.deepStrictEqual(await send(sold), [200, { recorded: true, pendingResolved: 1 }]);

    // Prices and credit from the bot's chat, when the reader could read them; nonsense is dropped
    const priced = {
      ...trade('88888888-2222-3333-4444-555555555555', [{ ...ponder, mtgoId: '88888', name: 'Karazikar', method: 'get', price: 2.79 }, { ...tickets, qty: 3, price: 1 }, { ...ponder, mtgoId: '88889', name: 'Measure', price: -1 }, { ...ponder, mtgoId: '88890', name: 'Gift', method: 'get', price: 0 }]),
      getValue: 2.79, giveValue: 3.04, creditsBefore: 0.3612, creditsAfter: 0.6112,
    };
    assert.strictEqual((await send(priced))[1].recorded, true);
    assert.match(await html('/mtgo/trades?q=Karazikar'), /@ 2\.79[\s\S]*3 Event Tickets[\s\S]*2\.79[\s\S]*3\.04[\s\S]*\+0\.25/);
    assert.deepStrictEqual((await db.collection('trades').find({ tradeId: `mtgo|${priced.token}` }).sort({ mtgoId: 1 }).toArray()).map((x) => [x.price, x.note]), [
      [2.79, "Recorded from MTGO, price from the bot's chat"],
      [null, 'Recorded from MTGO: 3 tickets given for the whole trade'],
      [0, 'Recorded from MTGO, free'],
    ]);
    await db.collection('gb_trades').deleteOne({ _id: `mtgo|${priced.token}` });

    const page = await html('/mtgo/trades');
    assert.match(page, /GoatBots7/);
    assert.match(page, /136 Event Tickets/);
    assert.doesNotMatch(page, /@ null/);
    const card = await html('/mtgo/card/' + encodeURIComponent('Ragavan, Nimble Pilferer'));
    assert.match(card, /Recorded from MTGO: 136 tickets given for the whole trade/);

    // GoatBots' own record of the first trade replaces it, prices included; the other one stays
    const fd = new FormData();
    const hdr = 'timestamp,time_cet,bot,get_value,give_value,credits_before,credits_after,method,itemID,name,cardset,rarity,foil,quantity,price\n';
    fd.append('file', new Blob([hdr + `${Math.floor(Date.now() / 1000) - 60},"x",GoatBots7,135.75,136,0,0.25,get,90543,"Ragavan, Nimble Pilferer",MH2,Mythic,1,3,45.25\n`], { type: 'text/csv' }), 'h.csv');
    await req('/mtgo/trades/upload', { method: 'POST', body: fd, headers: { accept: 'application/json' } });
    assert.deepStrictEqual((await db.collection('gb_trades').find({ source: 'mtgo' }).toArray()).map((x) => x.items[0].mtgoId), ['77777']);
    const log = await db.collection('trades').find({ counterparty: 'GoatBots7', mtgoId: '90543' }).toArray();
    assert.deepStrictEqual(log.map((x) => [x.source, x.price]), [['goatbots', 45.25]]);
    // and a trade GoatBots already covers isn't recorded again
    assert.strictEqual((await send({ ...first, token: '77777777-2222-3333-4444-555555555555' }))[1].recorded, false);
  });

  await t.test('other pages still render', async () => {
    assert.match(await html('/mtgo'), /Your lists/);

    // Highlights: only the four watchers are listed, banlist highlights get their own chip
    await db.collection('monitor_state').insertMany([
      { _id: 'reddit-mtgo', label: 'r/mtgo', lastError: 'HTTP 404' },
      { _id: 'banlist', label: 'Banlist (Wizards announcements)', lastChecked: new Date(), nextAnnouncementText: 'November 30, 2026', mode: 'watching' },
      { _id: 'reward-packs', label: 'Player Reward Packs', lastChecked: new Date(), cards: 12, lastUpdatedText: 'November 2, 2026' },
      { _id: 'home-runner', label: 'Home runner (hobbymini)', lastBeat: new Date(Date.now() - 20 * 60000) },
    ]);
    await db.collection('highlights').insertOne({ _id: 'b1', source: 'Banlist', monitorId: 'banlist', title: 'Banned and Restricted Announcement', url: 'https://magic.wizards.com/x', category: 'banlist', detectedAt: new Date() });
    const hl = await html('/mtgo');
    assert.doesNotMatch(hl, /r\/mtgo/);
    assert.match(hl, /Banlist \(Wizards announcements\)[\s\S]*Player Reward Packs[\s\S]*12 cards · updated November 2, 2026/);
    assert.match(hl, /badge-banlist/);
    assert.match(hl, /Home runner \(hobbymini\)[\s\S]*not checking in/);
    assert.match(hl, /Next announcement: November 30, 2026[\s\S]*checking every 30 seconds/);
    assert.match(await html('/mtgo?category=reward-pack'), /class="chip active">Reward packs/);
    assert.doesNotMatch(await html('/mtgo/collection'), /Most valuable cards/);
    assert.match(await html('/mtgo/collection'), /id="browse"[\s\S]*id="recent-trades"[\s\S]*Value by set[\s\S]*By rarity/);
    // Recent trades: the last 28 days, topped up to 10 with older ones
    {
      const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver' }).format(new Date(Date.now() - n * 86400000));
      const tr = db.collection('trades');
      await tr.deleteMany({});
      await tr.insertMany([
        { name: 'Recent Card', nameLower: 'recent card', direction: 'buy', qty: 2, price: 1.5, date: day(3), source: 'manual', counterparty: 'a player' },
        { name: 'Older Card', nameLower: 'older card', direction: 'sell', qty: 1, price: 4, date: day(60), source: 'goatbots' },
        { name: 'Undated Card', nameLower: 'undated card', direction: 'buy', qty: 1, price: 1, date: null, source: 'sheet' },
      ]);
      let col = await html('/mtgo/collection');
      assert.match(col, /id="recent-trades"/);
      assert.match(col, /the latest 2 \(1 in the last 28 days\)/);
      assert.match(col, /Recent Card[\s\S]*3\.00 tix[\s\S]*a player[\s\S]*Older Card[\s\S]*GoatBots/);
      assert.doesNotMatch(col, /Undated Card/);
      await tr.insertMany(Array.from({ length: 11 }, (_, i) => ({ name: `Card ${i}`, nameLower: `card ${i}`, direction: 'buy', qty: 1, price: 1, date: day(i + 1), source: 'manual' })));
      col = await html('/mtgo/collection');
      assert.match(col, /last 28 days ·/);
      assert.doesNotMatch(col, /Older Card/);
    }
    assert.match(await html('/home'), /MTGO Collection Manager/);
  });

  await t.test('dance recital scheduler: page, save and load a project', async () => {
    assert.match(await html('/home'), /Dance Recital Scheduler/);
    // the MTGO card search is only in the MTGO site's nav bar
    assert.doesNotMatch(await html('/showorder'), /id="nav-search"/);
    assert.doesNotMatch(await html('/swg/ships'), /id="nav-search"/);
    assert.doesNotMatch(await html('/home'), /id="nav-search"/);
    assert.match(await html('/showorder'), /Find schedules/);
    const empty = await (await req('/showorder/api/project', { headers: { accept: 'application/json' } })).json();
    assert.strictEqual(empty.project, null);
    // bigger than the site-wide 20 kB JSON limit, like a real studio's lists
    const dancers = Array.from({ length: 600 }, (_, i) => ({ name: `Dancer number ${i}`, age: 4 + (i % 14), family: i % 9 ? '' : `Family ${i}` }));
    const body = {
      raw: { dancers, enrollments: [{ class: 'Tiny Tap', dancer: 'Dancer number 0' }], dances: [{ name: 'Tap', classes: 'Tiny Tap', hair: 'down' }] },
      source: 'test',
      settings: { nights: 2, minGap: 2 },
      results: [{ label: 'Option 1', named: { nights: [{ seq: ['Tap'], split: 1 }] }, locks: { tap: { night: 0, act: 0, slot: 1 } } }],
      active: 0,
    };
    const put = await req('/showorder/api/project', { method: 'PUT', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) });
    assert.strictEqual(put.status, 200);
    const got = (await (await req('/showorder/api/project', { headers: { accept: 'application/json' } })).json()).project;
    assert.strictEqual(got.raw.dancers.length, 600);
    assert.deepStrictEqual(got.results[0].locks, { tap: { night: 0, act: 0, slot: 1 } });
    assert.strictEqual(got.settings.minGap, 2);
    const bad = await req('/showorder/api/project', { method: 'PUT', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ raw: { dancers: 'nope' } }) });
    assert.strictEqual(bad.status, 400);
    // still small everywhere else
    const big = await req('/mtgo/watch/short', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ pad: 'x'.repeat(30000) }) });
    assert.strictEqual(big.status, 413);
  });

  await t.test('swg ship builder: pages, ship list, save / load / delete a build', async () => {
    assert.match(await html('/home'), /SWG tools/);
    assert.doesNotMatch(await html('/home'), /Crafting Simulator/); // one tile for all the SWG tools
    const page = await html('/swg/ships');
    assert.match(page, /<h1>Ship Builder<\/h1>/);
    assert.match(page, /Ship Builder[\s\S]*Loot[\s\S]*Crafting/);
    assert.match(await html('/swg/shiploot'), /Add to RE Project/);
    assert.match(await html('/swg/crafting'), /<h1>Crafting<\/h1>/);
    assert.match(await html('/swg/ground'), /<h1>Loot<\/h1>[\s\S]*href="\/swg\/ground\/penalties"/);
    assert.match(await html('/swg/ground/penalties'), /<h1>NFS loot penalties<\/h1>/);
    const ground = await (await req('/swg/api/ground')).json();
    assert.ok(ground.items.length > 500 && ground.sources.length > 500);
    assert.match(await html('/swg/quests'), /<h1>Quests<\/h1>/);
    const quests = await (await req('/swg/api/quests')).json();
    assert.ok(quests.lines.length > 200 && quests.lines.every((l) => l.n && l.q.length));
    const json = { 'content-type': 'application/json', accept: 'application/json' };
    const { ships } = await (await req('/swg/api/ships', { headers: json })).json();
    assert.ok(ships.length >= 30);
    const krayt = ships.find((s) => s.id === 'hutt_turret_ship');
    assert.strictEqual(krayt.name, 'M22-T Krayt Heavy Fighter');
    const build = { ship: krayt.id, shipName: 'Krayt One', overloads: { weapon: { on: true, level: 3 } }, components: { reactor: { name: 'rct_generic', source: 'default' } } };
    assert.strictEqual((await req('/swg/api/builds/My%20Krayt', { method: 'PUT', headers: json, body: JSON.stringify(build) })).status, 200);
    const list = (await (await req('/swg/api/builds', { headers: json })).json()).builds;
    assert.deepStrictEqual(list.map((b) => b.name), ['My Krayt']);
    const got = (await (await req('/swg/api/builds/my%20krayt', { headers: json })).json()).build;
    assert.deepStrictEqual(got.overloads.weapon, { on: true, level: 3 });
    assert.strictEqual(got.shipName, 'Krayt One');
    const bad = await req('/swg/api/builds/x', { method: 'PUT', headers: json, body: JSON.stringify({ ...build, ship: 'nope' }) });
    assert.strictEqual(bad.status, 400);
    assert.strictEqual((await req('/swg/api/builds/My%20Krayt', { method: 'DELETE', headers: json })).status, 200);
    assert.strictEqual((await req('/swg/api/builds/My%20Krayt', { headers: json })).status, 404);

    // loot data and saved components (looted parts, RE projects)
    const loot = await (await req('/swg/api/loot', { headers: json })).json();
    assert.ok(loot.items.length > 500 && loot.npcs.length > 100);
    const comp = { kind: 'loot', type: 'weapon_capacitor', tier: 5, itemIds: ['cap_kse_mk3'], values: { capacitor_energy: 700, mass: 4000 }, ship: { energy: 700, mass: 4000, nope: 'x' } };
    assert.strictEqual((await req('/swg/api/components/Cap%20one', { method: 'PUT', headers: json, body: JSON.stringify(comp) })).status, 200);
    const re = { kind: 're', type: 'weapon_capacitor', tier: 5, values: { capacitor_energy: 735 }, ship: { energy: 735 }, components: [{ name: 'Kse Mk 3', itemIds: ['cap_kse_mk3'], values: { capacitor_energy: 700 }, typical: { mass: 5000 } }] };
    assert.strictEqual((await req('/swg/api/components/My%20RE', { method: 'PUT', headers: json, body: JSON.stringify(re) })).status, 200);
    const caps = (await (await req('/swg/api/components?type=weapon_capacitor', { headers: json })).json()).components;
    assert.deepStrictEqual(caps.map((c) => [c.name, c.kind, c.mass]).sort(), [['Cap one', 'loot', 4000], ['My RE', 're', undefined]]);
    assert.deepStrictEqual((await (await req('/swg/api/components?kind=re', { headers: json })).json()).components.map((c) => c.name), ['My RE']);
    const one = (await (await req('/swg/api/components/cap%20ONE', { headers: json })).json()).component;
    assert.deepStrictEqual(one.ship, { energy: 700, mass: 4000 }); // non-numbers dropped
    const gotRe = (await (await req('/swg/api/components/My%20RE', { headers: json })).json()).component;
    assert.deepStrictEqual(gotRe.components[0].typical, { mass: 5000 });
    const badTier = await req('/swg/api/components/x', { method: 'PUT', headers: json, body: JSON.stringify({ ...comp, tier: 11 }) });
    assert.strictEqual(badTier.status, 400);
    // tile layout per ship type
    assert.deepStrictEqual((await (await req('/swg/api/prefs', { headers: json })).json()).layouts, {});
    const order = ['weapon_1', 'weapon_0', 'reactor'];
    assert.strictEqual((await req('/swg/api/prefs/layout/xwing', { method: 'PUT', headers: json, body: JSON.stringify({ order }) })).status, 200);
    assert.deepStrictEqual((await (await req('/swg/api/prefs', { headers: json })).json()).layouts, { xwing: order });
    assert.strictEqual((await req('/swg/api/prefs/layout/nope', { method: 'PUT', headers: json, body: JSON.stringify({ order }) })).status, 400);
    await req('/swg/api/prefs/layout/xwing', { method: 'PUT', headers: json, body: JSON.stringify({ order: [] }) }); // reset
    assert.deepStrictEqual((await (await req('/swg/api/prefs', { headers: json })).json()).layouts, {});

    const cm = { kind: 'crafted', type: 'weapon', tier: 1, launcher: 'countermeasure', ship: { mass: 100 } };
    assert.strictEqual((await req('/swg/api/components/Chaff', { method: 'PUT', headers: json, body: JSON.stringify(cm) })).status, 200);
    const weapons = (await (await req('/swg/api/components?type=weapon', { headers: json })).json()).components;
    assert.deepStrictEqual(weapons.map((c) => [c.name, c.launcher]), [['Chaff', 'countermeasure']]);
    for (const n of ['Cap%20one', 'My%20RE', 'Chaff']) assert.strictEqual((await req('/swg/api/components/' + n, { method: 'DELETE', headers: json })).status, 200);
  });
  await t.test('swg crafting: schematic data, save / load / delete a crafted item', async () => {
    const json = { 'content-type': 'application/json', accept: 'application/json' };
    const data = await (await req('/swg/api/crafting', { headers: json })).json();
    assert.ok(data.schematics.length > 1000);
    const s = data.schematics.find((x) => x.id === 'armor/component/armor_layer_energy');
    assert.ok(s && data.targets[s.t]);
    const item = { schematic: s.id, props: [['armor_special_type', 2, 0, '', true], ['energyeffectiveness', 12.5, 10, 'exp_resistance', false]], inputs: { mode: 'uniform', uniform: 900 } };
    assert.strictEqual((await req('/swg/api/crafted/Energy%20layer', { method: 'PUT', headers: json, body: JSON.stringify(item) })).status, 200);
    assert.strictEqual((await req('/swg/api/crafted/Bad', { method: 'PUT', headers: json, body: JSON.stringify({ ...item, schematic: 'nope' }) })).status, 400);
    const list = (await (await req('/swg/api/crafted', { headers: json })).json()).items;
    assert.deepStrictEqual(list.map((x) => [x.name, x.target]), [['Energy layer', s.t]]);
    const got = (await (await req('/swg/api/crafted/energy%20layer', { headers: json })).json()).item;
    assert.deepStrictEqual(got.props, item.props);
    assert.strictEqual((await req('/swg/api/crafted/Energy%20layer', { method: 'DELETE', headers: json })).status, 200);
  });

  await t.test('users: one-time password link, own password change, old sessions end', async () => {
    const browser = () => {
      let jar = '';
      return async (p, data) => {
        const opts = data ? { method: 'POST', body: new URLSearchParams(data) } : {};
        const res = await fetch(BASE + p, { redirect: 'manual', ...opts, headers: { cookie: jar } });
        const sc = res.headers.get('set-cookie');
        if (sc) jar = sc.split(';')[0];
        return { status: res.status, to: res.headers.get('location'), text: await res.text() };
      };
    };
    const linkIn = (page) => (page.match(/value="http[^"]*(\/invite\/[\w-]{43})"/) || [])[1];
    const users = db.collection('users');

    const first = linkIn(await (await form('/admin/users', { username: 'pal', role: 'user', sites: 'swg' })).text());
    assert.ok(first);
    assert.ok(!JSON.stringify(await users.findOne({ _id: 'pal' })).includes(first.split('/')[2])); // only its hash is stored
    assert.match(await html('/admin'), /Hasn’t used their link yet/);
    assert.ok(!(await html('/admin')).includes('/invite/')); // and it isn't shown twice

    // no password yet: nothing signs in, including the stand-in used for unknown names
    const a = browser();
    for (const password of ['', 'not-a-real-password']) assert.strictEqual((await a('/login', { username: 'pal', password })).status, 401);

    // a new link replaces the first; opening a link (or a message app's preview of it) doesn't use it up
    const link = linkIn(await (await form('/admin/users/pal/invite', {})).text());
    assert.strictEqual((await a(first)).status, 410);
    assert.match((await a(link)).text, /Welcome, pal/);
    assert.strictEqual((await a(link, { password: 'short', confirm: 'short' })).status, 400);
    assert.strictEqual((await a(link, { password: 'first password', confirm: 'other password' })).status, 400);
    const used = await a(link, { password: 'first password', confirm: 'first password' });
    assert.deepStrictEqual([used.status, used.to], [302, '/home']);
    assert.match((await a('/home')).text, /Welcome back, pal/);
    assert.strictEqual((await a('/mtgo')).status, 403);
    assert.strictEqual((await a('/admin')).status, 403);
    assert.strictEqual((await a(link, { password: 'stolen password', confirm: 'stolen password' })).status, 410); // once only

    // changing it keeps this browser signed in and ends the others
    const b = browser();
    assert.strictEqual((await b('/login', { username: 'pal', password: 'first password' })).status, 302);
    assert.strictEqual((await b('/home')).status, 200);
    assert.strictEqual((await a('/account/password', { current: 'wrong', password: 'second password', confirm: 'second password' })).status, 400);
    assert.strictEqual((await a('/account/password', { current: 'first password', password: 'second password', confirm: 'second password' })).status, 302);
    assert.match((await a('/account')).text, /Password changed/);
    assert.strictEqual((await b('/home')).status, 302);
    assert.strictEqual((await b('/login', { username: 'pal', password: 'first password' })).status, 401);

    // forgotten: a new link leaves the old password working until it is used; an expired one does nothing
    const reset = linkIn(await (await form('/admin/users/pal/invite', {})).text());
    assert.strictEqual((await a('/home')).status, 200);
    await users.updateOne({ _id: 'pal' }, { $set: { 'invite.expiresAt': new Date(Date.now() - 1000) } });
    assert.strictEqual((await b(reset)).status, 410);
    assert.strictEqual((await b(reset, { password: 'third password', confirm: 'third password' })).status, 410);

    // the owner's password isn't changed or reset here
    assert.strictEqual((await form('/account/password', { current: 'correct horse', password: 'another password', confirm: 'another password' })).status, 400);
    assert.strictEqual((await form('/admin/users/me/invite', {})).status, 302);
    assert.match(await html('/admin'), /ADMIN_PASSWORD_HASH/);

    await users.deleteOne({ _id: 'pal' });
    assert.strictEqual((await a('/home')).status, 302);
  });

  await t.test('users: admin page, shared sub-sites, NFS off, own saves', async () => {
    const json = { 'content-type': 'application/json', accept: 'application/json' };
    assert.match(await html('/admin'), /<h1>Users<\/h1>/);
    const add = await form('/admin/users', { username: 'friend', password: 'a long password', role: 'user', sites: 'swg' });
    assert.strictEqual(add.status, 302);
    assert.match(await html('/admin'), /Added friend/);
    // the owner's build stays the owner's
    assert.strictEqual((await req('/swg/api/builds/Mine', { method: 'PUT', headers: json, body: JSON.stringify({ ship: 'xwing', overloads: {}, components: {} }) })).status, 200);

    // a second browser for the friend
    let jar = '';
    const as = async (p, opts = {}) => {
      const res = await fetch(BASE + p, { redirect: 'manual', ...opts, headers: { cookie: jar, ...(opts.headers || {}) } });
      const sc = res.headers.get('set-cookie');
      if (sc) jar = sc.split(';')[0];
      const body = await res.arrayBuffer();
      return new Response(body, { status: res.status, headers: res.headers });
    };
    const login = await as('/login', { method: 'POST', body: new URLSearchParams({ username: 'friend', password: 'a long password' }), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
    assert.strictEqual(login.status, 302);
    const home = await (await as('/home')).text();
    assert.match(home, /SWG tools/);
    assert.doesNotMatch(home, /MTGO Collection Manager|href="\/admin"/);
    assert.strictEqual((await as('/mtgo')).status, 403);
    assert.strictEqual((await as('/admin')).status, 403);
    const ships = await (await as('/swg/ships')).text();
    assert.doesNotMatch(ships, /Include NFS content/);
    assert.strictEqual((await as('/swg/ground/penalties')).status, 302); // NFS only
    assert.doesNotMatch(await (await as('/swg/ground')).text(), /penalties/);
    assert.match(ships, /name="swg-nfs" content="off"/);
    assert.deepStrictEqual((await (await as('/swg/api/builds', { headers: json })).json()).builds, []);

    // the owner turns NFS on and shares MTGO: applies on the friend's next request
    assert.strictEqual((await form('/admin/users/friend', [['role', 'user'], ['nfs', 'on'], ['sites', 'swg'], ['sites', 'mtgo']])).status, 302);
    assert.match(await (await as('/swg/ships')).text(), /Include NFS content/);
    assert.strictEqual((await as('/mtgo')).status, 200);

    // schematics: the admin excludes one for them; they hide another for themselves
    const layer = 'armor/component/armor_layer_energy';
    const ex = await req('/admin/api/users/friend/schematics', { method: 'PUT', headers: json, body: JSON.stringify({ excluded: [layer, 'not-a-schematic'] }) });
    assert.deepStrictEqual(await ex.json(), { ok: true, excluded: 1 });
    const theirs = await (await as('/swg/api/crafting', { headers: json })).json();
    assert.ok(!theirs.schematics.some((s) => s.id === layer));
    assert.ok(theirs.professions.some((p) => p.id === 'artisan') && theirs.professions.some((p) => p.id === 'medic'));
    const blocked = await as('/swg/api/crafted/x', { method: 'PUT', headers: json, body: JSON.stringify({ schematic: layer, props: [] }) });
    assert.strictEqual(blocked.status, 400);
    assert.ok((await (await req('/swg/api/crafting', { headers: json })).json()).schematics.some((s) => s.id === layer)); // not for the owner
    const hide = theirs.schematics.slice(0, 1200).map((s) => s.id); // bigger than the usual 20 kB body limit
    assert.strictEqual((await as('/swg/api/craft-prefs', { method: 'PUT', headers: json, body: JSON.stringify({ hidden: hide }) })).status, 200);
    assert.strictEqual((await (await as('/swg/api/craft-prefs', { headers: json })).json()).hidden.length, 1200);
    assert.deepStrictEqual((await (await req('/swg/api/craft-prefs', { headers: json })).json()).hidden, []); // the owner's list is separate

    // deleting the user signs them out
    assert.strictEqual((await form('/admin/users/friend/delete', {})).status, 302);
    assert.strictEqual((await as('/home')).status, 302);
    assert.strictEqual((await req('/swg/api/builds/Mine', { method: 'DELETE', headers: json })).status, 200);
  });
});
