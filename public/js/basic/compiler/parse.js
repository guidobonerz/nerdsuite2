// parse.js - the parser of the BASIC compiler: a tokenized Commodore BASIC V2 program (the bytes of
// basic.js, as the C64 keeps it) becomes a tree of lines, statements and expressions. The compiler
// (compile.js) makes 6502 code of the tree.
//
// Program: { lines: [{ number, src, stmts }] }
// Statements (t): let, print, input, get, if, goto, gosub, return, on, for, next, poke, sys, wait, end,
//   stop, rem, data, read, restore, dim, def, clr, run, open, close, cmd
// Expressions (t): num { v }, str { bytes }, var { name, type }, idx { name, type, args }, bin { op, l, r },
//   un { op, e }, fn { name, args }, call { name, arg } (DEF FN)
// Types: 'f' float, 'i' integer (A%), 's' string (A$)

const T = {
  END: 0x80, FOR: 0x81, NEXT: 0x82, DATA: 0x83, INPUTH: 0x84, INPUT: 0x85, DIM: 0x86, READ: 0x87, LET: 0x88, GOTO: 0x89, RUN: 0x8a,
  IF: 0x8b, RESTORE: 0x8c, GOSUB: 0x8d, RETURN: 0x8e, REM: 0x8f, STOP: 0x90, ON: 0x91, WAIT: 0x92, LOAD: 0x93, SAVE: 0x94, VERIFY: 0x95,
  DEF: 0x96, POKE: 0x97, PRINTH: 0x98, PRINT: 0x99, CONT: 0x9a, LIST: 0x9b, CLR: 0x9c, CMD: 0x9d, SYS: 0x9e, OPEN: 0x9f, CLOSE: 0xa0,
  GET: 0xa1, NEW: 0xa2, TAB: 0xa3, TO: 0xa4, FN: 0xa5, SPC: 0xa6, THEN: 0xa7, NOT: 0xa8, STEP: 0xa9, PLUS: 0xaa, MINUS: 0xab, MUL: 0xac,
  DIV: 0xad, POW: 0xae, AND: 0xaf, OR: 0xb0, GT: 0xb1, EQ: 0xb2, LT: 0xb3, SGN: 0xb4, INT: 0xb5, ABS: 0xb6, USR: 0xb7, FRE: 0xb8, POS: 0xb9,
  SQR: 0xba, RND: 0xbb, LOG: 0xbc, EXP: 0xbd, COS: 0xbe, SIN: 0xbf, TAN: 0xc0, ATN: 0xc1, PEEK: 0xc2, LEN: 0xc3, STRS: 0xc4, VAL: 0xc5,
  ASC: 0xc6, CHRS: 0xc7, LEFTS: 0xc8, RIGHTS: 0xc9, MIDS: 0xca, GO: 0xcb, PI: 0xff,
};
export { T as TOKENS };

// the functions: token -> { name, type of the result ('f', 'i', 's', or 'n': that of the argument), the types
// of the arguments ('n' numeric, 's' string, '?' optional numeric) }
const FUNCTIONS = {
  [T.SGN]: { name: 'sgn', type: 'n', args: ['n'] }, [T.INT]: { name: 'int', type: 'n', args: ['n'] }, [T.ABS]: { name: 'abs', type: 'n', args: ['n'] },
  [T.USR]: { name: 'usr', type: 'f', args: ['n'] }, [T.FRE]: { name: 'fre', type: 'i', args: ['n'] }, [T.POS]: { name: 'pos', type: 'i', args: ['n'] },
  [T.SQR]: { name: 'sqr', type: 'f', args: ['n'] }, [T.RND]: { name: 'rnd', type: 'f', args: ['n'] }, [T.LOG]: { name: 'log', type: 'f', args: ['n'] },
  [T.EXP]: { name: 'exp', type: 'f', args: ['n'] }, [T.COS]: { name: 'cos', type: 'f', args: ['n'] }, [T.SIN]: { name: 'sin', type: 'f', args: ['n'] },
  [T.TAN]: { name: 'tan', type: 'f', args: ['n'] }, [T.ATN]: { name: 'atn', type: 'f', args: ['n'] }, [T.PEEK]: { name: 'peek', type: 'i', args: ['n'] },
  [T.LEN]: { name: 'len', type: 'i', args: ['s'] }, [T.STRS]: { name: 'str$', type: 's', args: ['n'] }, [T.VAL]: { name: 'val', type: 'f', args: ['s'] },
  [T.ASC]: { name: 'asc', type: 'i', args: ['s'] }, [T.CHRS]: { name: 'chr$', type: 's', args: ['n'] },
  [T.LEFTS]: { name: 'left$', type: 's', args: ['s', 'n'] }, [T.RIGHTS]: { name: 'right$', type: 's', args: ['s', 'n'] },
  [T.MIDS]: { name: 'mid$', type: 's', args: ['s', 'n', '?'] },
};

