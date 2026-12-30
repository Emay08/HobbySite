/**
 * Reads the server's Lua *data* files (loot items, loot groups, mobiles, weapon templates, lairs):
 * assignments of tables, `Something:new { … }`, `merge(a, b)` and the add…Template(…) calls.
 * It is not a Lua interpreter: functions and control flow are skipped.
 *
 * Tables become { a: [positional values], k: { named values } }. Names that aren't defined in the
 * file set (KINETIC, AGGRESSIVE…) become { sym: ['KINETIC'] }, and `A + B` joins them.
 */

const TOKEN = /\s+|--\[\[[\s\S]*?\]\]|--[^\n]*|\[\[[\s\S]*?\]\]|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|0[xX][0-9a-fA-F]+|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[A-Za-z_]\w*|\.\.\.|\.\.|[=~<>]=|./g;

function tokenize(text) {
  const out = [];
  for (const m of text.matchAll(TOKEN)) {
    const t = m[0];
    if (/^\s/.test(t) || t.startsWith('--')) continue;
    out.push(t);
  }
  return out;
}

const isName = (t) => t !== undefined && /^[A-Za-z_]\w*$/.test(t);
const KEYWORDS = new Set(['function', 'if', 'for', 'while', 'repeat', 'return', 'end', 'local', 'then', 'do', 'else', 'elseif', 'until', 'break', 'and', 'or', 'not']);
const table = (a = [], k = {}) => ({ a, k });
const isTable = (v) => !!v && typeof v === 'object' && Array.isArray(v.a);

function unquote(t) {
  if (t.startsWith('[[')) return t.slice(2, -2);
  return t.slice(1, -1).replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
}

class Parser {
  constructor(text, env) {
    this.t = tokenize(text);
    this.i = 0;
    this.env = env;
  }
  peek(n = 0) { return this.t[this.i + n]; }
  next() { return this.t[this.i++]; }
  expect(tok) {
    const t = this.next();
    if (t !== tok) throw new Error(`expected ${tok}, found ${t}`);
  }

  expr() {
    let v = this.unary();
    for (;;) {
      const op = this.peek();
      if (op !== '+' && op !== '-' && op !== '*' && op !== '/' && op !== '..') return v;
      this.next();
      const r = this.unary();
      if (typeof v === 'number' && typeof r === 'number' && op !== '..') v = op === '+' ? v + r : op === '-' ? v - r : op === '*' ? v * r : v / r;
      else if (op === '..') v = String(v) + String(r);
      else if (op === '+') v = { sym: [...syms(v), ...syms(r)] };
      else throw new Error('unsupported operator ' + op);
    }
  }
  unary() {
    if (this.peek() === '-') {
      this.next();
      const v = this.unary();
      return typeof v === 'number' ? -v : v;
    }
    return this.postfix(this.primary());
  }
  primary() {
    const t = this.next();
    if (t === undefined) throw new Error('unexpected end');
    if (t === '{') return this.tableBody();
    if (t === '(') {
      const v = this.expr();
      this.expect(')');
      return v;
    }
    if (t[0] === '"' || t[0] === "'" || t.startsWith('[[')) return unquote(t);
    if (/^[\d.]/.test(t)) return Number(t);
    if (t === 'true') return true;
    if (t === 'false') return false;
    if (t === 'nil') return null;
    if (isName(t) && !KEYWORDS.has(t)) return { ref: t };
    throw new Error('unexpected ' + t);
  }
  postfix(v) {
    for (;;) {
      const t = this.peek();
      if (t === '.' && v && v.ref) {
        this.next();
        v = { ref: v.ref + '.' + this.next() };
      } else if (t === ':' && v && v.ref) {
        this.next();
        const method = this.next();
        const args = this.args();
        if (method === 'new') v = this.inherit(v.ref, args[0]);
        else v = { call: v.ref + ':' + method, args };
      } else if ((t === '(' || t === '{' || (t && t[0] === '"')) && v && v.ref) {
        const args = this.args();
        if (v.ref === 'merge') v = table(args.flatMap((x) => (isTable(x) ? x.a : [])));
        else if (v.ref === 'deepcopy') v = args[0];
        else v = { call: v.ref, args };
      } else break;
    }
    return this.resolve(v);
  }
  resolve(v) {
    if (!v || !v.ref) return v;
    if (Object.prototype.hasOwnProperty.call(this.env, v.ref)) return this.env[v.ref];
    return { sym: [v.ref] };
  }
  inherit(base, own) {
    const b = this.env[base];
    if (!isTable(own)) own = table();
    return isTable(b) ? table(own.a, { ...b.k, ...own.k }) : own;
  }
  args() {
    const t = this.peek();
    if (t === '{') { this.next(); return [this.tableBody()]; }
    if (t !== '(') return [unquote(this.next())];
    this.next();
    const out = [];
    while (this.peek() !== ')') {
      out.push(this.expr());
      if (this.peek() === ',') this.next();
      else break;
    }
    this.expect(')');
    return out;
  }
  tableBody() {
    const out = table();
    while (this.peek() !== '}') {
      if (this.peek() === '[') {
        this.next();
        const key = this.expr();
        this.expect(']');
        this.expect('=');
        out.k[typeof key === 'object' && key ? (key.sym || ['?']).join('+') : String(key)] = this.expr();
      } else if (isName(this.peek()) && this.peek(1) === '=') {
        const key = this.next();
        this.next();
        out.k[key] = this.expr();
      } else out.a.push(this.expr());
      if (this.peek() === ',' || this.peek() === ';') this.next();
      else if (this.peek() !== '}') throw new Error(`expected , or } in table, found ${this.peek()}`);
    }
    this.next();
    return out;
  }
}

