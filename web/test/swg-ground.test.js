const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { runLua, isTable, syms } = require('../lib/swgLua');
const G = require('../lib/swgGround');
const C = require('../public/swg-ground-calc.js');

const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);

test('Lua data files: tables, inheritance, merge(), flags, comments', () => {
  const env = {};
  const calls = [];
  const bad = runLua(`
    -- a comment with { braces
    base = { kind = "mob", level = 5 }
    list1 = { {"a",""}, {"b","x=1"} }
    list2 = { {"c",""} }
    one = base:new {
      level = 10 + 2, scale = -1.5,
      flags = AGGRESSIVE + ATTACKABLE,
      attacks = merge(list1, list2), --[[ block
      comment ]] ["key"] = { [3] = "three" },
    }
    function ignored() if x then y = 1 end end
    broken = { , }
    addThing("one", one)`, env, (n, a) => calls.push([n, a]));
  assert.strictEqual(bad, 1);
  const t = calls[0][1][1];
  assert.ok(isTable(t));
  assert.deepStrictEqual([t.k.kind, t.k.level, t.k.scale], ['mob', 12, -1.5]);
  assert.deepStrictEqual(syms(t.k.flags), ['AGGRESSIVE', 'ATTACKABLE']);
  assert.deepStrictEqual(t.k.attacks.a.map((x) => x.a[0]), ['a', 'b', 'c']);
  assert.strictEqual(t.k.key.k['3'], 'three');
});

/** A tiny server: one item list, two mobs, one lair, one screenplay, custom scripts in a folder next to it */
function fakeServer() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swg-ground-'));
  const w = (rel, text) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  const S = 'src/MMOCoreORB/bin/scripts/';
  const item = (id, iff, stats, more = '') => `${id} = {\n minimumLevel = 0, maximumLevel = -1, customObjectName = "", directObjectTemplate = "${iff}",\n craftingValues = { ${stats} },${more}\n}\naddLootItemTemplate("${id}", ${id})\n`;
  w(S + 'loot/serverobjects.lua', 'includeFile("all.lua")\nincludeFile("../custom_scripts/loot/serverobjects.lua")');
  w(S + 'loot/all.lua', item('test_rifle', 'object/weapon/ranged/rifle/test.iff', '{"mindamage",100,200,0},{"maxdamage",300,400,0},{"attackspeed",9,4.5,1},{"hitpoints",750,1500,0}')
    + item('broken_thing', 'object/tangible/loot/misc/thing.iff', '', ' junkDealerTypeNeeded = JUNKGENERIC')
    + item('medal', 'object/tangible/loot/quest/medal.iff', '')
    + 'g1 = { lootItems = { {itemTemplate = "test_rifle", weight = 2500000}, {itemTemplate = "broken_thing", weight = 7500000} } }\naddLootGroupTemplate("g1", g1)\n'
    + 'g2 = { lootItems = { {groupTemplate = "g1", weight = 5000000} } }\naddLootGroupTemplate("g2", g2)');
  w(S + 'object/weapon/ranged/rifle/test.lua', 'x = shared:new { damageType = ENERGY, armorPiercing = HEAVY, xpType = "combat_rangedspecialize_rifle" }\nObjectTemplates:addTemplate(x, "object/weapon/ranged/rifle/test.iff")');
  w(S + 'object/weapon/melee/unarmed/unarmed_default.lua', 'x = shared:new { damageType = KINETIC, armorPiercing = NONE }\nObjectTemplates:addTemplate(x, "object/weapon/melee/unarmed/unarmed_default.iff")');
  w(S + 'commands/shot.lua', 'ShotCommand = { name = "headshot1", weaponType = RIFLEWEAPON, }');
  w(S + 'commands/hit.lua', 'HitCommand = { name = "melee1hhit1", weaponType = ONEHANDMELEEWEAPON, }');
  const mob = (id, level, loot, extra = '') => `${id} = Creature:new { customName = "${id}", mobType = MOB_NPC, level = ${level}, chanceHit = 1.5, damageMin = 100, damageMax = 200, baseHAM = 1000, baseHAMmax = 1200, armor = 1, resists = {10,0,-1,130,0,0,0,0,-1}, pvpBitmask = AGGRESSIVE + ATTACKABLE, creatureBitmask = PACK, lootGroups = { ${loot} }, primaryWeapon = "guns", secondaryWeapon = "none", primaryAttacks = { {"headshot1",""}, {"melee1hhit1",""} }, secondaryAttacks = { }${extra} }\nCreatureTemplates:addCreatureTemplate(${id}, "${id}")\n`;
  w(S + 'mobile/creatures.lua', 'Creature = { primaryWeapon = "unarmed", secondaryWeapon = "none" }\nincludeFile("serverobjects.lua")');
  w(S + 'mobile/serverobjects.lua', 'includeFile("mobs.lua")\nincludeFile("../custom_scripts/mobile/serverobjects.lua")');
  w(S + 'mobile/mobs.lua', 'guns = { "object/weapon/ranged/rifle/test.iff", "object/weapon/ranged/rifle/test.iff", "object/weapon/melee/unarmed/unarmed_default.iff" }\naddWeapon("guns", guns)\n'
    + mob('grunt', 50, '{ groups = { {group = "g2", chance = 10000000} } }')
    + 'lair1 = Lair:new { mobiles = {{"grunt",1}} }\naddLairTemplate("lair1", lair1)\nlok_easy = { lairSpawns = { { lairTemplateName = "lair1" } } }\naddSpawnGroup("lok_easy", lok_easy)');
  w(S + 'screenplays/cave.lua', 'Cave = ScreenPlay:new { lootContainers = { 1234 }, lootLevel = 26, lootGroups = { { groups = {{group = "g1", chance = 10000000}}, lootChance = 8000000 } } }\nfunction Cave:start() spawnMobile("naboo", "grunt", 1) end\nfunction Cave:done() createLoot(pInventory, "medal", 0, true) end');
  w('My-CustomScripts/loot/serverobjects.lua', '');
  w('My-CustomScripts/mobile/serverobjects.lua', 'includeFile("../custom_scripts/mobile/boss.lua")');
  w('My-CustomScripts/mobile/boss.lua', mob('boss', 300, '{ groups = { {group = "g1", chance = 10000000} }, lootChance = 5000000 }, { groups = { {group = "g1", chance = 10000000} }, lootChance = 1000000 }'));
  w('My-CustomScripts/screenplays/rewards.lua', 'Q:payRewardsAs({ ["big_quest"] = { [0] = { loot = "test_rifle", level = 48 } } })');
  w('My-CustomScripts/screenplays/cube.lua', 'Recipes = { ["object/a/medal.iff|object/a/piece_b.iff|object/a/piece_c.iff"] = { loot = "test_rifle" } }\nfunction f(p) createLoot(p, r.loot, 1, false) end');
  w('My-CustomScripts/screenplays/box.lua', 'Box = { lootLevel = 81, boxes = { a = { loot = "test_rifle" } } }\nfunction f(p) createLoot(pInventory, box.loot, self.lootLevel, false) end');
  return dir;
}

