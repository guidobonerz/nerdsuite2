// compile.js - the BASIC compiler of nerdsuite: a Commodore BASIC V2 program becomes 6502 machine code for
// the C64, a .prg with a SYS line that runs it. In the manner of the compilers of the time (Austro-Speed,
// Blitz!) the floating point arithmetic is the ROM's; everything else is compiled code:
//   - integer variables (A%) and the expressions of them are 16 bit code, no ROM calls; an integer FOR loop
//     with its NEXT is a counted loop of a few instructions
//   - comparisons branch, they do not make a -1 or 0 first; conditions of AND, OR and NOT branch likewise
//   - constants are folded, POKE and PEEK of a constant address are one instruction each
//   - strings are descriptors (length and address) as BASIC's, on a heap of two halves with a copying
//     garbage collection; string constants stay in the program
//   - GOSUB is a JSR; FOR of a floating point variable is a record on a control stack as BASIC's (a NEXT
//     without its FOR, GOTO out of a loop and FOR of the same variable again work as on the machine)
//   - the runtime (runtime.js) is linked in by the routine: a program takes only what it calls
// The compiler makes ACME source and assembles it in the browser (acme/acme.js). Errors come with the line
// of the BASIC source. Not compiled: LOAD, SAVE, VERIFY, LIST, NEW, CONT, RUN with a line number.

import { tokenize } from '../basic.js';
import { assemble } from '../../acme/acme.js';
import { parseProgram, typeOf, num } from './parse.js';
import { CHUNKS, STATE, ROM, ERR, closure } from './runtime.js';

export class CompileError extends Error {
  constructor(msg, line) { super(msg); this.basicLine = line; }
}

// a number as the 5 bytes of BASIC's floating point format (exponent + 128, the mantissa, its first bit the sign)
export function mflpt(v) {
  if (v === 0 || !Number.isFinite(v)) return [0, 0, 0, 0, 0];
  const neg = v < 0;
  v = Math.abs(v);
  let e = Math.floor(Math.log2(v)) + 1;
  let m = v / 2 ** e;
  if (m >= 1) { e++; m /= 2; }
  if (m < 0.5) { e--; m *= 2; }
  let mant = Math.round(m * 2 ** 32);
  if (mant >= 2 ** 32) { mant /= 2; e++; }
  if (e + 128 > 255 || e + 128 < 1) throw new Error('number out of range');
  const b = [e + 128, (mant >>> 24) & 0x7f | (neg ? 0x80 : 0), (mant >>> 16) & 0xff, (mant >>> 8) & 0xff, mant & 0xff];
  return b;
}

const hex = n => `$${(n & 0xffff).toString(16)}`;
const lo = x => (typeof x === 'number' ? `#${x & 0xff}` : `#<${x}`);
const hi = x => (typeof x === 'number' ? `#${(x >> 8) & 0xff}` : `#>${x}`);
const CMP_OPS = ['=', '<>', '<', '>', '<=', '>='];
const NOT_OP = { '=': '<>', '<>': '=', '<': '>=', '>=': '<', '>': '<=', '<=': '>' };
const STRING_FN = new Set(['left$', 'right$', 'mid$', 'chr$', 'str$']);
const FLOAT_FN = { sqr: ROM.SQR, log: ROM.LOG, exp: ROM.EXP, sin: ROM.SIN, cos: ROM.COS, tan: ROM.TAN, atn: ROM.ATN, rnd: ROM.RND, int: ROM.INT, abs: ROM.ABS, sgn: ROM.SGN };
// whether an expression holds a string anywhere (its evaluation uses sa)
const hasString = e => !e ? false : typeOf(e) === 's' || (e.t === 'bin' && (hasString(e.l) || hasString(e.r))) || (e.t === 'un' && hasString(e.e))
  || ((e.t === 'fn' || e.t === 'idx') && e.args.some(hasString)) || (e.t === 'call' && hasString(e.arg));
// the operands of a chain of string concatenations
const catParts = e => (e.t === 'bin' && e.op === 'cat' ? [...catParts(e.l), ...catParts(e.r)] : [e]);

class Gen {
  constructor(program, { machine = 'c64' } = {}) {
    this.program = program;
    this.machine = machine;
    this.code = [];
    this.uses = new Set(['init', 'end', 'err']);
    this.vars = new Map();            // name -> { label, type }
    this.arrays = new Map();          // name -> { label, desc, type, dims, line }
    this.floats = new Map();          // 5 bytes -> label
    this.strings = [];                // { label, bytes }
    this.data = [];                   // the DATA items (bytes)
    this.records = [];                // [label, bytes[]] FOR records and other data in RAM
    this.saves = [];                  // [label, size] of DEF FN
    this.maxI = 0; this.maxS = 0; this.maxF = 0;
    this.n = 0; this.aux = 0;
    this.lines = new Set(program.lines.map(l => l.number));
    this.lineOrder = program.lines.map(l => l.number);
    this.fns = program.fns;
    this.current = null;
    this.fnDepth = 0;
  }
  emit(...s) { this.code.push(...s.map(x => (x.endsWith(':') || /^[+-]+$/.test(x) ? x : `  ${x}`))); }
  rt(chunk, label) { this.use(chunk); return `rt_${label}`; }
  label() { return `_${++this.n}`; }
  use(chunk) { this.uses.add(chunk); return `rt_${chunk}`; }
  err(msg) { throw new CompileError(msg, this.current); }
  // a jump: a branch that cannot reach is a jump around (the distance is not known here)
  branch(op, to) { const inv = { beq: 'bne', bne: 'beq', bcc: 'bcs', bcs: 'bcc', bmi: 'bpl', bpl: 'bmi', bvc: 'bvs', bvs: 'bvc' }[op]; this.emit(`${inv} +`, `jmp ${to}`, '+'); }

  // ---- variables, constants
  varOf(name, type) {
    let v = this.vars.get(name);
    if (!v) {
      const label = `v_${name.replace(/%$/, '_i').replace(/\$$/, '_s')}`;
      v = { label, type, size: { f: 5, i: 2, s: 3 }[type] };
      this.vars.set(name, v);
    }
    return v;
  }
  arrayOf(name, type, ndims) {
    let a = this.arrays.get(name);
    if (!a) a = this.dim(name, type, new Array(ndims).fill(10));
    if (a.dims.length !== ndims) this.err(`${name.toUpperCase()}: ${a.dims.length} subscript${a.dims.length === 1 ? '' : 's'} as in its DIM`);
    return a;
  }
  dim(name, type, dims) {
    if (this.arrays.has(name)) this.err(`REDIM'D ARRAY: ${name.toUpperCase()} - DIM before it is used, once`);
    const esize = { f: 5, i: 2, s: 3 }[type];
    const n = dims.reduce((p, d) => p * (d + 1), 1);
    if (dims.some(d => d < 0 || d > 32767) || n * esize > 32768) this.err(`DIM ${name.toUpperCase()}: too big`);
    const base = `a_${name.replace(/%$/, '_i').replace(/\$$/, '_s')}`;
    const a = { label: base, desc: `ad_${base.slice(2)}`, type, dims, esize, bytes: n * esize };
    this.arrays.set(name, a);
    return a;
  }
  fconst(v) {
    const b = mflpt(v), key = b.join(',');
    let label = this.floats.get(key);
    if (!label) { label = `fc_${this.floats.size}`; this.floats.set(key, label); }
    return label;
  }
  sconst(bytes) {
    const key = Array.from(bytes).join(',');
    let s = this.strings.find(x => x.key === key);
    if (!s) { s = { label: `sc_${this.strings.length}`, bytes, key }; this.strings.push(s); }
    return s.label;
  }
  tI(d) { this.maxI = Math.max(this.maxI, d + 1); return d * 2; }
  tS(d) { this.maxS = Math.max(this.maxS, d + 1); return d * 3; }
  tF(d) { this.maxF = Math.max(this.maxF, d + 1); return `tf+${d * 5}`; }

