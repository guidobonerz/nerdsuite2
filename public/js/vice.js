// vice.js - the browser side of the debugger: the emulator behind the server - VICE (backend/vice, its
// binary remote monitor) or mimic (backend/mimic, its own debug protocol), both under the same routes
// (api/vice/..., api/mimic/...) - the breakpoints of the sources and where the CPU stopped. Shared by
// the code view (breakpoints in the gutter, the line of the PC) and the debugger view. Which of the two
// debugs a machine: the Settings (Emulator per platform), else mimic when it is found, else VICE.
//
// The breakpoints are lines of the sources ({ file, line, enabled, condition }); while the emulator runs
// they are checkpoints at the addresses the last build put there (nsbuild.js: debugInfo). Other
// checkpoints - an address, a range read or written (a watchpoint) - are made in the debugger view.
//
// BASIC: mimic follows the interpreter of some machines (status.basic: the C64, the VIC-20, the PET - its
// debug protocol 11). A breakpoint of a BASIC source is then one of mimic's on the line number the build gave
// the line (build.basicLines), a stop carries where the program is (basic: { mode, line, statement }), and the
// line the program stopped at is the one of the source. A dialect that comes on a cartridge (Simons' BASIC,
// TSB - basic/dialects.js: cartridge) starts mimic's C64 with it plugged in: mimic then follows the extension
// too (its keywords in the listing, REPEAT and LOOP on the stack, EXEC as a GOSUB).

import { signal } from '../vendor/signals.js';
import { toBase64, fromBase64 } from './project.js';
import { debugInfo, isBasic } from './nsbuild.js';
import { DIALECTS } from './basic/dialects.js';

export const status = signal({ available: false, running: false, connected: false, stopped: false, pc: null });
export const stopped = signal(null);          // { pc, registers, basic } while the CPU is stopped, else null
export const here = signal(null);             // { file, line } of the PC - or of the BASIC line - while stopped
export const lastBuild = signal(null);        // the build loaded into VICE (or built last)
export const bpVersion = signal(0);           // read it to be drawn again when a breakpoint changes
export const log = signal([]);                // the last messages: [{ time, text, kind }]

let info = debugInfo(null);
export const debug = () => info;

const listeners = new Set();
export const onEvent = fn => { listeners.add(fn); return () => listeners.delete(fn); };
const fire = (type, data) => listeners.forEach(fn => fn(type, data));

export function addLog(text, kind = 'info') {
  log.value = [...log.value.slice(-199), { time: new Date(), text, kind }];
}

// the debugger the calls go to: 'vice' or 'mimic'
const NAMES = { vice: 'VICE', mimic: 'mimic' };
let backend = 'vice';
export const debuggerName = () => NAMES[backend];

async function call(method, path, body) {
  const res = await fetch(`api/${backend}/${path}`, { method, body: body && JSON.stringify(body), headers: body ? { 'Content-Type': 'application/json' } : {} });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `${res.status} ${res.statusText}`);
  return json;
}
export const vice = {
  get: path => call('GET', path),
  post: (path, body = {}) => call('POST', path, body),
  del: path => call('DELETE', path),
};

// --- the events of the server -----------------------------------------------------------------

let source = null;
export function connectEvents() {
  if (source || typeof EventSource === 'undefined') return;
  source = new EventSource(`api/${backend}/events`);
  source.addEventListener('status', e => { status.value = JSON.parse(e.data); if (!status.value.running) { stopped.value = null; here.value = null; } fire('status', status.value); });
  source.addEventListener('stopped', e => { const d = JSON.parse(e.data); onStopped(d); });
  source.addEventListener('resumed', e => { stopped.value = null; here.value = null; status.value = { ...status.value, stopped: false }; fire('resumed', JSON.parse(e.data)); });
  source.addEventListener('checkpoint', e => { const d = JSON.parse(e.data); fire('checkpoint', d); });
  source.addEventListener('jam', e => { const d = JSON.parse(e.data); addLog(`CPU JAM at $${(d.pc ?? 0).toString(16).padStart(4, '0')}`, 'error'); fire('jam', d); });
  source.addEventListener('exit', e => { stopped.value = null; here.value = null; status.value = { ...status.value, running: false, connected: false }; cpIds.clear(); basicIds.clear(); addLog(`${debuggerName()} has ended`); fire('exit', JSON.parse(e.data)); });
  source.addEventListener('log', e => addLog(JSON.parse(e.data).text));
  source.onerror = () => { /* the browser reconnects by itself */ };
}

