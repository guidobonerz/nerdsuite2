// platforms.js - the machines nerdsuite makes programs for: their CPU, their BASIC, the file the
// assembler writes, where a program starts, and the emulator that runs it.
//
//   family     the group in the project wizard
//   cpu        the CPU of the assembler (!cpu); cpus: the ones offered for the machine
//   basic      the BASIC dialects of the machine (basic/dialects.js), the first is the default
//   format     the output of the assembler: cbm (a .prg with its load address), xex (an Atari binary
//              load file), amsdos (a CPC binary with its header), plain (a cartridge image: the .a26 of
//              the VCS, the .nes of the NES with its iNES header, the LoROM .sfc of the SNES, the .col of the
//              ColecoVision, the .vec of the Vectrex; the code of the BBC Micro, *RUN from a disc), zx81 (a .p
//              file: the code in a REM line, zx81.js), trs80 (a TRS-80 /CMD file), adf (an Amiga disk: the
//              code in its boot block), apple (an Apple II DOS 3.3 binary: load address and length before
//              the code, CALLed), macdsk (a Macintosh 400K disk: the code in its boot blocks), tap (a ZX
//              Spectrum tape: the code behind a BASIC loader, spectrum.js); plain is also the .rom of an MSX
//              cartridge, the cartridge of the TI-99/4A, the memory image of the IMSAI 8080 and the Videocart of
//              the Saba Videoplay / the Fairchild Channel F (from $0800)
//   start      where a new assembler program starts; basicStart: the BASIC area (a SYS line)
//   emulator   { kind: 'vice', machine } - run and debug in VICE (the binary monitor) or in mimic (the Settings
//              choose, vice.js: chooseDebugger);
//              { kind: 'emu', platform }  - run in Altirra, WinAPE, Stella, Xemu … (backend/emu)
//   mimic      { machine, model, args } - the machine of mimic (backend/mimic) that runs and debugs it: the
//              Commodore machines, the Atari 400/800/XL/XE, the Atari 2600, the CPC, the ZX81, the ZX Spectrum,
//              the Amiga, the NES, the SNES, the ColecoVision, the Vectrex, the Apple II, the Macintosh, the MSX,
//              the TI-99/4A, the TRS-80, the BBC Micro, the MEGA65, the IMSAI 8080 and the Saba Videoplay / the
//              Fairchild Channel F; args: more arguments of its command line
//   like       the platform it is a model of: the same memory map, font and graphics (platformKin)
//   commodore  the graphics editors (VIC-II and SID) make data for it as it is
//   assembler  the assembler a new project gets (nsbuild.js: ASSEMBLERS) when it is not the default: the
//              MEGA65 needs ACME's 45GS02 (or rat's), the Vectrex rat's 6809, the TI-99/4A rat's TMS9900, the
//              IMSAI rat's 8080
//   basicLine  the longest BASIC line the screen editor of the machine takes as typed in (with its line number):
//              the logical line of the screen (C64 2 x 40, VIC-20 4 x 22, C128 4 x 40 ...); a build warns
//              of longer ones (the Settings may set another, platformprefs.js)

export const FAMILIES = [
  { id: 'commodore', name: 'Commodore', desc: '6502/6510 · VIC-II, VIC, TED · BASIC 2 to 7 · run and debug in mimic or VICE' },
  { id: 'amiga', name: 'Commodore Amiga', desc: '68000 and 68020 · OCS, ECS and AGA: Copper, blitter, Paula · boot block disks (ADF) · run and debug in mimic, run in WinUAE or FS-UAE' },
  { id: 'atari', name: 'Atari', desc: '6502 · ANTIC/GTIA, TIA · Atari BASIC · run and debug the 400/800, XL, XE and the 2600 in mimic, run in Altirra or Stella' },
  { id: 'amstrad', name: 'Amstrad / Schneider', desc: 'Z80 · Gate Array · Locomotive BASIC · run and debug in mimic, run in WinAPE' },
  { id: 'msx', name: 'MSX', desc: 'Z80 · TMS9918A and V9938, AY-3-8910 · MSX BASIC · cartridges (.rom) · run and debug in mimic' },
  { id: 'nintendo', name: 'Nintendo', desc: '6502 (2A03) and 65816 · PPU, APU · run and debug in mimic, run in Mesen, FCEUX, bsnes or Snes9x' },
  { id: 'apple', name: 'Apple', desc: '6502, 65C02 and 68000 · Apple II text and hi-res, the Macintosh bitmap · Applesoft BASIC · run and debug in mimic' },
  { id: 'coleco', name: 'Coleco', desc: 'Z80 · TMS9918A, SN76489 · cartridges · run and debug in mimic' },
  { id: 'gce', name: 'GCE', desc: '6809 · the vector display of the Vectrex, its BIOS · cartridges, assembled with rat · run and debug in mimic' },
  { id: 'sinclair', name: 'Sinclair', desc: 'Z80 · ZX81 and ZX Spectrum BASIC · .p and .tap files · run and debug in mimic, run the ZX81 in EightyOne or ZEsarUX' },
  { id: 'tandy', name: 'Tandy / Radio Shack', desc: 'Z80 · Level II BASIC · /CMD files · run and debug in mimic, run in trs80gp or MAME' },
  { id: 'acorn', name: 'Acorn', desc: '6502 and 65C02 · BBC BASIC · the Model B, B+ and the Master · run and debug in mimic, run in BeebEm, b2 or MAME' },
  { id: 'ti', name: 'Texas Instruments', desc: 'TMS9900 · TMS9918A, TMS9919 · TI BASIC · cartridges, assembled with rat · run and debug in mimic' },
  { id: 'imsai', name: 'IMSAI', desc: '8080 · the front panel, a serial terminal · memory images, assembled with rat · run and debug in mimic' },
  { id: 'saba', name: 'Saba / Fairchild', desc: 'F8 · a video RAM of 128 × 64 cells behind I/O ports, three tones · cartridges (Videocarts) · run and debug in mimic' },
];

