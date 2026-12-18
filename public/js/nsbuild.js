// nsbuild.js - the project settings of nerdsuite and the build of a program: an assembler source with rat
// (on the server, backend/rat: ACME, KickAssembler and rat syntax for every CPU), with the ACME compatible
// assembler in the browser (acme/acme.js) or with KickAssembler (on the server, backend/kickass); a BASIC
// program with the tokenizer of its dialect (basic/basic.js, in the browser), or with the BASIC compiler
// (basic/compiler/compile.js: BASIC V2 on the C64 as machine code; compiled: { path: true }).
//
// The settings are the file nerdsuite.json of the project:
//   { "machine": "c64", "main": "src/main.asm", "dialects": { "src/hello.bas": "v2" }, "cpu": "6502",
//     "assembler": "rat", "assemblers": { "src/old.asm": "acme" } }
// main: the program that Build, Run and Debug make; without one the source in the editor.

import { assemble, disassemble } from './acme/acme.js';
import { tokenize } from './basic/basic.js';
import { compileBasic } from './basic/compiler/compile.js';
import { typedLength, tokenBased } from './basic/typed.js';
import { platformPref } from './platformprefs.js';
import { resolveLabels } from './basic/labels.js';
import { preprocess } from './basic/preprocess.js';
import { DIALECTS } from './basic/dialects.js';
import { allFiles, hasFile, readBinary, readText, writeText, isSource, toBase64, fromBase64 } from './project.js';
import { PLATFORMS, platformOf, platformKin, cpuName as cpuTitle } from './platforms.js';
import { adfImage, macBootDisk, trs80Cmd, appleBinary, amsdosBinary } from './outputs.js';
import { codeP } from './zx81.js';
import { codeTap } from './spectrum.js';

export const SETTINGS = 'nerdsuite.json';
export { disassemble };

// the machines: platforms.js (the settings call the platform 'machine')
export const MACHINES = PLATFORMS;
export const machineOf = platformOf;

// assembler: the assembler of the assembler sources - rat (the default), acme or kickass; assemblers: the one
// of a file of its own
const DEFAULTS = { machine: 'c64', main: null, dialects: {}, labelModes: {}, cpu: null, assembler: 'rat', assemblers: {} };
export const ASSEMBLERS = [{ id: 'rat', name: 'rat' }, { id: 'acme', name: 'ACME' }, { id: 'kickass', name: 'KickAssembler' }];
// the assembler a platform needs when it is not rat (the MEGA65: ACME's 45GS02), else the default
export const defaultAssembler = platform => platform?.assembler ?? 'rat';

export function readSettings() {
  try {
    const s = { ...DEFAULTS, ...(hasFile(SETTINGS) ? JSON.parse(readText(SETTINGS)) : {}) };
    // a machine by another of its names (mimic's "amiga", the launcher's "cpc"): the platform's id
    if (!PLATFORMS.some(p => p.id === s.machine)) {
      const p = platformOf(s.machine);
      if (p.mimic?.machine === s.machine || p.emulator.platform === s.machine) s.machine = p.id;
    }
    return s;
  } catch {
    return { ...DEFAULTS };
  }
}
export function writeSettings(change) {
  const s = { ...readSettings(), ...change };
  writeText(SETTINGS, JSON.stringify(s, null, 2) + '\n');
  return s;
}

export const isAsm = p => /\.(asm|a|s|inc|rat)$/i.test(p);
export const isBasic = p => /\.bas$/i.test(p);

// whether a BASIC file is in the label mode: labels instead of line numbers (labelModes: { path: true })
export const labelModeOf = (path, settings = readSettings()) => !!settings.labelModes?.[path];

// whether a BASIC file is compiled to machine code (compiled: { path: true }) - the BASIC compiler
// (basic/compiler/compile.js) knows BASIC V2 on the C64
export const canCompile = (path, settings = readSettings()) => settings.machine === 'c64' && dialectOf(path, settings) === 'v2';
export const compiledOf = (path, settings = readSettings()) => !!settings.compiled?.[path] && canCompile(path, settings);

// the dialect of a BASIC file: its own, else the first of the machine
export function dialectOf(path, settings = readSettings()) {
  const d = settings.dialects?.[path];
  return d && DIALECTS[d] ? d : platformOf(settings.machine).basic[0] ?? 'v2';
}

