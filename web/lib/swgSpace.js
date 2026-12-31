/**
 * Space quests: the nine pilot squadrons, the space stations' work and other jobs in space, read
 * from the screenplays (SpacePatrolScreenplay:new { … } and its siblings). Titles come from the
 * game's own string tables. The lists below say who gives what; the missions, their order, legs
 * and rewards are all read.
 */
const { runLua, isTable } = require('./swgLua');

// trainers by tier: [name, planet, place]
const SQUADRONS = [
  { id: 'corsec', file: 'Corsec', n: 'CorSec Squadron', master: 'both', t: [['Sergeant Rhea', 'corellia', 'Coronet'], ['Captain Rikkh', 'corellia', 'Coronet'], ['Commander Ramna', 'lok', 'Nym’s stronghold'], ['Adwan Turoldine', 'dantooine', 'Mining Outpost']] },
  { id: 'rsf', file: 'Rsf', n: 'RSF Squadron', master: 'imperial', t: [['Captain Dinge', 'naboo', 'Theed Palace'], ['Captain Kaydine', 'naboo', 'Theed Palace'], ['Commander Dulios', 'naboo', 'Theed Palace'], ['Diness Imler', 'naboo', 'Theed Palace']] },
  { id: 'smuggler', file: 'Smuggler', n: 'Smuggler’s Alliance', master: 'rebel', t: [['Dravis', 'tatooine', 'Mos Eisley'], ['Shamdon Kree', 'tatooine', 'the Lucky Despot, Mos Eisley'], ['Beissa', 'tatooine', 'Jabba’s palace'], ['Nirame Sakute', 'dathomir', 'Trade Outpost']] },
  { id: 'havoc', file: 'Havoc', n: 'Arkon’s Havoc Squadron', fac: 'rebel', t: [['Kreezo', 'corellia', 'Tyrena'], ['Viopa', 'lok', 'Nym’s stronghold'], ['Aqzow', 'yavin4', 'Labor Outpost'], ['Arkon', 'lok', 'Nym’s stronghold']] },
  { id: 'crimson-phoenix', file: 'CrimsonPhoenix', n: 'Crimson Phoenix Squadron', fac: 'rebel', t: [['Commander Da’la Socuna', 'tatooine', 'Mos Espa'], ['Major Eker', 'yavin4', 'Labor Outpost'], ['Arnecio Ulvaw’op', 'dathomir', 'Science Outpost'], ['General Ufwol', 'rori', 'Rebel Outpost']] },
  { id: 'vortex', file: 'Vortex', n: 'Vortex Squadron', fac: 'rebel', t: [['V3-FX', 'naboo', 'Moenia'], ['Brother Vrovel', 'dantooine', 'abandoned Rebel base'], ['Brother Ezkiel', 'dantooine', 'abandoned Rebel base'], ['Brother Extok Evin', 'talus', 'Dearic']] },
  { id: 'storm', file: 'Storm', n: 'Storm Squadron', fac: 'imperial', t: [['Lt. Akal Colzet', 'tatooine', 'Bestine'], ['Commander Oberhaur, then Field Commander Alozen', 'tatooine', 'Bestine, then the Imperial base on Yavin 4'], ['Captain Denner', 'yavin4', 'Imperial base'], ['Admiral Kilnstrider', 'endor', 'Research Outpost']] },
  { id: 'inquisition', file: 'Inquisition', n: 'Imperial Inquisition', fac: 'imperial', t: [['Lt. Barn Sinkko', 'naboo', 'Kaadara'], ['Inquisitor Fa’Zoll', 'naboo', 'Emperor’s Retreat'], ['Inquisitor Vrke', 'naboo', 'Emperor’s Retreat'], ['Grand Inquisitor Ja’ce Yiaso', 'naboo', 'Emperor’s Retreat']] },
  { id: 'black-epsilon', file: 'BlackEpsilon', n: 'Black Epsilon Squadron', fac: 'imperial', t: [['Hakasha Sireen', 'talus', 'Imperial Outpost'], ['Prisk Kith’Vys', 'talus', 'Imperial Outpost'], ['Haymir Rendundi', 'yavin4', 'Imperial base'], ['Insurgent', 'dantooine', 'Imperial Outpost']] },
];
const MASTER = {
  imperial: { who: 'Grand Admiral Nial Declann, Theed Palace on Naboo', q: ['destroy_master_imperial_1', 'destroy_master_imperial_2'], fac: 'Imperial' },
  rebel: { who: 'Admiral Willham Burke, Doaba Guerfel on Corellia', q: ['destroy_master_rebel_1', 'destroy_master_rebel_2'], fac: 'Rebel' },
};
const UNPAID = 'The credits are the ones set in the mission data. In the server files this was read from, nothing in the station’s script pays them out.';

