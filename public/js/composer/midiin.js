// midiin.js - the MIDI keyboard of the composer (composer.js): the keys of the MIDI inputs of the
// computer (Web MIDI: navigator.requestMIDIAccess) as notes of a song - a note on and a note off
// of any channel - and its controls: the knobs, the pads and the pedal of an Akai MPK mini
// (MPK_MINI: the controllers of its factory program), the program change and the pitch bend of
// any keyboard - the joystick of the MPK mini, left and right -, and its modulation (controller 1:
// the joystick up and down, the mod wheel of another keyboard).
// Velocity (the SID has no loudness of a note) and the other controllers are left out.

import { NOTES } from './song.js';

// what a MIDI message says of a key: {on, key} - null for everything else. A note on of
// velocity 0 is a note off. pad: true - it came on channel 10, the one of the drums: a pad of the
// MPK mini in note mode, whose keys send on another channel
const DRUMS = 9;
export function midiEvent(data) {
  if (!data || data.length < 3) return null;
  const status = data[0] & 0xf0;
  const pad = (data[0] & 0x0f) === DRUMS ? { pad: true } : {};
  if (status === 0x90) return { on: data[2] > 0, key: data[1] & 127, ...pad };
  if (status === 0x80) return { on: false, key: data[1] & 127, ...pad };
  return null;
}

// the controls of the Akai MPK mini, by its factory program (mk3; another program of the keyboard
// - Akai's editor - sends other numbers): the controllers of the eight knobs K1-K8, of the pads
// in CC mode (1-8 of bank A, then of bank B) and of the sustain pedal. In PROG CHANGE mode the
// pads send the programs 0-15
export const MPK_MINI = {
  knobs: [70, 71, 72, 73, 74, 75, 76, 77],
  pads: [16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31],
  sustain: 64,
  mod: 1,
};
// what a knob sets of the selected instrument (the keys of an instrument, song.js) and its largest value;
// INSTRUMENT: it chooses the instrument (the vibrato is the joystick's, up and down)
export const INSTRUMENT = 'instrument';
export const KNOBS = [['a', 15], ['d', 15], ['s', 15], ['r', 15], ['pulse', 4095], ['cutoff', 255], ['res', 15], [INSTRUMENT, 0]];
// what a pad does in CC mode: the names of the actions of the composer (composer.js)
export const PADS = ['play', 'loop', 'stop', 'record', 'undo', 'redo', 'up', 'down',
  'mute1', 'mute2', 'mute3', 'muteAll', 'insPrev', 'insNext', 'orderPrev', 'orderNext'];

// the pitch bend: its 14 bits (the middle is 8192) as -1..1, and how far it bends a note at most
export const BEND_SEMITONES = 2;
// the modulation: a vibrato of up to MOD_SEMITONES up and down, MOD_HZ times a second
export const MOD_SEMITONES = 0.5, MOD_HZ = 6;
const bendOf = (lsb, msb) => { const v = ((msb & 127) << 7 | (lsb & 127)) - 8192; return v / (v > 0 ? 8191 : 8192); };

// what a MIDI message says of a control: {bend} - the pitch bend, -1..1 -, {mod} - the modulation, 0..1 -, {program} - a program change -, {knob, value} - the
// knob 0-7 at 0..1 -, {pad, on} - the pad 0-15 goes down or up -, {sustain} - the pedal is down or
// up -; every controller with its number and value {cc, raw} - one that is none of them has only
// these; null for everything else
export function midiControl(data, map = MPK_MINI) {
  if (!data || data.length < 2) return null;
  const status = data[0] & 0xf0;
  if (status === 0xc0) return { program: data[1] & 127 };
  if (status === 0xe0) return data.length < 3 ? null : { bend: bendOf(data[1], data[2]) };
  if (status !== 0xb0 || data.length < 3) return null;
  const cc = data[1] & 127, value = data[2] & 127;
  if (cc === map.sustain) return { sustain: value >= 64, cc, raw: value };
  if (cc === (map.mod ?? MPK_MINI.mod)) return { mod: value / 127, cc, raw: value };
  const knob = map.knobs.indexOf(cc), pad = map.pads.indexOf(cc);
  if (knob >= 0) return { knob, value: value / 127, cc, raw: value };
  if (pad >= 0) return { pad, on: value > 0, cc, raw: value };
  return { cc, raw: value };
}

