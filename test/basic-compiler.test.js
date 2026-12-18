// the BASIC compiler (public/js/basic/compiler): the parser, the code, the programs in the real
// mimic-headless with MIMIC_TEST=1 (~/applications/mimic, else MIMIC)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { compileBasic, mflpt } from '../public/js/basic/compiler/compile.js';
import { parseProgram, typeOf } from '../public/js/basic/compiler/parse.js';
import { closure, CHUNKS } from '../public/js/basic/compiler/runtime.js';
import { tokenize } from '../public/js/basic/basic.js';

const parse = src => { const t = tokenize(src); assert.ok(t.ok, JSON.stringify(t.errors)); return parseProgram(t.prg, t.lines); };

test('floating point constants in the format of the ROM', () => {
  assert.deepEqual(mflpt(0), [0, 0, 0, 0, 0]);
  assert.deepEqual(mflpt(1), [0x81, 0, 0, 0, 0]);
  assert.deepEqual(mflpt(10), [0x84, 0x20, 0, 0, 0]);
  assert.deepEqual(mflpt(-1), [0x81, 0x80, 0, 0, 0]);
  assert.deepEqual(mflpt(0.5), [0x80, 0, 0, 0, 0]);
  assert.deepEqual(mflpt(Math.PI), [0x82, 0x49, 0x0f, 0xda, 0xa2]);
});

test('the parser: statements, the precedence of the operators, the types', () => {
  const p = parse('10 a%=1+2*3^2:b$="x"+chr$(65):if a%<>b% and not c then print "y";\n20 for i=1 to 10 step 2:next i:on x goto 10,20\n30 data 1,"a,b", c');
  assert.ok(p.ok, JSON.stringify(p.errors));
  const [l10, l20, l30] = p.lines;
  assert.equal(l10.stmts[0].t, 'let');
  assert.deepEqual(l10.stmts[0].expr, { t: 'num', v: 19, int: true });          // folded
  assert.equal(typeOf(l10.stmts[1].expr), 's');
  assert.equal(l10.stmts[1].expr.op, 'cat');
  const cond = l10.stmts[2].cond;
  assert.equal(cond.op, 'and');
  assert.equal(cond.l.op, '<>');
  assert.equal(cond.r.op, 'not');
  assert.deepEqual(l20.stmts[0].step, { t: 'num', v: 2, int: true });
  assert.deepEqual(l20.stmts[2].lines, [10, 20]);
  assert.deepEqual(l30.stmts[0].items.map(i => String.fromCharCode(...i.bytes)), ['1', 'A,B', 'C']);
  // the first two characters of a name count, the type is the suffix
  const q = parse('10 tally=1:talk=2:x$="":x%=1');
  assert.equal(q.lines[0].stmts[0].target.name, 'ta');
  assert.equal(q.lines[0].stmts[1].target.name, 'ta');
  assert.equal(q.lines[0].stmts[2].target.type, 's');
  assert.equal(q.lines[0].stmts[3].target.type, 'i');
});

test('the parser: errors with the line', () => {
  const p = parse('10 a=1\n20 b$=1\n30 list\n40 x=left$(1,2)');
  assert.equal(p.ok, false);
  assert.deepEqual(p.errors.map(e => e.number), [20, 30, 40]);
  assert.match(p.errors[0].msg, /type mismatch/);
  assert.match(p.errors[1].msg, /LIST is not compiled/);
});

test('a program compiles to a .prg with a SYS line, only the runtime it needs', () => {
  const r = compileBasic('10 print "hello world"');
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.deepEqual(Array.from(r.prg.subarray(0, 14)), [0x01, 0x08, 0x0b, 0x08, 0x0a, 0x00, 0x9e, 0x32, 0x30, 0x36, 0x31, 0x00, 0x00, 0x00]);
  assert.equal(r.prg[14], 0x4c);            // jmp rt_init at $080d
  assert.equal(r.exec, 0x080d);
  assert.ok(r.size < 500, `${r.size} bytes`);
  assert.ok(r.asm.includes('rt_prl:') && !r.asm.includes('rt_cat:') && !r.asm.includes('rt_gc:'));
  assert.deepEqual(r.lines.map(l => l.number), [10]);
  assert.equal(r.lines[0].addr, 0x0810);
  // the runtime's chunks name what they need
  for (const [n, c] of Object.entries(CHUNKS)) for (const d of c.deps) assert.ok(CHUNKS[d], `${n} needs ${d}`);
  assert.deepEqual(closure(['prn']), ['pz', 'prn']);
});