/**
 * Work outside the squadrons. q: [name, [first legs], { alt }]; a run's later legs are followed.
 * own: each leg's own reward is paid (Corellia); otherwise the first leg's is, when the run is done.
 */
const JOBS = [
  { id: 'station-corellia', n: 'Corellia station: the Cloaks', p: 'corellia', req: 'CorSec Squadron', own: 1, lock: '3 hours’ wait for the Cloaks’ mail after the agent and after the codes', q: [['The merchant freighter', ['rescue_corellia_station_mission1_1']], ['The officer', ['recovery_corellia_station_mission2_1']], ['The agent', ['assassinate_corellia_station_mission3_1']], ['Undercover', ['delivery_no_pickup_corellia_station_mission4_1']], ['Stay with CorSec', ['escort_corellia_station_mission5b_1'], { alt: 1 }], ['Take the leader yourself', ['recovery_corellia_station_mission5a_1'], { alt: 1 }]], duty: ['destroy_duty_corellia_station_duty1', 'destroy_duty_corellia_station_duty4'] },
  { id: 'station-talus', n: 'Talus station: discreet deliveries and the Tusk Cat Run', p: 'talus', req: 'Smuggler with Underworld I', q: [['Discreet deliveries', ['delivery_talus_station_mission1_1']], ['Tusk Cat Run', ['delivery_talus_station_mission5_1']]] },
  { id: 'station-rori', n: 'Rori station: favors for the Rebels', p: 'rori', fac: 'rebel', req: 'Pilot tier 2 finished', note: UNPAID, q: [['The supply line', ['escort_rori_station_reb_storyquest_01_a']], ['Pirates and patrols', ['assassinate_rori_station_reb_storyquest_01_c']], ['The spy', ['assassinate_rori_station_reb_storyquest_01_f']]], duty: ['destroy_duty_rori_station_reb_destroy_duty_tier3', 'escort_duty_rori_station_reb_escort_duty_tier3'] },
  { id: 'station-rori-duty', n: 'Rori station: Imperial and RSF duties', p: 'rori', req: 'Imperial or RSF pilot, tier 2 finished', q: [], duty: ['destroy_duty_rori_station_imp_destroy_duty_tier3', 'escort_duty_rori_station_imp_escort_duty_tier3', 'destroy_duty_rori_station_rsf_destroy_duty_tier3', 'escort_duty_rori_station_rsf_escort_duty_tier3'] },
  { id: 'station-lok', n: 'Lok station: work for Nym', p: 'lok', req: 'Rebel or neutral pilot, tier 1 finished', note: UNPAID, q: [['Contention', ['recovery_stn_lok_nym_reb_tier2_1a']], ['Shelter from the storm', ['escort_stn_lok_nym_reb_tier2_2a']], ['Blessed obscurity', ['assassinate_stn_lok_nym_reb_tier2_3a']]], duty: ['destroy_duty_stn_lok_nym_reb_tier2_1', 'escort_duty_stn_lok_nym_reb_tier2_1'] },
  { id: 'station-endor', n: 'Endor station: Imperial work', p: 'endor', fac: 'imperial', req: 'Pilot tier 3 finished', note: UNPAID, q: [['Deliverance', ['rescue_stn_endor_irs_imp_tier3_1a']], ['Bring in the Fariso', ['escort_stn_endor_irs_imp_tier3_2a']], ['The grand tour', ['patrol_stn_endor_irs_imp_tier3_3a']]], duty: ['destroy_duty_stn_endor_irs_imp_tier4_1', 'escort_duty_stn_endor_irs_imp_tier4_1'] },
  { id: 'station-dathomir-imp', n: 'Dathomir station: the Rebel courier', p: 'dathomir', fac: 'imperial', req: 'Pilot tier 2 finished', note: UNPAID, q: [['The Rebel officer', ['recovery_dathomir_station_imp_storyquest_01_a']], ['His friends', ['assassinate_dathomir_station_imp_storyquest_01_b']], ['Black Sun', ['assassinate_dathomir_station_imp_storyquest_01_c']], ['The last pirate', ['assassinate_dathomir_station_imp_storyquest_01_e']]], duty: ['destroy_duty_dathomir_station_imp_destroy_duty_tier3', 'escort_duty_dathomir_station_imp_escort_duty_tier3'] },
  { id: 'station-dathomir-priv', n: 'Dathomir station: cargo for the privateers', p: 'dathomir', req: 'Neutral pilot, tier 2 finished', note: UNPAID, q: [['The cargo', ['delivery_dathomir_station_priv_storyquest_01_a']], ['The stolen cargo', ['recovery_dathomir_station_priv_storyquest_01_b']], ['The freighter', ['escort_dathomir_station_priv_storyquest_01_c']], ['The battlelord', ['assassinate_dathomir_station_priv_storyquest_01_d']]], duty: ['destroy_duty_dathomir_station_priv_destroy_duty_tier3', 'escort_duty_dathomir_station_priv_escort_duty_tier3'] },
  { id: 'station-dantooine', n: 'Dantooine station: the owner’s errands', p: 'dantooine', note: 'The repair run also lets the owner repair your ship fully.', q: [['Cargo from Corellia', ['delivery_no_pickup_stn_dantooine_owner_all_corelliapickup_tier2_1']], ['Cargo from Naboo', ['delivery_no_pickup_stn_dantooine_owner_all_naboodelivery_tier2_1']], ['Cargo from Tatooine', ['delivery_no_pickup_stn_dantooine_owner_all_tatooinedelivery_tier2_1']], ['Cargo from Lok', ['delivery_no_pickup_stan_dantooine_owner_all_lokdelivery_tier2_1']], ['Repair parts', ['delivery_no_pickup_stn_dantooine_owner_all_mircropickup_tier2_01']], ['The missing freighter', ['recovery_stn_dantooine_owner_all_repairmission_tier2_3']]], duty: ['destroy_duty_stn_dantooine_owner_all_raiderdestroy_tier2_1', 'escort_duty_stn_dantooine_owner_all_escortduty_tier2_1'] },
  { id: 'station-dantooine-smuggler', n: 'Dantooine station: the less than legal list', p: 'dantooine', req: 'Neutral pilot', q: [['The list', ['inspect_stn_dantooine_owner_smuggler_inspect01_tier2_1']]], duty: ['recovery_duty_stn_dantooine_owner_smuggler_recoveryduty_tier2_1'] },
  { id: 'station-dantooine-rebel', n: 'Dantooine station: the conscripted freighters', p: 'dantooine', note: 'Finishing it earns permission to land at the hidden Rebel base.', q: [['The freighters', ['recovery_stn_dantooine_owner_rebel_landing_tier2_1']]] },
  { id: 'station-yavin4', n: 'Yavin 4 station: the mining company and the Massassi', p: 'yavin4', q: [['The debris cult', ['inspect_stn_yavin4_company_all_opening_tier2_1']], ['The executive', ['recovery_stn_yavin4_company_all_opening_tier2_2']], ['The cult’s leader', ['assassinate_stn_yavin4_company_all_debrisassassinate_tier2_1']], ['The mining fleet', ['space_battle_stn_yavin4_company_all_massassi_tier2_1', 'patrol_stn_yavin4_company_all_massassi_tier2_3']], ['First lead', ['patrol_stn_yavin4_company_all_massassi_tier2_6'], { alt: 1 }], ['Second lead', ['patrol_stn_yavin4_company_all_massassi_tier2_8'], { alt: 1 }], ['Third lead (a dead end, unpaid)', ['patrol_stn_yavin4_company_all_massassi_tier2_11'], { alt: 1, free: 1 }], ['The Massassi leader', ['assassinate_stn_yavin4_company_all_massassi_tier2_11']]], duty: ['destroy_duty_stn_yavin4_company_all_debrisdestroy_tier2_1', 'escort_duty_stn_yavin4_company_all_freighterescort_tier2_1'] },
  { id: 'station-yavin4-smuggler', n: 'Yavin 4 station: the smuggler’s route', p: 'yavin4', req: 'Smuggler’s Alliance pilot', q: [['The goods', ['delivery_no_pickup_stn_yavin4_company_smuggler_tier2_1']]] },
  { id: 'station-yavin4-imperial', n: 'Yavin 4 station: Imperial work', p: 'yavin4', fac: 'imperial', req: 'Pilot', q: [['The illegal freighter', ['recovery_stn_yavin4_imp_imperial_tier2_1']], ['Polard Manfred', ['rescue_stn_yavin4_imp_imperial_tier2_2']]] },
  { id: 'station-tatooine-duty', n: 'Tatooine station: freighters for the Hutts', p: 'tatooine', req: 'Rebel or Smuggler’s Alliance pilot', q: [], duty: ['recovery_duty_tatooine_station_hutt_recovery_duty_tier1_1'] },
  { id: 'station-naboo-duty', n: 'Naboo station: Rebels over Lok', p: 'naboo', fac: 'imperial', req: 'Pilot', q: [], duty: ['destroy_duty_naboo_station_imperial_destroy_duty_tier2_1'] },
  { id: 'poi-ghost-tide', n: 'The Ghost Tide nebula', p: 'tatooine', g: 'Kelen Wordkal, Mos Eisley police captain', q: [['The ghost tides', ['patrol_poi_tatooine_general_1']], ['Black Sun hunt', ['inspect_poi_tatooine_general_2']], ['The BlackDawn', ['space_battle_poi_tatooine_general_3']]] },
  { id: 'poi-zyntaia', n: 'The Zynt’aia Order', p: 'tatooine', g: 'A’Lerris Verata, at the mining field', q: [['Earning trust', ['escort_poi_tatooine_general2_1']], ['The Awakened', ['destroy_poi_tatooine_general2_2']], ['Revenge', ['recovery_poi_tatooine_general2_3']]] },
  { id: 'poi-hutt-claims', n: 'The Hutt Claims', p: 'tatooine', g: 'Garett Erlskel, Hutt fixer', req: 'Neutral pilot in good standing with the Hutts', q: [['The attack codes', ['delivery_no_pickup_poi_tatooine_privateer_1']], ['The Valarians', ['patrol_poi_tatooine_privateer_2']], ['The notice', ['delivery_no_pickup_poi_tatooine_privateer_3']]] },
  { id: 'dathomir-wanted', n: 'Dathomir’s wanted list', p: 'dathomir', g: 'The bounty contract broker', at: 'Trade Outpost', req: 'Bounty hunter and pilot; the first three contracts cost 500 credits each', note: 'Turn down the last contract and the broker never deals with you again. Press him after the last payout and his mercenaries come after you.', q: [['Gutcher Gorai', ['assassinate_dath_bh_wanted_list_01']], ['Rae’Lux', ['assassinate_dath_bh_wanted_list_02']], ['The Bwar brothers', ['assassinate_dath_bh_wanted_list_03_a']], ['Juree La’Zar', ['assassinate_dath_bh_wanted_list_04'], { rw: ['1,000 credits'] }]] },
  { id: 'cssd7', n: 'CSSD-7’s core', p: 'tatooine', g: 'CSSD-7', at: 'Mos Eisley', pos: [3530, -4800], req: 'Pilot', q: [['The core', ['inspect_robot_sidequest']]] },
];

