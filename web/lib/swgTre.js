/**
 * Reads names out of the installed game: the .tre archives, the string tables (.stf) in them, and
 * the object templates (.iff) that say which string an object is called by.
 * Only the parts needed are read from disk, and nothing is ever written.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

/** One archive: Map(file name → { offset, size, packed, zip }) */
function readIndex(fd) {
  const at = (pos, len) => { const b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, pos); return b; };
  const h = at(0, 36);
  const magic = h.toString('latin1', 0, 8);
  if (magic !== 'EERT5000' && magic !== 'EERT4000') throw new Error('not a .tre archive (' + JSON.stringify(magic) + ')');
  const [count, tocAt, tocZip, tocSize, namesZip, namesSize, namesFull] = [8, 12, 16, 20, 24, 28, 32].map((o) => h.readUInt32LE(o));
  const unpack = (b, zip) => (zip === 2 ? zlib.inflateSync(b) : b);
  const toc = unpack(at(tocAt, tocZip === 2 ? tocSize : count * 24), tocZip);
  const names = unpack(at(tocAt + (tocZip === 2 ? tocSize : count * 24), namesZip === 2 ? namesSize : namesFull), namesZip);
  const files = new Map();
  for (let i = 0; i < count; i++) {
    const r = i * 24;
    const n = toc.readUInt32LE(r + 20);
    files.set(names.toString('latin1', n, names.indexOf(0, n)).toLowerCase(), {
      size: toc.readUInt32LE(r + 4), offset: toc.readUInt32LE(r + 8), zip: toc.readUInt32LE(r + 12), packed: toc.readUInt32LE(r + 16),
    });
  }
  return files;
}

/** The archives in the order the client searches them (searchTree_SKU_PRIORITY, highest first) */
function searchOrder(dir) {
  const cfg = fs.readdirSync(dir).filter((f) => /live\.cfg$/i.test(f)).map((f) => fs.readFileSync(path.join(dir, f), 'latin1')).join('\n');
  const list = [...cfg.matchAll(/^\s*searchTree_\d+_(\d+)\s*=\s*(\S+\.tre)/gim)].map((m, i) => ({ p: Number(m[1]), i, file: m[2] }));
  return [...new Set(list.sort((a, b) => b.p - a.p || a.i - b.i).map((x) => x.file))];
}

/** The game's files, as the client sees them: { has(name), read(name), names(regexp), archives, close() } */
function openGame(dir) {
  const index = new Map();
  const fds = [];
  const archives = [];
  const problems = [];
  for (const f of searchOrder(dir)) {
    const full = path.join(dir, f);
    if (!fs.existsSync(full)) continue;
    const fd = fs.openSync(full, 'r');
    fds.push(fd);
    let files;
    try { files = readIndex(fd); } catch (e) { problems.push(`${f}: ${e.message}`); continue; }
    archives.push(f);
    for (const [name, e] of files) if (!index.has(name)) index.set(name, { ...e, fd });
  }
  return {
    archives,
    problems,
    has: (name) => index.has(name),
    names: (re) => [...index.keys()].filter((n) => re.test(n)),
    read(name) {
      const e = index.get(name);
      if (!e || !e.size) return null; // size 0 = deleted by a later archive
      const b = Buffer.alloc(e.zip ? e.packed : e.size);
      fs.readSync(e.fd, b, 0, b.length, e.offset);
      return e.zip === 2 ? zlib.inflateSync(b) : b;
    },
    close: () => fds.forEach((fd) => fs.closeSync(fd)),
  };
}

/** A string table: Map(key → text), keys in lower case */
function readStf(b) {
  if (b.length < 13 || b.readUInt32LE(0) !== 0xabcd) return new Map();
  const count = b.readUInt32LE(9);
  let p = 13;
  const text = new Map();
  for (let i = 0; i < count; i++) {
    const id = b.readUInt32LE(p);
    const len = b.readUInt32LE(p + 8); // after the source crc
    text.set(id, b.toString('utf16le', p + 12, p + 12 + len * 2));
    p += 12 + len * 2;
  }
  const out = new Map();
  for (let i = 0; i < count && p < b.length; i++) {
    const id = b.readUInt32LE(p);
    const len = b.readUInt32LE(p + 4);
    if (text.has(id)) out.set(b.toString('latin1', p + 8, p + 8 + len).toLowerCase(), text.get(id));
    p += 8 + len;
  }
  return out;
}

/** What an object template says about its name: { name: '@table:key' | null, parent: iff | null } */
function readObjectName(b) {
  const out = { name: null, parent: null };
  const cstr = (p) => { const e = b.indexOf(0, p); return [b.toString('latin1', p, e), e + 1]; };
  const d = b.indexOf('DERVXXXX', 0, 'latin1');
  if (d >= 0) out.parent = cstr(d + 12)[0].toLowerCase();
  // chunk data "objectName\0", then: 1 = set here, 1 + table\0, 1 + key\0
  const at = b.indexOf('objectName\0', 0, 'latin1');
  if (at >= 0) {
    let p = at + 11;
    if (b[p] === 1 && b[p + 1] === 1) {
      const [table, q] = cstr(p + 2);
      if (b[q] === 1) out.name = `@${table}:${cstr(q + 1)[0]}`;
    }
  }
  return out;
}

/**
 * Names from the installed game.
 * strings: Map(table → Map(key → text)); objectName(iff): '@table:key' of a shared object template
 */
function gameNames(dir) {
  const game = openGame(dir);
  const strings = new Map();
  for (const f of game.names(/^string\/en\/.+\.stf$/)) {
    const b = game.read(f);
    if (b) strings.set(f.slice(10, -4), readStf(b));
  }
  const cache = new Map();
  const objectName = (iff, depth = 0) => {
    if (cache.has(iff)) return cache.get(iff);
    let v = null;
    const b = depth < 12 && game.has(iff) ? game.read(iff) : null;
    if (b) {
      const o = readObjectName(b);
      v = o.name && !/:$/.test(o.name) ? o.name : o.parent ? objectName(o.parent, depth + 1) : null;
    }
    cache.set(iff, v);
    return v;
  };
  // the task list of every quest, for swg-import-quests.js: [{ name, data }]
  const questTables = () => game.names(/^datatables\/questtask\/quest\/[^/]+\.iff$/).map((name) => ({ name, data: game.read(name) })).filter((f) => f.data);
  return { strings, objectName, questTables, archives: game.archives, problems: game.problems, close: game.close };
}

module.exports = { openGame, gameNames, readStf, readObjectName, searchOrder };
