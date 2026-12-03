// the NES, the SNES, the ColecoVision, the Vectrex, the Apple II and the Macintosh (mimic runs and debugs them),
// the files around a program (outputs.js) and what the build of a rat program does with a source (nsbuild.js)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PLATFORMS, platformOf, platformKin, canDebug, starterAsm, starterBasic, starterKick, HELLO_FONT, HELLO_TILES } from '../public/js/platforms.js';
import { assemble } from '../public/js/acme/acme.js';
import { adfImage, macBootDisk, trs80Cmd, appleBinary, amsdosBinary, MAC_BOOT_CODE, MAC_DISK_400K } from '../public/js/outputs.js';
import { ratSource, sourceSyntax, isCodeLine, defaultAssembler, ASSEMBLERS } from '../public/js/nsbuild.js';
import { symbolsFor, hasMemoryMap } from '../public/js/memmap.js';
import { videoOf } from '../public/js/video.js';
import { tokenize } from '../public/js/basic/basic.js';
import { DIALECTS } from '../public/js/basic/dialects.js';

const NEW = ['nes', 'snes', 'coleco', 'vectrex', 'apple2e', 'apple2plus', 'macplus'];

test('the new platforms: mimic runs them, the memory maps and the graphics are theirs', () => {
  for (const id of NEW) {
    const p = platformOf(id);
    assert.equal(p.id, id);
    assert.ok(p.mimic?.machine, id);
    assert.ok(canDebug(p), id);
    assert.ok(hasMemoryMap(id), id);
    assert.ok(symbolsFor(id).list.length > 10, id);
    assert.ok(videoOf(id).palette, id);
  }
  assert.equal(platformKin('apple2plus'), 'apple2e');
  assert.equal(platformOf('nes').mimic.machine, 'nes');
  assert.deepEqual(platformOf('apple2e').mimic.args, ['--option', 'slot6=none']);
  // the assembler of a new project: rat, but ACME for the MEGA65 (its 45GS02) and rat only for the Vectrex
  assert.equal(defaultAssembler(platformOf('c64')), 'rat');
  assert.equal(defaultAssembler(platformOf('mega65')), 'acme');
  assert.equal(defaultAssembler(platformOf('vectrex')), 'rat');
  assert.equal(ASSEMBLERS[0].id, 'rat');
});

test('the starters of the new machines: HELLO WORLD in the cartridge, the binary, the disk', () => {
  const build = id => { const p = platformOf(id); const r = assemble('main.asm', new Map([['main.asm', starterAsm(p)]]), { cpu: p.cpu }); assert.deepEqual(r.errors, [], id); return r; };
  const nes = build('nes');
  assert.equal(nes.output.length, 16 + 0x4000 + 0x2000);
  assert.deepEqual([...nes.output.subarray(0, 4)], [0x4e, 0x45, 0x53, 0x1a]);
  // the font in the CHR ROM: tile 1 (H) at its 16 bytes, bit plane 1 empty
  const chr = 16 + 0x4000;
  assert.deepEqual([...nes.output.subarray(chr + 16, chr + 24)], HELLO_FONT[1]);
  assert.deepEqual([...nes.output.subarray(chr + 24, chr + 32)], [0, 0, 0, 0, 0, 0, 0, 0]);
  const snes = build('snes');
  assert.equal(snes.output.length, 0x8000);
  assert.equal(String.fromCharCode(...snes.output.subarray(0x7fc0, 0x7fcb)), 'HELLO WORLD');
  const coleco = build('coleco');
  assert.deepEqual([...coleco.output.subarray(0, 2)], [0x55, 0xaa]);
  assert.equal(coleco.start, 0x8000);
  const apple = build('apple2e');
  assert.equal(apple.format, 'apple');
  assert.deepEqual([...apple.output.subarray(0, 4)], [0x00, 0x60, apple.output.length - 4, 0]);
  const mac = build('macplus');
  assert.equal(mac.format, 'macdsk');
  assert.equal(mac.output.length, MAC_DISK_400K);
  assert.deepEqual([...mac.output.subarray(0, 2)], [0x4c, 0x4b]);
  assert.equal(mac.output[MAC_BOOT_CODE], 0x41);        // lea boot(pc),a0: the code starts at its byte
  // the Vectrex: the 6809 is rat's, ACME says so
  const v = platformOf('vectrex');
  const r = assemble('main.asm', new Map([['main.asm', starterAsm(v)]]), { cpu: v.cpu });
  assert.ok(r.errors.some(e => /6809/.test(e.msg)));
  assert.ok(starterAsm(v).includes('Print_Str_d'));
  assert.equal(HELLO_TILES.length, 11);
});

