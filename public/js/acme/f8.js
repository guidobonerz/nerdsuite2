// f8.js - the Fairchild F8 (3850) of the ACME compatible assembler (acme.js: !cpu f8) and its disassembler:
// the processor of the Fairchild Channel F and the Saba Videoplay.
//
// The mnemonics of Fairchild's "F8 Guide to Programming", as mimic's and rat's:
//   scratchpad  a register number 0-11, or J (9), HU (10), HL (11), or S, I, D: the register ISAR points at -
//               ISAR left alone, incremented, decremented:  lr a,3 · lr hu,a · as s · ds 5
//   lr          also between the registers: a,ku a,kl a,qu a,ql ku,a kl,a qu,a ql,a k,p p,k a,is is,a p0,q
//               q,dc dc,q dc,h h,dc w,j j,w
//   branches    bp bc bz bm bnc bnz bno br br7 with a target; bt mask,target and bf test,target for the other
//               tests - the displacement counts from its own address
//   words       dci, pi and jmp have the upper byte of their address first (!be16 for words in data)
//   ports       ins / outs: ports 0, 1 and 4-15 in one byte; in / out: any port

const IMPLIED = { pk: 0x0c, lm: 0x16, st: 0x17, com: 0x18, lnk: 0x19, di: 0x1a, ei: 0x1b, pop: 0x1c, inc: 0x1f, nop: 0x2b, xdc: 0x2c,
  clr: 0x70, am: 0x88, amd: 0x89, nm: 0x8a, om: 0x8b, xm: 0x8c, cm: 0x8d, adc: 0x8e };
const IMM = { li: 0x20, ni: 0x21, oi: 0x22, xi: 0x23, ai: 0x24, ci: 0x25, in: 0x26, out: 0x27 };
const ADDR = { pi: 0x28, jmp: 0x29, dci: 0x2a };
const SCRATCH = { ds: 0x30, as: 0xc0, asd: 0xd0, xs: 0xe0, ns: 0xf0 };
const BRANCH = { bp: 0x81, bc: 0x82, bz: 0x84, br7: 0x8f, br: 0x90, bm: 0x91, bnc: 0x92, bnz: 0x94, bno: 0x98 };
// the loads between the registers that are not lr a,r or lr r,a
const LR = { 'a,ku': 0x00, 'a,kl': 0x01, 'a,qu': 0x02, 'a,ql': 0x03, 'ku,a': 0x04, 'kl,a': 0x05, 'qu,a': 0x06, 'ql,a': 0x07, 'k,p': 0x08, 'p,k': 0x09,
  'a,is': 0x0a, 'is,a': 0x0b, 'p0,q': 0x0d, 'q,dc': 0x0e, 'dc,q': 0x0f, 'dc,h': 0x10, 'h,dc': 0x11, 'w,j': 0x1d, 'j,w': 0x1e };
const LR_ALIAS = { isar: 'is', pc0: 'p0', pc1: 'p', dc0: 'dc' };
const SCRATCH_NAMES = { j: 9, hu: 10, hl: 11, s: 12, i: 13, d: 14 };
const SCRATCH_OF = Object.fromEntries(Object.entries(SCRATCH_NAMES).map(([k, v]) => [v, k]));
const byOp = t => Object.fromEntries(Object.entries(t).map(([k, v]) => [v, k]));
const IMPLIED_OP = byOp(IMPLIED), IMM_OP = byOp(IMM), ADDR_OP = byOp(ADDR), BRANCH_OP = byOp(BRANCH), LR_OP = byOp(LR);

/** F8 mnemonics - for the statement parser, the editor and the docs. */
export const F8_MNEMONICS = [...Object.keys(IMPLIED), ...Object.keys(IMM), ...Object.keys(ADDR), ...Object.keys(SCRATCH), ...Object.keys(BRANCH),
  'lr', 'sr', 'sl', 'lisu', 'lisl', 'lis', 'ins', 'outs', 'bt', 'bf'];
export const F8_TABLE = Object.fromEntries(F8_MNEMONICS.map(m => [m, {}]));
/** The names of the registers in an operand (the editor colours them). */
export const F8_REGISTERS = ['a', 'w', 'is', 'j', 'h', 'hu', 'hl', 'k', 'ku', 'kl', 'q', 'qu', 'ql', 'p', 'p0', 'dc', 's', 'i', 'd'];

