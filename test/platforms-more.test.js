// the machines added with mimic's later ones - the ZX Spectrum, the MSX, the TI-99/4A, the IMSAI 8080, the models
// of the PET, the Amiga, the CPC, the Atari, the Macintosh and the BBC Micro - their starters, the tape of the
// Spectrum (spectrum.js) and the BASIC dialects that came with them
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLATFORMS, FAMILIES, platformOf, platformKin, canDebug, starterAsm, starterBasic, cpuName } from '../public/js/platforms.js';
import { assemble } from '../public/js/acme/acme.js';
import { RAT_ONLY, defaultAssembler } from '../public/js/nsbuild.js';
import { symbolsFor, hasMemoryMap } from '../public/js/memmap.js';
import { videoOf } from '../public/js/video.js';
import { tokenize, detokenize } from '../public/js/basic/basic.js';
import { DIALECTS } from '../public/js/basic/dialects.js';
import { tapBlock, codeTap, programTap, tokenizeSpectrum, detokenizeSpectrum, number5 } from '../public/js/spectrum.js';

// the blocks of a .tap file: [{ flag, data }], each with a right checksum
function blocks(tap) {
  const out = [];
  for (let k = 0; k < tap.length;) {
    const n = tap[k] | tap[k + 1] << 8, b = tap.subarray(k + 2, k + 2 + n);
    assert.equal(b.reduce((x, y) => x ^ y, 0), 0, 'the checksum of a block');
    out.push({ flag: b[0], data: b.subarray(1, n - 1) });
    k += 2 + n;
  }
  return out;
}

test('every machine mimic runs: a family of the wizard, a memory map, a starter that says hello', () => {
  for (const p of PLATFORMS) {
    assert.ok(p.mimic?.machine, `${p.id}: mimic runs it`);
    assert.ok(canDebug(p), p.id);
    assert.ok(FAMILIES.some(f => f.id === p.family), `${p.id}: family ${p.family}`);
    assert.ok(hasMemoryMap(p.id), p.id);
    assert.ok(videoOf(p.id).palette, p.id);
    assert.ok(/HELLO WORLD/.test(starterAsm(p)), p.id);
    for (const d of p.basic) assert.ok(DIALECTS[d], `${p.id}: dialect ${d}`);
    if (p.like) assert.ok(PLATFORMS.some(x => x.id === p.like && !x.like), `${p.id} is like ${p.like}`);
  }
  for (const f of FAMILIES) assert.ok(PLATFORMS.some(p => p.family === f.id), `family ${f.id} has a machine`);
  assert.equal(new Set(PLATFORMS.map(p => p.id)).size, PLATFORMS.length);
});

test('the new models are like their machine and name mimic\'s model', () => {
  const models = { pet2001: ['pet', 'pet', '2001'], pet3032: ['pet', 'pet', '3032'], pet8032: ['pet', 'pet', '8032'], atari400: ['atari8', 'atari8', '400'], cpc664: ['cpc6128', 'cpc', '664'],
    amiga1000: ['amiga500', 'amiga', '1000'], amiga2000: ['amiga500', 'amiga', '2000'], amiga500plus: ['amiga500', 'amiga', '500plus'], amiga1200: ['amiga500', 'amiga', '1200'],
    macse: ['macplus', 'mac', 'se'], bbcbplus: ['bbcb', 'bbc', 'bplus'], bbcbplus128: ['bbcb', 'bbc', 'bplus128'], bbcmaster: ['bbcb', 'bbc', 'master'],
    spectrum128: ['spectrum48', 'spectrum', '128k'], spectrumplus2: ['spectrum48', 'spectrum', 'plus2'], msx2: ['msx1', 'msx', 'msx2'] };
  for (const [id, [kin, machine, model]] of Object.entries(models)) {
    const p = platformOf(id);
    assert.equal(p.id, id);
    assert.equal(platformKin(id), kin, id);
    assert.deepEqual([p.mimic.machine, p.mimic.model], [machine, model], id);
    assert.equal(symbolsFor(id).list.length, symbolsFor(kin).list.length, id);
    assert.equal(starterAsm(p).split('\n').slice(4).join('\n'), starterAsm({ ...platformOf(kin), start: p.start }).split('\n').slice(4).join('\n'), id);
  }
  assert.deepEqual(platformOf('amiga1200').cpus, ['68000', '68020']);
  assert.equal(platformOf('bbcmaster').cpu, '65c02');
  assert.deepEqual(platformOf('trs80m3').mimic, { machine: 'trs80', model: '3' });
  assert.deepEqual(platformOf('mega65').mimic, { machine: 'mega65' });
  assert.deepEqual(platformOf('imsai').mimic.args, ['--option', 'autostart=on']);
  // mimic's ids find the platform
  assert.equal(platformOf('spectrum').id, 'spectrum48');
  assert.equal(platformOf('msx').id, 'msx1');
});

