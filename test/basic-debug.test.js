// The BASIC debugger of mimic in the IDE (public/js/vice.js): the lines of a BASIC source and the line
// numbers of its build, and the line of the sources a stop is at.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as vice from '../public/js/vice.js';
import { tokenize } from '../public/js/basic/basic.js';
import { resolveLabels } from '../public/js/basic/labels.js';

// a build as nsbuild.js makes it of a BASIC source (basicLines: { src, number, addr })
const buildOf = (text, more = {}) => {
  const r = tokenize(text, { dialect: 'v2' });
  assert.ok(r.ok, JSON.stringify(r.errors));
  return { ok: true, kind: 'basic', main: 'src/main.bas', name: 'main', prg: r.prg, basicLines: r.lines, symbols: [], lines: [], ...more };
};

test('the lines of a BASIC source and the line numbers of its build', async () => {
  await vice.setBuild(buildOf('10 a=1\n\n20 gosub 100\n30 end\n100 return\n'));
  assert.equal(vice.basicLineOf('src/main.bas', 1), 10);
  assert.equal(vice.basicLineOf('src/main.bas', 2), null);            // an empty line makes none
  assert.equal(vice.basicLineOf('src/main.bas', 5), 100);
  assert.equal(vice.basicLineOf('src/other.bas', 1), null);
  assert.deepEqual(vice.basicSourceOf(20), { file: 'src/main.bas', line: 3 });
  assert.equal(vice.basicSourceOf(25), null);
});

test('the label mode: the numbers the build gave the lines', async () => {
  const numbered = resolveLabels('a=1\nloop:\na=a+1\ngoto loop\n');
  assert.deepEqual(numbered.errors, []);
  await vice.setBuild(buildOf(numbered.text));
  const n = vice.basicLineOf('src/main.bas', 3);
  assert.ok(n > 0);
  assert.deepEqual(vice.basicSourceOf(n), { file: 'src/main.bas', line: 3 });
});

test('where a stop is: the BASIC line of a BASIC build, else the line of the PC', async () => {
  await vice.setBuild(buildOf('10 a=1\n20 goto 10\n'));
  assert.deepEqual(vice.hereOf({ pc: 0xa7e1, basic: { mode: 'running', line: 20, statement: 0 } }), { file: 'src/main.bas', line: 2 });
  assert.equal(vice.hereOf({ pc: 0xa7e1, basic: { mode: 'direct', line: null, statement: null } }), null);
  assert.equal(vice.hereOf({ pc: 0xa7e1, basic: { mode: 'running', line: 99, statement: 0 } }), null);   // no line of the build
  assert.equal(vice.hereOf({ pc: 0xa7e1 }), null);                                                       // VICE: no BASIC position
  // an assembler build: the PC decides, whatever BASIC line the SYS came from
  await vice.setBuild({ ok: true, kind: 'asm', main: 'src/main.asm', symbols: [], lines: [{ file: 'src/main.asm', line: 7, addr: 0x0810, size: 2 }] });
  assert.deepEqual(vice.hereOf({ pc: 0x0811, basic: { mode: 'running', line: 10, statement: 0 } }), { file: 'src/main.asm', line: 7 });
  assert.equal(vice.basicLineOf('src/main.asm', 7), null);
  // a compiled BASIC program is machine code: no BASIC lines to stop at
  await vice.setBuild(buildOf('10 a=1\n', { compiled: true }));
  assert.equal(vice.basicBuild(), null);
  assert.equal(vice.basicLineOf('src/main.bas', 1), null);
});

test('the cartridge of a build: the BASIC extension its dialect comes on', () => {
  assert.equal(vice.cartridgeOf(buildOf('10 a=1\n', { dialect: 'simons' })), 'simons');
  assert.equal(vice.cartridgeOf(buildOf('10 a=1\n', { dialect: 'tsb' })), 'tsb');
  assert.equal(vice.cartridgeOf(buildOf('10 a=1\n', { dialect: 'v2' })), null);
  assert.equal(vice.cartridgeOf(buildOf('10 a=1\n', { dialect: 'tsb', compiled: true })), null);
  assert.equal(vice.cartridgeOf({ ok: true, kind: 'asm', main: 'src/main.asm' }), null);
  assert.equal(vice.cartridgeOf(null), null);
});

test('the machines whose BASIC mimic follows', () => {
  assert.equal(vice.canDebugBasic({ mimic: { machine: 'c64' } }), true);
  assert.equal(vice.canDebugBasic({ mimic: { machine: 'pet', model: '8032' } }), true);
  assert.equal(vice.canDebugBasic({ mimic: { machine: 'cpc' } }), false);
  assert.equal(vice.canDebugBasic({ emulator: { kind: 'emu' } }), false);
});
