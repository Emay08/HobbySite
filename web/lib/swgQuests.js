/**
 * Quest lines for the SWG Quests page, from the server source and the client's quest tables
 * (scripts/swg-import-quests.js). Two kinds of quest go in:
 *
 *  - Journal quests (Kashyyyk, Mustafar and the clone relics): the steps are in the quest tables
 *    (datatables/questtask), who gives them and what follows is in the conversations.
 *    lib/swgQuestLines.js says which quests make up a line.
 *  - Theme parks and NPC jobs on the other planets: screenplays built on ThemeParkLogic, whose
 *    missions are data.
 *
 * CLVL is the toughest opponent a quest can't be finished without: for "kill 20 of these" it's the
 * lowest level of that kind that is placed in the world, and steps show the whole range.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { runLua, isTable, sym, stripComments } = require('./swgLua');
const V = require('./swgConvo');
const LINES = require('./swgQuestLines');
const SCRIPTED = [...require('./swgQuestScripted'), ...require('./swgQuestInstances')];
const { spaceLines } = require('./swgSpace');
const { SIGNALS, SILENT, OBJECTS, PEOPLE, ITEMS, QUEST_TITLES } = require('./swgQuestText');

const walk = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.isDirectory() ? walk(path.join(dir, d.name)) : d.name.endsWith('.lua') ? [path.join(dir, d.name)] : [])) : []);
const read = (f) => fs.readFileSync(f, 'utf8');
const uniq = (l) => [...new Set(l)];
const numberOf = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const set = (v) => v !== undefined && v !== null && v !== '';
const arr = (v) => (isTable(v) ? v.a : []);
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (l, word = 'and') => (l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ` ${word} ` + l[l.length - 1]);
const SMALL = new Set(['of', 'the', 'and', 'a', 'to', 'in', 'on', 'for']);
const pretty = (id) => String(id).split('/').pop().replace(/\.iff$/, '').replace(/^(som|ep3|must|item_tow|weapon_tow|armor_tow|kash_quest)_/, '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/( s?0\d)+$/i, '').trim()
  .split(' ').map((w, i) => (i && SMALL.has(w) ? w : cap(w))).join(' ');

// ---------- the quest tables ----------

/** Files in a zip (stored or deflated) whose names match: [{ name, data }] */
function unzip(file, match) {
  const b = fs.readFileSync(file);
  let e = b.length - 22;
  while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('not a zip file: ' + file);
  let p = b.readUInt32LE(e + 16);
  const out = [];
  for (let n = b.readUInt16LE(e + 10); n > 0; n--) {
    const nameLen = b.readUInt16LE(p + 28);
    const at = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nameLen).replace(/\\/g, '/');
    if (match.test(name)) {
      const data = at + 30 + b.readUInt16LE(at + 26) + b.readUInt16LE(at + 28);
      const raw = b.subarray(data, data + b.readUInt32LE(p + 20));
      out.push({ name, data: b.readUInt16LE(p + 10) === 8 ? zlib.inflateRawSync(raw) : raw });
    }
    p += 46 + nameLen + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return out;
}

/** A datatable (.iff): one object per row */
function readTable(b) {
  if (b.toString('latin1', 8, 12) !== 'DTII') throw new Error('not a datatable');
  const chunk = {};
  for (let p = 24; p + 8 <= b.length;) {
    const size = b.readUInt32BE(p + 4);
    chunk[b.toString('latin1', p, p + 4)] = b.subarray(p + 8, p + 8 + size);
    p += 8 + size;
  }
  const strings = (c, p, n) => { const out = []; for (; n > 0; n--) { const e = c.indexOf(0, p); out.push(c.toString('latin1', p, e)); p = e + 1; } return out; };
  const n = chunk.COLS.readUInt32LE(0);
  const cols = strings(chunk.COLS, 4, n);
  const types = strings(chunk.TYPE, 0, n);
  const r = chunk.ROWS;
  const rows = [];
  let p = 4;
  for (let i = r.readUInt32LE(0); i > 0; i--) {
    const row = {};
    cols.forEach((c, k) => {
      const t = types[k][0];
      if (t === 's' || t === 'S' || t === 'p') { const e = r.indexOf(0, p); row[c] = r.toString('latin1', p, e); p = e + 1; }
      else { row[c] = t === 'f' ? r.readFloatLE(p) : r.readInt32LE(p); p += 4; }
    });
    rows.push(row);
  }
  return rows;
}

/** Map(quest id → its task rows), from quest_tables.zip or a folder of datatables */
/** Every quest's steps: from the game's archives ([{ name, data }]) and from a zip of extracted tables, which wins */
function readQuestTables({ files = [], zip } = {}) {
  const out = new Map();
  for (const f of [...files, ...(zip ? unzip(zip, /datatables\/questtask\/quest\/[^/]+\.iff$/) : [])]) out.set(path.posix.basename(f.name, '.iff'), readTable(f.data));
  return out;
}

// ---------- creatures, people and places ----------

const ZONES = {
  kashyyykmain: ['kashyyyk', 'Kachirho'], kashyyyk_main: ['kashyyyk', 'Kachirho'],
  kashyyykhunting: ['kashyyyk', 'Etyyy hunting grounds'], kashyyyk_hunting: ['kashyyyk', 'Etyyy hunting grounds'],
  kashyyykdeadforest: ['kashyyyk', 'Dead Forest'], kashyyyk_dead_forest: ['kashyyyk', 'Dead Forest'],
  kashyyykrryatttrail: ['kashyyyk', 'Rryatt Trail'], kashyyyk_rryatt_trail: ['kashyyyk', 'Rryatt Trail'],
  kashyyyknorthdungeons: ['kashyyyk', 'Kashyyyk instances'], kashyyyksouthdungeons: ['kashyyyk', 'Kashyyyk instances'],
  kashyyykpobdungeons: ['kashyyyk', 'Myyydril caverns'],
};
const PLANETS = ['corellia', 'dantooine', 'dathomir', 'endor', 'kashyyyk', 'lok', 'mustafar', 'naboo', 'rori', 'talus', 'tatooine', 'yavin4'];
const planetName = (p) => (p === 'yavin4' ? 'Yavin 4' : cap(p));
const zone = (z) => ZONES[z] || [PLANETS.includes(z) ? z : null, null];

/** Ids the tables spell the original's way (ground_quests.lua, nameCreatures / nameSocialGroups) */
function aliases(files) {
  const out = { creature: new Map(), group: new Map() };
  for (const { text } of files) {
    for (const [fn, key] of [['nameCreatures', 'creature'], ['nameSocialGroups', 'group']]) {
      for (const m of text.matchAll(new RegExp('QuestTaskLogic:' + fn + '\\(\\{([\\s\\S]*?)\\}\\)', 'g'))) for (const a of m[1].matchAll(/(\w+)\s*=\s*"(\w+)"/g)) out[key].set(a[1], a[2]);
    }
  }
  return out;
}

