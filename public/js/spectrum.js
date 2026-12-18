// spectrum.js - the tape files of the Sinclair ZX Spectrum: a .tap file is a row of blocks as the ROM saves
// them - a header (17 bytes: the type, the name, the length and two parameters) and the data, each with a
// flag byte before and a checksum after it. A BASIC program is stored in ASCII with its keywords as tokens
// ($A5-$FF) and every number literal followed by $0E and its value in 5 bytes.
//
//   tapBlock(flag, data)        a block of a .tap file
//   programTap(name, lines)     a BASIC program of tokenized lines [{ number, bytes }], run from its first line
//   codeTap(code, start, exec)  machine code behind a BASIC loader: CLEAR, LOAD "" CODE, RANDOMIZE USR exec
//   tokenizeSpectrum(text)      a BASIC listing -> { ok, errors, bytes (the .tap), lines }
//   detokenizeSpectrum(tap)     a .tap file -> the listing of its first program

// the tokens as the ROM lists them ($A3 and $A4: the 128K's)
export const TOKENS = {
  0xa3: 'SPECTRUM', 0xa4: 'PLAY', 0xa5: 'RND', 0xa6: 'INKEY$', 0xa7: 'PI', 0xa8: 'FN', 0xa9: 'POINT', 0xaa: 'SCREEN$', 0xab: 'ATTR', 0xac: 'AT',
  0xad: 'TAB', 0xae: 'VAL$', 0xaf: 'CODE', 0xb0: 'VAL', 0xb1: 'LEN', 0xb2: 'SIN', 0xb3: 'COS', 0xb4: 'TAN', 0xb5: 'ASN', 0xb6: 'ACS', 0xb7: 'ATN',
  0xb8: 'LN', 0xb9: 'EXP', 0xba: 'INT', 0xbb: 'SQR', 0xbc: 'SGN', 0xbd: 'ABS', 0xbe: 'PEEK', 0xbf: 'IN', 0xc0: 'USR', 0xc1: 'STR$', 0xc2: 'CHR$',
  0xc3: 'NOT', 0xc4: 'BIN', 0xc5: 'OR', 0xc6: 'AND', 0xc7: '<=', 0xc8: '>=', 0xc9: '<>', 0xca: 'LINE', 0xcb: 'THEN', 0xcc: 'TO', 0xcd: 'STEP',
  0xce: 'DEF FN', 0xcf: 'CAT', 0xd0: 'FORMAT', 0xd1: 'MOVE', 0xd2: 'ERASE', 0xd3: 'OPEN #', 0xd4: 'CLOSE #', 0xd5: 'MERGE', 0xd6: 'VERIFY',
  0xd7: 'BEEP', 0xd8: 'CIRCLE', 0xd9: 'INK', 0xda: 'PAPER', 0xdb: 'FLASH', 0xdc: 'BRIGHT', 0xdd: 'INVERSE', 0xde: 'OVER', 0xdf: 'OUT',
  0xe0: 'LPRINT', 0xe1: 'LLIST', 0xe2: 'STOP', 0xe3: 'READ', 0xe4: 'DATA', 0xe5: 'RESTORE', 0xe6: 'NEW', 0xe7: 'BORDER', 0xe8: 'CONTINUE',
  0xe9: 'DIM', 0xea: 'REM', 0xeb: 'FOR', 0xec: 'GO TO', 0xed: 'GO SUB', 0xee: 'INPUT', 0xef: 'LOAD', 0xf0: 'LIST', 0xf1: 'LET', 0xf2: 'PAUSE',
  0xf3: 'NEXT', 0xf4: 'POKE', 0xf5: 'PRINT', 0xf6: 'PLOT', 0xf7: 'RUN', 0xf8: 'SAVE', 0xf9: 'RANDOMIZE', 0xfa: 'IF', 0xfb: 'CLS', 0xfc: 'DRAW',
  0xfd: 'CLEAR', 0xfe: 'RETURN', 0xff: 'COPY',
};
const ENTER = 0x0d, NUMBER = 0x0e, REM = 0xea, BIN = 0xc4, DEF_FN = 0xce;
// the words, longest first; GOTO, GOSUB, CONT and RAND as other BASICs (and the ZX81) write them
const WORDS = [...Object.entries(TOKENS).filter(([, w]) => /^[A-Z]/.test(w)).map(([t, w]) => [w, Number(t)]),
  ['GOTO', 0xec], ['GOSUB', 0xed], ['DEFFN', 0xce], ['OPEN#', 0xd3], ['CLOSE#', 0xd4]].sort((a, b) => b[0].length - a[0].length);