test('the CPUs only rat assembles: the TI-99/4A and the IMSAI get rat, their starters are for it', () => {
  for (const id of ['ti99', 'imsai', 'vectrex']) {
    const p = platformOf(id);
    assert.ok(RAT_ONLY.has(p.cpu), id);
    assert.equal(defaultAssembler(p), 'rat', id);
    assert.match(starterAsm(p), /rat assembles the/);
  }
  assert.equal(cpuName('tms9900'), 'TMS9900');
  assert.equal(cpuName('8080'), '8080');
  assert.match(starterAsm(platformOf('ti99')), /!ti99\.header "HELLO WORLD", start/);
  assert.match(starterAsm(platformOf('imsai')), /out SIO_DATA/);
  assert.ok(!RAT_ONLY.has('z80') && !RAT_ONLY.has('68000'));
});

test('the Spectrum starter: a tape with a BASIC loader and the code; the MSX starter: a 16K cartridge', () => {
  const p = platformOf('spectrum48');
  const r = assemble('main.asm', new Map([['main.asm', starterAsm(p)]]), { cpu: p.cpu });
  assert.deepEqual(r.errors, []);
  assert.equal(r.format, 'tap');
  const b = blocks(r.output);
  assert.deepEqual(b.map(x => [x.flag, x.data.length === 17 ? x.data[0] : 'data']), [[0, 0], [0xff, 'data'], [0, 3], [0xff, 'data']]);
  // the loader: line 10, CLEAR 32767 : LOAD "" CODE : RANDOMIZE USR 32768 - it runs from line 10
  assert.equal(b[0].data[13] | b[0].data[14] << 8, 10);
  assert.equal(detokenizeSpectrum(r.output), '10 CLEAR 32767: LOAD "" CODE : RANDOMIZE USR 32768\n');
  // the code block: at $8000, ld a, 2 first
  assert.equal(b[2].data[13] | b[2].data[14] << 8, 0x8000);
  assert.deepEqual([...b[3].data.subarray(0, 2)], [0x3e, 0x02]);
  assert.equal(String.fromCharCode(...b[2].data.subarray(1, 11)), 'MAIN      ');
  assert.throws(() => codeTap(Uint8Array.of(0xc9), 0x4000), /screen/);
  const m = platformOf('msx1');
  const rom = assemble('main.asm', new Map([['main.asm', starterAsm(m)]]), { cpu: m.cpu });
  assert.deepEqual(rom.errors, []);
  assert.equal(rom.output.length, 0x4000);
  assert.equal(String.fromCharCode(rom.output[0], rom.output[1]), 'AB');
  assert.equal(rom.output[2] | rom.output[3] << 8, 0x4010);
});