function readMobiles(files, at) {
  const out = new Map();
  for (const f of files) {
    const t = read(f);
    const id = /addCreatureTemplate\(\s*\w+\s*,\s*"([^"]+)"/.exec(t);
    if (!id) continue;
    const field = (k) => { const m = new RegExp('\\b' + k + '\\s*=\\s*"([^"]*)"').exec(t); return m ? m[1] : ''; };
    const lvl = /\blevel\s*=\s*(\d+)/.exec(t);
    const n = field('customName') || at(field('objectName')) || '';
    out.set(id[1], { id: id[1], n: cleanName(n) || PEOPLE[id[1]] || pretty(id[1].replace(/^(?:(?:som|ep3|npc|qst|kenobi|forest|etyyy|myyydril|rryatt|clone_relics|mining|cube|kachirho|slaver|hracca|avatar|kash)_)+/, '')), l: lvl ? Number(lvl[1]) : 0, key: field('objectName').split(':')[1] || '', group: field('socialGroup'), talk: field('conversationTemplate') });
  }
  return out;
}
const cleanName = (s) => cap(String(s).replace(/\\#(?:[0-9a-fA-F]{6}|\.|\w+\s?)/g, '').replace(/\s*\([^)]*\)\s*$/, '').replace(/\s+/g, ' ').trim().replace(/^an? (?=\S)/i, '').replace(/^\*(.+)\*$/, '$1'));

/** Where people stand: Map(mobile id → [planet, place, x, y] ) — indoors the coordinates are the room's, so they're left out */
function readPlaces(files) {
  const out = new Map();
  const mentioned = new Set();
  for (const { file, text } of files) {
    for (const m of text.matchAll(/"([a-z][a-z0-9_]{3,})"/g)) mentioned.add(m[1]);
    const own = /\bplanet\s*=\s*"(\w+)"/.exec(text);
    for (const m of text.matchAll(/\{[^{}\n]*\bmobile\s*=\s*"(\w+)"[^\n]*\}/g)) {
      const p = /\bplanet\s*=\s*"(\w+)"/.exec(m[0]) || own;
      const num = (k) => { const v = new RegExp('\\b' + k + '\\s*=\\s*(-?[\\d.]+)').exec(m[0]); return v ? Number(v[1]) : null; };
      const cell = /\bcell\s*=\s*(\d+|")/.exec(m[0]);
      if (!p || out.has(m[1])) continue;
      const [planet, place0] = zone(p[1]);
      const place = place0 || (/mensix/.test(file) ? 'Mensix facility' : null);
      out.set(m[1], { planet, place, pos: cell && cell[1] !== '0' ? null : [Math.round(num('x')), Math.round(num('y'))] });
    }
    for (const m of text.matchAll(/spawnMobile\(\s*"(\w+)"\s*,\s*"(\w+)"\s*,\s*[^,]+,\s*(-?[\d.]+)\s*,\s*[^,]+,\s*(-?[\d.]+)\s*,\s*[^,]+,\s*(\d+)/g)) {
      const [planet, place] = zone(m[1]);
      if (!out.has(m[2])) out.set(m[2], { planet, place, pos: m[5] === '0' ? [Math.round(Number(m[3])), Math.round(Number(m[4]))] : null });
    }
  }
  return { places: out, mentioned };
}

// ---------- rewards ----------

/** { items: Map(loot id → name), object(iff) → name } */
function rewardNames({ ground, at, objectName, scripts }) {
  const items = new Map(((ground && ground.items) || []).map((i) => [i.id, i.n]));
  const files = new Map();
  for (const root of scripts) for (const f of walk(path.join(root, 'loot', 'items'))) files.set(path.basename(f, '.lua'), f);
  const object = (iff) => {
    const id = path.posix.basename(iff, '.iff');
    const shared = iff.replace(/\/([^/]+)$/, '/shared_$1');
    const v = (objectName && at(objectName(shared))) || null;
    if (v) return cleanName(v);
    for (const root of scripts) {
      const f = path.join(root, iff.replace(/\.iff$/, '.lua'));
      const m = fs.existsSync(f) && /customName\s*=\s*"([^"]+)"/.exec(read(f));
      if (m) return cleanName(m[1]);
    }
    if (ITEMS[id]) return ITEMS[id];
    return pretty(iff.replace(/_(reward_)?deed\.iff$/, ' deed.iff').replace('ep3_kash_reward_trophy_', 'trophy_').replace(/cybernetic_s\d+_arm_([lr])/, (_, s) => 'cybernetic_arm_' + (s === 'l' ? '(left)' : '(right)')));
  };
  const loot = (id) => {
    if (items.has(id)) return items.get(id);
    const t = files.has(id) ? read(files.get(id)) : '';
    const name = /customObjectName\s*=\s*"([^"]+)"/.exec(t);
    if (name) return cleanName(at(name[1]) || name[1]);
    if (ITEMS[id]) return ITEMS[id];
    const obj = /directObjectTemplate\s*=\s*"([^"]+)"/.exec(t);
    return obj ? object(obj[1]) : pretty(id);
  };
  return { loot, object };
}

// ---------- journal quests ----------

const GROUP_NAMES = {
  mouf_etyyy: 'Etyyy moufs', walluga_etyyy: 'Etyyy wallugas', uller_etyyy: 'Etyyy ullers', webweaver_etyyy: 'Etyyy webweavers', bantha_kashyyyk: 'Kashyyyk banthas', chiss_poacher_etyyy: 'Chiss poachers',
  forest_mouf: 'Dead Forest moufs', forest_webweaver: 'Dead Forest webweavers', forest_snake: 'Dead Forest snakes', forest_sayormi: 'Sayormi', forest_outcast: 'outcasts', myyydril_urn: 'urnsoris', kashyyyk_resistance: 'Wookiee resistance fighters',
  mad_wookiee: 'mad Wookiees', canopy_bandit: 'canopy bandits', kachirho_varactyl: 'varactyls', minstyngar_elite: 'elite minstyngars', walluga_smasher: 'walluga smashers', deep_woods_poacher: 'deep woods poachers',
  gotal_hunter_rryatt: 'Gotal hunters', lost_rodian_hunter: 'lost Rodian hunters', orf_security: 'Old Republic Facility security droids', must_bandit: 'Mustafar bandits', blackguard: 'Blackguards', xandank: 'xandanks', tulrus: 'tulruses',
  tanray: 'tanrays', blistmok: 'blistmoks', jundak: 'jundaks', lava_beetle: 'lava beetles', lava_flea: 'lava fleas', minstyngar: 'minstyngars', hsskor: 'hsskors', snorbal: 'snorbals', voritor: 'voritors', rancor: 'rancors',
};
const NOTHING_TO_DO = { nothing: 0, comm_player: 0, show_message_box: 0, complete_quest: 0, clear_quest: 0 };
const kind = (row) => String(row.ATTACH_SCRIPT || '').split('.').pop();
const nexts = (row) => String(row.TASKS_ON_COMPLETE || '').split(',').map((s) => s.trim()).filter(Boolean).map(Number);