// the assembler of a source: its own, else the project's (KickAssembler only for the 6502 family)
export function assemblerOf(path, settings = readSettings()) {
  const a = settings.assemblers?.[path] ?? settings.assembler ?? 'rat';
  return ASSEMBLERS.some(x => x.id === a) ? a : 'rat';
}

// the syntax a source is written in: 'acme', 'kick' (KickAssembler) or 'rat' (rat's own dialect) - a .rat
// file, a file of KickAssembler, else what its text shows: ACME's !pseudo ops and *=, KickAssembler's
// .directives, // comments and #import; ACME when nothing tells
export function sourceSyntax(path, text = null, settings = readSettings()) {
  if (/\.rat$/i.test(path)) return 'rat';
  if (assemblerOf(path, settings) === 'kickass') return 'kick';
  const t = text ?? (hasFile(path) ? readText(path) : '');
  const m = /^\s*(?:[!.])?syntax\s+(acme|kick|rat)\b/im.exec(t.slice(0, 4096));
  if (m) return m[1].toLowerCase();
  // KickAssembler's marks first (both syntaxes write *=): .directives, #import, // comments, BasicUpstart, !multi: labels
  if (/^\s*(\.(byte|word|text|const|var|label|pc|import|importonce|macro|fill|encoding|segment|segmentdef|eval|cpu|org|platform|include|namespace|function|pseudocommand|struct|enum|print|if|for|while)\b|#import\b|#define\b|\/\/|:?BasicUpstart2?\s*\(|![a-z_]\w*:)/im.test(t)) return 'kick';
  if (/^\s*![a-z]/im.test(t)) return 'acme';
  return 'acme';
}

// the files the assembler can read: the sources as text, the rest as bytes. over: Map path -> text
// of the editors that is not saved yet
export function assemblerFiles(over = new Map()) {
  const files = new Map();
  for (const p of allFiles()) {
    if (p.startsWith('reference/')) continue;
    files.set(p, isSource(p) ? readText(p) : readBinary(p));
  }
  for (const [p, t] of over) files.set(p, t);
  return files;
}

const baseName = p => p.split('/').pop().replace(/\.[^.]*$/, '');

// the lines of a BASIC program longer than the screen editor of the machine takes (max, 0: no limit) -
// warnings: the program is built, but it could not be typed in. The length is the keys of the line
// (basic/typed.js): a BASIC of tokens with its keywords as short as they can be typed, one of text as written
export function longLines(text, max, dialect) {
  if (!max) return [];
  const out = [];
  text.split('\n').forEach((l, k) => {
    const n = typedLength(l, dialect);
    if (n > max) out.push({ line: k + 1, length: n });
  });
  return out;
}
const BASIC_EXT = { 'atascii-lst': 'lst', 'cpc-ascii': 'bas', 'zx81-p': 'p', 'trs80-ascii': 'bas', 'bbc-ascii': 'bas', 'apple-ascii': 'bas',
  'spectrum-tap': 'tap', 'msx-ascii': 'bas', 'ti-ascii': 'bas' };

// build a program: { ok, kind: 'asm' | 'basic', main, name, file: { name, bytes, format }, prg (a cbm
//   .prg: a program VICE loads), start, exec, errors: [{ file, line, col, msg, severity }], symbols,
//   lines, viceLabels, listing, basicLines }
export function buildProgram(main, { over = new Map(), settings = readSettings() } = {}) {
  if (!main) return { ok: false, main, errors: [{ file: null, line: null, msg: 'no program to build: open a source or set the main program' }] };
  const text = over.get(main) ?? (hasFile(main) ? readText(main) : null);
  if (text == null) return { ok: false, main, errors: [{ file: main, line: null, msg: `${main} is not in the project` }] };
  const name = baseName(main);
  const platform = platformOf(settings.machine);
  if (isBasic(main)) {
    const dialect = dialectOf(main, settings);
    // the label mode: the lines get their numbers first (basic/labels.js), the line count stays
    // the directives first (basic/preprocess.js): #define, @if / @else / @end, DATA @embed - every line
    // remembers the line of the source it came from
    const labelMode = labelModeOf(main, settings);
    const pp = preprocess(text, { defines: settings.defines ?? '', labelMode, readFile: p => (hasFile(p) ? readBinary(p) : null) });
    const flat = pp.lines.map(l => l.text).join('\n'), srcLines = pp.lines.map(l => l.src);
    const labeled = labelMode ? resolveLabels(flat) : null;
    const fromFlat = e => ({ ...e, line: e.line != null ? srcLines[e.line - 1] ?? e.line : null });
    // compiled: machine code with a SYS line (basic/compiler); the lines may be as long as they like
    if (compiledOf(main, settings)) {
      const before = [...pp.errors, ...(labeled?.errors ?? []).map(fromFlat)];
      let c;
      try {
        c = before.length ? { ok: false, errors: [] } : compileBasic(labeled ? labeled.text : flat, { name, srcLines });
      } catch (e) {
        c = { ok: false, errors: [{ line: null, msg: `the compiler failed: ${e.message}` }], asm: '' };
      }
      const errors = [...before, ...c.errors].map(e => ({ file: main, line: e.line ?? null, col: null, msg: e.msg ?? e.message, severity: 'error' }));
      return { ok: c.ok && !errors.length, kind: 'basic', compiled: true, main, name, dialect, platform: platform.id,
        file: c.prg && { name: `${name}.prg`, bytes: c.prg, format: 'cbm' }, prg: c.prg ?? null, start: c.start, end: c.end, exec: c.exec,
        errors, basicLines: c.lines ?? [], symbols: c.symbols ?? [], lines: [], listing: c.asm ?? '', viceLabels: c.viceLabels ?? '', size: c.size, free: c.free };
    }
    let r;
    try {
      // the machine of the dialect: where its programs start (BASIC V2 on the VIC-20 and the PET), the name on a tape
      const kin = platformKin(platform.id);
      r = tokenize(labeled ? labeled.text : flat, { dialect, machine: DIALECTS[dialect]?.machines?.[kin] ? kin : undefined, srcLines, name });
      const before = [...pp.errors, ...(labeled?.errors ?? []).map(fromFlat)];
      if (before.length) r = { ...r, ok: false, errors: [...before, ...(r.errors ?? [])] };
    } catch (e) {
      r = { ok: false, errors: [{ line: e.line ?? null, msg: e.message }] };
    }
    const errors = (r.errors ?? []).map(e => ({ file: main, line: e.line ?? null, col: e.col ?? null, msg: e.msg ?? e.message, severity: 'error' }));
    // the lines too long to be typed in on the machine (the Settings: Editor › BASIC per platform)
    const max = platformPref(platform.id, 'basicLine');
    const warnings = longLines(labeled ? labeled.text : flat, max, dialect).map(l => ({ file: main, line: fromFlat(l).line, col: max + 1,
      msg: tokenBased(dialect)
        ? `the line takes ${l.length} keys to type, even with the keywords abbreviated: the ${platform.short} takes ${max} (Settings › Editor › BASIC and assembler per platform)`
        : `the line is ${l.length} characters long: the ${platform.short} takes ${max} as typed in (Settings › Editor › BASIC and assembler per platform)`,
      severity: 'warning' }));
    // a Commodore dialect gives a tokenized .prg; Atari BASIC and Locomotive BASIC a listing to ENTER / LOAD
    const bytes = r.prg ?? r.listing ?? null;
    const format = r.prg ? 'cbm' : r.format ?? 'text';
    const file = bytes && { name: `${name}.${r.prg ? 'prg' : BASIC_EXT[format] ?? 'txt'}`, bytes, format };
    return { ok: !!r.ok && !errors.length && !!bytes, kind: 'basic', main, name, dialect, platform: platform.id, file, prg: r.prg ?? null, start: r.start, errors: [...errors, ...warnings], basicLines: r.lines ?? [], symbols: [], lines: [] };
  }
  const assembler = assemblerOf(main, settings);
  if (assembler === 'kickass') return kickassBuild(main, name, platform, over);
  if (assembler === 'rat') return ratBuild(main, text, name, platform, over, settings);
  return acmeBuild(main, text, name, platform, over, settings);
}

// --- ACME: in the browser (acme/acme.js) ----------------------------------------------------------------------

// warnings: lines the build adds (rat not found: ACME in its place)
function acmeBuild(main, text, name, platform, over, settings, warnings = []) {
  const cpu = settings.cpu || platform.cpu;
  if (RAT_ONLY.has(platform.cpu)) {
    return { ok: false, kind: 'asm', main, name, platform: platform.id, symbols: [], lines: [],
      errors: [{ file: main, line: null, msg: `the ${cpuTitle(platform.cpu)} of the ${platform.name} is assembled by rat: choose it in the bar of the Code view (rat on the server: RAT in the Settings)`, severity: 'error' }] };
  }
  // without !to the output of the platform (a .xex, a CPC binary ...); !to decides for itself
  const hasTo = /^\s*!to\b/m.test(text);
  let r;
  try {
    r = assemble(main, assemblerFiles(over), { cpu, ...(hasTo ? {} : { format: platform.format }) });
  } catch (e) {
    r = { ok: false, errors: [{ file: main, line: null, msg: `assembler failed: ${e.message}` }] };
  }
  const errors = [
    ...warnings.map(msg => ({ file: main, line: null, msg, severity: 'warning' })),
    ...(r.errors ?? []).map(e => ({ ...e, severity: 'error' })),
    ...(r.warnings ?? []).map(e => ({ ...e, severity: 'warning' })),
  ];
  const out = r.output ?? null;
  const format = r.format ?? 'cbm';
  const outName = r.outputName ? r.outputName.split('/').pop() : `${name}.${format === 'cbm' ? 'prg' : platform.ext}`;
  // the program as VICE loads it: a cbm file has its load address, a plain one gets it
  let prg = null;
  if (out && format === 'cbm') prg = out;
  else if (out && format === 'plain' && platform.emulator.kind === 'vice') {
    prg = new Uint8Array(out.length + 2);
    prg[0] = r.start & 0xff; prg[1] = r.start >> 8;
    prg.set(out, 2);
  }
  return {
    ok: !!r.ok && !!out, kind: 'asm', assembler: 'acme', main, name: baseName(outName), platform: platform.id, file: out && { name: outName, bytes: out, format },
    prg, start: r.start, end: r.end, exec: r.exec ?? r.start, errors,
    symbols: r.symbols ?? [], lines: r.lines ?? [], viceLabels: r.viceLabels ?? '', listing: r.listing ?? '',
  };
}

// --- rat: on the server (backend/rat), ACME, KickAssembler and rat syntax for every CPU ---------------------

// whether the server has rat: { available, version } (asked once)
let ratStatusCache = null;
export async function ratStatus() {
  ratStatusCache ??= fetch('api/rat/status').then(r => r.json()).catch(() => ({ available: false }));
  return ratStatusCache;
}

// the platform of rat a machine's programs are assembled for, and the file rat writes: its own for the
// Commodore machines (prg) and the Atari 8-bit (xex, with !run and !init), the raw code (bin) for the others,
// wrapped here as the platform wants it (outputs.js: the AMSDOS header, the /CMD file, the boot disks ...)
// (the Amiga as generic: rat's amiga platform writes hunks, its raw output leaves out code placed in the RAM - the boot
// block code is wrapped here)
// a model takes the platform of the machine it is like (platformKin) unless it has its own here
const RAT_PLATFORMS = { c64: 'c64', c128: 'c128', vic20: 'vic20', plus4: 'plus4', c16: 'plus4', pet: 'pet', mega65: 'mega65', amiga500: 'generic',
  atari8: 'atari8', vcs: 'atari2600', cpc464: 'cpc', cpc6128: 'cpc', nes: 'nes', snes: 'snes', apple2e: 'apple2e', apple2plus: 'apple2',
  macplus: 'mac', coleco: 'coleco', vectrex: 'vectrex', zx81: 'zx81', trs80: 'generic', trs80m3: 'generic', bbcb: 'generic',
  spectrum48: 'spectrum', msx1: 'msx', msx2: 'msx2', ti99: 'ti99', imsai: 'imsai', videoplay: 'channelf' };
// the CPUs of rat by the names of the ACME assembler (m65 and its kin: rat's 45GS02)
const RAT_CPUS = { 6502: '6502', 6510: '6510', '65c02': '65c02', 65816: '65816', z80: 'z80', 68000: '68000', 68020: '68020', 6809: '6809',
  m65: '45gs02', 4502: '45gs02', '65ce02': '45gs02', tms9900: 'tms9900', 8080: '8080', arm2: 'arm2', f8: 'f8' };
// the CPUs only rat assembles: the ACME compatible assembler of the browser has none of them
export const RAT_ONLY = new Set(['6809', 'tms9900', '8080', 'arm2', '68020']);

// ACME sources for rat: !to is left out (rat is told the output), !run and !init as well except on the Atari
// (rat's RUNAD and INITAD) - the lines stay, as comments, so the line numbers hold; -> { text, run }: run is
// what !run named (a label or an address: the exec address of the build)
export function ratSource(text, platform) {
  const atari = platformKin(platform.id) === 'atari8';
  let run = null;
  const out = text.split('\n').map(line => {
    const m = /^(\s*)!(to|run|init)\b\s*(.*)$/i.exec(line);
    if (!m) return line;
    const op = m[2].toLowerCase();
    if (op === 'run') run ??= m[3].replace(/;.*$/, '').trim() || null;
    if (op !== 'to' && atari) return line;
    return `${m[1]}; (rat) !${op} ${m[3]}`;
  }).join('\n');
  return { text: out, run };
}

async function ratBuild(main, text, name, platform, over, settings) {
  const fail = msg => ({ ok: false, kind: 'asm', assembler: 'rat', main, name, platform: platform.id, errors: [{ file: main, line: null, msg, severity: 'error' }], symbols: [], lines: [] });
  const status = await ratStatus();
  if (!status.available) {
    if (RAT_ONLY.has(platform.cpu)) return fail(`rat was not found on the server: set RAT in the Settings (Tools) - rat assembles the ${cpuTitle(platform.cpu)} of the ${platform.name}`);
    return acmeBuild(main, text, name, platform, over, settings, ['rat was not found on the server (set RAT in the Settings, Tools): the ACME compatible assembler of nerdsuite assembled the program']);
  }
  const cpuName = settings.cpu && platform.cpus?.includes(settings.cpu) ? settings.cpu : platform.cpu;
  const cpu = RAT_CPUS[cpuName];
  if (!cpu) return fail(`rat has no ${cpuTitle(cpuName)}: the ${platform.name} needs ACME (the assembler select of the bar)`);
  // an older rat that has not got the CPU yet (the F8 of the Videoplay): the assembler of nerdsuite, when it has it
  if (status.cpus?.length && !status.cpus.includes(cpu) && !RAT_ONLY.has(cpuName)) {
    return acmeBuild(main, text, name, platform, over, settings, [`the rat found (${status.version ?? status.exe}) has no ${cpuTitle(cpuName)} yet: the ACME compatible assembler of nerdsuite assembled the program`]);
  }
  const enc = new TextEncoder();
  const files = {}, syntax = {};
  let run = null;
  for (const p of allFiles()) {
    if (p.startsWith('reference/')) continue;
    if (isAsm(p) || over.has(p)) {
      let t = over.get(p) ?? readText(p);
      const syn = isAsm(p) ? sourceSyntax(p, t, settings) : null;
      if (syn === 'acme') {
        const r = ratSource(t, platform);
        t = r.text;
        if (p === main) run = r.run;
      }
      if (syn) syntax[p] = syn;
      files[p] = toBase64(enc.encode(t));
    } else files[p] = toBase64(readBinary(p));
  }
  for (const [p, t] of over) files[p] ??= toBase64(enc.encode(t));
  const format = platform.format === 'cbm' ? 'prg' : platform.format === 'xex' ? 'xex' : 'bin';
  let r;
  try {
    const res = await fetch('api/rat/assemble', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ main, files, syntax, platform: RAT_PLATFORMS[platform.id] ?? RAT_PLATFORMS[platformKin(platform.id)] ?? 'generic', cpu, format, ext: format === 'bin' ? 'bin' : platform.ext }) });
    r = await res.json();
    if (!res.ok) return fail(r.error ?? `${res.status} ${res.statusText}`);
  } catch (e) {
    return fail(`the server does not answer: ${e.message}`);
  }
  const errors = (r.errors ?? []).map(e => ({ file: e.file ?? main, line: e.line ?? null, col: e.col ?? null, msg: e.msg, severity: e.severity ?? 'error' }));
  const raw = r.output ? fromBase64(r.output) : null;
  const symbols = r.symbols ?? [];
  const start = r.start ?? 0;
  // the exec address: what !run named (a label of the build, or a number), else rat's (the label start, else the first address)
  let exec = r.exec ?? start;
  if (run) {
    const v = parseAddress(run, { valueOf: n => symbols.find(s => s.name.toLowerCase() === String(n).toLowerCase())?.value }, 0xffffffff);
    if (v != null) exec = v;
    else errors.push({ file: main, line: null, msg: `!run ${run}: no such label of the build`, severity: 'error' });
  }
  // the file of the platform around rat's output
  let bytes = raw, prg = null;
  if (raw && !errors.some(e => e.severity === 'error')) {
    const wrap = (res, what) => { if (res.error) errors.push({ file: main, line: null, msg: res.error, severity: 'error' }); if (res.warning) errors.push({ file: main, line: null, msg: res.warning, severity: 'warning' }); return res.image; };
    switch (platform.format) {
      case 'cbm': prg = raw; break;
      case 'amsdos': bytes = amsdosBinary(raw, start, exec, `${name}.bin`); break;
      case 'zx81': try { bytes = codeP(raw, start, exec); } catch (e) { errors.push({ file: main, line: null, msg: e.message, severity: 'error' }); bytes = null; } break;
      case 'trs80': bytes = trs80Cmd(raw, start, exec); break;
      case 'adf': bytes = wrap(adfImage(raw, name)); break;
      case 'macdsk': bytes = wrap(macBootDisk(raw)); break;
      case 'apple': bytes = appleBinary(raw, start); break;
      case 'tap': try { bytes = codeTap(raw, start, exec, name); } catch (e) { errors.push({ file: main, line: null, msg: e.message, severity: 'error' }); bytes = null; } break;
      default: break;                   // xex, plain: as rat wrote it
    }
  }
  const ok = !!r.ok && !!bytes && !errors.some(e => e.severity === 'error');
  return {
    ok, kind: 'asm', assembler: 'rat', main, name, platform: platform.id, file: bytes && { name: `${name}.${platform.ext}`, bytes, format: platform.format },
    prg, start, end: r.end ?? start, exec, errors, symbols, lines: r.lines ?? [], viceLabels: r.viceLabels ?? '', listing: r.listing ?? '', log: r.log ?? '', command: r.command ?? '',
  };
}

