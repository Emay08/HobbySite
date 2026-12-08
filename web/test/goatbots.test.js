const test = require('node:test');
const assert = require('node:assert');
const { parseCardPage, livePriceShapes, cardUrl, _cache, _resetQueue } = require('../lib/goatbots');

// Same structure as a GoatBots card page (Dec 2026), with made-up shapes
const sym = (id, d) => `<symbol id="${id}" viewBox="0 0 4628 1000"><path d="${d}" fill="currentColor"></path></symbol>`;
const row = (label, hover, foil, buy, sell) => `<li data-item="x" ${foil ? 'data-foil="1"' : ''}><a href="#">
  <div class="name col5">${label}</div>
  <div class="rarity col4 rare" data-hover="${hover}"><svg class="set-icon"><use href="/img/sprites.svg#cardset"></use></svg></div>
  <div class="wide buy col4">${buy}</div><div class="wide sell col4">${sell}</div></a></li>`;
const use = (id) => `<svg><use href="#${id}"></use></svg>`;
const PAGE = `<html><body><svg style="display:none"><defs>
  ${sym('price-0', 'M10 10L20 20Z')}${sym('price-1', 'M1 1Q2 2 3 3Z')}
  <symbol id="price-2" viewBox="0 0 10 10" onload="alert(1)"><path d="M0 0L1 1" onclick="alert(2)"/><script>alert(3)</script></symbol>
  <symbol id="price-3" viewBox="0 0 10 10"><path d="M0 0&quot; onmouseover=&quot;x"/></symbol>
</defs></svg>
<ul class="price-list col7 card selectable"><li class="header"><a><div class="name col5">Version</div></a></li>
  ${row('Foil  (Vintage Masters)', 'Vintage Masters Rare (VMA)', true, use('price-0'), use('price-1'))}
  ${row('Japanese (SOS Mystical Archive)', 'Secrets of Strixhaven Mystical Archive Mythic (SOA)', false, use('price-2'), use('price-3'))}
  ${row('Regular (SOS Mystical Archive)', 'Secrets of Strixhaven Mystical Archive Mythic (SOA)', false, '-', use('price-0'))}
</ul></body></html>`;

test('GoatBots: copies each version\'s price shapes unchanged, nothing else', () => {
  const rows = parseCardPage(PAGE);
  assert.deepStrictEqual(rows.map((r) => [r.variant, r.set, r.foil]), [['Foil', 'VMA', true], ['Japanese', 'SOA', false], ['Regular', 'SOA', false]]);
  assert.strictEqual(rows[0].buy.svg, '<svg class="gb-price" viewBox="0 0 4628 1000" aria-hidden="true" focusable="false"><path d="M10 10L20 20Z" fill="currentColor"/></svg>');
  // only path outlines survive: no event handlers, scripts or other markup
  assert.strictEqual(rows[1].buy.svg, '<svg class="gb-price" viewBox="0 0 10 10" aria-hidden="true" focusable="false"><path d="M0 0L1 1" fill="currentColor"/></svg>');
  assert.strictEqual(rows[1].sell.svg, null); // a path with anything but drawing commands is dropped
  assert.deepStrictEqual([rows[2].buy.svg, rows[2].buy.text], [null, '-']);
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