  // ---- the program
  generate() {
    const P = this.program;
    this.pairLoops();
    this.code.push('*= $0801', '!byte $0b, $08, $0a, $00, $9e, $32, $30, $36, $31, $00, $00, $00', '  jmp rt_init', 'prog_start:');
    for (const line of P.lines) {
      this.current = line.number;
      this.code.push(`L${line.number}:`);
      if (line.stmts.some(s => this.mayError(s))) this.emit(`lda ${lo(line.number)}`, 'sta $39', `lda ${hi(line.number)}`, 'sta $3a');
      for (const s of line.stmts) this.stmt(s);
    }
    this.emit('jmp rt_end');
    this.current = null;
    // the runtime
    const body = this.code;
    this.code = [];
    const linked = closure([...this.uses]);
    for (const c of linked) this.code.push(...CHUNKS[c].code.split('\n').filter(Boolean));
    const rt = this.code;
    this.code = [];
    this.all = [...body, ...rt].join('\n');
    // the constants
    for (const [key, label] of this.floats) this.emit(`${label}: !byte ${key}`);
    for (const s of this.strings) this.emit(`${s.label}: !byte ${s.bytes.length}${s.bytes.length ? ', ' + Array.from(s.bytes).join(', ') : ''}`);
    if (linked.includes('chr')) this.emit(`rt_chrtab: !byte ${Array.from({ length: 256 }, (_, i) => i).join(', ')}`);
    {
      this.emit('rt_data:');
      // a whole number as a byte after $fe or two bytes after $ff (READ makes the number of them without
      // parsing), the rest as text
      for (const d of this.data) {
        const t = String.fromCharCode(...d);
        if (/^\d{1,3}$/.test(t) && +t <= 255) this.emit(`!byte $fe, ${+t}`);
        else if (/^-?\d{1,5}$/.test(t) && +t >= -32768 && +t <= 32767) this.emit(`!byte $ff, <${+t & 0xffff}, >${+t & 0xffff}`);
        else this.emit(`!byte ${d.length}${d.length ? ', ' + Array.from(d).join(', ') : ''}`);
      }
      this.emit(`rt_data_n = ${this.data.length}`);
    }
    for (const a of this.arrays.values()) this.emit(`${a.desc}: !word ${a.label}`, `!byte ${a.esize}, ${a.dims.length}`, `!word ${a.dims.join(', ')}`);
    for (const [label, bytes] of this.records) this.emit(`${label}: !byte ${bytes.join(', ')}`);
    // the memory of the runtime (not cleared), the variables (cleared by CLR), the heap
    this.emit('ia = $fb');
    for (const [name, size] of Object.entries(STATE)) if (this.needsState(name)) this.emit(`${name}: !fill ${size}`);
    for (const [label, size] of this.saves) this.emit(`${label}: !fill ${size}`);
    this.code.push('vars_start:');
    for (const v of this.vars.values()) if (v.type !== 's') this.emit(`${v.label}: !fill ${v.size}`);
    for (const a of this.arrays.values()) if (a.type !== 's') this.emit(`${a.label}: !fill ${a.bytes}`);
    if (this.maxI) this.emit(`ti: !fill ${this.maxI * 2}`);
    if (this.maxF) this.emit(`tf: !fill ${this.maxF * 5}`);
    this.code.push('str_lo:');
    this.emit('sa: !fill 3');
    if (this.maxS) this.emit(`ts: !fill ${this.maxS * 3}`);
    for (const v of this.vars.values()) if (v.type === 's') this.emit(`${v.label}: !fill 3`);
    for (const a of this.arrays.values()) if (a.type === 's') this.emit(`${a.label}: !fill ${a.bytes}`);
    this.code.push('str_hi:', 'vars_end:', 'heap_lo:');
    this.emit(`heap_hi = ${hex(this.heapTop())}`, 'heap_mid = heap_lo + (heap_hi - heap_lo) / 2');
    const tail = this.code;
    return [...body, ...rt, ...tail].join('\n') + '\n';
  }
  needsState(name) { return new RegExp('\\b' + name + '\\b').test(this.all); }

  // the top of the string heap: the end of BASIC's memory, $a000 - or what the program sets with
  // POKE 56 (and 55) of constants, as programs do to keep sprites or a charset above it
  heapTop() {
    let top = 0xa000, lo = null, hi = null;
    const visit = stmts => {
      for (const s of stmts) {
        if (s.t === 'if') visit(s.then);
        if (s.t !== 'poke' || s.addr.t !== 'num' || s.value.t !== 'num') continue;
        if (s.addr.v === 56) hi = s.value.v & 0xff;
        if (s.addr.v === 55) lo = s.value.v & 0xff;
      }
    };
    for (const line of this.program.lines) visit(line.stmts);
    if (hi != null) top = hi << 8 | (lo ?? 0);
    return top;
  }

  // FOR and NEXT in the order of the program: an integer FOR with its NEXT is a counted loop (inline)
  pairLoops() {
    const open = [];
    const visit = stmts => {
      for (const s of stmts) {
        if (s.t === 'for') open.push(s);
        else if (s.t === 'next') {
          s.fors = [];
          if (!s.vars.length) { const f = open.pop(); if (f) { s.fors.push(f); f.next = s; } }
          for (const v of s.vars) {
            const k = open.map(f => f.v.name).lastIndexOf(v.name);
            if (k < 0) continue;
            const f = open[k];
            open.length = k;
            s.fors.push(f); f.next = s;
          }
        } else if (s.t === 'if') visit(s.then);
      }
    };
    for (const line of this.program.lines) visit(line.stmts);
  }
  inlineFor(f) { return f.v.type === 'i' && f.next && (!f.step || f.step.t === 'num') && f.next.fors.length === 1 && f.next.fors[0] === f; }

