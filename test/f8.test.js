// the Fairchild F8 of the Saba Videoplay / the Fairchild Channel F: the assembler and the disassembler
// (acme/f8.js), the platform and its starter, the Disassembler view's analysis, the docs of the editor
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assemble, disassemble } from '../public/js/acme/acme.js';
import { F8_MNEMONICS } from '../public/js/acme/f8.js';
import { PLATFORMS, FAMILIES, platformOf, platformKin, starterAsm, cpuName, canDebug } from '../public/js/platforms.js';
import { RAT_ONLY, defaultAssembler, ratSource } from '../public/js/nsbuild.js';
import { disassembleAll, toSource, fileLayout } from '../public/js/disasm.js';
import { symbolsFor, includeSource } from '../public/js/memmap.js';
import { videoOf } from '../public/js/video.js';
import { mnemonicDoc, operationOf } from '../public/js/cpudocs.js';
import { mnemonics, cpus, lineTokens } from '../public/js/lang-acme.js';

const asm = (src, opts = {}) => assemble('main.asm', new Map([['main.asm', `!cpu f8\n${src}`]]), { format: 'plain', ...opts });
const hex = bytes => [...bytes].map(b => b.toString(16).padStart(2, '0')).join(' ');
const code = src => { const r = asm(`*= $0800\n${src}`); assert.deepEqual(r.errors, [], src); return hex(r.output); };

test('F8: every opcode disassembles to a text that assembles to it again', () => {
  const none = [];
  for (let op = 0; op < 256; op++) {
    const d = disassemble(Uint8Array.from([op, 0x34, 0x12]), 0x1000, 'f8')[0];
    if (d.text.startsWith('!byte')) { none.push(op); continue; }
    const r = asm(`*= $1000\n ${d.text}\n`);
    assert.deepEqual(r.errors, [], d.text);
    assert.deepEqual([...r.output], d.bytes, `$${op.toString(16)}: ${d.text}`);
  }
  // the opcodes without an instruction, as mimic's F8 has them
  assert.deepEqual(none, [0x2d, 0x2e, 0x2f, 0x3f, 0x4f, 0x5f, 0xa2, 0xa3, 0xb2, 0xb3, 0xcf, 0xdf, 0xef, 0xff]);
});

test('F8: the operands - scratchpad registers, the loads between registers, words, branches', () => {
  assert.equal(code(' lr a,3\n lr 3,a\n lr a,j\n lr hu,a\n lr a,hl\n lr s,a\n lr a,i\n lr d,a\n'), '43 53 49 5a 4b 5c 4d 5e');
  assert.equal(code(' lr a,ku\n lr kl,a\n lr k,p\n lr p,k\n lr a,is\n lr is,a\n lr p0,q\n lr q,dc\n lr dc,h\n lr h,dc\n lr w,j\n lr j,w\n'), '00 05 08 09 0a 0b 0d 0e 10 11 1d 1e');
  assert.equal(code(' LR A,IS\n LR ISAR,A\n LR PC1,K\n LR DC0,Q\n'), '0a 0b 09 0f', 'upper case, the other names of the registers');
  // words have their upper byte first; !word is ACME's (little endian), !be16 the F8's
  assert.equal(code(' dci $1234\n pi $00d0\n jmp $0802\n !word $1234\n !be16 $1234\n'), '2a 12 34 28 00 d0 29 08 02 34 12 12 34');
  assert.equal(code(' li $2a\n lis 5\n clr\n lisu 2\n lisl 7\n sr 1\n sl 1\n sr 4\n sl 4\n ins 0\n outs 5\n in $20\n out $0c\n'), '20 2a 75 70 62 6f 12 13 14 15 a0 b5 26 20 27 0c');
  // a displacement counts from its own address: br to itself is -1
  assert.equal(code('loop: br loop\n bnz loop\n bt 4,loop\n bf $c,loop\n bp next\nnext: br7 next\n'), '90 ff 94 fd 84 fb 9c f9 81 01 8f ff');
  // a symbol named like nothing of the F8 is a value, constants and expressions too
  assert.equal(code('COUNT = 5\nPORT = 4\n lr a,COUNT\n ds COUNT+1\n outs PORT\n li <$1234\n'), '45 36 b4 20 34');
  assert.ok(F8_MNEMONICS.includes('lr') && F8_MNEMONICS.includes('br7') && new Set(F8_MNEMONICS).size === F8_MNEMONICS.length);
});