function onStopped(d) {
  stopped.value = d;
  status.value = { ...status.value, stopped: true, pc: d.pc };
  here.value = hereOf(d);
  fire('stopped', d);
}

// the line of the sources a stop is at: the BASIC line of a BASIC program the interpreter runs, else the
// line of the PC
export function hereOf(d) {
  if (basicBuild() && d?.basic) return d.basic.mode === 'running' && d.basic.line != null ? basicSourceOf(d.basic.line) : null;
  const at = d?.pc != null ? info.lineOf(d.pc) : null;
  return at ? { file: at.file, line: at.line } : null;
}

// --- BASIC in mimic ------------------------------------------------------------------------------

// the BASIC debugger of the running machine: { dialect, granularity: 'statement' | 'line' }, else null
export const basicInfo = () => (backend === 'mimic' && status.value.running ? status.value.basic ?? null : null);
// the machines of mimic whose BASIC it follows (their emulator need not run to set a breakpoint)
const BASIC_MACHINES = new Set(['c64', 'vic20', 'pet']);
export const canDebugBasic = platform => !!platform?.mimic && (BASIC_MACHINES.has(platform.mimic.machine)
  || (!!basicInfo() && status.value.machine === platform.mimic.machine));
// the last build when it is a BASIC program of tokens (a compiled one is machine code: its lines are addresses)
export const basicBuild = () => { const b = lastBuild.value; return b?.kind === 'basic' && !b.compiled && b.ok ? b : null; };
// the BASIC line number of a line of the source (the label mode and DATA @embed: the first the line made), and back
export const basicLineOf = (file, line) => { const b = basicBuild(); return b?.main === file ? b.basicLines.find(l => l.src === line)?.number ?? null : null; };
export function basicSourceOf(number) {
  const b = basicBuild(), l = b?.basicLines.find(x => x.number === number);
  return l ? { file: b.main, line: l.src } : null;
}
// the cartridge a build needs in the machine: the one of the dialect of a BASIC program of tokens (Simons'
// BASIC, TSB), else null
export const cartridgeOf = build => (build?.kind === 'basic' && !build.compiled ? DIALECTS[build.dialect]?.cartridge ?? null : null);
// whether a breakpoint of mimic's BASIC debugger is one of the sources
export const isSourceBasicBreak = bp => [...basicIds.values()].includes(bp);

export async function refreshStatus() {
  try { status.value = await vice.get('status'); } catch { status.value = { available: false, running: false }; }
  return status.value;
}

// the debugger of a platform: 'vice' or 'mimic' - the calls and the events go there from now on - or 'emu'
// (the launcher runs it, backend/emu; nothing changes here). A Commodore machine (emulator.kind 'vice'): the
// one chosen in the Settings, else mimic when it is found, else VICE. The Atari 8-bit, the 2600, the CPC, the ZX81 and the Amiga: mimic when it
// is chosen or none is - debug: when it is found at all -, else their emulator
export async function chooseDebugger(platform, { debug = false } = {}) {
  const commodore = platform.emulator.kind === 'vice';
  let id = commodore ? 'vice' : 'emu';
  try {
    const t = await (await fetch('api/settings/tools')).json();
    const mimic = !!platform.mimic && !!t.tools?.find(x => x.key === 'MIMIC')?.available;
    const pref = t.platforms?.find(x => x.id === (commodore ? platform.id : platform.emulator.platform))?.preferred;
    if (commodore) id = pref || (mimic ? 'mimic' : 'vice');
    else if (mimic && (!pref || pref === 'mimic' || debug)) id = 'mimic';
  } catch { /* the server does not answer: VICE, or the launcher */ }
  if (!NAMES[id]) return id;
  if (id === backend) return backend;
  backend = id;
  stopped.value = null; here.value = null;
  cpIds.clear(); basicIds.clear();
  startedFor = null;
  if (source) { source.close(); source = null; connectEvents(); }
  await refreshStatus();
  return backend;
}