  // whether a statement can stop with an error (the line number is kept for the message then)
  mayError(s) {
    const e = x => this.exprMayError(x);
    switch (s.t) {
      case 'let': return e(s.expr) || s.target.t === 'idx' || (s.target.type === 'i' && typeOf(s.expr) === 'f');
      case 'print': case 'cmd': return s.items.some(i => i.expr && e(i.expr)) || !!s.file;
      case 'if': return e(s.cond) || s.then.some(x => this.mayError(x));
      case 'poke': return e(s.addr) || e(s.value) || s.value.t !== 'num';
      case 'for': return !this.inlineFor(s) || e(s.from) || e(s.to);
      case 'next': return !s.fors?.length || !s.fors.every(f => this.inlineFor(f));
      case 'rem': case 'data': case 'def': case 'dim': case 'restore': case 'goto': case 'end': case 'stop': case 'clr': case 'run': case 'return': return false;
      case 'gosub': return true;
      default: return true;
    }
  }
  exprMayError(x) {
    if (!x) return false;
    if (typeOf(x) === 'f' && x.t !== 'num' && x.t !== 'var') return true;
    switch (x.t) {
      case 'num': case 'str': case 'var': return false;
      case 'idx': return !(x.args.length === 1 && x.args[0].t === 'num');
      case 'bin': return x.op === 'cat' || this.exprMayError(x.l) || this.exprMayError(x.r);
      case 'un': return this.exprMayError(x.e);
      case 'fn': return !['peek', 'len', 'pos', 'fre'].includes(x.name) || x.args.some(a => this.exprMayError(a));
      case 'call': return true;
      default: return true;
    }
  }

  // ---- statements
  stmt(s) {
    switch (s.t) {
      case 'rem': case 'def': case 'dim': return s.t === 'dim' ? void s.arrays.forEach(a => this.dim(a.name, a.type, a.dims)) : undefined;
      case 'data': return void s.items.forEach(i => this.data.push(i.bytes));
      case 'end': return this.emit('jmp rt_end');
      case 'stop': return this.emit(`jmp ${this.use('stop')}`);
      case 'clr': return this.emit(`jsr ${this.use('clr')}`);
      case 'run': return this.emit(`jmp ${this.use('run')}`);
      case 'restore': return this.emit(`jsr ${this.use('restore')}`);
      case 'return': return this.emit('rts');
      case 'goto': return this.goto(s.line);
      case 'gosub': this.lineCheck(s.line); this.use('err'); return this.emit('tsx', 'cpx #$30', 'bcs +', 'jmp rt_err_mem', '+', `jsr L${s.line}`);
      case 'let': return this.assign(s.target, s.expr);
      case 'print': return this.print(s);
      case 'cmd': this.genI(s.file); this.emit('ldx ia', `jsr ${this.use('files')}`.replace('rt_files', 'rt_chkout')); return this.print({ items: s.items, file: null, keep: true });
      case 'if': return this.if(s);
      case 'on': return this.on(s);
      case 'for': return this.for(s);
      case 'next': return this.next(s);
      case 'poke': return this.poke(s);
      case 'sys': this.genAddr(s.addr); return this.emit(`jsr ${this.use('sys')}`);
      case 'wait': {
        this.genAddr(s.addr); this.emit('lda ia', 'sta wait_a', 'lda ia+1', 'sta wait_a+1');
        this.genByte(s.mask); this.emit('sta wait_m');
        if (s.xor) { this.genByte(s.xor); this.emit('sta wait_x'); } else this.emit('lda #0', 'sta wait_x');
        return this.emit(`jsr ${this.use('wait')}`);
      }
      case 'input': return this.input(s);
      case 'get': return this.get(s);
      case 'read': return this.read(s);
      case 'open': {
        this.genByte(s.file); this.emit('sta op_lf');
        if (s.device) { this.genByte(s.device); this.emit('sta op_dev'); } else this.emit('lda #1', 'sta op_dev');
        if (s.secondary) { this.genByte(s.secondary); this.emit('sta op_sa'); } else this.emit('lda #0', 'sta op_sa');
        if (s.name) this.genS(s.name, 0); else this.emit('lda #0', 'sta sa');
        return this.emit(`jsr ${this.use('files')}`.replace('rt_files', 'rt_open'));
      }
      case 'close': this.genByte(s.file); this.use('files'); return this.emit('jsr rt_close');
      default: this.err(`${s.t} is not compiled`);
    }
  }
  lineCheck(n) { if (!this.lines.has(n)) this.err(`UNDEF'D STATEMENT: line ${n}`); }
  goto(n) {
    this.lineCheck(n);
    if (n <= this.current) this.emit(`jsr ${this.use('stop')}`.replace('rt_stop', 'rt_chkstop'));
    this.emit(`jmp L${n}`);
  }

  assign(target, expr) {
    const type = target.type;
    if (target.t === 'var' && target.name === 'ti$') { this.genS(expr, 0); return this.emit(`jsr ${this.use('setti')}`); }
    if (target.t === 'var' && ['ti', 'st'].includes(target.name)) this.err(`${target.name.toUpperCase()} cannot be set`);
    if (target.t === 'var') {
      const v = this.varOf(target.name, type);
      if (type === 'i') return this.genI(expr, v.label);
      if (type === 'f') { this.genF(expr, 0); return this.emit(`ldx #<${v.label}`, `ldy #>${v.label}`, `jsr ${ROM.MOVMF}`); }
      if (expr.t === 'str') { const c = this.sconst(expr.bytes); return this.emit(`lda #${expr.bytes.length}`, `sta ${v.label}`, `lda #<${c}+1`, `sta ${v.label}+1`, `lda #>${c}+1`, `sta ${v.label}+2`); }
      this.genS(expr, 0);
      return this.emit('lda sa', `sta ${v.label}`, 'lda sa+1', `sta ${v.label}+1`, 'lda sa+2', `sta ${v.label}+2`);
    }
    // an element: its address first, then the value
    const fixed = this.elemAddr(target, 0);
    if (fixed != null) {
      if (type === 'i') return this.genI(expr, fixed);
      if (type === 'f') { this.genF(expr, 0); return this.emit(`ldx #<${fixed}`, `ldy #>${fixed}`, `jsr ${ROM.MOVMF}`); }
      this.genS(expr, 0);
      return this.emit('lda sa', `sta ${fixed}`, 'lda sa+1', `sta ${fixed}+1`, 'lda sa+2', `sta ${fixed}+2`);
    }
    this.emit('lda ia', 'pha', 'lda ia+1', 'pha');
    if (type === 'i') { this.genI(expr, 'ia'); this.emit('pla', 'sta $23', 'pla', 'sta $22', 'ldy #0', 'lda ia', 'sta ($22),y', 'iny', 'lda ia+1', 'sta ($22),y'); }
    else if (type === 'f') { this.genF(expr, 0); this.emit('pla', 'tay', 'pla', 'tax', `jsr ${ROM.MOVMF}`); }
    else { this.genS(expr, 0); this.emit('pla', 'sta $23', 'pla', 'sta $22', 'ldy #0', 'lda sa', 'sta ($22),y', 'iny', 'lda sa+1', 'sta ($22),y', 'iny', 'lda sa+2', 'sta ($22),y'); }
  }

  print(s) {
    if (s.file) { this.genI(s.file); this.use('files'); this.emit('ldx ia', 'jsr rt_chkout'); }
    let last = null;
    for (const it of s.items) {
      last = it.kind;
      switch (it.kind) {
        case 'semi': break;
        case 'comma': this.emit(`jsr ${this.use('comma')}`); break;
        case 'tab': this.genByte(it.expr); this.emit(`jsr ${this.use('tab')}`); break;
        case 'spc': this.genByte(it.expr); this.emit(`jsr ${this.use('spc')}`); break;
        case 'expr': {
          const e = it.expr;
          if (e.t === 'str') { const c = this.sconst(e.bytes); this.emit(`lda #<${c}`, `ldy #>${c}`, `jsr ${this.use('prl')}`); }
          else if (typeOf(e) === 's') { this.genS(e, 0); this.emit(`jsr ${this.use('prs')}`); }
          else { this.genF(e, 0); this.emit(`jsr ${this.use('prn')}`); }
          break;
        }
      }
    }
    if (last !== 'semi' && last !== 'comma') this.emit(`jsr ${this.use('cr')}`);
    if (s.file) this.emit('jsr rt_clrch');
  }