function journalQuests(ctx) {
  const { tables, handlers, templates, mobiles, places, mentioned, alias, rewards, authored, report } = ctx;
  const talkers = new Map(); // handler class → mobile
  const byTemplate = new Map();
  for (const m of mobiles.values()) if (m.talk && !byTemplate.has(m.talk)) byTemplate.set(m.talk, m);
  for (const [cls, t] of templates) if (byTemplate.has(t.template)) talkers.set(cls, byTemplate.get(t.template));
  const nameOf = (cls) => (talkers.has(cls) ? talkers.get(cls).n : pretty(path.basename(handlers.get(cls).file).replace(/_convo_handler\.lua$/, '')));

  const grants = new Map(); // quest → [handler class]
  const speaks = new Map(); // signal → [handler class]
  const flies = new Map(); // space mission → [handler class]
  const push = (map, k, v) => map.set(k, uniq([...(map.get(k) || []), v]));
  for (const [cls, h] of handlers) {
    const all = [...h.functions.values()].join('\n');
    for (const q of V.grantsIn(all)) push(grants, q, cls);
    for (const s of V.signalsIn(all)) push(speaks, s, cls);
    for (const s of V.spaceIn(all)) push(flies, s, cls);
  }
  const groups = new Map();
  for (const m of mobiles.values()) if (m.group && m.l && mentioned.has(m.id)) groups.set(m.group, [...(groups.get(m.group) || []), m]);

  function foe(row) {
    const id = row.TARGET_SERVER_TEMPLATE || row.CREATURE_TYPE;
    if (set(id)) {
      const m = mobiles.get(alias.creature.get(id) || id);
      return m ? { n: m.n, l: m.l, text: `${m.n} (CL ${m.l})`, one: true } : { n: pretty(id), l: null, text: pretty(id), one: true };
    }
    const g = alias.group.get(row.SOCIAL_GROUP) || row.SOCIAL_GROUP;
    const n = GROUP_NAMES[g] || pretty(g).toLowerCase();
    const ls = (groups.get(g) || []).map((m) => m.l);
    if (!ls.length) return { n, l: null, text: n };
    const [a, b] = [Math.min(...ls), Math.max(...ls)];
    return { n, l: a, text: `${n} (CL ${a}${b > a ? '–' + b : ''})` };
  }
  const spot = (row) => {
    const [p, place] = zone(row.PLANET_NAME);
    return `${Math.round(numberOf(row.LOCATION_X))}, ${Math.round(numberOf(row.LOCATION_Z))}${place ? ' in ' + (place === 'Kachirho' ? 'the Kachirho area' : place === 'Dead Forest' || /grounds|Trail/.test(place) ? 'the ' + place : place) : p ? ' on ' + planetName(p) : ''}`;
  };
  function rewardOf(quest, i, row) {
    const out = [];
    const item = (authored.get(quest) || new Map()).get(i);
    if (numberOf(row.BANK_CREDITS)) out.push(fmt(numberOf(row.BANK_CREDITS)) + ' credits');
    if (item) out.push(rewards.loot(item));
    else if (set(row.ITEM)) out.push(rewards.object(row.ITEM) + (numberOf(row.COUNT) > 1 ? ' × ' + row.COUNT : ''));
    if (set(row.LOOT_NAME)) out.push(rewards.loot(row.LOOT_NAME) + (numberOf(row.LOOT_COUNT) > 1 ? ' × ' + row.LOOT_COUNT : ''));
    if (numberOf(row.EXPERIENCE_AMOUNT) && set(row.EXPERIENCE_TYPE)) out.push(`${fmt(numberOf(row.EXPERIENCE_AMOUNT))} ${pretty(row.EXPERIENCE_TYPE).toLowerCase()} XP`);
    if (numberOf(row.FACTION_AMOUNT) && set(row.FACTION_NAME)) out.push(`${fmt(numberOf(row.FACTION_AMOUNT))} ${pretty(row.FACTION_NAME)} faction`);
    return out;
  }

  /** One task as a step: { t, l?, rw? } or null when there's nothing for the player to do */
  function step(quest, i, row, giver, rows) {
    const k = kind(row);
    if (k in NOTHING_TO_DO || k === 'reward' || k === 'wait_for_tasks') return null;
    const n = numberOf(row.COUNT) || 1;
    if (k === 'go_to_location') return { t: 'Go to ' + spot(row) };
    if (k === 'timer') {
      // only a clock that ends the quest matters to the player
      const s = numberOf(row.MIN_TIME) || numberOf(row.MAX_TIME);
      const ends = nexts(row).some((j) => rows[j] && kind(rows[j]) === 'clear_quest');
      return ends && s >= 60 ? { t: `Time limit: ${s >= 7200 ? Math.round(s / 3600) + ' hours' : Math.round(s / 60) + ' minutes'} for what follows` } : null;
    }
    if (k === 'destroy_multi') {
      const f = foe(row);
      return { t: f.one && n === 1 ? `Kill ${f.text}` : `Kill ${n} ${f.one ? '× ' : ''}${f.text}`, l: f.l, ...(numberOf(row.REWARD_CREDITS) ? { rw: [fmt(row.REWARD_CREDITS) + ' credits'] } : {}) };
    }
    if (k === 'destroy_multi_and_loot') {
      const f = foe(row);
      const need = numberOf(row.LOOT_ITEMS_REQUIRED) || 1;
      const pct = numberOf(row.LOOT_DROP_PERCENT);
      const what = String(row.LOOT_ITEM_NAME || 'the item').replace(/^You remove the (.*?) from .*$/, '$1').replace(/^The tag on the collar reads: .*/, 'its collar tag');
      return { t: `Kill ${f.text} for ${need > 1 ? need + ' × ' : ''}${what}${pct && pct < 100 ? ` (${pct}% each)` : ''}`, l: f.l, ...(numberOf(row.REWARD_CREDITS) ? { rw: [fmt(row.REWARD_CREDITS) + ' credits'] } : {}) };
    }
    if (k === 'encounter') {
      const f = foe(row);
      return { t: `Attacked by ${n > 1 ? n + ' × ' : ''}${f.text}`, l: f.l };
    }
    if (k === 'retrieve_item') {
      const what = findName(row);
      const need = numberOf(row.NUM_REQUIRED) || 1;
      return { t: need > 1 ? `Find ${need} × ${what}` : `Find the ${what}`, what, need };
    }
    if (k === 'escort') { const m = mobiles.get(row.SERVER_TEMPLATE); return { t: `Escort ${m ? m.n : pretty(row.SERVER_TEMPLATE)} and keep them alive` }; }
    if (k === 'craft') return { t: `Craft ${n} of the item` };
    if (k === 'wait_for_signal') {
      const sig = row.SIGNAL_NAME;
      if (SILENT.has(sig)) return null;
      const words = SIGNALS[`${quest}:${sig}`] || SIGNALS[sig];
      if (words) return { t: words, sig };
      let who = uniq((speaks.get(sig) || []).map(nameOf));
      if (who.includes(giver)) who = [giver];
      if (!who.length) { report.silent.push(`${quest}:${sig}`); return { t: 'Carry on with the quest', sig }; }
      return { t: who[0] === giver ? `Return to ${giver}` : `Speak with ${list(who, 'or')}`, sig };
    }
    return { t: pretty(k) };
  }
  const findName = (row) => {
    const id = path.posix.basename(row.SERVER_TEMPLATE || '', '.iff');
    if (OBJECTS[id] || OBJECTS[id.replace(/_\d+$/, '')]) return OBJECTS[id] || OBJECTS[id.replace(/_\d+$/, '')];
    const m = /object\/mobile\//.test(row.SERVER_TEMPLATE) ? [...mobiles.values()].find((x) => x.id === path.posix.basename(row.SERVER_TEMPLATE, '.iff')) : null;
    if (m) return m.n;
    return pretty(row.SERVER_TEMPLATE || 'item').toLowerCase();
  };

  /** The steps of a quest in the order they come up; side by side ones share a number */
  function stepsOf(quest, giver) {
    const rows = tables.get(quest);
    const out = [];
    const seen = new Set();
    let level = [[0, null]];
    let group = 0;
    while (level.length) {
      const next = [];
      const held = [];
      const made = [];
      for (const [i, from] of level) {
        const row = rows[i];
        if (!row || seen.has(i)) continue;
        if (kind(row) === 'wait_for_tasks' && level.some(([j]) => j !== i && rows[j] && !seen.has(j) && kind(rows[j]) !== 'wait_for_tasks')) { held.push([i, from]); continue; }
        seen.add(i);
        let s = step(quest, i, row, giver, rows);
        if (kind(row) === 'reward') {
          const rw = rewardOf(quest, i, row);
          const to = from || out[out.length - 1] || null;
          if (rw.length) {
            if (to) to.rw = uniq([...(to.rw || []), ...rw]);
            else { s = { t: giver ? `Collect your reward from ${giver}` : 'Collect the reward', rw }; }
          }
        }
        if (s) { made.push(s); out.push(s); }
        for (const j of nexts(row)) next.push([j, s || from]);
      }
      if (made.length) { group++; made.forEach((s) => { s.g = group; }); }
      level = [...next, ...held];
      if (!next.length && held.length && held.every(([i]) => seen.has(i))) break;
    }
    return tidy(out);
  }
  return { talkers, nameOf, grants, flies, stepsOf };
}

