# NerdSuite

An IDE in the browser for programs of 8 and 16 bit machines: the Commodore family (C64, C128, VIC-20, Plus/4, C16, PET) and the MEGA65, the Amiga, the Atari 8-bit computers and the Atari 2600, the Amstrad / Schneider CPC, the Nintendo NES and SNES, the Apple II and the Macintosh, the ColecoVision, the Vectrex, the Sinclair ZX81 and ZX Spectrum, the MSX, the TI-99/4A, the IMSAI 8080, the Tandy TRS-80 Model I and III, the BBC Micro and the Saba Videoplay / Fairchild Channel F. It has the layout, look and feel of [yopaca](../yopaca) and takes its graphics editors and its composer; in place of yopaca's story it has a tabbed code editor for assembler and BASIC, and a debugger that drives the VICE or the mimic emulator.

| View | What it does |
|---|---|
| **Code** | The sources in tabs: assembler for rat, ACME or KickAssembler (`.asm .a .s .inc .rat`) and BASIC (`.bas`) in the dialect of the file, tokenized or - BASIC V2 on the C64 - compiled. Colours, autocompletion, the errors of the build, breakpoints in the gutter, an outline. |
| **Debugger** | The program in VICE through its binary remote monitor, or in mimic through its own debug protocol: breakpoints, watchpoints, stepping, registers, memory, disassembly, watches, the screen. With mimic a BASIC program of the C64, the VIC-20 and the PET too: by its lines and statements, with its variables and its stack. |
| **Screen** | yopaca's screen editor: char screens of 25 rows, 40 to 120 columns, charsets, multicolor, ECM, layers and their animations. No objects, walk or behind areas. |
| **Sprites** | yopaca's sprite editor: sprites with frames, layers and animations, hires and multicolor, several sprites wide. |
| **Chars** | yopaca's char editor: 256 chars of a charset, tiles of chars, char animations. |
| **Tiles** | yopaca's tile editor: tilesets of 2 × 2 or 3 × 3 chars. |
| **Bitmap** | yopaca's bitmap editor: Koala (multicolor) and Art Studio (hires) pictures. |
| **Composer** | yopaca's SID tracker with GoatTracker's tables, import of GoatTracker songs, SID tunes and MIDI files. A MIDI keyboard plays and writes its notes, an Akai MPK mini works it with its knobs and pads (see *The MIDI keyboard*). |
| **Hex** | Any file of the project or of the last build - or one from outside, dropped on the view or opened from the disk (read only, added to the project with a click) - as bytes: hex and ASCII, PETSCII, screen codes or ATASCII side by side, editing, insert and delete, fill, find, copy as ACME source, the bytes at the cursor as numbers and as code. |
| **Disassembler** | A program of the project or of the last build, or any binary dropped on the view or opened from the disk (its machine taken from a cartridge, or chosen): the disassembly on the left, the bytes on the right. **Auto** traces the code from its entry points (the SYS of the BASIC line, the load address, the vectors of a .nes, .sfc or .a26 cartridge, entries of your own); drag over the bytes and mark them as code or as data - bytes, words, text (ASCII, PETSCII, screen codes), chars, sprites, a bitmap, tiles. The registers and ROM routines of the machine name the operands (`sta VIC_BORDER`, `jsr CHROUT`), and a value stored to a register is told in words (`; $1b: y scroll 3 · rows 25 · screen on`); the side panel shows the register of the line with all its bits, and previews the bytes as chars, sprites or a bitmap (hires or multicolor) or as the tiles of the NES and the SNES (2 and 4 bits). Labels for jumps and data, follow a jump with Enter; copy or save the disassembly as ACME source that assembles to the same bytes. |
| **Problems** | The errors and warnings of the last build. |

The graphics editors work in the machine of the project (`public/js/video.js`): its colours, its multicolor modes, the size of its screen. A machine without sprites, a bitmap or characters of its own does not show that editor (the Vectrex, the IMSAI and the Videoplay: none of them).

## Start

```sh
nerdsuite                     # a binary of a release (a double click): the server, and the IDE in a window of its own
nerdsuite --port 8080         # another port (a port that is taken: the next free one); --no-browser: the server only
npm start                     # from a checkout: go run ./cmd/nerdsuite --root . (the files of the checkout), http://localhost:3064
npm run build                 # bin/nerdsuite(.exe): the server with the IDE built in
npm run dist                  # the binaries of every system into build/dist (tools/dist.mjs; packed with UPX when it is there)
npm test                      # the tests of the IDE: the assembler, the BASIC tokenizer, the languages (Node)
npm run test:go               # the tests of the server (Go): VICE, the emulators, KickAssembler, the toolchains
VICE_TEST=1 go test ./backend/vice/   # also the test that starts VICE for real
MIMIC_TEST=1 go test ./backend/mimic/ # also the tests that start mimic-headless for real (every machine)
go test ./backend/rat/                 # with the real rat when it is found
node tools/handbook-shots.mjs # the screenshots of the handbook (a headless Chrome and a server, see the file)
```

