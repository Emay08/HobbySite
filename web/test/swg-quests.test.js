const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { importQuests } = require('../lib/swgQuests');
const data = require('../data/swg-quests.json');

/** A tiny server: one quest giver with two jobs, and the people and foes in them */
function fakeServer() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'swg-quests-'));
  const w = (rel, text) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  const mob = (id, name, level) => w(`mobile/${id}.lua`, `${id} = Creature:new { objectName = "@mob/creature_names:${id}", customName = "${name}", level = ${level} }\nCreatureTemplates:addCreatureTemplate(${id}, "${id}")`);
  mob('giver', 'Pat Giver', 100);
  mob('thug', 'a Thug', 7);
  mob('boss', 'Big Boss (a boss)', 22);
  w('screenplays/tasks/talus/giver.lua', `
giver_missions = {
  { missionType = "assassinate", primarySpawns = { { npcTemplate = "boss", npcName = "" } }, secondarySpawns = { { npcTemplate = "thug", npcName = "" }, { npcTemplate = "thug", npcName = "" } }, itemSpawns = {}, rewards = { { rewardType = "credits", amount = 1500 } } },
  { missionType = "deliver", primarySpawns = { { npcTemplate = "thug", npcName = "Sam" } }, secondarySpawns = {}, itemSpawns = { { itemTemplate = "object/tangible/x.iff", itemName = "Letter" } }, rewards = { { rewardType = "faction", faction = "rebel", amount = 25 } } },
}
npcMapGiver = { { spawnData = { planetName = "rori", npcTemplate = "giver", x = 1, z = 0, y = 2, direction = 0, cellID = 0 }, worldPosition = { x = 10, y = -20 }, npcNumber = 1, missions = giver_missions } }
Giver = ThemeParkLogic:new { npcMap = npcMapGiver, className = "Giver", screenPlayState = "giver", planetName = "talus", faction = FACTIONREBEL }`);
  return root;
}

test('quest import: a quest giver’s jobs become a line with levels, steps and rewards', () => {
  const root = fakeServer();
  const { data: d } = importQuests({ root });
  const l = d.lines.find((x) => x.g === 'Pat Giver');
  assert.strictEqual(l.n, 'Pat Giver’s jobs');
  assert.strictEqual(l.p, 'rori'); // where the giver stands, not the script's planet
  assert.deepStrictEqual(l.pos, [10, -20]);
  assert.strictEqual(l.l, 22);
  assert.strictEqual(l.fac, 'rebel');
  assert.deepStrictEqual(l.q[0].s.map((s) => s.rw), [['1,500 credits'], ['25 Rebel faction']]);
  assert.match(l.q[0].s[0].t, /^Kill Big Boss \(CL 22\), with 2 × Thug \(CL 7\)$/);
  assert.match(l.q[0].s[1].t, /^Deliver Letter to Sam$/);
  assert.deepStrictEqual(l.rw, ['25 Rebel faction']);
  fs.rmSync(root, { recursive: true });
});

test('quest data: every line is complete and consistent', () => {
  assert.ok(data.lines.length > 250);
  const ids = new Set();
  for (const l of data.lines) {
    assert.ok(!ids.has(l.id), 'twice: ' + l.id);
    ids.add(l.id);
    assert.match(l.id, /^[\w-]+$/);
    assert.ok(l.n && l.g && l.q.length, l.id);
    assert.ok(['yes', 'partly', 'no'].includes(l.rep), l.id);
    if (l.p) assert.ok(data.planets.includes(l.p), l.id + ' ' + l.p);
    const levels = l.q.flatMap((q) => q.s.map((s) => s.l || 0));
    assert.ok(!l.l || levels.includes(l.l), l.id);
    for (const q of l.q) {
      assert.ok(q.n && q.s.length, `${l.id}: ${q.n}`);
      for (const s of q.s) {
        assert.ok(s.t && !/undefined|NaN|\{\w+\}|\.iff|@\w+/.test(s.t), `${l.id}: ${s.t}`);
        for (const r of s.rw || []) assert.ok(r && !/undefined|NaN|\.iff|@\w+/.test(r), `${l.id}: ${r}`);
      }
    }
  }
  for (const p of ['corellia', 'dantooine', 'dathomir', 'endor', 'kashyyyk', 'lok', 'mustafar', 'naboo', 'rori', 'talus', 'tatooine', 'yavin4']) assert.ok(data.planets.includes(p), p);
});

test('quest data: NFS content is marked, the base game isn’t', () => {
  for (const l of data.lines) {
    if (['kashyyyk', 'mustafar'].includes(l.p)) assert.ok(l.nfs, l.id);
    if (l.id.startsWith('npc-')) assert.ok(!l.nfs, l.id);
  }
});

test('quest data: pilot careers, instances, events and record keepers', () => {
  const line = (id) => data.lines.find((l) => l.id === id);
  const pilots = data.lines.filter((l) => l.id.startsWith('pilot-'));
  assert.strictEqual(pilots.length, 9);
  for (const l of pilots) {
    for (const t of [1, 2, 3, 4]) assert.ok(l.q.filter((q) => q.n.startsWith(`Tier ${t}, mission`)).length >= 4, `${l.id} tier ${t}`);
    assert.ok(l.q.some((q) => /^Master pilot/.test(q.n) && q.s.length === 2), l.id);
    assert.ok(l.space && !l.l, l.id);
  }
  assert.strictEqual(line('raid-sher-kar').l, 400);
  assert.match(line('raid-sher-kar').lock, /06:00/);
  assert.strictEqual(line('event-world-boss').l, 350); // the easiest of the six
  assert.ok(line('event-kessel').t.includes('event'));
  for (const l of data.lines) for (const t of [].concat(l.t || [])) assert.ok(['ground', 'space', 'instance', 'event'].includes(t), l.id);
  // 25 quest givers on Tatooine, 8 on Dantooine and three theme parks
  assert.strictEqual(data.lines.filter((l) => l.reset).length, 36);
});