/** Joins steps that are one thing to the player, and puts ambushes before the step that ends the quest */
function tidy(steps) {
  const out = [];
  const killed = new Set(steps.filter((s) => s.t.startsWith('Kill ')).map((s) => s.t.replace(/^Kill (?:\d+ × )?/, '').replace(/ for .*$/, '')));
  for (const s of steps) {
    if (s.t.startsWith('Attacked by ') && killed.has(s.t.replace(/^Attacked by (?:\d+ × )?/, ''))) continue;
    const twin = out.find((o) => o.g === s.g && (s.what ? o.what === s.what : o.t === s.t)) || (!s.rw && s.sig && out.find((o) => o.sig === s.sig)) || (!s.rw && out.length && out[out.length - 1].t === s.t ? out[out.length - 1] : null);
    if (!twin) { out.push({ ...s }); continue; }
    if (s.what) { twin.need += s.need; twin.t = `Find ${twin.need} × ${s.what}`; }
    if (!s.rw) continue;
    if (!twin.rw) { twin.rw = s.rw; continue; }
    // two ways to be paid for the same step: a choice
    const both = twin.rw.filter((x) => s.rw.includes(x));
    const [a, b] = [twin.rw, s.rw].map((l) => l.filter((x) => !both.includes(x)));
    twin.rw = a.length || b.length ? [...both, `${list(a)} or ${list(b)}`] : both;
  }
  // the step that pays comes last; ambushes on a clock run alongside what's before it
  const end = out.map((s) => !!s.rw && !s.t.startsWith('Attacked by ')).lastIndexOf(true);
  if (end >= 0 && end < out.length - 1 && out.slice(end + 1).every((s) => s.t.startsWith('Attacked by '))) {
    const [pay] = out.splice(end, 1);
    out.push({ ...pay, g: 1000 });
  }
  let g = 0;
  let last = null;
  return out.map(({ sig, what, need, ...s }) => { if (s.g !== last) { g++; last = s.g; } return { ...s, g }; });
}

// ---------- space missions ----------

const SPACE_WORDS = {
  assassinate: 'Hunt down and destroy', destroy_surpriseattack: 'Fight off a surprise attack by', convoy: 'Protect a convoy from', escort: 'Escort a ship past', delivery_no_pickup: 'Deliver the cargo, past', recovery: 'Disable and capture a ship guarded by',
  rescue: 'Rescue a disabled ship from', space_battle: 'Win a space battle against', inspect: 'Inspect ships near', patrol: 'Fly the patrol', destroy_duty: 'Destroy waves of',
};
function spaceMissions(files) {
  const env = {};
  for (const { text } of files) runLua(text, env);
  const out = new Map();
  for (const [name, v] of Object.entries(env)) {
    if (!isTable(v) || typeof v.k.questType !== 'string') continue;
    const ships = [];
    const dig = (t, key) => { if (typeof t === 'string' && /^[a-z0-9_]+$/.test(t) && !/^space_|_\d\d?$/.test(t) && /target|escort|spawn|ship|attack|side|enemy|wave/i.test(key)) ships.push(t); else if (isTable(t)) { t.a.forEach((x) => dig(x, key)); Object.entries(t.k).forEach(([k, x]) => dig(x, /Patrols|Points|Zone/i.test(k) ? '' : /^(quest|side|parent|class)/.test(k) ? '' : k === String(Number(k)) ? key : k)); } };
    dig(v, '');
    out.set(name, {
      name, type: v.k.questType, zone: v.k.questZone || '', credits: numberOf(v.k.creditReward), ships: uniq(ships),
      items: arr(v.k.itemReward).map((x) => (isTable(x) ? x.k.item : null)).filter(Boolean),
      next: v.k.sideQuest !== false && typeof v.k.sideQuestName === 'string' && v.k.sideQuestName ? `${v.k.sideQuestType}_${v.k.sideQuestName}` : null,
    });
  }
  return out;
}