export class ParseError extends Error {
  constructor(msg, line) { super(msg); this.basicLine = line; }
}

const isDigit = c => c >= 0x30 && c <= 0x39;
const isLetter = c => c >= 0x41 && c <= 0x5a;
const isAlnum = c => isDigit(c) || isLetter(c);
const ch = s => s.charCodeAt(0);

// the type of an expression: 's' string, 'i' integer, 'f' float
export function typeOf(e) {
  switch (e.t) {
    case 'num': return e.int ? 'i' : 'f';
    case 'str': return 's';
    case 'var': case 'idx': return e.type;
    case 'bin': return e.type;
    case 'un': return e.type;
    case 'fn': return e.type;
    case 'call': return e.type;
    default: throw new Error(`unknown node ${e.t}`);
  }
}
export const isNumeric = e => typeOf(e) !== 's';

// an integer literal
// (16 bits, signed: what an integer variable holds - a bigger whole number is a float, as an address)
const intLiteral = v => Number.isInteger(v) && v >= -32768 && v <= 32767;
export const num = v => ({ t: 'num', v, int: intLiteral(v) });

// constant folding of numeric operators (as BASIC computes: floats)
function fold(op, a, b) {
  switch (op) {
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/': return b === 0 ? null : a / b;
    case '^': return a ** b;
    case 'and': return (a | 0) & (b | 0);
    case 'or': return (a | 0) | (b | 0);
    case '=': return a === b ? -1 : 0;
    case '<>': return a !== b ? -1 : 0;
    case '<': return a < b ? -1 : 0;
    case '>': return a > b ? -1 : 0;
    case '<=': return a <= b ? -1 : 0;
    case '>=': return a >= b ? -1 : 0;
    default: return null;
  }
}

class LineParser {
  constructor(bytes, number, fns) {
    this.b = bytes; this.i = 0; this.number = number; this.fns = fns;
  }
  err(msg) { throw new ParseError(msg, this.number); }
  peek() { this.skip(); return this.i < this.b.length ? this.b[this.i] : 0; }
  next() { this.skip(); return this.i < this.b.length ? this.b[this.i++] : 0; }
  skip() { while (this.i < this.b.length && this.b[this.i] === 0x20) this.i++; }
  at(c) { return this.peek() === c; }
  take(c) { if (this.peek() === c) { this.i++; return true; } return false; }
  expect(c, what) { if (!this.take(c)) this.err(`${what ?? `"${String.fromCharCode(c)}"`} expected`); }
  atEnd() { const c = this.peek(); return c === 0 || c === ch(':'); }
  endOfStatement() { if (!this.atEnd()) this.err('syntax error: unexpected text after the statement'); }
  // the rest of the line as raw bytes (REM, DATA)
  rest() { const r = this.b.slice(this.i); this.i = this.b.length; return r; }

