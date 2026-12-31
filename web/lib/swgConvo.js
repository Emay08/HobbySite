/**
 * What the server's conversation scripts say about quests: who grants one, who says the word a quest
 * step is waiting for, and whether someone who has already finished a quest can take it again.
 *
 * A conversation is two files: a handler (getInitialScreen picks a greeting, runScreenHandlers does
 * things as a screen is shown) and a template (which reply leads to which screen).
 */
const { stripComments } = require('./swgLua');

const QUEST = '"((?:quest/)?[a-z0-9_]+)"';
const uniq = (l) => [...new Set(l)];

/** Handler files: Map(handler class → { file, functions: Map(name → body), gates: Map(reply → condition) }) */
function readHandlers(files) {
  const out = new Map();
  for (const { file, text } of files) {
    const clean = stripComments(text);
    const cls = /^(\w+)\s*=\s*conv_handler:new/m.exec(clean);
    if (!cls) continue;
    const consts = new Map([...clean.matchAll(/^local\s+(\w+)\s*=\s*"(\w+)"/gm)].map((m) => [m[1], m[2]]));
    const functions = new Map();
    for (const m of clean.matchAll(/^function\s+\w+[:.](\w+)\([^)]*\)([\s\S]*?)^end\b/gm)) {
      functions.set(m[1], m[2].replace(/\b(\w+)\b(?=\s*[,)])/g, (w) => (consts.has(w) ? `"${consts.get(w)}"` : w)));
    }
    const gates = new Map([...clean.matchAll(/\["(@conversation\/[^"]+)"\]\s*=\s*"(\w+)"/g)].map((m) => [m[1], m[2]]));
    out.set(cls[1], { cls: cls[1], file, functions, gates });
  }
  return out;
}

/** Template files: Map(handler class → { template, screens: Map(id → [[reply, screen id], …]) }) */
function readTemplates(files) {
  const out = new Map();
  for (const { text } of files) {
    const clean = stripComments(text);
    const t = /^(\w+)\s*=\s*ConvoTemplate:new\s*\{([\s\S]*?)\n\}/m.exec(clean);
    const cls = t && /luaClassHandler\s*=\s*"(\w+)"/.exec(t[2]);
    if (!cls) continue;
    const screens = new Map();
    for (const m of clean.matchAll(/ConvoScreen:new\s*\{([\s\S]*?)\n\}/g)) {
      const id = /\bid\s*=\s*"([^"]+)"/.exec(m[1]);
      if (id) screens.set(id[1], [...m[1].matchAll(/\{\s*"([^"]*)"\s*,\s*"([^"]*)"\s*\}/g)].map((o) => [o[1], o[2]]));
    }
    out.set(cls[1], { template: t[1], screens });
  }
  return out;
}

/** A body with the handler's own functions written out in place */
function expand(h, body, depth = 3) {
  if (!depth) return body;
  return body.replace(/self:(\w+)\([^()]*\)/g, (all, fn) => (h.functions.has(fn) && fn !== 'getInitialScreen' ? `(${expand(h, h.functions.get(fn), depth - 1)})` : all));
}

const grantsIn = (text) => uniq([...text.matchAll(new RegExp('grantQuest\\(\\s*\\w+\\s*,\\s*' + QUEST, 'g'))].map((m) => m[1].replace(/^quest\//, '')));
const signalsIn = (text) => uniq([...text.matchAll(/advanceSignal\(\s*\w+\s*,\s*"([^"]+)"/g)].map((m) => m[1]));
const spaceIn = (text) => uniq([...text.matchAll(/\b([a-z][a-z0-9_]*):startQuest\(/g)].map((m) => m[1]).filter((x) => x !== 'self'));

/** What each screen does as it is shown: [{ id, body }] with functions written out, and forks to other screens */
function screenActions(h) {
  const run = h.functions.get('runScreenHandlers') || '';
  const out = [];
  for (const part of run.split(/\n\t(?=if \()/)) {
    const ids = [...part.matchAll(/\bid\s*==\s*"([^"]+)"/g)].map((m) => m[1]);
    if (!ids.length) continue;
    const body = expand(h, part);
    for (const id of ids) out.push({ id, body, goes: [...body.matchAll(/getScreen\("([^"]+)"\)/g)].map((m) => m[1]) });
  }
  return out;
}

const saysComplete = (cond, quest) => {
  const at = [...cond.matchAll(new RegExp('(not\\s+)?(?:\\w+[:.])?(?:isQuestComplete|isQuestActiveOrComplete)\\(\\s*\\w+\\s*,\\s*"' + quest + '"', 'g'))];
  return at.length ? !at[at.length - 1][1] : null; // true: asks for finished, false: asks for not finished
};

/** Greetings in order: [{ cond, screen }], the last one without a condition */
function greetings(h) {
  const body = h.functions.get('getInitialScreen') || '';
  const out = [];
  const re = /if\s*\(((?:[^\n])*)\)\s*then\s*\n\s*return\s+\w+:getScreen\("([^"]+)"\)|return\s+\w+:getScreen\("([^"]+)"\)/g;
  for (const m of body.matchAll(re)) out.push(m[2] ? { cond: expand(h, m[1]), screen: m[2] } : { cond: '', screen: m[3] });
  return out;
}

/**
 * Can someone who has finished the quest be given it again by this conversation?
 * true / false, or null when the conversation doesn't grant it at all.
 */
function grantsAgain(h, tpl, quest) {
  const actions = screenActions(h);
  const granting = new Set(actions.filter((a) => grantsIn(a.body).includes(quest)).map((a) => a.id));
  if (!granting.size || !tpl) return null;
  const greet = greetings(h);
  const start = greet.find((g) => g.cond && saysComplete(g.cond, quest)) || greet.find((g) => !g.cond);
  if (!start) return null;
  const seen = new Set();
  const todo = [start.screen];
  while (todo.length) {
    const id = todo.pop();
    if (seen.has(id)) continue;
    seen.add(id);
    if (granting.has(id)) return true;
    for (const [reply, to] of tpl.screens.get(id) || []) {
      const gate = h.gates.get(reply);
      if (gate) {
        const cond = expand(h, h.functions.get(gate) || '');
        if (/"gm"|isStaff|isGm/.test(gate + cond) || saysComplete(cond, quest) === false || /^not/i.test(gate) && saysComplete(cond, quest)) continue;
      }
      if (to) todo.push(to);
    }
    for (const a of actions) if (a.id === id) todo.push(...a.goes);
  }
  return false;
}

module.exports = { readHandlers, readTemplates, expand, grantsIn, signalsIn, spaceIn, grantsAgain };
