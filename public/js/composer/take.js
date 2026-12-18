// take.js - the time of a recording: the rows a song has played since it started, numbered from 0,
// and when each began - so a key has a place between two rows, and the time it was held a length in
// rows. The player says when a row starts (row()); times are milliseconds, as performance.now().

export class Take {
  // start: the row the song starts at; at: when. keyed: the first key started the song, so the song
  // begins with that key - whatever the sound takes to start is taken off the rows that follow.
  // rowMs: a row at the tempo of the song, until the player shows what it lasts. saved: the song of
  // before is an undo step; added: the positions the recording put at the end of the song
  constructor(start, at, rowMs, keyed = false) {
    Object.assign(this, { rows: [{ ...start }], n: 0, at, start: at, rowMs, keyed, clock0: null, offset: Infinity, saved: false, added: 0 });
  }

  // a row starts; ms: the time of the player's own clock, which no busy page delays. latency: what
  // the sound needs until it is heard - who plays along hears it later. false: a message of before
  // the start
  row({ order, row, ms = null }, now, latency = 0) {
    const clock = ms ?? now;
    if (this.clock0 == null) {
      const first = this.rows[0];
      if (order !== first.order || row !== first.row) return false;
      this.clock0 = clock;
    } else { this.rows.push({ order, row }); this.n++; }
    this.offset = Math.min(this.offset, now - clock);          // the message that came quickest
    const at = this.keyed ? this.start + clock - this.clock0 : clock + this.offset + latency;
    if (this.n && clock - this.last >= 10) this.rowMs = clock - this.last;       // a tempo command changes it
    this.last = clock;
    this.at = at;
    return true;
  }

  // the place of a time: 2.5 is in the middle of row 2
  position(time) { return this.n + (time - this.at) / this.rowMs; }
}

// the row a key is written at - the nearest one -, and the rows it was held, at least one
export const startRow = down => Math.max(0, Math.round(down));
export const lengthOf = (down, up) => Math.max(1, Math.round(up - down));