// --- breakpoints of the sources -----------------------------------------------------------------

const breakpoints = new Map();               // 'file:line' -> { file, line, enabled, condition }
const cpIds = new Map();                     // 'file:line' -> [checkpoint ids in VICE]
const basicIds = new Map();                  // 'file:line' of a BASIC source -> its breakpoint in mimic's BASIC debugger
const KEY = 'nerdsuite.breakpoints';

export function loadBreakpoints(project) {
  breakpoints.clear();
  try {
    for (const b of JSON.parse(sessionStorage.getItem(`${KEY}:${project}`) ?? '[]')) breakpoints.set(`${b.file}:${b.line}`, b);
  } catch { /* none */ }
  bpVersion.value++;
}
let projectKey = '';
export const setBreakpointProject = p => { projectKey = p ?? ''; loadBreakpoints(projectKey); };
function saveBreakpoints() {
  try { sessionStorage.setItem(`${KEY}:${projectKey}`, JSON.stringify([...breakpoints.values()])); } catch { /* private mode */ }
  bpVersion.value++;
}

export const allBreakpoints = () => [...breakpoints.values()];
export function breakpointMarks(file) {
  const out = new Map();
  for (const b of breakpoints.values()) if (b.file === file) out.set(b.line, b.enabled ? 'bp' : 'bp-off');
  return out;
}

export async function toggleBreakpoint(file, line) {
  const key = `${file}:${line}`;
  if (breakpoints.has(key)) {
    breakpoints.delete(key);
    await removeCheckpoints(key);
  } else {
    breakpoints.set(key, { file, line, enabled: true, condition: '' });
    await placeCheckpoints(key);
  }
  saveBreakpoints();
}

export async function updateBreakpoint(file, line, change) {
  const key = `${file}:${line}`, b = breakpoints.get(key);
  if (!b) return;
  Object.assign(b, change);
  await removeCheckpoints(key);
  if (b.enabled) await placeCheckpoints(key);
  saveBreakpoints();
}

export async function removeBreakpoint(file, line) {
  const key = `${file}:${line}`;
  breakpoints.delete(key);
  await removeCheckpoints(key);
  saveBreakpoints();
}

async function removeCheckpoints(key) {
  const ids = cpIds.get(key) ?? [], bp = basicIds.get(key);
  cpIds.delete(key); basicIds.delete(key);
  if (!status.value.running) return;
  for (const id of ids) await vice.del(`checkpoints/${id}`).catch(() => {});
  if (bp != null) await vice.del(`basic/breaks/${bp}`).catch(() => {});
}

async function placeCheckpoints(key) {
  const b = breakpoints.get(key);
  if (!b?.enabled || !status.value.running) return;
  if (isBasic(b.file)) {
    // a line of a BASIC program: where the interpreter enters it
    const number = basicLineOf(b.file, b.line);
    if (number == null || !basicInfo()) return;
    try { basicIds.set(key, (await vice.post('basic/breaks', { line: number })).bp); } catch (e) { addLog(`breakpoint ${b.file}:${b.line}: ${e.message}`, 'error'); }
    return;
  }
  const addrs = info.addrsOf(b.file, b.line);
  if (!addrs.length) return;
  const ids = [];
  for (const addr of addrs.slice(0, 1)) {           // the first byte of the line: where it starts
    try {
      const cp = await vice.post('checkpoints', { start: addr, end: addr, stop: true, enabled: true, exec: true, load: false, store: false, ...(b.condition ? { condition: b.condition } : {}) });
      ids.push(cp.id);
    } catch (e) { addLog(`breakpoint ${b.file}:${b.line}: ${e.message}`, 'error'); }
  }
  cpIds.set(key, ids);
}