function spaceSteps(missions, name, rewards) {
  const out = [];
  for (let m = missions.get(name), n = 0; m && n < 8; m = m.next && m.next !== m.name ? missions.get(m.next) : null, n++) {
    const where = pretty(m.zone.replace(/^space_/, ''));
    const lead = SPACE_WORDS[m.type] || pretty(m.type);
    const words = m.type === 'patrol' ? lead : /past$|near$|from$|by$/.test(lead) ? lead.replace(/,? (past|near|from|by|guarded by)$/, '') : lead + (m.type === 'space_battle' ? ' the enemy squadron' : ' the target');
    out.push({ g: n + 1, t: `In space${where ? ' over ' + where : ''}: ${words.replace(/ against the enemy/, ' against the enemy').charAt(0).toLowerCase()}${words.slice(1)}`, space: 1, ...(m.credits || m.items.length ? { rw: [...(m.credits ? [fmt(m.credits) + ' credits'] : []), ...m.items.map(rewards.object)] } : {}) });
  }
  return out;
}

// ---------- theme parks and NPC jobs ----------

const PARKS = {
  ThemeParkJabba: 'Jabba’s theme park', ThemeParkImperial: 'Imperial theme park', ThemeParkRebel: 'Rebel theme park', ThemeParkNym: 'Nym’s theme park', ThemeParkValarian: 'Lady Valarian’s jobs',
  ThemeParkNightsister: 'Nightsister theme park', ThemeParkSmcZideera: 'Singing Mountain Clan: Zideera', ThemeParkSmcVhaundaIzaryx: 'Singing Mountain Clan: Vhaunda Izaryx', ThemeParkSmcVurleneAujante: 'Singing Mountain Clan: Vurlene Aujante',
  KraytDragonSkull: 'The krayt dragon skull', ZicxBugBomb: 'The Zicx bug bomb',
  ThemeParkMarauderCharal: 'Endor marauders: Charal', ThemeParkMarauderRaglithJorak: 'Endor marauders: Raglith Jorak', ThemeParkMarauderSzingoTerak: 'Endor marauders: Szingo Terak',
};
const KEEPERS = { jabba_park: 'Record keeper in Jabba’s palace', imperial_park: 'Record keeper in the Emperor’s Retreat', rebel_park: 'Record keeper at the Rebel hideout on Corellia', planet_tatooine: 'Record keeper in Mos Eisley (3385, -4793)', planet_dantooine: 'Record keeper at the Dantooine mining outpost (-604, 2538)' };
const FACTIONS = { FACTIONIMPERIAL: 'imperial', FACTIONREBEL: 'rebel' };

function lootGroups(root, rewards) {
  const groups = new Map();
  for (const f of walk(path.join(root, 'loot', 'groups'))) {
    const t = read(f);
    for (const m of t.matchAll(/addLootGroupTemplate\(\s*"([^"]+)"/g)) groups.set(m[1], uniq([...t.matchAll(/(?:itemTemplate|groupTemplate)\s*=\s*"([^"]+)"/g)].map((x) => x[1])));
  }
  return (id) => {
    const items = groups.get(id);
    if (!items || !items.length) return rewards.loot(id);
    const names = uniq(items.map((i) => (groups.has(i) && i !== id ? pretty(i) : rewards.loot(i))));
    return names.length === 1 ? names[0] : names.length <= 4 ? 'One of: ' + names.join(', ') : `One of ${names.length}: ${names.slice(0, 3).join(', ')}…`;
  };
}