  // ---- statements
  statements() {
    const out = [];
    for (;;) {
      while (this.take(ch(':')));
      if (this.peek() === 0) break;
      const s = this.statement();
      if (s) out.push(s);
      if (s?.t === 'rem') break;
      if (this.peek() === 0) break;
      if (!this.take(ch(':'))) this.err('syntax error: ":" or the end of the line expected');
    }
    return out;
  }
  statement() {
    const c = this.next();
    switch (c) {
      case T.END: return { t: 'end' };
      case T.STOP: return { t: 'stop' };
      case T.REM: this.rest(); return { t: 'rem' };
      case T.CLR: return { t: 'clr' };
      case T.RUN: if (!this.atEnd()) this.err('RUN with a line number is not compiled'); return { t: 'run' };
      case T.RETURN: return { t: 'return' };
      case T.RESTORE: return { t: 'restore' };
      case T.DATA: return { t: 'data', items: this.dataItems() };
      case T.LET: return this.assignment();
      case T.PRINT: return this.print(null);
      case T.PRINTH: { const f = this.numeric(); if (!this.atEnd()) this.expect(ch(','), '","'); return this.print(f); }
      case T.CMD: return { t: 'cmd', file: this.numeric() };
      case T.INPUT: return this.input(null);
      case T.INPUTH: { const f = this.numeric(); this.expect(ch(','), '","'); return this.input(f, true); }
      case T.GET: {
        let file = null;
        if (this.take(ch('#'))) { file = this.numeric(); this.expect(ch(','), '","'); }
        return { t: 'get', file, targets: this.targets() };
      }
      case T.READ: return { t: 'read', targets: this.targets() };
      case T.GOTO: return { t: 'goto', line: this.lineNumber() };
      case T.GO: this.expect(T.TO, 'TO'); return { t: 'goto', line: this.lineNumber() };
      case T.GOSUB: return { t: 'gosub', line: this.lineNumber() };
      case T.IF: return this.if();
      case T.ON: {
        const e = this.numeric();
        const k = this.next();
        if (k !== T.GOTO && k !== T.GOSUB) this.err('ON: GOTO or GOSUB expected');
        const lines = [this.lineNumber()];
        while (this.take(ch(','))) lines.push(this.lineNumber());
        return { t: 'on', expr: e, kind: k === T.GOTO ? 'goto' : 'gosub', lines };
      }
      case T.FOR: {
        const v = this.variable();
        if (v.t !== 'var' || v.type === 's') this.err('FOR: a numeric variable expected');
        this.expect(T.EQ, '"="');
        const from = this.numeric();
        this.expect(T.TO, 'TO');
        const to = this.numeric();
        const step = this.take(T.STEP) ? this.numeric() : null;
        return { t: 'for', v, from, to, step };
      }
      case T.NEXT: {
        const vars = [];
        if (!this.atEnd()) {
          do {
            const v = this.variable();
            if (v.t !== 'var' || v.type === 's') this.err('NEXT: a numeric variable expected');
            vars.push(v);
          } while (this.take(ch(',')));
        }
        return { t: 'next', vars };
      }
      case T.POKE: { const addr = this.numeric(); this.expect(ch(','), '","'); return { t: 'poke', addr, value: this.numeric() }; }
      case T.SYS: return { t: 'sys', addr: this.numeric() };
      case T.WAIT: {
        const addr = this.numeric(); this.expect(ch(','), '","');
        const mask = this.numeric();
        const xor = this.take(ch(',')) ? this.numeric() : null;
        return { t: 'wait', addr, mask, xor };
      }
      case T.DIM: {
        const arrays = [];
        do {
          const v = this.variable();
          if (v.t !== 'idx') this.err('DIM: an array with its size expected, as DIM A(10)');
          for (const a of v.args) if (a.t !== 'num') this.err('DIM: the compiler needs constant sizes, as DIM A(10, 20)');
          arrays.push({ name: v.name, type: v.type, dims: v.args.map(a => Math.floor(a.v)) });
        } while (this.take(ch(',')));
        return { t: 'dim', arrays };
      }
      case T.DEF: {
        this.expect(T.FN, 'FN');
        const name = this.name();
        if (name.type !== 'f') this.err('DEF FN: the name of a function is numeric (no % or $)');
        this.expect(ch('('), '"("');
        const param = this.variable();
        if (param.t !== 'var' || param.type === 's') this.err('DEF FN: a numeric parameter expected');
        this.expect(ch(')'), '")"');
        this.expect(T.EQ, '"="');
        this.fns.set(name.name, { param, expr: null, line: this.number });
        const expr = this.numeric();
        this.fns.get(name.name).expr = expr;
        return { t: 'def', name: name.name, param, expr };
      }
      case T.OPEN: {
        const args = [this.numeric()];
        while (this.take(ch(','))) args.push(this.expr());
        if (args.length > 4) this.err('OPEN takes a file number, a device, a secondary address and a name');
        for (let k = 1; k < Math.min(args.length, 3); k++) if (!isNumeric(args[k])) this.err('OPEN: a number expected');
        if (args[3] && typeOf(args[3]) !== 's') this.err('OPEN: the name is a string');
        return { t: 'open', file: args[0], device: args[1] ?? null, secondary: args[2] ?? null, name: args[3] ?? null };
      }
      case T.CLOSE: return { t: 'close', file: this.numeric() };
      case T.LOAD: case T.SAVE: case T.VERIFY: case T.CONT: case T.LIST: case T.NEW:
        this.err(`${{ [T.LOAD]: 'LOAD', [T.SAVE]: 'SAVE', [T.VERIFY]: 'VERIFY', [T.CONT]: 'CONT', [T.LIST]: 'LIST', [T.NEW]: 'NEW' }[c]} is not compiled`);
        break;
      default:
        if (isLetter(c)) { this.i--; return this.assignment(); }
        this.err('syntax error');
    }
    return null;
  }
  assignment() {
    const target = this.variable();
    this.expect(T.EQ, '"="');
    const expr = this.expr();
    const tt = target.type, et = typeOf(expr);
    if ((tt === 's') !== (et === 's')) this.err('type mismatch');
    return { t: 'let', target, expr };
  }
  print(file) {
    const items = [];
    while (!this.atEnd()) {
      const c = this.peek();
      if (c === ch(';')) { this.i++; items.push({ kind: 'semi' }); continue; }
      if (c === ch(',')) { this.i++; items.push({ kind: 'comma' }); continue; }
      if (c === T.TAB || c === T.SPC) {
        this.i++;
        const n = this.numeric();
        this.expect(ch(')'), '")"');
        items.push({ kind: c === T.TAB ? 'tab' : 'spc', expr: n });
        continue;
      }
      items.push({ kind: 'expr', expr: this.expr() });
    }
    return { t: 'print', file, items };
  }
  input(file, fromFile = false) {
    let prompt = null;
    if (!fromFile && this.at(ch('"'))) {
      prompt = this.expr();
      if (prompt.t !== 'str') this.err('INPUT: a prompt in quotes expected');
      if (!this.take(ch(';'))) this.expect(ch(','), '";"');
    }
    return { t: 'input', file, prompt, targets: this.targets() };
  }
  targets() {
    const out = [this.variable()];
    while (this.take(ch(','))) out.push(this.variable());
    return out;
  }
  if() {
    const cond = this.expr();
    if (typeOf(cond) === 's') this.err('IF: a numeric condition expected');
    const c = this.next();
    if (c === T.GOTO) return { t: 'if', cond, then: [{ t: 'goto', line: this.lineNumber() }] };
    if (c !== T.THEN) this.err('IF: THEN expected');
    if (isDigit(this.peek())) return { t: 'if', cond, then: [{ t: 'goto', line: this.lineNumber() }] };
    return { t: 'if', cond, then: this.statements() };
  }
  lineNumber() {
    this.skip();
    let s = '';
    while (isDigit(this.b[this.i] ?? 0)) s += String.fromCharCode(this.b[this.i++]);
    if (!s) this.err('a line number expected');
    return parseInt(s, 10);
  }
  // DATA: the items as text (strings without their quotes), up to ':' outside quotes
  dataItems() {
    const items = [];
    let cur = [], quoted = false, inQuote = false;
    const push = () => {
      if (!quoted) { while (cur.length && cur[cur.length - 1] === 0x20) cur.pop(); }
      items.push({ bytes: Uint8Array.from(cur), quoted });
      cur = []; quoted = false;
    };
    this.skip();
    for (; this.i < this.b.length; this.i++) {
      const c = this.b[this.i];
      if (inQuote) { if (c === ch('"')) inQuote = false; else cur.push(c); continue; }
      if (c === ch('"') && !cur.length) { inQuote = true; quoted = true; continue; }
      if (c === ch(':')) break;
      if (c === ch(',')) { push(); this.skip1(); continue; }
      cur.push(c);
    }
    push();
    return items;
  }
  skip1() { while (this.b[this.i + 1] === 0x20) this.i++; }