export const PLATFORMS = [
  { id: 'c64', family: 'commodore', name: 'Commodore 64', short: 'C64', cpu: '6510', cpus: ['6510', '6502'], basic: ['v2', 'simons', 'tsb'], format: 'cbm', ext: 'prg',
    start: 0x0810, basicStart: 0x0801, screen: 0x0400, border: 0xd020, emulator: { kind: 'vice', machine: 'c64' }, mimic: { machine: 'c64' }, commodore: true, basicLine: 80 },
  { id: 'c128', family: 'commodore', name: 'Commodore 128', short: 'C128', cpu: '6502', cpus: ['6502', '6510'], basic: ['v7'], format: 'cbm', ext: 'prg',
    start: 0x1c10, basicStart: 0x1c01, screen: 0x0400, border: 0xd020, emulator: { kind: 'vice', machine: 'c128' }, mimic: { machine: 'c128' }, commodore: true, basicLine: 160 },
  { id: 'vic20', family: 'commodore', name: 'VIC-20', short: 'VIC-20', cpu: '6502', cpus: ['6502'], basic: ['v2'], format: 'cbm', ext: 'prg',
    start: 0x1010, basicStart: 0x1001, screen: 0x1e00, border: 0x900f, emulator: { kind: 'vice', machine: 'vic20' }, mimic: { machine: 'vic20' }, commodore: true, basicLine: 88 },
  { id: 'plus4', family: 'commodore', name: 'Plus/4', short: 'Plus/4', cpu: '6502', cpus: ['6502'], basic: ['v35'], format: 'cbm', ext: 'prg',
    start: 0x1010, basicStart: 0x1001, screen: 0x0c00, border: 0xff19, emulator: { kind: 'vice', machine: 'plus4' }, mimic: { machine: 'plus4' }, commodore: true, basicLine: 88 },
  { id: 'c16', family: 'commodore', name: 'Commodore 16', short: 'C16', cpu: '6502', cpus: ['6502'], basic: ['v35'], format: 'cbm', ext: 'prg',
    start: 0x1010, basicStart: 0x1001, screen: 0x0c00, border: 0xff19, emulator: { kind: 'vice', machine: 'plus4', args: ['-model', 'c16'] }, mimic: { machine: 'c16' }, commodore: true, basicLine: 88 },
  { id: 'pet', family: 'commodore', name: 'PET / CBM 4032', short: 'PET', cpu: '6502', cpus: ['6502'], basic: ['v4', 'v2'], format: 'cbm', ext: 'prg',
    start: 0x0410, basicStart: 0x0401, screen: 0x8000, border: null, emulator: { kind: 'vice', machine: 'pet' }, mimic: { machine: 'pet' }, commodore: true, basicLine: 80 },
  { id: 'pet8032', like: 'pet', family: 'commodore', name: 'CBM 8032 (80 columns)', short: 'CBM 8032', cpu: '6502', cpus: ['6502'], basic: ['v4', 'v2'], format: 'cbm', ext: 'prg',
    start: 0x0410, basicStart: 0x0401, screen: 0x8000, border: null, emulator: { kind: 'vice', machine: 'pet', args: ['-model', '8032'] }, mimic: { machine: 'pet', model: '8032' }, commodore: true, basicLine: 80 },
  { id: 'pet3032', like: 'pet', family: 'commodore', name: 'PET / CBM 3032 (BASIC 2)', short: 'PET 3032', cpu: '6502', cpus: ['6502'], basic: ['v2'], format: 'cbm', ext: 'prg',
    start: 0x0410, basicStart: 0x0401, screen: 0x8000, border: null, emulator: { kind: 'vice', machine: 'pet', args: ['-model', '3032'] }, mimic: { machine: 'pet', model: '3032' }, commodore: true, basicLine: 80 },
  { id: 'pet2001', like: 'pet', family: 'commodore', name: 'PET 2001 (BASIC 1, 8K)', short: 'PET 2001', cpu: '6502', cpus: ['6502'], basic: ['v2'], format: 'cbm', ext: 'prg',
    start: 0x0410, basicStart: 0x0401, screen: 0x8000, border: null, emulator: { kind: 'vice', machine: 'pet', args: ['-model', '2001'] }, mimic: { machine: 'pet', model: '2001' }, commodore: true, basicLine: 80 },
  { id: 'mega65', family: 'commodore', name: 'MEGA65', short: 'MEGA65', cpu: 'm65', cpus: ['m65', '4502', '65ce02', '6502'], basic: ['v65'], format: 'cbm', ext: 'prg',
    start: 0x2010, basicStart: 0x2001, screen: 0x0800, border: 0xd020, emulator: { kind: 'emu', platform: 'mega65' }, mimic: { machine: 'mega65' }, commodore: true, basicLine: 160, assembler: 'acme' },
  { id: 'amiga500', family: 'amiga', name: 'Amiga 500', short: 'A500', cpu: '68000', cpus: ['68000'], basic: [], format: 'adf', ext: 'adf',
    start: 0x40000, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'amiga' }, mimic: { machine: 'amiga', model: '500' } },
  { id: 'amiga500plus', like: 'amiga500', family: 'amiga', name: 'Amiga 500 Plus (ECS, Kickstart 2.0)', short: 'A500+', cpu: '68000', cpus: ['68000'], basic: [], format: 'adf', ext: 'adf',
    start: 0x40000, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'amiga' }, mimic: { machine: 'amiga', model: '500plus' } },
  { id: 'amiga1000', like: 'amiga500', family: 'amiga', name: 'Amiga 1000', short: 'A1000', cpu: '68000', cpus: ['68000'], basic: [], format: 'adf', ext: 'adf',
    start: 0x20000, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'amiga' }, mimic: { machine: 'amiga', model: '1000' } },
  { id: 'amiga2000', like: 'amiga500', family: 'amiga', name: 'Amiga 2000', short: 'A2000', cpu: '68000', cpus: ['68000'], basic: [], format: 'adf', ext: 'adf',
    start: 0x40000, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'amiga' }, mimic: { machine: 'amiga', model: '2000' } },
  { id: 'amiga1200', like: 'amiga500', family: 'amiga', name: 'Amiga 1200 (AGA, 68EC020)', short: 'A1200', cpu: '68000', cpus: ['68000', '68020'], basic: [], format: 'adf', ext: 'adf',
    start: 0x40000, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'amiga' }, mimic: { machine: 'amiga', model: '1200' } },
  { id: 'atari8', family: 'atari', name: 'Atari 800 XL', short: 'Atari XL', cpu: '6502', cpus: ['6502'], basic: ['atari', 'turbo'], format: 'xex', ext: 'xex',
    start: 0x2000, basicStart: null, screen: null, border: 0xd01a, emulator: { kind: 'emu', platform: 'atari' }, mimic: { machine: 'atari8', model: '800xl' }, basicLine: 120 },
  { id: 'atari65xe', like: 'atari8', family: 'atari', name: 'Atari 65 XE', short: 'Atari 65XE', cpu: '6502', cpus: ['6502'], basic: ['atari', 'turbo'], format: 'xex', ext: 'xex',
    start: 0x2000, basicStart: null, screen: null, border: 0xd01a, emulator: { kind: 'emu', platform: 'atari' }, mimic: { machine: 'atari8', model: '65xe' }, basicLine: 120 },
  { id: 'atari130xe', like: 'atari8', family: 'atari', name: 'Atari 130 XE (128K)', short: 'Atari 130XE', cpu: '6502', cpus: ['6502'], basic: ['atari', 'turbo'], format: 'xex', ext: 'xex',
    start: 0x2000, basicStart: null, screen: null, border: 0xd01a, emulator: { kind: 'emu', platform: 'atari' }, mimic: { machine: 'atari8', model: '130xe' }, basicLine: 120 },
  { id: 'atari800', like: 'atari8', family: 'atari', name: 'Atari 400 / 800 (48K, OS-B)', short: 'Atari 800', cpu: '6502', cpus: ['6502'], basic: ['atari', 'turbo'], format: 'xex', ext: 'xex',
    start: 0x2000, basicStart: null, screen: null, border: 0xd01a, emulator: { kind: 'emu', platform: 'atari' }, mimic: { machine: 'atari8', model: '800' }, basicLine: 120 },
  { id: 'atari400', like: 'atari8', family: 'atari', name: 'Atari 400 (16K, OS-B)', short: 'Atari 400', cpu: '6502', cpus: ['6502'], basic: ['atari'], format: 'xex', ext: 'xex',
    start: 0x2000, basicStart: null, screen: null, border: 0xd01a, emulator: { kind: 'emu', platform: 'atari' }, mimic: { machine: 'atari8', model: '400' }, basicLine: 120 },
  { id: 'vcs', family: 'atari', name: 'Atari 2600 (VCS)', short: 'VCS', cpu: '6502', cpus: ['6502'], basic: [], format: 'plain', ext: 'a26',
    start: 0xf000, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'vcs' }, mimic: { machine: 'atari2600' } },
  { id: 'cpc464', family: 'amstrad', name: 'Amstrad / Schneider CPC 464', short: 'CPC 464', cpu: 'z80', cpus: ['z80'], basic: ['loco'], format: 'amsdos', ext: 'bin',
    start: 0x4000, basicStart: null, screen: 0xc000, border: null, emulator: { kind: 'emu', platform: 'cpc', model: '464' }, mimic: { machine: 'cpc', model: '464' }, basicLine: 255 },
  { id: 'cpc664', like: 'cpc6128', family: 'amstrad', name: 'Amstrad / Schneider CPC 664', short: 'CPC 664', cpu: 'z80', cpus: ['z80'], basic: ['loco'], format: 'amsdos', ext: 'bin',
    start: 0x4000, basicStart: null, screen: 0xc000, border: null, emulator: { kind: 'emu', platform: 'cpc', model: '664' }, mimic: { machine: 'cpc', model: '664' }, basicLine: 255 },
  { id: 'cpc6128', family: 'amstrad', name: 'Amstrad / Schneider CPC 6128', short: 'CPC 6128', cpu: 'z80', cpus: ['z80'], basic: ['loco'], format: 'amsdos', ext: 'bin',
    start: 0x4000, basicStart: null, screen: 0xc000, border: null, emulator: { kind: 'emu', platform: 'cpc', model: '6128' }, mimic: { machine: 'cpc', model: '6128' }, basicLine: 255 },
  { id: 'nes', family: 'nintendo', name: 'Nintendo Entertainment System (NES)', short: 'NES', cpu: '6502', cpus: ['6502'], basic: [], format: 'plain', ext: 'nes',
    start: 0xc000, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'nes' }, mimic: { machine: 'nes' } },
  { id: 'snes', family: 'nintendo', name: 'Super Nintendo (SNES)', short: 'SNES', cpu: '65816', cpus: ['65816'], basic: [], format: 'plain', ext: 'sfc',
    start: 0x8000, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'snes' }, mimic: { machine: 'snes' } },
  { id: 'apple2e', family: 'apple', name: 'Apple IIe (enhanced, 65C02)', short: 'Apple IIe', cpu: '65c02', cpus: ['65c02', '6502'], basic: ['applesoft'], format: 'apple', ext: 'bin',
    start: 0x6000, basicStart: null, screen: 0x0400, border: null, emulator: { kind: 'emu', platform: 'apple2' }, mimic: { machine: 'apple2', model: 'iie', args: ['--option', 'slot6=none'] }, basicLine: 239 },
  { id: 'apple2plus', like: 'apple2e', family: 'apple', name: 'Apple II+', short: 'Apple II+', cpu: '6502', cpus: ['6502'], basic: ['applesoft'], format: 'apple', ext: 'bin',
    start: 0x6000, basicStart: null, screen: 0x0400, border: null, emulator: { kind: 'emu', platform: 'apple2' }, mimic: { machine: 'apple2', model: 'iiplus', args: ['--option', 'slot6=none'] }, basicLine: 239 },
  { id: 'macplus', family: 'apple', name: 'Macintosh Plus', short: 'Mac Plus', cpu: '68000', cpus: ['68000'], basic: [], format: 'macdsk', ext: 'dsk',
    start: 0x10000, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'mac' }, mimic: { machine: 'mac', model: 'plus' } },
  { id: 'macse', like: 'macplus', family: 'apple', name: 'Macintosh SE', short: 'Mac SE', cpu: '68000', cpus: ['68000'], basic: [], format: 'macdsk', ext: 'dsk',
    start: 0x10000, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'mac' }, mimic: { machine: 'mac', model: 'se' } },
  { id: 'coleco', family: 'coleco', name: 'ColecoVision', short: 'ColecoVision', cpu: 'z80', cpus: ['z80'], basic: [], format: 'plain', ext: 'col',
    start: 0x8000, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'coleco' }, mimic: { machine: 'coleco' } },
  { id: 'vectrex', family: 'gce', name: 'Vectrex', short: 'Vectrex', cpu: '6809', cpus: ['6809'], basic: [], format: 'plain', ext: 'vec',
    start: 0x0000, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'vectrex' }, mimic: { machine: 'vectrex' }, assembler: 'rat' },
  { id: 'zx81', family: 'sinclair', name: 'Sinclair ZX81 (16K)', short: 'ZX81', cpu: 'z80', cpus: ['z80'], basic: ['zx81'], format: 'zx81', ext: 'p',
    start: 0x4082, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'zx81' }, mimic: { machine: 'zx81', model: 'zx81' }, basicLine: 0 },
  { id: 'ts1000', like: 'zx81', family: 'sinclair', name: 'Timex Sinclair 1000 (16K, 60 Hz)', short: 'TS1000', cpu: 'z80', cpus: ['z80'], basic: ['zx81'], format: 'zx81', ext: 'p',
    start: 0x4082, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'zx81' }, mimic: { machine: 'zx81', model: 'ts1000' }, basicLine: 0 },
  { id: 'spectrum48', family: 'sinclair', name: 'Sinclair ZX Spectrum 48K', short: 'Spectrum', cpu: 'z80', cpus: ['z80'], basic: ['sinclair'], format: 'tap', ext: 'tap',
    start: 0x8000, basicStart: null, screen: 0x4000, border: null, emulator: { kind: 'emu', platform: 'spectrum' }, mimic: { machine: 'spectrum', model: '48k' }, basicLine: 0 },
  { id: 'spectrum128', like: 'spectrum48', family: 'sinclair', name: 'Sinclair ZX Spectrum 128K', short: 'Spectrum 128', cpu: 'z80', cpus: ['z80'], basic: ['sinclair'], format: 'tap', ext: 'tap',
    start: 0x8000, basicStart: null, screen: 0x4000, border: null, emulator: { kind: 'emu', platform: 'spectrum' }, mimic: { machine: 'spectrum', model: '128k' }, basicLine: 0 },
  { id: 'spectrumplus2', like: 'spectrum48', family: 'sinclair', name: 'Sinclair ZX Spectrum +2', short: 'Spectrum +2', cpu: 'z80', cpus: ['z80'], basic: ['sinclair'], format: 'tap', ext: 'tap',
    start: 0x8000, basicStart: null, screen: 0x4000, border: null, emulator: { kind: 'emu', platform: 'spectrum' }, mimic: { machine: 'spectrum', model: 'plus2' }, basicLine: 0 },
  { id: 'msx1', family: 'msx', name: 'MSX', short: 'MSX', cpu: 'z80', cpus: ['z80'], basic: ['msx'], format: 'plain', ext: 'rom',
    start: 0x4000, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'msx' }, mimic: { machine: 'msx', model: 'msx1' }, basicLine: 255 },
  { id: 'msx2', like: 'msx1', family: 'msx', name: 'MSX2', short: 'MSX2', cpu: 'z80', cpus: ['z80'], basic: ['msx'], format: 'plain', ext: 'rom',
    start: 0x4000, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'msx' }, mimic: { machine: 'msx', model: 'msx2' }, basicLine: 255 },
  { id: 'ti99', family: 'ti', name: 'TI-99/4A', short: 'TI-99/4A', cpu: 'tms9900', cpus: ['tms9900'], basic: ['ti'], format: 'plain', ext: 'bin',
    start: 0x6000, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'ti99' }, mimic: { machine: 'ti99' }, basicLine: 112, assembler: 'rat' },
  { id: 'imsai', family: 'imsai', name: 'IMSAI 8080', short: 'IMSAI', cpu: '8080', cpus: ['8080'], basic: [], format: 'plain', ext: 'bin',
    start: 0x0000, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'imsai' }, mimic: { machine: 'imsai', args: ['--option', 'autostart=on'] }, assembler: 'rat' },
  { id: 'videoplay', family: 'saba', name: 'Saba Videoplay', short: 'Videoplay', cpu: 'f8', cpus: ['f8'], basic: [], format: 'plain', ext: 'bin',
    start: 0x0800, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'channelf' }, mimic: { machine: 'channelf', model: 'videoplay' } },
  { id: 'videoplay2', like: 'videoplay', family: 'saba', name: 'Saba Videoplay 2', short: 'Videoplay 2', cpu: 'f8', cpus: ['f8'], basic: [], format: 'plain', ext: 'bin',
    start: 0x0800, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'channelf' }, mimic: { machine: 'channelf', model: 'videoplay2' } },
  { id: 'channelf', like: 'videoplay', family: 'saba', name: 'Fairchild Channel F (NTSC)', short: 'Channel F', cpu: 'f8', cpus: ['f8'], basic: [], format: 'plain', ext: 'bin',
    start: 0x0800, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'channelf' }, mimic: { machine: 'channelf', model: 'channelf' } },
  { id: 'channelf2', like: 'videoplay', family: 'saba', name: 'Fairchild Channel F System II (NTSC)', short: 'Channel F II', cpu: 'f8', cpus: ['f8'], basic: [], format: 'plain', ext: 'bin',
    start: 0x0800, basicStart: null, screen: null, border: null, emulator: { kind: 'emu', platform: 'channelf' }, mimic: { machine: 'channelf', model: 'channelf2' } },
  { id: 'trs80', family: 'tandy', name: 'TRS-80 Model I (Level II, 48K)', short: 'TRS-80', cpu: 'z80', cpus: ['z80'], basic: ['trs80'], format: 'trs80', ext: 'cmd',
    start: 0x7000, basicStart: null, screen: 0x3c00, border: null, emulator: { kind: 'emu', platform: 'trs80', model: '1' }, mimic: { machine: 'trs80', model: '1' }, basicLine: 240 },
  { id: 'trs80m3', family: 'tandy', name: 'TRS-80 Model III (48K)', short: 'TRS-80 M3', cpu: 'z80', cpus: ['z80'], basic: ['trs80'], format: 'trs80', ext: 'cmd',
    start: 0x7000, basicStart: null, screen: 0x3c00, border: null, emulator: { kind: 'emu', platform: 'trs80', model: '3' }, mimic: { machine: 'trs80', model: '3' }, basicLine: 240 },
  { id: 'bbcb', family: 'acorn', name: 'BBC Micro Model B', short: 'BBC B', cpu: '6502', cpus: ['6502'], basic: ['bbc'], format: 'plain', ext: 'bin',
    start: 0x2000, basicStart: null, screen: 0x7c00, border: null, emulator: { kind: 'emu', platform: 'bbc', model: 'bbcb' }, mimic: { machine: 'bbc', model: 'b' }, basicLine: 238 },
  { id: 'bbcbplus', like: 'bbcb', family: 'acorn', name: 'BBC Micro Model B+ (64K)', short: 'BBC B+', cpu: '6502', cpus: ['6502'], basic: ['bbc'], format: 'plain', ext: 'bin',
    start: 0x2000, basicStart: null, screen: 0x7c00, border: null, emulator: { kind: 'emu', platform: 'bbc', model: 'bbcb' }, mimic: { machine: 'bbc', model: 'bplus' }, basicLine: 238 },
  { id: 'bbcbplus128', like: 'bbcb', family: 'acorn', name: 'BBC Micro Model B+ 128', short: 'BBC B+128', cpu: '6502', cpus: ['6502'], basic: ['bbc'], format: 'plain', ext: 'bin',
    start: 0x2000, basicStart: null, screen: 0x7c00, border: null, emulator: { kind: 'emu', platform: 'bbc', model: 'bbcb' }, mimic: { machine: 'bbc', model: 'bplus128' }, basicLine: 238 },
  { id: 'bbcmaster', like: 'bbcb', family: 'acorn', name: 'BBC Master 128 (65C12)', short: 'BBC Master', cpu: '65c02', cpus: ['65c02', '6502'], basic: ['bbc'], format: 'plain', ext: 'bin',
    start: 0x2000, basicStart: null, screen: 0x7c00, border: null, emulator: { kind: 'emu', platform: 'bbc', model: 'bbcb' }, mimic: { machine: 'bbc', model: 'master' }, basicLine: 238 },
];

