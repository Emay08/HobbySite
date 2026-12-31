/**
 * Ground loot for the SWG Loot page, read from the server scripts: every loot item, every mob that
 * drops loot, loot containers and script/quest rewards.
 *
 * Only what the server really loads is used: it follows the includeFile() chain from
 * loot/serverobjects.lua and mobile/serverobjects.lua, custom scripts last, so overrides win.
 *
 * Server rules this mirrors (NFS source):
 * - LootManagerImplementation::createLootFromCollection: each lootGroups entry of a mob is rolled on
 *   its own (lootChance / 10,000,000), then picks one group, which picks one item (nested groups);
 * - LootGroupCollectionEntry: an entry without lootChance gets 20 % + 0.2 % per level, and 0.3 % per
 *   level above 120;
 * - AiAgentImplementation: a mob gets one weapon at random from its primary list and one from its
 *   secondary list; its damage is damageMin–damageMax × (1 − 0.1 × the weapon's armour piercing).
 * How stats are rolled is in public/swg-ground-calc.js.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { runLua, readTableAt, isTable, syms, sym, stripComments } = require('./swgLua');

const ROLL = 10000000;
const PLANETS = ['corellia', 'dantooine', 'dathomir', 'endor', 'kashyyyk', 'lok', 'mustafar', 'naboo', 'rori', 'talus', 'tatooine', 'yavin4'];
const AP = { NONE: 0, LIGHT: 1, MEDIUM: 2, HEAVY: 3 };
const RESISTS = ['kinetic', 'energy', 'blast', 'heat', 'cold', 'electricity', 'acid', 'stun', 'lightsaber'];

// ---------- finding the folders ----------

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const isFile = (p) => { try { return fs.statSync(p).isFile(); } catch { return false; } };
const isScripts = (p) => isFile(path.join(p, 'loot', 'serverobjects.lua')) && isDir(path.join(p, 'mobile'));

/** The bin/scripts folder at or below the given one. */
function findScripts(start) {
  let level = [start];
  for (let depth = 0; depth < 5 && level.length; depth++) {
    const next = [];
    for (const d of level) {
      if (isScripts(d)) return d;
      const direct = path.join(d, 'MMOCoreORB', 'bin', 'scripts');
      if (isScripts(direct)) return direct;
      try {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) if (e.isDirectory() && !/^(\.git|node_modules|src|build|utils)$/.test(e.name)) next.push(path.join(d, e.name));
      } catch { /* unreadable folder */ }
    }
    level = next;
  }
  return null;
}

/** custom_scripts: the submodule folder when it's filled in, else a …CustomScripts… folder near the source. */
function findCustom(root) {
  const ok = (d) => isDir(d) && (isFile(path.join(d, 'loot', 'serverobjects.lua')) || isFile(path.join(d, 'mobile', 'serverobjects.lua')));
  if (ok(path.join(root, 'custom_scripts'))) return path.join(root, 'custom_scripts');
  let dir = root;
  for (let i = 0; i < 6; i++) {
    dir = path.dirname(dir);
    let names = [];
    try { names = fs.readdirSync(dir); } catch { /* ignore */ }
    for (const n of names.filter((x) => /custom-?_?scripts/i.test(x))) {
      const d = path.join(dir, n);
      if (ok(d)) return d;
      if (ok(path.join(d, n))) return path.join(d, n);
    }
  }
  return null;
}

// ---------- names ----------

/** The text files inside a zip (stored or deflated). */
function readZip(file) {
  const b = fs.readFileSync(file);
  let e = b.length - 22;
  while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip file: ' + file);
  let p = b.readUInt32LE(e + 16);
  const out = [];
  for (let n = b.readUInt16LE(e + 10); n > 0; n--) {
    const method = b.readUInt16LE(p + 10);
    const size = b.readUInt32LE(p + 20);
    const nameLen = b.readUInt16LE(p + 28);
    const at = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nameLen);
    const data = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28);
    const raw = b.subarray(data, data + size);
    out.push({ name, text: (method === 8 ? zlib.inflateRawSync(raw) : raw).toString('utf8') });
    p += 46 + nameLen + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return out;
}

/** The client's string tables (doc/insert_strings.zip): Map("file" → Map(key → text)) */
function readStrings(sql) {
  const files = new Map();
  const re = /values \("string\/en\/([^"]+)\.stf", \d+, "([^"]*)", "((?:\\.|[^"\\]|"(?!\);))*)"\);/g;
  for (const m of sql.matchAll(re)) {
    if (!files.has(m[1])) files.set(m[1], new Map());
    files.get(m[1]).set(m[2].toLowerCase(), m[3].replace(/\\(.)/g, '$1'));
  }
  return files;
}

const NAME_FILES = {
  weapon: ['weapon_name'],
  armor: ['wearables_name'],
  clothing: ['wearables_name'],
};
// other tables that hold object names; anything else (conversations, commands…) would give false matches
const OBJECT_NAMES = /^(item_n|static_item_n|loot_\w*n|collectible_loot_items_n|weapon_name|wearables_name|craft_\w+_ingredients_n|component_n|medicine_name|food_name|frn_n|got_n|container_name|space\/space_item|theme_park\/.*|quest_item_n|deed|pet_deed|firework_n|obj_n|skill_buff_n)$/;

const pretty = (id) => String(id)
  .replace(/^(som|ep3)_/, '')
  .replace(/_/g, ' ')
  .replace(/([a-z])([A-Z])/g, '$1 $2')
  .trim()
  .replace(/(^|\s)([a-z])/g, (_, s, c) => s + c.toUpperCase());

