// host.js - what the composer takes from the program it is built into. The module imports nothing
// of a host: createComposer (composer.js) is given it and sets it here, once, before the first use;
// the bindings below are live, so the other files import them like those of a module.
//
//   ui            the UI library on Preact (pui.js of yopaca and nerdsuite): UI names what is used
//   files         the files of the open project: FILES names the functions
//   tr            tr(label, ...values): the text of a label in the language of the UI
//   addTexts      addTexts(scope, {en, de, tlh}): the texts of a module, under its name. Every module has
//                 a scope of its own: the sources say '§composer:0001', lang/ has '§0001' - the numbers of
//                 the host and of other modules do not meet them
//   keepUi        keepUi(name, {save, load}): the state a reload keeps; none: nothing is kept
//   musicFolder   the folder a new song is proposed in

import { Message } from './messages.js';
import en from './lang/en.js';
import de from './lang/de.js';
import tlh from './lang/tlh.js';

export const SCOPE = 'composer';

const UI = ['h', 'mount', 'useRef', 'useLayoutEffect', 'icon', 'iconButton', 'button', 'field', 'select', 'segmented', 'slider', 'snackbar',
  'promptDialog', 'confirmDialog', 'section', 'sidePanel', 'openMenu', 'closeMenu', 'confirmRemove'];
const FILES = ['listBinaries', 'readBinary', 'writeBinary', 'isOpen'];

export let h, mount, useRef, useLayoutEffect, icon, iconButton, button, field, select, segmented, slider, snackbar,
  promptDialog, confirmDialog, uiSection, sidePanel, openMenu, closeMenu, confirmRemove;
export let listBinaries, readBinary, writeBinary, isOpen;
export let tr, keepUi, musicFolder;

// a message of the song files (messages.js), an error or a text in the language of the UI
export const say = x => (x instanceof Message ? tr(x.label, ...x.values.map(say)) : x instanceof Error ? (x.text ? say(x.text) : tr(x.message)) : x);

export function setHost(host) {
  const missing = [...UI.filter(n => typeof host?.ui?.[n] !== 'function').map(n => `ui.${n}`),
    ...FILES.filter(n => typeof host?.files?.[n] !== 'function').map(n => `files.${n}`), ...['tr', 'addTexts'].filter(n => typeof host?.[n] !== 'function')];
  if (missing.length) throw new Error(`the host of the composer lacks ${missing.join(', ')}`);
  ({ h, mount, useRef, useLayoutEffect, icon, iconButton, button, field, select, segmented, slider, snackbar,
    promptDialog, confirmDialog, section: uiSection, sidePanel, openMenu, closeMenu, confirmRemove } = host.ui);
  ({ listBinaries, readBinary, writeBinary, isOpen } = host.files);
  ({ tr, keepUi = () => {}, musicFolder = 'audio/music' } = host);
  host.addTexts(SCOPE, { en, de, tlh });
}