const ZONE = { light1: 'Kessel space', heavy1: 'Deep Space', yavin4: 'space over Yavin 4' };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const fmt = (n) => n.toLocaleString('en-US');
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const arr = (t) => (isTable(t) ? t.a : []);
const WORDS = { assassinate: 'Hunt down the target', destroy_surpriseattack: 'Fight off the ambush', escort: 'Escort the ship', delivery: 'Pick up and deliver the cargo', delivery_no_pickup: 'Deliver the cargo', recovery: 'Disable and capture the ship', rescue: 'Rescue the disabled ship', space_battle: 'Win the battle', inspect: 'Inspect the ship', patrol: 'Fly the patrol', survival: 'Survive the attack', destroy: 'Hunt down the ships' };

/** Every space mission in these scripts, with the tier heading it stands under */
function readMissions(files) {
  const out = new Map();
  for (const { file, text } of files) {
    const env = {};
    runLua(text, env);
    const marks = [...text.matchAll(/^\s*(?:--)?\s*Tier (\d)\b.*(?:--|Missions)|^(\w+)\s*=\s*Space\w+:new/gm)];
    let tier = 0;
    for (const m of marks) {
      if (m[1]) { tier = Number(m[1]); continue; }
      const v = env[m[2]];
      if (!isTable(v)) continue;
      const k = v.k;
      const rows = arr(k.itemReward).filter((x) => isTable(x) && x.k.item);
      // some species get their own version of an item; the one for everybody stands for them all
      const item = rows.find((x) => arr(x.k.species).map(Number).includes(-1)) || rows[0];
      const next = (type, name) => (typeof name === 'string' && name ? `${type}_${name}` : null);
      out.set(m[2], {
        id: m[2], file, tier, type: String(k.questType || ''), quest: String(k.questName || ''), zone: String(k.questZone || '').replace(/^space_/, ''), credits: num(k.creditReward), bonus: num(k.creditKillBonus), kills: num(k.killsRequired),
        item: item ? item.k.item : null, parent: next(k.parentQuestType, k.parentQuestName), next: next(k.sideQuestType, k.sideQuestName), lose: next(k.sideFailQuestType, k.sideFailQuestName),
      });
    }
  }
  return out;
}