The handbook - the Code view, the debugger, the disassembler, the hex view and the settings - is in `public/handbook/en/` and `public/handbook/de/`; the menu opens it (the book next to each language).

macOS: the binary of a release is not notarized (no Developer ID), so a downloaded one has to be made executable and freed from the quarantine once (the `.tar.gz` of the release keeps the executable bit):

```sh
chmod +x nerdsuite-v0.1beta-macos
xattr -d com.apple.quarantine nerdsuite-v0.1beta-macos
./nerdsuite-v0.1beta-macos
```

Linux: a download loses the executable bit too - `chmod +x nerdsuite-v0.1beta-linux-amd64` (or the `.tar.gz` of the release). Windows: the `.exe` is not signed, so SmartScreen stops its first start ("Windows protected your PC"): **More info**, then **Run anyway** - or unblock it once with `Unblock-File .\nerdsuite-v0.1beta-windows-amd64.exe` (or **Unblock** in its Properties).

The server is written in Go (`backend/`, `cmd/nerdsuite`) and holds the IDE: one file of about 6 MB per system, nothing to install. A release (a tag `v*`) builds them on GitHub Actions (`.github/workflows/ci.yml`): Windows, Linux (amd64 and arm64) and macOS (one file for Apple silicon and Intel). Started, it opens the IDE in an app window of Edge, Chrome, Brave, Chromium or Vivaldi: no tabs, no address bar (only without any of them, in the default browser). The window has a browser profile of its own (`~/.nerdsuite/browser`): not the tabs, the session and the extensions of the browser you browse with - and the projects of the IDE are kept there (a project of an older version, kept in your browser's profile: Export it there, Import it in the app window). The Windows file opens no console window; on Linux and macOS a double click leaves the terminal. Without a console the server ends when the last window of the IDE is closed, and a second start opens a window of the running one. From a checkout: **Go 1.24+** for the server, **Node.js 20+** for the tests of the IDE (nothing from npm). For Run and Debug **VICE 3.5 or newer** (the binary remote monitor): the server looks for it in the folder of the environment variable `VICE`, else in `PATH`. Or **mimic** (`mimic.exe` with its `roms` folder): the setting or the environment variable `MIMIC`, else `~/applications/mimic`. For the assembler **rat** (`rat.exe`): the setting or the environment variable `RAT`, else `~/applications/rat`, else a checkout next to this one (`../rat/target/release`); for KickAssembler sources **KickAss.jar** and **Java** (see *The assemblers*).

The server serves the IDE, the example project (`examples/demo`) and the bridges to VICE and the other tools (`backend/`). It keeps no project: the project lives in the browser tab (IndexedDB, like yopaca) and is saved as a package `NAME.nsp` (a zip) with **Export** - or it is a folder of your computer: **File › Open folder…** opens one, **File › Save to a folder…** puts the project into one. The server reads its files and writes every change back a moment later (`backend/disk`), so git, another editor and the file manager see the same files; a reload reads the folder again. Only the page of the server itself may use these requests (not another site, not another name of the address). Assembling and tokenizing happen in the browser.

## Platforms

| Family | Machines | CPU | BASIC | Output | Runs in |
|---|---|---|---|---|---|
| Commodore | C64, C128, VIC-20, Plus/4, C16, PET 2001 / 3032 / 4032 / 8032 | 6510 / 6502 | V2, Simons', TSB, 7.0, 3.5, 4.0 | .prg | mimic or VICE: run **and debug** |
| Commodore | MEGA65 | 45GS02 | BASIC 65 | .prg | mimic: run **and debug** assembler programs (poked in, started by SYS); Xemu |
| Atari | 400, 800, 800 XL, 65 XE, 130 XE | 6502 | Atari BASIC, Turbo-Basic XL | .xex (binary load file) | mimic: run **and debug**; Altirra (or atari800) |
| Atari | 2600 (VCS) | 6507 | - | .a26 cartridge | mimic: run **and debug**; Stella (or MAME) |
| Amstrad / Schneider | CPC 464, CPC 664, CPC 6128 | Z80 | Locomotive BASIC | AMSDOS binary on a .dsk | mimic: run **and debug**; WinAPE (or Caprice32) |
| Commodore Amiga | Amiga 500, 500 Plus, 1000, 2000, 1200 | 68000 (the 1200: 68020 too, with rat) | - | bootable .adf (the bootblock) | mimic: run **and debug**; WinUAE (or FS-UAE) |
| Nintendo | NES | 6502 (2A03) | - | .nes cartridge (iNES, mapper 0) | mimic: run **and debug**; Mesen, FCEUX, Nestopia (or MAME) |
| Nintendo | SNES | 65816 | - | .sfc cartridge (LoROM, 32K) | mimic: run **and debug**; Mesen, bsnes, Snes9x (or MAME) |
| Apple | II+, IIe (enhanced, 65C02) | 6502 / 65C02 | Applesoft | DOS 3.3 binary (load address and length before the code) | mimic: run **and debug** |
| Apple | Macintosh Plus, Macintosh SE | 68000 | - | a 400K disk that boots it (the boot blocks) | mimic: run **and debug** |
| Coleco | ColecoVision | Z80 | - | .col cartridge (32K at $8000) | mimic: run **and debug** |
| GCE | Vectrex | 6809 | - | .vec cartridge (the executive's header, then the code) | mimic: run **and debug** |
| Sinclair | ZX81 (16K), Timex Sinclair 1000 | Z80 | ZX81 BASIC | .p file (code in a 1 REM line at $4082) | mimic: run **and debug**; EightyOne (or ZEsarUX) |
| Sinclair | ZX Spectrum 48K, 128K, +2 | Z80 | Sinclair BASIC (tokenized) | .tap tape (the code behind a BASIC loader; a BASIC program that runs from its first line) | mimic: run **and debug** (LOAD "" typed) |
| MSX | MSX, MSX2 | Z80 | MSX BASIC (a listing, typed in) | .rom cartridge (16K at $4000) | mimic: run **and debug** |
| Texas Instruments | TI-99/4A | TMS9900 (rat) | TI BASIC (a listing, typed in) | cartridge ROM at $6000 | mimic: run **and debug** (the title screen's list is answered) |
| IMSAI | IMSAI 8080 | 8080 (rat) | - | memory image from address 0 | mimic: run **and debug** (the front panel; the terminal is its second screen) |
| Saba / Fairchild | Saba Videoplay, Videoplay 2, Fairchild Channel F, Channel F System II | F8 (rat, or the built-in assembler: `!cpu f8`) | - | .bin cartridge (a Videocart at $0800: `$55`, a byte, the code from $0802) | mimic: run **and debug** (the F8's registers, its flags and its scratchpad; the BIOS ROMs in mimic's `roms/videoplay`) |
| Tandy / Radio Shack | TRS-80 Model I, Model III | Z80 | Level II BASIC | /CMD file | mimic: run **and debug** (poked in, SYSTEM and /address typed); trs80gp (or MAME) |
| Acorn | BBC Micro Model B, B+, B+ 128, Master 128 | 6502 / 65C12 | BBC BASIC | the code as it lies in the memory (a .ssd disc for the other emulators) | mimic: run **and debug** (poked in, CALL typed); BeebEm, b2 (or MAME) |

The assembler is the same for all of them: ACME's syntax, with `!cpu z80` for the CPC and `!cpu 65816` for the SNES (long addresses, `[dp]`, `sr,s`, `mvn`/`mvp`, `brl`; `!al`/`!as` and `!rl`/`!rs` set the size of the immediates, as ACME's) and `!cpu 68000` for the Amiga (Motorola syntax: `move.l d0,(a0)+`, `lea label(pc),a0`, `movem.l d0-d7/a0-a6,-(sp)`; `dc.b`/`dc.w`/`dc.l` big endian, `ds`, `even`; 24 bit addresses) and `!cpu f8` for the Saba Videoplay / the Channel F (Fairchild's mnemonics: `lr a,3`, `lr hu,a`, `as s`, `dci table`, `pi sub`, `bnz loop`, `bt 4,loop`; a scratchpad register is 0-11, `j`, `hu`, `hl` or `s`, `i`, `d`; the addresses of `dci`, `pi` and `jmp` have their upper byte first - `public/js/acme/f8.js`, the same as rat's and mimic's). `!to` picks the output (`cbm`, `plain`, `xex`, `amsdos`, `zx81`, `trs80`, `tap` - a ZX Spectrum tape, `apple` - a DOS 3.3 binary, `adf` - a bootable Amiga disk, the code in its boot block from byte 12, Kickstart loads 1012 bytes of it, `macdsk` - a 400K Macintosh disk, the code in its boot blocks from byte 138, the ROM loads 886 bytes of it); without it the platform's. The 6809 of the Vectrex, the TMS9900 of the TI-99/4A, the 8080 of the IMSAI and the 68020 are rat's alone (see *The assemblers*). Two pseudo ops are nerdsuite's own: `!run ADDR` (the RUNAD segment of a .xex, the exec address of an AMSDOS header) and `!init ADDR` (INITAD). Atari BASIC, Applesoft, Locomotive BASIC, MSX BASIC, TI BASIC, Level II BASIC and BBC BASIC are not tokenized: the build gives the listing the machine ENTERs or LOADs as text (the BBC: !BOOT of the disc types it in; mimic types it into the machine). ZX81 BASIC is: the build makes a .p file (its keywords as tokens, the numbers as 5 byte floats; `{$xx}` for the block graphics, `{inv}`...`{/inv}` for inverse letters) - and Sinclair BASIC: a .tap tape that runs from its first line (`public/js/spectrum.js`). The debugger needs mimic or VICE's binary monitor; without mimic the other platforms run in their emulator, found by the environment variables `ALTIRRA`, `STELLA`, `WINAPE`, `MESEN` (or `ATARI800`, `CAPRICE`, `FCEUX`, `NESTOPIA`, `BSNES`, `SNES9X`, `MAME`), `EIGHTYONE` or `ZESARUX`, `TRS80GP`, `BEEBEM` or `B2`, `WINUAE` or `FSUAE` (with the Kickstart of their own settings). The 64K of the assembler (16 MB with the 68000) hold a NES cartridge of mapper 0 and the first 32K bank of a SNES ROM. The ColecoVision, the Vectrex, the Apple II, the Macintosh, the ZX Spectrum, the MSX, the TI-99/4A, the IMSAI and the Videoplay / Channel F run in mimic only. mimic finds ROMs by their names (`roms/coleco/coleco.rom`, `roms/mac/macplus.rom`); the IDE names the Macintosh's ROM (`roms/mac` or `roms/macintosh`: a 128K image with "plus" in its name for the Plus, 64K "128"/"512", 256K "se") and the ColecoVision's 8K BIOS to it when the files are called otherwise, as dumps usually are. Every machine's wizard starts with a HELLO WORLD in assembler, and one in BASIC where it has a BASIC. The graphics editors and the composer make Commodore data (VIC-II, SID); for the other machines the hex view and the exports give the bytes.

## A new project

**New project** opens the wizard, in the manner of yopaca's: the machine (family and model - the machines mimic runs and debugs: two selects, the manufacturer and its machines), the project and its first programs - assembler (rat, ACME or KickAssembler), BASIC in a dialect of the machine, which is the main program - the graphics and the sound to start with (a charset copied from the ROM, a title screen, a sprite, a song, a bitmap), and a summary of the files. Create on any step makes the project of what is filled in so far. The first programs print HELLO WORLD on the machine: through its ROM where it has a text output (the KERNAL, the Atari's screen memory, the CPC's firmware, the Apple's monitor, the Vectrex's executive, the MOS of the BBC), with a font of their own on the NES, the SNES, the ColecoVision, the Amiga and the Macintosh, with the playfield on the 2600.

## A project

```
nerdsuite.json      the settings: the machine, the main program, the dialect of each BASIC file, the CPU, the assembler (rat, acme, kickass)
                    and that of a file of its own, the marks of the Disassembler
assets.json         the graphics model, kept by the IDE: the charset and the sprites with their
                    animations (JSON); the art is in gfx/, every screen a file of its own
src/                the sources: .asm .a .s .inc .rat .bas
gfx/screen/         screens (.scr)              gfx/charset/   charsets (.chr, 2048 bytes)
gfx/sprite/         sprites (.spr)              gfx/tiles/     tilesets (.til)
gfx/bitmap/         pictures (.kla, .art)       audio/music/   songs (.sng)
```

A source includes the graphics with `!binary`: a charset is the raw 2048 bytes (`!binary "../gfx/charset/chars.chr"`); for screens, sprites and pictures the **Export** button of each editor writes the raw formats (screen and color RAM, sprite blocks of 64 bytes, Koala) to put next to the sources.

## Code

- **Tabs:** a click opens, the middle button or × closes, the right button renames, makes the main program or deletes. The flag in the bar makes the file the **main program** - what Build, Run and Debug make; without one the source in the editor.
- **Autocompletion** (Ctrl+Space, and while typing):
  - assembler: the mnemonics of the CPU (`!cpu`, the select in the bar: 6502, 6510 with the illegal opcodes, 65C02 …), every pseudo op of ACME with its syntax and a description, the labels, constants and macros of all sources of the project and the symbols of the last build (`+` lists the macros);
  - BASIC: the keywords of the dialect with their syntax, the `{control codes}` in strings (`{clr}`, `{wht}`, `{rvs on}` …), and the line numbers after `GOTO`, `GOSUB`, `THEN`.
- **Keys:** Ctrl+click on a label or macro goes to its definition, Ctrl+/ comments lines in or out, Tab and Shift+Tab indent, Enter keeps the indent (BASIC: proposes the next line number). The bar renumbers a BASIC program, with its jumps.
- **BASIC dialects:** BASIC V2 (C64, VIC-20), 4.0 (PET), 3.5 (C16, Plus/4), 7.0 (C128), Simons' BASIC and TSB (Tuned Simons' BASIC) - tokens as VICE's `petcat` writes them. A program of Simons' BASIC or TSB runs in mimic's C64 with the cartridge plugged in (its `.crt` image in `~/.mimic`, or named in the Settings), and mimic's BASIC debugger follows the extension too.
- **The BASIC compiler** (the bolt of the bar, C64 projects): the build makes machine code of a BASIC V2 program instead of the tokens, a `.prg` with a `10 SYS 2061` line - see *The BASIC compiler* below.

## The BASIC compiler

`public/js/basic/compiler/` compiles BASIC V2 for the C64 to 6502 code, in the browser (`compiled` in `nerdsuite.json` names the files; the bolt of the Code view's bar switches it). The program is parsed from its tokens (so `fort=1to2` means what the C64 reads), the compiler writes ACME source and the assembler of the browser makes the `.prg`; the generated source is the listing of the build (`.lst` in the download). As with the compilers of the time (Austro-Speed, Blitz!) the floating point arithmetic and its functions are the ROM's; the rest is compiled code, made to be fast and small:

- integer variables (`A%`) and expressions of them are 16 bit code, without the ROM: `A%=B%+C%` is six instructions; a `FOR` loop of an integer variable with its `NEXT` is a counted loop (`FOR I%=1 TO 10` may be written: the interpreter does not allow it); constants are folded, `POKE 53280,0` is one instruction, `PEEK` of a constant address one more
- comparisons branch instead of making a -1 or 0; `IF A<B AND C$="X" THEN` is a chain of branches
- strings are descriptors as BASIC's (the length, the address) on a heap of two halves with a copying garbage collection; a string constant stays in the program; `LEFT$`, `RIGHT$` and `MID$` take no copy
- `GOSUB` is a `JSR`, `RETURN` an `RTS`; a `FOR` of a floating point variable is a record on a control stack as the interpreter keeps it, so `NEXT` without its `FOR`, `GOTO` out of a loop and `FOR` of the same variable again work as on the machine; the stop key stops the program at a jump back and at `NEXT` (`BREAK IN line`)
- the runtime (`runtime.js`) is linked in by the routine: a program takes only what it calls; HELLO WORLD is about 400 bytes with its SYS line
- errors are the ROM's messages with the line number (`?DIVISION BY ZERO ERROR IN 170`); `INPUT`, `GET`, `READ`/`DATA`/`RESTORE`, `DEF FN`, `ON … GOTO/GOSUB`, `OPEN`/`CLOSE`/`PRINT#`/`INPUT#`/`GET#`/`CMD`, `SYS` (with `A`, `X`, `Y` from 780-783 as the interpreter's), `WAIT`, `USR`, `TI`, `TI$`, `ST` are there

- the strings live below the end of BASIC's memory, $A000 - or below what the program sets with `POKE 56` (and `POKE 55`) of constants, as programs do to keep sprites or a charset above it; `DATA` of whole numbers is kept as bytes, not text (`READ` makes the number without parsing it)

Not compiled: `LOAD`, `SAVE`, `VERIFY`, `LIST`, `NEW`, `CONT`, `RUN` with a line number; `DIM` wants constant sizes; an integer `FOR` wants its `NEXT` after it in the program; the integers wrap at 16 bits (the interpreter would switch to floating point). The ROM is needed (no cartridge that replaces BASIC).

A `.bas` of **C64Studio** (its `#C64Studio.MetaData` line) is read as such: its capitals are the plain letters, its special characters (U+EE00 + the screen code, as the C64 shows them in the quote mode) become petcat's `{codes}`. The editor shows and saves it in nerdsuite's form.

## The assemblers

A project has three assemblers: **rat** (the default), **ACME** and **KickAssembler**. The select in the bar of the Code view sets it for the file shown (`assemblers` in `nerdsuite.json`; `assembler` is the project's own, the wizard sets it). New source files are made for any of them.

**rat** ([../rat](../rat), the same author's: a multi-CPU assembler in Rust) reads the ACME syntax, the KickAssembler syntax and a dialect of its own (`.rat` files: KickAssembler's directives for every CPU, `.org`, `.for i in a..b` ...), for the 6502 family, the 65C02, the 45GS02, the 65816, the SPC700, the Z80, the 8080, the F8, the 6809, the 68000 and 68020 and the TMS9900 - every CPU mimic runs. The server runs `rat build --json` on a copy of the project's files (`backend/rat`): the diagnostics come with file, line and column, the source line of every address gives breakpoints and the source lines of the debugger, the VICE labels and the listing come along. rat tells a file's dialect by its extension (`.a` ACME, `.asm` KickAssembler, `.rat` its own) or by a `!syntax acme` / `.syntax kick` line at its top; the IDE knows the dialect of each file (a `.asm` with `!` pseudo ops is ACME's) and puts that line before a file whose extension would mislead rat. An ACME source's `!to` is left to the IDE (rat is told the output, and the IDE wraps rat's raw binary as the platform wants it: the AMSDOS header, the .p file, the /CMD file, the boot disks), `!run` names the exec address (the Atari keeps it: rat's RUNAD); a new MEGA65 project gets ACME for its 45GS02 (rat has it too), and the 6809 of the Vectrex, the TMS9900 of the TI-99/4A, the 8080 of the IMSAI and the 68020 are rat's alone: such a project has no other assembler. Without rat on the server a build of the ACME syntax falls back to the ACME compatible assembler in the browser, with a warning. Where rat is: the setting or env `RAT` (the program or its folder), else `~/applications/rat`, `../rat/target/release`, the PATH.

**KickAssembler** is the real one: the server runs `KickAss.jar` (Java) on a copy of the project's files (`backend/kickass`), with the project folder as its library folder, so `#import "lib/macros.asm"` and `.import binary "../gfx/charset/font.chr"` work. Its errors come with file, line and column (`-asminfo`); the source line of every address (`-debugdump`, macro bodies included) gives breakpoints and the source lines of the debugger, `-vicesymbols` the labels, `-bytedumpfile` the listing. The editor colours its syntax (`//` and `/* */` comments, `.directives`, `#import`, `!multi:` labels, macro calls) and completes its mnemonics, directives, preprocessor directives, its whole library (`LoadBinary`, `LoadSid`, `sin`, `BLACK` …, from `public/js/kickass/docs.js`: `node tools/kickass-docs.mjs` makes it anew from the installed version, through a running server) and the labels, constants, macros, functions and pseudo commands of the project's KickAssembler sources. It writes `.prg` files: Commodore machines only. Where the jar is: env `KICKASS` (the jar or its folder), else `~/applications/KickAss/KickAss.jar` or `~/KickAss/KickAss.jar`; Java: env `JAVA` or `JAVA_HOME`, else `PATH`.

**ACME:** `public/js/acme/` is an assembler compatible with **ACME 0.97**, in JavaScript: multi-pass, global, zone-local (`.x`), cheap (`@x`) and anonymous (`+`, `-`) labels, macros with references, `!for`, `!do`, `!if`, `!pseudopc`, `!binary`, `!source`, the text conversions, `!to` with cbm/plain, the illegal opcodes of the NMOS 6502 and the 65C02. The build also gives the VICE label list and a listing (Export, in the Code view). The files it writes around a program - the AMSDOS header, the /CMD file, the Apple II binary, the Amiga and Macintosh boot disks - are `public/js/outputs.js`, which the build of a rat program uses too.

## The debugger

**Run** (F5) builds the main program and starts it in VICE or mimic - the one chosen in the Settings (*Emulator per platform*), else mimic when it is found, else VICE; **Debug** (F6) does the same with the breakpoints and opens the Debugger view. mimic runs and debugs every other machine of the table too: there Run uses mimic when it is chosen in the Settings or none is, Debug whenever mimic is found. A Commodore .prg and an Atari .xex go into mimic's program slot (into the RAM, RUN for a BASIC program; the .xex loaded as DOS does); a cartridge of the 2600 (.a26), the NES (.nes), the SNES (.sfc), the ColecoVision (.col) or the Vectrex (.vec) goes into mimic's cartridge slot and the machine powers up (the Vectrex shows the title of the cartridge's header first, for some seconds); an Amiga .adf goes into DF0: and a hard reset boots it (Kickstart 1.3 from mimic's `roms/amiga`; its bootblock runs a few seconds later), a Macintosh disk into the internal drive the same way (the ROM runs the code of its boot blocks after its memory test); a ZX81 .p file goes into mimic's tape slot once the ROM is up and `LOAD ""` is typed - it runs the line it was saved with (a build: `RAND USR` of the code in its REM line), about six seconds after Run; a CPC binary is put into the RAM once BASIC is up and started with `CALL`, an Apple II binary the same way (`CALL` of Applesoft; the Apple is started without its disk controller, else its ROM waits for a disk), a Locomotive BASIC listing goes onto a disc in drive A and is started with `RUN"` (the 6128 - the 464 has no drive); an Atari BASIC or Applesoft listing is typed in after a cold start into BASIC, then `RUN` (letters as capitals, as the machines type them with caps lock on). The debugger shows the Z80's registers, flags and stack for the CPC and the ColecoVision, the 68000's for the Amiga and the Macintosh, the 65816's for the SNES, the 45GS02's for the MEGA65, the 8080's for the IMSAI, the TMS9900's (its workspace R0-R15) for the TI-99/4A, the F8's with its scratchpad for the Videoplay, the 6809's for the Vectrex - whose disassembly mimic makes (`/api/mimic/disasm`), the IDE has none of its own for it. A ZX Spectrum tape is loaded with a typed `LOAD ""`; a binary of the TRS-80, the BBC Micro or the MEGA65 is written into the memory and started by a typed `SYSTEM`, `CALL` or `SYS`; an MSX or TI BASIC listing is typed in, and the TI-99/4A's cartridge is chosen from the list of its title screen. Click a line number of an assembler source for a breakpoint - it is a checkpoint of the emulator at the address of the line, set again after each build. While the CPU is stopped:

| Key | |
|---|---|
| F8 / F5 | continue (F8 pauses while it runs) |
| F10 | step over (a JSR as one step) |
| F11 | step into |
| Shift+F11 | step out: run until RTS |
| F7 | a BASIC program in mimic: one statement of the line |

The view shows the registers and flags (editable), the stack, the disassembly around the PC with the labels and source lines of the build (a dot sets a breakpoint), the memory as hex and PETSCII in every bank (double click a byte to change it), breakpoints and watchpoints (exec, read, write, a range, a condition such as `A == $10`, once), watches of labels and addresses, the screen of the emulator and a log. A BASIC program shows the line the interpreter is at.

**BASIC programs:** mimic follows the BASIC interpreter of the C64, the VIC-20 and the PET (its debug protocol 11 or later; `GET /api/mimic/status` tells). A click on a line number of a `.bas` source is then a breakpoint on that line, the step keys go by BASIC lines (F7: by statements; the list button of the bar switches to the instructions of the CPU), the panel BASIC lists the program as the machine holds it, and the side panel shows the variables (editable) and the stack of the open `GOSUB`s and loops. Simons' BASIC and TSB are followed with their cartridge plugged in (`backend/mimic/cartridges.go`). A compiled program is machine code: no BASIC breakpoints.

## The MIDI keyboard

The piano in the bar of the Composer turns it on (*Play with the MIDI keyboard*). It needs Web MIDI (Chrome, Edge, Brave, Firefox); the browser asks for the permission the first time. The keys play the selected instrument, the middle C is `C-4` at octave 3 of the side panel (`+` / `-` move its keys by octaves, not the pads), and a chord goes over the voices: every note takes the first voice from the cursor on that holds none and is not muted. All MIDI inputs are heard, or the one chosen in the menu. A reload keeps the choice. Velocity and pitch bend are left out.

At first it only plays. **Record** (the red button of the bar) waits for the first key: it starts the song at the cursor, and what you play is written at the row that plays until you press Stop; pressed while the song plays, it records from there. It takes the piano keys of the computer too. *Write its notes into the pattern* in the menu writes step by step at the cursor while the song stands (a chord in one row). A note is as long as its key was held: a note off goes into the row where the key is let go.

An **Akai MPK mini** works the Composer by the controllers of its factory program (knobs CC 70-77, pads in CC mode CC 16-31):

| Control | |
|---|---|
| K1-K8 | attack, decay, sustain, release, pulse width, cutoff, resonance, vibrato depth of the selected instrument |
| Pads, note mode | notes like the keys, with an instrument of their own: *Pads play* in the menu of the piano (told apart by MIDI channel 10, the pads' factory setting) |
| Pads, PROG CHANGE mode | choose the instrument (a program change of any keyboard does) |
| Pads, CC mode, bank A | play / stop, loop the pattern, stop, record, undo, redo, cursor up, cursor down |
| Pads, CC mode, bank B | mute voice 1, 2, 3, all; instrument before / after, position before / after |
| Sustain pedal | holds the notes of the keys let go |

A keyboard that sends other controllers is learned: *Learn the knobs...* and *Learn the pads...* in the menu of the piano; the browser keeps them. *Name the knobs in the display of the MPK mini* (mk3) writes `Attack`, `Decay` ... into the program the keyboard has in use, until it is switched off; its stored programs stay.

## Files

| file | content |
|---|---|
| `cmd/nerdsuite`, `embed.go` | the program: the server with the IDE (`public/`) and the example project built in; flags, the browser |
| `backend/server.go`, `settings_api.go` | static files, `/api/info`, `/api/examples`, the routes of the parts, the settings of the tools |
| `backend/core` | what the parts share: JSON answers, errors, the tools found, the settings file |
| `backend/vice` | the binary remote monitor of VICE: the codec, the process and connection, the HTTP and event-stream API |
| `backend/mimic` | mimic and its debug protocol (JSON lines): the process and connection, the checkpoints, the BASIC debugger, the cartridges of the BASIC extensions, the keys that type a command into each machine; the same HTTP and event-stream API as VICE's under `/api/mimic` |
| `backend/disk` | a project as a folder of this computer: read, and written back as it changes |
| `backend/romfont` | the character ROMs of the machines, read from the emulators installed |
| `public/js/app.js` | the shell: the project, the views, Save, Build, Run, Debug, routes, keys |
| `public/js/codeview.js`, `codeeditor.js` | the Code view and its editor surface |
| `public/js/lang-acme.js`, `lang-basic.js` | colours and completion of the languages |
| `public/js/acme/` | the ACME compatible assembler and its documentation data |
| `public/js/basic/` | the BASIC tokenizer and its dialects |
| `public/js/basic/compiler/` | the BASIC compiler: the parser, the code generator, the runtime |
| `public/js/zx81.js`, `spectrum.js` | the .p file of the ZX81 and the .tap tape of the ZX Spectrum, with their BASIC |
| `public/js/cpudocs.js` | the instructions of the CPUs for the completion and the documentation with Shift |
| `public/js/nsbuild.js` | the project settings, the build, the debug info (addresses ↔ lines) |
| `public/js/vice.js`, `debugview.js` | the debugger: the browser side of VICE and mimic, the Debugger view |
| `backend/rat` | rat on the server: `/api/rat/status`, `/assemble` |
| `backend/kickass` | KickAssembler on the server: `/api/kickass/status`, `/info`, `/assemble` |
| `public/js/lang-kickass.js`, `public/js/kickass/docs.js` | colours and completion of KickAssembler; its directives and library |
| `public/js/platforms.js` | the machines: CPU, BASIC, output, start address, emulator, the starter programs (HELLO WORLD on each) |
| `public/js/outputs.js` | the files around a program: the AMSDOS header, the /CMD file, the Apple II binary, the Amiga and Macintosh boot disks |
| `public/js/memmap.js` | the addresses of every machine - the graphics, sound and I/O chips, ROM routines, vectors, RAM areas - and the meanings of the bits of the registers; a new assembler project gets them as `src/hardware.inc` |
| `public/js/nswizard.js` | the project wizard |
| `public/js/video.js`, `romfonts.js` | the graphics of each machine: which editors it has, its colours, modes and screen size; its character ROM |
| `public/js/settings.js`, `toolchain.js` | the Settings (editor, colours, toolchains, the tools of the server); the toolchain of a project |
| `public/js/composer/`, `public/css/composer.css` | the Composer: a copy of the module [sidcomposer](../sidcomposer), which yopaca uses too - changed there, copied with its `tools/embed.mjs`; `test/composer.test.js` finds a file changed here |
| `public/js/i18n.js`, `lang/` | the languages of the UI; a module has texts in a scope of its own (`addTexts`, `§composer:0001`) |
| `public/js/hexview.js` | the Hex view |
| `public/js/extfiles.js` | the files from outside the project, dropped or opened from the disk, for the Hex view and the Disassembler |
| `public/js/disasm.js`, `disasmview.js` | the Disassembler: code and data of a binary, labels, ACME source; the view and its preview |
| `backend/emu` | Altirra, Stella, WinAPE, WinUAE and the others: run a build; a CPC disk image, a BBC .ssd disc |
| `backend/toolchain`, `backend/ultimate` | the toolchains (compiler › packer › emulator); run on an Ultimate 64 |
| `tools/dist.mjs`, `tools/smoke.mjs` | the binaries of every system; a binary started and checked |
| `tools/cdp.mjs`, `tools/handbook-shots.mjs` | drives a headless Chrome for checks of the UI; takes the screenshots of the handbook |
| `public/handbook/` | the handbook, English and German, and its screenshots |
| the rest of `public/js/` | the editors of yopaca and what they need (see yopaca's README) |