const isIdStart = c => !!c && /[A-Za-z_\u0080-￿]/.test(c);
const isIdChar = c => !!c && /[A-Za-z0-9_\u0080-￿]/.test(c);

// an operand: { name } when it is one word (a register, or a symbol - v is its value then), else { v }
function operand(asm, r) {
  r.ws();
  const s = r.save();
  let name = null;
  if (isIdStart(r.peek())) {
    const w = asm.readWord(r).toLowerCase();
    r.ws();
    const c = r.peek();
    if (c === '' || c === ',' || c === ';' || c === '\n' || c === '\r' || c === ':') name = w;
    r.restore(s);
  }
  return { name, at: s };
}

export function f8Instruction(asm, mn, r) {
  const ops = [];
  if (!r.eos()) {
    for (;;) {
      const o = operand(asm, r);
      // the word of a register is not read as a symbol; anything else is an expression
      o.reg = o.name != null && (o.name in SCRATCH_NAMES || o.name in LR_ALIAS || F8_REGISTERS.includes(o.name));
      if (o.reg) { asm.readWord(r); r.ws(); } else o.v = asm.expr(r);
      ops.push(o);
      r.ws();
      if (r.peek() !== ',') break;
      r.pos++;
    }
  }
  const nOps = n => { if (ops.length !== n) asm.err(n ? `"${mn}" takes ${n} operand${n > 1 ? 's' : ''}.` : `"${mn}" takes no operand.`); };
  const value = o => { if (o.reg) asm.err(`A value expected, not the register ${o.name.toUpperCase()}.`); return o.v; };
  // a number of lo..hi: the low bits of an opcode
  const small = (o, hi, what) => {
    const v = value(o), n = asm.toInt(v);
    if (!v.u && (n < 0 || n > hi)) asm.error(`${what} out of range: ${n} (0 to ${hi}).`);
    return n & hi;
  };
  const scratch = o => {
    if (o.reg) {
      if (!(o.name in SCRATCH_NAMES)) asm.err(`A scratchpad register expected (0 to 11, J, HU, HL, S, I or D), not ${o.name.toUpperCase()}.`);
      return SCRATCH_NAMES[o.name];
    }
    const n = asm.toInt(o.v);
    if (!o.v.u && (n < 0 || n > 14)) asm.error(`Scratchpad register out of range: ${n} (0 to 11, J, HU, HL, S, I or D).`);
    return n & 0x0f;
  };
  // a displacement counts from its own address, the byte after the opcode
  const branch = (op, o) => { const next = asm.pcVal() + 1; asm.emit(op); asm.branch(value(o), next); };

  if (mn in IMPLIED) { nOps(0); return asm.emit(IMPLIED[mn]); }
  if (mn in IMM) { nOps(1); const v = value(ops[0]); asm.emit(IMM[mn]); return asm.emitVal(asm.toInt(v), 1, v); }
  if (mn in ADDR) { nOps(1); const v = value(ops[0]); asm.emit(ADDR[mn]); return asm.emitVal(asm.toInt(v), 2, v, false, true); }
  if (mn in SCRATCH) { nOps(1); return asm.emit(SCRATCH[mn] | scratch(ops[0])); }
  if (mn in BRANCH) { nOps(1); return branch(BRANCH[mn], ops[0]); }
  switch (mn) {
    case 'lr': {
      nOps(2);
      const [d, s] = ops;
      const key = o => (o.reg ? LR_ALIAS[o.name] ?? o.name : null);
      const fixed = LR[`${key(d)},${key(s)}`];
      if (fixed != null) return asm.emit(fixed);
      if (key(d) === 'a') return asm.emit(0x40 | scratch(s));
      if (key(s) === 'a') return asm.emit(0x50 | scratch(d));
      return asm.err('"lr" loads A from or to a scratchpad register, or one of: a,ku a,kl a,qu a,ql ku,a kl,a qu,a ql,a k,p p,k a,is is,a p0,q q,dc dc,q dc,h h,dc w,j j,w.');
    }
    case 'sr': case 'sl': {
      nOps(1);
      const v = value(ops[0]), n = asm.toInt(v);
      if (!v.u && n !== 1 && n !== 4) asm.err(`"${mn}" shifts by 1 or 4, not by ${n}.`);
      return asm.emit((mn === 'sr' ? 0x12 : 0x13) + (n === 4 ? 2 : 0));
    }
    case 'lisu': nOps(1); return asm.emit(0x60 | small(ops[0], 7, 'ISAR digit'));
    case 'lisl': nOps(1); return asm.emit(0x68 | small(ops[0], 7, 'ISAR digit'));
    case 'lis': nOps(1); return asm.emit(0x70 | small(ops[0], 15, 'Short value'));
    case 'ins': case 'outs': {
      nOps(1);
      const n = small(ops[0], 15, 'Port');
      if (!ops[0].v.u && (n === 2 || n === 3)) asm.err(`"${mn}" has no port ${n}: ports 0, 1 and 4 to 15 ("${mn === 'ins' ? 'in' : 'out'}" takes any).`);
      return asm.emit((mn === 'ins' ? 0xa0 : 0xb0) | n);
    }
    case 'bt': nOps(2); return branch(0x80 | small(ops[0], 7, 'Test mask'), ops[1]);
    case 'bf': nOps(2); return branch(0x90 | small(ops[0], 15, 'Test'), ops[1]);
  }
  return asm.err(`Unknown F8 instruction "${mn}".`);
}