// a platform by its id, else by the machine of mimic or the platform of the launcher it goes by ("amiga",
// "atari2600", "cpc" ...), else the C64
// the platform a model is like (the 130 XE: the 800 XL) - the key of the memory maps, fonts and graphics
export const platformKin = id => PLATFORMS.find(p => p.id === id)?.like ?? id;
export const platformOf = id => PLATFORMS.find(p => p.id === id) ?? PLATFORMS.find(p => p.mimic?.machine === id || p.emulator.platform === id) ?? PLATFORMS[0];
// the debugger: VICE or mimic (vice.js) - the Commodore machines in either, the others in mimic
export const canDebug = p => p.emulator.kind === 'vice' || !!p.mimic;
// the name of a CPU as the machine's papers write it (m65 is ACME's name of the MEGA65's 45GS02)
export const cpuName = cpu => ({ m65: '45GS02', tms9900: 'TMS9900', z80: 'Z80', f8: 'F8' }[cpu] ?? cpu.toUpperCase());
// the emulators besides mimic a platform runs in (the launcher, backend/emu), for the wizard
export const otherEmulators = p => ({ atari: 'Altirra', vcs: 'Stella', cpc: 'WinAPE', amiga: 'WinUAE or FS-UAE', nes: 'Mesen or FCEUX', snes: 'Mesen, bsnes or Snes9x',
  zx81: 'EightyOne or ZEsarUX', trs80: 'trs80gp or MAME', bbc: 'BeebEm, b2 or MAME', mega65: 'Xemu' }[p.emulator.platform] ?? null);