  if(s) {
    const skip = this.label();
    // IF x THEN line: the branch goes there
    if (s.then.length === 1 && s.then[0].t === 'goto' && s.then[0].line > this.current) {
      this.lineCheck(s.then[0].line);
      this.cond(s.cond, `L${s.then[0].line}`, true);
      return;
    }
    this.cond(s.cond, skip, false);
    for (const t of s.then) this.stmt(t);
    this.code.push(`${skip}:`);
  }
  on(s) {
    for (const n of s.lines) this.lineCheck(n);
    const skip = this.label(), tab = this.label(), go = this.label();
    this.genI(s.expr);
    this.emit('lda ia+1', `bne ${skip}`, 'ldx ia', `beq ${skip}`, `cpx #${s.lines.length + 1}`, `bcs ${skip}`, 'dex', 'txa', 'asl', 'tax',
      `lda ${tab},x`, 'sta jv', `lda ${tab}+1,x`, 'sta jv+1');
    if (s.kind === 'goto') this.emit('jmp (jv)', `${tab}:`, `!word ${s.lines.map(n => `L${n}`).join(', ')}`);
    else this.emit(`jsr ${go}`, `jmp ${skip}`, `${go}:`, 'jmp (jv)', `${tab}:`, `!word ${s.lines.map(n => `L${n}`).join(', ')}`);
    this.code.push(`${skip}:`);
  }

  for(s) {
    const v = this.varOf(s.v.name, s.v.type);
    if (this.inlineFor(s)) {
      const step = s.step ? s.step.v : 1;
      if (!Number.isInteger(step) || step === 0 || step < -32768 || step > 32767) this.err('FOR: the step of an integer loop is a whole number');
      this.genI(s.from, v.label);
      const simple = this.simpleI(s.to);
      let limit = simple;
      if (!simple) { limit = { mem: `fl_${++this.aux}` }; this.genI(s.to, limit.mem); this.saves.push([limit.mem, 2]); }
      const loop = this.label();
      s.loop = loop; s.limit = limit; s.stepv = step; s.var = v;
      this.code.push(`${loop}:`);
      return;
    }
    if (v.type === 'i') this.err(`FOR ${s.v.name.toUpperCase()}: the NEXT of an integer loop must follow its FOR in the program (an integer loop is compiled inline); a loop that jumps about needs a floating point variable`);
    // a record: the variable, the limit, the step, the test that ends the loop, the loop address
    const rec = `fr_${++this.aux}`, loop = this.label();
    const step = s.step?.t === 'num' ? mflpt(s.step.v) : s.step ? null : mflpt(1);
    this.records.push([rec, [`<${v.label}`, `>${v.label}`, 0, 0, 0, 0, 0, ...(step ?? [0, 0, 0, 0, 0]), step ? (step[1] & 0x80 ? 0xff : 1) : 0, `<${loop}`, `>${loop}`]]);
    this.genF(s.from, 0);
    this.emit(`ldx #<${v.label}`, `ldy #>${v.label}`, `jsr ${ROM.MOVMF}`);
    this.genF(s.to, 0);
    this.emit(`ldx #<${rec}+2`, `ldy #>${rec}+2`, `jsr ${ROM.MOVMF}`);
    if (!step) {
      this.genF(s.step, 0);
      this.emit(`ldx #<${rec}+7`, `ldy #>${rec}+7`, `jsr ${ROM.MOVMF}`, 'lda $66', 'ora #1', `sta ${rec}+12`);
    }
    this.emit(`lda #<${rec}`, `ldy #>${rec}`, `jsr ${this.use('for')}`);
    this.code.push(`${loop}:`);
  }
  next(s) {
    const fors = s.fors ?? [];
    if (fors.length && fors.every(f => this.inlineFor(f))) {
      for (const f of fors) {
        const v = f.var.label, step = f.stepv, L = f.limit;
        if (step === 1) this.emit(`inc ${v}`, 'bne +', `inc ${v}+1`, '+');
        else if (step === -1) this.emit(`lda ${v}`, 'bne +', `dec ${v}+1`, '+', `dec ${v}`);
        else if (step > 0) this.emit('clc', `lda ${v}`, `adc #${step & 0xff}`, `sta ${v}`, `lda ${v}+1`, `adc #${step >> 8 & 0xff}`, `sta ${v}+1`);
        else this.emit('sec', `lda ${v}`, `sbc #${-step & 0xff}`, `sta ${v}`, `lda ${v}+1`, `sbc #${-step >> 8 & 0xff}`, `sta ${v}+1`);
        // on while v <= limit (step > 0): limit - v >= 0; step < 0: v - limit >= 0
        const [a, b] = step > 0 ? [L, { mem: v }] : [{ mem: v }, L];
        this.emit(`lda ${this.opLo(a)}`, `cmp ${this.opLo(b)}`, `lda ${this.opHi(a)}`, `sbc ${this.opHi(b)}`, 'bvc +', 'eor #$80', '+');
        this.branch('bpl', f.loop);
      }
      return;
    }
    if (!s.vars.length) return this.emit('lda #0', 'ldy #0', `jsr ${this.use('next')}`);
    for (const x of s.vars) {
      const v = this.varOf(x.name, x.type);
      if (v.type === 'i') this.err(`NEXT ${x.name.toUpperCase()}: the FOR of an integer loop must come before its NEXT in the program`);
      this.emit(`lda #<${v.label}`, `ldy #>${v.label}`, `jsr ${this.use('next')}`);
    }
  }

  poke(s) {
    if (s.addr.t === 'num') {
      const a = Math.floor(s.addr.v);
      if (a < 0 || a > 65535) this.err('POKE: the address is 0 to 65535');
      this.genByte(s.value);
      return this.emit(`sta ${hex(a)}`);
    }
    this.genAddr(s.addr);
    if (s.value.t === 'num' || !hasString(s.value) && this.simpleI(s.value)) { this.genByte(s.value); this.emit('ldy #0', 'sta (ia),y'); return; }
    this.emit('lda ia', 'pha', 'lda ia+1', 'pha');
    this.genByte(s.value);
    this.emit('tax', 'pla', 'sta $23', 'pla', 'sta $22', 'txa', 'ldy #0', 'sta ($22),y');
  }

