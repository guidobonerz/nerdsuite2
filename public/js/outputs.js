// outputs.js - the program files the assemblers do not write themselves: a disk or a file around the code
// they made. The ACME compatible assembler (acme/acme.js) uses them for its !to formats, the build of a rat
// program (nsbuild.js) wraps rat's raw binary with them.
//
//   adfImage      an Amiga disk (ADF, 880K): the code in its boot block, Kickstart boots it
//   macBootDisk   a Macintosh 400K disk: the code in its two boot blocks, the ROM boots it
//   trs80Cmd      a TRS-80 /CMD file: the code in blocks, the entry at the end
//   amsdosBinary  an Amstrad CPC binary: the AMSDOS header (load and exec address) before the code
//   appleBinary   an Apple II DOS 3.3 binary: the load address and the length before the code

/**
 * An Amiga disk (ADF, 880K): the code in the boot block from its byte 12 ("DOS ", the checksum and the
 * root block before it) - Kickstart loads the boot block's 1024 bytes and calls the code with a6 = ExecBase.
 * Code past them lies in the following sectors. The root and bitmap blocks of an empty OFS disk follow.
 * -> { image, error, warning }
 */
export function adfImage(data, name = 'nerdsuite') {
  const BLOCK = 512, BLOCKS = 1760, ROOT = 880, img = new Uint8Array(BLOCKS * BLOCK), view = new DataView(img.buffer);
  if (data.length > img.length - 12 - 2 * BLOCK) return { image: null, error: 'The code does not fit the disk.' };
  const warning = data.length > 1012 ? `Kickstart loads 1012 bytes of the boot block's code, the program has ${data.length}: it loads the rest itself.` : null;
  img.set([0x44, 0x4f, 0x53, 0x00], 0);
  view.setUint32(8, ROOT);
  img.set(data, 12);
  // the boot block's checksum: the sum of its longs with the carries added back in, inverted
  let sum = 0;
  for (let i = 0; i < 1024; i += 4) { sum += view.getUint32(i); if (sum > 0xffffffff) sum -= 0xffffffff; }
  view.setUint32(4, ~sum >>> 0);
  const blockSum = (at, field) => {
    let s = 0;
    for (let i = 0; i < BLOCK; i += 4) s = (s + view.getUint32(at + i)) >>> 0;
    view.setUint32(at + field, (0x100000000 - s) >>> 0);
  };
  const root = ROOT * BLOCK;
  view.setUint32(root, 2);                          // T_HEADER
  view.setUint32(root + 12, 72);                    // the size of the hash table
  view.setUint32(root + 312, 0xffffffff);           // the bitmap is valid
  view.setUint32(root + 316, ROOT + 1);             // the bitmap block
  const label = String(name).replace(/^.*\//, '').replace(/\.adf$/i, '').slice(0, 30) || 'nerdsuite';
  img[root + 432] = label.length;
  for (let i = 0; i < label.length; i++) img[root + 433 + i] = label.charCodeAt(i) & 0xff;
  view.setUint32(root + 508, 1);                    // ST_ROOT
  blockSum(root, 20);
  // the bitmap: a set bit is a free block (from block 2); the boot code, the root and the bitmap are used
  const bm = (ROOT + 1) * BLOCK, used = new Set([ROOT, ROOT + 1]);
  for (let b = 2; b * BLOCK < 12 + data.length; b++) used.add(b);
  for (let b = 2; b < BLOCKS; b++) if (!used.has(b)) img[bm + 4 + ((b - 2) >> 5) * 4 + 3 - (((b - 2) & 31) >> 3)] |= 1 << ((b - 2) & 7);
  blockSum(bm, 0);
  return { image: img, error: null, warning };
}

// the boot blocks of a Macintosh disk: the ROM reads the first two blocks (1024 bytes), checks the id "LK"
// and jumps to the entry (a branch at byte 2) when the version says the code is to be run ($44xx, as the
// System's boot blocks say); the names of the System, the Finder ... follow, the code from byte 138
export const MAC_BOOT_CODE = 138;
export const MAC_DISK_400K = 409600;

/**
 * A Macintosh 400K disk: the code in its boot blocks from byte 138 - the ROM loads the two blocks to a
 * buffer of its choice and calls the code there (the program copies itself where it wants to run, like the
 * Amiga's). Code past the 1024 bytes lies in the following sectors; the disk has no file system.
 * -> { image, error, warning }
 */
export function macBootDisk(data) {
  const img = new Uint8Array(MAC_DISK_400K), view = new DataView(img.buffer);
  if (data.length > img.length - MAC_BOOT_CODE) return { image: null, error: 'The code does not fit the disk.' };
  const loaded = 1024 - MAC_BOOT_CODE;
  const warning = data.length > loaded ? `The ROM loads ${loaded} bytes of the boot blocks' code, the program has ${data.length}: it loads the rest itself.` : null;
  img.set([0x4c, 0x4b], 0);                         // "LK"
  img.set([0x60, 0x00], 2);                         // BRA.W to the code
  view.setUint16(4, MAC_BOOT_CODE - 4);               // from the word after the opcode
  view.setUint16(6, 0x4418);                        // the version: the code is run
  const names = ['System', 'Finder', 'MacsBug', 'Disassembler', 'StartUpScreen', 'Finder', 'Clipboard'];
  names.forEach((n, k) => { const at = 10 + k * 16; img[at] = n.length; for (let i = 0; i < n.length; i++) img[at + 1 + i] = n.charCodeAt(i); });
  view.setUint16(122, 10);                          // file control blocks
  view.setUint16(124, 20);                          // event queue elements
  view.setUint32(126, 0x4300);                      // the system heap of a 128K machine
  view.setUint32(130, 0x8000);                      // ... 256K
  view.setUint32(134, 0x4000);                      // ... more
  img.set(data, MAC_BOOT_CODE);
  return { image: img, error: null, warning };
}

/** A TRS-80 /CMD file: the code in blocks of 256 bytes at most (type 1), the entry (type 2) at the end. */
export function trs80Cmd(data, start, exec = start) {
  const out = [];
  for (let i = 0; i < data.length; i += 252) {
    const n = Math.min(252, data.length - i), a = start + i;
    out.push(0x01, n + 2 & 0xff, a & 255, (a >> 8) & 255);
    for (let k = 0; k < n; k++) out.push(data[i + k]);
  }
  out.push(0x02, 0x02, exec & 255, (exec >> 8) & 255);
  return Uint8Array.from(out);
}

/** An Apple II DOS 3.3 binary file (BLOAD / BRUN): the load address and the length, then the code. */
export function appleBinary(data, start) {
  const out = new Uint8Array(4 + data.length);
  out.set([start & 255, (start >> 8) & 255, data.length & 255, (data.length >> 8) & 255], 0);
  out.set(data, 4);
  return out;
}

/** An Amstrad CPC binary file: the 128 byte AMSDOS header (the name, the load and the exec address) + data. */
export function amsdosBinary(data, start, exec = start, fileName = 'NONAME') {
  const h = new Uint8Array(128);
  const base = String(fileName).split('/').pop().toUpperCase();
  const dot = base.lastIndexOf('.');
  const name = (dot > 0 ? base.slice(0, dot) : base).slice(0, 8).padEnd(8, ' ');
  const ext = (dot > 0 ? base.slice(dot + 1) : 'BIN').slice(0, 3).padEnd(3, ' ');
  for (let i = 0; i < 8; i++) h[1 + i] = name.charCodeAt(i) & 0x7f;
  for (let i = 0; i < 3; i++) h[9 + i] = ext.charCodeAt(i) & 0x7f;
  const len = data.length;
  h[0x12] = 2;
  h[0x13] = len & 255; h[0x14] = (len >> 8) & 255;
  h[0x15] = start & 255; h[0x16] = (start >> 8) & 255;
  h[0x18] = len & 255; h[0x19] = (len >> 8) & 255;
  h[0x1a] = exec & 255; h[0x1b] = (exec >> 8) & 255;
  h[0x40] = len & 255; h[0x41] = (len >> 8) & 255; h[0x42] = (len >> 16) & 255;
  let sum = 0;
  for (let i = 0; i <= 66; i++) sum += h[i];
  h[0x43] = sum & 255; h[0x44] = (sum >> 8) & 255;
  const out = new Uint8Array(128 + len);
  out.set(h, 0);
  out.set(data, 128);
  return out;
}
