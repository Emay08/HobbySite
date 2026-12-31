#!/usr/bin/env node
/**
 * Rebuild data/swg-quests.json (the SWG Quests page) from the server source and the client's quest tables.
 *
 *   node scripts/swg-import-quests.js "C:\SWG\NFS source\swgnfs-nfs_unstable" [quest_tables.zip]
 *
 * The first folder is the server source, as for swg-import-ground.js. The quest tables and their
 * in-game names and journal text come straight from the installed game's .tre archives, so nothing
 * needs extracting first. The zip is only for running without the game: it holds the client's
 * datatables/questtask/… files; without a second path, quest_tables/quest_tables.zip is looked for
 * next to the source folder. Nothing in the source or the game is changed.
 *
 *   --custom "<folder>"  the custom scripts, when they aren't next to the source
 *   --game "<folder>"    the installed game, for in-game names (default: C:\Program Files\SWGNFS)
 *   --out "<file>"       write somewhere else
 */
const fs = require('fs');
const path = require('path');
const { findScripts, findCustom, readZip, readStrings } = require('../lib/swgGround');
const { gameNames } = require('../lib/swgTre');
const { importQuests } = require('../lib/swgQuests');

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? null : args.splice(i, 2)[1];
};
const gameArg = option('--game');
const customArg = option('--custom');
const outArg = option('--out');
const [start, tablesArg] = args;
const root = start && findScripts(path.resolve(start));
if (!root) {
  console.error(start ? 'No MMOCoreORB/bin/scripts folder found in ' + start : 'Usage: node scripts/swg-import-quests.js <server source folder> [quest_tables.zip]');
  process.exit(1);
}
const custom = customArg ? path.resolve(customArg) : findCustom(root);

function findTables() {
  for (let dir = path.resolve(start), n = 0; n < 6; n++, dir = path.dirname(dir)) {
    const f = path.join(dir, 'quest_tables', 'quest_tables.zip');
    if (fs.existsSync(f)) return f;
  }
  return null;
}
const zipFile = tablesArg ? path.resolve(tablesArg) : findTables();
if (!custom) stop('No custom scripts folder found: give it with --custom "<folder>".');
function stop(why) {
  console.error(why);
  console.error('Without it the Kashyyyk and Mustafar quests would be missing, so the data file was left as it was.');
  process.exit(1);
}
console.log('Scripts:        ' + root);
console.log('Custom scripts: ' + custom);

const zip = path.join(root, '..', '..', 'doc', 'insert_strings.zip');
const strings = fs.existsSync(zip) ? readStrings(readZip(zip).map((f) => f.text).join('\n')) : new Map();
const gameDir = [gameArg, process.env.ProgramW6432 && path.join(process.env.ProgramW6432, 'SWGNFS'), 'C:\\Program Files\\SWGNFS'].find((d) => d && fs.existsSync(d));
let game = null;
if (gameDir) {
  try {
    game = gameNames(gameDir);
    for (const [t, keys] of game.strings) strings.set(t, new Map([...(strings.get(t) || []), ...keys]));
  } catch (e) {
    console.log('Could not read the game files: ' + e.message);
  }
}
console.log('Game names:     ' + (game ? gameDir : 'not used — give the game folder with --game "<folder>"'));

const gameTables = game ? game.questTables() : [];
if (!zipFile && !gameTables.length) stop('No quest tables found: give the game folder with --game "<folder>", or quest_tables.zip as the second argument.');
console.log('Quest tables:   ' + [gameTables.length && `${gameTables.length} in the game files`, zipFile].filter(Boolean).join(', and '));

const dataDir = path.join(__dirname, '..', 'data');
const groundFile = path.join(dataDir, 'swg-ground.json');
const ground = fs.existsSync(groundFile) ? JSON.parse(fs.readFileSync(groundFile, 'utf8')) : null;
const { data, report } = importQuests({ root, custom, tables: { files: gameTables, zip: zipFile }, strings, objectName: game && game.objectName, ground });
if (game) game.close();
if (!data.lines.length) {
  console.error('Nothing found: data file left as it was.');
  process.exit(1);
}
const out = outArg ? path.resolve(outArg) : path.join(dataDir, 'swg-quests.json');
fs.writeFileSync(out, JSON.stringify({ source: 'SWGNFS', generatedAt: new Date().toISOString(), ...data }) + '\n');
console.log(`${data.lines.length} quest lines, ${data.lines.reduce((n, l) => n + l.q.reduce((k, q) => k + q.s.length, 0), 0)} steps → ${path.relative(process.cwd(), out)} (${Math.round(fs.statSync(out).size / 1000)} kB)`);
console.log(`${report.cut} quest tables aren't run by the custom scripts: cut quests, or base-game ones that lib/swgQuestScripted.js covers`);
const some = (name, l) => { if (l.length) console.log(`${l.length} ${name}: ${l.slice(0, 12).join(', ')}${l.length > 12 ? ' …' : ''}`); };
some('live quests aren’t in any line (add them to lib/swgQuestLines.js)', report.unplaced);
some('quests in lib/swgQuestLines.js aren’t live any more', report.unknownQuests);
some('lines have no known quest giver', report.noGiver);
some('steps nothing describes (add them to lib/swgQuestText.js)', report.silent);
some('screenplays couldn’t be read', report.unreadParks);
some('space missions aren’t in any line (add them to lib/swgSpace.js)', report.spaceLeft);