const hex = n => '$' + n.toString(16).padStart(4, '0');
const hex2 = n => '$' + n.toString(16).padStart(2, '0');

// --- the starter programs: HELLO WORLD on every machine ----------------------------------------------

// an 8 x 8 font of the letters of HELLO WORLD for the machines without a text mode (the NES, the SNES, the
// Amiga, the Macintosh, the ColecoVision): the tiles 0 (blank), H, E, L, O, W, R, D
export const HELLO_FONT = [
  [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00],
  [0x66, 0x66, 0x66, 0x7e, 0x66, 0x66, 0x66, 0x00],
  [0x7e, 0x60, 0x60, 0x7c, 0x60, 0x60, 0x7e, 0x00],
  [0x60, 0x60, 0x60, 0x60, 0x60, 0x60, 0x7e, 0x00],
  [0x3c, 0x66, 0x66, 0x66, 0x66, 0x66, 0x3c, 0x00],
  [0x63, 0x63, 0x63, 0x6b, 0x7f, 0x77, 0x63, 0x00],
  [0x7c, 0x66, 0x66, 0x7c, 0x6c, 0x66, 0x66, 0x00],
  [0x78, 0x6c, 0x66, 0x66, 0x66, 0x6c, 0x78, 0x00],
];
// HELLO WORLD as tiles of the font
export const HELLO_TILES = [1, 2, 3, 3, 4, 0, 5, 4, 6, 3, 7];
const bytes = list => list.map(hex2).join(', ');
const fontLines = (indent = '        ') => HELLO_FONT.map((g, k) => `${indent}!byte ${bytes(g)}${k === 0 ? '      ; blank' : `      ; ${'.HELOWRD'[k]}`}`).join('\n');

// the playfield of the 2600: HELLO and WORLD in a 3 x 5 font, a letter 4 pixels wide, five letters in the
// 20 pixels of a half line (PF0: 4 bits, high nibble, bit 4 first; PF1: 8 bits, bit 7 first; PF2: 8 bits,
// bit 0 first); a row of the font is a band of 8 scan lines, 24 bands a picture
const VCS_FONT = { H: [5, 5, 7, 5, 5], E: [7, 4, 6, 4, 7], L: [4, 4, 4, 4, 7], O: [7, 5, 5, 5, 7], W: [5, 5, 5, 7, 5], R: [6, 5, 6, 5, 5], D: [6, 5, 5, 5, 6] };
function vcsBands() {
  const out = { l0: [], l1: [], l2: [], r0: [], r1: [], r2: [] };
  const word = (text, row) => {
    const px = [];
    for (const c of text) { const bits = VCS_FONT[c][row]; px.push(bits >> 2 & 1, bits >> 1 & 1, bits & 1, 0); }
    let pf0 = 0, pf1 = 0, pf2 = 0;
    for (let i = 0; i < 4; i++) pf0 |= px[i] << (4 + i);
    for (let i = 0; i < 8; i++) pf1 |= px[4 + i] << (7 - i);
    for (let i = 0; i < 8; i++) pf2 |= px[12 + i] << i;
    return [pf0, pf1, pf2];
  };
  for (let band = 0; band < 24; band++) {
    const left = band >= 4 && band < 9 ? word('HELLO', band - 4) : [0, 0, 0];
    const right = band >= 11 && band < 16 ? word('WORLD', band - 11) : [0, 0, 0];
    out.l0.push(left[0]); out.l1.push(left[1]); out.l2.push(left[2]);
    out.r0.push(right[0]); out.r1.push(right[1]); out.r2.push(right[2]);
  }
  return out;
}