const OPERATORS = [['<=', 0xc7], ['>=', 0xc8], ['<>', 0xc9]];
// the characters that are not ASCII's: the pound at $60, the copyright sign at $7F, the up arrow at $5E
const SPECIAL = new Map([['£', 0x60], ['©', 0x7f], ['↑', 0x5e]]);

// a number as the 5 bytes of the Spectrum: a whole number to 65535 as 0, its sign (0 or $FF), the value (low,
// high), 0; any other as the ZX81's float - the exponent + $80, then the mantissa in 4 bytes, big endian, its
// top bit replaced by the sign
export function number5(v) {
  if (!Number.isFinite(v)) throw new Error(`${v} is no number of the Spectrum`);
  if (Number.isInteger(v) && Math.abs(v) <= 65535) {
    const w = v < 0 ? 65536 + v : v;
    return [0, v < 0 ? 0xff : 0, w & 255, w >> 8 & 255, 0];
  }
  let e = Math.floor(Math.log2(Math.abs(v))) + 1;
  let m = Math.abs(v) / 2 ** e;
  if (m >= 1) { m /= 2; e++; } else if (m < 0.5) { m *= 2; e--; }
  let mant = Math.round(m * 2 ** 32);
  if (mant >= 2 ** 32) { mant /= 2; e++; }
  if (e + 128 < 1 || e + 128 > 255) throw new Error(`${v} is out of the range of the Spectrum`);
  return [e + 128, mant >>> 24 & 0x7f | (v < 0 ? 0x80 : 0), mant >>> 16 & 255, mant >>> 8 & 255, mant & 255];
}

// --- the tape -----------------------------------------------------------------------------------------

/** A block of a .tap file: its length, the flag (0: a header, $FF: data), the bytes, the XOR of them all. */
export function tapBlock(flag, data) {
  const out = new Uint8Array(data.length + 4);
  out[0] = (data.length + 2) & 255; out[1] = (data.length + 2) >> 8;
  out[2] = flag;
  out.set(data, 3);
  let sum = flag;
  for (const b of data) sum ^= b;
  out[out.length - 1] = sum;
  return out;
}

// the header of a file: type 0 a program (p1: the line it runs from, 32768 and more: none; p2: its length
// without variables), type 3 code (p1: its address, p2: 32768)
function header(type, name, length, p1, p2) {
  const h = new Uint8Array(17);
  h[0] = type;
  const n = String(name).toUpperCase().replace(/[^\x20-\x7e]/g, '').slice(0, 10).padEnd(10, ' ');
  for (let i = 0; i < 10; i++) h[1 + i] = n.charCodeAt(i);
  h[11] = length & 255; h[12] = length >> 8; h[13] = p1 & 255; h[14] = p1 >> 8; h[15] = p2 & 255; h[16] = p2 >> 8;
  return tapBlock(0x00, h);
}
const join = parts => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; } return out; };

// the program area of lines: the line number (big endian), the length of the text with its ENTER, the text
function programBytes(lines) {
  const out = [];
  for (const l of lines) out.push(l.number >> 8, l.number & 255, (l.bytes.length + 1) & 255, (l.bytes.length + 1) >> 8, ...l.bytes, ENTER);
  return Uint8Array.from(out);
}

/** The .tap of a BASIC program: LOAD "" loads it and runs it from its first line (run: false - it only loads). */
export function programTap(name, lines, { run = true } = {}) {
  const prog = programBytes(lines);
  return join([header(0, name, prog.length, run && lines.length ? lines[0].number : 32768, prog.length), tapBlock(0xff, prog)]);
}

/**
 * Machine code on tape behind a BASIC loader: 10 CLEAR start-1: LOAD "" CODE: RANDOMIZE USR exec - LOAD ""
 * loads the loader, the loader the code, and starts it; a RET goes back to BASIC.
 */