  // ---- names and variables
  name() {
    this.skip();
    const c = this.b[this.i];
    if (!isLetter(c)) this.err('a variable expected');
    let s = '';
    while (isAlnum(this.b[this.i] ?? 0)) s += String.fromCharCode(this.b[this.i++]);
    let type = 'f';
    if (this.b[this.i] === ch('%')) { type = 'i'; this.i++; } else if (this.b[this.i] === ch('$')) { type = 's'; this.i++; }
    // BASIC: the first two characters of a name tell it apart
    return { name: s.slice(0, 2).toLowerCase() + { f: '', i: '%', s: '$' }[type], type };
  }
  variable() {
    const n = this.name();
    if (this.take(ch('('))) {
      const args = [this.numeric()];
      while (this.take(ch(','))) args.push(this.numeric());
      this.expect(ch(')'), '")"');
      return { t: 'idx', name: n.name, type: n.type, args };
    }
    // TI, TI$ and ST are the system variables
    return { t: 'var', name: n.name, type: n.type };
  }

  // ---- expressions: OR < AND < NOT < comparison < + - < * / < unary - < ^
  numeric() { const e = this.expr(); if (typeOf(e) === 's') this.err('type mismatch: a number expected'); return e; }
  string() { const e = this.expr(); if (typeOf(e) !== 's') this.err('type mismatch: a string expected'); return e; }
  expr() { return this.or(); }
  or() { let l = this.and(); while (this.take(T.OR)) l = this.binary('or', l, this.and()); return l; }
  and() { let l = this.not(); while (this.take(T.AND)) l = this.binary('and', l, this.not()); return l; }
  not() {
    if (this.take(T.NOT)) {
      const e = this.not();
      if (typeOf(e) === 's') this.err('type mismatch');
      if (e.t === 'num') return num(~(e.v | 0));
      return { t: 'un', op: 'not', e, type: 'i' };
    }
    return this.compare();
  }
  compare() {
    let l = this.sum();
    for (;;) {
      let op = null;
      const c = this.peek();
      if (c === T.EQ || c === T.LT || c === T.GT) {
        this.i++;
        const d = this.peek();
        const name = { [T.EQ]: '=', [T.LT]: '<', [T.GT]: '>' };
        op = name[c];
        if ((d === T.EQ || d === T.LT || d === T.GT) && d !== c) { this.i++; op += name[d]; }
        if (op === '=<' || op === '=>') op = op[1] + op[0];
        if (op === '><') op = '<>';
      }
      if (!op) return l;
      l = this.binary(op, l, this.sum());
    }
  }
  sum() {
    let l = this.term();
    for (;;) {
      if (this.take(T.PLUS)) l = this.binary('+', l, this.term());
      else if (this.take(T.MINUS)) l = this.binary('-', l, this.term());
      else return l;
    }
  }
  term() {
    let l = this.unary();
    for (;;) {
      if (this.take(T.MUL)) l = this.binary('*', l, this.unary());
      else if (this.take(T.DIV)) l = this.binary('/', l, this.unary());
      else return l;
    }
  }
  unary() {
    if (this.take(T.MINUS)) {
      const e = this.unary();
      if (typeOf(e) === 's') this.err('type mismatch');
      if (e.t === 'num') return num(-e.v);
      return { t: 'un', op: '-', e, type: typeOf(e) };
    }
    if (this.take(T.PLUS)) return this.unary();
    return this.power();
  }
  power() {
    const l = this.primary();
    if (this.take(T.POW)) {
      const r = this.unary();
      return this.binary('^', l, r);
    }
    return l;
  }
  binary(op, l, r) {
    const lt = typeOf(l), rt = typeOf(r);
    if (lt === 's' || rt === 's') {
      if (lt !== rt) this.err('type mismatch');
      if (op === '+') return { t: 'bin', op: 'cat', l, r, type: 's' };
      if (['=', '<>', '<', '>', '<=', '>='].includes(op)) return { t: 'bin', op, l, r, type: 'i', strings: true };
      this.err('type mismatch: strings know + and the comparisons');
    }
    if (l.t === 'num' && r.t === 'num') {
      const v = fold(op, l.v, r.v);
      if (v != null && Number.isFinite(v)) return num(v);
    }
    let type;
    if (op === '/' || op === '^') type = 'f';
    else if (['=', '<>', '<', '>', '<=', '>=', 'and', 'or'].includes(op)) type = 'i';
    else type = lt === 'i' && rt === 'i' ? 'i' : 'f';
    return { t: 'bin', op, l, r, type };
  }
  primary() {
    const c = this.peek();
    if (c === ch('(')) { this.i++; const e = this.expr(); this.expect(ch(')'), '")"'); return e; }
    if (c === ch('"')) {
      this.i++;
      const bytes = [];
      while (this.i < this.b.length && this.b[this.i] !== ch('"')) bytes.push(this.b[this.i++]);
      if (this.b[this.i] === ch('"')) this.i++;
      return { t: 'str', bytes: Uint8Array.from(bytes) };
    }
    if (isDigit(c) || c === ch('.')) return this.numberLiteral();
    if (c === T.PI) { this.i++; return num(Math.PI); }
    if (c === T.FN) {
      this.i++;
      const n = this.name();
      if (n.type !== 'f') this.err('FN: the name of a function is numeric');
      this.expect(ch('('), '"("');
      const arg = this.numeric();
      this.expect(ch(')'), '")"');
      const def = this.fns.get(n.name);
      if (!def) this.err(`UNDEF'D FUNCTION: FN ${n.name.toUpperCase()} has no DEF FN`);
      return { t: 'call', name: n.name, arg, type: def.expr ? typeOf(def.expr) : 'f' };
    }
    const f = FUNCTIONS[c];
    if (f) {
      this.i++;
      this.expect(ch('('), '"("');
      const args = [];
      f.args.forEach((kind, k) => {
        if (k) {
          if (kind === '?') { if (!this.take(ch(','))) return; } else this.expect(ch(','), '","');
        }
        const e = this.expr();
        const t = typeOf(e);
        if (kind === 's' ? t !== 's' : t === 's') this.err(`${f.name.toUpperCase()}: type mismatch`);
        args.push(e);
      });
      this.expect(ch(')'), '")"');
      const type = f.type === 'n' ? typeOf(args[0]) : f.type;
      return { t: 'fn', name: f.name, args, type };
    }
    if (isLetter(c)) return this.variable();
    if (c === 0) this.err('syntax error: the expression ends too early');
    this.err('syntax error in the expression');
    return null;
  }
  numberLiteral() {
    this.skip();
    let s = '';
    const digits = () => { while (isDigit(this.b[this.i] ?? 0)) s += String.fromCharCode(this.b[this.i++]); };
    digits();
    if (this.b[this.i] === ch('.')) { s += '.'; this.i++; digits(); }
    if (this.b[this.i] === ch('E')) {
      let j = this.i + 1, e = 'E';
      if (this.b[j] === T.PLUS || this.b[j] === T.MINUS) { e += this.b[j] === T.MINUS ? '-' : '+'; j++; }
      if (isDigit(this.b[j] ?? 0)) { this.i = j; s += e; digits(); }
    }
    if (s === '.' || s === '') this.err('a number expected');
    return num(parseFloat(s === '.' ? '0' : s.replace(/^\./, '0.').replace(/\.$/, '')));
  }
}