test('import: include chain, custom scripts, planets, weapons, containers, rewards', (t) => {
  const dir = fakeServer();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const root = G.findScripts(path.join(dir, 'src'));
  assert.ok(root.endsWith(path.join('MMOCoreORB', 'bin', 'scripts')));
  const custom = G.findCustom(root);
  assert.ok(custom.endsWith('My-CustomScripts'));
  const { data } = G.importGround({ root, custom, publicList: { items: ['test_rifle', 'broken_thing'], sources: ['grunt'] } });

  assert.deepStrictEqual(data.sources.map((s) => s.id).slice(0, 4), ['boss', 'quest:box.lua', 'grunt', 'quest:big_quest']); // highest level first
  const [boss, , grunt] = data.sources;
  assert.strictEqual(boss.nfs, 1);
  assert.strictEqual(grunt.nfs, undefined);
  assert.deepStrictEqual(grunt.p.map((p) => data.planets[p]), ['lok', 'naboo']); // spawn group + screenplay
  assert.strictEqual(grunt.loot[0][0], 0.3); // no lootChance: 20 % + 0.2 % per level
  assert.deepStrictEqual(data.items.map((i) => [i.id, i.c]), [['test_rifle', 'weapon'], ['broken_thing', 'junk'], ['medal', 'quest']]);
  assert.deepStrictEqual([data.items[0].dt, data.items[0].ap], ['energy', 3]);
  assert.deepStrictEqual(grunt.a[0].map((i) => data.attacks[i]), ['Head Shot 1']); // no one-handed weapon in its list

  const mix = C.damageMix(data, grunt.w[0], grunt.d);
  near(mix[0].share, 2 / 3);
  assert.deepStrictEqual(mix.map((m) => [m.type, m.ap, m.min, m.max]), [['energy', 3, 70, 140], ['kinetic', 0, 100, 200]]);

  const drops = C.makeDrops(data);
  near(drops.sourceMix(grunt).get(0), 0.3 * 0.5 * 0.25);
  near(drops.sourceMix(boss).get(0), 1 - (1 - 0.5 * 0.25) * (1 - 0.1 * 0.25));
  assert.ok(data.sources.some((s) => s.k === 'container' && s.l === 26));
  const medal = data.sources.find((s) => s.k === 'quest' && drops.sourceMix(s).has(2));
  assert.ok(medal);

  const cube = data.sources.find((s) => s.k === 'cube');
  assert.deepStrictEqual([cube.l, cube.pl, [...drops.sourceMix(cube)]], [25, 1, [[0, 1]]]); // rolled at the player's level
  assert.deepStrictEqual(data.items[0].rec, ['Medal + Piece B + Piece C']);
  assert.strictEqual(data.sources.find((s) => s.id === 'quest:box.lua').l, 81);

  const pub = G.withoutNfs(data);
  assert.ok(!JSON.stringify(pub).includes('boss') && !JSON.stringify(pub).includes('medal'));
  assert.strictEqual(C.makeDrops(pub).sourceMix(pub.sources[0]).get(0), drops.sourceMix(grunt).get(0));
});