test('outputs: the Macintosh boot blocks, the /CMD file, the Apple II binary, the AMSDOS header, the ADF', () => {
  const code = Uint8Array.from([0x2e, 0x3c, 0x12, 0x34, 0x56, 0x78, 0x60, 0xfe]);
  const mac = macBootDisk(code);
  assert.equal(mac.error, null);
  const img = mac.image, view = new DataView(img.buffer);
  assert.equal(view.getUint16(0), 0x4c4b);
  assert.equal(view.getUint16(2), 0x6000);               // BRA.W
  assert.equal(4 + view.getUint16(4), MAC_BOOT_CODE);    // to the code
  assert.equal(view.getUint16(6), 0x4418);               // the version that runs the code
  assert.equal(img[10], 6);                              // "System"
  assert.deepEqual([...img.subarray(MAC_BOOT_CODE, MAC_BOOT_CODE + 8)], [...code]);
  assert.ok(macBootDisk(new Uint8Array(2000)).warning);
  assert.ok(macBootDisk(new Uint8Array(MAC_DISK_400K)).error);
  const cmd = trs80Cmd(Uint8Array.from([1, 2, 3]), 0x7000, 0x7001);
  assert.deepEqual([...cmd], [0x01, 0x05, 0x00, 0x70, 1, 2, 3, 0x02, 0x02, 0x01, 0x70]);
  const big = trs80Cmd(new Uint8Array(300), 0x7000);
  assert.equal(big[0], 0x01); assert.equal(big[1], 254); assert.equal(big[256], 0x01); assert.equal(big[257], 50);
  assert.deepEqual([...appleBinary(Uint8Array.from([0x60]), 0x6000)], [0x00, 0x60, 0x01, 0x00, 0x60]);
  const ams = amsdosBinary(Uint8Array.from([0xc9]), 0x4000, 0x4000, 'main.bin');
  assert.equal(ams.length, 129);
  assert.equal(String.fromCharCode(...ams.subarray(1, 9)), 'MAIN    ');
  assert.equal(ams[0x15] | ams[0x16] << 8, 0x4000);
  assert.equal(ams[0x1a] | ams[0x1b] << 8, 0x4000);
  const adf = adfImage(code, 'hello');
  assert.equal(adf.image.length, 901120);
  assert.equal(String.fromCharCode(...adf.image.subarray(0, 3)), 'DOS');
});

test('a rat build: !to, !run and !init become comments (the Atari keeps !run), the exec is what !run named', () => {
  const r = ratSource('!cpu z80\n!to "x.bin", amsdos\n*= $4000\nstart: ret\n!run start ; here\n!init 5', platformOf('cpc6128'));
  assert.equal(r.run, 'start');
  assert.deepEqual(r.text.split('\n'), ['!cpu z80', '; (rat) !to "x.bin", amsdos', '*= $4000', 'start: ret', '; (rat) !run start ; here', '; (rat) !init 5']);
  const a = ratSource('!to "x.xex", xex\n!run start\n', platformOf('atari8'));
  assert.deepEqual(a.text.split('\n'), ['; (rat) !to "x.xex", xex', '!run start', '']);
  assert.equal(a.run, 'start');
  // the syntax of a source: the extension, a syntax line, what the text shows
  assert.equal(sourceSyntax('src/a.rat', 'nop'), 'rat');
  assert.equal(sourceSyntax('src/a.asm', '; x\n!cpu 6510\n lda #1'), 'acme');
  assert.equal(sourceSyntax('src/a.asm', '*= $0801\n lda #1'), 'acme');
  assert.equal(sourceSyntax('src/a.asm', '// kick\n.const X = 1\n lda #X'), 'kick');
  assert.equal(sourceSyntax('src/a.asm', '#import "x.asm"\n lda #1'), 'kick');
  assert.equal(sourceSyntax('src/a.asm', '.syntax kick\n lda #1'), 'kick');
  assert.equal(sourceSyntax('src/a.asm', ' lda #1\n rts'), 'acme');
  assert.equal(sourceSyntax('src/a.asm', starterKick(platformOf('c64'))), 'kick');
  assert.equal(sourceSyntax('src/a.asm', '*= $0810 "Main"\nstart: inc $d020\n jmp start\n'), 'acme');
  assert.equal(sourceSyntax('src/a.asm', '*= $0810 "Main"\n!loop: inc $d020\n jmp !loop-\n'), 'kick');
  // the directives of rat's dialect make no code
  assert.equal(isCodeLine('.org $c000'), false);
  assert.equal(isCodeLine('.platform nes'), false);
  assert.equal(isCodeLine('.for i in 0..8 { .byte i }'), false);
  assert.equal(isCodeLine('.copy:  move.l  (a0)+,(a1)+'), true);
  assert.equal(isCodeLine('start:  jsr Wait_Recal'), true);
});

test('Applesoft BASIC: a listing in capitals with CR line ends, HELLO WORLD', () => {
  assert.ok(DIALECTS.applesoft);
  assert.equal(platformOf('apple2e').basic[0], 'applesoft');
  const r = tokenize(starterBasic(platformOf('apple2e'), 'applesoft'), { dialect: 'applesoft' });
  assert.deepEqual(r.errors, []);
  assert.equal(r.format, 'apple-ascii');
  const text = String.fromCharCode(...r.listing);
  assert.ok(text.startsWith('10 REM HELLO WORLD IN APPLESOFT BASIC\r'));
  assert.ok(text.includes('PRINT "HELLO WORLD"\r'));
  assert.ok(!text.includes('\n'));
  // every BASIC starter says hello
  for (const p of PLATFORMS) for (const d of p.basic) assert.ok(/hello world/i.test(starterBasic(p, d)), `${p.id} ${d}`);
  for (const p of PLATFORMS) assert.ok(/HELLO WORLD/.test(starterAsm(p)), p.id);
});