function spaceLines({ files, at, rewards, report }) {
  const all = readMissions(files);
  const used = new Set();
  const say = (m) => {
    const raw = at(`@spacequest/${m.type}/${m.quest}:title`);
    const t = raw && raw.replace(/\\#\w+\s?/g, '').replace(/^\s*(?:Space [\w ]+|[\w ]+? system|[\w ]+?(?= ?: ?Duty))\s*:\s*/i, '').replace(/^duty(?: mission)?:\s*/i, '').replace(/\s*\bDuty$/i, '').replace(/\.$/, '').trim();
    const where = ZONE[m.zone] || 'space over ' + cap(m.zone);
    return `In ${where}: ${t || WORDS[m.type] || m.type}${m.kills > 1 ? ` (${m.kills} ships)` : ''}`;
  };
  // ship parts are named in a table of their own
  const part = (iff) => at(`@space/space_item:${/([^/]+)\.iff$/.exec(iff)[1]}_n`) || rewards.object(iff);
  const pay = (m) => [...(m.credits ? [fmt(m.credits) + ' credits'] : []), ...(m.item ? [part(m.item)] : [])];

  /** A run: its first leg, then whatever that leads to; the reward comes when the last leg is done */
  function run(heads, { own, free, rw } = {}) {
    const s = [];
    for (const head of heads) {
      const first = all.get(head);
      if (!first) { report.unknownQuests.push('space:' + head); continue; }
      const seen = new Set();
      for (let m = first; m && !seen.has(m.id); m = m.next && all.get(m.next)) {
        seen.add(m.id);
        used.add(m.id);
        s.push({ g: s.length + 1, t: say(m), space: 1, ...(own && pay(m).length ? { rw: pay(m) } : {}) });
        const lost = m.lose && m.lose !== m.next && all.get(m.lose);
        for (let x = lost; x && !seen.has(x.id); x = x.next && all.get(x.next)) { seen.add(x.id); used.add(x.id); s.push({ g: s.length + 1, t: 'Only if that fails. ' + say(x), space: 1 }); }
      }
    }
    const reward = rw || (heads.length && all.get(heads[0]) ? pay(all.get(heads[0])) : []);
    if (!own && !free && reward.length && s.length) s[s.length - 1].rw = reward;
    return s;
  }
  const duties = (ids, n) => {
    const s = ids.map((id) => all.get(id)).filter(Boolean).map((m) => {
      used.add(m.id);
      const each = m.type === 'destroy_duty' ? `${fmt(m.credits)} credits a kill, paid each round` : `${fmt(m.credits)} credits each time${m.bonus ? `, plus ${fmt(m.bonus)} a kill` : ''}`;
      return { g: 1, t: say(m), space: 1, rw: [each] };
    });
    return s.length ? [{ n, rep: 1, s }] : [];
  };

  const lines = [];
  for (const S of SQUADRONS) {
    const mine = [...all.values()].filter((m) => m.file.endsWith(S.file + 'SquadronScreenplay.lua') && !/_master_/.test(m.id));
    if (!mine.length) continue;
    const led = new Set(mine.flatMap((m) => [m.next, m.lose]).filter(Boolean));
    const q = [];
    S.t.forEach(([who, planet, place], i) => {
      const tier = mine.filter((m) => m.tier === i + 1);
      const main = tier.filter((m) => !/_duty$/.test(m.type) && !led.has(m.id) && !(m.parent && all.has(m.parent)));
      const w = `${who} (${place}${place.includes('Yavin 4') ? '' : ', ' + (planet === 'yavin4' ? 'Yavin 4' : cap(planet))})`;
      main.forEach((m, j) => q.push({ n: `Tier ${i + 1}, mission ${j + 1}`, w, s: run([m.id]) }));
      q.push({ n: `Tier ${i + 1} skills`, w, s: [{ g: 1, t: `Learn all four tier ${i + 1} pilot skills`, rw: [`Tier ${i + 1} pilot skills`] }] });
      q.push(...duties(tier.filter((m) => /_duty$/.test(m.type)).map((m) => m.id), `Tier ${i + 1} duty missions`).map((d) => ({ ...d, w })));
    });
    const sides = S.master === 'both' ? ['imperial', 'rebel'] : [S.master || S.fac];
    for (const side of sides) {
      const M = MASTER[side];
      const s = [];
      M.q.forEach((id, i) => {
        const m = all.get(id);
        if (!m) return;
        used.add(id);
        s.push({ g: i + 1, t: say(m), space: 1, rw: [...pay(m), i ? 'Ace helmet' : 'Ace jacket', `${i ? 400 : 200} ${M.fac} faction`, ...(i ? ['Master pilot skill'] : [])] });
      });
      q.push({ n: `Master pilot (${M.fac})`, w: M.who, ...(sides.length > 1 ? { alt: 1 } : {}), s });
    }
    lines.push({
      id: 'pilot-' + S.id, n: 'Pilot career: ' + S.n, p: S.t[0][1], src: 'classic', t: 'space', g: S.t[0][0], at: S.t[0][2], rep: 'partly', ...(S.fac ? { fac: S.fac } : {}), req: 'One squadron at a time',
      note: 'Finish a tier’s missions and learn its four skills before the next trainer takes you on. Where a trainer asks for pilot XP, a skill costs 7,500, 60,000, 200,000 or 1,000,000 for tiers 1 to 4. Only the duty missions can be repeated.', q,
    });
  }
  for (const { own, duty = [], q, ...J } of JOBS) {
    const quests = [...q.map(([n, heads, x = {}]) => ({ n, ...(x.alt ? { alt: 1 } : {}), s: run(heads, { own, ...x }) })), ...duties(duty, 'Duty missions')].filter((x) => x.s.length);
    if (!quests.length) continue;
    lines.push({ g: `${J.p === 'yavin4' ? 'Yavin 4' : cap(J.p)} space station`, at: 'In space', src: 'classic', t: 'space', rep: !q.length ? 'yes' : duty.length ? 'partly' : 'no', ...J, q: quests });
  }
  report.spaceLeft = [...all.keys()].filter((id) => !used.has(id) && !/_access_quest_|kash_station|_ep3_|sink_|darndroid|jabba_attack|bh_revenge/.test(id));
  return lines;
}

module.exports = { spaceLines, readMissions };