test('quality odds follow the source level', () => {
  const sum = (o) => o.normal + o.yellow + o.exceptional + o.legendary;
  for (const l of [1, 50, 120, 336, 400]) near(sum(C.tierOdds(l)), 1);
  assert.deepStrictEqual(C.tierOdds(0), { normal: 1, yellow: 0, exceptional: 0, legendary: 0 });
  assert.strictEqual(C.oneIn(C.tierOdds(50).legendary), '1 in 1,000,001'); // no bonus up to level 50
  assert.strictEqual(C.oneIn(C.tierOdds(350).legendary), '1 in 32,258'); // 30 + the 0 roll, out of 1,000,001
  assert.strictEqual(C.tierOdds(100, true).normal, 0);
});

test('stat ranges per quality, and every simulated roll stays inside them', () => {
  const it = { id: 'w', c: 'weapon', lv: undefined, s: [['mindamage', 100, 200, 0], ['maxdamage', 300, 400, 0], ['attackspeed', 9, 4.5, 1], ['attackmindcost', 20, 10, 0], ['hitpoints', 750, 1500, 0], ['zerorangemod', -10, 10, 0]] };
  const R = (k, t) => C.statRange(it, it.s.find((r) => r[0] === k), t);
  assert.deepStrictEqual(R('mindamage', 'normal'), [100, 100]);
  assert.deepStrictEqual(R('mindamage', 'yellow'), [100, 400]); // 200 + 2 × 100
  assert.deepStrictEqual(R('mindamage', 'legendary'), [100, 1100]);
  near(R('attackspeed', 'exceptional')[1], 0.5); // 4.5 / 9
  assert.deepStrictEqual(R('hitpoints', 'legendary'), [750, 750]); // weapons don't roll condition or range modifiers
  assert.deepStrictEqual(R('zerorangemod', 'legendary'), [-10, -10]);
  for (const tier of C.TIERS) {
    const rng = C.seeded(tier);
    for (let i = 0; i < 4000; i++) {
      const v = C.roll(it, 300, tier, rng);
      for (const r of it.s) {
        const [a, b] = C.statRange(it, r, tier);
        assert.ok(v[r[0]] >= Math.min(a, b) - 1e-6 && v[r[0]] <= Math.max(a, b) + 1e-6, `${tier} ${r[0]} ${v[r[0]]} outside ${a}–${b}`);
      }
    }
  }
});

test('armour protections, attachments, crystals', () => {
  const it = { c: 'armor', vuln: ['heat'], s: [['armor_effectiveness', 4, 29, 0], ['kineticeffectiveness', 10, 40, 0]] };
  const p = C.protections(it, { armor_effectiveness: 70, kineticeffectiveness: 40 });
  assert.deepStrictEqual([p.kinetic, p.energy, p.heat], [80, 70, 0]);
  assert.deepStrictEqual(C.attachmentMods(336, 'normal'), { min: 24, max: 25, count: 1 });
  assert.strictEqual(C.attachmentMods(336, 'legendary').count, 3);
  assert.deepStrictEqual(C.crystalStat([0, 50], 280), [0, 50]);
  assert.strictEqual(C.crystalStat([0, 50], 60)[1], 50);
  assert.ok(C.crystalStat([0, 50], 5)[1] < 50);
});