test('integer code: a loop is inline, a comparison branches, POKE of a constant is one instruction', () => {
  const r = compileBasic('10 for i%=1 to 100:s%=s%+i%:next\n20 if s%>5000 then poke 53280,0\n30 a%=peek(53281)*4');
  assert.ok(r.ok, JSON.stringify(r.errors));
  const asm = r.asm.split('\n').map(l => l.trim());
  assert.ok(asm.includes('inc v_i_i'));
  assert.ok(asm.includes('sta $d020'));
  assert.ok(asm.includes('lda $d021'));
  assert.ok(!asm.includes('jsr rt_next'), 'an integer loop needs no runtime');
  assert.ok(!r.asm.includes('$bba2'), 'no floating point');
  assert.ok(asm.includes('asl ia'), 'a multiplication by 4 is shifts');
});

test('floating point goes through the ROM, strings through the runtime', () => {
  const r = compileBasic('10 x=sqr(2)*3.5:a$=left$("abc",2)+str$(x):print a$;len(a$)');
  assert.ok(r.ok, JSON.stringify(r.errors));
  assert.ok(r.asm.includes('jsr $bf71') && r.asm.includes('jsr $ba28'));
  assert.ok(r.asm.includes('rt_cat:') && r.asm.includes('rt_left:') && r.asm.includes('rt_strs:') && r.asm.includes('rt_gc:'));
});

test('the errors of the compiler', () => {
  const err = src => { const r = compileBasic(src); assert.equal(r.ok, false, src); return r.errors[0]; };
  assert.match(err('10 goto 50').msg, /UNDEF'D STATEMENT/);
  assert.match(err('10 dim a(n)').msg, /constant sizes/);
  assert.match(err('10 next i%\n20 for i%=1 to 2:goto 10').msg, /NEXT/);
  assert.match(err('10 a=1\n20 a$=a').msg, /type mismatch/);
  assert.match(err('10 poke 70000,1').msg, /0 to 65535/);
  assert.equal(err('10 a=1\n20 a$=a').line, 2);
});

// --- the real machine: mimic-headless runs the programs, the screen is read from a save state
const mimicExe = () => process.env.MIMIC || path.join(os.homedir(), 'applications', 'mimic', process.platform === 'win32' ? 'mimic-headless.exe' : 'mimic-headless');

function runOnC64(prg, frames = 300) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nsbasic-'));
  const prgFile = path.join(dir, 'test.prg'), state = path.join(dir, 'test.state');
  fs.writeFileSync(prgFile, prg);
  execFileSync(mimicExe(), ['--machine', 'c64', '--prg', prgFile, '--run', '--frames', String(frames), '--save-state', state], { stdio: 'pipe' });
  const b = fs.readFileSync(state);
  const base = b.indexOf(Buffer.from([0x2f, 0x37]));
  const ram = b.subarray(base, base + 65536);
  fs.rmSync(dir, { recursive: true, force: true });
  const rows = [];
  for (let r = 0; r < 25; r++) {
    let l = '';
    for (let c = 0; c < 40; c++) { const v = ram[0x400 + r * 40 + c] & 0x7f; l += v === 32 ? ' ' : v < 32 ? String.fromCharCode(v + 64) : v < 64 ? String.fromCharCode(v) : '?'; }
    rows.push(l.trimEnd());
  }
  return rows;
}

