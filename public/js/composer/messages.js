// messages.js - what the song files have to say (song.js, songimport.js): a message is a label of
// the composer with its values, translated where it is shown (say() in host.js). As a string - in a
// tool, a test, the worklet - it is English.

import en from './lang/en.js';

export class Message {
  constructor(label, values) { this.label = label; this.values = values; }
  toString() {
    const parts = this.values.map(String);
    return en[this.label.replace('composer:', '')]
      .replace(/\{(\d)\?([^:}]*):([^}]*)\}/g, (_, n, none, some) => (parts[n] ? some : none))
      .replace(/\{(\d)\}/g, (_, n) => parts[n] ?? '');
  }
}

export const message = (label, ...values) => new Message(label, values);
// an error with such a message: its text is the message, e.message the English one
export const failure = (label, ...values) => {
  const text = message(label, ...values);
  return Object.assign(new Error(String(text)), { text });
};