  input(s) {
    this.use('input');
    if (s.file) { this.genI(s.file); this.use('files'); this.emit('ldx ia', 'jsr rt_chkin'); }
    else if (s.prompt) { const c = this.sconst(s.prompt.bytes); this.emit(`lda #<${c}`, `ldy #>${c}`, `jsr ${this.use('prl')}`); }
    this.emit('jsr rt_inbegin');
    for (const t of s.targets) {
      const fixed = t.t === 'idx' ? this.elemAddr(t, 0) : undefined;
      if (fixed === null) this.emit('lda ia', 'pha', 'lda ia+1', 'pha');
      this.emit('jsr rt_infield');
      if (t.type === 's') this.emit(`jsr ${this.use('sacopy')}`);
      else this.emit(`jsr ${this.use('val')}`);
      this.storeFromAcc(t, fixed);
    }
    this.emit('jsr rt_inend');
  }
  get(s) {
    if (s.file) { this.genI(s.file); this.use('files'); this.emit('ldx ia', 'jsr rt_chkin'); }
    for (const t of s.targets) {
      const fixed = t.t === 'idx' ? this.elemAddr(t, 0) : undefined;
      if (fixed === null) this.emit('lda ia', 'pha', 'lda ia+1', 'pha');
      this.emit(`jsr ${this.use('get')}`);
      if (t.type !== 's') this.emit(`jsr ${this.use('val')}`);
      this.storeFromAcc(t, fixed);
    }
    if (s.file) this.emit('jsr rt_clrch');
  }
  read(s) {
    for (const t of s.targets) {
      const fixed = t.t === 'idx' ? this.elemAddr(t, 0) : undefined;
      if (fixed === null) this.emit('lda ia', 'pha', 'lda ia+1', 'pha');
      this.emit(`jsr ${this.use('read')}`);
      this.emit(`jsr ${this.use(t.type === 's' ? 'rdstr' : 'rdnum')}`);
      this.storeFromAcc(t, fixed);
    }
  }
  // the value of sa (a string) or the FAC (a number) into a variable or an element (fixed: its address,
  // null: it is on the stack, undefined: a variable)
  storeFromAcc(t, fixed) {
    if (t.type === 'i') this.emit(`jsr ${ROM.AYINT}`);
    if (t.t === 'var') {
      const v = this.varOf(t.name, t.type);
      if (t.type === 'f') return this.emit(`ldx #<${v.label}`, `ldy #>${v.label}`, `jsr ${ROM.MOVMF}`);
      if (t.type === 'i') return this.emit(`sta ${v.label}+1`, `sty ${v.label}`);
      return this.emit('lda sa', `sta ${v.label}`, 'lda sa+1', `sta ${v.label}+1`, 'lda sa+2', `sta ${v.label}+2`);
    }
    if (fixed != null) {
      if (t.type === 'f') return this.emit(`ldx #<${fixed}`, `ldy #>${fixed}`, `jsr ${ROM.MOVMF}`);
      if (t.type === 'i') return this.emit(`sta ${fixed}+1`, `sty ${fixed}`);
      return this.emit('lda sa', `sta ${fixed}`, 'lda sa+1', `sta ${fixed}+1`, 'lda sa+2', `sta ${fixed}+2`);
    }
    if (t.type === 'f') return this.emit('pla', 'tay', 'pla', 'tax', `jsr ${ROM.MOVMF}`);
    if (t.type === 'i') return this.emit('tax', 'pla', 'sta $23', 'pla', 'sta $22', 'tya', 'ldy #0', 'sta ($22),y', 'iny', 'txa', 'sta ($22),y');
    return this.emit('pla', 'sta $23', 'pla', 'sta $22', 'ldy #0', 'lda sa', 'sta ($22),y', 'iny', 'lda sa+1', 'sta ($22),y', 'iny', 'lda sa+2', 'sta ($22),y');
  }

