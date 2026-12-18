// index.js - the composer as a module: what a program built around it uses. The files can be imported
// one by one too (song.js in a tool without a browser). sidworklet.js is loaded by its URL beside the
// file that asks for it: a bundle needs it as a file of its own next to it.

export { createComposer } from './composer.js';
export { newSong, encode as encodeSong, decode as decodeSong } from './song.js';
export { songKind, importGoat, importSid, importMidi } from './songimport.js';
export { previewSong, previewPlaying, playSong, stopPreview, holdSongs, onPreviewChange } from './songpreview.js';
export { setWriterTag } from './filetag.js';