test('the compiled program runs on the C64: numbers, strings, loops, arrays, DATA, errors', { skip: process.env.MIMIC_TEST !== '1' && 'MIMIC_TEST=1 runs mimic-headless' }, () => {
  const src = [
    '10 print "{clr}hello compiled"', '20 a%=5:b%=7', '30 print a%*b%;a%+b%,a%-b%', '40 for i%=1 to 10:s%=s%+i%:next', '50 print "sum";s%',
    '60 x=1.5:y=x*4+0.25', '70 print x;y;x/y;y^2', '80 a$="abc":b$=a$+"def"+chr$(33)', '90 print b$;len(b$);left$(b$,2);mid$(b$,3,2);right$(b$,1)',
    '100 if a%<b% then print "less"', '110 if a$="abc" and b%>=7 then print "both"', '120 dim z(3):z(2)=9:print z(2)',
    '130 for j=1 to 3:print j;:next:print', '140 read n$,v:print n$;v', '150 data hello,42.5', '160 gosub 500:print fn q(3)',
    '170 for k%=1 to 200:t$="":for l%=1 to 5:t$=t$+chr$(64+l%):next:next:print t$',
    '175 for i=0 to 3:read x:poke 828+i,x:next:print peek(828);peek(831):data 65,66,67,200', '180 z=1/0', '500 def fn q(x)=x*x:return',
  ].join('\n');
  const r = compileBasic(src);
  assert.ok(r.ok, JSON.stringify(r.errors));
  const rows = runOnC64(r.prg, 400);
  assert.deepEqual(rows.slice(0, 14), ['HELLO COMPILED', ' 35  12   -2', 'SUM 55', ' 1.5  6.25  .24  39.0625', 'ABCDEF! 7 ABCD!', 'LESS', 'BOTH', ' 9',
    ' 1  2  3', 'HELLO 42.5', ' 9', 'ABCDE', ' 65  200', '']);
  assert.equal(rows[14], '?DIVISION BY ZERO  ERROR IN 180');
  assert.equal(rows[15], 'READY.');
});

test('INPUT, GET and READ on the C64 (the keys from the keyboard buffer)', { skip: process.env.MIMIC_TEST !== '1' && 'MIMIC_TEST=1 runs mimic-headless' }, () => {
  const src = [
    '10 print "{clr}":poke 631,52:poke 632,50:poke 633,44:poke 634,72:poke 635,73:poke 636,13:poke 198,6', '20 input "values";a,b$:print a*2;b$;len(b$)',
    '30 poke 631,88:poke 198,1:get k$:print "key ";k$', '40 dim n$(2):read n$(1),n$(2):print n$(2);n$(1)', '50 data "one, two",three',
    '60 x%=3:for i%=10 to 1 step -3:x%=x%*2:next:print x%,i%', '70 for i=1 to 3:for j=1 to 2:s=s+i*j:next j,i:print s', '80 on 2 gosub 100,110:print "end"',
    '100 print "no":return', '110 print "two";:return',
  ].join('\n');
  const r = compileBasic(src);
  assert.ok(r.ok, JSON.stringify(r.errors));
  const rows = runOnC64(r.prg);
  assert.deepEqual(rows.slice(1, 8), ['VALUES? 42,HI', ' 84 HI 2', 'KEY X', 'THREEONE, TWO', ' 48       -2', ' 18', 'TWOEND']);
});

test('DATA of whole numbers is stored as bytes, POKE 56 sets the top of the strings', () => {
  const r = compileBasic('10 poke 55,0:poke 56,128:clr\n20 data 1,255,256,-3,1.5,"x",abc\n30 read a,b,c,d,e,f$,g$');
  assert.ok(r.ok, JSON.stringify(r.errors));
  const asm = r.asm.split('\n').map(l => l.trim());
  assert.deepEqual(asm.slice(asm.indexOf('rt_data:') + 1, asm.indexOf('rt_data:') + 8),
    ['!byte $fe, 1', '!byte $fe, 255', '!byte $ff, <256, >256', '!byte $ff, <65533, >65533', '!byte 3, 49, 46, 53', '!byte 1, 88', '!byte 3, 65, 66, 67']);
  assert.equal(r.symbols.find(s => s.name === 'heap_hi').value, 0x8000);
  assert.equal(compileBasic('10 print 1').symbols.find(s => s.name === 'heap_hi').value, 0xa000);
});