// the controllers of the keyboard of this computer, learned in the composer (the knobs turned,
// the pads hit, one after the other): kept by the browser, for every project
const MAP_KEY = 'composer-midi-map';
const numbers = (list, max) => (Array.isArray(list) ? list.filter(n => Number.isInteger(n) && n >= 0 && n < 128).slice(0, max) : null);
export function loadMidiMap() {
  try {
    const m = JSON.parse(localStorage.getItem(MAP_KEY) || 'null');
    return { knobs: numbers(m?.knobs, KNOBS.length) ?? MPK_MINI.knobs, pads: numbers(m?.pads, PADS.length) ?? MPK_MINI.pads, sustain: MPK_MINI.sustain, mod: MPK_MINI.mod };
  } catch { return { ...MPK_MINI }; }
}
// map null: the factory program again
export function saveMidiMap(map) {
  try {
    if (map) localStorage.setItem(MAP_KEY, JSON.stringify({ knobs: map.knobs, pads: map.pads })); else localStorage.removeItem(MAP_KEY);
  } catch { /* private mode: until the reload */ }
}

// a control is learned: the controller cc becomes the next of list (the knobs or the pads of map);
// the other list loses it. false: it is the pedal or the modulation, or learned already
export function learnControl(map, kind, list, cc) {
  if (cc === map.sustain || cc === (map.mod ?? MPK_MINI.mod) || list.includes(cc)) return false;
  list.push(cc);
  const other = kind === 'knobs' ? 'pads' : 'knobs';
  map[kind] = [...list];
  map[other] = map[other].filter(n => n !== cc);
  return true;
}

// the note of a song for a MIDI key, as the import of a MIDI file has it (songimport.js): the
// middle C (60) is C-4; a key below or above the notes of the SID plays in the nearest octave
// octaves: so many octaves higher, or lower
export function midiNote(key, octaves = 0) {
  let n = key - 11 + octaves * 12;
  while (n < 1) n += 12;
  while (n > NOTES) n -= 12;
  return n;
}

// the voice of a new note: the first one from the cursor on (around the voices) that holds no
// note and is heard - a chord goes over the voices. None free: the voice of the cursor
// busy: the voices that hold a note; muted: per voice, not heard
export function freeVoice(cursor, voices, busy, muted = []) {
  for (let k = 0; k < voices; k++) {
    const v = (cursor + k) % voices;
    if (!busy.includes(v) && !muted[v]) return v;
  }
  return cursor;
}

// --- the names of the knobs in the display of the MPK mini mk3 ----------------------------------------
// The keyboard shows the name of a knob that turns - K1 to K8 at first. The names are part of its
// program, which is read and written as a system exclusive message (the layout as the free
// editors sysex-controls and MPKill8 have it):
//   F0 47 7F 49 66 00 01 pp F7              the request for program pp (0: the one in use, in the
//                                           RAM of the keyboard - gone when it is switched off)
//   F0 47 xx 49 67 hi lo pp payload F7      its answer; 64 instead of 67 writes it (hi lo: the
//                                           length of pp and the payload, 7 bits each)
//   payload 0x54 + 20 * knob                mode (0 absolute, 1 relative), controller, min, max,
//                                           the name: 16 bytes ASCII, filled with 0

// what the knobs set, as the display names them (a text of the keyboard: English, like the data)
export const KNOB_NAMES = ['Attack', 'Decay', 'Sustain', 'Release', 'Pulse width', 'Cutoff', 'Resonance', 'Instrument'];
const MPK3 = [0xf0, 0x47, 0x7f, 0x49], KNOB_AT = 0x54, KNOB_SIZE = 20, NAME_AT = 4, NAME_SIZE = 16;

export const mpkQuery = (program = 0) => [...MPK3, 0x66, 0x00, 0x01, program, 0xf7];

// the payload of an answer: {program, payload} - null when the message is none, or too short for the knobs
export function mpkProgram(data) {
  const d = data ? Array.from(data) : [];
  if (d.length < 9 + KNOB_AT + KNOBS.length * KNOB_SIZE || d[0] !== 0xf0 || d[1] !== 0x47 || d[3] !== 0x49 || d[4] !== 0x67 || d.at(-1) !== 0xf7) return null;
  return { program: d[7], payload: d.slice(8, -1) };
}

export function mpkKnobs(payload) {
  return KNOBS.map((_, k) => {
    const o = KNOB_AT + k * KNOB_SIZE, name = payload.slice(o + NAME_AT, o + NAME_AT + NAME_SIZE);
    const end = name.indexOf(0);
    return { mode: payload[o], cc: payload[o + 1], min: payload[o + 2], max: payload[o + 3], name: String.fromCharCode(...name.slice(0, end < 0 ? NAME_SIZE : end)) };
  });
}