// the first assembler program of a new project: HELLO WORLD on the screen of the machine
export function starterAsm(p, name = 'main') {
  const head = `; ${name}.asm - HELLO WORLD on the ${p.name}, in the ACME syntax (assembled by rat or by the ACME compatible assembler of nerdsuite)
; Build: Ctrl+B · Run: F5${canDebug(p) ? ' · Debug: F6 (click a line number for a breakpoint)' : ''}
!cpu ${p.cpu}
!to "${name}.${p.ext}", ${p.format}
`;
  if (p.family === 'commodore') {
    const sys = p.start, next = p.basicStart + 0x0a;
    return `${head}
CHROUT = $ffd2                          ; the KERNAL: print the character in A

*= ${hex(p.basicStart)}
        ; 10 SYS ${sys}
        !word ${hex(next)}                      ; the next BASIC line
        !word 10                                ; line number 10
        !byte $9e                               ; SYS
        !text "${sys}"
        !byte 0
        !word 0                                 ; the end of the program

*= ${hex(p.start)}
start:
        ldx #0
loop:   lda text,x
        beq done
        jsr CHROUT
        inx
        bne loop
done:   rts                             ; back to BASIC

text:   !text "HELLO WORLD", 13, 0      ; PETSCII in the upper case / graphics mode
`;
  }
  if (platformKin(p.id) === 'atari8') {
    return `${head}
SAVMSC = $58                            ; the OS: where the screen memory of GRAPHICS 0 starts

*= ${hex(p.start)}
start:
        ldy #0
loop:   lda text,y
        beq done
        sec
        sbc #$20                        ; ATASCII $20-$5F as screen codes
        sta (SAVMSC),y                  ; the top left of the screen
        iny
        bne loop
done:   jmp done                        ; stay (DOS would show its menu)

text:   !text "HELLO WORLD", 0

!run start                              ; the RUNAD segment: DOS starts the program here
`;
  }
  if (platformKin(p.id) === 'amiga500') {
    return `${head}
; Kickstart loads the boot block to an address of its choice and calls the code (a6 = ExecBase). The code
; copies itself to RUN and goes on there: from then on the labels hold (and the breakpoints)
RUN     = ${hex(p.start)}                       ; where the program runs, in the chip RAM
PLANE   = RUN + $8000                   ; one bitplane of 320 x 256 pixels: 40 bytes a line
CUSTOM  = $dff000                       ; the custom chips
DMACON  = $096
INTENA  = $09a
INTREQ  = $09c
COP1LC  = $080
COPJMP1 = $088
DIWSTRT = $08e
DIWSTOP = $090
DDFSTRT = $092
DDFSTOP = $094
BPLCON0 = $100
BPL1MOD = $108
COLOR00 = $180

*= RUN
boot:   lea     boot(pc),a0             ; where Kickstart loaded the code
        lea     RUN,a1
        move.w  #(end-boot)>>2,d0
.copy:  move.l  (a0)+,(a1)+
        dbra    d0,.copy
        jmp     start                   ; on at RUN

start:  lea     CUSTOM,a6
        move.w  #$7fff,INTENA(a6)       ; no interrupts: the system sleeps
        move.w  #$7fff,INTREQ(a6)
        move.w  #$7fff,DMACON(a6)       ; all DMA off while the display is set up
        lea     PLANE,a0                ; clear the bitplane
        move.w  #40*256/4-1,d0
.clear: clr.l   (a0)+
        dbra    d0,.clear
        lea     font,a2
        lea     text,a3
        lea     PLANE+124*40+14,a4      ; line 124, byte 14: the text in the middle
.char:  moveq   #0,d0
        move.b  (a3)+,d0                ; a tile of the font
        bmi.s   .shown
        lsl.w   #3,d0
        lea     (a2,d0.w),a0            ; its 8 rows
        move.l  a4,a1
        moveq   #7,d1
.row:   move.b  (a0)+,(a1)
        lea     40(a1),a1
        dbra    d1,.row
        addq.l  #1,a4                   ; the next character
        bra.s   .char
.shown: move.w  #$1200,BPLCON0(a6)      ; one bitplane, colour on
        move.w  #0,BPL1MOD(a6)
        move.w  #$0038,DDFSTRT(a6)      ; the data fetch and the window of a 320 x 256 PAL picture
        move.w  #$00d0,DDFSTOP(a6)
        move.w  #$2c81,DIWSTRT(a6)
        move.w  #$2cc1,DIWSTOP(a6)
        move.w  #$0008,COLOR00(a6)      ; dark blue
        move.w  #$0fff,COLOR00+2(a6)    ; white letters
        move.l  #copper,COP1LC(a6)      ; the Copper sets the bitplane pointer every frame
        move.w  #0,COPJMP1(a6)
        move.w  #$8380,DMACON(a6)       ; DMA on: bitplanes and the Copper
loop:   bra.s   loop

copper: dc.w    $00e0, PLANE>>16        ; BPL1PTH (dc.w: big endian, as the Copper reads it)
        dc.w    $00e2, PLANE&$ffff      ; BPL1PTL
        dc.w    $ffff, $fffe            ; the end of the list
font:
${fontLines()}
text:   !byte   ${bytes(HELLO_TILES)}, $ff
        even
end:
`;
  }
  if (platformKin(p.id) === 'macplus') {
    return `${head}
; the ROM loads the two boot blocks of the disk to a buffer of its choice and calls the code. The code
; copies itself to RUN and goes on there: from then on the labels hold (and the breakpoints)
RUN      = ${hex(p.start)}                      ; where the program runs
SCRNBASE = $0824                        ; the ROM's low memory: where the screen is (512 x 342 pixels, 64 bytes a line)
SCREEN   = 342*64                       ; its size

*= RUN
boot:   lea     boot(pc),a0             ; where the ROM loaded the code
        lea     RUN,a1
        move.w  #(end-boot)>>2,d0
.copy:  move.l  (a0)+,(a1)+
        dbra    d0,.copy
        jmp     start                   ; on at RUN

start:  move.l  SCRNBASE,a4
        move.l  a4,a0
        move.w  #SCREEN/4-1,d0
.clear: clr.l   (a0)+                   ; a white screen (a set bit is black)
        dbra    d0,.clear
        lea     font,a2
        lea     text,a3
        lea     167*64+27(a4),a4        ; line 167, byte 27: the text in the middle
.char:  moveq   #0,d0
        move.b  (a3)+,d0                ; a tile of the font
        bmi.s   .shown
        lsl.w   #3,d0
        lea     (a2,d0.w),a0            ; its 8 rows
        move.l  a4,a1
        moveq   #7,d1
.row:   move.b  (a0)+,(a1)
        lea     64(a1),a1
        dbra    d1,.row
        addq.l  #1,a4                   ; the next character
        bra.s   .char
.shown: bra.s   .shown

font:
${fontLines()}
text:   !byte   ${bytes(HELLO_TILES)}, $ff
        even
end:
`;
  }
  if (p.id === 'vcs') {
    const b = vcsBands();
    const table = (label, list) => `${label}:${' '.repeat(Math.max(1, 8 - label.length - 1))}!byte ${bytes(list)}`;
    return `${head}
; HELLO on the left half of the playfield, WORLD on the right: the playfield registers are written for the
; left half at the start of every scan line and again for the right half as the beam passes the middle
; (the asymmetric playfield). A row of the 3 x 5 font is a band of 8 scan lines, 24 bands a picture
VSYNC  = $00
VBLANK = $01
WSYNC  = $02
COLUPF = $08
COLUBK = $09
CTRLPF = $0a
PF0    = $0d
PF1    = $0e
PF2    = $0f

*= $f000
start:
        sei
        cld
        ldx #$ff
        txs
        lda #0
-       sta 0,x                         ; clear the TIA and the RAM
        dex
        bne -
        lda #$0e
        sta COLUPF                      ; white letters
        lda #$84
        sta COLUBK                      ; on blue
frame:
        lda #2
        sta VSYNC                       ; three lines of vertical sync
        sta WSYNC
        sta WSYNC
        sta WSYNC
        lda #0
        sta VSYNC
        ldx #37
-       sta WSYNC                       ; the vertical blank
        dex
        bne -
        stx VBLANK
        ldy #0                          ; the band
band:   ldx #8                          ; its scan lines
line:   sta WSYNC                       ; the left half, early in the line
        lda left0,y
        sta PF0
        lda left1,y
        sta PF1
        lda left2,y
        sta PF2
        lda right0,y                    ; the right half: each register once the beam has passed its left part
        nop
        nop
        sta PF0                         ; cycle 32
        lda right1,y
        nop
        sta PF1                         ; cycle 41
        lda right2,y
        nop
        nop
        sta PF2                         ; cycle 52
        dex
        bne line
        iny
        cpy #24
        bne band
        lda #0
        sta PF0
        sta PF1
        sta PF2
        lda #2
        sta VBLANK
        ldx #30
-       sta WSYNC                       ; the overscan
        dex
        bne -
        jmp frame

${table('left0', b.l0)}
${table('left1', b.l1)}
${table('left2', b.l2)}
${table('right0', b.r0)}
${table('right1', b.r1)}
${table('right2', b.r2)}

*= $fffc
        !word start                     ; the reset vector
        !word start
`;
  }
  if (p.id === 'nes') {
    return `${head}
PPUCTRL   = $2000
PPUMASK   = $2001
PPUSTATUS = $2002
PPUSCROLL = $2005
PPUADDR   = $2006
PPUDATA   = $2007
DMC_FREQ  = $4010
JOY2      = $4017                       ; written: the frame counter of the APU

*= $0000
        ; the iNES header: 16 bytes before the cartridge
        !text "NES", $1a
        !byte 1                         ; 1 x 16K PRG ROM
        !byte 1                         ; 1 x 8K CHR ROM
        !byte %00000001                 ; mapper 0 (NROM), vertical mirroring
        !byte 0, 0, 0, 0, 0, 0, 0, 0, 0

!pseudopc ${hex(p.start)} {
reset:
        sei
        cld
        ldx #$40
        stx JOY2                        ; no frame IRQ
        ldx #$ff
        txs
        inx
        stx PPUCTRL                     ; no NMI
        stx PPUMASK                     ; rendering off
        stx DMC_FREQ                    ; no DMC IRQ
        bit PPUSTATUS
-       bit PPUSTATUS                   ; two vertical blanks: the PPU is ready
        bpl -
-       bit PPUSTATUS
        bpl -
        lda #$3f                        ; the palette at $3f00: black, white
        sta PPUADDR
        lda #$00
        sta PPUADDR
        ldx #0
-       lda palette,x
        sta PPUDATA
        inx
        cpx #4
        bne -
        lda #$21                        ; the name table: row 14, column 10
        sta PPUADDR
        lda #$ca
        sta PPUADDR
        ldx #0
-       lda text,x
        sta PPUDATA
        inx
        cpx #11
        bne -
        lda #0
        sta PPUSCROLL
        sta PPUSCROLL
        lda #%00001010
        sta PPUMASK                     ; the background on
loop:   jmp loop

palette: !byte $0f, $30, $0f, $0f
text:   !byte ${bytes(HELLO_TILES)}

nmi:
irq:    rti

        !fill $fffa - *, $ff
        !word nmi, reset, irq           ; the vectors
}
        ; the CHR ROM: 8K of tiles - the font, bit plane 0 then bit plane 1 (empty) of each tile
${HELLO_FONT.map((g, k) => `        !byte ${bytes(g)}      ; ${k === 0 ? 'blank' : '.HELOWRD'[k]}\n        !fill 8, 0`).join('\n')}
        !fill $2000 - ${HELLO_FONT.length * 16}, 0
`;
  }
  if (p.id === 'snes') {
    return `${head}
INIDISP  = $2100
BGMODE   = $2105
BG1SC    = $2107
BG12NBA  = $210b
VMAIN    = $2115
VMADDL   = $2116
VMADDH   = $2117
VMDATAL  = $2118
VMDATAH  = $2119
CGADD    = $2121
CGDATA   = $2122
TM       = $212c
NMITIMEN = $4200

*= ${hex(p.start)}
reset:
        sei
        clc
        xce                             ; native mode
        rep #$38                        ; 16 bit A, X and Y, binary arithmetic
        !al
        !rl
        ldx #$1fff
        txs                             ; the stack at the top of the low RAM
        lda #$0000
        tcd                             ; the direct page at $0000
        sep #$20                        ; 8 bit A
        !as
        lda #$80
        sta INIDISP                     ; forced blank
        stz NMITIMEN                    ; no NMI, no IRQ
        stz BGMODE                      ; mode 0: 2 bits a pixel
        lda #$04
        sta BG1SC                       ; the tile map of BG1 at word $0400 of the VRAM
        stz BG12NBA                     ; its tiles at word $0000
        lda #$80
        sta VMAIN                       ; the VRAM address steps after the high byte
        stz CGADD                       ; colour 0 black, colour 1 white
        stz CGDATA
        stz CGDATA
        lda #$ff
        sta CGDATA
        lda #$7f
        sta CGDATA
        stz VMADDL                      ; the font: bit plane 0 of a row, then bit plane 1 (empty)
        stz VMADDH
        ldx #0
-       lda font,x
        sta VMDATAL
        stz VMDATAH
        inx
        cpx #${HELLO_FONT.length * 8}
        bne -
        lda #<$05ca                     ; the tile map: row 14, column 10
        sta VMADDL
        lda #>$05ca
        sta VMADDH
        ldx #0
-       lda text,x
        sta VMDATAL
        stz VMDATAH
        inx
        cpx #11
        bne -
        lda #$01
        sta TM                          ; BG1 on
        lda #$0f
        sta INIDISP                     ; the screen on, full brightness
loop:   bra loop

font:
${fontLines()}
text:   !byte ${bytes(HELLO_TILES)}

nmi:
irq:    rti

        !fill $ffc0 - *, 0
        ; the header of the cartridge
        !text "HELLO WORLD          "   ; the title, 21 characters
        !byte $20                       ; LoROM, slow ROM
        !byte $00                       ; ROM only
        !byte $05                       ; 2^5 = 32K of ROM
        !byte $00                       ; no RAM
        !byte $01                       ; North America
        !byte $00                       ; developer
        !byte $00                       ; version
        !word $ffff, $0000              ; checksum complement and checksum (not computed)
        ; the vectors in native mode: -, -, COP, BRK, ABORT, NMI, -, IRQ
        !word 0, 0, irq, irq, irq, nmi, 0, irq
        ; in emulation mode: -, -, COP, -, ABORT, NMI, RESET, IRQ / BRK
        !word 0, 0, irq, 0, irq, nmi, reset, irq
`;
  }
  if (platformKin(p.id) === 'apple2e') {
    return `${head}
COUT = $fded                            ; the monitor: print the character in A (its high bit set)

*= ${hex(p.start)}
start:
        ldx #0
loop:   lda text,x
        beq done
        ora #$80                        ; the Apple's ASCII
        jsr COUT
        inx
        bne loop
done:   rts                             ; back to BASIC (CALL ${p.start})

text:   !text "HELLO WORLD", 13, 0
`;
  }
  if (p.id === 'coleco') {
    return `${head}
; a cartridge the BIOS starts without its title screen: the VDP is set up by hand (Graphics I), the font
; goes into its pattern table, HELLO WORLD into its name table
VDP_DATA = $be
VDP_CTRL = $bf

*= $8000
        !byte $55, $aa                  ; no title screen ($aa, $55 would show it)
        !word 0, 0, 0, 0                ; the BIOS's tables: none
        !word start                     ; where the game starts
        ; the RST and NMI entries of the BIOS: nothing happens
        ret
        nop
        nop                             ; $800c RST 8
        ret
        nop
        nop                             ; $800f RST 10
        ret
        nop
        nop                             ; $8012 RST 18
        ret
        nop
        nop                             ; $8015 RST 20
        ret
        nop
        nop                             ; $8018 RST 28
        ret
        nop
        nop                             ; $801b RST 30
        ret
        nop
        nop                             ; $801e RST 38
        ret
        nop
        nop                             ; $8021 NMI (the VDP interrupt: not enabled)
        !text "HELLO WORLD/NERDSUITE/2025", 0

start:  di
        ld sp, $73ff                    ; the stack at the top of the RAM
        ld hl, regs                     ; the VDP registers 0-7
        ld b, 8
        ld c, $80
setreg: ld a, (hl)
        out (VDP_CTRL), a
        ld a, c
        out (VDP_CTRL), a               ; $80 + the register
        inc hl
        inc c
        djnz setreg
        ld hl, $0000                    ; the pattern table: the font
        call vram_at
        ld hl, font
        ld b, ${HELLO_FONT.length * 8}
        call vram_put
        ld hl, $2000                    ; the colour table: white on black for every pattern
        call vram_at
        ld b, 32
        ld a, $f1
fill:   out (VDP_DATA), a
        nop
        djnz fill
        ld hl, $1800                    ; the name table: blank
        call vram_at
        ld bc, 768
blank:  xor a
        out (VDP_DATA), a
        dec bc
        ld a, b
        or c
        jr nz, blank
        ld hl, $1800 + 11 * 32 + 10     ; row 11, column 10
        call vram_at
        ld hl, text
        ld b, 11
        call vram_put
loop:   jr loop

vram_at:                                ; HL: the VRAM address to write from
        ld a, l
        out (VDP_CTRL), a
        ld a, h
        or $40
        out (VDP_CTRL), a
        ret
vram_put:                               ; B bytes from HL
        ld a, (hl)
        out (VDP_DATA), a
        inc hl
        djnz vram_put
        ret

regs:   !byte $00                       ; Graphics I
        !byte $c0                       ; 16K of VRAM, the screen on, no interrupt
        !byte $06                       ; the name table at $1800
        !byte $80                       ; the colour table at $2000
        !byte $00                       ; the pattern table at $0000
        !byte $36                       ; the sprite attributes at $1b00
        !byte $07                       ; the sprite patterns at $3800
        !byte $01                       ; the backdrop: black
font:
${fontLines()}
text:   !byte ${bytes(HELLO_TILES)}
`;
  }
  if (p.id === 'vectrex') {
    return `${head.replace(/, in the ACME syntax \(assembled by rat or by the ACME compatible assembler of nerdsuite\)/, ' (rat assembles the 6809, in the ACME syntax)')}
; the BIOS (the executive) draws the text every frame; its routines want the direct page at $d0, which
; Wait_Recal sets
Wait_Recal   = $f192                    ; wait for the frame, recalibrate the beam
Intensity_5F = $f2a5                    ; the brightness
Print_Str_d  = $f37a                    ; print the string at U (ended by $80) at y = A, x = B

*= $0000
!vectrex.header "HELLO WORLD"           ; the cartridge's header: the title the executive shows first
start:  jsr Wait_Recal
        jsr Intensity_5F
        lda #$10                        ; y
        ldb #-$50                       ; x
        ldu #text
        jsr Print_Str_d
        bra start

text:   !text "HELLO WORLD", $80
`;
  }
  if (platformKin(p.id) === 'spectrum48') {
    return `${head}
; the code is on the tape behind a BASIC loader (10 CLEAR ${p.start - 1}: LOAD "" CODE: RANDOMIZE USR ${p.start}):
; LOAD "" loads and starts it
CHAN_OPEN = $1601                       ; the ROM: open the channel in A (2: the upper screen)
PRINT_A   = $10                         ; RST $10: print the character in A

*= ${hex(p.start)}
start:
        ld a, 2
        call CHAN_OPEN
        ld hl, text
loop:   ld a, (hl)
        or a
        ret z                           ; back to BASIC
        rst PRINT_A
        inc hl
        jr loop

text:   !text "HELLO WORLD", 13, 0

!run start
`;
  }
  if (platformKin(p.id) === 'msx1') {
    return `${head}
; a cartridge of 16K at $4000: the BIOS finds its header ("AB", the address of its start) and calls it
INITXT = $006c                          ; the BIOS: the text screen of 40 columns (SCREEN 0)
CHPUT  = $00a2                          ; the BIOS: print the character in A

*= ${hex(p.start)}
        !text "AB"                      ; the id of a cartridge
        !word start                     ; INIT: where it starts
        !fill 12, 0                     ; STATEMENT, DEVICE, TEXT: none; reserved

start:  call INITXT
        ld hl, text
print:  ld a, (hl)
        or a
        jr z, done
        call CHPUT
        inc hl
        jr print
done:   jr done                         ; stay (a RET would go on to BASIC)

text:   !text "HELLO WORLD", 0

        !fill $8000 - *, $ff            ; the rest of the 16K
`;
  }
  if (p.id === 'ti99') {
    return `${head.replace(/, in the ACME syntax \(assembled by rat or by the ACME compatible assembler of nerdsuite\)/, ' (rat assembles the TMS9900, in the ACME syntax)')}
; a cartridge ROM at $6000: its header puts HELLO WORLD into the list of the title screen (press a key, then 2)
VDPWD = $8c00                           ; the VDP: write data
VDPWA = $8c02                           ; the VDP: the address to write (low byte, then high byte + $40)
WS    = $8300                           ; the workspace: the registers R0-R15 in the console's RAM

*= ${hex(p.start)}
!ti99.header "HELLO WORLD", start       ; the cartridge's header: its name in the list, where it starts
start:  limi 0                          ; no interrupts
        lwpi WS
        li r0, $4000 + 11 * 32 + 10     ; the screen (the name table at 0): row 11, column 10
        swpb r0
        movb r0, @VDPWA
        swpb r0
        movb r0, @VDPWA
        li r1, text
        li r2, textend - text
loop:   movb *r1+, @VDPWD               ; a character (the console's font is ASCII)
        dec r2
        jne loop
done:   jmp done

text:   !text "HELLO WORLD"
textend:
        !align 1, 0
`;
  }
  if (p.id === 'imsai') {
    return `${head.replace(/, in the ACME syntax \(assembled by rat or by the ACME compatible assembler of nerdsuite\)/, ' (rat assembles the 8080 with Intel\'s mnemonics, in the ACME syntax)')}
; the memory from address 0: the program prints on the serial terminal (the second screen of mimic) and
; shows the inverse of each character on the PROGRAMMED OUTPUT lamps of the front panel
SIO_STATUS = $00                        ; the MITS 88-SIO: bit 7 low - ready to send
SIO_DATA   = $01
LAMPS      = $ff                        ; OUT: the PROGRAMMED OUTPUT lamps (they show the inverse)

*= ${hex(p.start)}
start:  lxi sp, stack
        lxi h, text
loop:   mov a, m
        ora a
        jz done
        mov b, a
wait:   in SIO_STATUS
        ani $80
        jnz wait                        ; the card is still sending
        mov a, b
        out SIO_DATA
        cma
        out LAMPS
        inx h
        jmp loop
done:   jmp done

text:   !text "HELLO WORLD", 13, 10, 0
        !fill 32, 0
stack:
`;
  }
  if (platformKin(p.id) === 'videoplay') {
    // the picture of the text: 8 rows of 11 bytes, a byte the row of a letter
    const rows = HELLO_FONT[0].map((_, r) => `        !byte ${bytes(HELLO_TILES.map(t => HELLO_FONT[t][r]))}`).join('\n');
    return `${head.replace(/, in the ACME syntax \(assembled by rat or by the ACME compatible assembler of nerdsuite\)/, ' (the Fairchild F8, in the ACME syntax: rat or the assembler of nerdsuite)')}
; a Videocart at $0800. The F8 reaches the video RAM (128 x 64 cells of two bits) only through its ports: the
; colour, the column and the row are set, then a strobe writes the cell. The F8 has no stack: pi keeps one
; return address, the 64 scratchpad registers (r0-r11 by number) are its RAM
PORT_CTRL   = 0                         ; bit 5: the write strobe of the video RAM; bit 6: the hand controllers off the ports
PORT_COLOUR = 1                         ; bits 7-6: the colour of the cell
PORT_COLUMN = 4                         ; the column 0-127, inverted (a television shows 4-105)
PORT_ROW    = 5                         ; the row 0-63, inverted (4-61 are seen); bits 7-6: the tone
BACKGROUND  = $c0                       ; the colours of a cell
BLUE        = $80
RED         = $40
GREEN       = $00
LEFT        = 11                        ; where the text starts: 88 of the 102 columns seen, in the middle
TOP         = 29

*= ${hex(p.start)}
        !byte $55, $2b                  ; a valid Videocart: the BIOS starts it at $0802
start:
        ; clear the video RAM. The cells of column 126 are red: bit 1 of them (and of column 125) chooses the
        ; palette of the row - light grey here (125: light blue, both: light green, neither: white on black)
        li 63
        lr 3, a                         ; r3: the row
clrrow: li 127
        lr 2, a                         ; r2: the column
clrcol: li BACKGROUND
        lr 1, a                         ; r1: the colour
        lr a, 2
        ci 126
        bnz clrput
        li RED
        lr 1, a
clrput: pi plot
        ds 2
        bp clrcol                       ; down to column 0
        ds 3
        bp clrrow                       ; down to row 0

        ; HELLO WORLD: a set bit of the picture is a blue cell
        dci text                        ; DC: the picture, lm reads it byte by byte
        li BLUE
        lr 1, a
        li TOP
        lr 3, a
        lis 8
        lr 6, a                         ; r6: the rows to go
row:    li LEFT
        lr 2, a
        li 11
        lr 5, a                         ; r5: the bytes of the row to go
byte:   lm
        lr 4, a                         ; r4: the bits of the byte, the left one first
        lis 8
        lr 7, a                         ; r7: the bits to go
bit:    lr a, 4
        as 4                            ; twice the byte: its left bit is the carry
        lr 4, a
        bnc next
        pi plot
next:   lr a, 2
        inc
        lr 2, a                         ; the next column
        ds 7
        bnz bit
        ds 5
        bnz byte
        lr a, 3
        inc
        lr 3, a                         ; the next row
        ds 6
        bnz row
loop:   br loop

; write the cell at column r2, row r3 in the colour r1 (pi plot; A is lost)
plot:   lr a, 1
        outs PORT_COLOUR
        lr a, 2
        com
        outs PORT_COLUMN
        lr a, 3
        com
        ni $3f                          ; bits 7-6 clear: no tone
        outs PORT_ROW
        li $60
        outs PORT_CTRL                  ; the strobe
        li $50
        outs PORT_CTRL
        lis 6
wait:   ai $ff                          ; the video RAM of the real machine takes its time
        bnz wait
        pop                             ; back to the caller

text:
${rows}
`;
  }
  if (platformKin(p.id) === 'zx81') {
    return `${head}
; the code is in the line 1 REM of the .p file, 2 RAND USR ${p.start} starts it
PRINT_A = $10                           ; RST $10: print the character in A (the ZX81 character set)

*= ${hex(p.start)}
start:
        ld hl, text
loop:   ld a, (hl)
        cp $ff
        ret z                           ; back to BASIC
        push hl
        rst PRINT_A
        pop hl
        inc hl
        jr loop

        ; HELLO WORLD in the ZX81's own codes (A is $26, space is 0)
text:   !byte $2d, $2a, $31, $31, $34, $00, $3c, $34, $37, $31, $29, $76, $ff

!run start
`;
  }
  if (p.family === 'tandy') {
    return `${head}
SCREEN = ${hex(p.screen)}                       ; the screen: 16 lines of 64 characters

*= ${hex(p.start)}
start:
        ld hl, SCREEN
        ld de, SCREEN + 1
        ld bc, 1023
        ld (hl), ' '
        ldir                            ; clear the screen
        ld hl, text
        ld de, SCREEN + 7 * 64 + 26
copy:   ld a, (hl)
        or a
        jr z, done
        ld (de), a
        inc hl
        inc de
        jr copy
done:   jr done

text:   !text "HELLO WORLD", 0

!run start                              ; the entry of the /CMD file
`;
  }
  if (p.family === 'acorn') {
    return `${head}
; *RUN from the disc the build makes (!BOOT runs it)
OSWRCH = $ffee                          ; the MOS: print the character in A
OSNEWL = $ffe7                          ; a new line

*= ${hex(p.start)}
start:
        ldx #0
loop:   lda text,x
        beq done
        jsr OSWRCH
        inx
        bne loop
done:   jsr OSNEWL
        rts                             ; back to BASIC

text:   !text "HELLO WORLD", 0

!run start
`;
  }
  // the CPC: CALL &4000 from BASIC, or RUN"MAIN with the exec address of the header
  return `${head}
TXT_OUTPUT = $bb5a                      ; the firmware: print the character in A

*= ${hex(p.start)}
start:
        ld hl, text
print:  ld a, (hl)
        or a
        ret z                           ; back to BASIC
        call TXT_OUTPUT
        inc hl
        jr print

text:   !text "HELLO WORLD", 13, 10, 0

!run start
`;
}