// --- KickAssembler: on the server (backend/kickass), a Java program -----------------------------------

// whether the server has KickAssembler and Java: { available, version } (asked once)
let kickStatus = null;
export async function kickassStatus() {
  kickStatus ??= fetch('api/kickass/status').then(r => r.json()).catch(() => ({ available: false }));
  return kickStatus;
}

async function kickassBuild(main, name, platform, over) {
  const fail = msg => ({ ok: false, kind: 'asm', main, name, errors: [{ file: main, line: null, msg, severity: 'error' }], symbols: [], lines: [] });
  if (platform.cpu === 'z80' || platform.cpu === '68000') return fail(`KickAssembler makes 6502 code: the ${platform.name} needs ACME (!cpu ${platform.cpu})`);
  if (platform.family !== 'commodore') return fail(`KickAssembler writes .prg files for the Commodore machines: the ${platform.name} needs ACME (its ${platform.format} output)`);
  const enc = new TextEncoder();
  const files = {};
  for (const p of allFiles()) if (!p.startsWith('reference/')) files[p] = toBase64(over.has(p) ? enc.encode(over.get(p)) : readBinary(p));
  for (const [p, t] of over) files[p] ??= toBase64(enc.encode(t));
  let r;
  try {
    const res = await fetch('api/kickass/assemble', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ main, files }) });
    r = await res.json();
    if (!res.ok) return fail(r.error ?? `${res.status} ${res.statusText}`);
  } catch (e) {
    return fail(`the server does not answer: ${e.message}`);
  }
  const out = r.output ? fromBase64(r.output) : null;
  return {
    ok: !!r.ok && !!out, kind: 'asm', assembler: 'kickass', main, name: baseName(r.outputName ?? name), platform: platform.id,
    file: out && { name: r.outputName ?? `${name}.prg`, bytes: out, format: 'cbm' }, prg: out,
    start: r.start, end: r.end, exec: r.start, errors: r.errors ?? [],
    symbols: r.symbols ?? [], lines: r.lines ?? [], viceLabels: r.viceLabels ?? '', listing: r.listing ?? '', memory: r.memory ?? '',
  };
}