test('F8: the errors the assembler tells', () => {
  const errs = src => asm(`*= $0800\n${src}`).errors.map(e => e.msg);
  assert.match(errs(' lr 3,4\n')[0], /"lr" loads A from or to a scratchpad register/);
  assert.match(errs(' ds 15\n')[0], /Scratchpad register out of range: 15/);
  assert.match(errs(' ds ku\n')[0], /scratchpad register expected/i);
  assert.match(errs(' sr 2\n')[0], /shifts by 1 or 4/);
  assert.match(errs(' ins 2\n')[0], /no port 2/);
  assert.match(errs(' lisu 8\n')[0], /ISAR digit out of range/);
  assert.match(errs(' li a\n')[0], /A value expected, not the register A/);
  assert.match(errs(' pop 1\n')[0], /takes no operand/);
  assert.match(errs(' br $0900\n')[0], /Target out of range/);
  assert.match(errs(' lda #1\n')[0], /not available for CPU "f8"|lda/i);
});

test('the Saba Videoplay and the Channel F: platforms of mimic with the F8, a family of the wizard', () => {
  const p = platformOf('videoplay');
  assert.deepEqual([p.cpu, p.format, p.ext, p.start], ['f8', 'plain', 'bin', 0x0800]);
  assert.deepEqual(p.mimic, { machine: 'channelf', model: 'videoplay' });
  assert.ok(canDebug(p));
  assert.ok(FAMILIES.some(f => f.id === p.family));
  for (const [id, model] of [['videoplay2', 'videoplay2'], ['channelf', 'channelf'], ['channelf2', 'channelf2']]) {
    assert.equal(platformKin(id), 'videoplay', id);
    assert.deepEqual(platformOf(id).mimic, { machine: 'channelf', model }, id);
    assert.equal(symbolsFor(id).list.length, symbolsFor('videoplay').list.length, id);
    assert.equal(starterAsm(platformOf(id)).split('\n').slice(1).join('\n'), starterAsm(p).split('\n').slice(1).join('\n'), id);
  }
  assert.equal(PLATFORMS.filter(x => x.mimic.machine === 'channelf').length, 4);
  // the F8 is rat's and nerdsuite's: a new project gets rat, ACME assembles it too
  assert.ok(!RAT_ONLY.has('f8'));
  assert.equal(defaultAssembler(p), 'rat');
  assert.equal(cpuName('f8'), 'F8');
  assert.equal(videoOf('videoplay').palette.name, 'Videoplay / Channel F');
  assert.equal(videoOf('channelf2').palette.colors.length, 8);
});

test('the starter of the Videoplay: a Videocart that clears the video RAM and plots HELLO WORLD', () => {
  const p = platformOf('videoplay'), src = starterAsm(p);
  assert.match(src, /HELLO WORLD on the Saba Videoplay/);
  const r = assemble('main.asm', new Map([['main.asm', src]]), { cpu: p.cpu });
  assert.deepEqual(r.errors, []);
  assert.equal(r.format, 'plain');
  assert.equal(r.start, 0x0800);
  assert.equal(r.outputName, 'main.bin');
  const out = r.output;
  assert.deepEqual([...out.subarray(0, 4)], [0x55, 0x2b, 0x20, 0x3f], '$55: a valid Videocart; li 63 at $0802');
  // the picture of the text at the end: 8 rows of 11 bytes, the H of the first row
  const text = r.symbols.find(s => s.name === 'text').value;
  assert.equal(out.length, text - 0x0800 + 88);
  assert.deepEqual([...out.subarray(text - 0x0800, text - 0x0800 + 11)], [0x66, 0x7e, 0x60, 0x60, 0x3c, 0x00, 0x63, 0x3c, 0x7c, 0x60, 0x78]);
  // plot ends with pop, the main program in a loop on itself
  const plot = r.symbols.find(s => s.name === 'plot').value, loop = r.symbols.find(s => s.name === 'loop').value;
  assert.deepEqual([...out.subarray(loop - 0x0800, loop - 0x0800 + 2)], [0x90, 0xff]);
  assert.equal(out[text - 0x0800 - 1], 0x1c, 'pop');
  assert.equal(disassemble(out.subarray(plot - 0x0800, plot - 0x0800 + 2), plot, 'f8')[1].text, 'outs 1');
  // for rat the !to line is a comment, the rest stays
  assert.match(ratSource(src, p).text, /^; \(rat\) !to "main\.bin", plain$/m);
});