  // ---- expressions: integers (ia or a 2 byte destination)
  simpleI(e) {
    if (e.t === 'num' && e.int) return { imm: e.v & 0xffff };
    if (e.t === 'var' && e.type === 'i') return { mem: this.varOf(e.name, 'i').label };
    if (e.t === 'idx' && e.type === 'i') { const a = this.fixedElem(e); if (a != null) return { mem: a }; }
    return null;
  }
  opLo(o) { return o.imm != null ? `#${o.imm & 0xff}` : o.mem; }
  opHi(o) { return o.imm != null ? `#${o.imm >> 8 & 0xff}` : `${o.mem}+1`; }
  // an expression as an integer in dest ('ia' or a label)
  genI(e, dest = 'ia', d = 0) {
    const t = typeOf(e);
    if (t === 's') this.err('type mismatch');
    if (t === 'f') {
      this.genF(e, d);
      this.emit(`jsr ${ROM.AYINT}`, `sta ${dest}+1`, `sty ${dest}`);
      return;
    }
    switch (e.t) {
      case 'num': {
        const v = e.v & 0xffff, l = v & 0xff, h = v >> 8;
        this.emit(`lda #${l}`, `sta ${dest}`);
        if (h !== l) this.emit(`lda #${h}`);
        return this.emit(`sta ${dest}+1`);
      }
      case 'var': {
        if (e.name === 'st') return this.emit('lda $90', `sta ${dest}`, 'lda #0', `sta ${dest}+1`);
        const v = this.varOf(e.name, 'i');
        if (v.label === dest) return;
        return this.emit(`lda ${v.label}`, `sta ${dest}`, `lda ${v.label}+1`, `sta ${dest}+1`);
      }
      case 'idx': {
        const fixed = this.elemAddr(e, d);
        if (fixed != null) return this.emit(`lda ${fixed}`, `sta ${dest}`, `lda ${fixed}+1`, `sta ${dest}+1`);
        return this.emit('ldy #0', 'lda (ia),y', 'tax', 'iny', 'lda (ia),y', `sta ${dest}+1`, `stx ${dest}`);
      }
      case 'un':
        this.genI(e.e, 'ia', d);
        if (e.op === '-') return this.emit('sec', 'lda #0', 'sbc ia', `sta ${dest}`, 'lda #0', 'sbc ia+1', `sta ${dest}+1`);
        return this.emit('lda ia', 'eor #$ff', `sta ${dest}`, 'lda ia+1', 'eor #$ff', `sta ${dest}+1`);
      case 'bin': return this.binI(e, dest, d);
      case 'fn': return this.fnI(e, dest, d);
      case 'call': this.call(e, d); return this.move('ia', dest);
      default: this.err(`cannot compile ${e.t}`);
    }
  }
  move(from, to) { if (from !== to) this.emit(`lda ${from}`, `sta ${to}`, `lda ${from}+1`, `sta ${to}+1`); }
  // the two operands of an integer operation as addressable operands: the left in memory, the right in ia
  // or memory (when both need evaluation the left goes to a temporary)
  operandsI(l, r, d, commutative) {
    let L = this.simpleI(l), R = this.simpleI(r);
    if (L && R) return [L, R];
    if (!L && R) { this.genI(l, 'ia', d); return [{ mem: 'ia' }, R]; }
    if (L && !R) {
      this.genI(r, 'ia', d);
      return commutative ? [{ mem: 'ia' }, L] : [L, { mem: 'ia' }];
    }
    const off = this.tI(d);
    this.genI(l, `ti+${off}`, d);
    this.genI(r, 'ia', d + 1);
    return [{ mem: `ti+${off}` }, { mem: 'ia' }];
  }
  binI(e, dest, d) {
    const op = e.op;
    if (CMP_OPS.includes(op)) {
      const f = this.label(), done = this.label();
      this.cond(e, f, false, d);
      this.emit('lda #$ff', `bne ${done}`, `${f}:`, 'lda #0', `${done}:`, `sta ${dest}`, `sta ${dest}+1`);
      return;
    }
    if (op === 'and' || op === 'or' || op === '+' || op === '-') {
      const [L, R] = this.operandsI(e.l, e.r, d, op !== '-');
      const ins = { and: 'and', or: 'ora', '+': 'adc', '-': 'sbc' }[op];
      if (op === '+') this.emit('clc'); else if (op === '-') this.emit('sec');
      if (R.imm === 0 && (op === '+' || op === '-')) { this.move(L.mem ?? 'ia', dest); return; }
      this.emit(`lda ${this.opLo(L)}`, `${ins} ${this.opLo(R)}`, `sta ${dest}`, `lda ${this.opHi(L)}`, `${ins} ${this.opHi(R)}`, `sta ${dest}+1`);
      return;
    }
    if (op === '*') {
      const k = e.r.t === 'num' ? e.r.v : e.l.t === 'num' ? e.l.v : null;
      const other = e.r.t === 'num' ? e.l : e.r;
      if (k != null && k > 0 && Number.isInteger(Math.log2(k)) && k <= 256) {
        this.genI(other, 'ia', d);
        for (let i = 0; i < Math.log2(k); i++) this.emit('asl ia', 'rol ia+1');
        return this.move('ia', dest);
      }
      const off = this.tI(d);
      const L = this.simpleI(e.l);
      if (L) { this.genI(e.r, 'ia', d); this.emit(`lda ${this.opLo(L)}`, `sta ti+${off}`, `lda ${this.opHi(L)}`, `sta ti+${off}+1`); }
      else { this.genI(e.l, `ti+${off}`, d); this.genI(e.r, 'ia', d + 1); }
      this.emit(`ldx #${off}`, `jsr ${this.use('imul')}`);
      return this.move('ia', dest);
    }
    this.err(`cannot compile ${op}`);
  }
  fnI(e, dest, d) {
    const a = e.args[0];
    switch (e.name) {
      case 'peek':
        if (a.t === 'num') { const v = Math.floor(a.v); if (v < 0 || v > 65535) this.err('PEEK: the address is 0 to 65535'); return this.emit(`lda ${hex(v)}`, `sta ${dest}`, 'lda #0', `sta ${dest}+1`); }
        this.genAddr(a, d);
        return this.emit('ldy #0', 'lda (ia),y', `sta ${dest}`, 'lda #0', `sta ${dest}+1`);
      case 'len': this.genS(a, d); return this.emit('lda sa', `sta ${dest}`, 'lda #0', `sta ${dest}+1`);
      case 'asc': this.genS(a, d); this.emit(`jsr ${this.use('asc')}`); return this.move('ia', dest);
      case 'pos': return this.emit('sec', `jsr ${ROM.PLOT}`, `sty ${dest}`, 'lda #0', `sta ${dest}+1`);
      case 'fre': this.emit(`jsr ${this.use('fre')}`); return this.move('ia', dest);
      case 'int': return this.genI(a, dest, d);
      case 'abs': this.genI(a, 'ia', d); this.emit('lda ia+1', 'bpl +', 'sec', 'lda #0', 'sbc ia', 'sta ia', 'lda #0', 'sbc ia+1', 'sta ia+1', '+'); return this.move('ia', dest);
      case 'sgn': this.genI(a, 'ia', d); this.emit('ldx #0', 'lda ia+1', 'bmi +', 'ora ia', 'beq ++', 'lda #1', 'bne ++', '+', 'lda #$ff', 'tax', '++', `sta ${dest}`, `stx ${dest}+1`); return;
      default: this.err(`${e.name.toUpperCase()}: cannot compile`);
    }
  }
  // an address 0..65535 in ia: an integer, a constant, an integer plus a constant, else a number
  genAddr(e, d = 0) {
    if (e.t === 'num') { const v = Math.floor(e.v); if (v < 0 || v > 65535) this.err('the address is 0 to 65535'); return this.emit(`lda #${v & 0xff}`, 'sta ia', `lda #${v >> 8}`, 'sta ia+1'); }
    if (typeOf(e) === 'i') return this.genI(e, 'ia', d);
    if (e.t === 'bin' && (e.op === '+' || e.op === '-') && e.r.t === 'num' && Number.isInteger(e.r.v) && e.r.v >= 0 && e.r.v <= 65535 && typeOf(e.l) === 'i') {
      this.genI(e.l, 'ia', d);
      const v = e.r.v;
      return this.emit(e.op === '+' ? 'clc' : 'sec', 'lda ia', `${e.op === '+' ? 'adc' : 'sbc'} #${v & 0xff}`, 'sta ia', 'lda ia+1', `${e.op === '+' ? 'adc' : 'sbc'} #${v >> 8}`, 'sta ia+1');
    }
    if (e.t === 'bin' && e.op === '+' && e.l.t === 'num' && Number.isInteger(e.l.v) && e.l.v >= 0 && e.l.v <= 65535 && typeOf(e.r) === 'i') return this.genAddr({ ...e, l: e.r, r: e.l }, d);
    this.genF(e, d);
    this.emit(`jsr ${ROM.GETADR}`, 'sty ia', 'sta ia+1');
  }
  // a byte 0..255 in A (ILLEGAL QUANTITY otherwise)
  genByte(e, d = 0) {
    if (e.t === 'num') { const v = Math.floor(e.v); if (v < 0 || v > 255) this.err('ILLEGAL QUANTITY: 0 to 255'); return this.emit(`lda #${v}`); }
    this.genI(e, 'ia', d);
    this.use('err');
    this.emit('lda ia+1', 'beq +', 'jmp rt_err_iq', '+', 'lda ia');
  }

