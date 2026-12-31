#!/usr/bin/env node
/**
 * Rebuild data/swg-ground.json (the SWG Loot page: ground loot, mobs, containers, rewards) from the
 * server source.
 *
 *   node scripts/swg-import-ground.js "C:\SWG\NFS source\swgnfs-nfs_unstable" [custom scripts folder]
 *
 * The folder can be the source folder or bin/scripts itself. Custom scripts are read from
 * bin/scripts/custom_scripts, or from a "…CustomScripts…" folder next to the source.
 * Nothing in the source is changed.
 *
 *   --game "<folder>"    the installed game, for in-game names (default: C:\Program Files\SWGNFS)
 *   --public "<label>"   instead write data/swg-ground-public.json, the list of what exists in public
 *                        SWGEmu, from a Core3 source folder (used to flag NFS-only content)
 *   --source "<label>"   what to call this source on the page (default "SWGNFS")
 */
const fs = require('fs');
const path = require('path');
const { importGround, findScripts, findCustom, readZip, readStrings } = require('../lib/swgGround');
const { gameNames } = require('../lib/swgTre');

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i < 0 ? null : args.splice(i, 2)[1];
};
const gameArg = option('--game');
const publicLabel = option('--public');
const label = option('--source') || publicLabel || 'SWGNFS';
const [start, customArg] = args;
if (!start) {
  console.error('Usage: node scripts/swg-import-ground.js <server source folder> [custom scripts folder]');
  process.exit(1);
}
const root = findScripts(path.resolve(start));
if (!root) {
  console.error('No MMOCoreORB/bin/scripts folder (with loot and mobile in it) found in ' + start);
  process.exit(1);
}
const custom = publicLabel ? null : customArg ? path.resolve(customArg) : findCustom(root);
console.log('Scripts:        ' + root);
console.log('Custom scripts: ' + (custom || 'none found — NFS custom content will be missing'));

const zip = path.join(root, '..', '..', 'doc', 'insert_strings.zip');
let strings = fs.existsSync(zip) ? readStrings(readZip(zip).map((f) => f.text).join('\n')) : null;

// the installed game knows the names players see; the zip fills any gaps
const gameDir = publicLabel ? null : [gameArg, process.env.ProgramW6432 && path.join(process.env.ProgramW6432, 'SWGNFS'), 'C:\\Program Files\\SWGNFS'].find((d) => d && fs.existsSync(d));
let game = null;
if (gameDir) {
  try {
    game = gameNames(gameDir);
    for (const [table, keys] of game.strings) strings = (strings || new Map()).set(table, new Map([...((strings && strings.get(table)) || []), ...keys]));
    for (const p of game.problems) console.log('  ' + p);
  } catch (e) {
    console.log('Could not read the game files: ' + e.message);
  }
}
console.log('Game names:     ' + (game ? `${gameDir} (${game.archives.length} archives, ${game.strings.size} string tables)` : 'not used' + (publicLabel ? '' : ' — give the game folder with --game "<folder>"')));
if (!strings) console.log('No name tables found: names are made from the script ids.');

const dataDir = path.join(__dirname, '..', 'data');
const publicFile = path.join(dataDir, 'swg-ground-public.json');
const publicList = !publicLabel && fs.existsSync(publicFile) ? JSON.parse(fs.readFileSync(publicFile, 'utf8')) : null;

const { data, report } = importGround({ root, custom, strings, objectName: game && game.objectName, publicList, log: (m) => console.log('  ' + m) });
if (game) game.close();
if (!data.items.length || !data.sources.length) {
  console.error('Nothing found: data file left as it was.');
  process.exit(1);
}

const generatedAt = new Date().toISOString();
let out;
if (publicLabel) {
  out = publicFile;
  fs.writeFileSync(out, JSON.stringify({ source: label, generatedAt, items: data.items.map((i) => i.id), sources: data.sources.map((s) => s.id) }) + '\n');
} else {
  out = path.join(dataDir, 'swg-ground.json');
  fs.writeFileSync(out, JSON.stringify({ source: label, generatedAt, ...data }) + '\n');
}
const count = (k) => data.sources.filter((s) => s.k === k).length;
console.log(`${data.items.length} items, ${count('mob')} mobs, ${count('container')} containers, ${count('quest')} quest and script rewards → ${path.relative(process.cwd(), out)} (${(fs.statSync(out).size / 1e6).toFixed(1)} MB)`);
const some = (name, list) => { if (list.length) console.log(`${list.length} ${name}: ${list.slice(0, 8).join(', ')}${list.length > 8 ? ' …' : ''}`); };
if (publicList) console.log(`${data.items.filter((i) => i.nfs).length} items and ${data.sources.filter((s) => s.nfs).length} sources are NFS-only`);
if (report.unreadable) console.log(`${report.unreadable} statements couldn't be read`);
some('files listed but missing', report.missingFiles);
some('items named in loot groups that don’t exist', report.missingItems);
some('object templates not found', report.missingObjects);
some('loot items with no source found', report.unused);
some('names not in the game files, made from the script id instead', report.madeUp);
console.log(`${report.noPlanet} sources have no known planet`);