test('the Disassembler view: a Videocart is traced from $0802, calls and branches followed, the BIOS named', () => {
  const file = asm(`*= $0800
        !byte $55, $2b
start:  li $c6
        lr 3, a
        pi $00d0
        dci table
        lm
        bz done
        pi sub
        jmp start
done:   br done
sub:    lr a, 3
        outs 5
        pop
table:  !byte 1, 2, 3
`).output;
  const lay = fileLayout('game.chf', file);
  assert.deepEqual([lay.base, lay.cpu, lay.machine, lay.entries], [0x0800, 'f8', 'videoplay', [0x0802]]);
  const opts = { base: lay.base, split: lay.split, entries: lay.entries, noBase: true, cpu: lay.cpu, machine: lay.machine };
  const r = disassembleAll(file, opts);
  const texts = r.lines.map(l => `${l.label ? l.label + ': ' : ''}${l.text}`);
  assert.deepEqual(texts, ['!byte $55, $2b', 'l_0802: li $c6', 'lr 3,a', 'pi BIOS_CLEAR', 'dci d_0819', 'lm', 'bz l_0814', 'pi l_0816', 'jmp l_0802',
    'l_0814: br l_0814', 'l_0816: lr a,3', 'outs 5', 'pop', 'd_0819: !byte $01, $02, $03']);
  // li $c6 is a value, not an address of the machine
  assert.ok(!r.lines[1].sym);
  // the source of it assembles to the same bytes
  const src = toSource(r, { ...opts, name: 'game.chf' });
  assert.match(src, /!cpu f8/);
  assert.match(src, /BIOS_CLEAR\s+= \$d0 /);
  const back = assemble('main.asm', new Map([['main.asm', src]]), { format: 'plain', cpu: 'f8' });
  assert.deepEqual(back.errors, [], src);
  assert.deepEqual([...back.output], [...file]);
  // the .bin a Videoplay project builds is a Videocart too; in another project it is a file like any
  assert.deepEqual([fileLayout('main.bin', file, 'channelf2').base, fileLayout('main.bin', file, 'channelf2').machine], [0x0800, 'channelf2']);
  assert.equal(fileLayout('main.bin', file, 'c64'), null);
  assert.equal(fileLayout('main.bin', file), null);
  // a file without $55 has no entry
  assert.deepEqual(fileLayout('x.chf', Uint8Array.from([0, 1, 2])).entries, []);
});

test('the memory map of the Videoplay: the ports, the BIOS, the include file', () => {
  const s = symbolsFor('videoplay');
  assert.equal(s.at(0x00d0).name, 'BIOS_CLEAR');
  assert.equal(s.at(0x0802).name, 'CART_START');
  assert.equal(s.at(0x2810).name, 'CART_RAM');
  assert.ok(s.list.some(x => x.port && x.name === 'PORT_ROW' && x.addr === 5));
  const inc = includeSource('videoplay', 'Saba Videoplay');
  assert.match(inc, /PORT_COLOUR\s+= \$0001/);
  const r = asm(`${inc}*= $0800\n outs PORT_COLUMN\n pi BIOS_CLEAR\n`);
  assert.deepEqual(r.errors, []);
  assert.equal(hex(r.output), 'b4 28 00 d0');
});

test('the editor: the F8 among the CPUs, its mnemonics with their docs, its registers coloured', () => {
  assert.ok(cpus().includes('f8'));
  const names = mnemonics('f8').map(m => m.name);
  assert.deepEqual(names, [...F8_MNEMONICS].sort());
  for (const m of mnemonics('f8')) assert.ok(m.desc && m.modes.length, m.name);
  const d = mnemonicDoc('f8', 'AS');
  assert.equal(d.title, 'as');
  assert.deepEqual(d.modes, [{ syntax: 'as r' }]);
  assert.deepEqual(d.flags.effects.map(e => e.name), ['O', 'Z', 'C', 'S']);
  assert.deepEqual(mnemonicDoc('f8', 'ni').flags.effects.map(e => `${e.name} ${e.effect}`), ['O cleared', 'Z changed', 'C cleared', 'S changed']);
  assert.deepEqual(mnemonicDoc('f8', 'lr').flags.effects, []);
  assert.equal(mnemonicDoc('f8', 'pop').modes[0].syntax, 'pop');
  assert.equal(mnemonicDoc('f8', 'lda'), null);
  assert.equal(operationOf('f8', 'inc'), null, 'not the 6502\'s INC');
  const cls = line => lineTokens(line, 'f8').filter(t => t.cls).map(t => `${t.cls.slice(4)}:${t.text}`);
  assert.deepEqual(cls('loop:   lr a, hu ; load'), ['name:loop', 'kw:lr', 'kw:a', 'kw:hu', 'comment:; load']);
  assert.deepEqual(cls('        lr a, count'), ['kw:lr', 'kw:a', 'sym:count']);
  assert.deepEqual(cls('        ds 5'), ['kw:ds', 'num:5']);
  assert.deepEqual(cls('        li s+1'), ['kw:li', 'sym:s', 'num:1']);
});