function themeParks(root, ctx) {
  const { mobiles, rewards, at } = ctx;
  const group = lootGroups(root, rewards);
  const keepers = new Map(); // theme park or quest giver → the record keeper who can reset it
  for (const f of walk(path.join(root, 'screenplays', 'record_keepers'))) for (const m of read(f).matchAll(/=\s*"(\w+)"/g)) keepers.set(m[1], KEEPERS[path.basename(f, '.lua')] || 'A record keeper');
  const lines = [];
  for (const f of [...walk(path.join(root, 'screenplays', 'themepark')), ...walk(path.join(root, 'screenplays', 'tasks'))]) {
    const text = read(f);
    if (!/ThemeParkLogic:new/.test(text) || /^ThemeParkLogic\s*=/m.test(text)) continue;
    const env = {};
    runLua(text, env);
    for (const m of stripComments(text).matchAll(/^(\w+)\s*=\s*ThemeParkLogic:new/gm)) {
      const park = env[m[1]];
      if (!isTable(park)) { ctx.report.unreadParks.push(m[1]); continue; }
      const k = park.k;
      const generic = k.genericGiver === true;
      const npcs = arr(k.npcMap).filter((n) => isTable(n) && isTable(n.k.missions) && n.k.missions.a.length && (generic || numberOf(n.k.npcNumber) > 0)).sort((a, b) => numberOf(a.k.npcNumber) - numberOf(b.k.npcNumber));
      if (!npcs.length) continue;
      const person = (id) => { const x = mobiles.get(id); return x ? x.n : pretty(id); };
      const quests = [];
      for (const n of npcs) {
        const sd = isTable(n.k.spawnData) ? n.k.spawnData.k : {};
        const who = generic ? null : person(sd.npcTemplate);
        const steps = n.k.missions.a.filter(isTable).map((mi, i) => missionStep(mi, i + 1));
        const pos = isTable(n.k.worldPosition) ? n.k.worldPosition.k : null;
        quests.push({ n: who || 'Jobs', w: who, at: pos ? [Math.round(numberOf(pos.x)), Math.round(numberOf(pos.y))] : null, s: steps });
      }
      const first = npcs[0].k.spawnData;
      const spawnPlanet = !generic && isTable(first) ? first.k.planetName : null;
      const planet = PLANETS.includes(spawnPlanet) ? spawnPlanet : PLANETS.includes(k.planetName) ? k.planetName : arr(k.requiredPlanets)[0] || null;
      const elite = k.requiresEliteCombat === true;
      const fac = FACTIONS[sym(k.faction)] || null;
      const title = PARKS[m[1]] || (generic ? `Jobs for a ${path.basename(f, '.lua')}` : npcs.length > 1 && /themepark/.test(f) ? pretty(m[1].replace(/^ThemePark/, '')) : `${quests[0].n}’s jobs`.replace(/s’s /, 's’ '));
      lines.push({
        id: 'npc-' + m[1].toLowerCase(), n: title, p: planet, src: 'classic', g: generic ? `Any ${path.basename(f, '.lua')} who offers work` : quests[0].n, ...(quests[0].at ? { pos: quests[0].at } : {}),
        rep: generic ? 'yes' : 'no', ...(fac ? { fac } : {}),
        ...(elite || k.requiredFaction ? { req: [k.requiredFaction ? `200 ${pretty(k.requiredFaction)} faction` : '', elite ? 'An elite combat profession' : ''].filter(Boolean).join('; ') } : {}),
        ...(keepers.has(m[1]) ? { reset: keepers.get(m[1]) } : {}),
        q: quests.map(({ at: _, w: __, ...q }) => q),
      });
    }
  }
  function missionStep(mi, g) {
    const people = (key) => arr(mi.k[key]).filter(isTable).map((x) => ({ id: x.k.npcTemplate, m: mobiles.get(x.k.npcTemplate), n: x.k.npcName && x.k.npcName !== 'random' ? cleanName(at(x.k.npcName) || (/^@/.test(x.k.npcName) ? '' : x.k.npcName)) : '', dead: x.k.dead === 'true' }));
    const name = (x) => x.n || (x.m ? x.m.n : pretty(x.id || 'target'));
    const tally = (l) => { const by = new Map(); for (const x of l) { const key = name(x) + (x.m && x.m.l ? ` (CL ${x.m.l})` : ''); by.set(key, (by.get(key) || 0) + 1); } return list([...by].map(([t, n]) => (n > 1 ? `${n} × ${t}` : t))); };
    const hunted = mi.k.missionType === 'hunt' && isTable(mi.k.huntTarget) ? mi.k.huntTarget.k : null;
    const [main, others] = [hunted ? [{ id: hunted.npcTemplate, m: mobiles.get(hunted.npcTemplate), n: cleanName(hunted.npcName || '') }] : people('primarySpawns'), people('secondarySpawns').filter((x) => !x.dead)];
    const items = uniq(arr(mi.k.itemSpawns).filter(isTable).map((x) => cleanName(at(x.k.itemName) || (/^@/.test(x.k.itemName || '') ? '' : x.k.itemName) || rewards.object(x.k.itemTemplate || 'item'))));
    const type = mi.k.missionType;
    const thing = list(items) || 'the item';
    const who = main.length ? list(uniq(main.map(name))) : 'the target';
    const fight = type === 'assassinate' || type === 'confiscate' || type === 'hunt' || type === 'destroy';
    let t = { assassinate: `Kill ${tally(main)}`, confiscate: `Kill ${tally(main)} and take ${thing}`, escort: `Find ${who} and escort them back`, deliver: `Deliver ${thing} to ${who}`, retrieve: `Collect ${thing} from ${who}`, rescue: `Rescue ${who}`, hunt: `Hunt ${tally(main)}`, destroy: 'Destroy the building' }[type] || pretty(type || 'job');
    if (type === 'hunt' && isTable(mi.k.primarySpawns) && !main.length) t = 'Complete the hunt';
    if (others.length) t += fight ? `, with ${tally(others)}` : `, past ${tally(others)}`;
    const foes = [...(fight ? main : []), ...others].map((x) => (x.m ? x.m.l : 0)).filter(Boolean);
    const rw = arr(mi.k.rewards).filter(isTable).map((r) => ({ r: r.k, t: r.k.rewardType })).flatMap(({ r, t: kindOf }) => {
      if (kindOf === 'credits') return fmt(numberOf(r.amount)) + ' credits';
      if (kindOf === 'faction') return `${fmt(numberOf(r.amount))} ${pretty(r.faction)} faction`;
      if (kindOf === 'loot') return group(r.lootGroup);
      if (kindOf === 'loot_set') return `${numberOf(r.setSize) || 1} × ${group(r.lootGroup)}`;
      if (kindOf === 'item') return rewards.object(r.itemTemplate);
      if (kindOf === 'badge') return 'Badge';
      return []; // permissions to walk into the next room
    });
    return { g, t, ...(foes.length ? { l: Math.max(...foes) } : {}), ...(rw.length ? { rw } : {}) };
  }
  return lines;
}

// ---------- quests written out in screenplays ----------

function scripted({ mobiles, report }) {
  return SCRIPTED.map(({ q, file, ...L }) => ({
    rep: 'no', src: 'classic', ...L,
    q: q.map(([n, steps, more = {}]) => {
      let g = 0;
      let side = false;
      return {
        n, ...more,
        s: steps.map(([t, rw, x = {}]) => {
          let l = 0;
          const text = t.replace(/\{(\w+)\}/g, (_, id) => {
            const m = mobiles.get(id);
            if (!m) { report.unknownQuests.push(`${file}: ${id}`); return pretty(id); }
            l = x.low && l ? Math.min(l, m.l) : Math.max(l, m.l);
            return `${m.n} (CL ${m.l})`;
          });
          if (!(x.any && side)) g++;
          side = !!x.any;
          return { g, t: text, ...(l ? { l } : {}), ...(x.space ? { space: 1 } : {}), ...(rw ? { rw } : {}) };
        }),
      };
    }),
  }));
}