  // ---- floating point: the FAC
  // an operand of the ROM's arithmetic in memory: a variable or a constant as it is, else null
  memF(e) {
    if (e.t === 'num') return this.fconst(e.v);
    if (e.t === 'var' && e.type === 'f' && e.name !== 'ti') return this.varOf(e.name, 'f').label;
    if (e.t === 'idx' && e.type === 'f') { const a = this.fixedElem(e); if (a != null) return a; }
    return null;
  }
  genF(e, d) {
    const t = typeOf(e);
    if (t === 's') this.err('type mismatch');
    if (t === 'i') {
      if (e.t === 'num') { const c = this.fconst(e.v); return this.emit(`lda #<${c}`, `ldy #>${c}`, `jsr ${ROM.MOVFM}`); }
      const s = this.simpleI(e);
      if (s?.mem) return this.emit(`ldy ${s.mem}`, `lda ${s.mem}+1`, `jsr ${ROM.GIVAYF}`);
      this.genI(e, 'ia', d);
      return this.emit('ldy ia', 'lda ia+1', `jsr ${ROM.GIVAYF}`);
    }
    switch (e.t) {
      case 'num': { const c = this.fconst(e.v); return this.emit(`lda #<${c}`, `ldy #>${c}`, `jsr ${ROM.MOVFM}`); }
      case 'var': {
        if (e.name === 'ti') return this.emit(`jsr ${this.use('ti')}`);
        const v = this.varOf(e.name, 'f');
        return this.emit(`lda #<${v.label}`, `ldy #>${v.label}`, `jsr ${ROM.MOVFM}`);
      }
      case 'idx': {
        const fixed = this.elemAddr(e, d);
        if (fixed != null) return this.emit(`lda #<${fixed}`, `ldy #>${fixed}`, `jsr ${ROM.MOVFM}`);
        return this.emit('lda ia', 'ldy ia+1', `jsr ${ROM.MOVFM}`);
      }
      case 'un': this.genF(e.e, d); return this.emit(`jsr ${ROM.NEGOP}`);
      case 'bin': {
        if (CMP_OPS.includes(e.op) || e.op === 'and' || e.op === 'or') { this.genI(e, 'ia', d); return this.emit('ldy ia', 'lda ia+1', `jsr ${ROM.GIVAYF}`); }
        let L = this.memF(e.l);
        if (!L) { this.genF(e.l, d); L = this.tF(d); this.emit(`ldx #<${L}`, `ldy #>${L}`, `jsr ${ROM.MOVMF}`); }
        this.genF(e.r, d + 1);
        const rom = { '+': ROM.FADD, '-': ROM.FSUB, '*': ROM.FMULT, '/': ROM.FDIV }[e.op];
        if (rom) return this.emit(`lda #<${L}`, `ldy #>${L}`, `jsr ${rom}`);
        if (e.op === '^') return this.emit(`lda #<${L}`, `ldy #>${L}`, `jsr ${ROM.CONUPK}`, 'lda $61', `jsr ${ROM.FPWRT}`);
        this.err(`cannot compile ${e.op}`);
        break;
      }
      case 'fn': {
        const a = e.args[0];
        if (FLOAT_FN[e.name]) { this.genF(a, d); return this.emit(`jsr ${FLOAT_FN[e.name]}`); }
        if (e.name === 'val') { this.genS(a, d); return this.emit(`jsr ${this.use('val')}`); }
        if (e.name === 'usr') { this.genF(a, d); return this.emit(`jsr ${this.use('usr')}`); }
        this.err(`${e.name.toUpperCase()}: cannot compile`);
        break;
      }
      case 'call': return this.call(e, d);
      default: this.err(`cannot compile ${e.t}`);
    }
  }
  // FN: the argument into the parameter (its value kept), the body, the parameter back
  call(e, d) {
    const def = this.fns.get(e.name);
    if (!def?.expr) this.err(`FN ${e.name.toUpperCase()}: not defined`);
    if (++this.fnDepth > 8) this.err(`FN ${e.name.toUpperCase()}: calls itself`);
    const p = this.varOf(def.param.name, def.param.type), save = `fs_${++this.aux}`;
    this.saves.push([save, p.size]);
    if (p.type === 'i') this.genI(e.arg, 'ia', d); else this.genF(e.arg, d);
    this.emit(`ldx #${p.size - 1}`, '-', `lda ${p.label},x`, `sta ${save},x`, 'dex', 'bpl -');
    if (p.type === 'i') this.move('ia', p.label); else this.emit(`ldx #<${p.label}`, `ldy #>${p.label}`, `jsr ${ROM.MOVMF}`);
    if (typeOf(def.expr) === 'i') this.genI(def.expr, 'ia', d); else this.genF(def.expr, d);
    this.emit(`ldx #${p.size - 1}`, '-', `lda ${save},x`, `sta ${p.label},x`, 'dex', 'bpl -');
    this.fnDepth--;
  }

  // ---- strings: sa
  genS(e, d) {
    if (typeOf(e) !== 's') this.err('type mismatch');
    switch (e.t) {
      case 'str': { const c = this.sconst(e.bytes); return this.emit(`lda #${e.bytes.length}`, 'sta sa', `lda #<${c}+1`, 'sta sa+1', `lda #>${c}+1`, 'sta sa+2'); }
      case 'var': {
        if (e.name === 'ti$') return this.emit(`jsr ${this.use('tis')}`);
        const v = this.varOf(e.name, 's');
        return this.emit(`lda ${v.label}`, 'sta sa', `lda ${v.label}+1`, 'sta sa+1', `lda ${v.label}+2`, 'sta sa+2');
      }
      case 'idx': {
        const fixed = this.elemAddr(e, d);
        if (fixed != null) return this.emit(`lda ${fixed}`, 'sta sa', `lda ${fixed}+1`, 'sta sa+1', `lda ${fixed}+2`, 'sta sa+2');
        return this.emit('ldy #0', 'lda (ia),y', 'sta sa', 'iny', 'lda (ia),y', 'sta sa+1', 'iny', 'lda (ia),y', 'sta sa+2');
      }
      case 'bin': {
        const parts = catParts(e);
        const off = this.tS(d);
        this.genS(parts[0], d + 1);
        for (const p of parts.slice(1)) {
          this.pushS(off);
          this.genS(p, d + 1);
          this.emit(`ldx #${off}`, `jsr ${this.use('cat')}`);
        }
        return;
      }
      case 'fn': return this.fnS(e, d);
      default: this.err(`cannot compile ${e.t}`);
    }
  }
  pushS(off) { this.emit('lda sa', `sta ts+${off}`, 'lda sa+1', `sta ts+${off}+1`, 'lda sa+2', `sta ts+${off}+2`); }
  fnS(e, d) {
    const [a, b, c] = e.args;
    switch (e.name) {
      case 'chr$': this.genByte(a, d); return this.emit(`jsr ${this.use('chr')}`);
      case 'str$': this.genF(a, d); return this.emit(`jsr ${this.use('strs')}`);
      case 'left$': case 'right$': {
        const off = this.tS(d);
        this.genS(a, d + 1); this.pushS(off);
        this.genByte(b, d + 1);
        return this.emit(`ldx #${off}`, `jsr ${this.use(e.name === 'left$' ? 'left' : 'right')}`);
      }
      case 'mid$': {
        const off = this.tS(d), ioff = this.tI(d);
        this.genS(a, d + 1); this.pushS(off);
        this.genI(b, `ti+${ioff}`, d + 1);
        if (c) this.genByte(c, d + 1); else this.emit('lda #255');
        return this.emit(`ldx #${off}`, `ldy #${ioff}`, `jsr ${this.use('mid')}`);
      }
      default: this.err(`${e.name.toUpperCase()}: cannot compile`);
    }
  }