const cleanName = (s) => String(s).replace(/\\#(?:[0-9a-fA-F]{6}|\.|\w+\s?)/g, '').replace(/\s+/g, ' ').trim();
const sentence = (s) => s.charAt(0).toUpperCase() + s.slice(1);

function makeNames(strings) {
  const at = (ref) => {
    const m = /^@([^:]+):(.+)$/.exec(ref || '');
    if (!m || !strings) return null;
    const f = strings.get(m[1]);
    return (f && f.get(m[2].toLowerCase())) || null;
  };
  const objectFiles = strings ? [...strings.keys()].filter((f) => OBJECT_NAMES.test(f)) : [];
  const object = (iff, cat) => {
    if (!strings) return null;
    const key = path.posix.basename(iff, '.iff').toLowerCase();
    for (const f of [...(NAME_FILES[cat] || []), ...objectFiles]) {
      const v = strings.get(f) && strings.get(f).get(key);
      if (v) return cleanName(v);
    }
    return null;
  };
  const command = (id) => {
    const v = strings && strings.get('cmd_n') && strings.get('cmd_n').get(id.toLowerCase());
    // several creature specials are all just "Creature" there
    return v && !/^creature$/i.test(v) ? v : null;
  };
  return { at, object, command };
}

const ATTACK_WORDS = ['creature', 'area', 'attack', 'knockdown', 'posture', 'down', 'combo', 'bleeding', 'disease', 'poison', 'blind', 'stun', 'dizzy', 'intimidation', 'intimidate', 'medium', 'strong', 'mild', 'force', 'strike', 'spray', 'health', 'action', 'mind', 'head', 'body', 'leg', 'shot', 'hit'];
function attackName(id, names) {
  const n = names.command(id);
  if (n) return n;
  let rest = id.toLowerCase();
  const out = [];
  while (rest) {
    const w = ATTACK_WORDS.filter((x) => rest.startsWith(x)).sort((a, b) => b.length - a.length)[0];
    if (!w) { out.push(rest); break; }
    out.push(w);
    rest = rest.slice(w.length);
  }
  return out.filter((w) => w !== 'creature').map(sentence).join(' ') || pretty(id);
}

// ---------- what kind of item ----------

const CRYSTAL = /lightsaber_module|\/lightsaber\/.*(crystal|pearl)/;
/** [category, subtype] from the object path (and, for weapons, the weapon class) */
function categorize(iff, tpl) {
  const p = iff;
  if (p.startsWith('object/weapon/')) return ['weapon', null];
  if (/^object\/tangible\/wearables\/armor\//.test(p) || /\/wearables\/[^/]+\/armor_/.test(p)) return ['armor', pretty((/armor\/([^/]+)\//.exec(p) || [])[1] || 'armor')];
  if (/^object\/tangible\/gem\/(armor|clothing)/.test(p)) return ['attachment', p.includes('armor') ? 'Armor attachment' : 'Clothing attachment'];
  if (CRYSTAL.test(p)) return ['crystal', p.includes('pearl') ? 'Krayt pearl' : 'Crystal'];
  if (p.startsWith('object/tangible/wearables/')) return ['clothing', pretty(p.split('/')[3])];
  if (/loot_schematic|schematic/.test(p)) return ['schematic', null];
  if (p.startsWith('object/tangible/ship/')) return ['ship', pretty(p.split('/')[4] || 'Ship part')];
  if (p.startsWith('object/tangible/component/')) return ['component', pretty(p.split('/')[3])];
  if (p.startsWith('object/resource_container/')) return ['resource', null];
  if (/\/(medicine|skill_buff|food)\//.test(p)) return ['consumable', pretty(p.split('/')[2])];
  if (/\/deed\//.test(p)) return ['deed', null];
  if (/\/(painting|furniture|tcg|camp)\//.test(p)) return ['decoration', pretty(p.split('/')[2])];
  if (/\/(quest|quest_item|mission|theme_park|encoded_disk|holocron)\b/.test(p) || /story_loot|special_loot/.test(p)) return ['quest', null];
  if (/collectible|simple_kit|loot_kit/.test(p)) return ['collectible', null];
  if (tpl && tpl.junkDealerTypeNeeded && sym(tpl.junkDealerTypeNeeded) !== 'JUNKNOTSELLABLE') return ['junk', null];
  return ['misc', null];
}

const WEAPON_CLASS = { pistol: 'Pistol', carbine: 'Carbine', rifle: 'Rifle', heavy: 'Heavy weapon', thrown: 'Thrown', mine: 'Mine', trap: 'Trap', onehand: 'One-handed melee', twohand: 'Two-handed melee', polearm: 'Polearm', unarmed: 'Unarmed', ranged: 'Ranged', creature: 'Natural attack' };
function weaponClass(iff, tpl) {
  const xp = (tpl && typeof tpl.xpType === 'string' && tpl.xpType) || '';
  if (iff.includes('/weapon/creature/')) return 'creature';
  if (iff.includes('/ranged/')) {
    const m = /\/ranged\/(pistol|carbine|rifle|heavy|grenade)\//.exec(iff);
    return m ? (m[1] === 'grenade' ? 'thrown' : m[1]) : 'ranged';
  }
  if (iff.includes('/mine/')) return 'mine';
  if (iff.includes('/trap/')) return 'trap';
  if (/twohand/.test(xp) || iff.includes('/2h_sword/')) return 'twohand';
  if (/polearm/.test(xp) || iff.includes('/polearm/')) return 'polearm';
  if (/unarmed/.test(xp) || iff.includes('/unarmed/')) return 'unarmed';
  return 'onehand';
}

const RANGED = new Set(['pistol', 'carbine', 'rifle', 'heavy', 'thrown', 'ranged']);
/** Can a weapon do this command? (CombatQueueCommand weaponType & the weapon's bitmask) */
function commandFits(type, w) {
  if (!type) return true;
  const melee = !RANGED.has(w.c);
  switch (type) {
    case 'ANYWEAPON': return true;
    case 'MELEEWEAPON': return melee;
    case 'RANGEDWEAPON': return !melee;
    case 'PISTOLWEAPON': return w.c === 'pistol';
    case 'CARBINEWEAPON': return w.c === 'carbine';
    case 'RIFLEWEAPON': return w.c === 'rifle';
    case 'HEAVYWEAPON': case 'SPECIALHEAVYWEAPON': return w.c === 'heavy';
    case 'THROWNWEAPON': case 'GRENADEWEAPON': return w.c === 'thrown';
    case 'UNARMEDWEAPON': return w.c === 'unarmed';
    case 'JEDIWEAPON': return w.j;
    case 'ONEHANDMELEEWEAPON': return w.c === 'onehand' && !w.j;
    case 'TWOHANDMELEEWEAPON': return w.c === 'twohand' && !w.j;
    case 'POLEARMWEAPON': return w.c === 'polearm' && !w.j;
    case 'ONEHANDJEDIWEAPON': return w.c === 'onehand' && w.j;
    case 'TWOHANDJEDIWEAPON': return w.c === 'twohand' && w.j;
    case 'POLEARMJEDIWEAPON': return w.c === 'polearm' && w.j;
    default: return true;
  }
}

// ---------- the import ----------

const walk = (dir) => (isDir(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : d.name.endsWith('.lua') ? [path.join(dir, d.name)] : [])) : []);
const read = (f) => fs.readFileSync(f, 'utf8');
const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v) => (typeof v === 'string' ? v.trim() : '');
const listOf = (v) => (isTable(v) ? v.a : []);
const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;

/** "kashyyyk_main" → "kashyyyk"; null when it isn't a planet */
const planetOf = (zone) => PLANETS.find((p) => zone === p || String(zone).startsWith(p + '_') || new RegExp('(^|_)' + p + '(_|$)').test(String(zone))) || null;

function importGround({ root, custom = null, strings = null, objectName = null, publicList = null, log = () => {} }) {
  const names = makeNames(strings);
  const stats = { files: 0, unreadable: 0, missingFiles: [], missingItems: new Set(), missingObjects: new Set(), madeUp: new Set() };

  // ----- follow includeFile() from serverobjects.lua -----
  const locate = (base, rel) => {
    const m = /^(?:\.\.\/)+custom_scripts\/(.+)$/.exec(rel);
    if (m) return custom ? path.join(custom, ...m[1].split('/')) : null;
    return path.join(root, base, ...rel.split('/'));
  };
  const env = {};
  function load(base, rel, onCall) {
    const file = locate(base, rel);
    if (!file) return;
    if (!isFile(file)) { stats.missingFiles.push(rel); return; }
    stats.files++;
    stats.unreadable += runLua(read(file), env, (name, args) => {
      if (name === 'includeFile') load(base, String(args[0]), onCall);
      else onCall(name, args, file);
    });
  }

  // ----- loot items and groups -----
  const itemTpl = new Map();
  const groupTpl = new Map();
  load('loot', 'serverobjects.lua', (name, a, file) => {
    if (name === 'addLootItemTemplate' && isTable(a[1])) itemTpl.set(a[0], { t: a[1].k, file });
    else if (name === 'addLootGroupTemplate' && isTable(a[1])) groupTpl.set(a[0], a[1].k);
  });
  log(`${itemTpl.size} loot items, ${groupTpl.size} loot groups`);

  // ----- mobiles, weapon lists, lairs, spawn groups -----
  const mobTpl = new Map();
  const weaponLists = new Map();
  const lairs = new Map();
  const spawnGroups = new Map();
  const onMobile = (name, a, file) => {
    if (name === 'CreatureTemplates:addCreatureTemplate' && isTable(a[0])) mobTpl.set(a[1], { t: a[0].k, file });
    else if (name === 'addWeapon') weaponLists.set(a[0], listOf(a[1]).filter((x) => typeof x === 'string'));
    else if (name === 'addLairTemplate' && isTable(a[1])) lairs.set(a[0], a[1].k);
    else if ((name === 'addSpawnGroup' || name === 'addDestroyMissionGroup') && isTable(a[1])) spawnGroups.set(a[0], { t: a[1].k, planet: planetOf(a[0]) || planetOf((/[\\/]spawn[\\/]([a-z0-9_]+)[\\/]/.exec(file) || [])[1]) });
  };
  if (isFile(path.join(root, 'mobile', 'creatures.lua'))) load('mobile', 'creatures.lua', onMobile);
  if (!mobTpl.size) load('mobile', 'serverobjects.lua', onMobile);
  log(`${mobTpl.size} mobiles, ${weaponLists.size} weapon lists, ${lairs.size} lairs, ${spawnGroups.size} spawn groups`);

  // ----- object templates, read when needed -----
  // server object → client object: `x = object_a_b_shared_c:new {…}`, where objects.lua names the .iff
  const clientIff = new Map();
  if (objectName) {
    for (const base of [root, custom]) {
      for (const f of base ? walk(path.join(base, 'object')).filter((x) => path.basename(x) === 'objects.lua') : []) {
        for (const m of read(f).matchAll(/^\s*(object_\w+)\s*=\s*\w+:new\s*\{[^{}]*?clientTemplateFileName\s*=\s*"([^"]+)"/gm)) clientIff.set(m[1], m[2].toLowerCase());
      }
    }
  }
  const sharedOf = new Map();
  /** The name the client shows for an object, from its own template and string tables */
  function clientName(iff) {
    if (!objectName || !iff) return null;
    objectTpl(iff);
    const guess = iff.toLowerCase().replace(/([^/]+)$/, 'shared_$1');
    for (const c of [clientIff.get(sharedOf.get(iff)), guess]) {
      const v = c && names.at(objectName(c));
      if (v && cleanName(v)) return cleanName(v);
    }
    return null;
  }

  const objects = new Map();
  function objectTpl(iff) {
    if (objects.has(iff)) return objects.get(iff);
    const rel = iff.replace(/\.iff$/, '.lua').split('/');
    let tpl = null;
    for (const base of [custom, root]) {
      if (!base) continue;
      const f = path.join(base, ...rel);
      if (!isFile(f)) continue;
      const e = {};
      const text = read(f);
      const shared = /=\s*(object_\w+)\s*:new/.exec(stripComments(text));
      if (shared) sharedOf.set(iff, shared[1]);
      runLua(text, e, (name, a) => { if (name === 'ObjectTemplates:addTemplate' && isTable(a[0])) tpl = a[0].k; });
      if (tpl) break;
    }
    if (!tpl) stats.missingObjects.add(iff);
    objects.set(iff, tpl);
    return tpl;
  }

  // ----- attack commands -----
  const commandType = new Map();
  for (const dir of [path.join(root, 'commands'), custom && path.join(custom, 'commands')]) {
    if (!dir) continue;
    for (const f of walk(dir)) {
      const t = stripComments(read(f));
      const n = /\bname\s*=\s*"([^"]+)"/.exec(t);
      const w = /\bweaponType\s*=\s*([A-Z]+)/.exec(t);
      if (n) commandType.set(n[1].toLowerCase(), w ? w[1] : null);
    }
  }

  // ----- items -----
  const items = [];
  const itemIndex = new Map();
  const pubItems = publicList && new Set(publicList.items);
  const flags = (v) => syms(v).map((s) => s.toLowerCase());

  function describeObject(out, iff) {
    const o = objectTpl(iff);
    if (out.c === 'weapon') {
      const c = weaponClass(iff, o);
      out.t = WEAPON_CLASS[c];
      out.dt = (sym(o && o.damageType) || 'KINETIC').toLowerCase();
      out.ap = AP[sym(o && o.armorPiercing)] || 0;
      if (/lightsaber/.test(iff) || out.dt === 'lightsaber') out.jedi = 1;
      if (o && num(o.forceCost)) out.force = num(o.forceCost);
      if (o && num(o.damageRadius)) out.area = num(o.damageRadius);
      const cert = o && listOf(o.certificationsRequired).filter((x) => typeof x === 'string' && x);
      if (cert && cert.length) out.cert = cert.map((x) => pretty(x.replace(/^cert_/, ''))).join(', ');
    } else if (out.c === 'armor' && o) {
      out.rating = AP[sym(o.rating)] || 0;
      const v = flags(o.vulnerability);
      if (v.length) out.vuln = v.filter((x) => RESISTS.includes(x));
    }
    return o;
  }

  /** its own loot name, else the object's in-game name, else one made from the script id */
  function itemName(id, named, iff, c) {
    const v = named || clientName(iff) || names.object(iff, c);
    if (v) return cleanName(v);
    stats.madeUp.add(id);
    return pretty(id);
  }

  function addItem(id) {
    if (itemIndex.has(id)) return itemIndex.get(id);
    const e = itemTpl.get(id);
    if (!e) { stats.missingItems.add(id); return -1; }
    const t = e.t;
    const iff = str(t.directObjectTemplate);
    let [c, sub] = categorize(iff, t);
    if (/[\\/]junk[\\/]/.test(e.file)) c = 'junk';
    const custom = str(t.customObjectName);
    const named = custom ? (custom[0] === '@' ? names.at(custom) : custom) : null;
    const out = { id, n: c === 'attachment' ? sub : sentence(itemName(id, named, iff, c)), c };
    if (sub) out.t = sub;
    describeObject(out, iff);
    const lvl = [num(t.minimumLevel), num(t.maximumLevel)];
    if (lvl[0] !== 0 || lvl[1] !== -1) out.lv = lvl;
    // stats: [name, listed min, listed max, precision]
    const s = listOf(t.craftingValues).filter(isTable).map((r) => [String(r.a[0]).toLowerCase(), num(r.a[1]), num(r.a[2]), num(r.a[3]) % 10]);
    if (c === 'ship') {
      const tier = s.find((x) => x[0] === 'reverseengineeringlevel');
      if (tier) out.re = tier[1];
    } else if (s.length) out.s = s;
    const mods = listOf(t.skillMods).filter(isTable).map((m) => [pretty(m.a[0]), num(m.a[1])]);
    if (mods.length) out.m = mods;
    if (num(t.staticDotChance, -1) >= 0 && isTable(t.staticDotValues) && c === 'weapon') {
      const v = {};
      for (const r of listOf(t.staticDotValues)) if (isTable(r)) v[r.a[0]] = [num(r.a[1]), num(r.a[2])];
      out.dot = { type: num(t.staticDotType), chance: num(t.staticDotChance), ...v };
    }
    if (c === 'weapon' && num(t.randomDotChance, -1) >= 0) out.rdot = num(t.randomDotChance);
    if (pubItems && !pubItems.has(id)) out.nfs = 1;
    items.push(out);
    itemIndex.set(id, items.length - 1);
    return items.length - 1;
  }

  /** An object handed over directly by a script, without a loot template: its stock stats. */
  function addObjectItem(iff) {
    const id = 'obj:' + iff;
    if (itemIndex.has(id)) return itemIndex.get(id);
    const [c, sub] = categorize(iff, null);
    const out = { id, n: sentence(clientName(iff) || names.object(iff, c) || pretty(path.posix.basename(iff, '.iff'))), c, fixed: 1 };
    if (sub) out.t = sub;
    const o = describeObject(out, iff);
    if (o && c === 'weapon') {
      const s = [['mindamage', 'minDamage'], ['maxdamage', 'maxDamage'], ['attackspeed', 'attackSpeed', 1], ['woundchance', 'woundsRatio'], ['zerorange', 'pointBlankRange'], ['zerorangemod', 'pointBlankAccuracy'], ['midrange', 'idealRange'], ['midrangemod', 'idealAccuracy'], ['maxrange', 'maxRange'], ['maxrangemod', 'maxRangeAccuracy'], ['attackhealthcost', 'healthAttackCost'], ['attackactioncost', 'actionAttackCost'], ['attackmindcost', 'mindAttackCost']];
      out.s = s.filter(([, k]) => typeof o[k] === 'number').map(([k, from, p]) => [k, o[from], o[from], p || 0]);
    }
    if (pubItems && !pubItems.has(id)) out.nfs = 1;
    items.push(out);
    itemIndex.set(id, items.length - 1);
    return items.length - 1;
  }

  // ----- groups: { i: [item, p, …], g: [group, p, …] } -----
  const groups = [];
  const groupIndex = new Map();
  function addGroup(name) {
    if (groupIndex.has(name)) return groupIndex.get(name);
    const g = { i: [], g: [] };
    groups.push(g);
    const at = groups.length - 1;
    groupIndex.set(name, at);
    const t = groupTpl.get(name);
    if (!t) { // an item used directly as a loot group
      const i = addItem(name);
      if (i >= 0) g.i.push(i, 1);
      return at;
    }
    let left = 1; // a group stops at 10,000,000, whatever its weights add up to
    for (const e of listOf(t.lootItems)) {
      if (!isTable(e)) continue;
      const p = Math.min(left, num(e.k.weight) / ROLL);
      if (p <= 0) continue;
      left -= p;
      // the server looks the name up as a group first, whichever key was used
      const ref = str(e.k.itemTemplate) || str(e.k.groupTemplate);
      if (!ref) continue;
      if (groupTpl.has(ref)) g.g.push(addGroup(ref), round(p, 7));
      else {
        const i = addItem(ref);
        if (i >= 0) g.i.push(i, round(p, 7));
      }
    }
    return at;
  }

  /** lootGroups = { { groups = {…}, lootChance = n }, … } → [[chance, [group, p, …]], …] */
  function collection(v, level) {
    const out = [];
    for (const e of listOf(v)) {
      if (!isTable(e)) continue;
      let chance = num(e.k.lootChance);
      if (chance === 0) chance = level > 120 ? 2000000 + 120 * 20000 + (level - 120) * 30000 : 2000000 + level * 20000;
      if (chance < 0) continue;
      const g = [];
      let left = 1;
      for (const x of listOf(e.k.groups)) {
        if (!isTable(x)) continue;
        const p = Math.min(left, num(x.k.chance) / ROLL);
        if (p <= 0 || !str(x.k.group)) continue;
        left -= p;
        g.push(addGroup(str(x.k.group)), round(p, 7));
      }
      if (g.length) out.push([Math.min(1, chance / ROLL), g]);
    }
    return out;
  }

  // ----- weapons mobs carry -----
  const weapons = [];
  const weaponIndex = new Map();
  function addWeaponRef(iff) {
    if (weaponIndex.has(iff)) return weaponIndex.get(iff);
    const o = objectTpl(iff);
    if (!o) { weaponIndex.set(iff, -1); return -1; }
    const c = weaponClass(iff, o);
    const dt = (sym(o.damageType) || 'KINETIC').toLowerCase();
    const w = { n: clientName(iff) || names.object(iff, 'weapon') || (/default/.test(iff) ? 'Natural attack' : pretty(path.posix.basename(iff, '.iff').replace(/_ranged$/, ' (thrown)'))), c, dt, ap: AP[sym(o.armorPiercing)] || 0 };
    if (/unarmed_default/.test(iff)) w.n = 'Unarmed';
    if (/lightsaber/.test(iff) || dt === 'lightsaber') w.j = 1;
    weapons.push(w);
    weaponIndex.set(iff, weapons.length - 1);
    return weapons.length - 1;
  }
  const listIndex = new Map();
  const lists = [];
  const FORCE_RANGED = new Set(['dark_jedi_weapons_ranged', 'light_jedi_weapons_ranged', 'force_sword_ranged', 'force_polearm_ranged']);
  /** index into lists: the weapons (one entry per equal chance) */
  function weaponList(name, dflt, primary) {
    if (!name || name === 'none') return -1;
    const forced = FORCE_RANGED.has(name) && primary;
    const unarmed = name === 'unarmed' || (weaponLists.get(name) || []).includes('unarmed');
    const key = forced ? name + '<' + primary : unarmed ? name + ':' + dflt : name;
    if (listIndex.has(key)) return listIndex.get(key);
    let iffs;
    if (name === 'unarmed') iffs = [dflt];
    else if (name.includes('.iff')) iffs = [name];
    else if (forced) iffs = (weaponLists.get(primary) || [primary]).map((x) => x.replace('.iff', '_ranged.iff'));
    else iffs = weaponLists.get(name) || [];
    const out = iffs.map((x) => addWeaponRef(x === 'unarmed' ? dflt : x)).filter((i) => i >= 0);
    if (out.length) lists.push(out);
    listIndex.set(key, out.length ? lists.length - 1 : -1);
    return listIndex.get(key);
  }

  const attacks = [];
  const attackIndex = new Map();
  function addAttack(id) {
    const k = id.toLowerCase();
    if (!attackIndex.has(k)) {
      attacks.push(attackName(k, names));
      attackIndex.set(k, attacks.length - 1);
    }
    return attackIndex.get(k);
  }
  /** the listed attacks at least one of the weapons can do */
  function attackList(v, li) {
    if (li < 0) return [];
    const ws = lists[li].map((i) => weapons[i]);
    const out = new Set();
    for (const a of listOf(v)) {
      const id = isTable(a) && str(a.a[0]);
      if (id && ws.some((w) => commandFits(commandType.get(id.toLowerCase()), w))) out.add(addAttack(id));
    }
    return [...out];
  }

  // ----- where mobs spawn -----
  const spawns = new Map(); // mobile → Set(planet)
  const addSpawn = (mob, planet) => {
    if (!planet || !mobTpl.has(mob)) return;
    if (!spawns.has(mob)) spawns.set(mob, new Set());
    spawns.get(mob).add(planet);
  };
  for (const { t, planet } of spawnGroups.values()) {
    if (!planet) continue;
    for (const l of listOf(t.lairSpawns)) {
      const lair = isTable(l) && lairs.get(str(l.k.lairTemplateName));
      if (!lair) continue;
      for (const m of [...listOf(lair.mobiles), ...listOf(lair.bossMobiles)]) if (isTable(m)) addSpawn(m.a[0], planet);
    }
  }

  // ----- screenplays: static spawns, containers, rewards -----
  const extra = []; // containers and rewards
  const extraById = new Map();
  const PLAYER_LEVEL = 25; // PlayerManager::calculatePlayerLevel never goes above this
  /** level null = rolled at the player's own level */
  function addExtra(kind, id, name, planets, lvl, loot, direct) {
    const level = lvl == null ? PLAYER_LEVEL : lvl;
    const key = kind + ':' + id;
    let s = extraById.get(key);
    if (!s) {
      s = { id: key, k: kind, n: name, l: level, p: new Set(), loot: [], d: new Set() };
      extraById.set(key, s);
      extra.push(s);
    }
    if (lvl == null) s.pl = 1;
    if (level > s.l) s.l = level;
    for (const p of planets) s.p.add(p);
    for (const x of loot || []) if (!s.loot.some((y) => JSON.stringify(y) === JSON.stringify(x))) s.loot.push(x);
    for (const i of direct || []) if (i >= 0) s.d.add(i);
  }

  const known = (g) => groupTpl.has(g) || itemTpl.has(g);
  const QUIET = /[\\/](tests?|tools|sui|trainers|record_keepers|junk_dealer|gcw|utils|quest_tasks)[\\/]/i;
  const zonesIn = (text) => {
    const z = new Set();
    for (const m of text.matchAll(/"([a-z0-9_]+)"/g)) if (PLANETS.includes(m[1]) || /^(kashyyyk|mustafar)_[a-z0-9_]+$/.test(m[1])) z.add(planetOf(m[1]));
    return z;
  };
  const planetLists = new Map(); // screenplays with their own planets = { … } list
  for (const base of [path.join(root, 'screenplays'), custom && path.join(custom, 'screenplays')]) {
    if (!base) continue;
    // a folder whose files (nearly) always mention the same planet, like a dungeon, puts its other files there too
    const folderZones = new Map();
    const files = walk(base).map((file) => ({ file, text: stripComments(read(file)) }));
    for (const f of files) {
      f.zones = zonesIn(f.text);
      const dir = path.dirname(f.file);
      if (!folderZones.has(dir)) folderZones.set(dir, new Map());
      const count = folderZones.get(dir);
      for (const m of f.text.matchAll(/"([a-z0-9_]+)"/g)) if (PLANETS.includes(m[1]) || /^(kashyyyk|mustafar)_/.test(m[1])) count.set(planetOf(m[1]), (count.get(planetOf(m[1])) || 0) + 1);
    }
    for (const { text } of files) {
      const m = /^(\w+)\s*=\s*\w+:new\s*\{[^{}]*?\bplanets\s*=\s*\{([^}]*)\}/m.exec(text);
      if (m) planetLists.set(m[1], [...m[2].matchAll(/"([a-z0-9_]+)"/g)].map((x) => planetOf(x[1])));
    }
    // …and one that borrows another's list spawns its mobs on any of those (world bosses do)
    for (const f of files) {
      const m = /\b(\w+)\.planets\b/.exec(f.text);
      if (!m || !planetLists.has(m[1])) continue;
      for (const g of files) if (path.dirname(g.file) === path.dirname(f.file)) for (const q of g.text.matchAll(/"([A-Za-z0-9_]+)"/g)) for (const p of planetLists.get(m[1])) addSpawn(q[1], p);
    }
    for (const { file, text, zones } of files) {
      const rel = path.relative(base, file).split(path.sep).join('/');
      if (!zones.size && planetOf(rel.replace(/[/.]/g, '_'))) zones.add(planetOf(rel.replace(/[/.]/g, '_')));
      const folder = folderZones.get(path.dirname(file));
      const parent = folder.size ? folder : folderZones.get(path.dirname(path.dirname(file))) || folder;
      const total = [...parent.values()].reduce((a, b) => a + b, 0);
      const main = [...parent].filter(([, n]) => n >= total * 0.9).map(([z]) => z)[0];
      if (!zones.size && main) zones.add(main);
      // spawn tables: { "mobile", …, "planet" }
      for (const m of text.matchAll(/\{\s*"([A-Za-z0-9_]+)"[^{}"]*"([a-z0-9_]+)"\s*\}/g)) addSpawn(m[1], planetOf(m[2]));

      for (const m of text.matchAll(/spawnMobile\(\s*"([a-z0-9_]+)"\s*,\s*"([A-Za-z0-9_]+)"/g)) addSpawn(m[2], planetOf(m[1]));
      if (zones.size === 1) {
        const [only] = zones;
        for (const m of text.matchAll(/"([A-Za-z0-9_]+)"/g)) addSpawn(m[1], only);
      } else if (main) {
        for (const m of text.matchAll(/"([A-Za-z0-9_]+)"/g)) if (!spawns.has(m[1])) addSpawn(m[1], main);
      }
      if (QUIET.test('/' + rel)) continue;

      const place = pretty(path.posix.basename(rel, '.lua').replace(/_?(conv(o|ersation)?_?handler|convo?|screenplay|ScreenPlay|ConvoHandler|MenuComponent)$/i, ''));

      // loot containers that refill: ScreenPlay:new { lootContainers, lootLevel, lootGroups }
      const cont = /\blootContainers\s*=\s*\{([^}]*)\}/.exec(text);
      const lg = /\blootGroups\s*=\s*\{/.exec(text);
      if (cont && /\d/.test(cont[1]) && lg) {
        let t = null;
        try { t = readTableAt(text, lg.index + lg[0].length - 1); } catch { /* not a plain table */ }
        const level = Number((/\blootLevel\s*=\s*(\d+)/.exec(text) || [])[1] || 0);
        if (t) addExtra('container', rel, place + ' containers', zones, level, collection(t, level));
      }

      // createLoot(where, "group", level, …)
      for (const m of text.matchAll(/createLoot(?:Set)?\(\s*(\w+)\s*,\s*(?:(\w+)\s*\.\.\s*)?"([A-Za-z0-9_]+)"\s*,\s*([^,)]+)/g)) {
        const found = m[2] ? [...groupTpl.keys()].filter((g) => g.endsWith(m[3])) : known(m[3]) ? [m[3]] : [];
        const level = /level/i.test(m[4]) ? null : Math.max(0, parseInt(m[4], 10) || 0);
        const isBox = /crate|chest|container|sceneobject|drum|box/i.test(m[1]);
        for (const g of found) {
          const prefix = m[2] ? pretty(g.slice(0, -m[3].length)) + ' ' : '';
          if (isBox) addExtra('container', rel + ':' + g, `${place}: ${prefix || pretty(g)}${prefix ? 'crate' : ''}`.trim(), zones, level, [[1, [addGroup(g), 1]]]);
          else addExtra('quest', rel, place, zones, level, [[1, [addGroup(g), 1]]]);
        }
      }
      // handed over as a named piece of loot
      for (const m of text.matchAll(/giveLootItem\(\s*\w+\s*,\s*"([A-Za-z0-9_]+)"/g)) if (known(m[1])) addExtra('quest', rel, place, zones, null, [[1, [addGroup(m[1]), 1]]]);
      // loot named elsewhere in a script that hands loot out: loot = "item", casePistol = "item", giveReward(p, "item")
      if (/\bcreateLoot\(/.test(text)) {
        const own = /\blootLevel\s*=\s*(\d+)/.exec(text);
        for (const m of text.matchAll(/(?:(\w+)\s*=|,)\s*"([A-Za-z0-9_]+)"/g)) {
          if (!itemTpl.has(m[2]) || groupTpl.has(m[2]) || /^(itemTemplate|template|quest|signal)$/.test(m[1] || '')) continue;
          if (text.slice(0, m.index + m[0].length).match(/createLoot\(\s*\w+\s*,\s*"[A-Za-z0-9_]+"$/)) continue; // read above
          const beside = m[1] && new RegExp('\\b' + m[1] + 'Level\\s*=\\s*(\\d+)').exec(text);
          addExtra('quest', rel, place, zones, beside ? Number(beside[1]) : own ? Number(own[1]) : null, [[1, [addGroup(m[2]), 1]]]);
        }
      }
      // the Mustafar cube: three pieces → one item
      const pieces = [...text.matchAll(/\["((?:object\/[^"|]+\.iff\|){2}object\/[^"|]+\.iff)"\]\s*=\s*\{\s*(loot|template)\s*=\s*"([^"]+)"/g)];
      if (pieces.length) {
        const made = [];
        for (const m of pieces) {
          const i = m[2] === 'loot' ? addItem(m[3]) : itemTpl.has(path.posix.basename(m[3], '.iff')) ? addItem(path.posix.basename(m[3], '.iff')) : addObjectItem(m[3]);
          if (i < 0) continue;
          made.push(i);
          const from = m[1].split('|').map((iff) => path.posix.basename(iff, '.iff')).map((id) => (itemTpl.has(id) ? items[addItem(id)].n : pretty(id)));
          (items[i].rec = items[i].rec || []).push(from.join(' + '));
        }
        addExtra('cube', rel, 'Mustafar cube', zones, null, [], made);
      }

      // mission rewards: `someone_missions = { … rewards = { { rewardType = "loot", lootGroup = … } } }`
      const owners = [...text.matchAll(/^[ \t]*(?:local\s+)?([A-Za-z_]\w*)\s*=\s*\{?\s*$/gm)].filter((o) => /mission|quest/i.test(o[1]));
      const ownerAt = (i) => { let n = null; for (const o of owners) if (o.index < i) n = o[1]; return n; };
      for (const m of text.matchAll(/rewardType\s*=\s*"(loot|loot_set|item)"[^}]*?\b(?:lootGroup|itemTemplate)\s*=\s*"([^"]+)"/g)) {
        const o = ownerAt(m.index);
        const who = o ? pretty(o.replace(/_?missions?$/i, '')) : place;
        const label = who === place ? who : `${who} (${place.replace(/^Theme Park\s*/i, '') || place})`;
        if (m[1] === 'item') addExtra('quest', rel + ':' + (o || ''), label, zones, 0, [], [addObjectItem(m[2])]);
        else if (known(m[2])) addExtra('quest', rel + ':' + (o || ''), label, zones, 0, [[1, [addGroup(m[2]), 1]]]);
      }
      // quest tables: ["quest"] = { [n] = { loot = "item", level = 48 } }
      for (const m of text.matchAll(/\["([A-Za-z0-9_]+)"\]\s*=\s*\{((?:\s*\[\d+\]\s*=\s*\{[^{}]*\}\s*,?)+)\s*\}/g)) {
        for (const r of m[2].matchAll(/\bloot\s*=\s*"([^"]+)"(?:\s*,\s*level\s*=\s*(\d+))?/g)) {
          if (known(r[1])) addExtra('quest', m[1], pretty(m[1].replace(/_reward$/, '')), zones, Number(r[2] || 0), [[1, [addGroup(r[1]), 1]]]);
        }
      }
      // objects given directly
      for (const m of text.matchAll(/giveItem\(\s*\w+\s*,\s*"(object\/[^"]+\.iff)"/g)) addExtra('quest', rel, place, zones, 0, [], [addObjectItem(m[1])]);
    }
  }

  // ----- mobs that drop something -----
  const sources = [];
  const pubMobs = publicList && new Set(publicList.sources);
  let notAttackable = 0;
  for (const [id, { t, file }] of mobTpl) {
    const level = num(t.level);
    if (!listOf(t.lootGroups).length) continue;
    if (!syms(t.pvpBitmask).includes('ATTACKABLE')) { notAttackable++; continue; }
    const loot = collection(t.lootGroups, level);
    if (!loot.length) continue;
    const mob = sym(t.mobType) || 'MOB_NPC';
    const npc = mob === 'MOB_NPC';
    const type = npc ? 'humanoid' : /HERBIVORE|CARNIVORE/.test(mob) ? 'creature' : 'mechanical';
    const dflt = str(t.defaultWeapon) || (npc ? 'object/weapon/melee/unarmed/unarmed_default.iff' : 'object/weapon/creature/creature_default_weapon.iff');
    const primary = str(t.primaryWeapon) || 'unarmed';
    let w1 = weaponList(primary, dflt);
    if (w1 < 0) w1 = weaponList('unarmed', dflt); // the server falls back to the default weapon
    const w2 = weaponList(str(t.secondaryWeapon), dflt, primary);
    const w3 = weaponList(str(t.thrownWeapon), dflt);
    const res = listOf(t.resists).map((v) => num(v));
    let rawName = str(t.customName) || names.at(str(t.objectName));
    if (!rawName) {
      rawName = pretty(id);
      stats.madeUp.add(id);
    }
    const hamMin = num(t.baseHAM);
    const s = {
      id,
      k: 'mob',
      n: sentence(cleanName(rawName)),
      l: level,
      ty: type,
      h: [hamMin, Math.max(hamMin, num(t.baseHAMmax, hamMin))],
      hit: round(num(t.chanceHit), 3),
      d: [num(t.damageMin), num(t.damageMax)],
      ar: num(t.armor),
      w: [w1, w2, w3],
      a: [attackList(t.primaryAttacks, w1), attackList(t.secondaryAttacks, w2)],
      loot,
    };
    if (res.length === 9) s.r = res;
    const sm = num(t.specialDamageMult);
    if (sm > 0.001 && sm !== 1) s.sm = sm;
    const flagsOut = flags(t.creatureBitmask).filter((f) => ['killer', 'pack', 'stalker', 'healer', 'herd', 'baby'].includes(f));
    if (syms(t.pvpBitmask).includes('AGGRESSIVE')) flagsOut.unshift('aggressive');
    if (flagsOut.length) s.f = flagsOut;
    const group = str(t.faction) || str(t.socialGroup);
    if (group) s.fa = pretty(group);
    let planets = [...(spawns.get(id) || [])];
    if (!planets.length) {
      // no spawn found: the folder it's filed under is the best hint there is
      const m = /[\\/]mobile[\\/]([a-z0-9]+)[\\/]/.exec(file);
      if (m && PLANETS.includes(m[1])) { planets = [m[1]]; s.guess = 1; }
    }
    s.p = planets.sort().map((p) => PLANETS.indexOf(p));
    if (pubMobs && !pubMobs.has(id)) s.nfs = 1;
    sources.push(s);
  }
  for (const e of extra) {
    if (!e.loot.length && !e.d.size) continue;
    const s = { id: e.id, k: e.k, n: e.n, l: e.l, p: [...e.p].sort().map((p) => PLANETS.indexOf(p)), loot: e.loot };
    if (e.pl) s.pl = 1;
    if (e.d.size) s.dir = [...e.d];
    if (pubMobs && !pubMobs.has(e.id)) s.nfs = 1;
    sources.push(s);
  }

  // ----- loot items nothing found so far gives -----
  const reach = new Set();
  const seen = new Set();
  const visit = (g) => {
    if (seen.has(g)) return;
    seen.add(g);
    for (let i = 0; i < groups[g].i.length; i += 2) reach.add(groups[g].i[i]);
    for (let i = 0; i < groups[g].g.length; i += 2) visit(groups[g].g[i]);
  };
  for (const s of sources) {
    for (const [, g] of s.loot) for (let i = 0; i < g.length; i += 2) visit(g[i]);
    for (const i of s.dir || []) reach.add(i);
  }
  const unused = [...itemTpl.keys()].filter((id) => !itemIndex.has(id) || !reach.has(itemIndex.get(id)));

  // ----- same names told apart by their script id -----
  const byName = new Map();
  for (const it of items) byName.set(it.n, (byName.get(it.n) || 0) + 1);
  for (const it of items) if (byName.get(it.n) > 1) it.dup = 1;

  const srcName = new Map();
  for (const s of sources) srcName.set(s.n, (srcName.get(s.n) || 0) + 1);
  for (const s of sources) if (srcName.get(s.n) > 1) s.dup = 1;

  sources.sort((a, b) => b.l - a.l || a.n.localeCompare(b.n) || a.id.localeCompare(b.id));
  return {
    data: { planets: PLANETS, items, groups, weapons, lists, attacks, crystals: crystalStats(root), sources },
    report: { ...stats, missingItems: [...stats.missingItems], missingObjects: [...stats.missingObjects], madeUp: [...stats.madeUp], notAttackable, unused, noPlanet: sources.filter((s) => !s.p.length).length },
  };
}

/** jediCrystalStats from managers/loot_manager.lua: { crystal: { stat: [min, max] }, pearl: … } */
function crystalStats(root) {
  const f = path.join(root, 'managers', 'loot_manager.lua');
  if (!isFile(f)) return null;
  const env = {};
  runLua(read(f), env);
  const t = env.jediCrystalStats;
  if (!isTable(t)) return null;
  const pick = (v) => {
    const out = {};
    for (const [k, x] of Object.entries(isTable(v) ? v.k : {})) if (k.startsWith('min')) out[k.slice(3).toLowerCase()] = [num(x), num(v.k['max' + k.slice(3)])];
    return out;
  };
  return { crystal: pick(t.k.lightsaber_module_force_crystal), pearl: pick(t.k.lightsaber_module_krayt_dragon_pearl) };
}

/** The data for someone without NFS content: no trace of NFS-only items or sources. */
function withoutNfs(data) {
  const items = data.items.map((it) => (it.nfs ? 0 : it));
  const groups = data.groups.map((g) => {
    const i = [];
    for (let x = 0; x < g.i.length; x += 2) if (items[g.i[x]]) i.push(g.i[x], g.i[x + 1]);
    return { i, g: g.g };
  });
  return { ...data, items, groups, sources: data.sources.filter((s) => !s.nfs) };
}

module.exports = { importGround, withoutNfs, findScripts, findCustom, readZip, readStrings, categorize, weaponClass, commandFits, pretty, planetOf, PLANETS, RESISTS };