/** The Padawan and Knight trials: lists of who to see and what to hunt (jedi/trialData.lua) */
function jediTrials(root, { mobiles, at }) {
  const f = path.join(root, 'screenplays', 'jedi', 'trialData.lua');
  if (!fs.existsSync(f)) return [];
  const env = {};
  runLua(read(f), env);
  // the trials name what to hunt by its string key, which isn't always the template's name
  const byKey = (id) => [...mobiles.values()].find((x) => x.key === id);
  const foe = (id) => { const m = mobiles.get(id) || byKey(id); return { t: m ? `${m.n} (CL ${m.l})` : pretty(id), l: m ? m.l : 0 }; };
  const padawan = arr(env.padawanTrialQuests).filter(isTable).map(({ k }) => {
    const who = k.trialNpcName ? cap(String(k.trialNpcName)) : null;
    const s = [];
    if (who) s.push({ g: 1, t: `Find ${who}` });
    if (k.trialName === 'craft_lightsaber') s.push({ g: 1, t: 'Craft a lightsaber' });
    else if (k.huntTarget) { const x = foe(k.huntTarget); s.push({ g: 2, t: `Kill ${k.huntGoal} × ${x.t}`, ...(x.l ? { l: x.l } : {}) }); }
    else if (k.targetNpc) {
      const x = foe(k.targetNpc);
      const name = k.targetNpcName || (/^object/.test(k.targetNpc) ? pretty(k.targetNpc) : mobiles.has(k.targetNpc) ? mobiles.get(k.targetNpc).n : pretty(k.targetNpc));
      // some only want talking to, but can be killed instead
      s.push(k.trialType && sym(k.trialType) !== 'TRIAL_KILL' && k.trialType !== 3 ? { g: 2, t: `Speak with ${name === 'Commoner' ? 'the person they send you to' : name}${k.targetKillable ? `, or kill them (CL ${x.l})` : ''}` } : { g: 2, t: `Kill ${x.t}`, ...(x.l ? { l: x.l } : {}) });
    } else s.push({ g: 2, t: 'Go where you’re sent' });
    if (who) s.push({ g: 3, t: 'Return to them' });
    return { n: at(`@jedi_trials:padawan_trials_title_${k.trialName}`) || pretty(k.trialName), s };
  });
  const knight = arr(env.knightTrialQuests).filter(isTable).map(({ k }) => {
    const n = pretty(k.trialName);
    if (!k.huntTarget && !k.rebelTarget) return { n, s: [{ g: 1, t: 'Choose the light or the dark council' }] };
    if (k.huntTarget) { const x = foe(k.huntTarget); return { n, s: [{ g: 1, t: `Kill ${k.huntGoal} × ${x.t}`, ...(x.l ? { l: x.l } : {}) }] }; }
    const side = (list0) => String(list0).split(';').map(foe);
    const [a, b] = [side(k.rebelTarget), side(k.imperialTarget)];
    const easiest = Math.min(...[...a, ...b].map((x) => x.l).filter(Boolean));
    return { n, s: [{ g: 1, t: `Kill ${k.huntGoal}. Light side: ${list(a.map((x) => x.t), 'or')}. Dark side: ${list(b.map((x) => x.t), 'or')}`, ...(Number.isFinite(easiest) ? { l: easiest } : {}) }] };
  });
  const out = [];
  if (padawan.length) { padawan.push({ n: 'All trials done', s: [{ g: 1, t: 'Finish every trial', rw: ['Jedi Padawan rank'] }] }); out.push({ id: 'padawan-trials', n: 'Jedi Padawan trials', p: null, src: 'classic', g: 'A Jedi shrine', rep: 'no', req: 'Finished the village in Aurilia', note: 'The trials come one at a time, in a random order.', q: padawan }); }
  if (knight.length) { knight.push({ n: 'All trials done', s: [{ g: 1, t: 'Finish every trial', rw: ['Jedi Knight rank', 'Knight robe'] }] }); out.push({ id: 'knight-trials', n: 'Jedi Knight trials', p: null, src: 'classic', g: 'A Jedi shrine', rep: 'no', req: 'Jedi Padawan ready for Knight', q: knight }); }
  return out;
}

// ---------- putting it together ----------

const hardest = (quests) => {
  let best = null;
  for (const q of quests) for (const s of q.s) if (s.l && (!best || s.l > best.l)) best = { l: s.l, by: s.t };
  return best;
};
/** The toughest fight of a line. With a choice of paths, the easiest path counts, unless only one profession can take it. */
const topLevel = (quests) => {
  const paths = quests.filter((q) => q.alt && !/\(\w+\)$/.test(q.n)).map((q) => hardest([q]));
  const easiest = paths.reduce((a, b) => (!a || !b ? null : b.l < a.l ? b : a), paths[0] || null);
  const rest = hardest(quests.filter((q) => !q.alt));
  return rest && easiest ? (easiest.l > rest.l ? easiest : rest) : rest || easiest;
};

/**
 * { root: bin/scripts, custom: custom scripts folder, tables: { files: from the game, zip: quest_tables.zip }, strings, objectName, ground: swg-ground.json }
 */
