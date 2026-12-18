// composer.js - the composer: a tracker for the three voices of the SID - or more, of an imported
// MIDI file: then the game plays up to three of them, chosen in the head of the pattern, and the
// editor plays all of them (a SID for every three) or only those.
//   left    the orders: the patterns in the order the song plays them
//   middle  the pattern of the selected order: a row is a step of the song, a column a voice,
//           a cell a note, the instrument that plays it and a command with its value
//   right   the song (tempo, rows), the instruments, the tables of the song (wave, pulse, filter,
//           speed: GoatTracker's, see song.js) and the selection
// Notes are typed like on a piano, by the place of the keys (so QWERTZ and QWERTY play the
// same): Z S X D C ... is the octave, Q 2 W 3 E ... the next one. The song plays on a model
// of the SID (sid.js) with the player of sidplayer.js, in an audio worklet. The song is a file
// of the project (.sng, see song.js); GoatTracker songs, SID tunes and MIDI files are imported
// (songimport.js). A MIDI keyboard plays the notes too (midiin.js): a chord over the voices from
// the cursor on, written into the pattern when that is chosen. The view is a Preact view: bar and
// body are functions of the state st, rendered again by update() after every change. The UI library,
// the files of the project and the translation are the host's (host.js).

import {
  setHost, h, mount, useRef, useLayoutEffect, icon, iconButton, button, field, select, segmented, slider, snackbar, promptDialog, confirmDialog,
  uiSection, sidePanel, openMenu, closeMenu, confirmRemove, tr, listBinaries, readBinary, writeBinary, isOpen, keepUi, musicFolder, say,
} from './host.js';
import {
  VOICES, NOTE_OFF, NO_LOOP, NOTES, NOTE_NAMES, MAX_INSTRUMENTS, MAX_PATTERNS, MAX_ORDERS, ROW_CHOICES, PRESETS, WAVES, FILTERS, COMMANDS, CELL,
  TABLES, MAX_TABLE_ROWS, SYNC, RING,
  noteName, newSong, newPattern, newInstrument, cloneSong, cellOffset, setRows, encode, decode, transpose, pickVoices,
} from './song.js';
import { songKind, sidInfo, importGoat, importSid, midiInfo, importMidi } from './songimport.js';
import { failure } from './messages.js';
import { Take, startRow, lengthOf } from './take.js';
import { createMidiInput, midiNote, freeVoice, KNOBS, INSTRUMENT, PADS, KNOB_NAMES, BEND_SEMITONES, MOD_SEMITONES, MOD_HZ, loadMidiMap, saveMidiMap, learnControl, mpkLabel } from './midiin.js';

// the name of an exported file, from a project path
const exportName = (path, ext) => `${path.split('/').pop().replace(/\.[^.]*$/, '') || 'export'}.${ext}`;

const UNDO_LIMIT = 100;
const OCTAVE = 3;                           // the octave set at first: the middle C of a MIDI keyboard is C-4 with it
const FINE = { tempo: 2, rows: 64 };         // the rows of a song recorded as it is played: 40 ms each
const HEX = '0123456789ABCDEF';
// the semitone of a key, by its place on the keyboard
const NOTE_KEYS = {
  KeyZ: 0, KeyS: 1, KeyX: 2, KeyD: 3, KeyC: 4, KeyV: 5, KeyG: 6, KeyB: 7, KeyH: 8, KeyN: 9, KeyJ: 10, KeyM: 11, Comma: 12, KeyL: 13, Period: 14,
  KeyQ: 12, Digit2: 13, KeyW: 14, Digit3: 15, KeyE: 16, KeyR: 17, Digit5: 18, KeyT: 19, Digit6: 20, KeyY: 21, Digit7: 22, KeyU: 23,
  KeyI: 24, Digit9: 25, KeyO: 26, Digit0: 27, KeyP: 28,
};
// the seconds of an attack per rate; decay and release take three times as long
const COLS = 4;                             // the columns of a cell: note, instrument, command, value
const COL_CLASS = ['.trk-note', '.trk-ins', '.trk-cmd', '.trk-val'];
const EMPTY = [0, 0, 0, 0];
const ATTACK_MS = [2, 8, 16, 24, 38, 56, 68, 80, 100, 250, 500, 800, 1000, 3000, 5000, 8000];
const ms = v => (v < 1000 ? `${v} ms` : tr('§composer:0119', v / 1000));
// the tables of a song: their names and what their bytes do
const TABLE_LABELS = { wave: '§composer:0159', pulse: '§composer:0160', filter: '§composer:0161', speed: '§composer:0162' };
const TABLE_HINTS = { wave: '§composer:0163', pulse: '§composer:0164', filter: '§composer:0165', speed: '§composer:0166' };
// the wave table: the waveforms its popup offers (the gate bit is the note's), what a byte does
const WAVE_CHOICES = [0x11, 0x21, 0x41, 0x81, 0x31, 0x51, 0x61, 0x71, 0x13, 0x15, 0x17, 0x23, 0x43];
const WAVE_BITS = [[0x10, '§composer:0001'], [0x20, '§composer:0002'], [0x40, '§composer:0003'], [0x80, '§composer:0004'], [0x02, '§composer:0185'], [0x04, '§composer:0186'], [0x08, '§composer:0187']];
const waveName = l => WAVE_BITS.filter(([b]) => l & b).map(([, t]) => tr(t)).join(' + ');
const isWait = l => l >= 1 && l <= 0x0f;
function waveLeftText(l) {
  if (!l) return tr('§composer:0179');
  if (isWait(l)) return tr('§composer:0180', l);
  if (l < 0xf0) return waveName(l);
  return l < 0xff ? tr('§composer:0181') : tr('§composer:0182');
}
function waveRightText(l, r) {
  if (l === 0xff) return r ? tr('§composer:0175', HEX[r >> 4] + HEX[r & 15]) : tr('§composer:0183');
  if (isWait(l) || (l >= 0xf0 && l < 0xff)) return '';
  if (r < 0x60) return r ? `+${r}` : tr('§composer:0188');
  if (r < 0x80) return `-${0x80 - r}`;
  return r === 0x80 ? tr('§composer:0184') : noteName(Math.min(r - 0x80, NOTES - 1) + 1);
}
// the other tables (song.js): pulse and filter rows set a width, a type or a cutoff, sweep so many
// frames by a signed speed or jump; a row of the speed table is a vibrato - the frames of its half
// wave and its depth - or, for the commands A-C, one 16 bit speed
const signedText = v => { const s = (v << 24) >> 24; return s > 0 ? `+${s}` : String(s); };
const FILTER_BITS = [[1, '§composer:0006'], [2, '§composer:0140'], [4, '§composer:0007']];
const filterName = m => (m ? FILTER_BITS.filter(([b]) => m & b).map(([, t]) => tr(t)).join(' + ') : tr('§composer:0005'));
const cutoffText = v => `${Math.round((30 + v * 8 * 5.8) / 10) * 10} Hz`;
const percent = (l, r) => Math.round((((l & 15) << 8) | r) / 40.95);
const isSet = l => l >= 0x80 && l < 0xff;
// what the two bytes of row [l, r] of table k do, by name
function rowText(k, l, r) {
  if (k === 'wave') return [waveLeftText(l), waveRightText(l, r)];
  if (k === 'speed') return [tr('§composer:0176', l), tr('§composer:0210', r)];
  if (l === 0xff) return [tr('§composer:0182'), r ? tr('§composer:0175', HEX[r >> 4] + HEX[r & 15]) : tr('§composer:0183')];
  if (l && l < 0x80) return [tr('§composer:0198', l), tr('§composer:0199', signedText(r))];
  if (k === 'pulse') return l ? [tr('§composer:0197'), `${percent(l, r)} %`] : [tr('§composer:0196'), ''];
  return l ? [filterName((l >> 4) & 7), tr('§composer:0201', r >> 4)] : [tr('§composer:0200'), cutoffText(r)];
}
// the choices of the popups: frames of a sweep, its speeds, the speeds of slides
const FRAME_PICKS = [...Array.from({ length: 16 }, (_, k) => k + 1), 20, 24, 32, 40, 48, 64, 96, 127];
const SPEED_PICKS = [-128, -96, -64, -48, -32, -24, -16, -12, -8, -4, -2, -1, 1, 2, 4, 8, 12, 16, 24, 32, 48, 64, 96, 127];
const SLIDE_PICKS = [4, 8, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384, 512, 768, 1024, 2048];
const FILTER_TYPES = [0, 1, 2, 4, 3, 5, 6, 7];