// the first BASIC program of a new project in a dialect: HELLO WORLD
export function starterBasic(p, dialect) {
  switch (dialect) {
    case 'atari': case 'turbo': return '10 REM HELLO WORLD IN ATARI BASIC\n20 GRAPHICS 0\n30 PRINT "HELLO WORLD"\n40 FOR I=0 TO 255:SETCOLOR 2,I/16,I-INT(I/16)*16:NEXT I\n50 GOTO 40\n';
    case 'zx81': return '10 REM HELLO WORLD IN ZX81 BASIC\n20 PRINT "HELLO WORLD"\n30 FOR I=0 TO 63\n40 PLOT I,21+20*SIN (I/10)\n50 NEXT I\n';
    case 'sinclair': return '10 REM hello world in Sinclair BASIC\n20 BORDER 1: PAPER 7: INK 0: CLS\n30 PRINT AT 10,10;"HELLO WORLD"\n40 FOR x=0 TO 255: PLOT x,88+40*SIN (x/20): NEXT x\n50 FOR b=0 TO 7: BORDER b: PAUSE 10: NEXT b\n60 GO TO 50\n';
    case 'msx': return '10 REM HELLO WORLD IN MSX BASIC\n20 SCREEN 0:COLOR 15,4,4:CLS\n30 LOCATE 10,10:PRINT "HELLO WORLD"\n40 FOR I=1 TO 15:COLOR I,4,4:FOR D=1 TO 200:NEXT D:NEXT I\n50 GOTO 40\n';
    case 'ti': return '100 REM HELLO WORLD IN TI BASIC\n110 CALL CLEAR\n120 PRINT "HELLO WORLD"\n130 FOR C=2 TO 16\n140 CALL SCREEN(C)\n150 FOR D=1 TO 100\n160 NEXT D\n170 NEXT C\n180 GOTO 130\n';
    case 'trs80': return '10 REM HELLO WORLD IN LEVEL II BASIC\n20 CLS\n30 PRINT @ 474, "HELLO WORLD"\n40 FOR X=0 TO 127:SET(X,30+10*SIN(X/10)):NEXT\n50 GOTO 50\n';
    case 'bbc': return '10 REM Hello world in BBC BASIC\n20 MODE 2\n30 PRINT "HELLO WORLD"\n40 FOR C%=1 TO 7:GCOL 0,C%:MOVE 640,512:DRAW 640+400*COS(C%*PI/4),512+400*SIN(C%*PI/4):NEXT\n50 END\n';
    case 'loco': return '10 REM Hello world in Locomotive BASIC\n20 MODE 1\n30 PRINT "HELLO WORLD"\n40 FOR i=0 TO 26:BORDER i:FOR d=1 TO 50:NEXT:NEXT\n50 GOTO 40\n';
    case 'applesoft': return '10 REM HELLO WORLD IN APPLESOFT BASIC\n20 HOME\n30 FOR I = 1 TO 10\n40 HTAB I: PRINT "HELLO WORLD"\n50 NEXT I\n60 END\n';
    case 'v65': return '10 rem hello world in basic 65\n20 background 0:border 0:print "{clr}hello world"\n30 play "o4 qcdefgab"\n40 for i=0 to 15:border i:for d=1 to 2000:next:next\n50 goto 40\n';
    case 'v7': return '10 rem hello world in basic 7.0\n20 color 0,1:color 4,1\n30 print "{clr}hello world"\n40 for i=1 to 16:color 4,i:sleep 1:next\n50 goto 40\n';
    case 'v35': return '10 rem hello world in basic 3.5\n20 print "{clr}hello world"\n30 for i=1 to 16:color 4,i,3:for d=1 to 200:next:next\n40 goto 30\n';
    case 'v4': return '10 rem hello world in basic 4.0\n20 print "{clr}hello world"\n30 goto 30\n';
    default: return `10 rem hello world in basic v2\n20 print "{clr}hello world"\n${p.border ? `30 for i=0 to 15:poke ${p.border},i:for d=1 to 100:next:next\n40 goto 30\n` : '30 goto 30\n'}`;
  }
}