// the payload with other names: names[k] of knob k, null keeps its name. A relative knob becomes
// an absolute one - the composer reads the place of a knob
export function mpkRename(payload, names) {
  const out = [...payload];
  names.forEach((name, k) => {
    const o = KNOB_AT + k * KNOB_SIZE;
    if (out[o] === 1) out[o] = 0;
    if (name == null) return;
    const text = String(name).replace(/[^\x20-\x7e]/g, '?').slice(0, NAME_SIZE);
    for (let j = 0; j < NAME_SIZE; j++) out[o + NAME_AT + j] = j < text.length ? text.charCodeAt(j) : 0;
  });
  return out;
}

export function mpkWrite(payload, program = 0) {
  if (payload.some(b => b < 0 || b > 127)) throw new Error('not a program of the MPK mini');
  const n = payload.length + 1;
  return [...MPK3, 0x64, (n >> 7) & 127, n & 127, program, ...payload, 0xf7];
}

// names the knobs in the display: reads the program in use, writes it back with the names
// names(knobs) gives - knobs: [{mode, cc, min, max, name}] as the keyboard has them -, and reads
// it again. Gives {knobs, names}: the knobs before, their names now. An error has a code: 'none' -
// no MPK mini -, 'silent' - it does not answer (not an mk3). request: navigator.requestMIDIAccess
export async function mpkLabel({ names, request, timeout = 2000 } = {}) {
  request ??= options => navigator.requestMIDIAccess(options);
  const fail = (code, text) => Object.assign(new Error(text), { code });
  const access = await request({ sysex: true });
  const isMpk = p => /mpk\s*mini/i.test(p.name ?? '') && p.state !== 'disconnected';
  const output = [...access.outputs.values()].find(isMpk), input = [...access.inputs.values()].find(isMpk);
  if (!output || !input) throw fail('none', 'no MPK mini');
  await input.open?.();
  await output.open?.();
  const ask = () => new Promise((resolve, reject) => {
    const done = () => { clearTimeout(timer); input.removeEventListener('midimessage', on); };
    const timer = setTimeout(() => { done(); reject(fail('silent', 'the MPK mini does not answer')); }, timeout);
    const on = e => { const p = mpkProgram(e.data); if (p) { done(); resolve(p.payload); } };
    input.addEventListener('midimessage', on);
    output.send(mpkQuery(0));
  });
  const before = await ask(), knobs = mpkKnobs(before);
  output.send(mpkWrite(mpkRename(before, names(knobs)), 0));
  return { knobs, names: mpkKnobs(await ask()).map(k => k.name) };
}

// the MIDI inputs. onKey(key, on, pad, time): a key or a pad goes down or up; onControl(control): a knob, a pad, the
// pedal, the pitch bend or a program change (midiControl, by the controllers of map()); onChange(name): the inputs changed -
// name is the input that came, null when one went. request: navigator.requestMIDIAccess
export function createMidiInput({ onKey, onControl, onChange, request, map } = {}) {
  let access = null;
  let only = null;                          // the id of the one input that is heard; null: all
  let known = new Set();
  const supported = !!request || (typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator);
  request ??= () => navigator.requestMIDIAccess();

  const all = () => (access ? [...access.inputs.values()].filter(i => i.state !== 'disconnected') : []);
  const onMessage = e => {
    const m = midiEvent(e.data);
    if (m) return onKey?.(m.key, m.on, !!m.pad, e.timeStamp);
    const c = midiControl(e.data, map?.() ?? MPK_MINI);
    if (c) onControl?.(c);
  };

  function attach() {
    if (!access) return;
    for (const input of access.inputs.values()) input.onmidimessage = !only || input.id === only ? onMessage : null;
  }

  // an input was plugged in or pulled out
  function changed() {
    const now = all();
    const came = now.find(i => !known.has(i.id));
    const went = [...known].some(id => !now.some(i => i.id === id));
    known = new Set(now.map(i => i.id));
    attach();
    if (came || went) onChange?.(came ? came.name || came.id : null);
  }

  return {
    supported: () => supported,
    connected: () => !!access,
    inputs: () => all().map(i => ({ id: i.id, name: i.name || i.id })),
    selected: () => only,
    // the browser asks for the permission the first time
    async connect() {
      if (access) return;
      access = await request();
      known = new Set(all().map(i => i.id));
      access.onstatechange = changed;
      attach();
    },
    disconnect() {
      if (!access) return;
      for (const input of access.inputs.values()) input.onmidimessage = null;
      access.onstatechange = null;
      access = null;
      known = new Set();
    },
    // id: the one input to hear; null: all of them
    select(id) { only = id || null; attach(); },
  };
}