// el, bar: the elements of the view and of its bar. host: what the program gives (host.js), and
//   songSelect  a select of the songs in the bar: for a program without a list of its files
//   onRoute()   the song open changed - the address follows it
//   onDirty()   the song was changed or saved
//   onSaved(path)  a song was written into the project
export function createComposer(el, bar, host) {
  setHost(host);
  const { songSelect = false, onRoute, onDirty, onSaved } = host;
  el.classList.add('composer');             // composer.css
  const st = {
    file: null, files: [],
    suggest: null,                          // the path Save proposes: an imported song is a new file
    song: newSong(), dirty: false, undo: [], redo: [],
    order: 0, row: 0, voice: 0, col: 0,     // the cursor: the position in the orders, the cell, 0 note / 1 instrument / 2 command / 3 its value
    anchor: null,                           // the selection reaches from {row, voice} to the cursor
    ins: 1, octave: OCTAVE, step: 1,
    playing: null,                          // 'song', 'pattern'
    paused: null,                           // what Pause held: 'song', 'pattern'
    pos: null,                              // the row that plays: {order, row}
    rec: false,                             // what is played is recorded: the first key starts the song
    recFine: true,                          // the recording of an empty song makes its rows fine
    muted: [],                              // per voice: not heard
    hearAll: true,                          // all voices of the song are heard, not only the game's
    clip: null,                             // copied cells: {rows, voices, data}
    table: 'wave',                          // the table shown in the side panel
    midi: false,                            // the MIDI keyboard is heard
    midiWrite: false,                       // its notes are written into the pattern
    padIns: null,                           // the instrument the pads play in note mode; null: the selected one, like the keys
    midiIn: null,                           // the id of the one MIDI input heard; null: all
    midiCc: null,                           // the last controller of the MIDI keyboard that does nothing here: [number, value]
  };
  const dom = { wrap: null, scroll: null };  // the pattern: what has the focus, what scrolls
  let views = null;                         // the mounted bar and body (pui.mount)
  const update = () => views?.forEach(v => v.update());
  let audio = null;                         // {ctx, post}: the worklet, made with the first sound
  let latency = 0;                          // ms until the sound of the worklet is heard
  let sliding = false;                      // a slider moves: one undo step
  const held = new Map();                   // the keys that hold a note: code -> voice

  const pattern = () => st.song.patterns[st.song.orders[st.order]];
  const voices = () => st.song.voices;
  const at = (row, voice) => cellOffset(row, voice, st.song.voices);
  // the game does not play every voice: the editor can play all or the game's
  const choosing = () => st.song.voices > VOICES || st.song.game.length < VOICES;
  const selection = () => (st.anchor ? {
    r0: Math.min(st.anchor.row, st.row), r1: Math.max(st.anchor.row, st.row),
    v0: Math.min(st.anchor.voice, st.voice), v1: Math.max(st.anchor.voice, st.voice),
  } : null);
  const hex2 = n => HEX[n >> 4] + HEX[n & 15];

  // --- the sound ---------------------------------------------------------------------------------

  async function startAudio() {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    let post;
    try {
      await ctx.audioWorklet.addModule(new URL('./sidworklet.js', import.meta.url));
      const node = new AudioWorkletNode(ctx, 'sid-engine', { numberOfInputs: 0, outputChannelCount: [1] });
      node.port.onmessage = e => onPos(e.data);
      node.connect(ctx.destination);
      post = m => node.port.postMessage(m);
    } catch {                                // no worklets with modules: the player in this thread
      const { SidEngine } = await import('./sidplayer.js');
      const engine = new SidEngine(ctx.sampleRate);
      engine.onpos = onPos;
      const node = ctx.createScriptProcessor(2048, 0, 1);
      node.onaudioprocess = e => engine.render(e.outputBuffer.getChannelData(0));
      node.connect(ctx.destination);
      post = m => engine.handle(m);
    }
    post({ type: 'song', bytes: encode(st.song), all: st.hearAll });
    st.muted.forEach((on, voice) => post({ type: 'mute', voice, on }));
    return { ctx, post };
  }

  // the messages of the engine, in their order, when the sound is ready
  function send(m) {
    audio ??= startAudio();
    audio = audio.then(a => { if (a.ctx.state === 'suspended') a.ctx.resume(); latency = ((a.ctx.baseLatency || 0) + (a.ctx.outputLatency || 0)) * 1000; a.post(m); return a; });
    audio.catch(e => { audio = null; snackbar(tr('§composer:0025', say(e)), { error: true }); });
  }
  // a browser plays no sound before the first click or key on the page, and a key of a MIDI keyboard is
  // none: after a reload it is silent. The first click wakes the sound; until then a note says so
  const wake = () => audio?.then(a => { if (a.ctx.state === 'suspended') a.ctx.resume(); }, () => {});
  let told = false;
  function tellSilent() {
    if (told || navigator.userActivation?.hasBeenActive !== false) return;
    told = true;
    snackbar('§composer:0325', { timeout: 10000 });
  }
  const syncSong = () => { if (audio) send({ type: 'song', bytes: encode(st.song), all: st.hearAll }); };

  // key: the time of the key that starts it (a recording), its cell and voice
  function play(mode, row = mode === 'pattern' ? 0 : st.row, key = null, cell = null, voice = 0) {
    endTake();
    st.playing = mode;
    st.paused = null;
    st.pos = { order: st.order, row };     // until the player says where it is
    take = new Take(st.pos, key ?? performance.now(), st.song.tempo * 20, key != null);
    if (cell) { take.saved = true; writeCell(st.order, row, voice, cell); }
    goOn(st.pos);
    send({ type: 'play', ...st.pos, loop: mode === 'pattern' });
    update();
  }

  // the sound ends, the cursor stays
  function halt() {
    endTake();
    if (audio) send({ type: 'stop' });
    st.playing = null;
    st.paused = null;
    st.pos = null;
  }

  // Stop: it ends the recording too, and the cursor goes to the start of the song
  function stop() {
    halt();
    st.rec = false;
    st.order = 0;
    moveTo(0);
  }

  // Play and Pause are one button: paused, the cursor is at the row that played, and Play goes on
  // there - the song, or the pattern again and again. Record stays on: the next key goes on with it
  function playPause() {
    if (!st.playing) return play(st.paused ?? 'song', st.row);
    const mode = st.playing, { order, row } = st.pos;
    halt();
    st.paused = mode;
    st.order = Math.min(order, st.song.orders.length - 1);
    moveTo(row);
  }

  function onPos(pos) {
    if (!st.playing || !views) return;
    st.pos = pos;
    if (take?.row(pos, performance.now(), latency)) { writeDue(); goOn(pos); }
    if (st.playing === 'song' && pos.order !== st.order && pos.order < st.song.orders.length) {   // follow the song
      st.order = pos.order;
      update();
    }
    update();
  }

  // --- undo and files ------------------------------------------------------------------------------

  function snapshot() {
    st.undo.push(cloneSong(st.song));
    if (st.undo.length > UNDO_LIMIT) st.undo.shift();
    st.redo = [];
    setDirty(true);
  }

  function restore(from, to) {
    const s = from.pop();
    if (!s) return;
    to.push(cloneSong(st.song));
    st.song = s;
    if (take) Object.assign(take, { saved: false, added: 0 });
    setDirty(true);
    clampCursor();
    syncSong();
    render();
  }

  function clampCursor() {
    st.order = Math.min(st.order, st.song.orders.length - 1);
    st.row = Math.min(st.row, st.song.rows - 1);
    st.ins = Math.max(1, Math.min(st.ins, st.song.instruments.length));
    st.anchor = null;
  }

  function setSong(song, file, dirty = false) {
    stop();
    if (file) st.suggest = null;
    setDirty(dirty);
    Object.assign(st, { song, file, undo: [], redo: [], order: 0, row: 0, voice: 0, col: 0, anchor: null, ins: 1, padIns: null });
    syncSong();
    render();
  }

  async function listFiles() {
    st.files = listBinaries().filter(f => /\.sng$/i.test(f));
  }

  const discard = () => !st.dirty || confirmDialog({ title: tr('§composer:0023'), text: `${st.file ?? tr('§composer:0231')} has unsaved changes.`, ok: '§composer:0024', danger: true });

  async function openFile(path) {
    if (!(await discard())) return render();
    try {
      await loadBytes(readBinary(path), path, true);
    } catch (e) {
      snackbar(tr('§composer:0116', path, say(e)), { error: true });
      render();
    }
  }

  // a song of this editor, or one to import: a GoatTracker song, a SID tune, a MIDI file. The imported song
  // is a new, unsaved song - the file it comes from stays as it is
  async function loadBytes(bytes, name, inProject) {
    const kind = songKind(bytes);
    if (kind === 'song') { st.suggest = inProject ? null : `${musicFolder}/${name.replace(/^.*[\/]/, '')}`; return setSong(decode(bytes), inProject ? name : null, !inProject); }
    if (!kind) throw failure('§composer:0273');
    let result;
    if (kind === 'goat') result = importGoat(bytes);
    else if (kind === 'midi') {
      const info = midiInfo(bytes);
      const v = await promptDialog({
        title: tr('§composer:0026'), icon: 'upload_file', ok: '§composer:0311',
        text: `${info.title || name}: ${info.parts.map(p => `${p.name} (${p.notes})`).join(', ')}, ${info.bpm} bpm.`,
        fields: [
          { name: 'voices', value: 'all', radios: [
            { value: 'all', label: '§composer:0033' },
            { value: 'three', label: '§composer:0034' }] },
          { name: 'rows', label: '§composer:0027', value: '4', options: [{ value: '2', label: '§composer:0028' }, { value: '4', label: '§composer:0029' }, { value: '8', label: '§composer:0030' }] },
          ...(info.parts.some(p => p.drums) ? [{ name: 'drums', value: 'yes', radios: [{ value: 'yes', label: '§composer:0031' }, { value: 'no', label: '§composer:0032' }] }] : []),
        ],
      });
      if (!v) return render();
      result = importMidi(bytes, { rowsPerQuarter: Number(v.rows), drums: v.drums !== 'no', all: v.voices === 'all' });
    } else {
      const info = sidInfo(bytes);
      const v = await promptDialog({
        title: tr('§composer:0044'), icon: 'upload_file', ok: '§composer:0311',
        text: tr('§composer:0213', info.author ? tr('§composer:0315', info.title || name, info.author) : info.title || name),
        fields: [
          { name: 'subtune', label: tr('§composer:0313', info.songs), value: String(info.start), validate: s => (/^\d+$/.test(s) && s >= 1 && s <= info.songs ? null : tr('§composer:0314', 1, info.songs)) },
          { name: 'seconds', label: '§composer:0045', value: '90', validate: s => (/^\d+$/.test(s) && s >= 5 && s <= 600 ? null : tr('§composer:0314', 5, 600)) },
        ],
      });
      if (!v) return render();
      result = importSid(bytes, { subtune: Number(v.subtune), seconds: Number(v.seconds) });
    }
    const base = name.replace(/^.*[\/]/, '').replace(/\.\w+$/, '');
    st.suggest = `${inProject ? name.replace(/[^/]*$/, '') : `${musicFolder}/`}${base}${kind === 'goat' ? '-import' : ''}.sng`;
    setSong(result.song, null, true);
    snackbar(tr('§composer:0046', name, result.notes.map(say).join(' · ')), { timeout: 12000 });
  }

  // a file of the computer: the same songs as in the project
  // the Import button of the app bar (app.js, export.js): a song from this computer - a song of
  // this editor, a GoatTracker 2 song (.sng), a SID tune (.sid) or a MIDI file (.mid)
  const importSong = async (bytes, name) => { if (await discard()) await loadBytes(bytes, name, false); };
  const importFormats = () => (!isOpen() ? [] : [
    { label: '§composer:0124', icon: 'music_note', accept: '.sng', open: importSong },
    { label: '§composer:0125', icon: 'music_note', accept: '.sid', open: importSong },
    { label: '§composer:0126', icon: 'music_note', accept: '.mid,.midi,.rmi', open: importSong },
  ]);

  // changed or not: the red dot of the Save in the app bar follows (app.js)
  function setDirty(on) {
    if (st.dirty === on) return;
    st.dirty = on;
    onDirty?.();
  }

  async function save(as = false, { quiet = false } = {}) {
    let path = st.file;
    if (!path || as) {
      const v = await promptDialog({
        title: tr('§composer:0047'), icon: 'save', ok: '§composer:0312', text: '§composer:0274',
        fields: [{ name: 'path', label: '§composer:0147', value: path ?? st.suggest ?? `${musicFolder}/song.sng`, mono: true,
          validate: p => (!/^[\w\-./]+\.sng$/i.test(p) || p.includes('..') ? '§composer:0048' : null) }],
      });
      if (!v) return;
      path = v.path;
    }
    const bin = encode(st.song);
    try {
      writeBinary(path, bin);
      st.file = path; setDirty(false);
      onSaved?.(path);
      if (!quiet) snackbar(tr('§composer:0049', path, bin.length));
      await listFiles();
      update();
    } catch (e) {
      snackbar(tr('§composer:0117', say(e), /path must be/.test(e.message) ? '§composer:0235' : ''), { error: true, timeout: 8000 });
    }
  }

  async function newFile() {
    if (await discard()) { st.suggest = null; setSong(newSong(), null); }
  }

  // --- editing the pattern -------------------------------------------------------------------------

  // an edit of the pattern: fn changes it; the cells are drawn again
  function edit(fn) {
    snapshot();
    fn(pattern());
    syncSong();
    update();
  }

  function moveTo(row, voice = st.voice, col = st.col, { extend = false } = {}) {
    if (extend) st.anchor ??= { row: st.row, voice: st.voice };
    else st.anchor = null;
    const rows = st.song.rows;
    st.row = ((row % rows) + rows) % rows;
    st.voice = Math.max(0, Math.min(voices() - 1, voice));
    st.col = col;
    update();
  }

  // to the next column, over the voices
  function moveColumn(dir, extend) {
    if (extend) return moveTo(st.row, st.voice + dir, st.col, { extend });
    const k = Math.max(0, Math.min(voices() * COLS - 1, st.voice * COLS + st.col + dir));
    moveTo(st.row, Math.floor(k / COLS), k % COLS);
  }

  function jam(code, note) {
    if (held.has(code)) return;
    held.set(code, st.voice);
    send({ type: 'noteOn', voice: st.voice, note, ins: st.ins });
  }

  function release(code) {
    const voice = held.get(code);
    if (voice == null) return;
    held.delete(code);
    if (![...held.values()].includes(voice)) send({ type: 'noteOff', voice });
  }

  // --- the MIDI keyboard (midiin.js) -----------------------------------------------------------------

  const written = new Map();                // the keys whose note is in the pattern: code -> {order, row, at}, recorded {take, due, down, voice}
  // the rows a key was held: a row lasts the tempo of the song in frames of 1/50 s
  const heldRows = w => Math.round((performance.now() - w.at) / (st.song.tempo * 20));
  // the note off that ends a note, in an empty cell
  function writeOff(order, row, voice) {
    const p = st.song.patterns[st.song.orders[order]];
    if (p && row < st.song.rows && voice < voices() && !p[at(row, voice)]) writeCell(order, row, voice, [NOTE_OFF, 0]);
  }

  // the note and its instrument into a cell of the pattern of an order; its command stays
  function writeCell(order, row, voice, cell) {
    const p = st.song.patterns[st.song.orders[order]];
    if (!p || row >= st.song.rows || voice >= voices()) return;
    if (!take?.saved) snapshot();                       // a recording is one undo step
    if (take) take.saved = true;
    p.set(cell, at(row, voice));
    syncSong();
    update();
  }

  // --- recording: the song plays (take.js) ---
  // A note goes to the row nearest to its key and gets its note off as many rows later as the key was
  // held, at least one. What goes to a row that has not begun waits for it: written earlier, the
  // player would play it once more, or end a note that still sounds
  let take = null;                          // the rows played since the song started
  let due = [];                             // what waits: {n, voice, kind: 'note' | 'gap' | 'off', cell}
  const timeOf = time => { const now = performance.now(); return time > 0 && Math.abs(now - time) < 1000 ? time : now; };

  function writeAt({ n, voice, kind, cell }) {
    const { order, row } = take.rows[n], p = st.song.patterns[st.song.orders[order]], old = p?.[at(row, voice)];
    if (kind === 'note') writeCell(order, row, voice, cell);
    else if (kind === 'gap' ? old : !old) writeCell(order, row, voice, kind === 'gap' ? [0, 0] : [NOTE_OFF, 0]);
  }
  function writeDue() {
    const now = due.filter(x => x.n <= take.n);
    if (!now.length) return;
    due = due.filter(x => x.n > take.n);
    for (const kind of ['gap', 'note', 'off']) for (const x of now) if (x.kind === kind) writeAt(x);
  }

  // Recording, the song does not start over at its end: a new pattern goes there. What is empty of
  // them is gone when it stops. No more room: the recording stops before it writes over the start
  function goOn({ order, row }) {
    const s = st.song;
    if (!st.rec || st.playing !== 'song' || order < s.orders.length - 1) return;
    if (s.patterns.length < MAX_PATTERNS && s.orders.length < MAX_ORDERS) {
      if (!take.saved) { snapshot(); take.saved = true; }
      s.patterns.push(newPattern(s.rows, s.voices));
      s.orders.push(s.patterns.length - 1);
      take.added++;
      syncSong();
      update();
    } else if (row === s.rows - 1) { playPause(); st.rec = false; snackbar('§composer:0334', { timeout: 8000 }); update(); }
  }
  function dropEmpty() {
    const s = st.song;
    for (; take.added && s.orders.length > 1 && s.orders.at(-1) === s.patterns.length - 1 && s.patterns.at(-1).every(b => !b); take.added--) { s.orders.pop(); s.patterns.pop(); }
    st.order = Math.min(st.order, s.orders.length - 1);
    syncSong();
  }

  function recordNote(code, cell, voice, down) {
    const n = startRow(down);
    due = due.filter(x => x.voice !== voice || x.kind === 'note' || x.n < n);      // the new note ends the one before
    due.push({ n, voice, kind: 'note', cell });
    written.set(code, { take, due: n, down, voice });
    writeDue();
  }
  // the key is up: the notes the pattern had on the way are gone, the note off ends it. Held once
  // around a pattern that loops, the note has no end
  function recordEnd(w, up) {
    const end = w.due + lengthOf(w.down, up), cellId = n => { const c = take.rows[n]; return c && `${st.song.orders[c.order]}:${c.row}`; };
    for (let n = w.due + 1; n <= end; n++) {
      if (cellId(n) && cellId(n) === cellId(w.due)) return writeDue();
      due.push({ n, voice: w.voice, kind: n === end ? 'off' : 'gap' });
    }
    writeDue();
  }
  // the song stops: the notes that still sound end here, and what waits is written into the rows ahead
  function endTake() {
    if (!take) return;
    const up = take.position(performance.now());
    for (const [code, w] of [...written]) if (w.take === take) { written.delete(code); recordEnd(w, up); }
    while (due.length && take.rows.length <= Math.max(...due.map(x => x.n))) {
      const { order, row } = take.rows.at(-1);
      if (row + 1 < st.song.rows) take.rows.push({ order, row: row + 1 });
      else if (st.playing === 'song' && order + 1 < st.song.orders.length) take.rows.push({ order: order + 1, row: 0 });
      else { due = due.filter(x => x.n < take.rows.length); break; }
    }
    take.n = take.rows.length - 1;
    writeDue();
    if (take.added) dropEmpty();
    take = null;
  }

  // a key of the MIDI keyboard: it plays the selected instrument on the first free voice from the
  // cursor on, so a chord sounds. Written into the pattern: at the cursor - the notes of a chord
  // in one row, as long as the key was held by the tempo of the song, and the cursor moves on behind
  // the longest note - or, while the song plays, recorded
  // pad: a pad of the keyboard in note mode - it plays the instrument chosen for the pads
  const nextVoice = () => freeVoice(st.voice, voices(), [...held.values()], st.muted);
  const padIns = () => (st.padIns && st.padIns <= st.song.instruments.length ? st.padIns : null);
  function midiKey(key, on, pad = false, time = 0) {
    const code = `midi:${pad ? 'pad' : ''}${key}`, ins = (pad && padIns()) || st.ins;
    if (!on) return sustain ? void sustained.add(code) : keyUp(code, time);
    if (sustained.delete(code)) keyUp(code);           // the pedal holds it: the key plays it anew
    if (el.hidden || !views || !isOpen() || held.has(code)) return;
    const note = midiNote(key, pad ? 0 : st.octave - OCTAVE);       // the pads keep their notes
    tellSilent();
    playNote(code, note, ins, nextVoice(), time);
  }

  // a note of a key that is down, heard and - recorded, or of the MIDI keyboard whose notes are
  // written - in the pattern. Recording, the first one starts the song at the cursor
  function playNote(code, note, ins, voice, time) {
    held.set(code, voice);
    if ((joy.bend || joy.mod) && code.startsWith('midi:')) joyVoice(voice);
    if (st.rec && !st.playing) {
      // the song plays the note itself, from the cell
      const fine = st.recFine && st.song.patterns.every(p => p.every(b => !b)), { order, row } = st;
      snapshot();
      if (fine) { st.song.tempo = Math.min(st.song.tempo, FINE.tempo); setRows(st.song, FINE.rows); }
      play('song', row, timeOf(time), [note, ins], voice);
      written.set(code, { take, due: 0, down: 0, voice });
      return;
    }
    send({ type: 'noteOn', voice, note, ins });
    if (!st.rec && !(st.midiWrite && code.startsWith('midi:'))) return;
    if (take) return recordNote(code, [note, ins], voice, take.position(timeOf(time)));
    const { order, row } = st;
    written.set(code, { order, row, at: performance.now() });
    writeCell(order, row, voice, [note, ins]);
  }

  // Record: on, it waits for the first key - or takes what is played from now on when the song plays;
  // off, the song goes on. Stop ends both. The sound is made ready: the first key starts the song at once
  function setRecord(on) {
    st.rec = on;
    if (on && !audio) send({ type: 'stop' });
    update();
  }

  // a key goes up: of the MIDI keyboard or of the computer
  function keyUp(code, time) {
    const w = written.get(code), voice = held.get(code);
    written.delete(code);
    if (voice == null) return;
    release(code);
    if (!w) return;
    const free = ![...held.values()].includes(voice);
    if (w.take) { if (w.take === take && free) recordEnd(w, take.position(timeOf(time))); return; }
    // a key held shorter than a row: no note off, the next note ends it
    const rows = heldRows(w);
    if (rows >= 1 && free) writeOff(w.order, w.row + rows, voice);
    if (!written.size && !st.playing && w.order === st.order && Math.max(st.step, rows)) moveTo(Math.min(w.row + Math.max(st.step, rows), st.song.rows - 1));
  }

  // --- the knobs, the pads and the pedal of the MIDI keyboard (midiin.js: an Akai MPK mini) -----------

  let sustain = false;                      // the pedal is down: the keys let go sound on
  const sustained = new Set();              // their codes
  let knob = null;                          // the knob that turns: {key, timer} - one undo step, like a slider

  // the joystick of the MPK mini: left and right the pitch bend - the notes sound up to
  // BEND_SEMITONES lower or higher -, up and down the modulation - a vibrato of up to MOD_SEMITONES.
  // Both on the notes of the keys that are down, and the ones that follow while it is held. Heard,
  // not written: a pattern has no pitch between two notes
  const joy = { bend: 0, mod: 0 };          // semitones
  const bent = new Set();                   // the voices the joystick moves
  function joyVoice(voice) {
    bent.add(voice);
    send({ type: 'joy', voice, ...joy, hz: MOD_HZ });
  }
  function midiJoy(kind, value) {
    joy[kind] = value * (kind === 'bend' ? BEND_SEMITONES : MOD_SEMITONES);
    if (!audio) return;                     // no note yet: the first one takes it along
    for (const [code, voice] of held) if (code.startsWith('midi:')) bent.add(voice);
    for (const voice of bent) joyVoice(voice);
    if (!joy.bend && !joy.mod) bent.clear();  // in the middle again: the notes that still ring are back as well
  }

  function knobDone() {
    if (!knob) return;
    clearTimeout(knob.timer);
    const { key, ins } = knob;
    knob = null;
    if (ins === st.song.instruments[st.ins - 1]) setIns(key, ins[key], true); else { sliding = false; update(); }
  }

  // a knob sets a value of the selected instrument: K1-K4 attack, decay, sustain, release, K5 the
  // pulse width, K6 the cutoff, K7 the resonance. K8 chooses the instrument: its whole way goes over
  // all of them, the first at the left
  function midiKnob(n, value) {
    const [key, max] = KNOBS[n], ins = st.song.instruments[st.ins - 1];
    if (key === INSTRUMENT) {
      const count = st.song.instruments.length, pick = Math.min(count, 1 + Math.floor(value * count));
      if (!count || pick === st.ins) return;
      knobDone();
      st.ins = pick;
      return update();
    }
    if (!ins) return;
    if (knob && (knob.key !== key || knob.ins !== ins)) knobDone();
    const v = Math.round(value * max);
    if (!knob && ins[key] === v) return;
    clearTimeout(knob?.timer);
    setIns(key, v, false);
    knob = { key, ins, timer: setTimeout(knobDone, 500) };
    update();
  }

  // a pad in CC mode: bank A plays and edits, bank B mutes and chooses
  const PAD_ACTIONS = {
    play: playPause, loop: () => play('pattern'), stop: () => stop(),
    record: () => setRecord(!st.rec),
    undo: () => restore(st.undo, st.redo), redo: () => restore(st.redo, st.undo),
    up: () => moveTo(st.row - Math.max(1, st.step)), down: () => moveTo(st.row + Math.max(1, st.step)),
    mute1: () => setMuted(0, !st.muted[0]), mute2: () => { if (voices() > 1) setMuted(1, !st.muted[1]); }, mute3: () => { if (voices() > 2) setMuted(2, !st.muted[2]); },
    muteAll: () => toggleAllMuted(),
    insPrev: () => { st.ins = Math.max(1, st.ins - 1); update(); }, insNext: () => { st.ins = Math.min(st.song.instruments.length, st.ins + 1); update(); },
    orderPrev: () => { st.order = Math.max(0, st.order - 1); st.anchor = null; update(); },
    orderNext: () => { st.order = Math.min(st.song.orders.length - 1, st.order + 1); st.anchor = null; update(); },
  };

  // the controllers of the knobs and pads: the factory program of the MPK mini, or what was learned
  let midiMap = loadMidiMap();
  let learning = null;                      // {kind: 'knobs' | 'pads', list}: the controls are learned, one after the other

  // the knobs are turned (K1 to K8), or the pads hit in CC mode (1-8 of bank A, then of bank B):
  // the controllers they send are theirs from now on. Again: the learning ends with what it has
  function learn(kind) {
    const was = learning;
    learning = null;
    if (was) { saveMidiMap(midiMap); snackbar(tr('§composer:0256', was.list.length)); }
    if (kind && was?.kind !== kind) { knobDone(); learning = { kind, list: [] }; snackbar(kind === 'knobs' ? '§composer:0254' : '§composer:0255', { timeout: 10000 }); }
    update();
  }

  function learned(c) {
    const { kind, list } = learning, count = kind === 'knobs' ? KNOBS.length : PADS.length;
    if (c.cc == null || (kind === 'pads' && !c.raw) || !learnControl(midiMap, kind, list, c.cc)) return;
    snackbar(tr(kind === 'knobs' ? '§composer:0257' : '§composer:0258', list.length, c.cc), { timeout: 2500 });
    if (list.length >= count) learn(null); else update();
  }

  // the display of the MPK mini mk3 names a knob that turns: what it sets here instead of K1-K8.
  // The names go into the program the keyboard has in use, until it is switched off or another
  // program is chosen. Knobs that send controllers the composer does not know become K1-K8 as
  // the keyboard has them
  async function nameKnobs() {
    try {
      const r = await mpkLabel({ names: knobs => {
        if (!knobs.every(k => midiMap.knobs.includes(k.cc))) {
          midiMap.knobs = knobs.map(k => k.cc);
          midiMap.pads = midiMap.pads.filter(n => !midiMap.knobs.includes(n));
          saveMidiMap(midiMap);
        }
        return knobs.map(k => KNOB_NAMES[midiMap.knobs.indexOf(k.cc)] ?? null);
      } });
      snackbar(tr('§composer:0266', r.names.join(', ')), { timeout: 8000 });
    } catch (e) {
      snackbar(e.code === 'none' ? '§composer:0267' : e.code === 'silent' ? '§composer:0268' : tr('§composer:0269', say(e)), { error: true, timeout: 8000 });
    }
    update();
  }

  function midiControl(c) {
    if (c.bend != null) return midiJoy('bend', c.bend);
    if (c.mod != null) return midiJoy('mod', c.mod);
    if (learning) return learned(c);
    if (c.sustain != null) {
      sustain = c.sustain;
      if (!sustain) { for (const code of [...sustained]) keyUp(code); sustained.clear(); }
      return;
    }
    if (el.hidden || !views || !isOpen() || document.querySelector('.md-dialog-scrim')) return;
    if (c.program != null) { if (c.program < st.song.instruments.length) { knobDone(); st.ins = c.program + 1; update(); } return; }
    if (c.knob != null) return midiKnob(c.knob, c.value);
    if (c.pad != null) { if (c.on) { knobDone(); PAD_ACTIONS[PADS[c.pad]](); } return; }
    // a controller that does nothing here: the status line names it, so a keyboard with another program is seen
    const news = st.midiCc?.[0] !== c.cc;
    st.midiCc = [c.cc, c.raw];
    if (news) update();
  }

  // the input chosen is heard while it is there, else all of them
  const pickInput = () => midi.select(midi.inputs().some(i => i.id === st.midiIn) ? st.midiIn : null);
  const midi = createMidiInput({ onKey: midiKey, onControl: midiControl, map: () => midiMap, onChange: name => {
    pickInput();
    snackbar(name ? tr('§composer:0243', name) : midi.inputs().length ? tr('§composer:0243', midi.inputs().map(i => i.name).join(', ')) : '§composer:0242', { timeout: 6000 });
    update();
  } });

  // the MIDI keyboard on or off; the browser asks for the permission the first time. quiet: after
  // a reload, only what went wrong is told
  async function midiOn(on, quiet = false) {
    st.midi = false;
    if (!on) {
      midi.disconnect();
      sustain = false; sustained.clear(); st.midiCc = null;
      midiJoy('bend', 0); midiJoy('mod', 0);
      if (learning) learn(null);
      for (const code of [...held.keys()]) if (code.startsWith('midi:')) keyUp(code);
    } else if (!midi.supported()) {
      if (!quiet) snackbar('§composer:0244', { error: true, timeout: 8000 });
    } else {
      try {
        await midi.connect();
        pickInput();
        st.midi = true;
        const names = midi.inputs().map(i => i.name);
        if (!quiet) snackbar(names.length ? tr('§composer:0243', names.join(', ')) : '§composer:0242', { timeout: 6000 });
      } catch (e) {
        snackbar(tr('§composer:0245', say(e)), { error: true, timeout: 8000 });
      }
    }
    update();
  }

  const insName = n => `${HEX[n]} ${st.song.instruments[n - 1].name}`;
  function padMenu(anchor) {
    const choose = n => () => { st.padIns = n; update(); };
    openMenu(anchor, [{ header: '§composer:0320' },
      { label: '§composer:0322', icon: 'piano', checked: !padIns(), onclick: choose(null) }, { divider: true },
      ...st.song.instruments.map((_, k) => ({ label: insName(k + 1), icon: 'music_note', checked: padIns() === k + 1, onclick: choose(k + 1) }))]);
  }

  function midiMenu(anchor) {
    const inputs = midi.inputs(), only = midi.selected();
    const choose = id => () => { st.midiIn = id; pickInput(); update(); };
    openMenu(anchor, [{ header: '§composer:0238' },
      { label: '§composer:0239', checkbox: st.midi, onclick: () => midiOn(!st.midi) },
      { label: '§composer:0240', checkbox: st.midiWrite, tip: '§composer:0247', onclick: () => { st.midiWrite = !st.midiWrite; update(); } },
      { label: '§composer:0332', checkbox: st.recFine, tip: '§composer:0333', onclick: () => { st.recFine = !st.recFine; update(); } },
      ...(!st.midi ? [] : [{ divider: true }, ...(!inputs.length ? [{ label: '§composer:0242', disabled: true }] : [
        { label: '§composer:0241', icon: 'piano', checked: !only, onclick: choose(null) },
        ...inputs.map(i => ({ label: i.name, icon: 'piano', checked: only === i.id, onclick: choose(i.id) }))]),
      { divider: true },
      { label: tr('§composer:0321', padIns() ? insName(padIns()) : '§composer:0322'), icon: 'apps', tip: '§composer:0323', onclick: () => padMenu(anchor) },
      // the knobs and pads of a keyboard that sends other controllers than the MPK mini's factory program
      { divider: true },
      { label: learning?.kind === 'knobs' ? tr('§composer:0259', learning.list.length) : '§composer:0252', icon: 'tune', tip: '§composer:0254', onclick: () => learn('knobs') },
      { label: learning?.kind === 'pads' ? tr('§composer:0259', learning.list.length) : '§composer:0253', icon: 'apps', tip: '§composer:0255', onclick: () => learn('pads') },
      { label: '§composer:0264', icon: 'label', tip: '§composer:0265', onclick: nameKnobs },
      { label: '§composer:0260', icon: 'restart_alt', onclick: () => { learning = null; saveMidiMap(null); midiMap = loadMidiMap(); snackbar('§composer:0261'); update(); } }]),
    ]);
  }

  function enterNote(note) {
    const { row, voice } = st;
    edit(p => p.set([note, note === NOTE_OFF ? 0 : st.ins], at(row, voice)));
    moveTo(st.row + st.step);
  }

  // the popup of a cell (a double click, the right button, Enter): every note by octave, the
  // note off and the empty cell - or, in the instrument column, the instruments, in the columns
  // of the command the commands. A note sounds when it is chosen
  function cellPopup(anchor) {
    const o = at(st.row, st.voice), p = pattern();
    const pick = fn => () => { closeMenu(); dom.wrap?.focus({ preventScroll: true }); fn(); };
    if (st.col >= 2) {
      return openMenu(anchor, [{ header: tr('§composer:0050', hex2(st.row), st.voice + 1) },
        { label: 'none', icon: 'remove', checked: !p[o + 2], onclick: () => enterCommand(0) },
        ...COMMANDS.map(c => ({ label: tr('§composer:0132', HEX[c.value], c.label), icon: 'tune', tip: c.tip, checked: p[o + 2] === c.value, onclick: () => enterCommand(c.value) }))]);
    }
    if (st.col === 1) {
      return openMenu(anchor, [{ header: tr('§composer:0051', hex2(st.row), st.voice + 1) },
        { label: '§composer:0052', icon: 'remove', checked: !p[o + 1], onclick: () => enterInstrument(0) },
        ...st.song.instruments.map((x, k) => ({ label: tr('§composer:0132', HEX[k + 1], x.name), icon: 'piano', checked: p[o + 1] === k + 1, onclick: () => enterInstrument(k + 1) }))]);
    }
    const preview = note => {
      const voice = st.voice;
      send({ type: 'noteOn', voice, note, ins: st.ins });
      setTimeout(() => send({ type: 'noteOff', voice }), 350);
    };
    const grid = h('div', { class: 'trk-notes' },
      h('span', {}), NOTE_NAMES.map(n => h('span', { class: `trk-notes__head ${n[1] === '#' ? 'trk-notes__sharp' : ''}` }, n.replace('-', ''))),
      Array.from({ length: 8 }, (_, octave) => [h('span', { class: 'trk-notes__head' }, String(octave)),
        NOTE_NAMES.map((n, k) => {
          const note = octave * 12 + k + 1;
          if (note > NOTES) return h('span', {});
          return h('button', { class: `trk-notes__key ${n[1] === '#' ? 'trk-notes__sharp' : ''} ${p[o] === note ? 'trk-notes__key--current' : ''}`, type: 'button',
            'data-tip': noteName(note), 'data-autofocus': p[o] === note ? '' : undefined, onclick: pick(() => { preview(note); enterNote(note); }) }, noteName(note));
        })]));
    openMenu(anchor, [{ header: tr('§composer:0053', hex2(st.row), st.voice + 1, HEX[st.ins], st.song.instruments[st.ins - 1]?.name ?? '') }],
      h('div', {}, grid, h('div', { class: 'trk-notes__foot' },
        button('§composer:0134', { variant: p[o] === NOTE_OFF ? 'tonal' : 'outlined', onclick: pick(() => enterNote(NOTE_OFF)) }),
        button('§composer:0133', { variant: 'outlined', onclick: pick(() => { st.anchor = null; st.col = 0; clearCells(); }) }))));
  }

  function enterInstrument(n) {
    if (n > st.song.instruments.length) return snackbar(tr('§composer:0054', HEX[n]), { error: true });
    const { row, voice } = st;
    edit(p => { p[at(row, voice) + 1] = n; });
    if (n) { st.ins = n; update(); }
    moveTo(st.row + st.step);
  }

  // the command of the cell; the cursor goes on to its value
  function enterCommand(n) {
    if (n && !COMMANDS.some(c => c.value === n)) return snackbar(tr('§composer:0055', HEX[n]), { error: true });
    const { row, voice } = st;
    edit(p => { const o = at(row, voice); p[o + 2] = n; if (!n) p[o + 3] = 0; });
    if (n) moveTo(st.row, st.voice, 3); else moveTo(st.row + st.step);
  }

  // a digit of the value of the command: the digits move to the left
  function enterValue(digit) {
    const { row, voice } = st;
    edit(p => { const o = at(row, voice); p[o + 3] = ((p[o + 3] << 4) | digit) & 255; });
  }

  // a selection: its cells. Without one the part of the cell the cursor is in: the note with its
  // instrument, the instrument, the command with its value
  // the track of a voice in the pattern shown, or - voice null - the whole pattern is emptied: notes,
  // instruments and commands. One undo step
  const isEmpty = voice => {
    const p = pattern(), n = voices();
    for (let o = 0; o < p.length; o++) if (p[o] && (voice == null || Math.floor(o / CELL) % n === voice)) return false;
    return true;
  };
  async function clearPattern(voice = null) {
    if (isEmpty(voice)) return;
    const song = st.song, p = pattern(), id = song.orders[st.order], used = song.orders.filter(o => o === id).length;
    if (!(await confirmRemove({ what: voice == null ? tr('§composer:0330', hex2(id)) : tr('§composer:0329', voice + 1, hex2(id)),
      detail: used > 1 ? tr('§composer:0331', used) : null, kind: voice == null ? 'clear:pattern' : 'clear:track', verb: 'clear' }))) return;
    if (st.song !== song || pattern() !== p) return;
    edit(cells => { for (let r = 0; r < song.rows; r++) for (let v = 0; v < song.voices; v++) if (voice == null || v === voice) cells.set(EMPTY, at(r, v)); });
  }

  function clearCells() {
    const s = selection() ?? { r0: st.row, r1: st.row, v0: st.voice, v1: st.voice };
    const part = st.anchor ? [0, 1, 2, 3] : [[0, 1], [1], [2, 3], [2, 3]][st.col];
    edit(p => {
      for (let r = s.r0; r <= s.r1; r++) {
        for (let v = s.v0; v <= s.v1; v++) for (const k of part) p[at(r, v) + k] = 0;
      }
    });
  }

  // the cells of the voice from the cursor on move a row down (dir 1) or up (-1)
  function shiftTrack(dir) {
    const { row, voice } = st, rows = st.song.rows;
    edit(p => {
      const cells = [];
      for (let r = row; r < rows; r++) cells.push([...p.subarray(at(r, voice), at(r, voice) + CELL)]);
      if (dir > 0) { cells.unshift(EMPTY); cells.pop(); } else { cells.shift(); cells.push(EMPTY); }
      cells.forEach((c, k) => p.set(c, at(row + k, voice)));
    });
  }

  // the selected cells; without a selection the cell at the cursor (a note with its instrument and
  // command). Ctrl+A selects the track, again the pattern. The clip stays while the song changes
  function copy(cut = false) {
    const s = selection() ?? { r0: st.row, r1: st.row, v0: st.voice, v1: st.voice };
    const rows = s.r1 - s.r0 + 1, voices = s.v1 - s.v0 + 1, data = [], p = pattern();
    for (let r = s.r0; r <= s.r1; r++) for (let v = s.v0; v <= s.v1; v++) data.push(...p.subarray(at(r, v), at(r, v) + CELL));
    st.clip = { rows, voices, data };
    if (cut) {
      edit(q => { for (let r = s.r0; r <= s.r1; r++) for (let v = s.v0; v <= s.v1; v++) q.set(EMPTY, at(r, v)); });
    }
    snackbar(st.anchor ? tr('§composer:0127', cut ? '§composer:0232' : '§composer:0233', rows, rows > 1 ? 's' : '', voices > 1 ? tr('§composer:0234', voices) : tr('§composer:0136', s.v0 + 1))
      : tr(cut ? '§composer:0229' : '§composer:0228', noteName(p[at(s.r0, s.v0)]), s.r0));
  }

  // at the cursor; a copied track goes to the top of the voice
  function paste() {
    const c = st.clip;
    if (!c) return;
    const row = c.rows >= st.song.rows ? 0 : st.row, voice = st.voice;
    edit(p => {
      for (let r = 0; r < c.rows && row + r < st.song.rows; r++) {
        for (let v = 0; v < c.voices && voice + v < voices(); v++) p.set(c.data.slice((r * c.voices + v) * CELL, (r * c.voices + v + 1) * CELL), at(row + r, voice + v));
      }
    });
  }

  // the note at the cursor a semitone up or down (Alt + up / down); a note off and an empty cell stay
  function noteBy(d) {
    const { row, voice } = st;
    const n = pattern()[at(row, voice)];
    if (n < 1 || n > NOTES || n + d < 1 || n + d > NOTES) return;
    edit(p => { p[at(row, voice)] = n + d; });
  }

  function transposeBy(semitones) {
    const s = selection() ?? { r0: 0, r1: st.song.rows - 1, v0: st.voice, v1: st.voice };
    edit(p => transpose(p, s.r0, s.r1, s.v0, s.v1, semitones, voices()));
  }

  function selectAll() {
    // the track, then the pattern
    const track = st.anchor && st.anchor.row === 0 && st.row === st.song.rows - 1 && st.anchor.voice === st.voice;
    st.anchor = { row: 0, voice: track ? 0 : st.voice };
    st.row = st.song.rows - 1;
    if (track) st.voice = voices() - 1;
    update();
  }

  function setMuted(voice, on) {
    st.muted[voice] = on;
    if (audio) send({ type: 'mute', voice, on });
    update();
  }

  // every voice muted or heard: while one is heard they are all muted, else all heard again
  const allMuted = () => Array.from({ length: voices() }, (_, v) => !!st.muted[v]).every(Boolean);
  function toggleAllMuted() {
    const on = !allMuted();
    for (let v = 0; v < voices(); v++) if (!!st.muted[v] !== on) { st.muted[v] = on; if (audio) send({ type: 'mute', voice: v, on }); }
    update();
  }

  // the voices the game plays: up to three
  function toggleGame(voice) {
    const s = st.song, on = s.game.includes(voice);
    if (!on && s.game.length >= VOICES) return snackbar('§composer:0040', { error: true });
    songEdit(() => { s.game = on ? s.game.filter(v => v !== voice) : [...s.game, voice].sort((a, b) => a - b); });
  }

  function hear(all) {
    st.hearAll = all;
    syncSong();
    update();
  }

  // the song becomes the three voices of the SID the game plays
  async function keepGameVoices() {
    const s = st.song;
    const gone = Array.from({ length: s.voices }, (_, v) => v).filter(v => !s.game.includes(v)).map(v => v + 1);
    if (!(await confirmRemove({ what: tr('§composer:0219', gone.join(', ')), detail: tr('§composer:0220', s.game.map(v => v + 1).join(', ')), kind: 'song-voices', verb: 'remove' }))) return;
    if (st.song !== s) return;
    songEdit(() => { st.song = pickVoices(s, s.game); });
    st.muted.forEach((on, voice) => { if (on && audio) send({ type: 'mute', voice, on: false }); });
    st.muted = [];
    snackbar(tr('§composer:0042', s.game.map(v => v + 1).join(', ') || 'none'));
  }

  // --- the orders ------------------------------------------------------------------------------------

  function songEdit(fn) {
    snapshot();
    fn(st.song);
    st.voice = Math.min(st.voice, voices() - 1);
    clampCursor();
    syncSong();
    render();
  }

  // a position after the selected one: 'same' pattern, a 'new' one or a 'copy' of it
  function addOrder(kind) {
    const s = st.song;
    if (s.orders.length >= MAX_ORDERS) return snackbar(tr('§composer:0056', MAX_ORDERS), { error: true });
    if (kind !== 'same' && s.patterns.length >= MAX_PATTERNS) return snackbar(tr('§composer:0057', MAX_PATTERNS), { error: true });
    songEdit(() => {
      let p = s.orders[st.order];
      if (kind !== 'same') { s.patterns.push(kind === 'copy' ? pattern().slice() : newPattern(s.rows, s.voices)); p = s.patterns.length - 1; }
      s.orders.splice(st.order + 1, 0, p);
      if (s.loop !== NO_LOOP && s.loop > st.order) s.loop++;
      st.order++;
    });
  }

  async function removeOrder() {
    const s = st.song, at = st.order;
    if (s.orders.length < 2) return;
    if (!(await confirmRemove({ what: tr('§composer:0214', hex2(at)), detail: '§composer:0215', kind: 'song-order', verb: 'remove' }))) return;
    if (st.song !== s || st.order !== at) return;
    songEdit(() => {
      s.orders.splice(st.order, 1);
      if (s.loop !== NO_LOOP && (s.loop > st.order || s.loop >= s.orders.length)) s.loop = Math.max(0, s.loop - 1);
    });
  }

  // the pattern of the selected position; one past the last pattern makes a new one
  function stepPattern(dir) {
    const s = st.song, p = s.orders[st.order] + dir;
    if (p < 0) return;
    if (p >= s.patterns.length && s.patterns.length >= MAX_PATTERNS) return snackbar(tr('§composer:0057', MAX_PATTERNS), { error: true });
    songEdit(() => {
      if (p >= s.patterns.length) s.patterns.push(newPattern(s.rows, s.voices));
      s.orders[st.order] = p;
    });
  }

  // --- the instruments ---------------------------------------------------------------------------------

  // preset: a ready instrument of PRESETS, else a copy of the selected one
  function addInstrument(preset) {
    const s = st.song;
    if (s.instruments.length >= MAX_INSTRUMENTS) return snackbar(tr('§composer:0058', MAX_INSTRUMENTS), { error: true });
    songEdit(() => { s.instruments.push(preset ? { ...preset } : { ...newInstrument(), ...s.instruments[st.ins - 1], name: `instrument ${s.instruments.length + 1}` }); });
    st.ins = s.instruments.length;
    update();
  }

  function addMenu(anchor) {
    const full = st.song.instruments.length >= MAX_INSTRUMENTS;
    openMenu(anchor, [
      { label: '§composer:0078', icon: 'content_copy', disabled: full, onclick: () => addInstrument() },
      ...PRESETS.flatMap(g => [{ divider: true }, { header: g.group },
        ...g.instruments.map(x => ({ label: x.name, icon: 'piano', disabled: full, tip: WAVES.find(w => w.value === (x.wave & 0xf0))?.label, onclick: () => addInstrument(x) }))]),
    ]);
  }

  // the cells that play it lose their instrument, the instruments after it move up
  async function removeInstrument() {
    const s = st.song, n = st.ins;
    if (s.instruments.length < 2) return;
    let notes = 0;
    for (const p of s.patterns) for (let o = 1; o < p.length; o += CELL) if (p[o] === n) notes++;
    if (!(await confirmRemove({ what: tr('§composer:0216', HEX[n], s.instruments[n - 1]?.name ?? ''), detail: notes ? tr('§composer:0217', notes) : null, kind: 'song-instrument' }))) return;
    if (st.song !== s || st.ins !== n) return;
    songEdit(() => {
      s.instruments.splice(n - 1, 1);
      for (const p of s.patterns) for (let o = 1; o < p.length; o += CELL) p[o] = p[o] === n ? 0 : p[o] > n ? p[o] - 1 : p[o];
    });
    if (st.padIns >= n) st.padIns = st.padIns === n ? null : st.padIns - 1;
  }

  // a value of the selected instrument, from a slider: the drag is one undo step
  function setIns(key, value, done) {
    if (!sliding) snapshot();
    sliding = !done;
    st.song.instruments[st.ins - 1][key] = value;
    syncSong();
    if (done) update();
  }

  // --- keys ------------------------------------------------------------------------------------------

  function onKey(e) {
    if (el.hidden || !dom.wrap || !isOpen() || document.querySelector('.md-dialog-scrim, .md-menu')) return;
    const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
    if (typing && !(typing.type === 'range' && NOTE_KEYS[e.code] != null && !e.ctrlKey && !e.metaKey)) {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 's') handled(e, () => save(true));
      return;
    }
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase(), extend = e.shiftKey;
    if (mod) {
      // Ctrl+S is the save of the whole project (app.js); Shift+Ctrl+S saves the song as
      const f = { s: e.shiftKey ? () => save(true) : null, z: () => (e.shiftKey ? restore(st.redo, st.undo) : restore(st.undo, st.redo)), y: () => restore(st.redo, st.undo),
        c: () => copy(), x: () => copy(true), v: paste, a: selectAll }[key];
      if (f) handled(e, f);
      return;
    }
    if (e.altKey) {                                     // Alt + up / down: the note at the cursor a semitone up or down (a selection: all of it)
      const d = { ArrowUp: 1, ArrowDown: -1 }[e.key];
      if (d) handled(e, () => (st.anchor ? transposeBy(d) : noteBy(d)));
      return;
    }
    const page = Math.min(16, st.song.rows >> 1);
    const nav = {
      ArrowUp: () => moveTo(st.row - 1, st.voice, st.col, { extend }), ArrowDown: () => moveTo(st.row + 1, st.voice, st.col, { extend }),
      ArrowLeft: () => moveColumn(-1, extend), ArrowRight: () => moveColumn(1, extend),
      PageUp: () => moveTo(Math.max(0, st.row - page), st.voice, st.col, { extend }), PageDown: () => moveTo(Math.min(st.song.rows - 1, st.row + page), st.voice, st.col, { extend }),
      Home: () => moveTo(0, st.voice, st.col, { extend }), End: () => moveTo(st.song.rows - 1, st.voice, st.col, { extend }),
      Tab: () => moveTo(st.row, (st.voice + (e.shiftKey ? voices() - 1 : 1)) % voices(), 0),
      ' ': () => (e.shiftKey && !st.playing ? play('pattern') : playPause()),
      Escape: () => { st.anchor = null; update(); },
      Enter: () => cellPopup(dom.scroll.children[st.row].querySelectorAll(COL_CLASS[st.col])[st.voice]),
      Delete: () => { if (e.shiftKey) shiftTrack(-1); else { clearCells(); if (!st.anchor) moveTo(st.row + st.step); } },
      Backspace: () => { st.anchor = null; clearCells(); moveTo(st.row - 1); },
      Insert: () => shiftTrack(1),
      '+': () => setOctave(st.octave + 1), '-': () => setOctave(st.octave - 1),
    }[e.key];
    if (nav && (e.key !== 'Tab' || dom.wrap.contains(document.activeElement))) return handled(e, nav);
    if (st.col >= 1 && !typing && !st.rec) {            // recording, the keys are a piano in every column
      const n = HEX.indexOf(e.key.toUpperCase());
      if (n >= 0 && e.key.length === 1) handled(e, () => [enterInstrument, enterCommand, enterValue][st.col - 1](n));
      return;
    }
    if (e.code === 'Digit1' && !typing && !st.rec) return handled(e, () => { if (!e.repeat) enterNote(NOTE_OFF); });
    const semitone = NOTE_KEYS[e.code];
    if (semitone == null) return;
    handled(e, () => {
      const note = st.octave * 12 + semitone + 1;
      if (e.repeat || note > NOTES) return;
      if (st.rec && !typing) { if (!held.has(e.code)) playNote(e.code, note, st.ins, nextVoice(), e.timeStamp); return; }
      jam(e.code, note);
      if (!typing) enterNote(note);                       // on a slider the keys only play: the sound of the instrument
    });
  }

  // the key is the editor's: not the browser's, not the application's
  function handled(e, fn) {
    e.preventDefault();
    e.stopPropagation();
    fn();
  }

  function setOctave(o) {
    st.octave = Math.max(0, Math.min(7, o));
    update();
  }

  // --- the views --------------------------------------------------------------------------------------

  function statusText() {
    const s = selection(), i = st.song.instruments[st.ins - 1];
    return [
      `${st.file ?? '§composer:0135'}${st.dirty ? ' · changed' : ''}`,
      tr('§composer:0059', hex2(st.order), st.song.orders.length, hex2(st.song.orders[st.order]), hex2(st.row), st.voice + 1),
      tr('§composer:0060', st.octave, HEX[st.ins], i?.name ?? ''),
      st.rec ? tr(st.playing ? '§composer:0324' : '§composer:0319') : '',
      s ? tr('§composer:0137', s.r1 - s.r0 + 1) : '',
      st.midi && learning ? tr(learning.kind === 'knobs' ? '§composer:0262' : '§composer:0263', learning.list.length + 1) : st.midi && st.midiCc ? tr('§composer:0250', st.midiCc[0]) : '',
      tr('§composer:0131', encode(st.song).length),
    ].filter(Boolean).join(' · ');
  }

  // the pattern: the head with the voices, the rows. The cursor stays in view, the row that plays
  // in the middle
  function Pattern() {
    const last = useRef({});
    const p = pattern(), sel = selection();
    const playRow = st.pos && st.pos.order === st.order ? st.pos.row : -1;
    useLayoutEffect(() => {
      const was = last.current;
      if (playRow >= 0 && playRow !== was.playRow) {
        const r = dom.scroll.children[playRow];
        if (r) dom.scroller.scrollTop = r.offsetTop - dom.scroller.clientHeight / 2;
      } else if (st.row !== was.row || st.order !== was.order) dom.scroll.children[st.row]?.scrollIntoView({ block: 'nearest' });
      last.current = { playRow, row: st.row, order: st.order };
    });
    // a click sets the cursor, a double click or the right button opens the popup: the notes, or the instruments
    const cell = (r, v, col, cls, text, empty) => h('span', {
      class: `${cls} ${empty ? 'trk-empty' : ''} ${r === st.row && v === st.voice && st.col === col ? 'trk-cursor' : ''}`,
      onpointerdown: e => { dom.wrap.focus({ preventScroll: true }); moveTo(r, v, col, { extend: e.shiftKey }); },
      ondblclick: e => cellPopup(e.currentTarget),
      oncontextmenu: e => { e.preventDefault(); const at = e.currentTarget; moveTo(r, v, col); cellPopup(at); },
    }, text);
    const game = st.song.game;
    // the head stays at the top of the rows; a song of many voices scrolls to the side
    return h('div', { class: 'trk-pattern', tabindex: 0, ref: x => { dom.wrap = x; } },
      h('div', { class: 'trk-scroll', ref: x => { dom.scroller = x; } },
        h('div', { class: 'trk-row trk-head' }, h('span', { class: 'trk-num' }, hex2(st.song.orders[st.order])),
          Array.from({ length: voices() }, (_, v) => h('span', { class: `trk-cell trk-voice-head ${game.includes(v) ? 'trk-voice-head--game' : ''}` },
            h('button', { class: `trk-voice ${st.muted[v] ? 'trk-voice--muted' : ''}`, type: 'button',
              'data-tip': st.muted[v] ? '§composer:0061' : '§composer:0062', onclick: () => setMuted(v, !st.muted[v]) },
            icon(st.muted[v] ? 'volume_off' : 'volume_up', 'msr--xs'), tr('§composer:0065', v + 1)),
            h('button', { class: `trk-game ${game.includes(v) ? 'trk-game--on' : ''}`, type: 'button',
              'data-tip': game.includes(v) ? tr('§composer:0041', game.indexOf(v) + 1) : '§composer:0039',
              onclick: () => toggleGame(v) }, icon('sports_esports', 'msr--xs')),
            h('button', { class: 'trk-game trk-clear', type: 'button', disabled: isEmpty(v), 'data-tip': tr('§composer:0327', v + 1), 'aria-label': tr('§composer:0327', v + 1),
              onclick: () => clearPattern(v) }, icon('delete_sweep', 'msr--xs'))))),
        h('div', { class: 'trk-rows', ref: x => { dom.scroll = x; } }, Array.from({ length: st.song.rows }, (_, r) =>
        h('div', { key: r, class: `trk-row ${r % 16 === 0 ? 'trk-row--bar' : r % 4 === 0 ? 'trk-row--beat' : ''} ${r === playRow ? 'trk-row--playing' : ''}` },
          h('span', { class: 'trk-num' }, hex2(r)),
          Array.from({ length: voices() }, (_, v) => {
            const o = at(r, v), note = p[o], ins = p[o + 1];
            const selected = !!sel && r >= sel.r0 && r <= sel.r1 && v >= sel.v0 && v <= sel.v1;
            const cmd = p[o + 2], value = p[o + 3];
            return h('span', { class: `trk-cell ${st.muted[v] ? 'trk-cell--muted' : ''} ${selected ? 'trk-cell--selected' : ''}` },
              cell(r, v, 0, 'trk-note', noteName(note), !note), cell(r, v, 1, 'trk-ins', ins ? hex2(ins) : '--', !ins),
              cell(r, v, 2, 'trk-cmd', cmd ? HEX[cmd] : '-', !cmd), cell(r, v, 3, 'trk-val', cmd ? hex2(value) : '--', !cmd));
          }))))));
  }

  function ordersView() {
    const s = st.song;
    return h('div', { class: 'trk-orders' },
      h('div', { class: 'trk-orders__head' }, h('span', { class: 'section__title' }, '§composer:0066')),
      h('div', { class: 'trk-orders__list' }, s.orders.map((p, k) => h('button', {
        class: `trk-order ${k === st.order ? 'trk-order--selected' : ''} ${st.pos && k === st.pos.order ? 'trk-order--playing' : ''}`, type: 'button',
        onclick: () => { st.order = k; st.anchor = null; update(); } },
      h('span', { class: 'trk-num' }, hex2(k)), h('span', {}, hex2(p)), k === s.loop ? icon('replay', 'msr--xs') : ''))),
      h('div', { class: 'trk-orders__tools' },
        iconButton('remove', '§composer:0067', () => stepPattern(-1)),
        iconButton('add', '§composer:0068', () => stepPattern(1)),
        iconButton('playlist_add', '§composer:0069', () => addOrder('same')),
        iconButton('note_add', '§composer:0070', () => addOrder('new')),
        iconButton('content_copy', '§composer:0071', () => addOrder('copy')),
        iconButton('replay', '§composer:0120', () => songEdit(() => { s.loop = s.loop === st.order ? NO_LOOP : st.order; })),
        iconButton('delete', '§composer:0121', removeOrder)));
  }

  const section = (title, action, ...content) => uiSection(title, content, action);

  function sideView() {
    const s = st.song, i = s.instruments[st.ins - 1];
    const num = (label, key, max, format, tip, min = 0) => slider({ label, value: i[key], min, max, format, tip,
      oninput: v => setIns(key, v, false), onchange: v => setIns(key, v, true) });
    const semitones = v => (v ? tr('§composer:0128', v, v > 1 ? 's' : '') : 'off');
    const local = (label, key, min, max, format) => slider({ label, value: st[key], min, max, format, oninput: v => { st[key] = v; update(); } });
    const pulse = !!(i.wave & 0x40);
    // the row of a table an instrument starts at: up to the rows the table has
    const rowOf = v => (v ? tr('§composer:0175', hex2(v)) : 'off');
    const tabRow = (label, key, table) => num(label, key, Math.max(1, s.tables[table].length, i[key]), rowOf);
    return [
      section('§composer:0138', null,
        slider({ label: '§composer:0139', value: s.tempo, min: 1, max: 24, format: v => tr('§composer:0072', v, Math.round(750 / v)),
          tip: '§composer:0122',
          oninput: v => { if (!sliding) snapshot(); sliding = true; s.tempo = v; syncSong(); }, onchange: () => { sliding = false; update(); } }),
        select({ label: '§composer:0073', value: s.rows, options: [...new Set([...ROW_CHOICES, s.rows])].sort((a, b) => a - b).map(r => ({ value: r, label: tr('§composer:0130', r) })),
          onchange: v => songEdit(() => setRows(s, Number(v))) }),
        h('div', { class: 'trk-two' }, local('§composer:0074', 'octave', 0, 7), local('§composer:0075', 'step', 0, 8)),
        choosing() ? h('div', { class: 'trk-game-voices' },
          h('div', { class: 'section__hint' }, tr('§composer:0043', s.voices, s.game.length ? s.game.map(v => v + 1).join(', ') : 'none')),
          segmented([{ value: 'all', label: '§composer:0035' }, { value: 'game', label: '§composer:0036' }], st.hearAll ? 'all' : 'game', v => hear(v === 'all')),
          s.voices > VOICES ? button('§composer:0037', { variant: 'outlined', icon: 'delete_sweep', onclick: keepGameVoices,
            tip: '§composer:0038' }) : null) : null),
      section('§composer:0076', iconButton('add', '§composer:0077', e => addMenu(e.currentTarget)),
        h('div', { class: 'trk-instruments' }, s.instruments.map((x, k) => h('button', { class: `trk-instrument ${k + 1 === st.ins ? 'trk-instrument--selected' : ''}`, type: 'button',
          onclick: () => { st.ins = k + 1; update(); } },
        h('span', { class: 'trk-num' }, HEX[k + 1]), h('span', { class: 'trk-instrument__name' }, x.name),
        h('span', { class: 'trk-instrument__wave' }, WAVES.find(w => w.value === (x.wave & 0xf0))?.label ?? '')))),
        h('div', { class: 'section__hint', style: { margin: '8px 0 0' } }, '§composer:0086')),
      // keyed by the instrument: its sliders and its name start anew with another one
      h('div', { key: `${st.ins}:${s.instruments.length}` }, section(tr('§composer:0141', HEX[st.ins]), s.instruments.length > 1 ? iconButton('delete', '§composer:0087', removeInstrument) : null,
        field({ label: '§composer:0148', value: i.name, dense: true, onchange: v => songEdit(() => { i.name = v.replace(/[^\x20-\x7e]/g, '').slice(0, 12) || 'instrument'; }) }),
        // the waveform, then sync and ring modulation with the voice before (the SID's: voice 3 for
        // voice 1) as buttons that are on or off; ring modulates the triangle - with another
        // waveform the SID plays it without
        segmented(WAVES.map(w => ({ value: String(w.value), label: w.label })), String(i.wave & 0xf0), v => songEdit(() => { i.wave = Number(v) | (i.wave & (SYNC | RING)); }),
          [[SYNC, '§composer:0185', '§composer:0221'], [RING, '§composer:0186', '§composer:0222']].map(([bit, label, tip]) => ({ label: tr(label), tip: tr(tip), on: !!(i.wave & bit),
            onchange: on => songEdit(() => { i.wave = on ? i.wave | bit : i.wave & ~bit; }) })), 'md-segmented--fill'),
        h('div', { class: 'trk-two' },
          num('§composer:0142', 'a', 15, v => ms(ATTACK_MS[v])), num('§composer:0143', 'd', 15, v => ms(ATTACK_MS[v] * 3)),
          num('§composer:0144', 's', 15, v => `${v} / 15`, '§composer:0088'), num('§composer:0145', 'r', 15, v => ms(ATTACK_MS[v] * 3))),
        pulse ? h('div', { class: 'trk-two' },
          num('§composer:0089', 'pulse', 4095, v => tr('§composer:0118', Math.round(v / 40.95)), '§composer:0090'),
          num('§composer:0091', 'pwm', 255, v => (v ? tr('§composer:0092', v) : 'off'), '§composer:0093')) : '',
        h('div', { class: 'trk-two' },
          num('§composer:0094', 'vibDepth', 15, v => (v ? String(v) : 'off'), '§composer:0095'),
          num('§composer:0096', 'vibSpeed', 15, v => (v ? String(v) : 'off'))),
        h('div', { class: 'trk-two' },
          num('§composer:0097', 'arp1', 15, semitones, '§composer:0123'),
          num('§composer:0098', 'arp2', 15, semitones, '§composer:0099')),
        h('div', { class: 'md-label-medium', style: { margin: '12px 0 4px' }, 'data-tip': '§composer:0100' }, '§composer:0146'),
        segmented(FILTERS.map(f => ({ value: String(f.value), label: f.label })), String(i.filter), v => songEdit(() => { i.filter = Number(v); })),
        i.filter ? h('div', { class: 'trk-two' },
          num('§composer:0101', 'cutoff', 255, v => `${Math.round((30 + v * 8 * 5.8) / 10) * 10} Hz`, '§composer:0102'),
          num('§composer:0103', 'res', 15, v => `${v} / 15`, '§composer:0104'),
          num('§composer:0105', 'sweep', 127, v => (v ? tr('§composer:0106', v > 0 ? '+' : '', v) : 'off'), '§composer:0107', -128)) : '',
        h('div', { class: 'md-label-medium', style: { margin: '12px 0 4px' }, 'data-tip': '§composer:0174' }, '§composer:0158'),
        h('div', { class: 'trk-two' },
          tabRow('§composer:0169', 'waveTab', 'wave'), tabRow('§composer:0170', 'pulseTab', 'pulse'),
          tabRow('§composer:0171', 'filterTab', 'filter'), tabRow('§composer:0172', 'vibTab', 'speed'),
          i.vibTab ? num('§composer:0173', 'vibDelay', 255, v => (v ? tr('§composer:0176', v) : 'off')) : null))),
      tablesView(),
      section('§composer:0108', null,
        h('div', { class: 'inline-actions' },
          ...[[-12, '§composer:0109'], [-1, '− 1'], [1, '+ 1'], [12, '§composer:0110']].map(([n, label]) =>
            button(label, { variant: 'tonal', tip: tr('§composer:0129', n, Math.abs(n) > 1 ? 's' : ''), onclick: () => transposeBy(n) }))),
        // copy, cut and paste of the selected cells, or of the note at the cursor (the keys do the same)
        h('div', { class: 'inline-actions trk-clip', style: { marginTop: '8px' } },
          button('§composer:0223', { variant: 'tonal', icon: 'content_copy', tip: '§composer:0226', onclick: () => copy() }),
          button('§composer:0224', { variant: 'tonal', icon: 'content_cut', tip: '§composer:0227', onclick: () => copy(true) }),
          button('§composer:0225', { variant: 'tonal', icon: 'content_paste', tip: '§composer:0230', disabled: !st.clip, onclick: paste })),
        h('div', { class: 'section__hint', style: { margin: '12px 0 0' } },
          '§composer:0276', ' ',
          '§composer:0157',
          ' ', '§composer:0275', ' ',
          '§composer:0236',
          '§composer:0111', ' ', '§composer:0246', ' ', '§composer:0251')),
    ];
  }

  // the tables of the song: a row is a left and a right byte, typed in hex
  // a byte of a row of a table, chosen in a popup: what it does, by name - no values. at: the
  // mouse, or the field
  function tablePopup(at, k, n, side) {
    const rows = st.song.tables[k], [l, r] = rows[n], cur = side ? r : l;
    const setRow = (a, b) => songEdit(() => { rows[n][0] = a; rows[n][1] = b; });
    const set = v => setRow(side ? l : v, side ? v : r);
    const item = (v, text, row = null) => ({ label: text, checked: row ? l === row[0] && r === row[1] : cur === v, onclick: () => (row ? setRow(...row) : set(v)) });
    // a key of a grid: its text, whether it is the value now, what it sets
    const key = (text, current, fn, extra = '') => h('button', { class: `trk-notes__key ${extra} ${current ? 'trk-notes__key--current' : ''}`, type: 'button',
      'data-autofocus': current ? '' : undefined, onclick: () => { closeMenu(); fn(); } }, text);
    const head = text => h('div', { class: 'md-menu__header' }, text);
    const grid = (keys, wide = false) => h('div', { class: `trk-picks ${wide ? 'trk-picks--wide' : ''}` }, keys);
    const title = { header: tr(side ? '§composer:0178' : '§composer:0177', hex2(n + 1)) };
    const open = (items, ...content) => openMenu(at, [title, ...items].filter(Boolean), content.length ? h('div', {}, ...content) : null);
    const unused = () => open([{ label: '§composer:0194', disabled: true }]);
    const jumpItem = item(0xff, tr('§composer:0182'), l === 0xff ? [l, r] : [0xff, 0]);
    // the right byte of a jump: the end, or a row of the table
    if (side && l === 0xff && k !== 'speed') {
      return openMenu(at, [{ header: tr('§composer:0191') }, item(0, tr('§composer:0183')),
        ...rows.map((x, j) => item(j + 1, `${tr('§composer:0175', hex2(j + 1))} · ${rowText(k, x[0], x[1])[0]}`))]);
    }
    // a sweep: so many frames (left), so much a frame (right)
    const frames = keep => [head('§composer:0202'), grid(FRAME_PICKS.map(f => key(String(f), l === f, () => setRow(f, keep))))];
    const speeds = () => [head('§composer:0203'), grid(SPEED_PICKS.map(s => key(s > 0 ? `+${s}` : String(s), signedText(r) === (s > 0 ? `+${s}` : String(s)), () => set(s & 255))))];
    if (k === 'wave') {
      const wkey = (v, text, extra) => key(text, cur === v, () => set(v), extra);
      if (!side) {
        const shown = WAVE_CHOICES.includes(cur) || cur < 0x10 || cur >= 0xf0 ? WAVE_CHOICES : [...WAVE_CHOICES, cur];
        return open([item(0, tr('§composer:0179')), { header: '§composer:0189' }, ...shown.map(v => item(v, waveName(v))), { divider: true }, jumpItem,
          cur >= 0xf0 && cur < 0xff ? item(cur, tr('§composer:0181')) : null],
        head('§composer:0190'), grid(Array.from({ length: 15 }, (_, j) => wkey(j + 1, String(j + 1)))));
      }
      if (isWait(l) || (l >= 0xf0 && l < 0xff)) return unused();
      const notes = h('div', { class: 'trk-notes' },
        h('span', {}), NOTE_NAMES.map(x => h('span', { class: `trk-notes__head ${x[1] === '#' ? 'trk-notes__sharp' : ''}` }, x.replace('-', ''))),
        Array.from({ length: 8 }, (_, octave) => [h('span', { class: 'trk-notes__head' }, String(octave)),
          NOTE_NAMES.map((x, j) => (octave * 12 + j < NOTES && octave * 12 + j <= 0x5f
            ? wkey(0x80 + octave * 12 + j, noteName(octave * 12 + j + 1), x[1] === '#' ? 'trk-notes__sharp' : '') : h('span', {})))]));
      return open([item(0, tr('§composer:0188')), item(0x80, tr('§composer:0184'))],
        head('§composer:0192'), grid([...Array.from({ length: 24 }, (_, j) => wkey(0x68 + j, `-${24 - j}`)), ...Array.from({ length: 36 }, (_, j) => wkey(j + 1, `+${j + 1}`))]),
        head('§composer:0193'), notes);
    }
    if (k === 'pulse') {
      if (!side) {
        return open([item(0, tr('§composer:0196'), [0, 0]), item(0, tr('§composer:0197'), isSet(l) ? [l, r] : [0x88, 0]), jumpItem],
          ...frames(l && l < 0x80 ? r : 0x10));
      }
      if (isSet(l)) {
        const width = p => { const w = Math.min(0xfff, Math.round(p * 40.95)); return [0x80 | (w >> 8), w & 255]; };
        return open([], head('§composer:0204'), grid(Array.from({ length: 19 }, (_, j) => (j + 1) * 5).map(p => key(`${p} %`, percent(l, r) === p, () => setRow(...width(p))))));
      }
      return l ? open([], ...speeds()) : unused();
    }
    if (k === 'filter') {
      if (!side) {
        return open([{ header: '§composer:0205' }, ...FILTER_TYPES.map(m => item(0, filterName(m), [0x80 | (m << 4), isSet(l) ? r : 0x80])).map((x, j) => ({ ...x,
          checked: isSet(l) && ((l >> 4) & 7) === FILTER_TYPES[j] })), { divider: true }, item(0, tr('§composer:0200'), !l ? [0, r] : [0, 0x40]), jumpItem],
        ...frames(l && l < 0x80 ? r : 0x02));
      }
      if (isSet(l)) return open([], head('§composer:0206'), grid(Array.from({ length: 16 }, (_, j) => key(String(j), r >> 4 === j, () => set(j << 4)))));
      if (!l) {
        return open([], head('§composer:0207'), grid([...Array.from({ length: 16 }, (_, j) => j * 16), 255].map(v => key(cutoffText(v), r === v, () => set(v))), true));
      }
      return open([], ...speeds());
    }
    // the speed table: a vibrato (frames of a half wave, depth) or a speed of a slide or glide
    const slides = [head('§composer:0211'), grid(SLIDE_PICKS.map(v => key(String(v), ((l << 8) | r) === v, () => setRow(v >> 8, v & 255))))];
    if (!side) return open([], head('§composer:0208'), grid([...Array.from({ length: 17 }, (_, j) => j), 24, 32, 48, 64, 96, 128].map(f => key(String(f), l === f, () => set(f)))), ...slides);
    return open([], head('§composer:0209'), grid([0, 1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 255].map(v => key(String(v), r === v, () => set(v)))), ...slides);
  }

  function tablesView() {
    const s = st.song, k = st.table, rows = s.tables[k];
    // a byte shows only what it does; a double click opens its popup at the mouse, Enter under it
    const byte = (r, n, side) => h('button', { class: 'trk-table__pick', type: 'button', 'aria-label': tr(side ? '§composer:0178' : '§composer:0177', hex2(n + 1)),
      'data-tip': k === 'speed' ? tr('§composer:0212', (r[0] << 8) | r[1]) : '§composer:0195',
      ondblclick: e => tablePopup({ x: e.clientX, y: e.clientY }, k, n, side),
      onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); tablePopup(e.currentTarget, k, n, side); } } },
    rowText(k, r[0], r[1])[side] || '-');
    return section('§composer:0158', null,
      segmented(TABLES.map(t => ({ value: t, label: TABLE_LABELS[t] })), k, v => { st.table = v; update(); }),
      rows.length ? h('div', { class: 'trk-table' }, rows.map((r, n) => h('div', { class: 'trk-table__row', key: `${k}:${n}` },
        h('span', { class: 'trk-num' }, hex2(n + 1)),
        [0, 1].map(side => byte(r, n, side))))) : null,
      h('div', { class: 'inline-actions' },
        iconButton('add', '§composer:0167', () => { if (rows.length < MAX_TABLE_ROWS) songEdit(() => { rows.push([0, 0]); }); }),
        iconButton('remove', '§composer:0168', async () => {
          if (rows.length && await confirmRemove({ what: tr('§composer:0218', hex2(rows.length), TABLE_LABELS[k]), kind: 'song-table-row', verb: 'remove' })) songEdit(() => { rows.pop(); });
        })),
      h('div', { class: 'section__hint' }, TABLE_HINTS[k]));
  }

  function barView() {
    if (!isOpen()) return null;             // no project: nothing to edit, like screen and sprites
    const playing = st.playing;
    return h('div', { class: 'screen-bar' },
      h('span', { class: 'md-title-medium' }, '§composer:0316'),
      h('span', { class: 'screen-bar__sep' }),
      songSelect && select({ label: '§composer:0138', hideLabel: true, value: st.file ?? '', dense: true, cls: 'screen-bar__sprite',
        // the open song is the first option and carries its own path, so the select shows its name
        options: [{ value: st.file ?? '', label: st.file ?? '§composer:0135' }, ...st.files.filter(f => f !== st.file).map(f => ({ value: f, label: f }))],
        onchange: v => { if (v) openFile(v); } }),
      iconButton('add', '§composer:0112', newFile),
      h('span', { class: 'screen-bar__sep' }),
      iconButton('undo', '§composer:0307', () => restore(st.undo, st.redo)),
      iconButton('redo', '§composer:0308', () => restore(st.redo, st.undo)),
      iconButton('delete_sweep', '§composer:0328', () => clearPattern(), 'trk-clear-all'),
      h('span', { class: 'screen-bar__sep' }),
      iconButton(playing ? 'pause' : 'play_arrow', playing ? '§composer:0326' : '§composer:0113', playPause, `trk-play ${playing ? 'md-icon-button--selected' : ''}`),
      iconButton('repeat_one', '§composer:0114', () => play('pattern'), playing === 'pattern' ? 'md-icon-button--selected' : ''),
      iconButton('stop', '§composer:0115', stop),
      iconButton('fiber_manual_record', st.rec ? (playing ? '§composer:0324' : '§composer:0319') : '§composer:0318', () => setRecord(!st.rec),
        `trk-rec ${st.rec ? `trk-rec--${playing ? 'on' : 'armed'}` : ''}`),
      iconButton(allMuted() ? 'volume_off' : 'volume_up', allMuted() ? '§composer:0064' : '§composer:0063', toggleAllMuted, allMuted() ? 'md-icon-button--selected' : ''),
      h('span', { class: 'screen-bar__sep' }),
      iconButton('piano', st.midi ? (st.midiWrite ? '§composer:0249' : '§composer:0248') : '§composer:0238', e => midiMenu(e.currentTarget), `trk-midi ${st.midi ? 'md-icon-button--selected' : ''}`),
      h('div', { class: 'app-bar__spacer' }));
  }

  // what an Export button of the host offers here
  const exportFormats = () => (!isOpen() || !st.song ? [] : [{ label: '§composer:0237', icon: 'music_note', name: exportName(st.file ?? 'song', 'sng'),
    description: '§composer:0277', bytes: () => encode(st.song) }]);

  // the changed song into its file, for the Save of the host: a new song asks for its path.
  // false: that was cancelled
  async function saveChanges() {
    if (!st.dirty) return true;
    await save(false, { quiet: true });
    return !st.dirty;
  }

  const bodyView = () => !isOpen() ? null : h('div', { class: 'screen-body' },
    h('div', { class: 'screen-main' }, h('div', { class: 'trk' }, ordersView(), h(Pattern, {})), h('div', { class: 'screen-foot' }, h('span', { class: 'md-body-small screen-status' }, statusText()))),
    sidePanel('§composer:0316', sideView()));

  function render() {
    views ??= [mount(bar, barView), mount(el, bodyView)];
    update();
    if (isOpen()) onRoute?.();
  }

  addEventListener('keydown', onKey, true);
  for (const gesture of ['pointerup', 'keydown']) addEventListener(gesture, wake, true);
  addEventListener('keyup', e => keyUp(e.code, e.timeStamp), true);
  addEventListener('blur', () => { for (const code of [...held.keys()]) keyUp(code); });

  async function open() {
    if (!isOpen()) return render();
    await listFiles();
    const first = st.files.find(f => /\.sng$/i.test(f));
    if (!views && !st.file && first) return openFile(first);
    render();
  }

  // the view closes: the song stops, the cursor stays
  function close() {
    if (st.playing) playPause();
    st.rec = false;
  }

  // a song the host names
  async function selectFile(file) {
    await listFiles();
    if (file !== st.file) await openFile(file);
  }

  // what a reload keeps (keepUi of the host): the cursor in the song, the instrument, the octave, the table shown,
  // the MIDI keyboard
  const KEEP = ['order', 'row', 'voice', 'col', 'ins', 'octave', 'step', 'table', 'hearAll', 'midi', 'midiWrite', 'recFine', 'midiIn', 'padIns'];
  keepUi('composer', { save: () => Object.fromEntries(KEEP.filter(k => st[k] !== undefined).map(k => [k, structuredClone(st[k])])),
    load(s) { for (const k of KEEP) if (s[k] !== undefined) st[k] = s[k]; if (st.midi) midiOn(true, true); if (!el.hidden) render(); } });

  return { open, close, select: selectFile, saveChanges, exportFormats, importFormats, isDirty: () => st.dirty, current: () => st.file };
}