test('the shipped data file is complete and sorted by level', () => {
  const d = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'swg-ground.json'), 'utf8'));
  assert.ok(d.source && d.generatedAt);
  for (let i = 1; i < d.sources.length; i++) assert.ok(d.sources[i - 1].l >= d.sources[i].l);
  const drops = C.makeDrops(d);
  const krayt = d.sources.find((s) => s.id === 'krayt_dragon_ancient');
  const pearl = d.items.findIndex((i) => i.id === 'krayt_dragon_pearl');
  assert.ok(drops.sourceMix(krayt).get(pearl) > 0.05);
  for (const s of d.sources) for (const p of drops.sourceMix(s).values()) assert.ok(p > 0 && p <= 1);
});

/** A .tre archive holding the given files, compressed like the game's own */
function makeTre(files) {
  const z = require('zlib');
  const names = Object.keys(files);
  const blobs = names.map((n) => z.deflateSync(files[n]));
  const toc = Buffer.alloc(names.length * 24);
  let at = 36;
  let nameAt = 0;
  names.forEach((n, i) => {
    [0, files[n].length, at, 2, blobs[i].length, nameAt].forEach((v, k) => toc.writeUInt32LE(v, i * 24 + k * 4));
    at += blobs[i].length;
    nameAt += n.length + 1;
  });
  const text = Buffer.from(names.map((n) => n + '\0').join(''), 'latin1');
  const [a, b] = [z.deflateSync(toc), z.deflateSync(text)];
  const h = Buffer.alloc(36);
  h.write('EERT5000', 'latin1');
  [names.length, at, 2, a.length, 2, b.length, text.length].forEach((v, k) => h.writeUInt32LE(v, 8 + k * 4));
  return Buffer.concat([h, ...blobs, a, b]);
}
function makeStf(entries) {
  const u32 = (v) => { const b = Buffer.alloc(4); b.writeUInt32LE(v); return b; };
  const list = Object.entries(entries);
  return Buffer.concat([u32(0xabcd), Buffer.from([1]), u32(list.length + 1), u32(list.length),
    ...list.flatMap(([, t], i) => [u32(i + 1), u32(0), u32(t.length), Buffer.from(t, 'utf16le')]),
    ...list.flatMap(([k], i) => [u32(i + 1), u32(k.length), Buffer.from(k, 'latin1')])]);
}

test('game files: string tables and object names, newest archive first', (t) => {
  const { gameNames } = require('../lib/swgTre');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'swg-tre-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const named = (table, key) => Buffer.from(`XXXX0000objectName\0\x01\x01${table}\0\x01${key}\0`, 'latin1');
  fs.writeFileSync(path.join(dir, 'x_live.cfg'), '[SharedFile]\n searchTree_00_1=old.tre\n searchTree_00_9=new.tre\n searchTree_00_5=broken.tre\n searchTree_00_4=absent.tre\n');
  fs.writeFileSync(path.join(dir, 'old.tre'), makeTre({
    'string/en/mob/creature_names.stf': makeStf({ boss: 'Old name' }),
    'string/en/item_n.stf': makeStf({ Thing: 'A Thing' }),
    'object/shared_base.iff': named('item_n', 'thing'),
    'object/shared_child.iff': Buffer.from('FORM0000DERVXXXX0000object/shared_base.iff\0', 'latin1'),
  }));
  fs.writeFileSync(path.join(dir, 'new.tre'), makeTre({ 'string/en/mob/creature_names.stf': makeStf({ boss: 'GK Oppressor' }) }));
  fs.writeFileSync(path.join(dir, 'broken.tre'), 'not an archive, but longer than the header is');
  const g = gameNames(dir);
  t.after(() => g.close());
  assert.deepStrictEqual(g.archives, ['new.tre', 'old.tre']);
  assert.strictEqual(g.problems.length, 1);
  assert.strictEqual(g.strings.get('mob/creature_names').get('boss'), 'GK Oppressor');
  assert.strictEqual(g.strings.get('item_n').get('thing'), 'A Thing');
  assert.strictEqual(g.objectName('object/shared_child.iff'), '@item_n:thing'); // from its parent
  assert.strictEqual(g.objectName('object/shared_none.iff'), null);
});