// a new build: the addresses of the lines anew, and the breakpoints placed there
export async function setBuild(build) {
  lastBuild.value = build;
  info = debugInfo(build);
  if (!status.value.running) return;
  for (const key of new Set([...cpIds.keys(), ...basicIds.keys()])) await removeCheckpoints(key);
  for (const key of breakpoints.keys()) await placeCheckpoints(key);
}

// whether a checkpoint id is one of the breakpoints of the sources
export const isSourceCheckpoint = id => [...cpIds.values()].some(ids => ids.includes(id));

// --- running ------------------------------------------------------------------------------------

// the emulator started (or running) for the machine of a platform (platforms.js: emulator { machine, args }
// for VICE; mimic has a machine of its own for each platform: its id)
// cartridge: the BASIC extension mimic's C64 has plugged in (cartridgeOf), null: none - another one, or none
// where one was, is a new start
let startedFor = null;
export async function ensureRunning(platform, { cartridge = null } = {}) {
  if (await chooseDebugger(platform, { debug: true }) === 'emu') throw new Error(`${platform.name}: the debugger needs mimic`);
  const { machine, model, args = [] } = backend === 'mimic' ? platform.mimic : platform.emulator;
  if (backend !== 'mimic') cartridge = null;
  const s = await refreshStatus();
  if (s.running && s.machine === machine && startedFor === platform.id && (s.cartridge ?? null) === cartridge) return s;
  addLog(`starting ${debuggerName()} (${platform.name}${cartridge ? ` with the ${DIALECTS[cartridge]?.name ?? cartridge} cartridge` : ''})…`);
  status.value = await vice.post('start', { machine, model, args, ...(cartridge ? { cartridge } : {}) });
  startedFor = platform.id;
  cpIds.clear(); basicIds.clear();
  return status.value;
}

// load a build into the emulator and run it; debug: the breakpoints are placed first. format: the file of
// the build as mimic loads it (xex, atascii-lst, amsdos-bin, cpc-ascii, a26, adf, zx81-p - the names of the launcher), else the .prg
export async function runBuild(build, platform, { debug: withBreakpoints = true, format = null } = {}) {
  await ensureRunning(platform, { cartridge: cartridgeOf(build) });
  await setBuild(build);
  if (!withBreakpoints) for (const key of new Set([...cpIds.keys(), ...basicIds.keys()])) await removeCheckpoints(key);
  // BASIC breakpoints need the emulator that follows the interpreter
  else if (basicBuild() && !basicInfo() && allBreakpoints().some(b => b.enabled && b.file === build.main)) {
    addLog(`the breakpoints of ${build.main} are not placed: ${backend === 'mimic' ? 'this mimic does not follow the BASIC of the machine (it needs its debug protocol 11; the C64, the VIC-20, the PET)' : 'BASIC is debugged in mimic (the Settings: Emulator per platform)'}`, 'error');
  }
  if (format) {
    status.value = await vice.post('load', { name: build.file.name, data: toBase64(build.file.bytes), format, load: build.start, exec: build.exec });
    addLog(`${build.file.name} loaded and started`);
    return;
  }
  // a packed program (toolchain.js): the packed one runs, the debugger knows the unpacked one
  status.value = await vice.post('load', { name: build.name, prg: toBase64(build.runPrg ?? build.prg), run: true });
  addLog(`${build.name}.prg loaded and started`);
}

// count instructions from start, disassembled by the emulator (mimic: the 6809 of the Vectrex) -> [{ addr, bytes, text }]
export async function disassembleOn(start, count) {
  const r = await vice.get(`disasm?start=${start}&count=${count}`);
  return (r.lines ?? []).map(l => ({ addr: l.addr, bytes: l.bytes ?? [], text: l.text }));
}

export async function readMemory(start, end, bank = 0) {
  const r = await vice.get(`memory?start=${start}&end=${end}&bank=${bank}`);
  return fromBase64(r.data);
}
export async function writeMemory(start, bytes, bank = 0) {
  return vice.post('memory', { start, data: toBase64(bytes), bank });
}