function importQuests({ root, custom, tables: tableFile, strings = null, objectName = null, ground = null }) {
  const at = (ref) => { const m = /^@([^:]+):(.+)$/.exec(ref || ''); const f = m && strings && strings.get(m[1]); return (f && f.get(m[2].toLowerCase())) || null; };
  const report = { silent: [], unplaced: [], unreadParks: [], unknownQuests: [], cut: 0, noGiver: [], spaceLeft: [] };
  const scripts = custom ? [custom, root] : [root];
  const load = (dirs) => dirs.flatMap(walk).map((file) => ({ file, text: read(file) }));
  const mobiles = readMobiles([...walk(path.join(root, 'mobile')), ...(custom ? walk(path.join(custom, 'mobile')) : [])], at);
  const rewards = rewardNames({ ground, at, objectName, scripts });
  const ctx = { mobiles, rewards, at, report };
  const lines = [...themeParks(root, ctx), ...scripted(ctx), ...jediTrials(root, ctx), ...spaceLines({ ...ctx, files: [...walk(path.join(root, 'screenplays', 'space', 'squadrons')), ...walk(path.join(root, 'screenplays', 'space', 'missions'))].filter((f) => /\.lua$/.test(f)).map((file) => ({ file, text: read(file) })) })];

  if (custom && tableFile && (tableFile.zip || (tableFile.files || []).length)) {
    const play = load([path.join(custom, 'screenplays')]);
    const handlers = V.readHandlers(play);
    const templates = V.readTemplates(load([path.join(custom, 'mobile', 'conversations')]));
    const tables = readQuestTables(tableFile);
    const { places, mentioned } = readPlaces([...play, ...load([path.join(custom, 'mobile', 'lair'), path.join(custom, 'mobile', 'spawn')]), ...load([path.join(root, 'mobile', 'lair'), path.join(root, 'mobile', 'spawn'), path.join(root, 'screenplays')])]);
    const authored = new Map();
    for (const { text } of play) for (const m of text.matchAll(/\["(\w+)"\]\s*=\s*\{((?:\s*\[\d+\]\s*=\s*\{\s*loot\s*=[^}]*\},?)+)\s*\}/g)) authored.set(m[1], new Map([...m[2].matchAll(/\[(\d+)\]\s*=\s*\{\s*loot\s*=\s*"(\w+)"/g)].map((x) => [Number(x[1]), x[2]])));
    // quests a planet hands to the task runtime are the live ones; the rest were cut
    const live = new Set();
    for (const { text } of play) if (/QuestTaskLogic:driveQuests/.test(text)) for (const m of stripComments(text).matchAll(/quests\s*=\s*\{([^}]*)\}/g)) for (const q of m[1].matchAll(/"(\w+)"/g)) live.add(q[1]);
    report.cut = [...tables.keys()].filter((q) => !live.has(q)).length;
    const J = journalQuests({ ...ctx, tables, handlers, templates, places, mentioned, alias: aliases(play), authored });
    const missions = spaceMissions(play.filter((f) => /space_missions\.lua$/.test(f.file)));
    const used = new Set(LINES.flatMap((l) => l.q.flat()));
    report.unplaced = [...live].filter((q) => tables.has(q) && !used.has(q) && !LINES.skip.has(q));
    report.unknownQuests = [...used].filter((q) => (q.startsWith('space:') ? !missions.has(q.slice(6)) : !live.has(q) || !tables.has(q)));

    // the game's title, plus the profession when only one can take that version (topLevel goes by it)
    const questName = (q) => {
      const own = QUEST_TITLES[q] || title(q);
      const real = at(`@quest/ground/${q}:journal_entry_title`);
      return real ? real + ((/ \(\w+\)$/.exec(QUEST_TITLES[q] || '') || [])[0] || '') : own;
    };

    for (const L of LINES) {
      const giverOf = (q) => (q.startsWith('space:') ? J.flies.get(q.slice(6)) : J.grants.get(q)) || [];
      const firstQ = [L.q[0]].flat()[0];
      const cls = giverOf(firstQ)[0];
      const npc = cls && J.talkers.get(cls);
      const giver = L.g || (npc ? npc.n : cls ? J.nameOf(cls) : null);
      if (!giver) report.noGiver.push(L.id);
      const spot = npc && !L.at ? places.get(npc.id) : null;
      const quests = L.q.flatMap((entry) => {
        const alt = Array.isArray(entry);
        return [entry].flat().filter((q) => !report.unknownQuests.includes(q)).map((q) => {
          const c = giverOf(q)[0];
          const who = c ? J.nameOf(c) : null;
          const s = q.startsWith('space:') ? spaceSteps(missions, q.slice(6), rewards) : J.stepsOf(q, who);
          const named = L.named && L.named[L.q.indexOf(entry)];
          if (named) {
            const beast = [...mobiles.values()].find((m) => new RegExp(named, 'i').test(m.id + m.n) && m.l > 20);
            if (beast) s.unshift({ g: 0, t: `Kill ${beast.n} (CL ${beast.l}) and use the trophy it drops`, l: beast.l });
          }
          if (L.instances && L.instances[q]) {
            const [place, boss] = L.instances[q];
            const m = mobiles.get(boss);
            const win = s.find((x) => x.t.endsWith(place));
            if (win && m) Object.assign(win, { t: `${win.t} (toughest there: ${m.n}, CL ${m.l})`, l: m.l });
            else report.unknownQuests.push(`${q}: ${place}`);
          }
          if (L.foes && q === [L.q[0]].flat()[0]) for (const id of L.foes) { const m = mobiles.get(id); if (m) s.push({ g: 1 + (s.length ? s[s.length - 1].g : 0), t: `Defeat ${m.n} (CL ${m.l})`, l: m.l }); }
          const extra = L.also && L.also[q];
          if (extra && extra.length) { if (!s.length) s.push({ g: 1, t: 'Finish the quest' }); const z = s[s.length - 1]; z.rw = [...(z.rw || []), ...extra]; }
          return { id: q, n: questName(q), ...(who && who !== giver ? { w: who } : {}), ...(alt ? { alt: 1 } : {}), s, again: again(q) };
        });
      });
      // repeatable when every quest in the line can be taken again
      const known = quests.map((q) => q.again);
      const rep = L.rep || (known.some((x) => x === true) ? (known.every((x) => x !== false) ? 'yes' : 'partly') : 'no');
      const p = L.p;
      lines.push({
        id: L.id, n: L.n, p, src: p === 'mustafar' ? 'mustafar' : /^Clone relics/.test(L.n) ? 'clone' : 'kashyyyk', nfs: 1, ...(giver ? { g: giver } : {}),
        ...(L.at ? { at: L.at } : spot && spot.place ? { at: spot.place } : {}), ...(spot && spot.pos && spot.planet === p ? { pos: spot.pos } : {}),
        ...(L.t ? { t: L.t } : {}), rep, ...(L.lock ? { lock: L.lock } : {}), ...(L.fac ? { fac: L.fac } : {}), ...(L.req ? { req: L.req } : {}), ...(L.note ? { note: L.note } : {}), ...(L.wager ? { wager: L.wager } : {}),
        ...(L.final ? { final: L.final } : {}),
        q: quests.map(({ again: a, ...q }) => ({ ...q, ...(rep === 'partly' && a ? { rep: 1 } : {}) })),
      });
    }
    function again(q) {
      if (q.startsWith('space:')) return null;
      const found = giverOfAll(q).map((c) => V.grantsAgain(handlers.get(c), templates.get(c), q)).filter((x) => x !== null);
      if (found.length) return found.some(Boolean);
      const rows = tables.get(q) || [];
      return rows.some((r) => kind(r) === 'clear_quest') && !rows.some((r) => kind(r) === 'complete_quest') ? true : null;
    }
    function giverOfAll(q) { return J.grants.get(q) || []; }
  }

  for (const l of lines) {
    l.q = l.q.filter((q) => q.s.length); // some only move the story along
    const top = topLevel(l.q);
    if (top) Object.assign(l, { l: top.l, by: top.by });
    if (l.q.some((q) => q.s.some((s) => s.space))) l.space = 1;
    const ends = l.q.filter((q) => (l.final ? q.id === l.final : true) && !(l.t === 'space' && q.rep && l.q.some((x) => !x.rep)) && q.s.some((s) => s.rw));
    const end = ends[ends.length - 1];
    const same = end ? (end.alt ? ends.filter((q) => q.alt) : [end]) : [];
    // the last step that pays; steps side by side at the end are a choice or all paid together
    l.rw = uniq(same.flatMap((q) => { const pay = q.s.filter((s) => s.rw); return pay[pay.length - 1].rw; }));
    delete l.final;
  }
  lines.sort((a, b) => a.n.localeCompare(b.n));
  return { data: { planets: PLANETS.filter((p) => lines.some((l) => l.p === p || (l.ps || []).includes(p))), lines }, report };
}
const title = (q) => pretty(q.replace(/^space:/, '').replace(/^(ep3|som)_(clone_relics|forest|hunt|hunting|myyydril|trando|kachirho|rryatt|kenobi|avatar|stren)_/, '')).replace(/ (\d)$/, ', part $1');

module.exports = { importQuests, readTable, readQuestTables, unzip };