// --- the debug info of a build: addresses <-> source lines --------------------------------------

// whether an assembler source line holds an instruction - not data (!byte, .text ...), not *= or NAME =
export function isCodeLine(text) {
  const t = (text ?? '').replace(/;.*$|\/\/.*$/, '');
  // ACME: !byte ...; KickAssembler and rat: .byte, .text, .fill, .import, .org, .cpu ... (data and directives); both: *= and NAME =; the 68000: dc.w, ds.b, even
  if (/^\s*([A-Za-z_]\w*:|![\w]*:)?\s*\.(byte|by|word|wo|dword|dw|text|te|fill|fillword|lohifill|import|align|encoding|pc|db|long|quad|le16|be16|le24|be24|le32|be32|asciiz|petscii|screen|hex|res|ds|incbin|include|org|cpu|platform|syntax|setdp|a8|a16|i8|i16|endian|print|warn|error|assert|header|ines|chr|bank|run|init|amsdos|dsk|section|output|segment|segmentdef|const|var|label|eval|if|elif|else|ifdef|for|while|repeat|macro|fn|return|struct|enum|namespace|scope|pseudocommand|pseudopc|realpc|break|watch|once|eof|basicupstart|crt|disk|memblock|file|importonce|zp|define|errorif|asserterror|printnow)\b/i.test(t)) return false;
  if (/^\s*([.@]?[A-Za-z_]\w*:?\s+)?((dc|ds)\.[bwl]\b|even\s*$)/i.test(t)) return false;
  return !/^\s*([.@]?[A-Za-z_]\w*:?\s+|[+-]+\s+)?(!|\*\s*=|[.@]?[A-Za-z_]\w*\s*=)/.test(t);
}