// the instruction of the bytes from get(0): { len, text }, or null where there is none (undefined: the bytes end)
function decode(get, addr) {
  const op = get(0), low = op & 0x0f;
  const h2 = n => '$' + n.toString(16).padStart(2, '0'), h4 = n => '$' + (n & 0xffff).toString(16).padStart(4, '0');
  const need = k => { const b = get(k); if (b === undefined) throw decode.TRUNC; return b; };
  const reg = () => (low === 15 ? null : SCRATCH_OF[low] ?? String(low));
  const withReg = m => { const g = reg(); return g == null ? null : { len: 1, text: m.replace('%', g) }; };
  const target = () => { const d = need(1); return h4(addr + 1 + (d < 128 ? d : d - 256)); };
  if (op in IMPLIED_OP) return { len: 1, text: IMPLIED_OP[op] };
  if (op in LR_OP) return { len: 1, text: `lr ${LR_OP[op]}` };
  if (op in IMM_OP) return { len: 2, text: `${IMM_OP[op]} ${h2(need(1))}` };
  if (op in ADDR_OP) return { len: 3, text: `${ADDR_OP[op]} ${h4(need(1) << 8 | need(2))}` };
  if (op in BRANCH_OP) return { len: 2, text: `${BRANCH_OP[op]} ${target()}` };
  if (op >= 0x12 && op <= 0x15) return { len: 1, text: `${op & 1 ? 'sl' : 'sr'} ${op < 0x14 ? 1 : 4}` };
  switch (op >> 4) {
    case 0x3: return withReg('ds %');
    case 0x4: return withReg('lr a,%');
    case 0x5: return withReg('lr %,a');
    case 0x6: return { len: 1, text: `${op & 8 ? 'lisl' : 'lisu'} ${op & 7}` };
    case 0x7: return { len: 1, text: `lis $${low.toString(16)}` };
    case 0x8: return op < 0x88 ? { len: 2, text: `bt ${op & 7},${target()}` } : null;
    case 0x9: return { len: 2, text: `bf $${low.toString(16)},${target()}` };
    case 0xa: return low === 2 || low === 3 ? null : { len: 1, text: `ins ${low}` };
    case 0xb: return low === 2 || low === 3 ? null : { len: 1, text: `outs ${low}` };
    case 0xc: return withReg('as %');
    case 0xd: return withReg('asd %');
    case 0xe: return withReg('xs %');
    case 0xf: return withReg('ns %');
  }
  return null;
}
decode.TRUNC = {};

/** Disassemble F8 code (the output assembles with the assembler above). */
export function disassembleF8(bytes, addr = 0) {
  const out = [];
  let i = 0;
  while (i < bytes.length) {
    const a = (addr + i) & 0xffff;
    let res = null;
    try { res = decode(k => (i + k < bytes.length ? bytes[i + k] : undefined), a); } catch (e) { if (e !== decode.TRUNC) throw e; }
    if (!res) {
      out.push({ addr: a, bytes: [bytes[i]], text: `!byte $${bytes[i].toString(16).padStart(2, '0')}` });
      i++;
      continue;
    }
    out.push({ addr: a, bytes: Array.from(bytes.slice(i, i + res.len)), text: res.text });
    i += res.len;
  }
  return out;
}