/** Names behind a flag value: `AGGRESSIVE + ATTACKABLE` → ['AGGRESSIVE', 'ATTACKABLE'] */
const syms = (v) => (v && v.sym ? v.sym : []);
const sym = (v) => syms(v)[0] || null;

/**
 * Runs a data file: assignments go into env, calls go to onCall(name, args). Returns the number of
 * statements that couldn't be read (they are skipped).
 */
function runLua(text, env, onCall) {
  const p = new Parser(text, env);
  let failed = 0;
  while (p.i < p.t.length) {
    const start = p.i;
    try {
      if (p.peek() === 'local') p.next();
      if (p.peek() === 'function') { skipBlock(p); continue; }
      if (!isName(p.peek()) || KEYWORDS.has(p.peek())) { p.next(); continue; }
      if (p.peek(1) === '=') {
        const name = p.next();
        p.next();
        env[name] = p.expr();
      } else {
        const v = p.expr();
        if (v && v.call && onCall) onCall(v.call, v.args);
      }
    } catch {
      failed++;
      p.i = Math.max(p.i, start + 1);
      // carry on at the next thing that looks like a statement
      while (p.i < p.t.length && !(isName(p.peek()) && !KEYWORDS.has(p.peek()) && (p.peek(1) === '=' || p.peek(1) === '(' || p.peek(1) === ':') && p.peek(-1) !== ',' && p.peek(-1) !== '{')) p.i++;
    }
  }
  return failed;
}

function skipBlock(p) {
  let depth = 0;
  do {
    const t = p.next();
    if (t === 'function' || t === 'if' || t === 'do' || t === 'repeat') depth++;
    else if (t === 'end' || t === 'until') depth--;
  } while (depth > 0 && p.i < p.t.length);
}

/** Evaluates one table literal starting at text[from] === '{'. */
function readTableAt(text, from, env = {}) {
  const p = new Parser(text.slice(from), env);
  return p.unary();
}

const stripComments = (s) => s.replace(/--\[\[[\s\S]*?\]\]/g, '').replace(/--[^\n]*/g, '');

module.exports = { runLua, readTableAt, isTable, syms, sym, stripComments };