  // ---- arrays: the address of an element in ia, or a constant address (returned) when the index is constant
  fixedElem(e) {
    const a = this.arrayOf(e.name, e.type, e.args.length);
    if (e.args.length !== 1 || e.args[0].t !== 'num') return null;
    const i = Math.floor(e.args[0].v);
    if (i < 0 || i > a.dims[0]) this.err(`BAD SUBSCRIPT: ${e.name.toUpperCase()}(${i})`);
    return `${a.label}+${i * a.esize}`;
  }
  elemAddr(e, d) {
    const a = this.arrayOf(e.name, e.type, e.args.length);
    const f = this.fixedElem(e);
    if (f) return f;
    if (e.args.length === 1) {
      // one subscript: the check and the multiplication inline
      this.genI(e.args[0], 'ia', d);
      const max = a.dims[0];
      this.use('err');
      this.emit('lda ia+1', `cmp #${max >> 8}`, 'bcc +', 'bne ++', 'lda ia', `cmp #${max & 0xff}`, 'bcc +', 'beq +', '++', 'jmp rt_err_sub', '+');
      if (a.esize === 2) this.emit('asl ia', 'rol ia+1');
      else if (a.esize === 3) this.emit('lda ia', 'ldx ia+1', 'asl ia', 'rol ia+1', 'clc', 'adc ia', 'sta ia', 'txa', 'adc ia+1', 'sta ia+1');
      else this.emit('lda ia', 'ldx ia+1', 'asl ia', 'rol ia+1', 'asl ia', 'rol ia+1', 'clc', 'adc ia', 'sta ia', 'txa', 'adc ia+1', 'sta ia+1');
      this.emit('clc', 'lda ia', `adc #<${a.label}`, 'sta ia', 'lda ia+1', `adc #>${a.label}`, 'sta ia+1');
      return null;
    }
    const off = this.tI(d);
    e.args.forEach((x, k) => { this.tI(d + k); this.genI(x, `ti+${off + 2 * k}`, d + k); });
    this.emit(`lda #<${a.desc}`, `ldy #>${a.desc}`, `ldx #${off}`, `jsr ${this.use('aidx')}`);
    return null;
  }

  // ---- conditions: branch to L when the condition is `when` (true or false)
  cond(e, L, when, d = 0) {
    if (e.t === 'un' && e.op === 'not') return this.cond(e.e, L, !when, d);
    if (e.t === 'bin' && (e.op === 'and' || e.op === 'or')) {
      if ((e.op === 'and') !== when) { this.cond(e.l, L, when, d); this.cond(e.r, L, when, d); return; }
      const next = this.label();
      this.cond(e.l, next, !when, d); this.cond(e.r, L, when, d);
      this.code.push(`${next}:`);
      return;
    }
    if (e.t === 'bin' && CMP_OPS.includes(e.op)) {
      const op = when ? e.op : NOT_OP[e.op];
      if (e.strings) {
        const off = this.tS(d);
        this.genS(e.l, d + 1); this.pushS(off); this.genS(e.r, d + 1);
        this.emit(`ldx #${off}`, `jsr ${this.use('scmp')}`);
        return this.branchSign(op, L);
      }
      if (typeOf(e.l) === 'i' && typeOf(e.r) === 'i') return this.condI(e.l, e.r, op, L, d);
      let M = this.memF(e.l);
      if (!M) { this.genF(e.l, d); M = this.tF(d); this.emit(`ldx #<${M}`, `ldy #>${M}`, `jsr ${ROM.MOVMF}`); }
      this.genF(e.r, d + 1);
      this.emit(`lda #<${M}`, `ldy #>${M}`, `jsr ${ROM.FCOMP}`);
      return this.branchSign(op, L);
    }
    if (e.t === 'num') { if (!!e.v === when) this.emit(`jmp ${L}`); return; }
    if (typeOf(e) === 'i') { this.genI(e, 'ia', d); this.emit('lda ia', 'ora ia+1'); return this.branch(when ? 'bne' : 'beq', L); }
    this.genF(e, d);
    this.emit('lda $61');
    this.branch(when ? 'bne' : 'beq', L);
  }
  // A is the sign of right - left (0, 1, $ff): branch when left op right
  branchSign(op, L) {
    switch (op) {
      case '=': this.emit('cmp #0'); return this.branch('beq', L);
      case '<>': this.emit('cmp #0'); return this.branch('bne', L);
      case '<': this.emit('cmp #1'); return this.branch('beq', L);
      case '>=': this.emit('cmp #1'); return this.branch('bne', L);
      case '>': this.emit('cmp #$ff'); return this.branch('beq', L);
      case '<=': this.emit('cmp #$ff'); return this.branch('bne', L);
    }
  }
  // integers: compare and branch
  condI(l, r, op, L, d) {
    if (op === '>' || op === '<=') { [l, r] = [r, l]; op = op === '>' ? '<' : '>='; }
    const [A, B] = this.operandsI(l, r, d, op === '=' || op === '<>');
    if (op === '=' || op === '<>') {
      // equal: both bytes
      if (op === '=') {
        const no = this.label();
        this.emit(`lda ${this.opLo(A)}`, `cmp ${this.opLo(B)}`, `bne ${no}`, `lda ${this.opHi(A)}`, `cmp ${this.opHi(B)}`);
        this.branch('beq', L);
        this.code.push(`${no}:`);
      } else {
        this.emit(`lda ${this.opLo(A)}`, `cmp ${this.opLo(B)}`);
        this.branch('bne', L);
        this.emit(`lda ${this.opHi(A)}`, `cmp ${this.opHi(B)}`);
        this.branch('bne', L);
      }
      return;
    }
    // A < B: A - B negative (signed); A >= B: not
    this.emit(`lda ${this.opLo(A)}`, `cmp ${this.opLo(B)}`, `lda ${this.opHi(A)}`, `sbc ${this.opHi(B)}`, 'bvc +', 'eor #$80', '+');
    this.branch(op === '<' ? 'bmi' : 'bpl', L);
  }
}

/**
 * Compile a BASIC V2 program for the C64.
 * @param {string} text the source (line numbers, the {control codes} of basic.js)
 * @param {{ name?: string, srcLines?: number[] }} opts
 * @returns {{ ok, errors: [{ line, msg }], asm, prg, start, symbols, lines, listing, size }}
 */
export function compileBasic(text, { name = 'program', srcLines } = {}) {
  const tok = tokenize(text, { dialect: 'v2', srcLines });
  if (!tok.ok) return { ok: false, errors: tok.errors, asm: '' };
  const parsed = parseProgram(tok.prg, tok.lines);
  if (!parsed.ok) return { ok: false, errors: parsed.errors, asm: '' };
  const srcOf = n => tok.lines.find(l => l.number === n)?.src ?? null;
  let asm;
  try {
    asm = new Gen(parsed).generate();
  } catch (e) {
    if (e instanceof CompileError) return { ok: false, errors: [{ line: srcOf(e.basicLine), number: e.basicLine, msg: e.message }], asm: '' };
    throw e;
  }
  const file = `${name}.bas.a`;
  const r = assemble(file, { [file]: asm }, { cpu: '6510', format: 'cbm' });
  if (!r.ok) return { ok: false, errors: r.errors.map(e => ({ line: null, msg: `the compiler's code did not assemble (${file}:${e.line}): ${e.msg}` })), asm };
  const sym = n => r.symbols.find(s => s.name === n)?.value;
  const end = sym('vars_end') ?? r.end, top = sym('heap_hi') ?? 0xa000;
  if (end > top - 0x100) return { ok: false, errors: [{ line: null, msg: `OUT OF MEMORY: the program with its variables ends at ${hex(end)}, the strings need room below ${hex(top)}${top !== 0xa000 ? ' (POKE 56)' : ''}` }], asm };
  const lines = parsed.lines.map(l => ({ src: l.src, number: l.number, addr: sym(`L${l.number}`) }));
  return { ok: true, errors: [], asm, prg: r.output, start: r.start, end: r.end, exec: 0x080d, symbols: r.symbols, lines, listing: r.listing, viceLabels: r.viceLabels,
    size: r.output.length - 2, free: 0xa000 - end };
}