// the address of each line of a build that makes bytes (instructions and data: !byte, !text, !binary ...)
// and of each label: file -> Map line -> address (lines of macro expansions are not their own)
export function codeAddresses(build) {
  const out = new Map();
  const set = (file, line, addr) => {
    if (!out.has(file)) out.set(file, new Map());
    if (!out.get(file).has(line)) out.get(file).set(line, addr);
  };
  for (const l of build?.lines ?? []) if (!l.macro && l.file && l.line) set(l.file, l.line, l.addr);
  // the labels: where they are, also alone on their line or before data (text: !scr ...)
  for (const s of build?.symbols ?? []) if (s.kind === 'label' && s.file && s.line) set(s.file, s.line, s.value);
  return out;
}

export function debugInfo(build) {
  const byAddr = new Map(), byLine = new Map(), labels = new Map(), names = new Map();
  for (const l of build?.lines ?? []) {
    if (l.macro) continue;
    if (!byAddr.has(l.addr)) byAddr.set(l.addr, { file: l.file, line: l.line, size: l.size });
    const key = `${l.file}:${l.line}`;
    if (!byLine.has(key)) byLine.set(key, []);
    byLine.get(key).push(l.addr);
  }
  for (const s of build?.symbols ?? []) {
    if (s.kind === 'set') continue;
    if (!labels.has(s.value)) labels.set(s.value, s.name);
    names.set(s.name.toLowerCase(), s.value);
  }
  return {
    // the source line of an address: exact, else the statement it lies in
    lineOf(addr) {
      if (byAddr.has(addr)) return byAddr.get(addr);
      for (let a = addr - 1; a >= addr - 3; a--) { const x = byAddr.get(a); if (x && a + (x.size ?? 1) > addr) return x; }
      return null;
    },
    addrsOf: (file, line) => byLine.get(`${file}:${line}`) ?? [],
    label: addr => labels.get(addr) ?? null,
    valueOf: name => names.get(String(name).toLowerCase()),
    labels,
  };
}

// an address typed by the user: $c000, 0xc000, 49152, %..., or a label of the build; mask: its width
// (the 68000's addresses $ffffff, its registers $ffffffff)
export function parseAddress(text, info, mask = 0xffff) {
  const t = String(text ?? '').trim();
  if (!t) return null;
  const cut = n => (mask > 0xffffff ? n >>> 0 : n & mask);
  let m;
  if ((m = /^\$([0-9a-f]+)$/i.exec(t)) || (m = /^0x([0-9a-f]+)$/i.exec(t))) return cut(parseInt(m[1], 16));
  if (/^\d+$/.test(t)) return cut(Number(t));
  if ((m = /^%([01]+)$/.exec(t))) return cut(parseInt(m[1], 2));
  if ((m = /^(.+?)\s*([+-])\s*(\$?[0-9a-f]+)$/i.exec(t))) {
    const base = parseAddress(m[1], info, mask), off = parseAddress(m[3], info, mask);
    if (base != null && off != null) return cut(m[2] === '+' ? base + off : base - off);
  }
  const v = info?.valueOf(t);
  return v == null ? null : cut(v);
}

export const hex2 = n => n.toString(16).padStart(2, '0');
export const hex4 = n => n.toString(16).padStart(4, '0');