// the first KickAssembler program of a Commodore machine (KickAssembler writes .prg files): HELLO WORLD
export function starterKick(p, name = 'main') {
  const basic = { c64: '', c128: '.const BASIC = $1c01\n', vic20: '.const BASIC = $1001\n', plus4: '.const BASIC = $1001\n', c16: '.const BASIC = $1001\n', pet: '.const BASIC = $0401\n', mega65: '.const BASIC = $2001\n' }[p.id] ?? '';
  const upstart = p.id === 'c64' ? 'BasicUpstart2(start)              // 10 SYS start, at $0801' : `*= BASIC "Basic"\n:BasicUpstart(start)               // 10 SYS start`;
  return `// ${name}.asm - HELLO WORLD on the ${p.name}, assembled with KickAssembler (or rat)
// Build: Ctrl+B · Run: F5 · Debug: F6 (click a line number for a breakpoint)
.const CHROUT = $ffd2                   // the KERNAL: print the character in A
${basic}${upstart}

*= ${hex(p.start)} "Main"
start:
        ldx #0
!loop:  lda text,x
        beq !done+
        jsr CHROUT
        inx
        bne !loop-
!done:  rts                             // back to BASIC

        .encoding "petscii_upper"
text:   .text "HELLO WORLD"
        .byte 13, 0
`;
}