/**
 * Parse a tokenized program (the .prg bytes of basic.js, with its load address).
 * @returns {{ ok, errors: [{ line, msg }], lines: [{ number, src, stmts }], fns }}
 */
export function parseProgram(prg, lineInfo = []) {
  const srcOf = new Map(lineInfo.map(l => [l.number, l.src]));
  const fns = new Map();
  const bodies = [];
  for (let p = 2; prg[p] | prg[p + 1] << 8;) {
    const number = prg[p + 2] | prg[p + 3] << 8;
    let end = p + 4;
    while (prg[end] !== 0) end++;
    bodies.push({ number, body: prg.subarray(p + 4, end) });
    p = end + 1;
  }
  // the functions first: the interpreter defines them when it runs DEF FN, wherever the line is
  for (const { number, body } of bodies) {
    if (!body.includes(T.DEF)) continue;
    try { new LineParser(body, number, fns).statements(); } catch { /* the second pass reports it */ }
  }
  const lines = [], errors = [];
  for (const { number, body } of bodies) {
    try {
      const stmts = new LineParser(body, number, fns).statements();
      lines.push({ number, src: srcOf.get(number) ?? null, stmts });
    } catch (e) {
      if (!(e instanceof ParseError)) throw e;
      errors.push({ line: srcOf.get(number) ?? null, number, msg: e.message });
    }
  }
  return { ok: !errors.length, errors, lines, fns };
}