export function codeTap(code, start, exec = start, name = 'program') {
  if (start + code.length > 0x10000) throw new Error('the code does not fit the memory of the Spectrum');
  if (start < 0x5ccb + 200) throw new Error(`the code at $${start.toString(16)} lies in the screen, the system variables or the BASIC loader: start it at $6000 or above`);
  const loader = tokenizeLines(`10 CLEAR ${start - 1}: LOAD "" CODE : RANDOMIZE USR ${exec}`);
  const data = code instanceof Uint8Array ? code : Uint8Array.from(code);
  return join([programTap(name, loader.lines), header(3, name, data.length, start, 32768), tapBlock(0xff, data)]);
}

// --- the BASIC listing ------------------------------------------------------------------------------

const isLetter = c => /[A-Za-z]/.test(c ?? '');
const NUM = /^(\d+\.?\d*|\.\d+)(E[+-]?\d+)?/i;

// one line of the listing (after its number) -> { bytes } or { error }
function lineBytes(body) {
  const out = [];
  let i = 0, rem = false, ident = false, bin = false;
  const char = ch => {
    const c = SPECIAL.get(ch) ?? ch.charCodeAt(0);
    if (c < 0x20 || c > 0x7f) return `the Spectrum has no character "${ch}" (use {$xx} for its codes)`;
    out.push(c);
    return null;
  };
  const escape = () => {
    const close = body.indexOf('}', i);
    if (close < 0) return { error: `unterminated escape "${body.slice(i, i + 12)}"` };
    const name = body.slice(i + 1, close).toLowerCase();
    i = close + 1;
    if (/^\$[0-9a-f]{2}$/.test(name)) out.push(parseInt(name.slice(1), 16));
    else return { error: `unknown escape {${name}} - {$xx} is a code of the Spectrum (a colour control, a graphics character)` };
    return null;
  };
  while (i < body.length) {
    const ch = body[i];
    if (ch === '{') { const e = escape(); if (e) return e; continue; }
    if (rem) { const e = char(ch); if (e) return { error: e }; i++; continue; }
    if (ch === '"') {
      // a string: its characters as they are ("" in it is a quote)
      out.push(0x22);
      i++;
      while (i < body.length) {
        if (body[i] === '"' && body[i + 1] === '"') { out.push(0x22, 0x22); i += 2; continue; }
        if (body[i] === '"') break;
        if (body[i] === '{') { const e = escape(); if (e) return e; continue; }
        const e = char(body[i]);
        if (e) return { error: e };
        i++;
      }
      if (i >= body.length) return { error: 'the string has no closing "' };
      out.push(0x22);
      i++;
      continue;
    }
    if (ch === ' ') { ident = false; i++; continue; }
    const rest = body.slice(i).toUpperCase();
    const op = OPERATORS.find(([o]) => rest.startsWith(o));
    if (op) { out.push(op[1]); i += op[0].length; ident = false; continue; }
    // a keyword or a number where no name goes on (A1, TOTAL are names)
    if (!ident) {
      const kw = WORDS.find(([w]) => rest.startsWith(w) && (/[$#]$/.test(w) || !isLetter(rest[w.length])));
      if (kw) {
        out.push(kw[1]);
        i += kw[0].length;
        if (kw[1] === REM) { rem = true; if (body[i] === ' ') i++; }
        bin = kw[1] === BIN;
        continue;
      }
      // BIN 1010: the digits are binary
      const n = bin ? /^[01]+/.exec(rest) : NUM.exec(rest);
      if (n) {
        for (const c of n[0]) out.push(c.charCodeAt(0));
        try { out.push(NUMBER, ...number5(bin ? parseInt(n[0], 2) : Number(n[0]))); } catch (e) { return { error: e.message }; }
        i += n[0].length;
        bin = false;
        continue;
      }
    }
    bin = false;
    const e = char(ch);
    if (e) return { error: e };
    ident = isLetter(ch) || (ident && /\d/.test(ch));
    i++;
  }
  // DEF FN f(x): the ROM keeps room for the value of each parameter (the $0E and 5 bytes after its name)
  if (out.includes(DEF_FN)) {
    const at = out.indexOf(DEF_FN), open = out.indexOf(0x28, at), eq = out.indexOf(0x3d, at);
    if (open > 0 && eq > open) {
      const head = [];
      for (let k = open + 1; k < eq; k++) { head.push(out[k]); if ((out[k] === 0x2c || out[k] === 0x29) && k > open + 1 && out[k - 1] !== 0x28) head.splice(head.length - 1, 0, NUMBER, 0, 0, 0, 0, 0); }
      out.splice(open + 1, eq - open - 1, ...head);
    }
  }
  return { bytes: out };
}

// the lines of a listing -> { errors, lines: [{ src, number, addr, bytes }] }
function tokenizeLines(text) {
  const errors = [], lines = [];
  let prev = -1, addr = 0x5ccb;                    // PROG of a 48K Spectrum without Interface 1
  String(text ?? '').split(/\r\n|\r|\n/).forEach((raw, idx) => {
    const src = idx + 1;
    if (/^\s*$/.test(raw)) return;
    const m = /^\s*(\d+)\s*/.exec(raw);
    if (!m) return void errors.push({ line: src, msg: 'missing line number' });
    const number = Number(m[1]);
    if (number < 1 || number > 9999) return void errors.push({ line: src, msg: `line number ${m[1]} out of range (1-9999)` });
    if (number <= prev) return void errors.push({ line: src, msg: `line number ${number} is not greater than the line before (${prev})` });
    prev = number;
    const body = raw.slice(m[0].length).trimEnd();
    if (!body) return void errors.push({ line: src, msg: `line ${number} is empty` });
    const r = lineBytes(body);
    if (r.error) return void errors.push({ line: src, msg: r.error });
    lines.push({ src, number, addr, bytes: r.bytes });
    addr += r.bytes.length + 5;
  });
  return { errors, lines };
}

/** A listing -> { ok, errors, bytes: the .tap file (it runs from its first line), lines: [{ src, number, addr }] } */
export function tokenizeSpectrum(text, name = 'program') {
  const { errors, lines } = tokenizeLines(text);
  const bytes = errors.length ? null : programTap(name, lines);
  return { ok: !errors.length, errors, bytes, lines: lines.map(({ src, number, addr }) => ({ src, number, addr })) };
}

/** A .tap file -> the listing of its first BASIC program ('' when it holds none). */
export function detokenizeSpectrum(tap) {
  // the blocks: [{ flag, data }]
  const blocks = [];
  for (let k = 0; k + 2 <= tap.length;) {
    const n = tap[k] | tap[k + 1] << 8;
    if (n < 2 || k + 2 + n > tap.length) break;
    blocks.push({ flag: tap[k + 2], data: tap.subarray(k + 3, k + 1 + n) });
    k += 2 + n;
  }
  const h = blocks.findIndex(b => b.flag === 0 && b.data.length === 17 && b.data[0] === 0);
  if (h < 0 || !blocks[h + 1]) return '';
  const prog = blocks[h + 1].data.subarray(0, blocks[h].data[15] | blocks[h].data[16] << 8);
  const out = [];
  for (let k = 0; k + 4 <= prog.length;) {
    const number = prog[k] << 8 | prog[k + 1], len = prog[k + 2] | prog[k + 3] << 8;
    const body = prog.subarray(k + 4, k + 4 + len - 1);
    let s = '', quote = false, rem = false;
    for (let j = 0; j < body.length; j++) {
      const c = body[j];
      if (c === NUMBER && !rem && !quote) { j += 5; continue; }
      if (!rem && !quote && TOKENS[c]) {
        const w = TOKENS[c];
        s += /^[A-Z]/.test(w) ? `${s && !s.endsWith(' ') ? ' ' : ''}${w} ` : w;
        if (c === REM) rem = true;
        continue;
      }
      if (c === 0x22 && !rem) quote = !quote;
      const special = [...SPECIAL].find(([, code]) => code === c);
      s += special ? special[0] : c >= 0x20 && c < 0x7f && c !== 0x7b && c !== 0x7d ? String.fromCharCode(c) : `{$${c.toString(16).padStart(2, '0')}}`;
    }
    out.push(`${number} ${s.trimEnd()}`);
    k += 4 + len;
  }
  return out.length ? out.join('\n') + '\n' : '';
}