test('Sinclair BASIC: tokens, numbers with their 5 bytes, a tape that runs from its first line', () => {
  assert.deepEqual(number5(10), [0, 0, 10, 0, 0]);
  assert.deepEqual(number5(65535), [0, 0, 0xff, 0xff, 0]);
  assert.deepEqual(number5(0.5), [0x80, 0, 0, 0, 0]);
  assert.deepEqual(number5(65536), [0x91, 0, 0, 0, 0]);
  const src = '10 REM hello\n20 PRINT AT 1,2;"go to"\n30 IF a>=1 THEN GO TO 20\n40 LET total=BIN 101+.5\n50 GOSUB 10: goto 20\n';
  const r = tokenizeSpectrum(src, 'demo');
  assert.deepEqual(r.errors, []);
  const b = blocks(r.bytes);
  assert.equal(b[0].data[13] | b[0].data[14] << 8, 10);                // LINE 10
  const prog = [...b[1].data];
  // 10 REM hello: the line number big endian, the length, REM, the text, ENTER
  assert.deepEqual(prog.slice(0, 11), [0, 10, 7, 0, 0xea, 0x68, 0x65, 0x6c, 0x6c, 0x6f, 0x0d]);
  // PRINT AT 1 [number] , 2 [number] ; "go to" - no token in the string
  assert.deepEqual(prog.slice(15, 18), [0xf5, 0xac, 0x31]);
  assert.ok(String.fromCharCode(...prog).includes('"go to"'));
  // >= and THEN and GO TO are tokens; total is a name, not TO
  assert.ok(prog.includes(0xc8) && prog.includes(0xcb) && prog.includes(0xec) && prog.includes(0xed));
  assert.ok(String.fromCharCode(...prog).includes('total'));
  // BIN 101: the digits, the value 5
  const bin = prog.indexOf(0xc4);
  assert.deepEqual(prog.slice(bin + 1, bin + 10), [0x31, 0x30, 0x31, 0x0e, 0, 0, 5, 0, 0]);
  assert.equal(detokenizeSpectrum(r.bytes), '10 REM hello\n20 PRINT AT 1,2;"go to"\n30 IF a>=1 THEN GO TO 20\n40 LET total= BIN 101+.5\n50 GO SUB 10: GO TO 20\n');
  // errors name the line of the source
  const bad = tokenizeSpectrum('10 PRINT "x\n5 CLS\nCLS\n');
  assert.deepEqual(bad.errors.map(e => e.line), [1, 2, 3]);
  assert.equal(bad.bytes, null);
  // through the dialect: the build's tokenizer and its way back
  const t = tokenize(starterBasic(platformOf('spectrum48'), 'sinclair'), { dialect: 'sinclair', name: 'hello' });
  assert.deepEqual(t.errors, []);
  assert.equal(t.format, 'spectrum-tap');
  assert.match(detokenize(t.listing, { dialect: 'sinclair' }), /^10 REM hello world in Sinclair BASIC\n20 BORDER 1: PAPER 7: INK 0: CLS\n/);
  assert.equal(programTap('x', [], { run: false }).length, 21 + 4);
  assert.equal(tapBlock(0xff, Uint8Array.of(1, 2))[5], 0xff ^ 1 ^ 2);
});

test('MSX BASIC and TI BASIC: listings with CR line ends, typed into the machine', () => {
  const m = tokenize(starterBasic(platformOf('msx1'), 'msx'), { dialect: 'msx' });
  assert.deepEqual(m.errors, []);
  assert.equal(m.format, 'msx-ascii');
  const text = String.fromCharCode(...m.listing);
  assert.ok(text.startsWith('10 REM HELLO WORLD IN MSX BASIC\r20 SCREEN 0:COLOR 15,4,4:CLS\r'));
  assert.ok(!text.includes('\n'));
  // keywords in capitals, names and strings as written, ' is a comment
  assert.equal(String.fromCharCode(...tokenize("10 print a$;\"hi\":locate x,y ' note print\n", { dialect: 'msx' }).listing), "10 PRINT a$;\"hi\":LOCATE x,y ' note print\r");
  const ti = tokenize(starterBasic(platformOf('ti99'), 'ti'), { dialect: 'ti' });
  assert.deepEqual(ti.errors, []);
  assert.equal(ti.format, 'ti-ascii');
  assert.ok(String.fromCharCode(...ti.listing).includes('110 CALL CLEAR\r120 PRINT "HELLO WORLD"\r'));
  // TI BASIC: everything in capitals, a line of four screen rows at most
  assert.equal(String.fromCharCode(...tokenize('100 call screen(c)\n', { dialect: 'ti' }).listing), '100 CALL SCREEN(C)\r');
  assert.match(tokenize(`100 PRINT "${'A'.repeat(110)}"\n`, { dialect: 'ti' }).errors[0].msg, /too long/);
  // BASIC V2 on a PET starts at $0401
  const pet = tokenize('10 print "hi"\n', { dialect: 'v2', machine: 'pet' });
  assert.deepEqual([pet.prg[0], pet.prg[1]], [0x01, 0x04]);
  assert.equal(DIALECTS.bbc.name, 'BBC BASIC');
});
